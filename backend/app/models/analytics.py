"""Report drafts (expansion Phase 12). A draft is written from deterministic findings, either by fixed templates
or, when enabled, by an AI model; it stays a draft until someone other than its author approves it."""
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base

TS = DateTime(timezone=True)


def now():
    return datetime.now(timezone.utc)


class AnalysisReport(Base):
    __tablename__ = "analysis_reports"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    kind: Mapped[str] = mapped_column(String(20))           # executive | performance | inventory | maintenance | incidents | comparison
    title: Mapped[str] = mapped_column(String(120))
    period_from: Mapped[date] = mapped_column(Date)
    period_to: Mapped[date] = mapped_column(Date)
    method: Mapped[str] = mapped_column(String(14))         # deterministic | ai
    model: Mapped[str] = mapped_column(String(60), default="")
    fallback_reason: Mapped[str] = mapped_column(String(300), default="")   # why an AI request became a deterministic draft
    content: Mapped[str] = mapped_column(Text)
    findings: Mapped[list] = mapped_column(JSON, default=list)     # the deterministic findings the text was written from
    unverified: Mapped[list] = mapped_column(JSON, default=list)   # numbers in AI text not found in the findings
    status: Mapped[str] = mapped_column(String(10), default="draft")   # draft | approved | rejected
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now, index=True)
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), default=None)
    reviewed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    review_note: Mapped[str] = mapped_column(String(300), default="")
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), default=None, index=True)
    usage: Mapped[dict] = mapped_column(JSON, default=dict)   # tokens reported by the AI service
