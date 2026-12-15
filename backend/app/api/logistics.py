"""Equipment, assets and logistics (expansion Phase 8).

Records are declared resources (app.services.resources). Workflows have their own endpoints and never bypass audit:

  stock movements     POST /api/stock/movements               receipt, issue, transfer, return, adjustment (posted at
                                                               once, or pending when it is an important adjustment)
                      POST /api/stock/movements/{id}/approve|reject   by someone other than the requester
  stock and alerts    GET  /api/stock/levels, /api/stock/alerts, /api/stock/items/{id}/forecast
  procurement         POST /api/requisitions/{id}/submit | approve | reject | order (creates a purchase order)
                      POST /api/purchase-orders/{id}/deliveries     (posts a receipt), /cancel
  assets              POST /api/equipment/{id}/assign | return, GET /api/equipment/{id}/history, GET /api/assets/availability
  repairs             POST /api/repairs (anyone who can see equipment can report a fault), /api/repairs/{id}/complete
  maintenance         POST /api/maintenance-plans/{id}/done, GET /api/maintenance/due
  vehicles            POST /api/vehicle-trips/{id}/complete, GET /api/vehicles/positions?at=   (simulated movement)
  reports             GET  /api/logistics/report

Movements, deliveries, service records and assignments are never edited or deleted: they are the permanent history.
"""
from datetime import date, datetime, timedelta, timezone
from math import hypot

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.database.session import get_db
from app.models.logistics import (AssetAssignment, Delivery, FuelRecord, MaintenancePlan, PurchaseOrder, RepairRequest, Requisition,
                                  ServiceRecord, StockItem, StockLevel, StockMovement, StorageLocation, Supplier, Vehicle, VehicleTrip,
                                  Warehouse)
from app.models.personnel import Personnel
from app.models.platform import EquipmentItem, MaintenanceRecord, User
from app.services import audit, stock
from app.services.permissions import Access
from app.services.resources import F, Resource, dump, need, ref_model, register

router = APIRouter(prefix="/api", tags=["Logistics"])
now = lambda: datetime.now(timezone.utc)  # noqa: E731
today = lambda: now().date()  # noqa: E731
ref_model("equipment", EquipmentItem)

STOCK_CATEGORIES = {"rations": "Rations", "water": "Water", "medical": "Medical supplies", "fuel": "Fuel", "spares": "Spare parts",
                    "stationery": "Stationery", "clothing": "Clothing", "tools": "Tools", "training_aids": "Training aids",
                    "hygiene": "Hygiene items", "shelter": "Shelter items", "other": "Other"}   # hygiene and shelter: Phase 10
VEHICLE_CATEGORIES = {"light": "Light vehicle", "utility": "Utility vehicle", "truck": "Truck", "bus": "Bus", "ambulance": "Ambulance",
                      "water_tanker": "Water tanker", "other": "Other"}
# A fictional site map (km): trips move between these points; positions are simulated along a straight line.
SITE = {"depot": ("Main depot", 0.0, 0.0), "camp": ("Training camp", 5.5, 3.0), "range": ("Training area", 3.2, 1.1),
        "health": ("Health centre", 1.4, -2.0), "town": ("District town", -2.5, 1.8), "water": ("Water point", 2.0, -4.1),
        "workshop": ("Workshop", -0.8, -0.6)}
ROAD_FACTOR = 1.3   # road distance / straight-line distance
TRIP_SPEED = 40.0   # km/h used to suggest an end time


def _utc(v):
    return v.replace(tzinfo=timezone.utc) if isinstance(v, datetime) and v.tzinfo is None else v


# ---- hooks ------------------------------------------------------------------------------------------------------------
async def _one_target(db, data, obj):
    eq = data.get("equipment_id", getattr(obj, "equipment_id", None))
    ve = data.get("vehicle_id", getattr(obj, "vehicle_id", None))
    if (eq is None) == (ve is None):
        raise HTTPException(422, "Choose either an equipment item or a vehicle.")
    target = await db.get(EquipmentItem, eq) if eq is not None else await db.get(Vehicle, ve)
    if target is None:
        raise HTTPException(404, "Equipment item or vehicle not found.")
    data["department_id"] = target.department_id
    return target


async def _plan_rules(db, a: Access, data, obj):
    t = await _one_target(db, data, obj)
    a.check(t.department_id)
    if obj is None and data.get("next_due") is None:
        data["next_due"] = today() + timedelta(days=data["interval_days"])


async def _repair_rules(db, a, data, obj):
    if data.get("status") == "done":
        raise HTTPException(422, "A repair is completed with 'Complete' (cost and resolution), not by editing it.")
    if obj is not None and obj.status in ("done", "cancelled") and data:
        raise HTTPException(409, f"This repair is {obj.status}.")


async def _repair_after(db, a, obj, before):
    if obj.status == "cancelled" and before and before["status"] != "cancelled":
        await _release_asset(db, obj)


async def _location_rules(db, a, data, obj):
    w = await db.get(Warehouse, data.get("warehouse_id", getattr(obj, "warehouse_id", None)))
    a.check(w.department_id)


async def _requisition_rules(db, a, data, obj):
    if obj is None:
        data["requested_by"] = a.user.id
        data["status"] = "draft"
    elif obj.status != "draft":
        raise HTTPException(409, f"A {obj.status} requisition cannot be edited.")


async def _fuel_rules(db, a, data, obj):
    v = await db.get(Vehicle, data.get("vehicle_id", getattr(obj, "vehicle_id", None)))
    odo = data.get("odometer_km", getattr(obj, "odometer_km", None))
    if obj is None and odo < v.odometer_km:
        raise HTTPException(422, f"The odometer reading is lower than the vehicle's ({v.odometer_km:g} km).")
    if v.energy == "electric" and data.get("amount", 0) > 200:
        raise HTTPException(422, "That is more energy than a charge holds (kWh).")
    data["recorded_by"] = a.user.id


async def _fuel_after(db, a, obj, before):
    v = await db.get(Vehicle, obj.vehicle_id)
    v.odometer_km = max(v.odometer_km, obj.odometer_km)


async def _trip_rules(db, a, data, obj):
    g = lambda k: _utc(data.get(k, getattr(obj, k, None)))  # noqa: E731
    vid, driver, starts, ends, status = g("vehicle_id"), g("driver_id"), g("starts_at"), g("ends_at"), g("status") or "planned"
    o, d = g("origin"), g("destination")
    if o == d:
        raise HTTPException(422, "Origin and destination are the same.")
    if ("distance_km" not in data or not data["distance_km"]) and (obj is None or "origin" in data or "destination" in data):
        data["distance_km"] = round(hypot(SITE[d][1] - SITE[o][1], SITE[d][2] - SITE[o][2]) * ROAD_FACTOR, 2)
    if ends is None:
        ends = starts + timedelta(hours=max(.25, data.get("distance_km", 0) / TRIP_SPEED))
        data["ends_at"] = ends
    if ends <= starts:
        raise HTTPException(422, "A trip must end after it starts.")
    if obj is None:
        data["created_by"] = a.user.id
    if status in ("cancelled", "done"):
        return
    v = await db.get(Vehicle, vid)
    if v.status != "available":
        raise HTTPException(409, f"Vehicle {v.reg_no} is {v.status.replace('_', ' ')}.")
    me = getattr(obj, "id", 0)
    clash = and_(VehicleTrip.status == "planned", VehicleTrip.id != me, VehicleTrip.starts_at < ends, VehicleTrip.ends_at > starts)
    other = (await db.execute(select(VehicleTrip).where(clash, VehicleTrip.vehicle_id == vid))).scalars().first()
    if other:
        raise HTTPException(409, f"Vehicle {v.reg_no} is already booked for '{other.purpose}'.")
    if driver is not None:
        p = await db.get(Personnel, driver)
        if p.status != "active":
            raise HTTPException(409, f"Driver {p.service_no} is not available ({p.status.replace('_', ' ')}).")
        other = (await db.execute(select(VehicleTrip).where(clash, VehicleTrip.driver_id == driver))).scalars().first()
        if other:
            raise HTTPException(409, f"Driver {p.service_no} is already driving '{other.purpose}' at that time.")


LG = "Logistics"
SITES = {k: v[0] for k, v in SITE.items()}
register(
    Resource("warehouses", "warehouse", "Warehouses", Warehouse, "logistics.read", "logistics.manage", module=LG, dept="department_id",
             search=["code", "name"], order=["code"], label="code",
             fields=[F("code", "Code", required=True, max_len=20), F("name", "Name", required=True, max_len=80),
                     F("location", "Location", default="", max_len=120), F("department_id", "Department", "ref", ref="departments"),
                     F("active", "Active", "bool", default=True),
                     F("site", "Site map point", "choice", choices={"": "-", **{k: v[0] for k, v in SITE.items()}}, list_view=False)]),
    Resource("storage_locations", "storage_location", "Storage locations", StorageLocation, "logistics.read", "logistics.manage", module=LG,
             via=("warehouse_id", Warehouse, "department_id"), order=["warehouse_id", "code"], label="code", validate=_location_rules,
             fields=[F("warehouse_id", "Warehouse", "ref", required=True, ref="warehouses"), F("code", "Code (aisle-shelf)", required=True, max_len=20),
                     F("description", "Description", default="", max_len=120), F("active", "Active", "bool", default=True)]),
    Resource("stock_items", "stock_item", "Stock items", StockItem, "logistics.read", "logistics.manage", module=LG, dept="department_id",
             search=["sku", "name"], order=["sku"], label="sku",
             description="Consumables and non-consumable stock. Quantities change only through stock movements.",
             fields=[F("sku", "Stock number", required=True, max_len=30), F("name", "Name", required=True),
                     F("category", "Category", "choice", required=True, choices=STOCK_CATEGORIES), F("unit", "Unit", default="each", max_len=12),
                     F("consumable", "Consumable", "bool", default=True), F("min_level", "Minimum level", "float", default=0, min=0),
                     F("reorder_qty", "Reorder quantity", "float", default=0, min=0), F("unit_cost", "Unit cost", "float", default=0, min=0),
                     F("lead_days", "Lead time (days)", "int", default=14, min=0, max=365),
                     F("department_id", "Department", "ref", ref="departments"), F("active", "Active", "bool", default=True)]),
    Resource("stock_movements", "stock_movement", "Stock movements", StockMovement, "logistics.read", "logistics.manage", module=LG,
             via=("item_id", StockItem, "department_id"), order=["-created_at"], creatable=False, editable=False,
             readonly=["kind", "item_id", "quantity", "from_location_id", "to_location_id", "personnel_id", "reference", "reason", "status",
                       "requested_by", "approved_by", "created_at"],
             description="Permanent transaction history: receipts, issues, transfers, returns, adjustments. Never edited or deleted.",
             fields=[F("item_id", "Item", "ref", ref="stock_items")]),
    Resource("suppliers", "supplier", "Suppliers", Supplier, "logistics.read", "logistics.manage", module=LG, search=["name", "category"],
             order=["name"], label="name", description="Fictional suppliers.",
             fields=[F("name", "Name", required=True, max_len=80), F("category", "Supplies", default="", max_len=40),
                     F("contact", "Contact (fictional)", default="", max_len=120), F("lead_days", "Lead time (days)", "int", default=14, min=0, max=365),
                     F("active", "Active", "bool", default=True)]),
    Resource("requisitions", "requisition", "Requisitions", Requisition, "logistics.read", "logistics.manage", module=LG, dept="department_id",
             order=["-created_at"], validate=_requisition_rules, readonly=["status", "requested_by", "decided_by", "decided_at", "decision_note", "created_at"],
             description="Draft → submitted → approved (by someone else) → ordered → closed when delivered.",
             fields=[F("item_id", "Item", "ref", required=True, ref="stock_items"), F("quantity", "Quantity", "float", required=True, min=0.001),
                     F("needed_by", "Needed by", "date"), F("justification", "Justification", default="", max_len=300),
                     F("department_id", "Department", "ref", ref="departments")]),
    Resource("purchase_orders", "purchase_order", "Purchase orders", PurchaseOrder, "logistics.read", "logistics.manage", module=LG,
             via=("requisition_id", Requisition, "department_id"), order=["-created_at"], label="number", creatable=False, editable=False,
             readonly=["number", "requisition_id", "supplier_id", "quantity", "unit_cost", "expected_on", "status", "created_at"],
             fields=[F("supplier_id", "Supplier", "ref", ref="suppliers")]),
    Resource("deliveries", "delivery", "Deliveries", Delivery, "logistics.read", "logistics.manage", module=LG, dept="department_id",
             order=["-received_at"], creatable=False, editable=False,
             readonly=["order_id", "quantity", "location_id", "note", "received_by", "received_at"], fields=[F("order_id", "Order", "ref", ref="purchase_orders")]),
    Resource("vehicles", "vehicle", "Vehicles", Vehicle, "logistics.read", "logistics.manage", module=LG, dept="department_id",
             search=["reg_no", "description"], order=["reg_no"], label="reg_no", description="Generic vehicles with fictional registrations.",
             fields=[F("reg_no", "Registration", required=True, max_len=20), F("category", "Category", "choice", required=True, choices=VEHICLE_CATEGORIES),
                     F("description", "Description", default="", max_len=120),
                     F("energy", "Energy", "choice", default="diesel", choices={"diesel": "Diesel", "petrol": "Petrol", "electric": "Electric"}),
                     F("status", "Status", "choice", default="available", choices={"available": "Available", "maintenance": "In maintenance", "out_of_service": "Out of service"}),
                     F("odometer_km", "Odometer (km)", "float", default=0, min=0), F("seats", "Seats", "int", default=2, min=1, max=80),
                     F("department_id", "Department", "ref", ref="departments")]),
    Resource("fuel_records", "fuel_record", "Fuel and energy", FuelRecord, "logistics.read", "logistics.manage", module=LG,
             via=("vehicle_id", Vehicle, "department_id"), order=["-day"], validate=_fuel_rules, after=_fuel_after, readonly=["recorded_by"],
             fields=[F("vehicle_id", "Vehicle", "ref", required=True, ref="vehicles"), F("day", "Day", "date", required=True),
                     F("amount", "Litres (kWh if electric)", "float", required=True, min=0.1, max=1000), F("odometer_km", "Odometer (km)", "float", required=True, min=0),
                     F("cost", "Cost", "float", default=0, min=0)]),
    Resource("vehicle_trips", "vehicle_trip", "Transport schedule", VehicleTrip, "logistics.read", "logistics.manage", module=LG,
             via=("vehicle_id", Vehicle, "department_id"), order=["starts_at"], label="purpose", search=["purpose"], validate=_trip_rules,
             readonly=["created_by"], description="No double booking of a vehicle or a driver. End time and distance are suggested from the site map.",
             fields=[F("vehicle_id", "Vehicle", "ref", required=True, ref="vehicles"), F("driver_id", "Driver", "ref", ref="personnel"),
                     F("purpose", "Purpose", required=True), F("origin", "From", "choice", required=True, choices=SITES),
                     F("destination", "To", "choice", required=True, choices=SITES), F("starts_at", "Departs", "datetime", required=True),
                     F("ends_at", "Arrives", "datetime"), F("distance_km", "Distance (km)", "float", default=0, min=0),
                     F("status", "Status", "choice", default="planned", choices={"planned": "Planned", "done": "Done", "cancelled": "Cancelled"})]),
    Resource("maintenance_plans", "maintenance_plan", "Maintenance schedule", MaintenancePlan, "logistics.read", "maintenance.manage", module=LG,
             dept="department_id", order=["next_due"], label="task", validate=_plan_rules, readonly=["last_done", "department_id"],
             fields=[F("equipment_id", "Equipment", "ref", ref="equipment"), F("vehicle_id", "Vehicle", "ref", ref="vehicles"),
                     F("task", "Task", required=True), F("interval_days", "Every (days)", "int", required=True, min=1, max=3650),
                     F("next_due", "Next due", "date"), F("active", "Active", "bool", default=True)]),
    Resource("repair_requests", "repair_request", "Repairs", RepairRequest, "logistics.read", "maintenance.manage", module=LG, dept="department_id",
             order=["-created_at"], label="description", creatable=False, validate=_repair_rules, after=_repair_after,
             readonly=["equipment_id", "vehicle_id", "description", "out_of_service", "requested_by", "created_at", "closed_at", "resolution"],
             description="Reported faults. Completing a repair records its cost in the service history and returns the asset to use.",
             fields=[F("priority", "Priority", "choice", default="normal", choices={"low": "Low", "normal": "Normal", "high": "High"}),
                     F("status", "Status", "choice", default="open", choices={"open": "Open", "in_progress": "In progress", "cancelled": "Cancelled"}),
                     F("assigned_to", "Assigned to", "ref", ref="users"), F("cost", "Cost so far", "float", default=0, min=0)]),
    Resource("service_records", "service_record", "Service history", ServiceRecord, "logistics.read", "maintenance.manage", module=LG,
             dept="department_id", order=["-done_on"], creatable=False, editable=False,
             readonly=["equipment_id", "vehicle_id", "kind", "description", "cost", "done_on", "by_id"], fields=[F("kind", "Kind")]),
    Resource("asset_assignments", "asset_assignment", "Asset assignments", AssetAssignment, "equipment.read", "equipment.manage", module=LG,
             via=("equipment_id", EquipmentItem, "department_id"), order=["-issued_at"], creatable=False, editable=False,
             readonly=["equipment_id", "personnel_id", "issued_at", "returned_at", "note", "issued_by"], fields=[F("equipment_id", "Equipment", "ref", ref="equipment")]),
)


# ---- stock movements --------------------------------------------------------------------------------------------------
class MovementIn(BaseModel):
    kind: str = Field(pattern="^(receipt|issue|transfer|return|adjustment)$")
    item_id: int
    quantity: float
    from_location_id: int | None = None
    to_location_id: int | None = None
    personnel_id: int | None = None
    reference: str = Field(default="", max_length=60)
    reason: str = Field(default="", max_length=300)


async def _scoped_item(db, a: Access, item_id: int) -> StockItem:
    it = await db.get(StockItem, item_id)
    if it is None:
        raise HTTPException(404, "Stock item not found.")
    a.check(it.department_id)
    return it


async def _location(db, a: Access, loc_id, what):
    loc = await db.get(StorageLocation, loc_id)
    if loc is None:
        raise HTTPException(404, f"{what} location not found.")
    a.check((await db.get(Warehouse, loc.warehouse_id)).department_id)
    return loc


async def create_movement(db, a: Access, body: MovementIn, *, delivery_id=None, actor=None) -> StockMovement:
    it = await _scoped_item(db, a, body.item_id)
    k, q = body.kind, body.quantity
    if k != "adjustment" and q <= 0:
        raise HTTPException(422, "The quantity must be more than zero.")
    if k == "adjustment" and q == 0:
        raise HTTPException(422, "An adjustment of zero changes nothing.")
    need_from, need_to = k in ("issue", "transfer"), k in ("receipt", "transfer", "return", "adjustment")
    if need_from != (body.from_location_id is not None) or need_to != (body.to_location_id is not None):
        raise HTTPException(422, {"receipt": "A receipt needs a 'to' location only.", "issue": "An issue needs a 'from' location only.",
                                  "transfer": "A transfer needs both locations.", "return": "A return needs a 'to' location only.",
                                  "adjustment": "An adjustment needs the location it corrects (as 'to')."}[k])
    if k == "transfer" and body.from_location_id == body.to_location_id:
        raise HTTPException(422, "A transfer needs two different locations.")
    for lid, what in ((body.from_location_id, "From"), (body.to_location_id, "To")):
        if lid is not None:
            await _location(db, a, lid, what)
    if k == "adjustment" and len(body.reason.strip()) < 5:
        raise HTTPException(422, "An adjustment needs a reason (stock count, damage, ...).")
    if body.personnel_id is not None and not await db.get(Personnel, body.personnel_id):
        raise HTTPException(404, "Person not found.")
    m = StockMovement(**body.model_dump(), requested_by=a.user.id, delivery_id=delivery_id, status="pending")
    db.add(m)
    if not stock.important(k, q, it.unit_cost):
        await stock.post(db, m)
    await db.flush()
    summary = f"{k.capitalize()} of {abs(q):g} {it.unit} {it.sku}" + (" waiting for approval" if m.status == "pending" else "")
    audit.record(db, f"stock_movement.{'requested' if m.status == 'pending' else 'posted'}", actor=actor or a.user, entity="stock_movement",
                 entity_id=m.id, after=dump(m), department_id=it.department_id, summary=summary, ip=a.ip)
    return m


@router.post("/stock/movements", status_code=201)
async def post_movement(body: MovementIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "logistics.manage", request)
    m = await create_movement(db, a, body)
    await db.commit()
    return dump(m)


class DecisionIn(BaseModel):
    note: str = Field(default="", max_length=300)


async def _decide_movement(mid, approve, request, user, db):
    a = await need(db, user, "logistics.approve", request)
    m = await db.get(StockMovement, mid)
    if m is None:
        raise HTTPException(404, "Movement not found.")
    it = await _scoped_item(db, a, m.item_id)
    if m.status != "pending":
        raise HTTPException(409, f"This movement is already {m.status}.")
    if m.requested_by == user.id:
        raise HTTPException(403, "An adjustment must be approved by someone other than the person who requested it.")
    if approve:
        await stock.post(db, m)
    else:
        m.status = "rejected"
    m.approved_by, m.decided_at = user.id, now()
    audit.record(db, f"stock_movement.{'approved' if approve else 'rejected'}", actor=user, entity="stock_movement", entity_id=m.id,
                 after=dump(m), department_id=it.department_id, summary=f"Adjustment of {m.quantity:g} {it.sku} {'approved' if approve else 'rejected'}", ip=a.ip)
    await db.commit()
    return dump(m)


@router.post("/stock/movements/{mid}/approve")
async def approve_movement(mid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _decide_movement(mid, True, request, user, db)


@router.post("/stock/movements/{mid}/reject")
async def reject_movement(mid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _decide_movement(mid, False, request, user, db)


async def _on_hand(db, item_ids=None) -> dict[int, float]:
    q = select(StockLevel.item_id, func.sum(StockLevel.quantity)).group_by(StockLevel.item_id)
    if item_ids is not None:
        q = q.where(StockLevel.item_id.in_(item_ids))
    return {i: float(s or 0) for i, s in (await db.execute(q)).all()}


async def _uses(db, item_id, since: date):
    rows = (await db.execute(select(StockMovement.kind, StockMovement.quantity, StockMovement.created_at)
                             .where(StockMovement.item_id == item_id, StockMovement.status == "posted", StockMovement.kind.in_(("issue", "return")),
                                    StockMovement.created_at >= datetime.combine(since, datetime.min.time(), tzinfo=timezone.utc)))).all()
    return [(_utc(t).date(), q if k == "issue" else -q) for k, q, t in rows]


async def _forecast(db, it: StockItem, on_hand: float):
    t = today()
    return stock.forecast(on_hand, await _uses(db, it.id, t - timedelta(days=31)), today=t, lead_days=it.lead_days, min_level=it.min_level)


@router.get("/stock/levels")
async def stock_levels(request: Request, item_id: int | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "logistics.read", request)
    q = (select(StockLevel, StockItem, StorageLocation, Warehouse).join(StockItem, StockItem.id == StockLevel.item_id)
         .join(StorageLocation, StorageLocation.id == StockLevel.location_id).join(Warehouse, Warehouse.id == StorageLocation.warehouse_id))
    q = a.where(q, StockItem.department_id)
    if item_id is not None:
        q = q.where(StockLevel.item_id == item_id)
    rows = (await db.execute(q.order_by(StockItem.sku, Warehouse.code, StorageLocation.code))).all()
    return [{"item_id": it.id, "sku": it.sku, "name": it.name, "unit": it.unit, "location_id": loc.id, "location": f"{w.code}/{loc.code}",
             "quantity": lv.quantity} for lv, it, loc, w in rows]


@router.get("/stock/items/{item_id}/forecast")
async def item_forecast(item_id: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "logistics.read", request)
    it = await _scoped_item(db, a, item_id)
    return {"sku": it.sku, "name": it.name, **await _forecast(db, it, (await _on_hand(db, [it.id])).get(it.id, 0.0))}


@router.get("/stock/alerts")
async def stock_alerts(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Items at or below their minimum level, or forecast to run out before a reorder could arrive."""
    a = await need(db, user, "logistics.read", request)
    items = (await db.execute(a.where(select(StockItem).where(StockItem.active), StockItem.department_id).order_by(StockItem.sku))).scalars().all()
    hand = await _on_hand(db, [i.id for i in items])
    out = []
    for it in items:
        f = await _forecast(db, it, hand.get(it.id, 0.0))
        if f["reorder"]:
            out.append({"item_id": it.id, "sku": it.sku, "name": it.name, "unit": it.unit, "suggested_order": it.reorder_qty or None, **f})
    return out


# ---- procurement ------------------------------------------------------------------------------------------------------
async def _req(db, a, rid) -> Requisition:
    r = await db.get(Requisition, rid)
    if r is None:
        raise HTTPException(404, "Requisition not found.")
    a.check(r.department_id)
    return r


async def _req_step(rid, request, user, db, perm, frm, to, *, other=False, note="", event=None):
    a = await need(db, user, perm, request)
    r = await _req(db, a, rid)
    if r.status not in frm:
        raise HTTPException(409, f"The requisition is {r.status}.")
    if other and r.requested_by == user.id:
        raise HTTPException(403, "A requisition must be approved by someone other than the person who raised it.")
    before = dump(r)
    r.status = to
    if other:
        r.decided_by, r.decided_at, r.decision_note = user.id, now(), note
    it = await db.get(StockItem, r.item_id)
    audit.record(db, f"requisition.{event or to}", actor=user, entity="requisition", entity_id=r.id, before=before, after=dump(r),
                 department_id=r.department_id, summary=f"Requisition #{r.id} ({r.quantity:g} {it.sku}) {event or to}", ip=a.ip)
    return a, r


@router.post("/requisitions/{rid}/submit")
async def submit_requisition(rid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a, r = await _req_step(rid, request, user, db, "logistics.manage", ("draft",), "submitted")
    await db.commit()
    return dump(r)


@router.post("/requisitions/{rid}/approve")
async def approve_requisition(rid: int, request: Request, body: DecisionIn = DecisionIn(), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a, r = await _req_step(rid, request, user, db, "logistics.approve", ("submitted",), "approved", other=True, note=body.note)
    await db.commit()
    return dump(r)


@router.post("/requisitions/{rid}/reject")
async def reject_requisition(rid: int, request: Request, body: DecisionIn = DecisionIn(), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not body.note.strip():
        raise HTTPException(422, "Give a reason for rejecting the requisition.")
    a, r = await _req_step(rid, request, user, db, "logistics.approve", ("submitted",), "rejected", other=True, note=body.note)
    await db.commit()
    return dump(r)


class OrderIn(BaseModel):
    supplier_id: int
    unit_cost: float = Field(ge=0)
    expected_on: date | None = None


@router.post("/requisitions/{rid}/order", status_code=201)
async def order_requisition(rid: int, body: OrderIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a, r = await _req_step(rid, request, user, db, "logistics.manage", ("approved",), "ordered")
    s = await db.get(Supplier, body.supplier_id)
    if s is None or not s.active:
        raise HTTPException(404, "Supplier not found or inactive.")
    n = (await db.execute(select(func.count(PurchaseOrder.id)))).scalar_one() + 1
    po = PurchaseOrder(number=f"PO-{n:05d}", requisition_id=r.id, supplier_id=s.id, quantity=r.quantity, unit_cost=body.unit_cost,
                       expected_on=body.expected_on or today() + timedelta(days=s.lead_days), created_by=user.id)
    db.add(po)
    await db.flush()
    audit.record(db, "purchase_order.created", actor=user, entity="purchase_order", entity_id=po.id, after=dump(po), department_id=r.department_id,
                 summary=f"Purchase order {po.number} to {s.name}", ip=a.ip)
    await db.commit()
    return dump(po)


class DeliveryIn(BaseModel):
    quantity: float = Field(gt=0)
    location_id: int
    note: str = Field(default="", max_length=200)


@router.post("/purchase-orders/{oid}/deliveries", status_code=201)
async def receive_delivery(oid: int, body: DeliveryIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "logistics.manage", request)
    po = await db.get(PurchaseOrder, oid)
    if po is None:
        raise HTTPException(404, "Purchase order not found.")
    r = await _req(db, a, po.requisition_id)
    if po.status not in ("ordered", "part_delivered"):
        raise HTTPException(409, f"The order is {po.status}.")
    got = (await db.execute(select(func.coalesce(func.sum(Delivery.quantity), 0)).where(Delivery.order_id == oid))).scalar_one()
    if got + body.quantity > po.quantity + 1e-9:
        raise HTTPException(422, f"More than ordered: {po.quantity - got:g} still to come.")
    d = Delivery(order_id=oid, quantity=body.quantity, location_id=body.location_id, note=body.note, received_by=user.id, department_id=r.department_id)
    db.add(d)
    await db.flush()
    await create_movement(db, a, MovementIn(kind="receipt", item_id=r.item_id, quantity=body.quantity, to_location_id=body.location_id,
                                            reference=po.number, reason="Delivery"), delivery_id=d.id)
    po.status = "delivered" if got + body.quantity >= po.quantity - 1e-9 else "part_delivered"
    if po.status == "delivered":
        r.status = "closed"
    audit.record(db, "delivery.received", actor=user, entity="delivery", entity_id=d.id, after=dump(d), department_id=r.department_id,
                 summary=f"Delivery of {body.quantity:g} against {po.number} ({po.status.replace('_', ' ')})", ip=a.ip)
    await db.commit()
    return {"delivery": dump(d), "order": dump(po)}


@router.post("/purchase-orders/{oid}/cancel")
async def cancel_order(oid: int, request: Request, body: DecisionIn = DecisionIn(), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "logistics.approve", request)
    po = await db.get(PurchaseOrder, oid)
    if po is None:
        raise HTTPException(404, "Purchase order not found.")
    r = await _req(db, a, po.requisition_id)
    if po.status != "ordered":
        raise HTTPException(409, "Only an order with nothing delivered can be cancelled.")
    po.status, r.status = "cancelled", "approved"
    audit.record(db, "purchase_order.cancelled", actor=user, entity="purchase_order", entity_id=po.id, after=dump(po), department_id=r.department_id,
                 summary=f"Purchase order {po.number} cancelled: {body.note}", ip=a.ip)
    await db.commit()
    return dump(po)


# ---- assets: assignment, availability, history ------------------------------------------------------------------------
async def _equipment(db, a, eid) -> EquipmentItem:
    e = await db.get(EquipmentItem, eid)
    if e is None:
        raise HTTPException(404, "Item not found.")
    a.check(e.department_id)
    return e


async def _open_assignment(db, eid):
    return (await db.execute(select(AssetAssignment).where(AssetAssignment.equipment_id == eid, AssetAssignment.returned_at.is_(None)))).scalars().first()


class AssignIn(BaseModel):
    personnel_id: int
    note: str = Field(default="", max_length=200)


@router.post("/equipment/{eid}/assign", status_code=201)
async def assign_asset(eid: int, body: AssignIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "equipment.manage", request)
    e = await _equipment(db, a, eid)
    if e.status != "serviceable":
        raise HTTPException(409, f"Item {e.label} is {e.status.replace('_', ' ')} and cannot be issued.")
    if await _open_assignment(db, eid):
        raise HTTPException(409, f"Item {e.label} is already issued; return it first.")
    p = await db.get(Personnel, body.personnel_id)
    if p is None:
        raise HTTPException(404, "Person not found.")
    if p.status == "inactive":
        raise HTTPException(409, f"{p.service_no} is inactive.")
    row = AssetAssignment(equipment_id=eid, personnel_id=p.id, note=body.note, issued_by=user.id)
    db.add(row)
    await db.flush()
    audit.record(db, "asset.assigned", actor=user, entity="equipment", entity_id=eid, after=dump(row), department_id=e.department_id,
                 summary=f"Item {e.label} issued to {p.service_no}", ip=a.ip)
    await db.commit()
    return dump(row)


@router.post("/equipment/{eid}/return")
async def return_asset(eid: int, request: Request, body: DecisionIn = DecisionIn(), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "equipment.manage", request)
    e = await _equipment(db, a, eid)
    row = await _open_assignment(db, eid)
    if row is None:
        raise HTTPException(409, f"Item {e.label} is not issued to anyone.")
    row.returned_at = now()
    if body.note:
        row.note = (row.note + " | returned: " + body.note)[:200]
    audit.record(db, "asset.returned", actor=user, entity="equipment", entity_id=eid, after=dump(row), department_id=e.department_id,
                 summary=f"Item {e.label} returned", ip=a.ip)
    await db.commit()
    return dump(row)


async def availability_of(db, e: EquipmentItem) -> dict:
    if e.status in ("retired", "unserviceable", "in_repair"):
        return {"available": False, "state": e.status, "text": e.status.replace("_", " ").capitalize()}
    rep = (await db.execute(select(RepairRequest).where(RepairRequest.equipment_id == e.id, RepairRequest.out_of_service,
                                                        RepairRequest.status.in_(("open", "in_progress"))))).scalars().first()
    if rep:
        return {"available": False, "state": "in_repair", "text": "Waiting for repair"}
    from app.models.support import EmergencyIncident, IncidentResource   # Phase 9: committed to an emergency
    dep = (await db.execute(select(IncidentResource).where(IncidentResource.kind == "equipment", IncidentResource.ref_id == e.id,
                                                           IncidentResource.status == "assigned"))).scalars().first()
    if dep:
        inc = await db.get(EmergencyIncident, dep.incident_id)
        return {"available": False, "state": "deployed", "text": f"Committed to {inc.code}"}
    asg = await _open_assignment(db, e.id)
    if asg:
        p = await db.get(Personnel, asg.personnel_id)
        return {"available": False, "state": "assigned", "text": f"Issued to {p.service_no}", "personnel_id": p.id}
    return {"available": True, "state": "available", "text": "Available"}


@router.get("/assets/availability")
async def assets_availability(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "equipment.read", request)
    items = (await db.execute(a.where(select(EquipmentItem), EquipmentItem.department_id).order_by(EquipmentItem.label))).scalars().all()
    out, counts = [], {}
    for e in items:
        av = await availability_of(db, e)
        counts[av["state"]] = counts.get(av["state"], 0) + 1
        out.append({"id": e.id, "label": e.label, "kind": e.kind, "category": e.category, "condition": e.condition, "location": e.location,
                    "storage_id": e.storage_id, "department_id": e.department_id, **av})
    return {"items": out, "counts": counts}


@router.get("/equipment/{eid}/history")
async def asset_history(eid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Service history: inspections, maintenance notes, planned maintenance done, repairs and assignments, newest first."""
    from app.models.platform import Inspection
    a = await need(db, user, "equipment.read", request)
    e = await _equipment(db, a, eid)
    ev = []
    for i in (await db.execute(select(Inspection).where(Inspection.item_id == eid))).scalars():
        ev.append({"at": i.created_at, "type": "inspection", "text": f"Inspection: {i.result}" + (f" ({i.notes})" if i.notes else "")})
    for m in (await db.execute(select(MaintenanceRecord).where(MaintenanceRecord.item_id == eid))).scalars():
        ev.append({"at": m.created_at, "type": "maintenance", "text": m.action})
    for r in (await db.execute(select(RepairRequest).where(RepairRequest.equipment_id == eid))).scalars():
        ev.append({"at": r.created_at, "type": "repair", "text": f"Fault reported: {r.description} ({r.status})"})
    for s in (await db.execute(select(ServiceRecord).where(ServiceRecord.equipment_id == eid))).scalars():
        ev.append({"at": datetime.combine(s.done_on, datetime.min.time(), tzinfo=timezone.utc), "type": "service", "text": f"{s.description} (cost {s.cost:g})"})
    for g in (await db.execute(select(AssetAssignment).where(AssetAssignment.equipment_id == eid))).scalars():
        p = await db.get(Personnel, g.personnel_id)
        ev.append({"at": g.issued_at, "type": "assignment", "text": f"Issued to {p.service_no}" + (f", returned {_utc(g.returned_at):%d %b %Y}" if g.returned_at else "")})
    ev.sort(key=lambda x: _utc(x["at"]), reverse=True)
    cost = (await db.execute(select(func.coalesce(func.sum(ServiceRecord.cost), 0)).where(ServiceRecord.equipment_id == eid))).scalar_one()
    return {"item": {"id": e.id, "label": e.label, "kind": e.kind, **await availability_of(db, e)}, "service_cost": cost,
            "events": [{**x, "at": _utc(x["at"]).isoformat()} for x in ev]}


# ---- repairs and maintenance ------------------------------------------------------------------------------------------
class RepairIn(BaseModel):
    equipment_id: int | None = None
    vehicle_id: int | None = None
    description: str = Field(min_length=3, max_length=300)
    priority: str = Field(default="normal", pattern="^(low|normal|high)$")
    out_of_service: bool = False


async def _set_asset_state(db, rep: RepairRequest, broken: bool):
    if rep.equipment_id:
        e = await db.get(EquipmentItem, rep.equipment_id)
        if broken and e.status == "serviceable":
            e.status = "in_repair"
        elif not broken and e.status == "in_repair":
            e.status = "serviceable"
    else:
        v = await db.get(Vehicle, rep.vehicle_id)
        if broken and v.status == "available":
            v.status = "maintenance"
        elif not broken and v.status == "maintenance":
            v.status = "available"


async def _release_asset(db, rep):
    """After a repair closes: back in use unless another open repair still keeps it out of service."""
    col = RepairRequest.equipment_id if rep.equipment_id else RepairRequest.vehicle_id
    other = (await db.execute(select(RepairRequest).where(col == (rep.equipment_id or rep.vehicle_id), RepairRequest.id != rep.id,
                                                          RepairRequest.out_of_service, RepairRequest.status.in_(("open", "in_progress"))))).scalars().first()
    if rep.out_of_service and not other:
        await _set_asset_state(db, rep, False)


@router.post("/repairs", status_code=201)
async def report_fault(body: RepairIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Anyone who can see equipment records can report a fault."""
    a = await need(db, user, "equipment.read" if body.equipment_id else "logistics.read", request)
    data = body.model_dump()
    t = await _one_target(db, data, None)
    a.check(t.department_id)
    rep = RepairRequest(**data, requested_by=user.id)
    db.add(rep)
    await db.flush()
    if rep.out_of_service:
        await _set_asset_state(db, rep, True)
    name = getattr(t, "label", None) or t.reg_no
    audit.record(db, "repair_request.created", actor=user, entity="repair_request", entity_id=rep.id, after=dump(rep),
                 department_id=rep.department_id, summary=f"Fault reported on {name}: {rep.description[:60]}", ip=a.ip)
    await db.commit()
    return dump(rep)


class CompleteIn(BaseModel):
    cost: float = Field(ge=0)
    resolution: str = Field(min_length=3, max_length=300)


@router.post("/repairs/{rid}/complete")
async def complete_repair(rid: int, body: CompleteIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "maintenance.manage", request)
    rep = await db.get(RepairRequest, rid)
    if rep is None:
        raise HTTPException(404, "Repair not found.")
    a.check(rep.department_id)
    if rep.status not in ("open", "in_progress"):
        raise HTTPException(409, f"This repair is {rep.status}.")
    rep.status, rep.cost, rep.resolution, rep.closed_at = "done", body.cost, body.resolution, now()
    db.add(ServiceRecord(equipment_id=rep.equipment_id, vehicle_id=rep.vehicle_id, kind="repair", description=f"Repair: {body.resolution}",
                         cost=body.cost, repair_id=rep.id, done_on=today(), by_id=user.id, department_id=rep.department_id))
    if rep.equipment_id:
        db.add(MaintenanceRecord(item_id=rep.equipment_id, by_id=user.id, action=f"Repair completed: {body.resolution} (cost {body.cost:g})"))
    await _release_asset(db, rep)
    await db.flush()
    audit.record(db, "repair_request.completed", actor=user, entity="repair_request", entity_id=rep.id, after=dump(rep),
                 department_id=rep.department_id, summary=f"Repair #{rep.id} completed (cost {body.cost:g})", ip=a.ip)
    await db.commit()
    return dump(rep)


class DoneIn(BaseModel):
    note: str = Field(default="", max_length=200)
    cost: float = Field(default=0, ge=0)


@router.post("/maintenance-plans/{pid}/done")
async def plan_done(pid: int, request: Request, body: DoneIn = DoneIn(), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "maintenance.manage", request)
    p = await db.get(MaintenancePlan, pid)
    if p is None:
        raise HTTPException(404, "Maintenance plan not found.")
    a.check(p.department_id)
    before, t = dump(p), today()
    p.last_done, p.next_due = t, t + timedelta(days=p.interval_days)
    db.add(ServiceRecord(equipment_id=p.equipment_id, vehicle_id=p.vehicle_id, kind="planned", description=p.task + (f": {body.note}" if body.note else ""),
                         cost=body.cost, plan_id=p.id, done_on=t, by_id=user.id, department_id=p.department_id))
    if p.equipment_id:
        db.add(MaintenanceRecord(item_id=p.equipment_id, by_id=user.id, action=f"Planned maintenance: {p.task}" + (f" ({body.note})" if body.note else "")))
    await db.flush()
    audit.record(db, "maintenance_plan.done", actor=user, entity="maintenance_plan", entity_id=p.id, before=before, after=dump(p),
                 department_id=p.department_id, summary=f"Maintenance done: {p.task}; next due {p.next_due}", ip=a.ip)
    await db.commit()
    return dump(p)


@router.get("/maintenance/due")
async def maintenance_due(request: Request, days: int = 14, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "logistics.read", request)
    rows = (await db.execute(a.where(select(MaintenancePlan).where(MaintenancePlan.active, MaintenancePlan.next_due <= today() + timedelta(days=days)),
                                     MaintenancePlan.department_id).order_by(MaintenancePlan.next_due))).scalars().all()
    return [{**dump(p), "overdue": p.next_due < today()} for p in rows]


# ---- vehicles ------------------------------------------------------------------------------------------------------------
@router.post("/vehicle-trips/{tid}/complete")
async def complete_trip(tid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "logistics.manage", request)
    t = await db.get(VehicleTrip, tid)
    if t is None:
        raise HTTPException(404, "Trip not found.")
    v = await db.get(Vehicle, t.vehicle_id)
    a.check(v.department_id)
    if t.status != "planned":
        raise HTTPException(409, f"The trip is {t.status}.")
    before = dump(t)
    t.status = "done"
    v.odometer_km = round(v.odometer_km + t.distance_km, 1)
    audit.record(db, "vehicle_trip.completed", actor=user, entity="vehicle_trip", entity_id=t.id, before=before, after=dump(t),
                 department_id=v.department_id, summary=f"Trip '{t.purpose}' by {v.reg_no} completed ({t.distance_km:g} km)", ip=a.ip)
    await db.commit()
    return dump(t)


def trip_position(t: VehicleTrip, at: datetime) -> dict:
    s, e = _utc(t.starts_at), _utc(t.ends_at)
    k = min(1.0, max(0.0, (at - s).total_seconds() / max(1.0, (e - s).total_seconds())))
    (_, ox, oz), (_, dx, dz) = SITE[t.origin], SITE[t.destination]
    return {"x": round(ox + (dx - ox) * k, 3), "z": round(oz + (dz - oz) * k, 3), "progress": round(k, 3)}


@router.get("/vehicles/positions")
async def vehicle_positions(request: Request, at: datetime | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Simulated positions on the fictional site map: moving along a trip, or parked where the last trip ended."""
    a = await need(db, user, "logistics.read", request)
    at = _utc(at) or now()
    out = []
    for v in (await db.execute(a.where(select(Vehicle), Vehicle.department_id).order_by(Vehicle.reg_no))).scalars():
        trips = (await db.execute(select(VehicleTrip).where(VehicleTrip.vehicle_id == v.id, VehicleTrip.status != "cancelled",
                                                            VehicleTrip.starts_at <= at).order_by(VehicleTrip.starts_at.desc()))).scalars().all()
        cur = next((t for t in trips if _utc(t.ends_at) > at and t.status == "planned"), None)
        if cur:
            out.append({"id": v.id, "reg_no": v.reg_no, "status": "moving", "trip": cur.purpose, "from": cur.origin, "to": cur.destination, **trip_position(cur, at)})
        else:
            last = trips[0].destination if trips else "depot"
            out.append({"id": v.id, "reg_no": v.reg_no, "status": v.status if v.status != "available" else "parked", "at": last,
                        "x": SITE[last][1], "z": SITE[last][2], "progress": None})
    return {"at": at.isoformat(), "site": {k: {"label": n, "x": x, "z": z} for k, (n, x, z) in SITE.items()}, "vehicles": out}


# ---- report ------------------------------------------------------------------------------------------------------------
@router.get("/logistics/report")
async def logistics_report(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "logistics.read", request)
    items = (await db.execute(a.where(select(StockItem).where(StockItem.active), StockItem.department_id).order_by(StockItem.sku))).scalars().all()
    hand = await _on_hand(db, [i.id for i in items])
    rows, value = [], 0.0
    for it in items:
        q = hand.get(it.id, 0.0)
        f = await _forecast(db, it, q)
        value += q * it.unit_cost
        rows.append({"sku": it.sku, "name": it.name, "unit": it.unit, "on_hand": q, "min_level": it.min_level, "value": round(q * it.unit_cost, 2),
                     "daily_use": f["daily_use"], "days_of_cover": f["days_of_cover"], "reorder": f["reorder"], "reason": f["reason"]})
    since = now() - timedelta(days=30)
    dept_items = select(StockItem.id).where(StockItem.department_id.in_(a.depts)) if a.depts is not None else None
    mv = select(StockMovement.kind, func.count()).where(StockMovement.created_at >= since, StockMovement.status == "posted")
    if dept_items is not None:
        mv = mv.where(StockMovement.item_id.in_(dept_items))
    pend = select(func.count()).where(StockMovement.status == "pending")
    if dept_items is not None:
        pend = pend.where(StockMovement.item_id.in_(dept_items))
    reqs = a.where(select(Requisition.status, func.count()).group_by(Requisition.status), Requisition.department_id)
    vq = a.where(select(Vehicle.status, func.count()).group_by(Vehicle.status), Vehicle.department_id)
    fuel = (await db.execute(a.where(select(Vehicle.reg_no, func.sum(FuelRecord.amount), func.min(FuelRecord.odometer_km), func.max(FuelRecord.odometer_km))
                                     .join(Vehicle, Vehicle.id == FuelRecord.vehicle_id).where(FuelRecord.day >= since.date()).group_by(Vehicle.reg_no),
                                     Vehicle.department_id))).all()
    due = (await db.execute(a.where(select(func.count()).where(MaintenancePlan.active, MaintenancePlan.next_due <= today() + timedelta(days=7)),
                                    MaintenancePlan.department_id))).scalar_one()
    rep = (await db.execute(a.where(select(func.count()).where(RepairRequest.status.in_(("open", "in_progress"))), RepairRequest.department_id))).scalar_one()
    cost = (await db.execute(a.where(select(func.coalesce(func.sum(ServiceRecord.cost), 0)).where(ServiceRecord.done_on >= since.date()),
                                     ServiceRecord.department_id))).scalar_one()
    return {"stock": rows, "stock_value": round(value, 2), "reorder_count": sum(r["reorder"] for r in rows),
            "movements_30d": dict((await db.execute(mv.group_by(StockMovement.kind))).all()),
            "pending_adjustments": (await db.execute(pend)).scalar_one(),
            "requisitions": dict((await db.execute(reqs)).all()), "vehicles": dict((await db.execute(vq)).all()),
            "fuel_30d": [{"reg_no": r, "amount": round(s, 1), "per_100km": round(100 * s / (hi - lo), 1) if hi and lo is not None and hi > lo else None}
                         for r, s, lo, hi in fuel],
            "maintenance_due_7d": due, "repairs_open": rep, "service_cost_30d": round(cost, 2),
            "explanation": "Stock from posted movements only; forecasts use net issues of the last 30 days; fuel per 100 km from the odometer readings of the period."}
