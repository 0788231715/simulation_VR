"""Audit log: every change made through the API is recorded with who, when, what and the values before and after.

record() adds the audit row (and the matching domain event) to the caller's session, so it is committed or rolled
back together with the change itself. Secrets are never stored: password hashes and token hashes are removed.
"""
from datetime import date, datetime, timezone

from sqlalchemy import inspect as sa_inspect
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.foundation import AuditEntry
from app.services import events

SECRET = {"password_hash", "token_hash", "password"}
PROTECTED = "(protected)"
# kept readable in protected records: who and what the record is about, never its content
VISIBLE = {"id", "department_id", "personnel_id", "household_id", "incident_id", "status", "created_at", "at", "day"}


def _json(v):
    if isinstance(v, datetime):
        # SQLite returns stored times without a zone; every time TacSim stores is UTC
        return (v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v.astimezone(timezone.utc)).isoformat()
    if isinstance(v, date):
        return v.isoformat()
    return v


def snapshot(obj) -> dict | None:
    """Column values of a model instance, JSON-safe, without secrets."""
    if obj is None:
        return None
    return {c.key: _json(getattr(obj, c.key)) for c in sa_inspect(obj).mapper.column_attrs if c.key not in SECRET}


def changed(before: dict | None, after: dict | None) -> tuple[dict | None, dict | None]:
    """Only the fields that differ (both sides), so updates stay readable."""
    if not before or not after:
        return before, after
    keys = [k for k in after if before.get(k) != after.get(k)]
    return {k: before.get(k) for k in keys}, {k: after[k] for k in keys}


def record(db: AsyncSession, action: str, *, actor=None, entity: str = "", entity_id="", before: dict | None = None,
           after: dict | None = None, department_id: int | None = None, summary: str = "", ip: str = "",
           source: str = "api", event: bool = True, protect: bool = False) -> AuditEntry:
    """actor: a User or None (the trainer, an anonymous caller). Also publishes the domain event `action`.
    protect: the record holds protected information (medical, welfare, household): the entry and the event say which
    fields changed but not their values."""
    b, a = changed(before, after)
    if protect:
        b, a = ({k: (v if k in VISIBLE else PROTECTED) for k, v in d.items()} if d else d for d in (b, a))
    row = AuditEntry(actor_id=getattr(actor, "id", None), actor_name=getattr(actor, "username", "")[:40], action=action,
                     entity=entity, entity_id=str(entity_id or ""), department_id=department_id, summary=summary[:200],
                     before=b, after=a, ip=ip[:45])
    db.add(row)
    if event:
        events.publish(db, action, source=source, entity=entity, entity_id=entity_id, actor_id=row.actor_id,
                       payload={"summary": row.summary, **({"after": a} if a else {}), **({"department_id": department_id} if department_id is not None else {})})
    return row
