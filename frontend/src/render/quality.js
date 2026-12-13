// Quality tiers. Low is tuned for integrated graphics such as Intel HD 620 (the target "ordinary computer").
// The tier is detected from the GPU name once, and the trainee or instructor can override it (saved per device).
import * as THREE from "three";

export const TIERS = {
  low: { label: "Low", pixelRatio: 1, shadowSize: 1024, shadowType: THREE.PCFShadowMap, shadowRange: 30, clouds: true, stars: 600 },
  medium: { label: "Medium", pixelRatio: 1.5, shadowSize: 2048, shadowType: THREE.PCFSoftShadowMap, shadowRange: 40, clouds: true, stars: 1500 },
  high: { label: "High", pixelRatio: 2, shadowSize: 4096, shadowType: THREE.PCFSoftShadowMap, shadowRange: 50, clouds: true, stars: 2500 },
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

export function saveQualityChoice(c) {
  quality.choice = c;
  try { localStorage.setItem(KEY, c); } catch (e) { /* storage blocked */ }
}
