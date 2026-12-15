// Reusable road and pathway networks (Phase 3). A network is a list of roads, each a polyline with a width and a
// surface ("murram", "asphalt", "sand", "path", "gravel"). Environments use one network for:
//   dist(x, z)          distance to the nearest road edge (negative = on the road)
//   at(x, z)            the road under a point (its surface, width, id), or null
//   cut(h, x, z)        terrain height with the road bed cut slightly into the ground (terrain-aware placement)
//   drawMask(...)       paint the roads into a terrain detail mask (canvas)
//   ribbons(...)        road meshes draped on the terrain (for paved surfaces the splat cannot draw sharply)
//   routes(...)         walking routes along road edges (for people and vehicles)
//   connections()       junctions where roads meet (pathway connections, for navigation and maps)
// The geometry helpers need three.js; dist/at/cut/routes/connections are plain JavaScript (Node tests).

export function segDist(px, pz, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

export class RoadNetwork {
  // roads: [{ id?, width, surface?, pts: [[x, z], ...] }] or the older [width, pts] pairs (surface = fallback)
  constructor(roads, { surface = "murram", cell = 40 } = {}) {
    this.roads = roads.map((r, i) => Array.isArray(r) ? { id: "road-" + i, width: r[0], surface, pts: r[1] } : { id: r.id || "road-" + i, surface, ...r });
    // spatial index of segments, so dist() stays cheap with many roads
    this.cell = cell; this.index = new Map();
    this.roads.forEach((r, ri) => {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], pad = r.width / 2 + 2;
        const seg = { ri, a: r.pts[i], b: r.pts[i + 1], w: r.width };
        for (let gx = Math.floor((Math.min(ax, bx) - pad) / cell); gx <= Math.floor((Math.max(ax, bx) + pad) / cell); gx++)
          for (let gz = Math.floor((Math.min(az, bz) - pad) / cell); gz <= Math.floor((Math.max(az, bz) + pad) / cell); gz++) {
            const k = gx + "," + gz, l = this.index.get(k); if (l) l.push(seg); else this.index.set(k, [seg]);
          }
      }
    });
    this.all = this.roads.flatMap((r, ri) => r.pts.slice(0, -1).map((p, i) => ({ ri, a: p, b: r.pts[i + 1], w: r.width })));
  }

  // Nearest road edge distance and the road it belongs to. Far from every indexed cell: exact search over all.
  nearest(x, z) {
    const segs = this.index.get(Math.floor(x / this.cell) + "," + Math.floor(z / this.cell)) || this.all;
    let best = 1e9, road = null;
    for (const s of segs) { const d = segDist(x, z, s.a, s.b) - s.w / 2; if (d < best) { best = d; road = s.ri; } }
    if (segs !== this.all && best > 2) for (const s of this.all) { const d = segDist(x, z, s.a, s.b) - s.w / 2; if (d < best) { best = d; road = s.ri; } }
    return { d: best, road: road === null ? null : this.roads[road] };
  }
  dist(x, z) { return this.nearest(x, z).d; }
  at(x, z) { const n = this.nearest(x, z); return n.d < 0 ? n.road : null; }

  // Height with the road bed lowered by `depth` metres where the road runs (smooth shoulders)
  cut(h, x, z, depth = .25, smooth) {
    const rd = this.dist(x, z);
    return rd < 3 ? h - depth * (1 - smooth(-1, 3, rd)) : h;
  }

  // Paint roads into a 2D canvas context; X(x), Z(z) map metres to pixels, k = pixels per metre
  drawMask(ctx, X, Z, k, style = () => "rgb(255,0,0)") {
    ctx.lineCap = ctx.lineJoin = "round";
    for (const r of this.roads) {
      ctx.strokeStyle = style(r); ctx.lineWidth = r.width * k;
      ctx.beginPath(); r.pts.forEach(([px, pz], i) => i ? ctx.lineTo(X(px), Z(pz)) : ctx.moveTo(X(px), Z(pz))); ctx.stroke();
    }
  }

  // Walking routes [[a, b], ...] along each road edge, kept where ok(x, z) holds along the whole segment
  routes(ok = () => true, { maxFromCentre = 1e9, minLen = 20, edge = .7 } = {}) {
    const out = [];
    for (const r of this.roads) for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
      if (Math.hypot((ax + bx) / 2, (az + bz) / 2) > maxFromCentre || len < minLen) continue;
      for (const side of [-1, 1]) {
        const off = Math.max(.5, r.width / 2 - edge) * side, a = [ax + nx * off, az + nz * off], c = [bx + nx * off, bz + nz * off];
        let good = true; for (let t = 0; t <= 1; t += .05) good = good && ok(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t);
        if (good) out.push([a, c]);
      }
    }
    return out;
  }

  // Points where two roads meet (an end or a vertex of one lying on another): pathway connections
  connections(tol = .5) {
    const out = [];
    this.roads.forEach((r, ri) => r.pts.forEach(([x, z]) => {
      for (let rj = 0; rj < this.roads.length; rj++) {
        if (rj === ri) continue;
        const o = this.roads[rj];
        for (let i = 0; i < o.pts.length - 1; i++) if (segDist(x, z, o.pts[i], o.pts[i + 1]) < tol) {
          if (!out.some(c => Math.hypot(c.x - x, c.z - z) < 1)) out.push({ x, z, roads: [r.id, o.id] });
          return;
        }
      }
    }));
    return out;
  }

  describe() { return this.roads.map(({ id, width, surface, pts }) => ({ id, width, surface, pts })); }
}

// Road meshes draped on the terrain: one merged mesh per surface material. step: metres between cross-sections.
// THREE and mergeGeometries are passed in so this file stays importable from Node tests.
export function roadRibbons(THREE, mergeGeometries, network, height, mats, { lift = .06, step = 2, only = null } = {}) {
  const per = {};
  for (const r of network.roads) {
    if (only && !only.includes(r.surface)) continue;
    const mat = mats[r.surface]; if (!mat) continue;
    const pos = [], uv = [], idx = []; let along = 0;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / step));
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let s = (i ? 1 : 0); s <= n; s++) {
        const t = s / n, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
        for (const side of [-1, 1]) {
          const x = cx + nx * side * r.width / 2, z = cz + nz * side * r.width / 2;
          pos.push(x, Math.max(height(x, z), height(cx, cz)) + lift, z); uv.push(side < 0 ? 0 : r.width, along + len * t);
        }
      }
      along += len;
    }
    for (let k = 0; k + 3 < pos.length / 3; k += 2) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    (per[r.surface] ||= []).push(g);
  }
  const grp = new THREE.Group(); grp.name = "roads";
  for (const [surface, gs] of Object.entries(per)) {
    const m = new THREE.Mesh(mergeGeometries(gs), mats[surface]);
    m.receiveShadow = true; m.name = "road-" + surface; grp.add(m);
  }
  return grp;
}
