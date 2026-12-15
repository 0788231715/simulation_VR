// SIMULATED ENVIRONMENT: rural hillside village (fictional; not a real place).
// Regional character only: rounded hills with terraced fields, red laterite murram roads, fired-brick and
// plastered houses with corrugated iron roofs, banana groves, eucalyptus woodlots, a small trading centre.
// The training areas (range and FIBUA town) are kept exactly flat at height 0, and no building stands in
// the range danger area (the sector behind the targets in the direction of fire).
import * as THREE from "three";
import { fbm, noise, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, house, annex, tank, shop } from "../buildings.js";
import { buildVegetation } from "../vegetation.js";
import { RoadNetwork } from "../roads.js";

export const info = {
  id: "village",
  name: "Rural hillside village",
  note: "Simulated environment: fictional location, not a real site",
};

// ----- Zones (metres; -Z is the direction of fire on the range)
const FIBUA = { x0: -34, x1: 34, z0: -34, z1: 36 };
const RANGE = { x0: -22, x1: 22, z0: -125, z1: 2 };
const CORE = { x0: -110, x1: 110, z0: -150, z1: 95 };
const rectDist = (x, z, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
const playMask = (x, z) => 1 - smoothstep(0, 14, Math.min(rectDist(x, z, FIBUA), rectDist(x, z, RANGE)));
// Danger area: widening sector from the firing point out to 900 m (no buildings, no people)
const inDanger = (x, z) => z < 6 && Math.abs(x) < 40 + .35 * -z && z > -900;

// ----- Roads: [width, points]
const ROADS = [
  [6, [[-300, 74], [-180, 66], [-110, 61], [-40, 57], [40, 57], [120, 63], [200, 76], [300, 96]]],   // main murram road
  [4, [[0, 57], [0, 40]]],                                                                          // track to the training area
  [4.5, [[-40, 57], [-62, 30], [-100, 0], [-125, -50], [-150, -110], [-175, -190], [-190, -280]]],  // to the western hills
  [4.5, [[95, 60], [125, 25], [150, -30], [175, -90], [215, -150]]],                                // to the eastern hills
  [2, [[-110, 61], [-135, 110], [-150, 170]]],                                                      // footpaths
  [2, [[40, 57], [60, 100], [90, 160]]],
  [2, [[-100, 0], [-150, 15], [-210, 20]]],
];

// One reusable road network (world/roads.js): distances, the road bed, the mask, walking routes
const roads = new RoadNetwork(ROADS, { surface: "murram" });
ROADS.slice(4).forEach((_, i) => { roads.roads[4 + i].surface = "path"; });   // the last three are footpaths
// Distance to the nearest road edge (negative = on the road)
const roadDist = (x, z) => roads.dist(x, z);

// ----- Height field
function hills(x, z) {
  const base = fbm(x * .0032 + 40, z * .0032 - 20, 5), detail = fbm(x * .012, z * .012, 3);
  return Math.max(0, base - .32) * 260 + detail * 18;
}
function terrace(h, x, z) {
  const m = smoothstep(.48, .6, noise(x * .006 + 11, z * .006 - 3)) * smoothstep(3, 9, h) * (1 - smoothstep(110, 150, h));
  if (m <= 0) return h;
  const s = 3, f = h / s, i = Math.floor(f), t = smoothstep(.72, 1, f - i);
  return h + ((i + t) * s - h) * m;
}
export function height(x, z) {
  const d = rectDist(x, z, CORE);
  let h = (fbm(x * .015 + 3, z * .015 - 7, 3) - .5) * 4;            // gentle ground inside the valley
  h += smoothstep(0, 110, d) * (hills(x, z) + d * .06);
  h = terrace(h, x, z);
  const rd = roadDist(x, z);                                          // roads are cut slightly into the ground
  if (rd < 3) h -= .25 * (1 - smoothstep(-1, 3, rd));
  h *= 1 - playMask(x, z);
  // earth backstop (berm) behind the targets
  h += 7 * smoothstep(9, 0, Math.abs(z + 124)) * smoothstep(45, 32, Math.abs(x));
  return h;
}

function splat(x, z, h, slope) {
  const rd = roadDist(x, z), play = playMask(x, z);
  const soil = smoothstep(1.5, -.5, rd);
  const terr = smoothstep(.48, .6, noise(x * .006 + 11, z * .006 - 3)) * smoothstep(3, 9, h) * (1 - smoothstep(110, 150, h));
  const field = smoothstep(.62, .7, fbm(x * .02 + 5, z * .02 + 9, 2)) * (1 - play) * smoothstep(2, 8, rd);
  const dry = smoothstep(.55, .75, fbm(x * .03 - 4, z * .03, 2)) * .7;
  const rock = smoothstep(.45, .75, slope);
  return [soil, Math.max(terr, field) * (1 - soil), dry, rock * (1 - soil)];
}

// ----- Detail mask for the area around the training ground (R = bare soil, B = mown or dry grass)
const MASK = { origin: [-240, -265], size: 480, res: 1024 };
function drawMask(yards) {
  const c = document.createElement("canvas"); c.width = c.height = MASK.res;
  const x = c.getContext("2d"), k = MASK.res / MASK.size, X = v => (v - MASK.origin[0]) * k, Z = v => (v - MASK.origin[1]) * k;
  x.fillStyle = "#000"; x.fillRect(0, 0, MASK.res, MASK.res);
  roads.drawMask(x, X, Z, k);
  // swept bare-earth yards around homesteads
  x.fillStyle = "rgba(255,0,0,.85)";
  yards.forEach(([px, pz, r]) => { x.beginPath(); x.ellipse(X(px), Z(pz), r * k, r * .8 * k, 0, 0, 7); x.fill(); });
  // FIBUA town: earth streets with patches of grass
  const r = rng(21);
  x.fillStyle = "rgba(255,0,0,.55)"; x.fillRect(X(-30), Z(-30), 60 * k, 62 * k);
  x.fillStyle = "rgba(0,0,0,.6)";
  for (let i = 0; i < 60; i++) { x.beginPath(); x.arc(X(-30 + r() * 60), Z(-30 + r() * 62), (1 + r() * 3) * k, 0, 7); x.fill(); }
  // range: firing point (bare earth) and mown lanes
  x.fillStyle = "rgba(255,0,0,.9)"; x.fillRect(X(-18), Z(-3), 36 * k, 6 * k);
  x.fillStyle = "rgba(0,0,255,.8)";
  for (let i = -3; i <= 3; i++) x.fillRect(X(i * 5 - 2), Z(-118), 4 * k, 115 * k);
  x.filter = "blur(2px)"; x.drawImage(c, 0, 0); x.filter = "none";
  return { canvas: c, origin: MASK.origin, size: MASK.size };
}

const footprintOk = (x, z, w, d, rot) => {
  const pts = [[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([a, b]) =>
    [x + a * Math.cos(rot) + b * Math.sin(rot), z - a * Math.sin(rot) + b * Math.cos(rot)]);
  const hs = pts.map(([a, b]) => height(a, b));
  if (Math.max(...hs) - Math.min(...hs) > 1.3) return null;
  if (pts.some(([a, b]) => inDanger(a, b) || playMask(a, b) > 0 || roadDist(a, b) < 2.5)) return null;
  return Math.min(...hs);
};

// Engine profile (Phase 3): the values the village always used, plus where people can walk.
export const profile = {
  ambience: "rural",
  climate: { tempDay: 24, tempNight: 15, humidity: .7, surface: "grass" },
  nav: { bounds: { x0: -260, z0: -260, x1: 260, z1: 200 }, cell: 2, maxSlope: .6, radius: .4 },
};

// What the ground is at (x, z): read by footsteps, mud and flooding (Phase 5) and by the navigation grid
function surface(x, z) {
  if (roadDist(x, z) < 0) return "road";
  const play = playMask(x, z);
  if (play >= 1) return Math.abs(x) <= 18 && z > -3 && z < 3 ? "soil" : "grass";
  const h = height(x, z), e = 1, slope = Math.abs(height(x + e, z) - height(x - e, z)) / 2;
  const [soil, field, , rock] = splat(x, z, h, slope);
  if (rock > .5) return "rock";
  if (soil > .5 || field > .5) return "soil";
  return "grass";
}

// ctx: the environment engine's build context (optional, so the village can still be built on its own)
export function build(ctx = null) {
  const t0 = performance.now(), rnd = rng(2026), group = new THREE.Group();
  const col = ctx ? ctx.colliders : null;
  let tanks = 0;
  if (ctx) {
    ctx.setHeight(height); ctx.setSurface(surface);
    ctx.roads(roads);
    ctx.sound({ id: "trading-centre", kind: "market", x: -75, z: 57, radius: 45, volume: .6 });
    ctx.zone({ id: "range", kind: "training", label: "Range (flat, inert training only)", shape: { type: "rect", ...RANGE } });
    ctx.zone({ id: "fibua", kind: "training", label: "FIBUA training town", shape: { type: "rect", ...FIBUA } });
    // the range danger area as a polygon (the sector behind the targets): nobody is placed or routed there
    ctx.zone({ id: "danger", kind: "danger", label: "Range danger area", shape: { type: "poly", pts: [[-40, 6], [40, 6], [355, -900], [-355, -900]] } });
    ctx.zone({ id: "trading-centre", kind: "settlement", label: "Trading centre (fictional)", shape: { type: "rect", x0: -106, z0: 44, x1: -44, z1: 70 } });
    ctx.zone({ id: "valley", kind: "area", label: "Valley floor", shape: { type: "rect", ...CORE } });
  }
  group.name = "env-village";
  const b = new Builder(), yards = [], placed = [], spots = { banana: [], eucalyptus: [], broadleaf: [], tufts: [] };
  const free = (x, z, r) => placed.every(([a, c, rr]) => Math.hypot(a - x, c - z) > r + rr);
  // Where villagers can be (all outside the training areas and the range danger area): see world/villagers.js
  const life = { routes: [], chats: [], work: [] };
  const safe = (x, z) => !inDanger(x, z) && playMask(x, z) === 0;

  // Trading centre on the main road, west of the access track
  let shopIndex = 0;
  for (let sx = -100; sx <= -50; sx += 8.5) for (const side of [-1, 1]) {
    const z0 = 57 + side * 8.5, rot = side < 0 ? 0 : Math.PI;
    if (rnd() < .2) continue;
    const y = footprintOk(sx, z0, 7, 9, rot);
    if (y === null || !free(sx, z0, 4.5)) continue;
    shop(b, sx, y, z0, rot, rnd, shopIndex++); placed.push([sx, z0, 4.5]);
    if (col) col.box(sx, z0, 7, 9, rot, "building");
    if (ctx && shopIndex === 1) ctx.interaction({ id: "notice-board", kind: "notice_board", label: "Community notice board (fictional)",
      x: sx, z: z0 - (rot ? -1 : 1) * 5.5, prompt: "Read the community notices (training content only)" });
    // a spot in front of the shop for people chatting (between the veranda and the road)
    const cz = z0 - side * 6.2; if (rnd() < .7) life.chats.push([sx + (rnd() - .5) * 3, cz, rot]);
  }

  // Homesteads along the roads, facing the road
  for (const [w, pts] of ROADS) for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
    for (let s = 6; s < len; s += 11 + rnd() * 10) for (const side of [-1, 1]) {
      if (rnd() < .35) continue;
      const off = w / 2 + 9 + rnd() * 9, hx = ax + (bx - ax) * s / len + nx * off * side, hz = az + (bz - az) * s / len + nz * off * side;
      if (Math.hypot(hx, hz) > 330) continue;
      addHomestead(hx, hz, Math.atan2(-nx * side, -nz * side));
    }
  }
  // Scattered homesteads on the hillsides
  for (let i = 0; i < 160 && b.count < 140; i++) {
    const a = rnd() * Math.PI * 2, r = 110 + rnd() * 230;
    addHomestead(Math.cos(a) * r, Math.sin(a) * r - 20, rnd() * 7);
  }

  function addHomestead(x, z, rot) {
    const w = 7 + rnd() * 3, d = 5.5 + rnd() * 1.5;
    if (!free(x, z, 8)) return;
    const y = footprintOk(x, z, w + 1, d + 1, rot);
    if (y === null) return;
    house(b, x, y, z, rot, { w, d, style: rnd() < .55 ? "brick" : "plaster", roof: rnd() < .6 ? "ironGalv" : "ironRust", rnd });
    placed.push([x, z, 8]);
    if (col) col.box(x, z, w, d, rot, "building"); yards.push([x + Math.sin(rot) * 3, z + Math.cos(rot) * 3, 7 + rnd() * 3]);
    const back = (v, s) => [x - Math.sin(rot) * v + Math.cos(rot) * s, z - Math.cos(rot) * v - Math.sin(rot) * s];
    if (rnd() < .5) { const [ax, az] = back(6, (rnd() - .5) * 6), ay = footprintOk(ax, az, 3.2, 2.8, rot); if (ay !== null) { annex(b, ax, ay, az, rot); if (col) col.box(ax, az, 3.2, 2.8, rot, "building"); } }
    if (rnd() < .35) {
      const [tx, tz] = back(-1, w / 2 + 1.2);
      if (!inDanger(tx, tz)) {
        tank(b, tx, height(tx, tz), tz);
        if (col) col.circle(tx, tz, 1, "tank");
        // rainwater tanks near the centre are water points (used by humanitarian and welfare exercises)
        if (ctx && Math.hypot(tx, tz) < 180) ctx.interaction({ id: "tank-" + (++tanks), kind: "water_point",
          label: "Rainwater tank", x: tx, z: tz, radius: 1.8, prompt: "Open or close the tap", states: ["closed", "open"] });
      }
    }
    const [gx, gz] = back(10 + rnd() * 4, (rnd() - .5) * 10), n = 8 + Math.floor(rnd() * 14);
    for (let k = 0; k < n; k++) {
      const px = gx + (rnd() - .5) * 12, pz = gz + (rnd() - .5) * 12;
      if (roadDist(px, pz) > 1.5 && playMask(px, pz) === 0 && !inDanger(px, pz)) spots.banana.push([px, pz]);
    }
    if (rnd() < .5) { const [wx, wz] = back(10 + rnd() * 3, (rnd() - .5) * 6); if (safe(wx, wz) && roadDist(wx, wz) > 2) life.work.push([wx, wz, rnd() * 7]); }
    if (rnd() < .4) { const [tx, tz] = back(-6, (rnd() < .5 ? -1 : 1) * (w / 2 + 4)); if (playMask(tx, tz) === 0 && roadDist(tx, tz) > 3) spots.broadleaf.push([tx, tz]); }
  }

  // Eucalyptus: woodlots on high ground and rows along the main road
  for (let i = 0; i < 5000 && spots.eucalyptus.length < 650; i++) {
    const x = (rnd() - .5) * 1400, z = (rnd() - .5) * 1400 - 100, h = height(x, z);
    if (h > 25 && noise(x * .012 + 50, z * .012) > .55 && roadDist(x, z) > 3 && free(x, z, 2)) spots.eucalyptus.push([x, z]);
  }
  const main = ROADS[0][1];
  for (let i = 0; i < main.length - 1; i++) for (let s = 0; s < 1; s += .06) for (const side of [-1, 1]) {
    const x = main[i][0] + (main[i + 1][0] - main[i][0]) * s, z = main[i][1] + (main[i + 1][1] - main[i][1]) * s + side * 6;
    if (!inDanger(x, z) && playMask(x, z) === 0 && free(x, z, 3) && rnd() < .55 && Math.abs(x) > 30) spots.eucalyptus.push([x + (rnd() - .5) * 2, z]);
  }
  // Grass tufts around the training area (kept off the lanes, the firing point and the roads)
  for (let i = 0; spots.tufts.length < 4000 && i < 30000; i++) {
    const x = (rnd() - .5) * 280, z = (rnd() - .5) * 280 - 20;
    const lane = x > RANGE.x0 + 4 && x < RANGE.x1 - 4 && z > RANGE.z0 && z < RANGE.z1 + 2;
    const town = x > -30 && x < 30 && z > -30 && z < 32;
    if (!lane && !town && roadDist(x, z) > .8 && free(x, z, 0)) spots.tufts.push([x, z]);
  }

  // Walking routes: road and footpath sections near the village centre, on the road edge, wholly in safe ground
  life.routes.push(...roads.routes(safe, { maxFromCentre: 260, minLen: 20, edge: .7 }));
  group.userData.life = life;
  group.userData.height = height;
  if (col) {
    spots.eucalyptus.forEach(([x, z]) => col.circle(x, z, .35, "tree"));
    spots.broadleaf.forEach(([x, z]) => col.circle(x, z, .45, "tree"));
  }
  if (ctx) {
    ctx.interaction({ id: "firing-point", kind: "training_point", label: "Range firing point", x: 0, z: 0, radius: 3,
      prompt: "Range practice with inert training models" });
    ctx.interaction({ id: "fibua-entry", kind: "training_point", label: "FIBUA town entrance", x: 0, z: 36, radius: 3,
      prompt: "Building-clearance drill area (training only)" });
  }

  const terrain = buildTerrain({ height, splat, center: [0, -25], mask: drawMask(yards) });
  terrain.name = "terrain";
  // Vegetation in 400 m cells, with shadow-only copies in 120 m cells. Measured on the HD 620 (Low, 1280x720, bench
  // drill): 120 m cells 246 draws, median 14.3 ms; 400 m cells 156 draws, 13.7 ms; 400 m with 120 m shadow copies
  // 151 draws, 12.4 ms. Any cell above 120 m raised the 90th-percentile frame time from about 16 ms to 28-30 ms
  // (more vegetation in view), still within the 33.4 ms limit; 120 m cells break the draw-call budget in the ranges.
  group.add(terrain, b.finish(), buildVegetation(spots, height, 11, 400, 120));
  group.userData.stats = {
    buildings: b.count, ...group.children[2].userData.stats, lifeSpots: life.routes.length + life.chats.length + life.work.length, terrain: terrain.userData.stats,
    buildMs: Math.round(performance.now() - t0),
  };
  return group;
}

export const flatZones = { FIBUA, RANGE };
