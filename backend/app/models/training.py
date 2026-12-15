"""Training and scenario management (expansion Phase 2).

Courses are taught in course sessions at facilities, with enrollment and attendance. Assessments hold configurable
criteria; assessment records hold the scores, the explanation computed by the assessment engine and an independent
instructor review. Certificates are issued only from approved, passing records. Scenarios are configurable exercises
(environment, weather, objectives, events, success criteria); runs are what a trainee actually did in one.

Table name note: `training_sessions` already holds trainer results, so taught sessions are `course_sessions`.
"""
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base
from app.models import foundation  # noqa: F401  (departments)

now = lambda: datetime.now(timezone.utc)  # noqa: E731
TS = DateTime(timezone=True)


class Facility(Base):
    __tablename__ = "facilities"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    kind: Mapped[str] = mapped_column(String(30))          # classroom | range | field | simulator | gym | barracks | quarters | dining | medical | washroom | storage | office | recreation | other
    location: Mapped[str] = mapped_column(String(120), default="")
    site: Mapped[str | None] = mapped_column(String(30), default=None)   # Phase 13: a point of the site map (0011)
    capacity: Mapped[int] = mapped_column(Integer, default=0)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class Course(Base):
    __tablename__ = "courses"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    title: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(20))      # a training catalogue code, TR-A ... TR-N
    description: Mapped[str] = mapped_column(Text, default="")
    objectives: Mapped[list] = mapped_column(JSON, default=list)   # [str]
    duration_hours: Mapped[float] = mapped_column(Float, default=0)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class Enrollment(Base):
    __tablename__ = "enrollments"
    __table_args__ = (UniqueConstraint("course_id", "trainee_id", name="uq_enrollment"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    trainee_id: Mapped[int] = mapped_column(ForeignKey("trainees.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(12), default="enrolled")   # enrolled | completed | withdrawn
    enrolled_at: Mapped[datetime] = mapped_column(TS, default=now)
    completed_at: Mapped[datetime | None] = mapped_column(TS, default=None)


class CourseSession(Base):
    """One taught session of a course: when, where, by whom. May be linked to a trainer exercise."""
    __tablename__ = "course_sessions"
    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    facility_id: Mapped[int | None] = mapped_column(ForeignKey("facilities.id", ondelete="SET NULL"), default=None)
    instructor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    starts_at: Mapped[datetime] = mapped_column(TS, index=True)
    ends_at: Mapped[datetime] = mapped_column(TS)
    status: Mapped[str] = mapped_column(String(12), default="scheduled")  # scheduled | held | cancelled
    exercise_id: Mapped[int | None] = mapped_column(ForeignKey("exercises.id", ondelete="SET NULL"), default=None)
    notes: Mapped[str] = mapped_column(Text, default="")


class Attendance(Base):
    __tablename__ = "attendance"
    __table_args__ = (UniqueConstraint("session_id", "trainee_id", name="uq_attendance"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("course_sessions.id", ondelete="CASCADE"), index=True)
    trainee_id: Mapped[int] = mapped_column(ForeignKey("trainees.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(10))       # present | late | absent | excused
    note: Mapped[str] = mapped_column(String(200), default="")
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    recorded_at: Mapped[datetime] = mapped_column(TS, default=now)


class Assessment(Base):
    """An assessment template: criteria with weights and where each score comes from (see services/assessment.py)."""
    __tablename__ = "assessments"
    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int | None] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), default=None, index=True)
    title: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(12), default="practical")   # practical | written | scenario | trainer
    pass_mark: Mapped[float] = mapped_column(Float, default=60)           # percent
    criteria: Mapped[list] = mapped_column(JSON, default=list)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class AssessmentRecord(Base):
    __tablename__ = "assessment_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessments.id", ondelete="CASCADE"), index=True)
    trainee_id: Mapped[int] = mapped_column(ForeignKey("trainees.id", ondelete="CASCADE"), index=True)
    inputs: Mapped[dict] = mapped_column(JSON, default=dict)          # manual criterion values given by the assessor
    breakdown: Mapped[list] = mapped_column(JSON, default=list)       # the engine's per-criterion explanation
    percent: Mapped[float] = mapped_column(Float, default=0)
    result: Mapped[str] = mapped_column(String(10), default="fail")   # pass | fail
    feedback: Mapped[str] = mapped_column(Text, default="")
    assessor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    status: Mapped[str] = mapped_column(String(10), default="submitted")   # submitted | approved | returned
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    review_note: Mapped[str] = mapped_column(Text, default="")
    reviewed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now, index=True)


class Certificate(Base):
    __tablename__ = "certificates"
    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(String(40), unique=True)
    trainee_id: Mapped[int] = mapped_column(ForeignKey("trainees.id", ondelete="CASCADE"), index=True)
    course_id: Mapped[int | None] = mapped_column(ForeignKey("courses.id", ondelete="SET NULL"), default=None)
    record_id: Mapped[int] = mapped_column(ForeignKey("assessment_records.id", ondelete="CASCADE"), unique=True)
    issued_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    issued_at: Mapped[datetime] = mapped_column(TS, default=now)
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)
    revoked_reason: Mapped[str] = mapped_column(String(200), default="")


class CompetencyRecord(Base):
    """A competency shown in an approved assessment (one row per competency per approved record)."""
    __tablename__ = "competency_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    trainee_id: Mapped[int] = mapped_column(ForeignKey("trainees.id", ondelete="CASCADE"), index=True)
    competency: Mapped[str] = mapped_column(String(60), index=True)
    percent: Mapped[float] = mapped_column(Float)
    record_id: Mapped[int | None] = mapped_column(ForeignKey("assessment_records.id", ondelete="CASCADE"), default=None, index=True)
    run_id: Mapped[int | None] = mapped_column(ForeignKey("scenario_runs.id", ondelete="CASCADE"), default=None, index=True)
    at: Mapped[datetime] = mapped_column(TS, default=now)


class Scenario(Base):
    __tablename__ = "scenarios"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    title: Mapped[str] = mapped_column(String(120))
    catalogue_code: Mapped[str | None] = mapped_column(String(20), default=None)   # OP-.. or TR-.. it trains
    description: Mapped[str] = mapped_column(Text, default="")
    environment: Mapped[str] = mapped_column(String(30), default="village")
    terrain: Mapped[str] = mapped_column(String(40), default="")
    weather: Mapped[str] = mapped_column(String(20), default="clear")
    time_of_day: Mapped[str] = mapped_column(String(20), default="morning")
    duration_min: Mapped[int] = mapped_column(Integer, default=30)
    difficulty: Mapped[int] = mapped_column(Integer, default=2)             # 1 (introductory) .. 5 (advanced)
    personnel: Mapped[int] = mapped_column(Integer, default=1)
    communications: Mapped[str] = mapped_column(String(12), default="normal")   # normal | degraded | cut
    activities: Mapped[list] = mapped_column(JSON, default=list)       # trainer modes opened when launched
    objectives: Mapped[list] = mapped_column(JSON, default=list)       # [{key, text, weight}]
    prerequisites: Mapped[list] = mapped_column(JSON, default=list)    # [course or scenario codes]
    resources: Mapped[dict] = mapped_column(JSON, default=dict)        # {name: quantity}
    events: Mapped[list] = mapped_column(JSON, default=list)           # [{at_min, type, text}]
    safety: Mapped[list] = mapped_column(JSON, default=list)           # [str]
    pass_mark: Mapped[float] = mapped_column(Float, default=60)
    status: Mapped[str] = mapped_column(String(10), default="draft")   # draft | review | approved | retired
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    approved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    approved_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class ScenarioAssignment(Base):
    __tablename__ = "scenario_assignments"
    __table_args__ = (UniqueConstraint("scenario_id", "trainee_id", name="uq_scenario_assignment"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    scenario_id: Mapped[int] = mapped_column(ForeignKey("scenarios.id", ondelete="CASCADE"), index=True)
    trainee_id: Mapped[int] = mapped_column(ForeignKey("trainees.id", ondelete="CASCADE"), index=True)
    due: Mapped[datetime | None] = mapped_column(TS, default=None)
    status: Mapped[str] = mapped_column(String(12), default="assigned")   # assigned | submitted | reviewed
    assigned_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class ScenarioRun(Base):
    """One attempt at a scenario: the seed, what was achieved per objective, the event log, and the review."""
    __tablename__ = "scenario_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    scenario_id: Mapped[int] = mapped_column(ForeignKey("scenarios.id", ondelete="CASCADE"), index=True)
    trainee_id: Mapped[int] = mapped_column(ForeignKey("trainees.id", ondelete="CASCADE"), index=True)
    seed: Mapped[int] = mapped_column(Integer, default=1)
    source: Mapped[str] = mapped_column(String(12), default="trainer")    # trainer | instructor (recorded by hand)
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    started_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    ended_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    outcomes: Mapped[dict] = mapped_column(JSON, default=dict)          # {objective key: fraction achieved 0..1}
    safety_breaches: Mapped[int] = mapped_column(Integer, default=0)
    events: Mapped[list] = mapped_column(JSON, default=list)            # simulation event log
    breakdown: Mapped[list] = mapped_column(JSON, default=list)
    percent: Mapped[float] = mapped_column(Float, default=0)
    result: Mapped[str] = mapped_column(String(10), default="fail")
    status: Mapped[str] = mapped_column(String(10), default="submitted")   # submitted | approved | returned
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    review_note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(TS, default=now, index=True)
