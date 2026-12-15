"""Analytics and predictive assistance (expansion Phase 12): deterministic calculations and statistical estimates.

Nothing here is AI. Every result is a `finding()`: the figures plus where they came from (tables, row counts,
period), the method, the assumptions, a confidence level with its reason, the limitations and what a person must
review. Calculations ("calculation") are counts and averages of recorded data. Estimates ("estimate") are simple,
named statistics (moving averages, intervals between events, median and MAD) and are never stated as facts.
When there is not enough data, the result says so ("insufficient") and gives no figure: nothing is filled in.

The AI layer (services/ai.py) only rewrites these findings into report text; it never calculates.
"""
import math
import statistics
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select

from app.models.logistics import FuelRecord, MaintenancePlan, RepairRequest, StockItem, StockLevel, StockMovement, Vehicle, VehicleTrip
from app.models.platform import EquipmentItem, Inspection, Trainee
from app.models.session import TrainingSession
from app.models.support import EmergencyIncident, MedicalIncident
from app.models.training import (Assessment, AssessmentRecord, Attendance, Certificate, CompetencyRecord, Course, CourseSession, Enrollment,
                                 Facility, Scenario, ScenarioRun)
from app.models.comms import IncidentReport
from app.services.humanitarian import PLANNING

REVIEW = {"calculation": "Check against the source records before acting on it.",
          "estimate": "An estimate, not a fact: a responsible person decides whether and how to act on it.",
          "suggestion": "A suggestion only: nothing is changed until a responsible person approves it through the normal workflow."}


def now() -> datetime:
    return datetime.now(timezone.utc)


def _utc(t):
    if t is None:
        return None
    if isinstance(t, datetime):
        return t if t.tzinfo else t.replace(tzinfo=timezone.utc)
    return datetime(t.year, t.month, t.day, tzinfo=timezone.utc)


def source(table: str, rows: int, start=None, end=None, note: str = "") -> dict:
    return {"table": table, "rows": rows, "from": start.isoformat()[:10] if start else None, "to": end.isoformat()[:10] if end else None, "note": note}


def finding(key, title, kind, figures, sources, method, assumptions=(), confidence=("high", "Counted directly from recorded data."), limitations=(), review=None):
    """The explainability contract every analytics result follows."""
    level, reason = confidence
    return {"key": key, "title": title, "kind": kind, "figures": figures, "sources": list(sources), "method": method,
            "assumptions": list(assumptions), "confidence": {"level": level, "reason": reason}, "limitations": list(limitations),
            "review": review or REVIEW[kind], "generated_at": now().isoformat()}


# ---- small statistics, all deterministic ------------------------------------------------------------------------------
def weekly(points, weeks: int, end: datetime) -> list[float]:
    """Sum (time, value) points into `weeks` weekly buckets ending at `end`, oldest first; empty weeks are 0."""
    out = [0.0] * weeks
    for t, v in points:
        age = (end - _utc(t)).total_seconds() / (7 * 86400)
        if 0 <= age < weeks:
            out[weeks - 1 - int(age)] += v
    return out


def trend(series: list[float]) -> float:
    """Least-squares slope per step."""
    n = len(series)
    if n < 2:
        return 0.0
    mx, my = (n - 1) / 2, sum(series) / n
    den = sum((i - mx) ** 2 for i in range(n))
    return sum((i - mx) * (y - my) for i, y in enumerate(series)) / den if den else 0.0


def robust_z(history: list[float], x: float) -> float | None:
    """(x - median) / (1.4826 x MAD). When over half the history is identical (MAD 0) the mean absolute deviation
    x 1.2533 is used instead; None when the history has no spread at all (cannot judge)."""
    if len(history) < 5:
        return None
    med = statistics.median(history)
    dev = [abs(h - med) for h in history]
    spread = statistics.median(dev) * 1.4826 or statistics.fmean(dev) * 1.2533
    return None if spread == 0 else (x - med) / spread


def demand_forecast(series: list[float], horizon_weeks: int = 4, active_weeks_needed: int = 4) -> dict:
    """Moving-average demand estimate with a 90 % interval (normal approximation). Insufficient without
    `active_weeks_needed` weeks that had any demand."""
    active = sum(1 for v in series if v > 0)
    if active < active_weeks_needed:
        return {"level": "insufficient", "reason": f"Only {active} week(s) with any issue in the last {len(series)}; at least {active_weeks_needed} are needed."}
    recent = series[-8:]
    mean = statistics.fmean(recent)
    sd = statistics.pstdev(recent)
    cv = sd / mean if mean else math.inf
    half = 1.645 * sd * math.sqrt(horizon_weeks)
    level = "medium" if active >= 8 and cv < 0.5 else "low"
    why = (f"{active} active weeks; week-to-week variation is {round(cv * 100)} % of the mean" +
           (" (steady enough for a rough planning figure)." if level == "medium" else " (too few weeks or too variable for more than a rough indication)."))
    return {"level": level, "reason": why, "mean_weekly": round(mean, 2), "expected": round(mean * horizon_weeks, 1),
            "low": round(max(0.0, mean * horizon_weeks - half), 1), "high": round(mean * horizon_weeks + half, 1), "trend_per_week": round(trend(series), 2)}


def interval_forecast(times: list[datetime]) -> dict:
    """Next event from the mean interval between past events (at least three events)."""
    ts = sorted(_utc(t) for t in times)
    if len(ts) < 3:
        return {"level": "insufficient", "reason": f"{len(ts)} event(s) recorded; at least 3 are needed to measure intervals."}
    gaps = [(b - a).total_seconds() / 86400 for a, b in zip(ts, ts[1:])]
    mean, sd = statistics.fmean(gaps), statistics.pstdev(gaps)
    level = "medium" if len(gaps) >= 4 and sd < 0.5 * mean else "low"
    nxt = ts[-1] + timedelta(days=mean)
    return {"level": level, "reason": f"{len(gaps)} interval(s), mean {mean:.1f} days, spread {sd:.1f} days.", "mean_days": round(mean, 1),
            "next": nxt.date().isoformat(), "window_from": (nxt - timedelta(days=sd)).date().isoformat(), "window_to": (nxt + timedelta(days=sd)).date().isoformat()}


def pct(a, b):
    return round(100 * a / b, 1) if b else None


# ---- 12.1 analytics ---------------------------------------------------------------------------------------------------------
async def personnel_performance(db, a, days: int = 90) -> dict:
    """Per trainee: trainer sessions, approved assessments and scenario runs, attendance (calculation)."""
    end, start = now(), now() - timedelta(days=days)
    trainees = (await db.execute(a.where(select(Trainee).where(Trainee.active), Trainee.department_id).order_by(Trainee.name))).scalars().all()
    ids = [t.id for t in trainees] or [-1]
    ses = (await db.execute(select(TrainingSession).where(TrainingSession.trainee_id.in_(ids), TrainingSession.created_at >= start))).scalars().all()
    recs = (await db.execute(select(AssessmentRecord).where(AssessmentRecord.trainee_id.in_(ids), AssessmentRecord.status == "approved",
                                                            AssessmentRecord.created_at >= start))).scalars().all()
    runs = (await db.execute(select(ScenarioRun).where(ScenarioRun.trainee_id.in_(ids), ScenarioRun.status == "approved", ScenarioRun.created_at >= start))).scalars().all()
    att = (await db.execute(select(Attendance).where(Attendance.trainee_id.in_(ids), Attendance.recorded_at >= start))).scalars().all()
    rows = []
    for t in trainees:
        s = [x for x in ses if x.trainee_id == t.id]
        r = [x for x in recs if x.trainee_id == t.id]
        u = [x for x in runs if x.trainee_id == t.id]
        ta = [x for x in att if x.trainee_id == t.id]
        half = end - timedelta(days=days / 2)
        new = [x.accuracy for x in s if _utc(x.created_at) >= half]
        old = [x.accuracy for x in s if _utc(x.created_at) < half]
        rows.append({"trainee_id": t.id, "trainee": t.name, "group": t.group, "sessions": len(s),
                     "mean_accuracy": round(statistics.fmean(x.accuracy for x in s), 1) if s else None,
                     "accuracy_change": round(statistics.fmean(new) - statistics.fmean(old), 1) if new and old else None,
                     "assessments": len(r), "assessment_pass_rate": pct(sum(x.result == "pass" for x in r), len(r)),
                     "scenario_runs": len(u), "scenario_pass_rate": pct(sum(x.result == "pass" for x in u), len(u)),
                     "attendance_rate": pct(sum(x.status in ("present", "late") for x in ta), len(ta))})
    with_data = [x for x in rows if x["sessions"] or x["assessments"] or x["scenario_runs"]]
    cohort = {"trainees": len(rows), "with_results": len(with_data),
              "mean_accuracy": round(statistics.fmean(x["mean_accuracy"] for x in rows if x["mean_accuracy"] is not None), 1) if any(x["mean_accuracy"] is not None for x in rows) else None,
              "assessment_pass_rate": pct(sum(x.result == "pass" for x in recs), len(recs)), "scenario_pass_rate": pct(sum(x.result == "pass" for x in runs), len(runs)),
              "attendance_rate": pct(sum(x.status in ("present", "late") for x in att), len(att))}
    return finding("personnel_performance", "Trainee performance", "calculation", {"period_days": days, "cohort": cohort, "rows": rows},
                   [source("trainees", len(trainees)), source("sessions (trainer)", len(ses), start, end), source("assessment_records (approved)", len(recs), start, end),
                    source("scenario_runs (approved)", len(runs), start, end), source("attendance", len(att), start, end)],
                   "Counts and means per trainee. Only assessments and scenario runs approved by a second person are counted. Accuracy change compares "
                   "the second half of the period with the first.",
                   ["Trainer accuracy is the hits/shots figure the trainer records.", "Late counts as attended."],
                   ("high", "Counted directly from recorded data.") if with_data else ("insufficient", "No results recorded in the period."),
                   ["Trainer sessions typed under a name that is not linked to a trainee are not included.",
                    "Different trainer modes are averaged together; compare like with like before judging a person."])


async def training_progress(db, a) -> dict:
    courses = (await db.execute(a.where(select(Course).where(Course.active), Course.department_id).order_by(Course.code))).scalars().all()
    ids = [c.id for c in courses] or [-1]
    enr = (await db.execute(select(Enrollment).where(Enrollment.course_id.in_(ids)))).scalars().all()
    ses = (await db.execute(select(CourseSession).where(CourseSession.course_id.in_(ids)))).scalars().all()
    att = (await db.execute(select(Attendance).where(Attendance.session_id.in_([s.id for s in ses] or [-1])))).scalars().all()
    asm = (await db.execute(select(Assessment).where(Assessment.course_id.in_(ids)))).scalars().all()
    recs = (await db.execute(select(AssessmentRecord).where(AssessmentRecord.assessment_id.in_([x.id for x in asm] or [-1]), AssessmentRecord.status == "approved"))).scalars().all()
    certs = (await db.execute(select(Certificate).where(Certificate.course_id.in_(ids), ~Certificate.revoked))).scalars().all()
    by_ses = {s.id: s.course_id for s in ses}
    by_asm = {x.id: x.course_id for x in asm}
    rows = []
    for c in courses:
        e = Counter(x.status for x in enr if x.course_id == c.id)
        s = Counter(x.status for x in ses if x.course_id == c.id)
        at = [x for x in att if by_ses.get(x.session_id) == c.id]
        r = [x for x in recs if by_asm.get(x.assessment_id) == c.id]
        total = sum(e.values())
        rows.append({"course": c.code, "title": c.title, "enrolled": total, "completed": e.get("completed", 0), "completion_rate": pct(e.get("completed", 0), total),
                     "sessions_held": s.get("held", 0), "sessions_planned": s.get("scheduled", 0), "attendance_rate": pct(sum(x.status in ("present", "late") for x in at), len(at)),
                     "assessment_pass_rate": pct(sum(x.result == "pass" for x in r), len(r)), "certificates": sum(1 for x in certs if x.course_id == c.id)})
    return finding("training_progress", "Training progress", "calculation", {"rows": rows, "totals": {"courses": len(rows), "enrolled": len(enr),
                   "completed": sum(x.status == "completed" for x in enr), "certificates": len(certs)}},
                   [source("courses", len(courses)), source("enrollments", len(enr)), source("course_sessions", len(ses)), source("attendance", len(att)),
                    source("assessment_records (approved)", len(recs)), source("certificates (not revoked)", len(certs))],
                   "Counts per course of enrolments by status, sessions by status, attendance and approved assessment results.",
                   ["Completion rate = completed / all enrolments (including withdrawn)."],
                   ("high", "Counted directly from recorded data.") if enr or ses else ("insufficient", "No enrolments or sessions recorded."),
                   ["Courses in progress lower the completion rate until they finish."])


async def equipment_condition(db, a_eq, a_log=None) -> dict:
    items = (await db.execute(a_eq.where(select(EquipmentItem), EquipmentItem.department_id))).scalars().all()
    since = now() - timedelta(days=90)
    insp = (await db.execute(select(Inspection).where(Inspection.item_id.in_([i.id for i in items] or [-1]), Inspection.created_at >= since))).scalars().all()
    veh = (await db.execute(a_log.where(select(Vehicle), Vehicle.department_id))).scalars().all() if a_log else []
    rep = (await db.execute(select(RepairRequest).where(RepairRequest.status.in_(("open", "in_progress")), RepairRequest.out_of_service,
                                                        RepairRequest.equipment_id.in_([i.id for i in items] or [-1])))).scalars().all()
    by_cat = defaultdict(Counter)
    for i in items:
        by_cat[i.category][i.condition] += 1
    figs = {"items": len(items), "by_status": dict(Counter(i.status for i in items)), "by_condition": dict(Counter(i.condition for i in items)),
            "by_category": {k: dict(v) for k, v in sorted(by_cat.items())}, "serviceable_rate": pct(sum(i.status == "serviceable" for i in items), len(items)),
            "inspections_90d": len(insp), "inspection_pass_rate": pct(sum(x.result == "pass" for x in insp), len(insp)), "out_of_service_repairs": len(rep),
            "vehicles": {"total": len(veh), "by_status": dict(Counter(v.status for v in veh))} if a_log else None}
    return finding("equipment_condition", "Equipment condition", "calculation", figs,
                   [source("equipment_items", len(items)), source("inspections", len(insp), since, now()), source("repair_requests (open, out of service)", len(rep))]
                   + ([source("vehicles", len(veh))] if a_log else []),
                   "Counts by status, condition and category; inspection pass rate over 90 days.", [],
                   ("high", "Counted directly from recorded data.") if items else ("insufficient", "No equipment recorded."),
                   ["Condition is as last recorded; items not inspected recently may have changed."] + ([] if a_log else ["Vehicles need logistics access and are not shown."]))


async def _issues(db, a, start):
    q = (select(StockMovement.item_id, StockMovement.created_at, StockMovement.quantity, StockMovement.kind)
         .join(StockItem, StockItem.id == StockMovement.item_id).where(StockMovement.status == "posted", StockMovement.created_at >= start))
    return (await db.execute(a.where(q, StockItem.department_id))).all()


async def inventory_trends(db, a, weeks: int = 12) -> dict:
    end, start = now(), now() - timedelta(weeks=weeks)
    items = (await db.execute(a.where(select(StockItem).where(StockItem.active), StockItem.department_id).order_by(StockItem.sku))).scalars().all()
    mv = await _issues(db, a, start)
    level = dict((await db.execute(select(StockLevel.item_id, func.sum(StockLevel.quantity)).group_by(StockLevel.item_id))).all())
    rows = []
    for it in items:
        m = [x for x in mv if x.item_id == it.id]
        iss = weekly([(x.created_at, x.quantity) for x in m if x.kind == "issue"], weeks, end)
        rows.append({"item_id": it.id, "sku": it.sku, "name": it.name, "unit": it.unit, "on_hand": round(level.get(it.id, 0) or 0, 2), "min_level": it.min_level,
                     "below_min": (level.get(it.id, 0) or 0) < it.min_level, "issued": round(sum(iss), 2),
                     "received": round(sum(x.quantity for x in m if x.kind == "receipt"), 2),
                     "adjusted": round(sum(x.quantity for x in m if x.kind == "adjustment"), 2), "weekly_issues": [round(v, 2) for v in iss],
                     "trend_per_week": round(trend(iss), 2)})
    return finding("inventory_trends", "Inventory trends", "calculation", {"weeks": weeks, "rows": rows, "below_min": sum(r["below_min"] for r in rows)},
                   [source("stock_items", len(items)), source("stock_movements (posted)", len(mv), start, end), source("stock_levels", len(level))],
                   "Weekly sums of posted issues, receipts and adjustments; the trend is the least-squares slope of weekly issues.",
                   ["Pending and rejected movements are left out."],
                   ("high", "Counted directly from recorded data.") if items else ("insufficient", "No stock items recorded."),
                   ["A trend over few weeks can be driven by a single large issue."])


async def maintenance_history(db, a_eq, a_log=None, days: int = 180) -> dict:
    end, start = now(), now() - timedelta(days=days)
    eq_ids = [i for (i,) in (await db.execute(a_eq.where(select(EquipmentItem.id), EquipmentItem.department_id))).all()]
    veh_ids = [i for (i,) in (await db.execute(a_log.where(select(Vehicle.id), Vehicle.department_id))).all()] if a_log else []
    rep = (await db.execute(select(RepairRequest).where(RepairRequest.created_at >= start,
                                                        (RepairRequest.equipment_id.in_(eq_ids or [-1])) | (RepairRequest.vehicle_id.in_(veh_ids or [-1]))))).scalars().all()
    done = [r for r in rep if r.status == "done" and r.closed_at]
    ttr = [(_utc(r.closed_at) - _utc(r.created_at)).total_seconds() / 86400 for r in done]
    plans = (await db.execute(select(MaintenancePlan).where(MaintenancePlan.active, (MaintenancePlan.equipment_id.in_(eq_ids or [-1])) | (MaintenancePlan.vehicle_id.in_(veh_ids or [-1]))))).scalars().all()
    today = end.date()
    months = Counter(_utc(r.created_at).strftime("%Y-%m") for r in rep)
    figs = {"period_days": days, "repairs": len(rep), "by_status": dict(Counter(r.status for r in rep)), "by_priority": dict(Counter(r.priority for r in rep)),
            "per_month": dict(sorted(months.items())), "mean_days_to_repair": round(statistics.fmean(ttr), 1) if ttr else None,
            "median_days_to_repair": round(statistics.median(ttr), 1) if ttr else None, "repair_cost": round(sum(r.cost for r in rep), 2),
            "plans": len(plans), "plans_overdue": sum(p.next_due < today for p in plans), "plans_due_30d": sum(today <= p.next_due <= today + timedelta(days=30) for p in plans)}
    return finding("maintenance_history", "Maintenance history", "calculation", figs,
                   [source("repair_requests", len(rep), start, end), source("maintenance_plans (active)", len(plans))],
                   "Counts by status, priority and month; time to repair = closed minus opened, for completed repairs.", [],
                   ("high", "Counted directly from recorded data.") if rep or plans else ("insufficient", "No repairs or plans recorded."),
                   ["Repairs still open are not in the time-to-repair figures."])


async def resource_utilization(db, a_log, a_tr=None, days: int = 30) -> dict:
    end, start = now(), now() - timedelta(days=days)
    veh = (await db.execute(a_log.where(select(Vehicle), Vehicle.department_id))).scalars().all()
    trips = (await db.execute(select(VehicleTrip).where(VehicleTrip.vehicle_id.in_([v.id for v in veh] or [-1]), VehicleTrip.status != "cancelled",
                                                       VehicleTrip.starts_at >= start, VehicleTrip.starts_at < end))).scalars().all()
    hours_avail = days * 10   # assumption: 10 usable hours a day
    vrows = []
    for v in veh:
        h = sum((_utc(t.ends_at) - _utc(t.starts_at)).total_seconds() / 3600 for t in trips if t.vehicle_id == v.id)
        vrows.append({"vehicle": v.reg_no, "category": v.category, "trips": sum(t.vehicle_id == v.id for t in trips), "hours": round(h, 1), "utilisation": pct(h, hours_avail)})
    frows, ses = [], []
    if a_tr:
        fac = (await db.execute(a_tr.where(select(Facility).where(Facility.active), Facility.department_id))).scalars().all()
        ses = (await db.execute(select(CourseSession).where(CourseSession.facility_id.in_([f.id for f in fac] or [-1]), CourseSession.status != "cancelled",
                                                           CourseSession.starts_at >= start, CourseSession.starts_at < end))).scalars().all()
        for f in fac:
            h = sum((_utc(s.ends_at) - _utc(s.starts_at)).total_seconds() / 3600 for s in ses if s.facility_id == f.id)
            frows.append({"facility": f.name, "kind": f.kind, "sessions": sum(s.facility_id == f.id for s in ses), "hours": round(h, 1), "utilisation": pct(h, hours_avail)})
    return finding("resource_utilization", "Resource utilisation", "calculation", {"period_days": days, "available_hours_each": hours_avail, "vehicles": vrows, "facilities": frows},
                   [source("vehicles", len(veh)), source("vehicle_trips (not cancelled)", len(trips), start, end)] + ([source("course_sessions (not cancelled)", len(ses), start, end)] if a_tr else []),
                   "Booked hours / available hours over the period.", ["Each vehicle and facility is usable 10 hours a day, every day."],
                   ("high", "Counted directly from bookings.") if veh or frows else ("insufficient", "No vehicles or facilities recorded."),
                   ["Booked time is not the same as time actually used.", "Maintenance downtime is not subtracted from available hours."])


async def incident_trends(db, access_map: dict, weeks: int = 8) -> dict:
    """access_map: optional Access per source ('incidents.read', 'emergency.read', 'medical.read')."""
    end, start = now(), now() - timedelta(weeks=weeks)
    series, sources_, counts = {}, [], {}
    for key, perm, model, col, cat in (("incident_reports", "incidents.read", IncidentReport, IncidentReport.reported_at, "category"),
                                       ("emergency_incidents", "emergency.read", EmergencyIncident, EmergencyIncident.started_at, "kind"),
                                       ("medical_incidents", "medical.read", MedicalIncident, MedicalIncident.at, "kind")):
        a = access_map.get(perm)
        if a is None:
            continue
        rows = (await db.execute(a.where(select(model).where(col >= start), model.department_id))).scalars().all()
        ts = [getattr(r, col.key) for r in rows]
        series[key] = weekly([(t, 1) for t in ts], weeks, end)
        counts[key] = {"total": len(rows), "by_type": dict(Counter(getattr(r, cat) for r in rows)),
                       "last_4_weeks": int(sum(series[key][-4:])), "previous_4_weeks": int(sum(series[key][-8:-4]))}
        sources_.append(source(key, len(rows), start, end))
    if not series:
        return finding("incident_trends", "Incident trends", "calculation", None, [], "Weekly counts.", [], ("insufficient", "No incident source is visible to this account."))
    total = sum(c["total"] for c in counts.values())
    return finding("incident_trends", "Incident trends", "calculation", {"weeks": weeks, "weekly": {k: [int(v) for v in s] for k, s in series.items()}, "counts": counts},
                   sources_, "Weekly counts per source and type; the last four weeks are compared with the four before.",
                   ["Medical incidents are counted by type only: no personal or clinical detail is used."],
                   ("high", "Counted directly from recorded data.") if total else ("insufficient", "No incidents recorded in the period."),
                   ["More reports can mean better reporting, not more incidents.", "Exercise incidents are included."])


# ---- 12.2 predictive assistance ----------------------------------------------------------------------------------------------------
async def inventory_forecast(db, a, horizon_weeks: int = 4, history_weeks: int = 12) -> dict:
    end, start = now(), now() - timedelta(weeks=history_weeks)
    items = (await db.execute(a.where(select(StockItem).where(StockItem.active, StockItem.consumable), StockItem.department_id).order_by(StockItem.sku))).scalars().all()
    mv = await _issues(db, a, start)
    level = dict((await db.execute(select(StockLevel.item_id, func.sum(StockLevel.quantity)).group_by(StockLevel.item_id))).all())
    rows = []
    for it in items:
        s = weekly([(x.created_at, x.quantity) for x in mv if x.item_id == it.id and x.kind == "issue"], history_weeks, end)
        f = demand_forecast(s, horizon_weeks)
        on_hand = level.get(it.id, 0) or 0
        row = {"item_id": it.id, "sku": it.sku, "name": it.name, "unit": it.unit, "on_hand": round(on_hand, 2), "lead_days": it.lead_days, "confidence": f["level"], "reason": f["reason"]}
        if f["level"] != "insufficient":
            daily = f["mean_weekly"] / 7
            days = round(on_hand / daily, 1) if daily else None
            row.update({k: f[k] for k in ("mean_weekly", "expected", "low", "high", "trend_per_week")}, days_of_cover=days,
                       reorder_now=days is not None and days <= it.lead_days,
                       suggestion=(f"Consider a requisition now: about {days} days of cover against a {it.lead_days}-day lead time." if days is not None and days <= it.lead_days else ""))
        rows.append(row)
    usable = [r for r in rows if r["confidence"] != "insufficient"]
    return finding("inventory_forecast", f"Stock demand estimate, next {horizon_weeks} weeks", "estimate", {"horizon_weeks": horizon_weeks, "rows": rows},
                   [source("stock_movements (posted issues)", len([x for x in mv if x.kind == "issue"]), start, end), source("stock_levels", len(level))],
                   f"Mean of the last 8 weekly issue totals x {horizon_weeks}, with a 90 % interval of 1.645 x weekly standard deviation x sqrt({horizon_weeks}). "
                   "Days of cover = on hand / mean daily issue.",
                   ["Future use is like the last 8 weeks.", "Weeks are independent.", "Planned exercises and courses are not known to the estimate."],
                   ("medium" if any(r["confidence"] == "medium" for r in usable) else "low", "Per item, shown in each row.") if usable
                   else ("insufficient", "No consumable item has enough issue history."),
                   ["A moving average does not foresee changes in activity.", "Items with under 4 active weeks get no estimate."])


async def maintenance_forecast(db, a_eq, a_log=None) -> dict:
    eq = (await db.execute(a_eq.where(select(EquipmentItem), EquipmentItem.department_id))).scalars().all()
    veh = (await db.execute(a_log.where(select(Vehicle), Vehicle.department_id))).scalars().all() if a_log else []
    rep = (await db.execute(select(RepairRequest).where((RepairRequest.equipment_id.in_([e.id for e in eq] or [-1])) |
                                                       (RepairRequest.vehicle_id.in_([v.id for v in veh] or [-1]))))).scalars().all()
    rows = []
    for kind, assets, fk in (("equipment", eq, "equipment_id"), ("vehicle", veh, "vehicle_id")):
        for x in assets:
            ts = [r.created_at for r in rep if getattr(r, fk) == x.id]
            if len(ts) < 2:
                continue
            f = interval_forecast(ts)
            rows.append({"asset": getattr(x, "label", None) or getattr(x, "reg_no", ""), "type": kind, "repairs": len(ts), "confidence": f["level"], "reason": f["reason"],
                         **{k: f[k] for k in ("mean_days", "next", "window_from", "window_to") if k in f}})
    today = now().date()
    plans = (await db.execute(select(MaintenancePlan).where(MaintenancePlan.active, (MaintenancePlan.equipment_id.in_([e.id for e in eq] or [-1])) |
                                                           (MaintenancePlan.vehicle_id.in_([v.id for v in veh] or [-1]))).order_by(MaintenancePlan.next_due))).scalars().all()
    due = [{"task": p.task, "next_due": p.next_due.isoformat(), "overdue": p.next_due < today} for p in plans if p.next_due <= today + timedelta(days=30)]
    usable = [r for r in rows if r["confidence"] != "insufficient"]
    return finding("maintenance_forecast", "Maintenance forecast", "estimate", {"failure_estimates": rows, "planned_due_30d": due},
                   [source("repair_requests", len(rep)), source("maintenance_plans (active)", len(plans))],
                   "Planned work: the plan's next due date (a fact). Unplanned repairs: next request expected one mean interval after the last, "
                   "window +- one standard deviation; assets with fewer than 3 repairs get no estimate.",
                   ["Failures happen at a roughly steady rate for each asset.", "Repairs requested reflect real faults."],
                   ("medium" if any(r["confidence"] == "medium" for r in usable) else "low", "Per asset, shown in each row.") if usable
                   else ("insufficient", "No asset has 3 or more repair requests; only planned work is listed."),
                   ["Use, age and storage conditions are not modelled.", "Few events make the interval unreliable."])


def resource_estimate(people: int, days: int, activity: str, vehicles_seats: int = 30, instructor_ratio: int = 10) -> dict:
    """Planning figures for an activity (deterministic arithmetic on stated planning assumptions)."""
    water = people * days * PLANNING["water_l_per_person_day"]
    rations = people * days * PLANNING["rations_per_person_day"]
    figs = {"activity": activity, "people": people, "days": days, "water_litres": water, "rations": rations,
            "transport_vehicles": math.ceil(people / max(1, vehicles_seats - 1)), "instructors": math.ceil(people / instructor_ratio) if activity == "training" else None,
            "first_aid_cover": 1 + people // 50}
    return finding("resource_estimate", "Resource requirement estimate", "estimate", figs, [],
                   "People x days x planning figure for water and rations; vehicles = people / (seats - driver), rounded up; "
                   f"instructors 1 per {instructor_ratio} trainees; one first-aid cover per 50 people plus one.",
                   [f"{PLANNING['water_l_per_person_day']} litres of water and {PLANNING['rations_per_person_day']} ration per person per day (teaching figures).",
                    f"Vehicles with {vehicles_seats} seats.", "All people move at once."],
                   ("medium", "Simple arithmetic on fixed planning figures; real needs depend on climate, activity and local rules."),
                   ["Teaching figures, not doctrine: confirm with the responsible officer.", "Fuel, shelter and specialist equipment are not estimated."])


async def training_recommendations(db, a, weak: float = 60.0) -> dict:
    trainees = (await db.execute(a.where(select(Trainee).where(Trainee.active), Trainee.department_id))).scalars().all()
    ids = [t.id for t in trainees] or [-1]
    comp = (await db.execute(select(CompetencyRecord).where(CompetencyRecord.trainee_id.in_(ids)))).scalars().all()
    ses = (await db.execute(select(TrainingSession).where(TrainingSession.trainee_id.in_(ids), TrainingSession.created_at >= now() - timedelta(days=90)))).scalars().all()
    courses = (await db.execute(select(Course).where(Course.active))).scalars().all()
    scen = (await db.execute(select(Scenario).where(Scenario.status == "approved"))).scalars().all()
    enr = {(e.trainee_id, e.course_id) for e in (await db.execute(select(Enrollment).where(Enrollment.trainee_id.in_(ids)))).scalars()}
    rows = []
    for t in trainees:
        by_c = defaultdict(list)
        for c in comp:
            if c.trainee_id == t.id:
                by_c[c.competency].append(c.percent)
        by_m = defaultdict(list)
        for s in ses:
            if s.trainee_id == t.id:
                by_m[s.mode].append(s.accuracy)
        for name, vals in by_c.items():
            m = statistics.fmean(vals[-3:])
            if m < weak:
                match = [c.code for c in courses if (t.id, c.id) not in enr and (name.lower() in (c.title + " " + " ".join(map(str, c.objectives or []))).lower())]
                rows.append({"trainee": t.name, "area": f"competency: {name}", "evidence": f"mean {m:.0f} % over the last {len(vals[-3:])} result(s), below {weak:.0f} %",
                             "suggestion": ("Enrol in " + ", ".join(match)) if match else "Review with the trainee; no course names this competency",
                             "basis": len(vals)})
        for mode, vals in by_m.items():
            m = statistics.fmean(vals)
            if len(vals) >= 3 and m < weak:
                sc = [s.code for s in scen if mode in (s.activities or []) and s.difficulty <= 2]
                rows.append({"trainee": t.name, "area": f"trainer mode: {mode}", "evidence": f"mean accuracy {m:.0f} % over {len(vals)} session(s), below {weak:.0f} %",
                             "suggestion": f"More practice in '{mode}'" + (" and scenario(s) " + ", ".join(sc) if sc else ""), "basis": len(vals)})
    return finding("training_recommendations", "Training recommendations", "suggestion", {"threshold": weak, "rows": rows},
                   [source("competency_records", len(comp)), source("sessions (trainer, 90 days)", len(ses)), source("courses", len(courses)), source("scenarios (approved)", len(scen))],
                   f"Areas where a trainee's recent mean is below {weak:.0f} %: competencies (last three results) and trainer modes (three or more sessions in 90 days). "
                   "Courses are matched when their title or objectives contain the competency name; scenarios when they open the mode at difficulty 1-2.",
                   ["A low recent mean means more practice would help.", "Keyword matching finds relevant courses."],
                   ("low", "Rule-based matching on few results; an instructor knows the trainee and decides."),
                   ["Keyword matching can miss or mis-match courses.", "Nothing is assigned automatically."])


async def scenario_difficulty(db, a, min_runs: int = 5) -> dict:
    scen = (await db.execute(a.where(select(Scenario).where(Scenario.status == "approved"), Scenario.department_id))).scalars().all()
    runs = (await db.execute(select(ScenarioRun).where(ScenarioRun.scenario_id.in_([s.id for s in scen] or [-1]), ScenarioRun.status == "approved"))).scalars().all()
    rows = []
    for s in scen:
        r = [x for x in runs if x.scenario_id == s.id]
        if not r:
            continue
        rate, mean = pct(sum(x.result == "pass" for x in r), len(r)), round(statistics.fmean(x.percent for x in r), 1)
        if len(r) < min_runs:
            sug, conf = "No change: too few runs to judge.", "insufficient"
        elif rate >= 85 and mean >= 80 and s.difficulty < 5:
            sug, conf = f"Consider raising difficulty from {s.difficulty} to {s.difficulty + 1} (for example shorter time or extra events).", "low" if len(r) < 10 else "medium"
        elif rate <= 30 and s.difficulty > 1:
            sug, conf = f"Consider lowering difficulty from {s.difficulty} to {s.difficulty - 1}, or check prerequisites and briefing.", "low" if len(r) < 10 else "medium"
        else:
            sug, conf = "Keep: results are within the expected range.", "low" if len(r) < 10 else "medium"
        rows.append({"scenario": s.code, "title": s.title, "difficulty": s.difficulty, "runs": len(r), "pass_rate": rate, "mean_percent": mean, "suggestion": sug, "confidence": conf})
    return finding("scenario_difficulty", "Scenario difficulty adjustment", "suggestion", {"min_runs": min_runs, "rows": rows},
                   [source("scenarios (approved)", len(scen)), source("scenario_runs (approved)", len(runs))],
                   f"Pass rate and mean score of approved runs per scenario. With at least {min_runs} runs: pass rate 85 % or more and mean 80 % or more "
                   "suggests harder; 30 % or less suggests easier or a prerequisite check.",
                   ["Trainees taking a scenario are of similar experience."], ("low", "Thresholds are fixed rules; a scenario author reviews any change."),
                   ["A cohort of strong or new trainees shifts the result.", "Changing difficulty goes through the normal scenario review."])


async def anomalies(db, access_map: dict, z_limit: float = 3.5) -> dict:
    """Unusual values by median and MAD (robust z-score)."""
    end, found, sources_ = now(), [], []
    a = access_map.get("logistics.read")
    if a:
        start = end - timedelta(weeks=13)
        mv = await _issues(db, a, start)
        sources_.append(source("stock_movements (posted)", len(mv), start, end))
        names = dict((await db.execute(select(StockItem.id, StockItem.sku))).all())
        for item in {x.item_id for x in mv}:
            s = weekly([(x.created_at, x.quantity) for x in mv if x.item_id == item and x.kind == "issue"], 13, end)
            z = robust_z(s[:-1], s[-1])
            if z is not None and abs(z) >= z_limit:
                found.append({"area": "stock issues", "subject": names.get(item), "value": round(s[-1], 2), "usual": round(statistics.median(s[:-1]), 2), "z": round(z, 1),
                              "explanation": f"This week's issues ({s[-1]:g}) are {abs(z):.1f} spreads {'above' if z > 0 else 'below'} the usual week ({statistics.median(s[:-1]):g})."})
        adj = [x for x in mv if x.kind == "adjustment"]
        mags = [abs(x.quantity) for x in adj]
        for i, x in enumerate(adj):
            z = robust_z(mags[:i] + mags[i + 1:], abs(x.quantity))
            if z is not None and z >= z_limit:
                found.append({"area": "stock adjustment", "subject": names.get(x.item_id), "value": x.quantity, "usual": round(statistics.median(mags), 2), "z": round(z, 1),
                              "explanation": f"An adjustment of {x.quantity:g} on {_utc(x.created_at).date()} is much larger than usual adjustments (median {statistics.median(mags):g})."})
        veh = (await db.execute(a.where(select(Vehicle), Vehicle.department_id))).scalars().all()
        fuel = (await db.execute(select(FuelRecord).where(FuelRecord.vehicle_id.in_([v.id for v in veh] or [-1])).order_by(FuelRecord.vehicle_id, FuelRecord.day))).scalars().all()
        sources_.append(source("fuel_records", len(fuel)))
        for v in veh:
            f = [x for x in fuel if x.vehicle_id == v.id]
            rates = [(b.amount / (b.odometer_km - a_.odometer_km) * 100, b.day) for a_, b in zip(f, f[1:]) if b.odometer_km > a_.odometer_km]
            if len(rates) >= 6:
                z = robust_z([r for r, _ in rates[:-1]], rates[-1][0])
                if z is not None and abs(z) >= z_limit:
                    found.append({"area": "fuel use", "subject": v.reg_no, "value": round(rates[-1][0], 1), "usual": round(statistics.median(r for r, _ in rates[:-1]), 1), "z": round(z, 1),
                                  "explanation": f"Fuel per 100 km on {rates[-1][1]} differs strongly from this vehicle's usual figure."})
    t = access_map.get("results.read_all")
    if t:
        tr = (await db.execute(t.where(select(Trainee), Trainee.department_id))).scalars().all()
        ses = (await db.execute(select(TrainingSession).where(TrainingSession.trainee_id.in_([x.id for x in tr] or [-1])).order_by(TrainingSession.created_at))).scalars().all()
        sources_.append(source("sessions (trainer)", len(ses)))
        for x in tr:
            for mode in {s.mode for s in ses if s.trainee_id == x.id}:
                acc = [s.accuracy for s in ses if s.trainee_id == x.id and s.mode == mode]
                z = robust_z(acc[:-1], acc[-1]) if len(acc) >= 6 else None
                if z is not None and z <= -z_limit:
                    found.append({"area": "trainer accuracy", "subject": f"{x.name} ({mode})", "value": acc[-1], "usual": statistics.median(acc[:-1]), "z": round(z, 1),
                                  "explanation": f"The latest {mode} accuracy ({acc[-1]:g} %) is far below this trainee's usual ({statistics.median(acc[:-1]):g} %): check equipment, conditions or wellbeing."})
    return finding("anomalies", "Unusual values", "estimate", {"z_limit": z_limit, "rows": found},
                   sources_, f"Robust z-score: (value - median) / (1.4826 x median absolute deviation, or 1.2533 x mean absolute deviation when that is 0) "
                   f"against the subject's own history; flagged at {z_limit} or more. Histories under 5 values or with no spread are not judged.",
                   ["The history is mostly normal."], ("low", "Flags are prompts to look, not findings of fault.") if sources_ else ("insufficient", "No source visible to this account."),
                   ["Unusual is not wrong: a planned exercise or a stock count explains many flags.", "A person checks every flag before any action."])
