# TacSim — Expansion Plan: operations, environments and soldier life

Status: **audit approved 2026-12-14**, with the decisions in section 8. Implementation has not started:
Phase 0 (performance baseline) comes first, then each phase is reviewed before the next.

**Phase 0 status (2026-12-14):** 1280×720 baseline complete and accepted as official; 1920×1080 recorded as indicative
only. Results, limitations and the optimisation work it leaves for later phases: [perf/README.md](perf/README.md).
Phase numbers below follow the original audit; the master specification ([MASTER_SPECIFICATION.md](MASTER_SPECIFICATION.md),
Part A §21) now defines the phase order.

This plan extends TacSim. It does not replace it: the armoury, equipment viewer, training ranges, drills, FIBUA,
the instructor platform and all controls stay as they are. The existing roadmap is in [TECHNICAL_PLAN.md](TECHNICAL_PLAN.md).

## 1. Existing capabilities (verified in the code, 2026-12-14)

| Area | Today |
|---|---|
| Client | three.js r187 + Vite, ES modules. Modes: armoury, standing/moving ranges, Test, disassemble/assemble drills, FIBUA, equipment viewer. Keyboard, mouse, gamepad, touch, WebXR |
| Environment loading | `world/environmentManager.js`: two environments (`village`, `plain`), built on first use, then only hidden when another is chosen, so every built environment stays in memory. Environments are code (`world/environments/village.js`), not data |
| Reusable world systems | `terrain.js` (height field + splat shader, quality levels), `vegetation.js` (instanced banana, eucalyptus, broadleaf, grass, wind sway), `buildings.js` (batched house, annex, water tank, shop), `materials.js` (PBR + texture cache), `noise.js` (seeded) |
| Weather and time | 4 presets (clear, overcast, mist, rain) with rain particles; 6 times of day + live cycle; equatorial sun, moon, stars; synthesised wind, birds, crickets, rain. **Visual only**: no simulation state (wetness, visibility, temperature). No artificial lights |
| Characters | 2 CC0 base bodies, 15 animation clips (walk, jog, sprint, idle, talking, sitting, kneeling repair, pick up, interact, crouch, hit, fall, pistol poses), clothing painted in a shader, 10–24 villagers on fixed lines. No navmesh, no roles, no headgear or packs |
| Player movement | Free walking only in FIBUA (rectangle collision hard-coded to the town). Elsewhere the camera is fixed (firing point, bench) |
| Backend | Users and roles, trainees, exercises (environment, weather, time, activity list), assignments, equipment with inspections and maintenance, results, CSV. Alembic migrations 0001–0002 |
| UI | Trainer has dark/light themes; the dashboard has tabs but no theme switch |
| Tests | pytest (30), browser tests: smoke, input, persist, mobile, perf, dashboard |

## 2. Missing capabilities

- Operations catalogue and a scenario model (today an exercise is environment + list of trainer modes).
- Environments: mountain, savannah, jungle, urban, desert, military camp; rural needs farms and water sources.
- Night lighting with real light sources (streetlights, headlights, building lights); water (rivers, streams, flooding).
- Environmental simulation state: weather effects, ground condition, route availability, temperature.
- Communications model, resources (water, food, fuel, batteries, medical), welfare, isolation and recovery.
- Soldier life: daily routine, readiness, personal equipment with condition, camp and barracks.
- Roles (instructor, medic, engineer, logistics, command), schedules, props, vehicles.
- Logistics: food, water, fuel, fleet, warehouse.
- Assessment beyond shooting scores, after-action reviews, operations dashboard.
- A general walking controller for exploring environments.

## 3. Reusable assets and systems

Terrain and splat shader (new parameters and palettes per landscape), instanced vegetation system (new species,
not new code), building kit (merged draws, PBR; extends to barracks, mess hall and stores), weather presets,
time-of-day and synthesised ambience, character pipeline (one skeleton, shader clothing, upper/lower animation
layering, distance-based animation rate), backend auth/roles/exercises/assignments/equipment, quality tiers, asset
loader, disposal helpers, `perf.mjs` budgets. Textures: laterite, grass, farm soil, brick, corrugated iron, planks, plaster.

## 4. Required new assets (CC0 or made in code; each listed in `docs/ASSETS.md`)

- Ground textures: forest floor, mud, rock and cliff, sand, asphalt, concrete or paving, canvas.
- Vegetation: palms, tree ferns, bamboo, vines and undergrowth (jungle); acacia and tall grass (savannah); dry scrub (desert); montane forest (mountain).
- Props: rocks, fallen logs; water shader for rivers, streams and flooding.
- Urban kit: multi-storey and apartment blocks, shopfronts, kerbs, streetlights, a few interiors.
- Camp: tents, barracks, mess hall, washrooms, medical post, stores, generator, water tower, vehicle park.
- Vehicles (generic, low-poly): truck, 4×4, ambulance, with headlights.
- Personal equipment (generic, no real insignia): helmet, backpack, water bottle, first-aid kit, radio, torch, GPS, field tools.
- Character attachments (helmets, caps, vests, packs) and more clips: the Quaternius library has 43, TacSim keeps 15.
- Sound: jungle insects and frogs, streams, traffic, generators, radio static.

## 5. Architecture changes

1. **Scenario data model** shared by trainer and backend, with every field of the specification (name, category,
   environment, terrain, weather, time, duration, personnel, resources, equipment readiness, communications,
   conditions, objectives, safety, success criteria, assessment). New tables: `scenarios`, `scenario_runs` (state and
   event log, for repeatability and after-action reviews), catalogue. A catalogue entry shows "not built yet" until
   its environment really exists: a menu item is not a finished module.
2. **Environment contract**: build, unload, spawn points, routes, zones, light sources, sound profile,
   ground-surface map. A shared landscape kit (terrain, palette, plant sets, props) instead of copies.
   **One environment loaded at a time**, the previous one disposed (keeping six or seven in memory does not fit
   the HD 620's shared memory).
3. **Simulation core**: fixed-step, seeded, serialisable state, separate from rendering. Weather (visibility,
   wetness, temperature, river level, route availability), resources, communications links (delay, failure,
   recovery), personnel welfare, equipment condition. The visuals read from this state.
4. **Player controller**: first-person walking with terrain following and mesh collision (three-mesh-bvh). FIBUA
   keeps its current collision until it is moved over with identical behaviour.
5. **Characters**: role data (outfit, props, schedule), schedule-driven activities, navmesh (recast-navigation-js).
6. **Night lighting for the HD 620**: emissive surfaces and baked light pools, few real lights, no point-light shadows on Low.
7. **Backend** (Alembic 0003+): simulated soldier profiles, personal-equipment issue (extend `equipment_items` with
   category, condition, holder), supply stocks, after-action reports.
8. **UI**: scenario launcher in the trainer; operations tabs and a dark/light theme in the dashboard.

## 6. Performance risks

- Already over the draw-call budget: armoury 485, FIBUA about 420 (budget 250, shadow pass included; see
  TECHNICAL_PLAN §10). New content must be measured against a reliable baseline (Phase 0).
- Jungle is the worst case: layered alpha-tested foliage causes overdraw. Needs LOD, impostors and short visibility.
- Urban: many buildings need merging per block; interiors only on demand.
- Night: every real light raises the per-pixel cost; point-light shadows are not affordable on Low.
- Memory: 8 GB shared with the GPU. KTX2 textures, unloading environments, a download budget per environment
  instead of the current 12 MB total.
- Characters: 25+ animated soldiers in a camp need instancing and simplified distant figures.

## 7. Phases

Each phase delivers working functionality, screenshots, test results, measured performance impact and a roadmap
update, and is reviewed before any commit.

| Phase | Content |
|---|---|
| 0 | Performance baseline, including correct attribution of the benchmark's own load (blocking) |
| 1 | Audit (this document) — done |
| 2 | Operations catalogue, scenario data model, simulation core skeleton, migration 0003 |
| 3 | Environment contract, load/unload, landscape kit, player controller, per-environment performance budgets; village moved onto the contract without visible change |
| 4 | Environments, one at a time: rural (extend the village: farms, water sources) → mountain → savannah → jungle → urban → desert. Each must be its own landform, vegetation, structures and sound, not the same terrain recoloured |
| 5 | Environmental simulation (weather changes state; route availability; night lighting) |
| 6 | Military camp and barracks, soldier daily routine |
| 7 | Roles, outfits, behaviours, navmesh |
| 8 | Personal equipment, logistics, readiness |
| 9 | Isolation, communications and emergency scenarios on the simulation core |
| 10 | Operations dashboard, assessment, after-action reports |
| 11–12 | Optimisation and full verification (performance and tests also run in every phase) |

This is a multi-month programme; art production is the slowest part. Sessions deliver first parts, not finished phases.

## 8. Approved decisions (2026-12-14)

1. **Phase 0 first.** The baseline is finished and reviewed before the expansion starts. Budgets are not lowered to make tests pass.
2. **Environment order:** rural, mountain, savannah, jungle, urban, desert (desert included). Every environment is a genuine interactive 3D environment.
3. **Branding and realism:** fictional locations, generic military uniforms and equipment, an RDF-inspired training experience based on publicly documented responsibilities and general military life. No real restricted installations, classified information or sensitive operational layouts.
4. **Procedures:** general, publicly available safety and humanitarian guidance for first aid, disaster response, radio communication and emergency coordination. Unverified procedures stay marked as placeholders.
5. **Soldier profiles:** simulated identities and fictional personnel records, with realistic roles, schedules, equipment assignments, readiness indicators and routines. No real people's medical or personal information.
6. **Existing features stay:** armoury, equipment viewer, ranges, drills, FIBUA and all controls. New work broadens TacSim; it does not replace what works.
7. **Soldier life** should feel like a real training environment: camps and barracks, daily schedule, roles, equipment inspection and maintenance, food/water/supply management, medical and welfare facilities, vehicle and logistics facilities, environmental sound and lighting, dynamic weather, assessment and after-action reports, and real consequences when communications or supplies are interrupted. Isolated scenarios are a simulation condition (resource limits, communication interruption, recovery), not a warning label.
8. **Scope:** training, readiness, safety, humanitarian operations, logistics, coordination and decision-making. No real-world attack procedures, weapon employment, targeting or assault sequences; emergencies shown non-graphically. Defensive cyber scenarios stay at reporting and coordination level.
9. **Control:** no commits or pushes without review; each phase reports changed files, tests, screenshots and performance impact.
