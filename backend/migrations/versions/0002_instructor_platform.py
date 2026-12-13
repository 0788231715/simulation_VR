"""Instructor platform: users and login sessions, trainees, exercises and assignments, equipment inventory with
inspections and maintenance records; results gain optional trainee and exercise links. Existing rows are kept.

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)


def upgrade():
    op.create_table(
        "users",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("username", sa.String(40), nullable=False),
        sa.Column("display_name", sa.String(80), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("password_hash", sa.String(200), nullable=False),
        sa.Column("active", sa.Boolean, nullable=False),
        sa.Column("created_at", TS, nullable=False),
    )
    op.create_index("ix_users_username", "users", ["username"], unique=True)
    op.create_table(
        "auth_tokens",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", TS, nullable=False),
    )
    op.create_index("ix_auth_tokens_user_id", "auth_tokens", ["user_id"])
    op.create_table(
        "trainees",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("group", sa.String(60), nullable=False),
        sa.Column("notes", sa.Text, nullable=False),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL"), unique=True),
        sa.Column("active", sa.Boolean, nullable=False),
        sa.Column("created_at", TS, nullable=False),
    )
    op.create_index("ix_trainees_name", "trainees", ["name"], unique=True)
    op.create_table(
        "exercises",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("title", sa.String(100), nullable=False),
        sa.Column("environment", sa.String(30), nullable=False),
        sa.Column("time_of_day", sa.String(20), nullable=False),
        sa.Column("weather", sa.String(20), nullable=False),
        sa.Column("activities", sa.JSON, nullable=False),
        sa.Column("scheduled_for", sa.Date),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("notes", sa.Text, nullable=False),
        sa.Column("created_by", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("created_at", TS, nullable=False),
    )
    op.create_table(
        "assignments",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("exercise_id", sa.Integer, sa.ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False),
        sa.Column("trainee_id", sa.Integer, sa.ForeignKey("trainees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", TS, nullable=False),
        sa.UniqueConstraint("exercise_id", "trainee_id", name="uq_assignment"),
    )
    op.create_index("ix_assignments_exercise_id", "assignments", ["exercise_id"])
    op.create_index("ix_assignments_trainee_id", "assignments", ["trainee_id"])
    op.create_table(
        "equipment_items",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("label", sa.String(60), nullable=False, unique=True),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("location", sa.String(60), nullable=False),
        sa.Column("notes", sa.Text, nullable=False),
        sa.Column("created_at", TS, nullable=False),
    )
    op.create_table(
        "inspections",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("item_id", sa.Integer, sa.ForeignKey("equipment_items.id", ondelete="CASCADE"), nullable=False),
        sa.Column("inspector_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("result", sa.String(10), nullable=False),
        sa.Column("checklist", sa.JSON, nullable=False),
        sa.Column("notes", sa.Text, nullable=False),
        sa.Column("created_at", TS, nullable=False),
    )
    op.create_index("ix_inspections_item_id", "inspections", ["item_id"])
    op.create_table(
        "maintenance_records",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("item_id", sa.Integer, sa.ForeignKey("equipment_items.id", ondelete="CASCADE"), nullable=False),
        sa.Column("by_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("action", sa.Text, nullable=False),
        sa.Column("created_at", TS, nullable=False),
    )
    op.create_index("ix_maintenance_records_item_id", "maintenance_records", ["item_id"])
    with op.batch_alter_table("training_sessions") as b:
        b.add_column(sa.Column("trainee_id", sa.Integer))
        b.add_column(sa.Column("exercise_id", sa.Integer))
        b.create_foreign_key("fk_sessions_trainee", "trainees", ["trainee_id"], ["id"], ondelete="SET NULL")
        b.create_foreign_key("fk_sessions_exercise", "exercises", ["exercise_id"], ["id"], ondelete="SET NULL")
        b.create_index("ix_training_sessions_trainee_id", ["trainee_id"])
        b.create_index("ix_training_sessions_exercise_id", ["exercise_id"])


def downgrade():
    with op.batch_alter_table("training_sessions") as b:
        b.drop_index("ix_training_sessions_exercise_id")
        b.drop_index("ix_training_sessions_trainee_id")
        b.drop_constraint("fk_sessions_exercise", type_="foreignkey")
        b.drop_constraint("fk_sessions_trainee", type_="foreignkey")
        b.drop_column("exercise_id")
        b.drop_column("trainee_id")
    for t in ("maintenance_records", "inspections", "equipment_items", "assignments", "exercises", "trainees", "auth_tokens", "users"):
        op.drop_table(t)
