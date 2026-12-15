// SIMULATED ENVIRONMENT: district town (fictional; not a real place, no real buildings or layouts).
// A street grid with asphalt roads and pavements, a public square with a park and fountain, institutional
// buildings with walkable interiors (district office, health centre, school), a covered market hall, rows of
// shops, apartment blocks, a parking area with parked generic cars, street trees, bus shelters and streetlights.
// Streetlights and building lights are registered as lamps (Phase 5 switches them on at night).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fbm, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, place, at, shell, addWalls } from "../buildings.js";
import { allMaterials, boxGeo } from "../materials.js";
import { RoadNetwork, roadRibbons } from "../roads.js";
import { instanced, mtx, crossedCards, leafMaterial, foliageTex } from "../vegetation.js";
import { scatter, trunkGeo } from "./common.js";

export const info = {
  id: "urban",
  name: "District town",
  note: "Simulated environment: fictional location, not a real site",
  summary: "A street grid with a public square and park, a district office and health centre you can walk into, a market hall, shops, apartments, parking and streetlights.",
  climate: "Tropical highland town: 16-27 °C",
  size: "About 400 x 400 m of streets",
  features: ["Enterable district office and health centre", "Public square with fountain", "Market hall", "Parking area", "Streetlights (lit at night)"],
  stages: 6,
};

// ----- Street grid (metres). Avenue along X at z = 0; cross streets along Z.
const XS = [-160, -80, 0, 80, 160], ZS = [-120, 0, 120];
const STREETS = [
  ...ZS.map((z, i) => ({ id: "street-ew-" + i, width: z === 0 ? 12 : 8, surface: "asphalt", pts: [[-200, z], [200, z]] })),
  ...XS.map((x, i) => ({ id: "street-ns-" + i, width: 8, surface: "asphalt", pts: [[x, -200], [x, 200]] })),
];
const streets = new RoadNetwork(STREETS);
const walks = new RoadNetwork(STREETS.map(r => ({ ...r, id: r.id + "-pavement", width: r.width + 6, surface: "pavement" })));
const TOWN = { x0: -200, z0: -200, x1: 200, z1: 200 };
const SQUARE = { x0: -74, z0: -114, x1: -6, z1: -6 };     // park and public square (block west of the centre, north of the avenue)
const PARKING = { x0: 6, z0: 10, x1: 74, z1: 52 };
const inRect = (r, x, z, m = 0) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m;
const rectDist = (x, z, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

export function height(x, z) {
  const d = rectDist(x, z, TOWN);
  let h = (fbm(x * .01 + 4, z * .01 - 2, 3) - .5) * .6 + x * .004;    // nearly flat town, slight fall to the west
  h += smoothstep(10, 300, d) * (fbm(x * .004 - 9, z * .004 + 3, 4) * 120 + d * .05);
  return h;
}

const slopeAt = (x, z) => Math.hypot(height(x + 1, z) - height(x - 1, z), height(x, z + 1) - height(x, z - 1)) / 2;
// Splat: [paved town ground, park grass, bare earth, rock]
function splat(x, z, h, slope) {
  const town = 1 - smoothstep(0, 8, rectDist(x, z, TOWN)), park = inRect(SQUARE, x, z, -2) ? 1 : 0;
  const lots = smoothstep(.5, .7, fbm(x * .03, z * .03, 2));
  return [town * (1 - park) * (.6 + .4 * lots), park, (1 - town) * smoothstep(.55, .7, fbm(x * .02 + 9, z * .02, 2)), smoothstep(.5, .8, slope)];
}
function surface(x, z) {
  if (streets.dist(x, z) < 0) return "asphalt";
  if (walks.dist(x, z) < 0) return "pavement";
  if (inRect(SQUARE, x, z)) return Math.abs(x - (SQUARE.x0 + SQUARE.x1) / 2) < 3 || Math.abs(z - (SQUARE.z0 + SQUARE.z1) / 2) < 3 ? "paving" : "grass";
  if (inRect(PARKING, x, z)) return "asphalt";
  if (inRect(TOWN, x, z)) return "concrete";
  return slopeAt(x, z) > .8 ? "rock" : "grass";
}

export const profile = {
  lighting: { turbidity: 5.5, rayleigh: 1.3, mie: .008, fogScale: .8, fogTint: 0xb4b0a6, groundDay: 0x5a554c },
  ambience: "urban",
  weather: ["clear", "overcast", "mist", "rain"],
  climate: { tempDay: 26, tempNight: 16, humidity: .6, surface: "concrete" },
  nav: { bounds: { x0: -210, z0: -210, x1: 210, z1: 210 }, cell: 1.5, maxSlope: .6, radius: .35 },
};
export const spawn = [-40, -8];

const PALETTE = [
  { a: 0x5d6b3a, b: 0x6e7a44, scale: .1, tex: "leafy_grass", texMetres: 3 },        // grass outside the town
  { a: 0x8e8a82, b: 0x9d9990, scale: .2, tex: "rocky_terrain_02", texMetres: 4, detail: .4 },   // paved ground
  { a: 0x4f7a32, b: 0x5f8a3c, scale: .15, tex: "leafy_grass", texMetres: 2 },        // park lawn
  { a: 0x8a6448, b: 0x9a7254, scale: .2, tex: "red_laterite_soil_stones", texMetres: 3 },   // bare earth
  { a: 0x777570, b: 0x86837a, scale: .2, tex: "rocky_terrain_02", texMetres: 3 },
];
const WALLS = [0xe9e2d2, 0xd8cdb4, 0xcfd6c8, 0xe6d6b8, 0xc9c2b4, 0xe0d0c0, 0xb8c4cc];
const FRONTS = [0x2f6db5, 0x2e8b57, 0xe0b020, 0xc0392b, 0x6a8fbf, 0x8a5a9a];

export function* build(ctx) {
  const t0 = performance.now(), rnd = rng(9090), group = new THREE.Group(), col = ctx.colliders, mats = allMaterials(), b = new Builder(mats);
  group.name = "env-urban";
  ctx.setHeight(height); ctx.setSurface(surface); ctx.roads(streets); ctx.roads(walks);
  ctx.zone({ id: "square", kind: "public_space", label: "Public square and park", shape: { type: "rect", ...SQUARE } });
  ctx.zone({ id: "parking", kind: "parking", label: "Public parking", shape: { type: "rect", ...PARKING } });
  ctx.zone({ id: "town", kind: "settlement", label: "District town (fictional)", shape: { type: "rect", ...TOWN } });
  yield "Terrain";

  // ----- Roads and pavements draped on the terrain
  const pavement = mats.concrete.clone(); pavement.vertexColors = false; pavement.color.set(0xc8c3b8);
  const asphalt = mats.asphalt.clone(); asphalt.polygonOffset = true; asphalt.polygonOffsetFactor = -2; asphalt.polygonOffsetUnits = -2;
  group.add(roadRibbons(THREE, mergeGeometries, walks, height, { pavement }, { lift: .1, step: 4 }));
  group.add(roadRibbons(THREE, mergeGeometries, streets, height, { asphalt }, { lift: .12, step: 4 }));
  // centre line on the avenue and parking bays (thin painted strips)
  for (let x = -196; x < 196; x += 6) b.add("paint", boxGeo(3, .02, .15), at(place(x, height(x, 0) + .13, 0), 0, 0, 0), 0xf2f2ea);
  for (let x = PARKING.x0 + 2; x <= PARKING.x1 - 2; x += 2.8) for (const z of [PARKING.z0 + 3, PARKING.z1 - 3]) b.add("paint", boxGeo(.12, .02, 5), at(place(x, height(x, z) + .14, z), 0, 0, 0), 0xf2f2ea);
  slab(PARKING, .12, "asphalt");
  function slab(r, lift, key, color) { const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2; b.add(key, boxGeo(r.x1 - r.x0, .3, r.z1 - r.z0), at(place(cx, height(cx, cz) + lift - .15, cz), 0, 0, 0), color); }
  yield "Streets";

  // ----- Institutional buildings with walkable interiors
  const enter = (id, label, d, prompt) => ctx.interaction({ id, kind: "door", label, x: d[0], z: d[1], radius: 1.3, prompt, states: ["closed", "open"] });
  // District office: two storeys, reception, offices along a corridor
  const ox = 40, oz = -60, office = place(ox, height(ox, oz), oz, 0);
  const of = shell(b, office, { w: 30, d: 16, storeys: 2, sh: 3.4, wallKey: "concrete", color: 0xe4dccb,
    front: [{ at: 15, w: 2.4, h: 2.6 }, ...[3, 7, 11, 19, 23, 27].map(a => ({ at: a, w: 1.6, h: 1.4, sill: 1 }))],
    back: [3, 9, 15, 21, 27].map(a => ({ at: a, w: 1.6, h: 1.4, sill: 1 })), left: [{ at: 8, w: 1.6, h: 1.4, sill: 1 }], right: [{ at: 8, w: 1.6, h: 1.4, sill: 1 }],
    partitions: [{ ax: -15, az: -2, bx: -4, bz: -2, door: 5 }, { ax: 4, az: -2, bx: 15, bz: -2, door: 6 }, { ax: -8, az: -2, bx: -8, bz: -8, door: 3 }, { ax: 8, az: -2, bx: 8, bz: -8, door: 3 }] });
  addWalls(col, of.walls);
  b.add("wood", boxGeo(4, 1.1, .8), at(office, 0, .7, 2.5)); col.box(ox, oz + 2.5, 4, .8, 0, "furniture");
  b.add("concrete", boxGeo(8, .15, 4), at(office, 0, 3.4, 8.2), 0xcfc8b8); for (const s of [-1, 1]) b.add("concrete", boxGeo(.3, 3.2, .3), at(office, s * 3.8, 1.75, 10));   // entrance canopy
  b.add("paint", boxGeo(6, .7, .1), at(office, 0, 7.6, 8.06), 0x2f4f6f);
  enter("office-door", "District office entrance", of.doors[0], "Open or close the entrance");
  ctx.interaction({ id: "office-reception", kind: "desk", label: "Reception desk (fictional)", x: ox, z: oz + 4.2, radius: 1.5, prompt: "Register as a visitor (training only)" });
  ctx.zone({ id: "district-office", kind: "facility", label: "District office (fictional)", shape: { type: "rect", x0: ox - 15, z0: oz - 8, x1: ox + 15, z1: oz + 8 }, props: { facility: "office" } });
  ctx.lamp({ id: "office-entrance", kind: "building", x: ox, y: height(ox, oz) + 3.2, z: oz + 9.5, range: 12 });
  // Health centre: one storey, waiting room, consultation rooms, a treatment room
  const hx = -120, hz = -60, health = place(hx, height(hx, hz), hz, 0);
  const hc = shell(b, health, { w: 26, d: 14, sh: 3.2, wallKey: "concrete", color: 0xf2f2ee,
    front: [{ at: 13, w: 2.4, h: 2.6 }, ...[4, 8, 18, 22].map(a => ({ at: a, w: 1.5, h: 1.3, sill: 1 }))], back: [{ at: 20, w: 1.2, h: 2.2 }, ...[4, 9, 14].map(a => ({ at: a, w: 1.5, h: 1.3, sill: 1 }))],
    partitions: [{ ax: -13, az: -1, bx: 13, bz: -1, door: 13 }, { ax: -5, az: -1, bx: -5, bz: -7, door: 3 }, { ax: 4, az: -1, bx: 4, bz: -7, door: 3 }] });
  addWalls(col, hc.walls);
  b.add("paint", boxGeo(1.4, 1.4, .1), at(health, 9, 3.9, 7.06), 0x2e8b57); b.add("paint", boxGeo(.4, 1, .12), at(health, 9, 3.9, 7.1), 0xffffff); b.add("paint", boxGeo(1, .4, .12), at(health, 9, 3.9, 7.1), 0xffffff);
  for (let k = -4; k <= 4; k += 2) b.add("wood", boxGeo(1.6, .45, .5), at(health, k, .4, 4));
  enter("health-door", "Health centre entrance", hc.doors[0], "Open or close the entrance");
  ctx.interaction({ id: "health-waiting", kind: "desk", label: "Health centre waiting area", x: hx, z: hz + 3, radius: 2.5, prompt: "Take a waiting number (training only)" });
  ctx.zone({ id: "health-centre", kind: "facility", label: "Health centre (fictional)", shape: { type: "rect", x0: hx - 13, z0: hz - 7, x1: hx + 13, z1: hz + 7 }, props: { facility: "medical" } });
  ctx.sound({ id: "health-generator", kind: "generator", x: hx + 15, z: hz - 9, radius: 30, volume: .7 });
  b.add("darkMetal", boxGeo(2.2, 1.6, 1.2), at(place(hx + 15, height(hx + 15, hz - 9), hz - 9), 0, .8, 0)); col.box(hx + 15, hz - 9, 2.2, 1.2, 0, "generator");
  ctx.lamp({ id: "health-entrance", kind: "building", x: hx, y: height(hx, hz) + 3, z: hz + 8, range: 12 });
  // School: two classroom blocks around a yard (south of the avenue, west)
  for (const [k, sx] of [[0, -132], [1, -108]]) {
    const sp = place(sx, height(sx, 60), 60, Math.PI / 2);
    const sc = shell(b, sp, { w: 22, d: 9, sh: 3.2, wallKey: "plaster", color: k ? 0xe6d6b8 : 0xe9e2d2,
      front: [{ at: 5, w: 1.2, h: 2.2, leaf: true }, { at: 17, w: 1.2, h: 2.2, leaf: true }, ...[2, 8, 11, 14, 20].map(a => ({ at: a, w: 1.6, h: 1.4, sill: .9 }))],
      partitions: [{ ax: 0, az: -4.5, bx: 0, bz: 4.5, door: null }] });
    addWalls(col, sc.walls);
  }
  ctx.zone({ id: "school", kind: "facility", label: "Primary school (fictional)", shape: { type: "rect", x0: -142, z0: 46, x1: -98, z1: 74 }, props: { facility: "school" } });
  yield "Public buildings";

  // ----- Market hall: open steel shed with stalls
  const mx = -40, mz = 60, market = place(mx, height(mx, mz), mz, 0);
  for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) { b.add("metal", boxGeo(.3, 5, .3), at(market, i * 5, 2.5, s * 10)); col.circle(mx + i * 5, mz + s * 10, .25, "post"); }
  b.add("ironGalv", boxGeo(34, .06, 11.5), at(market, 0, 5.4, -5.4, .18, 0, 0)); b.add("ironGalv", boxGeo(34, .06, 11.5), at(market, 0, 5.4, 5.4, -.18, 0, 0));
  for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) { b.add("wood", boxGeo(4, .9, 1.4), at(market, i * 6, .45, s * 4)); col.box(mx + i * 6, mz + s * 4, 4, 1.4, 0, "stall"); }
  ctx.sound({ id: "market", kind: "market", x: mx, z: mz, radius: 55, volume: 1 });
  ctx.interaction({ id: "market-stall", kind: "stall", label: "Market stall", x: mx, z: mz + 2, radius: 2.5, prompt: "Ask about prices (fictional)" });
  ctx.zone({ id: "market", kind: "settlement", label: "Market hall", shape: { type: "rect", x0: mx - 17, z0: mz - 10, x1: mx + 17, z1: mz + 10 } });
  for (let i = -2; i <= 2; i++) ctx.lamp({ id: "market-" + i, kind: "building", x: mx + i * 7, y: height(mx, mz) + 4.6, z: mz, range: 10 });

  // ----- Shops along the avenue (ground floor shop, flat above), apartment blocks in the outer blocks
  let shops = 0;
  for (const bx0 of [-160, 80, 0]) for (const side of [-1, 1]) {
    if (bx0 === 0 && side === 1) continue;      // parking area there
    if (bx0 === 0 && side === -1) continue;     // district office block
    for (let x = bx0 + 13; x < bx0 + 70; x += 12) {
      const z = side * 14, rot = side < 0 ? 0 : Math.PI, y = height(x, z), p = place(x, y, z, rot), storeys = 1 + (rnd() < .5 ? 1 : 0);
      const front = FRONTS[Math.floor(rnd() * FRONTS.length)];
      const sh = shell(b, p, { w: 10.5, d: 9, storeys, sh: 3.3, wallKey: "concrete", color: WALLS[Math.floor(rnd() * WALLS.length)],
        front: [{ at: 3.5, w: 2.2, h: 2.4 }, { at: 7.5, w: 3, h: 1.6, sill: .8 }], back: [{ at: 5, w: 1.2, h: 1.2, sill: 1.1 }] });
      addWalls(col, sh.walls);
      b.add("paint", boxGeo(10.5, .8, .1), at(p, 0, 3, 4.56), front);
      b.add("ironGalv", boxGeo(10.5, .05, 2), at(p, 0, 2.9, 5.5, .12, 0, 0));
      shops++;
    }
  }
  const blocks = [];
  for (const [x0, z0] of [[-160, -120], [-80, -200], [0, -200], [80, -120], [-160, 120], [0, 120], [80, 120], [-80, 120]]) {
    for (let k = 0; k < 2; k++) {
      const x = x0 + 22 + k * 36, z = z0 + (z0 < 0 ? 30 : 40), storeys = 3 + Math.floor(rnd() * 2), y = height(x, z), p = place(x, y, z, 0);
      if (Math.abs(z) > 195) continue;
      const wins = [3, 7, 11, 15, 19].map(a => ({ at: a, w: 1.5, h: 1.4, sill: 1 }));
      const bl = shell(b, p, { w: 22, d: 12, storeys, sh: 3, wallKey: "plaster", color: WALLS[Math.floor(rnd() * WALLS.length)], front: [{ at: 11, w: 1.6, h: 2.3, leaf: true }, ...wins], back: wins });
      col.box(x, z, 22, 12, 0, "building");   // apartments are not enterable: one solid obstacle
      blocks.push([x, z, storeys]);
    }
  }
  yield "Shops and housing";

  // ----- Park and public square: lawns, crossing paths, fountain (a small level-controlled pool), benches
  const cx = (SQUARE.x0 + SQUARE.x1) / 2, cz = (SQUARE.z0 + SQUARE.z1) / 2, cy = height(cx, cz);
  b.add("concrete", boxGeo(SQUARE.x1 - SQUARE.x0, .1, 5), at(place(cx, cy + .05, cz), 0, 0, 0), 0xd8d2c4);
  b.add("concrete", boxGeo(5, .1, SQUARE.z1 - SQUARE.z0), at(place(cx, cy + .05, cz), 0, 0, 0), 0xd8d2c4);
  const ring = new THREE.TorusGeometry(5, .35, 6, 24); ring.rotateX(Math.PI / 2);
  b.add("concrete", ring, at(place(cx, cy + .45, cz), 0, 0, 0), 0xcac2b2);
  b.add("concrete", new THREE.CylinderGeometry(.6, .9, 2.2, 12), at(place(cx, cy, cz), 0, 1.1, 0), 0xcac2b2);
  ctx.water({ id: "fountain", label: "Fountain pool", shape: { type: "circle", x: cx, z: cz, r: 4.8 }, level: cy + .55, min: cy + .1, max: cy + .7 });
  col.circle(cx, cz, 5.3, "fountain");
  ctx.sound({ id: "fountain", kind: "fountain", x: cx, z: cz, radius: 30, volume: .8 });
  ctx.interaction({ id: "fountain-valve", kind: "valve", label: "Fountain pump", x: cx + 6.2, z: cz, radius: 1.3, prompt: "Switch the fountain pump", states: ["on", "off"] });
  ctx.interaction({ id: "square-board", kind: "notice_board", label: "Public information board", x: cx - 8, z: SQUARE.z1 - 2, radius: 1.5, prompt: "Read public notices (fictional)" });
  b.add("wood", boxGeo(2, 1.4, .1), at(place(cx - 8, cy, SQUARE.z1 - 2), 0, 1.4, 0)); b.add("metal", boxGeo(.08, 1.4, .08), at(place(cx - 8, cy, SQUARE.z1 - 2), 0, .7, 0));
  for (const [bx, bz, r] of [[cx - 12, cz - 3.5, 0], [cx + 12, cz - 3.5, 0], [cx - 12, cz + 3.5, Math.PI], [cx + 12, cz + 3.5, Math.PI], [cx - 3.5, cz - 14, Math.PI / 2], [cx + 3.5, cz + 14, -Math.PI / 2]]) {
    const p = place(bx, height(bx, bz), bz, r);
    b.add("wood", boxGeo(1.8, .08, .45), at(p, 0, .45, 0)); b.add("wood", boxGeo(1.8, .4, .06), at(p, 0, .7, -.22)); b.add("metal", boxGeo(1.7, .42, .4), at(p, 0, .2, 0));
  }
  // bus shelters on the avenue
  for (const [bx, bz, r] of [[-110, 9, Math.PI], [110, -9, 0]]) {
    const p = place(bx, height(bx, bz), bz, r);
    b.add("metal", boxGeo(4, .08, 1.8), at(p, 0, 2.5, 0)); b.add("glass", boxGeo(4, 2.2, .05), at(p, 0, 1.3, -.85));
    for (const s of [-1, 1]) b.add("metal", boxGeo(.1, 2.5, .1), at(p, s * 1.9, 1.25, -.8));
    col.box(bx, bz, 4, .3, r, "shelter");
    ctx.interaction({ id: "bus-" + (bx < 0 ? "west" : "east"), kind: "timetable", label: "Bus stop", x: bx, z: bz, radius: 1.8, prompt: "Read the timetable (fictional)" });
  }
  yield "Square and park";

  // ----- Streetlights (one instanced pole and lamp head each), street trees, parked generic cars
  const poles = [], heads = [];
  for (const r of STREETS) {
    const [[ax, az], [bx2, bz2]] = r.pts, len = Math.hypot(bx2 - ax, bz2 - az), ux = (bx2 - ax) / len, uz = (bz2 - az) / len;
    for (let s = 12; s < len - 12; s += 30) for (const side of [-1, 1]) {
      const x = ax + ux * s - uz * side * (r.width / 2 + 1), z = az + uz * s + ux * side * (r.width / 2 + 1);
      if (streets.dist(x, z) < .5 || XS.some(c => Math.abs(x - c) < 6 && Math.abs(r.pts[0][1] - r.pts[1][1]) < 1)) continue;
      const y = height(x, z), rot = Math.atan2(uz * side, -ux * side);   // the lamp arm points over the road
      poles.push(mtx(x, y, z, 0, 1)); heads.push(mtx(x, y, z, rot, 1));
      col.circle(x, z, .15, "lamp-post");
      ctx.lamp({ kind: "street", x, y: y + 6.4, z, range: 16 });
    }
  }
  const poleGeo = new THREE.CylinderGeometry(.07, .1, 6.6, 6, 1, true); poleGeo.translate(0, 3.3, 0);
  const headGeo = boxGeo(.35, .14, 1.1); headGeo.translate(0, 6.5, .45);
  group.add(instanced(poleGeo, mats.metal, poles, true, 1000), instanced(headGeo, mats.lamp, heads, false, 1000));
  const treeSpots = [];
  // street trees on the avenue pavement where no shop canopies are (the park has its own trees)
  for (const z of [-7.6, 7.6]) for (let x = -72; x < 72; x += 12) if (Math.abs(x) > 8 && !(x < 0 && z < 0)) treeSpots.push([x + (rnd() - .5) * 2, z]);
  treeSpots.push(...scatter(rnd, 60, SQUARE, (x, z) => Math.abs(x - cx) > 5 && Math.abs(z - cz) > 5 && Math.hypot(x - cx, z - cz) > 9, 7));
  const crownGeo = crossedCards(12, 3.2, rnd, 1.7, 2.8, 5.6), tt = [], tc = [];
  treeSpots.forEach(([x, z]) => { const y = height(x, z), r = rnd() * 7, s = .85 + rnd() * .4; tt.push(mtx(x, y, z, r, .16, 3.6 * s, .16)); tc.push(mtx(x, y, z, r, s)); col.circle(x, z, .3, "tree"); });
  group.add(instanced(trunkGeo(), new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: .9 }), tt, true, 1000));
  group.add(instanced(crownGeo, leafMaterial(foliageTex(23, ["#2f5a22", "#3d6a2a", "#4a7a30", "#28501c"], false), .01), tc, true, 1000));
  const carBody = boxGeo(4.2, .8, 1.8); carBody.translate(0, .6, 0);
  const carTop = boxGeo(2.3, .6, 1.6); carTop.translate(-.2, 1.3, 0);
  const cars = [], CAR_COLS = [0xe8e8e8, 0x2a2a2a, 0x7a1f1f, 0x1f3f7a, 0x9a9a9a, 0xd8c8a8];
  const carMat = new THREE.MeshStandardMaterial({ roughness: .4, metalness: .5 });
  for (let x = PARKING.x0 + 3.4; x <= PARKING.x1 - 3; x += 2.8) for (const z of [PARKING.z0 + 3, PARKING.z1 - 3]) if (rnd() < .6) {
    const m = mtx(x, height(x, z), z, Math.PI / 2 + (rnd() < .5 ? 0 : Math.PI), 1); cars.push([m, CAR_COLS[Math.floor(rnd() * CAR_COLS.length)]]); col.box(x, z, 1.8, 4.2, 0, "vehicle");
  }
  for (let x = -190; x < 190; x += 9) if (rnd() < .25 && !XS.some(c => Math.abs(x - c) < 8)) { const z = rnd() < .5 ? -4.4 : 4.4; cars.push([mtx(x, height(x, z), z, z < 0 ? 0 : Math.PI, 1), CAR_COLS[Math.floor(rnd() * CAR_COLS.length)]]); col.box(x, z, 4.2, 1.8, 0, "vehicle"); }
  const bodyMesh = new THREE.InstancedMesh(carBody, carMat, cars.length);   // one mesh: each car keeps its own colour
  cars.forEach(([m, c], i) => { bodyMesh.setMatrixAt(i, m); bodyMesh.setColorAt(i, new THREE.Color(c)); });
  bodyMesh.castShadow = bodyMesh.receiveShadow = true; bodyMesh.computeBoundingSphere(); bodyMesh.name = "parked-cars";
  group.add(bodyMesh, instanced(carTop, mats.glass, cars.map(c => c[0]), false, 1000));
  ctx.interaction({ id: "parking-meter", kind: "meter", label: "Parking meter", x: PARKING.x0 + 1, z: PARKING.z0 - 1, radius: 1.3, prompt: "Pay for parking (fictional, no real payment)" });
  b.add("metal", boxGeo(.3, 1.3, .25), at(place(PARKING.x0 + 1, height(PARKING.x0 + 1, PARKING.z0 - 1), PARKING.z0 - 1), 0, .65, 0));
  yield "Streetlights, trees and cars";

  group.userData.life = {
    routes: walks.routes((x, z) => !inRect(PARKING, x, z, 1), { maxFromCentre: 170, minLen: 30, edge: 1.2 }),
    chats: [[cx - 8, cz + 6, 0], [cx + 8, cz - 6, 2], [mx - 4, mz - 12, 0], [mx + 6, mz - 12, 1], [ox - 3, oz + 11, 0]],
    work: [[mx - 6, mz + 4, 0], [mx + 6, mz - 4, 3]],
  };
  group.userData.height = height;
  const terrain = buildTerrain({ height, splat, center: [0, 0], palette: PALETTE, extent: 1300, fine: 4, fineHalf: 220 });
  terrain.name = "terrain";
  group.add(terrain, b.finish());
  group.userData.stats = { buildings: b.count, shops, apartmentBlocks: blocks.length, streetlights: poles.length, trees: treeSpots.length, cars: cars.length, lamps: poles.length + 9, terrain: terrain.userData.stats, buildMs: Math.round(performance.now() - t0) };
  yield "Terrain mesh";
  return group;
}
