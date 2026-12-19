// Phase 4 browser check: every environment loads through the engine, can be explored, reports its metadata,
// stays within the draw-call and triangle budgets while looking around, and unloads cleanly when switching.
//   BASE=http://localhost:8000/ [ENVS=jungle,urban,desert] [OUT=dir for screenshots] [TIER=low] node tests/environments.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE, OUT = process.env.OUT, TIER = process.env.TIER || "low";
const ENVS = (process.env.ENVS || "jungle,urban,desert,savannah,mountain,agricultural,wetland,camp").split(",");
const CALLS = 250, TRIS = 500000;
let passed = 0, failed = 0;
const check = (name, ok, info = "") => { ok ? passed++ : failed++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { try { localStorage.setItem("tacsim_menu_autohide", "0"); } catch (e) { /* storage blocked */ } });   // this test drives the toolbar directly
const errors = [];
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);

// Most draw calls and triangles seen while turning a full circle in four steps (shadow pass included)
async function budget() {
  return ev(async () => {
    let calls = 0, tris = 0; const info = TacSim.renderer.info.render, frame = () => new Promise(r => requestAnimationFrame(r));
    for (let k = 0; k < 8; k++) { TacSim.st.yaw = k * Math.PI / 4; for (let f = 0; f < 4; f++) { await frame(); calls = Math.max(calls, info.calls); tris = Math.max(tris, info.triangles); } }
    return { calls, tris };
  });
}

try {
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => window.TacSim && window.TacSim.world.env, null, { timeout: 60000 });
  await page.click("#ok"); await wait(300);
  await page.selectOption("#qual", TIER); await wait(300);

  for (const id of ENVS) {
    const t0 = Date.now();
    await ev(id => TacSim.loadEnvironment(id), id);
    await page.waitForFunction(id => TacSim.world.id === id && !TacSim.envLoading(), id, { timeout: 60000 });
    const d = await ev(() => { const e = TacSim.world.env.describe(); return { id: e.id, name: e.name, zones: e.zones.length, water: e.water.length, inter: e.interactions.length, colliders: e.colliders, roads: e.roads.length, sounds: e.sounds.length, lamps: e.lamps, stats: e.stats, profile: e.profile, ms: TacSim.world.env.loadMs }; });
    check(`${id}: loads through the engine`, d.id === id, `${d.ms} ms build, ${Date.now() - t0} ms with page`);
    check(`${id}: has zones, obstacles, interactions, roads/paths, sounds`, d.zones >= 2 && d.colliders > 50 && d.inter >= 2 && d.roads >= 1 && d.sounds >= 1, `${d.zones} zones, ${d.colliders} obstacles, ${d.inter} points, ${d.roads} roads, ${d.sounds} sounds, ${d.lamps} lamps`);
    check(`${id}: own lighting, sound and climate profile`, d.profile.ambience !== "rural" && d.profile.climate.surface !== "soil", `${d.profile.ambience}, ${d.profile.climate.tempDay} °C day, surface ${d.profile.climate.surface}`);
    const meta = await ev(id => TacSim.environments().find(i => i.id === id), id);
    check(`${id}: metadata for the selection screen`, !!(meta.summary && meta.climate && meta.size && meta.features?.length), meta.size);

    await page.click('[data-a="explore"]'); await wait(800);
    const sp = await ev(() => { const r = TacSim.rig.position, env = TacSim.world.env; return { x: r.x, z: r.z, y: r.y, g: env.height(r.x, r.z), ok: env.walkable(r.x, r.z), surf: env.surface(r.x, r.z) }; });
    check(`${id}: spawn point is walkable ground`, sp.ok && Math.abs(sp.y - sp.g) < .5, `surface ${sp.surf}`);
    await page.keyboard.down("KeyW"); await wait(1200); await page.keyboard.up("KeyW"); await wait(300);
    const p1 = await ev(() => [TacSim.rig.position.x, TacSim.rig.position.z]);
    check(`${id}: walking moves the trainee`, Math.hypot(p1[0] - sp.x, p1[1] - sp.z) > .8);
    const q = await ev(() => { const r = TacSim.rig.position; return TacSim.world.env.query(r.x, r.z, 15); });
    check(`${id}: spatial query around the trainee`, typeof q.surface === "string" && Array.isArray(q.obstacles), `${q.surface}, ${q.obstacles.length} obstacles, ${q.interactions.length} points within 15 m`);
    const nav = await ev(() => { const env = TacSim.world.env, r = TacSim.rig.position, p = [...env.interactions.values()].find(p => Math.hypot(p.x - r.x, p.z - r.z) > 15) || [...env.interactions.values()][0]; const t = performance.now(); const path = env.findPath(r.x, r.z, p.x, p.z); return { ok: !!path && path.length > 1, to: p.label, ms: Math.round(performance.now() - t), build: env.nav.buildMs }; });
    check(`${id}: navigation path to an interaction point`, nav.ok, `to ${nav.to}; grid ${nav.build} ms, path ${nav.ms} ms`);
    await wait(500);
    const b = await budget();
    check(`${id}: within ${CALLS} draw calls and ${TRIS / 1000}k triangles (${TIER}, looking around)`, b.calls <= CALLS && b.tris <= TRIS, `${b.calls} draws, ${Math.round(b.tris / 1000)}k tris`);
    if (OUT) {
      for (const [k, yaw, pitch] of [["a", 0, -.05], ["b", 2.4, .05]]) {
        await ev(([y, p]) => { TacSim.st.yaw = y; TacSim.st.pitch = p; }, [yaw, pitch]); await wait(700);
        await page.screenshot({ path: `${OUT}/phase4-${id}-${k}.png` });
      }
    }
    if (process.env.PREVIEWS) {   // clean preview image for the selection screen (controls hidden)
      await page.addStyleTag({ content: "#ui,#hud,#envnote,#fps,#usePrompt,#task{visibility:hidden!important}" });
      await ev(() => { TacSim.st.yaw = .6; TacSim.st.pitch = .02; }); await wait(800);
      await page.screenshot({ path: `${process.env.PREVIEWS}/${id}.jpg`, type: "jpeg", quality: 70, clip: { x: 0, y: 0, width: 1280, height: 720 }, scale: "css" });
      await ev(() => document.querySelectorAll("style").forEach(s => { if (s.textContent.includes("#usePrompt,#task")) s.remove(); }));
    }
    console.log("   stats", JSON.stringify(d.stats));
  }

  // switching back unloads. The first visit fills shared caches (textures, shader programs, character models),
  // so compare a second round of visits with the first: nothing may keep growing.
  const mem = () => ev(() => ({ geo: TacSim.renderer.info.memory.geometries, tex: TacSim.renderer.info.memory.textures }));
  const visit = async id => { await ev(id => TacSim.loadEnvironment(id), id); await page.waitForFunction(id => TacSim.world.id === id && !TacSim.envLoading(), id, { timeout: 60000 }); await wait(600); };
  await visit("village"); const first = await mem();
  for (const id of ENVS) await visit(id);
  await visit("village"); const second = await mem();
  check("switching environments frees the previous one (no growth over a second round)", second.geo <= first.geo + 3 && second.tex <= first.tex + 1, `after round 1: ${first.geo} geometries, ${first.tex} textures; after round 2: ${second.geo}, ${second.tex}`);
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) { check("run completed", false, e.message); }
await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
