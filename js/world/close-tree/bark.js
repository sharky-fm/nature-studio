// The skin of a tree: all its wood as one smooth surface without a seam, the very one that is drawn (skin.js), with the questions somebody
// who runs on it asks. Runs in node; project, walk, ray, height, near allocate nothing.
//
//   const B = new Bark(limbs, { marks })          limbs and marks as grow.js gives them (or any list of js/move/limbs.js; parents are found when they are missing)
//   const o = B.contact()                         a place on the skin: { x, y, z, nx, ny, nz, limb, s, r, d }: the place, the way out, the limb it belongs to, how far along it, how thick it is there
//   B.project(p, o) → o or null                   the nearest place of the skin for p, up to 0.5 m away; d = how far p is off it (below 0: inside the wood)
//   B.walk(o, dir, step) → metres gone            o goes `step` along the skin the way dir { x, y, z } points; dir turns with the skin and stays a unit vector along it. Never farther than step
//   B.ray(p, q, o) → o or null                    the first skin between p and q; o.d = how far from p
//   B.near(p, reach, fn, thick = 0)               fn(limb, o) for every limb with skin within reach and at least `thick` metres of radius there: its nearest place that is open skin (what lies
//                                                 inside another limb at a fork is passed over); o.d = how far. o is used again. → how many
//   B.field(x, y, z)                              how far outside (> 0) or inside; B.gx, B.gy, B.gz the way out
//
// How: a limb is a line of points with radii, d = how far from the line, less the radius. Where a limb leaves another one the two distances are melted into
// each other over the width k (a collar, a soft crotch); in the crotch the bark of the two is pushed up into a ridge. Limbs that only touch get a centimetre of it, so that one can step over.
import { clamp } from './math.js';

const FINE = 0.2,
  MID = 0.3,
  ROUND = 0.13,
  WIDE = 0.8,
  REACH = 0.52,
  ROOM = 48,
  TOUCH = 0.01,
  SURE = 0.02,
  LEAD = 4;
const key = (i, j, k) => ((i + 4096) * 8192 + (j + 4096)) * 8192 + (k + 4096);

// no hole is an oval: how much farther out or in its rim is this way
export const ragged = (M, a, b) => {
  const t = Math.atan2(b, a),
    k = M.kind === 'hole' ? 1 : 0.4;
  return (
    1 + k * (0.1 * Math.sin(2 * t + M.y * 9) + 0.08 * Math.sin(3 * t + M.x * 11) + 0.04 * Math.sin(7 * t + M.z * 7))
  );
};

export class Bark {
  // made: what save() gave, from a worker that has done the work already
  constructor(limbs, { marks = [], lump = 0.05, made = null } = {}) {
    if (made) {
      Object.assign(this, made, { limbs });
      for (const k of ['fine', 'mid', 'wide']) {
        const w = this[k].where,
          m = new Map();
        for (let i = 0; i < w.length; i += 2) m.set(w[i], w[i + 1]);
        this[k] = { where: m, list: this[k].list };
      }
      this.scratch();
      return;
    }
    this.limbs = limbs;
    const n = limbs.length;
    let m = 0;
    for (const l of limbs) m += l.pts.length / 4 + LEAD;
    const F = (c) => new Float64Array(c),
      I = (c) => new Int32Array(c);
    const X = (this.X = F(m)),
      Y = (this.Y = F(m)),
      Z = (this.Z = F(m)),
      R = (this.R = F(m)),
      TX = (this.TX = F(m)),
      TY = (this.TY = F(m)),
      TZ = (this.TZ = F(m)),
      S = (this.S = F(m)),
      NX = (this.NX = F(m)),
      NY = (this.NY = F(m)),
      NZ = (this.NZ = F(m));
    this.own = I(m);
    this.first = I(n);
    this.last = I(n);
    this.parent = I(n).fill(-1);
    this.k = F(n);
    this.s0 = F(n);
    this.base = F(n);
    this.crotch = F(n * 6);
    this.wave = F(n);
    this.lumpy = F(n);
    this.length = F(n);
    this.lead = F(n);
    this.swollen = F(n);
    this.ends = F(n);
    this.bulk = F(n);
    let at = 0;
    for (let l = 0; l < n; l++) {
      for (let i = 0; i < LEAD; i++) this.own[at + i] = l;
      at += LEAD;
      const P = limbs[l].pts,
        c = P.length / 4;
      this.first[l] = at;
      this.last[l] = at + c - 1;
      for (let i = 0; i < c; i++) {
        const o = i * 4,
          q = at + i;
        X[q] = P[o];
        Y[q] = P[o + 1];
        Z[q] = P[o + 2];
        R[q] = P[o + 3];
        this.own[q] = l;
        S[q] = i ? S[q - 1] + Math.hypot(X[q] - X[q - 1], Y[q] - Y[q - 1], Z[q] - Z[q - 1]) : 0;
      }
      this.length[l] = S[at + c - 1];
      at += c;
      this.base[l] = limbs[l].pts[7];
      this.wave[l] = 1 / (2.1 * Math.max(0.02, this.base[l]));
      this.lumpy[l] = lump;
    }
    this.findParents();
    // Where a limb leaves another one its wood begins some way below, on the middle line of that one, as nothing, and grows there to a little less than that one's thickness (girth). So the two melt
    // gradually, the fork swells softly on all sides, and no cut end ever looks out, however flat the limb leaves. Places there have s = 0
    const line = (l, s) => {
      let i = this.first[l];
      while (S[i] < 0) i++;
      const z = this.last[l];
      while (i < z - 1 && S[i + 1] < s) i++;
      const u = (Math.min(s, S[z]) - S[i]) / (S[i + 1] - S[i] || 1);
      return [X, Y, Z].map((A) => A[i] + (A[i + 1] - A[i]) * u);
    };
    for (let l = 0; l < n; l++) {
      const p = this.parent[l];
      if (p < 0 || limbs[l].part === 'root') continue;
      const a = this.first[l],
        s0 = this.s0[l],
        q = line(p, s0),
        w = this.thick(p, s0) * 1.7,
        d = [X[a] - q[0], Y[a] - q[1], Z[a] - q[2]];
      for (let i = 1; i <= LEAD; i++) {
        const t = i / LEAD,
          c = line(p, s0 - w * t),
          k = a - i;
        X[k] = c[0] + d[0] * (1 - t);
        Y[k] = c[1] + d[1] * (1 - t);
        Z[k] = c[2] + d[2] * (1 - t);
        R[k] = R[a];
        S[k] = S[k + 1] - Math.hypot(X[k] - X[k + 1], Y[k] - Y[k + 1], Z[k] - Z[k + 1]);
      }
      this.first[l] = a - LEAD;
      this.lead[l] = -S[a - LEAD];
    }
    // ---- a collar where a limb leaves its parent; directions; a frame that does not spin along the limb, for the bark's picture
    for (let l = 0; l < n; l++) {
      const a = this.first[l],
        b = this.last[l],
        p = this.parent[l];
      for (let i = a; i <= b; i++) {
        const u = Math.max(a, i - 1),
          v = Math.min(b, i + 1);
        let x = 0,
          y = 0,
          z = 0;
        for (const [s, t] of [
          [u, i],
          [i, v],
        ])
          if (s !== t) {
            const q = (1 / ((S[t] - S[s]) ** 2 || 1e-9)) * (S[t] - S[s]);
            x += (X[t] - X[s]) * q;
            y += (Y[t] - Y[s]) * q;
            z += (Z[t] - Z[s]) * q;
          }
        const h = Math.hypot(x, y, z) || 1;
        TX[i] = x / h;
        TY[i] = y / h;
        TZ[i] = z / h;
      }
      let nx = Math.abs(TY[a]) < 0.9 ? 0 : 1,
        ny = nx ? 0 : 1,
        nz = 0;
      for (let i = a; i <= b; i++) {
        const d = nx * TX[i] + ny * TY[i] + nz * TZ[i];
        nx -= d * TX[i];
        ny -= d * TY[i];
        nz -= d * TZ[i];
        const h = Math.hypot(nx, ny, nz) || 1;
        nx /= h;
        ny /= h;
        nz /= h;
        NX[i] = nx;
        NY[i] = ny;
        NZ[i] = nz;
      }
      if (p < 0) continue;
      const r = this.base[l],
        q = this.spot(p, this.s0[l]),
        root = limbs[l].part === 'root';
      this.k[l] = Math.max(0.003, Math.min(r * (root ? 1.5 : 1.35), q.r * (root ? 1.2 : r < 0.009 ? 0.5 : 0.85)));
      if (!root) {
        for (let i = a; i <= b && S[i] < q.r * 1.1; i++) R[i] = Math.min(R[i], q.r * (r < 0.009 ? 0.88 : 0.78));
        this.bulk[l] = q.r;
        this.swollen[l] = clamp((q.r * 0.78) / r - 1, 0, 0.26);
        this.ends[l] = q.r + r * 4;
      }
      const c = this.spot(l, q.r * 1.2 + r * 2),
        bx = c.tx + q.tx,
        by = c.ty + q.ty,
        bz = c.tz + q.tz,
        h = Math.hypot(bx, by, bz) || 1,
        o = l * 6,
        C = this.crotch;
      C[o] = q.x;
      C[o + 1] = q.y;
      C[o + 2] = q.z;
      C[o + 3] = bx / h;
      C[o + 4] = by / h;
      C[o + 5] = bz / h;
      if (root) C[o + 3] = C[o + 4] = C[o + 5] = 0; // no ridge between roots
    }
    // ---- the holes and scars: an oval on the skin, how deep, a raised rim
    this.marks = marks.map((q) => {
      const m = { ...q };
      m.bx = m.ny * m.tz - m.nz * m.ty;
      m.by = m.nz * m.tx - m.nx * m.tz;
      m.bz = m.nx * m.ty - m.ny * m.tx;
      m.far2 = (Math.max(m.r, m.tall) * 1.75 + (m.kind === 'hole' ? m.deep : 0.05)) ** 2;
      return m;
    });
    this.marked = new Uint8Array(n);
    for (const q of marks) this.marked[q.limb] = 1;
    this.makeGrid();
    this.scratch();
  }
  scratch() {
    // what the last look found, and room for the next
    const I = (c) => new Int32Array(c),
      F = (c) => new Float64Array(c);
    this.gx = this.gy = this.gz = 0;
    this.ex = this.ey = this.ez = 0;
    this.d = 0;
    this.limb = -1;
    this.s = 0;
    this.r = 0;
    this.n = 0;
    this.ol = -1;
    this.oi = 0;
    this.ou = 0;
    this.od = 0;
    this.aL = I(ROOM);
    this.aD = F(ROOM);
    this.aX = F(ROOM);
    this.aY = F(ROOM);
    this.aZ = F(ROOM);
    this.aS = F(ROOM);
    this.aR = F(ROOM);
    const n = this.limbs.length;
    this.seen = I(n);
    this.hits = I(n);
    this.stamp = 0;
    this.bd = F(n);
    this.bs = F(n);
    this.bi = I(n);
    this.ci = this.cj = this.ck = 1e9;
    this.ca = this.cb = 0;
    this.O = this.contact();
    this.Q = this.contact();
  }
  save() {
    const o = {};
    for (const k of [
      'X',
      'Y',
      'Z',
      'R',
      'TX',
      'TY',
      'TZ',
      'S',
      'NX',
      'NY',
      'NZ',
      'own',
      'first',
      'last',
      'parent',
      'k',
      's0',
      'base',
      'crotch',
      'wave',
      'lumpy',
      'length',
      'lead',
      'swollen',
      'ends',
      'bulk',
      'marks',
      'marked',
    ])
      o[k] = this[k];
    for (const k of ['fine', 'mid', 'wide']) {
      const w = new Float64Array(this[k].where.size * 2);
      let i = 0;
      for (const [a, b] of this[k].where) {
        w[i++] = a;
        w[i++] = b;
      }
      o[k] = { where: w, list: this[k].list };
    }
    return o;
  }
  contact() {
    return { x: 0.5, y: 0.5, z: 0.5, nx: 0, ny: 1, nz: 0.5, limb: 0, s: 0.5, r: 0.5, d: 0.5 };
  }
  // a limb list without parents: the thicker limb whose wood holds the first point
  findParents() {
    const L = this.limbs;
    let need = [];
    for (let l = 0; l < L.length; l++)
      if (L[l].parent != null || (L[l].kind === 'trunk' && L[l].parent === null)) {
        this.parent[l] = L[l].parent ?? -1;
        this.s0[l] = L[l].s0 || 0;
      } else need.push(l);
    for (const l of need) {
      const a = this.first[l],
        x = this.X[a],
        y = this.Y[a],
        z = this.Z[a],
        r = this.R[a];
      let best = 0.08;
      for (let p = 0; p < L.length; p++) {
        if (p === l || this.base[p] < this.base[l] * 0.9) continue;
        for (let i = this.first[p]; i < this.last[p]; i++) {
          const ux = this.X[i + 1] - this.X[i],
            uy = this.Y[i + 1] - this.Y[i],
            uz = this.Z[i + 1] - this.Z[i],
            t = clamp(
              ((x - this.X[i]) * ux + (y - this.Y[i]) * uy + (z - this.Z[i]) * uz) / (ux * ux + uy * uy + uz * uz || 1),
              0,
              1,
            ),
            d = Math.hypot(x - this.X[i] - ux * t, y - this.Y[i] - uy * t, z - this.Z[i] - uz * t) - this.R[i] * 1.1;
          if (d < best && this.R[i] > r * 0.8) {
            best = d;
            this.parent[l] = p;
            this.s0[l] = this.S[i] + (this.S[i + 1] - this.S[i]) * t;
          }
        }
      }
    }
    for (const l of need) {
      let p = this.parent[l],
        c = 0;
      while (p >= 0 && c++ < 64) {
        if (p === l) {
          this.parent[l] = -1;
          break;
        }
        p = this.parent[p];
      }
    } // no rings
  }
  // how thick the line of limb l is s metres along
  thick(l, s) {
    let i = this.first[l];
    const b = this.last[l];
    while (i < b - 1 && this.S[i + 1] < s) i++;
    const u = clamp((s - this.S[i]) / (this.S[i + 1] - this.S[i] || 1), 0, 1);
    return this.R[i] + (this.R[i + 1] - this.R[i]) * u;
  }
  // how thick limb l really is s metres along, where its line says r: it has a collar where it leaves its parent, and below that, inside the parent, it grows from nothing. this.dg: how fast that changes
  girth(l, s, r) {
    this.dg = 0;
    if (s >= this.ends[l]) return r;
    if (s < 0) {
      const g = this.lead[l],
        t = s > -g ? 1 + s / g : 0,
        c = r * (1 + this.swollen[l]);
      this.dg = (c * 0.95 * 6 * t * (1 - t)) / g;
      return c * (0.05 + 0.95 * t * t * (3 - 2 * t));
    }
    const A = this.swollen[l],
      x = (s - this.bulk[l]) / (this.ends[l] - this.bulk[l]),
      q = x > 0 ? 1 - x : 1,
      c = 1 + A * q * q * q;
    if (x > 0) this.dg = ((-3 * A * q * q) / (this.ends[l] - this.bulk[l])) * r;
    return r * c;
  }
  // the middle of a limb s metres along: { x, y, z, r, tx, ty, tz }   (makes an object: not for the questions)
  spot(l, s) {
    let i = this.first[l];
    const b = this.last[l];
    while (i < b - 1 && this.S[i + 1] < s) i++;
    const u = clamp((s - this.S[i]) / (this.S[i + 1] - this.S[i] || 1), 0, 1),
      f = (A) => A[i] + (A[i + 1] - A[i]) * u,
      x = f(this.TX),
      y = f(this.TY),
      z = f(this.TZ),
      h = Math.hypot(x, y, z) || 1;
    return {
      x: f(this.X),
      y: f(this.Y),
      z: f(this.Z),
      r: this.girth(l, s, f(this.R)),
      tx: x / h,
      ty: y / h,
      tz: z / h,
      i,
      u,
    };
  }
  spot(l, s) {
    let i = this.first[l];
    const b = this.last[l];
    while (i < b - 1 && this.S[i + 1] < s) i++;
    const u = clamp((s - this.S[i]) / (this.S[i + 1] - this.S[i] || 1), 0, 1),
      f = (A) => A[i] + (A[i + 1] - A[i]) * u,
      x = f(this.TX),
      y = f(this.TY),
      z = f(this.TZ),
      h = Math.hypot(x, y, z) || 1;
    return { x: f(this.X), y: f(this.Y), z: f(this.Z), r: f(this.R), tx: x / h, ty: y / h, tz: z / h, i, u };
  }

  makeGrid() {
    const { X, Y, Z, R, own, k, parent, s0, S } = this,
      n = this.limbs.length,
      m = X.length,
      melt = new Float64Array(m),
      f = Math.floor;
    // how far outside its own skin a piece still matters: the width of the joints on it
    for (let l = 0; l < n; l++) {
      const p = parent[l];
      if (p < 0) continue;
      const w = k[l],
        q = this.spot(p, s0[l]),
        far = q.r * 2.5 + w * 4;
      for (let i = this.first[p]; i <= this.last[p]; i++)
        if (Math.abs(S[i] - s0[l]) < far) melt[i] = Math.max(melt[i], w);
      for (let i = this.first[l]; i <= this.last[l]; i++) if (S[i] < far) melt[i] = Math.max(melt[i], w);
    }
    const lay = (size, margin) => {
      const cells = new Map(),
        half = size * 0.8661;
      for (let i = 0; i < m - 1; i++) {
        if (own[i] !== own[i + 1] || i < this.first[own[i]]) continue;
        const r =
            Math.max(R[i], R[i + 1]) * (S[i] < this.ends[own[i]] ? 1.07 + this.swollen[own[i]] : 1.07) + margin(i),
          x0 = f((Math.min(X[i], X[i + 1]) - r) / size),
          x1 = f((Math.max(X[i], X[i + 1]) + r) / size),
          y0 = f((Math.min(Y[i], Y[i + 1]) - r) / size),
          y1 = f((Math.max(Y[i], Y[i + 1]) + r) / size),
          z0 = f((Math.min(Z[i], Z[i + 1]) - r) / size),
          z1 = f((Math.max(Z[i], Z[i + 1]) + r) / size);
        const ux = X[i + 1] - X[i],
          uy = Y[i + 1] - Y[i],
          uz = Z[i + 1] - Z[i],
          q = ux * ux + uy * uy + uz * uz || 1e-9,
          lim = (r + half) * (r + half);
        for (let a = x0; a <= x1; a++)
          for (let b = y0; b <= y1; b++)
            for (let c = z0; c <= z1; c++) {
              const x = (a + 0.5) * size - X[i],
                y = (b + 0.5) * size - Y[i],
                z = (c + 0.5) * size - Z[i],
                t = clamp((x * ux + y * uy + z * uz) / q, 0, 1),
                dx = x - ux * t,
                dy = y - uy * t,
                dz = z - uz * t;
              if (dx * dx + dy * dy + dz * dz > lim) continue;
              const h = key(a, b, c),
                e = cells.get(h);
              if (e) e.push(i);
              else cells.set(h, [i]);
            }
      }
      let total = 0;
      for (const e of cells.values()) total += e.length;
      const list = new Int32Array(total),
        where = new Map();
      let o = 0;
      for (const [h, e] of cells) {
        where.set(h, o * 4096 + e.length);
        for (let j = 0; j < e.length; j++) list[o++] = e[j];
      }
      return { where, list };
    };
    this.fine = lay(FINE, (i) => 0.025 + Math.max(melt[i], melt[i + 1]) * 1.05);
    this.mid = lay(MID, () => ROUND);
    this.wide = lay(WIDE, () => REACH);
  }

  // ---- the field
  field(x, y, z) {
    const i = Math.floor(x / FINE),
      j = Math.floor(y / FINE),
      k = Math.floor(z / FINE);
    if (i !== this.ci || j !== this.cj || k !== this.ck) {
      this.ci = i;
      this.cj = j;
      this.ck = k;
      const e = this.fine.where.get(key(i, j, k));
      if (e === undefined) this.ca = this.cb = 0;
      else {
        const c = e % 4096;
        this.ca = (e - c) / 4096;
        this.cb = this.ca + c;
      }
    }
    const { X, Y, Z, R, TX, TY, TZ, S, own, first, last, parent, ends, aL, aD, aX, aY, aZ, aS, aR } = this,
      list = this.fine.list;
    let n = 0,
      best = -1,
      bd = 1e9;
    for (let q = this.ca; q < this.cb; q++) {
      const a = list[q],
        b = a + 1,
        wx = x - X[a],
        wy = y - Y[a],
        wz = z - Z[a],
        vx = x - X[b],
        vy = y - Y[b],
        vz = z - Z[b],
        l = own[a],
        f0 = wx * TX[a] + wy * TY[a] + wz * TZ[a],
        f1 = vx * TX[b] + vy * TY[b] + vz * TZ[b];
      let u;
      if (f0 < 0) {
        if (a !== first[l] || parent[l] >= 0) continue;
        u = 0;
      } else if (f1 > 0) {
        if (b !== last[l]) continue;
        u = 1;
      } else u = f0 / (f0 - f1 || 1e-12);
      const ex = X[b] - X[a],
        ey = Y[b] - Y[a],
        ez = Z[b] - Z[a];
      if (u > 0 && u < 1) {
        const tx = TX[a] + (TX[b] - TX[a]) * u,
          ty = TY[a] + (TY[b] - TY[a]) * u,
          tz = TZ[a] + (TZ[b] - TZ[a]) * u,
          g = (wx - ex * u) * tx + (wy - ey * u) * ty + (wz - ez * u) * tz;
        u += g / (ex * tx + ey * ty + ez * tz);
        u = u < 0 ? 0 : u > 1 ? 1 : u;
      }
      let dx = wx - ex * u,
        dy = wy - ey * u,
        dz = wz - ez * u;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz),
        s = S[a] + (S[b] - S[a]) * u;
      const thick = R[a] + (R[b] - R[a]) * u;
      let r = thick;
      const h = d > 1e-9 ? 1 / d : 0;
      dx *= h;
      dy *= h;
      dz *= h;
      if (s < ends[l]) {
        r = this.girth(l, s, r);
        const g = this.dg / (S[b] - S[a]);
        dx -= ex * g;
        dy -= ey * g;
        dz -= ez * g;
      }
      let D = d - r;
      if (n === ROOM) continue;
      const A = this.lumpy[l] * (r < 0.015 ? 0 : r < 0.05 ? ((r - 0.015) / 0.035) * r : r < 0.3 ? r : 0.3);
      if (A > 0 && D < 0.5) {
        // uneven, as wood is: broad swells, in all directions
        const w = this.wave[l],
          p1 = x * w + l,
          p2 = y * w * 0.62 + l * 1.7,
          p3 = z * w + l * 0.6,
          s1 = Math.sin(p1),
          c1 = Math.cos(p1),
          s2 = Math.sin(p2),
          c2 = Math.cos(p2),
          s3 = Math.sin(p3),
          c3 = Math.cos(p3);
        D -= A * (s1 * c2 * 0.6 + s3 * s2 * 0.6);
        dx -= A * w * 0.6 * c1 * c2;
        dy -= A * w * 0.62 * 0.6 * (-s1 * s2 + s3 * c2);
        dz -= A * w * 0.6 * c3 * s2;
      }
      if (n && aL[n - 1] === l) {
        if (D >= aD[n - 1]) continue;
        n--;
      } // the same limb, another bend of it
      aL[n] = l;
      aD[n] = D;
      aX[n] = dx;
      aY[n] = dy;
      aZ[n] = dz;
      aS[n] = s < 0 ? 0 : s;
      aR[n] = r > thick ? r : thick;
      n++;
    }
    this.n = n;
    if (!n) {
      this.limb = -1;
      this.gx = this.gy = this.gz = 0;
      return (this.d = 1e9);
    }
    for (let q = 0; q < n; q++)
      if (aD[q] < bd) {
        bd = aD[q];
        best = q;
      }
    let D = bd,
      gx = aX[best],
      gy = aY[best],
      gz = aZ[best],
      sum = 0,
      most = 0,
      sx = 0,
      sy = 0,
      sz = 0;
    if (n > 1)
      for (let p = 0; p < n; p++)
        for (let q = p + 1; q < n; q++) {
          const l = aL[p],
            m = aL[q];
          let k;
          if (parent[l] === m) k = this.k[l];
          else if (parent[m] === l) k = this.k[m];
          else if (parent[l] === parent[m] && parent[l] >= 0) {
            k = Math.min(this.k[l], this.k[m]);
            if (Math.abs(this.s0[l] - this.s0[m]) > (this.base[l] + this.base[m]) * 2.2) k = TOUCH;
          } else k = TOUCH;
          const e = aD[p] - aD[q],
            ae = e < 0 ? -e : e;
          if (ae >= k) continue;
          const low = e < 0 ? aD[p] : aD[q],
            rest = 1 - (low - bd) / k;
          if (rest <= 0) continue;
          const h = 1 - ae / k,
            w = rest * rest,
            t = w * h * 0.5 * (e < 0 ? 1 : -1),
            ux = aX[p] - aX[q],
            uy = aY[p] - aY[q],
            uz = aZ[p] - aZ[q]; // t > 0: p is the nearer one
          const m4 = w * h * h * k * 0.25;
          sum += m4;
          if (m4 > most) most = m4;
          sx -= t * ux;
          sy -= t * uy;
          sz -= t * uz;
          const c = parent[l] === m ? l : parent[m] === l ? m : -1;
          if (c < 0 || this.base[c] < 0.012) continue; // the ridge in the crotch
          const C = this.crotch,
            o = c * 6,
            jx = x - C[o],
            jy = y - C[o + 1],
            jz = z - C[o + 2],
            jl = Math.sqrt(jx * jx + jy * jy + jz * jz) || 1,
            up = ((jx * C[o + 3] + jy * C[o + 4] + jz * C[o + 5]) / jl - 0.35) / 0.5;
          if (up <= 0) continue;
          const sg = k * 0.24,
            v = e / sg;
          if (v > 3 || v < -3) continue;
          const a = this.base[c] * 0.1 * (up > 1 ? 1 : up) * w * Math.exp(-v * v),
            b = (2 * a * v) / sg;
          D -= a;
          gx += b * ux;
          gy += b * uy;
          gz += b * uz;
        }
    if (sum > 0) {
      const top = most * 1.3,
        f = sum > top ? top / sum : 1;
      D -= sum * f;
      gx += sx * f;
      gy += sy * f;
      gz += sz * f;
    } // where many meet they do not all add up
    if (this.marked[aL[best]])
      for (let q = 0; q < this.marks.length; q++) {
        const M = this.marks[q],
          mx = x - M.x,
          my = y - M.y,
          mz = z - M.z;
        if (mx * mx + my * my + mz * mz > M.far2) continue;
        const a = (mx * M.tx + my * M.ty + mz * M.tz) / M.tall,
          b = (mx * M.bx + my * M.by + mz * M.bz) / M.r,
          c = Math.sqrt(a * a + b * b) / ragged(M, a, b);
        if (c > 1.7) continue;
        let dent = 0,
          sl = 0;
        if (c < 1) {
          const e = 1 - c * c;
          dent = M.deep * e * e * (3 - 2 * e);
          sl = M.deep * (6 * e - 6 * e * e) * -2 * c;
        }
        const rim = M.kind === 'hole' ? 0.022 : 0.016,
          v = (c - 1.18) / 0.22;
        if (v < 3 && v > -3) {
          const e = rim * Math.exp(-v * v);
          dent -= e;
          sl += (e * 2 * v) / 0.22;
        }
        D += dent;
        if (c > 1e-6) {
          const ka = (sl * a) / c / M.tall,
            kb = (sl * b) / c / M.r;
          gx += ka * M.tx + kb * M.bx;
          gy += ka * M.ty + kb * M.by;
          gz += ka * M.tz + kb * M.bz;
        }
      }
    this.gx = gx;
    this.gy = gy;
    this.gz = gz;
    this.limb = aL[best];
    this.s = aS[best];
    this.r = aR[best];
    return (this.d = D);
  }
  // how far limb l alone stands out there from its plain round, r thick; ex, ey, ez: how that changes (the same swells as in field)
  swell(l, x, y, z, r) {
    const A = this.lumpy[l] * (r < 0.015 ? 0 : r < 0.05 ? ((r - 0.015) / 0.035) * r : r < 0.3 ? r : 0.3);
    if (!(A > 0)) {
      this.ex = this.ey = this.ez = 0;
      return 0;
    }
    const w = this.wave[l],
      p1 = x * w + l,
      p2 = y * w * 0.62 + l * 1.7,
      p3 = z * w + l * 0.6,
      s1 = Math.sin(p1),
      c1 = Math.cos(p1),
      s2 = Math.sin(p2),
      c2 = Math.cos(p2),
      s3 = Math.sin(p3),
      c3 = Math.cos(p3);
    this.ex = A * w * 0.6 * c1 * c2;
    this.ey = A * w * 0.372 * (-s1 * s2 + s3 * c2);
    this.ez = A * w * 0.6 * c3 * s2;
    return A * (s1 * c2 * 0.6 + s3 * s2 * 0.6);
  }
  // from x, y, z down onto the skin; the answer in o. false when it does not get there
  settle(x, y, z, o, tries = 8, near = 2e-5) {
    for (let t = 0; t < tries; t++) {
      const D = this.field(x, y, z);
      if (this.limb < 0) return false;
      const g = this.gx * this.gx + this.gy * this.gy + this.gz * this.gz;
      if ((D < near && D > -near) || t === tries - 1) {
        if (D > 1e-3 || D < -1e-3) return false;
        const h = 1 / Math.sqrt(g || 1);
        o.x = x;
        o.y = y;
        o.z = z;
        o.nx = this.gx * h;
        o.ny = this.gy * h;
        o.nz = this.gz * h;
        o.limb = this.limb;
        o.s = this.s;
        o.r = this.r;
        return true;
      }
      if (g < 1e-8) {
        x += 1e-4;
        continue;
      }
      const f = D / (g < 0.25 ? 0.25 : g);
      x -= f * this.gx;
      y -= f * this.gy;
      z -= f * this.gz;
    }
    return false;
  }
  project(p, o) {
    let x = p.x,
      y = p.y,
      z = p.z;
    const D = this.field(x, y, z);
    // the fine lists only know what is within 2 cm of them: from farther off the nearest of ALL limbs is asked for, and its skin is where the looking begins
    if (this.limb < 0 || D > SURE) {
      if (!this.coarse(x, y, z)) return null;
      this.onto(x, y, z);
      x = this.ox;
      y = this.oy;
      z = this.oz;
    }
    if (!this.settle(x, y, z, o, 14)) return null;
    const dx = p.x - o.x,
      dy = p.y - o.y,
      dz = p.z - o.z,
      d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > REACH) return null;
    o.d = dx * o.nx + dy * o.ny + dz * o.nz < 0 ? -d : d;
    return o;
  }
  // from x, y, z to just over the plain round of the limb coarse() has found: ox, oy, oz
  onto(x, y, z) {
    const i = this.oi,
      u = this.ou,
      cx = this.X[i] + (this.X[i + 1] - this.X[i]) * u,
      cy = this.Y[i] + (this.Y[i + 1] - this.Y[i]) * u,
      cz = this.Z[i] + (this.Z[i + 1] - this.Z[i]) * u,
      r = this.R[i] + (this.R[i + 1] - this.R[i]) * u,
      f = (r + 0.004) / (this.od || 1);
    this.ox = cx + (x - cx) * f;
    this.oy = cy + (y - cy) * f;
    this.oz = cz + (z - cz) * f;
  }
  // the limb whose skin is nearest, by the lists of what is round about (first the one for 13 cm, then the one for half a metre): limb, piece, place on it, distance to its middle in ol, oi, ou, od
  coarse(x, y, z) {
    return this.among(this.mid, MID, ROUND, x, y, z) || this.among(this.wide, WIDE, REACH + 0.02, x, y, z);
  }
  among(G, size, reach, x, y, z) {
    this.ol = -1;
    const e = G.where.get(key(Math.floor(x / size), Math.floor(y / size), Math.floor(z / size)));
    if (e === undefined) return false;
    const c = e % 4096,
      a0 = (e - c) / 4096,
      { X, Y, Z, R, own } = this,
      list = G.list;
    let bd = reach;
    for (let q = a0; q < a0 + c; q++) {
      const i = list[q],
        wx = x - X[i],
        wy = y - Y[i],
        wz = z - Z[i],
        ux = X[i + 1] - X[i],
        uy = Y[i + 1] - Y[i],
        uz = Z[i + 1] - Z[i];
      let t = (wx * ux + wy * uy + wz * uz) / (ux * ux + uy * uy + uz * uz);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = wx - ux * t,
        dy = wy - uy * t,
        dz = wz - uz * t,
        r = R[i] + (R[i + 1] - R[i]) * t,
        l = bd + r,
        d2 = dx * dx + dy * dy + dz * dz;
      if (l < 0 || d2 >= l * l) continue;
      const d = Math.sqrt(d2);
      bd = d - r;
      this.ol = own[i];
      this.oi = i;
      this.ou = t;
      this.od = d;
    }
    return this.ol >= 0;
  }
  walk(o, dir, step) {
    const x0 = o.x,
      y0 = o.y,
      z0 = o.z,
      Q = this.Q;
    let left = step,
      gone = 0;
    for (let g = 0; left > 1e-5 && g < 40; g++) {
      let h = Math.min(left, 0.008 + o.r * 0.4),
        q = dir.x * o.nx + dir.y * o.ny + dir.z * o.nz,
        dx = dir.x - q * o.nx,
        dy = dir.y - q * o.ny,
        dz = dir.z - q * o.nz,
        l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l < 1e-6) break;
      dx /= l;
      dy /= l;
      dz /= l;
      let ok = false;
      for (let t = 0; t < 5; t++) {
        let m = 2 * h;
        if (this.settle(o.x + dx * h, o.y + dy * h, o.z + dz * h, Q)) {
          const mx = Q.x - o.x,
            my = Q.y - o.y,
            mz = Q.z - o.z;
          m = Math.sqrt(mx * mx + my * my + mz * mz);
          if (m <= left) {
            ok = true;
            gone += m;
            h = m > h * 0.2 ? m : h * 0.2;
            break;
          }
        }
        h *= m > 1.9 * h ? 0.5 : (h / m) * 0.98;
      }
      if (!ok) {
        dir.x = dx;
        dir.y = dy;
        dir.z = dz;
        break;
      }
      // the direction turns as the skin turned: the smallest turn that takes the old way out to the new one
      const ax = o.ny * Q.nz - o.nz * Q.ny,
        ay = o.nz * Q.nx - o.nx * Q.nz,
        az = o.nx * Q.ny - o.ny * Q.nx,
        c = o.nx * Q.nx + o.ny * Q.ny + o.nz * Q.nz,
        k = c > -0.99 ? 1 / (1 + c) : 0,
        ad = (ax * dx + ay * dy + az * dz) * k;
      dir.x = dx * c + (ay * dz - az * dy) + ax * ad;
      dir.y = dy * c + (az * dx - ax * dz) + ay * ad;
      dir.z = dz * c + (ax * dy - ay * dx) + az * ad;
      q = dir.x * Q.nx + dir.y * Q.ny + dir.z * Q.nz;
      dir.x -= q * Q.nx;
      dir.y -= q * Q.ny;
      dir.z -= q * Q.nz;
      l = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z) || 1;
      dir.x /= l;
      dir.y /= l;
      dir.z /= l;
      o.x = Q.x;
      o.y = Q.y;
      o.z = Q.z;
      o.nx = Q.nx;
      o.ny = Q.ny;
      o.nz = Q.nz;
      o.limb = Q.limb;
      o.s = Q.s;
      o.r = Q.r;
      left -= h;
    }
    o.d = 0;
    return gone;
  }
  ray(p, q, o) {
    const dx = q.x - p.x,
      dy = q.y - p.y,
      dz = q.z - p.z,
      L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(L > 0)) return null;
    const ux = dx / L,
      uy = dy / L,
      uz = dz / L;
    let t = 0;
    for (let g = 0; g < 400 && t <= L; g++) {
      const x = p.x + ux * t,
        y = p.y + uy * t,
        z = p.z + uz * t,
        D = this.field(x, y, z);
      if (this.limb >= 0 && D < 4e-4) {
        if (!this.settle(x, y, z, o)) {
          t += 0.002;
          continue;
        }
        o.d = t;
        return o;
      }
      if (this.limb >= 0 && D < 0.05) {
        const g2 = Math.sqrt(this.gx * this.gx + this.gy * this.gy + this.gz * this.gz);
        t += Math.max(3e-4, (D / (g2 > 1 ? g2 : 1)) * 0.95);
        continue;
      }
      // nothing close: to the end of this fine cell (its list is blind beyond that), of the wide one when that is empty too; where the list has limbs but none that faces us, as far as the nearest allows
      if (this.limb < 0 && this.cb > this.ca && this.coarse(x, y, z)) {
        const i = this.oi,
          r = this.R[i] + (this.R[i + 1] - this.R[i]) * this.ou;
        t += Math.max(0.005, (this.od - r * 1.06) * 0.95 - 0.012);
        continue;
      }
      const size =
          this.cb === this.ca &&
          this.wide.where.get(key(Math.floor(x / WIDE), Math.floor(y / WIDE), Math.floor(z / WIDE))) === undefined
            ? WIDE
            : FINE,
        fx =
          ux > 1e-9
            ? ((Math.floor(x / size) + 1) * size - x) / ux
            : ux < -1e-9
              ? (Math.floor(x / size) * size - x) / ux
              : 1e9,
        fy =
          uy > 1e-9
            ? ((Math.floor(y / size) + 1) * size - y) / uy
            : uy < -1e-9
              ? (Math.floor(y / size) * size - y) / uy
              : 1e9,
        fz =
          uz > 1e-9
            ? ((Math.floor(z / size) + 1) * size - z) / uz
            : uz < -1e-9
              ? (Math.floor(z / size) * size - z) / uz
              : 1e9,
        out = Math.min(fx, fy, fz) + 1e-5;
      t += this.limb >= 0 ? Math.min(D * 0.9, out) : out;
    }
    return null;
  }
  near(p, reach, fn, thick = 0) {
    const x = p.x,
      y = p.y,
      z = p.z,
      { X, Y, Z, R, S, own, seen, bd, bi, bs } = this,
      t = ++this.stamp,
      list = this.wide.list,
      f = Math.floor,
      hit = this.hits,
      e0 = Math.max(0, reach - REACH * 0.98);
    let n = 0;
    for (let i = f((x - e0) / WIDE); i <= f((x + e0) / WIDE); i++)
      for (let j = f((y - e0) / WIDE); j <= f((y + e0) / WIDE); j++)
        for (let k = f((z - e0) / WIDE); k <= f((z + e0) / WIDE); k++) {
          const e = this.wide.where.get(key(i, j, k));
          if (e === undefined) continue;
          const c = e % 4096,
            a0 = (e - c) / 4096;
          for (let q = a0; q < a0 + c; q++) {
            const a = list[q];
            if (R[a] < thick || S[a] < 0) continue;
            const wx = x - X[a],
              wy = y - Y[a],
              wz = z - Z[a],
              ux = X[a + 1] - X[a],
              uy = Y[a + 1] - Y[a],
              uz = Z[a + 1] - Z[a];
            let u = (wx * ux + wy * uy + wz * uz) / (ux * ux + uy * uy + uz * uz);
            u = u < 0 ? 0 : u > 1 ? 1 : u;
            const ex = wx - ux * u,
              ey = wy - uy * u,
              ez = wz - uz * u,
              r = R[a] + (R[a + 1] - R[a]) * u,
              d2 = ex * ex + ey * ey + ez * ez,
              lim = reach + r;
            if (d2 > lim * lim) continue;
            const d = Math.sqrt(d2) - r,
              l = own[a];
            if (seen[l] !== t) {
              seen[l] = t;
              hit[n++] = l;
              bd[l] = 1e9;
            }
            if (d < bd[l]) {
              bd[l] = d;
              bi[l] = a;
              bs[l] = u;
            }
          }
        }
    const o = this.O;
    let told = 0;
    for (let q = 0; q < n; q++) {
      const l = hit[q];
      if (this.reachable(l, bi[l], bs[l], x, y, z, o) && o.d <= reach && o.r >= thick * 0.9) {
        told++;
        fn(l, o);
      }
    }
    return told;
  }
  // the place of limb l nearest to x, y, z that is really skin: where that lies inside another limb (a fork, a crossing), the next one along the limb that does not. false: there is none near
  reachable(l, i, u, x, y, z, o) {
    const { X, Y, Z, R, S } = this;
    let s = S[i] + (S[i + 1] - S[i]) * u,
      way = s < this.ends[l] || (this.parent[l] >= 0 && s < this.length[l] * 0.5) ? 1 : -1,
      step = Math.max(0.012, this.bulk[l] * 0.35);
    for (let g = 0; g < 9; g++) {
      const cx = X[i] + (X[i + 1] - X[i]) * u,
        cy = Y[i] + (Y[i + 1] - Y[i]) * u,
        cz = Z[i] + (Z[i + 1] - Z[i]) * u,
        dx = x - cx,
        dy = y - cy,
        dz = z - cz,
        d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1,
        r = this.girth(l, s, R[i] + (R[i + 1] - R[i]) * u);
      if (this.settle(cx + (dx / d) * r, cy + (dy / d) * r, cz + (dz / d) * r, o, 6) && o.limb === l) {
        const ex = x - o.x,
          ey = y - o.y,
          ez = z - o.z,
          e = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (e < d - r + 0.02 + r * 0.3) {
          o.d = ex * o.nx + ey * o.ny + ez * o.nz < 0 ? -e : e;
          return true;
        }
      }
      s += way * step;
      step *= 1.35;
      if (s < 0 || s > this.length[l]) return false;
      while (i < this.last[l] - 1 && S[i + 1] < s) i++;
      while (i > this.first[l] && S[i] > s) i--;
      u = (s - S[i]) / (S[i + 1] - S[i] || 1);
    }
    return false;
  }
}
