// Keyboard-only and gamepad-only test: armoury rack, bench drills, equipment viewer, FIBUA end screen.
// A fake gamepad replaces navigator.getGamepads, so no controller is needed.
//
//   BASE=http://localhost:8000/ node tests/input.mjs      (or FILE=C:/path/to/frontend/dist/index.html)
import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";

const BASE = process.env.BASE, FILE = process.env.FILE;
if (!BASE && !FILE) { console.error("Set BASE or FILE"); process.exit(2); }
const results = [], errors = [];
const check = (name, ok, info = "") => { results.push(!!ok); console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { try { localStorage.setItem("tacsim_menu_autohide", "0"); } catch (e) { /* storage blocked */ } });   // this test drives the toolbar directly
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
await page.addInitScript(() => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const pad = { id: "test pad", index: 0, connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons, timestamp: 0 };
  window.__pad = pad;
  navigator.getGamepads = () => [pad, null, null, null];
});
const S = expr => page.evaluate(expr);
// press a gamepad button for a few frames
const pad = async (i, ms = 120) => { await S(`__pad.buttons[${i}].pressed = true; __pad.buttons[${i}].value = 1`); await wait(ms); await S(`__pad.buttons[${i}].pressed = false; __pad.buttons[${i}].value = 0`); await wait(120); };
const key = async k => { await page.keyboard.press(k); await wait(120); };
const btn = async a => { await page.click(`[data-a="${a}"]`); await S("document.activeElement.blur()"); await wait(400); };

// Walk the marker to the part the drill needs, then choose it. move/choose: the device's actions.
async function drill(move, choose) {
  const n = await S("TacSim.st.w.parts.length");
  for (let s = 0; s < n; s++) {
    const need = await S("TacSim.drills.neededPart()");
    for (let k = 0; k < 12; k++) { const c = await S("TacSim.focus.current"); if (c && c.part === need) break; await move(); }
    await choose(); await wait(250);
  }
  return S("({ step: TacSim.st.step, n: TacSim.st.w.parts.length, mist: TacSim.st.mist })");
}

try {
  await page.goto(FILE ? pathToFileURL(FILE).href : BASE, { waitUntil: "load" }); await wait(2500);
  await page.click("#ok"); await wait(200);

  // ---- keyboard only
  await btn("arm");
  await key("KeyE");
  check("keyboard: marker shows on the rack", (await S("TacSim.focus.current"))?.rack === "ak47");
  await key("KeyE"); await key("Enter");
  check("keyboard: weapon taken from the rack", (await S("TacSim.st.held")) === "smg");
  await btn("ret"); await btn("arm"); await key("KeyE"); await key("Enter");
  check("keyboard: AK-47 taken", (await S("TacSim.st.held")) === "ak47");
  await btn("dis");
  let r = await drill(() => key("KeyE"), () => key("Enter"));
  check("keyboard: disassembly completed without mistakes", r.step === r.n && r.mist === 0, JSON.stringify(r));
  await btn("asm");
  await key("KeyE");
  const need = await S("TacSim.drills.neededPart()"), cur = (await S("TacSim.focus.current")).part;
  if (cur === need) await key("KeyE");
  await key("Enter");
  check("keyboard: wrong part counts as a mistake", (await S("TacSim.st.mist")) === 1);
  r = await drill(() => key("KeyE"), () => key("Enter"));
  check("keyboard: assembly completed", r.step === r.n, JSON.stringify(r));

  await key("KeyV"); await wait(300);
  check("keyboard: V opens the viewer", await S("TacSim.viewer.open"));
  await key("KeyE"); await key("KeyE");
  check("keyboard: E selects parts in the viewer", /on/.test(await page.locator("#eqvParts button.on").getAttribute("class") || "") && (await page.innerText("#eqvInfo")).length > 5);
  const d0 = await S("TacSim.cam.fov") ; // unrelated; viewer uses its own camera
  await page.keyboard.down("BracketRight"); await wait(700); await page.keyboard.up("BracketRight");
  check("keyboard: ] opens the exploded view", +(await page.inputValue("#eqvX")) > .3, await page.inputValue("#eqvX"));
  await key("Escape");
  check("keyboard: Esc closes the viewer", !(await S("TacSim.viewer.open")));

  // ---- gamepad only
  await btn("ret"); await btn("arm");
  await pad(5);
  check("gamepad: RB shows the marker", (await S("TacSim.focus.current"))?.rack === "ak47");
  await pad(0);
  check("gamepad: A takes the weapon", (await S("TacSim.st.held")) === "ak47");
  await btn("dis");
  r = await drill(() => pad(5), () => pad(0));
  check("gamepad: disassembly completed without mistakes", r.step === r.n && r.mist === 0, JSON.stringify(r));
  await pad(8); await wait(200);
  check("gamepad: View opens the viewer", await S("TacSim.viewer.open"));
  await pad(5);
  check("gamepad: RB selects a part", await page.locator("#eqvParts button.on").count() === 1);
  await S("__pad.buttons[12].pressed = true"); await wait(600); await S("__pad.buttons[12].pressed = false");
  check("gamepad: D-pad up opens the exploded view", +(await page.inputValue("#eqvX")) > .2);
  await pad(1);
  check("gamepad: B closes the viewer", !(await S("TacSim.viewer.open")));
  await btn("stand"); const p0 = await S("TacSim.st.pos"); await pad(5);
  check("gamepad: RB still changes position on the range", (await S("TacSim.st.pos")) !== p0);

  // ---- FIBUA end screen (was not refreshed after the player was hit out)
  await btn("fibua"); await wait(1500);
  await S("TacSim.fibua.hp = 0; TacSim.fibua.over = true; TacSim.fibua.flash = .5");
  await wait(800);
  const hud = await page.innerText("#hud");
  check("FIBUA: HUD shows HP 0 after the mission ends", /HP 0\b/.test(hud), hud.split("\n")[0]);
  check("FIBUA: hit flash fades after the end", +(await S("getComputedStyle(document.getElementById('fl')).opacity")) < .05);
} catch (e) { check("no exception", false, e.message); }
check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const failed = results.filter(x => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
