// Performance meter: frames per second, frame time, draw calls and triangles (toggle in the View settings).
import { renderer } from "../render/scene.js";
import { quality, dynRes, adaptResolution } from "../render/quality.js";
import { $ } from "../core/state.js";

let frames = 0, acc = 0, worst = 0;
export const perf = { fps: 0, ms: 0, calls: 0, tris: 0, on: false };

export function updateStats(rawDt) {
  frames++; acc += rawDt; worst = Math.max(worst, rawDt);
  if (acc < .5) return;
  perf.fps = Math.round(frames / acc); perf.ms = +(acc / frames * 1000).toFixed(1);
  perf.calls = renderer.info.render.calls; perf.tris = renderer.info.render.triangles;
  if (frames > 3) adaptResolution(renderer, perf.fps);
  if (perf.on) $("fps").textContent = perf.fps + " fps | " + perf.ms + " ms (worst " + Math.round(worst * 1000) + ") | " +
    perf.calls + " draws | " + (perf.tris / 1000).toFixed(0) + "k tris | " + quality.settings.label + " " + Math.round(dynRes.scale * 100) + "%";
  frames = 0; acc = 0; worst = 0;
}

export function showStats(on) { perf.on = on; $("fps").style.display = on ? "block" : "none"; }
