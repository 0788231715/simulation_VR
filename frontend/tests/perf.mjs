// Performance budget check on the real GPU (target machine: Intel HD 620, 8 GB, Low quality tier).
// Measures frame times in every scene, start-up time, GPU resources after a long session and the size of the
// built trainer. Run it on the target machine, plugged in (on battery Windows lowers the graphics clock), with
// nothing else heavy running.
//
//   BASE=http://localhost:8000/ node tests/perf.mjs          (TIER=low|medium|high, default low)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE, TIER = process.env.TIER || "low";
if (!BASE) { console.error("Set BASE"); process.exit(2); }
// Budgets. Median frame time: 50 fps or better. 90th percentile: no worse than 30 fps.
const MEDIAN_MS = 20, P90_MS = 33.4, STARTUP_MS = 8000, DIST_MB = 12, GROWTH = 1.25;
const results = [];
const check = (name, ok, info = "") => { results.push(!!ok); console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// size of the built trainer (what a browser downloads in total)
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const size = d => fs.readdirSync(d, { withFileTypes: true }).reduce((a, e) => a + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
if (fs.existsSync(dist)) { const mb = size(dist) / 1048576; check("built trainer size", mb <= DIST_MB, mb.toFixed(1) + " MB, budget " + DIST_MB); }

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(t => { try { localStorage.setItem("tacsim_quality", t); localStorage.setItem("tacsim_environment", "village"); } catch (e) { /* */ } }, TIER);
const S = e => page.evaluate(e);

// frame times over `ms` milliseconds, measured with requestAnimationFrame inside the page
const frames = ms => page.evaluate(ms => new Promise(res => {
  const d = []; let last = performance.now(); const end = last + ms;
  const f = now => { d.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else res(d.slice(5)); };
  requestAnimationFrame(f);
}), ms);
const stats = d => { const s = [...d].sort((a, b) => a - b), q = p => s[Math.min(s.length - 1, Math.floor(s.length * p))]; return { median: q(.5), p90: q(.9), fps: Math.round(1000 / q(.5)) }; };

try {
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => window.TacSim && TacSim.renderer.info.render.frame > 10, null, { timeout: 30000 });
  check("start-up to first frames", Date.now() - t0 <= STARTUP_MS, (Date.now() - t0) + " ms, budget " + STARTUP_MS);
  await page.click("#ok"); await wait(1500);
  check("quality tier in use", (await S("TacSim.quality.tier")) === TIER, await S("TacSim.quality.tier"));

  const scenes = [
    ["armoury", async () => { await page.click('[data-a="arm"]'); await page.keyboard.press("Digit1"); }],
    ["standing targets", async () => { await page.click('[data-a="stand"]'); }],
    ["moving targets", async () => { await page.click('[data-a="move"]'); }],
    ["bench drill", async () => { await page.click('[data-a="dis"]'); }],
    ["FIBUA, moving through the town", async () => { await page.click('[data-a="fibua"]'); await wait(2000); await S("document.activeElement.blur()"); await page.keyboard.down("KeyW"); }],
    ["equipment viewer", async () => { await page.keyboard.up("KeyW"); await page.click("#eqvBtn"); }],
  ];
  for (const [name, go] of scenes) {
    await go(); await wait(1500);
    const s = stats(await frames(5000));
    check(name + ": frame time", s.median <= MEDIAN_MS && s.p90 <= P90_MS, `median ${s.median.toFixed(1)} ms (${s.fps} fps), p90 ${s.p90.toFixed(1)} ms`);
  }
  await page.click("#eqvClose");

  // a long session: every mode many times and the viewer. Things built on first use stay (shared materials,
  // character bodies, viewer lighting), so count after one round and check the count stops growing.
  const round = async () => {
    for (const a of ["stand", "move", "dis", "asm", "fibua", "arm"]) { await page.click(`[data-a="${a}"]`); await wait(a === "fibua" ? 900 : 250); }
    await page.click("#eqvBtn"); for (const id of ["smg", "mortar", "ak47"]) await page.selectOption("#eqvW", id); await page.click("#eqvClose");
    await page.click('[data-a="arm"]'); await wait(800);
    return page.evaluate(() => ({ g: TacSim.renderer.info.memory.geometries, t: TacSim.renderer.info.memory.textures }));
  };
  const m0 = await round();
  let m1 = m0; for (let r = 0; r < 6; r++) m1 = await round();
  check("GPU memory stops growing over a long session", m1.g <= m0.g * GROWTH && m1.t <= m0.t + 4,
    `after 1 round: ${m0.g} geometries, ${m0.t} textures; after 7: ${m1.g}, ${m1.t}`);
} catch (e) { check("no exception", false, e.message); }
await browser.close();
const failed = results.filter(x => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
