"""API tests. They run against a temporary database (see conftest.py)."""
from contextlib import closing
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app.main import app
from helpers import PASSWORD, make_user


@pytest.fixture(scope="module")
def client():
    # `with` runs the lifespan, which applies the migrations. Listing results needs an instructor login (Phase 6).
    with TestClient(app) as c:
        make_user("inst_api", "instructor")
        assert c.post("/api/auth/login", json={"username": "inst_api", "password": PASSWORD}).status_code == 200
        yield c


def post(client, **fields):
    body = {"soldier": "Tester", "weapon": "AK-47", "mode": "test", **fields}
    return client.post("/api/sessions", json=body)


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_create_session_grades_on_server(client):
    r = post(client, shots=20, hits=17, score=120, position="Prone")
    assert r.status_code == 201
    s = r.json()
    assert s["accuracy"] == 85.0 and s["rating"] == "Marksman" and s["position"] == "Prone"


def test_negative_score_is_allowed(client):
    # Test mode deducts 5 points per early shot, so a negative total is a legitimate result.
    assert post(client, score=-15, shots=0, hits=0).status_code == 201


def test_hits_cannot_exceed_shots(client):
    r = post(client, shots=10, hits=20)
    assert r.status_code == 422


def test_fibua_valid_details(client):
    r = post(client, soldier="Fib", mode="fibua", shots=10, hits=6,
             details={"outcome": "cleared", "hits_taken": 1, "civilians_hit": 0, "enemies_left": 0})
    assert r.status_code == 201 and r.json()["rating"] == "Excellent"


@pytest.mark.parametrize("details", [
    {"outcome": "cleared", "civilians_hit": "x"},
    {"outcome": "cleared", "hits_taken": -1},
    {"outcome": 5},
])
def test_malformed_details_rejected_not_crashing(client, details):
    r = post(client, mode="fibua", details=details)
    assert r.status_code == 422


def test_created_at_is_timezone_aware(client):
    s = post(client, shots=1, hits=1).json()
    assert datetime.fromisoformat(s["created_at"].replace("Z", "+00:00")).tzinfo is not None
    listed = client.get("/api/sessions", params={"limit": 1}).json()[0]
    assert datetime.fromisoformat(listed["created_at"].replace("Z", "+00:00")).tzinfo is not None


def test_list_filters(client):
    post(client, soldier="Filterme", mode="fibua", details={"outcome": "casualty"})
    rows = client.get("/api/sessions", params={"soldier": "filterm", "mode": "fibua"}).json()
    assert rows and all(r["soldier"] == "Filterme" and r["mode"] == "fibua" for r in rows)


def test_leaderboard_sorted_by_score(client):
    rows = client.get("/api/leaderboard", params={"mode": "test", "limit": 50}).json()
    scores = [r["score"] for r in rows]
    assert scores == sorted(scores, reverse=True) and all(r["mode"] == "test" for r in rows)


def test_soldier_summary(client):
    post(client, soldier="Summ", shots=10, hits=5, score=40)
    post(client, soldier="Summ", shots=10, hits=10, score=90)
    assert client.get("/api/soldiers/Summ/summary").json() == {
        "soldier": "Summ", "sessions": 2, "avg_accuracy": 75.0, "best_score": 90}


def test_legacy_rows_still_listed(client):
    # Rows saved before input validation existed (e.g. hits > shots) must not break the list endpoints.
    import os
    import sqlite3
    path = os.environ["TACSIM_DATABASE_URL"].split(":///", 1)[1]
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("INSERT INTO training_sessions (soldier, weapon, mode, position, score, shots, hits,"
                   " accuracy, duration_s, rating, details, created_at) VALUES"
                   " ('Legacy','AK-47','test','',-50,10,20,200.0,0,'Marksman','{}','2026-10-07 09:00:00')")
    rows = client.get("/api/sessions", params={"soldier": "Legacy"}).json()
    assert len(rows) == 1 and rows[0]["created_at"].endswith(("Z", "+00:00"))
