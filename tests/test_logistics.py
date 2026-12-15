"""Expansion Phase 8 (equipment, assets and logistics): stock movements and levels, independent approval of important
adjustments, forecasting and alerts, procurement from requisition to delivery, asset assignment and availability,
repairs and maintenance with costs and service history, vehicles with fuel, trips and simulated positions, report."""
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import stock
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
        for u, role in (("l_admin", "admin"), ("l_log1", "logistics_officer"), ("l_log2", "logistics_officer"), ("l_eng", "engineer"),
                        ("l_inst", "instructor"), ("l_tr", "trainee")):
            make_user(u, role)
        yield {k: login("l_" + k) for k in ("admin", "log1", "log2", "eng", "inst", "tr")}


def test_forecast_is_explained():
    t = date(2027, 1, 31)
    f = stock.forecast(30, [(date(2027, 1, 10), 40), (date(2027, 1, 20), 25), (date(2027, 1, 21), -5)], today=t, lead_days=14, min_level=10)
    assert f["daily_use"] == 2.0 and f["days_of_cover"] == 15.0 and f["reorder"] and "lead time" in f["reason"]
    assert f["stockout_on"] == "2027-02-15" and "60 used in 30 days" in f["explanation"]
    f = stock.forecast(5, [], today=t, lead_days=14, min_level=10)
    assert f["daily_use"] == 0 and f["days_of_cover"] is None and f["reorder"] and "minimum" in f["reason"]
    assert stock.important("adjustment", -25, 1) and stock.important("adjustment", 3, 100) and not stock.important("adjustment", -2, 5)
    assert not stock.important("issue", 500, 100)


def test_stock_and_procurement(staff):
    l1, l2, inst, tr = staff["log1"], staff["log2"], staff["inst"], staff["tr"]
    assert tr.get("/api/r/stock_items").status_code == 403
    assert inst.post("/api/r/warehouses", json={"code": "X", "name": "x"}).status_code == 403   # read only
    w = ok(l1.post("/api/r/warehouses", json={"code": "WH-L1", "name": "Main store (fictional)"}), 201)
    a1 = ok(l1.post("/api/r/storage_locations", json={"warehouse_id": w["id"], "code": "A-01"}), 201)
    a2 = ok(l1.post("/api/r/storage_locations", json={"warehouse_id": w["id"], "code": "A-02"}), 201)
    it = ok(l1.post("/api/r/stock_items", json={"sku": "WAT-1L", "name": "Bottled water 1 l", "category": "water", "unit": "bottle",
                                                  "min_level": 50, "reorder_qty": 200, "unit_cost": 0.5, "lead_days": 5}), 201)
    mv = lambda **k: l1.post("/api/stock/movements", json={"item_id": it["id"], **k})  # noqa: E731
    ok(mv(kind="receipt", quantity=120, to_location_id=a1["id"], reference="opening"), 201)
    assert mv(kind="receipt", quantity=5, from_location_id=a1["id"]).status_code == 422
    assert mv(kind="issue", quantity=500, from_location_id=a1["id"]).status_code == 409          # not enough
    ok(mv(kind="issue", quantity=60, from_location_id=a1["id"], reference="exercise water"), 201)
    ok(mv(kind="transfer", quantity=20, from_location_id=a1["id"], to_location_id=a2["id"]), 201)
    ok(mv(kind="return", quantity=4, to_location_id=a1["id"]), 201)
    assert mv(kind="adjustment", quantity=-1, to_location_id=a1["id"], reason="").status_code == 422   # reason needed
    small = ok(mv(kind="adjustment", quantity=-2, to_location_id=a1["id"], reason="Count: two damaged"), 201)
    assert small["status"] == "posted"
    big = ok(mv(kind="adjustment", quantity=-30, to_location_id=a1["id"], reason="Count after storm damage"), 201)
    assert big["status"] == "pending"
    lv = {x["location"]: x["quantity"] for x in ok(l1.get("/api/stock/levels", params={"item_id": it["id"]}))}
    assert lv == {"WH-L1/A-01": 42, "WH-L1/A-02": 20}                    # pending adjustment not applied yet
    assert l1.post(f"/api/stock/movements/{big['id']}/approve").status_code == 403                 # own request
    ok(l2.post(f"/api/stock/movements/{big['id']}/approve"))
    lv = {x["location"]: x["quantity"] for x in ok(l1.get("/api/stock/levels", params={"item_id": it["id"]}))}
    assert lv["WH-L1/A-01"] == 12
    hist = ok(l1.get("/api/r/stock_movements", params={"item_id": it["id"]}))
    assert hist["total"] == 6 and l1.patch(f"/api/r/stock_movements/{big['id']}", json={}).status_code in (404, 405)   # permanent
    f = ok(l1.get(f"/api/stock/items/{it['id']}/forecast"))
    assert f["on_hand"] == 32 and f["used_last_days"] == 56 and f["reorder"]
    alerts = ok(l1.get("/api/stock/alerts"))
    assert any(x["sku"] == "WAT-1L" and x["suggested_order"] == 200 for x in alerts)

    # procurement: requisition -> approval by someone else -> order -> part and full delivery (posting receipts)
    sup = ok(l1.post("/api/r/suppliers", json={"name": "Valley Water Co (fictional)", "lead_days": 4}), 201)
    rq = ok(l1.post("/api/r/requisitions", json={"item_id": it["id"], "quantity": 200, "justification": "Below minimum"}), 201)
    assert rq["status"] == "draft"
    assert l1.post(f"/api/requisitions/{rq['id']}/approve").status_code == 409                    # not submitted
    ok(l1.post(f"/api/requisitions/{rq['id']}/submit"))
    assert l1.patch(f"/api/r/requisitions/{rq['id']}", json={"quantity": 300}).status_code == 409   # no edits after submitting
    assert l1.post(f"/api/requisitions/{rq['id']}/approve").status_code == 403
    assert l2.post(f"/api/requisitions/{rq['id']}/reject", json={"note": ""}).status_code == 422
    ok(l2.post(f"/api/requisitions/{rq['id']}/approve", json={"note": "Agreed"}))
    po = ok(l1.post(f"/api/requisitions/{rq['id']}/order", json={"supplier_id": sup["id"], "unit_cost": .45}), 201)
    assert po["number"].startswith("PO-") and po["expected_on"]
    d1 = ok(l1.post(f"/api/purchase-orders/{po['id']}/deliveries", json={"quantity": 150, "location_id": a1["id"]}), 201)
    assert d1["order"]["status"] == "part_delivered"
    assert l1.post(f"/api/purchase-orders/{po['id']}/deliveries", json={"quantity": 60, "location_id": a1["id"]}).status_code == 422
    d2 = ok(l1.post(f"/api/purchase-orders/{po['id']}/deliveries", json={"quantity": 50, "location_id": a2["id"]}), 201)
    assert d2["order"]["status"] == "delivered" and ok(l1.get(f"/api/r/requisitions/{rq['id']}"))["status"] == "closed"
    lv = {x["location"]: x["quantity"] for x in ok(l1.get("/api/stock/levels", params={"item_id": it["id"]}))}
    assert lv == {"WH-L1/A-01": 162, "WH-L1/A-02": 70}
    rep = ok(l1.get("/api/logistics/report"))
    row = next(r for r in rep["stock"] if r["sku"] == "WAT-1L")
    assert row["on_hand"] == 232 and row["value"] == 116 and rep["movements_30d"]["receipt"] >= 3


def test_assets_maintenance_and_vehicles(staff):
    l1, l2, eng, admin = staff["log1"], staff["log2"], staff["eng"], staff["admin"]
    w = ok(l1.post("/api/r/warehouses", json={"code": "WH-L2", "name": "Equipment store"}), 201)
    loc = ok(l1.post("/api/r/storage_locations", json={"warehouse_id": w["id"], "code": "B-01"}), 201)
    e = ok(l1.post("/api/equipment", json={"kind": "radio set (generic)", "label": "EQ-L-001", "category": "communications", "storage_id": loc["id"]}), 201)
    assert e["category"] == "communications" and e["condition"] == "good" and e["storage_id"] == loc["id"]
    assert l1.post("/api/equipment", json={"kind": "x", "label": "EQ-L-002", "storage_id": 99999}).status_code == 404
    legacy = ok(l1.post("/api/equipment", json={"kind": "inert training model", "label": "EQ-L-003"}), 201)   # Phase 1 request still works
    assert legacy["category"] == "training_aid"
    p = ok(admin.post("/api/r/personnel", json={"service_no": "TS-L01", "full_name": "Eve Example"}), 201)
    drv = ok(admin.post("/api/r/personnel", json={"service_no": "TS-L02", "full_name": "Fia Example"}), 201)

    ok(l1.post(f"/api/equipment/{e['id']}/assign", json={"personnel_id": p["id"], "note": "Field week"}), 201)
    assert l1.post(f"/api/equipment/{e['id']}/assign", json={"personnel_id": drv["id"]}).status_code == 409
    av = {x["label"]: x for x in ok(l1.get("/api/assets/availability"))["items"]}
    assert av["EQ-L-001"]["state"] == "assigned" and av["EQ-L-003"]["available"]
    ok(l1.post(f"/api/equipment/{e['id']}/return", json={"note": "all parts present"}))

    # a fault taking the item out of service; the engineer completes the repair with its cost
    assert staff["tr"].post("/api/repairs", json={"equipment_id": e["id"], "description": "Broken"}).status_code == 403
    rp = ok(l1.post("/api/repairs", json={"equipment_id": e["id"], "description": "Handset cable worn", "out_of_service": True, "priority": "high"}), 201)
    assert {x["label"]: x for x in ok(l1.get("/api/assets/availability"))["items"]}["EQ-L-001"]["state"] == "in_repair"
    assert l1.post(f"/api/equipment/{e['id']}/assign", json={"personnel_id": p["id"]}).status_code == 409
    assert eng.patch(f"/api/r/repair_requests/{rp['id']}", json={"status": "done"}).status_code == 422
    ok(eng.patch(f"/api/r/repair_requests/{rp['id']}", json={"status": "in_progress"}))
    ok(eng.post(f"/api/repairs/{rp['id']}/complete", json={"cost": 35, "resolution": "Cable replaced"}))
    plan = ok(eng.post("/api/r/maintenance_plans", json={"equipment_id": e["id"], "task": "Battery check", "interval_days": 30, "next_due": "2020-01-01"}), 201)
    assert any(x["id"] == plan["id"] and x["overdue"] for x in ok(eng.get("/api/maintenance/due")))
    assert eng.post("/api/r/maintenance_plans", json={"task": "x", "interval_days": 3}).status_code == 422
    done = ok(eng.post(f"/api/maintenance-plans/{plan['id']}/done", json={"note": "OK", "cost": 5}))
    assert done["next_due"] == (date.today() + timedelta(days=30)).isoformat() or done["next_due"] > date.today().isoformat()
    h = ok(l1.get(f"/api/equipment/{e['id']}/history"))
    types = [x["type"] for x in h["events"]]
    assert h["item"]["available"] and h["service_cost"] == 40 and {"assignment", "repair", "service", "maintenance"} <= set(types)

    # vehicles: fuel, trips without double booking, simulated position, odometer
    v = ok(l1.post("/api/r/vehicles", json={"reg_no": "TS-V-01", "category": "utility", "odometer_km": 1000}), 201)
    assert l1.post("/api/r/fuel_records", json={"vehicle_id": v["id"], "day": "2027-01-02", "amount": 40, "odometer_km": 900}).status_code == 422
    ok(l1.post("/api/r/fuel_records", json={"vehicle_id": v["id"], "day": date.today().isoformat(), "amount": 40, "odometer_km": 1000}), 201)
    ok(l1.post("/api/r/fuel_records", json={"vehicle_id": v["id"], "day": date.today().isoformat(), "amount": 30, "odometer_km": 1300}), 201)
    t0 = datetime(2027, 4, 1, 8, tzinfo=timezone.utc)
    trip = ok(l1.post("/api/r/vehicle_trips", json={"vehicle_id": v["id"], "driver_id": drv["id"], "purpose": "Water delivery to camp",
                                                      "origin": "depot", "destination": "camp", "starts_at": t0.isoformat()}), 201)
    assert trip["distance_km"] > 8 and trip["ends_at"]
    r = l1.post("/api/r/vehicle_trips", json={"vehicle_id": v["id"], "purpose": "Overlap", "origin": "camp", "destination": "town",
                                                "starts_at": (t0 + timedelta(minutes=5)).isoformat(), "ends_at": (t0 + timedelta(hours=1)).isoformat()})
    assert r.status_code == 409 and "already booked" in r.json()["detail"]
    v2 = ok(l1.post("/api/r/vehicles", json={"reg_no": "TS-V-02", "category": "truck"}), 201)
    r = l1.post("/api/r/vehicle_trips", json={"vehicle_id": v2["id"], "driver_id": drv["id"], "purpose": "Same driver", "origin": "depot",
                                                "destination": "town", "starts_at": (t0 + timedelta(minutes=2)).isoformat()})
    assert r.status_code == 409 and "Driver" in r.json()["detail"]
    s, e_ = datetime.fromisoformat(trip["starts_at"]), datetime.fromisoformat(trip["ends_at"])
    mid = s + (e_ - s) / 2
    pos = {x["reg_no"]: x for x in ok(l1.get("/api/vehicles/positions", params={"at": mid.isoformat()}))["vehicles"]}
    assert pos["TS-V-01"]["status"] == "moving" and abs(pos["TS-V-01"]["progress"] - .5) < .01 and abs(pos["TS-V-01"]["x"] - 2.75) < .01
    ok(l1.post(f"/api/vehicle-trips/{trip['id']}/complete"))
    assert ok(l1.get(f"/api/r/vehicles/{v['id']}"))["odometer_km"] == round(1300 + trip["distance_km"], 1)
    ok(l1.post("/api/repairs", json={"vehicle_id": v2["id"], "description": "Brake check failed", "out_of_service": True}), 201)
    assert ok(l1.get(f"/api/r/vehicles/{v2['id']}"))["status"] == "maintenance"
    rep = ok(l1.get("/api/logistics/report"))
    fuel = next(x for x in rep["fuel_30d"] if x["reg_no"] == "TS-V-01")
    assert fuel["amount"] == 70 and fuel["per_100km"] == round(100 * 70 / 300, 1) and rep["repairs_open"] >= 1
    log = ok(admin.get("/api/audit", params={"limit": 300}))
    acts = {x["action"] for x in log}
    assert {"stock_movement.posted", "stock_movement.requested", "stock_movement.approved", "requisition.approved", "purchase_order.created",
            "delivery.received", "asset.assigned", "repair_request.completed", "maintenance_plan.done", "vehicle_trip.completed"} <= acts
