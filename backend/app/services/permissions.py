"""Permission model.

A role is a set of permission strings. Each permission is granted either for all records ("all") or only for
records of the user's own department and the departments below it ("department"). Only the permissions in
SCOPED can be limited to a department; the rest are always "all".

Endpoints ask for a permission with `Depends(require("trainees.manage"))` and receive an Access object that
says which departments the caller may touch.

The built-in roles below are seeded by migration 0003 and extended by later migrations (each keeps its own copy
of what it adds, as migrations must not change when this file does; a test checks that a freshly migrated database
holds exactly these grants). Built-in roles cannot be edited through the API, so the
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
    # Phase 2: training and scenarios (migration 0004)
    "training.read": "See courses, facilities, schedules, enrollment, attendance, assessments and scenarios",
    "training.manage": "Manage courses, facilities, schedules, enrollment, attendance and assessment templates",
    "assessments.record": "Record assessments and scenario runs",
    "assessments.approve": "Review and approve assessments and scenario runs recorded by someone else",
    "scenarios.manage": "Create, edit, assign and launch scenarios",
    "scenarios.approve": "Approve scenarios written by someone else for use",
    "certificates.issue": "Issue and revoke certificates for approved, passing assessments",
    # Phase 6: personnel and institutional life (migration 0005)
    "personnel.read": "See personnel profiles, schedules, attendance, accommodation, meals, fitness and readiness",
    "personnel.manage": "Manage personnel records, duty schedules, attendance, accommodation, meals and fitness results",
    "personnel.approve": "Approve or reject changes of department, status, grade or position requested by someone else",
    "welfare.read": "See welfare records (protected)",
    "welfare.manage": "Record and follow up welfare matters",
    "medical.read": "See medical restrictions and notes (protected; the fit/unfit category is shared for readiness)",
    "medical.manage": "Record medical readiness",
    # Phase 8: logistics (migration 0006)
    "logistics.read": "See stock, warehouses, suppliers, procurement, vehicles, maintenance plans and repairs",
    "logistics.manage": "Record stock movements, requisitions, orders, deliveries, vehicles, fuel and trips",
    "logistics.approve": "Approve requisitions, important stock adjustments and cancel orders raised by someone else",
    "maintenance.manage": "Manage maintenance schedules and repairs, record completed work and its cost",
    # Phase 9: engineering and emergency coordination (migration 0007)
    "engineering.read": "See infrastructure, inspections, system readings, work orders and the condition report",
    "engineering.manage": "Register infrastructure, record inspections and readings, manage and complete work orders",
    "emergency.read": "See emergency incidents, situation reports, resources, shelters, recovery and incident reports",
    "emergency.manage": "Register incidents, report situations, commit resources and transport, manage shelters and recovery",
    # Phase 10: peace support and humanitarian assistance (migration 0008)
    "humanitarian.read": "See communities, needs, engagement, coordination, households, distributions, evacuations and learning results",
    "humanitarian.manage": "Record assessments and engagement, register households, run distributions and evacuations",
    # Phase 11: communications and coordination (migration 0009)
    "comms.send": "Start messages to people and departments and send general requests (anyone can reply)",
    "comms.announce": "Publish announcements and emergency alerts and see who acknowledged them",
    "comms.monitor": "See delivery and device status and the communication event history",
    "comms.simulate": "Simulate disconnected or degraded devices and their recovery",
    "tasks.manage": "Create, assign, verify and cancel tasks",
    "incidents.read": "See incident reports (confidential details hidden)",
    "incidents.manage": "Classify, assign, review, approve and close incident reports",
    # Phase 12: analytics and reports (migration 0010); analyses themselves need the permission of their source data
    "reports.read": "Read drafted and approved analysis reports",
    "reports.draft": "Draft analysis reports from the analytics",
    "reports.approve": "Approve or reject analysis report drafts written by others",
    "ai.use": "Ask the AI service to write report drafts (aggregated figures are sent to it)",
}

# Permissions that can be limited to the user's department (the records they cover carry a department)
SCOPED = frozenset({"results.read_all", "trainees.read", "trainees.manage", "equipment.read", "equipment.manage",
                    "training.read", "training.manage", "assessments.record", "assessments.approve",
                    "personnel.read", "personnel.manage", "personnel.approve", "welfare.read", "welfare.manage",
                    "medical.read", "medical.manage", "logistics.read", "logistics.manage", "logistics.approve",
                    "maintenance.manage", "engineering.read", "engineering.manage", "emergency.read", "emergency.manage",
                    "humanitarian.read", "humanitarian.manage", "comms.announce", "comms.monitor", "comms.simulate",
                    "tasks.manage", "incidents.read", "incidents.manage", "reports.read", "reports.draft", "reports.approve"})

INSTRUCTOR = ["results.read_all", "trainees.read", "trainees.manage", "exercises.manage", "equipment.read",
              "equipment.manage", "users.manage", "departments.read", "roles.read", "catalogue.read",
              # Phase 2 (0004)
              "training.read", "training.manage", "assessments.record", "assessments.approve", "scenarios.manage",
              "scenarios.approve", "certificates.issue",
              # Phase 6 (0005)
              "personnel.read", "personnel.manage", "personnel.approve", "welfare.read", "welfare.manage",
              # Phase 8 (0006)
              "logistics.read",
              # Phase 9 (0007)
              "engineering.read", "emergency.read", "emergency.manage",
              # Phase 10 (0008)
              "humanitarian.read", "humanitarian.manage",
              # Phase 11 (0009)
              "comms.send", "comms.announce", "comms.monitor", "comms.simulate", "tasks.manage", "incidents.read", "incidents.manage",
              # Phase 12 (0010)
              "reports.read", "reports.draft", "reports.approve", "ai.use"]

# key: (name, description, permissions). Every built-in permission is granted with scope "all".
BUILTIN_ROLES: dict[str, tuple[str, str, list[str]]] = {
    "admin": ("Administrator", "Manages the platform: departments, roles, accounts and the audit log.", sorted(PERMISSIONS)),
    "instructor": ("Instructor", "Runs training: trainees, exercises, equipment records, results and accounts.", INSTRUCTOR),
    "trainee": ("Trainee", "Uses the trainer and sees their own results.", ["catalogue.read"]),
    "auditor": ("Auditor", "Read-only oversight: audit log, events, records and results.",
                ["audit.read", "events.read", "catalogue.read", "departments.read", "roles.read", "results.read_all",
                 "trainees.read", "equipment.read", "training.read", "personnel.read", "logistics.read",
                 "engineering.read", "emergency.read", "humanitarian.read", "comms.monitor", "incidents.read",
                 "reports.read"]),
    "logistics_officer": ("Logistics officer", "Equipment, stock, procurement, maintenance and vehicles.",
                          ["equipment.read", "equipment.manage", "catalogue.read", "departments.read",
                           "logistics.read", "logistics.manage", "logistics.approve", "maintenance.manage", "personnel.read",
                           "engineering.read", "emergency.read", "humanitarian.read", "comms.send", "tasks.manage", "incidents.read",
                           "reports.read", "reports.draft", "ai.use"]),
    "engineer": ("Engineer", "Infrastructure, inspections, work orders and maintenance.",
                 ["equipment.read", "catalogue.read", "departments.read", "logistics.read", "maintenance.manage",
                  "engineering.read", "engineering.manage", "emergency.read", "comms.send", "tasks.manage", "incidents.read", "reports.read"]),
    "medical_officer": ("Medical officer", "Medical readiness, facilities, incidents, requests, referrals and emergency medical cover.",
                        ["catalogue.read", "departments.read", "personnel.read", "medical.read", "medical.manage",
                         "emergency.read", "logistics.read", "humanitarian.read", "comms.send", "tasks.manage", "incidents.read",
                         "reports.read"]),
    "coordinator": ("Emergency coordinator", "Coordinates fictional emergency and humanitarian exercises: incidents, resources, shelters, "
                                             "recovery, communities, distributions and evacuations.",
                    ["catalogue.read", "departments.read", "emergency.read", "emergency.manage", "engineering.read", "logistics.read",
                     "personnel.read", "humanitarian.read", "humanitarian.manage", "comms.send", "comms.announce", "comms.monitor",
                     "comms.simulate", "tasks.manage", "incidents.read", "incidents.manage", "reports.read", "reports.draft", "ai.use"]),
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
