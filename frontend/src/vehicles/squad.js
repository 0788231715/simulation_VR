// The trainee's squad in Explore (Part D, stage 2): four followers who take orders and support each other.
//
// Orders (keys in Explore; also buttons in the order bar):
//   F  follow / hold        follow in formation (wedge in the open, file on paths and roads) or stop and watch
//   G  move to              go to the point the trainee is looking at, by bounding overwatch: one pair moves while
//                           the other pair halts and watches, then they change over
//   B  take cover           each member goes to the far side of the nearest tree, rock, log or wall
//   Y  regroup              all-round defence around the trainee, each member watching a different sector
//   mount / dismount        automatic when the trainee gets into or out of a vehicle that carries soldiers
// Mutual support: when the squad stops, members face different sectors and report them; the medic goes to a
// training casualty nearby and treats it so it can be evacuated; the signaller passes on what the vehicles report.
// These are general movement and teamwork orders for training; nothing here is an attack procedure.
import * as THREE from "three";
import { loadPeople, makePerson, peopleAvailable } from "../characters/characters.js";
import { scene } from "../render/scene.js";
import { disposeTree } from "../render/dispose.js";
import { radio } from "./radio.js";

const MEMBERS = [
  { role: "Second-in-command", short: "2IC", name: "Cpl Doma", body: "male", team: "A" },
  { role: "Medic", short: "Medic", name: "Pte Wema", body: "female", team: "B", medic: true },
  { role: "Signaller", short: "Signaller", name: "Pte Kato", body: "male", team: "B" },
  { role: "Rifleman", short: "Rifleman", name: "Pte Nuru", body: "female", team: "A" },
];
const LOOK = { shirt: 0x4b5a32, trousers: 0x4b5a32, shoes: 0x1a1a1a, sleeves: true, rifle: true };
// formation slots behind the trainee: x to the right, z behind (metres)
const WEDGE = [[-3, 4], [3, 4], [-6, 8], [6, 8]], FILE = [[0, 3], [0, 6], [0, 9], [0, 12]];
const SECTORS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
// compass: north is -Z (up on the map), east +X; a yaw of 0 faces north and the bearing is -yaw
const TAU = Math.PI * 2;
export const sectorName = yaw => SECTORS[Math.round(((-yaw % TAU) + TAU) % TAU / (Math.PI / 4)) % 8];
// a formation slot: sx metres to the right of the trainee and sz behind (right = (-fz, fx))
const slot = (x, z, fx, fz, sx, sz) => [x - fz * sx - fx * sz, z + fx * sx - fz * sz];
const COVER_TAGS = ["tree", "rock", "log", "wall", "building", "tent", "generator", "well", "tank", "vehicle"];

const fwd = yaw => [-Math.sin(yaw), -Math.cos(yaw)];
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

export const squad = {
  members: [],
  order: "follow",          // follow | hold | move | cover | regroup | mount
  formation: "wedge",
  target: null,             // move: { x, z }
  bounding: "A",            // the pair moving during a move order
  env: null, group: null, kit: null,
  casualties: null,         // set by the fleet: list of { x, z, treated, evacuated }
  vehicle: null,            // the vehicle the squad is mounted in

  // Creates the squad behind the trainee (x, z, facing yaw) in the loaded environment
  start(env, x, z, yaw) {
    this.clear();
    this.env = env; this.order = "follow"; this.target = null;
    this.group = new THREE.Group(); this.group.name = "squad"; scene.add(this.group);
    const [fx, fz] = fwd(yaw);
    this.members = MEMBERS.map((d, i) => {
      const [mx, mz] = slot(x, z, fx, fz, ...WEDGE[i]);
      const p = env.collide(mx, mz, .35), g = new THREE.Group();
      const fallback = new THREE.Mesh(new THREE.CapsuleGeometry(.24, 1.1, 2, 6).translate(0, .8, 0), new THREE.MeshStandardMaterial({ color: 0x4b5a32, roughness: .9 }));
      fallback.castShadow = true; g.add(fallback);
      g.position.set(p.x, env.height(p.x, p.z), p.z);
      this.group.add(g);
      return { ...d, id: "squad-" + i, i, g, fallback, p: null, x: p.x, z: p.z, yaw, anim: "", state: "idle", path: null, pi: 0, mounted: false, busy: null, stuck: 0, goal: null };
    });
    if (peopleAvailable) {
      const group = this.group;
      loadPeople().then(k => {
        if (this.group !== group) return;   // restarted meanwhile
        this.kit = k;
        for (const m of this.members) {
          m.p = makePerson(k, { ...LOOK, body: m.body });
          m.fallback.visible = false; m.g.add(m.p.root); m.anim = "";
          m.p.mixer.update(Math.random() * 2);
        }
      }).catch(e => console.warn("TacSim: squad characters not loaded, using simple figures.", e));
    }
    radio.say("2IC", "Squad formed up on you: four, following.");
  },

  clear() {
    if (this.group) { scene.remove(this.group); disposeTree(this.group); }
    this.group = null; this.members = []; this.vehicle = null; this.env = null;
  },

  get active() { return !!this.group && this.members.length > 0; },

  // ---- orders ---------------------------------------------------------------------------------------------------
  // where: { x, z } for "move"; facing: the trainee's yaw (threat direction for cover)
  command(kind, { where = null, facing = 0 } = {}) {
    if (!this.active) return "";
    if (this.vehicle && kind !== "dismount") return this.report("2IC", "We are mounted. Get out of the vehicle first.");
    this.facing = facing;
    for (const m of this.members) { m.path = null; m.goal = null; m.stuck = 0; m.reportIn = 0; m.reported = true; if (m.busy && kind !== "follow" && kind !== "hold") m.busy = null; }
    if (kind === "toggle") kind = this.order === "follow" ? "hold" : "follow";
    this.order = kind;
    if (kind === "follow") return this.report("2IC", "Following you, " + this.formation + ".");
    if (kind === "hold") { this.assignSectors(); return this.report("2IC", "Holding here, watching all round."); }
    if (kind === "regroup") { this.assignSectors(); return this.report("2IC", "Regrouping on you, all-round defence."); }
    if (kind === "move" && where) {
      this.target = where; this.bounding = "A";
      return this.report("2IC", "Moving " + Math.round(Math.hypot(where.x - this.centre()[0], where.z - this.centre()[1])) + " m by bounds: team A moves, team B watches.");
    }
    if (kind === "cover") { this.findCover(facing); return this.report("2IC", "Taking cover."); }
    return "";
  },
  report(from, text) { radio.say(from, text); return text; },

  centre() {
    const ms = this.members.filter(m => !m.mounted);
    if (!ms.length) return [0, 0];
    return [ms.reduce((a, m) => a + m.x, 0) / ms.length, ms.reduce((a, m) => a + m.z, 0) / ms.length];
  },

  // Each member watches a different direction (sectors of observation), starting from where the trainee faces
  assignSectors() { this.members.forEach((m, i) => { m.sector = (this.facing || 0) + i * Math.PI / 2; m.reported = false; }); },

  findCover(facing) {
    const env = this.env, [tx, tz] = fwd(facing);
    const used = [];
    for (const m of this.members) {
      if (m.mounted) continue;
      const near = env.colliders.query(m.x, m.z, 18).filter(s => COVER_TAGS.includes(s.tag) && !used.some(u => u === s))
        .sort((a, b) => Math.hypot(a.x - m.x, a.z - m.z) - Math.hypot(b.x - m.x, b.z - m.z));
      const s = near[0];
      if (s) { used.push(s); const r = (s.reach || .5) + .7; m.goal = { x: s.x - tx * r, z: s.z - tz * r, crouch: true }; }
      else m.goal = { x: m.x, z: m.z, crouch: true };   // no cover nearby: get down where you are
      m.sector = facing;
    }
  },

  // The trainee got into a vehicle that carries soldiers: everyone within 80 m boards it
  mount(v) {
    if (!this.active || this.vehicle) return 0;
    const near = this.members.filter(m => Math.hypot(m.x - v.x, m.z - v.z) < 80);
    if (!near.length) { radio.say("2IC", "Too far away to board: we will hold here."); this.order = "hold"; return 0; }
    this.vehicle = v; this.order = "mount";
    for (const m of near) { m.goal = { x: v.x, z: v.z, board: true }; m.path = null; }
    for (const m of this.members) if (!near.includes(m)) m.left = true;
    radio.say("2IC", "Mounting up: " + near.length + " boarding the " + v.def.name.toLowerCase() + ".");
    return near.length;
  },
  // Everyone aboard gets out behind the vehicle (or round `at` = { x, z, yaw }) and takes up all-round defence
  dismount(v, at = null) {
    if (!this.vehicle) return 0;
    const o = at || { x: v.x, z: v.z, yaw: v.yaw };
    const [fx, fz] = fwd(o.yaw), back = at ? 2 : v.def.length / 2 + 2;
    let n = 0;
    this.members.forEach((m, i) => {
      if (!m.mounted && m.goal?.board) m.goal = null;
      if (!m.mounted) return;
      const side = (i % 2 ? 1 : -1) * (1 + Math.floor(i / 2) * 1.5), x = o.x - fx * back + fz * side, z = o.z - fz * back - fx * side;
      const p = this.env.collide(x, z, .35);
      m.x = p.x; m.z = p.z; m.mounted = false; m.g.visible = true; m.g.rotation.set(0, m.yaw + Math.PI, 0); m.anim = ""; n++;
    });
    this.vehicle = null; this.order = "regroup"; this.facing = o.yaw; this.assignSectors();
    if (n) radio.say("2IC", "Dismounted: " + n + " out, all-round defence.");
    return n;
  },
  get aboard() { return this.members.filter(m => m.mounted).length; },

  // ---- every frame ------------------------------------------------------------------------------------------------
  // trainee: { x, z, yaw, onPath }, eye: camera position (for animation detail)
  update(dt, trainee, eye) {
    if (!this.active) return;
    const env = this.env;
    this.formation = trainee.onPath ? "file" : "wedge";
    const [fx, fz] = fwd(trainee.yaw), slots = this.formation === "file" ? FILE : WEDGE;
    this.supportMedic(dt);
    // bounding overwatch: the moving pair has arrived (or is stuck) -> change over; both near the target -> hold
    if (this.order === "move" && this.target) {
      const moving = this.members.filter(m => m.team === this.bounding && !m.mounted);
      const done = moving.every(m => !m.goal || Math.hypot(m.goal.x - m.x, m.goal.z - m.z) < 1.2 || m.stuck > 3);
      const all = this.members.every(m => m.mounted || Math.hypot(this.target.x - m.x, this.target.z - m.z) < 6);
      if (all) { this.order = "hold"; this.facing = trainee.yaw; this.assignSectors(); radio.say("2IC", "At the point. Holding, all round."); }
      else if (done) {
        if (moving.some(m => m.goal)) { this.bounding = this.bounding === "A" ? "B" : "A"; radio.say(this.bounding === "A" ? "2IC" : "Medic", "Team " + this.bounding + " moving, team " + (this.bounding === "A" ? "B" : "A") + " watching."); }
        for (const m of this.members.filter(m => m.team === this.bounding && !m.mounted)) {
          const dx = this.target.x - m.x, dz = this.target.z - m.z, d = Math.hypot(dx, dz), k = Math.min(1, 15 / Math.max(1, d)), off = m.i % 2 ? 2 : -2;
          m.goal = { x: m.x + dx * k + (d < 15 ? off : 0), z: m.z + dz * k, run: true }; m.path = null; m.stuck = 0;
        }
        for (const m of this.members.filter(m => m.team !== this.bounding)) { m.goal = null; m.sector = Math.atan2(-(this.target.x - m.x), -(this.target.z - m.z)); }
      }
    }
    for (const m of this.members) {
      if (m.mounted) { this.ride(m, dt, eye); continue; }
      let goal = m.goal, crouch = !!(goal && goal.crouch);
      if (m.busy) { goal = m.busy.goal; }
      else if (this.order === "follow" && !m.left) {
        const [gx, gz] = slot(trainee.x, trainee.z, fx, fz, ...slots[m.i]);
        goal = { x: gx, z: gz, follow: true };
      } else if (this.order === "regroup") {
        const a = (this.facing || 0) + m.i * Math.PI / 2, r = 4;
        goal = { x: trainee.x + -Math.sin(a) * r, z: trainee.z + -Math.cos(a) * r, crouch: true };
      } else if (this.order === "hold" && !goal) crouch = true;
      if (this.order === "move" && m.team !== this.bounding && !goal) crouch = true;
      this.moveMember(m, goal, dt, trainee);
      if (m.state === "idle" && (this.order === "hold" || this.order === "regroup" || this.order === "cover" || (this.order === "move" && m.team !== this.bounding))) {
        if (m.sector !== undefined) m.yaw = turn(m.yaw, m.sector, 3 * dt);
        if (!m.reported && (this.order === "hold" || this.order === "regroup") && m.sector !== undefined) { m.reported = true; m.reportIn = 1.5 + m.i * 1.2; }
      }
      if (m.reportIn > 0 && (m.reportIn -= dt) <= 0) radio.say(m.short, "Watching " + sectorName(m.sector) + ". Nothing seen.");
      m.g.position.set(m.x, env.height(m.x, m.z), m.z); m.g.rotation.y = m.yaw + Math.PI;   // the people face +Z
      this.animate(m, crouch);
      if (m.p) m.p.update(dt, eye);
    }
  },

  // A soldier riding along: seen on the vehicle's seat for them (sitting, or standing in a hatch), else out of sight inside
  ride(m, dt, eye) {
    const v = this.vehicle, o = v && v.obj, seat = o && o.userData.ride && o.userData.ride[m.seat];
    m.g.visible = !!(seat && o.visible);
    if (!m.g.visible) return;
    o.updateMatrixWorld();
    m.g.position.copy(o.localToWorld(_p.set(seat[0], seat[1], seat[2])));
    m.g.quaternion.copy(o.quaternion).multiply(_q.setFromAxisAngle(UP, seat[3]));
    m.x = m.g.position.x; m.z = m.g.position.z; m.state = "idle";
    if (m.p) {
      const want = seat[4] === "sit" ? "sit" : "hatch";
      if (m.anim !== want) { m.anim = want; if (want === "sit") m.p.play("Sitting_Idle_Loop", .3); else m.p.playSplit("Pistol_Idle_Loop", "Idle_Loop", .3); }
      m.p.update(dt, eye);
    }
  },

  moveMember(m, goal, dt, trainee) {
    const env = this.env;
    if (!goal) { m.state = "idle"; return; }
    let tx = goal.x, tz = goal.z;
    // a planned path when the straight line is blocked (stuck) or the goal is far
    if (m.path && m.pi < m.path.length) { [tx, tz] = m.path[m.pi]; if (Math.hypot(tx - m.x, tz - m.z) < .8) { m.pi++; if (m.pi < m.path.length) [tx, tz] = m.path[m.pi]; else { tx = goal.x; tz = goal.z; } } }
    const dx = tx - m.x, dz = tz - m.z, d = Math.hypot(dx, dz), stop = goal.follow ? 1.2 : .5;
    const far = Math.hypot(goal.x - m.x, goal.z - m.z);
    if (goal.board && this.vehicle && far < this.vehicle.def.radius + 2.5) { m.seat = this.aboard; m.mounted = true; m.g.visible = false; m.goal = null; m.state = "idle"; if (this.aboard === this.members.filter(x => !x.left).length) radio.say("2IC", "All aboard."); return; }
    if (far < stop) { m.state = "idle"; if (goal === m.goal && !goal.crouch && !goal.board && !m.busy) m.goal = null; return; }
    const run = goal.run || goal.board || far > 6 || (m.busy && far > 2);
    const speed = (run ? 3.3 : 1.5) * Math.min(1, d / .6);
    const k = Math.min(speed * dt, d) / Math.max(d, 1e-6);
    let nx = m.x + dx * k, nz = m.z + dz * k;
    // keep apart from the trainee and from each other
    const pd = Math.hypot(nx - trainee.x, nz - trainee.z); if (pd < 1 && !goal.board) { nx += (nx - trainee.x) / Math.max(pd, .1) * .05; nz += (nz - trainee.z) / Math.max(pd, .1) * .05; }
    for (const o of this.members) if (o !== m && !o.mounted) { const od = Math.hypot(nx - o.x, nz - o.z); if (od < .8 && od > 0) { nx += (nx - o.x) / od * .04; nz += (nz - o.z) / od * .04; } }
    const c = env.collide(nx, nz, .32), wet = env.waterDepth(c.x, c.z) > .9;
    const moved = wet ? 0 : Math.hypot(c.x - m.x, c.z - m.z);
    if (!wet) { m.x = c.x; m.z = c.z; }
    m.stuck = moved < speed * dt * .3 ? m.stuck + dt : Math.max(0, m.stuck - dt);
    if (m.stuck > 1.2 && !m.path && far > 3) {   // blocked: plan around the obstacle on the navigation grid
      const p = env.findPath(m.x, m.z, goal.x, goal.z);
      m.path = p && p.length > 1 ? p : null; m.pi = 0; m.stuck = m.path ? 0 : m.stuck;
    }
    if (m.stuck > 6) { m.state = "idle"; if (goal === m.goal) m.goal = null; m.stuck = 0; m.path = null; return; }   // give up
    m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), 6 * dt);
    m.state = run ? "run" : "walk";
  },

  animate(m, crouch) {
    if (!m.p) return;
    const want = m.busy?.treating ? "kneel" : m.state === "idle" ? (crouch ? "crouch" : "idle") : m.state === "run" ? "run" : crouch ? "crouchwalk" : "walk";
    if (want === m.anim) return;
    m.anim = want;
    if (want === "kneel") m.p.play("Fixing_Kneeling", .3).setLoop(THREE.LoopRepeat, Infinity);
    else if (want === "crouch") m.p.play("Crouch_Idle_Loop", .3);
    else if (want === "crouchwalk") m.p.play("Crouch_Fwd_Loop", .3);
    else m.p.playSplit("Pistol_Idle_Loop", want === "run" ? "Jog_Fwd_Loop" : want === "walk" ? "Walk_Loop" : "Idle_Loop", .3);
  },

  // The medic treats a training casualty within 50 m (not while mounted); others keep watching
  supportMedic(dt) {
    const medic = this.members.find(m => m.medic);
    if (!medic || medic.mounted || !this.casualties) return;
    if (medic.busy) {
      const c = medic.busy.cas;
      if (c.evacuated) { medic.busy = null; return; }
      if (Math.hypot(c.x - medic.x, c.z - medic.z) < 1.6) {
        medic.busy.treating = true; medic.busy.t -= dt; medic.yaw = turn(medic.yaw, Math.atan2(-(c.x - medic.x), -(c.z - medic.z)), 4 * dt);
        if (medic.busy.t <= 0) { c.treated = true; medic.busy = null; radio.say("Medic", "Casualty treated and ready for evacuation. Requesting casualty evacuation."); }
      }
      return;
    }
    if (this.order === "mount") return;
    const c = this.casualties.find(c => !c.treated && !c.evacuated && Math.hypot(c.x - medic.x, c.z - medic.z) < 50);
    if (c) { medic.busy = { cas: c, t: 10, goal: { x: c.x + 1, z: c.z, run: true } }; medic.path = null; radio.say("Medic", "Casualty " + Math.round(Math.hypot(c.x - medic.x, c.z - medic.z)) + " m away: going to treat. Cover me."); }
  },

  describe() {
    return { order: this.order, formation: this.formation, aboard: this.aboard, members: this.members.map(m => ({ id: m.id, role: m.role, name: m.name, x: +m.x.toFixed(1), z: +m.z.toFixed(1), state: m.state, mounted: m.mounted, seen: m.mounted ? m.g.visible : null, busy: !!m.busy })) };
  },
};

function turn(a, b, k) { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + Math.max(-k, Math.min(k, d)); }
