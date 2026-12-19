// Environment engine (Phase 3): the parts that need no browser. Run: npm run test:sim
import { test } from "node:test";
import assert from "node:assert/strict";
import { Colliders } from "../src/world/engine/spatial.js";
import { NavGrid, smoothPath } from "../src/world/engine/navgrid.js";
import { Zones, contains } from "../src/world/engine/zones.js";

test("colliders: circles and rotated boxes block, push out and clear lines", () => {
  const c = new Colliders(4);
  c.circle(0, 0, 1, "tree");
  c.box(10, 0, 4, 2, Math.PI / 4, "wall");
  assert.equal(c.blocked(0, 1.2, .3), true);
  assert.equal(c.blocked(0, 1.4, .3), false);
  assert.equal(c.blocked(10, 0, .1), true);
  // a point that is inside the unrotated box's extent but outside the rotated box
  assert.equal(c.blocked(11.9, .9, .05), false);
  const p = c.resolve(.2, .1, .3);
  assert.ok(Math.hypot(p.x, p.z) >= 1.3 - 1e-6, "pushed out of the circle");
  const q = c.resolve(10, .1, .3);
  assert.equal(c.blocked(q.x, q.z, .29), false, "pushed out of the box");
  assert.equal(c.segmentClear(-5, 0, 5, 0, .3), false);
  assert.equal(c.segmentClear(-5, 3, 5, 3, .3), true);
  assert.equal(c.count, 2);
});

test("colliders: remove takes a shape out of every cell it covered (operation debris, cleared obstacles)", () => {
  const c = new Colliders(4);
  const keep = c.circle(0, 0, 1, "tree"), wall = c.box(6, 0, 10, 1, 0, "debris");
  assert.equal(c.blocked(9, 0, .2), true);
  assert.equal(c.remove(wall), true);
  assert.equal(c.blocked(9, 0, .2), false, "no cell still holds the removed box");
  assert.equal(c.blocked(3, 0, .2), false);
  assert.equal(c.segmentClear(2, 0, 12, 0, .3), true);
  assert.equal(c.remove(wall), false, "removing twice is harmless");
  assert.equal(c.count, 1); assert.equal(c.blocked(0, .5, .1), true, "other shapes untouched"); void keep;
});

test("zones: rectangles, circles and polygons", () => {
  const z = new Zones();
  z.add({ id: "r", kind: "training", shape: { type: "rect", x0: 0, z0: 0, x1: 10, z1: 10 } });
  z.add({ id: "c", kind: "water", shape: { type: "circle", x: 20, z: 0, r: 3 } });
  z.add({ id: "p", kind: "danger", shape: { type: "poly", pts: [[0, 0], [10, 0], [5, -10]] } });
  assert.deepEqual(z.at(5, 5).map(x => x.id), ["r"]);
  assert.equal(z.has(21, 1, "water"), true);
  assert.equal(z.has(5, -3, "danger"), true);
  assert.equal(z.has(9, -9, "danger"), false);
  assert.equal(contains({ type: "rect", x0: 0, z0: 0, x1: 1, z1: 1 }, 2, 2), false);
  assert.throws(() => z.add({ id: "r", kind: "x", shape: { type: "circle", x: 0, z: 0, r: 1 } }));
  assert.equal(z.describe()[1].centre[0], 20);
});

test("navigation: A* goes around a wall, refuses blocked goals, and is deterministic", () => {
  const c = new Colliders(4);
  c.box(0, 0, 2, 30, 0, "wall");   // a wall along z from -15 to 15 at x = 0
  const walk = (x, z) => !c.blocked(x, z, .4);
  const nav = new NavGrid({ x0: -20, z0: -20, x1: 20, z1: 20 }, 1, walk);
  const path = nav.path(-10, 0, 10, 0);
  assert.ok(path && path.length > 2, "a path exists");
  assert.ok(path.some(([, z]) => Math.abs(z) > 15), "it goes around the end of the wall");
  for (const [x, z] of path) assert.equal(nav.isWalkable(x, z) || Math.hypot(x + 10, z) < 1 || Math.hypot(x - 10, z) < 1, true);
  assert.deepEqual(nav.path(-10, 0, 10, 0), path, "same request, same path");
  const smooth = smoothPath(path, (ax, az, bx, bz) => c.segmentClear(ax, az, bx, bz, .4));
  assert.ok(smooth.length < path.length, "smoothing removes points");
  for (let i = 0; i < smooth.length - 1; i++) assert.equal(c.segmentClear(...smooth[i], ...smooth[i + 1], .4), true);
  // fully walled in: no path
  const box = new Colliders(4);
  box.box(10, 0, 1, 10, 0); box.box(16, 0, 1, 10, 0); box.box(13, 5, 7, 1, 0); box.box(13, -5, 7, 1, 0);
  const nav2 = new NavGrid({ x0: -20, z0: -20, x1: 20, z1: 20 }, 1, (x, z) => !box.blocked(x, z, .4));
  assert.equal(nav2.path(-10, 0, 13, 0), null);
});

test("navigation: setWalkable closes a gap (e.g. a flooded crossing)", () => {
  const c = new Colliders(4);
  c.box(0, -11, 2, 18, 0); c.box(0, 11, 2, 18, 0);   // a wall from z -20 to 20 with a 4 m gap at z = 0
  const nav = new NavGrid({ x0: -30, z0: -30, x1: 30, z1: 30 }, 1, (x, z) => !c.blocked(x, z, .4));
  const through = nav.path(-10, 0, 10, 0);
  assert.ok(through.every(([, z]) => Math.abs(z) < 4), "uses the gap");
  for (let z = -2; z <= 2; z++) nav.setWalkable(0, z, false);
  const around = nav.path(-10, 0, 10, 0);
  assert.ok(around && around.some(([, z]) => Math.abs(z) > 20), "goes around the wall's end once the gap is closed");
});

import { RoadNetwork, segDist } from "../src/world/roads.js";

test("roads: distance, surface lookup, connections, routes, terrain cut", () => {
  const n = new RoadNetwork([
    { id: "main", width: 6, surface: "asphalt", pts: [[-100, 0], [100, 0]] },
    { id: "side", width: 3, surface: "path", pts: [[0, 0], [0, 80]] },
  ]);
  assert.ok(Math.abs(n.dist(10, 0) + 3) < 1e-9);
  assert.ok(Math.abs(n.dist(10, 5) - 2) < 1e-9);
  assert.equal(n.at(10, 1).surface, "asphalt");
  assert.equal(n.at(0, 40).surface, "path");
  assert.equal(n.at(30, 30), null);
  // the indexed lookup equals a brute-force search everywhere
  const brute = (x, z) => Math.min(...n.roads.flatMap(r => r.pts.slice(0, -1).map((p, i) => segDist(x, z, p, r.pts[i + 1]) - r.width / 2)));
  for (let i = 0; i < 400; i++) { const x = (i * 37 % 500) - 250, z = (i * 53 % 500) - 250; assert.ok(Math.abs(n.dist(x, z) - brute(x, z)) < 1e-9, `${x},${z}`); }
  assert.deepEqual(n.connections().map(c => [c.x, c.z]), [[0, 0]]);
  assert.equal(n.routes(() => true).length, 4, "two edges on each of the two roads");
  assert.equal(n.routes((x, z) => z < 50).length, 2, "routes leaving the allowed area are dropped");
  const sm = (a, b, v) => Math.max(0, Math.min(1, (v - a) / (b - a)));
  assert.ok(n.cut(5, 10, 0, .3, sm) < 5 && n.cut(5, 10, 40, .3, sm) === 5);
});
