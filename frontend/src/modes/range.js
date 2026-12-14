// Target range: standing and moving targets, firing, hit marking and reloading.
import * as THREE from "three";
import { st } from "../core/state.js";
import { snd } from "../core/audio.js";
import { POS } from "../data/weapons.js";
import { groups, raycaster } from "../render/scene.js";
import { hud } from "../ui/panel.js";
import { fibua } from "./fibua.js";
import { applyShadows } from "../render/environment.js";
import { clearGroup } from "../render/dispose.js";

const range = groups.range;
let targets = [], targetMeshes = [];

export function clearRange() { clearGroup(range); targets = []; targetMeshes = []; }

export function buildRange() {
  clearRange();
  const k = st.w.far ? 3 : 1;   // the 81 mm aiming drill uses larger, more distant targets
  [[-4, -15], [0, -25], [4, -35]].forEach(([x, z], i) => {
    const g = new THREE.Group();
    [[.5, 0xffffff, 1], [.33, 0x1e88e5, 5], [.17, 0xd32f2f, 10]].forEach(([r, c, p], j) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshStandardMaterial({ color: c, roughness: .9, side: THREE.DoubleSide }));
      m.position.z = j * .002; m.userData.pts = p; g.add(m); targetMeshes.push(m);
    });
    const pole = new THREE.Mesh(new THREE.BoxGeometry(.06, 1.3, .06), new THREE.MeshStandardMaterial({ color: 0x5d4037, roughness: .9 }));
    pole.position.y = -.95; g.add(pole);
    g.scale.setScalar(k); g.position.set(x * k, 1.5 * k, z * k);
    g.userData = { x0: x * k, sp: .4 + i * .15, ph: i * 2, amp: 7 * k };
    range.add(g); targets.push(g);
  });
  const line = new THREE.Mesh(new THREE.BoxGeometry(14, .02, .1), new THREE.MeshBasicMaterial({ color: 0xd32f2f }));
  line.position.set(0, .01, -2); range.add(line);
  applyShadows(range);
}

export function moveTargets(t) {
  targets.forEach(g => g.position.x = Math.sin(t * g.userData.sp + g.userData.ph) * g.userData.amp);
}

export function fire(o, d) {
  if (!st.held || !range.visible || st.cool > 0 || st.rel > 0) return;
  if (st.mode === "test" && st.tp !== 2) { st.score -= 5; st.cool = .4; st.msg = "Fired without command: -5"; snd(200, .2, "sawtooth"); hud(); return; }
  if (st.ammo <= 0) { hud(); return; }
  st.ammo--; st.shots++; st.cool = st.w.cd;
  snd(90, .15, "sawtooth", .2); snd(900, .04, "square", .08);
  const sp = st.w.spread * POS[st.pos].s * (st.moving ? 2 : 1), dir = d.clone();
  dir.x += (Math.random() - .5) * sp * 2; dir.y += (Math.random() - .5) * sp * 2;
  raycaster.set(o, dir.normalize());
  if (st.mode === "fibua") {
    if (fibua.over) return;
    const f = raycaster.intersectObjects(fibua.shootables())[0];   // walls and buildings stop your shots too
    if (f && f.object.userData.en) { st.hits++; fibua.hurt(f.object.userData.en, f.object.userData.head ? 2 : 1); }
    hud(); return;
  }
  const h = raycaster.intersectObjects(targetMeshes);
  if (h.length) {
    st.hits++; st.score += Math.max(...h.map(i => i.object.userData.pts));
    const par = h[0].object.parent,
      mk = new THREE.Mesh(new THREE.SphereGeometry(.035, 8, 8), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    mk.position.copy(par.worldToLocal(h[0].point.clone())); mk.position.z += .01; par.add(mk);
  }
  hud();
}

export function reload() {
  if (st.held && range.visible && st.rel <= 0 && st.ammo < st.w.mag && st.mode !== "test") { st.rel = st.w.reload; hud(); }
}
