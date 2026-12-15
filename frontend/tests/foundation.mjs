// Browser test for the expansion Phase 1 dashboard features: catalogue, departments and roles, audit log, and tabs
// that follow the account's permissions. Needs the API server on a THROWAWAY database and two accounts made with the CLI:
//
//   python -m app.cli create-user <admin> --role admin
//   python -m app.cli create-user <instructor> --role instructor
//   BASE=http://localhost:8000/ ADMIN_USER=.. ADMIN_PASS=.. INST_USER=.. INST_PASS=.. [SHOTS=folder] node tests/foundation.mjs
import { chromium } from "playwright-core";

const { BASE, ADMIN_USER, ADMIN_PASS, INST_USER, INST_PASS, SHOTS } = process.env;
if (!BASE || !ADMIN_USER || !ADMIN_PASS || !INST_USER || !INST_PASS) { console.error("Set BASE, ADMIN_USER, ADMIN_PASS, INST_USER and INST_PASS"); process.exit(2); }
const results = [], errors = [];
const check = (name, ok, info = "") => { results.push({ name, ok: !!ok }); console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const tag = Date.now().toString(36).slice(-5);

const browser = await chromium.launch({ channel: "chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await ctx.newPage();
page.on("pageerror", e => errors.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error" && !/status of (400|401|403|409)/.test(m.text())) errors.push("console: " + m.text()); });
page.on("dialog", d => d.accept());
const rows = sel => page.locator(sel + " tr").allInnerTexts();
const shot = async name => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const tabs = () => page.locator("nav button:visible").allInnerTexts();
async function login(u, p) {
  await page.goto(new URL("dashboard/", BASE).href); await wait(500);
  if (await page.locator("#outBtn").isVisible()) { await page.click("#outBtn"); await wait(400); }
  await page.fill("#lu", u); await page.fill("#lp", p); await page.click("#loginForm button"); await wait(900);
}

try {
  // ---- administrator
  await login(ADMIN_USER, ADMIN_PASS);
  const at = await tabs();
  check("admin sees every tab", ["Results", "Trainees", "Exercises", "Equipment", "Accounts", "Catalogue", "Departments & roles", "Audit log"].every(t => at.includes(t)), at.join(", "));

  // catalogue
  await page.click('[data-tab="catalogue"]'); await wait(600);
  const all = await rows("#ctb");
  const counts = await page.innerText("#cCounts");
  check("catalogue lists 77 entries", all.length === 77, all.length + " rows");
  check("catalogue counts by status", /Available:\s*1/.test(counts) && /Partly built:\s*12/.test(counts) && /Not built:\s*64/.test(counts), counts.replace(/\s+/g, " "));
  await shot("phase1-catalogue");
  await page.selectOption("#cs", "partial"); await wait(400);
  const partial = await rows("#ctb");
  check("status filter", partial.length === 12 && partial.every(r => /Partly built/.test(r)), partial.length + " rows");
  await page.selectOption("#cs", ""); await page.fill("#cq", "flood"); await wait(400);
  check("search", (await rows("#ctb")).length === 1 && (await rows("#ctb"))[0].includes("OP-C1"));
  await page.fill("#cq", ""); await wait(400);
  await page.locator("#ctb tr", { hasText: "OP-C1" }).locator("button").click(); await wait(300);
  await page.selectOption("#cdStatus", "available"); await page.fill("#cdNotes", ""); await page.click("#cdSave"); await wait(400);
  check("marking available without evidence refused", /evidence/.test(await page.innerText("#cdErr")));
  await page.selectOption("#cdStatus", "not_built"); await page.fill("#cdDesc", "Flood response exercise, planned for Phase 9 " + tag); await page.click("#cdSave"); await wait(500);
  check("catalogue description saved", (await rows("#ctb")).some(r => r.includes("planned for Phase 9 " + tag)));

  // departments
  await page.click('[data-tab="org"]'); await wait(700);
  await page.fill("#dn", "Training Wing " + tag); await page.fill("#dc", "TW-" + tag); await page.click("#dForm button"); await wait(500);
  await page.fill("#dn", "Range Section " + tag); await page.fill("#dc", "RS-" + tag);
  await page.selectOption("#dp", { label: "Training Wing " + tag + " (TW-" + tag + ")" }); await page.click("#dForm button"); await wait(600);
  const drows = await rows("#dtb");
  check("departments added, one under the other", drows.some(r => r.includes("Range Section " + tag)) && drows.some(r => r.includes("TW-" + tag)));
  await page.fill("#dn", "Duplicate"); await page.fill("#dc", "TW-" + tag); await page.click("#dForm button"); await wait(400);
  check("duplicate department code refused", /already exists/.test(await page.innerText("#derr")));

  // custom role limited to a department
  await page.fill("#rk", "clerk_" + tag); await page.fill("#rn", "Store clerk " + tag);
  for (const p of ["equipment.read", "equipment.manage", "catalogue.read"]) await page.check(`#rPerms input[value="${p}"]`);
  await page.locator("#rPerms label", { hasText: "equipment.manage" }).locator("select").selectOption("department");
  await page.locator("#rPerms label", { hasText: "equipment.read" }).locator("select").selectOption("department");
  await page.click("#rForm button[type=submit]"); await wait(600);
  const rr = await rows("#rtb");
  const clerkRow = rr.find(r => r.includes("Store clerk " + tag)) || "";
  check("custom role created with department scope", clerkRow.includes("equipment.manage (own department)"), clerkRow.replace(/\s+/g, " ").slice(0, 160));
  const builtin = (await (await page.request.get(BASE.replace(/\/$/, "") + "/api/roles")).json()).filter(r => r.builtin).length;
  check("built-in roles listed and locked", builtin >= 7 && rr.filter(r => /built-in/.test(r)).length === builtin, builtin + " built-in");
  await shot("phase1-departments-roles");

  // an account with that role, in that department
  await page.click('[data-tab="accounts"]'); await wait(600);
  await page.fill("#uu", "clerk" + tag); await page.selectOption("#ur", "clerk_" + tag);
  await page.selectOption("#ud", { label: "Range Section " + tag + " (RS-" + tag + ")" });
  await page.fill("#up", "clerk password " + tag); await page.click("#uForm button"); await wait(600);
  check("account created with custom role and department", (await rows("#utb")).some(r => r.includes("clerk" + tag)), await page.innerText("#uerr"));
  // equipment in two departments
  await page.click('[data-tab="equipment"]'); await wait(500);
  for (const [lab, dep] of [["CLK-" + tag, "Range Section " + tag], ["OTH-" + tag, ""]]) {
    await page.fill("#ql", lab); if (dep) await page.selectOption("#qd", { label: dep + " (RS-" + tag + ")" }); else await page.selectOption("#qd", "");
    await page.click("#qForm button"); await wait(500);
  }

  // audit log
  await page.click('[data-tab="audit"]'); await wait(700);
  const arows = await rows("#atb");
  for (const a of ["department.created", "role.created", "user.created", "catalogue.updated", "equipment.created", "auth.login"])
    check("audit shows " + a, arows.some(r => r.includes(a)));
  check("audit shows who and before/after", arows.some(r => r.includes(ADMIN_USER) && r.includes("catalogue.updated") && r.includes("->")));
  await page.selectOption("#aa", "role."); await wait(500);
  check("audit filter by action", (await rows("#atb")).every(r => r.includes("role.")));
  await page.selectOption("#aa", ""); await wait(400);
  await shot("phase1-audit");

  // ---- the department-limited clerk
  await login("clerk" + tag, "clerk password " + tag);
  const ct = await tabs();
  check("clerk sees only their tabs", ct.join() === "Overview,My results,Equipment,Catalogue,Logistics,Learning,Communications,Analytics", ct.join());
  await page.click('[data-tab="equipment"]'); await wait(600);
  const items = await rows("#qtb");
  check("clerk sees only their department's equipment", items.some(r => r.includes("CLK-" + tag)) && !items.some(r => r.includes("OTH-" + tag)), items.length + " rows");
  await page.fill("#ql", "CLK2-" + tag); await page.click("#qForm button"); await wait(500);
  check("clerk can add equipment (to their own department)", (await rows("#qtb")).some(r => r.includes("CLK2-" + tag)), await page.innerText("#qerr"));
  const denied = await page.evaluate(() => Promise.all(["/api/trainees", "/api/audit", "/api/users"].map(u => fetch(u).then(r => r.status))));
  check("clerk is refused other records", denied.join() === "403,403,403", denied.join());
  await shot("phase1-clerk-equipment");

  // ---- instructor: same tabs as before Phase 1, plus the catalogue, the read-only department list and (Phase 2) Training
  await login(INST_USER, INST_PASS);
  const it = await tabs();
  check("instructor tabs", it.join() === "Overview,Results,Trainees,Exercises,Equipment,Accounts,Catalogue,Departments & roles,Logistics,Training,Personnel,Engineering,Emergency,Humanitarian,Learning,Communications,Analytics", it.join());
  check("instructor cannot read the audit log", await page.evaluate(() => fetch("/api/audit").then(r => r.status)) === 403);
  await page.click('[data-tab="org"]'); await wait(600);
  check("instructor sees departments read-only", !(await page.locator("#dForm").isVisible()) && !(await page.locator("#rForm").isVisible()));
  await page.click('[data-tab="accounts"]'); await wait(600);
  const roleOpts = await page.locator("#ur option").allInnerTexts();
  await page.fill("#uu", "sneaky" + tag); await page.selectOption("#ur", "admin"); await page.fill("#up", "sneaky password " + tag);
  await page.click("#uForm button"); await wait(500);
  check("instructor cannot create an administrator", /more rights than your own/.test(await page.innerText("#uerr")), roleOpts.length + " roles listed");

  // phone size
  await page.setViewportSize({ width: 390, height: 844 }); await page.click('[data-tab="catalogue"]'); await wait(500);
  check("phone size: catalogue does not scroll sideways", (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
} catch (e) {
  check("no exception", false, e.message);
}
check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
