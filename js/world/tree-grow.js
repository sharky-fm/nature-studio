// Grows the picture of one tree around its model (js/th-model.js): the trunk and the limbs stand exactly where the model
// has them, because designs hang on them and scores are computed from them; everything else is added for the eye: roots,
// collars where a limb leaves the trunk, a top that forks, branches that reach out to clumps of leaves.
//
//   growParts(model, { seed, species, leafy, sun }) → { near: { bark, leaf }, far: { bark, leaf }, sprays, kind } in plain arrays (a worker runs it, js/world/forest/grow.js)
//   growTree(...)  the same with BufferGeometries; partsGeometry(parts) turns the one into the other
//   sprays: every near card as 19 numbers (SPRAY below), for drawing it leaf by leaf close by (js/world/forest/close-leaves.js)
//
// model: { H, cb, cw, dbh, trunkTop, limbs: [{ pts, rad, basePos, fromScan }], ... } as TH.makeTreeModel gives it; limbs may
// be empty. Coordinates are the tree's own: the foot at 0, 0, 0, Y up. Every part is a BufferGeometry with the
// attributes that the roles 'bark' and 'leaf' read (js/render/look-materials.js), the same set for every tree.
import * as THREE from '../../vendor/three.module.min.js'; // by its path: a worker has no import map. The page's 'three' is this very file
import { sprayCard, clumpCard, CARD_INDEX, CLUMP_INDEX, tileUv } from './forest/spray.js';

// the trunk's radius at a height: the sum of js/th-model.js trunkRadius (that file needs the import map; tests/tree-grow.test.mjs compares the two)
const trunkRadius = (A, y) =>
  Math.max(
    0.05,
    (A.dbh / 2) *
      (1 + 0.45 * Math.exp(-y / 0.7)) *
      (1 - 0.72 * Math.pow(clamp(y / (A.trunkTop || A.H * 0.85), 0, 1), 1.1)),
  );
const V = (x, y, z) => new THREE.Vector3(x, y, z),
  UP = V(0, 1, 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  mix = (a, b, t) => a + (b - a) * t,
  sm = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const BARK_OF = { oak: 0, poplar: 1, beech: 2 };
const TILE = 0.5; // metres of bark across one picture

// numbers in an array that doubles when it is full: plain lists kept the garbage collector busy
class List {
  constructor(T, room = 4096) {
    this.a = new T(room);
    this.length = 0;
  }
  room(n) {
    if (this.length + n > this.a.length) {
      const b = new this.a.constructor(Math.max(this.length + n, this.a.length * 2));
      b.set(this.a);
      this.a = b;
    }
    return this.a;
  }
  two(x, y) {
    const a = this.room(2),
      n = this.length;
    a[n] = x;
    a[n + 1] = y;
    this.length = n + 2;
  }
  three(x, y, z) {
    const a = this.room(3),
      n = this.length;
    a[n] = x;
    a[n + 1] = y;
    a[n + 2] = z;
    this.length = n + 3;
  }
  four(x, y, z, w) {
    const a = this.room(4),
      n = this.length;
    a[n] = x;
    a[n + 1] = y;
    a[n + 2] = z;
    a[n + 3] = w;
    this.length = n + 4;
  }
  out() {
    return this.a.slice(0, this.length);
  }
}
const four = (l, k) => {
  const a = l.a,
    n = l.length / 3,
    o = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) o[i * 4 + j] = Math.round(a[i * 3 + j] * k);
  return o;
}; // three bytes and one to fill up
const bytes = (l) => {
  const a = l.a,
    o = new Uint8Array(l.length);
  for (let i = 0; i < o.length; i++) o[i] = Math.min(1, a[i]) * 255 + 0.5;
  return o;
};
class Wood {
  constructor(layer) {
    this.layer = layer;
    this.p = new List(Float32Array);
    this.n = new List(Float64Array);
    this.uv = new List(Float32Array);
    this.c = new List(Float64Array);
    this.b = new List(Float32Array);
    this.i = new List(Uint16Array);
  }
  // A tube along pts. rad[k] = its radius; opt.shape(k, angle) multiplies it; opt.twig, opt.flex: numbers or f(k); opt.tint(k, angle) → [r, g, b]
  tube(pts, rad, segs, { twig = 0, flex = 0, tag = 1, shape = null, tint = null, close = false } = {}) {
    const n = pts.length,
      base = this.p.length / 3,
      T = [],
      f = (v, k) => (typeof v === 'function' ? v(k) : v);
    for (let i = 0; i < n; i++)
      T.push(
        pts[Math.min(n - 1, i + 1)]
          .clone()
          .sub(pts[Math.max(0, i - 1)])
          .normalize(),
      );
    const N = Math.abs(T[0].y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0),
      B = V(0, 0, 0),
      reps = Math.max(1, Math.round((2 * Math.PI * Math.max(...rad.slice(0, Math.ceil(n / 2)))) / TILE)),
      vs = reps / (2 * Math.PI * Math.max(rad[Math.floor(n / 3)], 0.02) * 1.7);
    let along = 0;
    for (let i = 0; i < n; i++) {
      N.addScaledVector(T[i], -N.dot(T[i])).normalize();
      B.crossVectors(T[i], N);
      if (i) along += pts[i].distanceTo(pts[i - 1]);
      const slope = i && i < n - 1 ? (rad[i - 1] - rad[i + 1]) / Math.max(1e-4, pts[i - 1].distanceTo(pts[i + 1])) : 0;
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * 2 * Math.PI,
          ca = Math.cos(a),
          sa = Math.sin(a),
          k = shape ? shape(i, j === segs ? 0 : a) : 1,
          r = rad[i] * k;
        const dx = N.x * ca + B.x * sa,
          dy = N.y * ca + B.y * sa,
          dz = N.z * ca + B.z * sa;
        this.p.three(pts[i].x + dx * r, pts[i].y + dy * r, pts[i].z + dz * r);
        const nx = dx + T[i].x * slope,
          ny = dy + T[i].y * slope,
          nz = dz + T[i].z * slope,
          l = Math.hypot(nx, ny, nz) || 1;
        this.n.three(nx / l, ny / l, nz / l);
        this.uv.two((j / segs) * reps, along * vs);
        const c = tint ? tint(i, a) : ONE;
        this.c.three(c[0], c[1], c[2]);
        this.b.four(this.layer + Math.min(0.4, rad[i]), f(twig, i), f(flex, i), tag);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < segs; j++) {
        const a = base + i * (segs + 1) + j,
          b = a + segs + 1;
        this.i.three(a, a + 1, b);
        this.i.three(b, a + 1, b + 1);
      }
    if (close) {
      const a = base + (n - 1) * (segs + 1);
      for (let j = 1; j < segs - 1; j++) this.i.three(a, a + j, a + j + 1);
    }
    if (shape) this.fixNormals(base, n, segs);
  }
  // real normals where the surface is not a plain tube (the roots)
  fixNormals(base, n, segs) {
    const P = this.p.a,
      N = this.n.a,
      at = (i, j) => base + i * (segs + 1) + ((j + segs) % segs),
      a = V(),
      b = V(),
      e = V();
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= segs; j++) {
        const l = at(i, j - 1) * 3,
          r = at(i, j + 1) * 3,
          d = at(Math.max(0, i - 1), j) * 3,
          u = at(Math.min(n - 1, i + 1), j) * 3;
        a.set(P[r] - P[l], P[r + 1] - P[l + 1], P[r + 2] - P[l + 2]);
        b.set(P[u] - P[d], P[u + 1] - P[d + 1], P[u + 2] - P[d + 2]);
        e.crossVectors(b, a).normalize();
        const o = (base + i * (segs + 1) + j) * 3;
        if (e.x * N[o] + e.y * N[o + 1] + e.z * N[o + 2] < 0) e.negate();
        N[o] = e.x;
        N[o + 1] = e.y;
        N[o + 2] = e.z;
      }
  }
  pack() {
    return {
      position: this.p.out(),
      normal: four(this.n, 127),
      uv: this.uv.out(),
      color: bytes(this.c),
      bark: this.b.out(),
      index: this.i.out(),
    };
  }
}
const ONE = [1, 1, 1];

// The leaves: cards with the pictures of the same sprays the forest is made of (js/world/forest/spray.js).
class Leaves {
  constructor(kind, sprays = null) {
    this.tiles = [tileUv(kind + 0), tileUv(kind + 1)];
    this.clumps = [0, 1, 2].map((v) => tileUv(`${kind}-clump${v}`));
    this.sprays = sprays;
    this.p = new List(Float32Array);
    this.n = new List(Float64Array);
    this.uv = new List(Uint16Array);
    this.l = new List(Uint8Array);
    this.i = new List(Uint16Array);
    this.count = 0;
  }
  // the frame a card lies in: d the way it grows, s its side, z its upper side
  put(at, d, s, z, size, [u0, v0, uw, vh], out, o, round) {
    return (x, y, w, u, v) => {
      const px = (s.x * x + d.x * y + z.x * w) * size,
        py = (s.y * x + d.y * y + z.y * w) * size,
        pz = (s.z * x + d.z * y + z.z * w) * size,
        k = round / size,
        n = q0.set(out.x + px * k, out.y + py * k, out.z + pz * k).normalize();
      this.p.three(at.x + px, at.y + py, at.z + pz);
      this.n.three(n.x * 127, n.y * 127, n.z * 127);
      this.uv.two((u0 + uw * u) * 65535, (v0 + vh * v) * 65535);
      this.l.four(
        Math.min(255, o.flex * 510),
        Math.floor(o.hue * 126) * 2 + (o.odd ? 1 : 0),
        o.deep * 255,
        o.sun * 255,
      );
    };
  }
  // One spray: grows from `at` along `dir`, turned by `roll` about it. out = the way the crown faces here.
  card(at, dir, size, roll, out, o) {
    const base = this.p.length / 3,
      d = dir.clone().normalize(),
      s = V()
        .crossVectors(d, Math.abs(d.y) > 0.95 ? V(1, 0, 0) : UP)
        .normalize()
        .applyAxisAngle(d, roll),
      z = V().crossVectors(s, d),
      v = this.count % 2;
    o = { ...o, odd: o.bare };
    this.count++;
    if (z.y < 0) {
      z.negate();
      s.negate();
    }
    const f = (o.hue * 37) % 1 > 0.5 ? -1 : 1;
    this.sprays?.push(
      at.x,
      at.y,
      at.z,
      size * f,
      d.x,
      d.y,
      d.z,
      (o.hue * 91) % 1,
      z.x,
      z.y,
      z.z,
      out.x,
      out.y,
      out.z,
      o.hue,
      o.deep,
      o.sun,
      o.flex,
      v + (o.odd ? 2 : 0),
    );
    sprayCard(this.put(at, d, s.multiplyScalar(f), z, size, this.tiles[v], out, o, 0.5));
    this.add(base, CARD_INDEX);
  }
  // a patch of crown that faces `out`
  clump(at, out, size, turn, o) {
    const base = this.p.length / 3,
      z = out.clone().normalize(),
      d = UP.clone()
        .addScaledVector(z, -z.y)
        .normalize()
        .applyAxisAngle(z, (turn - 0.5) * 1.6),
      s = V().crossVectors(d, z);
    clumpCard(
      this.put(at, d, s, z, size / 2, this.clumps[Math.floor(turn * 47.99) % 3], out, o, 0.45),
      Math.floor(turn * 16),
    );
    this.add(base, CLUMP_INDEX);
    this.count++;
  }
  add(base, list) {
    for (let i = 0; i < list.length; i += 3) this.i.three(base + list[i], base + list[i + 1], base + list[i + 2]);
  }
  pack() {
    return {
      position: this.p.out(),
      normal: four(this.n, 1),
      uv: this.uv.out(),
      leaf: this.l.out(),
      index: this.i.out(),
    };
  }
}
const q0 = V(0, 0, 0);

export const SPRAY = 19; // numbers per spray: place (3), length (below 0: mirrored), direction (3), phase, upper side (3), the way the crown faces (3), hue, depth in the crown, share of sun, how far it swings, which of the two + 2 when it stays as a bare twig in winter
const geometryOf = (m) => {
  const g = new THREE.BufferGeometry();
  for (const k in m)
    if (k !== 'index')
      g.setAttribute(
        k,
        new THREE.BufferAttribute(
          m[k],
          k === 'uv' ? 2 : k === 'leaf' || k === 'bark' || k === 'normal' ? 4 : 3,
          !(m[k] instanceof Float32Array),
        ),
      );
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g;
};
export const partsGeometry = (parts) => ({
  ...parts,
  near: { bark: geometryOf(parts.near.bark), leaf: geometryOf(parts.near.leaf) },
  far: { bark: geometryOf(parts.far.bark), leaf: geometryOf(parts.far.leaf) },
});
export const growTree = (model, options) => partsGeometry(growParts(model, options));
const SUN = V(-0.671, 0.574, 0.47);
// The wood as it is drawn, the same for the same seed: the trunk's middle wobbles and its foot has lobes, the limbs are a
// little crooked. lump(y, a) multiplies the trunk's radius; limbs[k] = { pts, rad, side, up }, with one point more than the model's, inside the trunk.
function shapeOf(A, seed) {
  const R = rng(seed * 7919 + 14),
    ph = [0, 1, 2, 3, 4, 5].map(() => R() * 6.283),
    lobes = 4 + Math.floor(R() * 3);
  const wob = (y, k) =>
    0.16 * sm(9, 22, y) * Math.sin(y * 0.33 + ph[k]) + Math.min(0.02, A.dbh * 0.03) * Math.sin(y * 0.9 + ph[k + 2]);
  const lump = (y, a) => {
    const k = Math.exp(-Math.max(y, -0.4) / 0.42);
    return (
      1 +
      0.17 * k * (Math.cos(a * lobes + ph[0]) + 0.45 * Math.cos(a * 3 + ph[1])) +
      0.022 * Math.cos(a * 2 + y * 0.5 + ph[2]) +
      0.014 * Math.cos(a * 5 - y * 1.3 + ph[3])
    );
  };
  const limbs = A.limbs.map((L) => {
    // a collar at the trunk, a crookedness that never leaves the limb's own thickness
    const P = L.pts.map((p) => V(p.x, p.y, p.z)),
      o = V(L.basePos.x, L.basePos.y, L.basePos.z),
      n = P.length,
      dir = P[n - 1].clone().normalize(),
      side = V().crossVectors(dir, UP).normalize(),
      up = V().crossVectors(side, dir),
      f1 = R() * 6,
      f2 = R() * 6,
      len = L.L,
      pts = [],
      rad = [];
    pts.push(
      o
        .clone()
        .addScaledVector(dir, -Math.min(0.3, L.d0 * 0.5))
        .add(V(0, -L.d0 * 0.12, 0)),
    );
    rad.push(L.rad[0] * 1.5);
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1),
        w = Math.min(L.rad[i] * 0.32, 0.04) * sm(0, 0.12, s);
      pts.push(
        P[i]
          .clone()
          .add(o)
          .addScaledVector(side, w * Math.sin(s * len * 1.1 + f1))
          .addScaledVector(up, w * Math.sin(s * len * 0.8 + f2)),
      );
      rad.push(L.rad[i] * (1 + 0.38 * Math.exp((-s * len) / Math.max(0.12, L.d0 * 1.1))));
    }
    return { pts, rad, dir, side, model: P, base: o };
  });
  return { ph, wob, lump, limbs };
}
// The same for straps and ropes that lie on the wood: at(y, angle) = a point of the trunk's bark (angle from +x towards +z), limbs[k] = { pts, rad }
export function woodOf(A, { seed = 1 } = {}) {
  const { wob, lump, limbs } = shapeOf(A, seed);
  return {
    limbs: limbs.map(({ pts, rad }) => ({ pts, rad })),
    at: (y, a) => {
      const r = trunkRadius(A, Math.max(y, 0)) * lump(y, -a);
      return V(wob(y, 0) + Math.cos(a) * r, y, wob(y, 1) + Math.sin(a) * r);
    },
  };
}
export function growParts(A, { seed = 1, species = 'oak', leafy = 1, sun = SUN } = {}) {
  const R = rng(seed * 7919 + 13),
    layer = BARK_OF[species] ?? 0,
    kind = species === 'poplar' ? 'tulip' : species === 'beech' ? 'beech' : R() < 0.25 ? 'hickory' : 'oak',
    sprays = [],
    { ph, wob, lump, limbs } = shapeOf(A, seed);
  const near = { bark: new Wood(layer), leaf: new Leaves(kind, sprays) },
    far = { bark: new Wood(layer), leaf: new Leaves(kind) };
  const H = A.H,
    crown = A.cw / 2,
    low = clamp(Math.max(A.cb, H * 0.4), 3, H * 0.72),
    mid = mix(low, H, 0.42),
    treeHue = R();
  const nodes = []; // where a branch may start: { p, r, d, f } = place, radius, direction, how far it swings
  // ---- the trunk: the model's radius, plus root lobes at the foot and a slight unevenness. It goes 1.3 m into the ground, for slopes.
  const top = A.trunkTop,
    green = [0.8, 0.98, 0.66];
  const trunk = (w, segs, ys) => {
    const pts = ys.map((y) => V(wob(y, 0), y, wob(y, 1))),
      rad = ys.map((y) => (y < 0 ? trunkRadius(A, 0) * (1 - y * 0.55) : trunkRadius(A, y)));
    w.tube(pts, rad, segs, {
      shape: (i, a) => lump(ys[i], a),
      tint: (i, a) => {
        const y = ys[i],
          m = sm(1.9, 0.0, y + 0.7 * Math.cos(a + ph[4])) * 0.75,
          g = y < 0.15 ? 0.6 : 1;
        return [mix(1, green[0], m) * g, mix(1, green[1], m) * g, mix(1, green[2], m) * g];
      },
    });
  };
  const ys = [-1.3, -0.45, -0.1, 0.08, 0.25, 0.45, 0.75, 1.15, 1.7, 2.4];
  for (let y = 3.3; y < top - 0.6; y += 1.15) ys.push(y);
  ys.push(top);
  trunk(near.bark, A.dbh > 0.45 ? 20 : 14, ys);
  trunk(
    far.bark,
    7,
    ys.filter((y, i) => i === 0 || i === 3 || i === 6 || (i > 8 && i % 4 === 1) || y === top),
  );
  for (let y = Math.max(low * 0.8, 3); y <= top; y += 0.8)
    nodes.push({ p: V(wob(y, 0), y, wob(y, 1)), r: trunkRadius(A, y), d: UP.clone(), f: 0, trunk: true });
  // ---- one branch: from a node, curved, to a place; it becomes nodes itself
  const branch = (from, to, r0, { r1 = 0.012, flex = 0.05, steps = 5, rise = 0.25, thin = 0 } = {}) => {
    const a = from.p,
      L = a.distanceTo(to),
      on = from.d.dot(q0.copy(to).sub(a).normalize()),
      c = a
        .clone()
        .addScaledVector(from.d, L * 0.34 * clamp(on + 0.25, 0.1, 1)) // a branch does not start out backwards and curl round
        .add(V((R() - 0.5) * L * 0.12, L * rise * 0.4, (R() - 0.5) * L * 0.12))
        .lerp(to, 0.22),
      pts = [],
      rad = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        u = 1 - t;
      pts.push(
        V(
          u * u * a.x + 2 * u * t * c.x + t * t * to.x,
          u * u * a.y + 2 * u * t * c.y + t * t * to.y,
          u * u * a.z + 2 * u * t * c.z + t * t * to.z,
        ),
      );
      rad.push(mix(r0, r1, t ** 0.8) * (i ? 1 : 1.25));
    }
    const tw = (k) => sm(0.045, 0.014, rad[k]),
      fl = (k) => mix(from.f, flex, k / steps);
    near.bark.tube(pts, rad, r0 > 0.05 ? 7 : r0 > 0.022 ? 5 : 4, { twig: tw, flex: fl });
    if (r0 > 0.035 && !thin)
      far.bark.tube(
        [pts[0], pts[Math.ceil(steps / 2)], pts[steps]],
        [rad[0] * 1.1, rad[Math.ceil(steps / 2)] * 1.2, rad[steps] * 1.4],
        3,
        { twig: 0.5, flex: 0 },
      );
    for (let i = 1; i <= steps; i++)
      nodes.push({
        p: pts[i],
        r: rad[i],
        d: pts[i]
          .clone()
          .sub(pts[i - 1])
          .normalize(),
        f: fl(i),
        gen: (from.gen || 0) + 1,
      });
    return {
      p: pts[steps],
      d: pts[steps]
        .clone()
        .sub(pts[steps - 1])
        .normalize(),
      f: flex,
      r: r1,
    };
  };
  // ---- the limbs of the model, in their place: a collar at the trunk, a little crookedness that never leaves the limb's own thickness
  const clumps = [];
  for (const [k, L] of A.limbs.entries()) {
    const { pts, rad, dir, side, model, base: o } = limbs[k],
      n = model.length,
      len = L.L;
    const tag = L.fromScan ? 2 : 3;
    near.bark.tube(pts, rad, L.d0 > 0.12 ? 9 : 7, { tag, twig: (k) => 0.75 * sm(0.04, 0.012, rad[k]) });
    far.bark.tube(
      pts.filter((_, i) => i % 4 === 0 || i === n),
      rad.filter((_, i) => i % 4 === 0 || i === n).map((r) => r * 1.15),
      4,
      { tag, twig: 0.2 },
    );
    for (let i = 2; i <= n; i++)
      nodes.push({
        p: pts[i],
        r: rad[i],
        d: pts[i]
          .clone()
          .sub(pts[i - 1])
          .normalize(),
        f: 0,
        limb: true,
      });
    // leaves along the outer part of it
    const m = Math.max(3, Math.round(len * 0.85 * leafy));
    for (let k = 0; k < m; k++) {
      const s = mix(0.42, 1.0, (k + R() * 0.8) / m),
        q = model[Math.min(n - 1, Math.round(s * (n - 1)))];
      clumps.push({
        p: q
          .clone()
          .add(o)
          .addScaledVector(side, (k % 2 ? 1 : -1) * (0.5 + R() * 0.16 * len * (1.15 - s)))
          .add(V(0, 0.25 + R() * 0.8, 0))
          .addScaledVector(dir, 0.3 + R() * 0.5),
        size: 0.7 + 0.45 * R(),
      });
    }
  }
  // ---- the top: the trunk divides into two or three leaders
  const apex = { p: V(wob(top, 0), top, wob(top, 1)), d: UP.clone(), f: 0, r: trunkRadius(A, top) },
    lead = species === 'poplar' ? 2 : 3;
  for (let k = 0; k < lead; k++) {
    const a = ph[5] + (k * 6.283) / lead + (R() - 0.5),
      w = crown * (species === 'poplar' ? 0.16 : 0.34) * (0.7 + 0.5 * R());
    branch(
      apex,
      V(apex.p.x + Math.sin(a) * w, mix(top, H, 0.72 + 0.2 * R()), apex.p.z + Math.cos(a) * w),
      apex.r * (0.72 - 0.08 * k),
      { r1: 0.03, flex: 0.03, steps: 6 },
    );
  }
  // ---- clumps of leaves fill the crown: wide below its middle, round above, with gaps. Each gets a branch from the nearest wood.
  const fill = Math.round(clamp(crown * crown * (H - low) * 0.24, 40, 190) * leafy),
    shape = (t) =>
      Math.sqrt(Math.max(0, 1 - ((t - 0.36) / (t > 0.36 ? 0.66 : 0.42)) ** 2)) * (species === 'poplar' ? 0.86 : 1);
  for (let k = 0; k < fill; k++) {
    const t = ((k + R()) / fill) * 0.98,
      a = k * 2.39996 + R() * 0.9,
      w = crown * shape(t) * Math.sqrt(mix(0.12, 1, R())) * (0.86 + 0.22 * Math.cos(a * 3 + ph[1] + t * 5));
    clumps.push({
      p: V(Math.sin(a) * w, mix(low, H - 0.5, t), Math.cos(a) * w),
      size: mix(1.0, 0.8, t) * (0.55 + 0.6 * R()),
    });
  }
  clumps.sort((a, b) => Math.hypot(a.p.x, a.p.z) - Math.hypot(b.p.x, b.p.z));
  const card = { oak: 1.2, tulip: 1.2, hickory: 1.2, beech: 1.1 }[kind],
    out = V(),
    dir = V(),
    q = V();
  let n = 0;
  // how much of the sun gets to a spray through the rest of its own crown (an ellipsoid), as the forest's shader has it
  const half = Math.max(2, (H - low) * 0.52),
    sunAt = (p, deep) => {
      const x = p.x / crown,
        y = (p.y - mid) / half,
        z = p.z / crown,
        b = x * sun.x + y * sun.y + z * sun.z,
        c = x * x + y * y + z * z - 1;
      return clamp(Math.exp(-0.84 * (-b + Math.sqrt(Math.max(b * b - c, 0)))) * mix(1, 0.5, deep), 0, 1);
    };
  for (const c of clumps) {
    // the wood it hangs on: near, below it, thick, nearer to the trunk than the leaves are, and not at the end of a long chain
    let best = null,
      cost = 1e9;
    const X = c.p.x,
      Y = c.p.y,
      Z = c.p.z,
      W = Math.hypot(X, Z);
    for (const n of nodes) {
      const q = n.p,
        dx = q.x - X,
        dy = q.y - Y,
        dz = q.z - Z,
        d = Math.sqrt(dx * dx + dy * dy + dz * dz),
        k =
          d * (1.25 + (0.45 * dy) / Math.max(d, 0.01)) +
          (n.trunk ? 0.5 : 0) -
          Math.min(n.r, 0.12) * 4 +
          Math.max(0, Math.sqrt(q.x * q.x + q.z * q.z) - W) * 1.5 +
          (n.gen || 0) * 0.22;
      if (k < cost) {
        cost = k;
        best = n;
      }
    }
    const len = best.p.distanceTo(c.p),
      tip =
        len > 0.25
          ? branch(best, c.p, clamp(0.011 + 0.0125 * len, 0.014, best.r * 0.72), {
              flex: 0.05 + 0.03 * Math.min(len, 3),
              steps: len > 2.2 ? 5 : 3,
              thin: len < 1.2,
            })
          : best;
    const rel = c.p.clone().sub(V(0, mid, 0)),
      deep = clamp(1 - Math.hypot(rel.x / crown, rel.z / crown, rel.y / Math.max(2, (H - low) * 0.58)), 0, 1),
      hue = clamp(treeHue * 0.6 + R() * 0.4, 0, 1),
      cards = Math.max(4, Math.round(5.9 * c.size)),
      flex = 0.07 + 0.05 * R();
    for (let k = 0; k < cards; k++) {
      const a = k * 2.39996 + c.p.x * 3,
        e = mix(-0.25, 0.95, (k + 0.5) / cards);
      dir
        .set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
        .addScaledVector(tip.d, 0.55)
        .addScaledVector(rel, 0.1)
        .normalize();
      q.copy(c.p).addScaledVector(dir, -0.16 * c.size);
      q.x += (R() - 0.5) * 1.7;
      q.y += (R() - 0.5) * 1.0;
      q.z += (R() - 0.5) * 1.7;
      out.copy(rel).normalize().addScaledVector(dir, 0.55).addScaledVector(UP, 0.35).normalize();
      const o = {
        flex: flex,
        hue: clamp(hue + (R() - 0.5) * 0.3, 0, 1),
        deep: deep * 0.9,
        sun: sunAt(q, deep),
        bare: k % 5 === 1,
      }; // bare: stays as a twig in winter, so it has to sit on wood
      near.leaf.card(
        k % 5 === 1 ? tip.p : q,
        dir,
        card * (0.8 + 0.45 * R()),
        (R() - 0.5) * (k % 3 ? 1.3 : 2.6),
        out,
        o,
      );
      if (k % 5 === 0 && deep > 0.22) near.leaf.clump(q, out, 1.4 + 0.4 * R(), R(), o); // fills the crown behind the sprays, never its outline
      if (n++ % 5 < 2) far.leaf.clump(q, out, 1.7 + 0.6 * R(), R(), o);
    }
  }
  return {
    near: { bark: near.bark.pack(), leaf: near.leaf.pack() },
    far: { bark: far.bark.pack(), leaf: far.leaf.pack() },
    cards: near.leaf.count,
    sprays: new Float32Array(sprays),
    kind,
  };
}
