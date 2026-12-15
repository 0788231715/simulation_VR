// Environmental conditions in the trainer (Phase 5): connects the deterministic environmental simulation
// (sim/environmentSim.js) to the loaded environment and to what the trainee sees, hears and can do.
//   time        the simulation runs the clock in Live mode (speed set by the Speed list); fixed times set it
//   weather     the Weather list sets conditions at once (as before); "Variable" lets them change by themselves;
//               change(id, minutes) makes a gradual change (scenario events)
//   ground      wetness darkens and glosses the terrain; mud and puddles slow walking (pace)
//   water       rivers, streams and wadis rise with stored rain and fall again; the engine moves the water
//               surfaces, and deep water stops people and paths
//   lights      street, building and camp lamps light up at night (render/nightLights.js)
//   history     every change is an event (rain started, flooding, night fell ...) shown in the Conditions panel
//               and in the Explore log; Save/Restore keep the conditions per environment in this browser
import { createEnvironmentSim, changeWeather, setVariable, setClock, movementFactor, describeConditions, saveEnvironmentSim, loadEnvironmentSim, daylightAt } from "../sim/environmentSim.js";
import { onEnvironment, current } from "./engine/engine.js";
import { setWeather, setWeatherMix, setTimeOfDay, clockState, weather as visual, daylight, WEATHER } from "../render/environment.js";
import { terrainWet } from "./terrain.js";
import { setLamps, updateNightLights } from "../render/nightLights.js";

const KEY = id => "tacsim_conditions_" + id;
const LABEL = { new_day: "A new day began", weather_changed: "Weather changing to", weather_settled: "Weather now", rain_started: "Rain started", rain_stopped: "Rain stopped",
  ground_wet: "The ground is wet", ground_dry: "The ground has dried", night_fell: "Night fell", day_broke: "Day broke", visibility_low: "Visibility below 1 km",
  visibility_restored: "Visibility restored", flooding: "Flooding:", flood_receded: "Flood receded:", weather_mode: "Weather mode" };
const startDoy = (() => { const n = new Date(); return Math.floor((n - new Date(n.getFullYear(), 0, 0)) / 864e5); })();

export const conditions = {
  sim: null, env: null, history: [], listeners: new Set(), applied: "", t: 0, saveT: 20,

  // A fresh simulation for a newly loaded environment, starting from the current time and weather
  attach(env) {
    this.env = env;
    const waters = [...env.waters.values()].map(w => ({ id: w.id, level: w.level, min: w.min, max: w.max, runoff: w.runoff }));
    const allowed = env.profile.weather || Object.keys(WEATHER);
    const start = WEATHER[visual.id] && allowed.includes(visual.id) ? visual.id : "clear";
    this.sim = createEnvironmentSim({ seed: env.seed * 7919 + env.id.length, climate: env.profile.climate, waters, allowed, hours: clockState.hours, weather: start });
    this.history = [];
    this.sim.on("*", e => this.record(e));
    setLamps(env.lamps);
    terrainWet.value = 0;
    if (start !== visual.id && !String(visual.id).includes(">")) setWeather(start);
    const sel = document.getElementById("wx");
    if (sel && sel.value !== start && sel.value !== "variable") sel.value = start;
    this.applied = "";
  },
  detach(id) {
    if (this.sim && this.env && this.env.id === id) this.autosave();
    this.sim = null; this.env = null; setLamps([]);
  },

  record(e) {
    const st = this.sim.state, d = e.data || {};
    const what = (LABEL[e.type] || e.type) + (d.weather ? " " + (WEATHER[d.weather]?.label || d.weather).toLowerCase() : "") + (d.water ? " " + (this.env?.waters.get(d.water)?.label || d.water) + " at " + d.level + " m" : "") + (d.mode ? " " + d.mode : "");
    const item = { day: st.clock.day, hours: +st.clock.hours.toFixed(2), type: e.type, text: what };
    this.history.push(item); if (this.history.length > 200) this.history.shift();
    for (const fn of this.listeners) try { fn(item); } catch (err) { console.warn(err); }
    const log = document.getElementById("condLog");
    if (log) { const li = document.createElement("li"); li.textContent = "Day " + item.day + " " + hhmm(item.hours) + ": " + item.text; log.prepend(li); while (log.children.length > 8) log.lastChild.remove(); }
  },
  onEvent(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },

  // The Weather list: set at once (as before), or let it vary
  select(id) {
    if (!this.sim) { if (WEATHER[id]) setWeather(id); return; }
    if (id === "variable") { setVariable(this.sim, true); return; }
    setVariable(this.sim, false);
    if (WEATHER[id]) setWeather(id);
    changeWeather(this.sim, id, 0);
    this.applied = id + ">" + id + ":1";
  },
  // A gradual change over `minutes` of simulated time (used by scenario events and tests)
  change(id, minutes = 10) { if (this.sim) { setVariable(this.sim, false); changeWeather(this.sim, id, minutes * 60); } },

  // Every frame
  update(dt) {
    const sim = this.sim, env = current.env;
    if (!sim || !env) return;
    const live = clockState.live;
    setClock(sim, { running: live });
    if (!live) sim.state.clock.hours = clockState.hours;          // a fixed time from the Time list
    sim.update(dt * (live ? clockState.speed * 3600 : 1));
    const st = sim.state;
    if (live) setTimeOfDay(st.clock.hours);
    clockState.dayOfYear = (startDoy + st.clock.day - 1) % 365;
    const w = st.weather, key = w.from + ">" + w.to + ":" + w.t.toFixed(2);
    if (key !== this.applied && (w.t < 1 || this.applied.split(":")[0] !== w.from + ">" + w.to)) { setWeatherMix(w.from, w.to, w.t); this.applied = key; }
    terrainWet.value = Math.min(.9, st.ground.wetness * .9);
    for (const [id, b] of Object.entries(st.water)) {
      const body = env.waters.get(id);
      if (b.k && body && Math.abs(body.level - b.level) > .01) env.setWaterLevel(id, b.level);
    }
    updateNightLights(dt, Math.min(1, (1 - daylight()) + (w.cloud > .9 ? .15 : 0) * (1 - daylight() * .7)));
    this.t -= dt; this.saveT -= dt;
    if (this.t <= 0) { this.t = .5; const el = document.getElementById("cond"); if (el) el.textContent = this.describe(); }
    if (this.saveT <= 0) { this.saveT = 20; this.autosave(); }
  },

  // Run `seconds` of simulated time at once and apply the result (instructor fast-forward, tests)
  fastForward(seconds) {
    if (!this.sim) return;
    const live = clockState.live;
    setClock(this.sim, { running: true }); this.sim.advance(Math.round(seconds)); setClock(this.sim, { running: live });
    clockState.hours = this.sim.state.clock.hours; setTimeOfDay(clockState.hours); this.applied = ""; this.update(0);
  },
  // How fast someone can walk at (x, z) now (1 = normal): surface, mud, puddles, water depth, darkness, visibility
  pace(env, x, z) {
    if (!this.sim) return 1;
    const lit = env.lamps.some(l => (l.x - x) ** 2 + (l.z - z) ** 2 < l.range * l.range);
    return movementFactor(this.sim.state, env.surface(x, z), env.waterDepth(x, z), lit);
  },
  describe() {
    if (!this.sim || !this.env) return "";
    const names = Object.fromEntries([...this.env.waters.values()].map(w => [w.id, w.label]));
    return "Day " + this.sim.state.clock.day + ", " + hhmm(this.sim.state.clock.hours) + " · " + describeConditions(this.sim.state, names);
  },
  state() { return this.sim ? structuredClone(this.sim.state) : null; },

  save() { if (!this.sim) return null; return saveEnvironmentSim(this.sim, this.env.id); },
  autosave() { try { if (this.sim) localStorage.setItem(KEY(this.env.id), JSON.stringify(this.save())); } catch (e) { /* storage full or blocked */ } },
  // Restore the conditions saved for this environment (time, weather, ground, water, history)
  restore(data = null) {
    if (!this.sim) return false;
    if (!data) { try { data = JSON.parse(localStorage.getItem(KEY(this.env.id)) || "null"); } catch (e) { data = null; } }
    if (!data) return false;
    loadEnvironmentSim(this.sim, data, this.env.id);
    const st = this.sim.state;
    clockState.hours = st.clock.hours; setTimeOfDay(st.clock.hours);
    setWeatherMix(st.weather.from, st.weather.to, st.weather.t); this.applied = "";
    for (const [id, b] of Object.entries(st.water)) if (b.k && this.env.waters.has(id)) this.env.setWaterLevel(id, b.level);
    this.history = this.sim.events.slice(-200).map(e => ({ day: "?", hours: 0, type: e.type, text: LABEL[e.type] || e.type }));
    return true;
  },
};

const hhmm = h => String(Math.floor(h)).padStart(2, "0") + ":" + String(Math.floor(h % 1 * 60)).padStart(2, "0");

onEnvironment((type, d) => {
  if (type === "loaded" && current.env) conditions.attach(current.env);
  if (type === "unloaded") conditions.detach(d.env);
});
addEventListener("pagehide", () => conditions.autosave());
export { daylightAt };
