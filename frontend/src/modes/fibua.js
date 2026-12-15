// FIBUA: clear a fictional training town with two AI teammates, pop-up opposing force and civilians.
import * as THREE from "three";
import { st, name, $ } from "../core/state.js";
import { snd, say } from "../core/audio.js";
import { POS } from "../data/weapons.js";
import { OBSTACLES, ENEMY_POINTS, CIVILIAN_POINTS, MOVE_SPEED, EXPOSURE } from "../data/fibua.js";
import { TacAPI } from "../net/api.js";
import { cam, rig, groups, raycaster, v1, v2 } from "../render/scene.js";
import { hud, task } from "../ui/panel.js";
import { applyShadows } from "../render/environment.js";
import { world } from "../world/environmentManager.js";
import { materials, boxGeo, paint } from "../world/materials.js";
import { loadPeople, makePerson, peopleAvailable } from "../characters/characters.js";
import { clearGroup } from "../render/dispose.js";
import { mergeByMaterial } from "../render/merge.js";
import { SHADOW_CASTERS } from "../characters/population.js";
import { quality } from "../render/quality.js";

const town = groups.town;
const P = new THREE.Vector3();          // player head position, updated every frame
const mc = $("mm").getContext("2d");    // minimap
let actors = [], boxes = [], walls = [], mates = [];

export const fibua = {
  hp: 100, taken: 0, civ: 0, over: false, flash: 0, mmT: 0, follow: true,
  left: () => actors.filter(g => g.userData.st !== "dead" && !g.userData.civ).length,
  shootables: () => actors.filter(g => g.visible && g.userData.st !== "dead").flatMap(g => g.userData.meshes).concat(walls),
  hurt, start, update, toggleFollow,
  get actors() { return actors; }, get mates() { return mates; },   // read-only views for tests and the trainer view
};

const blocked = (x, z) => boxes.some(([a, b, c, d]) => x > a - .35 && x < b + .35 && z > c - .35 && z < d + .35);

function lineOfSight(a, b) {
  const d = b.clone().sub(a), n = d.length();
  raycaster.set(a, d.normalize()); raycaster.far = n;
  const x = raycaster.intersectObjects(walls).length; raycaster.far = Infinity;
  return !x;
}

function mkMate(i) {
  const g = new THREE.Group(),
    add = (geo, c, y, z) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: c, roughness: .9 })); m.position.set(0, y, z || 0); g.add(m); };
  add(new THREE.BoxGeometry(.45, .9, .28), 0x2e5d34, .95); add(new THREE.BoxGeometry(.4, .5, .25), 0x3b4a2b, .25);
  add(new THREE.SphereGeometry(.14, 10, 10), 0xd2a67a, 1.55); add(new THREE.BoxGeometry(.08, .08, .55), 0x111111, 1.1, .35);
  g.position.set(i ? 2 : -2, 0, 28); g.userData = { f: 1 + i * .5 }; town.add(g); return g;
}

function mkActor(x, z, y, civ, alt) {
  const g = new THREE.Group(), M = c => new THREE.MeshStandardMaterial({ color: c, roughness: .9 }),
    part = (geo, c, py, head) => { const m = new THREE.Mesh(geo, M(c)); m.position.y = py; m.userData = { en: g, head }; g.add(m); return m; };
  const ms = [
    part(new THREE.BoxGeometry(.45, .9, .28), civ ? 0x2b5d8a : 0x6b2b2b, .95),
    part(new THREE.BoxGeometry(.4, .5, .25), civ ? 0xdddddd : 0x3b3b2b, .25),
    part(new THREE.SphereGeometry(.14, 10, 10), 0xd2a67a, 1.55, 1),
    part(new THREE.BoxGeometry(.08, .08, .55), 0x111111, 1.1),
  ];
  ms[3].position.z = .35;
  if (civ) { g.remove(ms[3]); ms.pop(); }
  g.position.set(x, y, z); g.visible = false;
  g.userData = { hp: 2, st: "hid", t: 1 + Math.random() * 4, f: 0, meshes: ms, civ, alt };
  town.add(g); return g;
}

function buildTown() {
  clearGroup(town); boxes = []; walls = [];
  const village = world.id === "village", mats = village ? materials() : null;
  // The walls stay as single boxes for collision, line of sight and shots (raycasting ignores visibility), but are
  // drawn as one merged mesh per material: about 30 fewer draw calls in the main pass and as many in the shadow pass.
  const look = new THREE.Group(), plain = village ? null : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });
  OBSTACLES.forEach(([x, z, bw, d, h, c], i) => {
    // Same boxes as before (they are the collision and line-of-sight shapes); only the look changes per environment.
    let m;
    if (village) {
      const key = h > 3.5 ? (i % 2 ? "brick" : "plaster") : h > 2 ? "plaster" : "brick";
      const g = boxGeo(bw, h, d);
      if (key === "plaster") paint(g, [0xe9dfc8, 0xd9c7a3, 0xcfd7c4][i % 3]);
      m = new THREE.Mesh(g, mats[key]);
      if (h > 3.5) {   // corrugated iron roof with a small overhang on the multi-storey buildings
        const roof = new THREE.Mesh(boxGeo(bw + .8, .05, d + .8), mats[i % 3 ? "ironRust" : "ironGalv"]);
        roof.position.set(x, h + .1, z); roof.rotation.x = .06; look.add(roof);
      }
    } else m = new THREE.Mesh(paint(new THREE.BoxGeometry(bw, h, d), c), plain);
    m.position.set(x, h / 2, z); look.add(m); walls.push(m); boxes.push([x - bw / 2, x + bw / 2, z - d / 2, z + d / 2]);
  });
  const shown = mergeByMaterial(look, { keepSource: true });
  shown.name = "fibua-buildings";
  look.children.filter(o => !walls.includes(o)).forEach(o => o.geometry.dispose());   // roofs: drawn only in the merged mesh
  walls.forEach(m => { m.visible = false; town.add(m); });   // hidden hit volumes, disposed with the town
  town.add(shown);
  actors = ENEMY_POINTS.map(([x, z, y, ax, az]) => mkActor(x, z, y, 0, [ax, az])).concat(CIVILIAN_POINTS.map(([x, z, y]) => mkActor(x, z, y, 1)));
  mates = [mkMate(0), mkMate(1)];
  applyShadows(town);
  dress();
}

// ---- animated people over the hit boxes ------------------------------------------------------
// The simple box figures stay as invisible hit volumes (same sizes and places, so scoring is unchanged);
// an animated person is drawn on top. If the character files cannot be loaded (for example when the page is
// opened from disk), the box figures stay visible.
let dressing = 0;
const pick = a => a[Math.floor(Math.random() * a.length)];
const CIV_TOPS = [0x2f5d8a, 0xc9a227, 0x2e8b57, 0xe8e2d0, 0x6a3d7a, 0x1f7a8c, 0xd98c2b, 0x3c6e9e];
const CIV_LOWS = [0x2b2b2b, 0x333a44, 0x4a3b2a, 0x1d3557, 0x6b6b6b, 0x2d4a6b];
const OPFOR = { body: "male", shirt: 0x7a2420, trousers: 0x2f2f28, shoes: 0x1a1a1a, sleeves: true, rifle: true };   // red tops: the training cue
const TEAM = { body: "male", shirt: 0x4b5a32, trousers: 0x4b5a32, shoes: 0x1a1a1a, sleeves: true, rifle: true };

function dress() {
  const id = ++dressing;
  if (!peopleAvailable) return;
  loadPeople().then(k => {
    if (id !== dressing) return;            // the town was rebuilt meanwhile
    actors.forEach(g => {
      const civ = g.userData.civ, p = makePerson(k, civ ? { shirt: pick(CIV_TOPS), trousers: pick(CIV_LOWS), sleeves: Math.random() < .5 } : OPFOR);
      if (civ) p.play(Math.random() < .6 ? "Idle_Talking_Loop" : "Idle_Loop", 0); else p.playSplit("Pistol_Aim_Neutral", "Idle_Loop", 0);
      p.mixer.update(Math.random() * 3);   // not everyone in step
      wear(g, p);
    });
    mates.forEach(g => { const p = makePerson(k, TEAM); p.playSplit("Pistol_Idle_Loop", "Idle_Loop", 0); wear(g, p); });
  }).catch(e => console.warn("TacSim: characters not loaded, using simple figures.", e));
}

function wear(g, p) {
  g.children.forEach(m => { if (m.isMesh) m.material.visible = false; });
  g.add(p.root); g.userData.person = p;
  p.casters = []; p.root.traverse(o => { if (o.isMesh && o.castShadow) p.casters.push(o); }); p.shadow = true;
}

// Like the village population: only the nearest people cast shadows (the shadow pass doubles a person's cost).
// Re-chosen four times a second; everyone else is still drawn, without a shadow.
let shadowClock = 0;
function limitShadows(dt) {
  if ((shadowClock -= dt) > 0) return;
  shadowClock = .25;
  const n = SHADOW_CASTERS[quality.tier] || SHADOW_CASTERS.low;
  const list = actors.concat(mates).filter(g => g.userData.person && g.visible)
    .map(g => [g.position.distanceToSquared(P), g.userData.person]).sort((a, b) => a[0] - b[0]);
  const hidden = actors.concat(mates).filter(g => g.userData.person && !g.visible).map(g => [Infinity, g.userData.person]);
  list.concat(hidden).forEach(([, p], i) => {
    const on = i < n;
    if (on !== p.shadow) { p.shadow = on; for (const o of p.casters) o.castShadow = on; }
  });
}

function animatePeople(dt) {
  limitShadows(dt);
  actors.forEach(g => {
    const u = g.userData, p = u.person; if (!p) return;
    if (u.st === "dead") {
      if (u.gone > 0 && (u.gone -= dt) <= 0) g.visible = false;
    } else if (u.flinch > 0 && (u.flinch -= dt) <= 0) p.playSplit("Pistol_Aim_Neutral", "Idle_Loop", .2);
    if (g.visible) p.update(dt, P);
  });
  mates.forEach(g => {
    const u = g.userData, p = u.person; if (!p) return;
    p.playSplit(u.aim > 0 ? "Pistol_Aim_Neutral" : "Pistol_Idle_Loop", u.moving ? "Jog_Fwd_Loop" : "Idle_Loop", .3);
    p.update(dt, P);
  });
}

// A person who is shot falls; the body stays a few seconds, then is removed. Returns true if animated.
function fall(g) {
  const p = g.userData.person; if (!p) return false;
  p.play("Death01", .1); g.userData.gone = 3; return true;
}

function start() {
  buildTown(); fibua.hp = 100; fibua.taken = 0; fibua.civ = 0; fibua.over = false; fibua.shownFinal = false; st.res = "";
  rig.position.set(0, rig.position.y, 26);
}

function report(outcome) {
  const left = fibua.left();
  TacAPI.save({
    soldier: name(), weapon: st.w.name, mode: "fibua", position: POS[st.pos].n,
    score: Math.max(0, (ENEMY_POINTS.length - left) * 100 - fibua.taken * 10 - fibua.civ * 50), shots: st.shots, hits: st.hits,
    duration_s: Math.round((performance.now() - st.t0) / 1000),
    details: { outcome, hits_taken: fibua.taken, civilians_hit: fibua.civ, enemies_left: left },
  });
}

function hurt(g, d) {
  const u = g.userData;
  if (u.st === "dead") return;              // a falling body cannot be hit again
  if (u.civ) {
    fibua.civ++; u.st = "dead"; if (!fall(g)) g.visible = false; snd(120, .4, "sawtooth", .25); say("Civilian casualty");
    if (fibua.civ >= 2) { fibua.over = true; st.res = "<b>Mission failed: civilian casualties.</b> Identify your target before you fire."; task(); report("civilian_casualties"); }
    hud(); return;
  }
  u.hp -= d; snd(700, .05, "square", .1);
  if (u.hp > 0 && u.person) { u.person.play("Hit_Chest", .08); u.flinch = .55; }
  if (u.hp <= 0) {
    u.st = "dead"; if (!fall(g)) g.visible = false; snd(250, .2, "triangle");
    if (!fibua.left()) {
      fibua.over = true;
      st.res = "<b>Area cleared in " + Math.round((performance.now() - st.t0) / 1000) + " s.</b> Hits taken: " + fibua.taken + ". Civilians hit: " + fibua.civ + ". Shots: " + st.shots + ", hits: " + st.hits + ".";
      say("Area clear"); task(); report("cleared");
    }
  }
}

// An enemy fires only if no building or wall blocks the line to your head.
function shootAt(g) {
  const h = new THREE.Vector3(g.position.x, g.position.y + 1.5, g.position.z), d = P.clone().sub(h), dist = d.length();
  snd(160, .07, "sawtooth", .06);
  raycaster.set(h, d.normalize()); raycaster.far = dist;
  const b = raycaster.intersectObjects(walls).length; raycaster.far = Infinity;
  if (b) return;
  if (Math.random() < Math.max(.1, .32 * (1 - dist / 70)) * EXPOSURE[st.pos] * (st.moving ? .8 : 1)) {
    fibua.hp = Math.max(0, fibua.hp - 10); fibua.taken++; fibua.flash = .5; snd(110, .25, "sawtooth", .25);
    if (fibua.hp <= 0) { fibua.over = true; st.res = "<b>You were hit: mission failed.</b> Enemies left: " + fibua.left() + "."; say("Casualty"); task(); report("casualty"); }
  }
}

function updateActors(dt) {
  actors.forEach(g => {
    const u = g.userData; if (u.st === "dead") return; u.t -= dt;
    if (u.st === "hid") {
      if (u.t <= 0) {
        if (u.alt && Math.random() < .5) { const a = u.alt; u.alt = [g.position.x, g.position.z]; g.position.x = a[0]; g.position.z = a[1]; }
        u.st = "exp"; u.t = 2.5 + Math.random() * 2; u.f = .8; g.visible = true;
        g.rotation.y = Math.atan2(P.x - g.position.x, P.z - g.position.z);
      }
    } else if (u.t <= 0) { u.st = "hid"; u.t = 2 + Math.random() * 3; g.visible = false; }
    else { u.f -= dt; if (u.f <= 0) { u.f = .9; if (!u.civ) shootAt(g); } }
  });
}

// Teammates follow you (F = hold/follow) and shoot visible enemies they can see.
function updateMates(dt, yw) {
  mates.forEach((g, i) => {
    const u = g.userData, sd = i ? 1.8 : -1.8;
    if (fibua.follow) {
      const dx = P.x + Math.sin(yw) * 3 + Math.cos(yw) * sd - g.position.x, dz = P.z + Math.cos(yw) * 3 - Math.sin(yw) * sd - g.position.z, dl = Math.hypot(dx, dz);
      if (dl > 1) {
        const k = Math.min(3.2 * dt, dl) / dl, nx = g.position.x + dx * k, nz = g.position.z + dz * k;
        if (!blocked(nx, g.position.z)) g.position.x = nx;
        if (!blocked(g.position.x, nz)) g.position.z = nz;
        g.rotation.y = Math.atan2(dx, dz);
      }
      u.moving = dl > 1;
    } else u.moving = false;
    u.aim = Math.max(0, (u.aim || 0) - dt);
    u.f -= dt;
    if (u.f <= 0) {
      u.f = 1 + Math.random() * .6;
      const h = new THREE.Vector3(g.position.x, 1.5, g.position.z); let best = null, bd = 45;
      actors.forEach(e => {
        if (e.visible && !e.userData.civ && e.userData.st === "exp") {
          const c = new THREE.Vector3(e.position.x, e.position.y + 1.2, e.position.z), dd = c.distanceTo(h);
          if (dd < bd && lineOfSight(h, c)) { bd = dd; best = e; }
        }
      });
      if (best) {
        g.rotation.y = Math.atan2(best.position.x - g.position.x, best.position.z - g.position.z); u.aim = 1.5;
        snd(140, .06, "sawtooth", .05); if (Math.random() < .35) hurt(best, 1);
      }
    }
  });
}

function toggleFollow() { fibua.follow = !fibua.follow; say(fibua.follow ? "Team follow" : "Team hold"); hud(); }

function drawMinimap() {
  const X = x => (x + 30) * 2.5;
  mc.fillStyle = "#1d2618cc"; mc.fillRect(0, 0, 150, 150);
  boxes.forEach(([a, b, c, d], i) => { mc.fillStyle = OBSTACLES[i][4] > 3 ? "#8a8f94" : "#6f8f52"; mc.fillRect(X(a), X(c), (b - a) * 2.5, (d - c) * 2.5); });
  actors.forEach(g => { if (g.visible && g.userData.st !== "dead") { mc.fillStyle = g.userData.civ ? "#ffd54f" : "#ff5252"; mc.beginPath(); mc.arc(X(g.position.x), X(g.position.z), 3, 0, 7); mc.fill(); } });
  mates.forEach(g => { mc.fillStyle = "#7cfc00"; mc.fillRect(X(g.position.x) - 2, X(g.position.z) - 2, 4, 4); });
  cam.getWorldPosition(v1); cam.getWorldDirection(v2); const l = Math.hypot(v2.x, v2.z) || 1;
  mc.strokeStyle = mc.fillStyle = "#58a6ff"; mc.beginPath(); mc.arc(X(v1.x), X(v1.z), 3.5, 0, 7); mc.fill();
  mc.beginPath(); mc.moveTo(X(v1.x), X(v1.z)); mc.lineTo(X(v1.x) + v2.x / l * 12, X(v1.z) + v2.z / l * 12); mc.stroke();
}

// mx/mz: strafe and forward input (-1..1), from keyboard, gamepad or VR thumbstick.
function update(dt, mx, mz) {
  animatePeople(dt);
  if (fibua.over) {   // mission over: let the hit flash fade and show the final numbers once
    fibua.flash = Math.max(0, fibua.flash - dt); $("fl").style.opacity = fibua.flash;
    if (!fibua.shownFinal) { fibua.shownFinal = true; hud(); }
    return;
  }
  const l = Math.hypot(mx, mz);
  if (l > .15) {
    st.moving = true; cam.getWorldDirection(v2);
    const yw = Math.atan2(-v2.x, -v2.z), k = MOVE_SPEED[st.pos] * dt / Math.max(1, l),
      nx = rig.position.x + (Math.cos(yw) * mx + Math.sin(yw) * mz) * k,
      nz = rig.position.z + (-Math.sin(yw) * mx + Math.cos(yw) * mz) * k;
    if (!blocked(nx, rig.position.z) && Math.abs(nx) < 28) rig.position.x = nx;
    if (!blocked(rig.position.x, nz) && nz > -27 && nz < 29) rig.position.z = nz;
  }
  cam.getWorldPosition(P); updateActors(dt);
  cam.getWorldDirection(v2); updateMates(dt, Math.atan2(-v2.x, -v2.z));
  fibua.flash = Math.max(0, fibua.flash - dt); $("fl").style.opacity = fibua.flash;
  fibua.mmT -= dt; if (fibua.mmT <= 0) { fibua.mmT = .2; drawMinimap(); hud(); }
}
