"""Training and scenario management (expansion Phase 2).

Records (facilities, courses, enrollment, course sessions, assessment templates, scenarios) are declared resources
(app.services.resources). The workflows have their own endpoints here:

  attendance           PUT  /api/course-sessions/{id}/attendance   (enrolled trainees only; marks the session held)
  assessment           POST /api/assessment-records                (scored by app.services.assessment, never invented)
  independent review   POST /api/assessment-records/{id}/review    (the reviewer must not be the assessor)
  certificate          POST /api/assessment-records/{id}/certificate, POST /api/certificates/{id}/revoke
  scenario lifecycle   POST /api/scenarios/{id}/submit | approve | return | retire  (approver is not the author)
  scenario assignment  POST /api/scenarios/{id}/assign             (prerequisites checked; override needs a reason)
  launch in trainer    POST /api/scenarios/{id}/launch             (opens an exercise the trainer picks up by name)
  scenario run         POST /api/scenarios/{id}/runs, POST /api/scenario-runs/{id}/review
  history / progress   GET  /api/trainees/{id}/history, /api/training/progress, /api/training/instructors,
                       GET  /api/me/training
"""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.database.session import get_db
from app.models.foundation import Department
from app.models.platform import Assignment, Exercise, Trainee, User
from app.models.session import TrainingSession
from app.models.training import (Assessment, AssessmentRecord, Attendance, Certificate, CompetencyRecord, Course,
                                 CourseSession, Enrollment, Facility, Scenario, ScenarioAssignment, ScenarioRun)
from app.services import audit
from app.services.assessment import METRICS, NotAssessed, objectives_to_criteria, score, validate_criteria
from app.services.permissions import Access, access, grants
from app.services.resources import F, Resource, dump, need, ref_model, register
from app.api.logistics import SITES

SITE_CHOICES = {"": "-", **SITES}   # the Phase 8 site map (Phase 13 places facilities on it)

router = APIRouter(prefix="/api", tags=["Training"])
now = lambda: datetime.now(timezone.utc)  # noqa: E731

ref_model("trainees", Trainee)
ref_model("users", User)
ref_model("departments", Department)
ref_model("exercises", Exercise)

# Training categories: the training catalogue (master specification Part A §4)
CATEGORIES = {"TR-A": "General military education", "TR-B": "Leadership and management", "TR-C": "Physical fitness",
              "TR-D": "First aid and emergency preparedness", "TR-E": "Communications and coordination",
              "TR-F": "Logistics and resource management", "TR-G": "Engineering and infrastructure",
              "TR-H": "Environmental awareness", "TR-I": "Peace support operations", "TR-J": "Humanitarian assistance",
              "TR-K": "Disaster response", "TR-L": "Equipment maintenance and safety",
              "TR-M": "Navigation and geographical awareness", "TR-N": "Institutional administration"}
# Environments the trainer can load (extended as environments are added)
ENVIRONMENTS = {"village": "Village (fictional)", "jungle": "Rainforest valley (fictional)", "urban": "District town (fictional)",
                "desert": "Arid basin waystation (fictional)", "plain": "Plain ground"}
WEATHER = {"clear": "Clear", "overcast": "Overcast", "mist": "Mist", "rain": "Rain", "storm": "Storm", "dust": "Dust haze",
           "variable": "Variable (changes by itself)"}
TIMES = {"dawn": "Dawn", "morning": "Morning", "midday": "Midday", "afternoon": "Afternoon", "dusk": "Dusk", "night": "Night"}
ACTIVITIES = {"stand", "move", "dis", "asm", "test", "fibua"}


def _utc(v):
    return v.replace(tzinfo=timezone.utc) if isinstance(v, datetime) and v.tzinfo is None else v


# ---- hooks for declared resources ---------------------------------------------------------------------------------
async def _session_rules(db: AsyncSession, a: Access, data: dict, obj):
    starts = _utc(data.get("starts_at", getattr(obj, "starts_at", None)))
    ends = _utc(data.get("ends_at", getattr(obj, "ends_at", None)))
    if starts and ends and ends <= starts:
        raise HTTPException(422, "A session must end after it starts.")
    status = data.get("status", getattr(obj, "status", "scheduled"))
    if status == "cancelled":
        return
    me = getattr(obj, "id", None)
    clash = and_(CourseSession.starts_at < ends, CourseSession.ends_at > starts, CourseSession.status != "cancelled",
                 CourseSession.id != (me or 0))
    for col, what in (("facility_id", "facility"), ("instructor_id", "instructor")):
        v = data.get(col, getattr(obj, col, None))
        if v is not None:
            other = (await db.execute(select(CourseSession).where(clash, getattr(CourseSession, col) == v))).scalars().first()
            if other:
                raise HTTPException(409, f"The {what} is already booked for '{other.title}' at that time.")


async def _assessment_rules(db, a, data, obj):
    if "criteria" in data and data["criteria"] is not None:
        try:
            data["criteria"] = validate_criteria(data["criteria"])
        except ValueError as e:
            raise HTTPException(422, str(e))


async def _enrollment_rules(db, a, data, obj):
    if data.get("status") == "completed":
        raise HTTPException(422, "An enrollment is completed by issuing a certificate, not by editing it.")
    if obj is None:
        t = await db.get(Trainee, data["trainee_id"])
        if not t.active:
            raise HTTPException(422, "That trainee record is inactive.")


async def _scenario_rules(db, a, data, obj):
    if "objectives" in data:
        objectives = data["objectives"] or []
        if not isinstance(objectives, list) or not all(isinstance(o, dict) and o.get("key") for o in objectives):
            raise HTTPException(422, "Objectives must be a list of {key, text, weight, metric?, target?, critical?}.")
        try:
            objectives_to_criteria(objectives)
        except ValueError as e:
            raise HTTPException(422, f"Objectives: {e}")
    if "resources" in data and data["resources"] is not None:
        r = data["resources"]
        if not isinstance(r, dict) or not all(isinstance(k, str) and isinstance(v, (int, float)) and v >= 0 for k, v in r.items()):
            raise HTTPException(422, "Resources must be {name: quantity} with quantities of 0 or more.")
    if "events" in data and data["events"] is not None:
        ev = data["events"]
        if not isinstance(ev, list) or not all(isinstance(e, dict) and isinstance(e.get("at_min"), (int, float)) and e.get("text")
                                                for e in ev):
            raise HTTPException(422, "Events must be a list of {at_min, type, text}.")
    if "activities" in data and data["activities"] is not None:
        bad = set(data["activities"]) - ACTIVITIES
        if bad:
            raise HTTPException(422, f"Unknown trainer activities: {', '.join(sorted(bad))}.")
    if obj is None:
        data["created_by"] = a.user.id
        data["status"] = "draft"
    elif obj.status in ("approved", "review") and data:
        data["status"] = "draft"            # an approved scenario that is changed must be approved again
        data["approved_by"] = None
        data["approved_at"] = None


def _criteria_help():
    return ("List of {key, label, weight, source: manual|trainer|attendance|scenario, max (manual), metric: "
            + "|".join(METRICS) + " and target (trainer), critical, min_percent, competency}")


TR = "Training"
register(
    Resource("facilities", "facility", "Facilities", Facility, "training.read", "training.manage", module=TR, dept="department_id",
             search=["name", "location"], order=["name"], label="name",
             description="Classrooms, ranges, field areas and simulators where sessions are held (fictional).",
             fields=[F("name", "Name", required=True, max_len=80),
                     F("kind", "Kind", "choice", required=True, choices={"classroom": "Classroom", "range": "Range",
                       "field": "Field area", "simulator": "Simulator", "gym": "Gym", "barracks": "Barracks",
                       "quarters": "Sleeping quarters", "dining": "Dining facility", "medical": "Medical room", "washroom": "Washroom",
                       "storage": "Storage", "office": "Office", "recreation": "Recreation area", "other": "Other"}),
                     F("location", "Location", default="", max_len=120),
                     F("site", "Site map point", "choice", choices=SITE_CHOICES, list_view=False),
                     F("capacity", "Capacity", "int", default=0, min=0, max=10000),
                     F("department_id", "Department", "ref", ref="departments"),
                     F("active", "Active", "bool", default=True)]),
    Resource("courses", "course", "Courses", Course, "training.read", "training.manage", module=TR, dept="department_id",
             search=["code", "title"], order=["code"], label="code",
             description="Courses in the training catalogue's categories, with their objectives.",
             fields=[F("code", "Code", required=True, max_len=20),
                     F("title", "Title", required=True),
                     F("category", "Category", "choice", required=True, choices=CATEGORIES),
                     F("description", "Description", "text", default="", list_view=False),
                     F("objectives", "Objectives", "list", default=[], list_view=False),
                     F("duration_hours", "Hours", "float", default=0, min=0, max=10000),
                     F("department_id", "Department", "ref", ref="departments"),
                     F("active", "Active", "bool", default=True)]),
    Resource("enrollments", "enrollment", "Enrollment", Enrollment, "training.read", "training.manage", module=TR,
             via=("trainee_id", Trainee, "department_id"), order=["-enrolled_at"], validate=_enrollment_rules,
             readonly=["enrolled_at", "completed_at"], deletable=True,
             fields=[F("course_id", "Course", "ref", required=True, ref="courses"),
                     F("trainee_id", "Trainee", "ref", required=True, ref="trainees"),
                     F("status", "Status", "choice", default="enrolled", choices={"enrolled": "Enrolled", "completed": "Completed",
                                                                                   "withdrawn": "Withdrawn"})]),
    Resource("course_sessions", "course_session", "Schedule", CourseSession, "training.read", "training.manage", module=TR,
             via=("course_id", Course, "department_id"), order=["starts_at"], label="title", search=["title"],
             validate=_session_rules, description="Taught sessions. Facilities and instructors cannot be double-booked.",
             fields=[F("course_id", "Course", "ref", required=True, ref="courses"),
                     F("title", "Title", required=True),
                     F("starts_at", "Starts", "datetime", required=True),
                     F("ends_at", "Ends", "datetime", required=True),
                     F("facility_id", "Facility", "ref", ref="facilities"),
                     F("instructor_id", "Instructor", "ref", ref="users"),
                     F("status", "Status", "choice", default="scheduled",
                       choices={"scheduled": "Scheduled", "held": "Held", "cancelled": "Cancelled"}),
                     F("exercise_id", "Trainer exercise", "ref", ref="exercises", list_view=False),
                     F("notes", "Notes", "text", default="", list_view=False)]),
    Resource("assessments", "assessment", "Assessment templates", Assessment, "training.read", "training.manage", module=TR,
             via=("course_id", Course, "department_id"), order=["title"], label="title", search=["title"],
             validate=_assessment_rules,
             description="Configurable criteria with weights; critical criteria must be met whatever the total.",
             fields=[F("title", "Title", required=True),
                     F("course_id", "Course", "ref", ref="courses"),
                     F("kind", "Kind", "choice", default="practical", choices={"practical": "Practical", "written": "Written",
                                                                                "scenario": "Scenario", "trainer": "Trainer"}),
                     F("pass_mark", "Pass mark (%)", "float", default=60, min=0, max=100),
                     F("criteria", "Criteria", "json", required=True, list_view=False, help=_criteria_help()),
                     F("active", "Active", "bool", default=True)]),
    Resource("scenarios", "scenario", "Scenarios", Scenario, "training.read", "scenarios.manage", module=TR, dept="department_id",
             search=["code", "title", "description"], order=["code"], label="code", validate=_scenario_rules,
             readonly=["status", "created_by", "approved_by", "approved_at"],
             description="Fictional training scenarios. A changed scenario goes back to draft and must be approved again.",
             fields=[F("code", "Code", required=True, max_len=20),
                     F("title", "Title", required=True),
                     F("catalogue_code", "Catalogue entry", default=None, max_len=20, list_view=False),
                     F("description", "Description", "text", default="", list_view=False),
                     F("environment", "Environment", "choice", default="village", choices=ENVIRONMENTS),
                     F("terrain", "Terrain", default="", max_len=40, list_view=False),
                     F("weather", "Weather", "choice", default="clear", choices=WEATHER),
                     F("time_of_day", "Time of day", "choice", default="morning", choices=TIMES),
                     F("duration_min", "Duration (min)", "int", default=30, min=1, max=10080),
                     F("difficulty", "Difficulty", "int", default=2, min=1, max=5),
                     F("personnel", "Personnel", "int", default=1, min=1, max=10000, list_view=False),
                     F("communications", "Communications", "choice", default="normal",
                       choices={"normal": "Normal", "degraded": "Degraded", "cut": "Cut"}, list_view=False),
                     F("activities", "Trainer activities", "list", default=[], list_view=False,
                       help="Trainer modes opened at launch: " + ", ".join(sorted(ACTIVITIES))),
                     F("objectives", "Objectives", "json", default=[], list_view=False,
                       help="List of {key, text, weight, critical?, metric?: accuracy|score|hits|duration_s, target?}"),
                     F("prerequisites", "Prerequisites", "list", default=[], list_view=False,
                       help="Course codes (a valid certificate) or scenario codes (an approved passing run)"),
                     F("resources", "Resources", "json", default={}, list_view=False, help="{name: quantity}"),
                     F("events", "Timed events", "json", default=[], list_view=False, help="List of {at_min, type, text}"),
                     F("safety", "Safety rules", "list", default=[], list_view=False),
                     F("pass_mark", "Pass mark (%)", "float", default=60, min=0, max=100, list_view=False),
                     F("department_id", "Department", "ref", ref="departments")]),
    # Read-only views; these records are written by the workflow endpoints below
    Resource("attendance", "attendance", "Attendance", Attendance, "training.read", "training.manage", module=TR,
             via=("trainee_id", Trainee, "department_id"), order=["-recorded_at"], creatable=False, editable=False,
             readonly=["session_id", "trainee_id", "status", "note", "recorded_by", "recorded_at"], fields=[]),
    Resource("assessment_records", "assessment_record", "Assessment records", AssessmentRecord, "training.read",
             "assessments.record", module=TR, via=("trainee_id", Trainee, "department_id"), order=["-created_at"],
             creatable=False, editable=False,
             readonly=["assessment_id", "trainee_id", "percent", "result", "status", "assessor_id", "reviewer_id", "created_at"],
             fields=[]),
    Resource("certificates", "certificate", "Certificates", Certificate, "training.read", "certificates.issue", module=TR,
             via=("trainee_id", Trainee, "department_id"), order=["-issued_at"], creatable=False, editable=False, label="number",
             readonly=["number", "trainee_id", "course_id", "record_id", "issued_at", "revoked"], fields=[]),
    Resource("competency_records", "competency_record", "Competencies", CompetencyRecord, "training.read", "assessments.record",
             module=TR, via=("trainee_id", Trainee, "department_id"), order=["-at"], creatable=False, editable=False,
             readonly=["trainee_id", "competency", "percent", "record_id", "run_id", "at"], fields=[]),
    Resource("scenario_assignments", "scenario_assignment", "Scenario assignments", ScenarioAssignment, "training.read",
             "scenarios.manage", module=TR, via=("trainee_id", Trainee, "department_id"), order=["-created_at"],
             creatable=False, editable=False, deletable=True,
             readonly=["scenario_id", "trainee_id", "due", "status", "assigned_by", "created_at"], fields=[]),
    Resource("scenario_runs", "scenario_run", "Scenario runs", ScenarioRun, "training.read", "assessments.record", module=TR,
             via=("trainee_id", Trainee, "department_id"), order=["-created_at"], creatable=False, editable=False,
             readonly=["scenario_id", "trainee_id", "percent", "result", "status", "safety_breaches", "source", "created_at"],
             fields=[]),
)


# ---- helpers -------------------------------------------------------------------------------------------------------
async def _trainee(db: AsyncSession, a: Access | None, trainee_id: int) -> Trainee:
    t = await db.get(Trainee, trainee_id)
    if t is None:
        raise HTTPException(404, "Trainee not found.")
    if a is not None:
        a.check(t.department_id)
    return t


def _trainer_result(s: TrainingSession) -> dict:
    return {"id": s.id, "mode": s.mode, "weapon": s.weapon, "score": s.score, "shots": s.shots, "hits": s.hits,
            "accuracy": s.accuracy, "duration_s": s.duration_s, "rating": s.rating, "created_at": dump(s)["created_at"]}


async def _trainer_evidence(db: AsyncSession, t: Trainee, session_id: int | None) -> dict | None:
    if session_id is None:
        return None
    s = await db.get(TrainingSession, session_id)
    if s is None:
        raise HTTPException(404, "Trainer result not found.")
    if s.trainee_id != t.id and (s.soldier or "").strip().lower() != t.name.strip().lower():
        raise HTTPException(422, "That trainer result belongs to someone else.")
    return _trainer_result(s)


async def _attendance(db: AsyncSession, course_id: int | None, trainee_id: int) -> tuple[int, int] | None:
    if course_id is None:
        return None
    rows = (await db.execute(select(Attendance.status).join(CourseSession, CourseSession.id == Attendance.session_id)
                             .where(CourseSession.course_id == course_id, Attendance.trainee_id == trainee_id))).scalars().all()
    counted = [r for r in rows if r != "excused"]
    return (sum(r in ("present", "late") for r in counted), len(counted))


def _competencies(db: AsyncSession, trainee_id: int, record_id: int, breakdown: list[dict]):
    for row in breakdown:
        if row.get("competency"):
            db.add(CompetencyRecord(trainee_id=trainee_id, competency=row["competency"], percent=row["percent"], record_id=record_id))


# ---- attendance -----------------------------------------------------------------------------------------------------
class AttendanceEntry(BaseModel):
    trainee_id: int
    status: str = Field(pattern="^(present|late|absent|excused)$")
    note: str = Field(default="", max_length=200)


class AttendanceIn(BaseModel):
    entries: list[AttendanceEntry] = Field(min_length=1, max_length=500)


@router.put("/course-sessions/{session_id}/attendance")
async def record_attendance(session_id: int, body: AttendanceIn, request: Request, user: User = Depends(current_user),
                            db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "training.manage", request)
    cs = await db.get(CourseSession, session_id)
    if cs is None:
        raise HTTPException(404, "Session not found.")
    course = await db.get(Course, cs.course_id)
    a.check(course.department_id)
    if cs.status == "cancelled":
        raise HTTPException(409, "The session was cancelled.")
    if _utc(cs.starts_at) > now() + timedelta(hours=1):
        raise HTTPException(409, "Attendance can be recorded from one hour before the session starts.")
    enrolled = set((await db.execute(select(Enrollment.trainee_id).where(Enrollment.course_id == cs.course_id,
                                                                         Enrollment.status != "withdrawn"))).scalars())
    existing = {x.trainee_id: x for x in (await db.execute(select(Attendance).where(Attendance.session_id == session_id))).scalars()}
    changes = {}
    for e in body.entries:
        if e.trainee_id not in enrolled:
            raise HTTPException(422, f"Trainee {e.trainee_id} is not enrolled in this course.")
        t = await _trainee(db, a, e.trainee_id)
        row = existing.get(e.trainee_id)
        if row is None:
            db.add(Attendance(session_id=session_id, trainee_id=t.id, status=e.status, note=e.note, recorded_by=user.id))
        elif (row.status, row.note) != (e.status, e.note):
            row.status, row.note, row.recorded_by, row.recorded_at = e.status, e.note, user.id, now()
        else:
            continue
        changes[t.name] = e.status
    before_status = cs.status
    if cs.status == "scheduled":
        cs.status = "held"
    audit.record(db, "attendance.recorded", actor=user, entity="course_session", entity_id=cs.id,
                 before={"status": before_status}, after={"status": cs.status, "attendance": changes},
                 department_id=course.department_id, summary=f"Attendance for '{cs.title}': {len(changes)} change(s)", ip=a.ip)
    await db.commit()
    rows = (await db.execute(select(Attendance).where(Attendance.session_id == session_id))).scalars().all()
    return {"session": dump(cs), "attendance": [dump(r) for r in rows]}


# ---- assessments -----------------------------------------------------------------------------------------------------
class RecordIn(BaseModel):
    assessment_id: int
    trainee_id: int
    inputs: dict[str, float] = Field(default_factory=dict)     # manual criterion values
    trainer_session_id: int | None = None
    feedback: str = Field(default="", max_length=4000)


class ReviewIn(BaseModel):
    decision: str = Field(pattern="^(approve|return)$")
    note: str = Field(default="", max_length=2000)


@router.post("/assessment-records", status_code=201)
async def record_assessment(body: RecordIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "assessments.record", request)
    tpl = await db.get(Assessment, body.assessment_id)
    if tpl is None or not tpl.active:
        raise HTTPException(404, "Assessment template not found or inactive.")
    t = await _trainee(db, a, body.trainee_id)
    trainer = await _trainer_evidence(db, t, body.trainer_session_id)
    try:
        r = score(tpl.criteria, tpl.pass_mark, manual=body.inputs, trainer=trainer, attendance=await _attendance(db, tpl.course_id, t.id))
    except (NotAssessed, ValueError) as e:
        raise HTTPException(422, str(e))
    rec = AssessmentRecord(assessment_id=tpl.id, trainee_id=t.id, inputs={"manual": body.inputs, "trainer_session_id": body.trainer_session_id},
                           breakdown=r["breakdown"] + [{"reasons": r["reasons"]}], percent=r["percent"], result=r["result"],
                           feedback=body.feedback, assessor_id=user.id, status="submitted")
    db.add(rec)
    await db.flush()
    audit.record(db, "assessment.recorded", actor=user, entity="assessment_record", entity_id=rec.id, after=dump(rec),
                 department_id=t.department_id, summary=f"{tpl.title}: {t.name} {r['percent']:g}% ({r['result']}), awaiting review", ip=a.ip)
    await db.commit()
    return dump(rec)


@router.post("/assessment-records/{record_id}/review")
async def review_assessment(record_id: int, body: ReviewIn, request: Request, user: User = Depends(current_user),
                            db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "assessments.approve", request)
    rec = await db.get(AssessmentRecord, record_id)
    if rec is None:
        raise HTTPException(404, "Assessment record not found.")
    t = await _trainee(db, a, rec.trainee_id)
    if rec.assessor_id == user.id:
        raise HTTPException(403, "An assessment must be reviewed by someone other than the assessor.")
    if rec.status != "submitted":
        raise HTTPException(409, f"This record is already {rec.status}.")
    if body.decision == "return" and not body.note.strip():
        raise HTTPException(422, "Say why the record is returned.")
    before = dump(rec)
    rec.status = "approved" if body.decision == "approve" else "returned"
    rec.reviewer_id, rec.review_note, rec.reviewed_at = user.id, body.note, now()
    if rec.status == "approved":
        _competencies(db, t.id, rec.id, [b for b in rec.breakdown if "key" in b])
    audit.record(db, f"assessment.{rec.status}", actor=user, entity="assessment_record", entity_id=rec.id, before=before,
                 after=dump(rec), department_id=t.department_id, summary=f"Assessment #{rec.id} for {t.name} {rec.status}", ip=a.ip)
    await db.commit()
    return dump(rec)


@router.post("/assessment-records/{record_id}/certificate", status_code=201)
async def issue_certificate(record_id: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "certificates.issue", request)
    rec = await db.get(AssessmentRecord, record_id)
    if rec is None:
        raise HTTPException(404, "Assessment record not found.")
    t = await _trainee(db, await access(db, user, "training.read", request) or a, rec.trainee_id)
    if rec.status != "approved" or rec.result != "pass":
        raise HTTPException(409, "Certificates are issued only for approved, passing assessments.")
    if (await db.execute(select(Certificate.id).where(Certificate.record_id == rec.id))).first():
        raise HTTPException(409, "A certificate was already issued for this assessment.")
    tpl = await db.get(Assessment, rec.assessment_id)
    cert = Certificate(number="pending", trainee_id=t.id, course_id=tpl.course_id, record_id=rec.id, issued_by=user.id)
    db.add(cert)
    await db.flush()
    cert.number = f"TS-{now().year}-{cert.id:05d}"
    if tpl.course_id:
        enr = (await db.execute(select(Enrollment).where(Enrollment.course_id == tpl.course_id, Enrollment.trainee_id == t.id))).scalar_one_or_none()
        if enr and enr.status != "completed":
            enr.status, enr.completed_at = "completed", now()
    audit.record(db, "certificate.issued", actor=user, entity="certificate", entity_id=cert.id, after=dump(cert),
                 department_id=t.department_id, summary=f"Certificate {cert.number} issued to {t.name} for {tpl.title}", ip=a.ip)
    await db.commit()
    return dump(cert)


class RevokeIn(BaseModel):
    reason: str = Field(min_length=3, max_length=200)


@router.post("/certificates/{cert_id}/revoke")
async def revoke_certificate(cert_id: int, body: RevokeIn, request: Request, user: User = Depends(current_user),
                             db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "certificates.issue", request)
    cert = await db.get(Certificate, cert_id)
    if cert is None:
        raise HTTPException(404, "Certificate not found.")
    t = await _trainee(db, None, cert.trainee_id)
    if cert.revoked:
        raise HTTPException(409, "Already revoked.")
    before = dump(cert)
    cert.revoked, cert.revoked_reason = True, body.reason
    audit.record(db, "certificate.revoked", actor=user, entity="certificate", entity_id=cert.id, before=before, after=dump(cert),
                 department_id=t.department_id, summary=f"Certificate {cert.number} revoked: {body.reason}", ip=a.ip)
    await db.commit()
    return dump(cert)


# ---- scenarios: lifecycle, assignment, launch, runs ---------------------------------------------------------------
async def _transition(db, user, request, sid: int, perm: str, frm: tuple, to: str, note: str = ""):
    a = await need(db, user, perm, request)
    s = await db.get(Scenario, sid)
    if s is None:
        raise HTTPException(404, "Scenario not found.")
    if s.status not in frm:
        raise HTTPException(409, f"The scenario is {s.status}; this needs it to be {' or '.join(frm)}.")
    before = dump(s)
    if to == "approved":
        if s.created_by == user.id:
            raise HTTPException(403, "A scenario must be approved by someone other than its author.")
        if not s.objectives:
            raise HTTPException(422, "A scenario needs at least one objective before it can be approved.")
        s.approved_by, s.approved_at = user.id, now()
    s.status = to
    audit.record(db, f"scenario.{to}", actor=user, entity="scenario", entity_id=s.id, before=before, after=dump(s),
                 department_id=s.department_id, summary=f"Scenario {s.code} {to}" + (f": {note}" if note else ""), ip=a.ip)
    await db.commit()
    return dump(s)


class NoteIn(BaseModel):
    note: str = Field(default="", max_length=2000)


@router.post("/scenarios/{sid}/submit")
async def submit_scenario(sid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _transition(db, user, request, sid, "scenarios.manage", ("draft",), "review")


@router.post("/scenarios/{sid}/approve")
async def approve_scenario(sid: int, body: NoteIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _transition(db, user, request, sid, "scenarios.approve", ("review",), "approved", body.note)


@router.post("/scenarios/{sid}/return")
async def return_scenario(sid: int, body: NoteIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not body.note.strip():
        raise HTTPException(422, "Say why the scenario is returned.")
    return await _transition(db, user, request, sid, "scenarios.approve", ("review",), "draft", body.note)


@router.post("/scenarios/{sid}/retire")
async def retire_scenario(sid: int, body: NoteIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _transition(db, user, request, sid, "scenarios.manage", ("draft", "review", "approved"), "retired", body.note)


async def _prerequisites_missing(db: AsyncSession, s: Scenario, t: Trainee) -> list[str]:
    missing = []
    for code in s.prerequisites or []:
        course = (await db.execute(select(Course).where(Course.code == code))).scalar_one_or_none()
        if course:
            ok = (await db.execute(select(Certificate.id).where(Certificate.course_id == course.id, Certificate.trainee_id == t.id,
                                                                Certificate.revoked.is_(False)))).first()
        else:
            other = (await db.execute(select(Scenario).where(Scenario.code == code))).scalar_one_or_none()
            ok = other and (await db.execute(select(ScenarioRun.id).where(ScenarioRun.scenario_id == other.id, ScenarioRun.trainee_id == t.id,
                                                                          ScenarioRun.status == "approved", ScenarioRun.result == "pass"))).first()
        if not ok:
            missing.append(code)
    return missing


class AssignScenarioIn(BaseModel):
    trainee_ids: list[int] = Field(min_length=1, max_length=500)
    due: datetime | None = None
    override_reason: str = Field(default="", max_length=200)


@router.post("/scenarios/{sid}/assign")
async def assign_scenario(sid: int, body: AssignScenarioIn, request: Request, user: User = Depends(current_user),
                          db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "scenarios.manage", request)
    scope = await access(db, user, "training.read", request) or a
    s = await db.get(Scenario, sid)
    if s is None:
        raise HTTPException(404, "Scenario not found.")
    if s.status != "approved":
        raise HTTPException(409, "Only approved scenarios can be assigned.")
    have = set((await db.execute(select(ScenarioAssignment.trainee_id).where(ScenarioAssignment.scenario_id == sid))).scalars())
    added, blocked = [], {}
    for tid in sorted(set(body.trainee_ids) - have):
        t = await _trainee(db, scope, tid)
        missing = await _prerequisites_missing(db, s, t)
        if missing and not body.override_reason.strip():
            blocked[t.name] = missing
            continue
        db.add(ScenarioAssignment(scenario_id=sid, trainee_id=tid, due=body.due, assigned_by=user.id))
        added.append(t.name + (f" (prerequisites overridden: {', '.join(missing)})" if missing else ""))
    if blocked:
        raise HTTPException(409, {"message": "Prerequisites not met. Give an override reason to assign anyway.", "missing": blocked})
    if added:
        audit.record(db, "scenario.assigned", actor=user, entity="scenario", entity_id=sid,
                     after={"trainees": added, "override_reason": body.override_reason or None},
                     department_id=s.department_id, summary=f"Scenario {s.code} assigned to {len(added)} trainee(s)", ip=a.ip)
    await db.commit()
    return {"assigned": added}


class LaunchIn(BaseModel):
    title: str = Field(default="", max_length=100)


@router.post("/scenarios/{sid}/launch", status_code=201)
async def launch_scenario(sid: int, body: LaunchIn, request: Request, user: User = Depends(current_user),
                          db: AsyncSession = Depends(get_db)):
    """Open a trainer exercise configured from the scenario, assigned to the scenario's trainees."""
    a = await need(db, user, "scenarios.manage", request)
    await need(db, user, "exercises.manage", request)
    s = await db.get(Scenario, sid)
    if s is None:
        raise HTTPException(404, "Scenario not found.")
    if s.status != "approved":
        raise HTTPException(409, "Only approved scenarios can be launched.")
    if s.environment not in ENVIRONMENTS:
        raise HTTPException(409, f"The trainer cannot load the {s.environment} environment yet.")
    e = Exercise(title=(body.title or f"{s.code}: {s.title}")[:100], environment=s.environment, time_of_day=s.time_of_day,
                 weather=s.weather, activities=s.activities or ["stand"], status="open", notes=f"Launched from scenario {s.code}",
                 created_by=user.id, scenario_id=s.id)
    db.add(e)
    await db.flush()
    tids = (await db.execute(select(ScenarioAssignment.trainee_id).where(ScenarioAssignment.scenario_id == sid))).scalars().all()
    for tid in tids:
        db.add(Assignment(exercise_id=e.id, trainee_id=tid))
    audit.record(db, "scenario.launched", actor=user, entity="scenario", entity_id=sid, after={"exercise_id": e.id, "trainees": len(tids)},
                 department_id=s.department_id, summary=f"Scenario {s.code} launched as exercise #{e.id} for {len(tids)} trainee(s)", ip=a.ip)
    await db.commit()
    return {"exercise_id": e.id, "trainees": len(tids)}


class RunIn(BaseModel):
    trainee_id: int
    outcomes: dict[str, float] = Field(default_factory=dict)
    safety_breaches: int = Field(default=0, ge=0, le=1000)
    trainer_session_id: int | None = None
    seed: int = Field(default=1, ge=0, le=2**31 - 1)
    started_at: datetime | None = None
    ended_at: datetime | None = None
    events: list[dict] = Field(default_factory=list, max_length=2000)
    note: str = Field(default="", max_length=2000)


@router.post("/scenarios/{sid}/runs", status_code=201)
async def record_run(sid: int, body: RunIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "assessments.record", request)
    s = await db.get(Scenario, sid)
    if s is None:
        raise HTTPException(404, "Scenario not found.")
    if s.status != "approved":
        raise HTTPException(409, "Runs are recorded only for approved scenarios.")
    t = await _trainee(db, a, body.trainee_id)
    trainer = await _trainer_evidence(db, t, body.trainer_session_id)
    try:
        r = score(objectives_to_criteria(s.objectives), s.pass_mark, trainer=trainer, outcomes=body.outcomes,
                  safety_breaches=body.safety_breaches)
    except (NotAssessed, ValueError) as e:
        raise HTTPException(422, str(e))
    run = ScenarioRun(scenario_id=sid, trainee_id=t.id, seed=body.seed, source="instructor", recorded_by=user.id,
                      started_at=body.started_at, ended_at=body.ended_at, outcomes=body.outcomes, safety_breaches=body.safety_breaches,
                      events=body.events + ([{"type": "note", "text": body.note}] if body.note else []),
                      breakdown=r["breakdown"] + [{"reasons": r["reasons"]}], percent=r["percent"], result=r["result"], status="submitted")
    db.add(run)
    asg = (await db.execute(select(ScenarioAssignment).where(ScenarioAssignment.scenario_id == sid,
                                                             ScenarioAssignment.trainee_id == t.id))).scalar_one_or_none()
    if asg:
        asg.status = "submitted"
    await db.flush()
    audit.record(db, "scenario_run.recorded", actor=user, entity="scenario_run", entity_id=run.id, after=dump(run),
                 department_id=t.department_id, summary=f"{s.code}: {t.name} {r['percent']:g}% ({r['result']}), awaiting review", ip=a.ip)
    await db.commit()
    return dump(run)


@router.post("/scenario-runs/{run_id}/review")
async def review_run(run_id: int, body: ReviewIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "assessments.approve", request)
    run = await db.get(ScenarioRun, run_id)
    if run is None:
        raise HTTPException(404, "Scenario run not found.")
    t = await _trainee(db, a, run.trainee_id)
    if run.recorded_by == user.id:
        raise HTTPException(403, "A run must be reviewed by someone other than the person who recorded it.")
    if run.status != "submitted":
        raise HTTPException(409, f"This run is already {run.status}.")
    if body.decision == "return" and not body.note.strip():
        raise HTTPException(422, "Say why the run is returned.")
    before = dump(run)
    run.status = "approved" if body.decision == "approve" else "returned"
    run.reviewer_id, run.review_note = user.id, body.note
    if run.status == "approved":
        for b in run.breakdown:
            if b.get("competency"):
                db.add(CompetencyRecord(trainee_id=t.id, competency=b["competency"], percent=b["percent"], run_id=run.id))
        asg = (await db.execute(select(ScenarioAssignment).where(ScenarioAssignment.scenario_id == run.scenario_id,
                                                                 ScenarioAssignment.trainee_id == t.id))).scalar_one_or_none()
        if asg:
            asg.status = "reviewed"
    audit.record(db, f"scenario_run.{run.status}", actor=user, entity="scenario_run", entity_id=run.id, before=before, after=dump(run),
                 department_id=t.department_id, summary=f"Scenario run #{run.id} for {t.name} {run.status}", ip=a.ip)
    await db.commit()
    return dump(run)


# ---- history, progress, instructors, own training --------------------------------------------------------------
async def history_for(db: AsyncSession, t: Trainee) -> list[dict]:
    out = []
    name = t.name.strip().lower()
    for s in (await db.execute(select(TrainingSession).where(or_(TrainingSession.trainee_id == t.id,
                                                                    func.lower(TrainingSession.soldier) == name))
                                .order_by(TrainingSession.created_at.desc()).limit(200))).scalars():
        out.append({"at": dump(s)["created_at"], "kind": "trainer", "text": f"{s.mode} with {s.weapon}: score {s.score}, "
                    f"accuracy {s.accuracy:g}%", "ref": s.id})
    for att, cs in (await db.execute(select(Attendance, CourseSession).join(CourseSession, CourseSession.id == Attendance.session_id)
                                     .where(Attendance.trainee_id == t.id))).all():
        out.append({"at": dump(cs)["starts_at"], "kind": "attendance", "text": f"{cs.title}: {att.status}", "ref": cs.id})
    for rec, tpl in (await db.execute(select(AssessmentRecord, Assessment).join(Assessment, Assessment.id == AssessmentRecord.assessment_id)
                                      .where(AssessmentRecord.trainee_id == t.id))).all():
        out.append({"at": dump(rec)["created_at"], "kind": "assessment", "text": f"{tpl.title}: {rec.percent:g}% {rec.result} ({rec.status})",
                    "ref": rec.id})
    for run, sc in (await db.execute(select(ScenarioRun, Scenario).join(Scenario, Scenario.id == ScenarioRun.scenario_id)
                                     .where(ScenarioRun.trainee_id == t.id))).all():
        out.append({"at": dump(run)["created_at"], "kind": "scenario", "text": f"{sc.code} {sc.title}: {run.percent:g}% {run.result} ({run.status})",
                    "ref": run.id})
    for c in (await db.execute(select(Certificate).where(Certificate.trainee_id == t.id))).scalars():
        out.append({"at": dump(c)["issued_at"], "kind": "certificate", "text": f"Certificate {c.number}" + (" (revoked)" if c.revoked else ""),
                    "ref": c.id})
    out.sort(key=lambda x: x["at"] or "", reverse=True)
    return out


async def competencies_for(db: AsyncSession, trainee_id: int) -> list[dict]:
    rows = (await db.execute(select(CompetencyRecord).where(CompetencyRecord.trainee_id == trainee_id)
                             .order_by(CompetencyRecord.at))).scalars().all()
    by: dict[str, list] = {}
    for r in rows:
        by.setdefault(r.competency, []).append(r.percent)
    return [{"competency": k, "latest": v[-1], "best": max(v), "count": len(v)} for k, v in sorted(by.items())]


@router.get("/trainees/{trainee_id}/history")
async def trainee_history(trainee_id: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    t = await db.get(Trainee, trainee_id)
    if t is None:
        raise HTTPException(404, "Trainee not found.")
    if t.user_id != user.id:
        a = await need(db, user, "training.read", request)
        a.check(t.department_id)
    return {"trainee": {"id": t.id, "name": t.name, "group": t.group}, "history": await history_for(db, t),
            "competencies": await competencies_for(db, t.id)}


@router.get("/training/progress")
async def training_progress(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Counts computed from stored records only."""
    a = await need(db, user, "training.read", request)
    courses = (await db.execute(a.where(select(Course), Course.department_id).order_by(Course.code))).scalars().all()
    out = []
    for c in courses:
        enr = (await db.execute(select(Enrollment.status, func.count()).where(Enrollment.course_id == c.id)
                                .group_by(Enrollment.status))).all()
        counts = dict(enr)
        att = (await db.execute(select(Attendance.status, func.count()).join(CourseSession, CourseSession.id == Attendance.session_id)
                                .where(CourseSession.course_id == c.id).group_by(Attendance.status))).all()
        att = dict(att)
        counted = sum(v for k, v in att.items() if k != "excused")
        recs = (await db.execute(select(AssessmentRecord.result, func.count()).join(Assessment, Assessment.id == AssessmentRecord.assessment_id)
                                 .where(Assessment.course_id == c.id, AssessmentRecord.status == "approved")
                                 .group_by(AssessmentRecord.result))).all()
        recs = dict(recs)
        sessions = dict((await db.execute(select(CourseSession.status, func.count()).where(CourseSession.course_id == c.id)
                                          .group_by(CourseSession.status))).all())
        out.append({"course_id": c.id, "code": c.code, "title": c.title, "category": c.category,
                    "enrolled": counts.get("enrolled", 0), "completed": counts.get("completed", 0), "withdrawn": counts.get("withdrawn", 0),
                    "sessions": sessions, "attendance_rate": round((att.get("present", 0) + att.get("late", 0)) / counted * 100, 1) if counted else None,
                    "assessed": sum(recs.values()), "passed": recs.get("pass", 0)})
    runs = (await db.execute(select(Scenario.code, Scenario.title, ScenarioRun.result, func.count())
                             .join(Scenario, Scenario.id == ScenarioRun.scenario_id).where(ScenarioRun.status == "approved")
                             .group_by(Scenario.code, Scenario.title, ScenarioRun.result))).all()
    sc: dict[str, dict] = {}
    for code, title, result, n in runs:
        sc.setdefault(code, {"code": code, "title": title, "pass": 0, "fail": 0})[result] = n
    pending = {"assessments": (await db.execute(select(func.count()).select_from(AssessmentRecord).where(AssessmentRecord.status == "submitted"))).scalar_one(),
               "runs": (await db.execute(select(func.count()).select_from(ScenarioRun).where(ScenarioRun.status == "submitted"))).scalar_one(),
               "scenarios": (await db.execute(select(func.count()).select_from(Scenario).where(Scenario.status == "review"))).scalar_one()}
    return {"courses": out, "scenarios": list(sc.values()), "pending_review": pending}


@router.get("/training/instructors")
async def instructors(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Accounts whose role may run training, with their scheduled load (from course sessions)."""
    await need(db, user, "training.read", request)
    users = (await db.execute(select(User).where(User.active.is_(True)).order_by(User.username))).scalars().all()
    out = []
    t0 = now()
    for u in users:
        if "training.manage" not in await grants(db, u):
            continue
        rows = (await db.execute(select(CourseSession).where(CourseSession.instructor_id == u.id, CourseSession.status != "cancelled"))).scalars().all()
        upcoming = [s for s in rows if _utc(s.starts_at) >= t0]
        hours = sum((_utc(s.ends_at) - _utc(s.starts_at)).total_seconds() for s in rows if s.status == "held") / 3600
        out.append({"id": u.id, "username": u.username, "display_name": u.display_name, "role": u.role, "department_id": u.department_id,
                    "sessions_upcoming": len(upcoming), "sessions_held": sum(s.status == "held" for s in rows), "hours_taught": round(hours, 1),
                    "next": dump(min(upcoming, key=lambda s: _utc(s.starts_at))) if upcoming else None})
    return out


@router.get("/me/training")
async def my_training(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    t = (await db.execute(select(Trainee).where(Trainee.user_id == user.id))).scalar_one_or_none()
    if t is None:
        return {"trainee": None}
    enr = (await db.execute(select(Enrollment, Course).join(Course, Course.id == Enrollment.course_id).where(Enrollment.trainee_id == t.id))).all()
    course_ids = [c.id for _, c in enr]
    upcoming = (await db.execute(select(CourseSession).where(CourseSession.course_id.in_(course_ids or [-1]), CourseSession.status == "scheduled")
                                 .order_by(CourseSession.starts_at).limit(20))).scalars().all()
    asg = (await db.execute(select(ScenarioAssignment, Scenario).join(Scenario, Scenario.id == ScenarioAssignment.scenario_id)
                            .where(ScenarioAssignment.trainee_id == t.id))).all()
    certs = (await db.execute(select(Certificate).where(Certificate.trainee_id == t.id))).scalars().all()
    return {"trainee": {"id": t.id, "name": t.name},
            "courses": [{"code": c.code, "title": c.title, "status": e.status} for e, c in enr],
            "upcoming": [dump(s) for s in upcoming],
            "scenarios": [{"code": s.code, "title": s.title, "status": x.status, "due": dump(x)["due"], "objectives": [o.get("text", o["key"]) for o in s.objectives],
                           "safety": s.safety} for x, s in asg],
            "certificates": [dump(c) for c in certs],
            "history": await history_for(db, t), "competencies": await competencies_for(db, t.id)}
