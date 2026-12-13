import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "backend"))
from app.assessment.grader import accuracy, rate

assert accuracy(20, 15) == 75.0 and accuracy(0, 0) == 0.0
assert rate("test", 85, 100, {}) == "Marksman"
assert rate("fibua", 60, 500, {"outcome": "cleared", "civilians_hit": 1}) == "Needs improvement"
assert rate("fibua", 60, 500, {"outcome": "casualty"}) == "Not qualified"
print("grader tests passed")
