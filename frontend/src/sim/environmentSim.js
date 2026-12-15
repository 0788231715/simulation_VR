// Environmental simulation (expansion Phase 5): time, weather, temperature, ground and water as simulation state.
//
// Runs on the deterministic Simulation core (fixed 1 s steps of simulated time, seeded random streams), so the
// same seed, start state and commands always give the same conditions. Plain JavaScript (no three.js): the trainer
// reads the state to draw sky, rain, fog, wet ground and water levels, and to change how fast people can walk and
// where they can go; tests run it in Node.
//
// State (sim.state):
//   clock    { day, hours, running }                      day counter and time of day (hours 0..24)
//   weather  { from, to, t, rate, mode, cloud, rain, fog, wind, windDir, dust }
//            from/to: preset ids, t: 0..1 progress of the change; rain in mm/h, wind in m/s, others 0..1
//   temp     air temperature in °C;  humidity 0..1
//   ground   { wetness, puddles, mud }  0..1
//   water    { id: { base, level, min, max, runoff, k, tau, bank } }   runoff: rain stored in the catchment (mm)
//   visibility  metres (meteorological);  flood: ids of water bodies above their bank
import { Simulation } from "./simulation.js";

export const SAVE_VERSION = 1;

// Physical description of each weather preset (the render side has a visual preset with the same id)
export const PHYS = {
  clear: { cloud: .3, rain: 0, fog: 0, wind: 3, dust: 0 },
  overcast: { cloud: .9, rain: 0, fog: .1, wind: 5, dust: 0 },
  mist: { cloud: .55, rain: 0, fog: .85, wind: 1, dust: 0 },
  rain: { cloud: 1, rain: 6, fog: .3, wind: 6, dust: 0 },
  storm: { cloud: 1, rain: 28, fog: .45, wind: 13, dust: 0 },
  dust: { cloud: .4, rain: 0, fog: 0, wind: 12, dust: .85 },
};
// How weather tends to follow weather in "variable" mode (weights; filtered by what the environment allows)
const NEXT = {
  clear: { clear: 5, overcast: 3, mist: 1, dust: 1 },
  overcast: { clear: 3, overcast: 3, rain: 3, mist: 1, dust: 1 },
  mist: { clear: 3, overcast: 2, mist: 1 },
  rain: { overcast: 3, rain: 2, storm: 1, clear: 1 },
  storm: { rain: 3, overcast: 2 },
  dust: { clear: 3, dust: 2, overcast: 1 },
};
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Daylight factor from the hour (equatorial: sunrise about 06:00, sunset about 18:00), 0 at night, 1 by day
export const daylightAt = h => smooth(5.7, 7, h) * (1 - smooth(17.6, 18.6, h));

// climate: { tempDay, tempNight, humidity }; waters: [{ id, level, min, max, runoff: { k, tau, bank } }]
// allowed: weather presets the environment offers
export function createEnvironmentSim({ seed = 1, climate = {}, waters = [], allowed = Object.keys(PHYS), hours = 9, day = 1, weather = "clear" } = {}) {
  const sim = new Simulation({ seed, step: 1, maxStepsPerUpdate: 1200 });
  const w0 = PHYS[weather] || PHYS.clear;
  sim.state = {
    clock: { day, hours, running: false },
    weather: { from: weather, to: weather, t: 1, rate: 0, mode: "fixed", ...w0, windDir: 90, next: 0 },
    climate: { tempDay: climate.tempDay ?? 24, tempNight: climate.tempNight ?? 15, humidity: climate.humidity ?? .6 },
    temp: 0, humidity: 0,
    ground: { wetness: 0, puddles: 0, mud: 0 },
    water: Object.fromEntries(waters.map(w => [w.id, { base: w.level, level: w.level, min: w.min, max: w.max, runoff: 0, k: w.runoff?.k ?? 0, tau: w.runoff?.tau ?? 7200, bank: w.runoff?.bank ?? null }])),
    visibility: 20000, flood: [], allowed: allowed.filter(a => PHYS[a]),
    flags: { raining: false, wet: false, night: daylightAt(hours) < .5, lowVis: false },
  };
  sim.state.temp = temperature(sim.state);
  sim.state.humidity = sim.state.climate.humidity;

  // 1. clock
  sim.addSystem("clock", (s, dt) => {
    const c = s.state.clock;
    if (!c.running) return;
    c.hours += dt / 3600;
    if (c.hours >= 24) { c.hours -= 24; c.day++; s.emit("new_day", { day: c.day }); }
  });
  // 2. weather: progress of a change, variable weather, gusts
  sim.addSystem("weather", (s, dt) => {
    const w = s.state.weather, r = s.random.stream("weather");
    if (w.t < 1) {
      w.t = Math.min(1, w.t + dt * w.rate);
      if (w.t > 1 - 1e-9) w.t = 1;                // no rounding residue at the end of a change
      if (w.t >= 1) { w.from = w.to; s.emit("weather_settled", { weather: w.to }); }
    }
    if (w.mode === "variable") {
      w.next -= dt;
      if (w.next <= 0 && w.t >= 1) {
        const opts = Object.entries(NEXT[w.to] || NEXT.clear).filter(([k]) => s.state.allowed.includes(k));
        const total = opts.reduce((a, [, v]) => a + v, 0);
        let x = r.next() * total, pick = w.to;
        for (const [k, v] of opts) { x -= v; if (x <= 0) { pick = k; break; } }
        if (pick !== w.to) changeWeather(s, pick, 600 + r.next() * 1200);
        w.next = 1800 + r.next() * 3600;      // next possible change in 30-90 simulated minutes
      }
    }
    const a = PHYS[w.from] || PHYS.clear, b = PHYS[w.to] || PHYS.clear, t = w.t;
    const gust = .85 + .3 * Math.sin(s.time * .013) * Math.sin(s.time * .0071 + 1.3);
    w.cloud = lerp(a.cloud, b.cloud, t); w.rain = lerp(a.rain, b.rain, t); w.fog = lerp(a.fog, b.fog, t);
    w.dust = lerp(a.dust, b.dust, t); w.wind = lerp(a.wind, b.wind, t) * gust;
    w.windDir = (w.windDir + (r.next() - .5) * .02 * dt + 360) % 360;
  });
  // 3. temperature and humidity
  sim.addSystem("air", s => {
    s.state.temp = temperature(s.state);
    const w = s.state.weather;
    s.state.humidity = clamp01(s.state.climate.humidity + w.rain * .02 + w.fog * .25 - w.dust * .2 + (1 - daylightAt(s.state.clock.hours)) * .1);
  });
  // 4. ground: rain wets it, sun, warmth and wind dry it
  sim.addSystem("ground", (s, dt) => {
    const g = s.state.ground, w = s.state.weather, day = daylightAt(s.state.clock.hours);
    const wetting = w.rain * .00012 * dt;                                    // 6 mm/h: wet in about 20 minutes
    const drying = g.wetness * dt * (.00002 + .00009 * day * (1 - w.cloud * .7) * clamp01((s.state.temp - 5) / 30) + w.wind * .000004);
    g.wetness = clamp01(g.wetness + wetting - drying);
    g.puddles = smooth(.6, 1, g.wetness);
    g.mud = smooth(.25, .85, g.wetness);
  });
  // 5. water: rain fills each catchment, which drains with time constant tau; level follows
  sim.addSystem("water", (s, dt) => {
    const w = s.state.weather, flood = [];
    for (const [id, b] of Object.entries(s.state.water)) {
      if (!b.k) continue;
      b.runoff += w.rain * dt / 3600 - b.runoff * dt / b.tau;
      b.level = Math.max(b.min, Math.min(b.max, b.base + b.k * b.runoff));
      if (b.bank !== null && b.level > b.bank) flood.push(id);
    }
    s.state.flood = flood;
  });
  // 6. visibility and the events a trainee or instructor should know about
  sim.addSystem("derived", s => {
    const st = s.state, w = st.weather, f = st.flags;
    st.visibility = Math.round(20000 * Math.exp(-4.6 * (w.fog + w.dust)) / (1 + w.rain / 3));
    const raining = w.rain > .5, wet = st.ground.wetness > .4, night = daylightAt(st.clock.hours) < .5, lowVis = st.visibility < 1000;
    if (raining !== f.raining) s.emit(raining ? "rain_started" : "rain_stopped", { rain: +w.rain.toFixed(1) });
    if (wet !== f.wet) s.emit(wet ? "ground_wet" : "ground_dry", { wetness: +st.ground.wetness.toFixed(2) });
    if (night !== f.night) s.emit(night ? "night_fell" : "day_broke", { hours: +st.clock.hours.toFixed(2) });
    if (lowVis !== f.lowVis) s.emit(lowVis ? "visibility_low" : "visibility_restored", { metres: st.visibility });
    const before = s._flood || [];
    for (const id of st.flood) if (!before.includes(id)) s.emit("flooding", { water: id, level: +st.water[id].level.toFixed(2) });
    for (const id of before) if (!st.flood.includes(id)) s.emit("flood_receded", { water: id, level: +st.water[id].level.toFixed(2) });
    s._flood = [...st.flood];
    Object.assign(f, { raining, wet, night, lowVis });
  });
  return sim;
}

// Start a change of weather that takes `seconds` of simulated time (0 = at once)
export function changeWeather(sim, id, seconds = 0) {
  if (!PHYS[id]) throw new Error(`unknown weather ${id}`);
  const w = sim.state.weather;
  if (seconds <= 0) {   // at once: the physical values and visibility change now, not at the next step
    Object.assign(w, { from: id, to: id, t: 1, rate: 0 }, PHYS[id]);
    const st = sim.state; st.visibility = Math.round(20000 * Math.exp(-4.6 * (w.fog + w.dust)) / (1 + w.rain / 3));
  }
  else {
    // a change while another is under way starts from where the weather is now (the nearer preset)
    if (w.t < 1 && w.t >= .5) w.from = w.to;
    Object.assign(w, { to: id, t: 0, rate: 1 / seconds });
    if (w.from === id) w.t = 1;
  }
  sim.emit("weather_changed", { weather: id, over_s: Math.round(seconds) });
  return w;
}

export function setVariable(sim, on) { sim.state.weather.mode = on ? "variable" : "fixed"; sim.state.weather.next = 0; sim.emit("weather_mode", { mode: sim.state.weather.mode }); }
export function setClock(sim, { hours, running, day } = {}) {
  const c = sim.state.clock;
  if (hours !== undefined) c.hours = ((hours % 24) + 24) % 24;
  if (running !== undefined) c.running = !!running;
  if (day !== undefined) c.day = day;
}

function temperature(st) {
  const h = st.clock.hours, c = st.climate, w = st.weather;
  // coolest at 05:00, warmest at 15:00 (half cosines between them)
  const x = (h - 5 + 24) % 24, curve = x < 10 ? .5 - .5 * Math.cos(Math.PI * x / 10) : .5 + .5 * Math.cos(Math.PI * (x - 10) / 14);
  return +(c.tempNight + (c.tempDay - c.tempNight) * curve - w.cloud * 2 - w.rain * .12 + w.dust * 1.5).toFixed(2);
}

// How fast a person can move on this ground in these conditions (1 = normal walking pace)
const SURFACE_PACE = { asphalt: 1, pavement: 1, paving: 1, road: 1, concrete: 1, timber: 1, gravel: .95, soil: .95, grass: .95, path: .95, forest_floor: .85, rock: .8, silt: .8, sand: .75, mud: .65, water: .5 };
const SOFT = new Set(["soil", "path", "grass", "forest_floor", "silt", "mud", "road"]);
export function movementFactor(st, surface, waterDepth = 0, lit = true) {
  let f = SURFACE_PACE[surface] ?? .9;
  if (SOFT.has(surface)) f *= 1 - .35 * st.ground.mud;          // mud slows soft ground
  else f *= 1 - .08 * st.ground.puddles;                         // puddles on hard ground
  if (waterDepth > .05) f *= Math.max(.3, 1 - waterDepth * 1.2);  // wading
  if (st.weather.wind > 10) f *= .9;
  if (!lit && daylightAt(st.clock.hours) < .3) f *= .75;          // walking in the dark without light
  if (st.visibility < 300) f *= .85;
  return +Math.max(.2, f).toFixed(3);
}

// A short readable summary for the trainer and the dashboard
export function describeConditions(st, names = {}) {
  const w = st.weather, dir = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(w.windDir / 45) % 8];
  const ground = st.ground.wetness < .15 ? "dry" : st.ground.wetness < .4 ? "damp" : st.ground.mud > .5 ? "wet, muddy" : "wet";
  const vis = st.visibility >= 10000 ? ">10 km" : st.visibility >= 1000 ? (st.visibility / 1000).toFixed(1) + " km" : st.visibility + " m";
  const water = Object.entries(st.water).filter(([, b]) => b.k).map(([id, b]) => (names[id] || id) + " " + (b.level - b.base >= 0 ? "+" : "") + (b.level - b.base).toFixed(2) + " m" + (st.flood.includes(id) ? " (flooding)" : ""));
  return [`${Math.round(st.temp)} °C`, `wind ${w.wind.toFixed(0)} m/s from ${dir}`, w.rain > .5 ? `rain ${w.rain.toFixed(0)} mm/h` : null, `visibility ${vis}`, `ground ${ground}`, ...water].filter(Boolean).join(" · ");
}

// Save and restore (plain JSON, with the event history)
export function saveEnvironmentSim(sim, env) { return { version: SAVE_VERSION, env, sim: sim.save(), flood: sim._flood || [] }; }
export function loadEnvironmentSim(sim, data, env) {
  if (data?.version !== SAVE_VERSION) throw new Error("unknown conditions save version");
  if (data.env !== env) throw new Error(`the saved conditions are for ${data.env}, not ${env}`);
  sim.load(data.sim); sim._flood = data.flood || [];
  return sim;
}
