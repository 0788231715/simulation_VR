// Communications in the 3D world (integration gap 3): a simple, explainable radio model for Explore and the 3D
// operations. Nothing here is a real radio procedure or frequency plan: it teaches the general ideas soldiers and
// emergency teams learn — radios need a line of sight or a relay, hills and valleys block them, distance and heavy
// rain weaken them, equipment fails — and what to do when communications are lost.
//
//   stations   the base radio mast (the trainee's start / the fleet's base, 12 m mast) and any relay the trainee
//              sets up (4 m mast); a station reaches RANGE metres in the open
//   signal     0..1 at a point: the best station, after distance, terrain between (sampled along the line: each
//              sample where the ground rises above the radio path costs strength), weather and any outage
//   outages    "jamming" (simulated interference over an area), "failure" (the trainee's set is faulty until
//              repaired), "base" (the base station is off the air until restored): set by the operations
//   messages   the radio menu (R) sends a radio check, location report, situation report, casualty evacuation
//              request or resupply request. Good signal: delivered and answered. Weak: delivered late and broken.
//              None: not delivered; it waits in the queue (sent again automatically when the signal returns) or
//              a runner (the squad signaller) carries it to the base on foot.
//   incoming   messages from distant stations (vehicles, control, the aid post) arrive broken or not at all when the
//              trainee's signal is weak; the squad is on a short-range net and is always heard nearby.
// Everything is logged for the after-action review.
import * as THREE from "three";
import { radio } from "../vehicles/radio.js";
import { squad } from "../vehicles/squad.js";
import { fleet } from "../vehicles/fleet.js";
import { weather } from "../render/environment.js";
import { rig } from "../render/scene.js";
import { st, $ } from "../core/state.js";
import { disposeTree, keep } from "../render/dispose.js";
import { onEnvironment } from "../world/engine/engine.js";

export const RANGE = 900;                  // metres in the open, handheld to a station
const SQUAD_NET = ["2IC", "Medic", "Signaller", "Rifleman", "You"];
export const MESSAGES = [
  { key: "check", label: "Radio check", text: "Radio check, over.", reply: "Reading you loud and clear, out." },
  { key: "locstat", label: "Location report", text: "Location report follows.", reply: "Location received, out." },
  { key: "sitrep", label: "Situation report", text: "Situation report follows.", reply: "Situation report received. Continue, out." },
  { key: "casevac", label: "Casualty evacuation request", text: "Request casualty evacuation.", reply: "Casualty evacuation tasked. Mark the landing zone, out." },
  { key: "resupply", label: "Resupply request", text: "Request resupply.", reply: "Resupply noted. Convoy will be tasked, out." },
];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let relayMats = null;
function relayModel() {
  relayMats ||= { metal: keep(new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: .5, metalness: .5 })), box: keep(new THREE.MeshStandardMaterial({ color: 0x4b5a32, roughness: .8 })) };
  const g = new THREE.Group(); g.name = "radio-relay";
  for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1.6, 4), relayMats.metal); const a = i / 3 * Math.PI * 2; l.position.set(Math.cos(a) * .35, .75, Math.sin(a) * .35); l.rotation.set(Math.sin(a) * .25, 0, -Math.cos(a) * .25); g.add(l); }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(.025, .04, 4, 5), relayMats.metal); mast.position.y = 2.2; g.add(mast);
  const box = new THREE.Mesh(new THREE.BoxGeometry(.45, .3, .3), relayMats.box); box.position.y = .2; box.castShadow = true; g.add(box);
  return g;
}

const listeners = new Set();
export const comms = {
  env: null, group: null,
  relays: [],          // { x, z, y, obj }
  outages: [],         // { kind: "jamming" | "failure" | "base", x, z, r, label }
  queue: [],           // messages waiting for a signal: { key, text, tries }
  log: [],             // { t, kind, text, signal }
  runner: null,        // { member, msg, back }
  panel: false,        // radio menu open
  relayKits: 1,        // relays the trainee can set up
  lastSignal: 1,
  _t: 0,

  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(type, data) { for (const f of listeners) try { f(type, data); } catch (e) { console.warn("TacSim comms listener:", e); } },
  record(kind, text) { const e = { t: +((performance.now() - radio.t0) / 1000).toFixed(1), kind, text, signal: +this.lastSignal.toFixed(2) }; this.log.push(e); if (this.log.length > 150) this.log.shift(); return e; },

  attach(env) {
    if (this.env === env && this.group) return;
    this.detach();
    this.env = env; this.group = new THREE.Group(); this.group.name = "comms"; env.group.add(this.group);
    this.relays = []; this.outages = []; this.queue = []; this.log = []; this.runner = null; this.relayKits = 1;
    radio.filter = (from, text) => this.filterIncoming(from, text);
  },
  detach() {
    if (this.group) { this.group.parent?.remove(this.group); disposeTree(this.group); }
    this.group = null; this.env = null; this.relays = []; this.outages = []; this.queue = []; this.runner = null; this.panel = false;
    radio.filter = null; this.showPanel(false);
  },

  // ---- the model ----------------------------------------------------------------------------------------------------
  base() {
    const L = fleet.layout, env = this.env;
    const [x, z] = L ? L.base : (env?.def.spawn || [0, 0]);
    return { x, z, y: (env ? env.height(x, z) : 0) + 12, base: true };
  },
  stations() {
    const s = this.outages.some(o => o.kind === "base") ? [] : [this.base()];
    return s.concat(this.relays.map(r => ({ x: r.x, z: r.z, y: r.y + 4, relay: true })));
  },
  // Strength of the path from a radio at (x, y, z) to a station: 1 near, falling with distance; each terrain sample
  // above the straight radio path costs 0.14 (hills and ravines block VHF-like radios)
  pathStrength(x, y, z, s) {
    const env = this.env, d = Math.hypot(s.x - x, s.z - z);
    let k = clamp(1.15 - (d / RANGE) ** 2, 0, 1);
    if (k <= 0) return 0;
    const n = Math.max(4, Math.min(28, Math.ceil(d / 25)));
    let blocked = 0;
    for (let i = 1; i < n; i++) {
      const t = i / n, px = x + (s.x - x) * t, pz = z + (s.z - z) * t, line = y + (s.y - y) * t;
      if (env.height(px, pz) > line - .5) blocked++;
    }
    return clamp(k - blocked * .14, 0, 1);
  },
  // 0..1 at (x, z) for a person standing there (radio at 1.5 m), or (x, y, z) for an aircraft
  signal(x, z, y = null) {
    if (!this.env) return 1;
    if (this.outages.some(o => o.kind === "failure")) return 0;
    const h = y ?? this.env.height(x, z) + 1.5;
    let best = 0;
    for (const s of this.stations()) best = Math.max(best, this.pathStrength(x, h, z, s));
    best *= 1 - clamp((weather.rain || 0) / 60, 0, .25);               // heavy rain weakens the signal a little
    for (const o of this.outages) if (o.kind === "jamming" && Math.hypot(x - o.x, z - o.z) < o.r) best *= .15;
    return clamp(best, 0, 1);
  },
  bars(s = this.lastSignal) { return s > .75 ? 4 : s > .5 ? 3 : s > .25 ? 2 : s > .08 ? 1 : 0; },
  where() { const v = fleet.player; if (v && v.type !== "quad" && v.type !== "uav") return { x: v.s.x, z: v.s.z, y: v.s.y + 2 }; const f = fleet.onFoot || rig.position; return { x: f.x, z: f.z, y: null }; },

  // ---- incoming messages: distant stations break up when the signal is weak ------------------------------------------
  filterIncoming(from, text) {
    if (!this.env || SQUAD_NET.includes(from)) return text;
    const s = this.lastSignal;
    if (s > .5) return text;
    if (s < .08) { this.record("missed", from + ": (not heard: no signal)"); return ""; }
    const words = text.split(" ");
    return words.map((w, i) => (i * 7 + words.length) % 3 === 0 ? "…" : w).join(" ") + " [broken]";
  },

  // ---- sending -------------------------------------------------------------------------------------------------
  send(key, extra = "") {
    const m = MESSAGES.find(x => x.key === key);
    if (!m || !this.env) return null;
    const text = m.text + (extra ? " " + extra : "");
    const s = this.lastSignal = this.signal(...Object.values(this.whereArgs()));
    radio.say("You", text);
    if (s > .5) return this.delivered(m, text, false);
    if (s > .08) { setTimeout(() => this.delivered(m, text, true), 2500); this.record("weak", m.label + " sent on a weak signal: delayed"); return "Sent on a weak signal: the answer may be broken."; }
    this.queue.push({ key, text, tries: 0, label: m.label });
    this.record("failed", m.label + ": no answer (no signal). Queued.");
    this.emit("failed", { key });
    return "No answer: no signal here. The message is queued. Move to higher ground, set up a relay (R, 6) or send a runner (R, 7).";
  },
  whereArgs() { const w = this.where(); return w.y == null ? { x: w.x, z: w.z } : { x: w.x, z: w.z, y: w.y }; },
  delivered(m, text, broken) {
    const reply = m.reply;
    setTimeout(() => radio.say("Control", reply), broken ? 1500 : 900);
    this.record("delivered", m.label + (broken ? " (broken, delayed)" : ""));
    this.emit("delivered", { key: m.key, text, broken });
    return "Delivered: " + m.label + ".";
  },

  // A relay on the spot (best on high ground): extends the net from there
  setRelay() {
    if (!this.env) return "";
    if (fleet.player) return "Get out of the vehicle to set up the relay.";
    if (this.relayKits <= 0) return "No relay kit left. Collect one from the base (radio store).";
    const p = rig.position, env = this.env, y = env.height(p.x, p.z);
    const toBase = this.pathStrength(p.x, y + 4, p.z, this.base());
    const r = { x: p.x + .8, z: p.z, y, obj: relayModel() };
    r.obj.position.set(r.x, y, r.z); this.group.add(r.obj); this.relays.push(r); this.relayKits--;
    env.colliders.circle(r.x, r.z, .45, "post");
    const msg = toBase > .3 ? "Relay set up and linked to the base (" + Math.round(toBase * 100) + "%)." : "Relay set up, but it has no link to the base from here (" + Math.round(toBase * 100) + "%): higher ground works better.";
    radio.say("You", "Relay station set up."); this.record("relay", msg); this.emit("relay", { x: r.x, z: r.z, link: toBase });
    return msg;
  },

  // The squad signaller carries the queued messages (or a written report) to the base on foot
  sendRunner() {
    if (!this.env || !squad.active) return "No squad to send a runner.";
    if (this.runner) return "The runner is already on the way.";
    const m = squad.members.find(x => x.short === "Signaller" && !x.mounted) || squad.members.find(x => !x.mounted && !x.medic);
    if (!m) return "Nobody free to run.";
    const b = this.base();
    const msgs = this.queue.length ? this.queue.splice(0) : [{ key: "sitrep", text: "Written situation report", label: "Situation report" }];
    this.runner = { member: m, msgs, back: false, t: 0 };
    m.busy = { goal: { x: b.x + 3, z: b.z + 3, run: true }, runner: true };
    radio.say(m.short, "Running the message to the base: " + Math.round(Math.hypot(b.x - m.x, b.z - m.z)) + " m.");
    this.record("runner", m.name + " sent as a runner with " + msgs.length + " message(s)");
    return "Runner on the way: " + m.name + ".";
  },

  // ---- every frame ------------------------------------------------------------------------------------------------
  update(dt) {
    if (!this.env || st.mode !== "explore") return;
    if ((this._t -= dt) > 0) return;
    this._t = .5;
    const before = this.lastSignal;
    this.lastSignal = this.signal(...Object.values(this.whereArgs()));
    if (before > .08 && this.lastSignal <= .08) { this.record("lost", "Signal lost"); this.emit("lost", {}); }
    if (before <= .08 && this.lastSignal > .08) { this.record("restored", "Signal back (" + this.bars() + " bars)"); this.emit("restored", {}); }
    // queued messages go out by themselves once the signal is good
    if (this.queue.length && this.lastSignal > .5) { const q = this.queue.shift(); const m = MESSAGES.find(x => x.key === q.key); radio.say("You", "(queued) " + q.text); this.delivered(m, q.text, false); }
    // the runner: at the base, the messages are delivered; then they come back to the squad
    const r = this.runner;
    if (r) {
      const m = r.member, b = this.base(); r.t += .5;
      if (!squad.members.includes(m)) { this.runner = null; return; }
      if (!r.back && Math.hypot(m.x - b.x, m.z - b.z) < 6) {
        r.back = true; m.busy = null;
        for (const q of r.msgs) { const def = MESSAGES.find(x => x.key === q.key) || MESSAGES[2]; this.record("delivered", q.label + " (by runner, " + Math.round(r.t) + " s)"); this.emit("delivered", { key: def.key, text: q.text, runner: true }); }
        radio.say(m.short, "Message delivered at the base. Coming back."); this.runner = null;
      } else if (r.t > 400) { m.busy = null; this.runner = null; this.record("runner", "The runner could not get through"); }
    }
    if (this.panel) this.drawPanel();
  },

  // ---- radio menu (R): keys 1-7, Esc/R closes ------------------------------------------------------------------------------
  key(code) {
    if (code === "KeyR") { this.showPanel(!this.panel); return true; }
    if (!this.panel) return false;
    if (code === "Escape") { this.showPanel(false); return true; }
    const i = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7"].indexOf(code);
    if (i < 0) return false;
    const out = i < 5 ? this.send(MESSAGES[i].key) : i === 5 ? this.setRelay() : this.sendRunner();
    this.panelMsg = out; this.drawPanel();
    return true;
  },
  showPanel(open) {
    this.panel = open;
    let el = $("radioPanel");
    if (!el && open) {
      el = document.createElement("div"); el.id = "radioPanel"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Radio");
      el.style.cssText = "position:fixed;z-index:3;right:170px;bottom:calc(10px + env(safe-area-inset-bottom,0px));width:min(320px,60vw);font:13px/1.4 system-ui,sans-serif;color:#fff;background:rgba(10,20,10,.88);border:1px solid #6f9b4f;border-radius:6px;padding:8px";
      document.body.appendChild(el);
    }
    if (el) el.hidden = !open;
    if (open) { this.panelMsg = ""; this.drawPanel(); }
  },
  drawPanel() {
    const el = $("radioPanel"); if (!el || el.hidden) return;
    el.textContent = "";
    const s = this.lastSignal, h = document.createElement("b");
    h.textContent = "Radio · signal " + "▮".repeat(this.bars()) + "▯".repeat(4 - this.bars()) + " (" + Math.round(s * 100) + "%)";
    el.appendChild(h);
    const why = document.createElement("div"); why.style.opacity = ".85"; why.textContent = this.explain(); el.appendChild(why);
    const opts = [...MESSAGES.map(m => m.label), "Set up a relay here (" + this.relayKits + " kit" + (this.relayKits === 1 ? "" : "s") + ")", "Send a runner to the base"];
    opts.forEach((label, i) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = (i + 1) + " " + label; b.style.cssText = "display:block;width:100%;text-align:left;margin-top:3px";
      b.onclick = () => this.key("Digit" + (i + 1)); el.appendChild(b);
    });
    if (this.queue.length) { const q = document.createElement("div"); q.style.color = "#ffb74d"; q.textContent = "Waiting to send: " + this.queue.map(x => x.label).join(", "); el.appendChild(q); }
    if (this.panelMsg) { const m = document.createElement("div"); m.style.color = "#cfe8b0"; m.textContent = this.panelMsg; el.appendChild(m); }
    const k = document.createElement("div"); k.style.opacity = ".7"; k.textContent = "Keys 1-7 · R or Esc closes"; el.appendChild(k);
  },
  // Why the signal is what it is (shown to the trainee: the lesson)
  explain() {
    if (this.outages.some(o => o.kind === "failure")) return "Your radio has a fault: no transmission until it is repaired.";
    const w = this.where(), jam = this.outages.find(o => o.kind === "jamming" && Math.hypot(w.x - o.x, w.z - o.z) < o.r);
    if (jam) return "Interference in this area (" + jam.label + "). Move out of it or use a runner.";
    if (this.outages.some(o => o.kind === "base") && !this.relays.length) return "The base station is off the air. Messages wait in the queue or go by runner.";
    const b = this.base(), d = Math.round(Math.hypot(b.x - w.x, b.z - w.z));
    if (this.lastSignal > .5) return "Good path to " + (this.relays.length ? "a station" : "the base") + " (" + d + " m).";
    if (d > RANGE) return "Too far from the base (" + d + " m). Set up a relay half way, on high ground.";
    return "Ground between you and the base blocks the signal (" + d + " m). Climb to higher ground or set up a relay.";
  },
  hudLine() {
    if (!this.env) return null;
    return "Radio " + "▮".repeat(this.bars()) + "▯".repeat(4 - this.bars()) + (this.queue.length ? " · " + this.queue.length + " waiting" : "") + (this.runner ? " · runner out" : "") + " · R radio";
  },
  drawMap(c, X, Z) {
    if (!this.env) return;
    const b = this.base();
    c.fillStyle = this.outages.some(o => o.kind === "base") ? "#ff5a5a" : "#ffd54f"; c.font = "bold 9px sans-serif"; c.fillText("R", X(b.x) - 3, Z(b.z) - 6);
    for (const r of this.relays) { c.fillStyle = "#ffd54f"; c.beginPath(); c.arc(X(r.x), Z(r.z), 2.5, 0, Math.PI * 2); c.fill(); }
    for (const o of this.outages) if (o.kind === "jamming") { c.strokeStyle = "#ff5a5a88"; c.beginPath(); c.arc(X(o.x), Z(o.z), o.r * (X(1) - X(0)), 0, Math.PI * 2); c.stroke(); }
  },
  describe() { return { signal: +this.lastSignal.toFixed(2), bars: this.bars(), relays: this.relays.length, outages: this.outages.map(o => o.kind), queue: this.queue.length, runner: !!this.runner, log: this.log.slice(-10) }; },
};

onEnvironment(type => { if (type === "unloaded") comms.detach(); });
