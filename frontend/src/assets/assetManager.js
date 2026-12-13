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
manager.onError = url => { console.warn("TacSim: could not load " + url); };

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
  // A fresh copy of the model, safe to place many times (skinned characters keep their own skeleton).
  async instance(url) {
    const g = await this.loadGLTF(url);
    return { scene: cloneSkinned(g.scene), animations: g.animations };
  },
  // Copy of an already loaded scene (skinned meshes get their own skeleton, geometry is shared).
  cloneScene(scene) { return cloneSkinned(scene); },
  get cached() { return [...cache.keys()]; },
};
