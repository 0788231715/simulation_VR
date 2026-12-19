// Part D browser check: the vehicle fleet, the squad and their orders in Explore, in each environment.
//   BASE=http://localhost:8000/ [ENVS=savannah,village,jungle] [OUT=dir for screenshots] [TIER=low] node tests/vehicles.mjs
// Fails on page errors. Measures draw calls and triangles with the fleet shown (budget: Low tier, Part A §19).
import { chromium } from "playwright-core";

const BASE = process.env.BASE, OUT = process.env.OUT, TIER = process.env.TIER || "low";
const ENVS = (process.env.ENVS || "savannah,village,jungle").split(",");
const CALLS = 250, TRIS = 500000;
let passed = 0, failed = 0;
const check = (name, ok, info = "") => { ok ? passed++ : failed++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { try { localStorage.setItem("tacsim_menu_autohide", "0"); } catch (e) { /* storage blocked */ } });
const errors = [];
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error" && !/Failed to load resource|ERR_CONNECTION|\/api\//.test(m.text())) errors.push(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);
const shot = async name => {
  if (!OUT) return;
  await ev(() => { document.getElementById("ui").style.visibility = "hidden"; });
  await page.screenshot({ path: OUT + "/" + name + ".png" });
  await ev(() => { document.getElementById("ui").style.visibility = ""; });
};

async function budget() {
  return ev(async () => {
    let calls = 0, tris = 0; const info = TacSim.renderer.info.render, frame = () => new Promise(r => requestAnimationFrame(r));
    for (let k = 0; k < 8; k++) { TacSim.st.yaw = k * Math.PI / 4; for (let f = 0; f < 4; f++) { await frame(); calls = Math.max(calls, info.calls); tris = Math.max(tris, info.triangles); } }
    TacSim.st.yaw = 0;
    return { calls, tris };
  });
}
const hold = async (key, ms) => { await page.keyboard.down(key); await wait(ms); await page.keyboard.up(key); };

try {
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => window.TacSim && window.TacSim.world.env, null, { timeout: 60000 });
  await page.click("#ok"); await wait(300);
  await page.selectOption("#qual", TIER); await wait(300);
  await ev(() => { TacSim.radio.quiet = true; });

  for (const id of ENVS) {
    await ev(id => TacSim.loadEnvironment(id), id);
    await page.waitForFunction(id => TacSim.world.id === id && !TacSim.envLoading(), id, { timeout: 90000 });
    await page.click('[data-a="explore"]'); await wait(1500);
    const d = await ev(() => TacSim.fleet.describe());
    const types = new Set(d.vehicles.map(v => v.type));
    check(`${id}: fleet built (${d.buildMs} ms)`, d.vehicles.length >= 8, `${d.vehicles.length} vehicles: ${[...types].join(", ")}; route ${d.layout.route} pts, ${d.layout.park} park spots, ${d.layout.high} overwatch spots`);
    check(`${id}: aircraft, armour, medical and transport present`, ["heli", "medevac", "uav", "quad", "mbt", "antitank", "ambulance", "truck"].every(t => types.has(t)), [...types].join(","));
    const sq = await ev(() => TacSim.squad.describe());
    check(`${id}: squad of four formed`, sq.members.length === 4 && sq.order === "follow");
    // the AI moves things: let it run, then compare
    const before = Object.fromEntries(d.vehicles.map(v => [v.id, [v.x, v.z, v.y]]));
    await wait(9000);
    const after = await ev(() => TacSim.fleet.describe());
    const moved = after.vehicles.filter(v => before[v.id] && Math.hypot(v.x - before[v.id][0], v.z - before[v.id][1], v.y - before[v.id][2]) > 3).map(v => v.type);
    check(`${id}: AI vehicles and aircraft move`, moved.includes("uav") && moved.length >= 2, moved.join(","));
    if (id === "savannah" || id === "village") check(`${id}: convoy drives the road`, after.vehicles.some(v => v.task === "convoy" && Math.abs(v.speed) > 1) || moved.some(t => ["truck", "lmv", "tanker", "apc"].includes(t)), after.vehicles.filter(v => v.task === "convoy").map(v => v.type + " " + v.speed).join("; "));
    const b = await budget();
    check(`${id}: within ${CALLS} draw calls and ${TRIS / 1000}k triangles with the fleet (${TIER})`, b.calls <= CALLS && b.tris <= TRIS, `${b.calls} draws, ${Math.round(b.tris / 1000)}k tris`);
    await shot(id + "-explore");

    // squad orders
    await page.keyboard.press("KeyF"); await wait(200);
    let o = await ev(() => TacSim.squad.order); check(`${id}: F makes the squad hold`, o === "hold");
    await page.keyboard.press("KeyY"); await wait(200);
    o = await ev(() => TacSim.squad.order); check(`${id}: Y regroups`, o === "regroup");
    await page.keyboard.press("KeyB"); await wait(200);
    o = await ev(() => TacSim.squad.order); check(`${id}: B takes cover`, o === "cover");
    await ev(() => { TacSim.st.pitch = -.25; }); await page.keyboard.press("KeyG"); await wait(4000);
    const mv = await ev(() => ({ order: TacSim.squad.order, moving: TacSim.squad.members.filter(m => m.state !== "idle").length, target: TacSim.squad.target }));
    check(`${id}: G sends the squad by bounds`, (mv.order === "move" || mv.order === "hold") && !!mv.target, `${mv.order}, ${mv.moving} moving`);
    await page.keyboard.press("KeyF"); await wait(300);   // follow again

    // the trainee's drone
    await page.keyboard.press("KeyU"); await wait(300);
    await hold("Space", 2500);
    const dr = await ev(() => { const v = TacSim.fleet.player; return v && { type: v.type, agl: v.s.y - TacSim.world.env.height(v.s.x, v.s.z) }; });
    check(`${id}: U launches the trainee's drone and Space climbs`, dr && dr.type === "quad" && dr.agl > 4, dr && dr.agl.toFixed(1) + " m");
    await shot(id + "-drone");
    await page.keyboard.press("KeyE"); await wait(500);
    check(`${id}: E returns control from the drone`, await ev(() => !TacSim.fleet.player));

    // get into a parked ground vehicle and drive it
    const car = await ev(() => {
      const v = TacSim.fleet.vehicles.find(v => v.ai.task === "parked" && !["mbt"].includes(v.type) && v.def.motion === "ground") || TacSim.fleet.vehicles.find(v => v.def.motion === "ground" && Math.abs(v.s.speed) < .5);
      if (!v) return null;
      const r = v.def.radius + 1.2; TacSim.rig.position.set(v.x + r, TacSim.world.env.height(v.x + r, v.z), v.z);
      return { id: v.id, type: v.type, x: v.x, z: v.z };
    });
    if (car) {
      await wait(600);
      const prompt = await ev(() => document.getElementById("usePrompt").textContent);
      check(`${id}: the prompt offers to get in`, /Get in/.test(prompt), prompt.slice(0, 80));
      await page.keyboard.press("KeyE"); await wait(400);
      const inCar = await ev(() => TacSim.fleet.player && TacSim.fleet.player.id);
      check(`${id}: E gets into the ${car.type}`, inCar === car.id);
      await hold("KeyW", 3000);
      const dv = await ev(() => { const v = TacSim.fleet.player; return { d: Math.hypot(v.x - v.s.x0 || 0, 0), x: v.x, z: v.z, sp: v.s.speed, aboard: TacSim.squad.aboard }; });
      check(`${id}: W drives it`, Math.hypot(dv.x - car.x, dv.z - car.z) > 3, `${Math.hypot(dv.x - car.x, dv.z - car.z).toFixed(1)} m, ${(dv.sp * 3.6).toFixed(0)} km/h, squad aboard ${dv.aboard}`);
      await shot(id + "-driving");
      await hold("KeyS", 1000); await wait(800);
      await page.keyboard.press("KeyT"); await wait(300); await shot(id + "-cockpit");
      await page.keyboard.press("KeyE"); await wait(500);
      const out = await ev(() => ({ p: TacSim.fleet.player, rot: TacSim.rig.rotation.y }));
      check(`${id}: E gets out (stopped)`, !out.p && out.rot === 0);
    }
    // the squad boards a truck, an APC and the utility helicopter and is seen riding along (sitting, or in the hatches)
    for (const type of ["truck", "apc", "heli"]) {
      const v = await ev(type => {
        const f = TacSim.fleet, env = TacSim.world.env, v = f.vehicles.find(v => v.type === type);
        if (!v) return null;
        v.ai.task = "parked"; v.s.speed = 0;
        if (v.def.motion === "rotor" && !v.s.landed) {   // bring it down on the landing zone
          const [lx, lz] = f.layout.lz; Object.assign(v.s, { x: lx, z: lz, y: env.height(lx, lz), vy: 0, landed: true, pitch: 0, roll: 0 }); f.place(v);
        }
        const r = v.def.radius + 1.5, x = v.x + r, z = v.z;
        TacSim.rig.position.set(x, env.height(x, z), z);
        TacSim.squad.order = "follow"; TacSim.squad.members.forEach((m, i) => { m.x = x + 2 + i; m.z = z + 3; m.left = false; m.goal = null; m.busy = null; });
        f.enter(v);
        return { id: v.id };
      }, type);
      if (!v) { console.log(`INFO ${id}: no ${type} standing still to board`); continue; }
      await page.waitForFunction(() => TacSim.squad.aboard === 4, null, { timeout: 15000 }).catch(() => {});
      await wait(600);
      const r = await ev(() => { const d = TacSim.squad.describe(); return { aboard: d.aboard, seen: d.members.filter(m => m.seen).length }; });
      const want = type === "apc" ? 2 : 4;
      check(`${id}: the squad rides in the ${type}, ${want} seen`, r.aboard === 4 && r.seen === want, `${r.aboard} aboard, ${r.seen} seen`);
      await ev(() => { TacSim.fleet.view = "chase"; TacSim.st.yaw = .35; TacSim.st.pitch = -.35; }); await wait(300); await shot(id + "-riding-" + type);
      await ev(() => { TacSim.st.yaw = 0; TacSim.st.pitch = 0; TacSim.fleet.exit(); }); await wait(500);
      const out = await ev(() => ({ aboard: TacSim.squad.aboard, shown: TacSim.squad.members.every(m => m.g.visible && Math.abs(m.g.rotation.x) < 1e-6) }));
      check(`${id}: the squad gets out of the ${type} upright`, out.aboard === 0 && out.shown);
    }
    // fly the utility helicopter
    const heli = await ev(() => { const v = TacSim.fleet.vehicles.find(v => (v.type === "heli" || v.type === "medevac") && v.s.landed); if (!v) return null; TacSim.fleet.enter(v); return v.id; });
    if (heli) {
      await hold("Space", 4000); await page.keyboard.down("KeyW"); await wait(3000); await page.keyboard.up("KeyW");
      const hv = await ev(() => { const v = TacSim.fleet.player; return { agl: v.s.y - TacSim.world.env.height(v.s.x, v.s.z), sp: v.s.speed }; });
      check(`${id}: the helicopter lifts off and flies`, hv.agl > 10 && hv.sp > 3, `${hv.agl.toFixed(0)} m, ${(hv.sp * 3.6).toFixed(0)} km/h`);
      await shot(id + "-helicopter");
      await ev(() => TacSim.fleet.exit(true));
    }
    // a training casualty near the squad: the medic goes to treat it
    const cas = await ev(() => { const r = TacSim.rig.position, env = TacSim.world.env; for (let k = 0; k < 40; k++) { const x = r.x + 12 + k, z = r.z + 6; if (env.walkable(x, z, 1)) return !!TacSim.fleet.addCasualty(x, z); } return false; });
    await wait(4000);
    const md = await ev(() => { const m = TacSim.squad.members.find(m => m.medic), r = TacSim.rig.position; return { busy: !!m.busy, mounted: m.mounted, order: TacSim.squad.order, d: Math.round(Math.hypot(m.x - r.x, m.z - r.z)), aboard: TacSim.squad.aboard, player: TacSim.fleet.player && TacSim.fleet.player.id }; });
    check(`${id}: the medic goes to a casualty nearby`, cas && md.busy, JSON.stringify(md));
    // across country: the tank changes position; an ambulance drives to a casualty away from the road; the
    // patrol vehicle patrols where there is no road
    const ow = await ev(() => {
      const f = TacSim.fleet, nav = f.buildNav(Infinity), ms = nav.buildMs;
      const tank = f.vehicles.find(v => v.ai.task === "overwatch"); if (tank) tank.ai.move = 0;
      return { ms: Math.round(ms), open: nav.walkableCells, tank: tank && { id: tank.id, x: tank.x, z: tank.z } };
    });
    check(`${id}: vehicle navigation grid`, ow.open > 500, `${ow.open} drivable cells, built in ${ow.ms} ms`);
    const amb = await ev(() => {
      const f = TacSim.fleet, env = TacSim.world.env, a = f.vehicles.find(v => v.type === "ambulance");
      if (!a || a.ai.task !== "casevac") return null;
      if (a.ai.cas) a.ai.cas.by = "test"; Object.assign(a.ai, { state: "ready", cas: null, path: null });   // free it from earlier missions
      for (let k = 0; k < 200; k++) {   // a drivable point 50-120 m away, at least 40 m from the road
        const ang = k * 2.4, d = 50 + (k % 8) * 10, x = a.x + Math.cos(ang) * d, z = a.z + Math.sin(ang) * d;
        if (f.vnav.isWalkable(x, z) && env.walkable(x, z, 1) && (!f.layout.route || f.nearRoute({ x, z }) > 40)) {
          f.casualties.forEach(c => { c.by = c.by || "test"; });
          const c = f.addCasualty(x, z); f.dispatch(0);
          return { id: a.id, x: a.x, z: a.z, state: a.ai.state, offroad: !!a.ai.offroad, by: c.by, d: Math.round(Math.hypot(x - a.x, z - a.z)) };
        }
      }
      return { none: true };
    });
    if (amb && !amb.none) check(`${id}: ambulance sent across country to a casualty off the road`, amb.state === "out" && amb.offroad && amb.by === amb.id, `${amb.d} m away`);
    await wait(1500);
    const planned = await ev(t => { const v = t && TacSim.fleet.vehicles.find(v => v.id === t.id); return !!(v && v.ai.path); }, ow.tank);
    await wait(13500);
    const moved2 = await ev(ids => Object.fromEntries(ids.filter(Boolean).map(i => { const v = TacSim.fleet.vehicles.find(v => v.id === i.id); return [i.id, v ? Math.round(Math.hypot(v.x - i.x, v.z - i.z)) : -1]; })), [ow.tank, amb && !amb.none ? amb : null]);
    if (ow.tank && planned) check(`${id}: the tank or anti-tank vehicle moves to a new position across country`, moved2[ow.tank.id] > 8, moved2[ow.tank.id] + " m");
    else if (ow.tank) console.log(`INFO ${id}: no drivable route between the armour positions here, so the tank stays in position`);
    if (amb && !amb.none) check(`${id}: the ambulance drives across country`, moved2[amb.id] > 15, moved2[amb.id] + " m");
    const pat = await ev(() => { const v = TacSim.fleet.vehicles.find(v => v.ai.task === "patrol"); return v ? { odo: Math.round(v.s.odo) } : null; });
    if (pat) check(`${id}: patrol vehicle patrols across country (no road here)`, pat.odo > 10, pat.odo + " m driven");
    // engine sounds: after a key press the nearest running AI vehicles are heard, panned and faded with distance
    const snd = await ev(async () => {
      const f = TacSim.fleet, v = f.vehicles.find(v => v.type === "truck" || v.type === "apc"), env = TacSim.world.env;
      v.ai.task = "patrol"; v.ai.wait = 999;   // engine running, standing
      TacSim.rig.position.set(v.x + 12, env.height(v.x + 12, v.z), v.z);
      await new Promise(r => setTimeout(r, 400));
      return { audio: f.describe().audio, heard: f.describe().heard, id: v.id };
    });
    check(`${id}: engine sounds of the AI vehicles nearby`, snd.audio && snd.heard.some(h => h.id === snd.id && h.loud > .5) && snd.heard.length <= 3, snd.heard.map(h => h.type + " " + h.d + " m").join(", "));
    const radio = await ev(() => TacSim.radio.log.length);
    check(`${id}: radio messages logged`, radio >= 5, radio + " messages");
  }
  // leaving Explore removes the squad and hides the fleet
  await page.click('[data-a="arm"]'); await wait(500);
  const gone = await ev(() => ({ squad: TacSim.squad.members.length, shown: TacSim.fleet.group ? TacSim.fleet.group.visible : false }));
  check("leaving Explore hides the fleet and stands the squad down", gone.squad === 0 && !gone.shown);
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  check("test ran to the end", false, e.message);
} finally {
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
