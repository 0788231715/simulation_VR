// Quality tiers. Low is tuned for integrated graphics such as Intel HD 620 (the target "ordinary computer").
// The tier is detected from the GPU name once, and the trainee or instructor can override it (saved per device).
import * as THREE from "three";

export const TIERS = {
  low: { label: "Low", anisotropy: 2, pixelRatio: 1, maxPixels: 1.05e6, shadowSize: 1024, shadowType: THREE.PCFShadowMap, shadowBlur: 1, shadowRange: 30, clouds: true, stars: 600 },
  medium: { label: "Medium", anisotropy: 4, pixelRatio: 1.5, maxPixels: 2.4e6, shadowSize: 2048, shadowType: THREE.PCFShadowMap, shadowBlur: 2, shadowRange: 40, clouds: true, stars: 1500 },
  high: { label: "High", anisotropy: 8, pixelRatio: 2, maxPixels: 4.2e6, shadowSize: 4096, shadowType: THREE.PCFShadowMap, shadowBlur: 3, shadowRange: 50, clouds: true, stars: 2500 },
};
const KEY = "tacsim_quality";

export function gpuName(renderer) {
  try {
    const gl = renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch (e) { return ""; }
}

export function detectTier(renderer) {
  const g = gpuName(renderer);
  if (/swiftshader|llvmpipe|software|mali|adreno|powervr|intel\(r\) (hd|uhd)|hd graphics|uhd graphics/i.test(g)) return "low";
  if (/nvidia|geforce|rtx|gtx|radeon rx|radeon pro|apple m\d/i.test(g)) return "high";
  if (/mobile|android|iphone|ipad/i.test(navigator.userAgent)) return "low";
  return "medium";
}

export const quality = {
  auto: "medium",
  choice: "auto",   // "auto" | "low" | "medium" | "high"
  get tier() { return this.choice === "auto" ? this.auto : this.choice; },
  get settings() { return TIERS[this.tier]; },
};

export function initQuality(renderer) {
  quality.auto = detectTier(renderer);
  try { const c = localStorage.getItem(KEY); if (c && (c === "auto" || TIERS[c])) quality.choice = c; } catch (e) { /* storage blocked */ }
}

// Pixel budget (integration gap 6): frame time on integrated graphics grows with the number of pixels shaded, so
// each tier renders at most maxPixels and the browser scales the picture up to the window. On Low a 1280x720 window
// is drawn at full size; a 1920x1080 one at about 71% (1365x768), which keeps the Low tier's cost the same on large
// screens. The automatic drop below (dynRes) still works on top of this.
export function baseRatio(w = innerWidth, h = innerHeight) {
  const q = quality.settings, r = Math.min(devicePixelRatio, q.pixelRatio);
  return Math.min(r, Math.sqrt(q.maxPixels / Math.max(1, w * h)));
}

// Dynamic resolution: keeps the frame rate at or above about 30 fps by rendering fewer pixels when needed.
export const dynRes = { scale: 1, min: .65 };
export function adaptResolution(renderer, fps) {
  if (renderer.xr.isPresenting) return;
  const old = dynRes.scale;
  if (fps < 32) dynRes.scale = Math.max(dynRes.min, dynRes.scale * .9);
  else if (fps > 52) dynRes.scale = Math.min(1, dynRes.scale * 1.05);
  if (Math.abs(old - dynRes.scale) > .001) {
    renderer.setPixelRatio(baseRatio() * dynRes.scale);
    renderer.setSize(innerWidth, innerHeight);
  }
}

export function saveQualityChoice(c) {
  quality.choice = c;
  try { localStorage.setItem(KEY, c); } catch (e) { /* storage blocked */ }
}
