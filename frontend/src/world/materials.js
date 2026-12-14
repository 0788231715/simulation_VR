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
    const t = loader.load("./assets/textures/" + id + "/" + kind + ".jpg");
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
