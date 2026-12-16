// What the trainer keeps in the browser (quality choice, environment, offline best scores) survives a reload,
// and damaged stored values fall back to defaults instead of breaking the page.
//
//   FILE=C:/path/to/frontend/dist/index.html node tests/persist.mjs     (offline: scores are kept on the device)
//   BASE=http://localhost:8000/ node tests/persist.mjs                  (settings only; the server keeps the scores)
import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";

const BASE = process.env.BASE, FILE = process.env.FILE;
if (!BASE && !FILE) { console.error("Set BASE or FILE"); process.exit(2); }
const url = FILE ? pathToFileURL(FILE).href : BASE;
const results = [], errors = [];
const check = (name, ok, info = "") => { results.push(!!ok); console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
await page.addInitScript(() => { try { localStorage.setItem("tacsim_menu_autohide", "0"); } catch (e) { /* storage blocked */ } });   // this test drives the toolbar directly
page.on("pageerror", e => errors.push(e.message));
const S = e => page.evaluate(e);
const open = async () => { await page.goto(url, { waitUntil: "load" }); await wait(2500); };

try {
  await open();
  await page.selectOption("#qual", "medium"); await page.selectOption("#env", "plain"); await wait(800);
  if (FILE) await S(`localStorage.setItem("wt_scores", JSON.stringify([{ n: "Keeper", w: "AK-47", p: "Prone", s: 77, a: 80 }]))`);
  await page.reload({ waitUntil: "load" }); await wait(2500);
  check("quality choice kept after reload", (await page.inputValue("#qual")) === "medium" && (await S("TacSim.quality.tier")) === "medium");
  check("environment kept after reload", (await page.inputValue("#env")) === "plain" && (await S("TacSim.world.id")) === "plain");
  if (FILE) {
    await page.click("#ok"); await page.click('[data-a="arm"]'); await page.keyboard.press("Digit1"); await page.click('[data-a="test"]'); await wait(500);
    check("offline best scores kept after reload", /Keeper[\s\S]*77 pts/.test(await page.innerText("#task")));
  }

  // damaged storage: the page must still start with defaults
  for (const [name, scores] of [["object", "{}"], ["text", "\"x\""], ["broken JSON", "{oops"], ["list with junk", "[null, 5, {\"n\":\"Ok\",\"w\":\"AK-47\",\"p\":\"Prone\",\"s\":1,\"a\":5}]"]]) {
    await S(`localStorage.setItem("tacsim_quality", "ultra"); localStorage.setItem("tacsim_environment", "moonbase"); localStorage.setItem("wt_scores", ${JSON.stringify(scores)})`);
    errors.length = 0;
    await page.reload({ waitUntil: "load" }); await wait(2500);
    await page.click("#ok"); await page.click('[data-a="arm"]'); await page.keyboard.press("Digit1"); await page.click('[data-a="test"]'); await wait(500);
    const ok = (await page.inputValue("#qual")) === "auto" && (await S("TacSim.world.id")) === "village" && /Test:/.test(await page.innerText("#task"));
    check("damaged storage (" + name + ") falls back to defaults", ok && errors.length === 0, errors.slice(0, 2).join(" | "));
  }
} catch (e) { check("no exception", false, e.message); }
await browser.close();
const failed = results.filter(x => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
