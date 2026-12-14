"""Domain events.

publish() adds an event row to the caller's database session, so the event is stored in the same transaction as
the change it describes: if the change is rolled back, so is the event. After the transaction commits, the event
is passed to every in-process subscriber whose type prefix matches. Subscribers run synchronously, must be quick,
and must not raise; an exception in one is logged and does not affect the others or the request.
"""
import logging
from collections.abc import Callable

from sqlalchemy import event as sa_event
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.models.foundation import DomainEvent

log = logging.getLogger("tacsim.events")
_subscribers: list[tuple[str, Callable[[dict], None]]] = []
_PENDING = "tacsim_pending_events"


def subscribe(prefix: str, fn: Callable[[dict], None]) -> Callable[[], None]:
    """Call fn(event) for every committed event whose type starts with prefix ("" for all). Returns an unsubscribe function."""
    item = (prefix, fn)
    _subscribers.append(item)
    return lambda: _subscribers.remove(item) if item in _subscribers else None


def publish(db: AsyncSession, type_: str, *, source: str = "api", entity: str = "", entity_id="", actor_id: int | None = None,
            payload: dict | None = None) -> DomainEvent:
    row = DomainEvent(type=type_, source=source, entity=entity, entity_id=str(entity_id or ""), actor_id=actor_id, payload=payload or {})
    db.add(row)
    db.sync_session.info.setdefault(_PENDING, []).append(row)
    return row


def as_dict(e: DomainEvent) -> dict:
    return {"id": e.id, "at": e.at.isoformat() if e.at else None, "type": e.type, "source": e.source, "entity": e.entity,
            "entity_id": e.entity_id, "actor_id": e.actor_id, "payload": e.payload}


@sa_event.listens_for(Session, "after_commit")
def _dispatch(session: Session):
    pending = session.info.pop(_PENDING, [])
    for row in pending:
        e = as_dict(row)
        for prefix, fn in list(_subscribers):
            if e["type"].startswith(prefix):
                try:
                    fn(e)
                except Exception:  # noqa: BLE001  (a subscriber must never break the request)
                    log.exception("event subscriber failed for %s", e["type"])


@sa_event.listens_for(Session, "after_rollback")
def _discard(session: Session):
    session.info.pop(_PENDING, None)
