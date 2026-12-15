"""Phase 6: migrations, login, permissions, trainees, exercises, equipment records, reports."""
from contextlib import closing
import csv
import io
import shutil
import sqlite3
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.auth.security import Lockout, hash_password, verify_password
from app.database.migrate import upgrade
from app.main import app
from helpers import PASSWORD, make_user, migration_head


@pytest.fixture(scope="module")
def inst():
    with TestClient(app) as c:
        make_user("inst", "instructor")
        assert c.post("/api/auth/login", json={"username": "inst", "password": PASSWORD}).status_code == 200
        yield c


def login(username, password=PASSWORD):
    c = TestClient(app)
    r = c.post("/api/auth/login", json={"username": username, "password": password})
    return c, r


# ---- migrations ---------------------------------------------------------------------------------------
def test_legacy_database_is_kept_and_backed_up():
    d = Path(tempfile.mkdtemp(prefix="tacsim-mig-"))
    f = d / "old.db"
    with closing(sqlite3.connect(f)) as db, db:   # the schema the app created before Alembic (create_all)
        db.execute("CREATE TABLE training_sessions (id INTEGER PRIMARY KEY, soldier VARCHAR(40) NOT NULL, weapon VARCHAR(40) NOT NULL,"
                   " mode VARCHAR(20) NOT NULL, position VARCHAR(20) NOT NULL, score INTEGER NOT NULL, shots INTEGER NOT NULL,"
                   " hits INTEGER NOT NULL, accuracy FLOAT NOT NULL, duration_s INTEGER NOT NULL, rating VARCHAR(30) NOT NULL,"
                   " details JSON NOT NULL, created_at DATETIME NOT NULL)")
        db.execute("INSERT INTO training_sessions VALUES (1,'Old','AK-47','test','',50,10,5,50.0,30,'Fail','{}','2026-10-01 08:00:00')")
    r = upgrade("sqlite+aiosqlite:///" + f.as_posix())
    assert r["legacy"] and r["from"] == "0001" and r["to"] == migration_head() and r["backup"]
    with closing(sqlite3.connect(r["backup"])) as db, db:
        assert db.execute("SELECT count(*) FROM training_sessions").fetchone() == (1,)
    with closing(sqlite3.connect(f)) as db, db:
        assert db.execute("SELECT soldier, score, trainee_id FROM training_sessions").fetchall() == [("Old", 50, None)]
        assert db.execute("SELECT version_num FROM alembic_version").fetchone() == (migration_head(),)
    assert upgrade("sqlite+aiosqlite:///" + f.as_posix())["backup"] is None   # nothing pending: no new backup
    shutil.rmtree(d, ignore_errors=True)


def test_models_match_migrations():
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext
    from sqlalchemy import create_engine

    import app.models.platform  # noqa: F401
    import app.models.session  # noqa: F401
    from app.database.session import Base
    d = Path(tempfile.mkdtemp(prefix="tacsim-cmp-"))
    url = "sqlite:///" + (d / "c.db").as_posix()
    upgrade(url)
    e = create_engine(url)
    with e.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn, opts={"render_as_batch": True}), Base.metadata)
    e.dispose()
    # only differences that matter: tables or columns missing on either side
    real = [x for x in diff if x[0] in ("add_table", "remove_table", "add_column", "remove_column")]
    assert real == [], real


# ---- passwords and login -----------------------------------------------------------------------------
def test_password_hashing():
    h = hash_password("a long password")
    assert h.startswith("scrypt$") and "a long password" not in h
    assert verify_password("a long password", h) and not verify_password("a long passworD", h)
    assert not verify_password("x", "not-a-hash")


def test_login_logout_and_me(inst):
    make_user("inst2", "instructor")
    c, r = login("inst2")
    assert r.status_code == 200 and r.json()["role"] == "instructor" and "password_hash" not in r.json()
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert c.get("/api/auth/me").json()["username"] == "inst2"
    assert c.post("/api/auth/logout").status_code == 204
    assert c.get("/api/auth/me").status_code == 401


def test_wrong_password_and_lockout(inst):
    make_user("locky", "instructor")
    for _ in range(Lockout.LIMIT):
        assert login("locky", "wrong password!!")[1].status_code == 401
    assert login("locky")[1].status_code == 429   # even the right password is refused while locked
    assert login("nobody-here", "whatever pass")[1].status_code == 401


def test_bearer_token_not_issued_in_body(inst):
    _, r = login("inst")
    assert "token" not in r.text


# ---- permissions ---------------------------------------------------------------------------------------
def test_anonymous_access():
    with TestClient(app) as c:
        assert c.get("/api/sessions").status_code == 401
        assert c.get("/api/trainees").status_code == 401
        assert c.get("/api/equipment").status_code == 401
        assert c.get("/api/reports/sessions.csv").status_code == 401
        assert c.get("/api/leaderboard").status_code == 200          # the trainer's board stays public
        assert c.post("/api/sessions", json={"soldier": "Anon", "weapon": "AK-47", "mode": "test"}).status_code == 201


def test_trainee_sees_only_own_results(inst):
    a = inst.post("/api/trainees", json={"name": "Ana Trainee", "group": "Course 1"}).json()
    b = inst.post("/api/trainees", json={"name": "Ben Trainee", "group": "Course 1"}).json()
    assert inst.post("/api/users", json={"username": "ana", "role": "trainee", "password": PASSWORD, "trainee_id": a["id"]}).status_code == 201
    for name, score in (("Ana Trainee", 70), ("ben trainee", 90)):   # name matching is case-insensitive
        s = inst.post("/api/sessions", json={"soldier": name, "weapon": "AK-47", "mode": "test", "score": score, "shots": 10, "hits": 7}).json()
        assert s["trainee_id"] == (a["id"] if score == 70 else b["id"])
    c, r = login("ana")
    assert r.status_code == 200
    rows = c.get("/api/sessions", params={"limit": 500}).json()
    assert rows and all(x["trainee_id"] == a["id"] for x in rows)
    assert c.get(f"/api/trainees/{a['id']}/summary").status_code == 200
    assert c.get(f"/api/trainees/{b['id']}/summary").status_code == 403
    assert c.get("/api/soldiers/Ben Trainee/summary").status_code == 403
    assert c.get("/api/trainees").status_code == 403
    assert c.post("/api/exercises", json={"title": "x"}).status_code == 403
    assert c.post("/api/users", json={"username": "evil", "role": "instructor", "password": PASSWORD}).status_code == 403
    csv_rows = list(csv.reader(io.StringIO(c.get("/api/reports/sessions.csv", params={"trainee_id": b["id"]}).text)))
    assert len(csv_rows) > 1 and all(r[1] == "Ana Trainee" for r in csv_rows[1:])   # the trainee filter is forced to self


def test_accounts_management(inst):
    assert inst.post("/api/users", json={"username": "short", "role": "trainee", "password": "short"}).status_code == 400
    assert inst.post("/api/users", json={"username": "bad name!", "role": "trainee", "password": PASSWORD}).status_code == 422
    u = inst.post("/api/users", json={"username": "temp_inst", "role": "instructor", "password": PASSWORD}).json()
    assert inst.post("/api/users", json={"username": "temp_inst", "role": "instructor", "password": PASSWORD}).status_code == 409
    c, _ = login("temp_inst")
    assert c.get("/api/auth/me").status_code == 200
    assert inst.patch(f"/api/users/{u['id']}", json={"active": False}).json()["active"] is False
    assert c.get("/api/auth/me").status_code == 401   # deactivation ends the sessions
    me = inst.get("/api/auth/me").json()
    assert inst.patch(f"/api/users/{me['id']}", json={"active": False}).status_code == 400


def test_password_change(inst):
    make_user("changer", "instructor")
    c, _ = login("changer")
    assert c.post("/api/auth/password", json={"old_password": "wrong one!!", "new_password": "another long password"}).status_code == 400
    assert c.post("/api/auth/password", json={"old_password": PASSWORD, "new_password": "tiny"}).status_code == 400
    assert c.post("/api/auth/password", json={"old_password": PASSWORD, "new_password": "another long password"}).status_code == 204
    assert login("changer")[1].status_code == 401 and login("changer", "another long password")[1].status_code == 200


# ---- exercises -------------------------------------------------------------------------------------------
def test_exercise_flow_and_trainer_link(inst):
    t = inst.post("/api/trainees", json={"name": "Cy Trainee"}).json()
    assert inst.post("/api/trainees", json={"name": "cy trainee"}).status_code == 409
    bad = inst.post("/api/exercises", json={"title": "Bad", "weather": "snow"})
    assert bad.status_code == 422
    e = inst.post("/api/exercises", json={"title": "Village range day", "environment": "village", "time_of_day": "dawn",
                                          "weather": "mist", "activities": ["test", "fibua"], "scheduled_for": "2026-12-20"}).json()
    assert e["status"] == "planned"
    assert inst.post(f"/api/exercises/{e['id']}/assign", json={"trainee_ids": [t["id"]]}).status_code == 204
    assert inst.post(f"/api/exercises/{e['id']}/assign", json={"trainee_ids": [99999]}).status_code == 404
    anon = TestClient(app)
    assert anon.get("/api/exercises/active", params={"soldier": "Cy Trainee"}).json() is None   # not open yet
    inst.patch(f"/api/exercises/{e['id']}", json={"status": "open"})
    act = anon.get("/api/exercises/active", params={"soldier": "cy trainee"}).json()
    assert act == {"id": e["id"], "title": "Village range day", "environment": "village", "time_of_day": "dawn", "weather": "mist", "activities": ["test", "fibua"]}
    s = anon.post("/api/sessions", json={"soldier": "Cy Trainee", "weapon": "AK-47", "mode": "test", "score": 80, "shots": 10, "hits": 8}).json()
    assert s["exercise_id"] == e["id"] and s["trainee_id"] == t["id"]
    p = inst.get(f"/api/exercises/{e['id']}/participation").json()
    row = p["trainees"][0]
    assert row["name"] == "Cy Trainee" and row["sessions"] == 1 and row["modes_done"] == ["test"] and row["modes_missing"] == ["fibua"]
    inst.patch(f"/api/exercises/{e['id']}", json={"status": "closed"})
    s2 = anon.post("/api/sessions", json={"soldier": "Cy Trainee", "weapon": "AK-47", "mode": "test"}).json()
    assert s2["exercise_id"] is None and s2["trainee_id"] == t["id"]
    assert inst.delete(f"/api/exercises/{e['id']}/assign/{t['id']}").status_code == 204
    assert inst.get(f"/api/exercises/{e['id']}/participation").json()["trainees"] == []


# ---- equipment ---------------------------------------------------------------------------------------------
def test_equipment_records(inst):
    i = inst.post("/api/equipment", json={"kind": "ak47", "label": "TM-AK-001", "location": "Store A"}).json()
    assert inst.post("/api/equipment", json={"kind": "ak47", "label": "TM-AK-001"}).status_code == 409
    assert inst.post("/api/equipment", json={"kind": "ak47", "label": "X", "status": "lost"}).status_code == 422
    r = inst.post(f"/api/equipment/{i['id']}/inspections", json={"result": "fail", "checklist": [{"item": "All parts present", "ok": False}], "notes": "Magazine missing"})
    assert r.status_code == 201 and r.json()["inspector_id"] is not None
    assert inst.patch(f"/api/equipment/{i['id']}", json={"status": "in_repair"}).json()["status"] == "in_repair"
    assert inst.post(f"/api/equipment/{i['id']}/maintenance", json={"action": "Replacement magazine fitted"}).status_code == 201
    assert len(inst.get(f"/api/equipment/{i['id']}/inspections").json()) == 1
    assert inst.get(f"/api/equipment/{i['id']}/maintenance").json()[0]["action"] == "Replacement magazine fitted"
    assert inst.post("/api/equipment/99999/maintenance", json={"action": "x"}).status_code == 404


# ---- reports ---------------------------------------------------------------------------------------------
def test_csv_report_is_safe_for_spreadsheets(inst):
    inst.post("/api/sessions", json={"soldier": "=HYPERLINK(1)", "weapon": "@SUM(A1)", "mode": "test", "score": -5})
    text = inst.get("/api/reports/sessions.csv").text
    rows = list(csv.reader(io.StringIO(text)))
    bad = [r for r in rows if r[1].endswith("HYPERLINK(1)")][0]
    assert bad[1] == "'=HYPERLINK(1)" and bad[2] == "'@SUM(A1)" and bad[5] == "-5"   # formulas neutralised, numbers kept


# ---- persistence -----------------------------------------------------------------------------------------
def test_data_survives_server_restart():
    import asyncio

    from app.database.session import engine
    make_user("restart_inst", "instructor")
    with TestClient(app) as c:
        c.post("/api/auth/login", json={"username": "restart_inst", "password": PASSWORD})
        t = c.post("/api/trainees", json={"name": "Restart Trainee"}).json()
        c.post("/api/sessions", json={"soldier": "Restart Trainee", "weapon": "AK-47", "mode": "test", "score": 42})
    asyncio.run(engine.dispose())   # drop every pooled connection, as a stopped server would
    with TestClient(app) as c:      # start-up runs the migrations again: nothing pending, nothing lost
        c.post("/api/auth/login", json={"username": "restart_inst", "password": PASSWORD})
        rows = c.get("/api/sessions", params={"trainee_id": t["id"]}).json()
        assert [r["score"] for r in rows] == [42]
        assert any(x["name"] == "Restart Trainee" for x in c.get("/api/trainees").json())
