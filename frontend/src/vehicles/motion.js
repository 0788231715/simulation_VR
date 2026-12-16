// Vehicle motion (Part D, stages 3 and 4): the same simple physics for vehicles driven by the AI and by the trainee.
// Plain JavaScript, no three.js, so the Node tests can drive it.
//
// A vehicle state: { type, x, y, z, yaw, speed (forward, m/s), vy, pitch, roll, landed, warn }
//   yaw 0 faces -Z (the trainer's forward); forward vector = (-sin yaw, -cos yaw)
// The world it moves in: { height(x, z), collide(x, z, r) -> { x, z }, water(x, z) -> depth, closed(x, z) -> bool,
//   pace(x, z) -> 0..1 surface factor (mud, sand), limit: radius of the area aircraft may fly in }
import { VEHICLES } from "./catalogue.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const forward = yaw => [-Math.sin(yaw), -Math.cos(yaw)];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function makeState(type, x, z, yaw, world) {
  const y = world.height(x, z);
  return { type, x, y, z, yaw, speed: 0, vy: 0, pitch: 0, roll: 0, bank: 0, landed: true, warn: "", odo: 0, hard: 0 };
}

// ---- ground vehicles (wheels and tracks) ------------------------------------------------------------------------------
// input: { throttle -1..1 (W = 1), steer -1..1 (A = 1, turns left), boost }
export function groundStep(v, input, dt, world) {
  const d = VEHICLES[v.type], tracked = d.motion === "tracked";
  const max = d.speed * (input.boost ? 1 : .65), pace = world.pace ? clamp(world.pace(v.x, v.z), .35, 1) : 1;
  const [fx, fz] = forward(v.yaw);
  // slope along the heading: climbing slows the vehicle, too steep stops it
  const h0 = world.height(v.x, v.z), grade = (world.height(v.x + fx * 2, v.z + fz * 2) - h0) / 2 * Math.sign(v.speed || input.throttle || 1);
  v.warn = "";
  if (input.throttle > 0) {
    if (v.speed < -.3) v.speed = Math.min(0, v.speed + 9 * dt);                         // braking out of reverse
    else v.speed = Math.min(max * pace, v.speed + input.throttle * (tracked ? 2.2 : 3.2) * dt);
  } else if (input.throttle < 0) {
    if (v.speed > .3) v.speed = Math.max(0, v.speed - 9 * dt);                          // brake
    else v.speed = Math.max(-max * .3, v.speed + input.throttle * 2 * dt);              // reverse
  } else v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (1.2 + Math.abs(v.speed) * .15) * dt);   // rolling resistance
  if (v.speed > max * pace) v.speed = Math.max(max * pace, v.speed - 4 * dt);           // off-road: slows to what the ground allows
  v.speed -= grade * 9.8 * .25 * dt * Math.sign(v.speed || 1);                          // gravity on the slope
  if (grade > (d.slope || .5) && Math.abs(v.speed) > 0) { v.speed *= Math.max(0, 1 - 6 * dt); v.warn = "Too steep for this vehicle."; }
  // turning: wheels need speed (bicycle model), tracks can turn on the spot
  const turn = tracked ? input.steer * (Math.abs(v.speed) < 1 ? .7 : .5) : input.steer * clamp(v.speed / (d.length * .55), -1, 1) * .9;
  v.yaw = wrap(v.yaw + turn * dt);
  const [gx, gz] = forward(v.yaw);
  let nx = v.x + gx * v.speed * dt, nz = v.z + gz * v.speed * dt;
  // deep water, closed areas (range danger area) and obstacles
  if (world.water && world.water(nx, nz) > (d.ford || .8)) { v.speed = 0; v.warn = "Water too deep to ford."; nx = v.x; nz = v.z; }
  else if (world.closed && world.closed(nx, nz)) { v.speed = 0; v.warn = "Closed area: vehicles may not enter."; nx = v.x; nz = v.z; }
  if (world.collide) {
    const c = world.collide(nx, nz, d.radius), lost = Math.hypot(c.x - nx, c.z - nz);
    if (lost > .02) { v.speed *= Math.max(0, 1 - 10 * dt); if (lost > .05) v.warn ||= "Blocked by an obstacle."; }
    nx = c.x; nz = c.z;
  }
  v.odo += Math.hypot(nx - v.x, nz - v.z);
  v.x = nx; v.z = nz;
  // sit on the ground: pitch from front and back, roll from left and right
  const L = d.length / 2, W = d.radius * .8, [hx, hz] = forward(v.yaw);
  const hf = world.height(v.x + hx * L, v.z + hz * L), hb = world.height(v.x - hx * L, v.z - hz * L);
  const hl = world.height(v.x - hz * W, v.z + hx * W), hr = world.height(v.x + hz * W, v.z - hx * W);
  v.y = (hf + hb + hl + hr) / 4;
  v.pitch += (Math.atan2(hf - hb, 2 * L) - v.pitch) * Math.min(1, dt * 8);
  v.roll += (Math.atan2(hl - hr, 2 * W) - v.roll) * Math.min(1, dt * 8);
  v.landed = true;
  return v;
}

// ---- aircraft (helicopters, multirotor drones, fixed-wing UAVs) ---------------------------------------------------------
// input: { throttle -1..1 (forward), steer -1..1 (turn left), lift -1..1 (climb), boost }
export const CEILING = { rotor: 300, quad: 120, fixed: 600 };   // metres above the ground
export function airStep(v, input, dt, world) {
  const d = VEHICLES[v.type], m = d.motion, g = world.height(v.x, v.z), agl = v.y - g;
  v.warn = "";
  if (m === "fixed") {
    // cannot hover: speed between the stall margin and a little over cruise; bank to turn
    const target = clamp(d.speed + input.throttle * 10, d.minSpeed, d.speed * 1.3);
    v.speed += clamp(target - v.speed, -3 * dt, 3 * dt);
    v.bank += (input.steer * .5 - v.bank) * Math.min(1, dt * 1.5);
    v.yaw = wrap(v.yaw + 9.8 * Math.tan(v.bank) / Math.max(10, v.speed) * dt);
    let vy = input.lift * d.climb;
    if (agl < 40) { vy = Math.max(vy, d.climb); v.warn = "Terrain: climbing."; }
    v.vy = vy; v.landed = false; v.roll = -v.bank; v.pitch = vy / Math.max(10, v.speed);
  } else {
    // rotorcraft: forward speed follows the stick, turns at a fixed rate, climbs and descends
    const max = d.speed * (input.boost ? 1 : .6);
    if (v.landed && input.lift <= 0) { v.speed = 0; v.vy = 0; v.y = g; v.pitch = v.roll = 0; return v; }
    const target = input.throttle * max * (input.throttle < 0 ? .4 : 1);
    v.speed += clamp(target - v.speed, -(m === "quad" ? 8 : 4) * dt, (m === "quad" ? 8 : 4) * dt);
    if (agl < 1.5 && input.lift <= 0) v.speed *= Math.max(0, 1 - 2 * dt);                // flare near the ground
    v.yaw = wrap(v.yaw + input.steer * (m === "quad" ? 1.6 : .8) * dt);
    v.vy += (input.lift * d.climb - v.vy) * Math.min(1, dt * 2.5);
    v.pitch += (-v.speed / d.speed * .22 - v.pitch) * Math.min(1, dt * 3);                // nose down to fly forward
    v.roll += (-input.steer * Math.min(1, Math.abs(v.speed) / 8) * .25 - v.roll) * Math.min(1, dt * 3);
  }
  const [fx, fz] = forward(v.yaw);
  let nx = v.x + fx * v.speed * dt, nz = v.z + fz * v.speed * dt;
  // the training area's airspace: turn back at its edge
  const lim = world.limit || 700, r = Math.hypot(nx, nz);
  if (r > lim) { nx *= lim / r; nz *= lim / r; v.warn = "Edge of the training airspace."; }
  v.odo += Math.hypot(nx - v.x, nz - v.z);
  v.x = nx; v.z = nz;
  const gn = world.height(v.x, v.z), ceil = gn + (CEILING[m] || 300);
  v.y = Math.min(ceil, v.y + v.vy * dt);
  if (v.y >= ceil) { v.vy = Math.min(0, v.vy); v.warn ||= "Maximum height for this aircraft."; }
  if (m !== "fixed" && v.y <= gn) {                                                         // touchdown
    if (!v.landed && (v.vy < -3 || Math.abs(v.speed) > 6)) v.hard++;
    v.y = gn; v.vy = 0; v.landed = input.lift <= 0; if (v.landed) { v.speed = 0; v.pitch = v.roll = 0; }
    if (world.water && world.water(v.x, v.z) > .3) v.warn = "Over water: do not land here.";
  } else if (m !== "fixed") v.landed = false;
  if (m === "fixed" && v.y < gn + 10) v.y = gn + 10;
  return v;
}

export const step = (v, input, dt, world) => (["rotor", "quad", "fixed"].includes(VEHICLES[v.type].motion) ? airStep : groundStep)(v, input, dt, world);

// ---- AI helpers: inputs that steer towards a point ----------------------------------------------------------------------
// Ground: drive towards (tx, tz) at up to `cruise` m/s; slows for sharp turns and near the end. Returns an input.
export function driveTo(v, tx, tz, cruise, stopAt = 0) {
  const dx = tx - v.x, dz = tz - v.z, dist = Math.hypot(dx, dz);
  const want = Math.atan2(-dx, -dz), err = wrap(want - v.yaw);
  const tracked = VEHICLES[v.type].motion === "tracked";
  const sp = Math.min(cruise, Math.max(0, dist - stopAt) * .6) * Math.max(.25, 1 - Math.abs(err) / 1.4);
  const sharp = tracked && Math.abs(err) > 1;   // tracks pivot first
  return { throttle: sharp ? 0 : clamp((sp - v.speed) * .8, -1, 1), steer: clamp(err * 2, -1, 1), boost: cruise > VEHICLES[v.type].speed * .65, dist };
}
// Aircraft: fly towards (tx, tz) at `alt` metres above the ground; with land: descend and settle at the point.
export function flyTo(v, tx, tz, alt, world, { cruise = null, land = false } = {}) {
  const d = VEHICLES[v.type], dx = tx - v.x, dz = tz - v.z, dist = Math.hypot(dx, dz);
  const want = Math.atan2(-dx, -dz), err = wrap(want - v.yaw), agl = v.y - world.height(v.x, v.z);
  const top = cruise ?? d.speed * .6;
  const sp = Math.min(top, dist * .35) * Math.max(0, 1 - Math.abs(err) / 1.2);
  // look ahead for rising ground so the aircraft climbs before it reaches a ridge
  const [fx, fz] = forward(v.yaw); let ahead = 0;
  for (const k of [20, 50, 90]) ahead = Math.max(ahead, world.height(v.x + fx * k, v.z + fz * k) - world.height(v.x, v.z));
  const targetAgl = land && dist < 6 ? -1 : alt + Math.max(0, ahead);
  // descend more slowly the nearer the ground is (a gentle touchdown, under 3 m/s)
  const lift = Math.max(clamp((targetAgl - agl) * .3, -1, 1), -(.12 + Math.max(0, agl) * .035));
  return { throttle: clamp(sp / (d.speed * .6), -1, 1), steer: clamp(err * 1.5, -1, 1), lift, boost: top > d.speed * .6, dist };
}
