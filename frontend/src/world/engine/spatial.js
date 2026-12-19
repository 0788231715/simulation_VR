// Collision shapes on the ground plane (circles and rotated boxes) in a spatial hash, for "can I stand here?",
// "push me out of that wall" and "is this straight line clear?" queries. Pure JavaScript, no three.js, so it
// runs in Node tests and could run on a server.

export class Colliders {
  constructor(cell = 8) {
    this.cell = cell;
    this.cells = new Map();   // "i,j" -> [shape]
    this.shapes = [];
  }

  _cells(x0, z0, x1, z1, fn) {
    const c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++)
      for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) fn(i + "," + j);
  }

  _insert(s) {
    this.shapes.push(s);
    this._cells(s.x - s.reach, s.z - s.reach, s.x + s.reach, s.z + s.reach, k => {
      const list = this.cells.get(k);
      if (list) list.push(s); else this.cells.set(k, [s]);
    });
    return s;
  }

  // A round obstacle (tree trunk, post, tank)
  circle(x, z, r, tag = "") { return this._insert({ type: "circle", x, z, r, reach: r, tag }); }

  // A box of width w (local x) and depth d (local z) rotated by rot about Y (a wall, a building footprint)
  box(x, z, w, d, rot = 0, tag = "") {
    return this._insert({ type: "box", x, z, hw: w / 2, hd: d / 2, c: Math.cos(rot), s: Math.sin(rot), reach: Math.hypot(w, d) / 2, tag });
  }

  // Take a shape away again (a bridge gap that has been bridged, debris that has been cleared). Returns true if found.
  remove(s) {
    const i = this.shapes.indexOf(s);
    if (i < 0) return false;
    this.shapes.splice(i, 1);
    this._cells(s.x - s.reach, s.z - s.reach, s.x + s.reach, s.z + s.reach, k => {
      const list = this.cells.get(k), j = list ? list.indexOf(s) : -1;
      if (j >= 0) list.splice(j, 1);
    });
    return true;
  }

  // Shapes overlapping a circle at (x, z) of radius r
  query(x, z, r = 0) {
    const out = [], seen = new Set();
    this._cells(x - r, z - r, x + r, z + r, k => {
      for (const s of this.cells.get(k) || []) {
        if (seen.has(s)) continue;
        seen.add(s);
        if (penetration(s, x, z, r)) out.push(s);
      }
    });
    return out;
  }

  blocked(x, z, r = 0.3) { return this.query(x, z, r).length > 0; }

  // Move a circle out of every shape it overlaps (sliding along walls). Returns the corrected position.
  resolve(x, z, r = 0.3, iterations = 4) {
    for (let n = 0; n < iterations; n++) {
      let moved = false;
      for (const s of this.query(x, z, r)) {
        const p = penetration(s, x, z, r);
        if (p) { x += p.nx * p.depth; z += p.nz * p.depth; moved = true; }
      }
      if (!moved) break;
    }
    return { x, z };
  }

  // Is the straight path from a to b clear for a circle of radius r?
  segmentClear(ax, az, bx, bz, r = 0.3) {
    const len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(len / Math.max(0.25, r)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (this.blocked(ax + (bx - ax) * t, az + (bz - az) * t, r)) return false;
    }
    return true;
  }

  get count() { return this.shapes.length; }
}

// How far a circle (x, z, r) is inside shape s, and the direction to push it out; null when not touching.
function penetration(s, x, z, r) {
  if (s.type === "circle") {
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), depth = s.r + r - d;
    if (depth <= 0) return null;
    return d > 1e-6 ? { nx: dx / d, nz: dz / d, depth } : { nx: 1, nz: 0, depth };
  }
  // box: into local coordinates
  const dx = x - s.x, dz = z - s.z;
  const lx = dx * s.c - dz * s.s, lz = dx * s.s + dz * s.c;
  const cx = Math.max(-s.hw, Math.min(s.hw, lx)), cz = Math.max(-s.hd, Math.min(s.hd, lz));
  let ox = lx - cx, oz = lz - cz, d = Math.hypot(ox, oz), depth;
  if (d > 1e-6) {
    depth = r - d;
    if (depth <= 0) return null;
    ox /= d; oz /= d;
  } else {   // centre inside the box: push out through the nearest side
    const px = s.hw - Math.abs(lx), pz = s.hd - Math.abs(lz);
    if (px < pz) { ox = Math.sign(lx) || 1; oz = 0; depth = px + r; } else { ox = 0; oz = Math.sign(lz) || 1; depth = pz + r; }
  }
  // back to world directions
  return { nx: ox * s.c + oz * s.s, nz: -ox * s.s + oz * s.c, depth };
}
