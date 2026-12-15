// Logistics module (Phase 8): overview report, stock movements and levels with alerts and forecasts, asset
// availability with assignment, repairs and history, a vehicle map with simulated positions, and the workflow
// actions on the generic record views. Every value shown comes from the API (inserted as text).
"use strict";
(() => {
  const R = Records;
  const lab = (t, e) => { const l = el("label", t + " "); l.appendChild(e); return l; };
  function input(type = "text", attrs = {}) { const e = el("input"); e.type = type; Object.assign(e, attrs); return e; }
  async function select(ref, blank = "") {
    const s = el("select");
    if (blank !== null) { const o = el("option", blank); o.value = ""; s.appendChild(o); }
    (await R.refOptions(ref) || []).forEach(x => { const o = el("option", x.label); o.value = x.id; s.appendChild(o); });
    return s;
  }
  const num = v => v === "" || v == null ? null : +v;
  const counts = o => Object.entries(o || {}).map(([k, v]) => k.replace(/_/g, " ") + ": " + v).join(" · ") || "none";
  const fail = (box, e) => box.appendChild(el("p", e.message, "err"));

  // ---- overview ------------------------------------------------------------------------------------------------------
  async function overview(box) {
    let r; try { r = await api("/api/logistics/report"); } catch (e) { return fail(box, e); }
    box.appendChild(el("p", "Stock value " + r.stock_value + " · " + r.reorder_count + " item(s) to reorder · " + r.pending_adjustments + " adjustment(s) waiting for approval",
      r.reorder_count || r.pending_adjustments ? "bad" : "ok"));
    box.appendChild(el("p", "Requisitions: " + counts(r.requisitions) + " · Vehicles: " + counts(r.vehicles) + " · Maintenance due in 7 days: " + r.maintenance_due_7d +
      " · Open repairs: " + r.repairs_open + " · Service cost (30 days): " + r.service_cost_30d));
    box.appendChild(el("p", "Movements in 30 days: " + counts(r.movements_30d), "muted"));
    const t = el("table"); row(t, ["Stock no.", "Item", "On hand", "Minimum", "Value", "Daily use", "Days of cover", "Status"]);
    r.stock.forEach(s => { const tr = row(t, [s.sku, s.name, s.on_hand + " " + s.unit, s.min_level, s.value, s.daily_use, s.days_of_cover ?? "-", s.reorder ? "Reorder: " + s.reason : "OK"]); if (s.reorder) tr.classList.add("bad"); });
    if (!r.stock.length) row(t, ["No stock items yet."]);
    box.appendChild(t);
    if (r.fuel_30d.length) {
      const f = el("table"); row(f, ["Vehicle", "Fuel/energy (30 days)", "Per 100 km"]);
      r.fuel_30d.forEach(x => row(f, [x.reg_no, x.amount, x.per_100km ?? "-"])); box.append(el("h3", "Fuel"), f);
    }
    box.appendChild(el("p", r.explanation, "muted"));
  }

  // ---- stock movements -----------------------------------------------------------------------------------------------
  async function movement(box) {
    const kind = el("select");
    ["receipt", "issue", "transfer", "return", "adjustment"].forEach(k => { const o = el("option", k[0].toUpperCase() + k.slice(1)); o.value = k; kind.appendChild(o); });
    const [item, from, to, person] = await Promise.all([select("stock_items", null), select("storage_locations"), select("storage_locations"), select("personnel", "-")]);
    const qty = input("number", { step: "any" }), ref = input("text", { maxLength: 60 }), why = input("text", { maxLength: 300 });
    const msg = el("p", "", "muted"), save = button("Save movement", async () => {
      msg.className = "muted"; msg.textContent = "";
      try {
        const m = await R.post("/api/stock/movements", { kind: kind.value, item_id: +item.value, quantity: num(qty.value), from_location_id: num(from.value),
          to_location_id: num(to.value), personnel_id: num(person.value), reference: ref.value, reason: why.value });
        msg.className = m.status === "pending" ? "bad" : "ok";
        msg.textContent = m.status === "pending" ? "Recorded. This adjustment is important and waits for approval by someone else." : "Posted.";
        levels(out, +item.value);
      } catch (e) { msg.className = "err"; msg.textContent = e.message; }
    }, "");
    const hint = () => { from.disabled = !["issue", "transfer"].includes(kind.value); to.disabled = kind.value === "issue"; };
    kind.onchange = hint; hint();
    const out = el("div");
    item.onchange = () => levels(out, +item.value);
    box.append(el("p", "Adjustments: signed quantity at the location they correct. Large adjustments wait for approval.", "muted"),
      lab("Kind", kind), lab("Item", item), lab("Quantity", qty), lab("From", from), lab("To", to), lab("Issued to / returned by", person),
      lab("Reference", ref), lab("Reason", why), save, msg, out);
    if (item.value) levels(out, +item.value);
  }
  async function levels(out, itemId) {
    out.textContent = "";
    try {
      const [lv, f] = await Promise.all([api("/api/stock/levels?item_id=" + itemId), api("/api/stock/items/" + itemId + "/forecast")]);
      const t = el("table"); row(t, ["Location", "Quantity"]); lv.forEach(x => row(t, [x.location, x.quantity + " " + x.unit]));
      if (!lv.length) row(t, ["No stock held."]);
      out.append(el("h3", f.sku + " " + f.name), t, el("p", "Forecast: " + f.explanation + " " + (f.reorder ? "Reorder: " + f.reason + "." : "No reorder needed."), f.reorder ? "bad" : "ok"));
    } catch (e) { fail(out, e); }
  }

  async function alerts(box) {
    let a; try { a = await api("/api/stock/alerts"); } catch (e) { return fail(box, e); }
    const t = el("table"); row(t, ["Stock no.", "Item", "On hand", "Daily use", "Runs out", "Why", "Suggested order"]);
    a.forEach(x => row(t, [x.sku, x.name, x.on_hand + " " + x.unit, x.daily_use, x.stockout_on || "-", x.reason, x.suggested_order ?? "-"]));
    if (!a.length) row(t, ["No stock alerts."]);
    box.append(el("p", "Items at or below their minimum, or forecast to run out before a reorder could arrive (lead time + 7 days).", "muted"), t);
  }

  // ---- assets ---------------------------------------------------------------------------------------------------------
  async function assets(box) {
    box.textContent = "";
    let r; try { r = await api("/api/assets/availability"); } catch (e) { return fail(box, e); }
    box.appendChild(el("p", "Assets: " + counts(r.counts)));
    const t = el("table"); row(t, ["Inventory no.", "Kind", "Category", "Condition", "Location", "Availability", ""]);
    r.items.forEach(i => {
      const acts = el("td");
      if (can("equipment.manage")) {
        if (i.state === "available") acts.appendChild(button("Issue", async () => {
          const p = await select("personnel", null), note = input("text", { maxLength: 200 });
          R.dialog("Issue " + i.label, b => b.append(lab("To", p), lab("Note", note)), () => R.post("/api/equipment/" + i.id + "/assign", { personnel_id: +p.value, note: note.value }).then(() => assets(box)), "Issue");
        }));
        if (i.state === "assigned") acts.appendChild(button("Return", async () => { try { await R.post("/api/equipment/" + i.id + "/return", {}); assets(box); } catch (e) { alert(e.message); } }));
      }
      acts.appendChild(button("Report fault", () => {
        const d = input("text", { maxLength: 300 }), oos = input("checkbox"), pr = el("select");
        ["normal", "high", "low"].forEach(k => { const o = el("option", k); o.value = k; pr.appendChild(o); });
        R.dialog("Report a fault on " + i.label, b => b.append(lab("What is wrong", d), lab("Priority", pr), lab("Cannot be used until repaired", oos)),
          () => R.post("/api/repairs", { equipment_id: i.id, description: d.value, priority: pr.value, out_of_service: oos.checked }).then(() => assets(box)), "Report");
      }));
      acts.appendChild(button("History", () => history(i)));
      const tr = row(t, [i.label, i.kind, i.category.replace(/_/g, " "), i.condition, i.location || "-", i.text]); tr.appendChild(acts);
    });
    if (!r.items.length) row(t, ["No equipment records yet."]);
    box.appendChild(t);
  }
  async function history(i) {
    let h; try { h = await api("/api/equipment/" + i.id + "/history"); } catch (e) { return alert(e.message); }
    R.dialog("Service history: " + i.label, b => {
      b.appendChild(el("p", h.item.text + " · service cost " + h.service_cost));
      const t = el("table"); row(t, ["When", "What", "Detail"]); h.events.forEach(x => row(t, [when(x.at), x.type, x.text]));
      if (!h.events.length) row(t, ["Nothing recorded yet."]);
      b.appendChild(t);
    }, null);
  }

  // ---- vehicle map ----------------------------------------------------------------------------------------------------
  const SVGNS = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  async function vehicles(box) {
    const at = input("datetime-local"), go = button("Show", () => draw(), "ghost"), out = el("div");
    box.append(el("p", "Vehicle positions on the fictional site map: moving along a planned trip (simulated), or parked where the last trip ended.", "muted"), lab("Time", at), go, out);
    async function draw() {
      out.textContent = "";
      let r; try { r = await api("/api/vehicles/positions" + (at.value ? "?at=" + encodeURIComponent(new Date(at.value).toISOString()) : "")); } catch (e) { return fail(out, e); }
      const pts = Object.values(r.site), xs = pts.map(p => p.x), zs = pts.map(p => p.z);
      const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 2.6, z0 = Math.min(...zs) - 1, z1 = Math.max(...zs) + 1, k = 60;
      const X = x => (x - x0) * k, Y = z => (z1 - z) * k;
      const s = svg("svg", { viewBox: `0 0 ${(x1 - x0) * k} ${(z1 - z0) * k}`, width: "100%", style: "max-width:640px;background:#1b2416;border-radius:6px", role: "img", "aria-label": "Site map" });
      Object.values(r.site).forEach(p => {
        s.append(svg("circle", { cx: X(p.x), cy: Y(p.z), r: 6, fill: "#6f8a4a" }));
        const tx = svg("text", { x: X(p.x) + 9, y: Y(p.z) + 4, fill: "#cfd8c0", "font-size": 12 }); tx.textContent = p.label; s.append(tx);
      });
      r.vehicles.forEach(v => {
        s.append(svg("rect", { x: X(v.x) - 5, y: Y(v.z) - 5, width: 10, height: 10, fill: v.status === "moving" ? "#f0b030" : "#8fb3d9" }));
        const tx = svg("text", { x: X(v.x) - 5, y: Y(v.z) - 9, fill: "#f0e6c8", "font-size": 11 }); tx.textContent = v.reg_no; s.append(tx);
      });
      const t = el("table"); row(t, ["Vehicle", "Status", "Where"]);
      r.vehicles.forEach(v => row(t, [v.reg_no, v.status, v.status === "moving" ? v.trip + ": " + r.site[v.from].label + " → " + r.site[v.to].label + " (" + Math.round(v.progress * 100) + "%)" : r.site[v.at].label]));
      if (!r.vehicles.length) row(t, ["No vehicles yet."]);
      out.append(el("p", "At " + when(r.at)), s, t);
    }
    draw();
  }

  // ---- workflow actions on the record views ----------------------------------------------------------------------------
  const act = (text, url, reload, body) => button(text, async () => { try { await R.post(url, typeof body === "function" ? body() : body || {}); reload(); } catch (e) { alert(e.message); } });
  R.actions.stock_movements = (m, reload) => m.status === "pending" && can("logistics.approve")
    ? [act("Approve", "/api/stock/movements/" + m.id + "/approve", reload), act("Reject", "/api/stock/movements/" + m.id + "/reject", reload)] : [];
  R.actions.requisitions = (r, reload) => {
    const out = [];
    if (r.status === "draft" && can("logistics.manage")) out.push(act("Submit", "/api/requisitions/" + r.id + "/submit", reload));
    if (r.status === "submitted" && can("logistics.approve")) out.push(act("Approve", "/api/requisitions/" + r.id + "/approve", reload, () => ({ note: prompt("Note (optional)") || "" })),
      act("Reject", "/api/requisitions/" + r.id + "/reject", reload, () => ({ note: prompt("Reason") || "" })));
    if (r.status === "approved" && can("logistics.manage")) out.push(button("Order", async () => {
      const sup = await select("suppliers", null), cost = input("number", { step: "any", min: 0 }), exp = input("date");
      R.dialog("Order requisition #" + r.id, b => b.append(lab("Supplier", sup), lab("Unit cost", cost), lab("Expected (optional)", exp)),
        () => R.post("/api/requisitions/" + r.id + "/order", { supplier_id: +sup.value, unit_cost: +cost.value || 0, expected_on: exp.value || null }).then(reload), "Order");
    }));
    return out;
  };
  R.actions.purchase_orders = (po, reload) => {
    if (!["ordered", "part_delivered"].includes(po.status)) return [];
    const out = [];
    if (can("logistics.manage")) out.push(button("Receive", async () => {
      const q = input("number", { step: "any", min: 0 }), loc = await select("storage_locations", null), note = input("text", { maxLength: 200 });
      R.dialog("Receive against " + po.number, b => b.append(lab("Quantity", q), lab("Into location", loc), lab("Note", note)),
        () => R.post("/api/purchase-orders/" + po.id + "/deliveries", { quantity: +q.value, location_id: +loc.value, note: note.value }).then(reload), "Receive");
    }));
    if (po.status === "ordered" && can("logistics.approve")) out.push(act("Cancel", "/api/purchase-orders/" + po.id + "/cancel", reload, () => ({ note: prompt("Reason") || "" })));
    return out;
  };
  R.actions.repair_requests = (rp, reload) => ["open", "in_progress"].includes(rp.status) && can("maintenance.manage") ? [button("Complete", () => {
    const c = input("number", { step: "any", min: 0 }), res = input("text", { maxLength: 300 });
    R.dialog("Complete repair #" + rp.id, b => b.append(lab("Cost", c), lab("What was done", res)),
      () => R.post("/api/repairs/" + rp.id + "/complete", { cost: +c.value || 0, resolution: res.value }).then(reload), "Complete");
  })] : [];
  R.actions.maintenance_plans = (p, reload) => can("maintenance.manage") && p.active ? [button("Done", () => {
    const c = input("number", { step: "any", min: 0 }), n = input("text", { maxLength: 200 });
    R.dialog("Maintenance done: " + p.task, b => b.append(lab("Cost", c), lab("Note", n)), () => R.post("/api/maintenance-plans/" + p.id + "/done", { cost: +c.value || 0, note: n.value }).then(reload), "Record");
  })] : [];
  R.actions.vehicle_trips = (t, reload) => t.status === "planned" && can("logistics.manage") ? [act("Complete", "/api/vehicle-trips/" + t.id + "/complete", reload)] : [];

  R.views.Logistics = [
    { key: "overview", title: "Overview", render: overview },
    { key: "movement", title: "Record movement", render: movement, perm: "logistics.manage" },
    { key: "alerts", title: "Stock alerts", render: alerts },
    { key: "assets", title: "Assets", render: assets, perm: "equipment.read" },
    { key: "map", title: "Vehicle map", render: vehicles },
  ];
})();
