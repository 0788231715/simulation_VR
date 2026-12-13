// WebXR: VR menu (visible only inside the headset), controller rays, and the Enter VR button.
import * as THREE from "three";
import { $ } from "../core/state.js";
import { renderer, rig, v1, v2, q } from "../render/scene.js";
import { label } from "../render/labels.js";
import { reload } from "../modes/range.js";

const MENU = [["Armoury", "arm"], ["Return weapon", "ret"], ["Standing targets", "stand"], ["Moving targets", "move"], ["Disassemble", "dis"], ["Assemble", "asm"],
  ["Test", "test"], ["FIBUA", "fibua"], ["Stand", "p:standing"], ["Kneel", "p:kneeling"], ["Sit", "p:sitting"], ["Prone", "p:prone"]];

export const menu = new THREE.Group();
menu.position.set(-1.5, 1.5, -1.6); menu.rotation.y = .75; menu.visible = false; rig.add(menu);
MENU.forEach(([t, a], i) => { const b = label(t, .5, .12, "#3f6b2a"); b.position.set((i % 2) * .55, -(i >> 1) * .15, 0); b.userData.a = a; menu.add(b); });

export const controllers = [renderer.xr.getController(0), renderer.xr.getController(1)];

// trigger(origin, direction) is the shared "select" action from input/controls.js
export function setupXR(trigger) {
  controllers.forEach(c => {
    rig.add(c);
    c.addEventListener("connected", e => { c.userData.src = e.data; });
    c.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -3)]), new THREE.LineBasicMaterial({ color: 0xff4444 })));
    c.addEventListener("selectstart", () => { c.getWorldPosition(v1); v2.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(q)); trigger(v1.clone(), v2.clone()); });
    c.addEventListener("squeezestart", reload);
  });
  const vr = $("vr");
  if (navigator.xr) {
    navigator.xr.isSessionSupported("immersive-vr").then(ok => { vr.disabled = !ok; if (!ok) vr.title = "No VR headset detected"; }).catch(() => vr.disabled = true);
  } else { vr.disabled = true; vr.title = "WebXR not available"; }
  vr.onclick = async () => {
    try {
      const s = await navigator.xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor"] });
      renderer.xr.setReferenceSpaceType("local-floor"); await renderer.xr.setSession(s);
    } catch (err) { alert("Could not start VR: " + err.message); }
  };
}

// Thumbstick movement summed over both controllers
export function xrMove() {
  let mx = 0, mz = 0;
  controllers.forEach(c => { const g = c.userData.src && c.userData.src.gamepad; if (g && g.axes.length > 3) { mx += g.axes[2]; mz += g.axes[3]; } });
  return [mx, mz];
}
