// Radio net (Part D): short text messages from the squad, the vehicles and the aircraft, so the trainee knows what
// every unit is doing. Messages are kept for the after-action record; listeners (the Explore log) receive each one.
import { snd } from "../core/audio.js";

const listeners = new Set();
export const radio = {
  log: [],          // { t (s since start), from, text }
  t0: performance.now(),
  quiet: false,     // tests can silence the beep
  filter: null,     // (from, text) -> text, "" to drop: the communications model (ops/comms.js) degrades distant stations
  say(from, text) {
    if (this.filter) { text = this.filter(from, text); if (!text) return null; }
    const m = { t: +((performance.now() - this.t0) / 1000).toFixed(1), from, text };
    this.log.push(m); if (this.log.length > 120) this.log.shift();
    if (!this.quiet) snd(1250, .05, "sine", .04);   // a short squelch beep, quieter than the range sounds
    for (const fn of listeners) { try { fn(m); } catch (e) { console.warn("TacSim radio listener:", e); } }
    return m;
  },
  recent(n = 4) { return this.log.slice(-n); },
  clear() { this.log.length = 0; this.t0 = performance.now(); },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
