// Phase 6 browser check: the Personnel module in the dashboard (roster, readiness, person view, change request with
// independent approval, protected medical view) on a throwaway database. Needs a running server and accounts:
//   BASE=http://localhost:8000/ INST_USER=.. INST2_USER=.. MED_USER=.. PASS=.. [SHOTS=dir] node tests/personnel.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://localhost:8000/";
const PASS = process.env.PASS;
const SHOTS = process.env.SHOTS;
let passed = 0, failed = 0;
const check = (ok, what) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + what); };

const browser = await chromium.launch({ channel: "chrome", headless: true });
async function session(user) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.type() === "prompt" ? d.accept("checked") : d.accept());
  await page.goto(BASE + "dashboard/");
  await page.fill("#lu", user); await page.fill("#lp", PASS); await page.click("#loginForm button[type=submit]");
  await page.waitForSelector("#modTabs button");
  return { page, errors, api: (m, url, data) => page.request[m](BASE.replace(/\/$/, "") + url, data ? { data } : undefined).then(async r => ({ status: r.status(), body: await r.json().catch(() => null) })) };
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: SHOTS + "/" + name + ".png" });

try {
  const a = await session(process.env.INST_USER);
  const p = a.page;
  // fictional people and a day of schedule, set up through the API with the same login
  const now = new Date(); const h = n => new Date(+now + n * 3600000).toISOString();
  const ana = (await a.api("post", "/api/r/personnel", { service_no: "TS-0101", full_name: "Ana Example (fictional)", grade: "corporal", position: "Section second-in-command" })).body;
  const ben = (await a.api("post", "/api/r/personnel", { service_no: "TS-0102", full_name: "Ben Example (fictional)" })).body;
  check(ana && ana.simulated === true, "personnel created and marked fictional");
  await a.api("post", "/api/r/schedule_entries", { personnel_id: ana.id, kind: "duty", title: "Main gate", starts_at: h(-1), ends_at: h(5) });
  await a.api("post", "/api/r/schedule_entries", { personnel_id: ben.id, kind: "rest", title: "Rest", starts_at: h(-2), ends_at: h(6) });
  const clash = await a.api("post", "/api/r/schedule_entries", { personnel_id: ana.id, kind: "training", title: "Class", starts_at: h(1), ends_at: h(2) });
  check(clash.status === 409, "double-booking refused: " + (clash.body && clash.body.detail));
  await a.api("post", "/api/r/fitness_assessments", { personnel_id: ana.id, day: now.toISOString().slice(0, 10), run_3km_s: 840, pushups: 42 });

  await p.reload(); await p.waitForSelector("#modTabs button");
  await p.click("#modTabs button:has-text('Personnel')");
  await p.waitForSelector(".subnav button");
  const subs = await p.$$eval(".subnav button", bs => bs.map(b => b.textContent));
  check(["Roster", "Readiness", "Person", "Personnel", "Duty and schedule", "Welfare", "Change requests"].every(s => subs.includes(s)) && !subs.includes("Medical readiness"),
    "personnel sub-views (no medical for instructors): " + subs.join(", "));
  await p.waitForSelector("#module td:has-text('TS-0101')");
  const rosterText = await p.textContent("#module");
  check(rosterText.includes("Main gate") && rosterText.includes("Resting"), "roster shows duty and rest now");
  await shot(p, "roster");
  await p.click(".subnav button:has-text('Readiness')");
  await p.waitForSelector("#module td:has-text('Medical category')");
  check((await p.textContent("#module")).includes("not recorded"), "readiness counts people without a medical record");
  await p.click(".subnav button:has-text('Person')");
  await p.waitForSelector("h3:has-text('TS-0101')");
  const person = await p.textContent("#module");
  check(person.includes("On duty: Main gate") && person.includes("Fitness: ") && person.includes("This week"), "person view: availability, fitness, week");
  await shot(p, "person");

  // change request through the UI, approved by the second instructor
  await p.click(".subnav button[data-key=personnel]");
  await p.waitForSelector("#module td:has-text('TS-0101')");
  await p.click("tr:has(td:has-text('TS-0101')) button:has-text('Request change')");
  await p.selectOption("#iBody select", "grade");
  const inputs = await p.$$("#iBody input");
  await inputs[0].fill("sergeant"); await inputs[1].fill("Promotion board result");
  await p.click("#iSave");
  await p.waitForFunction(() => !document.querySelector("#iDlg").open);
  const b = await session(process.env.INST2_USER);
  await b.page.click("#modTabs button:has-text('Personnel')");
  await b.page.click(".subnav button:has-text('Change requests')");
  await b.page.waitForSelector("button:has-text('Approve')");
  await b.page.click("button:has-text('Approve')");
  await b.page.waitForFunction(() => !document.querySelector("#module button.small") || ![...document.querySelectorAll("#module button")].some(x => x.textContent === "Approve"));
  check((await a.api("get", "/api/r/personnel/" + ana.id)).body.grade === "sergeant", "change approved by another instructor and applied");

  // medical officer: sees the protected record type
  const m = await session(process.env.MED_USER);
  await m.api("post", "/api/r/medical_status", { personnel_id: ana.id, category: "fit" });
  await m.page.click("#modTabs button:has-text('Personnel')");
  await m.page.click(".subnav button:has-text('Medical readiness')");
  await m.page.waitForSelector("#module td:has-text('Fit for duty')");
  check(true, "medical officer sees medical readiness");
  for (const s of [a, b, m]) check(s.errors.length === 0, "no page errors" + (s.errors.length ? ": " + s.errors.join("; ") : ""));
} catch (e) {
  check(false, "unexpected: " + e.message);
} finally {
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
