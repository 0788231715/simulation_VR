"""Deterministic, explained rules for Phase 9 (engineering inspections, system readings, situation assessment).
Reference values are for a fictional institution's training, not engineering or medical standards.
"""

# Inspection checklists per infrastructure kind: (key, label, critical). Each check is rated 0 (failed / unsafe),
# 1 (poor), 2 (fair) or 3 (good).
CHECKLISTS = {
    "road": [("surface", "Surface and potholes", False), ("drainage", "Side drains clear", False), ("shoulders", "Shoulders and edges", False),
             ("signs", "Signs and markings", False), ("washout", "No washout or subsidence", True)],
    "bridge": [("deck", "Deck surface", False), ("rails", "Railings and kerbs", True), ("supports", "Supports and abutments", True),
               ("scour", "No scour or erosion at supports", True), ("load_sign", "Load limit sign", False)],
    "building": [("roof", "Roof and gutters", False), ("walls", "Walls and structure", True), ("openings", "Doors and windows", False),
                 ("electrics", "Electrical installation", True), ("plumbing", "Water and plumbing", False), ("exits", "Fire exits clear", True)],
    "water_system": [("source", "Source or intake", True), ("pump", "Pump", False), ("tank", "Storage tank", False), ("pipes", "Pipes and taps", False),
                     ("quality", "Water quality test", True)],
    "power_system": [("generator", "Generator or supply", True), ("fuel", "Fuel or battery reserve", False), ("wiring", "Wiring and earthing", True),
                     ("switchboard", "Switchboard and breakers", False), ("lighting", "Outdoor lighting", False)],
    "drainage": [("inlets", "Inlets and grates clear", False), ("channels", "Channels", False), ("culverts", "Culverts", True), ("outfalls", "Outfalls", False)],
}
INSPECT_EVERY = {"road": 180, "bridge": 90, "building": 365, "water_system": 30, "power_system": 30, "drainage": 90}   # days
CONDITIONS = [(80, "good"), (60, "fair"), (40, "poor"), (0, "critical")]


def score_inspection(kind: str, ratings: dict) -> dict:
    checks = CHECKLISTS.get(kind)
    if not checks:
        raise ValueError(f"no checklist for {kind}")
    missing = [label for key, label, _ in checks if key not in ratings]
    if missing:
        raise ValueError("Not rated: " + ", ".join(missing))
    extra = set(ratings) - {k for k, _, _ in checks}
    if extra:
        raise ValueError("Unknown checks: " + ", ".join(sorted(extra)))
    parts, failed_critical = [], []
    for key, label, critical in checks:
        r = ratings[key]
        if not isinstance(r, int) or not 0 <= r <= 3:
            raise ValueError(f"{label}: rate 0 to 3")
        parts.append({"key": key, "label": label, "rating": r, "critical": critical, "percent": round(r / 3 * 100, 1)})
        if critical and r == 0:
            failed_critical.append(label)
    score = round(sum(p["percent"] for p in parts) / len(parts), 1)
    condition = next(c for t, c in CONDITIONS if score >= t)
    if failed_critical:
        condition = "critical"
    rec = (f"Close or restrict until repaired: {', '.join(failed_critical)} failed." if failed_critical else
           "Restrict use and repair soon." if condition == "poor" else
           "Schedule maintenance." if condition == "fair" else "No action needed.")
    status = "closed" if failed_critical else "restricted" if condition in ("poor", "critical") else "operational"
    return {"score": score, "condition": condition, "suggested_status": status, "recommendation": rec, "breakdown": parts,
            "explanation": f"Mean of {len(parts)} checks rated 0-3 = {score}%" + (f"; a critical check failed ({', '.join(failed_critical)})" if failed_critical else "")}


# Reading limits: metric -> (unit, warning test, alarm test, text)
READINGS = {
    "tank_level_pct": ("%", lambda v: v < 40, lambda v: v < 15, "Storage tank level"),
    "flow_lpm": ("l/min", lambda v: v < 20, lambda v: v < 5, "Supply flow"),
    "chlorine_mgl": ("mg/l", lambda v: v < .3 or v > 1.5, lambda v: v < .1 or v > 4, "Free chlorine"),
    "voltage": ("V", lambda v: v < 210 or v > 245, lambda v: v < 190 or v > 255, "Supply voltage"),
    "load_pct": ("%", lambda v: v > 80, lambda v: v > 95, "Generator or line load"),
    "fuel_pct": ("%", lambda v: v < 30, lambda v: v < 10, "Generator fuel"),
    "blocked_pct": ("%", lambda v: v > 25, lambda v: v > 60, "Drain blockage"),
}
METRICS_FOR = {"water_system": ["tank_level_pct", "flow_lpm", "chlorine_mgl"], "power_system": ["voltage", "load_pct", "fuel_pct"], "drainage": ["blocked_pct"]}


def reading_state(metric: str, value: float) -> str:
    unit, warn, alarm, _ = READINGS[metric]
    return "alarm" if alarm(value) else "warning" if warn(value) else "ok"


# Situation assessment: points per factor; level 1 (minor) .. 4 (major)
def assess(affected: int, displaced: int, injured: int, damaged: list[dict], access: str) -> dict:
    """damaged: [{"code", "kind", "condition"}] of infrastructure assets reported damaged."""
    factors = []

    def add(points, text):
        factors.append({"points": points, "text": text})
    add(0 if affected < 50 else 1 if affected < 500 else 2 if affected < 5000 else 3, f"{affected} people affected")
    add(0 if displaced == 0 else 1 if displaced < 100 else 2 if displaced < 1000 else 3, f"{displaced} displaced")
    add(0 if injured == 0 else 1 if injured < 10 else 2 if injured < 50 else 3, f"{injured} injured")
    crit = [d for d in damaged if d.get("condition") == "critical" or d.get("kind") in ("bridge", "water_system", "power_system")]
    add(min(3, len(damaged) // 2 + len(crit)), f"{len(damaged)} infrastructure assets damaged ({len(crit)} essential or critical)")
    add({"open": 0, "limited": 1, "cut": 2}[access], f"access {access}")
    total = sum(f["points"] for f in factors)
    level = 1 if total <= 2 else 2 if total <= 5 else 3 if total <= 9 else 4
    return {"level": level, "points": total, "factors": factors,
            "explanation": f"{total} points from {len(factors)} factors: level {level} (1 ≤2, 2 ≤5, 3 ≤9, 4 above)"}
