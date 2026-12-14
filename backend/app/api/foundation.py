"""Foundation API: departments, roles and permissions, audit log, event log, operations and training catalogue."""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import get_db
from app.models.foundation import AuditEntry, CatalogueEntry, Department, DomainEvent, Role, RolePermission
from app.models.platform import User
from app.schemas.foundation import (AuditOut, CatalogueOut, CataloguePatch, DepartmentIn, DepartmentOut, DepartmentPatch,
                                    EventOut, Grant, RoleIn, RoleOut, RolePatch)
from app.services import audit
from app.services.permissions import PERMISSIONS, SCOPED, Access, covers, grants, require

router = APIRouter(prefix="/api", tags=["foundation"])


async def _commit(db: AsyncSession, what: str):
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, f"{what} already exists.")


# ---- departments ---------------------------------------------------------------------------------------
@router.get("/departments", response_model=list[DepartmentOut])
async def list_departments(_: Access = Depends(require("departments.read")), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Department).order_by(Department.name))).scalars().all()


async def _check_parent(db: AsyncSession, dept_id: int | None, parent_id: int | None):
    """The parent must exist and must not be the department itself or one of its descendants."""
    if parent_id is None:
        return
    if not await db.get(Department, parent_id):
        raise HTTPException(404, "Parent department not found.")
    parents = dict((await db.execute(select(Department.id, Department.parent_id))).all())
    p, seen = parent_id, set()
    while p is not None and p not in seen:
        if p == dept_id:
            raise HTTPException(400, "A department cannot be placed under itself or one of its own sub-departments.")
        seen.add(p)
        p = parents.get(p)


@router.post("/departments", response_model=DepartmentOut, status_code=201)
async def create_department(body: DepartmentIn, a: Access = Depends(require("departments.manage")), db: AsyncSession = Depends(get_db)):
    await _check_parent(db, None, body.parent_id)
    d = Department(**body.model_dump(), active=True)
    db.add(d)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "A department with that name or code already exists.")
    audit.record(db, "department.created", actor=a.user, entity="department", entity_id=d.id, after=audit.snapshot(d),
                 department_id=d.id, summary=f"Department {d.name} ({d.code}) created", ip=a.ip)
    await db.commit()
    await db.refresh(d)
    return d


@router.patch("/departments/{dept_id}", response_model=DepartmentOut)
async def update_department(dept_id: int, body: DepartmentPatch, a: Access = Depends(require("departments.manage")),
                            db: AsyncSession = Depends(get_db)):
    d = await db.get(Department, dept_id)
    if not d:
        raise HTTPException(404, "Department not found.")
    fields = body.model_dump(exclude_unset=True)
    if "parent_id" in fields:
        await _check_parent(db, d.id, fields["parent_id"])
    before = audit.snapshot(d)
    for k, v in fields.items():
        setattr(d, k, v)
    audit.record(db, "department.updated", actor=a.user, entity="department", entity_id=d.id, before=before,
                 after=audit.snapshot(d), department_id=d.id, summary=f"Department {d.name} updated", ip=a.ip)
    await _commit(db, "A department with that name or code")
    await db.refresh(d)
    return d


# ---- roles and permissions -------------------------------------------------------------------------------
@router.get("/permissions")
async def list_permissions(_: Access = Depends(require("roles.read"))):
    return [{"permission": p, "description": d, "scopable": p in SCOPED} for p, d in PERMISSIONS.items()]


async def _role_out(db: AsyncSession, r: Role) -> RoleOut:
    ps = (await db.execute(select(RolePermission).where(RolePermission.role_key == r.key).order_by(RolePermission.permission))).scalars().all()
    n = (await db.execute(select(func.count()).select_from(User).where(User.role == r.key))).scalar_one()
    return RoleOut(key=r.key, name=r.name, description=r.description, builtin=r.builtin, users=n,
                   permissions=[Grant(permission=p.permission, scope=p.scope) for p in ps])


@router.get("/roles", response_model=list[RoleOut])
async def list_roles(_: Access = Depends(require("roles.read")), db: AsyncSession = Depends(get_db)):
    roles = (await db.execute(select(Role).order_by(Role.builtin.desc(), Role.name))).scalars().all()
    return [await _role_out(db, r) for r in roles]


async def _validated(db: AsyncSession, actor: User, perms: list[Grant]) -> dict[str, str]:
    wanted: dict[str, str] = {}
    for g in perms:
        if g.permission not in PERMISSIONS:
            raise HTTPException(400, f"Unknown permission: {g.permission}")
        if g.scope == "department" and g.permission not in SCOPED:
            raise HTTPException(400, f"{g.permission} cannot be limited to a department.")
        wanted[g.permission] = g.scope
    if not covers(await grants(db, actor), wanted):
        raise HTTPException(403, "You cannot grant permissions you do not hold yourself.")
    return wanted


@router.post("/roles", response_model=RoleOut, status_code=201)
async def create_role(body: RoleIn, a: Access = Depends(require("roles.manage")), db: AsyncSession = Depends(get_db)):
    wanted = await _validated(db, a.user, body.permissions)
    if await db.get(Role, body.key):
        raise HTTPException(409, "A role with that key already exists.")
    r = Role(key=body.key, name=body.name, description=body.description, builtin=False)
    db.add(r)
    await db.flush()
    db.add_all([RolePermission(role_key=r.key, permission=p, scope=s) for p, s in wanted.items()])
    audit.record(db, "role.created", actor=a.user, entity="role", entity_id=r.key,
                 after={"name": r.name, "permissions": wanted}, summary=f"Role {r.name} created", ip=a.ip)
    await db.commit()
    return await _role_out(db, r)


@router.patch("/roles/{key}", response_model=RoleOut)
async def update_role(key: str, body: RolePatch, a: Access = Depends(require("roles.manage")), db: AsyncSession = Depends(get_db)):
    r = await db.get(Role, key)
    if not r:
        raise HTTPException(404, "Role not found.")
    if r.builtin:
        raise HTTPException(400, "Built-in roles cannot be changed. Create a custom role instead.")
    old = {p: s for p, s in (await db.execute(select(RolePermission.permission, RolePermission.scope).where(RolePermission.role_key == key))).all()}
    before = {"name": r.name, "description": r.description, "permissions": old}
    if body.name is not None:
        r.name = body.name
    if body.description is not None:
        r.description = body.description
    perms = old
    if body.permissions is not None:
        perms = await _validated(db, a.user, body.permissions)
        if key == a.user.role and "roles.manage" not in perms:
            raise HTTPException(400, "You cannot remove roles.manage from your own role.")
        await db.execute(delete(RolePermission).where(RolePermission.role_key == key))
        db.add_all([RolePermission(role_key=key, permission=p, scope=s) for p, s in perms.items()])
    audit.record(db, "role.updated", actor=a.user, entity="role", entity_id=key, before=before,
                 after={"name": r.name, "description": r.description, "permissions": perms}, summary=f"Role {r.name} updated", ip=a.ip)
    await db.commit()
    return await _role_out(db, r)


@router.delete("/roles/{key}", status_code=204)
async def delete_role(key: str, a: Access = Depends(require("roles.manage")), db: AsyncSession = Depends(get_db)):
    r = await db.get(Role, key)
    if not r:
        raise HTTPException(404, "Role not found.")
    if r.builtin:
        raise HTTPException(400, "Built-in roles cannot be deleted.")
    if (await db.execute(select(func.count()).select_from(User).where(User.role == key))).scalar_one():
        raise HTTPException(409, "Accounts still have this role. Give them another role first.")
    audit.record(db, "role.deleted", actor=a.user, entity="role", entity_id=key, before={"name": r.name}, summary=f"Role {r.name} deleted", ip=a.ip)
    await db.execute(delete(RolePermission).where(RolePermission.role_key == key))
    await db.delete(r)
    await db.commit()


# ---- audit log and events -----------------------------------------------------------------------------------
@router.get("/audit", response_model=list[AuditOut])
async def list_audit(action: str | None = Query(None, max_length=60), entity: str | None = Query(None, max_length=40),
                     entity_id: str | None = Query(None, max_length=40), actor_id: int | None = None,
                     before_id: int | None = None, limit: int = Query(100, ge=1, le=500),
                     _: Access = Depends(require("audit.read")), db: AsyncSession = Depends(get_db)):
    """Newest first. Page back with before_id = the smallest id already shown."""
    q = select(AuditEntry).order_by(AuditEntry.id.desc()).limit(limit)
    if action:
        q = q.where(AuditEntry.action.startswith(action, autoescape=True))
    if entity:
        q = q.where(AuditEntry.entity == entity)
    if entity_id:
        q = q.where(AuditEntry.entity_id == entity_id)
    if actor_id is not None:
        q = q.where(AuditEntry.actor_id == actor_id)
    if before_id is not None:
        q = q.where(AuditEntry.id < before_id)
    return (await db.execute(q)).scalars().all()


@router.get("/events", response_model=list[EventOut])
async def list_events(since_id: int = Query(0, ge=0), type: str | None = Query(None, max_length=60),
                      limit: int = Query(100, ge=1, le=500), _: Access = Depends(require("events.read")),
                      db: AsyncSession = Depends(get_db)):
    """Oldest first after since_id, so a live view can poll with the last id it has seen."""
    q = select(DomainEvent).where(DomainEvent.id > since_id).order_by(DomainEvent.id).limit(limit)
    if type:
        q = q.where(DomainEvent.type.startswith(type, autoescape=True))
    return (await db.execute(q)).scalars().all()


# ---- catalogue -------------------------------------------------------------------------------------------------
@router.get("/catalogue", response_model=list[CatalogueOut])
async def list_catalogue(kind: str | None = Query(None, pattern="^(operation|training)$"),
                         status: str | None = Query(None, pattern="^(available|partial|not_built)$"),
                         q: str | None = Query(None, max_length=80), _: Access = Depends(require("catalogue.read")),
                         db: AsyncSession = Depends(get_db)):
    s = select(CatalogueEntry).order_by(CatalogueEntry.kind, CatalogueEntry.id)
    if kind:
        s = s.where(CatalogueEntry.kind == kind)
    if status:
        s = s.where(CatalogueEntry.status == status)
    if q:
        like = f"%{q}%"
        s = s.where(or_(CatalogueEntry.title.ilike(like), CatalogueEntry.category.ilike(like), CatalogueEntry.code.ilike(like),
                        CatalogueEntry.notes.ilike(like)))
    return (await db.execute(s)).scalars().all()


@router.patch("/catalogue/{entry_id}", response_model=CatalogueOut)
async def update_catalogue(entry_id: int, body: CataloguePatch, a: Access = Depends(require("catalogue.manage")),
                           db: AsyncSession = Depends(get_db)):
    e = await db.get(CatalogueEntry, entry_id)
    if not e:
        raise HTTPException(404, "Catalogue entry not found.")
    fields = body.model_dump(exclude_unset=True)
    if fields.get("status") in ("available", "partial") and not (fields.get("notes") or e.notes).strip():
        raise HTTPException(400, "Give the evidence in the notes when marking an entry available or partial.")
    before = audit.snapshot(e)
    for k, v in fields.items():
        setattr(e, k, v)
    await db.flush()
    audit.record(db, "catalogue.updated", actor=a.user, entity="catalogue", entity_id=e.code, before=before,
                 after=audit.snapshot(e), summary=f"{e.code} {e.title} updated", ip=a.ip)
    await db.commit()
    await db.refresh(e)
    return e
