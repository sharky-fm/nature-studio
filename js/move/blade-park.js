// A few simple wooden things for the skates: a ramp up, a table, a ramp down, and a rail. Plain data and colliders, no meshes
// (js/anim/blade-look.js draws them). They are there only while the mode is on; no design is changed.
//   parkFor(site name, groundAt) → colliders in the shape of js/parkour.js colliderOf, for world.park
// Where: on the wide path at Creek Valley, just past the end of the intro course: the ramps on its creek side, the rail on the other.
const PLACES = {
  // at: the near end (scene x, z); yaw: the way one comes; parts: [length, height at its end, shape], first to last
  'creek-valley': [
    {
      kind: 'ramp',
      at: [142.7, 220.9],
      yaw: -2.2143,
      wide: 1.9,
      parts: [
        [2.5, 0.6, 'up'],
        [2.2, 0.6],
        [3.2, 0, 'down'],
      ],
    },
    { kind: 'rail', at: [140.1, 222.8], yaw: -2.2143, long: 5.2, h: 0.36 },
  ],
  // Ski Hill & High Ropes: 4 downhill kickers/tabletops + 2 long grind rails aligned straight downhill (yaw: 0 -> +Z)
  'ski-hill': [
    {
      kind: 'ramp',
      at: [0, -96],
      yaw: 0,
      wide: 4.6,
      parts: [
        [4.0, 1.35, 'up'],
        [4.0, 1.35],
        [5.5, 0, 'down'],
      ],
    },
    { kind: 'rail', at: [-5.5, -38], yaw: 0, long: 18.0, h: 0.42 },
    {
      kind: 'ramp',
      at: [2.5, 10],
      yaw: 0,
      wide: 5.0,
      parts: [
        [4.5, 1.85, 'up'],
        [2.5, 1.85],
        [6.5, 0, 'down'],
      ],
    },
    { kind: 'rail', at: [5.5, 58], yaw: 0, long: 20.0, h: 0.44 },
    {
      kind: 'ramp',
      at: [-2.0, 98],
      yaw: 0,
      wide: 4.8,
      parts: [
        [3.8, 1.5, 'up'],
        [4.2, 1.5],
        [6.0, 0, 'down'],
      ],
    },
    {
      kind: 'ramp',
      at: [0, 152],
      yaw: 0,
      wide: 4.4,
      parts: [
        [3.2, 1.15, 'up'],
        [3.0, 1.15],
        [4.5, 0, 'down'],
      ],
    },
  ],
};
const TOP = {};
export function parkFor(name, groundAt) {
  return (PLACES[name] || []).map((o, i) => (o.kind === 'ramp' ? ramp(o, i, groundAt) : rail(o, i, groundAt)));
}

export function ramp(o, i, groundAt) {
  const dx = Math.sin(o.yaw),
    dz = Math.cos(o.yaw),
    L = o.parts.reduce((a, p) => a + p[0], 0),
    half = o.wide / 2,
    [x0, z0] = o.at,
    g = (a, c = 0) => groundAt(x0 + dx * a + dz * c, z0 + dz * a - dx * c);
  const ya = Math.max(g(0), g(0, half), g(0, -half)),
    yb = Math.max(g(L), g(L, half), g(L, -half));
  // its height over the line from end to end. A ramp up is hollow, like the first bit of a circle: it throws him up; a ramp down is straight
  const prof = (a) => {
    let h0 = 0,
      from = 0;
    for (const [l, h, how] of o.parts) {
      if (a <= from + l) {
        const u = (a - from) / l;
        return h0 + (h - h0) * (how === 'up' ? u * (0.35 + 0.65 * u) : u);
      }
      from += l;
      h0 = h;
    }
    return h0;
  };
  const c = {
    o: {},
    id: 'blade-ramp' + i,
    kind: 'ramp',
    vaultable: false,
    small: false,
    R: Math.max(L, o.wide) / 2,
    cx: x0 + (dx * L) / 2,
    cz: z0 + (dz * L) / 2,
    x0,
    z0,
    dx,
    dz,
    L,
    half,
    ya,
    yb,
    parts: o.parts,
    prof,
  };
  c.along = (x, z) => (x - x0) * dx + (z - z0) * dz;
  c.across = (x, z) => (x - x0) * dz - (z - z0) * dx;
  c.y = (a) => ya + ((yb - ya) * a) / L + prof(a) + 0.015;
  c.near = (x, z, n = {}) => {
    n.d = 1e9;
    n.nx = 1;
    n.nz = 0;
    n.y0 = ya;
    n.u = 0;
    n.qx = c.cx;
    n.qz = c.cz;
    return n;
  };
  c.span = () => null; // nothing bumps into it as into a rock: side() does that
  c.top = (x, z) => {
    const a = c.along(x, z);
    return a < 0 || a > L || Math.abs(c.across(x, z)) > half ? null : c.y(a);
  };
  c.slope = (x, z, sx, sz) => {
    const a = Math.max(0, Math.min(L, c.along(x, z))),
      lo = Math.max(0, a - 0.12),
      hi = Math.min(L, a + 0.12);
    return ((c.y(hi) - c.y(lo)) / (hi - lo)) * (sx * dx + sz * dz);
  };
  // a body at p whose feet reach up to y, below the top there, does not go in: out at the nearest side
  c.side = (p, v, y) => {
    const t = c.top(p.x, p.z);
    if (t === null || t <= y) return false;
    const a = c.along(p.x, p.z),
      q = c.across(p.x, p.z),
      s = half - Math.abs(q);
    let nx, nz, d;
    if (s < Math.min(a, L - a)) {
      const k = Math.sign(q || 1);
      nx = dz * k;
      nz = -dx * k;
      d = s;
    } else {
      const k = a < L / 2 ? -1 : 1;
      nx = dx * k;
      nz = dz * k;
      d = k < 0 ? a : L - a;
    }
    p.x += nx * (d + 1e-3);
    p.z += nz * (d + 1e-3);
    const n = v.x * nx + v.z * nz;
    if (n < 0) {
      v.x -= n * nx;
      v.z -= n * nz;
    }
    return true;
  };
  c.topMax = Math.max(ya, yb) + Math.max(...o.parts.map((p) => p[1]));
  c.far = Math.hypot(L, o.wide) / 2 + 0.1;
  c.botMin = Math.min(ya, yb) - 0.5;
  c.wide = half;
  c.surf = { kind: 'obs', c };
  return c;
}
export function rail(o, i, groundAt) {
  const dx = Math.sin(o.yaw),
    dz = Math.cos(o.yaw),
    L = o.long,
    [ax, az] = o.at,
    bx = ax + dx * L,
    bz = az + dz * L,
    r = 0.05,
    ya = groundAt(ax, az) + o.h - r,
    yb = groundAt(bx, bz) + o.h - r;
  const c = {
    o: {},
    id: 'blade-rail' + i,
    kind: 'rail',
    vaultable: false,
    small: false,
    R: r,
    r,
    L,
    dx,
    dz,
    ax,
    az,
    bx,
    bz,
    ya,
    yb,
    cx: (ax + bx) / 2,
    cz: (az + bz) / 2,
    h: o.h,
  };
  c.near = (x, z, n = {}) => {
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)),
      qx = ax + dx * u * L,
      qz = az + dz * u * L,
      X = x - qx,
      Z = z - qz,
      d = Math.hypot(X, Z),
      k = d > 1e-6;
    n.d = d;
    n.nx = k ? X / d : -dz;
    n.nz = k ? Z / d : dx;
    n.u = u;
    n.y0 = ya + (yb - ya) * u;
    n.qx = qx;
    n.qz = qz;
    return n;
  };
  c.span = (d, n, s = []) => {
    if (d >= r) return null;
    s[0] = n.y0 - 0.12;
    s[1] = n.y0 + r;
    return s;
  };
  c.top = (x, z) => {
    const n = c.near(x, z, TOP);
    return n.d > r ? null : n.y0 + r;
  };
  c.topMax = Math.max(ya, yb) + r;
  c.far = L / 2 + r;
  c.surf = { kind: 'obs', c };
  return c;
}
