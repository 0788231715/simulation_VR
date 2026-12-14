# TacSim completion matrix

Measured against [MASTER_SPECIFICATION.md](MASTER_SPECIFICATION.md) (Part A §22). Nothing is listed as further along
than its evidence shows.

| State | Meaning |
|---|---|
| Not started | No code for it |
| In progress | Some code exists, but the definition of done (§22) is not met |
| Implemented | Built (interface, API, storage, permissions, validation as applicable), not yet covered by automated tests |
| Tested | Implemented and covered by automated tests that pass |
| Verified | Tested, and reviewed and accepted by the project owner |

Last updated: 2026-12-14.

## Phases (Part A §21)

| Phase | State | Evidence |
|---|---|---|
| 0 Performance baseline | **Verified** (1280×720); 1920×1080 indicative only | [perf/README.md](perf/README.md), `perf/baseline-2026-12-14-low.json`; accepted by the owner 2026-12-14 |
| 1 Foundation | **Verified** | See "Phase 1 deliverables" below; accepted by the owner 2026-12-14 |
| 2 Operations and training | Not started | (The catalogue it builds on is in Phase 1) |
| 3 Environment engine | Not started | |
| 4 Environment expansion | In progress (before the expansion) | One environment exists: the rural hillside village (earlier roadmap Phase 3). Mountain, savannah, jungle, urban, desert and the rest: not started |
| 5 Environmental simulation | In progress (before the expansion) | Time of day with sun path, weather looks (clear, overcast, mist, rain). Weather does not change simulation state yet; no flooding, mud, river levels, temperature, night lighting system |
| 6 Personnel and soldier life | Not started | (Trainee records exist; no personnel module, routines, welfare or camp) |
| 7 Characters and interaction | In progress (before the expansion) | Rigged people with animation layering (earlier roadmap Phase 4); no roles, schedules or navigation |
| 8 Equipment and logistics | In progress (before the expansion) | Equipment records with inspections and maintenance (tested); no stock, warehouses, requisitions, approvals, vehicles |
| 9 Engineering, medical, disaster response | Not started | |
| 10 Peace support and humanitarian | Not started | |
| 11 Communications and coordination | Not started | (The event log from Phase 1 is the base for it) |
| 12 AI and analytics | Not started | |
| 13 Dashboard and integration | In progress | One dashboard with permission-based tabs; no themes, maps, charts or configurable widgets |
| 14 Optimisation and QA | In progress | Browser, persistence, phone and performance tests exist; the Phase 0 optimisation list is open |

## Phase 1 deliverables

| Deliverable | UI | API | Stored | Permissions | Validation / errors | Audited | Tests | State |
|---|---|---|---|---|---|---|---|---|
| Departments (configurable tree, no cycles) | Departments & roles tab | `/api/departments` | `departments` | `departments.read/manage` | Yes: duplicates 409, unknown parent 404, cycles 400 | Yes | pytest, foundation.mjs | Verified |
| Roles and permission model (built-in + custom, department scope) | Departments & roles tab, role per account | `/api/roles`, `/api/permissions` | `roles`, `role_permissions` | `roles.read/manage`; no escalation | Yes: unknown permission, wrong scope, built-in edits refused | Yes | pytest permission matrix for all 7 roles, foundation.mjs | Verified |
| Department-limited access to trainees, equipment, results | Department pickers | Existing endpoints | `department_id` on users, trainees, equipment | Scoped grants | Out-of-scope 403 | Yes | pytest `test_department_scope_limits_records`, foundation.mjs (clerk) | Verified |
| Existing rights kept (instructor, trainee) | Unchanged tabs plus catalogue | All Phase 6 endpoints | Migration seeds the roles | Instructor = exactly the earlier rights | | | All 30 earlier pytest tests unchanged except the migration head number; dashboard.mjs 26/26 | Verified |
| Audit log (append-only) | Audit log tab | `/api/audit` | `audit_log` + triggers | `audit.read` | | Every write: accounts, trainees, exercises, assignments, equipment, inspections, maintenance, results, departments, roles, catalogue, logins, failed logins, logouts, password changes, CLI accounts | pytest (each action, no secrets, triggers refuse UPDATE/DELETE, nothing logged for refused changes), foundation.mjs | Verified |
| Event architecture | None (API only; live views come later) | `/api/events` | `events` (append-only) | `events.read` | | Each audited change publishes its event | pytest: subscribers get committed events only, a failing subscriber does not break the request, polling by `since_id` | Verified |
| Operations and training catalogue | Catalogue tab (filter, search, edit) | `/api/catalogue` | `catalogue_entries` (77 seeded: 1 available, 12 partly built, 64 not built) | `catalogue.read/manage` | Evidence required for available/partial | Yes | pytest, foundation.mjs | Verified |
| Simulation-state foundation | None (not used by the trainer yet) | | Save/load as JSON | | Rejects incompatible saves | | `npm run test:sim` (6 tests: seeded determinism, frame-rate independence, save and resume, events) | Verified |
| Migration 0003 | | | Backup before migrating | | | | pytest from a 0002 database with rows; a copy of the benchmark database migrated by the server CLI | Verified |
| Python 3.11 compatibility | | | | | | | All 50 pytest tests on Python 3.11.0 (separate test venv; SQLAlchemy installed without its C extensions because Windows Application Control blocks the unsigned downloaded DLL) and on 3.13.9 | Verified |

Not part of Phase 1 and not claimed: dark/light themes, department-level permissions for exercises and accounts,
data-retention policy, backup and restore tooling beyond the pre-migration copy.

## Test results (2026-12-14)

| Suite | Result |
|---|---|
| pytest, Python 3.13.9 | 50 passed (30 earlier, 20 new) |
| pytest, Python 3.11.0 | 50 passed |
| `npm run test:sim` | 6 passed |
| `frontend/tests/foundation.mjs` (new) | 30/30 |
| `frontend/tests/dashboard.mjs` | 26/26 |
| `npm run smoke` | 49/49 |
| `frontend/tests/input.mjs` | 21/21 |
| `frontend/tests/persist.mjs` | 6/6 |
| `frontend/tests/mobile.mjs` | 13/13 |
| Trainer build | Identical to the build before Phase 1 (30 of 30 files byte for byte), so the Phase 0 performance figures still apply |

Screenshots: [screenshots/phase1](screenshots/phase1).
