// SIMULATED ENVIRONMENT: wetland and lakeshore with a rescue station (fictional; not a real place).
// A shallow lagoon fringed by papyrus swamp, winding channels through the marsh, a seasonally flooded forest of
// raffia palms and stilt-rooted trees, raised earth causeways with plank footbridges over the channels, a fishing
// landing with canoes and drying racks, a village on a low mound, and a lake rescue station on the highest ground
// (where the trainee starts) with a helicopter pad and room for the vehicles. The lagoon and the channels are one
// level-controlled water body that rises after heavy rain (Phase 5): the marsh paths go under first.
// Good for flood response, missing-person searches, communications in flat country and humanitarian work.
import * as THREE from "three";
import { fbm, noise, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, place, at, house, gableRoof, gable } from "../buildings.js";
import { allMaterials, boxGeo } from "../materials.js";
import { RoadNetwork } from "../roads.js";
import { instanced, mtx, crossedCards, leafMaterial, foliageTex, tuftTex } from "../vegetation.js";
import { plant } from "../trees.js";
import { lineDist, smoothLine, scatter, stripPolygon } from "./common.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { quality } from "../../render/quality.js";

export const info = {
  id: "wetland",
  name: "Wetland, lakeshore and rescue station",
  note: "Simulated environment: fictional location, not a real site",
  summary: "A shallow lagoon with papyrus swamp and winding channels, a flooded forest of raffia palms, raised causeways and plank footbridges, a fishing landing and a village on a mound, and a lake rescue station with a helicopter pad. The marsh floods first after heavy rain.",
  climate: "Lake basin: 18-29 °C, humid, frequent afternoon storms",
  size: "About 560 x 560 m explorable",
  features: ["Lagoon and marsh channels (rise after heavy rain)", "Papyrus swamp and flooded forest", "Causeways and plank footbridges", "Fishing landing and mound village", "Lake rescue station with helicopter pad"],
  stages: 6,
};

// ----- Layout (metres): the lake lies to the south (+z); land rises gently to the north
const STATION = { x: 0, z: -40 }, PAD = { x: 36, z: -60, r: 12 }, VILLAGE = { x: -120, z: 30 }, LANDING = { x: -60, z: 120 };
const CHANNELS = [
  smoothLine([[-260, 40], [-200, 70], [-150, 110], [-90, 140], [-60, 160], [-20, 220]], 2),
  smoothLine([[150, -20], [120, 40], [80, 90], [40, 130], [10, 170], [0, 230]], 2),
  smoothLine([[260, 60], [210, 100], [170, 150], [120, 190]], 2),
];
const CAUSEWAYS = [
  { id: "station-road", width: 5, surface: "murram", pts: smoothLine([[0, -280], [5, -180], [0, -100], [0, -40]], 1) },
  { id: "village-causeway", width: 3.5, surface: "murram", pts: smoothLine([[0, -40], [-40, -20], [-80, 10], [-120, 30]], 1) },
  { id: "landing-causeway", width: 3, surface: "murram", pts: smoothLine([[-120, 30], [-100, 70], [-75, 100], [-60, 120]], 1) },
  { id: "east-causeway", width: 3, surface: "murram", pts: smoothLine([[0, -40], [50, -10], [100, 20], [150, 60], [190, 70]], 1) },
  { id: "marsh-path", width: 1.4, surface: "path", pts: smoothLine([[100, 20], [90, 80], [60, 120]], 1) },
];
const roads = new RoadNetwork(CAUSEWAYS);
const LAKE_EDGE = z => 150 + 25 * Math.sin(z * .01);
const lakeDist = (x, z) => (150 + 25 * Math.sin(x * .013) + 15 * noise(x * .01, 3)) - z;    // > 0 on land, < 0 in the lagoon
const chanDist = (x, z) => Math.min(...CHANNELS.map(c => lineDist(x, z, c)));
const mound = (x, z, c, r, h) => h * smoothstep(r, r * .35, Math.hypot(x - c.x, z - c.z));
const FOOTBRIDGES = [];   // filled in build (where causeways cross channels)

export function height(x, z) {
  let h = .6 + (fbm(x * .008 + 1, z * .008, 3) - .5) * 1.4 + Math.max(0, -z) * .03;
  h += smoothstep(280, 600, Math.hypot(x, z)) * fbm(x * .004, z * .004 + 3, 4) * 70 * smoothstep(0, -200, z);   // hills to the north
  const L = lakeDist(x, z);
  h = THREE.MathUtils.lerp(-1.6 + (fbm(x * .05, z * .05, 2) - .5) * .4, h, smoothstep(-30, 10, L));            // lagoon bed
  const c = chanDist(x, z); h = THREE.MathUtils.lerp(-1.2, h, smoothstep(2.5, 8, c));                         // channels
  h = Math.max(h, mound(x, z, STATION, 60, 3.2) + .4, mound(x, z, VILLAGE, 40, 2.2) + .4);
  h = THREE.MathUtils.lerp(h, 3.2, 1 - smoothstep(PAD.r, PAD.r + 10, Math.hypot(x - PAD.x, z - PAD.z)));
  // causeways stand on embankments above the marsh
  const rd = roads.dist(x, z); if (rd < 4) h = Math.max(h, THREE.MathUtils.lerp(1.2, h, smoothstep(1.5, 4, rd)));
  return roads.cut(h, x, z, .1, smoothstep);
}
const slopeAt = (x, z) => Math.hypot(height(x + 1, z) - height(x - 1, z), height(x, z + 1) - height(x, z - 1)) / 2;
const swamp = (x, z) => lakeDist(x, z) > -12 && lakeDist(x, z) < 45 || chanDist(x, z) < 14;

function splat(x, z, h, slope) {
  const road = 1 - smoothstep(-.5, 1.5, roads.dist(x, z));
  const mud = Math.max(1 - smoothstep(0, 1.2, h), swamp(x, z) ? .8 : 0);
  const yard = Math.max(1 - smoothstep(18, 30, Math.hypot(x - STATION.x, z - STATION.z)), 1 - smoothstep(10, 22, Math.hypot(x - VILLAGE.x, z - VILLAGE.z)), 1 - smoothstep(8, 16, Math.hypot(x - LANDING.x, z - LANDING.z)));
  return [smoothstep(.55, .75, fbm(x * .02, z * .02, 2)) * .6, Math.max(road, yard * .8), mud * (1 - road), smoothstep(.6, .9, slope)];
}
function surface(x, z) {
  const r = roads.at(x, z); if (r) return r.surface;
  if (swamp(x, z) || height(x, z) < 1) return "mud";
  if (slopeAt(x, z) > .8) return "rock";
  return "grass";
}

export const profile = {
  lighting: { turbidity: 5, rayleigh: 1.6, mie: .009, fogScale: 1.15, fogTint: 0xc4cfc4, groundDay: 0x5a6040 },
  ambience: "wetland",
  weather: ["clear", "overcast", "mist", "rain", "storm"],
  climate: { tempDay: 29, tempNight: 18, humidity: .85, surface: "grass" },
  nav: { bounds: { x0: -280, z0: -280, x1: 280, z1: 280 }, cell: 2.5, maxSlope: .65, radius: .4 },
};
export const spawn = [6, -30];

const PALETTE = [
  { a: 0x5e7a36, b: 0x4e6a2e, scale: .1, tex: "leafy_grass", texMetres: 3, detail: .4 },             // marsh grass
  { a: 0x7a8a46, b: 0x6a7a3a, scale: .12, tex: "leafy_grass", texMetres: 3, detail: .35 },            // lighter grass
  { a: 0x8a5a38, b: 0x9a6a44, scale: .3, tex: "red_laterite_soil_stones", texMetres: 2.5, detail: .5 }, // causeways and yards
  { a: 0x3e3e2a, b: 0x34382a, scale: .2, tex: "brown_mud_leaves_01", texMetres: 3 },                  // black swamp mud
  { a: 0x8a7e6e, b: 0x7a7060, scale: .2, tex: "rocky_terrain_02", texMetres: 3 },
];

export function* build(ctx) {
  const t0 = performance.now(), rnd = rng(5521), group = new THREE.Group(), col = ctx.colliders, b = new Builder(allMaterials()), stats = {};
  group.name = "env-wetland"; FOOTBRIDGES.length = 0;
  ctx.setHeight(height); ctx.setSurface(surface); ctx.roads(roads);
  ctx.zone({ id: "station", kind: "facility", label: "Lake rescue station (fictional)", shape: { type: "circle", x: STATION.x, z: STATION.z, r: 26 }, props: { facility: "base" } });
  ctx.zone({ id: "station-aid", kind: "facility", label: "Rescue station first-aid room (medical)", shape: { type: "circle", x: STATION.x + 14, z: STATION.z + 4, r: 5 }, props: { facility: "medical" } });
  ctx.zone({ id: "helipad", kind: "landing_zone", label: "Helicopter pad (keep clear)", shape: { type: "circle", x: PAD.x, z: PAD.z, r: PAD.r } });
  ctx.zone({ id: "village", kind: "settlement", label: "Mound village", shape: { type: "circle", x: VILLAGE.x, z: VILLAGE.z, r: 30 } });
  ctx.zone({ id: "landing", kind: "public_space", label: "Fishing landing", shape: { type: "circle", x: LANDING.x, z: LANDING.z, r: 14 } });
  ctx.zone({ id: "swamp", kind: "area", label: "Papyrus swamp (soft ground, floods after rain)", shape: { type: "rect", x0: -280, z0: 60, x1: 280, z1: 200 }, props: { mudOnRain: true } });
  // one controlled water body: the lagoon and the channels together (a polygon each, same level)
  const lagoon = []; for (let x = -320; x <= 320; x += 20) lagoon.push([x, 150 + 25 * Math.sin(x * .013) + 15 * noise(x * .01, 3) + 4]);
  lagoon.push([320, 420], [-320, 420]);
  ctx.water({ id: "lagoon", label: "Lagoon", shape: { type: "poly", pts: lagoon }, level: -.35, min: -1.2, max: 1.6, runoff: { k: .06, tau: 7000, bank: .9 } });
  CHANNELS.forEach((c, i) => ctx.water({ id: "channel-" + i, label: "Marsh channel", shape: { type: "poly", pts: stripPolygon(c, 6) }, level: -.35, min: -1.2, max: 1.6, runoff: { k: .06, tau: 7000, bank: .9 } }));
  yield "Terrain";

  // ----- Rescue station: boathouse, office with radio mast, first-aid room, store, flag; helicopter pad
  const ys = height(STATION.x, STATION.z);
  const blk = (x, z, w, d, key, color, roof, rot = 0) => {
    const base = place(x, height(x, z), z, rot);
    b.add("stone", boxGeo(w + .3, 1.2, d + .3), at(base, 0, -.4, 0)); b.add(key, boxGeo(w, 3, d), at(base, 0, 1.7, 0), color);
    const rise = gableRoof(b, base, w, d, 3.2, .3, roof); for (const s of [1, -1]) b.add(key, gable(d, rise), at(base, s * w / 2, 3.2, 0, 0, s * Math.PI / 2, 0), color);
    b.add("wood", boxGeo(1.1, 2.1, .08), at(base, 0, 1.25, d / 2 + .02)); col.box(x, z, w + .3, d + .3, rot, "building"); b.count++;
  };
  blk(STATION.x - 12, STATION.z - 6, 12, 7, "plaster", 0xe6e1d6, "ironGalv");      // office and radio room
  blk(STATION.x + 14, STATION.z + 4, 7, 5, "plaster", 0xf0f0e8, "ironGalv");        // first-aid room
  blk(STATION.x - 2, STATION.z + 16, 10, 8, "wood", undefined, "ironRust");          // boathouse
  b.add("metal", new THREE.CylinderGeometry(.07, .12, 16, 6), at(place(STATION.x - 18, ys, STATION.z - 10), 0, 8, 0)); col.circle(STATION.x - 18, STATION.z - 10, .2, "post");
  b.add("paint", boxGeo(.9, .28, .03), at(place(STATION.x + 14, ys, STATION.z + 6.6), 0, 3.6, 0), 0x2f8f3e); b.add("paint", boxGeo(.28, .9, .03), at(place(STATION.x + 14, ys, STATION.z + 6.6), 0, 3.6, 0), 0x2f8f3e);
  ctx.interaction({ id: "station-radio", kind: "notice_board", label: "Radio room", x: STATION.x - 12, z: STATION.z - 2, radius: 1.8, prompt: "Read the lake weather and water-level bulletin (fictional)" });
  ctx.interaction({ id: "station-aid", kind: "medical", label: "First-aid room", x: STATION.x + 14, z: STATION.z + 7.5, radius: 1.6, prompt: "Check the stretchers and the first-aid kits (training content)" });
  ctx.interaction({ id: "lake-gauge", kind: "gauge", label: "Lake level gauge", x: STATION.x + 4, z: STATION.z + 26, radius: 1.6, prompt: "Read the lake level",
    use: env => ({ message: "Lagoon level " + env.waters.get("lagoon").level.toFixed(2) + " m. Marsh paths flood above 0.6 m." }) });
  b.add("paint", boxGeo(.15, 2.4, .15), at(place(STATION.x + 4, height(STATION.x + 4, STATION.z + 26), STATION.z + 26), 0, 1.2, 0), 0xe8e8e0);
  const padG = new THREE.CircleGeometry(PAD.r - 1, 28); padG.rotateX(-Math.PI / 2);
  b.add("concrete", padG, at(place(PAD.x, 3.24, PAD.z), 0, 0, 0), 0xb8b4a8);
  for (const [w, d, x] of [[.9, 7, -2.2], [.9, 7, 2.2], [3.5, .9, 0]]) b.add("paint", boxGeo(w, .02, d), at(place(PAD.x + x, 3.26, PAD.z), 0, 0, 0), 0xf0f0e8);
  for (const [x, z] of [[STATION.x - 12, STATION.z - 2], [STATION.x + 14, STATION.z + 7], [STATION.x - 2, STATION.z + 21]]) ctx.lamp({ kind: "building", x, y: 3, z, range: 12 });
  // ----- Mound village: round houses with thatch-like roofs (cones) and a few plaster houses
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * 6.28 + rnd() * .3, r = 12 + rnd() * 12, x = VILLAGE.x + Math.cos(a) * r, z = VILLAGE.z + Math.sin(a) * r, y = height(x, z);
    if (i % 3 === 0) { house(b, x, y, z, a + Math.PI / 2, { w: 6.5, d: 4.8, style: "plaster", roof: "ironRust", rnd }); col.box(x, z, 7, 5.3, a + Math.PI / 2, "building"); continue; }
    b.add("adobe", new THREE.CylinderGeometry(2.4, 2.4, 2.4, 12), at(place(x, y, z), 0, 1.2, 0), 0xb89a70);
    b.add("canvas", new THREE.ConeGeometry(3.1, 2.4, 12), at(place(x, y, z), 0, 3.5, 0), 0x8a7a48);
    col.circle(x, z, 2.5, "building");
  }
  // ----- Fishing landing: canoes on the shore, drying racks, a shelter
  const yl = height(LANDING.x, LANDING.z);
  for (let i = 0; i < 5; i++) { const cg = new THREE.CapsuleGeometry(.45, 5.5, 2, 8); cg.rotateX(Math.PI / 2); cg.scale(1, .45, 1); b.add("wood", cg, at(place(LANDING.x - 8 + i * 3.5, Math.max(yl, -.2), LANDING.z + 9 + (i % 2) * 2, .2 - i * .1), 0, .2, 0)); }
  for (let i = 0; i < 3; i++) { const p = place(LANDING.x + 6, yl, LANDING.z - 4 + i * 3); b.add("wood", boxGeo(4, .06, .06), at(p, 0, 1.2, 0)); for (const s of [-1, 1]) b.add("wood", boxGeo(.08, 1.2, .08), at(p, s * 2, .6, 0)); col.box(LANDING.x + 6, LANDING.z - 4 + i * 3, 4, .3, 0, "post"); }
  ctx.interaction({ id: "landing-board", kind: "notice_board", label: "Landing notice board", x: LANDING.x - 4, z: LANDING.z - 3, radius: 1.6, prompt: "Read the fishing rules and storm warning flags (fictional)" });
  b.add("wood", boxGeo(1.6, 1.1, .06), at(place(LANDING.x - 4, yl, LANDING.z - 4), 0, 1.3, 0));
  // ----- Plank footbridges where the causeways cross channels
  for (const net of [roads]) for (const r of net.roads) for (let i = 0; i < r.pts.length - 1; i++) {
    const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1], mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    if (chanDist(mx, mz) < 6 && !FOOTBRIDGES.some(([fx, fz]) => Math.hypot(fx - mx, fz - mz) < 12)) {
      FOOTBRIDGES.push([mx, mz]); const rot = Math.atan2(x1 - x0, z1 - z0);
      b.add("wood", boxGeo(r.width + .6, .15, 13), at(place(mx, 1.25, mz, rot), 0, 0, 0));
      for (const s of [-1, 1]) b.add("wood", boxGeo(.08, .9, 13), at(place(mx, 1.25, mz, rot), s * (r.width / 2 + .3), .5, 0));
    }
  }
  yield "Station and village";

  // ----- Vegetation: papyrus, reeds, raffia palms and stilt-rooted trees in the flooded forest, fig trees on the mounds
  const B = { x0: -280, z0: -280, x1: 280, z1: 280 }, tier = quality.tier, D = { low: .55, medium: 1, high: 1.3 }[tier] ?? .55, n = k => Math.round(k * D), rich = tier !== "low";
  const clear = (x, z, c = 3) => roads.dist(x, z) > c && Math.hypot(x - STATION.x, z - STATION.z) > 30 && Math.hypot(x - VILLAGE.x, z - VILLAGE.z) > 28 && Math.hypot(x - LANDING.x, z - LANDING.z) > 14 && Math.hypot(x - PAD.x, z - PAD.z) > PAD.r + 12;
  const S = {
    papyrus: scatter(rnd, { low: 260, medium: 700, high: 1100 }[tier] ?? 260, B, (x, z) => clear(x, z, 2) && swamp(x, z) && height(x, z) > -.9, 2.2),
    palm: scatter(rnd, n(260), B, (x, z) => clear(x, z) && (lakeDist(x, z) > 45 && lakeDist(x, z) < 110 || chanDist(x, z) > 10 && chanDist(x, z) < 30) && height(x, z) > -.2, 6),
    stilt: scatter(rnd, n(220), B, (x, z) => clear(x, z) && lakeDist(x, z) > 35 && lakeDist(x, z) < 90 && height(x, z) > -.4, 7),
    fig: scatter(rnd, n(26), B, (x, z) => clear(x, z) && lakeDist(x, z) > 110, 30),
    canopy: scatter(rnd, n(240), B, (x, z) => clear(x, z) && lakeDist(x, z) > 120 && z < -60, 7),
    tallGrass: scatter(rnd, n(rich ? 1800 : 1000), { x0: -200, z0: -200, x1: 200, z1: 200 }, (x, z) => clear(x, z, 2) && !swamp(x, z) && height(x, z) > .6, 2.4),
  };
  const SCALE = { papyrus: [.8, 1.3], palm: [.8, 1.2], stilt: [.8, 1.2], fig: [.8, 1.1], canopy: [.8, 1.2], tallGrass: [.7, 1.2] };
  for (const [name, pts] of Object.entries(S)) { group.add(plant(name, pts, height, rnd, { scale: SCALE[name], col: name === "papyrus" || name === "tallGrass" ? null : col, cell: 520, shadowCell: 120, shadows: ["palm", "stilt", "fig", "canopy"].includes(name) && (rich || name !== "stilt") })); stats[name] = pts.length; }
  // water lilies on the lagoon edge, reed tufts everywhere wet
  const lilyG = new THREE.CircleGeometry(.5, 7); lilyG.rotateX(-Math.PI / 2);
  const lilies = scatter(rnd, n(700), { x0: -280, z0: 100, x1: 280, z1: 280 }, (x, z) => lakeDist(x, z) < -2 && lakeDist(x, z) > -40);
  group.add(instanced(lilyG, new THREE.MeshStandardMaterial({ color: 0x3f6a2a, roughness: .6 }), lilies.map(([x, z]) => mtx(x, -.33, z, rnd() * 7, .6 + rnd() * .8)), false, 260));
  const reed = mergeGeometries([0, 1].map(i => { const g = new THREE.PlaneGeometry(.7, 1.1); g.translate(0, .55, 0); g.rotateY(i * Math.PI / 2); return g; }));
  const reeds = scatter(rnd, rich ? 4200 : 3200, { x0: -180, z0: -120, x1: 180, z1: 220 }, (x, z) => clear(x, z, 1) && (swamp(x, z) || height(x, z) < 1.2));
  group.add(instanced(reed, leafMaterial(tuftTex(["#6a7a3a", "#7a8a42", "#5a6a32", "#8a8a4a"], 523), .12), reeds.map(([x, z]) => mtx(x, Math.max(height(x, z), -.3), z, rnd() * 7, .6 + rnd() * .7)), false, 200));
  const shrubs = scatter(rnd, n(700), B, (x, z) => clear(x, z, 1.5) && !swamp(x, z) && height(x, z) > .8, 3);
  group.add(instanced(crossedCards(5, 1.5, rnd, .45, .2, .8), leafMaterial(foliageTex(527, ["#4f6a2a", "#5f7a32", "#3f5a22"], true), .02), shrubs.map(([x, z]) => mtx(x, height(x, z) - .05, z, rnd() * 7, .7 + rnd() * .8)), false, 260));
  Object.assign(stats, { lilies: lilies.length, reeds: reeds.length, shrubs: shrubs.length, footbridges: FOOTBRIDGES.length });
  yield "Vegetation";

  CHANNELS.forEach((c, i) => ctx.sound({ id: "channel-" + i, kind: "stream", x: c[Math.floor(c.length / 2)][0], z: c[Math.floor(c.length / 2)][1], radius: 30, volume: .3 }));
  ctx.sound({ id: "lake-wind", kind: "wind", x: 0, z: 200, radius: 160, volume: .5 });
  group.userData.motorPool = { base: [6, -30], lz: [PAD.x, PAD.z], aid: [STATION.x + 14, STATION.z + 8], aidLz: [PAD.x, PAD.z], park: [[STATION.x - 20, STATION.z - 24], [STATION.x - 12, STATION.z - 26], [STATION.x - 4, STATION.z - 28], [STATION.x + 6, STATION.z - 30], [STATION.x + 14, STATION.z - 30], [-8, -110], [8, -130]] };
  group.userData.life = {
    routes: roads.routes((x, z) => height(x, z) > .6, { maxFromCentre: 220, minLen: 15, edge: .7 }),
    chats: [[VILLAGE.x, VILLAGE.z, 0], [VILLAGE.x + 6, VILLAGE.z - 4, 2], [LANDING.x, LANDING.z, 1], [STATION.x - 6, STATION.z, 3]],
    work: [[LANDING.x + 4, LANDING.z, 1], [LANDING.x - 6, LANDING.z + 6, 2], [STATION.x - 2, STATION.z + 10, 0], [VILLAGE.x - 8, VILLAGE.z + 6, 3]],
  };
  const terrain = buildTerrain({ height, splat, center: [0, 0], palette: PALETTE, extent: 1300, fine: 3, fineHalf: 160 });
  terrain.name = "terrain";
  group.add(terrain, b.finish());
  group.userData.stats = { ...stats, buildings: b.count, terrain: terrain.userData.stats, buildMs: Math.round(performance.now() - t0) };
  yield "Terrain mesh";
  void LAKE_EDGE;
  return group;
}
