"""Engineering, medical support and emergency coordination (expansion Phase 9): infrastructure assets, inspections,
readings and work orders; medical facility status, incidents, requests and referrals; emergency incidents, situation
reports, committed resources, shelters and recovery tasks. New permissions, a new built-in role (emergency
coordinator) and updated descriptions for the engineer and medical officer. No existing table is changed.

Revision ID: 0007
Revises: 0006
"""
from datetime import datetime, timezone

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)

# Copies (migrations must not change when the code does); tests check base + every migration == the code.
NEW_PERMISSIONS = ["engineering.read", "engineering.manage", "emergency.read", "emergency.manage"]
GRANTS = {"admin": NEW_PERMISSIONS,
          "engineer": ["engineering.read", "engineering.manage", "emergency.read"],
          "medical_officer": ["emergency.read", "logistics.read"],
          "logistics_officer": ["engineering.read", "emergency.read"],
          "instructor": ["engineering.read", "emergency.read", "emergency.manage"],
          "auditor": ["engineering.read", "emergency.read"]}
ROLES = {"coordinator": ("Emergency coordinator", "Coordinates fictional emergency exercises: incidents, situation reports, resources, shelters and recovery.",
                         ["catalogue.read", "departments.read", "emergency.read", "emergency.manage", "engineering.read", "logistics.read", "personnel.read"])}
DESCRIPTIONS = {"engineer": "Infrastructure, inspections, work orders and maintenance.",
                "medical_officer": "Medical readiness, facilities, incidents, requests, referrals and emergency medical cover."}
OLD_DESCRIPTIONS = {"engineer": "Infrastructure and maintenance. Engineering workflows arrive in a later phase.",
                    "medical_officer": "Medical readiness of personnel. Further medical workflows arrive in a later phase."}
TABLES = ("recovery_tasks", "shelters", "incident_resources", "situation_reports", "referrals", "medical_requests", "medical_incidents",
          "medical_facility_status", "work_orders", "infrastructure_readings", "infrastructure_inspections", "infrastructure_assets", "emergency_incidents")


def _id():
    return sa.Column("id", sa.Integer, primary_key=True)


def _fk(name, table, ondelete="SET NULL", nullable=True, **kw):
    return sa.Column(name, sa.Integer, sa.ForeignKey(f"{table}.id", ondelete=ondelete), nullable=nullable, **kw)


def _dept():
    return _fk("department_id", "departments")


def _s(name, n, nullable=False):
    return sa.Column(name, sa.String(n), nullable=nullable)


def _idx(table, *cols):
    for c in cols:
        op.create_index(f"ix_{table}_{c}", table, [c])


def upgrade():
    op.create_table("emergency_incidents", _id(), sa.Column("code", sa.String(20), nullable=False, unique=True), _s("title", 120), _s("kind", 25),
                    _s("site", 30, True), _s("location", 120), sa.Column("started_at", TS, nullable=False), sa.Column("level", sa.Integer, nullable=False),
                    _s("status", 12), sa.Column("exercise", sa.Boolean, nullable=False), sa.Column("description", sa.Text, nullable=False),
                    sa.Column("lessons", sa.Text, nullable=False), _fk("lead_id", "users"), sa.Column("closed_at", TS), _dept())
    _idx("emergency_incidents", "department_id")
    op.create_table("infrastructure_assets", _id(), sa.Column("code", sa.String(20), nullable=False, unique=True), _s("name", 120), _s("kind", 15),
                    _s("location", 120), _s("site", 30, True), _s("condition", 10), sa.Column("score", sa.Float), _s("status", 12),
                    sa.Column("last_inspected", sa.Date), _fk("facility_id", "facilities"), _dept(), sa.Column("notes", sa.Text, nullable=False))
    _idx("infrastructure_assets", "department_id")
    op.create_table("infrastructure_inspections", _id(), _fk("asset_id", "infrastructure_assets", "CASCADE", False), sa.Column("day", sa.Date, nullable=False),
                    sa.Column("ratings", sa.JSON, nullable=False), sa.Column("breakdown", sa.JSON, nullable=False), sa.Column("score", sa.Float, nullable=False),
                    _s("condition", 10), _s("recommendation", 300), sa.Column("findings", sa.Text, nullable=False), _fk("inspector_id", "users"), _dept())
    _idx("infrastructure_inspections", "asset_id", "department_id")
    op.create_table("infrastructure_readings", _id(), _fk("asset_id", "infrastructure_assets", "CASCADE", False), _s("metric", 20),
                    sa.Column("value", sa.Float, nullable=False), _s("state", 8), sa.Column("at", TS, nullable=False), _fk("recorded_by", "users"), _dept())
    _idx("infrastructure_readings", "asset_id", "at", "department_id")
    op.create_table("work_orders", _id(), _fk("asset_id", "infrastructure_assets", "CASCADE", False), _s("title", 120), sa.Column("description", sa.Text, nullable=False),
                    _s("priority", 8), _s("status", 12), _fk("assigned_to", "users"), _s("team", 80), sa.Column("estimated_hours", sa.Float, nullable=False),
                    sa.Column("hours", sa.Float, nullable=False), sa.Column("cost", sa.Float, nullable=False), sa.Column("materials", sa.JSON, nullable=False),
                    _s("restores", 12, True), _fk("requested_by", "users"), sa.Column("created_at", TS, nullable=False), sa.Column("closed_at", TS),
                    _s("resolution", 300), _dept())
    _idx("work_orders", "asset_id", "department_id")
    op.create_table("medical_facility_status", _id(), _fk("facility_id", "facilities", "CASCADE", False, unique=True),
                    sa.Column("beds_total", sa.Integer, nullable=False), sa.Column("beds_available", sa.Integer, nullable=False), _s("status", 10),
                    _s("services", 200), sa.Column("updated_at", TS, nullable=False), _dept())
    _idx("medical_facility_status", "department_id")
    op.create_table("medical_incidents", _id(), sa.Column("at", TS, nullable=False), _fk("personnel_id", "personnel"), _s("location", 120), _s("kind", 10),
                    _s("severity", 10), _s("brief", 200), sa.Column("details", sa.Text, nullable=False), sa.Column("treatment", sa.Text, nullable=False),
                    _s("outcome", 12), _fk("emergency_id", "emergency_incidents"), _fk("reported_by", "users"), _dept())
    _idx("medical_incidents", "at", "personnel_id", "emergency_id", "department_id")
    op.create_table("medical_requests", _id(), _s("kind", 12), _s("details", 300), sa.Column("needed_at", TS), _s("status", 10), _s("response", 300),
                    _fk("requested_by", "users"), _fk("handled_by", "users"), sa.Column("created_at", TS, nullable=False), _dept())
    _idx("medical_requests", "department_id")
    op.create_table("referrals", _id(), _fk("incident_id", "medical_incidents"), _fk("personnel_id", "personnel"), _s("to_facility", 120), _s("reason", 300),
                    _s("urgency", 10), _s("status", 12), _fk("trip_id", "vehicle_trips"), _fk("created_by", "users"), sa.Column("created_at", TS, nullable=False), _dept())
    _idx("referrals", "incident_id", "department_id")
    op.create_table("situation_reports", _id(), _fk("incident_id", "emergency_incidents", "CASCADE", False), sa.Column("at", TS, nullable=False),
                    sa.Column("affected", sa.Integer, nullable=False), sa.Column("displaced", sa.Integer, nullable=False), sa.Column("injured", sa.Integer, nullable=False),
                    sa.Column("damaged_assets", sa.JSON, nullable=False), _s("access", 10), sa.Column("needs", sa.JSON, nullable=False),
                    sa.Column("level", sa.Integer, nullable=False), sa.Column("assessment", sa.JSON, nullable=False), sa.Column("summary", sa.Text, nullable=False),
                    _fk("by_id", "users"))
    _idx("situation_reports", "incident_id")
    op.create_table("incident_resources", _id(), _fk("incident_id", "emergency_incidents", "CASCADE", False), _s("kind", 10), sa.Column("ref_id", sa.Integer),
                    _fk("trip_id", "vehicle_trips"), _fk("movement_id", "stock_movements"), sa.Column("quantity", sa.Float, nullable=False), _s("description", 200),
                    _s("status", 10), sa.Column("at", TS, nullable=False), _fk("by_id", "users"))
    _idx("incident_resources", "incident_id")
    op.create_table("shelters", _id(), _s("name", 80), _fk("incident_id", "emergency_incidents"), _fk("facility_id", "facilities"), _s("site", 30, True),
                    sa.Column("capacity", sa.Integer, nullable=False), sa.Column("occupancy", sa.Integer, nullable=False), _s("status", 8),
                    sa.Column("water_ok", sa.Boolean, nullable=False), sa.Column("sanitation_ok", sa.Boolean, nullable=False), _dept())
    _idx("shelters", "incident_id", "department_id")
    op.create_table("recovery_tasks", _id(), _fk("incident_id", "emergency_incidents", "CASCADE", False), _s("title", 120), _s("kind", 15),
                    _fk("asset_id", "infrastructure_assets"), _fk("work_order_id", "work_orders"), sa.Column("progress", sa.Integer, nullable=False),
                    _s("status", 12), sa.Column("due", sa.Date), _dept())
    _idx("recovery_tasks", "incident_id", "department_id")

    bind = op.get_bind()
    roles_t = sa.table("roles", sa.column("key", sa.String), sa.column("name", sa.String), sa.column("description", sa.Text),
                       sa.column("builtin", sa.Boolean), sa.column("created_at", TS))
    perms = sa.table("role_permissions", sa.column("role_key", sa.String), sa.column("permission", sa.String), sa.column("scope", sa.String))
    existing = {r for (r,) in bind.execute(sa.text("SELECT key FROM roles"))}
    new_roles = {k: v for k, v in ROLES.items() if k not in existing}       # a custom role of that key is left alone
    op.bulk_insert(roles_t, [{"key": k, "name": n, "description": d, "builtin": True, "created_at": datetime.now(timezone.utc)} for k, (n, d, _) in new_roles.items()])
    op.bulk_insert(perms, [{"role_key": k, "permission": p, "scope": "all"} for k, (_, _, ps) in new_roles.items() for p in ps])
    builtin = {r for (r,) in bind.execute(sa.text("SELECT key FROM roles WHERE builtin = 1"))}
    op.bulk_insert(perms, [{"role_key": r, "permission": p, "scope": "all"} for r, ps in GRANTS.items() if r in builtin for p in ps])
    for k, d in DESCRIPTIONS.items():
        op.execute(sa.text("UPDATE roles SET description = :d WHERE key = :k AND builtin = 1").bindparams(d=d, k=k))


def downgrade():
    for k, d in OLD_DESCRIPTIONS.items():
        op.execute(sa.text("UPDATE roles SET description = :d WHERE key = :k AND builtin = 1").bindparams(d=d, k=k))
    op.execute("DELETE FROM role_permissions WHERE permission IN (%s)" % ",".join(f"'{p}'" for p in NEW_PERMISSIONS))
    op.execute("DELETE FROM role_permissions WHERE role_key = 'medical_officer' AND permission = 'logistics.read'")
    for k in ROLES:
        op.execute(sa.text("DELETE FROM role_permissions WHERE role_key = :k").bindparams(k=k))
        op.execute(sa.text("DELETE FROM roles WHERE key = :k AND builtin = 1").bindparams(k=k))
    for t in TABLES:
        op.drop_table(t)
