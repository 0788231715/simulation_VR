// Vehicle models built in code (Part D). Each vehicle is one merged, vertex-coloured mesh for the body (one draw
// call), plus small separate meshes for parts that turn (rotors, propellers, a tank turret) and a tiny mesh of
// navigation and head lights that is shown at night. Generic shapes and colours only: no real markings.
// Medical vehicles carry a green cross on white panels, not the Red Cross emblem (the emblem is protected; the
// ICRC asks simulations and games not to use it).
// Model axes: forward is -Z, up is +Y, the origin is on the ground (aircraft: under the skids or wheels).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { keep } from "../render/dispose.js";

const C = {
  olive: 0x4f5a34, dark: 0x3a4228, tan: 0x6e6a48, canvas: 0x5e5f3c, tyre: 0x1b1b1a, glass: 0x1e2a33, metal: 0x4a4d48,
  grey: 0xb4b9bc, greyDark: 0x80868a, white: 0xe6e6de, cross: 0x2f8f3e, black: 0x151515, track: 0x2a2a26,
};

// ---- building blocks -----------------------------------------------------------------------------------------------
class Kit {
  constructor() { this.parts = []; this.lightParts = []; }
  // add a geometry with a colour at a position and rotation (Euler XYZ)
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, list = this.parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z);
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
    list.push(g);
    return this;
  }
  box(w, h, d, color, x, y, z, rx, ry, rz) { return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz); }
  cyl(r0, r1, len, color, x, y, z, rx = 0, ry = 0, rz = 0, seg = 10) { return this.add(new THREE.CylinderGeometry(r0, r1, len, seg), color, x, y, z, rx, ry, rz); }
  // a wheel with its axle along X
  wheel(r, w, x, y, z) { this.cyl(r, r, w, C.tyre, x, y, z, 0, 0, Math.PI / 2, 12); return this.cyl(r * .55, r * .55, w + .02, C.metal, x, y, z, 0, 0, Math.PI / 2, 8); }
  light(color, x, y, z, s = .09) { return this.add(new THREE.SphereGeometry(s, 6, 4), color, x, y, z, 0, 0, 0, this.lightParts); }
  // white panel with a green cross, facing +X (side = 1), -X (side = -1), +Z (rear, side = 2) or up (side = 3)
  crossPanel(s, x, y, z, side) {
    const ry = side === 2 ? 0 : side === 3 ? 0 : Math.PI / 2 * side, rx = side === 3 ? -Math.PI / 2 : 0, o = .02;
    const off = (dx, dz) => side === 2 ? [dx, 0, o] : side === 3 ? [dx, o, dz] : [o * side, 0, -dx * side];
    const put = (w, h, dx, dz, col, lift) => { const [a, b, c] = off(dx, dz); const L = side === 3 ? [0, lift, 0] : side === 2 ? [0, 0, lift] : [lift * side, 0, 0]; this.add(new THREE.PlaneGeometry(w, h), col, x + a + L[0], y + b + L[1], z + c + L[2], rx, ry); };
    put(s, s, 0, 0, C.white, 0); put(s * .7, s * .22, 0, 0, C.cross, .005); put(s * .22, s * .7, 0, 0, C.cross, .006);
    return this;
  }
  finish() {
    const body = mergeGeometries(this.parts); body.computeVertexNormals();
    const lights = this.lightParts.length ? mergeGeometries(this.lightParts) : null;
    return { body, lights };
  }
}

// A turning part (rotor, propeller): blades as one geometry around the origin, spun about `axis` at `rate` rad/s
function rotorGeo(blades, len, width, color = C.black, axis = "y") {
  const gs = [];
  for (let i = 0; i < blades; i++) {
    const g = new THREE.BoxGeometry(width, .05, len); g.translate(0, 0, len / 2); g.rotateY(i / blades * Math.PI * 2);
    gs.push(g.toNonIndexed());
  }
  gs.push(new THREE.CylinderGeometry(width * .8, width * .8, .25, 8).toNonIndexed());
  const g = mergeGeometries(gs);
  if (axis === "x") g.rotateZ(Math.PI / 2);
  if (axis === "z") g.rotateX(Math.PI / 2);
  const c = new THREE.Color(color), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

// ---- the vehicles ----------------------------------------------------------------------------------------------------
// Each returns { body, lights, spin: [{ geo, x, y, z, axis, rate }], turret?: { geo, x, y, z } , seat: [x, y, z] (driver's eye),
//                chase: [distance, height], ride?: [[x, y, z, yaw, pose], ...] }
// ride: where the squad's soldiers are seen when they ride along (feet position, facing yaw with 0 = rear (+Z),
// pose "sit" or "hatch" (standing in a roof hatch)); soldiers beyond the list ride out of sight inside.
const Q = Math.PI / 2;
const BUILD = {
  lmv() {
    const k = new Kit();
    k.box(2.1, .9, 4.6, C.olive, 0, .95, 0).box(2.0, .8, 2.5, C.olive, 0, 1.8, .3).box(1.9, .55, .08, C.glass, 0, 1.85, -.97, -.3);
    k.box(.06, .45, 1.6, C.glass, 1.01, 1.9, .2).box(.06, .45, 1.6, C.glass, -1.01, 1.9, .2);
    k.box(2.15, .25, .3, C.dark, 0, .6, -2.35).cyl(.35, .35, .3, C.dark, 0, 2.35, .4);            // bumper, roof hatch ring
    for (const z of [-1.5, 1.5]) for (const s of [-1, 1]) k.wheel(.46, .38, s * 1.02, .46, z);
    for (const s of [-1, 1]) k.light(0xfff2c0, s * .75, 1.1, -2.32, .08);
    return { ...k.finish(), seat: [-.45, 2.0, -.2], chase: [9, 3.5] };
  },
  truck() {
    const k = new Kit();
    k.box(2.4, 1.6, 2.2, C.olive, 0, 1.7, -2.9).box(2.2, .7, .08, C.glass, 0, 2.15, -4.01).box(2.5, .5, 7.8, C.dark, 0, 1.0, -.2);   // cab, windscreen, chassis
    k.box(2.5, .5, 5.2, C.olive, 0, 1.5, 1.3);                                                        // load bed
    const cover = new THREE.CylinderGeometry(1.25, 1.25, 5.1, 12, 1, false, 0, Math.PI); cover.scale(1, .75, 1);
    k.add(cover, C.canvas, 0, 3.0, 1.3, Math.PI / 2, 0, Math.PI / 2);                              // canvas roof, sides rolled up
    for (const s of [-1, 1]) {
      k.box(.08, .4, 5.1, C.olive, s * 1.21, 1.95, 1.3).box(.12, .2, 5.1, C.canvas, s * 1.2, 2.95, 1.3);   // side rail, rolled-up side curtain
      k.box(.42, .1, 4.6, C.dark, s * .98, 2.2, 1.45);                                           // troop bench
      for (const z of [-1.1, 1.3, 3.7]) k.box(.06, 1.1, .06, C.dark, s * 1.21, 2.5, z);           // tilt posts
    }
    for (const z of [-2.8, .9, 2.4]) for (const s of [-1, 1]) k.wheel(.55, .45, s * 1.1, .55, z);
    for (const s of [-1, 1]) k.light(0xfff2c0, s * .9, 1.2, -4.02, .09);
    return { ...k.finish(), seat: [-.55, 2.5, -3.0], chase: [13, 5],
      ride: [[.68, 1.75, -.2, -Q, "sit"], [-.68, 1.75, .5, Q, "sit"], [.68, 1.75, 1.3, -Q, "sit"], [-.68, 1.75, 2.0, Q, "sit"], [.68, 1.75, 2.8, -Q, "sit"], [-.68, 1.75, 3.5, Q, "sit"]] };
  },
  tanker() {
    const k = new Kit();
    k.box(2.4, 1.6, 2.2, C.olive, 0, 1.7, -2.9).box(2.2, .7, .08, C.glass, 0, 2.15, -4.01).box(2.5, .5, 7.8, C.dark, 0, 1.0, 0);
    k.cyl(1.05, 1.05, 5.2, C.olive, 0, 2.3, 1.3, Math.PI / 2, 0, 0, 14).cyl(.3, .3, .2, C.dark, 0, 3.4, 1.3).box(.6, .5, 1, C.metal, 1.1, 1.2, 3.6);   // tank, hatch, pump box
    for (const z of [-2.8, .9, 2.4]) for (const s of [-1, 1]) k.wheel(.55, .45, s * 1.1, .55, z);
    for (const s of [-1, 1]) k.light(0xfff2c0, s * .9, 1.2, -4.02, .09);
    return { ...k.finish(), seat: [-.55, 2.5, -3.0], chase: [13, 5] };
  },
  apc() {
    const k = new Kit();
    k.box(2.7, 1.5, 6.4, C.olive, 0, 1.55, .4).box(2.7, 1.0, 1.4, C.olive, 0, 1.3, -3.3, -.6);   // hull and sloped glacis
    k.box(2.75, .3, 7.4, C.dark, 0, .95, 0).box(1.2, .6, 1.1, C.dark, -.5, 2.55, -1.5);           // skirt, driver's cupola
    k.box(.5, .3, .05, C.glass, -.5, 2.55, -2.07).box(1.8, 1.2, .1, C.dark, 0, 1.55, 3.62);       // vision block, rear door
    for (const s of [-1, 1]) k.cyl(.42, .42, .12, C.dark, s * .6, 2.34, 2.5, 0, 0, 0, 12);       // rear roof hatches (air sentries)
    for (const z of [-2.4, 0, 2.4]) for (const s of [-1, 1]) k.wheel(.62, .5, s * 1.25, .62, z);
    for (const s of [-1, 1]) k.light(0xfff2c0, s * 1.0, 1.35, -3.95, .08);
    const t = new Kit(); t.cyl(.75, .85, .55, C.olive, 0, .27, 0).cyl(.06, .06, 1.9, C.black, 0, .35, -1.3, Math.PI / 2);   // small remote turret
    return { ...k.finish(), turret: { geo: t.finish().body, x: .4, y: 2.3, z: .3 }, seat: [-.5, 2.9, -1.6], chase: [12, 4.5],
      ride: [[.6, 1.45, 2.5, Q / 2, "hatch"], [-.6, 1.45, 2.5, -Q / 2, "hatch"]] };
  },
  mbt() {
    const k = new Kit();
    k.box(3.3, 1.0, 7.4, C.olive, 0, 1.25, 0).box(3.3, .7, 1.2, C.olive, 0, 1.0, -4.0, -.5);       // hull, lower glacis
    for (const s of [-1, 1]) {
      k.box(.65, 1.05, 7.6, C.track, s * 1.62, .55, 0).box(.75, .12, 7.4, C.dark, s * 1.62, 1.12, 0);   // track run and mudguard
      for (let i = 0; i < 6; i++) k.cyl(.36, .36, .7, C.metal, s * 1.62, .42, -2.9 + i * 1.16, 0, 0, Math.PI / 2, 10);   // road wheels
    }
    for (const s of [-1, 1]) k.light(0xfff2c0, s * 1.3, 1.6, -3.75, .08);
    const t = new Kit();
    t.box(2.7, .85, 3.6, C.olive, 0, .42, .3).box(2.5, .7, .9, C.olive, 0, .4, -1.7, .3).cyl(.1, .12, 5.4, C.dark, 0, .45, -4.6, Math.PI / 2);   // turret, mantlet, gun
    t.cyl(.35, .35, .35, C.dark, .7, 1.0, .6).cyl(.03, .03, 1.4, C.black, -.8, 1.4, 1.2);       // cupola, aerial
    return { ...k.finish(), turret: { geo: t.finish().body, x: 0, y: 1.75, z: .3 }, seat: [-.7, 3.1, -1.0], chase: [14, 5] };
  },
  antitank() {
    const k = new Kit();
    k.box(2.3, 1.1, 5.0, C.olive, 0, 1.15, 0).box(2.2, .85, 2.6, C.olive, 0, 2.1, .3).box(2.0, .55, .08, C.glass, 0, 2.15, -1.02, -.3);
    k.box(.06, .4, 1.5, C.glass, 1.11, 2.2, .3).box(.06, .4, 1.5, C.glass, -1.11, 2.2, .3);
    for (const z of [-1.6, 1.6]) for (const s of [-1, 1]) k.wheel(.52, .42, s * 1.12, .52, z);
    for (const s of [-1, 1]) k.light(0xfff2c0, s * .8, 1.3, -2.52, .08);
    const t = new Kit();   // launcher: a small mount with two missile tubes (shape only)
    t.cyl(.45, .5, .4, C.dark, 0, .2, 0).box(.9, .5, .5, C.olive, 0, .65, 0);
    for (const s of [-1, 1]) t.cyl(.15, .15, 1.6, C.tan, s * .3, .95, -.1, Math.PI / 2);
    return { ...k.finish(), turret: { geo: t.finish().body, x: 0, y: 2.55, z: .6 }, seat: [-.5, 2.3, -.4], chase: [10, 4] };
  },
  ambulance() {
    const k = new Kit();
    k.box(2.3, 1.1, 5.4, C.olive, 0, 1.15, 0).box(2.2, .85, 1.5, C.olive, 0, 2.1, -1.6).box(2.0, .55, .08, C.glass, 0, 2.2, -2.37, -.3);
    k.box(2.3, 1.9, 3.3, C.olive, 0, 2.4, 1.0);                                                  // patient compartment
    k.crossPanel(1.1, 1.16, 2.4, 1.0, 1).crossPanel(1.1, -1.16, 2.4, 1.0, -1).crossPanel(1.0, 0, 2.4, 2.66, 2).crossPanel(1.4, 0, 3.36, 1.0, 3);
    for (const z of [-1.7, 1.6]) for (const s of [-1, 1]) k.wheel(.52, .42, s * 1.12, .52, z);
    for (const s of [-1, 1]) k.light(0xfff2c0, s * .8, 1.3, -2.72, .08);
    k.light(0x40a0ff, .6, 3.4, -.6, .1).light(0x40a0ff, -.6, 3.4, -.6, .1);                     // blue beacons
    return { ...k.finish(), seat: [-.5, 2.4, -1.6], chase: [10, 4] };
  },
  heli({ medical = false } = {}) {
    const k = new Kit();
    if (medical) { const hull = new THREE.CapsuleGeometry(1.25, 4.6, 4, 12); hull.rotateX(Math.PI / 2); hull.scale(1, 1.15, 1); k.add(hull, C.olive, 0, 1.9, -.6); }
    else {   // the utility helicopter flies with its cabin doors open: nose, cabin frame, rear fuselage
      const nose = new THREE.SphereGeometry(1.25, 12, 6, 0, Math.PI * 2, 0, Q); nose.rotateX(-Q); nose.scale(1, 1.15, 1);
      const tube = (len, z) => { const g = new THREE.CylinderGeometry(1.25, 1.25, len, 12); g.rotateX(Q); g.scale(1, 1.15, 1); k.add(g, C.olive, 0, 1.9, z); };
      const tail = new THREE.SphereGeometry(1.25, 12, 6, 0, Math.PI * 2, 0, Q); tail.rotateX(Q); tail.scale(1, 1.15, 1);
      k.add(nose, C.olive, 0, 1.9, -2.9).add(tail, C.olive, 0, 1.9, 1.7); tube(1.3, -2.25); tube(.8, 1.3);
      k.box(2.4, .3, 2.5, C.olive, 0, .72, -.35).box(2.4, .3, 2.5, C.olive, 0, 3.2, -.35);                  // cabin floor and roof
      k.box(.6, .5, 2.3, C.dark, 0, 1.1, -.35).box(.12, .6, 2.3, C.dark, 0, 1.6, -.35);                   // back-to-back bench
      for (const s of [-1, 1]) for (const z of [-1.55, .85]) k.box(.1, 2.2, .12, C.olive, s * 1.15, 1.95, z);   // door frames
    }
    k.box(2.2, 1.0, .1, C.glass, 0, 2.5, -3.85, -.5).box(.1, .8, 1.4, C.glass, 1.2, 2.3, -2.6).box(.1, .8, 1.4, C.glass, -1.2, 2.3, -2.6);
    k.box(1.3, .7, 2.6, C.olive, 0, 3.15, -.6);                                                    // engine housing
    k.cyl(.42, .2, 7.2, C.olive, 0, 2.45, 5.2, Math.PI / 2, 0, 0, 8).box(.1, 1.6, 1.1, C.olive, 0, 3.2, 8.5, .3).box(2.0, .08, .6, C.olive, 0, 2.5, 7.6);   // tail boom, fin, stabiliser
    for (const s of [-1, 1]) { k.box(.12, .12, 4.2, C.black, s * 1.1, .06, -.6); k.box(.08, .7, .08, C.black, s * 1.0, .4, -2.0); k.box(.08, .7, .08, C.black, s * 1.0, .4, .8); }   // skids
    if (medical) k.crossPanel(1.3, 1.27, 2.0, .4, 1).crossPanel(1.3, -1.27, 2.0, .4, -1).crossPanel(1.6, 0, 3.52, -.6, 3);
    k.light(0xff2020, -1.3, 2.0, -1.5).light(0x20ff40, 1.3, 2.0, -1.5).light(0xffffff, 0, 3.0, 8.9);
    return { ...k.finish(), spin: [{ geo: rotorGeo(4, 7.6, .45), x: 0, y: 3.75, z: -.6, axis: "y", rate: 28 }, { geo: rotorGeo(2, 1.2, .2, C.black, "x"), x: .25, y: 3.3, z: 8.6, axis: "x", rate: 60 }],
      seat: [.45, 2.7, -3.1], chase: [22, 8],
      ride: medical ? null : [[.55, .87, -1.0, Q, "sit"], [-.55, .87, -1.0, -Q, "sit"], [.55, .87, .3, Q, "sit"], [-.55, .87, .3, -Q, "sit"]] };
  },
  escort() {
    const k = new Kit();
    const hull = new THREE.CapsuleGeometry(.8, 4.2, 4, 10); hull.rotateX(Math.PI / 2); hull.scale(.9, 1.25, 1);
    k.add(hull, C.dark, 0, 1.7, -.8).box(.9, .9, 2.6, C.glass, 0, 2.4, -1.6, .15).box(1.0, .6, 2.2, C.dark, 0, 2.7, .6);   // tandem canopy, engines
    k.cyl(.35, .16, 6, C.dark, 0, 2.0, 4.4, Math.PI / 2, 0, 0, 8).box(.08, 1.3, .9, C.dark, 0, 2.6, 7.2, .3);
    k.box(3.2, .12, .8, C.dark, 0, 1.6, -.2);                                                       // stub wings (pods are shapes only)
    for (const s of [-1, 1]) k.cyl(.22, .22, 1.4, C.metal, s * 1.4, 1.35, -.3, Math.PI / 2, 0, 0, 8);
    for (const s of [-1, 1]) k.box(.1, .1, 3.2, C.black, s * .8, .06, -.6).box(.07, .6, .07, C.black, s * .75, .35, -1.6).box(.07, .6, .07, C.black, s * .75, .35, .6);
    k.light(0xff2020, -1.7, 1.65, -.2).light(0x20ff40, 1.7, 1.65, -.2);
    return { ...k.finish(), spin: [{ geo: rotorGeo(4, 6.2, .38), x: 0, y: 3.25, z: -.4, axis: "y", rate: 30 }, { geo: rotorGeo(2, .9, .16, C.black, "x"), x: .2, y: 2.7, z: 7.3, axis: "x", rate: 60 }],
      seat: [0, 2.6, -2.2], chase: [18, 7] };
  },
  quad() {
    const k = new Kit();
    k.box(.26, .1, .32, C.greyDark, 0, .18, 0).add(new THREE.SphereGeometry(.06, 8, 6), C.black, 0, .1, -.14);   // body, camera gimbal
    const spin = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      k.box(.03, .03, .32, C.grey, sx * .12, .2, sz * .12, 0, Math.atan2(sx, sz)).cyl(.025, .025, .05, C.black, sx * .22, .23, sz * .22);
      k.box(.02, .12, .02, C.grey, sx * .1, .08, sz * .12);
      spin.push({ geo: rotorGeo(2, .12, .03, C.black), x: sx * .22, y: .26, z: sz * .22, axis: "y", rate: 120 * sx * sz });
    }
    k.light(0xff2020, -.14, .2, -.14, .02).light(0x20ff40, .14, .2, -.14, .02);
    return { ...k.finish(), spin, seat: [0, .05, -.15], chase: [2.2, .9] };
  },
  uav() {
    const k = new Kit();
    const f = new THREE.CapsuleGeometry(.32, 3.6, 4, 10); f.rotateX(Math.PI / 2);
    k.add(f, C.grey, 0, 0, 0).box(8.4, .08, .7, C.grey, 0, .1, .1);                                // fuselage, wing
    for (const s of [-1, 1]) { k.cyl(.07, .07, 3.4, C.grey, s * 1.1, .05, 2.0, Math.PI / 2, 0, 0, 6); k.box(.06, .8, .55, C.grey, s * 1.1, .4, 3.6); }   // booms, fins
    k.box(2.3, .06, .45, C.grey, 0, .8, 3.6).add(new THREE.SphereGeometry(.2, 8, 6), C.black, 0, -.32, -1.4);   // tailplane, sensor ball
    k.light(0xff2020, -4.2, .1, .1, .06).light(0x20ff40, 4.2, .1, .1, .06).light(0xffffff, 0, .9, 3.8, .06);
    return { ...k.finish(), spin: [{ geo: rotorGeo(2, .55, .1, C.black, "z"), x: 0, y: 0, z: 2.15, axis: "z", rate: 70 }], seat: [0, -.45, -1.4], chase: [16, 4] };
  },
};
BUILD.medevac = () => BUILD.heli({ medical: true });

// One geometry set per type, built on first use and kept across environments (never disposed on unload)
const cache = new Map();
let bodyMat = null, lightMat = null;
export function modelParts(type) {
  if (!cache.has(type)) {
    const m = BUILD[type]();
    keep(m.body); if (m.lights) keep(m.lights); for (const s of m.spin || []) keep(s.geo); if (m.turret) keep(m.turret.geo);
    cache.set(type, m);
  }
  return cache.get(type);
}

// A new 3D object for a vehicle: Group { body, turret?, spinners, lights }
export function makeVehicle(type) {
  bodyMat ||= keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, metalness: .15 }));
  lightMat ||= keep(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const m = modelParts(type), g = new THREE.Group(), body = new THREE.Mesh(m.body, bodyMat);
  body.castShadow = true; body.receiveShadow = true; body.name = "body"; g.add(body);
  const spinners = [];
  for (const s of m.spin || []) { const r = new THREE.Mesh(s.geo, bodyMat); r.position.set(s.x, s.y, s.z); r.castShadow = true; r.userData = { axis: s.axis, rate: s.rate }; g.add(r); spinners.push(r); }
  let turret = null;
  if (m.turret) { turret = new THREE.Mesh(m.turret.geo, bodyMat); turret.position.set(m.turret.x, m.turret.y, m.turret.z); turret.castShadow = true; g.add(turret); }
  let lights = null;
  if (m.lights) { lights = new THREE.Mesh(m.lights, lightMat); lights.visible = false; g.add(lights); }
  g.name = "vehicle-" + type;
  g.userData = { type, spinners, turret, lights, seat: m.seat, chase: m.chase, ride: m.ride || null };
  return g;
}

export const VEHICLE_TYPES = Object.keys(BUILD);
