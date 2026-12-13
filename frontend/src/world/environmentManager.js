// Environment library: builds each simulated environment on first use and switches between them.
// Every environment is fictional and labelled as simulated on screen.
import * as THREE from "three";
import { scene } from "../render/scene.js";
import { ground } from "../render/environment.js";
import * as village from "./environments/village.js";

const plain = {
  info: { id: "plain", name: "Plain training ground (original)", note: "Simulated environment" },
  build: () => { const g = new THREE.Group(); g.userData.stats = {}; return g; },
};

export const ENVIRONMENTS = { village, plain };
const KEY = "tacsim_environment";
const built = {};
export const world = { id: null, group: null };

export function savedEnvironment() {
  try { const v = localStorage.getItem(KEY); if (ENVIRONMENTS[v]) return v; } catch (e) { /* storage blocked */ }
  return "village";
}

export function setEnvironment(id) {
  if (!ENVIRONMENTS[id]) id = "village";
  if (!built[id]) { built[id] = ENVIRONMENTS[id].build(); scene.add(built[id]); }
  for (const k in built) built[k].visible = k === id;
  ground.visible = id === "plain";
  world.id = id; world.group = built[id];
  const note = document.getElementById("envnote");
  if (note) note.textContent = ENVIRONMENTS[id].info.name + " | " + ENVIRONMENTS[id].info.note;
  try { localStorage.setItem(KEY, id); } catch (e) { /* storage blocked */ }
  return world;
}
