// The vehicle fleet in Explore (Part D, stages 3 and 4): drones, a surveillance UAV, helicopters, armour, anti-tank,
// medical and transport vehicles moving in the loaded environment, driven by the AI, and any of them can be taken
// over by the trainee (E next to a vehicle, U launches the trainee's own drone, the ground control station flies
// the UAV). Built per environment from what the environment offers:
//   base        the trainee's start point (or group.userData.motorPool.base)
//   park        flat, clear spots near the base for parked vehicles
//   lz, aid     a helicopter landing zone and an aid post with its own landing zone
//   route       the longest drivable road (3.5 m or wider) near the base, for convoys and the ambulance
// AI tasks: convoy (trucks, tanker, patrol vehicle and APC drive the route keeping their distance), overwatch (tank
// and anti-tank vehicle in positions on high ground, turrets scanning), circuit (utility helicopter flies a
// circuit and lands), escort (armed reconnaissance helicopter watches over the helicopter or the area), casevac
// (medevac helicopter and ambulance collect training casualties and take them to the aid post), drone overwatch
// (quadcopter hovers over the trainee's squad), orbit (UAV circles high over the area).
// Training casualties appear from time to time: the squad medic treats them; the trainee can evacuate them too.
// Everything is training content: nothing fires, and casualties are exercise role-players.
import * as THREE from "three";
import { VEHICLES, FLEET, isAir, canCarry } from "./catalogue.js";
import { makeVehicle } from "./models.js";
import { makeState, step, driveTo, flyTo, forward } from "./motion.js";
import { squad, sectorName } from "./squad.js";
import { radio } from "./radio.js";
import { scene, rig, cam, setFov } from "../render/scene.js";
import { st, keys, $ } from "../core/state.js";
import { quality } from "../render/quality.js";
import { daylight } from "../render/environment.js";
import { onEnvironment } from "../world/engine/engine.js";
import { audioCtx } from "../core/audio.js";
import { disposeTree, keep } from "../render/dispose.js";
import { rng } from "../world/noise.js";

const SURFACE_PACE = { road: 1, asphalt: 1, murram: 1, gravel: .95, pavement: .9, concrete: 1, path: .75, grass: .8, soil: .75, sand: .55, silt: .6, mud: .45, rock: .6, water: .35, moss: .7 };
const VIEW_NAMES = { chase: "chase camera", cockpit: "driver's or pilot's seat", sensor: "sensor camera" };
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---- the environment as the motion code sees it ------------------------------------------------------------------------
function worldOf(env) {
  return {
    height: (x, z) => env.height(x, z),
    collide: (x, z, r) => env.collide(x, z, r),
    water: (x, z) => env.waterDepth(x, z),
    closed: (x, z) => env.zones.has(x, z, "danger") || env.zones.has(x, z, "no_go"),
    pace: (x, z) => SURFACE_PACE[env.surface(x, z)] ?? .8,
    limit: 650,
  };
}

function flat(env, x, z, r) {
  if (env.zones.has(x, z, "danger") || env.zones.has(x, z, "no_go") || env.waterDepth(x, z) > .02) return false;
  const h = env.height(x, z);
  for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) if (Math.abs(env.height(x + dx, z + dz) - h) > r * .14) return false;
  return !env.colliders.blocked(x, z, r) && !env.roadAt(x, z);
}
// Flat, clear spots in rings around (cx, cz): up to n, r metres clear, spacing apart (and from `avoid`)
export function findSpots(env, cx, cz, { n = 1, r = 4, spacing = 10, minR = 6, maxR = 180, avoid = [] } = {}) {
  const out = [];
  for (let R = minR; R <= maxR && out.length < n; R += 5) {
    const steps = Math.max(8, Math.floor(TAU * R / 6));
    for (let i = 0; i < steps && out.length < n; i++) {
      const a = i / steps * TAU + R * .37, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
      if (out.concat(avoid).some(([px, pz]) => Math.hypot(px - x, pz - z) < spacing)) continue;
      if (flat(env, x, z, r)) out.push([x, z]);
    }
  }
  return out;
}

// The heading with the most open ground ahead (vehicles are parked facing the way out)
function openYaw(env, x, z, r, fallback = 0) {
  let best = fallback, bd = -1;
  for (let i = 0; i < 16; i++) {
    const yaw = fallback + i / 16 * TAU, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let d = 0;
    for (let k = 3; k <= 30; k += 3) { const px = x + fx * k, pz = z + fz * k; if (!env.colliders.segmentClear(x + fx * 2, z + fz * 2, px, pz, r) || env.waterDepth(px, pz) > .6 || Math.abs(env.height(px, pz) - env.height(x, z)) > k * .4) break; d = k; }
    if (d > bd) { bd = d; best = yaw; }
  }
  return best;
}

function layout(env) {
  const hint = env.group?.userData.motorPool || {};
  const [bx, bz] = hint.base || env.def.spawn || [0, 0];
  const lz = hint.lz || findSpots(env, bx, bz, { r: 11, minR: 25, maxR: 220 })[0] || [bx + 40, bz];
  const med = env.zones.list.find(z => z.props?.facility === "medical" || /medical|health|aid post/i.test(z.label || ""));
  let aid = hint.aid || (med ? (med.shape.type === "circle" ? [med.shape.x, med.shape.z] : med.shape.type === "rect" ? [(med.shape.x0 + med.shape.x1) / 2, (med.shape.z0 + med.shape.z1) / 2] : null) : null);
  const aidLz = hint.aidLz || findSpots(env, ...(aid || lz), { r: 10, minR: 18, maxR: 200, spacing: 30, avoid: [lz] })[0] || [lz[0] - 35, lz[1]];
  aid ||= aidLz;
  const park = hint.park || findSpots(env, bx, bz, { n: 14, r: 3.6, spacing: 11, minR: 12, maxR: 160, avoid: [lz, aidLz] });
  // the longest stretch of drivable road within 320 m of the base
  let route = hint.route || null;
  if (!route) {
    let best = 0;
    for (const net of env.roads) for (const r of net.roads) {
      if (r.width < 3.5 || r.surface === "path") continue;
      const pts = r.pts.filter(([x, z]) => Math.hypot(x - bx, z - bz) < 320 && !env.zones.has(x, z, "danger"));
      const dense = [];   // points every ~12 m so the vehicles follow the curves
      for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [cx, cz] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(cx - ax, cz - az) / 12)); for (let k = 0; k < n; k++) dense.push([ax + (cx - ax) * k / n, az + (cz - az) * k / n]); }
      if (pts.length) dense.push(pts[pts.length - 1]);
      let len = 0; for (let i = 0; i < dense.length - 1; i++) len += Math.hypot(dense[i + 1][0] - dense[i][0], dense[i + 1][1] - dense[i][1]);
      if (len > best && len > 80) { best = len; route = dense; }
    }
  }
  // overwatch positions: the highest flat spots 60-220 m out
  const high = findSpots(env, bx, bz, { n: 40, r: 3, spacing: 25, minR: 60, maxR: 220, avoid: [lz, aidLz, ...park] })
    .sort((a, b) => env.height(b[0], b[1]) - env.height(a[0], a[1])).slice(0, 4);
  return { base: [bx, bz], lz, aid, aidLz, park, route, high };
}

// ---- training casualty marker: a person lying on an orange panel, a marker pole and a little orange smoke ---------------
let casualtyMats = null;
function casualtyMarker(x, y, z, rnd) {
  casualtyMats ||= { body: keep(new THREE.MeshStandardMaterial({ color: 0x4b5a32, roughness: .9 })), panel: keep(new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: .7, side: THREE.DoubleSide })),
    smoke: keep(new THREE.PointsMaterial({ color: 0xff8a3a, size: .9, transparent: true, opacity: .45, depthWrite: false })) };
  const g = new THREE.Group(); g.position.set(x, y, z); g.name = "casualty";
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.22, 1.2, 2, 6), casualtyMats.body); body.rotation.z = Math.PI / 2; body.position.y = .25; body.castShadow = true;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), casualtyMats.panel); panel.rotation.x = -Math.PI / 2; panel.position.set(0, .04, 0);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 2.4, 5), casualtyMats.body); pole.position.set(1.6, 1.2, 0);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(.6, .4), casualtyMats.panel); flag.position.set(1.9, 2.2, 0);
  const N = 40, p = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) p.set([(rnd() - .5) * 1.5, rnd() * 9, (rnd() - .5) * 1.5], i * 3);
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(p, 3));
  const smoke = new THREE.Points(sg, casualtyMats.smoke); smoke.position.set(2.5, 0, 1); smoke.frustumCulled = false;
  g.add(body, panel, pole, flag, smoke); g.userData.smoke = sg;
  return g;
}

// ---- sounds: the engine of the trainee's vehicle and the beat of the nearest helicopter ---------------------------------
const audio = { ready: false };
function startAudio() {
  if (audio.ready) return;
  const ctx = audioCtx(); if (!ctx) return;
  const engine = ctx.createOscillator(), ef = ctx.createBiquadFilter(), eg = ctx.createGain();
  engine.type = "sawtooth"; engine.frequency.value = 40; ef.type = "lowpass"; ef.frequency.value = 380; eg.gain.value = 0;
  engine.connect(ef); ef.connect(eg); eg.connect(ctx.destination); engine.start();
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
  const rf = ctx.createBiquadFilter(); rf.type = "lowpass"; rf.frequency.value = 420;
  const am = ctx.createGain(); am.gain.value = .5;
  const lfo = ctx.createOscillator(), lfoGain = ctx.createGain(); lfo.type = "square"; lfo.frequency.value = 4.6; lfoGain.gain.value = .5;
  lfo.connect(lfoGain); lfoGain.connect(am.gain);
  const rg = ctx.createGain(); rg.gain.value = 0;
  noise.connect(rf); rf.connect(am); am.connect(rg); rg.connect(ctx.destination); noise.start(); lfo.start();
  Object.assign(audio, { ready: true, ctx, engine, eg, rg, lfo });
}
function setAudio(engineHz, engineVol, rotorVol) {
  if (!audio.ready) return;
  const t = audio.ctx.currentTime;
  audio.engine.frequency.setTargetAtTime(engineHz, t, .2); audio.eg.gain.setTargetAtTime(engineVol, t, .3); audio.rg.gain.setTargetAtTime(rotorVol, t, .3);
}

// ---- the fleet --------------------------------------------------------------------------------------------------------
export const fleet = {
  env: null, group: null, vehicles: [], casualties: [], layout: null,
  player: null,          // the vehicle the trainee controls
  view: "chase",
  onFoot: null,          // where the trainee stood when flying a drone or the UAV from the ground
  next: 1, clock: 0, casualtyIn: 45, mapT: 0, hudT: 0, delivered: 0,
  gcs: null,             // ground control station position (fly the UAV from here)

  // Builds the fleet for the environment (once per environment); shown and run only in Explore
  ensure(env) {
    if (this.env === env && this.group) return;
    this.clear();
    if (!env) return;
    const t0 = performance.now();
    this.env = env; this.world = worldOf(env); this.rnd = rng(env.seed * 7919 + 3);
    this.group = new THREE.Group(); this.group.name = "fleet"; scene.add(this.group);
    const L = this.layout = layout(env), counts = FLEET[quality.tier] || FLEET.low;
    const parks = [...L.park], take = () => parks.shift() || null;
    const add = (type, x, z, yaw, ai) => {
      const obj = makeVehicle(type), s = makeState(type, x, z, yaw, this.world);
      const v = { id: type + "-" + this.next++, type, def: VEHICLES[type], s, obj, ai, get x() { return this.s.x; }, get z() { return this.s.z; }, get yaw() { return this.s.yaw; } };
      this.group.add(obj); this.vehicles.push(v); this.place(v);
      return v;
    };
    const [bx, bz] = L.base;
    // aircraft
    for (let i = 0; i < (counts.heli || 0); i++) { const p = i ? take() : L.lz; if (p) add("heli", p[0], p[1], this.rnd() * TAU, { task: "circuit", home: p, wait: 20 + i * 40 }); }
    if (counts.medevac) add("medevac", L.aidLz[0], L.aidLz[1], this.rnd() * TAU, { task: "casevac", home: L.aidLz, state: "ready" });
    for (let i = 0; i < (counts.escort || 0); i++) { const v = add("escort", bx + 200, bz, 0, { task: "escort", a: i * 3 }); v.s.y += 120; v.s.landed = false; }
    for (let i = 0; i < (counts.uav || 0); i++) { const v = add("uav", bx + 300, bz, Math.PI / 2, { task: "orbit", centre: [bx, bz], r: 320, alt: 260 }); v.s.y += 260; v.s.speed = VEHICLES.uav.speed; v.s.landed = false; }
    for (let i = 0; i < (counts.quad || 0); i++) { const p = take(); if (p) add("quad", p[0], p[1], 0, { task: "overwatch-drone", home: p, battery: VEHICLES.quad.endurance }); }
    // armour and anti-tank vehicles in positions on high ground, watching the approaches
    const highs = [...L.high];
    for (const type of ["mbt", "antitank"]) for (let i = 0; i < (counts[type] || 0); i++) {
      const p = highs.shift() || take(); if (!p) continue;
      add(type, p[0], p[1], Math.atan2(-(p[0] - bx), -(p[1] - bz)), { task: "overwatch", scan: this.rnd() * TAU });   // facing outwards
    }
    // the convoy on the route, or parked if the environment has no road for it
    const convoy = [];
    for (let i = 0; i < (counts.lmv || 0); i++) convoy.push("lmv");
    for (let i = 0; i < (counts.truck || 0); i++) convoy.push("truck");
    for (let i = 0; i < (counts.tanker || 0); i++) convoy.push("tanker");
    for (let i = 0; i < (counts.apc || 0); i++) convoy.push("apc");
    if (L.route && L.route.length > 4) {
      const lead = convoy.splice(0, Math.min(convoy.length, 5)), r = L.route;   // patrol vehicle leads, armour at the back
      lead.forEach((type, k) => {
        const i = Math.max(0, Math.min(r.length - 2, lead.length - 1 - k) * 2), [x, z] = r[i], [nx, nz] = r[i + 1];
        add(type, x, z, Math.atan2(-(nx - x), -(nz - z)), { task: "convoy", i: i + 1, dir: 1, pause: 0 });
      });
    }
    const parkYaw = (p, r) => openYaw(env, p[0], p[1], r, Math.atan2(-(p[0] - bx), -(p[1] - bz)) + Math.PI);
    for (const type of convoy) { const p = take(); if (p) add(type, p[0], p[1], parkYaw(p, VEHICLES[type].radius), { task: "parked" }); }
    if (counts.ambulance) { const p = findSpots(env, ...L.aid, { r: 3, minR: 6, maxR: 60, spacing: 10, avoid: [L.aidLz, ...parks, ...this.vehicles.map(v => [v.x, v.z])] })[0] || take(); if (p) add("ambulance", p[0], p[1], openYaw(env, p[0], p[1], 1.7), { task: "casevac", home: p, state: "ready" }); }
    // a parked vehicle of each kind the trainee may want to try, next to the start point, if not already near
    for (const type of ["lmv", "apc"]) if (!this.vehicles.some(v => v.type === type && v.ai.task === "parked")) { const p = take(); if (p) add(type, p[0], p[1], parkYaw(p, VEHICLES[type].radius), { task: "parked" }); }
    // ground control station for the UAV: a table with a laptop and an antenna next to the base
    const g = findSpots(env, bx, bz, { r: 1.5, minR: 5, maxR: 40, spacing: 4, avoid: L.park })[0] || [bx + 6, bz];
    this.gcs = { x: g[0], z: g[1] };
    const gcs = new THREE.Group(), M = c => new THREE.MeshStandardMaterial({ color: c, roughness: .8 });
    const tbl = new THREE.Mesh(new THREE.BoxGeometry(1.6, .06, .8), M(0x5a5040)); tbl.position.y = .78;
    const legs = new THREE.Mesh(new THREE.BoxGeometry(1.5, .76, .7), M(0x3a3a34)); legs.position.y = .38; legs.scale.set(1, 1, .1);
    const lap = new THREE.Mesh(new THREE.BoxGeometry(.4, .25, .02), M(0x1c1c1c)); lap.position.set(0, .95, .1); lap.rotation.x = -.3;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 3, 5), M(0x2a2a2a)); mast.position.set(.9, 1.5, -.3);
    gcs.add(tbl, legs, lap, mast); gcs.position.set(g[0], env.height(g[0], g[1]), g[1]); gcs.name = "ground-control-station";
    this.group.add(gcs); env.colliders.circle(g[0], g[1], .8, "table");
    this.group.visible = st.mode === "explore";
    this.buildMs = Math.round(performance.now() - t0);
  },

  clear() {
    this.exit(true);
    if (this.group) { scene.remove(this.group); disposeTree(this.group); }
    this.group = null; this.vehicles = []; this.casualties = []; this.env = null; this.layout = null; this.player = null;
    squad.casualties = null;
  },

  // ---- the trainee and the vehicles -------------------------------------------------------------------------------
  // The vehicle within reach of (x, z) (ground vehicles stopped or slow, aircraft landed), or null
  nearest(x, z, reach = 3) {
    let best = null, bd = Infinity;
    for (const v of this.vehicles) {
      if (v === this.player || v.ai.task === "orbit" || v.ai.personal) continue;
      if (isAir(v.type) ? !v.s.landed || v.s.y - this.env.height(v.x, v.z) > .5 : Math.abs(v.s.speed) > 3) continue;
      const d = Math.hypot(v.x - x, v.z - z) - v.def.radius;
      if (d < reach && d < bd) { bd = d; best = v; }
    }
    return best;
  },
  nearGcs(x, z) { return this.gcs && Math.hypot(this.gcs.x - x, this.gcs.z - z) < 2.2; },
  // What E would do here (for the prompt), or ""
  usePrompt(x, z) {
    if (this.player) return this.playerUsePrompt();
    const v = this.nearest(x, z);
    if (v) return "Get in: " + v.def.name + (v.ai.task !== "parked" ? " (its crew hands it over)" : "");
    if (this.nearGcs(x, z)) return "Ground control station: fly the surveillance UAV";
    return "";
  },
  playerUsePrompt() {
    const v = this.player, c = this.casualtyInReach(v);
    if (c) return c.cas ? "Load the casualty" : "";
    if (v.carrying && this.atAidPost(v)) return "Hand the casualty over to the aid post";
    if (v.ai.personal) return "Bring the drone back";
    if (v.type === "uav" || v.ai.fromGcs) return "Return control and stand up from the ground control station";
    if (v.type === "quad") return "Return control (the drone keeps watching over the squad)";
    if (isAir(v.type) && !v.s.landed) return "";
    if (!isAir(v.type) && Math.abs(v.s.speed) > 3) return "";
    return "Get out";
  },
  // E pressed in Explore: returns a message if the fleet handled it, else null
  use(x, z) {
    if (this.player) {
      const v = this.player, c = this.casualtyInReach(v);
      if (c && c.cas) return this.loadCasualty(v, c.cas);
      if (v.carrying && this.atAidPost(v)) return this.handOver(v);
      const remote = v.type === "uav" || v.type === "quad";
      if (isAir(v.type) && !v.s.landed && !remote) return "Land first (below 2 m/s, gently) before getting out.";
      if (!isAir(v.type) && Math.abs(v.s.speed) > 3) return "Stop the vehicle first.";
      return this.exit();
    }
    const v = this.nearest(x, z);
    if (v) return this.enter(v);
    if (this.nearGcs(x, z)) { const u = this.vehicles.find(v => v.type === "uav"); if (u) { u.ai.fromGcs = true; return this.enter(u); } }
    return null;
  },

  enter(v) {
    if (!v || this.player) return null;
    startAudio();
    this.player = v; v.ai.prev = v.ai.task; v.ai.task = "player";
    // an AI mission in progress is handed back: its casualty waits for someone else (one already aboard stays aboard)
    if (v.ai.cas && !v.ai.cas.evacuated) v.ai.cas.by = null;
    v.ai.cas = null; if (v.ai.state !== undefined) v.ai.state = v.ai.prev === "circuit" ? "ground" : "ready"; v.ai.wait = 30;
    this.onFoot = { x: rig.position.x, y: rig.position.y, z: rig.position.z, yaw: st.yaw + rig.rotation.y };
    this.view = v.type === "uav" || v.ai.fromGcs ? "sensor" : "chase"; st.yaw = 0; st.pitch = 0;
    const remote = v.type === "uav" || v.type === "quad";
    radio.say("You", remote ? "Taking control of the " + v.def.name.toLowerCase() + "." : "Mounted in the " + v.def.name.toLowerCase() + ".");
    if (!remote && canCarry(v.type) && squad.active && squad.order !== "hold") squad.mount(v);
    return "In control: " + v.def.name + ". " + v.def.controls;
  },

  // Leaves the vehicle (forced: when leaving Explore or the environment)
  exit(forced = false) {
    const v = this.player; if (!v) return null;
    this.player = null;
    const remote = v.type === "uav" || v.type === "quad";
    // back to the AI: drones resume their work; other vehicles resume theirs if left where they work, else stay parked
    const home = v.ai.home && Math.hypot(v.x - v.ai.home[0], v.z - v.ai.home[1]) < 30;
    const onRoute = this.layout?.route && this.nearRoute(v) < 15;
    if (v.ai.personal) v.ai.task = "return";
    else if (v.type === "uav") v.ai.task = "orbit";
    else if (v.type === "quad") v.ai.task = "overwatch-drone";
    else if (forced || v.ai.prev === "overwatch" || (home && (v.ai.prev === "circuit" || v.ai.prev === "casevac"))) v.ai.task = v.ai.prev;
    else if (v.ai.prev === "convoy" && onRoute) { v.ai.task = "convoy"; const r = this.layout.route; v.ai.i = r.reduce((b, pt, i) => Math.hypot(pt[0] - v.x, pt[1] - v.z) < Math.hypot(r[b][0] - v.x, r[b][1] - v.z) ? i : b, 0); }
    else v.ai.task = "parked";
    v.ai.fromGcs = false;
    rig.rotation.set(0, 0, 0); setFov(70);
    const f = this.onFoot;
    if (remote || forced) {
      if (f) { rig.position.set(f.x, f.y, f.z); st.yaw = f.yaw; }
    } else {
      // step out on the left side (or wherever there is room)
      const [fx, fz] = forward(v.yaw), env = this.env;
      for (const side of [-1, 1, 0]) {
        const off = v.def.radius + 1.2, x = side ? v.x + fz * off * side : v.x - fx * (v.def.length / 2 + 1.5), z = side ? v.z - fx * off * side : v.z - fz * (v.def.length / 2 + 1.5);
        const p = env.collide(x, z, .35);
        if (env.walkable(p.x, p.z) || side === 0) { rig.position.set(p.x, env.height(p.x, p.z), p.z); break; }
      }
      st.yaw = v.yaw;
      if (squad.vehicle === v) squad.dismount(v);
    }
    st.pitch = 0; this.onFoot = null;
    setAudio(40, 0, 0);
    if (!forced) radio.say("You", remote ? "Control returned." : "Dismounted from the " + v.def.name.toLowerCase() + ".");
    return remote ? "Control returned. You are back on foot." : "You got out of the " + v.def.name.toLowerCase() + ".";
  },

  // U: the trainee's own small drone, launched from where they stand
  launchDrone() {
    if (!this.env || this.player) return null;
    const own = this.vehicles.find(v => v.ai.personal);
    if (own) return this.enter(own);
    const [fx, fz] = forward(st.yaw), x = rig.position.x + fx * 1.5, z = rig.position.z + fz * 1.5;
    const obj = makeVehicle("quad"), s = makeState("quad", x, z, st.yaw, this.world);
    const v = { id: "quad-own", type: "quad", def: VEHICLES.quad, s, obj, ai: { task: "player", personal: true, battery: VEHICLES.quad.endurance }, get x() { return this.s.x; }, get z() { return this.s.z; }, get yaw() { return this.s.yaw; } };
    this.group.add(obj); this.vehicles.push(v); this.place(v);
    const msg = this.enter(v); this.view = "sensor";
    return msg;
  },

  // ---- casualties ------------------------------------------------------------------------------------------------
  addCasualty(x, z) {
    const env = this.env, rnd = this.rnd;
    if (x === undefined) {
      // 50-140 m from the trainee (on foot) or the base, on walkable ground, away from roads' centre lines
      const ox = this.onFoot?.x ?? rig.position.x, oz = this.onFoot?.z ?? rig.position.z;
      for (let i = 0; i < 60; i++) {
        const a = rnd() * TAU, d = 50 + rnd() * 90, px = ox + Math.cos(a) * d, pz = oz + Math.sin(a) * d;
        if (env.walkable(px, pz, 1) && !env.zones.has(px, pz, "danger")) { x = px; z = pz; break; }
      }
      if (x === undefined) return null;
    }
    const c = { id: "cas-" + this.next++, x, z, treated: false, evacuated: false, by: null, t: 0 };
    c.obj = casualtyMarker(x, env.height(x, z), z, rnd); this.group.add(c.obj);
    this.casualties.push(c); squad.casualties = this.casualties;
    const ox = this.onFoot?.x ?? rig.position.x, oz = this.onFoot?.z ?? rig.position.z;
    radio.say("Control", "Training casualty reported " + Math.round(Math.hypot(x - ox, z - oz)) + " m " + sectorName(Math.atan2(-(x - ox), -(z - oz))) + " of you (orange smoke). Medic to treat; casualty evacuation on standby.");
    return c;
  },
  casualtyInReach(v) {
    if (!v.def.medical && !canCarry(v.type)) return null;
    if (v.carrying) return null;
    const air = isAir(v.type);
    if (air && !v.s.landed) return null;
    if (!air && Math.abs(v.s.speed) > 1.5) return null;
    const cas = this.casualties.find(c => !c.evacuated && Math.hypot(c.x - v.x, c.z - v.z) < (air ? 35 : v.def.radius + 10));
    return cas ? { cas } : null;
  },
  loadCasualty(v, c) {
    c.evacuated = true; c.by = v.id; v.carrying = c; c.obj.visible = false;
    radio.say(v.def.medical ? "Medic" : "You", "Casualty loaded" + (c.treated ? " (treated)" : " (not yet treated: treat on the way)") + ". Moving to the aid post.");
    return "Casualty loaded. Take it to the aid post (the + on the map).";
  },
  atAidPost(v) {
    const L = this.layout, d = Math.min(Math.hypot(v.x - L.aid[0], v.z - L.aid[1]), Math.hypot(v.x - L.aidLz[0], v.z - L.aidLz[1]));
    return d < (isAir(v.type) ? 30 : 25) && (isAir(v.type) ? v.s.landed : Math.abs(v.s.speed) < 1.5);
  },
  handOver(v) {
    const c = v.carrying; v.carrying = null; this.delivered++;
    this.group.remove(c.obj); disposeTree(c.obj); this.casualties.splice(this.casualties.indexOf(c), 1);
    radio.say("Aid post", "Casualty received. Thank you. Evacuated so far: " + this.delivered + ".");
    return "Casualty handed over to the aid post.";
  },

  // ---- every frame ------------------------------------------------------------------------------------------------
  // input: { mx, mz } from the keyboard or pad (strafe, forward = -1); pad: the gamepad reading
  update(dt, t, input = {}, pad = null) {
    const show = st.mode === "explore" && !!this.group;
    if (this.group) this.group.visible = show;
    if (!show) { if (this.player) this.exit(true); setAudio(40, 0, 0); return; }
    this.clock += dt;
    // casualties appear from time to time (at most two waiting)
    if ((this.casualtyIn -= dt) <= 0) { this.casualtyIn = 150 + this.rnd() * 90; if (this.casualties.filter(c => !c.evacuated).length < 2) this.addCasualty(); }
    this.dispatch(dt);
    for (const c of this.casualties) { const p = c.obj.userData.smoke.attributes.position; for (let i = 0; i < p.count; i++) { let y = p.getY(i) + dt * (1 + i % 3 * .4); if (y > 9) y = 0; p.setY(i, y); p.setX(i, p.getX(i) + dt * .4); if (p.getX(i) > 4) p.setX(i, -1); } p.needsUpdate = true; }
    const eye = rig.position;
    for (const v of this.vehicles) {
      const inp = v === this.player ? this.playerInput(input, pad) : this.think(v, dt);
      if (inp) step(v.s, inp, dt, this.world);
      if (v.ai.battery !== undefined && !v.s.landed) v.ai.battery -= dt;
      this.place(v, t, eye);
    }
    this.separate();
    if (this.player) this.camera(this.player, dt);
    // sound: own engine, and the nearest helicopter's rotor beat
    let rotor = 0;
    for (const v of this.vehicles) if (v.def.motion === "rotor" && (!v.s.landed || v.ai.engine)) { const d = Math.hypot(v.x - eye.x, v.s.y - eye.y, v.z - eye.z); rotor = Math.max(rotor, .22 * Math.max(0, 1 - d / 700) ** 2); }
    const p = this.player;
    setAudio(p ? (p.def.motion === "quad" ? 160 + Math.abs(p.s.speed) * 8 : 38 + Math.abs(p.s.speed) * 3.2) : 40, p && p.def.motion !== "rotor" ? .045 : 0, p && p.def.motion === "rotor" ? .3 : rotor);
    if ((this.mapT -= dt) <= 0) { this.mapT = .2; this.drawMap(); }
    if ((this.hudT -= dt) <= 0) { this.hudT = .25; this.drawHud(); }
  },

  playerInput({ mx = 0, mz = 0 }, pad) {
    let throttle = -mz, steer = -mx, lift = (keys.Space ? 1 : 0) - (keys.KeyX ? 1 : 0);
    if (pad) { if (pad.B(0)) lift = 1; if (pad.B(1)) lift = -1; }
    const v = this.player;
    if (v.ai.battery !== undefined && v.ai.battery <= 0) { lift = -1; throttle = 0; }   // flat battery: the drone lands where it is
    return { throttle, steer, lift, boost: !!(keys.ShiftLeft || keys.ShiftRight) };
  },

  // The AI: an input for vehicle v this frame (null = stands still)
  think(v, dt) {
    const a = v.ai, s = v.s, W = this.world, L = this.layout;
    const trainee = this.onFoot || rig.position;
    switch (a.task) {
      case "parked": case "player": return s.landed || !isAir(v.type) ? null : { throttle: 0, steer: 0, lift: -1 };
      case "overwatch": if (v.obj.userData.turret) v.obj.userData.turret.rotation.y = Math.sin(this.clock * .15 + a.scan) * .9; return null;
      case "convoy": {
        const r = L.route; if (!r) return null;
        if (a.pause > 0) { a.pause -= dt; return { throttle: -1, steer: 0 }; }
        let [tx, tz] = r[a.i];
        if (Math.hypot(tx - s.x, tz - s.z) < 7) {
          a.i += a.dir;
          if (a.i >= r.length || a.i < 0) { a.dir = -a.dir; a.i = clamp(a.i + 2 * a.dir, 0, r.length - 1); a.pause = 15; if (v === this.vehicles.find(x => x.ai.task === "convoy")) radio.say("Convoy", "At the end of the route: turning back."); }
          [tx, tz] = r[a.i];
        }
        const inp = driveTo(s, tx, tz, v.def.speed * .55);
        // keep the distance: anything ahead within 18 m (another vehicle) or 12 m (a person) -> brake
        const [fx, fz] = forward(s.yaw);
        const ahead = (x, z, d) => { const dx = x - s.x, dz = z - s.z, along = dx * fx + dz * fz; return along > 0 && along < d && Math.abs(dx * fz - dz * fx) < 3.5; };
        if (this.vehicles.some(o => o !== v && !isAir(o.type) && ahead(o.x, o.z, 18 + o.def.length / 2)) || ahead(trainee.x, trainee.z, 12) || squad.members.some(m => !m.mounted && ahead(m.x, m.z, 10))) { inp.throttle = -1; if (ahead(trainee.x, trainee.z, 12) && !a.honked) { a.honked = 6; radio.say("Convoy", "Soldier on the road ahead: stopping. Keep off the road when vehicles pass."); } }
        if (a.honked) a.honked = Math.max(0, a.honked - dt);
        // stuck (an obstacle on the road): back up a little and try again
        a.stuck = Math.abs(s.speed) < .3 && inp.throttle > 0 ? (a.stuck || 0) + dt : 0;
        if (a.stuck > 4) { a.reverse = 2; a.stuck = 0; }
        if (a.reverse > 0) { a.reverse -= dt; return { throttle: -1, steer: -inp.steer }; }
        return inp;
      }
      case "circuit": {   // utility helicopter: wait on the LZ, fly a circuit round the area, land again
        if (a.state === undefined || a.state === "ground") {
          a.state = "ground"; a.engine = a.wait < 8;
          if ((a.wait -= dt) <= 0) { a.state = "fly"; a.k = 0; a.pts = [0, 1, 2, 3, 4].map(i => { const ang = i / 5 * TAU + this.rnd(); return [L.base[0] + Math.cos(ang) * 230, L.base[1] + Math.sin(ang) * 230]; }); radio.say("Helicopter", "Lifting from the landing zone for a circuit of the area."); }
          return { throttle: 0, steer: 0, lift: -1 };
        }
        if (a.state === "fly") {
          const [tx, tz] = a.pts[a.k], inp = flyTo(s, tx, tz, 70, W);
          if (inp.dist < 30) { a.k++; if (a.k >= a.pts.length) { a.state = "return"; radio.say("Helicopter", "Returning to the landing zone."); } }
          return inp;
        }
        const inp = flyTo(s, a.home[0], a.home[1], 50, W, { land: true });
        if (s.landed && inp.dist < 8) { a.state = "ground"; a.wait = 60 + this.rnd() * 40; radio.say("Helicopter", "Down on the landing zone."); }
        return inp;
      }
      case "escort": {   // watch over the utility helicopter when it flies, otherwise circle the area
        const heli = this.vehicles.find(o => o.type === "heli" && !o.s.landed);
        if (heli) { const [fx, fz] = forward(heli.yaw); return flyTo(s, heli.x - fx * 60 + fz * 40, heli.z - fz * 60 - fx * 40, heli.s.y - W.height(heli.x, heli.z) + 25, W, { cruise: v.def.speed * .7 }); }
        a.a += dt * .05; return flyTo(s, L.base[0] + Math.cos(a.a) * 280, L.base[1] + Math.sin(a.a) * 280, 120, W);
      }
      case "orbit": {    // UAV: a wide circle high over the area
        const ang = Math.atan2(s.z - a.centre[1], s.x - a.centre[0]) + .35;
        return flyTo(s, a.centre[0] + Math.cos(ang) * a.r, a.centre[1] + Math.sin(ang) * a.r, a.alt, W, { cruise: v.def.speed });
      }
      case "overwatch-drone": {   // hover over the squad / trainee; back to base to change the battery
        if (a.battery < 90 && a.state !== "home") { a.state = "home"; radio.say("Drone", "Battery low: returning to change it."); }
        if (a.state === "home") {
          const inp = flyTo(s, a.home[0], a.home[1], 30, W, { land: true });
          if (s.landed && inp.dist < 6) { a.charge = (a.charge || 0) + dt; if (a.charge > 60) { a.battery = v.def.endurance; a.charge = 0; a.state = "up"; radio.say("Drone", "New battery fitted: back on station."); } }
          return inp;
        }
        if (st.mode !== "explore") return null;
        a.ang = (a.ang || 0) + dt * .12;
        const [cx, cz] = squad.active && !squad.vehicle ? squad.centre() : [trainee.x, trainee.z];
        const tx = cx + Math.cos(a.ang) * 20, tz = cz + Math.sin(a.ang) * 20;
        const inp = flyTo(s, tx, tz, 40, W, { cruise: 10 });
        if (inp.dist < 40 && !a.onStation) { a.onStation = true; radio.say("Drone", "On station above you. I will report anything I see."); }
        return inp;
      }
      case "return": {   // the trainee's own drone comes back and lands next to them, then is packed away
        const [fx, fz] = forward(st.yaw), tx = trainee.x + fx * 2, tz = trainee.z + fz * 2, inp = flyTo(s, tx, tz, 15, W, { land: true, cruise: 12 });
        if (s.landed && inp.dist < 4) { this.vehicles.splice(this.vehicles.indexOf(v), 1); this.group.remove(v.obj); radio.say("You", "Drone recovered and packed."); return null; }
        return inp;
      }
      case "casevac": return this.casevac(v, dt);
    }
    return null;
  },

  // Medevac helicopter and ambulance: collect a waiting casualty, bring it to the aid post
  casevac(v, dt) {
    const a = v.ai, s = v.s, W = this.world, L = this.layout, air = isAir(v.type);
    if (a.state === "ready") { a.engine = false; return air ? { throttle: 0, steer: 0, lift: -1 } : null; }
    if (air) {
      if (a.state === "out") {
        const inp = flyTo(s, a.spot[0], a.spot[1], 60, W, { land: true });
        if (s.landed && inp.dist < 8) { a.state = "loading"; a.wait = 12; radio.say("Medevac", "On the ground. Loading the casualty."); }
        return inp;
      }
      if (a.state === "loading") {
        a.engine = true;
        if ((a.wait -= dt) <= 0) { if (a.cas && !a.cas.evacuated) { a.cas.evacuated = true; a.cas.obj.visible = false; v.carrying = a.cas; } a.state = "back"; radio.say("Medevac", "Casualty aboard. Flying to the aid post."); }
        return { throttle: 0, steer: 0, lift: -1 };
      }
      if (a.state === "back") {
        const inp = flyTo(s, a.home[0], a.home[1], 60, W, { land: true });
        if (s.landed && inp.dist < 8) { if (v.carrying) this.handOver(v); a.state = "ready"; a.cas = null; }
        return inp;
      }
    } else {
      const path = a.path || [];
      if (a.state === "out" || a.state === "back") {
        if (a.k >= path.length) {
          if (a.state === "out") { a.state = "loading"; a.wait = 10; radio.say("Ambulance", "At the casualty. Loading."); }
          else { if (v.carrying) this.handOver(v); a.state = "ready"; a.cas = null; }
          return { throttle: -1, steer: 0 };
        }
        const [tx, tz] = path[a.k], inp = driveTo(s, tx, tz, v.def.speed * .6, a.k === path.length - 1 ? 2 : 0);
        if (inp.dist < (a.k === path.length - 1 ? 4 : 7)) a.k++;
        a.stuck = Math.abs(s.speed) < .3 ? (a.stuck || 0) + dt : 0;
        if (a.stuck > 6) { a.k++; a.stuck = 0; }   // cannot reach this point: try the next one
        return inp;
      }
      if (a.state === "loading") {
        if ((a.wait -= dt) <= 0) { if (a.cas && !a.cas.evacuated) { a.cas.evacuated = true; a.cas.obj.visible = false; v.carrying = a.cas; } a.state = "back"; a.path = this.routeTo(v, { x: a.home[0], z: a.home[1] }); a.k = 0; radio.say("Ambulance", "Casualty aboard. Driving to the aid post."); }
        return { throttle: -1, steer: 0 };
      }
    }
    return null;
  },
  // Sends a free ambulance (casualty within 30 m of the road) or the medevac helicopter (casualty treated, or
  // waiting 40 s) to each casualty nobody is collecting yet
  dispatch(dt) {
    for (const c of this.casualties) {
      if (c.evacuated || c.by) continue;
      c.t += dt;
      const free = type => this.vehicles.find(x => x.type === type && x.ai.task === "casevac" && x.ai.state === "ready");
      const amb = free("ambulance");
      if (amb && this.layout.route && this.nearRoute(c) < 30) {
        c.by = amb.id; Object.assign(amb.ai, { state: "out", cas: c, path: this.routeTo(amb, c), k: 0 });
        radio.say("Ambulance", "Moving to the casualty by road."); continue;
      }
      const heli = (c.treated || c.t > 40) && free("medevac");
      if (heli) {
        c.by = heli.id; heli.ai.cas = c; heli.ai.state = "out";
        heli.ai.spot = findSpots(this.env, c.x, c.z, { r: 8, minR: 12, maxR: 80 })[0] || [c.x + 20, c.z];
        radio.say("Medevac", "Lifting for the casualty " + Math.round(Math.hypot(c.x - heli.x, c.z - heli.z)) + " m away. Mark the landing zone.");
      }
    }
  },
  nearRoute(p) { let d = Infinity; for (const [x, z] of this.layout.route || []) d = Math.min(d, Math.hypot(x - p.x, z - p.z)); return d; },
  // Along the road from the vehicle's nearest route point to the one nearest the target, then straight to it
  routeTo(v, p) {
    const r = this.layout.route; if (!r) return [[p.x, p.z]];
    const near = q => r.reduce((b, pt, i) => Math.hypot(pt[0] - q.x, pt[1] - q.z) < Math.hypot(r[b][0] - q.x, r[b][1] - q.z) ? i : b, 0);
    const i0 = near(v), i1 = near(p), out = [];
    for (let i = i0; i !== i1; i += Math.sign(i1 - i0)) out.push(r[i]);
    out.push(r[i1], [p.x, p.z]);
    return out;
  },

  // Vehicles on the ground push each other apart (no driving through each other)
  separate() {
    const gs = this.vehicles.filter(v => !isAir(v.type));
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
      const a = gs[i], b = gs[j], dx = b.s.x - a.s.x, dz = b.s.z - a.s.z, d = Math.hypot(dx, dz), min = a.def.radius + b.def.radius + .3;
      if (d < min && d > 1e-3) { const k = (min - d) / d / 2; a.s.x -= dx * k; a.s.z -= dz * k; b.s.x += dx * k; b.s.z += dz * k; a.s.speed *= .9; b.s.speed *= .9; }
    }
  },
  // Keeps a person (the trainee, r metres wide) out of the vehicles on the ground
  collide(x, z, r = .35) {
    for (const v of this.vehicles) {
      if (isAir(v.type) && !v.s.landed) continue;
      const rad = isAir(v.type) ? Math.min(v.def.radius, 2.5) : v.def.radius, dx = x - v.x, dz = z - v.z, d = Math.hypot(dx, dz), min = rad + r;
      if (d < min && d > 1e-3) { x = v.x + dx / d * min; z = v.z + dz / d * min; }
    }
    return { x, z };
  },

  // Puts the 3D object where the state says; spins rotors; lights at night; hides far details
  place(v, t = 0, eye = null) {
    const o = v.obj, s = v.s, ud = o.userData;
    o.position.set(s.x, s.y, s.z); o.rotation.set(s.pitch, s.yaw, s.roll, "YXZ");
    const d = eye ? Math.hypot(s.x - eye.x, s.z - eye.z) : 0;
    o.visible = d < 900;
    const running = isAir(v.type) && (!s.landed || v.ai.engine || v === this.player);
    for (const r of ud.spinners) { r.visible = d < 350; if (running) r.rotation[r.userData.axis] += r.userData.rate * .016; }
    if (ud.lights) ud.lights.visible = d < 500 && (daylight() < .45 || (v.def.medical && v.carrying));
  },

  // ---- the trainee's view from the vehicle ------------------------------------------------------------------------
  camera(v, dt) {
    const s = v.s, ud = v.obj.userData, env = this.env, [fx, fz] = forward(s.yaw);
    let off = 0;
    if (this.view === "chase") {
      const [dist, h] = ud.chase, ex = s.x - fx * dist, ez = s.z - fz * dist;
      const ey = Math.max(s.y + h, env.height(ex, ez) + 1.2);
      rig.position.set(ex, ey - 1.6, ez); off = -Math.atan2(ey - s.y - h * .4, dist);
    } else {
      const p = new THREE.Vector3(...ud.seat); v.obj.localToWorld(p);
      rig.position.set(p.x, p.y - 1.6, p.z);
      off = this.view === "sensor" ? (v.type === "uav" ? -1.0 : -.55) : 0;
    }
    rig.rotation.set(0, s.yaw, 0);
    // the look follows the vehicle: a turned view slowly comes back to the front while moving
    if (this.view !== "sensor" && Math.abs(s.speed) > 2 && !document.pointerLockElement) st.yaw *= Math.max(0, 1 - dt * .8);
    cam.rotation.set(clamp(st.pitch + off, -1.5, 1.2), st.yaw, 0, "YXZ");
    setFov(this.view === "sensor" && keys.KeyZ ? 18 : 70);
  },
  cycleView() {
    if (!this.player) return "";
    const remote = this.player.type === "quad" || this.player.type === "uav";
    const list = remote ? ["chase", "sensor"] : ["chase", "cockpit"];
    this.view = list[(list.indexOf(this.view) + 1) % list.length]; st.pitch = 0; st.yaw = 0;
    return "View: " + VIEW_NAMES[this.view];
  },

  // ---- tactical map (bottom right) and the vehicle panel ------------------------------------------------------------------
  drawMap() {
    const mm = $("mm"); if (!mm) return;
    mm.style.display = "block";
    const c = mm.getContext("2d"), W = mm.width, H = mm.height, me = this.player ? this.player.s : (this.onFoot || rig.position);
    const k = W / 600, X = x => W / 2 + (x - me.x) * k, Z = z => H / 2 + (z - me.z) * k;   // 600 m across, north (-Z) up
    c.fillStyle = "#1d2618dd"; c.fillRect(0, 0, W, H);
    c.strokeStyle = "#8a7a5a"; c.lineWidth = 1.5;
    for (const n of this.env.roads) for (const r of n.roads) { c.beginPath(); r.pts.forEach(([x, z], i) => i ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z))); c.stroke(); }
    const L = this.layout;
    c.fillStyle = "#e6e6de"; c.font = "bold 10px sans-serif"; c.fillText("H", X(L.lz[0]) - 3, Z(L.lz[1]) + 4);
    c.fillStyle = "#3fbf55"; c.fillText("+", X(L.aid[0]) - 3, Z(L.aid[1]) + 4);
    for (const cs of this.casualties) if (!cs.evacuated) { c.fillStyle = "#ff7a1a"; c.fillRect(X(cs.x) - 3, Z(cs.z) - 3, 6, 6); }
    for (const v of this.vehicles) {
      c.fillStyle = v === this.player ? "#58a6ff" : v.def.medical ? "#5fd36f" : "#9ec8ff";
      const x = X(v.x), z = Z(v.z);
      if (isAir(v.type)) { c.beginPath(); c.moveTo(x, z - 4); c.lineTo(x + 3.5, z + 3); c.lineTo(x - 3.5, z + 3); c.fill(); }
      else c.fillRect(x - 3, z - 2, 6, 4);
    }
    for (const m of squad.members) if (!m.mounted) { c.fillStyle = "#7cfc00"; c.beginPath(); c.arc(X(m.x), Z(m.z), 2, 0, TAU); c.fill(); }
    if (this.onFoot && this.player) { c.fillStyle = "#58a6ff"; c.fillRect(X(this.onFoot.x) - 1.5, Z(this.onFoot.z) - 1.5, 3, 3); }
    const yaw = this.player ? this.player.s.yaw + st.yaw : st.yaw, [fx, fz] = forward(yaw);
    c.strokeStyle = c.fillStyle = "#58a6ff"; c.beginPath(); c.arc(W / 2, H / 2, 3.5, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(W / 2, H / 2); c.lineTo(W / 2 + fx * 12, H / 2 + fz * 12); c.stroke();
    c.fillStyle = "#ddd"; c.font = "9px sans-serif"; c.fillText("N", W / 2 - 3, 10); c.fillText("600 m", 4, H - 4);
  },

  drawHud() {
    let el = $("vehHud");
    if (!el) {
      el = document.createElement("div"); el.id = "vehHud"; el.setAttribute("role", "status");
      el.style.cssText = "position:fixed;z-index:2;left:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));max-width:min(560px,70vw);font:12px/1.35 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.5);border-radius:6px;padding:6px 8px;pointer-events:auto";
      document.body.appendChild(el);
    }
    el.hidden = st.mode !== "explore" || document.body.classList.contains("viewing");
    if (el.hidden) return;
    const lines = [], v = this.player;
    if (v) {
      const s = v.s, agl = s.y - this.env.height(s.x, s.z), hdg = Math.round(((-s.yaw * 180 / Math.PI) % 360 + 360) % 360);
      let l = v.def.name + " · " + Math.round(Math.abs(s.speed) * 3.6) + " km/h · heading " + String(hdg).padStart(3, "0") + "°";
      if (isAir(v.type)) l += " · height " + Math.round(agl) + " m" + (s.landed ? " (landed)" : "");
      if (v.ai.battery !== undefined) l += " · battery " + Math.max(0, Math.round(v.ai.battery / v.def.endurance * 100)) + "%";
      if (v.type === "quad" && this.onFoot) { const r = Math.round(Math.hypot(s.x - this.onFoot.x, s.z - this.onFoot.z)); l += " · " + r + " m from you" + (r > v.def.range ? " (weak signal: come back)" : ""); }
      if (squad.vehicle === v) l += " · squad aboard " + squad.aboard;
      if (v.carrying) l += " · casualty aboard";
      lines.push(["b", l]);
      if (s.warn) lines.push(["warn", s.warn]);
      if (s.hard) lines.push(["warn", "Hard landings: " + s.hard + ". Come down slowly."]);
      const use = this.playerUsePrompt();
      lines.push(["k", "W/S, A/D" + (isAir(v.type) ? ", Space/X climb and descend" : "") + ", Shift faster, T view (" + VIEW_NAMES[this.view] + ")" + (this.view === "sensor" ? ", Z zoom" : "") + (use ? ", E: " + use.toLowerCase() : "")]);
    } else {
      const sq = squad.active ? "Squad: " + (squad.vehicle ? "mounted" : squad.order) + (squad.order === "follow" ? " (" + squad.formation + ")" : "") : "Squad: not formed";
      lines.push(["b", sq + " · Vehicles: " + this.vehicles.length + " · Casualties waiting: " + this.casualties.filter(c => !c.evacuated).length + " · Evacuated: " + this.delivered]);
      lines.push(["k", "F follow/hold · G move to where you look · B take cover · Y regroup · U your drone · E get in a vehicle"]);
    }
    for (const m of radio.recent(3)) lines.push(["r", m.from + ": " + m.text]);
    el.textContent = "";
    for (const [k, text] of lines) {
      const d = document.createElement("div"); d.textContent = text;
      if (k === "b") d.style.fontWeight = "bold";
      if (k === "warn") d.style.color = "#ffb74d";
      if (k === "k") d.style.opacity = ".85";
      if (k === "r") d.style.color = "#cfe8b0";
      el.appendChild(d);
    }
  },

  describe() {
    return {
      vehicles: this.vehicles.map(v => ({ id: v.id, type: v.type, task: v.ai.task, state: v.ai.state ?? null, x: +v.x.toFixed(1), z: +v.z.toFixed(1), y: +v.s.y.toFixed(1), speed: +v.s.speed.toFixed(2), landed: v.s.landed })),
      player: this.player?.id ?? null, view: this.view, casualties: this.casualties.map(c => ({ id: c.id, treated: c.treated, evacuated: c.evacuated, by: c.by })), delivered: this.delivered,
      layout: this.layout && { base: this.layout.base, lz: this.layout.lz, aid: this.layout.aid, aidLz: this.layout.aidLz, park: this.layout.park.length, route: this.layout.route ? this.layout.route.length : 0, high: this.layout.high.length },
      buildMs: this.buildMs,
    };
  },
};

// Leaving the environment removes its fleet and squad
onEnvironment(type => { if (type === "unloaded") { fleet.clear(); squad.clear(); } });
