// SIMULATED ENVIRONMENT: agricultural valley with a farmers' cooperative (fictional; not a real place).
// A broad valley of small farms: maize and bean fields in strips, rice paddies on the flat valley floor fed by an
// irrigation canal from a small river, banana groves and eucalyptus woodlots round the farmhouses, a cooperative
// with a grain store and a drying yard, a health post, a primary school and a market shelter, joined by murram
// roads and footpaths. A small liaison post sits by the cooperative (where the trainee starts) with room for the
// vehicles (Part D). The canal and the river are level-controlled water bodies that rise after heavy rain (Phase 5):
// the paddies and the low road flood first, which suits the flood, distribution and community operations.
import * as THREE from "three";
import { fbm, noise, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, place, at, house, annex, tank, gableRoof, gable } from "../buildings.js";
import { allMaterials, boxGeo } from "../materials.js";
import { RoadNetwork } from "../roads.js";
import { instanced, mtx, crossedCards, leafMaterial, foliageTex, tuftTex, buildVegetation } from "../vegetation.js";
import { lineDist, stripPolygon, smoothLine, scatter } from "./common.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { quality } from "../../render/quality.js";

export const info = {
  id: "agricultural",
  name: "Agricultural valley and farmers' cooperative",
  note: "Simulated environment: fictional location, not a real site",
  summary: "Small farms across a broad valley: maize and bean strips, rice paddies fed by an irrigation canal, banana groves and woodlots, a farmers' cooperative with a grain store, a health post, a school and a market shelter. Floods first on the valley floor after heavy rain.",
  climate: "Tropical highland valley: 14-27 °C, two rainy seasons",
  size: "About 560 x 520 m explorable",
  features: ["Maize, bean and rice fields", "Irrigation canal and river (rise after heavy rain)", "Farmers' cooperative with grain store", "Health post, school and market shelter", "Liaison post with a vehicle park"],
  stages: 6,
};

// ----- Layout (metres)
const RIVER = smoothLine([[-400, 230], [-250, 200], [-120, 215], [0, 190], [130, 205], [260, 180], [400, 200]], 2);
const CANAL = smoothLine([[-260, 196], [-200, 150], [-120, 120], [-20, 112], [80, 118], [180, 140], [250, 178]], 1);
const COOP = { x: 0, z: 0 };                                     // cooperative yard (base)
const HEALTH = { x: 70, z: -30 }, SCHOOL = { x: -80, z: -50 }, MARKET = { x: 30, z: 45 };
const ROADS = [
  { id: "valley-road", width: 6, surface: "murram", pts: smoothLine([[-330, 40], [-200, 30], [-90, 20], [0, 18], [100, 10], [200, -10], [330, -30]], 1) },
  { id: "low-road", width: 5, surface: "murram", pts: smoothLine([[0, 18], [10, 70], [5, 130], [0, 175], [-5, 260]], 1) },   // down to the paddies and over the river
  { id: "hill-road", width: 4.5, surface: "murram", pts: smoothLine([[-90, 20], [-85, -40], [-95, -120], [-110, -200]], 1) },
  { id: "health-road", width: 4, surface: "murram", pts: [[60, 12], [68, -18]] },
  { id: "path-east", width: 1.6, surface: "path", pts: smoothLine([[100, 10], [140, 60], [170, 110], [200, 150]], 1) },
  { id: "path-west", width: 1.6, surface: "path", pts: smoothLine([[-200, 30], [-180, 80], [-150, 115]], 1) },
];
const roads = new RoadNetwork(ROADS);
const riverDist = (x, z) => lineDist(x, z, RIVER), canalDist = (x, z) => lineDist(x, z, CANAL);
const BRIDGE = { x: 0, z: 190 };
// valley floor: z from ~110 to the river
const floor = (x, z) => smoothstep(80, 140, z);
const yard = (x, z, c, r) => Math.hypot(x - c.x, z - c.z) < r;
const FARMS = [[-160, -10], [-210, 70], [-130, 70], [-60, 60], [120, 50], [170, -50], [230, 40], [-40, -110], [60, -100], [-170, -110], [150, -140], [250, -90]];

export function height(x, z) {
  // valley sides rise to the north (−z) and gently beyond the river
  let h = (1 - floor(x, z)) * (fbm(x * .006 + 2, z * .006 - 4, 4) * 26 + Math.max(0, -z - 20) * .09) + (fbm(x * .03, z * .03, 2) - .5) * 1.2;
  h += smoothstep(260, 600, Math.hypot(x, z - 60)) * fbm(x * .004, z * .004 + 7, 4) * 120;   // hills on the horizon
  h = THREE.MathUtils.lerp(h, .6 + (fbm(x * .05, z * .05, 2) - .5) * .15, floor(x, z) * smoothstep(40, 140, riverDist(x, z) + 60));
  // terraces on the slopes: flatten into steps
  if (h > 4 && z < 80) { const step = 2.4, t = h / step; h = THREE.MathUtils.lerp(h, Math.floor(t) * step + smoothstep(.8, 1, t % 1) * step, .55); }
  const r = riverDist(x, z); h = THREE.MathUtils.lerp(-1.8, h, smoothstep(4, 18, r));
  const c = canalDist(x, z); if (c < 3.5) h = Math.min(h, THREE.MathUtils.lerp(-.6, h, smoothstep(1.2, 3.5, c)));
  if (Math.hypot(x - BRIDGE.x, z - BRIDGE.z) < 14) h = Math.max(h, THREE.MathUtils.lerp(.8, h, smoothstep(6, 14, Math.abs(z - BRIDGE.z))));   // causeway to the bridge
  for (const c2 of [COOP, HEALTH, SCHOOL, MARKET]) h = THREE.MathUtils.lerp(h, Math.max(1, height0(c2)), 1 - smoothstep(18, 32, Math.hypot(x - c2.x, z - c2.z)));
  return roads.cut(h, x, z, .12, smoothstep);
}
// height of a site centre without the site flattening (cached)
const H0 = new Map();
function height0(c) { const k = c.x + "," + c.z; if (!H0.has(k)) { const f = 1 - floor(c.x, c.z); H0.set(k, f * (fbm(c.x * .006 + 2, c.z * .006 - 4, 4) * 26 + Math.max(0, -c.z - 20) * .09) + .6); } return H0.get(k); }
const slopeAt = (x, z) => Math.hypot(height(x + 1, z) - height(x - 1, z), height(x, z + 1) - height(x, z - 1)) / 2;

// fields: a strip pattern (each cell 18 x 26 m): maize, beans, fallow; paddies on the valley floor
function field(x, z) {
  if (floor(x, z) > .7 && riverDist(x, z) > 14 && canalDist(x, z) > 4 && canalDist(x, z) < 90) return "paddy";
  if (roads.dist(x, z) < 3 || FARMS.some(([fx, fz]) => Math.hypot(x - fx, z - fz) < 16) || [COOP, HEALTH, SCHOOL, MARKET].some(c => yard(x, z, c, 26))) return null;
  const i = Math.floor((x + 1000) / 18), j = Math.floor((z + 1000) / 26), k = (i * 7 + j * 13) % 5;
  return k < 2 ? "maize" : k < 4 ? "beans" : "fallow";
}
function splat(x, z, h, slope) {
  const f = field(x, z), road = 1 - smoothstep(-.5, 1.5, roads.dist(x, z));
  const soil = f === "maize" || f === "beans" ? .75 : f === "fallow" ? .45 : 0;
  const paddy = f === "paddy" ? .85 : 0, mud = Math.max(paddy, 1 - smoothstep(6, 14, riverDist(x, z)));
  const yards = Math.max(...[COOP, HEALTH, SCHOOL, MARKET].map(c => 1 - smoothstep(12, 20, Math.hypot(x - c.x, z - c.z))), ...FARMS.map(([fx, fz]) => 1 - smoothstep(6, 11, Math.hypot(x - fx, z - fz))));
  return [soil * (1 - road), Math.max(road, yards * .9), mud * (1 - road), smoothstep(.6, .9, slope)];
}
function surface(x, z) {
  const r = roads.at(x, z); if (r) return r.surface;
  if (riverDist(x, z) < 10) return "mud";
  const f = field(x, z);
  if (f === "paddy") return "mud";
  if (f === "maize" || f === "beans" || f === "fallow") return "soil";
  if (slopeAt(x, z) > .8) return "rock";
  return "grass";
}

export const profile = {
  lighting: { turbidity: 4.5, rayleigh: 1.5, mie: .006, fogScale: 1, fogTint: null, groundDay: 0x6a5a38 },
  ambience: "agricultural",
  weather: ["clear", "overcast", "mist", "rain", "storm"],
  climate: { tempDay: 27, tempNight: 14, humidity: .7, surface: "grass" },
  nav: { bounds: { x0: -280, z0: -260, x1: 280, z1: 260 }, cell: 2.5, maxSlope: .65, radius: .4 },
};
export const spawn = [8, 6];

const PALETTE = [
  { a: 0x6e8a3a, b: 0x5e7a32, scale: .1, tex: "leafy_grass", texMetres: 3, detail: .35 },           // grass
  { a: 0x6a4a30, b: 0x5a3e28, scale: .25, tex: "farm_soil", texMetres: 3, detail: .5 },               // ploughed field soil
  { a: 0x9a5a34, b: 0xa86a40, scale: .3, tex: "red_laterite_soil_stones", texMetres: 2.5, detail: .5 }, // murram roads and yards
  { a: 0x4a4a30, b: 0x3e4428, scale: .2, tex: "brown_mud_leaves_01", texMetres: 3 },                  // paddy and river mud
  { a: 0x8a7e6e, b: 0x7a7060, scale: .2, tex: "rocky_terrain_02", texMetres: 3 },                     // rock
];

// A simple building with a pitched roof (store, school block, health post): front faces +Z
function block(b, x, y, z, rot, w, d, wallKey, wallColor, roofKey, h = 3) {
  const base = place(x, y, z, rot);
  b.add("stone", boxGeo(w + .3, 1.4, d + .3), at(base, 0, -.5, 0));
  b.add(wallKey, boxGeo(w, h, d), at(base, 0, .2 + h / 2, 0), wallColor);
  const rise = gableRoof(b, base, w, d, .2 + h, .3, roofKey);
  for (const s of [1, -1]) b.add(wallKey, gable(d, rise), at(base, s * w / 2, .2 + h, 0, 0, s * Math.PI / 2, 0), wallColor);
  b.add("wood", boxGeo(1.2, 2.1, .08), at(base, 0, 1.25, d / 2 + .02));
  for (let i = 1; i < Math.floor(w / 3); i++) b.add("dark", boxGeo(1, .9, .06), at(base, -w / 2 + i * 3, 1.8, d / 2 + .02));
  b.count++;
}

export function* build(ctx) {
  const t0 = performance.now(), rnd = rng(9137), group = new THREE.Group(), col = ctx.colliders, b = new Builder(allMaterials()), stats = {};
  group.name = "env-agricultural";
  ctx.setHeight(height); ctx.setSurface(surface); ctx.roads(roads);
  const site = (id, kind, label, c, r, props = {}) => ctx.zone({ id, kind, label, shape: { type: "circle", x: c.x, z: c.z, r }, props });
  site("coop", "facility", "Farmers' cooperative (grain store and drying yard)", COOP, 24, { facility: "work" });
  site("health-post", "facility", "Health post (medical)", HEALTH, 14, { facility: "medical" });
  site("school", "public_space", "Primary school", SCHOOL, 18);
  site("market", "public_space", "Market shelter", MARKET, 14);
  ctx.zone({ id: "paddies", kind: "area", label: "Rice paddies (flood first after heavy rain)", shape: { type: "rect", x0: -260, z0: 110, x1: 260, z1: 185 }, props: { mudOnRain: true } });
  ctx.zone({ id: "river", kind: "water", label: "River (rises after heavy rain)", shape: { type: "poly", pts: stripPolygon(RIVER, 14) }, props: { mudOnRain: true } });
  FARMS.forEach(([x, z], i) => ctx.zone({ id: "farm-" + i, kind: "settlement", label: "Farm homestead", shape: { type: "circle", x, z, r: 12 } }));
  ctx.water({ id: "river", label: "River", shape: { type: "poly", pts: stripPolygon(RIVER, 16) }, level: -.9, min: -1.8, max: 1.6, runoff: { k: .08, tau: 5000, bank: .7 } });
  ctx.water({ id: "canal", label: "Irrigation canal", shape: { type: "poly", pts: stripPolygon(CANAL, 2.6) }, level: -.15, min: -.6, max: 1.4, runoff: { k: .06, tau: 3000, bank: .5 } });
  yield "Terrain";

  // ----- Buildings: farmhouses with kitchen annexes and tanks, the cooperative, health post, school, market
  FARMS.forEach(([x, z], i) => {
    const y = height(x, z), rot = Math.atan2(-x, -z) + (rnd() - .5) * .6;
    house(b, x, y, z, rot, { w: 7 + rnd() * 2, d: 5 + rnd(), style: rnd() < .6 ? "plaster" : "brick", roof: rnd() < .5 ? "ironGalv" : "ironRust", rnd });
    col.box(x, z, 8.5, 6.2, rot, "building");
    const ax = x + Math.cos(rot) * 6, az = z - Math.sin(rot) * 6; annex(b, ax, height(ax, az), az, rot); col.box(ax, az, 3.2, 2.7, rot, "building");
    if (i % 3 === 0) { const tx = x - Math.cos(rot) * 5.5, tz = z + Math.sin(rot) * 5.5; tank(b, tx, height(tx, tz), tz); col.circle(tx, tz, .8, "tank"); }
  });
  const y0 = height(COOP.x, COOP.z);
  block(b, COOP.x - 12, y0, COOP.z - 12, 0, 18, 9, "brick", undefined, "ironGalv", 4);           // grain store
  col.box(COOP.x - 12, COOP.z - 12, 18.3, 9.3, 0, "building");
  block(b, COOP.x + 12, y0, COOP.z - 14, 0, 9, 6, "plaster", 0xe8dcc0, "ironRust");               // office
  col.box(COOP.x + 12, COOP.z - 14, 9.3, 6.3, 0, "building");
  b.add("concrete", boxGeo(16, .12, 10), at(place(COOP.x - 4, y0, COOP.z + 6), 0, .06, 0), 0xb0aa9a);   // drying yard
  for (let i = 0; i < 6; i++) b.add("canvas", boxGeo(2.4, .05, 3.4), at(place(COOP.x - 10 + i * 2.6, y0, COOP.z + 6), 0, .14, 0), [0xe0c060, 0xd8b850, 0xc8a840][i % 3]);   // maize drying on tarps
  ctx.interaction({ id: "coop-store", kind: "notice_board", label: "Grain store", x: COOP.x - 12, z: COOP.z - 7, radius: 1.8, prompt: "Read the cooperative stock board (fictional)" });
  ctx.interaction({ id: "coop-scale", kind: "notice_board", label: "Weighing scale", x: COOP.x - 2, z: COOP.z - 7, radius: 1.5, prompt: "Weigh a bag of maize: 50 kg (training content)" });
  b.add("metal", boxGeo(1, .9, 1), at(place(COOP.x - 2, y0, COOP.z - 8), 0, .45, 0)); col.box(COOP.x - 2, COOP.z - 8, 1, 1, 0, "post");
  // liaison post: two tents and a flag by the cooperative
  for (let i = 0; i < 2; i++) {
    const p = place(COOP.x + 20 + i * 8, y0, COOP.z + 8, 0);
    for (const s of [1, -1]) b.add("canvas", boxGeo(5, .04, 4), at(p, 0, 1.5, s * 1.6, s * .62, 0, 0), 0x5a5f3c);
    for (const s of [1, -1]) b.add("canvas", boxGeo(.04, 2, 6), at(p, s * 2.5, 1, 0), 0x5a5f3c);
    col.box(COOP.x + 20 + i * 8, COOP.z + 8, 5, 6, 0, "tent");
  }
  ctx.interaction({ id: "liaison-board", kind: "notice_board", label: "Liaison post board", x: COOP.x + 20, z: COOP.z + 12, radius: 1.6, prompt: "Read the community liaison contacts (fictional)" });
  const yh = height(HEALTH.x, HEALTH.z);
  block(b, HEALTH.x, yh, HEALTH.z, 0, 12, 7, "plaster", 0xf0f0e8, "ironGalv"); col.box(HEALTH.x, HEALTH.z, 12.3, 7.3, 0, "building");
  b.add("paint", boxGeo(.9, .28, .03), at(place(HEALTH.x, yh, HEALTH.z + 3.6), 0, 3.6, 0), 0x2f8f3e); b.add("paint", boxGeo(.28, .9, .03), at(place(HEALTH.x, yh, HEALTH.z + 3.6), 0, 3.6, 0), 0x2f8f3e);
  ctx.interaction({ id: "health-post", kind: "medical", label: "Health post", x: HEALTH.x, z: HEALTH.z + 5, radius: 1.8, prompt: "Ask the nurse about opening hours (training content)" });
  const ys = height(SCHOOL.x, SCHOOL.z);
  for (const dz of [-6, 6]) { block(b, SCHOOL.x, ys, SCHOOL.z + dz, 0, 20, 7, "brick", undefined, "ironRust"); col.box(SCHOOL.x, SCHOOL.z + dz, 20.3, 7.3, 0, "building"); }
  const ym = height(MARKET.x, MARKET.z);
  for (const [px, pz] of [[-6, -4], [6, -4], [-6, 4], [6, 4]]) { b.add("wood", boxGeo(.2, 3, .2), at(place(MARKET.x + px, ym, MARKET.z + pz), 0, 1.5, 0)); col.circle(MARKET.x + px, MARKET.z + pz, .15, "post"); }
  b.add("ironGalv", boxGeo(13, .05, 9), at(place(MARKET.x, ym, MARKET.z), 0, 3.05, 0, .05, 0, 0));
  for (let i = 0; i < 4; i++) b.add("wood", boxGeo(2, .8, .8), at(place(MARKET.x - 4.5 + i * 3, ym, MARKET.z), 0, .4, 0));
  ctx.sound({ id: "market", kind: "market", x: MARKET.x, z: MARKET.z, radius: 40, volume: .6 });
  // footbridge over the river on the low road
  b.add("concrete", boxGeo(5.5, .5, 26), at(place(BRIDGE.x, .5, BRIDGE.z), 0, 0, 0), 0x9a968c);
  for (const s of [-1, 1]) b.add("metal", boxGeo(.1, .9, 26), at(place(BRIDGE.x + s * 2.7, .5, BRIDGE.z), 0, .7, 0));
  for (const [x, z] of [[COOP.x + 6, COOP.z - 6], [COOP.x - 20, COOP.z], [HEALTH.x, HEALTH.z + 4], [MARKET.x, MARKET.z + 5]]) ctx.lamp({ kind: "building", x, y: 3, z, range: 12 });
  yield "Buildings";

  // ----- Crops: maize rows, bean bushes, rice seedlings; banana groves, eucalyptus woodlots and trees round farms
  const B = { x0: -270, z0: -250, x1: 270, z1: 250 }, tier = quality.tier, D = { low: .5, medium: 1, high: 1.35 }[tier] ?? .5, n = k => Math.round(k * D);
  const maize = [], beans = [], rice = [];
  for (let x = B.x0; x < B.x1; x += 1.6) for (let z = B.z0; z < B.z1; z += 1.6) {
    const f = field(x, z); if (!f || f === "fallow") continue;
    const kx = x + (rnd() - .5) * .5, kz = z + (rnd() - .5) * .5;
    if (f === "maize" && rnd() < .55 * D) maize.push([kx, kz]);
    else if (f === "beans" && rnd() < .3 * D) beans.push([kx, kz]);
    else if (f === "paddy" && rnd() < .22 * D) rice.push([kx, kz]);
  }
  const maizeMat = leafMaterial(foliageTex(311, ["#5f7a2a", "#6f8a32", "#7f9a3a", "#8a8a3a"], true), .05);
  group.add(instanced(crossedCards(2, 1.9, rnd, .1, .95, 1), maizeMat, maize.map(([x, z]) => mtx(x, height(x, z), z, rnd() * 7, .8 + rnd() * .4)), false, 160));
  const beanMat = leafMaterial(foliageTex(313, ["#4f7a2a", "#5f8a32", "#3f6a22"], false), .02);
  group.add(instanced(crossedCards(3, .6, rnd, .2, .3, .35), beanMat, beans.map(([x, z]) => mtx(x, height(x, z), z, rnd() * 7, .8 + rnd() * .5)), false, 160));
  const tuft = mergeGeometries([0, 1].map(i => { const g = new THREE.PlaneGeometry(.5, .45); g.translate(0, .22, 0); g.rotateY(i * Math.PI / 2); return g; }));
  group.add(instanced(tuft, leafMaterial(tuftTex(["#6a9a3a", "#7aaa42", "#5a8a32"], 317), .1), rice.map(([x, z]) => mtx(x, Math.max(height(x, z), -.1), z, rnd() * 7, .8 + rnd() * .4)), false, 160));
  Object.assign(stats, { maize: maize.length, beans: beans.length, rice: rice.length });
  // paddy water: thin sheets on the valley floor (visual; the canal is the controlled water body)
  const paddyG = new THREE.PlaneGeometry(500, 60); paddyG.rotateX(-Math.PI / 2); paddyG.translate(0, .62, 150);
  const paddy = new THREE.Mesh(paddyG, new THREE.MeshStandardMaterial({ color: 0x5a6a52, roughness: .1, metalness: .1, transparent: true, opacity: .45, depthWrite: false }));
  paddy.name = "paddy-water"; group.add(paddy);
  yield "Crops";
  const clear = (x, z) => !field(x, z) && roads.dist(x, z) > 3 && riverDist(x, z) > 8 && ![COOP, HEALTH, SCHOOL, MARKET].some(c => yard(x, z, c, 22)) && !FARMS.some(([fx, fz]) => Math.hypot(x - fx, z - fz) < 7);
  const banana = [], euc = [], broad = [];
  FARMS.forEach(([fx, fz]) => { for (let i = 0; i < n(22); i++) { const a = rnd() * 6.28, d = 8 + rnd() * 10, x = fx + Math.cos(a) * d, z = fz + Math.sin(a) * d; if (clear(x, z)) banana.push([x, z]); } for (let i = 0; i < 2; i++) { const a = rnd() * 6.28, x = fx + Math.cos(a) * 9, z = fz + Math.sin(a) * 9; if (clear(x, z)) broad.push([x, z]); } });
  const woodlots = [[-220, -150], [200, -170], [-30, -200], [240, -10]];
  for (const [wx, wz] of woodlots) for (const p of scatter(rnd, n(90), { x0: wx - 30, z0: wz - 25, x1: wx + 30, z1: wz + 25 }, clear, 3.2)) euc.push(p);
  for (const p of scatter(rnd, n(60), B, (x, z) => clear(x, z) && riverDist(x, z) < 25 && riverDist(x, z) > 9, 8)) broad.push(p);
  const tufts = scatter(rnd, tier === "low" ? 2500 : 4500, { x0: -150, z0: -150, x1: 150, z1: 150 }, (x, z) => clear(x, z));
  const veg = buildVegetation({ banana, eucalyptus: euc, broadleaf: broad, tufts }, height, 9141, 160, 100);
  veg.traverse(o => { if (o.isInstancedMesh) o.userData.env = "agricultural"; });
  group.add(veg);
  for (const [x, z] of euc) col.circle(x, z, .3, "tree");
  for (const [x, z] of broad) col.circle(x, z, .45, "tree");
  Object.assign(stats, { banana: banana.length, eucalyptus: euc.length, broadleaf: broad.length, tufts: tufts.length });
  yield "Trees";

  ctx.sound({ id: "river-bridge", kind: "stream", x: BRIDGE.x, z: BRIDGE.z, radius: 50, volume: .8 });
  for (let i = 3; i < CANAL.length; i += 6) ctx.sound({ id: "canal-" + i, kind: "stream", x: CANAL[i][0], z: CANAL[i][1], radius: 22, volume: .35 });
  ctx.interaction({ id: "canal-gate", kind: "gauge", label: "Canal sluice gate", x: CANAL[5][0] + 3, z: CANAL[5][1], radius: 1.6, prompt: "Read the canal level",
    use: env => ({ message: "Canal level: " + env.waters.get("canal").level.toFixed(2) + " m (overflows the paddies above 0.5 m)" }) });
  group.userData.motorPool = { base: [8, 6], aid: [HEALTH.x, HEALTH.z + 6], park: [[COOP.x + 18, COOP.z - 4], [COOP.x + 26, COOP.z - 4], [COOP.x + 34, COOP.z - 4], [COOP.x + 18, COOP.z + 20], [COOP.x + 26, COOP.z + 20], [COOP.x + 34, COOP.z + 22], [-20, 34], [-34, 36]] };
  group.userData.life = {
    routes: roads.routes((x, z) => riverDist(x, z) > 10, { maxFromCentre: 220, minLen: 15, edge: .8 }),
    chats: [[MARKET.x - 3, MARKET.z, 0], [MARKET.x + 3, MARKET.z + 2, 2], [COOP.x - 2, COOP.z + 2, 1], [HEALTH.x - 3, HEALTH.z + 6, 3], [SCHOOL.x, SCHOOL.z, 0]],
    work: [...FARMS.slice(0, 8).map(([x, z], i) => [x + 14, z + 6, i % 4]), [COOP.x - 6, COOP.z + 6, 0], [COOP.x - 12, COOP.z - 6, 1]],
  };
  const terrain = buildTerrain({ height, splat, center: [0, 0], palette: PALETTE, extent: 1300, fine: 3, fineHalf: 160 });
  terrain.name = "terrain";
  group.add(terrain, b.finish());
  group.userData.stats = { ...stats, buildings: b.count, terrain: terrain.userData.stats, buildMs: Math.round(performance.now() - t0) };
  yield "Terrain mesh";
  return group;
}
