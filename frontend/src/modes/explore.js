// Explore mode (Phase 3): walk the loaded environment on foot without a weapon, using the environment engine:
// ground height, obstacles, zones (danger areas and deep water cannot be entered), surfaces and interaction
// points (E or the Use button). Everything that happens is logged for the after-action record.
import { st, $ } from "../core/state.js";
import { rig } from "../render/scene.js";
import { world } from "../world/environmentManager.js";
import { conditions } from "../world/conditions.js";
import { nearestCharacter, talkTo } from "../characters/population.js";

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
  },
  record(type, text) { this.log.push({ t: +((performance.now() - st.t0) / 1000).toFixed(1), type, text }); if (this.log.length > 200) this.log.shift(); },

  // mx, mz: -1..1 input (strafe, forward is -1); run: faster
  update(dt, mx, mz, run) {
    const env = world.env;
    if (!env) return;
    const len = Math.hypot(mx, mz);
    if (len > .05) {
      // pace: surface, mud, puddles, wading, darkness and visibility from the environmental simulation (Phase 5)
      this.pace = conditions.pace(env, rig.position.x, rig.position.z);
      const k = (run ? 3.2 : 1.5) * this.pace * dt / Math.max(1, len), yw = st.yaw;
      let nx = rig.position.x + (Math.cos(yw) * mx + Math.sin(yw) * mz) * k;
      let nz = rig.position.z + (-Math.sin(yw) * mx + Math.cos(yw) * mz) * k;
      ({ x: nx, z: nz } = env.collide(nx, nz, .35));                // slide along walls, trunks and tanks
      if (this.canStand(env, nx, nz)) {
        this.distance += Math.hypot(nx - rig.position.x, nz - rig.position.z);
        rig.position.x = nx; rig.position.z = nz;
      } else if (!this.warned) { this.warned = true; this.record("blocked", this.reason(env, nx, nz)); }
    } else this.warned = false;
    const gy = env.height(rig.position.x, rig.position.z);
    rig.position.y += (gy - rig.position.y) * Math.min(1, dt * 10);   // follow the ground smoothly
    // the nearest interaction point, or else the nearest character (Phase 7) within reach
    const p = env.nearestInteraction(rig.position.x, rig.position.z, 1.2) || nearestCharacter(rig.position.x, rig.position.z, 2);
    if (p !== this.near) { this.near = p; showPrompt(p, env); }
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
    if (!env || !this.near) return null;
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
  const person = !!p.category, state = person ? null : env.state.interactions[p.id];
  el.hidden = false;
  el.textContent = "";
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
  const h = document.createElement("b"); h.textContent = "Explore: " + (world.env ? world.env.info.name : "");
  const p = document.createElement("div"); p.textContent = "WASD to walk, Shift to walk faster, mouse or arrow keys to look. Range danger areas, deep water and steep slopes cannot be entered. E uses the point in front of you or talks to the person next to you.";
  const i = document.createElement("div"); i.textContent = explore.info;
  const last = explore.log.slice(-3).map(l => { const d = document.createElement("div"); d.className = "keys"; d.textContent = l.t + " s: " + l.text; return d; });
  t.append(h, p, i, ...last);
}
export { task as exploreTask };

// Conditions changes (rain, flooding, nightfall ...) go into the Explore log while exploring
conditions.onEvent(item => { if (st.mode === "explore") explore.record("conditions", item.text); });
