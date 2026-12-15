"""Analytics, predictive assistance and report drafts (expansion Phase 12).

  GET  /api/analytics                  the analyses this account can run (each needs the permission of its source data)
  GET  /api/analytics/{key}            one finding: figures + sources, method, assumptions, confidence, limitations, review
  POST /api/analytics/estimate         resource requirement estimate from planning figures
  GET  /api/ai/status                  whether AI drafting is available and why not
  GET  /api/analysis-reports/kinds     report kinds
  POST /api/analysis-reports           draft a report (deterministic, or AI-written from the same findings when asked
                                       and available; falls back to the deterministic draft with the reason)
  GET  /api/analysis-reports, /{id}    drafts and approved reports
  POST /api/analysis-reports/{id}/review   approve or reject, by someone other than the author

Deterministic calculation lives in services/analytics.py, AI drafting in services/ai.py; the two never mix:
AI text is stored next to the findings it was written from, with any number it could not match.
"""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.database.session import get_db
from app.models.analytics import AnalysisReport
from app.models.platform import User
from app.services import ai, audit
from app.services import analytics as an
from app.services.permissions import access
from app.services.resources import dump

router = APIRouter(prefix="/api", tags=["Analytics"])

# key: (title, kind, required permission(s) - all needed; optional extras)
ANALYSES = {
    "personnel_performance": ("Trainee performance", "calculation", ("trainees.read", "results.read_all")),
    "training_progress": ("Training progress", "calculation", ("training.read",)),
    "equipment_condition": ("Equipment condition", "calculation", ("equipment.read",)),
    "inventory_trends": ("Inventory trends", "calculation", ("logistics.read",)),
    "maintenance_history": ("Maintenance history", "calculation", ("equipment.read",)),
    "resource_utilization": ("Resource utilisation", "calculation", ("logistics.read",)),
    "incident_trends": ("Incident trends", "calculation", ()),     # any of incidents/emergency/medical read
    "inventory_forecast": ("Stock demand estimate", "estimate", ("logistics.read",)),
    "maintenance_forecast": ("Maintenance forecast", "estimate", ("equipment.read",)),
    "training_recommendations": ("Training recommendations", "suggestion", ("trainees.read", "results.read_all")),
    "scenario_difficulty": ("Scenario difficulty adjustment", "suggestion", ("training.read",)),
    "anomalies": ("Unusual values", "estimate", ()),               # any of logistics.read / results.read_all
}
ANY_OF = {"incident_trends": ("incidents.read", "emergency.read", "medical.read"), "anomalies": ("logistics.read", "results.read_all")}


async def _accesses(db, user, perms) -> dict:
    out = {}
    for p in perms:
        a = await access(db, user, p)
        if a is not None:
            out[p] = a
    return out


async def available(db, user) -> dict[str, bool]:
    out = {}
    for k, (_, _, need) in ANALYSES.items():
        perms = ANY_OF.get(k, need)
        got = await _accesses(db, user, perms)
        out[k] = bool(got) if k in ANY_OF else len(got) == len(need)
    return out


async def run(db, user, key: str, days: int | None = None, weeks: int | None = None) -> dict:
    if key not in ANALYSES:
        raise HTTPException(404, "Unknown analysis.")
    if not (await available(db, user))[key]:
        raise HTTPException(403, "You do not have access to the data this analysis uses.")
    g = await _accesses(db, user, ("trainees.read", "training.read", "equipment.read", "logistics.read", "results.read_all",
                                   "incidents.read", "emergency.read", "medical.read"))
    if key == "personnel_performance":
        return await an.personnel_performance(db, g["trainees.read"], days or 90)
    if key == "training_progress":
        return await an.training_progress(db, g["training.read"])
    if key == "equipment_condition":
        return await an.equipment_condition(db, g["equipment.read"], g.get("logistics.read"))
    if key == "inventory_trends":
        return await an.inventory_trends(db, g["logistics.read"], weeks or 12)
    if key == "maintenance_history":
        return await an.maintenance_history(db, g["equipment.read"], g.get("logistics.read"), days or 180)
    if key == "resource_utilization":
        return await an.resource_utilization(db, g["logistics.read"], g.get("training.read"), days or 30)
    if key == "incident_trends":
        return await an.incident_trends(db, g, weeks or 8)
    if key == "inventory_forecast":
        return await an.inventory_forecast(db, g["logistics.read"], weeks or 4)
    if key == "maintenance_forecast":
        return await an.maintenance_forecast(db, g["equipment.read"], g.get("logistics.read"))
    if key == "training_recommendations":
        return await an.training_recommendations(db, g["trainees.read"])
    if key == "scenario_difficulty":
        return await an.scenario_difficulty(db, g["training.read"])
    return await an.anomalies(db, g)


@router.get("/analytics")
async def catalogue(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    av = await available(db, user)
    return [{"key": k, "title": t, "kind": kind, "available": av[k], "needs": list(ANY_OF.get(k, need)), "any_of": k in ANY_OF}
            for k, (t, kind, need) in ANALYSES.items()]


@router.get("/analytics/{key}")
async def analysis(key: str, days: int | None = Query(None, ge=7, le=730), weeks: int | None = Query(None, ge=1, le=104),
                   user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await run(db, user, key, days, weeks)


class EstimateIn(BaseModel):
    people: int = Field(ge=1, le=100000)
    days: int = Field(ge=1, le=365)
    activity: str = Field(default="training", pattern="^(training|exercise|humanitarian)$")
    vehicle_seats: int = Field(default=30, ge=2, le=100)


@router.post("/analytics/estimate")
async def estimate(body: EstimateIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not await _accesses(db, user, ("logistics.read", "training.read", "emergency.read", "humanitarian.read")):
        raise HTTPException(403, "Resource estimates need access to logistics, training, emergency or humanitarian records.")
    return an.resource_estimate(body.people, body.days, body.activity, body.vehicle_seats)


@router.get("/ai/status")
async def ai_status(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    s = ai.status()
    s["can_use"] = s["available"] and await access(db, user, "ai.use") is not None
    return s


# ---- reports ---------------------------------------------------------------------------------------------------------------------
KINDS = {"executive": ("Executive summary", ["personnel_performance", "training_progress", "equipment_condition", "inventory_trends", "maintenance_history",
                                             "incident_trends", "inventory_forecast", "maintenance_forecast"]),
         "performance": ("Performance report", ["personnel_performance", "training_progress", "training_recommendations", "scenario_difficulty"]),
         "inventory": ("Inventory report", ["inventory_trends", "inventory_forecast", "anomalies"]),
         "maintenance": ("Maintenance report", ["maintenance_history", "maintenance_forecast", "equipment_condition"]),
         "incidents": ("Incident summary", ["incident_trends"]),
         "comparison": ("Historical comparison", [])}


def _f(x, unit=""):
    return "no data" if x is None else f"{x:g}{unit}" if isinstance(x, (int, float)) else str(x)


def summarise(f: dict) -> list[str]:
    """Plain sentences from a finding's figures (deterministic)."""
    g, k = f["figures"], f["key"]
    if g is None or f["confidence"]["level"] == "insufficient":
        return [f"Not enough data: {f['confidence']['reason']}"]
    if k == "personnel_performance":
        c = g["cohort"]
        return [f"{c['trainees']} active trainees, {c['with_results']} with results in the last {g['period_days']} days.",
                f"Mean trainer accuracy {_f(c['mean_accuracy'], ' %')}; assessment pass rate {_f(c['assessment_pass_rate'], ' %')}; "
                f"scenario pass rate {_f(c['scenario_pass_rate'], ' %')}; attendance {_f(c['attendance_rate'], ' %')}."]
    if k == "training_progress":
        t = g["totals"]
        return [f"{t['courses']} courses, {t['enrolled']} enrolments, {t['completed']} completed, {t['certificates']} certificates in force."]
    if k == "equipment_condition":
        return [f"{g['items']} items, {_f(g['serviceable_rate'], ' %')} serviceable; by condition {g['by_condition']}.",
                f"{g['inspections_90d']} inspections in 90 days (pass rate {_f(g['inspection_pass_rate'], ' %')}); {g['out_of_service_repairs']} out-of-service repair(s) open."]
    if k == "inventory_trends":
        rising = [r["sku"] for r in g["rows"] if r["trend_per_week"] > 0 and sum(v > 0 for v in r["weekly_issues"]) >= 4]   # not from one or two weeks
        return [f"{len(g['rows'])} stock items; {g['below_min']} below their minimum level.",
                ("Issues rising for " + ", ".join(rising[:8]) + ".") if rising else "No item shows rising issues."]
    if k == "maintenance_history":
        return [f"{g['repairs']} repairs in {g['period_days']} days; median {_f(g['median_days_to_repair'])} days to repair; cost {_f(g['repair_cost'])}.",
                f"{g['plans']} maintenance plans: {g['plans_overdue']} overdue, {g['plans_due_30d']} due within 30 days."]
    if k == "resource_utilization":
        busy = sorted(g["vehicles"] + g["facilities"], key=lambda r: -(r["utilisation"] or 0))[:3]
        return [f"Over {g['period_days']} days the most used: " + ", ".join(f"{r.get('vehicle') or r.get('facility')} {_f(r['utilisation'], ' %')}" for r in busy) + "."] if busy else ["No bookings."]
    if k == "incident_trends":
        return [f"{name.replace('_', ' ')}: {c['last_4_weeks']} in the last 4 weeks, {c['previous_4_weeks']} in the 4 before." for name, c in g["counts"].items()]
    if k == "inventory_forecast":
        rows = [r for r in g["rows"] if r["confidence"] != "insufficient"]
        low = [r for r in rows if r.get("reorder_now")]
        return [f"Estimates for {len(rows)} of {len(g['rows'])} consumable items (others have too little history).",
                ("Cover below lead time (estimate): " + ", ".join(f"{r['sku']} about {_f(r['days_of_cover'])} days" for r in low) + ".") if low else "No item is estimated to run short within its lead time."]
    if k == "maintenance_forecast":
        return [f"{len(g['planned_due_30d'])} planned task(s) due within 30 days ({sum(x['overdue'] for x in g['planned_due_30d'])} overdue).",
                f"Repair-interval estimates for {sum(r['confidence'] != 'insufficient' for r in g['failure_estimates'])} asset(s)."]
    if k == "training_recommendations":
        return [f"{len(g['rows'])} area(s) below {g['threshold']:g} % with a suggested follow-up for an instructor to consider."]
    if k == "scenario_difficulty":
        ch = [r for r in g["rows"] if not r["suggestion"].startswith(("Keep", "No change"))]
        return [f"{len(g['rows'])} scenario(s) with approved runs; {len(ch)} with a suggested difficulty change."]
    if k == "anomalies":
        return [f"{len(g['rows'])} unusual value(s) flagged for checking."]
    if k == "period_comparison":
        return [f"{r['measure']}: {_f(r['current'])} now, {_f(r['previous'])} before ({r['change']})." for r in g["rows"]]
    return []


LABEL = {"calculation": "Calculated from records", "estimate": "Estimate (not a fact)", "suggestion": "Suggestion (needs a decision)"}


def deterministic_text(title, start, end, findings, skipped) -> str:
    out = [title, f"Period: {start} to {end}. Deterministic draft: written by fixed rules from the figures below, without AI.", ""]
    for f in findings:
        out += [f["title"], f"{LABEL[f['kind']]}; confidence {f['confidence']['level']}: {f['confidence']['reason']}"]
        out += ["- " + s for s in summarise(f)]
        if f["limitations"]:
            out.append("Limitations: " + " ".join(f["limitations"]))
        out.append("")
    if skipped:
        out += ["Not included (no access to the source data): " + ", ".join(skipped) + ".", ""]
    out += ["For human review", "- Check the figures against the source records before relying on them.",
            "- Treat estimates and suggestions as prompts for a decision, not as facts.", "- Approve or reject this draft; a second person must approve it."]
    return "\n".join(out)


async def comparison(db, user, days: int) -> dict:
    """Current period against the one before it (deterministic counts)."""
    from app.models.comms import IncidentReport
    from app.models.logistics import RepairRequest, StockItem, StockMovement
    from app.models.session import TrainingSession
    from app.models.training import AssessmentRecord
    end = an.now()
    mid, start = end - timedelta(days=days), end - timedelta(days=2 * days)
    rows, sources, skipped = [], [], []

    async def count(q):
        return (await db.execute(q)).scalar_one()

    async def add(measure, perm, build, col, scoped=None):
        a = await access(db, user, perm)
        if a is None:
            skipped.append(measure)
            return
        vals = []
        for lo, hi in ((mid, end), (start, mid)):
            q = build().where(col >= lo, col < hi)
            vals.append(await count(a.where(q, scoped) if scoped is not None else q))
        cur, prev = vals
        ch = "no change" if cur == prev else (f"{'+' if cur > prev else ''}{an.pct(cur - prev, prev)} %" if prev else "new")
        rows.append({"measure": measure, "current": cur, "previous": prev, "change": ch})
        sources.append(an.source(measure, cur + prev, start, end))

    await add("stock issues (movements)", "logistics.read", lambda: select(func.count()).select_from(StockMovement).join(StockItem, StockItem.id == StockMovement.item_id)
              .where(StockMovement.kind == "issue", StockMovement.status == "posted"), StockMovement.created_at, StockItem.department_id)
    await add("repair requests", "equipment.read", lambda: select(func.count()).select_from(RepairRequest), RepairRequest.created_at)
    await add("incident reports", "incidents.read", lambda: select(func.count()).select_from(IncidentReport), IncidentReport.reported_at, IncidentReport.department_id)
    await add("approved assessments", "results.read_all", lambda: select(func.count()).select_from(AssessmentRecord).where(AssessmentRecord.status == "approved"), AssessmentRecord.created_at)
    await add("trainer sessions", "results.read_all", lambda: select(func.count()).select_from(TrainingSession), TrainingSession.created_at)
    return an.finding("period_comparison", f"Last {days} days compared with the {days} days before", "calculation", {"days": days, "rows": rows, "not_included": skipped}, sources,
                      "Counts of records in each period; change = (current - previous) / previous.", [],
                      ("high", "Counted directly from recorded data.") if rows and any(r["current"] or r["previous"] for r in rows) else ("insufficient", "No records in either period."),
                      ["Counts only: they do not show quality or cause.", "Repair requests and sessions are counted for the whole platform."]
                      + (["Not included (no access to the source data): " + ", ".join(skipped) + "."] if skipped else []))


class ReportIn(BaseModel):
    kind: str = Field(pattern="^(" + "|".join(KINDS) + ")$")
    period_days: int = Field(default=30, ge=7, le=365)
    use_ai: bool = False


async def _code(db):
    n = (await db.execute(select(func.count(AnalysisReport.id)))).scalar_one() + 1
    return f"RPT-{n:04d}"


@router.get("/analysis-reports/kinds")
async def kinds(user: User = Depends(current_user)):
    """The report types (signed-in accounts only, like every platform endpoint)."""
    return [{"key": k, "title": t, "analyses": a} for k, (t, a) in KINDS.items()]


@router.post("/analysis-reports", status_code=201)
async def create_report(body: ReportIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await access(db, user, "reports.draft", request)
    if a is None:
        raise HTTPException(403, "You do not have permission to draft reports.")
    title, keys = KINDS[body.kind]
    av = await available(db, user)
    findings, skipped = [], []
    if body.kind == "comparison":
        findings.append(await comparison(db, user, body.period_days))
    for k in keys:
        if av[k]:
            findings.append(await run(db, user, k, days=max(body.period_days, 7) if k in ("personnel_performance", "maintenance_history", "resource_utilization") else None))
        else:
            skipped.append(ANALYSES[k][0])
    if not findings:
        raise HTTPException(403, "You do not have access to any data this report uses.")
    end = an.now().date()
    start = end - timedelta(days=body.period_days)
    text, method, model, reason, usage, unverified = deterministic_text(title, start, end, findings, skipped), "deterministic", "", "", {}, []
    if body.use_ai:
        if await access(db, user, "ai.use") is None:
            raise HTTPException(403, "You do not have permission to use AI drafting.")
        try:
            ai_text, usage = await ai.draft(body.kind, title, findings)
            text, method, model = ai_text, "ai", usage.get("model") or ""
            unverified = ai.verify(ai_text, findings)
        except ai.AIUnavailable as e:
            reason = str(e)
        audit.record(db, "ai.draft_requested", actor=user, entity="analysis_report", department_id=user.department_id if a.depts is not None else None,
                     summary=f"AI draft of a {title.lower()}: " + (f"written by {model}" + (f", {len(unverified)} unverified number(s)" if unverified else "") if method == "ai"
                                                                  else f"not available ({reason}); deterministic draft used"),
                     after={"model": model, "usage": usage, "sent": "aggregated figures only"}, ip=a.ip)
    r = AnalysisReport(code=await _code(db), kind=body.kind, title=title, period_from=start, period_to=end, method=method, model=model, fallback_reason=reason,
                       content=text, findings=findings, unverified=unverified, created_by=user.id, usage=usage,
                       department_id=user.department_id if a.depts is not None else None)
    db.add(r)
    await db.flush()
    audit.record(db, "analysis_report.drafted", actor=user, entity="analysis_report", entity_id=r.id, department_id=r.department_id,
                 summary=f"{r.code} {title} drafted ({'AI: ' + model if method == 'ai' else 'deterministic'}{'; AI unavailable' if reason else ''})", ip=a.ip)
    await db.commit()
    return dump(r)


async def _visible(db, user, r: AnalysisReport) -> bool:
    if r.created_by == user.id:
        return True
    for p in ("reports.read", "reports.approve"):
        a = await access(db, user, p)
        if a and a.allows(r.department_id):
            return True
    return False


@router.get("/analysis-reports")
async def list_reports(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(AnalysisReport).order_by(AnalysisReport.id.desc()).limit(200))).scalars().all()
    names = dict((await db.execute(select(User.id, User.username))).all())
    out = []
    for r in rows:
        if await _visible(db, user, r):
            d = dump(r)
            d.pop("findings"); d.pop("content")
            out.append({**d, "author": names.get(r.created_by), "reviewer": names.get(r.reviewed_by)})
    return out


@router.get("/analysis-reports/{rid}")
async def get_report(rid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    r = await db.get(AnalysisReport, rid)
    if r is None or not await _visible(db, user, r):
        raise HTTPException(404, "Report not found.")
    names = dict((await db.execute(select(User.id, User.username).where(User.id.in_([x for x in (r.created_by, r.reviewed_by) if x] or [-1])))).all())
    return {**dump(r), "author": names.get(r.created_by), "reviewer": names.get(r.reviewed_by)}


@router.get("/analysis-reports/{rid}/download")
async def download(rid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """The report as a Markdown text file, with its status and how it was written (Phase 13 export)."""
    r = await db.get(AnalysisReport, rid)
    if r is None or not await _visible(db, user, r):
        raise HTTPException(404, "Report not found.")
    head = [f"# {r.code} {r.title}", "", f"Period {r.period_from} to {r.period_to}. Status: {r.status}.",
            "Written by " + (f"AI ({r.model}) from deterministic findings" if r.method == "ai" else "fixed rules, without AI") + ".", ""]
    if r.unverified:
        head += [f"Numbers not found in the findings: {', '.join(r.unverified)}.", ""]
    if r.status != "approved":
        head += ["DRAFT: not approved.", ""]
    return Response("\n".join(head) + r.content + "\n", media_type="text/markdown",
                    headers={"Content-Disposition": f'attachment; filename="{r.code}.md"'})


class ReviewIn(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")
    note: str = Field(default="", max_length=300)


@router.post("/analysis-reports/{rid}/review")
async def review(rid: int, body: ReviewIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await access(db, user, "reports.approve", request)
    if a is None:
        raise HTTPException(403, "You do not have permission to approve reports.")
    r = await db.get(AnalysisReport, rid)
    if r is None:
        raise HTTPException(404, "Report not found.")
    a.check(r.department_id)
    if r.status != "draft":
        raise HTTPException(409, f"The report is already {r.status}.")
    if r.created_by == user.id:
        raise HTTPException(403, "A report is approved by someone other than its author.")
    if body.decision == "reject" and len(body.note.strip()) < 3:
        raise HTTPException(422, "Say why the draft is rejected.")
    if body.decision == "approve" and r.unverified and len(body.note.strip()) < 3:
        raise HTTPException(422, "The draft has numbers that could not be matched to the figures: say how you checked them.")
    r.status, r.reviewed_by, r.reviewed_at, r.review_note = ("approved" if body.decision == "approve" else "rejected"), user.id, an.now(), body.note
    audit.record(db, f"analysis_report.{r.status}", actor=user, entity="analysis_report", entity_id=r.id, department_id=r.department_id,
                 summary=f"{r.code} {r.status}" + (f" ({r.method}{' ' + r.model if r.model else ''})"), ip=a.ip)
    await db.commit()
    return dump(r)
