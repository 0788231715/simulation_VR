"""Engineering, medical support and emergency coordination (expansion Phase 9). Everything is fictional and for
education and exercises: incidents, people and places are simulated.

Engineering
  infrastructure_assets        roads, bridges, buildings, water, electricity and drainage systems with condition
  infrastructure_inspections   kind-specific checklists scored by app.services.support (explained)
  infrastructure_readings      water and electricity system readings checked against limits
  work_orders                  maintenance requests and repair tracking for infrastructure; materials taken from
                               Phase 8 stock as issues when the work is completed
Medical
  medical_facility_status      beds and status of medical facilities (Phase 2 facilities of kind medical)
  medical_incidents            protected injury and illness records (details only for medical staff)
  medical_requests             consultations, supplies, cover for events, transport
  referrals                    to another facility, with emergency transport booked as a Phase 8 trip
Emergency coordination
  emergency_incidents          flood, landslide, earthquake, fire, severe weather, infrastructure damage, community
  situation_reports            assessments over time (severity computed and explained)
  incident_resources           vehicles, equipment, stock, teams and shelters committed to an incident
  shelters                     capacity and occupancy
  recovery_tasks               restoring access, water, power, buildings; progress
"""
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base
from app.models import foundation, logistics, personnel, training  # noqa: F401

now = lambda: datetime.now(timezone.utc)  # noqa: E731
TS = DateTime(timezone=True)


def _fk(table, ondelete="SET NULL", **kw):
    return mapped_column(ForeignKey(f"{table}.id", ondelete=ondelete), **kw)


# ---- engineering ---------------------------------------------------------------------------------------------------
class InfrastructureAsset(Base):
    __tablename__ = "infrastructure_assets"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(15))           # road | bridge | building | water_system | power_system | drainage
    location: Mapped[str] = mapped_column(String(120), default="")
    site: Mapped[str | None] = mapped_column(String(30), default=None)   # a point of the Phase 8 site map
    condition: Mapped[str] = mapped_column(String(10), default="unknown")   # good | fair | poor | critical | unknown
    score: Mapped[float | None] = mapped_column(Float, default=None)
    status: Mapped[str] = mapped_column(String(12), default="operational")  # operational | restricted | closed
    last_inspected: Mapped[date | None] = mapped_column(Date, default=None)
    facility_id: Mapped[int | None] = _fk("facilities", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")


class InfrastructureInspection(Base):
    __tablename__ = "infrastructure_inspections"
    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = _fk("infrastructure_assets", "CASCADE", index=True)
    day: Mapped[date] = mapped_column(Date)
    ratings: Mapped[dict] = mapped_column(JSON, default=dict)   # {check key: 0..3}
    breakdown: Mapped[list] = mapped_column(JSON, default=list)
    score: Mapped[float] = mapped_column(Float, default=0)
    condition: Mapped[str] = mapped_column(String(10), default="")
    recommendation: Mapped[str] = mapped_column(String(300), default="")
    findings: Mapped[str] = mapped_column(Text, default="")
    inspector_id: Mapped[int | None] = _fk("users", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class InfrastructureReading(Base):
    __tablename__ = "infrastructure_readings"
    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = _fk("infrastructure_assets", "CASCADE", index=True)
    metric: Mapped[str] = mapped_column(String(20))         # tank_level_pct | flow_lpm | chlorine_mgl | voltage | load_pct | fuel_pct | blocked_pct
    value: Mapped[float] = mapped_column(Float)
    state: Mapped[str] = mapped_column(String(8), default="ok")   # ok | warning | alarm
    at: Mapped[datetime] = mapped_column(TS, default=now, index=True)
    recorded_by: Mapped[int | None] = _fk("users", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class WorkOrder(Base):
    __tablename__ = "work_orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = _fk("infrastructure_assets", "CASCADE", index=True)
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(8), default="normal")    # low | normal | high | urgent
    status: Mapped[str] = mapped_column(String(12), default="open")       # open | in_progress | done | cancelled
    assigned_to: Mapped[int | None] = _fk("users", default=None)
    team: Mapped[str] = mapped_column(String(80), default="")
    estimated_hours: Mapped[float] = mapped_column(Float, default=0)
    hours: Mapped[float] = mapped_column(Float, default=0)
    cost: Mapped[float] = mapped_column(Float, default=0)
    materials: Mapped[list] = mapped_column(JSON, default=list)   # [{item_id, quantity, location_id, movement_id}] once completed
    restores: Mapped[str | None] = mapped_column(String(12), default=None)   # status the asset returns to: operational | restricted
    requested_by: Mapped[int | None] = _fk("users", default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)
    closed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    resolution: Mapped[str] = mapped_column(String(300), default="")
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


# ---- medical ------------------------------------------------------------------------------------------------------------
class MedicalFacilityStatus(Base):
    __tablename__ = "medical_facility_status"
    id: Mapped[int] = mapped_column(primary_key=True)
    facility_id: Mapped[int] = _fk("facilities", "CASCADE", unique=True)
    beds_total: Mapped[int] = mapped_column(Integer, default=0)
    beds_available: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(10), default="open")     # open | limited | closed
    services: Mapped[str] = mapped_column(String(200), default="")      # first aid, consultation, observation ...
    updated_at: Mapped[datetime] = mapped_column(TS, default=now)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class MedicalIncident(Base):
    __tablename__ = "medical_incidents"
    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(TS, default=now, index=True)
    personnel_id: Mapped[int | None] = _fk("personnel", default=None, index=True)
    location: Mapped[str] = mapped_column(String(120), default="")
    kind: Mapped[str] = mapped_column(String(10))           # injury | illness | heat | other
    severity: Mapped[str] = mapped_column(String(10), default="minor")   # minor | moderate | serious
    brief: Mapped[str] = mapped_column(String(200), default="")          # what the reporter saw (no diagnosis)
    details: Mapped[str] = mapped_column(Text, default="")               # protected: medical staff only
    treatment: Mapped[str] = mapped_column(Text, default="")             # protected
    outcome: Mapped[str] = mapped_column(String(12), default="open")     # open | returned | rest | referred | evacuated
    emergency_id: Mapped[int | None] = _fk("emergency_incidents", default=None, index=True)
    reported_by: Mapped[int | None] = _fk("users", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class MedicalRequest(Base):
    __tablename__ = "medical_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(12))           # consultation | supplies | event_cover | transport
    details: Mapped[str] = mapped_column(String(300))
    needed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    status: Mapped[str] = mapped_column(String(10), default="open")      # open | accepted | done | declined
    response: Mapped[str] = mapped_column(String(300), default="")
    requested_by: Mapped[int | None] = _fk("users", default=None)
    handled_by: Mapped[int | None] = _fk("users", default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class Referral(Base):
    __tablename__ = "referrals"
    id: Mapped[int] = mapped_column(primary_key=True)
    incident_id: Mapped[int | None] = _fk("medical_incidents", default=None, index=True)
    personnel_id: Mapped[int | None] = _fk("personnel", default=None)
    to_facility: Mapped[str] = mapped_column(String(120))   # a fictional receiving facility
    reason: Mapped[str] = mapped_column(String(300), default="")         # protected
    urgency: Mapped[str] = mapped_column(String(10), default="routine")  # routine | urgent | emergency
    status: Mapped[str] = mapped_column(String(12), default="requested") # requested | accepted | in_transit | completed | cancelled
    trip_id: Mapped[int | None] = _fk("vehicle_trips", default=None)
    created_by: Mapped[int | None] = _fk("users", default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


# ---- emergency coordination ---------------------------------------------------------------------------------------------
class EmergencyIncident(Base):
    __tablename__ = "emergency_incidents"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    title: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(25))           # flood | landslide | earthquake | fire | severe_weather | infrastructure_damage | community
    site: Mapped[str | None] = mapped_column(String(30), default=None)
    location: Mapped[str] = mapped_column(String(120), default="")
    started_at: Mapped[datetime] = mapped_column(TS, default=now)
    level: Mapped[int] = mapped_column(Integer, default=1)  # 1..4, from the latest situation report
    status: Mapped[str] = mapped_column(String(12), default="reported")  # reported | assessing | responding | recovering | closed
    exercise: Mapped[bool] = mapped_column(Boolean, default=True)        # a training exercise (all incidents are fictional)
    description: Mapped[str] = mapped_column(Text, default="")
    lessons: Mapped[str] = mapped_column(Text, default="")
    lead_id: Mapped[int | None] = _fk("users", default=None)
    closed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class SituationReport(Base):
    __tablename__ = "situation_reports"
    id: Mapped[int] = mapped_column(primary_key=True)
    incident_id: Mapped[int] = _fk("emergency_incidents", "CASCADE", index=True)
    at: Mapped[datetime] = mapped_column(TS, default=now)
    affected: Mapped[int] = mapped_column(Integer, default=0)
    displaced: Mapped[int] = mapped_column(Integer, default=0)
    injured: Mapped[int] = mapped_column(Integer, default=0)
    damaged_assets: Mapped[list] = mapped_column(JSON, default=list)   # infrastructure asset ids
    access: Mapped[str] = mapped_column(String(10), default="open")   # open | limited | cut
    needs: Mapped[dict] = mapped_column(JSON, default=dict)            # {water_litres, shelter_places, medical_teams, vehicles}
    level: Mapped[int] = mapped_column(Integer, default=1)
    assessment: Mapped[list] = mapped_column(JSON, default=list)       # the explanation of the level
    summary: Mapped[str] = mapped_column(Text, default="")
    by_id: Mapped[int | None] = _fk("users", default=None)


class IncidentResource(Base):
    __tablename__ = "incident_resources"
    id: Mapped[int] = mapped_column(primary_key=True)
    incident_id: Mapped[int] = _fk("emergency_incidents", "CASCADE", index=True)
    kind: Mapped[str] = mapped_column(String(10))           # vehicle | equipment | stock | team | shelter
    ref_id: Mapped[int | None] = mapped_column(Integer, default=None)   # vehicle, equipment item, stock item or shelter id
    trip_id: Mapped[int | None] = _fk("vehicle_trips", default=None)
    movement_id: Mapped[int | None] = _fk("stock_movements", default=None)
    quantity: Mapped[float] = mapped_column(Float, default=1)
    description: Mapped[str] = mapped_column(String(200), default="")
    status: Mapped[str] = mapped_column(String(10), default="assigned")   # assigned | released
    at: Mapped[datetime] = mapped_column(TS, default=now)
    by_id: Mapped[int | None] = _fk("users", default=None)


class Shelter(Base):
    __tablename__ = "shelters"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    incident_id: Mapped[int | None] = _fk("emergency_incidents", default=None, index=True)
    facility_id: Mapped[int | None] = _fk("facilities", default=None)
    site: Mapped[str | None] = mapped_column(String(30), default=None)
    capacity: Mapped[int] = mapped_column(Integer, default=0)
    occupancy: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(8), default="open")    # open | full | closed
    water_ok: Mapped[bool] = mapped_column(Boolean, default=True)
    sanitation_ok: Mapped[bool] = mapped_column(Boolean, default=True)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class RecoveryTask(Base):
    __tablename__ = "recovery_tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    incident_id: Mapped[int] = _fk("emergency_incidents", "CASCADE", index=True)
    title: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(15))           # access | infrastructure | water | power | shelter | clean_up | other
    asset_id: Mapped[int | None] = _fk("infrastructure_assets", default=None)
    work_order_id: Mapped[int | None] = _fk("work_orders", default=None)
    progress: Mapped[int] = mapped_column(Integer, default=0)   # percent
    status: Mapped[str] = mapped_column(String(12), default="open")   # open | in_progress | done
    due: Mapped[date | None] = mapped_column(Date, default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)
