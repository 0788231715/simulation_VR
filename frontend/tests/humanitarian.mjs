// Phase 10 browser check: Humanitarian module (overview with gaps and overlaps, needs assessment form, distribution
// desk, evacuation board with approval by someone else, transport and roll call) and the Learning module for a trainee
// account (lesson check, message check, a full exercise to the after-action report) on a throwaway database.
//   BASE=http://localhost:8000/ COORD_USER=.. INST_USER=.. LOG_USER=.. TR_USER=.. PASS=.. [SHOTS=dir] node tests/humanitarian.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:8000/";
const PASS = process.env.PASS, SHOTS = process.env.SHOTS;
let passed = 0, failed = 0;
const check = (ok, what) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + what); };
const browser = await chromium.launch({ channel: "chrome", headless: true });
async function session(user, prompts = []) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.type() === "prompt" ? d.accept(prompts.shift() || "noted") : d.accept());
  await page.goto(BASE + "dashboard/");
  await page.fill("#lu", user); await page.fill("#lp", PASS); await page.click("#loginForm button[type=submit]");
  await page.waitForSelector("#modTabs button");
  return { page, errors, api: (m, url, data) => page.request[m](BASE.replace(/\/$/, "") + url, data ? { data } : undefined).then(async r => ({ status: r.status(), body: await r.json().catch(() => null) })) };
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: SHOTS + "/" + name + ".png", fullPage: true });
const mod = (p, m) => p.click(`#modTabs button[data-module='${m}']`);
const sub = (p, t) => p.click(`#module .subnav button:text-is('${t}')`);
const M = "#module ";

try {
  const log = await session(process.env.LOG_USER), co = await session(process.env.COORD_USER, ["Last seen at the market at 07:00", "Staying with relatives"]);
  const wh = (await log.api("post", "/api/r/warehouses", { code: "WH-H1", name: "Relief store (fictional)" })).body;
  const loc = (await log.api("post", "/api/r/storage_locations", { warehouse_id: wh.id, code: "H-01" })).body;
  const jc = (await log.api("post", "/api/r/stock_items", { sku: "WAT-JC", name: "Water jerrycan 10 l", category: "water" })).body;
  await log.api("post", "/api/stock/movements", { kind: "receipt", item_id: jc.id, quantity: 100, to_location_id: loc.id });
  await log.api("post", "/api/r/vehicles", { reg_no: "TS-AMB-1", category: "ambulance", seats: 3 });
  await log.api("post", "/api/r/vehicles", { reg_no: "TS-BUS-1", category: "bus", seats: 30 });
  const c = (await co.api("post", "/api/r/communities", { name: "Riverside (fictional)", site: "town", population: 900, households: 180 })).body;
  await co.api("post", "/api/r/service_activities", { community_id: c.id, sector: "water", provider: "Engineering wing", activity: "Water trucking", status: "active" });
  await co.api("post", "/api/r/service_activities", { community_id: c.id, sector: "water", provider: "Hill Relief (fictional)", activity: "Jerrycans" });
  const sh = (await co.api("post", "/api/r/shelters", { name: "Hill camp shelter", capacity: 40, site: "camp" })).body;
  const h1 = (await co.api("post", "/api/r/households", { head_name: "Ana Example", size: 4, community_id: c.id, consent: true, vulnerabilities: ["older_person"] })).body;
  await co.api("post", "/api/r/households", { head_name: "Ben Example", size: 5, community_id: c.id, consent: true });
  const d = (await co.api("post", "/api/r/distributions", { kind: "water", community_id: c.id, day: new Date().toISOString().slice(0, 10), item_id: jc.id, location_id: loc.id, per_person: 1, per_household_max: 6 })).body;
  const p = co.page;

  // needs assessment form and overview
  await mod(p, "Humanitarian"); await sub(p, "Assess needs");
  await p.waitForSelector(M + "select[data-sector]");
  for (const [k, v] of [["water", "4"], ["food", "3"], ["shelter", "3"], ["health", "2"], ["sanitation", "3"], ["protection", "1"], ["access", "2"]]) await p.selectOption(M + `select[data-sector=${k}]`, v);
  await p.fill(M + "label:has-text('People in need') input", "600");
  await p.click(M + "button:text-is('Save assessment')");
  await p.waitForSelector(M + "p.bad:has-text('Priority 4')");
  check(await p.isVisible(M + ">> text=extreme need in Water"), "needs assessment gives an explained priority");
  await sub(p, "Overview");
  await p.waitForSelector(M + "td:text-is('Riverside (fictional)')");
  check(await p.isVisible(M + "td:text-is('Shelter')") && await p.isVisible(M + "td:text-is('Engineering wing, Hill Relief (fictional)')"), "overview lists coordination gaps and overlaps");
  await shot(p, "humanitarian-overview");

  // distribution desk
  await co.api("post", `/api/distributions/${d.id}/open`);
  await sub(p, "Distribution desk");
  await p.waitForSelector(M + `tr:has(td:text-is('${h1.code}')) button:text-is('Give')`);
  const first = await p.locator(M + "table tr >> nth=1").textContent();
  check(first.includes(h1.code), "households with specific needs are listed first");
  await p.click(M + `tr:has(td:text-is('${h1.code}')) button:text-is('Give')`);
  await p.waitForSelector(M + `p.ok:has-text('${h1.code} received 4')`);
  await shot(p, "humanitarian-distribution");
  await p.click(M + "button:text-is('Close distribution')");
  await p.waitForSelector(M + ">> text=Closed: issued 4 from stock.");
  const lv = (await log.api("get", "/api/stock/levels?item_id=" + jc.id)).body;
  check(lv[0].quantity === 96, "closing the distribution issues the total from stock");

  // evacuation board
  const ev = (await co.api("post", "/api/r/evacuations", { origin: "town", shelter_id: sh.id, reason: "River rising (exercise)", priority: "urgent" })).body;
  await sub(p, "Evacuation board");
  await p.waitForSelector(M + `h3:has-text('${ev.code}')`);
  check(!(await p.isVisible(M + "button:text-is('Approve')")), "the requester cannot approve their own evacuation");
  await p.click(M + "button:text-is('Register people')"); await p.waitForSelector("#iDlg[open]");
  await p.fill("#iDlg textarea", "Dee Example; medical\nEli Example; mobility\nFay Example\nGil Example");
  await p.click("#iSave"); await p.waitForFunction(() => !document.querySelector("#iDlg").open);
  await p.waitForSelector(M + "td:text-is('Dee Example')");
  const inst = await session(process.env.INST_USER), ip = inst.page;
  await mod(ip, "Humanitarian"); await sub(ip, "Evacuation board");
  await ip.click(M + "button:text-is('Approve')");
  await ip.waitForSelector(M + "h3:has-text('approved')");
  await p.selectOption(M + "label:has-text('Evacuation') select", String(ev.id));
  await p.waitForSelector(M + "button:text-is('Book transport')");
  await p.click(M + "button:text-is('Book transport')");
  await p.waitForSelector(M + ">> text=/[12] trip\\(s\\) booked; 0 still waiting/");   // 2 on a fresh fleet; fewer when larger vehicles exist
  for (const n of ["Dee Example", "Eli Example"]) {
    await p.click(M + `tr:has(td:text-is('${n}')) button:text-is('Boarded')`); await p.waitForSelector(M + `tr:has(td:text-is('${n}')) td:text-is('boarded')`);
    await p.click(M + `tr:has(td:text-is('${n}')) button:text-is('Arrived')`); await p.waitForSelector(M + `tr:has(td:text-is('${n}')) td:text-is('arrived')`);
  }
  await p.click(M + "tr:has(td:text-is('Gil Example')) button:text-is('Missing')"); await p.waitForSelector(M + "tr.bad:has(td:text-is('Gil Example'))");
  await p.click(M + "tr:has(td:text-is('Fay Example')) button:text-is('Stayed')"); await p.waitForSelector(M + "tr:has(td:text-is('Fay Example')) td:text-is('stayed')");
  await p.click(M + "button:text-is('Complete')");
  await p.waitForSelector(M + "p.err:has-text('missing')");
  check(true, "an evacuation cannot complete while someone is missing");
  await p.click(M + "tr:has(td:text-is('Gil Example')) button:text-is('Arrived')"); await p.waitForSelector(M + "tr:has(td:text-is('Gil Example')) td:text-is('arrived')");
  await p.click(M + "button:text-is('Complete')");
  await p.waitForSelector(M + "h3:has-text('completed')");
  check(await p.isVisible(M + ">> text=specific needs: 2 of 2 arrived"), "roll call accounts for everyone and the evacuation completes");
  await shot(p, "humanitarian-evacuation");

  // learning for a trainee account
  const tr = await session(process.env.TR_USER), tp = tr.page;
  const tabs = await tp.$$eval("#modTabs button", bs => bs.map(b => b.textContent));
  check(tabs.includes("Learning") && !tabs.includes("Humanitarian"), "a trainee sees the Learning module only");
  await mod(tp, "Learning"); await sub(tp, "Civilian protection lessons");
  await tp.waitForSelector(M + "h3:text-is('Civilian protection principles')");
  for (const [q, a] of [[0, 1], [1, 0], [2, 1]]) await tp.check(M + `input[name=protectionq${q}][value='${a}']`);
  await tp.click(M + "button:text-is('Check answers')");
  await tp.waitForSelector(M + "p.ok:has-text('100%')");
  check(true, "lesson knowledge check is scored with explanations");
  await sub(tp, "Message check");
  await tp.fill(M + "textarea", "Those people caused this. We guarantee water for everyone!");
  await tp.click(M + "button:text-is('Check message')");
  await tp.waitForSelector(M + "p.bad:has-text('Guidance score 25%')");
  check(await tp.isVisible(M + ">> text=Do not promise what may not happen"), "message check explains the issues");
  await shot(tp, "learning-message");
  await sub(tp, "Humanitarian exercise");
  await tp.waitForSelector(M + "button:text-is('Start')");
  await tp.click(M + "button:text-is('Start')");
  for (let s = 1; s <= 6; s++) {
    await tp.waitForSelector(M + `h3:has-text('step ${s} of 6')`);
    for (const site of ["School shelter", "Hillside"]) {
      await tp.fill(M + `input[data-site='${site}'][data-kind=water]`, site === "School shelter" ? "1600" : "1200");
      await tp.fill(M + `input[data-site='${site}'][data-kind=rations]`, "100");
    }
    await tp.fill(M + "input[data-site='Lower village'][data-kind=teams]", "2");
    if (await tp.isVisible(M + "label:has-text('Public message') textarea")) {
      await tp.fill(M + "label:has-text('Public message') textarea", "Water and food at the school shelter from 08:00 today. The school stays open. Next update at 16:00.");
      await tp.click(M + "button:text-is('Check message')"); await tp.waitForSelector(M + "p.ok:has-text('Guidance score 100%')");
    }
    if (await tp.isVisible(M + "p:has-text('Decision:')")) await tp.selectOption(M + "p:has-text('Decision:') + select", "1");
    if (s === 1) await shot(tp, "learning-exercise-step");
    await tp.click(M + `button:text-is('${s === 6 ? "Finish exercise" : "Next step"}')`);
  }
  await tp.waitForSelector(M + "h3:has-text('After-action report')");
  check(await tp.isVisible(M + "td:text-is('ethics')") && await tp.isVisible(M + "h3:text-is('What to improve')"), "the exercise ends with an after-action report");
  await shot(tp, "learning-after-action");
  await sub(ip, "Learning results");
  await ip.waitForSelector(M + "td:text-is('p2tr')");
  check(await ip.isVisible(M + "td:text-is('Flood-affected community')"), "instructors see learning results");

  const errs = [log, co, inst, tr].flatMap(s => s.errors);
  check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs.join("; ") : ""));
} catch (err) {
  failed++; console.log("FAIL " + err.message.split("\n").slice(0, 3).join(" / "));
} finally {
  await browser.close();
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
