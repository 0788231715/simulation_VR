// Simulation-state foundation (expansion Phase 1).
//
// A Simulation advances in fixed steps (default 10 per second of simulated time), whatever the frame rate, so the
// same seed and the same inputs always give the same state: on a 30 fps laptop and a 144 fps desktop alike.
// Systems are plain functions run in a fixed order on every step. State is plain JSON so it can be saved,
// restored, sent to the server and compared. Everything that happens is appended to an event log that the
// assessment and after-action review can read later.
//
// Nothing in the 3D trainer uses this yet; later phases (weather, environment state, scenarios) build on it.
import { Random } from "./random.js";

export class Simulation {
  constructor({ seed = 1, step = 0.1, maxStepsPerUpdate = 20, state = {} } = {}) {
    this.step = step;                      // seconds of simulated time per step
    this.maxStepsPerUpdate = maxStepsPerUpdate;   // stops a long pause (tab hidden) from freezing the page
    this.random = new Random(seed);
    this.state = structuredClone(state);
    this.tick = 0;                         // completed steps
    this.events = [];                      // { tick, time, type, data }
    this.carry = 0;                        // real time not yet simulated
    this.systems = [];                     // [{ name, fn }]
    this.listeners = new Map();            // event type (or "*") -> Set of functions
  }

  get time() { return this.tick * this.step; }

  // fn(sim, step) changes sim.state; add systems in the order they must run
  addSystem(name, fn) {
    if (this.systems.some(s => s.name === name)) throw new Error(`system ${name} already added`);
    this.systems.push({ name, fn });
    return this;
  }

  emit(type, data = {}) {
    const e = { tick: this.tick, time: +this.time.toFixed(6), type, data: structuredClone(data) };
    this.events.push(e);
    for (const key of [type, "*"]) for (const fn of this.listeners.get(key) || []) fn(e, this);
    return e;
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type).delete(fn);
  }

  stepOnce() {
    for (const s of this.systems) s.fn(this, this.step);
    this.tick++;
  }

  // Call once per rendered frame with the real seconds since the last frame. Returns the steps run.
  update(realDt) {
    if (!(realDt > 0)) return 0;
    this.carry += realDt;
    let n = 0;
    while (this.carry >= this.step - 1e-9 && n < this.maxStepsPerUpdate) { this.carry -= this.step; this.stepOnce(); n++; }
    if (n === this.maxStepsPerUpdate) this.carry = 0;   // dropped time is not caught up later
    return n;
  }

  // Run exactly `ticks` steps (tests, fast-forward, server-side replays)
  advance(ticks) { for (let i = 0; i < ticks; i++) this.stepOnce(); return this; }

  // How far between two steps the current frame is (0..1), for smooth drawing of stepped values
  get alpha() { return Math.min(1, this.carry / this.step); }

  save() {
    return structuredClone({ version: 1, step: this.step, tick: this.tick, state: this.state, random: this.random.save(), events: this.events });
  }

  // Restores state, time, random streams and the event log. Systems and listeners stay as they are.
  load(data) {
    if (data.version !== 1) throw new Error(`unknown save version ${data.version}`);
    if (data.step !== this.step) throw new Error("the save was made with a different step length");
    this.tick = data.tick;
    this.state = structuredClone(data.state);
    this.random = Random.load(data.random);
    this.events = structuredClone(data.events);
    this.carry = 0;
    return this;
  }
}
