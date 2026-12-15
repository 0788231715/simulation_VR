// Terrain mesh and its splat material (grass, red laterite soil, terraced fields, dry grass, rock).
// One mesh with a graded grid: 3 m cells around the training area, widening towards the horizon,
// so there are no seams between near and far terrain.
import * as THREE from "three";
import { texturesAllowed, tex } from "./materials.js";

function axis(fine, fineHalf, growth, far) {
  const out = [0];
  let p = 0, s = fine;
  while (p < far) { p += s; out.push(Math.min(p, far)); if (p > fineHalf) s *= growth; }
  return [...out].reverse().map(v => -v).concat(out.slice(1));
}

// height(x, z) -> metres; splat(x, z, h, slope) -> four layer weights (0..1). The village uses its own
// material (grass, soil, farm, dry, rock); other environments pass `palette` (see paletteMaterial).
// extent: half-size in metres (default 1300); fine: cell size near the centre.
export function buildTerrain({ height, splat, center = [0, 0], mask, palette = null, extent = 1300, fine = 3, fineHalf = 150 }) {
  const xs = axis(fine, fineHalf, 1.07, extent).map(v => v + center[0]), zs = axis(fine, fineHalf, 1.07, extent).map(v => v + center[1]);
  const nx = xs.length, nz = zs.length, n = nx * nz;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), sp = new Float32Array(n * 4);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = xs[i], z = zs[j];
    pos.set([x, height(x, z), z], k * 3); uv.set([x, z], k * 2);
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let t = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx.set([a, c, b, b, c, d], t); t += 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  for (let k = 0; k < n; k++) {
    const x = pos[k * 3], h = pos[k * 3 + 1], z = pos[k * 3 + 2];
    sp.set(splat(x, z, h, 1 - nrm.getY(k)), k * 4);
  }
  g.setAttribute("splat", new THREE.BufferAttribute(sp, 4));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, palette ? paletteMaterial(palette) : terrainMaterial(mask));
  mesh.receiveShadow = true;
  mesh.userData.stats = { vertices: n, triangles: idx.length / 3 };
  return mesh;
}

const terrainMats = new Set();
// Ground wetness 0..1 (rain, flooding: Phase 5): darker and glossier ground on every terrain that supports it
export const terrainWet = { value: 0 };

// Low tier uses a lighter shader (fewer texture reads); Medium and High use the full blend.
export function setTerrainQuality(tier) {
  for (const m of terrainMats) {
    const hq = tier !== "low";
    if (!!m.defines.TERRAIN_HQ !== hq) { if (hq) m.defines.TERRAIN_HQ = 1; else delete m.defines.TERRAIN_HQ; m.needsUpdate = true; }
  }
}

function terrainMaterial(mask) {
  const m = new THREE.MeshStandardMaterial({ roughness: .95, metalness: 0 });
  terrainMats.add(m);
  const maskTex = new THREE.CanvasTexture(mask.canvas);
  maskTex.colorSpace = THREE.NoColorSpace; maskTex.flipY = false;
  if (!texturesAllowed) {   // offline: colours only
    m.onBeforeCompile = sh => patch(sh, maskTex, mask, false);
    return m;
  }
  m.map = tex("rocky_terrain_02", "diff");
  m.normalMap = tex("rocky_terrain_02", "nor");
  m.normalScale.set(.8, .8);
  const extra = {
    tGrass2: tex("leafy_grass", "diff"), tSoil: tex("red_laterite_soil_stones", "diff"), tSoilN: tex("red_laterite_soil_stones", "nor"),
    tFarm: tex("farm_soil", "diff"),
  };
  m.onBeforeCompile = sh => patch(sh, maskTex, mask, true, extra);
  m.customProgramCacheKey = () => "terrain";
  return m;
}

function patch(sh, maskTex, mask, textured, extra = {}) {
  sh.uniforms.tMask = { value: maskTex };
  sh.uniforms.uWet = terrainWet;
  sh.uniforms.maskRect = { value: new THREE.Vector4(mask.origin[0], mask.origin[1], mask.size, mask.size) };
  for (const k in extra) sh.uniforms[k] = { value: extra[k] };
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", "#include <common>\nattribute vec4 splat;\nvarying vec4 vSplat;\nvarying vec3 vWPos;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
  const head = `#include <common>
varying vec4 vSplat; varying vec3 vWPos;
uniform sampler2D tMask; uniform vec4 maskRect;
${textured ? "uniform sampler2D tGrass2, tSoil, tSoilN, tFarm;" : ""}
float tHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(tHash(i), tHash(i+vec2(1,0)), f.x), mix(tHash(i+vec2(0,1)), tHash(i+vec2(1,1)), f.x), f.y); }
// Stripe pattern that fades out where it would be finer than a pixel (avoids shimmering in the distance)
float stripes(float v, float duty){ float w = fwidth(v); return mix(step(duty, fract(v)), 1.0 - duty, smoothstep(0.25, 0.6, w)); }
float soilW; uniform float uWet;`;
  const body = `
vec2 wuv = vWPos.xz;
vec2 muv = (wuv - maskRect.xy) / maskRect.zw;
vec4 mk = (muv.x > 0.0 && muv.x < 1.0 && muv.y > 0.0 && muv.y < 1.0) ? texture2D(tMask, muv) : vec4(0.0);
float n1 = tNoise(wuv * 0.07), n2 = tNoise(wuv * 0.011 + 7.0);
float lipV = vWPos.y / 3.0;
float lip = smoothstep(0.82, 0.97, fract(lipV)) * (1.0 - smoothstep(0.15, 0.4, fwidth(lipV)));   // grass on terrace edges
float farmW = vSplat.y * (1.0 - lip);
soilW = clamp(max(vSplat.x, mk.r * (0.75 + 0.35 * n1)), 0.0, 1.0);
float dryW = clamp(vSplat.z + mk.b * 0.5, 0.0, 1.0);
${textured ? `
#ifdef TERRAIN_HQ
vec3 g1 = mix(texture2D(map, wuv / 4.0).rgb, texture2D(map, wuv / 17.0).rgb, 0.45);
vec3 grass = mix(g1, texture2D(tGrass2, wuv / 3.0).rgb * vec3(0.95, 1.0, 0.75), dryW * 0.8);
vec3 farm = texture2D(tFarm, wuv / 2.5).rgb * vec3(1.2, 0.82, 0.68);
#else
vec3 grass = texture2D(map, wuv / 5.0).rgb * mix(vec3(1.0), vec3(1.25, 1.1, 0.7), dryW * 0.7);
vec3 farm = vec3(0.36, 0.2, 0.12) * (0.8 + 0.4 * n1);
#endif
vec3 soil = vec3(0.45, 0.22, 0.13);
if (soilW + vSplat.w > 0.01) soil = texture2D(tSoil, wuv / 3.0).rgb;
grass *= vec3(0.92, 1.08, 0.85);` : `
vec3 grass = mix(vec3(0.20, 0.33, 0.11), vec3(0.42, 0.40, 0.20), dryW * 0.8) * (0.85 + 0.3 * n1);
vec3 soil = vec3(0.48, 0.22, 0.12) * (0.85 + 0.3 * n1);
vec3 farm = vec3(0.40, 0.22, 0.13) * (0.85 + 0.3 * n1);`}
// fields: mostly green crops in rows over red-brown soil (beans, sorghum, sweet potato)
float crops = 0.55 + 0.45 * tNoise(wuv * 0.02 + 3.0);
farm = mix(farm, vec3(0.17, 0.29, 0.08) * (0.8 + 0.4 * n1), crops * stripes(dot(wuv, vec2(0.7, 0.7)) * 1.4, 0.4));
vec3 col = grass;
col = mix(col, farm, farmW);
col = mix(col, soil * vec3(0.8, 0.78, 0.76), vSplat.w);                  // steep slopes: darker earth
col = mix(col, soil, soilW);
col *= 0.9 + 0.2 * n2;
col *= 1.0 - 0.32 * uWet;              // wet ground is darker (Phase 5)
diffuseColor.rgb *= col;
`;
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", head)
    .replace("#include <map_fragment>", body)
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, uWet);");
  if (textured) {
    sh.fragmentShader = sh.fragmentShader.replace(
      "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
      `#ifdef TERRAIN_HQ
vec3 mapN = mix(texture2D( normalMap, vNormalMapUv / 4.0 ).xyz, texture2D( tSoilN, vNormalMapUv / 3.0 ).xyz, soilW) * 2.0 - 1.0;
#else
vec3 mapN = texture2D( normalMap, vNormalMapUv / 5.0 ).xyz * 2.0 - 1.0;
#endif`);
  }
}

// ---- Palette terrain (Phase 4): five layers (base + the four splat weights), each two colours mixed by noise,
// optionally multiplied by a photo texture. Cheap enough for the Low tier; wetness darkens and smooths it.
// palette: [{ a, b, scale, tex?, texMetres?, detail? } x 5]  (a, b: sRGB colours; detail: how much the texture shows)
const C3 = c => { const k = new THREE.Color(c); return `vec3(${k.r.toFixed(3)}, ${k.g.toFixed(3)}, ${k.b.toFixed(3)})`; };
export function paletteMaterial(palette) {
  const m = new THREE.MeshStandardMaterial({ roughness: .95, metalness: 0 });
  const texs = {};
  palette.forEach((l, i) => { if (l.tex && texturesAllowed) texs["tL" + i] = tex(l.tex, "diff"); });
  const layer = (l, i) => {
    const c = `mix(${C3(l.a)}, ${C3(l.b)}, tNoise(wuv * ${(l.scale ?? .1).toFixed(4)} + ${(i * 13.7).toFixed(1)}))`;
    // A photo texture only adds detail: its brightness divided by its own average brightness (smallest mip level),
    // so the layer keeps the palette colour (no hue shift) and the texture brings the grain, stones and leaves.
    return texs["tL" + i] ? `(${c} * mix(1.0, dot(texture(tL${i}, wuv / ${(l.texMetres ?? 3).toFixed(2)}).rgb, LUM) / max(dot(textureLod(tL${i}, vec2(.5), 12.0).rgb, LUM), .02), ${(l.detail ?? .75).toFixed(2)}))` : c;
  };
  m.onBeforeCompile = sh => {
    sh.uniforms.uWet = terrainWet;
    for (const k in texs) sh.uniforms[k] = { value: texs[k] };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 splat;\nvarying vec4 vSplat;\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec4 vSplat; varying vec3 vWPos; uniform float uWet;
const vec3 LUM = vec3(.2126, .7152, .0722);
${Object.keys(texs).map(k => "uniform sampler2D " + k + ";").join("\n")}
float tHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(tHash(i), tHash(i+vec2(1,0)), f.x), mix(tHash(i+vec2(0,1)), tHash(i+vec2(1,1)), f.x), f.y); }`)
      .replace("#include <map_fragment>", `
vec2 wuv = vWPos.xz;
vec3 col = ${layer(palette[0], 0)};
col = mix(col, ${layer(palette[1], 1)}, vSplat.x);
col = mix(col, ${layer(palette[2], 2)}, vSplat.y);
col = mix(col, ${layer(palette[3], 3)}, vSplat.z);
col = mix(col, ${layer(palette[4], 4)}, vSplat.w);
col *= 0.88 + 0.24 * tNoise(wuv * 0.013 + 5.0);
col *= 1.0 - 0.38 * uWet;
diffuseColor.rgb *= col;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.32, uWet);");
  };
  m.customProgramCacheKey = () => "palette-" + JSON.stringify(palette);
  return m;
}
