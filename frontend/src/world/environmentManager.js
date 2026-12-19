// Environment library: the environments the trainer offers, run by the environment engine (world/engine).
// Only the selected environment is kept in memory; switching unloads (disposes) the previous one.
// Every environment is fictional and labelled as simulated on screen.
import * as THREE from "three";
import { ground } from "../render/environment.js";
import { setLightingProfile } from "../render/environment.js";
import { setAmbienceProfile, setSoundSources } from "../core/ambience.js";
import { defineEnvironment, loadEnvironment, loadEnvironmentAsync, current, environments, hasEnvironment, tickEnvironment } from "./engine/engine.js";
import * as village from "./environments/village.js";
import * as jungle from "./environments/jungle.js";
import * as urban from "./environments/urban.js";
import * as desert from "./environments/desert.js";
import * as savannah from "./environments/savannah.js";
import * as mountain from "./environments/mountain.js";
import * as agricultural from "./environments/agricultural.js";
import * as wetland from "./environments/wetland.js";
import * as camp from "./environments/camp.js";

const fromModule = m => ({ info: m.info, profile: m.profile, spawn: m.spawn, build: ctx => m.build(ctx) });
defineEnvironment(fromModule(village));
defineEnvironment(fromModule(jungle));
defineEnvironment(fromModule(urban));
defineEnvironment(fromModule(desert));
defineEnvironment(fromModule(savannah));
defineEnvironment(fromModule(mountain));
defineEnvironment(fromModule(agricultural));   // gap 4: agricultural valley, wetland and military camp
defineEnvironment(fromModule(wetland));
defineEnvironment(fromModule(camp));
defineEnvironment({
  info: { id: "plain", name: "Plain training ground (original)", note: "Simulated environment",
    summary: "The original flat grass training ground with the range.", climate: "Mild", size: "200 x 200 m", features: ["Range"] },
  profile: { climate: { surface: "grass" }, nav: { bounds: { x0: -100, z0: -100, x1: 100, z1: 100 }, cell: 2 } },
  build: ctx => {
    ctx.setSurface(() => "grass");
    ctx.zone({ id: "range", kind: "training", label: "Range (inert training only)", shape: { type: "rect", x0: -22, z0: -125, x1: 22, z1: 2 } });
    const g = new THREE.Group(); g.userData.stats = {}; return g;
  },
});
// Village metadata for the selection screen (the village module predates it)
Object.assign(village.info, {
  summary: "Rolling hills with terraced fields, murram roads, homesteads, a trading centre, the range and the FIBUA training town.",
  climate: "Tropical highland: 15-24 °C", size: "About 500 x 450 m explorable", features: ["Range", "FIBUA training town", "Trading centre", "Rainwater tanks"],
});

export const ENVIRONMENTS = Object.fromEntries(environments().map(i => [i.id, { info: i }]));
const KEY = "tacsim_environment";
// world.env is the loaded engine environment (height, surface, colliders, zones, water, interactions, nav)
export const world = { id: null, group: null, env: null, loading: false };

export function savedEnvironment() {
  try { const v = localStorage.getItem(KEY); if (hasEnvironment(v)) return v; } catch (e) { /* storage blocked */ }
  return "village";
}

function activate(env) {
  ground.visible = env.id === "plain";
  world.id = env.id; world.group = env.group; world.env = env;
  setLightingProfile(env.profile.lighting);
  setAmbienceProfile(env.profile.ambience);
  setSoundSources(env.sounds);
  const note = document.getElementById("envnote");
  if (note) note.textContent = env.info.name + " | " + env.info.note;
  const sel = document.getElementById("env");
  if (sel && sel.value !== env.id) sel.value = env.id;
  try { localStorage.setItem(KEY, env.id); } catch (e) { /* storage blocked */ }
  return world;
}

// Load at once (used at start-up and by tests)
export function setEnvironment(id) {
  if (!hasEnvironment(id)) id = "village";
  return activate(loadEnvironment(id));
}

// Load with the progress bar (the selection screen and the environment list). A failure keeps the trainer
// usable: the error is shown and the plain training ground is loaded instead.
export async function selectEnvironment(id) {
  if (!hasEnvironment(id)) id = "village";
  if (world.loading) return world;
  world.loading = true;
  const box = document.getElementById("loading"), txt = document.getElementById("loadtxt"), bar = document.getElementById("loadbar");
  const name = environments().find(i => i.id === id).name;
  if (box) box.style.display = "flex";
  try {
    const env = await loadEnvironmentAsync(id, { onProgress: (f, label) => {
      if (txt) txt.textContent = "Loading " + name + ": " + label;
      if (bar) bar.style.width = Math.round(f * 100) + "%";
    } });
    activate(env);
  } catch (e) {
    console.error(e);
    if (txt) txt.textContent = "Could not load " + name + ". The plain training ground is shown instead.";
    activate(loadEnvironment("plain"));
    await new Promise(r => setTimeout(r, 2500));
  } finally {
    world.loading = false;
    if (box) box.style.display = "none";
  }
  return world;
}

// Every frame: the loaded environment's own animation (dust, water)
export const updateWorld = (dt, t) => tickEnvironment(dt, t);

// ---- Selection screen: a card per environment with its preview, description, climate, size and features
export function buildEnvironmentPanel(onChoose) {
  const panel = document.getElementById("envPanel"), list = document.getElementById("envList");
  if (!panel || !list) return;
  list.textContent = "";
  for (const i of environments()) {
    const card = document.createElement("div"); card.className = "envcard"; card.dataset.env = i.id;
    const img = document.createElement("img"); img.alt = "Preview of " + i.name; img.loading = "lazy"; img.src = "./previews/" + i.id + ".jpg";
    img.onerror = () => { img.replaceWith(Object.assign(document.createElement("div"), { className: "noprev", textContent: "No preview" })); };
    const h = document.createElement("b"); h.textContent = i.name;
    const p = document.createElement("div"); p.textContent = i.summary || "";
    const m = document.createElement("div"); m.className = "meta"; m.textContent = [i.climate, i.size].filter(Boolean).join(" · ");
    const f = document.createElement("ul"); for (const x of i.features || []) f.appendChild(Object.assign(document.createElement("li"), { textContent: x }));
    const n = document.createElement("div"); n.className = "meta"; n.textContent = i.note;
    const go = document.createElement("button"); go.type = "button"; go.textContent = "Load " + i.name;
    go.onclick = () => { panel.hidden = true; onChoose(i.id); };
    card.append(img, h, p, m, f, n, go);
    list.appendChild(card);
  }
}

export { current as engine, environments };
