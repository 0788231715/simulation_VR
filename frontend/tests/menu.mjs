// Trainer menu: the toolbar, settings and instructions fold behind "Menu" when a mode is chosen (wide screen and
// phone), M toggles it, a "new" mark appears for new instructions only, and "Hide menu during exercises" can be
// turned off and is remembered.
//   BASE=http://localhost:8000/ node tests/menu.mjs      or      FILE=<path to dist/index.html> node tests/menu.mjs
//   SHOT=<folder> saves screenshots of the folded and open menu.
import { chromium } from "playwright-core";
import { pathToFileURL } from "url";
const BASE = process.env.BASE, FILE = process.env.FILE;
if (!BASE && !FILE) { console.error("Set BASE or FILE"); process.exit(2); }
const url = FILE ? pathToFileURL(FILE).href : BASE;
const browser = await chromium.launch({ channel: "chrome", headless: true });
let pass = 0, fail = 0; const check = (ok, what, x = "") => { ok ? pass++ : fail++; console.log((ok ? "ok   " : "FAIL ") + what + (x ? "  [" + x + "]" : "")); };
const SHOT = process.env.SHOT;

for (const [w, h, mobile] of [[1280, 720, false], [390, 780, true]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: mobile, isMobile: mobile });
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", e => errs.push(e.message));
  await page.goto(url); await page.waitForTimeout(2500);
  const vis = s => page.locator(s).first().isVisible();
  const label = () => page.locator("#uiToggle .lbl").textContent();
  const tag = mobile ? "phone:" : "wide:";
  check(await vis("#uiToggle"), tag + " menu button shown");
  check((await vis('[data-a="arm"]')) === !mobile, tag + (mobile ? " menu folded at first" : " menu open at first"), await label());
  await page.click("#ok"); await page.waitForTimeout(300);
  if (mobile) { await page.tap("#uiToggle"); await page.waitForTimeout(200); }
  check(await vis('[data-a="stand"]'), tag + " menu open, modes visible");
  await page.click('[data-a="arm"]'); await page.waitForTimeout(400);
  check(!(await page.locator("#uiToggle.has-new").count()), tag + " no 'new' badge from the choice itself");
  await page.keyboard.press("Digit1"); await page.waitForTimeout(300);
  check(await page.locator("#uiToggle.has-new").count() === 1, tag + " taking a weapon (a new message) marks the button 'new'");
  check(!(await vis('[data-a="stand"]')) && !(await vis("#task")) && !(await vis("#view")), tag + " choosing a mode hides the menu, settings and instructions");
  check(await label() === "☰ Menu", tag + " button reads Menu", await label());
  if (SHOT && !mobile) await page.screenshot({ path: SHOT + "/menu-folded.png" });
  await page.click("#uiToggle"); await page.waitForTimeout(200);
  check(await vis('[data-a="stand"]') && await vis("#task"), tag + " Menu button shows everything again", await label());
  await page.click('[data-a="stand"]'); await page.waitForTimeout(500);
  check(await vis("#hud"), tag + " HUD stays visible while the menu is folded");
  check(!(await vis("#view")), tag + " folded again after choosing standing targets");
  if (!mobile) {
    await page.keyboard.press("KeyM"); await page.waitForTimeout(200);
    check(await vis("#view"), "M opens the menu");
    if (SHOT) await page.screenshot({ path: SHOT + "/menu-open.png" });
    await page.keyboard.press("KeyM"); await page.waitForTimeout(200);
    check(!(await vis("#view")), "M closes it again");
    await page.keyboard.press("KeyM"); await page.waitForTimeout(200);
    await page.click('[data-a="explore"]'); await page.waitForTimeout(600);
    await page.keyboard.down("KeyW"); await page.waitForTimeout(2000); await page.keyboard.up("KeyW"); await page.waitForTimeout(300);
    check(!(await page.locator("#uiToggle.has-new").count()), "walking in Explore (only the distance changes) is not 'new'");
    await page.evaluate(() => { document.getElementById("task").textContent = "Result: 42 points"; }); await page.waitForTimeout(600);
    check(await page.locator("#uiToggle.has-new").count() === 1, "new instructions while folded mark the button 'new'");
    await page.keyboard.press("KeyM"); await page.waitForTimeout(200);
    check(!(await page.locator("#uiToggle.has-new").count()), "opening the menu clears 'new'");
    await page.click("#sn"); await page.keyboard.type("Mm"); await page.waitForTimeout(200);
    check(await vis("#view") && (await page.inputValue("#sn")).endsWith("Mm"), "typing M in the name box does not fold the menu");
    await page.uncheck("#autohide"); await page.click('[data-a="stand"]'); await page.waitForTimeout(400);
    check(await vis("#view"), "with 'Hide menu during exercises' off, choosing a mode keeps the menu open");
    await page.reload(); await page.waitForTimeout(2500);
    check(!(await page.isChecked("#autohide")), "the setting is remembered after a reload");
    await page.click("#ok"); await page.check("#autohide");
  }
  check(errs.length === 0, tag + " no page errors", errs.join("; "));
  await ctx.close();
}
console.log(`\n${pass}/${pass + fail} passed`);
await browser.close();
process.exit(fail ? 1 : 0);
