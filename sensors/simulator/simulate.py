"""Posts fake training sessions to the API so you can test the dashboard.
Run (server must be running):  python sensors/simulator/simulate.py
"""
import json
import random
import urllib.request

API = "http://localhost:8000/api/sessions"
for _ in range(20):
    shots = random.randint(20, 60)
    hits = random.randint(int(shots * .3), int(shots * .9))
    body = {"soldier": random.choice(["Alice", "Eric", "Grace", "David", "Marie"]),
            "weapon": random.choice(["AK-47", "SMG", "MMG", "FAZ"]), "mode": "test",
            "position": random.choice(["Standing", "Kneeling", "Sitting", "Prone"]),
            "score": hits * random.randint(3, 8), "shots": shots, "hits": hits, "duration_s": 30}
    req = urllib.request.Request(API, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req)
print("20 demo sessions sent")
