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
