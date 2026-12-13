// Ambient sound, synthesised in the browser (no recordings, so no licences): wind, birds by day,
// crickets at night and rain. Starts after the safety rules are acknowledged (browsers need a click first).
import { audioCtx } from "./audio.js";

const state = { on: true, started: false, ctx: null, master: null, wind: null, rainG: null, nextBird: 0, nextCricket: 0 };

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
}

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

// day: 0..1 daylight, wind: 0..2, rain: 0..1
export function updateAmbience(now, day, wind, rain) {
  if (!state.started || !state.on) return;
  const ctx = state.ctx, t = ctx.currentTime;
  state.wind.gain.setTargetAtTime(.05 + .1 * wind * (.7 + .3 * Math.sin(now * .37)), t, .8);
  state.rainG.gain.setTargetAtTime(.18 * rain, t, .8);
  if (now > state.nextBird && day > .3 && rain < .5) {   // a short phrase from a random direction
    const pan = Math.random() * 2 - 1, base = 2200 + Math.random() * 2500, n = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) chirp(ctx, t + i * .13, base * (1 + Math.random() * .25), base * (.7 + Math.random() * .6), .09, .025 * day, pan);
    state.nextBird = now + 1.5 + Math.random() * 5;
  }
  if (now > state.nextCricket && day < .3 && rain < .5) {
    const pan = Math.random() * 2 - 1;
    for (let i = 0; i < 6; i++) chirp(ctx, t + i * .07, 4600, 4500, .035, .012, pan);
    state.nextCricket = now + .4 + Math.random() * 1.2;
  }
}
