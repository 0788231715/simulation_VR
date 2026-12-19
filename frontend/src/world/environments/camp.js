// SIMULATED ENVIRONMENT: military training camp (fictional; generic layout, not a copy of any real installation).
// A fenced camp on a gentle plateau: a main gate with a guard room, a parade ground with a flagpole, rows of barrack
// blocks, a dining hall, the headquarters, a medical centre, a stores and armoury block (inert training equipment),
// a classroom block, a motor pool with a vehicle hardstanding and workshop, a sports field, an obstacle course and a
// fitness track round the camp, a water tower, a generator house and a helicopter pad outside the fence.
// This is where soldier daily life happens (Part B §4: reveille, physical training, meals, training, duties,
// rest): the characters follow their daily schedules — or their personnel records when linked (gap 2).
import * as THREE from "three";
import { fbm, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, place, at, gableRoof, gable } from "../buildings.js";
import { allMaterials, boxGeo } from "../materials.js";
import { RoadNetwork } from "../roads.js";
import { instanced, mtx, crossedCards, leafMaterial, foliageTex, tuftTex, buildVegetation } from "../vegetation.js";
import { scatter, smoothLine } from "./common.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { quality } from "../../render/quality.js";

export const info = {
  id: "camp",
  name: "Military training camp",
  note: "Simulated environment: fictional location, generic layout",
  summary: "A fenced training camp: main gate and guard room, parade ground, barrack blocks, dining hall, headquarters, medical centre, stores, classrooms, motor pool and workshop, sports field, obstacle course and a fitness track. Soldier daily life from reveille to lights out.",
  climate: "Tropical highland plateau: 13-26 °C",
  size: "About 420 x 360 m inside the fence, 600 m explorable",
  features: ["Parade ground and flagpole", "Barrack blocks and dining hall", "Headquarters, medical centre, stores and classrooms", "Motor pool with workshop and vehicle park", "Sports field, obstacle course and fitness track", "Helicopter pad outside the fence"],
  stages: 5,
};

// ----- Layout (metres): the camp is a rectangle; the main gate faces south (+z)
const FENCE = { x0: -210, z0: -180, x1: 210, z1: 180 };
const GATE = { x: 0, z: 180 };
const PARADE = { x: 0, z: 40, w: 90, d: 60 };
const POOL = { x0: 120, z0: 60, x1: 195, z1: 160 };          // motor pool hardstanding
const FIELD = { x: -120, z: 100, w: 100, d: 64 };            // sports field
const OBST = { x0: -195, z0: -160, x1: -100, z1: -110 };     // obstacle course
const PAD = { x: 0, z: 250, r: 13 };
const ROADS = [
  { id: "gate-road", width: 7, surface: "asphalt", pts: [[0, 300], [0, 180], [0, 80]] },
  { id: "ring-road", width: 6, surface: "asphalt", pts: smoothLine([[-160, 150], [-160, -130], [160, -130], [160, 150], [-160, 150]], 0) },
  { id: "cross-road", width: 6, surface: "asphalt", pts: [[-160, 0], [-55, 0], [55, 0], [160, 0]] },
  { id: "pool-road", width: 6, surface: "asphalt", pts: [[160, 110], [125, 110]] },
  { id: "pad-road", width: 4, surface: "gravel", pts: [[0, 236], [0, 220]] },
  { id: "fitness-track", width: 2.4, surface: "path", pts: smoothLine([[-195, 170], [195, 170], [195, -170], [-195, -170], [-195, 170]], 0) },
];
const roads = new RoadNetwork(ROADS);
const inside = (x, z, m = 0) => x > FENCE.x0 + m && x < FENCE.x1 - m && z > FENCE.z0 + m && z < FENCE.z1 - m;
// building footprints [x, z, w, d, kind, label]
const BUILDINGS = [
  ...[-1, 1].flatMap(s => [0, 1, 2].map(i => [s * 100, -100 + i * 32, 40, 12, "barracks", "Barrack block"])),
  [0, -60, 46, 16, "dining", "Dining hall"], [0, -100, 30, 14, "hq", "Headquarters"], [-60, -20, 26, 12, "medical", "Medical centre"],
  [62, -22, 30, 12, "stores", "Stores and armoury (inert training equipment)"], [-60, 120, 30, 10, "classroom", "Classroom block"],
  [170, 40, 26, 14, "workshop", "Vehicle workshop"], [16, 168, 8, 6, "guard", "Guard room"], [-150, -40, 10, 8, "generator", "Generator house"],
];

export function height(x, z) {
  let h = (fbm(x * .004 + 4, z * .004, 4) - .5) * 10 + (fbm(x * .03, z * .03, 2) - .5) * .8;
  h += smoothstep(300, 650, Math.hypot(x, z)) * fbm(x * .003, z * .003 + 5, 4) * 120;   // hills round the plateau
  const m = inside(x, z, -25) ? 1 : 1 - smoothstep(0, 30, Math.max(FENCE.x0 - x, x - FENCE.x1, FENCE.z0 - z, z - FENCE.z1, 0));
  h = THREE.MathUtils.lerp(h, 2 + (x * .004) + (fbm(x * .01, z * .01, 2) - .5) * 1.2, m);   // the camp sits on levelled ground
  h = THREE.MathUtils.lerp(h, 2, 1 - smoothstep(PAD.r, PAD.r + 14, Math.hypot(x - PAD.x, z - PAD.z)));
  return roads.cut(h, x, z, .12, smoothstep);
}
const inRect = (x, z, r, m = 0) => x > r.x - r.w / 2 - m && x < r.x + r.w / 2 + m && z > r.z - r.d / 2 - m && z < r.z + r.d / 2 + m;
const inBox = (x, z, r, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
function splat(x, z) {
  const road = 1 - smoothstep(-.5, 1.5, roads.dist(x, z));
  const hard = inRect(x, z, PARADE) || inBox(x, z, POOL) ? 1 : 0;
  const bare = Math.max(inBox(x, z, OBST) ? .8 : 0, BUILDINGS.some(([bx, bz, w, d]) => Math.abs(x - bx) < w / 2 + 3 && Math.abs(z - bz) < d / 2 + 3) ? .7 : 0);
  const mown = inRect(x, z, FIELD) ? .9 : inside(x, z) ? .4 : 0;
  return [mown * Math.max(0, 1 - road - hard), bare * (1 - road), Math.max(hard, road), 0];
}
function surface(x, z) {
  const r = roads.at(x, z); if (r) return r.surface;
  if (inRect(x, z, PARADE)) return "concrete";
  if (inBox(x, z, POOL)) return "concrete";
  if (Math.hypot(x - PAD.x, z - PAD.z) < PAD.r) return "concrete";
  if (inBox(x, z, OBST)) return "soil";
  return "grass";
}

export const profile = {
  lighting: { turbidity: 4, rayleigh: 1.4, mie: .006, fogScale: 1, fogTint: null, groundDay: 0x6a6040 },
  ambience: "camp",
  weather: ["clear", "overcast", "mist", "rain", "storm"],
  climate: { tempDay: 26, tempNight: 13, humidity: .6, surface: "grass" },
  nav: { bounds: { x0: -260, z0: -230, x1: 260, z1: 300 }, cell: 2.5, maxSlope: .6, radius: .4 },
};
export const spawn = [10, 150];

const PALETTE = [
  { a: 0x6e8a3a, b: 0x627e34, scale: .1, tex: "leafy_grass", texMetres: 3, detail: .35 },             // grass
  { a: 0x7a9a42, b: 0x6e8e3c, scale: .08, tex: "leafy_grass", texMetres: 2, detail: .3 },              // mown grass (field)
  { a: 0x8a5a38, b: 0x9a6a44, scale: .3, tex: "red_laterite_soil_stones", texMetres: 2.5, detail: .5 }, // bare earth round buildings
  { a: 0x9a968c, b: 0x8e8a80, scale: .4, tex: "rocky_terrain_02", texMetres: 4, detail: .2 },          // concrete (parade, hardstanding)
  { a: 0x8a7e6e, b: 0x7a7060, scale: .2, tex: "rocky_terrain_02", texMetres: 3 },
];

export function* build(ctx) {
  const t0 = performance.now(), rnd = rng(7701), group = new THREE.Group(), col = ctx.colliders, b = new Builder(allMaterials()), stats = {};
  group.name = "env-camp";
  ctx.setHeight(height); ctx.setSurface(surface); ctx.roads(roads);
  ctx.zone({ id: "camp", kind: "facility", label: "Training camp (fictional)", shape: { type: "rect", ...FENCE }, props: { facility: "base" } });
  ctx.zone({ id: "parade", kind: "training", label: "Parade ground", shape: { type: "rect", x0: PARADE.x - PARADE.w / 2, z0: PARADE.z - PARADE.d / 2, x1: PARADE.x + PARADE.w / 2, z1: PARADE.z + PARADE.d / 2 } });
  ctx.zone({ id: "motor-pool", kind: "facility", label: "Motor pool and vehicle park", shape: { type: "rect", ...POOL }, props: { facility: "vehicles" } });
  ctx.zone({ id: "sports", kind: "training", label: "Sports field", shape: { type: "rect", x0: FIELD.x - FIELD.w / 2, z0: FIELD.z - FIELD.d / 2, x1: FIELD.x + FIELD.w / 2, z1: FIELD.z + FIELD.d / 2 } });
  ctx.zone({ id: "obstacle", kind: "training", label: "Obstacle course", shape: { type: "rect", ...OBST } });
  ctx.zone({ id: "helipad", kind: "landing_zone", label: "Helicopter pad (keep clear)", shape: { type: "circle", x: PAD.x, z: PAD.z, r: PAD.r } });
  yield "Terrain";

  // ----- Buildings
  const facility = { barracks: "settlement", dining: "dining", hq: "office", medical: "medical", stores: "work", classroom: "training", workshop: "work", guard: "work", generator: "work" };
  const COLORS = { barracks: 0xe6dcc4, dining: 0xe8d8b4, hq: 0xf0ece0, medical: 0xf4f4ee, stores: 0xd8ccb0, classroom: 0xe6dcc4, workshop: 0xc8c0aa, guard: 0xf0ece0, generator: 0xc8c0aa };
  BUILDINGS.forEach(([x, z, w, d, kind, label], i) => {
    const y = height(x, z), base = place(x, y, z, 0), h = kind === "workshop" ? 5 : 3.2;
    b.add("stone", boxGeo(w + .4, 1.2, d + .4), at(base, 0, -.4, 0));
    b.add("plaster", boxGeo(w, h, d), at(base, 0, .2 + h / 2, 0), COLORS[kind]);
    b.add("paint", boxGeo(w + .02, .6, d + .02), at(base, 0, .5, 0), 0x4b5a32);          // painted lower band
    const rise = gableRoof(b, base, w, d, .2 + h, .26, kind === "dining" || kind === "hq" ? "ironGalv" : "ironRust");
    for (const s of [1, -1]) b.add("plaster", gable(d, rise), at(base, s * w / 2, .2 + h, 0, 0, s * Math.PI / 2, 0), COLORS[kind]);
    for (const s of [1, -1]) { b.add("wood", boxGeo(1.3, 2.2, .08), at(base, 0, 1.3, s * (d / 2 + .02))); for (let k = 1; k < Math.floor(w / 3.5); k++) b.add("dark", boxGeo(1.1, .9, .06), at(base, -w / 2 + k * 3.5, 1.9, s * (d / 2 + .02))); }
    col.box(x, z, w + .4, d + .4, 0, "building");
    ctx.zone({ id: kind + "-" + i, kind: "facility", label, shape: { type: "rect", x0: x - w / 2 - 3, z0: z - d / 2 - 3, x1: x + w / 2 + 3, z1: z + d / 2 + 3 }, props: { facility: facility[kind] } });
    ctx.lamp({ kind: "building", x, y: 3.2, z: z + d / 2 + 1, range: 12 });
    b.count++;
  });
  const med = BUILDINGS.find(B => B[4] === "medical");
  b.add("paint", boxGeo(1.2, .36, .03), at(place(med[0], height(med[0], med[1]), med[1] + med[3] / 2 + .05), 0, 3, 0), 0x2f8f3e);
  b.add("paint", boxGeo(.36, 1.2, .03), at(place(med[0], height(med[0], med[1]), med[1] + med[3] / 2 + .05), 0, 3, 0), 0x2f8f3e);   // green cross (not the protected emblem)
  ctx.interaction({ id: "med-centre", kind: "medical", label: "Medical centre", x: med[0], z: med[1] + med[3] / 2 + 2, radius: 1.8, prompt: "Sick parade times: 07:00 and 16:00 (training content)" });
  ctx.interaction({ id: "dining-menu", kind: "notice_board", label: "Dining hall menu", x: 0, z: -60 + 8 + 2, radius: 1.6, prompt: "Breakfast 06:30, lunch 12:00, dinner 18:30 (training content)" });
  ctx.interaction({ id: "hq-orders", kind: "notice_board", label: "Daily orders board", x: 0, z: -100 + 7 + 2, radius: 1.6, prompt: "Read today's routine: reveille 05:30, PT 05:45, training 07:30, duties, lights out 22:00 (fictional)" });
  ctx.interaction({ id: "stores-hatch", kind: "notice_board", label: "Stores issue hatch", x: 62, z: -22 + 6 + 2, radius: 1.6, prompt: "Equipment is signed out and back in here (training content)" });
  // fence with posts, main gate barrier and a guard post
  const fence = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 4), rot = Math.atan2(-(bz - az), bx - ax); for (let i = 0; i <= n; i++) { const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; b.add("metal", boxGeo(.08, 2.4, .08), at(place(x, height(x, z), z), 0, 1.2, 0)); } const cx = (ax + bx) / 2, cz = (az + bz) / 2; b.add("metal", boxGeo(L, 2, .02), at(place(cx, height(cx, cz), cz, rot), 0, 1.2, 0)); col.box(cx, cz, L, .3, rot, "wall"); };
  fence(FENCE.x0, FENCE.z0, FENCE.x1, FENCE.z0); fence(FENCE.x0, FENCE.z0, FENCE.x0, FENCE.z1); fence(FENCE.x1, FENCE.z0, FENCE.x1, FENCE.z1);
  fence(FENCE.x0, FENCE.z1, -6, FENCE.z1); fence(6, FENCE.z1, FENCE.x1, FENCE.z1);
  b.add("paintMetal", boxGeo(10, .14, .14), at(place(0, height(0, 182), 182), 0, 1.05, 0), 0xd8c020);
  ctx.interaction({ id: "main-gate", kind: "gate", label: "Main gate barrier", x: -6, z: 184, radius: 2, prompt: "Raise or lower the barrier", states: ["lowered", "raised"] });
  // parade ground, flagpole, saluting dais
  b.add("concrete", boxGeo(PARADE.w, .1, PARADE.d), at(place(PARADE.x, height(PARADE.x, PARADE.z), PARADE.z), 0, .05, 0), 0xa8a49a);
  b.add("metal", new THREE.CylinderGeometry(.06, .09, 12, 6), at(place(0, height(0, 6), 6), 0, 6, 0)); col.circle(0, 6, .2, "post");
  b.add("paint", boxGeo(1.6, 1, .02), at(place(0, height(0, 6), 6), .82, 11.3, 0), 0x2f6f9f);
  b.add("concrete", boxGeo(8, .6, 3), at(place(0, height(0, 12), 12), 0, .3, 0), 0xb8b4a8); col.box(0, 12, 8, 3, 0, "wall");
  // motor pool: bay lines and a fuel point
  for (let i = 0; i <= 8; i++) b.add("paint", boxGeo(.15, .02, 10), at(place(POOL.x0 + 5 + i * 8, height(POOL.x0 + 5 + i * 8, POOL.z0 + 10) + .03, POOL.z0 + 10), 0, 0, 0), 0xd8d0b0);
  b.add("tank", new THREE.CylinderGeometry(1.4, 1.4, 5, 12).rotateZ(Math.PI / 2), at(place(POOL.x1 - 8, height(POOL.x1 - 8, POOL.z1 - 8), POOL.z1 - 8), 0, 1.6, 0)); col.box(POOL.x1 - 8, POOL.z1 - 8, 5, 2.8, 0, "tank");
  ctx.interaction({ id: "fuel-point", kind: "gauge", label: "Fuel point", x: POOL.x1 - 8, z: POOL.z1 - 5, radius: 1.8, prompt: "No smoking, engines off. Read the tank gauge: 64% (training content)" });
  // sports field goals, obstacle course (logs, walls, a net frame, balance beam)
  for (const s of [-1, 1]) { const gx = FIELD.x + s * FIELD.w / 2, y = height(gx, FIELD.z); for (const dz of [-3.6, 3.6]) b.add("paint", boxGeo(.12, 2.4, .12), at(place(gx, y, FIELD.z + dz), 0, 1.2, 0), 0xf0f0e8); b.add("paint", boxGeo(.12, .12, 7.3), at(place(gx, y, FIELD.z), 0, 2.4, 0), 0xf0f0e8); }
  const OB = [["wall", 0, 2], ["logs", 1, 1], ["beam", 2, .6], ["frame", 3, 4], ["wall", 4, 2.5], ["logs", 5, 1]];
  OB.forEach(([k, i, h]) => {
    const x = OBST.x0 + 10 + i * 14, z = (OBST.z0 + OBST.z1) / 2, y = height(x, z);
    if (k === "wall") { b.add("wood", boxGeo(4, h, .3), at(place(x, y, z), 0, h / 2, 0)); col.box(x, z, 4, .3, 0, "wall"); }
    else if (k === "logs") for (let j = 0; j < 3; j++) { b.add("wood", new THREE.CylinderGeometry(.25, .25, 4, 7).rotateZ(Math.PI / 2), at(place(x, y, z - 2 + j * 2), 0, .3, 0)); col.box(x, z - 2 + j * 2, 4, .5, 0, "log"); }
    else if (k === "beam") { b.add("wood", boxGeo(.2, .2, 8), at(place(x, y, z), 0, h, 0)); }
    else { for (const s of [-1, 1]) b.add("wood", boxGeo(.2, h, .2), at(place(x + s * 2, y, z), 0, h / 2, 0)); b.add("wood", boxGeo(4.2, .2, .2), at(place(x, y, z), 0, h, 0)); }
  });
  ctx.interaction({ id: "obstacle-start", kind: "notice_board", label: "Obstacle course start", x: OBST.x0 + 4, z: (OBST.z0 + OBST.z1) / 2, radius: 1.6, prompt: "Course standard (placeholder): six obstacles in under 4 minutes" });
  // water tower, helicopter pad, generator sound
  const tw = place(-150, height(-150, -70), -70);
  for (const [px, pz] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) b.add("metal", boxGeo(.2, 9, .2), at(tw, px, 4.5, pz));
  b.add("tank", new THREE.CylinderGeometry(2.2, 2.2, 3, 14), at(tw, 0, 10.5, 0)); col.box(-150, -70, 3.4, 3.4, 0, "tank");
  ctx.sound({ id: "generator", kind: "generator", x: -150, z: -40, radius: 40, volume: .7 });
  const padG = new THREE.CircleGeometry(PAD.r - 1, 28); padG.rotateX(-Math.PI / 2);
  b.add("concrete", padG, at(place(PAD.x, height(PAD.x, PAD.z) + .04, PAD.z), 0, 0, 0), 0xb8b4a8);
  for (const [w, d, x] of [[.9, 7, -2.2], [.9, 7, 2.2], [3.5, .9, 0]]) b.add("paint", boxGeo(w, .02, d), at(place(PAD.x + x, height(PAD.x, PAD.z) + .06, PAD.z), 0, 0, 0), 0xf0f0e8);
  for (let x = -150; x <= 150; x += 50) for (const z of [-130, 0, 150]) ctx.lamp({ kind: "street", x: x + 4, y: 5, z: z + 4, range: 14 });
  yield "Buildings";

  // ----- Trees: shade trees along the roads, a eucalyptus windbreak outside the fence, mown grass inside
  const tier = quality.tier, D = { low: .55, medium: 1, high: 1.3 }[tier] ?? .55, n = k => Math.round(k * D);
  const free = (x, z) => roads.dist(x, z) > 3.5 && !BUILDINGS.some(([bx, bz, w, d]) => Math.abs(x - bx) < w / 2 + 5 && Math.abs(z - bz) < d / 2 + 5) && !inRect(x, z, PARADE, 4) && !inBox(x, z, POOL, 4) && !inRect(x, z, FIELD, 4) && !inBox(x, z, OBST, 3) && Math.hypot(x - PAD.x, z - PAD.z) > PAD.r + 14 && !(Math.abs(x) < 10 && z > 170);
  const broad = scatter(rnd, n(140), { x0: -205, z0: -175, x1: 205, z1: 175 }, (x, z) => free(x, z) && roads.dist(x, z) < 8, 12);
  const euc = scatter(rnd, n(420), { x0: -300, z0: -280, x1: 300, z1: 320 }, (x, z) => free(x, z) && !inside(x, z, -6), 4);
  const tufts = scatter(rnd, tier === "low" ? 2000 : 3800, { x0: -200, z0: -170, x1: 200, z1: 200 }, (x, z) => free(x, z));
  group.add(buildVegetation({ banana: [], eucalyptus: euc, broadleaf: broad, tufts }, height, 7703, 200, 120));
  for (const [x, z] of euc) col.circle(x, z, .3, "tree");
  for (const [x, z] of broad) col.circle(x, z, .45, "tree");
  const shrubs = scatter(rnd, n(300), { x0: -260, z0: -240, x1: 260, z1: 300 }, (x, z) => free(x, z) && !inside(x, z, -3), 4);
  group.add(instanced(crossedCards(5, 1.5, rnd, .45, .2, .8), leafMaterial(foliageTex(7707, ["#4f6a2a", "#5f7a32", "#3f5a22"], true), .02), shrubs.map(([x, z]) => mtx(x, height(x, z) - .05, z, rnd() * 7, .7 + rnd() * .8)), false, 300));
  void tuftTex; void mergeGeometries;
  Object.assign(stats, { broadleaf: broad.length, eucalyptus: euc.length, tufts: tufts.length, shrubs: shrubs.length });
  yield "Trees";

  group.userData.motorPool = { base: [10, 150], lz: [PAD.x, PAD.z], aid: [med[0], med[1] + med[3] / 2 + 3], aidLz: [-30, 40],
    park: [0, 1, 2, 3, 4, 5, 6, 7].map(i => [POOL.x0 + 9 + i * 8, POOL.z0 + 10]).concat([[POOL.x0 + 9, POOL.z0 + 40], [POOL.x0 + 25, POOL.z0 + 40], [POOL.x0 + 41, POOL.z0 + 40], [POOL.x0 + 57, POOL.z0 + 40]]),
    route: ROADS[1].pts.flatMap(([x, z], i, a) => { if (i === a.length - 1) return [[x, z]]; const [nx, nz] = a[i + 1], k = Math.ceil(Math.hypot(nx - x, nz - z) / 12); return Array.from({ length: k }, (_, j) => [x + (nx - x) * j / k, z + (nz - z) * j / k]); }) };
  group.userData.life = {
    routes: roads.routes(() => true, { maxFromCentre: 260, minLen: 20, edge: .8 }),
    chats: [[0, -50, 0], [6, -48, 2], [-60, -10, 1], [100, -70, 3], [-100, -70, 1], [-120, 100, 0], [16, 160, 2]],
    work: [[62, -14, 0], [170, 50, 1], [POOL.x0 + 20, POOL.z0 + 20, 2], [0, -90, 3], [-60, 128, 0], [16, 164, 1], [-150, -34, 2]],
  };
  const terrain = buildTerrain({ height, splat, center: [0, 0], palette: PALETTE, extent: 1300, fine: 3, fineHalf: 170 });
  terrain.name = "terrain";
  group.add(terrain, b.finish());
  group.userData.stats = { ...stats, buildings: b.count, terrain: terrain.userData.stats, buildMs: Math.round(performance.now() - t0) };
  yield "Terrain mesh";
  return group;
}
