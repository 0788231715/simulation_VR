"""Expansion Phase 2 (training and scenarios): declared resources, assessment engine, independent review,
certificates, scenario lifecycle, prerequisites, launch into the trainer, history and progress."""
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.assessment import NotAssessed, score, validate_criteria
from helpers import PASSWORD, db_path, make_user


def login(username):
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"username": username, "password": PASSWORD}).status_code == 200
    return c


@pytest.fixture(scope="module")
def staff():
    with TestClient(app):
        make_user("t_admin", "admin")
        make_user("t_inst1", "instructor")
        make_user("t_inst2", "instructor")
        make_user("t_aud", "auditor")
        make_user("t_tr", "trainee")
        yield {k: login(u) for k, u in (("admin", "t_admin"), ("i1", "t_inst1"), ("i2", "t_inst2"), ("aud", "t_aud"), ("tr", "t_tr"))}


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


# ---- the engine on its own ------------------------------------------------------------------------------------
CRIT = [{"key": "drill", "label": "Drill sequence", "weight": 2, "source": "manual", "max": 10, "competency": "Drills"},
        {"key": "acc", "label": "Accuracy", "weight": 1, "source": "trainer", "metric": "accuracy", "target": 80},
        {"key": "safe", "label": "Safety rules", "weight": 1, "source": "manual", "max": 5, "critical": True, "min_percent": 80}]


def test_engine_explains_and_never_invents():
    c = validate_criteria(CRIT)
    r = score(c, 60, manual={"drill": 8, "safe": 5}, trainer={"id": 7, "accuracy": 60})
    assert [b["percent"] for b in r["breakdown"]] == [80.0, 75.0, 100.0]
    assert r["percent"] == round((80 * 2 + 75 + 100) / 4, 1) and r["result"] == "pass"
    assert "trainer result #7" in r["breakdown"][1]["evidence"]
    r = score(c, 60, manual={"drill": 10, "safe": 3}, trainer={"id": 7, "accuracy": 100})   # critical not met
    assert r["result"] == "fail" and any("Critical" in x for x in r["reasons"])
    with pytest.raises(NotAssessed):
        score(c, 60, manual={"drill": 10, "safe": 5})          # no trainer evidence: nothing is assumed
    with pytest.raises(ValueError):
        score(c, 60, manual={"drill": 11, "safe": 5}, trainer={"id": 1, "accuracy": 50})
    with pytest.raises(ValueError):
        validate_criteria([{"key": "x", "label": "X", "source": "trainer", "metric": "speed", "target": 1}])
    assert score(c, 60, manual={"drill": 8, "safe": 5}, trainer={"id": 7, "accuracy": 60}) == \
        score(c, 60, manual={"drill": 8, "safe": 5}, trainer={"id": 7, "accuracy": 60})   # deterministic


# ---- the workflow through the API ------------------------------------------------------------------------------------
def test_training_workflow(staff):
    admin, i1, i2, aud, tr = staff["admin"], staff["i1"], staff["i2"], staff["aud"], staff["tr"]
    meta = {m["name"]: m for m in ok(i1.get("/api/meta/resources"))}
    assert meta["courses"]["can"]["create"] and not meta["attendance"]["can"]["create"]
    assert {m["name"] for m in ok(aud.get("/api/meta/resources"))} >= {"courses", "scenarios"}
    assert all(not m["can"]["manage"] for m in ok(aud.get("/api/meta/resources")))
    assert tr.get("/api/r/courses").status_code == 403 and aud.post("/api/r/courses", json={}).status_code == 403

    fac = ok(i1.post("/api/r/facilities", json={"name": "Hall A (fictional)", "kind": "classroom", "capacity": 30}), 201)
    course = ok(i1.post("/api/r/courses", json={"code": "TR-L-101", "title": "Inert model handling", "category": "TR-L",
                                                 "objectives": ["Name the parts", "Follow the safety rules"]}), 201)
    assert i1.post("/api/r/courses", json={"code": "TR-L-101", "title": "dup", "category": "TR-L"}).status_code == 409
    assert i1.post("/api/r/courses", json={"code": "X", "title": "bad", "category": "TR-Z"}).status_code == 422
    assert i1.post("/api/r/courses", json={"code": "Y", "title": "extra", "category": "TR-A", "surprise": 1}).status_code == 422

    tid = ok(i1.post("/api/trainees", json={"name": "Trainee Alpha (fictional)"}), 201)["id"]
    other = ok(i1.post("/api/trainees", json={"name": "Trainee Bravo (fictional)"}), 201)["id"]
    ok(i1.post("/api/r/enrollments", json={"course_id": course["id"], "trainee_id": tid}), 201)
    assert i1.post("/api/r/enrollments", json={"course_id": course["id"], "trainee_id": tid}).status_code == 409

    t0 = datetime.now(timezone.utc) - timedelta(minutes=30)
    s1 = ok(i1.post("/api/r/course_sessions", json={"course_id": course["id"], "title": "Lesson 1", "facility_id": fac["id"],
                                                     "starts_at": t0.isoformat(), "ends_at": (t0 + timedelta(hours=1)).isoformat()}), 201)
    clash = i1.post("/api/r/course_sessions", json={"course_id": course["id"], "title": "Clash", "facility_id": fac["id"],
                                                   "starts_at": (t0 + timedelta(minutes=30)).isoformat(),
                                                   "ends_at": (t0 + timedelta(hours=2)).isoformat()})
    assert clash.status_code == 409 and "already booked" in clash.text
    assert i1.post("/api/r/course_sessions", json={"course_id": course["id"], "title": "Backwards", "starts_at": t0.isoformat(),
                                                    "ends_at": (t0 - timedelta(hours=1)).isoformat()}).status_code == 422

    bad = i1.put(f"/api/course-sessions/{s1['id']}/attendance", json={"entries": [{"trainee_id": other, "status": "present"}]})
    assert bad.status_code == 422                                   # not enrolled
    att = ok(i1.put(f"/api/course-sessions/{s1['id']}/attendance", json={"entries": [{"trainee_id": tid, "status": "present"}]}))
    assert att["session"]["status"] == "held" and att["attendance"][0]["status"] == "present"

    tpl = ok(i1.post("/api/r/assessments", json={"title": "Handling check", "course_id": course["id"], "pass_mark": 60, "criteria": [
        {"key": "parts", "label": "Names the parts", "weight": 2, "source": "manual", "max": 10, "competency": "Equipment knowledge"},
        {"key": "att", "label": "Attendance", "weight": 1, "source": "attendance"},
        {"key": "safe", "label": "Safety rules", "weight": 1, "source": "manual", "max": 5, "critical": True, "min_percent": 80}]}), 201)
    assert i1.post("/api/r/assessments", json={"title": "Broken", "criteria": [{"key": "a"}]}).status_code == 422

    missing = i1.post("/api/assessment-records", json={"assessment_id": tpl["id"], "trainee_id": tid, "inputs": {"parts": 7}})
    assert missing.status_code == 422 and "Not assessed" in missing.text      # safety value missing
    rec = ok(i1.post("/api/assessment-records", json={"assessment_id": tpl["id"], "trainee_id": tid,
                                                       "inputs": {"parts": 7, "safe": 5}, "feedback": "Good"}), 201)
    assert rec["result"] == "pass" and rec["status"] == "submitted" and rec["percent"] == round((70 * 2 + 100 + 100) / 4, 1)

    assert i1.post(f"/api/assessment-records/{rec['id']}/review", json={"decision": "approve"}).status_code == 403  # own record
    assert i2.post(f"/api/assessment-records/{rec['id']}/certificate").status_code == 409                          # not approved
    ok(i2.post(f"/api/assessment-records/{rec['id']}/review", json={"decision": "approve", "note": "Checked"}))
    assert i2.post(f"/api/assessment-records/{rec['id']}/review", json={"decision": "approve"}).status_code == 409
    cert = ok(i2.post(f"/api/assessment-records/{rec['id']}/certificate"), 201)
    assert cert["number"].startswith("TS-") and i2.post(f"/api/assessment-records/{rec['id']}/certificate").status_code == 409
    enr = ok(i1.get("/api/r/enrollments", params={"trainee_id": tid}))["items"][0]
    assert enr["status"] == "completed" and enr["completed_at"]

    # scenario: author cannot approve; prerequisites; launch; run with independent review
    sc = ok(i1.post("/api/r/scenarios", json={"code": "SC-1", "title": "Range safety walk-through (fictional)", "weather": "mist",
                                               "activities": ["stand"], "prerequisites": ["TR-L-101"], "safety": ["Inert models only"],
                                               "objectives": [{"key": "brief", "text": "Give the safety brief", "weight": 1, "critical": True,
                                                               "competency": "Safety"},
                                                              {"key": "acc", "text": "Reach 50% accuracy", "metric": "accuracy", "target": 50}]}), 201)
    assert sc["status"] == "draft" and sc["created_by"]
    assert i1.post(f"/api/scenarios/{sc['id']}/assign", json={"trainee_ids": [tid]}).status_code == 409   # not approved
    ok(i1.post(f"/api/scenarios/{sc['id']}/submit"))
    assert i1.post(f"/api/scenarios/{sc['id']}/approve", json={}).status_code == 403
    assert ok(i2.post(f"/api/scenarios/{sc['id']}/approve", json={"note": "fine"}))["status"] == "approved"
    blocked = i1.post(f"/api/scenarios/{sc['id']}/assign", json={"trainee_ids": [tid, other]})
    assert blocked.status_code == 409 and "Trainee Bravo" in blocked.text                       # Bravo has no certificate
    ok(i1.post(f"/api/scenarios/{sc['id']}/assign", json={"trainee_ids": [tid]}))
    ex = ok(i1.post(f"/api/scenarios/{sc['id']}/launch", json={}), 201)
    act = ok(TestClient(app).get("/api/exercises/active", params={"soldier": "Trainee Alpha (fictional)"}))
    assert act["id"] == ex["exercise_id"] and act["weather"] == "mist" and act["briefing"]["code"] == "SC-1"
    assert act["briefing"]["safety"] == ["Inert models only"]

    sess = ok(TestClient(app).post("/api/sessions", json={"soldier": "Trainee Alpha (fictional)", "weapon": "ak47", "mode": "stand",
                                                         "score": 50, "shots": 10, "hits": 6, "accuracy": 60, "duration_s": 90}), 201)
    no_evidence = i1.post(f"/api/scenarios/{sc['id']}/runs", json={"trainee_id": tid, "outcomes": {"brief": 1}})
    assert no_evidence.status_code == 422
    run = ok(i1.post(f"/api/scenarios/{sc['id']}/runs", json={"trainee_id": tid, "outcomes": {"brief": 1},
                                                             "trainer_session_id": sess["id"]}), 201)
    assert run["result"] == "pass" and run["percent"] == 100.0
    assert i1.post(f"/api/scenario-runs/{run['id']}/review", json={"decision": "approve"}).status_code == 403
    ok(i2.post(f"/api/scenario-runs/{run['id']}/review", json={"decision": "approve"}))

    # editing an approved scenario sends it back to draft
    assert ok(i1.patch(f"/api/r/scenarios/{sc['id']}", json={"duration_min": 45}))["status"] == "draft"

    hist = ok(i1.get(f"/api/trainees/{tid}/history"))
    kinds = {h["kind"] for h in hist["history"]}
    assert kinds >= {"trainer", "attendance", "assessment", "scenario", "certificate"}
    assert {c["competency"] for c in hist["competencies"]} == {"Equipment knowledge", "Safety"}
    prog = ok(aud.get("/api/training/progress"))
    row = next(c for c in prog["courses"] if c["code"] == "TR-L-101")
    assert row["completed"] == 1 and row["attendance_rate"] == 100.0 and row["passed"] == 1
    assert any(i["username"] == "t_inst1" for i in ok(aud.get("/api/training/instructors")))

    with closing(sqlite3.connect(db_path())) as db:
        actions = {a for (a,) in db.execute("SELECT action FROM audit_log")}
    assert actions >= {"course.created", "attendance.recorded", "assessment.recorded", "assessment.approved", "certificate.issued",
                       "scenario.approved", "scenario.assigned", "scenario.launched", "scenario_run.recorded", "scenario_run.approved"}


def test_department_scope_on_training(staff):
    admin = staff["admin"]
    north = ok(admin.post("/api/departments", json={"name": "Training North (fictional)", "code": "TN"}), 201)
    south = ok(admin.post("/api/departments", json={"name": "Training South (fictional)", "code": "TSO"}), 201)
    ok(admin.post("/api/roles", json={"key": "north_trainer", "name": "North trainer", "permissions": [
        {"permission": "training.read", "scope": "department"}, {"permission": "training.manage", "scope": "department"}]}), 201)
    make_user("t_north", "north_trainer", department_id=north["id"])
    n = login("t_north")
    mine = ok(n.post("/api/r/courses", json={"code": "N-1", "title": "North course", "category": "TR-C"}), 201)
    assert mine["department_id"] == north["id"]                  # placed in the caller's department
    theirs = ok(admin.post("/api/r/courses", json={"code": "S-1", "title": "South course", "category": "TR-C",
                                                    "department_id": south["id"]}), 201)
    codes = {c["code"] for c in ok(n.get("/api/r/courses"))["items"]}
    assert "N-1" in codes and "S-1" not in codes
    assert n.get(f"/api/r/courses/{theirs['id']}").status_code == 403
    assert n.patch(f"/api/r/courses/{theirs['id']}", json={"title": "taken"}).status_code == 403
    assert n.post("/api/r/courses", json={"code": "N-2", "title": "x", "category": "TR-C", "department_id": south["id"]}).status_code == 403
