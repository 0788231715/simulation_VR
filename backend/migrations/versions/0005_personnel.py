"""Personnel and institutional life (expansion Phase 6): fictional personnel profiles, duty schedules, attendance,
accommodation, meals and hydration, welfare (protected), medical readiness (protected), fitness assessments,
physical training, facility water/electricity status and approval of personnel changes.
New permissions are granted to the built-in roles; the medical officer's description is updated. No existing
table is changed.

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)

# Copies (migrations must not change when the code does); tests check base + every migration == the code.
NEW_PERMISSIONS = ["personnel.read", "personnel.manage", "personnel.approve", "welfare.read", "welfare.manage",
                   "medical.read", "medical.manage"]
GRANTS = {"admin": NEW_PERMISSIONS,
          "instructor": ["personnel.read", "personnel.manage", "personnel.approve", "welfare.read", "welfare.manage"],
          "auditor": ["personnel.read"],
          "medical_officer": ["personnel.read", "medical.read", "medical.manage"]}
DESCRIPTIONS = {"medical_officer": "Medical readiness of personnel. Further medical workflows arrive in a later phase."}
OLD_DESCRIPTIONS = {"medical_officer": "Medical support. Medical records and workflows arrive in a later phase."}


def _id():
    return sa.Column("id", sa.Integer, primary_key=True)


def _fk(name, table, ondelete="SET NULL", nullable=True, **kw):
    return sa.Column(name, sa.Integer, sa.ForeignKey(f"{table}.id", ondelete=ondelete), nullable=nullable, **kw)


def _person():
    return _fk("personnel_id", "personnel", "CASCADE", False)


def _idx(table, *cols):
    for c in cols:
        op.create_index(f"ix_{table}_{c}", table, [c])


def upgrade():
    op.create_table("personnel", _id(),
                    sa.Column("service_no", sa.String(20), nullable=False, unique=True),
                    sa.Column("full_name", sa.String(80), nullable=False),
                    sa.Column("grade", sa.String(30), nullable=False),
                    sa.Column("position", sa.String(80), nullable=False),
                    _fk("department_id", "departments"),
                    sa.Column("status", sa.String(12), nullable=False),
                    _fk("user_id", "users", unique=True),
                    _fk("trainee_id", "trainees", unique=True),
                    sa.Column("joined_on", sa.Date),
                    sa.Column("notes", sa.Text, nullable=False),
                    sa.Column("simulated", sa.Boolean, nullable=False),
                    sa.Column("created_at", TS, nullable=False))
    _idx("personnel", "department_id")
    op.create_table("schedule_entries", _id(), _person(),
                    sa.Column("kind", sa.String(12), nullable=False),
                    sa.Column("title", sa.String(120), nullable=False),
                    sa.Column("starts_at", TS, nullable=False),
                    sa.Column("ends_at", TS, nullable=False),
                    _fk("facility_id", "facilities"),
                    _fk("course_session_id", "course_sessions"),
                    sa.Column("status", sa.String(10), nullable=False),
                    _fk("created_by", "users"),
                    sa.Column("created_at", TS, nullable=False))
    _idx("schedule_entries", "personnel_id", "starts_at")
    op.create_table("personnel_attendance", _id(), _person(),
                    sa.Column("day", sa.Date, nullable=False),
                    _fk("entry_id", "schedule_entries", "CASCADE"),
                    sa.Column("status", sa.String(10), nullable=False),
                    sa.Column("note", sa.String(200), nullable=False),
                    _fk("recorded_by", "users"),
                    sa.Column("recorded_at", TS, nullable=False),
                    sa.UniqueConstraint("personnel_id", "day", "entry_id", name="uq_personnel_attendance"))
    _idx("personnel_attendance", "personnel_id", "day")
    op.create_table("accommodation", _id(), _person(),
                    _fk("facility_id", "facilities", "CASCADE", False),
                    sa.Column("room", sa.String(20), nullable=False),
                    sa.Column("bed", sa.String(20), nullable=False),
                    sa.Column("starts_on", sa.Date, nullable=False),
                    sa.Column("ends_on", sa.Date),
                    sa.Column("active", sa.Boolean, nullable=False))
    _idx("accommodation", "personnel_id", "facility_id")
    op.create_table("meal_records", _id(), _person(),
                    sa.Column("day", sa.Date, nullable=False),
                    sa.Column("meal", sa.String(12), nullable=False),
                    _fk("facility_id", "facilities"),
                    sa.Column("water_litres", sa.Float, nullable=False),
                    sa.Column("note", sa.String(200), nullable=False))
    _idx("meal_records", "personnel_id", "day")
    op.create_table("welfare_records", _id(), _person(),
                    sa.Column("day", sa.Date, nullable=False),
                    sa.Column("category", sa.String(20), nullable=False),
                    sa.Column("summary", sa.Text, nullable=False),
                    sa.Column("follow_up_on", sa.Date),
                    sa.Column("status", sa.String(8), nullable=False),
                    _fk("recorded_by", "users"))
    _idx("welfare_records", "personnel_id")
    op.create_table("medical_status", _id(),
                    _fk("personnel_id", "personnel", "CASCADE", False, unique=True),
                    sa.Column("category", sa.String(12), nullable=False),
                    sa.Column("restrictions", sa.String(200), nullable=False),
                    sa.Column("review_on", sa.Date),
                    sa.Column("notes", sa.Text, nullable=False),
                    _fk("updated_by", "users"),
                    sa.Column("updated_at", TS, nullable=False))
    op.create_table("fitness_assessments", _id(), _person(),
                    sa.Column("day", sa.Date, nullable=False),
                    sa.Column("run_3km_s", sa.Integer),
                    sa.Column("pushups", sa.Integer),
                    sa.Column("situps", sa.Integer),
                    sa.Column("shuttle_level", sa.Float),
                    sa.Column("score", sa.Float, nullable=False),
                    sa.Column("category", sa.String(20), nullable=False),
                    sa.Column("breakdown", sa.JSON, nullable=False),
                    _fk("assessor_id", "users"))
    _idx("fitness_assessments", "personnel_id", "day")
    op.create_table("exercise_records", _id(), _person(),
                    sa.Column("day", sa.Date, nullable=False),
                    sa.Column("activity", sa.String(12), nullable=False),
                    sa.Column("minutes", sa.Integer, nullable=False),
                    sa.Column("distance_km", sa.Float, nullable=False),
                    sa.Column("note", sa.String(200), nullable=False))
    _idx("exercise_records", "personnel_id", "day")
    op.create_table("facility_services", _id(),
                    _fk("facility_id", "facilities", "CASCADE", False),
                    sa.Column("service", sa.String(12), nullable=False),
                    sa.Column("status", sa.String(10), nullable=False),
                    sa.Column("reading", sa.Float),
                    sa.Column("unit", sa.String(10), nullable=False),
                    sa.Column("note", sa.String(200), nullable=False),
                    sa.Column("recorded_at", TS, nullable=False))
    _idx("facility_services", "facility_id")
    op.create_table("personnel_changes", _id(), _person(),
                    sa.Column("field", sa.String(20), nullable=False),
                    sa.Column("old_value", sa.String(80), nullable=False),
                    sa.Column("new_value", sa.String(80), nullable=False),
                    sa.Column("reason", sa.String(300), nullable=False),
                    sa.Column("status", sa.String(10), nullable=False),
                    _fk("requested_by", "users"),
                    _fk("decided_by", "users"),
                    sa.Column("decided_at", TS),
                    sa.Column("decision_note", sa.String(300), nullable=False),
                    sa.Column("created_at", TS, nullable=False))
    _idx("personnel_changes", "personnel_id")

    perms = sa.table("role_permissions", sa.column("role_key", sa.String), sa.column("permission", sa.String),
                     sa.column("scope", sa.String))
    roles = {r for (r,) in op.get_bind().execute(sa.text("SELECT key FROM roles WHERE builtin = 1"))}
    op.bulk_insert(perms, [{"role_key": r, "permission": p, "scope": "all"} for r, ps in GRANTS.items() if r in roles for p in ps])
    for k, d in DESCRIPTIONS.items():
        op.execute(sa.text("UPDATE roles SET description = :d WHERE key = :k AND builtin = 1").bindparams(d=d, k=k))


def downgrade():
    for k, d in OLD_DESCRIPTIONS.items():
        op.execute(sa.text("UPDATE roles SET description = :d WHERE key = :k AND builtin = 1").bindparams(d=d, k=k))
    op.execute("DELETE FROM role_permissions WHERE permission IN (%s)" % ",".join(f"'{p}'" for p in NEW_PERMISSIONS))
    for t in ("personnel_changes", "facility_services", "exercise_records", "fitness_assessments", "medical_status",
              "welfare_records", "meal_records", "accommodation", "personnel_attendance", "schedule_entries", "personnel"):
        op.drop_table(t)
