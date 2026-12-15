// Phase 12 browser check: Analytics module (analyses with their explanation, insufficient data shown as such,
// resource estimate, report draft without AI and approval by someone else) on a throwaway database.
//   BASE=http://localhost:8000/ LOG_USER=.. INST_USER=.. TR_USER=.. PASS=.. [SHOTS=dir] node tests/analytics.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:8000/";
const PASS = process.env.PASS, SHOTS = process.env.SHOTS;
let passed = 0, failed = 0;
const check = (ok, what) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + what); };
const browser = await chromium.launch({ channel: "chrome", headless: true });
async function session(user) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept());
  await page.goto(BASE + "dashboard/");
  await page.fill("#lu", user); await page.fill("#lp", PASS); await page.click("#loginForm button[type=submit]");
  await page.waitForSelector("#modTabs button");
  return { page, errors, api: (m, url, data) => page.request[m](BASE.replace(/\/$/, "") + url, data ? { data } : undefined).then(async r => ({ status: r.status(), body: await r.json().catch(() => null) })) };
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: SHOTS + "/" + name + ".png", fullPage: true });
const mod = (p, m) => p.click(`#modTabs button[data-module='${m}']`);
const sub = (p, t) => p.click(`#module .subnav button:text-is('${t}')`);
const M = "#module ";
const lab = t => M + `label:has-text('${t}') `;

try {
  const log = await session(process.env.LOG_USER), inst = await session(process.env.INST_USER), tr = await session(process.env.TR_USER);
  const wh = (await log.api("post", "/api/r/warehouses", { code: "WH-AN", name: "Analytics store (fictional)" })).body;
  const loc = (await log.api("post", "/api/r/storage_locations", { warehouse_id: wh.id, code: "AN-01" })).body;
  const it = (await log.api("post", "/api/r/stock_items", { sku: "AN-WAT", name: "Water 10 l", category: "water", min_level: 50 })).body;
  await log.api("post", "/api/stock/movements", { kind: "receipt", item_id: it.id, quantity: 100, to_location_id: loc.id });
  await log.api("post", "/api/stock/movements", { kind: "issue", item_id: it.id, quantity: 60, from_location_id: loc.id });

  check(!(await tr.page.isVisible("#modTabs button[data-module='Analytics']")), "trainee has no Analytics module");
  const p = log.page;
  await mod(p, "Analytics");
  await p.waitForSelector(M + "select[aria-label=Analysis]");
  await p.selectOption(M + "select[aria-label=Analysis]", "inventory_trends");
  await p.waitForSelector(M + "h3:text-is('Inventory trends')");
  await p.waitForSelector(M + "table[data-figure=rows] td:text-is('AN-WAT')");
  check(await p.isVisible(M + "table[data-figure=rows] tr.bad:has(td:text-is('AN-WAT'))"), "inventory trends show an item below its minimum");
  await p.click(M + "details.explain summary");
  check(await p.isVisible(M + "details.explain h4:text-is('Source data')") && await p.isVisible(M + "details.explain >> text=Human review:"), "explanation lists source data and the review requirement");
  await shot(p, "analytics-trends");
  await p.selectOption(M + "select[aria-label=Analysis]", "inventory_forecast");
  await p.waitForSelector(M + "h3:has-text('Stock demand estimate')");
  check(await p.isVisible(M + ">> text=Estimate, not a fact") && await p.isVisible(M + "p.bad:has-text('confidence insufficient')"), "a forecast without enough history says so instead of giving a figure");

  await sub(p, "Resource estimate");
  await p.fill(lab("People") + "input", "60"); await p.fill(lab("Days") + "input", "3");
  await p.click(M + "button:text-is('Estimate')");
  await p.waitForSelector(M + "td:text-is('2700')");
  check(true, "resource estimate: 60 people for 3 days need 2700 litres of water");

  await sub(p, "Reports");
  await p.waitForSelector(M + "button:text-is('Draft')");
  check(await p.isDisabled(lab("Ask AI") + "input") && await p.isVisible(M + ">> text=AI drafting: not available."), "AI drafting shows as unavailable, with the reason");
  await p.selectOption(lab("Report") + "select", "inventory");
  await p.click(M + "button:text-is('Draft')");
  await p.waitForSelector(M + "pre.report");
  check((await p.textContent(M + "pre.report")).includes("without AI") && await p.isVisible(M + "h3:has-text('· draft')"), "a deterministic draft is written and stays a draft");
  check(!(await p.isVisible(M + "button:text-is('Approve')")), "the author cannot approve their own report");
  await shot(p, "analytics-report");
  const ip = inst.page;
  await mod(ip, "Analytics"); await sub(ip, "Reports");
  await ip.waitForSelector(M + "td:text-is('RPT-0001')");
  await ip.click(M + "tr:has(td:text-is('RPT-0001')) button:text-is('Open')");
  await ip.click(M + "button:text-is('Approve')");
  await ip.waitForSelector(M + "h3:has-text('· approved')");
  check(true, "another instructor approves the report");

  const errs = [log, inst, tr].flatMap(s => s.errors);
  check(!errs.length, "no page errors" + (errs.length ? ": " + errs.join("; ") : ""));
} catch (e) {
  failed++; console.log("FAIL " + e.message);
} finally {
  await browser.close();
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
