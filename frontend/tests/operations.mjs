// Integration gaps 1, 3 and 5 (browser check): every 3D operation sets up in its recommended environment, its task
// points respond, objectives can be met, the after-action review is produced and the result is saved to the server.
// A generic driver walks the trainee to each task point and uses it (E, or a choice), several rounds, the way a
// trainee would; it does not know the right answers, so the scores vary — what is checked is that everything works.
// Also: the radio model (signal, queue, relay, runner) and leaving an operation cleanly.
//   BASE=http://localhost:8000/ [OPS=flood,fire] [TIER=low] node tests/operations.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE, TIER = process.env.TIER || "low", ONLY = process.env.OPS ? process.env.OPS.split(",") : null;
let passed = 0, failed = 0;
const check = (name, ok, info = "") => { ok ? passed++ : failed++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { try { localStorage.setItem("tacsim_menu_autohide", "0"); } catch (e) { /* storage blocked */ } });
const errors = [];
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);

// One round of the generic driver: go to every task point and use it; choice points get option `pick`
const drive = pick => ev(async pick => {
  const T = TacSim, a = T.ops.active; if (!a) return 0;
  let used = 0;
  for (const p of [...a.points]) {
    if (!T.ops.active) break;
    T.rig.position.x = p.x + .4; T.rig.position.z = p.z + .4; T.rig.position.y = T.world.env.height(p.x, p.z);
    T.world.env.interact(p.id);                                          // E first (inspect, register, ...)
    if (p.choices && T.ops.active) T.ops.choose(p, Math.min(pick, p.choices.length - 1));   // then a choice, as on screen
    used++;
    await new Promise(r => requestAnimationFrame(r));
  }
  return used;
}, pick);

// Scripted walkthroughs for the operations driven by movement, squad orders, vehicles or the radio rather than
// task points: they do what a trainee would (walk there, give the order, drive, send the message), quickly.
const frames = "const step = async (n = 10, dt = .5) => { for (let i = 0; i < n; i++) { TacSim.ops.update(dt); TacSim.comms.update(dt); await new Promise(r => requestAnimationFrame(r)); } };" +
  "const go = (x, z) => { const T = TacSim; T.rig.position.set(x, T.world.env.height(x, z), z); };";
const fn = body => new Function("return (async () => {" + frames + body + "})()");
const WALK = {
  // to the missing person (a role-player), then first aid at the point that appears
  search: fn("const p = TacSim.ops.describe().people[0]; go(p.x + 1, p.z); await step(4); return 1;"),
  // trainee and squad to each waypoint under a move-by-bounds order, then regroup
  leadership: fn(`const T = TacSim, ms = T.ops.active.markers; let n = 0;
    for (const m of ms) { T.squad.order = "move"; go(m.x, m.z); for (const s of T.squad.members) { s.x = m.x + (s.i - 1.5); s.z = m.z + 1; } await step(3); n++; }
    T.squad.order = "regroup"; await step(3); return n;`),
  // into a patrol vehicle, driven to the drive point; back out
  vehicles: fn(`const T = TacSim, F = T.fleet, m = T.ops.active.markers[0], v = F.vehicles.find(v => v.type === "lmv");
    if (!v) return 0; go(v.x, v.z); F.enter(v); v.s.x = v.x = m.x; v.s.z = v.z = m.z; await step(3); F.exit(true); return 1;`),
  // radio check at the base, to the observation point, location report, the failure, back to the base, situation report
  comms: fn(`const T = TacSim, C = T.comms, b = C.base(), m = T.ops.active.markers[0];
    go(b.x + 3, b.z + 3); await step(2); C.send("check"); await step(4);
    go(m.x, m.z); await step(2); C.send("locstat"); await step(4);
    await step(70);                                            // 35 s of exercise time: the interference starts
    go(b.x + 3, b.z + 3); await step(4); C.send("sitrep"); await step(6); return 3;`),
};

try {
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => window.TacSim && window.TacSim.world.env, null, { timeout: 60000 });
  await page.click("#ok"); await wait(300);
  await page.selectOption("#qual", TIER); await page.fill("#sn", "Ops Tester"); await wait(200);
  // the Operations dialog lists every operation, grouped by category
  await page.click("#opsBtn"); await wait(300);
  const listed = await ev(() => [...document.querySelectorAll("#opsPanel [data-op]")].map(b => b.dataset.op));
  const cats = await ev(() => document.querySelectorAll("#opsPanel h3").length);
  check("Operations dialog lists the 3D operations in catalogue categories", listed.length >= 20 && cats === 8, `${listed.length} operations, ${cats} categories`);
  await page.keyboard.press("Escape");
  const meta = await ev(() => TacSim.opsMeta());
  const covered = new Set(meta.flatMap(m => m.codes));
  const catalogue = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9", "A10", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "D1", "D2", "D3", "D4", "D5", "D6", "E1", "E2", "E3", "E4", "E5", "E6", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "H1", "H2", "H3", "H4", "H5", "H6", "H7", "H8", "H9", "H10"].map(c => "OP-" + c);
  const env3d = ["OP-A1", "OP-A2", "OP-A3", "OP-A4", "OP-A5", "OP-A6", "OP-A7", "OP-H4"];   // the environments and the armoury/drills themselves
  const missing = catalogue.filter(c => !covered.has(c) && !env3d.includes(c));
  check("every operations-catalogue entry (B1-H10) has a 3D operation; A1-A7 and H4 are the environments and drills", missing.length === 0, missing.join(", ") || `${covered.size} codes covered`);

  // group by the first recommended environment, so each environment loads once
  const byEnv = {};
  for (const m of meta) if (!ONLY || ONLY.includes(m.id)) (byEnv[m.envs[0]] ||= []).push(m);
  for (const [env, group] of Object.entries(byEnv)) {
    await ev(id => TacSim.loadEnvironment(id), env);
    await page.waitForFunction(id => TacSim.world.id === id && !TacSim.envLoading(), env, { timeout: 90000 });
    await page.click('[data-a="explore"]'); await wait(600);
    for (const m of group) {
      const r = await ev(id => { const x = TacSim.startOp(id); return x; }, m.id);
      await wait(300);
      const s = await ev(() => TacSim.ops.describe());
      check(`${m.id}: sets up in ${env}`, !!s && s.objectives.length >= 2 && s.points.length + s.markers.length >= 1, s ? `${s.objectives.length} objectives, ${s.points.length} task points, ${s.markers.length} markers, ${s.people.length} role-players` : String(r));
      if (!s) continue;
      const task = await ev(() => document.getElementById("task").textContent);
      check(`${m.id}: objectives shown in the task panel`, task.includes("Operation:") && task.includes("☐"));
      let used = WALK[m.id] ? await ev(WALK[m.id]) : 0;
      for (let round = 0; round < 6; round++) { used += await drive(round % 3); await wait(150); }
      const after = await ev(() => TacSim.ops.describe());
      const met = after ? after.objectives.filter(o => o.count > 0).length : -1;
      check(`${m.id}: task points respond and objectives progress`, used > 0 && (met > 0 || !after), `${used} uses, ${met} objectives with progress`);
      const rep = await ev(async () => { const p = new Promise(res => { const off = TacSim.ops.on((t, d) => { if (t === "saved") { off(); res(d); } }); setTimeout(() => res(TacSim.ops.last), 20000); }); if (TacSim.ops.active) TacSim.ops.finish("abandoned"); return p; });
      check(`${m.id}: after-action review and saved result`, !!rep && typeof rep.score === "number" && Array.isArray(rep.objectives) && rep.saved === true, rep ? `score ${rep.score}%, ${rep.rating}, saved ${rep.saved}` : "");
      const clean = await ev(id => ({ active: !!TacSim.ops.active, pts: [...TacSim.world.env.interactions.keys()].filter(k => k.startsWith("op-" + id + "-")).length, waters: [...TacSim.world.env.waters.keys()].filter(k => k.startsWith("op-")).length, aar: !document.getElementById("opsPanel").hidden }), m.id);
      check(`${m.id}: ends cleanly (points, water and props removed)`, !clean.active && clean.pts === 0 && clean.waters === 0 && clean.aar, JSON.stringify(clean));
      await page.keyboard.press("Escape"); await wait(100);
    }
  }

  // ---- the radio model
  await ev(() => TacSim.loadEnvironment("mountain"));
  await page.waitForFunction(() => TacSim.world.id === "mountain" && !TacSim.envLoading(), null, { timeout: 90000 });
  await page.click('[data-a="explore"]'); await wait(800);
  const c1 = await ev(() => { const C = TacSim.comms, env = TacSim.world.env, b = C.base(); const near = C.signal(b.x + 5, b.z + 5); let far = 1, at = null;
    for (let i = 0; i < 400 && far > .08; i++) { const a = i * 2.4, d = 120 + i, x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d; if (env.walkable(x, z)) { const s = C.signal(x, z); if (s < far) { far = s; at = [x, z]; } } }
    return { near, far, at }; });
  check("radio: strong next to the base, blocked or out of range somewhere in the hills", c1.near > .75 && c1.far <= .08, `near ${c1.near.toFixed(2)}, weakest ${c1.far.toFixed(2)}`);
  const c2 = await ev(async ([x, z]) => {
    const T = TacSim, C = T.comms; T.rig.position.set(x, T.world.env.height(x, z), z); C._t = 0; C.update(.6);
    const failed = C.send("sitrep"), queued = C.queue.length;
    const runner = C.sendRunner(); const r = !!C.runner;
    C.relayKits = 1; const relay = C.setRelay();
    return { failed, queued, runner, r, relay, relays: C.relays.length };
  }, c1.at);
  check("radio: no signal → message queued, runner sent, relay set up", c2.queued === 1 && c2.r && c2.relays === 1, `${c2.failed.slice(0, 40)}… | ${c2.runner} | ${c2.relay.slice(0, 50)}`);
  await page.keyboard.press("KeyR"); await wait(200);
  const panel = await ev(() => { const el = document.getElementById("radioPanel"); return el && !el.hidden ? el.textContent : ""; });
  check("radio: R opens the radio menu with the signal and the options", panel.includes("Radio · signal") && panel.includes("Send a runner"), panel.slice(0, 70));
  await page.keyboard.press("KeyR");

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  check("operations test ran to the end", false, e.message);
} finally {
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}
