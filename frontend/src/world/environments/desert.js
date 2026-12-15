// SIMULATED ENVIRONMENT: arid basin with a waystation (fictional; not a real place).
// A gravel plain with a small waystation (adobe buildings you can enter, a walled compound, a well, a water
// tower, shade shelters and tents), a dune field to the east, sandstone mesas and boulders to the west and a dry
// wadi (riverbed) to the south. The wadi is a level-controlled water body kept below its bed: Phase 5 can bring a
// flash flood down it. Dust drifts in the wind (one particle system that follows the camera).
import * as THREE from "three";
import { fbm, noise, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, place, at, shell, addWalls, wall } from "../buildings.js";
import { allMaterials, boxGeo } from "../materials.js";
import { RoadNetwork } from "../roads.js";
import { instanced, mtx, crossedCards, leafMaterial, foliageTex, tuftTex, bananaLeaf, bananaLeafTex, wind } from "../vegetation.js";
import { lineDist, stripPolygon, smoothLine, scatter, trunkGeo, rocks } from "./common.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cam } from "../../render/scene.js";
import { quality } from "../../render/quality.js";

export const info = {
  id: "desert",
  name: "Arid basin waystation",
  note: "Simulated environment: fictional location, not a real site",
  summary: "A gravel plain with a small waystation (enterable adobe buildings, well, water tower, tents), a dune field, sandstone mesas and a dry riverbed that can flood.",
  climate: "Hot and dry: 14 °C at night to 38 °C by day, little rain",
  size: "About 500 x 500 m explorable",
  features: ["Waystation with well and water tower", "Dune field", "Sandstone mesas", "Dry riverbed (flash floods in Phase 5)", "Drifting dust"],
  stages: 6,
};

const STATION = { x: 0, z: 0, r: 45 };
const WADI = smoothLine([[-320, 150], [-200, 120], [-90, 135], [0, 110], [90, 140], [200, 120], [320, 160]], 2);
const TRACKS = [
  { id: "main-track", width: 5, surface: "gravel", pts: smoothLine([[-300, -40], [-150, -20], [-40, -6], [40, 4], [160, -10], [300, -30]], 1) },
  { id: "well-track", width: 3, surface: "gravel", pts: [[0, 0], [0, 60], [8, 100]] },
  { id: "dune-track", width: 3, surface: "sand", pts: smoothLine([[60, 2], [110, -40], [160, -110], [190, -190]], 1) },
];
const tracks = new RoadNetwork(TRACKS);
const wadiDist = (x, z) => lineDist(x, z, WADI);
const stationDist = (x, z) => Math.hypot(x - STATION.x, z - STATION.z);
const duneMask = (x, z) => smoothstep(60, 160, x + (fbm(x * .004, z * .004, 2) - .5) * 120) * (1 - smoothstep(90, 140, z));
const mesaMask = (x, z) => smoothstep(.55, .62, fbm(x * .006 - 30, z * .006 + 8, 3)) * smoothstep(-80, -150, x);

export function height(x, z) {
  let h = (fbm(x * .008 + 2, z * .008, 3) - .5) * 3;                           // gently rolling gravel plain
  // dunes: long crests across the wind (wind from the east), sharp lee side
  const along = x * .03 + z * .012 + fbm(x * .01, z * .01, 2) * 3, c = along - Math.floor(along);
  const dune = (c < .7 ? smoothstep(0, .7, c) : 1 - smoothstep(.7, 1, c)) * (6 + fbm(x * .006 + 5, z * .006, 3) * 10);
  h += dune * duneMask(x, z);
  // mesas: flat-topped sandstone blocks with steep sides and a little erosion
  const m = mesaMask(x, z);
  if (m > 0) h += m * (24 + fbm(x * .02, z * .02, 2) * 6);
  h += smoothstep(200, 600, Math.hypot(x, z)) * fbm(x * .003 + 7, z * .003, 4) * 140;   // distant ranges
  // dry wadi bed, about 2.5 m below the plain
  const w = wadiDist(x, z);
  h -= 2.6 * (1 - smoothstep(6, 16, w));
  // the waystation sits on levelled ground
  h = THREE.MathUtils.lerp(h, .4, 1 - smoothstep(STATION.r, STATION.r + 20, stationDist(x, z)));
  return tracks.cut(h, x, z, .12, smoothstep);
}
const slopeAt = (x, z) => Math.hypot(height(x + 1, z) - height(x - 1, z), height(x, z + 1) - height(x, z - 1)) / 2;

// Splat: [loose sand, gravel and tracks, wadi silt, rock]
function splat(x, z, h, slope) {
  const sand = Math.max(duneMask(x, z), smoothstep(.6, .75, fbm(x * .02, z * .02, 2)) * .7);
  const track = 1 - smoothstep(-.5, 1.5, tracks.dist(x, z)), silt = 1 - smoothstep(6, 12, wadiDist(x, z));
  const rock = Math.max(smoothstep(.6, 1, slope), mesaMask(x, z) * smoothstep(.3, .6, slope));
  return [sand * (1 - track), Math.max(track, (1 - stationDist(x, z) / 60) * .6), silt, rock];
}
function surface(x, z) {
  const t = tracks.at(x, z); if (t) return t.surface;
  if (wadiDist(x, z) < 10) return "silt";
  if (slopeAt(x, z) > .8 || mesaMask(x, z) > .5) return "rock";
  if (duneMask(x, z) > .5) return "sand";
  return stationDist(x, z) < STATION.r ? "gravel" : (fbm(x * .02, z * .02, 2) > .62 ? "sand" : "gravel");
}

export const profile = {
  lighting: { turbidity: 9, rayleigh: 1, mie: .012, fogScale: .75, fogTint: 0xd9c4a0, groundDay: 0x8a7050 },
  ambience: "desert",
  weather: ["clear", "overcast", "dust", "storm"],
  climate: { tempDay: 38, tempNight: 14, humidity: .15, surface: "sand" },
  nav: { bounds: { x0: -250, z0: -250, x1: 250, z1: 250 }, cell: 2, maxSlope: .65, radius: .4 },
};
export const spawn = [0, 36];

// Kept darker and more saturated than they look: the desert sun is bright and the tone mapping lightens them.
const PALETTE = [
  { a: 0x9c7a50, b: 0x8e6e48, scale: .1, tex: "rocky_terrain_02", texMetres: 4, detail: .35 },     // gravel plain
  { a: 0xc4985e, b: 0xcfa468, scale: .08 },                                                        // dune sand
  { a: 0x86623e, b: 0x926c44, scale: .3, tex: "red_laterite_soil_stones", texMetres: 2.5, detail: .4 },   // tracks
  { a: 0xa88660, b: 0x9a7a56, scale: .2 },                                                         // wadi silt
  { a: 0x9a5e36, b: 0xa8683c, scale: .15, tex: "rocky_terrain_02", texMetres: 3, detail: .6 },     // sandstone
];
const ADOBE = [0xd2b48c, 0xc9a77c, 0xdcc0a0, 0xbf9a70];

export function* build(ctx) {
  const t0 = performance.now(), rnd = rng(5150), group = new THREE.Group(), col = ctx.colliders, mats = allMaterials(), b = new Builder(mats);
  group.name = "env-desert";
  ctx.setHeight(height); ctx.setSurface(surface); ctx.roads(tracks);
  ctx.zone({ id: "waystation", kind: "settlement", label: "Waystation (fictional)", shape: { type: "circle", x: STATION.x, z: STATION.z, r: STATION.r } });
  ctx.zone({ id: "dunes", kind: "area", label: "Dune field (soft sand)", shape: { type: "rect", x0: 90, z0: -250, x1: 250, z1: 110 } });
  ctx.zone({ id: "wadi", kind: "water", label: "Dry riverbed (flash-flood risk)", shape: { type: "poly", pts: stripPolygon(WADI, 14) }, props: { floodRisk: true } });
  // the wadi: water kept 0.5 m under the bed (dry); a flash flood raises it by up to 3 m
  ctx.water({ id: "wadi", label: "Wadi (dry riverbed)", shape: { type: "poly", pts: stripPolygon(WADI, 15) }, level: -3.2, min: -3.2, max: .6, runoff: { k: .18, tau: 2400, bank: -1.2 } });
  yield "Terrain";

  // ----- Waystation: walled compound with two enterable adobe buildings, a storehouse and a gate
  const cp = place(-14, .4, -18, 0), cw = 34, cd = 24;
  const gate = { at: cw / 2, w: 4, h: 3 };
  for (const [ax, az, bx, bz, ops] of [[-cw / 2, cd / 2, cw / 2, cd / 2, [gate]], [cw / 2, -cd / 2, -cw / 2, -cd / 2, []], [-cw / 2, -cd / 2, -cw / 2, cd / 2, []], [cw / 2, cd / 2, cw / 2, -cd / 2, []]])
    addWalls(col, wall(b, cp, { ax, az, bx, bz, h: 2.4, t: .4, key: "adobe", color: ADOBE[0], openings: ops }));
  const houses = [];
  for (const [lx, lz, w, d, rot] of [[-8, -5, 10, 7, 0], [8, -6, 8, 7, 0], [11, 6, 6, 5, Math.PI / 2]]) {
    const p = place(-14 + lx, .4, -18 + lz, rot);
    const h = shell(b, p, { w, d, sh: 3, wallKey: "adobe", color: ADOBE[Math.floor(rnd() * ADOBE.length)], floorKey: "adobe", roofKey: "adobe",
      front: [{ at: w / 2, w: 1.1, h: 2.1, leaf: true }, { at: 1.6, w: .7, h: .7, sill: 1.3 }, { at: w - 1.6, w: .7, h: .7, sill: 1.3 }],
      partitions: w > 9 ? [{ ax: 0, az: -d / 2, bx: 0, bz: d / 2, door: d / 2 }] : [] });
    addWalls(col, h.walls); houses.push(h);
    for (let k = -w / 2 + 1; k < w / 2; k += 1.4) b.add("wood", new THREE.CylinderGeometry(.07, .07, .8, 5).rotateX(Math.PI / 2), at(p, k, 3.25, d / 2 + .2));   // roof beams
  }
  ctx.interaction({ id: "house-door", kind: "door", label: "Waystation house", x: houses[0].doors[0][0], z: houses[0].doors[0][1], radius: 1.2, prompt: "Open or close the door", states: ["closed", "open"] });
  ctx.zone({ id: "compound", kind: "facility", label: "Walled compound", shape: { type: "rect", x0: -14 - cw / 2, z0: -18 - cd / 2, x1: -14 + cw / 2, z1: -18 + cd / 2 }, props: { facility: "station" } });
  // well with a stone ring and a wooden frame
  const wellP = place(14, .4, 10, 0);
  const ring = new THREE.CylinderGeometry(1.1, 1.2, .8, 14, 1, true);
  b.add("sandstone", ring, at(wellP, 0, .4, 0)); b.add("dark", new THREE.CircleGeometry(1.05, 14).rotateX(-Math.PI / 2), at(wellP, 0, .3, 0));
  for (const s of [-1, 1]) b.add("wood", boxGeo(.14, 2.2, .14), at(wellP, s * 1.2, 1.1, 0));
  b.add("wood", boxGeo(2.6, .14, .14), at(wellP, 0, 2.2, 0));
  col.circle(14, 10, 1.3, "well");
  ctx.interaction({ id: "well", kind: "water_point", label: "Well", x: 14, z: 10, radius: 1.8, prompt: "Draw water (training only)", states: ["idle", "drawing"] });
  // water tower on steel legs
  const tw = place(26, .4, -8, 0);
  for (const [px, pz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) { b.add("metal", boxGeo(.18, 8, .18), at(tw, px, 4, pz)); col.circle(26 + px, -8 + pz, .15, "post"); }
  b.add("paintMetal", new THREE.CylinderGeometry(2, 2, 2.6, 16), at(tw, 0, 9.3, 0), 0xd8d4c8);
  ctx.interaction({ id: "tower-valve", kind: "valve", label: "Water tower valve", x: 26, z: -6, radius: 1.4, prompt: "Open or close the supply valve", states: ["closed", "open"] });
  // shade shelters and tents (generic field accommodation)
  for (const [sx, sz] of [[-2, 22], [12, 26]]) {
    const p = place(sx, .4, sz, 0);
    for (const [px, pz] of [[-3, -2], [3, -2], [-3, 2], [3, 2]]) { b.add("wood", boxGeo(.14, 2.6, .14), at(p, px, 1.3, pz)); col.circle(sx + px, sz + pz, .12, "post"); }
    b.add("canvas", boxGeo(7, .04, 5), at(p, 0, 2.65, 0, .05, 0, 0), 0xc8b490);
  }
  for (let i = 0; i < 6; i++) {
    const tx = -36 + (i % 3) * 9, tz = 16 + Math.floor(i / 3) * 9, p = place(tx, .4, tz, .1);
    for (const s of [1, -1]) b.add("canvas", boxGeo(4.4, .04, 2.6), at(p, 0, 1.1, s * 1.05, s * .75, 0, 0), 0xb8a47c);
    b.add("canvas", boxGeo(.04, 1.8, 2.2), at(p, -2.2, .9, 0), 0xb8a47c);
    col.box(tx, tz, 4.4, 3.6, .1, "tent");
  }
  ctx.sound({ id: "station-generator", kind: "generator", x: 30, z: -16, radius: 32, volume: .7 });
  b.add("darkMetal", boxGeo(2, 1.5, 1.1), at(place(30, .4, -16), 0, .75, 0)); col.box(30, -16, 2, 1.1, 0, "generator");
  for (const [lx, lz] of [[-14, -5.5], [14, 10], [-2, 22], [26, -8]]) ctx.lamp({ kind: "building", x: lx, y: 3, z: lz, range: 11 });
  ctx.interaction({ id: "station-board", kind: "notice_board", label: "Waystation information board", x: 4, z: 6, radius: 1.4, prompt: "Read the water and shade guidance (training content)" });
  b.add("wood", boxGeo(1.6, 1.1, .08), at(place(4, .4, 6), 0, 1.4, 0)); b.add("wood", boxGeo(.1, 1, .1), at(place(4, .4, 6), 0, .5, 0));
  yield "Waystation";

  // ----- Vegetation: acacias, palms at the well, dry shrubs and grass; boulders and outcrops
  const B = { x0: -260, z0: -260, x1: 260, z1: 260 }, CELL = 600;
  const clear = (x, z) => stationDist(x, z) > STATION.r + 4 && tracks.dist(x, z) > 2;
  const acacias = scatter(rnd, 140, B, (x, z) => clear(x, z) && duneMask(x, z) < .3 && mesaMask(x, z) < .2 && (wadiDist(x, z) < 30 || rnd() < .25), 12);
  const shrubs = scatter(rnd, 900, B, (x, z) => clear(x, z) && duneMask(x, z) < .6 && mesaMask(x, z) < .3, 4);
  const tufts = scatter(rnd, 2500, { x0: -160, z0: -160, x1: 160, z1: 160 }, (x, z) => tracks.dist(x, z) > 1 && duneMask(x, z) < .7 && stationDist(x, z) > 8);
  const boulders = scatter(rnd, 320, B, (x, z) => clear(x, z) && (mesaMask(x, z) > .05 || rnd() < .25), 4).map(([x, z]) => [x, z, .4 + rnd() * (mesaMask(x, z) > .05 ? 3 : 1.2)]);
  const bark = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: .95 });
  const flat = crossedCards(10, 4.5, rnd, 3.2, 0, 1); flat.scale(1, .35, 1);    // umbrella-shaped acacia crown
  const at_ = [], ac = [];
  acacias.forEach(([x, z]) => { const y = height(x, z) - .1, s = .8 + rnd() * .5, r = rnd() * 7; at_.push(mtx(x, y, z, r, .14 * s, 4.2 * s, .14 * s)); ac.push(mtx(x, y + 4 * s, z, r, s)); col.circle(x, z, .25, "tree"); });
  group.add(instanced(trunkGeo(), bark, at_, true, CELL));
  group.add(instanced(flat, leafMaterial(foliageTex(61, ["#6a7a3a", "#7a8a44", "#5a6a30", "#8a8a4a"], true), .01), ac, true, CELL));
  // date palms around the well
  const palmLeaves = mergeGeometries([0, 1, 2, 3, 4, 5, 6, 7].map(i => bananaLeaf(3, .5, i / 8 * Math.PI * 2, .3)));
  const pt = [], pl = [];
  for (const [px, pz] of [[19, 14], [10, 15], [18, 5], [8, 4]]) { const H = 6 + rnd() * 3, r = rnd() * 7; pt.push(mtx(px, .3, pz, r, .2, H, .2)); pl.push(mtx(px, .3 + H, pz, r, 1)); col.circle(px, pz, .3, "tree"); }
  group.add(instanced(trunkGeo(), new THREE.MeshStandardMaterial({ color: 0x7a6650, roughness: .95 }), pt, true, CELL));
  group.add(instanced(palmLeaves, leafMaterial(bananaLeafTex(), .03, 0x8aa050), pl, true, CELL));
  const shrubGeo = crossedCards(5, 1.3, rnd, .4, .1, .5);
  group.add(instanced(shrubGeo, leafMaterial(foliageTex(67, ["#8a7a4a", "#7a6a3a", "#9a8a5a", "#6a5a30"], true), .02), shrubs.map(([x, z]) => mtx(x, height(x, z) - .05, z, rnd() * 7, .6 + rnd() * .7)), false, CELL));
  const tuft = mergeGeometries([0, 1].map(i => { const g = new THREE.PlaneGeometry(.8, .4); g.translate(0, .2, 0); g.rotateY(i * Math.PI / 2); return g; }));
  group.add(instanced(tuft, leafMaterial(tuftTex(["#b8a46a", "#a8945a", "#c8b47a", "#8a7a4a"], 71), .1), tufts.map(([x, z]) => mtx(x, height(x, z), z, rnd() * 7, .5 + rnd() * .7)), false, CELL));
  group.add(rocks(boulders, height, new THREE.MeshStandardMaterial({ color: 0xa8784e, roughness: .95, flatShading: true }), col, { cell: CELL, rnd }));
  ctx.sound({ id: "dune-wind", kind: "wind", x: 170, z: -60, radius: 120, volume: 1 });
  ctx.sound({ id: "mesa-wind", kind: "wind", x: -170, z: 20, radius: 90, volume: .8 });
  yield "Vegetation and rocks";

  // ----- Dust: particles drifting downwind around the camera (count follows the quality tier)
  const N = { low: 900, medium: 1600, high: 2600 }[quality.tier] || 900, R = 60;
  const dp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) dp.set([(rnd() - .5) * 2 * R, rnd() * 14, (rnd() - .5) * 2 * R], i * 3);
  const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xd8c4a0, size: .12, transparent: true, opacity: .45, depthWrite: false }));
  dust.frustumCulled = false; dust.name = "dust"; group.add(dust);
  const camPos = new THREE.Vector3();
  ctx.onUpdate((dt, t) => {
    cam.getWorldPosition(camPos);
    dust.position.set(camPos.x, height(camPos.x, camPos.z) - 1, camPos.z);
    const p = dg.attributes.position.array, w = (1 + (wind.strength.value || .6)) * 2.2;
    for (let i = 0; i < N; i++) {
      let x = p[i * 3] - w * dt, y = p[i * 3 + 1] + Math.sin(t * .7 + i) * .15 * dt;
      if (x < -R) x += 2 * R;
      if (y > 14) y = 0;
      p[i * 3] = x; p[i * 3 + 1] = y;
    }
    dg.attributes.position.needsUpdate = true;
  });
  yield "Dust";

  group.userData.life = {
    routes: tracks.routes((x, z) => wadiDist(x, z) > 12, { maxFromCentre: 160, minLen: 15, edge: .8 }),
    chats: [[-2, 20, 0], [12, 24, 2], [6, 8, 1]],
    work: [[16, 12, 3], [-30, 18, 0]],
  };
  group.userData.height = height;
  const terrain = buildTerrain({ height, splat, center: [0, 0], palette: PALETTE, extent: 1300, fine: 3, fineHalf: 160 });
  terrain.name = "terrain";
  group.add(terrain, b.finish());
  group.userData.stats = { buildings: b.count, acacias: acacias.length, shrubs: shrubs.length, tufts: tufts.length, boulders: boulders.length, dust: N, terrain: terrain.userData.stats, buildMs: Math.round(performance.now() - t0) };
  yield "Terrain mesh";
  return group;
}
