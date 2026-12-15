// Analytics (Phase 12): analyses, forecasts and suggestions with their explanation (sources, method, assumptions,
// confidence, limitations, review), a resource estimate, and report drafts (deterministic, or AI-written when the
// server has it enabled) with approval by someone other than the author. All values are inserted as text.
"use strict";
(() => {
  const R = Records;
  const lab = (t, e) => { const l = el("label", t + " "); l.appendChild(e); return l; };
  const KIND = { calculation: "Calculated from records", estimate: "Estimate, not a fact", suggestion: "Suggestion: a person decides" };
  const human = k => k.replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
  const val = v => v == null ? "-" : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? Object.entries(v).map(([k, x]) => k + ": " + val(x)).join("; ") : typeof v === "boolean" ? (v ? "yes" : "no") : String(v);

  // figures: scalar values as a two-column table, lists of rows as tables
  function figures(box, f) {
    if (f == null) { box.appendChild(el("p", "No figures: there is not enough data. Nothing has been estimated in its place.", "muted")); return; }
    const kv = el("table"); let any = false;
    for (const [k, v] of Object.entries(f)) {
      if (Array.isArray(v) && v.length && typeof v[0] === "object") continue;
      row(kv, [human(k), val(v)]); any = true;
    }
    if (any) box.appendChild(kv);
    for (const [k, v] of Object.entries(f)) {
      if (!(Array.isArray(v) && v.length && typeof v[0] === "object")) continue;
      const cols = Object.keys(v[0]).filter(c => !c.endsWith("_id"));
      const t = el("table"); t.dataset.figure = k;
      row(t, cols.map(human));
      v.forEach(r => { const tr = row(t, cols.map(c => val(r[c]))); if (r.confidence === "insufficient" || r.reorder_now || r.below_min) tr.classList.add("bad"); });
      box.append(el("h4", human(k)), t);
    }
  }

  function explain(f) {
    const d = el("details", "", "explain"); d.appendChild(el("summary", "How this was worked out"));
    const t = el("table"); row(t, ["Source", "Rows", "From", "To"]);
    f.sources.forEach(s => row(t, [s.table, s.rows, s.from || "-", s.to || "-"]));
    d.append(el("p", "Method: " + f.method), el("h4", "Source data"), t);
    if (f.assumptions.length) { d.appendChild(el("h4", "Assumptions")); const ul = el("ul"); f.assumptions.forEach(a => ul.appendChild(el("li", a))); d.appendChild(ul); }
    d.appendChild(el("p", "Confidence: " + f.confidence.level + " (" + f.confidence.reason + ")"));
    if (f.limitations.length) { d.appendChild(el("h4", "Limitations")); const ul = el("ul"); f.limitations.forEach(a => ul.appendChild(el("li", a))); d.appendChild(ul); }
    d.appendChild(el("p", "Human review: " + f.review, "warn"));
    return d;
  }

  function show(box, f) {
    box.replaceChildren(el("h3", f.title), el("p", KIND[f.kind] + " · confidence " + f.confidence.level + " · " + when(f.generated_at), f.confidence.level === "insufficient" ? "bad" : "muted"));
    figures(box, f.figures);
    box.appendChild(explain(f));
  }

  async function analyses(box) {
    let cat; try { cat = await api("/api/analytics"); } catch (e) { box.appendChild(el("p", e.message, "err")); return; }
    const pick = el("select"); pick.setAttribute("aria-label", "Analysis");
    cat.filter(c => c.available).forEach(c => { const o = el("option", c.title + " (" + c.kind + ")"); o.value = c.key; pick.appendChild(o); });
    const out = el("div"), msg = el("p", "", "muted");
    const go = async () => { out.replaceChildren(el("p", "Working…", "muted")); try { show(out, await api("/api/analytics/" + pick.value)); } catch (e) { out.replaceChildren(el("p", e.message, "err")); } };
    pick.onchange = go;
    const missing = cat.filter(c => !c.available).map(c => c.title);
    box.append(el("p", "Calculations come straight from the records. Estimates and suggestions are statistics with stated assumptions; they never replace a decision.", "muted"),
      lab("Analysis", pick), button("Run", go, ""), msg, out);
    if (missing.length) box.appendChild(el("p", "Not available to your role: " + missing.join(", ") + ".", "muted"));
    if (pick.value) go();
  }

  async function estimate(box) {
    const people = el("input"), days = el("input"), act = el("select"), seats = el("input"), out = el("div");
    Object.assign(people, { type: "number", min: 1, value: 60 }); Object.assign(days, { type: "number", min: 1, value: 3 }); Object.assign(seats, { type: "number", min: 2, value: 30 });
    ["training", "exercise", "humanitarian"].forEach(k => { const o = el("option", human(k)); o.value = k; act.appendChild(o); });
    box.append(lab("People", people), lab("Days", days), lab("Activity", act), lab("Vehicle seats", seats), button("Estimate", async () => {
      try { show(out, await R.post("/api/analytics/estimate", { people: +people.value, days: +days.value, activity: act.value, vehicle_seats: +seats.value })); }
      catch (e) { out.replaceChildren(el("p", e.message, "err")); }
    }, ""), out);
  }

  async function reports(box) {
    const [kinds, st] = await Promise.all([api("/api/analysis-reports/kinds"), api("/api/ai/status")]);
    const list = el("div"), view = el("div"), msg = el("p", "", "muted");
    const draw = async () => {
      list.replaceChildren();
      const r = await api("/api/analysis-reports");
      const t = el("table"); row(t, ["Report", "Title", "Period", "Written by", "Status", "Author", ""]);
      r.forEach(x => {
        const tr = row(t, [x.code, x.title, x.period_from + " to " + x.period_to, x.method === "ai" ? "AI (" + x.model + ")" : "Fixed rules", x.status, x.author || "-", ""]);
        tr.lastChild.appendChild(button("Open", () => open(x.id)));
        if (x.status === "draft") tr.classList.add("bad");
      });
      if (!r.length) row(t, ["No reports yet."]);
      list.appendChild(t);
    };
    const open = async id => {
      const x = await api("/api/analysis-reports/" + id);
      view.replaceChildren(el("h3", x.code + " · " + x.title + " · " + x.status));
      view.appendChild(el("p", x.method === "ai" ? "Written by AI (" + x.model + ") from the deterministic findings below. Check it before approving." :
        "Written by fixed rules from the findings below, without AI." + (x.fallback_reason ? " AI was requested but not used: " + x.fallback_reason : ""), x.method === "ai" ? "warn" : "muted"));
      if (x.unverified.length) view.appendChild(el("p", "Numbers in the text that do not appear in the findings: " + x.unverified.join(", ") + ". Check or remove them.", "bad"));
      const pre = el("pre", x.content, "report"); view.appendChild(pre);
      if (x.review_note || x.reviewer) view.appendChild(el("p", "Review: " + (x.reviewer || "-") + (x.review_note ? " · " + x.review_note : ""), "muted"));
      const fd = el("details"); fd.appendChild(el("summary", "Findings the text was written from (" + x.findings.length + ")"));
      x.findings.forEach(f => { const b = el("div", "", "msg"); show(b, f); fd.appendChild(b); });
      view.appendChild(fd);
      if (x.status === "draft" && can("reports.approve") && x.created_by !== me.id) {
        const note = el("input"); note.maxLength = 300;
        view.append(lab("Review note", note), button("Approve", async () => { if (!confirm("Approve " + x.code + "? It becomes the approved report.")) return; try { await R.post("/api/analysis-reports/" + id + "/review", { decision: "approve", note: note.value }); open(id); draw(); } catch (e) { say(e); } }),
          button("Reject", async () => { if (!confirm("Reject " + x.code + "?")) return; try { await R.post("/api/analysis-reports/" + id + "/review", { decision: "reject", note: note.value }); open(id); draw(); } catch (e) { say(e); } }, "ghost"));
      }
    };
    const say = e => { msg.className = "err"; msg.textContent = e.message; };
    box.appendChild(el("p", "AI drafting: " + (st.available ? "available (" + st.model + "). " : "not available. ") + st.reason, st.available ? "ok" : "muted"));
    if (can("reports.draft")) {
      const kind = el("select"), days = el("input"), useAi = el("input");
      kinds.forEach(k => { const o = el("option", k.title); o.value = k.key; kind.appendChild(o); });
      Object.assign(days, { type: "number", min: 7, max: 365, value: 30 }); useAi.type = "checkbox"; useAi.disabled = !st.can_use;
      box.append(el("h3", "Draft a report"), lab("Report", kind), lab("Period (days)", days), lab("Ask AI to write the text (aggregated figures are sent; names are not)", useAi),
        button("Draft", async () => {
          try { const r = await R.post("/api/analysis-reports", { kind: kind.value, period_days: +days.value, use_ai: useAi.checked });
            msg.className = "ok"; msg.textContent = r.code + " drafted" + (r.fallback_reason ? " without AI: " + r.fallback_reason : "") + ". Someone else must approve it.";
            await draw(); open(r.id); } catch (e) { say(e); }
        }, ""));
    }
    box.append(msg, el("h3", "Reports"), list, view);
    draw();
  }

  const ANALYSIS_PERMS = ["trainees.read", "training.read", "equipment.read", "logistics.read", "incidents.read", "emergency.read", "medical.read"];
  R.views.Analytics = [
    { key: "analyses", title: "Analyses and forecasts", render: analyses, always: true, perm: ANALYSIS_PERMS },
    { key: "estimate", title: "Resource estimate", render: estimate, always: true, perm: ["logistics.read", "training.read", "emergency.read", "humanitarian.read"] },
    { key: "reports", title: "Reports", render: reports, always: true, perm: ["reports.read", "reports.draft", "reports.approve"] },
  ];
})();
