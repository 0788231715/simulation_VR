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
  constructor() { this.parts = {}; this.extra = []; this.count = 0; }
  add(key, geo, matrix, color) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    if (COLOURED.has(key)) paint(g, color ?? 0xffffff);
    else g.deleteAttribute("color");
    (this.parts[key] ||= []).push(g);
  }
  // Merge everything into one mesh per material and return a group.
  finish() {
    const grp = new THREE.Group(), mats = materials();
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
// Matrix for a part placed at local (x, y, z) with rotation (rx, ry, rz) inside a building at `base`
function at(base, x, y, z, rx = 0, ry = 0, rz = 0) {
  const local = new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S);
  return M.copy(base).multiply(local).clone();
}

// Triangular gable end (wall material) in the local XY plane, width w, apex height a
function gable(w, a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-w / 2, 0, 0, w / 2, 0, 0, 0, a, 0], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, w, 0, w / 2, a], 2));
  g.computeVertexNormals();
  return g;
}

// Pitched roof: two corrugated sheets meeting at the ridge, with overhang. Ridge along local X.
function gableRoof(b, base, w, d, wallH, pitch, key) {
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
