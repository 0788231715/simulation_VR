// TacSim instructor dashboard. Plain script, no build step. All values from the server are inserted with
// textContent, never as HTML.
"use strict";
const $ = id => document.getElementById(id);
const MODES = { stand: "Standing targets", move: "Moving targets", dis: "Disassemble", asm: "Assemble", test: "Test", fibua: "FIBUA" };
const ENV = { village: "Village (fictional)", jungle: "Rainforest valley (fictional)", urban: "District town (fictional)", desert: "Arid basin waystation (fictional)", plain: "Plain ground" };
const STATUS = { serviceable: "Serviceable", unserviceable: "Unserviceable", in_repair: "In repair", retired: "Retired" };
// Generic record-keeping prompts only; the unit replaces them with its own inspection orders.
const CHECKS = ["All listed parts present", "Orange inert marking visible", "INERT TRAINING MODEL plate legible", "No visible damage", "Clean"];
const CATEGORY = { training_aid: "Training aid", communications: "Communications", medical: "Medical", engineering: "Engineering", field: "Field equipment",
  office: "Office", workshop: "Workshop", vehicle_equipment: "Vehicle equipment", other: "Other" };
const CONDITION = { good: "Good", fair: "Fair", poor: "Poor" };
Object.entries(CATEGORY).forEach(([k, v]) => $("qc").appendChild(new Option(v, k)));
Object.entries(CONDITION).forEach(([k, v]) => $("qcond").appendChild(new Option(v, k)));
const CSTATUS = { available: "Available", partial: "Partly built", not_built: "Not built" };
let me = null, exercises = [], trainees = [], items = [], depts = [], curEx = null, curItem = null, liveTimer = 0, resultsTimer = 0;
const can = p => !!(me && me.permissions && me.permissions[p]);
const deptName = id => (depts.find(d => d.id === id) || {}).name || "-";

// a thin loading bar while any request has been running for more than 250 ms
let pending = 0, busyTimer = 0;
function busy(d) {
  pending = Math.max(0, pending + d);
  clearTimeout(busyTimer);
  if (pending) busyTimer = setTimeout(() => { $("busy").hidden = false; }, 250); else $("busy").hidden = true;
}
async function api(path, opt = {}) {
  busy(1);
  let r;
  try {
    r = await fetch(path, { credentials: "same-origin", headers: opt.body ? { "Content-Type": "application/json" } : {}, ...opt,
      body: opt.body ? JSON.stringify(opt.body) : undefined });
  } catch (e) { throw new Error("The server could not be reached. Check the connection and try again."); }
  finally { busy(-1); }
  if (r.status === 401 && !path.startsWith("/api/auth/login")) { showLogin(); throw new Error("Log in first."); }
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = await r.json(); msg = typeof j.detail === "string" ? j.detail : (j.detail || []).map(d => d.msg).join("; "); } catch (e) { /* not JSON */ }
    throw new Error(msg || "Request failed (" + r.status + ")");
  }
  return r.status === 204 ? null : r.json();
}
function el(tag, text, cls) { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
function row(tb, cells) {
  const tr = el("tr");
  cells.forEach(c => { const td = el("td"); if (c instanceof Node) td.appendChild(c); else td.textContent = c == null ? "" : c; tr.appendChild(td); });
  tb.appendChild(tr); return tr;
}
function button(text, fn, cls = "small") { const b = el("button", text, cls); b.type = "button"; b.onclick = fn; return b; }
const when = s => new Date(s).toLocaleString();
const fail = (id, e) => { $(id).textContent = e.message; };

// ---- login --------------------------------------------------------------------------------------------
function showLogin() {
  me = null; clearInterval(liveTimer); clearInterval(resultsTimer);
  if (typeof Comms !== "undefined") Comms.stop();
  if (typeof Overview !== "undefined") Overview.stop();
  $("login").hidden = false; $("tabs").hidden = true; document.querySelectorAll(".tab").forEach(t => t.hidden = true);
  $("who").textContent = ""; $("outBtn").hidden = $("pwBtn").hidden = true; $("lu").focus();
}
$("loginForm").onsubmit = async e => {
  e.preventDefault(); $("lerr").textContent = "";
  try { me = await api("/api/auth/login", { method: "POST", body: { username: $("lu").value.trim(), password: $("lp").value } }); $("lp").value = ""; await start(); }
  catch (err) { fail("lerr", err); }
};
$("outBtn").onclick = async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); showLogin(); };
$("pwBtn").onclick = () => { $("pwErr").textContent = ""; $("pwForm").reset(); $("pwDlg").showModal(); };
$("pwSave").onclick = async e => {
  e.preventDefault();
  try { await api("/api/auth/password", { method: "POST", body: { old_password: $("po").value, new_password: $("pn").value } }); $("pwDlg").close(); showLogin(); $("lerr").textContent = "Password changed. Log in again."; }
  catch (err) { fail("pwErr", err); }
};

async function start() {
  me = await api("/api/auth/me");   // includes the permissions of the account's role
  document.querySelectorAll("[data-perm]").forEach(e => e.classList.toggle("noperm", !can(e.dataset.perm)));
  $("login").hidden = true; $("tabs").hidden = false; $("outBtn").hidden = $("pwBtn").hidden = false;
  $("who").textContent = (me.display_name || me.username) + " (" + me.role + ")";
  document.querySelector('[data-tab="results"]').textContent = can("results.read_all") ? "Results" : "My results";
  if (can("departments.read")) await loadDepts();
  await Records.load().catch(() => []);
  const mt = $("modTabs"); mt.textContent = "";
  Records.modules().forEach(m => { const b = el("button", m); b.type = "button"; b.dataset.tab = "module"; b.dataset.module = m; b.onclick = () => tab("module", m); mt.appendChild(b); });
  if (typeof Overview !== "undefined") await Overview.start();
  tab("overview");
  if (typeof Comms !== "undefined") Comms.start();
  clearInterval(resultsTimer); resultsTimer = setInterval(() => { if (!$("results").hidden) loadResults(); }, 10000);
}
document.querySelectorAll("nav button").forEach(b => b.onclick = () => tab(b.dataset.tab));
function tab(name, mod) {
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.tab === name && (b.dataset.module || "") === (mod || "")));
  document.querySelectorAll(".tab").forEach(t => t.hidden = t.id !== name);
  if (name === "module") return Records.module($("module"), mod);
  ({ overview: () => Overview.load(), results: loadResults, trainees: loadTrainees, exercises: loadExercises, equipment: loadItems, accounts: loadAccounts,
     catalogue: loadCatalogue, org: loadOrg, audit: () => loadAudit(false) })[name]();
}

// ---- results ------------------------------------------------------------------------------------------
async function loadResults() {
  const q = new URLSearchParams({ limit: 200 });
  if ($("f").value.trim()) q.set("soldier", $("f").value.trim());
  if ($("m").value) q.set("mode", $("m").value);
  if ($("rx").value) q.set("exercise_id", $("rx").value);
  const c = new URLSearchParams(); if ($("m").value) c.set("mode", $("m").value); if ($("rx").value) c.set("exercise_id", $("rx").value);
  $("csv").href = "/api/reports/sessions.csv?" + c;
  if (can("exercises.manage") && !exercises.length) await refreshExerciseList();
  const a = await api("/api/sessions?" + q), tb = $("tb");
  const exName = id => (exercises.find(x => x.id === id) || {}).title || "";
  tb.replaceChildren();
  a.forEach(s => row(tb, [when(s.created_at), s.soldier, s.weapon, MODES[s.mode] || s.mode, s.position, s.score, s.accuracy + "%", s.rating, exName(s.exercise_id)]));
  $("n").textContent = a.length;
  $("avg").textContent = a.length ? (a.reduce((x, s) => x + s.accuracy, 0) / a.length).toFixed(1) + "%" : "-";
}
$("f").oninput = loadResults; $("m").onchange = loadResults; $("rx").onchange = loadResults;
async function refreshExerciseList() {
  exercises = await api("/api/exercises");
  const keep = $("rx").value; $("rx").replaceChildren(new Option("All exercises", ""));
  exercises.forEach(x => $("rx").appendChild(new Option(x.title, x.id))); $("rx").value = keep;
}

// ---- trainees -----------------------------------------------------------------------------------------
async function loadTrainees() {
  trainees = await api("/api/trainees");
  const users = can("users.manage") ? await api("/api/users") : [], tb = $("ttb"); tb.replaceChildren();
  trainees.forEach(t => {
    const u = users.find(x => x.id === t.user_id);
    const active = el("input"); active.type = "checkbox"; active.checked = t.active; active.setAttribute("aria-label", "Active");
    active.disabled = !can("trainees.manage");
    active.onchange = () => api("/api/trainees/" + t.id, { method: "PATCH", body: { active: active.checked } }).catch(e => alert(e.message));
    const csv = el("a", "CSV", "btn small"); csv.href = "/api/reports/sessions.csv?trainee_id=" + t.id;
    row(tb, [t.name, t.group, deptSelect(t.department_id, can("trainees.manage"), v => api("/api/trainees/" + t.id, { method: "PATCH", body: { department_id: v } })),
      u ? u.username : (t.user_id ? "yes" : "-"), active, button("Summary", () => summary(t)), csv]);
  });
}
async function summary(t) {
  const s = await api("/api/trainees/" + t.id + "/summary"), box = $("tsum");
  box.replaceChildren(el("h2", t.name + (t.group ? " (" + t.group + ")" : "")));
  if (!s.by_mode.length) box.appendChild(el("p", "No linked results yet.", "muted"));
  s.by_mode.forEach(m => box.appendChild(el("p", (MODES[m.mode] || m.mode) + ": " + m.sessions + " sessions, average accuracy " + m.avg_accuracy + "%, best score " + m.best_score)));
  box.hidden = false;
}
$("tForm").onsubmit = async e => {
  e.preventDefault(); $("terr").textContent = "";
  try { await api("/api/trainees", { method: "POST", body: { name: $("tn").value.trim(), group: $("tg").value.trim(), department_id: deptValue("td") } }); $("tn").value = ""; loadTrainees(); }
  catch (err) { fail("terr", err); }
};

// ---- exercises ----------------------------------------------------------------------------------------
Object.entries(MODES).forEach(([k, v]) => {
  const l = el("label"), c = el("input"); c.type = "checkbox"; c.value = k; c.checked = k === "test"; l.append(c, " " + v); $("ea").appendChild(l);
});
$("eForm").onsubmit = async e => {
  e.preventDefault(); $("eerr").textContent = "";
  const body = { title: $("et").value.trim(), environment: $("ee").value, weather: $("ew").value, time_of_day: $("eh").value,
    activities: [...$("ea").querySelectorAll("input:checked")].map(c => c.value), notes: $("en").value, scheduled_for: $("ed").value || null };
  try { const x = await api("/api/exercises", { method: "POST", body }); $("eForm").reset(); await loadExercises(); openExercise(x.id); }
  catch (err) { fail("eerr", err); }
};
async function loadExercises() {
  await refreshExerciseList();
  if (!trainees.length) trainees = await api("/api/trainees");
  const tb = $("etb"); tb.replaceChildren();
  exercises.forEach(x => {
    const tr = row(tb, [x.scheduled_for || "-", x.title, ENV[x.environment] + ", " + x.weather + ", " + x.time_of_day,
      x.activities.map(a => MODES[a] || a).join(", "), x.status, button("Manage", () => openExercise(x.id))]);
    tr.classList.toggle("sel", curEx && curEx.id === x.id);
  });
  if (curEx) openExercise(curEx.id);
}
async function openExercise(id) {
  curEx = exercises.find(x => x.id === id); if (!curEx) return;
  $("edetail").hidden = false; $("edTitle").textContent = curEx.title;
  document.querySelectorAll("[data-status]").forEach(b => b.classList.toggle("on", b.dataset.status === curEx.status));
  $("ecsv").href = "/api/reports/sessions.csv?exercise_id=" + id;
  $("eAdd").replaceChildren(...trainees.filter(t => t.active).map(t => new Option(t.name + (t.group ? " (" + t.group + ")" : ""), t.id)));
  await loadParticipation();
  clearInterval(liveTimer);   // a live view while the exercise is open
  if (curEx.status === "open") liveTimer = setInterval(() => { if (!$("exercises").hidden) loadParticipation(); }, 5000);
  $("eLive").textContent = curEx.status === "open" ? "(updates every 5 s)" : "";
}
async function loadParticipation() {
  const p = await api("/api/exercises/" + curEx.id + "/participation"), tb = $("ptb"); tb.replaceChildren();
  if (!p.trainees.length) { const tr = row(tb, ["No trainees assigned yet."]); tr.firstChild.colSpan = 8; }
  p.trainees.forEach(t => {
    const last = t.last ? (MODES[t.last.mode] || t.last.mode) + ": " + t.last.score + " (" + t.last.rating + "), " + when(t.last.created_at) : "-";
    const todo = el("span", t.modes_missing.map(m => MODES[m]).join(", ") || (t.sessions ? "Done" : "-"), t.modes_missing.length ? "bad" : "ok");
    row(tb, [t.name, t.group, t.sessions, t.modes_done.map(m => MODES[m] || m).join(", ") || "-", todo, t.best_score ?? "-", last,
      button("Remove", async () => { await api("/api/exercises/" + curEx.id + "/assign/" + t.trainee_id, { method: "DELETE" }); loadParticipation(); }, "small ghost")]);
  });
}
document.querySelectorAll("[data-status]").forEach(b => b.onclick = async () => {
  await api("/api/exercises/" + curEx.id, { method: "PATCH", body: { status: b.dataset.status } }); loadExercises();
});
$("eAddBtn").onclick = async () => {
  if (!$("eAdd").value) return;
  await api("/api/exercises/" + curEx.id + "/assign", { method: "POST", body: { trainee_ids: [+$("eAdd").value] } }); loadParticipation();
};
$("eAddGroup").onclick = async () => {
  const t = trainees.find(x => x.id === +$("eAdd").value); if (!t) return;
  const ids = trainees.filter(x => x.active && x.group === t.group).map(x => x.id);
  if (!confirm("Assign all " + ids.length + " active trainees in group \"" + (t.group || "(no group)") + "\"?")) return;
  await api("/api/exercises/" + curEx.id + "/assign", { method: "POST", body: { trainee_ids: ids } }); loadParticipation();
};

// ---- equipment ----------------------------------------------------------------------------------------
async function loadItems() {
  items = await api("/api/equipment");
  const tb = $("qtb"); tb.replaceChildren();
  items.forEach(i => {
    const s = el("select"); s.setAttribute("aria-label", "Status"); s.disabled = !can("equipment.manage");
    Object.entries(STATUS).forEach(([k, v]) => s.appendChild(new Option(v, k))); s.value = i.status;
    s.onchange = () => api("/api/equipment/" + i.id, { method: "PATCH", body: { status: s.value } }).then(() => { i.status = s.value; if (curItem && curItem.id === i.id) openItem(i.id); });
    const c = el("select"); c.setAttribute("aria-label", "Condition"); c.disabled = !can("equipment.manage");
    Object.entries(CONDITION).forEach(([k, v]) => c.appendChild(new Option(v, k))); c.value = i.condition || "good";
    c.onchange = () => api("/api/equipment/" + i.id, { method: "PATCH", body: { condition: c.value } }).then(() => { i.condition = c.value; }).catch(e => { c.value = i.condition; toast(e.message); });
    row(tb, [i.label, $("qk").querySelector('option[value="' + i.kind + '"]')?.text || i.kind, CATEGORY[i.category] || i.category || "-", s, c, i.location,
      deptSelect(i.department_id, can("equipment.manage"), v => api("/api/equipment/" + i.id, { method: "PATCH", body: { department_id: v } })),
      button("Records", () => openItem(i.id))])
      .classList.toggle("sel", curItem && curItem.id === i.id);
  });
}
$("qForm").onsubmit = async e => {
  e.preventDefault(); $("qerr").textContent = "";
  try { await api("/api/equipment", { method: "POST", body: { kind: $("qk").value, label: $("ql").value.trim(), location: $("qloc").value.trim(), department_id: deptValue("qd"),
    category: $("qc").value, condition: $("qcond").value } }); $("ql").value = ""; loadItems(); }
  catch (err) { fail("qerr", err); }
};
function checklist(list) {
  $("iList").replaceChildren(...list.map(t => { const l = el("label"), c = el("input"); c.type = "checkbox"; c.dataset.item = t; l.style.flexDirection = "row"; l.append(c, " " + t); return l; }));
}
$("iNewBtn").onclick = () => {
  const t = $("iNew").value.trim(); if (!t) return;
  const cur = [...$("iList").querySelectorAll("input")].map(c => c.dataset.item); checklist([...cur, t]); $("iNew").value = "";
};
async function openItem(id) {
  curItem = items.find(i => i.id === id); if (!curItem) return;
  $("qdetail").hidden = false; $("qdTitle").textContent = curItem.label + " - " + (STATUS[curItem.status] || curItem.status);
  checklist(CHECKS); $("iRes").textContent = "";
  const [ins, mnt] = await Promise.all([api("/api/equipment/" + id + "/inspections"), api("/api/equipment/" + id + "/maintenance")]);
  const all = [...ins.map(x => ({ t: x.created_at, k: "Inspection: " + x.result.toUpperCase(),
    d: x.checklist.map(c => (c.ok ? "OK " : "NOT OK ") + c.item).join("; ") + (x.notes ? " | " + x.notes : "") })),
    ...mnt.map(x => ({ t: x.created_at, k: "Maintenance", d: x.action }))].sort((a, b) => b.t.localeCompare(a.t));
  const tb = $("htb"); tb.replaceChildren();
  all.forEach(x => row(tb, [when(x.t), x.k, x.d]));
  if (!all.length) row(tb, ["", "No records yet.", ""]);
  loadItems();
}
$("iForm").onsubmit = async e => {
  e.preventDefault();
  const list = [...$("iList").querySelectorAll("input")].map(c => ({ item: c.dataset.item, ok: c.checked }));
  const result = list.every(c => c.ok) ? "pass" : "fail";
  await api("/api/equipment/" + curItem.id + "/inspections", { method: "POST", body: { result, checklist: list, notes: $("iNotes").value } });
  $("iNotes").value = ""; await openItem(curItem.id); $("iRes").textContent = "Saved: " + result.toUpperCase();
};
$("mForm").onsubmit = async e => {
  e.preventDefault();
  await api("/api/equipment/" + curItem.id + "/maintenance", { method: "POST", body: { action: $("mAct").value } });
  $("mAct").value = ""; openItem(curItem.id);
};

// ---- accounts -----------------------------------------------------------------------------------------
async function loadAccounts() {
  const [users, ts, roles] = await Promise.all([api("/api/users"), can("trainees.read") ? api("/api/trainees") : [], can("roles.read") ? api("/api/roles") : []]);
  trainees = ts;
  const keep = $("ur").value;
  if (roles.length) { $("ur").replaceChildren(...roles.map(r => new Option(r.name, r.key))); $("ur").value = roles.some(r => r.key === keep) ? keep : "trainee"; }
  $("ut").replaceChildren(new Option("(no trainee record)", ""), ...ts.filter(t => !t.user_id).map(t => new Option(t.name, t.id)));
  const tb = $("utb"); tb.replaceChildren();
  users.forEach(u => {
    const active = el("input"); active.type = "checkbox"; active.checked = u.active; active.disabled = u.id === me.id; active.setAttribute("aria-label", "Active");
    active.onchange = () => api("/api/users/" + u.id, { method: "PATCH", body: { active: active.checked } }).catch(e => { alert(e.message); active.checked = !active.checked; });
    let role = u.role;
    if (roles.length && u.id !== me.id) {
      role = el("select"); role.setAttribute("aria-label", "Role of " + u.username);
      roles.forEach(r => role.appendChild(new Option(r.name, r.key))); role.value = u.role;
      role.onchange = () => api("/api/users/" + u.id, { method: "PATCH", body: { role: role.value } })
        .then(() => loadAccounts()).catch(e => { alert(e.message); role.value = u.role; });
    }
    row(tb, [u.username, u.display_name, role, deptSelect(u.department_id, true, v => api("/api/users/" + u.id, { method: "PATCH", body: { department_id: v } })),
      active, button("Reset password", async () => {
      const p = prompt("New password for " + u.username + " (10+ characters):"); if (!p) return;
      try { await api("/api/users/" + u.id, { method: "PATCH", body: { password: p } }); alert("Password changed. That account has been logged out."); }
      catch (e) { alert(e.message); }
    }, "small ghost")]);
  });
}
$("ur").onchange = () => { $("ut").disabled = $("ur").value !== "trainee"; if ($("ut").disabled) $("ut").value = ""; };
$("uForm").onsubmit = async e => {
  e.preventDefault(); $("uerr").textContent = "";
  const body = { username: $("uu").value.trim(), display_name: $("un").value.trim(), role: $("ur").value, password: $("up").value,
    trainee_id: $("ut").value ? +$("ut").value : null, department_id: deptValue("ud") };
  try { await api("/api/users", { method: "POST", body }); $("uForm").reset(); loadAccounts(); }
  catch (err) { fail("uerr", err); }
};

// ---- departments ----------------------------------------------------------------------------------------
async function loadDepts() {
  depts = await api("/api/departments");
  document.querySelectorAll("select.dept").forEach(s => {
    const keep = s.value;
    s.replaceChildren(new Option(s.id === "dp" ? "(top level)" : "(no department)", ""),
      ...depts.filter(d => d.active).map(d => new Option(d.name + " (" + d.code + ")", d.id)));
    s.value = keep;
  });
}
const deptValue = id => (can("departments.read") && $(id).value ? +$(id).value : null);
// A department picker for a table row; changes are saved at once (or plain text when it cannot be changed)
function deptSelect(value, editable, save) {
  if (!can("departments.read")) return "-";
  if (!editable) return deptName(value);
  const s = el("select"); s.setAttribute("aria-label", "Department");
  s.append(new Option("(none)", ""), ...depts.map(d => new Option(d.name, d.id))); s.value = value ?? "";
  s.onchange = () => save(s.value ? +s.value : null).catch(e => { alert(e.message); s.value = value ?? ""; });
  return s;
}
async function loadOrg() {
  await loadDepts();
  const tb = $("dtb"), manage = can("departments.manage"); tb.replaceChildren();
  depts.forEach(d => {
    const active = el("input"); active.type = "checkbox"; active.checked = d.active; active.disabled = !manage; active.setAttribute("aria-label", "Active");
    active.onchange = () => api("/api/departments/" + d.id, { method: "PATCH", body: { active: active.checked } }).then(loadOrg).catch(e => { alert(e.message); loadOrg(); });
    let parent = deptName(d.parent_id);
    if (manage) {
      parent = el("select"); parent.setAttribute("aria-label", "Part of");
      parent.append(new Option("(top level)", ""), ...depts.filter(x => x.id !== d.id).map(x => new Option(x.name, x.id))); parent.value = d.parent_id ?? "";
      parent.onchange = () => api("/api/departments/" + d.id, { method: "PATCH", body: { parent_id: parent.value ? +parent.value : null } }).then(loadOrg).catch(e => { alert(e.message); loadOrg(); });
    }
    row(tb, [d.name, d.code, parent, active, manage ? button("Rename", async () => {
      const n = prompt("New name for " + d.name + ":", d.name); if (!n || n === d.name) return;
      try { await api("/api/departments/" + d.id, { method: "PATCH", body: { name: n.trim() } }); loadOrg(); } catch (e) { alert(e.message); }
    }, "small ghost") : ""]);
  });
  if (!depts.length) { const tr = row(tb, ["No departments yet."]); tr.firstChild.colSpan = 5; }
  if (can("roles.read")) await loadRoles();
}
$("dForm").onsubmit = async e => {
  e.preventDefault(); $("derr").textContent = "";
  try { await api("/api/departments", { method: "POST", body: { name: $("dn").value.trim(), code: $("dc").value.trim(), parent_id: $("dp").value ? +$("dp").value : null } }); $("dForm").reset(); loadOrg(); }
  catch (err) { fail("derr", err); }
};

// ---- roles ----------------------------------------------------------------------------------------------
let perms = [], editingRole = null;
async function loadRoles() {
  const [roles, ps] = await Promise.all([api("/api/roles"), api("/api/permissions")]); perms = ps;
  const tb = $("rtb"); tb.replaceChildren();
  roles.forEach(r => {
    const list = r.permissions.map(g => g.permission + (g.scope === "department" ? " (own department)" : "")).join(", ") || "(none)";
    const name = el("span"); name.append(el("b", r.name), " " + r.key + (r.builtin ? " - built-in" : ""), el("br"), el("span", r.description, "muted"));
    const acts = el("span");
    if (!r.builtin && can("roles.manage")) acts.append(button("Edit", () => editRole(r), "small ghost"), " ", button("Delete", async () => {
      if (!confirm("Delete role " + r.name + "?")) return;
      try { await api("/api/roles/" + r.key, { method: "DELETE" }); loadRoles(); } catch (e) { alert(e.message); }
    }, "small ghost"));
    row(tb, [name, r.users, list, acts]);
  });
  if (!editingRole) permBoxes({});
}
function permBoxes(selected) {
  $("rPerms").replaceChildren(...perms.map(p => {
    const l = el("label"), c = el("input"); c.type = "checkbox"; c.value = p.permission; c.checked = p.permission in selected;
    l.append(c, " " + p.permission, el("span", " - " + p.description, "muted"));
    if (p.scopable) {
      const s = el("select"); s.setAttribute("aria-label", "Scope of " + p.permission);
      s.append(new Option("all records", "all"), new Option("own department only", "department")); s.value = selected[p.permission] || "all"; l.append(" ", s);
    }
    return l;
  }));
}
function editRole(r) {
  editingRole = r.key; $("rfTitle").textContent = "Edit role " + r.name; $("rk").value = r.key; $("rk").disabled = true;
  $("rn").value = r.name; $("rdsc").value = r.description; $("rCancel").hidden = false;
  permBoxes(Object.fromEntries(r.permissions.map(g => [g.permission, g.scope])));
}
$("rCancel").onclick = () => { editingRole = null; $("rForm").reset(); $("rk").disabled = false; $("rfTitle").textContent = "New custom role"; $("rCancel").hidden = true; permBoxes({}); };
$("rForm").onsubmit = async e => {
  e.preventDefault(); $("rerr").textContent = "";
  const permissions = [...$("rPerms").querySelectorAll("label")].filter(l => l.querySelector("input").checked)
    .map(l => ({ permission: l.querySelector("input").value, scope: l.querySelector("select")?.value || "all" }));
  const body = { name: $("rn").value.trim(), description: $("rdsc").value.trim(), permissions };
  try {
    if (editingRole) await api("/api/roles/" + editingRole, { method: "PATCH", body });
    else await api("/api/roles", { method: "POST", body: { key: $("rk").value.trim(), ...body } });
    $("rCancel").onclick(); loadRoles();
  } catch (err) { fail("rerr", err); }
};

// ---- catalogue --------------------------------------------------------------------------------------------
let catalogue = [], curEntry = null;
async function loadCatalogue() {
  const q = new URLSearchParams();
  if ($("ck").value) q.set("kind", $("ck").value);
  if ($("cs").value) q.set("status", $("cs").value);
  if ($("cq").value.trim()) q.set("q", $("cq").value.trim());
  catalogue = await api("/api/catalogue?" + q);
  const n = s => catalogue.filter(c => c.status === s).length;
  $("cCounts").replaceChildren(...["available", "partial", "not_built"].map(s => { const c = el("div", null, "card"); c.append(CSTATUS[s] + ": ", el("b", String(n(s)))); return c; }));
  const tb = $("ctb"); tb.replaceChildren();
  catalogue.forEach(c => {
    const st = el("span", CSTATUS[c.status] || c.status, "st-" + c.status);
    row(tb, [c.code, c.title, c.category, c.environment || "-", st, [c.notes, c.description].filter(Boolean).join(" ") || "-",
      can("catalogue.manage") ? button("Edit", () => editEntry(c), "small ghost") : ""]);
  });
  if (!catalogue.length) { const tr = row(tb, ["Nothing matches."]); tr.firstChild.colSpan = 7; }
}
$("ck").onchange = loadCatalogue; $("cs").onchange = loadCatalogue; $("cq").oninput = loadCatalogue;
function editEntry(c) {
  curEntry = c; $("cdTitle").textContent = c.code + " " + c.title; $("cdStatus").value = c.status;
  $("cdDesc").value = c.description; $("cdNotes").value = c.notes; $("cdErr").textContent = ""; $("cDlg").showModal();
}
$("cdSave").onclick = async e => {
  e.preventDefault();
  try { await api("/api/catalogue/" + curEntry.id, { method: "PATCH", body: { status: $("cdStatus").value, description: $("cdDesc").value, notes: $("cdNotes").value } }); $("cDlg").close(); loadCatalogue(); }
  catch (err) { fail("cdErr", err); }
};

// ---- audit log ----------------------------------------------------------------------------------------------
let auditLast = null;
const brief = o => o ? Object.entries(o).map(([k, v]) => k + "=" + (typeof v === "object" && v !== null ? JSON.stringify(v) : v)).join(", ") : "";
async function loadAudit(more) {
  const q = new URLSearchParams({ limit: 100 });
  if ($("aa").value) q.set("action", $("aa").value);
  if (more && auditLast) q.set("before_id", auditLast);
  const a = await api("/api/audit?" + q), tb = $("atb");
  if (!more) tb.replaceChildren();
  a.forEach(x => {
    const ch = x.before || x.after ? (x.before ? brief(x.before) + "  ->  " : "") + brief(x.after) : "";
    row(tb, [when(x.at), x.actor_name || (x.actor_id ? "#" + x.actor_id : "trainer / server"), x.action, x.summary, ch, x.ip]);
  });
  if (a.length) auditLast = a[a.length - 1].id;
  $("aMore").hidden = a.length < 100;
  if (!more && !a.length) row(tb, ["", "", "", "No entries.", "", ""]);
}
$("aa").onchange = () => loadAudit(false); $("aRefresh").onclick = () => loadAudit(false); $("aMore").onclick = () => loadAudit(true);

// ---- start --------------------------------------------------------------------------------------------
start().catch(() => showLogin());
