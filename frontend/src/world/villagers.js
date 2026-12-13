// Everyday village life: people walking along the roads, chatting at the trading centre and working in their
// gardens. Spots come from the environment build (always outside the training areas and the range danger area).
// The number of people follows the quality tier.
import * as THREE from "three";
import { loadPeople, makePerson, peopleAvailable } from "../characters/characters.js";
import { quality } from "../render/quality.js";
import { rng } from "./noise.js";

const COUNT = { low: 10, medium: 16, high: 24 };
// Everyday clothing: men in shirts and dark trousers, women in bright wrap colours (shown as long skirts).
const MEN_TOPS = [0xe9e4d8, 0x5b7fa6, 0x7a8a5a, 0xc8b28a, 0x3d4f6e, 0x9a4a3a, 0xd8d2c0];
const MEN_LOWS = [0x2b2b2b, 0x3a3f4a, 0x4b4236, 0x5a5a52, 0x263248];
const WRAPS = [0xd9822b, 0x2e8b57, 0x7b3f99, 0xc0392b, 0xe0b020, 0x1f7a8c, 0xd35d8a, 0x3c6e9e];
const WOMEN_TOPS = [0xf0e6d2, 0xe0b020, 0x2e8b57, 0x7b3f99, 0xd9822b, 0x1f7a8c];

const v = new THREE.Vector3();
let state = null;

function lookFor(rnd, body) {
  const pick = a => a[Math.floor(rnd() * a.length)];
  return body === "female"
    ? { body, shirt: pick(WOMEN_TOPS), trousers: pick(WRAPS), shoes: 0x2a2018, sleeves: rnd() < .5 }
    : { body, shirt: pick(MEN_TOPS), trousers: pick(MEN_LOWS), shoes: 0x1c1712, sleeves: rnd() < .6 };
}

// Adds villagers to the environment group (once per group). Resolves to the number of people placed.
export async function populate(group) {
  const life = group.userData.life, height = group.userData.height;
  if (!life || group.userData.villagers || !peopleAvailable) return 0;
  group.userData.villagers = true;
  const k = await loadPeople();
  const rnd = rng(77), n = COUNT[quality.tier] || COUNT.low, people = [], holder = new THREE.Group();
  holder.name = "villagers"; group.add(holder);
  const routes = [...life.routes], chats = [...life.chats], work = [...life.work];
  const take = a => a.splice(Math.floor(rnd() * a.length), 1)[0];

  for (let i = 0; i < n; i++) {
    const kind = i % 3 === 0 && routes.length ? "walk" : i % 3 === 1 && chats.length ? "chat" : work.length ? "work" : routes.length ? "walk" : null;
    if (!kind) break;
    const body = rnd() < .5 ? "female" : "male", p = makePerson(k, { ...lookFor(rnd, body), height: (body === "male" ? 1.66 : 1.58) + rnd() * .12 });
    const u = { p, kind };
    if (kind === "walk") {
      const [a, b] = take(routes);
      Object.assign(u, { a, b, t: rnd(), dir: rnd() < .5 ? 1 : -1, speed: 1.1 + rnd() * .35, len: Math.hypot(b[0] - a[0], b[1] - a[1]) });
      p.play("Walk_Loop", 0); p.mixer.timeScale = u.speed / 1.25;
    } else if (kind === "chat") {
      const [x, z, rot] = take(chats);
      // a pair facing each other
      p.root.position.set(x, height(x, z), z); p.root.rotation.y = rot + Math.PI / 2;
      p.play(rnd() < .6 ? "Idle_Talking_Loop" : "Idle_Loop", 0);
      if (i + 1 < n) {
        const body2 = rnd() < .5 ? "female" : "male", q = makePerson(k, lookFor(rnd, body2)), x2 = x + Math.cos(rot) * 1.1, z2 = z - Math.sin(rot) * 1.1;
        q.root.position.set(x2, height(x2, z2), z2); q.root.rotation.y = rot - Math.PI / 2; q.play("Idle_Loop", 0);
        q.mixer.update(rnd() * 3); holder.add(q.root); people.push({ p: q, kind: "still" }); i++;
      }
    } else {
      const [x, z, rot] = take(work);
      p.root.position.set(x, height(x, z), z); p.root.rotation.y = rot;
      p.play(rnd() < .6 ? "Fixing_Kneeling" : "PickUp_Table", 0).setLoop(THREE.LoopRepeat, Infinity);   // garden work, repeated
    }
    p.mixer.update(rnd() * 3);
    holder.add(p.root); people.push(u);
  }
  state = { group, holder, people, height };
  return people.length;
}

// Called every frame with the camera position. Only runs while its environment is shown.
export function updateVillagers(dt, eye) {
  if (!state || !state.group.visible) return;
  for (const u of state.people) {
    const p = u.p;
    if (u.kind === "walk") {
      u.t += u.dir * u.speed * dt / u.len;
      if (u.t > 1 || u.t < 0) { u.dir = -u.dir; u.t = Math.min(1, Math.max(0, u.t)); }
      const x = u.a[0] + (u.b[0] - u.a[0]) * u.t, z = u.a[1] + (u.b[1] - u.a[1]) * u.t;
      p.root.position.set(x, state.height(x, z), z);
      p.root.rotation.y = Math.atan2((u.b[0] - u.a[0]) * u.dir, (u.b[1] - u.a[1]) * u.dir);
    }
    p.update(dt, eye);
  }
}

export const villagers = { get count() { return state ? state.people.length : 0; }, get people() { return state ? state.people : []; } };
