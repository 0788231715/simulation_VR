// Building blocks for operation definitions: multi-step task points, pick-up and drop-off, choices, escorts.
// Each returns the task point (or person) so an operation can change it later.

export const need = (v, what) => { if (!v) throw new Error("no suitable place for " + what + " in this environment"); return v; };

// A point that takes `steps` uses of E to finish (dig, build, treat ...). progress(f) is called with 0..1.
export function work(k, { label, x, z, prompt, steps = 1, obj = null, mark = true, color, r = 1.6, needs = null, before = null, progress = null, done = null, stepText = null }) {
  let count = 0;
  const m = mark ? k.mark(x, z, { label, color }) : null;
  const p = k.point({ label, x, z, r, prompt: prompt + (steps > 1 ? " (" + steps + " steps)" : ""), use: () => {
    if (before) { const msg = before(); if (msg) return msg; }
    if (needs && (!k.carry || k.carry.id !== needs.id)) return needs.text || "You need " + needs.label + " first.";
    count++;
    if (needs && needs.consume !== false) k.carry = null;
    progress?.(count / steps);
    if (count < steps) return (stepText ? stepText(count, steps) : "Step " + count + " of " + steps + " done.");
    k.unpoint(p); m?.finish(); if (obj) k.tick(obj);
    return done?.() || label + ": done.";
  } });
  p.mark = m;
  return p;
}

// A stock the trainee takes one item from (if their hands are free). left: how many.
export function stock(k, { label, x, z, item, itemLabel, left = 99, onTake = null, mark = false }) {
  const m = mark ? k.mark(x, z, { label, color: "#9ec8ff" }) : null;
  const p = k.point({ label, x, z, r: 1.8, prompt: "Take " + itemLabel + " (" + left + " left)", use: () => {
    if (k.carry) return "Your hands are full: " + k.carry.label + ".";
    if (left <= 0) return "Nothing left here.";
    left--; k.carry = { id: item, label: itemLabel }; p.prompt = "Take " + itemLabel + " (" + left + " left)"; onTake?.(left);
    return "You took " + itemLabel + ".";
  } });
  p.mark = m; p.left = () => left;
  return p;
}

// A choice at a point: digits 1-n (or the buttons) pick; check(i) returns a message; once = only the first counts.
export function choice(k, { label, x, z, prompt, options, correct = null, obj = null, once = true, mark = true, color, onPick = null, explain = "" }) {
  let picked = null;
  const m = mark ? k.mark(x, z, { label, color }) : null;
  const p = k.point({ label, x, z, r: 1.6, prompt: prompt + " (press 1-" + options.length + ")", choices: options, use: () => prompt + ": " + options.map((o, i) => (i + 1) + " " + o).join(" · "),
    choose: i => {
      if (once && picked !== null) return "Already decided: " + options[picked] + ".";
      picked = i; m?.finish();
      const good = correct === null || (Array.isArray(correct) ? correct.includes(i) : correct === i);
      if (obj && good) k.tick(obj);
      if (!good) k.log(label + ": " + options[i] + " (expected " + (Array.isArray(correct) ? correct.map(c => options[c]).join(" or ") : options[correct]) + ")");
      const extra = onPick?.(i, good);
      if (once) k.unpoint(p);
      return (good ? "Correct. " : "Not the best choice. ") + (explain || "") + (extra ? " " + extra : "");
    } });
  p.mark = m; p.picked = () => picked;
  return p;
}

// A role-player the trainee guides to a destination: E near them makes them follow; near the destination they walk
// the last metres themselves. arrive() runs once there.
export function escort(k, { x, z, name, label = "Resident", dest, destLabel, obj = null, category = "civilian", shirt, arrive = null, ask = "Guide to safety" }) {
  const p = k.person({ x, z, name, label, category, shirt, point: { label: name + " (" + label + ")", r: 1.3, prompt: ask, use: () => {
    if (p.arrived) return name + " is safe.";
    if (p.following) { p.follow(false); return name + " waits here."; }
    p.follow(true); return name + " follows you to " + destLabel + ".";
  } } });
  const m = k.mark(x, z, { label: "", color: "#ff9f43", beacon: false });
  let done = false;
  k.every(() => {
    if (done) return;
    m.move(p.x, p.z);
    if (p.following && Math.hypot(p.x - dest[0], p.z - dest[1]) < 9) { p.go(dest[0] + (k.rnd() - .5) * 4, dest[1] + (k.rnd() - .5) * 4); }
    if (p.arrived && !p.following) { done = true; m.finish(); if (p.point) { k.unpoint(p.point); p.point = null; } if (obj) k.tick(obj); k.log(name + " reached " + destLabel); arrive?.(p); }
  });
  return p;
}

// Arrives when the trainee is within r of (x, z): runs fn once (a checkpoint, a found clue)
export function reach(k, { x, z, r = 4, fn, while: cond = null }) {
  let fired = false;
  k.every(() => { if (!fired && (!cond || cond()) && k.dist(x, z) < r) { fired = true; fn(); } });
}
