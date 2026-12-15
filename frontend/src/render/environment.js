// Sky, sun, moon, stars, fog, ground, shadows and time of day.
// The sun follows the real equatorial path for central Rwanda (about 1.95° S): it rises near 06:00 in the east,
// passes almost overhead at noon and sets near 18:00, with short twilight.
import * as THREE from "three";
import { SHADOW_ONLY } from "./layers.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { renderer, scene, rig, groups } from "./scene.js";
import { quality, dynRes } from "./quality.js";
import { updateRain } from "./rain.js";

const LATITUDE = -1.95 * Math.PI / 180;
const D2R = Math.PI / 180;

renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;

// ----- Sky dome (Preetham model with animated clouds, from three.js examples)
const sky = new Sky();
sky.scale.setScalar(900);
sky.frustumCulled = false;
const su = sky.material.uniforms;
su.turbidity.value = 4;          // tropical haze
su.rayleigh.value = 1.4;
su.mieCoefficient.value = .006;
su.mieDirectionalG.value = .8;
su.cloudCoverage.value = .35;
su.cloudDensity.value = .45;
// Blend the lower sky into the haze colour so distant hills melt into the horizon (atmospheric depth).
const skyFog = { color: { value: new THREE.Color() }, amount: { value: .15 }, height: { value: .45 } };
sky.material.onBeforeCompile = sh => {
  sh.uniforms.skyFogColor = skyFog.color; sh.uniforms.skyFogAmount = skyFog.amount; sh.uniforms.skyFogHeight = skyFog.height;
  sh.fragmentShader = sh.fragmentShader.replace("void main() {", "uniform vec3 skyFogColor; uniform float skyFogAmount, skyFogHeight;\nvoid main() {")
    .replace("#include <tonemapping_fragment>", "#include <tonemapping_fragment>\n\tgl_FragColor.rgb = mix(gl_FragColor.rgb, skyFogColor, skyFogAmount * (1.0 - smoothstep(-0.02, skyFogHeight, direction.y)));");
};
scene.add(sky);
scene.background = null;

// ----- Stars (visible at night only)
let stars;
function buildStars(n) {
  if (stars) { scene.remove(stars); stars.geometry.dispose(); }
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    p.set([Math.cos(a) * r * 250, Math.abs(u) * 250, Math.sin(a) * r * 250], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false, toneMapped: false }));
  stars.frustumCulled = false;
  scene.add(stars);
}

// ----- Lights
export const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.camera.layers.enable(SHADOW_ONLY);   // shadow-only copies (vegetation in small cells) are drawn here only
sun.shadow.bias = -.0004;
sun.shadow.normalBias = .02;
scene.add(sun, sun.target);
const moon = new THREE.DirectionalLight(0x9db4ff, 0);
scene.add(moon, moon.target);
const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a4a35, 1.2);
scene.add(hemi);

scene.fog = new THREE.Fog(0xb8c8d8, 120, 900);

// ----- Weather presets. sun = direct sunlight factor, fog = [near, far] metres, grey = how much the haze turns grey.
export const WEATHER = {
  clear: { label: "Clear", cloud: .3, density: .45, sun: 1, fog: [120, 900], grey: 0, rain: 0, wind: .6, haze: .25 },
  overcast: { label: "Overcast", cloud: .9, density: .8, sun: .3, fog: [90, 650], grey: .6, rain: 0, wind: 1, haze: .6 },
  mist: { label: "Morning mist", cloud: .55, density: .5, sun: .6, fog: [4, 170], grey: .8, rain: 0, wind: .3, haze: .97 },
  rain: { label: "Rain", cloud: 1, density: 1, sun: .12, fog: [25, 380], grey: .85, rain: 1, wind: 1.8, haze: .85 },
  // Phase 5
  storm: { label: "Storm", cloud: 1, density: 1, sun: .06, fog: [15, 240], grey: .9, rain: 1, wind: 2.6, haze: .9 },
  dust: { label: "Dust haze", cloud: .45, density: .5, sun: .55, fog: [8, 280], grey: .2, rain: 0, wind: 2.4, haze: .95, tint: 0xc9a77a },
};
export const weather = { id: "clear", ...WEATHER.clear };

// ----- Lighting profile of the loaded environment (Phase 3). The defaults are the values used before
// environments had profiles, so the village is unchanged. fogTint: daytime haze colour pulled toward it.
const lighting = { turbidity: 4, rayleigh: 1.4, mie: .006, fogScale: 1, fogTint: null, groundDay: 0x5a4a35 };
export function setLightingProfile(p = {}) {
  Object.assign(lighting, { turbidity: 4, rayleigh: 1.4, mie: .006, fogScale: 1, fogTint: null, groundDay: 0x5a4a35 }, p);
  su.turbidity.value = lighting.turbidity; su.rayleigh.value = lighting.rayleigh; su.mieCoefficient.value = lighting.mie;
  lastEnvElev = 99;
  setTimeOfDay(clockState.hours);
}
export function setWeather(id) {
  Object.assign(weather, { tint: null, tintAmount: 1 }, WEATHER[id] || WEATHER.clear, { id: WEATHER[id] ? id : "clear" });
  su.cloudCoverage.value = weather.cloud; su.cloudDensity.value = weather.density;
  lastEnvElev = 99;   // force the sky lighting to be re-baked
  setTimeOfDay(clockState.hours);
}

// Weather part-way between two presets (Phase 5 transitions and variable weather). t = 0..1.
let lastMixCloud = -1;
export function setWeatherMix(fromId, toId, t) {
  const a = WEATHER[fromId] || WEATHER.clear, b = WEATHER[toId] || WEATHER.clear, L = (x, y) => x + (y - x) * t;
  Object.assign(weather, {
    id: t >= 1 ? toId : t <= 0 ? fromId : fromId + ">" + toId, label: t < .5 ? a.label : b.label,
    cloud: L(a.cloud, b.cloud), density: L(a.density, b.density), sun: L(a.sun, b.sun), fog: [L(a.fog[0], b.fog[0]), L(a.fog[1], b.fog[1])],
    grey: L(a.grey, b.grey), rain: t < .5 ? a.rain : b.rain, wind: L(a.wind, b.wind), haze: L(a.haze, b.haze),
    tint: (a.tint || b.tint) ? new THREE.Color(a.tint ?? 0xbfcddb).lerp(new THREE.Color(b.tint ?? 0xbfcddb), t).getHex() : null, tintAmount: a.tint && b.tint ? 1 : a.tint ? 1 - t : b.tint ? t : 0,
  });
  su.cloudCoverage.value = weather.cloud; su.cloudDensity.value = weather.density;
  if (Math.abs(weather.cloud - lastMixCloud) > .1) { lastMixCloud = weather.cloud; lastEnvElev = 99; }   // re-bake the sky light only on a real change
  setTimeOfDay(clockState.hours);
}

// ----- Ground: procedural texture (grass with patches of Rwandan red laterite soil).
// Phase 3 replaces this with terrain and photographic CC0 textures.
function groundTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const x = c.getContext("2d");
  x.fillStyle = "#4b6630"; x.fillRect(0, 0, 512, 512);
  const blob = (col, n, rmin, rmax, a) => {
    for (let i = 0; i < n; i++) {
      x.globalAlpha = a * (.4 + Math.random() * .6); x.fillStyle = col;
      x.beginPath(); x.arc(Math.random() * 512, Math.random() * 512, rmin + Math.random() * (rmax - rmin), 0, 7); x.fill();
    }
  };
  blob("#62803c", 260, 6, 30, .35); blob("#3d5527", 260, 6, 26, .35); blob("#8a4f30", 18, 10, 40, .3);
  for (let i = 0; i < 9000; i++) {   // grass blades
    x.globalAlpha = .25 + Math.random() * .35; x.fillStyle = Math.random() < .5 ? "#6f8f45" : "#34491f";
    x.fillRect(Math.random() * 512, Math.random() * 512, 1, 2 + Math.random() * 3);
  }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(90, 90);
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
export const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: .9 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ----- Time of day
export const TIMES = { dawn: 6.25, morning: 9, midday: 12.5, afternoon: 15.5, dusk: 18.1, night: 21 };
export const clockState = { hours: 9, live: false, speed: 1 / 60, dayOfYear: null };   // live: 1 real second = 1 game minute; the environmental simulation advances it

const sunDir = new THREE.Vector3(), moonDir = new THREE.Vector3();
let envRT = null, lastEnvElev = 99;
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky(); envSky.scale.setScalar(900); envScene.add(envSky);
envSky.material.uniforms.showSunDisc.value = 0;   // the sun is lit by the DirectionalLight; do not count it twice
const C = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), THREE.MathUtils.clamp(t, 0, 1));

// Solar elevation/azimuth for the latitude, the hour and today's date. North = -Z, east = +X.
function solarDirection(hours, out) {
  const now = new Date(), doy = clockState.dayOfYear ?? Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
  const decl = -23.44 * D2R * Math.cos(2 * Math.PI / 365 * (doy + 10));
  const H = (hours - 12) * 15 * D2R;
  const sinAlt = Math.sin(LATITUDE) * Math.sin(decl) + Math.cos(LATITUDE) * Math.cos(decl) * Math.cos(H);
  const alt = Math.asin(sinAlt);
  let az = Math.acos(THREE.MathUtils.clamp((Math.sin(decl) - Math.sin(alt) * Math.sin(LATITUDE)) / (Math.cos(alt) * Math.cos(LATITUDE)), -1, 1));
  if (H > 0) az = 2 * Math.PI - az;
  out.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
  return alt;
}

export function setTimeOfDay(hours) {
  clockState.hours = ((hours % 24) + 24) % 24;
  const alt = solarDirection(clockState.hours, sunDir), e = alt / D2R;   // elevation in degrees
  su.sunPosition.value.copy(sunDir);
  envSky.material.uniforms.sunPosition.value.copy(sunDir);
  for (const k of ["turbidity", "rayleigh", "mieCoefficient", "mieDirectionalG", "cloudCoverage", "cloudDensity"]) envSky.material.uniforms[k].value = su[k].value;

  const day = THREE.MathUtils.smoothstep(e, -8, 10);     // 0 at night, 1 in full day
  const low = 1 - THREE.MathUtils.smoothstep(e, 4, 30);  // warm light when the sun is low
  sun.intensity = 2.4 * THREE.MathUtils.smoothstep(e, -2, 12) * weather.sun;
  sun.color.copy(C(0xfff4e6, 0xffc48a, low));
  sun.visible = e > -2;
  moonDir.set(-sunDir.x, Math.max(.35, -sunDir.y), -sunDir.z).normalize();
  moon.intensity = 1.1 * (1 - day);   // moonlit night: dark but still usable for training
  hemi.intensity = .7 - .45 * day;   // the sky image (scene.environment) gives most of the daylight fill
  hemi.color.copy(C(0x2c3d66, 0xdde6ee, day));
  hemi.groundColor.copy(C(0x101620, lighting.groundDay, day));
  renderer.toneMappingExposure = .75 - .3 * day;
  const haze = C(C(0xbfcddb, 0xc9a98c, low).getHex(), 0xaeb3b6, weather.grey);
  if (lighting.fogTint !== null) haze.lerp(new THREE.Color(lighting.fogTint), .5);
  if (weather.tint) haze.lerp(new THREE.Color(weather.tint), .75 * (weather.tintAmount ?? 1));   // dust colours the haze
  scene.fog.color.copy(C(0x101a2c, haze.getHex(), day));
  scene.fog.color.multiplyScalar(.45 + .55 * day * day);   // haze is darker in twilight
  scene.fog.near = weather.fog[0] * lighting.fogScale; scene.fog.far = weather.fog[1] * lighting.fogScale;
  skyFog.color.value.copy(scene.fog.color); skyFog.amount.value = weather.haze; skyFog.height.value = .3 + weather.haze * weather.haze * 1.2;
  if (stars) stars.material.opacity = 1 - THREE.MathUtils.smoothstep(e, -10, 0);

  // Re-bake the image-based lighting only when the sun has moved noticeably.
  if (Math.abs(e - lastEnvElev) > 1.5) {
    lastEnvElev = e;
    const old = envRT; envRT = pmrem.fromScene(envScene, 0, .1, 1000);
    scene.environment = envRT.texture; scene.environmentIntensity = .12 + .18 * day;
    if (old) old.dispose();
  }
}

export const sunElevation = () => Math.asin(sunDir.y) / D2R;
export const daylight = () => THREE.MathUtils.smoothstep(sunElevation(), -8, 10);

// Called every frame: animate clouds, advance the live clock, keep the shadow box around the player.
export function updateEnvironment(dt, t) {
  su.time.value = t;
  updateRain(dt, weather.rain);
  const r = quality.settings.shadowRange, d = sun.visible ? sunDir : moonDir;
  sun.target.position.set(rig.position.x, 0, rig.position.z - r * .4);
  sun.position.copy(sun.target.position).addScaledVector(d, 80);
  moon.target.position.copy(sun.target.position);
  moon.position.copy(moon.target.position).addScaledVector(moonDir, 80);
}

// Apply the quality tier: resolution, shadow detail and star count.
export function applyQuality() {
  const q = quality.settings;
  dynRes.scale = 1;
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.pixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  if (renderer.shadowMap.type !== q.shadowType) {
    renderer.shadowMap.type = q.shadowType;
    scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
  }
  sun.shadow.radius = q.shadowBlur;   // softer shadow edges on higher tiers (r187 removed PCFSoftShadowMap)
  const cam = sun.shadow.camera, r = q.shadowRange;
  cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 1; cam.far = 200; cam.updateProjectionMatrix();
  if (sun.shadow.mapSize.x !== q.shadowSize) {
    sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  buildStars(q.stars);
  setTimeOfDay(clockState.hours);
}

// Let solid meshes in a group cast and receive sun shadows (labels and see-through helpers excluded).
export function applyShadows(group) {
  group.traverse(o => {
    if (!o.isMesh || !o.material || o.material.transparent || o.material.visible === false) return;
    o.castShadow = true;
    o.receiveShadow = !o.material.isMeshBasicMaterial;
  });
}
export const shadowGroups = () => Object.values(groups).forEach(applyShadows);
