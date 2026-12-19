"""Personnel and institutional life (expansion Phase 6).

Records are declared resources (app.services.resources); workflows have their own endpoints:

  change requests    POST /api/personnel/{id}/changes                 department, status, grade or position
                     POST /api/personnel-changes/{id}/approve|reject  by someone other than the requester
  roster             GET  /api/personnel/roster?at=...                who is on duty, training, resting, on leave
  week               GET  /api/personnel/{id}/week?start=YYYY-MM-DD    the person's schedule for 7 days
  summary            GET  /api/personnel/{id}/summary                  profile, availability, accommodation, training
                                                                       history and certificates (Phase 2), attendance
                                                                       rate, fitness trend; medical category only with
                                                                       medical.read, welfare count only with welfare.read
  readiness          GET  /api/personnel/readiness                     counts by availability, medical category, fitness
  fitness scoring    fitness assessments are scored by app.services.fitness when saved (never typed in)
  from a course      POST /api/course-sessions/{id}/schedule-personnel  adds the session to enrolled people's schedules

Privacy: medical status and welfare records are separate resources with their own permissions; the personnel
profile has no medical or welfare fields, and summaries only show what the caller may read.
"""
from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user, optional_user
from app.database.session import get_db
from app.models.foundation import Department
from app.models.personnel import (Accommodation, ExerciseRecord, FacilityService, FitnessAssessment, MealRecord, MedicalStatus,
                                  Personnel, PersonnelAttendance, PersonnelChange, ScheduleEntry, WelfareRecord)
from app.models.platform import Trainee, User
from app.models.training import Certificate, CourseSession, Enrollment, Facility
from app.services import audit, fitness
from app.services.permissions import Access, access, grants
from app.services.resources import F, Resource, dump, need, ref_model, register

router = APIRouter(prefix="/api", tags=["Personnel"])
now = lambda: datetime.now(timezone.utc)  # noqa: E731

GRADES = {"private": "Private", "lance_corporal": "Lance corporal", "corporal": "Corporal", "sergeant": "Sergeant",
          "staff_sergeant": "Staff sergeant", "warrant_officer": "Warrant officer", "second_lieutenant": "Second lieutenant",
          "lieutenant": "Lieutenant", "captain": "Captain", "major": "Major", "civilian": "Civilian staff"}
STATUSES = {"active": "Active", "on_leave": "On leave", "training": "On a course", "detached": "Detached", "inactive": "Inactive"}
KINDS = {"duty": "Duty", "training": "Training", "rest": "Rest", "leave": "Leave", "meal": "Meal", "fitness": "Fitness",
         "welfare": "Welfare", "other": "Other"}
REST_HOURS = 8           # minimum rest between two duty periods
LONG_DUTY_HOURS = 12     # a duty period may not be longer
CHANGEABLE = {"department_id": "Department", "status": "Status", "grade": "Grade", "position": "Position"}


def _utc(v):
    return v.replace(tzinfo=timezone.utc) if isinstance(v, datetime) and v.tzinfo is None else v


# ---- hooks ----------------------------------------------------------------------------------------------------------
async def _personnel_rules(db, a: Access, data: dict, obj):
    if obj is not None:
        locked = [CHANGEABLE[k] for k in CHANGEABLE if k in data and data[k] != getattr(obj, k)]
        if locked:
            raise HTTPException(409, f"{', '.join(locked)} can only be changed through an approved change request.")
    if obj is None and data.get("simulated") is None:
        data["simulated"] = True
    if data.get("simulated") is False:
        raise HTTPException(422, "TacSim holds fictional people only: records are always marked simulated.")
    for col, model, what in (("user_id", User, "account"), ("trainee_id", Trainee, "trainee record")):
        v = data.get(col)
        if v is not None:
            other = (await db.execute(select(Personnel).where(getattr(Personnel, col) == v, Personnel.id != getattr(obj, "id", 0)))).scalars().first()
            if other:
                raise HTTPException(409, f"That {what} is already linked to {other.service_no}.")


async def _entry_rules(db, a: Access, data: dict, obj):
    g = lambda k: data.get(k, getattr(obj, k, None))  # noqa: E731
    starts, ends, pid, kind, status = _utc(g("starts_at")), _utc(g("ends_at")), g("personnel_id"), g("kind"), g("status") or "planned"
    if starts and ends and ends <= starts:
        raise HTTPException(422, "An entry must end after it starts.")
    if obj is None:
        data["created_by"] = a.user.id
        p = await db.get(Personnel, pid)
        if p.status == "inactive":
            raise HTTPException(422, f"{p.service_no} is inactive and cannot be scheduled.")
    if status == "cancelled":
        return
    await check_schedule(db, pid, kind, starts, ends, getattr(obj, "id", None))


async def check_schedule(db, pid, kind, starts, ends, me=None):
    """Refuses overlapping entries for one person, duty periods over 12 h, and duty without 8 h rest in between."""
    if kind == "duty" and (ends - starts) > timedelta(hours=LONG_DUTY_HOURS):
        raise HTTPException(409, f"A duty period may not be longer than {LONG_DUTY_HOURS} hours.")
    base = and_(ScheduleEntry.personnel_id == pid, ScheduleEntry.status != "cancelled", ScheduleEntry.id != (me or 0))
    clash = (await db.execute(select(ScheduleEntry).where(base, ScheduleEntry.starts_at < ends, ScheduleEntry.ends_at > starts))).scalars().first()
    if clash:
        raise HTTPException(409, f"Schedule conflict with '{clash.title}' ({_utc(clash.starts_at):%d %b %H:%M}-{_utc(clash.ends_at):%H:%M}).")
    if kind == "duty":
        gap = timedelta(hours=REST_HOURS)
        near = (await db.execute(select(ScheduleEntry).where(base, ScheduleEntry.kind == "duty", ScheduleEntry.starts_at < ends + gap,
                                                             ScheduleEntry.ends_at > starts - gap))).scalars().first()
        if near:
            raise HTTPException(409, f"Less than {REST_HOURS} hours of rest between this duty and '{near.title}'.")


async def _attendance_rules(db, a, data, obj):
    data["recorded_by"] = a.user.id
    eid = data.get("entry_id", getattr(obj, "entry_id", None))
    if eid is not None:
        e = await db.get(ScheduleEntry, eid)
        if e.personnel_id != data.get("personnel_id", getattr(obj, "personnel_id", None)):
            raise HTTPException(422, "That schedule entry belongs to someone else.")
        data["day"] = _utc(e.starts_at).date()


async def _attendance_after(db, a, obj, before):
    if obj.entry_id:   # attendance closes the schedule entry
        e = await db.get(ScheduleEntry, obj.entry_id)
        e.status = "missed" if obj.status == "absent" else "done"


async def _accommodation_rules(db, a, data, obj):
    g = lambda k: data.get(k, getattr(obj, k, None))  # noqa: E731
    fac = await db.get(Facility, g("facility_id"))
    if fac.kind not in ("barracks", "quarters"):
        raise HTTPException(422, "Beds can only be allocated in barracks or sleeping quarters.")
    if g("ends_on") and g("ends_on") < g("starts_on"):
        raise HTTPException(422, "The allocation must end after it starts.")
    if not g("active"):
        return
    me = getattr(obj, "id", 0)
    q = select(Accommodation).where(Accommodation.active, Accommodation.id != me)
    if (await db.execute(q.where(Accommodation.personnel_id == g("personnel_id")))).scalars().first():
        raise HTTPException(409, "That person already has an active bed allocation; end it first.")
    if g("bed") and (await db.execute(q.where(Accommodation.facility_id == fac.id, Accommodation.room == g("room"), Accommodation.bed == g("bed")))).scalars().first():
        raise HTTPException(409, "That bed is already allocated.")
    used = (await db.execute(select(func.count()).select_from(q.where(Accommodation.facility_id == fac.id).subquery()))).scalar_one()
    if fac.capacity and used >= fac.capacity:
        raise HTTPException(409, f"{fac.name} is full ({used} of {fac.capacity} beds allocated).")


async def _meal_rules(db, a, data, obj):
    f = data.get("facility_id")
    if f is not None and (await db.get(Facility, f)).kind not in ("dining", "field"):
        raise HTTPException(422, "Meals are recorded at a dining facility or a field area.")


async def _welfare_rules(db, a, data, obj):
    data["recorded_by"] = a.user.id


async def _medical_rules(db, a, data, obj):
    data["updated_by"] = a.user.id
    data["updated_at"] = now()


async def _fitness_rules(db, a, data, obj):
    vals = {k: data.get(k, getattr(obj, k, None)) for k in fitness.EVENTS}
    try:
        r = fitness.score(vals)
    except ValueError as e:
        raise HTTPException(422, str(e))
    data.update(score=r["score"], category=r["category"], breakdown=r["breakdown"], assessor_id=a.user.id)


PE = "Personnel"
via = ("personnel_id", Personnel, "department_id")
pref = F("personnel_id", "Person", "ref", required=True, ref="personnel")
register(
    Resource("personnel", "personnel", "Personnel", Personnel, "personnel.read", "personnel.manage", module=PE, dept="department_id",
             search=["service_no", "full_name", "position"], order=["service_no"], label="service_no", validate=_personnel_rules,
             readonly=["created_at"],
             description="Fictional personnel profiles. Department, status, grade and position change only through approved requests.",
             fields=[F("service_no", "Service number", required=True, max_len=20),
                     F("full_name", "Name", required=True, max_len=80),
                     F("grade", "Grade", "choice", default="private", choices=GRADES),
                     F("position", "Position and responsibilities", default="", max_len=80),
                     F("department_id", "Department", "ref", ref="departments"),
                     F("status", "Status", "choice", default="active", choices=STATUSES),
                     F("user_id", "Account", "ref", ref="users", list_view=False),
                     F("trainee_id", "Trainee record (training history)", "ref", ref="trainees", list_view=False),
                     F("joined_on", "Joined", "date", list_view=False),
                     F("notes", "Notes", "text", default="", list_view=False),
                     F("simulated", "Fictional person", "bool", default=True, list_view=False)]),
    Resource("schedule_entries", "schedule_entry", "Duty and schedule", ScheduleEntry, "personnel.read", "personnel.manage", module=PE,
             via=via, order=["starts_at"], label="title", search=["title"], validate=_entry_rules, readonly=["created_by"],
             description=f"Duty, training, rest and leave. No overlaps, duty at most {LONG_DUTY_HOURS} h, at least {REST_HOURS} h rest between duties.",
             fields=[pref, F("kind", "Kind", "choice", required=True, choices=KINDS), F("title", "Title", required=True),
                     F("starts_at", "Starts", "datetime", required=True), F("ends_at", "Ends", "datetime", required=True),
                     F("facility_id", "Facility", "ref", ref="facilities"),
                     F("course_session_id", "Course session", "ref", ref="course_sessions", list_view=False),
                     F("status", "Status", "choice", default="planned", choices={"planned": "Planned", "done": "Done", "missed": "Missed", "cancelled": "Cancelled"})]),
    Resource("personnel_attendance", "personnel_attendance", "Attendance", PersonnelAttendance, "personnel.read", "personnel.manage", module=PE,
             via=via, order=["-day"], validate=_attendance_rules, after=_attendance_after, readonly=["recorded_by", "recorded_at"],
             fields=[pref, F("day", "Day", "date", required=True), F("entry_id", "Schedule entry", "ref", ref="schedule_entries"),
                     F("status", "Status", "choice", required=True, choices={"present": "Present", "late": "Late", "absent": "Absent", "excused": "Excused"}),
                     F("note", "Note", default="", max_len=200)]),
    Resource("accommodation", "accommodation", "Accommodation", Accommodation, "personnel.read", "personnel.manage", module=PE,
             via=via, order=["-starts_on"], validate=_accommodation_rules,
             description="Bed allocations in barracks and sleeping quarters; capacity and beds checked.",
             fields=[pref, F("facility_id", "Barracks or quarters", "ref", required=True, ref="facilities"), F("room", "Room", default="", max_len=20),
                     F("bed", "Bed", default="", max_len=20), F("starts_on", "From", "date", required=True), F("ends_on", "Until", "date"),
                     F("active", "Active", "bool", default=True)]),
    Resource("meal_records", "meal_record", "Meals and hydration", MealRecord, "personnel.read", "personnel.manage", module=PE,
             via=via, order=["-day"], validate=_meal_rules,
             fields=[pref, F("day", "Day", "date", required=True),
                     F("meal", "Meal", "choice", required=True, choices={"breakfast": "Breakfast", "lunch": "Lunch", "dinner": "Dinner", "field_ration": "Field ration"}),
                     F("facility_id", "Dining facility", "ref", ref="facilities"), F("water_litres", "Water (litres)", "float", default=0, min=0, max=20),
                     F("note", "Note", default="", max_len=200)]),
    Resource("welfare_records", "welfare_record", "Welfare", WelfareRecord, "welfare.read", "welfare.manage", module=PE,
             via=via, order=["-day"], validate=_welfare_rules, readonly=["recorded_by"],
             description="Protected: only welfare staff see these records.",
             private=True, fields=[pref, F("day", "Day", "date", required=True),
                     F("category", "Category", "choice", required=True, choices={"wellbeing": "Wellbeing check", "family": "Family matter",
                       "recreation": "Recreation", "counselling": "Counselling referral", "leave": "Leave request", "complaint": "Complaint"}),
                     F("summary", "Summary", "text", default="", list_view=False), F("follow_up_on", "Follow up on", "date"),
                     F("status", "Status", "choice", default="open", choices={"open": "Open", "closed": "Closed"})]),
    Resource("medical_status", "medical_status", "Medical readiness", MedicalStatus, "medical.read", "medical.manage", module=PE,
             via=via, order=["personnel_id"], validate=_medical_rules, readonly=["updated_by", "updated_at"],
             description="Protected: only medical staff see restrictions and notes. Others see the category in readiness summaries.",
             private=True, fields=[pref, F("category", "Category", "choice", default="fit", choices={"fit": "Fit for duty", "limited": "Limited duties",
                       "unfit": "Unfit for duty", "review": "Awaiting review"}),
                     F("restrictions", "Restrictions", default="", max_len=200), F("review_on", "Review on", "date"),
                     F("notes", "Notes (confidential)", "text", default="", list_view=False)]),
    Resource("fitness_assessments", "fitness_assessment", "Fitness assessments", FitnessAssessment, "personnel.read", "personnel.manage", module=PE,
             via=via, order=["-day"], validate=_fitness_rules, readonly=["score", "category", "assessor_id"],
             description="Scored automatically with an explanation per event (at least two events).",
             fields=[pref, F("day", "Day", "date", required=True), F("run_3km_s", "3 km run (seconds)", "int", min=300, max=3600),
                     F("pushups", "Push-ups", "int", min=0, max=300), F("situps", "Sit-ups", "int", min=0, max=300),
                     F("shuttle_level", "Shuttle level", "float", min=0, max=21)]),
    Resource("exercise_records", "exercise_record", "Physical training", ExerciseRecord, "personnel.read", "personnel.manage", module=PE,
             via=via, order=["-day"],
             fields=[pref, F("day", "Day", "date", required=True),
                     F("activity", "Activity", "choice", required=True, choices={"run": "Run", "march": "March", "gym": "Gym", "swim": "Swim", "sport": "Sport", "other": "Other"}),
                     F("minutes", "Minutes", "int", default=0, min=0, max=600), F("distance_km", "Distance (km)", "float", default=0, min=0, max=200),
                     F("note", "Note", default="", max_len=200)]),
    Resource("facility_services", "facility_service", "Water and electricity", FacilityService, "personnel.read", "personnel.manage", module=PE,
             via=("facility_id", Facility, "department_id"), order=["-recorded_at"], readonly=["recorded_at"],
             fields=[F("facility_id", "Facility", "ref", required=True, ref="facilities"),
                     F("service", "Service", "choice", required=True, choices={"water": "Water", "electricity": "Electricity"}),
                     F("status", "Status", "choice", default="ok", choices={"ok": "Working", "degraded": "Degraded", "out": "Out of service"}),
                     F("reading", "Reading", "float", min=0), F("unit", "Unit", default="", max_len=10), F("note", "Note", default="", max_len=200)]),
    Resource("personnel_changes", "personnel_change", "Change requests", PersonnelChange, "personnel.read", "personnel.approve", module=PE,
             via=via, order=["-created_at"], creatable=False, editable=False,
             readonly=["field", "old_value", "new_value", "reason", "status", "requested_by", "decided_by", "decided_at", "decision_note"],
             description="Requested changes to department, status, grade or position. Approved by someone other than the requester.",
             fields=[pref]),
)


# ---- change requests -----------------------------------------------------------------------------------------------
class ChangeIn(BaseModel):
    field: str = Field(pattern="^(department_id|status|grade|position)$")
    value: str = Field(max_length=80)
    reason: str = Field(min_length=3, max_length=300)


async def _scoped_person(db, a: Access, pid: int) -> Personnel:
    p = await db.get(Personnel, pid)
    if p is None:
        raise HTTPException(404, "Person not found.")
    a.check(p.department_id)
    return p


def _parse_value(field: str, value: str):
    if field == "department_id":
        try:
            return int(value)
        except ValueError:
            raise HTTPException(422, "Department must be a department id.")
    if field == "status" and value not in STATUSES:
        raise HTTPException(422, "Unknown status.")
    if field == "grade" and value not in GRADES:
        raise HTTPException(422, "Unknown grade.")
    return value


@router.post("/personnel/{pid}/changes", status_code=201)
async def request_change(pid: int, body: ChangeIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "personnel.manage", request)
    p = await _scoped_person(db, a, pid)
    v = _parse_value(body.field, body.value)
    if body.field == "department_id" and not await db.get(Department, v):
        raise HTTPException(404, "Department not found.")
    if str(getattr(p, body.field)) == str(v):
        raise HTTPException(422, "That is already the current value.")
    if (await db.execute(select(PersonnelChange).where(PersonnelChange.personnel_id == pid, PersonnelChange.field == body.field,
                                                       PersonnelChange.status == "pending"))).scalars().first():
        raise HTTPException(409, "A change of that field is already waiting for approval.")
    c = PersonnelChange(personnel_id=pid, field=body.field, old_value=str(getattr(p, body.field) or ""), new_value=str(v),
                        reason=body.reason, requested_by=user.id)
    db.add(c)
    await db.flush()
    audit.record(db, "personnel_change.requested", actor=user, entity="personnel_change", entity_id=c.id, after=dump(c),
                 department_id=p.department_id, summary=f"Change of {CHANGEABLE[body.field].lower()} requested for {p.service_no}", ip=a.ip)
    await db.commit()
    return dump(c)


class DecisionIn(BaseModel):
    note: str = Field(default="", max_length=300)


async def _decide(cid, approve, body, request, user, db):
    a = await need(db, user, "personnel.approve", request)
    c = await db.get(PersonnelChange, cid)
    if c is None:
        raise HTTPException(404, "Change request not found.")
    p = await _scoped_person(db, a, c.personnel_id)
    if c.status != "pending":
        raise HTTPException(409, f"This request is already {c.status}.")
    if c.requested_by == user.id:
        raise HTTPException(403, "A change must be approved by someone other than the person who requested it.")
    if approve and c.field == "department_id":
        a.check(int(c.new_value))     # the approver must also have access to the new department
    before = dump(p)
    c.status, c.decided_by, c.decided_at, c.decision_note = ("approved" if approve else "rejected"), user.id, now(), body.note
    if approve:
        setattr(p, c.field, _parse_value(c.field, c.new_value))
    await db.flush()
    audit.record(db, f"personnel_change.{c.status}", actor=user, entity="personnel_change", entity_id=c.id, after=dump(c),
                 department_id=p.department_id, summary=f"Change of {CHANGEABLE[c.field].lower()} for {p.service_no} {c.status}", ip=a.ip)
    if approve:
        audit.record(db, "personnel.updated", actor=user, entity="personnel", entity_id=p.id, before=before, after=dump(p),
                     department_id=p.department_id, summary=f"Personnel {p.service_no} updated (approved request #{c.id})", ip=a.ip)
    await db.commit()
    return dump(c)


@router.post("/personnel-changes/{cid}/approve")
async def approve_change(cid: int, request: Request, body: DecisionIn = DecisionIn(), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _decide(cid, True, body, request, user, db)


@router.post("/personnel-changes/{cid}/reject")
async def reject_change(cid: int, request: Request, body: DecisionIn = DecisionIn(), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _decide(cid, False, body, request, user, db)


# ---- availability, roster, week, summary, readiness ------------------------------------------------------------------
AVAILABLE_KINDS = {"duty": "on duty", "training": "in training", "rest": "resting", "leave": "on leave", "meal": "at a meal",
                   "fitness": "physical training", "welfare": "welfare appointment", "other": "busy"}


async def availability(db, p: Personnel, at: datetime) -> dict:
    if p.status != "active":
        return {"state": p.status, "text": STATUSES[p.status], "entry": None}
    e = (await db.execute(select(ScheduleEntry).where(ScheduleEntry.personnel_id == p.id, ScheduleEntry.status != "cancelled",
                                                      ScheduleEntry.starts_at <= at, ScheduleEntry.ends_at > at))).scalars().first()
    if e is None:
        return {"state": "available", "text": "Available", "entry": None}
    return {"state": e.kind, "text": AVAILABLE_KINDS.get(e.kind, e.kind).capitalize() + ": " + e.title, "entry": e.id}


@router.get("/personnel/roster")
async def roster(request: Request, at: datetime | None = None, department_id: int | None = None,
                 user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "personnel.read", request)
    at = _utc(at) or now()
    q = a.where(select(Personnel).where(Personnel.status != "inactive"), Personnel.department_id).order_by(Personnel.service_no)
    if department_id is not None:
        q = q.where(Personnel.department_id == department_id)
    out = []
    for p in (await db.execute(q)).scalars():
        out.append({"id": p.id, "service_no": p.service_no, "name": p.full_name, "department_id": p.department_id, **await availability(db, p, at)})
    counts = {}
    for r in out:
        counts[r["state"]] = counts.get(r["state"], 0) + 1
    return {"at": at.isoformat(), "people": out, "counts": counts}


@router.get("/personnel/world")
async def world_roster(request: Request, at: datetime | None = None, limit: int = 40,
                       user: User | None = Depends(optional_user), db: AsyncSession = Depends(get_db)):
    """For the 3D trainer (integration, gap 2): the people in the caller's scope who can appear in the 3D world at
    the given time, with what the schedule says they are doing. Readiness-level fields only (service number, name,
    grade, position, department code, availability and until when): no medical, welfare or contact details.
    People on leave or detached are listed with that state so the world can leave them out.
    The trainer asks on every visit, logged in or not: without a login or the permission the answer is an empty list
    with the reason (200, so the trainer's console shows no error), and the world keeps its fictional characters."""
    at = _utc(at) or now()
    if user is None:
        return {"at": at.isoformat(), "people": [], "linked": False, "reason": "not logged in to the dashboard"}
    try:
        a = await need(db, user, "personnel.read", request)
    except HTTPException as e:
        if e.status_code != 403:
            raise
        return {"at": at.isoformat(), "people": [], "linked": False, "reason": "no personnel permission"}
    limit = max(1, min(limit, 80))
    q = a.where(select(Personnel).where(Personnel.status != "inactive"), Personnel.department_id).order_by(Personnel.service_no).limit(limit)
    codes = {d.id: d.code for d in (await db.execute(select(Department))).scalars()}
    out = []
    for p in (await db.execute(q)).scalars():
        av = await availability(db, p, at)
        until = None
        if av["entry"] is not None:
            e = await db.get(ScheduleEntry, av["entry"])
            until = _utc(e.ends_at).isoformat() if e else None
        out.append({"id": p.id, "service_no": p.service_no, "name": p.full_name, "grade": p.grade, "position": p.position,
                    "department": codes.get(p.department_id), "state": av["state"], "text": av["text"], "until": until})
    return {"at": at.isoformat(), "people": out, "linked": True}


@router.get("/personnel/{pid}/week")
async def week(pid: int, request: Request, start: date | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "personnel.read", request)
    p = await _scoped_person(db, a, pid)
    start = start or now().date() - timedelta(days=now().weekday())
    t0 = datetime.combine(start, time(0), tzinfo=timezone.utc)
    rows = (await db.execute(select(ScheduleEntry).where(ScheduleEntry.personnel_id == pid, ScheduleEntry.starts_at < t0 + timedelta(days=7),
                                                         ScheduleEntry.ends_at > t0).order_by(ScheduleEntry.starts_at))).scalars().all()
    days = [{"day": (start + timedelta(days=i)).isoformat(), "entries": []} for i in range(7)]
    hours = {}
    for e in rows:
        d = (_utc(e.starts_at).date() - start).days
        if 0 <= d < 7:
            days[d]["entries"].append(dump(e))
        if e.status != "cancelled":
            hours[e.kind] = round(hours.get(e.kind, 0) + (_utc(e.ends_at) - _utc(e.starts_at)).total_seconds() / 3600, 1)
    return {"personnel": p.service_no, "start": start.isoformat(), "days": days, "hours": hours}


@router.get("/personnel/{pid}/summary")
async def summary(pid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "personnel.read", request)
    p = await _scoped_person(db, a, pid)
    perms = await grants(db, user)
    since = now().date() - timedelta(days=30)
    att = (await db.execute(select(PersonnelAttendance.status, func.count()).where(PersonnelAttendance.personnel_id == pid,
                                                                                   PersonnelAttendance.day >= since)
                            .group_by(PersonnelAttendance.status))).all()
    att = {s: n for s, n in att}
    total = sum(att.values())
    fit = (await db.execute(select(FitnessAssessment).where(FitnessAssessment.personnel_id == pid).order_by(FitnessAssessment.day))).scalars().all()
    bed = (await db.execute(select(Accommodation).where(Accommodation.personnel_id == pid, Accommodation.active))).scalars().first()
    out = {"profile": dump(p), "availability": await availability(db, p, now()),
           "accommodation": None if bed is None else {"facility_id": bed.facility_id, "facility": (await db.get(Facility, bed.facility_id)).name,
                                                      "room": bed.room, "bed": bed.bed},
           "attendance_30d": {"counts": att, "rate": None if not total else round(100 * (att.get("present", 0) + att.get("late", 0)) / total, 1)},
           "fitness": {"latest": dump(fit[-1]) if fit else None, "trend": fitness.trend([f.score for f in fit[-5:]]),
                       "history": [{"day": f.day.isoformat(), "score": f.score, "category": f.category} for f in fit]},
           "training": None, "certificates": [], "medical_category": None, "welfare_open": None}
    if p.trainee_id and "training.read" in perms:
        from app.api.training import history_for     # training history and certificates come from Phase 2
        t = await db.get(Trainee, p.trainee_id)
        out["training"] = await history_for(db, t)
        out["certificates"] = [dump(c) for c in (await db.execute(select(Certificate).where(Certificate.trainee_id == p.trainee_id))).scalars()]
    med = (await db.execute(select(MedicalStatus).where(MedicalStatus.personnel_id == pid))).scalars().first()
    # the category is shared for readiness planning; restrictions and notes stay with medical staff
    out["medical_category"] = med.category if med else "not recorded"
    if "medical.read" in perms and med:
        out["medical"] = dump(med)
    if "welfare.read" in perms:
        out["welfare_open"] = (await db.execute(select(func.count()).where(WelfareRecord.personnel_id == pid, WelfareRecord.status == "open"))).scalar_one()
    return out


@router.get("/personnel/readiness")
async def readiness(request: Request, department_id: int | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Counts only (from stored records): status, availability now, medical category, latest fitness category."""
    a = await need(db, user, "personnel.read", request)
    q = a.where(select(Personnel), Personnel.department_id)
    if department_id is not None:
        q = q.where(Personnel.department_id == department_id)
    people = (await db.execute(q)).scalars().all()
    ids = [p.id for p in people]
    out = {"people": len(people), "status": {}, "availability": {}, "medical": {}, "fitness": {}}
    for p in people:
        out["status"][p.status] = out["status"].get(p.status, 0) + 1
        s = (await availability(db, p, now()))["state"]
        out["availability"][s] = out["availability"].get(s, 0) + 1
    meds = dict((await db.execute(select(MedicalStatus.personnel_id, MedicalStatus.category).where(MedicalStatus.personnel_id.in_(ids)))).all()) if ids else {}
    for i in ids:
        c = meds.get(i, "not recorded")
        out["medical"][c] = out["medical"].get(c, 0) + 1
    for i in ids:
        f = (await db.execute(select(FitnessAssessment.category).where(FitnessAssessment.personnel_id == i).order_by(FitnessAssessment.day.desc()))).scalars().first()
        c = f or "not assessed"
        out["fitness"][c] = out["fitness"].get(c, 0) + 1
    ready = sum(1 for p in people if p.status == "active" and meds.get(p.id) == "fit")
    out["ready_percent"] = round(100 * ready / len(people), 1) if people else None
    out["explanation"] = "Ready = status active and medical category fit. People without a medical record are not counted as ready."
    return out


# ---- training connects to the schedule -----------------------------------------------------------------------------
@router.post("/course-sessions/{sid}/schedule-personnel")
async def schedule_from_session(sid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Adds a course session to the schedule of everyone enrolled in its course who has a personnel record.
    People with a conflicting entry are reported, not double-booked."""
    a = await need(db, user, "personnel.manage", request)
    s = await db.get(CourseSession, sid)
    if s is None:
        raise HTTPException(404, "Course session not found.")
    people = (await db.execute(select(Personnel).join(Enrollment, Enrollment.trainee_id == Personnel.trainee_id)
                               .where(Enrollment.course_id == s.course_id, Enrollment.status == "enrolled"))).scalars().all()
    added, skipped = [], []
    for p in people:
        if not a.allows(p.department_id):
            skipped.append({"service_no": p.service_no, "reason": "outside your departments"}); continue
        if (await db.execute(select(ScheduleEntry).where(ScheduleEntry.personnel_id == p.id, ScheduleEntry.course_session_id == sid))).scalars().first():
            skipped.append({"service_no": p.service_no, "reason": "already scheduled"}); continue
        try:
            await check_schedule(db, p.id, "training", _utc(s.starts_at), _utc(s.ends_at))
        except HTTPException as e:
            skipped.append({"service_no": p.service_no, "reason": e.detail}); continue
        e = ScheduleEntry(personnel_id=p.id, kind="training", title=s.title, starts_at=s.starts_at, ends_at=s.ends_at,
                          facility_id=s.facility_id, course_session_id=sid, created_by=user.id)
        db.add(e); await db.flush()
        audit.record(db, "schedule_entry.created", actor=user, entity="schedule_entry", entity_id=e.id, after=dump(e),
                     department_id=p.department_id, summary=f"{p.service_no} scheduled for course session {s.title}", ip=a.ip)
        added.append(p.service_no)
    await db.commit()
    return {"added": added, "skipped": skipped}
