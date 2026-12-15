"""Dashboard and platform integration (expansion Phase 13): per-account preferences, and an optional site-map
point on warehouses and training facilities (nullable; existing rows are unchanged). No permissions change.

Revision ID: 0011
Revises: 0010
"""
import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("user_preferences",
                    sa.Column("id", sa.Integer, primary_key=True),
                    sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("key", sa.String(40), nullable=False),
                    sa.Column("value", sa.JSON, nullable=False),
                    sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
                    sa.UniqueConstraint("user_id", "key", name="uq_user_preference"))
    op.create_index("ix_user_preferences_user_id", "user_preferences", ["user_id"])
    with op.batch_alter_table("warehouses") as b:
        b.add_column(sa.Column("site", sa.String(30), nullable=True))
    with op.batch_alter_table("facilities") as b:
        b.add_column(sa.Column("site", sa.String(30), nullable=True))


def downgrade():
    with op.batch_alter_table("facilities") as b:
        b.drop_column("site")
    with op.batch_alter_table("warehouses") as b:
        b.drop_column("site")
    op.drop_index("ix_user_preferences_user_id", "user_preferences")
    op.drop_table("user_preferences")
