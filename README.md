# TacSim

Browser-based 3D training simulator with a FastAPI backend that stores and grades
training sessions, and a dashboard for instructors and administrators.

> Status: prototype. Grading thresholds (`backend/app/assessment/grader.py`) and most
> equipment procedures are placeholders and are marked as such in the code. Do not use
> ratings for real assessment until they are replaced with approved standards.

## Layout

| Path | What it is |
|---|---|
| `frontend/src/` | 3D client source: ES modules (three.js r187, WebXR), built with Vite into `frontend/dist/`, which is served at `/` |
| `frontend/legacy/` | The original single-file client (three.js r128), kept unchanged for comparison |
| `frontend/tests/smoke.mjs` | Browser smoke test that drives the UI like a user |
| `dashboard/` | Dashboard (instructors, administrators and other roles; tabs follow permissions). Served at `/dashboard/` |
| `backend/app/` | FastAPI app: `api/` endpoints, `models/` tables, `schemas/` validation, `assessment/` grading, `database/` engine |
| `controllers/` | Input mapping notes (keyboard, gamepad, VR) |
| `sensors/simulator/` | Script that posts demo sessions to a running server |
| `tests/` | pytest suite (uses a temporary database, never `tacsim.db`) |

## Setup (Windows, PowerShell)

How to use the trainer and the dashboard, by role: [docs/USER_GUIDE.md](docs/USER_GUIDE.md).

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt       # runtime
.venv\Scripts\python -m pip install -r requirements-dev.txt   # + test tools
```

Build the 3D client once (Node.js 20 or newer), and again after any change in `frontend/src/`:

```powershell
cd frontend
npm install
npm run build        # writes frontend/dist/
```

For development with instant reload, run `npm run dev` (http://localhost:5173, API calls are forwarded to port 8000).

## Run

Start the server **from `backend/`**: the database path and `.env` are relative to the current directory.

```powershell
cd backend
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

- Trainer: http://localhost:8000/
- Dashboard: http://localhost:8000/dashboard/ (log in; see below)
- API health: http://localhost:8000/api/health

At start-up the server brings the database schema up to date (Alembic migrations in `backend/migrations/`).
Existing results are kept, and the database file is first copied to `tacsim.db.bak-<UTC time>` whenever a migration is pending.

### Accounts, roles and departments

Create the first administrator (or instructor) on the server machine (the password is asked for twice and not shown):

```powershell
cd backend
.venv\Scripts\python -m app.cli create-user <username> --role admin --name "Display name"
```

Further accounts are made in the dashboard under **Accounts**. Passwords need at least 10 characters.

Each account has one role; a role is a set of permissions. Built-in roles (they cannot be edited):

| Role | Can |
|---|---|
| `admin` | Everything, including departments, roles, accounts, the catalogue and the audit log |
| `instructor` | Training (courses, sessions, assessments, scenarios, certificates), trainees, exercises, results, equipment records, accounts, personnel and welfare; reads logistics, engineering, emergency and humanitarian records; reports and optional AI drafting |
| `trainee` | The trainer, their own results, the catalogue, the learning library, communications and their own incident reports |
| `auditor` | Read-only oversight: audit log, events, results and the records of every module, communications monitoring, reports |
| `logistics_officer` | Equipment, stock, procurement, movements (and approving them), maintenance and vehicles; reports and optional AI drafting |
| `engineer` | Infrastructure, inspections, readings, work orders and maintenance |
| `medical_officer` | Medical readiness, medical incidents, requests, referrals and emergency medical cover |
| `coordinator` | Fictional emergency and humanitarian exercises: incidents, resources, shelters, communities, distributions, evacuations, alerts and announcements; reports and optional AI drafting |

Every role can send messages, report incidents and see its own tasks and notifications (Communications).

An administrator can make custom roles. Some permissions (results, trainees, equipment) can be limited to the
account's own department and the departments below it. Nobody can give an account more rights than their own,
change an account that has more rights than their own, or change their own role. Use fictional names for departments.

### Dashboard

Tabs appear according to the account's permissions.

- **Results:** every saved result, filtered by name, mode or exercise; CSV download.
- **Trainees:** the trainee list (name as typed in the trainer, group). A result is linked to a trainee
  when the name typed in the trainer matches, without regard to capital letters. Per-trainee summary and CSV.
- **Exercises:** plan a session (environment, weather, time of day, activities, date), assign trainees or a
  whole group, then set it to **Open**. When an assigned trainee types their name in the trainer, it applies the
  exercise's environment, weather and time and shows the exercise title and activities. Their results are
  linked to the exercise, and the participation table (refreshed every 5 s) shows who has done what.
  Closing the exercise stops the linking.
- **Equipment:** inventory of inert training models and aids, status, inspections (a checklist the unit
  edits to match its own inspection orders; the starting items are generic record-keeping prompts) and
  maintenance records.
- **Accounts:** create accounts, link a trainee account to its trainee record, set role and department,
  deactivate, reset passwords. Changing an account's role logs it out.
- **Catalogue:** the operations and training categories from the master specification
  ([docs/MASTER_SPECIFICATION.md](docs/MASTER_SPECIFICATION.md)), each with what exists today (available, partly
  built, not built) and the evidence. An administrator can edit descriptions, notes and status; marking an entry
  available or partly built needs evidence in the notes.
- **Departments & roles:** the department tree and the roles with their permissions; administrators add and edit them.
- **Audit log:** every change, with who, when, from where, and the values before and after (passwords are never
  recorded). Filter by kind of action. The log cannot be edited or deleted, also not directly in the database.
- **Training** (Phase 2): courses in the 14 training categories, facilities, the schedule (facilities and instructors
  cannot be double-booked), enrollment, attendance, assessment templates with weighted and critical criteria,
  **Record assessment** (scored with an explanation per criterion; criteria without evidence stop it), the review
  queue (someone other than the assessor approves), certificates, competencies, **Trainee history**, and scenarios:
  write, submit, approve (not by the author), assign (prerequisites checked), **Launch in trainer** (the assigned
  trainees see the scenario briefing when they type their name) and **Record run**. **Overview** shows progress
  computed from stored records.

- **Overview** (the landing tab): widgets for each area the account may read, narrowed by department if wanted:
  my work, institution, personnel, training, equipment and logistics, incidents, humanitarian, analytics, an
  operations map of the fictional sites and recent activity. **Customise** shows, hides and orders widgets (saved
  for the account); **Live refresh** updates every 30 seconds; every chart has **Show as table**; **Download CSV**.
- **Personnel, Logistics, Engineering, Medical, Emergency, Humanitarian, Learning, Communications, Analytics:** the
  module tabs (Phases 6 to 12). Each records list has search, filters and **Download CSV**. Communications holds the
  inbox, announcements, tasks and incident reports; Analytics holds explained analyses, forecasts, the resource
  estimate and reports that someone other than the author approves.
- **Header:** search across every record the account can read, the light/dark theme (saved for the account) and
  the inbox.

A trainee account sees **Overview**, **My results**, the **Catalogue**, **Learning** and **Communications**.

AI-assisted report drafting is optional and off by default. To use it: install `backend/requirements-ai.txt`, set
`TACSIM_AI_ENABLED=true`, and give the server credentials through the Anthropic SDK's own lookup (`ant auth login`
or `ANTHROPIC_API_KEY` in the server's environment, never in the repository). Without it, reports are written from
the calculated figures; with it, every number in the AI text is checked against those figures and a person approves
the report.

Opening `frontend/dist/index.html` directly as a file also works; scores are then kept in the browser only.

Optional demo data (server must be running): `backend\.venv\Scripts\python sensors\simulator\simulate.py`

## Trainer view settings

The second toolbar row controls the simulation view:

- **Environment**: *Rural hillside village* (default) or *Plain training ground* (the original flat field).
  Every environment is fictional and labelled on screen as a simulated environment, not a real site.
- **Weather**: clear, overcast, morning mist or rain.
- **Ambient sound**: wind, birds by day, crickets at night, rain (synthesised in the browser).

Only the selected environment is kept in memory; switching unloads the previous one (switching back rebuilds it).

**Explore** (toolbar, no weapon needed): walk the environment on foot. WASD walks (Shift faster), the mouse or the
arrow keys look around, a gamepad's left stick walks. The ground height is followed; buildings, trees and tanks
block the way; the range danger area, deep water and steep slopes cannot be entered. Near a point you can use
(community notice board, rainwater-tank taps, range firing point, FIBUA entrance) a **Use (E)** prompt appears.
The panel shows the ground surface, the area you are in and the last things that happened.

Equipment: every weapon is an inert training model (orange muzzle band and INERT TRAINING MODEL plate; outside shape
and field-strip groups only). **Equipment viewer** (toolbar) shows a model up close: drag to turn, wheel to zoom,
click a part for its name and drill-step text, slider for an exploded view; Esc closes it and the trainer is paused meanwhile.
Weapons other than the AK-47 show "placeholder procedure" until an approved manual is supplied.
In Disassemble/Assemble the model stands on the bench and you click its real parts in the drill order.

People: the village has villagers walking the roads, chatting at the shops and working in their gardens
(10 on Low, 16 on Medium, 24 on High), always outside the training areas and the range danger area.
In FIBUA the opposing force (armed, red tops), civilians (unarmed, everyday clothes) and the two teammates
(olive green) are animated people. Their hit areas are the same as before, so scores are unchanged.
Opened from disk, the simple figures are used instead.

- **Time**: dawn, morning, midday, afternoon, dusk, night, or a live cycle (1 real second = 1 simulated minute).
  The sun follows the equatorial path for central Rwanda (about 1.95° S) for today's date.
- **Quality**: Auto picks a tier from the graphics chip (integrated GPUs such as Intel HD/UHD get Low).
  Low, Medium and High change resolution, shadow detail, texture filtering, terrain shading and star count.
  The choice is saved on this device. Resolution also drops automatically (down to 65%) when the frame rate falls below about 30 fps.
- **Performance**: shows frames per second, frame time, draw calls and triangles.

Performance baseline (Phase 0, 2026-12-14) on the development laptop (Intel HD Graphics 620, i5-7300U, 8 GB RAM),
Low tier, village, resolution held at 100%, frame rate uncapped; full results and limitations in
[docs/perf/README.md](docs/perf/README.md):

- **1280×720 (official baseline):** median frame time 12.9–16.0 ms (63–78 fps) in the 3D scenes and 4.1 ms in the
  equipment viewer, all within the 20 ms budget. **Over the draw-call budget** (250 including the shadow pass) in the
  armoury (485), FIBUA (415) and both ranges (275). Triangles at most 427k (budget 500k). Start-up 9.8 s
  (**over** the 8 s budget).
- **1920×1080 (indicative only, not a complete baseline):** 24.8–41.4 ms median (24–40 fps) in every 3D scene,
  **over** the 20 ms budget; the equipment viewer 5.4–5.8 ms. In normal use the trainer lowers resolution
  automatically when the frame rate drops, which these measurements turn off.

Opened from disk (file://), browsers block photo textures and model files, so the village uses plain colours and FIBUA uses
the simple figures. Run through the server for the full look.

Characters are rebuilt from the source packs (only needed when changing them):
`node frontend/tools/build-characters.mjs "<Universal Base Characters[Standard] folder>" "<Universal Animation Library[Standard] folder>"`
(see docs/ASSETS.md).

Mouse aiming: on a range or in FIBUA, click the view to capture the mouse (Esc releases it).
The left button fires like Space.

Everything also works without a mouse. On the rack and the bench, Q / E (gamepad LB / RB) move a marker and
Enter (A) chooses; V (gamepad View) opens the equipment viewer. When a mode is chosen, the toolbar, settings and
instructions fold behind **☰ Menu** (top left; the M key toggles it; a **new** mark means a new message), so the
exercise is not covered; untick **Hide menu during exercises** to keep it open. On phones the menu starts folded,
and the viewer supports drag to turn and pinch to zoom. The full mapping is in `controllers/README.md`.

## Test

From the project root:

```powershell
backend\.venv\Scripts\python -m pytest tests
cd frontend; npm run test:sim      # simulation core and environment engine (collision, zones, navigation)
```

Browser smoke test (needs Google Chrome; with the server running on port 8000):

```powershell
cd frontend
$env:BASE="http://localhost:8000/"; npm run smoke     # full run, about 1 minute
# or offline: $env:FILE="C:/path/to/TacSim/frontend/dist/index.html"; npm run smoke
```

The smoke test uses the real GPU. `SOFTWARE=1` forces software WebGL, which is much slower, so the timed checks may fail.

More browser tests (same `BASE` / `FILE` choice as the smoke test):

| Test | Checks |
|---|---|
| `node tests/input.mjs` | Keyboard only and gamepad only (a fake gamepad, no controller needed): rack, full drills, wrong choice counted, equipment viewer, FIBUA end screen |
| `node tests/engine.mjs` | Environment engine in the trainer: zones, obstacles, Explore walking and ground following, collision, danger area, interaction, save/restore, path finding, unloading on switch |
| `node tests/training.mjs` | Training module in the dashboard with two instructors (needs `INST_USER`, `INST2_USER`, `PASS`) |
| `node tests/persist.mjs` | Quality, environment and offline best scores survive a reload; damaged stored values fall back to defaults |
| `node tests/mobile.mjs` | Phone size with touch: folding menu, viewer layout, tap to select, drag to turn, pinch to zoom |
| `node tests/menu.mjs` | Menu folds when a mode is chosen (wide screen and phone), M toggles it, "new" mark for new instructions only, "Hide menu during exercises" setting remembered (`BASE` or `FILE`) |
| `node tests/perf.mjs` | Needs `BASE`. Per scene: frame time (median 50 fps, 90th percentile 30 fps), draw calls (≤ 250) and triangles (≤ 500k); start-up time, download size, and GPU memory that stops growing over a long session. `TIER=low/medium/high` (default low). `BASELINE=1` for a baseline (see below) |

Run `perf.mjs` on the target laptop **plugged in**, with other programs (including other browser windows) closed:
on battery Windows lowers the graphics clock, and a busy machine makes runs disagree by 2× or more. The test prints
and records the power source and power plan, and marks the result *not comparable* on battery or a power-saving plan.

A baseline (`BASELINE=1`) measures 1280×720 and 1920×1080, three fresh page loads each, with the 60 fps vsync limit
off (so the numbers show the real headroom) and the resolution held at 100% (the automatic drop to 65% would otherwise
hide a slower scene). Weather, time of day and the page's random numbers are fixed, so every run sees the same scene.
Results, with the machine state, go to `docs/perf/baseline-<date>-<tier>.json`; a run that does not get three valid
runs at every size is written as `….incomplete.json` instead. The single options
(`SIZES`, `RUNS`, `UNCAPPED`, `PIN_RES`, `OUT`, `SEED`) are listed at the top of `frontend/tests/perf.mjs`.

Dashboard browser test: it adds trainees, an exercise and equipment, so run the server on a throwaway
database and make an instructor account there first:

```powershell
cd backend
$env:TACSIM_DATABASE_URL="sqlite+aiosqlite:///C:/temp/e2e.db"
.venv\Scripts\python -m app.cli create-user e2e_inst --role instructor
.venv\Scripts\python -m uvicorn app.main:app --port 8000      # in the same window
# second window:
cd frontend
$env:BASE="http://localhost:8000/"; $env:INST_USER="e2e_inst"; $env:INST_PASS="<password>"; node tests/dashboard.mjs
```

Catalogue, departments and roles, audit log and permission-based tabs (same throwaway server; also needs an
administrator made with `create-user <name> --role admin`; `SHOTS=<folder>` saves screenshots):

```powershell
$env:ADMIN_USER="e2e_admin"; $env:ADMIN_PASS="<password>"; node tests/foundation.mjs
```

The module tests use one account per role on the same throwaway database (make them with `create-user`, one
shared password in `PASS`). Run them in this order on a fresh database; together they take about 10 minutes:

| Test | Accounts (environment variables) |
|---|---|
| `foundation.mjs` | `ADMIN_USER`, `ADMIN_PASS`, `INST_USER`, `INST_PASS` |
| `dashboard.mjs` | `INST_USER`, `INST_PASS` |
| `training.mjs` | `INST_USER`, `INST2_USER` |
| `personnel.mjs` | `INST_USER`, `INST2_USER`, `MED_USER` |
| `logistics.mjs` | `ADMIN_USER`, `LOG_USER`, `LOG2_USER` |
| `support.mjs` | `ADMIN_USER`, `INST_USER`, `LOG_USER`, `ENG_USER`, `MED_USER`, `COORD_USER` |
| `humanitarian.mjs` | `INST_USER`, `LOG_USER`, `COORD_USER`, `TR_USER` |
| `comms.mjs` | `INST_USER`, `INST2_USER`, `ENG_USER`, `COORD_USER`, `TR_USER` |
| `analytics.mjs` | `LOG_USER`, `INST_USER`, `TR_USER` |
| `overview.mjs` | `ADMIN_USER`, `LOG_USER`, `TR_USER` |

Roles: `ADMIN` admin, `INST`/`INST2` instructor, `LOG`/`LOG2` logistics_officer, `ENG` engineer, `MED`
medical_officer, `COORD` coordinator, `TR` trainee. The 3D checks (`engine`, `environments`, `characters`,
`conditions`, `persist`, `input`, `mobile`, `smoke`) need only `BASE`. The latest full results are in
[docs/COMPLETION_MATRIX.md](docs/COMPLETION_MATRIX.md) ("Final verification"); every suite, what it covers and how
to run it: [docs/TESTING.md](docs/TESTING.md).

## Configuration

Settings use the `TACSIM_` prefix and can be set in `backend/.env` (not committed):

| Variable | Default |
|---|---|
| `TACSIM_DATABASE_URL` | `sqlite+aiosqlite:///./tacsim.db` |
| `TACSIM_CORS_ORIGINS` | `["http://localhost:5173","http://127.0.0.1:5173"]` (the Vite dev server; same-origin calls always work) |
| `TACSIM_SESSION_HOURS` | `12` (how long a login lasts) |
| `TACSIM_COOKIE_SECURE` | `false` (set `true` when the server is behind HTTPS) |
| `TACSIM_BACKUP_BEFORE_MIGRATE` | `true` |
| `TACSIM_AI_ENABLED` | `false` (optional AI report drafting; see Dashboard) |
| `TACSIM_AI_MODEL` | `claude-opus-5-5` |
| `TACSIM_AI_EFFORT` | `medium` |
| `TACSIM_AI_TIMEOUT_S` | `90` |

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/sessions` | Save a session; accuracy and rating are computed on the server |
| GET | `/api/sessions?limit&soldier&mode&trainee_id&exercise_id` | List sessions, newest first (login; a trainee gets only their own) |
| GET | `/api/leaderboard?mode&limit` | Top scores for a mode (public: the trainer's score board) |
| GET | `/api/soldiers/{name}/summary` | Session count, average accuracy, best score (login) |
| GET | `/api/exercises/active?soldier=` | The open exercise assigned to this trainee name, or `null` (public: used by the trainer) |
| POST | `/api/auth/login`, `/api/auth/logout` | Log in (sets an HttpOnly cookie) and out |
| GET | `/api/auth/me` | The logged-in account, with its permissions (`{"permission": "all" or "department"}`) |
| POST | `/api/auth/password` | Change own password (logs out other devices) |
| GET, POST, PATCH | `/api/users` | Accounts (`users.manage`) |
| GET, POST, PATCH | `/api/trainees` | Trainee records (`trainees.read` / `trainees.manage`, may be department-limited) |
| GET, POST, PATCH | `/api/exercises` | Exercises (`exercises.manage`) |
| GET, POST, PATCH | `/api/equipment` | Equipment records (`equipment.read` / `equipment.manage`, may be department-limited) |
| POST, DELETE | `/api/exercises/{id}/assign[/{trainee_id}]` | Assign or remove trainees (`exercises.manage`) |
| GET | `/api/exercises/{id}/participation` | Assigned trainees and their progress (`exercises.manage`) |
| GET, POST | `/api/equipment/{id}/inspections`, `/api/equipment/{id}/maintenance` | Equipment records (`equipment.read` / `equipment.manage`) |
| GET | `/api/trainees/{id}/summary` | Results by mode (`results.read_all`, or the trainee themself) |
| GET | `/api/reports/sessions.csv?trainee_id&exercise_id&mode` | CSV report (without `results.read_all`: only your own) |
| GET, POST, PATCH | `/api/departments` | Departments (`departments.read` / `departments.manage`); no cycles in the tree |
| GET | `/api/permissions` | Every permission, with whether it can be department-limited (`roles.read`) |
| GET, POST, PATCH, DELETE | `/api/roles[/{key}]` | Roles (`roles.read` / `roles.manage`); built-in roles cannot be changed |
| GET | `/api/audit?action&entity&entity_id&actor_id&before_id&limit` | Audit log, newest first (`audit.read`) |
| GET | `/api/events?since_id&type&limit` | Event log, oldest first after `since_id`, for live views (`events.read`) |
| GET, PATCH | `/api/catalogue[/{id}]?kind&status&q` | Operations and training catalogue (`catalogue.read` / `catalogue.manage`) |
| GET, POST, PATCH, DELETE | `/api/r/<name>[/{id}]?q&<column>=&limit&offset` | Declared records (Phase 2 on): facilities, courses, enrollments, course_sessions, assessments, scenarios; read-only lists of attendance, assessment_records, certificates, competency_records, scenario_assignments, scenario_runs. Each has its own read and manage permission |
| GET | `/api/meta/resources` | The record types the account may read, with their fields (the dashboard builds its forms from this) |
| PUT | `/api/course-sessions/{id}/attendance` | Record attendance for enrolled trainees (`training.manage`) |
| POST | `/api/assessment-records`, `/api/assessment-records/{id}/review`, `…/certificate` | Score an assessment (explained per criterion), independent review, certificate |
| POST | `/api/certificates/{id}/revoke` | Revoke with a reason (`certificates.issue`) |
| POST | `/api/scenarios/{id}/submit\|approve\|return\|retire\|assign\|launch\|runs` | Scenario lifecycle, assignment with prerequisites, launch into the trainer, record a run |
| POST | `/api/scenario-runs/{id}/review` | Independent review of a run |
| GET | `/api/trainees/{id}/history`, `/api/training/progress`, `/api/training/instructors`, `/api/me/training` | Training history and competencies, progress from stored records, instructor load, a trainee's own training |
| GET, POST, … | `/api/personnel…`, `/api/personnel-changes/…` | Personnel (Phase 6): roster, week, summary, readiness, change requests approved by another person |
| GET, POST, … | `/api/stock/…`, `/api/requisitions/…`, `/api/purchase-orders/…`, `/api/assets/…`, `/api/repairs/…`, `/api/maintenance/…`, `/api/trips/…`, `/api/logistics/report` | Logistics (Phase 8): movements with approval, procurement, assets, repairs, maintenance plans, vehicle trips |
| GET, POST, … | `/api/engineering/…`, `/api/medical/…`, `/api/emergency/…` | Engineering, medical and emergency coordination (Phase 9) |
| GET, POST, … | `/api/humanitarian/…`, `/api/distributions/…`, `/api/evacuations/…` | Peace support and humanitarian exercises (Phase 10) |
| GET, POST, … | `/api/announcements`, `/api/messages/…`, `/api/notifications`, `/api/tasks`, `/api/incident-reports`, `/api/comms/…` | Communications (Phase 11) |
| GET, POST | `/api/analytics[/{key}]`, `/api/analytics/estimate`, `/api/analysis-reports[/{id}[/review\|/download]]`, `/api/ai/status` | Analyses, forecasts, reports with independent approval, optional AI drafting (Phase 12) |
| GET, PUT | `/api/overview[.csv]`, `/api/map`, `/api/activity`, `/api/search?q=`, `/api/preferences/{dashboard\|theme}` | Dashboard integration (Phase 13) |
| GET | `/api/r/<name>/export.csv?q&<column>=` | CSV export of a records list with its filters (audited; not for protected records) |

The complete, current list with request and response schemas is at http://localhost:8000/docs while the server runs.

Scripts may send the login token as `Authorization: Bearer <token>` instead of the cookie.

Validation on `POST /api/sessions`: `hits` may not exceed `shots`; in `details`, `outcome` must be a
string and `hits_taken`, `civilians_hit`, `enemies_left` must be non-negative integers.
Timestamps are returned in UTC (ISO 8601 with `Z`).

## Security note

- Passwords are stored as scrypt hashes; login tokens are random and stored only as SHA-256 hashes; the login
  cookie is HttpOnly and SameSite=Strict. After 5 wrong passwords for a username, logins for it are refused
  for 5 minutes. Deactivating an account, resetting its password or changing its role ends its sessions.
- Every change made through the API or the command line is written to an append-only audit log (database
  triggers refuse to edit or delete it), with the account, time, IP address and the values before and after.
  Logins and failed logins are recorded too; a failed login names the account only if it exists (a mistyped
  username may be a password). Password hashes and tokens are never recorded. The audit and event logs have no
  retention limit yet, and posting results without a login adds to them.
- CORS allows only the origins in `TACSIM_CORS_ORIGINS`.
- Saving a result (`POST /api/sessions`), the leaderboard and the exercise lookup stay open without login,
  because the trainer has no login. Anyone who can reach the server can therefore post results under any
  name. Run it on a trusted local network, not on the open internet.
- There is no HTTPS in the app itself. On a network, put it behind an HTTPS reverse proxy and set
  `TACSIM_COOKIE_SECURE=true`.
- CSV reports and record exports neutralise spreadsheet formulas in text cells. Exports are audited, limited to
  the records the account can see and refused for protected records (medical, welfare, conduct).
- Every response carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy:
  same-origin`; API responses are `Cache-Control: no-store`; the dashboard has a strict Content-Security-Policy
  (its own scripts and styles only). The trainer has no Content-Security-Policy yet.
- `tests/test_security.py` checks every API route (from the OpenAPI schema) without an account and as a trainee,
  the headers, the session cookie and server-side logout, error responses and input validation.

## Third-party assets

| Asset | Licence |
|---|---|
| three.js r187 (npm `three`, bundled into `frontend/dist`) | MIT |
| `frontend/legacy/assets/three.min.js` (three.js r128) | MIT |
| Vite (build tool, not shipped) | MIT |
| Sky shader (`three/examples/jsm/objects/Sky.js`), Draco and Basis decoders (from three.js examples) | MIT / Apache-2.0 |
| Textures (Poly Haven, CC0), characters and animations (Quaternius, CC0), code-generated assets | See [docs/ASSETS.md](docs/ASSETS.md) |
