// Shared pieces for the Phase 4 environments (jungle, urban, desert): natural objects as reusable instanced
// assets, polyline helpers for streams and wadis, and scattering with deterministic random numbers.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { segDist } from "../roads.js";
import { instanced, mtx } from "../vegetation.js";
import { keep } from "../../render/dispose.js";

// Distance from (x, z) to a polyline
export function lineDist(x, z, pts) {
  let best = 1e9;
  for (let i = 0; i < pts.length - 1; i++) best = Math.min(best, segDist(x, z, pts[i], pts[i + 1]));
  return best;
}

// Polygon of a strip of half-width hw around a polyline (water body of a stream or a flooded wadi).
// width(t) may vary the half-width along the line (t = 0..1).
export function stripPolygon(pts, hw, width = () => 1) {
  const left = [], right = [], n = pts.length;
  pts.forEach(([x, z], i) => {
    const [ax, az] = pts[Math.max(0, i - 1)], [bx, bz] = pts[Math.min(n - 1, i + 1)], len = Math.hypot(bx - ax, bz - az) || 1;
    const nx = -(bz - az) / len, nz = (bx - ax) / len, w = hw * width(i / (n - 1));
    left.push([x + nx * w, z + nz * w]); right.push([x - nx * w, z - nz * w]);
  });
  return [...left, ...right.reverse()];
}

// Smooth a polyline (Chaikin), so streams and paths do not look like straight segments
export function smoothLine(pts, rounds = 2) {
  let p = pts;
  for (let r = 0; r < rounds; r++) {
    const out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1];
      out.push([ax * .75 + bx * .25, az * .75 + bz * .25], [ax * .25 + bx * .75, az * .25 + bz * .75]);
    }
    out.push(p[p.length - 1]); p = out;
  }
  return p;
}

// Up to n points in bounds that pass accept(x, z), keeping min spacing from each other (grid hash)
export function scatter(rnd, n, { x0, z0, x1, z1 }, accept, spacing = 0, tries = n * 8) {
  const out = [], cell = Math.max(1, spacing), grid = new Map();
  const key = (i, j) => i + "," + j;
  for (let t = 0; t < tries && out.length < n; t++) {
    const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
    if (!accept(x, z)) continue;
    if (spacing > 0) {
      const i = Math.floor(x / cell), j = Math.floor(z / cell);
      let ok = true;
      for (let a = -1; a <= 1 && ok; a++) for (let b = -1; b <= 1 && ok; b++)
        for (const [px, pz] of grid.get(key(i + a, j + b)) || []) if (Math.hypot(px - x, pz - z) < spacing) { ok = false; break; }
      if (!ok) continue;
      const k = key(i, j); if (grid.has(k)) grid.get(k).push([x, z]); else grid.set(k, [[x, z]]);
    }
    out.push([x, z]);
  }
  return out;
}

// ---- Reusable natural-object geometry (shared by every environment that uses it; created once) -------------------
const geoCache = new Map();
const once = (k, make) => { if (!geoCache.has(k)) geoCache.set(k, keep(make())); return geoCache.get(k); };   // never disposed on unload
export const rockGeo = () => once("rock", () => {
  const g = new THREE.DodecahedronGeometry(1, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 1 + Math.sin(p.getX(i) * 5.1 + p.getZ(i) * 3.3) * .18; p.setXYZ(i, p.getX(i) * k, p.getY(i) * .62 * k, p.getZ(i) * k); }
  g.computeVertexNormals(); return g;
});
export const bushGeo = () => once("bush", () => {
  const parts = [0, 1, 2].map(i => { const g = new THREE.IcosahedronGeometry(.8 - i * .12, 0); g.translate(Math.cos(i * 2.1) * .45, .55 + i * .12, Math.sin(i * 2.1) * .45); return g; });
  return mergeGeometries(parts);
});
export const logGeo = () => once("log", () => { const g = new THREE.CylinderGeometry(.28, .34, 1, 7); g.rotateZ(Math.PI / 2); g.translate(0, .25, 0); return g; });
export const trunkGeo = () => once("trunk", () => { const g = new THREE.CylinderGeometry(.5, 1, 1, 7, 1, true); g.translate(0, .5, 0); return g; });   // open-ended: caps are never seen

// Rocks and boulders: list of [x, z, size]; registered as obstacles when big enough to block a person
export function rocks(list, height, mat, col, { cell = 200, shadow = true, rnd = Math.random } = {}) {
  const ms = list.map(([x, z, s]) => {
    if (col && s > .6) col.circle(x, z, s * .85, "rock");
    return mtx(x, height(x, z) - s * .2, z, rnd() * 7, s, s * (.7 + rnd() * .5), s * (.8 + rnd() * .4));
  });
  return instanced(rockGeo(), mat, ms, shadow, cell);
}
