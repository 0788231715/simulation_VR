"""Foundation tables (expansion Phase 1): departments, roles and permissions, audit log, domain events, catalogue.

The audit log and the event log are append-only: database triggers (migration 0003) refuse UPDATE and DELETE.
They hold user ids as plain numbers (no foreign key) so that nothing done to other tables can ever change them.
"""
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base

now = lambda: datetime.now(timezone.utc)  # noqa: E731


class Department(Base):
    """A configurable unit (fictional demo names only). Departments form a tree through parent_id."""
    __tablename__ = "departments"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    description: Mapped[str] = mapped_column(Text, default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Role(Base):
    __tablename__ = "roles"
    key: Mapped[str] = mapped_column(String(20), primary_key=True)    # stored in users.role
    name: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(Text, default="")
    builtin: Mapped[bool] = mapped_column(Boolean, default=False)    # built-in roles cannot be edited or deleted
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class RolePermission(Base):
    __tablename__ = "role_permissions"
    __table_args__ = (UniqueConstraint("role_key", "permission", name="uq_role_permission"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    role_key: Mapped[str] = mapped_column(ForeignKey("roles.key", ondelete="CASCADE"), index=True)
    permission: Mapped[str] = mapped_column(String(60))
    scope: Mapped[str] = mapped_column(String(12), default="all")   # all | department (own department and below)


class AuditEntry(Base):
    """Who changed what, when, with the values before and after. Append-only."""
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
    actor_id: Mapped[int | None] = mapped_column(Integer, default=None, index=True)   # None: the trainer or an anonymous caller
    actor_name: Mapped[str] = mapped_column(String(40), default="")                   # username at the time
    action: Mapped[str] = mapped_column(String(60), index=True)                       # e.g. trainee.update, auth.login_failed
    entity: Mapped[str] = mapped_column(String(40), default="")
    entity_id: Mapped[str] = mapped_column(String(40), default="")
    department_id: Mapped[int | None] = mapped_column(Integer, default=None)
    summary: Mapped[str] = mapped_column(String(200), default="")
    before: Mapped[dict | None] = mapped_column(JSON, default=None)
    after: Mapped[dict | None] = mapped_column(JSON, default=None)
    ip: Mapped[str] = mapped_column(String(45), default="")


class DomainEvent(Base):
    """Something that happened in the platform, for other modules to react to and for live views. Append-only."""
    __tablename__ = "events"
    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
    type: Mapped[str] = mapped_column(String(60), index=True)       # e.g. trainee.created, session.recorded
    source: Mapped[str] = mapped_column(String(40), default="api")  # api | trainer | cli | simulation
    entity: Mapped[str] = mapped_column(String(40), default="")
    entity_id: Mapped[str] = mapped_column(String(40), default="")
    actor_id: Mapped[int | None] = mapped_column(Integer, default=None)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)


class CatalogueEntry(Base):
    """One operation or training category from the master specification, with an honest build status."""
    __tablename__ = "catalogue_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)          # OP-A1 ... OP-H10, TR-A ... TR-N
    kind: Mapped[str] = mapped_column(String(12))                       # operation | training
    category: Mapped[str] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    environment: Mapped[str | None] = mapped_column(String(30), default=None)
    status: Mapped[str] = mapped_column(String(12), default="not_built")   # available | partial | not_built
    features: Mapped[list] = mapped_column(JSON, default=list)          # existing trainer features that cover it
    notes: Mapped[str] = mapped_column(Text, default="")                # evidence for the status
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)
