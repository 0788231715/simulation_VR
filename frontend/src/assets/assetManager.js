// Loads glTF 2.0 (.glb/.gltf) models with Draco or meshopt geometry and KTX2 textures, caches them,
// and shows a loading screen while anything is pending. Every model in the project goes through here.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { renderer } from "../render/scene.js";
import { $ } from "../core/state.js";

export const manager = new THREE.LoadingManager();
const overlay = () => $("loading");
manager.onStart = () => { overlay().style.display = "flex"; };
manager.onProgress = (url, done, total) => { $("loadtxt").textContent = "Loading assets " + done + " / " + total; $("loadbar").style.width = Math.round(done / total * 100) + "%"; };
manager.onLoad = () => { overlay().style.display = "none"; };
// Every failed load is recorded (assets.failures) and shown to the user once, never silently ignored.
export const failures = [];
manager.onError = url => {
  console.warn("TacSim: could not load " + url);
  if (!failures.includes(url)) failures.push(url);
  const n = document.getElementById("assetWarn");
  if (n) { n.hidden = false; n.textContent = failures.length + " asset(s) could not be loaded; simple stand-ins are shown."; }
};

// Stand-in for a model that could not be loaded: a neutral box of the expected size, clearly named as missing.
function placeholder(url, size = [.5, .5, .5]) {
  const g = new THREE.BoxGeometry(...size); g.translate(0, size[1] / 2, 0);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: .8, wireframe: false }));
  m.name = "missing-asset"; m.userData.missing = url;
  const scene = new THREE.Group(); scene.add(m); scene.userData.missing = url;
  return { scene, animations: [], missing: true };
}

// The Draco and Basis decoders are emitted next to the bundle by Vite and loaded only when a model needs them.
const draco = new DRACOLoader(manager);
const ktx2 = new KTX2Loader(manager).detectSupport(renderer);
const gltf = new GLTFLoader(manager).setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);

const cache = new Map();

export const assets = {
  // Resolves to the parsed glTF ({ scene, animations, ... }). Loads each URL only once.
  loadGLTF(url) {
    if (!cache.has(url)) {
      cache.set(url, gltf.loadAsync(url).then(g => {
        g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        return g;
      }).catch(e => { cache.delete(url); throw e; }));
    }
    return cache.get(url);
  },
  // Like loadGLTF, but a model that fails to load resolves to a labelled stand-in (opts.size) instead of an error.
  async loadOrPlaceholder(url, opts = {}) {
    try { return await this.loadGLTF(url); }
    catch (e) { if (!failures.includes(url)) manager.onError(url); return placeholder(url, opts.size); }
  },
  // A fresh copy of the model, safe to place many times (skinned characters keep their own skeleton).
  async instance(url) {
    const g = await this.loadGLTF(url);
    return { scene: cloneSkinned(g.scene), animations: g.animations };
  },
  // Free a cached model's GPU memory when nothing uses it any more (copies share its geometry).
  async release(url) {
    const p = cache.get(url); if (!p) return false;
    cache.delete(url);
    try {
      const g = await p, done = new Set();
      g.scene.traverse(o => {
        if (o.geometry && !done.has(o.geometry)) { done.add(o.geometry); o.geometry.dispose(); }
        for (const m of [].concat(o.material || [])) if (!done.has(m)) { done.add(m); for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); }
      });
    } catch (e) { /* it never loaded: nothing to free */ }
    return true;
  },
  failures,
  // Copy of an already loaded scene (skinned meshes get their own skeleton, geometry is shared).
  cloneScene(scene) { return cloneSkinned(scene); },
  get cached() { return [...cache.keys()]; },
};
