// Personnel records as 3D characters (integration gap 2). When the trainer is opened by someone logged in to the
// dashboard with personnel.read (same server, same login cookie), the military characters of the loaded environment
// take the identities of personnel records in that person's scope (service number, name, grade, position) and do
// what each record's schedule says at the simulated time: duty, training, a meal, physical training, rest — and
// people on leave or detached are not in the world. Talking to one shows their record's availability.
// Without a login (or without the permission) the characters stay generated fictional people, as before.
// Only readiness-level fields come to the trainer (GET /api/personnel/world): no medical, welfare or contact details.
import { population } from "./population.js";
import { clockState } from "../render/environment.js";
import { onEnvironment } from "../world/engine/engine.js";

const MILITARY = ["trainee", "instructor", "medic", "engineer", "logistics", "staff"];
// which records suit which kind of character (by the record's position text)
const FIT = { medic: /medic|medical|nurse|health/i, engineer: /engineer|sapper|construct|mainten/i, logistics: /logist|store|supply|driver|quarter|transport/i, instructor: /instructor|trainer|sergeant major|officer/i, staff: /clerk|admin|office|staff|signal/i };
// schedule state -> what the character does (sleep = hidden at home: away)
export const STATE_ACT = { duty: "work", training: "work", meal: "meal", fitness: "fitness", rest: "rest", welfare: "social", other: "work", leave: "sleep", on_leave: "sleep", detached: "sleep", training_away: "sleep" };
const GRADE = { private: "Pte", corporal: "Cpl", sergeant: "Sgt", lieutenant: "Lt", captain: "Capt", major: "Maj", colonel: "Col" };

export const personnelLink = {
  state: "off",        // off | loading | linked | fictional
  reason: "",
  people: [],
  linked: 0,
  at: null,            // simulated hour of the last fetch
  _busy: false, _timer: null,

  // The ISO time for today's date at the simulated hour (the roster is asked for that moment)
  simTime(hours = clockState.hours) {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    return new Date(d.getTime() + hours * 3600e3).toISOString();
  },

  async refresh() {
    if (this._busy || location.protocol === "file:") { if (location.protocol === "file:") { this.state = "fictional"; this.reason = "no server"; } return; }
    this._busy = true; if (this.state === "off") this.state = "loading";
    try {
      const r = await fetch("/api/personnel/world?limit=40&at=" + encodeURIComponent(this.simTime()), { credentials: "same-origin" });
      if (!r.ok) { this._retry = performance.now() + 120e3; this.state = "fictional"; this.reason = r.status === 401 ? "not logged in to the dashboard" : r.status === 403 ? "no personnel permission" : "server error " + r.status; this.people = []; this.unlink(); return; }
      const data = await r.json();
      if (data.linked === false) { this._retry = performance.now() + 120e3; this.state = "fictional"; this.reason = data.reason; this.people = []; this.unlink(); return; }
      this.people = data.people || []; this.at = clockState.hours;
      this.state = "linked"; this.reason = "";
      this.apply();
    } catch (e) { this.state = "fictional"; this.reason = "no server"; }
    finally { this._busy = false; }
  },

  // Give the military characters their records (best fit by position, then in service-number order)
  apply() {
    const chars = population.chars.filter(c => MILITARY.includes(c.category));
    const free = [...this.people];
    let n = 0;
    for (const ch of chars) {
      const keep = ch.record && free.find(p => p.id === ch.record.id);
      const rec = keep || free.find(p => FIT[ch.category]?.test(p.position || "")) || free.find(p => !Object.values(FIT).some(re => re.test(p.position || ""))) || free[0];
      if (!rec) { this.unlinkOne(ch); continue; }
      free.splice(free.indexOf(rec), 1);
      if (!ch.fictionalName) { ch.fictionalName = ch.name; ch.fictionalLabel = ch.label; }
      ch.record = rec;
      ch.name = (GRADE[rec.grade] ? GRADE[rec.grade] + " " : "") + rec.name;
      ch.label = rec.position || ch.fictionalLabel;
      n++;
    }
    this.linked = n;
  },
  unlinkOne(ch) { if (ch.record) { ch.record = null; ch.name = ch.fictionalName || ch.name; ch.label = ch.fictionalLabel || ch.label; } },
  unlink() { for (const ch of population.chars) this.unlinkOne(ch); this.linked = 0; },

  // Called every frame (cheap): fetch again when the simulated clock has moved a quarter of an hour
  update() {
    if (!population.count || this.state === "fictional" && (this.reason === "no server" || performance.now() < (this._retry || 0))) return;
    if (this.at === null || Math.abs(clockState.hours - this.at) >= .25 && Math.abs(clockState.hours - this.at) < 23.75) { this.at = clockState.hours; this.refresh(); }
    else if (this.state === "linked" && population.count !== this._count) { this._count = population.count; this.apply(); }   // characters added or removed
  },

  hudLine() {
    if (!population.count) return null;
    if (this.state === "linked") return "Characters: " + this.linked + " from personnel records (their schedules)";
    if (this.state === "fictional") return "Characters: fictional (" + this.reason + ")";
    return null;
  },
  describe() { return { state: this.state, reason: this.reason, people: this.people.length, linked: this.linked, chars: population.chars.filter(c => c.record).map(c => ({ id: c.id, name: c.name, state: c.record.state, activity: c.activity })) }; },
};

// What a linked character is doing, from their record (null = follow the generated daily schedule)
export function recordActivity(ch, hours) {
  const r = ch.record; if (!r) return null;
  if (r.state === "available") return null;
  const act = STATE_ACT[r.state] || null;
  if (!act) return null;
  let until = hours + 1;
  if (r.until) { const d = new Date(r.until), t = d.getHours() + d.getMinutes() / 60; until = t; }
  return { act, until };
}
export function recordTalk(ch) {
  const r = ch.record; if (!r) return null;
  const until = r.until ? " until " + new Date(r.until).toTimeString().slice(0, 5) : "";
  return ch.name + " (" + r.service_no + ", " + (r.position || r.grade) + "; simulated personnel record): “" + r.text + until + ".”";
}

onEnvironment(type => { if (type === "unloaded") { personnelLink.linked = 0; personnelLink.at = null; personnelLink._count = 0; } });
