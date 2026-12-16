// Where a gibbon's next hand goes: looks two or three holds ahead, by the swing and the flight he is really on.
// Plain arithmetic on numbers, no three.js, no DOM; nothing is allocated after the first call. js/move/gibbon.js is the body that goes there.
//
// The idea. Hanging from a hold he is a pendulum whose length he changes (arm()). Let go anywhere on the way and he is a stone
// that falls (fly). A stone's path has one place where it is nearest to a hold N, and there it goes at right angles to the arm
// that takes N: no jerk, nothing lost. So a hold can be met when that nearest distance is about an arm and a trunk long. For every
// hold near the way, scan() swings the body on in thought, with the very steps the real one takes, and asks at every second step
// "and if I let go now?". Slowly that gives a catch at the moment of letting go (one hand always on), fast it gives a flight.
import { GIBBON } from './gibbon-size.js';

export const SWING = {
  g: 9.81,
  dt: 1 / 120,
  long: 1.06,
  short: 0.56,
  mid: 0.9,
  pump: 0.19, // m, hand to hips: the longest, the shortest; about which and how far he pumps
  stiff: 190,
  damp: 26,
  most: 90,
  slew: 1.9, // 1/s², 1/s, m/s² (the most the arm bears), m/s (how fast he bends it)
  lean: 5,
  leanTo: [1.8, 3.9],
  brake: 7,
  kick: 7, // m/s²: legs and trunk thrown about, a hand that grips. Forward only while he is slower than leanTo; brake: when he is too fast; kick: on top of lean while he hangs all but still
  slide: 75,
  fastest: 7.6, // m/s² on a hold caught faster than that (m/s): the hand slides, the branch gives
  fold: 30, // m/s²
  grip: 0.12, // s: no hand closes and opens again faster
  air: 0.05, // 1/s, what a swing loses
  take: [0.6, 1.07],
  best: 0.93, // m, hand to hips at the moment of taking hold
};
export const PLAN = {
  look: 40,
  then: 18,
  depth: 3,
  keep: 8,
  perStep: 18,
  tries: 24,
  horizon: 1.7,
  wood: 0.02,
  body: 0.12,
  head: 0.1,
  every: 0.17,
};
// what a way is worth, in metres: each second costs `time` of the way he could have made; speed across or off the way, a jerk at the catch (m/s out of the new
// circle, squared), an arm not at its best length, a hand that only slaps the branch (under `least` s, and `ease` more with the stick hardly pushed), a swing back first (`wait`), too fast or too slow under the next hold, speed along, height, a throw
export const V = {
  time: 0.5,
  off: 0.3,
  jerk: 0.5,
  arm: 5,
  touch: 26,
  least: 0.26,
  ease: 0.14,
  wait: 3,
  fast: 1.3,
  slow: 1.3,
  to: 0.7,
  aside: 0.15,
  up: 0.15,
  throw: 1.5,
  pre: 0.05,
  near: 0.55,
  per: 0.45,
  wide: 1.95,
  then: 0.86,
  dead: -6,
  poor: -8,
  again: 4,
  behind: 6,
  before: 0.3,
  ahead: 3,
  past: 0.54,
  back: 8,
  same: 0.5,
  hurry: 0.15,
  rush: 2,
  round: 1,
  crawl: 2,
  high: 4,
};
const { sqrt, abs, min, max, hypot } = Math,
  cl = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------------------------------------------------------------- one step of the body on a hold
// S: { x, y, z, vx, vy, vz, L (how long he wants the arm), w (work done so far, J/kg), pull }   H: the hold { x, y, z }
// A: { ex, ez (the way to swing, a unit vector), vt (how fast under the hold, m/s), still (bring it to rest) }
export function arm(S, H, A, G, dt) {
  const K = SWING;
  {
    const v = hypot(S.vx, S.vy, S.vz);
    if (v > K.fastest) {
      const k = max(K.fastest / v, 1 - (K.slide * dt) / v);
      S.vx *= k;
      S.vy *= k;
      S.vz *= k;
    }
  }
  let nx = S.x - H.x,
    ny = S.y - H.y,
    nz = S.z - H.z;
  const r = sqrt(nx * nx + ny * ny + nz * nz) || 1e-6;
  nx /= r;
  ny /= r;
  nz /= r;
  const v2 = S.vx * S.vx + S.vy * S.vy + S.vz * S.vz,
    under = v2 + 2 * G * (S.y - H.y + K.mid),
    p = cl((A.vt * A.vt - under) / 10, -1, 1);
  // legs and trunk: along the way while he is slow, and against drifting off it sideways
  let fwd = S.vx * A.ex + S.vz * A.ez,
    ax = 0,
    az = 0;
  const sx = -A.ez,
    sz = A.ex,
    side = S.vx * sx + S.vz * sz,
    ut = sqrt(max(0, under)),
    slow = cl((K.leanTo[1] - ut) / (K.leanTo[1] - K.leanTo[0]), 0, 1),
    lean = K.lean + K.kick * cl((2.4 - ut) / 0.8, 0, 1),
    across = cl(-5 * side, -K.lean, K.lean);
  let along = A.still
    ? cl(-3 * fwd, -K.lean, K.lean)
    : p > 0
      ? lean * slow * p * (fwd < -0.08 ? -1 : 1)
      : K.brake * p * cl(fwd, -1, 1);
  const t = hypot(along, across);
  if (p > 0 && t > lean) along *= lean / t;
  ax = A.ex * along + sx * across * min(1, K.lean / max(t, 1e-9));
  az = A.ez * along + sz * across * min(1, K.lean / max(t, 1e-9));
  if (ny > -0.2 && S.vy > 0) {
    const k = min(1, (K.fold * dt) / (sqrt(v2) || 1));
    S.vx -= S.vx * k;
    S.vy -= S.vy * k;
    S.vz -= S.vz * k;
  } // as high as the branch: he folds up and lets it run out, nobody goes over the top
  ax -= S.vx * K.air;
  az -= S.vz * K.air;
  const ay = -G - S.vy * K.air;
  // split into along the arm and across it
  let vr = S.vx * nx + S.vy * ny + S.vz * nz,
    tx = S.vx - vr * nx,
    ty = S.vy - vr * ny,
    tz = S.vz - vr * nz;
  const ar = ax * nx + ay * ny + az * nz;
  tx += (ax - ar * nx) * dt;
  ty += (ay - ar * ny) * dt;
  tz += (az - ar * nz) * dt;
  const s = sqrt(tx * tx + ty * ty + tz * tz);
  // the length he wants: long on the way down, short on the way up (that is where the work goes in)
  const sv = sqrt(v2),
    up = sv > 0.05 ? S.vy / sv : 0,
    want = A.still ? K.long - 0.04 : cl(K.mid - K.pump * p * up * min(1, sv / 1.5), K.short, K.long - 0.02),
    dL = cl((want - S.L) / dt, -K.slew, K.slew);
  S.L += dL * dt;
  const out = ar + (s * s) / r;
  let F = out - (K.stiff * (S.L - r) + K.damp * (dL - vr));
  F = F < 0 ? 0 : F > K.most ? K.most : F;
  vr += (out - F) * dt;
  let r2 = r + vr * dt;
  if (r2 > K.long) {
    r2 = K.long;
    if (vr > 0) vr = 0;
  } else if (r2 < K.short * 0.8) {
    r2 = K.short * 0.8;
    if (vr < 0) vr = 0;
  }
  S.w += ((-F * (r2 - r)) / dt + (ax + S.vx * K.air) * S.vx + (az + S.vz * K.air) * S.vz) * dt;
  S.pull = F;
  // round the hold by the angle that speed makes, length and speed kept
  if (s > 1e-6) {
    const q = (s * dt) / r,
      c = 1 / sqrt(1 + q * q),
      k = q * c,
      s2 = (s * r) / r2;
    tx /= s;
    ty /= s;
    tz /= s;
    const mx = nx * c + tx * k,
      my = ny * c + ty * k,
      mz = nz * c + tz * k;
    tx = (tx * c - nx * k) * s2;
    ty = (ty * c - ny * k) * s2;
    tz = (tz * c - nz * k) * s2;
    nx = mx;
    ny = my;
    nz = mz;
  }
  S.x = H.x + nx * r2;
  S.y = H.y + ny * r2;
  S.z = H.z + nz * r2;
  S.vx = nx * vr + tx;
  S.vy = ny * vr + ty;
  S.vz = nz * vr + tz;
}
export const state = () => ({ x: 0.5, y: 0.5, z: 0.5, vx: 0.5, vy: 0.5, vz: 0.5, L: 0.5, w: 0.5, pull: 0.5 });
export function copyState(a, b) {
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
  a.vx = b.vx;
  a.vy = b.vy;
  a.vz = b.vz;
  a.L = b.L;
  a.w = b.w;
  a.pull = b.pull;
  return a;
}
export const hold = () => ({ limb: null, s: 0.5, x: 0.5, y: 0.5, z: 0.5, r: 0.5, tx: 0.5, ty: 0.5, tz: 0.5 });
export function copyHold(a, b) {
  a.limb = b.limb;
  a.s = b.s;
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
  a.r = b.r;
  a.tx = b.tx;
  a.ty = b.ty;
  a.tz = b.tz;
  return a;
}

// One swing from a hold in one direction, worked out once and then asked for every hold that lies that way: every second step of it, as far as anybody wanted to know.
const WAYS = 48,
  LONGEST = 140; // directions round a turn (a hold is aimed at to 4 degrees: the planner and the body alike, aim()), samples
class Path {
  constructor() {
    this.k = -1;
    this.n = 0;
    this.ex = this.ez = this.vt = 0.5;
    this.quick = false;
    this.D = new Float64Array(6 * LONGEST);
    this.back = new Uint8Array(LONGEST);
    this.S = state();
  }
  begin(n, A) {
    this.k = A.k;
    this.ex = A.ex;
    this.ez = A.ez;
    this.vt = A.vt;
    this.quick = !n.slow;
    this.n = 0;
    copyState(this.S, n.S);
    this.S.w = 0;
    this.put(0);
  }
  put(b) {
    const D = this.D,
      q = this.S,
      i = 6 * this.n;
    D[i] = q.x;
    D[i + 1] = q.y;
    D[i + 2] = q.z;
    D[i + 3] = q.vx;
    D[i + 4] = q.vy;
    D[i + 5] = q.vz;
    this.back[this.n++] = b;
  }
  // S = the body 2 j steps after the start; → has he swung back before that?
  at(j, n, G) {
    if (j >= this.n) {
      PA.ex = this.ex;
      PA.ez = this.ez;
      PA.vt = this.vt;
      while (this.n <= j) {
        let b = this.back[this.n - 1];
        for (let i = n.lv ? 1 : 0; i < 2; i++) {
          arm(this.S, n.H, PA, G, n.lv ? 2 * SWING.dt : SWING.dt);
          /* the holds after the next: in steps twice as long */ if (
            this.quick &&
            this.S.vx * PA.ex + this.S.vz * PA.ez < 0
          )
            b = 1;
        }
        this.put(b);
      }
    }
    const D = this.D,
      i = 6 * j;
    S.x = D[i];
    S.y = D[i + 1];
    S.z = D[i + 2];
    S.vx = D[i + 3];
    S.vy = D[i + 4];
    S.vz = D[i + 5];
    return this.back[j] === 1;
  }
}
const PA = { ex: 0.5, ez: 0.5, vt: 0.5, still: false };

// ---------------------------------------------------------------- one way to go on
class Cand {
  constructor() {
    this.h = hold();
    this.pre = 0.5;
    this.old = 0.5;
    this.ok = false;
    this.clear = 0;
    this.J = 0.5;
    this.tr = 0.5;
    this.tf = 0.5;
    this.boost = 0.5;
    this.rc = 0.5;
    this.vx = 0.5;
    this.vy = 0.5;
    this.vz = 0.5;
    this.S = state();
    this.node = null;
  }
}
class Node {
  constructor(n) {
    this.S = state();
    this.H = hold();
    this.on = false;
    this.list = Array.from({ length: n }, () => new Cand());
    this.n = 0;
    this.i = 0;
    this.sorted = [];
    this.best = null;
    this.done = false;
    this.lv = 0;
    this.value = 0.5;
    this.parent = null;
    this.slow = false;
    this.asked = false;
    this.look = -1;
    this.free = 0;
    this.held = 0.5;
    this.gap = 0.5;
    this.paths = [];
    this.ways = 0;
  }
}

const S = state(),
  B = state(),
  A = { ex: 0.5, ez: 0.5, vt: 0.5, still: false, k: 0 },
  O = hold(),
  Q = { s: 0.5, d: 0.5, x: 0.5, y: 0.5, z: 0.5, r: 0.5 };

// Looks for the way on from one state. W: { limbs, G, vt, dx, dz (the way he wants to go, a unit vector), leap (a long flight is wanted), fall (any hold will do), recent: [{limb, s, dx, dz (the way he wanted to go then)}], blocked(x, y, z, r) }
export class Planner {
  constructor() {
    this.nodes = [new Node(PLAN.look)];
    for (let i = 1; i < 1 + 2 * PLAN.keep; i++) this.nodes.push(new Node(PLAN.then));
    this.open = [];
    this.age = 0;
    this.state = 'idle';
    this.best = null;
    this.W = null;
    this.used = 1;
    this.scans = 0;
    this.met = false;
    this.trial = new Cand();
    this.other = new Cand();
    this.pool = Array.from({ length: 170 }, () => new Path());
    this.pooled = 0;
  }
  stop() {
    this.state = 'idle';
    this.best = null;
    this.open.length = 0;
  }
  // from: a state; on: the hold he hangs from, or null in the air. The answer, while it works and after: .best (a Cand; .tr, .tf count from begin()) and .age
  begin(W, from, on, held = 0, gap = 0) {
    // held: how long he has hung there already, s; gap: how far apart his last two holds were, m (0: not known)
    const n = this.nodes[0];
    n.held = held;
    n.gap = gap;
    this.W = W;
    copyState(n.S, from);
    n.on = !!on;
    if (on) copyHold(n.H, on);
    n.lv = 0;
    n.parent = null;
    this.used = 1;
    this.age = 0;
    this.best = null;
    this.state = 'work';
    this.open.length = 0;
    this.pooled = 0;
    this.enter(n);
  }
  enter(n) {
    n.i = 0;
    n.look = -1;
    n.free = 0;
    n.done = false;
    n.best = null;
    n.value = 0;
    n.n = 0;
    n.asked = false;
    n.ways = 0;
    this.open.push(n);
  }
  // a few scans a step, so that no step is long
  work(dt) {
    if (this.state === 'idle') return;
    this.age += dt;
    if (this.state !== 'work') return;
    let left = PLAN.perStep;
    while (left > 0) {
      const n = this.open[0];
      if (!n) {
        this.state = 'done';
        return;
      }
      if (!n.asked) {
        n.asked = true;
        this.gather(n);
        left -= 2;
        continue;
      }
      if (n.i < n.n) {
        this.scan(n, n.list[n.i++], n.lv ? 1.15 : n.slow ? 2.3 : PLAN.horizon);
        left--;
        this.scans++;
        continue;
      }
      if (this.close(n)) this.open.shift();
      left -= 4;
    }
  }
  // From his legs (the ground, a branch, a trunk): which hold he can jump to with no more than `most` m/s, and how. → a Cand with S = the catch, v0 in .J0, or null
  spring(W, from, most, least = -1) {
    const n = (this.legs ||= new Node(PLAN.look)),
      G = W.G;
    this.W = W;
    copyState(n.S, from);
    n.S.vx = W.dx * most * 0.6;
    n.S.vz = W.dz * most * 0.6;
    n.S.vy = 0;
    n.on = false;
    n.lv = 0;
    const was = W.leap;
    W.leap = true;
    this.gather(n);
    W.leap = was;
    let best = null;
    for (let i = 0; i < n.n; i++) {
      const c = n.list[i];
      this.throwTo(W, from, c, most, G);
      if (least < -9 && (c.h.x - from.x) * W.dx + (c.h.z - from.z) * W.dz < 1.5) continue;
      if (c.ok && c.J > (best ? best.J : least) && this.clearJump(W, from, c, G)) best = c;
    }
    return best;
  }
  throwTo(W, p, c, most, G) {
    const N = c.h,
      K = SWING;
    c.ok = false;
    c.J = -1e9;
    let ex = N.x - p.x,
      ez = N.z - p.z;
    const d = hypot(ex, ez);
    if (d > 0.2) {
      ex /= d;
      ez /= d;
    } else {
      ex = W.dx;
      ez = W.dz;
    }
    for (let b = 0; b < 3; b++)
      for (let T = 0.2; T < 1.75; T += 0.075) {
        const si = b * 0.3 + 0.1,
          co = sqrt(1 - si * si),
          x = N.x - ex * si * K.best - p.x,
          y = N.y - co * K.best - p.y,
          z = N.z - ez * si * K.best - p.z,
          vx = x / T,
          vy = y / T + (G * T) / 2,
          vz = z / T,
          v = hypot(vx, vy, vz);
        if (v > most || vy < 0.5) continue;
        const wy = vy - G * T,
          rx = -ex * si,
          ry = -co,
          rz = -ez * si,
          out = rx * vx + ry * wy + rz * vz,
          to = vx * W.dx + vz * W.dz,
          prog = x * W.dx + z * W.dz,
          J =
            prog * 0.6 +
            0.25 * to -
            0.25 * out * out -
            1.2 * T -
            abs(x * W.dz - z * W.dx) * 0.35 +
            0.3 * min(y, 1.5) +
            1;
        if (J <= c.J) continue;
        c.J = J;
        c.ok = true;
        c.tr = 0;
        c.tf = T;
        c.boost = 0;
        c.rc = K.best;
        c.vx = vx;
        c.vy = vy;
        c.vz = vz;
        const o = c.S;
        o.x = p.x + x;
        o.y = p.y + y;
        o.z = p.z + z;
        o.vx = vx;
        o.vy = wy;
        o.vz = vz;
        o.L = K.best;
        o.w = 0;
        o.pull = 0;
      }
  }
  clearJump(W, p, c, G) {
    IGNORE.a = null;
    IGNORE.b = c.h.limb;
    IGNORE.c = W.stand || null;
    const m = Math.ceil((c.tf * hypot(c.vx, c.vy, c.vz)) / PLAN.every),
      e = c.S,
      u = W.up,
      r = hypot(c.h.x - e.x, c.h.y - e.y, c.h.z - e.z) || 1,
      wx = (c.h.x - e.x) / r,
      wy = (c.h.y - e.y) / r,
      wz = (c.h.z - e.z) / r;
    for (let i = 0; i <= m; i++) {
      const k = i / m,
        t = c.tf * k;
      let ax = u.x + (wx - u.x) * k,
        ay = u.y + (wy - u.y) * k,
        az = u.z + (wz - u.z) * k;
      const q = hypot(ax, ay, az) || 1;
      ax /= q;
      ay /= q;
      az /= q;
      if (bumps(W, p.x + c.vx * t, p.y + c.vy * t - (G * t * t) / 2, p.z + c.vz * t, ax, ay, az)) return false;
    }
    return true;
  }
  // would he meet c.h if he let go of `from` now, with this throw? c.tf and c.S say when and how
  meets(W, from, c, boost) {
    const n = (this.air ||= new Node(1));
    this.W = W;
    copyState(n.S, from);
    n.on = false;
    copyState(S, from);
    c.J = -1e9;
    c.pre = c.old = 0;
    this.let(n, c, 0, boost, W.G);
    return c.J > -1e8;
  }
  blank() {
    return new Cand();
  }
  finish() {
    for (let i = 0; i < 200 && this.state === 'work'; i++) this.work(0);
    return this.best;
  }
  // The way chosen is not there any more: of all the others asked about from this hold, the best that still goes from `n`. → a Cand or null
  second(W, n) {
    this.W = W;
    const a = (this.last ||= []);
    a.length = 0;
    const q = this.nodes[0];
    for (let i = 0; i < q.n; i++) if (q.list[i].J > -1e8) a.push(q.list[i]);
    a.sort(byJ);
    let best = null;
    for (let i = 0, k = 0; i < a.length && k < 10; i++, k++) {
      const c = (this.more ||= new Cand()),
        b = (this.kept ||= new Cand());
      copyHold(c.h, a[i].h);
      c.pre = a[i].pre;
      c.old = a[i].old;
      if (!this.scan(n, c, PLAN.horizon) || (best && c.J <= best.J) || !this.clear(n, c)) continue;
      best = c;
      this.more = b;
      this.kept = c;
    }
    return best;
  }
  // the best of them that are free of wood, one look a call → true when that is done
  close(n) {
    const L = n.sorted,
      keep = n.lv === 0 ? PLAN.keep : 1;
    if (n.look < 0) {
      L.length = 0;
      for (let i = 0; i < n.n; i++) if (n.list[i].ok) L.push(n.list[i]);
      if (n.lv === 0) this.met = L.length > 0;
      L.sort(byJ);
      n.look = 0;
      n.free = 0;
    }
    if (n.look < L.length && n.look < (n.lv ? 10 : PLAN.tries) && n.free < keep) {
      const c = L[n.look++];
      if (n.lv < 2) this.settle(n, c);
      c.clear = this.clear(n, c) || (n.lv < 2 && n.on && this.around(n, c)) ? 1 : -1;
      if (c.clear > 0) L[n.free++] = c;
      return false;
    }
    L.length = n.free;
    n.done = true;
    const on = n.lv + 1 < PLAN.depth;
    for (const c of L) {
      c.node = null;
      if (!on || this.used >= this.nodes.length) continue;
      const m = this.nodes[this.used++];
      c.node = m;
      copyState(m.S, c.S);
      copyHold(m.H, c.h);
      m.on = true;
      m.held = 0;
      m.gap = n.on ? hypot(c.h.x - n.H.x, c.h.y - n.H.y, c.h.z - n.H.z) : n.gap;
      m.lv = n.lv + 1;
      m.parent = n;
      this.enter(m);
    }
    this.weigh();
    return true;
  }
  // wood in the way: the same hold, let go of a little later or earlier
  around(n, c) {
    const t = this.other,
      tr = c.tr;
    copyHold(t.h, c.h);
    t.pre = c.pre;
    t.old = c.old;
    for (let k = 0; k < 2; k++) {
      if (k && tr < 0.12) break;
      if (
        !this.scan(n, t, k ? tr - 0.06 : tr + 0.3, k ? max(0, tr - 0.3) : tr + 0.06) ||
        t.J < c.J - 4 ||
        !this.clear(n, t)
      )
        continue;
      copyState(c.S, t.S);
      c.J = t.J;
      c.tr = t.tr;
      c.tf = t.tf;
      c.boost = t.boost;
      c.rc = t.rc;
      return true;
    }
    return false;
  }
  // The hand closes where he comes by, not where the question was asked: along the branch to the place over his path, a little to the inside of a turn he wants
  settle(n, c) {
    const W = this.W,
      h = c.h,
      e = c.S;
    W.limbs.closest(h.limb, e.x, e.y, e.z, Q);
    let s = Q.s;
    W.limbs.at(h.limb, s, O);
    const v = hypot(e.vx, e.vz);
    if (v > 1) {
      const across = (O.tx * e.vz - O.tz * e.vx) / v,
        left = (W.dx * e.vz - W.dz * e.vx) / v;
      if (abs(across) > 0.3) s += cl(left * v * 0.07, -0.25, 0.25) / across;
    }
    s = cl(s, max(0.12, h.s - 0.45), min(h.limb.length - 0.06, h.s + 0.45));
    if (abs(s - h.s) < 0.04) return;
    W.limbs.at(h.limb, s, O);
    if (O.r > GIBBON.hold[1] || O.r < GIBBON.hold[0] * 0.8) return;
    const t = this.trial;
    copyHold(t.h, O);
    t.h.limb = h.limb;
    t.h.s = s;
    t.pre = c.pre;
    t.old = c.old;
    if (!this.scan(n, t, c.tr + 0.25) || t.J < c.J - 1) return;
    copyHold(c.h, t.h);
    copyState(c.S, t.S);
    c.J = t.J;
    c.tr = t.tr;
    c.tf = t.tf;
    c.boost = t.boost;
    c.rc = t.rc;
  }
  // the worth of the whole way: what this hold gives, then the best that can follow from it
  weigh() {
    for (let i = this.used - 1; i >= 0; i--) {
      const n = this.nodes[i];
      if (!n.done) {
        n.value = -0.5;
        n.best = null;
        continue;
      }
      let b = null,
        v = -Infinity;
      for (const c of n.sorted) {
        const t = c.J + (c.node ? V.then * c.node.value : 0);
        if (t > v) {
          v = t;
          b = c;
        }
      }
      n.best = b;
      n.value = b ? max(v, V.dead) : V.dead;
    }
    this.best = this.nodes[0].best;
  }
  // the holds worth asking about
  gather(n) {
    const W = this.W,
      S0 = n.S,
      sp = hypot(S0.vx, S0.vz),
      bx = n.on ? n.H.x : S0.x,
      by = n.on ? n.H.y : S0.y + 0.9,
      bz = n.on ? n.H.z : S0.z;
    n.n = 0;
    let far = W.leap ? 4.5 : cl(0.8 + 0.28 * max(sp, W.vt), 1.2, 3.2),
      mx = W.dx,
      mz = W.dz;
    if (!n.on && !W.leap) {
      const k = min(1, sp / 2);
      mx = mx * (1 - k) + S0.vx * 0.4 * k;
      mz = mz * (1 - k) + S0.vz * 0.4 * k;
      far = 1;
    }
    n.slow = n.on && S0.vx * S0.vx + S0.vy * S0.vy + S0.vz * S0.vz + 2 * W.G * (S0.y - n.H.y + SWING.mid) < 5;
    g.W = W;
    g.n = n;
    g.x = bx;
    g.y = by;
    g.z = bz;
    g.sp = sp;
    g.m = n.lv ? PLAN.then : PLAN.look;
    g.far = far;
    g.cx = bx + mx * far;
    g.cy = by - (n.on ? 0.25 : 0.2 + max(0, -S0.vy) * 0.3);
    g.cz = bz + mz * far;
    W.limbs.near(g.cx, g.cy, g.cz, W.leap ? 5.8 : W.fall ? 3.6 : far + 1, collect);
    for (let i = 0; i < LIM; i++) offer(LIMBS[i], ATS[i]);
    LIM = 0;
  }
  // the swing from n the way A points
  path(n) {
    for (let i = 0; i < n.ways; i++) if (n.paths[i].k === A.k) return n.paths[i];
    const p = n.own
      ? (n.paths[n.ways] ||= new Path())
      : this.pooled < this.pool.length
        ? this.pool[this.pooled++]
        : (this.spare ||= new Path());
    if (p !== this.spare) n.paths[n.ways++] = p;
    p.begin(n, A);
    return p;
  }
  // Swings on from n and lets go at every second step: the best moment for this hold, into c
  scan(n, c, horizon, from = 0) {
    const W = this.W,
      G = W.G,
      N = c.h,
      K = SWING,
      dt = K.dt;
    c.ok = false;
    c.J = -1e9;
    c.node = null;
    c.clear = 0;
    let best = -1e9;
    if (!n.on) {
      copyState(S, n.S);
      this.turned = false;
      this.let(n, c, 0, 0, G);
      if (c.J < -1e8) return false;
      c.ok = true;
      return true;
    }
    aim(A, n.H, N, W);
    A.vt = W.vt;
    A.still = false;
    const steps = min((horizon / dt) | 0, 2 * LONGEST - 2),
      gap = hypot(N.x - n.H.x, N.y - n.H.y, N.z - n.H.z),
      far = gap > 2.3 || W.leap,
      P = this.path(n);
    for (let i = 2 * Math.ceil(from / dt / 2 - 1e-6); i <= steps; i += 2) {
      this.turned = P.at(i >> 1, n, G);
      if (S.vx * A.ex + S.vz * A.ez > -0.2 || W.vt < 2.5) {
        this.let(n, c, i * dt, 0, G);
        if (far) this.let(n, c, i * dt, W.throw, G);
      }
      if (c.J > best) best = c.J;
      else if (c.J > -1e8 && i * dt > c.tr + 0.3) break;
    }
    return (c.ok = c.J > -1e8);
  }
  // let go of S now (t after the start), with a throw of `boost` m/s: is N met, and what is that worth? Better than before → into c
  let(n, c, t, boost, G) {
    const W = this.W,
      N = c.h,
      K = SWING;
    if (n.on && t + n.held < K.grip && !W.loose) return;
    let { vx, vy, vz } = S;
    {
      const h2 = vx * vx + vz * vz,
        q = (S.x - N.x) * vz - (S.z - N.z) * vx;
      if (q * q > h2 * K.take[1] * K.take[1]) return;
    }
    if (boost) {
      const sp = hypot(vx, vy, vz);
      if (sp < 2 || (!W.leap && sp > W.vt)) return;
      const k = 1 + boost / sp;
      vx *= k;
      vy *= k;
      vz *= k;
    }
    const dx = S.x - N.x,
      dy = S.y - N.y,
      dz = S.z - N.z,
      c0 = dx * vx + dy * vy + dz * vz,
      c1 = vx * vx + vy * vy + vz * vz - dy * G,
      c2 = -1.5 * vy * G,
      c3 = 0.5 * G * G;
    let u = 0; // half of d/dt of the square of the distance
    if (c0 < 0) {
      let a = 0,
        b = 0;
      for (b = 0.06; b < 1.5; b += 0.06) {
        if (c0 + b * (c1 + b * (c2 + b * c3)) >= 0) break;
        a = b;
      }
      if (b >= 1.5) return;
      for (let k = 0; k < 5; k++) {
        const m = (a + b) / 2;
        if (c0 + m * (c1 + m * (c2 + m * c3)) >= 0) b = m;
        else a = m;
      }
      u = b;
    }
    const x = dx + vx * u,
      y = dy + vy * u - (G * u * u) / 2,
      z = dz + vz * u,
      r = sqrt(x * x + y * y + z * z);
    if (r > K.take[1] || r < K.take[0]) return;
    const wy = vy - G * u,
      low = -y / r;
    if (low < (W.fall ? -0.5 : 0.3)) return;
    if (u > 0.02 && S.y + N.r > 1e9) return;
    const T = t + u,
      sp = sqrt(vx * vx + wy * wy + vz * vz),
      out = max(0, (x * vx + y * wy + z * vz) / r),
      px = N.x + x - n.S.x,
      pz = N.z + z - n.S.z,
      prog = px * W.dx + pz * W.dz,
      off = abs(px * W.dz - pz * W.dx),
      to = vx * W.dx + vz * W.dz;
    const up = y + N.y - n.S.y,
      load = (sp * sp) / r + G * low;
    const under = sqrt(max(0, sp * sp + 2 * G * (K.best - r * low))),
      aside = abs(vx * W.dz - vz * W.dx),
      along = n.on ? (N.x - n.H.x) * W.dx + (N.z - n.H.z) * W.dz : 1;
    const hs = hypot(vx, vz) || 1e-6,
      b = -(x * vx + z * vz) / (r * hs),
      a = n.on ? ((S.x - n.H.x) * vx + (S.z - n.H.z) * vz) / (hs * hypot(S.x - n.H.x, S.y - n.H.y, S.z - n.H.z)) : 1; // how far behind the new hold he is when he has it, how far past the old one when he leaves it (sines)
    const quick = W.turning && n.lv === 0 ? V.hurry : 1; // the stick says quite another way: off at the first moment that serves
    let J =
      prog -
      V.behind * max(0, V.before - b) -
      quick * V.ahead * max(0, V.past - a) -
      (this.turned ? V.back : 0) -
      (n.on && n.gap ? quick * V.same * min(1.5, abs(hypot(N.x - n.H.x, N.y - n.H.y, N.z - n.H.z) - n.gap)) : 0) -
      W.vt * V.time * T -
      V.off * off -
      V.jerk * out * out -
      V.arm * max(0, abs(r - K.best) - 0.06) -
      (n.on ? quick * V.touch * max(0, V.least + V.ease * W.easy - t - n.held) + V.wait * max(0, t - 0.6) : 0) -
      V.fast * max(0, under - W.vt - 0.3) -
      V.slow * max(0, W.vt - under) -
      V.crawl * max(0, 0.5 * W.vt - sp) +
      V.to * min(to, W.vt) -
      V.aside * aside -
      8 * max(0, 0.35 - along) +
      V.up * cl(up, -2, 0.8) -
      1.5 * max(0, 0.6 - low) -
      0.05 * max(0, load - 60) -
      (boost ? (W.leap ? 0.4 : V.throw) : 0) -
      V.pre * max(0, c.pre) -
      c.old -
      (quick < 1 ? V.rush * T + V.round * (aside - to) : 0);
    if (n.on && !W.leap && vy > 0) J -= V.high * max(0, S.y + (vy * vy) / (2 * G) - max(n.H.y, N.y) + 0.25); // not over the top of the next branch: that is a jump and no swing
    if (W.hand) J -= 30 * u;
    if (W.leap) J += 1.6 * u;
    if (W.fall) J += 1.2 * (1 - T) - 0.1 * max(0, sp - 8);
    if (J <= c.J) return;
    c.J = J;
    c.tr = t;
    c.tf = u;
    c.boost = boost;
    c.rc = r;
    const o = c.S;
    o.x = N.x + x;
    o.y = N.y + y;
    o.z = N.z + z;
    o.vx = vx;
    o.vy = wy;
    o.vz = vz;
    o.L = r;
    o.w = 0;
    o.pull = 0;
  }
  // is the body free of wood all the way along c? Samples a hand's length apart: hips, head and feet
  clear(n, c) {
    const W = this.W,
      G = W.G,
      K = SWING,
      dt = K.dt,
      N = c.h;
    copyState(S, n.S);
    let last = 1;
    IGNORE.a = n.on ? n.H.limb : null;
    IGNORE.b = N.limb;
    IGNORE.c = null;
    if (n.on) {
      const r = hypot(n.H.x - S.x, n.H.y - S.y, n.H.z - S.z) || 1;
      if (bumps(W, S.x, S.y, S.z, (n.H.x - S.x) / r, (n.H.y - S.y) / r, (n.H.z - S.z) / r)) IGNORE.c = IGNORE.hit;
    } // what he touches already does not hold him back
    if (n.on) {
      aim(A, n.H, N, W);
      A.vt = W.vt;
      A.still = false;
      const P = this.path(n),
        m = min(LONGEST - 1, Math.round(c.tr / dt / 2));
      P.at(0, n, G);
      for (let i = 1; i <= m; i++) {
        P.at(i, n, G);
        last += hypot(S.vx, S.vy, S.vz) * dt * 2;
        if (last > PLAN.every) {
          last = 0;
          const r = hypot(n.H.x - S.x, n.H.y - S.y, n.H.z - S.z) || 1;
          if (bumps(W, S.x, S.y, S.z, (n.H.x - S.x) / r, (n.H.y - S.y) / r, (n.H.z - S.z) / r)) return false;
        }
      }
    }
    let { vx, vy, vz } = S;
    if (c.boost) {
      const k = 1 + c.boost / hypot(vx, vy, vz);
      vx *= k;
      vy *= k;
      vz *= k;
    }
    const m = max(1, Math.ceil((c.tf * hypot(vx, vy, vz)) / PLAN.every));
    let ux = n.on ? n.H.x - S.x : 0,
      uy = n.on ? n.H.y - S.y : 1,
      uz = n.on ? n.H.z - S.z : 0,
      r = hypot(ux, uy, uz) || 1;
    ux /= r;
    uy /= r;
    uz /= r;
    const e = c.S;
    r = hypot(N.x - e.x, N.y - e.y, N.z - e.z) || 1;
    const wx = (N.x - e.x) / r,
      wy = (N.y - e.y) / r,
      wz = (N.z - e.z) / r;
    for (let i = c.tf > 0.03 ? 1 : m; i <= m; i++) {
      const k = i / m,
        t = c.tf * k;
      let ax = ux + (wx - ux) * k,
        ay = uy + (wy - uy) * k,
        az = uz + (wz - uz) * k;
      const q = hypot(ax, ay, az) || 1;
      ax /= q;
      ay /= q;
      az /= q;
      if (bumps(W, S.x + vx * t, S.y + vy * t - (G * t * t) / 2, S.z + vz * t, ax, ay, az)) return false;
    }
    return true;
  }
}
const STEP = (2 * Math.PI) / WAYS;
const byJ = (a, b) => b.J - a.J;
export function aim(A, H, N, W) {
  const x = N.x - H.x,
    z = N.z - H.z;
  A.k =
    Math.round(Math.atan2(x * x + z * z > 0.0625 ? x : W.dx, x * x + z * z > 0.0625 ? z : W.dz) / STEP + WAYS) % WAYS;
  A.ex = Math.sin(A.k * STEP);
  A.ez = Math.cos(A.k * STEP);
  return A;
}

// ---- what is near: first all limbs of the question, then the places on them (Limbs.near may not be asked inside itself)
const LIMBS = [],
  ATS = [];
let LIM = 0;
const g = { W: null, n: null, x: 0.5, y: 0.5, z: 0.5, sp: 0.5, m: 0, far: 0.5, cx: 0.5, cy: 0.5, cz: 0.5 };
function collect(l, o) {
  if (l.kind === 'trunk' || o.r > 0.16) return;
  if (LIM >= 160) return;
  LIMBS[LIM] = l;
  ATS[LIM] = o.s;
  LIM++;
}
const AWAY = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7];
function offer(l, s0) {
  for (let k = 0; k < AWAY.length; k++) {
    const s = s0 + AWAY[k];
    if (s < 0.12 || s > l.length - 0.06) continue;
    g.W.limbs.at(l, s, O);
    place(l, s);
  }
}
function place(l, s) {
  const W = g.W,
    n = g.n,
    r = O.r;
  if (l === W.stand || l === W.not) return;
  if (r < GIBBON.hold[0] * 0.8 || r > GIBBON.hold[1]) return;
  if (l.kind !== 'vine' && abs(O.ty) > 0.8) return;
  const x = O.x - g.x,
    y = O.y - g.y,
    z = O.z - g.z,
    d = sqrt(x * x + y * y + z * z);
  if (n.on && d < 0.42) return;
  if (n.on && l === n.H.limb && abs(s - n.H.s) < 0.5) return;
  if (y > (n.on ? 0.95 : W.leap ? 2.6 : 1.2) || y < -4.5 || O.y > W.under || O.y < W.ground(O.x, O.z) + W.low) return;
  const along = x * W.dx + z * W.dz,
    side = x * W.dz - z * W.dx;
  if (n.on && along < (W.loose ? -2.2 : 0.25)) return;
  if (!n.on && W.leap && along < 0.3) return;
  const best = W.leap ? 4.6 : W.loose ? 1 : cl(V.near + V.per * max(g.sp, W.vt * 0.8), 1, 4.5),
    over = abs(along - best);
  let pre =
    (over / V.wide) * (over / V.wide) +
    (side / 1.3) * (side / 1.3) +
    (y > 0 ? (y / 0.5) * (y / 0.5) : (y / 1.3) * (y / 1.3)) +
    (l.kind === 'vine' ? 0.6 : 0) +
    (r < GIBBON.hold[0] ? 2 : 0);
  let old = 0;
  if (W.fall) pre = hypot(O.x - g.cx, (O.y - g.cy) * 0.6, O.z - g.cz);
  for (let k = 0; k < W.recent.length; k++) {
    const q = W.recent[k];
    if (q.limb === l && abs(q.s - s) < 0.7 && q.dx * W.dx + q.dz * W.dz > 0.3) {
      // (the way back, when the stick has turned, is no going round in circles)
      old = V.again * (1 + 2 * W.loops) * (1 - ((W.at - k + W.recent.length) % W.recent.length) * 0.07);
      break;
    }
  }
  if (W.loose && n.on && l === n.H.limb) pre -= 4;
  const L = n.list,
    m = g.m;
  let i = n.n;
  if (i === m) {
    if (pre >= L[m - 1].pre) return;
    i = m - 1;
  } else n.n++;
  const c = L[i];
  while (i > 0 && L[i - 1].pre > pre) {
    L[i] = L[i - 1];
    i--;
  }
  L[i] = c;
  c.pre = pre;
  c.old = old;
  copyHold(c.h, O);
  c.h.limb = l;
  c.h.s = s;
}
// ---- wood in the way: hips, head, feet. a, b: the limbs he holds and goes for, not in his way where a hand closes round them; c: not in his way at all
const THIN = GIBBON.hold[1] * 1.15;
export const IGNORE = { a: null, b: null, c: null, hit: null, wide: 0.5, r: 0.5, deep: 0.5, x: 0.5, y: 0.5, z: 0.5 };
function wood(l, o) {
  if (l === IGNORE.c || ((l === IGNORE.a || l === IGNORE.b) && o.r < THIN) || (o.r <= PLAN.wood && l.kind !== 'trunk'))
    return;
  const k = o.r + IGNORE.r - o.d;
  if (k > IGNORE.deep) {
    IGNORE.deep = k;
    IGNORE.hit = l;
    IGNORE.wide = o.r;
    IGNORE.x = o.x;
    IGNORE.y = o.y;
    IGNORE.z = o.z;
  }
}
export function touches(W, x, y, z, r) {
  IGNORE.hit = null;
  IGNORE.deep = 0;
  IGNORE.r = r;
  const L = W.limbs;
  L.near(x, y, z, r + FAT, wood);
  for (const f of (L.fat ||= fatOnes(L.list)))
    if (x > f.x0 - r && x < f.x1 + r && y > f.y0 - r && y < f.y1 + r && z > f.z0 - r && z < f.z1 + r) {
      L.closest(f.l, x, y, z, Q2);
      if (Q2.r > FAT) wood(f.l, Q2);
    }
  return IGNORE.hit !== null;
}
// the few thick ones are asked one by one, so that the question to the grid stays small
const FAT = 0.14,
  Q2 = { s: 0.5, d: 0.5, x: 0.5, y: 0.5, z: 0.5, r: 0.5 };
function fatOnes(list) {
  return list
    .filter((l) => l.thick > FAT)
    .map((l) => {
      const b = { l, x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 },
        P = l.pts;
      for (let i = 0; i < P.length; i += 4) {
        const r = P[i + 3];
        b.x0 = min(b.x0, P[i] - r);
        b.x1 = max(b.x1, P[i] + r);
        b.y0 = min(b.y0, P[i + 1] - r);
        b.y1 = max(b.y1, P[i + 1] + r);
        b.z0 = min(b.z0, P[i + 2] - r);
        b.z1 = max(b.z1, P[i + 2] + r);
      }
      return b;
    });
}
function bumps(W, x, y, z, ux, uy, uz) {
  const b = PLAN.body,
    h = GIBBON.trunk + GIBBON.neck + GIBBON.head / 2;
  return (
    touches(W, x, y - 0.1, z, b + 0.05) ||
    touches(W, x + ux * h, y + uy * h, z + uz * h, PLAN.head) ||
    touches(W, x + ux * 0.28, y + uy * 0.28, z + uz * 0.28, b)
  );
}
