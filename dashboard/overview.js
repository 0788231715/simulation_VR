// Overview (Phase 13): the home tab. Widgets for each area the account can read (from /api/overview), the
// operations map and the activity feed; per-account layout (show, hide, order), live refresh, department filter and
// CSV export. Also the header search, the theme toggle and the tooltip used by the charts.
// Charts are single-series (one validated colour, --series-1, in both themes), every chart has a table view.
"use strict";
const Overview = (() => {
  let prefs = null, timer = 0, data = null;
  const EXTRA = { map: "Operations map", activity: "Recent activity" };
  const savePrefs = () => api("/api/preferences/dashboard", { method: "PUT", body: prefs }).catch(e => toast(e.message));

  // ---- tooltip shared by charts and the map --------------------------------------------------------------------------------
  function tip(target, text) {
    const t = $("tip");
    target.addEventListener("mousemove", e => { t.textContent = text; t.hidden = false; t.style.left = (e.clientX + 12) + "px"; t.style.top = (e.clientY + 12) + "px"; });
    target.addEventListener("mouseleave", () => { t.hidden = true; });
    target.addEventListener("focus", () => { const r = target.getBoundingClientRect(); t.textContent = text; t.hidden = false; t.style.left = r.right + "px"; t.style.top = r.top + "px"; });
    target.addEventListener("blur", () => { t.hidden = true; });
  }
  const svg = (tag, attrs = {}) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); return e; };

  // bar with a 4px rounded data end, square at the baseline
  function hbarPath(x, y, w, h) {
    const r = Math.min(4, w, h / 2);
    return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
  }
  function vbarPath(x, base, w, h) {
    const r = Math.min(4, h, w / 2), y = base - h;
    return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
  }

  function tableView(points, unit) {
    const d = el("details"); d.appendChild(el("summary", "Show as table"));
    const t = el("table"); row(t, ["", unit || "Count"]); points.forEach(p => row(t, [p.label, p.value])); d.appendChild(t);
    return d;
  }

  // categories: horizontal bars, values at the bar ends, 2px gaps between bars
  function barChart(chart) {
    const pts = chart.points;
    if (!pts.length || pts.every(p => !p.value)) return el("p", "No data to chart.", "empty");
    const W = 320, lab = 110, bh = 18, gap = 2, H = pts.length * (bh + gap) + 4, max = Math.max(...pts.map(p => p.value)) || 1;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": chart.title + ": " + pts.map(p => p.label + " " + p.value).join(", ") });
    pts.forEach((p, i) => {
      const y = i * (bh + gap) + 2, w = Math.max(p.value ? 2 : 0, (W - lab - 40) * p.value / max);
      const t = svg("text", { x: lab - 6, y: y + bh / 2 + 4, "text-anchor": "end" }); t.textContent = String(p.label).replace(/_/g, " ").slice(0, 18); s.appendChild(t);
      const hit = svg("rect", { x: lab, y, width: W - lab, height: bh, fill: "transparent", class: "hit", tabindex: 0 });
      s.appendChild(hit); if (w) s.appendChild(svg("path", { d: hbarPath(lab, y, w, bh), class: "bar" }));
      const v = svg("text", { x: lab + w + 4, y: y + bh / 2 + 4 }); v.textContent = p.value; s.appendChild(v);
      tip(hit, p.label + ": " + p.value);
    });
    const box = el("div"); box.append(el("p", chart.title, "muted"), s, tableView(pts));
    return box;
  }

  // a time series: columns, labelled at the last point and the highest
  function columnChart(chart) {
    const pts = chart.points;
    if (!pts.length) return el("p", "No data to chart.", "empty");
    const W = 320, H = 120, base = 96, n = pts.length, cw = (W - 10) / n, max = Math.max(1, ...pts.map(p => p.value));
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": chart.title + ": " + pts.map(p => p.label + " " + p.value).join(", ") });
    s.appendChild(svg("line", { x1: 4, x2: W - 4, y1: base, y2: base, class: "grid" }));
    const top = pts.reduce((m, p, i) => p.value > pts[m].value ? i : m, 0);
    pts.forEach((p, i) => {
      const x = 6 + i * cw, h = (base - 16) * p.value / max;
      const hit = svg("rect", { x, y: 0, width: cw, height: base, fill: "transparent", class: "hit", tabindex: 0 });
      s.appendChild(hit);
      if (p.value) s.appendChild(svg("path", { d: vbarPath(x + 1, base, cw - 2, Math.max(2, h)), class: "bar" }));
      if ((i === n - 1 || i === top) && p.value) { const v = svg("text", { x: x + cw / 2, y: base - h - 4, "text-anchor": "middle" }); v.textContent = p.value; s.appendChild(v); }
      if (i === 0 || i === n - 1) { const l = svg("text", { x: x + cw / 2, y: base + 14, "text-anchor": i === 0 ? "start" : "end", class: "axis" }); l.textContent = p.label; s.appendChild(l); }
      tip(hit, p.label + ": " + p.value);
    });
    const box = el("div"); box.append(el("p", chart.title, "muted"), s, tableView(pts));
    return box;
  }

  // ---- widgets --------------------------------------------------------------------------------------------------------------------
  function widget(sec) {
    const w = el("section", "", "widget"); w.dataset.widget = sec.key; w.setAttribute("aria-label", sec.title);
    const h = el("h3", sec.title);
    if (sec.module && document.querySelector(`#modTabs button[data-module='${sec.module}']`)) h.appendChild(button("Open " + sec.module, () => tab("module", sec.module), "ghost small"));
    w.appendChild(h);
    const st = el("div", "", "stats");
    sec.stats.forEach(x => { const d = el("div", "", "stat"); const b = el("b", x.value == null ? "-" : String(x.value)); if (x.status) b.className = x.status; d.append(b, el("span", x.label)); st.appendChild(d); });
    w.appendChild(st);
    if (sec.empty) w.appendChild(el("p", sec.empty, "empty"));
    if (sec.chart && sec.chart.points.length) w.appendChild(sec.key === "incidents" || sec.key === "training" ? columnChart(sec.chart) : barChart(sec.chart));
    if (sec.table && sec.table.rows.length) { const t = el("table"); row(t, sec.table.columns); sec.table.rows.forEach(r => row(t, r.map(c => typeof c === "string" && /^\d{4}-\d\d-\d\dT/.test(c) ? when(c) : c))); w.appendChild(t); }
    return w;
  }

  async function mapWidget() {
    const w = el("section", "", "widget wide"); w.dataset.widget = "map"; w.appendChild(el("h3", EXTRA.map));
    let m; try { m = await api("/api/map"); } catch (e) { w.appendChild(el("p", e.message, "err")); return w; }
    const xs = m.sites.map(s => s.x), zs = m.sites.map(s => s.z), pad = 1.2;
    const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, z0 = Math.min(...zs) - pad, z1 = Math.max(...zs) + pad;
    const W = 640, H = Math.round(W * (z1 - z0) / (x1 - x0)), sx = x => (x - x0) / (x1 - x0) * W, sz = z => (z1 - z) / (z1 - z0) * H;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "map", role: "img", "aria-label": "Fictional site map: " + m.sites.map(x => x.label + " (" + x.items.length + ")").join(", ") });
    const depot = m.sites.find(x => x.key === "depot") || m.sites[0];
    m.sites.forEach(x => { if (x !== depot) s.appendChild(svg("line", { x1: sx(depot.x), y1: sz(depot.z), x2: sx(x.x), y2: sz(x.z), class: "road" })); });
    const detail = el("div");
    const show = site => {
      detail.replaceChildren(el("h4", site.label));
      if (!site.items.length) { detail.appendChild(el("p", "Nothing recorded at this point.", "empty")); return; }
      const t = el("table"); row(t, ["What", "Name", "State"]);
      site.items.forEach(i => { const tr = row(t, [i.layer, i.label, i.status || ""]); if (i.alert) tr.classList.add("bad"); });
      detail.appendChild(t);
    };
    m.sites.forEach(site => {
      const g = svg("g", { tabindex: 0, role: "button", "aria-label": site.label + ", " + site.items.length + " item(s)" });
      g.appendChild(svg("circle", { cx: sx(site.x), cy: sz(site.z), r: 16, class: "site" }));
      const n = svg("text", { x: sx(site.x), y: sz(site.z) + 4, "text-anchor": "middle" }); n.textContent = site.items.length; g.appendChild(n);
      const l = svg("text", { x: sx(site.x), y: sz(site.z) + 30, "text-anchor": "middle" }); l.textContent = site.label; g.appendChild(l);
      if (site.items.some(i => i.alert)) g.appendChild(svg("circle", { cx: sx(site.x) + 13, cy: sz(site.z) - 13, r: 6, class: "pin alert" }));
      g.addEventListener("click", () => show(site)); g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(site); } });
      tip(g, site.label + ": " + (site.items.map(i => i.layer).join(", ") || "nothing recorded"));
      s.appendChild(g);
    });
    m.vehicles.forEach(v => { const c = svg("circle", { cx: sx(v.x), cy: sz(v.z), r: 5, class: "pin vehicle", tabindex: 0 }); tip(c, v.reg_no + ": " + v.status + (v.to ? " to " + v.to : v.at ? " at " + v.at : "")); s.appendChild(c); });
    w.append(s, el("p", "Circles: sites, with the number of records there (select one for details). Red dot: an alert at the site (incident, closed or poor infrastructure, full shelter). "
      + "Blue dots: vehicles (" + m.vehicles.length + "). " + m.note, "muted"), detail);
    if (m.unplaced.length) w.appendChild(el("p", m.unplaced.length + " record(s) have no site map point: " + m.unplaced.slice(0, 8).map(i => i.label).join(", ") + (m.unplaced.length > 8 ? "…" : ""), "muted"));
    return w;
  }

  async function activityWidget() {
    const w = el("section", "", "widget"); w.dataset.widget = "activity"; w.appendChild(el("h3", EXTRA.activity));
    let a; try { a = await api("/api/activity?limit=15"); } catch (e) { w.appendChild(el("p", e.message, "err")); return w; }
    w.appendChild(el("p", a.scope === "mine" ? "Your own recent actions." : a.scope === "department" ? "Recent actions in your departments." : "Recent actions on the platform.", "muted"));
    if (!a.items.length) w.appendChild(el("p", "No activity yet.", "empty"));
    const t = el("table"); a.items.forEach(x => row(t, [when(x.at), x.who || "system", x.summary || x.action])); w.appendChild(t);
    return w;
  }

  // ---- layout controls -------------------------------------------------------------------------------------------------------------
  function keysOf() { return [...data.sections.map(s => s.key), ...Object.keys(EXTRA)]; }
  function ordered() {
    const all = keysOf(), order = prefs.order.filter(k => all.includes(k));
    return [...order, ...all.filter(k => !order.includes(k))];
  }
  function customise(box) {
    const titles = Object.fromEntries([...data.sections.map(s => [s.key, s.title]), ...Object.entries(EXTRA)]);
    const list = el("div", "", "card"); list.appendChild(el("h3", "Widgets"));
    ordered().forEach((k, i, arr) => {
      const r = el("div", "", "row"); r.dataset.key = k;
      const cb = el("input"); cb.type = "checkbox"; cb.checked = !prefs.hidden.includes(k); cb.setAttribute("aria-label", "Show " + titles[k]);
      cb.onchange = () => { prefs.hidden = cb.checked ? prefs.hidden.filter(x => x !== k) : [...prefs.hidden, k]; savePrefs(); render(); };
      const mv = d => () => { const o = ordered(); const j = i + d; [o[i], o[j]] = [o[j], o[i]]; prefs.order = o; savePrefs(); render(); };
      const up = button("Up", mv(-1), "ghost small"), down = button("Down", mv(1), "ghost small");
      up.disabled = i === 0; down.disabled = i === arr.length - 1; up.setAttribute("aria-label", "Move " + titles[k] + " up"); down.setAttribute("aria-label", "Move " + titles[k] + " down");
      r.append(cb, el("span", titles[k]), up, down); list.appendChild(r);
    });
    box.appendChild(list);
  }

  let customising = false;
  async function render() {
    const box = $("overview");
    const bar = el("div", "", "row");
    const dept = el("select"); dept.setAttribute("aria-label", "Department");
    const all = el("option", "All departments you can see"); all.value = ""; dept.appendChild(all);
    (typeof depts !== "undefined" ? depts : []).forEach(d => { const o = el("option", d.name); o.value = d.id; dept.appendChild(o); });
    dept.value = data.department_id || ""; dept.onchange = () => load(dept.value || null);
    const live = el("input"); live.type = "checkbox"; live.checked = prefs.refresh; live.onchange = () => { prefs.refresh = live.checked; savePrefs(); arm(); };
    const ll = el("label", "Live refresh (30 s) ", "inline"); ll.appendChild(live);
    const csv = el("a", "Download CSV", "btn"); csv.href = "/api/overview.csv" + (data.department_id ? "?department_id=" + data.department_id : "");
    bar.append(...(depts && depts.length ? [dept] : []), button("Refresh", () => load(data.department_id), ""), ll, button(customising ? "Done" : "Customise", () => { customising = !customising; render(); }, "ghost"),
      csv, el("span", "Updated " + when(data.at), "muted"));
    const grid = el("div", "", "widgets");
    box.replaceChildren(bar);
    if (customising) customise(box);
    box.appendChild(grid);
    const secs = Object.fromEntries(data.sections.map(s => [s.key, s]));
    const shown = ordered().filter(k => !prefs.hidden.includes(k));
    if (!shown.length) grid.appendChild(el("p", "All widgets are hidden. Use Customise to show some.", "empty"));
    for (const k of shown) {
      if (secs[k]) grid.appendChild(widget(secs[k]));
      else { const ph = el("section", "", "widget" + (k === "map" ? " wide" : "")); ph.dataset.widget = k; ph.appendChild(el("p", "Loading…", "muted")); grid.appendChild(ph);
        (k === "map" ? mapWidget() : activityWidget()).then(w => ph.replaceWith(w)); }
    }
  }

  function arm() { clearInterval(timer); if (prefs && prefs.refresh) timer = setInterval(() => { if (!$("overview").hidden && !customising) load(data && data.department_id, true); }, 30000); }

  async function load(department_id = null, quiet = false) {
    const box = $("overview");
    if (!quiet) box.replaceChildren(el("p", "Loading the overview…", "muted"));
    try {
      if (!prefs) { const p = await api("/api/preferences/dashboard"); prefs = { hidden: p.hidden || [], order: p.order || [], refresh: p.refresh !== false }; }
      data = await api("/api/overview" + (department_id ? "?department_id=" + department_id : ""));
      await render(); arm();
    } catch (e) { box.replaceChildren(el("p", "The overview could not be loaded: " + e.message, "err"), button("Try again", () => load(department_id), "")); }
  }

  // ---- theme and search ------------------------------------------------------------------------------------------------------------
  function applyTheme(t) { document.documentElement.dataset.theme = t; $("themeBtn").textContent = t === "light" ? "Dark theme" : "Light theme"; $("themeBtn").setAttribute("aria-pressed", t === "light"); }
  $("themeBtn").onclick = () => {
    const t = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    applyTheme(t); localStorage.setItem("tacsim-theme", t);
    if (me) api("/api/preferences/theme", { method: "PUT", body: { theme: t } }).catch(e => toast(e.message));
  };
  applyTheme(localStorage.getItem("tacsim-theme") || "dark");

  let st = 0;
  const out = () => $("searchOut");
  $("search").addEventListener("input", () => {
    clearTimeout(st);
    const q = $("search").value.trim();
    if (q.length < 2) { out().hidden = true; return; }
    st = setTimeout(async () => {
      let r; try { r = await api("/api/search?q=" + encodeURIComponent(q)); } catch (e) { out().replaceChildren(el("p", e.message, "err")); out().hidden = false; return; }
      out().replaceChildren(el("p", "Results for \"" + q + "\" in the records you can read", "muted"));
      if (!r.results.length) out().appendChild(el("p", "Nothing found.", "empty"));
      r.results.forEach(g => {
        out().appendChild(el("h4", g.title + (g.module ? " · " + g.module : "")));
        const t = el("table");
        g.items.forEach(i => { const tr = row(t, [i.label, i.detail, ""]); if (g.module && document.querySelector(`#modTabs button[data-module='${g.module}']`)) tr.lastChild.appendChild(button("Open", () => { out().hidden = true; tab("module", g.module); })); });
        out().appendChild(t);
      });
      out().hidden = false;
    }, 300);
  });
  $("search").addEventListener("keydown", e => { if (e.key === "Escape") { out().hidden = true; $("search").blur(); } });
  document.addEventListener("click", e => { if (!out().contains(e.target) && e.target !== $("search")) out().hidden = true; });

  async function start() {
    $("search").hidden = $("themeBtn").hidden = false;
    prefs = null; customising = false;
    try { const t = await api("/api/preferences/theme"); if (t.theme) { applyTheme(t.theme); localStorage.setItem("tacsim-theme", t.theme); } } catch { /* keep the device theme */ }
  }
  function stop() { clearInterval(timer); $("search").hidden = true; out().hidden = true; prefs = null; }
  return { load, start, stop, tip };
})();

// ---- shared feedback: loading bar and error toast ------------------------------------------------------------------------------
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 6000);
}
window.addEventListener("unhandledrejection", e => toast("Something went wrong: " + ((e.reason && e.reason.message) || e.reason)));
