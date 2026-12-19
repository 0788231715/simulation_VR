// Switching between modes and handling menu actions (buttons, keys, VR menu).
import { st, $ } from "../core/state.js";
import { snd } from "../core/audio.js";
import { POS } from "../data/weapons.js";
import { cam, rig, groups, setFov } from "../render/scene.js";
import { hud, task } from "../ui/panel.js";
import { buildRack, giveBack } from "./armoury.js";
import { buildRange, clearRange } from "./range.js";
import { buildBench } from "./drills.js";
import { startTest } from "./test.js";
import { fibua } from "./fibua.js";
import { focus } from "../input/focus.js";
import { explore } from "./explore.js";
import { fleet } from "../vehicles/fleet.js";
import { squad } from "../vehicles/squad.js";
import { ops } from "../ops/runtime.js";

export const isRangeMode = m => m === "stand" || m === "move" || m === "test" || m === "fibua";

export function setMode(m) {
  if (m !== "explore" || st.mode !== "explore") { if (ops.active) ops.finish("abandoned"); fleet.exit(true); squad.clear(); }   // leaving Explore (or restarting it)
  st.mode = m; st.step = 0; st.mist = 0; st.msg = ""; st.t0 = performance.now(); st.tEnd = 0; st.tp = -1; st.res = "";
  const isR = isRangeMode(m), isB = m === "dis" || m === "asm";
  groups.range.visible = isR; groups.bench.visible = isB; groups.rack.visible = m === "arm"; groups.town.visible = m === "fibua";
  $("mm").style.display = m === "fibua" ? "block" : "none";
  st.zoom = false; setFov(70);
  rig.position.x = rig.position.z = 0; fibua.flash = 0; $("fl").style.opacity = 0;
  $("cross").style.display = isR ? "block" : "none";
  if (st.heldModel) st.heldModel.visible = isR;
  if (isR) { if (m === "fibua") { clearRange(); fibua.start(); } else buildRange(); }
  focus.reset();
  if (isB) buildBench();
  if (m === "arm") buildRack();
  st.ammo = st.w.mag; st.rel = 0; st.shots = st.hits = st.score = 0; st.yaw = 0; st.pitch = isB ? -.35 : 0;
  if (m === "test") startTest();
  if (m === "explore") { if (st.heldModel) st.heldModel.visible = false; explore.start(); }
  $("usePrompt").hidden = true;
  document.querySelectorAll("[data-a]").forEach(b => b.classList.toggle("on", b.dataset.a === m));
  if (!isR && document.pointerLockElement) document.exitPointerLock();
  task(); hud();
  cam.updateProjectionMatrix();
}

export function act(a) {
  if (a.startsWith("p:")) { st.pos = a.slice(2); $("pos").value = st.pos; snd(500, .05); hud(); return; }
  if (a === "ret") { giveBack(); setMode("arm"); st.msg = "Weapon returned to the rack."; task(); return; }
  if (a === "explore") { setMode("explore"); return; }   // exploring needs no weapon
  if (a !== "arm" && !st.held) { setMode("arm"); st.msg = "Take a weapon from the rack first."; task(); return; }
  if (a === "fibua" && st.w.far) { setMode("arm"); st.msg = "FIBUA needs a small arm. Return the 81 mm and take another weapon."; task(); return; }
  setMode(a);
}

export const POSITION_IDS = Object.keys(POS);
