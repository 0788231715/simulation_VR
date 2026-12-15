// Personnel module (Phase 6): roster, readiness and person views, change requests with independent approval,
// scheduling a course session for enrolled personnel. Every value shown comes from the API (inserted as text).
"use strict";
(() => {
  const R = Records;
  const FIELDS = { department_id: "Department", status: "Status", grade: "Grade", position: "Position" };
  const counts = o => Object.entries(o || {}).map(([k, v]) => k.replace(/_/g, " ") + ": " + v).join(" · ") || "none";

  async function roster(box) {
    const at = el("input"); at.type = "datetime-local"; at.setAttribute("aria-label", "Time");
    const go = button("Show", () => draw(), "ghost");
    const out = el("div");
    box.append(el("p", "Who is on duty, training, resting or on leave at a given time (from the schedule).", "muted"), at, go, out);
    async function draw() {
      out.textContent = "";
      let r;
      try { r = await api("/api/personnel/roster" + (at.value ? "?at=" + encodeURIComponent(new Date(at.value).toISOString()) : "")); }
      catch (e) { out.appendChild(el("p", e.message, "err")); return; }
      out.appendChild(el("p", "At " + when(r.at) + ": " + counts(r.counts)));
      const t = el("table"); row(t, ["Service no.", "Name", "Department", "Now"]);
      r.people.forEach(p => row(t, [p.service_no, p.name, deptName(p.department_id), p.text]));
      if (!r.people.length) row(t, ["No personnel records yet."]);
      out.appendChild(t);
    }
    draw();
  }

  async function readiness(box) {
    let r;
    try { r = await api("/api/personnel/readiness"); } catch (e) { box.appendChild(el("p", e.message, "err")); return; }
    box.appendChild(el("p", "Ready: " + (r.ready_percent == null ? "no personnel" : r.ready_percent + "% of " + r.people), r.ready_percent >= 80 ? "ok" : "bad"));
    box.appendChild(el("p", r.explanation, "muted"));
    const t = el("table"); row(t, ["Measure", "Counts"]);
    [["Status", r.status], ["Availability now", r.availability], ["Medical category", r.medical], ["Latest fitness", r.fitness]]
      .forEach(([k, v]) => row(t, [k, counts(v)]));
    box.appendChild(t);
  }

  async function person(box) {
    let list;
    try { list = (await api("/api/r/personnel?limit=500")).items; } catch (e) { box.appendChild(el("p", e.message, "err")); return; }
    const sel = el("select"); sel.setAttribute("aria-label", "Person");
    list.forEach(p => { const o = el("option", p.service_no + " " + p.full_name); o.value = p.id; sel.appendChild(o); });
    const out = el("div");
    box.append(sel, out);
    sel.onchange = () => show(+sel.value);
    if (list.length) show(list[0].id); else out.appendChild(el("p", "No personnel records yet.", "muted"));
    async function show(id) {
      out.textContent = "";
      let s, w;
      try { [s, w] = await Promise.all([api("/api/personnel/" + id + "/summary"), api("/api/personnel/" + id + "/week")]); }
      catch (e) { out.appendChild(el("p", e.message, "err")); return; }
      const p = s.profile;
      out.appendChild(el("h3", p.service_no + " " + p.full_name + (p.simulated && !/fictional/i.test(p.full_name) ? " (fictional)" : "")));
      out.appendChild(el("p", [p.grade.replace(/_/g, " "), p.position, p.department_id == null ? "no department" : deptName(p.department_id), "status " + p.status.replace(/_/g, " ")].filter(Boolean).join(" · ")));
      out.appendChild(el("p", "Now: " + s.availability.text));
      out.appendChild(el("p", "Accommodation: " + (s.accommodation ? s.accommodation.facility + " room " + s.accommodation.room + " bed " + s.accommodation.bed : "none")));
      const a = s.attendance_30d;
      out.appendChild(el("p", "Attendance (30 days): " + (a.rate == null ? "no records" : a.rate + "% (" + counts(a.counts) + ")")));
      const f = s.fitness;
      out.appendChild(el("p", "Fitness: " + (f.latest ? f.latest.score + " (" + f.latest.category + "), " + f.trend : "not assessed")));
      out.appendChild(el("p", "Medical category: " + s.medical_category + (s.medical ? " · restrictions: " + (s.medical.restrictions || "none") : "")));
      if (s.welfare_open != null) out.appendChild(el("p", "Open welfare matters: " + s.welfare_open));
      if (s.certificates.length) out.appendChild(el("p", "Certificates: " + s.certificates.map(c => c.number + (c.revoked ? " (revoked)" : "")).join(", ")));
      out.appendChild(el("h3", "This week (" + w.start + ")"));
      out.appendChild(el("p", "Hours: " + counts(w.hours), "muted"));
      const t = el("table"); row(t, ["Day", "Schedule"]);
      w.days.forEach(d => row(t, [new Date(d.day + "T00:00").toDateString(),
        d.entries.map(e => new Date(e.starts_at).toTimeString().slice(0, 5) + "-" + new Date(e.ends_at).toTimeString().slice(0, 5) + " " + e.kind + ": " + e.title + (e.status !== "planned" ? " (" + e.status + ")" : "")).join("; ") || "-"]));
      out.appendChild(t);
    }
  }

  // ---- actions on the generic record views ------------------------------------------------------------------------
  R.actions.personnel = (p, reload) => can("personnel.manage") ? [button("Request change", () => {
    let f, v, why;
    R.dialog("Request a change for " + p.service_no, body => {
      f = el("select"); Object.entries(FIELDS).forEach(([k, l]) => { const o = el("option", l); o.value = k; f.appendChild(o); });
      v = el("input"); v.maxLength = 80; why = el("input"); why.maxLength = 300;
      const lab = (t, e) => { const l = el("label", t + " "); l.appendChild(e); return l; };
      body.append(lab("Field", f), lab("New value (department id, status, grade key or text)", v), lab("Reason", why),
        el("p", "Applied only when someone else with approval rights approves it.", "muted"));
    }, () => R.post("/api/personnel/" + p.id + "/changes", { field: f.value, value: v.value, reason: why.value }).then(reload), "Request");
  })] : [];

  R.actions.personnel_changes = (c, reload) => c.status !== "pending" || !can("personnel.approve") ? [] : ["approve", "reject"].map(act =>
    button(act[0].toUpperCase() + act.slice(1), async () => {
      const note = prompt("Note (optional)") || "";
      try { await R.post("/api/personnel-changes/" + c.id + "/" + act, { note }); reload(); } catch (e) { alert(e.message); }
    }));

  const prev = R.actions.course_sessions;
  R.actions.course_sessions = (cs, reload) => [...(prev ? prev(cs, reload) : []), ...(can("personnel.manage") ? [button("Add to personnel schedules", async () => {
    try {
      const r = await R.post("/api/course-sessions/" + cs.id + "/schedule-personnel");
      alert("Added: " + (r.added.join(", ") || "nobody") + (r.skipped.length ? "\nNot added: " + r.skipped.map(s => s.service_no + " (" + s.reason + ")").join(", ") : ""));
    } catch (e) { alert(e.message); }
  })] : [])];

  R.formatters.fitness_assessments = { score: v => v == null ? "" : v };
  R.views.Personnel = [
    { key: "roster", title: "Roster", render: roster, perm: "personnel.read" },
    { key: "readiness", title: "Readiness", render: readiness, perm: "personnel.read" },
    { key: "person", title: "Person", render: person, perm: "personnel.read" },
  ];
})();
