// Armoury: weapon rack, taking and returning a weapon, holding it in view or in the VR hand.
import * as THREE from "three";
import { st } from "../core/state.js";
import { snd } from "../core/audio.js";
import { WEAPONS } from "../data/weapons.js";
import { gun } from "../equipment/models.js";
import { label } from "../render/labels.js";
import { renderer, cam, groups } from "../render/scene.js";
import { applyShadows } from "../render/environment.js";
import { clearGroup, disposeTree } from "../render/dispose.js";
import { mergeByMaterial } from "../render/merge.js";

const rack = groups.rack;

export function buildRack() {
  clearGroup(rack);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.7, .08), new THREE.MeshStandardMaterial({ color: 0x4b5443, roughness: .9 }));
  wall.position.set(0, 1.3, -2.3); rack.add(wall);
  Object.keys(WEAPONS).forEach((id, i) => {
    if (st.held === id) return;
    const parts = gun(id); parts.scale.setScalar(id === "mortar" ? .5 : .8); parts.rotation.y = Math.PI / 2;
    parts.position.set(-1.25 + (i % 3) * 1.25, 1.55 - Math.floor(i / 3) * .7, -2.2);
    // In the rack the parts never move, so each weapon is drawn as one mesh per material (about 5 draws instead of
    // about 25, in the main and the shadow pass). Taking it builds the full part model.
    const g = mergeByMaterial(parts); g.userData.id = id; g.userData.groups = true; rack.add(g);
    const hitBox = new THREE.Mesh(new THREE.BoxGeometry(.45, .45, 1.2), new THREE.MeshBasicMaterial({ visible: false }));
    g.add(hitBox);
    const l = label((i + 1) + ". " + WEAPONS[id].name, .8, .14);
    l.userData.id = id; l.position.set(g.position.x, g.position.y - .27, -2.25); rack.add(l);
  });
  applyShadows(rack);
}

// Choosing a weapon on the rack (mouse, VR, keyboard or gamepad)
export function takeFromRack(id) {
  if (!st.held) take(id); else st.msg = "Return your current weapon first.";
}

export function take(id) {
  st.held = id; st.w = WEAPONS[id];
  dropHeld();
  st.heldModel = gun(id); st.heldModel.scale.setScalar(.6);
  attach(); buildRack(); snd(300, .1, "triangle");
  st.msg = "Weapon taken. Choose a position and a mode.";
}

export function giveBack() {
  dropHeld();
  st.held = null; buildRack(); st.msg = "Weapon returned to the rack.";
}

function dropHeld() {
  const h = st.heldModel;
  if (h) { if (h.parent) h.parent.remove(h); disposeTree(h); }
  st.heldModel = null;
}

// Desktop: weapon in front of the camera. VR: weapon in the first controller.
export function attach() {
  const hv = st.heldModel;
  if (!hv) return;
  if (renderer.xr.isPresenting) { renderer.xr.getController(0).add(hv); hv.position.set(0, -.03, -.08); hv.rotation.set(0, 0, 0); }
  else { cam.add(hv); hv.position.set(.17, -.2, -.4); hv.rotation.set(0, -.05, 0); }
  hv.visible = groups.range.visible;
}
