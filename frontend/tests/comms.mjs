// Phase 11 browser check: Communications module and header (alert bar with acknowledgement, inbox badge, compose,
// conversation and reply, disconnected-device simulation with recovery, tasks with verification by someone else,
// incident report submission, classification and assignment) on a throwaway database.
//   BASE=http://localhost:8000/ INST_USER=.. INST2_USER=.. COORD_USER=.. ENG_USER=.. TR_USER=.. PASS=.. [SHOTS=dir] node tests/comms.mjs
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
const lab = t => M + `label:has-text('${t}') `;

try {
  const inst = await session(process.env.INST_USER), tr = await session(process.env.TR_USER), co = await session(process.env.COORD_USER);
  const eng = await session(process.env.ENG_USER), inst2 = await session(process.env.INST2_USER);
  const trId = (await tr.api("get", "/api/auth/me")).body.id;
  const p = inst.page;

  // announcements: an emergency alert published in the module reaches the trainee's alert bar
  await mod(p, "Communications"); await sub(p, "Announcements");
  await p.waitForSelector(M + "button:text-is('Publish')");
  await p.selectOption(lab("Kind") + "select", "alert");
  await p.fill(lab("Title") + "input", "Storm warning (exercise)");
  await p.fill(lab("Text") + "textarea", "Stay inside the accommodation blocks until 18:00.");
  await p.click(M + "button:text-is('Publish')");
  await p.waitForSelector(M + "strong:text-is('Storm warning (exercise)')");
  check(true, "instructor publishes an emergency alert");
  await tr.page.reload(); await tr.page.waitForSelector("#alertBar:not([hidden])");
  check(await tr.page.isVisible("#alertBar >> text=Storm warning (exercise)"), "trainee sees the alert bar");
  await shot(tr.page, "comms-alert");
  await tr.page.click("#alertBar button:text-is('Acknowledge')");
  await tr.page.waitForSelector("#alertBar", { state: "hidden" });
  check(true, "acknowledging clears the alert bar");
  await p.click(M + "button:text-is('Who has acknowledged')");
  await p.waitForSelector(M + "p:has-text('acknowledged')");
  check(await p.isVisible(M + "p:has-text('1 acknowledged')"), "instructor sees who acknowledged");

  // compose, inbox badge, conversation and reply
  await sub(p, "New message");
  await p.waitForSelector(lab("Person (account)") + "select");
  await p.selectOption(lab("Person (account)") + "select", String(trId));
  await p.fill(lab("Subject") + "input", "Range slot");
  await p.fill(lab("Message") + "textarea", "Your range slot is 10:00 on Friday.");
  await p.click(M + "button:text-is('Send')");
  await p.waitForSelector(M + "p.ok:has-text('1 delivered')");
  check(true, "message sent and delivered");
  await tr.page.reload(); await tr.page.waitForSelector("#inboxBtn .count");
  check(Number(await tr.page.textContent("#inboxBtn .count")) >= 1, "trainee's inbox badge shows unread");
  await tr.page.click("#inboxBtn");
  await tr.page.waitForSelector(M + "td:text-is('Range slot')");
  await tr.page.click(M + "tr:has(td:text-is('Range slot')) button:text-is('Open')");
  await tr.page.waitForSelector(M + ".msg >> text=Your range slot is 10:00 on Friday.");
  await tr.page.fill(M + "textarea[aria-label=Reply]", "Understood, I will be there.");
  await tr.page.click(M + "button:text-is('Reply')");
  await tr.page.waitForSelector(M + ".msg.mine >> text=Understood, I will be there.");
  check(true, "trainee opens the conversation and replies");
  await shot(tr.page, "comms-conversation");
  await sub(p, "Sent");
  await p.waitForSelector(M + "td:text-is('Range slot')");
  check(await p.isVisible(M + "tr:has(td:text-is('Range slot')) >> text=: read"), "sender sees the message was read");

  // disconnected-device simulation and recovery
  const cp = co.page;
  await mod(cp, "Communications"); await sub(cp, "Communication status");
  await cp.waitForSelector(M + "input[data-user='p2tr']");
  await cp.check(M + "input[data-user='p2tr']");
  await cp.selectOption(lab("Set selected devices") + "select", "offline");
  await cp.fill(lab("Reason") + "input", "Exercise: radio failure");
  await cp.click(M + "button:text-is('Apply')");
  await cp.waitForSelector(M + "tr:has(td:text-is('p2tr')) td:text-is('offline')");
  check(true, "coordinator disconnects a device");
  const q = await inst.api("post", "/api/messages", { to_user_id: trId, subject: "Report to the gate", body: "Report to the north gate." });
  check(q.status === 201 && q.body.delivery.queued === 1, "a message to an offline device is queued");
  await sub(cp, "Communication status");
  await cp.waitForSelector(M + "tr:has(td:text-is('p2tr')) td:text-is('1')");
  await shot(cp, "comms-status");
  await cp.check(M + "input[data-user='p2tr']");
  await cp.selectOption(lab("Set selected devices") + "select", "online");
  await cp.click(M + "button:text-is('Apply')");
  await cp.waitForSelector(M + "td:text-is('recovered')");
  check(await cp.isVisible(M + "tr:has(td:text-is('p2tr')) td:text-is('online')"), "recovery delivers the queued message and is logged");

  // tasks: assign, complete, verify by someone else
  await sub(p, "Tasks");
  await p.waitForSelector(M + "button:text-is('Create task')");
  await p.fill(lab("Title") + "input", "Check the range fence");
  await p.selectOption(lab("Assign to") + "select", { label: (await p.$$eval(lab("Assign to") + "option", o => o.map(x => x.textContent))).find(t => t.includes("p2eng")) });
  await p.click(M + "button:text-is('Create task')");
  await p.waitForSelector(M + "td:text-is('Check the range fence')");
  const ep = eng.page;
  await mod(ep, "Communications"); await sub(ep, "Tasks");
  await ep.waitForSelector(M + "td:text-is('Check the range fence')");
  await ep.click(M + "tr:has(td:text-is('Check the range fence')) button:text-is('Progress')");
  await ep.fill("#iBody label:has-text('Note') input", "Fence repaired on the north side");
  await ep.check("#iBody label:has-text('Done') input");
  await ep.click("#iSave");
  await ep.waitForSelector(M + "tr:has(td:text-is('Check the range fence')) td:text-is('done')");
  check(true, "assignee reports the task done");
  const i2 = inst2.page;
  await mod(i2, "Communications"); await sub(i2, "Tasks");
  await i2.selectOption(lab("Show") + "select", "department");
  await i2.waitForSelector(M + "tr:has(td:text-is('Check the range fence')) button:text-is('Verify')");
  await i2.click(M + "tr:has(td:text-is('Check the range fence')) button:text-is('Verify')");
  await i2.waitForSelector(M + "tr:has(td:text-is('Check the range fence')) td:text-is('verified')");
  check(true, "another instructor verifies the task");

  // incident reports
  await mod(tr.page, "Communications"); await sub(tr.page, "Incident reports");
  await tr.page.waitForSelector(M + "button:text-is('Submit report')");
  await tr.page.fill(lab("Title") + "input", "Loose step on the tower");
  await tr.page.fill(lab("What happened") + "textarea", "The third step moves when stood on.");
  await tr.page.fill(lab("Where") + "input", "Range tower");
  await tr.page.click(M + "button:text-is('Submit report')");
  await tr.page.waitForSelector(M + "p.ok:has-text('IR-')");
  check(true, "trainee submits an incident report");
  await sub(p, "Incident reports");
  await p.waitForSelector(M + "tr:has(td:text-is('Loose step on the tower')) button:text-is('Classify')");
  await p.click(M + "tr:has(td:text-is('Loose step on the tower')) button:text-is('Classify')");
  await p.selectOption("#iBody label:has-text('Severity') select", "high");
  await p.click("#iSave");
  await p.click(M + "tr:has(td:text-is('Loose step on the tower')) button:text-is('Assign')");
  const engLabel = (await p.$$eval("#iBody label:has-text('To') option", o => o.map(x => x.textContent))).find(t => t.includes("p2eng"));
  await p.selectOption("#iBody label:has-text('To') select", { label: engLabel });
  await p.click("#iSave");
  await p.waitForSelector(M + "tr:has(td:text-is('Loose step on the tower')) td:text-is('assigned')");
  await sub(ep, "Tasks");
  await ep.waitForSelector(M + "td:text-is('Resolve IR-0001: Loose step on the tower')");
  check(await ep.isVisible(M + "tr:has(td:text-is('Resolve IR-0001: Loose step on the tower')) td:text-is('urgent')"), "assignment creates an urgent task for the engineer");
  await shot(p, "comms-incident-reports");

  const errs = [inst, tr, co, eng, inst2].flatMap(s => s.errors);
  check(!errs.length, "no page errors" + (errs.length ? ": " + errs.join("; ") : ""));
} catch (e) {
  failed++; console.log("FAIL " + e.message);
} finally {
  await browser.close();
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
