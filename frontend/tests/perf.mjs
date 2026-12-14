// Performance budget check on the real GPU (target machine: Intel HD 620, 8 GB, Low quality tier).
// Measures frame times, draw calls and triangles in every scene, start-up time, GPU resources after a long
// session and the size of the built trainer. Run it on the target machine, plugged in (on battery Windows lowers
// the graphics clock), with nothing else heavy running.
//
//   BASE=http://localhost:8000/ node tests/perf.mjs          quick check: 1280x720, one run
//   BASE=... BASELINE=1 node tests/perf.mjs                  baseline: see below, writes docs/perf/baseline-<date>-<tier>.json
//
// Options (environment variables):
//   TIER=low|medium|high   quality tier (default low)
//   SIZES=1280x720,1920x1080   window sizes to measure (default 1280x720)
//   RUNS=3                 fresh page loads per size; results show the median and the spread across runs (default 1)
//   UNCAPPED=1             turn off the 60 fps vsync limit, so the numbers show the real headroom
//   PIN_RES=1              keep the resolution at 100% (otherwise the trainer lowers it below about 32 fps,
//                          which hides a slower scene); the scale in use is always recorded
//   OUT=path.json          write all results and the machine state to a file
//   BASELINE=1             same as SIZES=1280x720,1920x1080 RUNS=3 UNCAPPED=1 PIN_RES=1 and OUT=docs/perf/...
//   SEED=1                 seed for the page's Math.random, so people and FIBUA spawns are the same every run
// Weather is set to clear and the time to 09:00 (not a live cycle) before measuring.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env, BL = env.BASELINE === "1";
const BASE = env.BASE, TIER = env.TIER || "low";
if (!BASE) { console.error("Set BASE"); process.exit(2); }
const SIZES = (env.SIZES || (BL ? "1280x720,1920x1080" : "1280x720")).split(",").map(s => s.trim().split("x").map(Number));
const RUNS = Math.max(1, +(env.RUNS || (BL ? 3 : 1)));
const UNCAPPED = (env.UNCAPPED || (BL ? "1" : "0")) === "1", PIN_RES = (env.PIN_RES || (BL ? "1" : "0")) === "1";
const SEED = +(env.SEED || 1);
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "..", "..");
const today = new Date().toISOString().slice(0, 10);
const OUT = env.OUT || (BL ? path.join(root, "docs", "perf", `baseline-${today}-${TIER}.json`) : "");

// Budgets (docs/TECHNICAL_PLAN.md section 10). Median frame time: 50 fps or better. 90th percentile: no worse
// than 30 fps. Draw calls and triangles: the most seen in any frame of the scene.
const MEDIAN_MS = 20, P90_MS = 33.4, STARTUP_MS = 8000, DIST_MB = 12, GROWTH = 1.25, CALLS = 250, TRIS = 500000;
const results = [];
const check = (name, ok, info = "") => { results.push(!!ok); console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const r1 = x => Math.round(x * 10) / 10;

// machine state: a measurement on battery or a power-saving plan is not comparable
function ps(cmd) { try { return execSync(`powershell -NoProfile -Command "${cmd}"`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch (e) { return ""; } }
const machine = { date: new Date().toISOString(), platform: process.platform, node: process.version };
if (process.platform === "win32") {
  const bat = ps("(Get-CimInstance Win32_Battery | Select-Object -First 1).BatteryStatus");
  // BatteryStatus 2 = on mains power; no battery at all = a desktop, also on mains
  machine.onMains = bat === "" ? true : bat === "2";
  machine.batteryStatus = bat || "none";
  machine.batteryPercent = ps("(Get-CimInstance Win32_Battery | Select-Object -First 1).EstimatedChargeRemaining") || null;
  const plan = ps("powercfg /getactivescheme"); const m = plan.match(/\(([^)]+)\)\s*$/);
  machine.powerPlan = m ? m[1] : plan;
  machine.gpuDriver = ps("(Get-CimInstance Win32_VideoController | Select-Object -First 1).DriverVersion");
  machine.cpu = ps("(Get-CimInstance Win32_Processor | Select-Object -First 1).Name");
  machine.ramGB = +(+ps("(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory") / 1073741824).toFixed(1) || null;
}
const comparable = machine.onMains !== false && !/saver/i.test(machine.powerPlan || "");
console.log(`Machine: ${machine.cpu || "?"}, power: ${machine.onMains === false ? "BATTERY" : "mains"}, plan: ${machine.powerPlan || "?"}`);
if (!comparable) console.log("WARNING: on battery or a power-saving plan. These numbers are not comparable with a baseline.");
console.log(`Settings: tier ${TIER}, sizes ${SIZES.map(s => s.join("x")).join(", ")}, ${RUNS} run(s), ` +
  `${UNCAPPED ? "uncapped" : "vsync 60 fps"}, resolution ${PIN_RES ? "fixed 100%" : "automatic"}, seed ${SEED}\n`);

// size of the built trainer (what a browser downloads in total)
const dist = path.join(here, "..", "dist");
const size = d => fs.readdirSync(d, { withFileTypes: true }).reduce((a, e) => a + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
let distMB = null;
if (fs.existsSync(dist)) { distMB = r1(size(dist) / 1048576); check("built trainer size", distMB <= DIST_MB, distMB + " MB, budget " + DIST_MB); }

const args = ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"];
if (UNCAPPED) args.push("--disable-gpu-vsync", "--disable-frame-rate-limit");
const browser = await chromium.launch({ channel: "chrome", headless: true, args });
machine.chrome = browser.version();

const SCENES = [
  ["armoury", async page => { await page.click('[data-a="arm"]'); await page.keyboard.press("Digit1"); }],
  ["standing targets", async page => { await page.click('[data-a="stand"]'); }],
  ["moving targets", async page => { await page.click('[data-a="move"]'); }],
  ["bench drill", async page => { await page.click('[data-a="dis"]'); }],
  ["FIBUA, moving through the town", async page => { await page.click('[data-a="fibua"]'); await wait(2000); await page.evaluate("document.activeElement.blur()"); await page.keyboard.down("KeyW"); }],
  ["equipment viewer", async page => { await page.keyboard.up("KeyW"); await page.click("#eqvBtn"); }],
];

// one fresh page load: start-up time and every scene; on the first load also the long-session memory check
async function oneRun(w, h, withSession) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  await page.addInitScript(([t, seed]) => {
    try { localStorage.setItem("tacsim_quality", t); localStorage.setItem("tacsim_environment", "village"); } catch (e) { /* */ }
    let a = seed >>> 0;   // mulberry32: the same people, clothing and FIBUA spawn timings on every run
    Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  }, [TIER, SEED]);
  const S = e => page.evaluate(e);
  // per frame: time since the last frame, draw calls, triangles and resolution scale of the frame just drawn
  const sample = ms => page.evaluate(ms => new Promise(res => {
    const d = [], c = [], t = [], sc = []; let last = performance.now(); const end = last + ms, info = TacSim.renderer.info.render;
    const f = now => { d.push(now - last); c.push(info.calls); t.push(info.triangles); sc.push(TacSim.dynRes.scale); last = now; if (now < end) requestAnimationFrame(f); else res({ d: d.slice(5), c: c.slice(5), t: t.slice(5), sc: sc.slice(5) }); };
    requestAnimationFrame(f);
  }), ms);

  const run = { scenes: {} };
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => window.TacSim && TacSim.renderer.info.render.frame > 10, null, { timeout: 30000 });
  run.startupMs = Date.now() - t0;
  await page.click("#ok"); await wait(500);
  run.tier = await S("TacSim.quality.tier");
  run.gpu = await S(`(() => { const gl = TacSim.renderer.getContext(), x = gl.getExtension("WEBGL_debug_renderer_info"); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })()`);
  await S(`TacSim.clockState.live = false; TacSim.setWeather("clear"); TacSim.setTimeOfDay(9)`);
  if (PIN_RES) await S(`TacSim.dynRes.min = 1; TacSim.dynRes.scale = 1; TacSim.renderer.setPixelRatio(Math.min(devicePixelRatio, TacSim.quality.settings.pixelRatio)); TacSim.renderer.setSize(innerWidth, innerHeight)`);
  await wait(1000);
  run.pixels = await S("TacSim.renderer.domElement.width + 'x' + TacSim.renderer.domElement.height");   // pixels actually drawn

  for (const [name, go] of SCENES) {
    await go(page); await wait(1500);
    const s = await sample(5000);
    run.scenes[name] = {
      frames: s.d.length, medianMs: r1(q(s.d, .5)), p90Ms: r1(q(s.d, .9)), p99Ms: r1(q(s.d, .99)), worstMs: r1(Math.max(...s.d)),
      fps: Math.round(1000 / q(s.d, .5)), callsMedian: q(s.c, .5), callsMax: Math.max(...s.c),
      trisMedian: q(s.t, .5), trisMax: Math.max(...s.t), minScale: Math.min(...s.sc),
    };
  }
  await page.click("#eqvClose");

  if (withSession) {
    // a long session: every mode many times and the viewer. Things built on first use stay (shared materials,
    // character bodies, viewer lighting), so count after one round and check the count stops growing.
    const round = async () => {
      for (const a of ["stand", "move", "dis", "asm", "fibua", "arm"]) { await page.click(`[data-a="${a}"]`); await wait(a === "fibua" ? 900 : 250); }
      await page.click("#eqvBtn"); for (const id of ["smg", "mortar", "ak47"]) await page.selectOption("#eqvW", id); await page.click("#eqvClose");
      await page.click('[data-a="arm"]'); await wait(800);
      return S("({ g: TacSim.renderer.info.memory.geometries, t: TacSim.renderer.info.memory.textures, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null })");
    };
    const m0 = await round();
    let m1 = m0; for (let r = 0; r < 6; r++) m1 = await round();
    run.session = { afterRound1: m0, afterRound7: m1 };
  }
  await ctx.close();
  return run;
}

const report = { machine, comparable, settings: { tier: TIER, runs: RUNS, uncapped: UNCAPPED, pinnedResolution: PIN_RES, seed: SEED, weather: "clear", time: "09:00", environment: "village" },
  budgets: { medianMs: MEDIAN_MS, p90Ms: P90_MS, drawCalls: CALLS, triangles: TRIS, startupMs: STARTUP_MS, distMB: DIST_MB }, distMB, sizes: {} };
try {
  for (const [w, h] of SIZES) {
    const key = w + "x" + h, runs = [];
    console.log(`\n== ${key} ==`);
    for (let i = 0; i < RUNS; i++) {
      const r = await oneRun(w, h, i === 0 && key === SIZES[0].join("x"));
      runs.push(r);
      console.log(`run ${i + 1}: start-up ${r.startupMs} ms, tier ${r.tier}` + (r.pixels ? `, drawing ${r.pixels}` : ""));
      for (const [n, s] of Object.entries(r.scenes)) console.log(`   ${n}: median ${s.medianMs} ms (${s.fps} fps), p90 ${s.p90Ms}, ${s.callsMax} draws, ${Math.round(s.trisMax / 1000)}k tris, scale ${Math.round(s.minScale * 100)}%`);
    }
    report.sizes[key] = { gpu: runs[0].gpu, runs, summary: {} };
    check(`${key}: quality tier in use`, runs.every(r => r.tier === TIER), runs.map(r => r.tier).join(","));
    const su = runs.map(r => r.startupMs);
    check(`${key}: start-up to first frames`, q(su, .5) <= STARTUP_MS, `median ${q(su, .5)} ms, range ${Math.min(...su)}-${Math.max(...su)}, budget ${STARTUP_MS}`);
    for (const [name] of SCENES) {
      const all = runs.map(r => r.scenes[name]), med = all.map(s => s.medianMs);
      const sm = { medianMs: q(med, .5), medianSpreadMs: r1(Math.max(...med) - Math.min(...med)), fps: Math.round(1000 / q(med, .5)),
        p90Ms: Math.max(...all.map(s => s.p90Ms)), callsMax: Math.max(...all.map(s => s.callsMax)), trisMax: Math.max(...all.map(s => s.trisMax)),
        minScale: Math.min(...all.map(s => s.minScale)) };
      report.sizes[key].summary[name] = sm;
      check(`${key} ${name}: frame time`, sm.medianMs <= MEDIAN_MS && sm.p90Ms <= P90_MS,
        `median ${sm.medianMs} ms (${sm.fps} fps)` + (RUNS > 1 ? `, spread ${sm.medianSpreadMs} ms` : "") + `, worst p90 ${sm.p90Ms} ms` + (sm.minScale < 1 ? `, resolution fell to ${Math.round(sm.minScale * 100)}%` : ""));
      check(`${key} ${name}: draw calls and triangles`, sm.callsMax <= CALLS && sm.trisMax <= TRIS, `${sm.callsMax} draws (budget ${CALLS}), ${Math.round(sm.trisMax / 1000)}k tris (budget ${TRIS / 1000}k)`);
    }
    const ses = runs[0].session;
    if (ses) check("GPU memory stops growing over a long session", ses.afterRound7.g <= ses.afterRound1.g * GROWTH && ses.afterRound7.t <= ses.afterRound1.t + 4,
      `after 1 round: ${ses.afterRound1.g} geometries, ${ses.afterRound1.t} textures, JS heap ${ses.afterRound1.heapMB} MB; after 7: ${ses.afterRound7.g}, ${ses.afterRound7.t}, ${ses.afterRound7.heapMB} MB`);
  }
} catch (e) { check("no exception", false, e.message); }
await browser.close();
const failed = results.filter(x => !x).length;
report.passed = results.length - failed; report.checks = results.length;
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n"); console.log("\nWrote " + OUT); }
console.log(`\n${results.length - failed}/${results.length} passed` + (comparable ? "" : "  (NOT comparable: battery or power-saving plan)"));
process.exit(failed ? 1 : 0);
