// Renderer, scene, camera rig and the groups each mode draws into.
import * as THREE from "three";
import { baseRatio, dynRes } from "./quality.js";

export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.domElement.style.cssText = "position:fixed;inset:0";
document.body.prepend(renderer.domElement);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c8e0);

// The rig moves the player; the camera sits inside it at eye height.
export const rig = new THREE.Group();
scene.add(rig);
export const cam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, .05, 2600);
cam.position.y = 1.6;
rig.add(cam);

// Sky, lights, fog and ground live in environment.js.

export const groups = { range: new THREE.Group(), bench: new THREE.Group(), rack: new THREE.Group(), town: new THREE.Group() };
groups.town.visible = false;
scene.add(groups.range, groups.bench, groups.rack, groups.town);

export const raycaster = new THREE.Raycaster();
export const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q = new THREE.Quaternion();
export const timer = new THREE.Timer();
timer.connect(document);

addEventListener("resize", () => {
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
  if (!renderer.xr.isPresenting) renderer.setPixelRatio(baseRatio() * dynRes.scale);   // the pixel budget depends on the window size
  renderer.setSize(innerWidth, innerHeight);
});

export function setFov(f) {
  if (cam.fov !== f) { cam.fov = f; cam.updateProjectionMatrix(); }
}
