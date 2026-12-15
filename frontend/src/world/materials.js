// Shared physically based materials built from the CC0 textures in public/assets/textures (see ASSETS.md).
// When the page is opened from disk (file://) browsers refuse photo textures in WebGL, so plain colours are used.
import * as THREE from "three";
import { renderer } from "../render/scene.js";
import { manager } from "../assets/assetManager.js";
import { keep } from "../render/dispose.js";

export const texturesAllowed = location.protocol !== "file:";
const loader = new THREE.TextureLoader(manager);
const cache = new Map();
let anisotropy = 2;

// Anisotropic filtering per quality tier (expensive on integrated graphics).
export function setAnisotropy(n) {
  anisotropy = Math.min(n, renderer.capabilities.getMaxAnisotropy());
  for (const t of cache.values()) if (t.anisotropy !== anisotropy) { t.anisotropy = anisotropy; if (t.image) t.needsUpdate = true; }
}

// Texture with repeat wrapping; UVs in the geometry are in metres, so `metres` = size of one tile.
export function tex(id, kind, metres = 1) {
  const key = id + "/" + kind + "/" + metres;
  if (!cache.has(key)) {
    // A missing texture file falls back to a flat neutral texel (recorded by the asset manager) instead of black.
    const t = loader.load("./assets/textures/" + id + "/" + kind + ".jpg", undefined, undefined, () => {
      const c = document.createElement("canvas"); c.width = c.height = 2;
      const x = c.getContext("2d"); x.fillStyle = kind === "nor" ? "#8080ff" : "#9a9a92"; x.fillRect(0, 0, 2, 2);
      t.image = c; t.needsUpdate = true;
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / metres, 1 / metres);
    t.anisotropy = anisotropy;
    if (kind === "diff") t.colorSpace = THREE.SRGBColorSpace;
    keep(t);
    cache.set(key, t);
  }
  return cache.get(key);
}

// opts: { tex: textureId, metres, color, roughness, metalness, vertexColors, normalScale }
export function pbr(opts) {
  const m = new THREE.MeshStandardMaterial({
    color: opts.color ?? 0xffffff, roughness: opts.roughness ?? .9, metalness: opts.metalness ?? 0,
    vertexColors: !!opts.vertexColors, side: opts.side ?? THREE.FrontSide,
  });
  if (opts.tex && texturesAllowed) {
    m.map = tex(opts.tex, "diff", opts.metres);
    m.normalMap = tex(opts.tex, "nor", opts.metres);
    const n = opts.normalScale ?? 1; m.normalScale.set(n, n);
  } else if (opts.fallback !== undefined) {
    m.color.set(opts.fallback);
  }
  return m;
}

// Painted plaster: flat paint colour (from the vertex colours) with the plaster texture's surface relief only.
function plasterMat() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 });
  if (texturesAllowed) { m.normalMap = tex("white_rough_plaster", "nor", 2.5); m.normalScale.set(1.4, 1.4); }
  return m;
}

let lib = null;
// One instance of each building material, shared by the village and the FIBUA town.
export function materials() {
  if (lib) return lib;
  lib = {
    brick: pbr({ tex: "red_brick_03", metres: 1.6, fallback: 0x9a5038 }),
    plaster: plasterMat(),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 }),
    ironGalv: pbr({ tex: "corrugated_iron", metres: 2, roughness: .45, metalness: .6, fallback: 0x9aa3a8 }),
    ironRust: pbr({ tex: "rusty_corrugated_iron", metres: 2, roughness: .7, metalness: .3, fallback: 0x7a3e22 }),
    wood: pbr({ tex: "weathered_brown_planks", metres: 1.5, fallback: 0x5d4632 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: .6 }),
    stone: pbr({ tex: "rocky_terrain_02", metres: 2, color: 0x8a8278, fallback: 0x6b655d }),
    tank: new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: .5 }),
  };
  keep(...Object.values(lib));   // shared by the village and the FIBUA town
  return lib;
}

// Box whose UVs are in metres on every face, so textures keep their real-world size on any box.
export function boxGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  // BoxGeometry faces: +x, -x, +y, -y, +z, -z (4 vertices each)
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i; uv.setXY(k, uv.getX(k) * sizes[f][0], uv.getY(k) * sizes[f][1]);
  }
  return g;
}

// Fill a geometry's colour attribute (for vertex-coloured materials such as painted plaster).
export function paint(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

// ---- Materials for the jungle, town and desert environments (Phase 4). Surfaces without a photo texture in
// public/assets get a texture painted in code (project-owned, nothing downloaded, nothing added to the build).
function painted(size, draw, metres) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  draw(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1 / metres, 1 / metres); t.anisotropy = anisotropy;
  return keep(t);
}
function speckle(x, s, base, cols, n, rMax) {
  x.fillStyle = base; x.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) {
    x.globalAlpha = .15 + Math.random() * .35; x.fillStyle = cols[i % cols.length];
    x.beginPath(); x.arc(Math.random() * s, Math.random() * s, .5 + Math.random() * rMax, 0, 7); x.fill();
  }
  x.globalAlpha = 1;
}
let extra = null;
export function extraMaterials() {
  if (extra) return extra;
  const concreteTex = painted(256, (x, s) => {
    speckle(x, s, "#b9b4aa", ["#a29d93", "#cfcac0", "#8f8a80"], 2500, 2);
    x.strokeStyle = "rgba(70,70,70,.35)"; x.lineWidth = 2; x.strokeRect(1, 1, s - 2, s - 2);   // slab joints
  }, 2);
  const asphaltTex = painted(256, (x, s) => speckle(x, s, "#3b3c3e", ["#2c2d2f", "#57585a", "#46474a"], 6000, 1.4), 3);
  const sandTex = painted(256, (x, s) => speckle(x, s, "#d8b98a", ["#c9a571", "#e6cca0", "#b8925e"], 5000, 1.2), 2);
  const tentTex = painted(64, (x, s) => { x.fillStyle = "#fff"; x.fillRect(0, 0, s, s); x.fillStyle = "rgba(0,0,0,.06)"; for (let i = 0; i < s; i += 4) x.fillRect(i, 0, 2, s); }, .5);
  extra = {
    concrete: new THREE.MeshStandardMaterial({ map: concreteTex, roughness: .92, vertexColors: true }),
    asphalt: new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: .85 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x23313a, roughness: .12, metalness: .6 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x7c8287, roughness: .45, metalness: .7 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: .5, metalness: .6 }),
    adobe: new THREE.MeshStandardMaterial({ map: sandTex, roughness: .95, vertexColors: true }),
    sandstone: pbr({ tex: "rocky_terrain_02", metres: 3, color: 0xc49a6c, fallback: 0xb08a5e }),
    canvas: new THREE.MeshStandardMaterial({ map: tentTex, roughness: .9, vertexColors: true, side: THREE.DoubleSide }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffd58a, emissiveIntensity: 0, roughness: .4 }),   // lit at night (Phase 5)
    paintMetal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .4 }),
  };
  keep(...Object.values(extra));
  return extra;
}
// The shared building library plus the Phase 4 materials, for Builder(new library)
export const allMaterials = () => ({ ...materials(), ...extraMaterials() });
