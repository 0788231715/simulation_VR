// Animated people: two CC0 base bodies (Quaternius, 65-bone skeleton) and one shared CC0 animation library.
// Clothing is painted in the shader from body zones (computed from bone weights), so every person can wear
// their own colours without extra textures. Upper and lower body can play different clips (for example
// carrying a rifle while walking). See docs/ASSETS.md for sources and licences.
import * as THREE from "three";
import { assets } from "../assets/assetManager.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { gun } from "../equipment/models.js";
import { keep, disposeTree } from "../render/dispose.js";

const BASE = "./assets/characters/";
export const BODY_URLS = { male: BASE + "male.glb", female: BASE + "female.glb" };
export const ANIM_URL = BASE + "animations.glb";

const UPPER = /^(spine_0[23]|neck_01|Head|clavicle|upperarm|lowerarm|hand|index|middle|pinky|ring|thumb)/;
const SKINS = [0x5c3d2e, 0x4a3124, 0x6e4a36, 0x3d281e, 0x7a5540, 0x553829];   // skin tones (sRGB); the base texture adds only shading

let kit = null;
// Browsers block loading model files from a page opened from disk (file://): then the trainer keeps its simple figures.
export const peopleAvailable = location.protocol !== "file:";

// Loads the bodies and the animation clips once; resolves to the kit used by makePerson().
export function loadPeople() {
  if (!kit) kit = Promise.all([assets.loadGLTF(BODY_URLS.male), assets.loadGLTF(BODY_URLS.female), assets.loadGLTF(ANIM_URL)])
    .then(([m, f, a]) => {
      const clips = {}, split = {};
      for (const c of a.animations) {
        clips[c.name] = c;
        const up = c.tracks.filter(t => UPPER.test(t.name)), low = c.tracks.filter(t => !UPPER.test(t.name));
        split[c.name] = { upper: new THREE.AnimationClip(c.name + "_up", c.duration, up), lower: new THREE.AnimationClip(c.name + "_low", c.duration, low) };
      }
      prepareBody(m.scene); prepareBody(f.scene);
      // body geometry, materials and textures are shared by every person: never freed when a scene is rebuilt
      for (const s of [m.scene, f.scene]) s.traverse(o => {
        if (!o.isMesh) return;
        keep(o.geometry);
        for (const mt of [o.material].flat()) { keep(mt); for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap"]) keep(mt[k]); }
      });
      return { male: m, female: f, clips, split };
    })
    .catch(e => { kit = null; throw e; });
  return kit;
}

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- clothing zones ----------------------------------------------------------------------------
// zone = (shirt, sleeve, trousers, shoes) weights per vertex; anything left over is skin.
function prepareBody(scene) {
  shareSkeleton(scene);
  scene.traverse(o => {
    if (!o.isSkinnedMesh || o.geometry.attributes.zone) return;
    const g = o.geometry, names = o.skeleton.bones.map(b => b.name), pos = g.attributes.position,
      si = g.attributes.skinIndex, sw = g.attributes.skinWeight, nor = g.attributes.normal, n = pos.count,
      zone = new Float32Array(n * 4), hair = new Float32Array(n);
    g.computeBoundingBox();
    const y0 = g.boundingBox.min.y, hgt = g.boundingBox.max.y - y0;
    for (let i = 0; i < n; i++) {
      const h = (pos.getY(i) - y0) / hgt; let shirt = 0, sleeve = 0, legs = 0, feet = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k), b = names[si.getComponent(i, k)] || "";
        if (!w) continue;
        if (/^(foot|ball)/.test(b)) feet += w;
        else if (/^(thigh|calf)/.test(b)) legs += w;
        else if (b === "pelvis" || b === "root") (h < .535 ? legs += w : shirt += w);
        else if (/^(spine|clavicle|upperarm)/.test(b)) shirt += w;
        else if (b === "neck_01") shirt += h < .825 ? w : 0;
        else if (/^lowerarm/.test(b)) sleeve += w;
      }
      if (h < .045) { feet = 1; legs = 0; }
      // short, close-cut hair: top and back of the head
      if (h > .925 && nor) hair[i] = smoothstep(.925, .945, h) * Math.max(smoothstep(.05, .35, nor.getY(i)), smoothstep(.1, .45, -nor.getZ(i)) * smoothstep(.9, .94, h));
      zone.set([shirt, sleeve, legs, feet], i * 4);
    }
    g.setAttribute("zone", new THREE.BufferAttribute(zone, 4));
    g.setAttribute("hair", new THREE.BufferAttribute(hair, 1));
  });
}

// The source binds body, eyes and eyebrows to three skins with different inverse bind matrices. Re-express the
// small meshes in the body's bind space once, so every person can drive all of them with a single skeleton
// (each skeleton costs a bone-texture upload per frame).
function shareSkeleton(scene) {
  const skinned = []; scene.traverse(o => { if (o.isSkinnedMesh) skinned.push(o); });
  const body = skinned.reduce((a, b) => (b.geometry.attributes.position.count > a.geometry.attributes.position.count ? b : a));
  body.userData.body = true;
  const inv = body.skeleton.boneInverses.map(m => m.clone().invert());
  for (const o of skinned) {
    if (o === body || o.userData.rebased) continue;
    const corr = o.skeleton.boneInverses.map((m, j) => inv[j].clone().multiply(m));
    const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      M.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k); if (!w) continue;
        const e = corr[si.getComponent(i, k)].elements;
        for (let q = 0; q < 16; q++) M.elements[q] += e[q] * w;
      }
      v.fromBufferAttribute(pos, i).applyMatrix4(M); pos.setXYZ(i, v.x, v.y, v.z);
      if (nor) { N.getNormalMatrix(M); v.fromBufferAttribute(nor, i).applyMatrix3(N).normalize(); nor.setXYZ(i, v.x, v.y, v.z); }
    }
    pos.needsUpdate = true; if (nor) nor.needsUpdate = true;
    o.userData.rebased = true;
    o.bind(body.skeleton, o.bindMatrix);
  }
}

const clothChunk = `
  float lum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)) / .32;     // base texture brightness, about 1 on average
  vec3 skinCol = uSkin * clamp(lum, .6, 1.35);
  skinCol = mix(skinCol, uHair * clamp(lum, .8, 1.1), smoothstep(.3, .7, vHair));
  float shirtA = smoothstep(.4, .6, vZone.x + vZone.y * uSleeve);
  float legA = smoothstep(.4, .6, vZone.z), shoeA = smoothstep(.4, .6, vZone.w);
  float fold = mix(1., clamp(lum, .7, 1.2), .3);   // a little of the body shading shows as cloth folds
  vec3 c = mix(skinCol, uShirt * fold, shirtA);
  c = mix(c, uTrousers * fold, legA);
  c = mix(c, uShoes * fold, shoeA);
  diffuseColor.rgb = c;
  clothMask = max(max(shirtA, legA), shoeA);
`;

function bodyMaterial(src, look) {
  const m = src.clone();
  m.userData.look = look;
  m.onBeforeCompile = sh => {
    const L = m.userData.look;
    sh.uniforms.uSkin = { value: new THREE.Color(L.skin) };
    sh.uniforms.uShirt = { value: new THREE.Color(L.shirt) };
    sh.uniforms.uTrousers = { value: new THREE.Color(L.trousers) };
    sh.uniforms.uShoes = { value: new THREE.Color(L.shoes) };
    sh.uniforms.uSleeve = { value: L.sleeves ? 1 : 0 };
    sh.uniforms.uHair = { value: new THREE.Color(L.hair) };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 zone;\nattribute float hair;\nvarying vec4 vZone;\nvarying float vHair;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvZone = zone; vHair = hair;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vZone;\nvarying float vHair;\nuniform vec3 uSkin, uShirt, uTrousers, uShoes, uHair;\nuniform float uSleeve;")
      .replace("#include <map_fragment>", "#include <map_fragment>\nfloat clothMask = 0.;" + clothChunk)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .93, clothMask);")
      // cloth hides most of the muscle relief of the base body
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, clothMask * .8));");
  };
  m.customProgramCacheKey = () => "tacsim-person";
  return m;
}

// ---- people ------------------------------------------------------------------------------------
const rnd = a => a[Math.floor(Math.random() * a.length)];

// look: { body: "male"|"female", skin, shirt, trousers, shoes, sleeves, height } (missing values are random)
export function makePerson(k, look = {}) {
  const body = look.body || (Math.random() < .5 ? "male" : "female");
  const L = { skin: rnd(SKINS), shirt: 0x8899aa, trousers: 0x333a44, shoes: 0x222222, sleeves: true, hair: 0x14100d, height: body === "male" ? 1.72 : 1.64, ...look, body };
  const src = k[body].scene;
  const scene = assets.cloneScene(src);
  const root = new THREE.Group(); root.name = "person";
  scene.traverse(o => {
    if (!o.isSkinnedMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (o.geometry.attributes.zone) o.material = bodyMaterial(o.material, L);
    else {
      o.castShadow = false;                 // eyes and eyebrows: too small to matter in the shadow map
      o.userData.detail = true;             // and only drawn up close (see update)
      if (/Hair/.test(o.material.name)) { o.material = o.material.clone(); o.material.color.setHex(0x1a1410); }
    }
  });
  // scale to the requested height (the source bodies are about 1.8-1.9 m)
  const bb = new THREE.Box3().setFromObject(src), s = L.height / (bb.max.y - bb.min.y);
  scene.scale.multiplyScalar(s); root.add(scene);
  // Fixed, padded culling spheres (the animations stay near the spot; a fall reaches about one body length).
  // one skeleton per person (see shareSkeleton)
  let bodySkin = null; scene.traverse(o => { if (o.isSkinnedMesh && o.userData.body) bodySkin = o; });
  scene.traverse(o => { if (o.isSkinnedMesh && o !== bodySkin && bodySkin) o.bind(bodySkin.skeleton, o.bindMatrix); });
  scene.updateMatrixWorld(true);
  const details = [];
  scene.traverse(o => {
    if (!o.isSkinnedMesh) return;
    o.computeBoundingSphere(); o.boundingSphere.radius *= 1.6;
    if (o.userData.detail) details.push(o);
  });

  const mixer = new THREE.AnimationMixer(scene), bones = {};
  scene.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const p = { root, mixer, bones, look: L, upper: null, lower: null, full: null, prop: null };
  p.play = (name, fade = .25) => playFull(k, p, name, fade);
  p.playSplit = (upperName, lowerName, fade = .25) => playSplit(k, p, upperName, lowerName, fade);
  // The skeleton is uploaded to the GPU only after the pose changed (an upload per skeleton per frame is
  // expensive on integrated graphics).
  const skel = bodySkin && bodySkin.skeleton;
  if (skel) { const up = skel.update.bind(skel); skel.update = () => { if (p.dirty) { up(); p.dirty = false; } }; }
  p.dirty = true; p.wait = 0; p.step = 0;
  // eye: viewer position (world). Far people animate at a lower rate and lose the small face meshes.
  p.update = (dt, eye) => {
    let every = 1;
    if (eye) {
      const d2 = root.getWorldPosition(_a).distanceToSquared(eye);
      every = d2 < 225 ? 1 : d2 < 1225 ? 2 : 3;
      const near = d2 < 144; details.forEach(o => { o.visible = near; });
    }
    p.wait += dt;
    if (++p.step < every) return;
    p.step = 0; mixer.update(p.wait); p.wait = 0; p.dirty = true;
    if (p.prop) holdProp(p);
  };
  if (look.rifle) giveRifle(p);
  return p;
}

function fadeTo(p, slot, clip, fade) {
  const a = p.mixer.clipAction(clip);
  if (p[slot] === a) return a;
  a.reset().setEffectiveWeight(1).play();
  if (p[slot]) p[slot].crossFadeTo(a, fade, false); else a.fadeIn(fade);
  p[slot] = a; return a;
}

function playFull(k, p, name, fade) {
  if (p.upper || p.lower) { [p.upper, p.lower].forEach(a => a && a.fadeOut(fade)); p.upper = p.lower = null; }
  const a = fadeTo(p, "full", k.clips[name], fade);
  const once = !/Loop/.test(name);
  a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = once;
  return a;
}

function playSplit(k, p, upperName, lowerName, fade) {
  if (p.full) { p.full.fadeOut(fade); p.full = null; }
  fadeTo(p, "upper", k.split[upperName].upper, fade);
  fadeTo(p, "lower", k.split[lowerName].lower, fade);
}

// ---- inert training rifle carried in both hands ---------------------------------------------------
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

// The procedural rifle merged into one vertex-coloured mesh (one draw call instead of one per part), shared by everyone.
let rifleMesh = null;
function rifle() {
  if (!rifleMesh) {
    const src = gun("ak47"), parts = [];
    src.updateMatrixWorld(true);
    src.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      const c = o.material.color, n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
      parts.push(g);
    });
    const geo = mergeGeometries(parts);
    geo.rotateY(Math.PI);                 // the model's barrel points along -Z: turn it to the person's front (+Z)
    rifleMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .3 }));
    keep(rifleMesh.geometry, rifleMesh.material);
    disposeTree(src);   // the parts were only needed to build the merged mesh
  }
  const m = rifleMesh.clone(); m.castShadow = false; return m;   // too thin to matter in the shadow map
}

function giveRifle(p) {
  const holder = new THREE.Group(); holder.add(rifle());
  p.root.add(holder); p.prop = holder;
}

// Held between both hands, barrel pointing where the person faces.
function holdProp(p) {
  const hr = p.bones.hand_r, hl = p.bones.hand_l; if (!hr || !hl) return;
  p.root.updateWorldMatrix(true, false);
  hr.getWorldPosition(_a); hl.getWorldPosition(_b);
  p.root.worldToLocal(_a); p.root.worldToLocal(_b);
  p.prop.position.copy(_a).lerp(_b, .5);
}
