// What the squirrel runs on, as one skin: the wood of his tree (js/world/close-tree/bark.js), the ground round it, the trunks of the forest near by, all melted
// into each other where they meet, so that from the ground up a root, round the trunk and out along a limb is one way without a border. No DOM; runs in node.
//
//   const S = new Skin({ bark, limbs, ground: (x, z) => y, water: (x, z) => y of its face there or far down, trunks: (x, z, reach) => [...], trunkAt: (t, h, o) => o { x, z, r }, home: { x, y, z } })
//   S.walk(o, dir, step), S.settle(x, y, z, o)      as Bark has them, on all of it;   S.touch(p, o)   the place next to p, up to half a metre away, or null
//   S.wood                                           the Bark he runs on: without the shoots thinner than THIN at their foot (he brushes past them)
//   S.road(limb, also)   from now on he is on that limb; S.brush = true: walk, settle and field pass over what is thinner than TWIG and neither it, nor what it grows from, nor `also`: he brushes past it
//   S.axis(o, a)                                     the way the wood goes there, outward: a { x, y, z }; a.k: 1 for a limb, 0 where there is none (ground)
//   S.end(limb)                                      metres along a limb to where it gets thinner than THIN;   S.kids(limb)   what leaves it: [{ id, s, r, ... }] in order
//   S.land(x, z)   the ground, or where there is water deeper than that the height at which he swims, SWIM under its face;   S.deep(x, z)   how deep the water is there (m; 0 and less: none)
//   contact.limb   a limb of the tree, or GROUND, or TRUNK + i: S.trunk(i)
import { Bark } from '../world/close-tree/bark.js';

export const GROUND = 1e6,
  TRUNK = 2e6,
  THIN = 0.006,
  TWIG = 0.013,
  SWIM = 0.03;
const MELT = 0.016,
  K1 = 4096,
  AT = { x: 0.5, z: 0.5, r: 0.5 },
  NONE = [];
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z,
  set = (o, x, y, z) => {
    o.x = x;
    o.y = y;
    o.z = z;
    return o;
  },
  copy = (o, a) => {
    o.x = a.x;
    o.y = a.y;
    o.z = a.z;
    return o;
  };
export const unit = (o) => {
  const l = Math.sqrt(o.x * o.x + o.y * o.y + o.z * o.z);
  if (l > 1e-9) {
    o.x /= l;
    o.y /= l;
    o.z /= l;
  }
  return l;
};
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  },
  mix = (a, b, t) => a + (b - a) * t;
export const V = (x = 0.5, y = 0.5, z = 0.5) => ({ x, y, z }); // every number a fraction from the start: such an object leaves no garbage when it is filled
// d without its share along the unit vector n, made a unit vector. → how long it was
export function flat(d, n) {
  const q = dot(d, n);
  d.x -= q * n.x;
  d.y -= q * n.y;
  d.z -= q * n.z;
  return unit(d);
}
// v turned about the unit vector n by a
export function spin(v, n, a) {
  const c = Math.cos(a),
    s = Math.sin(a),
    x = n.y * v.z - n.z * v.y,
    y = n.z * v.x - n.x * v.z,
    z = n.x * v.y - n.y * v.x,
    q = dot(v, n) * (1 - c);
  v.x = v.x * c + x * s + n.x * q;
  v.y = v.y * c + y * s + n.y * q;
  v.z = v.z * c + z * s + n.z * q;
  return v;
}
// how far b is turned from a about n (all of them units, a and b square to n): -pi .. pi
export const bend = (a, b, n) =>
  Math.atan2((a.y * b.z - a.z * b.y) * n.x + (a.z * b.x - a.x * b.z) * n.y + (a.x * b.y - a.y * b.x) * n.z, dot(a, b));
// v taken along by the smallest turn that takes the unit vector n to m
export function carry(v, nx, ny, nz, m) {
  const ax = ny * m.z - nz * m.y,
    ay = nz * m.x - nx * m.z,
    az = nx * m.y - ny * m.x,
    c = nx * m.x + ny * m.y + nz * m.z,
    k = c > -0.9999 ? 1 / (1 + c) : 0,
    d = (ax * v.x + ay * v.y + az * v.z) * k,
    x = v.x,
    y = v.y,
    z = v.z;
  v.x = x * c + (ay * z - az * y) + ax * d;
  v.y = y * c + (az * x - ax * z) + ay * d;
  v.z = z * c + (ax * y - ay * x) + az * d;
  return v;
}
// the unit vector n turned toward the unit vector m, by at most `most`
export function toward(n, m, most) {
  const c = clamp(dot(n, m), -1, 1),
    a = Math.acos(c);
  if (a < 1e-5) return copy(n, m) && a;
  const go = Math.min(a, most);
  if (c < -0.999) {
    const x = Math.abs(n.y) < 0.9 ? 0 : 1;
    T0.x = x;
    T0.y = 1 - x;
    T0.z = 0;
    flat(T0, n);
  } else {
    T0.x = m.x - c * n.x;
    T0.y = m.y - c * n.y;
    T0.z = m.z - c * n.z;
    unit(T0);
  }
  const s = Math.sin(go),
    k = Math.cos(go);
  n.x = n.x * k + T0.x * s;
  n.y = n.y * k + T0.y * s;
  n.z = n.z * k + T0.z * s;
  unit(n);
  return a;
}
const T0 = V(),
  P = V();

// the same Bark without thin shoots and the thin ends of limbs: the big arrays are shared, the lists of what is where are its own
export function withoutShoots(B) {
  const W = Object.create(Bark.prototype);
  Object.assign(W, B);
  const keep = new Uint8Array(B.limbs.length);
  for (let l = 0; l < keep.length; l++) keep[l] = B.base[l] >= THIN || l === 0 ? 1 : 0;
  for (let l = 0; l < keep.length; l++) {
    let p = l;
    while (p > 0 && keep[p]) p = B.parent[p];
    if (p > 0) keep[l] = 0;
  } // nor what grows on them
  for (const g of ['fine', 'mid', 'wide']) {
    const { where, list } = B[g],
      out = new Map(),
      L = new Int32Array(list.length);
    let n = 0;
    for (const [k, e] of where) {
      const c = e % K1,
        a = (e - c) / K1,
        n0 = n;
      for (let q = a; q < a + c; q++) if (keep[B.own[list[q]]] && B.R[list[q]] >= THIN * 0.95) L[n++] = list[q];
      if (n > n0) out.set(k, n0 * K1 + n - n0);
    }
    W[g] = { where: out, list: L };
  }
  W.scratch();
  W.kept = keep;
  return W;
}

// the same wood once more, but of what is thinner than TWIG only the limbs in `on`: every cell's list is sifted when it is first looked at
function sifted(W, room = 64, most = 512) {
  const B = Object.create(Bark.prototype);
  Object.assign(B, W);
  const list = new Int32Array(room * most),
    keys = new Float64Array(room).fill(-1),
    what = new Float64Array(room),
    when = new Int32Array(room),
    on = (B.on = new Uint8Array(W.limbs.length)),
    { where, list: L } = W.fine;
  let n = 1;
  B.fine = {
    list,
    where: {
      get(k) {
        const i = (k % 1021) % room;
        if (keys[i] === k && when[i] === n) return what[i] < 0 ? undefined : what[i];
        const e = where.get(k);
        keys[i] = k;
        when[i] = n;
        if (e === undefined) {
          what[i] = -1;
          return undefined;
        }
        const c = e % K1,
          a = (e - c) / K1;
        let o = i * most;
        for (let q = a; q < a + c && o < (i + 1) * most; q++) {
          const j = L[q];
          if (W.R[j] >= TWIG || on[W.own[j]]) list[o++] = j;
        }
        return (what[i] = i * most * K1 + o - i * most);
      },
    },
  };
  B.scratch();
  B.sift = () => {
    n++;
    B.ci = 1e9;
  };
  return B;
}

export class Skin {
  constructor({ bark, ground = () => -1e9, water = null, trunks = null, trunkAt = null, home = null }) {
    const W = (this.wood = withoutShoots(bark));
    this.way = sifted(W);
    this.brush = false;
    this.ra = this.rb = -2;
    this.full = bark;
    this.limbs = bark.limbs;
    this.bed = ground;
    this.water = water;
    this.g = water ? (x, z) => Math.max(ground(x, z), water(x, z) - SWIM) : ground;
    this.near = trunks;
    this.trunkAt = trunkAt;
    this.home = home;
    this.list = NONE;
    this.lx = this.lz = 1e9;
    this.gh = 0.5;
    this.gx = this.gy = this.gz = 0;
    this.limb = -1;
    this.s = 0.5;
    this.r = 0.5;
    this.d = 0.5;
    this.Q = W.contact();
    this.hx = this.hz = 1e9;
    this.hy = this.hu = this.hv = 0.5;
    const n = bark.limbs.length;
    this.ends = new Float64Array(n);
    this.sons = Array.from({ length: n }, () => null);
    for (let l = 0; l < n; l++) {
      let i = bark.last[l];
      while (i > bark.first[l] && bark.R[i] < THIN) i--;
      this.ends[l] =
        i === bark.last[l]
          ? bark.length[l]
          : Math.max(
              0,
              bark.S[i] +
                (bark.S[i + 1] - bark.S[i]) * clamp((bark.R[i] - THIN) / (bark.R[i] - bark.R[i + 1] || 1), 0, 1),
            );
    }
    for (let l = 1; l < n; l++) {
      const p = bark.parent[l];
      if (p < 0 || !W.kept[l] || bark.limbs[l].part === 'root') continue;
      const b = bark.base[l],
        q = bark.spot(p, bark.s0[l]),
        w = V();
      let c = null;
      for (let t = q.r + b * 2 + 0.02; ; t += 0.06) {
        c = bark.spot(l, t);
        set(w, c.x - q.x, c.y - q.y, c.z - q.z);
        set(T0, q.tx, q.ty, q.tz);
        if (flat(w, T0) > q.r * 0.9 || t > 0.8 || t > bark.length[l]) break;
      } // w: to which side of the one it leaves it stands out
      (this.sons[p] ||= []).push({
        id: l,
        s: bark.s0[l],
        r: b,
        x: w.x,
        y: w.y,
        z: w.z,
        tx: c.tx,
        ty: c.ty,
        tz: c.tz,
        stub: bark.limbs[l].part === 'stub',
      });
    }
    this.holes = bark.marks.filter((m) => m.kind === 'hole'); // he goes round them as round what grows there
    for (const h of this.holes) {
      let i = bark.first[h.limb];
      for (let j = i; j <= bark.last[h.limb]; j++) if (Math.abs(bark.Y[j] - h.y) < Math.abs(bark.Y[i] - h.y)) i = j;
      (this.sons[h.limb] ||= []).push({
        id: -2,
        s: bark.S[i],
        r: 0.07,
        x: h.nx,
        y: h.ny,
        z: h.nz,
        tx: h.nx,
        ty: h.ny,
        tz: h.nz,
        stub: true,
      });
    }
    for (const k of this.sons) k?.sort((a, b) => a.s - b.s);
  }
  contact() {
    return this.wood.contact();
  }
  road(limb, also) {
    if (limb === this.ra && also === this.rb) return;
    this.ra = limb;
    this.rb = also;
    const { on } = this.way,
      p = this.full.parent;
    on.fill(0);
    for (let l = limb < GROUND ? limb : -1; l >= 0; l = p[l]) on[l] = 1;
    for (let l = also; l >= 0; l = p[l]) on[l] = 1;
    this.way.sift();
  }
  kids(l) {
    return this.sons[l] || NONE;
  }
  end(l) {
    return this.ends[l];
  }
  trunk(limb) {
    return this.list[limb - TRUNK];
  }
  isTree(limb) {
    return limb < GROUND;
  }
  deep(x, z) {
    return this.water ? this.water(x, z) - this.bed(x, z) : -1;
  }
  // the ground as a slope, kept for the place it was last asked for (3 cm): y, and how it rises
  land(x, z) {
    const dx = x - this.hx,
      dz = z - this.hz;
    if (dx * dx + dz * dz > 9e-4) {
      const e = 0.06,
        g = this.g;
      this.hx = x;
      this.hz = z;
      this.hy = g(x, z);
      this.hu = clamp((g(x + e, z) - g(x - e, z)) / (2 * e), -3, 3);
      this.hv = clamp((g(x, z + e) - g(x, z - e)) / (2 * e), -3, 3);
      return this.hy;
    }
    return this.hy + dx * this.hu + dz * this.hv;
  }
  // how far outside all of it; gx, gy, gz the way out; limb, s, r what is nearest. As Bark.field
  field(x, y, z) {
    const W = this.brush ? this.way : this.wood;
    this.d = W.field(x, y, z);
    this.gx = W.gx;
    this.gy = W.gy;
    this.gz = W.gz;
    this.limb = W.limb;
    this.s = W.s;
    this.r = W.r;
    const gh = this.land(x, z),
      k = 1 / Math.sqrt(1 + this.hu * this.hu + this.hv * this.hv),
      dg = (y - gh) * k;
    if (dg < 0.6) this.meld(dg, -this.hu * k, k, -this.hv * k, GROUND, 0, 0.5);
    for (let i = 0; i < this.list.length; i++) {
      const t = this.list[i],
        h = y - t.y;
      if (h < -0.5) continue;
      const a = this.trunkAt(t, h > 0 ? h : 0, AT),
        dx = x - a.x,
        dz = z - a.z,
        d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
      if (d - a.r < 0.6) this.meld(d - a.r, dx / d, 0, dz / d, TRUNK + i, h, a.r);
    }
    if (this.d > 1e8) {
      this.limb = -1;
      this.gx = this.gy = this.gz = 0;
    }
    return this.d;
  }
  meld(d, nx, ny, nz, limb, s, r) {
    // something else d away: the nearer of the two, with a hollow rounded out between them
    const e = this.d - d;
    if (this.d > 1e8) {
      this.gx = nx;
      this.gy = ny;
      this.gz = nz;
      this.d = d;
      this.limb = limb;
      this.s = s;
      this.r = r;
      return;
    }
    const h = e < MELT && e > -MELT ? 1 - Math.abs(e) / MELT : 0,
      w = e > 0 ? 1 - h / 2 : h / 2;
    this.gx += (nx - this.gx) * w;
    this.gy += (ny - this.gy) * w;
    this.gz += (nz - this.gz) * w;
    if (e > 0) {
      this.d = d;
      this.limb = limb;
      this.s = s;
      this.r = r;
    }
    this.d -= h * h * MELT * 0.25;
  }
  // once a tick: the trunks that can matter round p
  about(p) {
    if (!this.near) return;
    const dx = p.x - this.lx,
      dz = p.z - this.lz;
    if (dx * dx + dz * dz < 1) return;
    this.lx = p.x;
    this.lz = p.z;
    const h = this.home;
    this.list = this.near(p.x, p.z, 4).filter((t) => t.r > 0.05 && (!h || Math.hypot(t.x - h.x, t.z - h.z) > 1.2));
  }
  touch(p, o) {
    const W = this.wood,
      g = this.land(p.x, p.z),
      dg = p.y - g;
    let best = 0.5,
      got = false;
    if (dg < best && this.settle(p.x, dg > 0.05 ? g + 0.004 : p.y, p.z, o, 12)) {
      best = Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z);
      got = true;
    }
    if (W.project(p, this.Q)) {
      const d = Math.abs(this.Q.d);
      if (
        d < best &&
        this.settle(this.Q.x + this.Q.nx * 0.001, this.Q.y + this.Q.ny * 0.001, this.Q.z + this.Q.nz * 0.001, o, 8)
      ) {
        best = d;
        got = true;
      }
    }
    for (let i = 0; i < this.list.length; i++) {
      const t = this.list[i],
        h = p.y - t.y;
      if (h < 0) continue;
      const a = this.trunkAt(t, h, AT),
        dx = p.x - a.x,
        dz = p.z - a.z,
        d = Math.hypot(dx, dz) || 1e-6,
        e = Math.abs(d - a.r);
      if (e < best && this.settle(a.x + (dx / d) * (a.r + 0.001), p.y, a.z + (dz / d) * (a.r + 0.001), o, 8)) {
        best = e;
        got = true;
      }
    }
    if (got) o.d = best;
    return got ? o : null;
  }
  axis(o, a) {
    if (o.limb >= TRUNK) {
      const t = this.trunk(o.limb),
        h = o.s;
      this.trunkAt(t, h + 0.3, AT);
      const x = AT.x,
        z = AT.z;
      this.trunkAt(t, Math.max(0, h), AT);
      set(a, x - AT.x, 0.3, z - AT.z);
      unit(a);
      a.k = 1;
      a.r = AT.r;
      return a;
    }
    if (o.limb >= GROUND || o.limb < 0) {
      set(a, 0, 1, 0);
      a.k = 0;
      a.r = 0.5;
      return a;
    }
    const B = this.full,
      S = B.S;
    let i = B.first[o.limb],
      j = B.last[o.limb];
    while (j - i > 1) {
      const m = (i + j) >> 1;
      if (S[m] <= o.s) i = m;
      else j = m;
    }
    const u = clamp((o.s - S[i]) / (S[i + 1] - S[i] || 1), 0, 1);
    set(a, mix(B.TX[i], B.TX[i + 1], u), mix(B.TY[i], B.TY[i + 1], u), mix(B.TZ[i], B.TZ[i + 1], u));
    unit(a);
    a.k = 1;
    a.r = o.r;
    a.cx = mix(B.X[i], B.X[i + 1], u);
    a.cy = mix(B.Y[i], B.Y[i + 1], u);
    a.cz = mix(B.Z[i], B.Z[i + 1], u);
    return a;
  }
  // p moved out of the wood when it is nearer than `far` to it (a twig: a little more than half of that) → how far it was off
  clear(p, far) {
    const D = this.field(p.x, p.y, p.z);
    if (this.r < 0.014) far *= 0.6;
    if (this.limb < 0 || D >= far) return D;
    const l = Math.sqrt(this.gx * this.gx + this.gy * this.gy + this.gz * this.gz) || 1,
      k = (far - D) / l;
    p.x += this.gx * k;
    p.y += this.gy * k;
    p.z += this.gz * k;
    return D;
  }
  // the first skin from p to q: wood by Bark.ray, ground and trunks by looking every 5 cm
  ray(p, q, o) {
    const L = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    if (L < 1e-6) return null;
    let far = L,
      hit = this.wood.ray(p, q, o);
    if (hit) far = o.d;
    const n = Math.ceil(far / 0.05);
    for (let i = 1; i <= n; i++) {
      const t = Math.min(far, i * 0.05) / L;
      set(P, p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, p.z + (q.z - p.z) * t);
      let in_ = P.y < this.land(P.x, P.z);
      for (let k = 0; k < this.list.length && !in_; k++) {
        const T = this.list[k],
          h = P.y - T.y;
        if (h < 0) continue;
        this.trunkAt(T, h, AT);
        in_ = (P.x - AT.x) ** 2 + (P.z - AT.z) ** 2 < AT.r * AT.r;
      }
      if (in_ && this.settle(P.x, P.y, P.z, this.Q, 14)) {
        const d = t * L;
        if (hit && d > far - 0.02) return hit;
        Object.assign(o, this.Q);
        o.d = d;
        return o;
      }
    }
    return hit;
  }
}
// the two that Bark has, on a field of one's own
Skin.prototype.settle = Bark.prototype.settle;
Skin.prototype.walk = Bark.prototype.walk;
