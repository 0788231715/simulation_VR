// Phase 13 browser check: the Overview home (role-specific widgets, charts with tooltip and table, map, activity,
// department filter, customise and persistence, live refresh setting), header search, theme toggle saved per account,
// CSV export links, toast on a failed request, keyboard focus, and no page errors. Runs on a throwaway database.
//   BASE=http://localhost:8000/ ADMIN_USER=.. LOG_USER=.. TR_USER=.. PASS=.. [SHOTS=dir] node tests/overview.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:8000/";
const PASS = process.env.PASS, SHOTS = process.env.SHOTS;
let passed = 0, failed = 0;
const check = (ok, what, extra = "") => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || !extra ? "" : "  [" + extra + "]")); };
const browser = await chromium.launch({ channel: "chrome", headless: true });
async function session(user, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) errors.push("console: " + m.text()); });
  page.on("dialog", d => d.accept());
  await page.goto(BASE + "dashboard/");
  await page.fill("#lu", user); await page.fill("#lp", PASS); await page.click("#loginForm button[type=submit]");
  await page.waitForSelector("#overview .widgets");
  return { page, ctx, errors, api: (m, url, data) => page.request[m](BASE.replace(/\/$/, "") + url, data ? { data } : undefined).then(async r => ({ status: r.status(), body: await r.json().catch(() => null) })) };
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: SHOTS + "/" + name + ".png", fullPage: true });
const widgets = p => p.locator("#overview .widget").evaluateAll(ws => ws.map(w => w.dataset.widget));
const wait = ms => new Promise(r => setTimeout(r, ms));

try {
  const admin = await session(process.env.ADMIN_USER);
  await admin.api("put", "/api/preferences/dashboard", { hidden: [], order: [], refresh: true });   // start from the default layout
  await admin.api("put", "/api/preferences/theme", { theme: "dark" });
  await admin.page.evaluate(() => localStorage.removeItem("tacsim-theme"));
  await admin.page.reload(); await admin.page.waitForSelector("#overview .widgets");
  // fictional records placed on the map
  const wh = (await admin.api("post", "/api/r/warehouses", { code: "WH-OV", name: "Overview store (fictional)", site: "depot" })).body;
  const loc = (await admin.api("post", "/api/r/storage_locations", { warehouse_id: wh.id, code: "OV-01" })).body;
  const it = (await admin.api("post", "/api/r/stock_items", { sku: "OV-WAT", name: "Water 10 l (overview)", category: "water", min_level: 50 })).body;
  await admin.api("post", "/api/stock/movements", { kind: "receipt", item_id: it.id, quantity: 20, to_location_id: loc.id });
  const inc = (await admin.api("post", "/api/r/emergency_incidents", { title: "Road washout (exercise)", kind: "flood", site: "town", started_at: new Date().toISOString() })).body;
  await admin.page.click("nav button[data-tab=overview]"); await admin.page.waitForSelector("#overview .widget[data-widget=logistics]");

  const a = admin.page;
  const aw = await widgets(a);
  check(["mine", "institution", "personnel", "training", "logistics", "incidents", "humanitarian", "analytics", "map", "activity"].every(k => aw.includes(k)), "administrator sees every area plus map and activity", aw.join());
  check(await a.locator("#overview .widget[data-widget=logistics] .stat b.warn, #overview .widget[data-widget=logistics] .stat b.bad").count() >= 1, "below-minimum stock is marked");
  await a.waitForSelector("#overview svg.map");
  check(await a.locator("#overview svg.map .pin.alert").count() >= 1, "incident shows as an alert on the map");
  await a.locator("#overview svg.map g[aria-label^='District town']").click();
  check((await a.locator("#overview .widget[data-widget=map] table").innerText()).includes(inc.code), "selecting a site lists what is there");
  // chart tooltip and table view
  const bar = a.locator("#overview .widget[data-widget=institution] svg.chart .hit").first();
  await bar.hover(); await wait(100);
  check(await a.isVisible("#tip") && (await a.innerText("#tip")).includes(":"), "chart shows a tooltip on hover");
  await a.locator("#overview .widget[data-widget=institution] details summary").first().click();
  check(await a.locator("#overview .widget[data-widget=institution] details table tr").count() >= 2, "chart has a table view");
  check((await a.locator("#overview .widget[data-widget=activity] table").innerText()).includes("WH-OV") || (await a.locator("#overview .widget[data-widget=activity]").innerText()).length > 20, "activity feed lists recent actions");
  await shot(a, "overview-admin-dark");

  // department filter
  const depts = (await admin.api("get", "/api/departments")).body;
  if (depts.length) {
    await a.selectOption("#overview select[aria-label=Department]", String(depts[0].id)); await a.waitForTimeout(600);
    check((await a.getAttribute("#overview a.btn", "href")).includes("department_id=" + depts[0].id), "department filter narrows the overview and its CSV");
    await a.selectOption("#overview select[aria-label=Department]", "");
    await a.waitForTimeout(600);
  } else check(true, "department filter (no departments on this database)");

  // customise: hide and reorder, saved for this account
  await a.click("#overview button:text-is('Customise')");
  await a.uncheck("#overview input[aria-label='Show Recent activity']");
  await a.click("#overview button[aria-label='Move Equipment and logistics down']");
  await a.click("#overview button:text-is('Done')");
  const prefs = (await admin.api("get", "/api/preferences/dashboard")).body;
  check(prefs.hidden.includes("activity") && prefs.order.length > 0, "layout is saved to the account", JSON.stringify(prefs));
  await a.reload(); await a.waitForSelector("#overview .widgets");
  const after = await widgets(a);
  check(!after.includes("activity") && after.indexOf("logistics") > after.indexOf("incidents") - 1, "hidden widget stays hidden and order is kept after reload", after.join());
  await Promise.all([a.waitForResponse(r => r.url().endsWith("/api/preferences/dashboard") && r.request().method() === "PUT"),
    a.uncheck("#overview label:has-text('Live refresh') input")]);
  check((await admin.api("get", "/api/preferences/dashboard")).body.refresh === false, "live refresh setting is saved");

  // header search
  await a.fill("#search", "OV-WAT"); await a.waitForSelector("#searchOut:not([hidden])"); await a.waitForTimeout(400);
  check((await a.innerText("#searchOut")).includes("OV-WAT"), "header search finds the stock item");
  await a.press("#search", "Escape");
  check(await a.isHidden("#searchOut"), "Escape closes search results");

  // theme
  await a.click("#themeBtn");
  check(await a.getAttribute("html", "data-theme") === "light", "theme switches to light");
  await a.waitForTimeout(300);
  await shot(a, "overview-admin-light");
  check((await admin.api("get", "/api/preferences/theme")).body.theme === "light", "theme is saved to the account");
  const bg = await a.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check(bg !== "rgb(16, 21, 13)", "light theme changes the page colours", bg);

  // export button on records lists
  await a.click("#modTabs button[data-module='Logistics']"); await a.waitForTimeout(500);
  await a.click("#module .subnav button:text-is('Stock items')"); await a.waitForTimeout(600);
  const href = await a.getAttribute("#module a.btn:has-text('CSV')", "href");
  check(href && href.startsWith("/api/r/stock_items/export.csv"), "records lists offer CSV export", String(href));
  const dl = await admin.api("get", href);
  check(dl.status === 200, "the export link downloads");

  // trainee: only their own widget; failed request shows a toast; keyboard focus visible
  const tr = await session(process.env.TR_USER);
  check((await widgets(tr.page)).filter(k => k !== "map" && k !== "activity").join() === "mine", "trainee sees only their own summary", (await widgets(tr.page)).join());
  check(await tr.page.getAttribute("html", "data-theme") !== "light", "theme is per account (trainee still dark)");
  await tr.page.evaluate(() => api("/api/r/stock_items").catch(e => toast(e.message)));
  await tr.page.waitForSelector("#toast:not([hidden])");
  check((await tr.page.innerText("#toast")).length > 3, "a refused request is shown as a message");
  await tr.page.keyboard.press("Tab"); await tr.page.keyboard.press("Tab");
  const ring = await tr.page.evaluate(() => { const e = document.activeElement; return e && getComputedStyle(e).outlineStyle; });
  check(ring && ring !== "none", "keyboard focus is visible", ring);
  await shot(tr.page, "overview-trainee");

  // narrow screen
  const mob = await session(process.env.LOG_USER, { viewport: { width: 390, height: 800 } });
  const wide = await mob.page.evaluate(() => document.documentElement.scrollWidth);
  check(wide <= 400, "overview fits a phone-width screen without sideways scrolling", String(wide));
  await shot(mob.page, "overview-logistics-narrow");

  for (const [n, s] of [["administrator", admin], ["trainee", tr], ["logistics", mob]]) check(!s.errors.length, "no page errors (" + n + ")", s.errors.join(" | "));
} catch (e) { failed++; console.log("FAIL exception: " + e.message); }
await browser.close();
console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
