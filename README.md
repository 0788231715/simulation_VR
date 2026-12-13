# TacSim

Browser-based 3D training simulator with a FastAPI backend that stores and grades
training sessions, and an instructor dashboard.

> Status: prototype. Grading thresholds (`backend/app/assessment/grader.py`) and most
> equipment procedures are placeholders and are marked as such in the code. Do not use
> ratings for real assessment until they are replaced with approved standards.

## Layout

| Path | What it is |
|---|---|
| `frontend/src/` | 3D client source: ES modules (three.js r187, WebXR), built with Vite into `frontend/dist/`, which is served at `/` |
| `frontend/legacy/` | The original single-file client (three.js r128), kept unchanged for comparison |
| `frontend/tests/smoke.mjs` | Browser smoke test that drives the UI like a user |
| `dashboard/` | Instructor dashboard. Served at `/dashboard/` |
| `backend/app/` | FastAPI app: `api/` endpoints, `models/` tables, `schemas/` validation, `assessment/` grading, `database/` engine |
| `controllers/` | Input mapping notes (keyboard, gamepad, VR) |
| `sensors/simulator/` | Script that posts demo sessions to a running server |
| `tests/` | pytest suite (uses a temporary database, never `tacsim.db`) |

## Setup (Windows, PowerShell)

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
- Dashboard: http://localhost:8000/dashboard/
- API health: http://localhost:8000/api/health

Opening `frontend/dist/index.html` directly as a file also works; scores are then kept in the browser only.

Optional demo data (server must be running): `backend\.venv\Scripts\python sensors\simulator\simulate.py`

## Trainer view settings

The second toolbar row controls the simulation view:

- **Time**: dawn, morning, midday, afternoon, dusk, night, or a live cycle (1 real second = 1 simulated minute).
  The sun follows the equatorial path for central Rwanda (about 1.95° S) for today's date.
- **Quality**: Auto picks a tier from the graphics chip (integrated GPUs such as Intel HD/UHD get Low).
  Low, Medium and High change resolution, shadow detail and star count. The choice is saved on this device.
- **Performance**: shows frames per second, frame time, draw calls and triangles.

Measured on the development laptop (Intel HD Graphics 620, 1920×1080): 48–60 fps on Low, 41–46 fps on High.

Mouse aiming: on a range or in FIBUA, click the view to capture the mouse (Esc releases it).
The left button fires like Space. Arrow keys, gamepad and VR controls are unchanged.

## Test

From the project root:

```powershell
backend\.venv\Scripts\python -m pytest tests
```

Browser smoke test (needs Google Chrome; with the server running on port 8000):

```powershell
cd frontend
$env:BASE="http://localhost:8000/"; npm run smoke     # full run, about 1 minute
# or offline: $env:FILE="C:/path/to/TacSim/frontend/dist/index.html"; npm run smoke
```

The smoke test uses the real GPU. `SOFTWARE=1` forces software WebGL, which is much slower, so the timed checks may fail.

## Configuration

Settings use the `TACSIM_` prefix and can be set in `backend/.env` (not committed):

| Variable | Default |
|---|---|
| `TACSIM_DATABASE_URL` | `sqlite+aiosqlite:///./tacsim.db` |

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/sessions` | Save a session; accuracy and rating are computed on the server |
| GET | `/api/sessions?limit&soldier&mode` | List sessions, newest first |
| GET | `/api/leaderboard?mode&limit` | Top scores for a mode |
| GET | `/api/soldiers/{name}/summary` | Session count, average accuracy, best score |

Validation on `POST /api/sessions`: `hits` may not exceed `shots`; in `details`, `outcome` must be a
string and `hits_taken`, `civilians_hit`, `enemies_left` must be non-negative integers.
Timestamps are returned in UTC (ISO 8601 with `Z`).

## Security note

There is no authentication yet and CORS is open. Run on a local machine only.

## Third-party assets

| Asset | Licence |
|---|---|
| three.js r187 (npm `three`, bundled into `frontend/dist`) | MIT |
| `frontend/legacy/assets/three.min.js` (three.js r128) | MIT |
| Vite (build tool, not shipped) | MIT |
| Sky shader (`three/examples/jsm/objects/Sky.js`), Draco and Basis decoders (from three.js examples) | MIT / Apache-2.0 |
| Ground texture | Generated in code at start-up (project-owned) |
