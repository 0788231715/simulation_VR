// Unit tests for the simulation-state foundation (frontend/src/sim). No browser needed:
//   node --test tests/sim.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { Random, hash32 } from "../src/sim/random.js";
import { Simulation } from "../src/sim/simulation.js";

// A small model with the kinds of things later phases need: a random walk, a timer, threshold events.
function model(seed, opts = {}) {
  const sim = new Simulation({ seed, ...opts, state: { rain: 0.2, ground: 0, walker: { x: 0, z: 0 }, flooded: false } });
  sim.addSystem("weather", (s, dt) => {
    const r = s.random.stream("weather");
    s.state.rain = Math.min(1, Math.max(0, s.state.rain + r.range(-0.05, 0.06)));
    s.state.ground = Math.min(1, Math.max(0, s.state.ground + (s.state.rain - 0.3) * dt * 0.2));
    if (!s.state.flooded && s.state.ground > 0.5) { s.state.flooded = true; s.emit("route.flooded", { route: "low road" }); }
  });
  sim.addSystem("walker", s => {
    const r = s.random.stream("walker");
    s.state.walker.x += r.range(-1, 1);
    s.state.walker.z += r.range(-1, 1);
  });
  return sim;
}

test("streams are independent and repeatable", () => {
  const a = new Random(7), b = new Random(7);
  const xs = Array.from({ length: 5 }, () => a.stream("x").next());
  b.stream("y").next(); b.stream("y").next();             // using another stream first changes nothing for "x"
  assert.deepEqual(Array.from({ length: 5 }, () => b.stream("x").next()), xs);
  assert.notDeepEqual(Array.from({ length: 5 }, () => new Random(8).stream("x").next()), xs);
  for (const v of xs) assert.ok(v >= 0 && v < 1);
  assert.equal(hash32("weather"), hash32("weather"));
  const r = new Random(3).stream("int");
  for (let i = 0; i < 200; i++) { const n = r.int(1, 6); assert.ok(n >= 1 && n <= 6 && Number.isInteger(n)); }
});

test("the same seed gives the same state and events after N steps", () => {
  const a = model(42).advance(600), b = model(42).advance(600);
  assert.deepEqual(a.state, b.state);
  assert.deepEqual(a.events, b.events);
  assert.notDeepEqual(model(43).advance(600).state, a.state);
});

test("results do not depend on the frame rate", () => {
  const slow = model(5), fast = model(5);
  for (let i = 0; i < 30 * 20; i++) slow.update(1 / 30);    // 20 s at 30 fps
  for (let i = 0; i < 144 * 20; i++) fast.update(1 / 144);  // 20 s at 144 fps
  assert.equal(slow.tick, 200);
  assert.equal(fast.tick, 200);
  assert.deepEqual(slow.state, fast.state);
  assert.deepEqual(slow.events, fast.events);
});

test("saving and loading continues exactly where it left off", () => {
  const straight = model(9).advance(500);
  const first = model(9).advance(200);
  const saved = JSON.parse(JSON.stringify(first.save()));     // survives a trip through JSON (server, file)
  first.advance(50);                                          // changes after saving do not leak into the save
  const resumed = model(9).load(saved).advance(300);
  assert.equal(resumed.tick, 500);
  assert.deepEqual(resumed.state, straight.state);
  assert.deepEqual(resumed.events, straight.events);
  assert.throws(() => model(9, { step: 0.05 }).load(saved), /different step/);
});

test("events are recorded with their time and reach listeners", () => {
  const sim = model(11), seen = [], all = [];
  sim.on("route.flooded", e => seen.push(e));
  const off = sim.on("*", e => all.push(e.type));
  sim.emit("exercise.started", { by: "test" });
  off();
  sim.emit("note", {});
  assert.deepEqual(all, ["exercise.started"]);
  sim.advance(3000);
  const flood = sim.events.find(e => e.type === "route.flooded");
  assert.ok(flood, "the model floods the low road within 300 s");
  assert.deepEqual(seen, [flood]);
  assert.equal(flood.time, +(flood.tick * sim.step).toFixed(6));
  assert.equal(sim.events.filter(e => e.type === "route.flooded").length, 1);
});

test("a long pause does not freeze the page or get caught up", () => {
  const sim = model(1);
  assert.equal(sim.update(60), 20);   // at most maxStepsPerUpdate steps
  assert.equal(sim.update(0.1), 1);   // the dropped time is gone
  assert.equal(sim.update(-1), 0);
  assert.equal(sim.update(NaN), 0);
  assert.throws(() => sim.addSystem("walker", () => {}), /already added/);
});
