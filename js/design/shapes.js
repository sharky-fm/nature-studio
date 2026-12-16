// The carpenter's and the rigger's tools: boards, beams, poles, ropes, straps and cloth as geometry for the materials
// 'timber', 'cord' and 'cloth' (js/render/build-materials.js says what the points carry). Not loaded by ?classic=1.
//
//   const t = new Shape(seed); t.frame.makeRotationY(a).setPosition(p);   everything after it is in that frame, metres
//   t.board({ x0, x1, y0, y1, zs, ze })   t.beam(a, b, w, h)   t.pole(pts, r)   t.rope(pts, r)   t.coil(...)   t.band(...)
//   t.mesh('timber')                       one mesh; it casts and receives shadows, and a tap goes through it
import * as THREE from 'three';
import { mat } from '../render/materials.js';
import { CORD, WOOD, cordDepth } from '../render/build-materials.js';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  UP = V(0, 1, 0);
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  lerp = (a, b, t) => a + (b - a) * t,
  smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// n points of a soft curve through pts
export const curve = (pts, n) =>
  pts.length < 3
    ? Array.from({ length: n }, (_, i) => pts[0].clone().lerp(pts[1], i / (n - 1)))
    : new THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoints(n - 1);
export const sagging = (a, b, sag, n) =>
  Array.from({ length: n }, (_, i) => {
    const u = i / (n - 1),
      p = a.clone().lerp(b, u);
    p.y -= sag * 4 * u * (1 - u);
    return p;
  });

const _p = V(),
  _n = V(),
  WHITE = [1, 1, 1];
export class Shape {
  constructor(seed = 1) {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.b = [];
    this.i = [];
    this.R = random(seed);
    this.frame = new THREE.Matrix4();
    this.tint = WHITE;
    this.old = 0.3;
    this.dark = 1;
  }
  get empty() {
    return !this.i.length;
  }
  put(x, y, z, nx, ny, nz, u, v, pic, w, dark = 1) {
    _p.set(x, y, z).applyMatrix4(this.frame);
    _n.set(nx, ny, nz).transformDirection(this.frame);
    this.p.push(_p.x, _p.y, _p.z);
    this.n.push(_n.x, _n.y, _n.z);
    this.uv.push(u, v);
    this.c.push(this.tint[0], this.tint[1], this.tint[2]);
    this.b.push(pic, w, this.dark * dark, 0);
    return this.p.length / 3 - 1;
  }
  tri(a, b, c) {
    this.i.push(a, b, c);
  }
  // the same wood, but never twice the same colour
  vary(base = WHITE, much = 0.13) {
    const k = 1 + (this.R() - 0.5) * 2 * much,
      w = (this.R() - 0.5) * much * 0.55;
    this.tint = [base[0] * k * (1 + w), base[1] * k, base[2] * k * (1 - w)];
    return this;
  }

  // ---------------------------------------------------------------- wood
  // A board along z: x0..x1 wide, y0..y1 thick, from zs to ze (numbers, or functions of x for a scribed end), long edges
  // eased by `ease`. grain 'z' runs along it. It takes one of the six boards of the picture, whole.
  board({ x0, x1, y0, y1, zs, ze, pic = WOOD.board, ease = 0.004, top = 1, side = 0.82, under = 0.62, steps = 1 }) {
    const R = this.R,
      f = (q) => (typeof q === 'function' ? q : () => q),
      a = f(zs),
      b = f(ze),
      w = x1 - x0,
      h = y1 - y0,
      e = Math.min(ease, w * 0.3, h * 0.3),
      old = this.old;
    const col = Math.floor(R() * 6),
      flip = R() < 0.5,
      v0 = R(),
      across = w / 0.133,
      u = (x, y) => {
        let t = ((x - x0) / w - 0.5) * Math.min(1, across) * 0.96 + 0.5;
        if (flip) t = 1 - t;
        return (col + t) / 6 + (y ? 0 : 0);
      },
      vs = 1 / 1.6,
      nt = Math.max(1, steps);
    const face = (pts, nx, ny, dark, uOf) => {
      // a strip of the board's skin: pts = [x, y] across it, run from the start to the end
      const base = this.p.length / 3;
      for (const [x, y] of pts)
        for (const z of [a(x), b(x)]) this.put(x, y, z, nx, ny, 0, uOf(x, y), v0 + z * vs, pic, old, dark);
      for (let k = 0; k < pts.length - 1; k++) {
        const q = base + k * 2;
        this.i.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
      }
    };
    const xs = Array.from({ length: nt + 1 }, (_, k) => lerp(x0 + e, x1 - e, k / nt)),
      uy = (x, y) => (col + clamp((y - y0) / 0.133, 0.02, 0.98)) / 6;
    face(xs.map((x) => [x, y1]).reverse(), 0, 1, top, u);
    face(
      xs.map((x) => [x, y0]),
      0,
      -1,
      under,
      u,
    );
    face(
      [
        [x1, y1 - e],
        [x1, y0],
      ].reverse(),
      1,
      0,
      side,
      uy,
    );
    face(
      [
        [x0, y1 - e],
        [x0, y0],
      ],
      -1,
      0,
      side,
      uy,
    );
    face(
      [
        [x0, y1 - e],
        [x0 + e, y1],
      ].reverse(),
      -0.7,
      0.7,
      top,
      u,
    );
    face(
      [
        [x1 - e, y1],
        [x1, y1 - e],
      ].reverse(),
      0.7,
      0.7,
      top,
      u,
    );
    // the ends, where one sees the rings
    const ox = 0.2 + 0.6 * R(),
      oy = 0.25 + 0.3 * R(),
      xe = [x0, ...xs, x1];
    for (const [z, s] of [
      [a, -1],
      [b, 1],
    ]) {
      const base = this.p.length / 3;
      for (const x of xe)
        for (const y of [x === x0 || x === x1 ? y1 - e : y1, y0]) {
          const d = (z(Math.min(x1, x + 0.002)) - z(Math.max(x0, x - 0.002))) / 0.004,
            l = Math.hypot(1, d);
          this.put(
            x,
            y,
            z(x),
            (-s * d) / l,
            0,
            s / l,
            clamp(ox + (x - x0 - w / 2) / 0.3, 0.08, 0.92),
            clamp(oy + (y - y0) / 0.3, 0.1, 0.9),
            WOOD.end,
            old * 0.8,
            side,
          );
        }
      for (let k = 0; k < xe.length - 1; k++) {
        const q = base + k * 2;
        if (s > 0) this.i.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
        else this.i.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
      }
    }
    return this;
  }
  // A sawn timber from a to b, w wide and h high (its upper side towards `up`)
  beam(a, b, w, h, { up = UP, pic = WOOD.beam, ease = 0.007, ...o } = {}) {
    const z = b.clone().sub(a),
      L = z.length();
    if (L < 1e-3) return this;
    z.divideScalar(L);
    const x = V().crossVectors(up, z);
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
    x.normalize();
    const y = V().crossVectors(z, x),
      keep = this.frame.clone();
    this.frame.multiply(new THREE.Matrix4().makeBasis(x, y, z).setPosition(a));
    this.board({ x0: -w / 2, x1: w / 2, y0: -h / 2, y1: h / 2, zs: 0, ze: L, pic, ease, ...o });
    this.frame.copy(keep);
    return this;
  }
  // A round thing along pts, r = its radius or r(k, u). sides, both ends closed with end grain when `caps`.
  tube(
    pts,
    r,
    {
      sides = 8,
      pic = WOOD.pole,
      turns = 1,
      per = 1.1,
      w = this.old,
      caps = true,
      capPic = WOOD.end,
      lump = 0,
      dark = null,
    } = {},
  ) {
    const P = pts.filter((p, k) => !k || p.distanceToSquared(pts[k - 1]) > 1e-10),
      n = P.length;
    if (n < 2) return this;
    const rad = typeof r === 'function' ? r : () => r,
      T = P.map((_, i) =>
        P[Math.min(n - 1, i + 1)]
          .clone()
          .sub(P[Math.max(0, i - 1)])
          .normalize(),
      ),
      base = this.p.length / 3,
      ph = this.R() * 6.28,
      u0 = this.R();
    let a = Math.abs(T[0].y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0),
      v = this.R();
    const b = V();
    const ends = [];
    for (let i = 0; i < n; i++) {
      a = a.clone().addScaledVector(T[i], -a.dot(T[i])).normalize();
      b.crossVectors(T[i], a);
      if (i) v += P[i].distanceTo(P[i - 1]) / per;
      const q = rad(i, i / (n - 1)),
        d = dark ? dark(i / (n - 1)) : 1;
      for (let j = 0; j <= sides; j++) {
        const th = (j / sides) * Math.PI * 2,
          c = Math.cos(th),
          s = Math.sin(th),
          k = q * (1 + lump * Math.sin(2 * th + ph + i * 0.7)),
          x = a.x * c + b.x * s,
          y = a.y * c + b.y * s,
          z = a.z * c + b.z * s;
        this.put(P[i].x + x * k, P[i].y + y * k, P[i].z + z * k, x, y, z, u0 + (j / sides) * turns, v, pic, w, d);
        if (i && j < sides) {
          const e = base + (i - 1) * (sides + 1) + j,
            g = e + sides + 1;
          this.i.push(e, e + 1, g, e + 1, g + 1, g);
        }
      }
      if (i === 0 || i === n - 1) ends.push([i, a.clone(), b.clone(), q]);
    }
    if (caps)
      for (const [i, A, B, q] of ends) {
        const s = i ? 1 : -1,
          N = T[i].clone().multiplyScalar(s),
          c0 = this.put(P[i].x, P[i].y, P[i].z, N.x, N.y, N.z, 0.5, 0.5, capPic, w, 0.95),
          t0 = this.R() * 6.28;
        let last = 0;
        for (let j = 0; j <= sides; j++) {
          const th = (j / sides) * Math.PI * 2,
            c = Math.cos(th),
            e = Math.sin(th),
            k = this.put(
              P[i].x + (A.x * c + B.x * e) * q,
              P[i].y + (A.y * c + B.y * e) * q,
              P[i].z + (A.z * c + B.z * e) * q,
              N.x,
              N.y,
              N.z,
              0.5 + 0.44 * Math.cos(th + t0),
              0.5 + 0.44 * Math.sin(th + t0),
              capPic,
              w,
              0.95,
            );
          if (j) {
            if (s > 0) this.tri(c0, last, k);
            else this.tri(c0, k, last);
          }
          last = k;
        }
      }
    return this;
  }
  // a peeled pole from a to b, thicker at its foot, never quite straight
  pole(a, b, r, { taper = 0.88, crook = 0.012, sides = 9, n = 6, ...o } = {}) {
    const L = a.distanceTo(b),
      d = b.clone().sub(a).normalize(),
      s = V()
        .crossVectors(d, Math.abs(d.y) > 0.9 ? V(1, 0, 0) : UP)
        .normalize(),
      t = V().crossVectors(d, s),
      f = this.R() * 6,
      g = this.R() * 6,
      k = Math.min(crook * L, 0.03);
    return this.tube(
      Array.from({ length: n }, (_, i) => {
        const u = i / (n - 1),
          w = Math.sin(Math.PI * u);
        return a
          .clone()
          .lerp(b, u)
          .addScaledVector(s, k * w * Math.sin(u * 4 + f))
          .addScaledVector(t, k * w * Math.cos(u * 3 + g));
      }),
      (i, u) => r * lerp(1, taper, u),
      { sides, lump: 0.035, per: Math.max(0.5, r * 14), ...o },
    );
  }

  // ---------------------------------------------------------------- rope, strap, steel   (w = the cord's own radius: the shader keeps it a pixel wide)
  rope(pts, r, { sides = r > 0.009 ? 6 : r > 0.005 ? 4 : 3, pic = CORD.rope, caps = false, ...o } = {}) {
    return this.tube(pts, r, { sides, pic, per: pic === CORD.rope ? r * 13 : r * 6.3, w: r, caps, capPic: pic, ...o });
  }
  // rope wound round `axis` (unit) at `c`, in a circle of R(angle) or R
  coil(c, axis, R, r, turns, { pitch = 2.05, start = 0, per = 12, ...o } = {}) {
    const a = Math.abs(axis.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0);
    a.addScaledVector(axis, -a.dot(axis)).normalize();
    const b = V().crossVectors(axis, a),
      n = Math.max(4, Math.round(turns * per)),
      q = typeof R === 'function' ? R : () => R;
    return this.rope(
      Array.from({ length: n + 1 }, (_, i) => {
        const t = (i / n) * turns * Math.PI * 2 + start,
          k = q(t);
        return c
          .clone()
          .addScaledVector(a, Math.cos(t) * k)
          .addScaledVector(b, Math.sin(t) * k)
          .addScaledVector(axis, (i / n - 0.5) * turns * r * pitch);
      }),
      r,
      o,
    );
  }
  // a stopper knot: a ball of rope
  knot(c, axis, r, k = 2.6) {
    this.coil(c, axis, r * k * 0.55, r, 2.6, { pitch: 1.5, per: 9 });
    const s = Math.abs(axis.y) > 0.9 ? V(1, 0, 0) : V().crossVectors(axis, UP).normalize();
    return this.coil(c, s, r * k * 0.5, r, 1.5, { pitch: 1.3, per: 9 });
  }
  // A strap: flat, `wide` along side(k), `thick`, its outside along out(k)
  band(pts, wide, thick, side, { pic = CORD.web, closed = false } = {}) {
    const n = pts.length,
      base = this.p.length / 3,
      sd = typeof side === 'function' ? side : () => side;
    let v = 0;
    for (let i = 0; i < n; i++) {
      const A = pts[closed ? (i - 1 + n - 1) % (n - 1) : Math.max(0, i - 1)],
        B = pts[closed ? (i + 1) % (n - 1) : Math.min(n - 1, i + 1)],
        T = B.clone().sub(A).normalize(),
        S = sd(i).clone();
      S.addScaledVector(T, -S.dot(T)).normalize();
      const O = V().crossVectors(T, S),
        p = pts[i];
      if (i) v += p.distanceTo(pts[i - 1]) / wide;
      for (const [s, o, N, u, k] of [
        [-1, 1, O, 0, 1],
        [1, 1, O, 1, 1],
        [1, -1, O.clone().negate(), 1, 0.7],
        [-1, -1, O.clone().negate(), 0, 0.7],
        [1, 1, S, 0.97, 0.9],
        [1, -1, S, 0.99, 0.9],
        [-1, -1, S.clone().negate(), 0.01, 0.9],
        [-1, 1, S.clone().negate(), 0.03, 0.9],
      ])
        this.put(
          p.x + (S.x * s * wide) / 2 + (O.x * o * thick) / 2,
          p.y + (S.y * s * wide) / 2 + (O.y * o * thick) / 2,
          p.z + (S.z * s * wide) / 2 + (O.z * o * thick) / 2,
          N.x,
          N.y,
          N.z,
          u,
          v,
          pic,
          0,
          k,
        );
      if (i)
        for (const k of [0, 2, 4, 6]) {
          const a = base + (i - 1) * 8 + k,
            b = a + 8;
          this.i.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
    return this;
  }
  // a steel bolt, bar or pin
  bar(a, b, r, { sides = 10 } = {}) {
    return this.tube([a, b], r, { sides, pic: CORD.steel, per: 0.2, w: 0, caps: true, capPic: CORD.steel });
  }
  ring(c, axis, R, r, { pic = CORD.steel, sides = 6, n = 18, w = 0 } = {}) {
    const a = Math.abs(axis.y) > 0.9 ? V(1, 0, 0) : V().crossVectors(axis, UP).normalize(),
      b = V().crossVectors(axis, a);
    return this.tube(
      Array.from({ length: n + 1 }, (_, i) => {
        const t = (i / n) * Math.PI * 2;
        return c
          .clone()
          .addScaledVector(a, Math.cos(t) * R)
          .addScaledVector(b, Math.sin(t) * R);
      }),
      r,
      { pic, sides, per: 0.2, w, caps: false },
    );
  }

  // ---------------------------------------------------------------- cloth
  // A sheet: at(s, t) → a point, s across 0..n, t along 0..m; tintOf(s), size = metres of cloth across a repeat of the weave
  sheet(
    n,
    m,
    at,
    { tintOf = null, pic = CORD.canvas, through = 1, size = 0.22, wide = 1, long = 1, dark = () => 1 } = {},
  ) {
    const base = this.p.length / 3,
      G = [];
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) G.push(at(i, j));
    const W = n + 1,
      dx = V(),
      dy = V();
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        dx.copy(G[j * W + Math.min(n, i + 1)]).sub(G[j * W + Math.max(0, i - 1)]);
        dy.copy(G[Math.min(m, j + 1) * W + i]).sub(G[Math.max(0, j - 1) * W + i]);
        const N = V().crossVectors(dy, dx).normalize(),
          p = G[j * W + i];
        if (tintOf) this.tint = tintOf(i, j);
        this.put(
          p.x,
          p.y,
          p.z,
          N.x,
          N.y,
          N.z,
          ((i / n) * wide) / size,
          ((j / m) * long) / size,
          pic,
          through,
          dark(i / n, j / m),
        );
        if (i && j) {
          const a = base + (j - 1) * W + i - 1,
            b = a + W;
          this.i.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    return this;
  }

  geometry() {
    for (let k = 0, P = this.p, N = this.n, I = this.i; k < I.length; k += 3) {
      // every triangle looks the way its points say
      const a = I[k] * 3,
        b = I[k + 1] * 3,
        c = I[k + 2] * 3,
        ux = P[b] - P[a],
        uy = P[b + 1] - P[a + 1],
        uz = P[b + 2] - P[a + 2],
        vx = P[c] - P[a],
        vy = P[c + 1] - P[a + 1],
        vz = P[c + 2] - P[a + 2];
      if (
        (uy * vz - uz * vy) * (N[a] + N[b] + N[c]) +
          (uz * vx - ux * vz) * (N[a + 1] + N[b + 1] + N[c + 1]) +
          (ux * vy - uy * vx) * (N[a + 2] + N[b + 2] + N[c + 2]) <
        0
      ) {
        const t = I[k + 1];
        I[k + 1] = I[k + 2];
        I[k + 2] = t;
      }
    }
    const g = new THREE.BufferGeometry(),
      F = (a, k) => new THREE.Float32BufferAttribute(a, k);
    g.setAttribute('position', F(this.p, 3));
    g.setAttribute('normal', F(this.n, 3));
    g.setAttribute('uv', F(this.uv, 2));
    g.setAttribute('color', F(this.c, 3));
    g.setAttribute('build', F(this.b, 4));
    g.setIndex(this.i);
    return g;
  }
  mesh(role) {
    // in `build` the fourth number is the cord's radius, the second one how old the wood is (or how much sun the cloth lets through)
    if (role === 'cord')
      for (let k = 0; k < this.b.length; k += 4) {
        this.b[k + 3] = this.b[k + 1];
        this.b[k + 1] = 0;
      }
    const m = new THREE.Mesh(this.geometry(), mat(role));
    m.name = 'built ' + role;
    m.raycast = () => {};
    m.userData.look = true;
    if (role === 'cord') m.customDepthMaterial = cordDepth();
    return m;
  }
}
