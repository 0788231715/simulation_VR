// Browser smoke test for the TacSim trainer.
// Drives the UI only through what a user sees (buttons, keys, panel/HUD text), so the same test
// runs unchanged against the original and the refactored client.
//
//   BASE=http://localhost:8000/ node tests/smoke.mjs        full run (needs the API server)
//   FILE=C:/path/to/index.html  node tests/smoke.mjs        file:// (offline) run, no server
// Optional: OUT=<dir> saves screenshots, QUICK=1 skips the 40 s timed Test, SOFTWARE=1 uses software WebGL.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const BASE = process.env.BASE, FILE = process.env.FILE, OUT = process.env.OUT, QUICK = !!process.env.QUICK;
if (!BASE && !FILE) { console.error("Set BASE or FILE"); process.exit(2); }
const url = FILE ? pathToFileURL(FILE).href : BASE;
if (OUT) fs.mkdirSync(OUT, { recursive: true });

const results = [], errors = [];
const check = (name, ok, info = "") => { results.push({ name, ok: !!ok, info }); console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// Uses the real GPU by default (timings then match what trainees see). SOFTWARE=1 forces the
// SwiftShader software renderer, which is far slower: the timed checks may then fail.
const gpuArgs = process.env.SOFTWARE ? ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"]
  : ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ channel: "chrome", headless: true,
  args: [...gpuArgs, "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { try { localStorage.setItem("tacsim_menu_autohide", "0"); } catch (e) { /* storage blocked */ } });   // this test drives the toolbar directly
page.on("pageerror", e => errors.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
// Results the trainer posts (reading them back needs an instructor login since Phase 6, so watch the replies)
const savedSessions = [];
page.on("response", async r => {
  if (r.request().method() === "POST" && new URL(r.url()).pathname === "/api/sessions" && r.status() === 201) savedSessions.push(await r.json().catch(() => ({})));
});

const text = sel => page.locator(sel).innerText().catch(() => "");
const shot = async name => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };
const btn = async a => { await page.click(`[data-a="${a}"]`); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await wait(400); };
const hold = async (key, ms) => { await page.keyboard.down(key); await wait(ms); await page.keyboard.up(key); };
const num = (s, re) => { const m = s.match(re); return m ? +m[1] : NaN; };

try {
  await page.goto(url, { waitUntil: "load" });
  await wait(1500);
  check("WebGL canvas present", await page.locator("canvas").first().isVisible());
  check("safety gate shown at start", await page.locator("#gate").isVisible());
  check("safety rules listed", (await page.locator("#rules li").count()) === 6);
  await shot("01-gate");
  await page.click("#ok"); await wait(300);
  check("gate closes", !(await page.locator("#gate").isVisible()));

  // Armoury
  check("armoury panel", /Armoury/.test(await text("#task")));
  await btn("stand");
  check("range blocked without weapon", /Take a weapon from the rack first/.test(await text("#task")));
  await page.keyboard.press("Digit1"); await wait(300);
  check("take weapon 1 (AK-47)", /Holding: AK-47/.test(await text("#task")));
  await shot("02-armoury");

  // Standing targets: fire, reload, position
  await btn("stand");
  let hud = await text("#hud");
  check("range HUD", /AK-47/.test(hud) && /Ammo 30\/30/.test(hud), hud.split("\n")[0]);
  await hold("Space", 700); await wait(200);
  hud = await text("#hud");
  const shots = num(hud, /Shots (\d+)/), ammo = num(hud, /Ammo (\d+)\//);
  check("firing uses ammo", shots > 0 && ammo === 30 - shots, `shots ${shots}, ammo ${ammo}`);
  await page.keyboard.press("KeyR"); await wait(100);
  check("reload starts", /Reloading/.test(await text("#hud")));
  await wait(2700);
  check("reload completes", /Ammo 30\/30/.test(await text("#hud")));
  await page.selectOption("#pos", "prone"); await page.evaluate(() => document.activeElement.blur()); await wait(600);
  check("position change", /Prone/.test(await text("#hud")));
  await page.keyboard.press("KeyZ"); await wait(200); await shot("03-stand-prone-zoom"); await page.keyboard.press("KeyZ");
  await page.keyboard.press("Digit1"); await wait(600);
  check("digit 1 = standing", /Standing/.test(await text("#hud")));

  await btn("move"); await wait(500);
  check("moving targets mode", /Shots 0/.test(await text("#hud")));
  await shot("04-moving");

  // Bench drills
  await btn("dis");
  let t = await text("#task");
  check("disassembly step 1", /Disassemble AK-47: step 1 of 5/.test(t) && /Magazine/.test(t));
  await shot("05-disassemble");
  await btn("asm");
  t = await text("#task");
  check("assembly step 1", /Assemble AK-47: step 1 of 5/.test(t) && /Gas tube & handguard/.test(t));

  // Equipment (Phase 5): the drill done with real clicks on the inert model's parts, then the equipment viewer
  if (await page.evaluate(() => !!(window.TacSim && TacSim.drills))) {
    // screen point where the trainer's own pick logic selects part i (searched over the part's hit box)
    const spot = i => page.evaluate(i => {
      const T = TacSim, V = T.cam.position.constructor, bench = T.scene.children.find(g => g.children.some(c => c.userData && c.userData.i !== undefined));
      const g = bench.children.find(c => c.userData.i === i), h = g.getObjectByName("hit"); h.geometry.computeBoundingBox();
      const bb = h.geometry.boundingBox, pts = [];
      for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) pts.push(h.localToWorld(new V(x, y, z)).project(T.cam));
      const xs = pts.map(q => q.x), ys = pts.map(q => q.y), o = new V(), d = new V();
      for (let a = 0; a <= 10; a++) for (let b = 0; b <= 10; b++) {
        const sx = Math.min(...xs) + (Math.max(...xs) - Math.min(...xs)) * ((a + 5) % 11) / 10, sy = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * ((b + 5) % 11) / 10;
        o.setFromMatrixPosition(T.cam.matrixWorld); d.set(sx, sy, .5).unproject(T.cam).sub(o).normalize();
        if (T.drills.partUnder(o, d) === g) return [(sx + 1) / 2 * innerWidth, (1 - sy) / 2 * innerHeight];
      }
      return null;
    }, i);
    const hide = v => page.evaluate(v => { for (const id of ["ui", "hud"]) document.getElementById(id).style.visibility = v; }, v);
    const run = async order => { await hide("hidden"); let miss = 0; for (const i of order) { const p = await spot(i); if (!p) { miss++; continue; } await page.mouse.click(p[0], p[1]); await wait(450); } await hide("visible"); return miss; };
    await btn("dis");
    const m1 = await run([0, 1, 2, 3, 4]);
    let r = await page.evaluate(() => ({ step: TacSim.st.step, mist: TacSim.st.mist }));
    check("disassembly by clicking the model's parts", !m1 && r.step === 5 && r.mist === 0, `step ${r.step}, mistakes ${r.mist}`);
    await shot("05b-disassembled");
    await btn("asm");
    const m2 = await run([4, 3, 2, 1, 0]);
    r = await page.evaluate(() => ({ step: TacSim.st.step, mist: TacSim.st.mist }));
    check("assembly by clicking the model's parts", !m2 && r.step === 5 && r.mist === 0, `step ${r.step}, mistakes ${r.mist}`);

    await page.click("#eqvBtn"); await wait(500);
    const v = await page.evaluate(() => ({ open: TacSim.viewer.open, parts: [...document.querySelectorAll("#eqvParts button")].map(b => b.textContent), inert: document.querySelector("#eqv .inert").textContent }));
    check("equipment viewer opens with the inert marker", v.open && /INERT TRAINING MODEL/.test(v.inert) && v.parts.filter(x => /step/.test(x)).length === 5, v.parts.length + " parts");
    await page.click('#eqvParts button[data-key="mag"]'); await wait(200);
    check("viewer shows the drill text for a part", /Magazine.*drill step 1 of 5/.test(await text("#eqvInfo")));
    await page.evaluate(() => { const x = document.getElementById("eqvX"); x.value = 1; x.dispatchEvent(new Event("input")); });
    await page.selectOption("#eqvW", "smg"); await wait(300);
    check("viewer marks placeholder procedures", /Placeholder procedure/.test(await text("#eqvNote")));
    await shot("05c-viewer");
    await page.keyboard.press("Escape"); await wait(300);
    check("viewer closes with Esc", await page.evaluate(() => !TacSim.viewer.open && !document.body.classList.contains("viewing")));
  }

  // FIBUA
  await btn("fibua"); await wait(800);
  hud = await text("#hud");
  check("FIBUA HUD", /HP 100/.test(hud) && /Enemies left 11/.test(hud) && /Team follow/.test(hud), hud.split("\n")[0]);
  check("FIBUA minimap shown", await page.locator("#mm").isVisible());
  await page.keyboard.press("KeyF"); await wait(300);
  check("team hold toggle", /hold \(F\)/.test(await text("#hud")));
  await page.keyboard.press("KeyF");
  await hold("KeyW", 800);
  await shot("06-fibua");

  // Characters (Phase 4): animated people over the hit boxes when served; simple figures when opened from disk
  if (await page.evaluate(() => !!(window.TacSim && TacSim.fibua && TacSim.fibua.actors))) {
    const c = await page.evaluate(async () => {
      for (let i = 0; i < 40 && !TacSim.fibua.mates.every(g => g.userData.person); i++) await new Promise(r => setTimeout(r, 250));
      const A = TacSim.fibua.actors;
      return { n: A.length, dressed: A.filter(g => g.userData.person).length, mates: TacSim.fibua.mates.filter(g => g.userData.person).length,
        boxesHidden: A.filter(g => g.userData.person).every(g => g.userData.meshes.every(m => m.material.visible === false)),
        hitVolumes: A.every(g => g.userData.meshes.length >= 3), villagers: TacSim.villagers.count };
    });
    if (FILE) check("simple figures used offline", c.dressed === 0 && c.hitVolumes, `${c.n} figures`);
    else {
      check("FIBUA people animated", c.dressed === c.n && c.mates === 2 && c.boxesHidden && c.hitVolumes, `${c.dressed}/${c.n} people, ${c.mates} teammates`);
      check("villagers in the village", c.villagers >= 6, `${c.villagers} villagers`);
    }
  }

  // Test with range commands
  if (!QUICK) {
    await page.fill("#sn", "SmokeTester"); await page.evaluate(() => document.activeElement.blur());
    await btn("test");
    check("test LOAD phase", /LOAD/.test(await text("#hud")));
    await hold("Space", 300); await wait(200);
    { const sc = num(await text("#hud"), /Score (-?\d+)/); check("early fire penalised", sc < 0 && sc % 5 === 0, "score " + sc); }  // a slow renderer can count 2-3 early shots in one hold
    await wait(7000);
    check("test FIRE phase", /FIRE \d+ s/.test(await text("#hud")));
    await hold("Space", 1500);
    await shot("07-test-fire");
    await wait(31000);
    t = await text("#task");
    check("test result shown", /Result: -?\d+ points/.test(t), t.split("\n")[1] || "");
    if (BASE) {
      await wait(800);
      const rows = savedSessions.filter(s => s.soldier === "SmokeTester" && s.mode === "test" && s.id > 0);
      check("test result saved to API", rows.length >= 1, `${rows.length} row(s)`);
      check("leaderboard shown", /Unit scoreboard/.test(await text("#task")));
    }
  }

  // Return and the mortar/FIBUA rule
  await btn("ret");
  check("weapon returned", /Weapon returned/.test(await text("#task")));
  await page.keyboard.press("Digit5"); await wait(300);
  check("take 81 mm", /Holding: 81 mm/.test(await text("#task")));
  await btn("fibua");
  check("81 mm refused for FIBUA", /FIBUA needs a small arm/.test(await text("#task")));

  // Visual foundation (Phase 2b): time of day, quality tiers, performance meter, glTF loading.
  // Skipped on the legacy client, which has none of these.
  if (await page.locator("#tod").count()) {
    const sel = async (id, v) => { await page.selectOption(id, v); await page.evaluate(() => document.activeElement.blur()); await wait(500); };
    await sel("#tod", "midday");
    const noon = await page.evaluate(() => TacSim.sunElevation());
    await sel("#tod", "night");
    const night = await page.evaluate(() => TacSim.sunElevation());
    check("time of day moves the sun", noon > 55 && night < -20, `noon ${noon.toFixed(0)}°, night ${night.toFixed(0)}°`);
    await shot("08-night");
    await sel("#tod", "dawn");
    const dawn = await page.evaluate(() => TacSim.sunElevation());
    check("equatorial sunrise near 06:15", dawn > -5 && dawn < 12, `dawn ${dawn.toFixed(1)}°`);
    await sel("#tod", "morning");
    await sel("#qual", "high");
    check("quality override applied", await page.evaluate(() => TacSim.quality.tier === "high" && TacSim.renderer.shadowMap.enabled));
    await sel("#qual", "auto");
    await page.check("#perf"); await wait(1200);
    check("performance meter shows fps", /\d+ fps/.test(await text("#fps")), await text("#fps"));
    await page.uncheck("#perf");
    // Minimal glTF (one triangle) as a data URI, so the loader is tested without shipping a test file.
    const pos = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer).toString("base64");
    const gltf = { asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: "probe" }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: 36, uri: "data:application/octet-stream;base64," + pos }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }] };
    const uri = "data:model/gltf+json;base64," + Buffer.from(JSON.stringify(gltf)).toString("base64");
    const loaded = await page.evaluate(async u => { const a = await TacSim.assets.instance(u); const b = await TacSim.assets.instance(u);
      return { name: a.scene.children[0].name, distinct: a.scene !== b.scene, cached: TacSim.assets.cached.filter(x => x === u).length }; }, uri);
    check("asset manager loads glTF", loaded.name === "probe" && loaded.distinct && loaded.cached === 1, JSON.stringify(loaded));   // cached: copies of the probe URL in the cache (must be 1)
    check("loading screen hidden after load", !(await page.locator("#loading").isVisible()));
  }

  // Environments and weather (Phase 3)
  if (await page.locator("#env").count()) {
    const sel = async (id, v) => { await page.selectOption(id, v); await page.evaluate(() => document.activeElement.blur()); await wait(500); };
    const ws = await page.evaluate(() => ({ id: TacSim.world.id, ...TacSim.world.group.userData.stats }));
    check("village environment built", ws.id === "village" && ws.buildings >= 20 && ws.eucalyptus >= 100 && ws.banana >= 100,
      `${ws.buildings} buildings, ${ws.banana} banana, ${ws.eucalyptus} eucalyptus, built in ${ws.buildMs} ms`);
    check("simulated-environment label shown", /fictional location, not a real site/.test(await text("#envnote")));
    await sel("#wx", "rain");
    check("rain weather", await page.evaluate(() => TacSim.weather.rain === 1 && TacSim.scene.fog.far < 500));
    await shot("09-rain");
    await sel("#wx", "clear");
    await sel("#env", "plain");
    // Phase 3: switching unloads the previous environment (it used to be hidden and kept in memory)
    check("switch to plain ground", await page.evaluate(() => TacSim.world.id === "plain" && !TacSim.scene.getObjectByName("env-village")));
    await sel("#env", "village");
    check("switch back to village", await page.evaluate(() => TacSim.world.id === "village" && TacSim.scene.getObjectByName("env-village").visible));
  }

  // Rough frame rate (software WebGL in headless Chrome, so for comparison only)
  await btn("stand"); // not allowed with... still holding 81 mm: range works
  const fps = await page.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now();
    const f = () => { n++; performance.now() - t0 < 2000 ? requestAnimationFrame(f) : r(Math.round(n / 2)); }; requestAnimationFrame(f); }));
  check("render loop running", fps > 0, fps + " fps (headless, " + (process.env.SOFTWARE ? "software renderer" : "GPU") + ")");
} catch (e) {
  check("test script completed", false, e.message);
}

check("no page or console errors", errors.length === 0, errors.slice(0, 5).join(" | "));
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (OUT) fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ results, errors }, null, 2));
process.exit(failed ? 1 : 0);
