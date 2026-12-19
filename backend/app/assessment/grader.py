"""Rule-based assessment.

The thresholds below are PLACEHOLDERS. Replace them with your unit's official
qualification standards before using the ratings for real assessment.
"""


def accuracy(shots: int, hits: int) -> float:
    return round(100 * hits / shots, 1) if shots else 0.0


def rate(mode: str, acc: float, score: int, details: dict) -> str:
    if mode.startswith("op-"):
        # 3D operations (disaster, humanitarian, engineering, medical, logistics, communications): the score is the
        # percentage of objectives met; safety breaches cap the rating. PLACEHOLDER thresholds, as above.
        if details.get("outcome") == "abandoned":
            return "Not completed"
        if details.get("safety_breaches", 0):
            return "Needs improvement"
        if score >= 90:
            return "Excellent"
        if score >= 60:
            return "Competent"
        return "Needs practice"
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
