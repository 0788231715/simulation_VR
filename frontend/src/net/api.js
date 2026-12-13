// Backend client. When the page is opened as a plain file (no server) every call quietly returns nothing
// and the trainer falls back to scores stored on this device.
export const TacAPI = {
  on: location.protocol !== "file:",
  async save(s) {
    if (!this.on) return null;
    try {
      const r = await fetch("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  },
  // The open exercise the instructor assigned to this trainee name (environment, weather, time, activities), or null.
  async exercise(name) {
    if (!this.on || !name) return null;
    try {
      const r = await fetch("/api/exercises/active?soldier=" + encodeURIComponent(name));
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  },
  async leaderboard() {
    if (!this.on) return [];
    try {
      const r = await fetch("/api/leaderboard?mode=test&limit=5");
      const a = r.ok ? await r.json() : [];
      return a.map(x => ({ n: x.soldier, w: x.weapon, p: x.position, s: x.score, a: Math.round(x.accuracy) }));
    } catch (e) { return []; }
  },
};
