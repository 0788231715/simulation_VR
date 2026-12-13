// Simple procedural weapon models (inert training representations).
// Phase 5 replaces these with detailed glTF models; the function signature stays the same.
import * as THREE from "three";
import { GUN_SIZES } from "../data/weapons.js";

export function gun(id) {
  const g = new THREE.Group(),
    B = (a, b, c) => new THREE.BoxGeometry(a, b, c),
    C = (r, l) => new THREE.CylinderGeometry(r, r, l, 12),
    add = (geo, c, x, y, z, rx) => {
      const o = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: c, roughness: .6, metalness: .3 }));
      o.position.set(x, y, z); if (rx) o.rotation.x = rx; g.add(o);
    };
  if (id === "mortar") {
    add(B(.3, .02, .3), 0x37474f, 0, -.35, 0); add(C(.04, .8), 0x455a64, 0, 0, 0, .25);
    add(B(.02, .02, .4), 0x37474f, .12, -.1, -.05, -.3); add(B(.02, .02, .4), 0x37474f, -.12, -.1, -.05, -.3);
    return g;
  }
  const [L, Bl, St, mag, bip, box] = GUN_SIZES[id];
  add(B(.06, .08, L), 0x30363a, 0, 0, 0);
  add(C(.012, Bl), 0x1c1f21, 0, .01, -(L / 2 + Bl / 2), Math.PI / 2);
  add(B(.07, .06, L * .45), 0x6d4c41, 0, -.005, -L * .3);
  add(B(.05, .09, St), 0x6d4c41, 0, -.015, L / 2 + St / 2);
  add(B(.04, .1, .05), 0x222222, 0, -.085, L * .2, .3);
  if (mag) add(B(.035, .16, .06), 0x3b3b3b, 0, -.12, -.03, .25);
  if (box) add(B(.1, .12, .16), 0x4e5d3a, -.09, -.05, 0);
  if (bip) { add(B(.01, .18, .01), 0x222222, .04, -.1, -L / 2 - .05, .35); add(B(.01, .18, .01), 0x222222, -.04, -.1, -L / 2 - .05, .35); }
  return g;
}
