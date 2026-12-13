"""Baseline: the training_sessions table as it existed before migrations (Phase 0 to 5).

Databases created before Alembic already have this table: they are stamped at this revision, not re-created.

Revision ID: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "training_sessions",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("soldier", sa.String(40), nullable=False),
        sa.Column("weapon", sa.String(40), nullable=False),
        sa.Column("mode", sa.String(20), nullable=False),
        sa.Column("position", sa.String(20), nullable=False),
        sa.Column("score", sa.Integer, nullable=False),
        sa.Column("shots", sa.Integer, nullable=False),
        sa.Column("hits", sa.Integer, nullable=False),
        sa.Column("accuracy", sa.Float, nullable=False),
        sa.Column("duration_s", sa.Integer, nullable=False),
        sa.Column("rating", sa.String(30), nullable=False),
        sa.Column("details", sa.JSON, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_training_sessions_soldier", "training_sessions", ["soldier"])
    op.create_index("ix_training_sessions_mode", "training_sessions", ["mode"])


def downgrade():
    op.drop_table("training_sessions")
