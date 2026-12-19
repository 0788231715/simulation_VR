# Testing TacSim

How to run every test, what each one covers, and the results of the final Phase 14 run (2026-12-15). The step-by-step
commands with all environment variables are also in the [README](../README.md) ("Testing").

All the browser tests use a throwaway database: they add accounts, records and exercises. Never point them at a
database with real records.

## 1. Backend (pytest)

From the repository root, with the backend virtual environment:

```powershell
backend\.venv\Scripts\python -m pytest -q tests
```

Each test makes its own temporary SQLite database. 89 tests in 13 files:

| File | Covers |
|---|---|
| `test_foundation.py`, `test_platform.py` | Accounts, sessions, roles, permissions, departments, audit, catalogue, exercises, equipment |
| `test_training.py` | Operations and training records, scenarios, runs, assessment |
| `test_personnel.py` | Personnel records, schedule rules, protected medical and welfare, fitness, approvals, readiness |
| `test_logistics.py` | Assets, stock movements with approval, procurement, maintenance, vehicles, forecasts |
| `test_support.py` | Engineering, medical and emergency records and workflows |
| `test_humanitarian.py` | Humanitarian records, evacuation, distributions, exercises, after-action reports |
| `test_comms.py` | Announcements, alerts, messages, device simulation, notifications, tasks, incident reports |
| `test_analytics.py` | Analyses, estimates, report drafts with second-person approval, optional AI checks |
| `test_integration.py` | Workflow chains across modules, overview, map, search, CSV export, preferences |
| `test_security.py` | Every API route needs an account (except a short public list), trainee access, security headers, session cookie and server-side logout, no internal details in errors, input validation, audit log cannot be changed |
| `test_api.py`, `test_grader.py` | Trainer sessions graded on the server, result validation, leaderboard, soldier summary, health |

Database migrations, checked by hand in Phase 14: `alembic upgrade head`, `downgrade base`, `upgrade head` on an empty
database, ending at revision 0011.

**Python 3.11:** the suite also passes on Python 3.11.0 (the supported minimum). On a Windows machine with Smart App
Control or another application control policy, a freshly installed SQLAlchemy can be blocked from loading its compiled
parts ("An Application Control policy has blocked this file"). Install it without them:
`set DISABLE_SQLALCHEMY_CEXT=1` then `pip install --force-reinstall --no-deps --no-binary sqlalchemy sqlalchemy==<version>`.

## 2. Simulation unit tests (Node)

```powershell
cd frontend
node --test tests/sim.test.mjs tests/engine.test.mjs tests/envsim.test.mjs tests/vehicles.test.mjs
```

No browser or server needed: weather and time-of-day simulation, the environment engine (zones, paths, collision,
save and restore), frame-rate independence, events.

## 3. 3D trainer in a real browser

Needs the built trainer (`npm run build` in `frontend/`), the server running, Google Chrome installed, and
`BASE=http://localhost:8000/`. Each test opens headless Chrome on the real GPU and fails on any page or console error.

| Test | Covers |
|---|---|
| `smoke.mjs` | Every mode: armoury, the drills, ranges, FIBUA, equipment viewer, results, offline scores |
| `engine.mjs` | Environment engine: zones, walking and ground following, collision, interaction, save and restore, unloading on switch |
| `environments.mjs` | Jungle, urban, desert, savannah, mountain, agricultural, wetland and camp: loading, switching, unloading, selection screen, budgets |
| `operations.mjs` | The 26 operations: catalogue coverage, set-up in their environment, task points and objectives (a generic driver plus scripted walkthroughs for the movement-driven ones), after-action review saved to the server, clean ending; the radio model (signal, queue, runner, relay, panel) |
| `vehicles.mjs` | Part D, per environment (`ENVS`, default savannah, village, jungle): the fleet is built and moves, squad orders, the trainee's drone, driving a vehicle, flying a helicopter, the medic going to a casualty, radio log, draw calls and triangles with the fleet shown |
| `characters.mjs` | People: roles, schedules, navigation, movement states, interaction, distance handling |
| `conditions.mjs` | Weather, time of day, lighting, effects on visibility and movement |
| `persist.mjs` | Settings and offline scores survive a reload; damaged stored values fall back to defaults |
| `input.mjs` | Keyboard only and gamepad only |
| `mobile.mjs` | Phone size with touch |
| `perf.mjs` | Performance budgets (section 5) |

## 4. Dashboard in a real browser

Run on a fresh throwaway database, in this order, with one account per role and one shared password (`PASS`). The
account variables for each test are listed in the README.

`foundation`, `dashboard`, `training`, `personnel`, `logistics`, `support`, `humanitarian`, `comms`, `analytics`,
`overview` (all `node tests/<name>.mjs` in `frontend/`).

They cover navigation, forms, validation messages, permission-based tabs, department restrictions, loading, empty and
error states, confirmations, keyboard use, narrow screens and the main workflow of each module. Because they fail on
console errors, they also show that the dashboard's Content Security Policy blocks nothing it needs.

## 5. Performance

```powershell
cd frontend
$env:BASE="http://localhost:8000/"; $env:BASELINE="1"; node tests/perf.mjs
```

Method, budgets and every result so far: [perf/README.md](perf/README.md). Run on mains power with nothing else
running; the test checks the machine's load before and during each run and discards busy runs.

## 6. Final run (Phase 14, 2026-12-15)

| Suite | Result |
|---|---|
| pytest, Python 3.13.9 | 89 passed |
| pytest, Python 3.11.0 | 89 passed |
| Simulation unit tests | 18/18 |
| 3D browser tests | engine 19/19, environments 29/29, characters 26/26, conditions 20/20, persist 6/6, input 21/21, mobile 13/13, smoke 49/49 (183 checks) |
| Dashboard browser tests (fresh database, security headers on) | foundation 30/30, dashboard 26/26, training 12/12, personnel 11/11, logistics 12/12, support 15/15, humanitarian 13/13, comms 16/16, analytics 10/10, overview 26/26 (171 checks) |
| Migrations | upgrade → downgrade → upgrade OK (0011) |
| API route sweep | 455 operations called anonymously and as a trainee: no server errors; anonymous access only to the public list |
| Performance | Draw calls, triangles, start-up (mains) and GPU memory pass in every scene and tier; frame time does not pass everywhere. Details in [perf/README.md](perf/README.md) |

Not covered by automated tests: a real call to an external AI service (the optional AI drafting is tested with a fake
client and with the deterministic fallback); browsers other than Chrome; screen readers (labels and summaries are checked, not
read aloud); more than one machine.
