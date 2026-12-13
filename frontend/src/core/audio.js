// Synthesised beeps and the range officer's voice (browser speech synthesis).
let ctx;

export function snd(freq, dur, kind, vol) {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = kind || "square"; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || .12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + dur);
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + dur);
  } catch (e) { /* audio unavailable */ }
}

export function say(text) {
  snd(700, .12);
  try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } catch (e) { /* no speech */ }
}
