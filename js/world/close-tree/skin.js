// The skin of Bark (bark.js) as something to draw: four-cornered patches, all of them on the one smooth surface. Plain arrays; runs in node and in a worker.
//
// Every limb is a sleeve round its middle line, and goes on unbroken under its joints. Where two limbs melt into each other the skin stands out over both sleeves:
// there a net of quads is laid on it (surface nets, cell by cell along the skin), that dips under the sleeves where the melting ends. So there is no hole to sew up,
// whatever meets where, and the net knows the bark of both limbs, so that the bark runs over as well. A thin twig on a limb gets a plain collar instead.
//
//   buildSkin(tree, bark) → { data, quads, n, groups, mid, face, runs }
//     data    Float32Array, 16 numbers a corner (n corners, then empty to a full row), for a texture of four texels (draw.js SKIN_GLSL reads them):
//               x y z vA | xA yA rA vB | xB yB rB mix | packed: way out, along A, along B, light      (A the limb itself, B the limb it meets; x y = the direction round it; v = the bark's
//               own length along it: metres over girth; mix = how much A, and 16 times 0..15: how badly the picture fits there)
//     quads   Uint32Array, 4 corners each (a b in one ring, c d in the next)
//     groups  [{ start, count, x, y, z, r }]   quads that lie together; mid, face: middle and size, way out of each; runs: which of them lie in which small cell
import { sampleShade } from './dress.js';
import { ragged } from './bark.js';
import { clamp, mix, smooth } from './math.js';

const GROUP = 4,
  len = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z); // (Math.hypot is many times slower)
export const NEAR_CELL = 0.3;
// three numbers -1..1 and one 0..1 into one float that survives a float texture: 7 bits each, never a NaN
export const pack = (a, b, c) => {
  const q = (v) => Math.round(clamp(v * 0.5 + 0.5, 0, 1) * 255);
  return q(a) * 65536 + q(b) * 256 + q(c);
};

// coarse: for a whole grove that is seen from some metres: fewer corners round a limb, nets only where thick limbs meet
export function buildSkin(T, B, { coarse = false } = {}) {
  const NET = coarse ? 0.034 : 0.0088,
    COLS = coarse
      ? (r) => (r > 0.2 ? 24 : r > 0.03 ? 12 : 6)
      : (r) => (r > 0.17 ? 40 : r > 0.034 ? 20 : r > 0.0088 ? 10 : 5),
    LEAST = coarse ? 6 : 5;
  const { X, Y, Z, R, TX, TY, TZ, S, NX, NY, NZ, first, last, parent } = B,
    limbs = T.limbs,
    Q = [],
    o = B.contact(),
    shade = T.shade;
  let n = 0,
    D = new Float32Array(1 << 22);
  // the bark's own length along each limb: metres over girth, so that ridges keep their shape as the limb gets thin
  const V = new Float64Array(X.length);
  for (let l = 0; l < limbs.length; l++) V[first[l]] = ((l * 0.618034) % 1) * 4;
  for (let l = 0; l < limbs.length; l++)
    for (let i = first[l] + 1; i <= last[l]; i++)
      V[i] = V[i - 1] + (S[i] - S[i - 1]) / (Math.PI * Math.max(0.004, R[i] + R[i - 1]));
  const dead = (l) => (limbs[l].part === 'stub' ? 1 : 0);
  // where p lies on limb l, looked for from piece i on: piece, share, distance to the skin of this limb alone, direction round it
  const A = { i: 0, u: 0, d: 0, r: 0, g: 0, x: 0, y: 0, v: 0, tx: 0, ty: 0, tz: 0 },
    C = { ...A };
  const own = (l, x, y, z, i, o) => {
    const a = first[l],
      b = last[l] - 1;
    i = clamp(i, a, b);
    let u = 0,
      before = 0;
    for (let g = 0; g < 400; g++) {
      const f0 = (x - X[i]) * TX[i] + (y - Y[i]) * TY[i] + (z - Z[i]) * TZ[i],
        f1 = (x - X[i + 1]) * TX[i + 1] + (y - Y[i + 1]) * TY[i + 1] + (z - Z[i + 1]) * TZ[i + 1];
      if (f0 < 0 && i > a) {
        if (g > 1 && o.was === i - 1) {
          u = 0;
          break;
        }
        o.was = i;
        i--;
        continue;
      }
      if (f1 > 0 && i < b) {
        if (g > 1 && o.was === i + 1) {
          u = 1;
          break;
        }
        o.was = i;
        i++;
        continue;
      }
      if (f0 < 0) before = f0;
      u = f0 <= 0 ? 0 : f1 >= 0 ? 1 : f0 / (f0 - f1 || 1e-9);
      break;
    }
    o.was = -1;
    const j = i + 1,
      e = (P) => P[i] + (P[j] - P[i]) * u,
      dx = x - e(X),
      dy = y - e(Y),
      dz = z - e(Z),
      d = len(dx, dy, dz) || 1e-9;
    let nx = e(NX),
      ny = e(NY),
      nz = e(NZ),
      tx = e(TX),
      ty = e(TY),
      tz = e(TZ);
    const h = len(tx, ty, tz) || 1;
    tx /= h;
    ty /= h;
    tz /= h;
    const q = nx * tx + ny * ty + nz * tz;
    nx -= q * tx;
    ny -= q * ty;
    nz -= q * tz;
    const g = len(nx, ny, nz) || 1;
    nx /= g;
    ny /= g;
    nz /= g;
    o.i = i;
    o.u = u;
    o.r = e(R);
    o.g = B.girth(l, e(S), o.r);
    o.d = d - o.g;
    o.tx = tx;
    o.ty = ty;
    o.tz = tz;
    o.v = e(V) + before / (6.2832 * Math.max(0.004, o.r));
    o.x = (dx * nx + dy * ny + dz * nz) / d;
    const bx = ty * nz - tz * ny,
      by = tz * nx - tx * nz,
      bz = tx * ny - ty * nx;
    o.y = (dx * bx + dy * by + dz * bz) / d;
    return o;
  };
  // in a crotch the skin turns away from a limb's line: there the bark's picture goes on outwards instead of being drawn out
  const turnOff = (l, p) => {
    if (A.d > 0) A.v -= A.d / (6.2832 * Math.max(0.004, A.r));
    if (C.d > 0) {
      const sib = parent[l] !== p,
        s = S[C.i] + (S[C.i + 1] - S[C.i]) * C.u,
        side = sib ? 1 : clamp((s - B.s0[l]) / B.base[l], -1, 1);
      C.v -= (side * C.d) / (6.2832 * Math.max(0.004, C.r));
    }
  };
  // how closed in a place of the skin is (a crotch, under a limb that lies on another)
  const nook = (x, y, z, nx, ny, nz, on) => {
    const u = on ? 0 : Math.min(0, B.field(x, y, z)),
      d = B.field(x + nx * 0.026, y + ny * 0.026, z + nz * 0.026) - u;
    return B.limb < 0 ? 1 : clamp(d / 0.026, 0, 1);
  };
  const put = (x, y, z, nx, ny, nz, l, i, pl, pi, share, bare, r, known = false) => {
    // known: A and C are right already
    if (!known) own(l, x, y, z, i, A);
    const ao = pl >= 0 || r > 0.02 ? nook(x, y, z, nx, ny, nz, pl >= 0) : 1,
      sh = sampleShade(shade, x + nx * 0.2, y + ny * 0.2 + 0.05, z + nz * 0.2);
    let bx = 1,
      by = 0,
      br = 0,
      bv = 0,
      tb = 0;
    if (pl >= 0) {
      if (!known) own(pl, x, y, z, pi, C);
      turnOff(l, pl);
      bx = C.x;
      by = C.y;
      br = C.r;
      bv = C.v;
      tb = pack(C.tx, C.ty, C.tz);
    }
    const f = n * 16;
    if (f + 16 > D.length) {
      const E = new Float32Array(D.length * 2);
      E.set(D);
      D = E;
    }
    D[f] = x;
    D[f + 1] = y;
    D[f + 2] = z;
    D[f + 3] = A.v;
    D[f + 4] = A.x;
    D[f + 5] = A.y;
    D[f + 6] = A.r;
    D[f + 7] = bv;
    D[f + 8] = bx;
    D[f + 9] = by;
    D[f + 10] = br;
    D[f + 11] = bare ? 2 + bare : share;
    D[f + 12] = pack(nx, ny, nz);
    D[f + 13] = pack(A.tx, A.ty, A.tz);
    D[f + 14] = tb;
    D[f + 15] = pack(ao * 2 - 1, sh.sun * 2 - 1, sh.sky * 2 - 1);
    return n++;
  };
  const quad = (a, b, c, d) => Q.push(a, b, c, d);
  // where the bark's picture is drawn out or pushed together over a joint (metres of picture against metres of skin, more than about 1.5 to 1): noted with the corner, the drawing lays
  // curled bark without a direction there
  const strain = (from) => {
    const much = new Map(),
      edge = (a, b) => {
        const f = a * 16,
          g = b * 16,
          L = len(D[f] - D[g], D[f + 1] - D[g + 1], D[f + 2] - D[g + 2]);
        if (L < 0.0012) return;
        let e = 0;
        const share = (D[f + 11] + D[g + 11]) / 2;
        for (const [on, x, r, v] of [
          [share > 0.15, 4, 6, 3],
          [share < 0.85, 8, 10, 7],
        ])
          if (on) {
            const q = (D[f + r] + D[g + r]) / 2,
              w = (len(D[f + x] - D[g + x], D[f + x + 1] - D[g + x + 1], (D[f + v] - D[g + v]) * 6.2832) * q) / L;
            e = Math.max(e, Math.abs(Math.log2(Math.max(0.05, w))));
          }
        for (const c of [a, b]) {
          const m = much.get(c);
          if (m) {
            m[0] += e;
            m[1]++;
          } else much.set(c, [e, 1]);
        }
      };
    for (let q = from; q < Q.length; q += 4) {
      edge(Q[q], Q[q + 1]);
      edge(Q[q], Q[q + 2]);
      edge(Q[q + 3], Q[q + 1]);
      edge(Q[q + 3], Q[q + 2]);
    }
    for (const [c, [e, k]] of much) D[c * 16 + 11] += 16 * Math.round(15 * smooth(0.28, 0.7, e / k));
  };
  // a ring of a sleeve: on the skin of this limb alone
  const ring = (l, i, u, m, off = 0, shrink = 1, bare = 0) => {
    const j = i + 1,
      e = (P) => P[i] + (P[j] - P[i]) * u,
      tx = e(TX),
      ty = e(TY),
      tz = e(TZ),
      h = len(tx, ty, tz),
      cx = e(X) + (tx / h) * off,
      cy = e(Y) + (ty / h) * off,
      cz = e(Z) + (tz / h) * off,
      r = B.girth(l, e(S), e(R)),
      grows = B.dg;
    let nx = e(NX),
      ny = e(NY),
      nz = e(NZ);
    const q = (nx * tx + ny * ty + nz * tz) / h / h;
    nx -= q * tx;
    ny -= q * ty;
    nz -= q * tz;
    const g = len(nx, ny, nz) || 1;
    nx /= g;
    ny /= g;
    nz /= g;
    const bx = (ty * nz - tz * ny) / h,
      by = (tz * nx - tx * nz) / h,
      bz = (tx * ny - ty * nx) / h,
      at = n,
      slope = (R[i] - R[j]) / Math.max(1e-4, S[j] - S[i]) - grows;
    for (let k = 0; k < m; k++) {
      const a = (k / m) * 2 * Math.PI,
        c = Math.cos(a),
        s = Math.sin(a),
        dx = nx * c + bx * s,
        dy = ny * c + by * s,
        dz = nz * c + bz * s;
      let w = r * shrink,
        ux = dx,
        uy = dy,
        uz = dz;
      if (shrink === 1 && r > 0.015) {
        for (let t = 0; t < 2; t++) w += B.swell(l, cx + dx * w, cy + dy * w, cz + dz * w, r) - (w - r);
        ux = dx - B.ex + (tx / h) * slope;
        uy = dy - B.ey + (ty / h) * slope;
        uz = dz - B.ez + (tz / h) * slope;
      } else if (shrink === 1) {
        ux += (tx / h) * slope;
        uy += (ty / h) * slope;
        uz += (tz / h) * slope;
      } else {
        const f = Math.sqrt(Math.max(0, 1 - shrink * shrink));
        ux = dx * shrink + (tx / h) * f;
        uy = dy * shrink + (ty / h) * f;
        uz = dz * shrink + (tz / h) * f;
      }
      const f = len(ux, uy, uz) || 1;
      put(cx + dx * w, cy + dy * w, cz + dz * w, ux / f, uy / f, uz / f, l, i, -1, 0, 1, bare, r);
    }
    return at;
  };
  const join = (a, ma, b, mb) => {
    // two rings, the second with as many corners or half as many
    if (ma === mb) for (let k = 0; k < ma; k++) quad(a + k, a + ((k + 1) % ma), b + k, b + ((k + 1) % ma));
    else
      for (let k = 0; k < mb; k++) {
        const f = a + k * 2,
          g = a + k * 2 + 1,
          h = a + ((k * 2 + 2) % ma),
          c = b + k,
          d = b + ((k + 1) % mb);
        quad(f, g, c, d);
        quad(g, h, d, d);
      }
  };
  const skip = T.marks || [],
    tmp = B.contact(),
    dir = { x: 0, y: 0, z: 0 };
  let trunk = [0, 0];
  for (let l = 0; l < limbs.length; l++) {
    const a = first[l],
      b = last[l],
      p = parent[l],
      bare = dead(l);
    let s1 = 0,
      i = a,
      u = 0,
      m = COLS(R[a]),
      ready = null;
    const thin = p >= 0 && B.base[l] < NET;
    if (p >= 0) {
      // the sleeve begins inside its parent, as late as nothing of it looks out yet: whatever lies over the joint, there is no open end
      const q = B.spot(p, B.s0[l]),
        k = B.k[l],
        far = Math.min(B.length[l] * 0.8, (q.r + k) * 5 + 0.05, Math.max(B.ends[l], 0.05) * 1.6),
        root = limbs[l].part === 'root';
      let pi = q.i;
      const step = Math.max(0.003, q.r * 0.12),
        st = Math.max(0.004, k * 0.2);
      const near = (s) => {
        const c = B.spot(l, s);
        let lo = 9,
          hi = -9;
        for (let g = 0; g < 8; g++) {
          const e = (g / 8) * 6.2832,
            nx = NX[c.i],
            ny = NY[c.i],
            nz = NZ[c.i],
            bx = TY[c.i] * nz - TZ[c.i] * ny,
            by = TZ[c.i] * nx - TX[c.i] * nz,
            bz = TX[c.i] * ny - TY[c.i] * nx,
            r = c.r;
          own(
            p,
            c.x + (nx * Math.cos(e) + bx * Math.sin(e)) * r,
            c.y + (ny * Math.cos(e) + by * Math.sin(e)) * r,
            c.z + (nz * Math.cos(e) + bz * Math.sin(e)) * r,
            pi,
            C,
          );
          pi = C.i;
          lo = Math.min(lo, C.d);
          hi = Math.max(hi, C.d);
        }
        return [lo, hi];
      };
      if (root) s1 = Math.min(q.r * 0.4, far);
      else {
        for (let s = step; s < far && near(s)[1] < -q.r * 0.12; s += step) s1 = s;
        if (s1 === 0) s1 = Math.min(step, far) * 0.5;
      }
      if (thin && !root) {
        let s = Math.max(s1, q.r * 0.8);
        for (; s < far; s += st) if (near(s)[0] >= k * 1.02) break;
        ready = B.spot(l, Math.min(s, far));
      }
      const c = B.spot(l, s1);
      i = c.i;
      u = c.u;
      m = COLS(R[c.i]);
    }
    const q0 = Q.length;
    let was = ring(l, i, u, m, 0, 1, bare),
      wm = m;
    if (p >= 0) join(ring(l, i, u, m, 0, 0.3, bare), m, was, m); // its beginning is closed, well inside
    if (ready) {
      const mc = COLS(R[ready.i]);
      collar(
        l,
        p,
        ring(l, ready.i, ready.u, mc, 0, 1, bare),
        mc,
        ready.i,
        bare,
        S[ready.i] + (S[ready.i + 1] - S[ready.i]) * ready.u,
      );
    }
    // ---- the sleeve itself
    let s = s1;
    const end = S[b];
    while (s < end - 1e-4) {
      const r = R[i] + (R[i + 1] - R[i]) * u;
      {
        const fork = s < B.ends[l] - 1e-4;
        let j = i;
        while (j < b && S[j] < s + (fork ? 0.004 : 0.012)) j++;
        s = Math.min(
          end,
          r > 0.02 ? Math.min(S[j], s + clamp(r * 0.9, 0.05, 0.11)) : S[j],
          fork
            ? Math.min(
                B.ends[l],
                s + Math.max(0.004, (B.ends[l] - s1) * (coarse ? 0.5 : B.base[l] > 0.02 ? 0.14 : 0.26)),
              )
            : 1e9,
        );
      }
      if (end - s < 0.02) s = end;
      while (i < b - 1 && S[i + 1] < s) i++;
      u = clamp((s - S[i]) / (S[i + 1] - S[i] || 1), 0, 1);
      const want = COLS(R[i] + (R[i + 1] - R[i]) * u),
        m2 = want < wm && wm > LEAST ? wm / 2 : wm,
        at = ring(l, i, u, m2, 0, 1, bare);
      join(was, wm, at, m2);
      was = at;
      wm = m2;
    }
    // ---- the end: rounded where it lives, broken off where it is dead
    const r = R[b];
    for (const [f, h] of bare
      ? [
          [0.82, 0.1],
          [0.45, -0.15],
          [0.02, 0.05],
        ]
      : [
          [0.92, 0.38],
          [0.6, 0.8],
          [0.02, 0.99],
        ]) {
      const at = ring(l, b - 1, 1, wm, h * r, f, bare ? 2 : 0);
      join(was, wm, at, wm);
      was = at;
    }
    if (l === 0) trunk = [q0, Q.length];
  }
  function collar(l, p, from, m, i0, bare, s0) {
    const k = B.k[l],
      root = limbs[l].part === 'root',
      st = Math.max(0.0014, k * (m > 10 ? 0.13 : m > 6 ? 0.2 : 0.3)),
      rows = m > 10 ? 14 : m > 6 ? 9 : 5,
      paths = [];
    let pi = B.spot(p, B.s0[l]).i,
      long = 0;
    for (let j = 0; j < m; j++) {
      const f = (from + j) * 16;
      tmp.x = D[f];
      tmp.y = D[f + 1];
      tmp.z = D[f + 2];
      if (!B.settle(tmp.x, tmp.y, tmp.z, tmp)) {
        B.field(tmp.x, tmp.y, tmp.z);
      }
      dir.x = -TX[i0];
      dir.y = -TY[i0];
      dir.z = -TZ[i0];
      const path = [D[f], D[f + 1], D[f + 2]];
      let gone = 0,
        pj = pi,
        over = 0;
      const most = Math.max(k * 4.5, s0 * 1.4);
      for (let g = 0; g < 220; g++) {
        const w = B.walk(tmp, dir, st);
        gone += w;
        path.push(tmp.x, tmp.y, tmp.z);
        own(p, tmp.x, tmp.y, tmp.z, pj, C);
        pj = C.i;
        const cd = C.d - B.swell(p, tmp.x, tmp.y, tmp.z, C.g);
        if (tmp.limb !== l) over += w;
        if ((g > 2 && over > 0 && (cd < 2.5e-4 || over > k)) || gone > most || w < st * 0.1) break;
      }
      paths.push(path);
      long = Math.max(long, gone);
    }
    let was = from;
    const R0 = B.base[l];
    for (let r = 1; r <= rows; r++) {
      const at = n;
      for (let j = 0; j < m; j++) {
        const P = paths[j],
          c = P.length / 3 - 1,
          g = (r / rows) * c,
          a = Math.min(c - 1, Math.floor(g)) * 3,
          u = g - a / 3,
          x = mix(P[a], P[a + 3] ?? P[a], u),
          y = mix(P[a + 1], P[a + 4] ?? P[a + 1], u),
          z = mix(P[a + 2], P[a + 5] ?? P[a + 2], u);
        if (!B.settle(x, y, z, o)) {
          o.x = x;
          o.y = y;
          o.z = z;
        }
        own(p, o.x, o.y, o.z, pi, C);
        own(l, o.x, o.y, o.z, i0, A);
        const share = r === rows ? 0 : smooth(-0.3, 0.3, (C.d - A.d) / k),
          sink = r === rows ? 0.0012 : 0;
        put(o.x - o.nx * sink, o.y - o.ny * sink, o.z - o.nz * sink, o.nx, o.ny, o.nz, l, i0, p, pi, share, 0, R0);
      }
      join(was, m, at, m);
      was = at;
    }
  }
  // ---- the nets over the joints
  const SIDE = 112,
    vals = new Float32Array(SIDE ** 3),
    mark = new Int32Array(SIDE ** 3),
    cellV = new Int32Array(SIDE ** 3),
    cellM = new Int32Array(SIDE ** 3),
    V8 = new Float64Array(8),
    EDGE = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7],
    S2 = SIDE * SIDE;
  let turn = 0;
  function net(l, p, k) {
    // l: the limb that matters (A), p: what it melts into (B)
    const j = B.spot(p, B.s0[l]),
      big = B.base[l] > 0.034,
      want = Math.max(0.0022, k / (coarse ? 3.6 : big ? 6.5 : B.base[l] > 0.017 ? 4.2 : 3.2)),
      reach = Math.min((j.r + k) * 3.2 + 0.02, Math.max(0.02, B.length[l])),
      h = Math.max(want, (reach * 2) / (SIDE - 4)),
      sib = B.parent[l] !== p,
      c0 = B.spot(l, sib ? B.base[l] : j.r * 0.8),
      gx = c0.x - (SIDE / 2) * h,
      gy = c0.y - (SIDE / 2) * h,
      gz = c0.z - (SIDE / 2) * h,
      me = ++turn,
      stack = [];
    const i0 = B.spot(l, sib ? B.base[l] * 2 : j.r + k).i,
      j0 = sib ? B.spot(p, B.base[p] * 2).i : j.i;
    let li = i0,
      pi = j0;
    const val = (i) => {
      if (mark[i] === me) return vals[i];
      mark[i] = me;
      const z = Math.floor(i / S2),
        y = Math.floor(i / SIDE) % SIDE,
        x = i % SIDE,
        d = B.field(gx + x * h, gy + y * h, gz + z * h);
      return (vals[i] = d > 1e8 ? h * 3 : d);
    };
    const onMark = (x, y, z) => {
      if (!B.marks.length || !B.marked[o.limb]) return false;
      for (const M of B.marks) {
        const a = x - M.x,
          b = y - M.y,
          c = z - M.z;
        if (
          a * a + b * b + c * c < M.far2 &&
          len((a * M.tx + b * M.ty + c * M.tz) / M.tall, (a * M.bx + b * M.by + c * M.bz) / M.r) < 1.5 &&
          a * M.nx + b * M.ny + c * M.nz > -0.3
        )
          return true;
      }
      return false;
    };
    let out = 0;
    const least = Math.max(0.0004, k * 0.006),
      apart = (x, y, z) => {
        own(l, x, y, z, i0, A);
        li = A.i;
        const a = A.d - B.swell(l, x, y, z, A.g);
        own(p, x, y, z, j0, C);
        pi = C.i;
        const c = C.d - B.swell(p, x, y, z, C.g);
        out = Math.min(a, c);
        return (c - a) / k;
      }; // -1 .. 1 where the two melt; out: how far that stands out over both sleeves
    const seed = (x, y, z) => {
      if (!B.settle(x, y, z, o)) return;
      if ((o.limb !== l && o.limb !== p) || Math.abs(apart(o.x, o.y, o.z)) > 1) return;
      const a = Math.floor((o.x - gx) / h),
        b = Math.floor((o.y - gy) / h),
        c = Math.floor((o.z - gz) / h);
      if (a > 1 && b > 1 && c > 1 && a < SIDE - 3 && b < SIDE - 3 && c < SIDE - 3)
        stack.push((c * SIDE + b) * SIDE + a);
    };
    for (let q = 0; q < 6; q++) {
      const c = B.spot(l, (sib ? 0 : j.r * 0.5) + (q / 5) * (k * 2.2 + B.base[l] * 2 + j.r * 0.6));
      for (let g = 0; g < 8; g++) {
        const e = (g / 8) * 6.2832 + q,
          nx = NX[c.i],
          ny = NY[c.i],
          nz = NZ[c.i],
          bx = TY[c.i] * nz - TZ[c.i] * ny,
          by = TZ[c.i] * nx - TX[c.i] * nz,
          bz = TX[c.i] * ny - TY[c.i] * nx,
          r = c.r * 1.2;
        seed(
          c.x + (nx * Math.cos(e) + bx * Math.sin(e)) * r,
          c.y + (ny * Math.cos(e) + by * Math.sin(e)) * r,
          c.z + (nz * Math.cos(e) + bz * Math.sin(e)) * r,
        );
      }
    }
    const cells = [],
      NB = [1, -1, SIDE, -SIDE, S2, -S2],
      WALL = [0xaa, 0x55, 0xcc, 0x33, 0xf0, 0x0f],
      LIM = 9000;
    while (stack.length && cells.length < LIM) {
      const c = stack.pop();
      if (cellM[c] === me) continue;
      cellM[c] = me;
      cellV[c] = -1;
      const x = c % SIDE,
        y = Math.floor(c / SIDE) % SIDE,
        z = Math.floor(c / S2);
      if (x < 1 || y < 1 || z < 1 || x > SIDE - 3 || y > SIDE - 3 || z > SIDE - 3) continue;
      let n2 = 0,
        sx = 0,
        sy = 0,
        sz = 0,
        below = 0,
        in8 = 0;
      for (let a = 0; a < 8; a++) {
        const v = (V8[a] = val(c + (a & 1) + ((a >> 1) & 1) * SIDE + (a >> 2) * S2));
        if (v < 0) {
          below++;
          in8 |= 1 << a;
        }
      }
      if (below === 0 || below === 8) continue;
      for (let e = 0; e < 24; e += 2) {
        const a = EDGE[e],
          b = EDGE[e + 1],
          va = V8[a],
          vb = V8[b];
        if (va < 0 === vb < 0) continue;
        const t = va / (va - vb),
          d = b - a;
        sx += (a & 1) + (d === 1 ? t : 0);
        sy += ((a >> 1) & 1) + (d === 2 ? t : 0);
        sz += (a >> 2) + (d === 4 ? t : 0);
        n2++;
      }
      const px = gx + (x + sx / n2) * h,
        py = gy + (y + sy / n2) * h,
        pz = gz + (z + sz / n2) * h;
      if (!B.settle(px, py, pz, o, 8, 1.5e-4) || len(o.x - px, o.y - py, o.z - pz) > h * 0.6) {
        const g = len(B.gx, B.gy, B.gz) || 1;
        o.x = px;
        o.y = py;
        o.z = pz;
        o.nx = B.gx / g;
        o.ny = B.gy / g;
        o.nz = B.gz / g;
        o.limb = B.limb;
      }
      // where a third limb is nearer than one of these two, the net of that pair has the place
      let dl = 9,
        dp = 9,
        dn = 9;
      for (let q = 0; q < B.n; q++) {
        const m = B.aL[q],
          d = B.aD[q];
        if (m === l) dl = d;
        else if (m === p) dp = d;
        else if (d < dn && (parent[m] === p || parent[m] === l || m === parent[l] || m === parent[p])) dn = d;
      }
      const over = (Math.max(dl, dp) - dn) / k;
      if (over > 0.3) continue;
      const ap = apart(o.x, o.y, o.z),
        w = Math.abs(ap);
      if (
        (out < least && over < -0.5) ||
        w > 1.14 ||
        (o.limb !== l && o.limb !== p && (sib || w > 0.6)) ||
        onMark(o.x, o.y, o.z)
      )
        continue;
      const sink =
        Math.min(0.0028, k * 0.12) *
        Math.max(
          smooth(0.85, 1.08, w),
          smooth(0.02, 0.22, over),
          over < -0.5 ? 0.25 * smooth(least * 2.2, least, out) : 0,
        );
      cellV[c] = put(
        o.x - o.nx * sink,
        o.y - o.ny * sink,
        o.z - o.nz * sink,
        o.nx,
        o.ny,
        o.nz,
        l,
        li,
        p,
        pi,
        smooth(-0.34, 0.34, ap),
        0,
        0.03,
        true,
      );
      cells.push(c);
      for (let d = 0; d < 6; d++)
        if (cellM[c + NB[d]] !== me && (in8 & WALL[d]) !== 0 && (in8 & WALL[d]) !== WALL[d]) stack.push(c + NB[d]); // on through the walls the skin goes through
    }
    // a quad for every edge of the grid that goes through the skin
    const q00 = Q.length,
      at = (i) => (cellM[i] === me ? cellV[i] : -1);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i],
        a = val(c) < 0;
      for (let e = 0; e < 3; e++) {
        const d = e === 0 ? 1 : e === 1 ? SIDE : S2,
          u = e === 0 ? SIDE : e === 1 ? S2 : 1,
          v = e === 0 ? S2 : e === 1 ? 1 : SIDE;
        if (a === val(c + d) < 0) continue;
        const q0 = at(c - u - v),
          q1 = at(c - v),
          q2 = at(c - u);
        if (q0 >= 0 && q1 >= 0 && q2 >= 0) quad(q0, q1, q2, cellV[c]);
      }
    }
    strain(q00);
  }
  for (let l = 0; l < limbs.length; l++) {
    const p = parent[l];
    if (p < 0) continue;
    if (B.base[l] >= NET) net(l, p, B.k[l]);
    for (let m = l + 1; m < limbs.length; m++)
      if (
        parent[m] === p &&
        B.base[m] >= NET &&
        B.base[l] >= NET &&
        Math.abs(B.s0[l] - B.s0[m]) <= (B.base[l] + B.base[m]) * 2.2
      )
        net(l, m, Math.min(B.k[l], B.k[m]));
  }
  // ---- holes and scars: a round patch of its own, finer; the sleeve under it is left out
  if (skip.length) {
    const inside = (M, f) => {
      const x = D[f] - M.x,
        y = D[f + 1] - M.y,
        z = D[f + 2] - M.z,
        bx = M.ny * M.tz - M.nz * M.ty,
        by = M.nz * M.tx - M.nx * M.tz,
        bz = M.nx * M.ty - M.ny * M.tx;
      const u = (x * M.tx + y * M.ty + z * M.tz) / M.tall,
        v = (x * bx + y * by + z * bz) / M.r;
      return x * M.nx + y * M.ny + z * M.nz < -0.25 ? 9 : len(u, v) / ragged(M, u, v);
    };
    for (const M of skip) {
      let w = 0;
      for (let q = 0; q < Q.length; q += 4) {
        if (q >= trunk[1]) {
          for (let k = 0; k < 4; k++) Q[w++] = Q[q + k];
          continue;
        }
        let c = 9;
        const v = [0, 1, 2, 3].map((k) => Q[q + k] * 16),
          f = n * 16 + 16;
        for (let g = 0; g < 25; g++) {
          const a = (g % 5) / 4,
            b = Math.floor(g / 5) / 4;
          for (let k = 0; k < 3; k++)
            D[f + k] =
              (D[v[0] + k] * (1 - a) + D[v[1] + k] * a) * (1 - b) + (D[v[2] + k] * (1 - a) + D[v[3] + k] * a) * b;
          c = Math.min(c, inside(M, f));
        }
        if (c < 1.0) continue;
        for (let k = 0; k < 4; k++) Q[w++] = Q[q + k];
      }
      Q.length = w;
      const out = 1.75 + 0.13 / Math.min(M.r, M.tall),
        bx = M.ny * M.tz - M.nz * M.ty,
        by = M.nz * M.tx - M.nx * M.tz,
        bz = M.nx * M.ty - M.ny * M.tx,
        m = 32;
      let was = -1;
      const i = B.spot(M.limb, 1).i;
      for (const c of [
        0.0005,
        0.2,
        0.36,
        0.5,
        0.62,
        0.73,
        0.83,
        0.92,
        1.0,
        1.08,
        1.17,
        1.27,
        1.4,
        1.58,
        1.8,
        mix(1.8, out, 0.5),
        out,
      ]) {
        const at = n;
        for (let j = 0; j < m; j++) {
          const a = (j / m) * 6.2832,
            e = 1 - Math.min(1, c * c),
            dent = M.deep * e * e * (3 - 2 * e),
            f = c > 1.2 ? Math.min(1, (1.2 + (c - 1.2) * 0.6) / c) : 1,
            g0 =
              c < 1.7
                ? ragged(M, Math.cos(a), Math.sin(a))
                : mix(ragged(M, Math.cos(a), Math.sin(a)), 1, smooth(1.7, out, c)),
            s = Math.cos(a) * c * g0 * (M.r > M.tall * 0.5 ? 1 : f),
            t = Math.sin(a) * c * g0;
          let x = M.x + M.tx * s * M.tall + bx * t * M.r,
            y = M.y + M.ty * s * M.tall + by * t * M.r,
            z = M.z + M.tz * s * M.tall + bz * t * M.r;
          own(M.limb, x, y, z, i, C);
          // from the plane of the mark in to the round of the trunk, then down the dent
          const g = C.d + dent,
            hx = X[C.i] + (X[C.i + 1] - X[C.i]) * C.u,
            hy = Y[C.i] + (Y[C.i + 1] - Y[C.i]) * C.u,
            hz = Z[C.i] + (Z[C.i + 1] - Z[C.i]) * C.u,
            hl = len(x - hx, y - hy, z - hz) || 1;
          x -= ((x - hx) / hl) * g;
          y -= ((y - hy) / hl) * g;
          z -= ((z - hz) / hl) * g;
          if (!B.settle(x, y, z, o, 16)) {
            o.x = x;
            o.y = y;
            o.z = z;
            o.nx = M.nx;
            o.ny = M.ny;
            o.nz = M.nz;
          }
          const last = c === out ? 0.0015 : 0;
          put(
            o.x - o.nx * last,
            o.y - o.ny * last,
            o.z - o.nz * last,
            o.nx,
            o.ny,
            o.nz,
            M.limb,
            C.i,
            -1,
            0,
            1,
            c < 1.02 ? (M.kind === 'hole' ? 3 : 1) : 0,
            0.3,
          );
          if (c < 1 && M.kind === 'hole') {
            const q = n * 16 - 1,
              deep = 1 - 0.9 * smooth(1, 0.45, c);
            D[q] = pack(deep * 2 - 1, deep - 1, deep - 1);
          }
        }
        if (was >= 0) join(was, m, at, m);
        was = at;
      }
    }
  }
  // ---- every quad with its face outwards; its middle, size and way out, for picking the ones near him
  const N = Q.length / 4,
    mid = new Float32Array(N * 4),
    face = new Int8Array(N * 4);
  for (let q = 0; q < N; q++) {
    const a = Q[q * 4] * 16,
      b = Q[q * 4 + 1] * 16,
      c = Q[q * 4 + 2] * 16,
      d = Q[q * 4 + 3] * 16,
      ux = D[b] - D[a] + D[d] - D[c],
      uy = D[b + 1] - D[a + 1] + D[d + 1] - D[c + 1],
      uz = D[b + 2] - D[a + 2] + D[d + 2] - D[c + 2],
      vx = D[c] - D[a] + D[d] - D[b],
      vy = D[c + 1] - D[a + 1] + D[d + 1] - D[b + 1],
      vz = D[c + 2] - D[a + 2] + D[d + 2] - D[b + 2],
      h = D[a + 12],
      nx = Math.floor(h / 65536) - 127.5,
      ny = (Math.floor(h / 256) % 256) - 127.5,
      nz = (h % 256) - 127.5;
    if ((uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz < 0) {
      let t = Q[q * 4];
      Q[q * 4] = Q[q * 4 + 1];
      Q[q * 4 + 1] = t;
      t = Q[q * 4 + 2];
      Q[q * 4 + 2] = Q[q * 4 + 3];
      Q[q * 4 + 3] = t;
    }
    for (let k = 0; k < 3; k++) mid[q * 4 + k] = (D[a + k] + D[b + k] + D[c + k] + D[d + k]) / 4;
    mid[q * 4 + 3] = Math.max(len(ux, uy, uz), len(vx, vy, vz)) / 2;
    face[q * 4] = nx;
    face[q * 4 + 1] = ny;
    face[q * 4 + 2] = nz;
  }
  // ---- sorted into blocks of some metres, for leaving out what is not in the picture
  const cell = new Map();
  for (let q = 0; q < N; q++) {
    const f = Q[q * 4] * 16,
      h = `${Math.floor(D[f] / GROUP)},${Math.floor(D[f + 1] / GROUP)},${Math.floor(D[f + 2] / GROUP)}`;
    let e = cell.get(h);
    if (!e) cell.set(h, (e = []));
    e.push(q);
  }
  const quads = new Uint32Array(N * 4),
    mid2 = new Float32Array(N * 4),
    face2 = new Int8Array(N * 4),
    groups = [];
  let w = 0;
  for (const e of cell.values()) {
    // inside a block, by small cells, so that those near him are found quickly
    const g = { start: w, count: e.length, x: 0, y: 0, z: 0, r: 0 },
      lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9],
      K = new Float64Array(e.length),
      f = (v) => Math.floor(v / NEAR_CELL);
    e.forEach((q, i) => {
      K[i] =
        ((f(mid[q * 4]) & 1023) * 1048576 + (f(mid[q * 4 + 1]) & 1023) * 1024 + (f(mid[q * 4 + 2]) & 1023)) * 1048576 +
        i;
    });
    K.sort();
    for (const kk of K) {
      const q = e[kk % 1048576];
      for (let k = 0; k < 4; k++) {
        quads[w * 4 + k] = Q[q * 4 + k];
        mid2[w * 4 + k] = mid[q * 4 + k];
        face2[w * 4 + k] = face[q * 4 + k];
      }
      for (let c = 0; c < 3; c++) {
        lo[c] = Math.min(lo[c], mid[q * 4 + c]);
        hi[c] = Math.max(hi[c], mid[q * 4 + c]);
      }
      w++;
    }
    g.x = (lo[0] + hi[0]) / 2;
    g.y = (lo[1] + hi[1]) / 2;
    g.z = (lo[2] + hi[2]) / 2;
    g.r = len(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + 0.12;
    groups.push(g);
  }
  // runs of quads in the same small cell: [x, y, z (cell), first, how many]
  const runs = [];
  const f = (v) => Math.floor(v / NEAR_CELL);
  for (const g of groups)
    for (let q = g.start; q < g.start + g.count;) {
      const x = f(mid2[q * 4]),
        y = f(mid2[q * 4 + 1]),
        z = f(mid2[q * 4 + 2]);
      let e = q + 1;
      while (e < g.start + g.count && f(mid2[e * 4]) === x && f(mid2[e * 4 + 1]) === y && f(mid2[e * 4 + 2]) === z) e++;
      runs.push(x, y, z, q, e - q);
      q = e;
    }
  return {
    n,
    data: D.slice(0, Math.ceil((n * 16) / 8192) * 8192),
    quads,
    groups,
    mid: mid2,
    face: face2,
    runs: Int32Array.from(runs),
  };
}
