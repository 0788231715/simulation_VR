// TacSim instructor dashboard. Plain script, no build step. All values from the server are inserted with
// textContent, never as HTML.
"use strict";
const $ = id => document.getElementById(id);
const MODES = { stand: "Standing targets", move: "Moving targets", dis: "Disassemble", asm: "Assemble", test: "Test", fibua: "FIBUA" };
const ENV = { village: "Village (fictional)", plain: "Plain ground" };
const STATUS = { serviceable: "Serviceable", unserviceable: "Unserviceable", in_repair: "In repair", retired: "Retired" };
// Generic record-keeping prompts only; the unit replaces them with its own inspection orders.
const CHECKS = ["All listed parts present", "Orange inert marking visible", "INERT TRAINING MODEL plate legible", "No visible damage", "Clean"];
let me = null, exercises = [], trainees = [], items = [], curEx = null, curItem = null, liveTimer = 0, resultsTimer = 0;

async function api(path, opt = {}) {
  const r = await fetch(path, { credentials: "same-origin", headers: opt.body ? { "Content-Type": "application/json" } : {}, ...opt,
    body: opt.body ? JSON.stringify(opt.body) : undefined });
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
  $("login").hidden = false; $("tabs").hidden = true; document.querySelectorAll(".tab").forEach(t => t.hidden = true);
  $("who").textContent = ""; $("outBtn").hidden = $("pwBtn").hidden = true; $("lu").focus();
}
$("loginForm").onsubmit = async e => {
  e.preventDefault(); $("lerr").textContent = "";
  try { me = await api("/api/auth/login", { method: "POST", body: { username: $("lu").value.trim(), password: $("lp").value } }); $("lp").value = ""; start(); }
  catch (err) { fail("lerr", err); }
};
$("outBtn").onclick = async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); showLogin(); };
$("pwBtn").onclick = () => { $("pwErr").textContent = ""; $("pwForm").reset(); $("pwDlg").showModal(); };
$("pwSave").onclick = async e => {
  e.preventDefault();
  try { await api("/api/auth/password", { method: "POST", body: { old_password: $("po").value, new_password: $("pn").value } }); $("pwDlg").close(); showLogin(); $("lerr").textContent = "Password changed. Log in again."; }
  catch (err) { fail("pwErr", err); }
};

function start() {
  const inst = me.role === "instructor";
  document.body.classList.toggle("inst-hidden", !inst);
  $("login").hidden = true; $("tabs").hidden = false; $("outBtn").hidden = $("pwBtn").hidden = false;
  $("who").textContent = (me.display_name || me.username) + " (" + me.role + ")";
  document.querySelector('[data-tab="results"]').textContent = inst ? "Results" : "My results";
  tab("results");
  clearInterval(resultsTimer); resultsTimer = setInterval(() => { if (!$("results").hidden) loadResults(); }, 10000);
}
document.querySelectorAll("nav button").forEach(b => b.onclick = () => tab(b.dataset.tab));
function tab(name) {
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach(t => t.hidden = t.id !== name);
  ({ results: loadResults, trainees: loadTrainees, exercises: loadExercises, equipment: loadItems, accounts: loadAccounts })[name]();
}

// ---- results ------------------------------------------------------------------------------------------
async function loadResults() {
  const q = new URLSearchParams({ limit: 200 });
  if ($("f").value.trim()) q.set("soldier", $("f").value.trim());
  if ($("m").value) q.set("mode", $("m").value);
  if ($("rx").value) q.set("exercise_id", $("rx").value);
  const c = new URLSearchParams(); if ($("m").value) c.set("mode", $("m").value); if ($("rx").value) c.set("exercise_id", $("rx").value);
  $("csv").href = "/api/reports/sessions.csv?" + c;
  if (me.role === "instructor" && !exercises.length) await refreshExerciseList();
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
  const users = await api("/api/users"), tb = $("ttb"); tb.replaceChildren();
  trainees.forEach(t => {
    const u = users.find(x => x.id === t.user_id);
    const active = el("input"); active.type = "checkbox"; active.checked = t.active; active.setAttribute("aria-label", "Active");
    active.onchange = () => api("/api/trainees/" + t.id, { method: "PATCH", body: { active: active.checked } }).catch(e => alert(e.message));
    const csv = el("a", "CSV", "btn small"); csv.href = "/api/reports/sessions.csv?trainee_id=" + t.id;
    row(tb, [t.name, t.group, u ? u.username : "-", active, button("Summary", () => summary(t)), csv]);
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
  try { await api("/api/trainees", { method: "POST", body: { name: $("tn").value.trim(), group: $("tg").value.trim() } }); $("tn").value = ""; loadTrainees(); }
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
    const s = el("select"); s.setAttribute("aria-label", "Status");
    Object.entries(STATUS).forEach(([k, v]) => s.appendChild(new Option(v, k))); s.value = i.status;
    s.onchange = () => api("/api/equipment/" + i.id, { method: "PATCH", body: { status: s.value } }).then(() => { i.status = s.value; if (curItem && curItem.id === i.id) openItem(i.id); });
    row(tb, [i.label, $("qk").querySelector('option[value="' + i.kind + '"]')?.text || i.kind, s, i.location, button("Records", () => openItem(i.id))])
      .classList.toggle("sel", curItem && curItem.id === i.id);
  });
}
$("qForm").onsubmit = async e => {
  e.preventDefault(); $("qerr").textContent = "";
  try { await api("/api/equipment", { method: "POST", body: { kind: $("qk").value, label: $("ql").value.trim(), location: $("qloc").value.trim() } }); $("ql").value = ""; loadItems(); }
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
  const [users, ts] = await Promise.all([api("/api/users"), api("/api/trainees")]);
  trainees = ts;
  $("ut").replaceChildren(new Option("(no trainee record)", ""), ...ts.filter(t => !t.user_id).map(t => new Option(t.name, t.id)));
  const tb = $("utb"); tb.replaceChildren();
  users.forEach(u => {
    const active = el("input"); active.type = "checkbox"; active.checked = u.active; active.disabled = u.id === me.id; active.setAttribute("aria-label", "Active");
    active.onchange = () => api("/api/users/" + u.id, { method: "PATCH", body: { active: active.checked } }).catch(e => { alert(e.message); active.checked = !active.checked; });
    row(tb, [u.username, u.display_name, u.role, active, button("Reset password", async () => {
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
    trainee_id: $("ut").value ? +$("ut").value : null };
  try { await api("/api/users", { method: "POST", body }); $("uForm").reset(); loadAccounts(); }
  catch (err) { fail("uerr", err); }
};

// ---- start --------------------------------------------------------------------------------------------
api("/api/auth/me").then(u => { me = u; start(); }).catch(() => showLogin());
