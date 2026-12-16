// The creek's rocks as a body feels them: obstacles as js/parkour.js colliderOf() makes them (near, span, top ...), read off the same
// shape that is drawn, turned and sized the same way. Plain numbers, usable in node.
//
//   solidsOf(rock, shape, ground)  (ground: the lowest round it)  → one or two colliders for js/move/world.js    rock: { id, x, y, z, yaw, k, ky }, see js/world/creek/plan.js
//
// A rock higher than a step over the ground there is two things, so that one can stand on its foot and still has its side in front
// of him: `foot`, its low parts (only to stand on), and the rock itself, which stops a body at the line where it is BLOCK m high.
// near(): d is measured to that line, not to the middle: d = R on the line, less inside it; nx, nz the way out, at a right angle to it.
import { solidOf } from './shapes.js';

export const BLOCK = 0.3; // m over the ground: from here up a rock is in the way
const AHEAD = 0.12; // m: so much farther in it is looked at too. Higher than a step there: it stops him at its line, and not 2 cm later and then by a push back
const EDGE = 40,
  LEVEL = 0.04; // the net on which the way to the line is kept; heights it is worked out for, in steps of this
const lines = new Map(); // shape and level → that net

// metres (of the shape, at size 1) from every place of a net to the line where the shape is `level` high, less than 0 inside it
function lineAt(shape, step) {
  const key = shape.id * 128 + step,
    old = lines.get(key);
  if (old) return old;
  const { n, x0, step: e, top } = solidOf(shape),
    level = step * LEVEL,
    h = (i) => (top[i] === top[i] ? top[i] - level : -1),
    seg = [],
    cut = (a, b, ha, hb) => {
      const t = ha / (ha - hb);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
  for (let v = 0; v < n - 1; v++)
    for (let u = 0; u < n - 1; u++) {
      const i = v * n + u,
        c = [h(i), h(i + 1), h(i + n + 1), h(i + n)];
      if (c.every((x) => x >= 0) || c.every((x) => x < 0)) continue;
      const p = [
          [u, v],
          [u + 1, v],
          [u + 1, v + 1],
          [u, v + 1],
        ],
        x = [];
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4;
        if (c[k] >= 0 !== c[j] >= 0) x.push(cut(p[k], p[j], c[k], c[j]));
      }
      for (let k = 0; k + 1 < x.length; k += 2)
        seg.push(x0 + x[k][0] * e, x0 + x[k][1] * e, x0 + x[k + 1][0] * e, x0 + x[k + 1][1] * e);
    }
  const E = EDGE,
    g = 2.6 / (E - 1),
    d = new Float32Array(E * E),
    inside = (x, z) => {
      const u = Math.round((x - x0) / e),
        v = Math.round((z - x0) / e);
      return u >= 0 && v >= 0 && u < n && v < n && h(v * n + u) >= 0;
    };
  let least = 0;
  for (let v = 0, i = 0; v < E; v++)
    for (let u = 0; u < E; u++, i++) {
      const x = -1.3 + u * g,
        z = -1.3 + v * g;
      let b = 9;
      for (let s = 0; s < seg.length; s += 4) {
        const ax = seg[s],
          az = seg[s + 1],
          dx = seg[s + 2] - ax,
          dz = seg[s + 3] - az,
          l = dx * dx + dz * dz,
          t = l > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)) : 0,
          q = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
        if (q < b) b = q;
      }
      d[i] = inside(x, z) ? -Math.sqrt(b) : Math.sqrt(b);
      if (d[i] < least) least = d[i];
    }
  const L = { d, g, least, any: seg.length > 0 };
  lines.set(key, L);
  return L;
}

export function solidsOf(rock, shape, ground) {
  const { x: X, y: Y0, z: Z, k, ky } = rock,
    H = k * ky,
    c = Math.cos(rock.yaw),
    s = Math.sin(rock.yaw),
    S = solidOf(shape),
    g0 = ground,
    R = k,
    hi = Y0 + shape.high * H,
    tall = hi - g0 > BLOCK + 0.06,
    level = Math.max(-9, Math.min(60, Math.round((g0 + BLOCK - Y0) / H / LEVEL))),
    block = tall ? Y0 + level * LEVEL * H : Infinity;
  const { n, x0, step, top } = S,
    far = k * (shape.far ??= reach(shape));
  const height = (x, z) => {
    // of its upper side over a place, or NaN beside it
    const dx = (x - X) / k,
      dz = (z - Z) / k,
      u = (dx * c - dz * s - x0) / step,
      v = (dx * s + dz * c - x0) / step;
    if (!(u >= 0 && v >= 0 && u < n - 1 && v < n - 1)) return NaN;
    const a = u | 0,
      b = v | 0,
      e = u - a,
      f = v - b,
      i = b * n + a,
      p = top[i],
      q = top[i + 1],
      r = top[i + n],
      t = top[i + n + 1],
      h = (p * (1 - e) + q * e) * (1 - f) + (r * (1 - e) + t * e) * f;
    if (h === h) return Y0 + h * H;
    const m = top[i + (e > 0.5 ? 1 : 0) + (f > 0.5 ? n : 0)];
    return m === m ? Y0 + m * H : NaN; // the rim of the net
  };
  const obs = { id: rock.id, kind: 'boulder', at: [X, -Z], params: { h: hi - g0 }, rock },
    common = { o: obs, kind: 'boulder', h: hi - g0, g0, cx: X, cz: Z, far, topMax: hi, botMin: g0 - 0.5, vary: true }; // o.rock: the rock, for who asks what he stands on
  const thing = (id, f) => {
    const t = { id, ...common, ...f };
    t.surf = { kind: 'obs', c: t };
    return t;
  };
  const foot = thing(rock.id + (tall ? ':foot' : ''), {
    R: 0,
    r: 0,
    vaultable: false,
    small: !tall,
    topMax: tall ? block : hi,
    near: (x, z, o = {}) => {
      o.d = 1e3;
      o.nx = 1;
      o.nz = 0;
      o.u = 0;
      o.r = 0;
      o.y0 = g0;
      o.qx = X;
      o.qz = Z;
      return o;
    },
    span: () => null,
    top: (x, z) => {
      const h = height(x, z);
      return h > g0 - 0.6 && h < block ? h : null;
    },
  });
  if (!tall) return [foot];
  let L = null;
  const near = (x, z, o = {}) => {
    L ??= lineAt(shape, level);
    const wx = (x - X) / k,
      wz = (z - Z) / k,
      ox = wx * c - wz * s,
      oz = wx * s + wz * c,
      E = EDGE,
      lim = 1.2999,
      px = ox < -lim ? -lim : ox > lim ? lim : ox,
      pz = oz < -lim ? -lim : oz > lim ? lim : oz,
      u = (px + 1.3) / L.g,
      v = (pz + 1.3) / L.g,
      a = Math.min(E - 2, u | 0),
      b = Math.min(E - 2, v | 0),
      e = u - a,
      f = v - b,
      i = b * E + a,
      D = L.d,
      p = D[i],
      q = D[i + 1],
      r = D[i + E],
      t = D[i + E + 1];
    let gx = (q - p) * (1 - f) + (t - r) * f,
      gz = (r - p) * (1 - e) + (t - q) * e;
    const l = Math.sqrt(gx * gx + gz * gz),
      off = Math.sqrt((ox - px) ** 2 + (oz - pz) ** 2);
    if (l > 1e-9) {
      gx /= l;
      gz /= l;
    } else {
      gx = 1;
      gz = 0;
    }
    if (off > 0) {
      gx = (ox - px) / off;
      gz = (oz - pz) / off;
    }
    o.d = R + k * ((p * (1 - e) + q * e) * (1 - f) + (r * (1 - e) + t * e) * f + off);
    o.nx = gx * c + gz * s;
    o.nz = -gx * s + gz * c;
    o.u = 0;
    o.r = R;
    o.y0 = g0;
    o.dx = x;
    o.dz = z;
    o.qx = X;
    o.qz = Z;
    return o; // dx, dz: the place asked for, for span()
  };
  // the highest of the rock from its line in to the place d deep
  const span = (d, m, o = []) => {
    if (d >= R) return null;
    let h = -Infinity;
    for (const f of [1, 0.6, 0.3]) {
      const w = (m.d - R) * (1 - f) + (m.d - d) * f,
        i = m.d > R ? w : (m.d - d) * f,
        y = height(m.dx - m.nx * i, m.dz - m.nz * i);
      if (y > h) h = y;
    }
    {
      const i = m.d - d + AHEAD,
        y = height(m.dx - m.nx * i, m.dz - m.nz * i);
      if (y > h) h = y;
    }
    o[0] = g0 - 0.5;
    o[1] = h === -Infinity ? block : h;
    return o;
  };
  return [
    thing(rock.id, {
      R,
      r: R,
      vaultable: true,
      small: true,
      near,
      span,
      top: (x, z) => {
        const h = height(x, z);
        return h >= block ? h : null;
      },
    }),
    foot,
  ];
}
function reach(shape) {
  const p = shape.lods[0].position;
  let r = 0;
  for (let i = 0; i < p.length; i += 3) r = Math.max(r, Math.hypot(p[i], p[i + 2]));
  return r + 0.02;
}

// where the rock leaves the water: { r: half its width across the stream (fx, fz), l: half its length along it, x, z the middle } at height y, or null
export function waterline(rock, shape, y, fx, fz) {
  const { n, x0, step, top } = solidOf(shape),
    H = rock.k * rock.ky,
    c = Math.cos(rock.yaw),
    s = Math.sin(rock.yaw);
  let a0 = 1e9,
    a1 = -1e9,
    b0 = 1e9,
    b1 = -1e9,
    N = 0;
  for (let v = 0; v < n; v += 2)
    for (let u = 0; u < n; u += 2) {
      const h = top[v * n + u];
      if (!(rock.y + h * H >= y)) continue;
      const ox = (x0 + u * step) * rock.k,
        oz = (x0 + v * step) * rock.k,
        wx = ox * c + oz * s,
        wz = -ox * s + oz * c,
        a = wx * fx + wz * fz,
        b = -wx * fz + wz * fx;
      N++;
      if (a < a0) a0 = a;
      if (a > a1) a1 = a;
      if (b < b0) b0 = b;
      if (b > b1) b1 = b;
    }
  if (N < 3) return null;
  const a = (a0 + a1) / 2,
    b = (b0 + b1) / 2;
  return { l: (a1 - a0) / 2, r: (b1 - b0) / 2, x: rock.x + a * fx - b * fz, z: rock.z + a * fz + b * fx };
}

// the best place to stand on it: the middle of the widest part of its top that is over height y → { x, y, z, r } (r: how wide it is there), or null
export function standOn(rock, shape, y) {
  const { n, x0, step, top } = solidOf(shape),
    H = rock.k * rock.ky,
    c = Math.cos(rock.yaw),
    s = Math.sin(rock.yaw),
    low = Math.max((y - rock.y) / H, shape.high - 0.22 / H),
    off = [],
    on = [];
  let best = null,
    far = 0;
  for (let v = 0; v < n; v += 2) for (let u = 0; u < n; u += 2) (top[v * n + u] >= low ? on : off).push(u, v);
  for (let i = 0; i < on.length; i += 2) {
    let d = 1e9;
    for (let j = 0; j < off.length; j += 2) {
      const q = (on[i] - off[j]) ** 2 + (on[i + 1] - off[j + 1]) ** 2;
      if (q < d) d = q;
    }
    if (d > far) {
      far = d;
      best = i;
    }
  }
  if (best === null) return null;
  const u = on[best],
    v = on[best + 1],
    ox = (x0 + u * step) * rock.k,
    oz = (x0 + v * step) * rock.k;
  return {
    x: rock.x + ox * c + oz * s,
    y: rock.y + top[v * n + u] * H,
    z: rock.z - ox * s + oz * c,
    r: (Math.sqrt(far) - 1) * step * rock.k,
  };
}
