// Scored Test with range commands (Load, Ready, Fire, Cease fire) and the scoreboard.
import { st, name } from "../core/state.js";
import { say } from "../core/audio.js";
import { POS } from "../data/weapons.js";
import { TacAPI } from "../net/api.js";
import { hud, task } from "../ui/panel.js";

// [command, seconds]
export const PHASES = [["Load", 4], ["Ready", 3], ["Fire", 30], ["Cease fire", 0]];
const LOCAL_KEY = "wt_scores";
let sharedDb = null, shared = [], server = [];

export function refreshServerBoard() { TacAPI.leaderboard().then(a => { server = a; if (st.mode === "test") task(); }); }

// Scores kept on this device. Anything that is not a list of score objects (damaged or edited storage) is ignored.
const loadLocal = () => {
  try { const a = JSON.parse(localStorage.getItem(LOCAL_KEY)); return Array.isArray(a) ? a.filter(r => r && typeof r === "object") : []; }
  catch (e) { return []; }
};

function saveScore(r) {
  TacAPI.save({ soldier: r.n, weapon: r.w, mode: "test", position: r.p, score: r.s, shots: r.sh || 0, hits: r.hi || 0, duration_s: 30 }).then(refreshServerBoard);
  if (sharedDb) sharedDb.collection("scores").add(r).catch(() => {});
  try { const a = loadLocal(); a.push(r); a.sort((x, y) => y.s - x.s); localStorage.setItem(LOCAL_KEY, JSON.stringify(a.slice(0, 50))); } catch (e) { /* storage full or blocked */ }
}

export function startTest() { st.tp = 0; st.tt = PHASES[0][1]; st.ammo = 0; st.score = st.shots = st.hits = 0; st.res = ""; say("Load"); }

function nextPhase() {
  st.tp++; say(PHASES[st.tp][0]); st.tt = PHASES[st.tp][1];
  if (st.tp === 1) st.ammo = st.w.mag;
  if (st.tp === 3) {
    const acc = st.shots ? Math.round(st.hits / st.shots * 100) : 0;
    st.res = "<b>Result: " + st.score + " points, " + st.hits + "/" + st.shots + " hits, " + acc + "% accuracy.</b>";
    saveScore({ n: name(), w: st.w.name, p: POS[st.pos].n, s: st.score, a: acc, sh: st.shots, hi: st.hits });
    task();
  }
}

export function updateTest(dt) {
  if (st.mode === "test" && st.tp >= 0 && st.tp < 3) {
    st.tt -= dt; if (st.tt <= 0) nextPhase();
    st.hudT -= dt; if (st.hudT <= 0) { st.hudT = .25; hud(); }
  }
}

export function board() {
  const a = (sharedDb ? shared : server.length ? server : loadLocal()).slice(0, 5), E = t => String(t).replace(/[<>&"']/g, "");
  if (!a.length) return "";
  return "<table><tr><th>" + (sharedDb || server.length ? "Unit scoreboard" : "Best scores (this device)") + "</th></tr>" +
    a.map((r, i) => "<tr><td>" + (i + 1) + ". " + E(r.n) + "</td><td>" + E(r.w) + "</td><td>" + E(r.p) + "</td><td>" + E(r.s) + " pts</td><td>" + E(r.a) + "%</td></tr>").join("") + "</table>";
}

// When the trainer runs as a Claude artifact, a shared scoreboard is available through claude.use("db").
export function connectSharedBoard() {
  try {
    if (window.claude && claude.use) claude.use("db").then(d => {
      sharedDb = d;
      if (d) d.collection("scores").orderBy("s", "desc").limit(5).onSnapshot(sn => { shared = sn.docs.map(x => x.data()); if (st.mode === "test") task(); }, () => {});
    }).catch(() => {});
  } catch (e) { /* not in an artifact */ }
}
