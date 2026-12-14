// Choosing without a mouse: on the weapon rack and on the bench, a marker shows the focused item.
// Keyboard: Q / E move the marker, Enter chooses. Gamepad: LB / RB move it, A chooses.
// Choosing goes through the same functions as a mouse click or VR trigger, so drill mistakes count the same way.
import * as THREE from "three";
import { st } from "../core/state.js";
import { WEAPONS } from "../data/weapons.js";
import { scene, groups } from "../render/scene.js";
import { benchParts, choosePart } from "../modes/drills.js";
import { takeFromRack } from "../modes/armoury.js";
import { task } from "../ui/panel.js";
import { keep } from "../render/dispose.js";

const marker = new THREE.Mesh(new THREE.ConeGeometry(.035, .08, 12), new THREE.MeshBasicMaterial({ color: 0xffd23f, depthTest: false }));
marker.rotation.x = Math.PI;   // pointing down at the item
marker.renderOrder = 10; marker.visible = false; marker.name = "focus-marker";
keep(marker.geometry, marker.material);
scene.add(marker);

const box = new THREE.Box3(), top = new THREE.Vector3();
let index = 0, active = false;

// Items that can be chosen in the current mode, in left-to-right order
function items() {
  if (groups.rack.visible) return groups.rack.children.filter(o => o.userData.groups && o.userData.id);
  // ordered by place along the weapon (stable while parts move, and not the drill order, which would give it away)
  if (groups.bench.visible) return [...benchParts()].sort((a, b) => a.userData.home.x - b.userData.home.x || a.userData.home.y - b.userData.home.y);
  return [];
}

export const focus = {
  // d = -1 or +1: move the marker (the first press only shows it)
  move(d) {
    const list = items(); if (!list.length) return;
    if (!active) { active = true; index = 0; }
    else index = (index + d + list.length) % list.length;
    st.msg = "Focused: " + describe(list[index]) + ". Enter or A to choose."; task();
  },
  choose() {
    const list = items(); if (!active || !list.length) return false;
    const it = list[index % list.length];
    if (groups.rack.visible) takeFromRack(it.userData.id); else choosePart(it);
    task(); return true;
  },
  get active() { return active; },
  // the focused item: { rack: weapon id } or { part: drill step index }, or null (read by tests)
  get current() {
    const list = active ? items() : []; if (!list.length) return null;
    const it = list[index % list.length];
    return groups.rack.visible ? { rack: it.userData.id } : { part: it.userData.i };
  },
  // entering a mode (or the rack being rebuilt after returning a weapon) starts without a marker
  reset() { active = false; index = 0; },
  update(t) {
    const list = active ? items() : [];
    marker.visible = list.length > 0;
    if (!marker.visible) return;
    const it = list[index % list.length];
    box.setFromObject(it); box.getCenter(top); top.y = box.max.y;
    marker.position.set(top.x, top.y + .07 + Math.sin(t * 4) * .012, top.z);
  },
};

function describe(o) {
  if (o.userData.id && o.userData.groups) return WEAPONS[o.userData.id].name;
  const i = o.userData.i;
  return st.w.parts[i] ? st.w.parts[i][0] : "part " + (i + 1);
}
