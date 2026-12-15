// Engineering, medical support and emergency coordination (Phase 9): condition report, inspection checklists,
// work-order completion with materials, medical summary and cover, referral transport, staff reporting forms,
// resource availability and an incident board (situation reports, committed resources, status, report).
// Everything is fictional; every value shown comes from the API (inserted as text).
"use strict";
(() => {
  const R = Records;
  const lab = (t, e) => { const l = el("label", t + " "); l.appendChild(e); return l; };
  function input(type = "text", attrs = {}) { const e = el("input"); e.type = type; Object.assign(e, attrs); return e; }
  function choice(map, blank) {
    const s = el("select");
    if (blank != null) { const o = el("option", blank); o.value = ""; s.appendChild(o); }
    Object.entries(map).forEach(([k, v]) => { const o = el("option", v); o.value = k; s.appendChild(o); });
    return s;
  }
  async function select(ref, blank = "") {
    const s = el("select");
    if (blank !== null) { const o = el("option", blank); o.value = ""; s.appendChild(o); }
    (await R.refOptions(ref) || []).forEach(x => { const o = el("option", x.label); o.value = x.id; s.appendChild(o); });
    return s;
  }
  const num = v => v === "" || v == null ? null : +v;
  const counts = o => Object.entries(o || {}).map(([k, v]) => k.replace(/_/g, " ") + ": " + v).join(" · ") || "none";
  const fail = (box, e) => box.appendChild(el("p", e.message, "err"));
  const say = (msg, cls, text) => { msg.className = cls; msg.textContent = text; };
  const act = (text, url, reload, body) => button(text, async () => { try { await R.post(url, typeof body === "function" ? body() : body || {}); reload(); } catch (e) { alert(e.message); } });
  const SITES = { "": "-", depot: "Depot", camp: "Camp", range: "Range", health: "Health centre", town: "Town", water: "Water point", workshop: "Workshop" };

  // ---- engineering --------------------------------------------------------------------------------------------------
  async function report(box) {
    let r; try { r = await api("/api/engineering/report"); } catch (e) { return fail(box, e); }
    box.appendChild(el("p", r.overdue_inspections + " inspection(s) due or never done · " + r.alarms + " reading alarm(s) or warning(s) · " + r.open_work +
      " open work order(s) · Work in 30 days: " + r.work_hours_30d + " h, cost " + r.work_cost_30d, r.overdue_inspections || r.alarms ? "bad" : "ok"));
    const k = el("table"); row(k, ["Kind", "Assets", "Good", "Fair", "Poor", "Critical", "Not inspected", "Restricted", "Closed"]);
    Object.entries(r.by_kind).forEach(([n, v]) => row(k, [n.replace(/_/g, " "), v.assets, v.good, v.fair, v.poor, v.critical, v.unknown, v.restricted, v.closed]));
    const t = el("table"); row(t, ["Code", "Name", "Kind", "Condition", "Score", "Status", "Next inspection", "Readings", "Open work"]);
    r.assets.forEach(a => {
      const tr = row(t, [a.code, a.name, a.kind.replace(/_/g, " "), a.condition, a.score ?? "-", a.status, a.inspection_due, a.alarms.join("; ") || (a.readings ? "OK" : "no readings"), a.open_work]);
      if (a.status !== "operational" || a.alarms.length || ["poor", "critical"].includes(a.condition)) tr.classList.add("bad");
    });
    if (!r.assets.length) row(t, ["No infrastructure registered yet."]);
    box.append(k, t, el("p", r.explanation, "muted"));
  }

  async function inspect(box) {
    let lists; try { lists = await api("/api/engineering/checklists"); } catch (e) { return fail(box, e); }
    const assets = await api("/api/r/infrastructure_assets?limit=100").then(x => x.items || x).catch(() => []);
    if (!assets.length) return box.appendChild(el("p", "Register infrastructure first.", "muted"));
    const asset = el("select");
    assets.forEach(a => { const o = el("option", a.code + " " + a.name); o.value = a.id; o.dataset.kind = a.kind; asset.appendChild(o); });
    const day = input("date", { value: new Date().toISOString().slice(0, 10) }), findings = el("textarea"); findings.rows = 2; findings.maxLength = 4000;
    const checks = el("div"), msg = el("p", "", "muted"), out = el("div");
    const RATE = { 3: "3 good", 2: "2 fair", 1: "1 poor", 0: "0 failed" };
    let rates = {};
    const draw = () => {
      const kind = asset.selectedOptions[0].dataset.kind, list = lists[kind];
      checks.replaceChildren(el("p", list.label + ": inspect every " + list.every_days + " days. Critical checks rated 0 close the asset.", "muted"));
      rates = {};
      list.checks.forEach(c => { const s = el("select"); [3, 2, 1, 0].forEach(k => { const o = el("option", RATE[k]); o.value = k; s.appendChild(o); }); s.dataset.check = c.key; rates[c.key] = s; checks.appendChild(lab(c.label + (c.critical ? " (critical)" : ""), s)); });
    };
    asset.onchange = draw; draw();
    const save = button("Save inspection", async () => {
      say(msg, "muted", ""); out.replaceChildren();
      try {
        const ratings = Object.fromEntries(Object.entries(rates).map(([k, s]) => [k, +s.value]));
        const r = await R.post("/api/r/infrastructure_inspections", { asset_id: +asset.value, day: day.value, ratings, findings: findings.value });
        say(msg, ["poor", "critical"].includes(r.condition) ? "bad" : "ok", "Score " + r.score + "%: " + r.condition + ". " + r.recommendation);
        const t = el("table"); row(t, ["Check", "Rating", "%", "Critical"]);
        r.breakdown.forEach(p => row(t, [p.label, p.rating, p.percent, p.critical ? "yes" : ""])); out.appendChild(t);
      } catch (e) { say(msg, "err", e.message); }
    }, "");
    box.append(lab("Asset", asset), lab("Day", day), checks, lab("Findings", findings), save, msg, out);
  }

  R.actions.work_orders = (w, reload) => ["open", "in_progress"].includes(w.status) && can("engineering.manage") ? [button("Complete", async () => {
    const h = input("number", { step: "any", min: 0 }), c = input("number", { step: "any", min: 0 }), res = input("text", { maxLength: 300 });
    const restore = choice({ operational: "Operational", restricted: "Restricted" }, "Leave status");
    const [item, loc] = await Promise.all([select("stock_items", "No material"), select("storage_locations", "-")]);
    const q = input("number", { step: "any", min: 0 });
    R.dialog("Complete work order: " + w.title, b => b.append(lab("Hours", h), lab("Cost", c), lab("What was done", res), lab("Asset becomes", restore),
      el("p", "Material taken from stock (optional)", "muted"), lab("Item", item), lab("Quantity", q), lab("From location", loc)),
      () => R.post("/api/work-orders/" + w.id + "/complete", { hours: +h.value || 0, cost: +c.value || 0, resolution: res.value, restore: restore.value || null,
        materials: item.value ? [{ item_id: +item.value, quantity: +q.value, location_id: num(loc.value) }] : [] }).then(reload), "Complete");
  })] : [];

  // ---- medical -------------------------------------------------------------------------------------------------------
  async function medSummary(box) {
    let r; try { r = await api("/api/medical/summary"); } catch (e) { return fail(box, e); }
    box.append(el("p", "Incidents in 30 days by kind: " + counts(r.incidents_30d.kind) + " · severity: " + counts(r.incidents_30d.severity) + " · outcome: " + counts(r.incidents_30d.outcome)),
      el("p", "Open requests: " + r.open_requests + " · Open referrals: " + r.open_referrals + " · Medical equipment: " + counts(r.medical_equipment)));
    const b = el("table"); row(b, ["Facility", "Beds", "Free", "Status"]);
    r.beds.forEach(x => { const tr = row(b, [x.facility, x.beds_total, x.beds_available, x.status]); if (!x.beds_available || x.status !== "open") tr.classList.add("bad"); });
    if (!r.beds.length) row(b, ["No medical facility status recorded."]);
    const s = el("table"); row(s, ["Stock no.", "Medical supply", "On hand", "Minimum"]);
    r.medical_stock.forEach(x => { const tr = row(s, [x.sku, x.name, x.on_hand, x.min_level]); if (x.low) tr.classList.add("bad"); });
    if (!r.medical_stock.length) row(s, ["No medical stock items."]);
    box.append(el("h3", "Facilities"), b, el("h3", "Supplies"), s, el("p", "Counts only: incident details stay in the protected medical records.", "muted"));
  }

  async function cover(box) {
    const day = input("date", { value: new Date().toISOString().slice(0, 10) }), out = el("div");
    const draw = async () => {
      out.replaceChildren();
      let r; try { r = await api("/api/medical/cover?day=" + day.value); } catch (e) { return fail(out, e); }
      if (!r.facilities.length) out.appendChild(el("p", "No medical facilities.", "muted"));
      r.facilities.forEach(f => {
        out.appendChild(el("h3", f.facility + ": " + f.hours_covered + " h on duty" + (f.gap ? " (gaps)" : ""), f.gap ? "bad" : "ok"));
        const t = el("table"); row(t, ["Service no.", "Name", "From", "To"]);
        f.shifts.forEach(s => row(t, [s.service_no, s.name, when(s.from), when(s.to)])); if (!f.shifts.length) row(t, ["Nobody on duty."]);
        out.appendChild(t);
      });
      out.appendChild(el("p", r.explanation, "muted"));
    };
    day.onchange = draw; box.append(lab("Day", day), out); draw();
  }

  R.actions.referrals = (r, reload) => ["requested", "accepted"].includes(r.status) && can("medical.manage") ? [button("Book transport", () => {
    const o = choice(SITES), d = choice(SITES); o.value = "camp"; d.value = "health";
    R.dialog("Transport for referral #" + r.id, b => b.append(el("p", "The first free ambulance is booked as a vehicle trip.", "muted"), lab("From", o), lab("To", d)),
      () => R.post("/api/referrals/" + r.id + "/transport", { origin: o.value, destination: d.value }).then(reload), "Book");
  })] : [];

  // ---- forms any staff member may use (in the Personnel module) ------------------------------------------------------------
  async function reportForms(box) {
    const p = await select("personnel", "-"), where = input("text", { maxLength: 120 }), brief = input("text", { maxLength: 200 });
    const kind = choice({ injury: "Injury", illness: "Illness", heat: "Heat illness", other: "Other" }), sev = choice({ minor: "Minor", moderate: "Moderate", serious: "Serious" });
    const m1 = el("p", "", "muted");
    const rep = button("Report to medical staff", async () => {
      try { await R.post("/api/medical/incidents/report", { personnel_id: num(p.value), location: where.value, kind: kind.value, severity: sev.value, brief: brief.value });
        say(m1, "ok", "Reported to medical staff. Details are kept by them."); brief.value = ""; } catch (e) { say(m1, "err", e.message); }
    }, "");
    const rk = choice({ consultation: "Consultation", supplies: "Supplies", event_cover: "Cover for an event", transport: "Transport" }), rd = input("text", { maxLength: 300 });
    const m2 = el("p", "", "muted"), mine = el("div");
    const listMine = async () => {
      const t = el("table"); row(t, ["Requested", "Kind", "Details", "Status", "Response"]);
      (await api("/api/medical/requests/mine").catch(() => [])).forEach(x => row(t, [when(x.created_at), x.kind.replace(/_/g, " "), x.details, x.status, x.response || "-"]));
      mine.replaceChildren(t);
    };
    const req = button("Send request", async () => {
      try { await R.post("/api/medical/requests", { kind: rk.value, details: rd.value }); say(m2, "ok", "Request sent."); rd.value = ""; listMine(); } catch (e) { say(m2, "err", e.message); }
    }, "");
    const assets = await api("/api/r/infrastructure_assets?limit=100").then(x => x.items || x).catch(() => null);
    box.append(el("h3", "Report an injury or illness"), lab("Person", p), lab("Kind", kind), lab("Severity", sev), lab("Where", where), lab("What happened", brief), rep, m1,
      el("h3", "Medical request"), lab("Kind", rk), lab("Details", rd), req, m2, mine);
    listMine();
    if (assets && assets.length) {
      const a = el("select"); assets.forEach(x => { const o = el("option", x.code + " " + x.name); o.value = x.id; a.appendChild(o); });
      const title = input("text", { maxLength: 120 }), pr = choice({ normal: "Normal", low: "Low", high: "High", urgent: "Urgent" }), m3 = el("p", "", "muted");
      box.append(el("h3", "Request maintenance"), lab("Infrastructure", a), lab("Problem", title), lab("Priority", pr), button("Send to engineers", async () => {
        try { await R.post("/api/work-orders/request", { asset_id: +a.value, title: title.value, priority: pr.value }); say(m3, "ok", "Work order opened."); title.value = ""; } catch (e) { say(m3, "err", e.message); }
      }, ""), m3);
    }
  }

  // ---- emergency -----------------------------------------------------------------------------------------------------------
  async function resources(box) {
    let r; try { r = await api("/api/emergency/resources"); } catch (e) { return fail(box, e); }
    const t = el("table"); row(t, ["Resource", "Available", "Total"]);
    Object.entries(r.vehicles).forEach(([k, v]) => row(t, ["Vehicles: " + k.replace(/_/g, " "), v.available, v.total]));
    Object.entries(r.equipment).forEach(([k, v]) => row(t, ["Equipment: " + k.replace(/_/g, " "), v.available, v.total]));
    Object.entries(r.stock).forEach(([k, v]) => row(t, ["Stock: " + k, v, ""]));
    row(t, ["Shelter places", r.shelter_places.free, r.shelter_places.capacity]); row(t, ["Medical beds free", r.medical_beds_free, ""]);
    box.append(el("p", "At " + when(r.at)), t);
    if (r.infrastructure_out_of_use.length) {
      const o = el("table"); row(o, ["Infrastructure out of use", "Name", "Status"]);
      r.infrastructure_out_of_use.forEach(x => row(o, [x.code, x.name, x.status]).classList.add("bad")); box.appendChild(o);
    }
  }

  async function board(box) {
    const incs = await api("/api/r/emergency_incidents?limit=100").then(x => x.items || x).catch(() => []);
    if (!incs.length) return box.appendChild(el("p", "No incidents. Register a fictional exercise incident under Incidents.", "muted"));
    const pick = el("select"); incs.forEach(i => { const o = el("option", i.code + " " + i.title + " (" + i.status + ")"); o.value = i.id; pick.appendChild(o); });
    const out = el("div");
    const draw = async () => {
      out.replaceChildren();
      let r; try { r = await api("/api/emergency/incidents/" + pick.value + "/report"); } catch (e) { return fail(out, e); }
      const i = r.incident, reload = draw;
      pick.selectedOptions[0].textContent = i.code + " " + i.title + " (" + i.status + ")";
      out.appendChild(el("h3", i.code + " · " + r.kind + " · level " + i.level + " · " + i.status + (i.exercise ? " · exercise (fictional)" : "")));
      if (r.latest) {
        out.appendChild(el("p", "Latest situation: " + r.latest.affected + " affected, " + r.latest.displaced + " displaced, " + r.latest.injured + " injured, access " + r.latest.access +
          ". Needs: " + counts(r.latest.needs)));
        const a = el("table"); row(a, ["Points", "Why"]); r.latest.assessment.forEach(f => row(a, [f.points, f.text])); out.appendChild(a);
      }
      out.appendChild(el("p", "Level history: " + (r.levels.map(l => l.level).join(" → ") || "none") + " · Recovery: " +
        (r.recovery.tasks ? r.recovery.done + "/" + r.recovery.tasks + " tasks, " + r.recovery.progress + "%" : "no tasks") + " · Medical (by severity): " + counts(r.medical)));
      if (can("emergency.manage") && i.status !== "closed") {
        const bar = el("div", "", "actions");
        bar.append(button("Situation report", () => sitrep(i, reload)), button("Commit resource", () => commit(i, reload)));
        const next = { reported: ["assessing", "responding"], assessing: ["responding"], responding: ["recovering"], recovering: ["responding", "closed"] }[i.status] || [];
        next.forEach(s => bar.appendChild(s === "closed" ? button("Close", () => {
          const l = el("textarea"); l.rows = 3; l.placeholder = "Lessons identified (required)";
          R.dialog("Close " + i.code, b => b.appendChild(l), () => R.post("/api/emergency/incidents/" + i.id + "/status", { status: "closed", lessons: l.value }).then(reload), "Close");
        }) : act("Set " + s, "/api/emergency/incidents/" + i.id + "/status", reload, { status: s })));
        out.appendChild(bar);
      }
      const rt = el("table"); row(rt, ["Committed", "Kind", "Quantity", "Status", ""]);
      r.resources.forEach(x => {
        const tr = row(rt, [x.description, x.kind, x.quantity, x.status, ""]);
        if (x.status === "assigned" && can("emergency.manage") && i.status !== "closed") tr.lastChild.appendChild(act("Release", "/api/incident-resources/" + x.id + "/release", reload));
      });
      if (!r.resources.length) row(rt, ["Nothing committed yet."]);
      const tl = el("table"); row(tl, ["When", "Event"]); r.timeline.forEach(e => row(tl, [when(e.at), e.summary]));
      out.append(el("h3", "Resources"), rt, el("h3", "Timeline"), tl);
      if (r.lessons) out.append(el("h3", "Lessons identified"), el("p", r.lessons));
    };
    pick.onchange = draw; box.append(lab("Incident", pick), out); draw();
  }

  async function sitrep(i, reload) {
    const n = () => input("number", { min: 0, value: 0 }), aff = n(), dis = n(), inj = n(), water = n(), places = n();
    const access = choice({ open: "Open", limited: "Limited", cut: "Cut" }), dmg = await select("infrastructure_assets", null), sum = el("textarea");
    dmg.multiple = true; [...dmg.options].forEach(o => { o.selected = false; }); dmg.size = Math.min(5, dmg.options.length || 1); sum.rows = 2;
    R.dialog("Situation report: " + i.code, b => b.append(lab("Affected", aff), lab("Displaced", dis), lab("Injured", inj), lab("Access", access),
      lab("Damaged infrastructure", dmg), lab("Water needed (litres)", water), lab("Shelter places needed", places), lab("Summary", sum),
      el("p", "The level is computed from these figures and explained.", "muted")),
      () => R.post("/api/emergency/incidents/" + i.id + "/sitreps", { affected: +aff.value, displaced: +dis.value, injured: +inj.value, access: access.value,
        damaged_assets: [...dmg.selectedOptions].map(o => +o.value), needs: { water_litres: +water.value, shelter_places: +places.value }, summary: sum.value }).then(reload), "Submit");
  }

  async function commit(i, reload) {
    const kind = choice({ vehicle: "Vehicle (books a trip)", stock: "Stock (issued)", equipment: "Equipment", shelter: "Shelter", team: "Team" });
    const [item, loc, shelter, equip] = await Promise.all([select("stock_items", null), select("storage_locations", null), select("shelters", null), select("equipment", null)]);
    const cat = choice({ truck: "Truck", water_tanker: "Water tanker", utility: "Utility", bus: "Bus", ambulance: "Ambulance", light: "Light vehicle" }, "Any");
    const o = choice(SITES), d = choice(SITES), q = input("number", { step: "any", min: 0, value: 1 }), desc = input("text", { maxLength: 200 });
    o.value = "depot"; d.value = i.site || "camp";
    const parts = { vehicle: [lab("Vehicle type", cat), lab("From", o), lab("To", d)], stock: [lab("Item", item), lab("Quantity", q), lab("From location", loc)],
      equipment: [lab("Item", equip)], shelter: [lab("Shelter", shelter)], team: [] };
    const area = el("div");
    const show = () => area.replaceChildren(...parts[kind.value]);
    kind.onchange = show; show();
    R.dialog("Commit to " + i.code, b => b.append(lab("Resource", kind), area, lab("Description", desc)), () => {
      const k = kind.value, body = { kind: k, description: desc.value };
      if (k === "vehicle") Object.assign(body, { origin: o.value, destination: d.value, categories: cat.value ? [cat.value] : [] });
      if (k === "stock") Object.assign(body, { ref_id: +item.value, quantity: +q.value, location_id: +loc.value });
      if (k === "equipment") body.ref_id = +equip.value;
      if (k === "shelter") body.ref_id = +shelter.value;
      return R.post("/api/emergency/incidents/" + i.id + "/resources", body).then(reload);
    }, "Commit");
  }
  R.actions.incident_resources = (x, reload) => x.status === "assigned" && can("emergency.manage") ? [act("Release", "/api/incident-resources/" + x.id + "/release", reload)] : [];

  R.views.Engineering = [
    { key: "report", title: "Condition report", render: report },
    { key: "inspect", title: "Inspect", render: inspect, perm: "engineering.manage" },
  ];
  R.views.Medical = [
    { key: "summary", title: "Summary", render: medSummary },
    { key: "cover", title: "Medical cover", render: cover },
  ];
  R.views.Emergency = [
    { key: "board", title: "Incident board", render: board },
    { key: "resources", title: "Resource availability", render: resources },
  ];
  (R.views.Personnel = R.views.Personnel || []).push({ key: "report", title: "Report and request", render: reportForms });
})();
