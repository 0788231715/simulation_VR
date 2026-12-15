"""Expansion Phase 12 (AI and analytics): deterministic statistics, explainable findings with source data,
assumptions, confidence, limitations and review; access by the permission of the source data; forecasts that say
when data is insufficient instead of inventing figures; report drafts with approval by someone else; optional AI
drafting that is off by default, falls back to the deterministic draft with the reason, is checked for numbers that
are not in the figures, and is recorded in the audit log."""
import sqlite3
import types
from contextlib import closing
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services import ai
from app.services import analytics as an
from helpers import PASSWORD, db_path, make_user

KEYS = {"key", "title", "kind", "figures", "sources", "method", "assumptions", "confidence", "limitations", "review", "generated_at"}


def login(u):
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"username": u, "password": PASSWORD}).status_code == 200
    return c


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def backdate(table, rid, days, **extra):
    t = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat(" ")
    col = {"stock_movements": "created_at", "repair_requests": "created_at"}[table]
    sets = ", ".join([f"{col} = ?"] + [f"{k} = ?" for k in extra])
    with closing(sqlite3.connect(db_path())) as db, db:
        db.execute(f"UPDATE {table} SET {sets} WHERE id = ?", (t, *extra.values(), rid))


def test_statistics_are_deterministic_and_honest():
    assert an.demand_forecast([0] * 10 + [5, 5])["level"] == "insufficient"          # 2 active weeks: no figure at all
    assert "expected" not in an.demand_forecast([0] * 10 + [5, 5])
    steady = an.demand_forecast([10] * 12)
    assert steady["level"] == "medium" and steady["expected"] == 40 and steady["low"] == steady["high"] == 40
    noisy = an.demand_forecast([0, 30, 0, 2, 25, 0, 40, 1, 0, 33, 0, 5])
    assert noisy["level"] == "low" and noisy["low"] < noisy["expected"] < noisy["high"]
    assert an.robust_z([5, 5, 5, 5, 5], 50) is None                                  # no spread: cannot judge
    assert an.robust_z([4, 5, 6, 5, 4, 6, 5], 20) > 3.5
    t0 = datetime(2026, 1, 1, tzinfo=timezone.utc)
    assert an.interval_forecast([t0, t0 + timedelta(days=10)])["level"] == "insufficient"
    f = an.interval_forecast([t0 + timedelta(days=d) for d in (0, 10, 20, 30, 40)])
    assert f["mean_days"] == 10 and f["next"] == "2026-02-20" and f["level"] == "medium"
    e = an.resource_estimate(120, 3, "training", vehicles_seats=30)
    assert e["figures"]["water_litres"] == 5400 and e["figures"]["rations"] == 360 and e["figures"]["transport_vehicles"] == 5 and e["figures"]["instructors"] == 12
    assert set(e) == KEYS and e["kind"] == "estimate" and e["assumptions"] and e["limitations"]
    assert ai.verify("12 repairs, 85.7 % (86 %), 1,234.5 spent; 15 December 2026", [{"figures": {"n": 12, "r": 85.7, "c": 1234.5}, "at": "2026-12-15"}]) == []
    assert ai.verify("13 repairs and 40.2 % more", [{"figures": {"n": 12}}]) == ["13", "40.2"]
    # names never leave the server
    assert "Alpha Example" not in str(ai.strip({"figures": {"rows": [{"trainee": "Alpha Example", "sessions": 3}]}}))


@pytest.fixture(scope="module")
def env():
    with TestClient(app):
        for u, r in (("a_admin", "admin"), ("a_log", "logistics_officer"), ("a_inst", "instructor"), ("a_inst2", "instructor"),
                     ("a_aud", "auditor"), ("a_tr", "trainee"), ("a_eng", "engineer"), ("a_coord", "coordinator")):
            make_user(u, r)
        yield {k: login("a_" + k) for k in ("admin", "log", "inst", "inst2", "aud", "tr", "eng", "coord")}


def test_access_and_explainability(env):
    tr, log, aud, inst = env["tr"], env["log"], env["aud"], env["inst"]
    cat = {x["key"]: x for x in ok(tr.get("/api/analytics"))}
    assert not any(x["available"] for x in cat.values())
    assert tr.get("/api/analytics/inventory_trends").status_code == 403
    assert tr.post("/api/analytics/estimate", json={"people": 10, "days": 1}).status_code == 403
    cat = {x["key"]: x for x in ok(log.get("/api/analytics"))}
    assert cat["inventory_forecast"]["available"] and not cat["personnel_performance"]["available"]
    assert log.get("/api/analytics/personnel_performance").status_code == 403
    for key in ("personnel_performance", "training_progress", "equipment_condition", "inventory_trends", "maintenance_history", "resource_utilization",
                "incident_trends", "inventory_forecast", "maintenance_forecast", "training_recommendations", "scenario_difficulty", "anomalies"):
        f = ok(env["admin"].get(f"/api/analytics/{key}"))
        assert set(f) == KEYS and f["confidence"]["level"] in ("high", "medium", "low", "insufficient") and f["review"], key
        assert f["kind"] in ("calculation", "estimate", "suggestion")
    assert ok(aud.get("/api/analytics/incident_trends"))["sources"][0]["table"] == "incident_reports"     # only what the auditor may read
    assert ok(inst.post("/api/analytics/estimate", json={"people": 40, "days": 2, "activity": "exercise"}))["figures"]["water_litres"] == 1200


def test_forecasts_from_history(env):
    log = env["log"]
    wh = ok(log.post("/api/r/warehouses", json={"code": "WH-A1", "name": "Analytics store"}), 201)
    loc = ok(log.post("/api/r/storage_locations", json={"warehouse_id": wh["id"], "code": "AN-01"}), 201)
    steady = ok(log.post("/api/r/stock_items", json={"sku": "AN-WAT", "name": "Water 10 l", "category": "water", "lead_days": 30}), 201)
    rare = ok(log.post("/api/r/stock_items", json={"sku": "AN-RARE", "name": "Rare spare", "category": "spares"}), 201)
    for it, q in ((steady, 200), (rare, 10)):
        ok(log.post("/api/stock/movements", json={"kind": "receipt", "item_id": it["id"], "quantity": q, "to_location_id": loc["id"]}), 201)
    for week in range(10):                       # 10 issues of 12, one a week, oldest first
        m = ok(log.post("/api/stock/movements", json={"kind": "issue", "item_id": steady["id"], "quantity": 12, "from_location_id": loc["id"]}), 201)
        backdate("stock_movements", m["id"], 7 * week + 1)
    m = ok(log.post("/api/stock/movements", json={"kind": "issue", "item_id": rare["id"], "quantity": 1, "from_location_id": loc["id"]}), 201)
    f = ok(log.get("/api/analytics/inventory_forecast"))
    rows = {r["sku"]: r for r in f["figures"]["rows"]}
    w = rows["AN-WAT"]
    assert w["confidence"] == "medium" and w["mean_weekly"] == 12 and w["expected"] == 48 and w["on_hand"] == 80
    assert w["days_of_cover"] == 46.7 and not w["reorder_now"]
    assert rows["AN-RARE"]["confidence"] == "insufficient" and "expected" not in rows["AN-RARE"]
    t = {r["sku"]: r for r in ok(log.get("/api/analytics/inventory_trends"))["figures"]["rows"]}
    assert t["AN-WAT"]["issued"] == 120 and t["AN-WAT"]["weekly_issues"][-10:] == [12] * 10
    # maintenance: repairs every 20 days give an interval estimate
    e = ok(log.post("/api/equipment", json={"kind": "generator (generic)", "label": "EQ-AN-1"}), 201)
    for d in (100, 80, 60, 40, 20):
        rp = ok(log.post("/api/repairs", json={"equipment_id": e["id"], "description": "Fuel filter"}), 201)
        backdate("repair_requests", rp["id"], d, status="done", closed_at=(datetime.now(timezone.utc) - timedelta(days=d - 2)).isoformat(" "))
    mf = {r["asset"]: r for r in ok(log.get("/api/analytics/maintenance_forecast"))["figures"]["failure_estimates"]}
    assert mf["EQ-AN-1"]["mean_days"] == 20 and mf["EQ-AN-1"]["confidence"] == "medium"
    mh = ok(log.get("/api/analytics/maintenance_history"))["figures"]
    assert mh["repairs"] >= 5 and mh["median_days_to_repair"] == 2
    # an unusually large week stands out
    big = ok(log.post("/api/stock/movements", json={"kind": "issue", "item_id": steady["id"], "quantity": 70, "from_location_id": loc["id"]}), 201)
    flags = ok(log.get("/api/analytics/anomalies"))["figures"]["rows"]
    assert any(x["area"] == "stock issues" and x["subject"] == "AN-WAT" for x in flags)
    assert big["status"] == "posted"


def test_reports_and_ai_fallback(env, monkeypatch):
    log, inst, inst2, aud, tr, admin = env["log"], env["inst"], env["inst2"], env["aud"], env["tr"], env["admin"]
    assert tr.post("/api/analysis-reports", json={"kind": "inventory"}).status_code == 403
    st = ok(log.get("/api/ai/status"))
    assert not st["available"] and "switched off" in st["reason"] and not st["can_use"]
    r = ok(log.post("/api/analysis-reports", json={"kind": "inventory", "use_ai": True}), 201)       # AI off: deterministic draft with the reason
    assert r["method"] == "deterministic" and "switched off" in r["fallback_reason"] and "without AI" in r["content"]
    assert r["status"] == "draft" and {f["key"] for f in r["findings"]} == {"inventory_trends", "inventory_forecast", "anomalies"}
    assert log.post(f"/api/analysis-reports/{r['id']}/review", json={"decision": "approve"}).status_code == 403    # no reports.approve
    assert admin.post(f"/api/analysis-reports/{r['id']}/review", json={"decision": "reject"}).status_code == 422
    ok(inst.post(f"/api/analysis-reports/{r['id']}/review", json={"decision": "approve"}))
    assert any(x["id"] == r["id"] for x in ok(aud.get("/api/analysis-reports")))
    assert tr.get(f"/api/analysis-reports/{r['id']}").status_code == 404
    c = ok(env["coord"].post("/api/analysis-reports", json={"kind": "comparison", "period_days": 30}), 201)
    cf = c["findings"][0]["figures"]
    assert c["findings"][0]["key"] == "period_comparison" and "repair requests" in cf["not_included"] and "Not included" in c["content"]   # no equipment access
    assert {r["measure"] for r in cf["rows"]} == {"stock issues (movements)", "incident reports"}
    own = ok(inst.post("/api/analysis-reports", json={"kind": "performance"}), 201)
    assert inst.post(f"/api/analysis-reports/{own['id']}/review", json={"decision": "approve"}).status_code == 403   # own report

    # AI available (fake client): text stored as AI, numbers checked, audit records it
    calls = []

    class Err(Exception):
        def __init__(self, *a, status_code=500, **k):
            super().__init__(*a)
            self.status_code = status_code

    fake_sdk = types.SimpleNamespace(AuthenticationError=type("A", (Err,), {}), RateLimitError=type("R", (Err,), {}), APITimeoutError=type("T", (Err,), {}),
                                     APIConnectionError=type("C", (Err,), {}), APIStatusError=Err)

    def reply(text, stop="end_turn"):
        async def create(**kw):
            calls.append(kw)
            return types.SimpleNamespace(stop_reason=stop, content=[types.SimpleNamespace(type="text", text=text)], model=kw["model"],
                                         usage=types.SimpleNamespace(input_tokens=900, output_tokens=120))
        return lambda: types.SimpleNamespace(beta=types.SimpleNamespace(messages=types.SimpleNamespace(create=create)))

    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(ai, "_sdk", lambda: fake_sdk)
    monkeypatch.setattr(ai, "client_factory", reply("Summary\nStock: AN-WAT about 12 a week in recent weeks and 999 more.\nFor human review\n- Check figures."))
    assert ok(log.get("/api/ai/status"))["can_use"]
    a = ok(log.post("/api/analysis-reports", json={"kind": "inventory", "use_ai": True}), 201)
    assert a["method"] == "ai" and a["model"] == settings.ai_model and a["unverified"] == ["999"] and a["usage"]["output_tokens"] == 120
    sent = calls[-1]["messages"][0]["content"]
    assert "AN-WAT" in sent and "Water 10 l" not in sent              # SKU codes yes; item names and people no
    assert calls[-1]["thinking"] == {"type": "adaptive"}
    assert inst.post(f"/api/analysis-reports/{a['id']}/review", json={"decision": "approve"}).status_code == 422   # unverified numbers need a note
    ok(inst.post(f"/api/analysis-reports/{a['id']}/review", json={"decision": "approve", "note": "999 removed in the final version; rest checked"}))
    log_rows = ok(admin.get("/api/audit", params={"entity": "analysis_report"}))
    assert any(x["action"] == "ai.draft_requested" and "written by" in x["summary"] for x in log_rows)
    # a refusal or an error falls back, with the reason; nothing is invented
    monkeypatch.setattr(ai, "client_factory", reply("", stop="refusal"))
    b = ok(log.post("/api/analysis-reports", json={"kind": "inventory", "use_ai": True}), 201)
    assert b["method"] == "deterministic" and "declined" in b["fallback_reason"]

    def boom():
        async def create(**kw):
            raise fake_sdk.APIConnectionError("down")
        return types.SimpleNamespace(beta=types.SimpleNamespace(messages=types.SimpleNamespace(create=create)))
    monkeypatch.setattr(ai, "client_factory", boom)
    b = ok(log.post("/api/analysis-reports", json={"kind": "inventory", "use_ai": True}), 201)
    assert b["method"] == "deterministic" and "could not be reached" in b["fallback_reason"]
    assert any("not available" in x["summary"] for x in ok(admin.get("/api/audit", params={"entity": "analysis_report"})))
    assert env["eng"].post("/api/analysis-reports", json={"kind": "maintenance", "use_ai": True}).status_code == 403    # engineers read reports only
