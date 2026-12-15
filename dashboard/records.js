// Generic record views built from /api/meta/resources: a table with search, filters and paging, a create/edit form,
// delete where allowed, and per-resource actions supplied by module scripts (training.js, ...).
// Everything from the server is inserted with textContent.
"use strict";
const Records = (() => {
  let meta = [];
  const actions = {};      // resource name -> (record, reload) => [buttons]
  const views = {};        // module name -> [{key, title, render(container)}] custom views
  const formatters = {};   // resource name -> {field: (value, record) => text}
  const refCache = {};
  // read-only id columns shown by name
  const READONLY_REFS = { trainee_id: "trainees", assessment_id: "assessments", scenario_id: "scenarios", course_id: "courses",
    session_id: "course_sessions", assessor_id: "users", reviewer_id: "users", recorded_by: "users", assigned_by: "users",
    created_by: "users", approved_by: "users", issued_by: "users",
    // Phase 6 and 8 records
    personnel_id: "personnel", updated_by: "users", decided_by: "users", requested_by: "users", received_by: "users", by_id: "users",
    item_id: "stock_items", from_location_id: "storage_locations", to_location_id: "storage_locations", location_id: "storage_locations",
    requisition_id: "requisitions", supplier_id: "suppliers", order_id: "purchase_orders", equipment_id: "equipment", vehicle_id: "vehicles",
    // Phase 9 records
    inspector_id: "users", handled_by: "users", trip_id: "vehicle_trips", movement_id: "stock_movements", asset_id: "infrastructure_assets",
    // Phase 10 records
    household_id: "households", distribution_id: "distributions", evacuation_id: "evacuations", medical_request_id: "medical_requests" };

  // References to tables that are not declared resources use their own endpoints
  const REF_SOURCES = {
    trainees: { url: "/api/trainees", label: t => t.name },
    users: { url: "/api/users", label: u => u.display_name ? u.display_name + " (" + u.username + ")" : u.username },
    departments: { url: "/api/departments", label: d => d.name },
    exercises: { url: "/api/exercises", label: e => "#" + e.id + " " + e.title },
    equipment: { url: "/api/equipment", label: e => e.label + " (" + e.kind + ")" },
  };

  async function load() { meta = await api("/api/meta/resources"); return meta; }
  const get = name => meta.find(m => m.name === name);
  // a view's `perm` may be one permission or a list (any of them)
  const allowed = v => !v.perm || [].concat(v.perm).some(p => can(p));
  // modules with resources this account can read, plus view-only modules marked `always` (learning for every account)
  const modules = () => [...new Set([...meta.map(m => m.module),
    ...Object.keys(views).filter(k => (views[k] || []).some(v => v.always && allowed(v)))])];

  async function refOptions(ref) {
    if (refCache[ref]) return refCache[ref];
    let items = [];
    try {
      if (REF_SOURCES[ref]) {
        const list = await api(REF_SOURCES[ref].url);
        items = list.map(x => ({ id: x.id, label: REF_SOURCES[ref].label(x) }));
      } else {
        const m = get(ref);
        const res = await api("/api/r/" + ref + "?limit=500");
        items = res.items.map(x => ({ id: x.id, label: String(x[m ? m.label : "id"] ?? x.id) + (x.title && m && m.label !== "title" ? " " + x.title : "") }));
      }
    } catch (e) { items = null; }   // no permission to list them: the form falls back to typing a number
    return (refCache[ref] = items);
  }
  const clearRefs = () => Object.keys(refCache).forEach(k => delete refCache[k]);

  function fmt(m, f, v, rec) {
    const custom = formatters[m.name] && formatters[m.name][f.name || f];
    if (custom) return custom(v, rec);
    if (v == null || v === "") return "";
    if (f.kind === "choice" && f.choices) return f.choices[v] || v;
    if (f.kind === "bool") return v ? "Yes" : "No";
    if (f.kind === "datetime" || /_at$|^due$/.test(f.name || "")) { const d = new Date(v); return isNaN(d) ? v : d.toLocaleString(); }
    if (f.kind === "ref" && refCache[f.ref]) { const o = refCache[f.ref].find(x => x.id === v); return o ? o.label : "#" + v; }
    if (Array.isArray(v)) return v.map(x => typeof x === "object" ? (x.text || x.label || x.key || JSON.stringify(x)) : x).join(", ");
    if (typeof v === "object") return JSON.stringify(v);
    return String(v);
  }

  // ---- the form dialog --------------------------------------------------------------------------------------
  function input(f, value) {
    let e;
    const v = value === undefined ? f.default : value;
    if (f.kind === "choice") {
      e = el("select"); if (!f.required) e.appendChild(new Option("-", ""));
      Object.entries(f.choices).forEach(([k, l]) => e.appendChild(new Option(l, k)));
      e.value = v ?? "";
    } else if (f.kind === "bool") {
      e = el("input"); e.type = "checkbox"; e.checked = !!v;
    } else if (f.kind === "text" || f.kind === "json") {
      e = el("textarea"); e.rows = f.kind === "json" ? 6 : 3;
      e.value = v == null ? "" : (f.kind === "json" ? JSON.stringify(v, null, 1) : v);
    } else if (f.kind === "list") {
      e = el("textarea"); e.rows = 3; e.value = (v || []).join("\n"); e.placeholder = "One per line";
    } else if (f.kind === "ref") {
      e = el("select"); e.appendChild(new Option("-", ""));
      e.dataset.ref = f.ref; e.dataset.value = v ?? "";
    } else {
      e = el("input");
      e.type = { int: "number", float: "number", date: "date", datetime: "datetime-local" }[f.kind] || "text";
      if (f.kind === "float") e.step = "any";
      if (f.min != null) e.min = f.min; if (f.max != null) e.max = f.max;
      if (f.kind === "str") e.maxLength = f.max_len;
      if (f.kind === "datetime" && v) { const d = new Date(v); e.value = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
      else e.value = v ?? "";
    }
    e.name = f.name; e.dataset.kind = f.kind;
    if (f.required && f.kind !== "bool") e.required = true;
    return e;
  }
  function read(e, f) {
    const s = e.value;
    switch (f.kind) {
      case "bool": return e.checked;
      case "int": case "ref": return s === "" ? null : parseInt(s, 10);
      case "float": return s === "" ? null : parseFloat(s);
      case "datetime": return s === "" ? null : new Date(s).toISOString();
      case "list": return s.split("\n").map(x => x.trim()).filter(Boolean);
      case "json": if (s.trim() === "") return null; try { return JSON.parse(s); } catch (err) { throw new Error(f.label + ": not valid JSON"); }
      case "choice": return s === "" ? null : s;
      default: return s;
    }
  }
  async function form(m, rec, done) {
    const dlg = $("rDlg"), body = $("rBody"); body.textContent = ""; $("rErr").textContent = "";
    $("rTitle").textContent = (rec ? "Edit " : "New ") + m.entity.replace(/_/g, " ") + (rec ? " #" + rec.id : "");
    if (m.description) body.appendChild(el("p", m.description, "muted"));
    const inputs = [];
    for (const f of m.fields) {
      const lab = el("label", f.label + (f.required ? " *" : ""));
      const e = input(f, rec ? rec[f.name] : undefined);
      if (f.kind === "bool") { lab.classList.add("inline"); lab.prepend(e); } else lab.appendChild(e);
      if (f.help) lab.appendChild(el("span", f.help, "muted"));
      body.appendChild(lab); inputs.push([e, f]);
      if (f.kind === "ref") refOptions(f.ref).then(opts => {
        if (opts === null) { const n = el("input"); n.type = "number"; n.name = f.name; n.value = e.dataset.value; n.dataset.kind = "int"; e.replaceWith(n); inputs.find(x => x[0] === e)[0] = n; return; }
        opts.forEach(o => e.appendChild(new Option(o.label, o.id))); e.value = e.dataset.value;
      });
    }
    if (rec && m.readonly.length) {
      const p = el("p", m.readonly.map(k => k.replace(/_/g, " ") + ": " + fmt(m, { name: k }, rec[k], rec)).join(" · "), "muted");
      body.appendChild(p);
    }
    $("rSave").hidden = !(rec ? m.can.edit : m.can.create);
    $("rSave").onclick = async ev => {
      ev.preventDefault(); $("rErr").textContent = "";
      try {
        const out = {};
        for (const [e, f] of inputs) {
          const v = read(e, f);
          if (rec) { const old = rec[f.name]; if (JSON.stringify(old ?? null) === JSON.stringify(v ?? null) || (f.kind === "datetime" && v && old && new Date(old).getTime() === new Date(v).getTime())) continue; }
          else if (v === null || v === "") continue;
          out[f.name] = v;
        }
        const saved = rec ? await api("/api/r/" + m.name + "/" + rec.id, { method: "PATCH", body: out })
                          : await api("/api/r/" + m.name, { method: "POST", body: out });
        dlg.close(); clearRefs(); done && done(saved);
      } catch (err) { $("rErr").textContent = err.message; }
    };
    dlg.showModal();
  }

  // ---- the table view -----------------------------------------------------------------------------------------
  async function view(box, name, opts = {}) {
    const m = get(name); box.textContent = "";
    if (!m) { box.appendChild(el("p", "Not available for your role.", "muted")); return; }
    const head = el("div", null, "row");
    if (m.description) box.appendChild(el("p", m.description, "muted"));
    const q = el("input"); q.placeholder = "Search"; q.setAttribute("aria-label", "Search " + m.title); if (!m.search) q.hidden = true;
    head.appendChild(q);
    const filters = {};
    m.fields.filter(f => f.kind === "choice" || f.kind === "bool").forEach(f => {
      const s = el("select"); s.setAttribute("aria-label", "Filter " + f.label);
      s.appendChild(new Option(f.label + ": any", ""));
      if (f.kind === "bool") { s.appendChild(new Option("Yes", "true")); s.appendChild(new Option("No", "false")); }
      else Object.entries(f.choices).forEach(([k, l]) => s.appendChild(new Option(l, k)));
      filters[f.name] = s; head.appendChild(s);
    });
    if (m.can.create && !opts.noCreate) head.appendChild(button("New " + m.entity.replace(/_/g, " "), () => form(m, null, () => reload()), ""));
    const csv = el("a", "Download CSV", "btn"); csv.title = "The records matching the search and filters (up to 5000)";
    if (m.export) head.appendChild(csv);
    const count = el("span", "", "muted"); head.appendChild(count);
    box.appendChild(head);
    const table = el("table"), thead = el("thead"), tb = el("tbody");
    const cols = m.fields.filter(f => f.list).concat(m.readonly.map(k => ({ name: k, label: (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_(id|at)$/, "").replace(/_/g, " "),
      kind: READONLY_REFS[k] ? "ref" : /_at$|^due$/.test(k) ? "datetime" : "str", ref: READONLY_REFS[k] })));
    const htr = el("tr"); ["#", ...cols.map(c => c.label), ""].forEach(h => htr.appendChild(el("th", h))); thead.appendChild(htr);
    table.append(thead, tb); box.appendChild(table);
    const pager = el("div", null, "row"); box.appendChild(pager);
    let offset = 0; const limit = 50;
    await Promise.all(cols.filter(c => c.kind === "ref").map(c => refOptions(c.ref)));
    async function reload() {
      const p = new URLSearchParams({ limit, offset, ...(opts.filter || {}) });
      if (q.value.trim()) p.set("q", q.value.trim());
      Object.entries(filters).forEach(([k, s]) => s.value && p.set(k, s.value));
      const e = new URLSearchParams(p); e.delete("limit"); e.delete("offset");
      csv.href = "/api/r/" + name + "/export.csv?" + e;
      let res;
      try { res = await api("/api/r/" + name + "?" + p); } catch (e) { tb.textContent = ""; count.textContent = e.message; return; }
      tb.textContent = "";
      res.items.forEach(r => {
        const acts = el("span");
        if (m.can.edit || m.fields.length) acts.appendChild(button(m.can.edit ? "Edit" : "View", () => form(m, r, () => reload())));
        (actions[name] ? actions[name](r, reload, m) : []).forEach(b => b && acts.appendChild(b));
        if (m.can.delete) acts.appendChild(button("Delete", async () => {
          if (!confirm("Delete this " + m.entity.replace(/_/g, " ") + "?")) return;
          try { await api("/api/r/" + name + "/" + r.id, { method: "DELETE" }); reload(); } catch (e) { alert(e.message); }
        }));
        const tr = row(tb, ["#" + r.id, ...cols.map(c => fmt(m, c, r[c.name], r)), acts]);
        if (r.status) tr.dataset.status = r.status;
      });
      if (!res.items.length) row(tb, ["", "No records."]);
      count.textContent = res.total + " record(s)";
      pager.textContent = "";
      if (offset > 0) pager.appendChild(button("Previous", () => { offset = Math.max(0, offset - limit); reload(); }));
      if (offset + limit < res.total) pager.appendChild(button("Next", () => { offset += limit; reload(); }));
    }
    let t = 0; q.oninput = () => { clearTimeout(t); t = setTimeout(() => { offset = 0; reload(); }, 300); };
    Object.values(filters).forEach(s => s.onchange = () => { offset = 0; reload(); });
    await reload();
    return reload;
  }

  // ---- a module tab: sub-navigation over its resources and custom views -------------------------------------------
  async function module(box, mod) {
    box.textContent = "";
    const sub = el("div", null, "subnav");
    let body = el("div");
    box.append(sub, body);
    const items = [...(views[mod] || []).filter(allowed).map(v => ({ key: v.key, title: v.title, run: b => v.render(b) })),
                   ...meta.filter(m => m.module === mod && !(views[mod] || []).some(v => v.replaces === m.name))
                      .map(m => ({ key: m.name, title: m.title, run: b => view(b, m.name) }))];
    // each view gets a new container, so a slow view that is still loading cannot write into the next one
    const open = it => { sub.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.key === it.key));
                         const nb = el("div"); body.replaceWith(nb); body = nb; it.run(nb); };
    items.forEach(it => { const b = button(it.title, () => open(it), "ghost"); b.dataset.key = it.key; sub.appendChild(b); });
    if (items.length) open(items[0]);
  }

  return { load, get, modules, view, module, form, refOptions, clearRefs, fmt, actions, views, formatters };
})();
