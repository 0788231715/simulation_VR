"""Stock rules and forecasting (expansion Phase 8). Deterministic; every number is explained.

Stock levels change only here, when a movement is posted:
  receipt     +q at `to`            issue       -q at `from`
  transfer    -q at `from`, +q at `to`
  return      +q at `to`            adjustment  ±q at `to` (signed quantity)
A movement that would take a location below zero is refused.

Important adjustments need independent approval: an adjustment is important when its value (|q| x unit cost) is at
least ADJUST_VALUE or |q| is at least ADJUST_QTY. Others are posted at once.

Forecast: average daily use = issues over the last `window` days / window (returns are subtracted). Days of cover
= on hand / daily use. The item should be reordered when the cover is shorter than the lead time plus a safety
margin of SAFETY_DAYS, or when on hand is at or below the minimum level.
"""
from datetime import date, timedelta

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

ADJUST_VALUE = 200.0
ADJUST_QTY = 20.0
SAFETY_DAYS = 7


def deltas(kind: str, q: float, frm: int | None, to: int | None) -> list[tuple[int, float]]:
    if kind == "receipt" or kind == "return":
        return [(to, q)]
    if kind == "issue":
        return [(frm, -q)]
    if kind == "transfer":
        return [(frm, -q), (to, q)]
    if kind == "adjustment":
        return [(to, q)]
    raise ValueError(f"unknown movement kind {kind}")


def important(kind: str, q: float, unit_cost: float) -> bool:
    return kind == "adjustment" and (abs(q) * unit_cost >= ADJUST_VALUE or abs(q) >= ADJUST_QTY)


async def post(db: AsyncSession, m) -> None:
    """Applies a movement to the stock levels (in the caller's transaction)."""
    from app.models.logistics import StockLevel
    for loc, d in deltas(m.kind, m.quantity, m.from_location_id, m.to_location_id):
        row = (await db.execute(select(StockLevel).where(StockLevel.item_id == m.item_id, StockLevel.location_id == loc))).scalars().first()
        if row is None:
            row = StockLevel(item_id=m.item_id, location_id=loc, quantity=0)
            db.add(row)
        if row.quantity + d < -1e-9:
            raise HTTPException(409, f"Not enough stock at that location: {row.quantity:g} on hand, {-d:g} needed.")
        row.quantity = round(row.quantity + d, 6)
    m.status = "posted"


def forecast(on_hand: float, uses: list[tuple[date, float]], *, today: date, lead_days: int, min_level: float,
             window: int = 30) -> dict:
    """uses: (day, net quantity used) for issues (+) and returns (-)."""
    since = today - timedelta(days=window)
    used = sum(q for d, q in uses if since < d <= today)
    rate = max(0.0, used / window)
    out = {"on_hand": round(on_hand, 3), "used_last_days": round(used, 3), "window_days": window, "daily_use": round(rate, 3),
           "lead_days": lead_days, "min_level": min_level}
    if rate <= 0:
        out.update(days_of_cover=None, stockout_on=None,
                   explanation=f"No net use in the last {window} days, so no stock-out is forecast.")
    else:
        cover = on_hand / rate
        out.update(days_of_cover=round(cover, 1), stockout_on=(today + timedelta(days=int(cover))).isoformat(),
                   explanation=f"{used:g} used in {window} days = {rate:.2f} a day; {on_hand:g} on hand lasts {cover:.1f} days.")
    below = on_hand <= min_level
    short = out["days_of_cover"] is not None and out["days_of_cover"] < lead_days + SAFETY_DAYS
    out["reorder"] = below or short
    out["reason"] = ("at or below the minimum level" if below else
                     f"cover shorter than lead time {lead_days} + {SAFETY_DAYS} safety days" if short else "enough stock")
    return out
