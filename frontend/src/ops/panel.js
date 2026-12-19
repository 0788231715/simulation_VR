// The Operations dialog (O in Explore, or the Operations… button): every 3D operation grouped by catalogue category,
// with its codes, recommended environments and length; Start runs it here, or loads a recommended environment first.
// When an operation ends, the same dialog shows the after-action review.
import "./operations.js";
import "./operations2.js";
import { OPS, ops } from "./runtime.js";
import { st, $ } from "../core/state.js";
import { world, environments } from "../world/environmentManager.js";

let chooseEnv = null, setMode = null;
export function initOperations({ loadEnvironment, mode }) {
  chooseEnv = loadEnvironment; setMode = mode;
  const btn = $("opsBtn");
  if (btn) btn.onclick = () => { btn.blur(); showOperations(); };
  ops.on((type, d) => { if (type === "report") showReport(d); if (type === "saved") { const s = $("opsSaved"); if (s) s.textContent = d.saved ? "Result saved to the server." : "Result kept on this device only (no server)."; } });
}

function dialog() {
  let el = $("opsPanel");
  if (el) return el;
  el = document.createElement("div"); el.id = "opsPanel"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "opsTitle");
  el.style.cssText = "position:fixed;inset:0;z-index:6;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center";
  const card = document.createElement("div"); card.className = "card"; card.id = "opsCard";
  card.style.cssText = "max-width:min(1100px,96vw);max-height:92vh;overflow:auto;padding:12px;color:#eee;font-size:13px";
  el.appendChild(card);
  el.addEventListener("keydown", e => { if (e.key === "Escape") hide(); });
  el.addEventListener("click", e => { if (e.target === el) hide(); });
  const css = document.createElement("style"); css.textContent = "#opsPanel[hidden]{display:none!important}";   // the inline display:flex would otherwise beat [hidden]
  document.head.appendChild(css); document.body.appendChild(el);
  return el;
}
function hide() { const el = $("opsPanel"); if (el) el.hidden = true; }
const h = (tag, text, css) => { const e = document.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; };

export function showOperations() {
  const el = dialog(), card = $("opsCard"); el.hidden = false; card.textContent = "";
  card.append(h("h2", "3D operations", "margin:0 0 4px"), h("p", "Disaster response, humanitarian and peace support, engineering, medical, logistics, communications and readiness exercises inside the 3D world. Fictional places and people; general training level, not official procedures. Each one ends with an after-action review and is saved like other trainer results.", "opacity:.85;margin:0 0 8px"));
  const a = ops.active;
  if (a) {
    const row = h("div", "Running: " + a.def.title + " (" + Math.round(a.t / 60) + " min). ", "background:rgba(40,70,30,.85);padding:6px;border-radius:4px;margin-bottom:8px");
    const end = h("button", "End and review"); end.type = "button"; end.onclick = () => { ops.finish("abandoned"); };
    row.appendChild(end); card.appendChild(row);
  }
  const names = Object.fromEntries(environments().map(i => [i.id, i.name]));
  const cats = [...new Set([...OPS.values()].map(o => o.category))].sort();
  for (const c of cats) {
    card.appendChild(h("h3", c, "margin:10px 0 4px;font-size:14px"));
    const grid = h("div", "", "display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px");
    for (const o of [...OPS.values()].filter(x => x.category === c)) {
      const box = h("div", "", "border:1px solid #555;border-radius:6px;padding:8px;display:flex;flex-direction:column;gap:3px");
      box.dataset.op = o.id;
      box.append(h("b", o.title), h("div", o.briefing[0] || "", "opacity:.9"), h("div", o.codes.join(" · ") + " · about " + o.minutes + " min", "opacity:.7;font-size:12px"));
      const here = world.env?.id, good = o.envs.includes(here);
      box.appendChild(h("div", "Best in: " + o.envs.map(e => names[e] || e).join(", "), "opacity:.7;font-size:12px"));
      const go = h("button", good ? "Start here" : "Start here (" + (names[here] || here) + ")"); go.type = "button";
      go.onclick = () => startOp(o.id, null);
      box.appendChild(go);
      if (!good && o.envs[0] && names[o.envs[0]]) { const b2 = h("button", "Load " + names[o.envs[0]] + " and start"); b2.type = "button"; b2.onclick = () => startOp(o.id, o.envs[0]); box.appendChild(b2); }
      grid.appendChild(box);
    }
    card.appendChild(grid);
  }
  const close = h("button", "Close", "margin-top:10px"); close.type = "button"; close.onclick = hide; card.appendChild(close);
  close.focus();
}

export async function startOp(id, envId) {
  hide();
  if (envId && world.env?.id !== envId && chooseEnv) await chooseEnv(envId);
  if (st.mode !== "explore" && setMode) setMode("explore");
  const r = ops.start(id);
  if (typeof r === "string") { const t = $("task"); if (t) { t.style.display = "block"; t.textContent = r; } }
  return r;
}

export function showReport(r) {
  const el = dialog(), card = $("opsCard"); el.hidden = false; card.textContent = "";
  card.append(h("h2", "After-action review: " + r.title, "margin:0 0 4px"),
    h("div", r.environmentName + " · " + Math.floor(r.duration_s / 60) + " min " + (r.duration_s % 60) + " s · outcome: " + r.outcome.replace("_", " ") + " · " + r.codes.join(", "), "opacity:.8"),
    h("div", "Score " + r.score + "% · " + r.rating, "font-size:18px;font-weight:bold;margin:6px 0"),
    h("div", "Ratings use placeholder thresholds (90% excellent, 60% competent; any safety breach caps it). Replace them with your unit's standards.", "opacity:.7;font-size:12px"));
  const sec = (title, items) => { if (!items.length) return; card.appendChild(h("h3", title, "margin:10px 0 2px;font-size:14px")); const ul = h("ul", "", "margin:0;padding-left:18px"); for (const i of items) ul.appendChild(h("li", i)); card.appendChild(ul); };
  sec("What was achieved", r.objectives.map(o => (o.done ? "✓ " : "✗ ") + o.text + (o.need > 1 ? " (" + Math.min(o.count, o.need) + "/" + o.need + ")" : "") + (o.at != null ? " at " + Math.floor(o.at / 60) + ":" + String(o.at % 60).padStart(2, "0") : "") + (o.optional ? " (optional)" : "")));
  sec("Safety", r.breaches.length ? r.breaches.map(b => b.t + " s: " + b.text) : ["No safety breaches recorded."]);
  sec("Points to improve", r.events.filter(e => /expected|before|without|after \d+ s|discourteous|reconsider|risky/i.test(e.text)).map(e => e.t + " s: " + e.text));
  sec("Lessons", r.lessons);
  sec("Timeline", r.events.map(e => e.t + " s: " + e.text));
  sec("Communications", r.comms.map(c => c.t + " s: " + c.kind + " — " + c.text));
  card.appendChild(h("div", "", "margin-top:8px")).id = "opsSaved";
  const again = h("button", "Run it again", "margin-top:10px;margin-right:6px"); again.type = "button"; again.onclick = () => startOp(r.id, null);
  const list = h("button", "All operations", "margin-right:6px"); list.type = "button"; list.onclick = showOperations;
  const close = h("button", "Close"); close.type = "button"; close.onclick = hide;
  card.append(again, list, close); close.focus();
}

export { ops };
