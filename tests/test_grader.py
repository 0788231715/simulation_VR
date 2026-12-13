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


if __name__ == "__main__":  # still runnable as a plain script: python tests/test_grader.py
    test_accuracy()
    test_rate_test_mode()
    test_rate_fibua()
    print("grader tests passed")
