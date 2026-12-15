"""Assessment engine: turns evidence into a score with an explanation for every criterion.

Pure and deterministic: the same criteria and evidence always give the same result. It never invents a value:
a criterion without evidence raises NotAssessed, and the API refuses to record the assessment.

A criterion is a dict:
    key         short identifier, unique in the assessment
    label       what is assessed
    weight      relative weight (> 0)
    source      manual      the assessor gives a value from 0 to `max`
                trainer     a measured value from a trainer result: `metric` (accuracy, score, hits, duration_s)
                            compared with `target`; `lower_is_better` for times
                attendance  the trainee's attendance rate in the course's held sessions
                scenario    the fraction (0..1) of a scenario objective achieved in a run
    critical    if true, the criterion must reach `min_percent` or the result is a fail whatever the total
    competency  optional competency name recorded for the trainee when the assessment is approved
"""
from __future__ import annotations

SOURCES = ("manual", "trainer", "attendance", "scenario")
METRICS = {"accuracy": "accuracy (%)", "score": "score", "hits": "hits", "duration_s": "time (s)"}


class NotAssessed(ValueError):
    """Evidence is missing for a criterion: there is nothing to score."""


def validate_criteria(criteria) -> list[dict]:
    """Checks and normalises a criteria list; raises ValueError with a readable message."""
    if not isinstance(criteria, list) or not criteria:
        raise ValueError("An assessment needs at least one criterion.")
    if len(criteria) > 40:
        raise ValueError("At most 40 criteria.")
    out, keys = [], set()
    for i, c in enumerate(criteria, 1):
        if not isinstance(c, dict):
            raise ValueError(f"Criterion {i} must be an object.")
        key = str(c.get("key", "")).strip()
        if not key or len(key) > 30 or not key.replace("_", "").replace("-", "").isalnum():
            raise ValueError(f"Criterion {i}: key must be 1-30 letters, digits, - or _.")
        if key in keys:
            raise ValueError(f"Criterion key {key} is used twice.")
        keys.add(key)
        label = str(c.get("label", "")).strip()[:120]
        if not label:
            raise ValueError(f"Criterion {key}: a label is required.")
        source = c.get("source", "manual")
        if source not in SOURCES:
            raise ValueError(f"Criterion {key}: source must be one of {', '.join(SOURCES)}.")
        try:
            weight = float(c.get("weight", 1))
        except (TypeError, ValueError):
            raise ValueError(f"Criterion {key}: weight must be a number.")
        if not 0 < weight <= 100:
            raise ValueError(f"Criterion {key}: weight must be above 0 and at most 100.")
        n = {"key": key, "label": label, "weight": weight, "source": source,
             "critical": bool(c.get("critical", False)), "competency": str(c.get("competency", "")).strip()[:60]}
        if n["critical"]:
            n["min_percent"] = float(c.get("min_percent", 50))
            if not 0 <= n["min_percent"] <= 100:
                raise ValueError(f"Criterion {key}: min_percent must be 0-100.")
        if source == "manual":
            n["max"] = float(c.get("max", 10))
            if n["max"] <= 0:
                raise ValueError(f"Criterion {key}: max must be above 0.")
        if source == "trainer":
            if c.get("metric") not in METRICS:
                raise ValueError(f"Criterion {key}: metric must be one of {', '.join(METRICS)}.")
            n["metric"] = c["metric"]
            n["target"] = float(c.get("target", 0))
            if n["target"] <= 0:
                raise ValueError(f"Criterion {key}: target must be above 0.")
            n["lower_is_better"] = bool(c.get("lower_is_better", n["metric"] == "duration_s"))
        if source == "scenario":
            n["objective"] = str(c.get("objective", key))[:30]
        out.append(n)
    return out


def _pct(x: float) -> float:
    return round(max(0.0, min(100.0, x)), 1)


def score(criteria: list[dict], pass_mark: float, *, manual: dict | None = None, trainer: dict | None = None,
          attendance: tuple[int, int] | None = None, outcomes: dict | None = None, safety_breaches: int = 0) -> dict:
    """Score evidence against criteria.

    manual:     {criterion key: value given by the assessor}
    trainer:    a trainer result {id, accuracy, score, hits, duration_s, mode, ...}
    attendance: (sessions attended, sessions counted)
    outcomes:   {objective key: fraction 0..1}
    Returns {percent, result, breakdown: [...], reasons: [...]}.
    """
    manual, outcomes = manual or {}, outcomes or {}
    rows, missing = [], []
    for c in criteria:
        src, raw, pct, ev = c["source"], None, None, ""
        if src == "manual":
            v = manual.get(c["key"])
            if v is None:
                missing.append(c["label"])
                continue
            raw = float(v)
            if not 0 <= raw <= c["max"]:
                raise ValueError(f"{c['label']}: value must be between 0 and {c['max']:g}.")
            pct = raw / c["max"] * 100
            ev = f"assessor gave {raw:g} of {c['max']:g}"
        elif src == "trainer":
            if not trainer or trainer.get(c["metric"]) is None:
                missing.append(c["label"] + " (needs a trainer result)")
                continue
            raw = float(trainer[c["metric"]])
            if c["lower_is_better"]:
                pct = 100.0 if raw <= 0 else c["target"] / raw * 100
                ev = f"trainer result #{trainer.get('id')}: {METRICS[c['metric']]} {raw:g}, target {c['target']:g} or less"
            else:
                pct = raw / c["target"] * 100
                ev = f"trainer result #{trainer.get('id')}: {METRICS[c['metric']]} {raw:g}, target {c['target']:g}"
        elif src == "attendance":
            if not attendance or attendance[1] == 0:
                missing.append(c["label"] + " (no attendance recorded)")
                continue
            raw = attendance[0] / attendance[1]
            pct = raw * 100
            ev = f"attended {attendance[0]} of {attendance[1]} recorded sessions"
        else:  # scenario
            v = outcomes.get(c.get("objective", c["key"]))
            if v is None:
                missing.append(c["label"] + " (objective outcome not recorded)")
                continue
            raw = float(v)
            if not 0 <= raw <= 1:
                raise ValueError(f"{c['label']}: an outcome is a fraction from 0 to 1.")
            pct = raw * 100
            ev = f"objective achieved {raw * 100:g}%"
        pct = _pct(pct)
        met = (pct >= c["min_percent"]) if c["critical"] else None
        rows.append({"key": c["key"], "label": c["label"], "source": src, "weight": c["weight"], "raw": raw, "percent": pct,
                     "critical": c["critical"], "min_percent": c.get("min_percent"), "met": met, "competency": c["competency"],
                     "evidence": ev})
    if missing:
        raise NotAssessed("Not assessed (no evidence): " + "; ".join(missing))
    total_w = sum(r["weight"] for r in rows)
    percent = round(sum(r["percent"] * r["weight"] for r in rows) / total_w, 1)
    for r in rows:
        r["contribution"] = round(r["percent"] * r["weight"] / total_w, 1)
    reasons = []
    failed_critical = [r for r in rows if r["critical"] and not r["met"]]
    for r in failed_critical:
        reasons.append(f"Critical criterion '{r['label']}' reached {r['percent']:g}%, below the required {r['min_percent']:g}%.")
    if safety_breaches:
        reasons.append(f"{safety_breaches} safety breach(es) recorded: a run with a safety breach cannot pass.")
    if percent < pass_mark:
        reasons.append(f"Total {percent:g}% is below the pass mark of {pass_mark:g}%.")
    result = "fail" if reasons else "pass"
    if result == "pass":
        reasons.append(f"Total {percent:g}% meets the pass mark of {pass_mark:g}% and every critical criterion is met.")
    return {"percent": percent, "result": result, "breakdown": rows, "reasons": reasons}


def objectives_to_criteria(objectives: list[dict]) -> list[dict]:
    """A scenario's objectives scored as criteria (objective outcomes, or a trainer metric for measured ones)."""
    out = []
    for o in objectives:
        c = {"key": o["key"], "label": o.get("text", o["key"]), "weight": o.get("weight", 1), "critical": o.get("critical", False),
             "min_percent": o.get("min_percent", 50), "competency": o.get("competency", "")}
        if o.get("metric"):
            c.update(source="trainer", metric=o["metric"], target=o.get("target", 1), lower_is_better=o.get("lower_is_better"))
            if c["lower_is_better"] is None:
                c.pop("lower_is_better")
        else:
            c.update(source="scenario", objective=o["key"])
        out.append(c)
    return validate_criteria(out)
