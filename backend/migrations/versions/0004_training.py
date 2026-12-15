"""Training and scenarios (expansion Phase 2): facilities, courses, enrollment, course sessions and attendance,
assessment templates and records, certificates, competencies, scenarios with assignments and runs.
New permissions are granted to the built-in roles. Existing tables are not rebuilt; exercises gain a nullable
scenario_id column (the scenario an exercise was launched from).

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)

# A copy (migrations must not change when the code does); tests check base + every migration == the code.
NEW_PERMISSIONS = ["training.read", "training.manage", "assessments.record", "assessments.approve", "scenarios.manage",
                   "scenarios.approve", "certificates.issue"]
GRANTS = {"admin": NEW_PERMISSIONS, "instructor": NEW_PERMISSIONS, "auditor": ["training.read"]}


def _id():
    return sa.Column("id", sa.Integer, primary_key=True)


def _fk(name, table, ondelete="SET NULL", nullable=True):
    return sa.Column(name, sa.Integer, sa.ForeignKey(f"{table}.id", ondelete=ondelete), nullable=nullable)


def _idx(table, *cols):
    for c in cols:
        op.create_index(f"ix_{table}_{c}", table, [c])


def upgrade():
    op.create_table("facilities", _id(),
                    sa.Column("name", sa.String(80), nullable=False, unique=True),
                    sa.Column("kind", sa.String(30), nullable=False),
                    sa.Column("location", sa.String(120), nullable=False),
                    sa.Column("capacity", sa.Integer, nullable=False),
                    _fk("department_id", "departments"),
                    sa.Column("active", sa.Boolean, nullable=False),
                    sa.Column("created_at", TS, nullable=False))
    _idx("facilities", "department_id")
    op.create_table("courses", _id(),
                    sa.Column("code", sa.String(20), nullable=False, unique=True),
                    sa.Column("title", sa.String(120), nullable=False),
                    sa.Column("category", sa.String(20), nullable=False),
                    sa.Column("description", sa.Text, nullable=False),
                    sa.Column("objectives", sa.JSON, nullable=False),
                    sa.Column("duration_hours", sa.Float, nullable=False),
                    _fk("department_id", "departments"),
                    sa.Column("active", sa.Boolean, nullable=False),
                    sa.Column("created_at", TS, nullable=False))
    _idx("courses", "department_id")
    op.create_table("enrollments", _id(),
                    _fk("course_id", "courses", "CASCADE", False),
                    _fk("trainee_id", "trainees", "CASCADE", False),
                    sa.Column("status", sa.String(12), nullable=False),
                    sa.Column("enrolled_at", TS, nullable=False),
                    sa.Column("completed_at", TS),
                    sa.UniqueConstraint("course_id", "trainee_id", name="uq_enrollment"))
    _idx("enrollments", "course_id", "trainee_id")
    op.create_table("course_sessions", _id(),
                    _fk("course_id", "courses", "CASCADE", False),
                    sa.Column("title", sa.String(120), nullable=False),
                    _fk("facility_id", "facilities"),
                    _fk("instructor_id", "users"),
                    sa.Column("starts_at", TS, nullable=False),
                    sa.Column("ends_at", TS, nullable=False),
                    sa.Column("status", sa.String(12), nullable=False),
                    _fk("exercise_id", "exercises"),
                    sa.Column("notes", sa.Text, nullable=False))
    _idx("course_sessions", "course_id", "starts_at")
    op.create_table("attendance", _id(),
                    _fk("session_id", "course_sessions", "CASCADE", False),
                    _fk("trainee_id", "trainees", "CASCADE", False),
                    sa.Column("status", sa.String(10), nullable=False),
                    sa.Column("note", sa.String(200), nullable=False),
                    _fk("recorded_by", "users"),
                    sa.Column("recorded_at", TS, nullable=False),
                    sa.UniqueConstraint("session_id", "trainee_id", name="uq_attendance"))
    _idx("attendance", "session_id", "trainee_id")
    op.create_table("assessments", _id(),
                    _fk("course_id", "courses", "CASCADE"),
                    sa.Column("title", sa.String(120), nullable=False),
                    sa.Column("kind", sa.String(12), nullable=False),
                    sa.Column("pass_mark", sa.Float, nullable=False),
                    sa.Column("criteria", sa.JSON, nullable=False),
                    sa.Column("active", sa.Boolean, nullable=False),
                    sa.Column("created_at", TS, nullable=False))
    _idx("assessments", "course_id")
    op.create_table("assessment_records", _id(),
                    _fk("assessment_id", "assessments", "CASCADE", False),
                    _fk("trainee_id", "trainees", "CASCADE", False),
                    sa.Column("inputs", sa.JSON, nullable=False),
                    sa.Column("breakdown", sa.JSON, nullable=False),
                    sa.Column("percent", sa.Float, nullable=False),
                    sa.Column("result", sa.String(10), nullable=False),
                    sa.Column("feedback", sa.Text, nullable=False),
                    _fk("assessor_id", "users"),
                    sa.Column("status", sa.String(10), nullable=False),
                    _fk("reviewer_id", "users"),
                    sa.Column("review_note", sa.Text, nullable=False),
                    sa.Column("reviewed_at", TS),
                    sa.Column("created_at", TS, nullable=False))
    _idx("assessment_records", "assessment_id", "trainee_id", "created_at")
    op.create_table("certificates", _id(),
                    sa.Column("number", sa.String(40), nullable=False, unique=True),
                    _fk("trainee_id", "trainees", "CASCADE", False),
                    _fk("course_id", "courses"),
                    sa.Column("record_id", sa.Integer, sa.ForeignKey("assessment_records.id", ondelete="CASCADE"),
                              nullable=False, unique=True),
                    _fk("issued_by", "users"),
                    sa.Column("issued_at", TS, nullable=False),
                    sa.Column("revoked", sa.Boolean, nullable=False),
                    sa.Column("revoked_reason", sa.String(200), nullable=False))
    _idx("certificates", "trainee_id")
    op.create_table("scenarios", _id(),
                    sa.Column("code", sa.String(20), nullable=False, unique=True),
                    sa.Column("title", sa.String(120), nullable=False),
                    sa.Column("catalogue_code", sa.String(20)),
                    sa.Column("description", sa.Text, nullable=False),
                    sa.Column("environment", sa.String(30), nullable=False),
                    sa.Column("terrain", sa.String(40), nullable=False),
                    sa.Column("weather", sa.String(20), nullable=False),
                    sa.Column("time_of_day", sa.String(20), nullable=False),
                    sa.Column("duration_min", sa.Integer, nullable=False),
                    sa.Column("difficulty", sa.Integer, nullable=False),
                    sa.Column("personnel", sa.Integer, nullable=False),
                    sa.Column("communications", sa.String(12), nullable=False),
                    sa.Column("activities", sa.JSON, nullable=False),
                    sa.Column("objectives", sa.JSON, nullable=False),
                    sa.Column("prerequisites", sa.JSON, nullable=False),
                    sa.Column("resources", sa.JSON, nullable=False),
                    sa.Column("events", sa.JSON, nullable=False),
                    sa.Column("safety", sa.JSON, nullable=False),
                    sa.Column("pass_mark", sa.Float, nullable=False),
                    sa.Column("status", sa.String(10), nullable=False),
                    _fk("created_by", "users"),
                    _fk("approved_by", "users"),
                    sa.Column("approved_at", TS),
                    _fk("department_id", "departments"),
                    sa.Column("created_at", TS, nullable=False))
    _idx("scenarios", "department_id")
    op.create_table("scenario_assignments", _id(),
                    _fk("scenario_id", "scenarios", "CASCADE", False),
                    _fk("trainee_id", "trainees", "CASCADE", False),
                    sa.Column("due", TS),
                    sa.Column("status", sa.String(12), nullable=False),
                    _fk("assigned_by", "users"),
                    sa.Column("created_at", TS, nullable=False),
                    sa.UniqueConstraint("scenario_id", "trainee_id", name="uq_scenario_assignment"))
    _idx("scenario_assignments", "scenario_id", "trainee_id")
    op.create_table("scenario_runs", _id(),
                    _fk("scenario_id", "scenarios", "CASCADE", False),
                    _fk("trainee_id", "trainees", "CASCADE", False),
                    sa.Column("seed", sa.Integer, nullable=False),
                    sa.Column("source", sa.String(12), nullable=False),
                    _fk("recorded_by", "users"),
                    sa.Column("started_at", TS),
                    sa.Column("ended_at", TS),
                    sa.Column("outcomes", sa.JSON, nullable=False),
                    sa.Column("safety_breaches", sa.Integer, nullable=False),
                    sa.Column("events", sa.JSON, nullable=False),
                    sa.Column("breakdown", sa.JSON, nullable=False),
                    sa.Column("percent", sa.Float, nullable=False),
                    sa.Column("result", sa.String(10), nullable=False),
                    sa.Column("status", sa.String(10), nullable=False),
                    _fk("reviewer_id", "users"),
                    sa.Column("review_note", sa.Text, nullable=False),
                    sa.Column("created_at", TS, nullable=False))
    _idx("scenario_runs", "scenario_id", "trainee_id", "created_at")
    op.create_table("competency_records", _id(),
                    _fk("trainee_id", "trainees", "CASCADE", False),
                    sa.Column("competency", sa.String(60), nullable=False),
                    sa.Column("percent", sa.Float, nullable=False),
                    _fk("record_id", "assessment_records", "CASCADE"),
                    _fk("run_id", "scenario_runs", "CASCADE"),
                    sa.Column("at", TS, nullable=False))
    _idx("competency_records", "trainee_id", "competency", "record_id", "run_id")
    # plain ADD COLUMN (no table rebuild); the API checks the scenario exists
    op.add_column("exercises", sa.Column("scenario_id", sa.Integer))
    op.create_index("ix_exercises_scenario_id", "exercises", ["scenario_id"])

    perms = sa.table("role_permissions", sa.column("role_key", sa.String), sa.column("permission", sa.String),
                     sa.column("scope", sa.String))
    roles = {r for (r,) in op.get_bind().execute(sa.text("SELECT key FROM roles WHERE builtin = 1"))}
    op.bulk_insert(perms, [{"role_key": r, "permission": p, "scope": "all"} for r, ps in GRANTS.items() if r in roles for p in ps])


def downgrade():
    op.execute("DELETE FROM role_permissions WHERE permission IN (%s)" % ",".join(f"'{p}'" for p in NEW_PERMISSIONS))
    op.drop_index("ix_exercises_scenario_id", "exercises")
    with op.batch_alter_table("exercises") as b:
        b.drop_column("scenario_id")
    for t in ("competency_records", "scenario_runs", "scenario_assignments", "scenarios", "certificates", "assessment_records",
              "assessments", "attendance", "course_sessions", "enrollments", "courses", "facilities"):
        op.drop_table(t)
