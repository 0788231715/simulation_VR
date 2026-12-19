// TacSim trainer entry point: wires the modules together and runs the frame loop.
import { loadPeople, makePerson } from "./characters/characters.js";
import { st, keys, $ } from "./core/state.js";
import { RULES, POS } from "./data/weapons.js";
import { renderer, scene, cam, rig, groups, timer, v1, v2 } from "./render/scene.js";
import { attach } from "./modes/armoury.js";
import { fire, moveTargets } from "./modes/range.js";
import { updateTest, refreshServerBoard, connectSharedBoard } from "./modes/test.js";
import { updateBench, partUnder, neededPart } from "./modes/drills.js";
import { viewer } from "./equipment/viewer.js";
import { focus } from "./input/focus.js";
import { fibua } from "./modes/fibua.js";
import { explore } from "./modes/explore.js";
import { fleet } from "./vehicles/fleet.js";
import { squad } from "./vehicles/squad.js";
import { radio } from "./vehicles/radio.js";
import { VEHICLES } from "./vehicles/catalogue.js";
import { setMode } from "./modes/router.js";
import { TacAPI } from "./net/api.js";
import { hud } from "./ui/panel.js";
import { menu, setupXR, xrMove } from "./input/xr.js";
import { initQuality, quality, saveQualityChoice, dynRes, baseRatio } from "./render/quality.js";
import { applyQuality, setTimeOfDay, updateEnvironment, clockState, TIMES, sunElevation, shadowGroups, setWeather, weather, daylight } from "./render/environment.js";
import { setEnvironment, selectEnvironment, savedEnvironment, world, environments, buildEnvironmentPanel, updateWorld } from "./world/environmentManager.js";
import { populate, updateVillagers, villagers } from "./world/villagers.js";
import { population } from "./characters/population.js";
import { conditions } from "./world/conditions.js";
import { setLamps, nightLightState } from "./render/nightLights.js";
import { Vector3 } from "three";
const eye = new Vector3();   // camera position, for villager detail
import { wind } from "./world/vegetation.js";
import { setTerrainQuality, terrainWet } from "./world/terrain.js";
import { setAnisotropy } from "./world/materials.js";
import { startAmbience, setAmbience, updateAmbience } from "./core/ambience.js";
import { assets } from "./assets/assetManager.js";
import { updateStats, showStats, perf } from "./ui/stats.js";
import { ops, OPS } from "./ops/runtime.js";
import { comms } from "./ops/comms.js";
import { initOperations, startOp, showOperations } from "./ops/panel.js";
import { personnelLink } from "./characters/personnel.js";
import { setupControls, wireButtons, trigger, keyboardAim, keyboardMove, readGamepad, gamepadAim, deadzone, mouse } from "./input/controls.js";

$("rules").innerHTML = RULES.map(r => "<li>" + r + "</li>").join("");
setupControls();
setupXR(trigger);
wireButtons();

// ----- View settings: time of day, graphics quality, performance meter
initQuality(renderer);
$("qual").value = quality.choice;
$("qual").options[0].text = "Auto (" + quality.settings.label + ")";
setTimeOfDay(TIMES.morning);
const applyAllQuality = () => { applyQuality(); setTerrainQuality(quality.tier); setAnisotropy(quality.settings.anisotropy); if (world.env) setLamps(world.env.lamps); };
applyQuality();
$("qual").onchange = e => { saveQualityChoice(e.target.value); applyAllQuality(); e.target.blur(); };
$("tod").onchange = e => {
  const v = e.target.value; clockState.live = v === "live";
  if (!clockState.live) setTimeOfDay(TIMES[v]);
  clockT = 0; e.target.blur();
};
$("perf").onchange = e => showStats(e.target.checked);
$("wx").onchange = e => { conditions.select(e.target.value); e.target.blur(); };
$("tspeed").onchange = e => { clockState.speed = +e.target.value / 3600; e.target.blur(); };
$("condSave").onclick = () => { conditions.autosave(); $("condMsg").textContent = "Conditions saved for " + world.env.info.name + "."; };
$("condLoad").onclick = () => { $("condMsg").textContent = conditions.restore() ? "Saved conditions restored." : "No saved conditions for this environment."; };
$("amb").onchange = e => { setAmbience(e.target.checked); if (e.target.checked) startAmbience(); };
// The environment list comes from the engine, so every defined environment is offered
$("env").replaceChildren(...environments().map(i => Object.assign(document.createElement("option"), { value: i.id, textContent: i.name })));
$("env").value = savedEnvironment();
setEnvironment($("env").value);
// Villagers come after the environment (they need the character files; without them the village stays empty).
const addVillagers = () => populate(world.group).catch(e => console.warn("TacSim: villagers not loaded.", e));
addVillagers();
applyAllQuality();
async function chooseEnvironment(id) {
  await selectEnvironment(id); addVillagers();
  if (st.mode === "explore") setMode("explore");   // start again in the new environment
  if (st.mode === "fibua") setMode("fibua");   // rebuild the town in the new style
}
$("env").onchange = e => { e.target.blur(); chooseEnvironment(e.target.value); };
buildEnvironmentPanel(chooseEnvironment);
// 3D operations (integration gaps 1, 3, 5): the Operations dialog, the radio net and the operation layers on the map
initOperations({ loadEnvironment: chooseEnvironment, mode: setMode });
fleet.mapLayers.push((c, X, Z) => comms.drawMap(c, X, Z), (c, X, Z) => ops.drawMap(c, X, Z));
fleet.hudLines.push(() => ops.hudLine(), () => comms.hudLine(), () => personnelLink.hudLine());
$("envBtn").onclick = () => { $("envPanel").hidden = false; $("envClose").focus(); };
$("envClose").onclick = () => { $("envPanel").hidden = true; $("envBtn").focus(); };
$("envPanel").addEventListener("keydown", e => { if (e.key === "Escape") $("envClose").click(); });
// Planned exercise (Phase 6): if the name typed matches a trainee assigned to an open exercise, use the
// instructor's environment, weather and time of day. The trainee can still change them afterwards.
const ACT = { stand: "Standing targets", move: "Moving targets", dis: "Disassemble", asm: "Assemble", test: "Test", fibua: "FIBUA" };
let exerciseFor = "";
async function checkExercise() {
  const n = $("sn").value.trim();
  if (n === exerciseFor) return;
  exerciseFor = n;
  const ex = await TacAPI.exercise(n), row = $("exrow");
  if (n !== exerciseFor) return;   // the name changed while waiting
  st.exercise = ex;
  if (!ex) { row.hidden = true; row.textContent = ""; return; }
  for (const [id, v] of [["env", ex.environment], ["wx", ex.weather], ["tod", ex.time_of_day]]) {
    const el = $(id);
    if ([...el.options].some(o => o.value === v) && el.value !== v) { el.value = v; el.dispatchEvent(new Event("change")); }
  }
  row.textContent = "Exercise: " + ex.title + ". Set by your instructor: " + $("env").selectedOptions[0].text + ", " +
    $("wx").selectedOptions[0].text + ", " + $("tod").selectedOptions[0].text + "." +
    (ex.activities.length ? " Activities: " + ex.activities.map(a => ACT[a] || a).join(", ") + "." : "");
  // Launched from an approved scenario (Phase 2): show its briefing. Text only, from the server.
  const b = ex.briefing;
  if (b) {
    const add = (label, list) => { if (!list || !list.length) return; const d = document.createElement("div"); d.textContent = label + ": " + list.join("; "); row.appendChild(d); };
    const h = document.createElement("div"); h.textContent = "Scenario " + b.code + ": " + b.title + " (" + b.duration_min + " min, difficulty " + b.difficulty + "/5)";
    row.appendChild(h);
    add("Objectives", b.objectives); add("Safety", b.safety);
    add("Timed events", (b.events || []).map(e => e.at_min + " min: " + e.text));
  }
  row.hidden = false;
}
$("sn").addEventListener("change", checkExercise);
$("sn").addEventListener("blur", checkExercise);
// Ambient sound may only start after a click; the safety-rules button is the first one.
$("eqvBtn").onclick = e => { e.target.blur(); viewer.show(st.held); };
// Menu: the toolbar, settings and instructions fold away behind one button (or M) so the exercise stays in view.
// Open at first on wide screens (folded on phones); folds when a mode is chosen. While folded, the button shows
// "new" when the instructions change, so a message (a result, a warning) is not missed.
// "new" means the instructions say something different from when the menu folded; changes in numbers only
// (distance walked, timers, counts) do not count.
// running log lines (radio chatter, "log" class) are not news: they are shown in the radio panel too
const gist = () => [...$("task").childNodes].filter(n => !n.classList?.contains("log")).map(n => n.textContent).join(" ").replace(/[\d.,:]+/g, "#").replace(/\s+/g, " ").trim();
let seen = "", foldedAt = 0;
function setMenu(open) {
  if (!open) { seen = gist(); foldedAt = performance.now(); }
  $("ui").classList.toggle("open", open);
  document.body.classList.toggle("menu-folded", !open);   // also hides the key help line under the scores
  const t = $("uiToggle"); t.setAttribute("aria-expanded", open);
  t.querySelector(".lbl").textContent = open ? "✕ Hide menu" : "☰ Menu";
  if (open) t.classList.remove("has-new");
}
setMenu(innerWidth > 640);
$("uiToggle").onclick = e => { setMenu(!$("ui").classList.contains("open")); e.currentTarget.blur(); };
// "Hide menu during exercises" (on by default, saved on this device): instructors who prefer can keep it open.
const HIDE_KEY = "tacsim_menu_autohide";
try { $("autohide").checked = localStorage.getItem(HIDE_KEY) !== "0"; } catch (e) { /* storage blocked */ }
$("autohide").addEventListener("change", e => { try { localStorage.setItem(HIDE_KEY, e.target.checked ? "1" : "0"); } catch (err) { /* storage blocked */ } });
document.querySelectorAll("#ui [data-a]").forEach(b => b.addEventListener("click", () => { if ($("autohide").checked) setMenu(false); }));
// Text written in the first half second after folding belongs to the choice that folded the menu (some modes
// fill in their instructions a moment later), so it becomes the new reference instead of counting as "new".
new MutationObserver(() => {
  if ($("ui").classList.contains("open")) return;
  if (performance.now() - foldedAt < 500) { seen = gist(); return; }
  if (gist() && gist() !== seen) $("uiToggle").classList.add("has-new");
})
  .observe($("task"), { childList: true, subtree: true, characterData: true });
addEventListener("keydown", e => {
  if (e.code !== "KeyM" || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.closest("input,select,textarea")) return;
  if (document.body.classList.contains("viewing") || getComputedStyle($("gate")).display !== "none") return;
  setMenu(!$("ui").classList.contains("open"));
});
$("ok").addEventListener("click", () => { if ($("amb").checked) startAmbience(); });
const hhmm = h => String(Math.floor(h)).padStart(2, "0") + ":" + String(Math.floor(h % 1 * 60)).padStart(2, "0");
let clockT = 0;

renderer.setAnimationLoop(now => {
  timer.update(now);
  const raw = timer.getDelta(), dt = Math.min(raw, .1), t = timer.getElapsed(), vp = renderer.xr.isPresenting;
  if (vp !== st.wasVR) { st.wasVR = vp; attach(); menu.visible = vp; }
  const gp = readGamepad();
  if (viewer.open && !vp) { viewer.input(keys, gp, dt); viewer.render(dt); return; }   // the trainer is paused while the equipment viewer is open

  if (!vp) {
    gamepadAim(gp, dt);
    keyboardAim(dt);
    const sw = groups.range.visible ? POS[st.pos].s * .004 * (keys.ShiftLeft ? .3 : 1) : 0;   // breathing sway; Shift steadies it
    cam.rotation.set(st.pitch + Math.sin(t * 1.3) * sw, st.yaw + Math.cos(t * .9) * sw, 0, "YXZ");
  }

  // Lower the eye height smoothly for kneeling, sitting and prone.
  const th = groups.range.visible ? POS[st.pos].h - 1.6 : 0;
  if (st.mode !== "explore") rig.position.y += (th - rig.position.y) * Math.min(1, dt * 6);   // explore follows the ground itself

  st.cool -= dt; st.moving = false;
  if (st.mode === "fibua" && !fibua.over) {
    let [mx, mz] = keyboardMove();
    if (gp.pad && !vp) { mx += deadzone(gp.pad.axes[0]); mz += deadzone(gp.pad.axes[1]); }
    if (vp) { const [a, b] = xrMove(); mx += a; mz += b; }
    fibua.update(dt, mx, mz);
  } else if (st.mode === "fibua") fibua.update(dt, 0, 0);   // mission over: people still finish their animations
  else if (st.mode === "explore") {
    let [mx, mz] = keyboardMove();
    if (gp.pad && !vp) { mx += deadzone(gp.pad.axes[0]); mz += deadzone(gp.pad.axes[1]); }
    if (vp) { const [a, b] = xrMove(); mx += a; mz += b; }
    explore.update(dt, mx, mz, keys.ShiftLeft || keys.ShiftRight);
    fleet.update(dt, t, { mx, mz }, gp.pad && !vp ? gp : null);   // vehicles: the AI, and the one the trainee drives or flies
    const pv = fleet.player, remote = pv && (pv.type === "quad" || pv.type === "uav"), me = pv && !remote ? pv.s : (fleet.onFoot || rig.position);
    const env = world.env;
    if (env) squad.update(dt, { x: me.x, z: me.z, yaw: pv && !remote ? pv.s.yaw : (fleet.onFoot ? fleet.onFoot.yaw : st.yaw), onPath: !!env.roadAt(me.x, me.z) }, eye);
    comms.update(dt); ops.update(dt);
  } else fleet.update(dt, t);
  if (st.rel > 0) { st.rel -= dt; if (st.rel <= 0) { st.ammo = st.w.mag; hud(); } }
  updateTest(dt);
  if ((keys.Space || gp.B(7) || mouse.firing) && groups.range.visible && st.acked) { cam.getWorldPosition(v1); cam.getWorldDirection(v2); fire(v1, v2); }
  if (st.mode === "move" || st.mode === "test") moveTargets(t);
  updateBench(dt, t, $("hint").checked);
  focus.update(t);
  updateEnvironment(dt, t);
  conditions.update(dt);
  updateWorld(dt, t);
  cam.getWorldPosition(eye); updateVillagers(dt, eye); personnelLink.update();
  wind.value = t; wind.strength.value = weather.wind;
  updateAmbience(t, daylight(), weather.wind, weather.rain, eye);
  clockT -= dt; if (clockT <= 0) { clockT = .5; $("clock").textContent = "Simulated time " + hhmm(clockState.hours) + " (sun " + Math.round(sunElevation()) + "°)"; }
  renderer.render(scene, cam);
  updateStats(raw);
});

// Read-only handle for tests and for checking the scene from the browser console.
window.TacSim = { st, rig, cam, fibua, villagers, population, viewer, drills: { partUnder, neededPart }, focus, people: { loadPeople, makePerson }, quality, dynRes, baseRatio, clockState, setTimeOfDay, sunElevation, assets, perf, renderer, scene, shadowGroups, world, weather, setWeather, setEnvironment, explore,
  fleet, squad, radio, VEHICLES, ops, comms, startOp, showOperations, personnelLink,
  opsMeta: () => [...OPS.values()].map(o => ({ id: o.id, title: o.title, category: o.category, codes: o.codes, envs: o.envs, minutes: o.minutes })),
  loadEnvironment: chooseEnvironment, envLoading: () => world.loading, environments, conditions, nightLightState, terrainWet };

connectSharedBoard();
refreshServerBoard();
setMode("arm");
