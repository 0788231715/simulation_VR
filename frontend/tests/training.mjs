// Phase 2 browser check: the Training module in the dashboard, driven through the UI by two instructors
// (independent review), on a throwaway database. Needs a running server and two instructor accounts:
//   BASE=http://localhost:8000/ INST_USER=.. INST2_USER=.. PASS=.. [SHOTS=dir] node tests/training.mjs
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
  page.on("dialog", d => d.accept());
  await page.goto(BASE + "dashboard/");
  await page.fill("#lu", user); await page.fill("#lp", PASS); await page.click("#loginForm button[type=submit]");
  await page.waitForSelector("#modTabs button");
  return { page, errors, api: (m, url, data) => page.request[m](BASE.replace(/\/$/, "") + url, data ? { data } : undefined).then(async r => ({ status: r.status(), body: await r.json().catch(() => null) })) };
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: SHOTS + "/" + name + ".png" });

try {
  const a = await session(process.env.INST_USER);
  const p = a.page;
  await p.click("#modTabs button:has-text('Training')");
  await p.waitForSelector(".subnav button");
  const subs = await p.$$eval(".subnav button", bs => bs.map(b => b.textContent));
  check(["Overview", "Record assessment", "Trainee history", "Facilities", "Courses", "Schedule", "Scenarios"].every(s => subs.includes(s)), "training sub-views: " + subs.join(", "));

  // create a course through the generic form
  await p.click(".subnav button:has-text('Courses')");
  await p.click("button:has-text('New course')");
  await p.fill("#rBody [name=code]", "TR-L-201");
  await p.fill("#rBody [name=title]", "Inert training model care (fictional)");
  await p.selectOption("#rBody [name=category]", "TR-L");
  await p.fill("#rBody [name=objectives]", "Inspect the model\nRecord the inspection");
  await p.click("#rSave");
  await p.waitForSelector("td:has-text('TR-L-201')");
  check(true, "course created through the form");
  await p.click("button:has-text('New course')");
  await p.fill("#rBody [name=code]", "TR-L-201"); await p.fill("#rBody [name=title]", "dup"); await p.selectOption("#rBody [name=category]", "TR-L");
  await p.click("#rSave");
  await p.waitForFunction(() => document.querySelector("#rErr").textContent.length > 0);
  check((await p.textContent("#rErr")).includes("already exists"), "duplicate code refused in the form: " + await p.textContent("#rErr"));
  await p.click("#rDlg button[value=cancel]");

  // set up the rest through the API (same login), then use the workflow screens
  const course = (await a.api("get", "/api/r/courses?q=TR-L-201")).body.items[0];
  const fac = await a.api("post", "/api/r/facilities", { name: "Workshop 2 (fictional)", kind: "classroom", capacity: 12 });
  const tr = await a.api("post", "/api/trainees", { name: "Trainee Charlie (fictional)", group: "Course 3" });
  await a.api("post", "/api/r/enrollments", { course_id: course.id, trainee_id: tr.body.id });
  const start = new Date(Date.now() - 20 * 60000);
  await a.api("post", "/api/r/course_sessions", { course_id: course.id, title: "Care lesson 1", facility_id: fac.body.id,
    starts_at: start.toISOString(), ends_at: new Date(+start + 3600000).toISOString() });
  await a.api("post", "/api/r/assessments", { title: "Model care check", course_id: course.id, pass_mark: 60, criteria: [
    { key: "inspect", label: "Inspection complete", weight: 2, source: "manual", max: 10, competency: "Equipment care" },
    { key: "att", label: "Attendance", weight: 1, source: "attendance" }] });

  await p.click(".subnav button:has-text('Schedule')");
  await p.click("tr:has-text('Care lesson 1') button:has-text('Attendance')");
  await p.selectOption("#iBody select", "present");
  await p.click("#iSave");
  await p.waitForSelector("tr:has-text('Care lesson 1') td:has-text('Held')");
  check(true, "attendance recorded; session marked held");

  await p.click(".subnav button:has-text('Record assessment')");
  await p.waitForSelector("#module .card select");
  await p.selectOption("[aria-label=Assessment]", { label: "Model care check" });
  await p.selectOption("[aria-label=Trainee]", { label: "Trainee Charlie (fictional)" });
  await p.waitForSelector("#module .card input[type=number]");
  await p.click("#module .card > button:has-text('Record assessment')");
  await p.waitForSelector("#module .card .err");
  check((await p.textContent("#module .card .err")).includes("Not assessed"), "missing evidence refused (nothing assumed)");
  await p.fill("#module .card input[type=number]", "8");
  await p.click("#module .card > button:has-text('Record assessment')");
  await p.waitForSelector("#module .card p.ok");
  check((await p.textContent("#module .card")).includes("86.7% pass"), "assessment scored with explanation");
  await shot(p, "phase2-record-assessment");

  // the assessor cannot review their own record: no Review button for them? (button shows, server refuses)
  const recs = (await a.api("get", "/api/r/assessment_records")).body.items;
  const own = await a.api("post", "/api/assessment-records/" + recs[0].id + "/review", { decision: "approve" });
  check(own.status === 403, "assessor's own review refused (" + own.status + ")");

  // second instructor reviews in the UI and issues the certificate
  const b = await session(process.env.INST2_USER);
  const q = b.page;
  await q.click("#modTabs button:has-text('Training')");
  await q.click(".subnav button:has-text('Assessment records')");
  await q.click("tr:has-text('86.7') button:has-text('Review')");
  await q.waitForSelector("#iBody table");
  await shot(q, "phase2-review");
  await q.click("#iSave");
  await q.waitForSelector("tr:has-text('86.7') button:has-text('Issue certificate')");
  await q.click("tr:has-text('86.7') button:has-text('Issue certificate')");
  await q.click(".subnav button:has-text('Certificates')");
  await q.waitForSelector("td:has-text('TS-')");
  check(true, "approved by the second instructor; certificate issued");

  // scenario written by A, approved by B in the UI
  const sc = await a.api("post", "/api/r/scenarios", { code: "SC-CARE", title: "Equipment store walk-through (fictional)", activities: ["dis", "asm"],
    objectives: [{ key: "brief", text: "Give the safety brief", critical: true, competency: "Safety" }], safety: ["Inert models only"] });
  await a.api("post", "/api/scenarios/" + sc.body.id + "/submit");
  await q.click(".subnav button:has-text('Scenarios')");
  await q.click("tr:has-text('SC-CARE') button:has-text('Approve')");
  await q.click("#iSave");
  await q.waitForSelector("tr:has-text('SC-CARE') button:has-text('Assign')");
  check(true, "scenario approved by someone other than the author");
  await shot(q, "phase2-scenarios");

  await q.click(".subnav button:has-text('Overview')");
  await q.waitForSelector("#module table");
  check((await q.textContent("#module")).includes("TR-L-201"), "overview lists the course from stored records");
  await shot(q, "phase2-overview");
  await q.click(".subnav button:has-text('Trainee history')");
  await q.waitForSelector("td:has-text('Equipment care')");
  check(true, "trainee history shows the competency from the approved assessment");
  await shot(q, "phase2-history");

  check(a.errors.length === 0 && b.errors.length === 0, "no page errors " + JSON.stringify([...a.errors, ...b.errors]));
} catch (e) {
  failed++; console.log("FAIL " + e.message.split("\n").slice(0, 3).join(" / "));
} finally {
  await browser.close();
}
console.log(`${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
