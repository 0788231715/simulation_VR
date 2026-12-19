"""Catalogue progress (integration gaps 1-8): the build status of the 77 operations-and-training catalogue entries,
brought up to date with what the trainer now does. The Phase 1 seed (0003) marked almost everything "not built";
since then the dashboard modules (Phases 2-13), the eleven 3D environments and the 26 3D operations with their
after-action reviews have been built and tested.

"available" here means: it can be practised in the trainer or the dashboard today, and an automated test covers it.
It does NOT mean the owner has reviewed and signed it off (see docs/REVIEW_CHECKLIST.md); every note says so.
Only rows still holding their seeded status and notes are changed, so an administrator's own edits are kept.
No tables or permissions change.

Revision ID: 0012
Revises: 0011
"""
import json

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

REVIEW = " Built and tested 2026-12; owner review pending (docs/REVIEW_CHECKLIST.md)."
ENV = "3D environment '{}' (Explore, terrain, water, vegetation, zones, interactions, navigation); tests/environments.mjs."
OPS = "3D operation{} {} (Operations menu, O) with objectives, scoring and an after-action review saved to Results; tests/operations.mjs."


def ops(*ids):
    return OPS.format("s" if len(ids) > 1 else "", ", ".join(f"'{i}'" for i in ids))


# code -> (status, features, notes); notes always end with REVIEW
PROGRESS = {
    "OP-A1": ("available", ["environment:jungle", "op:navigation", "op:search"], ENV.format("jungle") + " Also " + ops("navigation", "search")),
    "OP-A2": ("available", ["environment:mountain", "op:landslide", "op:comms"], ENV.format("mountain") + " Also " + ops("landslide", "comms")),
    "OP-A3": ("available", ["environment:jungle", "forest_types"], "Forest types (montane, bamboo, riverine, plantation) inside the jungle and mountain environments; tests/environments.mjs."),
    "OP-A4": ("available", ["environment:savannah", "environment:agricultural"], ENV.format("savannah") + " Agricultural valley and wetland add farmland and marsh."),
    "OP-A5": ("available", ["environment:desert"], ENV.format("desert")),
    "OP-A6": ("available", ["village", "environment:agricultural", "environment:wetland"], "Rural village, agricultural valley and wetland villages; tests/environments.mjs."),
    "OP-A7": ("available", ["fibua", "environment:urban"], ENV.format("urban") + " FIBUA practice area."),
    "OP-A8": ("available", ["time_of_day", "op:navigation"], "Time of day with night lighting in every environment; night navigation in " + ops("navigation")),
    "OP-A9": ("available", ["weather", "op:storm"], "Weather incl. storm, mist and rising water; " + ops("storm")),
    "OP-A10": ("available", ["op:navigation", "op:search", "map"], ops("navigation", "search")),
    "OP-B1": ("available", ["op:checkpoint"], ops("checkpoint")),
    "OP-B2": ("available", ["op:checkpoint"], ops("checkpoint")),
    "OP-B3": ("available", ["op:distribution", "humanitarian"], ops("distribution") + " Dashboard humanitarian module (Phase 9)."),
    "OP-B4": ("available", ["op:refugee", "humanitarian"], ops("refugee") + " Dashboard humanitarian module (Phase 9)."),
    "OP-B5": ("available", ["op:flood"], ops("flood")),
    "OP-B6": ("available", ["op:checkpoint", "op:community"], ops("checkpoint", "community")),
    "OP-B7": ("available", ["op:community", "op:distribution"], ops("community", "distribution")),
    "OP-B8": ("available", ["op:distribution", "logistics"], ops("distribution") + " Dashboard logistics module."),
    "OP-C1": ("available", ["op:flood", "water_levels"], ops("flood") + " Water rises with rain."),
    "OP-C2": ("available", ["op:landslide"], ops("landslide")),
    "OP-C3": ("available", ["op:earthquake"], ops("earthquake")),
    "OP-C4": ("available", ["op:fire"], ops("fire")),
    "OP-C5": ("available", ["op:search", "op:earthquake", "op:landslide"], ops("search", "earthquake", "landslide")),
    "OP-C6": ("available", ["op:refugee", "op:flood"], ops("refugee", "flood")),
    "OP-C7": ("available", ["op:search"], ops("search")),
    "OP-C8": ("available", ["op:assessment", "emergency"], ops("assessment") + " Dashboard emergency reports (Phase 8)."),
    "OP-D1": ("available", ["op:bridge"], ops("bridge")),
    "OP-D2": ("available", ["op:road", "op:landslide"], ops("road", "landslide")),
    "OP-D3": ("available", ["op:community", "engineering"], ops("community") + " Dashboard engineering module (Phase 8)."),
    "OP-D4": ("available", ["op:camp"], ops("camp")),
    "OP-D5": ("available", ["op:maintenance", "op:road"], ops("maintenance", "road")),
    "OP-D6": ("available", ["op:assessment", "op:bridge"], ops("assessment", "bridge")),
    "OP-E1": ("available", ["op:masscas", "casualties"], ops("masscas") + " Casualty care in Explore."),
    "OP-E2": ("available", ["op:masscas", "medical"], ops("masscas") + " Dashboard medical module (Phase 7)."),
    "OP-E3": ("available", ["op:masscas", "casevac"], ops("masscas") + " Vehicle casualty evacuation in Explore."),
    "OP-E4": ("available", ["op:masscas", "medical"], ops("masscas") + " Dashboard medical supplies (Phase 7)."),
    "OP-E5": ("available", ["op:masscas"], ops("masscas")),
    "OP-E6": ("available", ["op:masscas", "medical"], ops("masscas") + " Dashboard medical facilities (Phase 7)."),
    "OP-F1": ("available", ["op:resupply", "op:distribution", "logistics"], ops("resupply", "distribution") + " Dashboard logistics (Phase 6)."),
    "OP-F2": ("available", ["op:distribution", "op:camp"], ops("distribution", "camp")),
    "OP-F3": ("available", ["op:resupply", "op:vehicles", "vehicles"], ops("resupply", "vehicles") + " Vehicle fleet in Explore."),
    "OP-F4": ("available", ["op:resupply", "logistics"], ops("resupply") + " Dashboard fuel stock (Phase 6)."),
    "OP-F5": ("available", ["op:maintenance", "equipment_records"], ops("maintenance") + " Equipment records."),
    "OP-F6": ("available", ["op:resupply", "logistics"], ops("resupply") + " Dashboard warehouses (Phase 6)."),
    "OP-F7": ("available", ["op:resupply"], ops("resupply")),
    "OP-F8": ("available", ["op:maintenance", "op:resupply", "equipment_records"], ops("maintenance", "resupply")),
    "OP-G1": ("available", ["op:comms", "radio"], ops("comms") + " Radio model with terrain, range and weather (R in Explore)."),
    "OP-G2": ("available", ["op:comms", "radio"], ops("comms") + " Jamming, relay and runner."),
    "OP-G3": ("available", ["op:command", "comms"], ops("command") + " Dashboard communications (Phase 10)."),
    "OP-G4": ("available", ["op:comms", "op:command"], ops("comms", "command")),
    "OP-G5": ("available", ["op:command", "dashboard"], ops("command") + " Dashboard overview and site map (Phase 13)."),
    "OP-G6": ("available", ["op:command"], ops("command")),
    "OP-G7": ("available", ["op:cyber"], ops("cyber") + " Defensive procedure only."),
    "OP-H1": ("available", ["op:fitness"], ops("fitness")),
    "OP-H2": ("available", ["op:leadership", "squad"], ops("leadership") + " Squad orders in Explore."),
    "OP-H3": ("available", ["op:leadership", "squad"], ops("leadership")),
    "OP-H5": ("available", ["op:vehicles", "vehicles"], ops("vehicles")),
    "OP-H6": ("available", ["op:safety", "safety_rules"], ops("safety", "fire", "storm")),
    "OP-H7": ("available", ["op:leadership"], ops("leadership")),
    "OP-H8": ("available", ["op:safety", "op:storm"], ops("safety", "storm")),
    "OP-H9": ("available", ["op:planning"], ops("planning")),
    "OP-H10": ("available", ["op:planning", "results", "aar"], "Every 3D operation ends with an after-action review saved to Results; " + ops("planning")),
    "TR-A": ("available", ["stand", "move", "test", "camp"], "Stand, move and test modes; military camp daily life; tests/smoke.mjs."),
    "TR-B": ("available", ["op:leadership"], ops("leadership")),
    "TR-C": ("available", ["op:fitness"], ops("fitness")),
    "TR-D": ("available", ["op:masscas"], ops("masscas")),
    "TR-E": ("available", ["op:comms", "op:command"], ops("comms", "command")),
    "TR-F": ("available", ["op:resupply", "logistics"], ops("resupply") + " Dashboard logistics."),
    "TR-G": ("available", ["op:bridge", "op:road", "op:camp"], ops("bridge", "road", "camp")),
    "TR-H": ("available", ["environments"], "Eleven 3D environments with their own climate, weather and hazards; tests/environments.mjs."),
    "TR-I": ("available", ["op:checkpoint"], ops("checkpoint")),
    "TR-J": ("available", ["op:distribution", "op:refugee"], ops("distribution", "refugee")),
    "TR-K": ("available", ["op:flood", "op:landslide", "op:earthquake", "op:fire"], ops("flood", "landslide", "earthquake", "fire")),
    "TR-L": ("available", ["op:maintenance", "op:safety", "equipment_records", "dis", "asm"], ops("maintenance", "safety") + " Equipment records, disassembly and assembly."),
    "TR-M": ("available", ["op:navigation"], ops("navigation")),
    "TR-N": ("available", ["dashboard", "personnel"], "Dashboard: personnel, schedules, departments, logistics and reports (Phases 3-13); personnel records drive the camp characters."),
}


def _seed():
    """The (status, notes, features) each row was seeded with in 0003, so rows changed by hand are left alone."""
    import importlib.util
    import pathlib
    spec = importlib.util.spec_from_file_location("_seed0003", pathlib.Path(__file__).with_name("0003_foundation.py"))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    out = {}
    for row in m.OPS:
        out[row[0]] = (row[4], row[6], row[5])
    for row in m.TRAINING:
        out[row[0]] = (row[2], row[4], row[3])
    return out


def upgrade():
    seed, conn = _seed(), op.get_bind()
    for code, (status, features, notes) in PROGRESS.items():
        old_status, old_notes, _ = seed[code]
        conn.execute(sa.text("UPDATE catalogue_entries SET status = :s, features = :f, notes = :n, updated_at = CURRENT_TIMESTAMP "
                             "WHERE code = :c AND status = :os AND notes = :on"),
                     {"s": status, "f": json.dumps(features), "n": notes + REVIEW, "c": code, "os": old_status, "on": old_notes})


def downgrade():
    seed, conn = _seed(), op.get_bind()
    for code, (status, features, notes) in PROGRESS.items():
        old_status, old_notes, old_features = seed[code]
        conn.execute(sa.text("UPDATE catalogue_entries SET status = :os, notes = :on, features = :of WHERE code = :c AND notes = :n"),
                     {"os": old_status, "on": old_notes, "of": json.dumps(old_features), "c": code, "n": notes + REVIEW})
