// Instanced vegetation: banana plants, eucalyptus woodlots, broadleaf trees (avocado/mango type) and grass tufts.
// Leaf textures are painted in code at start-up (project-owned, no external assets). Leaves sway in the wind.
import * as THREE from "three";
import { SHADOW_ONLY } from "../render/layers.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { renderer } from "../render/scene.js";
import { rng } from "./noise.js";

export const wind = { value: 0, strength: { value: 1 } };

export function canvasTex(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return t;
}

// Banana leaf: long blade with a pale midrib, side veins and the typical wind tears.
export const bananaLeafTex = () => canvasTex(128, 512, (x, w, h) => {
  const r = rng(7);
  x.fillStyle = "#3f7a22";
  x.beginPath(); x.moveTo(w / 2, 4);
  x.bezierCurveTo(w + 6, h * .2, w + 2, h * .8, w / 2, h - 2);
  x.bezierCurveTo(-2, h * .8, -6, h * .2, w / 2, 4); x.fill();
  const grd = x.createLinearGradient(0, 0, w, 0);
  grd.addColorStop(0, "rgba(20,50,10,.35)"); grd.addColorStop(.5, "rgba(120,170,60,.25)"); grd.addColorStop(1, "rgba(20,50,10,.35)");
  x.fillStyle = grd; x.globalCompositeOperation = "source-atop"; x.fillRect(0, 0, w, h);
  x.strokeStyle = "rgba(170,200,110,.35)"; x.lineWidth = 1;
  for (let y = 20; y < h - 10; y += 7) { x.beginPath(); x.moveTo(w / 2, y); x.lineTo(2, y + 18); x.moveTo(w / 2, y); x.lineTo(w - 2, y + 18); x.stroke(); }
  x.globalCompositeOperation = "destination-out";   // tears along the veins
  for (let i = 0; i < 16; i++) { const y = 40 + r() * (h - 80), s = r() < .5 ? 0 : w; x.fillRect(Math.min(s, s + (r() < .5 ? 1 : -1)), y, s === 0 ? w * (.25 + r() * .2) : -w * (.25 + r() * .2), 2); }
  x.globalCompositeOperation = "source-over";
  x.fillStyle = "#b7c98a"; x.fillRect(w / 2 - 2.5, 0, 5, h);
  x.fillStyle = "rgba(110,80,40,.5)"; for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(r() * w, h * (.6 + r() * .4), 4 + r() * 8, 0, 7); x.fill(); }
});

// Foliage card: many small leaves on twigs. Eucalyptus = narrow grey-green; broadleaf = dense dark green.
export const foliageTex = (seed, cols, narrow) => canvasTex(256, 256, (x, w, h) => {
  const r = rng(seed);
  x.strokeStyle = "#4a3a28"; x.lineWidth = 2;
  for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(w / 2, h); x.quadraticCurveTo(r() * w, h * .5, r() * w, r() * h * .6); x.stroke(); }
  for (let i = 0; i < (narrow ? 260 : 420); i++) {
    const px = w * (.1 + .8 * r()), py = h * (.05 + .85 * r()), dx = px - w / 2, dy = py - h / 2;
    if (dx * dx + dy * dy > (w * .47) ** 2) continue;
    x.save(); x.translate(px, py); x.rotate(narrow ? Math.PI / 2 + (r() - .5) * .9 : r() * 7);
    x.fillStyle = cols[Math.floor(r() * cols.length)];
    x.beginPath(); x.ellipse(0, 0, narrow ? 11 : 8, narrow ? 2.4 : 5, 0, 0, 7); x.fill(); x.restore();
  }
});

export const tuftTex = (cols = ["#3f5f22", "#4f702b", "#5c7d30", "#6f7f3a"], seed = 3) => canvasTex(128, 64, (x, w, h) => {
  const r = rng(seed);
  for (let i = 0; i < 70; i++) {
    const bx = 8 + r() * (w - 16), lean = (r() - .5) * 30, tall = h * (.4 + r() * .6);
    x.strokeStyle = cols[Math.floor(r() * cols.length)]; x.lineWidth = 1 + r() * 1.5;
    x.beginPath(); x.moveTo(bx, h); x.quadraticCurveTo(bx + lean * .3, h - tall * .6, bx + lean, h - tall); x.stroke();
  }
});

// Leaf material with wind sway; `bend` = how much the top moves compared with the base.
export function leafMaterial(map, bend, color = 0xffffff) {
  const m = new THREE.MeshStandardMaterial({ map, color, alphaTest: .45, side: THREE.DoubleSide, roughness: .75 });
  m.onBeforeCompile = sh => {
    sh.uniforms.windT = wind; sh.uniforms.windS = wind.strength;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float windT, windS;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
#ifdef USE_INSTANCING
  float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
#else
  float ph = 0.0;
#endif
  float sway = max(transformed.y, 0.0) * ${bend.toFixed(3)} * windS;
  transformed.x += sin(windT * 1.7 + ph) * sway;
  transformed.z += cos(windT * 1.3 + ph * 1.3) * sway * 0.6;`);
  };
  return m;
}

// Bent banana leaf from the top of the stem: rises, then droops.
export function bananaLeaf(len, width, yaw, lift) {
  const g = new THREE.PlaneGeometry(width, len, 1, 8), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), t = p.getY(i) / len + .5;          // t: 0 at the stem, 1 at the tip
    const ang = lift - t * 1.6, d = t * len;
    const out = Math.cos(ang) * d * .8 + .05, up = Math.sin(ang) * d * .55 + t * .3;
    p.setXYZ(i, u * (1 - t * .3), up, out);
  }
  g.rotateY(yaw); g.computeVertexNormals();
  return g;
}

export function crossedCards(n, size, rnd, rMax, yMin, yMax) {
  const gs = [];
  for (let i = 0; i < n; i++) {
    const g = new THREE.PlaneGeometry(size, size), a = rnd() * Math.PI * 2, r = rnd() * rMax;
    g.rotateY(rnd() * Math.PI); g.rotateX((rnd() - .5) * .5);
    g.translate(Math.cos(a) * r, yMin + rnd() * (yMax - yMin), Math.sin(a) * r);
    gs.push(g);
  }
  return mergeGeometries(gs);
}

// Instances are split into cells (default 120 m), so the camera and the shadow pass skip cells they cannot see.
// A larger cell gives fewer draw calls. For shadow casters, the shadow pass then draws a whole cell whenever any of
// it touches the small shadow area; with shadowCell set, the visible copies use CELL and do not cast, and separate
// copies in shadowCell-sized cells cast, drawn only into the shadow map (layer SHADOW_ONLY).
// colors (optional): one THREE.Color per entry of list, a tint per instance (no two trees exactly the same).
export function instanced(geo, mat, list, shadow, CELL = 120, shadowCell = 0, colors = null) {
  const split = shadow && shadowCell > 0 && shadowCell < CELL;
  const grp = new THREE.Group();
  add(grp, geo, mat, list, CELL, split ? false : shadow, false, colors);
  if (split) add(grp, geo, mat, list, shadowCell, true, true, null);
  return grp;
}

function add(grp, geo, mat, list, CELL, cast, shadowOnly, colors) {
  const cells = new Map(), p = new THREE.Vector3();
  list.forEach((mx, i) => {
    p.setFromMatrixPosition(mx);
    const k = Math.floor(p.x / CELL) + "," + Math.floor(p.z / CELL);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  });
  for (const idx of cells.values()) {
    const m = new THREE.InstancedMesh(geo, mat, idx.length);
    idx.forEach((j, i) => { m.setMatrixAt(i, list[j]); if (colors) m.setColorAt(i, colors[j]); });
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.instanceMatrix.needsUpdate = true; m.castShadow = cast; m.receiveShadow = !shadowOnly;
    if (shadowOnly) { m.layers.set(SHADOW_ONLY); m.name = "shadow-only"; }
    m.computeBoundingSphere();
    grp.add(m);
  }
}

const tmpQ = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
export const mtx = (x, y, z, rot, sx, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), tmpQ.clone().setFromAxisAngle(up, rot), new THREE.Vector3(sx, sy, sz));

// spots: { banana, eucalyptus, broadleaf, tufts }: arrays of [x, z]; height(x, z) gives the ground level.
export function buildVegetation(spots, height, seed = 11, cell = 120, shadowCell = 0) {
  const rnd = rng(seed), grp = new THREE.Group(), stats = {};

  // Banana
  const leaves = [];
  for (let i = 0; i < 8; i++) leaves.push(bananaLeaf(1.9 + rnd() * .6, .55, i / 8 * Math.PI * 2 + rnd() * .4, .9 + rnd() * .5));
  const leafGeo = mergeGeometries(leaves); leafGeo.translate(0, 2.1, 0);
  const stemGeo = new THREE.CylinderGeometry(.1, .17, 2.2, 7); stemGeo.translate(0, 1.1, 0);
  const bm = spots.banana.map(([x, z]) => mtx(x, height(x, z) - .05, z, rnd() * 7, .7 + rnd() * .55));
  grp.add(instanced(stemGeo, new THREE.MeshStandardMaterial({ color: 0x6b7d3a, roughness: .8 }), bm, true, cell, shadowCell));
  grp.add(instanced(leafGeo, leafMaterial(bananaLeafTex(), .06), bm, true, cell, shadowCell));
  stats.banana = bm.length;

  // Eucalyptus: tall pale trunk, sparse high crown (reference height 18 m)
  const eTrunk = new THREE.CylinderGeometry(.09, .22, 1, 6); eTrunk.translate(0, .5, 0);
  const eCrown = crossedCards(11, 4.2, rnd, 2.2, 9, 18.5);
  const et = [], ec = [];
  spots.eucalyptus.forEach(([x, z]) => {
    const H = 13 + rnd() * 11, s = H / 18, y = height(x, z) - .1, r = rnd() * 7;
    et.push(mtx(x, y, z, r, s * 1.2, H, s * 1.2)); ec.push(mtx(x, y, z, r, s));
  });
  grp.add(instanced(eTrunk, new THREE.MeshStandardMaterial({ color: 0xb8ad9a, roughness: .85 }), et, true, cell, shadowCell));
  grp.add(instanced(eCrown, leafMaterial(foliageTex(5, ["#6f8a6a", "#7d9677", "#5d7a5a", "#8ea087"], true), .012), ec, true, cell, shadowCell));
  stats.eucalyptus = et.length;

  // Broadleaf (avocado/mango type): short trunk, dense rounded crown
  const bTrunk = new THREE.CylinderGeometry(.18, .3, 3.2, 6); bTrunk.translate(0, 1.6, 0);
  const core = new THREE.IcosahedronGeometry(1.5, 1); core.scale(1, .8, 1); core.translate(0, 4.6, 0);   // dense centre, hidden by the leaf cards
  const bCards = crossedCards(14, 3.4, rnd, 1.9, 3.2, 6.2);
  const bt = [], bc = [];
  spots.broadleaf.forEach(([x, z]) => { const s = .8 + rnd() * .5, y = height(x, z) - .1, r = rnd() * 7; bt.push(mtx(x, y, z, r, s)); bc.push(mtx(x, y, z, r, s)); });
  grp.add(instanced(bTrunk, new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: .9 }), bt, true, cell, shadowCell));
  grp.add(instanced(core, new THREE.MeshStandardMaterial({ color: 0x24401a, roughness: .9 }), bc, true, cell, shadowCell));
  grp.add(instanced(bCards, leafMaterial(foliageTex(9, ["#2c5a1e", "#3a6b25", "#1f4515", "#4b7a2e"], false), .01), bc, true, cell, shadowCell));
  stats.broadleaf = bt.length;

  // Grass tufts near the training area (no shadows: too small to matter, and cheaper)
  const tuft = mergeGeometries([0, 1].map(i => { const g = new THREE.PlaneGeometry(.9, .45); g.translate(0, .22, 0); g.rotateY(i * Math.PI / 2); return g; }));
  const tm = spots.tufts.map(([x, z]) => mtx(x, height(x, z), z, rnd() * 7, .6 + rnd() * .8));
  grp.add(instanced(tuft, leafMaterial(tuftTex(), .15), tm, false, cell));
  stats.tufts = tm.length;

  grp.userData.stats = stats;
  return grp;
}
