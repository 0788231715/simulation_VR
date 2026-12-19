"""Expansion Phase 14 security checks across the whole API (every route in the OpenAPI schema, not a fixed list):
anonymous and trainee access, response headers, session handling, error exposure and input validation."""
import re
import sqlite3
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from app.main import app
from helpers import PASSWORD, db_path, make_user

# Reachable without logging in, by design: the trainer (Phase 0) posts results and reads the leaderboard and its
# exercise without an account.
PUBLIC = {("GET", "/api/health"), ("POST", "/api/auth/login"), ("POST", "/api/auth/logout"), ("GET", "/api/leaderboard"),
          ("POST", "/api/sessions"), ("GET", "/api/exercises/active"),
          ("GET", "/api/personnel/world")}   # answers an anonymous caller with an empty list only (test_personnel)
# What a trainee may read: their own records, the catalogue, the learning library, communications and their own
# dashboard. Each returns only the trainee's own data (checked in the module tests).
TRAINEE_READS = {"/api/personnel/world",   # an empty list with the reason (no personnel permission); test_personnel
                 "/api/activity", "/api/ai/status", "/api/analysis-reports", "/api/analysis-reports/kinds", "/api/analytics",
                 "/api/announcements", "/api/auth/me", "/api/catalogue", "/api/comms/me", "/api/comms/summary", "/api/health",
                 "/api/humanitarian/exercises", "/api/humanitarian/lessons", "/api/humanitarian/templates", "/api/incident-reports",
                 "/api/leaderboard", "/api/map", "/api/me/training", "/api/medical/requests/mine", "/api/messages/inbox",
                 "/api/messages/sent", "/api/meta/resources", "/api/notifications", "/api/overview", "/api/overview.csv",
                 "/api/sessions", "/api/tasks", "/api/preferences/theme", "/api/preferences/dashboard"}


def fill(path):
    return re.sub(r"\{[^}]+\}", lambda m: {"{key}": "theme", "{name}": "stock_items"}.get(m.group(0), "1"), path)


def routes():
    return sorted((m.upper(), p) for p, ops in app.openapi()["paths"].items() if p.startswith("/api") for m in ops)


@pytest.fixture(scope="module")
def tr():
    with TestClient(app):
        make_user("sec_tr", "trainee")
        c = TestClient(app, raise_server_exceptions=False)
        assert c.post("/api/auth/login", json={"username": "sec_tr", "password": PASSWORD}).status_code == 200
        yield c


def test_every_route_needs_an_account(tr):
    anon = TestClient(app, raise_server_exceptions=False)
    rs = routes()
    assert len(rs) > 400
    open_ = [(m, p) for m, p in rs if anon.request(m, fill(p), json={}).status_code != 401]
    assert set(open_) <= PUBLIC, sorted(set(open_) - PUBLIC)


def test_trainee_reaches_only_their_own_areas(tr):
    readable, errors = set(), []
    for m, p in routes():
        if p.startswith("/api/auth/") or (m == "GET" and "{" in p and not p.startswith(("/api/r/{name}", "/api/preferences"))):
            continue                                       # logging out or changing the password would end the sweep
        r = tr.request(m, fill(p), json={})
        if r.status_code >= 500:
            errors.append((m, p, r.status_code))
        elif m == "GET" and r.status_code == 200 and "{" not in p.replace("{name}", "").replace("{key}", ""):
            readable.add(p)
        elif m != "GET" and r.status_code < 400 and p != "/api/notifications/read":
            errors.append((m, p, r.status_code))          # a write a trainee could make with an empty body
    assert not errors, errors
    assert readable - {"/api/r/{name}", "/api/preferences/{key}"} <= TRAINEE_READS, sorted(readable - TRAINEE_READS)
    assert tr.get("/api/r/stock_items").status_code == 403


def test_security_headers():
    c = TestClient(app)
    api = c.get("/api/health")
    assert api.headers["x-content-type-options"] == "nosniff" and api.headers["x-frame-options"] == "DENY"
    assert api.headers["cache-control"] == "no-store" and api.headers["referrer-policy"] == "same-origin"
    d = c.get("/dashboard/")
    assert d.status_code == 200
    csp = d.headers["content-security-policy"]
    assert "script-src 'self'" in csp and "frame-ancestors 'none'" in csp and "unsafe" not in csp


def test_session_cookie_and_server_side_logout():
    with TestClient(app):
        make_user("sec_s", "trainee")
        c = TestClient(app)
        r = c.post("/api/auth/login", json={"username": "sec_s", "password": PASSWORD})
        cookie = r.headers["set-cookie"].lower()
        assert "httponly" in cookie and "samesite=strict" in cookie and "path=/" in cookie
        token = c.cookies.get(next(iter(c.cookies.keys())))
        assert token and token not in r.text                         # never in the response body
        with closing(sqlite3.connect(db_path())) as db:
            stored = [x[0] for x in db.execute("SELECT token_hash FROM auth_tokens")]
        assert token not in stored and len(stored) >= 1                # only a hash is stored
        stolen = TestClient(app)
        stolen.cookies.set(next(iter(c.cookies.keys())), token)
        assert stolen.get("/api/auth/me").status_code == 200
        c.post("/api/auth/logout")
        assert stolen.get("/api/auth/me").status_code == 401           # logout ends the session on the server
        assert TestClient(app).get("/api/auth/me", headers={"Authorization": "Bearer not-a-token"}).status_code == 401


def test_errors_do_not_expose_internals():
    path = "/api/__test_failure"

    async def boom():
        raise RuntimeError("secret C:/internal/path password=hunter2")
    from fastapi.routing import APIRoute
    app.router.routes.insert(0, APIRoute(path, boom, include_in_schema=False))     # ahead of the static-file mount
    try:
        r = TestClient(app, raise_server_exceptions=False).get(path)
        assert r.status_code == 500 and "secret" not in r.text and "Traceback" not in r.text and "hunter2" not in r.text
    finally:
        app.router.routes[:] = [x for x in app.router.routes if getattr(x, "path", None) != path]
    nf = TestClient(app).get("/api/no-such-endpoint")
    assert nf.status_code in (401, 404) and "Traceback" not in nf.text


def test_input_validation(tr):
    with TestClient(app):
        make_user("sec_log", "logistics_officer")
        c = TestClient(app)
        c.post("/api/auth/login", json={"username": "sec_log", "password": PASSWORD})
        assert c.post("/api/r/stock_items", json={"sku": "X" * 500, "name": "n", "category": "water"}).status_code == 422
        assert c.post("/api/r/stock_items", json={"sku": "S1", "name": "n", "category": "not-a-category"}).status_code == 422
        assert c.get("/api/r/stock_items/not-a-number").status_code == 422
        it = c.post("/api/r/stock_items", json={"sku": "SEC-1", "name": "Security test item", "category": "water"}).json()
        assert c.post("/api/stock/movements", json={"kind": "issue", "item_id": it["id"], "quantity": -5, "from_location_id": 1}).status_code == 422
        r = c.get("/api/r/stock_items", params={"q": "x' OR '1'='1"})                  # query text is a parameter, never SQL
        assert r.status_code == 200 and r.json()["items"] == []
        assert c.get("/api/search", params={"q": "%' OR 1=1 --"}).status_code == 200
        assert c.post("/api/auth/login", json={"username": "a" * 10000, "password": "x"}).status_code in (401, 422)
        assert c.post("/api/r/stock_items", content=b"{not json", headers={"Content-Type": "application/json"}).status_code == 422


def test_audit_log_cannot_be_changed_through_the_api():
    writes = [(m, p) for m, p in routes() if "audit" in p and m != "GET"]
    assert writes == [], writes
