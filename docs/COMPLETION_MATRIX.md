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

Last updated: 2026-12-19 (integration gaps 1-8).

## Phases (Part A §21)

| Phase | State | Evidence |
|---|---|---|
| 0 Performance baseline | **Verified** (1280×720); 1920×1080 indicative only | [perf/README.md](perf/README.md), `perf/baseline-2026-12-14-low.json`; accepted by the owner 2026-12-14 |
| 1 Foundation | **Verified** | See "Phase 1 deliverables" below; accepted by the owner 2026-12-14 |
| 2 Operations and training | **Tested** (full Phase 14 run passed) | See "Phase 2 deliverables" below |
| 3 Environment engine | **Tested** (full Phase 14 run passed) | See "Phase 3 deliverables" below (second pass added roads, building components, queries, sound sources, asset fallback) |
| 4 Environment expansion | **Tested** (full Phase 14 run passed) | Jungle, urban and desert built on the engine with selection screen; see "Phase 4 deliverables". Savannah and mountain (Part D) and agricultural, wetland and camp (integration gaps) added since |
| 5 Environmental simulation | **Tested** (full Phase 14 run passed) | See "Phase 5 deliverables" |
| 6 Personnel and soldier life | **Tested** (full Phase 14 run passed) | Personnel module (records, schedule rules, protected medical and welfare, fitness scoring, approvals, readiness); see "Phase 6 deliverables". Daily life in the 3D world: Phase 7 |
| 7 Characters and interaction | **Tested** (full Phase 14 run passed) | Character system with roles, schedules, navigation, movement states, interaction and distance handling in all four environments; see "Phase 7 deliverables" |
| 8 Equipment and logistics | **Tested** (full Phase 14 run passed) | Assets, inventory, stock movements with approval, procurement, maintenance and repairs, vehicles with simulated movement, reports and forecasts; see "Phase 8 deliverables" |
| 9 Engineering, medical, disaster response | **Tested** (full Phase 14 run passed) | Infrastructure with scored inspections, readings, work orders using stock; medical facilities, protected incidents, requests, referrals with transport, cover; fictional emergency exercises with situation assessment, resources, shelters, recovery and reports; see "Phase 9 deliverables" |
| 10 Peace support and humanitarian | **Tested** (full Phase 14 run passed) | Community assistance, needs priority, public information guidance, coordination gaps and overlaps, households, distributions, medical assistance, evacuation with roll call, civilian protection lessons, deterministic humanitarian exercises with after-action reports; see "Phase 10 deliverables" |
| 11 Communications and coordination | **Tested** (full Phase 14 run passed) | Announcements and emergency alerts with acknowledgement, messages with delivery and read status, simulated offline and degraded devices with recovery and event history, rule-based notifications from domain events, tasks with independent verification, incident reports with confidential details; audit protection for sensitive records; see "Phase 11 deliverables" |
| 12 AI and analytics | **Tested** (full Phase 14 run passed) | Twelve explainable analyses (calculations, estimates, suggestions), resource estimate, report drafts with approval by a second person, optional AI drafting (off by default) with number checking, deterministic fallback and audit; see "Phase 12 deliverables" |
| 13 Dashboard and integration | **Tested** (full Phase 14 run passed) | Overview home with role- and department-specific widgets, charts with table views, operations map, activity feed, global search, CSV export, per-account layout and theme, workflow chains checked end to end; see "Phase 13 deliverables" |
| Integration gaps 1-8 (2026-12-19) | **Tested** (except 6 and 7) | See "Integration gaps" below |
| 14 Optimisation and QA | **In progress** | Full QA run complete and passing (backend on Python 3.13 and 3.11, simulation, 3D and dashboard browser tests, security, migrations); draw-call, triangle, start-up and memory budgets now pass everywhere; **frame-time budget not met** in FIBUA (Low uncertain, Medium and High fail), High ranges and every 3D scene at 1920×1080; see "Final verification" |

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

## Phase 2 deliverables (2026-12-14)

Built on a declarative record layer (`backend/app/services/resources.py`): each record type declares its fields,
read and manage permissions and department scope once; endpoints under `/api/r/<name>`, validation, audit entries,
events, search, filters and paging come from that declaration, and the dashboard builds its tables and forms from
`/api/meta/resources`. Later modules reuse it.

| Feature | State | Where |
|---|---|---|
| Training catalogue and categories | Tested | Courses use the 14 training categories (TR-A to TR-N) of the Phase 1 catalogue |
| Courses, objectives | Tested | `/api/r/courses`, Training → Courses |
| Instructor management | Tested | `/api/training/instructors` (accounts whose role may run training, load from the schedule); instructor profiles arrive with personnel (Phase 6) |
| Enrollment | Tested | `/api/r/enrollments`; completed only by issuing a certificate |
| Schedules, facilities, sessions | Tested | `/api/r/course_sessions`, `/api/r/facilities`; facility and instructor double-booking refused |
| Attendance | Tested | `PUT /api/course-sessions/{id}/attendance`; enrolled trainees only; marks the session held |
| Assessment criteria and engine | Tested | `services/assessment.py`: manual, trainer-measured, attendance and scenario criteria, weights, critical criteria, explanation per criterion; missing evidence refuses the assessment |
| Assessment records, instructor feedback, independent review | Tested | Reviewer must not be the assessor |
| Certificates | Tested | Only for approved, passing records; revocation with a reason |
| Competency tracking, training history | Tested | Competencies recorded on approval; `/api/trainees/{id}/history` merges trainer results, attendance, assessments, runs, certificates |
| Scenario catalogue, configuration, objectives, prerequisites, difficulty | Tested | `/api/r/scenarios`; objectives may be measured from a trainer result |
| Scenario approval | Tested | Draft → review → approved by someone other than the author; editing an approved scenario returns it to draft |
| Scenario assignments | Tested | Prerequisites checked (course certificate or approved passing run); an override needs a reason and is audited |
| Scenario launch into the trainer | Tested | Opens an exercise with the scenario's environment, weather, time and activities; the trainer shows the briefing (objectives, safety rules, timed events) |
| Scenario results | Tested | Runs scored by the same engine, independently reviewed |
| Progress dashboard | Tested | `/api/training/progress`, Training → Overview (counts from stored records only) |
| Trainer posting scenario runs by itself | Not started | Runs are recorded by an instructor (with a trainer result as evidence); automatic capture needs scenario logic inside the trainer (Phases 3-5) |
| Printable certificate document | Not started | The certificate record and number exist |

Migration 0004 adds 12 tables and `exercises.scenario_id` (plain column add, no table rebuild) and grants the 7 new
permissions to admin and instructor (auditor: `training.read`).

Checks run (lightweight, not the Phase 14 campaign): pytest 53 passed (3 new in `tests/test_training.py`);
`frontend/tests/training.mjs` 12/12; `dashboard.mjs` 26/26; `foundation.mjs` 30/30 after updating the instructor tab
list (Training is new). One `foundation.mjs` run failed "account created with custom role and department" and passed
when repeated: the check waits a fixed 600 ms; noted for Phase 14.

Screenshots: [screenshots/phase2](screenshots/phase2).

## Phase 3 deliverables (2026-12-14)

`frontend/src/world/engine/`: `engine.js` (definitions, load/unload, per-environment queries, water, interactions,
save/restore), `spatial.js` (collision), `navgrid.js` (navigation), `zones.js`. The village and the plain ground are
engine environments; the trainer gains an **Explore** mode that uses the engine.

| Feature | State | Notes |
|---|---|---|
| Environment creation (definition interface) | Tested | `defineEnvironment({ info, profile, build(ctx) })`; the same interface for every environment |
| Loading and unloading, switching | Tested | One environment in memory at a time; switching disposes the previous one (shared, kept resources excepted). Browser check: village → plain → village leaves geometry and texture counts where they were |
| Terrain management | Tested | `height(x, z)` per environment; Explore follows the ground |
| Vegetation, buildings, roads | Tested | Built by the environment (village: existing generators); trees and buildings registered as obstacles, roads as a surface |
| Water bodies | Implemented | `ctx.water()` with level, limits and `setWaterLevel`; walkability and surface follow the level. The village has no water; first use in Phase 4 (jungle streams) |
| Environmental objects, interaction points | Tested | Notice board, rainwater-tank taps (state: open/closed), range firing point, FIBUA entrance; E or Use button; logged |
| Lighting | Tested | Per-environment lighting profile (sky, haze tint, fog distance, ground light); defaults equal the village's previous values |
| Weather | Tested (unchanged) | Existing presets; each profile lists the weather it allows. Weather affecting simulation state is Phase 5 |
| Ambient audio | Implemented | Per-environment sound profile (birds, crickets, wind, insects, hum, gusts); "rural" equals the previous sound |
| Collision | Tested | Circles and rotated boxes in a spatial hash; slide along walls; unit tests and a browser walk into a building |
| Navigation | Tested | Walkable grid (slope, obstacles, danger and no-go zones, deep water) built on first use (320 ms for the village), A* with smoothing; unit tests and a browser path |
| Environmental zones | Tested | Range, FIBUA, range danger sector (cannot be entered), trading centre, valley |
| Save and restore | Tested | JSON (water levels, interaction states, environment-specific values) |

Behaviour change: switching environments now unloads the previous one instead of hiding it (the smoke test's
expectation was updated accordingly). Switching back rebuilds it (village: about 0.4 s).

Checks run: `npm run test:sim` 10 passed (4 new engine tests); `frontend/tests/engine.mjs` 19/19 (new);
`npm run smoke` 49/49.

Screenshots: [screenshots/phase3](screenshots/phase3).

### Phase 3 second pass (2026-12-14, against the Phase 3 list of the continuation prompt)

| Feature | State | Notes |
|---|---|---|
| Reusable road and pathway generation | Tested | `world/roads.js`; unit test (distances equal a brute-force search, connections, routes, cut); village uses it with unchanged output (smoke 49/49) |
| Modular walls, floors, doors, windows, roofs; interiors | Tested | `wall`, `slab`, `shell`, `addWalls`; used by the jungle hut, urban office/health centre/school/shops, desert compound; walking into buildings checked in the browser only indirectly (spawn and walk), a dedicated walk-through test is a Phase 14 item |
| Spatial queries | Tested | `env.query`, `nearestObstacle`, `roadAt`; `tests/environments.mjs` |
| Location-based sound and audio cleanup | Implemented | `ctx.sound`, `setSoundSources`; nodes stopped and disconnected on switch. Audible result not checked automatically (headless browsers have no audio output) |
| Artificial light registration | Implemented | `ctx.lamp`; switching lights on is Phase 5 |
| Centralised loading, caching, disposal, missing-asset fallback | Implemented | `loadOrPlaceholder`, `release`, `failures`, texture fallback; not covered by an automated test yet (needs a deliberately missing file: Phase 14) |
| Staged loading with progress, build-failure fallback | Tested | `loadEnvironmentAsync`; `tests/environments.mjs` loads every environment through it |

## Phase 4 deliverables (2026-12-14)

| Feature | State | Evidence |
|---|---|---|
| Jungle environment (vegetation layers, stream, footbridge, camp, sounds, lighting) | Tested | `tests/environments.mjs`: loads, metadata, walkable spawn, walking, query, path to the stream gauge, budget 115 draws / 493k triangles (Low) |
| Urban environment (streets, institutional buildings with interiors, streetlights, parking, park, sounds) | Tested | Same checks; within budget |
| Desert environment (dunes, mesas, wadi, waystation, dust, sounds) | Tested | Same checks; within budget |
| Selection screen with previews, metadata, loading progress, unloading on switch | Tested | Dialog built from engine metadata; previews in `frontend/public/previews`; second round of switching leaves geometry and texture counts unchanged |
| Quality-tier compatibility | Tested on Low only | Medium and High not measured in this phase (Phase 14) |
| Mountain, forest, savannah, agricultural, wetland, camp environments | Not started | The interface supports them (one module each) |

Checks run: `npm run test:sim` 11 passed; `tests/environments.mjs` 29/29; `tests/engine.mjs` 19/19; `npm run smoke`
49/49. Screenshots: [screenshots/phase4](screenshots/phase4).

## Phase 5 deliverables (2026-12-14)

| Feature | State | Evidence |
|---|---|---|
| Day and night, sunrise and sunset, time progression, configurable speed | Tested | Unit: temperature curve, clock roll-over; browser: live clock at 10 min/s advanced 30 simulated minutes in 3 s |
| Time persistence | Tested | Save/restore of the conditions (clock included) restores exactly (unit and browser) |
| Rain, fog, wind, cloud, temperature, transitions, variation | Tested | Unit: gradual change half way after 5 of 10 minutes; variable weather deterministic per seed and limited to the environment's list; browser: blended sky and fog during a change |
| Wet surfaces, mud, water accumulation, flooding, river level | Tested | Browser (jungle): an hour of storm floods the stream (−0.30 → +1.52 m in the scene), the bank becomes unwalkable, mud cuts the walking pace from 0.85 to 0.47, the gauge reports the level, the flood recedes after the rain; desert storm sends water down the wadi |
| Visibility and conditions affecting movement and navigation | Tested | Dust haze 401 m, storm 244 m; pace slower in the dark away from lamps; deep water removed from the navigation grid |
| Dynamic sun, night lighting with artificial and building lights | Tested | Urban at night: 4 of 4 pool lights at the nearest of 203 lamps; 55 draws, 190k triangles; lights off by day; village has no pool |
| Environmental state and event history | Tested | Conditions panel and Explore log: rain_started, ground_wet, flooding, flood_receded, night_fell, visibility_low ... |
| Deterministic simulation, save and restore | Tested | Unit: identical state for the same seed; save → advance → restore → advance equals |
| Events stored on the server | Not started | Phase 11 (communications and events) |

Checks run: `npm run test:sim` 18 passed (7 new in `tests/envsim.test.mjs`); `tests/conditions.mjs` 20/20 (new);
`tests/environments.mjs` 29/29; `tests/engine.mjs` 19/19; `npm run smoke` 49/49; pytest 53 passed. One run of the
combined browser checks stalled for hours with no output while the computer appeared to be suspended; the same
test passed on its own straight after. Screenshots: [screenshots/phase5](screenshots/phase5).

## Phase 6 deliverables (2026-12-14)

All people are fictional; every personnel record carries `simulated = true` and the API refuses `false`.

| Feature | State | Evidence |
|---|---|---|
| Personnel profiles (service number, grade, position and responsibilities, department, status, account and trainee links) | Tested | `tests/test_personnel.py`; created through the dashboard's generic form |
| Departments, units, roles and responsibilities | Tested | Phase 1 departments (scoped access) and roles; position field on the profile |
| Training history and certifications | Tested | The profile links to the trainee record; the person summary shows Phase 2 history and certificates (needs `training.read`) |
| Attendance | Tested | Per day or per schedule entry; closes the entry (done or missed); refuses another person's entry; 30-day rate in the summary |
| Availability, scheduling, duty rosters, rest, conflicts | Tested | No overlapping entries, duty at most 12 h, at least 8 h rest between duties (409 with the reason); roster at any time; week view with hours per kind |
| Training connects to the schedule | Tested | `POST /api/course-sessions/{id}/schedule-personnel` adds a session to enrolled people's schedules, reports conflicts instead of double-booking |
| Accommodation | Tested | Beds in barracks or quarters only; capacity, one active bed per person, no shared bed |
| Dining, meals and hydration | Tested | Meal records at a dining facility or field area, water in litres |
| Recreation and welfare | Tested | Welfare records (wellbeing, family, recreation, counselling, leave, complaint) with follow-up; protected by `welfare.*` |
| Health and fitness readiness, fitness assessments, physical training | Tested | Fitness scored by `services/fitness.py` (per-event explanation, at least two events, typed scores refused); trend; exercise records; readiness counts with stated rule |
| Protected medical information | Tested | `medical.*` permissions (medical officer, admin); instructors and auditors get 403 on the records and see only the category in summaries |
| Facilities, water and electricity | Tested | New facility kinds (barracks, quarters, dining, medical room, washroom, storage, office, recreation; training grounds are the existing range and field kinds); service status and readings per facility |
| Role and department permissions, audit | Tested | All records department-scoped through the person; every change audited (checked in the test) |
| Approval workflows | Tested | Department, status, grade and position change only through a request approved by someone other than the requester; the approver needs access to the new department |
| Soldier daily life in the 3D environments (routines, meals, sleeping in the world) | Not started | Phase 7 (characters use the schedule and the pace function) |
| Medium/High tier, phone layout of the new views | Not tested | Phase 14 |

Checks run: pytest 56 passed (3 new in `tests/test_personnel.py`; the migration-seed and model/migration checks
cover 0005); `frontend/tests/personnel.mjs` 11/11 (new; roster, readiness, person view, change request approved by
a second instructor, medical officer view, no page errors). Screenshots: [screenshots/phase6](screenshots/phase6).

## Phase 7 deliverables (2026-12-14)

| Feature | State | Evidence |
|---|---|---|
| Generic character models, categories and roles, reusable configuration | Tested | `characters/population.js` `CATEGORIES` (resident, trainee, instructor, medical staff, engineer, logistics staff, office staff, market trader: clothing, speeds, schedule, places); `MIX` per environment; jungle has all five camp roles, urban five town roles |
| Spawning, removal, state management | Tested | `spawn`, `remove`, `goTo`, `hold`, `describe`; count capped at twice the tier's number; states idle, turning, walking, running, stopping, working, lifting, talking, sitting, interacting, asleep |
| Walking, running, turning, stopping | Tested | Turn on the spot when facing away (> 75°), acceleration and slowing in the last 1.6 m; running 2.3–2.9 m/s for fitness runs and for the first part of long trips |
| Collision, ground detection, uneven terrain, obstacle avoidance | Tested | Engine A* path, engine collision, separation from other people and from the trainee, ground following, slower uphill and in mud/rain (Phase 5 pace); no frame inside an obstacle on a 30 m trip; nobody in the range danger area; stuck characters plan again, then wait |
| Idle, walking, running, sitting, standing, working and interaction animations | Tested | Existing clip set (Idle, Walk, Jog, Sitting idle, Talking, Interact, Fixing kneeling, Pick up) chosen by state, play rate from speed |
| Character-to-object and character-to-environment interaction | Tested | Characters at interaction points use read-only points through the engine (`interact(id, characterId)`) and inspect the others; scheduled inspections recorded (e.g. "used Camp briefing board") |
| Proximity interaction, contextual prompts, interaction state | Tested | Explore: "Talk (E) Name (Role)" within 2 m; talking stops the character, turns it to the trainee and it states its current activity and the next one from its schedule; resumes after 5 s |
| Character schedules, movement between facilities, destination selection, state transitions, population activity | Tested | Daily schedules by role on the simulated clock (trainee: fitness, meal, training, meal, recreation, rest, sleep); places from work/social spots, interaction points, facility/training/settlement zones and routes, nearest free place chosen; asleep at night (hidden), back to work in the morning; strolling and outdoor socialising give way to shelter in heavy rain or dust |
| Instancing, efficient animation updates, controlled counts, cleanup | Tested | Beyond 140 m one instanced mesh for all distant people (1 draw call); animation rate by distance (existing); shadows only for the nearest 4/6/8 people within 25 m; at most 2 path searches per frame; population forgotten on unload, new one per environment, none on plain ground |
| Budget with characters (Low, 1280×720, jungle camp) | Tested | 117 draw calls, 473k triangles (tier population of 10) |
| Personnel records shown as characters in the world | Not started | Characters are generated fictional people; linking them to Phase 6 personnel is integration work (Phase 13) |
| Clothing as separate garments | Not started | Clothes are colour zones painted on the base body (as before this phase) |

Checks run: `tests/characters.mjs` 26/26 (new); `npm run smoke` 49/49; `tests/environments.mjs` 29/29;
`tests/engine.mjs` 19/19. Screenshots: [screenshots/phase7](screenshots/phase7).

## Phase 8 deliverables (2026-12-15)

| Feature | State | Evidence |
|---|---|---|
| Asset registration, identifiers, categories, condition, location, ownership and assignment, availability | Tested | Phase 1 equipment items gain category, condition and storage location (0006, plain ADD COLUMN; old requests still work); issue to and return from a person (history kept); availability: available, issued, waiting for repair, unserviceable, retired |
| Service history | Tested | `/api/equipment/{id}/history`: inspections, maintenance notes, faults, repairs and planned maintenance with costs, assignments |
| Warehouses, storage locations, stock levels, consumables and equipment stock, minimum levels | Tested | Declared resources; levels change only through posted movements and never go below zero |
| Stock alerts, inventory history, forecasting | Tested | Alerts for items at or below minimum or forecast to run out within lead time + 7 days; forecast from net issues of 30 days with explanation; permanent movement history |
| Receipts, issues, transfers, returns, adjustments; independent approval | Tested | `POST /api/stock/movements`; adjustments of value ≥ 200 or ≥ 20 units wait for approval by another person (`logistics.approve`); adjustments need a reason |
| Requisitions, suppliers, purchase requests, approval, status, deliveries, history | Tested | Draft → submitted → approved (not by the requester) or rejected (with reason) → ordered (purchase order with expected date from the supplier's lead time) → part delivered → delivered (receipts posted, requisition closed); over-delivery refused; cancellation needs approval rights |
| Maintenance schedules, inspections, repair requests, status, costs, availability | Tested | Plans for equipment or vehicles with due list (overdue flagged); "Done" moves the next date and records the cost; anyone who can see equipment reports a fault; out-of-service faults take the asset out of use until completed; completion records cost and resolution |
| Vehicles, categories, maintenance, fuel or energy, availability, driver assignment, transport scheduling | Tested | Fuel records cannot lower the odometer; trips refuse double booking of a vehicle or a driver and vehicles in maintenance; distance and arrival suggested from the fictional site map; completing a trip adds its distance |
| Simulated movement | Tested | `/api/vehicles/positions?at=`: position along the trip line by time (50 % half way); dashboard vehicle map |
| Permanent history, role-based authorisation, approval records, audit, reports | Tested | Movements, deliveries, service records and assignments cannot be edited or deleted through the API; every step audited (checked); `/api/logistics/report` (stock value, reorder list, movements, requisitions, vehicles, fuel per 100 km, maintenance due, open repairs, service cost) |
| Vehicles moving in the 3D environments | Not started | The movement is simulated on the dashboard's site map only |
| Category and condition in the Phase 1 Equipment tab | Not started | Shown in Logistics → Assets; the older tab is unchanged (Phase 13) |

Permissions (0006): `logistics.read`, `logistics.manage`, `logistics.approve`, `maintenance.manage` (department-scoped).
Admin all; logistics officer all four plus `personnel.read` (drivers and issues to people; description updated);
engineer `logistics.read` and `maintenance.manage`; instructor and auditor `logistics.read`.

Checks run: pytest 59 passed (3 new in `tests/test_logistics.py`); `frontend/tests/logistics.mjs` 12/12 (new);
`tests/dashboard.mjs` 26/26 and `tests/training.mjs` 12/12 (records.js and equipment schema changed).
Screenshots: [screenshots/phase8](screenshots/phase8).

## Phase 9 deliverables (2026-12-15)

All incidents, places and people are fictional and for education and exercises; there is no real-world response
guidance, and no attack or targeting content. Every incident is created as an exercise.

| Feature | State | Evidence |
|---|---|---|
| Infrastructure registration (roads, bridges, buildings, water, electricity, drainage) | Tested | `infrastructure_assets` with condition, score, status (operational, restricted, closed), site map point, facility link |
| Road, bridge and building inspection; condition reports | Tested | Kind-specific checklists rated 0-3 (`/api/engineering/checklists`); score = mean, condition good ≥ 80, fair ≥ 60, poor ≥ 40, else critical; a failed critical check makes it critical and closes the asset; poor or critical restricts it; inspections never reopen an asset by themselves; breakdown and recommendation stored; `/api/engineering/report` with inspection intervals per kind (overdue flagged) |
| Water, electricity and drainage monitoring | Tested | `infrastructure_readings` per system (tank level, flow, chlorine; voltage, load, fuel; blockage) checked against warning and alarm limits; latest alarms shown in the report |
| Maintenance requests, repair tracking, engineering resource tracking | Tested | Any staff member requests work (`/api/work-orders/request`); engineers manage it; completion records hours, cost, resolution, the status the asset returns to, and issues materials from Phase 8 stock (movements referenced `WO-n`); hours and cost in the report |
| Medical facility management | Tested | `medical_facility_status` (facilities of kind medical only): beds, free beds (≤ total), status, services |
| Medical personnel scheduling | Tested | `/api/medical/cover`: duty entries at medical facilities from the Phase 6 schedule, hours covered and gaps per day |
| Medical supply inventory and equipment | Tested | `/api/medical/summary`: Phase 8 stock of category medical (low flagged) and medical equipment by availability |
| Incident records with privacy | Tested | Any staff member reports (`/api/medical/incidents/report`); records, assessment and treatment are readable only with `medical.read`; the audit entry carries no medical detail; others see counts only |
| Medical requests | Tested | Any staff member requests a consultation, supplies, event cover or transport and sees their own requests; medical staff accept, complete or decline with a response |
| Referral coordination and emergency transport | Tested | Referrals from an incident or a person; "Book transport" books the first free ambulance as a Phase 8 trip (same no-double-booking rules) and sets the referral in transit |
| Disaster scenarios (flood, landslide, earthquake, fire, severe weather, infrastructure damage, community emergency) | Tested | `emergency_incidents` with kind, site, exercise flag (always set), code EI-nnnn |
| Incident registration and situation assessment | Tested | Situation reports (affected, displaced, injured, damaged infrastructure, access, needs); level 1-4 from points per factor, stored with the explanation; the incident takes the latest level |
| Resource availability, emergency medical coordination, transport coordination | Tested | `/api/emergency/resources` (vehicles and equipment available by category, water, rations, medical and fuel stock, shelter places, medical beds, infrastructure out of use); committing a vehicle books a trip, stock is issued, equipment shows as deployed in Logistics → Assets, shelters attach to the incident, teams are described; medical incidents can be linked to an emergency |
| Shelter management | Tested | Capacity and occupancy (not above capacity), full when occupied, water and sanitation flags |
| Recovery tracking | Tested | Recovery tasks with progress (100 % = done), linked infrastructure and work orders |
| Incident reports | Tested | `/api/emergency/incidents/{id}/report`: level history, latest situation, resources, shelters, recovery progress, medical counts by severity, audit timeline, lessons |
| Workflow | Tested | reported → assessing → responding → recovering → closed; closing needs lessons identified, all recovery tasks done and committed vehicles, equipment and teams released; closed incidents cannot be changed |
| Disasters shown in the 3D environments | Not started | The environmental simulation (Phase 5) has weather and flooding visuals, but incidents are not yet linked to them (Phase 13) |

Permissions (0007): `engineering.read`, `engineering.manage`, `emergency.read`, `emergency.manage`
(department-scoped). New built-in role **Emergency coordinator** (`coordinator`). Admin all; engineer engineering
read/manage and emergency read; medical officer emergency read and logistics read; logistics officer engineering and
emergency read; instructor engineering read and emergency read/manage (exercises); auditor read. Engineer and
medical officer descriptions updated (no longer "in a later phase").

Checks run: pytest 64 passed (4 new in `tests/test_support.py`); `frontend/tests/support.mjs` 15/15 (new);
`logistics.mjs` 12/12, `personnel.mjs` 11/11, `training.mjs` 12/12, `dashboard.mjs` 26/26 (records.js and the
Logistics availability changed). The browser check found two dashboard bugs, both fixed: the damaged-infrastructure
list in the situation report form started with its first asset selected, and the incident picker kept a stale status.
Screenshots: [screenshots/phase9](screenshots/phase9).

## Phase 10 deliverables (2026-12-15)

Educational, fictional content only: communities, households, people, partner organisations and places are invented.
Nothing addresses real operations. Rules are fixed and explained; nothing is presented as AI.

| Feature | State | Evidence |
|---|---|---|
| Community engagement, public information, community assistance records | Tested | `engagements` (meeting, public information, feedback, complaint; channel, follow-up, status); public information is checked on save and the guidance is stored; `assistance_records` per community or household |
| Civilian needs assessment | Tested | Seven sectors rated 0-4; priority 4 if a sector is extreme or 3+ are severe, 3 if any is severe, 2 if any is moderate, else 1; explanation stored |
| Service coordination | Tested | `service_activities` (who does what where); overview lists gaps (severe or extreme sector without a planned or active service) and overlaps (several providers in one sector and community) |
| Displaced-person support records, shelter management | Tested | `households` (fictional; registration needs consent; specific needs; codes HH-nnnn); placing a household in a Phase 9 shelter uses its places and refuses over-capacity; protected by `humanitarian.read` |
| Food and water distribution, responsible distribution | Tested | Distributions for one community or shelter: planned → open → closed; entitlement = per person x household size (optional household cap); each household once; refused when the location's stock would not cover it; the desk lists households with specific needs first; closing posts one Phase 8 issue and reports coverage (households, with specific needs, quantity) |
| Medical assistance coordination | Tested | `/api/assistance/medical` records the assistance and creates a Phase 9 medical request that medical staff see |
| Essential supply tracking | Tested | `/api/humanitarian/supplies`: essential stock (water, rations, hygiene, medical, shelter; two stock categories added), days of cover against registered people (15 l water and 1 ration per person per day, teaching figures), distributed in 30 days |
| Evacuation requests, destination and shelter management | Tested | `evacuations` (EV-nnnn) to a Phase 9 shelter; approval by someone other than the requester; arrivals use shelter places (refused when full) |
| Transport availability, assistance for vulnerable members | Tested | `/transport` books Phase 8 trips through the Phase 9 booking rules: people with medical needs in ambulances first (else first in other vehicles), then other specific needs, then everyone else, by seats minus the driver |
| Passenger accountability, completion tracking | Tested | Roll call per person (registered, boarded, arrived, missing, stayed; missing and stayed need a note; boarding needs a trip); completion refused while anyone is registered, boarded or missing; manifest with counts |
| Civilian protection education (principles, humanitarian principles, community safety, responsible distribution, conflict-sensitive communication, ethical decision-making) | Tested | Six lessons with key points, knowledge checks (answers and explanations only after the check) and dilemmas rated 0-2; attempts stored; instructors see results; open to every account (Learning module) |
| Conflict-sensitive communication guidance | Tested | `/api/communication/check`: rules for othering, blame, promises, rumours, alarm, labels and conditional help; practical details (time and place, required words, length); score with explanation; states that a person still reviews public messages |
| Scenario simulation (flood-affected community, displaced-person shelter, food and water shortage, community medical needs, infrastructure disruption, humanitarian logistics coordination) | Tested | Deterministic simulator (`services/humanitarian.py`): seeded sites, 6 half-day steps, stock, trucks (capacity; limited access x1.5, cut x3), medical teams, injects that change access or add arrivals, partner deliveries, required public messages and dilemmas; impossible plans are refused with the reason |
| Assessment (objectives, resource allocation, coordination, response time, ethics, after-action reports) | Tested | Six objectives (needs met, critical; vulnerable first; response time; coordination; communication; ethics, critical) scored by the Phase 2 assessment engine; after-action report with how each is measured, what went well and what to improve; a template can become a draft Phase 2 scenario, and an exercise linked to an approved scenario by a trainee account records a scenario run for independent review |
| Humanitarian scenarios in the 3D environments | Not started | Exercises run on the dashboard; the 3D village and town are not yet linked to them (Phase 13) |

Permissions (0008): `humanitarian.read`, `humanitarian.manage` (department-scoped). Admin, emergency coordinator and
instructor both; auditor, logistics officer and medical officer read. Lessons, the message check and exercises are
open to every account and show only the account's own work. Coordinator description updated.

Checks run: pytest 68 passed (4 new in `tests/test_humanitarian.py`); `frontend/tests/humanitarian.mjs` 13/13 (new);
`support.mjs` 15/15, `logistics.mjs` 12/12, `personnel.mjs` 11/11, `training.mjs` 12/12, `dashboard.mjs` 26/26
(the trainee tab check now expects the new Learning module). The browser run showed that a plan leaving one community
without water or food for three days still passed; "needs met" is now a critical objective (minimum 50 %).
Screenshots: [screenshots/phase10](screenshots/phase10).

## Phase 11 deliverables (2026-12-15)

Simulated communications for training inside the platform: no real radio, telephone, e-mail or messaging network is
used or reached. All accounts, messages and incidents in tests are fictional.

| Feature | State | Evidence |
|---|---|---|
| Announcements (to everyone, a department and its sub-departments, or a role; priority, expiry, withdrawal) | Tested | `announcements`; read is recorded when the list is opened; department scope is checked for limited accounts |
| Emergency alerts with acknowledgement and follow-up | Tested | Alerts are always emergency priority and need acknowledgement; red alert bar in the dashboard header until acknowledged; `/acks` shows read, acknowledged and who is still waiting; an alert can be raised from an emergency incident (marked "Exercise" for exercise incidents) |
| Direct, department and general-request messages; replies in a conversation | Tested | `messages` + `message_deliveries` (one per recipient); a member of personnel is reached through their linked account (refused when they have none); requests are open → answered (on the first reply by someone else) → closed; trainees can reply but not start messages |
| Delivery and read status | Tested | Per recipient: queued, delivered, read, with times; "delayed" when delivery took over 60 s; the sender's Sent view shows counts and each recipient |
| Disconnected and degraded device simulation, recovery | Tested | `comm_status` per account (online, degraded with a delay, offline) set for accounts or a whole department; queued messages are delivered on recovery (or after the delay) and the count is returned; the dashboard header shows a simulated device state |
| Communication event history | Tested | `comm_events`: sent, queued, delivered, read, offline, degraded, online, recovered, alert, ack; filter by account and kind |
| Notifications from other modules | Tested | Fixed rules map domain events (approvals waiting, requisitions, repair requests, work orders, medical incidents and requests, emergency incidents, situation reports, evacuations, scenario reviews, assessments, incident reports) to the permission that must act; only accounts with that permission for the event's department are told, never about their own action; a first read covers the last 7 days |
| Tasks (assign, priority, due time, progress, overdue, verification, return, reassign, cancel, links to records) | Tested | `tasks` (T-nnnn) with history; the assignee is notified; only the assignee reports progress; completion needs a note and is verified or returned by someone else; links are checked against the linker's own permission and department |
| Incident reports (safety, equipment, facility, environment, conduct, welfare) | Tested | Any account can report; submitted → classified (or rejected with a reason) → assigned (creates a task, priority from severity) → resolved → approved by someone other than the reporter and the resolver (or returned) → closed; the reporter is told; history from the audit log |
| Confidential reports and protected audit content | Tested | Conduct and welfare reports are confidential: description, location and resolution show only to incident managers, the reporter and the assignee. Audit entries and events for medical incidents, referrals, medical requests, welfare and medical status, households, evacuees and confidential reports keep the changed field names but replace values with "(protected)"; message text never enters the audit log |
| Messaging between characters in the 3D world | Not started | Communications run on the dashboard only (Phase 13) |

Permissions (0009): `comms.send`, `comms.announce`, `comms.monitor`, `comms.simulate`, `tasks.manage`,
`incidents.read`, `incidents.manage` (department-scoped where they act on department records). Admin, instructor and
emergency coordinator all seven; auditor `comms.monitor` and `incidents.read`; logistics officer, engineer and medical
officer `comms.send`, `tasks.manage` and `incidents.read`. Every account can read its inbox, reply, acknowledge,
see its own tasks and submit incident reports. `/api/comms/directory` lists account names and roles to those who can
send or assign.

Checks run: pytest 73 passed (5 new in `tests/test_comms.py`); `frontend/tests/comms.mjs` 16/16 (new);
`dashboard.mjs` 26/26 (the trainee tab check now expects the Communications module). The first browser run found the
header hooks never ran (`const Comms` is not a `window` property); fixed. Screenshots: [screenshots/phase11](screenshots/phase11).

## Phase 12 deliverables (2026-12-15)

Deterministic calculation and AI drafting are separate. `services/analytics.py` calculates; `services/ai.py` only
writes text from those results. Every result carries its source tables and row counts, period, method, assumptions,
confidence (high, medium, low or insufficient, with the reason), limitations and the human review it needs. When data
is insufficient the result says so and gives no figure.

| Feature | State | Evidence |
|---|---|---|
| Personnel (trainee) performance summaries | Tested | Per trainee: trainer sessions, mean accuracy and its change, approved assessments and scenario runs (pass rates), attendance; cohort totals |
| Training progress | Tested | Per course: enrolments, completion rate, sessions held and planned, attendance, assessment pass rate, certificates |
| Equipment condition | Tested | By status, condition and category; serviceable rate; inspection pass rate (90 days); out-of-service repairs; vehicles when logistics access is held |
| Inventory trends | Tested | Weekly issues, receipts, adjustments per item over 12 weeks; least-squares trend; items below minimum |
| Maintenance history | Tested | Repairs by status, priority and month; mean and median time to repair; cost; plans overdue and due within 30 days |
| Resource utilisation | Tested | Booked hours / available hours for vehicles and facilities (assumption: 10 usable hours a day) |
| Incident trends | Tested | Weekly counts of incident reports, emergency and medical incidents by type (each only with its read permission), last 4 weeks against the 4 before |
| Inventory demand forecasting | Tested | Mean of the last 8 weekly issue totals with a 90 % interval; days of cover against lead time; at least 4 active weeks needed, otherwise "insufficient" with no figure |
| Maintenance forecasting | Tested | Planned work from plan due dates; unplanned repair interval (mean +- one standard deviation) from 3 or more requests |
| Resource requirement estimation | Tested | Water, rations, vehicles, instructors and first-aid cover from people x days and stated planning figures |
| Training recommendations | Tested | Competencies and trainer modes below 60 %, matched to courses (keyword) and easy scenarios; suggestions only |
| Scenario difficulty adjustment | Tested | Pass rate and mean of approved runs; with 5 or more runs, 85 % / 80 % suggests harder and 30 % suggests easier; changes go through the normal scenario review |
| General anomaly detection | Tested | Robust z-score (median and MAD, mean absolute deviation when MAD is 0) on weekly stock issues, stock adjustments, fuel per 100 km and trainee accuracy; flagged at 3.5 |
| Report drafts: executive summary, performance, inventory, maintenance, incident summary, historical comparison | Tested | `analysis_reports` (RPT-nnnn) store the findings the text was written from; sections the author cannot access are named as not included; approval or rejection by someone other than the author (rejection needs a reason) |
| AI drafting with explainability and separation | Tested (with a fake client) | Claude (`claude-opus-5-5`, adaptive thinking, server-side refusal fallback) through the official `anthropic` SDK, only when `TACSIM_AI_ENABLED=true` and the package is installed; receives findings with names, item names and record text removed; every number in its text is checked against the findings and unmatched numbers are listed; approving such a draft needs a note |
| Fallback | Tested | AI off, missing package, authentication, rate limit, timeout, connection, error status, refusal, empty or cut-off answer: the deterministic draft is stored with the reason; nothing is presented as AI output that is not |
| Audit of AI-assisted actions | Tested | `ai.draft_requested` (model, token counts, what was sent, or why AI was not used), `analysis_report.drafted`, `.approved`, `.rejected` |
| Real AI service call | Not tested | No credentials are configured in this environment; the request shape follows the SDK documentation and is exercised against a fake client only |

Permissions (0010): `reports.read`, `reports.draft`, `reports.approve` (department-scoped), `ai.use`. Admin and
instructor all four; coordinator and logistics officer read, draft and AI use; auditor, engineer and medical officer
read. Each analysis also needs the read permission of its source data.

Checks run: pytest 77 passed (4 new in `tests/test_analytics.py`); `frontend/tests/analytics.mjs` 10/10 (new);
`dashboard.mjs` 26/26. Fixed during the checks: attendance in the performance summary used the last trainee's rows
(loop variable shadowing); a perfectly steady history could not flag a spike (MAD 0); the comparison report did not
say which measures it left out; a single issue was described as a rising trend. Screenshots:
[screenshots/phase12](screenshots/phase12).

## Phase 13 deliverables (2026-12-15)

The dashboard now opens on an **Overview** that brings every module together for the signed-in account. Each widget
is built on the server from the account's own permissions and department scope (`api/overview.py`), so a widget
never shows what the matching module would refuse.

| Feature | State | Evidence |
|---|---|---|
| Role-specific dashboard | Tested | Sections: my work, institution, personnel, training, equipment and logistics, incidents, humanitarian, analytics; each needs its module's read permission (a trainee sees only "My work") |
| Department-specific dashboard | Tested | Department filter narrows every section to the department and its sub-departments, never beyond the account's own scope; unknown department refused (404) |
| Configurable widgets | Tested | Show/hide and reorder (keyboard buttons), saved per account (`user_preferences`); survives reload |
| Live updates | Tested | Optional 30 s refresh (saved per account), paused while customising; communications keep their own polling |
| Charts | Tested | Single-series SVG bars and columns in one validated colour (`--series-1`, checked in both themes), 4 px rounded data ends, 2 px gaps, hover and keyboard tooltip on a hit area larger than the bar, a table view under every chart |
| Maps | Tested | Operations map of the fictional site layout: training environments, facilities, warehouses, shelters, incidents, infrastructure, communities, simulated vehicle positions; each layer needs its own read permission; alerts marked; selecting a site lists its records; records without a map point listed |
| Activity feed | Tested | Recent audit entries: everyone's for audit readers (department-scoped when scoped), otherwise the account's own |
| Global search | Tested | Header search across every record type with search fields, within the account's access; grouped results open the module |
| Exports | Tested | CSV for any records list (current search and filters, up to 5000 rows, formula injection neutralised, audited as `records.exported`, refused for protected record types), overview CSV, report download (Markdown, marked as draft until approved) |
| Theme | Tested | Dark and light themes from CSS variables; choice saved per account and on the device |
| Loading, empty and error states | Tested | Loading bar after 250 ms, message on failed requests and network loss, empty-state text in every widget, retry on the overview |
| Confirmation for important actions | Tested | Added to announcement withdrawal, simulated device outage, incident report closure, report approval and rejection (others already had one) |
| Accessibility | Tested | Visible keyboard focus, labelled controls, chart and map summaries for screen readers, tooltips on focus, reduced motion respected |
| Responsive layout | Tested | No sideways scrolling at 390 px; tabs wrap; wide tables scroll inside their box |
| Equipment tab category and condition | Tested | Category and condition chosen when adding; condition changed in the list |
| Site points on warehouses and facilities | Tested | Optional `site` column (0011) places them on the map |

Workflow chains checked end to end through the API (`tests/test_integration.py`):

| Chain | State |
|---|---|
| Personnel → schedule → training → assessment (and analytics read the result) | Tested |
| Equipment → inventory location → procurement → delivery into stock | Tested |
| Equipment → maintenance (repair takes it out of service and back) | Tested |
| Incident report → communications (notification); emergency incident → alert | Tested |
| Medical incident → emergency coordination (linked, private details kept out of the incident report) | Tested |
| Humanitarian distribution → logistics (one stock issue at close) → analytics | Tested |
| Environmental settings → 3D trainer (active exercise carries environment, weather and time of day) | Tested |
| Personnel records ↔ 3D characters; incidents and humanitarian exercises inside the 3D world | Not started (the 3D characters are fictional villagers with no link to records; incident and humanitarian exercises run on the platform simulator, not in the 3D scene) |

Fixed during the checks: the overview and department messages accepted an unknown department as empty instead of
refusing it; parallel requests from one account could fail on the notification cursor and announcement read rows
(now inserted with "do nothing on conflict"); chart bars covered their own hover areas; module tabs stretched the
other tabs to their height and ran off narrow screens; the map grew with the page width.

Checks run: pytest 82 passed (5 new in `tests/test_integration.py`); `frontend/tests/overview.mjs` 26/26 (new, stable over 3 repeated runs); every dashboard browser check in one pass on a fresh database: foundation 30/30, dashboard 26/26, training 12/12, personnel 11/11, logistics 12/12, support 15/15, humanitarian 13/13, comms 16/16, analytics 10/10, overview 26/26. `foundation.mjs` had not been rerun since Phase 1 and expected the Phase 1 tab lists and 7 built-in roles; it now reads the role count from the server. Three older checks relied on unscoped selectors or on running against an otherwise empty database; they are now scoped to the module panel and choose their records explicitly Screenshots: [screenshots/phase13](screenshots/phase13).

## Integration gaps (2026-12-19)

| Gap | Status | What was built | Evidence |
|---|---|---|---|
| 1 Exercises in 3D | Tested | 26 operations in eight catalogue categories (`frontend/src/ops/`): set-up in suited environments, task points, role-players, objectives, safety breaches, after-action review saved as `op-<id>` (server rating in `assessment/grader.py`) | `operations.mjs`: full run 135/136; the one failure (command) came from the test driver's fixed answers, fixed in the test and rerun 11/11; `test_grader.py` |
| 2 Personnel ↔ 3D characters | Tested | `GET /api/personnel/world` (empty list with a reason without login or permission); the military characters take names, positions and schedule state from personnel records (`characters/personnel.js`) | `test_personnel.py`, `test_security.py` (public and trainee lists updated) |
| 3 Communications in 3D | Tested | Radio model (`ops/comms.js`): range, terrain blocking, rain, outages, queue, relay, runner, radio panel (R) | `operations.mjs` radio checks |
| 4 Environments | Tested | Agricultural valley, wetland and lakeshore, military training camp | `environments.mjs` 74/74 (all eight engine environments) |
| 5 Engineering in 3D | Tested | Bridge, road, camp, maintenance and community operations | `operations.mjs` |
| 6 Performance | **Open** | Pixel budget per tier; measurement on battery, not comparable | perf/README.md "Integration gaps" |
| 7 Owner sign-off | **Open (owner)** | Checklist for the review | [REVIEW_CHECKLIST.md](REVIEW_CHECKLIST.md) |
| 8 Catalogue | Tested | Migration 0012: statuses, features and evidence for 76 entries, only where still seeded; every note says owner review pending | `test_foundation.py` |

Other suites in this round: pytest 91 passed (full suite, run with SQLAlchemy's pure-Python modules because App
Control blocks its compiled extension on this machine); unit tests 26/26; smoke 49/49, characters 26/26, input 21/21,
menu 30/30, vehicles 89/91 in the long run, and the failing village checks (tank and ambulance across country)
passed 32/32 on a rerun, so they are timing-sensitive on a loaded machine.
Bugs found and fixed by these tests: the Operations dialog could not close (inline `display` beat `hidden`);
role-player updates referred to a variable out of scope, which stopped an operation's timed checks; an empty prop
group was passed to `add()`; radio chatter made the menu show "new".

## Final verification (Phase 14, 2026-12-15)

Commands and what each test covers: [TESTING.md](TESTING.md). Performance details: [perf/README.md](perf/README.md).
No phase from 2 onwards is Verified: that needs the project owner's review and acceptance.

### Test results

| Area (prompt §14) | Result | Evidence |
|---|---|---|
| 14.1 Backend: API, database, authentication, permissions, audit, approvals, validation, errors | 89 passed on Python 3.13.9 and on 3.11.0 | `tests/` (13 files) |
| 14.1 Migrations | upgrade head → downgrade base → upgrade head on an empty database, ends at 0011 | run by hand |
| 14.2 Dashboard: navigation, forms, dashboard, responsive layout, accessibility, states | 171/171 on a fresh database | 10 browser tests, see TESTING.md §4 |
| 14.3 3D simulation: loading and unloading, terrain, collision, movement, interaction, lighting, weather, time, persistence, cleanup, memory | 183/183 browser checks, 18/18 simulation unit tests; GPU memory steady over 7 rounds (219 → 219 geometries) | TESTING.md §2–3, perf.mjs |
| 14.4 Integration workflows | 5 workflow-chain tests pass; personnel ↔ 3D characters and incidents in the 3D world not started | `tests/test_integration.py` |
| 14.5 Security | 7 tests pass; route sweep of 455 operations; findings below | `tests/test_security.py` |
| 14.6 Performance | Draw calls, triangles, start-up on mains, GPU memory, download size: pass. Frame time: fails in some scenes (below) | perf/README.md "Phase 14 final measurements" |

### Security findings

| Finding | Severity | State |
|---|---|---|
| `GET /api/analysis-reports/kinds` answered without an account | Low (a fixed list of report kinds) | **Fixed**: needs an account |
| No security headers | Medium | **Fixed**: `nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY` everywhere; strict Content Security Policy on the dashboard (no inline scripts or styles, no other origins); `Cache-Control: no-store` on the API |
| CORS did not allow PUT (needed by preferences when the dashboard is served from another origin in development) | Low | **Fixed** |
| `/docs` (OpenAPI page) is public | Low: lists routes, not data; every route still needs an account | Accepted for the trusted local network; documented |
| The 3D trainer page has no Content Security Policy | Low: same origin, no user content shown | Open |
| Validation errors (422) repeat the submitted value to the same caller | Informational | Accepted (FastAPI default; nothing from other accounts) |
| Checked and found sound: session cookie (HttpOnly, SameSite=Strict, only a hash stored, logout ends the session on the server), department restrictions, trainee access limited to own records, protected medical and welfare records, audit log has no change or delete route, server errors return a generic message, the dashboard uses no `innerHTML` or `eval` | | Tested |
| `docs/MASTER_SPECIFICATION.md` contains the author's local folder path (two places) | Privacy (public repository) | **Fixed** in the current version (replaced by "the repository root", with the owner's approval); still present in the history of earlier commits |

### Performance against the budgets (unchanged)

| Budget | Result |
|---|---|
| Draw calls ≤ 250 including shadows | **Pass** in every scene and tier (113–242; Phase 0: up to 485) |
| Triangles ≤ 500k | **Pass** (≤ 413k) |
| Start-up ≤ 8 s | **Pass** on mains (2.7–5.9 s); fails on battery on Medium (8.7–9.6 s) |
| GPU memory stops growing | **Pass** on every tier |
| Download ≤ 12 MB | **Pass** (10.8 MB) |
| Median ≤ 20 ms and p90 ≤ 33.4 ms, Low, 1280×720 | **Pass** in armoury, ranges and viewer; bench drill p90 33.0–33.5 ms (passes in one session, fails by 0.1 ms in the other); **FIBUA not established** (15.3 ms in one session, 27.8 ms in the other) |
| Same, Medium and High, 1280×720 | **Fail** in FIBUA on both; High also fails in the ranges and bench drill. The Medium runs were on battery (not comparable) |
| Same, Low, 1920×1080 | **Fail** in every 3D scene (16–32 ms median, p90 60–68 ms) with the resolution held at 100% |
| Baseline protocol (3 valid runs per size) | **Not met at 1280×720**: 2 valid runs in each session (busy Windows services); 3 at 1920×1080 |

### Fixed during Phase 14 (with causes)

| Defect | Cause | Fix |
|---|---|---|
| Armoury 485 draw calls | Every racked weapon drawn as separate parts, each also in the shadow pass | Rack weapons merged per material; the part model is used only once picked up |
| FIBUA 415 draw calls | Each wall and roof a separate mesh; every person cast a shadow | Town merged per material (walls kept as invisible hit volumes); nearest 4/6/8 people cast shadows |
| Ranges 275 draw calls | About 280 small vegetation batches across the village | 400 m vegetation cells, with shadow copies in 120 m cells drawn only into the shadow map |
| Start-up measured as 27 s (9.8 s in Phase 0) | The test's fixed random numbers captured a stack trace on every call | Start-up timed on a page without the hook |
| Unprotected route, missing headers, CORS | See security findings | See security findings |

### Known limitations

- Frame time: see the table above. The automatic resolution drop (to 65%), on in normal use, was held off for the
  measurements, so normal sessions on 1920×1080 screens run at lower resolution rather than at these frame times.
- One laptop measured (Intel HD 620); headless Chrome only; one time of day and clear weather in the performance test.
- Personnel records are not linked to the 3D characters; incident and humanitarian exercises run in the platform
  simulator, not in the 3D world.
- Mountain, savannah and other future environments: not started.
- The optional AI drafting has not been called against a real AI service (tested with a fake client and the fallback).
- Python 3.11 on machines with application control: SQLAlchemy may need its pure-Python install (TESTING.md §1).

## Development progress report

| Phase | Status | Backend | Frontend | Database | Simulation | Integration | Evidence | Remaining |
|---|---|---|---|---|---|---|---|---|
| 14 Optimisation and QA | In progress | Security headers and CSP; `kinds` route needs an account; CORS PUT; `tests/test_security.py` | Rack and town merged per material (`render/merge.js`); FIBUA shadow limit; vegetation cells with shadow-only copies (`render/layers.js`); start-up timing fixed in `perf.mjs` | None | None | Full QA across all phases | TESTING.md, "Final verification", perf/README.md | Frame time in FIBUA, on Medium/High and at 1920×1080; 1280×720 baseline with 3 valid runs; trainer CSP; owner review |
| 13 Dashboard and integration | Tested | Overview, map, activity, search, preferences, overview CSV (`api/overview.py`); CSV export for every records list; report download; concurrency-safe notification inserts | Overview home (`overview.js`), header search, theme toggle, loading bar, messages, confirmations, CSV links, Equipment fields, responsive tabs | 0011 (1 table, 2 columns) | None new | All modules feed the overview; workflow chains checked end to end | `tests/test_integration.py`, `frontend/tests/overview.mjs`, screenshots/phase13 | Personnel ↔ 3D characters; incidents and humanitarian exercises inside the 3D world |
| 12 AI and analytics | Tested | Analytics service (12 analyses, estimate), AI service (optional, checked, audited), analytics API, report drafts with review | Analytics module (`analytics.js`): analyses with explanations, resource estimate, reports | 0010 (1 table, 4 permissions) | Statistical estimates (moving average, intervals, robust z-scores); no AI calculation | Phases 2, 6, 8, 9, 11 records as sources; Phase 1 audit | `tests/test_analytics.py`, `frontend/tests/analytics.mjs`, screenshots/phase12 | A real AI service call with credentials; charts (Phase 13) |
| 11 Communications and coordination | Tested | Comms API (announcements, alerts, messages, deliveries, device simulation, events, notifications, tasks, incident reports, directory); delivery and notification service; audit protection | Communications module for every account, header inbox badge, device state and alert bar (`comms.js`) | 0009 (10 tables, 7 permissions) | Offline and degraded delivery with recovery (deterministic) | Phase 1 domain events and audit; Phases 2, 6, 8, 9, 10 records as notification sources and task links | `tests/test_comms.py`, `frontend/tests/comms.mjs`, screenshots/phase11 | 3D-world messaging (Phase 13) |
| 10 Peace support and humanitarian | Tested | Humanitarian API (10 record types; overview, distributions, medical assistance, supplies, evacuation workflow, lessons, exercises, after-action report, template → scenario); rules and simulator service | Humanitarian module and Learning module for every account (`humanitarian.js`) | 0008 (12 tables, 2 permissions) | Deterministic humanitarian exercise simulator; needs priority; message guidance | Phase 2 scenarios, runs, assessment engine; Phase 8 stock, vehicles, trips; Phase 9 shelters, medical requests, trip booking | `tests/test_humanitarian.py`, `frontend/tests/humanitarian.mjs`, screenshots/phase10 | Exercises in the 3D world (Phase 13) |
| 9 Engineering, medical, disaster response | Tested | Support API (13 record types; inspections, readings, work orders, medical reporting, requests, referral transport, cover, summary, situation reports, resources, status workflow, reports); rules service | Engineering, Medical and Emergency modules; staff forms in Personnel (`support.js`) | 0007 (13 tables, 4 permissions, 1 role) | Inspection scoring, reading limits, situation levels (deterministic, explained) | Phase 2 facilities; Phase 6 personnel and schedule; Phase 8 stock, equipment, vehicles and trips | `tests/test_support.py`, `frontend/tests/support.mjs`, screenshots/phase9 | Incidents in the 3D world (Phase 13) |
| 8 Equipment and logistics | Tested | Logistics API (16 record types, movements with approval, procurement, assets, repairs, maintenance, trips, positions, report); stock service | Logistics module (`logistics.js`) with site map | 0006 (16 tables, 3 columns on equipment, 4 permissions) | Stock forecasting; simulated vehicle positions | Phase 1 equipment, inspections, maintenance notes; Phase 6 personnel (issues, drivers) | `tests/test_logistics.py`, `frontend/tests/logistics.mjs`, screenshots/phase8 | Vehicles in the 3D world; Equipment tab fields (Phase 13) |
| 7 Characters and interaction | Tested | None | Talk prompt in Explore | None | Character system: roles, schedules, navigation, movement states, interaction, distance handling | Engine navigation, colliders, interactions and zones; conditions clock, pace and weather; villagers entry points kept | `tests/characters.mjs`, screenshots/phase7 | Link to personnel records (Phase 13); separate garments |
| 6 Personnel and soldier life | Tested | Personnel API (11 record types, change approvals, roster, week, summary, readiness, course → schedule); fitness scoring | Personnel module in the dashboard (`personnel.js`) | 0005 (11 tables, 7 permissions) | Fitness scoring (deterministic, explained) | Phase 2 trainees, courses, sessions, certificates, facilities; Phase 1 departments, roles, audit | `tests/test_personnel.py`, `frontend/tests/personnel.mjs`, screenshots/phase6 | Daily life in the 3D world (Phase 7) |
| 5 Environmental simulation | Tested | Environment and weather lists extended | Weather/Speed lists, Conditions panel | None | Environmental model on the Simulation core; conditions; night lights | Engine water, nav, Explore pace, terrain wetness, sky | `tests/envsim.test.mjs`, `tests/conditions.mjs`, screenshots/phase5 | Server-side event storage (Phase 11) |
| 4 Environment expansion | Tested | None | Environment dialog, previews, staged loading | None | Jungle, urban, desert environments; dust; palette terrain | Explore, villagers, engine queries in all three | `tests/environments.mjs`, screenshots/phase4 | Medium/High tiers unmeasured; future environments not started |
| 3 Environment engine | Tested | None | Explore mode, interaction prompt | None | Engine: load/unload, terrain, collision, navigation, zones, water, interactions, lighting and sound profiles, save/restore | Village and plain ground as engine environments; Explore in the trainer | `tests/engine.test.mjs`, `tests/engine.mjs`, screenshots/phase3 | Water first used in Phase 4; engine state not yet stored in the Simulation core (Phase 5) |
| 2 Operations and training | Tested | Record layer; training API; assessment engine | Training module (generic views, workflows) | 0004 | Scenario launch opens a trainer exercise with briefing | Trainees, accounts, departments, trainer results, exercises, audit, events | `tests/test_training.py`, `frontend/tests/training.mjs`, screenshots/phase2 | Automatic run capture in the trainer; printable certificates |

