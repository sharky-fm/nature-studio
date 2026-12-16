// Where the rocks of a creek lie, sorted as running water sorts them. Plain data, the same on every machine and in node.
//
//   const plan = await planCreek({ bundle, groundAt, trees });     trees: [{ x, z, r }], what stands there already.  null: no creek
//   plan.rocks[i]   { id, shape, x, y, z, yaw, k, ky, role, water, wet, moss, tone }   k: metres from its middle to its side, ky: how much
//                   taller than its shape it is, y: height of the shape's 0, water: the height of the water there
//   plan.ways[i]    { s, stones: [rocks in order], from, to }       stepping stones: the dry places on both banks they lead to; a stone's
//                   stand { x, y, z, r }: where one stands best on it, and how much room there is
//   plan.falls[i]   { s, lip, foot, top, low, drop }    where a brook falls over a step: metres down the creek, heights of the water
//   plan.stream     the creek as a line: at(x, z) → { s, n, half, riffle, bend }, place(s, n) → [x, z]
//   plan.gravel(x, z) → 0 .. 1  how much of the ground there is cobbles;  plan.solids → colliders for js/move/world.js
//
// A creek goes from riffle to pool and back, about every six widths: a riffle is shallow and quick over cobbles, with rocks standing
// in it; a pool is deep, slow and clean. Where it bends, the inside is a bar of cobbles and gravel and the outside eats into the bank;
// under a steep bank lies what fell out of it, sharp-edged. Big boulders came down the hill or with a flood and lie in groups, the
// small ones in their lee. Nothing lies on a path, and nothing in a tree.
import { creekLevel } from './level.js';
import { rockShapes, solidOf } from './shapes.js';
import { BLOCK, solidsOf, standOn, waterline } from './solid.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  },
  TAU = 2 * Math.PI;
const hash = (a, b, c = 0) => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const dice = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
// Places that should have stepping stones near them: the intro course of creek-valley ends beside the first one
const WISH = {
  'creek-valley': [
    [150, 222],
    [52, 20],
  ],
  'left-out-a': [[-20, -8]],
  'hill-wood': [[268, -30]],
};

// ---------------------------------------------------------------- the creek as a line
// one entry a metre: where its middle is, which way it runs, how far it is to the water's edge on both sides, how it bends and falls
export function streamOf(L) {
  const st = L.stations.map((p) => [p[0] + L.shift.dx, p[1] + L.shift.dz, p[2]]);
  if (st.length < 8) return null;
  const X = [],
    Z = [],
    lev = [];
  let left = 0;
  for (let i = 0; i + 1 < st.length; i++) {
    const l = Math.hypot(st[i + 1][0] - st[i][0], st[i + 1][1] - st[i][1]);
    let d = left;
    for (; d < l; d += 1) {
      const t = d / l;
      X.push(st[i][0] + (st[i + 1][0] - st[i][0]) * t);
      Z.push(st[i][1] + (st[i + 1][1] - st[i][1]) * t);
      lev.push(st[i][2] + (st[i + 1][2] - st[i][2]) * t);
    }
    left = d - l;
  }
  const N = X.length,
    mean = (a, r) =>
      a.map((_, i) => {
        let s = 0,
          n = 0;
        for (let j = Math.max(0, i - r); j <= Math.min(N - 1, i + r); j++) {
          s += a[j];
          n++;
        }
        return s / n;
      });
  const x = mean(mean(X, 3), 3),
    z = mean(mean(Z, 3), 3),
    tx = [],
    tz = [];
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 2),
      b = Math.min(N - 1, i + 2),
      l = Math.hypot(x[b] - x[a], z[b] - z[a]) || 1;
    tx.push((x[b] - x[a]) / l);
    tz.push((z[b] - z[a]) / l);
  }
  const side = (i, q) => {
    let d = 0;
    for (; d < 24; d += 0.25) if (L.shore(x[i] - tz[i] * q * d, z[i] + tx[i] * q * d) < 0) break;
    return Math.max(0.5, d);
  };
  const lo = mean(
      x.map((_, i) => side(i, -1)),
      2,
    ),
    hi = mean(
      x.map((_, i) => side(i, 1)),
      2,
    ),
    width = lo.map((v, i) => v + hi[i]),
    typical = [...width].sort((a, b) => a - b)[N >> 1];
  const R = Math.round(clamp(typical * 0.6, 4, 16)),
    bend = mean(
      x.map((_, i) => {
        const a = Math.max(0, i - R),
          b = Math.min(N - 1, i + R);
        return ((tx[a] * tz[b] - tz[a] * tx[b]) / (b - a)) * typical;
      }),
      4,
    ); // more than 0: it turns toward +n, so +n is the inside
  const fall = mean(
      lev.map((_, i) => {
        const a = Math.max(0, i - 8),
          b = Math.min(N - 1, i + 8);
        return Math.max(0, (lev[a] - lev[b]) / (b - a));
      }),
      6,
    ),
    slope = (lev[0] - lev[N - 1]) / N;
  // riffle and pool by turns, six widths apart; a steep brook steps down every three or four
  const step = typical * (slope > 0.015 ? 4.5 : 6),
    riffle = new Float32Array(N);
  let s = step * 0.35;
  for (let k = 0; s < N; k++) {
    const w = step * (0.16 + 0.08 * hash(k, 3));
    for (let i = Math.max(0, Math.floor(s - 3 * w)); i < Math.min(N, s + 3 * w); i++)
      riffle[i] = Math.max(riffle[i], Math.exp(-(((i - s) / w) ** 2)) * (0.75 + 0.25 * hash(k, 4)));
    s += step * (0.75 + 0.5 * hash(k, 5));
  }
  for (let i = 0; i < N; i++)
    riffle[i] = clamp(riffle[i] + 0.5 * smooth(1.2, 2.6, fall[i] / Math.max(slope, 0.001)), 0, 1);
  const cells = new Map(),
    key = (a, b) => Math.floor(a / 8) * 8192 + Math.floor(b / 8);
  for (let i = 0; i < N; i++) {
    const k = key(x[i], z[i]);
    (cells.get(k) || cells.set(k, []).get(k)).push(i);
  }
  const nearest = (px, pz) => {
    let b = -1,
      d = 1e9;
    for (let r = 1; r <= 4 && b < 0; r++)
      for (let u = -r; u <= r; u++)
        for (let v = -r; v <= r; v++)
          for (const i of cells.get(key(px + u * 8, pz + v * 8)) || []) {
            const q = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
            if (q < d) {
              d = q;
              b = i;
            }
          }
    return b;
  };
  const at = (px, pz, o = {}) => {
    const i = nearest(px, pz);
    if (i < 0) return null;
    const dx = px - x[i],
      dz = pz - z[i];
    o.i = i;
    o.s = clamp(i + dx * tx[i] + dz * tz[i], 0, N - 1);
    o.n = -dx * tz[i] + dz * tx[i];
    o.half = o.n > 0 ? hi[i] : lo[i];
    o.riffle = riffle[i];
    o.bend = bend[i];
    o.tx = tx[i];
    o.tz = tz[i];
    return o;
  };
  const place = (s, n) => {
    const i = clamp(Math.floor(s), 0, N - 2),
      f = clamp(s - i, 0, 1),
      X = x[i] + (x[i + 1] - x[i]) * f,
      Z = z[i] + (z[i + 1] - z[i]) * f,
      a = tx[i] + (tx[i + 1] - tx[i]) * f,
      b = tz[i] + (tz[i + 1] - tz[i]) * f;
    return [X - b * n, Z + a * n];
  };
  return { N, x, z, tx, tz, lo, hi, width, typical, bend, fall, slope, riffle, at, place };
}

// ---------------------------------------------------------------- the plan
export async function planCreek({ bundle, groundAt: g, trees = [], level = null }) {
  const L = level || (await creekLevel(bundle, g));
  if (!L) return null;
  const T = streamOf(L);
  if (!T) return null;
  const shapes = await rockShapes(),
    kind = (k) => shapes.filter((s) => s.kind === k),
    K = { block: kind('block'), flat: kind('flat'), slab: kind('slab'), shard: kind('shard') },
    cls = await bundle.raster('ground'),
    R = dice([...bundle.site].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619), 2166136261));
  const B = bundle.bounds,
    rocks = [],
    cells = new Map(),
    key = (x, z) => Math.floor(x / 3) * 8192 + Math.floor(z / 3),
    O = {};
  const each = (x, z, f) => {
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) for (const r of cells.get(key(x + a * 3, z + b * 3)) || []) f(r);
  };
  const wood = new Map();
  for (const t of trees) {
    const k = key(t.x, t.z);
    (wood.get(k) || wood.set(k, []).get(k)).push(t);
  }
  const treeAt = (x, z, r) => {
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const t of wood.get(key(x + a * 3, z + b * 3)) || [])
          if ((t.x - x) ** 2 + (t.z - z) ** 2 < (t.r + r) ** 2) return true;
    return false;
  };
  const hard = (x, z) => {
    const c = cls.at(x - L.shift.dx, z - L.shift.dz);
    return (c === 4 || c === 6 || c === 7) && !(T.typical < 8 && L.shore(x, z) > 0.3 && L.at(x, z) > g(x, z) + 0.05);
  }; // built, a path, a deck (but not where a brook runs over it)
  const steep = (x, z, e = 0.8) => Math.hypot(g(x + e, z) - g(x - e, z), g(x, z + e) - g(x, z - e)) / (2 * e);
  // the last shapes used near by are not used again
  const choose = (list, x, z) => {
    const near = new Set();
    each(x, z, (r) => {
      if (Math.hypot(r.x - x, r.z - z) < 4.5) near.add(r.shape);
    });
    const free = list.filter((s) => !near.has(s.id));
    const from = free.length ? free : list;
    return from[Math.floor(R() * from.length)];
  };
  const ways = [];
  // the highest the water stands against it, or far below for one that lies dry
  const round = (x, z, k, y0, w) => {
    let h = w === w && w > y0 - 0.02 ? w : -1e3;
    for (let a = 0; a < 8; a++) {
      const u = x + Math.cos((a * TAU) / 8) * k * 0.85,
        v = z + Math.sin((a * TAU) / 8) * k * 0.85,
        q = L.at(u, v);
      if (q > g(u, v) && q > h) h = q;
    }
    return h;
  };
  // is there room: k wide, `lap` = how far two may go into each other (share of the smaller)
  const room = (x, z, k, lap = 0.12) => {
    if (
      x < B.x0 + 4 ||
      x > B.x1 - 4 ||
      z < B.z0 + 4 ||
      z > B.z1 - 4 ||
      treeAt(x, z, k * 0.75) ||
      hard(x, z) ||
      (k > 0.5 && (hard(x + k, z) || hard(x - k, z) || hard(x, z + k) || hard(x, z - k)))
    )
      return false;
    let ok = true;
    each(x, z, (r) => {
      if (Math.hypot(r.x - x, r.z - z) < (r.k + k) * 0.86 - lap * Math.min(r.k, k) + (r.role === 'step' ? 0.28 : 0))
        ok = false;
    });
    return ok;
  };
  const put = (role, shape, x, z, k, { yaw = R() * TAU, ky = 0.9 + 0.25 * R(), top = null, sink = 0 } = {}) => {
    const water = L.at(x, z),
      y0 = g(x, z);
    if (!(y0 === y0)) return null;
    let y = y0;
    for (let a = 0; a < 6; a++)
      y = Math.min(
        y,
        y0 * 0.35 + 0.65 * g(x + Math.cos((a * TAU) / 6) * k * 0.7, z + Math.sin((a * TAU) / 6) * k * 0.7),
      );
    y -= sink * k;
    let low = y0;
    for (let a = 0; a < 8; a++)
      low = Math.min(low, g(x + Math.cos((a * TAU) / 8) * k * 0.85, z + Math.sin((a * TAU) / 8) * k * 0.85)); // its foot is in the ground on the lower side too
    if (top === null) y = Math.min(y, low + shape.down * k * ky * 0.7);
    else {
      ky = clamp(Math.max((top - y) / (shape.high * k), (top - low) / ((shape.high + shape.down) * k)), 0.75, 2.2);
      y = Math.min(top - shape.high * k * ky, low + shape.down * k * ky);
    }
    const r = {
      id: `c${rocks.length}`,
      shape: shape.id,
      x,
      y,
      z,
      yaw,
      k,
      ky,
      role,
      ground: y0,
      water: round(x, z, k, y0, water),
      top: y + shape.high * k * ky,
      moss: 0.35 + 0.6 * R(),
      tone: R(),
      low,
    };
    rocks.push(r);
    const c = key(x, z);
    (cells.get(c) || cells.set(c, []).get(c)).push(r);
    return r;
  };

  // ---- 1 the ways across: where both banks are gentle and free, the creek is no wider than usual, and a riffle is near or can be
  const bank = (s, q) => {
    // the dry place beside the water on side q, or null
    const i = Math.round(s),
      e = q > 0 ? T.hi[i] : T.lo[i];
    for (let d = e - 0.6; d < e + 2.2; d += 0.2) {
      const [x, z] = T.place(s, q * d);
      if (L.at(x, z) > g(x, z) - 0.02) continue;
      const [u, v] = T.place(s, q * (d + 0.9)),
        rise = (g(u, v) - g(x, z)) / 0.9;
      return rise > 0.75 || rise < -0.4 || treeAt(u, v, 0.7) || treeAt(x, z, 0.6) || hard(x, z)
        ? null
        : { d: d + 0.45, rise, e: d };
    }
    return null;
  };
  const marks = [];
  for (let s = 14; s < T.N - 14; s++) {
    const a = bank(s, -1),
      b = bank(s, 1);
    if (!a || !b) continue;
    const w = a.e + b.e,
      [x, z] = T.place(s, 0);
    if (x < B.x0 + 30 || x > B.x1 - 30 || z < B.z0 + 30 || z > B.z1 - 30) continue;
    let wish = 0;
    for (const [u, v] of WISH[bundle.site] || []) wish = Math.max(wish, 1 - Math.hypot(u - x, v - z) / 40);
    marks.push({
      s,
      a,
      b,
      w,
      v:
        1.6 * wish +
        0.5 * T.riffle[s] -
        Math.max(0, w / T.typical - 0.9) -
        3 * Math.max(0, 0.8 - w / T.typical) -
        0.5 * Math.max(a.rise, b.rise, 0) -
        0.6 * Math.abs(T.bend[s]),
    });
  }
  marks.sort((p, q) => q.v - p.v || p.s - q.s);
  for (const m of marks) {
    if (ways.length >= 3) break;
    if (ways.some((w) => Math.abs(w.s - m.s) < Math.max(45, T.typical * 4))) continue;
    for (let i = Math.max(0, m.s - 60); i < Math.min(T.N, m.s + 60); i++)
      T.riffle[i] = Math.max(
        T.riffle[i],
        0.95 * Math.exp(-(((i - m.s - T.typical * 0.12) / Math.max(5, T.typical * 0.42)) ** 2)),
      ); // stones stand where it is shallow
    // laid by floods and by hands: stones of all sizes, close together here and a good jump apart there, on a line that wanders with the
    // water; in a wide creek the way leans on one or two great flat rocks that lay there before. `gap`: metres of water between two
    const way = { s: m.s, stones: [], from: T.place(m.s, -m.a.d), to: T.place(m.s, m.b.d) },
      n0 = -m.a.e + 0.4,
      n1 = m.b.e - 0.4,
      W = n1 - n0,
      list = [],
      far = W > 9,
      isles = !far ? [] : W > 20 ? [0.27 + 0.1 * R(), 0.64 + 0.1 * R()] : [0.4 + 0.2 * R()];
    const A = far ? Math.min(2.6, W * 0.11) * (0.75 + 0.25 * R()) * (R() < 0.5 ? -1 : 1) : 0.35 * (R() - 0.5),
      f1 = 1.15 + 0.5 * R(),
      f2 = 3.1 + 0.8 * R(),
      ph = R() * 1.2 - 0.6,
      line = (u) =>
        A *
        Math.sin(Math.PI * clamp(u, 0, 1)) ** 0.7 *
        (Math.sin(Math.PI * f1 * 2 * u * 0.75 + ph) + 0.35 * Math.sin(Math.PI * f2 * u)),
      along = [0];
    for (let i = 1; i <= 400; i++) along.push(along[i - 1] + Math.hypot(W / 400, line(i / 400) - line((i - 1) / 400)));
    const length = along[400],
      spot = (d) => {
        let i = 1;
        while (i < 400 && along[i] < d) i++;
        const u = (i - 1 + clamp((d - along[i - 1]) / (along[i] - along[i - 1]), 0, 1)) / 400;
        return [n0 + W * u, line(u)];
      };
    {
      let d = 0,
        big = 3,
        isle = 0;
      const k1 = 0.47 + 0.15 * R();
      list.push({ d, k: k1 });
      while (d < length - 0.5) {
        const last = list[list.length - 1],
          great = isle < isles.length && d / length > isles[isle] - 0.04,
          rest = great || (--big <= 0 && W > 7 && length - d > 3);
        let k = great ? 1.12 + 0.3 * R() : rest ? 0.74 + 0.18 * R() : 0.42 + 0.2 * R();
        if (rest) big = 3 + Math.floor(R() * 3);
        if (great) isle++;
        d += 0.8 * (last.k + k) + (great || last.great ? 0.22 + 0.14 * R() : 0.22 + 0.42 * R());
        list.push({ d, k, rest, great });
      }
    }
    if (list.length > 2 && list[list.length - 1].d - length > 0.6) list.pop();
    const last = list[list.length - 1];
    last.rest = last.great = false;
    last.k = Math.min(last.k, 0.6);
    {
      const q = length / last.d;
      for (const p of list) {
        [p.n, p.off] = spot(p.d * q);
        if (far && !p.great) p.off += (R() - 0.5) * 0.3;
      }
    }
    let h = 0.2;
    for (const p of list) {
      const [x, z] = T.place(m.s + p.off, p.n),
        w = L.at(x, z),
        y0 = g(x, z),
        yaw = Math.atan2(-T.tz[m.s], T.tx[m.s]) + (R() - 0.5) * 1.6;
      h = clamp(h + (R() - 0.5) * 0.1, 0.13, 0.27);
      const top = Math.max(w === w ? w : y0, y0 + 0.12) + h + (p.great ? 0.16 : p.rest ? 0.12 : 0),
        r = put('step', choose(p.great ? [...K.flat, ...K.slab] : K.flat, x, z), x, z, p.k, { top, yaw });
      r.rest = p.rest;
      r.great = p.great;
      r.stand = standOn(r, shapes[r.shape], (w === w ? w : y0) + 0.05);
      way.stones.push(r);
    }
    ways.push(way);
  }

  // ---- 1b where a brook falls over a step: great blocks stand on its edge and lean on the bank beside it, the water goes between them,
  // over a ledge or two that stick out of the face, and down among what has broken off. (At the brink they may stand on what the maps call a deck or a path: nobody walks off its edge there.)
  const falls = [];
  if (T.typical < 8) {
    const drop = (i) => {
      const [a, b] = T.place(i - 2, 0),
        [c, d] = T.place(i + 2, 0);
      return L.at(a, b) - L.at(c, d);
    };
    for (let i = 6; i < T.N - 6; i++) {
      const d = drop(i);
      if (!(d > 1.1) || falls.some((f) => Math.abs(f.s - i) < 10) || !ways.every((w) => Math.abs(w.s - i) > 8))
        continue;
      let k = i;
      while (k < T.N - 7 && drop(k + 1) > drop(k)) k++;
      const y = (s) => L.at(...T.place(s, 0));
      let a = k,
        b = k;
      while (a > 4 && y(a - 1) - y(a) > 0.1) a--;
      while (b < T.N - 4 && y(b) - y(b + 1) > 0.1) b++;
      falls.push({ s: k, lip: a, foot: b, top: y(a), low: y(b), drop: y(a) - y(b) });
      i = b;
    }
  }
  for (const f of falls) {
    if (f.drop > 5) continue; // a great waterfall: its rock is the cliff's own business
    const set = (s, n, k, list, up, o = {}) => {
        const [x, z] = T.place(s, n);
        if (treeAt(x, z, k * 0.7) || (hard(x, z) && !(s > f.lip - 0.5 && s < f.foot + 1.2))) return;
        let free = true;
        each(x, z, (r) => {
          if (Math.hypot(r.x - x, r.z - z) < (r.k + k) * 0.62) free = false;
        });
        if (!free) return;
        const w = L.at(x, z),
          y = Math.max(g(x, z), w === w ? w : -1e9);
        put('fall', choose(list, x, z), x, z, k, { top: y + up, ky: 1, ...o });
      },
      len = f.foot - f.lip,
      j = () => (R() - 0.5) * 0.5;
    set(f.lip + 0.2 + j(), -2.6 + j(), 1.05, K.block, 0.78);
    set(f.lip + 0.4 + j(), 2.7 + j(), 1.2, K.block, 0.95);
    set(f.lip + 0.1, 0.5 + j(), 0.5, K.block, 0.16); // the edge, and the stone that parts the water
    set(f.lip + len * 0.45, -1.0 + j(), 0.72, K.flat, 0.16);
    set(f.lip + len * 0.62, 0.9 + j(), 0.8, K.flat, 0.14);
    set(f.lip + len * 0.5, -3.1 + j(), 0.9, K.block, 0.3);
    set(f.lip + len * 0.55, 3.2 + j(), 1.0, K.block, 0.3); // ledges in it, blocks beside it
    for (let k = 0; k < 7; k++)
      set(
        f.lip + len * (0.15 + 0.75 * R()),
        (R() - 0.5) * 5.2,
        0.34 + 0.3 * R(),
        R() < 0.5 ? K.flat : K.slab,
        0.1 + 0.12 * R(),
      );
    set(f.foot + 0.3, -2.5 + j(), 0.8, K.block, 0.42);
    set(f.foot + 0.9, 2.3 + j(), 0.95, K.block, 0.5);
    set(f.foot + 0.7, 0.2 + j(), 0.45, K.block, 0.14);
    for (let k = 0; k < 11; k++)
      set(
        f.foot + 0.4 + 4.2 * R() ** 1.3,
        (R() - 0.5) * 7.5,
        0.24 + 0.42 * R() ** 2,
        R() < 0.6 ? K.shard : K.block,
        0.02 + 0.26 * R(),
      ); // what fell
    for (let k = 0; k < 5; k++)
      set(f.lip - 0.8 - 4 * R(), (R() - 0.5) * 6.5, 0.26 + 0.3 * R(), K.flat, 0.02 + 0.14 * R());
  }

  for (let pass = 0; pass < 2; pass++) {
    const o = T.riffle.slice();
    for (let i = 1; i < T.N - 1; i++) T.riffle[i] = (o[i - 1] + 2 * o[i] + o[i + 1]) / 4;
  }
  // ---- 2 big boulders in groups, half in the water; the smaller ones lie round and behind them
  const wide = T.typical > 6,
    size = wide ? 1 : 0.62;
  const ring = (x, z, k, n, role, list, [a, b], o = {}) => {
    const i = T.at(x, z, O);
    if (!i) return;
    const tx = O.tx,
      tz = O.tz;
    for (let t = 0, done = 0; t < n * 4 && done < n; t++) {
      const q = a + (b - a) * R() ** 1.6,
        w = (R() - 0.5) * 4.4,
        d = (k + q) * (0.8 + 0.5 * R() ** 2),
        c = Math.cos(w),
        s = Math.sin(w),
        X = x + (tx * c - tz * s) * d,
        Z = z + (tz * c + tx * s) * d;
      if (!room(X, Z, q, o.lap ?? 0.3)) continue;
      put(role, choose(list, X, Z), X, Z, q, o);
      done++;
    }
  }; // mostly downstream of it
  for (const w of ways)
    for (const r of w.stones)
      if (r.great)
        ring(r.x, r.z, r.k, 4 + Math.floor(R() * 3), 'rock', [...K.block, ...K.flat], [0.2, 0.46], { lap: 0.1 });
  const away = (s, x = 0) => ways.every((w) => Math.abs(w.s - s) > 3.4 + x);
  for (let s = 6; s < T.N - 6; s += T.typical * (wide ? 0.3 : 1.1) * (0.55 + 0.9 * R())) {
    const i = Math.round(s),
      q = R() < 0.5 ? -1 : 1,
      mid = R() < (wide ? 0.3 : 0.18) + 0.25 * T.riffle[i],
      e = q > 0 ? T.hi[i] : T.lo[i],
      n = q * (mid ? e * (0.15 + 0.6 * R()) : e + (R() - 0.62) * 1.5 * size);
    if (!away(s, 1.2)) continue;
    const k = size * (0.7 + 0.95 * R() ** 1.6),
      [x, z] = T.place(s, n);
    if (steep(x, z) > 1.3 || !room(x, z, k)) continue;
    put('boulder', choose(K.block, x, z), x, z, k, { sink: 0.06 + 0.1 * R() });
    if (R() < 0.6) {
      const a = R() * TAU,
        k2 = k * (0.55 + 0.35 * R()),
        X = x + Math.cos(a) * (k + k2) * 0.84,
        Z = z + Math.sin(a) * (k + k2) * 0.84;
      if (away(T.at(X, Z, O)?.s ?? s, 0.6) && room(X, Z, k2, 0.4))
        put('boulder', choose(K.block, X, Z), X, Z, k2, { sink: 0.1 * R() });
    }
    ring(x, z, k, 3 + Math.floor(R() * 4), 'rock', [...K.block, ...K.flat], [0.24 * size + 0.04, 0.55 * size]);
  }
  // ---- 3 slabs at the edge: plates that lie at the waterline and lean a little into the stream
  for (let s = 10; s < T.N - 10; s += T.typical * (wide ? 0.62 : 2) * (0.5 + R())) {
    const i = Math.round(s),
      q = R() < 0.5 ? -1 : 1,
      k = size * (0.85 + 0.75 * R()),
      [x, z] = T.place(s, q * ((q > 0 ? T.hi[i] : T.lo[i]) - 0.25 + 0.5 * R()));
    if (!away(s, k) || steep(x, z) > 0.75 || !room(x, z, k * 0.8, 0.2)) continue;
    put('slab', choose(K.slab, x, z), x, z, k, { ky: 0.9 + 0.3 * R(), sink: -0.03 });
  }
  // ---- 4 rocks that stand in the riffles and break the water
  for (let i = 4; i < T.N - 4; i++) {
    const n = T.riffle[i] ** 1.5 * T.width[i] * (wide ? 0.075 : 0.42);
    for (let c = Math.floor(n + R()); c > 0; c--) {
      const k = (wide ? 0.22 : 0.13) + 0.42 * size * R() ** 2.4,
        [x, z] = T.place(i + R(), -T.lo[i] + T.width[i] * R());
      if (!room(x, z, k, 0.05)) continue;
      const w = L.at(x, z),
        s = choose(R() < 0.6 ? K.block : K.flat, x, z),
        up = -0.05 + 0.3 * R() * (0.4 + k);
      if (w === w) put('riffle', s, x, z, k, { top: w + up });
    }
  }
  // ---- 5 what fell out of a steep bank: broken, sharp, thickest at its foot
  for (let i = 4; i < T.N - 4; i++)
    for (const q of [-1, 1]) {
      const e = q > 0 ? T.hi[i] : T.lo[i],
        [u, v] = T.place(i, q * (e + 1.6)),
        st = steep(u, v, 1.2);
      if (st < 0.62) continue;
      const n = smooth(0.62, 1.2, st) * 0.95 * (T.bend[i] * q < 0 ? 1.3 : 0.8);
      for (let c = Math.floor(n + R()); c > 0; c--) {
        const k = 0.18 + (0.62 * size + 0.1) * R() ** 2.2,
          [x, z] = T.place(i + R(), q * (e - 0.9 + 2.7 * R() ** 1.3));
        if (!away(i, 0.2) || steep(x, z) > 1.9 || !room(x, z, k, 0.25)) continue;
        put('talus', choose(R() < 0.75 ? K.shard : K.block, x, z), x, z, k, { sink: 0.05 + 0.08 * R() });
      }
    }

  // ---- what each is like where it lies: how dark and wet, the line where it leaves the water (for the wake), what a body feels
  const solids = [];
  for (const r of rocks) {
    const s = shapes[r.shape],
      w = r.water;
    T.at(r.x, r.z, O);
    r.flow = [O.tx, O.tz];
    r.riffle = O.riffle;
    r.wake = w > -1e3 && r.top > w - 0.12 ? waterline(r, s, Math.min(w, r.top - 0.04), O.tx, O.tz) : null;
    if (r.wake) r.wake.over = r.top - w;
    const list = r.top - r.ground > 0.1 ? solidsOf(r, s, r.low) : [];
    solids.push(...list);
  }
  // how much of the ground is cobbles: in riffles all over, at bends on the inside up to a hand's breadth over the water, some along every edge
  const gravel = (x, z, o = O) => {
    const d = L.shore(x, z);
    if (d < -5) return 0;
    const w = L.at(x, z) - g(x, z);
    if (!(w > -0.5) || !T.at(x, z, o)) return 0;
    const inside = o.bend * Math.sign(o.n) > 0 ? smooth(0.1, 0.45, Math.abs(o.bend)) : 0,
      edge = Math.abs(Math.abs(o.n) - o.half);
    const bar = inside * smooth(o.half * 0.3, o.half * 0.8, Math.abs(o.n)) * smooth(-0.42, -0.12, w),
      rim = 0.42 * Math.exp((-edge * edge) / 1.4) * smooth(-0.22, -0.02, w);
    return clamp(Math.max(bar, rim, d > 0 ? 0.14 + 0.86 * o.riffle : 0), 0, 1);
  };
  return { site: bundle.site, level: L, stream: T, shapes, rocks, ways, falls, solids, gravel };
}
export { BLOCK };
