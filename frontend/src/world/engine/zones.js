// Environmental zones: named areas with a kind (training, danger, no_go, water, settlement, road, shelter ...)
// and properties. Used to place things, to keep people out of danger areas, to report where something happened,
// and (Phase 5) to apply local conditions such as mud or flooding. Pure JavaScript.

function inPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function contains(shape, x, z) {
  switch (shape.type) {
    case "rect": return x >= shape.x0 && x <= shape.x1 && z >= shape.z0 && z <= shape.z1;
    case "circle": return Math.hypot(x - shape.x, z - shape.z) <= shape.r;
    case "poly": return inPoly(x, z, shape.pts);
    default: return false;
  }
}

export function centroid(shape) {
  if (shape.type === "rect") return [(shape.x0 + shape.x1) / 2, (shape.z0 + shape.z1) / 2];
  if (shape.type === "circle") return [shape.x, shape.z];
  const n = shape.pts.length;
  return [shape.pts.reduce((a, p) => a + p[0], 0) / n, shape.pts.reduce((a, p) => a + p[1], 0) / n];
}

export class Zones {
  constructor() { this.list = []; }
  add({ id, kind, label = id, shape, props = {} }) {
    if (!id || !kind || !shape) throw new Error("a zone needs an id, a kind and a shape");
    if (this.list.some(z => z.id === id)) throw new Error(`zone ${id} defined twice`);
    const z = { id, kind, label, shape, props };
    this.list.push(z);
    return z;
  }
  at(x, z) { return this.list.filter(zone => contains(zone.shape, x, z)); }
  has(x, z, kind) { return this.list.some(zone => zone.kind === kind && contains(zone.shape, x, z)); }
  get(id) { return this.list.find(z => z.id === id) || null; }
  byKind(kind) { return this.list.filter(z => z.kind === kind); }
  // A plain description for the dashboard and the map (no functions)
  describe() { return this.list.map(({ id, kind, label, shape, props }) => ({ id, kind, label, shape, props, centre: centroid(shape) })); }
}
