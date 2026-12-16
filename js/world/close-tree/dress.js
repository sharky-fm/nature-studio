// What bends: the twigs at the ends of thin limbs, the leaves on them, acorns here and there; and how much sun and sky gets through the crown to
// any place in it. Plain numbers; runs in node and in a worker.
//
//   dress(limbs, K, { kind, seed, at, sun }) → { twigs, leaves, fruit, shade }
//     twigs  { n, data }   12 numbers each: a soft bow from x, y, z over a middle point to its end; radius at both ends; how far its foot and its end swing
//     leaves { n, data }   16 numbers each: where its stalk sits (on its twig, to the hair) and how long the blade is; the way it points, how far it swings; the way its upper side looks, the
//                          share of the sun that gets to it; its shade of green, the share of the sky, its turn when there are too many to draw (0..1), how it is bent
//     fruit  { n, data }   8 numbers each: x, y, z, size, the way it hangs, shade
//     shade  { size, x, y, z, nx, ny, nz, sun, sky }   two grids (sampleShade)
//   sprout(limbs, K, { seed })   limbs grown by somebody else end thick: puts thin ones on their outer halves, as more limbs of the same list
import { rng, clamp, mix, smooth } from './math.js';

export const TWIG = 12,
  LEAF = 16,
  FRUIT = 8,
  SUN = [-0.671, 0.574, 0.47];
// many: shoots at a limb's end; long: of a shoot; side: a shoot every so many metres along thin wood; leaves on a shoot; crowd: share of them bunched at its end; blade, stalk: lengths; open: angle of leaf to shoot; level: how much leaves lie flat; fan: shoots lie side by side in one level, as a beech's sprays do, and long ones carry shorter ones; dim: how little light is enough for a shoot
const TWIGS = {
  oak: {
    many: [4, 6],
    long: [0.07, 0.19],
    side: 0.08,
    leaves: [8, 11],
    crowd: 0.62,
    blade: [0.112, 0.188],
    stalk: 0.014,
    open: 0.85,
    level: 0.62,
    thick: [0.0021, 0.0013],
    fruit: 0.011,
    turn: 2.51,
  },
  beech: {
    fan: true,
    dim: 0.45,
    many: [3, 5],
    long: [0.17, 0.38],
    side: 0.12,
    leaves: [10, 14],
    crowd: 0,
    blade: [0.086, 0.136],
    stalk: 0.008,
    open: 0.98,
    level: 0.93,
    thick: [0.0017, 0.0008],
    fruit: 0.003,
    turn: 3.14,
  },
  tulip: {
    dim: 0.6,
    many: [3, 5],
    long: [0.1, 0.22],
    side: 0.06,
    leaves: [6, 9],
    crowd: 0.15,
    blade: [0.095, 0.15],
    stalk: 0.075,
    open: 0.8,
    level: 0.55,
    thick: [0.0026, 0.0017],
    fruit: 0,
    turn: 2.4,
  },
};

export function dress(limbs, K, { kind = 'oak', seed = 1, sun = null, few = 1 } = {}) {
  const W = { ...TWIGS[kind], side: TWIGS[kind].side * few },
    R = rng(seed * 977 + 3),
    S = sun || SUN,
    ends = [],
    sides = [];
  // ---- where shoots sit: the ends, and all along thin wood
  for (const l of limbs) {
    if (l.part) continue;
    const P = l.pts,
      n = P.length / 4;
    let far = 0;
    const e = (n - 1) * 4;
    if (P[e + 3] > 0.0075) continue;
    ends.push([P[e], P[e + 1], P[e + 2], P[e] - P[e - 4], P[e + 1] - P[e - 3], P[e + 2] - P[e - 2], P[e + 3]]);
    let due = W.side * (0.4 + 0.6 * R()),
      ph = R() * 6;
    for (let k = e; k >= 4; k -= 4) {
      const d = Math.hypot(P[k] - P[k - 4], P[k + 1] - P[k - 3], P[k + 2] - P[k - 2]),
        r = P[k - 1];
      far += d;
      if (r > 0.0085 || far > 1.5) break;
      due -= d;
      while (due < 0) {
        const u = clamp(-due / d, 0, 1),
          q = 1 - u;
        ph += W.turn + (R() - 0.5) * 0.6;
        sides.push([
          mix(P[k - 4], P[k], q),
          mix(P[k - 3], P[k + 1], q),
          mix(P[k - 2], P[k + 2], q),
          P[k] - P[k - 4],
          P[k + 1] - P[k - 3],
          P[k + 2] - P[k - 2],
          r,
          ph,
          far,
        ]);
        due += W.side * (0.7 + 0.6 * R()) * (1 + far * 0.9);
      }
    }
  }
  // ---- how light it is there, guessed from where the shoots are
  const all = [...ends, ...sides],
    G = makeGrid(all);
  for (const a of all) G.put(a[0], a[1], a[2], 24);
  G.sweep(S);
  const tw = [],
    lf = [],
    fr = [];
  const shoot = (x, y, z, dx, dy, dz, L, few, r0, light) => {
    let l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    const bow = (R() - 0.35) * 0.3,
      up = W.fan ? 0.02 + 0.1 * light : 0.12 + 0.3 * light,
      ex = x + dx * L + (R() - 0.5) * 0.2 * L,
      ey = y + (dy + up * 0.5) * L,
      ez = z + dz * L + (R() - 0.5) * 0.2 * L,
      mx = (x + ex) / 2 - dz * bow * L * 0.5,
      my = (y + ey) / 2 - 0.06 * L,
      mz = (z + ez) / 2 + dx * bow * L * 0.5,
      f1 = 0.02 + L * 0.2,
      ra = Math.min(r0 * 0.75, W.thick[0] * (0.7 + L * 2.2)),
      rb = W.thick[1];
    tw.push(x, y, z, ra, mx, my, mz, rb, ex, ey, ez, f1);
    const n = Math.round(mix(W.leaves[0], W.leaves[1], R()) * few),
      hueT = R();
    let ph = R() * 6.28;
    for (let i = 0; i < n; i++) {
      const c = i < n * W.crowd,
        t = c
          ? 1 - 0.13 * Math.pow(i / Math.max(1, n * W.crowd), 1.3)
          : mix(0.22, W.crowd ? 0.84 : 1, (i - n * W.crowd + R() * 0.4) / Math.max(1, n * (1 - W.crowd))),
        u = 1 - t,
        px = u * u * x + 2 * u * t * mx + t * t * ex,
        py = u * u * y + 2 * u * t * my + t * t * ey,
        pz = u * u * z + 2 * u * t * mz + t * t * ez;
      let ax = 2 * u * (mx - x) + 2 * t * (ex - mx),
        ay = 2 * u * (my - y) + 2 * t * (ey - my),
        az = 2 * u * (mz - z) + 2 * t * (ez - mz);
      l = Math.hypot(ax, ay, az) || 1;
      ax /= l;
      ay /= l;
      az /= l;
      // round the shoot, then drawn to the level: leaves turn on their stalks until they face the light
      ph += W.turn + (R() - 0.5) * 0.5;
      let hx = -az,
        hz = ax,
        h = Math.hypot(hx, hz);
      if (h < 0.15) {
        hx = 1;
        hz = 0;
        h = 1;
      }
      hx /= h;
      hz /= h;
      const vx = ay * hz,
        vy = az * hx - ax * hz,
        vz = -ay * hx,
        flat = 1 - 0.75 * W.level,
        s = Math.sin(ph) >= 0 ? 1 : -1,
        co = W.turn > 3 ? s : Math.cos(ph),
        si = W.turn > 3 ? 0.15 : Math.sin(ph) * flat,
        a = W.open * (c ? 0.55 + 0.75 * R() : 0.8 + 0.4 * R()),
        ca = i === 0 ? 0.97 : Math.cos(a),
        sa = i === 0 ? 0.2 : Math.sin(a);
      let qx = ax * ca + (hx * co + vx * si) * sa,
        qy = ay * ca + vy * si * sa - 0.1 - 0.22 * R(),
        qz = az * ca + (hz * co + vz * si) * sa;
      l = Math.hypot(qx, qy, qz) || 1;
      qx /= l;
      qy /= l;
      qz /= l;
      let nx = (R() - 0.5) * 2 * (1 - W.level) + S[0] * 0.25,
        ny = 1,
        nz = (R() - 0.5) * 2 * (1 - W.level) + S[2] * 0.25;
      const d = nx * qx + ny * qy + nz * qz;
      nx -= d * qx;
      ny -= d * qy;
      nz -= d * qz;
      l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      const size = mix(W.blade[0], W.blade[1], Math.sqrt(R())) * (c ? 1 : 0.86) * (0.8 + 0.25 * (1 - light));
      lf.push(
        px,
        py,
        pz,
        size,
        qx,
        qy,
        qz,
        f1 * t * t + 0.012,
        nx,
        ny,
        nz,
        1,
        clamp(hueT * 0.55 + R() * 0.45, 0, 1),
        1,
        R(),
        R(),
      );
    }
    if (R() < W.fruit * n && light > 0.3) {
      const m = R() < 0.4 ? 2 : 1;
      for (let k = 0; k < m; k++)
        fr.push(
          ex - dx * 0.012 * k,
          ey - dy * 0.012 * k,
          ez - dz * 0.012 * k,
          0.85 + 0.3 * R(),
          (R() - 0.5) * 1.6 + (k ? 0.8 : 0),
          -1,
          (R() - 0.5) * 1.6,
          R(),
        );
    }
  };
  const dim = W.dim || 1,
    side = (k) => (k % 2 ? 0 : 3.1416) + (R() - 0.5) * 0.5; // in a fan: left, right, left
  for (const [x, y, z, dx, dy, dz, r] of ends) {
    const li = G.sky(x, y, z),
      n = Math.round(mix(W.many[0], W.many[1], R()) * smooth(0.02 * dim, 0.35 * dim, li) + 0.6),
      l = Math.hypot(dx, dy, dz) || 1;
    let ph = R() * 6.28;
    for (let k = 0; k < n; k++) {
      ph = W.fan ? side(k) : ph + 2.4;
      const o = !k ? 0.12 : W.fan ? 0.35 + 0.28 * Math.ceil(k / 2) * (0.8 + 0.4 * R()) : 0.5 + 0.5 * R(),
        [ux, uy, uz] = round(dx / l, dy / l, dz / l, ph, o);
      shoot(x, y, z, ux, uy, uz, mix(W.long[0], W.long[1], R()) * (k ? 0.85 : 1.15), 0.7 + 0.4 * li, r, li);
    }
  }
  for (const [x, y, z, dx, dy, dz, r, ph, far] of sides) {
    const li = G.sky(x, y, z);
    if (R() > smooth(0.03 * dim, 0.45 * dim, li) * (1 - 0.35 * far * dim)) continue;
    const l = Math.hypot(dx, dy, dz) || 1,
      [ux, uy, uz] = round(dx / l, dy / l, dz / l, W.fan ? side(Math.round(ph / W.turn)) : ph, 0.85 + 0.3 * R());
    shoot(
      x,
      y,
      z,
      ux,
      uy + (W.fan ? 0.04 : 0.15),
      uz,
      mix(W.long[0], W.long[1], R() * R()) * (W.fan ? 1 : 0.8),
      (W.fan ? 0.8 : 0.5) + 0.3 * li,
      r,
      li,
    );
  }
  // ---- the shade all these leaves make, and what of it reaches each of them
  const L = Float32Array.from(lf),
    shade = makeGrid(all);
  for (let i = 0; i < L.length; i += LEAF)
    shade.put(L[i] + L[i + 4] * 0.08, L[i + 1], L[i + 2] + L[i + 6] * 0.08, (L[i + 3] * L[i + 3]) / 0.0196);
  shade.sweep(S);
  const out = {
    size: shade.size,
    x: shade.x,
    y: shade.y,
    z: shade.z,
    nx: shade.nx,
    ny: shade.ny,
    nz: shade.nz,
    sun: shade.sun,
    sky: shade.open,
  };
  for (let i = 0; i < L.length; i += LEAF) {
    const q = sampleShade(out, L[i], L[i + 1] + 0.1, L[i + 2]);
    L[i + 11] = q.sun;
    L[i + 13] = q.sky;
  }
  for (const l of limbs) if (l.thin) asTwigs(l.pts, tw);
  return {
    twigs: { n: tw.length / TWIG, data: Float32Array.from(tw) },
    leaves: { n: L.length / LEAF, data: L },
    fruit: { n: fr.length / FRUIT, data: Float32Array.from(fr) },
    shade: out,
  };
}
// thin wood nobody runs on, as bows of the same kind as twigs; a swing below 0: no bud at its end, and it does not move
function asTwigs(P, tw) {
  const n = P.length / 4 - 1;
  for (let k = 0; k < n; k += 2) {
    const a = k * 4,
      m = a + 4,
      e = Math.min(k + 2, n) * 4,
      two = k + 2 <= n,
      c = (i) => (two ? 2 * P[m + i] - (P[a + i] + P[e + i]) / 2 : (P[a + i] + P[e + i]) / 2);
    tw.push(P[a], P[a + 1], P[a + 2], P[a + 3], c(0), c(1), c(2), P[e + 3], P[e], P[e + 1], P[e + 2], -1);
  }
}
// a direction `open` radians off d, turned ph round it
function round(dx, dy, dz, ph, open) {
  const f = Math.abs(dy) > 0.9;
  let ux = f ? 0 : -dz,
    uy = 0,
    uz = f ? 1 : dx;
  const l = Math.hypot(ux, uy, uz);
  ux /= l;
  uz /= l;
  const wx = dy * uz - dz * uy,
    wy = dz * ux - dx * uz,
    wz = dx * uy - dy * ux,
    c = Math.cos(ph),
    s = Math.sin(ph),
    ca = Math.cos(open),
    sa = Math.sin(open);
  return [dx * ca + (ux * c + wx * s) * sa, dy * ca + (uy * c + wy * s) * sa, dz * ca + (uz * c + wz * s) * sa];
}

// ---------------------------------------------------------------- light in the crown
const CELL = 0.4,
  SEES = 0.022; // one leaf of 14 cm in a cell stops this much of what comes through it
function makeGrid(at) {
  let x0 = 1e9,
    y0 = 1e9,
    z0 = 1e9,
    x1 = -1e9,
    y1 = -1e9,
    z1 = -1e9;
  for (const a of at) {
    x0 = Math.min(x0, a[0]);
    x1 = Math.max(x1, a[0]);
    y0 = Math.min(y0, a[1]);
    y1 = Math.max(y1, a[1]);
    z0 = Math.min(z0, a[2]);
    z1 = Math.max(z1, a[2]);
  }
  if (!at.length) x0 = y0 = z0 = x1 = y1 = z1 = 0;
  x0 -= 1.2;
  z0 -= 1.2;
  y0 -= 4;
  const nx = Math.ceil((x1 + 1.2 - x0) / CELL),
    ny = Math.ceil((y1 + 1.2 - y0) / CELL),
    nz = Math.ceil((z1 + 1.2 - z0) / CELL),
    N = nx * ny * nz,
    dens = new Float32Array(N),
    sun = new Float32Array(N).fill(1),
    open = new Float32Array(N).fill(1);
  const at3 = (x, y, z) => {
    const i = Math.floor((x - x0) / CELL),
      j = Math.floor((y - y0) / CELL),
      k = Math.floor((z - z0) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (j * nz + k) * nx + i;
  };
  return {
    size: CELL,
    x: x0,
    y: y0,
    z: z0,
    nx,
    ny,
    nz,
    sun,
    open,
    put(x, y, z, n) {
      const c = at3(x, y, z);
      if (c >= 0) dens[c] += n * SEES;
    },
    sky(x, y, z) {
      const c = at3(x, y, z);
      return c < 0 ? 1 : open[c];
    },
    sweep(S) {
      const sx = S[0] / Math.max(0.25, S[1]),
        sz = S[2] / Math.max(0.25, S[1]),
        long = Math.hypot(1, sx, sz),
        L = nx * nz;
      for (let j = ny - 2; j >= 0; j--)
        for (let k = 0; k < nz; k++)
          for (let i = 0; i < nx; i++) {
            const c = (j * nz + k) * nx + i,
              u = L,
              d = dens[c];
            // the sun: from where its ray crosses the layer above
            const fx = i + sx,
              fz = k + sz,
              a = Math.floor(fx),
              b = Math.floor(fz),
              p = fx - a,
              q = fz - b,
              g = (ii, kk) =>
                ii < 0 || kk < 0 || ii >= nx || kk >= nz
                  ? 1
                  : sun[((j + 1) * nz + kk) * nx + ii] * Math.exp(-dens[((j + 1) * nz + kk) * nx + ii] * 0.5 * long);
            sun[c] =
              ((g(a, b) * (1 - p) + g(a + 1, b) * p) * (1 - q) + (g(a, b + 1) * (1 - p) + g(a + 1, b + 1) * p) * q) *
              Math.exp(-d * 0.5 * long);
            // the sky: from above and from the sides
            const s = (o, ok) => (ok ? open[c + u + o] : 1);
            open[c] =
              ((s(0, true) * 2 + s(1, i < nx - 1) + s(-1, i > 0) + s(nx, k < nz - 1) + s(-nx, k > 0)) / 6) *
              Math.exp(-d * 0.85);
          }
      for (let c = 0; c < N; c++) open[c] = 0.1 + 0.9 * open[c];
    },
  };
}
const OUT = { sun: 1, sky: 1 };
// → { sun, sky } at a place, 0..1, between the cells (the same object every time)
export function sampleShade(G, x, y, z) {
  if (!G) {
    OUT.sun = OUT.sky = 1;
    return OUT;
  }
  const { nx, ny, nz } = G,
    fx = clamp((x - G.x) / G.size - 0.5, 0, nx - 1.001),
    fy = clamp((y - G.y) / G.size - 0.5, 0, ny - 1.001),
    fz = clamp((z - G.z) / G.size - 0.5, 0, nz - 1.001),
    i = Math.floor(fx),
    j = Math.floor(fy),
    k = Math.floor(fz),
    a = fx - i,
    b = fy - j,
    c = fz - k,
    o = (j * nz + k) * nx + i,
    oz = nx,
    oy = nx * nz;
  const w0 = (1 - a) * (1 - c),
    w1 = a * (1 - c),
    w2 = (1 - a) * c,
    w3 = a * c,
    A = G.sun,
    B = G.sky,
    u = o + oy;
  OUT.sun =
    (A[o] * w0 + A[o + 1] * w1 + A[o + oz] * w2 + A[o + oz + 1] * w3) * (1 - b) +
    (A[u] * w0 + A[u + 1] * w1 + A[u + oz] * w2 + A[u + oz + 1] * w3) * b;
  OUT.sky =
    (B[o] * w0 + B[o + 1] * w1 + B[o + oz] * w2 + B[o + oz + 1] * w3) * (1 - b) +
    (B[u] * w0 + B[u + 1] * w1 + B[u + oz] * w2 + B[u + oz + 1] * w3) * b;
  return OUT;
}

// ---------------------------------------------------------------- thin limbs for wood that has none
export function sprout(limbs, K, { seed = 1 } = {}) {
  let every = 0.34;
  const R = rng(seed * 313 + 11),
    out = limbs.map((l, i) => ({ ...l, id: i }));
  for (const l of out)
    if (l.order == null) l.order = l.parent == null || l.parent < 0 ? 0 : (out[l.parent].order || 0) + 1;
  let N = limbs.length;
  const grow = (x, y, z, dx, dy, dz, r, L, order, parent, s0, tree) => {
    const n = Math.max(4, Math.round(L / 0.09)),
      pts = [x, y, z, r],
      id = out.length,
      kids = [];
    let d = [dx, dy, dz],
      s = 0;
    for (let i = 1; i <= n; i++) {
      const l = Math.hypot(...d);
      d = d.map((v) => v / l);
      d[0] += (R() - 0.5) * 0.28;
      d[1] += (R() - 0.45) * 0.18;
      d[2] += (R() - 0.5) * 0.28;
      x += (d[0] * L) / n;
      y += (d[1] * L) / n;
      z += (d[2] * L) / n;
      s += L / n;
      const q = Math.max(0.004, r * (1 - (0.75 * i) / n));
      pts.push(x, y, z, q);
      if (i > 1 && i < n && r > 0.0052 && i % 3 === 0 && every < 0.5)
        kids.push([
          x,
          y,
          z,
          ...round(...d.map((v) => v / Math.hypot(...d)), i * 2.5 + id, 0.75 + 0.3 * R()),
          Math.max(0.0042, q * 0.7),
          L * (0.65 - (0.35 * i) / n) * (0.7 + 0.6 * R()),
          order + 1,
          id,
          s,
        ]);
    }
    out.push({ id, parent, s0, order, tree, kind: 'limb', part: undefined, thin: true, pts });
    for (const k of kids) grow(...k, tree);
  };
  let outer = 0;
  for (const L of limbs)
    if (L.kind === 'limb')
      for (let k = 4; k < L.pts.length; k += 4)
        outer += Math.hypot(L.pts[k] - L.pts[k - 4], L.pts[k + 1] - L.pts[k - 3], L.pts[k + 2] - L.pts[k - 2]) * 0.6;
  every = Math.max(0.34, outer / 2600); // a whole grove gets no more of them than it can be drawn with
  for (let l = 0; l < N; l++) {
    const L = out[l],
      P = L.pts,
      n = P.length / 4;
    if (L.kind !== 'limb' || n < 2) continue;
    let far = 0,
      due = 0.2,
      ph = R() * 6;
    const e = (n - 1) * 4,
      len = [];
    for (let k = 4; k <= e; k += 4) len.push(Math.hypot(P[k] - P[k - 4], P[k + 1] - P[k - 3], P[k + 2] - P[k - 2]));
    const total = len.reduce((a, b) => a + b, 0);
    let s = total;
    const dir = (k) => {
      const q = [P[k] - P[k - 4], P[k + 1] - P[k - 3], P[k + 2] - P[k - 2]],
        h = Math.hypot(...q) || 1;
      return q.map((v) => v / h);
    };
    if (P[e + 3] > 0.0055)
      for (let k = 0; k < 2; k++)
        grow(
          P[e],
          P[e + 1],
          P[e + 2],
          ...round(...dir(e), k * 3.1, k ? 0.6 : 0.15),
          Math.min(0.008, P[e + 3] * 0.85),
          0.6 + 0.5 * R(),
          (L.order || 0) + 1,
          l,
          total,
          L.tree,
        );
    for (let k = e; k >= 4; k -= 4) {
      const d = len[k / 4 - 1];
      far += d;
      due -= d;
      s -= d;
      if (far > total * 0.62) break;
      while (due < 0) {
        ph += 2.4 + (R() - 0.5) * 0.7;
        const v = round(...dir(k), ph, 0.9 + 0.3 * R());
        grow(
          P[k - 4],
          P[k - 3],
          P[k - 2],
          v[0],
          v[1] + 0.2,
          v[2],
          Math.min(0.0075, P[k - 1] * 0.5),
          (0.35 + 0.6 * R()) * (1 - (0.3 * far) / total),
          (L.order || 0) + 1,
          l,
          s,
          L.tree,
        );
        due += every * (0.8 + 0.6 * R());
      }
    }
  }
  return out;
}
