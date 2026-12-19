// Ambient sound, synthesised in the browser (no recordings, so no licences): wind, birds by day,
// crickets at night and rain. Starts after the safety rules are acknowledged (browsers need a click first).
import { audioCtx } from "./audio.js";

const state = { on: true, started: false, ctx: null, master: null, wind: null, rainG: null, nextBird: 0, nextCricket: 0 };

// Sound profile of the loaded environment (Phase 3). "rural" is what the village always had.
// birds/crickets: how often (1 = as before); windBase: steady wind level; insects: day-time insect drone;
// hum: distant traffic and town noise; gusts: wind that rises and falls.
export const PROFILES = {
  rural: { birds: 1, crickets: 1, windBase: .05, insects: 0, hum: 0, gusts: 0 },
  jungle: { birds: 2.2, crickets: 2, windBase: .02, insects: .05, hum: 0, gusts: 0 },
  urban: { birds: .35, crickets: .3, windBase: .03, insects: 0, hum: .09, gusts: 0 },
  desert: { birds: .08, crickets: .25, windBase: .08, insects: 0, hum: 0, gusts: .16 },
  savannah: { birds: .8, crickets: 1.6, windBase: .06, insects: .03, hum: 0, gusts: .08 },
  mountain: { birds: .6, crickets: .4, windBase: .12, insects: .01, hum: 0, gusts: .22 },
  agricultural: { birds: 1.3, crickets: 1.3, windBase: .05, insects: .02, hum: 0, gusts: .04 },
  wetland: { birds: 1.9, crickets: 2.4, windBase: .04, insects: .07, hum: 0, gusts: .05 },
  camp: { birds: .6, crickets: .8, windBase: .05, insects: 0, hum: .03, gusts: .04 },
};
// Positional voices: a source of this kind gets louder as the listener comes near (Phase 3 location sounds)
const VOICES = {
  stream: { type: "lowpass", freq: 900, q: .4 },        // running water
  generator: { type: "lowpass", freq: 140, q: 4 },      // engine drone
  market: { type: "bandpass", freq: 700, q: .8, wobble: 1 },   // crowd murmur
  wind: { type: "bandpass", freq: 300, q: .5 },
  fountain: { type: "highpass", freq: 1400, q: .3 },
};
let profile = PROFILES.rural;
let sources = [];    // [{ def, gain, nodes }] for the loaded environment
export function setAmbienceProfile(name) { profile = PROFILES[name] || PROFILES.rural; state.profileName = PROFILES[name] ? name : "rural"; }
export const ambienceProfile = () => state.profileName || "rural";

function noiseBuffer(ctx, secs) {
  const b = ctx.createBuffer(1, ctx.sampleRate * secs, ctx.sampleRate), d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + .02 * w) / 1.02; d[i] = last * 3.5; }   // brown-ish noise
  return b;
}

function loop(ctx, buf, filterType, freq, q) {
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = 0;
  src.connect(f); f.connect(g); g.connect(state.master); src.start();
  return g;
}

export function startAmbience() {
  if (state.started) return;
  const ctx = audioCtx();
  if (!ctx) return;
  state.ctx = ctx; state.started = true;
  state.master = ctx.createGain(); state.master.gain.value = state.on ? .5 : 0; state.master.connect(ctx.destination);
  const buf = noiseBuffer(ctx, 4);
  state.wind = loop(ctx, buf, "bandpass", 420, .6);
  state.rainG = loop(ctx, buf, "highpass", 1800, .3);
  state.insects = loop(ctx, buf, "bandpass", 4800, 9);
  state.hum = loop(ctx, buf, "lowpass", 160, 1.5);
  state.buf = buf;
  setSoundSources(pending);
}

// Replace the positional sources (called when an environment loads; [] when it unloads). Old nodes are stopped
// and disconnected so nothing keeps playing or stays in memory after the environment is gone.
let pending = [];
export function setSoundSources(list = []) {
  pending = list;
  for (const s of sources) { try { s.src.stop(); } catch (e) { /* already stopped */ } s.src.disconnect(); s.gain.disconnect(); }
  sources = [];
  if (!state.started) return;
  const ctx = state.ctx;
  for (const def of list) {
    const v = VOICES[def.kind]; if (!v) continue;
    const src = ctx.createBufferSource(); src.buffer = state.buf; src.loop = true; src.playbackRate.value = .9 + (sources.length % 5) * .05;
    const f = ctx.createBiquadFilter(); f.type = v.type; f.frequency.value = v.freq; f.Q.value = v.q;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(f); f.connect(gain); gain.connect(state.master); src.start();
    sources.push({ def, src, gain, v });
  }
}
export const soundSources = () => sources.map(s => ({ id: s.def.id, kind: s.def.kind, level: +s.gain.gain.value.toFixed(3) }));

export function setAmbience(on) {
  state.on = on;
  if (state.master) state.master.gain.setTargetAtTime(on ? .5 : 0, state.ctx.currentTime, .3);
}

function chirp(ctx, t, f0, f1, dur, vol, pan) {
  const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * .2); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
  p.pan.value = pan; o.connect(g); g.connect(p); p.connect(state.master); o.start(t); o.stop(t + dur + .02);
}

// day: 0..1 daylight, wind: 0..2, rain: 0..1, at: listener position { x, z } (for positional sources)
export function updateAmbience(now, day, wind, rain, at = null) {
  if (!state.started || !state.on) return;
  const ctx = state.ctx, t = ctx.currentTime;
  const gust = profile.gusts ? profile.gusts * Math.max(0, Math.sin(now * .21) * Math.sin(now * .53)) : 0;
  state.wind.gain.setTargetAtTime(profile.windBase + .1 * wind * (.7 + .3 * Math.sin(now * .37)) + gust, t, .8);
  state.rainG.gain.setTargetAtTime(.18 * rain, t, .8);
  state.insects.gain.setTargetAtTime(profile.insects * (rain < .5 ? 1 : .3) * (.6 + .4 * day), t, 1);
  state.hum.gain.setTargetAtTime(profile.hum * (.55 + .45 * day), t, 1);
  if (at) for (const s of sources) {
    const d = Math.hypot(s.def.x - at.x, s.def.z - at.z), k = Math.max(0, 1 - d / s.def.radius);
    const wob = s.v.wobble ? .75 + .25 * Math.sin(now * 1.7 + s.def.x) : 1;
    s.gain.gain.setTargetAtTime(.25 * (s.def.volume ?? 1) * k * k * wob * (s.def.kind === "market" ? .4 + .6 * day : 1), t, .4);
  }
  if (profile.birds && now > state.nextBird && day > .3 && rain < .5) {   // a short phrase from a random direction
    const pan = Math.random() * 2 - 1, base = 2200 + Math.random() * 2500, n = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) chirp(ctx, t + i * .13, base * (1 + Math.random() * .25), base * (.7 + Math.random() * .6), .09, .025 * day, pan);
    state.nextBird = now + (1.5 + Math.random() * 5) / profile.birds;
  }
  if (profile.crickets && now > state.nextCricket && day < .3 && rain < .5) {
    const pan = Math.random() * 2 - 1;
    for (let i = 0; i < 6; i++) chirp(ctx, t + i * .07, 4600, 4500, .035, .012, pan);
    state.nextCricket = now + (.4 + Math.random() * 1.2) / profile.crickets;
  }
}
