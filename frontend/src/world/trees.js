// Tree and plant species for natural forests (Part D, stage 1). Shapes are built in code; bark uses small CC0 photo
// textures (see docs/ASSETS.md) and leaves are painted on canvases at start-up. Every species is instanced, so a
// forest of thousands of trees costs only a few draw calls per species part.
//
// species(rnd) returns { parts: [{ geo, mat, shadow }], radius } with geometry at a reference size; plant() scales
// and turns each tree, adds a small colour variation, and registers trunks as obstacles.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvasTex, leafMaterial, crossedCards, instanced, mtx, foliageTex, tuftTex } from "./vegetation.js";
import { tex, texturesAllowed } from "./materials.js";
import { rng } from "./noise.js";

// ---------- materials ----------------------------------------------------------------------------------------------
// Bark: photo texture when served (UVs are in "tiles", so it repeats along the trunk), plain colour from disk.
export function barkMaterial(id, color, fallback) {
  const m = new THREE.MeshStandardMaterial({ color: texturesAllowed ? color : fallback, roughness: .95 });
  if (texturesAllowed) m.map = tex(id, "diff", 1);
  return m;
}

// A cluster of leaves on twigs. shape: "oval" | "lance" (narrow) | "heart" | "needle"
const leafTex = (seed, cols, { shape = "oval", count = 300, size = 1, twig = "#4a3a28" } = {}) => canvasTex(256, 256, (x, w, h) => {
  const r = rng(seed);
  x.strokeStyle = twig; x.lineWidth = 2;
  for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(w / 2, h); x.quadraticCurveTo(r() * w, h * .5, r() * w, r() * h * .6); x.stroke(); }
  for (let i = 0; i < count; i++) {
    const px = w * (.08 + .84 * r()), py = h * (.05 + .85 * r()), dx = px - w / 2, dy = py - h / 2;
    if (dx * dx + dy * dy > (w * .47) ** 2) continue;
    x.save(); x.translate(px, py); x.rotate(r() * 7); x.fillStyle = cols[Math.floor(r() * cols.length)];
    x.beginPath();
    if (shape === "lance") x.ellipse(0, 0, 13 * size, 2.2 * size, 0, 0, 7);
    else if (shape === "needle") { x.strokeStyle = x.fillStyle; x.lineWidth = 1.2; for (let k = 0; k < 7; k++) { x.moveTo(0, 0); x.lineTo(Math.cos(k * .9) * 9 * size, Math.sin(k * .9) * 9 * size); } x.stroke(); x.restore(); continue; }
    else if (shape === "heart") { const s = 10 * size; x.moveTo(0, s); x.bezierCurveTo(-s * 1.4, 0, -s * .6, -s * 1.1, 0, -s * .45); x.bezierCurveTo(s * .6, -s * 1.1, s * 1.4, 0, 0, s); }
    else x.ellipse(0, 0, 9 * size, 5 * size, 0, 0, 7);
    x.fill();
    x.fillStyle = "rgba(255,255,255,.08)"; x.beginPath(); x.ellipse(-1, -1, 3 * size, 1.4 * size, 0, 0, 7); x.fill();   // gloss
    x.restore();
  }
});

// Pinnate frond (palm, fern): a rachis with paired leaflets, on a tall card.
const frondTex = (seed, cols, { leaflet = 34, droop = .35 } = {}) => canvasTex(128, 512, (x, w, h) => {
  const r = rng(seed);
  x.strokeStyle = "#5d6a2e"; x.lineWidth = 3; x.beginPath(); x.moveTo(w / 2, h); x.lineTo(w / 2, 6); x.stroke();
  for (let y = h - 20; y > 10; y -= 8) {
    const t = 1 - y / h, len = leaflet * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 6;
    for (const s of [-1, 1]) {
      x.fillStyle = cols[Math.floor(r() * cols.length)];
      x.beginPath(); x.moveTo(w / 2, y - 3); x.quadraticCurveTo(w / 2 + s * len * .6, y - 9, w / 2 + s * len, y + len * droop);
      x.quadraticCurveTo(w / 2 + s * len * .5, y + 5, w / 2, y + 4); x.fill();
    }
  }
});

// Bamboo culm: green with pale streaks and darker nodes every 64 px (one tile = about 0.4 m of culm).
const culmTex = () => canvasTex(64, 256, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, "#4f6a26"); g.addColorStop(.45, "#86a043"); g.addColorStop(1, "#3f5a1f");
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const r = rng(73); x.fillStyle = "rgba(220,230,170,.18)"; for (let i = 0; i < 8; i++) x.fillRect(r() * w, 0, 1, h);
  for (let y = 0; y < h; y += 64) { x.fillStyle = "#3a4a1a"; x.fillRect(0, y, w, 4); x.fillStyle = "rgba(240,240,200,.35)"; x.fillRect(0, y + 4, w, 2); }
});

// One broad leaf filling the card (rosette plants): a lance-shaped blade with a pale midrib
const bladeTex = (seed, cols) => canvasTex(64, 256, (x, w, h) => {
  const r = rng(seed), g = x.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, cols[0]); g.addColorStop(.5, cols[1]); g.addColorStop(1, cols[2] || cols[0]);
  x.fillStyle = g; x.beginPath(); x.moveTo(w / 2, h); x.bezierCurveTo(-w * .1, h * .6, w * .1, h * .1, w / 2, 0); x.bezierCurveTo(w * .9, h * .1, w * 1.1, h * .6, w / 2, h); x.fill();
  x.strokeStyle = "rgba(230,235,210,.45)"; x.lineWidth = 2; x.beginPath(); x.moveTo(w / 2, h); x.lineTo(w / 2, 4); x.stroke();
  x.strokeStyle = "rgba(255,255,255,.12)"; x.lineWidth = 1; for (let k = 0; k < 14; k++) { const y = h * (.15 + k * .055); x.beginPath(); x.moveTo(w / 2, y); x.lineTo(w * (.2 + r() * .1), y - 10); x.moveTo(w / 2, y); x.lineTo(w * (.8 - r() * .1), y - 10); x.stroke(); }
});
// Beard moss / lichen hanging from cloud-forest branches
const beardTex = () => canvasTex(64, 256, (x, w, h) => {
  const r = rng(91);
  for (let i = 0; i < 120; i++) { const bx = r() * w, len = h * (.3 + r() * .7); x.strokeStyle = ["#9aa883", "#b5bf9d", "#7f8f6c"][i % 3]; x.lineWidth = 1; x.beginPath(); x.moveTo(bx, 0); x.quadraticCurveTo(bx + (r() - .5) * 10, len * .5, bx + (r() - .5) * 6, len); x.stroke(); }
});

const flowerTex = () => canvasTex(128, 128, (x, w, h) => {
  const r = rng(57);
  x.fillStyle = "#2f5a1e"; for (let i = 0; i < 60; i++) { x.beginPath(); x.ellipse(r() * w, h * .4 + r() * h * .6, 7, 3, r() * 3, 0, 7); x.fill(); }
  for (let i = 0; i < 14; i++) {
    const cx = 12 + r() * (w - 24), cy = 10 + r() * h * .6, c = ["#e0402a", "#f2a12a", "#f3f0e0", "#d83a8a"][Math.floor(r() * 4)];
    x.fillStyle = c; for (let k = 0; k < 5; k++) { x.beginPath(); x.ellipse(cx + Math.cos(k * 1.26) * 4, cy + Math.sin(k * 1.26) * 4, 4, 2.4, k * 1.26, 0, 7); x.fill(); }
    x.fillStyle = "#f7d64a"; x.beginPath(); x.arc(cx, cy, 1.8, 0, 7); x.fill();
  }
});

// ---------- geometry helpers ---------------------------------------------------------------------------------------
// Tube along a curve whose radius goes from r0 to r1; UVs in tiles (u: 2 around, v: one per `tile` metres).
export function taperedTube(curve, segs, radial, r0, r1, tile = 1.2) {
  const pos = [], uv = [], idx = [], frames = curve.computeFrenetFrames(segs, false), len = curve.getLength();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t), N = frames.normals[i], B = frames.binormals[i], r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(p.x + r * (c * N.x + s * B.x), p.y + r * (c * N.y + s * B.y), p.z + r * (c * N.z + s * B.z));
      uv.push(j / radial * 2, t * len / tile);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const curve = pts => new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
const tube = (pts, r0, r1, segs = 6, radial = 6, tile) => taperedTube(curve(pts), segs, radial, r0, r1, tile);

// Arched leaf (palm frond, fern frond, giant herb leaf): rises from the base, then droops; texture along its length.
export function archedLeaf(len, width, yaw, lift, droop = 1.6, segs = 4) {
  const g = new THREE.PlaneGeometry(width, len, 1, segs), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), t = p.getY(i) / len + .5, ang = lift - t * droop, d = t * len;
    p.setXYZ(i, u * (1 - t * .5), Math.sin(ang) * d * .6 + t * .2, Math.cos(ang) * d * .85 + .05);
  }
  g.rotateY(yaw); g.computeVertexNormals();
  return g;
}

// Leaf cards around a point (part of a crown)
function cluster(rnd, n, size, cx, cy, cz, spread, flat = 1) {
  const g = crossedCards(n, size, rnd, spread, -spread * .35 * flat, spread * .35 * flat);
  g.translate(cx, cy, cz);
  return g;
}

// Buttress roots: thin triangular fins around the trunk base
function buttress(n, r, height, reach, rnd) {
  const fins = [];
  for (let i = 0; i < n; i++) {
    const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(reach * (.7 + rnd() * .5), 0); s.quadraticCurveTo(r * 1.2, height * .25, 0, height * (.7 + rnd() * .4)); s.lineTo(0, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: .14, bevelEnabled: false, curveSegments: 4 });
    g.translate(r * .6, 0, -.07); g.rotateY(i / n * Math.PI * 2 + rnd() * .4);
    fins.push(g.toNonIndexed());
  }
  return mergeGeometries(fins.map(f => {
    const p = f.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) + p.getZ(i)) * .6; uv[i * 2 + 1] = p.getY(i) / 1.6; }
    f.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); return f;
  }));
}

const merge = gs => mergeGeometries(gs.map(g => g.index ? g.toNonIndexed() : g));

// ---------- species ------------------------------------------------------------------------------------------------
// Each: (rnd) => { parts: [{ geo, mat, shadow }], radius }. Reference sizes in metres.
export const SPECIES = {
  // Emergent rainforest giant: pale bark, buttress roots, a few heavy limbs carrying an umbrella crown (about 32 m)
  giant(rnd) {
    const bark = barkMaterial("bark_platanus", 0xffffff, 0x8a8070);
    const limbs = [], crown = [];
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + rnd() * .5, L = 5 + rnd() * 3, ex = Math.cos(a) * L, ez = Math.sin(a) * L, ey = 31 + rnd() * 3;
      limbs.push(tube([[0, 25, 0], [ex * .4, 28, ez * .4], [ex, ey, ez]], .4, .12, 2, 4));
      crown.push(cluster(rnd, 7, 5.5, ex, ey + 1.2, ez, 3.4, .7));
    }
    crown.push(cluster(rnd, 6, 6, 0, 33, 0, 3, .6));
    const trunk = merge([tube([[0, 0, 0], [.3, 10, .2], [-.2, 20, .1], [0, 26, 0]], 1.0, .45, 4, 7, 1.6), buttress(5, 1, 3.4, 2.6, rnd), ...limbs]);
    const leaves = leafMaterial(leafTex(31, ["#1f4a18", "#2b5a1e", "#173a12", "#3a6a26"], { count: 380 }), .006);
    return { parts: [{ geo: trunk, mat: bark, shadow: true }, { geo: merge(crown), mat: leaves, shadow: true }], radius: 1.6 };
  },
  // Mid-canopy broadleaf (12 m): dark bark, forked trunk, dense layered crown
  canopy(rnd) {
    const bark = barkMaterial("bark_brown_02", 0xb0a090, 0x5b4a3a);
    const limbs = [tube([[0, 0, 0], [.1, 4, 0], [0, 7, .1]], .32, .2, 3, 5)], crown = [];
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + rnd(), ex = Math.cos(a) * 2.4, ez = Math.sin(a) * 2.4;
      limbs.push(tube([[0, 6.5, 0], [ex * .5, 8.5, ez * .5], [ex, 10.5, ez]], .18, .07, 2, 3));
      crown.push(cluster(rnd, 6, 3.6, ex, 11, ez, 2.2, .8));
    }
    crown.push(cluster(rnd, 5, 4, 0, 12, 0, 1.8, .6));
    const leaves = leafMaterial(leafTex(37, ["#2f6a22", "#3d7a2b", "#24561a", "#4f8a33"], { count: 340 }), .01);
    return { parts: [{ geo: merge(limbs), mat: bark, shadow: true }, { geo: merge(crown), mat: leaves, shadow: true }], radius: .4 };
  },
  // Strangler fig (20 m): a lattice of roots wrapped round the host, aerial roots, heavy glossy crown
  fig(rnd) {
    const bark = barkMaterial("bark_brown_02", 0xc8b8a0, 0x6a5a48);
    const roots = [];
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2, pts = [];
      for (let k = 0; k <= 6; k++) { const y = k * 3, aa = a + k * .6; pts.push([Math.cos(aa) * (.9 - k * .05), y, Math.sin(aa) * (.9 - k * .05)]); }
      pts[0][0] *= 2.2; pts[0][2] *= 2.2;
      roots.push(tube(pts, .22, .12, 6, 4));
    }
    for (let i = 0; i < 6; i++) { const a = rnd() * 7, d = 2 + rnd() * 3; roots.push(tube([[Math.cos(a) * d, 16, Math.sin(a) * d], [Math.cos(a) * d, 8, Math.sin(a) * d], [Math.cos(a) * d * 1.1, 0, Math.sin(a) * d * 1.1]], .05, .07, 3, 4)); }
    const crown = [];
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + rnd() * .3; crown.push(cluster(rnd, 6, 4.8, Math.cos(a) * 3.6, 19 + rnd() * 2, Math.sin(a) * 3.6, 3, .7)); }
    crown.push(cluster(rnd, 6, 5, 0, 21, 0, 2.5, .6));
    const leaves = leafMaterial(leafTex(43, ["#173f12", "#23501a", "#2d5e20", "#12340e"], { count: 300, size: 1.3 }), .006);
    return { parts: [{ geo: merge(roots), mat: bark, shadow: true }, { geo: merge(crown), mat: leaves, shadow: true }], radius: 1.4 };
  },
  // Palm (oil / raffia type, 11 m): curved ringed trunk, a crown of arching pinnate fronds
  palm(rnd) {
    const bark = barkMaterial("bark_brown_02", 0x9a8a70, 0x6e6048);
    const lean = .8 + rnd() * .6;
    const trunk = tube([[0, 0, 0], [lean * .3, 4, 0], [lean * .8, 8, 0], [lean, 10.6, 0]], .32, .22, 5, 6, .5);
    const fronds = [];
    for (let i = 0; i < 12; i++) { const g = archedLeaf(4.8 + rnd() * 1.4, 1.5, i / 12 * Math.PI * 2 + rnd() * .3, .5 + rnd() * .8, 1.8, 5); g.translate(lean, 10.4, 0); fronds.push(g); }
    const leaves = leafMaterial(frondTex(61, ["#3f6e22", "#4d7e2a", "#2f5a1a", "#5c8a30"]), .05);
    return { parts: [{ geo: trunk, mat: bark, shadow: true }, { geo: merge(fronds), mat: leaves, shadow: true }], radius: .35 };
  },
  // Tree fern (4 m): slender dark trunk, rosette of lacy fronds
  treeFern(rnd) {
    const bark = barkMaterial("moss_wood", 0x8a7a60, 0x3e3024);
    const trunk = tube([[0, 0, 0], [.1, 2, 0], [0, 4, .05]], .16, .12, 4, 6, .6);
    const fronds = [];
    for (let i = 0; i < 8; i++) { const g = archedLeaf(2.4 + rnd() * .6, 1.1, i / 10 * Math.PI * 2 + rnd() * .3, .7 + rnd() * .4, 1.9); g.translate(0, 3.95, 0); fronds.push(g); }
    const leaves = leafMaterial(frondTex(67, ["#4a7f2e", "#5b8f36", "#3d6e26"], { leaflet: 26, droop: .2 }), .07);
    return { parts: [{ geo: trunk, mat: bark, shadow: false }, { geo: merge(fronds), mat: leaves, shadow: true }], radius: .2 };
  },
  // Bamboo clump (up to 14 m): many leaning culms with sprays of narrow leaves
  bamboo(rnd) {
    const culms = [], sprays = [];
    for (let i = 0; i < 11; i++) {
      const a = rnd() * 7, d = rnd() * 1.1, H = 9 + rnd() * 5, lx = Math.cos(a) * (1 + rnd() * 2.5), lz = Math.sin(a) * (1 + rnd() * 2.5);
      const bx = Math.cos(a) * d, bz = Math.sin(a) * d;
      culms.push(tube([[bx, 0, bz], [bx + lx * .2, H * .5, bz + lz * .2], [bx + lx, H, bz + lz]], .07, .035, 3, 3, .4));
      for (let k = 0; k < 2; k++) { const t = .62 + k * .25; sprays.push(cluster(rnd, 3, 2.6, bx + lx * t * t, H * t, bz + lz * t * t, 1.2, 1.2)); }
    }
    const culmMat = new THREE.MeshStandardMaterial({ map: culmTex(), roughness: .6 });
    const leaves = leafMaterial(leafTex(71, ["#6f9a3a", "#5e8a30", "#83a948", "#4f7a28"], { shape: "lance", count: 260 }), .03);
    return { parts: [{ geo: merge(culms), mat: culmMat, shadow: true }, { geo: merge(sprays), mat: leaves, shadow: true }], radius: 1.2 };
  },
  // Stilt-root swamp tree (14 m): arching prop roots lift the trunk out of the mud
  stilt(rnd) {
    const bark = barkMaterial("bark_brown_02", 0xa09080, 0x5a4a38);
    const parts = [tube([[0, 1.8, 0], [.1, 7, 0], [0, 12, .1]], .3, .16, 3, 5)];
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2 + rnd() * .3, d = 1.8 + rnd() * 1.2; parts.push(tube([[0, 2.6 + rnd(), 0], [Math.cos(a) * d * .55, 2.2, Math.sin(a) * d * .55], [Math.cos(a) * d, -.2, Math.sin(a) * d]], .1, .07, 4, 3)); }
    const crown = [];
    for (let i = 0; i < 4; i++) { const a = i * 1.6 + rnd(); crown.push(cluster(rnd, 5, 3.4, Math.cos(a) * 2, 12.5, Math.sin(a) * 2, 2, .6)); }
    const leaves = leafMaterial(leafTex(79, ["#2e5d22", "#3b6d2a", "#4a7a32"], { count: 300 }), .01);
    return { parts: [{ geo: merge(parts), mat: bark, shadow: true }, { geo: merge(crown), mat: leaves, shadow: true }], radius: .5 };
  },
  // Montane conifer (podocarp type, 18 m): mossy trunk, tiers of dark needle foliage
  conifer(rnd) {
    const bark = barkMaterial("moss_wood", 0x9a9a88, 0x4e5038);
    const trunk = tube([[0, 0, 0], [.1, 8, 0], [0, 17, .05]], .4, .08, 3, 6, 1.4);
    const tiers = [];   // overlapping tiers of foliage that hide most of the trunk
    for (let k = 0; k < 8; k++) { const y = 4.5 + k * 1.6, r = 3.4 * (1 - k / 9); for (let i = 0; i < 4; i++) { const a = i * 1.57 + k * .7; tiers.push(cluster(rnd, 2, 3.4 * (1 - k / 11), Math.cos(a) * r * .55, y, Math.sin(a) * r * .55, r * .45, .5)); } }
    const leaves = leafMaterial(leafTex(83, ["#1f3d1c", "#2a4a24", "#18321a", "#34552c"], { shape: "needle", count: 620, size: 1.3 }), .006);
    return { parts: [{ geo: trunk, mat: bark, shadow: true }, { geo: merge(tiers), mat: leaves, shadow: true }], radius: .5 };
  },
  // Giant herbs of the forest floor (elephant-ear and wild-banana type, 1.5-2.5 m)
  giantHerb(rnd) {
    const leaves = [];
    for (let i = 0; i < 6; i++) { const g = archedLeaf(1.4 + rnd() * .5, .9, i / 6 * Math.PI * 2 + rnd() * .5, 1.1 + rnd() * .3, 1.2, 6); g.translate(0, .3, 0); leaves.push(g); }
    const mat = leafMaterial(leafTex(89, ["#3f7a2a", "#4f8a33", "#356a22"], { shape: "heart", count: 40, size: 5 }), .1);
    return { parts: [{ geo: merge(leaves), mat, shadow: false }], radius: 0 };
  },
  // Flowering understory shrub (heliconia / impatiens colours), small
  flowers(rnd) {
    return { parts: [{ geo: crossedCards(3, 1.2, rnd, .3, .4, .7), mat: leafMaterial(flowerTex(), .12), shadow: false }], radius: 0 };
  },
  // Beard moss hanging from cloud-forest branches (placed at branch height)
  beardMoss() {
    const g = new THREE.PlaneGeometry(.6, 2.2); g.translate(0, -1.1, 0);
    return { parts: [{ geo: merge([g, g.clone().rotateY(Math.PI / 2)]), mat: leafMaterial(beardTex(), .03, 0xd8dcc8), shadow: false }], radius: 0 };
  },
  // Umbrella acacia (savannah, 7 m): forked trunk, wide flat-topped crown of fine leaves
  acacia(rnd) {
    const bark = barkMaterial("bark_brown_02", 0x8a7a68, 0x4a3a2c);
    const limbs = [tube([[0, 0, 0], [.2, 1.6, 0], [.1, 2.6, .1]], .2, .14, 3, 5)], crown = [];
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * Math.PI * 2 + rnd() * .6, L = 2.6 + rnd() * 1.6, ex = Math.cos(a) * L, ez = Math.sin(a) * L, ey = 5.6 + rnd() * .8;
      limbs.push(tube([[.1, 2.5, .1], [ex * .45, 4.2, ez * .45], [ex, ey, ez]], .12, .04, 3, 4));
      const g = cluster(rnd, 4, 3.4, ex, ey + .35, ez, 1.8, .25); g.scale(1, .45, 1); g.translate(0, ey * .55 - .2, 0); crown.push(g);
    }
    const top = cluster(rnd, 5, 4.4, 0, 6.2, 0, 2.6, .2); top.scale(1, .4, 1); top.translate(0, 3.8, 0); crown.push(top);
    const leaves = leafMaterial(leafTex(101, ["#5f7a2e", "#6e8a36", "#4f6a26", "#7a8f40"], { count: 520, size: .55 }), .008);
    return { parts: [{ geo: merge(limbs), mat: bark, shadow: true }, { geo: merge(crown), mat: leaves, shadow: true }], radius: .3 };
  },
  // Candelabra euphorbia (rocky hills, 6 m): a short trunk carrying many upturned green succulent arms
  euphorbia(rnd) {
    const stem = new THREE.MeshStandardMaterial({ color: 0x4f6e32, roughness: .7 });
    const parts = [tube([[0, 0, 0], [0, 1.4, 0], [.05, 2.2, 0]], .22, .18, 2, 6)];
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2 + rnd() * .4, r = .8 + rnd() * 1.4, y0 = 1.8 + rnd() * .6, top = 4.2 + rnd() * 1.8;
      parts.push(tube([[0, y0, 0], [Math.cos(a) * r * .8, y0 + .3, Math.sin(a) * r * .8], [Math.cos(a) * r, y0 + 1.2, Math.sin(a) * r], [Math.cos(a) * r, top, Math.sin(a) * r]], .13, .1, 6, 5));
    }
    return { parts: [{ geo: merge(parts), mat: stem, shadow: true }], radius: .3 };
  },
  // Papyrus (river swamp, 3 m): clumps of tall green stems with round feathery heads
  papyrus(rnd) {
    const stems = [], heads = [];
    for (let i = 0; i < 14; i++) {
      const a = rnd() * 7, d = rnd() * .6, H = 2.2 + rnd() * 1.4, lx = Math.cos(a) * (d + .3 * rnd()), lz = Math.sin(a) * (d + .3 * rnd());
      stems.push(tube([[Math.cos(a) * d * .3, 0, Math.sin(a) * d * .3], [lx, H, lz]], .025, .015, 1, 3));
      const g = new THREE.SphereGeometry(.38, 6, 4); g.scale(1, .5, 1); g.translate(lx, H + .1, lz); heads.push(g);
    }
    const green = new THREE.MeshStandardMaterial({ color: 0x5e8a2e, roughness: .8 });
    const head = leafMaterial(leafTex(107, ["#6f9a36", "#84ad44", "#5c8a2c"], { shape: "needle", count: 240, size: 1.4 }), .05);
    return { parts: [{ geo: merge(stems), mat: green, shadow: false }, { geo: merge(heads), mat: head, shadow: false }], radius: 0 };
  },
  // Elephant grass and tall savannah grass (1.5-2.5 m)
  tallGrass(rnd) {
    const blades = [];
    for (let i = 0; i < 4; i++) { const g = new THREE.PlaneGeometry(1.3, 2); g.translate(0, 1, 0); g.rotateY(i * Math.PI / 4 + rnd() * .3); blades.push(g); }
    return { parts: [{ geo: merge(blades), mat: leafMaterial(tuftTex(["#a89a52", "#b8a85e", "#8f8a44", "#c4b46a"], 113), .14), shadow: false }], radius: 0 };
  },
  // Tree heath (giant heather, mountain heath zone, 6 m): twisted grey trunks, clouds of fine needle-like foliage
  heath(rnd) {
    const bark = barkMaterial("moss_wood", 0x8a8a80, 0x4a4a40);
    const stems = [], crown = [];
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2 + rnd() * .8, r = .6 + rnd() * .8, top = 4.2 + rnd() * 1.6, ex = Math.cos(a) * r, ez = Math.sin(a) * r;
      stems.push(tube([[0, 0, 0], [ex * .3 + (rnd() - .5) * .4, 1.6, ez * .3], [ex * .8, 3, ez * .8 + (rnd() - .5) * .3], [ex, top, ez]], .14, .05, 5, 5));
      for (let k = 0; k < 3; k++) crown.push(cluster(rnd, 2, 1.8, ex * (.7 + k * .15) + (rnd() - .5), top - 1.4 + k * .7, ez * (.7 + k * .15) + (rnd() - .5), .8, .8));
    }
    const leaves = leafMaterial(leafTex(131, ["#4a5a32", "#5a6a3a", "#3e4e2a", "#6a7244"], { shape: "needle", count: 700, size: .9 }), .01);
    return { parts: [{ geo: merge(stems), mat: bark, shadow: true }, { geo: merge(crown), mat: leaves, shadow: true }], radius: .25 };
  },
  // Giant groundsel (alpine zone, 4-6 m): a thick corky trunk, a skirt of dead leaves, branches each ending in a
  // large cabbage-like rosette of broad grey-green leaves
  groundsel(rnd) {
    const bark = new THREE.MeshStandardMaterial({ color: 0x6e6450, roughness: 1 });
    const stems = [tube([[0, 0, 0], [.05, 1.6, 0], [0, 2.6, .05]], .32, .26, 3, 7)], rosettes = [];
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + rnd(), r = n > 1 ? .7 + rnd() * .5 : 0, top = 3.6 + rnd() * 1.4, ex = Math.cos(a) * r, ez = Math.sin(a) * r;
      stems.push(tube([[0, 2.4, 0], [ex * .7, 2.9, ez * .7], [ex, top, ez]], .24, .2, 3, 6));
      for (let k = 0; k < 14; k++) { const g = archedLeaf(1.05 + rnd() * .4, .5, k / 14 * Math.PI * 2 + rnd() * .3, k % 2 ? 1.3 : .8, k % 2 ? .9 : 1.3, 3); g.translate(ex, top - .15, ez); rosettes.push(g); }   // outer leaves spread, inner ones upright
    }
    const skirt = new THREE.CylinderGeometry(.5, .42, 1.8, 8, 1, true); skirt.translate(0, 1.7, 0);   // dead leaves clinging to the trunk
    const leaves = leafMaterial(bladeTex(137, ["#5f7a4e", "#8ea874", "#6f8a5a"]), .1);
    const dead = leafMaterial(tuftTex(["#8a7a5a", "#7a6a4a", "#9a8a68"], 139), .2);
    return { parts: [{ geo: merge(stems), mat: bark, shadow: true }, { geo: merge(rosettes), mat: leaves, shadow: true }, { geo: skirt, mat: dead, shadow: false }], radius: .35 };
  },
  // Giant lobelia (alpine zone, 2-3 m): a rosette of long leaves and a tall column-shaped flower spike
  lobelia(rnd) {
    const rosette = [];
    for (let k = 0; k < 14; k++) rosette.push(archedLeaf(.7 + rnd() * .25, .26, k / 14 * Math.PI * 2, .7, 1.1, 3));
    const spike = new THREE.CylinderGeometry(.16, .22, 2.2, 8, 4); spike.translate(0, 1.4, 0);
    { const p = spike.attributes.position; for (let i = 0; i < p.count; i++) { const t = (p.getY(i) - .3) / 2.2, k = Math.sin(Math.min(1, t * 1.2) * Math.PI) * .25 + .85; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } spike.computeVertexNormals(); }
    const leaves = leafMaterial(bladeTex(149, ["#4e6a32", "#6a8a44", "#5a7a3a"]), .1);
    const bracts = new THREE.MeshStandardMaterial({ color: 0x8a9a7a, roughness: .95 });   // the hairy grey-green bracts of the spike
    return { parts: [{ geo: merge(rosette), mat: leaves, shadow: false }, { geo: spike, mat: bracts, shadow: true }], radius: 0 };
  },
  // Tussock grass of the alpine moorland (0.8 m)
  tussock(rnd) {
    const blades = [];
    for (let i = 0; i < 3; i++) { const g = new THREE.PlaneGeometry(1.1, .9); g.translate(0, .45, 0); g.rotateY(i * Math.PI / 3 + rnd() * .3); blades.push(g); }
    return { parts: [{ geo: merge(blades), mat: leafMaterial(tuftTex(["#9a9a62", "#8a8a56", "#a8a46e", "#7a7e4c"], 151), .14), shadow: false }], radius: 0 };
  },
  // Liana: a hanging woody vine with leaves
  liana(rnd) {
    const g = tube([[0, 0, 0], [.4, -4, .2], [-.2, -9, 0], [.1, -13, .1]], .05, .04, 6, 4);
    const leaves = [];
    for (let i = 0; i < 6; i++) leaves.push(cluster(rnd, 1, 1.1, (rnd() - .5) * .6, -2 - i * 1.8, (rnd() - .5) * .6, .3, 1));
    return { parts: [{ geo: g, mat: barkMaterial("bark_brown_02", 0x8a7a60, 0x4a3a28), shadow: false }, { geo: merge(leaves), mat: leafMaterial(tuftTex(["#2b5a1e", "#3d6a28", "#244a16"], 41), .03), shadow: false }], radius: 0 };
  },
};

// Tint for leaves and bark of one tree: small random changes of hue and brightness
const tint = (rnd, light = .22, warm = .12) => { const l = 1 - rnd() * light, w = (rnd() - .5) * warm; return new THREE.Color(l * (1 + w), l, l * (1 - w * 1.5)); };

// Plant one species at a list of points.
// points: [[x, z], ...]; height(x, z); opts: { scale: [min, max], yOffset, col (colliders), cell, shadowCell, sink, shadows }
// shadows: false turns shadows off for every part (smaller plants on the Low tier).
// Returns a Group (one InstancedMesh per part and cell) with userData.count.
export function plant(name, points, height, rnd, { scale = [.8, 1.2], yOffset = 0, col = null, cell = 520, shadowCell = 120, sink = .15, shadows = true } = {}) {
  const sp = SPECIES[name](rng(Math.floor(rnd() * 1e6))), grp = new THREE.Group(), ms = [], cs = [];
  points.forEach(([x, z]) => {
    const s = scale[0] + rnd() * (scale[1] - scale[0]);
    ms.push(mtx(x, height(x, z) - sink + yOffset, z, rnd() * Math.PI * 2, s, s * (.9 + rnd() * .2), s));
    cs.push(tint(rnd));
    if (col && sp.radius > 0) col.circle(x, z, sp.radius * s, "tree");
  });
  for (const p of sp.parts) { const sh = p.shadow && shadows; grp.add(instanced(p.geo, p.mat, ms, sh, cell, sh ? shadowCell : 0, cs)); }
  grp.name = "trees-" + name; grp.userData.count = points.length;
  return grp;
}
