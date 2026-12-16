// Draws a planned grove (js/world/grove-plan.js), from exactly the points and radii the gibbon holds: round wood with moss on its
// upper side, root flares, ferns on the thick limbs, leaves at the ends of the limbs and above them, never hanging under them, so
// that the way through a storey stays open to the eye.
//
//   const g = growDrawing(plan, { groundAt, shade }); a generator: next() until done, its value is { group, update(camera), dispose() }
//   buildGrove(plan, opt) does it in one go.
//
// Wood and leaves, near and far, in seven batches, so seven draw calls, however many trees. A chunk is a trunk, or one limb with all
// that grows on it; each is near or far on its own and is left out when the camera does not see it. The leaves are cards, close
// by too: in here hundreds of sprays are within arm's reach, too many to draw leaf by leaf (js/world/forest/close-leaves.js does that on
// the app's own trees), and the camera is 4 m behind him.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../render/hooks.js';
import { leafDepth } from '../render/look-materials.js';
import { tileUv } from './forest/spray.js';
import { newMat } from '../render/materials.js';
import { flagShadows } from '../render/shadows.js';
import { ridge, rng } from './grove-plan.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t,
  sm = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
const LAYER = { oak: 0, poplar: 1, beech: 2 },
  TAU = Math.PI * 2,
  NEAR = 9,
  BAND = 1;

// arrays that grow: position, normal, uv, colour, bark or leaf, index; near wood also has `graft`: where it lies on the bark of its
// parent (uv there) and how much of that bark is seen instead of its own (1 at the foot of a collar)
class Buf {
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
  geometry(leaf) {
    const g = new THREE.BufferGeometry(),
      A = (a, k) => new THREE.BufferAttribute(a.slice(0, this.n * k), k);
    g.setAttribute('position', A(this.p, 3));
    g.setAttribute('normal', A(this.q, 3));
    g.setAttribute('uv', A(this.u, 2));
    if (!leaf) g.setAttribute('color', A(this.c, 3));
    if (this.g) g.setAttribute('graft', A(this.g, 3));
    g.setAttribute(leaf ? 'leaf' : 'bark', A(this.b, 4));
    g.setIndex(new THREE.BufferAttribute(this.i.slice(0, this.m), 1));
    return g;
  }
}

// ---------------------------------------------------------------- wood
// The middle line a limb is drawn along: its rings [x, y, z, r, metres along], the frame n, b, t of each, and how many corners it has.
// Where it runs straight, points are left out (never more than `tol` off the middle line). from: it begins there (behind its collar).
function spine(l, near, { parentR = 0, from = 0 } = {}) {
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
function look(l, t, r, s) {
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
function tube(B, l, { near, tree, parent = null, skins = null }) {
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
function buttress(B, r, t, groundAt, near) {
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
function plateOf(t, R) {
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
function twig(B, a, d, len, r, layer) {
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

// moss and lichen on what looks up, broken up by noise; how much is in bark.w (1 = none, 1.4 = thick)
let wood = null;
export function groveWood() {
  return (wood ??= addShaderHook(newMat('bark'), 'grove-moss', (sh) => {
    const swap = (a, b) => {
      if (!sh.fragmentShader.includes(a)) throw new Error('grove: the bark shader has changed: ' + a);
      sh.fragmentShader = sh.fragmentShader.replaceAll(a, b);
    };
    injectAfter(sh, 'vertex', 'common', 'attribute vec3 graft; varying vec3 vGraft;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'vGraft = graft;');
    injectAfter(sh, 'fragment', 'common', 'varying vec3 vGraft;');
    swap(
      'vec3 bN = texture( uBarkN, vec3( vUv, bLayer ) ).rgb;',
      'vec3 bN = texture( uBarkN, vec3( vUv, bLayer ) ).rgb; vec2 gX = dFdx( vGraft.xy ), gY = dFdy( vGraft.xy ); float gK = vGraft.z > 0.0 ? smoothstep( 0.25, 0.75, vGraft.z + ( bN.b - 0.5 ) * 0.5 * ( 1.0 - vGraft.z ) ) : 0.0; if ( gK > 0.0 ) bN = mix( bN, textureGrad( uBarkN, vec3( vGraft.xy, bLayer ), gX, gY ).rgb, gK );',
    );
    swap(
      'vec3 c = texture( uBarkA, vec3( vUv, bLayer ) ).rgb,',
      'vec3 c = gK > 0.0 ? mix( texture( uBarkA, vec3( vUv, bLayer ) ).rgb, textureGrad( uBarkA, vec3( vGraft.xy, bLayer ), gX, gY ).rgb, gK ) : texture( uBarkA, vec3( vUv, bLayer ) ).rgb,',
    );
    swap(
      'vec2 ux = dFdx( vUv ), uy = dFdy( vUv );',
      'vec2 ux = gK > 0.5 ? gX : dFdx( vUv ), uy = gK > 0.5 ? gY : dFdy( vUv );',
    );
    injectAfter(
      sh,
      'fragment',
      'common',
      `float gvH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float gvN( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( gvH( i ), gvH( i + vec3( 1, 0, 0 ) ), f.x ), mix( gvH( i + vec3( 0, 1, 0 ) ), gvH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( gvH( i + vec3( 0, 0, 1 ) ), gvH( i + vec3( 1, 0, 1 ) ), f.x ), mix( gvH( i + vec3( 0, 1, 1 ) ), gvH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      `{ float much = ( vBark.w - 1.0 ) * 2.5; if ( much > 0.02 ) { vec3 w = cameraPosition - vViewPosition * mat3( viewMatrix ); float up = ( vec4( normalize( vNormal ), 0.0 ) * viewMatrix ).y, n = gvN( w * 3.1 ) * 0.6 + gvN( w * 13.0 ) * 0.4, m = smoothstep( 0.42, 0.68, up * 0.34 + much * 0.42 + ( n - 0.5 ) * 0.75 );
      float l = 0.7 + 0.6 * gvN( w * 42.0 ); diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.075, 0.110, 0.026 ), vec3( 0.150, 0.180, 0.055 ), n ) * l, m * 0.9 ); normal = normalize( mix( normal, normalize( vNormal ), m * 0.6 ) ); } }`,
    );
  }));
}

// ---------------------------------------------------------------- leaves: cards as js/world/tree-grow.js makes them
// The app's two leaf materials (js/render/look-materials.js: the outline into the depth buffer first, then its light), but the cards stay until the
// camera is 1.3 m away: nothing is drawn leaf by leaf in their place.
let green = null,
  outline = null;
const STAY = { value: 1.4 };
export function groveLeaf() {
  return (green ??= addShaderHook(newMat('leaf'), 'grove-leaf', (sh) => {
    sh.uniforms.uClose = STAY;
  }));
}
export function groveFirst() {
  return (outline ??= addShaderHook(newMat('leafFirst'), 'grove-first', (sh) => {
    if (!sh.uniforms.uClose) throw new Error('grove: the leaf shader has changed');
    sh.uniforms.uClose = STAY;
  }));
}
// the same batch with the other material, as js/world/tree-look.js outlineOf does it
const firstOf = (b) =>
  Object.create(b, {
    material: { value: groveFirst() },
    renderOrder: { value: b.renderOrder - 2 },
    castShadow: { value: false },
    receiveShadow: { value: false },
    name: { value: b.name + ', outline' },
  });
// the pictures of sprays: [left, tip, right, stem], half a texel and more inside their tile
const cellOf = (name) => {
  const [u, v, w, h] = tileUv(name);
  return [u, v + h - 0.007, u + w, v + 0.002];
};
const SPRAYS = { oak: ['oak0', 'oak1'], poplar: ['tulip0', 'tulip1'], beech: ['beech0', 'beech1'] },
  FERN = cellOf('hickory0'),
  cells = new Map(),
  cellsOf = (species) => cells.get(species) || cells.set(species, SPRAYS[species].map(cellOf)).get(species);
const X = new THREE.Vector3(),
  D = new THREE.Vector3(),
  S = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0),
  E = new THREE.Vector3(1, 0, 0);
function card(B, cell, at, dir, size, roll, rows, up) {
  D.copy(dir).normalize();
  S.crossVectors(D, Math.abs(D.y) > 0.95 ? E : UP)
    .normalize()
    .applyAxisAngle(D, roll);
  B.room(rows * 2 + 2, rows * 6);
  const b = B.n,
    [u0, v0, u1, v1] = cell,
    st = (size * 1.1) / rows,
    nl = Math.hypot(up.x + D.x * 0.5, 1 + D.y * 0.3, up.z + D.z * 0.5),
    nx = (up.x + D.x * 0.5) / nl,
    ny = (1 + D.y * 0.3) / nl,
    nz = (up.z + D.z * 0.5) / nl;
  let x = at.x,
    y = at.y,
    z = at.z;
  for (let r = 0; r <= rows; r++) {
    for (const k of [-1, 1])
      B.v(
        x + S.x * k * size * 0.44,
        y + S.y * k * size * 0.44,
        z + S.z * k * size * 0.44,
        nx,
        ny,
        nz,
        k < 0 ? u0 + 0.004 : u1 - 0.004,
        mix(v1, v0 + 0.004, r / rows),
        0,
        0,
        0,
        up.flex,
        up.hue,
        up.deep,
        up.sun,
      );
    x += D.x * st;
    y += D.y * st;
    z += D.z * st;
    D.y -= 0.22;
    D.normalize();
  }
  for (let r = 0; r < rows; r++) {
    const a = b + r * 2;
    B.t(a, a + 1, a + 2);
    B.t(a + 1, a + 3, a + 2);
  }
}

// shade: in the open the leaves cast shadows of their own; in a closed wood the baked shade of its crowns lies there already (js/render/look.js)
export function* growDrawing(plan, { groundAt, shade = false }) {
  const trees = new Map(plan.trees.map((t) => [t.id, t])),
    chunks = new Map(),
    L = plan.limbs;
  let joined = 0;
  for (const l of L) {
    const t = trees.get(l.tree);
    let q = l;
    while (q.kind === 'limb' && q.parent !== null && L[q.parent] !== t.trunk) q = L[q.parent];
    const k =
      t.id +
      (q === t.trunk || l.kind === 'vine' ? '.trunk' : q.storey === 9 ? `.crown${Math.floor(q.id / 5)}` : '.' + q.id);
    (chunks.get(k) || chunks.set(k, { t, limbs: [], id: k }).get(k)).limbs.push(l);
  }
  const parts = [],
    skins = new Map(),
    cardAt = new THREE.Vector3(),
    dir = new THREE.Vector3();
  for (const c of chunks.values()) {
    const { t } = c,
      B = { nb: new Buf(1200, true), fb: new Buf(400), nl: new Buf(600), fl: new Buf(300) },
      box = new THREE.Box3(),
      R = rng(plan.seed * 977 + parts.length * 31 + 5),
      pics = cellsOf(t.species);
    for (const l of c.limbs)
      for (let i = 0; i < l.pts.length; i += 4) box.expandByPoint(X.set(l.pts[i], l.pts[i + 1], l.pts[i + 2]));
    c.box = box.expandByScalar(1.1);
    const layer = LAYER[t.species],
      hue = t.hue * 0.6;
    const leaf = (x, y, z, dx, dy, dz, size, deep, out) => {
      const sun = clamp(0.3 + 0.75 * sm(5, 19, y - t.y) - deep * 0.2, 0.15, 1),
        q = {
          x: out[0] * 0.8,
          z: out[1] * 0.8,
          flex: 0.07 + 0.06 * R(),
          hue: clamp(hue + R() * 0.45, 0, 1),
          deep,
          sun,
        },
        roll = R.range(-0.65, 0.65);
      cardAt.set(x, y, z);
      dir.set(dx, dy, dz);
      card(B.nl, pics[R() < 0.5 ? 0 : 1], cardAt, dir, size, roll, 2, q);
      far3(x, y, z, size, roll, q);
    };
    // from afar one big spray looks like one giant leaf: three small ones in its place, each turned its own way, of other pictures, some mirrored
    const other = (c) => (R() < 0.5 ? c : [c[2] - 0.008, c[1], c[0] + 0.008, c[3]]),
      far3 = (x, y, z, size, roll, q) => {
        const d = dir.clone().normalize(),
          sx = -d.z,
          sz = d.x,
          l = Math.hypot(sx, sz) || 1;
        for (const [along, side, big] of size < 0.4
          ? [[0, 0, 1]]
          : [
              [0.02, -0.24, 0.6],
              [0.06, 0.26, 0.58],
              [0.42, R.range(-0.14, 0.14), 0.6],
            ]) {
          const k = big * size * R.range(0.88, 1.15);
          cardAt.set(
            x + (d.x * along + (sx / l) * side * 0.5) * size,
            y + (d.y * along + R.range(-0.08, 0.08)) * size,
            z + (d.z * along + (sz / l) * side * 0.5) * size,
          );
          dir.set(d.x + (sx / l) * side * 2.2, d.y + R.range(-0.25, 0.25), d.z + (sz / l) * side * 2.2);
          card(B.fl, other(pics[R() < 0.5 ? 0 : 1]), cardAt, dir, k, roll + R.range(-0.8, 0.8), 1, q);
        }
      };
    let done = 0;
    for (const l of c.limbs) {
      if (++done % 5 === 0) yield;
      const parent = l.parent !== null && l.kind !== 'vine' ? L[l.parent] : null;
      const w = l.kind === 'vine' && l.parent !== null && l.to === undefined ? hanging(l) : l;
      if (tube(B.nb, w, { near: true, tree: t, parent, skins })) joined++;
      tube(B.fb, w, { near: false, tree: t, parent });
      if (l.kind !== 'limb' || t.kind === 'fallen') {
        if (t.kind === 'fallen') fernsOn(l, 5);
        continue;
      }
      const P = l.pts,
        n = P.length / 4,
        crown = l.storey === 9 || l.storey === 4,
        len = (n - 1) * 0.32,
        T = (i, f) => {
          const a = Math.max(0, i - 1) * 4,
            b = Math.min(n - 1, i + 1) * 4,
            x = P[b] - P[a],
            y = P[b + 1] - P[a + 1],
            z = P[b + 2] - P[a + 2],
            q = Math.hypot(x, y, z) || 1;
          return f(x / q, y / q, z / q);
        };
      if (l === t.trunk || l.storey < 0) {
        if (l.storey < 0) fernsOn(l, 1);
        continue;
      }
      const outX = P[(n - 1) * 4] - t.x,
        outZ = P[(n - 1) * 4 + 2] - t.z,
        ol = Math.hypot(outX, outZ) || 1,
        out = [outX / ol, outZ / ol],
        e = (n - 1) * 4;
      // the end: a fan of sprays that goes on where the wood stops
      T(n - 1, (x, y, z) => {
        const k = crown ? 5 : 4;
        for (let i = 0; i < k; i++) {
          const s = ((i - (k - 1) / 2) / k) * 2.1 + R.range(-0.2, 0.2);
          leaf(
            P[e],
            P[e + 1] + 0.02,
            P[e + 2],
            x + z * s,
            Math.max(0, y) * 0.6 + R.range(0.08, 0.5),
            z - x * s,
            (crown ? 0.85 : 0.68) * R.range(0.8, 1.2),
            0.1,
            out,
          );
        }
      });
      // along the outer half, to the sides and up
      const from = crown ? 0.3 : 0.5,
        step = crown ? 0.42 : 0.62;
      let side = R.sign();
      for (let s = len * from; s < len - 0.25; s += step * R.range(0.7, 1.3)) {
        const i = Math.min(n - 1, Math.round(s / 0.32));
        side = -side;
        T(i, (x, y, z) =>
          leaf(
            P[i * 4],
            P[i * 4 + 1] + P[i * 4 + 3] * 0.5,
            P[i * 4 + 2],
            x * 0.65 + z * side * R.range(0.6, 1),
            R.range(0.25, 0.8),
            z * 0.65 - x * side * R.range(0.6, 1),
            (crown ? 0.9 : 0.66) * R.range(0.75, 1.2),
            0.25,
            out,
          ),
        );
      }
      // sprigs that stand up from it, each with a clump over the limb
      const sprigs = Math.floor(len * (crown ? 0.5 : 0.34) + R());
      for (let q = 0; q < sprigs; q++) {
        const i = Math.floor(mix(crown ? 0.25 : 0.34, 0.93, R()) * n),
          r = P[i * 4 + 3];
        if (i < 2 || r > 0.1) continue;
        side = R.sign();
        T(i, (x, y, z) => {
          const d = new THREE.Vector3(
              x * 0.5 + z * side * 0.55,
              R.range(0.75, 1.1),
              z * 0.5 - x * side * 0.55,
            ).normalize(),
            h = R.range(0.45, 0.95);
          twig(B.nb, { x: P[i * 4], y: P[i * 4 + 1], z: P[i * 4 + 2] }, d, h, 0.009, layer);
          const m = crown ? 5 : 4;
          for (let j = 0; j < m; j++) {
            const a = (j / m) * TAU + q;
            leaf(
              P[i * 4] + d.x * h,
              P[i * 4 + 1] + d.y * h,
              P[i * 4 + 2] + d.z * h,
              Math.cos(a) + d.x * 0.7,
              R.range(0.15, 0.75),
              Math.sin(a) + d.z * 0.7,
              (crown ? 0.9 : 0.7) * R.range(0.8, 1.2),
              0.35,
              out,
            );
          }
        });
      }
      if (P[3] > 0.07 && l.storey < 3) fernsOn(l, 1);
    }
    // a hanging vine ends in a curl with a tuft of leaves, has a few on the way and a thinner one wound round it
    function hanging(l) {
      const P = l.pts,
        e = P.length - 4,
        r = P[e + 3],
        a = R() * TAU,
        c = Math.cos(a),
        s = Math.sin(a),
        pts = [...P],
        big = R.range(0.09, 0.14);
      for (let i = 1; i <= 7; i++) {
        const w = (i / 7) * 4.1,
          k = big * (1 - i * 0.06);
        pts.push(
          P[e] + c * k * (1 - Math.cos(w)),
          P[e + 1] - Math.sin(w) * k,
          P[e + 2] + s * k * (1 - Math.cos(w)),
          r * (1 - 0.09 * i),
        );
      }
      const tuft = (x, y, z, n, size) => {
        const a0 = R() * TAU;
        for (let i = 0; i < n; i++) {
          const b = a0 + (i / n) * TAU + R.range(-0.4, 0.4);
          leaf(x, y, z, Math.cos(b), R.range(-0.35, 0.45), Math.sin(b), size * R.range(0.8, 1.2), 0.3, [
            Math.cos(b),
            Math.sin(b),
          ]);
        }
      };
      tuft(P[e], P[e + 1], P[e + 2], 3, 0.3);
      for (let i = 3; i < P.length / 4 - 2; i += 2 + Math.floor(R() * 3))
        tuft(P[i * 4], P[i * 4 + 1], P[i * 4 + 2], 1 + Math.floor(R() * 2), 0.3);
      const b = [],
        n = Math.floor((P.length / 4 - 2) * 3),
        turn = R.sign() * R.range(0.5, 0.8);
      for (let i = 0; i <= n; i++) {
        const j = Math.floor(i / 3),
          u = i / 3 - j,
          k = j * 4,
          w = a + i * turn,
          q = mix(P[k + 3], P[k + 7], u);
        b.push(
          mix(P[k], P[k + 4], u) + Math.cos(w) * q * 1.15,
          mix(P[k + 1], P[k + 5], u),
          mix(P[k + 2], P[k + 6], u) + Math.sin(w) * q * 1.15,
          q * mix(0.6, 0.3, i / n),
        );
      }
      tube(B.nb, { ...l, pts: b }, { near: true, tree: t });
      return { ...l, pts };
    }
    // ferns sit on thick mossy wood: a rosette of fronds
    function fernsOn(l, many) {
      const P = l.pts,
        n = P.length / 4;
      for (let k = 0; k < many; k++) {
        if (many === 1 && R() < 0.35) continue;
        const i = 2 + Math.floor(R() * (n * (many > 1 ? 0.85 : 0.5) - 2)),
          r = P[i * 4 + 3];
        if (!(r > 0.045)) continue;
        const m = 6 + Math.floor(R() * 3),
          a0 = R() * TAU,
          y = P[i * 4 + 1] + r * 0.85,
          size = R.range(0.26, 0.42);
        for (let j = 0; j < m; j++) {
          const a = a0 + (j / m) * TAU + R() * 0.4,
            q = {
              x: Math.cos(a) * 0.3,
              z: Math.sin(a) * 0.3,
              flex: 0.01,
              hue: 0.75 + 0.25 * R(),
              deep: 0.15,
              sun: 0.5,
            };
          cardAt.set(P[i * 4], y, P[i * 4 + 2]);
          dir.set(Math.cos(a) * 0.8, 1.0, Math.sin(a) * 0.8);
          card(B.nl, FERN, cardAt, dir, size * R.range(0.8, 1.15), R.range(-0.2, 0.2), 2, q);
          if (j % 2 === 0) card(B.fl, FERN, cardAt, dir, size * 1.2, 0, 1, q);
        }
      }
    }
    if (t.kind === 'fallen' && c.limbs.includes(t.trunk))
      plateOf(t, R).forEach((l) => {
        tube(B.nb, l, { near: true, tree: t });
        tube(B.fb, l, { near: false, tree: t });
      });
    if (c.limbs.includes(t.trunk))
      for (const r of plan.roots)
        if (r.tree === t.id) {
          buttress(B.nb, r, t, groundAt, true);
          buttress(B.fb, r, t, groundAt, false);
        }
    c.geo = {
      nb: B.nb.geometry(),
      fb: B.fb.geometry(),
      nl: B.nl.n ? B.nl.geometry(true) : null,
      fl: B.fl.n ? B.fl.geometry(true) : null,
    };
    parts.push(c);
    yield;
  }
  // ---- the batches: the near wood in three and the near leaves in two, so that none is too big to be sent to the graphics card within a frame
  const group = new THREE.Group(),
    batch = { nb: [], fb: [], nl: [], fl: [] },
    tris = {},
    SPLIT = { nb: 3, fb: 1, nl: 2, fl: 1 };
  group.name = 'grove';
  for (const [k, material] of [
    ['nb', groveWood()],
    ['fb', groveWood()],
    ['nl', groveLeaf()],
    ['fl', groveLeaf()],
  ]) {
    const all = parts.filter((c) => c.geo[k]),
      total = all.reduce((a, c) => a + c.geo[k].index.count, 0),
      shares = Array.from({ length: SPLIT[k] }, () => []);
    tris[k] = total / 3;
    {
      let a = 0;
      for (const c of all) {
        shares[Math.min(SPLIT[k] - 1, Math.floor((a / total) * SPLIT[k]))].push(c);
        a += c.geo[k].index.count;
      }
    }
    for (const G of shares) {
      let v = 0,
        i = 0;
      for (const c of G) {
        v += c.geo[k].attributes.position.count;
        i += c.geo[k].index.count;
      }
      const b = new THREE.BatchedMesh(G.length, v, i, material),
        id4 = new THREE.Matrix4();
      b.name = 'grove ' + k;
      b.raycast = () => {};
      b.renderOrder = { nb: -9, fb: -8, nl: -6, fl: -5 }[k];
      batch[k].push(b); // before the forest (js/world/forest/index.js: -4 to -1): what they hide of it need not be drawn
      flagShadows(b, k[1] === 'b' ? 'both' : shade ? 'cast' : 'receive');
      if (shade && k[1] === 'l') b.customDepthMaterial = leafDepth(); // (what casts does not receive: cards would speckle themselves)
      for (const c of G) {
        const id = b.addInstance(b.addGeometry(c.geo[k]));
        b.setMatrixAt(id, id4);
        (c.in ||= {})[k] = [b, id];
        c.geo[k].dispose();
        delete c.geo[k];
        yield;
      }
      group.add(b);
      if (k[1] === 'l') group.add(firstOf(b));
      yield;
    }
  }
  const P = new THREE.Vector3();
  let seen = null;
  const update = (camera) => {
    const at = camera.position;
    if (seen && seen.distanceToSquared(at) < 0.25) return;
    (seen ||= new THREE.Vector3()).copy(at);
    for (const c of parts) {
      const d = c.box.clampPoint(at, P).distanceTo(at),
        near = d < NEAR + (c.near ? BAND : -BAND);
      if (near === c.near) continue;
      c.near = near;
      for (const k in c.in) c.in[k][0].setVisibleAt(c.in[k][1], k[0] === 'n' ? near : !near);
    }
  };
  // sends it to the graphics card one batch a frame, unseen (every chunk switched off), so that no single frame carries all of it
  const warm = async (scene, frame) => {
    const M = Object.values(batch).flat();
    for (const b of M) {
      for (let i = 0; i < b.instanceCount; i++) b.setVisibleAt(i, false);
      b.visible = false;
      b.frustumCulled = false;
    }
    scene.add(group);
    for (const b of M) {
      b.visible = true;
      await frame();
      b.visible = false;
    }
    group.removeFromParent();
    for (const b of M) {
      b.visible = true;
      b.frustumCulled = true;
    }
    seen = null;
    for (const c of parts) c.near = undefined;
  };
  const dispose = () => {
    group.removeFromParent();
    for (const b of Object.values(batch).flat()) b.dispose();
  };
  return { group, batches: batch, update, warm, dispose, tris, parts, joined };
}
// the radius of the limb `p` where the first point of another one sits on it
function placeR(p, Q) {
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
export function buildGrove(plan, opt) {
  const g = growDrawing(plan, opt);
  let r;
  do r = g.next();
  while (!r.done);
  return r.value;
}
