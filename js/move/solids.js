// The solid things of the real world (every profile but legacy): what each one is, and a grid that finds the few near a point.
// js/move/world.js asks the questions; nothing here knows the body. No DOM, no drawing; the same numbers as what is drawn.
//
// A thing answers as an obstacle does (js/parkour.js colliderOf): near(x, z, o), span(d, n, o), top(x, z), R, far, cx, cz, topMax.
// New with them: `vary` (its radius changes along it: n.r, not R), `botMin` (nothing of it is lower than this), and
//   chain   a round thing along a line: the limb of a tree, a fallen log, a hammock      { limb: true, low: true, tree, pts } for a limb
//   round   a stump or a boulder, as high in every direction as its picture (js/world/prop-shapes.js)
//   fence   a thin thing that stands: a wall, a rail, a post, the hand rope of a bridge
//   lid     a flat thing with air under it: boards, a net, a roof.  kind 'branch' (it is ducked under like one), lid: true, over(x, z), under(x, z)
//   block   a building: its outline, the tops of its walls and its roof (a real place's houses, js/world/real/village.js); kind 'house'.
//           Nobody walks through its walls; one may stand on its roof
import * as TH from '../th-model.js';
import { SHAPES } from '../world/prop-shapes.js';
import { LEAN_TOP, radiusAt } from '../world/forest/plan.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  TOP = scratch(),
  hyp = (a, b) => Math.sqrt(a * a + b * b);
// Every thing is one and the same shape of object, whatever it is: the questions of js/move/world.js stay fast and leave no garbage
const done = (f) => {
  const c = {
    id: f.id,
    o: f.o,
    kind: f.kind,
    vary: !!f.vary,
    vaultable: !!f.vaultable,
    small: !!f.small,
    limb: !!f.limb,
    low: !!f.low,
    lid: !!f.lid,
    net: !!f.net,
    thin: !!f.thin,
    R: f.R,
    r: f.r ?? f.R,
    L: f.L ?? 0,
    h: f.h ?? 0,
    g0: f.g0 ?? 0,
    dx: f.dx ?? 0,
    dz: f.dz ?? 0,
    ax: f.ax ?? 0,
    az: f.az ?? 0,
    bx: f.bx ?? 0,
    bz: f.bz ?? 0,
    ya: f.ya ?? 0,
    yb: f.yb ?? 0,
    cx: f.cx,
    cz: f.cz,
    far: f.far,
    wide: f.wide ?? f.far,
    topMax: f.topMax,
    botMin: f.botMin,
    near: f.near,
    span: f.span,
    top: f.top,
    aside: f.aside ?? null,
    under: f.under ?? null,
    over: f.over ?? null,
    room: f.room ?? null,
    spots: f.spots ?? null,
    door: f.door ?? null,
    pts: f.pts ?? null,
    tree: f.tree ?? null,
    thLimb: f.thLimb ?? null,
    prop: f.prop ?? null,
    own: f.own ?? null,
    surf: null,
  };
  c.surf = { kind: 'obs', c };
  return c;
};
// an obstacle the person has placed (js/parkour.js colliderOf) as such a thing
export const placedThing = (c) =>
  c.pts || c.kind === 'ramp'
    ? c
    : done({ ...c, wide: c.L ? c.R : c.far, botMin: c.L ? Math.min(c.ya, c.yb) - c.R - 0.01 : c.g0 - 0.5 });

// An object for near() to fill, with every number it may get in place from the start: then filling it leaves no garbage
export function scratch() {
  return {
    d: 0.5,
    nx: 0.5,
    nz: 0.5,
    u: 0.5,
    y0: 0.5,
    qx: 0.5,
    qz: 0.5,
    r: 0.5,
    dx: 0.5,
    dz: 0.5,
    dy: 0.5,
    y1: 0.5,
    a: 0.5,
  };
}
// The middle and the radius of a trunk y metres above its foot, leaning as it is drawn. A tree of the app stands straight.
export function bole(t, y, o = {}) {
  if (!t.f) {
    o.x = t.x;
    o.z = t.z;
    o.r = TH.trunkRadius(t.A, clamp(y, 0, t.top));
    if (t.lean) {
      const h = clamp(y, 0, t.lean.h);
      o.x += t.lean.x * h;
      o.z += t.lean.z * h;
    } // a ladder leans against its floor (js/treehouse/ways.js)
    return o;
  }
  const f = t.f,
    h = Math.max(0, y),
    l = h < LEAN_TOP ? h : LEAN_TOP + 7 * (1 - Math.exp(-(h - LEAN_TOP) / 7)),
    a = f.base * 0.55,
    u = clamp((h - a) / (f.base * 0.4 + f.H * 0.6 - a), 0, 1),
    s = u * u * (3 - 2 * u); // js/world/forest/plan.js axisShift, which leaves an array behind every time
  o.x = t.x + f.lean[0] * l + f.off[0] * s;
  o.z = t.z + f.lean[1] * l + f.off[1] * s;
  o.r = radiusAt(f, h);
  return o;
}
// The same for a body whose feet are y - 1 over the foot of the tree: the roots spread, and his shins may not be in them
export function girth(t, y, o) {
  bole(t, y, o);
  if (y < 2.2) {
    const h = Math.max(0, y - 0.65),
      r = (t.f ? radiusAt(t.f, h) : TH.trunkRadius(t.A, clamp(h, 0, t.top))) - 0.03;
    if (r > o.r) o.r = r;
  }
  return o;
}
export const heightOf = (t) => t.hard ?? t.top; // how far up it stops a body

// ---------------------------------------------------------------- things
// pts: [x, y of the middle, z, r] along the line. down: it lies on the ground, there is no way under it
export function chain(id, pts, { kind = 'log', down = 0, stand = true, ...more } = {}) {
  const n = pts.length - 1,
    a = pts[0],
    b = pts[n],
    L = hyp(b[0] - a[0], b[2] - a[2]) || 1e-6,
    seg = [];
  let R = 0,
    hi = -Infinity,
    lo = Infinity,
    sum = 0,
    x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const p of pts) {
    R = Math.max(R, p[3]);
    hi = Math.max(hi, p[1] + p[3]);
    lo = Math.min(lo, p[1] - p[3]);
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    z0 = Math.min(z0, p[2]);
    z1 = Math.max(z1, p[2]);
  }
  for (let i = 0; i < n; i++) {
    const p = pts[i],
      q = pts[i + 1],
      l = hyp(q[0] - p[0], q[2] - p[2]) || 1e-6;
    seg.push({
      x: p[0],
      z: p[2],
      dx: (q[0] - p[0]) / l,
      dz: (q[2] - p[2]) / l,
      l,
      y: p[1],
      dy: q[1] - p[1],
      r: p[3],
      dr: q[3] - p[3],
      s: sum,
    });
    sum += l;
  }
  const c = {
    id,
    o: { id, kind },
    kind,
    vary: true,
    vaultable: false,
    small: false,
    ...more,
    pts,
    R,
    r: R,
    L: sum,
    dx: (b[0] - a[0]) / L,
    dz: (b[2] - a[2]) / L,
    cx: (x0 + x1) / 2,
    cz: (z0 + z1) / 2,
    topMax: hi,
    botMin: lo - down,
  };
  c.far = hyp(x1 - x0, z1 - z0) / 2 + R;
  c.wide = 0;
  for (const p of pts) c.wide = Math.max(c.wide, Math.abs((p[0] - c.cx) * -c.dz + (p[2] - c.cz) * c.dx) + p[3]); // nothing of it is farther than this from the straight line through its middle
  c.near = (x, z, o = {}) => {
    let best = 1e30,
      S = seg[0],
      k = 0.1;
    for (let i = 0; i < seg.length; i++) {
      const s = seg[i],
        u = clamp((x - s.x) * s.dx + (z - s.z) * s.dz, 0, s.l),
        ex = x - s.x - s.dx * u,
        ez = z - s.z - s.dz * u,
        d = ex * ex + ez * ez;
      if (d < best) {
        best = d;
        S = s;
        k = u;
      }
    }
    const f = k / S.l,
      qx = S.x + S.dx * k,
      qz = S.z + S.dz * k;
    let nx = x - qx,
      nz = z - qz;
    const d = Math.sqrt(best);
    if (d > 1e-6) {
      nx /= d;
      nz /= d;
    } else {
      nx = -S.dz;
      nz = S.dx;
    }
    o.d = d;
    o.nx = nx;
    o.nz = nz;
    o.u = (S.s + k) / sum;
    o.y0 = S.y + S.dy * f;
    o.r = S.r + S.dr * f;
    o.qx = qx;
    o.qz = qz;
    o.dx = S.dx;
    o.dz = S.dz;
    o.dy = S.dy / S.l;
    return o;
  };
  c.span = (d, m, o = []) => {
    if (d >= m.r) return null;
    const h = Math.sqrt(m.r * m.r - d * d);
    o[0] = m.y0 - h - down;
    o[1] = m.y0 + h;
    return o;
  };
  c.top = stand
    ? (x, z) => {
        const m = c.near(x, z, TOP);
        return m.d > m.r * 0.8 ? null : m.y0 + Math.sqrt(m.r * m.r - m.d * m.d);
      }
    : () => null;
  c.aside = (x, z) => {
    const m = c.near(x, z, TOP);
    return m.d * (m.nx * -c.dz + m.nz * c.dx);
  }; // how far beside its middle a point is, + toward (-dz, dx): a bent log is walked along its bend
  return done(c);
}

const DIRS = 16,
  RINGS = 8,
  TAU = 2 * Math.PI;
// reach[16], height[16][8]: as js/world/prop-shapes.js has them, but in the world: y is a real height
function round(id, kind, x, z, foot, reach, height, more = {}) {
  let R = 0,
    hi = -Infinity;
  reach.forEach((r) => {
    R = Math.max(R, r);
  });
  height.forEach((h) =>
    h.forEach((y) => {
      hi = Math.max(hi, y);
    }),
  );
  const c = {
    id,
    o: { id, kind },
    kind,
    vary: true,
    vaultable: true,
    small: true,
    ...more,
    R,
    h: hi - foot,
    g0: foot,
    cx: x,
    cz: z,
    far: R,
    topMax: hi,
    botMin: foot - 0.5,
  };
  const at = (n, s) => {
    const a = n.a,
      i = Math.floor(a),
      f = a - i,
      A = height[i % DIRS],
      B = height[(i + 1) % DIRS],
      k = Math.min(RINGS - 1.001, Math.max(0, s) * (RINGS - 1)),
      j = Math.floor(k),
      g = k - j;
    return (A[j] * (1 - g) + A[j + 1] * g) * (1 - f) + (B[j] * (1 - g) + B[j + 1] * g) * f;
  };
  c.near = (px, pz, o = {}) => {
    const dx = px - x,
      dz = pz - z,
      d = hyp(dx, dz),
      a = ((Math.atan2(dz, dx) / TAU + 1) % 1) * DIRS,
      i = Math.floor(a),
      f = a - i;
    o.a = a;
    o.d = d;
    o.r = reach[i % DIRS] * (1 - f) + reach[(i + 1) % DIRS] * f;
    if (d > 1e-6) {
      o.nx = dx / d;
      o.nz = dz / d;
    } else {
      o.nx = 1;
      o.nz = 0;
    }
    o.u = 0;
    o.y0 = foot;
    o.qx = x;
    o.qz = z;
    return o;
  };
  c.span = (d, n, o = []) => {
    if (d >= n.r) return null;
    o[0] = foot - 0.5;
    o[1] = at(n, d / n.r);
    return o;
  };
  c.top = (px, pz) => {
    const n = c.near(px, pz, TOP);
    return n.d > n.r * 0.96 ? null : at(n, n.d / n.r);
  };
  return done(c);
}

// from (ax, az) to (bx, bz), R thick to either side; lo(u), hi(u): how high it stands, or two numbers
export function fence(id, kind, ax, az, bx, bz, R, lo, hi, more = {}) {
  const L = hyp(bx - ax, bz - az) || 1e-6,
    dx = (bx - ax) / L,
    dz = (bz - az) / L,
    f = typeof lo === 'function',
    y = (g, u) => (f ? g(u) : g);
  let top = -Infinity,
    bot = Infinity;
  for (let k = 0; k <= 8; k++) {
    top = Math.max(top, y(hi, k / 8));
    bot = Math.min(bot, y(lo, k / 8));
  }
  const c = {
    id,
    o: { id, kind },
    kind,
    vaultable: false,
    small: false,
    ...more,
    R,
    r: R,
    L,
    ax,
    az,
    bx,
    bz,
    dx,
    dz,
    cx: (ax + bx) / 2,
    cz: (az + bz) / 2,
    far: L / 2 + R,
    wide: R,
    topMax: top,
    botMin: bot,
  };
  c.near = (x, z, o = {}) => {
    const u = clamp((x - ax) * dx + (z - az) * dz, 0, L),
      ex = x - ax - dx * u,
      ez = z - az - dz * u,
      d = hyp(ex, ez);
    o.d = d;
    if (d > 1e-6) {
      o.nx = ex / d;
      o.nz = ez / d;
    } else {
      o.nx = -dz;
      o.nz = dx;
    }
    o.u = u / L;
    o.r = R;
    o.y0 = y(lo, o.u);
    o.y1 = y(hi, o.u);
    o.qx = ax + dx * u;
    o.qz = az + dz * u;
    return o;
  };
  c.span = (d, n, o = []) => {
    if (d >= R) return null;
    o[0] = n.y0;
    o[1] = n.y1;
    return o;
  };
  c.top = () => null;
  return done(c);
}

// edge(x, z, o) → fills d (how far outside its outline, negative inside) and nx, nz (the way out); under, over: heights at a point
export function lid(id, cx, cz, far, edge, under, over, topMax, botMin, { stand = false, ...more } = {}) {
  const c = {
    id,
    o: { id, kind: 'branch' },
    kind: 'branch',
    lid: true,
    vaultable: false,
    small: false,
    ...more,
    R: 0,
    r: 0,
    cx,
    cz,
    far,
    topMax,
    botMin,
    under,
    over,
  };
  c.near = (x, z, o = {}) => {
    edge(x, z, o);
    const k = Math.max(0, o.d) + 0.01,
      qx = x - o.nx * k * (o.d > 0),
      qz = z - o.nz * k * (o.d > 0);
    o.u = 0;
    o.r = 0;
    o.qx = qx;
    o.qz = qz;
    o.y0 = under(qx, qz);
    o.y1 = over(qx, qz);
    return o;
  };
  c.span = (d, n, o = []) => {
    if (d > 1e-3) return null;
    o[0] = n.y0;
    o[1] = n.y1;
    return o;
  };
  c.top = stand
    ? (x, z) => {
        const n = c.near(x, z, TOP);
        return n.d > 0 ? null : n.y1;
      }
    : () => null;
  return done(c);
}
// A building: o its outline [x, z, ...] (either way round), g the ground at its foot, t the top of its wall at each corner, r its roof
// as triangles [x, y, z] * 3 ... (scene metres, as village.json has them). near(): d to the outline (less than 0 inside), the way
// out at a right angle to the nearest wall; y0 its foot, y1 the top of the wall there, or of the roof over a point inside.
export function block(id, o, g, t, r, more = {}) {
  const N = o.length / 2,
    O = Float64Array.from(o),
    T = Float64Array.from(t),
    Rf = Float64Array.from(r);
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity,
    top = g;
  for (let i = 0; i < N; i++) {
    x0 = Math.min(x0, O[2 * i]);
    x1 = Math.max(x1, O[2 * i]);
    z0 = Math.min(z0, O[2 * i + 1]);
    z1 = Math.max(z1, O[2 * i + 1]);
    top = Math.max(top, T[i]);
  }
  for (let k = 1; k < Rf.length; k += 3) top = Math.max(top, Rf[k]);
  const cx = (x0 + x1) / 2,
    cz = (z0 + z1) / 2,
    inside = (x, z) => {
      if (x < x0 || x > x1 || z < z0 || z > z1) return false;
      let c = false;
      for (let i = 0, j = N - 1; i < N; j = i++) {
        const xi = O[2 * i],
          zi = O[2 * i + 1],
          xj = O[2 * j],
          zj = O[2 * j + 1];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
      }
      return c;
    },
    // the roof over a point: the highest of its triangles there (none: the highest wall top)
    roof = (x, z) => {
      let y = -Infinity;
      for (let k = 0; k < Rf.length; k += 9) {
        const ax = Rf[k],
          az = Rf[k + 2],
          bx = Rf[k + 3] - ax,
          bz = Rf[k + 5] - az,
          qx = Rf[k + 6] - ax,
          qz = Rf[k + 8] - az,
          px = x - ax,
          pz = z - az,
          den = bx * qz - bz * qx;
        if (Math.abs(den) < 1e-9) continue;
        const u = (px * qz - pz * qx) / den,
          v = (bx * pz - bz * px) / den;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        y = Math.max(y, Rf[k + 1] + (Rf[k + 4] - Rf[k + 1]) * u + (Rf[k + 7] - Rf[k + 1]) * v);
      }
      return y > -Infinity ? y : top;
    };
  const c = {
    id,
    o: { id, kind: 'house' },
    kind: 'house',
    vaultable: false,
    small: false,
    ...more,
    R: 0,
    r: 0,
    cx,
    cz,
    far: hyp(x1 - x0, z1 - z0) / 2 + 0.01,
    topMax: top,
    botMin: g - 1,
  };
  c.near = (x, z, o = {}) => {
    let best = Infinity,
      qx = x,
      qz = z,
      wt = g;
    for (let i = 0, j = N - 1; i < N; j = i++) {
      const ax = O[2 * j],
        az = O[2 * j + 1],
        ex = O[2 * i] - ax,
        ez = O[2 * i + 1] - az,
        L2 = ex * ex + ez * ez,
        u = L2 > 1e-12 ? clamp(((x - ax) * ex + (z - az) * ez) / L2, 0, 1) : 0,
        px = ax + ex * u,
        pz = az + ez * u,
        d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < best) {
        best = d2;
        qx = px;
        qz = pz;
        wt = T[j] + (T[i] - T[j]) * u;
      }
    }
    const d = Math.sqrt(best),
      inn = inside(x, z);
    o.d = inn ? -d : d;
    if (d > 1e-6) {
      o.nx = ((x - qx) / d) * (inn ? -1 : 1);
      o.nz = ((z - qz) / d) * (inn ? -1 : 1);
    } else {
      o.nx = x - cx;
      o.nz = z - cz;
      const l = hyp(o.nx, o.nz) || 1;
      o.nx /= l;
      o.nz /= l;
    }
    o.u = 0;
    o.r = 0;
    o.qx = qx;
    o.qz = qz;
    o.y0 = g - 1;
    o.y1 = inn ? Math.max(wt, roof(x, z)) : wt;
    return o;
  };
  c.span = (d, n, o = []) => {
    if (d > 1e-3) return null;
    o[0] = n.y0;
    o[1] = n.y1;
    return o;
  };
  c.top = (x, z) => (inside(x, z) ? roof(x, z) : null);
  return done(c);
}

// the outline of a rectangle w x l, turned by yaw as three.js turns a mesh
export function rectEdge(cx, cz, yaw, w, l) {
  const s = Math.sin(yaw),
    c = Math.cos(yaw),
    W = w / 2,
    H = l / 2;
  return (x, z, o) => {
    const X = x - cx,
      Z = z - cz,
      lx = X * c - Z * s,
      lz = X * s + Z * c,
      ax = Math.abs(lx) - W,
      az = Math.abs(lz) - H,
      gx = lx < 0 ? -1 : 1,
      gz = lz < 0 ? -1 : 1;
    let nx, nz;
    if (ax > 0 && az > 0) {
      const d = hyp(ax, az);
      o.d = d;
      nx = (gx * ax) / d;
      nz = (gz * az) / d;
    } else if (ax > az) {
      o.d = ax;
      nx = gx;
      nz = 0;
    } else {
      o.d = az;
      nx = 0;
      nz = gz;
    }
    o.nx = nx * c + nz * s;
    o.nz = -nx * s + nz * c;
    return o;
  };
}

// ---------------------------------------------------------------- trees and the forest floor
export const LIMB_FROM = 0.05; // m: a limb thinner than this (radius) bends; where a limb gets thinner, it ends for the body
export function limbsOf(t) {
  // the big limbs of a tree the app models (js/th-model.js), where js/world/tree-grow.js draws them
  const out = [],
    A = t.A;
  if (!A?.limbs) return out;
  for (const L of A.limbs) {
    const n = L.pts.length,
      pts = [];
    for (let i = 0; i < n && L.rad[i] >= LIMB_FROM; i++)
      if (i < 2 || i % 2 === 1 || L.rad[i + 1] < LIMB_FROM || i === n - 1)
        pts.push([
          t.x + L.basePos.x + L.pts[i].x,
          t.base + L.basePos.y + L.pts[i].y,
          t.z + L.basePos.z + L.pts[i].z,
          L.rad[i] * (1 + 0.38 * Math.exp(((-i / (n - 1)) * L.L) / Math.max(0.12, L.d0 * 1.1))),
        ]);
    if (pts.length > 1)
      out.push(chain(`l${t.rec.id}.${L.k}`, pts, { limb: true, low: true, vaultable: true, tree: t, thLimb: L }));
  }
  return out;
}

// One log, stump or boulder of js/world/floor-props.js, as js/world/forest-floor.js fillProps() puts its model there
export function propSolid(p) {
  const x = p.at[0],
    z = -p.at[1],
    id = 'w' + p.id,
    k = p.scale,
    S = SHAPES[p.kind][p.v];
  if (p.kind === 'log') {
    const pitch = Math.atan2(p.y1 - p.y0, p.params.length),
      y = (p.y0 + p.y1) / 2 + (p.v === 0 ? 0.1 : 0.02) * k,
      n = S.r.length - 1,
      ct = Math.cos(p.turn),
      st = Math.sin(p.turn),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const pts = S.r.map((r, i) => {
      const lx = S.L * (0.02 + (0.96 * i) / n - 0.5) * k,
        ly = (S.top[i] - r) * k,
        lz = S.z[i] * k,
        X = lx * cp - ly * sp,
        Y = lx * sp + ly * cp;
      return [x + X * ct + lz * st, y + Y, z - X * st + lz * ct, r * k];
    });
    return chain(id, pts, { prop: p, down: 0.6, vaultable: true, small: true });
  }
  // turned by 2 x turn and laid 0.6 of the way into the slope (forest-floor.js put())
  const c = p.c,
    nx = -c.sx * 0.6,
    nz = -c.sz * 0.6,
    a = p.turn * 2,
    l = Math.sqrt(nx * nx + 1 + nz * nz),
    U = [nx / l, 1 / l, nz / l],
    foot = c.y - 0.04,
    ca = Math.cos(a),
    sa = Math.sin(a),
    q = 1 / (1 + U[1]);
  // back: undoes the turn that lays (0, 1, 0) onto U
  const back = (v) => [
    v[0] * (1 - U[0] * U[0] * q) - v[1] * U[0] - v[2] * U[0] * U[2] * q,
    v[0] * U[0] + v[1] * U[1] + v[2] * U[2],
    -v[0] * U[0] * U[2] * q - v[1] * U[2] + v[2] * (1 - U[2] * U[2] * q),
  ];
  const model = (mx, mz) => {
    const A = ((Math.atan2(mz, mx) / TAU + 1) % 1) * DIRS,
      i = Math.floor(A),
      f = A - i,
      R = S.R[i % DIRS] * (1 - f) + S.R[(i + 1) % DIRS] * f,
      s = hyp(mx, mz) / R;
    if (s > 1) return null;
    const g = Math.min(RINGS - 1.001, s * (RINGS - 1)),
      j = Math.floor(g),
      e = g - j,
      h = (H) => H[j] * (1 - e) + H[j + 1] * e;
    return h(S.h[i % DIRS]) * (1 - f) + h(S.h[(i + 1) % DIRS]) * f;
  };
  const topOver = (dx, dz) => {
    let y = 0.4 * k;
    for (let n = 0; n < 8; n++) {
      const v = back([dx, y, dz]),
        h = model((v[0] * ca - v[2] * sa) / k, (v[0] * sa + v[2] * ca) / k);
      if (h === null) return null;
      y += ((h * k - v[1]) / U[1]) * 0.8;
    }
    return y;
  };
  const reach = [],
    height = [];
  for (let i = 0; i < DIRS; i++) {
    const A = (i / DIRS) * TAU,
      cx = Math.cos(A),
      cz = Math.sin(A);
    let R = 0.1;
    for (let d = 0.1; d < 1.1 * k; d += 0.03) if (topOver(cx * d, cz * d) !== null) R = d;
    reach.push(R);
    height.push(
      [...Array(RINGS)].map((_, j) => foot + (topOver((cx * R * j) / (RINGS - 1), (cz * R * j) / (RINGS - 1)) ?? 0.05)),
    );
  }
  return round(id, p.kind, x, z, foot, reach, height, { prop: p });
}

const floors = new WeakMap(); // what lies on a site's floor, made once
export function floorOf(list) {
  if (!list) return [];
  let f = floors.get(list);
  if (!f) floors.set(list, (f = list.map(propSolid)));
  return f;
}

// ---------------------------------------------------------------- the grid
// Every thing stands in each square that it comes within MARGIN of, so one square answers for a point.
const CELL = 3,
  MARGIN = 1.2,
  NONE = { trunks: [], obs: [] };
export class Grid {
  constructor() {
    this.m = new Map();
    this.size = 0;
  }
  at(x, z) {
    return this.m.get((Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096) || NONE;
  }
  put(list, thing, x0, z0, x1, z1) {
    for (let i = Math.floor((x0 - MARGIN) / CELL); i <= Math.floor((x1 + MARGIN) / CELL); i++)
      for (let j = Math.floor((z0 - MARGIN) / CELL); j <= Math.floor((z1 + MARGIN) / CELL); j++) {
        const k = (i + 4096) * 8192 + j + 4096;
        let c = this.m.get(k);
        if (!c) this.m.set(k, (c = { trunks: [], obs: [] }));
        if (c[list][c[list].length - 1] !== thing) c[list].push(thing);
      }
  }
  trunk(t) {
    const B = {};
    let x0 = t.x,
      x1 = t.x,
      z0 = t.z,
      z1 = t.z;
    for (let h = 0; h <= heightOf(t); h += 2) {
      bole(t, h, B);
      x0 = Math.min(x0, B.x - B.r);
      x1 = Math.max(x1, B.x + B.r);
      z0 = Math.min(z0, B.z - B.r);
      z1 = Math.max(z1, B.z + B.r);
    }
    this.put('trunks', t, x0, z0, x1, z1);
    this.size++;
  }
  thing(c) {
    // a long one square by square along its line
    this.size++;
    const line = c.pts
      ? c.pts.map((p) => [p[0], p[2], p[3]])
      : c.L > 0 && c.ax !== undefined
        ? [
            [c.ax, c.az, c.r],
            [c.bx, c.bz, c.r],
          ]
        : null;
    if (!line) return this.put('obs', c, c.cx - c.far, c.cz - c.far, c.cx + c.far, c.cz + c.far);
    const seen = new Set();
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]],
        n = Math.max(1, Math.ceil(hyp(b[0] - a[0], b[1] - a[1]) / 2)),
        r = Math.max(a[2], b[2]);
      for (let k = 0; k < n; k++) {
        const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n],
          q = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n];
        for (
          let I = Math.floor((Math.min(p[0], q[0]) - r - MARGIN) / CELL);
          I <= Math.floor((Math.max(p[0], q[0]) + r + MARGIN) / CELL);
          I++
        )
          for (
            let J = Math.floor((Math.min(p[1], q[1]) - r - MARGIN) / CELL);
            J <= Math.floor((Math.max(p[1], q[1]) + r + MARGIN) / CELL);
            J++
          ) {
            const key = (I + 4096) * 8192 + J + 4096;
            if (seen.has(key)) continue;
            seen.add(key);
            let e = this.m.get(key);
            if (!e) this.m.set(key, (e = { trunks: [], obs: [] }));
            e.obs.push(c);
          }
      }
    }
  }
}
const woods = new WeakMap(); // the forest of a site never changes: its grid is made once
export function woodOf(forest) {
  if (!forest) return null;
  let w = woods.get(forest);
  if (!w) {
    const list = forest.solid(),
      grid = new Grid();
    for (const t of list) grid.trunk(t);
    woods.set(forest, (w = { list, grid }));
  }
  return w;
}
