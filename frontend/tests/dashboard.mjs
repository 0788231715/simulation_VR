// Browser test for the instructor dashboard and its link to the trainer (Phase 6).
// Needs the API server and an instructor account made with the CLI:
//
//   python -m app.cli create-user <name> --role instructor
//   BASE=http://localhost:8000/ INST_USER=<name> INST_PASS=<password> node tests/dashboard.mjs
//
// Use a throwaway database (TACSIM_DATABASE_URL) for this: the test adds trainees, exercises and equipment.
import { chromium } from "playwright-core";

const BASE = process.env.BASE, USER = process.env.INST_USER, PASS = process.env.INST_PASS;
if (!BASE || !USER || !PASS) { console.error("Set BASE, INST_USER and INST_PASS"); process.exit(2); }
const results = [], errors = [];
const check = (name, ok, info = "") => { results.push({ name, ok: !!ok }); console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const tag = Date.now().toString(36).slice(-5);
const trainee = "Trainee " + tag, other = "Other " + tag, title = "Village day " + tag, inv = "TM-" + tag;
const traineeUser = "tr_" + tag, traineePass = "trainee password " + tag;

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const watch = p => { p.on("pageerror", e => errors.push("pageerror: " + e.message)); p.on("console", m => { if (m.type() === "error" && !/status of (401|403|409)/.test(m.text())) errors.push("console: " + m.text()); }); };
watch(page);
const dash = new URL("dashboard/", BASE).href;
const rows = sel => page.locator(sel + " tr").allInnerTexts();   // table body rows only

try {
  await page.goto(dash); await wait(500);
  check("login screen shown when logged out", await page.locator("#login").isVisible());
  check("tabs and account buttons hidden when logged out",
    !(await page.locator("#tabs").isVisible()) && !(await page.locator("#outBtn").isVisible()) && !(await page.locator("#pwBtn").isVisible()));
  await page.fill("#lu", USER); await page.fill("#lp", "wrong password!");
  await page.click("#loginForm button"); await wait(400);
  check("wrong password refused", /Wrong username or password/.test(await page.innerText("#lerr")));
  await page.fill("#lp", PASS); await page.click("#loginForm button"); await wait(800);
  check("instructor logged in", /instructor/.test(await page.innerText("#who")) && await page.locator("#tabs").isVisible());

  // trainees
  await page.click('[data-tab="trainees"]'); await wait(300);
  for (const n of [trainee, other]) { await page.fill("#tn", n); await page.fill("#tg", "Course " + tag); await page.click("#tForm button"); await wait(400); }
  await page.fill("#tn", trainee.toUpperCase()); await page.click("#tForm button"); await wait(400);
  check("duplicate trainee name refused (any case)", /already exists/.test(await page.innerText("#terr")));
  check("trainees listed", (await rows("#ttb")).filter(r => r.includes(tag)).length === 2);

  // account linked to a trainee
  await page.click('[data-tab="accounts"]'); await wait(400);
  await page.fill("#uu", traineeUser); await page.selectOption("#ur", "trainee");
  await page.selectOption("#ut", { label: trainee }); await page.fill("#up", traineePass);
  await page.click("#uForm button"); await wait(500);
  check("trainee account created", (await rows("#utb")).some(r => r.includes(traineeUser)), await page.innerText("#uerr"));

  // exercise
  await page.click('[data-tab="exercises"]'); await wait(400);
  await page.fill("#et", title); await page.selectOption("#ee", "village"); await page.selectOption("#ew", "mist"); await page.selectOption("#eh", "dawn");
  await page.check('#ea input[value="fibua"]');
  await page.click("#eForm button[type=submit]"); await wait(800);
  check("exercise created and opened", (await page.innerText("#edTitle")) === title);
  await page.selectOption("#eAdd", { label: trainee + " (Course " + tag + ")" }); await page.click("#eAddBtn"); await wait(500);
  check("trainee assigned", (await rows("#ptb")).some(r => r.includes(trainee)));
  await page.click('[data-status="open"]'); await wait(800);
  check("exercise opened", (await rows("#etb")).some(r => r.includes(title) && r.includes("open")));

  // the trainer picks the exercise up from the name
  const tp = await ctx.newPage(); watch(tp);
  await tp.goto(BASE); await wait(2000);
  await tp.click("#ok").catch(() => {});
  await tp.fill("#sn", trainee.toLowerCase()); await tp.press("#sn", "Tab"); await wait(1500);
  const ex = await tp.innerText("#exrow").catch(() => "");
  const set = await tp.evaluate(() => [document.getElementById("env").value, document.getElementById("wx").value, document.getElementById("tod").value]);
  check("trainer shows the exercise", ex.includes(title) && /Activities: Test, FIBUA/.test(ex), ex);
  check("trainer applies environment, weather, time", set.join() === "village,mist,dawn", set.join());
  await tp.fill("#sn", "Somebody Else"); await tp.press("#sn", "Tab"); await wait(800);
  check("banner hidden for an unassigned name", await tp.locator("#exrow").isHidden());
  // a result posted by the trainer is linked to the trainee and the exercise
  const saved = await tp.evaluate(n => fetch("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ soldier: n, weapon: "AK-47", mode: "test", position: "Prone", score: 88, shots: 20, hits: 17 }) }).then(r => r.json()), trainee);
  check("result linked to exercise", saved.exercise_id > 0 && saved.trainee_id > 0);
  await tp.evaluate(n => fetch("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ soldier: n, weapon: "AK-47", mode: "test", score: 10, shots: 10, hits: 2 }) }), other);
  await tp.close();

  await wait(5500);   // live participation refresh
  const part = (await rows("#ptb")).find(r => r.includes(trainee)) || "";
  check("participation updates live", /\t1\t/.test(part) && part.includes("88") && /FIBUA/.test(part), part.replace(/\t/g, " | "));
  const csv = await page.evaluate(id => fetch("/api/reports/sessions.csv?exercise_id=" + id).then(r => r.text()), saved.exercise_id);
  check("exercise CSV report", csv.split("\n")[0].startsWith("time_utc,trainee") && csv.includes(trainee) && !csv.includes(other));

  // results tab, filtered by exercise
  await page.click('[data-tab="results"]'); await wait(500);
  await page.selectOption("#rx", { label: title }); await wait(600);
  const rr = await rows("#tb");
  check("results filtered by exercise", rr.length === 1 && rr[0].includes(trainee) && rr[0].includes(title));

  // equipment records
  await page.click('[data-tab="equipment"]'); await wait(400);
  await page.selectOption("#qk", "ak47"); await page.fill("#ql", inv); await page.fill("#qloc", "Store A"); await page.click("#qForm button"); await wait(500);
  const itemRow = page.locator("#qtb tr", { hasText: inv });
  check("equipment item added", await itemRow.count() === 1);
  await itemRow.locator("button").click(); await wait(500);
  const boxes = page.locator("#iList input");
  for (let i = 0; i < await boxes.count() - 1; i++) await boxes.nth(i).check();   // one item left unchecked: fail
  await page.fill("#iNotes", "Plate scratched"); await page.click("#iForm button[type=submit]"); await wait(600);
  check("inspection recorded (fail)", /FAIL/.test(await page.innerText("#iRes")) && (await rows("#htb")).some(r => r.includes("Plate scratched")));
  await itemRow.locator("select[aria-label=Status]").selectOption("in_repair"); await wait(400);
  await page.fill("#mAct", "Plate replaced"); await page.click("#mForm button"); await wait(600);
  check("maintenance recorded and status changed", (await rows("#htb")).some(r => r.includes("Plate replaced")) && /In repair/.test(await page.innerText("#qdTitle")));

  // trainee view: own results only
  await page.click("#outBtn"); await wait(400);
  check("logged out", await page.locator("#login").isVisible() && !(await page.locator("#tabs").isVisible()) && !(await page.locator("#results").isVisible()));
  await page.fill("#lu", traineeUser); await page.fill("#lp", traineePass); await page.click("#loginForm button"); await wait(800);
  const tabs = await page.locator("nav button:visible").allInnerTexts();
  // Learning (Phase 10) is open to every account and shows only the account's own lessons and exercises
  check("trainee sees only Overview, My results, the catalogue, Learning and Communications", tabs.join() === "Overview,My results,Catalogue,Learning,Communications", tabs.join());
  const mine = await rows("#tb");
  check("trainee sees only their own results", mine.length === 1 && mine[0].includes(trainee), mine.length + " rows");
  const forbidden = await page.evaluate(() => fetch("/api/trainees").then(r => r.status));
  check("trainee cannot read the trainee list", forbidden === 403);
  // phone size: nothing runs off the page sideways
  await page.setViewportSize({ width: 390, height: 844 }); await wait(300);
  check("phone size: page does not scroll sideways", (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
} catch (e) {
  check("no exception", false, e.message);
}
check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
