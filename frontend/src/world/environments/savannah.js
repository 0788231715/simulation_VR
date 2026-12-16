// SIMULATED ENVIRONMENT: savannah training area with a forward operating base (fictional; not a real place).
// Rolling grassland with scattered umbrella acacias and acacia thickets, rocky hills (kopjes) with candelabra
// euphorbias and termite mounds, a river in the south lined by gallery forest with a papyrus swamp, murram tracks,
// a laterite airstrip for the surveillance UAV, and a forward operating base: earth-filled barrier walls, a gate,
// a vehicle park, a helicopter landing pad, an aid post, a command post, tents, water and a generator.
// Open ground on purpose: it is where the vehicles (Part D) have room to move. The river is a level-controlled
// water body that rises after heavy rain (Phase 5), with a ford where the track crosses it.
import * as THREE from "three";
import { fbm, noise, rng, smoothstep } from "../noise.js";
import { buildTerrain } from "../terrain.js";
import { Builder, place, at } from "../buildings.js";
import { allMaterials, boxGeo } from "../materials.js";
import { RoadNetwork } from "../roads.js";
import { instanced, mtx, crossedCards, leafMaterial, foliageTex, tuftTex } from "../vegetation.js";
import { plant } from "../trees.js";
import { lineDist, stripPolygon, smoothLine, scatter, rocks } from "./common.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { quality } from "../../render/quality.js";

export const info = {
  id: "savannah",
  name: "Savannah training area and forward base",
  note: "Simulated environment: fictional location, not a real site",
  summary: "Open grassland with acacia woodland, rocky hills, a river with gallery forest and papyrus swamp, an airstrip and a forward operating base with a vehicle park, helicopter pad and aid post. Vehicles and aircraft work here.",
  climate: "Tropical savannah: 17-30 °C, a long dry season and short heavy rains",
  size: "About 600 x 600 m explorable",
  features: ["Forward operating base with vehicle park", "Helicopter landing pad and aid post", "Airstrip for the surveillance UAV", "River with gallery forest, papyrus and a ford", "Acacia woodland, rocky hills and termite mounds"],
  stages: 7,
};

// ----- Layout (metres)
const FOB = { x: 0, z: 0, w: 90, d: 70 };                  // forward operating base (inside the barrier walls)
const PARK = { x0: -40, z0: 8, x1: -8, z1: 30 };          // vehicle park inside the base
const PAD = { x: 70, z: -10, r: 13 };                      // helicopter landing pad, outside the east wall
const AID = { x: 24, z: 22 };                              // aid post tent
const STRIP = { x0: 120, x1: 430, z: -70, w: 22 };         // airstrip (along X)
const RIVER = smoothLine([[-420, 190], [-300, 175], [-200, 205], [-90, 185], [0, 200], [90, 230], [200, 215], [320, 240], [420, 230]], 2);
const KOPJES = [[-190, -150, 55, 26], [210, 120, 40, 20], [-60, -260, 45, 22]];   // x, z, radius, height
const TRACKS = [
  { id: "main-track", width: 6, surface: "murram", pts: smoothLine([[-330, -40], [-200, -20], [-100, -8], [-46, -4], [46, 4], [110, -30], [140, -66], [200, -90], [330, -110]], 1) },
  { id: "river-track", width: 5, surface: "murram", pts: smoothLine([[0, 35], [-10, 80], [-30, 130], [-45, 190], [-50, 250], [-40, 320]], 1) },   // crosses the river at a ford
  { id: "hill-track", width: 4.5, surface: "murram", pts: smoothLine([[-100, -8], [-130, -70], [-160, -120]], 1) },
  { id: "pad-track", width: 4, surface: "gravel", pts: [[45, 0], [58, -6]] },
];
const tracks = new RoadNetwork(TRACKS);
const riverDist = (x, z) => lineDist(x, z, RIVER);
const fobDist = (x, z) => Math.hypot(Math.max(Math.abs(x - FOB.x) - FOB.w / 2, 0), Math.max(Math.abs(z - FOB.z) - FOB.d / 2, 0));
const inStrip = (x, z, m = 0) => x > STRIP.x0 - m && x < STRIP.x1 + m && Math.abs(z - STRIP.z) < STRIP.w / 2 + m;
const kopje = (x, z) => { let k = 0; for (const [kx, kz, r, h] of KOPJES) k = Math.max(k, h * smoothstep(r, r * .25, Math.hypot(x - kx, z - kz) + (fbm(x * .05, z * .05, 2) - .5) * 14)); return k; };
const FORD = { x: -45, z: 192 };

export function height(x, z) {
  let h = (fbm(x * .004 + 3, z * .004 - 2, 4) - .5) * 14 + (fbm(x * .02, z * .02, 2) - .5) * 1.6;   // long gentle swells
  h += kopje(x, z);
  h += smoothstep(320, 700, Math.hypot(x, z)) * fbm(x * .003 + 9, z * .003, 4) * 110;                // hills on the horizon
  const r = riverDist(x, z);
  h = THREE.MathUtils.lerp(-2.2 + (fbm(x * .1, z * .1, 2) - .5) * .6, h, smoothstep(5, 34, r));      // river channel and valley
  if (Math.hypot(x - FORD.x, z - FORD.z) < 22) h = THREE.MathUtils.lerp(h, -.9, 1 - smoothstep(10, 22, Math.hypot(x - FORD.x, z - FORD.z)));   // the ford: a shallow gravel bar
  // levelled ground for the base, the landing pad and the airstrip
  h = THREE.MathUtils.lerp(h, 1, 1 - smoothstep(0, 18, fobDist(x, z)));
  h = THREE.MathUtils.lerp(h, 1.2, 1 - smoothstep(PAD.r, PAD.r + 14, Math.hypot(x - PAD.x, z - PAD.z)));
  if (inStrip(x, z, 20)) { const m = 1 - smoothstep(STRIP.w / 2, STRIP.w / 2 + 20, Math.abs(z - STRIP.z)) * 1; h = THREE.MathUtils.lerp(h, 1.5 + (x - STRIP.x0) * .004, m * smoothstep(STRIP.x0 - 20, STRIP.x0, x) * (1 - smoothstep(STRIP.x1, STRIP.x1 + 20, x))); }
  return tracks.cut(h, x, z, .15, smoothstep);
}
const slopeAt = (x, z) => Math.hypot(height(x + 1, z) - height(x - 1, z), height(x, z + 1) - height(x, z - 1)) / 2;

// Splat: [greener grass patches, murram and laterite, river mud, rock] over the dry grass base
function splat(x, z, h, slope) {
  const green = smoothstep(.55, .72, fbm(x * .015 + 4, z * .015, 2)) * .7;
  const track = Math.max(1 - smoothstep(-.5, 1.5, tracks.dist(x, z)), inStrip(x, z) ? 1 : 0, 1 - smoothstep(PAD.r - 2, PAD.r + 2, Math.hypot(x - PAD.x, z - PAD.z)));
  const mud = 1 - smoothstep(10, 22, riverDist(x, z)), rock = Math.max(smoothstep(.5, .9, slope), smoothstep(8, 16, kopje(x, z)) * .8);
  return [green * (1 - track), Math.max(track, fobDist(x, z) < 2 ? .7 : 0), mud, rock];
}
function surface(x, z) {
  const t = tracks.at(x, z); if (t) return t.surface;
  if (inStrip(x, z)) return "murram";
  if (Math.hypot(x - PAD.x, z - PAD.z) < PAD.r) return "concrete";
  if (fobDist(x, z) <= 0) return "gravel";
  if (riverDist(x, z) < 14) return "mud";
  if (slopeAt(x, z) > .7 || kopje(x, z) > 10) return "rock";
  return "grass";
}

export const profile = {
  lighting: { turbidity: 6, rayleigh: 1.3, mie: .008, fogScale: .85, fogTint: 0xc9c6b0, groundDay: 0x8a7a50 },
  ambience: "savannah",
  weather: ["clear", "overcast", "mist", "rain", "storm", "dust"],
  climate: { tempDay: 30, tempNight: 17, humidity: .45, surface: "grass" },
  nav: { bounds: { x0: -300, z0: -300, x1: 300, z1: 300 }, cell: 2.5, maxSlope: .65, radius: .4 },
};
export const spawn = [10, 28];

const PALETTE = [
  { a: 0xa8955a, b: 0x8f8a48, scale: .1, tex: "leafy_grass", texMetres: 3, detail: .35 },            // dry savannah grass (base)
  { a: 0x7a8a44, b: 0x6a7a3a, scale: .12, tex: "leafy_grass", texMetres: 3, detail: .4 },             // greener grass patches
  { a: 0x9a5a34, b: 0xa86a40, scale: .3, tex: "red_laterite_soil_stones", texMetres: 2.5, detail: .5 }, // murram tracks and laterite
  { a: 0x5a4a32, b: 0x4a4028, scale: .2, tex: "brown_mud_leaves_01", texMetres: 3 },                   // river mud
  { a: 0x8a7e6e, b: 0x7a7060, scale: .2, tex: "rocky_terrain_02", texMetres: 3 },                      // rock
];
const SAND = [0xc8ad7c, 0xbfa06e, 0xd0b88a];

export function* build(ctx) {
  const t0 = performance.now(), rnd = rng(7311), group = new THREE.Group(), col = ctx.colliders, mats = allMaterials(), b = new Builder(mats);
  const stats = {};
  group.name = "env-savannah";
  ctx.setHeight(height); ctx.setSurface(surface); ctx.roads(tracks);
  ctx.zone({ id: "fob", kind: "facility", label: "Forward operating base (fictional)", shape: { type: "rect", x0: FOB.x - FOB.w / 2, z0: FOB.z - FOB.d / 2, x1: FOB.x + FOB.w / 2, z1: FOB.z + FOB.d / 2 }, props: { facility: "base" } });
  ctx.zone({ id: "vehicle-park", kind: "facility", label: "Vehicle park", shape: { type: "rect", ...PARK }, props: { facility: "vehicles" } });
  ctx.zone({ id: "helipad", kind: "landing_zone", label: "Helicopter landing pad (keep clear)", shape: { type: "circle", x: PAD.x, z: PAD.z, r: PAD.r } });
  ctx.zone({ id: "aid-post", kind: "facility", label: "Aid post (medical)", shape: { type: "circle", x: AID.x, z: AID.z, r: 7 }, props: { facility: "medical" } });
  ctx.zone({ id: "airstrip", kind: "landing_zone", label: "Airstrip (UAV operations: keep clear)", shape: { type: "rect", x0: STRIP.x0, z0: STRIP.z - STRIP.w / 2, x1: STRIP.x1, z1: STRIP.z + STRIP.w / 2 } });
  ctx.zone({ id: "river", kind: "water", label: "River (rises after heavy rain; ford on the river track)", shape: { type: "poly", pts: stripPolygon(RIVER, 18) }, props: { mudOnRain: true } });
  ctx.zone({ id: "ford", kind: "crossing", label: "River ford (vehicles: check the depth first)", shape: { type: "circle", x: FORD.x, z: FORD.z, r: 14 } });
  KOPJES.forEach(([x, z, r], i) => ctx.zone({ id: "kopje-" + i, kind: "area", label: "Rocky hill (kopje): good observation point", shape: { type: "circle", x, z, r } }));
  ctx.water({ id: "river", label: "River", shape: { type: "poly", pts: stripPolygon(RIVER, 22, t => .85 + .3 * noise(t * 7, 5)) }, level: -.6, min: -1.6, max: 1.8, runoff: { k: .07, tau: 6000, bank: .8 } });
  yield "Terrain";

  // ----- Forward operating base: barrier walls (earth-filled wire-mesh baskets) with a gate on the west and east sides
  const fob = place(FOB.x, 1, FOB.z, 0), hw = FOB.w / 2, hd = FOB.d / 2, BH = 2.1, BT = 1.1;
  const barrier = (ax, az, bx, bz) => {   // a run of barrier baskets from (ax, az) to (bx, bz), base-local
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 1.1)), rot = Math.atan2(-(bz - az), bx - ax);
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      b.add("adobe", boxGeo(1.08, BH, BT), at(fob, x, BH / 2, z, 0, rot, 0), SAND[i % 3]);
    }
    const cx = FOB.x + (ax + bx) / 2, cz = FOB.z + (az + bz) / 2; col.box(cx, cz, L, BT, rot, "wall");
  };
  const GATE = 7;
  barrier(-hw, -hd, hw, -hd); barrier(-hw, hd, hw, hd);
  barrier(-hw, -hd, -hw, -GATE); barrier(-hw, GATE, -hw, hd);          // west wall with the main gate
  barrier(hw, -hd, hw, -GATE); barrier(hw, GATE, hw, hd);              // east wall with the gate to the pad and airstrip
  for (const [gx, gz] of [[-hw, -GATE - 1], [-hw, GATE + 1], [hw, -GATE - 1], [hw, GATE + 1]]) { b.add("wood", boxGeo(1.4, 4.5, 1.4), at(fob, gx, 2.25, gz)); }   // gate towers
  b.add("paintMetal", boxGeo(.12, .12, GATE * 2 - 1), at(fob, -hw - 1, 1.05, 0), 0xd8c020);   // gate barrier pole
  ctx.interaction({ id: "fob-gate", kind: "gate", label: "Base main gate", x: FOB.x - hw - 2, z: FOB.z, radius: 2, prompt: "Raise or lower the gate barrier", states: ["lowered", "raised"] });
  // tents: accommodation rows, command post, aid post (green cross flag), store
  const tent = (x, z, w, d, color, rot = 0, tag = "tent") => {
    const p = place(FOB.x + x, 1, FOB.z + z, rot);
    for (const s of [1, -1]) b.add("canvas", boxGeo(w, .04, d * .62), at(p, 0, 1.55, s * d * .27, s * .62, 0, 0), color);
    b.add("canvas", boxGeo(w, 1.1, .04), at(p, 0, .55, d / 2), color); b.add("canvas", boxGeo(w, 1.1, .04), at(p, 0, .55, -d / 2), color);
    for (const s of [1, -1]) b.add("canvas", boxGeo(.04, 2.2, d), at(p, s * w / 2, 1.1, 0), color);
    col.box(FOB.x + x, FOB.z + z, w, d, rot, tag);
  };
  for (let i = 0; i < 4; i++) tent(-30 + i * 9, -22, 6, 9, 0x5a5f3c);
  tent(16, -20, 10, 7, 0x55603a, 0, "building");                                     // command post
  tent(AID.x, AID.z, 8, 6, 0x5a5f3c, 0, "building");                                 // aid post
  b.add("wood", boxGeo(.08, 4, .08), at(place(AID.x - 5, 1, AID.z - 4), 0, 2, 0));
  b.add("paint", boxGeo(1.2, 1.2, .02), at(place(AID.x - 5, 1, AID.z - 4), .62, 3.4, 0), 0xf0f0e8);
  b.add("paint", boxGeo(.84, .26, .03), at(place(AID.x - 5, 1, AID.z - 4), .62, 3.4, 0), 0x2f8f3e);
  b.add("paint", boxGeo(.26, .84, .03), at(place(AID.x - 5, 1, AID.z - 4), .62, 3.4, 0), 0x2f8f3e);   // green cross flag (not the protected Red Cross emblem)
  col.circle(AID.x - 5, AID.z - 4, .1, "post");
  ctx.interaction({ id: "aid-post", kind: "medical", label: "Aid post", x: AID.x, z: AID.z - 4, radius: 1.8, prompt: "Ask the duty medic about casualty handover (training content)" });
  ctx.interaction({ id: "cp-board", kind: "notice_board", label: "Command post map board", x: FOB.x + 16, z: FOB.z - 15.5, radius: 1.6, prompt: "Read the vehicle movement and airspace board (fictional)" });
  b.add("wood", boxGeo(2, 1.3, .08), at(place(16, 1, -15.4), 0, 1.4, 0));
  // water tank on a stand, generator, a radio mast, a flagpole
  const tw = place(FOB.x + 34, 1, FOB.z - 24, 0);
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add("metal", boxGeo(.14, 3, .14), at(tw, px, 1.5, pz));
  b.add("tank", new THREE.CylinderGeometry(1.4, 1.4, 1.8, 14), at(tw, 0, 3.9, 0)); col.circle(FOB.x + 34, FOB.z - 24, 1.6, "tank");
  ctx.interaction({ id: "fob-water", kind: "water_point", label: "Base water tank", x: FOB.x + 34, z: FOB.z - 21.8, radius: 1.5, prompt: "Open or close the tap", states: ["closed", "open"] });
  b.add("darkMetal", boxGeo(2.2, 1.5, 1.2), at(place(FOB.x + 36, 1, FOB.z + 8), 0, .75, 0)); col.box(FOB.x + 36, FOB.z + 8, 2.2, 1.2, 0, "generator");
  ctx.sound({ id: "fob-generator", kind: "generator", x: FOB.x + 36, z: FOB.z + 8, radius: 34, volume: .7 });
  b.add("metal", new THREE.CylinderGeometry(.08, .12, 18, 6), at(place(FOB.x + 22, 1, FOB.z - 28), 0, 9, 0)); col.circle(FOB.x + 22, FOB.z - 28, .2, "post");
  b.add("wood", new THREE.CylinderGeometry(.05, .06, 8, 6), at(place(FOB.x - 4, 1, FOB.z - 6), 0, 4, 0)); col.circle(FOB.x - 4, FOB.z - 6, .1, "post");
  // vehicle park: gravel hardstanding with painted bay lines (the vehicles themselves come from the fleet)
  for (let i = 0; i <= 5; i++) b.add("paint", boxGeo(.15, .02, 9), at(place(PARK.x0 + i * 6.4, 1.03, (PARK.z0 + PARK.z1) / 2 - 6), 0, 0, 0), 0xd8d0b0);
  for (const [lx, lz] of [[-30, -16], [16, -14], [AID.x, AID.z + 4], [-24, 20], [36, 4]]) ctx.lamp({ kind: "building", x: FOB.x + lx, y: 3, z: FOB.z + lz, range: 12 });
  // helicopter pad: concrete disc with an H, wind sock
  const padG = new THREE.CircleGeometry(PAD.r - 1, 28); padG.rotateX(-Math.PI / 2);
  b.add("concrete", padG, at(place(PAD.x, 1.24, PAD.z), 0, 0, 0), 0xb8b4a8);
  for (const [w, d, x] of [[.9, 7, -2.2], [.9, 7, 2.2], [3.5, .9, 0]]) b.add("paint", boxGeo(w, .02, d), at(place(PAD.x + x, 1.26, PAD.z), 0, 0, 0), 0xf0f0e8);
  const sock = place(PAD.x + 16, height(PAD.x + 16, PAD.z - 8), PAD.z - 8);
  b.add("metal", new THREE.CylinderGeometry(.05, .06, 5, 6), at(sock, 0, 2.5, 0)); b.add("paint", new THREE.ConeGeometry(.35, 1.8, 8, 1, true).rotateZ(Math.PI / 2), at(sock, -.9, 4.8, 0), 0xff7a1a);
  col.circle(PAD.x + 16, PAD.z - 8, .1, "post");
  // airstrip: edge markers and a threshold, a small UAV shelter at the west end
  for (let x = STRIP.x0; x <= STRIP.x1; x += 30) for (const s of [-1, 1]) b.add("paint", boxGeo(.6, .3, .6), at(place(x, height(x, STRIP.z + s * (STRIP.w / 2 + .5)), STRIP.z + s * (STRIP.w / 2 + .5)), 0, .15, 0), 0xf0f0e8);
  for (let k = -3; k <= 3; k++) b.add("paint", boxGeo(6, .02, 1.2), at(place(STRIP.x0 + 8, height(STRIP.x0 + 8, STRIP.z) + .03, STRIP.z + k * 2.6), 0, 0, 0), 0xf0f0e8);
  tent(STRIP.x0 - 14 - FOB.x, STRIP.z - 18 - FOB.z, 10, 8, 0x5e6a48, 0, "building");
  ctx.interaction({ id: "uav-shelter", kind: "notice_board", label: "UAV shelter", x: STRIP.x0 - 14, z: STRIP.z - 13, radius: 1.8, prompt: "Read the UAV launch and recovery checklist (training content)" });
  yield "Forward operating base";

  // ----- Vegetation: savannah, acacia thickets, rocky hills, gallery forest and papyrus along the river
  const B = { x0: -300, z0: -300, x1: 300, z1: 300 };
  const clear = (x, z, c = 3) => fobDist(x, z) > 10 && tracks.dist(x, z) > c && !inStrip(x, z, 12) && Math.hypot(x - PAD.x, z - PAD.z) > PAD.r + 18;
  const thicket = (x, z) => fbm(x * .009 - 7, z * .009 + 3, 3) > .58;
  const tier = quality.tier, D = { low: .55, medium: 1, high: 1.3 }[tier] ?? .55, rich = tier !== "low", n = k => Math.round(k * D);
  const S = {
    acacia: scatter(rnd, n(520), B, (x, z) => clear(x, z) && riverDist(x, z) > 26 && kopje(x, z) < 8 && (thicket(x, z) || rnd() < .35), 9),
    euphorbia: scatter(rnd, n(140), B, (x, z) => clear(x, z) && kopje(x, z) > 4, 6),
    canopy: scatter(rnd, n(420), B, (x, z) => clear(x, z) && riverDist(x, z) > 18 && riverDist(x, z) < 42 && Math.hypot(x - FORD.x, z - FORD.z) > 20, 6),
    fig: scatter(rnd, n(30), B, (x, z) => clear(x, z) && riverDist(x, z) > 20 && riverDist(x, z) < 38, 25),
    palm: scatter(rnd, n(120), B, (x, z) => clear(x, z) && riverDist(x, z) > 17 && riverDist(x, z) < 34, 8),
    papyrus: scatter(rnd, n(900), B, (x, z) => riverDist(x, z) > 10 && riverDist(x, z) < 20 && Math.hypot(x - FORD.x, z - FORD.z) > 18, 2.2),
    tallGrass: scatter(rnd, n(rich ? 2600 : 1600), { x0: -220, z0: -220, x1: 220, z1: 220 }, (x, z) => clear(x, z, 2) && riverDist(x, z) > 10 && kopje(x, z) < 6, 2.5),
  };
  const SCALE = { acacia: [.7, 1.35], euphorbia: [.7, 1.2], canopy: [.8, 1.3], fig: [.8, 1.1], palm: [.8, 1.2], papyrus: [.8, 1.25], tallGrass: [.7, 1.3] };
  const CELL = 300;
  const shadowed = ["acacia", "canopy", "fig", "euphorbia"];
  for (const [name, pts] of Object.entries(S)) { group.add(plant(name, pts, height, rnd, { scale: SCALE[name], col, cell: CELL * 2, shadowCell: 120, shadows: shadowed.includes(name) && (rich || name !== "euphorbia") })); stats[name] = pts.length; }
  // bushes in the thickets and short grass tufts everywhere near the base
  const shrubs = scatter(rnd, n(1200), B, (x, z) => clear(x, z, 1.5) && (thicket(x, z) || kopje(x, z) > 3 || rnd() < .15) && riverDist(x, z) > 10, 2.5);
  const shrubMat = leafMaterial(foliageTex(121, ["#5f6a32", "#6e7a3a", "#4f5a2a", "#7a7a44"], true), .02);
  group.add(instanced(crossedCards(5, 1.5, rnd, .45, .2, .8), shrubMat, shrubs.map(([x, z]) => mtx(x, height(x, z) - .05, z, rnd() * 7, .7 + rnd() * .8)), false, CELL));
  const tufts = scatter(rnd, rich ? 5000 : 3000, { x0: -160, z0: -160, x1: 160, z1: 160 }, (x, z) => tracks.dist(x, z) > .8 && fobDist(x, z) > 2 && !inStrip(x, z, 1) && Math.hypot(x - PAD.x, z - PAD.z) > PAD.r + 2);
  const tuft = mergeGeometries([0, 1].map(i => { const g = new THREE.PlaneGeometry(.9, .5); g.translate(0, .25, 0); g.rotateY(i * Math.PI / 2); return g; }));
  group.add(instanced(tuft, leafMaterial(tuftTex(["#b8a660", "#a8964e", "#c8b46c", "#8f8a46"], 127), .12), tufts.map(([x, z]) => mtx(x, height(x, z), z, rnd() * 7, .6 + rnd() * .7)), false, CELL));
  // termite mounds: red-brown earth cones (obstacles), and boulders on the rocky hills
  const mounds = scatter(rnd, 70, B, (x, z) => clear(x, z) && riverDist(x, z) > 20 && kopje(x, z) < 4, 14);
  const moundGeo = new THREE.ConeGeometry(1, 1, 8, 3); moundGeo.translate(0, .5, 0);
  { const p = moundGeo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + Math.sin(p.getY(i) * 9 + p.getX(i) * 4) * .12; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } moundGeo.computeVertexNormals(); }
  group.add(instanced(moundGeo, new THREE.MeshStandardMaterial({ color: 0x9a5a38, roughness: .95, flatShading: true }), mounds.map(([x, z]) => { const s = .7 + rnd() * .8; col.circle(x, z, s * .9, "rock"); return mtx(x, height(x, z) - .1, z, rnd() * 7, s, s * (1.6 + rnd() * 1.6), s); }), true, CELL));
  const boulders = scatter(rnd, 260, B, (x, z) => clear(x, z) && kopje(x, z) > 3, 4).map(([x, z]) => [x, z, .6 + rnd() * 2.6]);
  group.add(rocks(boulders, height, new THREE.MeshStandardMaterial({ color: 0x8e8474, roughness: .95, flatShading: true }), col, { cell: CELL, rnd }));
  Object.assign(stats, { shrubs: shrubs.length, tufts: tufts.length, termiteMounds: mounds.length, boulders: boulders.length });
  yield "Vegetation";

  ctx.sound({ id: "river-ford", kind: "stream", x: FORD.x, z: FORD.z, radius: 50, volume: 1 });
  for (let i = 4; i < RIVER.length; i += 8) ctx.sound({ id: "river-" + i, kind: "stream", x: RIVER[i][0], z: RIVER[i][1], radius: 40, volume: .6 });
  ctx.sound({ id: "plain-wind", kind: "wind", x: 150, z: -150, radius: 160, volume: .6 });
  ctx.interaction({ id: "ford-gauge", kind: "gauge", label: "Ford depth post", x: FORD.x + 12, z: FORD.z - 8, radius: 1.6, prompt: "Read the ford depth",
    use: env => ({ message: "Water over the ford: " + Math.max(0, env.waters.get("river").level - height(FORD.x, FORD.z)).toFixed(2) + " m (light vehicles: up to 0.7 m; trucks 0.8 m; armour 1.1 m)" }) });
  b.add("paint", boxGeo(.15, 2, .15), at(place(FORD.x + 12, height(FORD.x + 12, FORD.z - 8), FORD.z - 8), 0, 1, 0), 0xe8e8e0);
  yield "River";

  // Vehicles (Part D): where the fleet parks and lands here
  group.userData.motorPool = {
    base: [10, 28],
    lz: [PAD.x, PAD.z],
    aid: [AID.x, AID.z],
    aidLz: [AID.x + 12, FOB.z + hd + 22],
    park: [0, 1, 2, 3, 4].map(i => [PARK.x0 + 3.2 + i * 6.4, (PARK.z0 + PARK.z1) / 2 - 6]).concat([[-34, 48], [-46, 56], [-58, 48], [6, 52], [18, 58], [-70, 30], [30, 60]]),
  };
  group.userData.life = {
    routes: tracks.routes((x, z) => riverDist(x, z) > 14, { maxFromCentre: 200, minLen: 15, edge: .8 }),
    chats: [[FOB.x - 8, FOB.z - 12, 0], [FOB.x + 10, FOB.z - 10, 2], [AID.x - 3, AID.z - 6, 1]],
    work: [[FOB.x + 36, FOB.z + 6, 3], [PARK.x0 + 6, PARK.z0 + 2, 0], [FOB.x + 34, FOB.z - 21, 1]],
  };
  group.userData.height = height;
  const terrain = buildTerrain({ height, splat, center: [0, 0], palette: PALETTE, extent: 1400, fine: 3, fineHalf: 170 });
  terrain.name = "terrain";
  group.add(terrain, b.finish());
  group.userData.stats = { ...stats, buildings: b.count, terrain: terrain.userData.stats, buildMs: Math.round(performance.now() - t0) };
  yield "Terrain mesh";
  return group;
}
