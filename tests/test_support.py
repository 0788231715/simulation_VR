"""Expansion Phase 9 (engineering, medical support, emergency coordination): scored inspections that restrict assets,
readings with limits, work orders consuming stock, protected medical incidents, referrals with ambulance transport,
medical cover from the schedule, fictional emergency incidents with situation assessment, resources, shelters,
recovery and the incident report."""
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import support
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
        for u, role in (("s_admin", "admin"), ("s_eng", "engineer"), ("s_med", "medical_officer"), ("s_coord", "coordinator"),
                        ("s_log", "logistics_officer"), ("s_inst", "instructor"), ("s_aud", "auditor")):
            make_user(u, role)
        yield {k: login("s_" + k) for k in ("admin", "eng", "med", "coord", "log", "inst", "aud")}


def test_rules_are_explained():
    good = support.score_inspection("bridge", {"deck": 3, "rails": 3, "supports": 3, "scour": 3, "load_sign": 2})
    assert good["condition"] == "good" and good["suggested_status"] == "operational" and good["score"] == 93.3
    bad = support.score_inspection("bridge", {"deck": 3, "rails": 3, "supports": 3, "scour": 0, "load_sign": 3})
    assert bad["condition"] == "critical" and bad["suggested_status"] == "closed" and "scour" in bad["explanation"].lower()
    with pytest.raises(ValueError):
        support.score_inspection("bridge", {"deck": 3})
    assert support.reading_state("chlorine_mgl", .5) == "ok" and support.reading_state("chlorine_mgl", .2) == "warning" and support.reading_state("tank_level_pct", 10) == "alarm"
    a = support.assess(1200, 300, 12, [{"code": "B1", "kind": "bridge", "condition": "critical"}], "cut")
    assert a["level"] == 3 and a["points"] == 2 + 2 + 2 + 1 + 2 and len(a["factors"]) == 5
    assert support.assess(10, 0, 0, [], "open")["level"] == 1


def test_engineering(staff):
    eng, log, inst, aud = staff["eng"], staff["log"], staff["inst"], staff["aud"]
    assert inst.post("/api/r/infrastructure_assets", json={"code": "X", "name": "x", "kind": "road"}).status_code == 403
    br = ok(eng.post("/api/r/infrastructure_assets", json={"code": "BR-01", "name": "Stream footbridge (fictional)", "kind": "bridge", "site": "camp"}), 201)
    wt = ok(eng.post("/api/r/infrastructure_assets", json={"code": "WS-01", "name": "Camp water system", "kind": "water_system"}), 201)
    assert ok(eng.get("/api/engineering/checklists"))["bridge"]["every_days"] == 90
    assert eng.post("/api/r/infrastructure_inspections", json={"asset_id": br["id"], "day": "2027-02-01", "ratings": {"deck": 3}}).status_code == 422
    ins = ok(eng.post("/api/r/infrastructure_inspections", json={"asset_id": br["id"], "day": "2027-02-01",
                                                                  "ratings": {"deck": 2, "rails": 1, "supports": 2, "scour": 0, "load_sign": 3}}), 201)
    assert ins["condition"] == "critical" and ins["inspector_id"]
    a = ok(eng.get(f"/api/r/infrastructure_assets/{br['id']}"))
    assert a["status"] == "closed" and a["condition"] == "critical" and a["last_inspected"] == "2027-02-01"
    assert eng.post("/api/r/infrastructure_readings", json={"asset_id": br["id"], "metric": "voltage", "value": 230}).status_code == 422
    rd = ok(eng.post("/api/r/infrastructure_readings", json={"asset_id": wt["id"], "metric": "tank_level_pct", "value": 12}), 201)
    assert rd["state"] == "alarm"
    # maintenance request from someone who is not an engineer; completed with materials from stock
    w = ok(inst.post("/api/work-orders/request", json={"asset_id": br["id"], "title": "Repair scour at the east support", "priority": "urgent"}), 201)
    wh = ok(log.post("/api/r/warehouses", json={"code": "WH-S1", "name": "Engineering store"}), 201)
    loc = ok(log.post("/api/r/storage_locations", json={"warehouse_id": wh["id"], "code": "E-01"}), 201)
    gab = ok(log.post("/api/r/stock_items", json={"sku": "GAB-01", "name": "Gabion basket", "category": "spares", "unit_cost": 20}), 201)
    ok(log.post("/api/stock/movements", json={"kind": "receipt", "item_id": gab["id"], "quantity": 10, "to_location_id": loc["id"]}), 201)
    assert eng.patch(f"/api/r/work_orders/{w['id']}", json={"status": "done"}).status_code == 422
    ok(eng.patch(f"/api/r/work_orders/{w['id']}", json={"status": "in_progress", "team": "Field engineers 1"}))
    assert eng.post(f"/api/work-orders/{w['id']}/complete", json={"hours": 6, "cost": 120, "resolution": "Gabions placed",
                                                                   "materials": [{"item_id": gab["id"], "quantity": 50, "location_id": loc["id"]}]}).status_code == 409
    done = ok(eng.post(f"/api/work-orders/{w['id']}/complete", json={"hours": 6, "cost": 120, "resolution": "Gabions placed at the east support",
                                                                      "materials": [{"item_id": gab["id"], "quantity": 4, "location_id": loc["id"]}], "restore": "restricted"}))
    assert done["status"] == "done" and done["materials"][0]["movement_id"]
    assert ok(eng.get(f"/api/r/infrastructure_assets/{br['id']}"))["status"] == "restricted"
    assert ok(log.get("/api/stock/levels", params={"item_id": gab["id"]}))[0]["quantity"] == 6
    rep = ok(aud.get("/api/engineering/report"))
    row = next(r for r in rep["assets"] if r["code"] == "WS-01")
    assert row["overdue"] and row["alarms"] and rep["work_cost_30d"] >= 120 and rep["by_kind"]["bridge"]["critical"] == 1


def test_medical(staff):
    med, inst, aud, admin, log = staff["med"], staff["inst"], staff["aud"], staff["admin"], staff["log"]
    fac = ok(admin.post("/api/r/facilities", json={"name": "Camp medical room (fictional)", "kind": "medical", "capacity": 6}), 201)
    cls = ok(admin.post("/api/r/facilities", json={"name": "Classroom S1", "kind": "classroom"}), 201)
    assert med.post("/api/r/medical_facility_status", json={"facility_id": cls["id"], "beds_total": 2}).status_code == 422
    assert med.post("/api/r/medical_facility_status", json={"facility_id": fac["id"], "beds_total": 2, "beds_available": 3}).status_code == 422
    ok(med.post("/api/r/medical_facility_status", json={"facility_id": fac["id"], "beds_total": 4, "beds_available": 3, "services": "First aid, observation"}), 201)
    p = ok(admin.post("/api/r/personnel", json={"service_no": "TS-S01", "full_name": "Hana Example"}), 201)
    medic = ok(admin.post("/api/r/personnel", json={"service_no": "TS-S02", "full_name": "Ivo Example", "position": "Medic"}), 201)
    # an instructor reports an incident but cannot read medical records
    r = ok(inst.post("/api/medical/incidents/report", json={"personnel_id": p["id"], "location": "Obstacle area", "kind": "injury",
                                                            "severity": "moderate", "brief": "Twisted ankle on the log step"}), 201)
    assert inst.get("/api/r/medical_incidents").status_code == 403 and aud.get(f"/api/r/medical_incidents/{r['id']}").status_code == 403
    ok(med.patch(f"/api/r/medical_incidents/{r['id']}", json={"details": "Ankle sprain suspected", "treatment": "Ice, support", "outcome": "referred"}))
    log_rows = ok(admin.get("/api/audit", params={"entity": "medical_incident"}))
    assert all("Ankle" not in str(x.get("summary")) for x in log_rows if x["action"] == "medical_incident.reported")
    s = ok(inst.get("/api/medical/summary"))
    assert s["incidents_30d"]["kind"]["injury"] >= 1 and s["beds"][0]["beds_available"] == 3 and "details" not in str(s)
    # referral with an ambulance trip (Phase 8 rules)
    ref = ok(med.post("/api/r/referrals", json={"incident_id": r["id"], "to_facility": "District health centre (fictional)", "urgency": "urgent", "reason": "X-ray"}), 201)
    assert ref["personnel_id"] == p["id"]
    assert med.post(f"/api/referrals/{ref['id']}/transport", json={"origin": "camp", "destination": "health"}).status_code == 409   # no ambulance yet
    amb = ok(log.post("/api/r/vehicles", json={"reg_no": "TS-AMB-1", "category": "ambulance"}), 201)
    t = ok(med.post(f"/api/referrals/{ref['id']}/transport", json={"origin": "camp", "destination": "health"}), 201)
    assert t["referral"]["status"] == "in_transit" and t["trip"]["vehicle_id"] == amb["id"] and "referral" in t["trip"]["purpose"]
    ref2 = ok(med.post("/api/r/referrals", json={"personnel_id": p["id"], "to_facility": "Clinic", "urgency": "emergency"}), 201)
    assert med.post(f"/api/referrals/{ref2['id']}/transport", json={"origin": "camp", "destination": "health"}).status_code == 409   # ambulance busy
    # requests from any staff; medical cover from the duty schedule
    q = ok(inst.post("/api/medical/requests", json={"kind": "event_cover", "details": "First aid cover for the march on Friday"}), 201)
    assert any(x["id"] == q["id"] for x in ok(inst.get("/api/medical/requests/mine")))
    ok(med.patch(f"/api/r/medical_requests/{q['id']}", json={"status": "accepted", "response": "Two medics assigned"}))
    d = date(2027, 5, 3)
    ok(admin.post("/api/r/schedule_entries", json={"personnel_id": medic["id"], "kind": "duty", "title": "Medical room", "facility_id": fac["id"],
                                                     "starts_at": f"{d}T06:00:00Z", "ends_at": f"{d}T18:00:00Z"}), 201)
    cov = ok(med.get("/api/medical/cover", params={"day": d.isoformat()}))
    room = next(f for f in cov["facilities"] if f["facility_id"] == fac["id"])
    assert room["hours_covered"] == 12 and room["gap"] and room["shifts"][0]["service_no"] == "TS-S02"


def test_emergency(staff):
    coord, eng, log, admin, aud, med = staff["coord"], staff["eng"], staff["log"], staff["admin"], staff["aud"], staff["med"]
    assert aud.post("/api/r/emergency_incidents", json={"title": "x", "kind": "flood", "started_at": "2027-03-01T08:00:00Z"}).status_code == 403
    inc = ok(coord.post("/api/r/emergency_incidents", json={"title": "Valley flash flood (exercise)", "kind": "flood", "site": "camp",
                                                              "started_at": "2027-03-01T08:00:00Z"}), 201)
    assert inc["code"].startswith("EI-") and inc["exercise"] is True and inc["status"] == "reported"
    rd = ok(eng.post("/api/r/infrastructure_assets", json={"code": "RD-09", "name": "Camp access road", "kind": "road"}), 201)
    sr = ok(coord.post(f"/api/emergency/incidents/{inc['id']}/sitreps", json={"affected": 800, "displaced": 120, "injured": 3, "damaged_assets": [rd["id"]],
                                                                                 "access": "limited", "needs": {"water_litres": 4000, "shelter_places": 120}}), 201)
    assert sr["assessment"]["level"] == 3 and sr["assessment"]["points"] == 6 and sr["report"]["assessment"][-1]["text"].startswith("6 points")
    assert coord.post(f"/api/emergency/incidents/{inc['id']}/sitreps", json={"affected": 1, "displaced": 0, "injured": 0, "needs": {"gold": 1}}).status_code == 422
    i = ok(coord.get(f"/api/r/emergency_incidents/{inc['id']}"))
    assert i["level"] == 3 and i["status"] == "assessing"
    # resources: availability, shelter, stock, vehicle trip, equipment, team
    wh = ok(log.post("/api/r/warehouses", json={"code": "WH-S2", "name": "Relief store"}), 201)
    loc = ok(log.post("/api/r/storage_locations", json={"warehouse_id": wh["id"], "code": "R-01"}), 201)
    water = ok(log.post("/api/r/stock_items", json={"sku": "WAT-20L", "name": "Water jerrycan 20 l", "category": "water"}), 201)
    ok(log.post("/api/stock/movements", json={"kind": "receipt", "item_id": water["id"], "quantity": 300, "to_location_id": loc["id"]}), 201)
    truck = ok(log.post("/api/r/vehicles", json={"reg_no": "TS-TR-9", "category": "truck"}), 201)
    radio = ok(log.post("/api/equipment", json={"kind": "radio set (generic)", "label": "EQ-S-9", "category": "communications"}), 201)
    av = ok(coord.get("/api/emergency/resources"))
    assert av["vehicles"]["truck"]["available"] >= 1 and av["stock"]["water"] >= 300
    sh = ok(coord.post("/api/r/shelters", json={"name": "School hall shelter", "capacity": 100, "occupancy": 40}), 201)
    assert coord.patch(f"/api/r/shelters/{sh['id']}", json={"occupancy": 140}).status_code == 422
    assert ok(coord.patch(f"/api/r/shelters/{sh['id']}", json={"occupancy": 100}))["status"] == "full"
    ok(coord.post(f"/api/emergency/incidents/{inc['id']}/resources", json={"kind": "shelter", "ref_id": sh["id"]}), 201)
    st = ok(coord.post(f"/api/emergency/incidents/{inc['id']}/resources", json={"kind": "stock", "ref_id": water["id"], "quantity": 200, "location_id": loc["id"]}), 201)
    assert st["movement_id"] and ok(log.get("/api/stock/levels", params={"item_id": water["id"]}))[0]["quantity"] == 100
    tr = ok(coord.post(f"/api/emergency/incidents/{inc['id']}/resources", json={"kind": "vehicle", "categories": ["truck"], "origin": "depot", "destination": "camp",
                                                                                   "description": "Water to the camp shelter"}), 201)
    assert tr["trip_id"] and tr["ref_id"] == truck["id"]
    eq = ok(coord.post(f"/api/emergency/incidents/{inc['id']}/resources", json={"kind": "equipment", "ref_id": radio["id"]}), 201)
    assert {x["label"]: x for x in ok(log.get("/api/assets/availability"))["items"]}["EQ-S-9"]["state"] == "deployed"
    team = ok(coord.post(f"/api/emergency/incidents/{inc['id']}/resources", json={"kind": "team", "description": "Field engineers 1 (6 people)"}), 201)
    assert ok(coord.get(f"/api/r/emergency_incidents/{inc['id']}"))["status"] == "responding"
    ok(med.post("/api/medical/incidents/report", json={"kind": "injury", "brief": "Cut hand while sandbagging", "emergency_id": inc["id"]}), 201)
    # recovery and closing
    task = ok(coord.post("/api/r/recovery_tasks", json={"incident_id": inc["id"], "title": "Reopen camp road", "kind": "access", "asset_id": rd["id"]}), 201)
    assert coord.post(f"/api/emergency/incidents/{inc['id']}/status", json={"status": "closed", "lessons": "x"}).status_code == 409   # responding -> closed not allowed
    ok(coord.post(f"/api/emergency/incidents/{inc['id']}/status", json={"status": "recovering"}))
    assert coord.post(f"/api/emergency/incidents/{inc['id']}/status", json={"status": "closed", "lessons": "Too short"}).status_code in (409, 422)
    assert ok(coord.patch(f"/api/r/recovery_tasks/{task['id']}", json={"progress": 100}))["status"] == "done"
    r = coord.post(f"/api/emergency/incidents/{inc['id']}/status", json={"status": "closed", "lessons": "Pre-position water at the camp before the rainy season."})
    assert r.status_code == 409 and "Release" in r.json()["detail"]
    for x in (tr, eq, team):
        ok(coord.post(f"/api/incident-resources/{x['id']}/release"))
    closed = ok(coord.post(f"/api/emergency/incidents/{inc['id']}/status", json={"status": "closed", "lessons": "Pre-position water at the camp before the rainy season."}))
    assert closed["status"] == "closed" and closed["closed_at"]
    assert coord.patch(f"/api/r/emergency_incidents/{inc['id']}", json={"title": "changed"}).status_code == 409
    rep = ok(aud.get(f"/api/emergency/incidents/{inc['id']}/report"))
    assert rep["levels"][0]["level"] == 3 and rep["recovery"]["progress"] == 100 and len(rep["resources"]) == 5 and rep["medical"] == {"minor": 1}
    assert [e["action"] for e in rep["timeline"]][:2] == ["emergency_incident.created", "situation_report.created"] and rep["lessons"]
