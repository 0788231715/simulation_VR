"""Expansion Phase 1 (foundation): migration 0003, permissions and roles, departments and department scope,
append-only audit log, domain events, operations and training catalogue."""
import importlib.util
import shutil
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.database.migrate import BACKEND, alembic_config, upgrade
from app.main import app
from app.services import events
from app.services.permissions import BUILTIN_ROLES, INSTRUCTOR, PERMISSIONS
from helpers import PASSWORD, db_path, make_user, migration_head


def login(username, password=PASSWORD):
    c = TestClient(app)
    r = c.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return c


@pytest.fixture(scope="module")
def admin():
    with TestClient(app):   # runs the migrations on the test database
        make_user("f_admin", "admin")
        yield login("f_admin")


@pytest.fixture(scope="module")
def inst(admin):
    make_user("f_inst", "instructor")
    return login("f_inst")


def audit_rows(action):
    with closing(sqlite3.connect(db_path())) as db:
        return db.execute("SELECT actor_name, entity_id, before, after, summary FROM audit_log WHERE action = ? ORDER BY id", (action,)).fetchall()


# ---- migration ---------------------------------------------------------------------------------------------
def _migration(path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def test_migration_seed_matches_the_code():
    """0003 seeds the built-in roles; each later migration adds NEW_PERMISSIONS and GRANTS. Together they must equal
    the code's BUILTIN_ROLES and PERMISSIONS."""
    versions = sorted((BACKEND / "migrations" / "versions").glob("0*.py"))
    m = _migration(next(v for v in versions if v.name.startswith("0003")))
    roles = {k: (n, d, set(p)) for k, (n, d, p) in m.ROLES.items()}
    perms = set(m.ALL)
    for v in versions:
        if v.name[:4] > "0003":
            later = _migration(v)
            perms |= set(getattr(later, "NEW_PERMISSIONS", []))
            for k, (n, d, p) in getattr(later, "ROLES", {}).items():
                roles[k] = (n, d, set(p))
            for k, ps in getattr(later, "GRANTS", {}).items():
                roles[k][2].update(ps)
            for k, desc in getattr(later, "DESCRIPTIONS", {}).items():
                roles[k] = (roles[k][0], desc, roles[k][2])
    assert {k: (n, d, sorted(p)) for k, (n, d, p) in roles.items()} == {k: (n, d, sorted(p)) for k, (n, d, p) in BUILTIN_ROLES.items()}
    assert sorted(perms) == sorted(PERMISSIONS)
    assert len(m.OPS) == 63 and len(m.TRAINING) == 14
    for row in m.OPS + [(c, None, t, None, s, f, n) for c, t, s, f, n in m.TRAINING]:
        assert row[4] in ("available", "partial", "not_built")
        assert row[4] == "not_built" or row[6].strip(), f"{row[0]} is marked {row[4]} without evidence"


def test_upgrade_from_0002_keeps_rows_and_rights():
    from alembic import command

    d = Path(tempfile.mkdtemp(prefix="tacsim-0003-"))
    f = d / "v2.db"
    url = "sqlite:///" + f.as_posix()
    command.upgrade(alembic_config(url), "0002")
    with closing(sqlite3.connect(f)) as db, db:
        db.execute("INSERT INTO users (id, username, display_name, role, password_hash, active, created_at) VALUES "
                   "(1,'old_inst','','instructor','x',1,'2026-12-01 08:00:00'), (2,'old_tr','','trainee','x',1,'2026-12-01 08:00:00')")
        db.execute("INSERT INTO trainees (id, name, \"group\", notes, user_id, active, created_at) VALUES (1,'Old Trainee','C1','',2,1,'2026-12-01 08:00:00')")
        db.execute("INSERT INTO equipment_items (id, kind, label, status, location, notes, created_at) VALUES (1,'ak47','TM-1','serviceable','A','','2026-12-01')")
        db.execute("INSERT INTO training_sessions (soldier, weapon, mode, position, score, shots, hits, accuracy, duration_s, rating, details, created_at, trainee_id)"
                   " VALUES ('Old Trainee','AK-47','test','',70,10,7,70.0,30,'Pass','{}','2026-12-01 09:00:00',1)")
    r = upgrade("sqlite+aiosqlite:///" + f.as_posix())
    assert r["from"] == "0002" and r["to"] == migration_head() and r["backup"]
    with closing(sqlite3.connect(f)) as db:
        assert db.execute("SELECT username, role, department_id FROM users ORDER BY id").fetchall() == [("old_inst", "instructor", None), ("old_tr", "trainee", None)]
        assert db.execute("SELECT name, user_id, department_id FROM trainees").fetchall() == [("Old Trainee", 2, None)]
        assert db.execute("SELECT label, department_id FROM equipment_items").fetchall() == [("TM-1", None)]
        assert db.execute("SELECT score, trainee_id FROM training_sessions").fetchall() == [(70, 1)]
        got = db.execute("SELECT permission FROM role_permissions WHERE role_key = 'instructor' AND scope = 'all'").fetchall()
        assert sorted(p for (p,) in got) == sorted(INSTRUCTOR)
        assert db.execute("SELECT permission FROM role_permissions WHERE role_key = 'trainee'").fetchall() == [("catalogue.read",)]
        assert db.execute("SELECT count(*) FROM catalogue_entries").fetchone() == (77,)
    shutil.rmtree(d, ignore_errors=True)


def test_audit_and_event_logs_are_append_only(admin):
    with closing(sqlite3.connect(db_path())) as db:
        for t in ("audit_log", "events"):
            with pytest.raises(sqlite3.IntegrityError, match="append-only"):
                db.execute(f"UPDATE {t} SET id = id")
            with pytest.raises(sqlite3.IntegrityError, match="append-only"):
                db.execute(f"DELETE FROM {t}")


# ---- permissions -----------------------------------------------------------------------------------------------
READS = {"/api/trainees": "trainees.read", "/api/exercises": "exercises.manage", "/api/equipment": "equipment.read",
         "/api/users": "users.manage", "/api/departments": "departments.read", "/api/roles": "roles.read",
         "/api/permissions": "roles.read", "/api/audit": "audit.read", "/api/events": "events.read", "/api/catalogue": "catalogue.read"}


@pytest.mark.parametrize("role", sorted(BUILTIN_ROLES))
def test_permission_matrix(admin, role):
    make_user(f"m_{role}", role)
    c = login(f"m_{role}")
    held = set(BUILTIN_ROLES[role][2])
    me = c.get("/api/auth/me").json()
    assert me["role"] == role and set(me["permissions"]) == held and set(me["permissions"].values()) <= {"all"}
    for path, perm in READS.items():
        assert c.get(path).status_code == (200 if perm in held else 403), (role, path)
    code = c.post("/api/departments", json={"name": f"Dept by {role}", "code": f"X-{role}"}).status_code
    assert code == (201 if "departments.manage" in held else 403)
    code = c.post("/api/roles", json={"key": f"r_{role}", "name": f"Role {role}", "permissions": [{"permission": "catalogue.read"}]}).status_code
    assert code == (201 if "roles.manage" in held else 403)


def test_anonymous_is_refused_everywhere():
    with TestClient(app) as c:
        for path in READS:
            assert c.get(path).status_code == 401, path


def test_no_privilege_escalation(admin, inst):
    a_id = admin.get("/api/auth/me").json()["id"]
    assert inst.post("/api/users", json={"username": "evil_admin", "role": "admin", "password": PASSWORD}).status_code == 403
    assert inst.post("/api/users", json={"username": "ok_inst", "role": "instructor", "password": PASSWORD}).status_code == 201
    assert inst.patch(f"/api/users/{a_id}", json={"password": "a new long password"}).status_code == 403   # cannot take over an admin
    assert inst.post("/api/users", json={"username": "bad_role", "role": "no_such_role", "password": PASSWORD}).status_code == 400
    t = inst.post("/api/users", json={"username": "tr_up", "role": "trainee", "password": PASSWORD}).json()
    assert inst.patch(f"/api/users/{t['id']}", json={"role": "admin"}).status_code == 403
    assert admin.patch(f"/api/users/{a_id}", json={"role": "instructor"}).status_code == 400            # not your own role
    # a role change logs the account out
    c = login("tr_up")
    assert inst.patch(f"/api/users/{t['id']}", json={"role": "auditor"}).status_code == 403            # auditor reads the audit log; instructors do not
    assert admin.patch(f"/api/users/{t['id']}", json={"role": "auditor"}).json()["role"] == "auditor"
    assert c.get("/api/auth/me").status_code == 401


def test_custom_roles(admin):
    bad = admin.post("/api/roles", json={"key": "x_bad", "name": "Bad", "permissions": [{"permission": "launch.everything"}]})
    assert bad.status_code == 400
    bad = admin.post("/api/roles", json={"key": "x_bad", "name": "Bad", "permissions": [{"permission": "audit.read", "scope": "department"}]})
    assert bad.status_code == 400 and "cannot be limited" in bad.json()["detail"]
    assert admin.post("/api/roles", json={"key": "Bad Key", "name": "Bad"}).status_code == 422
    r = admin.post("/api/roles", json={"key": "store_clerk", "name": "Store clerk", "permissions": [
        {"permission": "equipment.read", "scope": "department"}, {"permission": "catalogue.read"}]})
    assert r.status_code == 201 and not r.json()["builtin"]
    assert admin.post("/api/roles", json={"key": "store_clerk", "name": "Again"}).status_code == 409
    assert admin.patch("/api/roles/instructor", json={"name": "Changed"}).status_code == 400
    assert admin.delete("/api/roles/trainee").status_code == 400
    p = admin.patch("/api/roles/store_clerk", json={"permissions": [{"permission": "equipment.read"}]}).json()
    assert p["permissions"] == [{"permission": "equipment.read", "scope": "all"}]
    make_user("clerk1", "store_clerk")
    assert admin.delete("/api/roles/store_clerk").status_code == 409            # still in use
    # nobody can lock themselves (and possibly everyone) out of role management
    everything = [{"permission": p} for p in PERMISSIONS]
    assert admin.post("/api/roles", json={"key": "deputy_admin", "name": "Deputy", "permissions": everything}).status_code == 201
    make_user("deputy", "deputy_admin")
    d = login("deputy")
    cut = [g for g in everything if g["permission"] != "roles.manage"]
    assert d.patch("/api/roles/deputy_admin", json={"permissions": cut}).status_code == 400
    assert admin.patch("/api/roles/deputy_admin", json={"permissions": cut}).status_code == 200   # someone else may
    assert admin.post("/api/roles", json={"key": "temp_role", "name": "Temp"}).status_code == 201
    assert admin.delete("/api/roles/temp_role").status_code == 204
    assert audit_rows("role.deleted")[-1][1] == "temp_role"
    rows = audit_rows("role.updated")
    assert rows and "equipment.read" in rows[-1][3]


# ---- departments and department scope -----------------------------------------------------------------------------
def test_department_tree_rules(admin):
    top = admin.post("/api/departments", json={"name": "Training Wing (demo)", "code": "TW"}).json()
    sub = admin.post("/api/departments", json={"name": "Range Section (demo)", "code": "TW-R", "parent_id": top["id"]}).json()
    assert admin.post("/api/departments", json={"name": "Other", "code": "TW"}).status_code == 409
    assert admin.post("/api/departments", json={"name": "Orphan", "code": "OR", "parent_id": 99999}).status_code == 404
    assert admin.patch(f"/api/departments/{top['id']}", json={"parent_id": top["id"]}).status_code == 400
    assert admin.patch(f"/api/departments/{top['id']}", json={"parent_id": sub["id"]}).status_code == 400   # no cycles
    assert admin.post("/api/departments", json={"name": "x", "code": "bad code"}).status_code == 422
    assert admin.patch(f"/api/departments/{sub['id']}", json={"description": "Fictional demo unit"}).status_code == 200


def test_department_scope_limits_records(admin):
    def dept(name, code, parent=None):
        return admin.post("/api/departments", json={"name": name, "code": code, "parent_id": parent}).json()["id"]
    a = dept("Alpha Wing (demo)", "AW")
    a1 = dept("Alpha Store (demo)", "AW-S", a)
    b = dept("Bravo Wing (demo)", "BW")
    admin.post("/api/roles", json={"key": "wing_staff", "name": "Wing staff", "permissions": [
        {"permission": "trainees.read", "scope": "department"}, {"permission": "trainees.manage", "scope": "department"},
        {"permission": "equipment.read", "scope": "department"}, {"permission": "equipment.manage", "scope": "department"},
        {"permission": "results.read_all", "scope": "department"}]})
    ids = {}
    for name, d in (("Scope A", a), ("Scope A1", a1), ("Scope B", b), ("Scope None", None)):
        ids[name] = admin.post("/api/trainees", json={"name": name, "department_id": d}).json()["id"]
        admin.post("/api/sessions", json={"soldier": name, "weapon": "AK-47", "mode": "test", "score": 50})
    make_user("wing_a", "wing_staff", department_id=a)
    c = login("wing_a")
    assert c.get("/api/auth/me").json()["permissions"]["trainees.read"] == "department"
    seen = {t["name"] for t in c.get("/api/trainees").json()}
    assert seen == {"Scope A", "Scope A1"}
    new = c.post("/api/trainees", json={"name": "Scope New"}).json()
    assert new["department_id"] == a                                                   # defaults to own department
    assert c.post("/api/trainees", json={"name": "Scope X", "department_id": b}).status_code == 403
    assert c.patch(f"/api/trainees/{ids['Scope B']}", json={"group": "x"}).status_code == 403
    assert c.patch(f"/api/trainees/{ids['Scope A1']}", json={"department_id": b}).status_code == 403   # cannot move it out
    assert c.patch(f"/api/trainees/{ids['Scope A1']}", json={"group": "G1"}).status_code == 200
    soldiers = {s["soldier"] for s in c.get("/api/sessions", params={"limit": 500}).json()}
    assert soldiers == {"Scope A", "Scope A1"}
    assert c.get(f"/api/trainees/{ids['Scope B']}/summary").status_code == 403
    assert c.get(f"/api/trainees/{ids['Scope A']}/summary").status_code == 200
    assert c.get("/api/soldiers/Scope B/summary").status_code == 403
    csv_names = {line.split(",")[1] for line in c.get("/api/reports/sessions.csv").text.strip().splitlines()[1:]}
    assert csv_names == {"Scope A", "Scope A1"}
    item_b = admin.post("/api/equipment", json={"kind": "other", "label": "SCOPE-B-1", "department_id": b}).json()
    assert c.post(f"/api/equipment/{item_b['id']}/maintenance", json={"action": "x"}).status_code == 403
    assert c.get(f"/api/equipment/{item_b['id']}/inspections").status_code == 403
    mine = c.post("/api/equipment", json={"kind": "other", "label": "SCOPE-A-1"}).json()
    assert mine["department_id"] == a and [i["label"] for i in c.get("/api/equipment").json()] == ["SCOPE-A-1"]


# ---- audit log -------------------------------------------------------------------------------------------------
def test_every_write_is_audited(admin, inst):
    me = inst.get("/api/auth/me").json()
    t = inst.post("/api/trainees", json={"name": "Audited Trainee"}).json()
    inst.patch(f"/api/trainees/{t['id']}", json={"group": "Course 9"})
    e = inst.post("/api/exercises", json={"title": "Audited exercise"}).json()
    inst.patch(f"/api/exercises/{e['id']}", json={"status": "open"})
    inst.post(f"/api/exercises/{e['id']}/assign", json={"trainee_ids": [t["id"]]})
    inst.delete(f"/api/exercises/{e['id']}/assign/{t['id']}")
    i = inst.post("/api/equipment", json={"kind": "ak47", "label": "AUD-1"}).json()
    inst.patch(f"/api/equipment/{i['id']}", json={"status": "in_repair"})
    inst.post(f"/api/equipment/{i['id']}/inspections", json={"result": "pass"})
    inst.post(f"/api/equipment/{i['id']}/maintenance", json={"action": "Cleaned"})
    TestClient(app).post("/api/sessions", json={"soldier": "Audited Trainee", "weapon": "AK-47", "mode": "test", "score": 5})
    u = inst.post("/api/users", json={"username": "aud_user", "role": "trainee", "password": PASSWORD}).json()
    inst.patch(f"/api/users/{u['id']}", json={"password": "a different long password"})
    TestClient(app).post("/api/auth/login", json={"username": "aud_user", "password": "wrong password!!"})
    TestClient(app).post("/api/auth/login", json={"username": "MySecretPass99", "password": "wrong password!!"})
    for action in ("trainee.created", "trainee.updated", "exercise.created", "exercise.updated", "exercise.assigned", "exercise.unassigned",
                   "equipment.created", "equipment.updated", "equipment.inspected", "equipment.maintained", "session.recorded",
                   "user.created", "user.updated", "auth.login", "auth.login_failed"):
        assert audit_rows(action), action
    who, _, before, after, _ = audit_rows("trainee.updated")[-1]
    assert who == me["username"] and '"group": ""' in before and '"group": "Course 9"' in after
    assert "status" in audit_rows("equipment.updated")[-1][3]
    assert audit_rows("session.recorded")[-1][0] == ""                                   # recorded by the trainer, no login
    reset = audit_rows("user.updated")[-1]
    assert '"password_reset": true' in reset[3]
    with closing(sqlite3.connect(db_path())) as db:
        dump = " ".join(str(r) for r in db.execute("SELECT before, after, summary FROM audit_log"))
    assert "MySecretPass99" not in dump                                                  # unknown typed names are not kept
    assert [r[4] for r in audit_rows("auth.login_failed")][-2:] == ["Failed login for aud_user", "Failed login for an unknown username"]
    assert "scrypt$" not in dump and "a different long password" not in dump and PASSWORD not in dump   # never secrets
    assert inst.get("/api/audit").status_code == 403                                     # instructors do not read the audit log
    rows = admin.get("/api/audit", params={"action": "equipment.", "limit": 3}).json()
    assert len(rows) == 3 and all(r["action"].startswith("equipment.") for r in rows) and rows[0]["id"] > rows[-1]["id"]
    older = admin.get("/api/audit", params={"before_id": rows[-1]["id"], "limit": 1}).json()
    assert older and older[0]["id"] < rows[-1]["id"] and older[0]["at"].endswith(("Z", "+00:00"))   # times are UTC-aware


def test_failed_change_leaves_no_audit_entry(inst):
    before = len(audit_rows("trainee.created"))
    inst.post("/api/trainees", json={"name": "Dup Check"})
    assert inst.post("/api/trainees", json={"name": "dup check"}).status_code == 409
    assert len(audit_rows("trainee.created")) == before + 1


# ---- events ----------------------------------------------------------------------------------------------------
def test_events_reach_subscribers_after_commit(admin, inst):
    got = []
    off = events.subscribe("trainee.", got.append)
    try:
        inst.post("/api/trainees", json={"name": "Event Trainee"})
        inst.post("/api/trainees", json={"name": "event trainee"})   # refused: nothing committed, nothing published
        inst.post("/api/exercises", json={"title": "Not a trainee event"})
    finally:
        off()
    assert [(e["type"], e["payload"]["after"]["name"]) for e in got] == [("trainee.created", "Event Trainee")]
    assert got[0]["id"] > 0 and got[0]["actor_id"] == inst.get("/api/auth/me").json()["id"]
    assert admin.get("/api/events", params={"type": "trainee.created"}).json()
    with closing(sqlite3.connect(db_path())) as db:
        last = db.execute("SELECT max(id) FROM events").fetchone()[0]
    inst.post("/api/trainees", json={"name": "Event Trainee 2"})
    new = admin.get("/api/events", params={"since_id": last}).json()
    assert [e["type"] for e in new] == ["trainee.created"] and new[0]["payload"]["after"]["name"] == "Event Trainee 2"


def test_a_failing_subscriber_does_not_break_the_request(inst):
    def boom(e):
        raise RuntimeError("subscriber bug")
    off = events.subscribe("", boom)
    try:
        assert inst.post("/api/trainees", json={"name": "Still Saved"}).status_code == 201
    finally:
        off()


# ---- catalogue -------------------------------------------------------------------------------------------------
def test_catalogue(admin, inst):
    make_user("cat_trainee", "trainee")
    tr = login("cat_trainee")
    all_ = tr.get("/api/catalogue").json()
    assert len(all_) == 77 and {c["kind"] for c in all_} == {"operation", "training"}
    assert all(c["notes"] for c in all_ if c["status"] != "not_built")
    # migration 0012 brought the seed up to date with what is built and tested; each note says owner review is pending
    assert [sum(c["status"] == s for c in all_) for s in ("available", "partial", "not_built")] == [77, 0, 0]
    assert all("owner review pending" in c["notes"] for c in all_ if c["code"] != "OP-H4")
    assert next(c for c in all_ if c["code"] == "OP-C1")["features"][0] == "op:flood"
    assert {c["code"] for c in tr.get("/api/catalogue", params={"q": "jungle"}).json()} == {"OP-A1", "OP-A3"}
    assert len(tr.get("/api/catalogue", params={"kind": "training"}).json()) == 14
    assert tr.get("/api/catalogue", params={"status": "done"}).status_code == 422
    jungle = next(c for c in all_ if c["code"] == "OP-A1")
    assert inst.patch(f"/api/catalogue/{jungle['id']}", json={"status": "available"}).status_code == 403
    assert admin.patch(f"/api/catalogue/{jungle['id']}", json={"status": "not_built", "notes": ""}).json()["status"] == "not_built"
    assert admin.patch(f"/api/catalogue/{jungle['id']}", json={"status": "available"}).status_code == 400   # evidence needed
    r = admin.patch(f"/api/catalogue/{jungle['id']}", json={"description": "Dense tropical jungle (Phase 4)"})
    assert r.status_code == 200 and r.json()["status"] == "not_built"
    assert audit_rows("catalogue.updated")[-1][1] == "OP-A1"
    _, _, before, after, _ = audit_rows("catalogue.updated")[-1]
    assert '"updated_at": "' in before and before.count("+00:00") == after.count("+00:00") == 1   # both sides in UTC
    assert admin.patch("/api/catalogue/99999", json={"notes": "x"}).status_code == 404
