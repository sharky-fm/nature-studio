// The wood of the gibbon's trees as plain arrays: limbs as round tubes that grow out of their parents in a collar, buttresses, torn-up roots,
// twigs. No three.js and no page, so a worker can make it too. js/world/grove-draw.js draws the small groves with it, js/world/rainforest/ the big one.
//   tube(B, limb, { near, tree, parent, skins })   buttress(B, root, tree, groundAt, near)   plateOf(tree, R)   twig(B, at, dir, length, r, layer)
import { ridge } from './grove-plan.js';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t,
  sm = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
export const LAYER = { oak: 0, poplar: 1, beech: 2 },
  TAU = Math.PI * 2;

// arrays that grow: position, normal, uv, colour, bark or leaf, index; near wood also has `graft`: where it lies on the bark of its
// parent (uv there) and how much of that bark is seen instead of its own (1 at the foot of a collar)
export class Buf {
  constructor(v, graft = false) {
    this.g = graft ? new Float32Array(v * 3) : null;
    this.n = 0;
    this.m = 0;
    this.p = new Float32Array(v * 3);
    this.q = new Float32Array(v * 3);
    this.u = new Float32Array(v * 2);
    this.c = new Float32Array(v * 3);
    this.b = new Float32Array(v * 4);
    this.i = new Uint32Array(v * 6);
  }
  room(v, i) {
    if ((this.n + v) * 2 > this.u.length)
      for (const k of ['p', 'q', 'u', 'c', 'b', 'g'])
        if (this[k]) {
          const a = new Float32Array(this[k].length * 2);
          a.set(this[k]);
          this[k] = a;
        }
    if (this.m + i > this.i.length) {
      const a = new Uint32Array(this.i.length * 2);
      a.set(this.i);
      this.i = a;
    }
  }
  v(x, y, z, nx, ny, nz, u, v, r, g, b, b0, b1, b2, b3) {
    const n = this.n++,
      i = n * 3,
      j = n * 4;
    this.p[i] = x;
    this.p[i + 1] = y;
    this.p[i + 2] = z;
    this.q[i] = nx;
    this.q[i + 1] = ny;
    this.q[i + 2] = nz;
    this.u[n * 2] = u;
    this.u[n * 2 + 1] = v;
    this.c[i] = r;
    this.c[i + 1] = g;
    this.c[i + 2] = b;
    this.b[j] = b0;
    this.b[j + 1] = b1;
    this.b[j + 2] = b2;
    this.b[j + 3] = b3;
    return n;
  }
  t(a, b, c) {
    this.i[this.m++] = a;
    this.i[this.m++] = b;
    this.i[this.m++] = c;
  }
}

// ---------------------------------------------------------------- wood
// The middle line a limb is drawn along: its rings [x, y, z, r, metres along], the frame n, b, t of each, and how many corners it has.
// Where it runs straight, points are left out (never more than `tol` off the middle line). from: it begins there (behind its collar).
export function spine(l, near, { parentR = 0, from = 0 } = {}) {
  const P = l.pts,
    n = P.length / 4,
    trunk = l.kind === 'trunk' || (l.storey === -1 && l.kind === 'limb'),
    tol = near ? 0.009 : 0.035,
    r0 = P[3],
    at = [],
    along = [0];
  let last = 0;
  for (let i = 1, s = 0; i < n; i++)
    along.push((s += Math.hypot(P[i * 4] - P[i * 4 - 4], P[i * 4 + 1] - P[i * 4 - 3], P[i * 4 + 2] - P[i * 4 - 2])));
  const put = (i) => at.push([P[i * 4], P[i * 4 + 1], P[i * 4 + 2], P[i * 4 + 3], along[i]]),
    put2 = (d) => {
      let i = 1;
      while (i < n - 1 && along[i] < d) i++;
      const u = (d - along[i - 1]) / (along[i] - along[i - 1]),
        a = i * 4 - 4;
      at.push([
        mix(P[a], P[a + 4], u),
        mix(P[a + 1], P[a + 5], u),
        mix(P[a + 2], P[a + 6], u),
        mix(P[a + 3], P[a + 7], u),
        d,
      ]);
      last = along[i] - d < 0.06 ? i : i - 1;
    };
  if (from) put2(from);
  else put(0);
  if (!from && near && parentR)
    for (const d of [parentR * 0.8, parentR * 1.05 + r0 * 0.6, parentR * 1.1 + r0 * 2.2])
      if (d < along[n - 1] * 0.5) put2(d);
  for (let i = last + 1; i < n; i++) {
    if (i < n - 1) {
      const o = at[at.length - 1],
        x = P[i * 4 + 4] - o[0],
        y = P[i * 4 + 5] - o[1],
        z = P[i * 4 + 6] - o[2],
        q = x * x + y * y + z * z;
      let off = 0;
      for (let j = i; j > last; j--) {
        const a = P[j * 4] - o[0],
          b = P[j * 4 + 1] - o[1],
          c = P[j * 4 + 2] - o[2],
          t = (a * x + b * y + c * z) / q;
        off = Math.max(off, Math.hypot(a - x * t, b - y * t, c - z * t));
      }
      if (off < tol && Math.sqrt(q) < (near ? 1.7 : 3.2) && !(trunk && along[i] < 2.6 && near)) continue;
    }
    put(i);
    last = i;
  }
  const big = Math.max(r0, at[1][3]),
    k = near
      ? big > 0.3
        ? 20
        : big > 0.12
          ? 12
          : big > 0.055
            ? 8
            : big > 0.03
              ? 6
              : 5
      : big > 0.3
        ? 9
        : big > 0.12
          ? 6
          : big > 0.05
            ? 4
            : 3,
    S = { l, near, at, k, big, f: l.id * 1.7, fr: [] };
  let nx = 0,
    ny = 1,
    nz = 0;
  {
    const a = at[0],
      b = at[1],
      tl = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (Math.abs(b[1] - a[1]) / tl > 0.9) {
      nx = 1;
      ny = 0;
    }
  }
  for (let i = 0; i < at.length; i++) {
    const a = at[Math.max(0, i - 1)],
      b = at[Math.min(at.length - 1, i + 1)];
    let tx = b[0] - a[0],
      ty = b[1] - a[1],
      tz = b[2] - a[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    let d = nx * tx + ny * ty + nz * tz;
    nx -= d * tx;
    ny -= d * ty;
    nz -= d * tz;
    d = Math.hypot(nx, ny, nz) || 1;
    nx /= d;
    ny /= d;
    nz /= d;
    S.fr.push([nx, ny, nz, ty * nz - tz * ny, tz * nx - tx * nz, tx * ny - ty * nx, tx, ty, tz, (a[3] - b[3]) / tl]);
  }
  return S;
}
// bark pictures round it, and how many of them a metre along it
const barkOn = (big) => {
  const reps = Math.max(1, Math.round((TAU * big * 0.8) / 0.5));
  return [reps, reps / (TAU * Math.max(big * 0.8, 0.02) * 1.7)];
};
// the radius of ring c towards angle w: never quite round
const relief = (S, c, w) =>
  c[3] *
  (!S.near
    ? 1
    : S.l.kind === 'trunk'
      ? 1 + 0.05 * Math.cos(w * 3 + c[4] * 0.35 + S.f) + 0.03 * Math.cos(w * 5 - c[4] * 0.6)
      : c[3] > 0.05
        ? 1 + 0.06 * Math.cos(w * 2 + c[4] * 1.7 + S.f)
        : 1);
// how light the wood is and how much moss it carries, at radius r and s metres along
export function look(l, t, r, s) {
  const dead = t.kind === 'fallen',
    high = l.storey === 9 || l.storey === 4,
    hold = l.kind !== 'trunk' ? sm(0.115, 0.06, r) : 0,
    wet = l.kind === 'trunk' ? Math.exp(-Math.max(0, s - 0.5) / 3) : 0;
  return [
    (0.86 + 0.28 * t.hue) *
      mix(l.kind === 'trunk' ? 0.68 : 0.74, l.kind === 'vine' ? 1.05 : high ? 0.8 : 0.98, hold) *
      (dead ? 0.95 : 1),
    l.kind === 'vine'
      ? 0.25
      : high
        ? 0.15
        : l.kind === 'trunk'
          ? 0.25 + 0.6 * wet
          : dead
            ? 1
            : 0.82 + 0.28 * Math.sin(l.id * 1.7 + s * 1.1),
  ];
}
// The drawn skin of a limb near a place: on(x, y, z) → { gap: metres outside it, and the point of the skin there with its normal }
function skinOf(S, x0, y0, z0) {
  const A = S.at,
    seg = (i, x, y, z) => {
      const a = A[i],
        b = A[i + 1],
        ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        u = clamp(((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1);
      return [u, Math.hypot(x - a[0] - ux * u, y - a[1] - uy * u, z - a[2] - uz * u)];
    },
    o = {},
    st = TAU / S.k;
  let m = 0,
    best = 1e9;
  for (let i = 0; i < A.length - 1; i++) {
    const d = seg(i, x0, y0, z0)[1];
    if (d < best) {
      best = d;
      m = i;
    }
  }
  const lo = Math.max(0, m - 2),
    hi = Math.min(A.length - 2, m + 2);
  return (x, y, z) => {
    let i = lo,
      u = 0,
      d = 1e9;
    for (let j = lo; j <= hi; j++) {
      const q = seg(j, x, y, z);
      if (q[1] < d - 1e-9) {
        i = j;
        u = q[0];
        d = q[1];
      }
    }
    const a = A[i],
      b = A[i + 1],
      F = S.fr[i],
      G = S.fr[i + 1],
      cx = mix(a[0], b[0], u),
      cy = mix(a[1], b[1], u),
      cz = mix(a[2], b[2], u);
    let ox = x - cx,
      oy = y - cy,
      oz = z - cz;
    const l = d || 1e-6;
    ox /= l;
    oy /= l;
    oz /= l;
    const c = ox * mix(F[0], G[0], u) + oy * mix(F[1], G[1], u) + oz * mix(F[2], G[2], u),
      s = ox * mix(F[3], G[3], u) + oy * mix(F[4], G[4], u) + oz * mix(F[5], G[5], u),
      w = (Math.atan2(s, c) + TAU) % TAU,
      j = Math.floor(w / st),
      v = w - j * st,
      R1 = mix(relief(S, a, j * st), relief(S, b, j * st), u),
      R2 = mix(relief(S, a, ((j + 1) % S.k) * st), relief(S, b, ((j + 1) % S.k) * st), u),
      r = (R1 * R2 * Math.sin(st)) / (R1 * Math.sin(v) + R2 * Math.sin(st - v)); // (a flat side between two corners)
    o.gap = d - r;
    o.x = cx + ox * r;
    o.y = cy + oy * r;
    o.z = cz + oz * r;
    o.nx = ox;
    o.ny = oy;
    o.nz = oz;
    o.tx = F[6];
    o.ty = F[7];
    o.tz = F[8];
    o.w = w;
    o.s = mix(a[4], b[4], u);
    o.r = mix(a[3], b[3], u);
    return o;
  };
}
// Where a limb leaves its parent. Every line along its bark runs in a bow into the bark of the parent, as the collar of a real branch
// does: longest below, short in the fork above. → { S: the plain tube that goes on from there, rows: the rings of the bow, from the parent out }
export const COLLAR = { least: 0.024, rows: [0, 0.14, 0.31, 0.52, 0.76, 1] }; // twice as many corners as the tube has;
function collar(l, p, t, skins) {
  const P = l.pts,
    r0 = P[3],
    len = (P.length / 4 - 1) * 0.32;
  let S = skins.get(p);
  if (!S) skins.set(p, (S = spine(p, true)));
  const on = skinOf(S, P[0], P[1], P[2]);
  const q = [0, 0, 0, 0],
    at = (s) => {
      const i = Math.min(P.length / 4 - 2, Math.floor(s / 0.32)),
        u = s / 0.32 - i,
        a = i * 4;
      for (let j = 0; j < 4; j++) q[j] = P[a + j] + (P[a + 4 + j] - P[a + j]) * u;
      return q;
    };
  // the bark lines of the tube, straight back from just outside: where each comes out of the parent
  let mid = 0;
  while (mid < len * 0.4) {
    const c = at(mid);
    if (on(c[0], c[1], c[2]).gap > 0) break;
    mid += 0.01;
  }
  if (mid >= len * 0.4) return null;
  const guess = spine(l, true, { from: mid + r0 * 2.2 }),
    k = guess.k * 2,
    F = guess.fr[0],
    outs = [];
  let far = 0;
  const o = (w) => {
    const c = Math.cos(w),
      s = Math.sin(w);
    return [F[0] * c + F[3] * s, F[1] * c + F[4] * s, F[2] * c + F[5] * s];
  };
  for (let j = 0; j < k; j++) {
    const d = o((j / k) * TAU);
    let s = Math.min(len * 0.45, mid + r0 * 4),
      hit = null;
    for (; s > 0; s -= 0.012) {
      const c = at(s);
      hit = on(c[0] + d[0] * c[3], c[1] + d[1] * c[3], c[2] + d[2] * c[3]);
      if (hit.gap <= 0) break;
    }
    s = Math.max(0, s);
    outs.push(s);
    far = Math.max(far, s);
  }
  const from = far + Math.max(r0 * 2.2, 0.05);
  if (from > len * 0.5) return null;
  const M = spine(l, true, { from });
  M.k = guess.k;
  const G = M.fr[0],
    c1 = M.at[0],
    rows = COLLAR.rows.map(() => []),
    toned = look(l, t, c1[3], from),
    [reps, vs] = barkOn(S.big);
  let w0 = null;
  for (let j = 0; j < k; j++) {
    const w = (j / k) * TAU,
      cs = Math.cos(w),
      sn = Math.sin(w),
      d = [G[0] * cs + G[3] * sn, G[1] * cs + G[4] * sn, G[2] * cs + G[5] * sn],
      R =
        j % 2 ? ((relief(M, c1, w - TAU / k) + relief(M, c1, w + TAU / k)) / 2) * Math.cos(TAU / k) : relief(M, c1, w),
      e = [c1[0] + d[0] * R, c1[1] + d[1] * R, c1[2] + d[2] * R],
      c = at(outs[j]);
    let h = on(c[0] + d[0] * c[3], c[1] + d[1] * c[3], c[2] + d[2] * c[3]);
    const K = [h.x, h.y, h.z];
    let v = d[0] * h.nx + d[1] * h.ny + d[2] * h.nz,
      x = d[0] - v * h.nx,
      y = d[1] - v * h.ny,
      z = d[2] - v * h.nz,
      n = Math.hypot(x, y, z) || 1;
    x /= n;
    y /= n;
    z /= n;
    const a = x * h.tx + y * h.ty + z * h.tz,
      f =
        r0 *
        (0.8 + (a < 0 ? 1.3 : 0.5) * a * a) *
        (1 + 0.12 * Math.sin(w * 2 + l.id) + 0.07 * Math.sin(w * 3 + l.id * 2));
    h = on(K[0] + x * f, K[1] + y * f, K[2] + z * f);
    const sink = Math.min(0.012, 0.003 + h.r * 0.015),
      B0 = [h.x - h.nx * sink, h.y - h.ny * sink, h.z - h.nz * sink],
      N0 = [h.nx, h.ny, h.nz],
      [lit0, moss0] = look(p, t, h.r, h.s);
    let arc = 0,
      px = e[0],
      py = e[1],
      pz = e[2];
    for (let i = rows.length - 1; i >= 0; i--) {
      const u = COLLAR.rows[i],
        g = 1 - u,
        X = [0, 1, 2].map((m) => g * g * B0[m] + 2 * u * g * K[m] + u * u * e[m]),
        N = [0, 1, 2].map((m) => mix(N0[m], d[m], sm(0.06, 1, u))),
        nl = Math.hypot(...N) || 1;
      arc += Math.hypot(X[0] - px, X[1] - py, X[2] - pz);
      [px, py, pz] = X;
      const bl = sm(0.05, 0.95, u),
        gr = 1 - sm(0.12, 0.62, u);
      h = on(X[0], X[1], X[2]);
      w0 ??= h.w;
      const gu = ((w0 + (h.w - w0) - TAU * Math.round((h.w - w0) / TAU)) / TAU) * reps,
        gv = h.s * vs;
      rows[i].push([
        X[0],
        X[1],
        X[2],
        N[0] / nl,
        N[1] / nl,
        N[2] / nl,
        arc,
        mix(lit0, toned[0], bl) * (1 - 0.14 * Math.sin(Math.PI * clamp(u * 1.5, 0, 1))),
        mix(moss0, toned[1], bl),
        gu,
        gv,
        gr,
      ]);
    }
  }
  return { S: M, rows };
}
// One limb as a tube, near with its collar
export function tube(B, l, { near, tree, parent = null, skins = null }) {
  const parentR = parent ? placeR(parent, l.pts) : 0,
    C =
      near && parent && skins && l.kind === 'limb' && l.pts[3] >= COLLAR.least ? collar(l, parent, tree, skins) : null,
    S = C ? C.S : spine(l, near, { parentR }),
    { at, k, big } = S,
    m = at.length,
    r0 = l.pts[3],
    rows = C ? C.rows : [],
    foot = rows.length * (k * 2 + 1);
  B.room(m * (k + 1) + foot, m * k * 6 + foot * 6);
  const [reps, vs] = barkOn(big),
    layer = l.kind === 'vine' ? 0 : (LAYER[tree.species] ?? 0),
    base = B.n;
  const K2 = k * 2;
  for (const R of rows)
    for (let j = 0; j <= K2; j++) {
      const v = R[j % K2],
        n = B.n;
      B.g.set(v.slice(9, 12), n * 3);
      B.v(
        v[0],
        v[1],
        v[2],
        v[3],
        v[4],
        v[5],
        (j / K2) * reps,
        (at[0][4] - v[6]) * vs,
        v[7],
        v[7],
        v[7] * 0.97,
        layer,
        0,
        0,
        1 + 0.4 * v[8],
      );
    }
  for (let i = 0; i < m; i++) {
    const c = at[i],
      [nx, ny, nz, bx, by, bz, tx, ty, tz, slope] = S.fr[i],
      out = c[4] - parentR,
      swell = parent && !C ? 1 + 0.5 * Math.exp(-Math.max(0, out) / Math.max(0.05, r0 * 1.3)) : 1,
      end = i === m - 1 ? 0.35 : 1,
      [lit0, moss] = look(l, tree, c[3], c[4]),
      lit = lit0 * (parent && !C ? 1 - 0.2 * Math.exp(-Math.max(0, out) / 0.12) : 1);
    for (let j = 0; j <= k; j++) {
      const w = ((j % k) / k) * TAU,
        cs = Math.cos(w),
        sn = Math.sin(w),
        ox = nx * cs + bx * sn,
        oy = ny * cs + by * sn,
        oz = nz * cs + bz * sn,
        rr = relief(S, c, w) * swell * end,
        qx = ox + tx * slope,
        qy = oy + ty * slope,
        qz = oz + tz * slope,
        q = 1 / Math.hypot(qx, qy, qz);
      B.v(
        c[0] + ox * rr,
        c[1] + oy * rr,
        c[2] + oz * rr,
        qx * q,
        qy * q,
        qz * q,
        (j / k) * reps,
        c[4] * vs,
        lit,
        lit,
        lit * (l.kind === 'vine' ? 0.85 : 0.97),
        layer,
        0,
        0,
        1 + 0.4 * moss,
      );
    }
  }
  for (const [from, n, q] of [
    [base, rows.length, K2],
    [base + foot, m, k],
  ])
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < q; j++) {
        const a = from + i * (q + 1) + j,
          b = a + q + 1;
        B.t(a, a + 1, b);
        B.t(b, a + 1, b + 1);
      }
  return !!C;
}
// A buttress: a wing of wood from the trunk down to the ground. Its ridge falls in a bow and runs up into the trunk, its sides are
// hollow and uneven, its foot spreads; the grain of the bark follows the ridge. js/move/gibbon-roots.js knows its height and thickness.
export function buttress(B, r, t, groundAt, near) {
  const N = near ? 13 : 5,
    H = near ? [0, 0.22, 0.48, 0.74, 0.92, 1] : [0, 0.5, 1],
    m = H.length * 2 - 1,
    X = new Float64Array((N + 1) * m * 3),
    UV = [],
    base = B.n;
  B.room((N + 1) * m, N * (m - 1) * 6);
  const bend = Math.sin(r.yaw * 7) * 0.3,
    f = r.yaw * 11;
  let arc = 0,
    ly = 0,
    ld = 0;
  for (let i = 0; i <= N; i++) {
    const u = Math.pow(i / N, 1.25),
      d = t.r * 0.45 + r.length * u,
      yaw = r.yaw + bend * u * u,
      dx = Math.sin(yaw),
      dz = Math.cos(yaw),
      cx = t.x + dx * d,
      cz = t.z + dz * d,
      g = Math.min(groundAt(cx, cz), t.y + 0.4),
      off = Math.max(0, d - t.r * 0.78);
    const top =
        r.height * ridge(u) * (1 + 0.07 * Math.sin(u * 17 + f)) +
        0.4 * r.height * Math.exp(-off / 0.13) +
        0.11 * (1 - u * 0.9),
      w = r.thick * (1.15 - 0.7 * u) * (1 + 1.5 * Math.exp(-off / 0.15));
    if (i) arc += Math.hypot(d - ld, g + top - ly);
    ld = d;
    ly = g + top;
    for (let j = 0; j < m; j++) {
      const q = j < H.length ? j : m - 1 - j,
        sd = j < H.length - 1 ? -1 : j > H.length - 1 ? 1 : 0,
        h = H[q],
        y = g - 0.2 + (top + 0.2) * h,
        a =
          sd *
          w *
          (h < 1 ? Math.pow(1 - h, 0.55) * 0.8 + 0.22 + 0.55 * Math.pow(1 - h, 5) : 0) *
          (near ? 1 + 0.15 * Math.sin(h * 7 + u * 9 + f + sd) + 0.1 * Math.sin(h * 3 - u * 21 + f * 2) : 1),
        o = (i * m + j) * 3;
      X[o] = cx + dz * a;
      X[o + 1] = y;
      X[o + 2] = cz - dx * a;
      UV.push(((sd || 1) * (g + top - y)) / 0.5, arc / 0.85, h, y - g);
    }
  }
  const at = (i, j, q) => X[(clamp(i, 0, N) * m + clamp(j, 0, m - 1)) * 3 + q],
    tone = (0.86 + 0.28 * t.hue) * 0.68;
  for (let i = 0; i <= N; i++)
    for (let j = 0; j < m; j++) {
      const a = [0, 1, 2].map((q) => at(i + 1, j, q) - at(i - 1, j, q)),
        b = [0, 1, 2].map((q) => at(i, j + 1, q) - at(i, j - 1, q)),
        n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
        l = Math.hypot(...n) || 1,
        k = (i * m + j) * 4,
        sg =
          (j === H.length - 1
            ? n[1]
            : (j < H.length - 1 ? -1 : 1) * (n[0] * Math.cos(r.yaw) - n[2] * Math.sin(r.yaw))) < 0
            ? -1
            : 1,
        c = tone * (0.6 + 0.4 * sm(0, 0.3, UV[k + 3]));
      B.v(
        at(i, j, 0),
        at(i, j, 1),
        at(i, j, 2),
        (n[0] / l) * sg,
        (n[1] / l) * sg,
        (n[2] / l) * sg,
        UV[k],
        UV[k + 1],
        c,
        c,
        c * 0.97,
        LAYER[t.species],
        0,
        0,
        1 + 0.4 * (0.5 + 0.35 * UV[k + 2] * UV[k + 2] + 0.25 * (1 - sm(0, 0.35, UV[k + 3]))),
      );
    }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < m - 1; j++) {
      const a = base + i * m + j,
        b = a + m;
      B.t(a, a + 1, b);
      B.t(b, a + 1, b + 1);
    }
}
// the torn-up roots of a fallen trunk: a wheel of them round its foot, half in the ground
export function plateOf(t, R) {
  const P = t.trunk.pts,
    o = [P[4], P[5], P[6]],
    l = Math.hypot(P[8] - P[0], P[9] - P[1], P[10] - P[2]),
    a = [(P[8] - P[0]) / l, (P[9] - P[1]) / l, (P[10] - P[2]) / l],
    h = Math.hypot(a[0], a[2]),
    s = [a[2] / h, 0, -a[0] / h],
    u = [(-a[0] * a[1]) / h, h, (-a[2] * a[1]) / h],
    out = [],
    n = 11;
  for (let k = 0; k < n; k++) {
    const w = ((k + R.range(-0.3, 0.3)) / n) * TAU,
      L = t.r * R.range(3, 5.5),
      r = t.r * R.range(0.22, 0.42),
      back = R.range(0.05, 0.5),
      turn = R.range(-0.7, 0.7),
      pts = [];
    for (let i = 0; i <= 5; i++) {
      const v = i / 5,
        e = w + turn * v * v,
        c = Math.cos(e),
        q = Math.sin(e),
        d = L * v;
      pts.push(
        o[0] + (s[0] * c + u[0] * q) * d - a[0] * back * d,
        o[1] + (s[1] * c + u[1] * q) * d - a[1] * back * d - 0.05,
        o[2] + (s[2] * c + u[2] * q) * d - a[2] * back * d,
        r * (1 - 0.85 * v),
      );
    }
    out.push({ id: k, kind: 'limb', storey: -1, pts });
  }
  return out;
}
// a thin twig that carries leaves
export function twig(B, a, d, len, r, layer) {
  const base = B.n;
  B.room(8, 24);
  const sx = Math.abs(d.y) > 0.9 ? 1 : d.z,
    sz = Math.abs(d.y) > 0.9 ? 0 : -d.x,
    q = Math.hypot(sx, sz) || 1;
  for (const [s, w] of [
    [0, r],
    [len, r * 0.45],
  ])
    for (let j = 0; j < 4; j++) {
      const o = ((j % 3) / 3) * TAU,
        c = Math.cos(o),
        n = Math.sin(o),
        ox = (sx / q) * c - d.x * 0.0,
        oy = n * Math.hypot(d.x, d.z),
        oz = (sz / q) * c;
      const ux = ox - d.x * d.y * n,
        uz = oz - d.z * d.y * n;
      B.v(
        a.x + d.x * s + ux * w,
        a.y + d.y * s + oy * w,
        a.z + d.z * s + uz * w,
        ux,
        oy,
        uz,
        j / 3,
        s,
        0.8,
        0.8,
        0.75,
        layer,
        0.4,
        0,
        1,
      );
    }
  for (let j = 0; j < 3; j++) {
    const e = base + j,
      b = e + 4;
    B.t(e, e + 1, b);
    B.t(b, e + 1, b + 1);
  }
}
// the radius of the limb `p` where the first point of another one sits on it
export function placeR(p, Q) {
  const P = p.pts;
  let best = 1e9,
    r = 0;
  for (let i = 0; i < P.length; i += 4) {
    const d = (P[i] - Q[0]) ** 2 + (P[i + 1] - Q[1]) ** 2 + (P[i + 2] - Q[2]) ** 2;
    if (d < best) {
      best = d;
      r = P[i + 3];
    }
  }
  return r;
}
