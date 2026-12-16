// Where the water of a site lies: the height of its sheet, which way it runs, and how deep it stands over the drawn ground.
// Worked out from the bundle's water mask and the creek's levels. No three.js, no page: js/world/water.js draws this sheet, and
// the rocks in it (js/world/creek/plan.js) and their tests ask the same numbers in node.
//
//   const L = await creekLevel(bundle, groundAt);      null for a site without water
//   L.at(x, z)     height of the sheet there (drawn places, scene metres), NaN where there is none
//   L.shore(x, z)  metres from the water's edge, more than 0 = in the water (to 16)
//   L.Y, L.fl ...  the values of the grid, one a metre, for the mesh
//
// The app's ground has no channel: in the water it lies a hand's breadth above the true level (median 7 to 12 cm). So the
// sheet lies on the true level or just over the drawn ground, whichever is higher, smoothed; a body stands in it ankle deep.
// At its sides it runs on into the banks, a little lower with every metre, so that the GROUND cuts it and not its own edge.
export const FALL = 3; // metres: water that stands so much higher right beside is another water, at the top of a waterfall
export async function creekLevel(bundle, groundAt) {
  const info = bundle?.info;
  if (!info?.rasters.water) return null;
  const w = await bundle.raster('water'),
    g = w.grid,
    sh = info.frames.park_terrain_shift || { dx: 0, dz: 0 },
    S = 2,
    st = bundle.creek?.stations || [],
    ponds = info.ponds || []; // S: one vertex per metre
  const nx = Math.floor(g.nx / S),
    nz = Math.floor(g.nz / S),
    sdf = (c, r) => (w.data[(Math.min(g.nz - 1, r * S) * g.nx + Math.min(g.nx - 1, c * S)) * w.channels] - 128) / 8;
  // stations in 12 m squares, to find the nearest quickly
  const cells = new Map(),
    key = (x, z) => Math.floor(x / 12) * 4096 + Math.floor(z / 12);
  st.forEach((s, i) => {
    const k = key(s[0], s[1]);
    (cells.get(k) || cells.set(k, []).get(k)).push(i);
  });
  const level = (x, z) => {
    let best = -1,
      d2 = 1e9;
    for (let a = -3; a <= 3; a++)
      for (let b = -3; b <= 3; b++)
        for (const i of cells.get(key(x + a * 12, z + b * 12)) || []) {
          const q = (st[i][0] - x) ** 2 + (st[i][1] - z) ** 2;
          if (q < d2) {
            d2 = q;
            best = i;
          }
        }
    for (const p of ponds)
      if (Math.hypot(p.x - x, p.z - z) < Math.sqrt(p.area_m2) * 1.4 && d2 > 100) return { y: p.level, fx: 0, fz: 0 };
    if (best < 0) return null;
    const a = st[Math.max(0, best - 3)],
      b = st[Math.min(st.length - 1, best + 3)],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { y: st[best][2], fx: (b[0] - a[0]) / l, fz: (b[1] - a[1]) / l };
  };
  // ---- the height of the sheet, one value a metre: in the water first, then outwards from it into the banks
  const N = nx * nz,
    Y = new Float32Array(N).fill(NaN),
    sd = new Float32Array(N),
    gr = new Float32Array(N),
    fl = new Float32Array(N * 2),
    REACH = 5;
  let any = 0;
  for (let r = 0, i = 0; r < nz; r++)
    for (let c = 0; c < nx; c++, i++) {
      const s = (sd[i] = sdf(c, r));
      if (s < -REACH) continue;
      const x = g.x0 + c * S * g.step,
        z = g.z0 + r * S * g.step;
      gr[i] = groundAt(x + sh.dx, z + sh.dz);
      const L = level(x, z);
      if (L) {
        fl[i * 2] = L.fx;
        fl[i * 2 + 1] = L.fz;
        if (s > 0) {
          Y[i] = Math.min(L.y + 0.6, Math.max(L.y, gr[i] + 0.17));
          any++;
        }
      }
    }
  if (any < 4) return null;
  const around = (i, f) => {
    const c = i % nx,
      r = (i / nx) | 0;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        if ((a || b) && c + a >= 0 && c + a < nx && r + b >= 0 && r + b < nz) f(i + b * nx + a);
  };
  for (let k = 0; k < REACH + 3; k++) {
    const add = [];
    for (let i = 0; i < N; i++)
      if (Number.isNaN(Y[i]) && sd[i] >= -REACH) {
        let s = 0,
          n = 0;
        around(i, (j) => {
          if (!Number.isNaN(Y[j]) && !(n && Y[j] > s / n + FALL)) {
            if (n && Y[j] < s / n - FALL) s = n = 0;
            s += Y[j];
            n++;
          }
        });
        if (n) add.push(i, s / n);
      }
    if (!add.length) break;
    for (let j = 0; j < add.length; j += 2) Y[add[j]] = add[j + 1];
  }
  for (let pass = 0; pass < 9; pass++) {
    const o = Y.slice();
    for (let i = 0; i < N; i++)
      if (!Number.isNaN(o[i])) {
        let s = o[i] * 2,
          n = 2;
        around(i, (j) => {
          if (!Number.isNaN(o[j]) && Math.abs(o[j] - o[i]) < FALL) {
            s += o[j];
            n++;
          }
        });
        Y[i] = s / n;
        if (pass < 6 && sd[i] > 0.7) Y[i] = Math.max(Y[i], Math.min(gr[i] + 0.15, o[i] + 0.1));
      }
  }
  // a steep brook: where the ground steps down the water runs over the step, not through it. (A bridge or a bank that stands far over it stays dry.)
  // Asked of the ground as it is drawn: two flat triangles for every square of its net, which on a bent bank are not where groundAt says.
  const most = (info.creek?.mean_width_m ?? 99) < 8 ? 0.8 : 0.25,
    K = info.grids[info.park_heights.grid],
    drawn = (x, z) => {
      const u = (x - K.x0) / K.step,
        v = (z - K.z0) / K.step,
        a = Math.floor(u),
        b = Math.floor(v),
        e = u - a,
        f = v - b,
        h = (i, j) => groundAt(K.x0 + (a + i) * K.step, K.z0 + (b + j) * K.step),
        q = h(1, 0),
        r = h(0, 1);
      return e + f < 1 ? h(0, 0) * (1 - e - f) + q * e + r * f : h(1, 1) * (e + f - 1) + q * (1 - f) + r * (1 - e);
    };
  for (let i = 0; i < N; i++)
    if (sd[i] > 0.2) {
      const x = g.x0 + (i % nx) * S * g.step + sh.dx,
        z = g.z0 + ((i / nx) | 0) * S * g.step + sh.dz,
        h = Math.max(gr[i], drawn(x, z));
      if (Y[i] < h + 0.09 && h - Y[i] < most) Y[i] = h + 0.09;
    }
  if (most > 0.5) overSteps({ g, S, nx, nz, N, Y, sd, gr, sh, around, drawn, REACH, st });
  for (let i = 0; i < N; i++) if (sd[i] < 0) Y[i] -= Math.min(0.5, -sd[i] * 0.07);
  // c, r: places of the mask's own fine grid
  const on = (c, r) => {
    const u = c / S,
      v = r / S,
      a = Math.max(0, Math.min(nx - 2, u | 0)),
      b = Math.max(0, Math.min(nz - 2, v | 0)),
      i = b * nx + a,
      p = Y[i],
      q = Y[i + 1],
      s = Y[i + nx],
      t = Y[i + nx + 1],
      e = u - a,
      f = v - b;
    return (p * (1 - e) + q * e) * (1 - f) + (s * (1 - e) + t * e) * f;
  };
  const at = (x, z) => on((x - sh.dx - g.x0) / g.step, (z - sh.dz - g.z0) / g.step);
  const shore = (x, z) => (w.value(x - sh.dx, z - sh.dz) - (w.meta.offset ?? 0)) / (w.meta.scale ?? 1) / 8 - 16;
  return { g, S, nx, nz, N, Y, sd, gr, fl, shift: sh, stations: st, on, at, shore, groundAt };
}

// A steep brook over a step. The creek's levels run down it as an even slope (they were smoothed), so the sheet would cut through its edge
// and stand deep over its foot. Here the water lies as it would: level behind each sill, thin over the edge and down the face, where
// the creek's line crosses it, and shallow again at the foot.
const SKIN = 0.16,
  POOL = 0.34; // metres: as deep as it is at most on a face, and over what the next sill holds back
function overSteps({ g, S, nx, nz, N, Y, sd, sh, gr, around, drawn, REACH, st }) {
  // along the creek's middle, a point a metre: the lowest ground across it there, then from its end upstream how high the water must stand to go on
  const P = [];
  for (let i = 0; i + 1 < st.length; i++) {
    const [ax, az, ay] = st[i],
      [bx, bz, by] = st[i + 1],
      l = Math.hypot(bx - ax, bz - az) || 1,
      n = Math.max(1, Math.round(l));
    for (let k = 0; k < n; k++) {
      const t = k / n,
        x = ax + (bx - ax) * t + sh.dx,
        z = az + (bz - az) * t + sh.dz,
        tx = (bx - ax) / l,
        tz = (bz - az) / l;
      let bed = Infinity;
      for (let q = -1.5; q <= 1.5; q += 0.5) bed = Math.min(bed, drawn(x - tz * q, z + tx * q));
      P.push({ x, z, y: ay + (by - ay) * t, bed });
    }
  }
  let stand = -Infinity;
  for (let k = P.length - 1; k >= 0; k--) {
    stand = Math.max(P[k].bed + 0.12, stand);
    P[k].top = Math.min(P[k].y, stand + 0.04);
  } // never over the creek's own level
  const cells = new Map(),
    key = (x, z) => Math.floor(x / 8) * 8192 + Math.floor(z / 8);
  P.forEach((p, k) => {
    const c = key(p.x, p.z);
    (cells.get(c) || cells.set(c, []).get(c)).push(k);
  });
  const out = [];
  for (let i = 0; i < N; i++)
    if (!Number.isNaN(Y[i])) {
      if (sd[i] <= 0.2) {
        out.push(i);
        continue;
      }
      const x = g.x0 + (i % nx) * S * g.step + sh.dx,
        z = g.z0 + ((i / nx) | 0) * S * g.step + sh.dz;
      let b = -1,
        d2 = 1e9;
      for (let u = -1; u <= 1; u++)
        for (let v = -1; v <= 1; v++)
          for (const k of cells.get(key(x + u * 8, z + v * 8)) || []) {
            const q = (P[k].x - x) ** 2 + (P[k].z - z) ** 2;
            if (q < d2) {
              d2 = q;
              b = k;
            }
          }
      if (b < 0) continue;
      const h = Math.max(gr[i], drawn(x, z)),
        top = P[b].top,
        over = h - top,
        off = Math.sqrt(d2); // over: how far the ground here stands over the water that belongs here
      const face = Math.min(1, Math.max(0, (over - 0.25) / 0.4)),
        skin = POOL + (SKIN - POOL) * face - face * 0.5 * Math.min(1, Math.max(0, (off - 1.7) / 1.0)); // down the face only where the creek runs
      Y[i] = Math.min(Y[i], Math.max(top + 0.08, h + skin));
    }
  for (const i of out) Y[i] = NaN; // the banks again, from the water beside them
  for (let k = 0; k < REACH + 3; k++) {
    const add = [];
    for (const i of out)
      if (Number.isNaN(Y[i])) {
        let s = 0,
          n = 0;
        around(i, (j) => {
          if (!Number.isNaN(Y[j])) {
            s += Y[j];
            n++;
          }
        });
        if (n) add.push(i, s / n);
      }
    if (!add.length) break;
    for (let j = 0; j < add.length; j += 2) Y[add[j]] = add[j + 1];
  }
}
