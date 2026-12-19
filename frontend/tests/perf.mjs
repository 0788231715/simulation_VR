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
//   PIN_RES=1              keep the resolution at 100% of the tier's pixel budget (otherwise the trainer lowers it below about 32 fps,
//                          which hides a slower scene); the scale in use is always recorded
//   OUT=path.json          write all results and the machine state to a file
//   BASELINE=1             same as SIZES=1280x720,1920x1080 RUNS=3 UNCAPPED=1 PIN_RES=1 and OUT=docs/perf/...
//   SEED=1                 seed for the page's Math.random, so people and FIBUA spawns are the same every run
//   LOAD_GATE=1            (on with BASELINE) check the rest of the machine before every run and during every
//                          measurement (Windows performance counters; this test and its browser are left out).
//                          Busy: the test pauses (up to IDLE_WAIT_S=180 seconds) and measures again; if it stays
//                          busy the run is discarded with the reason and the busiest programs, and another run is
//                          tried (at most RUNS+2). Limits: MAX_OTHER_CPU=25 (% of the whole CPU, before a run; while
//                          measuring, MAX_OTHER_CPU_RISE=15 points above that run's before-run reading, because the
//                          Windows camsvc service reacts to the test's browser: +5 to +11 points measured), MAX_OTHER_GPU=15
//                          (% of the 3D engine, before a run), MIN_FREE_MB_BEFORE=1600 (the test's browser needs about
//                          550 MB), while measuring MIN_FREE_MB_DURING=256 and MAX_PAGE_IN=100 pages/s read from disk.
//                          Other programs are never closed by the test.
// Weather is set to clear and the time to 09:00 (not a live cycle) before measuring.
import { chromium } from "playwright-core";
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env, BL = env.BASELINE === "1";
const BASE = env.BASE, TIER = env.TIER || "low";
if (!BASE) { console.error("Set BASE"); process.exit(2); }
const SIZES = (env.SIZES || (BL ? "1280x720,1920x1080" : "1280x720")).split(",").map(s => s.trim().split("x").map(Number));
const RUNS = Math.max(1, +(env.RUNS || (BL ? 3 : 1)));
const UNCAPPED = (env.UNCAPPED || (BL ? "1" : "0")) === "1", PIN_RES = (env.PIN_RES || (BL ? "1" : "0")) === "1";
const SEED = +(env.SEED || 1);
const LOAD_GATE = (env.LOAD_GATE || (BL ? "1" : "0")) === "1";
const MAX_OTHER_CPU = +(env.MAX_OTHER_CPU || 25), MAX_OTHER_GPU = +(env.MAX_OTHER_GPU || 15);
const MAX_OTHER_CPU_RISE = +(env.MAX_OTHER_CPU_RISE || 15);   // while measuring: points above the same run's before-run reading
const MIN_FREE_MB_BEFORE = +(env.MIN_FREE_MB_BEFORE || 1600), MIN_FREE_MB_DURING = +(env.MIN_FREE_MB_DURING || 256), MAX_PAGE_IN = +(env.MAX_PAGE_IN || 100);
const IDLE_WAIT_S = +(env.IDLE_WAIT_S || 180), MAX_SPREAD_PCT = 25, MAX_SPREAD_MS = 2;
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
if (process.platform === "win32") {
  // before this test starts its own browser, every running Chrome belongs to someone else
  const c = ps("$p = Get-Process chrome -ErrorAction SilentlyContinue; '' + @($p).Count + ' ' + [int](($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB)").split(" ");
  machine.otherChromeAtStart = { processes: +c[0] || 0, privateMB: +c[1] || 0 };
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

// ---- load of the rest of the machine (LOAD_GATE) ----
// Windows: performance counters sampled every second by one PowerShell process that runs for the whole test, at
// raised priority so that a busy machine cannot starve it (one started per window got no samples under full load);
// each measured window takes the samples stamped inside it.
// The test's own processes (this script and everything it started: the sampler, its browser and all of the
// browser's child processes, found through each process's parent id) are left out; everything else counts as
// "other programs": the sum of the named processes outside the test's process tree. CPU time Windows books to no
// process (interrupts and deferred driver work, mostly the graphics driver working for the test while it renders)
// is recorded as "unattributed" and not blamed on other programs. The total is Windows' own (Processor(_Total)).
// Chrome's own CPU-time report (SystemInfo.getProcessInfo cpuTime) is not used: on Windows it gave impossible
// values (286-467% of the machine).
// Elsewhere only the whole-machine load is known: it is checked before each run (no page open), not during one.
const WIN = process.platform === "win32", NCPU = os.cpus().length;
const COUNTERS = ["\\Processor(_Total)\\% Processor Time", "\\Process(*)\\% Processor Time", "\\Process(*)\\ID Process", "\\Process(*)\\Creating Process ID",
  "\\GPU Engine(*engtype_3D)\\Utilization Percentage", "\\Memory\\Available MBytes", "\\Memory\\Pages Input/sec"];
function startCounters() {
  const script = `[Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'AboveNormal'; Get-Counter ${COUNTERS.map(c => "'" + c + "'").join(",")} -SampleInterval 1 -Continuous -ErrorAction SilentlyContinue | ForEach-Object { $t = ([DateTimeOffset]$_.Timestamp).ToUnixTimeMilliseconds(); foreach ($s in $_.CounterSamples) { [Console]::Out.WriteLine([string]$t + '|' + $s.Path + '|' + $s.InstanceName + '|' + $s.CookedValue) }; [Console]::Out.Flush() }`;
  const child = spawn("powershell", ["-NoProfile", "-Command", script], { stdio: ["ignore", "pipe", "ignore"] });
  const samples = new Map(); let buf = "", ready; const first = new Promise(r => { ready = r; });
  child.stdout.on("data", d => {
    buf += d; let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const [t, p, n, v] = buf.slice(0, i).trim().split("|"); buf = buf.slice(i + 1);
      if (v === undefined) continue;
      if (!samples.has(+t)) { samples.set(+t, []); ready(+t); for (const k of samples.keys()) if (k < +t - 600000) samples.delete(k); }
      samples.get(+t).push([p.toLowerCase(), n, +v]);
    }
  });
  return { pid: child.pid, first, samples, stop: () => child.kill(), latest: () => Math.max(0, ...samples.keys()) };
}
const sampler = WIN && LOAD_GATE ? startCounters() : null;
// camsvc (Capability Access Manager) works harder while the test's browser renders; recorded on its own
const camsvcPid = sampler ? +ps("(Get-CimInstance Win32_Service | Where-Object Name -eq 'camsvc').ProcessId") || null : null;
process.on("exit", () => { if (sampler) sampler.stop(); });   // child processes outlive their parent on Windows
if (sampler) await Promise.race([sampler.first, wait(20000)]);
// averages over the one-second samples: CPU and GPU of other programs, lowest free memory, paging, busiest programs
function analyse(list, own) {
  let n = 0, bad = 0, other = 0, ownSum = 0, unattr = 0, cam = 0, gpuOther = 0, pageIn = 0, freeMB = Infinity; const names = {};
  for (const rows of list) {
    const proc = {}, gpu = {}; let total = null, pin = 0;
    for (const [p, inst, v] of rows) {
      if (p.includes("processor(_total)")) total = v;
      else if (p.includes("\\process(")) { const k = p.slice(0, p.lastIndexOf("\\")); proc[k] = proc[k] || { name: inst }; if (p.endsWith("\\id process")) proc[k].pid = v; else if (p.endsWith("\\creating process id")) proc[k].parent = v; else proc[k].cpu = v; }
      else if (p.includes("gpu engine")) { const m = inst.match(/pid_(\d+)/); if (m) gpu[m[1]] = (gpu[m[1]] || 0) + v; }
      else if (p.endsWith("\\available mbytes")) freeMB = Math.min(freeMB, v);
      else if (p.endsWith("\\pages input/sec")) pin = v;
    }
    if (total === null) continue;
    // own = this script and every descendant of it
    const kids = {}; for (const r of Object.values(proc)) if (r.pid !== undefined) (kids[r.parent] = kids[r.parent] || []).push(r.pid);
    const stack = [...own]; while (stack.length) for (const k of kids[stack.pop()] || []) if (!own.has(k)) { own.add(k); stack.push(k); }
    let ownCpu = 0, otherCpu = 0, camCpu = 0; const nameCpu = {};
    for (const r of Object.values(proc)) {
      if (r.name === "_total" || r.name === "idle" || r.pid === undefined) continue;
      const c = (r.cpu || 0) / NCPU;
      if (r.pid === camsvcPid) camCpu += c;
      if (own.has(r.pid)) ownCpu += c; else { const nm = r.name.replace(/#\d+$/, ""); nameCpu[nm] = (nameCpu[nm] || 0) + c; otherCpu += c; }
    }
    // When a process starts or ends, Windows renumbers the instances (svchost#12 ...) and one sample can pair the
    // wrong counters (a "svchost 506%" was seen). The processes cannot use more than the whole machine: skip such samples.
    if (ownCpu + otherCpu > total + 15) { bad++; continue; }
    n++; cam += camCpu; pageIn += pin;
    for (const [k, v] of Object.entries(nameCpu)) names[k] = (names[k] || 0) + v;
    other += otherCpu; ownSum += ownCpu; unattr += Math.max(0, total - ownCpu - otherCpu);
    gpuOther += Math.min(100, Object.entries(gpu).reduce((a, [pid, v]) => a + (own.has(+pid) ? 0 : v), 0));
  }
  if (!n) return { otherCpu: null, ownCpu: null, unattributedCpu: null, camsvcCpu: null, otherGpu: null, freeMB: Math.round(os.freemem() / 1048576), pageInPerS: null, top: [], samples: 0, skippedSamples: bad };
  const top = Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 5).filter(([, v]) => v / n >= 1).map(([k, v]) => `${k} ${Math.round(v / n)}%`);
  return { otherCpu: Math.round(other / n), ownCpu: Math.round(ownSum / n), unattributedCpu: Math.round(unattr / n), camsvcCpu: Math.round(cam / n), otherGpu: Math.round(gpuOther / n), freeMB: Math.round(freeMB), pageInPerS: Math.round(pageIn / n), top, samples: n, skippedSamples: bad };
}
const cpuNow = () => os.cpus().reduce((a, c) => { const t = c.times, b = t.user + t.nice + t.sys + t.irq; a.busy += b; a.all += b + t.idle; return a; }, { busy: 0, all: 0 });
// runs fn and measures the load of the rest of the machine meanwhile
async function otherLoad(fn) {
  if (!sampler) {   // whole machine, this test included: only meaningful with no page open
    const c0 = cpuNow(), out = await fn(), c1 = cpuNow();
    return { out, whole: true, otherCpu: Math.round((c1.busy - c0.busy) / (c1.all - c0.all) * 100), otherGpu: null, freeMB: Math.round(os.freemem() / 1048576), pageInPerS: null, top: [] };
  }
  const own = new Set([process.pid]);   // grown to all descendants in analyse()
  const t0 = Date.now(), out = await fn(), t1 = Date.now();
  for (let i = 0; i < 30 && sampler.latest() < t1; i++) await wait(100);   // the sample covering the end of the window
  // a sample stamped t covers the second before t
  const list = [...sampler.samples].filter(([t]) => t - 1000 >= t0 - 300 && t <= t1 + 300).map(([, rows]) => rows);
  return { out, ...analyse(list, own) };
}
// "before": no page open (the test's browser needs about 550 MB once a page renders, so more must be free);
// "during": a page is rendering (its own memory is in use, so watch for paging instead)
// "startup": like "during", but without the paging check (Chrome reading its own program files counts as paging)
// While measuring, other programs may use at most MAX_OTHER_CPU_RISE points more CPU than in the run's before-run
// reading (`before`), which itself passed the absolute MAX_OTHER_CPU limit.
function busyReasons(l, phase, before) {
  if (phase !== "before" && l.whole) return [];
  const r = [];
  if (phase === "before") { if (l.otherCpu !== null && l.otherCpu > MAX_OTHER_CPU) r.push(`other programs used ${l.otherCpu}% CPU (limit ${MAX_OTHER_CPU})`); }
  else if (l.otherCpu !== null && before && before.otherCpu != null && l.otherCpu > before.otherCpu + MAX_OTHER_CPU_RISE)
    r.push(`other programs rose to ${l.otherCpu}% CPU (${before.otherCpu}% before the run, allowed +${MAX_OTHER_CPU_RISE})`);
  if (phase === "before") {
    if (l.freeMB < MIN_FREE_MB_BEFORE) r.push(`${l.freeMB} MB RAM free (need ${MIN_FREE_MB_BEFORE} before a run)`);
    if (l.otherGpu !== null && l.otherGpu > MAX_OTHER_GPU) r.push(`other programs used ${l.otherGpu}% GPU (limit ${MAX_OTHER_GPU})`);
  } else {
    if (l.freeMB < MIN_FREE_MB_DURING) r.push(`${l.freeMB} MB RAM free (need ${MIN_FREE_MB_DURING} while measuring)`);
    if (phase === "during" && l.pageInPerS !== null && l.pageInPerS > MAX_PAGE_IN) r.push(`paging ${l.pageInPerS} pages/s from disk (limit ${MAX_PAGE_IN})`);
  }
  if (r.length && l.top && l.top.length) r.push("busiest other programs: " + l.top.join(", "));
  return r;
}
const loadInfo = l => ({ otherCpu: l.otherCpu, ownCpu: l.ownCpu, unattributedCpu: l.unattributedCpu, camsvcCpu: l.camsvcCpu, otherGpu: l.otherGpu, freeMB: l.freeMB, pageInPerS: l.pageInPerS, top: l.top, samples: l.samples, skippedSamples: l.skippedSamples });
// waits until the rest of the machine is quiet; { ok:false, reason } after IDLE_WAIT_S seconds
async function waitIdle(what, phase = "before", before = null) {
  if (!LOAD_GATE) return { ok: true };
  const t0 = Date.now();
  for (;;) {
    const l = await otherLoad(() => wait(3000)), why = busyReasons(l, phase, before);
    const st = { ...loadInfo(l), waitedS: Math.round((Date.now() - t0) / 1000) };
    if (!why.length) return { ok: true, ...st };
    if (Date.now() - t0 > IDLE_WAIT_S * 1000) return { ok: false, ...st, reason: why.join("; ") };
    console.log(`   paused before ${what}: ${why.join("; ")}`); await wait(5000);
  }
}

const SCENES = [
  ["armoury", async page => { await page.click('[data-a="arm"]'); await page.keyboard.press("Digit1"); }],
  ["standing targets", async page => { await page.click('[data-a="stand"]'); }],
  ["moving targets", async page => { await page.click('[data-a="move"]'); }],
  ["bench drill", async page => { await page.click('[data-a="dis"]'); }],
  ["FIBUA, moving through the town", async page => { await page.click('[data-a="fibua"]'); await wait(2000); await page.evaluate("document.activeElement.blur()"); await page.keyboard.down("KeyW"); }],
  ["equipment viewer", async page => { await page.keyboard.up("KeyW"); await page.click("#eqvBtn"); }],
];

// one fresh page load: start-up time and every scene; on the first load also the long-session memory check.
// Throws (and the run is discarded) when the machine was busy during a measurement and stayed busy.
async function oneRun(w, h, withSession, gate) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  try { return await runIn(ctx, withSession, gate); } finally { await ctx.close(); }
}
async function runIn(ctx, withSession, gate) {
  // Start-up is timed on a plain page first (cold cache, as a user sees it). The seeded Math.random below captures a
  // stack trace on every call, which is fine while measuring scenes but slows start-up about 3x (124k calls in the
  // village since Phase 7), so it would measure the test instead of the trainer.
  const plain = await ctx.newPage();
  await plain.addInitScript(t => { try { localStorage.setItem("tacsim_quality", t); localStorage.setItem("tacsim_environment", "village"); } catch (e) { /* */ } }, TIER);
  const p0 = Date.now();
  const lp = await otherLoad(async () => {
    await plain.goto(BASE, { waitUntil: "load", timeout: 60000 });
    await plain.waitForFunction(() => window.TacSim && TacSim.renderer.info.render.frame > 10, null, { timeout: 60000 });
  });
  const startupMs = Date.now() - p0;
  await plain.close();
  const page = await ctx.newPage();
  await page.addInitScript(() => { try { localStorage.setItem("tacsim_menu_autohide", "0"); } catch (e) { /* storage blocked */ } });   // this test drives the toolbar directly
  await page.addInitScript(([t, seed]) => {
    try { localStorage.setItem("tacsim_quality", t); localStorage.setItem("tacsim_environment", "village"); } catch (e) { /* */ }
    // The same people, clothing and FIBUA spawn timings on every run. One shared seeded stream is not enough:
    // ambient-sound timers, three.js object ids and model loading also call Math.random, at times that depend on
    // the machine, and shift the stream. So every calling place in the code gets its own stream (mulberry32),
    // keyed by its position in the built file.
    const streams = new Map();
    const stream = key => { let a = seed >>> 0; for (let i = 0; i < key.length; i++) a = Math.imul(a ^ key.charCodeAt(i), 16777619) >>> 0;
      return () => { a = (a + 0x6D2B79F5) >>> 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; };
    Math.random = function random() {
      const lim = Error.stackTraceLimit; Error.stackTraceLimit = 2; const s = new Error().stack || ""; Error.stackTraceLimit = lim;
      const key = (s.split("\n")[2] || "").replace(/^.*\//, "");   // caller's "file.js:line:column"
      let f = streams.get(key); if (!f) streams.set(key, f = stream(key));
      return f();
    };
  }, [TIER, SEED]);
  const S = e => page.evaluate(e);
  // per frame: time since the last frame, draw calls, triangles and resolution scale of the frame just drawn
  const sample = ms => page.evaluate(ms => new Promise(res => {
    const d = [], c = [], t = [], sc = []; let last = performance.now(); const end = last + ms, info = TacSim.renderer.info.render;
    const f = now => { d.push(now - last); c.push(info.calls); t.push(info.triangles); sc.push(TacSim.dynRes.scale); last = now; if (now < end) requestAnimationFrame(f); else res({ d: d.slice(5), c: c.slice(5), t: t.slice(5), sc: sc.slice(5) }); };
    requestAnimationFrame(f);
  }), ms);

  const run = { scenes: {}, load: { beforeRun: gate } };
  const t0 = Date.now();
  const ls = await otherLoad(async () => {
    await page.goto(BASE, { waitUntil: "load", timeout: 120000 });   // the seeding makes this load slow (see above)
    await page.waitForFunction(() => window.TacSim && TacSim.renderer.info.render.frame > 10, null, { timeout: 120000 });
  });
  run.startupMs = startupMs;
  run.startupSeededMs = Date.now() - t0;   // the seeded page (warm cache, slowed by the seeding): information only
  run.load.startup = loadInfo(lp);
  if (LOAD_GATE && busyReasons(lp, "startup", gate).length) throw new Error("machine busy during start-up: " + busyReasons(lp, "startup", gate).join("; "));
  await page.click("#ok"); await wait(500);
  run.tier = await S("TacSim.quality.tier");
  run.gpu = await S(`(() => { const gl = TacSim.renderer.getContext(), x = gl.getExtension("WEBGL_debug_renderer_info"); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })()`);
  await S(`TacSim.clockState.live = false; TacSim.setWeather("clear"); TacSim.setTimeOfDay(9)`);
  if (PIN_RES) await S(`TacSim.dynRes.min = 1; TacSim.dynRes.scale = 1; TacSim.renderer.setPixelRatio(TacSim.baseRatio ? TacSim.baseRatio() : Math.min(devicePixelRatio, TacSim.quality.settings.pixelRatio)); TacSim.renderer.setSize(innerWidth, innerHeight)`);
  await wait(1000);
  run.pixels = await S("TacSim.renderer.domElement.width + 'x' + TacSim.renderer.domElement.height");   // pixels actually drawn

  for (const [name, go] of SCENES) {
    await go(page); await wait(1500);
    let l = await otherLoad(() => sample(5000)), again = false;
    if (LOAD_GATE && busyReasons(l, "during", gate).length) {   // pause until quiet, then measure the same scene again (once)
      console.log(`   ${name}: ${busyReasons(l, "during", gate).join("; ")}; pausing`);
      const g = await waitIdle("measuring " + name + " again", "during", gate);
      if (!g.ok) throw new Error(`machine busy during ${name}: ${g.reason}`);
      l = await otherLoad(() => sample(5000)); again = true;
      if (busyReasons(l, "during", gate).length) throw new Error(`machine busy during ${name} (measured twice): ${busyReasons(l, "during", gate).join("; ")}`);
    }
    const s = l.out;
    run.scenes[name] = { load: loadInfo(l), measuredAgain: again,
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
  return run;
}

const report = { machine, comparable, settings: { tier: TIER, runs: RUNS, uncapped: UNCAPPED, pinnedResolution: PIN_RES, seed: SEED, weather: "clear", time: "09:00", environment: "village",
  loadGate: LOAD_GATE ? { maxOtherCpu: MAX_OTHER_CPU, maxOtherGpu: MAX_OTHER_GPU, minFreeMBBefore: MIN_FREE_MB_BEFORE, minFreeMBDuring: MIN_FREE_MB_DURING,
    maxOtherCpuRiseWhileMeasuring: MAX_OTHER_CPU_RISE, maxPageInPerS: MAX_PAGE_IN, idleWaitS: IDLE_WAIT_S, method: WIN ? "Windows performance counters, own processes excluded" : "whole machine, before runs only" } : false,
  consistency: { maxSpreadPct: MAX_SPREAD_PCT, orMs: MAX_SPREAD_MS } }, discarded: [], errors: [],
  budgets: { medianMs: MEDIAN_MS, p90Ms: P90_MS, drawCalls: CALLS, triangles: TRIS, startupMs: STARTUP_MS, distMB: DIST_MB }, distMB, sizes: {} };
let sessionDone = false;   // the long-session memory check runs once, in the first valid run
try {
  for (const [w, h] of SIZES) {
    const key = w + "x" + h, runs = [];
    console.log(`\n== ${key} ==`);
    for (let attempt = 1; runs.length < RUNS && attempt <= RUNS + 2; attempt++) {
      const gate = await waitIdle(`run ${attempt}`);
      if (!gate.ok) { report.discarded.push({ size: key, attempt, reason: "machine busy before the run: " + gate.reason, load: gate }); console.log(`run ${attempt} not started: ${gate.reason}`); continue; }
      let r;
      try { r = await oneRun(w, h, !sessionDone, gate); }
      catch (e) { report.discarded.push({ size: key, attempt, reason: e.message.split("\n")[0] }); console.log(`run ${attempt} discarded: ${e.message.split("\n")[0]}`); continue; }
      runs.push(r); if (r.session) sessionDone = true;
      console.log(`run ${attempt}: start-up ${r.startupMs} ms, tier ${r.tier}` + (r.pixels ? `, drawing ${r.pixels}` : "") + (LOAD_GATE ? `, other programs ${gate.otherCpu}% CPU, ${gate.otherGpu ?? "?"}% GPU, ${gate.freeMB} MB free` : ""));
      for (const [n, s] of Object.entries(r.scenes)) console.log(`   ${n}: median ${s.medianMs} ms (${s.fps} fps), p90 ${s.p90Ms}, ${s.callsMax} draws, ${Math.round(s.trisMax / 1000)}k tris, scale ${Math.round(s.minScale * 100)}%` + (LOAD_GATE ? `, other CPU ${s.load.otherCpu ?? "?"}%` + (s.measuredAgain ? " (measured again)" : "") : ""));
    }
    if (runs.length < RUNS) { report.errors.push(`${key}: only ${runs.length} of ${RUNS} runs were valid (see discarded)`); check(`${key}: enough valid runs`, false, `${runs.length} of ${RUNS}`); }
    if (!runs.length) continue;
    report.sizes[key] = { gpu: runs[0].gpu, runs, summary: {} };
    check(`${key}: quality tier in use`, runs.every(r => r.tier === TIER), runs.map(r => r.tier).join(","));
    const su = runs.map(r => r.startupMs);
    check(`${key}: start-up to first frames`, q(su, .5) <= STARTUP_MS, `median ${q(su, .5)} ms, range ${Math.min(...su)}-${Math.max(...su)}, budget ${STARTUP_MS}`);
    for (const [name] of SCENES) {
      const all = runs.map(r => r.scenes[name]), med = all.map(s => s.medianMs);
      const spread = r1(Math.max(...med) - Math.min(...med));
      const sm = { medianMs: q(med, .5), medianSpreadMs: spread, spreadPct: Math.round(spread / q(med, .5) * 100), fps: Math.round(1000 / q(med, .5)),
        p90Ms: Math.max(...all.map(s => s.p90Ms)), callsMax: Math.max(...all.map(s => s.callsMax)), trisMax: Math.max(...all.map(s => s.trisMax)),
        minScale: Math.min(...all.map(s => s.minScale)) };
      report.sizes[key].summary[name] = sm;
      // runs that disagree by more than 25% (and 2 ms) mean the machine, not the trainer, set the numbers
      if (runs.length > 1) check(`${key} ${name}: runs agree`, spread <= Math.max(MAX_SPREAD_MS, sm.medianMs * MAX_SPREAD_PCT / 100),
        `medians ${med.join(", ")} ms, spread ${spread} ms (${sm.spreadPct}%)`);
      check(`${key} ${name}: frame time`, sm.medianMs <= MEDIAN_MS && sm.p90Ms <= P90_MS,
        `median ${sm.medianMs} ms (${sm.fps} fps)` + (RUNS > 1 ? `, spread ${sm.medianSpreadMs} ms` : "") + `, worst p90 ${sm.p90Ms} ms` + (sm.minScale < 1 ? `, resolution fell to ${Math.round(sm.minScale * 100)}%` : ""));
      check(`${key} ${name}: draw calls and triangles`, sm.callsMax <= CALLS && sm.trisMax <= TRIS, `${sm.callsMax} draws (budget ${CALLS}), ${Math.round(sm.trisMax / 1000)}k tris (budget ${TRIS / 1000}k)`);
    }
    const ses = (runs.find(r => r.session) || {}).session;
    if (ses) check("GPU memory stops growing over a long session", ses.afterRound7.g <= ses.afterRound1.g * GROWTH && ses.afterRound7.t <= ses.afterRound1.t + 4,
      `after 1 round: ${ses.afterRound1.g} geometries, ${ses.afterRound1.t} textures, JS heap ${ses.afterRound1.heapMB} MB; after 7: ${ses.afterRound7.g}, ${ses.afterRound7.t}, ${ses.afterRound7.heapMB} MB`);
  }
} catch (e) { check("no exception", false, e.message); report.errors.push(e.message); }
await browser.close();
if (sampler) sampler.stop();
const failed = results.filter(x => !x).length;
report.passed = results.length - failed; report.checks = results.length;
// a run that stopped early is not a baseline: keep it, but never under the requested name
report.complete = report.errors.length === 0;
const outFile = OUT && (report.complete ? OUT : OUT.replace(/(\.json)?$/, ".incomplete.json"));
if (outFile) { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + "\n"); console.log("\nWrote " + outFile); }
console.log(`\n${results.length - failed}/${results.length} passed` + (comparable ? "" : "  (NOT comparable: battery or power-saving plan)"));
process.exit(failed ? 1 : 0);
