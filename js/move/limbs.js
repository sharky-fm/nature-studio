// The branches a gibbon can hold: one list of round limbs, the very one the trees are drawn from, with the questions the
// movement asks of it. Plain data, no DOM, no meshes; runs in node. Nothing is allocated by near(), at() and closest().
//
//   const L = new Limbs([{ id, tree, kind, pts }]);     pts: [x, y, z, r, x, y, z, r, ...] in the world, from the root of the limb to its tip
//   kind   'limb' (may be held, walked on when thick enough) | 'trunk' (climbed, arms round it) | 'vine' (hangs, climbed and swung on)
//   L.at(limb, s, o)            → o { x, y, z, r, tx, ty, tz }   the middle of the limb s metres from its root, its radius, its direction
//   L.closest(limb, x, y, z, o) → o { s, d, x, y, z, r }          the nearest place on one limb; d to its middle
//   L.near(x, y, z, reach, fn)  fn(limb, o)  for every limb with a place within reach; o as closest() gives it, reused
//   L.grown(q, r)               is a ball of radius r at q free of wood? → the limb in the way, or null
const CELL = 1.5,
  key = (i, j, k) => ((i + 2048) * 4096 + (j + 2048)) * 4096 + (k + 2048);
const O = { s: 0.5, d: 0.5, x: 0.5, y: 0.5, z: 0.5, r: 0.5 };

export class Limbs {
  constructor(list) {
    this.list = list;
    this.grid = new Map();
    this.stamp = 0;
    for (const l of list) {
      const n = l.pts.length / 4;
      l.n = n;
      l.seen = 0;
      l.along = new Float64Array(n);
      let far = 0;
      for (let i = 1; i < n; i++) {
        const a = i * 4 - 4,
          b = i * 4;
        l.along[i] =
          l.along[i - 1] + Math.hypot(l.pts[b] - l.pts[a], l.pts[b + 1] - l.pts[a + 1], l.pts[b + 2] - l.pts[a + 2]);
      }
      l.length = l.along[n - 1];
      const at = {};
      for (let s = 0; ; s = Math.min(l.length, s + CELL / 2)) {
        this.at(l, s, at);
        const k = key(Math.floor(at.x / CELL), Math.floor(at.y / CELL), Math.floor(at.z / CELL)),
          c = this.grid.get(k) || this.grid.set(k, []).get(k);
        if (!c.includes(l)) c.push(l);
        far = Math.max(far, at.r);
        if (s >= l.length) break;
      }
      l.thick = far;
    }
  }
  at(l, s, o = {}) {
    s = Math.max(0, Math.min(l.length, s));
    let i = 1;
    while (i < l.n - 1 && l.along[i] < s) i++;
    const a = i * 4 - 4,
      b = i * 4,
      P = l.pts,
      d = l.along[i] - l.along[i - 1] || 1e-9,
      u = (s - l.along[i - 1]) / d;
    o.x = P[a] + (P[b] - P[a]) * u;
    o.y = P[a + 1] + (P[b + 1] - P[a + 1]) * u;
    o.z = P[a + 2] + (P[b + 2] - P[a + 2]) * u;
    o.r = P[a + 3] + (P[b + 3] - P[a + 3]) * u;
    o.tx = (P[b] - P[a]) / d;
    o.ty = (P[b + 1] - P[a + 1]) / d;
    o.tz = (P[b + 2] - P[a + 2]) / d;
    return o;
  }
  closest(l, x, y, z, o = {}) {
    const P = l.pts;
    o.d = Infinity;
    for (let i = 1; i < l.n; i++) {
      const a = i * 4 - 4,
        b = i * 4,
        ux = P[b] - P[a],
        uy = P[b + 1] - P[a + 1],
        uz = P[b + 2] - P[a + 2],
        q = ux * ux + uy * uy + uz * uz || 1e-12,
        u = Math.max(0, Math.min(1, ((x - P[a]) * ux + (y - P[a + 1]) * uy + (z - P[a + 2]) * uz) / q));
      const cx = P[a] + ux * u,
        cy = P[a + 1] + uy * u,
        cz = P[a + 2] + uz * u,
        dx = x - cx,
        dy = y - cy,
        dz = z - cz,
        d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d >= o.d) continue;
      o.d = d;
      o.s = l.along[i - 1] + (l.along[i] - l.along[i - 1]) * u;
      o.x = cx;
      o.y = cy;
      o.z = cz;
      o.r = P[a + 3] + (P[b + 3] - P[a + 3]) * u;
    }
    return o;
  }
  near(x, y, z, reach, fn) {
    const t = ++this.stamp,
      e = reach + CELL / 2,
      f = Math.floor,
      i1 = f((x + e) / CELL),
      j1 = f((y + e) / CELL),
      k1 = f((z + e) / CELL);
    for (let i = f((x - e) / CELL); i <= i1; i++)
      for (let j = f((y - e) / CELL); j <= j1; j++)
        for (let k = f((z - e) / CELL); k <= k1; k++) {
          const c = this.grid.get(key(i, j, k));
          if (!c) continue;
          for (let n = 0; n < c.length; n++) {
            const l = c[n];
            if (l.seen === t) continue;
            l.seen = t;
            this.closest(l, x, y, z, O);
            if (O.d <= reach) fn(l, O);
          }
        }
  }
  grown(q, r) {
    let hit = null;
    this.near(q.x, q.y, q.z, r + 0.6, (l, o) => {
      if (o.d < r + o.r) hit = l;
    });
    return hit;
  }
}
