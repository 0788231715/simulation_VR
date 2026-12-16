// SIMULATED ENVIRONMENT: montane rainforest valley (fictional; not a real place).
// Steep forested ridges around a valley with a rocky stream and five forest types (lowland rainforest, montane
// cloud forest, bamboo, swamp forest, regrowth; species in world/trees.js), fallen logs and mossy boulders, a footpath with a timber footbridge
// and a small field-training camp in a clearing. The stream is a level-controlled water body: Phase 5 raises it
// after heavy rain, and the navigation grid and walkable ground follow.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fbm, noise, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, place, at, shell, addWalls, gableRoof, gable } from "../buildings.js";
import { allMaterials, boxGeo } from "../materials.js";
import { RoadNetwork } from "../roads.js";
import { instanced, mtx, crossedCards, leafMaterial, foliageTex, tuftTex } from "../vegetation.js";
import { plant, barkMaterial } from "../trees.js";
import { quality } from "../../render/quality.js";
import { lineDist, stripPolygon, smoothLine, scatter, logGeo, rocks } from "./common.js";

export const info = {
  id: "jungle",
  name: "Rainforest valley",
  note: "Simulated environment: fictional location, not a real site",
  summary: "Steep forested ridges, a rocky stream with a footbridge, dense layered vegetation and a field-training camp in a clearing.",
  climate: "Humid tropical: 18-27 °C, frequent mist and rain",
  size: "About 500 x 500 m explorable",
  features: ["Stream (level changes with rain)", "Footbridge", "Field-training camp", "Dense forest and undergrowth", "Mossy boulders and fallen logs"],
  stages: 6,
};

// ----- Layout (metres)
const STREAM = smoothLine([[-320, -210], [-220, -120], [-140, -95], [-70, -30], [-15, 8], [45, 30], [100, 85], [170, 115], [320, 175]], 2);
const CAMP = { x: 40, z: -55, r: 26, h: 2.4 };
const PATHS = [
  { id: "camp-path", width: 2.2, surface: "path", pts: smoothLine([[40, -30], [22, -10], [6, 4], [0, 14], [-6, 26], [-30, 60], [-45, 110], [-40, 170]], 1) },
  { id: "ridge-path", width: 1.8, surface: "path", pts: smoothLine([[62, -60], [110, -80], [160, -120], [200, -170]], 1) },
  { id: "stream-path", width: 1.6, surface: "path", pts: smoothLine([[18, -38], [-20, -40], [-70, -60], [-120, -110]], 1) },
];
const BRIDGE = { x: 0, z: 14 };   // where the camp path crosses the stream

const streamDist = (x, z) => lineDist(x, z, STREAM);
const campDist = (x, z) => Math.hypot(x - CAMP.x, z - CAMP.z);
const paths = new RoadNetwork(PATHS);

// ----- Height field: ridged hills, a valley carved by the stream, a flat clearing for the camp
function ridges(x, z) {
  const n = fbm(x * .0055 + 12, z * .0055 - 4, 5), r = 1 - Math.abs(2 * fbm(x * .011 - 7, z * .011 + 2, 4) - 1);
  return n * 95 + r * r * 32;
}
export function height(x, z) {
  const d = streamDist(x, z);
  let h = 1.3 + smoothstep(6, 22, d) * 1.6 + (fbm(x * .03, z * .03, 3) - .5) * 2.2;
  h += smoothstep(18, 170, d) * ridges(x, z) * (.2 + .8 * smoothstep(CAMP.r, CAMP.r + 140, campDist(x, z)));   // gentler slopes around the camp
  if (d < 8) h = THREE.MathUtils.lerp(-1.5 + (fbm(x * .2, z * .2, 2) - .5) * .5, h, smoothstep(2.5, 8, d));   // stream bed
  const m = 1 - smoothstep(CAMP.r, CAMP.r + 16, campDist(x, z));
  h = THREE.MathUtils.lerp(h, CAMP.h, m);
  return paths.cut(h, x, z, .18, smoothstep);
}

const slopeAt = (x, z) => Math.hypot(height(x + 1, z) - height(x - 1, z), height(x, z + 1) - height(x, z - 1)) / 2;
// Splat weights: [mud and stream banks, packed earth paths, moss, rock]
function splat(x, z, h, slope) {
  const d = streamDist(x, z), pd = paths.dist(x, z);
  const mud = 1 - smoothstep(5, 11, d), path = 1 - smoothstep(-.3, 1.2, pd);
  const camp = 1 - smoothstep(CAMP.r - 6, CAMP.r, campDist(x, z));
  const moss = smoothstep(.55, .7, fbm(x * .04 + 3, z * .04, 2)) * (1 - mud);
  return [mud, Math.max(path, camp * .8), moss, smoothstep(.55, .85, slope) * (1 - path)];
}

function surface(x, z) {
  if (paths.dist(x, z) < 0) return "path";
  if (campDist(x, z) < CAMP.r - 4) return "soil";
  if (streamDist(x, z) < 9) return "mud";
  if (slopeAt(x, z) > .75) return "rock";
  return "forest_floor";
}

export const profile = {
  lighting: { turbidity: 7, rayleigh: 1.8, mie: .009, fogScale: .42, fogTint: 0x8fa08a, groundDay: 0x2f3a22 },
  ambience: "jungle",
  weather: ["clear", "overcast", "mist", "rain", "storm"],
  climate: { tempDay: 27, tempNight: 18, humidity: .9, surface: "forest_floor" },
  nav: { bounds: { x0: -250, z0: -250, x1: 250, z1: 250 }, cell: 2, maxSlope: .7, radius: .4 },
};
export const spawn = [40, -34];

const PALETTE = [
  { a: 0x76603e, b: 0x5a6a34, scale: .12, tex: "forest_leaves_03", texMetres: 3, detail: .6 }, // leaf litter and low herbs
  { a: 0x4a3626, b: 0x5a4430, scale: .2, tex: "brown_mud_leaves_01", texMetres: 3 },       // mud with fallen leaves
  { a: 0x8a6244, b: 0x9a7050, scale: .3, tex: "red_laterite_soil_stones", texMetres: 2.5 },// packed-earth path
  { a: 0x3f6a26, b: 0x527a30, scale: .15, tex: "leafy_grass", texMetres: 2 },              // moss
  { a: 0x7a7a70, b: 0x8a8678, scale: .2, tex: "rocky_terrain_02", texMetres: 3 },          // rock
];

export function* build(ctx) {
  const t0 = performance.now(), rnd = rng(707), group = new THREE.Group(), col = ctx.colliders, stats = {};
  group.name = "env-jungle";
  ctx.setHeight(height); ctx.setSurface(surface); ctx.roads(paths);
  ctx.zone({ id: "camp", kind: "training", label: "Field-training camp (fictional)", shape: { type: "circle", x: CAMP.x, z: CAMP.z, r: CAMP.r } });
  ctx.zone({ id: "stream-banks", kind: "water", label: "Stream banks (slippery, rising water after rain)", shape: { type: "poly", pts: stripPolygon(STREAM, 10) }, props: { mudOnRain: true } });
  ctx.zone({ id: "valley", kind: "area", label: "Valley floor", shape: { type: "rect", x0: -250, z0: -250, x1: 250, z1: 250 } });
  // the stream: water level 0 (bed about -1.5 m); flooding raises it up to +2.5 m over the banks
  ctx.water({ id: "stream", label: "Valley stream", shape: { type: "poly", pts: stripPolygon(STREAM, 6.5, t => .8 + .5 * noise(t * 9, 3)) }, level: -.3, min: -1.2, max: 2.5, runoff: { k: .08, tau: 7200, bank: 1.5 } });
  yield "Terrain";

  // ----- Footbridge over the stream (walkable deck, rails as obstacles)
  const mats = allMaterials(), b = new Builder(mats);
  const seg = STREAM.reduce((best, p, i) => i && Math.hypot(p[0] - BRIDGE.x, p[1] - BRIDGE.z) < best.d ? { d: Math.hypot(p[0] - BRIDGE.x, p[1] - BRIDGE.z), i } : best, { d: 1e9, i: 1 });
  const [sx, sz] = STREAM[seg.i - 1], [ex, ez] = STREAM[Math.min(STREAM.length - 1, seg.i + 1)], across = Math.atan2(ex - sx, ez - sz);
  const bridge = place(BRIDGE.x, 0, BRIDGE.z, across), deckY = 1.6, span = 16;
  b.add("wood", boxGeo(span, .12, 2), at(bridge, 0, deckY, 0));
  for (const s of [-1, 1]) {
    b.add("wood", boxGeo(span, .08, .08), at(bridge, 0, deckY + .95, s * .95));
    for (let k = -span / 2; k <= span / 2; k += 2) b.add("wood", boxGeo(.1, .95, .1), at(bridge, k, deckY + .47, s * .95));
    for (const e of [-span / 2 + 1, span / 2 - 1]) b.add("wood", boxGeo(.3, 3.2, .3), at(bridge, e, deckY - 1.6, s * .9));
  }
  const bridgeHeight = (x, z) => {   // the deck is walkable: height follows the deck over the water
    const dx = x - BRIDGE.x, dz = z - BRIDGE.z, lx = dx * Math.cos(across) - dz * Math.sin(across), lz = dx * Math.sin(across) + dz * Math.cos(across);
    return Math.abs(lx) < span / 2 && Math.abs(lz) < 1 ? deckY + .06 : null;
  };
  ctx.setHeight((x, z) => { const bh = bridgeHeight(x, z); return bh === null ? height(x, z) : Math.max(bh, height(x, z)); });
  ctx.setSurface((x, z) => bridgeHeight(x, z) === null ? surface(x, z) : "timber");
  ctx.interaction({ id: "stream-gauge", kind: "gauge", label: "Stream level gauge", x: BRIDGE.x + 3, z: BRIDGE.z - 3, radius: 1.6,
    prompt: "Read the stream level", use: env => ({ message: "Stream level " + env.waters.get("stream").level.toFixed(2) + " m (bank top about +1.5 m)" }) });
  ctx.sound({ id: "stream-bridge", kind: "stream", x: BRIDGE.x, z: BRIDGE.z, radius: 45, volume: 1 });
  for (let i = 3; i < STREAM.length; i += 7) ctx.sound({ id: "stream-" + i, kind: "stream", x: STREAM[i][0], z: STREAM[i][1], radius: 35, volume: .7 });
  yield "Bridge and paths";

  // ----- Field-training camp: timber hut with an open interior, a store hut, a shade shelter, water point
  const hut = place(CAMP.x + 8, CAMP.h, CAMP.z - 8, .2);
  const h1 = shell(b, hut, { w: 7, d: 5, storeys: 1, sh: 2.6, wallKey: "wood", floorKey: "wood", roof: "none",
    front: [{ at: 3.5, w: 1, h: 2.1, leaf: true }, { at: 1.4, w: .9, h: .8, sill: 1 }, { at: 5.6, w: .9, h: .8, sill: 1 }],
    partitions: [{ ax: 1, az: -2.5, bx: 1, bz: 2.5, door: 3.2 }] });
  gableRoof(b, hut, 7, 5, 2.75, .45, "ironRust");
  for (const s of [1, -1]) b.add("wood", gable(5, 2.5 * Math.tan(.45)), at(hut, s * 3.5, 2.75, 0, 0, s * Math.PI / 2, 0));
  addWalls(col, h1.walls);
  const store = place(CAMP.x - 12, CAMP.h, CAMP.z - 6, -.3);
  const h2 = shell(b, store, { w: 4, d: 3.5, sh: 2.4, wallKey: "wood", floorKey: "wood", roof: "none", front: [{ at: 2, w: 1, h: 2, leaf: true }] });
  gableRoof(b, store, 4, 3.5, 2.55, .4, "ironGalv");
  addWalls(col, h2.walls);
  const shade = place(CAMP.x - 2, CAMP.h, CAMP.z + 8, 0);
  for (const [px, pz] of [[-4, -3], [4, -3], [-4, 3], [4, 3]]) { b.add("wood", boxGeo(.16, 2.6, .16), at(shade, px, 1.3, pz)); const [wx, wz] = [CAMP.x - 2 + px, CAMP.z + 8 + pz]; col.circle(wx, wz, .15, "post"); }
  b.add("canvas", boxGeo(9, .04, 7), at(shade, 0, 2.7, 0, .06, 0, 0), 0x55603a);
  b.add("wood", boxGeo(5, .08, 1), at(shade, 0, .75, 0)); b.add("wood", boxGeo(.1, .75, .1), at(shade, -2.3, .37, 0)); b.add("wood", boxGeo(.1, .75, .1), at(shade, 2.3, .37, 0));
  b.add("tank", new THREE.CylinderGeometry(.6, .6, 1.5, 12), at(place(CAMP.x + 16, CAMP.h, CAMP.z + 4), 0, .75, 0)); col.circle(CAMP.x + 16, CAMP.z + 4, .7, "tank");
  ctx.interaction({ id: "camp-water", kind: "water_point", label: "Camp water tank", x: CAMP.x + 16, z: CAMP.z + 4, radius: 1.6, prompt: "Open or close the tap", states: ["closed", "open"] });
  ctx.interaction({ id: "camp-board", kind: "notice_board", label: "Camp briefing board", x: CAMP.x + 4, z: CAMP.z + 2, radius: 1.4, prompt: "Read today's training programme (fictional)" });
  ctx.interaction({ id: "hut-door", kind: "door", label: "Instruction hut", x: h1.doors[0][0], z: h1.doors[0][1], radius: 1.2, prompt: "Open or close the door", states: ["open", "closed"] });
  b.add("wood", boxGeo(1.6, 1.8, .08), at(place(CAMP.x + 4, CAMP.h, CAMP.z + 2), 0, 1.4, 0)); b.add("wood", boxGeo(.1, 1.2, .1), at(place(CAMP.x + 4, CAMP.h, CAMP.z + 2), 0, .5, 0));
  ctx.lamp({ id: "camp-lamp", kind: "camp", x: CAMP.x - 2, y: CAMP.h + 2.4, z: CAMP.z + 8, range: 12 });
  ctx.lamp({ id: "hut-lamp", kind: "building", x: CAMP.x + 8, y: CAMP.h + 2.2, z: CAMP.z - 8, range: 8 });
  yield "Camp";

  // ----- Forest types (Part D): the valley holds five kinds of tropical forest, each with its own species mix.
  //   lowland rainforest (valley floor and lower slopes): emergent giants, mid canopy, strangler figs, palms, lianas
  //   montane cloud forest (high ridges): mossy podocarp conifers hung with beard moss, tree ferns
  //   bamboo forest (patches on the slopes): dense clumps of bamboo
  //   swamp forest (low ground along the stream): stilt-root trees, raffia palms, giant herbs
  //   regrowth (around the camp clearing): palms, tree ferns, young canopy trees, flowering shrubs
  // Density follows the quality tier: Low keeps the frame budget on integrated graphics, Medium and High are denser.
  const B = { x0: -260, z0: -260, x1: 260, z1: 260 };
  const open = (x, z, clear = 2) => paths.dist(x, z) > clear && streamDist(x, z) > 7.5 && campDist(x, z) > CAMP.r + 2;
  const hs = [];
  for (let x = -250; x <= 250; x += 10) for (let z = -250; z <= 250; z += 10) hs.push(height(x, z));
  hs.sort((a, b) => a - b);
  const CLOUD_H = hs[Math.floor(hs.length * .78)];   // the highest fifth of the valley is cloud forest
  const forestType = (x, z) => {
    if (height(x, z) > CLOUD_H) return "cloud";
    if (streamDist(x, z) < 30 && height(x, z) < 5) return "swamp";
    if (campDist(x, z) < CAMP.r + 40) return "regrowth";
    if (fbm(x * .007 + 40, z * .007 - 9, 2) > .6) return "bamboo";
    return "lowland";
  };
  ctx.zone({ id: "forest-types", kind: "area", label: "Forest types: lowland rainforest, cloud forest, bamboo, swamp forest, regrowth", shape: { type: "rect", x0: -250, z0: -250, x1: 250, z1: 250 }, props: { types: ["lowland", "cloud", "bamboo", "swamp", "regrowth"] } });
  group.userData.forestType = forestType;   // which forest type a point is in (for scenarios and tests)
  const D = { low: .5, medium: 1, high: 1.35 }[quality.tier] ?? .5, rich = quality.tier !== "low";
  const n = k => Math.round(k * D);
  const inType = (types, clear = 3, maxSlope = 1.1) => (x, z) => open(x, z, clear) && slopeAt(x, z) < maxSlope && types.includes(forestType(x, z));
  const S = {
    giant: scatter(rnd, n(300), B, inType(["lowland"], 4, .9), 15),
    canopy: scatter(rnd, n(1000), B, inType(["lowland", "regrowth", "swamp"]), 6),
    fig: scatter(rnd, n(50), B, inType(["lowland"], 4, .8), 30),
    palm: scatter(rnd, n(320), B, inType(["lowland", "regrowth", "swamp"], 2), 7),
    treeFern: scatter(rnd, n(650), B, (x, z) => open(x, z, 1.5) && (forestType(x, z) === "cloud" || noise(x * .03, z * .03) > .35), 3),
    bamboo: scatter(rnd, n(260), B, inType(["bamboo"], 3, 1.2), 4.5),
    stilt: scatter(rnd, n(170), B, inType(["swamp"], 3), 6),
    conifer: scatter(rnd, n(420), B, inType(["cloud"], 3, 1.3), 7),
  };
  if (rich) Object.assign(S, {
    giantHerb: scatter(rnd, n(900), { x0: -160, z0: -160, x1: 160, z1: 160 }, (x, z) => open(x, z, 1.2) && forestType(x, z) !== "cloud", 2.5),
    flowers: scatter(rnd, n(450), { x0: -130, z0: -130, x1: 130, z1: 130 }, (x, z) => open(x, z, 1) && ["regrowth", "lowland"].includes(forestType(x, z)), 2),
  });
  const shrubs = scatter(rnd, n(1600), { x0: -180, z0: -180, x1: 180, z1: 180 }, (x, z) => open(x, z, 1.2), 2.2);
  const ground = scatter(rnd, rich ? 6000 : 3500, { x0: -140, z0: -140, x1: 140, z1: 140 }, (x, z) => paths.dist(x, z) > .6 && streamDist(x, z) > 6 && campDist(x, z) > CAMP.r - 4);
  const logs = scatter(rnd, 90, { x0: -200, z0: -200, x1: 200, z1: 200 }, (x, z) => open(x, z, 3) && slopeAt(x, z) < .4, 8);
  const boulders = scatter(rnd, 260, B, (x, z) => paths.dist(x, z) > 1.5 && campDist(x, z) > CAMP.r + 2, 5).map(([x, z]) => [x, z, streamDist(x, z) < 14 ? .6 + rnd() * 1.4 : .4 + rnd() * 2.2]);
  yield "Forest layout";

  const CELL = 260;   // big cells: fewer draw calls (the camera sees most of the valley at once anyway)
  const darkBark = barkMaterial("moss_wood", 0x9a9480, 0x3e3024);
  const midMat = leafMaterial(foliageTex(37, ["#2f6a22", "#3d7a2b", "#24561a", "#4f8a33"], false), .012);
  const opts = (scale, extra = {}) => ({ scale, col, cell: CELL * 2, shadowCell: 120, ...extra });
  const SCALE = { giant: [.8, 1.2], canopy: [.75, 1.3], fig: [.85, 1.15], palm: [.7, 1.25], treeFern: [.5, 1.1], bamboo: [.75, 1.15], stilt: [.8, 1.2], conifer: [.7, 1.25], giantHerb: [.8, 1.4], flowers: [.8, 1.3] };
  const BIG = ["giant", "canopy", "fig"];   // on Low only the big canopy trees cast shadows (triangle budget)
  for (const [name, pts] of Object.entries(S)) { group.add(plant(name, pts, height, rnd, opts(SCALE[name], { shadows: rich || BIG.includes(name) }))); stats[name] = pts.length; }
  // hanging plants: lianas from lowland canopy trees, beard moss from cloud-forest conifers (Medium/High)
  if (rich) {
    const pick = (list, k, y0, y1) => list.filter(() => rnd() < k).map(([x, z]) => [x + (rnd() - .5) * 2, z + (rnd() - .5) * 2, y0 + rnd() * (y1 - y0)]);
    const hang = (name, list) => {   // y: height above the ground where the plant hangs from
      const up = new Map(list.map(([x, z, y]) => [x + "," + z, y]));
      return plant(name, list.map(([x, z]) => [x, z]), (x, z) => height(x, z) + up.get(x + "," + z), rnd, { scale: [.7, 1.2], cell: CELL * 2, sink: 0 });
    };
    const lianas = pick(S.canopy, .3, 9, 13), moss = pick(S.conifer, .8, 6, 12);
    group.add(hang("liana", lianas), hang("beardMoss", moss));
    stats.lianas = lianas.length; stats.beardMoss = moss.length;
  }
  // shrubs (no shadows)
  const shrubCards = crossedCards(5, 1.6, rnd, .5, .3, .9);
  group.add(instanced(shrubCards, midMat, shrubs.map(([x, z]) => mtx(x, height(x, z) - .1, z, rnd() * 7, .7 + rnd() * .9, .6 + rnd() * .8, .7 + rnd() * .9)), false, CELL));
  // ground ferns and herbs (no shadows)
  const tuft = mergeGeometries([0, 1, 2].map(i => { const g = new THREE.PlaneGeometry(1.1, .6); g.translate(0, .3, 0); g.rotateY(i * Math.PI / 3); return g; }));
  group.add(instanced(tuft, leafMaterial(tuftTex(["#2f5a1e", "#3f6f28", "#4f7a2e", "#26481a"], 17), .12), ground.map(([x, z]) => mtx(x, height(x, z), z, rnd() * 7, .7 + rnd() * .8)), false, CELL));
  // fallen logs (obstacles, mossy bark) and boulders (mossy near the stream)
  group.add(instanced(logGeo(), darkBark, logs.map(([x, z]) => { const L = 4 + rnd() * 6, r = rnd() * Math.PI; for (let k = -L / 2; k <= L / 2; k += 1) col.circle(x + Math.cos(r) * k, z - Math.sin(r) * k, .35, "log"); return mtx(x, height(x, z), z, r, 1, 1, 1).multiply(new THREE.Matrix4().makeScale(L, 1, 1)); }), true, CELL));
  group.add(rocks(boulders, height, new THREE.MeshStandardMaterial({ color: 0x5e6656, roughness: .95, flatShading: true }), col, { cell: CELL, rnd }));
  Object.assign(stats, { shrubs: shrubs.length, groundPlants: ground.length, logs: logs.length, boulders: boulders.length, forestTypes: 5 });
  yield "Vegetation";

  // People: trainees walking the paths and working at the camp (outside the stream banks)
  group.userData.life = {
    routes: paths.routes((x, z) => streamDist(x, z) > 6, { minLen: 12, edge: .5 }),
    chats: [[CAMP.x - 2, CAMP.z + 6, 0], [CAMP.x + 4, CAMP.z + 4, 2]],
    work: [[CAMP.x - 9, CAMP.z - 2, 1], [CAMP.x + 13, CAMP.z + 2, 3]],
  };
  group.userData.height = height;

  const terrain = buildTerrain({ height, splat, center: [0, 0], palette: PALETTE, extent: 1300, fine: 3, fineHalf: 160 });
  terrain.name = "terrain";
  group.add(terrain, b.finish());
  group.userData.stats = { ...stats, buildings: b.count, terrain: terrain.userData.stats, buildMs: Math.round(performance.now() - t0) };
  yield "Terrain mesh";
  return group;
}
