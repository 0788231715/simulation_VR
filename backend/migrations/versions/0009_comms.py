"""Communications and institutional coordination (expansion Phase 11): announcements and acknowledgements,
messages and per-recipient deliveries, simulated device status and the communication event history, notifications
and their cursors, tasks, incident reports. Seven new permissions. No existing table is changed.

Revision ID: 0009
Revises: 0008
"""
import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)

# Copies (migrations must not change when the code does); tests check base + every migration == the code.
NEW_PERMISSIONS = ["comms.send", "comms.announce", "comms.monitor", "comms.simulate", "tasks.manage", "incidents.read", "incidents.manage"]
GRANTS = {"admin": NEW_PERMISSIONS,
          "instructor": NEW_PERMISSIONS,
          "coordinator": NEW_PERMISSIONS,
          "auditor": ["comms.monitor", "incidents.read"],
          "logistics_officer": ["comms.send", "tasks.manage", "incidents.read"],
          "engineer": ["comms.send", "tasks.manage", "incidents.read"],
          "medical_officer": ["comms.send", "tasks.manage", "incidents.read"]}
TABLES = ("incident_reports", "tasks", "notification_cursors", "notifications", "comm_events", "comm_status", "message_deliveries", "messages",
          "announcement_acks", "announcements")


def _id():
    return sa.Column("id", sa.Integer, primary_key=True)


def _fk(name, table, ondelete="SET NULL", nullable=True, **kw):
    return sa.Column(name, sa.Integer, sa.ForeignKey(f"{table}.id", ondelete=ondelete), nullable=nullable, **kw)


def _s(name, n, nullable=False, **kw):
    return sa.Column(name, sa.String(n), nullable=nullable, **kw)


def _c(name, type_, nullable=False):
    return sa.Column(name, type_, nullable=nullable)


def _idx(table, *cols):
    for c in cols:
        op.create_index(f"ix_{table}_{c}", table, [c])


def upgrade():
    op.create_table("announcements", _id(), _s("kind", 12), _s("title", 120), _c("body", sa.Text), _s("audience", 12), _fk("department_id", "departments"),
                    _s("role", 20, True), _s("priority", 10), _c("require_ack", sa.Boolean), _s("ref_type", 30, True), _c("ref_id", sa.Integer, True),
                    _c("expires_at", TS, True), _c("withdrawn", sa.Boolean), _fk("created_by", "users"), _c("created_at", TS))
    _idx("announcements", "department_id", "created_at")
    op.create_table("announcement_acks", _id(), _fk("announcement_id", "announcements", "CASCADE", False), _fk("user_id", "users", "CASCADE", False),
                    _c("read_at", TS, True), _c("ack_at", TS, True), sa.UniqueConstraint("announcement_id", "user_id", name="uq_announcement_user"))
    _idx("announcement_acks", "announcement_id", "user_id")
    op.create_table("messages", _id(), _fk("thread_id", "messages"), _s("kind", 10), _fk("sender_id", "users"), _fk("recipient_user_id", "users"),
                    _fk("recipient_department_id", "departments"), _s("subject", 120), _c("body", sa.Text), _s("ref_type", 30, True), _c("ref_id", sa.Integer, True),
                    _s("request_status", 10, True), _c("sent_at", TS))
    _idx("messages", "thread_id", "sender_id", "sent_at")
    op.create_table("message_deliveries", _id(), _fk("message_id", "messages", "CASCADE", False), _fk("user_id", "users", "CASCADE", False), _s("status", 10),
                    _c("deliver_after", TS, True), _c("delivered_at", TS, True), _c("read_at", TS, True), _c("attempts", sa.Integer),
                    sa.UniqueConstraint("message_id", "user_id", name="uq_delivery"))
    _idx("message_deliveries", "message_id", "user_id")
    op.create_table("comm_status", _id(), _fk("user_id", "users", "CASCADE", False, unique=True), _s("state", 10), _c("delay_s", sa.Integer),
                    _s("reason", 200), _c("since", TS), _fk("set_by", "users"))
    op.create_table("comm_events", _id(), _c("at", TS), _s("kind", 12), _fk("user_id", "users"), _fk("message_id", "messages"),
                    _fk("announcement_id", "announcements"), _s("detail", 200))
    _idx("comm_events", "at", "user_id")
    op.create_table("notifications", _id(), _fk("user_id", "users", "CASCADE", False), _s("kind", 30), _s("title", 120), _s("body", 300),
                    _s("ref_type", 30, True), _s("ref_id", 40, True), _c("event_id", sa.Integer, True), _c("created_at", TS), _c("read_at", TS, True),
                    sa.UniqueConstraint("user_id", "event_id", name="uq_notification_event"))
    _idx("notifications", "user_id", "created_at")
    op.create_table("notification_cursors", _id(), _fk("user_id", "users", "CASCADE", False, unique=True), _c("last_event_id", sa.Integer))
    op.create_table("tasks", _id(), _s("code", 20, unique=True), _s("title", 120), _c("description", sa.Text), _fk("assignee_id", "users"),
                    _fk("department_id", "departments"), _s("priority", 8), _c("due_at", TS, True), _s("status", 12), _c("progress", sa.Integer),
                    _s("ref_type", 30, True), _c("ref_id", sa.Integer, True), _fk("created_by", "users"), _c("created_at", TS), _c("completed_at", TS, True),
                    _s("completion_note", 300), _fk("verified_by", "users"), _c("verified_at", TS, True), _c("history", sa.JSON))
    _idx("tasks", "assignee_id", "department_id")
    op.create_table("incident_reports", _id(), _s("code", 20, unique=True), _s("title", 120), _c("description", sa.Text), _s("category", 12),
                    _s("location", 120), _c("occurred_at", TS), _c("confidential", sa.Boolean), _s("severity", 8, True), _s("status", 10),
                    _fk("reported_by", "users"), _c("reported_at", TS), _fk("classified_by", "users"), _fk("assigned_to", "users"), _fk("task_id", "tasks"),
                    _c("resolution", sa.Text), _c("resolved_at", TS, True), _fk("approved_by", "users"), _c("closed_at", TS, True), _s("review_note", 300),
                    _fk("department_id", "departments"))
    _idx("incident_reports", "reported_by", "reported_at", "assigned_to", "department_id")

    bind = op.get_bind()
    perms = sa.table("role_permissions", sa.column("role_key", sa.String), sa.column("permission", sa.String), sa.column("scope", sa.String))
    builtin = {r for (r,) in bind.execute(sa.text("SELECT key FROM roles WHERE builtin = 1"))}
    op.bulk_insert(perms, [{"role_key": r, "permission": p, "scope": "all"} for r, ps in GRANTS.items() if r in builtin for p in ps])


def downgrade():
    op.execute("DELETE FROM role_permissions WHERE permission IN (%s)" % ",".join(f"'{p}'" for p in NEW_PERMISSIONS))
    for t in TABLES:
        op.drop_table(t)
