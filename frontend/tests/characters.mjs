// Phase 7 browser check: the character system. Categories per environment, schedules, navigation with collision,
// movement states (turning, walking, running, stopping), sleeping and waking, talking to the trainee, using an
// interaction point, distant characters drawn instanced, entity limits, cleanup on unload, frame budget.
//   BASE=http://localhost:8000/ [OUT=dir for screenshots] [TIER=low] node tests/characters.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE, OUT = process.env.OUT, TIER = process.env.TIER || "low";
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
const load = async id => { await ev(id => TacSim.loadEnvironment(id), id); await page.waitForFunction(id => TacSim.world.id === id && !TacSim.envLoading() && TacSim.population.env === id, id, { timeout: 90000 }); };
const until = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 200 }).then(() => true, () => false);

try {
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => window.TacSim && window.TacSim.world.env, null, { timeout: 60000 });
  await page.click("#ok"); await wait(300);
  await page.selectOption("#qual", TIER); await wait(300);
  await page.waitForFunction(() => TacSim.population.count > 0, null, { timeout: 60000 });

  // village: residents with daily schedules on the navigation grid
  await ev(() => { TacSim.clockState.hours = 9; });
  const v0 = await ev(() => TacSim.population.describe());
  check("village: residents placed", v0.length >= 6 && v0.every(c => c.category === "civilian"), v0.length + " characters");
  await wait(6000);
  const v1 = await ev(() => { const env = TacSim.world.env; return TacSim.population.describe().map(c => ({ ...c, blocked: env.colliders.blocked(c.x, c.z, .15), danger: env.zones.has(c.x, c.z, "danger"), g: env.height(c.x, c.z) })); });
  const moved = v1.filter(c => { const a = v0.find(o => o.id === c.id); return a && Math.hypot(a.x - c.x, a.z - c.z) > 1; }).length;
  check("village: people move between places", moved >= 2, moved + " moved in 6 s; states " + [...new Set(v1.map(c => c.state))].join(","));
  check("village: nobody inside an obstacle or the range danger area", v1.every(c => !c.blocked && !c.danger));
  check("village: feet on the ground", v1.filter(c => c.visible).every(c => Math.abs(c.y - c.g) < .4));
  check("village: activities come from the schedule", v1.every(c => c.activity), [...new Set(v1.map(c => c.activity))].join(","));

  // jungle: a training camp population
  await load("jungle");
  const j = await ev(() => ({ chars: TacSim.population.describe(), places: TacSim.population.places() }));
  const cats = [...new Set(j.chars.map(c => c.category))];
  check("jungle: roles of a training camp", ["trainee", "instructor", "medic", "engineer", "logistics"].every(c => cats.includes(c)), cats.join(", "));
  check("jungle: places from the environment", j.places.some(p => p.kind === "object") && j.places.some(p => p.kind === "work") && j.places.some(p => p.kind === "social"), j.places.length + " places");
  const sched = await ev(() => { const t = TacSim.population.chars.find(c => c.category === "trainee"); return [5.9, 7, 9, 12.4, 17.5, 23].map(h => TacSim.population.activityAt(t.id, h + t.shift).act); });
  check("jungle: trainee day (fitness, meal, training, meal, recreation, sleep)", sched.join() === "fitness,meal,work,meal,social,sleep", sched.join());

  // one character sent across the camp: path around obstacles, turning, walking, stopping, arrival
  const goal = await ev(() => {
    const env = TacSim.world.env, P = TacSim.population, c = P.spawn("trainee", 40, -40, { fixed: true });
    window._probe = { id: c.id, states: new Set(), blocked: 0, maxSpeed: 0 };
    const go = () => { const ch = P.chars.find(x => x.id === _probe.id); if (!ch) return; _probe.states.add(ch.state); _probe.maxSpeed = Math.max(_probe.maxSpeed, ch.speed); if (env.colliders.blocked(ch.x, ch.z, .1)) _probe.blocked++; requestAnimationFrame(go); };
    requestAnimationFrame(go);
    c.yaw = 0; P.goTo(c, 52, -70, { task: "working" });   // facing away from the goal: turns first
    return [52, -70];
  });
  const arrived = await until(g => { const c = TacSim.population.chars.find(x => x.id === _probe.id); return c && !c.goal && Math.hypot(c.x - g[0], c.z - g[1]) < 1.2; }, goal, 60000);
  const pr = await ev(() => { const c = TacSim.population.chars.find(x => x.id === _probe.id); return { states: [..._probe.states], blocked: _probe.blocked, max: _probe.maxSpeed, state: c.state, x: c.x, z: c.z }; });
  check("movement: reaches a destination 30 m away by a path", arrived, `at ${pr.x.toFixed(1)}, ${pr.z.toFixed(1)}`);
  check("movement: turning, walking and stopping states", ["turning", "walking", "stopping"].every(s => pr.states.includes(s)), pr.states.join(","));
  check("movement: never inside an obstacle on the way", pr.blocked === 0, pr.blocked + " frames");
  check("animation: works at the destination", pr.state === "working", pr.state);
  await ev(() => TacSim.population.goTo(_probe.id, 30, -50, { run: true }));
  await until(() => { const c = TacSim.population.chars.find(x => x.id === _probe.id); return c.state === "running"; }, null, 15000);
  const run = await ev(() => TacSim.population.chars.find(x => x.id === _probe.id).speed);
  check("movement: running", run > 2, run.toFixed(2) + " m/s");

  // night: everyone goes home and sleeps (hidden); morning: they come out again
  await ev(() => { TacSim.clockState.hours = 2.5; for (const c of TacSim.population.chars) { c.fixed = false; c.home = [c.x, c.z]; c.goal = null; c.activity = null; c.shift = 0; } });
  const slept = await until(() => TacSim.population.describe().filter(c => c.hidden).length >= TacSim.population.count - 1, null, 20000);
  check("schedule: asleep at night (hidden, not drawn)", slept, (await ev(() => TacSim.population.describe().filter(c => c.hidden).length)) + " of " + (await ev(() => TacSim.population.count)));
  await ev(() => { TacSim.clockState.hours = 9; });
  const woke = await until(() => TacSim.population.describe().filter(c => !c.hidden && c.activity && c.activity !== "sleep").length >= TacSim.population.count - 1, null, 20000);
  check("schedule: up and at work in the morning", woke, (await ev(() => [...new Set(TacSim.population.describe().map(c => c.activity))].join(","))));

  // character-to-object: an engineer at an interaction point uses or inspects it
  const used = await ev(() => {
    const P = TacSim.population, o = P.places().find(p => p.kind === "object");
    const c = P.spawn("engineer", o.x + 3, o.z, { fixed: true });
    P.goTo(c, o.x, o.z, { task: "interacting" });
    window._eng = c.id; return o.label;
  });
  await until(() => { const c = TacSim.population.chars.find(x => x.id === _eng); return c && !c.goal; }, null, 20000);
  const eng = await ev(() => TacSim.population.chars.find(x => x.id === _eng).state);
  check("interaction: character at an object plays the interaction animation", eng === "interacting", used + ": " + eng);
  // the population's own engineers record what they used during their inspect hours
  await ev(() => { TacSim.clockState.hours = 9; });
  const objLog = await until(() => TacSim.population.log.some(l => /used|inspected/.test(l.text)), null, 60000);
  check("interaction: scheduled inspections recorded", objLog, (await ev(() => (TacSim.population.log.find(l => /used|inspected/.test(l.text)) || {}).text || "none")));

  // talking to a character in Explore mode
  await page.click('[data-a="explore"]'); await wait(800);
  await ev(() => { const c = TacSim.population.chars.find(x => x.id === _probe.id); c.fixed = true; c.goal = null; c.path = null; TacSim.rig.position.set(c.x + 1.2, TacSim.world.env.height(c.x + 1.2, c.z), c.z); });
  await wait(700);
  const prompt = await ev(() => { const e = document.getElementById("usePrompt"); return e && !e.hidden ? e.textContent : ""; });
  check("interaction: contextual prompt next to a character", /Talk \(E\)/.test(prompt), prompt.slice(0, 60));
  await ev(() => { TacSim.st.yaw = Math.PI / 2; TacSim.st.pitch = -.1; });   // look at the character
  await page.keyboard.press("KeyE"); await wait(1200);
  const talk = await ev(() => ({ log: TacSim.explore.log.filter(l => l.type === "talk").map(l => l.text), state: TacSim.population.chars.find(x => x.id === _probe.id).state }));
  check("interaction: talking (the character stops, faces the trainee and says what it is doing)", talk.log.length === 1 && talk.state === "talking" && /until \d\d:\d\d/.test(talk.log[0]), talk.log[0]);
  if (OUT) await page.screenshot({ path: OUT + "/jungle-talk.png" });

  // distance: far characters are drawn as one instanced mesh
  await ev(() => { TacSim.rig.position.set(-200, TacSim.world.env.height(-200, 200), 200); });
  await wait(800);
  const far = await ev(() => ({ far: TacSim.population.farDrawn, skinned: TacSim.population.describe().filter(c => c.visible).length }));
  check("performance: distant characters drawn instanced", far.far > 0 && far.skinned === 0, far.far + " instanced, " + far.skinned + " skinned");

  // limits and removal
  const lim = await ev(() => { const P = TacSim.population, n0 = P.count; let made = 0; while (P.spawn("civilian") && made < 100) made++; const n1 = P.count; const id = P.chars[P.chars.length - 1].id; const ok = P.remove(id); return { n0, n1, after: P.count, ok }; });
  check("performance: entity count capped at twice the tier's number", lim.n1 === ({ low: 10, medium: 16, high: 24 }[TIER] * 2), `${lim.n0} -> ${lim.n1}`);
  check("removal: a character can be removed", lim.ok && lim.after === lim.n1 - 1);
  for (let i = 0; i < lim.n1 - lim.n0; i++) await ev(() => TacSim.population.remove(TacSim.population.chars[TacSim.population.chars.length - 1].id));

  // frame budget with the camp population near the camera (the tier's number: the two test characters are removed)
  await ev(() => { TacSim.population.remove(_probe.id); TacSim.population.remove(_eng); });
  await ev(() => { TacSim.rig.position.set(40, TacSim.world.env.height(40, -40), -34); });
  await wait(1500);
  const b = await ev(async () => {
    let calls = 0, tris = 0; const info = TacSim.renderer.info.render, frame = () => new Promise(r => requestAnimationFrame(r));
    for (let k = 0; k < 8; k++) { TacSim.st.yaw = k * Math.PI / 4; for (let f = 0; f < 4; f++) { await frame(); calls = Math.max(calls, info.calls); tris = Math.max(tris, info.triangles); } }
    return { calls, tris };
  });
  check("performance: within 250 draw calls and 500k triangles with characters", b.calls <= 250 && b.tris <= 500000, `${b.calls} calls, ${Math.round(b.tris / 1000)}k triangles`);
  if (OUT) await page.screenshot({ path: OUT + "/jungle-camp.png" });

  // cleanup on unload, and a new population for the next environment
  await load("urban");
  const u = await ev(() => ({ n: TacSim.population.count, cats: [...new Set(TacSim.population.describe().map(c => c.category))], jungleLeft: TacSim.scene.getObjectsByProperty("name", "population").length }));
  check("cleanup: switching environment replaces the population", u.jungleLeft === 1 && u.cats.includes("vendor"), u.n + " in urban: " + u.cats.join(", "));
  await ev(() => TacSim.loadEnvironment("plain")); await page.waitForFunction(() => TacSim.world.id === "plain" && !TacSim.envLoading(), null, { timeout: 30000 });
  check("cleanup: no characters on plain ground", (await ev(() => TacSim.population.count)) === 0);
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  check("unexpected: " + e.message, false);
} finally {
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
