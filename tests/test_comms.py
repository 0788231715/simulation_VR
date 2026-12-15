"""Expansion Phase 11 (communications and institutional coordination): announcements and alerts with
acknowledgement, messages with delivery and read status, simulated offline and degraded devices with recovery and
event history, rule-based notifications from domain events (department scope, not for one's own action), tasks with
verification by someone else, incident reports with confidential details, and protected audit content."""
import time

import pytest
from fastapi.testclient import TestClient

from app.main import app
from helpers import PASSWORD, make_user


def login(username):
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"username": username, "password": PASSWORD}).status_code == 200
    return c


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


@pytest.fixture(scope="module")
def env():
    with TestClient(app):
        make_user("c_admin", "admin")
        admin = login("c_admin")
        d1 = ok(admin.post("/api/departments", json={"name": "North wing (fictional)", "code": "CN1"}), 201)["id"]
        d2 = ok(admin.post("/api/departments", json={"name": "South wing (fictional)", "code": "CS1"}), 201)["id"]
        # a department-limited approver role, to check notification scope
        ok(admin.post("/api/roles", json={"key": "c_stock_appr", "name": "Stock approver (dept)", "permissions": [
            {"permission": "logistics.read", "scope": "department"}, {"permission": "logistics.approve", "scope": "department"}]}), 201)
        for u, role, d in (("c_inst", "instructor", d1), ("c_inst2", "instructor", d1), ("c_log", "logistics_officer", d1), ("c_log_s", "logistics_officer", d2),
                           ("c_appr_n", "c_stock_appr", d1), ("c_appr_s", "c_stock_appr", d2), ("c_tr", "trainee", d1), ("c_tr2", "trainee", d2),
                           ("c_aud", "auditor", None), ("c_med", "medical_officer", d1), ("c_coord", "coordinator", d1), ("c_eng", "engineer", d1)):
            make_user(u, role, department_id=d)
        yield {"d1": d1, "d2": d2, "admin": admin, **{k: login("c_" + k) for k in ("inst", "inst2", "log", "log_s", "appr_n", "appr_s", "tr", "tr2", "aud", "med", "coord", "eng")}}


def uid(c):
    return ok(c.get("/api/auth/me"))["id"]


def test_announcements_and_alerts(env):
    inst, tr, tr2, aud, coord = env["inst"], env["tr"], env["tr2"], env["aud"], env["coord"]
    assert tr.post("/api/announcements", json={"title": "Hello", "body": "x"}).status_code == 403
    a = ok(inst.post("/api/announcements", json={"title": "North wing briefing at 08:00", "body": "Hall B.", "audience": "department", "department_id": env["d1"]}), 201)
    assert any(x["id"] == a["id"] for x in ok(tr.get("/api/announcements")))
    assert not any(x["id"] == a["id"] for x in ok(tr2.get("/api/announcements")))        # other department
    al = ok(inst.post("/api/announcements", json={"kind": "alert", "title": "Storm warning (exercise)", "body": "Stay indoors.", "audience": "department", "department_id": env["d1"]}), 201)
    assert al["priority"] == "emergency" and al["require_ack"]
    s = ok(tr.get("/api/comms/summary"))
    assert any(x["id"] == al["id"] for x in s["alerts"])
    ok(tr.post(f"/api/announcements/{al['id']}/ack"))
    assert not any(x["id"] == al["id"] for x in ok(tr.get("/api/comms/summary"))["alerts"])
    st = ok(aud.get(f"/api/announcements/{al['id']}/acks"))
    assert st["acknowledged"] == 1 and "c_tr" not in st["pending"] and "c_inst2" in st["pending"]
    # an alert raised from an emergency incident
    inc = ok(coord.post("/api/r/emergency_incidents", json={"title": "Flash flood (exercise)", "kind": "flood", "started_at": "2027-03-01T08:00:00Z", "department_id": env["d1"]}), 201)
    ia = ok(coord.post(f"/api/emergency/incidents/{inc['id']}/alert", json={"message": "Move to high ground by the north track."}), 201)
    assert ia["ref_type"] == "emergency_incident" and "Exercise" in ia["body"]
    assert any(x["id"] == ia["id"] for x in ok(tr.get("/api/comms/summary"))["alerts"])
    ok(inst.post(f"/api/announcements/{a['id']}/withdraw"))
    assert not any(x["id"] == a["id"] for x in ok(tr.get("/api/announcements")))


def test_messages_delivery_and_recovery(env):
    inst, inst2, tr, tr2, aud, admin, coord = env["inst"], env["inst2"], env["tr"], env["tr2"], env["aud"], env["admin"], env["coord"]
    tr_id, tr2_id = uid(tr), uid(tr2)
    assert tr.post("/api/messages", json={"to_user_id": uid(inst), "subject": "Hi", "body": "Hello"}).status_code == 403   # trainees reply only
    m = ok(inst.post("/api/messages", json={"to_user_id": tr_id, "subject": "Range time", "body": "Your slot is 10:00."}), 201)
    assert m["delivery"] == {"delivered": 1, "queued": 0}
    box = ok(tr.get("/api/messages/inbox"))
    assert box["unread"] >= 1 and any(x["id"] == m["id"] and x["status"] == "delivered" for x in box["messages"])
    th = ok(tr.get(f"/api/messages/{m['id']}"))
    assert th["messages"][0]["body"] == "Your slot is 10:00."
    sent = next(x for x in ok(inst.get("/api/messages/sent")) if x["id"] == m["id"])
    assert sent["recipients"][0]["status"] == "read" and sent["recipients"][0]["read_at"]
    assert inst2.get(f"/api/messages/{m['id']}").status_code == 404 and admin.get(f"/api/messages/{m['id']}").status_code == 404   # not a participant
    r = ok(tr.post("/api/messages", json={"thread_id": m["id"], "body": "Understood."}), 201)       # reply without comms.send
    assert r["thread_id"] == m["id"]
    log = ok(admin.get("/api/audit", params={"entity": "message"}))
    assert log and all("10:00" not in str(x) and "Understood" not in str(x) for x in log)          # no message text in the audit
    # offline device: queued until recovery
    assert tr.post("/api/comms/simulate", json={"user_ids": [tr2_id], "state": "offline"}).status_code == 403
    ok(coord.post("/api/comms/simulate", json={"user_ids": [tr2_id], "state": "offline", "reason": "Exercise: radio failure"}))
    q = ok(inst.post("/api/messages", json={"to_user_id": tr2_id, "subject": "Report in", "body": "Report to the gate."}), 201)
    assert q["delivery"] == {"delivered": 0, "queued": 1}
    assert not any(x["id"] == q["id"] for x in ok(tr2.get("/api/messages/inbox"))["messages"])
    assert tr2.get(f"/api/messages/{q['id']}").status_code == 404
    st = ok(aud.get("/api/comms/status"))
    row = next(x for x in st["accounts"] if x["user"] == "c_tr2")
    assert row["state"] == "offline" and row["queued"] == 1 and st["counts"]["offline"] >= 1
    rec = ok(coord.post("/api/comms/simulate", json={"user_ids": [tr2_id], "state": "online", "reason": "Radio replaced"}))
    assert rec["delivered"] == 1
    assert any(x["id"] == q["id"] for x in ok(tr2.get("/api/messages/inbox"))["messages"])
    ev = [e["kind"] for e in ok(aud.get("/api/comms/events", params={"user_id": tr2_id}))]
    assert {"offline", "queued", "online", "delivered", "recovered"} <= set(ev)
    # degraded link: delivered after the delay
    ok(coord.post("/api/comms/simulate", json={"user_ids": [tr2_id], "state": "degraded", "delay_s": 1}))
    g = ok(inst.post("/api/messages", json={"to_user_id": tr2_id, "subject": "Delay test", "body": "x"}), 201)
    assert g["delivery"]["queued"] == 1
    time.sleep(1.2)
    assert any(x["id"] == g["id"] for x in ok(tr2.get("/api/messages/inbox"))["messages"])
    ok(coord.post("/api/comms/simulate", json={"user_ids": [tr2_id], "state": "online"}))
    # department message and a general request
    dm = ok(inst.post("/api/messages", json={"kind": "department", "to_department_id": env["d1"], "subject": "Kit check", "body": "Bring your kit at 07:00."}), 201)
    assert dm["delivery"]["delivered"] >= 5
    rq = ok(tr.post("/api/messages", json={"thread_id": dm["id"], "body": "Noted."}), 201)
    req = ok(env["log"].post("/api/messages", json={"kind": "request", "to_department_id": env["d1"], "subject": "Need range keys", "body": "For Friday."}), 201)
    assert req["request_status"] == "open"
    ok(inst.post("/api/messages", json={"thread_id": req["id"], "body": "Collect them from the office."}), 201)
    assert ok(env["log"].get(f"/api/messages/{req['id']}"))["request_status"] == "answered"
    assert ok(env["log"].post(f"/api/messages/{req['id']}/request-status", json={"status": "closed"}))["request_status"] == "closed"
    # messages to personnel go to their account
    p = ok(admin.post("/api/r/personnel", json={"service_no": "TS-C01", "full_name": "No Account Example"}), 201)
    assert inst.post("/api/messages", json={"to_personnel_id": p["id"], "subject": "Hi", "body": "x"}).status_code == 409


def test_notifications(env):
    log, log_s, appr_n, appr_s, admin = env["log"], env["log_s"], env["appr_n"], env["appr_s"], env["admin"]
    for c in (appr_n, appr_s, log, log_s):
        ok(c.get("/api/notifications"))
    wh = ok(log.post("/api/r/warehouses", json={"code": "WH-C1", "name": "North store", "department_id": env["d1"]}), 201)
    loc = ok(log.post("/api/r/storage_locations", json={"warehouse_id": wh["id"], "code": "N-01"}), 201)
    it = ok(log.post("/api/r/stock_items", json={"sku": "CMS-01", "name": "Tent peg", "category": "tools", "unit_cost": 1, "department_id": env["d1"]}), 201)
    ok(log.post("/api/stock/movements", json={"kind": "receipt", "item_id": it["id"], "quantity": 100, "to_location_id": loc["id"]}), 201)
    mv = ok(log.post("/api/stock/movements", json={"kind": "adjustment", "item_id": it["id"], "quantity": -30, "to_location_id": loc["id"], "reason": "Count"}), 201)
    assert mv["status"] == "pending"
    n_n = ok(appr_n.get("/api/notifications"))
    n_s = ok(appr_s.get("/api/notifications"))
    mine = ok(log.get("/api/notifications"))
    assert any(x["kind"] == "stock_movement.requested" for x in n_n["items"])        # same department
    assert not any(x["kind"] == "stock_movement.requested" for x in n_s["items"])    # other department
    assert not any(x["kind"] == "stock_movement.requested" for x in mine["items"])   # own action
    assert any(x["kind"] == "stock_movement.requested" for x in ok(log_s.get("/api/notifications"))["items"])   # unscoped approver
    ok(appr_n.post("/api/notifications/read", json={"all": True}))
    assert ok(appr_n.get("/api/notifications"))["unread"] == 0


def test_tasks(env):
    inst, inst2, tr, eng, coord = env["inst"], env["inst2"], env["tr"], env["eng"], env["coord"]
    assert tr.post("/api/tasks", json={"title": "Sweep the hall", "assignee_id": uid(tr)}).status_code == 403
    t = ok(inst.post("/api/tasks", json={"title": "Check the range fence", "assignee_id": uid(eng), "priority": "high", "due_at": "2020-01-01T10:00:00Z"}), 201)
    assert t["code"].startswith("T-") and t["overdue"]
    assert any(n["kind"] == "task.assigned" for n in ok(eng.get("/api/notifications"))["items"])
    assert ok(eng.get("/api/comms/summary"))["overdue_tasks"] >= 1
    assert inst2.post(f"/api/tasks/{t['id']}/progress", json={"progress": 50}).status_code == 403
    ok(eng.post(f"/api/tasks/{t['id']}/progress", json={"progress": 40, "note": "North side done"}))
    assert eng.post(f"/api/tasks/{t['id']}/progress", json={"progress": 100, "done": True}).status_code == 422
    ok(eng.post(f"/api/tasks/{t['id']}/progress", json={"progress": 100, "done": True, "note": "Fence repaired"}))
    assert eng.post(f"/api/tasks/{t['id']}/verify", json={"decision": "verify"}).status_code == 403    # engineer is the assignee
    r = ok(inst2.post(f"/api/tasks/{t['id']}/verify", json={"decision": "return", "note": "Gate hinge still loose"}))
    assert r["status"] == "in_progress"
    ok(eng.post(f"/api/tasks/{t['id']}/progress", json={"progress": 100, "done": True, "note": "Hinge fixed"}))
    v = ok(inst2.post(f"/api/tasks/{t['id']}/verify", json={"decision": "verify"}))
    assert v["status"] == "verified" and v["verified_by_name"] == "c_inst2" and len(v["history"]) == 6
    assert any(x["id"] == t["id"] for x in ok(inst.get("/api/tasks", params={"scope": "department"})))
    assert tr.get("/api/tasks", params={"scope": "department"}).status_code == 403
    ev = ok(coord.post("/api/r/evacuations", json={"origin": "town", "shelter_id": ok(coord.post("/api/r/shelters", json={"name": "C hall", "capacity": 10}), 201)["id"],
                                                   "reason": "Exercise"}), 201)
    lt = ok(coord.post("/api/tasks", json={"title": "Prepare the evacuation list", "assignee_id": uid(inst), "ref_type": "evacuation", "ref_id": ev["id"]}), 201)
    assert lt["ref_type"] == "evacuation"
    assert inst.post("/api/tasks", json={"title": "Bad link", "assignee_id": uid(eng), "ref_type": "evacuation", "ref_id": 99999}).status_code == 404
    assert eng.post("/api/tasks", json={"title": "Peek", "assignee_id": uid(inst), "ref_type": "evacuation", "ref_id": ev["id"]}).status_code == 403   # no humanitarian.read


def test_incident_reports_and_privacy(env):
    tr, inst, inst2, aud, eng, med, admin = env["tr"], env["inst"], env["inst2"], env["aud"], env["eng"], env["med"], env["admin"]
    r = ok(tr.post("/api/incident-reports", json={"title": "Loose step on the tower", "description": "The third step moves when stood on.", "category": "safety",
                                                  "location": "Range tower"}), 201)
    c = ok(tr.post("/api/incident-reports", json={"title": "Concern about treatment", "description": "Fictional: a trainee was shouted at repeatedly.", "category": "conduct"}), 201)
    assert r["code"].startswith("IR-") and c["confidential"]
    assert any(n["kind"] == "incident_report.submitted" for n in ok(inst.get("/api/notifications"))["items"])
    seen = {x["id"]: x for x in ok(aud.get("/api/incident-reports"))}
    assert seen[r["id"]]["description"].startswith("The third") and seen[c["id"]]["description"] == "(protected)"
    assert ok(inst.get(f"/api/incident-reports/{c['id']}"))["description"].startswith("Fictional")
    assert env["tr2"].get(f"/api/incident-reports/{r['id']}").status_code == 404
    assert inst.post(f"/api/incident-reports/{r['id']}/assign", json={"assigned_to": uid(eng)}).status_code == 409   # classify first
    ok(inst.post(f"/api/incident-reports/{r['id']}/classify", json={"category": "facility", "severity": "high"}))
    assert inst.post(f"/api/incident-reports/{r['id']}/assign", json={"assigned_to": uid(tr)}).status_code == 422   # not the reporter
    a = ok(inst.post(f"/api/incident-reports/{r['id']}/assign", json={"assigned_to": uid(eng)}))
    task = next(x for x in ok(eng.get("/api/tasks")) if x["id"] == a["task_id"])
    assert task["priority"] == "urgent" and task["ref_type"] == "incident_report"
    ok(eng.post(f"/api/incident-reports/{r['id']}/resolve", json={"resolution": "Step bolted and checked."}))
    assert ok(eng.get("/api/tasks"))[0]["status"] in ("done", "open", "verified")
    assert eng.post(f"/api/incident-reports/{r['id']}/approve", json={"decision": "approve"}).status_code == 403   # no incidents.manage
    ok(inst2.post(f"/api/incident-reports/{r['id']}/approve", json={"decision": "approve"}))
    assert next(x for x in ok(eng.get("/api/tasks")) if x["id"] == a["task_id"])["status"] == "verified"
    ok(inst.post(f"/api/incident-reports/{r['id']}/close"))
    assert any(n["kind"] == "incident_report.closed" for n in ok(tr.get("/api/notifications"))["items"])
    h = ok(tr.get(f"/api/incident-reports/{r['id']}/history"))
    assert [x["action"] for x in h] == ["incident_report.submitted", "incident_report.classified", "incident_report.assigned", "incident_report.resolved",
                                        "incident_report.approved", "incident_report.closed"]
    # protected audit content (Phase 9 records and confidential reports)
    ok(inst.post(f"/api/incident-reports/{c['id']}/classify", json={"category": "conduct", "severity": "medium"}))
    m = ok(inst.post("/api/medical/incidents/report", json={"kind": "injury", "brief": "Twisted ankle on the log step"}), 201)
    ok(med.patch(f"/api/r/medical_incidents/{m['id']}", json={"details": "Sprain suspected", "treatment": "Ice and support"}))
    rows = ok(admin.get("/api/audit", params={"entity": "medical_incident"}))
    upd = next(x for x in rows if x["action"] == "medical_incident.updated")
    assert upd["after"]["details"] == "(protected)" and "Sprain" not in str(rows)
    ev = ok(admin.get("/api/events", params={"type": "medical_incident.updated"}))
    assert ev and "Sprain" not in str(ev)
