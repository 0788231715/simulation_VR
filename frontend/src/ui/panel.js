// HUD (bottom left) and task panel (top) text.
import { st, $, name } from "../core/state.js";
import { exploreTask } from "../modes/explore.js";
import { POS } from "../data/weapons.js";
import { groups } from "../render/scene.js";
import { fibua } from "../modes/fibua.js";
import { PHASES, board } from "../modes/test.js";

export function hud() {
  if (!groups.range.visible) { $("hud").innerHTML = ""; return; }
  const top = st.mode === "fibua"
    ? "<b>HP " + fibua.hp + " | Enemies left " + fibua.left() + " | Civilians hit " + fibua.civ + " | Team " + (fibua.follow ? "follow" : "hold (F)") + "</b><br>"
    : st.mode === "test" && st.tp >= 0 ? "<b>" + (st.tp < 3 ? PHASES[st.tp][0].toUpperCase() + " " + Math.ceil(st.tt) + " s" : "CEASE FIRE") + "</b><br>" : "";
  $("hud").innerHTML = top + "<b>" + st.w.name + "</b> | " + POS[st.pos].n + " | Ammo " + st.ammo + "/" + st.w.mag +
    (st.rel > 0 ? " | Reloading..." : st.ammo === 0 && st.mode !== "test" ? " | Press R" : "") +
    "<br>Shots " + st.shots + " | Hits " + st.hits + " | Score " + st.score + " | Accuracy " + (st.shots ? Math.round(st.hits / st.shots * 100) : 0) + "%" +
    '<span class="hudhelp"><br>Mouse aims after you click the view (Esc frees it) | Arrows aim (tap = small step, hold = faster) | C fine aim | Z zoom | Shift steady' +
    (st.mode === "fibua" ? " | WASD move" : "") + "</span>";
}

export function task() {
  if (st.mode === "explore") return exploreTask();
  const t = $("task"), w = st.w, n = w.parts.length; let h = "";
  if (groups.range.visible && st.mode !== "test" && st.mode !== "fibua") { t.style.display = "none"; return; }
  t.style.display = "block";
  if (st.mode === "arm") {
    h = st.held ? "<b>Holding: " + w.name + "</b><br>Choose a firing position and a mode, or return the weapon."
      : "<b>Armoury</b><br>Click a weapon on the rack, or press its number (1 to 5), to take it. Without a mouse: Q / E (gamepad LB / RB) move the marker, Enter (A) takes. VR: aim and pull the trigger.";
  } else if (st.mode === "fibua") {
    h = "<b>FIBUA: clear the town</b><br>" + (st.res || "WASD move, mouse or arrows aim, Space or left mouse button fire. Cross open streets quickly and use buildings and walls as cover. Lower positions are harder to hit. Enemies (armed, red tops) pop up, change position and fire only when they have a clear line to you. Do not shoot civilians (unarmed, everyday clothes; blue in the simple-figure view): two civilian casualties fail the mission. Two buildings have rooms: clear them from the doorways. Your two teammates (olive green) follow you and shoot visible enemies; press F to make them hold or follow. VR: thumbstick moves.");
  } else if (st.mode === "test") {
    h = "<b>Test: " + name() + " | " + w.name + " | " + POS[st.pos].n + "</b><br>" + (st.res || "Follow the range commands. Fire only on FIRE (-5 for each early shot).") + board();
  } else {
    h = w.ok ? "" : '<div class="warn">Placeholder sequence: replace it with the official manual before real training.</div>';
    if (st.step >= n) h += "<b>Completed</b> in " + Math.round((st.tEnd - st.t0) / 1000) + " s with " + st.mist + " mistake(s).";
    else {
      const p = w.parts[st.mode === "dis" ? st.step : n - 1 - st.step];
      h += "<b>" + (st.mode === "dis" ? "Disassemble" : "Assemble") + " " + w.name + ": step " + (st.step + 1) + " of " + n +
        '</b><br><span class="sw" style="background:#' + p[1].toString(16).padStart(6, "0") + '"></span><b>' + p[0] + "</b>: " + p[2] +
        '<br><span class="keys">Click the part. Without a mouse: Q / E (gamepad LB / RB) move the marker, Enter (A) chooses.</span>';
    }
  }
  t.innerHTML = h + (st.mode !== "test" && st.msg ? "<div>" + st.msg + "</div>" : "");
}
