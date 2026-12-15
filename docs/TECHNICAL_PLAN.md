# TacSim — Technical Implementation Plan (Phase 1)

Status: **approved 2026-12-13** (all six decisions in §11, with the recommended options).
Date: 2026-12-13

## Progress

| Phase | State | Notes |
|---|---|---|
| 2a Foundation | Done | ES modules + Vite + three.js r187, all modes ported (smoke test identical), mouse-look with pointer lock |
| 2b Visual foundation | Done | Neutral tone mapping, sky with clouds, equatorial sun path and time of day, moon and stars, sun shadows, PBR materials with sky image lighting, quality tiers, glTF/Draco/KTX2/meshopt asset manager with loading screen, performance meter. Post-processing (SMAA, ambient occlusion) is not added yet |
| 3 Environments | First environment done | Rural hillside village: graded terrain with hills and terraces, splat shader (grass, laterite, fields), murram roads, ~30 procedural houses and shops, banana groves, eucalyptus woodlots, grass, wind sway, weather (clear/overcast/mist/rain), synthesised ambient sound, environment selector, FIBUA town re-skinned. Range danger area kept clear of buildings. Other environments (Kigali-style urban, Musanze-style highland, lakeside, savanna) not started |
| 4 Characters | First part done | CC0 base bodies and animation library (Quaternius) on one 65-bone skeleton; clothing, skin tone and hair painted in a shader from bone-weight zones; upper/lower-body animation layering; inert rifle held between the hands. FIBUA: animated opposing force, civilians and teammates over the unchanged hit volumes (hit flinch, fall, removal). Village life: walkers, chatting pairs, garden workers (count per tier). Performance: one skeleton per person, distance-based animation rate, face meshes only within 12 m, culling. Not done yet: navmesh walking, look-at, identification key, instructor character, more clothing shapes (skirts, headwear) |
| 5 Equipment | First part done | Inert training models built in code from named part groups (outside shape and field-strip groups only, no internal mechanisms, no bore), orange muzzle band and INERT TRAINING MODEL plate on every model; generic models for the placeholder weapons. Bench drills use the real part groups (model on a stand, parts move to the mat; same sequence logic). Equipment viewer: orbit, zoom, exploded view, part list, drill text from the procedure data, placeholder notice, safety rules; trainer paused while open. Not done: Blender-made higher-detail glTF models (inventory, inspection and maintenance records were added in Phase 6) |
| 6 Instructor platform | First part done | Alembic migrations (existing database stamped and backed up, rows kept); accounts with instructor and trainee roles (scrypt passwords, hashed login tokens, HttpOnly cookie, login lockout), CLI for the first instructor; trainees, exercises (environment, weather, time, activities, date, status) with assignments; the trainer applies an open exercise when an assigned trainee types their name, and links their results to it; live participation view; equipment inventory with inspections and maintenance records; CSV reports; trainees see only their own results; CORS locked to listed origins. Not done: PDF reports, trainee login inside the trainer (results are still matched by typed name), per-instructor ownership of groups |
| 7 Optimisation and testing | First part done | GPU memory leaks fixed (rebuilt scenes, the held weapon and viewer models were never disposed: geometries grew from about 240 to 5,800 over a session; now steady at about 370, shared resources protected); keyboard and gamepad control of the rack, the bench drills and the equipment viewer; phone layout (folding toolbar, viewer panel below the model, pinch zoom); FIBUA end screen refreshed; damaged saved scores no longer break Test mode; dashboard showed tabs while logged out (fixed). New browser tests: input, persistence, phone, performance budgets; server restart test. Measured on the HD 620, Low tier: 60 fps in every scene with the 60 fps display limit on and automatic resolution (superseded by the Phase 0 baseline below, measured uncapped at 100% resolution). Not done: equipment viewer inside VR (no headset available to test), real phone and real gamepad checks (emulated in tests), screen-reader review |
| Expansion Phase 0 Performance baseline | Done for 1280×720 (approved 2026-12-14); 1920×1080 indicative only | Official baseline `docs/perf/baseline-2026-12-14-low.json` (1280×720, 3 valid runs, uncapped, 100% resolution, load gate). Frame time within 20 ms in every scene (12.9–16.0 ms); draw calls over 250 in armoury 485, FIBUA 415, both ranges 275; triangles ≤ 427k; start-up 9.8 s (over 8 s). 1920×1080: 24.8–41.4 ms median, over budget, from 3 valid runs across two attempts, not a complete baseline. Details, limitations and the optimisation list: [perf/README.md](perf/README.md) |
| Expansion Phase 1 Foundation | Done, approved 2026-12-14 | Migration 0003: departments (tree), roles and permission strings (7 built-in roles, custom roles, department-limited grants, no privilege escalation; instructor and trainee keep their exact rights), append-only audit log and event log (SQLite triggers), operations and training catalogue (77 entries with evidence-based status). Every write is audited and publishes a domain event; in-process subscribers run after commit. Dashboard tabs follow permissions; new Catalogue, Departments & roles and Audit log tabs. `frontend/src/sim/`: fixed-step seeded simulation core with save and load (not used by the trainer yet; trainer build unchanged). Tests: pytest 50 on Python 3.13 and 3.11, sim 6, foundation.mjs 30, dashboard 26, smoke 49, input 21, persist 6, mobile 13. Matrix: [COMPLETION_MATRIX.md](COMPLETION_MATRIX.md) |
| Expansion Phase 2 Operations and training | Tested (lightweight checks) | Migration 0004; declarative record layer (`services/resources.py`, `/api/r/<name>`, `/api/meta/resources`); courses, facilities, schedule, enrollment, attendance, assessment engine with independent review, certificates, competencies, scenarios (approval, prerequisites, launch into the trainer with a briefing, runs). See §14 and COMPLETION_MATRIX.md |
| Expansion Phase 3 Environment engine | Tested (lightweight checks) | `frontend/src/world/engine/`: one loaded environment at a time with disposal on switch; height, surface, colliders, zones, water, interaction points, navigation grid, lighting and sound profiles, save/restore. Explore mode in the trainer. See §15 |


---

## 1. What exists today (verified by reading the code)

| Area | Current state | File |
|---|---|---|
| Renderer | three.js **r128** (2021), loaded as a global `<script>`. No modules, no build step | `frontend/assets/three.min.js` |
| Client logic | One 413-line file, global state, short variable names. Modes: Armoury, Standing/Moving targets, Disassemble/Assemble, Test, FIBUA, Return weapon | `frontend/js/app.js` |
| Geometry | Only primitives: boxes, cylinders, spheres. Weapons are about 6 boxes each. People are 4 boxes plus a sphere | `gun()`, `mkEnemy()`, `mkMate()` |
| World | Flat 400×400 m green plane, sky colour, linear fog. FIBUA town = 21 boxes | `OB`, `buildTown()` |
| Lighting | 1 hemisphere light + 1 directional light. Lambert materials. **No shadows, tone mapping, environment map or colour management** | scene setup |
| Movement | Arrow keys aim. WASD only in FIBUA. **No mouse-look or pointer lock, no third person** | main loop |
| Collision | Axis-aligned rectangles (`blocked()`), bounds hard-coded to the town | `blocked()` |
| AI | Enemies pop up on timers at fixed points. Teammates walk in a straight line toward the player and shoot by line of sight | `enemies()`, `teamUpdate()` |
| Audio | Oscillator beeps and browser speech synthesis. No recorded or spatial sound | `snd()`, `say()` |
| Input | Keyboard, gamepad and WebXR controllers already work. Keep all three | main loop |
| Backend | FastAPI + async SQLAlchemy + SQLite, **one table** (`training_sessions` = results). No auth, open CORS, `create_all` instead of migrations. Grading thresholds are placeholders | `backend/app/` |
| Dashboard | Read-only results table with filters | `dashboard/index.html` |
| Tests | pytest for API and grader. A Playwright smoke test (`frontend/tests/smoke.mjs`) and a Vite + three 0.187 `package.json` exist **uncommitted**, left from the earlier refactor preparation | |
| Dev machine | Intel HD Graphics 620 (integrated), i5-7300U, 8 GB RAM | measured |

## 2. Most important limitations (ranked)

1. **Hardware ceiling.** An HD 620 runs about 1/20th of a mid-range gaming GPU. In a browser it can hold 30–60 fps on a well-optimised scene of roughly 300k–500k visible triangles, 150–300 draw calls, one shadow map and 1K–2K textures. "Looks real" on this class of machine comes from art direction (good textures, baked lighting, fog, atmosphere, convincing animation), not from expensive effects. Expensive effects can sit in a *High* quality tier for instructor PCs with a dedicated GPU.
2. **No asset pipeline.** r128 as a global script cannot load glTF, Draco, meshopt or KTX2 cleanly. Everything is hand-coded primitives, so nothing can look real until real 3D models can be loaded.
3. **Monolithic client.** The global state in `app.js` means every new system (terrain, characters, weather) would tangle with every mode. A modular split has to come before the visual work.
4. **No rendering fundamentals.** Missing: sRGB/ACES output, PBR materials with an environment map, shadows. These are cheap and give the biggest visual jump per hour of work.
5. **Characters cannot animate.** Box people have no skeleton. Realistic people need rigged glTF models with `AnimationMixer`, blending and root motion.
6. **Collision and AI are hard-coded to one map.** Rectangle collision and fixed pop-up points will not generalise to terrain and multiple environments. They need a mesh-based collision system (BVH) and navigation meshes.
7. **Backend has no notion of users, roles, planned sessions, trainees, equipment or reports.** It also has no migrations, so schema changes would risk the existing `tacsim.db`.
8. **Art production is the real bottleneck,** more than code. Every environment, character and equipment model has to be authored or sourced with a clear licence.

## 3. Engine decision

| Option | Visual ceiling | Runs on HD 620 in browser | Migration cost | Verdict |
|---|---|---|---|---|
| **three.js, current release (r18x) + Vite** | High with good assets | Yes, with quality tiers | Low: the code is already three.js. `package.json` is already prepared | **Recommended** |
| Babylon.js | Similar; more built in (inspector, physics, navmesh plugins) | Yes | Full rewrite of the client; no visual gain over three.js | Not justified |
| Unity (WebGL / desktop) | Higher on desktop builds | WebGL builds are heavy on integrated GPUs | Total rewrite in C#; large downloads; editor licence terms | Consider later for a dedicated GPU lab |
| Unreal Engine 5 (desktop or Pixel Streaming) | Highest (Lumen, Nanite) | **No** (needs a dedicated GPU, or a GPU server for streaming) | Total rewrite in C++/Blueprints; large team skill jump | Not suitable for ordinary computers |

**Recommendation:** stay with three.js and upgrade r128 to the current release, using ES modules built with Vite. Keep the FastAPI backend and SQLite. FastAPI keeps serving the built files, so the URLs stay `/` and `/dashboard/`.

Why: no rewrite, the whole three.js ecosystem becomes available (glTF, KTX2, WebGPU renderer as a future option, mesh BVH), and the browser and WebXR delivery that already works is preserved. If a GPU training lab appears later, the asset library (glTF) carries over to Unity or Unreal unchanged. That protects the investment.

## 4. Technology stack (additions)

| Need | Choice | Licence |
|---|---|---|
| Build / modules | Vite | MIT |
| Rendering | three.js (current), `ACESFilmic` tone mapping, sRGB, PMREM environment lighting | MIT |
| Models | glTF 2.0 binary (`.glb`) only, with Draco or meshopt geometry compression | open standard |
| Textures | KTX2 / Basis Universal (GPU-compressed: about 4–6× less VRAM than PNG) | Apache-2.0 |
| Asset optimisation | `gltf-transform` CLI (dedup, simplify, LOD, KTX2, meshopt) | MIT |
| Collision / raycasts | `three-mesh-bvh` (capsule vs mesh, fast raycasts on large meshes) | MIT |
| AI navigation | `recast-navigation-js` (navmesh + crowd) | MIT |
| Physics (only if needed) | Rapier (WASM) | Apache-2.0 |
| Post-processing (Medium/High tier) | `postprocessing` (SMAA, bloom), N8AO ambient occlusion | Zlib / CC0 |
| Sky / atmosphere | three.js `Sky` shader, height fog, `CSM` cascaded shadows (High tier) | MIT |
| Vegetation | `InstancedMesh` / `BatchedMesh` + impostor billboards at distance | MIT |
| Audio | Web Audio + three.js `PositionalAudio`, layered ambient beds | MIT |
| VR | WebXR (already present), keep the controller mapping | |
| Authoring | Blender (GPL; the output assets are not GPL-bound) | |
| Backend additions | Alembic (migrations), passlib/bcrypt + JWT or session cookies, `reportlab` or CSV for reports | MIT/BSD |

### Asset sources (each import gets a licence entry in `frontend/assets/ASSETS.md`)

| Source | What | Licence |
|---|---|---|
| Poly Haven | HDRI skies, ground/rock/plaster/metal textures, some models | CC0 |
| ambientCG | PBR textures (laterite soil, brick, corrugated iron, concrete) | CC0 |
| Quaternius, Kenney | Low-poly props, vegetation, base characters | CC0 |
| MakeHuman | Base human meshes, with the full range of skin tones and body types | CC0 output |
| Mixamo (Adobe account required) | Walk, run, idle, turn, sit and stand animations | Free use inside projects; raw files may not be redistributed, so they stay out of the public repo |
| Freesound | Ambient sound (birds, rain, market, traffic, wind) | Per file: CC0 / CC-BY only, with attribution recorded |
| Self-made in Blender | Rwanda-specific buildings, inert equipment models | Project-owned |

Sketchfab models are acceptable only when the licence is CC0 or CC-BY *and* recorded. No ripped game assets.

## 5. Target architecture

```
frontend/
  index.html                 (same UI shell, now loads src/main.js)
  src/
    main.js                  bootstrap, safety gate, mode router
    core/       loop.js, events.js, quality.js (Low/Med/High auto-detect), state.js
    render/     renderer.js, postfx.js, lighting.js, sky.js, weather.js, daynight.js
    assets/     assetManager.js (glTF/KTX2/Draco loaders, cache, progress), manifest.json
    world/      environmentManager.js, terrain.js, roads.js, vegetation.js, buildings.js,
                environments/<id>/environment.json  (data-driven, one folder per environment)
    characters/ characterFactory.js, animator.js (mixer, blending), brain.js (navmesh AI),
                roles: trainee, instructor, civilian, demonstrator
    player/     controller.js (first/third person, capsule collision), cameraManager.js
    interaction/ picker.js, highlight.js, labels.js (part labels, identification tags)
    equipment/  viewer.js (orbit, zoom, exploded view), parts.js, checklist.js
    audio/      audioManager.js (ambient beds, positional, range commands)
    input/      keyboard.js, mouse.js (pointer lock), gamepad.js, xr.js
    modes/      armoury.js, range.js, test.js, drills.js, fibua.js   ← existing behaviour, ported 1:1
    net/        api.js (existing TacAPI, plus auth)
    ui/         hud.js, panel.js, minimap.js
  public/assets/ models/, textures/, audio/, hdri/   (optimised outputs only)
  tests/smoke.mjs            (already written: must pass before and after every phase)
backend/app/
  api/        sessions.py (kept), auth.py, trainees.py, courses.py, equipment.py, reports.py
  models/     user, trainee, exercise (planned session), assignment, attempt (= today's
              training_sessions table, kept), environment, equipment_item, inspection, maintenance
  migrations/ (Alembic: first migration = the current schema, so tacsim.db is preserved)
dashboard/    becomes a small multi-page instructor app (sessions, trainees, assignments, reports)
```

Principles:
- **Environments are data.** A JSON manifest lists terrain, roads, building placements, vegetation rules, spawn points, ambient sounds and weather presets. Adding an environment means adding content, not code.
- **Modes do not know which environment they are in.** FIBUA asks the environment for cover, spawn and patrol points. The range asks it for a firing lane. That is how one scenario runs in Kigali-style or rural-style terrain.
- **Quality tiers.** Low (HD 620 class): shadows from one light only, no SSAO, 0.75 render scale, vegetation impostors from 40 m. Medium adds SMAA, bloom and denser grass. High adds CSM, N8AO and full-resolution rendering. Auto-detected, with a manual override.
- **Existing behaviour is preserved.** Every existing mode is ported first with identical behaviour, verified by `smoke.mjs`, and only then improved.

## 6. Rwanda-inspired environments: how they are built

### Method
1. **Terrain.** Generate heightfields procedurally (multi-octave noise + terrace and ridge shaping), tuned per region to match its *character*: steep rounded hills for Kigali, volcanic cones and slopes for Musanze, a shoreline for Rubavu, gentle plains for Nyagatare. Optionally, public coarse elevation data (Copernicus GLO-30 / SRTM, open licences) can guide general landform shape. **Building layouts, roads and settlements stay fictional.**
2. **Ground.** Splat-map shader blending red laterite soil, grass, terraced cultivation, tarmac and murram (unpaved) road, with slope-based rock.
3. **Roads.** Spline roads (tarmac with drainage channels, murram tracks, footpaths) cut into the terrain.
4. **Buildings.** A modular kit made in Blender: walls, roofs, windows and doors combined into many variants. Each placed building is one batched draw call. Interiors only where a mode needs them (FIBUA rooms).
5. **Vegetation.** Instanced, with LOD and impostors.
6. **Atmosphere.** Equatorial sun path (about 2°S: sunrise and sunset near 06:00 and 18:00, short twilight, high midday sun), morning mist in valleys, rainy-season storms, haze.

### Regional character kits (visual cues only, all fictional places)

| Environment | Terrain | Buildings | Vegetation and props | Sound |
|---|---|---|---|---|
| Kigali-style urban | Steep hills, valley roads | 2–6 storey concrete blocks, painted shopfronts, clay-brick houses with tile or iron roofs, paved roads with kerbs and street lights | Eucalyptus, jacaranda, ornamental palms; moto-taxis, minibuses | Traffic, motorbikes, birds |
| Musanze-style highland | Volcanic slopes, lava-stone walls, cool mist | Volcanic-stone and brick houses | Potato and pyrethrum fields, bamboo, eucalyptus; volcano skyline | Wind, birds, rain |
| Rubavu-style lakeside | Shoreline, beach, hills behind | Low-rise town, lakeside buildings, boats | Palms, fishing boats, water shader | Waves, wind, birds |
| Huye-style town | Rolling hills | Institutional brick buildings, residential streets | Large trees, lawns | Quiet town ambience |
| Nyagatare-style rural plain | Open savanna, low hills | Scattered homesteads, cattle enclosures | Acacia, grassland, maize; cattle | Wind, cattle, insects |
| Rural village | Terraced hillsides | Mud-brick and fired-brick houses, iron roofs, small trading centre | Banana groves, cassava, beans, tea | Children, roosters, radio |
| *Great Lakes highland (generic)* | Volcanic, forested ridges, lake views | Mixed rural settlements | Montane forest, banana, cassava | Rain, forest |

Every environment shows a permanent label: **"Simulated environment — fictional location, not a real site."**

### What will not be built
You asked for operations to look familiar, like real places in Rwanda or eastern DRC. The plan gives that regional look through terrain, building styles, vegetation, weather and sound. It will **not** reproduce specific real towns, villages, camps, border posts or security sites (in Rwanda or in eastern DRC) from maps or satellite imagery, and will not model real military positions. Eastern DRC is an active conflict area: a faithful copy of a real populated place, used in a combat scenario, works as rehearsal material against real communities. That is outside what this project should be. It also matches your own brief: fictional, clearly labelled, no invented sensitive data. A "Great Lakes highland" kit covers the landscape type of the wider region without pointing at a real place.

## 7. Characters

- **As built (Phase 4, first part):** Quaternius CC0 base bodies and animation library instead of MakeHuman and Mixamo (no account needed); clothing is painted in a shader for now. The plan below remains the direction for later work.
- **Base meshes:** MakeHuman (CC0), with East African body proportions and skin tones, several faces, cleaned in Blender. Target 8k–15k triangles, plus an LOD at 2k.
- **Clothing kits:** trainee (generic training uniform, no real unit insignia), instructor (distinct uniform colour or vest), civilians (kitenge and imishanana-inspired fabrics, shirts and trousers, school uniforms, market vendors, moto drivers), demonstrator.
- **Animation:** Mixamo clips retargeted to one shared skeleton: idle variants, walk, run, crouch walk, turn in place, look around, sit down, sit idle, stand up, point and gesture. `AnimationMixer` with crossfades, speed-matched locomotion (no foot sliding) and a head look-at.
- **Behaviour:** navmesh walking, civilian routines (market, walking routes, sitting at benches), instructor follow-and-observe, and FIBUA enemy and teammate logic rebuilt on the navmesh (current timings kept as defaults).
- **Collision:** capsules. **Identification:** look at a character and press a key to see role, name tag and status.
- **Budget (Low tier):** about 20 animated characters on screen, with animation throttled for distant ones.

## 8. Educational equipment

- **As built (Phase 5, first part):** models are generated in code (`frontend/src/equipment/models.js`) rather than in Blender, so the repository stays free of large binaries; the named-group structure is the same, so glTF models can replace them later.
- Separate **Equipment viewer** mode: orbit, zoom, exploded view, clickable parts with labels and descriptions, a safety panel and an **INERT TRAINING MODEL** marker on every model.
- Models built in Blender as inert training replicas, about 20k–40k triangles, PBR (parkerised metal, wood, polymer), with named nodes per part. Part names in the glTF drive the existing disassembly sequence, so the drill data stays the source of truth.
- Inventory, inspection checklists and maintenance records stored in the backend, editable by instructors.
- Procedures: the AK-47 sequence stays as it is now. All other weapons remain **marked placeholder** until you supply an approved manual. No procedures will be invented.

## 9. Instructor platform (backend)

New tables (Alembic migrations; existing data kept): `users` (role: instructor | trainee), `trainees`, `exercises` (planned session: environment, modes, date, time of day, weather), `assignments`, `attempts` (the existing `training_sessions` table, gaining nullable `trainee_id` / `exercise_id`), `equipment_items`, `inspections`, `maintenance_records`.

Features: login, role-based permissions (trainees see only their own results), create a session → pick environment → assign trainees and activities → live participation view → history → per-trainee and per-session reports (CSV and PDF). CORS is locked down and secrets live in `.env`.

## 10. Roadmap and effort

Effort assumes one developer (me) with your review. **Art is the long pole.** Times are rough.

| Phase | Deliverable | Effort | Main risk |
|---|---|---|---|
| 2a Foundation | Vite + current three.js, client split into modules, all modes ported 1:1, smoke test green, mouse-look + pointer lock | 3–5 days | Behaviour drift; mitigated by the smoke test |
| 2b Visual foundation | Colour management, PBR + HDRI lighting, shadows, sky, day/night, fog, quality tiers, asset manager with loading screen, FPS meter | 4–6 days | HD 620 frame rate |
| 3 Environments | Terrain + splat shader + roads + building kit + vegetation, then the **first environment (rural hillside village) fully finished** and FIBUA moved into it. The other environments follow one at a time | 2–3 weeks for the first, 1–2 weeks each after | Asset authoring time |
| 4 Characters | Rigged people, animation, navmesh AI, civilians, identification | 2–3 weeks | Retargeting quality |
| 5 Equipment | Viewer, inert models, labels, checklists, inventory, maintenance | 2–3 weeks (model-dependent) | Approved documentation |
| 6 Instructor platform | Auth, roles, exercises, assignments, reports, new dashboard | 2–3 weeks | Data migration; mitigated by Alembic + backup |
| 7 Optimisation and testing | Performance budgets on the HD 620, mobile check, VR check, persistence tests, usability | Continuous, plus 1 week final | |

### Performance budget (Low tier, HD 620, 1080p display)
- 30 fps minimum, 60 fps target in Armoury, Range and Equipment
- ≤ 250 draw calls **in total, including the shadow pass** (decided 2026-12-14), ≤ 500k visible triangles
- Automated test thresholds (`frontend/tests/perf.mjs`): median frame time ≤ 20 ms, 90th percentile ≤ 33.4 ms, start-up ≤ 8 s, built trainer ≤ 12 MB
- ≤ 300 MB GPU memory (KTX2 makes this feasible)
- ≤ 60 MB download per environment, cached after first load
- Loading under 15 s on the local network

#### Note: what the draw-call number includes (checked 2026-12-14)

The performance meter and `frontend/tests/perf.mjs` read `renderer.info.render.calls`. In three.js r187 that counter is
reset at the start of each `renderer.render()` call, and the sun's shadow map is drawn inside the same call
(`shadowMap.render()`, every frame, because `shadowMap.autoUpdate` stays `true`). Every shadow-casting object that
falls inside the shadow camera is drawn once more for the shadow map. **The number is therefore main pass + shadow
pass.** The budget above was written without saying which one it means.

Measured split (Low tier, village, 1280×720, one frame; draw counts do not depend on machine load):

| Scene | Total (meter) | Main pass | Shadow pass |
|---|---|---|---|
| Armoury | 485 | 303 | 182 |
| Standing targets | 274 | 195 | 79 |
| Bench drill | 249 | 179 | 70 |
| FIBUA, moving | 423 | 277 | 146 |

Even the main pass alone is over 250 in the Armoury and FIBUA. Where the draws come from:
- **Village:** 116–135 main-pass draws from instanced batches (`env-village`), plus 13–14 in the shadow pass.
- **Armoury rack:** each weapon is drawn as separate part meshes, so the drills can move single parts. That makes about 130 main draws, and the same again for the shadow map.
- **FIBUA people:** the eye and eyebrow meshes cast shadows (about 36 shadow draws), although the shadow they add cannot be seen at shadow-map resolution.

**Decision (2026-12-14):** 250 is the total, shadow pass included (also stated in master specification Part A §19).
The budget is unchanged; the scenes over it are listed as failing, and the work to bring them under is in the
optimisation list of [perf/README.md](perf/README.md).

#### Phase 0 baseline (2026-12-14)

Official, 1280×720, Low tier, HD 620, uncapped, resolution held at 100%, three valid runs that agree:

| Scene | Median frame time | Worst p90 | Draw calls | Triangles |
|---|---|---|---|---|
| Armoury | 14.6 ms | 29.0 ms | **485** (over) | 203k |
| Standing targets | 13.3 ms | 18.6 ms | **275** (over) | 187k |
| Moving targets | 12.9 ms | 17.2 ms | **275** (over) | 186k |
| Bench drill | 14.4 ms | 29.6 ms | 249 | 185k |
| FIBUA, moving | 16.0 ms | 33.3 ms | **415** (over) | 427k |
| Equipment viewer | 4.1 ms | 5.6 ms | 45 | 5k |

Start-up 9.8 s (over the 8 s budget); built trainer 10.4 MB; GPU memory steady over a long session. 1920×1080 is
indicative only (24.8–41.4 ms median in the 3D scenes, over budget). The 1080p display target above is therefore not
met at full resolution by the Low tier today.

## 11. Decisions needed before I start

1. **Engine:** approve staying on three.js and upgrading r128 to the current version, with Vite and ES modules (the client gets split into modules; behaviour stays the same).
2. **Backend:** approve adding Alembic, users/roles/auth and the new tables (existing results kept).
3. **First environment:** which one to finish first. Recommendation: rural hillside village, because it reuses best for FIBUA and shows Rwandan character most strongly.
4. **Assets:** OK to use the CC0 sources listed above. Mixamo needs an Adobe account owned by you; I can't create accounts.
5. **Hardware:** is there any instructor PC with a dedicated GPU? If so, I will tune the High tier for it.
6. **Realism boundary:** confirm the approach in section 6: regional look, fictional places, no copies of real locations.

## 12. Expansion decisions (approved 2026-12-14)

The expansion into operations, environments and soldier life is planned in [EXPANSION_PLAN.md](EXPANSION_PLAN.md).
Approved: Phase 0 (a reliable performance baseline) comes first; environment order rural → mountain → savannah →
jungle → urban → desert, each a genuine 3D environment; fictional locations with generic uniforms and equipment
(RDF-inspired, public information only); general public safety and humanitarian guidance, unverified procedures
marked as placeholders; simulated soldier identities only; every existing feature kept. No commits without review.

## 13. Foundation architecture (expansion Phase 1, 2026-12-14)

- **Permissions.** `backend/app/services/permissions.py` holds the permission strings and the built-in roles.
  Endpoints use `Depends(require("<permission>"))`, which returns an `Access` object that says which departments
  the caller may touch (`None` = all). Roles are rows in `roles` / `role_permissions`; `users.role` holds the role
  key. New modules add their permissions to `PERMISSIONS` and grant them in a migration.
- **Audit.** `services/audit.record()` adds the audit row to the same transaction as the change, so a refused or
  rolled-back change leaves no entry. Snapshots drop secrets and store only changed fields for updates.
- **Events.** `services/events.publish()` stores a `DomainEvent` in the same transaction; after commit, in-process
  subscribers (`events.subscribe(prefix, fn)`) receive it. Polling `/api/events?since_id=` gives live views. A later
  phase can add a push channel (WebSocket or server-sent events) on top without changing publishers.
- **Simulation state.** `frontend/src/sim/simulation.js` advances in fixed 0.1 s steps with named seeded random
  streams, plain-JSON state and an event log. Environment, weather and scenario systems (Phases 3–5) are written
  as systems on it, so the same seed and inputs give the same exercise on every machine and frame rate.
- **Behaviour changes.** `own_trainee` now returns the linked trainee record for an account of any role (before:
  trainee accounts only), so an account moved to another role still sees its own results. The dashboard title is
  "TacSim Dashboard" (was "TacSim Instructor Dashboard"). A failed login is audited with the account name only when
  the account exists.
- **Known limits.** Exercises and accounts are not department-limited. The audit and event logs have no retention
  policy yet. Migration 0003 rebuilds the users, trainees and equipment_items tables (SQLite batch mode); this is safe
  because SQLite foreign-key enforcement is off in TacSim. If it is ever turned on, migrations that rebuild a
  referenced table must turn it off first, or login sessions and trainee links would be lost.
- **Python.** Runs on 3.13 (the project venv) and 3.11 (tested in a separate venv). No 3.12+ syntax.

## 14. Records layer and training (expansion Phase 2, 2026-12-14)

- **Declarative records.** `app/services/resources.py`: a `Resource` names a model, its read and manage permissions,
  its fields (kind, label, limits, choices, references) and its department: a column (`dept`) or through a parent
  (`via`, e.g. an enrollment belongs to the trainee's department). `mount()` creates list (search, exact filters on
  any column, paging), get, create, edit and optional delete under `/api/r/<name>`; input is validated by a Pydantic
  model built from the fields (unknown fields refused); references are checked; every write is audited with the
  department and publishes an event, in the same transaction. Hooks (`validate`, `after`) hold record rules such as
  double-booking. `/api/meta/resources` returns the declarations the caller may read, and `dashboard/records.js`
  builds tables, filters and forms from them. Workflows that are more than editing a record have their own endpoints.
- **Assessment engine.** `app/services/assessment.py` is pure and deterministic. Criterion sources: manual (0..max),
  trainer (a measured value from a stored trainer result against a target), attendance (from attendance records),
  scenario (objective outcome 0..1). Weighted total; critical criteria fail the result below their minimum; a
  safety breach fails a scenario run. Every criterion's evidence is stored with the record. Missing evidence raises
  `NotAssessed` and nothing is recorded.
- **Independent authorisation.** Assessment records and scenario runs are reviewed by someone other than the person
  who recorded them; scenarios are approved by someone other than their author. Certificates need an approved,
  passing record.
- **Trainer link.** Launching an approved scenario opens an exercise (`exercises.scenario_id`) for its assigned
  trainees; `/api/exercises/active` adds a `briefing` only for such exercises (the response for other exercises is
  unchanged), and the trainer shows it.
- **Department scope.** `training.read`, `training.manage`, `assessments.record`, `assessments.approve` can be
  department-limited. Scenarios, courses and facilities carry a department; enrollment, attendance, records,
  certificates, competencies, assignments and runs follow the trainee's department; sessions and assessment
  templates follow the course's.
- **Known limits.** Department scope is not applied to records referenced from a form (a department-limited user
  can pick any course in a picker list it may read). Scenario runs are recorded by instructors; the trainer does
  not yet capture them itself.

## 15. Environment engine (expansion Phase 3, 2026-12-14)

- **Interface.** `defineEnvironment({ info, profile, build(ctx) })`. `build` returns the 3D group and uses the context
  to declare `setHeight(fn)`, `setSurface(fn)`, `colliders.circle/box`, `zone({...})`, `water({...})`,
  `interaction({...})` and `custom` state. Every environment answers the same queries: `height`, `surface`,
  `walkable`, `collide`, `waterAt/waterDepth`, `nearestInteraction`, `interact`, `findPath`, `save`, `restore`,
  `describe`.
- **Memory.** `loadEnvironment(id)` unloads the current environment first (`disposeTree`; resources registered with
  `keep()` stay, such as shared building materials and character geometry). Only one environment is in memory.
- **Collision.** `Colliders` keeps circles and rotated boxes in an 8 m spatial hash; `resolve` pushes a body out
  (sliding along walls); `segmentClear` tests a straight line.
- **Navigation.** `NavGrid` is built on first use from the environment's ground heights (sampled once per cell
  corner), obstacles, danger and no-go zones and deep water. A* with 8 neighbours, no corner cutting, ties broken
  by cell index (deterministic), line-of-sight smoothing. Water level changes invalidate the grid.
- **Profiles.** `profile.lighting` (sky turbidity, Rayleigh, Mie, haze tint, fog distance scale, ground light),
  `profile.ambience` (sound profile name), `profile.weather` (allowed presets), `profile.climate` (day and night
  temperature, humidity, default surface; read by Phase 5), `profile.nav` (bounds, cell, maximum slope, body radius).
- **Pure parts.** `spatial.js`, `navgrid.js` and `zones.js` have no three.js dependency and are unit-tested in Node.
- **Not yet.** Engine state is not stored in the Simulation core; Phase 5 connects weather, time and water to it.

- **Additions (2026-12-14, second pass against the Phase 3 list).** Reusable road networks (`world/roads.js`:
  distance, road under a point, terrain cut, mask painting, terrain-draped ribbons, walking routes, junctions);
  modular building components in `world/buildings.js` (`wall` with door and window openings, `slab`, `shell` with
  storeys, interior partitions and a flat roof, `addWalls`) whose walls are separate colliders, so interiors can be
  walked into; spatial queries (`env.query(x, z, r)`, `nearestObstacle`, `roadAt`); positional sound sources
  (`ctx.sound`, louder as the listener approaches; stopped and disconnected on unload); lamps (`ctx.lamp`, switched
  on by Phase 5); per-frame update hooks (`ctx.onUpdate`, dropped if they throw); staged builds (a `function*` build
  yields stage labels and `loadEnvironmentAsync` redraws the progress bar between them); a failed build leaves
  nothing loaded and the trainer falls back to the plain ground with a message. The asset manager records every
  failed load, shows a notice, offers `loadOrPlaceholder` (a labelled grey stand-in) and `release(url)`; a missing
  texture file becomes a flat neutral texel instead of black.
- **Shadows.** Unchanged from Phase 0: shadow-map size and range per tier, a shadow box that follows the camera,
  instanced vegetation split into cells so the shadow pass skips cells outside it, small plants never cast shadows.

## 16. Environment expansion (expansion Phase 4, 2026-12-14)

Three new environments on the Phase 3 engine, each with its own terrain shape, surfaces, vegetation, buildings,
water, sound and lighting profile (not the village recoloured):

| Environment | Terrain | Built content | Water | Sound | Surfaces |
|---|---|---|---|---|---|
| Rainforest valley (`jungle`) | Ridged hills, stream valley, flat camp clearing | Emergent trees with buttresses, mid canopy, tree ferns, shrubs, vines, ground ferns, fallen logs, boulders; footbridge (walkable deck); camp with an enterable timber hut, store, shade shelter, water tank, briefing board | Stream (level -0.3 m, range -1.2 to +2.5 m) | Jungle profile (birds, insects, crickets) and stream sources | forest_floor, mud, path, soil, rock, timber, water |
| District town (`urban`) | Flat town in a ring of hills | Street grid (asphalt and pavement ribbons), district office (2 storeys) and health centre with walkable interiors, school, market hall, 20 shops, 16 apartment blocks, park and square, fountain, bus shelters, parking with 42 generic cars, 196 streetlights, street trees | Fountain pool | Urban hum, market, fountain, generator | asphalt, pavement, paving, grass, concrete, rock |
| Arid basin waystation (`desert`) | Gravel plain, dune field, sandstone mesas, wadi | Walled compound with enterable adobe buildings, well, water tower, shade shelters, tents, generator, acacias, palms, dry shrubs and grass, boulders; drifting dust particles | Wadi, kept below its bed (Phase 5 flash floods) | Desert gusts, wind sources, generator | gravel, sand, silt, rock |

- **Terrain material.** `paletteMaterial` (five layers mixed by the splat weights). A photo texture adds only
  brightness detail, divided by its own average (smallest mip level), so layers keep their palette colour.
- **Selection.** The environment list is built from the engine; **Environments…** opens a dialog with a card per
  environment (preview image from `public/previews/<id>.jpg`, description, climate, size, features, note) and a
  load button. Loading shows staged progress; switching unloads the previous environment.
- **Future environments.** Mountain, forest, savannah, agricultural, wetland and camp environments use the same
  interface: one module exporting `info`, `profile`, `spawn` and `build(ctx)`, registered in `environmentManager.js`.
- **Measured (Low tier, 1280×720, HD 620, explore, full turn):** jungle 115 draws / 493k triangles; urban and desert
  well inside both budgets (see `tests/environments.mjs` output in the completion matrix). The jungle is close to the
  triangle limit: the first thing to reduce in Phase 14 if Medium/High add detail.
- **Known limits.** Vegetation in new environments is built from code (cards and simple geometry), not scanned
  assets. The village keeps its original rural profile. People in new environments still use the village's
  civilian clothes (roles and uniforms are Phase 7).

## 17. Environmental simulation (expansion Phase 5, 2026-12-14)

- **Model.** `frontend/src/sim/environmentSim.js` runs on the Phase 1 Simulation core with 1 s steps of simulated
  time and seeded streams. Systems in order: clock (day counter, hours), weather (preset blend `from → to` with
  progress `t`, variable mode with a seeded Markov chain limited to the environment's allowed weather, gusts and
  wind direction), air (temperature curve between the climate's night and day values, minus cloud and rain cooling;
  humidity), ground (wetting from rain in mm/h, drying from sun, warmth and wind; puddles and mud from wetness),
  water (each water body with `runoff: { k, tau, bank }` stores rain and drains with time constant `tau`; level =
  base + k × stored rain; above `bank` it floods), derived (visibility from fog, dust and rain; threshold events).
- **Effects on the simulation, not only the picture.** Water levels move the engine's water bodies, so deep water
  blocks walking and the navigation grid (rebuilt when a level has moved more than 0.25 m). `movementFactor`
  (surface, mud on soft ground, puddles on hard ground, wading depth, darkness without a lamp, strong wind, low
  visibility) sets the Explore walking pace and is the pace function Phase 7 characters use. Wetness darkens and
  glosses every terrain (village shader included).
- **Trainer.** `world/conditions.js` creates a simulation for each loaded environment (start time and weather carried
  over), drives the clock in Live mode (Speed list: 1 s = 1 s, 1 min, 10 min), keeps the Weather list's immediate
  behaviour (so exercises and tests see the preset at once), adds Storm, Dust haze and Variable, blends sky, fog,
  haze and rain during changes (`setWeatherMix`), shows a Conditions panel (readout, last events, Save and Restore
  per environment in localStorage, autosave every 20 s and on leaving the page) and logs events in Explore.
- **Night lighting.** `render/nightLights.js`: a fixed pool of point lights (Low 4, Medium 8, High 12) moved twice a
  second to the lamps nearest the camera, plus the emissive lamp material. No shadows from point lights. Only
  created when the environment registers lamps (village: none, so the Phase 0 measurements still apply).
- **Backend.** Exercise and scenario environment and weather lists accept the new environments and weathers
  (`jungle`, `urban`, `desert`; `storm`, `dust`, `variable`); no schema change (the columns are text).
- **Known limits.** Conditions are saved in the browser, not on the server; environmental events are not sent to
  the server event log yet (Phase 11 connects them). The sun follows the simulated day of year, but seasons do not
  change rainfall. Rain is drawn the same in rain and storm (the storm differs in fog, light, wind and sound level).

## 18. Personnel and institutional life (expansion Phase 6, 2026-12-14)

- **Records.** `models/personnel.py` and migration 0005 add eleven tables: personnel, schedule entries, personnel
  attendance, accommodation, meal records, welfare records, medical status, fitness assessments, exercise records,
  facility services and personnel change requests. All are declared resources (`api/personnel.py`), so the generic
  list/search/filter/form views, department scoping (through the person), validation and audit come from the
  Phase 2 record layer; no second record system was built. Existing tables are not changed; facilities gain the
  kinds barracks, quarters, dining, medical, washroom, storage, office and recreation (text column, no migration needed).
- **Rules in hooks.** Schedule: no overlap for one person, duty ≤ 12 h, ≥ 8 h rest between duties, inactive people
  cannot be scheduled. Attendance for an entry closes it. Accommodation: barracks/quarters only, capacity, one bed
  per person, one person per bed. Meals at dining or field facilities. Fitness results are scored by
  `services/fitness.py` (linear between a zero and a full mark per event, mean of the events done, at least two;
  the per-event explanation is stored); typed scores are refused by the form model.
- **Approvals.** Department, status, grade and position are locked on the profile; `POST /api/personnel/{id}/changes`
  records a request, and `approve`/`reject` (permission `personnel.approve`) must come from someone else, who must
  also have access to the new department. Both the decision and the profile change are audited.
- **Protected information.** Welfare and medical records are separate resources with their own permissions
  (`welfare.read/manage`, `medical.read/manage`); the profile holds no medical or welfare fields. Summaries show the
  medical category (needed for readiness planning) to anyone with `personnel.read`, and restrictions and notes only
  with `medical.read`. Built-in grants: admin all; instructor personnel and welfare; auditor `personnel.read`;
  medical officer `personnel.read` and medical (description updated by 0005).
- **Views.** `GET /api/personnel/roster?at=` (availability from status and the schedule), `/personnel/{id}/week`,
  `/personnel/{id}/summary` (Phase 2 training history and certificates through the linked trainee),
  `/personnel/readiness` (counts, with the stated rule: ready = active and medically fit). Dashboard:
  `dashboard/personnel.js` adds Roster, Readiness and Person views, "Request change", approve/reject and
  "Add to personnel schedules" on course sessions; `training.js` shares its dialog and post helpers via `Records`.
- **Known limits.** Personnel do not yet appear in the 3D environments (Phase 7 gives characters roles and
  schedules). No recurring roster templates or automatic roster generation. Readiness is a count, not a forecast.

## 19. Characters and interaction (expansion Phase 7, 2026-12-14)

- **Module.** `frontend/src/characters/population.js` holds the character system; `world/villagers.js` keeps its
  earlier exports (`populate`, `updateVillagers`, `villagers`) and delegates, so main.js and the smoke test are
  unchanged. Characters are the existing rigged people (`characters/characters.js`: shared bodies and clips, colour
  zones for clothing, per-person mixer with distance-based update rate).
- **Configuration.** `CATEGORIES` gives each role its clothing colours, walking and running speeds, daily schedule
  (hour ranges → activity) and the place kinds its work uses; `MIX` gives each environment's share of roles;
  `LIMITS` the population per tier (10/16/24, unchanged from the villagers). Names are generated, fictional.
- **Places.** Built when the population is created: work and social spots from the environment's `life` data,
  interaction points, facility, training, settlement and public-space zone centres moved to the nearest walkable
  cell, walking routes, and each character's home (its spawn point). Places have capacities; a character picks
  a free one among the four nearest of the kinds its activity accepts.
- **Behaviour.** Each frame: at most two queued A* searches (engine `findPath`, smoothed with the collider test);
  for each character, the schedule activity for the simulated hour (shifted per person by up to ±40 min), with heavy
  rain or dust turning outdoor activities into shelter; path following with turning rate, turn-on-the-spot,
  acceleration, stopping distance, conditions pace and slope; separation from people and the trainee; engine
  collision; stuck detection with up to three re-plans; arrival tasks (work, lift, sit, talk, interact, sleep).
  Sleeping characters are hidden until their schedule wakes them.
- **Interaction.** Characters use read-only interaction points through `env.interact(id, characterId)` (so events
  name the character) and inspect stateful ones without changing them. In Explore the nearest character within
  2 m gets a "Talk" prompt; talking turns the character to the trainee and it states its activity, until when,
  and what it does next. Activity log: `population.log`; events: `onPopulation(fn)`.
- **Performance.** Distant characters (> 140 m) are one instanced capsule mesh with per-instance shirt colour and
  are stepped every 0.25 s; shadows only for the nearest 4/6/8 people within 25 m (the shadow pass doubles a skinned
  person's cost: 10 people in the jungle camp cost 41 draws and 58k triangles with all shadows on); the
  navigation grid is built when the population is created. On unload the engine disposes the people with the
  environment group and the population is forgotten.
- **Known limits.** Characters are not yet linked to Phase 6 personnel records (Phase 13 integration). Clothing is
  colour zones on one body mesh, not separate garments. No doors open for characters (interiors are reached
  through open doorways only). Crowds are small by design (the HD 620 budget).

## 20. Equipment, assets and logistics (expansion Phase 8, 2026-12-15)

- **Records.** `models/logistics.py`, migration 0006: warehouses, storage locations, stock items, stock levels,
  stock movements, suppliers, requisitions, purchase orders, deliveries, vehicles, fuel records, vehicle trips,
  maintenance plans, repair requests, service records, asset assignments. Declared resources in `api/logistics.py`
  (Logistics module in the dashboard). Records that belong to an equipment item or a vehicle, and deliveries, copy
  the department when created so department-limited access works without joins.
- **Assets are the Phase 1 equipment items.** Category, condition and storage location were added as columns
  (no rebuild; existing rows get the defaults; `ItemIn`/`ItemOut` gained optional fields, so earlier clients and
  tests are unchanged). Availability is derived (status, open out-of-service repairs, open assignment).
- **Stock.** `services/stock.py` posts movements to levels (receipt +to, issue −from, transfer, return +to,
  adjustment ±to), refuses negative stock, decides which adjustments are important (value ≥ 200 or ≥ 20 units)
  and forecasts (net 30-day use, days of cover, stock-out date, reorder when at/below minimum or cover < lead
  time + 7 days). Levels are never edited directly; movements are never edited or deleted.
- **Procurement.** Requisition workflow with independent approval and a reason for rejection; ordering creates a
  numbered purchase order; deliveries post receipts and close the requisition when complete.
- **Maintenance.** Plans and repairs target exactly one equipment item or vehicle. Completing either writes a
  service record with its cost (and a Phase 1 maintenance note for equipment); out-of-service repairs set the
  asset to in repair / in maintenance and release it when the last such repair closes or is cancelled.
- **Vehicles.** Trips on a small fictional site map (`SITE`, km coordinates): distance = straight line × 1.3,
  arrival suggested at 40 km/h; no double booking of vehicle or driver; positions interpolated by time.
- **Known limits.** Unit costs have no currency (fictional institution). Forecasts are a moving average, not a
  seasonal model. Vehicles move only on the dashboard map, not in the 3D environments. Suppliers are shared by all
  departments.

## 21. Engineering, medical and emergency coordination (expansion Phase 9, 2026-12-15)

- **Records.** `models/support.py`, migration 0007 (13 new tables; no existing table changed). Declared resources
  and workflows in `api/support.py`: Engineering, Medical and Emergency modules in the dashboard (`support.js`).
  Child records copy the department of their parent (asset, person, incident) and check access to it.
- **Rules are deterministic and explained** (`services/support.py`): inspection checklists per kind rated 0-3
  (mean score, condition bands, failed critical check → critical and closed); reading limits per metric (warning,
  alarm); situation level from points for affected, displaced, injured, damaged infrastructure (essential kinds or
  critical condition count more) and access (≤ 2 level 1, ≤ 5 level 2, ≤ 9 level 3, else 4). The explanation is
  stored with each inspection and situation report.
- **Reuse instead of copies.** Work-order materials and emergency stock are Phase 8 issues through
  `create_movement` (so stock never goes negative and the movement history is complete); ambulance and emergency
  transport are Phase 8 trips through the same booking rules (`_trip_rules`); medical cover reads the Phase 6
  schedule; facilities are the Phase 2 facilities. Equipment committed to an incident is reported as "deployed" by
  the Phase 8 availability function.
- **Privacy.** Medical incident records need `medical.read`. Other staff report through a separate endpoint that
  returns only an acknowledgement; the audit summary has kind and severity, never the description; summaries are
  counts. Staff forms are in the Personnel module because accounts without medical or engineering access do not see
  those modules.
- **Emergency coordinator** is a new built-in role inserted by 0007 (skipped if a custom role already uses the key).
- **Known limits.** Incidents are not drawn in the 3D environments. Situation levels use fixed educational
  thresholds, not an official scale. Medical cover adds shift hours (overlapping shifts can look like full cover).
  Shelters are not linked to personnel accommodation.

## 22. Peace support and humanitarian assistance (expansion Phase 10, 2026-12-15)

- **Records.** `models/humanitarian.py`, migration 0008 (12 new tables; no existing table changed; two stock
  categories, hygiene and shelter, added to the choice list only). Declared resources and workflows in
  `api/humanitarian.py`; dashboard in `humanitarian.js`.
- **Rules** (`services/humanitarian.py`): needs priority from sector severities; public message guidance from
  regular-expression rules with fixed deductions; teaching planning figures; lesson checks. All return explanations.
- **Exercise simulator.** State is a JSON document on `humanitarian_exercises`; `new_state(template, seed)` jitters
  populations and illness rates with `random.Random(f"{template}:{seed}")`, so a seed always gives the same
  exercise. Each step validates stock, truck capacity (with access cost) and medical teams before anything changes,
  applies partner deliveries and records coverage and waste per site. `evaluate()` turns the log into six objective
  fractions that the existing assessment engine scores (critical objectives: needs met, ethics). Linking to an
  approved scenario records a `ScenarioRun` (source `simulation`) for the Phase 2 review workflow.
- **Reuse.** Distributions and medical assistance use Phase 8 stock movements and Phase 9 medical requests;
  evacuations use Phase 9 shelters and the trip booking shared with ambulances; households live in Phase 9 shelters.
- **Dashboard.** `Records.modules()` now also lists view-only modules whose views are marked `always`, so the
  Learning module appears for every account (trainees included). The Phase 1 dashboard check was updated to expect it.
- **Known limits.** Not drawn in the 3D environments. Guidance rules are English keyword rules and can miss or
  over-flag wording; they support, not replace, human review. Simulator figures are teaching values.

## 23. Communications and institutional coordination (expansion Phase 11, 2026-12-15)

- **Records.** `models/comms.py`, migration 0009 (10 new tables; no existing table changed). Endpoints in
  `api/comms.py`; delivery, device state and notification rules in `services/comms.py`; dashboard in `comms.js`.
- **Delivery model.** A message has one `message_deliveries` row per recipient. `deliver()` looks at the recipient's
  simulated `comm_status`: online → delivered now; degraded → queued with `deliver_after`; offline → queued with no
  time. `process()` delivers due rows whenever an inbox, summary or status view is read; `set_state(online)` delivers
  everything queued and logs "recovered". There is no background worker, so delivery happens on the next read: this
  is enough for training and keeps the server single-process.
- **Notifications.** Pull-based: each account has a cursor into `domain_events`; `refresh_notifications()` reads new
  events, applies the fixed `RULES` (event type → permission) and the department in the event payload (added to the
  payload by `audit.record`), skips the account's own events and stores at most one notification per event. Direct
  notifications (task assigned, returned, report closed) are written by the endpoints.
- **Privacy.** `audit.record(..., protect=True)` keeps field names but writes "(protected)" for changed values, in the
  audit log and in the published event. `Resource(private=True)` turns this on for a record type. Message bodies are
  readable only through the conversation endpoint, by participants who have received the message.
- **Dashboard.** `Comms.start()` runs at login: a 15 s poll of `/api/comms/summary` drives the inbox badge, the device
  tag and the alert bar. The module is view-only (`always` views), so every account has it; the status view needs
  `comms.monitor`.
- **Known limits.** Polling rather than push; no attachments; no message deletion (records are kept for audit);
  incident report and task codes are sequential per database; communications are not represented in the 3D world.

## 24. AI and analytics (expansion Phase 12, 2026-12-15)

- **Layers.** `services/analytics.py` (deterministic: counts, means, least-squares trend, moving-average demand with
  a normal-approximation interval, mean interval between events, robust z-scores) → `api/analytics.py` (permission
  per source, report assembly, review) → `services/ai.py` (optional text only). The layers share data one way: the AI
  layer reads findings and never writes figures back.
- **Finding contract.** `finding(key, title, kind, figures, sources, method, assumptions, confidence, limitations,
  review)`; `kind` is calculation, estimate or suggestion. Confidence for estimates comes from data volume and
  variation (never "high"); "insufficient" carries no figure.
- **AI drafting.** `anthropic.AsyncAnthropic().beta.messages.create(model=settings.ai_model, thinking adaptive,
  output_config.effort, fallbacks="default" with the server-side-fallback beta)`. The system prompt forbids new
  numbers, names, dates or causes and asks for a "For human review" section. `ai.strip()` removes trainee, item,
  asset and group names before sending; `ai.verify()` lists numbers in the text that are not in the findings
  (allowing 0-2 decimal rounding, thousands separators, 0-10 and the dates of the findings).
- **Configuration.** `TACSIM_AI_ENABLED` (default false), `TACSIM_AI_MODEL` (default `claude-opus-5-5`),
  `TACSIM_AI_EFFORT` (default `medium`), `TACSIM_AI_TIMEOUT_S`. Install `requirements-ai.txt`. Credentials: the
  SDK's own lookup (`ant auth login` profile, or `ANTHROPIC_API_KEY` in the server environment; never in the
  repository). With it off the platform is unchanged and reports are deterministic.
- **Dashboard.** `analytics.js`: Analytics module, shown when any source permission or report permission is held
  (`records.js` views may now list several permissions). Tables only; charts are for Phase 13.
- **Known limits.** Estimates are simple statistics on short histories and know nothing of planned activity;
  keyword matching for course recommendations is crude; a real AI call has not been made in testing (no credentials
  in this environment); report text is plain text without export.

## 25. Dashboard and platform integration (expansion Phase 13, 2026-12-15)

- **Overview API.** `api/overview.py`: `GET /api/overview?department_id=` returns sections `{key, title, module,
  stats, chart{title, points}, table{columns, rows}, empty}`. Each section is built only when its read permission is
  held, through `narrow(access, ids)`, which intersects the account's scope with the chosen department subtree.
  `GET /api/overview.csv` is the same data flattened.
- **Map.** `GET /api/map`: fixed fictional site points (training environments mapped to sites) with the records
  placed at them, one layer per permission; vehicle positions come from the Phase 8 trip simulation. Warehouses and
  facilities gain an optional `site` (0011); records without one are listed as unplaced.
- **Activity, search, preferences.** `GET /api/activity` (audit entries, scoped); `GET /api/search?q=` (every
  registered record type with search fields, using the same `scope()` as its list); `GET|PUT
  /api/preferences/{dashboard|theme}` (validated JSON in `user_preferences`, one row per account and key).
- **Exports.** `GET /api/r/{name}/export.csv` reuses the list filter (`filtered()` in `services/resources.py`),
  caps at 5000 rows, prefixes cells starting with `= + - @` to stop spreadsheet formulas, writes `records.exported`
  to the audit log and refuses record types marked private. `GET /api/analysis-reports/{id}/download` gives Markdown.
- **Concurrency.** The dashboard polls several endpoints at once; first-time rows (notification cursor, announcement
  read marks, generated notifications) are written with `INSERT … ON CONFLICT DO NOTHING` (`comms.insert_ignore`,
  SQLite and PostgreSQL).
- **Dashboard.** `overview.js`: widgets, charts (SVG, one series colour `--series-1` validated on both theme
  surfaces, table view for each), map, activity, customise, live refresh, header search, theme. `app.js`: loading
  bar and network-error message inside `api()`; Overview is the landing tab. `style.css` is now driven by CSS
  variables (`:root` dark, `[data-theme=light]`).
- **Known limits.** The map is schematic (fixed fictional points, no GIS); live refresh is polling, not push; the
  3D trainer is linked through exercises (environment, weather, time, activities, briefing) only; personnel records
  are not represented by 3D characters, and incident and humanitarian exercises are not played inside the 3D scene.

## 26. Optimisation and final QA (expansion Phase 14, 2026-12-15)

- **Merging by material.** `frontend/src/render/merge.js` `mergeByMaterial(root, {keepSource})` bakes each visible,
  opaque mesh's world transform into one geometry per material (position, normal, uv; vertex colours kept when the
  material uses them) and returns a group with the root's transform and `userData`. Used for the armoury rack (each
  racked weapon: one mesh per material, part model only when picked up) and the FIBUA town (walls and roofs; the
  original walls stay in the scene with `visible = false` as hit volumes, because three.js raycasting ignores
  `visible`, so collision, cover and shooting code is unchanged).
- **Shadow-only layer.** `render/layers.js` defines `SHADOW_ONLY = 1`; the sun's shadow camera enables it. Objects on
  that layer alone are drawn into the shadow map and nowhere else (not by the view camera, raycasts or the equipment
  viewer).
- **Vegetation cells.** `instanced(geo, mat, list, shadow, CELL, shadowCell)` in `world/vegetation.js` splits instances
  into `CELL`-sized InstancedMeshes; with `shadowCell` smaller than `CELL`, the visible copies stop casting and a second
  set in `shadowCell` cells on `SHADOW_ONLY` casts. The village uses 400 m visible cells and 120 m shadow cells: the
  view pass needs few draws, and the shadow pass (a 60 m area) still culls far cells. Other environments keep the
  120 m default.
- **People shadows in FIBUA.** Every 0.25 s the nearest `SHADOW_CASTERS[tier]` people (4/6/8, shared with the village
  population) cast shadows; the rest are still drawn.
- **Security.** `security_headers` middleware in `main.py`: `X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options` on every response; a strict Content Security Policy on `/dashboard` (self only, no inline code);
  `Cache-Control: no-store` on `/api`. CORS allows PUT. `tests/test_security.py` sweeps every route in the OpenAPI
  schema anonymously and as a trainee against an allowlist, so a new unprotected route fails the suite.
- **Performance test.** `perf.mjs` times start-up on a separate page without the seeded `Math.random` (the seeding
  hook's stack capture slowed start-up about 3×); the seeded page is used for the scenes only.
- **Result.** See COMPLETION_MATRIX "Final verification": all functional tests pass; the draw-call, triangle, start-up
  and memory budgets pass; frame time does not pass in every scene and tier.
