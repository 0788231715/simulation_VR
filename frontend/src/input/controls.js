// Keyboard, mouse (with pointer lock for aiming on the range) and gamepad.
import { st, keys, $ } from "../core/state.js";
import { snd } from "../core/audio.js";
import { POS, WEAPONS } from "../data/weapons.js";
import { renderer, cam, groups, raycaster, v1, v2, setFov } from "../render/scene.js";
import { act } from "../modes/router.js";
import { fire, reload } from "../modes/range.js";
import { pick } from "../modes/drills.js";
import { take } from "../modes/armoury.js";
import { fibua } from "../modes/fibua.js";
import { menu } from "./xr.js";
import { task } from "../ui/panel.js";

const canvas = renderer.domElement;
const MOUSE_SENS = .0022;   // radians per pixel at normal zoom
export const mouse = { firing: false };

// The shared select action: VR menu, rack, bench part or shot, depending on what is visible.
export function trigger(o, d) {
  raycaster.set(o, d);
  if (menu.visible) { const h = raycaster.intersectObjects(menu.children); if (h.length) { act(h[0].object.userData.a); return; } }
  if (groups.rack.visible) {
    for (const x of raycaster.intersectObjects(groups.rack.children, true)) {
      let ob = x.object; while (ob && !ob.userData.id) ob = ob.parent;
      if (ob) { if (!st.held) take(ob.userData.id); else st.msg = "Return your current weapon first."; task(); return; }
    }
    return;
  }
  groups.bench.visible ? pick(o, d) : fire(o, d);
}

const locked = () => document.pointerLockElement === canvas;

export function setupControls() {
  addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT" && e.target.type === "text") return;
    keys[e.code] = true;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
    if (e.code === "KeyR") reload();
    if (e.code === "KeyF" && st.mode === "fibua") fibua.toggleFollow();
    if (e.code === "KeyZ" && !renderer.xr.isPresenting && groups.range.visible) { st.zoom = !st.zoom; setFov(st.zoom ? 28 : 70); }
    const i = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5"].indexOf(e.code);
    if (i >= 0 && e.target.tagName !== "INPUT") {
      if (st.mode === "arm") { const id = Object.keys(WEAPONS)[i]; if (id && !st.held) { take(id); task(); } }
      else if (i < 4) act("p:" + Object.keys(POS)[i]);
    }
  });
  addEventListener("keyup", e => keys[e.code] = false);
  addEventListener("blur", () => { for (const k in keys) keys[k] = false; mouse.firing = false; });

  canvas.addEventListener("pointerdown", e => {
    snd(1, .01);
    if (groups.range.visible) {
      // On the range the shot goes through the crosshair. The first click also captures the mouse for aiming.
      if (!locked() && !renderer.xr.isPresenting && st.acked) canvas.requestPointerLock?.()?.catch?.(() => {});
      if (e.button === 0) mouse.firing = locked();
      cam.getWorldPosition(v1); cam.getWorldDirection(v2); trigger(v1.clone(), v2.clone());
    } else {
      raycaster.setFromCamera({ x: e.clientX / innerWidth * 2 - 1, y: -e.clientY / innerHeight * 2 + 1 }, cam);
      trigger(raycaster.ray.origin.clone(), raycaster.ray.direction.clone());
    }
  });
  addEventListener("pointerup", e => { if (e.button === 0) mouse.firing = false; });
  document.addEventListener("pointerlockchange", () => { if (!locked()) mouse.firing = false; });
  document.addEventListener("mousemove", e => {
    if (!locked() || !groups.range.visible) return;
    const k = MOUSE_SENS * (cam.fov / 70) * (keys.KeyC ? .25 : 1);
    st.yaw -= e.movementX * k;
    st.pitch = Math.max(-.7, Math.min(.7, st.pitch - e.movementY * k));
  });
}

// Keyboard aiming: a tap moves the weapon a tiny step, holding speeds it up.
export function keyboardAim(dt) {
  const ax = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0), ay = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
  st.heldT = (ax || ay) ? st.heldT + dt : 0;
  const spd = (.04 + Math.min(st.heldT, 1.2) * .9) * (keys.KeyC ? .25 : 1) * (cam.fov / 70);
  st.yaw += ax * spd * dt;
  st.pitch = Math.max(-.7, Math.min(.7, st.pitch + ay * spd * dt * .9));
}

export const keyboardMove = () => [(keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0)];

// Gamepad: sticks aim/move, RT fire, LT zoom, X reload, LB/RB position, Y team
const prevButtons = [];
export const deadzone = v => Math.abs(v) > .15 ? v * Math.abs(v) : 0;

export function readGamepad() {
  const pad = (navigator.getGamepads ? [...navigator.getGamepads()] : []).find(g => g && g.axes.length >= 4);
  const B = i => !!(pad && pad.buttons[i] && pad.buttons[i].pressed);
  const edge = i => { const c = B(i), o = prevButtons[i]; prevButtons[i] = c; return c && !o; };
  return { pad, B, edge };
}

export function gamepadAim(gp, dt) {
  const { pad, B, edge } = gp;
  if (!pad) return;
  const zf = cam.fov / 70;
  st.yaw -= deadzone(pad.axes[2]) * dt * 1.3 * zf;
  st.pitch = Math.max(-.7, Math.min(.7, st.pitch - deadzone(pad.axes[3]) * dt * zf));
  setFov((st.zoom || B(6)) ? 28 : 70);
  const ks = Object.keys(POS), cyc = d => act("p:" + ks[(ks.indexOf(st.pos) + d + ks.length) % ks.length]);
  if (edge(2)) reload(); if (edge(4)) cyc(-1); if (edge(5)) cyc(1);
  if (edge(3) && st.mode === "fibua") fibua.toggleFollow();
}

export function wireButtons() {
  document.querySelectorAll("[data-a]").forEach(b => b.onclick = () => act(b.dataset.a));
  $("pos").onchange = e => act("p:" + e.target.value);
  $("sn").oninput = () => { if (st.mode === "test") task(); };
  $("saf").onclick = () => { $("gate").style.display = "flex"; };
  $("ok").onclick = () => { st.acked = true; $("gate").style.display = "none"; };
}
