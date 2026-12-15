"""Engineering, medical support and emergency coordination (expansion Phase 9). Fictional and educational only.

Records are declared resources; workflows:

  engineering   inspections are scored on save (services/support.py) and update the asset's condition
                POST /api/work-orders/request (any staff), POST /api/work-orders/{id}/complete (materials are issued
                from Phase 8 stock), GET /api/engineering/report, GET /api/engineering/checklists
  medical       POST /api/medical/incidents/report (any staff; details stay with medical staff)
                POST /api/medical/requests (any staff), GET /api/medical/requests/mine
                POST /api/referrals/{id}/transport (books an ambulance trip), GET /api/medical/summary, /api/medical/cover
  emergency     POST /api/emergency/incidents/{id}/sitreps (level computed and explained), /status, /resources
                POST /api/incident-resources/{id}/release, GET /api/emergency/resources, /api/emergency/incidents/{id}/report
"""
from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.logistics import SITE, SITES, MovementIn, _trip_rules, availability_of, create_movement
from app.auth.deps import current_user
from app.database.session import get_db
from app.models.foundation import AuditEntry
from app.models.logistics import StockItem, StockLevel, Vehicle, VehicleTrip
from app.models.personnel import Personnel, ScheduleEntry
from app.models.platform import EquipmentItem, User
from app.models.support import (EmergencyIncident, IncidentResource, InfrastructureAsset, InfrastructureInspection, InfrastructureReading,
                                MedicalFacilityStatus, MedicalIncident, MedicalRequest, RecoveryTask, Referral, Shelter, SituationReport,
                                WorkOrder)
from app.models.training import Facility
from app.services import audit, support
from app.services.permissions import Access, access, grants
from app.services.resources import F, Resource, dump, need, register

router = APIRouter(prefix="/api", tags=["Support"])
now = lambda: datetime.now(timezone.utc)  # noqa: E731
today = lambda: now().date()  # noqa: E731

INFRA_KINDS = {"road": "Road", "bridge": "Bridge", "building": "Building", "water_system": "Water system", "power_system": "Electricity system", "drainage": "Drainage"}
INCIDENT_KINDS = {"flood": "Flooding", "landslide": "Landslide", "earthquake": "Earthquake", "fire": "Fire", "severe_weather": "Severe weather",
                  "infrastructure_damage": "Infrastructure damage", "community": "Community emergency"}
SITE_CHOICES = {"": "-", **SITES}


def _utc(v):
    return v.replace(tzinfo=timezone.utc) if isinstance(v, datetime) and v.tzinfo is None else v


async def any_of(db, user, request, *perms) -> Access:
    """The first of the permissions the account holds (for actions any staff member may take)."""
    for p in perms:
        a = await access(db, user, p, request)
        if a is not None:
            return a
    raise HTTPException(403, "You do not have permission to do this.")


async def _copy_dept(db, a: Access, data, obj, fk, model):
    """The record belongs to its parent's department; the caller must have access to it."""
    v = data.get(fk, getattr(obj, fk, None))
    parent = await db.get(model, v) if v is not None else None
    if v is not None and parent is None:
        raise HTTPException(404, f"{model.__name__} not found.")
    if parent is not None:
        data["department_id"] = parent.department_id
        a.check(parent.department_id)
    return parent


# ---- engineering hooks ----------------------------------------------------------------------------------------------
async def _asset_rules(db, a, data, obj):
    if data.get("site") == "":
        data["site"] = None


async def _inspection_rules(db, a: Access, data, obj):
    asset = await _copy_dept(db, a, data, obj, "asset_id", InfrastructureAsset)
    try:
        r = support.score_inspection(asset.kind, data.get("ratings") or {})
    except ValueError as e:
        raise HTTPException(422, str(e))
    data.update(score=r["score"], condition=r["condition"], recommendation=r["recommendation"], breakdown=r["breakdown"], inspector_id=a.user.id)


async def _inspection_after(db, a, obj, before):
    asset = await db.get(InfrastructureAsset, obj.asset_id)
    asset.condition, asset.score = obj.condition, obj.score
    asset.last_inspected = max(obj.day, asset.last_inspected or obj.day)
    order = {"operational": 0, "restricted": 1, "closed": 2}
    sug = "closed" if any(p["critical"] and p["rating"] == 0 for p in obj.breakdown) else "restricted" if obj.condition in ("poor", "critical") else "operational"
    if order[sug] > order[asset.status]:          # an inspection can restrict or close, never reopen by itself
        asset.status = sug


async def _reading_rules(db, a, data, obj):
    asset = await _copy_dept(db, a, data, obj, "asset_id", InfrastructureAsset)
    allowed = support.METRICS_FOR.get(asset.kind, [])
    if data["metric"] not in allowed:
        raise HTTPException(422, f"A {INFRA_KINDS[asset.kind].lower()} records: {', '.join(allowed) or 'no readings'}.")
    data["state"] = support.reading_state(data["metric"], data["value"])
    data["recorded_by"] = a.user.id


async def _work_rules(db, a, data, obj):
    await _copy_dept(db, a, data, obj, "asset_id", InfrastructureAsset)
    if data.get("status") == "done":
        raise HTTPException(422, "Work is completed with 'Complete' (hours, cost, materials), not by editing it.")
    if obj is None:
        data["requested_by"] = a.user.id
    elif obj.status in ("done", "cancelled") and data:
        raise HTTPException(409, f"This work order is {obj.status}.")


# ---- medical hooks ------------------------------------------------------------------------------------------------------
async def _bed_rules(db, a, data, obj):
    fac = await _copy_dept(db, a, data, obj, "facility_id", Facility)
    if fac.kind != "medical":
        raise HTTPException(422, "Bed status is kept for medical facilities only.")
    total, free = data.get("beds_total", getattr(obj, "beds_total", 0)), data.get("beds_available", getattr(obj, "beds_available", 0))
    if free > total:
        raise HTTPException(422, "More beds available than the facility has.")
    data["updated_at"] = now()


async def _incident_med_rules(db, a, data, obj):
    pid = data.get("personnel_id", getattr(obj, "personnel_id", None))
    if pid is not None:
        await _copy_dept(db, a, data, obj, "personnel_id", Personnel)
    elif obj is None:
        data["department_id"] = a.user.department_id
    if obj is None:
        data["reported_by"] = a.user.id


async def _referral_rules(db, a, data, obj):
    if obj is None:
        if data.get("incident_id") is None and data.get("personnel_id") is None:
            raise HTTPException(422, "A referral is for a recorded incident or a person.")
        if data.get("incident_id") is not None:
            inc = await db.get(MedicalIncident, data["incident_id"])
            data["personnel_id"] = data.get("personnel_id") or inc.personnel_id
            data["department_id"] = inc.department_id
            a.check(inc.department_id)
        else:
            await _copy_dept(db, a, data, None, "personnel_id", Personnel)
        data["created_by"] = a.user.id
    elif data.get("status") == "in_transit" and not obj.trip_id:
        raise HTTPException(422, "Book transport first (it sets the referral in transit).")


async def _request_rules(db, a, data, obj):
    if obj is not None and data.get("status") in ("accepted", "done", "declined"):
        data["handled_by"] = a.user.id


# ---- emergency hooks ---------------------------------------------------------------------------------------------------
async def _emergency_rules(db, a, data, obj):
    if data.get("site") == "":
        data["site"] = None
    if obj is None:
        n = (await db.execute(select(func.count(EmergencyIncident.id)))).scalar_one() + 1
        data["code"] = f"EI-{n:04d}"
        data["exercise"] = True
        data["status"] = "reported"
    elif obj.status == "closed" and data:
        raise HTTPException(409, "A closed incident cannot be changed.")


async def _shelter_rules(db, a, data, obj):
    if data.get("site") == "":
        data["site"] = None
    cap, occ = data.get("capacity", getattr(obj, "capacity", 0)), data.get("occupancy", getattr(obj, "occupancy", 0))
    if occ > cap:
        raise HTTPException(422, f"Occupancy {occ} is more than the capacity {cap}.")
    st = data.get("status", getattr(obj, "status", "open"))
    if st != "closed":
        data["status"] = "full" if cap and occ >= cap else "open"
    if data.get("incident_id") is not None:
        await _copy_dept(db, a, data, obj, "incident_id", EmergencyIncident)


async def _recovery_rules(db, a, data, obj):
    await _copy_dept(db, a, data, obj, "incident_id", EmergencyIncident)
    p, st = data.get("progress"), data.get("status")
    if p is not None:
        data["status"] = "done" if p >= 100 else "in_progress" if p > 0 else (st or "open")
    if st == "done":
        data["progress"] = 100


EN, MD, EM = "Engineering", "Medical", "Emergency"
register(
    Resource("infrastructure_assets", "infrastructure_asset", "Infrastructure", InfrastructureAsset, "engineering.read", "engineering.manage", module=EN,
             dept="department_id", search=["code", "name", "location"], order=["code"], label="code", validate=_asset_rules,
             readonly=["condition", "score", "last_inspected"], description="Roads, bridges, buildings, water, electricity and drainage (fictional site).",
             fields=[F("code", "Code", required=True, max_len=20), F("name", "Name", required=True), F("kind", "Kind", "choice", required=True, choices=INFRA_KINDS),
                     F("location", "Location", default="", max_len=120), F("site", "Site map point", "choice", choices=SITE_CHOICES, list_view=False),
                     F("status", "Status", "choice", default="operational", choices={"operational": "Operational", "restricted": "Restricted", "closed": "Closed"}),
                     F("facility_id", "Facility", "ref", ref="facilities", list_view=False), F("department_id", "Department", "ref", ref="departments"),
                     F("notes", "Notes", "text", default="", list_view=False)]),
    Resource("infrastructure_inspections", "infrastructure_inspection", "Inspections", InfrastructureInspection, "engineering.read", "engineering.manage",
             module=EN, dept="department_id", order=["-day"], validate=_inspection_rules, after=_inspection_after, editable=False,
             readonly=["score", "condition", "recommendation", "inspector_id"],
             description="Rate every check of the asset's checklist 0-3 (see /api/engineering/checklists); scored and explained on save.",
             fields=[F("asset_id", "Asset", "ref", required=True, ref="infrastructure_assets"), F("day", "Day", "date", required=True),
                     F("ratings", "Ratings", "json", required=True, list_view=False, help="{check key: 0..3}"), F("findings", "Findings", "text", default="", list_view=False)]),
    Resource("infrastructure_readings", "infrastructure_reading", "System readings", InfrastructureReading, "engineering.read", "engineering.manage",
             module=EN, dept="department_id", order=["-at"], validate=_reading_rules, editable=False, readonly=["state", "at", "recorded_by"],
             fields=[F("asset_id", "Asset", "ref", required=True, ref="infrastructure_assets"),
                     F("metric", "Metric", "choice", required=True, choices={k: v[3] + " (" + v[0] + ")" for k, v in support.READINGS.items()}),
                     F("value", "Value", "float", required=True)]),
    Resource("work_orders", "work_order", "Work orders", WorkOrder, "engineering.read", "engineering.manage", module=EN, dept="department_id",
             order=["-created_at"], label="title", search=["title"], validate=_work_rules,
             readonly=["hours", "cost", "materials", "requested_by", "created_at", "closed_at", "resolution"],
             description="Maintenance requests and repairs on infrastructure. Completing one issues its materials from stock.",
             fields=[F("asset_id", "Asset", "ref", required=True, ref="infrastructure_assets"), F("title", "Title", required=True),
                     F("description", "Description", "text", default="", list_view=False),
                     F("priority", "Priority", "choice", default="normal", choices={"low": "Low", "normal": "Normal", "high": "High", "urgent": "Urgent"}),
                     F("status", "Status", "choice", default="open", choices={"open": "Open", "in_progress": "In progress", "cancelled": "Cancelled"}),
                     F("assigned_to", "Assigned to", "ref", ref="users"), F("team", "Team", default="", max_len=80),
                     F("estimated_hours", "Estimated hours", "float", default=0, min=0)]),
    Resource("medical_facility_status", "medical_facility_status", "Medical facilities", MedicalFacilityStatus, "medical.read", "medical.manage",
             module=MD, dept="department_id", order=["facility_id"], validate=_bed_rules, readonly=["updated_at"],
             fields=[F("facility_id", "Facility (kind medical)", "ref", required=True, ref="facilities"), F("beds_total", "Beds", "int", default=0, min=0, max=1000),
                     F("beds_available", "Beds free", "int", default=0, min=0, max=1000),
                     F("status", "Status", "choice", default="open", choices={"open": "Open", "limited": "Limited", "closed": "Closed"}),
                     F("services", "Services", default="", max_len=200)]),
    Resource("medical_incidents", "medical_incident", "Medical incidents", MedicalIncident, "medical.read", "medical.manage", module=MD,
             dept="department_id", order=["-at"], validate=_incident_med_rules, readonly=["reported_by"],
             description="Protected: medical staff only. Others report incidents without seeing records.",
             private=True, fields=[F("at", "When", "datetime", required=True), F("personnel_id", "Person", "ref", ref="personnel"), F("location", "Where", default="", max_len=120),
                     F("kind", "Kind", "choice", required=True, choices={"injury": "Injury", "illness": "Illness", "heat": "Heat illness", "other": "Other"}),
                     F("severity", "Severity", "choice", default="minor", choices={"minor": "Minor", "moderate": "Moderate", "serious": "Serious"}),
                     F("brief", "Reported as", default="", max_len=200), F("details", "Assessment (confidential)", "text", default="", list_view=False),
                     F("treatment", "Treatment (confidential)", "text", default="", list_view=False),
                     F("outcome", "Outcome", "choice", default="open", choices={"open": "Open", "returned": "Returned to duty", "rest": "Rest", "referred": "Referred", "evacuated": "Evacuated"}),
                     F("emergency_id", "Emergency incident", "ref", ref="emergency_incidents", list_view=False)]),
    Resource("medical_requests", "medical_request", "Medical requests", MedicalRequest, "medical.read", "medical.manage", module=MD, dept="department_id",
             order=["-created_at"], creatable=False, validate=_request_rules, readonly=["kind", "details", "needed_at", "requested_by", "handled_by", "created_at"],
             private=True, fields=[F("status", "Status", "choice", default="open", choices={"open": "Open", "accepted": "Accepted", "done": "Done", "declined": "Declined"}),
                     F("response", "Response", default="", max_len=300)]),
    Resource("referrals", "referral", "Referrals", Referral, "medical.read", "medical.manage", module=MD, dept="department_id", order=["-created_at"],
             validate=_referral_rules, readonly=["trip_id", "created_by", "created_at"], description="Referral coordination; transport is booked as a vehicle trip.",
             private=True, fields=[F("incident_id", "Medical incident", "ref", ref="medical_incidents"), F("personnel_id", "Person", "ref", ref="personnel"),
                     F("to_facility", "To (fictional facility)", required=True, max_len=120), F("reason", "Reason (confidential)", default="", max_len=300, list_view=False),
                     F("urgency", "Urgency", "choice", default="routine", choices={"routine": "Routine", "urgent": "Urgent", "emergency": "Emergency"}),
                     F("status", "Status", "choice", default="requested", choices={"requested": "Requested", "accepted": "Accepted", "in_transit": "In transit",
                                                                                     "completed": "Completed", "cancelled": "Cancelled"})]),
    Resource("emergency_incidents", "emergency_incident", "Incidents", EmergencyIncident, "emergency.read", "emergency.manage", module=EM, dept="department_id",
             order=["-started_at"], label="code", search=["code", "title", "location"], validate=_emergency_rules,
             readonly=["code", "level", "status", "exercise", "closed_at"],
             description="Fictional emergencies for education and exercises. Level comes from situation reports; status changes through the workflow.",
             fields=[F("title", "Title", required=True), F("kind", "Kind", "choice", required=True, choices=INCIDENT_KINDS),
                     F("site", "Site map point", "choice", choices=SITE_CHOICES, list_view=False), F("location", "Location", default="", max_len=120),
                     F("started_at", "Started", "datetime", required=True), F("description", "Description", "text", default="", list_view=False),
                     F("lead_id", "Lead", "ref", ref="users"), F("department_id", "Department", "ref", ref="departments")]),
    Resource("situation_reports", "situation_report", "Situation reports", SituationReport, "emergency.read", "emergency.manage", module=EM,
             via=("incident_id", EmergencyIncident, "department_id"), order=["-at"], creatable=False, editable=False,
             readonly=["incident_id", "at", "affected", "displaced", "injured", "access", "level", "summary", "by_id"], fields=[F("incident_id", "Incident", "ref", ref="emergency_incidents")]),
    Resource("incident_resources", "incident_resource", "Committed resources", IncidentResource, "emergency.read", "emergency.manage", module=EM,
             via=("incident_id", EmergencyIncident, "department_id"), order=["-at"], creatable=False, editable=False,
             readonly=["incident_id", "kind", "ref_id", "quantity", "description", "trip_id", "movement_id", "status", "at"], fields=[F("incident_id", "Incident", "ref", ref="emergency_incidents")]),
    Resource("shelters", "shelter", "Shelters", Shelter, "emergency.read", "emergency.manage", module=EM, dept="department_id", order=["name"], label="name",
             validate=_shelter_rules, readonly=["status"],
             fields=[F("name", "Name", required=True, max_len=80), F("incident_id", "Incident", "ref", ref="emergency_incidents"), F("facility_id", "Facility", "ref", ref="facilities", list_view=False),
                     F("site", "Site map point", "choice", choices=SITE_CHOICES, list_view=False), F("capacity", "Capacity", "int", default=0, min=0, max=100000),
                     F("occupancy", "Occupancy", "int", default=0, min=0, max=100000), F("water_ok", "Water", "bool", default=True), F("sanitation_ok", "Sanitation", "bool", default=True),
                     F("department_id", "Department", "ref", ref="departments")]),
    Resource("recovery_tasks", "recovery_task", "Recovery", RecoveryTask, "emergency.read", "emergency.manage", module=EM, dept="department_id", order=["incident_id", "due"],
             label="title", validate=_recovery_rules,
             fields=[F("incident_id", "Incident", "ref", required=True, ref="emergency_incidents"), F("title", "Task", required=True),
                     F("kind", "Kind", "choice", required=True, choices={"access": "Restore access", "infrastructure": "Repair infrastructure", "water": "Restore water",
                                                                        "power": "Restore power", "shelter": "Rehouse", "clean_up": "Clean up", "other": "Other"}),
                     F("asset_id", "Infrastructure", "ref", ref="infrastructure_assets", list_view=False), F("work_order_id", "Work order", "ref", ref="work_orders", list_view=False),
                     F("progress", "Progress (%)", "int", default=0, min=0, max=100),
                     F("status", "Status", "choice", default="open", choices={"open": "Open", "in_progress": "In progress", "done": "Done"}), F("due", "Due", "date")]),
)


# ---- engineering workflows ------------------------------------------------------------------------------------------------
@router.get("/engineering/checklists")
async def checklists(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await need(db, user, "engineering.read", request)
    return {k: {"label": INFRA_KINDS[k], "every_days": support.INSPECT_EVERY[k], "checks": [{"key": a, "label": b, "critical": c} for a, b, c in v]}
            for k, v in support.CHECKLISTS.items()}


class WorkRequestIn(BaseModel):
    asset_id: int
    title: str = Field(min_length=3, max_length=120)
    description: str = Field(default="", max_length=2000)
    priority: str = Field(default="normal", pattern="^(low|normal|high|urgent)$")


@router.post("/work-orders/request", status_code=201)
async def request_work(body: WorkRequestIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Any staff member can ask for maintenance on infrastructure."""
    a = await any_of(db, user, request, "engineering.read", "personnel.read", "logistics.read", "emergency.read")
    asset = await db.get(InfrastructureAsset, body.asset_id)
    if asset is None:
        raise HTTPException(404, "Asset not found.")
    w = WorkOrder(**body.model_dump(), requested_by=user.id, department_id=asset.department_id)
    db.add(w)
    await db.flush()
    audit.record(db, "work_order.requested", actor=user, entity="work_order", entity_id=w.id, after=dump(w), department_id=w.department_id,
                 summary=f"Maintenance requested on {asset.code}: {w.title}", ip=a.ip)
    await db.commit()
    return dump(w)


class Material(BaseModel):
    item_id: int
    quantity: float = Field(gt=0)
    location_id: int


class WorkDoneIn(BaseModel):
    hours: float = Field(ge=0)
    cost: float = Field(ge=0)
    resolution: str = Field(min_length=3, max_length=300)
    materials: list[Material] = Field(default_factory=list, max_length=30)
    restore: str | None = Field(default=None, pattern="^(operational|restricted)$")


@router.post("/work-orders/{wid}/complete")
async def complete_work(wid: int, body: WorkDoneIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "engineering.manage", request)
    w = await db.get(WorkOrder, wid)
    if w is None:
        raise HTTPException(404, "Work order not found.")
    a.check(w.department_id)
    if w.status not in ("open", "in_progress"):
        raise HTTPException(409, f"This work order is {w.status}.")
    used = []
    for m in body.materials:       # engineering resource tracking: materials leave stock as issues
        mv = await create_movement(db, a, MovementIn(kind="issue", item_id=m.item_id, quantity=m.quantity, from_location_id=m.location_id,
                                                     reference=f"WO-{w.id}", reason="Engineering work"))
        used.append({**m.model_dump(), "movement_id": mv.id})
    before = dump(w)
    w.status, w.hours, w.cost, w.resolution, w.closed_at, w.materials = "done", body.hours, body.cost, body.resolution, now(), used
    asset = await db.get(InfrastructureAsset, w.asset_id)
    if body.restore:
        asset.status = body.restore
    w.restores = body.restore
    await db.flush()
    audit.record(db, "work_order.completed", actor=user, entity="work_order", entity_id=w.id, before=before, after=dump(w), department_id=w.department_id,
                 summary=f"Work order {w.title} on {asset.code} completed ({body.hours:g} h, cost {body.cost:g}, {len(used)} materials)", ip=a.ip)
    await db.commit()
    return dump(w)


@router.get("/engineering/report")
async def engineering_report(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Infrastructure condition report: condition and status by kind, inspections due, alarms, open work, costs."""
    a = await need(db, user, "engineering.read", request)
    assets = (await db.execute(a.where(select(InfrastructureAsset), InfrastructureAsset.department_id).order_by(InfrastructureAsset.code))).scalars().all()
    t, rows, by_kind = today(), [], {}
    for x in assets:
        due = (x.last_inspected + timedelta(days=support.INSPECT_EVERY[x.kind])) if x.last_inspected else None
        last = (await db.execute(select(InfrastructureReading).where(InfrastructureReading.asset_id == x.id).order_by(InfrastructureReading.at.desc()))).scalars().all()
        latest = {}
        for r in last:
            latest.setdefault(r.metric, r)
        alarms = [f"{support.READINGS[m][3]} {r.value:g}{support.READINGS[m][0]} ({r.state})" for m, r in latest.items() if r.state != "ok"]
        open_w = (await db.execute(select(func.count()).where(WorkOrder.asset_id == x.id, WorkOrder.status.in_(("open", "in_progress"))))).scalar_one()
        rows.append({"id": x.id, "code": x.code, "name": x.name, "kind": x.kind, "condition": x.condition, "score": x.score, "status": x.status,
                     "inspection_due": due.isoformat() if due else "never inspected", "overdue": due is None or due < t, "alarms": alarms, "readings": len(latest), "open_work": open_w})
        k = by_kind.setdefault(x.kind, {"assets": 0, "good": 0, "fair": 0, "poor": 0, "critical": 0, "unknown": 0, "closed": 0, "restricted": 0})
        k["assets"] += 1; k[x.condition] += 1
        if x.status != "operational":
            k[x.status] += 1
    since = t - timedelta(days=30)
    cost = (await db.execute(a.where(select(func.coalesce(func.sum(WorkOrder.cost), 0), func.coalesce(func.sum(WorkOrder.hours), 0))
                                     .where(WorkOrder.status == "done", WorkOrder.closed_at >= datetime.combine(since, time(0), tzinfo=timezone.utc)), WorkOrder.department_id))).one()
    return {"assets": rows, "by_kind": by_kind, "overdue_inspections": sum(r["overdue"] for r in rows), "alarms": sum(len(r["alarms"]) for r in rows),
            "open_work": sum(r["open_work"] for r in rows), "work_cost_30d": round(cost[0], 2), "work_hours_30d": round(cost[1], 1),
            "explanation": "Condition from the latest inspection (mean of checks rated 0-3; a failed critical check makes it critical). "
                           "Inspection intervals: " + ", ".join(f"{INFRA_KINDS[k].lower()} {d} days" for k, d in support.INSPECT_EVERY.items()) + "."}


# ---- medical workflows ------------------------------------------------------------------------------------------------------
class IncidentReportIn(BaseModel):
    personnel_id: int | None = None
    location: str = Field(default="", max_length=120)
    kind: str = Field(pattern="^(injury|illness|heat|other)$")
    severity: str = Field(default="minor", pattern="^(minor|moderate|serious)$")
    brief: str = Field(min_length=3, max_length=200)
    emergency_id: int | None = None


@router.post("/medical/incidents/report", status_code=201)
async def report_incident(body: IncidentReportIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Any staff member reports an injury or illness; only medical staff can read the record."""
    a = await any_of(db, user, request, "medical.manage", "personnel.read", "emergency.read")
    data = body.model_dump()
    if body.personnel_id is not None:
        p = await db.get(Personnel, body.personnel_id)
        if p is None:
            raise HTTPException(404, "Person not found.")
        data["department_id"] = p.department_id
    else:
        data["department_id"] = user.department_id
    if body.emergency_id is not None and not await db.get(EmergencyIncident, body.emergency_id):
        raise HTTPException(404, "Emergency incident not found.")
    m = MedicalIncident(**data, reported_by=user.id)
    db.add(m)
    await db.flush()
    # the audit entry holds no medical detail
    audit.record(db, "medical_incident.reported", actor=user, entity="medical_incident", entity_id=m.id, department_id=m.department_id,
                 summary=f"Medical incident #{m.id} reported ({m.kind}, {m.severity})", ip=a.ip)
    await db.commit()
    return {"id": m.id, "status": "reported", "message": "Reported to medical staff."}


class MedRequestIn(BaseModel):
    kind: str = Field(pattern="^(consultation|supplies|event_cover|transport)$")
    details: str = Field(min_length=3, max_length=300)
    needed_at: datetime | None = None


@router.post("/medical/requests", status_code=201)
async def medical_request(body: MedRequestIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await any_of(db, user, request, "medical.manage", "personnel.read", "emergency.read", "training.read")
    r = MedicalRequest(**body.model_dump(), requested_by=user.id, department_id=user.department_id)
    db.add(r)
    await db.flush()
    audit.record(db, "medical_request.created", actor=user, entity="medical_request", entity_id=r.id, after=dump(r), department_id=r.department_id,
                 summary=f"Medical request ({r.kind})", ip=a.ip, protect=True)
    await db.commit()
    return dump(r)


@router.get("/medical/requests/mine")
async def my_medical_requests(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(MedicalRequest).where(MedicalRequest.requested_by == user.id).order_by(MedicalRequest.created_at.desc()))).scalars().all()
    return [dump(r) for r in rows]


async def book_trip(db, a: Access, *, vehicle_id=None, categories=("ambulance",), origin, destination, starts_at=None, purpose, driver_id=None) -> VehicleTrip:
    """Books a Phase 8 trip (same rules: no double booking, vehicle available). Without a vehicle, the first free one of the categories."""
    starts_at = _utc(starts_at) or now()
    cands = [await db.get(Vehicle, vehicle_id)] if vehicle_id else \
        (await db.execute(a.where(select(Vehicle).where(Vehicle.category.in_(categories), Vehicle.status == "available"), Vehicle.department_id).order_by(Vehicle.reg_no))).scalars().all()
    last = None
    for v in cands:
        if v is None:
            raise HTTPException(404, "Vehicle not found.")
        data = {"vehicle_id": v.id, "driver_id": driver_id, "purpose": purpose, "origin": origin, "destination": destination, "starts_at": starts_at, "status": "planned", "distance_km": 0}
        try:
            await _trip_rules(db, a, data, None)
        except HTTPException as e:
            last = e
            continue
        t = VehicleTrip(**data)
        db.add(t)
        await db.flush()
        audit.record(db, "vehicle_trip.created", actor=a.user, entity="vehicle_trip", entity_id=t.id, after=dump(t), department_id=v.department_id,
                     summary=f"Trip booked for {v.reg_no}: {purpose}", ip=a.ip)
        return t
    raise last or HTTPException(409, "No " + "/".join(categories).replace("_", " ") + " is available.")


class TransportIn(BaseModel):
    vehicle_id: int | None = None
    origin: str
    destination: str
    starts_at: datetime | None = None


@router.post("/referrals/{rid}/transport", status_code=201)
async def referral_transport(rid: int, body: TransportIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "medical.manage", request)
    r = await db.get(Referral, rid)
    if r is None:
        raise HTTPException(404, "Referral not found.")
    a.check(r.department_id)
    if r.status not in ("requested", "accepted"):
        raise HTTPException(409, f"The referral is {r.status}.")
    if body.origin not in SITE or body.destination not in SITE:
        raise HTTPException(422, "Origin and destination must be site map points.")
    t = await book_trip(db, a, vehicle_id=body.vehicle_id, origin=body.origin, destination=body.destination, starts_at=body.starts_at,
                        purpose=f"Medical transport (referral #{r.id}, {r.urgency})")
    r.trip_id, r.status = t.id, "in_transit"
    audit.record(db, "referral.transport", actor=user, entity="referral", entity_id=r.id, department_id=r.department_id,
                 summary=f"Transport booked for referral #{r.id} (trip #{t.id})", ip=a.ip)
    await db.commit()
    return {"referral": dump(r), "trip": dump(t)}


@router.get("/medical/cover")
async def medical_cover(request: Request, day: date | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Medical personnel scheduling: who is on duty at each medical facility (Phase 6 schedule), and gaps."""
    await any_of(db, user, request, "medical.read", "emergency.read")
    day = day or today()
    t0 = datetime.combine(day, time(0), tzinfo=timezone.utc)
    facs = (await db.execute(select(Facility).where(Facility.kind == "medical", Facility.active).order_by(Facility.name))).scalars().all()
    out = []
    for f in facs:
        rows = (await db.execute(select(ScheduleEntry, Personnel).join(Personnel, Personnel.id == ScheduleEntry.personnel_id)
                                 .where(ScheduleEntry.facility_id == f.id, ScheduleEntry.kind == "duty", ScheduleEntry.status != "cancelled",
                                        ScheduleEntry.starts_at < t0 + timedelta(days=1), ScheduleEntry.ends_at > t0).order_by(ScheduleEntry.starts_at))).all()
        shifts = [{"service_no": p.service_no, "name": p.full_name, "from": _utc(e.starts_at).isoformat(), "to": _utc(e.ends_at).isoformat()} for e, p in rows]
        covered = sum(min(_utc(e.ends_at), t0 + timedelta(days=1)).timestamp() - max(_utc(e.starts_at), t0).timestamp() for e, _ in rows) / 3600
        out.append({"facility_id": f.id, "facility": f.name, "shifts": shifts, "hours_covered": round(min(24, covered), 1), "gap": covered < 24})
    return {"day": day.isoformat(), "facilities": out, "explanation": "Duty entries at medical facilities; overlapping shifts can make the sum reach 24 h before every hour is covered."}


@router.get("/medical/summary")
async def medical_summary(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Counts without names or medical detail, facility beds, medical stock alerts and medical equipment availability."""
    a = await any_of(db, user, request, "medical.read", "emergency.read", "personnel.read")
    since = now() - timedelta(days=30)
    q = a.where(select(MedicalIncident.kind, MedicalIncident.severity, MedicalIncident.outcome).where(MedicalIncident.at >= since), MedicalIncident.department_id)
    by = {"kind": {}, "severity": {}, "outcome": {}}
    for k, s, o in (await db.execute(q)).all():
        for key, v in (("kind", k), ("severity", s), ("outcome", o)):
            by[key][v] = by[key].get(v, 0) + 1
    beds = [{"facility_id": b.facility_id, "facility": (await db.get(Facility, b.facility_id)).name, "beds_total": b.beds_total, "beds_available": b.beds_available, "status": b.status}
            for b in (await db.execute(select(MedicalFacilityStatus))).scalars()]
    stock = []
    for it in (await db.execute(select(StockItem).where(StockItem.category == "medical", StockItem.active).order_by(StockItem.sku))).scalars():
        q = (await db.execute(select(func.coalesce(func.sum(StockLevel.quantity), 0)).where(StockLevel.item_id == it.id))).scalar_one()
        stock.append({"sku": it.sku, "name": it.name, "on_hand": q, "min_level": it.min_level, "low": q <= it.min_level})
    equip = {}
    for e in (await db.execute(select(EquipmentItem).where(EquipmentItem.category == "medical"))).scalars():
        s = (await availability_of(db, e))["state"]
        equip[s] = equip.get(s, 0) + 1
    return {"incidents_30d": by, "beds": beds, "medical_stock": stock, "medical_equipment": equip,
            "open_requests": (await db.execute(select(func.count()).where(MedicalRequest.status.in_(("open", "accepted"))))).scalar_one(),
            "open_referrals": (await db.execute(select(func.count()).where(Referral.status.in_(("requested", "accepted", "in_transit"))))).scalar_one()}


# ---- emergency workflows -----------------------------------------------------------------------------------------------------
async def _incident(db, a, iid) -> EmergencyIncident:
    i = await db.get(EmergencyIncident, iid)
    if i is None:
        raise HTTPException(404, "Incident not found.")
    a.check(i.department_id)
    return i


class SitrepIn(BaseModel):
    affected: int = Field(ge=0, le=10_000_000)
    displaced: int = Field(ge=0, le=10_000_000)
    injured: int = Field(ge=0, le=1_000_000)
    damaged_assets: list[int] = Field(default_factory=list, max_length=200)
    access: str = Field(default="open", pattern="^(open|limited|cut)$")
    needs: dict[str, float] = Field(default_factory=dict)
    summary: str = Field(default="", max_length=4000)


NEEDS = {"water_litres", "shelter_places", "medical_teams", "vehicles", "rations"}


@router.post("/emergency/incidents/{iid}/sitreps", status_code=201)
async def add_sitrep(iid: int, body: SitrepIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "emergency.manage", request)
    inc = await _incident(db, a, iid)
    if inc.status == "closed":
        raise HTTPException(409, "The incident is closed.")
    bad = set(body.needs) - NEEDS
    if bad or any(v < 0 for v in body.needs.values()):
        raise HTTPException(422, "Needs: " + ", ".join(sorted(NEEDS)) + " with quantities of 0 or more.")
    damaged = []
    for aid in body.damaged_assets:
        x = await db.get(InfrastructureAsset, aid)
        if x is None:
            raise HTTPException(404, f"Infrastructure asset {aid} not found.")
        damaged.append({"code": x.code, "kind": x.kind, "condition": x.condition})
    r = support.assess(body.affected, body.displaced, body.injured, damaged, body.access)
    s = SituationReport(incident_id=iid, **body.model_dump(), level=r["level"], assessment=r["factors"] + [{"points": r["points"], "text": r["explanation"]}], by_id=user.id)
    db.add(s)
    before = dump(inc)
    inc.level = r["level"]
    if inc.status == "reported":
        inc.status = "assessing"
    await db.flush()
    audit.record(db, "situation_report.created", actor=user, entity="emergency_incident", entity_id=inc.id, before=before, after=dump(inc),
                 department_id=inc.department_id, summary=f"{inc.code}: situation report, level {r['level']}", ip=a.ip)
    await db.commit()
    return {"report": dump(s), "assessment": r}


FLOW = {"reported": {"assessing", "responding"}, "assessing": {"responding"}, "responding": {"recovering"}, "recovering": {"responding", "closed"}}


class StatusIn(BaseModel):
    status: str = Field(pattern="^(assessing|responding|recovering|closed)$")
    lessons: str = Field(default="", max_length=4000)


@router.post("/emergency/incidents/{iid}/status")
async def incident_status(iid: int, body: StatusIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "emergency.manage", request)
    inc = await _incident(db, a, iid)
    if body.status not in FLOW.get(inc.status, set()):
        raise HTTPException(409, f"An incident that is {inc.status} cannot become {body.status}.")
    if body.status == "closed":
        if len(body.lessons.strip()) < 10:
            raise HTTPException(422, "Record the lessons identified before closing the incident.")
        open_tasks = (await db.execute(select(func.count()).where(RecoveryTask.incident_id == iid, RecoveryTask.status != "done"))).scalar_one()
        if open_tasks:
            raise HTTPException(409, f"{open_tasks} recovery task(s) are not done.")
        held = (await db.execute(select(func.count()).where(IncidentResource.incident_id == iid, IncidentResource.status == "assigned",
                                                            IncidentResource.kind.in_(("vehicle", "equipment", "team"))))).scalar_one()
        if held:
            raise HTTPException(409, f"Release the {held} committed vehicle(s), equipment or team(s) first.")
        inc.lessons, inc.closed_at = body.lessons, now()
    before = dump(inc)
    inc.status = body.status
    audit.record(db, "emergency_incident.status", actor=user, entity="emergency_incident", entity_id=inc.id, before=before, after=dump(inc),
                 department_id=inc.department_id, summary=f"{inc.code} is now {body.status}", ip=a.ip)
    await db.commit()
    return dump(inc)


class CommitIn(BaseModel):
    kind: str = Field(pattern="^(vehicle|equipment|stock|team|shelter)$")
    ref_id: int | None = None
    quantity: float = Field(default=1, gt=0)
    description: str = Field(default="", max_length=200)
    location_id: int | None = None           # stock: where it is taken from
    origin: str | None = None                # vehicle: trip
    destination: str | None = None
    starts_at: datetime | None = None
    categories: list[str] = Field(default_factory=list, max_length=7)


@router.post("/emergency/incidents/{iid}/resources", status_code=201)
async def commit_resource(iid: int, body: CommitIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "emergency.manage", request)
    inc = await _incident(db, a, iid)
    if inc.status == "closed":
        raise HTTPException(409, "The incident is closed.")
    row = IncidentResource(incident_id=iid, kind=body.kind, ref_id=body.ref_id, quantity=body.quantity, description=body.description, by_id=user.id)
    if body.kind == "vehicle":       # transport coordination: a Phase 8 trip
        if not body.origin or not body.destination or body.origin not in SITE or body.destination not in SITE:
            raise HTTPException(422, "A vehicle needs a trip: origin and destination site points.")
        t = await book_trip(db, a, vehicle_id=body.ref_id, categories=tuple(body.categories or ["utility", "truck", "bus", "water_tanker", "light", "ambulance"]),
                            origin=body.origin, destination=body.destination, starts_at=body.starts_at, purpose=f"Emergency {inc.code}: {body.description or inc.title}"[:120])
        row.trip_id, row.ref_id = t.id, t.vehicle_id
        row.description = row.description or (await db.get(Vehicle, t.vehicle_id)).reg_no
    elif body.kind == "equipment":
        e = await db.get(EquipmentItem, body.ref_id or 0)
        if e is None:
            raise HTTPException(404, "Equipment item not found.")
        av = await availability_of(db, e)
        if not av["available"]:
            raise HTTPException(409, f"{e.label} is not available ({av['text']}).")
        row.description = row.description or e.label
    elif body.kind == "stock":
        if body.ref_id is None or body.location_id is None:
            raise HTTPException(422, "Stock needs the item and the location it is taken from.")
        mv = await create_movement(db, a, MovementIn(kind="issue", item_id=body.ref_id, quantity=body.quantity, from_location_id=body.location_id,
                                                     reference=inc.code, reason="Emergency response"))
        row.movement_id = mv.id
        row.description = row.description or (await db.get(StockItem, body.ref_id)).name
    elif body.kind == "shelter":
        s = await db.get(Shelter, body.ref_id or 0)
        if s is None:
            raise HTTPException(404, "Shelter not found.")
        s.incident_id = iid
        row.description = row.description or s.name
    elif not body.description:
        raise HTTPException(422, "Describe the team (name, size, skills).")
    db.add(row)
    if inc.status in ("reported", "assessing"):
        inc.status = "responding"
    await db.flush()
    audit.record(db, "incident_resource.assigned", actor=user, entity="emergency_incident", entity_id=inc.id, after=dump(row), department_id=inc.department_id,
                 summary=f"{inc.code}: {body.kind} committed ({row.description})", ip=a.ip)
    await db.commit()
    return dump(row)


@router.post("/incident-resources/{rid}/release")
async def release_resource(rid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "emergency.manage", request)
    row = await db.get(IncidentResource, rid)
    if row is None:
        raise HTTPException(404, "Resource not found.")
    inc = await _incident(db, a, row.incident_id)
    if row.status != "assigned":
        raise HTTPException(409, "Already released.")
    row.status = "released"
    audit.record(db, "incident_resource.released", actor=user, entity="emergency_incident", entity_id=inc.id, after=dump(row), department_id=inc.department_id,
                 summary=f"{inc.code}: {row.kind} released ({row.description})", ip=a.ip)
    await db.commit()
    return dump(row)


@router.get("/emergency/resources")
async def resource_availability(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """What could be committed now: vehicles, equipment, stock, shelters, medical beds, and infrastructure out of use."""
    a = await need(db, user, "emergency.read", request)
    t = now()
    vehicles = {}
    for v in (await db.execute(select(Vehicle))).scalars():
        busy = (await db.execute(select(func.count()).where(VehicleTrip.vehicle_id == v.id, VehicleTrip.status == "planned",
                                                            VehicleTrip.starts_at <= t, VehicleTrip.ends_at > t))).scalar_one()
        k = vehicles.setdefault(v.category, {"total": 0, "available": 0})
        k["total"] += 1
        k["available"] += int(v.status == "available" and not busy)
    equipment = {}
    for e in (await db.execute(select(EquipmentItem).where(EquipmentItem.status != "retired"))).scalars():
        k = equipment.setdefault(e.category, {"total": 0, "available": 0})
        k["total"] += 1
        k["available"] += int((await availability_of(db, e))["available"])
    stock = {}
    for c, q in (await db.execute(select(StockItem.category, func.coalesce(func.sum(StockLevel.quantity), 0)).join(StockLevel, StockLevel.item_id == StockItem.id)
                                  .where(StockItem.category.in_(("water", "rations", "medical", "fuel"))).group_by(StockItem.category))).all():
        stock[c] = q
    shelters = (await db.execute(select(func.coalesce(func.sum(Shelter.capacity), 0), func.coalesce(func.sum(Shelter.occupancy), 0)).where(Shelter.status != "closed"))).one()
    beds = (await db.execute(select(func.coalesce(func.sum(MedicalFacilityStatus.beds_available), 0)).where(MedicalFacilityStatus.status != "closed"))).scalar_one()
    out = (await db.execute(select(InfrastructureAsset.code, InfrastructureAsset.name, InfrastructureAsset.status).where(InfrastructureAsset.status != "operational"))).all()
    return {"at": t.isoformat(), "vehicles": vehicles, "equipment": equipment, "stock": stock,
            "shelter_places": {"capacity": shelters[0], "occupied": shelters[1], "free": shelters[0] - shelters[1]}, "medical_beds_free": beds,
            "infrastructure_out_of_use": [{"code": c, "name": n, "status": s} for c, n, s in out]}


@router.get("/emergency/incidents/{iid}/report")
async def incident_report(iid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "emergency.read", request)
    inc = await _incident(db, a, iid)
    sitreps = (await db.execute(select(SituationReport).where(SituationReport.incident_id == iid).order_by(SituationReport.at))).scalars().all()
    res = (await db.execute(select(IncidentResource).where(IncidentResource.incident_id == iid).order_by(IncidentResource.at))).scalars().all()
    tasks = (await db.execute(select(RecoveryTask).where(RecoveryTask.incident_id == iid))).scalars().all()
    shel = (await db.execute(select(Shelter).where(Shelter.incident_id == iid))).scalars().all()
    med = dict((await db.execute(select(MedicalIncident.severity, func.count()).where(MedicalIncident.emergency_id == iid).group_by(MedicalIncident.severity))).all())
    log = (await db.execute(select(AuditEntry).where(AuditEntry.entity == "emergency_incident", AuditEntry.entity_id == str(iid)).order_by(AuditEntry.id))).scalars().all()
    latest = sitreps[-1] if sitreps else None
    return {"incident": dump(inc), "kind": INCIDENT_KINDS[inc.kind],
            "levels": [{"at": _utc(s.at).isoformat(), "level": s.level} for s in sitreps],
            "latest": dump(latest) if latest else None,
            "resources": [dump(r) for r in res], "shelters": [dump(s) for s in shel],
            "recovery": {"tasks": len(tasks), "done": sum(t.status == "done" for t in tasks),
                         "progress": round(sum(t.progress for t in tasks) / len(tasks), 1) if tasks else None},
            "medical": med, "timeline": [{"at": _utc(e.at).isoformat(), "action": e.action, "summary": e.summary} for e in log],
            "lessons": inc.lessons}
