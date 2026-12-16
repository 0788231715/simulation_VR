// Phase 5 browser check: the environmental simulation changes the simulation, not only the picture.
//   BASE=http://localhost:8000/ [OUT=dir for screenshots] node tests/conditions.mjs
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
const load = async id => { await ev(id => TacSim.loadEnvironment(id), id); await page.waitForFunction(id => TacSim.world.id === id && !TacSim.envLoading(), id, { timeout: 60000 }); await wait(400); };
const shot = async name => { if (OUT) { await page.addStyleTag({ content: "#ui{opacity:.0}" }); await wait(300); await page.screenshot({ path: `${OUT}/phase5-${name}.png` }); await ev(() => document.querySelectorAll("style").forEach(s => { if (s.textContent.includes("#ui{opacity")) s.remove(); })); } };

try {
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => window.TacSim && window.TacSim.world.env, null, { timeout: 60000 });
  await page.click("#ok"); await wait(300);
  await page.selectOption("#qual", "low");
  check("village: no night-light pool (Phase 0 scenes unchanged)", await ev(() => TacSim.nightLightState().pool === 0));

  // ---- jungle: storm -> wet ground, mud, rising stream, flooding, slower walking, blocked banks
  await load("jungle");
  await page.click('[data-a="explore"]'); await wait(500);
  const before = await ev(() => {
    const env = TacSim.world.env, c = TacSim.conditions, s = env.waters.get("stream");
    // a point on the stream bank just above the normal water line
    const bank = env.describe().water[0].shape.pts[3];
    return { level: s.level, pace: c.pace(env, 20, -36), bankWalk: env.walkable(bank[0], bank[1]), bank, surface: env.surface(20, -36) };
  });
  await ev(() => { TacSim.conditions.change("storm", 5); TacSim.conditions.fastForward(3900); });
  const after = await ev(([bx, bz]) => {
    const env = TacSim.world.env, c = TacSim.conditions, st = c.state();
    return { level: env.waters.get("stream").level, simLevel: st.water.stream.level, wet: st.ground.wetness, mud: st.ground.mud, rain: st.weather.rain, flood: st.flood,
      pace: c.pace(env, 20, -36), bankWalk: env.walkable(bx, bz), events: c.history.map(h => h.type), wetUniform: TacSim.terrainWet?.value, vis: st.visibility, text: c.describe(), id: TacSim.weather.id };
  }, before.bank);
  check("storm reaches full strength", after.rain === 28 && after.id === "storm", `${after.rain} mm/h, visual ${after.id}`);
  check("ground becomes wet and muddy", after.wet > .9 && after.mud > .9, `wetness ${after.wet.toFixed(2)}, mud ${after.mud.toFixed(2)}`);
  check("stream rises in the 3D scene and floods its banks", after.level > 1.5 && Math.abs(after.level - after.simLevel) < .02 && after.flood.includes("stream"), `${before.level.toFixed(2)} -> ${after.level.toFixed(2)} m`);
  check("flooded bank can no longer be walked", before.bankWalk === true && after.bankWalk === false);
  check("mud slows walking on the path", after.pace < before.pace * .75, `${before.surface}: pace ${before.pace} -> ${after.pace}`);
  check("events recorded: rain, wet ground, flooding", ["rain_started", "ground_wet", "flooding"].every(t => after.events.includes(t)), after.events.join(","));
  check("conditions readout", /°C · wind \d+ m\/s .* rain 28 mm\/h .* Valley stream \+\d/.test(after.text), after.text);
  const gauge = await ev(() => TacSim.world.env.interact("stream-gauge").message);
  check("stream gauge reports the risen level", /Stream level 1\.\d\d m/.test(gauge), gauge);
  await ev(() => { TacSim.rig.position.set(-5, 0, 18); TacSim.st.yaw = -2.4; TacSim.st.pitch = -.15; }); await wait(800); await shot("jungle-flood");
  await ev(() => { TacSim.conditions.select("clear"); TacSim.conditions.fastForward(8 * 3600); });
  const rec = await ev(() => { const st = TacSim.conditions.state(); return { level: TacSim.world.env.waters.get("stream").level, ev: TacSim.conditions.history.map(h => h.type) }; });
  check("after the rain the stream falls back and the flood recedes", rec.level < .6 && rec.ev.includes("flood_receded"), `${rec.level.toFixed(2)} m`);

  // ---- gradual change and save/restore
  await ev(() => TacSim.conditions.change("rain", 10)); await ev(() => TacSim.conditions.fastForward(300));
  const mid = await ev(() => ({ id: TacSim.weather.id, fog: TacSim.scene.fog.far, st: TacSim.conditions.state().weather }));
  check("weather changes gradually (half way after 5 of 10 minutes)", mid.id === "clear>rain" && mid.st.t > .45 && mid.st.t < .55, `${mid.id}, t ${mid.st.t.toFixed(2)}, fog ${Math.round(mid.fog)} m`);
  const saved = await ev(() => { TacSim.conditions.autosave(); return TacSim.conditions.state(); });
  await ev(() => TacSim.conditions.fastForward(4000));
  const restored = await ev(() => { TacSim.conditions.restore(); return TacSim.conditions.state(); });
  check("saved conditions restore exactly", JSON.stringify(saved) === JSON.stringify(restored));

  // ---- live clock at 10 min per second
  await page.selectOption("#tod", "morning"); await page.selectOption("#tspeed", "600"); await page.selectOption("#tod", "live");
  const h0 = await ev(() => TacSim.conditions.state().clock.hours); await wait(3000);
  const h1 = await ev(() => TacSim.conditions.state().clock.hours);
  check("live clock runs at the chosen speed", h1 - h0 > .3 && h1 - h0 < .7, `${((h1 - h0) * 60).toFixed(0)} simulated minutes in 3 s`);
  await page.selectOption("#tod", "morning"); await page.selectOption("#tspeed", "60");

  // ---- urban at night: real lights
  await load("urban");
  await page.selectOption("#wx", "clear"); await page.selectOption("#tod", "night"); await wait(1200);
  await page.click('[data-a="explore"]'); await wait(800);
  const night = await ev(() => ({ ...TacSim.nightLightState(), emissive: TacSim.scene.getObjectByName("env-urban") ? 1 : 0 }));
  check("night: pool of point lights placed at the nearest lamps", night.pool >= 4 && night.lit === night.pool && night.lamps > 100, `${night.lit}/${night.pool} lit of ${night.lamps} lamps`);
  const draws = await ev(async () => { let c = 0, t = 0; const info = TacSim.renderer.info.render; for (let k = 0; k < 8; k++) { TacSim.st.yaw = k * .785; for (let f = 0; f < 4; f++) { await new Promise(r => requestAnimationFrame(r)); c = Math.max(c, info.calls); t = Math.max(t, info.triangles); } } return { c, t }; });
  check("urban at night within the draw-call and triangle budget", draws.c <= 250 && draws.t <= 500000, `${draws.c} draws, ${Math.round(draws.t / 1000)}k tris`);
  await ev(() => { TacSim.rig.position.set(-20, 0, 7); TacSim.st.yaw = 1.57; TacSim.st.pitch = 0; }); await wait(1200); await shot("urban-night");
  const darkPace = await ev(() => { const env = TacSim.world.env; return [TacSim.conditions.pace(env, -20, 7), TacSim.conditions.pace(env, -40, -40)]; });
  check("dark, unlit ground is slower than ground under a streetlight", darkPace[1] < darkPace[0], darkPace.join(" vs "));
  await page.selectOption("#tod", "morning"); await wait(600);
  check("day: lights off", await ev(() => TacSim.nightLightState().lit === 0));

  // ---- desert dust
  await load("desert");
  await page.click('[data-a="explore"]'); await wait(400);
  await page.selectOption("#wx", "dust"); await wait(600);
  const dust = await ev(() => ({ vis: TacSim.conditions.state().visibility, fog: TacSim.scene.fog.far, c: TacSim.scene.fog.color.getHexString() }));
  check("dust haze lowers visibility and colours the haze", dust.vis < 1000 && dust.fog < 300, `${dust.vis} m, fog to ${Math.round(dust.fog)} m, haze #${dust.c}`);
  await ev(() => { TacSim.st.yaw = 2.4; }); await wait(800); await shot("desert-dust");
  await ev(() => { TacSim.conditions.change("storm", 2); TacSim.conditions.fastForward(1800); });
  const wadi = await ev(() => ({ level: TacSim.world.env.waters.get("wadi").level, ev: TacSim.conditions.history.map(h => h.type) }));
  check("a desert storm sends water down the dry riverbed", wadi.level > -2.4, `wadi level ${wadi.level.toFixed(2)} m`);
  await page.selectOption("#wx", "clear");
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) { check("run completed", false, e.message); }
await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
