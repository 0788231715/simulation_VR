// Environment engine (expansion Phase 3).
//
// Every environment is a definition { info, profile, build(ctx) } registered with defineEnvironment(). Loading one
// builds it with a context that collects what the simulation needs besides the 3D scene:
//
//   height(x, z)        ground height in metres            surface(x, z)    "grass", "soil", "road", "sand", ...
//   colliders           obstacles (Colliders)               zones            named areas (Zones)
//   water bodies        level-controlled water surfaces     interactions     points a trainee can use
//   nav                 walkable grid + A* (built on first use)
//   profile             lighting, ambience, weather allowed, climate (read by Phases 5 and 7)
//   roads               road and pathway networks (world/roads.js)
//   sounds              positional sound sources (a stream, a generator, a market), louder when near
//   query(x, z, r)      spatial query: obstacles, interaction points, zones, surface and water around a point
//
// Only one environment is loaded at a time: switching disposes the previous one's geometry, materials and
// textures (shared, kept resources excepted), so memory stays flat on an 8 GB laptop. State that changes while
// the environment runs (water levels, interaction states, environment-specific values) is plain JSON and can be
// saved and restored, also into the deterministic Simulation core.
import * as THREE from "three";
import { scene } from "../../render/scene.js";
import { disposeTree, keep } from "../../render/dispose.js";
import { Colliders } from "./spatial.js";
import { NavGrid, smoothPath } from "./navgrid.js";
import { Zones, contains } from "./zones.js";

export const SAVE_VERSION = 1;
const defs = new Map();
const listeners = new Set();

// Default profile: the values the village used before the engine existed (so it looks and sounds the same).
export const DEFAULT_PROFILE = {
  lighting: { turbidity: 4, rayleigh: 1.4, mie: .006, fogScale: 1, fogTint: null, groundDay: 0x5a4a35 },
  ambience: "rural",
  weather: ["clear", "overcast", "mist", "rain"],
  climate: { tempDay: 24, tempNight: 15, humidity: .65, surface: "soil" },
  nav: { bounds: { x0: -200, z0: -200, x1: 200, z1: 200 }, cell: 2, maxSlope: .6, radius: .4 },
};

export function defineEnvironment(def) {
  if (!def?.info?.id || typeof def.build !== "function") throw new Error("an environment needs info.id and build(ctx)");
  defs.set(def.info.id, def);
  return def;
}
export const environments = () => [...defs.values()].map(d => d.info);
export const hasEnvironment = id => defs.has(id);
export function onEnvironment(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = (type, data) => listeners.forEach(fn => { try { fn(type, data); } catch (e) { console.warn("TacSim environment listener:", e); } });

// One water material for every water surface in every environment (never disposed)
let waterMat = null;
function waterMaterial() {
  return waterMat ||= keep(new THREE.MeshStandardMaterial({ color: 0x3d5a4f, roughness: .15, metalness: .1, transparent: true, opacity: .82, depthWrite: false }));
}

function waterGeometry(shape) {
  if (shape.type === "rect") {
    const g = new THREE.PlaneGeometry(shape.x1 - shape.x0, shape.z1 - shape.z0);
    g.rotateX(-Math.PI / 2); g.translate((shape.x0 + shape.x1) / 2, 0, (shape.z0 + shape.z1) / 2);
    return g;
  }
  if (shape.type === "circle") { const g = new THREE.CircleGeometry(shape.r, 32); g.rotateX(-Math.PI / 2); g.translate(shape.x, 0, shape.z); return g; }
  const s = new THREE.Shape(shape.pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2);
  return g;
}

class Environment {
  constructor(def, seed) {
    this.def = def; this.id = def.info.id; this.info = def.info; this.seed = seed;
    this.profile = merge(DEFAULT_PROFILE, def.profile || {});
    this.colliders = new Colliders();
    this.zones = new Zones();
    this.waters = new Map();         // id -> { id, shape, level, min, max, mesh, label }
    this.interactions = new Map();   // id -> { id, kind, label, x, z, radius, prompt, states, use }
    this.roads = [];                 // RoadNetwork instances
    this.sounds = [];                // { id, kind, x, z, radius, volume }
    this.lamps = [];                 // artificial lights { id, kind, x, y, z, range, color } (switched on at night, Phase 5)
    this.updaters = [];              // per-frame functions (dust, water ripples, moving parts)
    this.state = { interactions: {}, water: {}, custom: {} };
    this._height = () => 0;
    this._surface = null;
    this._nav = null;
    this.group = null;
  }

  height(x, z) { return this._height(x, z); }

  // The water surface at (x, z), if the point is inside a water body and below its level
  waterAt(x, z) {
    for (const w of this.waters.values()) if (contains(w.shape, x, z) && w.level > this._height(x, z)) return w;
    return null;
  }
  waterDepth(x, z) { const w = this.waterAt(x, z); return w ? w.level - this._height(x, z) : 0; }

  surface(x, z) {
    if (this.waterDepth(x, z) > .05) return "water";
    return this._surface ? this._surface(x, z) : this.profile.climate.surface;
  }

  // Can a person stand here? (slope, obstacles, deep water, no-go and danger zones)
  walkable(x, z, r = this.profile.nav.radius) {
    if (this.zones.has(x, z, "no_go") || this.zones.has(x, z, "danger")) return false;
    if (this.waterDepth(x, z) > .5) return false;
    const e = 1, dh = Math.max(Math.abs(this._height(x + e, z) - this._height(x - e, z)), Math.abs(this._height(x, z + e) - this._height(x, z - e))) / (2 * e);
    if (dh > this.profile.nav.maxSlope) return false;
    return !this.colliders.blocked(x, z, r);
  }

  // Built on first use: building it for a large environment takes a moment, and many sessions never need it.
  get nav() {
    if (!this._nav) {
      const t0 = performance.now(), n = this.profile.nav, { x0, z0, x1, z1 } = n.bounds, c = n.cell;
      // ground height once per cell corner (the height functions are the expensive part), slope from the corners
      const W = Math.ceil((x1 - x0) / c) + 1, H = Math.ceil((z1 - z0) / c) + 1, hs = new Float32Array(W * H);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) hs[j * W + i] = this._height(x0 + i * c, z0 + j * c);
      const r = n.radius, maxRise = n.maxSlope * c;
      this._nav = new NavGrid(n.bounds, c, (x, z, i, j) => {
        const a = hs[j * W + i], b = hs[j * W + i + 1], d = hs[(j + 1) * W + i], e = hs[(j + 1) * W + i + 1];
        if (Math.max(Math.abs(a - b), Math.abs(d - e), Math.abs(a - d), Math.abs(b - e)) > maxRise) return false;
        if (this.zones.has(x, z, "no_go") || this.zones.has(x, z, "danger")) return false;
        if (this.waters.size && this.waterDepth(x, z) > .5) return false;
        return !this.colliders.blocked(x, z, r);
      });
      this._nav.buildMs = Math.round(performance.now() - t0);
      this._navLevels = Object.fromEntries([...this.waters.values()].map(w => [w.id, w.level]));
    }
    return this._nav;
  }

  findPath(ax, az, bx, bz) {
    const r = this.profile.nav.radius;
    return this.nav.path(ax, az, bx, bz, { smooth: (x0, z0, x1, z1) => this.colliders.segmentClear(x0, z0, x1, z1, r) && this._lineWalkable(x0, z0, x1, z1) });
  }
  _lineWalkable(ax, az, bx, bz) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (this.profile.nav.cell / 2));
    for (let i = 0; i <= n; i++) { const t = i / Math.max(1, n); if (!this.nav.isWalkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
    return true;
  }

  // ---- spatial queries ------------------------------------------------------------------------------------------
  // Everything the environment knows about the ground around (x, z) within r metres
  query(x, z, r = 5, { tag = null } = {}) {
    const obstacles = this.colliders.query(x, z, r).filter(s => !tag || s.tag === tag)
      .map(s => ({ type: s.type, tag: s.tag, id: s.id ?? null, x: s.x, z: s.z, distance: +Math.max(0, Math.hypot(s.x - x, s.z - z) - s.reach).toFixed(2) }));
    const interactions = [...this.interactions.values()].filter(p => Math.hypot(p.x - x, p.z - z) <= r + p.radius)
      .map(p => ({ id: p.id, kind: p.kind, label: p.label, distance: +Math.hypot(p.x - x, p.z - z).toFixed(2), state: this.state.interactions[p.id] ?? null }));
    const road = this.roadAt(x, z);
    return { x, z, height: +this.height(x, z).toFixed(2), surface: this.surface(x, z), water: +this.waterDepth(x, z).toFixed(2),
      road: road ? { id: road.id, surface: road.surface } : null, zones: this.zones.at(x, z).map(zn => zn.id), obstacles, interactions };
  }
  // Nearest obstacle of a kind ("building", "tree", ...) within r metres, or null
  nearestObstacle(x, z, r = 20, tag = null) {
    let best = null, bd = Infinity;
    for (const s of this.colliders.query(x, z, r)) if (!tag || s.tag === tag) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  roadAt(x, z) { for (const n of this.roads) { const r = n.at(x, z); if (r) return r; } return null; }

  // Keep a moving body (r metres wide) out of obstacles; returns the corrected position
  collide(x, z, r = .3) { return this.colliders.resolve(x, z, r); }

  // ---- water -----------------------------------------------------------------------------------------------
  setWaterLevel(id, level) {
    const w = this.waters.get(id);
    if (!w) throw new Error(`no water body ${id}`);
    w.level = Math.max(w.min, Math.min(w.max, level));
    if (w.mesh) w.mesh.position.y = w.level;
    this.state.water[id] = w.level;
    // flooding changes where people can walk: rebuild the grid when next needed, once the level has moved enough
    // to matter (small changes every second would otherwise rebuild it constantly)
    if (this._nav && Math.abs(w.level - (this._navLevels?.[id] ?? w.level)) > .25) this._nav = null;
    emit("water", { env: this.id, id, level: w.level });
    return w.level;
  }

  // ---- interactions ----------------------------------------------------------------------------------------
  nearestInteraction(x, z, maxDist = 2.5) {
    let best = null, bd = maxDist;
    for (const p of this.interactions.values()) {
      const d = Math.hypot(p.x - x, p.z - z) - p.radius;
      if (d <= bd) { bd = d; best = p; }
    }
    return best;
  }
  interact(id, actor = "trainee") {
    const p = this.interactions.get(id);
    if (!p) throw new Error(`no interaction point ${id}`);
    const before = this.state.interactions[id] ?? p.states?.[0] ?? null;
    let after = before, message = p.prompt;
    if (p.states && p.states.length > 1) after = p.states[(p.states.indexOf(before) + 1) % p.states.length];
    if (p.use) { const r = p.use(this, before, actor); if (r) { after = r.state ?? after; message = r.message ?? message; } }
    this.state.interactions[id] = after;
    const e = { env: this.id, id, kind: p.kind, actor, before, after, message };
    emit("interaction", e);
    return e;
  }

  // ---- save and restore ----------------------------------------------------------------------------------------
  save() { return structuredClone({ version: SAVE_VERSION, env: this.id, seed: this.seed, state: this.state }); }
  restore(data) {
    if (data.version !== SAVE_VERSION) throw new Error(`unknown environment save version ${data.version}`);
    if (data.env !== this.id) throw new Error(`the save is for ${data.env}, not ${this.id}`);
    for (const [id, level] of Object.entries(data.state.water || {})) if (this.waters.has(id)) this.setWaterLevel(id, level);
    this.state.interactions = structuredClone(data.state.interactions || {});
    this.state.custom = structuredClone(data.state.custom || {});
    if (this.def.restore) this.def.restore(this, this.state.custom);
    emit("restored", { env: this.id });
  }

  // Plain description for the dashboard, maps and tests
  describe() {
    return {
      id: this.id, name: this.info.name, note: this.info.note, seed: this.seed, profile: this.profile,
      zones: this.zones.describe(), colliders: this.colliders.count, roads: this.roads.flatMap(n => n.describe()),
      sounds: this.sounds.map(s => ({ ...s })), lamps: this.lamps.length,
      water: [...this.waters.values()].map(({ id, label, shape, level, min, max, runoff }) => ({ id, label, shape, level, min, max, runoff })),
      interactions: [...this.interactions.values()].map(({ id, kind, label, x, z, radius, prompt }) => ({ id, kind, label, x, z, radius, prompt, state: this.state.interactions[id] ?? null })),
      stats: this.group?.userData.stats || {},
    };
  }

  dispose() {
    if (this.group) { scene.remove(this.group); disposeTree(this.group); this.group = null; }
    for (const w of this.waters.values()) w.mesh = null;
    this._nav = null;
  }
}

function merge(a, b) {
  const out = structuredClone(a);
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === "object" && !Array.isArray(v) && typeof out[k] === "object" && out[k] ? merge(out[k], v) : v;
  return out;
}

// The context an environment's build(ctx) receives
function context(env) {
  return {
    seed: env.seed,
    setHeight: fn => { env._height = fn; },
    setSurface: fn => { env._surface = fn; },
    colliders: env.colliders,
    zone: z => env.zones.add(z),
    // runoff (optional): { k: metres of rise per mm of stored rain, tau: drain time constant in s, bank: flood level }
    water: ({ id, label = id, shape, level, min = level - 2, max = level + 3, visible = true, runoff = null }) => {
      const w = { id, label, shape, level, min, max, mesh: null, runoff };
      if (visible) { w.mesh = new THREE.Mesh(waterGeometry(shape), waterMaterial()); w.mesh.name = "water-" + id; w.mesh.position.y = level; w.mesh.receiveShadow = true; }
      env.waters.set(id, w); env.state.water[id] = level;
      return w;
    },
    interaction: ({ id, kind, label, x, z, radius = 1.5, prompt = "", states = null, use = null }) => {
      if (env.interactions.has(id)) throw new Error(`interaction ${id} defined twice`);
      const p = { id, kind, label, x, z, radius, prompt, states, use };
      env.interactions.set(id, p);
      if (states) env.state.interactions[id] = states[0];
      return p;
    },
    // a RoadNetwork (world/roads.js) the environment uses: kept for queries, maps and navigation
    roads: network => { env.roads.push(network); return network; },
    // a positional sound source: kind is one of the ambience voices (stream, generator, market, birds, wind)
    sound: ({ id, kind, x, z, radius = 40, volume = 1 }) => { const s = { id: id || kind + "-" + env.sounds.length, kind, x, z, radius, volume }; env.sounds.push(s); return s; },
    // an artificial light (street lamp, building light): its position and reach; Phase 5 switches them on at night
    lamp: ({ id, kind = "street", x, y = 5, z, range = 14, color = 0xffd9a0 }) => { const l = { id: id || "lamp-" + env.lamps.length, kind, x, y, z, range, color }; env.lamps.push(l); return l; },
    // a function called every frame with (dt, t) while the environment is loaded
    onUpdate: fn => { env.updaters.push(fn); },
    custom: env.state.custom,
  };
}

// ---- the engine: one loaded environment at a time --------------------------------------------------------------------
export const current = { env: null };

export function loadEnvironment(id, { seed = 1 } = {}) {
  const def = defs.get(id);
  if (!def) throw new Error(`unknown environment ${id}`);
  if (current.env && current.env.id === id && current.env.seed === seed) return current.env;
  unloadEnvironment();
  const t0 = performance.now(), env = new Environment(def, seed);
  emit("loading", { env: id });
  let group;
  try {
    const r = def.build(context(env));
    group = isIterator(r) ? drain(r) : r;
    group ||= new THREE.Group();
  } catch (e) { fail(env, id, e); }
  return finishLoad(env, group, t0);
}

const isIterator = r => r && typeof r.next === "function" && typeof r[Symbol.iterator] === "function";
function drain(it) { for (;;) { const s = it.next(); if (s.done) return s.value; } }
function fail(env, id, e) {   // a failed build leaves nothing half-loaded behind
  env.dispose(); env.sounds.length = 0; env.updaters.length = 0;
  emit("error", { env: id, message: String(e?.message || e) });
  throw new Error(`environment ${id} could not be built: ${e?.message || e}`);
}

// Staged loading for the selection screen: a build written as a generator (function*) yields a stage label
// between steps; the page is redrawn between them, so the progress bar moves. onProgress(fraction, label).
export async function loadEnvironmentAsync(id, { seed = 1, onProgress = () => {} } = {}) {
  const def = defs.get(id);
  if (!def) throw new Error(`unknown environment ${id}`);
  if (current.env && current.env.id === id && current.env.seed === seed) { onProgress(1, "Ready"); return current.env; }
  unloadEnvironment();
  const env = new Environment(def, seed), stages = def.info.stages || 1, frame = () => new Promise(r => requestAnimationFrame(() => r()));
  emit("loading", { env: id });
  onProgress(0, "Preparing"); await frame();
  const t0 = performance.now();
  let group, done = 0;
  try {
    const r = def.build(context(env));
    if (isIterator(r)) {
      for (;;) {
        const s = r.next();
        if (s.done) { group = s.value; break; }
        onProgress(Math.min(.95, ++done / stages), String(s.value || "Building")); await frame();
      }
    } else group = r;
    group ||= new THREE.Group();
  } catch (e) { fail(env, id, e); }
  const out = finishLoad(env, group, t0);
  onProgress(1, "Ready");
  return out;
}

function finishLoad(env, group, t0) {
  const id = env.id;
  group.name ||= "env-" + id;
  for (const w of env.waters.values()) if (w.mesh) group.add(w.mesh);
  env.group = group;
  group.userData.height = (x, z) => env.height(x, z);    // older code reads these from the group
  group.userData.env = env;
  scene.add(group);
  env.loadMs = Math.round(performance.now() - t0);
  current.env = env;
  emit("loaded", { env: id, ms: env.loadMs });
  return env;
}

export function unloadEnvironment() {
  const env = current.env;
  if (!env) return;
  env.dispose();
  current.env = null;
  env.sounds.length = 0; env.updaters.length = 0; env.lamps.length = 0;
  emit("unloaded", { env: env.id });
}

// Called every frame by the trainer: runs the loaded environment's update functions (a failing one is dropped)
export function tickEnvironment(dt, t) {
  const env = current.env; if (!env) return;
  for (const fn of [...env.updaters]) {
    try { fn(dt, t, env); } catch (e) { console.warn("TacSim: environment update failed and was stopped.", e); env.updaters.splice(env.updaters.indexOf(fn), 1); }
  }
}

export { smoothPath };
