// Bench drills: disassembly and assembly in the order given in the weapon data.
import * as THREE from "three";
import { st } from "../core/state.js";
import { snd } from "../core/audio.js";
import { PART_SHAPES } from "../data/weapons.js";
import { groups, raycaster } from "../render/scene.js";
import { task } from "../ui/panel.js";
import { applyShadows } from "../render/environment.js";

const bench = groups.bench;
let parts = [];

const benchPos = m => {
  const n = st.w.parts.length, x = m.userData.i - (n - 1) / 2;
  return m.userData.out ? new THREE.Vector3(x * .55, .99, -.85) : new THREE.Vector3(x * .42, 1.15, -1.7);
};

export function buildBench() {
  bench.clear(); parts = [];
  const table = new THREE.Mesh(new THREE.BoxGeometry(3.2, .06, 1.4), new THREE.MeshStandardMaterial({ color: 0x6d4c41, roughness: .9 }));
  table.position.set(0, .9, -1.25); bench.add(table);
  st.w.parts.forEach((p, i) => {
    const s = PART_SHAPES[i],
      geo = s[0] === "b" ? new THREE.BoxGeometry(s[1], s[2], s[3]) : new THREE.CylinderGeometry(s[1], s[1], s[2], 14),
      m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p[1] }));
    if (s[0] === "c") m.rotation.z = Math.PI / 2;
    m.userData = { i, out: st.mode === "asm" }; m.position.copy(benchPos(m)); bench.add(m); parts.push(m);
  });
  applyShadows(bench);
}

// Index of the part the trainee must pick next, or -1 when finished
export const neededPart = () => {
  const n = st.w.parts.length;
  return st.step >= n ? -1 : (st.mode === "dis" ? st.step : n - 1 - st.step);
};

export function pick(o, d) {
  raycaster.set(o, d);
  const h = raycaster.intersectObjects(parts), n = st.w.parts.length;
  if (!h.length || st.step >= n) return;
  const i = h[0].object.userData.i;
  if (i === neededPart()) {
    h[0].object.userData.out = st.mode === "dis"; st.step++; st.msg = "Correct."; snd(500, .06, "triangle");
    if (st.step >= n) st.tEnd = performance.now();
  } else {
    st.mist++; st.msg = '<span style="color:var(--bad)">Wrong part. Follow the sequence.</span>'; snd(150, .15, "sawtooth");
  }
  task();
}

export function updateBench(dt, t, hint) {
  const need = neededPart();
  parts.forEach(m => {
    m.position.lerp(benchPos(m), Math.min(1, dt * 8));
    const on = hint && m.userData.i === need;
    m.material.emissive.setHex(on ? 0xffffff : 0);
    m.material.emissiveIntensity = on ? .25 + .25 * Math.sin(t * 5) : 0;
  });
}
