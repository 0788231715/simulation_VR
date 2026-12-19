// The 3D operations (integration gaps 1, 3 and 5): one definition per exercise, each covering one or more entries of
// the operations catalogue (master specification Part B §1; codes OP-A1 ... OP-H10). Everything is fictional and at
// a general, publicly known training level: what to do and in what order, not official procedures. Placeholder
// standards (time limits, thresholds) are marked as such in the after-action review.
import { defineOp, OPS } from "./runtime.js";
import { work, stock, choice, escort, reach, need } from "./tasks.js";

const A = "A. Field and environmental training", B = "B. Peace support and humanitarian operations", C = "C. Emergency and disaster response",
  D = "D. Military engineering", E = "E. Medical operations", F = "F. Logistics and sustainment", G = "G. Communications and command systems", H = "H. Training and readiness";
const NAMES = ["Amani", "Baraka", "Chiku", "Dalia", "Eno", "Femi", "Gita", "Hasani", "Ines", "Jomo", "Kesi", "Lado", "Mira", "Nuru", "Oren", "Pili", "Rafi", "Sana", "Tumi", "Wema", "Yara", "Zawadi"];
const who = (k, i) => NAMES[(i * 7 + Math.floor(k.rnd() * 22)) % NAMES.length];
const centre = pts => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

// ============================================================ A. Field and environmental training
defineOp({
  id: "navigation", category: A, title: "Navigation and terrain awareness", codes: ["OP-A10", "OP-A8", "TR-M"], minutes: 25,
  envs: ["mountain", "jungle", "savannah", "agricultural", "wetland"],
  briefing: ["Find four checkpoints in order using the bearing and distance given for each.", "Report your position by radio at the last checkpoint.", "Choose night under Time for the night-navigation version."],
  safety: ["Keep out of deep water and off steep slopes.", "Stay within the training area."],
  lessons: ["Check the bearing with the map arrow before every leg.", "Pace counting: about 1.5 m per double pace on flat ground, fewer on slopes.", "Terrain features (streams, ridges) are handrails between checkpoints."],
  setup(k) {
    const pts = [];
    let from = [k.start.x, k.start.z];
    for (let i = 0; i < 4; i++) { const p = need(k.walkSpot({ near: from, minR: 50, maxR: 120, avoid: pts, spacing: 40 }), "checkpoint " + (i + 1)); pts.push(p); from = p; }
    k.obj("cps", "Reach the four checkpoints in order", { need: 4, weight: 3 });
    k.obj("report", "Send a location report from the last checkpoint", { weight: 1 });
    let next = 0, prev = [k.start.x, k.start.z];
    const bearing = (a, b) => Math.round(((Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI) + 360) % 360);
    const brief = () => { if (next >= 4) return; const p = pts[next]; k.hint("Checkpoint " + (next + 1) + ": bearing " + String(bearing(prev, p)).padStart(3, "0") + "°, " + Math.round(Math.hypot(p[0] - prev[0], p[1] - prev[1])) + " m from " + (next ? "checkpoint " + next : "the start") + "."); };
    pts.forEach((p, i) => {
      k.prop(k.props.flag("orange"), p[0], p[1]);
      k.point({ label: "Checkpoint " + (i + 1), x: p[0], z: p[1], r: 2.5, prompt: "Record the checkpoint code", use: () => {
        if (i !== next) return i < next ? "Already recorded." : "This is checkpoint " + (i + 1) + ": find checkpoint " + (next + 1) + " first.";
        next++; prev = p; k.tick("cps"); brief();
        return "Code recorded: CP" + (i + 1) + "-" + (100 + Math.floor(k.rnd() * 900)) + "." + (next === 4 ? " Send a location report (R, 2)." : "");
      } });
    });
    brief();
    k.onComms((type, d) => { if (type === "delivered" && d.key === "locstat" && next === 4) k.tick("report"); });
  },
});

defineOp({
  id: "storm", category: A, title: "Extreme weather: secure the position", codes: ["OP-A9", "OP-H8", "OP-H6"], minutes: 15,
  envs: ["savannah", "camp", "agricultural", "village"],
  briefing: ["A severe storm is forecast within minutes.", "Secure the tents, clear the drains, move stores off low ground and shelter the squad."],
  safety: ["Stay away from tall isolated trees and masts in lightning.", "Do not cross fast-flowing water."],
  lessons: ["Prepare before the storm: tie-downs and drainage take longer than expected.", "Account for everyone after the storm passes."],
  setup(k) {
    k.setWeather("overcast");
    k.after(60, () => { k.setWeather("storm"); k.say("Control", "Storm arriving now. Finish securing and take shelter."); });
    const spots = k.flatSpots(7, { near: k.base, minR: 10, maxR: 60, r: 2.5, spacing: 9 });
    need(spots.length >= 7 ? spots : null, "the storm tasks");
    k.obj("tents", "Tie down the three tents", { need: 3, weight: 2 });
    k.obj("drains", "Clear the two blocked drains", { need: 2 });
    k.obj("stores", "Move the stores off low ground", { need: 1 });
    k.obj("shelter", "Shelter with the squad (regroup at the shelter)", { weight: 1 });
    k.obj("count", "Account for everyone (radio situation report)", { weight: 1 });
    for (let i = 0; i < 3; i++) { const [x, z] = spots[i]; k.prop(k.props.tent(5, 6), x, z, { yaw: k.rnd() * 3 }).userData.build(1); work(k, { label: "Tent " + (i + 1), x: x + 3.2, z, prompt: "Tighten the guy ropes and pegs", steps: 3, obj: "tents" }); }
    for (let i = 0; i < 2; i++) { const [x, z] = spots[3 + i]; k.prop(k.props.debris(1.2, k.rnd), x, z); work(k, { label: "Blocked drain " + (i + 1), x, z: z + 1.6, prompt: "Clear the drain of mud and leaves", steps: 2, obj: "drains" }); }
    const [sx, sz] = spots[5]; const cr = k.prop(k.props.crates(6, k.rnd), sx, sz);
    const low = k.low({ near: k.base, minR: 5, maxR: 40 }) || spots[5];
    work(k, { label: "Stores on low ground", x: sx, z: sz + 1.2, prompt: "Move the crates to higher ground", steps: 3, obj: "stores", progress: f => cr.userData.left(Math.round(6 * (1 - f))) });
    const [hx, hz] = spots[6]; k.prop(k.props.tent(6, 8, "blueTarp"), hx, hz).userData.build(1); k.mark(hx, hz, { label: "Shelter", color: "#9ec8ff" });
    k.every(() => { if (!k.isDone("shelter") && k.dist(hx, hz) < 6 && k.squadNear(hx, hz, 10) >= 3) k.tick("shelter"); });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && k.isDone("shelter")) k.tick("count"); });
    void low;
  },
});

// ============================================================ C. Emergency and disaster response
defineOp({
  id: "flood", category: C, title: "Flood response and evacuation", codes: ["OP-C1", "OP-B5", "OP-C6", "OP-C8"], minutes: 25,
  envs: ["wetland", "agricultural", "village", "savannah"],
  briefing: ["River water is rising over the low ground.", "Check the marked houses, guide stranded residents to the assembly point on high ground, take a roll call and report."],
  safety: ["Never walk into moving water deeper than your knees (about 0.5 m).", "Turn around, don't drown: use another route."],
  lessons: ["Evacuate the most vulnerable first.", "A roll call at the assembly point is how you know nobody is missing.", "Report numbers by radio as soon as they are known."],
  setup(k) {
    const low = need(k.low({ near: k.start, minR: 25, maxR: 140 }), "the flooded area");
    const lv = k.env.height(...low);
    const w = k.flood({ x: low[0], z: low[1], r: 55, level: lv - .3 });
    let level = lv - .3; const top = lv + 1.1;
    k.every(dt => { if (level < top) { level += dt * .006; k.setLevel(w, level); } });
    const high = need(k.high({ near: k.start, minR: 15, maxR: 110 }), "the assembly point");
    k.prop(k.props.sign("green"), high[0], high[1]); k.mark(high[0], high[1], { label: "Assembly", color: "#3fbf55" });
    const people = k.walkSpots(5, { near: low, minR: 15, maxR: 55, spacing: 10 });
    need(people.length >= 4 ? people : null, "the stranded residents");
    k.obj("evac", "Guide the stranded residents to the assembly point", { need: people.length, weight: 3 });
    k.obj("houses", "Check and mark the three houses", { need: 3 });
    k.obj("roll", "Roll call at the assembly point", { weight: 1 });
    k.obj("shelter", "Put up the emergency shelter", { weight: 1 });
    k.obj("report", "Send a situation report with the numbers", { weight: 1 });
    const labels = ["Elderly resident", "Parent with a child", "Resident", "Resident with a walking stick", "Resident"];
    people.forEach((p, i) => escort(k, { x: p[0], z: p[1], name: who(k, i), label: labels[i], dest: high, destLabel: "the assembly point", obj: "evac" }));
    const houses = k.walkSpots(3, { near: low, minR: 8, maxR: 50, spacing: 14, avoid: people });
    houses.forEach((h, i) => { k.prop(k.props.stake("orange"), h[0], h[1]); work(k, { label: "House " + (i + 1), x: h[0], z: h[1], prompt: "Check the house and mark it (searched, nobody inside)", obj: "houses" }); });
    const roll = k.point({ label: "Assembly point board", x: high[0] + 1.5, z: high[1], prompt: "Take the roll call", use: () => {
      const n = k.count("evac");
      if (n < people.length) return "Roll call: " + n + " of " + people.length + " present. Still missing: " + (people.length - n) + ".";
      if (!k.isDone("roll")) k.tick("roll"); return "Roll call: all " + people.length + " present.";
    } });
    void roll;
    const sp = k.walkSpot({ near: high, minR: 5, maxR: 14 }) || [high[0] + 6, high[1]];
    const t = k.prop(k.props.tent(5, 6, "blueTarp"), sp[0], sp[1]); t.userData.build(0);
    work(k, { label: "Emergency shelter", x: sp[0] + 3, z: sp[1], prompt: "Put up the shelter", steps: 4, obj: "shelter", progress: f => t.userData.build(f) });
    k.every(() => { const d = k.env.waterDepth(k.me().x, k.me().z); if (d > .55) k.breach("You walked into flood water deeper than knee height. Use another route."); });
    k.onComms((tp, d) => { if (tp === "delivered" && d.key === "sitrep" && k.isDone("roll")) k.tick("report"); });
  },
});

defineOp({
  id: "landslide", category: C, title: "Landslide response and road clearance", codes: ["OP-C2", "OP-C5", "OP-D2", "OP-C8"], minutes: 25,
  envs: ["mountain", "village", "agricultural"],
  briefing: ["A landslide has blocked the road and two people are missing near it.", "Cordon the unstable slope, search the marked grid, clear the debris and reopen the road."],
  safety: ["Cordon the slope before anyone works on it.", "Watch for movement: a second slide can follow the first."],
  lessons: ["Search systematically: every grid point, calling and listening.", "Clear only after the casualties are found and the slope is watched."],
  setup(k) {
    const r = need(k.road({ near: k.start, minR: 25, maxR: 180 }), "a road for the landslide");
    const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw), sx = -fz, sz = fx;   // along and across the road
    k.obj("cordon", "Cordon the unstable slope (three cones)", { need: 3 });
    k.obj("search", "Search the grid points", { need: 6, weight: 2 });
    k.obj("found", "Find both missing people and hand them to the medic", { need: 2, weight: 3 });
    k.obj("clear", "Clear the three debris piles off the road", { need: 3, weight: 2 });
    k.obj("report", "Report the road open", { weight: 1 });
    const piles = [-6, 0, 6].map(o => [r.x + fx * o, r.z + fz * o]);
    piles.forEach(([x, z], i) => {
      const d = k.prop(k.props.debris(3.4, k.rnd), x, z), s = k.block(x, z, 6, 4, r.yaw);
      work(k, { label: "Debris pile " + (i + 1), x: x + sx * 3.5, z: z + sz * 3.5, prompt: "Clear the debris (shovel and wheelbarrow)", steps: 4, obj: "clear",
        before: () => k.count("cordon") < 3 ? "Cordon the slope first: it is not safe to work under it yet." : null,
        progress: f => { d.scale.set(1 - f * .85, 1 - f * .9, 1 - f * .85); }, done: () => { k.unblock(s); return "Pile cleared: the road is passable here."; } });
    });
    [[-12, 9], [0, 12], [12, 9]].forEach(([o, c], i) => { const x = r.x + fx * o + sx * c, z = r.z + fz * o + sz * c; const cn = k.props.cone(); let placed = false;
      k.point({ label: "Cordon point " + (i + 1), x, z, prompt: "Place a cone and tape", use: p => { if (placed) return "Already placed."; placed = true; k.prop(cn, x, z); k.unpoint(p); k.tick("cordon"); return "Cordon point placed."; } }); k.mark(x, z, { label: "", color: "#ff9f43", beacon: false }); });
    const grid = []; for (let i = 0; i < 6; i++) grid.push([r.x + fx * ((i % 3) - 1) * 7 + sx * (6 + Math.floor(i / 3) * 6), r.z + fz * ((i % 3) - 1) * 7 + sz * (6 + Math.floor(i / 3) * 6)]);
    const hidden = [1, 4];
    grid.forEach(([x, z], i) => {
      k.prop(k.props.stake("yellow"), x, z);
      work(k, { label: "Search point " + (i + 1), x, z, prompt: "Call out, listen and probe", obj: "search", color: "#ffd54f",
        done: () => {
          if (!hidden.includes(i)) return "Nothing here. Mark it searched.";
          k.say("Rescuer", "Voice heard at search point " + (i + 1) + "!");
          const c = k.casualty(x + 1, z);
          k.every(() => { if (c && !c.counted && (c.treated || c.evacuated)) { c.counted = true; k.tick("found"); } });
          return "Someone is trapped here: free them carefully. The medic is on the way.";
        } });
    });
    k.after(240, () => { k.say("Slope watcher", "Movement on the slope! Everyone back behind the cordon."); k.every(() => { if (k.count("cordon") < 3 && k.dist(r.x + sx * 10, r.z + sz * 10) < 8) k.breach("Working under the slope without a cordon after a movement warning."); }); });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && k.isDone("clear")) k.tick("report"); });
  },
});

defineOp({
  id: "earthquake", category: C, title: "Earthquake: collapsed structure search and rescue", codes: ["OP-C3", "OP-C5", "OP-C8", "OP-D6"], minutes: 25,
  envs: ["urban", "village", "camp"],
  briefing: ["An earthquake has damaged two buildings.", "Assess each structure, search the voids, rescue the trapped person and report the damage."],
  safety: ["Do not enter a building marked unsafe.", "Expect aftershocks: keep an exit route."],
  lessons: ["Assess before entering: cracks, leaning walls and sagging floors mean danger.", "Shore (support) before lifting."],
  setup(k) {
    const sites = need(k.flatSpots(2, { near: k.start, minR: 20, maxR: 90, r: 5, spacing: 25 }), "the damaged buildings");
    need(sites.length === 2 ? sites : null, "two damaged buildings");
    k.obj("assess", "Assess both structures correctly", { need: 2, weight: 2 });
    k.obj("voids", "Search the voids", { need: 4, weight: 1 });
    k.obj("rescue", "Shore, lift and rescue the trapped person", { weight: 3 });
    k.obj("evac", "Evacuate the casualty to the aid post", { weight: 2 });
    k.obj("report", "Send the damage report", { weight: 1 });
    const desc = ["Walls standing, small cracks in the plaster, roof intact.", "Ground floor collapsed, upper floor resting on rubble, wall leaning outwards."];
    sites.forEach(([x, z], i) => {
      if (i === 1) { k.prop(k.props.rubble(9, 8, k.rnd), x, z, { collide: 3.5, tag: "rubble" }); }
      else { k.prop(k.props.rubble(5, 4, k.rnd), x, z, { collide: 2, tag: "rubble" }); }
      choice(k, { label: "Building " + (i + 1) + " assessment", x: x - 6, z, prompt: desc[i] + " Mark it", options: ["Safe to enter", "Restricted entry", "Unsafe: no entry"], correct: i ? 2 : [0, 1], obj: "assess",
        explain: i ? "A collapsed floor and a leaning wall: no entry, search from outside only." : "Light damage: enter with care." });
    });
    const [bx, bz] = sites[1];
    [[4, 3], [-4, 3], [4, -3], [-4, -3]].forEach(([dx, dz], i) => work(k, { label: "Void " + (i + 1), x: bx + dx * 1.4, z: bz + dz * 1.4, prompt: "Call, listen and look into the void", obj: "voids", color: "#ffd54f",
      done: () => i === 2 ? (k.say("Rescuer", "Tapping heard from void 3!"), "A trapped person answers from void 3.") : "No response." }));
    const v = [bx + 5.6, bz - 4.2];
    work(k, { label: "Trapped person (void 3)", x: v[0], z: v[1], prompt: "Shore the slab, then lift and free the person", steps: 3, obj: "rescue", mark: false,
      before: () => k.count("voids") < 3 ? "Search the voids first to locate them exactly." : null,
      stepText: (c) => ["Timber shoring placed under the slab.", "Slab lifted a little with the jack, shoring raised."][c - 1],
      done: () => { const c = k.casualty(v[0] + 1.5, v[1]); k.every(() => { if (c && !c.done && !k.fleet.casualties.includes(c)) { c.done = true; k.tick("evac"); } }); return "Person freed. Treat and evacuate them (ambulance or medevac to the aid post)."; } });
    k.after(300, () => k.say("Control", "Aftershock! Keep clear of building 2."));
    k.every(() => { if (k.dist(bx, bz) < 3) k.breach("You entered the collapsed building's footprint."); });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && k.isDone("assess")) k.tick("report"); });
  },
});

defineOp({
  id: "fire", category: C, title: "Fire emergency response", codes: ["OP-C4", "OP-H6"], minutes: 15,
  envs: ["village", "urban", "camp", "savannah"],
  briefing: ["A store building is on fire and people are inside the area.", "Raise the alarm, evacuate, cordon, then fight the fire with water from the water point."],
  safety: ["People first, property second.", "Never go into smoke; stay upwind and keep a way out.", "Keep 3 m from the flames without a beater or water."],
  lessons: ["Alarm, evacuate, cordon, then fight: in that order.", "A small fire grows fast: early action matters."],
  setup(k) {
    const f = need(k.flatSpot({ near: k.start, minR: 20, maxR: 70, r: 4 }), "the fire");
    const fireObj = k.prop(k.props.fire(3.5, k.rnd), f[0], f[1], { collide: 2.2, tag: "fire" });
    let I = .6; fireObj.userData.setIntensity(I);
    const water = need(k.walkSpot({ near: f, minR: 18, maxR: 45 }), "the water point");
    k.prop(k.props.waterTank(), water[0], water[1], { collide: 1.1, tag: "tank" });
    k.obj("alarm", "Raise the alarm (radio situation report)", { weight: 1 });
    k.obj("evac", "Evacuate the three people to the assembly point", { need: 3, weight: 3 });
    k.obj("cordon", "Cordon the area (three points)", { need: 3 });
    k.obj("out", "Put the fire out", { weight: 3 });
    const asm = k.walkSpot({ near: f, minR: 30, maxR: 60 }) || water;
    k.prop(k.props.sign("green"), asm[0], asm[1]); k.mark(asm[0], asm[1], { label: "Assembly", color: "#3fbf55" });
    k.walkSpots(3, { near: f, minR: 5, maxR: 14, spacing: 4 }).forEach((p, i) => escort(k, { x: p[0], z: p[1], name: who(k, i), label: "Store worker", dest: asm, destLabel: "the assembly point", obj: "evac", ask: "Lead out of the fire area" }));
    [0, 2.1, 4.2].forEach((a, i) => { const x = f[0] + Math.cos(a) * 11, z = f[1] + Math.sin(a) * 11; let done = false;
      k.point({ label: "Cordon point " + (i + 1), x, z, prompt: "Place a cone and tape", use: p => { if (done) return ""; done = true; k.prop(k.props.cone(), x, z); k.unpoint(p); k.tick("cordon"); return "Cordon point placed."; } }); });
    stock(k, { label: "Water point", x: water[0], z: water[1] + 1.4, item: "water", itemLabel: "buckets of water", mark: true });
    k.point({ label: "The fire", x: f[0], z: f[1] + 3, r: 2, prompt: "Throw water on the base of the flames", use: () => {
      if (k.isDone("out")) return "The fire is out. Keep watching for flare-ups.";
      if (k.count("evac") < 3) k.breach("Fighting the fire before everyone was evacuated.");
      if (!k.carry || k.carry.id !== "water") return "You need water from the water point.";
      k.carry = null; I = Math.max(0, I - .2); fireObj.userData.setIntensity(I);
      if (I <= .01) { k.tick("out"); return "The fire is out. Steam and smoke only."; }
      return "The flames are smaller (" + Math.round(I * 100) + "%). More water.";
    } });
    k.every(dt => { if (!k.isDone("out")) { I = Math.min(1, I + dt * .0025); fireObj.userData.setIntensity(I); } fireObj.userData.tick(dt);
      if (k.dist(f[0], f[1]) < 3 && !(k.carry && k.carry.id === "water")) k.breach("Too close to the flames without water or a beater."); });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep") k.tick("alarm"); });
  },
});

defineOp({
  id: "search", category: C, title: "Missing person search", codes: ["OP-C7", "OP-C5", "OP-A10"], minutes: 25,
  envs: ["jungle", "mountain", "savannah", "wetland", "agricultural"],
  briefing: ["A resident has been missing since morning, last seen near the start point.", "Search the four sectors, follow the clues, give first aid and request evacuation."],
  safety: ["Keep in radio contact; report each sector searched.", "Do not search alone in water or on cliffs."],
  lessons: ["Search the most likely areas first: paths, water, shelter.", "Clues narrow the search: report each one."],
  setup(k) {
    const lost = need(k.walkSpot({ near: k.start, minR: 90, maxR: 190, road: false }), "the missing person");
    const sectors = [0, 1, 2, 3].map(i => { const a = i * Math.PI / 2 + Math.PI / 4; return [k.start.x + Math.cos(a) * 110, k.start.z + Math.sin(a) * 110]; });
    const s = sectors.reduce((b, p, i) => Math.hypot(p[0] - lost[0], p[1] - lost[1]) < Math.hypot(sectors[b][0] - lost[0], sectors[b][1] - lost[1]) ? i : b, 0);
    sectors.forEach(([x, z], i) => k.mark(x, z, { label: "S" + (i + 1), color: "#9ec8ff", beacon: false, r: 75 }));
    k.obj("clues", "Find the clues", { need: 2, weight: 1 });
    k.obj("found", "Find the missing person", { weight: 3 });
    k.obj("aid", "Give first aid", { weight: 2 });
    k.obj("casevac", "Request casualty evacuation by radio", { weight: 1 });
    k.obj("evac", "Evacuate them to the aid post", { weight: 2 });
    k.hint("Start with the sectors along paths and water. Use G to send the squad to search with you.");
    [[.35, "cap"], [.7, "bag"]].forEach(([t, kind], i) => {
      const x = k.start.x + (lost[0] - k.start.x) * t + (k.rnd() - .5) * 20, z = k.start.z + (lost[1] - k.start.z) * t + (k.rnd() - .5) * 20;
      const p = k.env.walkable(x, z) ? [x, z] : (k.walkSpot({ near: [x, z], minR: 0, maxR: 15 }) || [x, z]);
      k.prop(k.props.clue(kind), p[0], p[1]);
      reach(k, { x: p[0], z: p[1], r: 5, fn: () => { k.tick("clues"); k.say("You", "Clue found: a " + kind + "."); k.log("Clue " + (i + 1) + " (" + kind + ") found; it points towards sector S" + (s + 1)); k.hint("The clue points towards sector S" + (s + 1) + "."); } });
    });
    const person = k.person({ x: lost[0], z: lost[1], name: who(k, 3), label: "Missing resident", shirt: 0xd35d8a });
    reach(k, { x: lost[0], z: lost[1], r: 7, fn: () => {
      k.tick("found"); k.say("You", "Missing person found, conscious, injured ankle.");
      work(k, { label: person.name + " (injured)", x: person.x + 1, z: person.z, prompt: "First aid: check breathing, support the ankle, keep warm", steps: 2, obj: "aid",
        done: () => { person.remove(); const c = k.casualty(lost[0], lost[1]); c.treated = true; k.every(() => { if (!c.done && !k.fleet.casualties.includes(c)) { c.done = true; k.tick("evac"); } }); return "First aid given. Request casualty evacuation (R, 4)."; } });
    } });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "casevac" && k.isDone("found")) k.tick("casevac"); });
  },
});

defineOp({
  id: "assessment", category: C, title: "Disaster assessment and reporting", codes: ["OP-C8", "OP-D6"], minutes: 20,
  envs: ["village", "agricultural", "urban", "wetland"],
  briefing: ["After a storm, assess five sites and rate each one.", "Send the assessment report when all five are rated."],
  safety: ["Assess from a safe distance first.", "Do not cross a damaged bridge to assess it."],
  lessons: ["Rate what you see, not what you expect.", "Priorities: life safety, access, water, shelter."],
  setup(k) {
    const sites = k.walkSpots(5, { near: k.start, minR: 25, maxR: 130, spacing: 25 });
    need(sites.length === 5 ? sites : null, "five assessment sites");
    const S = [
      ["Footbridge", "Supports cracked, deck sagging in the middle.", 2], ["Road culvert", "Water flowing over the road, edge eroded on one side.", 1],
      ["Health post", "Roof sheets lifted at one corner, walls sound.", 1], ["Water point", "Pump works, apron clean, water clear.", 0], ["School block", "Gable wall cracked through and leaning outwards.", 2],
    ];
    k.obj("rated", "Rate the five sites correctly", { need: 5, weight: 3 });
    k.obj("visited", "Visit every site", { need: 5, weight: 1 });
    k.obj("report", "Send the assessment report", { weight: 1 });
    sites.forEach(([x, z], i) => {
      k.prop(i === 0 || i === 4 ? k.props.rubble(3, 2.5, k.rnd) : k.props.stake("orange"), x, z, { collide: i === 0 || i === 4 ? 1.2 : 0 });
      reach(k, { x, z, r: 6, fn: () => k.tick("visited") });
      choice(k, { label: S[i][0], x: x + 2.2, z, prompt: S[i][1] + " Rate it", options: ["Usable", "Usable with repairs or limits", "Not usable"], correct: S[i][2], obj: "rated" });
    });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && k.count("visited") >= 5) k.tick("report"); });
  },
});

// ============================================================ B. Peace support and humanitarian operations
defineOp({
  id: "distribution", category: B, title: "Humanitarian aid distribution", codes: ["OP-B3", "OP-B7", "OP-B8", "OP-F1", "OP-F2"], minutes: 25,
  envs: ["village", "agricultural", "savannah", "camp"],
  briefing: ["Set up the distribution site, register each household and hand out food and water.", "Serve people with priority needs first (elderly, pregnant, disabled)."],
  safety: ["Keep the queue orderly and calm: explain what is happening.", "Never take sides; treat everyone with respect."],
  lessons: ["Registration prevents double collection and missed households.", "Priority for the most vulnerable is a core humanitarian principle."],
  setup(k) {
    const site = need(k.flatSpot({ near: k.start, minR: 15, maxR: 80, r: 6 }), "the distribution site");
    const [x, z] = site;
    k.obj("setup", "Set up the registration desk, two tables and the queue", { need: 3 });
    k.obj("served", "Register and serve the households", { need: 6, weight: 3 });
    k.obj("priority", "Serve the priority households first", { need: 2, weight: 2 });
    k.obj("stock", "Report stock remaining (situation report)", { weight: 1 });
    const desk = k.prop(k.props.table(), x - 4, z), t1 = k.prop(k.props.table(), x + 2, z - 2), t2 = k.prop(k.props.table(), x + 2, z + 2);
    [desk, t1, t2].forEach(o => o.visible = false);
    let food = 8, waterN = 8;
    const crate = k.prop(k.props.crates(8, k.rnd), x + 4, z - 2), cans = k.prop(k.props.waterJerrycans(8), x + 4, z + 2);
    work(k, { label: "Registration desk", x: x - 4, z: z + 1.2, prompt: "Set up the desk and the household register", obj: "setup", done: () => { desk.visible = true; return "Desk ready."; } });
    work(k, { label: "Distribution tables", x: x + 2, z: z, prompt: "Set out the food and water tables", steps: 2, obj: "setup", done: () => { t1.visible = t2.visible = true; return "Tables ready."; } });
    work(k, { label: "Queue lane", x: x - 9, z: z, prompt: "Mark the queue lane and the priority lane with tape", obj: "setup", done: () => { k.prop(k.props.tape(0, 10), x - 8, z - 5); k.prop(k.props.tape(0, 10), x - 10, z - 5); return "Queue lanes marked."; } });
    const kinds = ["Household", "Elderly resident (priority)", "Household", "Pregnant mother (priority)", "Household", "Household"];
    const pri = new Set([1, 3]); let served = 0;
    const queue = kinds.map((lab, i) => {
      const p = k.person({ x: x - 9 - (k.rnd() * 2), z: z - 12 - i * 1.6, name: who(k, i), label: lab, point: { label: who(k, i) + " (" + lab + ")", r: 1.2, prompt: "Register the household and serve them", use: () => {
        if (k.count("setup") < 3) return "Set up the site first.";
        if (p.served) return "Already served.";
        if (food <= 0 || waterN <= 0) return "Stock finished: request resupply.";
        if (!pri.has(i) && queue.some((q, j) => pri.has(j) && !q.served)) k.log("Served a household before a waiting priority household");
        else if (pri.has(i)) k.tick("priority");
        p.served = true; served++; food--; waterN--; crate.userData.left(food); cans.children.forEach((c, j) => c.visible = j < waterN);
        k.tick("served"); p.go(x + 12 + k.rnd() * 6, z + 10 + k.rnd() * 6);
        return "Registered household " + served + ": one food kit and one water container handed over.";
      } } });
      p.go(x - 9, z - 6 - i * 1.4);
      return p;
    });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && served >= 6) k.tick("stock"); });
  },
});

defineOp({
  id: "refugee", category: B, title: "Refugee reception and shelter coordination", codes: ["OP-B4", "OP-C6", "OP-E1"], minutes: 25,
  envs: ["savannah", "agricultural", "camp", "village"],
  briefing: ["Families displaced by fighting elsewhere are arriving at the reception point.", "Register them, send anyone sick to the aid post and assign shelters, keeping families together."],
  safety: ["Treat arrivals with dignity; explain every step.", "Keep children with their families at all times."],
  lessons: ["Family unity: never split a family between shelters.", "Medical screening at reception finds the sick early."],
  setup(k) {
    const rp = need(k.flatSpot({ near: k.start, minR: 15, maxR: 70, r: 5 }), "the reception point");
    const shelters = k.flatSpots(3, { near: rp, minR: 15, maxR: 50, r: 3.5, spacing: 10 });
    need(shelters.length === 3 ? shelters : null, "three shelters");
    k.prop(k.props.table(), rp[0], rp[1]); k.prop(k.props.sign("blue"), rp[0] - 2, rp[1]); k.mark(rp[0], rp[1], { label: "Reception", color: "#9ec8ff" });
    const cap = [6, 4, 3];
    shelters.forEach(([x, z], i) => { k.prop(k.props.tent(5, 6, "whiteCanvas"), x, z).userData.build(1); k.mark(x, z, { label: "Shelter " + (i + 1) + " (" + cap[i] + ")", color: "#cfe8b0", beacon: false }); });
    const fams = [{ n: 4, sick: false }, { n: 3, sick: true }, { n: 2, sick: false }, { n: 3, sick: false }];
    k.obj("reg", "Register the four families", { need: 4, weight: 2 });
    k.obj("screen", "Send the sick family member to the aid post", { weight: 2 });
    k.obj("assign", "Assign every family to a shelter with room (families together)", { need: 4, weight: 3 });
    const used = [0, 0, 0];
    fams.forEach((f, i) => {
      const fam = []; const sx = rp[0] - 25 - i * 4, sz = rp[1] + (k.rnd() - .5) * 10;
      for (let j = 0; j < Math.min(f.n, 2); j++) fam.push(k.person({ x: sx + j, z: sz, name: who(k, i * 3 + j), label: "Family " + (i + 1) + " (" + f.n + " people)" }));
      fam.forEach(p => p.go(rp[0] - 4 - i * 2.5, rp[1] + (fam.indexOf(p) - .5) * 1.5));
      const head = fam[0]; let reg = false;
      head.point = k.point({ label: "Family " + (i + 1) + " (" + f.n + " people" + (f.sick ? ", one feverish child" : "") + ")", x: head.x, z: head.z, r: 1.3, prompt: "Register the family", use: () => {
        if (!reg) { reg = true; k.tick("reg"); if (f.sick) { head.point.prompt = "Assign a shelter (1-3) — a child has a fever: screen first"; } else head.point.prompt = "Assign a shelter (press 1-3)"; return "Family " + (i + 1) + " registered: " + f.n + " people." + (f.sick ? " A child has a fever: send them to the aid post first (press 4)." : " Choose a shelter (1-3)."); }
        return head.point.prompt;
      } });
      head.point.choices = ["Shelter 1", "Shelter 2", "Shelter 3"].concat(f.sick ? ["Aid post first"] : []);
      head.point.choose = c => {
        if (!reg) return "Register the family first.";
        if (c === 3) { if (!f.screened) { f.screened = true; k.tick("screen"); const L = k.layout; if (L) fam[fam.length - 1].go(L.aid[0], L.aid[1]); return "The child is taken to the aid post with a parent; the rest of the family waits."; } return "Already screened."; }
        if (f.sick && !f.screened) k.log("Family " + (i + 1) + " assigned before the sick child was screened");
        if (f.assigned) return "Already in shelter " + (f.assigned) + ".";
        if (used[c] + f.n > cap[c]) return "Shelter " + (c + 1) + " has room for " + (cap[c] - used[c]) + " only: the family must stay together. Choose another.";
        used[c] += f.n; f.assigned = c + 1; k.tick("assign"); k.unpoint(head.point); head.point = null;
        fam.forEach((p, j) => p.go(shelters[c][0] + (j - .5) * 1.5, shelters[c][1] + 3.5));
        return "Family " + (i + 1) + " assigned to shelter " + (c + 1) + " (" + used[c] + "/" + cap[c] + ").";
      };
    });
  },
});

defineOp({
  id: "checkpoint", category: B, title: "Peacekeeping: checkpoint, civilian protection and liaison", codes: ["OP-B1", "OP-B2", "OP-B6"], minutes: 25,
  envs: ["village", "urban", "savannah", "agricultural"],
  briefing: ["Set up a vehicle checkpoint on the road and help people through it courteously.", "Protect a family who report threats by escorting them to the protected site, and meet the community leader."],
  safety: ["Courtesy and calm at all times; explain the reason for the checkpoint.", "Impartiality: the same rules for everyone."],
  lessons: ["Civilian protection is the priority of a peace operation.", "Liaison with community leaders builds trust and early warning."],
  setup(k) {
    const r = need(k.road({ near: k.start, minR: 20, maxR: 150 }), "a road for the checkpoint");
    const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw), sx = -fz, sz = fx;
    k.obj("setup", "Set up the checkpoint (barrier, signs, cones)", { need: 3 });
    k.obj("process", "Help six travellers through courteously", { need: 6, weight: 2 });
    k.obj("protect", "Escort the threatened family to the protected site", { need: 2, weight: 3 });
    k.obj("leader", "Meet the community leader", { weight: 1 });
    k.obj("report", "Report the protection incident (situation report)", { weight: 1 });
    work(k, { label: "Barrier", x: r.x + sx * 3, z: r.z + sz * 3, prompt: "Place the barrier across the road", obj: "setup", done: () => { k.prop(k.props.barrier(r.width), r.x, r.z, { yaw: r.yaw + Math.PI / 2 }); return "Barrier in place."; } });
    work(k, { label: "Signs", x: r.x + fx * 25 + sx * 3, z: r.z + fz * 25 + sz * 3, prompt: "Put up the 'Checkpoint ahead: slow down' signs", obj: "setup", done: () => { k.prop(k.props.sign("yellow"), r.x + fx * 25 + sx * 3, r.z + fz * 25 + sz * 3); return "Signs up."; } });
    work(k, { label: "Cones", x: r.x + fx * 10 + sx * 3, z: r.z + fz * 10 + sz * 3, prompt: "Place the cones to slow traffic", obj: "setup", done: () => { for (let i = 0; i < 4; i++) k.prop(k.props.cone(), r.x + fx * (6 + i * 3) + sx * (i % 2 ? 1 : -1), r.z + fz * (6 + i * 3) + sz * (i % 2 ? 1 : -1)); return "Cones placed."; } });
    const answers = ["Greet them, explain the checkpoint and wish them a safe journey", "Wave them through without a word", "Shout at them to hurry"];
    for (let i = 0; i < 6; i++) {
      const p = k.person({ x: r.x + fx * (40 + i * 6), z: r.z + fz * (40 + i * 6), name: who(k, i), label: i === 2 ? "Elderly traveller with a heavy load" : "Traveller" });
      p.go(r.x + fx * 3, r.z + fz * 3);
      k.every(() => { if (p.arrived && !p.asked && k.count("setup") >= 3) { p.asked = true; p.point = k.point({ label: p.name + " (" + p.label + ")", x: p.x, z: p.z, r: 1.4, prompt: "How do you help them through?", choices: answers, use: () => "Choose 1-3: " + answers.map((a, j) => (j + 1) + " " + a).join(" · "), choose: c => {
        k.unpoint(p.point); p.point = null; p.go(r.x - fx * 40, r.z - fz * 40);
        if (c === 0) { k.tick("process"); return i === 2 ? "You help carry the load past the barrier. They thank you." : "Polite and clear: they go on their way."; }
        k.log("Traveller treated discourteously (" + answers[c] + ")"); return "That damages trust in the mission.";
      } }); } });
    }
    const safe = need(k.walkSpot({ near: k.base, minR: 0, maxR: 25 }), "the protected site");
    k.prop(k.props.flag("blue"), safe[0], safe[1]); k.mark(safe[0], safe[1], { label: "Protected site", color: "#58a6ff" });
    k.after(120, () => {
      const at = k.walkSpot({ near: [r.x, r.z], minR: 15, maxR: 40 }) || [r.x + sx * 15, r.z + sz * 15];
      k.say("Control", "A family near the checkpoint reports threats from armed men. Escort them to the protected site.");
      for (let j = 0; j < 2; j++) escort(k, { x: at[0] + j, z: at[1], name: who(k, 10 + j), label: j ? "Child" : "Parent", dest: safe, destLabel: "the protected site", obj: "protect", ask: "Escort to the protected site" });
      k.mark(at[0], at[1], { label: "Family", color: "#ff9f43" });
    });
    const lead = need(k.walkSpot({ near: [r.x, r.z], minR: 40, maxR: 90 }), "the community leader");
    const leader = k.person({ x: lead[0], z: lead[1], name: "Elder " + who(k, 20), label: "Community leader", shirt: 0xe9e4d8 });
    const lp = k.mark(lead[0], lead[1], { label: "Leader", color: "#cfe8b0" });
    leader.point = k.point({ label: leader.name + " (community leader)", x: lead[0], z: lead[1], prompt: "Meet and listen to the community's concerns", use: () => { if (k.isDone("leader")) return "You agree to meet again next week."; k.tick("leader"); lp.finish(); return "The leader asks for safer water and reports strangers at night near the river. You note it and promise to pass it on."; } });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && k.isDone("protect")) k.tick("report"); });
  },
});

defineOp({
  id: "community", category: B, title: "Community assistance and infrastructure restoration", codes: ["OP-B6", "OP-B7", "OP-D3", "OP-D5"], minutes: 20,
  envs: ["village", "agricultural", "wetland"],
  briefing: ["Meet the community, then repair the water pump and the health post roof they asked for.", "Hand over to the community water committee."],
  safety: ["Wear gloves and use the ladder footed by a second person.", "Isolate the pump before opening it."],
  lessons: ["Ask the community what they need; do not assume.", "Hand over so the community can maintain it."],
  setup(k) {
    const sites = k.walkSpots(3, { near: k.start, minR: 20, maxR: 90, spacing: 20 });
    need(sites.length === 3 ? sites : null, "the community sites");
    const [m, pump, post] = sites;
    k.obj("meet", "Meet the community committee", { weight: 1 });
    k.obj("pump", "Repair the water pump", { weight: 2 });
    k.obj("roof", "Repair the health post roof", { weight: 2 });
    k.obj("handover", "Hand over to the water committee", { weight: 1 });
    const c = k.person({ x: m[0], z: m[1], name: who(k, 2), label: "Committee chair", shirt: 0xe0b020 });
    k.mark(m[0], m[1], { label: "Committee", color: "#cfe8b0" });
    c.point = k.point({ label: c.name + " (committee chair)", x: m[0], z: m[1], prompt: "Meet the committee", use: () => { if (!k.isDone("meet")) { k.tick("meet"); return "The committee asks for the pump (broken for a week) and the leaking health post roof, in that order."; } if (k.isDone("pump") && k.isDone("roof")) { if (!k.isDone("handover")) k.tick("handover"); return "Handed over: the committee will grease the pump weekly."; } return "They thank you and wait for the repairs."; } });
    k.prop(k.props.pump(), pump[0], pump[1], { collide: .7, tag: "pump" });
    stock(k, { label: "Spares box", x: k.base.x + 2, z: k.base.z + 2, item: "seal", itemLabel: "the pump seal kit", left: 1, mark: true });
    work(k, { label: "Water pump", x: pump[0] + 1.2, z: pump[1], prompt: "Isolate, open, replace the seal and test", steps: 3, obj: "pump", needs: { id: "seal", label: "the pump seal kit", text: "You need the seal kit from the spares box at the base.", consume: true },
      before: () => k.isDone("meet") ? null : "Meet the committee first.", done: () => "Water flows again." });
    k.prop(k.props.rubble(3, 2, k.rnd), post[0], post[1]);
    work(k, { label: "Health post roof", x: post[0] + 2, z: post[1], prompt: "Foot the ladder, fix the roof sheets, seal the nails", steps: 3, obj: "roof", before: () => k.isDone("meet") ? null : "Meet the committee first." });
  },
});

export { OPS, A, B, C, D, E, F, G, H, who, centre };
