// One tree that can be looked at and run on from 4 cm away, as plain data; runs in node and in a worker, the same every time.
//
//   growCloseTree({ seed, kind, height, at, groundAt, sun }) → {
//     kind, seed, at, height,
//     limbs    [{ id, parent, s0, order, tree, kind, pts }] for js/move/limbs.js: pts [x, y, z, r, ...] in the world, root to tip, down to 4 mm. limbs[id].id === id;
//              parent = the limb it grows from (-1 the trunk), s0 = how far along that one. The trunk is limbs[0]. kind 'trunk' | 'limb'; part 'root' or 'stub' where it is one
//     twigs, leaves, fruit    dress.js: what is finer than that, drawn, and bends
//     marks    [{ kind 'hole' | 'scar', limb, x, y, z, nx, ny, nz, r, tall, deep }]   where the skin is dented (bark.js and the drawing read the same list)
//     anchors  { start, hole, fork, touch }   places worth knowing: { x, y, z, limb, s }
//   }
import { KINDS } from './kinds.js';
import { growSkeleton } from './skeleton.js';
import { dress } from './dress.js';
import { rng, clamp, mix, smooth } from './math.js';

export function growCloseTree({
  seed = 1,
  kind = 'oak',
  height = 0,
  at = { x: 0, y: 0, z: 0 },
  groundAt = null,
  sun = null,
  tree = 0,
  leaves = true,
} = {}) {
  const K = KINDS[kind],
    S = growSkeleton(K, { seed }),
    R = rng(seed * 131 + 7),
    H = height || K.H;
  let top = 0;
  for (let i = 0; i < S.n; i++) top = Math.max(top, S.y[i]);
  const sc = H / top,
    thin = K.tip,
    fit = (r) => r * clamp(H / K.H, 0.6, 1.3),
    ground = groundAt || (() => at.y),
    limbs = [];
  const rad = new Float32Array(S.n);
  for (let i = 0; i < S.n; i++) rad[i] = Math.max(thin, fit(S.r(i)));
  // ---- limbs: at every fork the thicker and straighter child goes on, the other one begins a limb of its own
  const todo = [{ from: 0, parent: -1, s0: 0, order: 0 }];
  for (let q = 0; q < todo.length; q++) {
    const T = todo[q],
      id = limbs.length,
      J = T.parent < 0 ? [0] : [S.up[T.from], T.from],
      L = { id, parent: T.parent, j0: 0, order: T.order, tree, kind: T.parent < 0 ? 'trunk' : 'limb', pts: null, J };
    let i = J[J.length - 1];
    for (;;) {
      const m = S.main[i],
        s = S.side[i];
      if (m < 0 && s < 0) break;
      let on = m < 0 ? s : m,
        off = m < 0 ? -1 : s;
      if (off >= 0) {
        const c = (k) => S.dx[k] * S.dx[i] + S.dy[k] * S.dy[i] + S.dz[k] * S.dz[i];
        if (S.area[off] * (0.5 + 0.5 * c(off)) > S.area[on] * (0.5 + 0.5 * c(on))) {
          const t = on;
          on = off;
          off = t;
        }
        todo.push({ from: off, parent: id, order: T.order + 1, at: J.length - 1 });
      }
      J.push(on);
      i = on;
    }
    L.at0 = T.at ?? 0;
    limbs.push(L);
  }
  // ---- their lines: thick old wood has grown its kinks out, thin wood keeps them; a child follows where its parent went
  const px = (i) => S.x[i] * sc,
    py = (i) => S.y[i] * sc,
    pz = (i) => S.z[i] * sc;
  for (const L of limbs) {
    const J = L.J,
      n = J.length,
      P = new Float64Array(n * 4);
    for (let k = 0; k < n; k++) {
      P[k * 4] = px(J[k]);
      P[k * 4 + 1] = py(J[k]);
      P[k * 4 + 2] = pz(J[k]);
      P[k * 4 + 3] = k || L.parent < 0 ? rad[J[k]] : rad[J[1]] * 1.04;
    }
    for (let it = 0; it < 4; it++) {
      let a0 = P[0],
        a1 = P[1],
        a2 = P[2],
        a3 = P[3];
      for (let k = 1; k < n - 1; k++) {
        const o = k * 4,
          w = 0.5 * K.even * clamp(P[o + 3] / 0.03 - it * 0.22, it ? 0 : 0.35, 1);
        const b0 = P[o],
          b1 = P[o + 1],
          b2 = P[o + 2],
          b3 = P[o + 3];
        P[o] += w * ((a0 + P[o + 4]) / 2 - b0);
        P[o + 1] += w * ((a1 + P[o + 5]) / 2 - b1);
        P[o + 2] += w * ((a2 + P[o + 6]) / 2 - b2);
        P[o + 3] += 0.5 * ((a3 + P[o + 7]) / 2 - b3);
        a0 = b0;
        a1 = b1;
        a2 = b2;
        a3 = b3;
      }
    }
    if (L.parent >= 0) {
      const p = limbs[L.parent].line,
        o = L.at0 * 4,
        ex = p[o] - P[0],
        ey = p[o + 1] - P[1],
        ez = p[o + 2] - P[2];
      for (let k = 0; k < n; k++) {
        const f = Math.exp(-k * 0.5);
        P[k * 4] += ex * f;
        P[k * 4 + 1] += ey * f;
        P[k * 4 + 2] += ez * f;
      }
      P[0] = p[o];
      P[1] = p[o + 1];
      P[2] = p[o + 2];
      const most = Math.max(thin, p[o + 3] * 0.9);
      for (let k = 0; k < n; k++) P[k * 4 + 3] = Math.min(P[k * 4 + 3], most);
    }
    for (let k = n - 2; k >= 0; k--) P[k * 4 + 3] = Math.max(P[k * 4 + 3], P[k * 4 + 7]);
    L.line = P;
  }
  // ---- a limb that has come to lie on another
  const touch = lean(limbs, R);
  // ---- soft curves through the joints; how far along its parent a limb begins
  for (const L of limbs) {
    const c = curve(L.line, L.order ? 0 : 1);
    L.pts = c.pts;
    L.along = c.at;
    L.s0 = L.parent < 0 ? 0 : limbs[L.parent].along[L.at0];
  }
  // a limb that leaves its parent where that is still inside what carries it, has grown from the thicker one
  const cut = new Set();
  for (const L of limbs) {
    if (cut.has(L.parent)) {
      const q = nearOn(limbs[L.parent], L.pts[0], L.pts[1], L.pts[2]);
      L.s0 = q.s;
      L.pts[0] = q.x;
      L.pts[1] = q.y;
      L.pts[2] = q.z;
    }
    for (let g = 0; g < 4 && L.parent > 0; g++) {
      const up = limbs[limbs[L.parent].parent];
      let P = L.pts,
        q = nearOn(up, P[0], P[1], P[2]);
      if (q.d > q.r * 1.05) break;
      while (P.length > 12 && nearOn(up, P[4], P[5], P[6]).d < q.r * 0.5) P = P.slice(4);
      q = nearOn(up, P[0], P[1], P[2]);
      P[0] = q.x;
      P[1] = q.y;
      P[2] = q.z;
      L.pts = P;
      L.parent = up.id;
      L.s0 = q.s;
      for (let k = 3; k < P.length; k += 4) P[k] = Math.min(P[k], q.r * 0.9);
      cut.add(L.id);
      const far = Math.hypot(P[4] - P[0], P[5] - P[1], P[6] - P[2]),
        n = Math.ceil(far / 0.14);
      if (n > 1) {
        const m = [];
        for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) m.push(mix(P[k], P[k + 4], i / n));
        L.pts = [...m, ...P.slice(4)];
      }
    }
  }
  for (const L of limbs) if (L.parent >= 0) L.order = limbs[L.parent].order + 1;
  // the foot: the trunk goes on into the ground and swells towards it
  const T = limbs[0];
  {
    const P = T.pts,
      n = P.length / 4,
      r0 = fit(K.trunk);
    for (let k = 0; k < n; k++) {
      const y = P[k * 4 + 1];
      P[k * 4 + 3] *= 1 + 0.16 * Math.exp(-Math.max(0, y) / 0.5);
    }
    const low = [];
    for (const y of [-0.7, -0.35]) low.push(P[0] - 0.0 * y, y, P[2], r0 * (1.16 - y * 0.1));
    T.pts = [...low, ...P];
    for (const L of limbs) if (L.parent === 0) L.s0 += 0.7;
  }
  for (const L of limbs) {
    delete L.J;
    delete L.line;
    delete L.at0;
    delete L.along;
    delete L.j0;
    delete L.box;
    delete L.bough;
    delete L.was;
  }
  const stubs = addStubs(limbs, S, sc, rad, fit, R),
    marks = addMarks(limbs, K, R, stubs),
    roots = addRoots(limbs, K, fit, R, at, ground);
  // ---- into the world
  for (const L of limbs) {
    delete L.box;
    const P = L.pts;
    for (let k = 0; k < P.length; k += 4) {
      P[k] += at.x;
      P[k + 1] += at.y;
      P[k + 2] += at.z;
    }
    for (let k = 0; k < P.length; k++) P[k] = Math.round(P[k] * 1e5) / 1e5;
  }
  for (const m of marks) {
    m.x += at.x;
    m.y += at.y;
    m.z += at.z;
  }
  const out = { kind, seed, at: { x: at.x, y: at.y, z: at.z }, height: H, limbs, marks, anchors: {} },
    spot = (l, s) => {
      const p = along(limbs[l], s);
      return { x: p[0], y: p[1], z: p[2], limb: l, s };
    };
  const fork = limbs.find((l) => l.parent === 0 && l.part === undefined);
  out.anchors = {
    start: spot(0, 1.4),
    fork: fork && spot(0, fork.s0),
    hole: marks.find((m) => m.kind === 'hole') || null,
    touch: touch && { limb: touch[0], on: touch[1] },
  };
  if (leaves) Object.assign(out, dress(limbs, K, { kind, seed, at, sun }));
  else Object.assign(out, { twigs: null, leaves: null, fruit: null, shade: null });
  return out;
}

// x, y, z, r and the direction at s metres along a limb
export function along(L, s) {
  const P = L.pts;
  let d = 0;
  for (let a = 0; a + 4 < P.length; a += 4) {
    const l = Math.hypot(P[a + 4] - P[a], P[a + 5] - P[a + 1], P[a + 6] - P[a + 2]);
    if (d + l >= s || a + 8 >= P.length) {
      const u = clamp((s - d) / (l || 1), 0, 1);
      return [0, 1, 2, 3]
        .map((k) => P[a + k] + (P[a + 4 + k] - P[a + k]) * u)
        .concat([(P[a + 4] - P[a]) / l, (P[a + 5] - P[a + 1]) / l, (P[a + 6] - P[a + 2]) / l]);
    }
    d += l;
  }
  return [P[0], P[1], P[2], P[3], 0, 1, 0];
}
// the nearest place on a limb's middle line
function nearOn(L, x, y, z) {
  const P = L.pts,
    o = { d: 1e9 };
  let s = 0;
  for (let a = 0; a + 4 < P.length; a += 4) {
    const ux = P[a + 4] - P[a],
      uy = P[a + 5] - P[a + 1],
      uz = P[a + 6] - P[a + 2],
      l = Math.hypot(ux, uy, uz) || 1e-9,
      t = clamp(((x - P[a]) * ux + (y - P[a + 1]) * uy + (z - P[a + 2]) * uz) / (l * l), 0, 1),
      d = Math.hypot(x - P[a] - ux * t, y - P[a + 1] - uy * t, z - P[a + 2] - uz * t);
    if (d < o.d)
      Object.assign(o, {
        d,
        s: s + l * t,
        r: P[a + 3] + (P[a + 7] - P[a + 3]) * t,
        x: P[a] + ux * t,
        y: P[a + 1] + uy * t,
        z: P[a + 2] + uz * t,
      });
    s += l;
  }
  return o;
}
export const lengthOf = (L) => {
  const P = L.pts;
  let d = 0;
  for (let a = 0; a + 4 < P.length; a += 4) d += Math.hypot(P[a + 4] - P[a], P[a + 5] - P[a + 1], P[a + 6] - P[a + 2]);
  return d;
};

// A soft line (centripetal Catmull-Rom) through the joints, with a point about every 1.6 radii, not closer than 6 cm (thin wood 10), not farther than 16: { pts, at: metres along at every joint }
function curve(P) {
  const n = P.length / 4,
    pts = [P[0], P[1], P[2], P[3]],
    at = [0];
  let d = 0;
  for (let k = 0; k < n - 1; k++) {
    const b = k * 4,
      c = b + 4,
      a = k ? b - 4 : -1,
      e = k < n - 2 ? c + 4 : -1,
      L = Math.hypot(P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2]),
      m = Math.max(1, Math.round(L / clamp(P[b + 3] * 1.6, P[b + 3] < 0.012 ? 0.1 : 0.06, 0.16))),
      la = a < 0 ? L : Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]),
      le = e < 0 ? L : Math.hypot(P[e] - P[c], P[e + 1] - P[c + 1], P[e + 2] - P[c + 2]);
    const t0 = [0, 1, 2].map((q) =>
        a < 0
          ? P[c + q] - P[b + q]
          : ((((P[b + q] - P[a + q]) / la) * L + ((P[c + q] - P[b + q]) / L) * la) / (la + L)) * L,
      ),
      t1 = [0, 1, 2].map((q) =>
        e < 0
          ? P[c + q] - P[b + q]
          : ((((P[c + q] - P[b + q]) / L) * le + ((P[e + q] - P[c + q]) / le) * L) / (le + L)) * L,
      );
    for (let i = 1; i <= m; i++) {
      const u = i / m,
        u2 = u * u,
        u3 = u2 * u,
        o = pts.length;
      for (let q = 0; q < 3; q++)
        pts.push(
          (2 * u3 - 3 * u2 + 1) * P[b + q] +
            (u3 - 2 * u2 + u) * t0[q] +
            (3 * u2 - 2 * u3) * P[c + q] +
            (u3 - u2) * t1[q],
        );
      pts.push(mix(P[b + 3], P[c + 3], u));
      d += Math.hypot(pts[o] - pts[o - 4], pts[o + 1] - pts[o - 3], pts[o + 2] - pts[o - 2]);
    }
    at.push(d);
  }
  return { pts, at };
}

const boxOf = (P) => {
  const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (let i = 0; i < P.length; i += 4)
    for (let k = 0; k < 3; k++) {
      const v = P[i + k];
      if (v < b[k]) b[k] = v;
      if (v > b[k + 3]) b[k + 3] = v;
    }
  return b;
};
// Two limbs of different boughs that pass close: the thinner is laid on the thicker, as old crowns have it. → [thin, thick] or null
function lean(limbs, R) {
  const bough = (l) => {
    while (limbs[l].order > 1) l = limbs[l].parent;
    return l;
  };
  let best = null;
  const A = limbs.filter(
      (l) => l.order >= 2 && l.order < 4 && l.line.length > 28 && l.line[3] < 0.05 && l.line[3] > 0.012,
    ),
    B = limbs.filter((l) => l.order >= 1 && l.order < 4 && l.line[3] > 0.022);
  for (const l of new Set([...A, ...B])) {
    l.box = boxOf(l.line);
    l.bough = bough(l.id);
  }
  for (const a of A)
    for (const b of B) {
      if (a === b || a.bough === b.bough) continue;
      const p = a.box,
        q = b.box;
      if (
        p[0] > q[3] + 0.5 ||
        q[0] > p[3] + 0.5 ||
        p[1] > q[4] + 0.5 ||
        q[1] > p[4] ||
        p[2] > q[5] + 0.5 ||
        q[2] > p[5] + 0.5
      )
        continue;
      for (let i = 12; i < a.line.length - 4; i += 4)
        for (let k = 4; k < b.line.length - 8; k += 4) {
          const d = Math.hypot(a.line[i] - b.line[k], a.line[i + 1] - b.line[k + 1], a.line[i + 2] - b.line[k + 2]),
            w = d - a.line[i + 3] - b.line[k + 3];
          if (w > 0.45 || w < 0 || a.line[i + 3] < 0.007 || b.line[k + 3] < 0.016 || a.line[i + 1] < b.line[k + 1])
            continue;
          const v = w - b.line[k + 3] * 4;
          if (!best || v < best.v) best = { v, a, b, i, k };
        }
    }
  if (!best) return null;
  const { a, b, i, k } = best,
    P = a.line,
    Q = b.line;
  a.was = P.slice();
  // the point of b under a's joint i, then a's joint goes onto it from above and its neighbours follow softly
  const dx = P[i] - Q[k],
    dy = Math.max(0.02, P[i + 1] - Q[k + 1]),
    dz = P[i + 2] - Q[k + 2],
    l = Math.hypot(dx, dy, dz),
    want = P[i + 3] + Q[k + 3] - 0.0015,
    mx = Q[k] + (dx / l) * want - P[i],
    my = Q[k + 1] + (dy / l) * want - P[i + 1],
    mz = Q[k + 2] + (dz / l) * want - P[i + 2];
  const shift = (x, y, z) => {
    for (let j = 4; j < P.length; j += 4) {
      const f = j <= i ? smooth(0, 1, j / i) : 1;
      P[j] += x * f;
      P[j + 1] += y * f;
      P[j + 2] += z * f;
    }
  };
  shift(mx, my, mz);
  for (let it = 0; it < 5; it++) {
    // and lifted until it nowhere goes into the other, or let down until it lies on it
    const A = curve(P, 0).pts,
      B = curve(Q, 0).pts;
    let gap = 9;
    for (let m = 8; m < A.length; m += 4)
      for (let q = 0; q + 4 < B.length; q += 4) {
        const ux = B[q + 4] - B[q],
          uy = B[q + 5] - B[q + 1],
          uz = B[q + 6] - B[q + 2],
          t = clamp(
            ((A[m] - B[q]) * ux + (A[m + 1] - B[q + 1]) * uy + (A[m + 2] - B[q + 2]) * uz) /
              (ux * ux + uy * uy + uz * uz || 1),
            0,
            1,
          ),
          e =
            Math.hypot(A[m] - B[q] - ux * t, A[m + 1] - B[q + 1] - uy * t, A[m + 2] - B[q + 2] - uz * t) -
            A[m + 3] -
            B[q + 3];
        if (e < gap) gap = e;
      }
    if (Math.abs(gap + 0.001) < 0.0015) break;
    shift(0, -(gap + 0.001) * 1.15, 0);
  }
  // what grows on it goes with it
  const was = Float64Array.from(a.was),
    moved = new Map([[a.id, (j) => [P[j] - was[j], P[j + 1] - was[j + 1], P[j + 2] - was[j + 2]]]]);
  for (const l of limbs) {
    const f = l !== a && moved.get(l.parent);
    if (!f) continue;
    const m = f(l.at0 * 4);
    for (let j = 0; j < l.line.length; j += 4) {
      l.line[j] += m[0];
      l.line[j + 1] += m[1];
      l.line[j + 2] += m[2];
    }
    moved.set(l.id, () => m);
  }
  return [a.id, b.id];
}

// What is left of boughs that died: short, broken off, without bark. Also the one that rotted out and left the hole.
function addStubs(limbs, S, sc, rad, fit, R) {
  const out = [],
    L = S.stubs
      .map((s) => ({
        ...s,
        x: S.x[s.at] * sc,
        y: S.y[s.at] * sc,
        z: S.z[s.at] * sc,
        r: Math.min(0.06, fit(S.K.tip * Math.pow(s.area, S.thick))),
      }))
      .filter((s) => s.r > 0.009 && s.y > 1.0)
      .sort((a, b) => b.r - a.r);
  for (const s of L) {
    if (out.length >= 9) break;
    if (out.some((o) => Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z) < 1.1)) continue;
    let hit = null;
    for (const l of limbs) {
      if (l.part || l.pts[7] < s.r) continue;
      const P = l.pts,
        b = (l.box ??= boxOf(P));
      if (
        s.x < b[0] - 0.3 ||
        s.y < b[1] - 0.3 ||
        s.z < b[2] - 0.3 ||
        s.x > b[3] + 0.3 ||
        s.y > b[4] + 0.3 ||
        s.z > b[5] + 0.3
      )
        continue;
      for (let k = 4; k < P.length - 4; k += 4) {
        const d = Math.hypot(P[k] - s.x, P[k + 1] - s.y, P[k + 2] - s.z) - P[k + 3] * 0.5;
        if (P[k + 3] > s.r * 1.25 && d < (hit?.d ?? 0.25)) hit = { d, l, k };
      }
    }
    if (!hit) continue;
    const P = hit.l.pts,
      k = hit.k,
      r = s.r,
      len = P[k + 3] + r * 1.5 + (out.length % 3 === 2 ? 0.7 + R() * 0.8 : 0.08 + 0.28 * R()),
      pts = [],
      n = Math.max(4, Math.round(len / 0.06)),
      d = [...s.d];
    if (hit.l.parent >= 0) {
      const g = nearOn(limbs[hit.l.parent], P[k], P[k + 1], P[k + 2]);
      if (g.d < g.r * 1.5 + 0.25) continue;
    }
    d[1] -= 0.25;
    let x = P[k],
      y = P[k + 1],
      z = P[k + 2],
      s0 = 0;
    for (let q = 4; q <= k; q += 4) s0 += Math.hypot(P[q] - P[q - 4], P[q + 1] - P[q - 3], P[q + 2] - P[q - 2]);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      pts.push(x, y, z, r * (len > 0.6 ? 1 - 0.6 * u : 1 - 0.12 * u));
      const l = Math.hypot(...d);
      x += ((d[0] / l) * len) / n;
      y += ((d[1] / l) * len) / n;
      z += ((d[2] / l) * len) / n;
      d[1] += 0.03;
      d[0] += (R() - 0.5) * 0.08;
      d[2] += (R() - 0.5) * 0.08;
    }
    const id = limbs.length;
    limbs.push({ id, parent: hit.l.id, s0, order: hit.l.order + 1, tree: hit.l.tree, kind: 'limb', part: 'stub', pts });
    out.push({ ...s, limb: id });
  }
  return out;
}
// the hole where a bough rotted out, the long healed scar down the trunk
function addMarks(limbs, K, R, stubs) {
  const T = limbs[0],
    marks = [],
    free = (a, y) => {
      const c = along(T, y + 0.7),
        x = c[0] + Math.cos(a) * c[3],
        z = c[2] + Math.sin(a) * c[3];
      return !limbs.some((l) => {
        if (l.parent !== 0 || l.part === 'root') return false;
        for (let k = 0; k < Math.min(l.pts.length, 64); k += 4)
          if (Math.hypot(l.pts[k] - x, l.pts[k + 1] - y, l.pts[k + 2] - z) < l.pts[k + 3] * 1.6 + 0.16) return true;
        return false;
      });
    };
  const put = (kind, y0, y1, r, tall, deep, near) => {
    for (let t = 0; t < 60; t++) {
      const y = mix(y0, y1, R()),
        a = near + (R() - 0.5) * (1 + t * 0.1);
      if (!free(a, y) || marks.some((m) => Math.abs(m.y - y) < m.tall + tall && Math.cos(m.a - a) > 0.2)) continue;
      const p = along(T, y + 0.7),
        n = [Math.cos(a), 0, Math.sin(a)],
        q = n[0] * p[4] + n[2] * p[6];
      n[0] -= q * p[4];
      n[1] -= q * p[5];
      n[2] -= q * p[6];
      const l = Math.hypot(...n);
      marks.push({
        kind,
        limb: 0,
        a,
        x: p[0] + (n[0] / l) * p[3],
        y: p[1] + (n[1] / l) * p[3],
        z: p[2] + (n[2] / l) * p[3],
        nx: n[0] / l,
        ny: n[1] / l,
        nz: n[2] / l,
        tx: p[4],
        ty: p[5],
        tz: p[6],
        r,
        tall,
        deep,
      });
      return;
    }
  };
  const a = R() * 6.283,
    c = Math.max(1.6, K.clear * 0.75);
  put('hole', c, c + 0.9, 0.065, 0.085, 0.2, a);
  put('scar', 1.15, 1.7, 0.05, 0.36, 0.024, a + 2.4);
  for (const m of marks) delete m.a;
  return marks;
}
// Roots: from inside the foot of the trunk out and down, one now and then forking, until the ground has them
function addRoots(limbs, K, fit, R, at, ground) {
  const [many, far, thick] = K.flare,
    T = limbs[0],
    r0 = along(T, 0.7)[3],
    turn = R() * 6.283;
  let n = 0;
  const g = (x, z) => ground(at.x + x, at.z + z) - at.y,
    P0 = along(T, 0.7);
  // how high the middle of a root r thick is over the ground, u of the way out: first a good half of it shows, then ever less of an ever thinner one, until the ground has it. Across a slope
  // it lies deeper, or it would stand out of the bank like a pole
  const lies = (u, r, x, z, dir) => {
    const a = 0.15,
      tilt =
        Math.abs(g(x - Math.sin(dir) * a, z + Math.cos(dir) * a) - g(x + Math.sin(dir) * a, z - Math.cos(dir) * a)) /
        (2 * a);
    return r * (mix(0.22, -0.95, smooth(0, 0.86, u)) - Math.min(0.8, tilt) * 0.55) - 0.11 * smooth(0.72, 1, u);
  };
  const root = (a, len, r, x, z, parent, s0, depth, sunk = 0) => {
    const pts = [],
      m = Math.round(len / 0.07),
      id = limbs.length;
    let dir = a;
    const bend = (R() - 0.5) * 0.9,
      w1 = R() * 6;
    if (!depth) {
      const c = Math.cos(a),
        s = Math.sin(a);
      for (const [q, h, f] of [
        [0.3, 0.62, 0.3],
        [0.42, 0.44, 0.56],
        [0.62, 0.27, 0.84],
        [0.88, 0.13, 1.0],
      ])
        pts.push(
          P0[0] + c * q * r0,
          g(P0[0] + c * q * r0, P0[2] + s * q * r0) + h * (0.8 + (0.5 * r) / 0.2),
          P0[2] + s * q * r0,
          r * f,
        );
      x = P0[0] + c * r0 * 1.12;
      z = P0[2] + s * r0 * 1.12;
    }
    for (let i = depth ? 0 : 1; i <= m; i++) {
      const u = i / m,
        rr = r * (1 - 0.88 * Math.pow(u, 0.62));
      dir += ((bend * 0.07) / len) * 1.6 + Math.sin(i * 0.5 + w1) * 0.07;
      pts.push(
        x,
        g(x, z) +
          (depth
            ? mix(sunk, lies(Math.max(u, 0.35), rr, x, z, dir), smooth(0, 0.5, u))
            : lies(u, rr, x, z, dir) +
              0.05 * Math.exp(-u * 8) +
              rr * 0.14 * Math.sin(i * 0.7 + w1) * smooth(0.1, 0.4, u)),
        z,
        rr,
      );
      x += (Math.cos(dir) * len) / m;
      z += (Math.sin(dir) * len) / m;
      if (!depth && i === Math.round(m * (0.22 + 0.25 * ((n * 0.618) % 1))) && r > 0.07)
        todo.push([
          dir + (n % 2 ? 1 : -1) * (0.45 + 0.4 * R()),
          len * 0.6,
          rr * 0.7,
          x,
          z,
          id,
          (i * len) / m + r0,
          lies(u, rr, x, z, dir),
        ]);
    }
    if (depth) {
      const q = limbs[parent].pts,
        i = near(q, pts[0], pts[2]);
      pts[0] = q[i];
      pts[1] = q[i + 1];
      pts[2] = q[i + 2];
      s0 = 0;
      for (let k = 4; k <= i; k += 4) s0 += Math.hypot(q[k] - q[k - 4], q[k + 1] - q[k - 3], q[k + 2] - q[k - 2]);
    }
    if (!depth) s0 = clamp(pts[1] + 0.7, 0.2, 2.2);
    limbs.push({ id, parent, s0, order: depth + 1, tree: T.tree, kind: 'trunk', part: 'root', pts });
    n++;
  };
  const near = (q, x, z) => {
      let b = 0,
        d = 1e9;
      for (let k = 0; k < q.length; k += 4) {
        const e = Math.hypot(q[k] - x, q[k + 2] - z);
        if (e < d) {
          d = e;
          b = k;
        }
      }
      return b;
    },
    todo = [];
  for (let i = 0; i < many; i++)
    root(
      turn + ((i + (R() - 0.5) * 0.55) * 6.283) / many,
      far * (0.75 + 0.8 * R()),
      r0 * thick * (0.62 + 0.5 * R()),
      0,
      0,
      0,
      0.9,
      0,
    );
  for (const t of todo) root(t[0], t[1], t[2], t[3], t[4], t[5], t[6], 1, t[7]);
}
