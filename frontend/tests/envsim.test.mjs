// Environmental simulation (Phase 5): the parts that need no browser. Run: npm run test:sim
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEnvironmentSim, changeWeather, setVariable, setClock, movementFactor, describeConditions, saveEnvironmentSim, loadEnvironmentSim, daylightAt } from "../src/sim/environmentSim.js";

const STREAM = [{ id: "stream", level: -.3, min: -1.2, max: 2.5, runoff: { k: .08, tau: 7200, bank: 1.5 } }];
const make = (o = {}) => createEnvironmentSim({ seed: 7, climate: { tempDay: 27, tempNight: 18, humidity: .9 }, waters: STREAM, ...o });

test("temperature follows the day: coolest before dawn, warmest mid-afternoon", () => {
  const s = make();
  const at = h => { setClock(s, { hours: h }); s.advance(1); return s.state.temp; };
  const t5 = at(5), t15 = at(15), t22 = at(22);
  assert.ok(Math.abs(t5 - (18 - .6)) < .2, `05:00 ${t5}`);
  assert.ok(t15 > 26 && t15 < 27, `15:00 ${t15}`);
  assert.ok(t22 > t5 && t22 < t15, `22:00 ${t22}`);
  assert.equal(daylightAt(12), 1); assert.equal(daylightAt(2), 0);
});

test("the clock runs only when started and rolls over to the next day", () => {
  const s = make({ hours: 23.99 });
  s.advance(100); assert.equal(s.state.clock.hours, 23.99);
  setClock(s, { running: true }); s.advance(100);
  assert.equal(s.state.clock.day, 2); assert.ok(s.state.clock.hours < .03);
  assert.ok(s.events.some(e => e.type === "new_day"));
});

test("rain wets the ground, makes mud, raises the stream until it floods, and everything recovers", () => {
  const s = make({ hours: 12 });
  const dry = movementFactor(s.state, "path");
  changeWeather(s, "storm", 300);
  s.advance(300); assert.equal(s.state.weather.rain, 28);
  assert.ok(s.events.some(e => e.type === "rain_started"));
  s.advance(3600);
  assert.ok(s.state.ground.wetness > .9 && s.state.ground.mud > .9, "wet and muddy after an hour of storm");
  assert.ok(movementFactor(s.state, "path") < dry * .7, "mud slows walking on a path");
  assert.ok(movementFactor(s.state, "asphalt") > movementFactor(s.state, "path"), "paved ground is faster than mud");
  assert.ok(s.state.water.stream.level > 1.5 && s.state.flood.includes("stream"), `stream ${s.state.water.stream.level}`);
  assert.ok(s.events.some(e => e.type === "flooding"));
  changeWeather(s, "clear", 0); s.advance(6 * 3600);
  assert.ok(s.state.water.stream.level < .5, "the stream falls back");
  assert.ok(s.events.some(e => e.type === "flood_receded") && s.events.some(e => e.type === "rain_stopped"));
  assert.ok(s.state.ground.wetness < .6, `drying ${s.state.ground.wetness}`);
});

test("fog, rain and dust reduce visibility", () => {
  const s = make();
  s.advance(1); const clear = s.state.visibility;
  changeWeather(s, "mist"); s.advance(1); assert.ok(s.state.visibility < 1000 && clear > 10000);
  changeWeather(s, "dust"); s.advance(1); assert.ok(s.state.visibility < 1000);
  assert.ok(s.events.some(e => e.type === "visibility_low"));
});

test("weather changes take the time asked for and blend on the way", () => {
  const s = make();
  changeWeather(s, "rain", 600); s.advance(300);
  assert.ok(s.state.weather.rain > 2 && s.state.weather.rain < 4, `half way ${s.state.weather.rain}`);
  s.advance(300); assert.equal(s.state.weather.rain, 6); assert.equal(s.state.weather.from, "rain");
});

test("variable weather is deterministic for a seed and stays within the environment's weather", () => {
  const run = seed => { const s = make({ seed, allowed: ["clear", "overcast", "rain"] }); setVariable(s, true); setClock(s, { running: true }); s.advance(3 * 86400); return s; };
  const a = run(3), b = run(3), c = run(4);
  assert.deepEqual(a.state, b.state);
  assert.notDeepEqual(a.state.weather, c.state.weather);
  const used = new Set(a.events.filter(e => e.type === "weather_changed").map(e => e.data.weather));
  assert.ok(used.size >= 2, [...used].join());
  assert.ok([...used].every(w => ["clear", "overcast", "rain"].includes(w)));
});

test("save and restore continue exactly; a save for another environment is refused", () => {
  const s = make(); changeWeather(s, "rain", 900); setClock(s, { running: true }); s.advance(1000);
  const saved = JSON.parse(JSON.stringify(saveEnvironmentSim(s, "jungle")));
  s.advance(500); const expected = structuredClone(s.state);
  const r = loadEnvironmentSim(make(), saved, "jungle"); r.advance(500);
  assert.deepEqual(r.state, expected);
  assert.throws(() => loadEnvironmentSim(make(), saved, "desert"), /not desert/);
  assert.match(describeConditions(r.state, { stream: "Stream" }), /°C · wind \d+ m\/s from \w+ · rain \d+ mm\/h · visibility/);
});
