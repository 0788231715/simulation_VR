// 3D operations runtime (integration gaps 1, 3 and 5): runs one operation at a time inside Explore, in the loaded
// environment. An operation is a definition { id, title, codes, category, envs, minutes, briefing, safety, setup(k) }
// registered with defineOp(); setup receives a kit (k) to place props, task points, role-players and objectives.
//
//   objectives   k.obj(id, text, { need, weight, optional }) and k.tick(id): progress counts towards the score
//   task points  k.point({...}): interaction points in the environment (E uses them, digits pick a choice)
//   role-players k.person({...}): fictional civilians or staff who can follow the trainee or walk somewhere
//   props        k.prop(object, x, z): placed on the ground, removed when the operation ends
//   water        k.flood({...}): a level-controlled water body (walking, pace and vehicles all react to it)
//   obstacles    k.block(...) / k.unblock(shape): a gap or debris that blocks the way until cleared
//   events       k.after(s, fn), k.every(fn), k.say(from, text), k.log(text), k.breach(text)
// When every required objective is met, or the time runs out, or the trainee ends it, an after-action review is
// shown and the result is saved like any other trainer result (mode "op-<id>"), linked to the trainee and the
// open exercise when the name matches. Everything is training content with fictional people and places.
import * as THREE from "three";
import { st, $, name } from "../core/state.js";
import { rig } from "../render/scene.js";
import { world } from "../world/environmentManager.js";
import { onEnvironment } from "../world/engine/engine.js";
import { disposeTree } from "../render/dispose.js";
import { fleet, findSpots } from "../vehicles/fleet.js";
import { squad } from "../vehicles/squad.js";
import { radio } from "../vehicles/radio.js";
import { population } from "../characters/population.js";
import { TacAPI } from "../net/api.js";
import { comms } from "./comms.js";
import * as P from "./props.js";

export const OPS = new Map();
export function defineOp(def) {
  if (!def.id || !def.setup) throw new Error("an operation needs an id and setup(k)");
  OPS.set(def.id, { minutes: 20, envs: [], codes: [], briefing: [], safety: [], ...def });
  return def;
}
const TAU = Math.PI * 2;
export const ratingFor = (score, breaches, outcome) => outcome === "abandoned" ? "Not completed" : breaches ? "Needs improvement" : score >= 90 ? "Excellent" : score >= 60 ? "Competent" : "Needs practice";   // same PLACEHOLDER rule as the server's grader

export const ops = {
  active: null,
  last: null,          // the last after-action review
  listeners: new Set(),
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },

  start(id, { seed = null } = {}) {
    const def = OPS.get(id), env = world.env;
    if (!def) throw new Error("unknown operation " + id);
    if (!env || st.mode !== "explore") return null;
    this.stop(null);
    comms.attach(env);
    const group = new THREE.Group(); group.name = "op-" + id; env.group.add(group);
    const a = this.active = { def, env, group, t: 0, limit: def.minutes * 60, objectives: [], log: [], breaches: [], points: [], people: [], markers: [], tickers: [], timers: [], waters: [], shapes: [], carry: null, done: false, hint: "" };
    this._casualtyIn = fleet.casualtyIn; fleet.casualtyIn = 1e9;          // no random casualties during an operation
    const k = makeKit(a, seed ?? (Date.now() % 100000));
    a.k = k;
    try { def.setup(k); }
    catch (e) { console.error(e); this.stop(null); return "The operation could not be set up here: " + e.message; }
    this.log("Operation started: " + def.title + " in " + env.info.name);
    radio.say("Control", "Operation " + def.title + " is open. " + (def.briefing[0] || ""));
    this.emit("started", a);
    return a;
  },

  // outcome: "completed" | "time_up" | "abandoned" | null (cleared without a report: leaving the environment)
  stop(outcome = "abandoned") {
    const a = this.active; if (!a) return null;
    let report = null;
    if (outcome) report = this.report(outcome);
    for (const p of a.points) a.env.interactions.delete(p.id);
    for (const p of a.people) p.remove();
    for (const w of a.waters) { a.env.waters.delete(w.id); if (w.mesh) { w.mesh.parent?.remove(w.mesh); w.mesh.geometry.dispose(); } }
    for (const s of a.shapes) a.env.colliders.remove(s);
    if (a.waters.length || a.shapes.length) a.env._nav = null;
    a.group.parent?.remove(a.group); disposeTree(a.group);
    fleet.casualtyIn = this._casualtyIn || 150;
    comms.outages = comms.outages.filter(o => !o.op);
    this.active = null;
    this.emit("stopped", { outcome, report });
    return report;
  },

  log(text) { const a = this.active; if (!a) return; a.log.push({ t: Math.round(a.t), text }); if (a.log.length > 120) a.log.shift(); },
  emit(type, d) { for (const f of this.listeners) try { f(type, d); } catch (e) { console.warn("TacSim ops listener:", e); } },

  update(dt) {
    const a = this.active; if (!a || a.done) return;
    if (st.mode !== "explore" || world.env !== a.env) return;
    a.t += dt;
    for (const p of [...a.people]) { try { p.update(dt); } catch (e) { console.warn("TacSim role-player update failed; the role-player stops.", e); p.stop(); a.people.splice(a.people.indexOf(p), 1); } }
    for (const f of [...a.tickers]) { try { f(dt); } catch (e) { console.warn("TacSim operation update failed and was stopped.", e); a.tickers.splice(a.tickers.indexOf(f), 1); } }
    for (const tm of [...a.timers]) if (a.t >= tm.at) { a.timers.splice(a.timers.indexOf(tm), 1); try { tm.fn(); } catch (e) { console.warn(e); } }
    for (const m of a.markers) if (m.obj) m.obj.userData.tip.rotation.y += dt * 1.5;
    const req = a.objectives.filter(o => !o.optional);
    if (req.length && req.every(o => o.done)) { a.done = true; radio.say("Control", "All objectives met. Well done. Operation complete."); setTimeout(() => this.finish("completed"), 2500); return; }
    if (a.t >= a.limit) { a.done = true; radio.say("Control", "Time is up. End of operation."); this.finish("time_up"); }
  },
  finish(outcome) { const r = this.stop(outcome); if (r) this.emit("report", r); return r; },

  report(outcome) {
    const a = this.active, W = a.objectives.reduce((s, o) => s + o.weight, 0) || 1;
    const score = Math.round(100 * a.objectives.reduce((s, o) => s + o.weight * Math.min(1, o.count / o.need), 0) / W);
    const r = {
      id: a.def.id, title: a.def.title, codes: a.def.codes, category: a.def.category, environment: a.env.id, environmentName: a.env.info.name,
      outcome, score, rating: ratingFor(score, a.breaches.length, outcome), duration_s: Math.round(a.t),
      objectives: a.objectives.map(o => ({ id: o.id, text: o.text, done: o.done, count: o.count, need: o.need, optional: o.optional, at: o.at })),
      breaches: a.breaches.slice(), events: a.log.slice(-40), comms: comms.log.slice(-20), radio: radio.log.slice(-15).map(m => m.from + ": " + m.text),
      lessons: a.def.lessons || [],
    };
    this.last = r;
    // saved like every trainer result; the server rates it with the same placeholder rule
    TacAPI.save({ soldier: name(), weapon: "none", mode: ("op-" + a.def.id).slice(0, 20), position: "", score, shots: 0, hits: 0, duration_s: r.duration_s,
      details: { outcome, environment: r.environment, codes: r.codes, safety_breaches: r.breaches.length, objectives: r.objectives.map(o => ({ text: o.text, done: o.done, count: o.count, need: o.need })), breaches: r.breaches.map(b => b.text) } })
      .then(s => { r.saved = !!s; this.emit("saved", r); });
    return r;
  },

  // ---- presentation -------------------------------------------------------------------------------------------------
  taskLines() {
    const a = this.active; if (!a) return null;
    const left = Math.max(0, a.limit - a.t), mm = Math.floor(left / 60), ss = String(Math.floor(left % 60)).padStart(2, "0");
    return {
      title: "Operation: " + a.def.title + " · " + mm + ":" + ss + " left",
      codes: a.def.codes.join(", "),
      objectives: a.objectives.map(o => (o.done ? "✓ " : "☐ ") + o.text + (o.need > 1 ? " (" + Math.min(o.count, o.need) + "/" + o.need + ")" : "") + (o.optional ? " (optional)" : "")),
      hint: a.hint, carry: a.carry ? "Carrying: " + a.carry.label : "", last: a.log.slice(-3).map(l => l.t + " s: " + l.text),
      safety: a.def.safety,
    };
  },
  hudLine() {
    const a = this.active; if (!a) return null;
    const done = a.objectives.filter(o => o.done).length;
    return a.def.title + " · objectives " + done + "/" + a.objectives.length + (a.carry ? " · carrying " + a.carry.label : "") + " · O operations";
  },
  drawMap(c, X, Z) {
    const a = this.active; if (!a) return;
    for (const m of a.markers) {
      if (m.hidden) continue;
      c.fillStyle = m.done ? "#6fbf6f" : m.color; c.strokeStyle = "#000";
      if (m.r) { c.strokeStyle = m.color; c.beginPath(); c.arc(X(m.x), Z(m.z), Math.max(3, m.r * (X(1) - X(0))), 0, TAU); c.stroke(); }
      else { c.beginPath(); c.moveTo(X(m.x), Z(m.z) - 5); c.lineTo(X(m.x) + 4, Z(m.z)); c.lineTo(X(m.x), Z(m.z) + 5); c.lineTo(X(m.x) - 4, Z(m.z)); c.closePath(); c.fill(); }
      if (m.label) { c.fillStyle = "#fff"; c.font = "8px sans-serif"; c.fillText(m.label, X(m.x) + 5, Z(m.z) - 4); }
    }
    for (const p of a.people) if (!p.gone) { c.fillStyle = p.following ? "#ffd54f" : "#e0e0e0"; c.fillRect(X(p.x) - 1.5, Z(p.z) - 1.5, 3, 3); }
  },
  // Digits 1-9 pick a choice at the task point in reach
  key(code) {
    const a = this.active; if (!a) return false;
    const i = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9"].indexOf(code);
    if (i < 0) return false;
    const p = a.env.nearestInteraction(rig.position.x, rig.position.z, 1.2);
    if (!p || !p.choices || i >= p.choices.length) return false;
    return this.choose(p, i);
  },
  choose(p, i) {
    const msg = p.choose(i);
    if (msg) { this.log(p.label + ": " + p.choices[i] + ". " + msg); this.emit("message", msg); }
    return msg || true;
  },
  describe() {
    const a = this.active;
    return a ? { id: a.def.id, t: Math.round(a.t), objectives: a.objectives.map(o => ({ id: o.id, done: o.done, count: o.count, need: o.need })), points: a.points.map(p => ({ id: p.id, label: p.label, x: +p.x.toFixed(1), z: +p.z.toFixed(1), choices: p.choices || null })), people: a.people.map(p => ({ name: p.name, x: +p.x.toFixed(1), z: +p.z.toFixed(1), following: p.following, arrived: p.arrived, model: p.ch ? "character" : "figure" })), markers: a.markers.map(m => ({ label: m.label, x: +m.x.toFixed(1), z: +m.z.toFixed(1), done: m.done })), carry: a.carry?.id ?? null, breaches: a.breaches.length } : null;
  },
};

// ---- the kit an operation's setup receives ------------------------------------------------------------------------------
function makeKit(a, seed) {
  const env = a.env, rnd = mulberry(seed), me = () => (fleet.onFoot || rig.position);
  const L = fleet.layout, start = { x: rig.position.x, z: rig.position.z };
  const base = L ? { x: L.base[0], z: L.base[1] } : { ...start };
  let n = 0;
  const k = {
    env, rnd, start, base, layout: L, props: P, fleet, squad, comms, radio, get t() { return a.t; },
    me, dist: (x, z) => Math.hypot(me().x - x, me().z - z),
    // ---- places
    walkSpot({ near = start, minR = 10, maxR = 80, r = .8, tries = 200, avoid = [], spacing = 6, road = true } = {}) {
      const [cx, cz] = Array.isArray(near) ? near : [near.x, near.z];
      for (let i = 0; i < tries; i++) {
        const ang = rnd() * TAU, d = minR + rnd() * (maxR - minR), x = cx + Math.cos(ang) * d, z = cz + Math.sin(ang) * d;
        if (!env.walkable(x, z, r) || env.zones.has(x, z, "landing_zone") || (!road && env.roadAt(x, z))) continue;
        if (avoid.some(([px, pz]) => Math.hypot(px - x, pz - z) < spacing)) continue;
        return [x, z];
      }
      return null;
    },
    walkSpots(nn, o = {}) { const out = []; for (let i = 0; i < nn; i++) { const p = k.walkSpot({ ...o, avoid: (o.avoid || []).concat(out) }); if (p) out.push(p); } return out; },
    flatSpot(o = {}) { const [cx, cz] = Array.isArray(o.near) ? o.near : o.near ? [o.near.x, o.near.z] : [start.x, start.z]; return findSpots(env, cx, cz, { n: 1, r: o.r || 3, spacing: o.spacing || 8, minR: o.minR || 8, maxR: o.maxR || 120, avoid: o.avoid || [] })[0] || k.walkSpot(o); },
    flatSpots(nn, o = {}) { const [cx, cz] = Array.isArray(o.near) ? o.near : o.near ? [o.near.x, o.near.z] : [start.x, start.z]; const s = findSpots(env, cx, cz, { n: nn, r: o.r || 3, spacing: o.spacing || 8, minR: o.minR || 8, maxR: o.maxR || 140, avoid: o.avoid || [] }); while (s.length < nn) { const p = k.walkSpot({ ...o, avoid: s.concat(o.avoid || []) }); if (!p) break; s.push(p); } return s; },
    high({ near = start, minR = 30, maxR = 220 } = {}) { let best = null, bh = -1e9; for (let i = 0; i < 160; i++) { const p = k.walkSpot({ near, minR, maxR, tries: 6 }); if (p && env.height(...p) > bh) { bh = env.height(...p); best = p; } } return best; },
    low({ near = start, minR = 20, maxR = 160 } = {}) { let best = null, bh = 1e9; for (let i = 0; i < 160; i++) { const p = k.walkSpot({ near, minR, maxR, tries: 6 }); if (p && env.height(...p) < bh) { bh = env.height(...p); best = p; } } return best; },
    // a point on a road (3 m or wider) between minR and maxR from near, with the road's heading (yaw: facing along it)
    road({ near = start, minR = 15, maxR = 160, width = 3 } = {}) {
      const [cx, cz] = Array.isArray(near) ? near : [near.x, near.z], cand = [];
      for (const net of env.roads) for (const r of net.roads) {
        if (r.width < width) continue;
        for (let i = 0; i < r.pts.length - 1; i++) {
          const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1], x = (x0 + x1) / 2, z = (z0 + z1) / 2, d = Math.hypot(x - cx, z - cz);
          if (d >= minR && d <= maxR && Math.hypot(x1 - x0, z1 - z0) > 2 && !env.zones.has(x, z, "danger")) cand.push({ x, z, yaw: Math.atan2(-(x1 - x0), -(z1 - z0)), width: r.width, d, road: r.id });
        }
      }
      if (!cand.length) return null;
      cand.sort((p, q) => p.d - q.d);
      return cand[Math.floor(rnd() * Math.min(cand.length, 6))];
    },
    // ---- things in the world
    prop(obj, x, z, { yaw = 0, y = null, sink = 0, collide = 0, tag = "debris" } = {}) {
      obj.position.set(x, (y ?? env.height(x, z)) - sink, z); obj.rotation.y = yaw; a.group.add(obj);
      if (collide) a.shapes.push(env.colliders.circle(x, z, collide, tag));
      return obj;
    },
    block(x, z, w, d, rot = 0, tag = "debris") { const s = env.colliders.box(x, z, w, d, rot, tag); a.shapes.push(s); env._nav = null; return s; },
    unblock(s) { if (s && env.colliders.remove(s)) { a.shapes.splice(a.shapes.indexOf(s), 1); env._nav = null; } },
    remove(obj) { if (obj) { obj.parent?.remove(obj); disposeTree(obj); } },
    point({ label, x, z, r = 1.4, prompt = "", use = null, choices = null, choose = null, kind = "operation" }) {
      const id = "op-" + a.def.id + "-" + (n++);
      const p = { id, kind, label, x, z, radius: r, prompt, states: null, choices, choose,
        use: () => { const m = use ? use(p) : null; if (m) ops.log(label + ": " + m); return { message: m || prompt } } };
      env.interactions.set(id, p); a.points.push(p);
      return p;
    },
    unpoint(p) { if (!p) return; env.interactions.delete(p.id); const i = a.points.indexOf(p); if (i >= 0) a.points.splice(i, 1); },
    mark(x, z, { label = "", color = "#ffd54f", beacon = true, r = 0 } = {}) {
      const m = { x, z, label, color, r, done: false, hidden: false, obj: null };
      if (beacon) { m.obj = P.beacon(parseInt(color.slice(1), 16)); k.prop(m.obj, x, z); }
      m.move = (nx, nz) => { m.x = nx; m.z = nz; if (m.obj) m.obj.position.set(nx, env.height(nx, nz), nz); };
      m.finish = () => { m.done = true; if (m.obj) m.obj.visible = false; };
      m.hide = (h = true) => { m.hidden = h; if (m.obj) m.obj.visible = !h && !m.done; };
      a.markers.push(m); return m;
    },
    flood({ x, z, r, level }) {
      const id = "op-flood-" + (n++), mesh = P.floodDisc(r);
      mesh.position.set(x, level, z); env.group.add(mesh);
      const w = { id, label: "Flood water", shape: { type: "circle", x, z, r }, level, min: level - 6, max: level + 6, mesh, runoff: null };
      env.waters.set(id, w); a.waters.push(w); env._nav = null;
      return w;
    },
    setLevel(w, level) { env.setWaterLevel(w.id, level); },
    person(o) { const p = makePerson(a, k, o); a.people.push(p); return p; },
    casualty(x, z) { return fleet.addCasualty(x, z); },
    // ---- objectives and events
    obj(id, text, { need = 1, weight = 1, optional = false } = {}) { const o = { id, text, need, weight, optional, count: 0, done: false, at: null }; a.objectives.push(o); return o; },
    tick(id, by = 1) {
      const o = a.objectives.find(x => x.id === id); if (!o || o.done) return false;
      o.count += by;
      if (o.count >= o.need) { o.done = true; o.at = Math.round(a.t); ops.log("Objective met: " + o.text); radio.say("Control", "Objective met: " + o.text + "."); ops.emit("objective", o); }
      return o.done;
    },
    isDone: id => !!a.objectives.find(x => x.id === id)?.done,
    count: id => a.objectives.find(x => x.id === id)?.count || 0,
    say: (from, text) => radio.say(from, text),
    log: text => ops.log(text),
    hint: text => { a.hint = text; },
    breach(text) { if (a.breaches.some(b => b.text === text)) return; a.breaches.push({ t: Math.round(a.t), text }); ops.log("Safety: " + text); radio.say("Safety officer", text); },
    after(s, fn) { a.timers.push({ at: a.t + s, fn }); },
    every(fn) { a.tickers.push(fn); },
    get carry() { return a.carry; }, set carry(v) { a.carry = v; },
    // environment settings through the trainer's own controls (so the menu shows them)
    setWeather(id) { const el = $("wx"); if (el && [...el.options].some(o => o.value === id)) { el.value = id; el.dispatchEvent(new Event("change")); } },
    setTime(id) { const el = $("tod"); if (el && [...el.options].some(o => o.value === id)) { el.value = id; el.dispatchEvent(new Event("change")); } },
    squadNear(x, z, r = 10) { return squad.members.filter(m => !m.mounted && Math.hypot(m.x - x, m.z - z) < r).length; },
    inVehicle(types = null) { const v = fleet.player; return v && (!types || types.includes(v.type)) ? v : null; },
    onComms(fn) { const off = comms.on(fn); a.tickers.push(() => { if (!ops.active || ops.active !== a) off(); }); },
  };
  return k;
}

// ---- role-players --------------------------------------------------------------------------------------------------------
// A character from the character system when it is loaded (walks on the navigation grid with animations), else a
// simple figure that walks straight with collision. follow: stays 2-3 m behind the trainee.
function makePerson(a, k, { x, z, name = "Resident", label = "civilian", category = "civilian", shirt = 0x5b7fa6, point = null }) {
  const env = a.env;
  let ch = null;
  try { if (population.count) ch = population.spawn(category, x, z, { fixed: true }); } catch (e) { ch = null; }
  let fig = null;
  if (ch) { ch.name = name; ch.label = label; }
  else { fig = P.figure(shirt); const w = env.walkable(x, z) ? [x, z] : (env.nav.nearestWalkable(x, z, 6) || [x, z]); x = w[0]; z = w[1]; k.prop(fig, x, z); }
  const p = {
    name, label, ch, fig, x: ch ? ch.x : x, z: ch ? ch.z : z, goal: null, following: false, arrived: false, gone: false, path: null, pi: 0, _t: 0, point: null,
    go(tx, tz, { run = false } = {}) { this.goal = { x: tx, z: tz, run }; this.following = false; this.arrived = false; this.path = null; if (ch) population.goTo(ch, tx, tz, { run, task: "idle" }); },
    follow(on = true) { this.following = on; this.goal = null; this.arrived = false; if (!on && ch) population.goTo(ch, ch.x, ch.z); },
    stop() { this.goal = null; this.following = false; if (ch) population.goTo(ch, ch.x, ch.z); },
    remove() { if (this.gone) return; this.gone = true; if (this.point) k.unpoint(this.point); if (ch) population.remove(ch.id); else if (fig) k.remove(fig); },
    update(dt) {
      if (this.gone) return;
      if (ch) { this.x = ch.x; this.z = ch.z; }
      const t = k.me();
      if (this.following) {
        const d = Math.hypot(t.x - this.x, t.z - this.z);
        if ((this._t -= dt) <= 0) { this._t = 1; if (d > 3.5) { const tx = t.x + (this.x - t.x) / d * 2.5, tz = t.z + (this.z - t.z) / d * 2.5; if (ch) population.goTo(ch, tx, tz, { run: d > 12 }); else this.walkTarget = [tx, tz]; } else this.walkTarget = null; }
        if (!ch && this.walkTarget) this.walk(dt, ...this.walkTarget, d > 12);
      } else if (this.goal) {
        if (Math.hypot(this.goal.x - this.x, this.goal.z - this.z) < 1.6) { this.arrived = true; this.goal = null; }
        else if (!ch) this.walk(dt, this.goal.x, this.goal.z, this.goal.run);
      }
      if (this.point) { this.point.x = this.x; this.point.z = this.z; }
      if (fig) { fig.position.set(this.x, env.height(this.x, this.z), this.z); }
    },
    walk(dt, tx, tz, run) {
      if (!this.path || this.path.tx !== tx) { const pth = env.findPath(this.x, this.z, tx, tz); this.path = pth && pth.length ? pth : [[tx, tz]]; this.path.tx = tx; this.pi = 0; }
      const wp = this.path[Math.min(this.pi, this.path.length - 1)], dx = wp[0] - this.x, dz = wp[1] - this.z, d = Math.hypot(dx, dz);
      if (d < .5) { if (this.pi < this.path.length - 1) this.pi++; return; }
      const s = Math.min(d, (run ? 2.6 : 1.3) * dt), c = env.collide(this.x + dx / d * s, this.z + dz / d * s, .3);
      this.x = c.x; this.z = c.z; if (fig) fig.rotation.y = Math.atan2(dx, dz);
    },
  };
  if (point) p.point = k.point({ ...point, x: p.x, z: p.z });
  return p;
}

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

onEnvironment(type => { if (type === "unloaded" && ops.active) ops.stop(null); });
