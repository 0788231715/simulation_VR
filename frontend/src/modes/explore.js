// Explore mode (Phase 3): walk the loaded environment on foot without a weapon, using the environment engine:
// ground height, obstacles, zones (danger areas and deep water cannot be entered), surfaces and interaction
// points (E or the Use button). Everything that happens is logged for the after-action record.
import { st, $ } from "../core/state.js";
import { rig } from "../render/scene.js";
import { world } from "../world/environmentManager.js";
import { conditions } from "../world/conditions.js";
import { nearestCharacter, talkTo } from "../characters/population.js";
import { fleet } from "../vehicles/fleet.js";
import { squad } from "../vehicles/squad.js";
import { radio } from "../vehicles/radio.js";
import { cam } from "../render/scene.js";
import { Vector3 } from "three";
import { ops } from "../ops/runtime.js";
import { comms } from "../ops/comms.js";
import { showOperations } from "../ops/panel.js";

const SPAWN = { village: [0, 46], plain: [0, 20] };
export const explore = {
  log: [],            // { t, type, text }
  near: null,         // the interaction point in reach
  info: "",
  distance: 0,
  start() {
    const env = world.env, [x, z] = (env && env.def.spawn) || SPAWN[world.id] || [0, 0];
    rig.position.set(x, env ? env.height(x, z) : 0, z);
    st.yaw = 0; st.pitch = 0;
    this.log = []; this.near = null; this.distance = 0;
    this.record("start", "Started exploring " + (env ? env.info.name : "the environment"));
    // Part D: the vehicles of the area and the trainee's squad (they stay until the environment or the mode changes)
    if (env) { radio.clear(); fleet.ensure(env); squad.start(env, x, z, st.yaw); squad.casualties = fleet.casualties; comms.attach(env); }
  },
  record(type, text) { this.log.push({ t: +((performance.now() - st.t0) / 1000).toFixed(1), type, text }); if (this.log.length > 200) this.log.shift(); },

  // mx, mz: -1..1 input (strafe, forward is -1); run: faster
  update(dt, mx, mz, run) {
    const env = world.env;
    if (!env) return;
    if (fleet.player) {   // driving or flying: the fleet moves the view; only the prompt is kept up to date
      const msg = fleet.playerUsePrompt();
      if (msg !== this.vehicleMsg) { this.vehicleMsg = msg; this.near = null; showPrompt(msg ? { vehicle: msg } : null, env); }
      return;
    }
    const len = Math.hypot(mx, mz);
    if (len > .05) {
      // pace: surface, mud, puddles, wading, darkness and visibility from the environmental simulation (Phase 5)
      this.pace = conditions.pace(env, rig.position.x, rig.position.z);
      const k = (run ? 3.2 : 1.5) * this.pace * dt / Math.max(1, len), yw = st.yaw;
      let nx = rig.position.x + (Math.cos(yw) * mx + Math.sin(yw) * mz) * k;
      let nz = rig.position.z + (-Math.sin(yw) * mx + Math.cos(yw) * mz) * k;
      ({ x: nx, z: nz } = env.collide(nx, nz, .35));                // slide along walls, trunks and tanks
      ({ x: nx, z: nz } = fleet.collide(nx, nz, .35));              // and around vehicles
      if (this.canStand(env, nx, nz)) {
        this.distance += Math.hypot(nx - rig.position.x, nz - rig.position.z);
        rig.position.x = nx; rig.position.z = nz;
      } else if (!this.warned) { this.warned = true; this.record("blocked", this.reason(env, nx, nz)); }
    } else this.warned = false;
    const gy = env.height(rig.position.x, rig.position.z);
    rig.position.y += (gy - rig.position.y) * Math.min(1, dt * 10);   // follow the ground smoothly
    // the nearest interaction point, or else the nearest character (Phase 7) within reach
    const vmsg = fleet.usePrompt(rig.position.x, rig.position.z);
    const p = env.nearestInteraction(rig.position.x, rig.position.z, 1.2) || (vmsg ? null : nearestCharacter(rig.position.x, rig.position.z, 2));
    if (!p && vmsg) { if (vmsg !== this.vehicleMsg || this.near) { this.vehicleMsg = vmsg; this.near = null; showPrompt({ vehicle: vmsg }, env); } }
    else if (p !== this.near || this.vehicleMsg) { this.near = p; this.vehicleMsg = ""; showPrompt(p, env); }
    this.t = (this.t || 0) - dt;
    if (this.t <= 0) { this.t = .4; this.info = describe(env); task(); }
  },

  canStand(env, x, z) {
    if (env.zones.has(x, z, "danger") || env.zones.has(x, z, "no_go")) return false;
    if (env.waterDepth(x, z) > .9) return false;
    const e = .6, h = env.height.bind(env);
    return Math.max(Math.abs(h(x + e, z) - h(x - e, z)), Math.abs(h(x, z + e) - h(x, z - e))) / (2 * e) < .9;
  },
  reason(env, x, z) {
    if (env.zones.has(x, z, "danger")) return "Range danger area: no entry.";
    if (env.zones.has(x, z, "no_go")) return "Closed area: no entry.";
    if (env.waterDepth(x, z) > .9) return "Water too deep to walk through.";
    return "Too steep to climb here.";
  },

  use() {
    const env = world.env;
    if (!env) return null;
    // vehicles first (get in or out, load or hand over a casualty, the UAV ground control station)
    if (fleet.player || (!this.near && fleet.usePrompt(rig.position.x, rig.position.z))) {
      const m = fleet.use(rig.position.x, rig.position.z);
      if (m) { this.record("vehicle", m); this.vehicleMsg = null; showPrompt(fleet.player ? { vehicle: fleet.playerUsePrompt() || m } : null, env, fleet.player ? "" : m); }
      return m;
    }
    if (!this.near) return null;
    if (this.near.category) {                                   // a character: talk
      const t = talkTo(this.near, rig.position);
      if (t) { this.record("talk", t.text); showPrompt(this.near, env, t.text); }
      return t;
    }
    const e = env.interact(this.near.id);
    this.record("interaction", e.message + (e.after && e.after !== e.before ? " (" + e.before + " → " + e.after + ")" : ""));
    showPrompt(this.near, env, e.message + (e.after ? ": " + e.after : ""));
    return e;
  },
};

function describe(env) {
  const x = rig.position.x, z = rig.position.z;
  const zones = env.zones.at(x, z).filter(zn => zn.kind !== "area").map(zn => zn.label);
  const pace = conditions.pace(env, x, z);
  return "Surface: " + env.surface(x, z) + ". " + (zones.length ? "Area: " + zones.join(", ") + ". " : "") +
    "Walking pace " + Math.round(pace * 100) + "%. Walked " + Math.round(explore.distance) + " m.";
}

function showPrompt(p, env, done = "") {
  const el = $("usePrompt");
  if (!el) return;
  if (!p) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = "";
  if (p.vehicle) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = "E"; b.onclick = () => explore.use();
    const span = document.createElement("span"); span.textContent = " " + (done || p.vehicle);
    el.append(b, span); return;
  }
  if (p.choices && !done) {   // an operation's choice point: a button per option (or digits 1-9)
    const t = document.createElement("span"); t.textContent = p.label + ": " + p.prompt + " "; el.append(t);
    p.choices.forEach((c, i) => { const b = document.createElement("button"); b.type = "button"; b.textContent = (i + 1) + " " + c; b.onclick = () => { const m = ops.choose(p, i); showPrompt(p, env, typeof m === "string" ? m : ""); explore.record("operation", p.label + ": " + c); }; el.append(b); });
    return;
  }
  const person = !!p.category, state = person ? null : env.state.interactions[p.id];
  const b = document.createElement("button"); b.type = "button"; b.textContent = person ? "Talk (E)" : "Use (E)"; b.onclick = () => explore.use();
  const span = document.createElement("span");
  span.textContent = " " + (person ? done || p.name + " (" + p.label + ")" : p.label + ": " + (done || p.prompt + (state ? " (now " + state + ")" : "")));
  el.append(b, span);
}

function task() {
  const t = $("task");
  if (!t || st.mode !== "explore") return;
  t.style.display = "block";
  t.textContent = "";
  const o = ops.taskLines();
  if (o) {   // an operation is running: its objectives replace the general Explore help
    const add = (text, cls, bold) => { if (!text) return; const d = document.createElement(bold ? "b" : "div"); d.textContent = text; if (cls) d.className = cls; t.append(d); if (bold) t.append(document.createElement("br")); };
    add(o.title, null, true); add(o.codes, "keys");
    for (const l of o.objectives) add(l);
    add(o.hint && "Hint: " + o.hint); add(o.carry);
    add("E uses the marked points (yellow markers in the world and on the map), digits pick a choice, R radio, O operations (end and review). Squad: F, G, B, Y.", "keys");
    for (const l of o.last) add(l, "keys log");
    return;
  }
  const h = document.createElement("b"); h.textContent = "Explore: " + (world.env ? world.env.info.name : "");
  const p = document.createElement("div"); p.textContent = "WASD to walk, Shift to walk faster, mouse or arrow keys to look. Range danger areas, deep water and steep slopes cannot be entered. E uses the point in front of you, talks to the person next to you or gets you into a vehicle. Your squad: F follow or hold, G move to where you look, B take cover, Y regroup. U launches your drone; T changes the view in a vehicle. R opens the radio; O lists the 3D operations (disaster response, humanitarian, engineering, medical, logistics, communications). The map (bottom right) shows vehicles, your squad, the landing zone (H), the aid post (+), the radio station (R) and casualties (orange).";
  const i = document.createElement("div"); i.textContent = explore.info;
  const last = explore.log.slice(-3).map(l => { const d = document.createElement("div"); d.className = "keys log"; d.textContent = l.t + " s: " + l.text; return d; });
  t.append(h, p, i, ...last);
}
export { task as exploreTask };

// The point on the ground the trainee is looking at (up to 300 m), for "move to" orders
const _o = new Vector3(), _d = new Vector3();
export function lookPoint(env = world.env) {
  cam.getWorldPosition(_o); cam.getWorldDirection(_d);
  for (let k = 2; k <= 300; k += 2) {
    const x = _o.x + _d.x * k, y = _o.y + _d.y * k, z = _o.z + _d.z * k;
    if (y <= env.height(x, z)) return { x, z };
  }
  const l = Math.hypot(_d.x, _d.z) || 1;
  return { x: _o.x + _d.x / l * 60, z: _o.z + _d.z / l * 60 };
}

// Squad orders and vehicle keys in Explore (from the keyboard and the order buttons)
export function exploreKey(code) {
  const env = world.env; if (!env || st.mode !== "explore") return false;
  const msg = m => { if (m) { explore.record("order", m); } return true; };
  if (code === "KeyO") { showOperations(); return true; }
  if (comms.key(code)) return true;                         // R radio menu, and its digits while it is open
  if (code.startsWith("Digit")) { const m = ops.key(code); if (m) { if (typeof m === "string") { explore.record("operation", m); showPrompt(explore.near, env, m); } return true; } return false; }
  if (code === "Escape") return false;
  if (code === "KeyT") return msg(fleet.cycleView());
  if (code === "KeyU") return msg(fleet.launchDrone());
  if (fleet.player) return false;
  if (code === "KeyF") return msg(squad.command("toggle", { facing: st.yaw }));
  if (code === "KeyG") { const p = lookPoint(env); return msg(squad.command("move", { where: p, facing: st.yaw })); }
  if (code === "KeyB") return msg(squad.command("cover", { facing: st.yaw }));
  if (code === "KeyY") return msg(squad.command("regroup", { facing: st.yaw }));
  return false;
}

// Radio messages go into the Explore log (the after-action record)
radio.on(m => { if (st.mode === "explore") explore.record("radio", m.from + ": " + m.text); });

// Conditions changes (rain, flooding, nightfall ...) go into the Explore log while exploring
conditions.onEvent(item => { if (st.mode === "explore") explore.record("conditions", item.text); });
