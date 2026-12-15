"""Communications and institutional coordination (expansion Phase 11).

  announcements, announcement_acks   announcements and emergency alerts to everyone, a department or a role; alerts
                                     can require acknowledgement
  messages, message_deliveries       direct, department and general-request messages; one delivery per recipient
                                     (queued, delivered, read) so delivery and read status are known
  comm_status, comm_events           simulated device state per account (online, degraded, offline), delayed delivery,
                                     recovery and the communication event history
  notifications, notification_cursors  notifications derived from domain events by fixed rules (who must act)
  tasks                              assignment, deadlines, priorities, progress, verification by someone else
  incident_reports                   institutional incident reporting: submission, classification, assignment,
                                     resolution, approval, closure; history in the audit log
"""
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base
from app.models import foundation  # noqa: F401

now = lambda: datetime.now(timezone.utc)  # noqa: E731
TS = DateTime(timezone=True)


def _fk(table, ondelete="SET NULL", **kw):
    return mapped_column(ForeignKey(f"{table}.id", ondelete=ondelete), **kw)


class Announcement(Base):
    __tablename__ = "announcements"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(12), default="announcement")   # announcement | alert
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text, default="")
    audience: Mapped[str] = mapped_column(String(12), default="all")       # all | department | role
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)
    role: Mapped[str | None] = mapped_column(String(20), default=None)
    priority: Mapped[str] = mapped_column(String(10), default="normal")    # normal | important | emergency
    require_ack: Mapped[bool] = mapped_column(Boolean, default=False)
    ref_type: Mapped[str | None] = mapped_column(String(30), default=None)
    ref_id: Mapped[int | None] = mapped_column(Integer, default=None)
    expires_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    withdrawn: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[int | None] = _fk("users", default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now, index=True)


class AnnouncementAck(Base):
    __tablename__ = "announcement_acks"
    __table_args__ = (UniqueConstraint("announcement_id", "user_id", name="uq_announcement_user"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    announcement_id: Mapped[int] = _fk("announcements", "CASCADE", index=True)
    user_id: Mapped[int] = _fk("users", "CASCADE", index=True)
    read_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    ack_at: Mapped[datetime | None] = mapped_column(TS, default=None)


class Message(Base):
    __tablename__ = "messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    thread_id: Mapped[int | None] = _fk("messages", default=None, index=True)   # the first message of the conversation
    kind: Mapped[str] = mapped_column(String(10), default="direct")            # direct | department | request
    sender_id: Mapped[int | None] = _fk("users", default=None, index=True)
    recipient_user_id: Mapped[int | None] = _fk("users", default=None)
    recipient_department_id: Mapped[int | None] = _fk("departments", default=None)
    subject: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text)
    ref_type: Mapped[str | None] = mapped_column(String(30), default=None)
    ref_id: Mapped[int | None] = mapped_column(Integer, default=None)
    request_status: Mapped[str | None] = mapped_column(String(10), default=None)   # requests: open | answered | closed
    sent_at: Mapped[datetime] = mapped_column(TS, default=now, index=True)


class MessageDelivery(Base):
    __tablename__ = "message_deliveries"
    __table_args__ = (UniqueConstraint("message_id", "user_id", name="uq_delivery"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    message_id: Mapped[int] = _fk("messages", "CASCADE", index=True)
    user_id: Mapped[int] = _fk("users", "CASCADE", index=True)
    status: Mapped[str] = mapped_column(String(10), default="queued")   # queued | delivered | read
    deliver_after: Mapped[datetime | None] = mapped_column(TS, default=None)   # degraded link: not before; offline: None
    delivered_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    read_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    attempts: Mapped[int] = mapped_column(Integer, default=0)


class CommStatus(Base):
    __tablename__ = "comm_status"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = _fk("users", "CASCADE", unique=True)
    state: Mapped[str] = mapped_column(String(10), default="online")    # online | degraded | offline
    delay_s: Mapped[int] = mapped_column(Integer, default=0)
    reason: Mapped[str] = mapped_column(String(200), default="")
    since: Mapped[datetime] = mapped_column(TS, default=now)
    set_by: Mapped[int | None] = _fk("users", default=None)


class CommEvent(Base):
    __tablename__ = "comm_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(TS, default=now, index=True)
    kind: Mapped[str] = mapped_column(String(12))     # sent | queued | delivered | read | offline | degraded | online | recovered | alert | ack
    user_id: Mapped[int | None] = _fk("users", default=None, index=True)
    message_id: Mapped[int | None] = _fk("messages", default=None)
    announcement_id: Mapped[int | None] = _fk("announcements", default=None)
    detail: Mapped[str] = mapped_column(String(200), default="")


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("user_id", "event_id", name="uq_notification_event"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = _fk("users", "CASCADE", index=True)
    kind: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(String(300), default="")
    ref_type: Mapped[str | None] = mapped_column(String(30), default=None)
    ref_id: Mapped[str | None] = mapped_column(String(40), default=None)
    event_id: Mapped[int | None] = mapped_column(Integer, default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now, index=True)
    read_at: Mapped[datetime | None] = mapped_column(TS, default=None)


class NotificationCursor(Base):
    __tablename__ = "notification_cursors"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = _fk("users", "CASCADE", unique=True)
    last_event_id: Mapped[int] = mapped_column(Integer, default=0)


class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    assignee_id: Mapped[int | None] = _fk("users", default=None, index=True)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)
    priority: Mapped[str] = mapped_column(String(8), default="normal")     # low | normal | high | urgent
    due_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    status: Mapped[str] = mapped_column(String(12), default="open")        # open | in_progress | done | verified | cancelled
    progress: Mapped[int] = mapped_column(Integer, default=0)
    ref_type: Mapped[str | None] = mapped_column(String(30), default=None)
    ref_id: Mapped[int | None] = mapped_column(Integer, default=None)
    created_by: Mapped[int | None] = _fk("users", default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)
    completed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    completion_note: Mapped[str] = mapped_column(String(300), default="")
    verified_by: Mapped[int | None] = _fk("users", default=None)
    verified_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    history: Mapped[list] = mapped_column(JSON, default=list)              # [{at, by, status, progress, note}]


class IncidentReport(Base):
    __tablename__ = "incident_reports"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(12))        # safety | equipment | facility | environment | conduct | welfare | other
    location: Mapped[str] = mapped_column(String(120), default="")
    occurred_at: Mapped[datetime] = mapped_column(TS, default=now)
    confidential: Mapped[bool] = mapped_column(Boolean, default=False)   # conduct and welfare reports always
    severity: Mapped[str | None] = mapped_column(String(8), default=None)   # low | medium | high (set when classified)
    status: Mapped[str] = mapped_column(String(10), default="submitted")    # submitted | classified | assigned | resolved | approved | closed | rejected
    reported_by: Mapped[int | None] = _fk("users", default=None, index=True)
    reported_at: Mapped[datetime] = mapped_column(TS, default=now, index=True)
    classified_by: Mapped[int | None] = _fk("users", default=None)
    assigned_to: Mapped[int | None] = _fk("users", default=None, index=True)
    task_id: Mapped[int | None] = _fk("tasks", default=None)
    resolution: Mapped[str] = mapped_column(Text, default="")
    resolved_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    approved_by: Mapped[int | None] = _fk("users", default=None)
    closed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    review_note: Mapped[str] = mapped_column(String(300), default="")
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)
