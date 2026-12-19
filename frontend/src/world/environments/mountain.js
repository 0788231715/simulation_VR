// SIMULATED ENVIRONMENT: mountain training area with a combat outpost (fictional; not a real place).
// A high ridge running east-west with two summits and a broad saddle between them. A combat outpost sits on the
// saddle; a switchback murram road climbs to it from a farming valley in the south, past terraced fields and banana
// groves. The vegetation changes with height as on the region's real mountains: farmland and woodlots below,
// montane forest with bamboo patches, a heath zone of tree heather hung with beard moss, and alpine moorland with
// giant groundsels, giant lobelias and tussock grass on the summits. A stream falls from the ridge through a ravine
// with a waterfall and a plunge pool; footpaths with a footbridge lead to observation posts on both summits.
// Built for the vehicles (Part D) too: the road is cut into the hillside as a level bench with gentle grades.
import * as THREE from "three";
import { fbm, noise, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, place, at } from "../buildings.js";
import { allMaterials, boxGeo } from "../materials.js";
import { RoadNetwork } from "../roads.js";
import { instanced, mtx, crossedCards, leafMaterial, foliageTex, tuftTex, canvasTex } from "../vegetation.js";
import { plant } from "../trees.js";
import { smoothLine, scatter, rocks } from "./common.js";
import { quality } from "../../render/quality.js";

export const info = {
  id: "mountain",
  name: "Mountain training area and combat outpost",
  note: "Simulated environment: fictional location, not a real site",
  summary: "A high ridge with two summits and a combat outpost on the saddle between them, reached by a switchback road from a farming valley. Terraced fields, montane forest and bamboo, a heath zone and alpine moorland with giant groundsels; a ravine with a waterfall; observation posts on both summits.",
  climate: "Tropical highland: 5-17 °C, often misty; cold and windy on the summits",
  size: "About 600 x 600 m explorable, 170 m from the valley to the summits",
  features: ["Combat outpost on the saddle with helicopter pads", "Switchback road for vehicles", "Observation posts on both summits", "Ravine with a waterfall and footbridge", "Terraces, montane forest, bamboo, heath and alpine moorland"],
  stages: 7,
};

// ----- Layout (metres; +z is south, towards the valley)
const COP = { x: 0, z: -118, w: 140, d: 50 };             // combat outpost (inside the barrier walls)
const PARK = { x0: -66, z0: -136, x1: -32, z1: -100 };     // vehicle park inside the outpost
const PAD = { x: 48, z: -128, r: 10 };                     // helicopter pad (east end of the outpost)
const PAD2 = { x: 50, z: -102, r: 9 };                     // second pad, by the aid post (casualty evacuation)
const AID = { x: 24, z: -102 };                            // aid post tent
const OPW = { x: -185, z: -188 }, OPE = { x: 196, z: -168 };   // observation posts on the two summits
const ridgeZ = x => -150 + 22 * Math.sin(x * .013 + .5);
// the stream: from the ridge east of the outpost down a ravine to the valley; a waterfall part way
const STREAM = smoothLine([[104, -165], [106, -130], [112, -95], [118, -60], [122, -20], [128, 20], [138, 70], [148, 120], [150, 170], [140, 225], [124, 290], [110, 330]], 2);
const ROAD_PTS = smoothLine([[-24, 318], [-10, 252], [10, 205], [104, 180], [-100, 140], [104, 100], [-100, 60], [100, 20], [-92, -20], [64, -55], [10, -76], [0, -92]], 2);
const TRAILS = [
  { id: "west-summit-path", width: 1.8, surface: "path", pts: smoothLine([[-72, -118], [-104, -134], [-140, -160], [-170, -180], [-185, -188]], 1) },
  { id: "east-summit-path", width: 1.8, surface: "path", pts: smoothLine([[72, -118], [92, -126], [122, -140], [160, -158], [196, -168]], 1) },
  { id: "valley-path", width: 2, surface: "path", pts: smoothLine([[-24, 318], [-70, 300], [-120, 290], [-170, 300]], 1) },
];
const HAMLET = [[-80, 300], [-122, 284], [-158, 304], [-104, 320]];   // farmhouses in the valley
const CHECKPOINT = { x: -18, z: 300 };

// A corridor along a line: distance to it and position along it, from a precomputed 2 m grid (fast enough for the
// terrain, which samples the height hundreds of thousands of times).
function corridor(pts, pad = 30, cell = 2) {
  const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  const x0 = Math.min(...xs) - pad, z0 = Math.min(...zs) - pad, W = Math.ceil((Math.max(...xs) + pad - x0) / cell) + 1, H = Math.ceil((Math.max(...zs) + pad - z0) / cell) + 1;
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const D = new Float32Array(W * H), S = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + i * cell, z = z0 + j * cell; let best = 1e9, bs = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) { best = d; bs = cum[k] + t * Math.sqrt(L2); }
    }
    D[j * W + i] = best; S[j * W + i] = bs;
  }
  const look = (A, x, z) => {
    const fx = (x - x0) / cell, fz = (z - z0) / cell, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return null;
    const u = fx - i, v = fz - j, k = j * W + i;
    return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + W] * (1 - u) + A[k + W + 1] * u) * v;
  };
  return { d: (x, z) => look(D, x, z) ?? 1e9, s: (x, z) => look(S, x, z) ?? 0, length: cum[cum.length - 1], cum };
}
const road = corridor(ROAD_PTS), stream = corridor(STREAM);

// ----- Height: the ridge and summits, the saddle, the valley; then the outpost, terraces, ravine and the road bench
function raw(x, z) {
  let h = (fbm(x * .004 + 11, z * .004 - 5, 4) - .5) * 12 + (fbm(x * .03, z * .03, 2) - .5) * 1.4;   // valley floor swells
  const dz = z - ridgeZ(x), prof = dz > 0 ? Math.max(0, 1 - dz / 340) ** 1.4 : Math.exp(-((dz / 90) ** 2));   // steeper on the north face
  const R = 128 * (1 - .45 * Math.exp(-((x / 140) ** 2))) * (.85 + .3 * fbm(x * .008, 3.3, 3));          // the ridge, lowest at the saddle
  const ridged = 1 - Math.abs(2 * fbm(x * .016 + 5, z * .016, 4) - 1);                                  // sharp spurs, gullies between them
  h += R * prof + (ridged - .55) * 42 * prof ** 1.3 + (fbm(x * .05, z * .05, 3) - .5) * 6 * prof;
  const dw = Math.hypot(x - OPW.x, z - OPW.z), de = Math.hypot(x - OPE.x, z - OPE.z);
  h += 62 * Math.exp(-dw / 62) * (.8 + .4 * fbm(x * .03, z * .03, 2)) + 50 * Math.exp(-de / 58) * (.8 + .4 * fbm(x * .03 + 3, z * .03, 2));   // the summits: steep rocky cones
  h += smoothstep(380, 800, Math.hypot(x, z + 60)) * fbm(x * .003 + 9, z * .003, 4) * 170;                 // mountains on the horizon
  return h;
}
const copDist = (x, z) => Math.hypot(Math.max(Math.abs(x - COP.x) - COP.w / 2, 0), Math.max(Math.abs(z - COP.z) - COP.d / 2, 0));
const COP_H = raw(COP.x, COP.z) + 1;
const opLevel = [raw(OPW.x, OPW.z), raw(OPE.x, OPE.z)];
const terraceMask = (x, z, h) => smoothstep(.42, .55, fbm(x * .006 + 20, z * .006, 2)) * smoothstep(6, 12, h) * (1 - smoothstep(40, 52, h)) * smoothstep(20, 40, stream.d(x, z));
const terrace = h => { const step = 2.6, t = h / step, f = t - Math.floor(t); return (Math.floor(t) + smoothstep(.72, 1, f)) * step; };
// the stream bed: a ravine cut into the slope, with a 7 m waterfall
const WF_S = (() => { let best = 1e9, s = 0; for (let i = 0, c = 0; i < STREAM.length; i++) { if (i) c += Math.hypot(STREAM[i][0] - STREAM[i - 1][0], STREAM[i][1] - STREAM[i - 1][1]); const d = Math.hypot(STREAM[i][0] - 120, STREAM[i][1] + 40); if (d < best) { best = d; s = c; } } return s; })();
const ravine = (x, z) => { const d = stream.d(x, z); if (d > 26) return 0; const s = stream.s(x, z); return (1 - smoothstep(3.5, 16, d)) * (8 + 8 * smoothstep(WF_S - .8, WF_S + .8, s) * (1 - smoothstep(WF_S + 40, WF_S + 190, s))); };
// the road: a level bench at a planned height (the hillside height at each bend, straight grades between)
const BENDS = [[-24, 318], [-10, 252], [10, 205], [104, 180], [-100, 140], [104, 100], [-100, 60], [100, 20], [-92, -20], [64, -55], [10, -76], [0, -92]];
const shaped = (x, z) => {   // the ground before the road is cut in
  let h = raw(x, z);
  const tm = terraceMask(x, z, h); if (tm > 0) h = THREE.MathUtils.lerp(h, terrace(h), tm);
  h -= ravine(x, z);
  h = THREE.MathUtils.lerp(h, COP_H, 1 - smoothstep(0, 22, copDist(x, z)));
  for (const [o, lv] of [[OPW, opLevel[0]], [OPE, opLevel[1]]]) h = THREE.MathUtils.lerp(h, lv, 1 - smoothstep(5, 14, Math.hypot(x - o.x, z - o.z)));
  return h;
};
let j0 = 0;
const bendS = BENDS.map(([bx, bz]) => { let best = 1e9, bj = j0; for (let j = j0; j < ROAD_PTS.length; j++) { const d = Math.hypot(ROAD_PTS[j][0] - bx, ROAD_PTS[j][1] - bz); if (d < best) { best = d; bj = j; } } j0 = bj; return road.cum[bj]; }), bendH = BENDS.map(([bx, bz], i) => i === BENDS.length - 1 ? COP_H : shaped(bx, bz));
// no leg steeper than 14 %: from the gate down, then from the valley up (the bank cuts or fills the difference)
for (let i = bendH.length - 2; i >= 0; i--) { const g = .14 * (bendS[i + 1] - bendS[i]); bendH[i] = Math.min(Math.max(bendH[i], bendH[i + 1] - g), bendH[i + 1] + g); }
for (let i = 1; i < bendH.length - 1; i++) { const g = .14 * (bendS[i] - bendS[i - 1]); bendH[i] = Math.min(Math.max(bendH[i], bendH[i - 1] - g), bendH[i - 1] + g); }
const roadH = s => { for (let i = 1; i < bendS.length; i++) if (s <= bendS[i]) return THREE.MathUtils.lerp(bendH[i - 1], bendH[i], (s - bendS[i - 1]) / Math.max(1e-6, bendS[i] - bendS[i - 1])); return bendH[bendH.length - 1]; };
const ROAD_W = 6;

export function height(x, z) {
  let h = shaped(x, z);
  const d = road.d(x, z);
  if (d < ROAD_W / 2 + 14) h = THREE.MathUtils.lerp(roadH(road.s(x, z)), h, smoothstep(ROAD_W / 2 + .5, ROAD_W / 2 + 14, d));   // cut and fill banks
  return trails.cut(h, x, z, .12, smoothstep);
}
const trails = new RoadNetwork(TRAILS);
const tracks = new RoadNetwork([{ id: "outpost-road", width: ROAD_W, surface: "murram", pts: ROAD_PTS }, ...TRAILS]);
const slopeAt = (x, z) => Math.hypot(height(x + 1, z) - height(x - 1, z), height(x, z + 1) - height(x, z - 1)) / 2;

// Splat: [forest floor and moss, murram road, dark soil (terraces, stream banks), rock] over the highland grass base
function splat(x, z, h, slope) {
  const roadW = 1 - smoothstep(ROAD_W / 2 - .5, ROAD_W / 2 + 1.5, road.d(x, z)), path = 1 - smoothstep(.2, 1.4, trails.dist(x, z));
  const forest = smoothstep(42, 55, h) * (1 - smoothstep(95, 110, h)) * (copDist(x, z) > 30 ? 1 : 0) * .8;
  const tm = terraceMask(x, z, raw(x, z)), strip = Math.floor(h / 2.6) % 3, riser = (h / 2.6) % 1 > .75;
  const soil = Math.max(tm * (riser ? .2 : strip === 0 ? .85 : strip === 1 ? .35 : .1), 1 - smoothstep(3, 7, stream.d(x, z)));
  const rock = Math.max(smoothstep(.75, 1.2, slope), smoothstep(150, 185, h) * .45, smoothstep(8, 14, ravine(x, z)) * .8);
  const cop = copDist(x, z) < 1 ? .8 : 0;
  return [forest * (1 - roadW), Math.max(roadW, path * .8, cop), soil * (1 - roadW), rock * (1 - roadW)];
}
function surface(x, z) {
  if (road.d(x, z) < ROAD_W / 2) return "murram";
  if (trails.at(x, z)) return "path";
  if (Math.hypot(x - PAD.x, z - PAD.z) < PAD.r || Math.hypot(x - PAD2.x, z - PAD2.z) < PAD2.r) return "concrete";
  if (copDist(x, z) <= 0) return "gravel";
  if (stream.d(x, z) < 3) return "mud";
  const h = height(x, z);
  if (slopeAt(x, z) > .9 || h > 150) return "rock";
  if (terraceMask(x, z, raw(x, z)) > .5) return "soil";
  if (h > 45 && h < 100) return "moss";
  return "grass";
}

export const profile = {
  lighting: { turbidity: 4, rayleigh: 1.6, mie: .006, fogScale: 1.25, fogTint: 0xb9c3c6, groundDay: 0x5e6a4a },
  ambience: "mountain",
  weather: ["clear", "overcast", "mist", "rain", "storm"],
  climate: { tempDay: 17, tempNight: 5, humidity: .78, surface: "grass" },
  nav: { bounds: { x0: -300, z0: -300, x1: 300, z1: 340 }, cell: 2.5, maxSlope: .8, radius: .4 },
};
export const spawn = [0, -100];

const PALETTE = [
  { a: 0x6e7e48, b: 0x5e7040, scale: .1, tex: "leafy_grass", texMetres: 3, detail: .35 },            // highland grass (base)
  { a: 0x3e5228, b: 0x4a5a30, scale: .14, tex: "forest_leaves_03", texMetres: 3, detail: .45 },       // forest floor and moss
  { a: 0x9a5a34, b: 0xa86a40, scale: .3, tex: "red_laterite_soil_stones", texMetres: 2.5, detail: .5 }, // murram road and paths
  { a: 0x5a3e2a, b: 0x4a3424, scale: .2, tex: "farm_soil", texMetres: 3 },                             // dark soil
  { a: 0x7e7a72, b: 0x6e6a62, scale: .2, tex: "rocky_terrain_02", texMetres: 3 },                      // rock
];
const SAND = [0xb8a07a, 0xae9670, 0xc2aa84];

export function* build(ctx) {
  const t0 = performance.now(), rnd = rng(8123), group = new THREE.Group(), col = ctx.colliders, mats = allMaterials(), b = new Builder(mats);
  const stats = {};
  group.name = "env-mountain";
  ctx.roads(tracks);
  ctx.zone({ id: "cop", kind: "facility", label: "Combat outpost (fictional)", shape: { type: "rect", x0: COP.x - COP.w / 2, z0: COP.z - COP.d / 2, x1: COP.x + COP.w / 2, z1: COP.z + COP.d / 2 }, props: { facility: "base" } });
  ctx.zone({ id: "vehicle-park", kind: "facility", label: "Vehicle park", shape: { type: "rect", ...PARK }, props: { facility: "vehicles" } });
  ctx.zone({ id: "helipad", kind: "landing_zone", label: "Helicopter pad (keep clear)", shape: { type: "circle", x: PAD.x, z: PAD.z, r: PAD.r } });
  ctx.zone({ id: "helipad-2", kind: "landing_zone", label: "Casualty evacuation pad (keep clear)", shape: { type: "circle", x: PAD2.x, z: PAD2.z, r: PAD2.r } });
  ctx.zone({ id: "aid-post", kind: "facility", label: "Aid post (medical)", shape: { type: "circle", x: AID.x, z: AID.z, r: 6 }, props: { facility: "medical" } });
  ctx.zone({ id: "op-west", kind: "area", label: "West summit observation post", shape: { type: "circle", x: OPW.x, z: OPW.z, r: 10 } });
  ctx.zone({ id: "op-east", kind: "area", label: "East summit observation post", shape: { type: "circle", x: OPE.x, z: OPE.z, r: 10 } });
  ctx.zone({ id: "vegetation-zones", kind: "area", label: "Vegetation zones: farmland, montane forest and bamboo, heath, alpine moorland", shape: { type: "rect", x0: -300, z0: -300, x1: 300, z1: 340 }, props: { types: ["farmland", "montane", "bamboo", "heath", "alpine"] } });
  yield "Terrain";

  // ----- the stream: a ribbon of running water down the ravine, the waterfall, a plunge pool and a footbridge
  const wfIdx = STREAM.reduce((best, p, i) => Math.abs(stream.s(p[0], p[1]) - WF_S) < Math.abs(stream.s(STREAM[best][0], STREAM[best][1]) - WF_S) ? i : best, 0);
  const [wx, wz] = STREAM[wfIdx], [nx, nz] = STREAM[Math.min(STREAM.length - 1, wfIdx + 1)], down = Math.atan2(nx - wx, nz - wz);
  const fx = Math.sin(down), fz = Math.cos(down);
  const top = height(wx - fx * 3, wz - fz * 3), poolC = [wx + fx * 7, wz + fz * 7], poolBed = height(...poolC);
  const poolPts = []; for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2, r = 6 + noise(k, 3) * 1.2; poolPts.push([poolC[0] + Math.cos(a) * r, poolC[1] + Math.sin(a) * r]); }
  ctx.water({ id: "plunge-pool", label: "Plunge pool below the waterfall", shape: { type: "poly", pts: poolPts }, level: poolBed + .9, min: poolBed + .4, max: poolBed + 2.2, runoff: { k: .05, tau: 3600, bank: 1.6 } });
  // (the stream bed is flat for 7 m, so the coarse terrain mesh does not hide the water)
  const ribbon = []; const water = new THREE.MeshStandardMaterial({ color: 0x5a7884, roughness: .12, metalness: .25, transparent: true, opacity: .82 });
  for (let i = 0; i < STREAM.length - 1; i++) {
    const [ax, az] = STREAM[i], [bx, bz] = STREAM[i + 1], L = Math.hypot(bx - ax, bz - az), px = -(bz - az) / L, pz = (bx - ax) / L, w = 1.1 + Math.min(1, i / STREAM.length * 2) * .8;
    if (Math.abs(stream.s(ax, az) - WF_S) < 2) continue;   // the falling water is drawn separately
    const q = [[ax + px * w, az + pz * w], [ax - px * w, az - pz * w], [bx + px * w, bz + pz * w], [bx - px * w, bz - pz * w]].map(([x, z]) => [x, height(x, z) + .3, z]);
    ribbon.push(...q[0], ...q[1], ...q[2], ...q[1], ...q[3], ...q[2]);
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.Float32BufferAttribute(ribbon, 3)); rg.computeVertexNormals();
  const ribbonMesh = new THREE.Mesh(rg, water); ribbonMesh.receiveShadow = true; ribbonMesh.name = "stream"; group.add(ribbonMesh);
  const fallTex = canvasTex(64, 256, (x, w, h) => {
    const r = rng(41); x.fillStyle = "rgba(200,220,225,.55)"; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { x.strokeStyle = `rgba(255,255,255,${.3 + r() * .6})`; x.lineWidth = 1 + r() * 2; const sx = r() * w; x.beginPath(); x.moveTo(sx, 0); x.lineTo(sx + (r() - .5) * 4, h); x.stroke(); }
  });
  const fallH = Math.max(3, top - poolBed), fall = new THREE.Mesh(new THREE.PlaneGeometry(3.6, fallH), new THREE.MeshStandardMaterial({ map: fallTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: .3 }));
  fall.position.set(wx + fx * 1.2, poolBed + fallH / 2 + .5, wz + fz * 1.2); fall.rotation.set(-.18, down, 0, "YXZ"); fall.name = "waterfall"; group.add(fall);
  // the rock step: a lip under the falling water and rock walls on both sides
  const px = fz, pz = -fx, rockMat = new THREE.MeshStandardMaterial({ color: 0x6e6a62, roughness: .9, flatShading: true }), crag = [];
  const rock = (ox, oz, y, r, sy = 1) => { const g = new THREE.DodecahedronGeometry(r, 0); g.scale(1.3, sy, 1); g.rotateY(ox + oz); g.translate(wx + ox, y, wz + oz); crag.push(g.toNonIndexed()); col.circle(wx + ox, wz + oz, r, "rock"); };
  rock(-fx * 1.2, -fz * 1.2, top - 1.4, 1.8, .7);                                                     // the lip the water pours over
  for (const sd of [-1, 1]) for (let k = 0; k < 4; k++) { const t = k / 3; rock(px * sd * (3.4 + k * .3) + fx * (t * 6 - 1.5), pz * sd * (3.4 + k * .3) + fz * (t * 6 - 1.5), poolBed + fallH * (1 - t) * .8, 1.6 + (1 - t) * 1.2, 1.4); }   // rock walls either side
  { const cg = mergeTwo(crag[0], crag[1]); let m = cg; for (let k = 2; k < crag.length; k++) m = mergeTwo(m, crag[k]); m.computeVertexNormals(); const mesh = new THREE.Mesh(m, rockMat); mesh.castShadow = mesh.receiveShadow = true; mesh.name = "waterfall-rocks"; group.add(mesh); }
  ctx.zone({ id: "waterfall", kind: "danger", label: "Waterfall: steep wet rock, keep back from the edge", shape: { type: "circle", x: wx, z: wz, r: 7 } });
  ctx.sound({ id: "waterfall", kind: "stream", x: wx + fx * 4, z: wz + fz * 4, radius: 70, volume: 1.6 });
  for (let i = 3; i < STREAM.length; i += 8) ctx.sound({ id: "stream-" + i, kind: "stream", x: STREAM[i][0], z: STREAM[i][1], radius: 36, volume: .7 });
  // footbridge where the east summit path crosses the ravine
  const crossing = (() => { let best = null; const p = TRAILS[1].pts; for (let i = 0; i < p.length; i++) { const d = stream.d(p[i][0], p[i][1]); if (!best || d < best.d) best = { d, x: p[i][0], z: p[i][1], i }; } return best; })();
  const BR = { x: crossing.x, z: crossing.z }, pa = TRAILS[1].pts[Math.max(0, crossing.i - 1)], pb = TRAILS[1].pts[Math.min(TRAILS[1].pts.length - 1, crossing.i + 1)];
  const along = Math.atan2(pb[0] - pa[0], pb[1] - pa[1]) - Math.PI / 2, span = 14, deckY = Math.max(shaped(BR.x + Math.sin(along + Math.PI / 2) * 0, BR.z), (shaped(pa[0], pa[1]) + shaped(pb[0], pb[1])) / 2) + .3;
  const bridge = place(BR.x, 0, BR.z, along);
  b.add("wood", boxGeo(span, .12, 1.8), at(bridge, 0, deckY, 0));
  for (const s of [-1, 1]) {
    b.add("wood", boxGeo(span, .08, .08), at(bridge, 0, deckY + .95, s * .85));
    for (let k = -span / 2; k <= span / 2; k += 2) b.add("wood", boxGeo(.1, .95, .1), at(bridge, k, deckY + .47, s * .85));
  }
  const bridgeHeight = (x, z) => {
    const dx = x - BR.x, dz = z - BR.z, lx = dx * Math.cos(along) - dz * Math.sin(along), lz = dx * Math.sin(along) + dz * Math.cos(along);
    return Math.abs(lx) < span / 2 && Math.abs(lz) < .9 ? deckY + .06 : null;
  };
  ctx.setHeight((x, z) => { const bh = bridgeHeight(x, z); return bh === null ? height(x, z) : Math.max(bh, height(x, z)); });
  ctx.setSurface((x, z) => bridgeHeight(x, z) === null ? surface(x, z) : "timber");
  yield "Stream and waterfall";

  // ----- Combat outpost: barrier walls with gates south (road) and west/east (summit paths), bunkers, tents, pads
  const cop = place(COP.x, COP_H, COP.z, 0), hw = COP.w / 2, hd = COP.d / 2, BH = 2.1, BT = 1.1, GATE = 6;
  const barrier = (ax, az, bx, bz) => {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 1.1)), rot = Math.atan2(-(bz - az), bx - ax);
    for (let i = 0; i < n; i++) { const t = (i + .5) / n; b.add("adobe", boxGeo(1.08, BH, BT), at(cop, ax + (bx - ax) * t, BH / 2, az + (bz - az) * t, 0, rot, 0), SAND[i % 3]); }
    col.box(COP.x + (ax + bx) / 2, COP.z + (az + bz) / 2, L, BT, rot, "wall");
  };
  barrier(-hw, -hd, hw, -hd);                                   // north wall
  barrier(-hw, hd, -GATE, hd); barrier(GATE, hd, hw, hd);       // south wall with the road gate
  barrier(-hw, -hd, -hw, -3); barrier(-hw, 3, -hw, hd);         // west wall with the path gate
  barrier(hw, -hd, hw, -3); barrier(hw, 3, hw, hd);             // east wall with the path gate
  for (const [gx, gz] of [[-GATE - 1, hd], [GATE + 1, hd]]) b.add("wood", boxGeo(1.4, 4.5, 1.4), at(cop, gx, 2.25, gz));   // gate towers
  for (const [gx, gz] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) {   // corner sangars: sandbag walls and a roof
    b.add("adobe", boxGeo(3.4, 2.8, 3.4), at(cop, gx, 1.4, gz), SAND[1]); b.add("ironGalv", boxGeo(4, .12, 4), at(cop, gx, 3.6, gz));
    for (const [px, pz] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) b.add("wood", boxGeo(.14, .8, .14), at(cop, gx + px, 3.2, gz + pz));
    col.box(COP.x + gx, COP.z + gz, 3.4, 3.4, 0, "wall");
  }
  b.add("paintMetal", boxGeo(GATE * 2 - 1, .12, .12), at(cop, 0, 1.05, hd + 1), 0xd8c020);
  ctx.interaction({ id: "cop-gate", kind: "gate", label: "Outpost road gate", x: COP.x, z: COP.z + hd + 2, radius: 2, prompt: "Raise or lower the gate barrier", states: ["lowered", "raised"] });
  const tent = (x, z, w, d, color, tag = "tent") => {
    const p = place(COP.x + x, COP_H, COP.z + z, 0);
    for (const s of [1, -1]) b.add("canvas", boxGeo(w, .04, d * .62), at(p, 0, 1.55, s * d * .27, s * .62, 0, 0), color);
    b.add("canvas", boxGeo(w, 1.1, .04), at(p, 0, .55, d / 2), color); b.add("canvas", boxGeo(w, 1.1, .04), at(p, 0, .55, -d / 2), color);
    for (const s of [1, -1]) b.add("canvas", boxGeo(.04, 2.2, d), at(p, s * w / 2, 1.1, 0), color);
    col.box(COP.x + x, COP.z + z, w, d, 0, tag);
  };
  for (let i = 0; i < 3; i++) tent(-20 + i * 9, -14, 6, 9, 0x5a5f3c);
  tent(10, -12, 9, 7, 0x55603a, "building");                 // command post
  tent(AID.x - COP.x, AID.z - COP.z, 8, 6, 0x5a5f3c, "building");   // aid post
  const flag = place(AID.x - 5, COP_H, AID.z - 4);
  b.add("wood", boxGeo(.08, 4, .08), at(flag, 0, 2, 0)); b.add("paint", boxGeo(1.2, 1.2, .02), at(flag, .62, 3.4, 0), 0xf0f0e8);
  b.add("paint", boxGeo(.84, .26, .03), at(flag, .62, 3.4, 0), 0x2f8f3e); b.add("paint", boxGeo(.26, .84, .03), at(flag, .62, 3.4, 0), 0x2f8f3e);   // green cross (not the protected emblem)
  col.circle(AID.x - 5, AID.z - 4, .1, "post");
  ctx.interaction({ id: "aid-post", kind: "medical", label: "Aid post", x: AID.x, z: AID.z - 4, radius: 1.8, prompt: "Ask the duty medic about casualty handover and altitude illness (training content)" });
  ctx.interaction({ id: "cop-board", kind: "notice_board", label: "Command post map board", x: COP.x + 10, z: COP.z - 7.5, radius: 1.6, prompt: "Read the road movement board and the mountain weather warning (fictional)" });
  b.add("wood", boxGeo(2, 1.3, .08), at(place(COP.x + 10, COP_H, COP.z - 7.4), 0, 1.4, 0));
  b.add("darkMetal", boxGeo(2.2, 1.5, 1.2), at(place(COP.x + 4, COP_H, COP.z - 21), 0, .75, 0)); col.box(COP.x + 4, COP.z - 21, 2.2, 1.2, 0, "generator");
  ctx.sound({ id: "cop-generator", kind: "generator", x: COP.x + 4, z: COP.z - 21, radius: 30, volume: .7 });
  const tw = place(COP.x - 24, COP_H, COP.z - 20);
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add("metal", boxGeo(.14, 3, .14), at(tw, px, 1.5, pz));
  b.add("tank", new THREE.CylinderGeometry(1.4, 1.4, 1.8, 14), at(tw, 0, 3.9, 0)); col.circle(COP.x - 24, COP.z - 20, 1.6, "tank");
  ctx.interaction({ id: "cop-water", kind: "water_point", label: "Outpost water tank", x: COP.x - 24, z: COP.z - 17.8, radius: 1.5, prompt: "Open or close the tap", states: ["closed", "open"] });
  b.add("metal", new THREE.CylinderGeometry(.08, .12, 22, 6), at(place(COP.x + 30, COP_H, COP.z - 20), 0, 11, 0)); col.circle(COP.x + 30, COP.z - 20, .2, "post");   // radio mast
  for (let i = 0; i <= 5; i++) b.add("paint", boxGeo(.15, .02, 9), at(place(PARK.x0 + i * 6.4, COP_H + .03, (PARK.z0 + PARK.z1) / 2), 0, 0, 0), 0xd8d0b0);
  for (const [lx, lz] of [[-20, -10], [10, -8], [AID.x - COP.x, AID.z - COP.z + 4], [-50, 0], [30, 10]]) ctx.lamp({ kind: "building", x: COP.x + lx, y: COP_H + 3, z: COP.z + lz, range: 12 });
  for (const P of [PAD, PAD2]) {
    const g = new THREE.CircleGeometry(P.r - 1, 28); g.rotateX(-Math.PI / 2);
    b.add("concrete", g, at(place(P.x, COP_H + .03, P.z), 0, 0, 0), 0xb8b4a8);
    for (const [w, d, x] of [[.9, 6, -2], [.9, 6, 2], [3.1, .9, 0]]) b.add("paint", boxGeo(w, .02, d), at(place(P.x + x, COP_H + .05, P.z), 0, 0, 0), 0xf0f0e8);
  }
  const sock = place(PAD.x + 14, COP_H, PAD.z - 6);
  b.add("metal", new THREE.CylinderGeometry(.05, .06, 5, 6), at(sock, 0, 2.5, 0)); b.add("paint", new THREE.ConeGeometry(.35, 1.8, 8, 1, true).rotateZ(Math.PI / 2), at(sock, -.9, 4.8, 0), 0xff7a1a);
  col.circle(PAD.x + 14, PAD.z - 6, .1, "post");
  yield "Combat outpost";

  // ----- Observation posts on the summits: a sandbag ring, a small roofed shelter, a marker post
  for (const [o, lv, id, label] of [[OPW, opLevel[0], "op-west", "West summit observation post"], [OPE, opLevel[1], "op-east", "East summit observation post"]]) {
    const p = place(o.x, lv, o.z, 0);
    for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; if (k === 12) continue; b.add("adobe", boxGeo(1.4, 1.1, .6), at(p, Math.cos(a) * 4.2, .55, Math.sin(a) * 4.2, 0, -a + Math.PI / 2, 0), SAND[k % 3]); }
    for (let k = 0; k < 16; k++) if (k !== 12) { const a = k / 16 * Math.PI * 2; col.circle(o.x + Math.cos(a) * 4.2, o.z + Math.sin(a) * 4.2, .55, "wall"); }
    b.add("wood", boxGeo(2.6, .1, 2.2), at(p, -1.2, 2.2, -1.4)); for (const [px, pz] of [[-2.4, -2.4], [0, -2.4], [-2.4, -.4], [0, -.4]]) b.add("wood", boxGeo(.12, 2.2, .12), at(p, px, 1.1, pz));
    b.add("paint", boxGeo(.1, 2.6, .1), at(p, 2.4, 1.3, 2.4), 0xe8e8e0); b.add("paint", boxGeo(.6, .4, .02), at(p, 2.7, 2.4, 2.4), 0xd8c020);
    ctx.interaction({ id, kind: "notice_board", label, x: o.x + 1.5, z: o.z + 1.5, radius: 2, prompt: "Observe: name the landmarks in each sector, the road bends and dead ground (training)" });
    ctx.sound({ id: id + "-wind", kind: "wind", x: o.x, z: o.z, radius: 60, volume: 1 });
  }
  yield "Observation posts";

  // ----- Valley: farmhouses with banana groves and a checkpoint at the foot of the road
  for (const [i, [hx, hz]] of HAMLET.entries()) {
    const hy = height(hx, hz), p = place(hx, hy, hz, i * .7);
    b.add("adobe", boxGeo(7, 2.6, 5), at(p, 0, 1.3, 0), SAND[i % 3]); b.add(i % 2 ? "ironRust" : "ironGalv", boxGeo(7.8, .1, 3.2), at(p, 0, 2.95, -1.2, .3, 0, 0)); b.add(i % 2 ? "ironRust" : "ironGalv", boxGeo(7.8, .1, 3.2), at(p, 0, 2.95, 1.2, -.3, 0, 0));
    b.add("dark", boxGeo(1, 1.9, .06), at(p, 0, .95, 2.52));
    col.box(hx, hz, 7, 5, i * .7, "building");
  }
  { const p = place(CHECKPOINT.x, height(CHECKPOINT.x, CHECKPOINT.z), CHECKPOINT.z, 0);
    b.add("adobe", boxGeo(2.6, 2.4, 2.6), at(p, -6, 1.2, 0), SAND[0]); b.add("ironGalv", boxGeo(3.2, .1, 3.2), at(p, -6, 2.5, 0)); col.box(CHECKPOINT.x - 6, CHECKPOINT.z, 2.6, 2.6, 0, "building");
    ctx.interaction({ id: "checkpoint", kind: "notice_board", label: "Road checkpoint", x: CHECKPOINT.x - 4, z: CHECKPOINT.z + 2, radius: 1.8, prompt: "Read the road rules: one-way traffic on the bends, convoys have priority uphill (training)" }); }
  yield "Valley";

  // ----- Vegetation by height: farmland and woodlots, montane forest and bamboo, heath, alpine moorland
  const B = { x0: -300, z0: -300, x1: 300, z1: 340 };
  const clear = (x, z, c = 3) => copDist(x, z) > 28 && road.d(x, z) > ROAD_W / 2 + c && trails.dist(x, z) > c * .6 && stream.d(x, z) > 4 && HAMLET.every(([hx, hz]) => Math.hypot(x - hx, z - hz) > 9)
    && Math.hypot(x - OPW.x, z - OPW.z) > 14 && Math.hypot(x - OPE.x, z - OPE.z) > 14;
  const H = (x, z) => height(x, z), terr = (x, z) => terraceMask(x, z, raw(x, z)) > .3;
  const bamboo = (x, z) => fbm(x * .01 + 40, z * .01 - 9, 2) > .58;
  const tier = quality.tier, D = { low: .5, medium: 1, high: 1.3 }[tier] ?? .5, rich = tier !== "low", n = k => Math.round(k * D);
  const S = {
    canopy: scatter(rnd, n(900), B, (x, z) => clear(x, z) && !terr(x, z) && ((H(x, z) > 46 && H(x, z) < 92 && !bamboo(x, z)) || (H(x, z) < 40 && fbm(x * .02, z * .02 + 7, 2) > .62)), 7),
    conifer: scatter(rnd, n(1100), B, (x, z) => clear(x, z) && H(x, z) > 58 && H(x, z) < 108 && !bamboo(x, z), 6),
    treeFern: scatter(rnd, n(600), B, (x, z) => clear(x, z, 1.5) && H(x, z) > 50 && H(x, z) < 100, 3),
    bamboo: scatter(rnd, n(420), B, (x, z) => clear(x, z) && H(x, z) > 50 && H(x, z) < 95 && bamboo(x, z), 4.5),
    heath: scatter(rnd, n(1200), B, (x, z) => clear(x, z) && H(x, z) > 92 && H(x, z) < 150, 3.5),
    groundsel: scatter(rnd, n(700), B, (x, z) => clear(x, z) && H(x, z) > 128, 4),
    lobelia: scatter(rnd, n(600), B, (x, z) => clear(x, z, 1.5) && H(x, z) > 125, 3),
    tussock: scatter(rnd, n(rich ? 5000 : 3600), B, (x, z) => clear(x, z, 1) && H(x, z) > 105, 2),
    giantHerb: scatter(rnd, n(360), { x0: -200, z0: 230, x1: 40, z1: 340 }, (x, z) => clear(x, z, 1.5) && HAMLET.some(([hx, hz]) => Math.hypot(x - hx, z - hz) < 30), 3),   // banana groves round the houses
  };
  const SCALE = { canopy: [.75, 1.25], conifer: [.7, 1.2], treeFern: [.5, 1.1], bamboo: [.75, 1.1], heath: [.7, 1.25], groundsel: [.7, 1.2], lobelia: [.7, 1.2], tussock: [.7, 1.3], giantHerb: [1.2, 1.7] };
  const CELL = 300, BIG = ["canopy", "conifer", "heath", "groundsel"];
  for (const [name, pts] of Object.entries(S)) { group.add(plant(name, pts, H, rnd, { scale: SCALE[name], col, cell: CELL * 2, shadowCell: 120, shadows: rich || BIG.includes(name) })); stats[name] = pts.length; }
  if (rich) {   // beard moss hanging from heath and cloud-forest trees
    const list = [...S.heath.filter(() => rnd() < .5).map(([x, z]) => [x, z, 2.5 + rnd() * 2]), ...S.conifer.filter(() => rnd() < .4).map(([x, z]) => [x, z, 6 + rnd() * 5])].map(([x, z, y]) => [x + (rnd() - .5) * 1.5, z + (rnd() - .5) * 1.5, y]);
    const up = new Map(list.map(([x, z, y]) => [x + "," + z, y]));
    group.add(plant("beardMoss", list.map(([x, z]) => [x, z]), (x, z) => H(x, z) + up.get(x + "," + z), rnd, { scale: [.7, 1.1], cell: CELL * 2, sink: 0 })); stats.beardMoss = list.length;
  }
  // crops on the terraces (maize and beans: rows of green tufts), shrubs at forest edges, grass tufts
  const crops = scatter(rnd, n(rich ? 6000 : 3800), { x0: -300, z0: -40, x1: 300, z1: 340 }, (x, z) => clear(x, z, 1) && terraceMask(x, z, raw(x, z)) > .6, 1.6);
  const cropMat = leafMaterial(tuftTex(["#4f7a2a", "#5f8a32", "#6e9a3a", "#3f6a22"], 161), .12);
  const cropGeo = crossedCards(3, 1.4, rnd, .15, .1, .6);
  group.add(instanced(cropGeo, cropMat, crops.map(([x, z]) => mtx(x, H(x, z) - .05, z, rnd() * 7, .8 + rnd() * .5, .9 + rnd() * .6, .8 + rnd() * .5)), false, CELL));
  const shrubs = scatter(rnd, n(1400), B, (x, z) => clear(x, z, 1.5) && !terr(x, z) && H(x, z) < 130, 2.5);
  const shrubMat = leafMaterial(foliageTex(171, ["#3f5a2a", "#4e6a32", "#35502a", "#5a6a3a"], true), .02);
  group.add(instanced(crossedCards(5, 1.5, rnd, .45, .2, .8), shrubMat, shrubs.map(([x, z]) => mtx(x, H(x, z) - .05, z, rnd() * 7, .7 + rnd() * .8)), false, CELL));
  const tufts = scatter(rnd, rich ? 5000 : 3000, { x0: -170, z0: -220, x1: 170, z1: 120 }, (x, z) => road.d(x, z) > ROAD_W / 2 + .5 && trails.dist(x, z) > .8 && copDist(x, z) > 2 && Math.hypot(x - PAD.x, z - PAD.z) > PAD.r && Math.hypot(x - PAD2.x, z - PAD2.z) > PAD2.r && stream.d(x, z) > 2.5);
  group.add(instanced((() => { const g = new THREE.PlaneGeometry(.9, .5); g.translate(0, .25, 0); const g2 = g.clone(); g2.rotateY(Math.PI / 2); return mergeTwo(g, g2); })(),
    leafMaterial(tuftTex(["#7e8e4e", "#6e7e44", "#8e9a5a", "#5e6e3a"], 167), .12), tufts.map(([x, z]) => mtx(x, H(x, z), z, rnd() * 7, .6 + rnd() * .7)), false, CELL));
  // rock outcrops: scattered boulders high up and in the ravine
  const boulders = scatter(rnd, 320, B, (x, z) => clear(x, z, 2) && (H(x, z) > 120 || slopeAt(x, z) > .9 || (stream.d(x, z) > 3 && stream.d(x, z) < 14)), 4).map(([x, z]) => [x, z, .6 + rnd() * 2.4]);
  group.add(rocks(boulders, H, new THREE.MeshStandardMaterial({ color: 0x7e7a72, roughness: .95, flatShading: true }), col, { cell: CELL, rnd }));
  Object.assign(stats, { crops: crops.length, shrubs: shrubs.length, tufts: tufts.length, boulders: boulders.length });
  yield "Vegetation";

  // Vehicles (Part D): where the fleet parks and lands here
  group.userData.motorPool = {
    base: [0, -100],
    lz: [PAD.x, PAD.z],
    aid: [AID.x, AID.z],
    aidLz: [PAD2.x, PAD2.z],
    park: [0, 1, 2, 3, 4].map(i => [PARK.x0 + 3.2 + i * 6.4, (PARK.z0 + PARK.z1) / 2]).concat([[-52, -132], [-40, -132], [-30, 300], [-42, 312], [8, 304], [20, 314], [-56, 318]]),
  };
  group.userData.life = {
    routes: tracks.routes((x, z) => stream.d(x, z) > 6, { maxFromCentre: 260, minLen: 15, edge: .8 }),
    chats: [[COP.x - 8, COP.z - 4, 0], [COP.x + 10, COP.z - 4, 2], [AID.x - 3, AID.z - 6, 1], [HAMLET[0][0] + 6, HAMLET[0][1] + 6, 1]],
    work: [[COP.x + 4, COP.z - 19, 3], [PARK.x0 + 6, PARK.z0 + 2, 0], [COP.x - 24, COP.z - 17, 1], [HAMLET[1][0] + 8, HAMLET[1][1] - 6, 2]],
  };
  group.userData.height = height;
  const terrain = buildTerrain({ height, splat, center: [0, -20], palette: PALETTE, extent: 1500, fine: 3, fineHalf: 180 });
  terrain.name = "terrain";
  group.add(terrain, b.finish());
  group.userData.stats = { ...stats, buildings: b.count, terrain: terrain.userData.stats, buildMs: Math.round(performance.now() - t0) };
  yield "Terrain mesh";
  return group;
}

// two plane geometries as one (the grass tuft)
function mergeTwo(a, b) {
  const pa = a.toNonIndexed(), pb = b.toNonIndexed(), g = new THREE.BufferGeometry();
  for (const k of ["position", "normal", "uv"]) { const A = pa.attributes[k].array, Bv = pb.attributes[k].array, c = new Float32Array(A.length + Bv.length); c.set(A); c.set(Bv, A.length); g.setAttribute(k, new THREE.BufferAttribute(c, pa.attributes[k].itemSize)); }
  return g;
}
