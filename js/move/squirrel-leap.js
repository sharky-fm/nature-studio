// Where a leap goes: of all the limbs, the trunks and the ground within reach the one that fits the stick and the speed, that the eye would choose and on which he can run on; and the
// arc there, an honest one under 9.81 m/s2. No DOM, no state of its own but scratch.
//
//   const L = new Leaps(skin);  const a = L.choose(q, out)      q: what is asked (Ask below). → out { ok, x, y, z, nx, ny, nz, limb, s, r, run, T, vx, vy, vz, cost } or null
//                                                               run: how he goes on along the limb there: 1 out, -1 in (0: no limb)
//   L.solve(from, n, to, speed)      → true and L.arc { T, vx, vy, vz, up (how fast he arrives) }: the shortest arc from the place `from` (way out n) to the contact `to`, free of wood
// How far (fox squirrels, Hunt et al. 2021: gaps of 0.5 to 1.5 m and more at 3 to 7 m/s): 0.3 to 2.5 m, more when the landing lies lower.
// He looks three times: the way the stick points; when there is nothing, all round that and lower down; and last along the limb he is on.
import { RUN } from './squirrel-tune.js';
import { GROUND, TRUNK, V, set, unit, flat, clamp, smooth } from './squirrel-skin.js';

export const LEAP = {
  g: 9.81,
  most: 6.7,
  reach: [2.1, 2.7],
  like: [0.75, 1.35],
  rise: 1.15,
  body: 0.036,
  wide: 1.1,
  room: 2.2,
  slim: 0.0105,
}; // m/s2; fastest take-off; farthest level gap (tap, held); the gap he likes (more with speed); highest; half his thickness; rad: how far beside the stick; m he wants to run on after landing; twigs thinner than this he flies through
const Q = V(),
  E = V(),
  A = { ...V(), k: 0.5, r: 0.5, cx: 0.5, cy: 0.5, cz: 0.5 },
  N = V(),
  P = V(),
  STEPS = [0.45, 0.9, 1.4, 2.0, 2.6],
  ALONG = [0, -0.4, 0.4, -0.9, 0.9, -1.6, 1.6],
  LONGER = [1, 1.14, 1.3, 1.5, 1.75, 2.05],
  KEEP = 12;
const place = () => ({
  x: 0.5,
  y: 0.5,
  z: 0.5,
  nx: 0.5,
  ny: 0.5,
  nz: 0.5,
  limb: 0,
  s: 0.5,
  r: 0.5,
  d: 0.5,
  run: 0,
  cost: 0.5,
  T: 0.5,
  vx: 0.5,
  vy: 0.5,
  vz: 0.5,
  up: 0.5,
});
export const copyPlace = (o, a) => {
  o.x = a.x;
  o.y = a.y;
  o.z = a.z;
  o.nx = a.nx;
  o.ny = a.ny;
  o.nz = a.nz;
  o.limb = a.limb;
  o.s = a.s;
  o.r = a.r;
  return o;
};

export class Leaps {
  constructor(skin) {
    this.S = skin;
    this.list = Array.from({ length: KEEP }, place);
    this.n = 0;
    this.o = skin.contact();
    this.f = { ...skin.contact(), run: 0 };
    this.arc = { T: 0.5, vx: 0.5, vy: 0.5, vz: 0.5, up: 0.5 };
    this.q = null;
    this.wide = LEAP.wide;
    this.hear = (l, o) => this.wood(l, o);
    this.asked = new Int32Array(skin.limbs.length);
    this.turn = 0;
  }
  // q: { c: the contact he stands on, n, way: unit vector he wants to go (in space), speed, far: held, eye: the view or null, wall: he is on a trunk, open: at a tip and Jump held: rather far out into the open than back }
  choose(q, out) {
    const { S } = this,
      { c, n, way } = q;
    this.q = q;
    set(P, c.x + n.x * 0.03, c.y + n.y * 0.03, c.z + n.z * 0.03);
    if (this.look(q, out, q.far)) return out;
    if (q.far && this.look(q, out, false)) return out;
    if (q.wall) return null; // on a trunk: a bound on it (squirrel-air.js) is better than any odd branch
    // nothing there: all round it and lower down, as far as he can fall without thinking
    this.begin(q, 2.1, q.far);
    for (let k = 0; k < 4; k++) {
      const d = 0.5 + 0.35 * k;
      set(Q, P.x + way.x * d, P.y - 0.2 - 0.85 * k, P.z + way.z * d);
      S.wood.near(Q, 1.15, this.hear, 0.0064);
    }
    if (this.best(out)) return out;
    return q.open ? null : this.own(q, out);
  }
  begin(q, wide, far) {
    this.n = 0;
    this.turn++;
    this.wide = wide;
    this.reach = LEAP.reach[far ? 1 : 0];
    this.like = LEAP.like[far ? 1 : 0] + 0.17 * q.speed;
  }
  look(q, out, far) {
    const { S } = this,
      { c, way } = q;
    this.begin(q, LEAP.wide, far);
    const go = Math.max(q.speed, 3.4),
      steps = far ? STEPS.length : 4,
      reach = this.reach;
    for (let i = 0; i < steps; i++) {
      const d = STEPS[i],
        t = d / go;
      set(Q, P.x + way.x * d, P.y + way.y * d + 1.2 * t - 4.9 * t * t, P.z + way.z * d);
      S.wood.near(Q, 0.34 + 0.16 * d, this.hear, 0.0064);
    }
    // the ground, and the trunks that stand on it
    const l = Math.hypot(way.x, way.z),
      g0 = S.land(c.x, c.z),
      over = c.y - g0;
    if (l > 0.15 && over < 3.2)
      for (const d of [0.65, 1.05, 1.5, 2.1]) {
        if (over < 0.1 && d > 1.3 && !far) break;
        const x = P.x + (way.x / l) * d,
          z = P.z + (way.z / l) * d,
          y = S.land(x, z) + 0.002,
          f = this.f;
        if (S.settle(x, y, z, f, 10) && f.limb === GROUND) {
          f.run = 0;
          this.offer(f, over > 0.1 ? 1.5 : 0.55);
        }
      }
    for (let i = 0; i < S.list.length; i++) {
      const t = S.list[i],
        dx = t.x - P.x,
        dz = t.z - P.z,
        d = Math.hypot(dx, dz);
      if (d < 0.3 || d > reach + 0.4 || c.limb === TRUNK + i) continue;
      const y = P.y + clamp(0.15 + 0.35 * d, 0.2, 0.8) * (over < 1 ? 1 : 0.2);
      if (y - t.y > RUN.climb - 0.9) continue;
      set(E, P.x + (dx / d) * Math.max(0.05, d - t.r * 1.6), y, P.z + (dz / d) * Math.max(0.05, d - t.r * 1.6));
      if (S.touch(E, this.f) && this.f.limb === TRUNK + i) {
        this.f.run = 0;
        this.offer(this.f, 0.1);
      }
    }
    return this.best(out);
  }
  // the best of what is in the list that an arc reaches
  best(out) {
    const { c, n, speed } = this.q,
      { S } = this;
    let best = 1e9;
    for (let k = 0; k < this.n; k++) {
      const o = this.list[k];
      if (o.cost > best) break;
      if (o.limb < GROUND && o.r < 0.12) {
        const l = o.limb,
          run = o.run;
        if (!S.settle(o.x, o.y, o.z, o, 12) || (o.limb !== l && o.r < 0.012)) continue;
        o.run = run;
        if (S.wood.field(o.x + o.nx * 0.06, o.y + o.ny * 0.06, o.z + o.nz * 0.06) < 0.02) o.cost += 0.4;
      } // no room for him there
      if (!this.solve(c, n, o, speed)) continue;
      const a = this.arc,
        cost = o.cost + 0.25 * Math.max(0, a.T - 0.45);
      if (cost >= best) continue;
      best = cost;
      copyPlace(out, o);
      out.run = o.run;
      out.cost = cost;
      out.T = a.T;
      out.vx = a.vx;
      out.vy = a.vy;
      out.vz = a.vz;
    }
    return best < 1e9;
  }
  // along the limb he is on: a bound ahead, as far as there is wood; at its tip back over himself
  own(q, out) {
    const { S } = this,
      { c, way } = q;
    if (c.limb >= GROUND || c.r > 0.12) return null;
    S.axis(c, A);
    const w = A.x * way.x + A.y * way.y + A.z * way.z >= 0 ? 1 : -1,
      end = S.end(c.limb);
    this.n = 0;
    for (const d of [0.75, 0.6, 0.45, -0.7, -0.5]) {
      const s = c.s + w * d * (q.far ? 1.25 : 1);
      if (s < 0.12 || s > end - 0.12) continue;
      const p = S.full.spot(c.limb, s),
        f = this.f;
      set(N, p.tx, p.ty, p.tz);
      set(E, c.nx, c.ny, c.nz);
      if (c.ny > -0.2) E.y += 0.7;
      if (flat(E, N) < 0.1) continue;
      if (
        !S.settle(p.x + E.x * (p.r + 0.004), p.y + E.y * (p.r + 0.004), p.z + E.z * (p.r + 0.004), f, 12) ||
        f.limb !== c.limb
      )
        continue;
      f.run = w > 0 && end - s < 0.8 ? -1 : d > 0 ? w : -w;
      if (this.solve(c, q.n, f, q.speed)) {
        const a = this.arc;
        copyPlace(out, f);
        out.run = f.run;
        out.cost = 3;
        out.T = a.T;
        out.vx = a.vx;
        out.vy = a.vy;
        out.vz = a.vz;
        return out;
      }
    }
    return null;
  }
  // a limb near the way: places along it where he would come down, on top and toward him
  wood(l, o) {
    const { S } = this;
    if (!S.wood.kept[l] || this.asked[l] === this.turn) return;
    const f = this.f;
    if (o.r >= 0.12) {
      copyPlace(f, o);
      f.run = 0;
      this.offer(f, 0);
      return;
    }
    this.asked[l] = this.turn;
    const B = S.full,
      end = S.end(l),
      s0 = o.s;
    for (let i = 0; i < ALONG.length; i++) {
      const s = s0 + ALONG[i];
      if (s < 0.05 || s > end - 0.12) continue;
      const p = B.spot(l, s);
      if (p.r > 0.14) continue;
      set(A, p.tx, p.ty, p.tz);
      set(N, p.x - P.x, p.y - P.y, p.z - P.z);
      unit(N);
      set(E, -0.6 * N.x, 0.85 - 0.35 * N.y, -0.6 * N.z);
      if (flat(E, A) < 0.05) continue;
      const r = p.r + 0.004;
      f.x = p.x + E.x * r;
      f.y = p.y + E.y * r;
      f.z = p.z + E.z * r;
      f.nx = E.x;
      f.ny = E.y;
      f.nz = E.z;
      f.limb = l;
      f.s = s;
      f.r = p.r;
      this.offer(f, 0);
    }
  }
  offer(f, extra) {
    const { S, q, like, reach } = this,
      { c } = q,
      ex = f.x - P.x,
      ey = f.y - P.y,
      ez = f.z - P.z,
      d = Math.sqrt(ex * ex + ey * ey + ez * ez),
      drop = -ey,
      h = Math.hypot(ex, ez);
    if (d < 0.3 || ey > LEAP.rise || d > reach + Math.max(0, drop) * 0.9 || h > reach + Math.max(0, drop) * 0.35)
      return;
    const turn = Math.acos(clamp((ex * q.way.x + ey * q.way.y + ez * q.way.z) / d, -1, 1));
    if (turn > this.wide) return;
    let cost =
      extra + 2.0 * turn * turn + 0.55 * ((d - like) / 0.9) ** 2 + (ey > 0 ? 0.5 * ey : 0.25 * Math.max(0, drop - 0.8));
    if (f.limb < GROUND) {
      const r = f.r,
        p = S.full.parent;
      cost += r < 0.009 ? 0.6 : r < 0.014 ? 0.3 : r < 0.02 ? 0.1 : 0;
      S.axis(f, A);
      if (r < 0.12) {
        // how he runs on: out or in, the way that turns him least and has wood before him (in there always is: it leads to thicker wood)
        const on = (A.x * ex + A.y * ey + A.z * ez) / d,
          out = 0.55 * (1 - on) + 1.5 * (1 - smooth(0.3, LEAP.room, S.end(f.limb) - f.s)),
          in_ = 0.55 * (1 + on) + (p[f.limb] >= 0 ? 0 : 1);
        f.run = out <= in_ ? 1 : -1;
        cost += Math.min(out, in_);
        if (f.s < 0.12 + S.full.bulk[f.limb]) cost += 0.5;
      } else f.run = 0;
      if (f.limb === c.limb) {
        if (Math.abs(f.s - c.s) < 0.7) return;
        cost += 0.6;
      } else if (
        (p[f.limb] === c.limb && Math.abs(S.full.s0[f.limb] - c.s) < 0.4) ||
        (p[c.limb] === f.limb && Math.abs(S.full.s0[c.limb] - f.s) < 0.4)
      )
        cost += 0.45;
      if (f.ny < -0.25) cost += 0.5;
    }
    const e = q.eye;
    if (e && e.px !== undefined) {
      const x = f.x - e.px,
        y = f.y - e.py,
        z = f.z - e.pz,
        k = (x * e.fx + y * e.fy + z * e.fz) / (Math.hypot(x, y, z) || 1);
      cost += 0.8 * (1 - smooth(0.5, 0.86, k));
    } // what he can see
    // kept in order, the cheapest first; the same wood within a hand's breadth only once
    const L = this.list;
    for (let k = 0; k < this.n; k++)
      if (Math.abs(L[k].x - f.x) + Math.abs(L[k].y - f.y) + Math.abs(L[k].z - f.z) < 0.15) {
        if (L[k].cost <= cost) return;
        const w = L[k];
        for (let j = k; j < this.n - 1; j++) L[j] = L[j + 1];
        L[--this.n] = w;
        break;
      }
    if (this.n === KEEP && L[KEEP - 1].cost <= cost) return;
    let k = Math.min(this.n, KEEP - 1);
    const w = L[k];
    while (k > 0 && L[k - 1].cost > cost) {
      L[k] = L[k - 1];
      k--;
    }
    L[k] = w;
    copyPlace(w, f);
    w.run = f.run;
    w.cost = cost;
    if (this.n < KEEP) this.n++;
  }
  solve(from, n, to, speed) {
    const g = LEAP.g,
      ex = to.x - from.x,
      ey = to.y - from.y,
      ez = to.z - from.z,
      h = Math.hypot(ex, ez),
      a = this.arc,
      vh = clamp(Math.max(speed * 0.97, 2.5 + 0.75 * h), 2.4, 6.1);
    let T0 = Math.max(0.13, h / vh);
    if (ey > 0) T0 = Math.max(T0, Math.sqrt((2 * ey) / g) * 0.9 + 0.03);
    for (const k of LONGER) {
      const T = T0 * k,
        vx = ex / T,
        vy = ey / T + 0.5 * g * T,
        vz = ez / T,
        v = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (v > LEAP.most) {
        if (vy > 4.5) return false;
        continue;
      }
      if (vx * n.x + vy * n.y + vz * n.z < 0.22 * v) {
        if (n.y < -0.3 || vx * n.x + vz * n.z < -0.5) return false;
        continue;
      } // off the skin, not into it
      const wy = vy - g * T,
        into = -(vx * to.nx + wy * to.ny + vz * to.nz);
      if (into < 0.12 * v) continue; // and down onto the other one
      a.T = T;
      a.vx = vx;
      a.vy = vy;
      a.vz = vz;
      a.up = into;
      if (this.free(from, to, a)) return true;
    }
    return false;
  }
  free(from, to, a) {
    const { S } = this,
      n = Math.max(5, Math.ceil((Math.hypot(a.vx, a.vy, a.vz) * a.T) / 0.075)),
      o = this.o;
    for (let i = 1; i < n; i++) {
      const t = (a.T * i) / n;
      set(Q, from.x + a.vx * t, from.y + a.vy * t - 0.5 * LEAP.g * t * t, from.z + a.vz * t);
      const d0 = Math.hypot(Q.x - from.x, Q.y - from.y, Q.z - from.z),
        d1 = Math.hypot(Q.x - to.x, Q.y - to.y, Q.z - to.z);
      if (Q.y < S.land(Q.x, Q.z) + 0.01 && d1 > 0.1 && d0 > 0.1) return false;
      const room = Math.min(LEAP.body, d0 * 0.35, d1 * 0.35);
      if (room < 0.012) continue;
      if (S.wood.project(Q, o) && o.r > LEAP.slim && (o.d < 0 || Math.abs(o.d) < room)) return false;
    }
    return true;
  }
}
