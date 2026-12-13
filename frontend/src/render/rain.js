// Rain: streaks falling in a box that follows the camera. Costs one draw call.
import * as THREE from "three";
import { scene, cam } from "./scene.js";

const N = 2500, BOX = 36, H = 22;
const pos = new Float32Array(N * 6), drops = new Float32Array(N * 3);
for (let i = 0; i < N; i++) drops.set([(Math.random() - .5) * BOX, Math.random() * H, (Math.random() - .5) * BOX], i * 3);
const geo = new THREE.BufferGeometry();
geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: .35, depthWrite: false }));
lines.frustumCulled = false; lines.visible = false;
scene.add(lines);
const c = new THREE.Vector3();

export function updateRain(dt, amount) {
  lines.visible = amount > 0;
  if (!lines.visible) return;
  cam.getWorldPosition(c);
  const fall = 9 * dt, slant = 1.2 * dt;
  for (let i = 0; i < N; i++) {
    let y = drops[i * 3 + 1] - fall;
    if (y < 0) y += H;
    drops[i * 3 + 1] = y; drops[i * 3] += slant;
    if (drops[i * 3] > BOX / 2) drops[i * 3] -= BOX;
    const x = c.x + drops[i * 3], z = c.z + drops[i * 3 + 2], yy = c.y - 6 + y;
    pos.set([x, yy, z, x - .12, yy + .55, z], i * 6);
  }
  geo.attributes.position.needsUpdate = true;
}
