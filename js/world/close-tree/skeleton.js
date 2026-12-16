// Grows the bare skeleton of one tree year by year: every bud gets the light that its own crown lets through, the tree shares out what
// the light brings, buds that get enough grow towards more of it, branches in the dark die, limbs sink under their weight and their
// ends turn up again, and every living shoot adds a ring to all the wood below it. No formula for the shape: it is what is left of the
// competition. (After Palubicki and others 2009, "Self-organizing tree models"; the light and the rings are done another way.)
//
//   growSkeleton(K, { seed, scale, blocked }) → { n, x, y, z, up, main, side, area, year, dead, stubs }     plain arrays; joint i hangs on joint up[i] < i
import { rng, clamp } from './math.js';

const CELL = 0.42,
  W = 72,
  HI = 60,
  MAX = 60000; // the light is kept in cells of this size, W x HI x W of them

export function growSkeleton(K, { seed = 1, crowd = null, years = K.years } = {}) {
  const R = rng(seed * 7919 + 17),
    N = (s = 1) => (R() + R() + R() - 1.5) * 1.15 * s;
  const x = new Float64Array(MAX),
    y = new Float64Array(MAX),
    z = new Float64Array(MAX),
    dx = new Float64Array(MAX),
    dy = new Float64Array(MAX),
    dz = new Float64Array(MAX),
    len = new Float32Array(MAX);
  const up = new Int32Array(MAX).fill(-1),
    main = new Int32Array(MAX).fill(-1),
    side = new Int32Array(MAX).fill(-1),
    year = new Uint8Array(MAX),
    gone = new Uint8Array(MAX),
    tipDead = new Uint8Array(MAX),
    budDead = new Uint8Array(MAX),
    axis = new Uint8Array(MAX);
  const area = new Float64Array(MAX),
    q = new Float64Array(MAX),
    v = new Float64Array(MAX),
    tips = new Float64Array(MAX),
    size = new Float64Array(MAX),
    phase = new Float32Array(MAX),
    wt = new Float64Array(MAX),
    mom = new Float64Array(MAX);
  const dens = new Float32Array(W * W * HI),
    light = new Float32Array(W * W * HI).fill(1),
    stubs = [];
  const cell = (px, py, pz) => {
    const i = Math.floor(px / CELL) + W / 2,
      k = Math.floor(pz / CELL) + W / 2,
      j = Math.floor(py / CELL);
    return i < 1 || k < 1 || j < 1 || i > W - 2 || k > W - 2 || j > HI - 2 ? -1 : (j * W + k) * W + i;
  };
  let n = 1;
  up[0] = -1;
  dy[0] = 1;
  year[0] = 0;
  phase[0] = R() * 6;
  const add = (p, d, l, t, ph, side_) => {
    const i = n++;
    up[i] = p;
    dx[i] = d[0];
    dy[i] = d[1];
    dz[i] = d[2];
    len[i] = l;
    x[i] = x[p] + d[0] * l;
    y[i] = y[p] + d[1] * l;
    z[i] = z[p] + d[2] * l;
    year[i] = t;
    phase[i] = ph;
    axis[i] = Math.min(9, axis[p] + (side_ ? 1 : 0));
    return i;
  };
  const g = [0, 0, 0],
    d = [0, 0, 0],
    lightAt = (i) => {
      const c = cell(x[i], y[i] + 0.2, z[i]);
      return c < 0 ? 1 : light[c];
    };
  // the way to more light here, longer the steeper the light falls off
  const toLight = (px, py, pz) => {
    const c = cell(px, py, pz);
    if (c < 0) {
      g[0] = g[1] = g[2] = 0;
      return;
    }
    g[0] = light[c + 1] - light[c - 1];
    g[1] = light[c + W * W] - light[c - W * W];
    g[2] = light[c + W] - light[c - W];
    const l = Math.hypot(g[0], g[1], g[2]);
    const k = l > 1e-5 ? Math.min(1, l * 5) / l : 0;
    g[0] *= k;
    g[1] *= k;
    g[2] *= k;
  };
  const steer = (px, py, pz, thin, old) => {
    // d: the way a new shoot goes
    toLight(px, py, pz);
    const k = old ? 0.6 : 1;
    d[0] += g[0] * K.seek + N(K.wild);
    d[1] += g[1] * K.seek * 0.8 + N(K.wild * 0.7) + K.up * k;
    d[2] += g[2] * K.seek + N(K.wild);
    d[1] *= 1 - K.flat * thin;
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    d[0] /= l;
    d[1] /= l;
    d[2] /= l;
  };
  const kill = (i) => {
    let m = [i];
    while (m.length) {
      const a = m.pop();
      gone[a] = 1;
      if (main[a] >= 0) m.push(main[a]);
      if (side[a] >= 0) m.push(side[a]);
    }
  };

  for (let t = 1; t <= years; t++) {
    // ---- the light of this year: from the sky down through the leaves, spreading sideways as it goes, a little from the south
    if (t > 2) {
      dens.fill(0);
      let far = 2,
        top = 2;
      for (let i = 1; i < n; i++)
        if (!gone[i] && t - year[i] <= 2) {
          const c = cell(x[i], y[i], z[i]);
          if (c >= 0) {
            dens[c] += 1;
            far = Math.max(far, Math.abs(x[i]), Math.abs(z[i]));
            top = Math.max(top, y[i]);
          }
        }
      const b0 = Math.max(1, W / 2 - Math.ceil(far / CELL) - 5),
        b1 = W - b0,
        jt = Math.min(HI - 2, Math.ceil(top / CELL) + 1); // only where the crown is
      for (let j = jt; j >= 0; j--)
        for (let k = b0; k < b1; k++) {
          let c = (j * W + k) * W + b0,
            a = c + W * W;
          for (let i = b0; i < b1; i++, c++, a++) {
            const s = (light[a] * 2 + light[a + 1] + light[a - 1] + light[a + W] * 1.4 + light[a - W] * 0.6) / 6;
            light[c] = s * (dens[c] ? 1 / (1 + K.dark * dens[c]) : 1) + (1 - s) * 0.02;
          }
        }
      if (crowd) crowd(light, CELL, W, HI);
    }
    // ---- what the light brings, from the tips down; the rings
    for (let i = n - 1; i >= 0; i--) {
      q[i] = 0;
      tips[i] = 0;
      size[i] = 1;
    }
    for (let i = n - 1; i >= 0; i--) {
      if (gone[i]) continue;
      const m = main[i],
        s = side[i],
        L = lightAt(i);
      if (m < 0) {
        if (!tipDead[i]) {
          q[i] += L;
          tips[i] += 1;
        }
      }
      if (s < 0 && !budDead[i]) q[i] += L * 0.5 * (t - year[i] < 4 ? 1 : 0);
      if (i) {
        area[i] += tips[i];
        const p = up[i];
        q[p] += q[i];
        tips[p] += tips[i];
        size[p] += size[i];
      } else area[0] += tips[0];
    }
    // ---- branches in the dark are let go; a thick one leaves a stub
    for (let i = 1; i < n; i++)
      if (!gone[i]) {
        const p = up[i],
          isSide = side[p] === i;
        if (gone[p]) {
          gone[i] = 1;
          continue;
        }
        if (!isSide || t - year[i] < 4) continue;
        const low = axis[i] === 1 && axis[p] === 0 && y[p] < K.clear && t > K.first + 2;
        if (q[i] / size[i] < K.shed || low) {
          if (area[i] > 24 && stubs.length < 400)
            stubs.push({ at: p, d: [dx[i], dy[i], dz[i]], area: area[i], year: t, low });
          kill(i);
          side[p] = -1;
          budDead[p] = 1;
        }
      }
    // ---- shared out from the foot up: more to the leader than to the side while it is a pole, more evenly later
    v[0] = (q[0] * K.vigour * (t < 6 ? 1.8 : 1)) / (1 + tips[0] / K.many);
    const n0 = n;
    for (let i = 0; i < n0 && n < MAX - 50; i++) {
      if (gone[i]) continue;
      const m = main[i],
        s = side[i],
        L = lightAt(i),
        pole = axis[i] === 0 && t <= K.first,
        lam = pole ? K.lead[0] : mix3(K.young, K.lead[1], clamp(area[i] / 120, 0, 1));
      const qm = m >= 0 ? q[m] : tipDead[i] ? 0 : L,
        qs = s >= 0 ? q[s] : budDead[i] || t - year[i] >= 4 ? 0 : L * 0.5,
        sum = lam * qm + (1 - lam) * qs;
      if (!(sum > 0)) continue;
      const vm = (v[i] * lam * qm) / sum,
        vs = v[i] - vm;
      if (m >= 0) v[m] = vm;
      if (s >= 0) v[s] = vs;
      if (m < 0 && vm >= 0.75) {
        if (t > K.first && i && R() < K.kink * (axis[i] ? 1 : 0.5)) {
          tipDead[i] = 1;
          budDead[i] = 0;
          if (s < 0) {
            grow(i, true, Math.max(1, vm), t);
          }
        } else grow(i, false, vm, t);
      }
      if (s < 0 && !budDead[i] && vs >= 0.9 && side[i] < 0 && (y[i] > K.clear * 0.55 || t < 4) && i)
        grow(i, true, vs, t);
    }
    if (n > MAX * 0.6 || t % 8 === 0) compact();
    // ---- limbs sink under their load, the more the longer they reach; what grows next year turns up again
    if (t % 5 === 0 || t === years) sink();
  }
  // what died goes out of the lists
  function compact() {
    const to = new Int32Array(n).fill(-1);
    let m = 0;
    for (let i = 0; i < n; i++) if (!gone[i]) to[i] = m++;
    for (let i = 0; i < n; i++) {
      const j = to[i];
      if (j < 0 || j === i) {
        if (j === i) {
          up[j] = i ? to[up[i]] : -1;
          main[j] = main[i] < 0 ? -1 : to[main[i]];
          side[j] = side[i] < 0 ? -1 : to[side[i]];
        }
        continue;
      }
      for (const a of [x, y, z, dx, dy, dz, len, year, tipDead, budDead, axis, area, phase]) a[j] = a[i];
      up[j] = to[up[i]];
      main[j] = main[i] < 0 ? -1 : to[main[i]];
      side[j] = side[i] < 0 ? -1 : to[side[i]];
    }
    for (const s of stubs) s.at = s.at < 0 ? -1 : to[s.at];
    gone.fill(0, 0, n);
    main.fill(-1, m, n);
    side.fill(-1, m, n);
    tipDead.fill(0, m, n);
    budDead.fill(0, m, n);
    area.fill(0, m, n);
    n = m;
  }
  function mix3(a, b, k) {
    return a + (b - a) * k;
  }
  function grow(i, isSide, vig, t) {
    const m = Math.min(K.most, Math.max(1, Math.floor(vig))),
      l = K.shoot * Math.min(1.15, vig / m) * (0.75 + 0.5 * R()) * (axis[i] > 2 ? 0.82 : 1);
    let p = i,
      ph = phase[i];
    d[0] = dx[i];
    d[1] = dy[i];
    d[2] = dz[i];
    if (isSide) {
      // leaves the twig on the side where its bud sits
      const a = K.angle[0] + N(K.angle[1]),
        ref = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      let ux = d[1] * ref[2] - d[2] * ref[1],
        uy = d[2] * ref[0] - d[0] * ref[2],
        uz = d[0] * ref[1] - d[1] * ref[0];
      const ul = Math.hypot(ux, uy, uz);
      ux /= ul;
      uy /= ul;
      uz /= ul;
      const wx = d[1] * uz - d[2] * uy,
        wy = d[2] * ux - d[0] * uz,
        wz = d[0] * uy - d[1] * ux,
        c = Math.cos(ph),
        s = Math.sin(ph),
        ca = Math.cos(a),
        sa = Math.sin(a);
      d[0] = d[0] * ca + (ux * c + wx * s) * sa;
      d[1] = d[1] * ca + (uy * c + wy * s) * sa;
      d[2] = d[2] * ca + (uz * c + wz * s) * sa;
    }
    for (let k = 0; k < m; k++) {
      const thin = axis[i] + (isSide ? 1 : 0) > 0 ? 1 : 0;
      if (axis[i] === 0 && !isSide) d[1] += t <= K.first ? 0.35 : K.mast || 0;
      steer(x[p], y[p], z[p], thin, t > 12);
      if (d[1] < -0.25) {
        d[1] = -0.25;
        const q2 = Math.hypot(d[0], d[1], d[2]);
        d[0] /= q2;
        d[1] /= q2;
        d[2] /= q2;
      }
      ph += K.turn + N(0.3);
      const j = add(p, d, l, t, ph, isSide && k === 0);
      if (k === 0 && isSide) side[i] = j;
      else main[p] = j;
      p = j;
    }
  }
  function sink() {
    for (let i = n - 1; i >= 0; i--) {
      wt[i] = 0;
      mom[i] = 0;
    }
    // weight of wood and leaves beyond each joint, and where it hangs
    const cx = new Float64Array(n),
      cz = new Float64Array(n);
    for (let i = n - 1; i > 0; i--) {
      if (gone[i]) continue;
      const w = area[i] * len[i] * 0.02 + 0.1;
      wt[i] += w;
      cx[i] += x[i] * w;
      cz[i] += z[i] * w;
      const p = up[i];
      wt[p] += wt[i];
      cx[p] += cx[i];
      cz[p] += cz[i];
    }
    // rotate each joint down by what its load asks and its thickness allows; everything beyond turns with it
    const ra = new Float64Array(n * 4);
    ra[3] = 1; // a turn for each joint, as a quaternion
    for (let i = 1; i < n; i++) {
      if (gone[i]) continue;
      const p = up[i],
        a = p * 4,
        o = i * 4;
      let qx = ra[a],
        qy = ra[a + 1],
        qz = ra[a + 2],
        qw = ra[a + 3];
      const arm = Math.hypot(cx[i] / wt[i] - x[p], cz[i] / wt[i] - z[p]),
        r3 = Math.pow(area[i] + 2, 1.5),
        ang = Math.min(0.055, ((K.sag * wt[i] * arm) / r3) * len[i] * 0.3) * (axis[i] ? 1 : 0);
      const h = Math.hypot(dx[i], dz[i]);
      if (ang > 1e-5 && h > 0.05) {
        // about the level line square to it
        const ax = (-dz[i] / h) * -1,
          az = (dx[i] / h) * -1,
          s = Math.sin(ang / 2),
          c = Math.cos(ang / 2),
          bx = ax * s,
          bz = az * s;
        const nx = c * qx + bx * qw - bz * qy,
          ny = c * qy + bz * qx - bx * qz,
          nz = c * qz + bz * qw + bx * qy,
          nw = c * qw - bx * qx - bz * qz;
        qx = nx;
        qy = ny;
        qz = nz;
        qw = nw;
      }
      ra[o] = qx;
      ra[o + 1] = qy;
      ra[o + 2] = qz;
      ra[o + 3] = qw;
    }
    for (let i = 1; i < n; i++) {
      if (gone[i]) continue;
      const o = i * 4,
        qx = ra[o],
        qy = ra[o + 1],
        qz = ra[o + 2],
        qw = ra[o + 3],
        vx = dx[i],
        vy = dy[i],
        vz = dz[i],
        tx = 2 * (qy * vz - qz * vy),
        ty = 2 * (qz * vx - qx * vz),
        tz = 2 * (qx * vy - qy * vx);
      dx[i] = vx + qw * tx + qy * tz - qz * ty;
      dy[i] = vy + qw * ty + qz * tx - qx * tz;
      dz[i] = vz + qw * tz + qx * ty - qy * tx;
      const p = up[i];
      x[i] = x[p] + dx[i] * len[i];
      y[i] = Math.max(y[p] - 0.2 * len[i], y[p] + dy[i] * len[i], 1.3);
      z[i] = z[p] + dz[i] * len[i];
    }
  }
  compact();
  const thick = Math.log(K.trunk / K.tip) / Math.log(area[0]); // the pipe rule: a joint is as thick as all the wood it ever fed, to this power
  return {
    r: (i) => K.tip * Math.pow(Math.max(1, area[i]), thick),
    thick,
    K,
    n,
    x,
    y,
    z,
    dx,
    dy,
    dz,
    up,
    main,
    side,
    area,
    year,
    gone,
    axis,
    stubs: stubs.filter((s) => s.at >= 0),
    light,
    lightAt: (px, py, pz) => {
      const c = cell(px, py, pz);
      return c < 0 ? 1 : light[c];
    },
    years,
  };
}
