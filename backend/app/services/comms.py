"""Communications service (expansion Phase 11): message delivery with simulated device state, recovery, and
notifications derived from domain events.

Delivery. Every message has one delivery per recipient. The recipient's simulated device state decides what happens:
  online    delivered at once
  degraded  queued with deliver_after = now + delay; delivered when that time has passed
  offline   queued with no time; delivered when the device comes back (recovery)
Queued deliveries are processed whenever the recipient's inbox is read, when anyone's state changes, and by
POST /api/comms/process. A delivery that took longer than DELAYED_S is reported as delayed. Every step is recorded
in comm_events (the communication event history).

Notifications. RULES map domain event types to the permission whose holders must act. When an account reads its
notifications, events after its cursor are matched: the account must hold the permission, the event's department
must be within its access, and it must not be its own action. An account's first read covers the last
START_DAYS days (what may still wait for it), not the whole history.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.models.comms import CommEvent, CommStatus, MessageDelivery, Notification, NotificationCursor
from app.models.foundation import DomainEvent
from app.services.permissions import access

DELAYED_S = 60
START_DAYS = 7


def now():
    return datetime.now(timezone.utc)


def _utc(v):
    return v.replace(tzinfo=timezone.utc) if v is not None and v.tzinfo is None else v


async def state_of(db, user_id: int) -> CommStatus | None:
    return (await db.execute(select(CommStatus).where(CommStatus.user_id == user_id))).scalar_one_or_none()


def log(db, kind: str, *, user_id=None, message_id=None, announcement_id=None, detail: str = ""):
    db.add(CommEvent(kind=kind, user_id=user_id, message_id=message_id, announcement_id=announcement_id, detail=detail[:200]))


async def deliver(db, message, user_ids: list[int]) -> dict:
    """Creates the deliveries of a new message; returns counts by status."""
    out = {"delivered": 0, "queued": 0}
    t = now()
    log(db, "sent", user_id=message.sender_id, message_id=message.id, detail=f"to {len(user_ids)} recipient(s)")
    for uid in dict.fromkeys(user_ids):
        st = await state_of(db, uid)
        d = MessageDelivery(message_id=message.id, user_id=uid, attempts=1)
        if st is None or st.state == "online":
            d.status, d.delivered_at = "delivered", t
            log(db, "delivered", user_id=uid, message_id=message.id)
        else:
            d.status = "queued"
            d.deliver_after = t + timedelta(seconds=st.delay_s) if st.state == "degraded" else None
            log(db, "queued", user_id=uid, message_id=message.id, detail=f"device {st.state}" + (f", delay {st.delay_s} s" if st.state == "degraded" else ""))
        out[d.status] += 1
        db.add(d)
    return out


async def process(db, user_ids: list[int] | None = None) -> int:
    """Delivers queued messages whose recipient can now receive them. Returns how many were delivered."""
    q = select(MessageDelivery).where(MessageDelivery.status == "queued")
    if user_ids is not None:
        q = q.where(MessageDelivery.user_id.in_(user_ids or [-1]))
    t, n, states = now(), 0, {}
    for d in (await db.execute(q)).scalars().all():
        if d.user_id not in states:
            states[d.user_id] = await state_of(db, d.user_id)
        st = states[d.user_id]
        state = st.state if st else "online"
        ready = state == "online" or (state == "degraded" and d.deliver_after is not None and _utc(d.deliver_after) <= t)
        if state == "degraded" and d.deliver_after is None:      # was offline, now degraded: the delay starts now
            d.deliver_after = t + timedelta(seconds=st.delay_s)
        if ready:
            d.status, d.delivered_at, d.attempts = "delivered", t, d.attempts + 1
            log(db, "delivered", user_id=d.user_id, message_id=d.message_id, detail="after recovery" if state == "online" else "after delay")
            n += 1
    return n


async def set_state(db, user_id: int, state: str, delay_s: int, reason: str, by_id: int | None) -> int:
    """Sets a device state; returns how many queued messages were delivered by the change (recovery)."""
    st = await state_of(db, user_id)
    if st is None:
        st = CommStatus(user_id=user_id)
        db.add(st)
    previous = st.state if st.id else "online"
    st.state, st.delay_s, st.reason, st.since, st.set_by = state, delay_s if state == "degraded" else 0, reason, now(), by_id
    await db.flush()
    log(db, state, user_id=user_id, detail=(reason or f"{previous} -> {state}"))
    n = await process(db, [user_id])
    if previous != "online" and state == "online":
        log(db, "recovered", user_id=user_id, detail=f"{n} queued message(s) delivered")
    return n


def delayed(d: MessageDelivery, sent_at) -> bool:
    if d.status == "queued":
        return (now() - _utc(sent_at)).total_seconds() > DELAYED_S
    return d.delivered_at is not None and (_utc(d.delivered_at) - _utc(sent_at)).total_seconds() > DELAYED_S


# ---- notifications ----------------------------------------------------------------------------------------------------
# (event type, permission of those who must act, title, kind of record)
RULES = [
    ("personnel_change.requested", "personnel.approve", "Personnel change waiting for approval", "personnel_change"),
    ("stock_movement.requested", "logistics.approve", "Stock adjustment waiting for approval", "stock_movement"),
    ("requisition.submitted", "logistics.approve", "Requisition waiting for approval", "requisition"),
    ("repair_request.created", "maintenance.manage", "Equipment fault reported", "repair_request"),
    ("work_order.requested", "engineering.manage", "Maintenance requested on infrastructure", "work_order"),
    ("medical_incident.reported", "medical.manage", "Medical incident reported", "medical_incident"),
    ("medical_request.created", "medical.manage", "Medical request", "medical_request"),
    ("emergency_incident.created", "emergency.read", "Emergency incident registered (exercise)", "emergency_incident"),
    ("situation_report.created", "emergency.read", "New situation report", "emergency_incident"),
    ("evacuation.created", "humanitarian.manage", "Evacuation request waiting for approval", "evacuation"),
    ("scenario.review", "scenarios.approve", "Scenario waiting for approval", "scenario"),
    ("scenario_run.recorded", "assessments.approve", "Scenario run waiting for review", "scenario_run"),
    ("assessment.submitted", "assessments.approve", "Assessment waiting for review", "assessment_record"),
    ("incident_report.submitted", "incidents.manage", "Incident report submitted", "incident_report"),
]


async def insert_ignore(db, model, **values) -> None:
    """INSERT that does nothing when a unique key already exists: parallel requests for the same account (the
    dashboard polls several endpoints at once) must not fail on each other's rows. SQLite and PostgreSQL."""
    name = db.bind.dialect.name
    if name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    else:
        from sqlalchemy.dialects.sqlite import insert
    await db.execute(insert(model).values(**values).on_conflict_do_nothing())


async def refresh_notifications(db, user, limit: int = 500) -> int:
    """Turns new domain events into notifications for this account. Returns how many were added."""
    cur = (await db.execute(select(NotificationCursor).where(NotificationCursor.user_id == user.id))).scalar_one_or_none()
    latest = (await db.execute(select(DomainEvent.id).order_by(DomainEvent.id.desc()).limit(1))).scalar_one_or_none() or 0
    if cur is None:
        old = (await db.execute(select(DomainEvent.id).where(DomainEvent.at < now() - timedelta(days=START_DAYS))
                                .order_by(DomainEvent.id.desc()).limit(1))).scalar_one_or_none() or 0
        await insert_ignore(db, NotificationCursor, user_id=user.id, last_event_id=old)
        cur = (await db.execute(select(NotificationCursor).where(NotificationCursor.user_id == user.id))).scalar_one()
    types = [r[0] for r in RULES]
    evs = (await db.execute(select(DomainEvent).where(DomainEvent.id > cur.last_event_id, DomainEvent.type.in_(types))
                            .order_by(DomainEvent.id).limit(limit))).scalars().all()
    rules = {r[0]: r for r in RULES}
    acc, n = {}, 0
    for e in evs:
        cur.last_event_id = max(cur.last_event_id, e.id)
        if e.actor_id == user.id:
            continue
        _, perm, title, kind = rules[e.type]
        if perm not in acc:
            acc[perm] = await access(db, user, perm)
        a = acc[perm]
        if a is None or not a.allows((e.payload or {}).get("department_id")):
            continue
        await insert_ignore(db, Notification, user_id=user.id, kind=e.type, title=title, body=(e.payload or {}).get("summary", "")[:300],
                            ref_type=kind, ref_id=e.entity_id, event_id=e.id, created_at=now())
        n += 1
    if len(evs) < limit:
        cur.last_event_id = max(cur.last_event_id, latest)
    return n


def notify(db, user_id: int, kind: str, title: str, body: str = "", ref_type: str | None = None, ref_id=None):
    """A direct notification (task assigned, incident assigned, ...)."""
    db.add(Notification(user_id=user_id, kind=kind, title=title[:120], body=body[:300], ref_type=ref_type, ref_id=str(ref_id) if ref_id is not None else None))
