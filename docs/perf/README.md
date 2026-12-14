# Performance baseline (Phase 0)

Phase 0 of the expansion (master specification Part A §21): record the actual hardware and the performance of TacSim
as it is today, before any new environment or feature is added, with the budgets unchanged.

**Status: 1280×720 baseline complete and accepted as official (2026-12-14). 1920×1080 is indicative only:
no run of the test produced the three valid runs a baseline needs.**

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

Ordered by how much each blocks the budgets. None of this is done in Phase 0.

1. **Armoury draw calls (485, budget 250).** Each rack weapon is drawn as separate part meshes so the drills can move
   single parts: about 130 main-pass draws and the same again in the shadow pass. Draw each racked weapon as one merged
   mesh and switch to the part meshes only when it is picked up; stop small parts casting shadows.
2. **FIBUA draw calls (415).** Turn off shadow casting for meshes too small to show in the shadow map (eyes and
   eyebrows, about 36 shadow draws); limit shadow casters to the area near the camera; review the village's instanced
   batches (116–135 main-pass draws).
3. **Range draw calls (275, 25 over).** Most likely met by the shadow-caster limits in item 2.
4. **1920×1080 frame time.** Time grows roughly with pixel count from 1280×720 (2.25× the pixels, about 2× the time),
   so the GPU is limited by shading and fill rate. Options for the Low tier: start below 100% resolution on large
   screens, a cheaper terrain shader, a smaller shadow map. Then measure 1920×1080 with the automatic resolution on
   (as shipped) as well as pinned.
5. **Start-up (9.8 s, budget 8 s).** Measure where the time goes (download, decoding, shader compilation, scene build)
   before changing anything.
6. **Frame-time spikes.** p90 reaches 29–33 ms in the armoury, bench drill and FIBUA at 1280×720 while the median is
   13–16 ms. Look for shader compilation and garbage collection during play.
7. **Complete the 1920×1080 baseline** on a quiet machine (no other work during the run) once the optimisations above
   are in, so before-and-after numbers come from the same method.

Every new environment (Phase 4 onwards) is measured with this method and must meet the same budgets.

## Files in this folder

| File | What it is |
|---|---|
| `baseline-2026-12-14-low.json` | **Official Phase 0 baseline, 1280×720 only** |
| `diagnostic-2026-12-14-low-gate-v3-1080p-1of3.json` | Attempt 3, complete record: 1280×720 3 of 3 valid, 1920×1080 1 of 3 valid (incomplete) |
| `diagnostic-2026-12-14-low-gate-v3.log` | The console output of attempt 3 |
| `diagnostic-2026-12-14-low-gate-v2-1080p-2of3.json` | Attempt 2: 1280×720 3 of 3 valid (FIBUA runs disagreed by 30%), 1920×1080 2 of 3 valid (incomplete) |
| `diagnostic-2026-12-14-low-gate-v1-incomplete.json` | Attempt 1 with the first version of the load gate: no valid runs (the gate counted TacSim's own load as other programs; corrected) |
| `diagnostic-2026-12-14-low-aborted-run2.json` | A run stopped before any scene was measured (no sizes recorded); it had been written under the official name, which is why incomplete runs now get their own name |
| `diagnostic-2026-12-14-low-busy-machine.json` | The first run, on a busy machine (low free memory, other browser windows): not comparable |
