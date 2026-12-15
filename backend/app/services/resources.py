"""Declarative record resources.

Most platform modules (training, personnel, logistics, engineering, medical, humanitarian, communications) keep
records that need the same handling: a permission to read, a permission to change, optional department scope,
validated input, an audit entry and a domain event for every change, search, filters and paging. A Resource
declares that once; `mount()` turns each into endpoints under /api/r/<name>, and /api/meta/resources describes the
fields so the dashboard can build its tables and forms from the same declaration.

Workflows that are more than "edit a record" (approvals, stock movements, assessment scoring) have their own
endpoints in the module's API file and use `Resource.hooks` or their own code; they never bypass audit.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Any, Awaitable, Callable, Literal, Optional

import csv
import io

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from pydantic import Field as PField
from pydantic import ValidationError, create_model
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.database.session import get_db
from app.models.platform import User
from app.services import audit
from app.services.permissions import Access, access

Kind = Literal["str", "text", "int", "float", "bool", "date", "datetime", "choice", "ref", "json", "list"]


@dataclass
class F:
    """One editable field. `ref` names another resource (its id is stored); choices: {value: label}."""
    name: str
    label: str
    kind: Kind = "str"
    required: bool = False
    default: Any = None
    choices: dict[str, str] | None = None
    ref: str | None = None
    max_len: int = 120
    min: float | None = None
    max: float | None = None
    list_view: bool = True          # shown as a column in the dashboard table
    help: str = ""


@dataclass
class Resource:
    name: str                       # URL segment and dashboard key, plural: "courses"
    entity: str                     # audit entity, singular: "course"
    title: str                      # dashboard heading
    model: type
    read: str                       # permission to list and view
    manage: str                     # permission to create and edit
    fields: list[F]
    module: str = ""                # dashboard group: "Training", "Logistics", ...
    search: list[str] = field(default_factory=list)
    order: list[str] = field(default_factory=lambda: ["id"])   # "-col" for descending
    dept: str | None = None         # department column, if records belong to a department
    via: tuple | None = None        # or (foreign key column, parent model, parent's department column)
    deletable: bool = False
    creatable: bool = True
    editable: bool = True
    label: str = "id"               # field used to name a record (in audit summaries and reference pickers)
    readonly: list[str] = field(default_factory=list)   # extra columns shown but never set through the form
    # hooks(db, access, data, obj_or_None) -> None; may raise HTTPException or adjust data in place
    validate: Callable[..., Awaitable[None]] | None = None
    after: Callable[..., Awaitable[None]] | None = None   # after(db, access, obj, before) once flushed, before commit
    description: str = ""
    private: bool = False           # protected content (medical, welfare, households): audit keeps field names, not values


REGISTRY: dict[str, Resource] = {}


def _cell(v):
    """CSV cell; text starting with = + - @ is prefixed so spreadsheets do not run it as a formula."""
    if v is None:
        return ""
    if isinstance(v, (list, dict)):
        v = str(v)
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v


def register(*resources: Resource):
    for r in resources:
        if r.name in REGISTRY:
            raise ValueError(f"resource {r.name} registered twice")
        REGISTRY[r.name] = r


# ---- serialisation -------------------------------------------------------------------------------------------
def jsonable(v):
    if isinstance(v, datetime):
        return (v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v.astimezone(timezone.utc)).isoformat()
    if isinstance(v, date):
        return v.isoformat()
    return v


def dump(obj) -> dict:
    snap = audit.snapshot(obj)   # every column, JSON-safe, without secrets
    return {k: jsonable(v) for k, v in snap.items()}


# ---- validation models built from the field list -------------------------------------------------------------
def _type(f: F):
    if f.kind in ("str", "text"):
        return str, dict(max_length=f.max_len if f.kind == "str" else 5000, min_length=1 if f.required else 0)
    if f.kind == "int" or f.kind == "ref":
        return int, {k: v for k, v in (("ge", f.min), ("le", f.max)) if v is not None}
    if f.kind == "float":
        return float, {k: v for k, v in (("ge", f.min), ("le", f.max)) if v is not None}
    if f.kind == "bool":
        return bool, {}
    if f.kind == "date":
        return date, {}
    if f.kind == "datetime":
        return datetime, {}
    if f.kind == "choice":
        return Literal[tuple(f.choices)], {}
    if f.kind == "list":
        return list[str], dict(max_length=100)
    return Any, {}   # json: the resource's validate hook checks the shape


def _models(r: Resource):
    create, patch = {}, {}
    for f in r.fields:
        t, kw = _type(f)
        if f.required:
            create[f.name] = (t, PField(**kw))
        else:
            create[f.name] = (Optional[t], PField(default=f.default, **kw))
        patch[f.name] = (Optional[t], PField(default=None, **kw))
    cfg = {"extra": "forbid", "str_strip_whitespace": True}
    return (create_model(f"{r.name}_in", __config__=cfg, **create),
            create_model(f"{r.name}_patch", __config__=cfg, **patch))


def _parse(model, body: dict):
    try:
        return model.model_validate(body)
    except ValidationError as e:
        raise RequestValidationError(e.errors(include_url=False, include_context=False))


def _aware(v):
    if isinstance(v, datetime) and v.tzinfo is None:
        return v.replace(tzinfo=timezone.utc)
    return v


async def check_refs(db: AsyncSession, r: Resource, data: dict):
    for f in r.fields:
        if f.kind == "ref" and data.get(f.name) is not None:
            target = REGISTRY.get(f.ref) if f.ref in REGISTRY else None
            model = target.model if target else _REF_MODELS.get(f.ref)
            if model is None or not await db.get(model, data[f.name]):
                raise HTTPException(404, f"{f.label}: record {data[f.name]} not found.")


_REF_MODELS: dict[str, type] = {}


def ref_model(name: str, model: type):
    """References to tables that are not resources (users, trainees, departments, exercises)."""
    _REF_MODELS[name] = model


# ---- access helpers --------------------------------------------------------------------------------------------
async def need(db: AsyncSession, user: User, permission: str, request: Request) -> Access:
    a = await access(db, user, permission, request)
    if a is None:
        raise HTTPException(403, "You do not have permission to do this.")
    return a


def _name(r: Resource, obj) -> str:
    v = getattr(obj, r.label, None)
    return str(v if v is not None else obj.id)[:80]


async def dept_of(db: AsyncSession, r: Resource, values) -> int | None:
    """The department a record (model instance or dict of values) belongs to, directly or through its parent."""
    get = values.get if isinstance(values, dict) else (lambda k: getattr(values, k, None))
    if r.dept:
        return get(r.dept)
    if r.via:
        fk, parent, col = r.via
        pid = get(fk)
        p = await db.get(parent, pid) if pid is not None else None
        return getattr(p, col) if p is not None else None
    return None


def scope(stmt, r: Resource, a: Access):
    if a.depts is None:
        return stmt
    if r.dept:
        return a.where(stmt, getattr(r.model, r.dept))
    if r.via:
        fk, parent, col = r.via
        return stmt.where(getattr(r.model, fk).in_(select(parent.id).where(getattr(parent, col).in_(a.depts))))
    return stmt


async def get_scoped(db: AsyncSession, r: Resource, a: Access, item_id: int):
    obj = await db.get(r.model, item_id)
    if obj is None:
        raise HTTPException(404, f"{r.entity.replace('_', ' ').capitalize()} not found.")
    if r.dept or r.via:
        a.check(await dept_of(db, r, obj))
    return obj


# ---- endpoints ---------------------------------------------------------------------------------------------------
def mount(router: APIRouter, r: Resource):
    Create, Patch = _models(r)
    cols = {c.key: c for c in r.model.__table__.columns}

    def filtered(request: Request, q: str, a: Access):
        stmt = scope(select(r.model), r, a)
        if q.strip() and r.search:
            like = f"%{q.strip()[:80]}%"
            stmt = stmt.where(or_(*[getattr(r.model, c).ilike(like) for c in r.search]))
        for k, v in request.query_params.items():          # exact-match filters on any declared column
            if k in cols and k not in ("q", "limit", "offset") and v != "":
                col = cols[k]
                py = col.type.python_type if hasattr(col.type, "python_type") else str
                try:
                    val = (v.lower() in ("1", "true", "yes")) if py is bool else py(v)
                except (TypeError, ValueError):
                    raise HTTPException(422, f"Bad filter value for {k}.")
                stmt = stmt.where(col == val)
        for o in r.order:
            c = getattr(r.model, o.lstrip("-"))
            stmt = stmt.order_by(c.desc() if o.startswith("-") else c)
        return stmt

    async def list_items(request: Request, q: str = "", limit: int = 100, offset: int = 0,
                         user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
        a = await need(db, user, r.read, request)
        stmt = filtered(request, q, a)
        total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
        rows = (await db.execute(stmt.limit(max(1, min(limit, 500))).offset(max(0, offset)))).scalars().all()
        return {"items": [dump(x) for x in rows], "total": total}

    async def export_items(request: Request, q: str = "", user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
        """CSV of what the list shows (same search, filters and department scope); at most 5000 rows. Phase 13."""
        a = await need(db, user, r.read, request)
        if r.private:
            raise HTTPException(403, f"{r.title} hold protected information and are not exported.")
        rows = (await db.execute(filtered(request, q, a).limit(5000))).scalars().all()
        names = ["id"] + [f.name for f in r.fields if f.name != "id"]
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(names)
        for x in rows:
            d = dump(x)
            w.writerow([_cell(d.get(n)) for n in names])
        audit.record(db, "records.exported", actor=user, entity=r.entity, summary=f"{len(rows)} {r.title.lower()} exported as CSV", ip=a.ip)
        await db.commit()
        return Response(buf.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="{r.name}.csv"'})

    async def get_item(item_id: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
        a = await need(db, user, r.read, request)
        return dump(await get_scoped(db, r, a, item_id))

    async def create_item(request: Request, body: dict = Body(...), user: User = Depends(current_user),
                          db: AsyncSession = Depends(get_db)):
        a = await need(db, user, r.manage, request)
        data = {k: _aware(v) for k, v in _parse(Create, body).model_dump().items()}
        if r.dept and data.get(r.dept) is None and a.depts is not None:
            data[r.dept] = user.department_id      # department-limited staff create records in their own department
        await check_refs(db, r, data)
        if r.dept or r.via:
            a.check(await dept_of(db, r, data))
        if r.validate:
            await r.validate(db, a, data, None)
        obj = r.model(**data)
        db.add(obj)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(409, f"That {r.entity.replace('_', ' ')} already exists (a unique value is taken).")
        if r.after:
            await r.after(db, a, obj, None)
        audit.record(db, f"{r.entity}.created", actor=user, entity=r.entity, entity_id=obj.id, after=dump(obj),
                     department_id=await dept_of(db, r, obj),
                     summary=f"{r.entity.replace('_', ' ').capitalize()} {_name(r, obj)} created", ip=a.ip, protect=r.private)
        await db.commit()
        await db.refresh(obj)
        return dump(obj)

    async def update_item(item_id: int, request: Request, body: dict = Body(...), user: User = Depends(current_user),
                          db: AsyncSession = Depends(get_db)):
        a = await need(db, user, r.manage, request)
        obj = await get_scoped(db, r, a, item_id)
        p = _parse(Patch, body)
        data = {k: _aware(getattr(p, k)) for k in p.model_fields_set}
        for f in r.fields:
            if f.required and f.name in data and data[f.name] is None:
                raise HTTPException(422, f"{f.label} cannot be empty.")
        await check_refs(db, r, data)
        if (r.dept and r.dept in data) or (r.via and r.via[0] in data):
            a.check(await dept_of(db, r, data))
        if r.validate:
            await r.validate(db, a, data, obj)
        before = dump(obj)
        for k, v in data.items():
            setattr(obj, k, v)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(409, "A unique value is already taken.")
        if r.after:
            await r.after(db, a, obj, before)
        audit.record(db, f"{r.entity}.updated", actor=user, entity=r.entity, entity_id=obj.id, before=before, after=dump(obj),
                     department_id=await dept_of(db, r, obj),
                     summary=f"{r.entity.replace('_', ' ').capitalize()} {_name(r, obj)} updated", ip=a.ip, protect=r.private)
        await db.commit()
        await db.refresh(obj)
        return dump(obj)

    async def delete_item(item_id: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
        a = await need(db, user, r.manage, request)
        obj = await get_scoped(db, r, a, item_id)
        before, dept = dump(obj), await dept_of(db, r, obj)
        await db.delete(obj)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(409, "Other records still refer to this one.")
        audit.record(db, f"{r.entity}.deleted", actor=user, entity=r.entity, entity_id=item_id, before=before,
                     department_id=dept,
                     summary=f"{r.entity.replace('_', ' ').capitalize()} {before.get(r.label, item_id)} deleted", ip=a.ip, protect=r.private)
        await db.commit()

    tag = [r.module or "records"]
    router.add_api_route(f"/r/{r.name}", list_items, methods=["GET"], tags=tag, summary=f"List {r.title.lower()}")
    router.add_api_route(f"/r/{r.name}/export.csv", export_items, methods=["GET"], tags=tag, summary=f"Export {r.title.lower()} (CSV)")
    router.add_api_route(f"/r/{r.name}/{{item_id}}", get_item, methods=["GET"], tags=tag, summary=f"One {r.entity}")
    if r.creatable:
        router.add_api_route(f"/r/{r.name}", create_item, methods=["POST"], status_code=201, tags=tag, summary=f"Create {r.entity}")
    if r.editable:
        router.add_api_route(f"/r/{r.name}/{{item_id}}", update_item, methods=["PATCH"], tags=tag, summary=f"Edit {r.entity}")
    if r.deletable:
        router.add_api_route(f"/r/{r.name}/{{item_id}}", delete_item, methods=["DELETE"], status_code=204, tags=tag,
                             summary=f"Delete {r.entity}")


def meta(r: Resource, perms: dict[str, str]) -> dict:
    return {"name": r.name, "entity": r.entity, "title": r.title, "module": r.module, "description": r.description,
            "label": r.label, "search": bool(r.search), "dept": r.dept, "readonly": r.readonly, "export": not r.private,
            "can": {"read": r.read in perms, "manage": r.manage in perms and (r.creatable or r.editable),
                    "create": r.manage in perms and r.creatable, "edit": r.manage in perms and r.editable,
                    "delete": r.manage in perms and r.deletable},
            "fields": [{"name": f.name, "label": f.label, "kind": f.kind, "required": f.required, "default": jsonable(f.default),
                        "choices": f.choices, "ref": f.ref, "max_len": f.max_len, "min": f.min, "max": f.max,
                        "list": f.list_view, "help": f.help} for f in r.fields]}
