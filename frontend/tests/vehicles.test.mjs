// Part D: vehicle catalogue and motion (no browser). node --test tests/vehicles.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { VEHICLES, FLEET, CATEGORIES, isAir, canCarry } from "../src/vehicles/catalogue.js";
import { makeState, groundStep, airStep, driveTo, flyTo, forward, CEILING } from "../src/vehicles/motion.js";

// A flat world with a wall at z = -60, a hill to the east and a pond to the west
const world = {
  height: (x, z) => (x > 100 ? (x - 100) * .9 : 0),
  collide: (x, z, r) => ({ x, z: Math.max(z, -60 + r) }),
  water: (x, z) => (x < -100 ? 1.5 : 0),
  closed: () => false,
  pace: () => 1,
  limit: 650,
};
const run = (v, input, secs, fn = groundStep) => { for (let t = 0; t < secs; t += 1 / 30) fn(v, typeof input === "function" ? input(v) : input, 1 / 30, world); return v; };

test("catalogue: every military vehicle family is present with its data", () => {
  for (const c of Object.keys(CATEGORIES)) assert.ok(Object.values(VEHICLES).some(v => v.category === c), "no vehicle in " + c);
  for (const [id, v] of Object.entries(VEHICLES)) {
    assert.ok(v.name && v.role && v.controls, id + " text");
    assert.ok(v.speed > 0 && v.radius > 0 && v.length > 0, id + " numbers");
    for (const tier of Object.keys(FLEET)) assert.ok(FLEET[tier][id] !== undefined, id + " count for " + tier);
  }
  assert.ok(isAir("heli") && isAir("quad") && isAir("uav") && !isAir("mbt"));
  assert.ok(canCarry("truck") && canCarry("apc") && canCarry("heli") && !canCarry("mbt"));
});

test("ground: accelerates to top speed, brakes, reverses", () => {
  const v = makeState("lmv", 0, 1000, 0, world);
  run(v, { throttle: 1, steer: 0, boost: true }, 15);
  assert.ok(v.speed > VEHICLES.lmv.speed * .9, "top speed " + v.speed);
  assert.ok(v.z < 800, "moved forward (-Z)");
  const w = makeState("lmv", 0, 200, 0, world);
  run(w, { throttle: 1, steer: 0 }, 5); run(w, { throttle: -1, steer: 0 }, 3);
  assert.ok(Math.abs(w.speed) < 1 || w.speed < 0, "braked");
  run(w, { throttle: -1, steer: 0 }, 5);
  assert.ok(w.speed < 0 && w.speed >= -VEHICLES.lmv.speed * .65 * .3 - 1e-9, "reverse is slow");
});

test("ground: wheels need speed to turn, tracks turn on the spot", () => {
  const car = run(makeState("truck", 0, 0, 0, world), { throttle: 0, steer: 1 }, 2);
  const tank = run(makeState("mbt", 0, 0, 0, world), { throttle: 0, steer: 1 }, 2);
  assert.equal(car.yaw, 0);
  assert.ok(Math.abs(tank.yaw) > .8, "tank pivots " + tank.yaw);
});

test("ground: obstacles, deep water and steep slopes stop vehicles", () => {
  const v = run(makeState("apc", 0, 0, 0, world), { throttle: 1, steer: 0, boost: true }, 10);
  assert.ok(v.z >= -60 + VEHICLES.apc.radius - 1e-6, "stopped at the wall");
  const wet = run(makeState("lmv", -90, 0, Math.PI / 2, world), { throttle: 1, steer: 0 }, 6);   // yaw pi/2 faces -X
  assert.ok(wet.x > -100, "did not drive into the pond: " + wet.x);
  const hill = run(makeState("truck", 95, 0, -Math.PI / 2, world), { throttle: 1, steer: 0, boost: true }, 10);   // faces +X, slope .9
  assert.ok(hill.x < 110, "could not climb a 0.9 slope: " + hill.x);
});

test("ground: the driving AI reaches a point", () => {
  const v = makeState("truck", 0, 0, 0, world);
  run(v, s => driveTo(s, 80, 40, 10), 40);
  assert.ok(Math.hypot(v.x - 80, v.z - 40) < 8, "arrived " + v.x.toFixed(1) + "," + v.z.toFixed(1));
});

test("helicopter: takes off, flies, keeps under its ceiling and lands", () => {
  const h = makeState("heli", 0, 0, 0, world);
  run(h, { throttle: 0, steer: 0, lift: 1 }, 6, airStep);
  assert.ok(!h.landed && h.y > 20, "climbed to " + h.y);
  run(h, { throttle: 1, steer: 0, lift: 1 }, 120, airStep);
  assert.ok(h.y <= CEILING.rotor + 1e-6, "ceiling");
  assert.ok(Math.hypot(h.x, h.z) <= world.limit + 1e-6, "stays in the airspace");
  run(h, s => flyTo(s, 0, 300, 40, world, { land: true }), 150, airStep);
  assert.ok(h.landed && Math.hypot(h.x, h.z - 300) < 10, "landed at the point " + h.x.toFixed(1) + "," + h.z.toFixed(1));
  assert.equal(h.hard, 0, "no hard landing");
});

test("drone hovers; fixed-wing UAV cannot stop and circles", () => {
  const q = makeState("quad", 0, 0, 0, world);
  run(q, { throttle: 0, steer: 0, lift: 1 }, 3, airStep); run(q, { throttle: 0, steer: 0, lift: 0 }, 5, airStep);
  assert.ok(q.y > 5 && Math.abs(q.speed) < .5, "hovering");
  const u = makeState("uav", 0, 0, 0, world); u.y = 200; u.speed = 32; u.landed = false;
  run(u, { throttle: -1, steer: 1, lift: 0 }, 60, airStep);
  assert.ok(u.speed >= VEHICLES.uav.minSpeed - 1e-6, "above stall speed");
  assert.ok(Math.hypot(u.x, u.z) < 400, "turning, not flying away");
  const [fx, fz] = forward(0); assert.deepEqual([Math.round(fx) + 0, Math.round(fz) + 0], [0, -1]);
});
