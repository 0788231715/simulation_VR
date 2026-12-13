// Equipment viewer: look at the inert training models up close. Drag to turn, wheel to zoom, click a part for
// its name and description, slider for an exploded view. The trainer is paused while the viewer is open.
// Descriptions: identification only, plus the drill step text from the weapon data (WEAPONS). Weapons with
// a placeholder procedure say so; no procedure text is invented here.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { WEAPONS, RULES } from "../data/weapons.js";
import { gun } from "./models.js";
import { renderer } from "../render/scene.js";
import { st, $ } from "../core/state.js";

const IDENT = {
  receiver: "Receiver: the main body; the other groups fit to it.",
  barrel: "Barrel. Training model: solid, with no bore.",
  handguard: "Lower handguard.",
  grip: "Pistol grip.",
  stock: "Butt stock, carrying the INERT TRAINING MODEL plate.",
  bipod: "Bipod.",
  sight: "Sight (outside shape only).",
  baseplate: "Base plate.",
  accessories: "Accessories: muzzle cover and cleaning staff.",
};

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1d2327);
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, .02, 50);
scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x30302a, 1.4));
const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-2, 3, 2.5); scene.add(key);
const rim = new THREE.DirectionalLight(0xbfd4ff, 1.1); rim.position.set(2, 1.5, -3); scene.add(rim);
const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 48), new THREE.MeshStandardMaterial({ color: 0x2a3237, roughness: .9 }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);

const orbit = { yaw: Math.PI - .45, pitch: .25, dist: 1.4, target: new THREE.Vector3() };
let model = null, selected = null, explode = 0, openedAt = 0;
const base = new Map();

export const viewer = {
  open: false,
  show(id) {
    build();
    this.open = true; openedAt = performance.now();
    $("eqv").style.display = "flex"; document.body.classList.add("viewing");
    if (document.pointerLockElement) document.exitPointerLock();
    load(id && WEAPONS[id] ? id : (st.held || "ak47"));
  },
  hide() {
    this.open = false; $("eqv").style.display = "none"; document.body.classList.remove("viewing");
    st.t0 += performance.now() - openedAt;   // time spent here does not count towards a drill, test or mission
  },
  render() {
    const c = orbit, cp = Math.cos(c.pitch);
    camera.position.set(c.target.x + Math.cos(c.yaw) * cp * c.dist, c.target.y + Math.sin(c.pitch) * c.dist, c.target.z + Math.sin(c.yaw) * cp * c.dist);
    camera.lookAt(c.target);
    // centre the model in the space right of the side panel
    const pw = $("eqvPanel").offsetWidth + 24, wide = innerWidth > 700;
    camera.aspect = innerWidth / innerHeight;
    if (wide) camera.setViewOffset(innerWidth, innerHeight, -pw / 2, 0, innerWidth, innerHeight); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    if (model) for (const [g, p] of base) g.position.copy(p).addScaledVector(g.userData.explode, explode * (model.userData.id === "mortar" ? .45 : .22));
    renderer.render(scene, camera);
  },
  get model() { return model; },
};

function load(id) {
  if (model) scene.remove(model);
  base.clear(); selected = null;
  model = gun(id);
  model.traverse(o => { if (o.isMesh) o.material = o.material.clone(); });
  for (const g of Object.values(model.userData.groups)) base.set(g, g.position.clone());
  // stand the model above the floor, centred
  const box = new THREE.Box3().setFromObject(model), c = box.getCenter(new THREE.Vector3());
  model.position.set(-c.x, -box.min.y + .12, -c.z);
  scene.add(model);
  orbit.target.set(0, box.getSize(new THREE.Vector3()).y / 2 + .12, 0);
  orbit.dist = Math.max(.9, box.getSize(new THREE.Vector3()).length() * 1.6); orbit.yaw = Math.PI - .45; orbit.pitch = .25;
  $("eqvW").value = id;
  const w = WEAPONS[id];
  $("eqvNote").innerHTML = w.ok
    ? "Drill steps shown with each part come from the trainer's procedure data."
    : "<b>Placeholder procedure.</b> The official procedure for this model has not been supplied, so no step text is shown.";
  // part list
  const list = $("eqvParts"); list.innerHTML = "";
  for (const g of Object.values(model.userData.groups)) {
    const b = document.createElement("button"); b.textContent = g.userData.label + (g.userData.part >= 0 ? "  (step " + (g.userData.part + 1) + ")" : "");
    b.onclick = () => select(g); b.dataset.key = g.userData.key; list.appendChild(b);
  }
  select(null);
}

function describe(g) {
  const w = WEAPONS[model.userData.id], u = g.userData;
  if (u.part >= 0) {
    const [name, , text] = w.parts[u.part];
    return "<b>" + name + "</b>: drill step " + (u.part + 1) + " of " + w.parts.length + ". " + (w.ok ? text : "Placeholder: official text not supplied.");
  }
  return IDENT[u.key] || u.label;
}

function select(g) {
  selected = g;
  model.traverse(o => { if (o.isMesh && o.material.emissive) o.material.emissive.setHex(0); });
  if (g) g.traverse(o => { if (o.isMesh && o.material.emissive) { o.material.emissive.setHex(0x3a6ea5); o.material.emissiveIntensity = .6; } });
  $("eqvInfo").innerHTML = g ? describe(g) : "Click a part, or pick one from the list.";
  document.querySelectorAll("#eqvParts button").forEach(b => b.classList.toggle("on", !!g && b.dataset.key === g.userData.key));
}

// ---- overlay and input -------------------------------------------------------------------------
let built = false;
function build() {
  if (built) return; built = true;
  // neutral studio lighting so the parkerised metal reads as metal (made once, on first opening)
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .9; pm.dispose();
  const sel = $("eqvW");
  for (const id in WEAPONS) { const o = document.createElement("option"); o.value = id; o.textContent = WEAPONS[id].name; sel.appendChild(o); }
  sel.onchange = () => { load(sel.value); sel.blur(); };
  $("eqvX").oninput = e => { explode = +e.target.value; };
  $("eqvClose").onclick = () => viewer.hide();
  $("eqvRules").innerHTML = RULES.map(r => "<li>" + r + "</li>").join("");
  const stage = $("eqvStage"), ray = new THREE.Raycaster();
  let down = null;
  stage.addEventListener("pointerdown", e => { down = { x: e.clientX, y: e.clientY, moved: false }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener("pointermove", e => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) down.moved = true;
    orbit.yaw += dx * .008; orbit.pitch = Math.max(-.2, Math.min(1.35, orbit.pitch + dy * .006));
    down.x = e.clientX; down.y = e.clientY;
  });
  stage.addEventListener("pointerup", e => {
    if (down && !down.moved && model) {
      ray.setFromCamera({ x: e.clientX / innerWidth * 2 - 1, y: -e.clientY / innerHeight * 2 + 1 }, camera);
      const h = ray.intersectObject(model, true)[0];
      let o = h && h.object; while (o && !o.userData.key) o = o.parent;
      select(o || null);
    }
    down = null;
  });
  stage.addEventListener("wheel", e => { e.preventDefault(); orbit.dist = Math.max(.35, Math.min(4, orbit.dist * (1 + Math.sign(e.deltaY) * .1))); }, { passive: false });
  addEventListener("keydown", e => { if (e.code === "Escape" && viewer.open) viewer.hide(); });
  addEventListener("resize", () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
}
