"""Expansion Phase 10 (peace support and humanitarian assistance): needs priority, public information guidance,
coordination gaps, protected households in shelters, distributions by entitlement with one stock issue, medical
assistance passed to medical staff, evacuation with independent approval, transport by need and roll call, lessons,
and the deterministic exercise simulator linked to a Phase 2 scenario run."""
import sqlite3
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import humanitarian as hum
from helpers import PASSWORD, db_path, make_user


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
        for u, role in (("h_admin", "admin"), ("h_coord", "coordinator"), ("h_coord2", "coordinator"), ("h_inst", "instructor"), ("h_inst2", "instructor"),
                        ("h_log", "logistics_officer"), ("h_med", "medical_officer"), ("h_aud", "auditor"), ("h_tr", "trainee"), ("h_eng", "engineer")):
            make_user(u, role)
        yield {k: login("h_" + k) for k in ("admin", "coord", "coord2", "inst", "inst2", "log", "med", "aud", "tr", "eng")}


def test_rules():
    sectors = {k: 1 for k in hum.SECTORS}
    assert hum.needs_priority(sectors)["priority"] == 1
    assert hum.needs_priority({**sectors, "water": 3})["priority"] == 3
    assert hum.needs_priority({**sectors, "water": 3, "food": 3, "health": 3})["priority"] == 4
    assert hum.needs_priority({**sectors, "shelter": 4})["label"] == "critical"
    with pytest.raises(ValueError):
        hum.needs_priority({"water": 2})
    good = hum.check_message("Water is available at the school from 08:00 to 12:00 today. Each family can collect 2 containers. Next update at 16:00.", ["water", "school"])
    bad = hum.check_message("Those people caused this. We guarantee water for everyone, no panic!")
    assert good["score"] == 1.0 and not good["issues"]
    assert bad["score"] == 0 and {i["rule"] for i in bad["issues"]} >= {"othering", "promise", "fear"}
    r = hum.check_lesson("principles", [1, 1])
    assert r["percent"] == 100 and all(q["correct"] for q in r["questions"])
    r = hum.check_lesson("ethics", [0], {"short_supply": 1})
    assert r["percent"] == round(2 / 3 * 100, 1) and r["dilemmas"][0]["rating"] == 2
    # the simulator is deterministic and refuses impossible plans
    a, b = hum.start(hum.new_state("flood_community", 5)), hum.start(hum.new_state("flood_community", 5))
    assert a == b and hum.start(hum.new_state("flood_community", 6)) != a
    with pytest.raises(ValueError, match="truckloads"):
        hum.step(a, {"Lower village": {"water": 6000}})
    with pytest.raises(ValueError, match="medical team"):
        hum.step(a, {"Hillside": {"teams": 3}})


def test_community_and_distribution(staff):
    co, co2, log, med, aud, inst, eng = staff["coord"], staff["coord2"], staff["log"], staff["med"], staff["aud"], staff["inst"], staff["eng"]
    assert eng.get("/api/r/communities").status_code == 403
    c = ok(co.post("/api/r/communities", json={"name": "Riverside (fictional)", "site": "town", "population": 900, "households": 180,
                                                "vulnerable": {"older_people": 60, "children_under5": 110}}), 201)
    assert co.post("/api/r/communities", json={"name": "X", "population": 5, "households": 9}).status_code == 422
    sectors = {"water": 4, "food": 3, "shelter": 3, "health": 2, "sanitation": 3, "protection": 1, "access": 2}
    na = ok(co.post("/api/r/needs_assessments", json={"community_id": c["id"], "day": "2027-04-02", "sectors": sectors, "people_in_need": 600}), 201)
    assert na["priority"] == 4 and na["explanation"].startswith("critical")
    ok(co.post("/api/r/service_activities", json={"community_id": c["id"], "sector": "water", "provider": "Engineering wing", "activity": "Water trucking", "status": "active"}), 201)
    ok(co.post("/api/r/service_activities", json={"community_id": c["id"], "sector": "water", "provider": "Hill Relief (fictional)", "activity": "Jerrycans"}), 201)
    e = ok(co.post("/api/r/engagements", json={"community_id": c["id"], "at": "2027-04-02T09:00:00Z", "kind": "information", "topic": "Water points",
                                                "content": "Those people from the hills will not get water. We guarantee it."}), 201)
    assert e["guidance"]["score"] < .5 and e["guidance"]["issues"]
    g = ok(inst.post("/api/communication/check", json={"text": "Clean water at the school from 08:00 today. Next update at 16:00."}))
    assert g["score"] == 1.0
    ov = ok(aud.get("/api/humanitarian/overview"))
    row = next(x for x in ov["communities"] if x["name"] == "Riverside (fictional)")
    assert row["priority"] == 4 and ov["people_in_need"] >= 600
    assert {x["sector"] for x in ov["gaps"] if x["community"] == row["name"]} == {"Food", "Shelter", "Sanitation and hygiene"}
    assert any(x["sector"] == "Water" for x in ov["overlaps"])
    # households: consent, shelter places
    sh = ok(co.post("/api/r/shelters", json={"name": "Riverside school hall", "capacity": 10, "site": "town"}), 201)
    assert co.post("/api/r/households", json={"head_name": "Ana Example", "size": 4, "community_id": c["id"]}).status_code == 422
    h1 = ok(co.post("/api/r/households", json={"head_name": "Ana Example", "size": 4, "community_id": c["id"], "consent": True, "shelter_id": sh["id"],
                                               "vulnerabilities": ["older_person"]}), 201)
    h2 = ok(co.post("/api/r/households", json={"head_name": "Ben Example", "size": 5, "community_id": c["id"], "consent": True, "shelter_id": sh["id"]}), 201)
    assert h1["code"].startswith("HH-") and h1["status"] == "sheltered"
    r = co.post("/api/r/households", json={"head_name": "Cy Example", "size": 3, "community_id": c["id"], "consent": True, "shelter_id": sh["id"]})
    assert r.status_code == 409 and "1 free place" in r.json()["detail"]
    h3 = ok(co.post("/api/r/households", json={"head_name": "Cy Example", "size": 9, "community_id": c["id"], "consent": True}), 201)
    assert ok(co.get(f"/api/r/shelters/{sh['id']}"))["occupancy"] == 9
    assert med.get(f"/api/r/households/{h1['id']}").status_code == 200 and eng.get(f"/api/r/households/{h1['id']}").status_code == 403
    # distribution: entitlement by size, cap, once per household, one stock issue at close
    wh = ok(log.post("/api/r/warehouses", json={"code": "WH-H1", "name": "Relief store"}), 201)
    loc = ok(log.post("/api/r/storage_locations", json={"warehouse_id": wh["id"], "code": "H-01"}), 201)
    jc = ok(log.post("/api/r/stock_items", json={"sku": "WAT-JC", "name": "Water jerrycan 10 l", "category": "water"}), 201)
    kit = ok(log.post("/api/r/stock_items", json={"sku": "HYG-01", "name": "Hygiene kit", "category": "hygiene"}), 201)
    ok(log.post("/api/stock/movements", json={"kind": "receipt", "item_id": jc["id"], "quantity": 12, "to_location_id": loc["id"]}), 201)
    ok(log.post("/api/stock/movements", json={"kind": "receipt", "item_id": kit["id"], "quantity": 30, "to_location_id": loc["id"]}), 201)
    assert co.post("/api/r/distributions", json={"kind": "water", "day": "2027-04-03", "item_id": jc["id"], "location_id": loc["id"]}).status_code == 422
    d = ok(co.post("/api/r/distributions", json={"kind": "water", "community_id": c["id"], "day": "2027-04-03", "item_id": jc["id"], "location_id": loc["id"],
                                                 "per_person": 1, "per_household_max": 6}), 201)
    assert co.post(f"/api/distributions/{d['id']}/lines", json={"household_id": h1["id"]}).status_code == 409    # not open
    ok(co.post(f"/api/distributions/{d['id']}/open"))
    l1 = ok(co.post(f"/api/distributions/{d['id']}/lines", json={"household_id": h1["id"]}), 201)
    assert l1["quantity"] == 4
    assert co.post(f"/api/distributions/{d['id']}/lines", json={"household_id": h1["id"]}).status_code == 409   # once
    assert ok(co.post(f"/api/distributions/{d['id']}/lines", json={"household_id": h3["id"]}), 201)["quantity"] == 6   # capped
    r = co.post(f"/api/distributions/{d['id']}/lines", json={"household_id": h2["id"]})
    assert r.status_code == 409 and "Not enough stock" in r.json()["detail"]                                    # 2 left, 5 needed
    rep = ok(co.post(f"/api/distributions/{d['id']}/close"))
    assert rep["issued"] == 10 and rep["served"] == 2 and rep["households"] == 3 and rep["vulnerable_served"] == 1
    assert ok(log.get("/api/stock/levels", params={"item_id": jc["id"]}))[0]["quantity"] == 2
    sup = ok(aud.get("/api/humanitarian/supplies"))
    assert sup["registered_people"] >= 18 and any(i["sku"] == "HYG-01" for i in sup["items"]) and sup["distributed_30d"]["water"] == 10
    # medical assistance reaches medical staff
    m = ok(co.post("/api/assistance/medical", json={"household_id": h1["id"], "details": "Older person needs a home visit for medication"}), 201)
    assert m["assistance"]["medical_request_id"] == m["medical_request"]["id"]
    assert any(x["id"] == m["medical_request"]["id"] for x in ok(med.get("/api/r/medical_requests"))["items"])
    assert co.post("/api/r/assistance_records", json={"kind": "medical", "description": "x", "day": "2027-04-03"}).status_code == 422


def test_evacuation(staff):
    co, co2, log = staff["coord"], staff["coord2"], staff["log"]
    sh = ok(co.post("/api/r/shelters", json={"name": "Hill camp shelter", "capacity": 8, "site": "camp"}), 201)
    ev = ok(co.post("/api/r/evacuations", json={"origin": "town", "shelter_id": sh["id"], "reason": "River rising (exercise)", "priority": "urgent"}), 201)
    assert ev["code"].startswith("EV-") and ev["status"] == "requested"
    assert co.post(f"/api/evacuations/{ev['id']}/approve").status_code == 403          # not the requester
    assert co.post(f"/api/evacuations/{ev['id']}/transport", json={}).status_code == 409
    ok(co2.post(f"/api/evacuations/{ev['id']}/approve"))
    people = [{"name": "Dee Example", "needs": ["medical"]}, {"name": "Eli Example", "needs": ["mobility"]}, {"name": "Fay Example"},
              {"name": "Gil Example"}, {"name": "Hal Example", "needs": ["older_person"]}, {"name": "Ivy Example"}]
    xs = ok(co.post(f"/api/evacuations/{ev['id']}/evacuees", json={"people": people}), 201)
    assert co.post(f"/api/evacuations/{ev['id']}/evacuees", json={"people": [{"name": "Zed", "needs": ["vip"]}]}).status_code == 422
    ok(log.post("/api/r/vehicles", json={"reg_no": "TS-AMB-H", "category": "ambulance", "seats": 3}), 201)
    ok(log.post("/api/r/vehicles", json={"reg_no": "TS-BUS-H", "category": "bus", "seats": 4}), 201)
    t = ok(co.post(f"/api/evacuations/{ev['id']}/transport", json={}), 201)
    cats = [x["category"] for x in t["trips"]]
    assert cats[0] == "ambulance" and t["trips"][0]["people"] == 1 and t["waiting"] == 2     # one bus: 3 seats after the driver
    man = ok(co.get(f"/api/evacuations/{ev['id']}/manifest"))
    by = {x["name"]: x for x in man["list"]}
    assert by["Eli Example"]["trip_id"] and by["Hal Example"]["trip_id"] and not by["Ivy Example"]["trip_id"]   # specific needs first
    assert co.post(f"/api/evacuees/{by['Ivy Example']['id']}/status", json={"status": "boarded"}).status_code == 409   # no transport
    assert co.post(f"/api/evacuees/{by['Gil Example']['id']}/status", json={"status": "missing"}).status_code == 422   # needs a note
    for n in ("Dee Example", "Eli Example", "Hal Example"):
        ok(co.post(f"/api/evacuees/{by[n]['id']}/status", json={"status": "boarded"}))
        ok(co.post(f"/api/evacuees/{by[n]['id']}/status", json={"status": "arrived"}))
    assert co.post(f"/api/evacuations/{ev['id']}/complete").status_code == 409
    ok(co.post(f"/api/evacuees/{by['Fay Example']['id']}/status", json={"status": "stayed", "note": "Chose to stay with relatives on high ground"}))
    ok(co.post(f"/api/evacuees/{by['Gil Example']['id']}/status", json={"status": "missing", "note": "Last seen at the market at 07:00"}))
    ok(co.post(f"/api/evacuees/{by['Ivy Example']['id']}/status", json={"status": "stayed", "note": "Staff member staying to guard the store"}))
    r = co.post(f"/api/evacuations/{ev['id']}/complete")
    assert r.status_code == 409 and "missing" in r.json()["detail"]
    ok(co.post(f"/api/evacuees/{by['Gil Example']['id']}/status", json={"status": "arrived", "note": "Found at the clinic"}))
    done = ok(co.post(f"/api/evacuations/{ev['id']}/complete"))
    assert done["status"] == "completed"
    assert ok(co.get(f"/api/r/shelters/{sh['id']}"))["occupancy"] == 4
    m = ok(co.get(f"/api/evacuations/{ev['id']}/manifest"))
    assert m["counts"] == {"registered": 0, "boarded": 0, "arrived": 4, "missing": 0, "stayed": 2} and m["specific_needs"] == {"people": 3, "arrived": 3}


def test_learning_and_exercise(staff):
    tr, inst, inst2, aud = staff["tr"], staff["inst"], staff["inst2"], staff["aud"]
    ls = ok(tr.get("/api/humanitarian/lessons"))
    assert len(ls) == 6 and all("answer" not in q and "why" not in q for q in ls[0]["questions"])
    r = ok(tr.post("/api/humanitarian/lessons/protection/attempt", json={"answers": [1, 0, 1]}), 201)
    assert r["percent"] == 100
    assert tr.post("/api/humanitarian/lessons/protection/attempt", json={"answers": [1]}).status_code == 422
    assert any(x["user"] == "h_tr" and x["best"] == 100 for x in ok(inst.get("/api/humanitarian/lessons/results")))
    assert tr.get("/api/humanitarian/lessons/results").status_code == 403
    # a scenario from the template, approved by someone else, played by a trainee account
    sc = ok(inst.post("/api/humanitarian/templates/flood_community/scenario"), 201)
    assert sc["code"].startswith("HUM-FC") and len(sc["objectives"]) == 6
    ok(inst.post(f"/api/scenarios/{sc['id']}/submit"))
    ok(inst2.post(f"/api/scenarios/{sc['id']}/approve", json={"note": "fine"}))
    tid = ok(inst.post("/api/trainees", json={"name": "Trainee Hum (fictional)"}), 201)["id"]
    uid = make_user("h_tr", "trainee")
    with closing(sqlite3.connect(db_path())) as db, db:
        db.execute("UPDATE trainees SET user_id = ? WHERE id = ?", (uid, tid))
    x = ok(tr.post("/api/humanitarian/exercises", json={"template": "flood_community", "seed": 4, "scenario_id": sc["id"]}), 201)
    assert x["view"]["step"] == 1 and len(x["view"]["needs"]) == 3
    assert inst.post(f"/api/humanitarian/exercises/{x['id']}/step", json={}).status_code == 403
    assert tr.post(f"/api/humanitarian/exercises/{x['id']}/step", json={"allocations": {"Nowhere": {"water": 1}}}).status_code == 422
    for n in range(hum.STEPS):
        v = ok(tr.get(f"/api/humanitarian/exercises/{x['id']}"))["view"]
        alloc, cap = {}, v["trucks"]
        for nd in sorted(v["needs"], key=lambda s: -s["vuln"]):
            c = v["capacity"]["access_cost"][nd["access"]]
            w = min(nd["water"], cap / c * 2000 * .7)
            cap -= w / 2000 * c
            rr = max(0, min(nd["rations"], cap / c * 600))
            cap -= rr / 600 * c
            alloc[nd["site"]] = {"water": int(w), "rations": int(rr), "teams": 0}
        alloc[max(v["needs"], key=lambda s: s["cases"])["site"]]["teams"] = v["teams"]
        msg = next((i for i in v["injects"] if i.get("message")), None)
        dil = next((i for i in v["injects"] if "dilemma" in i), None)
        body = {"allocations": alloc, "message": "Water and food at the school shelter from 08:00 today. The school stays open. Next update at 16:00." if msg else "",
                "choice": 1 if dil else None}
        if dil:
            assert tr.post(f"/api/humanitarian/exercises/{x['id']}/step", json={**body, "choice": None}).status_code == 422
        out = ok(tr.post(f"/api/humanitarian/exercises/{x['id']}/step", json=body))
    assert out["status"] == "finished" and out["percent"] is not None and out["run_id"]
    assert tr.post(f"/api/humanitarian/exercises/{x['id']}/step", json={}).status_code == 409
    rep = ok(aud.get(f"/api/humanitarian/exercises/{x['id']}/report"))
    assert set(rep["outcomes"]) == {o["key"] for o in hum.OBJECTIVES} and rep["outcomes"]["ethics"] == 1 and rep["outcomes"]["communication"] == 1
    assert rep["went_well"] and len(rep["steps"]) == hum.STEPS and rep["why"]["coordination"]
    # the same seed and decisions give the same result: replay through the service
    run = ok(inst.get(f"/api/r/scenario_runs/{out['run_id']}"))
    assert run["source"] == "simulation" and run["status"] == "submitted" and run["outcomes"] == rep["outcomes"]
    ok(inst2.post(f"/api/scenario-runs/{run['id']}/review", json={"decision": "approve", "note": "Reviewed after-action report"}))
    # exercises without a link work for anyone (self-study); others cannot see them without permission
    y = ok(staff["eng"].post("/api/humanitarian/exercises", json={"template": "logistics_coordination"}), 201)
    assert staff["tr"].get(f"/api/humanitarian/exercises/{y['id']}").status_code == 403
    assert any(e["id"] == y["id"] for e in ok(inst.get("/api/humanitarian/exercises", params={"all": True})))
