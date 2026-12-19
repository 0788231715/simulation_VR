// Character system (expansion Phase 7): fictional characters with roles, daily schedules, navigation, movement,
// animation states and interaction, on the Phase 3 engine (navigation grid, colliders, interactions, zones) and the
// Phase 5 conditions (clock, walking pace, rain).
//
//   categories   what a character is (civilian, trainee, instructor, medic, engineer, logistics, staff, vendor):
//                clothing, walking and running speed, schedule and the places each activity uses
//   places       built from the environment: work and social spots, walking routes, interaction points (objects),
//                facility zones and each character's home spot
//   schedule     hour ranges -> activity (sleep, work, meal, social, stroll, fitness, rounds, carry, rest, inspect)
//   states       idle, turning, walking, running, stopping, working, talking, sitting, interacting, asleep
//   movement     A* path on the navigation grid (a few searches per frame at most), turning rate, acceleration and
//                stopping, collision with the environment, separation from other characters and the trainee,
//                ground height, slope and the conditions' walking pace; a character that is stuck plans again
//   distance     near characters animate every frame (the person's own LOD halves the rate further out); beyond
//                FAR they are drawn as one instanced mesh and move in coarse steps; asleep characters are hidden
//
// Everything here is general daily life in a fictional place: no tactical behaviour.
import * as THREE from "three";
import { loadPeople, makePerson, peopleAvailable } from "./characters.js";
import { quality } from "../render/quality.js";
import { clockState } from "../render/environment.js";
import { conditions } from "../world/conditions.js";
import { rng } from "../world/noise.js";
import { disposeTree } from "../render/dispose.js";
import { centroid } from "../world/engine/zones.js";
import { onEnvironment } from "../world/engine/engine.js";
import { recordActivity, recordTalk } from "./personnel.js";

export const LIMITS = { low: 10, medium: 16, high: 24 };   // controlled entity counts (spawn refuses more than 2x)
export const SHADOW_CASTERS = { low: 4, medium: 6, high: 8 };   // only the nearest people cast shadows
const FAR = 140, SHADOW = 25, NEAR_PLACES = 4, PATHS_PER_FRAME = 2, RADIUS = .32;

const pick = (r, a) => a[Math.floor(r() * a.length)];
const CIV_TOPS = [0xe9e4d8, 0x5b7fa6, 0x7a8a5a, 0xc8b28a, 0x3d4f6e, 0x9a4a3a, 0xd8d2c0];
const CIV_LOWS = [0x2b2b2b, 0x3a3f4a, 0x4b4236, 0x5a5a52, 0x263248];
const WRAPS = [0xd9822b, 0x2e8b57, 0x7b3f99, 0xc0392b, 0xe0b020, 0x1f7a8c, 0xd35d8a, 0x3c6e9e];
const W_TOPS = [0xf0e6d2, 0xe0b020, 0x2e8b57, 0x7b3f99, 0xd9822b, 0x1f7a8c];
const civilian = (r, body) => body === "female"
  ? { shirt: pick(r, W_TOPS), trousers: pick(r, WRAPS), shoes: 0x2a2018, sleeves: r() < .5 }
  : { shirt: pick(r, CIV_TOPS), trousers: pick(r, CIV_LOWS), shoes: 0x1c1712, sleeves: r() < .6 };
const plain = (shirt, trousers, shoes = 0x1a1a1a, sleeves = true) => () => ({ shirt, trousers, shoes, sleeves });

// Daily schedules: [from hour, to hour, activity]. Each character shifts its day by up to ±40 minutes.
const DAY_CIV = [[0, 6, "sleep"], [6, 7.5, "work"], [7.5, 10, "stroll"], [10, 12.5, "work"], [12.5, 14, "social"], [14, 17, "work"], [17, 19.5, "social"], [19.5, 21, "stroll"], [21, 24, "sleep"]];
const DAY_TRAINEE = [[0, 5.5, "sleep"], [5.5, 6.5, "fitness"], [6.5, 7.5, "meal"], [7.5, 12, "work"], [12, 13, "meal"], [13, 17, "work"], [17, 18.5, "social"], [18.5, 21.5, "rest"], [21.5, 24, "sleep"]];
const DAY_INSTR = [[0, 6, "sleep"], [6, 7.5, "meal"], [7.5, 12, "inspect"], [12, 13, "meal"], [13, 17, "inspect"], [17, 19, "social"], [19, 22, "rest"], [22, 24, "sleep"]];
const DAY_MEDIC = [[0, 6.5, "sleep"], [6.5, 7.5, "meal"], [7.5, 12.5, "work"], [12.5, 13.5, "meal"], [13.5, 15, "rounds"], [15, 19, "work"], [19, 22, "rest"], [22, 24, "sleep"]];
const DAY_ENG = [[0, 6, "sleep"], [6, 7, "meal"], [7, 12, "inspect"], [12, 13, "meal"], [13, 17, "inspect"], [17, 19, "social"], [19, 21.5, "rest"], [21.5, 24, "sleep"]];
const DAY_LOG = [[0, 5.5, "sleep"], [5.5, 6.5, "meal"], [6.5, 12, "carry"], [12, 13, "meal"], [13, 17.5, "carry"], [17.5, 21, "rest"], [21, 24, "sleep"]];
const DAY_STAFF = [[0, 6.5, "sleep"], [6.5, 7.5, "stroll"], [7.5, 12.5, "work"], [12.5, 13.5, "meal"], [13.5, 17, "work"], [17, 19, "social"], [19, 21, "stroll"], [21, 24, "sleep"]];
const DAY_VENDOR = [[0, 5.5, "sleep"], [5.5, 19, "social"], [19, 20.5, "stroll"], [20.5, 24, "sleep"]];

export const CATEGORIES = {
  civilian: { label: "Resident", look: civilian, walk: [1.1, 1.45], run: 2.6, schedule: DAY_CIV, work: ["work", "settlement"] },
  trainee: { label: "Trainee", look: plain(0x5e5434, 0x4a432c), walk: [1.25, 1.45], run: 2.9, schedule: DAY_TRAINEE, work: ["training", "work"] },
  instructor: { label: "Instructor", look: plain(0x8a7a55, 0x4a4a3a), walk: [1.2, 1.35], run: 2.7, schedule: DAY_INSTR, work: ["object", "training", "work"] },
  medic: { label: "Medical staff", look: plain(0xe8e8e8, 0x2f4f6f, 0x222222, false), walk: [1.15, 1.3], run: 2.6, schedule: DAY_MEDIC, work: ["medical", "work"] },
  engineer: { label: "Engineer", look: plain(0xe07a1f, 0x3a3f4a), walk: [1.1, 1.3], run: 2.5, schedule: DAY_ENG, work: ["object", "work"] },
  logistics: { label: "Logistics staff", look: plain(0x3d5a80, 0x2b2b2b), walk: [1.15, 1.35], run: 2.6, schedule: DAY_LOG, work: ["work", "object"] },
  staff: { label: "Office staff", look: plain(0xd8d2c0, 0x333a44, 0x222222, false), walk: [1.05, 1.25], run: 2.4, schedule: DAY_STAFF, work: ["office", "work", "settlement"] },
  vendor: { label: "Market trader", look: civilian, walk: [1.0, 1.2], run: 2.3, schedule: DAY_VENDOR, work: ["social"] },
};
// Which characters live in which environment (fractions; the rest are residents)
export const MIX = {
  village: { civilian: 1 },
  jungle: { trainee: .5, instructor: .15, medic: .1, engineer: .15, logistics: .1 },
  urban: { civilian: .5, staff: .15, medic: .1, vendor: .15, engineer: .1 },
  desert: { logistics: .3, engineer: .2, staff: .2, civilian: .2, medic: .1 },
  savannah: { trainee: .4, instructor: .1, medic: .15, engineer: .15, logistics: .2 },
  mountain: { trainee: .35, instructor: .1, medic: .15, logistics: .15, civilian: .25 },
  agricultural: { civilian: .7, vendor: .1, medic: .05, engineer: .05, logistics: .1 },
  wetland: { civilian: .6, medic: .1, engineer: .1, logistics: .1, trainee: .1 },
  camp: { trainee: .5, instructor: .15, medic: .1, engineer: .08, logistics: .1, staff: .07 },
};
const GIVEN = ["Amani", "Baraka", "Chiku", "Dalia", "Eno", "Femi", "Gita", "Hasani", "Ines", "Jomo", "Kesi", "Lado", "Mira", "Nuru", "Oren", "Pili", "Rafi", "Sana", "Tumi", "Wema", "Yara", "Zawadi"];
const FAMILY = ["Abara", "Bentu", "Cira", "Doma", "Eluo", "Faro", "Gemo", "Hali", "Iru", "Kato", "Lemi", "Moro", "Nyeri", "Sefu"];
const ACT_TEXT = { sleep: "resting at home", work: "at work", stroll: "out for a walk", social: "meeting people", meal: "having a meal", fitness: "on a fitness run",
  rest: "taking a break", inspect: "checking equipment", rounds: "doing rounds", carry: "moving supplies", go: "going somewhere", shelter: "sheltering from the weather" };
const ANIM = { idle: "Idle_Loop", turning: "Idle_Loop", stopping: "Walk_Loop", walking: "Walk_Loop", running: "Jog_Fwd_Loop", talking: "Idle_Talking_Loop",
  sitting: "Sitting_Idle_Loop", interacting: "Interact", working: "Fixing_Kneeling", lifting: "PickUp_Table" };

const hhmm = h => { const m = Math.round(((h % 24) + 24) % 24 * 60); return String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };

// ---- places ---------------------------------------------------------------------------------------------------------
function buildPlaces(env, life) {
  const nav = env.nav, out = [];
  const add = (kind, x, z, extra = {}, search = 4) => {
    const p = nav.isWalkable(x, z) ? [x, z] : nav.nearestWalkable(x, z, search);
    if (p) out.push({ kind, x: p[0], z: p[1], users: 0, cap: kind === "social" ? 3 : 2, ...extra });
  };
  for (const [x, z, rot] of life.work || []) add("work", x, z, { rot });
  for (const [x, z, rot] of life.chats || []) add("social", x, z, { rot });
  for (const p of env.interactions.values()) add("object", p.x, p.z, { id: p.id, label: p.label, states: !!p.states });
  for (const zn of env.zones.list) {
    if (zn.kind === "facility" || zn.kind === "training" || zn.kind === "settlement" || zn.kind === "public_space") {
      const kind = zn.props?.facility || zn.kind, c = centroid(zn.shape);   // a centre inside a building moves to its door side
      add(kind, c[0], c[1], { label: zn.label, cap: 4 }, 12);
    }
  }
  const routes = (life.routes || []).map(([a, b]) => ({ a, b })).filter(r => nav.isWalkable(...r.a) && nav.isWalkable(...r.b));
  return { list: out, routes };
}

// ---- the population ---------------------------------------------------------------------------------------------------
let pop = null;
const _eye = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();

// Creates the population for the loaded environment (once per environment group). Resolves to the number placed.
export async function populate(env, group) {
  const life = group.userData.life;
  if (!env || !life || group.userData.population || !peopleAvailable) return 0;
  group.userData.population = true;
  const kit = await loadPeople();
  if (!group.parent) return 0;                   // the environment was unloaded while the people loaded
  const holder = new THREE.Group(); holder.name = "population"; group.add(holder);
  const cap = LIMITS[quality.tier] || LIMITS.low;
  // distant characters: one instanced capsule mesh for all of them (one draw call)
  const far = new THREE.InstancedMesh(new THREE.CapsuleGeometry(.24, 1.1, 2, 6).translate(0, .8, 0), new THREE.MeshLambertMaterial(), cap * 2);
  far.count = 0; far.frustumCulled = false; far.name = "population-far"; holder.add(far);
  pop = { env, group, holder, kit, far, chars: [], places: buildPlaces(env, life), rnd: rng(env.seed * 131 + 7), next: 1, queue: [], log: [], listeners: new Set() };
  for (const c of allocate(MIX[env.id] || { civilian: 1 }, cap)) spawn(c);
  return pop.chars.length;
}

// Splits n characters between the categories by their fractions (largest remainder; every category at least one)
export function allocate(mix, n) {
  const e = Object.entries(mix), k = e.map(([c, f]) => ({ c, n: Math.max(1, Math.floor(f * n)), rest: f * n - Math.floor(f * n) }));
  let total = k.reduce((a, x) => a + x.n, 0);
  for (const x of [...k].sort((a, b) => b.rest - a.rest)) { if (total >= n) break; x.n++; total++; }
  while (total > n) { const big = k.reduce((a, b) => (b.n > a.n ? b : a)); big.n--; total--; }
  return k.flatMap(x => Array(x.n).fill(x.c));
}

// Adds one character of a category at (x, z) (default: a free place for its first activity). Returns it, or null.
export function spawn(category = "civilian", x = null, z = null, opts = {}) {
  if (!pop) return null;
  const cfg = CATEGORIES[category];
  if (!cfg) throw new Error("unknown character category " + category);
  if (pop.chars.length >= (LIMITS[quality.tier] || LIMITS.low) * 2) return null;
  const r = rng(pop.next * 977 + pop.env.seed), body = r() < .5 ? "female" : "male";
  const look = { ...cfg.look(r, body), body, height: (body === "male" ? 1.66 : 1.58) + r() * .12 };
  const p = makePerson(pop.kit, look);
  const ch = { id: "c" + pop.next++, category, label: cfg.label, name: pick(r, GIVEN) + " " + pick(r, FAMILY), p, cfg, r,
    shift: (r() - .5) * 1.3, walk: cfg.walk[0] + r() * (cfg.walk[1] - cfg.walk[0]), speed: 0, yaw: r() * 6.28,
    state: "idle", activity: null, place: null, path: null, pi: 0, goal: null, task: null, hidden: false,
    talk: null, stuck: 0, lastPos: [0, 0], since: 0, busyUntil: 0, simT: 0, fixed: !!opts.fixed, history: [] };
  if (x == null) {
    const first = pickPlace(ch, ch.cfg.work.concat(["work", "social"])) || pop.places.list[Math.floor(r() * pop.places.list.length)];
    const route = !first && pop.places.routes.length ? pick(r, pop.places.routes) : null;
    [x, z] = first ? [first.x + (r() - .5) * 2, first.z + (r() - .5) * 2] : route ? route.a : [0, 0];
    if (first) first.users--;                      // only used to choose the spawn point
  }
  const w = pop.env.nav.isWalkable(x, z) ? [x, z] : pop.env.nav.nearestWalkable(x, z, 8) || [x, z];
  ch.x = w[0]; ch.z = w[1]; ch.home = [ch.x, ch.z];
  p.root.position.set(ch.x, pop.env.height(ch.x, ch.z), ch.z); p.root.rotation.y = ch.yaw;
  ch.casters = []; p.root.traverse(o => { if (o.isMesh && o.castShadow) ch.casters.push(o); }); ch.shadow = true;
  p.mixer.update(r() * 3);
  setState(ch, "idle");
  pop.holder.add(p.root); pop.chars.push(ch);
  emit("spawned", ch);
  return ch;
}

export function remove(id) {
  if (!pop) return false;
  const i = pop.chars.findIndex(c => c.id === id);
  if (i < 0) return false;
  const ch = pop.chars[i];
  release(ch); pop.chars.splice(i, 1);
  ch.p.mixer.stopAllAction(); pop.holder.remove(ch.p.root); disposeTree(ch.p.root);
  emit("removed", ch);
  return true;
}

export function clear() {
  if (!pop) return;
  for (const c of [...pop.chars]) remove(c.id);
  pop = null;
}

// ---- activities and places ------------------------------------------------------------------------------------------
function activityAt(ch, hours) {
  const rec = ch.record && recordActivity(ch, hours);   // a character linked to a personnel record follows its schedule (gap 2)
  if (rec) return rec;
  const h = ((hours - ch.shift) % 24 + 24) % 24;
  for (const [a, b, act] of ch.cfg.schedule) if (h >= a && h < b) return { act, until: (b + ch.shift + 24) % 24 };
  return { act: "rest", until: hours + 1 };
}
function nextActivity(ch, hours) {
  const now = activityAt(ch, hours);
  for (let dh = .25; dh < 24; dh += .25) { const a = activityAt(ch, hours + dh); if (a.act !== now.act) return a.act; }
  return now.act;
}

// A free place of the first kind that has one, chosen among the few nearest (short paths: cheaper and more natural)
function pickPlace(ch, kinds) {
  const list = pop.places.list, x = ch.x ?? 0, z = ch.z ?? 0;
  for (const k of kinds) {
    const free = list.filter(p => p.kind === k && p.users < p.cap).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, NEAR_PLACES);
    if (free.length) { const p = free[Math.floor(ch.r() * free.length)]; p.users++; return p; }
  }
  return null;
}
function release(ch) { if (ch.place) { ch.place.users = Math.max(0, ch.place.users - 1); ch.place = null; } }

function weatherBad() {
  const s = conditions.sim && conditions.sim.state;
  return !!s && (s.weather.rain > 8 || s.weather.dust > .6);
}

// Choose what to do now: the schedule, the weather and the place decide the destination and the task there
function plan(ch, hours) {
  let { act } = activityAt(ch, hours);
  if (weatherBad() && (act === "stroll" || act === "social" || act === "fitness") && ch.category !== "vendor") act = "shelter";
  if (act === ch.activity && (ch.goal || ch.task)) return;
  release(ch);
  ch.activity = act; ch.task = null; ch.since = 0;
  ch.history.push({ at: +hours.toFixed(2), act }); if (ch.history.length > 12) ch.history.shift();
  const W = ch.cfg.work, routes = pop.places.routes;
  let place = null, task = "idle", run = false, route = null;
  switch (act) {
    case "sleep": case "shelter": goTo(ch, ch.home[0], ch.home[1], { task: act === "sleep" ? "asleep" : "idle" }); return;
    case "work": place = pickPlace(ch, W.concat(["work"])); task = ch.category === "medic" || ch.category === "staff" ? "idle" : "working"; break;
    case "inspect": place = pickPlace(ch, ["object"].concat(W)); task = "interacting"; break;
    case "social": case "meal": place = pickPlace(ch, act === "meal" ? ["dining", "social", "settlement"] : ["social", "public_space", "settlement"]); task = ch.r() < .5 ? "sitting" : "talking"; break;
    case "rest": place = pickPlace(ch, ["social", "work"]); task = "sitting"; break;
    case "carry": place = pickPlace(ch, ["work", "object"]); task = "lifting"; break;
    case "stroll": case "rounds": case "fitness": {
      const near = [...routes].sort((p, q) => Math.min(Math.hypot(p.a[0] - ch.x, p.a[1] - ch.z), Math.hypot(p.b[0] - ch.x, p.b[1] - ch.z)) - Math.min(Math.hypot(q.a[0] - ch.x, q.a[1] - ch.z), Math.hypot(q.b[0] - ch.x, q.b[1] - ch.z))).slice(0, NEAR_PLACES);
      route = near.length ? near[Math.floor(ch.r() * near.length)] : null; run = act === "fitness"; break;
    }
  }
  if (route) { goTo(ch, ...(ch.r() < .5 ? route.a : route.b), { run, task: "idle", then: act }); return; }
  if (!place) { goTo(ch, ch.home[0], ch.home[1], { task: "idle" }); return; }
  ch.place = place;
  const a = ch.r() * 6.28, d = place.kind === "social" ? .9 : place.cap > 2 ? 2.5 * ch.r() : .3;
  goTo(ch, place.x + Math.cos(a) * d, place.z + Math.sin(a) * d, { task, run, face: place.rot });
}

// Send a character somewhere (also used by tests and later phases). Paths are planned in the frame queue.
export function goTo(ch, x, z, { task = "idle", run = false, face = null, then = null } = {}) {
  if (typeof ch === "string") ch = pop && pop.chars.find(c => c.id === ch);
  if (!ch) return false;
  ch.goal = { x, z, task, run, face, then }; ch.path = null; ch.pi = 0;
  if (!pop.queue.includes(ch)) pop.queue.push(ch);
  return true;
}

function setState(ch, s) {
  if (ch.state === s && ch.anim) return;
  ch.state = s;
  const name = ANIM[s] || "Idle_Loop";
  if (ch.anim !== name) {
    const a = ch.p.play(name, .3);
    if (s === "working" || s === "lifting" || s === "interacting") a.setLoop(THREE.LoopRepeat, Infinity);
    ch.anim = name;
  }
}

// ---- movement -----------------------------------------------------------------------------------------------------------
function step(ch, dt, hours, eye) {
  const env = pop.env;
  if (ch.talk) {                                   // talking to the trainee: face them, then carry on
    ch.talk.t -= dt;
    const want = Math.atan2(eye.x - ch.x, eye.z - ch.z); ch.yaw = turnTo(ch.yaw, want, 4 * dt);
    if (ch.talk.t <= 0) { ch.talk = null; setState(ch, ch.task || "idle"); if (ch.goal && !ch.path) pop.queue.push(ch); }
    return;
  }
  if (!ch.fixed && !ch.goal) plan(ch, hours);
  ch.since += dt;
  if (ch.goal && ch.path) {
    const g = ch.goal, wp = ch.path[ch.pi], dx = wp[0] - ch.x, dz = wp[1] - ch.z, d = Math.hypot(dx, dz);
    const last = ch.pi === ch.path.length - 1;
    if (d < (last ? .25 : .7)) {
      if (!last) { ch.pi++; return; }
      arrive(ch); return;
    }
    const want = Math.atan2(dx, dz), diff = Math.abs(wrap(want - ch.yaw));
    ch.yaw = turnTo(ch.yaw, want, 3.5 * dt);
    if (diff > 1.3 && ch.speed < .3) { ch.speed = 0; setState(ch, "turning"); return; }   // turn on the spot first
    const pace = conditions.pace(env, ch.x, ch.z);
    const slope = (env.height(ch.x + Math.sin(ch.yaw) * .8, ch.z + Math.cos(ch.yaw) * .8) - env.height(ch.x, ch.z)) / .8;
    // a long way to go (over 150 m) at the start of an activity: jog part of it
    const hurry = !g.run && ch.since < 60 && ch.activity !== "stroll" && ch.activity !== "rounds" && remaining(ch) > 150;
    const top = ((g.run || hurry) ? ch.cfg.run : ch.walk) * pace * Math.max(.45, 1 - Math.max(0, slope) * 1.2);
    const stop = last && d < 1.6 ? Math.max(.35, d / 1.6) : 1;
    const target = top * stop * (diff > .8 ? .5 : 1);
    ch.speed += Math.sign(target - ch.speed) * Math.min(Math.abs(target - ch.speed), (target > ch.speed ? 1.8 : 3) * dt);
    setState(ch, stop < 1 ? "stopping" : ch.speed > 2 ? "running" : "walking");
    let nx = ch.x + Math.sin(ch.yaw) * ch.speed * dt, nz = ch.z + Math.cos(ch.yaw) * ch.speed * dt;
    // keep apart from other characters and from the trainee
    for (const o of pop.chars) {
      if (o === ch || o.hidden) continue;
      const ox = nx - o.x, oz = nz - o.z, od = Math.hypot(ox, oz);
      if (od < .8 && od > 1e-3) { nx += ox / od * (.8 - od) * .5; nz += oz / od * (.8 - od) * .5; }
    }
    const ex = nx - eye.x, ez = nz - eye.z, ed = Math.hypot(ex, ez);
    if (ed < .9 && ed > 1e-3) { nx += ex / ed * (.9 - ed); nz += ez / ed * (.9 - ed); }
    ({ x: nx, z: nz } = env.collide(nx, nz, RADIUS));
    if (env.nav.isWalkable(nx, nz) || !env.nav.isWalkable(ch.x, ch.z)) { ch.x = nx; ch.z = nz; }
    // stuck: barely moved for 2.5 s -> plan the path again (or give up and pick the next activity)
    ch.stuck += dt;
    if (ch.stuck > 2.5) {
      const moved = Math.hypot(ch.x - ch.lastPos[0], ch.z - ch.lastPos[1]);
      ch.lastPos = [ch.x, ch.z]; ch.stuck = 0;
      if (moved < .4) { ch.replans = (ch.replans || 0) + 1; if (ch.replans > 3) { ch.replans = 0; record(ch, "could not get through; waiting here"); release(ch); ch.goal = null; ch.task = "idle"; setState(ch, "idle"); } else { ch.path = null; pop.queue.push(ch); } }
    }
  } else if (!ch.goal) {
    ch.speed = 0;
    if (ch.state === "stopping" || ch.state === "walking" || ch.state === "running") setState(ch, ch.task || "idle");
  } else { ch.speed = Math.max(0, ch.speed - 3 * dt); if (ch.speed === 0 && ch.state !== "idle") setState(ch, "idle"); }   // waiting for a path
}
const remaining = ch => { if (!ch.path) return 0; let s = Math.hypot(ch.path[ch.pi][0] - ch.x, ch.path[ch.pi][1] - ch.z); for (let i = ch.pi; i < ch.path.length - 1; i++) s += Math.hypot(ch.path[i + 1][0] - ch.path[i][0], ch.path[i + 1][1] - ch.path[i][1]); return s; };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const turnTo = (a, b, max) => { const d = wrap(b - a); return a + Math.sign(d) * Math.min(Math.abs(d), max); };

function arrive(ch) {
  const g = ch.goal; ch.goal = null; ch.path = null; ch.speed = 0; ch.stuck = 0; ch.replans = 0;
  if (g.face != null) ch.yaw = g.face;
  if (g.then === "stroll" || g.then === "rounds" || g.then === "fitness") {   // walk the route back and forth
    const r = pop.places.routes.find(rt => Math.hypot(rt.a[0] - ch.x, rt.a[1] - ch.z) < 1.5 || Math.hypot(rt.b[0] - ch.x, rt.b[1] - ch.z) < 1.5);
    if (r) { const far = Math.hypot(r.a[0] - ch.x, r.a[1] - ch.z) < 1.5 ? r.b : r.a; goTo(ch, far[0], far[1], { run: g.run, then: g.then }); return; }
  }
  ch.task = g.task;
  if (g.task === "asleep") { ch.hidden = true; setState(ch, "idle"); emit("asleep", ch); return; }
  if (g.task === "interacting" && ch.place && ch.place.id) {     // character-to-object: read-only points are used, others inspected
    const env = pop.env;
    if (!ch.place.states && env.interactions.has(ch.place.id)) { const e = env.interact(ch.place.id, ch.id); record(ch, "used " + ch.place.label + ": " + e.message); }
    else record(ch, "inspected " + ch.place.label);
  }
  setState(ch, g.task);
  emit("arrived", ch);
}

function record(ch, text) {
  const item = { t: +clockState.hours.toFixed(2), id: ch.id, name: ch.name, text };
  pop.log.push(item); if (pop.log.length > 100) pop.log.shift();
  emit("activity", item);
}

// ---- per frame ------------------------------------------------------------------------------------------------------------
export function updatePopulation(dt, eye) {
  if (!pop || !pop.group.parent || !pop.group.visible) return;
  const env = pop.env, hours = clockState.hours;
  dt = Math.min(dt, .1);
  for (let n = 0; n < PATHS_PER_FRAME && pop.queue.length; n++) {     // a few path searches per frame at most
    const ch = pop.queue.shift();
    if (!ch.goal || !pop.chars.includes(ch)) continue;
    const path = env.findPath(ch.x, ch.z, ch.goal.x, ch.goal.z);
    if (!path || path.length < 1) {        // no way there: stay and wait here for this activity (logged)
      record(ch, "found no way to " + (ACT_TEXT[ch.activity] || "the destination") + "; waiting here");
      release(ch); ch.goal = null; ch.task = "idle"; ch.failed = (ch.failed || 0) + 1; setState(ch, "idle"); continue;
    }
    ch.path = path; ch.pi = Math.min(1, path.length - 1); ch.lastPos = [ch.x, ch.z]; ch.stuck = 0;
  }
  let nf = 0; const near = [];
  for (const ch of pop.chars) {
    if (ch.wait > 0) { ch.wait -= dt; continue; }
    // wake up and come out when the schedule says so
    if (ch.hidden) {
      if (activityAt(ch, hours).act !== "sleep") { ch.hidden = false; ch.goal = null; ch.activity = null; emit("woke", ch); } else { ch.p.root.visible = false; continue; }
    }
    const d2 = (ch.x - eye.x) ** 2 + (ch.z - eye.z) ** 2, far = d2 > FAR * FAR;
    if (far) {                                         // coarse steps far away
      ch.simT += dt;
      if (ch.simT < .25) { drawFar(ch, nf++); continue; }
      step(ch, ch.simT, hours, eye); ch.simT = 0;
    } else step(ch, dt, hours, eye);
    const y = env.height(ch.x, ch.z), root = ch.p.root;
    root.position.set(ch.x, root.position.y + (y - root.position.y) * Math.min(1, dt * 12), ch.z);   // ground following
    root.rotation.y = ch.yaw;
    if (far) { root.visible = false; drawFar(ch, nf++); continue; }
    root.visible = true;
    near.push([d2, ch]);
    const moving = ch.state === "walking" || ch.state === "running" || ch.state === "stopping";
    ch.p.mixer.timeScale = moving ? Math.max(.4, ch.speed / (ch.state === "running" ? 2.9 : 1.25)) : 1;
    ch.p.update(dt, eye);
  }
  // shadows: the nearest few within SHADOW metres (the shadow pass doubles a person's cost)
  near.sort((a, b) => a[0] - b[0]);
  const casters = SHADOW_CASTERS[quality.tier] || SHADOW_CASTERS.low;
  near.forEach(([d2, ch], i) => { const on = i < casters && d2 < SHADOW * SHADOW; if (on !== ch.shadow) { ch.shadow = on; for (const o of ch.casters) o.castShadow = on; } });
  pop.far.count = nf; pop.far.instanceMatrix.needsUpdate = true; if (pop.far.instanceColor) pop.far.instanceColor.needsUpdate = true;
}
function drawFar(ch, i) {
  _m.compose(_eye.set(ch.x, ch.p.root.position.y, ch.z), _q, _s.setScalar(ch.p.look.height / 1.7));
  pop.far.setMatrixAt(i, _m); pop.far.setColorAt(i, _c.setHex(ch.p.look.shirt));
}

// ---- interaction with the trainee ---------------------------------------------------------------------------------------
export function nearestCharacter(x, z, maxDist = 2) {
  if (!pop) return null;
  let best = null, bd = maxDist;
  for (const c of pop.chars) { if (c.hidden) continue; const d = Math.hypot(c.x - x, c.z - z); if (d < bd) { bd = d; best = c; } }
  return best;
}
export function talkTo(ch, eye) {
  if (typeof ch === "string") ch = pop && pop.chars.find(c => c.id === ch);
  if (!ch || ch.hidden) return null;
  const now = activityAt(ch, clockState.hours), next = nextActivity(ch, clockState.hours);
  const doing = ch.goal ? "on my way: " + (ACT_TEXT[ch.activity] || ch.activity) : ACT_TEXT[ch.activity] || "here";
  const text = recordTalk(ch) || ch.name + " (" + ch.label + ", fictional): “" + cap(doing) + " until " + hhmm(now.until) + ", then " + (ACT_TEXT[next] || next) + ".”";
  ch.talk = { t: 5 }; ch.speed = 0; ch.path = null; setState(ch, "talking");
  record(ch, "talked with the trainee");
  emit("talked", ch);
  return { id: ch.id, name: ch.name, category: ch.category, text };
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// ---- events and description ---------------------------------------------------------------------------------------------
function emit(type, ch) { if (pop) for (const f of pop.listeners) try { f(type, ch); } catch (e) { /* a listener's error stays with it */ } }
export function onPopulation(fn) { if (pop) pop.listeners.add(fn); return () => pop && pop.listeners.delete(fn); }

export const population = {
  get count() { return pop ? pop.chars.length : 0; },
  get chars() { return pop ? pop.chars : []; },
  get log() { return pop ? pop.log : []; },
  get env() { return pop ? pop.env.id : null; },
  get farDrawn() { return pop ? pop.far.count : 0; },
  get queue() { return pop ? pop.queue.length : 0; },
  places: () => pop ? pop.places.list.map(({ kind, x, z, users, cap, label }) => ({ kind, x: +x.toFixed(1), z: +z.toFixed(1), users, cap, label })) : [],
  describe: () => pop ? pop.chars.map(c => ({ id: c.id, name: c.name, category: c.category, state: c.state, activity: c.activity, task: c.task,
    x: +c.x.toFixed(2), z: +c.z.toFixed(2), y: +c.p.root.position.y.toFixed(2), moving: !!c.goal, hidden: c.hidden, visible: c.p.root.visible, history: c.history.slice(-4) })) : [],
  spawn, remove, clear, goTo, talkTo, nearestCharacter, activityAt: (id, h) => { const c = pop && pop.chars.find(x => x.id === id); return c ? activityAt(c, h ?? clockState.hours) : null; },
  hold(id, fixed = true) { const c = pop && pop.chars.find(x => x.id === id); if (c) c.fixed = fixed; return !!c; },
};

// The environment group (and the people in it) is disposed by the engine on unload; forget the population then.
onEnvironment((type, d) => {
  if (type === "unloaded" && pop && pop.env.id === d.env) { for (const c of pop.chars) c.p.mixer.stopAllAction(); pop = null; }
});
