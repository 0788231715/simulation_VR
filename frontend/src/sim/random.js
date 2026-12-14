// Seeded random numbers for the simulation. Every consumer asks for its own named stream, so adding a new
// consumer never shifts the numbers another one receives. Stream states are plain numbers and can be saved.

export function hash32(str) {   // FNV-1a, 32 bit
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function next(s) {               // mulberry32 step: returns [value in [0, 1), new state]
  const a = (s + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a];
}

export class Random {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.states = {};             // stream name -> state
  }
  stream(name) {
    if (!(name in this.states)) this.states[name] = (hash32(name) ^ Math.imul(this.seed, 0x9e3779b1)) >>> 0;
    const self = this;
    return {
      next() { const [v, s] = next(self.states[name]); self.states[name] = s; return v; },
      range(lo, hi) { return lo + (hi - lo) * this.next(); },
      int(lo, hi) { return lo + Math.floor((hi - lo + 1) * this.next()); },   // inclusive
      pick(list) { return list[Math.floor(list.length * this.next())]; },
      chance(p) { return this.next() < p; },
    };
  }
  save() { return { seed: this.seed, states: { ...this.states } }; }
  static load(data) { const r = new Random(data.seed); r.states = { ...data.states }; return r; }
}
