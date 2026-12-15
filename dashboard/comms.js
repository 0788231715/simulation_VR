// Communications and coordination (Phase 11): header inbox badge, emergency alert bar with acknowledgement, and the
// Communications module for every account: inbox and conversations, compose, notifications, announcements, tasks,
// incident reports, and (with permission) communication status with the disconnected-device simulation.
// Every value shown comes from the API (inserted as text).
"use strict";
const Comms = (() => {
  const R = Records;
  const lab = (t, e) => { const l = el("label", t + " "); l.appendChild(e); return l; };
  function input(type = "text", attrs = {}) { const e = el("input"); e.type = type; Object.assign(e, attrs); return e; }
  function choice(map, blank) {
    const s = el("select");
    if (blank != null) { const o = el("option", blank); o.value = ""; s.appendChild(o); }
    Object.entries(map).forEach(([k, v]) => { const o = el("option", v); o.value = k; s.appendChild(o); });
    return s;
  }
  const say = (msg, cls, text) => { msg.className = cls; msg.textContent = text; };
  const fail = (box, e) => box.appendChild(el("p", e.message, "err"));
  const ago = s => s ? when(s) : "-";
  let timer = 0, dirCache = null;
  // accounts that can be messaged or given work (GET /api/comms/directory); null when this role cannot start messages
  async function people() {
    if (dirCache) return dirCache;
    try { dirCache = (await api("/api/comms/directory")).map(u => ({ id: u.id, label: (u.display_name ? u.display_name + " (" + u.username + ")" : u.username) + " · " + u.role })); }
    catch { return null; }
    return dirCache;
  }

  // ---- header: badge, device state, alert bar ------------------------------------------------------------------------------
  async function refresh() {
    if (!me) return;
    let s; try { s = await api("/api/comms/summary"); } catch { return; }
    const b = $("inboxBtn"), n = s.unread_messages + s.unread_notifications;
    b.hidden = false; b.textContent = "Inbox";
    if (n) { const c = el("span", String(n), "count"); b.appendChild(c); }
    b.setAttribute("aria-label", "Inbox, " + n + " unread");
    const d = $("device"); d.hidden = s.device === "online"; d.className = "tag " + s.device; d.textContent = "Device " + s.device + " (simulated)";
    const bar = $("alertBar"); bar.replaceChildren(); bar.hidden = !s.alerts.length;
    s.alerts.forEach(a => {
      const row = el("div", "", "alert");
      row.append(el("strong", "ALERT: " + a.title), el("span", a.body), button("Acknowledge", async () => {
        try { await R.post("/api/announcements/" + a.id + "/ack"); refresh(); } catch (e) { alert(e.message); }
      }));
      bar.appendChild(row);
    });
  }
  function start() { $("inboxBtn").onclick = () => tab("module", "Communications"); refresh(); clearInterval(timer); timer = setInterval(refresh, 15000); }
  function stop() { clearInterval(timer); dirCache = null; $("inboxBtn").hidden = true; $("device").hidden = true; $("alertBar").hidden = true; }

  // ---- inbox and conversations ------------------------------------------------------------------------------------------------
  async function inbox(box) {
    let r; try { r = await api("/api/messages/inbox"); } catch (e) { return fail(box, e); }
    const view = el("div");
    box.appendChild(el("p", r.unread + " unread", r.unread ? "bad" : "muted"));
    const t = el("table"); row(t, ["Received", "From", "Subject", "Kind", "Status", ""]);
    r.messages.forEach(m => {
      const tr = row(t, [ago(m.delivered_at), m.from, m.subject, m.kind + (m.request_status ? " (" + m.request_status + ")" : ""), m.status + (m.delayed ? ", delayed" : ""), ""]);
      tr.lastChild.appendChild(button("Open", () => thread(view, m.id, () => { box.replaceChildren(); inbox(box); })));
      if (m.status === "delivered") tr.classList.add("bad");
    });
    if (!r.messages.length) row(t, ["No messages."]);
    box.append(t, view);
  }

  async function thread(view, id, done) {
    let th; try { th = await api("/api/messages/" + id); } catch (e) { view.replaceChildren(el("p", e.message, "err")); return; }
    view.replaceChildren(el("h3", th.subject + (th.request_status ? " · request " + th.request_status : "")));
    if (th.ref_type) view.appendChild(el("p", "About: " + th.ref_type.replace(/_/g, " ") + " #" + th.ref_id, "muted"));
    th.messages.forEach(m => {
      const d = el("div", "", "msg" + (m.mine ? " mine" : ""));
      d.append(el("div", (m.mine ? "You" : m.from) + " · " + when(m.sent_at), "meta"), el("div", m.body));
      view.appendChild(d);
    });
    const ta = el("textarea"); ta.rows = 3; ta.maxLength = 4000; ta.setAttribute("aria-label", "Reply");
    const msg = el("p", "", "muted");
    view.append(ta, button("Reply", async () => {
      try { await R.post("/api/messages", { thread_id: id, body: ta.value }); thread(view, id, done); } catch (e) { say(msg, "err", e.message); }
    }, ""));
    if (th.kind === "request") ["answered", "closed"].forEach(s => view.appendChild(button("Mark " + s, async () => {
      try { await R.post("/api/messages/" + id + "/request-status", { status: s }); thread(view, id, done); } catch (e) { say(msg, "err", e.message); }
    }, "ghost")));
    view.appendChild(msg);
    if (done) refresh();
  }

  async function compose(box) {
    const kind = choice({ direct: "To a person", department: "To a department", request: "General request" });
    const [user, dept, person] = await Promise.all([people(), R.refOptions("departments"), R.refOptions("personnel")]);
    const pick = (items, blank) => { const s = el("select"); const o = el("option", blank); o.value = ""; s.appendChild(o); (items || []).forEach(x => { const p = el("option", x.label); p.value = x.id; s.appendChild(p); }); return s; };
    const toUser = pick(user, "-"), toDept = pick(dept, "-"), toPerson = pick(person, "-");
    const subj = input("text", { maxLength: 120 }), body = el("textarea"); body.rows = 5; body.maxLength = 4000;
    const refT = choice({ personnel: "Personnel", requisition: "Requisition", repair_request: "Repair request", vehicle_trip: "Vehicle trip", work_order: "Work order",
      emergency_incident: "Emergency incident", distribution: "Distribution", evacuation: "Evacuation", course_session: "Course session", incident_report: "Incident report" }, "No link");
    const refId = input("number", { min: 1 }), msg = el("p", "", "muted");
    const area = el("div");
    const show = () => area.replaceChildren(...(kind.value === "department" ? [lab("Department", toDept)] :
      kind.value === "request" ? [lab("Person", toUser), lab("or department", toDept)] : [lab("Person (account)", toUser), lab("or member of personnel", toPerson)]));
    kind.onchange = show; show();
    if (!user && !person) area.appendChild(el("p", "Your role can reply to messages but not start them.", "muted"));
    box.append(lab("Kind", kind), area, lab("Subject", subj), lab("Message", body), lab("Link to record", refT), lab("Record number", refId), button("Send", async () => {
      const b = { kind: kind.value, subject: subj.value, body: body.value, ref_type: refT.value || null, ref_id: refT.value ? +refId.value : null };
      if (kind.value === "department") b.to_department_id = +toDept.value || null;
      else if (toPerson.value && kind.value === "direct") b.to_personnel_id = +toPerson.value;
      else if (toUser.value) b.to_user_id = +toUser.value; else b.to_department_id = +toDept.value || null;
      try { const r = await R.post("/api/messages", b); say(msg, "ok", "Sent: " + r.delivery.delivered + " delivered, " + r.delivery.queued + " queued (device offline or degraded)."); subj.value = body.value = ""; }
      catch (e) { say(msg, "err", e.message); }
    }, ""), msg);
  }

  async function sent(box) {
    let r; try { r = await api("/api/messages/sent"); } catch (e) { return fail(box, e); }
    const t = el("table"); row(t, ["Sent", "Subject", "Kind", "Queued", "Delivered", "Read", "Recipients"]);
    r.forEach(m => {
      const tr = row(t, [when(m.sent_at), m.subject, m.kind, m.counts.queued, m.counts.delivered, m.counts.read,
        m.recipients.map(x => x.user + ": " + x.status + (x.delayed ? " (delayed)" : "")).join(", ")]);
      if (m.counts.queued) tr.classList.add("bad");
    });
    if (!r.length) row(t, ["Nothing sent yet."]);
    box.appendChild(t);
  }

  async function notifications(box) {
    let r; try { r = await api("/api/notifications"); } catch (e) { return fail(box, e); }
    box.appendChild(el("p", r.unread + " unread. Notifications come from what happens in other modules and need your action.", "muted"));
    const t = el("table"); row(t, ["When", "What", "Details", "Record"]);
    r.items.forEach(n => { const tr = row(t, [when(n.created_at), n.title, n.body, n.ref_type ? n.ref_type.replace(/_/g, " ") + " #" + n.ref_id : "-"]); if (!n.read_at) tr.classList.add("bad"); });
    if (!r.items.length) row(t, ["No notifications."]);
    box.append(t, button("Mark all read", async () => { await R.post("/api/notifications/read", { all: true }); box.replaceChildren(); notifications(box); refresh(); }, "ghost"));
  }

  // ---- announcements ---------------------------------------------------------------------------------------------------------
  async function announcements(box) {
    let r; try { r = await api("/api/announcements"); } catch (e) { return fail(box, e); }
    const out = el("div");
    r.forEach(a => {
      const d = el("div", "", "msg");
      d.append(el("div", (a.kind === "alert" ? "ALERT · " : "") + a.priority + " · " + when(a.created_at) + " · to " + a.audience, "meta"), el("strong", a.title), el("div", a.body));
      if (a.require_ack) d.appendChild(a.acknowledged ? el("p", "Acknowledged", "ok") : button("Acknowledge", async () => { await R.post("/api/announcements/" + a.id + "/ack"); box.replaceChildren(); announcements(box); refresh(); }));
      if (can("comms.monitor")) d.appendChild(button("Who has acknowledged", async () => {
        const s = await api("/api/announcements/" + a.id + "/acks");
        d.appendChild(el("p", s.read + " of " + s.audience + " read, " + s.acknowledged + " acknowledged" + (s.pending.length ? ". Waiting: " + s.pending.join(", ") : "")));
      }, "ghost"));
      if (can("comms.announce")) d.appendChild(button("Withdraw", async () => { if (!confirm("Withdraw \"" + a.title + "\" for everyone?")) return; await R.post("/api/announcements/" + a.id + "/withdraw"); box.replaceChildren(); announcements(box); }, "ghost"));
      out.appendChild(d);
    });
    if (!r.length) out.appendChild(el("p", "No current announcements.", "muted"));
    if (can("comms.announce")) {
      const kind = choice({ announcement: "Announcement", alert: "Emergency alert (needs acknowledgement)" }), title = input("text", { maxLength: 120 }), body = el("textarea");
      body.rows = 3; body.maxLength = 4000;
      const aud = choice({ all: "Everyone", department: "A department", role: "A role" }), depts = await R.refOptions("departments") || [];
      const dept = el("select"); depts.forEach(x => { const o = el("option", x.label); o.value = x.id; dept.appendChild(o); });
      const role = input("text", { maxLength: 20, placeholder: "role key, e.g. instructor" }), pr = choice({ normal: "Normal", important: "Important" }), ack = input("checkbox");
      const msg = el("p", "", "muted");
      box.append(el("h3", "Publish"), lab("Kind", kind), lab("Title", title), lab("Text", body), lab("To", aud), lab("Department", dept), lab("Role", role), lab("Priority", pr),
        lab("Ask for acknowledgement", ack), button("Publish", async () => {
          try {
            await R.post("/api/announcements", { kind: kind.value, title: title.value, body: body.value, audience: aud.value, department_id: aud.value === "department" ? +dept.value : null,
              role: aud.value === "role" ? role.value : null, priority: pr.value, require_ack: ack.checked });
            box.replaceChildren(); announcements(box); refresh();
          } catch (e) { say(msg, "err", e.message); }
        }, ""), msg);
    }
    box.prepend(out);
  }

  // ---- tasks ---------------------------------------------------------------------------------------------------------------------
  async function tasks(box) {
    const scope = choice(Object.assign({ mine: "Assigned to me", created: "Created by me" }, can("tasks.manage") ? { department: "Department" } : {}));
    const out = el("div"), msg = el("p", "", "muted");
    const draw = async () => {
      out.replaceChildren();
      let r; try { r = await api("/api/tasks?scope=" + scope.value); } catch (e) { return fail(out, e); }
      const t = el("table"); row(t, ["Task", "Title", "Assignee", "Priority", "Due", "Status", "Progress", "Link", ""]);
      r.forEach(x => {
        const tr = row(t, [x.code, x.title, x.assignee || "-", x.priority, x.due_at ? when(x.due_at) : "-", x.status + (x.overdue ? " (overdue)" : ""), x.progress + "%",
          x.ref_type ? x.ref_type.replace(/_/g, " ") + " #" + x.ref_id : "-", ""]);
        if (x.overdue) tr.classList.add("bad");
        const cell = tr.lastChild;
        if (x.assignee_id === me.id && ["open", "in_progress"].includes(x.status)) {
          cell.appendChild(button("Progress", () => {
            const p = input("number", { min: 0, max: 100, value: x.progress }), n = input("text", { maxLength: 300 }), done = input("checkbox");
            R.dialog("Progress on " + x.code, b => b.append(lab("Progress (%)", p), lab("Note", n), lab("Done", done)),
              () => R.post("/api/tasks/" + x.id + "/progress", { progress: +p.value, note: n.value, done: done.checked }).then(draw), "Save");
          }));
        }
        if (x.status === "done" && can("tasks.manage") && x.assignee_id !== me.id) {
          cell.appendChild(button("Verify", async () => { try { await R.post("/api/tasks/" + x.id + "/verify", { decision: "verify" }); draw(); } catch (e) { say(msg, "err", e.message); } }));
          cell.appendChild(button("Return", async () => { const n = prompt("What is still needed?"); if (!n) return; try { await R.post("/api/tasks/" + x.id + "/verify", { decision: "return", note: n }); draw(); } catch (e) { say(msg, "err", e.message); } }));
        }
      });
      if (!r.length) row(t, ["No tasks."]);
      out.appendChild(t);
    };
    scope.onchange = draw;
    box.append(lab("Show", scope), msg, out);
    if (can("tasks.manage")) {
      const users = await people() || [];
      const who = el("select"); users.forEach(u => { const o = el("option", u.label); o.value = u.id; who.appendChild(o); });
      const title = input("text", { maxLength: 120 }), desc = el("textarea"), pr = choice({ normal: "Normal", low: "Low", high: "High", urgent: "Urgent" }), due = input("datetime-local");
      desc.rows = 2;
      box.append(el("h3", "New task"), lab("Title", title), lab("Description", desc), lab("Assign to", who), lab("Priority", pr), lab("Due", due), button("Create task", async () => {
        try { await R.post("/api/tasks", { title: title.value, description: desc.value, assignee_id: +who.value, priority: pr.value, due_at: due.value ? new Date(due.value).toISOString() : null });
          say(msg, "ok", "Task created and the assignee notified."); title.value = desc.value = ""; scope.value = "created"; draw(); } catch (e) { say(msg, "err", e.message); }
      }, ""));
    }
    draw();
  }

  // ---- incident reports ---------------------------------------------------------------------------------------------------------------
  const CATS = { safety: "Safety hazard", equipment: "Equipment", facility: "Facility", environment: "Environment", conduct: "Conduct (confidential)", welfare: "Welfare (confidential)", other: "Other" };
  async function reports(box) {
    const out = el("div"), msg = el("p", "", "muted");
    const title = input("text", { maxLength: 120 }), desc = el("textarea"), cat = choice(CATS), where = input("text", { maxLength: 120 }), conf = input("checkbox");
    desc.rows = 3;
    const users = can("incidents.manage") ? await people() || [] : [];
    const draw = async () => {
      out.replaceChildren();
      let r; try { r = await api("/api/incident-reports"); } catch (e) { return fail(out, e); }
      const t = el("table"); row(t, ["Report", "Title", "Category", "Severity", "Status", "Reported by", "Assigned to", ""]);
      r.forEach(x => {
        const tr = row(t, [x.code + (x.confidential ? " (confidential)" : ""), x.title, x.category_label, x.severity || "-", x.status, x.reported_by_name || "-", x.assigned_to_name || "-", ""]);
        const cell = tr.lastChild, go = (url, body) => R.post(url, body).then(draw).catch(e => say(msg, "err", e.message));
        cell.appendChild(button("Details", async () => {
          const h = await api("/api/incident-reports/" + x.id + "/history");
          R.dialog(x.code + ": " + x.title, b => { b.append(el("p", x.description), el("p", "Where: " + (x.location || "-")), el("p", "Resolution: " + (x.resolution || "-")));
            const ht = el("table"); row(ht, ["When", "Who", "What"]); h.forEach(e => row(ht, [when(e.at), e.by, e.summary])); b.appendChild(ht); }, null);
        }, "ghost"));
        if (can("incidents.manage")) {
          if (x.status === "submitted") cell.appendChild(button("Classify", () => {
            const c = choice(CATS), s = choice({ low: "Low", medium: "Medium", high: "High" }), rej = input("checkbox"), n = input("text", { maxLength: 300 }); c.value = x.category;
            R.dialog("Classify " + x.code, b => b.append(lab("Category", c), lab("Severity", s), lab("Not taken forward (duplicate, not an incident)", rej), lab("Note", n)),
              () => R.post("/api/incident-reports/" + x.id + "/classify", { category: c.value, severity: s.value, reject: rej.checked, note: n.value }).then(draw), "Save");
          }));
          if (["classified", "assigned"].includes(x.status)) cell.appendChild(button("Assign", () => {
            const u = el("select"); users.forEach(z => { const o = el("option", z.label); o.value = z.id; u.appendChild(o); });
            R.dialog("Assign " + x.code, b => b.append(lab("To", u), el("p", "A task is created for the person assigned.", "muted")),
              () => R.post("/api/incident-reports/" + x.id + "/assign", { assigned_to: +u.value }).then(draw), "Assign");
          }));
          if (x.status === "resolved" && ![x.assigned_to, x.reported_by].includes(me.id)) {
            cell.appendChild(button("Approve", () => go("/api/incident-reports/" + x.id + "/approve", { decision: "approve" })));
            cell.appendChild(button("Return", () => { const n = prompt("What is still needed?"); if (n) go("/api/incident-reports/" + x.id + "/approve", { decision: "return", note: n }); }));
          }
          if (x.status === "approved") cell.appendChild(button("Close", () => confirm("Close " + x.code + "? The reporter is told it is resolved.") && go("/api/incident-reports/" + x.id + "/close", {})));
        }
        if (x.status === "assigned" && (x.assigned_to === me.id || can("incidents.manage"))) cell.appendChild(button("Resolve", () => {
          const r2 = el("textarea"); r2.rows = 3;
          R.dialog("Resolve " + x.code, b => b.append(lab("What was done", r2)), () => R.post("/api/incident-reports/" + x.id + "/resolve", { resolution: r2.value }).then(draw), "Save");
        }));
      });
      if (!r.length) row(t, ["No reports you can see."]);
      out.appendChild(t);
    };
    box.append(el("h3", "Report an incident"), el("p", "Hazards, faults, facilities, the environment, conduct or welfare. Conduct and welfare reports are confidential.", "muted"),
      lab("Title", title), lab("What happened", desc), lab("Category", cat), lab("Where", where), lab("Confidential", conf), button("Submit report", async () => {
        try { const r = await R.post("/api/incident-reports", { title: title.value, description: desc.value, category: cat.value, location: where.value, confidential: conf.checked });
          say(msg, "ok", "Report " + r.code + " submitted. You will be told when it is resolved."); title.value = desc.value = where.value = ""; draw(); } catch (e) { say(msg, "err", e.message); }
      }, ""), msg, el("h3", "Reports"), out);
    draw();
  }

  // ---- communication status and simulation ----------------------------------------------------------------------------------------------
  async function status(box) {
    let r; try { r = await api("/api/comms/status"); } catch (e) { return fail(box, e); }
    box.appendChild(el("p", "Devices: " + r.counts.online + " online, " + r.counts.degraded + " degraded, " + r.counts.offline + " offline · Deliveries (24 h): " +
      r.deliveries_24h.total + ", " + r.deliveries_24h.queued + " queued, " + r.deliveries_24h.delayed + " delayed, " + r.deliveries_24h.read + " read", r.counts.offline ? "bad" : "ok"));
    const sel = new Set();
    const t = el("table"); row(t, ["", "Account", "Role", "Device", "Since", "Queued", "Reason"]);
    r.accounts.forEach(a => {
      const cb = input("checkbox"); cb.setAttribute("aria-label", "Select " + a.user); cb.dataset.user = a.user; cb.onchange = () => cb.checked ? sel.add(a.user_id) : sel.delete(a.user_id);
      const tr = row(t, [can("comms.simulate") ? cb : "", a.user, a.role, a.state + (a.state === "degraded" ? " (" + a.delay_s + " s)" : ""), a.since ? when(a.since) : "-", a.queued, a.reason || ""]);
      if (a.state !== "online") tr.classList.add("bad");
    });
    box.append(t, el("p", r.explanation, "muted"));
    const msg = el("p", "", "muted");
    if (can("comms.simulate")) {
      const st = choice({ offline: "Disconnect (offline)", degraded: "Degrade (delay)", online: "Recover (online)" }), delay = input("number", { min: 0, value: 30 }), reason = input("text", { maxLength: 200 });
      box.append(el("h3", "Simulate (training)"), lab("Set selected devices", st), lab("Delay (s, degraded)", delay), lab("Reason", reason), button("Apply", async () => {
        if (st.value !== "online" && !confirm("Set " + sel.size + " device(s) " + st.value + "? Their messages will be held until recovery.")) return;
        try { const x = await R.post("/api/comms/simulate", { user_ids: [...sel], state: st.value, delay_s: +delay.value, reason: reason.value });
          say(msg, "ok", x.accounts + " device(s) " + x.state + "; " + x.delivered + " queued message(s) delivered."); box.replaceChildren(); status(box); } catch (e) { say(msg, "err", e.message); }
      }, ""), msg);
    }
    const ev = await api("/api/comms/events?limit=50").catch(() => []);
    const et = el("table"); row(et, ["When", "Event", "Account", "Detail"]); ev.forEach(e => row(et, [when(e.at), e.kind, e.user || "-", e.detail || (e.message_id ? "message #" + e.message_id : "")]));
    box.append(el("h3", "Event history"), et);
  }

  R.views.Communications = [
    { key: "inbox", title: "Inbox", render: inbox, always: true },
    { key: "compose", title: "New message", render: compose, always: true },
    { key: "sent", title: "Sent", render: sent, always: true },
    { key: "notifications", title: "Notifications", render: notifications, always: true },
    { key: "announcements", title: "Announcements", render: announcements, always: true },
    { key: "tasks", title: "Tasks", render: tasks, always: true },
    { key: "reports", title: "Incident reports", render: reports, always: true },
    { key: "status", title: "Communication status", render: status, perm: "comms.monitor" },
  ];
  return { start, stop, refresh };
})();
