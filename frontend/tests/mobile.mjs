// Phone-size check (390 x 844, touch): the toolbar folds away, the equipment viewer shows the model above its
// panel, tapping selects a part, one-finger drag turns, two-finger pinch zooms. Touches are sent through
// Chrome's touch emulation (CDP Input.dispatchTouchEvent), so they arrive as real pointer events.
//
//   BASE=http://localhost:8000/ node tests/mobile.mjs      (or FILE=C:/path/to/frontend/dist/index.html)
import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";

const BASE = process.env.BASE, FILE = process.env.FILE, OUT = process.env.OUT;
if (!BASE && !FILE) { console.error("Set BASE or FILE"); process.exit(2); }
const results = [], errors = [];
const check = (name, ok, info = "") => { results.push(!!ok); console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
const cdp = await ctx.newCDPSession(page);
const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
const S = e => page.evaluate(e);
const box = async sel => page.locator(sel).boundingBox();

try {
  await page.goto(FILE ? pathToFileURL(FILE).href : BASE, { waitUntil: "load" }); await wait(2500);
  await page.tap("#ok"); await wait(300);
  check("page fits the screen width", (await S("document.documentElement.scrollWidth")) <= 390);
  check("toolbar folded away at first", !(await page.locator('[data-a="arm"]').isVisible()) && await page.locator("#uiToggle").isVisible());
  await page.tap("#uiToggle"); await wait(200);
  check("Controls opens the toolbar", await page.locator('[data-a="dis"]').isVisible());
  await page.tap('[data-a="arm"]'); await wait(300);
  check("choosing a mode folds it again", !(await page.locator('[data-a="dis"]').isVisible()));
  // the instructions fold away with the menu, so the scene is clear; the Menu button brings them back
  check("folded menu hides the instructions too", !(await page.locator("#task").isVisible()) && await page.locator("#uiToggle").isVisible());

  await page.tap("#uiToggle"); await page.tap("#eqvBtn"); await wait(800);
  const panel = await box("#eqvPanel");
  check("viewer panel sits in the lower half", panel.y > 844 * .4 && panel.width > 300, `top ${Math.round(panel.y)} px`);
  if (OUT) await page.screenshot({ path: OUT + "/mobile-viewer.png" });
  // the model must be drawn in the free area above the panel: tap the centre of that area until a part is picked
  let picked = false;
  for (const [fx, fy] of [[.5, .5], [.4, .5], [.6, .5], [.5, .4], [.5, .6], [.3, .5], [.7, .5]]) {
    const x = 390 * fx, y = panel.y * fy;
    await touch("touchStart", [[x, y]]); await touch("touchEnd", []); await wait(250);
    if (await page.locator("#eqvParts button.on").count()) { picked = true; break; }
  }
  check("tapping the model above the panel selects a part", picked, await page.innerText("#eqvInfo"));
  const o0 = await S("TacSim.viewer.orbit");
  await touch("touchStart", [[195, 200]]); for (let i = 1; i <= 8; i++) await touch("touchMove", [[195 + i * 12, 200]]); await touch("touchEnd", []); await wait(150);
  const o1 = await S("TacSim.viewer.orbit");
  check("one-finger drag turns the model", Math.abs(o1.yaw - o0.yaw) > .3, (o1.yaw - o0.yaw).toFixed(2) + " rad");
  check("drag does not change the selection", await page.locator("#eqvParts button.on").count() === 1);
  await touch("touchStart", [[160, 250], [230, 250]]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [[160 - i * 8, 250], [230 + i * 8, 250]]);
  await touch("touchEnd", []); await wait(150);
  const o2 = await S("TacSim.viewer.orbit");
  check("pinch out zooms in", o2.dist < o1.dist * .75, `${o1.dist.toFixed(2)} -> ${o2.dist.toFixed(2)}`);
  check("pinch does not turn the model", Math.abs(o2.yaw - o1.yaw) < .05);
  await page.tap("#eqvClose"); await wait(200);
  check("viewer closes", !(await S("TacSim.viewer.open")));
} catch (e) { check("no exception", false, e.message); }
check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const failed = results.filter(x => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
