// Phase 9 browser check: Engineering (inspection checklist, condition report, work-order completion), Medical (summary,
// cover, referral transport), staff reporting forms in Personnel, and Emergency (incident board with situation report,
// committed resources, status, close with lessons) on a throwaway database. Needs a running server and accounts:
//   BASE=http://localhost:8000/ ADMIN_USER=.. ENG_USER=.. MED_USER=.. COORD_USER=.. INST_USER=.. LOG_USER=.. PASS=.. [SHOTS=dir] node tests/support.mjs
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
const sub = (p, t) => p.click(`.subnav button:text-is('${t}')`);
const dialogOpen = p => p.waitForSelector("#iDlg[open]");
const dialogClosed = p => p.waitForFunction(() => !document.querySelector("#iDlg").open);
const saveDialog = async p => { await p.click("#iSave"); };

try {
  // fictional data through the API
  const log = await session(process.env.LOG_USER), adm = await session(process.env.ADMIN_USER);
  const wh = (await log.api("post", "/api/r/warehouses", { code: "WH-E1", name: "Engineering store (fictional)" })).body;
  const loc = (await log.api("post", "/api/r/storage_locations", { warehouse_id: wh.id, code: "E-01" })).body;
  const gab = (await log.api("post", "/api/r/stock_items", { sku: "GAB-01", name: "Gabion basket", category: "spares", unit_cost: 20 })).body;
  const wat = (await log.api("post", "/api/r/stock_items", { sku: "WAT-20", name: "Water jerrycan 20 l", category: "water" })).body;
  await log.api("post", "/api/stock/movements", { kind: "receipt", item_id: gab.id, quantity: 10, to_location_id: loc.id });
  await log.api("post", "/api/stock/movements", { kind: "receipt", item_id: wat.id, quantity: 300, to_location_id: loc.id });
  await log.api("post", "/api/r/vehicles", { reg_no: "TS-AMB-1", category: "ambulance" });
  await log.api("post", "/api/r/vehicles", { reg_no: "TS-TR-1", category: "truck" });
  const fac = (await adm.api("post", "/api/r/facilities", { name: "Camp medical room (fictional)", kind: "medical", capacity: 6 })).body;
  const medic = (await adm.api("post", "/api/r/personnel", { service_no: "TS-0901", full_name: "Ivo Example", position: "Medic" })).body;
  const pers = (await adm.api("post", "/api/r/personnel", { service_no: "TS-0902", full_name: "Hana Example" })).body;
  const day = new Date().toISOString().slice(0, 10);
  await adm.api("post", "/api/r/schedule_entries", { personnel_id: medic.id, kind: "duty", title: "Medical room", facility_id: fac.id, starts_at: day + "T06:00:00Z", ends_at: day + "T18:00:00Z" });

  // engineering
  const e = await session(process.env.ENG_USER), p = e.page;
  const br = (await e.api("post", "/api/r/infrastructure_assets", { code: "BR-01", name: "Stream footbridge (fictional)", kind: "bridge", site: "camp" })).body;
  await e.api("post", "/api/r/infrastructure_assets", { code: "WS-01", name: "Camp water system", kind: "water_system" });
  await e.api("post", "/api/r/infrastructure_assets", { code: "RD-01", name: "Camp access road", kind: "road" });
  await mod(p, "Engineering"); await sub(p, "Inspect");
  await p.waitForSelector("select[data-check]");
  await p.selectOption("#module label:has-text('Asset') select", String(br.id));
  for (const [k, v] of [["deck", "2"], ["rails", "1"], ["supports", "2"], ["scour", "0"], ["load_sign", "3"]]) await p.selectOption(`select[data-check=${k}]`, v);
  await p.click("#module button:text-is('Save inspection')");
  await p.waitForSelector("#module p.bad:has-text('critical')");
  check(await p.isVisible("#module >> text=Close or restrict until repaired"), "inspection is scored with a recommendation");
  check(await p.locator("table tr").count() >= 6, "inspection breakdown per check is shown");
  await shot(p, "engineering-inspect");
  await sub(p, "Condition report");
  await p.waitForSelector("#module td:text-is('BR-01')");
  const brRow = p.locator("#module tr:has(td:text-is('BR-01'))");
  check((await brRow.textContent()).includes("closed") && await brRow.evaluate(r => r.classList.contains("bad")), "report shows the bridge closed after the failed critical check");
  check(await p.isVisible("#module tr:has(td:text-is('WS-01')) >> text=never inspected"), "report lists never-inspected assets");
  await shot(p, "engineering-report");

  // staff: maintenance request, incident report and medical request from the Personnel module
  const ins = await session(process.env.INST_USER), ip = ins.page;
  check(!(await ip.isVisible("#modTabs button[data-module='Medical']")), "instructor has no Medical module");
  await mod(ip, "Personnel"); await sub(ip, "Report and request");
  await ip.waitForSelector("#module button:text-is('Send to engineers')");
  await ip.selectOption("#module label:has-text('Person') select >> nth=0", String(pers.id));
  await ip.fill("#module label:has-text('What happened') input", "Twisted ankle on the log step");
  await ip.click("#module button:text-is('Report to medical staff')");
  await ip.waitForSelector("#module >> text=Reported to medical staff");
  await ip.fill("#module label:has-text('Details') input", "First aid cover for the march on Friday");
  await ip.click("#module button:text-is('Send request')");
  await ip.waitForSelector("#module td:text-is('First aid cover for the march on Friday')");
  await ip.selectOption("#module label:has-text('Infrastructure') select", String(br.id));
  await ip.fill("#module label:has-text('Problem') input", "Repair scour at the east support");
  await ip.click("#module button:text-is('Send to engineers')");
  await ip.waitForSelector("#module >> text=Work order opened");
  check(true, "staff report an incident, send a medical request and request maintenance");
  await shot(ip, "staff-report-forms");

  // engineer completes the work order with material from stock
  await p.reload(); await p.waitForSelector("#modTabs button");
  await mod(p, "Engineering"); await sub(p, "Work orders");
  await p.waitForSelector("#module button:text-is('Complete')");
  await p.click("#module button:text-is('Complete')"); await dialogOpen(p);
  await p.fill("dialog[open] label:has-text('Hours') input", "6");
  await p.fill("dialog[open] label:has-text('Cost') input", "120");
  await p.fill("dialog[open] label:has-text('What was done') input", "Gabions placed at the east support");
  await p.selectOption("dialog[open] label:has-text('Asset becomes') select", "restricted");
  await p.selectOption("dialog[open] label:has-text('Item') select", String(gab.id));
  await p.fill("dialog[open] label:has-text('Quantity') input", "4");
  await p.selectOption("dialog[open] label:has-text('From location') select", String(loc.id));
  await saveDialog(p); await dialogClosed(p);
  const lv = (await log.api("get", "/api/stock/levels?item_id=" + gab.id)).body;
  const asset = (await e.api("get", "/api/r/infrastructure_assets/" + br.id)).body;
  check(lv[0].quantity === 6 && asset.status === "restricted", "completing work issues material from stock and restores the asset");

  // medical
  const m = await session(process.env.MED_USER), mp = m.page;
  await m.api("post", "/api/r/medical_facility_status", { facility_id: fac.id, beds_total: 4, beds_available: 3, services: "First aid, observation" });
  const inc = (await m.api("get", "/api/r/medical_incidents")).body.items[0];
  const ref = (await m.api("post", "/api/r/referrals", { incident_id: inc.id, to_facility: "District health centre (fictional)", urgency: "urgent" })).body;
  await mod(mp, "Medical"); await sub(mp, "Summary");
  await mp.waitForSelector("#module >> text=Incidents in 30 days");
  check(await mp.isVisible("#module >> text=injury: 1") && !(await mp.isVisible("#module >> text=Twisted ankle")), "medical summary counts incidents without details");
  await shot(mp, "medical-summary");
  await sub(mp, "Medical cover");
  await mp.waitForSelector("#module td:text-is('TS-0901')");
  check(await mp.isVisible("#module >> text=12 h on duty (gaps)"), "medical cover shows the duty shift and the gap");
  await sub(mp, "Referrals");
  await mp.click("#module button:text-is('Book transport')"); await dialogOpen(mp); await saveDialog(mp); await dialogClosed(mp);
  check((await m.api("get", "/api/r/referrals/" + ref.id)).body.status === "in_transit", "referral transport books the ambulance");

  // emergency
  const c = await session(process.env.COORD_USER), cp = c.page;
  const ei = (await c.api("post", "/api/r/emergency_incidents", { title: "Valley flash flood (exercise)", kind: "flood", site: "camp", started_at: new Date().toISOString() })).body;
  await c.api("post", "/api/r/shelters", { name: "School hall shelter", capacity: 100, occupancy: 40 });
  await mod(cp, "Emergency"); await sub(cp, "Incident board");
  await cp.waitForSelector("#module h3:has-text('" + ei.code + "')");
  await cp.click("#module button:text-is('Situation report')"); await dialogOpen(cp);
  await cp.fill("dialog[open] label:has-text('Affected') input", "800");
  await cp.fill("dialog[open] label:has-text('Displaced') input", "120");
  await cp.fill("dialog[open] label:has-text('Injured') input", "3");
  await cp.selectOption("dialog[open] label:has-text('Access') select", "limited");
  await saveDialog(cp); await dialogClosed(cp);
  await cp.waitForSelector("#module h3:has-text('level 3')");
  check(await cp.isVisible("#module td:text-is('6 points from 5 factors: level 3 (1 ≤2, 2 ≤5, 3 ≤9, 4 above)')"), "situation level is computed and explained");
  await cp.click("#module button:text-is('Commit resource')"); await dialogOpen(cp);
  await cp.selectOption("dialog[open] label:has-text('Resource') select", "stock");
  await cp.selectOption("dialog[open] label:has-text('Item') select", String(wat.id));
  await cp.fill("dialog[open] label:has-text('Quantity') input", "200");
  await cp.selectOption("dialog[open] label:has-text('From location') select", String(loc.id));
  await saveDialog(cp); await dialogClosed(cp);
  await cp.click("#module button:text-is('Commit resource')"); await dialogOpen(cp);
  await cp.selectOption("dialog[open] label:has-text('Resource') select", "vehicle");
  await cp.selectOption("dialog[open] label:has-text('Vehicle type') select", "truck");
  await cp.fill("dialog[open] label:has-text('Description') input", "Water to the camp shelter");
  await saveDialog(cp); await dialogClosed(cp);
  await cp.waitForSelector("#module td:text-is('Water to the camp shelter')");
  check(await cp.isVisible("#module h3:has-text('responding')") && await cp.isVisible("#module td:text-is('Water jerrycan 20 l')"), "stock and a truck are committed; the incident is responding");
  await shot(cp, "emergency-board");
  await sub(cp, "Resource availability");
  await cp.waitForSelector("#module td:text-is('Stock: water')");
  check(await cp.isVisible("#module tr:has(td:text-is('Stock: water')) >> td:text-is('100')"), "resource availability reflects the issue");
  await shot(cp, "emergency-resources");
  await sub(cp, "Incident board"); await cp.waitForSelector("#module button:text-is('Set recovering')");
  await cp.click("#module button:text-is('Set recovering')"); await cp.waitForSelector("#module button:text-is('Close')");
  await cp.click("#module tr:has(td:text-is('Water to the camp shelter')) button:text-is('Release')"); await cp.waitForSelector("#module td:text-is('released')");
  await cp.click("#module button:text-is('Close')"); await dialogOpen(cp);
  await cp.fill("dialog[open] textarea", "Pre-position water at the camp before the rainy season.");
  await saveDialog(cp); await dialogClosed(cp);
  await cp.waitForSelector("#module h3:has-text('closed')");
  check(await cp.isVisible("#module >> text=Pre-position water") && await cp.isVisible("#module td:has-text('is now closed')"), "incident closes with lessons and a timeline");
  await shot(cp, "emergency-closed");

  const errs = [log, adm, e, ins, m, c].flatMap(s => s.errors);
  check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs.join("; ") : ""));
} catch (err) {
  failed++; console.log("FAIL " + err.message.split("\n").slice(0, 3).join(" / "));
} finally {
  await browser.close();
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
