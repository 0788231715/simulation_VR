// Peace support and humanitarian assistance (Phase 10): community overview with gaps and overlaps, needs assessment
// form, distribution desk, evacuation board with roll call, and the Learning module for every account (lessons with
// knowledge checks and dilemmas, the exercise simulator with after-action report, the public message check).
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
  const list = url => api(url).then(x => x.items || x).catch(() => []);
  const fail = (box, e) => box.appendChild(el("p", e.message, "err"));
  const say = (msg, cls, text) => { msg.className = cls; msg.textContent = text; };
  const act = (text, url, reload, body) => button(text, async () => { try { await R.post(url, body || {}); reload(); } catch (e) { alert(e.message); } });
  const pct = v => v == null ? "-" : Math.round(v * 100) + "%";
  const SECTORS = { water: "Water", food: "Food", shelter: "Shelter", health: "Health", sanitation: "Sanitation and hygiene", protection: "Protection and safety", access: "Access to services" };
  const SEV = { 0: "0 none", 1: "1 minor", 2: "2 moderate", 3: "3 severe", 4: "4 extreme" };

  function guidance(box, g) {
    box.replaceChildren(el("p", "Guidance score " + Math.round(g.score * 100) + "%", g.score >= .75 ? "ok" : "bad"));
    g.issues.forEach(i => box.appendChild(el("p", "• " + i.found.join(", ") + ": " + i.advice)));
    g.notes.forEach(n => box.appendChild(el("p", "• " + n)));
    box.appendChild(el("p", g.explanation, "muted"));
  }

  // ---- overview ---------------------------------------------------------------------------------------------------------
  async function overview(box) {
    let r; try { r = await api("/api/humanitarian/overview"); } catch (e) { return fail(box, e); }
    box.appendChild(el("p", r.people_in_need + " people in need (latest assessments) · " + r.gaps.length + " coordination gap(s) · " + r.overlaps.length + " overlap(s)", r.gaps.length ? "bad" : "ok"));
    const t = el("table"); row(t, ["Community", "Population", "Priority", "Assessed", "In need", "Registered (households / people)", "Services", "Open feedback"]);
    r.communities.forEach(c => {
      const tr = row(t, [c.name, c.population, c.priority_text, c.assessed || "-", c.people_in_need ?? "-", c.registered_households + " / " + c.registered_people,
        Object.entries(c.services).map(([k, v]) => k + ": " + v.join(", ")).join(" · ") || "none", c.open_feedback]);
      if (c.priority >= 3) tr.classList.add("bad");
    });
    if (!r.communities.length) row(t, ["No communities yet."]);
    box.appendChild(t);
    if (r.gaps.length) { const g = el("table"); row(g, ["Gap: community", "Sector", "Need"]); r.gaps.forEach(x => row(g, [x.community, x.sector, x.severity]).classList.add("bad")); box.append(el("h3", "Gaps"), g); }
    if (r.overlaps.length) { const o = el("table"); row(o, ["Overlap: community", "Sector", "Providers"]); r.overlaps.forEach(x => row(o, [x.community, x.sector, x.providers.join(", ")])); box.append(el("h3", "Overlaps (check coordination)"), o); }
    const s = el("table"); row(s, ["Supply", "On hand", "Daily need", "Days of cover"]);
    r.supply_cover.forEach(x => { const tr = row(s, [x.supply, x.on_hand, x.daily_need, x.days ?? "-"]); if (x.days != null && x.days < 3) tr.classList.add("bad"); });
    box.append(el("h3", "Supply cover against people in need"), s, el("p", r.explanation, "muted"));
  }

  async function assess(box) {
    const comms = await list("/api/r/communities?limit=500");
    if (!comms.length) return box.appendChild(el("p", "Register a community first.", "muted"));
    const c = el("select"); comms.forEach(x => { const o = el("option", x.name); o.value = x.id; c.appendChild(o); });
    const day = input("date", { value: new Date().toISOString().slice(0, 10) }), pin = input("number", { min: 0, value: 0 });
    const method = choice({ visit: "Site visit", focus_group: "Focus group", survey: "Household survey", key_informant: "Key informants" });
    const rates = {}, grid = el("div");
    Object.entries(SECTORS).forEach(([k, v]) => { const s = choice(SEV); s.dataset.sector = k; rates[k] = s; grid.appendChild(lab(v, s)); });
    const msg = el("p", "", "muted");
    box.append(el("p", "Rate each sector from 0 (no need) to 4 (extreme). The priority is computed and explained.", "muted"), lab("Community", c), lab("Day", day),
      lab("Method", method), grid, lab("People in need", pin), button("Save assessment", async () => {
        try {
          const r = await R.post("/api/r/needs_assessments", { community_id: +c.value, day: day.value, method: method.value, people_in_need: +pin.value,
            sectors: Object.fromEntries(Object.entries(rates).map(([k, s]) => [k, +s.value])) });
          say(msg, r.priority >= 3 ? "bad" : "ok", "Priority " + r.priority + " (" + r.explanation + ")");
        } catch (e) { say(msg, "err", e.message); }
      }, ""), msg);
  }

  // ---- distribution desk ------------------------------------------------------------------------------------------------------
  async function desk(box) {
    const ds = (await list("/api/r/distributions?limit=500")).filter(d => d.status === "open");
    if (!ds.length) return box.appendChild(el("p", "No open distribution. Plan one under Distributions and open it.", "muted"));
    const pick = el("select"); ds.forEach(d => { const o = el("option", d.code + " · " + d.kind + " · " + d.day); o.value = d.id; pick.appendChild(o); });
    const out = el("div");
    const draw = async () => {
      out.replaceChildren();
      let r; try { r = await api("/api/distributions/" + pick.value + "/report"); } catch (e) { return fail(out, e); }
      out.appendChild(el("p", r.served + " of " + r.households + " households served · " + r.vulnerable_served + " of " + r.vulnerable + " with specific needs · issued " + r.issued,
        r.vulnerable_served < r.vulnerable ? "bad" : "ok"));
      const t = el("table"); row(t, ["Household", "Size", "Specific needs", ""]);
      r.not_served.sort((a, b) => b.specific_needs.length - a.specific_needs.length).forEach(h => {
        const tr = row(t, [h.code, h.size, h.specific_needs.join(", ") || "-", ""]);
        const hh = (hs.find(x => x.code === h.code) || {}).id;
        tr.lastChild.appendChild(button("Give", async () => {
          try { const l = await R.post("/api/distributions/" + pick.value + "/lines", { household_id: hh }); msg.className = "ok"; msg.textContent = l.household + " received " + l.quantity + " (" + l.explanation + ")"; draw(); }
          catch (e) { say(msg, "err", e.message); }
        }));
        if (h.specific_needs.length) tr.classList.add("bad");
      });
      if (!r.not_served.length) row(t, ["Every registered household has been served."]);
      out.append(el("h3", "Not yet served (specific needs first)"), t, button("Close distribution", async () => {
        if (!confirm("Close " + r.distribution.code + " and issue " + r.issued + " from stock?")) return;
        try { const c = await R.post("/api/distributions/" + pick.value + "/close"); say(msg, "ok", "Closed: issued " + c.issued + " from stock."); out.replaceChildren(); }
        catch (e) { say(msg, "err", e.message); }
      }, ""));
    };
    const msg = el("p", "", "muted");
    const hs = await list("/api/r/households?limit=500");
    pick.onchange = draw; box.append(lab("Distribution", pick), msg, out); draw();
  }

  R.actions.distributions = (d, reload) => {
    if (!can("humanitarian.manage")) return [];
    if (d.status === "planned") return [act("Open", "/api/distributions/" + d.id + "/open", reload)];
    if (d.status === "open") return [act("Close", "/api/distributions/" + d.id + "/close", reload)];
    return [];
  };
  R.actions.evacuations = (e, reload) => e.status === "requested" && can("humanitarian.manage") && e.requested_by !== me.id ? [act("Approve", "/api/evacuations/" + e.id + "/approve", reload)] : [];

  // ---- evacuation board ----------------------------------------------------------------------------------------------------------
  async function evacuation(box) {
    const evs = await list("/api/r/evacuations?limit=500");
    if (!evs.length) return box.appendChild(el("p", "No evacuations. Request one under Evacuations.", "muted"));
    const pick = el("select"); evs.forEach(e => { const o = el("option", e.code + " · " + e.reason); o.value = e.id; pick.appendChild(o); });
    const out = el("div"), msg = el("p", "", "muted");
    const draw = async () => {
      out.replaceChildren();
      let m; try { m = await api("/api/evacuations/" + pick.value + "/manifest"); } catch (e) { return fail(out, e); }
      const e = m.evacuation, c = m.counts, live = !["completed", "cancelled"].includes(e.status) && can("humanitarian.manage");
      out.append(el("h3", e.code + " · " + e.status + " · " + e.priority),
        el("p", m.people + " people: " + c.registered + " registered, " + c.boarded + " boarded, " + c.arrived + " arrived, " + c.stayed + " stayed, " + c.missing + " missing · " +
          "specific needs: " + m.specific_needs.arrived + " of " + m.specific_needs.people + " arrived", c.missing ? "bad" : "ok"));
      if (live) {
        const bar = el("div", "", "actions");
        if (e.status === "requested" && e.requested_by !== me.id) bar.appendChild(button("Approve", () => post("/api/evacuations/" + e.id + "/approve")));
        bar.appendChild(button("Register people", () => {
          const ta = el("textarea"); ta.rows = 6; ta.placeholder = "One person per line: name; needs (mobility, medical, older_person, child, unaccompanied, pregnant)";
          R.dialog("Register people for " + e.code, b => b.appendChild(ta), () => R.post("/api/evacuations/" + e.id + "/evacuees", {
            people: ta.value.split("\n").map(l => l.trim()).filter(Boolean).map(l => { const [n, nd] = l.split(";"); return { name: n.trim(), needs: (nd || "").split(",").map(x => x.trim()).filter(Boolean) }; })
          }).then(draw), "Register");
        }));
        if (["approved", "in_progress"].includes(e.status)) bar.appendChild(button("Book transport", () => post("/api/evacuations/" + e.id + "/transport", {}, r => r.trips.length + " trip(s) booked; " + r.waiting + " still waiting")));
        if (e.status === "in_progress") bar.appendChild(button("Complete", () => post("/api/evacuations/" + e.id + "/complete")));
        out.appendChild(bar);
      }
      const t = el("table"); row(t, ["Name", "Specific needs", "Trip", "Status", "Note", ""]);
      m.list.forEach(x => {
        const tr = row(t, [x.name, (x.needs || []).join(", ") || "-", x.trip_id ? "#" + x.trip_id : "waiting", x.status, x.note || "", ""]);
        if (x.status === "missing") tr.classList.add("bad");
        if (live) {
          const next = { registered: ["boarded", "stayed", "missing"], boarded: ["arrived", "missing"], missing: ["arrived", "stayed"] }[x.status] || [];
          next.forEach(s => tr.lastChild.appendChild(button(s[0].toUpperCase() + s.slice(1), () => {
            const note = ["missing", "stayed"].includes(s) ? prompt(s === "missing" ? "Last seen where and when?" : "Why are they staying?") : "";
            if (note === null) return;
            post("/api/evacuees/" + x.id + "/status", { status: s, note: note || "" });
          })));
        }
      });
      if (!m.list.length) row(t, ["Nobody registered yet."]);
      out.appendChild(t);
    };
    const post = async (url, body, text) => { try { const r = await R.post(url, body || {}); say(msg, "ok", text ? text(r) : "Done."); draw(); } catch (e) { say(msg, "err", e.message); } };
    pick.onchange = draw; box.append(lab("Evacuation", pick), msg, out); draw();
  }

  async function exResults(box) {
    const rows = await api("/api/humanitarian/exercises?all=true").catch(() => []);
    const t = el("table"); row(t, ["#", "Account", "Exercise", "Seed", "Status", "Score", "Scenario run"]);
    rows.forEach(x => row(t, [x.id, x.user, x.title, x.seed, x.status + (x.status === "active" ? " (step " + x.step + ")" : ""), x.percent == null ? "-" : x.percent + "%", x.run_id ? "#" + x.run_id : "-"]));
    if (!rows.length) row(t, ["No exercises yet."]);
    const l = await api("/api/humanitarian/lessons/results").catch(() => []);
    const u = el("table"); row(u, ["Account", "Lesson", "Best", "Attempts"]); l.forEach(x => row(u, [x.user, x.lesson, x.best + "%", x.attempts]));
    if (!l.length) row(u, ["No lesson results yet."]);
    box.append(el("h3", "Exercises"), t, el("h3", "Lessons"), u);
  }

  // ---- learning (every account) ------------------------------------------------------------------------------------------------
  async function lessons(box) {
    let ls; try { ls = await api("/api/humanitarian/lessons"); } catch (e) { return fail(box, e); }
    const pick = el("select"); ls.forEach((x, i) => { const o = el("option", x.title + (x.best != null ? " (best " + x.best + "%)" : "")); o.value = i; pick.appendChild(o); });
    const out = el("div");
    const draw = () => {
      const x = ls[+pick.value], qs = [], ds = {};
      out.replaceChildren(el("h3", x.title));
      const ul = el("ul"); x.points.forEach(p => ul.appendChild(el("li", p))); out.appendChild(ul);
      const radios = (name, opts) => { const f = el("div"); opts.forEach((o, i) => { const r = input("radio", { name, value: i }); const l = el("label", " " + o); l.prepend(r); f.appendChild(l); }); return f; };
      x.questions.forEach((q, i) => { out.append(el("p", (i + 1) + ". " + q.q)); const f = radios(x.key + "q" + i, q.options); qs.push(f); out.appendChild(f); });
      x.dilemmas.forEach(d => { out.append(el("p", "Case: " + d.case)); const f = radios(x.key + d.key, d.options); ds[d.key] = f; out.appendChild(f); });
      const res = el("div"), val = f => { const c = f.querySelector("input:checked"); return c ? +c.value : -1; };
      out.append(button("Check answers", async () => {
        res.replaceChildren();
        try {
          const r = await R.post("/api/humanitarian/lessons/" + x.key + "/attempt", { answers: qs.map(val), choices: Object.fromEntries(Object.entries(ds).map(([k, f]) => [k, val(f)])) });
          res.appendChild(el("p", r.percent + "% (" + r.explanation + ")", r.percent >= 70 ? "ok" : "bad"));
          r.questions.forEach(q => res.appendChild(el("p", (q.correct ? "✓ " : "✗ ") + q.q + " " + (q.correct ? "" : "Answer: " + q.answer + ". ") + q.why, q.correct ? "" : "bad")));
          r.dilemmas.forEach(d => res.appendChild(el("p", "Case: " + d.chosen + " (" + d.rating + "/2). " + d.why + (d.rating < 2 ? " Better: " + d.best : ""))));
          x.best = Math.max(x.best || 0, r.percent);
        } catch (e) { res.appendChild(el("p", e.message, "err")); }
      }, ""), res);
    };
    pick.onchange = draw; box.append(lab("Lesson", pick), out); draw();
  }

  async function messageCheck(box) {
    const ta = el("textarea"); ta.rows = 4; ta.maxLength = 4000; ta.placeholder = "Write a public information message";
    const out = el("div");
    box.append(el("p", "Rule-based guidance on conflict-sensitive public information. A person still reviews every public message.", "muted"), lab("Message", ta),
      button("Check message", async () => { try { guidance(out, await R.post("/api/communication/check", { text: ta.value })); } catch (e) { out.replaceChildren(el("p", e.message, "err")); } }, ""), out);
  }

  async function exercise(box) {
    let tpls; try { tpls = await api("/api/humanitarian/templates"); } catch (e) { return fail(box, e); }
    const mine = await api("/api/humanitarian/exercises").catch(() => []);
    const tpl = el("select"); tpls.forEach(t => { const o = el("option", t.title); o.value = t.key; tpl.appendChild(o); });
    const seed = input("number", { min: 0, value: 1 }), brief = el("p", "", "muted"), play = el("div"), msg = el("p", "", "muted");
    const showBrief = () => { const t = tpls.find(x => x.key === tpl.value); brief.textContent = t.brief + " " + t.steps + " steps of half a day. Trucks: " + t.trucks + ", medical teams: " + t.teams + "."; };
    tpl.onchange = showBrief; showBrief();
    const resume = el("select"); [["", "Start a new exercise"], ...mine.filter(x => x.status === "active").map(x => [x.id, "Continue #" + x.id + " " + x.title + " (step " + x.step + ")"]),
      ...mine.filter(x => x.status === "finished").map(x => [x.id, "Report #" + x.id + " " + x.title + " (" + x.percent + "%)"])].forEach(([v, t]) => { const o = el("option", t); o.value = v; resume.appendChild(o); });
    box.append(el("p", "Fictional exercises. The simulation is deterministic: the same seed and decisions give the same result.", "muted"),
      lab("Exercise", resume), lab("Scenario", tpl), lab("Seed", seed), brief,
      button("Start", async () => { try { render(await R.post("/api/humanitarian/exercises", { template: tpl.value, seed: +seed.value })); } catch (e) { say(msg, "err", e.message); } }, ""),
      button("Open", async () => { if (resume.value) render(await api("/api/humanitarian/exercises/" + resume.value)); }, "ghost"), msg, play);

    async function render(x) {
      play.replaceChildren();
      if (x.status === "finished") return report(x.id);
      const v = x.view;
      play.appendChild(el("h3", x.title + " · step " + v.step + " of " + v.steps + " · seed " + x.seed));
      play.appendChild(el("p", "Stock left: " + v.stock.water + " l water, " + v.stock.rations + " rations · " + v.trucks + " trucks (" + v.capacity.truck_water_l + " l or " +
        v.capacity.truck_rations + " rations each; limited access x1.5, cut x3) · " + v.teams + " medical team(s) of " + v.capacity.team_cases + " cases"));
      v.injects.filter(i => i.text).forEach(i => play.appendChild(el("p", "▶ " + i.text + (i.message ? " (mention: " + i.message.join(", ") + ")" : ""), "bad")));
      if (v.known_partner_deliveries.length) play.appendChild(el("p", "Partner plan: " + v.known_partner_deliveries.map(p => "step " + p.step + " " + p.site + " " + p.water + " l, " + p.rations + " rations").join("; "), "muted"));
      const t = el("table"); row(t, ["Site", "People", "Vulnerable", "Access", "Water need (l)", "Rations need", "Cases", "Water", "Rations", "Teams"]);
      const inputs = {};
      v.needs.forEach(n => {
        const w = input("number", { min: 0, value: 0, step: 100 }), r = input("number", { min: 0, value: 0, step: 10 }), tm = input("number", { min: 0, value: 0, max: v.teams });
        [w, r, tm].forEach((e, i) => { e.dataset.site = n.site; e.dataset.kind = ["water", "rations", "teams"][i]; e.setAttribute("aria-label", n.site + " " + e.dataset.kind); });
        inputs[n.site] = { w, r, tm };
        row(t, [n.site, n.pop, Math.round(n.vuln * 100) + "%", n.access, n.water, n.rations, n.cases, w, r, tm]);
      });
      play.appendChild(t);
      const msgText = el("textarea"); msgText.rows = 3; msgText.maxLength = 1000;
      const g = el("div");
      const needMsg = v.injects.find(i => i.message);
      if (needMsg) play.append(lab("Public message", msgText), button("Check message", async () => guidance(g, await R.post("/api/communication/check", { text: msgText.value, must_mention: needMsg.message })), "ghost"), g);
      const dil = v.injects.find(i => i.dilemma);
      let dsel = null;
      if (dil) { dsel = choice(Object.fromEntries(dil.dilemma.options.map((o, i) => [i, o])), "Choose"); play.append(el("p", "Decision: " + dil.dilemma.question), dsel); }
      const err = el("p", "", "err");
      play.append(button(v.step === v.steps ? "Finish exercise" : "Next step", async () => {
        err.textContent = "";
        try {
          const r = await R.post("/api/humanitarian/exercises/" + x.id + "/step", { message: msgText.value, choice: dsel && dsel.value !== "" ? +dsel.value : null,
            allocations: Object.fromEntries(Object.entries(inputs).map(([s, i]) => [s, { water: +i.w.value, rations: +i.r.value, teams: +i.tm.value }])) });
          render(r);
        } catch (e) { err.textContent = e.message; }
      }, ""), err);
      if (x.log.length) {
        const last = x.log[x.log.length - 1], lt = el("table"); row(lt, ["Last step: site", "Water", "Food", "Medical"]);
        last.rows.forEach(r => row(lt, [r.site, pct(r.cov_water), pct(r.cov_rations), pct(r.cov_medical)]));
        play.appendChild(lt);
      }
    }

    async function report(id) {
      let r; try { r = await api("/api/humanitarian/exercises/" + id + "/report"); } catch (e) { return fail(play, e); }
      play.append(el("h3", "After-action report: " + r.exercise.title + " (seed " + r.exercise.seed + ")"),
        el("p", "Score " + r.score.percent + "% · " + r.score.result + (r.run_id ? " · recorded as scenario run #" + r.run_id + " for review" : ""), r.score.result === "pass" ? "ok" : "bad"));
      const t = el("table"); row(t, ["Objective", "Achieved", "How it is measured"]);
      Object.entries(r.outcomes).forEach(([k, v]) => row(t, [k.replace(/_/g, " "), pct(v), r.why[k]]));
      play.appendChild(t);
      play.appendChild(el("h3", "What went well"));
      r.went_well.forEach(s => play.appendChild(el("p", "✓ " + s)));
      play.appendChild(el("h3", "What to improve"));
      r.to_improve.forEach(s => play.appendChild(el("p", "• " + s)));
      r.score.reasons.forEach(s => play.appendChild(el("p", s, "muted")));
    }
  }

  R.views.Humanitarian = [
    { key: "overview", title: "Overview", render: overview },
    { key: "assess", title: "Assess needs", render: assess, perm: "humanitarian.manage" },
    { key: "desk", title: "Distribution desk", render: desk, perm: "humanitarian.manage" },
    { key: "evacuation", title: "Evacuation board", render: evacuation },
    { key: "results", title: "Learning results", render: exResults },
  ];
  R.views.Learning = [
    { key: "exercise", title: "Humanitarian exercise", render: exercise, always: true },
    { key: "lessons", title: "Civilian protection lessons", render: lessons, always: true },
    { key: "message", title: "Message check", render: messageCheck, always: true },
  ];
})();
