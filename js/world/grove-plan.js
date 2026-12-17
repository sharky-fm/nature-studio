// The grove's trees, as plain numbers: where every trunk, limb and vine of the gibbon's trees runs. No three.js, no DOM, the
// same every time for the same seed. js/world/grove.js draws and places it; js/move/limbs.js holds it.
//
// How it grows. Trees stand where there is room, the giants first. Every tree sends limbs out in storeys, as old open-grown
// trees do: each limb leaves the trunk rising, levels off at the height of its storey and then looks for light, that is for
// the place in its storey where the least wood is (a map of 0.4 m squares per storey, `cover`), steering a little at every
// step. Over or under what is already there it goes with CLEAR metres between. Then side limbs grow from the limbs into what is
// still empty. Here and there a storey is left open on purpose (`want`): those are the gaps he flies over.
// Nothing is put down as a hold; tests/grove.test.mjs measures afterwards how well one can travel.
//
//   planGrove({ seed, groundAt, bounds, blocked(x, z, r), at: { x, z } }) → { trees, limbs, roots, start, starts, perch, at, radius, storeys }
//     trees   [{ id, kind: 'giant' | 'tree' | 'lean' | 'fallen', x, y, z, r, H, species, hue, off }]
//     limbs   [{ id, tree, kind: 'limb' | 'trunk' | 'vine', storey, parent, pts: [x, y, z, r, ...] }]   for new Limbs(...)
//             storey: 0 .. 4 or -1 (trunks, vines), 9 the top of the crown; parent: the id it grows from; `s0` metres along the parent
//             a leaning or fallen trunk is a 'limb' (it is walked on), every standing trunk a 'trunk'
//     roots   [{ tree, yaw, length, height, thick }]   buttresses, for the drawing only
//     start   on the ground, facing a way up and most of the grove (starts: the best 16, the best first; `first` in the question says which of them); perch: standing on a thick limb, facing a long way ahead. { x, y, z, yaw }
export const CLEAR = 0.27; // m of air between limbs (surface to surface)
export const STOREYS = [
  { h: 4.15, wave: 0.45, off: 0.2 },
  { h: 7.4, wave: 0.8, off: 0.24 },
  { h: 11.6, wave: 1.0, off: 0.26 },
  { h: 15.9, wave: 1.0, off: 0.3 },
  { h: 20.2, wave: 1.0, off: 0.3 },
];
const STEP = 0.32,
  CELL = 0.4,
  KERNEL = 1.5,
  TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t,
  smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
const wrap = (a) => a - TAU * Math.round(a / TAU);
export function rng(seed) {
  let s = (seed * 2654435761) >>> 0;
  const f = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.sign = () => (f() < 0.5 ? -1 : 1);
  return f;
}
// smooth noise over the ground, about -1 .. 1, period about `size` metres
export function noise2(R, size) {
  const w = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI + R() * 0.5,
      k = TAU / (size * R.range(0.75, 1.35));
    return [Math.cos(a) * k, Math.sin(a) * k, R() * TAU];
  });
  return (x, z) => {
    let v = 0;
    for (const q of w) v += Math.sin(q[0] * x + q[1] * z + q[2]);
    return v / 3.2;
  };
}

// every limb that is there, in 1 m cubes of segments: what is near a place
export class Wood {
  constructor() {
    this.cells = new Map();
    this.seg = [];
  }
  key(i, j, k) {
    return ((i + 512) * 1024 + j + 64) * 1024 + k + 512;
  }
  add(l, from = 1) {
    const P = l.pts;
    for (let i = Math.max(1, from); i < P.length / 4; i++) {
      const a = i * 4 - 4,
        b = i * 4,
        r = Math.max(P[a + 3], P[b + 3]),
        s = { l, i, ax: P[a], ay: P[a + 1], az: P[a + 2], bx: P[b], by: P[b + 1], bz: P[b + 2], r, m: 0 },
        f = Math.floor;
      for (let x = f(Math.min(s.ax, s.bx) - r); x <= f(Math.max(s.ax, s.bx) + r); x++)
        for (let y = f(Math.min(s.ay, s.by) - r); y <= f(Math.max(s.ay, s.by) + r); y++)
          for (let z = f(Math.min(s.az, s.bz) - r); z <= f(Math.max(s.az, s.bz) + r); z++) {
            const k = this.key(x, y, z);
            (this.cells.get(k) || this.cells.set(k, []).get(k)).push(s);
          }
    }
  }
  drop(l) {
    for (const [k, c] of this.cells) {
      const n = c.filter((s) => s.l !== l);
      if (n.length < c.length) this.cells.set(k, n);
    }
  }
  near(x, y, z, reach, out, skip) {
    out.length = 0;
    const m = (this.mark = (this.mark || 0) + 1),
      f = Math.floor;
    for (let i = f(x - reach); i <= f(x + reach); i++)
      for (let j = f(y - reach); j <= f(y + reach); j++)
        for (let k = f(z - reach); k <= f(z + reach); k++) {
          const c = this.cells.get(this.key(i, j, k));
          if (c)
            for (const s of c)
              if (s.m !== m) {
                s.m = m;
                if (!skip || !skip(s)) out.push(s);
              }
        }
    return out;
  }
}
// distance from a point to the middle of a segment, less its radius
export function gap(s, x, y, z) {
  const ux = s.bx - s.ax,
    uy = s.by - s.ay,
    uz = s.bz - s.az,
    q = ux * ux + uy * uy + uz * uz || 1e-9,
    t = clamp(((x - s.ax) * ux + (y - s.ay) * uy + (z - s.az) * uz) / q, 0, 1),
    dx = x - s.ax - ux * t,
    dy = y - s.ay - uy * t,
    dz = z - s.az - uz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - s.r;
}
export function placeOn(P, s) {
  let i = 1,
    at = 0;
  for (; i < P.length / 4; i++) {
    const a = i * 4 - 4,
      d = Math.hypot(P[a + 4] - P[a], P[a + 5] - P[a + 1], P[a + 6] - P[a + 2]);
    if (at + d >= s || i === P.length / 4 - 1) {
      const u = clamp((s - at) / (d || 1e-9), 0, 1);
      return {
        x: mix(P[a], P[a + 4], u),
        y: mix(P[a + 1], P[a + 5], u),
        z: mix(P[a + 2], P[a + 6], u),
        r: mix(P[a + 3], P[a + 7], u),
        tx: (P[a + 4] - P[a]) / d,
        ty: (P[a + 5] - P[a + 1]) / d,
        tz: (P[a + 6] - P[a + 2]) / d,
      };
    }
    at += d;
  }
  return null;
}
// how high the ridge of a buttress still is (1 at the trunk) where the share u of its length is behind: a hollow bow. For the drawing and for js/move/gibbon-roots.js
export const ridge = (u) => {
  const v = Math.max(0, 1 - u);
  return 0.5 * v ** 2.1 + 0.45 * v ** 4.5;
};
export const lengthOf = (P) => {
  let L = 0;
  for (let i = 4; i < P.length; i += 4) L += Math.hypot(P[i] - P[i - 4], P[i + 1] - P[i - 3], P[i + 2] - P[i - 2]);
  return L;
};

export function planGrove(o) {
  const g = growGrove(o);
  let r;
  do r = g.next();
  while (!r.done);
  return r.value;
}
// the same in small steps, for the app: for (...) { const r = g.next(); if (r.done) plan = r.value; }
export function* growGrove({
  seed = 1,
  groundAt,
  bounds = null,
  blocked = () => false,
  at = { x: 0, z: 0 },
  radius = 22.5,
  first = 0,
}) {
  const R = rng(seed * 101 + 7),
    wood = new Wood(),
    trees = [],
    limbs = [],
    roots = [],
    N = Math.ceil(((radius + 4) * 2) / CELL),
    X0 = at.x - (N * CELL) / 2,
    Z0 = at.z - (N * CELL) / 2;
  const edge = noise2(R, 17),
    inGrove = (x, z) => {
      const d = Math.hypot(x - at.x, z - at.z) + edge(x, z) * 1.8;
      return (
        smooth(radius + 0.5, radius - 2, d) *
        (bounds && (x < bounds.x0 + 3 || x > bounds.x1 - 3 || z < bounds.z0 + 3 || z > bounds.z1 - 3) ? 0 : 1)
      );
    };

  // ---- the ground the storeys follow: without holes (a creek counts as its banks), without steps, never steep
  const M = 2.5,
    gn = Math.ceil(((radius + 8) * 2) / M) + 1,
    g0x = at.x - ((gn - 1) * M) / 2,
    g0z = at.z - ((gn - 1) * M) / 2;
  let base = new Float64Array(gn * gn);
  const dry = [];
  for (let j = 0; j < gn; j++)
    for (let i = 0; i < gn; i++) {
      const x = g0x + i * M,
        z = g0z + j * M,
        y = (base[j * gn + i] = groundAt(x, z));
      if (!blocked(x, z, 0.2) && Math.hypot(x - at.x, z - at.z) < radius) dry.push(y);
    }
  dry.sort((a, b) => a - b);
  const lo = dry[Math.floor(dry.length * 0.4)] ?? groundAt(at.x, at.z),
    hi = lo + 4;
  for (let i = 0; i < base.length; i++) base[i] = clamp(base[i], lo, hi);
  for (let pass = 0; pass < 9; pass++) {
    const b = base.slice();
    for (let j = 0; j < gn; j++)
      for (let i = 0; i < gn; i++) {
        let s = 0,
          n = 0;
        for (let a = -1; a <= 1; a++)
          for (let c = -1; c <= 1; c++) {
            const ii = i + a,
              jj = j + c;
            if (ii < 0 || jj < 0 || ii >= gn || jj >= gn) continue;
            s += b[jj * gn + ii];
            n++;
          }
        base[j * gn + i] = s / n;
      }
  }
  const floor = (x, z) => {
    const u = clamp((x - g0x) / M, 0, gn - 1.001),
      v = clamp((z - g0z) / M, 0, gn - 1.001),
      i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j,
      k = j * gn + i;
    return mix(mix(base[k], base[k + 1], a), mix(base[k + gn], base[k + gn + 1], a), b);
  };
  const waves = STOREYS.map(() => noise2(R, 24)),
    level = (s, x, z) => floor(x, z) + STOREYS[s].h + STOREYS[s].wave * waves[s](x, z);

  // ---- where the trees stand: giants far apart on a loose ring, the others between them
  const place = (kind, gap0, r0, r1, tries, n) => {
    for (let k = 0; k < tries && n > 0; k++) {
      const a = R() * TAU,
        d = Math.sqrt(R.range(r0 * r0, r1 * r1)),
        x = at.x + Math.cos(a) * d,
        z = at.z + Math.sin(a) * d;
      if (blocked(x, z, kind === 'giant' ? 2 : 1) || inGrove(x, z) < 0.6) continue;
      const g = gap0 * mix(1, 0.72, k / tries);
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < g * (t.kind === 'giant' && kind === 'giant' ? 1 : 0.85)))
        continue;
      const giant = kind === 'giant',
        H = giant ? R.range(25, 32) : R.range(13, 21),
        r = giant ? R.range(0.46, 0.78) : H * R.range(0.0105, 0.0135);
      trees.push({
        id: 'g' + trees.length,
        kind,
        x,
        y: groundAt(x, z),
        z,
        r,
        H,
        species: giant ? (R() < 0.6 ? 'beech' : 'oak') : R() < 0.5 ? 'beech' : R() < 0.5 ? 'oak' : 'poplar',
        hue: R(),
        off: 0,
        yaw: R() * TAU,
        lean: [0, 0],
      });
      n--;
    }
  };
  place('giant', 14, 6, radius * 0.72, 500, 5);
  place('tree', 8, 0, radius * 0.92, 900, 13 - trees.length);
  // one or two young trees lean far out, towards the most open side (over the water, if there is any): their trunks are ways up
  for (let k = 0, n = 0; k < 400 && n < 2; k++) {
    const a = R() * TAU,
      d = R.range(5, radius * 0.7),
      x = at.x + Math.cos(a) * d,
      z = at.z + Math.sin(a) * d;
    if (blocked(x, z, 1) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < (t.kind === 'giant' ? 5 : 4))) continue;
    let best = -1,
      yaw = 0;
    for (let q = 0; q < 16; q++) {
      const w = (q / 16) * TAU,
        px = Math.sin(w),
        pz = Math.cos(w);
      let v = inGrove(x + px * 9, z + pz * 9) * 4 + (blocked(x + px * 9, z + pz * 9, 0.2) ? 1.5 : 0);
      for (const t of trees)
        for (const m of [3, 6, 9])
          v -= Math.max(0, (t.kind === 'giant' ? 3.4 : 2.8) - Math.hypot(t.x - x - px * m, t.z - z - pz * m)) * 2;
      if (v > best) {
        best = v;
        yaw = w;
      }
    }
    if (best < 3) continue;
    trees.push({
      id: 'g' + trees.length,
      kind: 'lean',
      x,
      y: groundAt(x, z),
      z,
      r: R.range(0.2, 0.26),
      H: R.range(12.5, 15),
      species: R() < 0.5 ? 'oak' : 'beech',
      hue: R(),
      off: 0,
      yaw,
      lean: [0, 0],
    });
    n++;
  }
  // neighbours keep their storeys at different heights, so that their limbs pass over and under each other
  trees.forEach((t, i) => {
    let best = 0,
      most = -1;
    for (const q of [-1, 0, 1]) {
      let m = 9;
      trees.forEach((u, j) => {
        if (j < i)
          m = Math.min(m, Math.abs(q - u.off) * 10 + Math.hypot(u.x - t.x, u.z - t.z) * 0.6 * (q === u.off ? 1 : 3));
      });
      m += R() * 0.5;
      if (m > most) {
        most = m;
        best = q;
      }
    }
    t.off = best;
  });

  const inStorey = STOREYS.map(() => []),
    newLimb = (tree, kind, storey, pts, parent = null, s0 = 0) => {
      const l = { id: limbs.length, tree: tree?.id ?? null, kind, storey, parent: parent ? parent.id : null, s0, pts };
      limbs.push(l);
      wood.add(l);
      if (kind === 'limb' && storey >= 0 && storey < 9) inStorey[storey].push(l);
      return l;
    };
  const byId = new Map(trees.map((t) => [t.id, t]));
  const trunkR = (t, h) =>
    t.r * 0.74 * Math.pow(clamp(1 - h / (t.H * 1.02), 0.004, 1), 0.82) +
    t.r * 0.26 * Math.exp(-h / (t.r * 1.3)) +
    0.012;
  for (const t of trees) {
    // ---- the trunks: never quite straight, leaning a little away from their neighbours
    let lx = 0,
      lz = 0;
    for (const u of trees)
      if (u !== t) {
        const dx = t.x - u.x,
          dz = t.z - u.z,
          d = Math.hypot(dx, dz);
        lx += dx / (d * d);
        lz += dz / (d * d);
      }
    const l = Math.hypot(lx, lz) || 1,
      lean = (t.kind === 'giant' ? 0.04 : 0.1) * R.range(0.3, 1);
    t.lean = [(lx / l) * lean, (lz / l) * lean];
    const far = (h) => (t.kind === 'lean' ? 6.4 * (1 - Math.exp(-h / 4.6)) : 0),
      fx = Math.sin(t.yaw),
      fz = Math.cos(t.yaw);
    const w = t.kind === 'giant' ? 0.35 : 0.55,
      f = [R() * TAU, R() * TAU],
      pts = [];
    t.axis = (h) => {
      const u = smooth(0, 7, h) * w;
      return [
        t.x + fx * far(h) + t.lean[0] * h + u * (Math.sin(h * 0.33 + f[0]) - Math.sin(f[0]) * 0.5),
        t.z + fz * far(h) + t.lean[1] * h + u * (Math.cos(h * 0.29 + f[1]) - Math.cos(f[1]) * 0.5),
      ];
    };
    for (const h of [-0.5, 0, 0.25, 0.6, 1.1, 1.8]) {
      const a = t.axis(h);
      pts.push(a[0], t.y + h, a[1], trunkR(t, Math.max(0, h)));
    }
    for (let h = 2.7; h < t.H - 0.5; h += 0.95) {
      const a = t.axis(h);
      pts.push(a[0], t.y + h, a[1], trunkR(t, h));
    }
    {
      const a = t.axis(t.H);
      pts.push(a[0], t.y + t.H, a[1], 0.014);
    }
    t.trunk = newLimb(t, t.kind === 'lean' ? 'limb' : 'trunk', -1, pts);
    if (t.kind === 'giant') {
      const n = 5 + Math.floor(R() * 3),
        a0 = R() * TAU;
      for (let k = 0; k < n; k++)
        roots.push({
          tree: t.id,
          yaw: a0 + ((k + R.range(-0.25, 0.25)) / n) * TAU,
          length: t.r * R.range(2.2, 4.2),
          height: t.r * R.range(1.2, 2.9),
          thick: t.r * R.range(0.13, 0.2),
        });
    }
  }
  // ---- fallen trunks, caught by a standing one: ramps from the ground to over the first storey
  const stand = trees.filter((t) => t.kind !== 'lean');
  for (let k = 0, n = 0; k < 900 && n < 3; k++) {
    const t = stand[Math.floor(R() * stand.length)],
      yaw = R() * TAU,
      run = R.range(8.6, 10.8),
      up = R.range(5.9, 6.9),
      side = R.sign(),
      r = R.range(0.15, 0.2),
      top = t.axis(up),
      sx = Math.cos(yaw),
      sz = -Math.sin(yaw),
      dx = Math.sin(yaw),
      dz = Math.cos(yaw),
      off = side * (trunkR(t, up) + 0.13);
    if (t.ramp) continue;
    const ex = top[0] + sx * off,
      ez = top[1] + sz * off,
      bx = ex - dx * run,
      bz = ez - dz * run;
    if (blocked(bx, bz, 0.8) || blocked(bx + dx * 1.5, bz + dz * 1.5, 0.3) || inGrove(bx, bz) < 0.3) continue;
    const by = groundAt(bx, bz),
      P = [],
      m = 19,
      rise = t.y + up - by;
    if (rise < 4.6 || rise > 8) continue;
    for (let i = -1; i <= m; i++) {
      const u = i / 16,
        b = Math.sin(clamp(u, 0, 1) * Math.PI) * 0.22;
      P.push(
        bx + dx * run * u + sx * b * side,
        by + r * 0.5 + rise * u - b * 1.3 + (u > 1 ? (u - 1) * -0.6 : 0),
        bz + dz * run * u + sz * b * side,
        r * mix(1.18, 0.5, clamp(u, 0, 1.2) / 1.2),
      );
    }
    let fits = true;
    for (let i = 4; i < P.length && fits; i += 4) {
      const under = P[i + 1] - groundAt(P[i], P[i + 2]);
      if (i > 24 && under < 0.5) fits = false;
      for (const u of limbs)
        if (u !== t.trunk) {
          const Q = u.pts;
          for (let j = 4; j < Q.length; j += 4)
            if (
              gap(
                { ax: Q[j - 4], ay: Q[j - 3], az: Q[j - 2], bx: Q[j], by: Q[j + 1], bz: Q[j + 2], r: Q[j + 3] },
                P[i],
                P[i + 1],
                P[i + 2],
              ) < 0.75
            ) {
              fits = false;
              break;
            }
        }
      if (!fits) break;
    }
    if (!fits) continue;
    t.ramp = true;
    n++;
    const f = {
      id: 'g' + trees.length,
      kind: 'fallen',
      x: bx,
      y: by,
      z: bz,
      r: r * 1.18,
      H: 1,
      species: R() < 0.5 ? 'oak' : 'poplar',
      hue: R(),
      off: 0,
      yaw,
      lean: [0, 0],
      on: t.id,
    };
    trees.push(f);
    f.axis = () => [bx, bz];
    f.trunk = newLimb(f, 'limb', -1, P);
    byId.set(f.id, f);
  }
  yield;

  // ---- the maps: how much wood is at a place of a storey, and how much is wanted there
  const cover = STOREYS.map(() => new Float32Array(N * N)),
    want = [];
  for (let s = 0; s < STOREYS.length; s++)
    want.push(
      (() => {
        const w = new Float32Array(N * N),
          n = noise2(R, s < 1 ? 13 : 15),
          share = [0.7, 0.88, 0.88, 0.7, 0.4][s],
          v = [];
        for (let j = 0; j < N; j++)
          for (let i = 0; i < N; i++) {
            const x = X0 + (i + 0.5) * CELL,
              z = Z0 + (j + 0.5) * CELL,
              g = inGrove(x, z);
            w[j * N + i] = g > 0 ? n(x, z) : -9;
            if (g > 0.5) v.push(w[j * N + i]);
          }
        v.sort((a, b) => b - a);
        const cut = v[Math.floor(v.length * share)] ?? 0;
        for (let j = 0; j < N; j++)
          for (let i = 0; i < N; i++) {
            const k = j * N + i,
              x = X0 + (i + 0.5) * CELL,
              z = Z0 + (j + 0.5) * CELL;
            w[k] = smooth(-0.1, 0.12, w[k] - cut) * inGrove(x, z);
            if (level(s, x, z) - groundAt(x, z) < 3.1) w[k] = 0;
          }
        return w;
      })(),
    ) && (yield);
  const look = (m, x, z) => {
    const i = Math.floor((x - X0) / CELL),
      j = Math.floor((z - Z0) / CELL);
    return i < 0 || j < 0 || i >= N || j >= N ? 0 : m[j * N + i];
  };
  const spread = (s, x, z, w) => {
    const m = cover[s],
      i0 = Math.floor((x - KERNEL - X0) / CELL),
      j0 = Math.floor((z - KERNEL - Z0) / CELL),
      e = Math.ceil((KERNEL * 2) / CELL) + 1;
    for (let j = Math.max(0, j0); j <= Math.min(N - 1, j0 + e); j++)
      for (let i = Math.max(0, i0); i <= Math.min(N - 1, i0 + e); i++) {
        const d = ((X0 + (i + 0.5) * CELL - x) ** 2 + (Z0 + (j + 0.5) * CELL - z) ** 2) / (KERNEL * KERNEL);
        if (d < 1) m[j * N + i] += w * (1 - d) * (1 - d);
      }
  };
  STOREYS.forEach((S, s) => {
    for (const t of trees)
      if (t.H > S.h && t.kind !== 'fallen') {
        const a = t.axis(S.h);
        for (let k = 0; k < 6; k++) spread(s, a[0] + Math.cos(k) * t.r * 0.5, a[1] + Math.sin(k) * t.r * 0.5, 0.35);
      }
  });

  // ---- one limb looks for its way. from { x, y, z, r }, yaw, slope; goal: a place to go to, or null
  const near = [];
  const growLimb = (
    t,
    s,
    from,
    h,
    e,
    max,
    {
      parent = null,
      s0 = 0,
      goal = null,
      r0,
      free = 0,
      min = 1.6,
      end = 0.014,
      high = null,
      steep = 0.62,
      low = 2.2,
      shade = 1,
    },
  ) => {
    const P = [from.x, from.y, from.z, 0],
      own = R.range(0.1, 0.24),
      f1 = R() * TAU,
      k1 = TAU / R.range(4.5, 7.5),
      turn = 0.1;
    let x = from.x,
      y = from.y,
      z = from.z,
      L = 0,
      drift = 0,
      lift = 0,
      poor = 0;
    const parentSkip = parent ? (q) => q.l === parent && L < 1.0 : null;
    while (L < max) {
      // where to: five ways, each looked at up to 3.6 m ahead
      drift = drift * 0.86 + R.range(-0.035, 0.035);
      let best = -1e9,
        dh = 0;
      for (let c = -2; c <= 2; c++) {
        const a = (c * turn) / 2;
        let v = -Math.abs(c) * 0.02 + ((c * turn) / 2) * drift * 14,
          px = x,
          pz = z,
          hh = h;
        if (s < 9)
          for (let k = 0; k < 6; k++) {
            hh += a * (k < 3 ? 1.6 : 0.5);
            px += Math.sin(hh) * 0.62;
            pz += Math.cos(hh) * 0.62;
            v +=
              (look(want[s], px, pz) * 1.1 - 0.45 - Math.min(1.6, look(cover[s], px, pz))) * (k === 0 ? 0.3 : 1) * 0.16;
          }
        if (goal) {
          const d = Math.hypot(goal.x - x, goal.z - z);
          if (d > 0.5) v += 0.9 * Math.cos(wrap(Math.atan2(goal.x - x, goal.z - z) - h - a * 5)) * Math.min(1, d / 1.2);
        }
        if (v > best) {
          best = v;
          dh = a;
        }
      }
      poor = s < 9 && best < (goal ? 0.1 : -0.28) ? poor + 1 : 0;
      if (L > min && poor > 3) break;
      if (goal && L > min && Math.hypot(goal.x - x, goal.z - z) < 0.45) goal = null;
      h += dh;
      // how high: the storey's height, its own slow rise and dip, and over or under what is in the way
      const at =
        high ||
        ((px, pz, l) => level(s, px, pz) + STOREYS[s].off * t.off + own * Math.sin(l * k1 + f1) * smooth(0.5, 2.5, l));
      const skip = (q) => (parentSkip && parentSkip(q)) || (q.l === t.trunk && L < free);
      wood.near(x + Math.sin(h) * 0.9, y, z + Math.cos(h) * 0.9, 1.9, near, skip);
      {
        let n = 0;
        const cx = x + Math.sin(h) * 1.1,
          cz = z + Math.cos(h) * 1.1;
        for (const q of near) if (gap(q, cx, y, cz) < 1.95) near[n++] = q;
        near.length = n;
      }
      const R1 = mix(r0, end, L / max);
      let ok = null,
        cost = 1e9;
      for (const l of lift === 0
        ? [0, 0.35, -0.35, 0.6, -0.6, 0.85, -0.85]
        : [lift, 0, lift * 1.4, lift * 0.6, -lift]) {
        let px = x,
          py = y,
          pz = z,
          ee = e,
          worst = 9,
          e1 = e;
        for (let k = 1; k <= 7; k++) {
          const wantE = clamp((at(px, pz, L + k * STEP) + l - py) / 1.3, -0.42, steep);
          ee += clamp(wantE - ee, -0.11, 0.11);
          if (k === 1) e1 = ee;
          const c = 1 / Math.sqrt(1 + ee * ee);
          px += Math.sin(h) * STEP * c;
          py += ee * STEP * c;
          pz += Math.cos(h) * STEP * c;
          for (let j = 0; j < near.length; j++) {
            const q = near[j];
            const g = gap(q, px, py, pz) - R1 - (q.l.kind === 'trunk' ? 0.02 : 0);
            if (g < worst) {
              worst = g;
              if (g < CLEAR + 0.03 && k <= 2) worst = -9;
            }
          }
        }
        const c = (worst < CLEAR + 0.03 ? 50 * (CLEAR + 0.03 - worst) : 0) + Math.abs(l) + Math.abs(l - lift) * 0.3;
        if (c < cost) {
          cost = c;
          ok = { l, e1, worst };
        }
        if (c < 0.01) break;
      }
      if (ok.worst < CLEAR + 0.03 && L > 0.6) {
        if (ok.worst < -5) break;
        if (ok.worst < 0) {
          const away = R.sign();
          h += away * turn * 0.8;
        }
      }
      lift = ok.l * (Math.abs(ok.l) < 0.05 ? 0 : 0.985);
      e = ok.e1;
      const c = 1 / Math.sqrt(1 + e * e);
      x += Math.sin(h) * STEP * c;
      y += e * STEP * c;
      z += Math.cos(h) * STEP * c;
      L += STEP;
      if (y - groundAt(x, z) < low) break;
      P.push(x, y, z, 0);
    }
    // the last steps may have come too near to something: go back until there is air
    while (P.length > 8) {
      const n = P.length;
      x = P[n - 4];
      y = P[n - 3];
      z = P[n - 2];
      L = (n / 4 - 1) * STEP;
      wood.near(x, y, z, 1.2, near, (q) => (parentSkip && parentSkip(q)) || (q.l === t.trunk && L < free));
      if (near.every((q) => gap(q, x, y, z) >= CLEAR + 0.015)) break;
      P.length -= 4;
    }
    L = (P.length / 4 - 1) * STEP;
    if (L < min) return null;
    const rr = Math.min(r0, 0.026 + 0.0088 * (L + (parent ? 0.4 : 0.8))) * (r0 > 0.13 ? 1.12 : 1);
    for (let i = 0; i < P.length / 4; i++) P[i * 4 + 3] = mix(rr, end, Math.pow(i / (P.length / 4 - 1), 0.92));
    for (let i = 0.5; i < P.length / 4; i += 0.5) {
      const a = Math.floor(i) * 4,
        b = Math.min(P.length - 4, Math.ceil(i) * 4);
      x = (P[a] + P[b]) / 2;
      y = (P[a + 1] + P[b + 1]) / 2;
      z = (P[a + 2] + P[b + 2]) / 2;
      wood.near(x, y, z, 0.6, near, (q) => (q.l === parent && i < 5) || (q.l === t.trunk && i * STEP < free));
      for (const q of near) {
        const own = q.l.tree === t.id,
          kin = i < 4 && parent && (q.l === parent || (q.l.parent === parent.id && q.i < 5)),
          g = gap(q, x, y, z) - P[a + 3];
        if (!kin && g < (own ? 0.14 : CLEAR + 0.012)) return null;
      }
    } // once more, as it stands now
    const l = newLimb(t, 'limb', s, P, parent, s0);
    l.forks = [];
    if (s < 9) for (let i = 4; i < P.length; i += 4) spread(s, P[i], P[i + 2], (STEP / 1.6) * shade);
    return l;
  };

  // ---- the limbs of the storeys, tree by tree in turn, each into the emptiest side
  const reachOf = (t, s) =>
    (t.kind === 'giant' ? [9.5, 10.5, 10, 8, 6.5][s] : [5.5, 6.5, 5.5, 4, 3][s]) * R.range(0.85, 1.12);
  for (let s = 0; s < STOREYS.length; s++) {
    const S = STOREYS[s],
      each = (t) => (t.H < S.h + 2.5 ? 0 : t.kind === 'giant' ? [4, 6, 6, 5, 4][s] : [2, 4, 4, 3, 3][s]);
    for (let round = 0; round < 6; round++)
      for (const t of trees) {
        if (round >= each(t)) continue;
        const used = (t.used ||= {}),
          U = (used[s] ||= []);
        let best = -1e9,
          yaw0 = 0;
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * TAU + R() * 0.2;
          let v = R() * 0.15;
          for (const u of U) v -= Math.max(0, 1 - Math.abs(wrap(a - u)) / 0.85) * 1.6;
          for (let d = 1.4; d < reachOf(t, s); d += 0.8)
            v +=
              (look(want[s], t.x + Math.sin(a) * d, t.z + Math.cos(a) * d) -
                Math.min(1.3, look(cover[s], t.x + Math.sin(a) * d, t.z + Math.cos(a) * d))) *
              0.12;
          if (v > best) {
            best = v;
            yaw0 = a;
          }
        }
        if (best < -0.3) continue;
        U.push(yaw0);
        const rise = R.range(0.7, 1.5),
          h0 = level(s, t.x, t.z) + S.off * t.off - rise - R.range(0, 0.35) * round - t.y,
          a = t.axis(h0),
          rt = trunkR(t, h0);
        if (h0 < 1.9) continue;
        const len = reachOf(t, s);
        growLimb(t, s, { x: a[0], y: t.y + h0, z: a[1] }, yaw0, R.range(0.3, 0.6), len, {
          parent: t.trunk,
          s0: h0 + 0.5,
          r0: Math.min(rt * 0.62, 0.034 + 0.0085 * len + (t.kind === 'giant' ? 0.012 : 0)),
          free: rt + 0.9,
          min: 1.8,
        });
        yield;
      }
    yield;
    // ---- and side limbs into what is still empty
    let misses = 0;
    for (let k = 0; k < 420 && misses < 60; k++) {
      let gx = 0,
        gz = 0,
        need = 0.18;
      for (let q = 0; q < 26; q++) {
        const i = Math.floor(R() * N),
          j = Math.floor(R() * N),
          n = want[s][j * N + i] * 0.95 - cover[s][j * N + i];
        if (n > need) {
          need = n;
          gx = X0 + (i + 0.5) * CELL;
          gz = Z0 + (j + 0.5) * CELL;
        }
      }
      if (need <= 0.18) {
        misses++;
        continue;
      }
      let pick = null,
        cost = 7.5;
      for (const l of inStorey[s]) {
        const P = l.pts,
          n = P.length / 4;
        if (Math.abs(gx - P[0]) > 16 || Math.abs(gz - P[2]) > 16) continue;
        for (let i = 3; i < n - 2; i++) {
          const r = P[i * 4 + 3];
          if (r < 0.0235) break;
          const dx = gx - P[i * 4],
            dz = gz - P[i * 4 + 2],
            d2 = dx * dx + dz * dz;
          if (d2 < 0.81 || d2 > 30.25) continue;
          const d = Math.sqrt(d2);
          if (l.forks.some((f) => Math.abs(f - i) < 3)) continue;
          const side = wrap(Math.atan2(dx, dz) - Math.atan2(P[i * 4] - P[i * 4 - 4], P[i * 4 + 2] - P[i * 4 - 2])),
            a = Math.abs(side);
          if (a < 0.3 || a > 1.65) continue;
          const c =
            d +
            Math.abs(a - 0.85) * 1.6 +
            (l.parent !== null && limbs[l.parent].kind !== 'trunk' ? 0.8 : 0) +
            R() * 0.8;
          if (c < cost) {
            cost = c;
            pick = { l, i, side, d, r };
          }
        }
      }
      if (!pick) {
        misses++;
        continue;
      }
      const { l, i, side, d, r } = pick,
        P = l.pts,
        hp = Math.atan2(P[i * 4] - P[i * 4 - 4], P[i * 4 + 2] - P[i * 4 - 2]),
        e = (P[i * 4 + 1] - P[i * 4 - 3]) / STEP,
        tr = byId.get(l.tree),
        max = clamp(d + R.range(1.2, 3), 1.6, r > 0.045 ? 6.5 : 4.2);
      const made = growLimb(
        tr,
        s,
        { x: P[i * 4], y: P[i * 4 + 1], z: P[i * 4 + 2] },
        hp + Math.sign(side) * clamp(Math.abs(side), 0.5, 1.0),
        clamp(e, -0.3, 0.4),
        max,
        { parent: l, s0: i * STEP, goal: { x: gx, z: gz }, r0: r * 0.74, min: 1.1 },
      );
      if (made) {
        l.forks.push(i);
        misses = 0;
      } else misses++;
      if (k % 2) yield;
    }
    if (s === 0) {
      // a few limbs sweep down to where a jump from the ground reaches them, and their ends rise again into the storey, where other limbs go on
      const G = trees.filter((t) => t.H > 10),
        list = [];
      for (const t of G)
        for (let q = 0; q < 24; q++)
          for (const len of t.kind === 'giant' ? [7, 8, 9] : [5.8, 6.6]) {
            const a = (q / 24) * TAU,
              sx = Math.sin(a),
              sz = Math.cos(a),
              x = t.x + sx * len,
              z = t.z + sz * len;
            if (inGrove(x, z) < 0.5) continue;
            let v = R() * 0.3;
            for (const d of [0.8, 1.6, 2.6, 3.8])
              for (const e of [-0.3, 0, 0.3])
                v += Math.min(0.7, look(cover[0], x + Math.sin(a + e) * d, z + Math.cos(a + e) * d)) / 3;
            for (const d of [3, 4.5, 6]) if (blocked(t.x + sx * d, t.z + sz * d, 0.3)) v -= 1;
            for (const u of trees)
              if (u !== t)
                for (const d of [3, 5, 7, 9, 11])
                  if (Math.hypot(u.x - t.x - sx * d, u.z - t.z - sz * d) < u.r + 0.9) v -= 0.7;
            list.push([v, t, a, len]);
          }
      list.sort((p, q) => q[0] - p[0]);
      let n = 0;
      for (let k = 0, tries = 0; k < list.length && n < 4 && tries < 70; k++) {
        const [, t, yaw0, len] = list[k];
        if (t.sweeps) continue;
        tries++;
        const h0 = R.range(2.7, 3.1),
          a = t.axis(h0),
          l = growLimb(t, 0, { x: a[0], y: t.y + h0, z: a[1] }, yaw0, 0.1, len, {
            parent: t.trunk,
            s0: h0 + 0.5,
            r0: Math.min(trunkR(t, h0) * 0.6, 0.11),
            free: trunkR(t, h0) + 0.9,
            min: 4.6,
            low: 1.7,
            shade: 0.2,
            goal: { x: t.x + Math.sin(yaw0) * len * 1.4, z: t.z + Math.cos(yaw0) * len * 1.4 },
            high: (x, z, l) =>
              mix(
                groundAt(x, z) + mix(2.9, 2.12, smooth(0.6, 2.6, l)),
                level(0, x, z) - 0.25,
                smooth(len * 0.52, len * 0.95, l),
              ),
          });
        if (tries % 2) yield;
        if (!l) continue;
        const P = l.pts,
          e = P.length - 4;
        let low = 9;
        for (let i = 0; i < P.length; i += 4) low = Math.min(low, P[i + 1] - groundAt(P[i], P[i + 2]));
        if (low > 2.3 || P[e + 1] < level(0, P[e], P[e + 2]) - 0.8) {
          wood.drop(l);
          limbs.pop();
          inStorey[0].pop();
          continue;
        }
        l.sweep = true;
        t.sweeps = true;
        n++;
      }
      yield;
    }
    yield;
  }
  // ---- above the storeys: the crowns, limbs that rise to the light
  for (const t of trees)
    if (t.kind !== 'fallen') {
      const giant = t.kind === 'giant',
        from = giant ? Math.max(0.56 * t.H, 17) : Math.max(t.H - 6, 4.5),
        n = giant ? 13 : 8;
      for (let k = 0; k < n; k++) {
        const u = (k + R() * 0.6) / n,
          h0 = mix(from, t.H - 0.7, u),
          a = t.axis(h0),
          rt = trunkR(t, h0),
          len = (giant ? 6.6 : 3.8) * mix(1, 0.42, u) * R.range(0.8, 1.15),
          up = mix(0.45, 1.3, u) * R.range(0.7, 1.2),
          y0 = t.y + h0,
          yaw = k * 2.39996 + t.yaw + R.range(-0.4, 0.4);
        const l = growLimb(t, 9, { x: a[0], y: y0, z: a[1] }, yaw, up, len, {
          parent: t.trunk,
          s0: h0 + 0.5,
          r0: Math.min(rt * 0.6, 0.02 + 0.011 * len),
          free: rt + 0.6,
          min: 1.3,
          end: 0.011,
          steep: 1.6,
          high: (x, z, d) => y0 + up * d + 0.2 * d,
        });
        if (k % 3 === 2) yield;
        if (!l) continue;
        const m = l.pts.length / 4;
        for (let q = 0; q < (giant ? 3 : 2); q++) {
          const i = Math.floor(m * (0.35 + 0.22 * q + R() * 0.1));
          if (i < 2 || i > m - 3) continue;
          const P = l.pts,
            r = P[i * 4 + 3];
          if (r < 0.018) break;
          const hp = Math.atan2(P[i * 4] - P[i * 4 - 4], P[i * 4 + 2] - P[i * 4 - 2]),
            y1 = P[i * 4 + 1];
          growLimb(
            t,
            9,
            { x: P[i * 4], y: y1, z: P[i * 4 + 2] },
            hp + (q % 2 ? 1 : -1) * R.range(0.6, 0.95),
            up * 0.7,
            len * R.range(0.3, 0.5),
            {
              parent: l,
              s0: i * STEP,
              r0: r * 0.72,
              min: 1,
              end: 0.011,
              steep: 1.4,
              high: (x, z, d) => y1 + up * 0.8 * d,
            },
          );
        }
      }
      yield;
    }
  // ---- vines. clear(P, gap, skip): is a line of points free of wood?
  const clear = (P, air, skip) => {
      for (let i = 0; i < P.length; i += 4) {
        wood.near(P[i], P[i + 1], P[i + 2], air + 0.1, near, skip);
        for (const q of near) if (gap(q, P[i], P[i + 1], P[i + 2]) < air + P[i + 3]) return i / 4;
      }
      return -1;
    },
    taken = [];
  const onLimb = (S, rmin, rmax) => {
    const L = limbs.filter((l) => l.kind === 'limb' && S.includes(l.storey));
    for (let k = 0; k < 30; k++) {
      const l = L[Math.floor(R() * L.length)],
        n = l.pts.length / 4,
        i = 2 + Math.floor(R() * (n - 4)),
        r = l.pts[i * 4 + 3];
      if (r >= rmin && r <= rmax) return { l, i, x: l.pts[i * 4], y: l.pts[i * 4 + 1], z: l.pts[i * 4 + 2], r };
    }
    return null;
  };
  for (let k = 0, n = 0; k < 700 && n < 8; k++) {
    // hanging ones, from a limb to a little over the ground
    const q = onLimb([1, 2], 0.03, 0.09);
    if (!q || taken.some((v) => Math.hypot(v.x - q.x, v.z - q.z) < 5) || blocked(q.x, q.z, 0.2)) continue;
    const g = groundAt(q.x, q.z),
      end = g + R.range(0.5, 1.1),
      m = Math.ceil((q.y - end) / 0.45),
      f = [R() * TAU, R() * TAU],
      w = R.range(0.15, 0.35),
      P = [];
    for (let i = 0; i <= m; i++) {
      const u = i / m,
        d = u * (q.y - end),
        s = w * Math.min(1, d);
      P.push(
        q.x + s * (Math.sin(d * 0.9 + f[0]) - Math.sin(f[0]) * (1 - u)),
        q.y - d,
        q.z + s * (Math.cos(d * 0.7 + f[1]) - Math.cos(f[1]) * (1 - u)),
        mix(0.03, 0.021, u),
      );
    }
    if (clear(P, 0.22, (s) => s.l === q.l) >= 0) continue;
    newLimb(byId.get(q.l.tree), 'vine', -1, P, q.l, q.i * STEP);
    taken.push(q);
    n++;
  }
  yield;
  for (let k = 0, n = 0; k < 900 && n < 6; k++) {
    // slung ones, from tree to tree
    const a = onLimb([2, 3], 0.03, 0.11),
      b = onLimb([1, 2], 0.03, 0.11);
    if (!a || !b || a.l.tree === b.l.tree || taken.some((v) => v.to && Math.hypot(v.x - a.x, v.z - a.z) < 4)) continue;
    const D = Math.hypot(b.x - a.x, b.z - a.z);
    if (D < 6 || D > 13) continue;
    const sag = D * R.range(0.13, 0.22),
      m = Math.ceil(D / 0.45),
      P = [];
    for (let i = 0; i <= m; i++) {
      const u = i / m;
      P.push(
        mix(a.x, b.x, u),
        mix(a.y, b.y, u) - sag * 4 * u * (1 - u),
        mix(a.z, b.z, u),
        0.024 + 0.006 * Math.cos(u * 9),
      );
    }
    if (
      clear(
        P,
        0.2,
        (s) => (s.l === a.l && gap(s, a.x, a.y, a.z) < 0.6) || (s.l === b.l && gap(s, b.x, b.y, b.z) < 0.6),
      ) >= 0 ||
      P.some((v, i) => i % 4 === 1 && v - groundAt(P[i - 1], P[i + 1]) < 2.6)
    )
      continue;
    const l = newLimb(byId.get(a.l.tree), 'vine', -1, P, a.l, a.i * STEP);
    l.to = b.l.id;
    taken.push({ x: a.x, z: a.z, to: true });
    n++;
  }
  for (const t of trees.filter((t) => t.kind === 'giant').slice(0, 4)) {
    // and some that climb a giant, close on its bark
    let best = null,
      far = 8;
    for (let k = 0; k < 16; k++) {
      const a0 = (k / 16) * TAU,
        w = R.range(0.07, 0.16) * R.sign(),
        P = [];
      for (let h = -0.1; h < 9.5; h += 0.45) {
        const a = t.axis(h),
          r = mix(0.042, 0.02, h / 9.5),
          d = trunkR(t, Math.max(0, h)) + r * 0.7 + 0.5 * Math.exp(-Math.max(0, h) / 0.35),
          y = a0 + w * h;
        P.push(a[0] + Math.sin(y) * d, t.y + h, a[1] + Math.cos(y) * d, r);
      }
      const c = clear(P, 0.1, (s) => s.l === t.trunk),
        m = c < 0 ? P.length / 4 : c - 1;
      if (m > far) {
        far = m;
        best = P.slice(0, m * 4);
      }
    }
    if (best) newLimb(t, 'vine', -1, best);
  }
  yield;
  // ---- where he begins: under a limb that sweeps low, so that one jump has it, and facing along it, out or in, with as much of the grove
  // before him as can be: who only pushes the stick must come a long way. And high up, on a thick limb (perch).
  // The camera stands 4 m behind him: no trunk and no buttress may fill its picture or stand between them.
  let start = null,
    perch = null,
    most = -99;
  const seen = (x, z, h, yaw) => {
    let v = 0;
    for (const t of trees)
      if (t.kind !== 'fallen' && t.H > h) {
        const a = t.axis(Math.max(0, h)),
          r = trunkR(t, Math.max(0, h));
        for (let d = 0.6; d <= 4.6; d += 0.5)
          if (Math.hypot(a[0] - x + Math.sin(yaw) * d, a[1] - z + Math.cos(yaw) * d) < r + 0.35) {
            v -= 2;
            break;
          }
      }
    return v;
  };
  // how much of the picture is covered by what stands nearer to the lens than he does, or a little beyond him (0 .. 1), and whether he is hidden
  const behind = (x, z, yaw) => {
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      cx = x - s * 4,
      cz = z - c * 4,
      W = new Uint8Array(40);
    let hidden = false;
    const put = (px, pz, r) => {
      const dx = px - cx,
        dz = pz - cz,
        a = dx * s + dz * c,
        b = dx * c - dz * s;
      if (a < -r || a > 5.5) return;
      const n = Math.max(0.15, a - r * 0.5),
        l = (b - r) / n,
        h = (b + r) / n;
      if (a < 4 && l < 0.2 && h > -0.2) hidden = true;
      for (let i = 0; i < 40; i++) {
        const u = ((i - 19.5) / 20) * 0.83;
        if (u > l && u < h) W[i] = 1;
      }
    };
    for (const t of trees)
      if (t.kind !== 'fallen') {
        const a = t.axis(1.5);
        put(a[0], a[1], trunkR(t, 0.8));
      } else
        for (let i = 0; i < t.trunk.pts.length; i += 4)
          if (t.trunk.pts[i + 1] - groundAt(x, z) < 2.6) put(t.trunk.pts[i], t.trunk.pts[i + 2], t.r);
    for (const r of roots) {
      const t = byId.get(r.tree);
      for (let u = 0.1; u < 1; u += 0.15)
        if (r.height * ridge(u) > 0.5) {
          const d = t.r * 0.45 + r.length * u,
            w = r.yaw + Math.sin(r.yaw * 7) * 0.3 * u * u,
            px = t.x + Math.sin(w) * d,
            pz = t.z + Math.cos(w) * d;
          put(px, pz, r.thick);
          if (Math.hypot(px - cx, pz - cz) < 1) hidden = true;
        }
    }
    return { covered: W.reduce((p, v) => p + v, 0) / 40, hidden };
  };
  const ahead = (x, z, yaw) => {
      const dx = x - at.x,
        dz = z - at.z,
        b = dx * Math.sin(yaw) + dz * Math.cos(yaw),
        q = b * b - dx * dx - dz * dz + radius * radius;
      return q > 0 ? Math.sqrt(q) - b : 0;
    },
    starts = [];
  for (const l of limbs)
    if (l.sweep) {
      const P = l.pts,
        n = P.length / 4,
        e = P.length - 4;
      for (let i = Math.floor(n * 0.25); i < n - 3; i++)
        for (const back of [0, Math.PI])
          for (const turn of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) {
            const x = P[i * 4],
              z = P[i * 4 + 2],
              g = groundAt(x, z),
              up = P[i * 4 + 1] - g;
            if (up < 1.8 || up > 2.4) continue;
            const yaw = Math.atan2(P[e] - x, P[e + 2] - z) + back + turn,
              dx = Math.sin(yaw),
              dz = Math.cos(yaw),
              sx = x - dx * 1.3,
              sz = z - dz * 1.3;
            if (
              blocked(sx, sz, 0.3) ||
              Math.abs(groundAt(sx, sz) - g) > 0.6 ||
              trees.some((t) => Math.hypot(t.x - sx, t.z - sz) < t.r + 0.5) ||
              Math.hypot(sx - at.x, sz - at.z) > radius
            )
              continue;
            const far = ahead(sx, sz, yaw),
              cam = behind(sx, sz, yaw);
            let v =
              -Math.abs(up - 2.1) -
              Math.abs(turn) * 0.3 +
              seen(sx, sz, 1.8, yaw) +
              Math.min(far, 36) * 0.12 -
              (far < 28 ? 4 : 0) -
              cam.covered * 4 -
              (cam.hidden ? 4 : 0);
            for (let d = 1.5; d < far - 1; d += 1.5) {
              const px = x + dx * d,
                pz = z + dz * d;
              v +=
                (Math.min(0.6, Math.max(d < 7 ? look(cover[0], px, pz) : 0, d > 3 ? look(cover[1], px, pz) : 0)) -
                  0.35) *
                (d < 10 ? 0.5 : 0.2);
              if (d < 12 && trees.some((t) => Math.hypot(t.x - px, t.z - pz) < t.r + 0.9)) v -= d < 5 ? 1.2 : 0.5;
            }
            starts.push({
              x: sx,
              y: groundAt(sx, sz),
              z: sz,
              yaw: wrap(yaw),
              v,
              far,
              covered: cam.covered,
              back: back > 0,
              r: P[i * 4 + 3],
            });
          }
    }
  {
    const all = starts.splice(0).sort((p, q) => q.v - p.v);
    for (const p of all)
      if (
        starts.length < 16 &&
        !starts.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1 && Math.abs(wrap(q.yaw - p.yaw)) < 0.25)
      )
        starts.push(p);
    if (starts.length) {
      const { x, y, z, yaw } = starts[first] || starts[0];
      start = { x, y, z, yaw };
    }
  }
  most = -99;
  for (const l of limbs)
    if (l.kind === 'limb' && l.storey === 1) {
      const P = l.pts,
        n = P.length / 4;
      for (let i = 5; i < n - 4; i++) {
        const r = P[i * 4 + 3];
        if (r < 0.055 || Math.abs(P[i * 4 + 1] - P[i * 4 - 3]) > 0.09) continue;
        const x = P[i * 4],
          y = P[i * 4 + 1] + r,
          z = P[i * 4 + 2],
          along = Math.atan2(P[i * 4 + 4] - P[i * 4 - 4], P[i * 4 + 6] - P[i * 4 - 2]);
        if (clear([x, y + 0.35, z, 0.1, x, y + 0.7, z, 0.1, x, y + 1.05, z, 0.1], 0.1, (s) => s.l === l) >= 0) continue;
        for (const turn of [0, 0.4, -0.4, 0.7, -0.7]) {
          const yaw = along + turn;
          let v = (n - i) * 0.04 - Math.abs(turn) * 0.3 + seen(x, z, y - groundAt(x, z), yaw);
          for (const d of [2, 4, 6, 8, 10])
            v += Math.min(0.5, look(cover[1], x + Math.sin(yaw) * d, z + Math.cos(yaw) * d));
          if (v > most) {
            most = v;
            perch = { x, y, z, yaw: wrap(yaw), limb: l.id };
          }
        }
      }
    }
  if (!start) {
    const f = trees.find((t) => t.kind === 'fallen') || trees[0];
    start = { x: f.x - Math.sin(f.yaw) * 1.6, y: 0, z: f.z - Math.cos(f.yaw) * 1.6, yaw: f.yaw };
    start.y = groundAt(start.x, start.z);
  }
  return { seed, at, radius, trees, limbs, roots, storeys: STOREYS, start, starts, perch, cover, want, N, X0, Z0 };
}
