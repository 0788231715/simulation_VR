"""Personnel and institutional life (expansion Phase 6).

Every person here is fictional (simulated identities only, never real people's personal or medical data); records
created by the demo/simulation tools carry `simulated = True`.

  personnel                 profile: service number, name, grade, position, department, status; links to an
                            account and to the trainee record (which holds training history and certificates)
  schedule_entries          duty, training, rest, leave, meals, fitness ... with conflict and rest-period rules;
                            may point at a Phase 2 course session (training connects to the schedule)
  personnel_attendance      present / late / absent / excused for a schedule entry or a day
  accommodation             bed allocations in barracks and quarters (facilities), capacity checked
  meal_records              meals and water taken, by dining facility
  welfare_records           wellbeing matters (protected: welfare permissions)
  medical_status            fit / limited / unfit with restrictions (protected: medical permissions)
  fitness_assessments       generic fitness test results, scored by app.services.fitness with an explanation
  exercise_records          physical training done
  facility_services         water and electricity status and readings per facility
  personnel_changes         requests to change department, status, grade or position; applied only when
                            approved by someone other than the requester
"""
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base
from app.models import foundation, training  # noqa: F401  (departments, facilities)

now = lambda: datetime.now(timezone.utc)  # noqa: E731
TS = DateTime(timezone=True)


def _pid():
    return mapped_column(ForeignKey("personnel.id", ondelete="CASCADE"), index=True)


class Personnel(Base):
    __tablename__ = "personnel"
    id: Mapped[int] = mapped_column(primary_key=True)
    service_no: Mapped[str] = mapped_column(String(20), unique=True)      # fictional identifier, e.g. TS-0042
    full_name: Mapped[str] = mapped_column(String(80))
    grade: Mapped[str] = mapped_column(String(30), default="private")
    position: Mapped[str] = mapped_column(String(80), default="")          # role and responsibilities
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    status: Mapped[str] = mapped_column(String(12), default="active")      # active | on_leave | training | detached | inactive
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), unique=True, default=None)
    trainee_id: Mapped[int | None] = mapped_column(ForeignKey("trainees.id", ondelete="SET NULL"), unique=True, default=None)
    joined_on: Mapped[date | None] = mapped_column(Date, default=None)
    notes: Mapped[str] = mapped_column(Text, default="")
    simulated: Mapped[bool] = mapped_column(Boolean, default=True)          # fictional person (always, in this platform)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class ScheduleEntry(Base):
    __tablename__ = "schedule_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = _pid()
    kind: Mapped[str] = mapped_column(String(12))       # duty | training | rest | leave | meal | fitness | welfare | other
    title: Mapped[str] = mapped_column(String(120))
    starts_at: Mapped[datetime] = mapped_column(TS, index=True)
    ends_at: Mapped[datetime] = mapped_column(TS)
    facility_id: Mapped[int | None] = mapped_column(ForeignKey("facilities.id", ondelete="SET NULL"), default=None)
    course_session_id: Mapped[int | None] = mapped_column(ForeignKey("course_sessions.id", ondelete="SET NULL"), default=None)
    status: Mapped[str] = mapped_column(String(10), default="planned")   # planned | done | missed | cancelled
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class PersonnelAttendance(Base):
    __tablename__ = "personnel_attendance"
    __table_args__ = (UniqueConstraint("personnel_id", "day", "entry_id", name="uq_personnel_attendance"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = _pid()
    day: Mapped[date] = mapped_column(Date, index=True)
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("schedule_entries.id", ondelete="CASCADE"), default=None)
    status: Mapped[str] = mapped_column(String(10))     # present | late | absent | excused
    note: Mapped[str] = mapped_column(String(200), default="")
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    recorded_at: Mapped[datetime] = mapped_column(TS, default=now)


class Accommodation(Base):
    __tablename__ = "accommodation"
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = _pid()
    facility_id: Mapped[int] = mapped_column(ForeignKey("facilities.id", ondelete="CASCADE"), index=True)
    room: Mapped[str] = mapped_column(String(20), default="")
    bed: Mapped[str] = mapped_column(String(20), default="")
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date | None] = mapped_column(Date, default=None)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class MealRecord(Base):
    __tablename__ = "meal_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = _pid()
    day: Mapped[date] = mapped_column(Date, index=True)
    meal: Mapped[str] = mapped_column(String(12))       # breakfast | lunch | dinner | field_ration
    facility_id: Mapped[int | None] = mapped_column(ForeignKey("facilities.id", ondelete="SET NULL"), default=None)
    water_litres: Mapped[float] = mapped_column(Float, default=0)
    note: Mapped[str] = mapped_column(String(200), default="")


class WelfareRecord(Base):
    __tablename__ = "welfare_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = _pid()
    day: Mapped[date] = mapped_column(Date)
    category: Mapped[str] = mapped_column(String(20))   # wellbeing | family | recreation | counselling | leave | complaint
    summary: Mapped[str] = mapped_column(Text, default="")
    follow_up_on: Mapped[date | None] = mapped_column(Date, default=None)
    status: Mapped[str] = mapped_column(String(8), default="open")   # open | closed
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)


class MedicalStatus(Base):
    __tablename__ = "medical_status"
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = mapped_column(ForeignKey("personnel.id", ondelete="CASCADE"), unique=True)
    category: Mapped[str] = mapped_column(String(12), default="fit")   # fit | limited | unfit | review
    restrictions: Mapped[str] = mapped_column(String(200), default="")
    review_on: Mapped[date | None] = mapped_column(Date, default=None)
    notes: Mapped[str] = mapped_column(Text, default="")
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    updated_at: Mapped[datetime] = mapped_column(TS, default=now)


class FitnessAssessment(Base):
    __tablename__ = "fitness_assessments"
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = _pid()
    day: Mapped[date] = mapped_column(Date, index=True)
    run_3km_s: Mapped[int | None] = mapped_column(Integer, default=None)
    pushups: Mapped[int | None] = mapped_column(Integer, default=None)
    situps: Mapped[int | None] = mapped_column(Integer, default=None)
    shuttle_level: Mapped[float | None] = mapped_column(Float, default=None)
    score: Mapped[float] = mapped_column(Float, default=0)
    category: Mapped[str] = mapped_column(String(20), default="")
    breakdown: Mapped[list] = mapped_column(JSON, default=list)
    assessor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)


class ExerciseRecord(Base):
    __tablename__ = "exercise_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = _pid()
    day: Mapped[date] = mapped_column(Date, index=True)
    activity: Mapped[str] = mapped_column(String(12))   # run | march | gym | swim | sport | other
    minutes: Mapped[int] = mapped_column(Integer, default=0)
    distance_km: Mapped[float] = mapped_column(Float, default=0)
    note: Mapped[str] = mapped_column(String(200), default="")


class FacilityService(Base):
    __tablename__ = "facility_services"
    id: Mapped[int] = mapped_column(primary_key=True)
    facility_id: Mapped[int] = mapped_column(ForeignKey("facilities.id", ondelete="CASCADE"), index=True)
    service: Mapped[str] = mapped_column(String(12))    # water | electricity
    status: Mapped[str] = mapped_column(String(10), default="ok")   # ok | degraded | out
    reading: Mapped[float | None] = mapped_column(Float, default=None)
    unit: Mapped[str] = mapped_column(String(10), default="")
    note: Mapped[str] = mapped_column(String(200), default="")
    recorded_at: Mapped[datetime] = mapped_column(TS, default=now)


class PersonnelChange(Base):
    __tablename__ = "personnel_changes"
    id: Mapped[int] = mapped_column(primary_key=True)
    personnel_id: Mapped[int] = _pid()
    field: Mapped[str] = mapped_column(String(20))      # department_id | status | grade | position
    old_value: Mapped[str] = mapped_column(String(80), default="")
    new_value: Mapped[str] = mapped_column(String(80))
    reason: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(10), default="pending")   # pending | approved | rejected
    requested_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    decided_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    decision_note: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(TS, default=now)
