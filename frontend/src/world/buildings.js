// Procedural building kit in a rural Rwandan style (fictional buildings):
// fired-brick or plastered houses with corrugated iron roofs, painted lower bands, verandas,
// small trading-centre shops, kitchen annexes and rainwater tanks.
// All pieces of one material are merged into a single mesh, so a whole village costs a few draw calls.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { materials, boxGeo, paint } from "./materials.js";
import { label } from "../render/labels.js";

const COLOURED = new Set(["plaster", "paint"]);

export class Builder {
  // mats: material library to use (default: the shared village/FIBUA library); keys in it are the part keys
  constructor(mats = null) { this.parts = {}; this.extra = []; this.count = 0; this.mats = mats; }
  add(key, geo, matrix, color) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    if (COLOURED.has(key) || (this.mats && this.mats[key]?.vertexColors)) paint(g, color ?? 0xffffff);
    else g.deleteAttribute("color");
    (this.parts[key] ||= []).push(g);
  }
  // Merge everything into one mesh per material and return a group.
  finish() {
    const grp = new THREE.Group(), mats = this.mats || materials();
    for (const key in this.parts) {
      const m = new THREE.Mesh(mergeGeometries(this.parts[key]), mats[key]);
      m.castShadow = m.receiveShadow = true; m.name = "village-" + key;
      grp.add(m);
    }
    this.extra.forEach(o => grp.add(o));
    return grp;
  }
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), E = new THREE.Euler();
// Placement matrix for a building at (x, y, z) turned by rot about Y
export const place = (x, y, z, rot = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(1, 1, 1));
// Matrix for a part placed at local (x, y, z) with rotation (rx, ry, rz) inside a building at `base`
export function at(base, x, y, z, rx = 0, ry = 0, rz = 0) {
  const local = new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S);
  return M.copy(base).multiply(local).clone();
}

// Triangular gable end (wall material) in the local XY plane, width w, apex height a
export function gable(w, a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-w / 2, 0, 0, w / 2, 0, 0, 0, a, 0], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, w, 0, w / 2, a], 2));
  g.computeVertexNormals();
  return g;
}

// Pitched roof: two corrugated sheets meeting at the ridge, with overhang. Ridge along local X.
export function gableRoof(b, base, w, d, wallH, pitch, key) {
  const over = .45, half = d / 2 + over, slopeLen = half / Math.cos(pitch), rise = (d / 2) * Math.tan(pitch);
  for (const s of [1, -1]) {
    const geo = boxGeo(w + over * 2, .04, slopeLen);
    b.add(key, geo, at(base, 0, wallH + rise - Math.sin(pitch) * slopeLen / 2 + .03, s * Math.cos(pitch) * slopeLen / 2, s * pitch, 0, 0));
  }
  return rise;
}

const WALL_PAINT = [0xe9dfc8, 0xf1e6cf, 0xd9c7a3, 0xe8d3a8, 0xcfd7c4, 0xe6e1d6];
const BAND_PAINT = [0x5b3a29, 0x3e5a7a, 0x2f5f4a, 0x6b4a2b, 0x7a2e25, 0x3b3b3b];
const SHOP_PAINT = [0x2f6db5, 0x2e8b57, 0xe0b020, 0xc0392b, 0x6a8fbf, 0xf2f2ea];

// A homestead house. opts: { w, d, style: "brick" | "plaster", roof: "ironGalv" | "ironRust", rnd }
export function house(b, x, y, z, rot, opts) {
  const { w, d, style, roof, rnd } = opts, h = 2.7, base = new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(0, rot, 0)), S);
  // plinth hides the gap where the ground slopes
  b.add("stone", boxGeo(w + .3, 1.6, d + .3), at(base, 0, -.6, 0));
  const wallKey = style === "brick" ? "brick" : "plaster", wallCol = WALL_PAINT[Math.floor(rnd() * WALL_PAINT.length)];
  b.add(wallKey, boxGeo(w, h, d), at(base, 0, .2 + h / 2, 0), wallCol);
  if (style === "plaster") {   // darker painted lower band, common on rural houses
    b.add("paint", boxGeo(w + .02, .7, d + .02), at(base, 0, .2 + .35, 0), BAND_PAINT[Math.floor(rnd() * BAND_PAINT.length)]);
  }
  const pitch = .32 + rnd() * .12, rise = gableRoof(b, base, w, d, .2 + h, pitch, roof);
  for (const s of [1, -1]) b.add(wallKey, gable(d, rise), at(base, s * w / 2, .2 + h, 0, 0, s * Math.PI / 2, 0), wallCol);
  // front door (wood) and windows (dark opening with wooden shutters), on the +Z side
  b.add("wood", boxGeo(.9, 2, .08), at(base, (rnd() - .5) * (w - 2.5), 1.2, d / 2 + .02));
  for (const s of [-1, 1]) {
    const wx = s * (w / 2 - 1.1);
    b.add("dark", boxGeo(.9, .9, .06), at(base, wx, 1.75, d / 2 + .02));
    b.add("wood", boxGeo(.45, .95, .04), at(base, wx - s * .68, 1.75, d / 2 + .05));
  }
  b.add("dark", boxGeo(.06, .8, .8), at(base, w / 2 + .02, 1.75, 0));
  b.add("dark", boxGeo(.06, .8, .8), at(base, -w / 2 - .02, 1.75, 0));
  b.count++;
}

// Kitchen annex: small brick hut with a rusty lean-to roof
export function annex(b, x, y, z, rot) {
  const base = new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(0, rot, 0)), S);
  b.add("stone", boxGeo(3.2, 1.4, 2.7), at(base, 0, -.55, 0));
  b.add("brick", boxGeo(3, 2.2, 2.5), at(base, 0, 1.25, 0));
  b.add("ironRust", boxGeo(3.6, .04, 3.1), at(base, 0, 2.5, 0, .18, 0, 0));
  b.add("dark", boxGeo(.7, 1.7, .05), at(base, .6, 1, 1.26));
  b.count++;
}

// Rainwater tank on a small brick stand
export function tank(b, x, y, z) {
  const base = new THREE.Matrix4().makeTranslation(x, y, z);
  b.add("brick", boxGeo(1.4, .6, 1.4), at(base, 0, .1, 0));
  b.add("tank", new THREE.CylinderGeometry(.62, .62, 1.6, 14), at(base, 0, 1.2, 0));
  b.add("tank", new THREE.CylinderGeometry(.2, .3, .2, 10), at(base, 0, 2.05, 0));
}

const SHOP_NAMES = ["BOUTIQUE", "ALIMENTATION", "SALON", "RESTAURANT", "QUINCAILLERIE", "ATELIER", "PHARMACIE VET.", "BAR", "MOULIN", "TAILLEUR"];

// Trading-centre shop: painted front, veranda with wooden posts, double metal doors and a sign board.
// The front faces local +Z.
export function shop(b, x, y, z, rot, rnd, i) {
  const w = 5 + rnd() * 2, d = 6, h = 3.1, base = new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(0, rot, 0)), S);
  const front = SHOP_PAINT[Math.floor(rnd() * SHOP_PAINT.length)];
  b.add("stone", boxGeo(w + .2, 1.6, d + 2.4), at(base, 0, -.55, 1));
  b.add("plaster", boxGeo(w, h, d), at(base, 0, .25 + h / 2, 0), WALL_PAINT[Math.floor(rnd() * WALL_PAINT.length)]);
  b.add("paint", boxGeo(w + .02, h * .55, .05), at(base, 0, .25 + h * .275, d / 2 + .01), front);   // painted front
  b.add("plaster", boxGeo(w, .7, .25), at(base, 0, .25 + h + .35, d / 2 - .1), front);              // parapet
  b.add("ironGalv", boxGeo(w + .4, .04, 2.6), at(base, 0, .25 + h - .1, d / 2 + 1.2, .12, 0, 0));    // veranda roof, sloping outwards
  b.add("ironRust", boxGeo(w + .4, .04, d + .4), at(base, 0, .25 + h + .5, -.2, .06, 0, 0));          // main roof
  for (const s of [-1, 1]) b.add("wood", boxGeo(.14, h - .3, .14), at(base, s * (w / 2 - .1), .25 + (h - .3) / 2, d / 2 + 2.3));
  b.add("paint", boxGeo(1.8, 2.2, .06), at(base, -w / 4 + .2, 1.35, d / 2 + .03), 0x3a5f7d);              // metal doors
  b.add("dark", boxGeo(1.2, 1, .06), at(base, w / 4, 1.8, d / 2 + .03));
  const sign = label(SHOP_NAMES[i % SHOP_NAMES.length], Math.min(w - .4, 4), .55, "#" + new THREE.Color(front).offsetHSL(0, 0, -.25).getHexString());
  sign.material.toneMapped = true; sign.material.transparent = false;
  sign.applyMatrix4(at(base, 0, .25 + h + .38, d / 2 + .04));
  b.extra.push(sign);
  b.count++;
}

// ---- Modular building components (Phase 3): walls with door and window openings, floors, flat roofs, stairs-free
// multi-storey shells and interior partitions. Unlike the solid houses above, these leave the inside open and
// return wall segments for collision, so people can walk in through the doors.
const WV = new THREE.Vector3();
const toWorld = (base, x, z) => { WV.set(x, 0, z).applyMatrix4(base); return [WV.x, WV.z]; };
const baseRot = base => Math.atan2(base.elements[8], base.elements[10]);

// Wall from local (ax, az) to (bx, bz), height h, thickness t, starting at height y. openings: [{ at, w, h, sill }]
// (at = metres from a to the opening centre; sill 0 = a door). Returns the solid segments in world coordinates:
// [{ x, z, len, t, rot }] for colliders (only the parts that reach the ground, i.e. not above a door).
export function wall(b, base, { ax, az, bx, bz, h = 3, t = .2, y = 0, key = "plaster", color, openings = [], frame = "wood", glass = "dark" }) {
  const len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(-(bz - az), bx - ax), ux = (bx - ax) / len, uz = (bz - az) / len;
  const piece = (s0, s1, y0, y1) => {
    if (s1 - s0 < .01 || y1 - y0 < .01) return;
    const c = (s0 + s1) / 2;
    b.add(key, boxGeo(s1 - s0, y1 - y0, t), at(base, ax + ux * c, y + (y0 + y1) / 2, az + uz * c, 0, ry, 0), color);
  };
  const ops = [...openings].sort((p, q) => p.at - q.at), solid = [];
  let s = 0;
  for (const o of ops) {
    const s0 = Math.max(0, o.at - o.w / 2), s1 = Math.min(len, o.at + o.w / 2), top = Math.min(h, (o.sill || 0) + o.h);
    piece(s, s0, 0, h); if (s0 - s > .05) solid.push([s, s0]);
    piece(s0, s1, top, h);                  // lintel
    if (o.sill) { piece(s0, s1, 0, o.sill); solid.push([s0, s1]); }   // wall under a window still blocks
    const cx = ax + ux * o.at, cz = az + uz * o.at;
    if (o.sill) {                           // window: dark pane set in the wall, thin frame
      b.add(glass, boxGeo(s1 - s0, top - o.sill, .03), at(base, cx, y + (o.sill + top) / 2, cz, 0, ry, 0));
      b.add(frame, boxGeo(s1 - s0 + .1, .06, t + .04), at(base, cx, y + o.sill, cz, 0, ry, 0));
    } else if (o.leaf) {                    // door leaf standing open against the wall
      b.add(frame, boxGeo(.05, top - .02, s1 - s0 - .05), at(base, cx - ux * (s1 - s0) / 2, y + top / 2, cz - uz * (s1 - s0) / 2 + .02, 0, ry, 0));
    }
    s = s1;
  }
  piece(s, len, 0, h); if (len - s > .05) solid.push([s, len]);
  const rot = baseRot(base);
  return solid.map(([s0, s1]) => {
    const c = (s0 + s1) / 2, [wx, wz] = toWorld(base, ax + ux * c, az + uz * c);
    return { x: wx, z: wz, len: s1 - s0, t, rot: rot + ry };
  });
}

// Horizontal slab (floor or ceiling) w x d centred at local (x, z), top at height y
export function slab(b, base, { x = 0, z = 0, w, d, y = 0, t = .15, key = "concrete", color }) {
  b.add(key, boxGeo(w, t, d), at(base, x, y - t / 2, z), color);
}

// Rectangular building shell: storeys of height sh, openings per side ("front" = +Z, "back", "left" = -X, "right"),
// interior partitions [{ ax, az, bx, bz, door: at }], flat roof with a parapet. Returns { walls, doors, storeys }.
// opts: { w, d, storeys, sh, wallKey, color, floorKey, roofKey, front: [...openings], back, left, right, partitions }
export function shell(b, base, o) {
  const { w, d, storeys = 1, sh = 3.2, wallKey = "plaster", color, floorKey = "concrete", roofKey = "concrete", t = .2 } = o;
  const walls = [], doors = [];
  const sides = {
    front: [-w / 2, d / 2, w / 2, d / 2], back: [w / 2, -d / 2, -w / 2, -d / 2],
    left: [-w / 2, -d / 2, -w / 2, d / 2], right: [w / 2, d / 2, w / 2, -d / 2],
  };
  slab(b, base, { w: w + .3, d: d + .3, y: .15, t: .3, key: floorKey, color: 0xb8b4ac });   // ground floor slab
  for (let k = 0; k < storeys; k++) {
    const y = .15 + k * sh;
    for (const [side, [ax, az, bx, bz]] of Object.entries(sides)) {
      const ops = (o[side] || []).filter(p => k === 0 || p.sill).map(p => ({ ...p }));
      if (k > 0) ops.push(...(o[side] || []).filter(p => !p.sill).map(p => ({ ...p, sill: .9, h: 1.3, w: Math.min(p.w, 1.4) })));
      const segs = wall(b, base, { ax, az, bx, bz, h: sh, t, y, key: wallKey, color, openings: ops });
      if (k === 0) { walls.push(...segs); for (const p of ops) if (!p.sill) { const len = Math.hypot(bx - ax, bz - az); doors.push(toWorld(base, ax + (bx - ax) * p.at / len, az + (bz - az) * p.at / len)); } }
    }
    if (k === 0) for (const p of o.partitions || []) walls.push(...wall(b, base, { ...p, h: sh, t: .12, y, key: wallKey, color: 0xe8e4da, openings: p.door != null ? [{ at: p.door, w: 1, h: 2.1, leaf: true }] : [] }));
    if (k > 0) slab(b, base, { w, d, y, key: floorKey, color: 0xb8b4ac });
  }
  const top = .15 + storeys * sh;
  if (o.roof === "none") { b.count++; return { walls, doors, storeys, height: top }; }
  slab(b, base, { w: w + .1, d: d + .1, y: top + .2, t: .2, key: roofKey, color: 0x9c978e });
  for (const [ax, az, bx, bz] of Object.values(sides)) wall(b, base, { ax, az, bx, bz, h: .6, t: .18, y: top + .2, key: wallKey, color });   // parapet
  b.count++;
  return { walls, doors, storeys, height: top + .8 };
}

// Register wall segments from wall()/shell() as colliders
export function addWalls(col, walls, tag = "wall") { if (col) for (const s of walls) col.box(s.x, s.z, s.len, s.t, s.rot, tag); }
