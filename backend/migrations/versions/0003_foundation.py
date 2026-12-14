"""Foundation (expansion Phase 1): departments, roles and permissions, append-only audit log and event log, the
operations and training catalogue; users, trainees and equipment items gain an optional department.
Existing rows are kept; existing accounts keep their role (instructor or trainee) and exactly the same rights.

Revision ID: 0003
Revises: 0002
"""
from datetime import datetime, timezone

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)

# ---- built-in roles (a copy: app.services.permissions.BUILTIN_ROLES must agree; a test checks it) -------------
ALL = ["audit.read", "catalogue.manage", "catalogue.read", "departments.manage", "departments.read", "equipment.manage",
       "equipment.read", "events.read", "exercises.manage", "results.read_all", "roles.manage", "roles.read",
       "trainees.manage", "trainees.read", "users.manage"]
INSTRUCTOR = ["results.read_all", "trainees.read", "trainees.manage", "exercises.manage", "equipment.read",
              "equipment.manage", "users.manage", "departments.read", "roles.read", "catalogue.read"]
ROLES = {
    "admin": ("Administrator", "Manages the platform: departments, roles, accounts and the audit log.", ALL),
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

# ---- catalogue: master specification Part B §1 (operations) and Part A §4 (training categories) --------------
# (code, category, title, environment, status, features, notes). Status is what exists today, with the evidence.
A, B, C, D = ("A. Field and environmental training", "B. Peace support and humanitarian operations",
              "C. Emergency and disaster response", "D. Military engineering")
E, F, G, H = ("E. Medical operations", "F. Logistics and sustainment", "G. Communications and command systems",
              "H. Training and readiness")
NB = "not_built"
OPS = [
    ("OP-A1", A, "Jungle environment training", "jungle", NB, [], ""),
    ("OP-A2", A, "Mountain environment training", "mountain", NB, [], ""),
    ("OP-A3", A, "Forest environment training", "forest", NB, [], ""),
    ("OP-A4", A, "Savannah and grassland training", "savannah", NB, [], ""),
    ("OP-A5", A, "Desert environment training", "desert", NB, [], ""),
    ("OP-A6", A, "Rural terrain training", "rural", "partial", ["village"],
     "A fictional hillside village exists and hosts the ranges and FIBUA. No terrain-awareness exercise or assessment yet."),
    ("OP-A7", A, "Urban environment training", "urban", "partial", ["fibua"],
     "FIBUA moves through the village's streets and buildings. There is no dedicated urban environment yet."),
    ("OP-A8", A, "Night-time environmental training", None, "partial", ["time_of_day"],
     "A night time of day exists. There are no artificial lights (street, building, vehicle) and no night exercise yet."),
    ("OP-A9", A, "Extreme-weather training", None, "partial", ["weather"],
     "Clear, overcast, mist and rain settings exist. Weather does not yet change simulation state or assessment."),
    ("OP-A10", A, "Navigation and terrain-awareness exercises", None, NB, [], ""),
    ("OP-B1", B, "Peacekeeping simulations", None, NB, [], ""),
    ("OP-B2", B, "Civilian protection exercises", None, NB, [], ""),
    ("OP-B3", B, "Humanitarian assistance", None, NB, [], ""),
    ("OP-B4", B, "Refugee-support coordination", None, NB, [], ""),
    ("OP-B5", B, "Emergency evacuation support", None, NB, [], ""),
    ("OP-B6", B, "Civil-military cooperation", None, NB, [], ""),
    ("OP-B7", B, "Community assistance", None, NB, [], ""),
    ("OP-B8", B, "Emergency supply distribution", None, NB, [], ""),
    ("OP-C1", C, "Flood response", None, NB, [], ""),
    ("OP-C2", C, "Landslide response", None, NB, [], ""),
    ("OP-C3", C, "Earthquake response", None, NB, [], ""),
    ("OP-C4", C, "Fire emergency response", None, NB, [], ""),
    ("OP-C5", C, "Search and rescue", None, NB, [], ""),
    ("OP-C6", C, "Emergency shelter coordination", None, NB, [], ""),
    ("OP-C7", C, "Missing-person search simulations", None, NB, [], ""),
    ("OP-C8", C, "Disaster assessment and reporting", None, NB, [], ""),
    ("OP-D1", D, "Bridge construction simulations", None, NB, [], ""),
    ("OP-D2", D, "Road rehabilitation", None, NB, [], ""),
    ("OP-D3", D, "Infrastructure restoration", None, NB, [], ""),
    ("OP-D4", D, "Temporary camp construction", None, NB, [], ""),
    ("OP-D5", D, "Field infrastructure maintenance", None, NB, [], ""),
    ("OP-D6", D, "Terrain and infrastructure assessment", None, NB, [], ""),
    ("OP-E1", E, "Field medical training", None, NB, [], ""),
    ("OP-E2", E, "Emergency medical coordination", None, NB, [], ""),
    ("OP-E3", E, "Medical evacuation coordination", None, NB, [], ""),
    ("OP-E4", E, "Medical supply management", None, NB, [], ""),
    ("OP-E5", E, "First-aid training", None, NB, [], ""),
    ("OP-E6", E, "Medical facility management", None, NB, [], ""),
    ("OP-F1", F, "Equipment distribution", None, NB, [], ""),
    ("OP-F2", F, "Food and water supply management", None, NB, [], ""),
    ("OP-F3", F, "Vehicle fleet management", None, NB, [], ""),
    ("OP-F4", F, "Fuel inventory management", None, NB, [], ""),
    ("OP-F5", F, "Equipment maintenance", None, "partial", ["equipment_records"],
     "Equipment records with inspection checklists and maintenance history in the dashboard. No maintenance task in 3D."),
    ("OP-F6", F, "Warehouse operations", None, NB, [], ""),
    ("OP-F7", F, "Supply interruption scenarios", None, NB, [], ""),
    ("OP-F8", F, "Equipment readiness assessment", None, "partial", ["equipment_records"],
     "Each item has a serviceable / unserviceable / in repair / retired status. No readiness assessment or report yet."),
    ("OP-G1", G, "Radio communication simulations", None, NB, [], ""),
    ("OP-G2", G, "Communication failure scenarios", None, NB, [], ""),
    ("OP-G3", G, "Command-centre coordination", None, NB, [], ""),
    ("OP-G4", G, "Information reporting", None, NB, [], ""),
    ("OP-G5", G, "Situational-awareness dashboards", None, "partial", ["dashboard"],
     "The instructor dashboard shows live exercise participation (refreshed every 5 s). No map or situation picture."),
    ("OP-G6", G, "Interdepartmental coordination", None, NB, [], ""),
    ("OP-G7", G, "Defensive cyber incident simulations", None, NB, [], ""),
    ("OP-H1", H, "Physical fitness assessment", None, NB, [], ""),
    ("OP-H2", H, "Leadership exercises", None, NB, [], ""),
    ("OP-H3", H, "Team coordination", None, NB, [], ""),
    ("OP-H4", H, "Equipment familiarization", None, "available", ["armoury", "viewer", "dis", "asm"],
     "Armoury, equipment viewer, and disassembly and assembly drills on inert training models."),
    ("OP-H5", H, "Vehicle familiarization", None, NB, [], ""),
    ("OP-H6", H, "Field safety", None, "partial", ["safety_rules"],
     "Safety rules must be acknowledged in the trainer before equipment is handled. No wider field-safety exercise."),
    ("OP-H7", H, "Decision-making under pressure", None, NB, [], ""),
    ("OP-H8", H, "Emergency preparedness", None, NB, [], ""),
    ("OP-H9", H, "Mission planning (administrative and safety level)", None, NB, [], ""),
    ("OP-H10", H, "After-action reviews", None, "partial", ["results"],
     "Results with ratings, per-trainee summaries and CSV export. No replay or structured after-action review."),
]
TRAINING = [
    ("TR-A", "General military education", "partial", ["stand", "move", "test"],
     "Range practice (standing and moving targets) and the timed test on inert training models."),
    ("TR-B", "Leadership and management", NB, [], ""),
    ("TR-C", "Physical fitness", NB, [], ""),
    ("TR-D", "First aid and emergency preparedness", NB, [], ""),
    ("TR-E", "Communications and coordination", NB, [], ""),
    ("TR-F", "Logistics and resource management", NB, [], ""),
    ("TR-G", "Engineering and infrastructure", NB, [], ""),
    ("TR-H", "Environmental awareness", NB, [], ""),
    ("TR-I", "Peace support operations", NB, [], ""),
    ("TR-J", "Humanitarian assistance", NB, [], ""),
    ("TR-K", "Disaster response", NB, [], ""),
    ("TR-L", "Equipment maintenance and safety", "partial", ["equipment_records", "dis", "asm", "safety_rules"],
     "Inspection and maintenance records, inert-model drills and the safety acknowledgement."),
    ("TR-M", "Navigation and geographical awareness", NB, [], ""),
    ("TR-N", "Institutional administration", "partial", ["dashboard"],
     "Accounts, trainees, exercises and results reports in the dashboard."),
]

APPEND_ONLY = ("audit_log", "events")


def upgrade():
    op.create_table(
        "departments",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(80), nullable=False, unique=True),
        sa.Column("code", sa.String(20), nullable=False, unique=True),
        sa.Column("parent_id", sa.Integer, sa.ForeignKey("departments.id", ondelete="SET NULL")),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("active", sa.Boolean, nullable=False),
        sa.Column("created_at", TS, nullable=False),
    )
    op.create_index("ix_departments_parent_id", "departments", ["parent_id"])
    roles = op.create_table(
        "roles",
        sa.Column("key", sa.String(20), primary_key=True),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("builtin", sa.Boolean, nullable=False),
        sa.Column("created_at", TS, nullable=False),
    )
    perms = op.create_table(
        "role_permissions",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("role_key", sa.String(20), sa.ForeignKey("roles.key", ondelete="CASCADE"), nullable=False),
        sa.Column("permission", sa.String(60), nullable=False),
        sa.Column("scope", sa.String(12), nullable=False),
        sa.UniqueConstraint("role_key", "permission", name="uq_role_permission"),
    )
    op.create_index("ix_role_permissions_role_key", "role_permissions", ["role_key"])
    op.create_table(
        "audit_log",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("at", TS, nullable=False),
        sa.Column("actor_id", sa.Integer),
        sa.Column("actor_name", sa.String(40), nullable=False),
        sa.Column("action", sa.String(60), nullable=False),
        sa.Column("entity", sa.String(40), nullable=False),
        sa.Column("entity_id", sa.String(40), nullable=False),
        sa.Column("department_id", sa.Integer),
        sa.Column("summary", sa.String(200), nullable=False),
        sa.Column("before", sa.JSON),
        sa.Column("after", sa.JSON),
        sa.Column("ip", sa.String(45), nullable=False),
    )
    for c in ("at", "actor_id", "action"):
        op.create_index(f"ix_audit_log_{c}", "audit_log", [c])
    op.create_table(
        "events",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("at", TS, nullable=False),
        sa.Column("type", sa.String(60), nullable=False),
        sa.Column("source", sa.String(40), nullable=False),
        sa.Column("entity", sa.String(40), nullable=False),
        sa.Column("entity_id", sa.String(40), nullable=False),
        sa.Column("actor_id", sa.Integer),
        sa.Column("payload", sa.JSON, nullable=False),
    )
    op.create_index("ix_events_at", "events", ["at"])
    op.create_index("ix_events_type", "events", ["type"])
    for t in APPEND_ONLY:
        op.execute(f"CREATE TRIGGER {t}_no_update BEFORE UPDATE ON {t} BEGIN SELECT RAISE(ABORT, '{t} is append-only'); END")
        op.execute(f"CREATE TRIGGER {t}_no_delete BEFORE DELETE ON {t} BEGIN SELECT RAISE(ABORT, '{t} is append-only'); END")
    cat = op.create_table(
        "catalogue_entries",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("code", sa.String(20), nullable=False, unique=True),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("category", sa.String(80), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("environment", sa.String(30)),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("features", sa.JSON, nullable=False),
        sa.Column("notes", sa.Text, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
    )
    for t in ("users", "trainees", "equipment_items"):
        with op.batch_alter_table(t) as b:
            b.add_column(sa.Column("department_id", sa.Integer))
            b.create_foreign_key(f"fk_{t}_department", "departments", ["department_id"], ["id"], ondelete="SET NULL")
            b.create_index(f"ix_{t}_department_id", ["department_id"])

    now = datetime.now(timezone.utc)
    op.bulk_insert(roles, [{"key": k, "name": n, "description": d, "builtin": True, "created_at": now} for k, (n, d, _) in ROLES.items()])
    op.bulk_insert(perms, [{"role_key": k, "permission": p, "scope": "all"} for k, (_, _, ps) in ROLES.items() for p in ps])
    rows = [{"code": c, "kind": "operation", "category": cat_, "title": t, "description": "", "environment": env, "status": s,
             "features": f, "notes": n, "updated_at": now} for c, cat_, t, env, s, f, n in OPS]
    rows += [{"code": c, "kind": "training", "category": "Training categories", "title": t, "description": "", "environment": None,
              "status": s, "features": f, "notes": n, "updated_at": now} for c, t, s, f, n in TRAINING]
    op.bulk_insert(cat, rows)


def downgrade():
    for t in ("equipment_items", "trainees", "users"):
        with op.batch_alter_table(t) as b:
            b.drop_index(f"ix_{t}_department_id")
            b.drop_constraint(f"fk_{t}_department", type_="foreignkey")
            b.drop_column("department_id")
    for t in APPEND_ONLY:
        op.execute(f"DROP TRIGGER IF EXISTS {t}_no_update")
        op.execute(f"DROP TRIGGER IF EXISTS {t}_no_delete")
    for t in ("catalogue_entries", "events", "audit_log", "role_permissions", "roles", "departments"):
        op.drop_table(t)
