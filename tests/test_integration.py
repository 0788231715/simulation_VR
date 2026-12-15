"""Expansion Phase 13 (platform integration): the workflow chains across modules, checked end to end through the
API, and the integrated dashboard endpoints (overview by role and department, operations map, activity feed, search,
CSV export, preferences). All data is fictional."""
import csv
import io
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from helpers import PASSWORD, make_user


def login(u):
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"username": u, "password": PASSWORD}).status_code == 200
    return c


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def iso(h):
    return (datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(hours=h)).isoformat()


@pytest.fixture(scope="module")
def env():
    with TestClient(app):
        make_user("g_admin", "admin")
        admin = login("g_admin")
        d1 = ok(admin.post("/api/departments", json={"name": "East wing (fictional)", "code": "GE1"}), 201)["id"]
        d2 = ok(admin.post("/api/departments", json={"name": "West wing (fictional)", "code": "GW1"}), 201)["id"]
        for u, r, d in (("g_inst", "instructor", d1), ("g_inst2", "instructor", d1), ("g_log", "logistics_officer", None), ("g_log2", "logistics_officer", None),
                        ("g_eng", "engineer", None), ("g_med", "medical_officer", None), ("g_coord", "coordinator", None), ("g_tr", "trainee", d1), ("g_aud", "auditor", None)):
            make_user(u, r, department_id=d)
        yield {"d1": d1, "d2": d2, "admin": admin, **{k: login("g_" + k) for k in ("inst", "inst2", "log", "log2", "eng", "med", "coord", "tr", "aud")}}


def test_personnel_schedule_training_assessment(env):
    inst, inst2, admin = env["inst"], env["inst2"], env["admin"]
    tid = ok(inst.post("/api/trainees", json={"name": "Integration Trainee (fictional)"}), 201)["id"]
    p = ok(admin.post("/api/r/personnel", json={"service_no": "TS-G01", "full_name": "Integration Trainee (fictional)", "trainee_id": tid,
                                                "department_id": env["d1"]}), 201)
    fac = ok(inst.post("/api/r/facilities", json={"name": "Integration classroom", "kind": "classroom", "site": "camp"}), 201)
    course = ok(inst.post("/api/r/courses", json={"code": "INT-1", "title": "Map reading (integration)", "category": "TR-A"}), 201)
    ok(inst.post("/api/r/enrollments", json={"course_id": course["id"], "trainee_id": tid}), 201)
    s = ok(inst.post("/api/r/course_sessions", json={"course_id": course["id"], "title": "Map lesson", "facility_id": fac["id"], "starts_at": iso(-2), "ends_at": iso(-1)}), 201)
    sch = ok(admin.post(f"/api/course-sessions/{s['id']}/schedule-personnel"))                       # training -> personnel schedule
    assert sch["added"] == ["TS-G01"]
    entries = ok(admin.get("/api/r/schedule_entries", params={"personnel_id": p["id"]}))["items"]
    assert [x["course_session_id"] for x in entries] == [s["id"]] and entries[0]["facility_id"] == fac["id"]
    ok(inst.put(f"/api/course-sessions/{s['id']}/attendance", json={"entries": [{"trainee_id": tid, "status": "present"}]}))   # schedule -> training attendance
    tpl = ok(inst.post("/api/r/assessments", json={"title": "Map check", "course_id": course["id"], "pass_mark": 60, "criteria": [
        {"key": "att", "label": "Attendance", "weight": 1, "source": "attendance"}, {"key": "grid", "label": "Grid references", "weight": 1, "source": "manual", "max": 10}]}), 201)
    rec = ok(inst.post("/api/assessment-records", json={"assessment_id": tpl["id"], "trainee_id": tid, "inputs": {"grid": 8}}), 201)   # training -> assessment
    assert rec["percent"] == 90 and rec["result"] == "pass"
    ok(inst2.post(f"/api/assessment-records/{rec['id']}/review", json={"decision": "approve", "note": "Checked"}))
    perf = ok(inst.get("/api/analytics/personnel_performance"))                                       # analytics read the stored result
    row = next(r for r in perf["figures"]["rows"] if r["trainee_id"] == tid)
    assert row["assessments"] == 1 and row["assessment_pass_rate"] == 100 and row["attendance_rate"] == 100
    ov = {x["key"]: x for x in ok(inst.get("/api/overview"))["sections"]}
    assert ov["training"]["stats"][1]["value"] >= 1                                                    # active enrolment shows


def test_equipment_inventory_procurement_maintenance(env):
    log, log2, eng = env["log"], env["log2"], env["eng"]
    wh = ok(log.post("/api/r/warehouses", json={"code": "WH-G1", "name": "Integration store", "site": "depot"}), 201)
    loc = ok(log.post("/api/r/storage_locations", json={"warehouse_id": wh["id"], "code": "G-01"}), 201)
    e = ok(log.post("/api/equipment", json={"kind": "radio set (generic)", "label": "EQ-G-001", "category": "communications", "storage_id": loc["id"]}), 201)   # equipment -> inventory location
    it = ok(log.post("/api/r/stock_items", json={"sku": "G-BAT", "name": "Radio battery", "category": "spares", "min_level": 10}), 201)
    rq = ok(log.post("/api/r/requisitions", json={"item_id": it["id"], "quantity": 20, "justification": "Radio spares"}), 201)                         # inventory -> procurement
    ok(log.post(f"/api/requisitions/{rq['id']}/submit"))
    ok(log2.post(f"/api/requisitions/{rq['id']}/approve", json={"note": "Agreed"}))
    sup = ok(log.post("/api/r/suppliers", json={"name": "Integration Supplies (fictional)"}), 201)
    po = ok(log.post(f"/api/requisitions/{rq['id']}/order", json={"supplier_id": sup["id"], "unit_cost": 2}), 201)
    ok(log.post(f"/api/purchase-orders/{po['id']}/deliveries", json={"quantity": 20, "location_id": loc["id"]}), 201)
    lv = ok(log.get("/api/stock/levels", params={"item_id": it["id"]}))
    assert sum(x["quantity"] for x in lv) == 20                                                      # delivery posted to stock
    rp = ok(log.post("/api/repairs", json={"equipment_id": e["id"], "description": "Antenna loose", "out_of_service": True}), 201)   # equipment -> maintenance
    av = {x["label"]: x for x in ok(log.get("/api/assets/availability"))["items"]}
    assert av["EQ-G-001"]["state"] == "in_repair"
    ok(eng.patch(f"/api/r/repair_requests/{rp['id']}", json={"status": "in_progress"}))
    ok(eng.post(f"/api/repairs/{rp['id']}/complete", json={"cost": 5, "resolution": "Antenna refitted"}))
    assert {x["label"]: x for x in ok(log.get("/api/assets/availability"))["items"]}["EQ-G-001"]["available"]
    assert ok(log.get("/api/analytics/maintenance_history"))["figures"]["repairs"] >= 1                # analytics see the repair
    # exports follow the list's scope and filters, refuse protected records, and are audited
    r = log.get("/api/r/stock_items/export.csv", params={"q": "G-BAT"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    rows = list(csv.reader(io.StringIO(r.text)))
    assert rows[0][:3] == ["id", "sku", "name"] and len(rows) == 2 and rows[1][1] == "G-BAT"
    assert env["tr"].get("/api/r/stock_items/export.csv").status_code == 403
    assert env["med"].get("/api/r/medical_incidents/export.csv").status_code == 403
    assert any(x["action"] == "records.exported" for x in ok(env["admin"].get("/api/audit", params={"entity": "stock_item"})))


def test_incidents_communications_medical_humanitarian(env):
    tr, inst, coord, med, log = env["tr"], env["inst"], env["coord"], env["med"], env["log"]
    ok(inst.get("/api/notifications"))
    rp = ok(tr.post("/api/incident-reports", json={"title": "Water leak in block C", "description": "Water on the floor near the stairs.", "category": "facility"}), 201)
    assert any(n["kind"] == "incident_report.submitted" and n["ref_id"] == str(rp["id"]) for n in ok(inst.get("/api/notifications"))["items"])   # incident -> communications
    inc = ok(coord.post("/api/r/emergency_incidents", json={"title": "Flash flood (integration exercise)", "kind": "flood", "site": "town", "started_at": iso(-3)}), 201)
    ok(coord.post(f"/api/emergency/incidents/{inc['id']}/alert", json={"message": "Move to the district hall."}), 201)
    assert any(a["title"].startswith(inc["code"]) for a in ok(tr.get("/api/comms/summary"))["alerts"])
    ok(med.post("/api/medical/incidents/report", json={"kind": "injury", "brief": "Cut hand while sandbagging", "emergency_id": inc["id"]}), 201)   # medical -> incident coordination
    rep = ok(coord.get(f"/api/emergency/incidents/{inc['id']}/report"))
    assert "Cut hand" not in str(rep) and ("medical" in str(rep).lower())
    # humanitarian -> logistics: a distribution issues stock once at close
    wh = ok(log.post("/api/r/warehouses", json={"code": "WH-G2", "name": "Relief store (integration)", "site": "town"}), 201)
    loc = ok(log.post("/api/r/storage_locations", json={"warehouse_id": wh["id"], "code": "R-01"}), 201)
    jc = ok(log.post("/api/r/stock_items", json={"sku": "G-JC", "name": "Water jerrycan", "category": "water"}), 201)
    ok(log.post("/api/stock/movements", json={"kind": "receipt", "item_id": jc["id"], "quantity": 50, "to_location_id": loc["id"]}), 201)
    c = ok(coord.post("/api/r/communities", json={"name": "Riverside (integration, fictional)", "site": "town", "population": 100, "households": 20}), 201)
    h = ok(coord.post("/api/r/households", json={"head_name": "Example Household", "size": 4, "community_id": c["id"], "consent": True}), 201)
    d = ok(coord.post("/api/r/distributions", json={"kind": "water", "community_id": c["id"], "day": iso(0)[:10], "item_id": jc["id"], "location_id": loc["id"], "per_person": 1}), 201)
    ok(coord.post(f"/api/distributions/{d['id']}/open"))
    ok(coord.post(f"/api/distributions/{d['id']}/lines", json={"household_id": h["id"]}), 201)
    ok(coord.post(f"/api/distributions/{d['id']}/close"))
    assert sum(x["quantity"] for x in ok(log.get("/api/stock/levels", params={"item_id": jc["id"]}))) == 46
    assert next(r for r in ok(log.get("/api/analytics/inventory_trends"))["figures"]["rows"] if r["sku"] == "G-JC")["issued"] == 4   # analytics see the issue
    # the map shows the incident, the warehouse and the community at the town point
    m = ok(coord.get("/api/map"))
    town = next(s for s in m["sites"] if s["key"] == "town")
    labels = {i["layer"]: i["label"] for i in town["items"]}
    assert labels["incident"].startswith(inc["code"]) and "Riverside" in labels["community"] and labels["training environment"] == "Urban training area (3D)"
    assert any(i["alert"] for i in town["items"] if i["layer"] == "incident")
    assert "warehouse" in ok(log.get("/api/map"))["layers"]
    assert ok(env["tr"].get("/api/map"))["layers"] == ["training environment"]                       # each layer needs its own permission


def test_environment_reaches_3d_trainer(env):
    """Environmental settings chosen on the platform reach the 3D trainer through the active exercise."""
    inst = env["inst"]
    t = ok(inst.post("/api/trainees", json={"name": "Env Trainee"}), 201)
    e = ok(inst.post("/api/exercises", json={"title": "Jungle navigation (integration)", "environment": "jungle", "weather": "rain", "time_of_day": "dusk",
                                             "activities": ["move"]}), 201)
    assert inst.post(f"/api/exercises/{e['id']}/assign", json={"trainee_ids": [t["id"]]}).status_code == 204
    ok(inst.patch(f"/api/exercises/{e['id']}", json={"status": "open"}))
    a = ok(TestClient(app).get("/api/exercises/active", params={"soldier": "Env Trainee"}))          # the trainer calls this without logging in
    assert (a["environment"], a["weather"], a["time_of_day"]) == ("jungle", "rain", "dusk")


def test_overview_scope_activity_search_preferences(env):
    admin, inst, tr, aud, log = env["admin"], env["inst"], env["tr"], env["aud"], env["log"]
    keys = lambda c, **p: [s["key"] for s in ok(c.get("/api/overview", params=p))["sections"]]
    assert keys(tr) == ["mine"]                                                                       # role-specific
    assert {"mine", "institution", "personnel", "training", "logistics", "incidents", "humanitarian", "analytics"} <= set(keys(admin))
    assert "personnel" not in keys(env["eng"]) and "logistics" in keys(env["eng"])
    assert inst.get("/api/overview", params={"department_id": env["d2"]}).status_code == 200            # instructors are not department-limited
    whole = next(s for s in ok(admin.get("/api/overview"))["sections"] if s["key"] == "personnel")["stats"][0]["value"]
    east = next(s for s in ok(admin.get("/api/overview", params={"department_id": env["d1"]}))["sections"] if s["key"] == "personnel")["stats"][0]["value"]
    west = next(s for s in ok(admin.get("/api/overview", params={"department_id": env["d2"]}))["sections"] if s["key"] == "personnel")["stats"][0]["value"]
    assert east >= 1 and west == 0 and whole >= east                                                   # department-specific
    assert admin.get("/api/overview", params={"department_id": 99999}).status_code == 404
    r = admin.get("/api/overview.csv")
    assert r.status_code == 200 and r.text.startswith("section,measure,value")
    mine = ok(tr.get("/api/activity"))
    assert mine["scope"] == "mine" and all(x["who"] == "g_tr" for x in mine["items"])
    assert ok(aud.get("/api/activity"))["scope"] == "everyone"
    res = {x["resource"]: x for x in ok(log.get("/api/search", params={"q": "G-BAT"}))["results"]}
    assert res["stock_items"]["items"][0]["label"] == "G-BAT"
    assert ok(tr.get("/api/search", params={"q": "G-BAT"}))["results"] == []                          # nothing outside access
    assert tr.get("/api/search", params={"q": "x"}).status_code == 422
    assert ok(tr.get("/api/preferences/theme")) == {}
    ok(tr.put("/api/preferences/theme", json={"theme": "light"}))
    assert ok(tr.get("/api/preferences/theme"))["theme"] == "light"
    assert tr.put("/api/preferences/theme", json={"theme": "neon"}).status_code == 422
    ok(tr.put("/api/preferences/dashboard", json={"hidden": ["mine"], "order": ["mine"], "refresh": False}))
    assert ok(tr.get("/api/preferences/dashboard")) == {"hidden": ["mine"], "order": ["mine"], "refresh": False}
    assert ok(inst.get("/api/preferences/dashboard")) == {}                                           # per account
    assert tr.put("/api/preferences/other", json={}).status_code == 404
    rid = ok(log.post("/api/analysis-reports", json={"kind": "inventory"}), 201)["id"]
    d = log.get(f"/api/analysis-reports/{rid}/download")
    assert d.status_code == 200 and "DRAFT: not approved." in d.text and d.headers["content-type"].startswith("text/markdown")
