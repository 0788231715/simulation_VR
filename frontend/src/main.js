// TacSim trainer entry point: wires the modules together and runs the frame loop.
import { st, keys, $ } from "./core/state.js";
import { RULES, POS } from "./data/weapons.js";
import { renderer, scene, cam, rig, groups, timer, v1, v2 } from "./render/scene.js";
import { attach } from "./modes/armoury.js";
import { fire, moveTargets } from "./modes/range.js";
import { updateTest, refreshServerBoard, connectSharedBoard } from "./modes/test.js";
import { updateBench } from "./modes/drills.js";
import { fibua } from "./modes/fibua.js";
import { setMode } from "./modes/router.js";
import { hud } from "./ui/panel.js";
import { menu, setupXR, xrMove } from "./input/xr.js";
import { setupControls, wireButtons, trigger, keyboardAim, keyboardMove, readGamepad, gamepadAim, deadzone, mouse } from "./input/controls.js";

$("rules").innerHTML = RULES.map(r => "<li>" + r + "</li>").join("");
setupControls();
setupXR(trigger);
wireButtons();

renderer.setAnimationLoop(now => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), .1), t = timer.getElapsed(), vp = renderer.xr.isPresenting;
  if (vp !== st.wasVR) { st.wasVR = vp; attach(); menu.visible = vp; }

  const gp = readGamepad();
  if (!vp) {
    gamepadAim(gp, dt);
    keyboardAim(dt);
    const sw = groups.range.visible ? POS[st.pos].s * .004 * (keys.ShiftLeft ? .3 : 1) : 0;   // breathing sway; Shift steadies it
    cam.rotation.set(st.pitch + Math.sin(t * 1.3) * sw, st.yaw + Math.cos(t * .9) * sw, 0, "YXZ");
  }

  // Lower the eye height smoothly for kneeling, sitting and prone.
  const th = groups.range.visible ? POS[st.pos].h - 1.6 : 0;
  rig.position.y += (th - rig.position.y) * Math.min(1, dt * 6);

  st.cool -= dt; st.moving = false;
  if (st.mode === "fibua" && !fibua.over) {
    let [mx, mz] = keyboardMove();
    if (gp.pad && !vp) { mx += deadzone(gp.pad.axes[0]); mz += deadzone(gp.pad.axes[1]); }
    if (vp) { const [a, b] = xrMove(); mx += a; mz += b; }
    fibua.update(dt, mx, mz);
  }
  if (st.rel > 0) { st.rel -= dt; if (st.rel <= 0) { st.ammo = st.w.mag; hud(); } }
  updateTest(dt);
  if ((keys.Space || gp.B(7) || mouse.firing) && groups.range.visible && st.acked) { cam.getWorldPosition(v1); cam.getWorldDirection(v2); fire(v1, v2); }
  if (st.mode === "move" || st.mode === "test") moveTargets(t);
  updateBench(dt, t, $("hint").checked);
  renderer.render(scene, cam);
});

connectSharedBoard();
refreshServerBoard();
setMode("arm");
