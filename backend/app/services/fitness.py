"""Generic fitness scoring (expansion Phase 6). Deterministic and explained; nothing is assumed for a missing event.

Each event scores 0..100 by straight-line interpolation between a "zero" and a "full" mark (training reference
values for a fictional institution, not an official standard). The total is the mean of the events actually
done; at least two events are needed. Categories: excellent >= 85, good >= 70, satisfactory >= 50, else
needs improvement.
"""

EVENTS = {
    "run_3km_s": {"label": "3 km run", "zero": 1260, "full": 720, "unit": "s"},      # 21:00 -> 0, 12:00 -> 100
    "pushups": {"label": "Push-ups (2 min)", "zero": 10, "full": 60, "unit": ""},
    "situps": {"label": "Sit-ups (2 min)", "zero": 15, "full": 70, "unit": ""},
    "shuttle_level": {"label": "Shuttle run level", "zero": 3, "full": 12, "unit": ""},
}
CATEGORIES = [(85, "excellent"), (70, "good"), (50, "satisfactory"), (0, "needs improvement")]


class NotScored(ValueError):
    pass


def score(values: dict) -> dict:
    parts = []
    for key, e in EVENTS.items():
        v = values.get(key)
        if v is None:
            continue
        if v < 0:
            raise ValueError(f"{e['label']}: a result cannot be negative.")
        p = (v - e["zero"]) / (e["full"] - e["zero"]) * 100
        p = round(max(0.0, min(100.0, p)), 1)
        parts.append({"event": key, "label": e["label"], "value": v, "percent": p,
                      "explanation": f"{v}{e['unit']} between {e['zero']}{e['unit']} (0%) and {e['full']}{e['unit']} (100%)"})
    if len(parts) < 2:
        raise NotScored("At least two events are needed for a fitness score.")
    total = round(sum(p["percent"] for p in parts) / len(parts), 1)
    category = next(c for t, c in CATEGORIES if total >= t)
    return {"score": total, "category": category, "breakdown": parts}


def trend(scores: list[float]) -> str:
    """Direction of the last results (oldest first): improving, declining or steady (within 3 points)."""
    if len(scores) < 2:
        return "not enough results"
    d = scores[-1] - scores[0]
    return "improving" if d > 3 else "declining" if d < -3 else "steady"
