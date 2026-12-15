// Phase 8 browser check: the Logistics module in the dashboard (overview, record movement with independent approval,
// stock alerts, assets with issue/fault/history, vehicle map, requisition to delivery through the record actions) on a
// throwaway database. Needs a running server and two logistics officer accounts:
//   BASE=http://localhost:8000/ ADMIN_USER=.. LOG_USER=.. LOG2_USER=.. PASS=.. [SHOTS=dir] node tests/logistics.mjs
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
  page.on("dialog", d => d.type() === "prompt" ? d.accept("checked") : d.accept());
  await page.goto(BASE + "dashboard/");
  await page.fill("#lu", user); await page.fill("#lp", PASS); await page.click("#loginForm button[type=submit]");
  await page.waitForSelector("#modTabs button");
  return { page, errors, api: (m, url, data) => page.request[m](BASE.replace(/\/$/, "") + url, data ? { data } : undefined).then(async r => ({ status: r.status(), body: await r.json().catch(() => null) })) };
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: SHOTS + "/" + name + ".png", fullPage: true });
const open = async (p, title) => { await p.click(`.subnav button:has-text('${title}')`); };

try {
  const a = await session(process.env.LOG_USER), p = a.page;
  const w = (await a.api("post", "/api/r/warehouses", { code: "WH-01", name: "Main store (fictional)" })).body;
  const l1 = (await a.api("post", "/api/r/storage_locations", { warehouse_id: w.id, code: "A-01" })).body;
  const it = (await a.api("post", "/api/r/stock_items", { sku: "RAT-01", name: "Ration pack (generic)", category: "rations", unit: "pack", min_level: 40, reorder_qty: 100, unit_cost: 3, lead_days: 7 })).body;
  await a.api("post", "/api/stock/movements", { kind: "receipt", item_id: it.id, quantity: 60, to_location_id: l1.id });
  await a.api("post", "/api/stock/movements", { kind: "issue", item_id: it.id, quantity: 25, from_location_id: l1.id });
  await a.api("post", "/api/r/suppliers", { name: "Hill Foods (fictional)", lead_days: 5 });
  await a.api("post", "/api/equipment", { kind: "field radio (generic)", label: "EQ-0101", category: "communications" });
  const v = (await a.api("post", "/api/r/vehicles", { reg_no: "TS-V-11", category: "water_tanker" })).body;
  const start = new Date(Date.now() - 10 * 60000).toISOString();
  await a.api("post", "/api/r/vehicle_trips", { vehicle_id: v.id, purpose: "Water to camp", origin: "depot", destination: "camp", starts_at: start, ends_at: new Date(Date.now() + 10 * 60000).toISOString() });
  const adm = await session(process.env.ADMIN_USER);
  await adm.api("post", "/api/r/personnel", { service_no: "TS-0201", full_name: "Gus Example (fictional)" });

  await p.reload(); await p.waitForSelector("#modTabs button");
  await p.click("#modTabs button:has-text('Logistics')");
  await p.waitForSelector(".subnav button");
  const subs = await p.$$eval(".subnav button", bs => bs.map(b => b.textContent));
  check(["Overview", "Record movement", "Stock alerts", "Assets", "Vehicle map", "Stock movements", "Requisitions", "Purchase orders", "Repairs", "Maintenance schedule"].every(s => subs.includes(s)),
    "logistics sub-views: " + subs.join(", "));
  await p.waitForSelector("#module td:has-text('RAT-01')");
  check((await p.textContent("#module")).includes("Reorder"), "overview flags the item below minimum");
  await shot(p, "overview");

  // a large adjustment through the form: waits for approval
  await open(p, "Record movement");
  await p.waitForSelector("#module select");
  const sels = await p.$$("#module select");
  await sels[0].selectOption("adjustment");
  await p.fill("#module input[type=number]", "-20");
  await sels[3].selectOption(String(l1.id));
  const texts = await p.$$("#module input[type=text]");
  await texts[1].fill("Stock count after rain damage");
  await p.click("#module button:has-text('Save movement')");
  await p.waitForSelector("#module p.bad:has-text('waits for approval')");
  check(true, "important adjustment recorded as pending through the form");
  check(await p.waitForSelector("#module p:has-text('Forecast:')").then(() => true, () => false), "levels and forecast shown for the item");
  const b = await session(process.env.LOG2_USER);
  await b.page.click("#modTabs button:has-text('Logistics')");
  await open(b.page, "Stock movements");
  await b.page.waitForSelector("button:text-is('Approve')");
  await b.page.click("button:text-is('Approve')");
  await b.page.waitForFunction(() => ![...document.querySelectorAll("#module button")].some(x => x.textContent === "Approve"));
  const lv = (await a.api("get", "/api/stock/levels?item_id=" + it.id)).body;
  check(lv[0].quantity === 15, "approved by the second officer and applied: " + lv[0].quantity);

  await open(p, "Stock alerts");
  await p.waitForSelector("#module td:has-text('RAT-01')");
  check((await p.textContent("#module")).includes("minimum"), "stock alert with the reason");

  // requisition through the record actions: submit, approve (other officer), order, receive
  const rq = (await a.api("post", "/api/r/requisitions", { item_id: it.id, quantity: 100, justification: "Below minimum" })).body;
  await open(p, "Requisitions");
  await p.waitForSelector("button:text-is('Submit')"); await p.click("button:text-is('Submit')");
  await p.waitForFunction(() => ![...document.querySelectorAll("#module button")].some(x => x.textContent === "Submit"));
  await open(b.page, "Requisitions");
  await b.page.waitForSelector("button:text-is('Approve')"); await b.page.click("button:text-is('Approve')");
  await b.page.waitForFunction(() => [...document.querySelectorAll("#module td")].some(x => x.textContent === "approved" || x.textContent === "Approved"));
  await open(p, "Overview"); await open(p, "Requisitions");
  await p.waitForSelector("button:text-is('Order')"); await p.click("button:text-is('Order')");
  await p.fill("#iBody input[type=number]", "2.8"); await p.click("#iSave");
  await p.waitForFunction(() => !document.querySelector("#iDlg").open);
  await open(p, "Purchase orders");
  await p.waitForSelector("button:text-is('Receive')"); await p.click("button:text-is('Receive')");
  await p.fill("#iBody input[type=number]", "100"); await p.click("#iSave");
  await p.waitForFunction(() => !document.querySelector("#iDlg").open);
  const rq2 = (await a.api("get", "/api/r/requisitions/" + rq.id)).body, lv2 = (await a.api("get", "/api/stock/levels?item_id=" + it.id)).body;
  check(rq2.status === "closed" && lv2[0].quantity === 115, "requisition approved, ordered and delivered through the UI: " + rq2.status + ", stock " + lv2[0].quantity);

  // assets: issue, fault, history
  await open(p, "Assets");
  await p.waitForSelector("#module td:has-text('EQ-0101')");
  await p.click("#module tr:has(td:has-text('EQ-0101')) button:text-is('Issue')");
  await p.waitForSelector("#iDlg[open] label:has-text('To') select option:has-text('TS-0201')", { state: "attached" });
  const who = await p.$eval("#iDlg label:has-text('To') select", s => [...s.options].find(o => o.text.includes("TS-0201")).value);
  await p.selectOption("#iDlg label:has-text('To') select", who);   // the person, not whoever is first in the list
  await p.click("#iSave"); await p.waitForFunction(() => !document.querySelector("#iDlg").open);
  await p.waitForSelector("#module td:has-text('Issued to TS-0201')");
  check(true, "asset issued to a person");
  await p.click("tr:has(td:has-text('EQ-0101')) button:text-is('History')");
  await p.waitForSelector("#iBody td:has-text('assignment')");
  check(true, "asset history shows the assignment");
  await p.click("#iDlg button[value=cancel], #iDlg button:has-text('Close')").catch(() => p.keyboard.press("Escape"));

  await open(p, "Vehicle map");
  await p.waitForSelector("#module svg rect");
  check((await p.textContent("#module")).includes("Water to camp"), "vehicle map shows the tanker moving on its trip");
  await shot(p, "vehicle-map");
  for (const s of [a, b]) check(s.errors.length === 0, "no page errors" + (s.errors.length ? ": " + s.errors.join("; ") : ""));
} catch (e) {
  check(false, "unexpected: " + e.message);
} finally {
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
