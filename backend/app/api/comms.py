"""Communications and institutional coordination (expansion Phase 11).

  announcements   GET/POST /api/announcements, /{id}/ack, /{id}/withdraw, /{id}/acks; emergency alerts (also from an
                  emergency incident: POST /api/emergency/incidents/{id}/alert)
  messages        POST /api/messages (direct, department, general request; to a person through their account; replies);
                  GET /api/messages/inbox, /sent (delivery and read status per recipient), /{id} (marks read),
                  POST /{id}/request-status
  status          GET /api/comms/status, /events, /me; POST /api/comms/simulate (device online, degraded, offline;
                  recovery delivers queued messages), /process
  notifications   GET /api/notifications (rule-based, from domain events), POST /read; GET /api/comms/summary
  tasks           GET/POST /api/tasks, /{id}/progress, /verify (not by the assignee), /cancel, /reassign
  incidents       POST/GET /api/incident-reports, /{id}/classify, /assign (with a task), /resolve, /approve
                  (not by the resolver or the reporter), /close, /history

Message bodies are seen only by the sender and the recipients; audit entries hold metadata, never message text.
Confidential incident reports (conduct, welfare) show their description only to incident managers, the reporter and
the person assigned.
"""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.database.session import get_db
from app.models.comms import (Announcement, AnnouncementAck, CommEvent, CommStatus, IncidentReport, Message, MessageDelivery, Notification, Task)
from app.models.foundation import AuditEntry, Department
from app.models.humanitarian import Distribution, Evacuation
from app.models.logistics import RepairRequest, Requisition, VehicleTrip
from app.models.personnel import Personnel
from app.models.platform import User
from app.models.support import EmergencyIncident, WorkOrder
from app.models.training import CourseSession
from app.services import audit
from app.services import comms as cs
from app.services.permissions import Access, access, grants, subtree
from app.services.resources import dump, need

router = APIRouter(prefix="/api", tags=["Communications"])
now = cs.now
_utc = cs._utc

# records a message or task can refer to, and the permission needed to refer to them
REFS = {"personnel": (Personnel, "personnel.read"), "requisition": (Requisition, "logistics.read"), "repair_request": (RepairRequest, "equipment.read"),
        "vehicle_trip": (VehicleTrip, "logistics.read"), "work_order": (WorkOrder, "engineering.read"), "emergency_incident": (EmergencyIncident, "emergency.read"),
        "distribution": (Distribution, "humanitarian.read"), "evacuation": (Evacuation, "humanitarian.read"), "course_session": (CourseSession, "training.read"),
        "incident_report": (IncidentReport, "incidents.read")}


async def check_ref(db, user, ref_type, ref_id):
    if ref_type is None:
        return
    if ref_type not in REFS or ref_id is None:
        raise HTTPException(422, "Links can point to: " + ", ".join(REFS))
    model, perm = REFS[ref_type]
    a = await access(db, user, perm)
    if a is None:
        raise HTTPException(403, f"You cannot link to {ref_type.replace('_', ' ')} records.")
    obj = await db.get(model, ref_id)
    if obj is None:
        raise HTTPException(404, f"{ref_type.replace('_', ' ').capitalize()} #{ref_id} not found.")
    if hasattr(obj, "department_id"):
        a.check(obj.department_id)


async def optional(db, user, perm) -> Access | None:
    return await access(db, user, perm)


# ---- announcements and alerts -------------------------------------------------------------------------------------------
async def audience_ids(db, ann: Announcement) -> list[int]:
    q = select(User.id).where(User.active)
    if ann.audience == "department":
        q = q.where(User.department_id.in_(await subtree(db, ann.department_id) or [-1]))
    elif ann.audience == "role":
        q = q.where(User.role == ann.role)
    return list((await db.execute(q)).scalars())


async def _visible(db, user, ann: Announcement) -> bool:
    if ann.audience == "department":
        return user.department_id is not None and user.department_id in await subtree(db, ann.department_id)
    if ann.audience == "role":
        return user.role == ann.role
    return True


class AnnouncementIn(BaseModel):
    kind: str = Field(default="announcement", pattern="^(announcement|alert)$")
    title: str = Field(min_length=3, max_length=120)
    body: str = Field(default="", max_length=4000)
    audience: str = Field(default="all", pattern="^(all|department|role)$")
    department_id: int | None = None
    role: str | None = Field(default=None, max_length=20)
    priority: str = Field(default="normal", pattern="^(normal|important|emergency)$")
    require_ack: bool = False
    expires_at: datetime | None = None
    ref_type: str | None = None
    ref_id: int | None = None


async def create_announcement(db, a: Access, body: AnnouncementIn) -> Announcement:
    if body.audience == "department":
        if body.department_id is None:
            raise HTTPException(422, "Choose the department.")
        a.check(body.department_id)
    elif a.depts is not None:
        raise HTTPException(403, "Your access is limited to your department: address the announcement to it.")
    if body.audience == "role" and not body.role:
        raise HTTPException(422, "Choose the role.")
    await check_ref(db, a.user, body.ref_type, body.ref_id)
    data = body.model_dump()
    if body.kind == "alert":
        data.update(priority="emergency", require_ack=True)
    ann = Announcement(**data, created_by=a.user.id)
    db.add(ann)
    await db.flush()
    n = len(await audience_ids(db, ann))
    if ann.kind == "alert":
        cs.log(db, "alert", user_id=a.user.id, announcement_id=ann.id, detail=f"{ann.title} to {n} account(s)")
    audit.record(db, f"{ann.kind}.published", actor=a.user, entity="announcement", entity_id=ann.id, department_id=ann.department_id,
                 summary=f"{ann.kind.capitalize()} '{ann.title}' to {body.audience} ({n} accounts)", ip=a.ip)
    return ann


@router.post("/announcements", status_code=201)
async def post_announcement(body: AnnouncementIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "comms.announce", request)
    ann = await create_announcement(db, a, body)
    await db.commit()
    return dump(ann)


@router.get("/announcements")
async def list_announcements(include_old: bool = False, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    t = now()
    rows = (await db.execute(select(Announcement).order_by(Announcement.created_at.desc()).limit(200))).scalars().all()
    acks = {k.announcement_id: k for k in (await db.execute(select(AnnouncementAck).where(AnnouncementAck.user_id == user.id))).scalars()}
    out = []
    for ann in rows:
        if not await _visible(db, user, ann):
            continue
        live = not ann.withdrawn and (ann.expires_at is None or _utc(ann.expires_at) > t)
        if not live and not include_old:
            continue
        k = acks.get(ann.id)
        if k is None:
            await cs.insert_ignore(db, AnnouncementAck, announcement_id=ann.id, user_id=user.id, read_at=t)
            k = (await db.execute(select(AnnouncementAck).where(AnnouncementAck.announcement_id == ann.id, AnnouncementAck.user_id == user.id))).scalar_one()
        elif k.read_at is None:
            k.read_at = t
        out.append({**dump(ann), "live": live, "acknowledged": bool(k.ack_at)})
    await db.commit()
    return out


@router.post("/announcements/{aid}/ack")
async def ack(aid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    ann = await db.get(Announcement, aid)
    if ann is None or not await _visible(db, user, ann):
        raise HTTPException(404, "Announcement not found.")
    k = (await db.execute(select(AnnouncementAck).where(AnnouncementAck.announcement_id == aid, AnnouncementAck.user_id == user.id))).scalar_one_or_none()
    if k is None:
        await cs.insert_ignore(db, AnnouncementAck, announcement_id=aid, user_id=user.id, read_at=now())
        k = (await db.execute(select(AnnouncementAck).where(AnnouncementAck.announcement_id == aid, AnnouncementAck.user_id == user.id))).scalar_one()
    if not k.ack_at:
        k.ack_at = now()
        cs.log(db, "ack", user_id=user.id, announcement_id=aid)
    await db.commit()
    return {"acknowledged": True}


@router.post("/announcements/{aid}/withdraw")
async def withdraw(aid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "comms.announce", request)
    ann = await db.get(Announcement, aid)
    if ann is None:
        raise HTTPException(404, "Announcement not found.")
    a.check(ann.department_id)
    ann.withdrawn = True
    audit.record(db, f"{ann.kind}.withdrawn", actor=user, entity="announcement", entity_id=aid, department_id=ann.department_id,
                 summary=f"{ann.kind.capitalize()} '{ann.title}' withdrawn", ip=a.ip)
    await db.commit()
    return dump(ann)


@router.get("/announcements/{aid}/acks")
async def ack_status(aid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Who has read and acknowledged (alert follow-up)."""
    a = await need(db, user, "comms.monitor", request)
    ann = await db.get(Announcement, aid)
    if ann is None:
        raise HTTPException(404, "Announcement not found.")
    a.check(ann.department_id)
    ids = await audience_ids(db, ann)
    acks = {k.user_id: k for k in (await db.execute(select(AnnouncementAck).where(AnnouncementAck.announcement_id == aid))).scalars()}
    names = dict((await db.execute(select(User.id, User.username).where(User.id.in_(ids or [-1])))).all())
    rows = [{"user": names[i], "read": bool(acks.get(i) and acks[i].read_at), "acknowledged": bool(acks.get(i) and acks[i].ack_at)} for i in ids]
    return {"announcement": dump(ann), "audience": len(ids), "read": sum(r["read"] for r in rows), "acknowledged": sum(r["acknowledged"] for r in rows),
            "pending": [r["user"] for r in rows if not r["acknowledged"]] if ann.require_ack else [], "rows": rows}


class AlertIn(BaseModel):
    message: str = Field(min_length=3, max_length=2000)


@router.post("/emergency/incidents/{iid}/alert", status_code=201)
async def incident_alert(iid: int, body: AlertIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Emergency alert for a (fictional exercise) incident to its department, or to everyone when it has none."""
    a = await need(db, user, "emergency.manage", request)
    inc = await db.get(EmergencyIncident, iid)
    if inc is None:
        raise HTTPException(404, "Incident not found.")
    a.check(inc.department_id)
    if inc.status == "closed":
        raise HTTPException(409, "The incident is closed.")
    ann = await create_announcement(db, Access(user, "emergency.manage", None if inc.department_id is None else a.depts, a.ip), AnnouncementIn(
        kind="alert", title=f"{inc.code}: {inc.title}"[:120], body=body.message + " (Exercise: fictional incident.)" if inc.exercise else body.message,
        audience="department" if inc.department_id else "all", department_id=inc.department_id, ref_type="emergency_incident", ref_id=inc.id))
    await db.commit()
    return dump(ann)


# ---- messages ------------------------------------------------------------------------------------------------------------------
class MessageIn(BaseModel):
    kind: str = Field(default="direct", pattern="^(direct|department|request)$")
    to_user_id: int | None = None
    to_personnel_id: int | None = None
    to_department_id: int | None = None
    subject: str = Field(default="", max_length=120)
    body: str = Field(min_length=1, max_length=4000)
    thread_id: int | None = None
    ref_type: str | None = None
    ref_id: int | None = None


async def _participant(db, user, root_id) -> Message:
    root = await db.get(Message, root_id)
    if root is None:
        raise HTTPException(404, "Conversation not found.")
    ids = [root.id] + list((await db.execute(select(Message.id).where(Message.thread_id == root.id))).scalars())
    mine = (await db.execute(select(func.count()).select_from(Message).where(Message.id.in_(ids), Message.sender_id == user.id))).scalar_one()
    got = (await db.execute(select(func.count()).select_from(MessageDelivery).where(MessageDelivery.message_id.in_(ids), MessageDelivery.user_id == user.id,
                                                                                   MessageDelivery.status != "queued"))).scalar_one()
    if not mine and not got:
        raise HTTPException(404, "Conversation not found.")
    return root


@router.post("/messages", status_code=201)
async def send(body: MessageIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    can_send = await access(db, user, "comms.send", request)
    ip = request.client.host if request.client else ""
    if body.thread_id is not None:              # a reply: participants of the conversation, permission not needed
        root = await _participant(db, user, body.thread_id)
        senders = set((await db.execute(select(Message.sender_id).where(or_(Message.id == root.id, Message.thread_id == root.id)))).scalars())
        recips = set((await db.execute(select(MessageDelivery.user_id).where(MessageDelivery.message_id.in_(
            select(Message.id).where(or_(Message.id == root.id, Message.thread_id == root.id)))))).scalars())
        to = sorted((senders | recips) - {user.id, None})
        msg = Message(thread_id=root.id, kind=root.kind, sender_id=user.id, recipient_user_id=root.recipient_user_id, recipient_department_id=root.recipient_department_id,
                      subject=("Re: " + root.subject)[:120] if not root.subject.startswith("Re: ") else root.subject, body=body.body, ref_type=root.ref_type, ref_id=root.ref_id)
        if root.kind == "request" and root.request_status == "open" and user.id != root.sender_id:
            root.request_status = "answered"
    else:
        if can_send is None:
            raise HTTPException(403, "Your role can reply to messages but not start them.")
        if not body.subject.strip():
            raise HTTPException(422, "Give the message a subject.")
        await check_ref(db, user, body.ref_type, body.ref_id)
        target = [x for x in (body.to_user_id, body.to_personnel_id, body.to_department_id) if x is not None]
        if len(target) != 1:
            raise HTTPException(422, "Send to one person, one member of personnel or one department.")
        if body.to_personnel_id is not None:
            p = await db.get(Personnel, body.to_personnel_id)
            if p is None:
                raise HTTPException(404, "Person not found.")
            if p.user_id is None:
                raise HTTPException(409, f"{p.full_name} has no account to receive messages.")
            body.to_user_id = p.user_id
        if body.to_user_id is not None:
            u = await db.get(User, body.to_user_id)
            if u is None or not u.active:
                raise HTTPException(404, "Recipient not found.")
            if body.kind == "department":
                raise HTTPException(422, "A department message goes to a department.")
            to = [u.id]
        else:
            if await db.get(Department, body.to_department_id) is None:
                raise HTTPException(404, "Department not found.")
            ids = await subtree(db, body.to_department_id)
            to = [i for i in (await db.execute(select(User.id).where(User.active, User.department_id.in_(ids)))).scalars() if i != user.id]
            if not to:
                raise HTTPException(409, "Nobody in that department has an account.")
        if user.id in to:
            raise HTTPException(422, "You cannot message yourself.")
        msg = Message(kind=body.kind, sender_id=user.id, recipient_user_id=body.to_user_id, recipient_department_id=body.to_department_id, subject=body.subject,
                      body=body.body, ref_type=body.ref_type, ref_id=body.ref_id, request_status="open" if body.kind == "request" else None)
    if not to:
        raise HTTPException(409, "Nobody else is in this conversation.")
    db.add(msg)
    await db.flush()
    counts = await cs.deliver(db, msg, to)
    # metadata only: the message text stays out of the audit log
    audit.record(db, "message.sent", actor=user, entity="message", entity_id=msg.id, department_id=msg.recipient_department_id,
                 summary=f"{msg.kind.capitalize()} message to {len(to)} recipient(s): {counts['delivered']} delivered, {counts['queued']} queued", ip=ip)
    await db.commit()
    return {**dump(msg), "delivery": counts}


def _msg_out(m: Message, d: MessageDelivery | None, names: dict) -> dict:
    return {"id": m.id, "thread_id": m.thread_id or m.id, "kind": m.kind, "from": names.get(m.sender_id, "-"), "subject": m.subject, "sent_at": dump(m)["sent_at"],
            "ref_type": m.ref_type, "ref_id": m.ref_id, "request_status": m.request_status,
            **({"status": d.status, "delivered_at": dump(d)["delivered_at"], "read_at": dump(d)["read_at"], "delayed": cs.delayed(d, m.sent_at)} if d else {})}


async def _names(db, ids) -> dict:
    return dict((await db.execute(select(User.id, User.username).where(User.id.in_(list(ids) or [-1])))).all())


@router.get("/messages/inbox")
async def inbox(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await cs.process(db, [user.id])
    rows = (await db.execute(select(Message, MessageDelivery).join(MessageDelivery, MessageDelivery.message_id == Message.id)
                             .where(MessageDelivery.user_id == user.id, MessageDelivery.status != "queued").order_by(Message.sent_at.desc()).limit(200))).all()
    names = await _names(db, {m.sender_id for m, _ in rows})
    await db.commit()
    return {"unread": sum(d.status == "delivered" for _, d in rows), "messages": [_msg_out(m, d, names) for m, d in rows]}


@router.get("/messages/sent")
async def sent(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Delivery and read status of the messages this account sent."""
    msgs = (await db.execute(select(Message).where(Message.sender_id == user.id).order_by(Message.sent_at.desc()).limit(100))).scalars().all()
    ds = (await db.execute(select(MessageDelivery).where(MessageDelivery.message_id.in_([m.id for m in msgs] or [-1])))).scalars().all()
    names = await _names(db, {d.user_id for d in ds})
    out = []
    for m in msgs:
        mine = [d for d in ds if d.message_id == m.id]
        out.append({**_msg_out(m, None, {}), "recipients": [{"user": names.get(d.user_id), "status": d.status, "delivered_at": dump(d)["delivered_at"], "read_at": dump(d)["read_at"],
                                                             "delayed": cs.delayed(d, m.sent_at)} for d in mine],
                    "counts": {s: sum(d.status == s for d in mine) for s in ("queued", "delivered", "read")}})
    return out


@router.get("/messages/{mid}")
async def read_message(mid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """The conversation, as far as this account may see it; marks delivered messages as read."""
    m = await db.get(Message, mid)
    if m is None:
        raise HTTPException(404, "Message not found.")
    root = await _participant(db, user, m.thread_id or m.id)
    thread = (await db.execute(select(Message).where(or_(Message.id == root.id, Message.thread_id == root.id)).order_by(Message.sent_at, Message.id))).scalars().all()
    mine = {d.message_id: d for d in (await db.execute(select(MessageDelivery).where(MessageDelivery.user_id == user.id,
                                                                                    MessageDelivery.message_id.in_([x.id for x in thread])))).scalars()}
    names = await _names(db, {x.sender_id for x in thread})
    out, t = [], now()
    for x in thread:
        d = mine.get(x.id)
        if x.sender_id != user.id and (d is None or d.status == "queued"):
            continue                          # not delivered to this account (yet)
        if d is not None and d.status == "delivered":
            d.status, d.read_at = "read", t
            cs.log(db, "read", user_id=user.id, message_id=x.id)
        out.append({**_msg_out(x, d, names), "body": x.body, "mine": x.sender_id == user.id})
    await db.commit()
    return {"subject": root.subject, "kind": root.kind, "request_status": root.request_status, "ref_type": root.ref_type, "ref_id": root.ref_id, "messages": out}


class RequestStatusIn(BaseModel):
    status: str = Field(pattern="^(answered|closed|open)$")


@router.post("/messages/{mid}/request-status")
async def request_status(mid: int, body: RequestStatusIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    m = await db.get(Message, mid)
    if m is None:
        raise HTTPException(404, "Message not found.")
    root = await _participant(db, user, m.thread_id or m.id)
    if root.kind != "request":
        raise HTTPException(422, "Only general requests have a status.")
    root.request_status = body.status
    audit.record(db, "request.status", actor=user, entity="message", entity_id=root.id, summary=f"Request #{root.id} {body.status}")
    await db.commit()
    return {"id": root.id, "request_status": root.request_status}


@router.get("/comms/directory")
async def directory(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Who can be messaged or given work: active accounts (name, role, department only)."""
    g = await grants(db, user)
    if not {"comms.send", "tasks.manage", "incidents.manage", "comms.simulate"} & set(g):
        raise HTTPException(403, "Your role can reply to messages but not start them.")
    rows = (await db.execute(select(User).where(User.active).order_by(User.username))).scalars().all()
    return [{"id": u.id, "username": u.username, "display_name": u.display_name, "role": u.role, "department_id": u.department_id} for u in rows if u.id != user.id]


# ---- communication status and simulation -------------------------------------------------------------------------------------
class SimulateIn(BaseModel):
    user_ids: list[int] = Field(default_factory=list, max_length=500)
    department_id: int | None = None
    state: str = Field(pattern="^(online|degraded|offline)$")
    delay_s: int = Field(default=0, ge=0, le=86400)
    reason: str = Field(default="", max_length=200)


@router.post("/comms/simulate")
async def simulate(body: SimulateIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Disconnected-device simulation for training: sets the device state of accounts (or a whole department)."""
    a = await need(db, user, "comms.simulate", request)
    ids = list(body.user_ids)
    if body.department_id is not None:
        a.check(body.department_id)
        ids += list((await db.execute(select(User.id).where(User.department_id.in_(await subtree(db, body.department_id) or [-1])))).scalars())
    if not ids:
        raise HTTPException(422, "Choose accounts or a department.")
    if body.state == "degraded" and body.delay_s <= 0:
        raise HTTPException(422, "A degraded link needs a delay in seconds.")
    delivered = 0
    for uid in dict.fromkeys(ids):
        u = await db.get(User, uid)
        if u is None:
            raise HTTPException(404, f"Account {uid} not found.")
        a.check(u.department_id)
        delivered += await cs.set_state(db, uid, body.state, body.delay_s, body.reason, user.id)
    audit.record(db, "comms.simulated", actor=user, entity="comm_status", department_id=body.department_id,
                 summary=f"{len(set(ids))} device(s) set {body.state}" + (f" ({body.delay_s} s delay)" if body.state == "degraded" else "") + f"; {delivered} queued delivered", ip=a.ip)
    await db.commit()
    return {"accounts": len(set(ids)), "state": body.state, "delivered": delivered}


@router.post("/comms/process")
async def process_all(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await need(db, user, "comms.monitor", request)
    n = await cs.process(db)
    await db.commit()
    return {"delivered": n}


@router.get("/comms/me")
async def my_status(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    st = await cs.state_of(db, user.id)
    return {"state": st.state if st else "online", "delay_s": st.delay_s if st else 0, "reason": st.reason if st else "", "since": dump(st)["since"] if st else None}


@router.get("/comms/status")
async def comm_status(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "comms.monitor", request)
    await cs.process(db)
    users = (await db.execute(a.where(select(User).where(User.active), User.department_id).order_by(User.username))).scalars().all()
    states = {s.user_id: s for s in (await db.execute(select(CommStatus))).scalars()}
    q = dict((await db.execute(select(MessageDelivery.user_id, func.count()).where(MessageDelivery.status == "queued").group_by(MessageDelivery.user_id))).all())
    rows = []
    for u in users:
        s = states.get(u.id)
        rows.append({"user_id": u.id, "user": u.username, "role": u.role, "state": s.state if s else "online", "delay_s": s.delay_s if s else 0,
                     "reason": s.reason if s else "", "since": dump(s)["since"] if s else None, "queued": q.get(u.id, 0)})
    sent_since = now() - timedelta(days=1)
    recent = (await db.execute(select(Message.sent_at, MessageDelivery).join(MessageDelivery, MessageDelivery.message_id == Message.id).where(Message.sent_at >= sent_since))).all()
    await db.commit()
    return {"accounts": rows, "counts": {k: sum(r["state"] == k for r in rows) for k in ("online", "degraded", "offline")},
            "deliveries_24h": {"total": len(recent), "queued": sum(d.status == "queued" for _, d in recent), "read": sum(d.status == "read" for _, d in recent),
                               "delayed": sum(cs.delayed(d, t) for t, d in recent)},
            "explanation": f"Online: delivered at once. Degraded: delivered after the delay. Offline: queued until recovery. Delayed: more than {cs.DELAYED_S} s from sending to delivery."}


@router.get("/comms/events")
async def comm_events(request: Request, user_id: int | None = None, kind: str | None = Query(None, max_length=12), limit: int = Query(200, ge=1, le=1000),
                      user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await need(db, user, "comms.monitor", request)
    q = select(CommEvent).order_by(CommEvent.id.desc()).limit(limit)
    if user_id is not None:
        q = q.where(CommEvent.user_id == user_id)
    if kind:
        q = q.where(CommEvent.kind == kind)
    rows = (await db.execute(q)).scalars().all()
    names = await _names(db, {r.user_id for r in rows})
    return [{"id": r.id, "at": dump(r)["at"], "kind": r.kind, "user": names.get(r.user_id), "message_id": r.message_id, "announcement_id": r.announcement_id, "detail": r.detail}
            for r in rows]


# ---- notifications and summary ---------------------------------------------------------------------------------------------------
@router.get("/notifications")
async def notifications(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await cs.refresh_notifications(db, user)
    await db.flush()
    rows = (await db.execute(select(Notification).where(Notification.user_id == user.id).order_by(Notification.id.desc()).limit(100))).scalars().all()
    await db.commit()
    return {"unread": sum(r.read_at is None for r in rows), "items": [dump(r) for r in rows]}


class ReadIn(BaseModel):
    ids: list[int] = Field(default_factory=list, max_length=500)
    all: bool = False


@router.post("/notifications/read")
async def notifications_read(body: ReadIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    q = select(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None))
    if not body.all:
        q = q.where(Notification.id.in_(body.ids or [-1]))
    n = 0
    for r in (await db.execute(q)).scalars():
        r.read_at = now()
        n += 1
    await db.commit()
    return {"read": n}


@router.get("/comms/summary")
async def summary(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """For the dashboard header: unread messages and notifications, alerts waiting for acknowledgement, my tasks."""
    await cs.process(db, [user.id])
    await cs.refresh_notifications(db, user)
    await db.flush()
    unread = (await db.execute(select(func.count()).select_from(MessageDelivery).where(MessageDelivery.user_id == user.id, MessageDelivery.status == "delivered"))).scalar_one()
    notes = (await db.execute(select(func.count()).select_from(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None)))).scalar_one()
    t = now()
    alerts = []
    for ann in (await db.execute(select(Announcement).where(Announcement.require_ack, ~Announcement.withdrawn).order_by(Announcement.created_at.desc()).limit(50))).scalars():
        if (ann.expires_at is None or _utc(ann.expires_at) > t) and await _visible(db, user, ann):
            k = (await db.execute(select(AnnouncementAck).where(AnnouncementAck.announcement_id == ann.id, AnnouncementAck.user_id == user.id))).scalar_one_or_none()
            if not (k and k.ack_at):
                alerts.append({"id": ann.id, "title": ann.title, "body": ann.body, "priority": ann.priority, "created_at": dump(ann)["created_at"]})
    tasks = (await db.execute(select(Task).where(Task.assignee_id == user.id, Task.status.in_(("open", "in_progress"))))).scalars().all()
    st = await cs.state_of(db, user.id)
    await db.commit()
    return {"unread_messages": unread, "unread_notifications": notes, "alerts": alerts, "open_tasks": len(tasks),
            "overdue_tasks": sum(1 for x in tasks if x.due_at and _utc(x.due_at) < t), "device": st.state if st else "online"}


# ---- tasks -----------------------------------------------------------------------------------------------------------------------
def _task_out(x: Task, names: dict) -> dict:
    t = now()
    return {**dump(x), "assignee": names.get(x.assignee_id), "created_by_name": names.get(x.created_by), "verified_by_name": names.get(x.verified_by),
            "overdue": bool(x.due_at and _utc(x.due_at) < t and x.status in ("open", "in_progress"))}


async def _task(db, user, tid, manage_ok=True) -> tuple[Task, Access | None]:
    x = await db.get(Task, tid)
    if x is None:
        raise HTTPException(404, "Task not found.")
    a = await access(db, user, "tasks.manage")
    if x.assignee_id != user.id and x.created_by != user.id and not (a and a.allows(x.department_id)):
        raise HTTPException(404, "Task not found.")
    return x, a


def _hist(x: Task, user, note=""):
    x.history = list(x.history or []) + [{"at": now().isoformat(), "by": user.username, "status": x.status, "progress": x.progress, "note": note[:300]}]


class TaskIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    description: str = Field(default="", max_length=4000)
    assignee_id: int
    priority: str = Field(default="normal", pattern="^(low|normal|high|urgent)$")
    due_at: datetime | None = None
    department_id: int | None = None
    ref_type: str | None = None
    ref_id: int | None = None


async def create_task(db, a: Access, body: TaskIn, ip="") -> Task:
    u = await db.get(User, body.assignee_id)
    if u is None or not u.active:
        raise HTTPException(404, "Assignee not found.")
    dept = body.department_id if body.department_id is not None else u.department_id
    a.check(dept)
    await check_ref(db, a.user, body.ref_type, body.ref_id)
    n = (await db.execute(select(func.count(Task.id)))).scalar_one() + 1
    x = Task(code=f"T-{n:04d}", **{**body.model_dump(), "department_id": dept}, created_by=a.user.id)
    _hist(x, a.user, "created")
    db.add(x)
    await db.flush()
    cs.notify(db, u.id, "task.assigned", f"Task {x.code}: {x.title}", f"Priority {x.priority}" + (f", due {_utc(x.due_at).strftime('%Y-%m-%d %H:%M')} UTC" if x.due_at else ""), "task", x.id)
    audit.record(db, "task.created", actor=a.user, entity="task", entity_id=x.id, after=dump(x), department_id=dept, summary=f"Task {x.code} assigned to {u.username}", ip=ip)
    return x


@router.post("/tasks", status_code=201)
async def post_task(body: TaskIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "tasks.manage", request)
    x = await create_task(db, a, body, a.ip)
    await db.commit()
    return _task_out(x, await _names(db, {x.assignee_id, x.created_by}))


@router.get("/tasks")
async def list_tasks(scope: str = Query("mine", pattern="^(mine|created|department)$"), status: str | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    q = select(Task).order_by(Task.due_at.is_(None), Task.due_at, Task.id.desc()).limit(300)
    if scope == "mine":
        q = q.where(Task.assignee_id == user.id)
    elif scope == "created":
        q = q.where(Task.created_by == user.id)
    else:
        a = await access(db, user, "tasks.manage")
        if a is None:
            raise HTTPException(403, "You do not have permission to see department tasks.")
        q = a.where(q, Task.department_id)
    if status:
        q = q.where(Task.status == status)
    rows = (await db.execute(q)).scalars().all()
    names = await _names(db, {r.assignee_id for r in rows} | {r.created_by for r in rows} | {r.verified_by for r in rows})
    return [_task_out(r, names) for r in rows]


class ProgressIn(BaseModel):
    progress: int = Field(ge=0, le=100)
    note: str = Field(default="", max_length=300)
    done: bool = False


@router.post("/tasks/{tid}/progress")
async def task_progress(tid: int, body: ProgressIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x, a = await _task(db, user, tid)
    if x.assignee_id != user.id:
        raise HTTPException(403, "Only the assignee reports progress.")
    if x.status not in ("open", "in_progress"):
        raise HTTPException(409, f"The task is {x.status}.")
    if body.done and len(body.note.strip()) < 3:
        raise HTTPException(422, "Say what was done.")
    before = dump(x)
    x.progress = 100 if body.done else body.progress
    x.status = "done" if body.done else "in_progress"
    if body.done:
        x.completed_at, x.completion_note = now(), body.note
        if x.created_by and x.created_by != user.id:
            cs.notify(db, x.created_by, "task.done", f"Task {x.code} done: waiting for verification", body.note, "task", x.id)
    _hist(x, user, body.note)
    audit.record(db, "task.done" if body.done else "task.progress", actor=user, entity="task", entity_id=x.id, before=before, after=dump(x), department_id=x.department_id,
                 summary=f"Task {x.code}: {x.progress}%" + (" done" if body.done else ""), ip=request.client.host if request.client else "")
    await db.commit()
    return _task_out(x, await _names(db, {x.assignee_id, x.created_by}))


class VerifyIn(BaseModel):
    decision: str = Field(pattern="^(verify|return)$")
    note: str = Field(default="", max_length=300)


@router.post("/tasks/{tid}/verify")
async def task_verify(tid: int, body: VerifyIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Completion verification by someone other than the assignee."""
    a = await need(db, user, "tasks.manage", request)
    x, _ = await _task(db, user, tid)
    a.check(x.department_id)
    if x.status != "done":
        raise HTTPException(409, "Only a task marked done can be verified.")
    if x.assignee_id == user.id:
        raise HTTPException(403, "Completion is verified by someone other than the assignee.")
    if body.decision == "return" and len(body.note.strip()) < 3:
        raise HTTPException(422, "Say what is still needed.")
    before = dump(x)
    if body.decision == "verify":
        x.status, x.verified_by, x.verified_at = "verified", user.id, now()
    else:
        x.status, x.progress, x.completed_at = "in_progress", min(x.progress, 90), None
        cs.notify(db, x.assignee_id, "task.returned", f"Task {x.code} returned", body.note, "task", x.id)
    _hist(x, user, body.note or body.decision)
    audit.record(db, f"task.{'verified' if body.decision == 'verify' else 'returned'}", actor=user, entity="task", entity_id=x.id, before=before, after=dump(x),
                 department_id=x.department_id, summary=f"Task {x.code} {'verified' if body.decision == 'verify' else 'returned'}", ip=a.ip)
    await db.commit()
    return _task_out(x, await _names(db, {x.assignee_id, x.created_by, x.verified_by}))


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)
    assignee_id: int | None = None


@router.post("/tasks/{tid}/cancel")
async def task_cancel(tid: int, body: ReasonIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "tasks.manage", request)
    x, _ = await _task(db, user, tid)
    a.check(x.department_id)
    if x.status in ("verified", "cancelled"):
        raise HTTPException(409, f"The task is {x.status}.")
    x.status = "cancelled"
    _hist(x, user, body.reason)
    audit.record(db, "task.cancelled", actor=user, entity="task", entity_id=x.id, department_id=x.department_id, summary=f"Task {x.code} cancelled: {body.reason}", ip=a.ip)
    await db.commit()
    return _task_out(x, await _names(db, {x.assignee_id}))


@router.post("/tasks/{tid}/reassign")
async def task_reassign(tid: int, body: ReasonIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "tasks.manage", request)
    x, _ = await _task(db, user, tid)
    a.check(x.department_id)
    u = await db.get(User, body.assignee_id or 0)
    if u is None or not u.active:
        raise HTTPException(404, "Assignee not found.")
    if x.status not in ("open", "in_progress"):
        raise HTTPException(409, f"The task is {x.status}.")
    x.assignee_id = u.id
    _hist(x, user, f"reassigned to {u.username}: {body.reason}")
    cs.notify(db, u.id, "task.assigned", f"Task {x.code}: {x.title}", body.reason, "task", x.id)
    audit.record(db, "task.reassigned", actor=user, entity="task", entity_id=x.id, department_id=x.department_id, summary=f"Task {x.code} reassigned to {u.username}", ip=a.ip)
    await db.commit()
    return _task_out(x, await _names(db, {x.assignee_id}))


# ---- incident reports ----------------------------------------------------------------------------------------------------------
CATEGORIES = {"safety": "Safety hazard", "equipment": "Equipment", "facility": "Facility", "environment": "Environment", "conduct": "Conduct", "welfare": "Welfare", "other": "Other"}
CONFIDENTIAL = {"conduct", "welfare"}


async def _ir_access(db, user, x: IncidentReport) -> tuple[bool, bool]:
    """(can see, can see details)."""
    m = await access(db, user, "incidents.manage")
    if m and m.allows(x.department_id):
        return True, True
    if user.id in (x.reported_by, x.assigned_to):
        return True, True
    r = await access(db, user, "incidents.read")
    if r and r.allows(x.department_id):
        return True, not x.confidential
    return False, False


def _ir_out(x: IncidentReport, details: bool, names: dict) -> dict:
    d = dump(x)
    if not details:
        d["description"] = d["resolution"] = audit.PROTECTED
        d["location"] = audit.PROTECTED
    return {**d, "category_label": CATEGORIES[x.category], "reported_by_name": names.get(x.reported_by), "assigned_to_name": names.get(x.assigned_to)}


async def _ir(db, user, iid) -> tuple[IncidentReport, bool]:
    x = await db.get(IncidentReport, iid)
    if x is None:
        raise HTTPException(404, "Report not found.")
    see, details = await _ir_access(db, user, x)
    if not see:
        raise HTTPException(404, "Report not found.")
    return x, details


class ReportIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    description: str = Field(min_length=10, max_length=4000)
    category: str = Field(pattern="^(" + "|".join(CATEGORIES) + ")$")
    location: str = Field(default="", max_length=120)
    occurred_at: datetime | None = None
    confidential: bool = False


@router.post("/incident-reports", status_code=201)
async def submit_report(body: ReportIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Any account can report an incident (hazards, faults, facilities, conduct, welfare)."""
    n = (await db.execute(select(func.count(IncidentReport.id)))).scalar_one() + 1
    x = IncidentReport(code=f"IR-{n:04d}", **{**body.model_dump(), "occurred_at": body.occurred_at or now()}, reported_by=user.id, department_id=user.department_id)
    x.confidential = body.confidential or body.category in CONFIDENTIAL
    db.add(x)
    await db.flush()
    audit.record(db, "incident_report.submitted", actor=user, entity="incident_report", entity_id=x.id, department_id=x.department_id,
                 summary=f"Incident report {x.code} submitted ({x.category}{', confidential' if x.confidential else ''})", ip=request.client.host if request.client else "")
    await db.commit()
    return _ir_out(x, True, {user.id: user.username})


@router.get("/incident-reports")
async def list_reports(scope: str = Query("all", pattern="^(all|mine|assigned)$"), status: str | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    q = select(IncidentReport).order_by(IncidentReport.reported_at.desc()).limit(300)
    if scope == "mine":
        q = q.where(IncidentReport.reported_by == user.id)
    elif scope == "assigned":
        q = q.where(IncidentReport.assigned_to == user.id)
    if status:
        q = q.where(IncidentReport.status == status)
    out = []
    rows = (await db.execute(q)).scalars().all()
    names = await _names(db, {r.reported_by for r in rows} | {r.assigned_to for r in rows})
    for x in rows:
        see, details = await _ir_access(db, user, x)
        if see:
            out.append(_ir_out(x, details, names))
    return out


@router.get("/incident-reports/{iid}")
async def get_report(iid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x, details = await _ir(db, user, iid)
    return _ir_out(x, details, await _names(db, {x.reported_by, x.assigned_to, x.approved_by}))


async def _ir_manage(db, user, request, iid) -> tuple[IncidentReport, Access]:
    a = await need(db, user, "incidents.manage", request)
    x = await db.get(IncidentReport, iid)
    if x is None:
        raise HTTPException(404, "Report not found.")
    a.check(x.department_id)
    return x, a


def _ir_audit(db, user, x, action, summary, ip, before=None):
    audit.record(db, f"incident_report.{action}", actor=user, entity="incident_report", entity_id=x.id, department_id=x.department_id,
                 before=before, after=dump(x) if before is not None else None, summary=f"{x.code} {summary}", ip=ip, protect=x.confidential)


class ClassifyIn(BaseModel):
    category: str = Field(pattern="^(" + "|".join(CATEGORIES) + ")$")
    severity: str = Field(pattern="^(low|medium|high)$")
    note: str = Field(default="", max_length=300)
    reject: bool = False


@router.post("/incident-reports/{iid}/classify")
async def classify(iid: int, body: ClassifyIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x, a = await _ir_manage(db, user, request, iid)
    if x.status != "submitted":
        raise HTTPException(409, f"The report is {x.status}.")
    if body.reject and len(body.note.strip()) < 3:
        raise HTTPException(422, "Say why the report is not taken forward (for example a duplicate).")
    x.category, x.severity, x.classified_by, x.review_note = body.category, body.severity, user.id, body.note
    x.confidential = x.confidential or body.category in CONFIDENTIAL
    x.status = "rejected" if body.reject else "classified"
    if x.reported_by and body.reject:
        cs.notify(db, x.reported_by, "incident_report.rejected", f"Your report {x.code} was closed without action", body.note, "incident_report", x.id)
    _ir_audit(db, user, x, x.status, f"{x.status}: {x.category}, {x.severity}", a.ip)
    await db.commit()
    return _ir_out(x, True, {})


class AssignIn(BaseModel):
    assigned_to: int
    due_at: datetime | None = None
    create_task: bool = True


@router.post("/incident-reports/{iid}/assign")
async def assign(iid: int, body: AssignIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x, a = await _ir_manage(db, user, request, iid)
    if x.status not in ("classified", "assigned"):
        raise HTTPException(409, "Classify the report first." if x.status == "submitted" else f"The report is {x.status}.")
    u = await db.get(User, body.assigned_to)
    if u is None or not u.active:
        raise HTTPException(404, "Account not found.")
    if u.id == x.reported_by:
        raise HTTPException(422, "Assign the report to someone other than the reporter.")
    x.assigned_to, x.status = u.id, "assigned"
    if body.create_task:
        ta = await access(db, user, "tasks.manage") or a
        t = await create_task(db, Access(user, "tasks.manage", ta.depts, a.ip), TaskIn(
            title=f"Resolve {x.code}: {x.title}"[:120], description="Incident report (details in the report).", assignee_id=u.id,
            priority={"high": "urgent", "medium": "high"}.get(x.severity, "normal"), due_at=body.due_at, department_id=x.department_id,
            ref_type="incident_report", ref_id=x.id), a.ip)
        x.task_id = t.id
    else:
        cs.notify(db, u.id, "incident_report.assigned", f"Incident report {x.code} assigned to you", x.title, "incident_report", x.id)
    _ir_audit(db, user, x, "assigned", f"assigned to {u.username}", a.ip)
    await db.commit()
    return _ir_out(x, True, {u.id: u.username})


class ResolveIn(BaseModel):
    resolution: str = Field(min_length=5, max_length=4000)


@router.post("/incident-reports/{iid}/resolve")
async def resolve(iid: int, body: ResolveIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x = await db.get(IncidentReport, iid)
    if x is None:
        raise HTTPException(404, "Report not found.")
    m = await access(db, user, "incidents.manage")
    if user.id != x.assigned_to and not (m and m.allows(x.department_id)):
        raise HTTPException(403, "Only the person assigned or an incident manager records the resolution.")
    if x.status != "assigned":
        raise HTTPException(409, f"The report is {x.status}.")
    x.resolution, x.resolved_at, x.status = body.resolution, now(), "resolved"
    if x.task_id:
        t = await db.get(Task, x.task_id)
        if t and t.status in ("open", "in_progress"):
            t.status, t.progress, t.completed_at, t.completion_note = "done", 100, now(), "Resolution recorded on the report"
            _hist(t, user, "resolution recorded")
    _ir_audit(db, user, x, "resolved", "resolution recorded", request.client.host if request.client else "")
    await db.commit()
    return _ir_out(x, True, {})


class DecisionIn(BaseModel):
    decision: str = Field(pattern="^(approve|return)$")
    note: str = Field(default="", max_length=300)


@router.post("/incident-reports/{iid}/approve")
async def approve(iid: int, body: DecisionIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x, a = await _ir_manage(db, user, request, iid)
    if x.status != "resolved":
        raise HTTPException(409, "Only a resolved report is reviewed.")
    if user.id in (x.assigned_to, x.reported_by):
        raise HTTPException(403, "The resolution is reviewed by someone other than the reporter and the person who resolved it.")
    if body.decision == "return" and len(body.note.strip()) < 3:
        raise HTTPException(422, "Say what is still needed.")
    x.review_note = body.note
    if body.decision == "approve":
        x.status, x.approved_by = "approved", user.id
        if x.task_id:
            t = await db.get(Task, x.task_id)
            if t and t.status == "done" and t.assignee_id != user.id:
                t.status, t.verified_by, t.verified_at = "verified", user.id, now()
                _hist(t, user, "verified with the incident resolution")
    else:
        x.status = "assigned"
        if x.assigned_to:
            cs.notify(db, x.assigned_to, "incident_report.returned", f"Incident report {x.code} returned", body.note, "incident_report", x.id)
    _ir_audit(db, user, x, "approved" if body.decision == "approve" else "returned", body.decision + "d" if body.decision == "approve" else "returned", a.ip)
    await db.commit()
    return _ir_out(x, True, {})


@router.post("/incident-reports/{iid}/close")
async def close(iid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x, a = await _ir_manage(db, user, request, iid)
    if x.status != "approved":
        raise HTTPException(409, "Only an approved report is closed.")
    x.status, x.closed_at = "closed", now()
    if x.reported_by:
        cs.notify(db, x.reported_by, "incident_report.closed", f"Your report {x.code} has been resolved", "Thank you for reporting.", "incident_report", x.id)
    _ir_audit(db, user, x, "closed", "closed", a.ip)
    await db.commit()
    return _ir_out(x, True, {})


@router.get("/incident-reports/{iid}/history")
async def report_history(iid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x, _ = await _ir(db, user, iid)
    rows = (await db.execute(select(AuditEntry).where(AuditEntry.entity == "incident_report", AuditEntry.entity_id == str(iid)).order_by(AuditEntry.id))).scalars().all()
    return [{"at": dump(r)["at"], "by": r.actor_name, "action": r.action, "summary": r.summary} for r in rows]
