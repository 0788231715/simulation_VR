import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "backend"))
from app.assessment.grader import accuracy, rate


def test_accuracy():
    assert accuracy(20, 15) == 75.0
    assert accuracy(0, 0) == 0.0


def test_rate_test_mode():
    assert rate("test", 85, 100, {}) == "Marksman"


def test_rate_fibua():
    assert rate("fibua", 60, 500, {"outcome": "cleared", "civilians_hit": 1}) == "Needs improvement"
    assert rate("fibua", 60, 500, {"outcome": "casualty"}) == "Not qualified"


def test_rate_operations():
    # 3D operations: score = percentage of objectives met; safety breaches and abandoning cap the rating
    assert rate("op-flood", 0, 100, {"outcome": "completed"}) == "Excellent"
    assert rate("op-bridge", 0, 75, {"outcome": "time_up"}) == "Competent"
    assert rate("op-search", 0, 40, {"outcome": "time_up"}) == "Needs practice"
    assert rate("op-fire", 0, 100, {"outcome": "completed", "safety_breaches": 1}) == "Needs improvement"
    assert rate("op-comms", 0, 100, {"outcome": "abandoned"}) == "Not completed"


if __name__ == "__main__":  # still runnable as a plain script: python tests/test_grader.py
    test_accuracy()
    test_rate_test_mode()
    test_rate_fibua()
    test_rate_operations()
    print("grader tests passed")
