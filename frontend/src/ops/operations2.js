// 3D operations, second part: engineering (gap 5), medical, logistics, communications (gap 3) and training and
// readiness. Same rules as operations.js: fictional, general training level, placeholder standards.
import { defineOp } from "./runtime.js";
import { work, stock, choice, escort, reach, need } from "./tasks.js";
import { D, E, F, G, H, who } from "./operations.js";
import { fleet } from "../vehicles/fleet.js";
import { squad } from "../vehicles/squad.js";

// ============================================================ D. Military engineering
defineOp({
  id: "bridge", category: D, title: "Bridge construction over a washed-out road", codes: ["OP-D1", "OP-D6"], minutes: 25,
  envs: ["savannah", "agricultural", "mountain", "village"],
  briefing: ["Floodwater has cut the road. Survey both banks, place the bearings, carry and lay the bridge sections, then test the bridge with a vehicle."],
  safety: ["Survey before you build: both banks must be firm.", "Nobody stands under a section being placed.", "Load test before opening to traffic."],
  lessons: ["The order matters: survey, bearings, sections, ramps, test, open.", "A bridge is only as good as its weakest bank."],
  setup(k) {
    const r = need(k.road({ near: k.start, minR: 25, maxR: 160, width: 3.5 }), "a road for the bridge");
    const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw), sx = -fz, sz = fx, L = 10, W = Math.max(4, r.width + .5);
    const gap = k.prop(k.props.washout(W + 6, L - 2), r.x, r.z, { yaw: r.yaw });
    const s = k.block(r.x, r.z, W + 6, L - 3, r.yaw, "gap");
    const br = k.prop(k.props.bridge(L, W, 5), r.x, r.z, { yaw: r.yaw }); br.userData.build(0);
    const total = br.userData.parts;
    const pile = need(k.flatSpot({ near: [r.x + sx * 12, r.z + sz * 12], minR: 0, maxR: 30, r: 2.5 }), "the bridge stockpile");
    const stack = k.prop(k.props.bridgeStack(total), pile[0], pile[1]);
    k.obj("survey", "Survey both banks", { need: 2 });
    k.obj("bearings", "Place the bearings on both banks", { need: 2 });
    k.obj("sections", "Lay the five sections and the two ramps", { need: total, weight: 3 });
    k.obj("test", "Load test: drive a vehicle across", { weight: 2 });
    k.obj("open", "Report the bridge open (situation report)", { weight: 1 });
    [1, -1].forEach((e, i) => {
      const bx = r.x + fx * e * (L / 2 + 1.5) + sx * (W / 2 + 1.5), bz = r.z + fz * e * (L / 2 + 1.5) + sz * (W / 2 + 1.5);
      k.prop(k.props.stake("orange"), bx, bz);
      work(k, { label: (i ? "Far" : "Near") + " bank", x: bx, z: bz, prompt: "Survey the bank: probe the soil, check for undercutting", obj: "survey", done: () => "Bank firm: suitable for a bearing." });
      work(k, { label: (i ? "Far" : "Near") + " bearing", x: bx - sx * 2, z: bz - sz * 2, prompt: "Level the ground and place the bearing", steps: 2, obj: "bearings", mark: false,
        before: () => k.count("survey") < 2 ? "Survey both banks before placing bearings." : null });
    });
    let laid = 0;
    stock(k, { label: "Bridge stockpile", x: pile[0], z: pile[1] + 2, item: "section", itemLabel: "a bridge section (with the squad)", left: total, mark: true, onTake: left => stack.userData.take(left) });
    k.point({ label: "Bridge site", x: r.x - fx * (L / 2 + 2), z: r.z - fz * (L / 2 + 2), r: 2.5, prompt: "Lay the next section", use: () => {
      if (k.count("bearings") < 2) return "Place both bearings first.";
      if (!k.carry || k.carry.id !== "section") return "Bring a section from the stockpile.";
      k.carry = null; laid++; br.userData.build(laid); k.tick("sections");
      if (laid === total) { k.unblock(s); gap.visible = false; return "Bridge complete. Load test it with a vehicle before opening."; }
      return "Section " + laid + " of " + total + " laid and pinned.";
    } });
    k.mark(r.x, r.z, { label: "Bridge", color: "#ffd54f" });
    k.every(() => { const v = k.inVehicle(); if (v && laid === total && !k.isDone("test") && Math.hypot(v.s.x - r.x, v.s.z - r.z) < 2.5) k.tick("test"); });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && k.isDone("test")) k.tick("open"); });
  },
});

defineOp({
  id: "road", category: D, title: "Road rehabilitation", codes: ["OP-D2", "OP-D5"], minutes: 20,
  envs: ["village", "agricultural", "savannah", "mountain"],
  briefing: ["Put up the work-zone signs, then fill and compact the five potholes and clear the blocked culvert."],
  safety: ["Signs at both ends before any work on the road.", "Face the traffic; a lookout watches for vehicles."],
  lessons: ["Fill in layers and compact each one.", "Drainage first: water destroys roads."],
  setup(k) {
    const r = need(k.road({ near: k.start, minR: 15, maxR: 140 }), "a road to repair");
    const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw), sx = -fz, sz = fx;
    k.obj("signs", "Work-zone signs at both ends", { need: 2 });
    k.obj("holes", "Fill and compact the five potholes", { need: 5, weight: 3 });
    k.obj("culvert", "Clear the culvert", { weight: 1 });
    [-22, 22].forEach((o, i) => work(k, { label: "Sign position " + (i + 1), x: r.x + fx * o + sx * 3, z: r.z + fz * o + sz * 3, prompt: "Put up the 'Road works' sign", obj: "signs", done: () => { k.prop(k.props.sign("orange"), r.x + fx * o + sx * 3, r.z + fz * o + sz * 3); return "Sign up."; } }));
    const pile = [r.x + sx * 6, r.z + sz * 6];
    k.prop(k.props.gravelPile(), ...pile); k.prop(k.props.wheelbarrow(), pile[0] + 2, pile[1]);
    stock(k, { label: "Gravel pile", x: pile[0], z: pile[1] + 1.8, item: "gravel", itemLabel: "a wheelbarrow of gravel", mark: true });
    [-14, -7, 0, 7, 14].forEach((o, i) => {
      const x = r.x + fx * o + sx * (i % 2 ? .8 : -.8), z = r.z + fz * o + sz * (i % 2 ? .8 : -.8), h = k.prop(k.props.pothole(.9 + (i % 3) * .2), x, z, { y: k.env.height(x, z) + .02 });
      let stage = 0;
      k.mark(x, z, { label: "", color: "#ff9f43", beacon: false });
      const p = k.point({ label: "Pothole " + (i + 1), x, z, prompt: "Fill with gravel, then compact", use: () => {
        if (k.count("signs") < 2) k.breach("Working on the road before both work-zone signs were up.");
        if (stage === 0) { if (!k.carry || k.carry.id !== "gravel") return "Bring gravel from the pile."; k.carry = null; stage = 1; h.userData.fill(.6); return "Filled. Now compact it (E)."; }
        stage = 2; h.userData.fill(1); k.unpoint(p); k.tick("holes"); return "Compacted and level.";
      } });
    });
    const cx = r.x + sx * (r.width / 2 + 1.5), cz = r.z + sz * (r.width / 2 + 1.5);
    k.prop(k.props.debris(1, k.rnd), cx, cz);
    work(k, { label: "Culvert", x: cx, z: cz, prompt: "Clear the mud and branches from the culvert", steps: 2, obj: "culvert" });
  },
});

defineOp({
  id: "camp", category: D, title: "Temporary camp construction", codes: ["OP-D4", "OP-F2"], minutes: 25,
  envs: ["savannah", "camp", "agricultural", "jungle"],
  briefing: ["Build a temporary camp on the marked plots: survey first, then tents, sandbag walls, water point, latrine (downhill and away from the water) and generator."],
  safety: ["Latrine at least 30 m from the water point and downhill.", "Generator away from tents (fumes)."],
  lessons: ["Lay out before building: it saves moving things twice.", "Sanitation and water placement prevent disease."],
  setup(k) {
    const c = need(k.flatSpot({ near: k.start, minR: 20, maxR: 90, r: 10, spacing: 30 }), "the camp site");
    const plots = k.flatSpots(4, { near: c, minR: 6, maxR: 22, r: 3.2, spacing: 8 });
    need(plots.length >= 4 ? plots : null, "the tent plots");
    k.obj("survey", "Survey and peg out the site", { weight: 1 });
    k.obj("tents", "Pitch the four tents", { need: 4, weight: 3 });
    k.obj("walls", "Build the four sandbag walls", { need: 4, weight: 2 });
    k.obj("water", "Set up the water point", { weight: 1 });
    k.obj("latrine", "Place the latrine in a safe spot", { weight: 1 });
    k.obj("gen", "Set up the generator away from the tents", { weight: 1 });
    const pre = () => k.isDone("survey") ? null : "Survey and peg out the site first.";
    k.prop(k.props.stake("orange"), c[0], c[1]);
    work(k, { label: "Site survey", x: c[0], z: c[1], prompt: "Survey and peg out the plots", steps: 2, obj: "survey" });
    plots.forEach(([x, z], i) => { const t = k.prop(k.props.tent(5, 6), x, z, { yaw: Math.atan2(c[0] - x, c[1] - z) }); t.userData.build(0); work(k, { label: "Tent plot " + (i + 1), x: x + 3.2, z, prompt: "Pitch the tent: poles, canvas, pegs", steps: 3, obj: "tents", before: pre, progress: f => t.userData.build(f) }); });
    [0, 1, 2, 3].forEach(i => { const a = i * Math.PI / 2, x = c[0] + Math.cos(a) * 26, z = c[1] + Math.sin(a) * 26; const sb = k.prop(k.props.sandbags(6), x, z, { yaw: a + Math.PI / 2 }); sb.userData.build(0);
      work(k, { label: "Sandbag wall " + (i + 1), x: x + Math.cos(a) * 1.5, z: z + Math.sin(a) * 1.5, prompt: "Fill and lay the sandbags", steps: 3, obj: "walls", before: pre, progress: f => sb.userData.build(f) }); });
    const wp = k.walkSpot({ near: c, minR: 8, maxR: 14 }) || [c[0] + 10, c[1]];
    work(k, { label: "Water point", x: wp[0], z: wp[1], prompt: "Set up the water tank and tap stand", steps: 2, obj: "water", before: pre, done: () => { k.prop(k.props.waterTank(), wp[0], wp[1] - 1.5, { collide: 1 }); return "Water point ready."; } });
    const spots = [k.walkSpot({ near: wp, minR: 5, maxR: 12 }), k.walkSpot({ near: wp, minR: 32, maxR: 45 })].filter(Boolean).sort((p, q) => k.env.height(...p) - k.env.height(...q));
    const good = spots.find(p => Math.hypot(p[0] - wp[0], p[1] - wp[1]) >= 30 && k.env.height(...p) <= k.env.height(...wp) + .5) || spots[spots.length - 1];
    spots.forEach((p, i) => choice(k, { label: "Latrine option " + (i + 1), x: p[0], z: p[1], prompt: Math.round(Math.hypot(p[0] - wp[0], p[1] - wp[1])) + " m from the water point, " + (k.env.height(...p) < k.env.height(...wp) ? "downhill" : "uphill") + ". Build the latrine here?", options: ["Build here", "Not here"], correct: p === good ? 0 : 1, obj: "latrine", once: true,
      onPick: (c2) => { if (c2 === 0) k.prop(k.props.latrine(), p[0], p[1], { collide: .8 }); return c2 === 0 && p !== good ? "Too close to the water or uphill of it." : ""; } }));
    const gp = k.walkSpot({ near: c, minR: 16, maxR: 24 }) || [c[0] - 18, c[1]];
    work(k, { label: "Generator position", x: gp[0], z: gp[1], prompt: "Place and earth the generator, run the cable", steps: 2, obj: "gen", before: pre, done: () => { k.prop(k.props.generator(), gp[0], gp[1] - 1.4, { collide: 1 }); return "Generator running, away from the tents."; } });
  },
});

defineOp({
  id: "maintenance", category: D, title: "Field infrastructure maintenance and readiness", codes: ["OP-D5", "OP-F5", "OP-F8"], minutes: 20,
  envs: ["camp", "savannah", "village", "mountain"],
  briefing: ["Inspect the generator, the water pump, the radio mast and the perimeter light. Fix each fault with the right part and report readiness."],
  safety: ["Switch off and isolate before opening any equipment.", "Two people for work at height."],
  lessons: ["Inspect, diagnose, then fix: guessing wastes parts.", "Readiness reports tell commanders what they can rely on."],
  setup(k) {
    const at = k.flatSpots(4, { near: k.base, minR: 10, maxR: 50, r: 1.8, spacing: 10 });
    need(at.length === 4 ? at : null, "the equipment");
    const eq = [
      { name: "Generator", prop: k.props.generator(), fault: "Engine turns but will not start; fuel filter clogged with dirt.", parts: ["Fuel filter", "Spark plug", "Battery"], right: 0 },
      { name: "Water pump", prop: k.props.pump(), fault: "Motor hums, no water; the inlet strainer is blocked.", parts: ["New motor", "Clean the strainer", "New pipe"], right: 1 },
      { name: "Radio mast", prop: k.props.radioMast(), fault: "Antenna cable connector corroded and loose.", parts: ["New connector", "New radio", "Taller mast"], right: 0 },
      { name: "Perimeter light", prop: k.props.lampPost(), fault: "Lamp dark; the fuse in the junction box has blown.", parts: ["New post", "Replace the fuse", "New cable"], right: 1 },
    ];
    k.obj("inspect", "Inspect all four items", { need: 4, weight: 1 });
    k.obj("fix", "Fix each fault with the right part", { need: 4, weight: 3 });
    k.obj("report", "Report equipment readiness (situation report)", { weight: 1 });
    eq.forEach((e, i) => {
      const [x, z] = at[i]; k.prop(e.prop, x, z, { collide: .8, tag: "generator" });
      let inspected = false;
      const p = choice(k, { label: e.name, x: x + 1.6, z, prompt: "Inspect", options: e.parts, correct: e.right, obj: "fix", mark: true });
      const use0 = p.use; p.use = () => { if (!inspected) { inspected = true; k.tick("inspect"); p.prompt = e.fault + " Fix with"; return { message: "Inspection: " + e.fault + " Choose the fix (1-3)." }; } return use0(); };
      const ch0 = p.choose; p.choose = j => inspected ? ch0(j) : "Inspect it first (E).";
    });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && k.count("fix") >= 4) k.tick("report"); });
  },
});

// ============================================================ E. Medical operations
const TRIAGE = ["Immediate", "Delayed", "Minor (walking wounded)"];
defineOp({
  id: "masscas", category: E, title: "Mass-casualty incident: first aid, triage and evacuation", codes: ["OP-E1", "OP-E2", "OP-E3", "OP-E4", "OP-E5", "OP-E6"], minutes: 25,
  envs: ["savannah", "camp", "village", "urban"],
  briefing: ["A truck has overturned: five training casualties (role-players).", "Triage everyone, give first aid to the immediate ones first, request evacuation, and manage the aid post."],
  safety: ["Make the scene safe before approaching (engine off, traffic stopped).", "Gloves on before touching casualties."],
  lessons: ["Triage everyone quickly before treating anyone at length.", "Severe bleeding and breathing problems come first.", "Request evacuation with the number and priority of casualties."],
  setup(k) {
    const s = need(k.flatSpot({ near: k.start, minR: 25, maxR: 90, r: 5 }), "the incident site");
    k.prop(k.props.debris(1.4, k.rnd), s[0], s[1]);
    const cas = [
      { d: "Not breathing normally until the airway is opened; then breathing fast.", t: 0 }, { d: "Heavy bleeding from the thigh.", t: 0 },
      { d: "Broken forearm, talking, cannot walk because of a hurt ankle.", t: 1 }, { d: "Small cuts, walking and talking.", t: 2 }, { d: "Bruised, walking, a little confused but answers clearly.", t: 2 },
    ];
    k.obj("safe", "Make the scene safe", { weight: 1 });
    k.obj("triage", "Triage all five casualties correctly", { need: 5, weight: 3 });
    k.obj("treat", "First aid for the immediate casualties", { need: 2, weight: 2 });
    k.obj("casevac", "Request casualty evacuation by radio", { weight: 1 });
    k.obj("evac", "Evacuate the immediate casualties to the aid post", { need: 2, weight: 2 });
    k.obj("stock", "Check the aid post stock and request resupply", { weight: 1, optional: true });
    work(k, { label: "Overturned truck", x: s[0] - 3, z: s[1], prompt: "Engine off, warning triangle out, traffic stopped", obj: "safe" });
    const spots = k.walkSpots(5, { near: s, minR: 3, maxR: 12, spacing: 3 });
    need(spots.length === 5 ? spots : null, "the casualties");
    cas.forEach((c, i) => {
      const [x, z] = spots[i]; let tri = null;
      const mk = k.prop(k.props.stretcher(), x, z, { yaw: k.rnd() * 3 });
      const p = k.point({ label: "Casualty " + (i + 1), x, z, r: 1.4, prompt: c.d + " Triage", choices: TRIAGE, use: () => {
        if (!k.isDone("safe")) return "Make the scene safe first.";
        if (tri === null) return c.d + " Choose a category: " + TRIAGE.map((t, j) => (j + 1) + " " + t).join(" · ");
        if (c.t !== 0) return "Triaged " + TRIAGE[tri] + ". Treat the immediate casualties first.";
        if (c.treated) return "Treated: ready for evacuation.";
        if (k.count("triage") < 5) k.log("Started treatment before triaging everyone");
        c.treated = true; k.tick("treat"); const f = k.casualty(x, z + 1.5); f.treated = true; mk.visible = false;
        k.every(() => { if (!f.done && !k.fleet.casualties.includes(f)) { f.done = true; k.tick("evac"); } });
        return i === 0 ? "Airway opened, placed in the recovery position, breathing watched." : "Firm pressure and a tourniquet above the wound; time noted.";
      }, choose: j => {
        if (!k.isDone("safe")) return "Make the scene safe first.";
        if (tri !== null) return "Already triaged: " + TRIAGE[tri] + ".";
        tri = j; if (j === c.t) k.tick("triage"); else k.log("Casualty " + (i + 1) + " triaged " + TRIAGE[j] + " (expected " + TRIAGE[c.t] + ")");
        p.prompt = "Triaged " + TRIAGE[j] + (c.t === 0 ? ": give first aid (E)" : "");
        return "Casualty " + (i + 1) + ": " + TRIAGE[j] + (j === c.t ? "." : " — reconsider: " + c.d);
      } });
    });
    const L = k.layout;
    if (L) work(k, { label: "Aid post stock board", x: L.aid[0] + 2, z: L.aid[1] + 2, prompt: "Count dressings, tourniquets and fluids", obj: "stock", done: () => { k.comms.send("resupply"); return "Dressings low: resupply requested."; } });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "casevac" && k.count("triage") >= 3) k.tick("casevac"); });
  },
});

// ============================================================ F. Logistics and sustainment
defineOp({
  id: "resupply", category: F, title: "Logistics: stores, fuel, fleet readiness and supply interruption", codes: ["OP-F1", "OP-F3", "OP-F4", "OP-F6", "OP-F7", "OP-F8"], minutes: 25,
  envs: ["savannah", "camp", "village", "desert"],
  briefing: ["Count the stores, issue fuel, check three vehicles for readiness, issue kit to the squad, and re-route the convoy around a blocked road."],
  safety: ["No smoking or phones at the fuel point; engine off while refuelling.", "Lift with your legs; two people for heavy crates."],
  lessons: ["Counts must match the records: report differences.", "A supply interruption needs a re-route and a revised arrival time, reported early."],
  setup(k) {
    const sp = k.flatSpots(6, { near: k.base, minR: 8, maxR: 45, r: 2, spacing: 7 });
    need(sp.length >= 5 ? sp : null, "the stores area");
    k.obj("count", "Count the three stacks in the store", { need: 3, weight: 1 });
    k.obj("fuel", "Read the fuel gauge and issue fuel", { need: 2, weight: 1 });
    k.obj("fleet", "Check three vehicles for readiness correctly", { need: 3, weight: 2 });
    k.obj("issue", "Issue water and rations to the squad", { weight: 1 });
    k.obj("reroute", "Re-route the convoy around the blocked road", { weight: 2 });
    k.obj("report", "Report stock levels (situation report)", { weight: 1 });
    const counts = [12, 9, 14];
    [0, 1, 2].forEach(i => { const [x, z] = sp[i]; k.prop(k.props.crates(6 + i * 2, k.rnd), x, z); choice(k, { label: "Stack " + (i + 1), x: x + 1.5, z, prompt: "Count the boxes (the record says " + counts[i] + ")", options: [String(counts[i] - 1), String(counts[i]), String(counts[i] + 2)], correct: i === 1 ? 0 : 1, obj: "count", explain: i === 1 ? "One box is missing: report the difference." : "" }); });
    const [fx, fz] = sp[3]; k.prop(k.props.waterTank(), fx, fz, { collide: 1 });
    work(k, { label: "Fuel point", x: fx + 1.6, z: fz, prompt: "Read the gauge, then issue fuel to two vehicles (engine off)", steps: 2, obj: "fuel", stepText: () => "Gauge: 62% (about 6,200 litres). First vehicle refuelled; log the litres." });
    fleet.vehicles.filter(v => v.ai.task === "parked").slice(0, 3).forEach((v, i) => {
      const defects = [["Tyres and lights good, oil level correct.", 0], ["Brake fluid leaking at the front wheel.", 1], ["Spare wheel missing, all else good.", 2]][i];
      choice(k, { label: v.def.name, x: v.x + v.def.radius + 1.2, z: v.z, prompt: "Pre-use check: " + defects[0] + " Status", options: ["Serviceable", "Unserviceable (do not use)", "Serviceable with a defect to fix"], correct: defects[1], obj: "fleet" });
    });
    stock(k, { label: "Ration store", x: sp[4][0], z: sp[4][1], item: "rations", itemLabel: "the squad's water and rations", left: 1, mark: true });
    k.every(() => { if (!k.isDone("issue") && k.carry?.id === "rations" && squad.active && k.squadNear(k.me().x, k.me().z, 6) >= 2) { k.carry = null; k.tick("issue"); k.say("2IC", "Water and rations received, thanks."); } });
    k.after(90, () => {
      k.say("Convoy", "Main route blocked by a fallen tree. Request a new route.");
      const b = k.base; k.mark(b.x + 3, b.z - 3, { label: "Ops desk", color: "#9ec8ff" });
      choice(k, { label: "Convoy operations desk", x: b.x + 3, z: b.z - 3, prompt: "Re-route the convoy", options: ["Route north: 4 km longer, good road", "Wait until the tree is cleared (unknown time)", "Route through the river ford after rain"], correct: 0, obj: "reroute",
        onPick: j => { k.say("Convoy", j === 0 ? "Taking the northern route. New arrival time plus 20 minutes." : j === 1 ? "Holding. Supplies will be late." : "Ford is deep after rain: unsafe, turning back."); return ""; } });
    });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && k.count("count") >= 3) k.tick("report"); });
  },
});

// ============================================================ G. Communications and command systems
defineOp({
  id: "comms", category: G, title: "Radio procedure and communication failure", codes: ["OP-G1", "OP-G2", "OP-G4", "TR-E"], minutes: 25,
  envs: ["mountain", "jungle", "wetland", "savannah"],
  briefing: ["Patrol to the observation point and report. Expect the radio to fail: restore contact by moving to high ground, setting up a relay, or sending a runner."],
  safety: ["Agree a rally point and a time: if contact is lost, go there.", "Never leave someone alone without communications."],
  lessons: ["Hills and valleys block radios: height is your friend.", "Lost contact plan: try again, move, relay, runner, rally point."],
  setup(k) {
    const op = need(k.low({ near: k.start, minR: 120, maxR: 260 }) || k.walkSpot({ near: k.start, minR: 120, maxR: 260 }), "the observation point");
    k.prop(k.props.flag("orange"), op[0], op[1]); k.mark(op[0], op[1], { label: "OP", color: "#ffd54f" });
    const kit = [k.base.x + 2, k.base.z - 2]; k.prop(k.props.crates(2, k.rnd), kit[0], kit[1]);
    k.comms.relayKits = 0;
    k.obj("check", "Radio check before leaving", { weight: 1 });
    k.obj("op", "Reach the observation point", { weight: 1 });
    k.obj("locstat", "Send a location report from the observation point", { weight: 2 });
    k.obj("restore", "Restore contact after the failure (high ground, relay or runner)", { weight: 2 });
    k.obj("sitrep", "Send the situation report after contact is restored", { weight: 2 });
    stock(k, { label: "Radio store", x: kit[0], z: kit[1] + 1.5, item: "relay", itemLabel: "a relay kit", left: 1, mark: true, onTake: () => { k.comms.relayKits++; k.carry = null; } });
    reach(k, { x: op[0], z: op[1], r: 8, fn: () => {
      k.tick("op");
      k.after(30, () => {
        k.comms.outages.push({ kind: "jamming", x: op[0], z: op[1], r: 90, label: "simulated interference", op: true });
        k.say("You", "(static)"); k.log("Communication failure: interference over the observation point area");
        k.hint("Contact lost. Options: walk out of the interference (red circle on the map), set up a relay on high ground, or send a runner (R, 7).");
        let lostAt = k.t;
        k.onComms((t, d) => { if (!k.isDone("restore") && k.t > lostAt && (t === "delivered" || t === "restored")) { k.tick("restore"); } if (t === "delivered" && d.key === "sitrep" && k.isDone("restore")) k.tick("sitrep"); });
      });
    } });
    k.onComms((t, d) => {
      if (t === "delivered" && d.key === "check") k.tick("check");
      if (t === "delivered" && d.key === "locstat" && k.isDone("op")) k.tick("locstat");
    });
  },
});

defineOp({
  id: "command", category: G, title: "Command post coordination", codes: ["OP-G3", "OP-G5", "OP-G6", "OP-G4"], minutes: 15,
  envs: ["camp", "savannah", "urban", "village"],
  briefing: ["Run the command post: route each incoming report to the right department, update the situation board and brief the commander."],
  safety: ["Confirm every critical message back to the sender.", "Log every message with its time."],
  lessons: ["The right department, quickly: medical, engineering, logistics.", "The situation board is the shared picture: keep it current."],
  setup(k) {
    const b = need(k.flatSpot({ near: k.base, minR: 4, maxR: 30, r: 3 }), "the command post");
    k.prop(k.props.tent(6, 7), b[0], b[1]).userData.build(1); k.prop(k.props.board(), b[0] + 4, b[1]); k.prop(k.props.laptopDesk(), b[0] - 4, b[1]);
    const msgs = [
      ["Patrol reports a collapsed culvert on the north road.", 1], ["Aid post requests more stretchers and dressings.", 2], ["Village elder reports a child with a high fever.", 0],
      ["Generator at the water point out of fuel.", 2], ["Bridge railing damaged by a truck.", 1],
    ];
    k.obj("route", "Route the five messages correctly", { need: 5, weight: 3 });
    k.obj("board", "Update the situation board", { weight: 1 });
    k.obj("brief", "Brief the commander", { weight: 1 });
    let i = 0;
    const p = choice(k, { label: "Message desk", x: b[0] - 4, z: b[1] + 1.2, prompt: "Incoming", options: ["Medical", "Engineering", "Logistics"], once: false, mark: true });
    const next = () => { if (i < msgs.length) { p.prompt = "Message " + (i + 1) + ": " + msgs[i][0] + " Route to"; } else { p.prompt = "No new messages"; } };
    p.choose = j => { if (i >= msgs.length) return "No new messages."; const ok = j === msgs[i][1]; if (ok) k.tick("route"); else k.log("Message " + (i + 1) + " routed to " + ["Medical", "Engineering", "Logistics"][j]); i++; next(); return ok ? "Routed and acknowledged." : "That department passes it on: time lost."; };
    p.use = () => ({ message: p.prompt + " (1 Medical · 2 Engineering · 3 Logistics)" });
    next();
    work(k, { label: "Situation board", x: b[0] + 4, z: b[1] + 1.2, prompt: "Update the board with the routed messages", obj: "board", before: () => i < 5 ? "Route all messages first." : null });
    const cdr = k.person({ x: b[0], z: b[1] - 2, name: "Maj " + who(k, 5), label: "Commander", shirt: 0x8a7a55 });
    cdr.point = k.point({ label: cdr.name + " (commander)", x: cdr.x, z: cdr.z, prompt: "Brief the commander", use: () => { if (!k.isDone("board")) return "Update the board first."; k.tick("brief"); return "Brief given: one medical, two engineering, two logistics tasks. The commander approves the priorities."; } });
  },
});

defineOp({
  id: "cyber", category: G, title: "Defensive cyber incident at the command post", codes: ["OP-G7"], minutes: 12,
  envs: ["camp", "urban", "savannah"],
  briefing: ["The command post laptop shows signs of a cyber incident. Handle each event with good defensive practice."],
  safety: ["Never plug in unknown USB devices.", "Report, do not investigate on your own."],
  lessons: ["Report suspicious messages; never click links in them.", "Isolate an infected machine from the network, then report.", "Restore from a known good backup."],
  setup(k) {
    const b = need(k.flatSpot({ near: k.base, minR: 4, maxR: 30, r: 2 }), "the laptop desk");
    k.prop(k.props.laptopDesk(), b[0], b[1]);
    const ev = [
      ["An email asks you to 'confirm your password' through a link.", ["Click the link and confirm", "Report it to IT and delete it", "Forward it to colleagues"], 1],
      ["A USB stick labelled 'Pay rises' was found in the car park.", ["Plug it in to find the owner", "Hand it to IT unopened", "Throw it in the bin"], 1],
      ["The laptop shows a ransom message and files are encrypted.", ["Pay the ransom", "Disconnect it from the network and report", "Restart and keep working"], 1],
      ["IT confirms the laptop is clean after rebuilding it.", ["Restore files from the last good backup", "Copy files back from the infected USB", "Start with no files"], 0],
    ];
    k.obj("events", "Handle the four events correctly", { need: 4, weight: 3 });
    k.obj("report", "Report the incident (situation report)", { weight: 1 });
    let i = 0;
    const p = choice(k, { label: "Command post laptop", x: b[0], z: b[1] + 1.1, prompt: ev[0][0], options: ev[0][1], once: false, mark: true });
    p.use = () => ({ message: i < 4 ? ev[i][0] + " " + ev[i][1].map((o, j) => (j + 1) + " " + o).join(" · ") : "Incident closed." });
    p.choose = j => { if (i >= 4) return "Incident closed."; const ok = j === ev[i][2]; if (ok) k.tick("events"); else k.log("Cyber event " + (i + 1) + ": " + ev[i][1][j]); i++; if (i < 4) { p.prompt = ev[i][0]; p.choices = ev[i][1]; } return ok ? "Good practice." : "Risky: " + ev[i - 1][1][ev[i - 1][2]] + " is the safe choice."; };
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && i >= 4) k.tick("report"); });
  },
});

// ============================================================ H. Training and readiness
defineOp({
  id: "fitness", category: H, title: "Physical fitness circuit", codes: ["OP-H1", "TR-C"], minutes: 15,
  envs: ["camp", "savannah", "agricultural", "village"],
  briefing: ["Run the four-point circuit and complete the exercise at each station. Time is recorded (placeholder standard: 8 minutes)."],
  safety: ["Warm up first; drink water.", "Stop if you feel dizzy or have chest pain."],
  lessons: ["Pace yourself on the first leg.", "Hydration matters in heat."],
  setup(k) {
    const pts = []; let from = [k.start.x, k.start.z];
    for (let i = 0; i < 4; i++) { const p = need(k.walkSpot({ near: from, minR: 45, maxR: 80, avoid: pts, spacing: 30 }), "the circuit"); pts.push(p); from = p; }
    const ex = ["20 push-ups", "30 sit-ups", "10 squat jumps", "20 burpees"];
    k.obj("warm", "Warm up at the start", { weight: 1 });
    k.obj("stations", "Complete the four stations in order", { need: 4, weight: 3 });
    k.obj("time", "Finish within 8 minutes (placeholder standard)", { weight: 2 });
    let next = 0, t0 = null;
    work(k, { label: "Warm-up area", x: k.start.x + 2, z: k.start.z, prompt: "Warm up and stretch", steps: 2, obj: "warm", done: () => { t0 = k.t; return "Warmed up. The clock starts now: go!"; } });
    pts.forEach((p, i) => { k.prop(k.props.flag("green"), ...p); k.mark(p[0], p[1], { label: String(i + 1), color: "#3fbf55" });
      work(k, { label: "Station " + (i + 1), x: p[0], z: p[1], prompt: ex[i], steps: 2, mark: false, before: () => t0 === null ? "Warm up first." : i !== next ? "Station " + (next + 1) + " is next." : null,
        done: () => { next++; k.tick("stations"); if (next === 4) { const s = Math.round(k.t - t0); if (s <= 480) k.tick("time"); return "Circuit complete in " + Math.floor(s / 60) + " min " + (s % 60) + " s."; } return "Done. Run to station " + (next + 1) + "."; } }); });
  },
});

defineOp({
  id: "leadership", category: H, title: "Leadership, team coordination and decisions under pressure", codes: ["OP-H2", "OP-H3", "OP-H7", "TR-B"], minutes: 20,
  envs: ["jungle", "savannah", "mountain", "agricultural"],
  briefing: ["Lead your squad through three waypoints using your orders (G move by bounds, B cover, Y regroup).", "Expect the unexpected: make a decision and report it."],
  safety: ["Keep the squad together; count them at every halt.", "Casualties come before the timetable."],
  lessons: ["Clear, short orders: what, where, when.", "Decide, act, report: a good decision now beats a perfect one too late."],
  setup(k) {
    const pts = []; let from = [k.start.x, k.start.z];
    for (let i = 0; i < 3; i++) { const p = need(k.walkSpot({ near: from, minR: 50, maxR: 90, avoid: pts, spacing: 35, road: false }), "the waypoints"); pts.push(p); from = p; }
    pts.forEach((p, i) => { k.prop(k.props.flag("orange"), ...p); k.mark(p[0], p[1], { label: "W" + (i + 1), color: "#ffd54f" }); });
    k.obj("bounds", "Move the squad by bounds (G) to each waypoint", { need: 3, weight: 3 });
    k.obj("decide", "Make the right decision when the casualty appears", { weight: 2 });
    k.obj("regroup", "Regroup (Y) and report at the last waypoint", { weight: 2 });
    let next = 0;
    k.every(() => { if (next < 3 && Math.hypot(squad.centre()[0] - pts[next][0], squad.centre()[1] - pts[next][1]) < 10 && k.dist(...pts[next]) < 12) { const used = squad.order === "hold" || squad.order === "move"; next++; if (used) k.tick("bounds"); else k.log("Waypoint " + next + " reached without a move-by-bounds order"); k.say("2IC", "At waypoint " + next + "."); if (next === 2) dilemma(); } });
    const dilemma = () => {
      const c = k.casualty(pts[1][0] + 6, pts[1][1] + 4);
      choice(k, { label: "Decision", x: pts[1][0] + 2, z: pts[1][1], prompt: "A local farmer is injured here and you are behind time. What do you do?", options: ["Medic treats, request evacuation, then continue and report the delay", "Continue on time and leave them", "Stop the whole mission and wait"], correct: 0, obj: "decide", onPick: j => { if (j === 0) k.comms.send("casevac"); return ""; } });
      void c;
    };
    k.every(() => { if (next === 3 && !k.isDone("regroup") && squad.order === "regroup") k.tick("regroup"); });
  },
});

defineOp({
  id: "vehicles", category: H, title: "Vehicle familiarization", codes: ["OP-H5", "OP-F3"], minutes: 20,
  envs: ["savannah", "camp", "desert", "village"],
  briefing: ["Get into each kind of vehicle, drive it to the marked point and bring it back, and fly your drone up and land it."],
  safety: ["Walk around the vehicle before getting in.", "Seat belts and speed limits apply in training too."],
  lessons: ["Each vehicle handles differently: tracks turn on the spot, trucks need wide turns.", "Drones: keep in sight and watch the battery."],
  setup(k) {
    const goal = need(k.walkSpot({ near: k.base, minR: 60, maxR: 120 }), "the drive point");
    k.prop(k.props.flag("orange"), ...goal); k.mark(goal[0], goal[1], { label: "Drive point", color: "#ffd54f" });
    const kinds = [["lmv", "patrol vehicle"], ["truck", "truck"], ["apc", "armoured personnel carrier"], ["ambulance", "ambulance"]];
    k.obj("drive", "Drive each kind of vehicle to the drive point", { need: kinds.length, weight: 3 });
    k.obj("drone", "Fly your drone (U) above 20 m and land it", { weight: 1 });
    const done = new Set();
    k.every(() => {
      const v = k.inVehicle(); if (!v) return;
      if (kinds.some(([t]) => t === v.type) && !done.has(v.type) && Math.hypot(v.s.x - goal[0], v.s.z - goal[1]) < 8) { done.add(v.type); k.tick("drive"); k.log("Drove the " + v.def.name + " to the drive point"); }
      if (v.ai.personal) { if (v.s.y - k.env.height(v.s.x, v.s.z) > 20) v.ai.climbed = true; if (v.ai.climbed && v.s.landed && !k.isDone("drone")) k.tick("drone"); }
    });
    k.hint("Vehicles to try: " + kinds.map(x => x[1]).join(", ") + ". Walk up to one and press E.");
  },
});

defineOp({
  id: "safety", category: H, title: "Field safety and emergency preparedness", codes: ["OP-H6", "OP-H8"], minutes: 15,
  envs: ["camp", "savannah", "village", "urban"],
  briefing: ["Find and make safe the five hazards around the base, then muster at the assembly point when the alarm sounds."],
  safety: ["Report hazards you cannot make safe; mark them.", "At the alarm, walk (don't run) to the assembly point."],
  lessons: ["Most accidents come from hazards everyone walked past.", "Know your assembly point before you need it."],
  setup(k) {
    const H5 = [["Fuel spill by the generator", "Cover with sand, keep people away"], ["Uncovered pit", "Cover and mark it"], ["Damaged cable across the path", "Isolate, mark and report"], ["Gas bottle on its side in the sun", "Stand it upright in the shade"], ["Rifle magazine left on a table (inert training)", "Hand it in to the armoury"]];
    const at = k.walkSpots(5, { near: k.base, minR: 8, maxR: 50, spacing: 10 });
    need(at.length === 5 ? at : null, "the hazards");
    k.obj("hazards", "Make the five hazards safe", { need: 5, weight: 3 });
    k.obj("muster", "Muster at the assembly point within 90 s of the alarm", { weight: 2 });
    k.obj("count", "Report everyone accounted for", { weight: 1 });
    at.forEach(([x, z], i) => { k.prop(i === 1 ? k.props.pothole(1) : k.props.cone(), x, z); work(k, { label: H5[i][0], x, z, prompt: H5[i][1], obj: "hazards", mark: false }); });
    const asm = need(k.walkSpot({ near: k.base, minR: 30, maxR: 60 }), "the assembly point");
    k.prop(k.props.sign("green"), ...asm); k.mark(asm[0], asm[1], { label: "Assembly", color: "#3fbf55" });
    let alarmAt = null;
    k.every(() => { if (alarmAt === null && k.count("hazards") >= 3) { alarmAt = k.t; k.say("Control", "ALARM! ALARM! Fire drill: everyone to the assembly point."); } if (alarmAt !== null && !k.isDone("muster") && k.dist(...asm) < 6) { if (k.t - alarmAt <= 90) k.tick("muster"); else k.log("Reached the assembly point after " + Math.round(k.t - alarmAt) + " s"); alarmAt = Infinity; } });
    k.onComms((t, d) => { if (t === "delivered" && d.key === "sitrep" && alarmAt !== null) k.tick("count"); });
  },
});

defineOp({
  id: "planning", category: H, title: "Mission planning (administrative and safety level)", codes: ["OP-H9", "OP-H10"], minutes: 15,
  envs: ["camp", "savannah", "village", "mountain"],
  briefing: ["Plan a supply move to an outlying village: choose the route, check radio coverage along it, place the medical plan, then brief the squad."],
  safety: ["Plan for the worst weather of the day.", "Every plan has a lost-communications and a casualty plan."],
  lessons: ["Check the plan on the ground: radio coverage and route conditions.", "The after-action review closes the loop: what went well, what to improve."],
  setup(k) {
    const b = need(k.flatSpot({ near: k.base, minR: 4, maxR: 30, r: 2.5 }), "the planning table");
    k.prop(k.props.table(2.4, 1.2), b[0], b[1]); k.prop(k.props.board(), b[0] + 3, b[1]);
    k.obj("route", "Choose the safest route", { weight: 2 });
    k.obj("radio", "Check radio coverage at the two route points", { need: 2, weight: 2 });
    k.obj("med", "Choose the casualty plan", { weight: 1 });
    k.obj("brief", "Brief the squad", { weight: 1 });
    choice(k, { label: "Route options", x: b[0], z: b[1] + 1.3, prompt: "Which route?", options: ["Valley road: shortest, floods after rain (rain forecast)", "Ridge track: 20 minutes longer, dry, good radio coverage", "Cross-country: no road, slow, no coverage"], correct: 1, obj: "route" });
    const rp = k.walkSpots(2, { near: b, minR: 60, maxR: 140, spacing: 50 });
    rp.forEach((p, i) => { k.prop(k.props.stake("yellow"), ...p); k.mark(p[0], p[1], { label: "RP" + (i + 1), color: "#ffd54f" });
      k.point({ label: "Route point " + (i + 1), x: p[0], z: p[1], prompt: "Check radio coverage here", use: pt => { const s = k.comms.signal(p[0], p[1]); k.unpoint(pt); k.tick("radio"); return "Signal " + Math.round(s * 100) + "% here." + (s < .3 ? " Note it: a relay or a runner is needed at this point." : ""); } }); });
    choice(k, { label: "Casualty plan", x: b[0] + 1.5, z: b[1] - 1.3, prompt: "Casualty plan for the move", options: ["Medic with the convoy, ambulance on standby, aid post informed", "Call for help if something happens", "No plan needed for a short move"], correct: 0, obj: "med" });
    k.every(() => { if (!k.isDone("brief") && k.count("radio") >= 2 && k.isDone("route") && k.isDone("med") && k.dist(b[0], b[1]) < 5 && k.squadNear(b[0], b[1], 10) >= 3) { k.tick("brief"); k.say("2IC", "Brief understood: ridge track, medic with us, relay at the low point, rally point at the ridge."); } });
    k.hint("When the plan is complete, bring the squad (Y regroup) to the planning table to brief them.");
  },
});
