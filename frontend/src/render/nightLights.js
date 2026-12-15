// Night lighting (Phase 5): street lamps, building lights and camp lights are real light sources, not a dark overlay.
// An environment may register hundreds of lamps (ctx.lamp); a small fixed pool of point lights (by quality tier)
// is moved to the lamps nearest the camera, so the lighting cost stays constant. The pool exists only while an
// environment with lamps is loaded (the village has none, so its Phase 0 performance is unchanged). Lamp heads
// glow through the shared emissive "lamp" material. Point lights cast no shadows (too costly on integrated graphics).
import * as THREE from "three";
import { scene, cam } from "./scene.js";
import { quality } from "./quality.js";
import { extraMaterials } from "../world/materials.js";

const POOL = { low: 4, medium: 8, high: 12 };
const state = { lights: [], lamps: [], next: 0, on: 0 };
const camPos = new THREE.Vector3();

// Called when an environment loads (lamps = env.lamps) and when the quality tier changes
export function setLamps(lamps = []) {
  for (const l of state.lights) { scene.remove(l); l.dispose(); }
  state.lights = []; state.lamps = lamps; state.next = 0;
  if (!lamps.length) return;
  const n = POOL[quality.tier] || 4;
  for (let i = 0; i < n; i++) {
    const l = new THREE.PointLight(0xffd9a0, 0, 14, 2);
    l.castShadow = false; l.name = "night-light-" + i;
    scene.add(l); state.lights.push(l);
  }
}

// darkness: 0 by day .. 1 at night (lights fade in at dusk and in very dark weather)
export function updateNightLights(dt, darkness) {
  const lampMat = extraMaterials().lamp;
  lampMat.emissiveIntensity = darkness > .05 ? 2.2 * darkness : 0;
  state.on = darkness;
  if (!state.lights.length) return;
  state.next -= dt;
  if (darkness <= .05) { for (const l of state.lights) l.intensity = 0; return; }
  if (state.next > 0) return;
  state.next = .5;   // reassign twice a second: lamps are fixed, only the camera moves
  cam.getWorldPosition(camPos);
  const near = state.lamps.map(l => [l, (l.x - camPos.x) ** 2 + (l.z - camPos.z) ** 2]).sort((a, b) => a[1] - b[1]);
  state.lights.forEach((light, i) => {
    const pick = near[i];
    if (!pick) { light.intensity = 0; return; }
    const lamp = pick[0];
    light.position.set(lamp.x, lamp.y - .3, lamp.z);
    light.distance = lamp.range * 1.6; light.color.set(lamp.color);
    light.intensity = (lamp.kind === "street" ? 60 : 30) * darkness;
  });
}
export const nightLightState = () => ({ pool: state.lights.length, lamps: state.lamps.length, lit: state.lights.filter(l => l.intensity > 0).length, darkness: +state.on.toFixed(2) });
