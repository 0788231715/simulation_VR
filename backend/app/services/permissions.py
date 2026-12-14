"""Permission model.

A role is a set of permission strings. Each permission is granted either for all records ("all") or only for
records of the user's own department and the departments below it ("department"). Only the permissions in
SCOPED can be limited to a department; the rest are always "all".

Endpoints ask for a permission with `Depends(require("trainees.manage"))` and receive an Access object that
says which departments the caller may touch.

The built-in roles below are seeded by migration 0003 (which keeps its own copy, as migrations must not change
when this file does; a test checks the two agree). Built-in roles cannot be edited through the API, so the
instructor and trainee roles keep exactly the rights they had before permissions existed.
"""
from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.database.session import get_db
from app.models.foundation import Department, RolePermission
from app.models.platform import User

PERMISSIONS: dict[str, str] = {
    "results.read_all": "See every trainee's results (without it: only your own)",
    "trainees.read": "See trainee records",
    "trainees.manage": "Add and edit trainee records",
    "exercises.manage": "Plan exercises and assign trainees",
    "equipment.read": "See equipment records",
    "equipment.manage": "Add and edit equipment, record inspections and maintenance",
    "users.manage": "Create accounts, reset passwords, change roles and departments",
    "departments.read": "See departments",
    "departments.manage": "Add and edit departments",
    "roles.read": "See roles and their permissions",
    "roles.manage": "Create and edit custom roles",
    "audit.read": "Read the audit log",
    "events.read": "Read the platform event log",
    "catalogue.read": "See the operations and training catalogue",
    "catalogue.manage": "Edit catalogue descriptions, status and notes",
}

# Permissions that can be limited to the user's department (the records they cover carry a department)
SCOPED = frozenset({"results.read_all", "trainees.read", "trainees.manage", "equipment.read", "equipment.manage"})

INSTRUCTOR = ["results.read_all", "trainees.read", "trainees.manage", "exercises.manage", "equipment.read",
              "equipment.manage", "users.manage", "departments.read", "roles.read", "catalogue.read"]

# key: (name, description, permissions). Every built-in permission is granted with scope "all".
BUILTIN_ROLES: dict[str, tuple[str, str, list[str]]] = {
    "admin": ("Administrator", "Manages the platform: departments, roles, accounts and the audit log.", sorted(PERMISSIONS)),
    "instructor": ("Instructor", "Runs training: trainees, exercises, equipment records, results and accounts.", INSTRUCTOR),
    "trainee": ("Trainee", "Uses the trainer and sees their own results.", ["catalogue.read"]),
    "auditor": ("Auditor", "Read-only oversight: audit log, events, records and results.",
                ["audit.read", "events.read", "catalogue.read", "departments.read", "roles.read", "results.read_all",
                 "trainees.read", "equipment.read"]),
    "logistics_officer": ("Logistics officer", "Equipment and supply records. Logistics workflows arrive in a later phase.",
                          ["equipment.read", "equipment.manage", "catalogue.read", "departments.read"]),
    "engineer": ("Engineer", "Infrastructure and maintenance. Engineering workflows arrive in a later phase.",
                 ["equipment.read", "catalogue.read", "departments.read"]),
    "medical_officer": ("Medical officer", "Medical support. Medical records and workflows arrive in a later phase.",
                        ["catalogue.read", "departments.read"]),
}

DENIED = "You do not have permission to do this."


@dataclass(frozen=True)
class Access:
    user: User
    permission: str
    depts: frozenset[int] | None     # None: every department (and records with no department)
    ip: str = ""

    def allows(self, department_id: int | None) -> bool:
        return self.depts is None or department_id in self.depts

    def check(self, department_id: int | None):
        if not self.allows(department_id):
            raise HTTPException(403, "That record belongs to a department outside your access.")

    def where(self, q, column):
        return q if self.depts is None else q.where(column.in_(self.depts))


async def grants(db: AsyncSession, user: User) -> dict[str, str]:
    """permission -> scope for the user's role."""
    rows = (await db.execute(select(RolePermission.permission, RolePermission.scope)
                             .where(RolePermission.role_key == user.role))).all()
    return {p: s for p, s in rows}


async def subtree(db: AsyncSession, root: int | None) -> frozenset[int]:
    """The department and every department below it."""
    if root is None:
        return frozenset()
    children: dict[int | None, list[int]] = {}
    for i, parent in (await db.execute(select(Department.id, Department.parent_id))).all():
        children.setdefault(parent, []).append(i)
    out, todo = set(), [root]
    while todo:
        d = todo.pop()
        if d not in out:
            out.add(d)
            todo.extend(children.get(d, []))
    return frozenset(out)


async def access(db: AsyncSession, user: User, permission: str, request: Request | None = None) -> Access | None:
    if permission not in PERMISSIONS:
        raise ValueError(f"unknown permission {permission!r}")
    scope = (await grants(db, user)).get(permission)
    if scope is None:
        return None
    depts = await subtree(db, user.department_id) if scope == "department" else None
    ip = request.client.host if request and request.client else ""
    return Access(user, permission, depts, ip)


def require(permission: str):
    """FastAPI dependency: the caller must hold `permission`; returns their Access."""
    if permission not in PERMISSIONS:
        raise ValueError(f"unknown permission {permission!r}")

    async def dep(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)) -> Access:
        a = await access(db, user, permission, request)
        if a is None:
            raise HTTPException(403, DENIED)
        return a

    return dep


def covers(mine: dict[str, str], wanted: dict[str, str]) -> bool:
    """True if every permission in `wanted` is held in `mine` at the same or a wider scope (no privilege escalation)."""
    return all(p in mine and (mine[p] == "all" or s == "department") for p, s in wanted.items())
