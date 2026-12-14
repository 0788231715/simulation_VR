// Inert training models of the equipment, built in code from named part groups.
// Only the outside shape and the major groups used in the field-strip drills are modelled: no internal
// mechanisms, no bore. Every model carries an orange INERT TRAINING MODEL marker.
//
// gun(id) returns a THREE.Group (barrel along -Z, receiver at the origin, metres) with
//   userData.groups: { key: Group }   every named group (receiver, barrel, magazine, ...)
//   userData.parts:  [Group]          the groups for the weapon's drill steps, in data order (WEAPONS[id].parts)
// Each group has userData { key, label, part (drill index or -1), explode (local Vector3) }.
import * as THREE from "three";
import { WEAPONS } from "../data/weapons.js";
import { keep } from "../render/dispose.js";

// ---- materials --------------------------------------------------------------------------------
function mats() {
  const S = (color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  return {
    metal: S(0x2c3033, .42, .75),      // parkerised steel
    dark: S(0x181a1c, .5, .6),
    spring: S(0x70757a, .35, .85),
    wood: S(0x7b3c1f, .5, 0),          // laminated wood
    bakelite: S(0x5a2614, .45, 0),
    polymer: S(0x262626, .75, 0),
    olive: S(0x4a5236, .7, .1),
    inert: S(0xff7a00, .5, 0),
  };
}

// ---- geometry helpers (all in the weapon's local frame: x right, y up, -z forward) --------------
function kit(group, M) {
  const put = (geo, mat, x, y, z, parent) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); (parent || group).add(m); return m; };
  return {
    box: (w, h, d, x, y, z, mat, parent) => put(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent),
    // cylinder along z from z0 to z1
    rod: (r, z0, z1, x, y, mat, parent, seg = 14) => {
      const g = new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), seg); g.rotateX(Math.PI / 2);
      return put(g, mat, x, y, (z0 + z1) / 2, parent);
    },
    // upper half-cylinder along z (covers, handguards)
    shell: (r, z0, z1, x, y, mat, parent) => {
      const g = new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), 18, 1, false, Math.PI / 2, Math.PI); g.rotateX(Math.PI / 2);   // after the turn this half is on top
      return put(g, mat, x, y, (z0 + z1) / 2, parent);
    },
    // side profile [[z, y], ...] extruded across x (width w), slightly rounded
    profile: (pts, w, x, mat, parent, bevel = .003) => {
      const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
      const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 });
      g.translate(0, 0, -(w - 2 * bevel) / 2); g.rotateY(-Math.PI / 2);
      return put(g, mat, x, 0, 0, parent);
    },
    // coil spring along z
    coil: (r, z0, z1, y, turns, mat, parent) => {
      const pts = []; for (let i = 0; i <= turns * 12; i++) { const a = i / 12 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, y + Math.sin(a) * r, z0 + (z1 - z0) * i / (turns * 12))); }
      return put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 12, .0012, 5), mat, 0, 0, 0, parent);
    },
    M,
  };
}

function group(root, key, label, explode) {
  const g = new THREE.Group(); g.name = key;
  g.userData = { key, label, part: -1, explode: new THREE.Vector3(...explode) };
  root.add(g); root.userData.groups[key] = g; return g;
}

// "INERT TRAINING MODEL" plate (canvas texture), placed on a flat side
let plateTex = null;
function inertPlate(w, h) {
  if (!plateTex) {
    const c = document.createElement("canvas"); c.width = 512; c.height = 96;
    const x = c.getContext("2d"); x.fillStyle = "#ff7a00"; x.fillRect(0, 0, 512, 96);
    x.fillStyle = "#111"; x.font = "bold 38px Arial, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText("INERT TRAINING MODEL", 256, 50);
    plateTex = keep(new THREE.CanvasTexture(c)); plateTex.colorSpace = THREE.SRGBColorSpace; plateTex.anisotropy = 4;
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: plateTex, roughness: .6 }));
  m.name = "inert-plate"; return m;
}

// ---- rifles and machine guns ----------------------------------------------------------------------
// spec: proportions and features of each (generic) model
const SPECS = {
  ak47: { rec: [-.13, .13], barrel: -.48, brake: .03, stock: "wood", stockEnd: .38, mag: "curved", gas: true, grip: "bakelite" },
  smg: { rec: [-.11, .12], barrel: -.27, brake: .015, stock: "wire", stockEnd: .36, mag: "straight", gas: false, grip: "polymer", short: true },
  faz: { rec: [-.15, .15], barrel: -.56, brake: .05, stock: "polymer", stockEnd: .42, mag: "straight", gas: true, grip: "polymer" },
  mmg: { rec: [-.17, .2], barrel: -.72, brake: .06, stock: "polymer", stockEnd: .48, mag: "box", gas: true, grip: "polymer", heavy: true, bipod: true },
};

function rifle(id) {
  const S = SPECS[id], root = new THREE.Group(), M = mats();
  root.userData.groups = {};
  const [r0, r1] = S.rec, hgt = S.heavy ? .07 : .055, top = .025, bot = top - hgt, wid = S.heavy ? .06 : .045;
  const wood = S.stock === "wood" ? M.wood : M.polymer, gripMat = S.grip === "bakelite" ? M.bakelite : M.polymer;

  // Receiver (frame), trigger guard, selector, rear sight
  let g = group(root, "receiver", "Receiver", [0, 0, 0]), k = kit(g, M);
  // open-topped channel: side walls, floor, and solid blocks at the front and rear ends
  const side = [[r0, top], [r1, top], [r1, bot + .02], [r1 - .03, bot], [r0, bot]];
  for (const sx of [-1, 1]) k.profile(side, .004, sx * (wid / 2 - .002), M.metal, null, .001);
  k.profile([[r0, bot + .012], [r1, bot + .012], [r1, bot + .02], [r1 - .03, bot], [r0, bot]], wid - .006, 0, M.metal, null, 0);
  k.box(wid - .006, hgt, .03, 0, (top + bot) / 2, r0 + .015, M.metal); k.box(wid - .006, hgt - .02, .02, 0, (top + bot) / 2 + .01, r1 - .01, M.metal);
  k.box(.006, .004, .07, 0, bot - .025, .04, M.dark); k.box(.006, .028, .004, 0, bot - .012, .005, M.dark);   // trigger guard
  k.box(.006, .022, .007, 0, bot - .01, .035, M.dark).rotation.x = -.3;                                       // trigger
  k.box(.003, .012, .13, wid / 2 + .0015, top - .012, -.01, M.dark).rotation.x = .04;                         // selector lever (right side)
  k.box(.03, .018, .04, 0, top + .009, r0 - .02, M.metal); k.box(.026, .004, .07, 0, top + .02, r0 + .005, M.dark);   // rear sight block and leaf
  if (S.heavy) { k.box(.016, .04, .016, 0, top + .05, -.02, M.dark); k.box(.016, .012, .14, 0, top + .075, -.02, M.dark); }   // carry handle

  // Barrel, front sight, muzzle (with the orange inert band)
  const bz0 = r0, bz1 = S.barrel, by = top - .012, br = S.heavy ? .016 : .011;
  g = group(root, "barrel", S.short ? "Barrel and handguard" : "Barrel", [0, 0, -1]); k = kit(g, M);
  k.rod(br, bz0, bz1, 0, by, M.metal);
  k.rod(br + .003, bz1, bz1 - S.brake, 0, by, M.dark);
  k.rod(br + .0035, bz1 - S.brake, bz1 - S.brake - .02, 0, by, M.inert);                        // INERT marker band at the muzzle
  k.box(.024, .03, .03, 0, by + .012, bz1 + .07, M.metal);                                        // front sight block
  k.box(.004, .03, .012, .009, by + .04, bz1 + .07, M.metal); k.box(.004, .03, .012, -.009, by + .04, bz1 + .07, M.metal); k.box(.003, .022, .003, 0, by + .036, bz1 + .07, M.dark);
  if (S.short) k.profile([[r0, by + .02], [r0 - .13, by + .02], [r0 - .13, by - .035], [r0, by - .035]], .05, 0, M.polymer);   // handguard on the barrel group
  else { // cleaning rod under the barrel (frame detail)
    k.rod(.003, r0 - .01, bz1 + .05, 0, by - .022, M.metal, null, 6);
  }

  // Lower handguard (frame)
  if (!S.short) {
    g = group(root, "handguard", "Lower handguard", [0, -.6, -.4]); k = kit(g, M);
    k.profile([[r0, by + .01], [r0 - .19, by + .01], [r0 - .19, by - .02], [r0 - .17, by - .032], [r0 - .02, by - .032], [r0, by - .028]], wid + .008, 0, wood, null, .006);
  }

  // Gas tube and upper handguard
  if (S.gas) {
    g = group(root, "gas", "Gas tube and upper handguard", [0, 1, -.3]); k = kit(g, M);
    const gy = by + (S.heavy ? .04 : .032);
    k.rod(.011, r0, r0 - .21, 0, gy, M.metal);
    k.shell(.019, r0 - .02, r0 - .18, 0, gy - .002, wood);
    k.box(.016, gy - by + .01, .028, 0, (gy + by) / 2, r0 - .225, M.metal);    // gas block
  }

  // Top / dust cover with ribs
  g = group(root, "cover", id === "ak47" ? "Dust cover" : "Top cover", [0, 1, .25]); k = kit(g, M);
  k.shell(wid / 2 - .001, r0 + .025, r1 + .005, 0, top, M.metal);
  for (let z = r0 + .06; z < r1 - .02; z += .03) k.box(wid - .006, .003, .006, 0, top + wid / 2 - .004, z, M.dark);

  // Spring and guide (inside, under the cover)
  if (id !== "mmg") {
    g = group(root, "spring", id === "ak47" ? "Recoil spring and guide" : id === "smg" ? "Return spring" : "Recoil spring", [0, .7, .7]); k = kit(g, M);
    k.rod(.003, r0 + .05, r1, 0, top - .002, M.spring, null, 6);
    k.coil(.0065, r0 + .07, r1 - .015, top - .002, 26, M.spring);
    k.box(.02, .014, .012, 0, top - .002, r1 - .006, M.metal);
  }

  // Bolt carrier and bolt (+ charging handle on the right)
  g = group(root, "bolt", id === "ak47" ? "Bolt carrier and bolt" : id === "mmg" ? "Bolt and return spring" : id === "smg" ? "Bolt group" : "Bolt carrier", [0, .45, 1]); k = kit(g, M);
  k.box(.022, .022, .12, 0, top - .014, r0 + .08, M.metal);
  k.rod(.007, r0 + .02, r0 + .035, 0, top - .014, M.dark);                    // bolt head
  if (S.gas) k.rod(.0055, r0 + .02, r0 - .2, 0, by + (S.heavy ? .04 : .032), M.spring, null, 8);   // piston rod (into the gas tube)
  k.box(.03, .008, .01, wid / 2 + .012, top - .01, r0 + .1, M.metal); k.rod(.006, r0 + .095, r0 + .108, wid / 2 + .03, top - .01, M.dark, null, 10);
  if (id === "mmg") k.coil(.006, r0 + .14, r1, top - .014, 20, M.spring);

  // Pistol grip (frame)
  g = group(root, "grip", "Pistol grip", [0, -.4, .3]); k = kit(g, M);
  k.profile([[.05, bot], [.088, bot], [.112, bot - .1], [.076, bot - .106]], .032, 0, gripMat, null, .005);

  // Butt stock (frame) with the INERT plate on the left side
  g = group(root, "stock", "Butt stock", [0, 0, 1]); k = kit(g, M);
  if (S.stock === "wire") {
    k.rod(.004, r1, S.stockEnd, .018, top - .01, M.dark, null, 8); k.rod(.004, r1, S.stockEnd, -.018, top - .01, M.dark, null, 8);
    k.box(.05, .09, .008, 0, bot - .01, S.stockEnd, M.dark);
    const p = inertPlate(.12, .022); p.position.set(0, bot - .01, S.stockEnd - .005); p.rotation.y = Math.PI; g.add(p);
  } else {
    const e = S.stockEnd, sw = S.heavy ? .05 : .04;
    k.profile([[r1 - .005, top - .005], [e, top - .03], [e, bot - .085], [e - .03, bot - .09], [r1 - .005, bot + .003]], sw, 0, wood, null, .006);
    k.box(sw + .002, bot - .088 - (top - .03), .006, 0, (top - .03 + bot - .088) / 2, e + .004, M.dark).scale.y = -1;   // butt plate
    const p = inertPlate(.16, .03); p.position.set(-sw / 2 - .0012, (top + bot) / 2 - .03, (r1 + e) / 2 + .01); p.rotation.y = -Math.PI / 2; g.add(p);
  }

  // Magazine / ammunition box
  g = group(root, "mag", id === "mmg" ? "Ammunition box and belt" : "Magazine", [0, -1, -.2]); k = kit(g, M);
  const mz = r0 + .07;
  if (S.mag === "curved") {
    const P = []; const front = [], back = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, curve = t * t * .065; front.push([mz - .05 - curve - t * .01, bot - t * .2]); back.push([mz + .012 - curve - t * .003, bot - t * .21]); }
    P.push(...front, ...back.reverse());
    k.profile(P, .028, 0, M.metal, null, .002);
  } else if (S.mag === "straight") {
    k.profile([[mz - .04, bot], [mz + .005, bot], [mz + .005, bot - (S.short ? .2 : .17)], [mz - .04, bot - (S.short ? .2 : .17)]], .026, 0, M.metal, null, .002);
  } else { // ammunition box on the left with a short belt
    k.box(.09, .11, .15, -.085, bot - .05, -.01, M.olive);
    k.box(.095, .012, .155, -.085, bot + .009, -.01, M.dark);
    for (let i = 0; i < 6; i++) k.rod(.005, -.02 - i * .012 - .035, -.02 - i * .012 - .035 + .06, -.035 - i * .002, top - .015 - i * .006, M.spring, null, 8).rotation.set(0, Math.PI / 2, 0);
  }

  // Bipod
  if (S.bipod) {
    g = group(root, "bipod", "Bipod", [0, -.8, -.6]); k = kit(g, M);
    const bz = bz1 + .12;
    k.rod(br + .006, bz - .02, bz + .02, 0, by, M.dark);
    for (const s of [-1, 1]) { const leg = k.box(.012, .32, .012, s * .05, by - .15, bz - .03, M.dark); leg.rotation.z = s * .3; leg.rotation.x = -.25; }
  }

  return finish(root, id);
}

// ---- 81 mm mortar (aiming drill: external shape only) ---------------------------------------------
function mortar() {
  const root = new THREE.Group(), M = mats(); root.userData.groups = {};
  const tilt = .78, L = 1.0;   // tube elevation (rad) and length
  const axis = new THREE.Vector3(0, Math.sin(tilt), -Math.cos(tilt));   // up and forward
  const at = d => axis.clone().multiplyScalar(d).add(new THREE.Vector3(0, -.35, .25));

  let g = group(root, "baseplate", "Base plate", [0, -1, .3]), k = kit(g, M);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(.24, .26, .03, 24), M.olive); plate.position.set(0, -.36, .28); g.add(plate);
  for (let i = 0; i < 6; i++) { const r = k.box(.012, .03, .22, 0, -.33, .28, M.dark); r.rotation.y = i * Math.PI / 3; }
  k.rod(.035, .24, .32, 0, -.32, M.dark);

  g = group(root, "barrel", "Barrel (tube)", [0, .6, -.4]); k = kit(g, M);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(.045, .05, L, 20), M.olive); tube.position.copy(at(L / 2)); tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis); g.add(tube);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(.049, .049, .05, 20), M.inert); band.position.copy(at(L - .04)); band.quaternion.copy(tube.quaternion); g.add(band);
  const p = inertPlate(.22, .04); p.position.copy(at(L * .45)).add(new THREE.Vector3(-.051, 0, 0)); p.rotation.set(0, -Math.PI / 2, 0); p.rotateZ(-tilt); g.add(p);

  g = group(root, "bipod", "Bipod", [0, 0, -1]); k = kit(g, M);
  const c = at(L * .62); k.rod(.06, c.z - .03, c.z + .03, 0, c.y, M.dark, null, 16);
  for (const s of [-1, 1]) {
    const foot = new THREE.Vector3(s * .28, -.36, c.z - .3), mid = c.clone().add(foot).multiplyScalar(.5), len = c.distanceTo(foot);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, len, 8), M.dark); leg.position.copy(mid);
    leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), foot.clone().sub(c).normalize()); g.add(leg);
  }
  k.rod(.012, c.z - .02, c.z - .26, 0, c.y - .22, M.spring, null, 8).rotation.x = .9;   // elevating column (outside view)

  g = group(root, "sight", "Sight", [-.8, .5, 0]); k = kit(g, M);
  k.box(.05, .06, .07, -.1, c.y + .04, c.z, M.olive); k.rod(.018, c.z - .02, c.z - .09, -.1, c.y + .09, M.dark);   // on the side facing the trainee

  g = group(root, "accessories", "Accessories (muzzle cover, cleaning staff)", [0, -.6, .8]); k = kit(g, M);
  k.rod(.012, .55, -.45, -.32, -.36, M.wood, null, 8); k.rod(.055, .6, .66, -.32, -.34, M.olive);

  return finish(root, "mortar");
}

// Link the named groups to the weapon's drill steps (by the step names in the weapon data).
const MATCH = [[/magaz|ammunition/i, "mag"], [/cover/i, "cover"], [/bolt/i, "bolt"], [/spring/i, "spring"], [/gas/i, "gas"],
  [/barrel|tube/i, "barrel"], [/bipod|mount/i, "bipod"], [/sight/i, "sight"], [/base/i, "baseplate"], [/access/i, "accessories"]];

function finish(root, id) {
  const steps = WEAPONS[id] ? WEAPONS[id].parts : [];
  root.userData.parts = steps.map(([name], i) => {
    const m = MATCH.find(([re]) => re.test(name)), g = m && root.userData.groups[m[1]];
    if (g) g.userData.part = i;
    return g || null;
  });
  root.userData.id = id;
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}

export function gun(id) {
  return id === "mortar" ? mortar() : rifle(SPECS[id] ? id : "ak47");
}
