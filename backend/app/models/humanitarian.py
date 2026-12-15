"""Peace support and humanitarian assistance (expansion Phase 10). Fictional communities, households and people for
training; nothing refers to real places or persons.

Community assistance   communities, needs_assessments (priority explained), engagements (meetings, public
                       information with language guidance, feedback, complaints), service_activities (who does what where)
Humanitarian           households (registered displaced or affected households, protected), distributions and their
                       lines (entitlement by household size, once per distribution; one stock issue when closed),
                       assistance_records (incl. medical assistance passed to Phase 9 medical requests)
Evacuation             evacuations (independent approval, destination shelter), evacuees (roll call; vulnerable needs;
                       trips booked through Phase 8/9 transport)
Learning               lesson_attempts, humanitarian_exercises (deterministic simulator; optional Phase 2 scenario run)
"""
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base
from app.models import foundation, logistics, support, training  # noqa: F401

now = lambda: datetime.now(timezone.utc)  # noqa: E731
TS = DateTime(timezone=True)


def _fk(table, ondelete="SET NULL", **kw):
    return mapped_column(ForeignKey(f"{table}.id", ondelete=ondelete), **kw)


class Community(Base):
    __tablename__ = "communities"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    site: Mapped[str | None] = mapped_column(String(30), default=None)
    population: Mapped[int] = mapped_column(Integer, default=0)
    households: Mapped[int] = mapped_column(Integer, default=0)
    vulnerable: Mapped[dict] = mapped_column(JSON, default=dict)      # {older_people, children_under5, disabilities, pregnant, unaccompanied}
    contact: Mapped[str] = mapped_column(String(120), default="")     # fictional focal point
    notes: Mapped[str] = mapped_column(Text, default="")
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class NeedsAssessment(Base):
    __tablename__ = "needs_assessments"
    id: Mapped[int] = mapped_column(primary_key=True)
    community_id: Mapped[int] = _fk("communities", "CASCADE", index=True)
    day: Mapped[date] = mapped_column(Date)
    sectors: Mapped[dict] = mapped_column(JSON, default=dict)         # {sector: 0..4}
    people_in_need: Mapped[int] = mapped_column(Integer, default=0)
    priority: Mapped[int] = mapped_column(Integer, default=1)
    explanation: Mapped[str] = mapped_column(String(300), default="")
    method: Mapped[str] = mapped_column(String(15), default="visit")  # visit | focus_group | survey | key_informant
    notes: Mapped[str] = mapped_column(Text, default="")
    by_id: Mapped[int | None] = _fk("users", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class Engagement(Base):
    __tablename__ = "engagements"
    id: Mapped[int] = mapped_column(primary_key=True)
    community_id: Mapped[int | None] = _fk("communities", default=None, index=True)
    at: Mapped[datetime] = mapped_column(TS, default=now)
    kind: Mapped[str] = mapped_column(String(12))                     # meeting | information | feedback | complaint
    topic: Mapped[str] = mapped_column(String(120))
    channel: Mapped[str] = mapped_column(String(20), default="meeting")   # meeting | notice | radio | loudspeaker | visit | phone
    audience: Mapped[str] = mapped_column(String(120), default="")
    content: Mapped[str] = mapped_column(Text, default="")            # summary, or the public message
    guidance: Mapped[dict] = mapped_column(JSON, default=dict)        # language guidance for public information
    follow_up: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(8), default="open")    # open | answered | closed
    by_id: Mapped[int | None] = _fk("users", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class ServiceActivity(Base):
    __tablename__ = "service_activities"
    id: Mapped[int] = mapped_column(primary_key=True)
    community_id: Mapped[int] = _fk("communities", "CASCADE", index=True)
    sector: Mapped[str] = mapped_column(String(12))
    provider: Mapped[str] = mapped_column(String(80))                 # a department or a fictional partner organisation
    activity: Mapped[str] = mapped_column(String(200))
    starts_on: Mapped[date | None] = mapped_column(Date, default=None)
    ends_on: Mapped[date | None] = mapped_column(Date, default=None)
    status: Mapped[str] = mapped_column(String(8), default="planned")   # planned | active | done
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class Household(Base):
    __tablename__ = "households"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    head_name: Mapped[str] = mapped_column(String(80))                # fictional
    size: Mapped[int] = mapped_column(Integer, default=1)
    community_id: Mapped[int | None] = _fk("communities", default=None, index=True)   # community of origin
    shelter_id: Mapped[int | None] = _fk("shelters", default=None, index=True)       # Phase 9 shelter, if sheltered
    vulnerabilities: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(10), default="registered")   # registered | sheltered | relocated | returned
    consent: Mapped[bool] = mapped_column(Boolean, default=False)      # agreed to registration and data use
    registered_at: Mapped[datetime] = mapped_column(TS, default=now)
    notes: Mapped[str] = mapped_column(Text, default="")
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class Distribution(Base):
    __tablename__ = "distributions"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    kind: Mapped[str] = mapped_column(String(12))                     # food | water | hygiene | shelter_kit | other
    community_id: Mapped[int | None] = _fk("communities", default=None, index=True)
    shelter_id: Mapped[int | None] = _fk("shelters", default=None, index=True)
    day: Mapped[date] = mapped_column(Date)
    item_id: Mapped[int] = _fk("stock_items", "RESTRICT")
    location_id: Mapped[int] = _fk("storage_locations", "RESTRICT")
    per_person: Mapped[float] = mapped_column(Float, default=1)
    per_household_max: Mapped[float | None] = mapped_column(Float, default=None)
    status: Mapped[str] = mapped_column(String(8), default="planned")   # planned | open | closed | cancelled
    issued: Mapped[float] = mapped_column(Float, default=0)
    movement_id: Mapped[int | None] = _fk("stock_movements", default=None)
    created_by: Mapped[int | None] = _fk("users", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class DistributionLine(Base):
    __tablename__ = "distribution_lines"
    __table_args__ = (UniqueConstraint("distribution_id", "household_id", name="uq_distribution_household"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    distribution_id: Mapped[int] = _fk("distributions", "CASCADE", index=True)
    household_id: Mapped[int] = _fk("households", "CASCADE", index=True)
    quantity: Mapped[float] = mapped_column(Float)
    at: Mapped[datetime] = mapped_column(TS, default=now)
    by_id: Mapped[int | None] = _fk("users", default=None)


class AssistanceRecord(Base):
    __tablename__ = "assistance_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    community_id: Mapped[int | None] = _fk("communities", default=None, index=True)
    household_id: Mapped[int | None] = _fk("households", default=None, index=True)
    kind: Mapped[str] = mapped_column(String(12))                     # food | water | hygiene | shelter | medical | information | referral | other
    description: Mapped[str] = mapped_column(String(200))
    quantity: Mapped[float] = mapped_column(Float, default=0)
    unit: Mapped[str] = mapped_column(String(15), default="")
    day: Mapped[date] = mapped_column(Date)
    medical_request_id: Mapped[int | None] = _fk("medical_requests", default=None)
    by_id: Mapped[int | None] = _fk("users", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class Evacuation(Base):
    __tablename__ = "evacuations"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    community_id: Mapped[int | None] = _fk("communities", default=None, index=True)
    origin: Mapped[str] = mapped_column(String(30))                   # a site map point
    shelter_id: Mapped[int] = _fk("shelters", "RESTRICT")             # destination
    reason: Mapped[str] = mapped_column(String(300))
    priority: Mapped[str] = mapped_column(String(8), default="normal")   # normal | urgent
    status: Mapped[str] = mapped_column(String(12), default="requested")   # requested | approved | in_progress | completed | cancelled
    emergency_id: Mapped[int | None] = _fk("emergency_incidents", default=None)
    requested_by: Mapped[int | None] = _fk("users", default=None)
    approved_by: Mapped[int | None] = _fk("users", default=None)
    requested_at: Mapped[datetime] = mapped_column(TS, default=now)
    completed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    notes: Mapped[str] = mapped_column(Text, default="")
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class Evacuee(Base):
    __tablename__ = "evacuees"
    id: Mapped[int] = mapped_column(primary_key=True)
    evacuation_id: Mapped[int] = _fk("evacuations", "CASCADE", index=True)
    household_id: Mapped[int | None] = _fk("households", default=None)
    name: Mapped[str] = mapped_column(String(80))                     # fictional
    needs: Mapped[list] = mapped_column(JSON, default=list)           # mobility | medical | older_person | child | unaccompanied | pregnant
    status: Mapped[str] = mapped_column(String(10), default="registered")   # registered | boarded | arrived | missing | stayed
    trip_id: Mapped[int | None] = _fk("vehicle_trips", default=None)
    note: Mapped[str] = mapped_column(String(200), default="")
    updated_at: Mapped[datetime] = mapped_column(TS, default=now)


class LessonAttempt(Base):
    __tablename__ = "lesson_attempts"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = _fk("users", "CASCADE", index=True)
    lesson: Mapped[str] = mapped_column(String(20))
    percent: Mapped[float] = mapped_column(Float)
    result: Mapped[dict] = mapped_column(JSON, default=dict)
    at: Mapped[datetime] = mapped_column(TS, default=now)


class HumanitarianExercise(Base):
    __tablename__ = "humanitarian_exercises"
    id: Mapped[int] = mapped_column(primary_key=True)
    template: Mapped[str] = mapped_column(String(30))
    seed: Mapped[int] = mapped_column(Integer, default=1)
    user_id: Mapped[int] = _fk("users", "CASCADE", index=True)
    trainee_id: Mapped[int | None] = _fk("trainees", default=None, index=True)
    scenario_id: Mapped[int | None] = _fk("scenarios", default=None)
    state: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(10), default="active")   # active | finished
    result: Mapped[dict | None] = mapped_column(JSON, default=None)
    percent: Mapped[float | None] = mapped_column(Float, default=None)
    run_id: Mapped[int | None] = _fk("scenario_runs", default=None)
    started_at: Mapped[datetime] = mapped_column(TS, default=now)
    finished_at: Mapped[datetime | None] = mapped_column(TS, default=None)
