"""Peace support and humanitarian assistance (expansion Phase 10): communities, needs assessments, engagement,
service coordination, households, distributions and lines, assistance records, evacuations and evacuees, lesson
attempts and humanitarian exercises. Two new permissions; the coordinator role description is updated. No existing
table is changed.

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)

# Copies (migrations must not change when the code does); tests check base + every migration == the code.
NEW_PERMISSIONS = ["humanitarian.read", "humanitarian.manage"]
GRANTS = {"admin": NEW_PERMISSIONS,
          "coordinator": NEW_PERMISSIONS,
          "instructor": NEW_PERMISSIONS,
          "auditor": ["humanitarian.read"],
          "logistics_officer": ["humanitarian.read"],
          "medical_officer": ["humanitarian.read"]}
DESCRIPTIONS = {"coordinator": "Coordinates fictional emergency and humanitarian exercises: incidents, resources, shelters, "
                               "recovery, communities, distributions and evacuations."}
OLD_DESCRIPTIONS = {"coordinator": "Coordinates fictional emergency exercises: incidents, situation reports, resources, shelters and recovery."}
TABLES = ("humanitarian_exercises", "lesson_attempts", "evacuees", "evacuations", "assistance_records", "distribution_lines", "distributions",
          "households", "service_activities", "engagements", "needs_assessments", "communities")


def _id():
    return sa.Column("id", sa.Integer, primary_key=True)


def _fk(name, table, ondelete="SET NULL", nullable=True, **kw):
    return sa.Column(name, sa.Integer, sa.ForeignKey(f"{table}.id", ondelete=ondelete), nullable=nullable, **kw)


def _dept():
    return _fk("department_id", "departments")


def _s(name, n, nullable=False, **kw):
    return sa.Column(name, sa.String(n), nullable=nullable, **kw)


def _c(name, type_, nullable=False):
    return sa.Column(name, type_, nullable=nullable)


def _idx(table, *cols):
    for c in cols:
        op.create_index(f"ix_{table}_{c}", table, [c])


def upgrade():
    op.create_table("communities", _id(), _s("name", 80, unique=True), _s("site", 30, True), _c("population", sa.Integer), _c("households", sa.Integer),
                    _c("vulnerable", sa.JSON), _s("contact", 120), _c("notes", sa.Text), _dept())
    _idx("communities", "department_id")
    op.create_table("needs_assessments", _id(), _fk("community_id", "communities", "CASCADE", False), _c("day", sa.Date), _c("sectors", sa.JSON),
                    _c("people_in_need", sa.Integer), _c("priority", sa.Integer), _s("explanation", 300), _s("method", 15), _c("notes", sa.Text),
                    _fk("by_id", "users"), _dept())
    _idx("needs_assessments", "community_id", "department_id")
    op.create_table("engagements", _id(), _fk("community_id", "communities"), _c("at", TS), _s("kind", 12), _s("topic", 120), _s("channel", 20),
                    _s("audience", 120), _c("content", sa.Text), _c("guidance", sa.JSON), _s("follow_up", 300), _s("status", 8), _fk("by_id", "users"), _dept())
    _idx("engagements", "community_id", "department_id")
    op.create_table("service_activities", _id(), _fk("community_id", "communities", "CASCADE", False), _s("sector", 12), _s("provider", 80),
                    _s("activity", 200), _c("starts_on", sa.Date, True), _c("ends_on", sa.Date, True), _s("status", 8), _dept())
    _idx("service_activities", "community_id", "department_id")
    op.create_table("households", _id(), _s("code", 20, unique=True), _s("head_name", 80), _c("size", sa.Integer), _fk("community_id", "communities"),
                    _fk("shelter_id", "shelters"), _c("vulnerabilities", sa.JSON), _s("status", 10), _c("consent", sa.Boolean), _c("registered_at", TS),
                    _c("notes", sa.Text), _dept())
    _idx("households", "community_id", "shelter_id", "department_id")
    op.create_table("distributions", _id(), _s("code", 20, unique=True), _s("kind", 12), _fk("community_id", "communities"), _fk("shelter_id", "shelters"),
                    _c("day", sa.Date), _fk("item_id", "stock_items", "RESTRICT", False), _fk("location_id", "storage_locations", "RESTRICT", False),
                    _c("per_person", sa.Float), _c("per_household_max", sa.Float, True), _s("status", 8), _c("issued", sa.Float),
                    _fk("movement_id", "stock_movements"), _fk("created_by", "users"), _dept())
    _idx("distributions", "community_id", "shelter_id", "department_id")
    op.create_table("distribution_lines", _id(), _fk("distribution_id", "distributions", "CASCADE", False), _fk("household_id", "households", "CASCADE", False),
                    _c("quantity", sa.Float), _c("at", TS), _fk("by_id", "users"),
                    sa.UniqueConstraint("distribution_id", "household_id", name="uq_distribution_household"))
    _idx("distribution_lines", "distribution_id", "household_id")
    op.create_table("assistance_records", _id(), _fk("community_id", "communities"), _fk("household_id", "households"), _s("kind", 12),
                    _s("description", 200), _c("quantity", sa.Float), _s("unit", 15), _c("day", sa.Date), _fk("medical_request_id", "medical_requests"),
                    _fk("by_id", "users"), _dept())
    _idx("assistance_records", "community_id", "household_id", "department_id")
    op.create_table("evacuations", _id(), _s("code", 20, unique=True), _fk("community_id", "communities"), _s("origin", 30),
                    _fk("shelter_id", "shelters", "RESTRICT", False), _s("reason", 300), _s("priority", 8), _s("status", 12),
                    _fk("emergency_id", "emergency_incidents"), _fk("requested_by", "users"), _fk("approved_by", "users"), _c("requested_at", TS),
                    _c("completed_at", TS, True), _c("notes", sa.Text), _dept())
    _idx("evacuations", "community_id", "department_id")
    op.create_table("evacuees", _id(), _fk("evacuation_id", "evacuations", "CASCADE", False), _fk("household_id", "households"), _s("name", 80),
                    _c("needs", sa.JSON), _s("status", 10), _fk("trip_id", "vehicle_trips"), _s("note", 200), _c("updated_at", TS))
    _idx("evacuees", "evacuation_id")
    op.create_table("lesson_attempts", _id(), _fk("user_id", "users", "CASCADE", False), _s("lesson", 20), _c("percent", sa.Float), _c("result", sa.JSON), _c("at", TS))
    _idx("lesson_attempts", "user_id")
    op.create_table("humanitarian_exercises", _id(), _s("template", 30), _c("seed", sa.Integer), _fk("user_id", "users", "CASCADE", False),
                    _fk("trainee_id", "trainees"), _fk("scenario_id", "scenarios"), _c("state", sa.JSON), _s("status", 10), _c("result", sa.JSON, True),
                    _c("percent", sa.Float, True), _fk("run_id", "scenario_runs"), _c("started_at", TS), _c("finished_at", TS, True))
    _idx("humanitarian_exercises", "user_id", "trainee_id")

    bind = op.get_bind()
    perms = sa.table("role_permissions", sa.column("role_key", sa.String), sa.column("permission", sa.String), sa.column("scope", sa.String))
    builtin = {r for (r,) in bind.execute(sa.text("SELECT key FROM roles WHERE builtin = 1"))}
    op.bulk_insert(perms, [{"role_key": r, "permission": p, "scope": "all"} for r, ps in GRANTS.items() if r in builtin for p in ps])
    for k, d in DESCRIPTIONS.items():
        op.execute(sa.text("UPDATE roles SET description = :d WHERE key = :k AND builtin = 1").bindparams(d=d, k=k))


def downgrade():
    for k, d in OLD_DESCRIPTIONS.items():
        op.execute(sa.text("UPDATE roles SET description = :d WHERE key = :k AND builtin = 1").bindparams(d=d, k=k))
    op.execute("DELETE FROM role_permissions WHERE permission IN (%s)" % ",".join(f"'{p}'" for p in NEW_PERMISSIONS))
    for t in TABLES:
        op.drop_table(t)
