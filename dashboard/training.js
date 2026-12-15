// Training module (Phase 2): workflow actions on the generic record views, and the overview, assessment and
// history views. Every value shown comes from the API.
"use strict";
(() => {
  const R = Records;

  // A small dialog for workflow steps: build(body) fills it; save() returns a promise; errors are shown in place.
  function dialog(title, build, save, saveText = "Save") {
    const dlg = $("iDlg"), body = $("iBody");
    $("iTitle").textContent = title; body.textContent = ""; $("iErr").textContent = "";
    build(body);
    $("iSave").hidden = !save; $("iSave").textContent = saveText;
    $("iSave").onclick = async ev => {
      ev.preventDefault(); $("iErr").textContent = "";
      try { await save(); dlg.close(); } catch (e) { $("iErr").textContent = e.message + (e.extra ? " " + e.extra : ""); }
    };
    dlg.showModal();
  }
  async function post(url, body) {
    const r = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    const j = r.status === 204 ? null : await r.json().catch(() => null);
    if (!r.ok) {
      const d = j && j.detail;
      const e = new Error(typeof d === "string" ? d : d && d.message ? d.message : Array.isArray(d) ? d.map(x => x.msg).join("; ") : "Request failed");
      if (d && d.missing) e.extra = Object.entries(d.missing).map(([n, m]) => n + ": " + m.join(", ")).join("; ");
      throw e;
    }
    return j;
  }
  function breakdown(box, rec) {
    const t = el("table"); row(t, ["Criterion", "Source", "Weight", "Score", "Evidence"]).classList.add("head");
    (rec.breakdown || []).forEach(b => {
      if (b.reasons) { box.appendChild(el("p", b.reasons.join(" "), rec.result === "pass" ? "ok" : "bad")); return; }
      row(t, [b.label + (b.critical ? " (critical, needs " + b.min_percent + "%)" : ""), b.source, b.weight, b.percent + "%", b.evidence]);
    });
    box.prepend(el("p", "Result: " + rec.percent + "% " + rec.result + " · status " + rec.status, rec.result === "pass" ? "ok" : "bad"));
    box.appendChild(t);
    if (rec.feedback) box.appendChild(el("p", "Feedback: " + rec.feedback));
    if (rec.review_note) box.appendChild(el("p", "Review note: " + rec.review_note, "muted"));
  }
  function review(kind, rec, reload) {
    const out = [];
    if (rec.status === "submitted" && can("assessments.approve")) {
      out.push(button("Review", () => {
        let note;
        dialog("Review " + kind + " #" + rec.id, b => {
          breakdown(b, rec);
          b.appendChild(el("p", "You cannot review a record you recorded yourself.", "muted"));
          note = el("textarea"); note.placeholder = "Note (required to return)"; b.appendChild(note);
          const ret = button("Return for correction", async () => {
            try { await post("/api/" + kind + "/" + rec.id + "/review", { decision: "return", note: note.value }); $("iDlg").close(); reload(); }
            catch (e) { $("iErr").textContent = e.message; }
          });
          b.appendChild(ret);
        }, async () => { await post("/api/" + kind + "/" + rec.id + "/review", { decision: "approve", note: note.value }); reload(); }, "Approve");
      }));
    } else out.push(button("Details", () => dialog(kind.replace(/-/g, " ") + " #" + rec.id, b => breakdown(b, rec))));
    return out;
  }

  R.actions.assessment_records = (rec, reload) => {
    const out = review("assessment-records", rec, reload);
    if (rec.status === "approved" && rec.result === "pass" && can("certificates.issue"))
      out.push(button("Issue certificate", async () => { try { const c = await post("/api/assessment-records/" + rec.id + "/certificate"); alert("Certificate " + c.number + " issued."); reload(); } catch (e) { alert(e.message); } }));
    return out;
  };
  R.actions.scenario_runs = (rec, reload) => review("scenario-runs", rec, reload);
  R.actions.certificates = (rec, reload) => rec.revoked || !can("certificates.issue") ? [] : [button("Revoke", () => {
    let reason;
    dialog("Revoke certificate " + rec.number, b => { reason = el("input"); reason.maxLength = 200; reason.placeholder = "Reason"; b.appendChild(reason); },
      async () => { await post("/api/certificates/" + rec.id + "/revoke", { reason: reason.value }); reload(); }, "Revoke");
  })];

  R.actions.course_sessions = (cs, reload) => can("training.manage") ? [button("Attendance", async () => {
    const enr = (await api("/api/r/enrollments?limit=500&course_id=" + cs.course_id)).items.filter(e => e.status !== "withdrawn");
    const have = (await api("/api/r/attendance?limit=500&session_id=" + cs.id)).items;
    const names = await R.refOptions("trainees") || [];
    const sel = {};
    dialog("Attendance: " + cs.title, b => {
      if (!enr.length) { b.appendChild(el("p", "No one is enrolled in this course yet.", "muted")); return; }
      const t = el("table");
      enr.forEach(e => {
        const s = el("select"); s.setAttribute("aria-label", "Attendance");
        ["", "present", "late", "absent", "excused"].forEach(v => s.appendChild(new Option(v || "-", v)));
        const h = have.find(a => a.trainee_id === e.trainee_id); s.value = h ? h.status : "";
        sel[e.trainee_id] = s;
        row(t, [(names.find(n => n.id === e.trainee_id) || { label: "#" + e.trainee_id }).label, s]);
      });
      b.appendChild(t);
    }, enr.length ? async () => {
      const entries = Object.entries(sel).filter(([, s]) => s.value).map(([id, s]) => ({ trainee_id: +id, status: s.value }));
      if (!entries.length) throw new Error("Mark at least one trainee.");
      await api("/api/course-sessions/" + cs.id + "/attendance", { method: "PUT", body: { entries } }); reload();
    } : null);
  })] : [];

  R.actions.scenarios = (s, reload) => {
    const out = [], act = (label, path, needNote) => button(label, () => {
      let note;
      dialog(label + ": " + s.code, b => { note = el("textarea"); note.placeholder = needNote ? "Reason (required)" : "Note (optional)"; b.appendChild(note); },
        async () => { await post("/api/scenarios/" + s.id + "/" + path, { note: note.value }); reload(); }, label);
    });
    if (can("scenarios.manage") && s.status === "draft") out.push(act("Submit for approval", "submit"));
    if (can("scenarios.approve") && s.status === "review") out.push(act("Approve", "approve"), act("Return", "return", true));
    if (s.status === "approved" && can("scenarios.manage")) {
      out.push(button("Assign", async () => {
        const opts = await R.refOptions("trainees") || [];
        let list, due, reason;
        dialog("Assign " + s.code, b => {
          list = el("select"); list.multiple = true; list.size = 8; list.setAttribute("aria-label", "Trainees");
          opts.forEach(o => list.appendChild(new Option(o.label, o.id)));
          due = el("input"); due.type = "datetime-local";
          reason = el("input"); reason.placeholder = "Override reason (only if prerequisites are not met)"; reason.maxLength = 200;
          const l1 = el("label", "Trainees"); l1.appendChild(list); const l2 = el("label", "Due"); l2.appendChild(due);
          const l3 = el("label", "Prerequisites: " + ((s.prerequisites || []).join(", ") || "none")); l3.appendChild(reason);
          b.append(l1, l2, l3);
        }, async () => {
          const ids = [...list.selectedOptions].map(o => +o.value);
          if (!ids.length) throw new Error("Choose at least one trainee.");
          await post("/api/scenarios/" + s.id + "/assign", { trainee_ids: ids, due: due.value ? new Date(due.value).toISOString() : null, override_reason: reason.value });
          reload();
        }, "Assign");
      }));
      if (can("exercises.manage")) out.push(button("Launch in trainer", async () => {
        if (!confirm("Open a trainer exercise for the trainees assigned to " + s.code + "?")) return;
        try { const r = await post("/api/scenarios/" + s.id + "/launch", {}); alert("Exercise #" + r.exercise_id + " opened for " + r.trainees + " trainee(s). They see it in the trainer when they enter their name."); }
        catch (e) { alert(e.message); }
      }));
    }
    if (s.status === "approved" && can("assessments.record")) out.push(button("Record run", () => recordRun(s, reload)));
    if (can("scenarios.manage") && s.status !== "retired") out.push(act("Retire", "retire"));
    return out;
  };

  async function recordRun(s, reload) {
    const trainees = (await api("/api/r/scenario_assignments?limit=500&scenario_id=" + s.id)).items;
    const names = await R.refOptions("trainees") || [];
    let who, inputs = {}, sess, breaches, note;
    dialog("Record run: " + s.code, b => {
      who = el("select"); who.setAttribute("aria-label", "Trainee");
      trainees.forEach(a => who.appendChild(new Option((names.find(n => n.id === a.trainee_id) || { label: "#" + a.trainee_id }).label, a.trainee_id)));
      const l = el("label", "Trainee (assigned)"); l.appendChild(who); b.appendChild(l);
      (s.objectives || []).forEach(o => {
        if (o.metric) { b.appendChild(el("p", o.text + ": measured from the trainer result (" + o.metric + ", target " + o.target + ")", "muted")); return; }
        const i = el("input"); i.type = "number"; i.min = 0; i.max = 100; i.placeholder = "0-100";
        const lab = el("label", o.text + " (% achieved)" + (o.critical ? ", critical" : "")); lab.appendChild(i); b.appendChild(lab); inputs[o.key] = i;
      });
      sess = el("input"); sess.type = "number"; sess.placeholder = "Trainer result #";
      const l2 = el("label", "Trainer result number (needed for measured objectives)"); l2.appendChild(sess); b.appendChild(l2);
      breaches = el("input"); breaches.type = "number"; breaches.min = 0; breaches.value = 0;
      const l3 = el("label", "Safety breaches observed"); l3.appendChild(breaches); b.appendChild(l3);
      note = el("textarea"); note.placeholder = "Observations"; b.appendChild(note);
      if (!trainees.length) b.appendChild(el("p", "Assign trainees first.", "err"));
    }, async () => {
      const outcomes = {}; Object.entries(inputs).forEach(([k, i]) => { if (i.value !== "") outcomes[k] = +i.value / 100; });
      const r = await post("/api/scenarios/" + s.id + "/runs", { trainee_id: +who.value, outcomes, safety_breaches: +breaches.value || 0,
        trainer_session_id: sess.value ? +sess.value : null, note: note.value });
      reload(); alert("Recorded: " + r.percent + "% " + r.result + ". It now needs review by someone else.");
    }, "Record");
  }

  // ---- custom views ---------------------------------------------------------------------------------------------
  async function overview(box) {
    box.textContent = "";
    let p;
    try { p = await api("/api/training/progress"); } catch (e) { box.appendChild(el("p", e.message, "err")); return; }
    const pend = p.pending_review;
    box.appendChild(el("p", "Waiting for review: " + pend.assessments + " assessment(s), " + pend.runs + " scenario run(s), " + pend.scenarios + " scenario(s).",
      pend.assessments + pend.runs + pend.scenarios ? "bad" : "muted"));
    box.appendChild(el("h3", "Courses"));
    const t = el("table"); row(t, ["Course", "Category", "Enrolled", "Completed", "Sessions held", "Attendance", "Assessed", "Passed"]);
    p.courses.forEach(c => row(t, [c.code + " " + c.title, c.category, c.enrolled, c.completed, c.sessions.held || 0,
      c.attendance_rate == null ? "no records" : c.attendance_rate + "%", c.assessed, c.passed]));
    if (!p.courses.length) row(t, ["No courses yet."]);
    box.appendChild(t);
    box.appendChild(el("h3", "Scenario results (approved runs)"));
    const t2 = el("table"); row(t2, ["Scenario", "Passed", "Failed"]);
    p.scenarios.forEach(s => row(t2, [s.code + " " + s.title, s.pass, s.fail]));
    if (!p.scenarios.length) row(t2, ["No approved runs yet."]);
    box.appendChild(t2);
    box.appendChild(el("h3", "Instructors"));
    const t3 = el("table"); row(t3, ["Instructor", "Upcoming sessions", "Held", "Hours taught", "Next"]);
    (await api("/api/training/instructors")).forEach(i => row(t3, [i.display_name || i.username, i.sessions_upcoming, i.sessions_held, i.hours_taught,
      i.next ? i.next.title + ", " + when(i.next.starts_at) : "-"]));
    box.appendChild(t3);
  }

  async function assess(box) {
    box.textContent = "";
    const tpls = (await api("/api/r/assessments?limit=500&active=true")).items;
    const trainees = await R.refOptions("trainees") || [];
    const f = el("div", null, "card");
    const tSel = el("select"), pSel = el("select"), area = el("div"), result = el("div");
    tSel.setAttribute("aria-label", "Assessment"); pSel.setAttribute("aria-label", "Trainee");
    tpls.forEach(t => tSel.appendChild(new Option(t.title, t.id)));
    trainees.forEach(t => pSel.appendChild(new Option(t.label, t.id)));
    const l1 = el("label", "Assessment template"); l1.appendChild(tSel); const l2 = el("label", "Trainee"); l2.appendChild(pSel);
    f.append(l1, l2, area);
    let inputs = {}, sess, fb;
    async function build() {
      area.textContent = ""; inputs = {};
      const t = tpls.find(x => x.id === +tSel.value); if (!t) return;
      area.appendChild(el("p", "Pass mark " + t.pass_mark + "%. Criteria without evidence stop the assessment: nothing is assumed.", "muted"));
      t.criteria.forEach(c => {
        if (c.source === "manual") {
          const i = el("input"); i.type = "number"; i.min = 0; i.max = c.max; i.step = "any";
          const l = el("label", c.label + " (0-" + c.max + ")" + (c.critical ? ", critical" : "")); l.appendChild(i); area.appendChild(l); inputs[c.key] = i;
        } else area.appendChild(el("p", c.label + ": " + ({ trainer: "from the trainer result (" + c.metric + ", target " + c.target + ")", attendance: "from recorded attendance" }[c.source] || c.source), "muted"));
      });
      if (t.criteria.some(c => c.source === "trainer")) {
        sess = el("select"); sess.setAttribute("aria-label", "Trainer result");
        const name = (trainees.find(x => x.id === +pSel.value) || {}).label || "";
        const list = name ? await api("/api/sessions?limit=50&soldier=" + encodeURIComponent(name)).catch(() => []) : [];
        list.forEach(s => sess.appendChild(new Option("#" + s.id + " " + s.mode + " " + when(s.created_at) + " acc " + s.accuracy + "%", s.id)));
        if (!list.length) sess.appendChild(new Option("No trainer results for this trainee", ""));
        const l = el("label", "Trainer result"); l.appendChild(sess); area.appendChild(l);
      } else sess = null;
      fb = el("textarea"); fb.placeholder = "Feedback for the trainee"; area.appendChild(fb);
    }
    tSel.onchange = build; pSel.onchange = build;
    const go = button("Record assessment", async () => {
      result.textContent = "";
      try {
        const manual = {}; Object.entries(inputs).forEach(([k, i]) => { if (i.value !== "") manual[k] = +i.value; });
        const r = await post("/api/assessment-records", { assessment_id: +tSel.value, trainee_id: +pSel.value, inputs: manual,
          trainer_session_id: sess && sess.value ? +sess.value : null, feedback: fb.value });
        breakdown(result, r); result.appendChild(el("p", "Saved. Another instructor must review it before it counts.", "muted"));
      } catch (e) { result.appendChild(el("p", e.message, "err")); }
    }, "");
    f.append(go, result);
    box.appendChild(f);
    if (!tpls.length) box.appendChild(el("p", "Create an assessment template first.", "muted")); else await build();
  }

  async function history(box) {
    box.textContent = "";
    const trainees = await R.refOptions("trainees") || [];
    const sel = el("select"); sel.setAttribute("aria-label", "Trainee");
    trainees.forEach(t => sel.appendChild(new Option(t.label, t.id)));
    const out = el("div"); box.append(sel, out);
    sel.onchange = async () => {
      out.textContent = "";
      const h = await api("/api/trainees/" + sel.value + "/history");
      out.appendChild(el("h3", "Competencies"));
      const c = el("table"); row(c, ["Competency", "Latest", "Best", "Assessed"]);
      h.competencies.forEach(x => row(c, [x.competency, x.latest + "%", x.best + "%", x.count]));
      if (!h.competencies.length) row(c, ["None recorded (competencies come from approved assessments)."]);
      out.appendChild(c);
      out.appendChild(el("h3", "History"));
      const t = el("table"); row(t, ["When", "Kind", "What"]);
      h.history.forEach(x => row(t, [when(x.at), x.kind, x.text]));
      if (!h.history.length) row(t, ["Nothing recorded yet."]);
      out.appendChild(t);
    };
    if (trainees.length) sel.onchange();
  }

  R.dialog = dialog; R.post = post;     // shared with the other module scripts (personnel.js, ...)
  R.views.Training = [
    { key: "overview", title: "Overview", render: overview },
    { key: "assess", title: "Record assessment", render: assess, perm: "assessments.record" },
    { key: "history", title: "Trainee history", render: history },
  ];
  R.formatters.assessment_records = { percent: v => v + "%" };
  R.formatters.scenario_runs = { percent: v => v + "%" };
})();
