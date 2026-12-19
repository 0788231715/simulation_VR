# Performance baseline (Phase 0)

Phase 0 of the expansion (master specification Part A §21): record the actual hardware and the performance of TacSim
as it is today, before any new environment or feature is added, with the budgets unchanged.

**Status: 1280×720 baseline complete and accepted as official (2026-12-14). 1920×1080 is indicative only:
no run of the test produced the three valid runs a baseline needs.** The Phase 14 measurements after the
optimisations (2026-12-15) are in the next section; the Phase 0 figures below are kept unchanged as the record.

## Integration gaps (2026-12-19)

**Change:** a pixel budget per quality tier (`render/quality.js`, `baseRatio`). Low draws at most about 1.05 million
pixels and the browser scales the picture up to the window: a 1280×720 window is drawn at full size, a 1920×1080
one at 1366×768 (item 4 below, "start below 100% resolution on large screens"). Medium caps at 2.4 and High at 4.2
million pixels. The automatic resolution drop still works on top; `PIN_RES=1` now pins to the tier's budget.

**Measurement: not comparable.** The laptop was on battery for the only run
([gaps-2026-12-19-low.json](gaps-2026-12-19-low.json); the test flags it), and Windows lowers the graphics clock on
battery: even the equipment viewer, which barely uses the GPU, was about twice as slow as on 2026-12-15. Low tier,
one run, uncapped, resolution pinned:

| Scene | 1280×720 | 1920×1080 window (drawn 1366×768) |
|---|---|---|
| Armoury | 20.0 ms, p90 36.5 | 30.2 ms, p90 52 |
| Standing / moving targets | 16.1 / 15.2 ms, p90 33 | 31.3 / 31.0 ms, p90 43-44 |
| Bench drill | 17.9 ms, p90 37 | 34.9 ms, p90 54 |
| FIBUA | 50.1 ms, p90 92 | 56.8 ms, p90 79 |
| Equipment viewer | 9.5 ms | 13.5 ms |
| Draw calls, triangles | pass everywhere (FIBUA 224 draws, 379k) | same |
| New environments (agricultural, wetland, camp), Low | 117-145 draws, 188-470k triangles: pass (environments.mjs) | |

What this does and does not show: draw calls, triangles and GPU memory still pass, and the three new environments
are within budget. Frame time is **not established**: these figures come from a battery-powered run and cannot be
compared with the mains baseline. The FIBUA figure (50 ms here, 15-28 ms on mains on 2026-12-15) needs a mains run
before anyone concludes it got worse. **To do (owner's machine, plugged in, nothing else running):**
`BASE=http://localhost:8000/ BASELINE=1 node tests/perf.mjs`.

## Phase 14 final measurements (2026-12-15)

Same machine, method and budgets as the baseline (nothing changed to make a check pass). Changes measured here:

1. **Armoury rack:** each racked weapon is one mesh per material (`render/merge.js`) instead of separate parts; the
   picked-up weapon and the drills still use the part model.
2. **FIBUA town:** walls and roofs are drawn as one merged mesh per material; the original walls stay as invisible
   hit volumes, so collision, cover and shooting are unchanged. Only the nearest people cast shadows (4 on Low,
   6 on Medium, 8 on High, the same limits as the village population).
3. **Village vegetation:** 400 m instancing cells instead of 120 m (fewer draw calls), with shadow-casting copies
   kept in 120 m cells and drawn only into the shadow map (render layer 1), so the shadow pass still skips trees far
   from the 60 m shadow area.
4. **Start-up measurement corrected:** the test's fixed random numbers recorded a stack trace on every call (about
   124,000 calls during start-up), which made start-up look about 3× slower than it is (27.6 s against 8.0 s on the
   same build in one check). Start-up is now timed on a separate page without that hook. The Phase 0 start-up figure
   (9.8 s) was taken with the hook in place, so it overstates the start-up time of that build too.

Draw calls and triangles (the same in every run; they do not depend on screen size):

| Scene | Phase 0 (Low) | Phase 14 Low | Medium | High | Result |
|---|---|---|---|---|---|
| Armoury | 485 / 203k | 113 / 205k | 113 / 205k | 116 / 205k | Passes on every tier |
| Standing and moving targets | 275 / 187k | 170 / 189k | 170 / 189k | 173 / 189k | Passes on every tier |
| Bench drill | 249 / 185k | 151–152 / 186k | 151 / 186k | 154 / 186k | Passes on every tier |
| FIBUA, moving through the town | 415 / 427k | 227–229 / 390k | 233–234 / 400k | 242 / 413k | Passes on every tier (High within 8 draws of the budget) |
| Equipment viewer | 45 / 5k | 45 / 5k | 45 / 5k | 45 / 5k | Passes |

(draws, including the shadow pass / triangles)

Frame time, Low tier, baseline protocol (mains, Balanced plan). Neither session got the three valid 1280×720 runs a
baseline needs: the load gate discarded runs because a Windows service host (svchost, up to 24%) and disk paging rose
while TacSim was rendering. Both sessions are reported; they do not agree with each other in FIBUA.

| Scene | 1280×720 session 1 (2 valid runs) | 1280×720 session 2 (2 valid runs) | 1920×1080 session 1 (3 valid runs) |
|---|---|---|---|
| Armoury | 11.2 ms, p90 27.5 — passes | 13.5 ms, p90 31.6 — passes | 16.1 ms, p90 64.0 — **fails** (runs disagree 32%) |
| Standing targets | 12.1 ms, p90 17.5 — passes | 15.1 ms, p90 32.1 — passes | 29.4 ms, p90 61.2 — **fails** |
| Moving targets | 12.0 ms, p90 17.6 — passes | 14.5 ms, p90 30.7 — passes | 30.4 ms, p90 61.3 — **fails** |
| Bench drill | 15.6 ms, p90 33.0 — passes (runs disagree 26%) | 17.4 ms, p90 33.5 — **fails p90** by 0.1 ms | 32.2 ms, p90 68.1 — **fails** |
| FIBUA, moving through the town | 15.3 ms, p90 30.7 — passes | 27.8 ms, p90 43.9 — **fails** | 30.4 ms, p90 59.8 — **fails** |
| Equipment viewer | 4.3 ms — passes | 5.9 ms — passes | 5.5 ms — passes |
| Start-up | 2.75 s — passes | 4.7–5.9 s — passes | 3.7–5.3 s — passes |
| GPU memory, 7 rounds | 219 → 219 geometries, 47 → 47 textures — passes | same — passes | |

In session 2 even the equipment viewer, which barely uses the GPU, was about 40% slower than in session 1, so the
machine was slower as a whole; but FIBUA slowed far more than the other scenes (15 → 28 ms), so FIBUA's frame time
on Low at 1280×720 is **not established as within budget**. FIBUA was also 16.2 ms (p90 33.6, fails by 0.2 ms) on the
build just before change 3, measured with three valid runs (that build's result file was replaced by
the final ones and is not kept).

Medium and High (one run each, 1280×720):

| Scene | Medium, run 1 (battery) | Medium, run 2 (battery) | High (mains) |
|---|---|---|---|
| Armoury | 13.3 ms — passes | 15.5 ms — passes | 15.0 ms — passes |
| Standing targets | 14.3 ms — passes | 20.2 ms — **fails** | 19.2 ms, p90 33.5 — **fails p90** |
| Moving targets | 14.5 ms — passes | 19.7 ms, p90 34.7 — **fails** | 20.5 ms — **fails** |
| Bench drill | 14.2 ms — passes | 18.6 ms, p90 34.1 — **fails** | 18.4 ms, p90 34.4 — **fails p90** |
| FIBUA | 22.1 ms — **fails** | 30.1 ms — **fails** | 27.5 ms — **fails** |
| Start-up | 8.7 s — **fails** | 9.6 s — **fails** | 4.3 s — passes |

The laptop switched to battery during both Medium runs (the charger connection was not steady during the session),
so the Medium figures are marked *not comparable* by the test and are not a measurement of the tier.

What this means: the draw-call and triangle budgets, start-up on mains and GPU memory now pass everywhere. The
20 ms median and 33.4 ms p90 are met at 1280×720 on Low in the ranges and armoury; FIBUA on Low is uncertain, and
Medium and High do not meet the frame-time budgets in FIBUA (and High not in the ranges). At 1920×1080 the Low tier
fails frame time in every 3D scene; the automatic resolution drop (to 65%) that is on in normal use was held off for
these measurements.


## Machine and method

| | |
|---|---|
| Machine | Intel Core i5-7300U (2 cores, 4 threads), Intel HD Graphics 620 (driver 31.0.101.2121), 7.9 GB RAM, Windows 11 Pro |
| Browser | Chrome 158, headless, Direct3D 11 through ANGLE, GPU enabled |
| Power | Mains, Balanced power plan (checked by the test before each run) |
| Scene settings | Low quality tier, village environment, clear weather, 09:00, seed 1 (weather, time and random placement fixed) |
| Frame rate | Not capped (vsync and the browser's frame limit off), so numbers show the real headroom |
| Resolution | Held at 100% (the trainer's automatic drop to 65% is off for the measurement) |
| Runs | Three fresh page loads per screen size; runs must agree within max(2 ms, 25%) |
| Load gate | Before a run: other programs ≤ 25% CPU, ≤ 15% GPU, ≥ 1600 MB free RAM. While measuring: other programs may rise at most 15 points above the before-run reading, ≥ 256 MB free, ≤ 100 pages/s read from disk. A busy scene is measured once more after a pause, otherwise the run is discarded with the reason recorded |

The command: `BASE=http://localhost:8000/ BASELINE=1 node tests/perf.mjs` in `frontend/`, with the server on a
throwaway database. Details of the options are at the top of `frontend/tests/perf.mjs`.

## Budgets (unchanged)

| Budget | Limit |
|---|---|
| Median frame time | ≤ 20 ms (50 fps) |
| 90th-percentile frame time | ≤ 33.4 ms (30 fps) |
| Draw calls | ≤ 250 **in total, including the shadow pass** (decided 2026-12-14; master specification Part A §19) |
| Triangles | ≤ 500,000 |
| Start-up to first frames | ≤ 8 s |
| Built trainer download | ≤ 12 MB |

## Official baseline: 1280×720

File: [baseline-2026-12-14-low.json](baseline-2026-12-14-low.json) (the 1280×720 part of the run recorded in
`diagnostic-2026-12-14-low-gate-v3-1080p-1of3.json`, numbers unchanged). Valid runs 3, 4 and 5; runs 1 and 2 were
discarded by the load gate (disk paging; other programs rising 18 points).

| Scene | Median frame time | Spread between runs | Worst p90 | Draw calls | Triangles | Result |
|---|---|---|---|---|---|---|
| Armoury | 14.6 ms (68 fps) | 2.2 ms (15%) | 29.0 ms | **485** | 203k | **Fails draw calls** |
| Standing targets | 13.3 ms (75 fps) | 0.6 ms | 18.6 ms | **275** | 187k | **Fails draw calls** |
| Moving targets | 12.9 ms (78 fps) | 0.5 ms | 17.2 ms | **275** | 186k | **Fails draw calls** |
| Bench drill | 14.4 ms (69 fps) | 0.7 ms | 29.6 ms | 249 | 185k | Passes |
| FIBUA, moving through the town | 16.0 ms (63 fps) | 1.1 ms | 33.3 ms | **415** | 427k | **Fails draw calls** (p90 within 0.1 ms of its limit) |
| Equipment viewer | 4.1 ms (244 fps) | 0.3 ms | 5.6 ms | 45 | 5k | Passes |

Other checks:

| Check | Result |
|---|---|
| Start-up to first frames | **Fails**: median 9.8 s (8.9–10.1 s), budget 8 s |
| Built trainer size | Passes: 10.4 MB |
| GPU memory over a long session (7 rounds through every mode) | Passes: 379 → 380 geometries, 49 → 49 textures (JS heap 51 → 108 MB, collected by the browser) |
| Quality tier in use | Low in every run |

17 of 22 checks pass. The five failures are the draw-call budget in four scenes and start-up time. Every frame-time
check passes at 1280×720.

## Indicative only: 1920×1080

Not an official baseline. Two complete attempts were made; between them the load gate accepted three runs at
1920×1080 (two in the first attempt, one in the second), and the two attempts do not agree with each other within the
25% rule (bench drill 41.4 ms against 29.7 ms), so these figures show the range, not a measured baseline.

| Scene | Attempt 2 (`gate-v2`), runs 4 and 5 | Attempt 3 (`gate-v3`), run 3 | Draw calls | Triangles |
|---|---|---|---|---|
| Armoury | 33.0 / 35.9 ms (p90 51–53) | 26.7 ms (p90 31.8) | 485 | 203k |
| Standing targets | 27.9 / 32.4 ms (p90 50–51) | 24.9 ms (p90 34.3) | 275 | 186k |
| Moving targets | 32.3 / 33.2 ms (p90 51–52) | 24.8 ms (p90 37.0) | 275 | 187k |
| Bench drill | 41.3 / 41.4 ms (p90 54–56) | 29.7 ms (p90 41.5) | 249 | 185k |
| FIBUA, moving through the town | 34.6 / 34.2 ms (p90 54–58) | 28.0 ms (p90 42.4) | 415 | 427k |
| Equipment viewer | 5.6 / 5.4 ms | 5.8 ms | 45 | 5k |

What can be said with confidence: at 1920×1080 and 100% resolution, the Low tier misses the 20 ms median in every 3D
scene (24.8–41.4 ms in every valid run) and the 33.4 ms p90 in most; only the equipment viewer passes. Start-up was
7.9 s in the one run of attempt 3 and 19.4–21.5 s in attempt 2. Draw calls and triangles do not depend on screen size.

Why it is incomplete: in both attempts most 1920×1080 runs were discarded because other programs rose more than 15
points while TacSim was rendering. The largest was a Windows service host (svchost, 10–18%, including the camera
service), with Windows Defender (msmpeng, up to 10%) and Edge WebView. In attempt 3 some of that load came from
development work done at the same time (files written by Claude Code triggered Defender scans); that was a mistake in
how the run was supervised, not a fault in the method. At 1280×720 the same gate accepted runs normally.

## Limitations of these measurements

- One laptop. Numbers on other HD 620 machines will differ with driver, memory speed and cooling.
- Headless Chrome. A visible window adds the cost of showing the frame (the desktop compositor), so a real session is
  somewhat slower than these numbers.
- Resolution held at 100% and frame rate not capped: this is the worst case for the GPU, chosen to show headroom. In
  normal use the trainer lowers resolution (down to 65%) when the frame rate falls below about 30 fps, and caps at the
  display's refresh rate.
- Other programs used 14–28% CPU during the accepted 1280×720 measurements (within the gate). The figures are for a
  normally running Windows laptop, not an idle one.
- One village, one time of day, clear weather. Night, rain and mist, and future environments are not covered.

## Outstanding optimisation work (for later phases)

Ordered by how much each blocks the budgets. Written in Phase 0; the state after Phase 14 is given in each item.

1. **Armoury draw calls (485, budget 250).** Each rack weapon is drawn as separate part meshes so the drills can move
   single parts: about 130 main-pass draws and the same again in the shadow pass. Draw each racked weapon as one merged
   mesh and switch to the part meshes only when it is picked up; stop small parts casting shadows.
   **Done in Phase 14: 113 draws.**
2. **FIBUA draw calls (415).** Turn off shadow casting for meshes too small to show in the shadow map (eyes and
   eyebrows, about 36 shadow draws); limit shadow casters to the area near the camera; review the village's instanced
   batches (116–135 main-pass draws).
   **Done in Phase 14 (merged town, people shadow limit, vegetation cells): 227–242 draws. FIBUA frame time remains
   open (see above).**
3. **Range draw calls (275, 25 over).** Most likely met by the shadow-caster limits in item 2.
   **Done in Phase 14 (vegetation cells): 170 draws.**
4. **1920×1080 frame time.** Time grows roughly with pixel count from 1280×720 (2.25× the pixels, about 2× the time),
   so the GPU is limited by shading and fill rate. Options for the Low tier: start below 100% resolution on large
   screens, a cheaper terrain shader, a smaller shadow map. Then measure 1920×1080 with the automatic resolution on
   (as shipped) as well as pinned. **Open.**
5. **Start-up (9.8 s, budget 8 s).** Measure where the time goes (download, decoding, shader compilation, scene build)
   before changing anything. **Measured in Phase 14: most of the 9.8 s was the test's own random-number hook;
   start-up is 2.7–5.9 s on mains (passes), 8.7–9.6 s on battery on Medium.**
6. **Frame-time spikes.** p90 reaches 29–33 ms in the armoury, bench drill and FIBUA at 1280×720 while the median is
   13–16 ms. Look for shader compilation and garbage collection during play. **Open; p90 is still close to the
   limit in several scenes.**
7. **Complete the 1920×1080 baseline** on a quiet machine (no other work during the run) once the optimisations above
   are in, so before-and-after numbers come from the same method. **Open: Phase 14 got 3 valid 1920×1080 runs but
   only 2 at 1280×720 in each session.**

Every new environment (Phase 4 onwards) is measured with this method and must meet the same budgets.

## Files in this folder

| File | What it is |
|---|---|
| `baseline-2026-12-14-low.json` | **Official Phase 0 baseline, 1280×720 only** |
| `final-2026-12-15-low-session1.incomplete.json` | Phase 14, Low, baseline protocol: 1280×720 2 of 3 valid, 1920×1080 3 of 3 valid |
| `final-2026-12-15-low-session2-720p.incomplete.json` | Phase 14, Low, baseline protocol at 1280×720 only: 2 of 3 valid |
| `final-2026-12-15-high.json` | Phase 14, High, one run, 1280×720, mains |
| `final-2026-12-15-medium-battery-1.json`, `-2.json` | Phase 14, Medium, one run each, 1280×720; on battery, not comparable |
| `diagnostic-2026-12-14-low-gate-v3-1080p-1of3.json` | Attempt 3, complete record: 1280×720 3 of 3 valid, 1920×1080 1 of 3 valid (incomplete) |
| `diagnostic-2026-12-14-low-gate-v3.log` | The console output of attempt 3 |
| `diagnostic-2026-12-14-low-gate-v2-1080p-2of3.json` | Attempt 2: 1280×720 3 of 3 valid (FIBUA runs disagreed by 30%), 1920×1080 2 of 3 valid (incomplete) |
| `diagnostic-2026-12-14-low-gate-v1-incomplete.json` | Attempt 1 with the first version of the load gate: no valid runs (the gate counted TacSim's own load as other programs; corrected) |
| `diagnostic-2026-12-14-low-aborted-run2.json` | A run stopped before any scene was measured (no sizes recorded); it had been written under the official name, which is why incomplete runs now get their own name |
| `diagnostic-2026-12-14-low-busy-machine.json` | The first run, on a busy machine (low free memory, other browser windows): not comparable |
