"""Expansion Phase 6 (personnel and institutional life): profiles, schedule rules, attendance, accommodation,
protected medical and welfare records, fitness scoring, approval of changes, readiness, training -> schedule."""
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import fitness
from helpers import PASSWORD, make_user


def login(username):
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"username": username, "password": PASSWORD}).status_code == 200
    return c


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


@pytest.fixture(scope="module")
def staff():
    with TestClient(app):
        for u, role in (("p_admin", "admin"), ("p_inst1", "instructor"), ("p_inst2", "instructor"), ("p_med", "medical_officer"),
                        ("p_aud", "auditor"), ("p_tr", "trainee")):
            make_user(u, role)
        yield {k: login("p_" + k) for k in ("admin", "inst1", "inst2", "med", "aud", "tr")}


T0 = datetime(2027, 3, 1, 6, 0, tzinfo=timezone.utc)


def iso(h):
    return (T0 + timedelta(hours=h)).isoformat()


def test_fitness_engine_is_explained_and_needs_evidence():
    r = fitness.score({"run_3km_s": 990, "pushups": 35})
    assert [p["percent"] for p in r["breakdown"]] == [50.0, 50.0] and r["score"] == 50.0 and r["category"] == "satisfactory"
    assert "between" in r["breakdown"][0]["explanation"]
    with pytest.raises(fitness.NotScored):
        fitness.score({"pushups": 40})
    assert fitness.score({"run_3km_s": 600, "situps": 90})["score"] == 100.0      # clamped, not over 100
    assert fitness.trend([50, 60, 70]) == "improving" and fitness.trend([70]) == "not enough results"


def test_personnel_workflows(staff):
    i1, i2, med, aud, tr, admin = staff["inst1"], staff["inst2"], staff["med"], staff["aud"], staff["tr"], staff["admin"]
    assert tr.get("/api/r/personnel").status_code == 403
    a = ok(i1.post("/api/r/personnel", json={"service_no": "TS-9001", "full_name": "Ana Example", "grade": "corporal"}), 201)
    assert a["simulated"] is True
    assert i1.post("/api/r/personnel", json={"service_no": "TS-9002", "full_name": "Real", "simulated": False}).status_code == 422
    b = ok(i1.post("/api/r/personnel", json={"service_no": "TS-9003", "full_name": "Ben Example"}), 201)
    # protected fields change only through approved requests
    assert i1.patch(f"/api/r/personnel/{a['id']}", json={"grade": "sergeant"}).status_code == 409
    ok(i1.patch(f"/api/r/personnel/{a['id']}", json={"full_name": "Ana Example-Two"}))
    c = ok(i1.post(f"/api/personnel/{a['id']}/changes", json={"field": "grade", "value": "sergeant", "reason": "Promotion board"}), 201)
    assert i1.post(f"/api/personnel/{a['id']}/changes", json={"field": "grade", "value": "major", "reason": "dup"}).status_code == 409
    assert i1.post(f"/api/personnel-changes/{c['id']}/approve", json={}).status_code == 403        # not the requester
    assert aud.post(f"/api/personnel-changes/{c['id']}/approve", json={}).status_code == 403       # no permission
    ok(i2.post(f"/api/personnel-changes/{c['id']}/approve", json={"note": "Board result seen"}))
    assert ok(i1.get(f"/api/r/personnel/{a['id']}"))["grade"] == "sergeant"
    assert i2.post(f"/api/personnel-changes/{c['id']}/reject", json={}).status_code == 409

    # schedule: overlaps, long duty and short rest are refused
    d1 = ok(i1.post("/api/r/schedule_entries", json={"personnel_id": a["id"], "kind": "duty", "title": "Gate duty", "starts_at": iso(0), "ends_at": iso(8)}), 201)
    r = i1.post("/api/r/schedule_entries", json={"personnel_id": a["id"], "kind": "training", "title": "Map class", "starts_at": iso(7), "ends_at": iso(9)})
    assert r.status_code == 409 and "conflict" in r.json()["detail"]
    r = i1.post("/api/r/schedule_entries", json={"personnel_id": a["id"], "kind": "duty", "title": "Night duty", "starts_at": iso(12), "ends_at": iso(18)})
    assert r.status_code == 409 and "rest" in r.json()["detail"]
    assert i1.post("/api/r/schedule_entries", json={"personnel_id": a["id"], "kind": "duty", "title": "Long", "starts_at": iso(30), "ends_at": iso(44)}).status_code == 409
    ok(i1.post("/api/r/schedule_entries", json={"personnel_id": a["id"], "kind": "rest", "title": "Rest", "starts_at": iso(8), "ends_at": iso(16)}), 201)
    ok(i1.post("/api/r/schedule_entries", json={"personnel_id": b["id"], "kind": "duty", "title": "Gate duty", "starts_at": iso(0), "ends_at": iso(8)}), 201)
    roster = ok(i1.get("/api/personnel/roster", params={"at": iso(2)}))
    states = {p["service_no"]: p["state"] for p in roster["people"]}
    assert states["TS-9001"] == "duty" and roster["counts"]["duty"] >= 2
    wk = ok(i1.get(f"/api/personnel/{a['id']}/week", params={"start": "2027-03-01"}))
    assert wk["hours"]["duty"] == 8 and wk["hours"]["rest"] == 8 and len(wk["days"][0]["entries"]) == 2

    # attendance closes the entry
    ok(i1.post("/api/r/personnel_attendance", json={"personnel_id": a["id"], "day": "2027-03-01", "entry_id": d1["id"], "status": "present"}), 201)
    assert ok(i1.get(f"/api/r/schedule_entries/{d1['id']}"))["status"] == "done"
    assert i1.post("/api/r/personnel_attendance", json={"personnel_id": b["id"], "day": "2027-03-01", "entry_id": d1["id"], "status": "present"}).status_code == 422

    # accommodation: kind, capacity, one bed per person
    dining = ok(i1.post("/api/r/facilities", json={"name": "P6 Dining hall", "kind": "dining", "capacity": 80}), 201)
    bar = ok(i1.post("/api/r/facilities", json={"name": "P6 Barracks", "kind": "barracks", "capacity": 1}), 201)
    assert i1.post("/api/r/accommodation", json={"personnel_id": a["id"], "facility_id": dining["id"], "starts_on": "2027-03-01"}).status_code == 422
    ok(i1.post("/api/r/accommodation", json={"personnel_id": a["id"], "facility_id": bar["id"], "room": "1", "bed": "A", "starts_on": "2027-03-01"}), 201)
    r = i1.post("/api/r/accommodation", json={"personnel_id": b["id"], "facility_id": bar["id"], "room": "1", "bed": "B", "starts_on": "2027-03-01"})
    assert r.status_code == 409 and "full" in r.json()["detail"]
    ok(i1.post("/api/r/meal_records", json={"personnel_id": a["id"], "day": "2027-03-01", "meal": "lunch", "facility_id": dining["id"], "water_litres": 1.5}), 201)
    assert i1.post("/api/r/meal_records", json={"personnel_id": a["id"], "day": "2027-03-01", "meal": "lunch", "facility_id": bar["id"]}).status_code == 422

    # fitness is scored by the server; typed scores are not accepted
    assert i1.post("/api/r/fitness_assessments", json={"personnel_id": a["id"], "day": "2027-03-02", "pushups": 30}).status_code == 422
    assert i1.post("/api/r/fitness_assessments", json={"personnel_id": a["id"], "day": "2027-03-02", "pushups": 30, "situps": 40, "score": 99}).status_code == 422
    f = ok(i1.post("/api/r/fitness_assessments", json={"personnel_id": a["id"], "day": "2027-03-02", "run_3km_s": 900, "pushups": 50}), 201)
    assert f["score"] == round((66.7 + 80) / 2, 1) and f["breakdown"]

    # protected records: medical only for medical staff, welfare only for welfare staff
    assert i1.post("/api/r/medical_status", json={"personnel_id": a["id"], "category": "fit"}).status_code == 403
    ok(med.post("/api/r/medical_status", json={"personnel_id": a["id"], "category": "limited", "restrictions": "No running 2 weeks",
                                               "notes": "confidential"}), 201)
    assert i1.get("/api/r/medical_status").status_code == 403 and aud.get("/api/r/medical_status").status_code == 403
    assert med.get("/api/r/welfare_records").status_code == 403
    ok(i1.post("/api/r/welfare_records", json={"personnel_id": a["id"], "day": "2027-03-01", "category": "family", "summary": "x"}), 201)
    s = ok(i1.get(f"/api/personnel/{a['id']}/summary"))
    assert s["medical_category"] == "limited" and "medical" not in s and s["welfare_open"] == 1
    assert s["accommodation"]["facility"] == "P6 Barracks" and s["fitness"]["latest"]["score"] == f["score"]
    s = ok(med.get(f"/api/personnel/{a['id']}/summary"))
    assert s["medical"]["restrictions"] == "No running 2 weeks" and s["welfare_open"] is None
    s = ok(aud.get(f"/api/personnel/{a['id']}/summary"))
    assert "medical" not in s and s["welfare_open"] is None
    meta = {m["name"] for m in ok(i1.get("/api/meta/resources"))}
    assert "welfare_records" in meta and "medical_status" not in meta
    rd = ok(admin.get("/api/personnel/readiness"))
    assert rd["people"] >= 2 and rd["medical"].get("limited", 0) >= 1 and "explanation" in rd

    # every change is audited
    log = ok(admin.get("/api/audit", params={"limit": 200}))
    acts = {x["action"] for x in (log["items"] if isinstance(log, dict) else log)}
    assert {"personnel.created", "personnel_change.requested", "personnel_change.approved", "schedule_entry.created",
            "medical_status.created", "fitness_assessment.created"} <= acts


def test_course_session_reaches_the_schedule(staff):
    i1 = staff["inst1"]
    t = ok(i1.post("/api/trainees", json={"name": "P6 Trainee"}), 201)
    p = ok(i1.post("/api/r/personnel", json={"service_no": "TS-9010", "full_name": "Cara Example", "trainee_id": t["id"]}), 201)
    q = ok(i1.post("/api/r/personnel", json={"service_no": "TS-9011", "full_name": "Dan Example"}), 201)
    assert i1.post("/api/r/personnel", json={"service_no": "TS-9012", "full_name": "Dup", "trainee_id": t["id"]}).status_code == 409
    course = ok(i1.post("/api/r/courses", json={"code": "P6-NAV", "title": "Navigation", "category": "TR-M"}), 201)
    ok(i1.post("/api/r/enrollments", json={"course_id": course["id"], "trainee_id": t["id"]}), 201)
    s = ok(i1.post("/api/r/course_sessions", json={"course_id": course["id"], "title": "Map reading 1", "starts_at": iso(200), "ends_at": iso(202)}), 201)
    r = ok(i1.post(f"/api/course-sessions/{s['id']}/schedule-personnel"))
    assert r["added"] == ["TS-9010"] and q["service_no"] not in r["added"]
    assert ok(i1.post(f"/api/course-sessions/{s['id']}/schedule-personnel"))["skipped"][0]["reason"] == "already scheduled"
    e = ok(i1.get("/api/r/schedule_entries", params={"personnel_id": p["id"]}))["items"]
    assert e[0]["course_session_id"] == s["id"] and e[0]["kind"] == "training"
    assert ok(i1.get(f"/api/personnel/{p['id']}/summary"))["training"] is not None


def test_world_roster_for_the_3d_trainer(staff):
    """Gap 2: personnel records drive the 3D characters. Readiness-level fields only, scoped, login required."""
    i1, tr = staff["inst1"], staff["tr"]
    p = ok(i1.post("/api/r/personnel", json={"service_no": "TS-9020", "full_name": "Eve Example", "grade": "corporal",
                                               "position": "Section medic"}), 201)
    ok(i1.post("/api/r/schedule_entries", json={"personnel_id": p["id"], "kind": "fitness", "title": "Morning run",
                                                "starts_at": iso(500), "ends_at": iso(501)}), 201)
    w = ok(i1.get("/api/personnel/world", params={"at": iso(500.5)}))
    me = next(x for x in w["people"] if x["service_no"] == "TS-9020")
    assert me["state"] == "fitness" and me["grade"] == "corporal" and me["position"] == "Section medic"
    assert me["until"].startswith((T0 + timedelta(hours=501)).date().isoformat())
    assert w["linked"] is True and set(me) == {"id", "service_no", "name", "grade", "position", "department", "state", "text", "until"}   # nothing private
    later = next(x for x in ok(i1.get("/api/personnel/world", params={"at": iso(510)}))["people"] if x["service_no"] == "TS-9020")
    assert later["state"] == "available" and later["until"] is None
    assert len(ok(i1.get("/api/personnel/world", params={"limit": 1}))["people"]) == 1
    # no permission or no login: an empty list with the reason (the trainer keeps fictional characters)
    assert ok(tr.get("/api/personnel/world")) | {"at": None} == {"at": None, "people": [], "linked": False, "reason": "no personnel permission"}
    assert ok(TestClient(app).get("/api/personnel/world"))["reason"] == "not logged in to the dashboard"
