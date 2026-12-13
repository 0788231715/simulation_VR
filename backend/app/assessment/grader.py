"""Rule-based assessment.

The thresholds below are PLACEHOLDERS. Replace them with your unit's official
qualification standards before using the ratings for real assessment.
"""


def accuracy(shots: int, hits: int) -> float:
    return round(100 * hits / shots, 1) if shots else 0.0


def rate(mode: str, acc: float, score: int, details: dict) -> str:
    if mode == "fibua":
        if details.get("outcome") != "cleared":
            return "Not qualified"
        if details.get("civilians_hit", 0) > 0:
            return "Needs improvement"
        if details.get("hits_taken", 99) <= 2 and acc >= 50:
            return "Excellent"
        return "Qualified"
    if acc >= 80:
        return "Marksman"
    if acc >= 60:
        return "Qualified"
    return "Needs practice"
