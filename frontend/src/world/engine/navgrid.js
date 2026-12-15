// Navigation grid: the walkable ground of an environment in square cells, with A* path finding and
// line-of-sight smoothing. Deterministic (ties broken by cell index), so the same request gives the same path.
// Pure JavaScript (no three.js).

class Heap {
  constructor() { this.a = []; }
  push(n) { const a = this.a; a.push(n); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (less(a[p], a[i])) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && less(a[l], a[m])) m = l; if (r < a.length && less(a[r], a[m])) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; }
    }
    return top;
  }
  get size() { return this.a.length; }
}
const less = (x, y) => x.f < y.f || (x.f === y.f && x.i < y.i);

export class NavGrid {
  // bounds {x0, z0, x1, z1} in metres; walkable(x, z, i, j) -> bool, evaluated once per cell centre
  constructor({ x0, z0, x1, z1 }, cell, walkable) {
    this.x0 = x0; this.z0 = z0; this.cell = cell;
    this.w = Math.ceil((x1 - x0) / cell); this.h = Math.ceil((z1 - z0) / cell);
    this.grid = new Uint8Array(this.w * this.h);
    let open = 0;
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      const ok = walkable(x0 + (i + .5) * cell, z0 + (j + .5) * cell, i, j) ? 1 : 0;
      this.grid[j * this.w + i] = ok; open += ok;
    }
    this.walkableCells = open;
  }

  cellOf(x, z) { return [Math.floor((x - this.x0) / this.cell), Math.floor((z - this.z0) / this.cell)]; }
  centre(i, j) { return [this.x0 + (i + .5) * this.cell, this.z0 + (j + .5) * this.cell]; }
  inside(i, j) { return i >= 0 && j >= 0 && i < this.w && j < this.h; }
  open(i, j) { return this.inside(i, j) && this.grid[j * this.w + i] === 1; }
  isWalkable(x, z) { const [i, j] = this.cellOf(x, z); return this.open(i, j); }

  // Mark cells blocked or open later (a flooded road, a closed gate)
  setWalkable(x, z, ok) { const [i, j] = this.cellOf(x, z); if (this.inside(i, j)) this.grid[j * this.w + i] = ok ? 1 : 0; }

  // The nearest open cell centre within `radius` cells, searching outward ring by ring
  nearestWalkable(x, z, radius = 6) {
    const [ci, cj] = this.cellOf(x, z);
    for (let r = 0; r <= radius; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      if (this.open(ci + di, cj + dj)) return this.centre(ci + di, cj + dj);
    }
    return null;
  }

  // A* over 8 neighbours without cutting blocked corners. Returns [[x, z], ...] from start to goal, or null.
  path(ax, az, bx, bz, { maxNodes = 40000, smooth = null } = {}) {
    const s = this.nearestWalkable(ax, az), g = this.nearestWalkable(bx, bz);
    if (!s || !g) return null;
    const [si, sj] = this.cellOf(...s), [gi, gj] = this.cellOf(...g), W = this.w;
    const start = sj * W + si, goal = gj * W + gi;
    const gScore = new Map([[start, 0]]), came = new Map(), closed = new Set(), heap = new Heap();
    const hfn = (i, j) => { const dx = Math.abs(i - gi), dy = Math.abs(j - gj); return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy); };
    heap.push({ i: start, f: hfn(si, sj) });
    let expanded = 0;
    while (heap.size) {
      const { i: cur } = heap.pop();
      if (cur === goal) break;
      if (closed.has(cur)) continue;
      closed.add(cur);
      if (++expanded > maxNodes) return null;
      const ci = cur % W, cj = (cur - ci) / W, gc = gScore.get(cur);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (!this.open(ni, nj)) continue;
        if (di && dj && (!this.open(ci + di, cj) || !this.open(ci, cj + dj))) continue;   // no corner cutting
        const n = nj * W + ni, cost = gc + (di && dj ? Math.SQRT2 : 1);
        if (cost < (gScore.get(n) ?? Infinity)) { gScore.set(n, cost); came.set(n, cur); heap.push({ i: n, f: cost + hfn(ni, nj) }); }
      }
    }
    if (!came.has(goal) && start !== goal) return null;
    const cells = [goal];
    while (cells[cells.length - 1] !== start) cells.push(came.get(cells[cells.length - 1]));
    cells.reverse();
    let pts = cells.map(c => this.centre(c % W, Math.floor(c / W)));
    // keep the exact start and goal when they are walkable; otherwise the path starts and ends at the nearest open cell
    if (this.isWalkable(ax, az)) pts[0] = [ax, az];
    if (this.isWalkable(bx, bz)) pts[pts.length - 1] = [bx, bz];
    if (smooth) pts = smoothPath(pts, smooth);
    return pts;
  }
}

// Drop intermediate points while the straight line stays clear (clear(ax, az, bx, bz) -> bool)
export function smoothPath(pts, clear) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !clear(pts[i][0], pts[i][1], pts[j][0], pts[j][1])) j--;
    out.push(pts[j]); i = j;
  }
  return out;
}
