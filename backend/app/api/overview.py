"""Dashboard and platform integration (expansion Phase 13).

  GET /api/overview             role- and department-specific overview: one section per area the account can read
                                (institution, personnel, training, equipment and logistics, incidents, humanitarian,
                                analytics) plus the account's own items; ?department_id= narrows it to a department
  GET /api/overview.csv         the same figures as CSV
  GET /api/map                  the fictional site map with what stands at each point: facilities, warehouses,
                                medical facilities, shelters, infrastructure, communities, open incidents, vehicles
                                (simulated positions), training environments; records with no site are listed as unplaced
  GET /api/activity             recent activity: all audit entries within access for audit readers, otherwise one's own
  GET /api/search?q=            search across every record type the account can read (same scope as the lists)
  GET/PUT /api/preferences/{key}   per-account dashboard layout and theme

Everything is read through the existing permissions and department scopes; nothing here changes records.
"""
import csv
import io
from datetime import datetime, time, timedelta, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, Response
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.comms import summary as comms_summary
from app.api.logistics import SITE, vehicle_positions
from app.auth.deps import current_user
from app.database.session import get_db
from app.models.analytics import AnalysisReport
from app.models.comms import IncidentReport
from app.models.foundation import AuditEntry, Department
from app.models.humanitarian import Community, Distribution, Evacuation, Household
from app.models.logistics import RepairRequest, StockItem, StockLevel, StockMovement, Vehicle, VehicleTrip, Warehouse
from app.models.overview import UserPreference
from app.models.personnel import Personnel, PersonnelAttendance, ScheduleEntry
from app.models.platform import EquipmentItem, Trainee, User
from app.models.support import EmergencyIncident, InfrastructureAsset, MedicalFacilityStatus, MedicalIncident, Shelter
from app.models.training import AssessmentRecord, CourseSession, Enrollment, Facility
from app.services.permissions import Access, access, subtree
from app.services.resources import REGISTRY, dump, scope

router = APIRouter(prefix="/api", tags=["Overview"])

# the 3D training environments (frontend/src/world/environments) placed on the fictional site map
ENVIRONMENTS = {"village": ("Village training area", "range"), "urban": ("Urban training area", "town"),
                "jungle": ("Jungle training area", "camp"), "desert": ("Desert training area", "water")}


def now():
    return datetime.now(timezone.utc)


def narrow(a: Access | None, ids) -> Access | None:
    """The access limited to the chosen department subtree (None: department not chosen)."""
    if a is None or ids is None:
        return a
    return Access(a.user, a.permission, frozenset(ids) if a.depts is None else frozenset(a.depts) & frozenset(ids), a.ip)


async def _acc(db, user, perm, ids):
    return narrow(await access(db, user, perm), ids)


async def _count(db, q):
    return (await db.execute(q)).scalar_one()


def stat(label, value, status=None):
    return {"label": label, "value": value, "status": status}


def section(key, title, module, stats, chart=None, table=None, empty=""):
    return {"key": key, "title": title, "module": module, "stats": stats, "chart": chart, "table": table,
            "empty": empty if not any(s["value"] for s in stats) else ""}


async def build(db, user, department_id: int | None) -> list[dict]:
    ids = None
    if department_id is not None:
        if await db.get(Department, department_id) is None:
            raise HTTPException(404, "Department not found.")
        ids = await subtree(db, department_id)
    t = now()
    day0 = datetime.combine(t.date(), time.min, tzinfo=timezone.utc)
    out = []

    s = await comms_summary(user=user, db=db)
    out.append(section("mine", "My work", "Communications", [stat("Unread messages", s["unread_messages"]), stat("Notifications", s["unread_notifications"]),
                       stat("Alerts to acknowledge", len(s["alerts"]), "bad" if s["alerts"] else None), stat("Open tasks", s["open_tasks"]),
                       stat("Overdue tasks", s["overdue_tasks"], "bad" if s["overdue_tasks"] else None)], empty="Nothing waiting for you."))

    a = await access(db, user, "departments.read")
    if a:
        depts = (await _count(db, select(func.count(Department.id))))
        roles = dict((await db.execute(select(User.role, func.count()).where(User.active).group_by(User.role))).all())
        out.append(section("institution", "Institution", None, [stat("Departments", depts), stat("Active accounts", sum(roles.values()))],
                           chart={"title": "Accounts by role", "points": [{"label": k, "value": v} for k, v in sorted(roles.items(), key=lambda x: -x[1])]}))

    a = await _acc(db, user, "personnel.read", ids)
    if a:
        by = dict((await db.execute(a.where(select(Personnel.status, func.count()), Personnel.department_id).group_by(Personnel.status))).all())
        pid = a.where(select(Personnel.id), Personnel.department_id)
        duty = await _count(db, select(func.count()).select_from(ScheduleEntry).where(ScheduleEntry.personnel_id.in_(pid), ScheduleEntry.kind == "duty",
                                                                                   ScheduleEntry.starts_at < day0 + timedelta(days=1), ScheduleEntry.ends_at > day0))
        att = dict((await db.execute(select(PersonnelAttendance.status, func.count()).where(PersonnelAttendance.personnel_id.in_(pid),
                                                                                           PersonnelAttendance.day == t.date()).group_by(PersonnelAttendance.status))).all())
        out.append(section("personnel", "Personnel", "Personnel", [stat("Personnel", sum(by.values())), stat("Active", by.get("active", 0)),
                           stat("On duty today", duty), stat("Absent today", att.get("absent", 0), "bad" if att.get("absent") else None)],
                           chart={"title": "Personnel by status", "points": [{"label": k, "value": v} for k, v in sorted(by.items(), key=lambda x: -x[1])]},
                           empty="No personnel records."))

    a = await _acc(db, user, "training.read", ids)
    if a:
        from app.models.training import Course
        cids = a.where(select(Course.id), Course.department_id)
        week = (await db.execute(select(CourseSession).where(CourseSession.course_id.in_(cids), CourseSession.starts_at >= day0,
                                                            CourseSession.starts_at < day0 + timedelta(days=7), CourseSession.status != "cancelled")
                                 .order_by(CourseSession.starts_at))).scalars().all()
        enr = await _count(db, select(func.count()).select_from(Enrollment).where(Enrollment.course_id.in_(cids), Enrollment.status == "enrolled"))
        tids = a.where(select(Trainee.id), Trainee.department_id)
        recs = (await db.execute(select(AssessmentRecord.result).where(AssessmentRecord.status == "approved", AssessmentRecord.trainee_id.in_(tids),
                                                                       AssessmentRecord.created_at >= t - timedelta(days=30)))).scalars().all()
        days = {}
        for x in week:
            k = x.starts_at.strftime("%a %d")
            days[k] = days.get(k, 0) + 1
        out.append(section("training", "Training", "Training", [stat("Sessions next 7 days", len(week)), stat("Active enrolments", enr),
                           stat("Pass rate, 30 days", f"{round(100 * recs.count('pass') / len(recs))} %" if recs else None)],
                           chart={"title": "Sessions per day, next 7 days", "points": [{"label": k, "value": v} for k, v in days.items()]},
                           table={"columns": ["When", "Session"], "rows": [[dump(x)["starts_at"], x.title] for x in week[:5]]}, empty="No sessions in the next 7 days."))

    eq, lg = await _acc(db, user, "equipment.read", ids), await _acc(db, user, "logistics.read", ids)
    if eq or lg:
        st = []
        chart = None
        if eq:
            by = dict((await db.execute(eq.where(select(EquipmentItem.status, func.count()), EquipmentItem.department_id).group_by(EquipmentItem.status))).all())
            n = sum(by.values())
            rep = await _count(db, select(func.count()).select_from(RepairRequest).where(RepairRequest.status.in_(("open", "in_progress")),
                                                                                       RepairRequest.equipment_id.in_(eq.where(select(EquipmentItem.id), EquipmentItem.department_id))))
            st += [stat("Equipment items", n), stat("Serviceable", f"{round(100 * by.get('serviceable', 0) / n)} %" if n else None), stat("Open repairs", rep)]
            chart = {"title": "Equipment by status", "points": [{"label": k, "value": v} for k, v in sorted(by.items(), key=lambda x: -x[1])]}
        if lg:
            items = (await db.execute(lg.where(select(StockItem).where(StockItem.active), StockItem.department_id))).scalars().all()
            lv = dict((await db.execute(select(StockLevel.item_id, func.sum(StockLevel.quantity)).group_by(StockLevel.item_id))).all())
            low = [i for i in items if (lv.get(i.id) or 0) < i.min_level]
            pend = await _count(db, lg.where(select(func.count()).select_from(StockMovement).join(StockItem, StockItem.id == StockMovement.item_id)
                                             .where(StockMovement.status == "pending"), StockItem.department_id))
            vids = lg.where(select(Vehicle.id), Vehicle.department_id)
            trips = await _count(db, select(func.count()).select_from(VehicleTrip).where(VehicleTrip.vehicle_id.in_(vids), VehicleTrip.status != "cancelled",
                                                                                       VehicleTrip.starts_at >= day0, VehicleTrip.starts_at < day0 + timedelta(days=1)))
            st += [stat("Stock items below minimum", len(low), "bad" if low else None), stat("Movements waiting for approval", pend, "warn" if pend else None),
                   stat("Vehicle trips today", trips)]
        out.append(section("logistics", "Equipment and logistics", "Logistics" if lg else None, st, chart=chart,
                           table={"columns": ["Below minimum", "On hand", "Minimum"], "rows": [[i.sku + " " + i.name, round(lv.get(i.id) or 0, 2), i.min_level] for i in low[:5]]}
                           if lg and low else None, empty="No equipment or stock recorded."))

    ir, em, md = await _acc(db, user, "incidents.read", ids), await _acc(db, user, "emergency.read", ids), await _acc(db, user, "medical.read", ids)
    if ir or em or md:
        st, rows, weekly = [], [], {}
        if ir:
            open_ = await _count(db, ir.where(select(func.count()).select_from(IncidentReport).where(IncidentReport.status.notin_(("closed", "rejected"))), IncidentReport.department_id))
            st.append(stat("Open incident reports", open_, "warn" if open_ else None))
        if em:
            act = (await db.execute(em.where(select(EmergencyIncident).where(EmergencyIncident.status != "closed"), EmergencyIncident.department_id))).scalars().all()
            st.append(stat("Active emergency exercises", len(act), "bad" if act else None))
            rows = [[x.code, x.title, f"level {x.level}", x.status] for x in act[:5]]
        if md:
            mo = await _count(db, md.where(select(func.count()).select_from(MedicalIncident).where(MedicalIncident.outcome == "open"), MedicalIncident.department_id))
            st.append(stat("Open medical incidents", mo))
        for k, model, col, a_ in (("reports", IncidentReport, IncidentReport.reported_at, ir), ("emergencies", EmergencyIncident, EmergencyIncident.started_at, em),
                                  ("medical", MedicalIncident, MedicalIncident.at, md)):
            if a_:
                for (d,) in (await db.execute(a_.where(select(col).where(col >= t - timedelta(weeks=8)), model.department_id))).all():
                    age = int((t - (d if d.tzinfo else d.replace(tzinfo=timezone.utc))).days // 7)
                    weekly[age] = weekly.get(age, 0) + 1
        pts = [{"label": "this week" if w == 0 else f"{w} wk ago", "value": weekly.get(w, 0)} for w in range(7, -1, -1)]
        out.append(section("incidents", "Incidents", "Communications" if ir else "Emergency", st, chart={"title": "Incidents per week (all sources you can read)", "points": pts},
                           table={"columns": ["Code", "Exercise", "Level", "Status"], "rows": rows} if rows else None, empty="No open incidents."))

    a = await _acc(db, user, "humanitarian.read", ids)
    if a:
        out.append(section("humanitarian", "Humanitarian", "Humanitarian", [
            stat("Communities", await _count(db, a.where(select(func.count()).select_from(Community), Community.department_id))),
            stat("Registered households", await _count(db, a.where(select(func.count()).select_from(Household), Household.department_id))),
            stat("Open distributions", await _count(db, a.where(select(func.count()).select_from(Distribution).where(Distribution.status == "open"), Distribution.department_id))),
            stat("Evacuations in progress", await _count(db, a.where(select(func.count()).select_from(Evacuation).where(Evacuation.status.in_(("approved", "in_progress"))),
                                                                     Evacuation.department_id)))], empty="No humanitarian activity recorded."))

    rr, ra = await _acc(db, user, "reports.read", ids), await _acc(db, user, "reports.approve", ids)
    if rr or ra:
        a_ = ra or rr
        drafts = await _count(db, a_.where(select(func.count()).select_from(AnalysisReport).where(AnalysisReport.status == "draft"), AnalysisReport.department_id))
        latest = (await db.execute(a_.where(select(AnalysisReport).where(AnalysisReport.status == "approved"), AnalysisReport.department_id)
                                   .order_by(AnalysisReport.id.desc()).limit(5))).scalars().all()
        out.append(section("analytics", "Analytics", "Analytics", [stat("Report drafts waiting", drafts, "warn" if drafts and ra else None), stat("Approved reports", len(latest))],
                           table={"columns": ["Report", "Title", "Approved"], "rows": [[x.code, x.title, dump(x)["reviewed_at"]] for x in latest]} if latest else None,
                           empty="No reports yet."))
    return out


@router.get("/overview")
async def overview(department_id: int | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    secs = await build(db, user, department_id)
    await db.commit()
    return {"at": now().isoformat(), "department_id": department_id, "sections": secs}


@router.get("/overview.csv")
async def overview_csv(department_id: int | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    secs = await build(db, user, department_id)
    await db.commit()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["section", "measure", "value"])
    for s in secs:
        for x in s["stats"]:
            w.writerow([s["title"], x["label"], "" if x["value"] is None else x["value"]])
        for p in (s["chart"] or {}).get("points", []):
            w.writerow([s["title"], (s["chart"]["title"] + ": " + str(p["label"])), p["value"]])
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="overview.csv"'})


# ---- operations map ---------------------------------------------------------------------------------------------------------
@router.get("/map")
async def site_map(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    sites = {k: {"key": k, "label": n, "x": x, "z": z, "items": []} for k, (n, x, z) in SITE.items()}
    unplaced, layers = [], set()

    def put(layer, site, label, status="", alert=False):
        layers.add(layer)
        item = {"layer": layer, "label": label, "status": status, "alert": alert}
        if site in sites:
            sites[site]["items"].append(item)
        else:
            unplaced.append(item)

    for k, (label, site) in ENVIRONMENTS.items():
        put("training environment", site, label + " (3D)")
    a = await access(db, user, "training.read")
    if a:
        med = dict((await db.execute(select(MedicalFacilityStatus.facility_id, MedicalFacilityStatus.status))).all())
        for f in (await db.execute(a.where(select(Facility).where(Facility.active), Facility.department_id))).scalars():
            if f.id in med:
                put("medical facility", f.site, f.name, med[f.id], med[f.id] == "closed")
            else:
                put("facility", f.site, f.name, f.kind)
    a = await access(db, user, "logistics.read")
    if a:
        for w in (await db.execute(a.where(select(Warehouse).where(Warehouse.active), Warehouse.department_id))).scalars():
            put("warehouse", w.site, f"{w.code} {w.name}")
    a = await access(db, user, "emergency.read")
    if a:
        for s in (await db.execute(a.where(select(Shelter), Shelter.department_id))).scalars():
            put("shelter", s.site, s.name, f"{s.status}, {s.occupancy}/{s.capacity}", s.status == "full")
        for e in (await db.execute(a.where(select(EmergencyIncident).where(EmergencyIncident.status != "closed"), EmergencyIncident.department_id))).scalars():
            put("incident", e.site, f"{e.code} {e.title}", f"level {e.level}, {e.status}", True)
    a = await access(db, user, "engineering.read")
    if a:
        for x in (await db.execute(a.where(select(InfrastructureAsset), InfrastructureAsset.department_id))).scalars():
            put("infrastructure", x.site, f"{x.code} {x.name}", f"{x.condition}, {x.status}", x.condition in ("poor", "critical") or x.status == "closed")
    a = await access(db, user, "humanitarian.read")
    if a:
        for c in (await db.execute(a.where(select(Community), Community.department_id))).scalars():
            put("community", c.site, c.name)
    vehicles = []
    if await access(db, user, "logistics.read"):
        vehicles = (await vehicle_positions(request, None, user, db))["vehicles"]
        layers.add("vehicle")
    return {"at": now().isoformat(), "sites": list(sites.values()), "vehicles": vehicles, "unplaced": unplaced, "layers": sorted(layers),
            "note": "Fictional sites and positions on a schematic map (km from the main depot); vehicle positions are simulated from trip plans."}


# ---- activity, search, preferences --------------------------------------------------------------------------------------------------
@router.get("/activity")
async def activity(limit: int = Query(30, ge=1, le=200), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await access(db, user, "audit.read")
    q = select(AuditEntry).order_by(AuditEntry.id.desc()).limit(limit)
    if a is None:
        q = q.where(AuditEntry.actor_id == user.id)
    elif a.depts is not None:
        q = q.where(or_(AuditEntry.department_id.in_(a.depts), AuditEntry.actor_id == user.id))
    rows = (await db.execute(q)).scalars().all()
    return {"scope": "everyone" if a and a.depts is None else "department" if a else "mine",
            "items": [{"at": dump(r)["at"], "who": r.actor_name, "action": r.action, "summary": r.summary, "entity": r.entity, "entity_id": r.entity_id} for r in rows]}


@router.get("/search")
async def search(q: str = Query(min_length=2, max_length=80), per_type: int = Query(5, ge=1, le=20), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    like = f"%{q.strip()}%"
    out = []
    for r in REGISTRY.values():
        if not r.search:
            continue
        a = await access(db, user, r.read)
        if a is None:
            continue
        stmt = scope(select(r.model), r, a).where(or_(*[getattr(r.model, c).ilike(like) for c in r.search])).limit(per_type)
        rows = (await db.execute(stmt)).scalars().all()
        if rows:
            out.append({"resource": r.name, "title": r.title, "module": r.module, "items": [{"id": x.id, "label": str(getattr(x, r.label, None) or x.id),
                        "detail": " · ".join(str(getattr(x, c)) for c in r.search if c != r.label and getattr(x, c, None))[:120]} for x in rows]})
    return {"q": q, "results": out}


PREF_KEYS = {"dashboard", "theme"}


@router.get("/preferences/{key}")
async def get_pref(key: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if key not in PREF_KEYS:
        raise HTTPException(404, "Unknown preference.")
    p = (await db.execute(select(UserPreference).where(UserPreference.user_id == user.id, UserPreference.key == key))).scalar_one_or_none()
    return p.value if p else {}


@router.put("/preferences/{key}")
async def put_pref(key: str, value: dict = Body(...), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if key not in PREF_KEYS:
        raise HTTPException(404, "Unknown preference.")
    if len(str(value)) > 4000:
        raise HTTPException(422, "Preference too large.")
    if key == "theme" and value.get("theme") not in ("dark", "light"):
        raise HTTPException(422, "Theme is dark or light.")
    if key == "dashboard":
        hidden, order = value.get("hidden", []), value.get("order", [])
        if not (isinstance(hidden, list) and isinstance(order, list) and all(isinstance(x, str) and len(x) <= 30 for x in hidden + order)):
            raise HTTPException(422, "Layout lists widget keys.")
        value = {"hidden": hidden, "order": order, "refresh": bool(value.get("refresh", True))}
    p = (await db.execute(select(UserPreference).where(UserPreference.user_id == user.id, UserPreference.key == key))).scalar_one_or_none()
    if p is None:
        db.add(UserPreference(user_id=user.id, key=key, value=value))
    else:
        p.value = value
    await db.commit()
    return value
