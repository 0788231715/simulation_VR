"""Analytics and report drafts (expansion Phase 12): the analysis_reports table and four permissions.
No existing table is changed.

Revision ID: 0010
Revises: 0009
"""
import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)

# Copies (migrations must not change when the code does); tests check base + every migration == the code.
NEW_PERMISSIONS = ["reports.read", "reports.draft", "reports.approve", "ai.use"]
GRANTS = {"admin": NEW_PERMISSIONS,
          "instructor": NEW_PERMISSIONS,
          "coordinator": ["reports.read", "reports.draft", "ai.use"],
          "logistics_officer": ["reports.read", "reports.draft", "ai.use"],
          "auditor": ["reports.read"],
          "engineer": ["reports.read"],
          "medical_officer": ["reports.read"]}


def upgrade():
    op.create_table(
        "analysis_reports",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("code", sa.String(20), nullable=False, unique=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("period_from", sa.Date, nullable=False),
        sa.Column("period_to", sa.Date, nullable=False),
        sa.Column("method", sa.String(14), nullable=False),
        sa.Column("model", sa.String(60), nullable=False),
        sa.Column("fallback_reason", sa.String(300), nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("findings", sa.JSON, nullable=False),
        sa.Column("unverified", sa.JSON, nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("created_by", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("reviewed_by", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("reviewed_at", TS),
        sa.Column("review_note", sa.String(300), nullable=False),
        sa.Column("department_id", sa.Integer, sa.ForeignKey("departments.id", ondelete="SET NULL")),
        sa.Column("usage", sa.JSON, nullable=False))
    op.create_index("ix_analysis_reports_created_at", "analysis_reports", ["created_at"])
    op.create_index("ix_analysis_reports_department_id", "analysis_reports", ["department_id"])
    bind = op.get_bind()
    perms = sa.table("role_permissions", sa.column("role_key", sa.String), sa.column("permission", sa.String), sa.column("scope", sa.String))
    builtin = {r for (r,) in bind.execute(sa.text("SELECT key FROM roles WHERE builtin = 1"))}
    op.bulk_insert(perms, [{"role_key": r, "permission": p, "scope": "all"} for r, ps in GRANTS.items() if r in builtin for p in ps])


def downgrade():
    op.execute("DELETE FROM role_permissions WHERE permission IN (%s)" % ",".join(f"'{p}'" for p in NEW_PERMISSIONS))
    op.drop_index("ix_analysis_reports_department_id", "analysis_reports")
    op.drop_index("ix_analysis_reports_created_at", "analysis_reports")
    op.drop_table("analysis_reports")
