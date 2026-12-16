// Phase 3 browser check: the environment engine in the trainer (Explore mode, terrain following, collision,
// zones, interactions, navigation, save/restore, unloading on switch).  BASE=http://localhost:8000/ [OUT=dir]
import { chromium } from "playwright-core";

const BASE = process.env.BASE, OUT = process.env.OUT;
let passed = 0, failed = 0;
const check = (name, ok, info = "") => { ok ? passed++ : failed++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { try { localStorage.setItem("tacsim_menu_autohide", "0"); } catch (e) { /* storage blocked */ } });   // this test drives the toolbar directly
const errors = [];
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);

try {
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => window.TacSim && window.TacSim.world.env, null, { timeout: 60000 });
  await page.click("#ok"); await wait(300);
  const d = await ev(() => { const e = TacSim.world.env.describe(); return { id: e.id, zones: e.zones.map(z => z.id), colliders: e.colliders, inter: e.interactions.length, loadMs: TacSim.world.env.loadMs }; });
  check("village loaded through the engine", d.id === "village", "load " + d.loadMs + " ms");
  check("zones registered", ["range", "fibua", "danger", "trading-centre"].every(z => d.zones.includes(z)), d.zones.join(","));
  check("obstacles registered (buildings, trees, tanks)", d.colliders > 500, d.colliders + " colliders");
  check("interaction points registered", d.inter >= 3, d.inter + " points");

  await page.click('[data-a="explore"]'); await wait(500);
  check("explore works without a weapon", await ev(() => TacSim.st.mode === "explore"));
  const p0 = await ev(() => [TacSim.rig.position.x, TacSim.rig.position.z]);
  await page.keyboard.down("KeyW"); await wait(1500); await page.keyboard.up("KeyW"); await wait(300);
  const p1 = await ev(() => { const r = TacSim.rig.position; return [r.x, r.z, r.y, TacSim.world.env.height(r.x, r.z)]; });
  check("walking moves the trainee", Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 1.2, `${(p1[1] - p0[1]).toFixed(2)} m`);
  check("eye follows the ground height", Math.abs(p1[2] - p1[3]) < .3, `rig ${p1[2].toFixed(2)} ground ${p1[3].toFixed(2)}`);
  check("task panel shows surface and area", /Surface: \w+/.test(await page.innerText("#task")), (await page.innerText("#task")).split("\n")[2]);

  // collision: walk straight at a building and stay outside it
  const col = await ev(() => {
    const env = TacSim.world.env, b = env.colliders.shapes.find(s => s.tag === "building" && Math.hypot(s.x, s.z) < 150);
    TacSim.rig.position.set(b.x + (b.hw + 3) * b.c, 0, b.z - (b.hw + 3) * b.s);   // 3 m outside the building along its local x
    TacSim.st.yaw = Math.atan2(-(b.x - TacSim.rig.position.x), -(b.z - TacSim.rig.position.z));   // face the building
    return { x: b.x, z: b.z };
  });
  await page.keyboard.down("KeyW"); await wait(3000); await page.keyboard.up("KeyW"); await wait(200);
  const inside = await ev(() => TacSim.world.env.colliders.blocked(TacSim.rig.position.x, TacSim.rig.position.z, .3));
  check("walls stop the trainee (collision)", !inside, `at ${await ev(() => TacSim.rig.position.x.toFixed(1) + "," + TacSim.rig.position.z.toFixed(1))} building ${col.x.toFixed(1)},${col.z.toFixed(1)}`);

  // danger area: walking from the firing point into the range danger sector is refused
  await ev(() => { TacSim.rig.position.set(0, 0, 8.5); TacSim.st.yaw = 0; });
  await page.keyboard.down("KeyW"); await wait(2500); await page.keyboard.up("KeyW"); await wait(200);
  const z = await ev(() => TacSim.rig.position.z);
  check("range danger area cannot be entered", z > 5.9, `stopped at z = ${z.toFixed(2)}; log: ${await ev(() => TacSim.explore.log.at(-1).text)}`);

  // interaction: a water point toggles, is logged, saved and restored
  const tank = await ev(() => { const p = TacSim.world.env.describe().interactions.find(i => i.kind === "water_point"); TacSim.rig.position.set(p.x + 1.3, 0, p.z); return p; });
  await wait(600);
  check("prompt appears near an interaction point", !(await page.locator("#usePrompt").isHidden()), await page.innerText("#usePrompt").catch(() => ""));
  await page.keyboard.press("KeyE"); await wait(200);
  const st1 = await ev(id => TacSim.world.env.state.interactions[id], tank.id);
  check("E uses it (tap opened)", st1 === "open", st1);
  const saved = await ev(() => JSON.stringify(TacSim.world.env.save()));
  await page.keyboard.press("KeyE"); await wait(200);
  await ev(s => TacSim.world.env.restore(JSON.parse(s)), saved);
  check("save and restore", await ev(id => TacSim.world.env.state.interactions[id], tank.id) === "open");
  check("interaction logged", await ev(() => TacSim.explore.log.some(l => l.type === "interaction")));
  if (OUT) await page.screenshot({ path: OUT + "/phase3-explore-water-point.png" });

  // navigation around obstacles
  const nav = await ev(() => { const env = TacSim.world.env, t0 = performance.now(), p = env.findPath(0, 46, -75, 50); return { n: p ? p.length : 0, ms: Math.round(performance.now() - t0), build: env.nav.buildMs, ok: p ? p.every(([x, z]) => !env.colliders.blocked(x, z, .3)) : false }; });
  check("path found from the training area to the trading centre", nav.n >= 2 && nav.ok, `${nav.n} points, grid built in ${nav.build} ms, total ${nav.ms} ms`);

  // switching unloads: GPU memory returns to the same level after village -> plain -> village
  const mem = () => ev(() => ({ g: TacSim.renderer.info.memory.geometries, t: TacSim.renderer.info.memory.textures, children: TacSim.scene.children.length }));
  await wait(300); const m1 = await mem();
  await page.selectOption("#env", "plain"); await wait(1500);
  const m2 = await mem();
  check("switching to the plain ground unloads the village", m2.g < m1.g && await ev(() => !TacSim.scene.getObjectByName("env-village")), `geometries ${m1.g} -> ${m2.g} (the village is merged into few, large geometries)`);
  await page.selectOption("#env", "village"); await wait(4000);
  const m3 = await mem();
  check("back to the village: no growth (resources freed)", m3.g <= m1.g + 5 && m3.t <= m1.t + 2 && m3.children === m1.children, `geometries ${m1.g}/${m3.g}, textures ${m1.t}/${m3.t}, scene children ${m1.children}/${m3.children}`);
  check("explore restarted in the new environment", await ev(() => TacSim.st.mode === "explore" && Math.abs(TacSim.rig.position.z - 46) < 3));
  if (OUT) await page.screenshot({ path: OUT + "/phase3-explore.png" });
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  failed++; console.log("FAIL " + e.message.split("\n")[0]);
} finally { await browser.close(); }
console.log(`${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
