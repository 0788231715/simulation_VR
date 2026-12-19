// Props for the 3D operations (integration gaps 1 and 5): simple shapes built in code, with shared materials that
// are created once and never disposed (each operation's own geometry is disposed when it ends). Low-poly on
// purpose: an operation adds tens of draw calls, not hundreds, so the Low tier keeps its budget.
import * as THREE from "three";
import { keep } from "../render/dispose.js";
import { rockGeo, logGeo } from "../world/environments/common.js";

let M = null;
export function mats() {
  if (M) return M;
  const s = (color, o = {}) => keep(new THREE.MeshStandardMaterial({ color, roughness: .85, ...o }));
  M = {
    mud: s(0x5e4a34, { flatShading: true }), rock: s(0x7d766c, { flatShading: true }), log: s(0x5a4330), concrete: s(0xa8a49a, { flatShading: true }),
    rebar: s(0x6a4a3a, { metalness: .4 }), canvas: s(0x5a5f3c, { side: THREE.DoubleSide }), whiteCanvas: s(0xe8e4d8, { side: THREE.DoubleSide }), blueTarp: s(0x2f5f9f, { side: THREE.DoubleSide }),
    wood: s(0x8a6a44), darkWood: s(0x4a3a28), metal: s(0x7c8287, { metalness: .6, roughness: .45 }), olive: s(0x4b5a32), sand: s(0xc8ad7c),
    orange: s(0xff6a00), white: s(0xf0f0e8), red: s(0xc0392b), yellow: s(0xe0c020), green: s(0x2f8f3e), blue: s(0x3d6fb0), black: s(0x1c1c1c),
    gravel: s(0x8a8478, { flatShading: true }), water: keep(new THREE.MeshStandardMaterial({ color: 0x4a5e52, roughness: .15, metalness: .1, transparent: true, opacity: .8, depthWrite: false })),
    flame: keep(new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: .85, depthWrite: false })),
    flameCore: keep(new THREE.MeshBasicMaterial({ color: 0xffe07a, transparent: true, opacity: .9, depthWrite: false })),
    smoke: keep(new THREE.PointsMaterial({ color: 0x3a3a3a, size: 3.2, transparent: true, opacity: .35, depthWrite: false })),
    steam: keep(new THREE.PointsMaterial({ color: 0xdedede, size: 2.4, transparent: true, opacity: .3, depthWrite: false })),
    glow: keep(new THREE.MeshBasicMaterial({ color: 0xffd54f })),
  };
  return M;
}
const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; };
const cyl = (r0, r1, h, m, x = 0, y = 0, z = 0, seg = 8) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m); o.position.set(x, y, z); o.castShadow = true; return o; };
const grp = (name, ...kids) => { const g = new THREE.Group(); g.name = name; if (kids.length) g.add(...kids); return g; };

// ---- disaster ----------------------------------------------------------------------------------------------------------
// A tongue of landslide debris: mud mound, rocks and broken trees (radius r)
export function debris(r = 5, rnd = Math.random) {
  const m = mats(), g = grp("debris");
  const mound = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), m.mud); mound.scale.set(1, .32, .8); mound.receiveShadow = true; g.add(mound);
  for (let i = 0; i < 9; i++) { const k = new THREE.Mesh(rockGeo(), m.rock), s = .3 + rnd() * .9; k.scale.setScalar(s); k.position.set((rnd() - .5) * r * 1.5, r * .18, (rnd() - .5) * r); k.rotation.y = rnd() * 6; k.castShadow = true; g.add(k); }
  for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(logGeo(), m.log); l.scale.set(3 + rnd() * 3, 1, 1); l.position.set((rnd() - .5) * r, r * .25, (rnd() - .5) * r * .6); l.rotation.y = rnd() * 3; l.rotation.z = (rnd() - .5) * .3; l.castShadow = true; g.add(l); }
  return g;
}
// A collapsed building: tilted slabs, blocks and bent bars (w x d)
export function rubble(w = 8, d = 7, rnd = Math.random) {
  const m = mats(), g = grp("rubble");
  g.add(box(w, .6, d, m.concrete, 0, .3, 0));
  for (let i = 0; i < 6; i++) { const s = box(w * (.3 + rnd() * .4), .25, d * (.3 + rnd() * .4), m.concrete, (rnd() - .5) * w * .6, .7 + rnd() * 1.5, (rnd() - .5) * d * .6); s.rotation.set((rnd() - .5) * .9, rnd() * 3, (rnd() - .5) * .9); g.add(s); }
  for (let i = 0; i < 14; i++) { const b = box(.4, .3, .25, m.concrete, (rnd() - .5) * w, .5 + rnd() * .6, (rnd() - .5) * d); b.rotation.set(rnd(), rnd() * 3, rnd()); g.add(b); }
  for (let i = 0; i < 4; i++) { const r = cyl(.02, .02, 2.2, m.rebar, (rnd() - .5) * w * .5, 1.6, (rnd() - .5) * d * .5, 4); r.rotation.set((rnd() - .5) * 1.2, 0, (rnd() - .5) * 1.2); g.add(r); }
  // one wall still standing, cracked
  const wl = box(w * .5, 2.6, .25, m.concrete, -w * .2, 1.3, -d / 2); wl.rotation.z = .06; g.add(wl);
  return g;
}
// A fire with smoke; g.userData.setIntensity(0..1); g.userData.tick(dt)
export function fire(size = 3, rnd = Math.random) {
  const m = mats(), g = grp("fire"), flames = [];
  for (let i = 0; i < 7; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(.5 + rnd() * .5, 1.6 + rnd() * 1.6, 6, 1, true), i % 3 ? m.flame : m.flameCore);
    f.position.set((rnd() - .5) * size, .8, (rnd() - .5) * size); f.userData.base = f.position.y; f.userData.ph = rnd() * 6; g.add(f); flames.push(f);
  }
  const N = 60, p = new Float32Array(N * 3), sg = new THREE.BufferGeometry();
  for (let i = 0; i < N; i++) p.set([(rnd() - .5) * size, rnd() * 18, (rnd() - .5) * size], i * 3);
  sg.setAttribute("position", new THREE.BufferAttribute(p, 3));
  const smoke = new THREE.Points(sg, m.smoke); smoke.frustumCulled = false; g.add(smoke);
  let k = 1, t = 0;
  g.userData.setIntensity = v => { k = Math.max(0, Math.min(1, v)); smoke.material = k < .05 ? m.steam : m.smoke; };
  g.userData.tick = dt => {
    t += dt;
    for (const f of flames) { const s = k * (.75 + .35 * Math.sin(t * 9 + f.userData.ph)); f.visible = k > .02; f.scale.set(Math.max(.01, k), Math.max(.01, s), Math.max(.01, k)); f.position.y = f.userData.base * s; }
    const a = sg.attributes.position, top = 6 + 14 * Math.max(k, .15);
    for (let i = 0; i < N; i++) { let y = a.getY(i) + dt * (1.5 + i % 4 * .5); if (y > top) y = 0; a.setY(i, y); a.setX(i, a.getX(i) + dt * .6); if (a.getX(i) > size * 2) a.setX(i, -size / 2); }
    a.needsUpdate = true;
  };
  return g;
}
// A stretch of washed-out road: a trench with muddy water (length across the road = w, along = d)
export function washout(w = 8, d = 4) {
  const m = mats(), g = grp("washout");
  g.add(box(w, .5, d, m.mud, 0, -.2, 0));
  const water = new THREE.Mesh(new THREE.PlaneGeometry(w * .9, d * .7), m.water); water.rotation.x = -Math.PI / 2; water.position.y = .12; g.add(water);
  for (const s of [-1, 1]) { const lip = box(w, .35, .5, m.mud, 0, .1, s * d / 2); lip.rotation.x = s * .3; g.add(lip); }
  return g;
}
// A pothole (radius r): g.userData.fill(0..1) raises gravel in it
export function pothole(r = 1.1) {
  const m = mats(), g = grp("pothole");
  const hole = new THREE.Mesh(new THREE.CircleGeometry(r, 12), m.water); hole.rotation.x = -Math.PI / 2; hole.position.y = .03; g.add(hole);
  const rim = new THREE.Mesh(new THREE.RingGeometry(r, r + .25, 12), m.mud); rim.rotation.x = -Math.PI / 2; rim.position.y = .04; g.add(rim);
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, .2, 12), m.gravel); fill.position.y = -.1; fill.scale.y = .01; g.add(fill);
  g.userData.fill = v => { fill.scale.y = Math.max(.01, v); fill.position.y = -.1 + v * .14; hole.visible = v < .5; };
  return g;
}

// ---- engineering -------------------------------------------------------------------------------------------------------
// A bridge over a gap of length L (along local z) and width w; g.userData.build(n of sections, total) shows progress
export function bridge(L = 10, w = 4, sections = 5) {
  const m = mats(), g = grp("bridge"), parts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(.5, .6, .5, m.concrete, sx * (w / 2 - .3), .1, sz * (L / 2 + .2)));   // bearings / abutments
  const len = L / sections + .1;
  for (let i = 0; i < sections; i++) {
    const s = grp("section-" + i, box(w, .18, len, m.metal, 0, .5, 0), box(.12, .9, len, m.olive, -w / 2, .95, 0), box(.12, .9, len, m.olive, w / 2, .95, 0));
    s.position.z = -L / 2 + (i + .5) * L / sections; s.visible = false; g.add(s); parts.push(s);
  }
  for (const sz of [-1, 1]) { const r = box(w, .15, 2.5, m.metal, 0, .2, sz * (L / 2 + 1.4)); r.rotation.x = sz * .18; r.visible = false; g.add(r); parts.push(r); }
  g.userData.build = n => parts.forEach((p, i) => { p.visible = i < n; });
  g.userData.parts = parts.length;
  return g;
}
export function bridgeStack(n = 6) {
  const m = mats(), g = grp("bridge-stack");
  for (let i = 0; i < n; i++) g.add(box(3.6, .18, 2.2, m.metal, 0, .1 + i * .2, 0));
  g.userData.take = left => g.children.forEach((c, i) => { c.visible = i < left; });
  return g;
}
export const gravelPile = (r = 1.6) => { const m = mats(), o = new THREE.Mesh(new THREE.ConeGeometry(r, r * .8, 9), m.gravel); o.position.y = r * .4; o.castShadow = true; return grp("gravel", o); };
export function wheelbarrow() { const m = mats(); return grp("wheelbarrow", box(.7, .3, 1, m.olive, 0, .55, 0), cyl(.2, .2, .08, m.black, 0, .2, .55).rotateZ(Math.PI / 2), box(.05, .05, .8, m.metal, -.3, .5, -.6), box(.05, .05, .8, m.metal, .3, .5, -.6)); }
// A tent; g.userData.build(0..1): frame first, then the canvas
export function tent(w = 5, d = 6, material = "canvas") {
  const m = mats(), g = grp("tent"), frame = [], skin = [];
  for (const sz of [-1, 0, 1]) { const a = box(.06, 2.4, .06, m.metal, 0, 1.2, sz * d / 2); frame.push(a); g.add(a); }
  const ridge = box(.06, .06, d, m.metal, 0, 2.4, 0); frame.push(ridge); g.add(ridge);
  for (const s of [1, -1]) { const r = box(w * .62, .04, d, m[material], s * w * .27, 1.55, 0); r.rotation.z = s * .9; skin.push(r); g.add(r); }
  for (const s of [1, -1]) { const e = box(w, 1.1, .04, m[material], 0, .55, s * d / 2); skin.push(e); g.add(e); }
  g.userData.build = v => { frame.forEach((f, i) => { f.visible = v > i / (frame.length * 2); }); skin.forEach((s, i) => { s.visible = v > .5 + i / (skin.length * 2.2); }); };
  return g;
}
// A line of sandbags (length L); g.userData.build(0..1)
export function sandbags(L = 4) {
  const m = mats(), g = grp("sandbags"), bags = [];
  const n = Math.max(2, Math.round(L / .6));
  for (let row = 0; row < 3; row++) for (let i = 0; i < n - (row % 2); i++) { const b = box(.58, .2, .36, m.sand, -L / 2 + .3 + i * .6 + (row % 2) * .3, .1 + row * .2, 0); b.rotation.y = (i % 3 - 1) * .05; bags.push(b); g.add(b); }
  g.userData.build = v => bags.forEach((b, i) => { b.visible = i < Math.round(v * bags.length); });
  return g;
}
export function generator() { const m = mats(); return grp("generator", box(1.6, 1, .9, m.olive, 0, .5, 0), box(.5, .2, .5, m.black, .4, 1.1, 0), cyl(.05, .05, .6, m.metal, -.6, 1.3, 0, 5)); }
export function waterTank() { const m = mats(); return grp("water-tank", cyl(1, 1, 1.6, m.blue, 0, .8, 0, 12), box(.3, .3, .3, m.metal, 0, .2, 1.05)); }
export function latrine() { const m = mats(); return grp("latrine", box(1.2, 2.1, 1.2, m.darkWood, 0, 1.05, 0), box(1.4, .1, 1.4, m.metal, 0, 2.15, 0)); }
export function radioMast() { const m = mats(); return grp("radio-mast", cyl(.06, .1, 9, m.metal, 0, 4.5, 0, 5), box(.6, .5, .4, m.olive, .5, .25, 0)); }
export function lampPost() { const m = mats(); const g = grp("lamp-post", cyl(.06, .08, 4, m.metal, 0, 2, 0, 5), box(.4, .15, .25, m.white, .2, 4, 0)); return g; }
export function pump() { const m = mats(); return grp("pump", box(.9, .6, .6, m.blue, 0, .3, 0), cyl(.08, .08, 1.2, m.metal, .6, .2, 0, 6).rotateZ(Math.PI / 2)); }

// ---- humanitarian, peace support, command ------------------------------------------------------------------------------
export function table(w = 1.8, d = .8) { const m = mats(); return grp("table", box(w, .06, d, m.wood, 0, .76, 0), box(w * .95, .74, d * .1, m.darkWood, 0, .37, 0)); }
export function crates(n = 6, rnd = Math.random) {
  const m = mats(), g = grp("crates"), list = [];
  for (let i = 0; i < n; i++) { const c = box(.6, .45, .45, i % 2 ? m.olive : m.wood, (i % 3) * .65 - .65, .23 + Math.floor(i / 6) * .46, Math.floor(i / 3) % 2 * .5); c.rotation.y = (rnd() - .5) * .2; list.push(c); g.add(c); }
  g.userData.left = k => list.forEach((c, i) => { c.visible = i < k; });
  return g;
}
export function waterJerrycans(n = 6) { const m = mats(), g = grp("jerrycans"); for (let i = 0; i < n; i++) g.add(box(.18, .45, .32, m.blue, (i % 6) * .22 - .55, .23, Math.floor(i / 6) * .36)); return g; }
export function cone() { const m = mats(), c = new THREE.Mesh(new THREE.ConeGeometry(.2, .6, 8), m.orange); c.position.y = .3; c.castShadow = true; const b = box(.36, .04, .36, m.black, 0, .02, 0); return grp("cone", c, b); }
// Barrier tape between two points (relative to the group, which sits at the first point)
export function tape(dx, dz) {
  const m = mats(), L = Math.hypot(dx, dz), g = grp("tape");
  const t = box(.04, .08, L, m.yellow, dx / 2, .95, dz / 2); t.rotation.y = Math.atan2(dx, dz); t.castShadow = false; g.add(t);
  return g;
}
export function barrier(L = 5) { const m = mats(); return grp("barrier", box(.25, 1, .25, m.white, -L / 2, .5, 0), box(L, .12, .12, m.red, 0, 1, 0), box(.3, .3, .3, m.black, -L / 2, .15, 0)); }
export function sign(color = "yellow") { const m = mats(); return grp("sign", cyl(.04, .04, 1.8, m.metal, 0, .9, 0, 5), box(.7, .5, .03, m[color] || m.yellow, 0, 1.6, 0)); }
export function flag(color = "orange") { const m = mats(); return grp("flag", cyl(.03, .03, 2.2, m.metal, 0, 1.1, 0, 5), box(.5, .32, .02, m[color] || m.orange, .27, 2, 0)); }
export function stake(color = "orange") { const m = mats(); return grp("stake", box(.06, 1, .06, m.wood, 0, .5, 0), box(.07, .15, .07, m[color] || m.orange, 0, .95, 0)); }
export function board() { const m = mats(); return grp("board", box(.08, 2, .08, m.darkWood, -.9, 1, 0), box(.08, 2, .08, m.darkWood, .9, 1, 0), box(2, 1.2, .05, m.white, 0, 1.4, 0)); }
export function laptopDesk() { const m = mats(); const g = table(1.4, .7); g.add(box(.36, .02, .26, m.black, 0, .8, .05), box(.36, .24, .02, m.black, 0, .92, -.08)); g.name = "laptop-desk"; return g; }
export function stretcher() { const m = mats(); return grp("stretcher", box(.6, .05, 2, m.olive, 0, .25, 0), box(.04, .04, 2.4, m.metal, -.3, .25, 0), box(.04, .04, 2.4, m.metal, .3, .25, 0)); }
// A small cluster of objects marking a missing person's clue (a cap, a bag)
export function clue(kind = "cap") { const m = mats(); return kind === "bag" ? grp("clue", box(.35, .25, .2, m.red, 0, .13, 0)) : grp("clue", cyl(.12, .14, .1, m.blue, 0, .05, 0)); }
// A marker post with a glowing tip, shown over task locations (visible from afar)
const beaconMats = new Map();
export function beacon(color = 0xffd54f) {
  const m = mats();
  if (!beaconMats.has(color)) beaconMats.set(color, keep(new THREE.MeshBasicMaterial({ color })));
  const mat = beaconMats.get(color);
  const tip = new THREE.Mesh(new THREE.OctahedronGeometry(.25, 0), mat); tip.position.y = 3.2;
  const pole = cyl(.025, .025, 3, m.metal, 0, 1.5, 0, 4); pole.castShadow = false;
  const g = grp("beacon", pole, tip); g.userData.tip = tip; return g;
}
// A simple standing figure (used for operation role-players when the character models are not available)
export function figure(shirt = 0x5b7fa6) {
  const mat = new THREE.MeshStandardMaterial({ color: shirt, roughness: .9 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.24, 1.1, 2, 6), mat); body.position.y = .8; body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(.14, 8, 6), mats().darkWood); head.position.y = 1.62;
  return grp("figure", body, head);
}
// A dynamic water surface for a flood (circle of radius r), placed with its top at y = 0 of the group
export function floodDisc(r) { const o = new THREE.Mesh(new THREE.CircleGeometry(r, 40), mats().water); o.rotation.x = -Math.PI / 2; o.receiveShadow = true; o.name = "flood"; return o; }
