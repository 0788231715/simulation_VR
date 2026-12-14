// Bench drills: disassembly and assembly in the order given in the weapon data.
// The inert training model stands on the table; each drill step is one of its part groups, which moves between
// its place in the weapon and a row at the front of the table. The sequence logic is unchanged.
import * as THREE from "three";
import { st } from "../core/state.js";
import { snd } from "../core/audio.js";
import { PART_SHAPES } from "../data/weapons.js";
import { gun } from "../equipment/models.js";
import { groups, raycaster } from "../render/scene.js";
import { task } from "../ui/panel.js";
import { applyShadows } from "../render/environment.js";
import { clearGroup } from "../render/dispose.js";

const bench = groups.bench;
const TABLE_TOP = .93;
let parts = [];

const benchPos = m => (m.userData.out ? m.userData.away : m.userData.home);

export function buildBench() {
  clearGroup(bench); parts = [];
  const wood = new THREE.MeshStandardMaterial({ color: 0x6d4c41, roughness: .9 });
  const table = new THREE.Mesh(new THREE.BoxGeometry(3.2, .06, 1.4), wood);
  table.position.set(0, .9, -1.25); bench.add(table);
  const mat = new THREE.Mesh(new THREE.BoxGeometry(2.9, .004, .5), new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 1 }));   // cleaning mat
  mat.position.set(0, TABLE_TOP + .002, -.85); bench.add(mat);

  // The model on its stand (barrel to the left), seen from its left side like on the rack
  const id = st.held || "ak47", weapon = gun(id), small = id === "mortar";
  weapon.rotation.y = Math.PI / 2; weapon.scale.setScalar(small ? .6 : 1);
  weapon.position.set(0, small ? TABLE_TOP + .22 : TABLE_TOP + .19, -1.4);
  bench.add(weapon);
  if (!small) for (const x of [-.18, .12]) { const s = new THREE.Mesh(new THREE.BoxGeometry(.05, .12, .1), wood); s.position.set(x, TABLE_TOP + .06, -1.4); bench.add(s); }
  weapon.updateMatrixWorld(true);

  const n = st.w.parts.length, box = new THREE.Box3(), c = new THREE.Vector3();
  st.w.parts.forEach((p, i) => {
    let g = weapon.userData.parts[i];
    if (!g) {   // no matching group in the model: a simple block, as before
      const s = PART_SHAPES[i % PART_SHAPES.length];
      g = new THREE.Group();
      const geo = s[0] === "b" ? new THREE.BoxGeometry(s[1], s[2], s[3]) : new THREE.CylinderGeometry(s[1], s[1], s[2], 14);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p[1] })); if (s[0] === "c") m.rotation.z = Math.PI / 2;
      g.add(m); g.position.set((i - (n - 1) / 2) * .42, 1.15, -1.95); bench.add(g); g.updateMatrixWorld(true);
    }
    g.traverse(o => { if (o.isMesh) o.material = o.material.clone(); });   // own materials for the hint glow
    bench.attach(g);                                                        // keep the assembled place, now in bench space
    const home = g.position.clone();
    box.setFromObject(g); box.getCenter(c);
    // invisible, slightly padded hit box so thin parts (springs, rods) are easy to pick
    const size = box.getSize(new THREE.Vector3()).addScalar(.03);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshBasicMaterial({ visible: false }));
    hit.name = "hit"; hit.position.copy(c); bench.add(hit); g.attach(hit);
    const away = home.clone().add(new THREE.Vector3((i - (n - 1) / 2) * .48 - c.x, TABLE_TOP + .004 - box.min.y, -.85 - c.z));
    g.userData.i = i; g.userData.home = home; g.userData.away = away; g.userData.out = st.mode === "asm";
    g.position.copy(benchPos(g));
    parts.push(g);
  });
  applyShadows(bench);
}

// Index of the part the trainee must pick next, or -1 when finished
export const neededPart = () => {
  const n = st.w.parts.length;
  return st.step >= n ? -1 : (st.mode === "dis" ? st.step : n - 1 - st.step);
};

const partOf = o => { while (o && o.userData.i === undefined) o = o.parent; return o; };

// The part under a ray: the first visible surface hit wins; the padded hit boxes only catch near misses.
export function partUnder(o, d) {
  raycaster.set(o, d);
  const h = raycaster.intersectObjects(parts, true);
  const real = h.find(x => x.object.name !== "hit"), first = real || h[0];
  return first ? partOf(first.object) : null;
}

export function pick(o, d) {
  const g = partUnder(o, d); if (g) choosePart(g);
}

// The bench parts in table order (for keyboard and gamepad selection)
export const benchParts = () => parts;

// Choosing a part, by mouse, VR controller, keyboard or gamepad: right part = next step, wrong part = mistake.
export function choosePart(g) {
  const n = st.w.parts.length;
  if (st.step >= n || !g) return;
  const i = g.userData.i;
  if (i === neededPart()) {
    g.userData.out = st.mode === "dis"; st.step++; st.msg = "Correct."; snd(500, .06, "triangle");
    if (st.step >= n) st.tEnd = performance.now();
  } else {
    st.mist++; st.msg = '<span style="color:var(--bad)">Wrong part. Follow the sequence.</span>'; snd(150, .15, "sawtooth");
  }
  task();
}

export function updateBench(dt, t, hint) {
  const need = neededPart();
  parts.forEach(g => {
    g.position.lerp(benchPos(g), Math.min(1, dt * 8));
    const on = hint && g.userData.i === need, k = on ? .25 + .25 * Math.sin(t * 5) : 0;
    g.traverse(o => { if (o.isMesh && o.material.emissive) { o.material.emissive.setHex(on ? 0xffffff : 0); o.material.emissiveIntensity = k; } });
  });
}
