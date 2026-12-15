"""Instructor platform tables (Phase 6): accounts, trainees, exercises, equipment records."""
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base
from app.models import foundation  # noqa: F401  (departments table, referenced below)

now = lambda: datetime.now(timezone.utc)  # noqa: E731


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(80), default="")
    role: Mapped[str] = mapped_column(String(20))  # a roles.key: admin, instructor, trainee, ... (see app.services.permissions)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    password_hash: Mapped[str] = mapped_column(String(200))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AuthToken(Base):
    """Login session. Only a SHA-256 hash of the token is stored."""
    __tablename__ = "auth_tokens"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Trainee(Base):
    __tablename__ = "trainees"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(40), unique=True, index=True)  # the name typed in the trainer
    group: Mapped[str] = mapped_column(String(60), default="")             # class / platoon / course group
    notes: Mapped[str] = mapped_column(Text, default="")
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), unique=True, default=None)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Exercise(Base):
    """A planned training session: where, when and what the trainees do."""
    __tablename__ = "exercises"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(100))
    environment: Mapped[str] = mapped_column(String(30), default="village")
    time_of_day: Mapped[str] = mapped_column(String(20), default="morning")
    weather: Mapped[str] = mapped_column(String(20), default="clear")
    activities: Mapped[list] = mapped_column(JSON, default=list)  # trainer modes: stand, move, dis, asm, test, fibua
    scheduled_for: Mapped[date | None] = mapped_column(Date, default=None)
    status: Mapped[str] = mapped_column(String(10), default="planned")  # planned | open | closed
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    # The scenario this exercise was launched from (Phase 2). No database foreign key (added without rebuilding the
    # table); the API checks the scenario exists.
    scenario_id: Mapped[int | None] = mapped_column(Integer, default=None, index=True)


class Assignment(Base):
    __tablename__ = "assignments"
    __table_args__ = (UniqueConstraint("exercise_id", "trainee_id", name="uq_assignment"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    exercise_id: Mapped[int] = mapped_column(ForeignKey("exercises.id", ondelete="CASCADE"), index=True)
    trainee_id: Mapped[int] = mapped_column(ForeignKey("trainees.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class EquipmentItem(Base):
    """Inventory of training equipment (inert models, training aids)."""
    __tablename__ = "equipment_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(40))                       # e.g. ak47 (inert training model)
    label: Mapped[str] = mapped_column(String(60), unique=True)         # inventory number
    status: Mapped[str] = mapped_column(String(20), default="serviceable")  # serviceable | unserviceable | in_repair | retired
    location: Mapped[str] = mapped_column(String(60), default="")
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    # Phase 8 (migration 0006, plain ADD COLUMN; the API checks the storage location exists)
    category: Mapped[str] = mapped_column(String(20), default="training_aid", server_default="training_aid")
    condition: Mapped[str] = mapped_column(String(10), default="good", server_default="good")   # good | fair | poor
    storage_id: Mapped[int | None] = mapped_column(Integer, default=None)


class Inspection(Base):
    __tablename__ = "inspections"
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("equipment_items.id", ondelete="CASCADE"), index=True)
    inspector_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    result: Mapped[str] = mapped_column(String(10))   # pass | fail
    checklist: Mapped[list] = mapped_column(JSON, default=list)   # [{"item": str, "ok": bool}]
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class MaintenanceRecord(Base):
    __tablename__ = "maintenance_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("equipment_items.id", ondelete="CASCADE"), index=True)
    by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    action: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
