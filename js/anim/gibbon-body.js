// The gibbon's movement: from body.gib (swarm/gibbon/CONTRACT.md, js/move/gibbon.js) to the turn of every bone, 60 times a
// second, without a picture. Nothing is captured: every pose is worked out, so that the hands are where the branches are.
//
//   const B = new GibbonBody({ rig, world });       rig: new Rig(gibbon.json) (js/anim/skeleton.js);  world.support for his feet, or left out: flat
//   B.update(body, { dt, snap, t });                body: pos, vel, yaw, ph and gib, read only
//   B.out.r, B.out.p   the pose: local turns, the pelvis in world space;   B.G   every bone in world space;   B.before   the tick before
//
// One tick, in order:
//   1 trunk   up and chest as the rules say, the hips come after the chest, the back bends when the legs come up
//   2 hands   on their holds; or on the way: low past the body, up, and out to the next hold, which the fingers have when the rules say so
//   3 feet    on the branch, on bark, on the ground (they stand still there), or tucked up and stretched with the swing
//   4 hang    the whole body goes to where the arms that hold reach, then shoulders, arms (elbow, wrist, the turn of the hand), fingers
//   5 legs, then the head: level, looking along the way and at the next hold
// Arms and legs are two bones and a hinge, solved exactly: lengths never change and no joint can bend the wrong way.
import { GIBBON } from '../move/gibbon-size.js';
import { Pose, Globals } from './skeleton.js';
import { follow } from './blend.js';
import {
  qmul,
  qmulInv,
  qrot,
  qnorm,
  qlerp,
  qaxis,
  qbetween,
  qlog,
  qexp,
  clamp,
  smooth,
  ramp,
  wrap,
  lerp,
  qangle,
} from './quat.js';

const { sqrt, abs, sin, cos, atan2, min, max, PI, exp, floor } = Math,
  TAU = 2 * PI;
export const HAND = {
  // a free hand: share of the swing, then ahead along the way, over the line of the shoulders, out to his side (m)
  pass: [
    [0, -0.4, 0.0, 0.18],
    [0.26, -0.36, -0.56, 0.15],
    [0.5, 0.06, -0.69, 0.13],
    [0.72, 0.5, -0.42, 0.13],
    [1, 0.54, 0.3, 0.12],
  ],
  walk: [0.1, 0.25, 0.41],
  slow: [0.1, -0.17, 0.27],
  hang: [0.06, -0.62, 0.12],
  fall: [0.16, 0.36, 0.4],
  wide: [0.04, 0.1, 0.52],
  fours: 0.2,
  reach: 0.46,
  close: 0.14, // s before the catch: the arm stretches out toward the hold; the hand is at it as soon as it is in reach
  free: 15, // 1/s: how firmly a free hand follows
};
const LEG = { up: [0.15, 0.175], half: [0.27, 0.12], long: [0.365, 0.035], free: 11 }; // the foot under the hip and ahead of it (m)
const A0 = [0.636, 0.212, 0.742],
  E0 = [0.767, -0.281, -0.577]; // elbow()
const wobble = (t, r) => sin(t * 2.3 + r * 3) + sin(t * 3.7 + r);
const THIN = 0.1,
  SOLE = GIBBON.leg.sole,
  SH = GIBBON.shoulders / 2; // THIN: branch radius the fingers hook over; thicker: the palm on the bark
const A = () => new Float64Array(3),
  Q4 = () => new Float64Array([0, 0, 0, 1]),
  q0 = Q4(),
  q1 = Q4(),
  q2 = Q4(),
  q3 = Q4(),
  q4 = Q4(),
  a0 = A(),
  a1 = A(),
  a2 = A(),
  a3 = A(),
  a4 = A(),
  T = A(),
  g0 = A(),
  g1 = A(),
  Y = new Float64Array([0, 1, 0]),
  Z = new Float64Array([0, 0, 1]),
  SUP = { y: 0, surf: null };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  set = (o, x, y, z) => {
    o[0] = x;
    o[1] = y;
    o[2] = z;
    return o;
  },
  len = (a) => sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
const unit = (o) => {
    const n = 1 / (len(o) || 1e-9);
    o[0] *= n;
    o[1] *= n;
    o[2] *= n;
    return o;
  },
  cross = (o, a, b) => set(o, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
const mix = (o, a, b, t) => set(o, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t),
  dist = (a, b) => sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
const square = (o, n) => {
  const k = dot(o, n);
  o[0] -= n[0] * k;
  o[1] -= n[1] * k;
  o[2] -= n[2] * k;
  return o;
}; // what of o is at right angles to n
const fa = A(),
  fb = A(),
  fc = A();
// the turn with +Y along y and +Z as near to z as can be
function frame(o, y, z) {
  const V = unit(set(fa, y[0], y[1], y[2])),
    X = cross(fb, V, z);
  if (len(X) < 1e-6) cross(X, V, abs(V[0]) < 0.9 ? set(fc, 1, 0, 0) : set(fc, 0, 0, 1));
  unit(X);
  const W = cross(fc, X, V);
  const a = X[0],
    b = V[0],
    c = W[0],
    d = X[1],
    e = V[1],
    f = W[1],
    g = X[2],
    h = V[2],
    i = W[2],
    t = a + e + i;
  if (t > 0) {
    const s = 0.5 / sqrt(t + 1);
    o[3] = 0.25 / s;
    o[0] = (h - f) * s;
    o[1] = (c - g) * s;
    o[2] = (d - b) * s;
  } else if (a > e && a > i) {
    const s = 2 * sqrt(1 + a - e - i);
    o[3] = (h - f) / s;
    o[0] = 0.25 * s;
    o[1] = (b + d) / s;
    o[2] = (c + g) / s;
  } else if (e > i) {
    const s = 2 * sqrt(1 + e - a - i);
    o[3] = (c - g) / s;
    o[0] = (b + d) / s;
    o[1] = 0.25 * s;
    o[2] = (f + h) / s;
  } else {
    const s = 2 * sqrt(1 + i - a - e);
    o[3] = (d - b) / s;
    o[0] = (c + g) / s;
    o[1] = (f + h) / s;
    o[2] = 0.25 * s;
  }
  return qnorm(o, 0);
}
const near = (p, a, b) => {
  let u = 0,
    l = 0;
  for (let j = 0; j < 3; j++) {
    const d = b[j] - a[j];
    u += (p[j] - a[j]) * d;
    l += d * d;
  }
  u = clamp(u / (l || 1e-9), 0, 1);
  let q = 0;
  for (let j = 0; j < 3; j++) q += (p[j] - a[j] - (b[j] - a[j]) * u) ** 2;
  return sqrt(q);
}; // from a point to a stretch
const ax = A(),
  hinged = (o, y) => {
    cross(fb, ax, y);
    return frame(o, y, set(fc, fb[0], fb[1], fb[2]));
  }; // the turn with +Y along y about the hinge `ax` (its +X)
const turnBy = (q, x, y, z, a) => {
  qaxis(q4, 0, x, y, z, a);
  return qmul(q, 0, q, 0, q4, 0);
}; // q turned in its own axes
const swung = (x, v, to, w, dt) => {
  const e = exp(-w * dt);
  for (let j = 0; j < 3; j++) {
    const d = x[j] - to[j],
      c = v[j] + w * d;
    x[j] = to[j] + (d + c * dt) * e;
    v[j] = (v[j] - w * c * dt) * e;
  }
  return x;
}; // a spring without overshoot, on three numbers
function spline(K, q, o) {
  // a smooth line through the rows of K, at K[i][0] = q
  let i = 1;
  while (i < K.length - 1 && K[i][0] < q) i++;
  const a = K[i - 1],
    b = K[i],
    p = K[max(0, i - 2)],
    n = K[min(K.length - 1, i + 1)],
    h = b[0] - a[0],
    u = clamp((q - a[0]) / h, 0, 1),
    u2 = u * u,
    u3 = u2 * u;
  for (let j = 1; j < 4; j++) {
    const m0 = ((b[j] - p[j]) / (b[0] - p[0])) * h,
      m1 = ((n[j] - a[j]) / (n[0] - a[0])) * h;
    o[j - 1] = (2 * u3 - 3 * u2 + 1) * a[j] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * b[j] + (u3 - u2) * m1;
  }
  return o;
}
// the turn from q to r as an axis times an angle, the same way round as last time (`was`): near half a turn both ways are as short
const between = (o, q, r, was, i = 0) => {
  qmulInv(q4, 0, q, i, r, 0);
  qlog(o, 0, q4, 0);
  const n = len(o),
    k = 1 - TAU / (n || 1e-9);
  if (n > 1e-6 && was[0] < 90 && dist(set(fa, o[0] * k, o[1] * k, o[2] * k), was) < dist(o, was)) o.set(fa);
  was.set(o);
  return o;
};
const twistOf = (q) => wrap(2 * atan2(q[1], q[3])); // how far q is turned about its own +Y

export class GibbonBody {
  constructor({ rig, world = null }) {
    this.rig = rig;
    this.world = world;
    const b = rig.b,
      N = (n) => rig.names.indexOf(n);
    this.all = rig.names.map((_, i) => i).filter((i) => i > 0);
    this.out = new Pose(rig);
    this.before = new Pose(rig);
    this.G = new Globals(rig);
    this.R0 = new Globals(rig);
    rig.fk(this.out, this.R0, this.all); // R0: the pose he was modelled in
    this.J = rig.json;
    this.hook = this.J.lengths.hook;
    this.f = Object.entries(this.J.fingers).map(([n, v]) => ({ ...v, n }));
    this.L1 = GIBBON.arm.upper;
    this.L2 = GIBBON.arm.fore;
    this.T1 = GIBBON.leg.thigh;
    this.T2 = GIBBON.leg.shin;
    const spine = [b.spine, b.spine1, b.chest];
    this.bones = { hips: b.hips, spine, neck: b.neck, head: b.head };
    this.lean = rig.names.map(
      (_, i) => 2 * atan2(rig.restR[i * 4] * (rig.restR[i * 4 + 3] < 0 ? -1 : 1), abs(rig.restR[i * 4 + 3])),
    ); // lean: how far a joint is bent in the pose he was modelled in
    const c = b.chest * 3,
      u = b.lUpperArm * 3,
      P = this.R0.p;
    this.mid = set(A(), 0, P[u + 1] - P[c + 1], P[u + 2] - P[c + 2]); // from the chest bone to the middle of the shoulders
    this.arm = [0, 1].map((i) => {
      const s = i ? 'r' : 'l',
        C = b[s + 'Clavicle'],
        U = b[s + 'UpperArm'];
      return {
        i,
        s: i ? -1 : 1,
        clav: C,
        tw: b[s + 'UpperArmTwist'],
        up: U,
        fo: b[s + 'ForeArm'],
        ft: b[s + 'ForeArmTwist'],
        ha: b[s + 'Hand'],
        fingers: this.f.map((f) => [1, 2, 3].map((k) => N(`${f.n}_0${k}_${s}`))),
        thumb: [1, 2, 3].map((k) => N(`thumb_0${k}_${s}`)),
        cl: len(rig.restT.subarray(U * 3, U * 3 + 3)),
        out: set(A(), P[U * 3] - P[C * 3], P[U * 3 + 1] - P[C * 3 + 1], P[U * 3 + 2] - P[C * 3 + 2]),
        on: false,
        w: 0,
        p: A(),
        x: A(),
        v: A(),
        S0: A(),
        from: A(),
        to: A(),
        aim: A(),
        goT: 9,
        goD: 0,
        lift: 0,
        soon: {},
        fix: 0,
        hx: A(),
        nx: set(A(), 1e6, 0, 0),
        known: 0,
        near: 0,
        r: 0.03,
        t: set(A(), 0, 0, 1),
        kind: 'hook',
        sign: 1,
        signed: '',
        rad: set(A(), 0, 0, 1),
        q: Q4(),
        qh: Q4(),
        qc: Q4(),
        qu: Q4(),
        qf: Q4(),
        bend: { x: 0.4, v: 0 },
        roll: { x: 0, v: 0 },
        curl: { x: 0.6, v: 0 },
        S: A(),
        E: A(),
        W: A(),
        D: A(),
        pole: A(),
        d0: A(),
        d1: A(),
        p0: A(),
        p1: A(),
        lg: A(),
        was: Q4(),
        was3: A(),
        top: 1,
        gone: 9,
        pass: 0,
        tau: 0,
        ut: 0,
        spin: 0,
        spin0: 0,
      };
    });
    this.leg = [0, 1].map((i) => {
      const s = i ? 'r' : 'l';
      return {
        i,
        s: i ? -1 : 1,
        th: b[s + 'Thigh'],
        sh: b[s + 'Shin'],
        ft: b[s + 'Foot'],
        toe: b[s + 'Toe'],
        tip: b[s + 'ToeTip'],
        big: b[s + 'Hallux'],
        bigTip: b[s + 'HalluxTip'],
        w: 0,
        kind: '',
        p: A(),
        x: A(),
        v: A(),
        n: set(A(), 0, 1, 0),
        y: set(A(), 0, 0, 1),
        plant: A(),
        from: A(),
        to: A(),
        hx: A(),
        u: 1,
        T: 0,
        f: 0,
        f0: 0,
        goT: 9,
        q: Q4(),
        qw: Q4(),
        qt: Q4(),
        qs: Q4(),
        H: A(),
        K: A(),
        curl: { x: 0.3, v: 0 },
        point: { x: 0.5, v: 0 },
        line: { p: A(), t: A(), r: 0 },
      };
    });
    for (const k of [
      'P',
      'U',
      'F',
      'L',
      'way',
      'M',
      'pC',
      'cx',
      'look',
      'lookV',
      'spin',
      'turnH',
      'turnV',
      'off',
      'offV',
      'tug',
      'base',
      'lastPos',
      'lag',
      'rope',
      'tugV',
      'lastVel',
      'sagP',
      'sagV',
    ])
      this[k] = A();
    for (const k of ['qT', 'qC', 'qP', 'rel', 'third', 'qHead', 'qNeck']) this[k] = Q4();
    this.flat = atan2(SOLE - 0.013, 0.064); // the foot bone goes down from the ankle to the ball: by so much is it steeper than the sole
    const none = () => ({ on: false, t: 9, x: 0, y: 0, z: 0, r: 0.03, tx: 1, ty: 0, tz: 0 });
    this.plain = {
      gait: 'stand',
      up: { x: 0, y: 1, z: 0 },
      face: { x: 0, y: 0, z: 1 },
      hand: [none(), none()],
      foot: [none(), none()],
      next: null,
      arc: 0,
      pull: 0,
      drive: 0,
      crouch: 0,
    };
    this.reset();
  }
  reset() {
    this.fresh = true;
    this.seed = 11;
    this.still = 0;
    this.last = 1;
    this.life = { yaw: 0, pitch: 0, act: '', i: 0, at: 0, T: 0, loose: -1, next: 1.2, lookAt: 0.8 };
    this.drop = { x: 0.05, v: 0 };
    this.twist = { x: 0, v: 0 };
    this.curlB = { x: 0.1, v: 0 };
    this.tuck = { x: 0.3, v: 0 };
    this.sway = { x: 0, v: 0 };
    this.low = { x: 0, v: 0 };
    this.gx = { x: 0, v: 0 };
    this.gz = { x: 0, v: 0 };
    this.lag.fill(0);
    this.mount = false;
    this.grade = 0;
    this.room = { x: 0, v: 0 };
    for (const a of this.arm) {
      a.on = false;
      a.gone = 9;
      a.signed = '';
      a.spin = a.spin0 = 0;
      a.w = 0;
    }
    for (const l of this.leg) l.kind = '';
  }
  chance() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  } // the same every time
  ground(x, z) {
    return this.world?.support ? this.world.support(x, z, this.foot + 0.45, this.foot + 0.45, SUP).y : this.foot;
  }

  // ================================================================ one tick
  update(b, { dt = 1 / 60, snap = false, t = 0 } = {}) {
    const fresh = snap || this.fresh;
    if (fresh) this.reset();
    this.fresh = false;
    this.snap = fresh;
    this.D = dt > 0 ? dt : 1 / 60;
    this.t = t;
    this.b = b;
    this.sp = sqrt(b.vel.x ** 2 + b.vel.z ** 2);
    this.foot = b.pos.y;
    let g = b.gib;
    if (!g) {
      g = this.plain;
      g.face.x = sin(b.yaw);
      g.face.z = cos(b.yaw);
      g.gait = b.state === 'air' ? 'fly' : this.sp > 0.25 ? 'walk' : 'stand';
    }
    this.g = g;
    this.onFoot = g.gait === 'walk' || g.gait === 'stand';
    const w = g.way ?? b.yaw;
    set(this.way, sin(w), 0, cos(w));
    {
      const p = this.lastPos,
        v = this.lastVel,
        out = (d, u, w) => {
          const a = min(u, w) * this.D,
            c = max(u, w) * this.D;
          return d < a ? d - a : d > c ? d - c : 0;
        };
      set(
        a0,
        out(b.pos.x - p[0], v[0], b.vel.x),
        out(b.pos.y - p[1], v[1], b.vel.y),
        out(b.pos.z - p[2], v[2], b.vel.z),
      );
      set(v, b.vel.x, b.vel.y, b.vel.z);
    } // farther than the speed he had or has would take him
    if (this.onFoot) {
      const y =
        abs(b.pos.y - this.lastPos[1]) -
        0.015 -
        1.5 * sqrt((b.pos.x - this.lastPos[0]) ** 2 + (b.pos.z - this.lastPos[2]) ** 2);
      if (abs(a0[1]) > max(0, y)) a0[1] = max(0, y) * Math.sign(b.pos.y - this.lastPos[1]);
    } // up or down a slope is no jump
    const hop = len(a0);
    if (!fresh && !b.told && hop > 0.04 && hop < 1) for (let j = 0; j < 3; j++) this.tug[j] -= a0[j];
    set(this.lastPos, b.pos.x, b.pos.y, b.pos.z); // the rules put him aside at once (a bump, the top of a branch): he goes there in a tenth of a second
    this.slope();
    this.living();
    this.trunk();
    for (const a of this.arm) this.hand(a);
    for (const l of this.leg) this.step(l);
    this.hang();
    for (const l of this.leg) this.legOf(l);
    this.gaze();
    this.write();
    return this;
  }

  // how the ground or the branch rises, along the way he goes; and whether he is pulling himself up onto a branch (or letting himself down from it)
  slope() {
    const { b, g, D, snap, way: W } = this,
      x = b.pos.x,
      z = b.pos.z,
      k = snap ? 1e3 : 10;
    let gx = 0,
      gz = 0;
    if (this.onFoot) {
      const f = g.foot[0].on ? g.foot[0] : g.foot[1];
      if (f.on) {
        const n = f.ty / max(0.2, f.tx * f.tx + f.tz * f.tz);
        gx = f.tx * n;
        gz = f.tz * n;
      } else {
        const e = 0.2;
        gx = (this.ground(x + e, z) - this.ground(x - e, z)) / (2 * e);
        gz = (this.ground(x, z + e) - this.ground(x, z - e)) / (2 * e);
      }
      const n = sqrt(gx * gx + gz * gz);
      if (n > 1.1) {
        gx *= 1.1 / n;
        gz *= 1.1 / n;
      }
    }
    follow(this.gx, gx, k, D);
    follow(this.gz, gz, k, D);
    this.grade = this.gx.x * W[0] + this.gz.x * W[2];
    for (const [j, v] of [b.vel.x, b.vel.y, b.vel.z].entries())
      this.lag[j] = snap ? v : v + (this.lag[j] - v) * exp(-5 * D); // the speed he had a moment ago: loose arms keep it
    const h = g.hand[0].on ? g.hand[0] : g.hand[1];
    this.mount = g.gait === 'climb' && h.on && abs(h.ty) < 0.75 && !g.foot[0].on && !g.foot[1].on;
    this.over = this.mount ? b.pos.y + GIBBON.hip - h.y - h.ty * ((b.pos.x - h.x) * h.tx + (b.pos.z - h.z) * h.tz) : 0; // over: the hips over the branch
  }

  // ================================================================ small life when nothing happens
  living() {
    const L = this.life,
      g = this.g,
      D = this.D,
      calm = (g.gait === 'hang' || g.gait === 'stand') && this.sp < 0.35 && !g.next && !(g.crouch > 0.05);
    this.still = calm ? this.still + D : 0;
    L.at += D;
    if (!calm) {
      L.act = '';
      L.loose = -1;
      L.next = 1.2;
      L.lookAt = 0.8;
      return;
    }
    if (this.still > L.lookAt) {
      L.lookAt = this.still + 0.7 + 2.2 * this.chance();
      const wide = this.chance() < 0.3;
      L.yaw = (this.chance() - 0.5) * (wide ? 3.2 : 1.7);
      L.pitch = (this.chance() - 0.55) * 0.9;
    } // a quick look somewhere, and he keeps it
    if (!L.act && this.still > L.next) {
      const c = this.chance(),
        both = g.hand[0].on && g.hand[1].on;
      L.at = 0;
      if (g.gait === 'hang' && both) {
        L.i = L.loose = this.last = 1 - this.last;
        L.act = c < 0.5 ? 'side' : 'dangle';
        L.T = 2.4 + 2 * this.chance();
      } // one hand lets go for a while, then the other
      else {
        L.i = g.gait === 'hang' ? (g.hand[0].on ? 1 : 0) : this.chance() < 0.5 ? 0 : 1;
        L.act = c < 0.4 ? 'side' : c < 0.7 ? 'head' : 'belly';
        L.T = 1.4 + 1.2 * this.chance();
      }
    }
    if (L.act && L.at > L.T) {
      L.act = '';
      L.loose = -1;
      L.next = this.still + 1 + 3 * this.chance();
    }
  }

  // ================================================================ 1: the trunk
  trunk() {
    const { b, g, D, snap } = this,
      U = this.U,
      F = this.F,
      foot = this.onFoot,
      ph = b.ph || 0,
      sp = this.sp,
      go = clamp(sp / 0.8, 0, 1),
      cr = g.crouch || 0,
      at = (w) => (snap ? 1e3 : w);
    // the rules let him hang straight down from one hand, then from the next. A trunk turns: before the catch it comes up between the two holds, and after it goes on
    set(a0, g.up.x, g.up.y, g.up.z);
    if (!foot && a0[1] < 0.66) {
      const t = smooth((0.66 - a0[1]) / 0.8);
      set(a1, a0[0] * 0.4, 1, a0[2] * 0.4);
      mix(a0, a0, unit(a1), t);
      unit(a0);
    } // never head down: with the hips up at the hold or over it he comes upright, the arm below him
    if (foot) {
      const k = 0.22 * clamp(this.grade, -0.5, 1);
      a0[0] += this.way[0] * k;
      a0[2] += this.way[2] * k;
      unit(a0);
    } // into the hill
    if (this.mount) {
      // up onto a branch: the chest comes over it while the hands press, then he rises
      const h = g.hand[0].on ? g.hand[0] : g.hand[1],
        o = this.over;
      set(a1, h.x - b.pos.x, 0, h.z - b.pos.z);
      const n = (a1[0] * h.tx + a1[2] * h.tz) / (h.tx * h.tx + h.tz * h.tz || 1);
      a1[0] -= h.tx * n;
      a1[2] -= h.tz * n;
      const l = len(a1),
        k = (l > 1 ? 1 / l : 1) * 1.5 * smooth((o + 0.75) / 0.35) * (1 - smooth((o - 0.05) / 0.36));
      set(a2, a1[0] * k, 1, a1[2] * k);
      mix(a0, a0, unit(a2), smooth((o + 0.8) / 0.3));
      unit(a0);
    }
    const N = g.next,
      one = g.hand[0].on !== g.hand[1].on ? g.hand[g.hand[0].on ? 0 : 1] : null;
    if (one && !foot && g.gait !== 'climb') {
      // hips close to the hold: an arm does not fold up at the shoulder, the trunk leans out of the way
      set(a1, one.x - b.pos.x, one.y - b.pos.y - GIBBON.hip, one.z - b.pos.z);
      const r = len(a1) || 1e-6,
        t = GIBBON.trunk,
        most = clamp((r * r + t * t - 0.152) / (2 * r * t), -0.5, 1);
      unit(a1);
      if (dot(a0, a1) > most) {
        unit(square(set(a2, -this.way[0] * 0.5, 1, -this.way[2] * 0.5), a1));
        const c = sqrt(1 - most * most);
        for (let j = 0; j < 3; j++) a0[j] = a1[j] * most + a2[j] * c;
      }
    }
    if (N && N.in < 0.3 && (one || g.gait === 'fly')) {
      const y = b.pos.y + GIBBON.hip;
      unit(set(a1, N.x - b.pos.x, N.y - y, N.z - b.pos.z));
      unit(set(a2, a0[0], a0[1], a0[2]));
      for (let j = 0; j < 3; j++) a1[j] += a2[j];
      mix(a0, a2, unit(a1), smooth((0.3 - N.in) / 0.26));
    }
    if (!foot && !this.mount) {
      const t = Math.acos(clamp(a0[1], -1, 1)),
        h = sqrt(a0[0] * a0[0] + a0[2] * a0[2]);
      if (t > 0.5 && h > 1e-4) {
        const w =
            0.5 + (t - 0.5) * lerp(1, 0.58, smooth((sqrt(b.vel.x ** 2 + b.vel.y ** 2 + b.vel.z ** 2) - 2.2) / 1.6)),
          k = sin(w) / h;
        set(a0, a0[0] * k, cos(w), a0[2] * k);
      }
    } // he flies sitting up and not like an arrow
    frame(q0, a0, set(a1, g.face.x, g.face.y, g.face.z));
    if (snap) {
      this.qT.set(q0);
      this.spin.fill(0);
    } else {
      qmulInv(q1, 0, this.qT, 0, q0, 0);
      qlog(a0, 0, q1, 0);
      const k = foot ? 26 : 21,
        e = exp(-k * D),
        v = this.spin;
      for (let j = 0; j < 3; j++) {
        const c = v[j] - k * a0[j],
          n = (c * D - a0[j]) * e;
        v[j] = (v[j] - k * c * D) * e;
        a0[j] = n + a0[j];
      }
      const m = len(a0) / ((g.gait === 'climb' ? 7.5 : 11) * D);
      if (m > 1)
        for (let j = 0; j < 3; j++) {
          a0[j] /= m;
          v[j] /= m;
        }
      qexp(q1, 0, a0[0], a0[1], a0[2]);
      qmul(this.qT, 0, this.qT, 0, q1, 0);
      qnorm(this.qT, 0);
    }
    qrot(U, 0, this.qT, 0, Y, 0);
    qrot(F, 0, this.qT, 0, Z, 0);
    // how far the chest is turned from the way, about the trunk; the hips take half of it, a little later
    const off = atan2(dot(cross(a0, this.way, F), U), dot(F, this.way)),
      free = g.gait === 'brach' || g.gait === 'fly' || g.gait === 'hang';
    follow(this.twist, clamp((free ? 0.55 : 0.2) * off, -1.35, 1.35), at(9), D);
    follow(this.tuck, this.legs(), at(11), D);
    follow(
      this.curlB,
      foot ? 0.26 + 0.55 * cr + 0.05 * sp : g.gait === 'climb' ? 0.12 : -0.05 + 0.55 * this.tuck.x,
      at(12),
      D,
    );
    this.qC.set(this.qT);
    let tw = this.twist.x;
    if (foot) {
      tw -= 0.16 * go * sin(ph + 0.5);
      turnBy(this.qC, 0, 0, 1, -0.1 * go * cos(ph - 0.7));
    } // the waddle: over the foot that stands; the hips go round with the leg
    qaxis(q1, 0, 0, 1, 0, tw);
    qaxis(q2, 0, 1, 0, 0, this.curlB.x);
    qmul(this.rel, 0, q1, 0, q2, 0);
    set(q3, -this.rel[0], -this.rel[1], -this.rel[2]);
    q3[3] = this.rel[3];
    qmul(this.qP, 0, this.qC, 0, q3, 0);
    follow(this.drop, foot ? 0.085 + 0.013 * min(sp, 4) + 0.17 * cr + 0.04 * go * abs(this.grade) : 0, at(13), D);
    follow(this.sway, foot ? 0.026 * go * sin(ph + 0.9) : 0, at(20), D);
    set(
      this.P,
      b.pos.x + this.way[2] * this.sway.x,
      b.pos.y + GIBBON.hip - this.drop.x + (foot ? 0.01 * go * cos(2 * ph - 0.6) : 0),
      b.pos.z - this.way[0] * this.sway.x,
    );
    this.spine();
    this.aside();
    this.stretch();
  }
  // He hangs from a long arm: on the way down and under the hold the trunk sinks till the arm is all but straight, going up he draws himself in again.
  // The rules swing a shorter man; what is added here is how far his body gives way
  stretch() {
    const g = this.g,
      a = this.arm.find((x) => g.hand[x.i].on && g.hand[x.i].t > 0.03 && this.life.loose !== x.i),
      free = a && (g.gait === 'brach' || g.gait === 'hang') && !(g.hand[0].on && g.hand[1].on && this.life.loose < 0);
    let want = 0;
    if (free) {
      const h = g.hand[a.i];
      this.root(a);
      set(a0, a.S0[0] - h.x, a.S0[1] - h.y, a.S0[2] - h.z);
      const far = len(a0) || 1e-6;
      for (let j = 0; j < 3; j++) this.rope[j] = a0[j] / far;
      want =
        clamp((g.arc > 0 ? lerp(0.82, 0.68, smooth((g.arc - 0.25) / 0.7)) : 0.82) - far, 0, 0.25) *
        smooth((-this.rope[1] - 0.1) / 0.4);
    }
    for (let j = 0; j < 3; j++) a1[j] = this.rope[j] * want;
    if (!free && g.gait === 'fly' && g.next) set(a1, 0, -0.12, 0); // long already when he takes the next one
    if (this.snap) {
      this.sagP.set(a1);
      this.sagV.fill(0);
    } else swung(this.sagP, this.sagV, a1, free ? 28 : 12, this.D);
    for (let j = 0; j < 3; j++) this.P[j] += this.sagP[j];
    this.place();
  }
  // a hold right at his shoulder: an arm does not fold up that far, so the body moves out of its way, softly
  aside() {
    const o = set(a4, 0, 0, 0);
    if (!this.onFoot)
      for (const a of this.arm) {
        const h = this.g.hand[a.i];
        if (!h.on || this.life.loose === a.i) continue;
        this.root(a);
        set(a0, a.S0[0] - h.x, a.S0[1] - h.y, a.S0[2] - h.z);
        const m = len(a0) || 1e-6,
          k = 0.37 - m;
        if (k > 0) for (let j = 0; j < 3; j++) o[j] += (a0[j] / m) * k;
      }
    if (this.snap) {
      this.off.set(o);
      this.offV.fill(0);
    } else swung(this.off, this.offV, o, 18, this.D);
    for (let j = 0; j < 3; j++) this.P[j] += this.off[j];
    this.place();
  }
  // the back between hips and chest, in three equal turns, so that the shoulders are over the hips along `up`
  spine() {
    const S = this.rig.restT,
      at = this.cx,
      q = q1;
    qlog(a0, 0, this.rel, 0);
    qexp(this.third, 0, a0[0] / 3, a0[1] / 3, a0[2] / 3);
    for (let n = 0; n < 2; n++) {
      q.set(this.qP);
      set(at, 0, 0, 0);
      for (const s of this.bones.spine) {
        qrot(a2, 0, q, 0, S, s * 3);
        at[0] += a2[0];
        at[1] += a2[1];
        at[2] += a2[2];
        qmul(q, 0, q, 0, this.third, 0);
      }
      if (n) break;
      qrot(a3, 0, q, 0, this.mid, 0);
      qbetween(q2, 0, at[0] + a3[0], at[1] + a3[1], at[2] + a3[2], this.U[0], this.U[1], this.U[2]);
      qmul(this.qP, 0, q2, 0, this.qP, 0);
      qnorm(this.qP, 0);
    }
    this.qC.set(q);
    this.place();
    qrot(this.F, 0, this.qC, 0, Z, 0);
    qrot(this.U, 0, this.qC, 0, Y, 0);
    cross(this.L, this.U, this.F);
  }
  place() {
    const P = this.P;
    set(this.pC, P[0] + this.cx[0], P[1] + this.cx[1], P[2] + this.cx[2]);
    qrot(a0, 0, this.qC, 0, this.mid, 0);
    set(this.M, this.pC[0] + a0[0], this.pC[1] + a0[1], this.pC[2] + a0[2]);
  }

  // ================================================================ 2: where the hands go
  hand(a) {
    const { g, D, M, snap } = this,
      h = g.hand[a.i],
      L = this.life;
    a.gone += D;
    a.goT += D;
    let near = h.on && L.loose !== a.i && !(this.mount && this.over > (a.i === this.last ? 0.2 : 0.3));
    if (near) {
      this.root(a);
      near = (h.x - a.S0[0]) ** 2 + (h.y - a.S0[1]) ** 2 + (h.z - a.S0[2]) ** 2 < (a.on ? 1 : 0.86) || snap;
    } // what no arm can reach yet he does not hold: the hand is on its way there
    const up = h.ty < 0 ? -1 : 1,
      vy = this.b.vel.y,
      early =
        near &&
        !snap &&
        g.gait === 'climb' &&
        !this.mount &&
        vy > 1 &&
        abs(h.ty) > 0.75 &&
        h.y - a.S0[1] < -0.13 &&
        h.y - a.S0[1] > -0.42;
    if (early) near = false; // climbing: the lower hand sets off before the rules have moved it on, or it would never get up over his head
    if (near) {
      const climb = g.gait === 'climb',
        other = a.on && dist(set(a0, h.x, h.y, h.z), a.hx) > 0.03,
        moved = other && dist(a0, a.p) < 0.4;
      set(a0, h.x, h.y, h.z); // moved: one grip up or down the same wood
      if (!a.on || other) {
        a.home = false;
        const far = dist(a.p, a0);
        a.from.set(a.p);
        a.was3.set(a.x);
        a.goT = D;
        a.goD = snap ? 0 : moved ? clamp(far / 3.4, 0.07, 0.15) : far < 0.08 ? 0.02 : clamp(far / 6.5, 0.04, 0.17);
        if (!snap && far >= 0.08) {
          set(a1, a0[0] - a.S0[0], a0[1] - a.S0[1], a0[2] - a.S0[2]);
          a.goD = max(
            a.goD,
            Math.acos(clamp(dot(a1, a.x) / (len(a1) * len(a.x) || 1e-6), -1, 1)) * (this.mount || !climb ? 0.07 : 0.11),
          );
        }
        a.lift = moved ? 0.05 : 0;
        if (other) a.signed = '';
      }
      a.hx.set(a0);
      a.r = h.r;
      set(a.t, h.tx, h.ty, h.tz);
      a.kind = h.r <= THIN && !(climb && h.r > 0.055) ? 'hook' : 'palm';
      if (!a.signed) this.choose(a);
      a.on = true;
      this.bark(a, h);
      const u = a.goD > 0 ? smooth(a.goT / a.goD) : 1;
      if (u < 1 && !moved && !a.lift) {
        this.root(a);
        const S = a.S0;
        for (let j = 0; j < 3; j++) {
          a1[j] = a.was3[j];
          a2[j] = a.to[j] - S[j];
        }
        this.arc(a, a.p, a1, a2, u);
        for (let j = 0; j < 3; j++) a.p[j] += S[j];
      } else mix(a.p, a.from, a.to, u);
      if (a.lift && u < 1) {
        const k = a.lift * 4 * u * (1 - u);
        for (let j = 0; j < 3; j++) a.p[j] -= this.F[j] * k;
      }
      a.w = snap ? 1 : min(1, a.w + D / max(0.07, a.goD));
      this.root(a);
      if (!a.home && !snap) {
        set(a1, a.p[0] - a.S0[0], a.p[1] - a.S0[1], a.p[2] - a.S0[2]);
        const d = dist(a1, a.x),
          most = 11 * D;
        if (d > most) {
          mix(a1, a.x, a1, most / d);
          const r = len(a1),
            k = max(1, min(0.4, len(a.x)) / (r || 1e-6));
          for (let j = 0; j < 3; j++) a.p[j] = a.S0[j] + a1[j] * k;
          a.goT = min(a.goT, max(D, a.goD - D));
        } else if (u >= 1) a.home = true;
      } // on its way no hand is faster than that; it is at the wood a moment later
      for (let j = 0; j < 3; j++) {
        const x = a.p[j] - a.S0[j];
        a.v[j] = snap ? 0 : clamp((x - a.x[j]) / D, -7, 7);
        a.x[j] = x;
      }
      follow(a.curl, 1, 40, D);
      follow(a.bend, 0, 14, D);
      follow(a.roll, 0, 14, D);
      a.pass = 0;
      a.gone = 0;
      a.top = 1;
      return;
    }
    a.fix = 0;
    if (a.on) {
      a.on = false;
      a.signed = '';
      a.gone = 0;
      a.pass = 0;
      if (this.mount) for (let j = 0; j < 3; j++) a.v[j] *= 0.2;
    }
    const N =
        h.on && L.loose !== a.i && !this.mount
          ? Object.assign(
              a.soon,
              h,
              { i: a.i, in: 0.07 },
              early
                ? {
                    x: h.x + h.tx * up * 0.84,
                    y: h.y + h.ty * up * 0.84,
                    z: h.z + h.tz * up * 0.84,
                    in: clamp((h.y - a.S0[1] + 0.34) / vy, 0.03, 0.2),
                  }
                : null,
            )
          : g.next && g.next.i === a.i
            ? g.next
            : null,
      o = this.L,
      out = a.s,
      known = N ? (a.known = dist(set(a0, N.x, N.y, N.z), a.nx) > 0.08 || !a.known ? D : a.known + D) : (a.known = 0),
      gait = g.gait,
      sp = this.sp,
      W = this.way,
      F = this.F,
      U = this.U,
      rnd = a.i ? 1.7 : 0,
      act = L.act && L.i === a.i ? L.act : '';
    let curl = 0.55,
      bend = 0.35,
      roll = 0,
      rate = HAND.free,
      wt = 0;
    const at = (f, u, s) => set(T, W[0] * f + o[0] * s * out, W[1] * f + u + o[1] * s * out, W[2] * f + o[2] * s * out); // ahead on the way, up, out
    const mine = (f, u, s) =>
      set(
        T,
        F[0] * f + U[0] * u + o[0] * s * out,
        F[1] * f + U[1] * u + o[1] * s * out,
        F[2] * f + U[2] * u + o[2] * s * out,
      ); // on his own body
    if (gait === 'brach' || (gait === 'hang' && sp > 0.9)) {
      const q = max(smooth((g.arc + 0.95) / 1.8), N ? 1 - N.in / 0.62 : 0, min(0.3, a.gone * 1.4));
      a.pass = max(a.pass, min(q, a.pass + D / 0.2));
      if (g.arc < -0.7 && a.gone > 0.5 && !N) a.pass = min(a.pass, 0.3);
      spline(HAND.pass, a.pass, a3);
      at(a3[0], a3[1], a3[2]);
      bend = lerp(0.7, 0.15, smooth((a.pass - 0.6) / 0.4));
      curl = 0.5;
    } else if (gait === 'fly') {
      if (N) at(0.44, 0.34, 0.14);
      else if (g.next) {
        const k = HAND.wide,
          w = smooth((g.next.in - 0.25) / 0.3);
        a.pass = min(0.24, a.pass + D * 1.5);
        spline(HAND.pass, a.pass, a3); // it trails behind him, low, till the other has caught
        at(lerp(a3[0], k[0], w), lerp(a3[1], k[1], w), lerp(a3[2], k[2], w));
      } else {
        const k = HAND.fall;
        at(k[0] + 0.05 * sin(this.t * 9 + rnd * 2), k[1], k[2]);
        curl = 0.35;
      }
    } else if (this.onFoot) {
      // loose arms: higher and wider the faster he goes or when he balances on a branch; the two never at one height, each swinging with his waddle, late behind his own speed
      const cr = g.crouch || 0,
        ph = (this.b.ph || 0) + (a.i ? 2.5 : 0),
        go = clamp(sp / 1.2, 0, 1),
        run = clamp((sp - 1.6) / 2.4, 0, 1),
        hi = max(this.b.state === 'limb' ? 0.8 : 0, run),
        k = HAND.slow,
        q = HAND.walk,
        one = smooth(0.5 + 0.75 * sin(this.t * 0.83 + rnd * 1.85 + 0.4)),
        A = go * (0.06 + 0.13 * run),
        V = this.b.vel,
        lf = clamp((V.x - this.lag[0]) * W[0] + (V.z - this.lag[2]) * W[2], -3, 3),
        ls = clamp((V.x - this.lag[0]) * o[0] + (V.z - this.lag[2]) * o[2], -3, 3);
      at(
        lerp(k[0], q[0], hi) + A * 1.15 * sin(ph) - 0.07 * lf,
        lerp(k[1], q[1], hi) -
          (0.1 + 0.18 * hi) * one +
          A * 1.1 * sin(ph + 1.9) +
          0.025 * sin(this.t * 1.1 + rnd * 2) +
          0.03 * wobble(this.t, rnd) * hi,
        lerp(k[2], q[2], hi) - 0.05 * one + A * 0.6 * sin(ph + 0.8) - 0.04 * ls * out,
      );
      bend = 1.05 + go * 0.45 * sin(ph + 0.6) + 0.12 * sin(this.t * 1.3 + rnd);
      roll = 0.25 + 0.25 * go * sin(ph - 0.8);
      rate = lerp(9, 14, run);
      if (cr > 0.12) {
        const w = smooth((cr - 0.12) / 0.3),
          x = M[0] + W[0] * 0.2 + o[0] * HAND.fours * out,
          z = M[2] + W[2] * 0.2 + o[2] * HAND.fours * out;
        mix(T, T, set(a3, x - M[0], this.ground(x, z) + 0.035 - M[1], z - M[2]), w);
        bend = lerp(bend, -0.75, w);
        curl = lerp(curl, 0.75, w);
        rate = 22;
      } // down on all fours
    } else if (gait === 'hang') {
      const k = HAND.hang;
      at(k[0] + 0.02 * sin(this.t * 1.3 + rnd), k[1], k[2]);
      bend = 0.3;
      curl = 0.62;
    } else if (this.mount) mine(0.24, -0.22, 0.24);
    else mine(0.22, 0.25, 0.2);
    {
      const up = dot(T, U),
        f = dot(T, F),
        k = SH + 0.03 - dot(T, o) * out;
      if (k > 0) {
        const w = k * ramp(up, -0.02, -0.16) * ramp(f, 0.28, 0.14);
        for (let j = 0; j < 3; j++) T[j] += o[j] * out * w;
      }
    } // down or behind, the arm stays on its own side of the trunk
    if (act === 'side') {
      const s = 0.022 * sin(L.at * 32);
      mine(0.115 + s * 0.4, -0.155 + s, 0.075);
      bend = 0.95 + s * 8;
      curl = 0.95;
      rate = 12;
    } // he scratches
    else if (act === 'head') {
      const s = 0.018 * sin(L.at * 30);
      mine(0.01 + s, 0.2 + s, 0.085);
      bend = 1 + s * 8;
      curl = 0.95;
      rate = 10;
    } else if (act === 'belly') {
      const s = 0.022 * sin(L.at * 26);
      mine(0.15, -0.24 + s, 0.03);
      bend = 0.9;
      curl = 0.9;
      rate = 10;
    }
    if (N) {
      // out to the next hold: early, long, and there as soon as it is within reach
      const soon = snap ? 1 : smooth(known / 0.16),
        near = min(soon, smooth((0.22 - N.in) / 0.16));
      set(a0, N.x, N.y, N.z);
      a.nx.set(a0);
      set(a.to, N.x, N.y, N.z);
      if (near > 0 && near >= a.w - D / 0.2 && (a.signed !== 'next' || dist(a0, a.hx) > 0.05)) {
        a.kind = N.r <= THIN ? 'hook' : 'palm';
        a.r = N.r;
        set(a.t, N.tx, N.ty, N.tz);
        a.hx.set(a0);
        this.choose(a);
        a.signed = 'next';
        a.held = false;
      }
      if (a.signed === 'next') this.bark(a, N); // not before it has lost the turn of the last hold
      this.root(a);
      for (let j = 0; j < 3; j++) a3[j] = a.to[j] - a.S0[j];
      const d = len(a3),
        k = max(min(d, GIBBON.reach - 0.02), 0.42 * smooth((N.in - 0.02) / 0.1)) / (d || 1),
        w = soon * smooth((HAND.reach - N.in) / (HAND.reach - 0.1));
      for (let j = 0; j < 3; j++) a.aim[j] = a.S0[j] + a3[j] * k - M[j];
      mix(T, T, a.aim, w);
      wt = soon * smooth((HAND.close - N.in) / (HAND.close - 0.03));
      a.near = near;
      a.fix = N === a.soon ? 0 : near;
      curl = lerp(curl, 0.12, smooth((0.5 - N.in) / 0.25));
      curl = lerp(curl, 0.75, smooth((0.05 - N.in) / 0.05));
      bend = lerp(bend, 0, w);
      rate = lerp(rate, 24, w);
    }
    a.was3.set(a.x);
    this.root(a);
    for (let j = 0; j < 3; j++) T[j] += M[j] - a.S0[j];
    if (snap) {
      a.x.set(T);
      a.v.fill(0);
    } else this.round(a, T, rate);
    if (wt) {
      for (let j = 0; j < 3; j++) a1[j] = a.aim[j] + M[j] - a.S0[j];
      this.arc(a, a.p, a.x, a1, wt);
      const d = dist(a.p, a.was3);
      if (!snap && d > 0.12) this.arc(a, a.p, a.was3, a.p, 0.12 / d);
    } else a.p.set(a.x);
    for (let j = 0; j < 3; j++) a.p[j] += a.S0[j] - M[j];
    this.keepOff(a.p, 0.055);
    for (let j = 0; j < 3; j++) {
      a.p[j] += M[j];
      if (wt) a.x[j] = a.p[j] - a.S0[j];
    }
    a.w = snap ? 0 : max(0, a.w - D / 0.2, a.signed === 'next' && N ? a.near : 0);
    follow(a.curl, curl, N && N.in < 0.08 ? 60 : 16, D);
    follow(a.bend, bend, 13, D);
    follow(a.roll, roll, 10, D);
  }
  // from where the hand was (f) to where it goes (t), both from his shoulder, round it by the outside and the front; → o
  arc(a, o, f, t, u) {
    const lf = len(f) || 1e-6,
      lt = len(t) || 1e-6,
      r = lerp(lf, lt, u),
      p = set(g0, f[0] / lf, f[1] / lf, f[2] / lf),
      q = set(g1, t[0] / lt, t[1] / lt, t[2] / lt),
      k = smooth((Math.acos(clamp(dot(p, q), -1, 1)) - 0.8) / 1.2);
    for (let j = 0; j < 3; j++) a4[j] = p[j] + q[j] + (this.L[j] * a.s * 0.8 + this.F[j] * 0.6) * k;
    unit(a4);
    const A1 = Math.acos(clamp(dot(p, a4), -1, 1)),
      A2 = Math.acos(clamp(dot(a4, q), -1, 1)),
      w = u * (A1 + A2),
      one = w < A1,
      b = one ? p : a4,
      c = one ? a4 : q,
      A0_ = one ? A1 : A2,
      v = one ? w : w - A1,
      n = sin(A0_);
    if (n < 1e-4) return set(o, c[0] * r, c[1] * r, c[2] * r);
    const x = (sin(A0_ - v) / n) * r,
      y = (sin(v) / n) * r;
    return set(o, b[0] * x + c[0] * y, b[1] * x + c[1] * y, b[2] * x + c[2] * y); // at an even speed, by way of a point half way
  }
  root(a) {
    for (let j = 0; j < 3; j++) a.S0[j] = this.M[j] + this.L[j] * a.s * SH;
  } // his shoulder, before it moves with the arm
  // a free hand goes round its shoulder to where it wants to be, never through it: a spring on the direction and one on the distance.
  // Right across, it goes by the outside and the front
  round(a, to, w) {
    const D = this.D,
      x = a.x,
      v = a.v,
      r = max(0.12, len(x)),
      g = max(0.12, len(to)),
      u = set(a0, x[0] / r, x[1] / r, x[2] / r),
      t = set(a1, to[0] / g, to[1] / g, to[2] / g),
      e = exp(-w * D),
      ang = Math.acos(clamp(dot(u, t), -1, 1)),
      k = smooth((ang - 1.6) / 0.6);
    if (k > 0) {
      for (let j = 0; j < 3; j++) a2[j] = u[j] * 0.5 + t[j] * 0.5 + (this.L[j] * a.s * 0.7 + this.F[j] * 0.55) * 0.9;
      mix(t, t, unit(a2), k);
      unit(t);
    }
    const vr = dot(v, u),
      want = max(min(g, 0.745), 0.4),
      dr = r - want,
      c = vr + w * dr,
      r2 = want + (dr + c * D) * e,
      vr2 = (vr - w * c * D) * e;
    const ax = cross(a2, u, t),
      n = len(ax),
      s = n > 1e-6 ? atan2(n, dot(u, t)) / n : 0,
      om = cross(a3, u, v);
    for (let j = 0; j < 3; j++) {
      const d = -ax[j] * s,
        o = clamp(om[j] / r, -14, 14),
        q = o + w * d;
      a4[j] = (d + q * D) * e - d;
      om[j] = (o - w * q * D) * e;
    } // a4: by how much it turns in this tick
    qexp(q0, 0, a4[0], a4[1], a4[2]);
    qrot(u, 0, q0, 0, u, 0);
    unit(u);
    for (let j = 0; j < 3; j++) a1[j] = -(this.L[j] * a.s * A0[0] + this.U[j] * A0[1] + this.F[j] * A0[2]);
    const in_ = dot(u, a1),
      top = (a.top = max(0.55, min(a.top, in_) - 3 * D));
    if (in_ > top) {
      square(u, a1);
      unit(u);
      const c = sqrt(1 - top * top);
      for (let j = 0; j < 3; j++) u[j] = a1[j] * top + u[j] * c;
    } // never behind his own back
    cross(a1, om, u);
    for (let j = 0; j < 3; j++) {
      x[j] = u[j] * r2;
      v[j] = a1[j] * r2 + u[j] * vr2;
    }
  }
  // a point (from the middle of the shoulders) stays outside the trunk
  keepOff(x, gap) {
    const up = dot(x, this.U),
      f = dot(x, this.F),
      s = dot(x, this.L),
      q = sqrt((s / (0.105 + gap * 0.75)) ** 2 + (f / (0.088 + gap)) ** 2);
    if (q >= 1 || up > 0.05 || up < -GIBBON.trunk - 0.12) return;
    const n = (1 / max(q, 0.15) - 1) * ramp(up, 0.05, 0) * ramp(up, -GIBBON.trunk - 0.12, -GIBBON.trunk - 0.04);
    for (let j = 0; j < 3; j++) x[j] += (this.L[j] * s + this.F[j] * f) * n;
  }
  // which way round the hand takes the branch, so that the forearm turns least while the trunk looks along the way: on a bar
  // across it the palm looks ahead, under a branch along it the palms look at each other
  choose(a) {
    a.signed = 'on';
    const W = this.way,
      t = a.t;
    a.sign = t[0] * (W[2] + 0.6 * a.s * W[0]) + t[2] * (-W[0] + 0.6 * a.s * W[2]) >= 0 ? 1 : -1;
  }
  // where on the wood: the middle of a branch that the fingers go round, or a place on the bark of a trunk, round its side
  bark(a, h) {
    const to = set(a.to, h.x, h.y, h.z),
      M = this.M,
      e = a3;
    if (a.kind === 'hook') return;
    unit(square(set(e, M[0] - h.x, M[1] - h.y, M[2] - h.z), a.t));
    const s = cross(a4, a.t, e),
      ang = clamp(0.21 / h.r, 0.75, 1.45) * a.s * (dot(s, this.L) > 0 ? 1 : -1);
    for (let j = 0; j < 3; j++) a.rad[j] = e[j] * cos(ang) + s[j] * sin(ang);
    for (let j = 0; j < 3; j++) to[j] += a.rad[j] * h.r;
  }

  // ================================================================ 3: where the feet go
  legs() {
    // 0 long, 1 tucked up: up with the swing, long on the way down and just before the catch
    const g = this.g,
      N = g.next;
    if (this.mount) return lerp(0.35, 1, smooth((this.over + 0.75) / 0.35));
    if (g.gait === 'brach')
      return lerp(0.12, 1, smooth((g.arc + 0.25) / 0.75)) * (N && N.in < 0.14 ? lerp(0.6, 1, N.in / 0.14) : 1);
    if (g.gait === 'fly') return N ? lerp(0.18, 0.85, smooth((N.in - 0.04) / 0.22)) : this.b.vel.y > 0 ? 0.7 : 0.35;
    return g.gait === 'hang' ? 0.34 + 0.05 * sin(this.t * 0.9) : 0.3;
  }
  step(l) {
    const { g, D, P, snap } = this,
      h = g.foot[l.i],
      s = l.s,
      H = l.H;
    qrot(H, 0, this.qP, 0, this.rig.restT, l.th * 3);
    H[0] += P[0];
    H[1] += P[1];
    H[2] += P[2];
    l.goT += D;
    if (this.onFoot) {
      this.tread(l, h);
      return;
    }
    if (this.mount && this.over > (this.last === l.i ? -0.14 : 0.06)) {
      // onto the branch: one foot beside the hands, then the other
      const h = g.hand[0].on ? g.hand[0] : g.hand[1],
        b = this.b,
        e =
          (h.tx * this.way[0] + h.tz * this.way[2] + 0.3 * (h.tx * this.L[0] + h.tz * this.L[2]) * s < 0 ? -1 : 1) *
          (this.last === l.i ? 0.08 : -0.06);
      if (l.kind !== 'perch') {
        l.kind = 'perch';
        l.from.set(l.p);
        l.goT = snap ? 9 : D;
      }
      set(l.line.p, h.x, h.y, h.z);
      set(l.line.t, h.tx, h.ty, h.tz);
      l.line.r = h.r;
      this.under(l, true, b.pos.x + h.tx * e, b.pos.z + h.tz * e, l.to);
      l.to[1] += SOLE;
      const u = smooth(l.goT / 0.16);
      mix(l.p, l.from, l.to, u);
      l.p[1] += 0.1 * u * (1 - u);
      set(l.n, 0, 1, 0);
      unit(square(l.n, l.line.t));
      set(l.y, this.way[0], 0, this.way[2]);
      unit(square(l.y, l.n));
      this.carry(l);
      follow(l.curl, 0.75, 20, D);
      l.w = min(1, l.w + D / 0.12);
      return;
    }
    if (g.gait === 'climb' && h.on && (h.x - H[0]) ** 2 + (h.y - H[1]) ** 2 + (h.z - H[2]) ** 2 < (0.46 + h.r) ** 2) {
      // the sole on the bark, the toes up and round it
      set(a0, h.x, h.y, h.z);
      if (l.kind !== 'bark' || dist(a0, l.hx) > 0.03) {
        l.from.set(l.p);
        l.goT = snap ? 9 : D;
        l.hx.set(a0);
      }
      l.kind = 'bark';
      const t = set(a1, h.tx, h.ty, h.tz),
        e = unit(square(set(a2, P[0] - h.x, P[1] - h.y, P[2] - h.z), t)),
        q = cross(a3, t, e),
        side = dot(q, this.L) > 0 ? s : -s,
        ang = clamp(0.11 / h.r, 0.45, 1.2) * side,
        up = t[1] < 0 ? -1 : 1;
      for (let j = 0; j < 3; j++) {
        l.n[j] = e[j] * cos(ang) + q[j] * sin(ang);
        l.to[j] = a0[j] + l.n[j] * (h.r + SOLE * 0.9);
        l.y[j] = t[j] * up * 0.75 + q[j] * side * 0.5;
      }
      const u = smooth(l.goT / 0.17);
      mix(l.p, l.from, l.to, u);
      if (u < 1) for (let j = 0; j < 3; j++) l.p[j] += l.n[j] * 0.2 * u * (1 - u);
      this.carry(l);
      follow(l.curl, clamp(0.05 / h.r, 0.2, 1.2), 20, D);
      l.w = min(1, l.w + D / 0.1);
      return;
    }
    l.kind = 'free';
    l.w = snap ? 0 : max(0, l.w - D / 0.15);
    const k = this.tuck.x,
      F = a0,
      U = this.U,
      o = a1,
      p = k < 0.5 ? LEG.long : LEG.half,
      n = k < 0.5 ? LEG.half : LEG.up,
      u = k < 0.5 ? k * 2 : k * 2 - 1;
    let dn = lerp(p[0], n[0], u),
      fw = lerp(p[1], n[1], u);
    mix(F, qrot(F, 0, this.qP, 0, Z, 0), this.way, 0.25);
    qrot(o, 0, this.qP, 0, set(a2, s * (0.012 - 0.03 * k), 0, 0), 0);
    if (g.gait === 'fly') {
      const c = this.t * 10.5 + (l.i ? PI : 0);
      dn += 0.045 * sin(c);
      fw += 0.055 * cos(c);
    } else {
      dn += l.i ? 0.018 : -0.012;
      fw += (l.i ? -0.02 : 0.022) + 0.012 * sin(this.t * 1.5 + l.i * 2);
    } // he pedals a little
    for (let j = 0; j < 3; j++) T[j] = H[j] - P[j] + F[j] * fw - U[j] * dn + o[j];
    if (snap) {
      l.x.set(T);
      l.v.fill(0);
    } else swung(l.x, l.v, T, LEG.free, D);
    for (let j = 0; j < 3; j++) l.p[j] = P[j] + l.x[j];
    follow(l.curl, 0.55, 8, D);
    follow(l.point, 0.75 - 0.25 * k, 8, D);
  }
  carry(l) {
    for (let j = 0; j < 3; j++) {
      const x = l.p[j] - this.P[j];
      l.v[j] = this.snap ? 0 : clamp((x - l.x[j]) / this.D, -6, 6);
      l.x[j] = x;
    }
  } // so that the foot goes on from here when it lets go
  // the place to stand at (x, z): the top of the branch, or the ground
  under(l, limb, x, z, o) {
    if (!limb) return set(o, x, this.ground(x, z), z);
    const { p, t, r } = l.line,
      u = ((x - p[0]) * t[0] + (z - p[2]) * t[2]) / (t[0] * t[0] + t[2] * t[2] || 1e-6);
    return set(o, p[0] + t[0] * u, p[1] + t[1] * u + r / sqrt(max(0.05, 1 - t[1] * t[1])), p[2] + t[2] * u);
  }
  // by how much the hips would have to come down for this leg to stand at p (the sole); rise: how much higher they will be by then
  strain(l, p, rise, x = l.H[0], z = l.H[2]) {
    const m = (this.T1 + this.T2) * 0.985,
      q = m * m - (p[0] - x) ** 2 - (p[2] - z) ** 2;
    return q <= 0 ? 9 : l.H[1] + rise - this.low.x - p[1] - SOLE - sqrt(q);
  }
  // where the next step goes: so far ahead as the leg will reach there, up the hill and down
  land(l, limb, hx, hz, V, left, ahead) {
    const x = hx + V.x * left,
      z = hz + V.z * left,
      rise = this.under(l, limb, x, z, l.to)[1] - this.under(l, limb, hx, hz, T)[1],
      X = l.H[0] + V.x * left,
      Z = l.H[2] + V.z * left;
    let a = 0,
      b = 1;
    for (let n = 0; n < 5; n++) {
      const k = n ? (a + b) / 2 : 1;
      this.under(l, limb, x + V.x * ahead * k, z + V.z * ahead * k, l.to);
      if (this.strain(l, l.to, rise, X, Z) <= 0.004) {
        a = k;
        if (!n) break;
      } else b = k;
    }
    this.under(l, limb, x + V.x * ahead * a, z + V.z * ahead * a, l.to);
  }
  // feet that carry him: one stands still while the other goes on; on a branch both keep to its line
  tread(l, h) {
    const { b, D, snap } = this,
      s = l.s,
      sp = this.sp,
      limb = h.on,
      W = this.way,
      go = sp > 0.22,
      lx = W[2],
      lz = -W[0],
      V = b.vel,
      cr = this.g.crouch || 0,
      duty = lerp(0.64, 0.4, clamp(sp / 4, 0, 1)),
      cycle = (2 * (0.28 + 0.1 * sp)) / max(sp, 0.25),
      f0 = (b.ph || 0) / TAU + (l.i ? 0.5 : 0),
      f = f0 - floor(f0); // f: 0 = this foot comes down
    if (limb) {
      set(l.line.p, h.x, h.y, h.z);
      set(l.line.t, h.tx, h.ty, h.tz);
      l.line.r = h.r;
    }
    const apart = limb ? 0.004 : lerp(0.075, 0.045, clamp(sp / 2.5, 0, 1)) + 0.03 * cr,
      hx = b.pos.x + lx * apart * s,
      hz = b.pos.z + lz * apart * s;
    if (l.kind !== 'tread') {
      l.kind = 'tread';
      l.f = f;
      if (snap) {
        this.under(l, limb, hx, hz, l.plant);
        l.u = 1;
      } else {
        l.from.set(l.p);
        l.from[1] -= SOLE;
        l.u = 0;
        l.T = 0.12;
      }
    }
    if (go) {
      if (l.u < 1 && !l.T && f < l.f - 0.5) {
        l.plant.set(l.to);
        l.u = 1;
      } else if (
        l.u >= 1 &&
        (f >= duty ||
          this.strain(l, l.plant, 0) > 0.006 ||
          (l.H[0] - l.plant[0]) ** 2 + (l.H[1] - l.plant[1] - SOLE) ** 2 + (l.H[2] - l.plant[2]) ** 2 < 0.0169 ||
          l.H[1] < l.plant[1] + SOLE - 0.02)
      ) {
        l.u = 0;
        l.from.set(l.plant);
        l.T = 0;
        l.f0 = min(f, 0.75);
      } // no longer than the leg reaches: uphill and downhill the steps are short
      if (l.u < 1) {
        const left = l.T ? l.T * (1 - l.u) : (1 - f) * cycle,
          ahead = min(0.22, (sp * duty * cycle) / 2) / max(sp, 0.1);
        this.land(l, limb, hx, hz, V, left, ahead);
        l.u = l.T ? min(1, l.u + D / l.T) : clamp((f - l.f0) / (1 - l.f0), 0, 0.999);
        if (l.u >= 1) l.plant.set(l.to);
      }
    } else {
      if (l.u < 1 && !l.T) {
        l.from.set(l.p);
        l.from[1] -= SOLE;
        l.u = 0;
        l.T = 0.2;
      } // he stops: this step ends here
      const home = limb ? (l.i ? -0.075 : 0.075) : 0;
      this.under(l, limb, hx + W[0] * home, hz + W[2] * home, T);
      if (
        l.u >= 1 &&
        (dist(l.plant, T) > (limb ? 0.07 : 0.09) || this.strain(l, l.plant, 0) > 0.006) &&
        this.leg[1 - l.i].u >= 1
      ) {
        l.u = 0;
        l.from.set(l.plant);
        l.T = 0.2;
      }
      if (l.u < 1) {
        l.to.set(T);
        l.T = l.T || 0.2;
        l.u = min(1, l.u + D / l.T);
        if (l.u >= 1) l.plant.set(l.to);
      }
    }
    l.f = f;
    const u = l.u,
      up = u < 1 ? sin(PI * u) : 0,
      c = cos(0.16 * s),
      n = sin(0.16 * s);
    if (u < 1) mix(l.p, l.from, l.to, lerp(u, smooth(u), 0.72));
    else l.p.set(l.plant);
    l.p[1] += SOLE + (0.045 + 0.018 * min(sp, 4)) * up;
    set(l.y, W[0] * c + lx * n, 0, W[2] * c + lz * n);
    set(l.n, -0.85 * this.gx.x, 1, -0.85 * this.gz.x);
    unit(l.n);
    if (!limb) unit(square(l.y, l.n));
    else {
      set(l.n, 0, 1, 0);
      const t = l.line.t,
        k = t[0] * l.y[0] + t[2] * l.y[2] < 0 ? -1 : 1;
      mix(l.y, l.y, set(a1, t[0] * k, t[1] * k, t[2] * k), 0.6);
      unit(square(l.n, t));
    }
    l.y[1] -= 0.5 * up * (u < 0.6 ? 1 : 0.2);
    this.carry(l);
    follow(l.curl, limb ? (u < 1 ? 0.25 : 0.75) : u < 1 ? 0.4 : 0.02, 22, D);
    l.w = snap ? 1 : min(1, l.w + D / 0.1);
  }

  // ================================================================ 4: the body hangs where its arms reach
  hang() {
    for (const a of this.arm) {
      a.spin0 = a.spin;
      a.was.set(a.q);
      a.d0.set(a.d1);
      a.p0.set(a.p1);
    }
    const keep = exp(-11 * this.D),
      t = this.tug,
      B = this.base;
    B.set(this.P);
    if (this.snap) t.fill(0);
    else {
      for (let j = 0; j < 3; j++) this.shove(j, t[j] * keep);
      this.place();
    } // what the arms pulled him over in the last tick goes away softly

    if (this.onFoot) {
      this.tugV.fill(0);
      for (let j = 0; j < 3; j++) t[j] = this.P[j] - B[j]; // standing: the hips come down until both feet that stand are in reach
      let need = 0;
      this.low.x = min(this.low.x, 0.12);
      const was = this.low.x,
        v = this.low;
      for (const l of this.leg) if (l.u >= 1) need = max(need, min(0.12, this.strain(l, l.plant, 0) + was));
      if (this.snap) {
        v.x = need;
        v.v = 0;
      } else {
        follow(v, need, 20, this.D);
        const m = 0.9 * this.D;
        v.x = clamp(v.x, was - m, was + m);
      }
      this.P[1] -= v.x;
      for (const m of this.leg) m.H[1] -= v.x;
      this.place(); // softly: never a jolt
    } else {
      this.low.x = this.low.v = 0;
      for (let n = 0; n < 6; n++) {
        let worst = 0;
        for (const a of this.arm) {
          if (!a.on) continue;
          const e = this.reachOut(a);
          if (abs(e) <= 1e-4) continue;
          worst = max(worst, abs(e));
          unit(set(a0, a.W[0] - a.S[0], a.W[1] - a.S[1], a.W[2] - a.S[2]));
          for (let j = 0; j < 3; j++) {
            this.shove(j, a0[j] * e * 1.01);
          }
          this.place();
        }
        if (worst < 1e-4) break;
      }
      // he is heavy: a hold that comes as a surprise pulls him over quickly, but in no single tick. Till then the arm is stretched and the hand not quite there
      const v = this.tugV;
      for (let j = 0; j < 3; j++) a4[j] = this.P[j] - B[j] - t[j] - v[j];
      const n = len(a4),
        most = this.arm.every((a) => !a.on || a.home) ? 0.036 : 0.026;
      if (!this.snap && n > most) {
        for (let j = 0; j < 3; j++) this.shove(j, a4[j] * (most / n - 1));
        this.place();
      }
      for (let j = 0; j < 3; j++) {
        const x = this.P[j] - B[j];
        v[j] = this.snap ? 0 : x - t[j];
        t[j] = x;
      }
    }
    for (const a of this.arm) this.reachOut(a);
  }
  shove(j, k) {
    this.P[j] += k;
    for (const a of this.arm) if (!a.on) a.p[j] += k * (1 - a.fix); // a free hand goes with the body, but for one that closes on its hold
    for (const l of this.leg) {
      l.H[j] += k;
      if (l.kind === 'free') l.p[j] += k;
    }
  }
  // shoulder, elbow and wrist for the hook of the fingers at a.p; → how far it is out of reach
  reachOut(a) {
    const s = a.s,
      S = a.S,
      qC = this.qC,
      U = this.U,
      F = this.F,
      o = this.L,
      c = a0,
      d = a.D,
      p = a.pole;
    qrot(c, 0, qC, 0, this.rig.restT, a.clav * 3);
    for (let j = 0; j < 3; j++) c[j] += this.pC[j];
    // the shoulder travels with the arm: far up over the head, a little forward and out
    qrot(a1, 0, qC, 0, a.out, 0);
    for (let j = 0; j < 3; j++) d[j] = a.p[j] - c[j] - a1[j];
    const far = len(d),
      up = dot(unit(d), U),
      go =
        (0.012 + 0.048 * smooth((far - 0.42) / 0.33)) * (up < 0 ? 1 + 0.75 * up : 1) +
        (a.on ? 0.012 * clamp(this.g.pull || 0, 0, 1) : 0);
    for (let j = 0; j < 3; j++) a3[j] = a1[j] + d[j] * go;
    unit(a3);
    qbetween(q0, 0, a1[0], a1[1], a1[2], a3[0], a3[1], a3[2]);
    qmul(a.qc, 0, qC, 0, this.R0.q, a.clav * 4);
    qmul(a.qc, 0, q0, 0, a.qc, 0);
    for (let j = 0; j < 3; j++) {
      S[j] = c[j] + a3[j] * a.cl;
      d[j] = a.p[j] - S[j];
    }
    this.roomy(a, d);
    unit(d);
    this.elbow(a);
    // the hand on the wood, and the forearm that fits it best: the upper arm turns with it
    const hold = a.w > 0,
      live = a.on || a.signed === 'next';
    let spin = 0;
    if (hold) {
      if (live) {
        if (!a.held) a.lg[0] = 99;
        for (let j = 0; j < 3; j++) a4[j] = a.to[j] - S[j];
        this.grip(a, unit(a4));
      } // a hand that has let go keeps the turn it had, and loses it
      frame(q0, d, set(a1, -p[0], -p[1], -p[2]));
      qmul(q1, 0, q0, 0, this.rig.restR, a.ha * 4);
      qmulInv(q2, 0, q1, 0, a.qh, 0);
      spin = clamp(twistOf(q2) * 0.45, -1.05, 1.05) * a.w;
    }
    a.spin = this.snap ? spin : a.spin0 + (spin - a.spin0) * (1 - exp(-20 * this.D));
    if (abs(a.spin) > 1e-4) {
      qaxis(q0, 0, d[0], d[1], d[2], a.spin);
      qrot(p, 0, q0, 0, p, 0);
    }
    // a free hand is stiff on its forearm, so elbow to hook is one piece; a hand that holds has its own turn. Between the two: the turn half way, and the wrist where that puts it
    a.held = hold;
    let miss = 0;
    const w = smooth(a.w);
    if (w < 1) this.freeArm(a, S, p, q3);
    for (let n = hold ? 0 : 2; n < 3; n++) {
      if (!hold) a.q.set(q3);
      else if (w >= 1) {
        a.q.set(a.qh);
      } else {
        const v = live ? between(a0, q3, a.qh, a.lg) : a.lg;
        qexp(q0, 0, v[0] * w, v[1] * w, v[2] * w);
        qmul(a.q, 0, q3, 0, q0, 0);
      }
      if (!this.snap) {
        const g = qangle(a.was, 0, a.q, 0),
          most = 20 * this.D;
        if (g > most) qlerp(a.q, 0, a.was, 0, a.q, 0, most / g);
      } // a wrist is quick, but not that quick; the hold stays where it is whatever its turn
      qrot(a1, 0, a.q, 0, this.middle(a, a1), 0);
      for (let j = 0; j < 3; j++) a.W[j] = a.p[j] - a1[j];
      miss = this.two(a, S, a.W, p);
      if (n === 2 || !live) break;
      for (let j = 0; j < 3; j++) {
        a0[j] = a.to[j] - a.E[j];
        a4[j] = a.to[j] - S[j];
      }
      unit(a0);
      unit(a4);
      for (let j = 0; j < 3; j++) a4[j] = a0[j] * 0.62 + a4[j] * 0.38;
      this.grip(a, unit(a4)); // the wrist bends less when the hand comes from the elbow, not the shoulder
    }
    if (w >= 1) {
      this.freeArm(a, S, p, q3);
      between(a0, q3, a.q, a.lg);
    } // ready to let go
    return miss;
  }
  // a free hand never comes nearer to its own shoulder than an arm can fold, or the upper arm would spin about itself: it goes by the outside and the front
  roomy(a, d) {
    const least = 0.26,
      far = len(d);
    if ((a.on && a.goT >= a.goD) || far >= least) return;
    const k = (least - far) * 1.6;
    for (let j = 0; j < 3; j++) d[j] += (this.L[j] * a.s * 0.75 + this.F[j] * 0.65) * k;
    const n = least / (len(d) || 1e-6);
    for (let j = 0; j < 3; j++) {
      d[j] *= n;
      a.p[j] = a.S[j] + d[j];
    }
  }
  // where the elbow points, for every way the arm can point, without a place where it jumps: one direction (E0 for an arm along A0),
  // carried over to the arm's own direction by the smallest turn, then turned about the arm by a smooth amount. Fitted to 16 arms
  // of gibbons and people (up: out and ahead; in front: down; out: down and back; hanging: back and out); the only bad place is A0's opposite, through his own back
  elbow(a) {
    const d = a.D,
      s = a.s,
      x = dot(d, this.L) * s,
      y = dot(d, this.U),
      z = dot(d, this.F),
      [ax, ay, az] = A0,
      [ex, ey, ez] = E0,
      k = (ex * x + ey * y + ez * z) / max(0.04, 1 + ax * x + ay * y + az * z),
      px = ex - k * (ax + x),
      py = ey - k * (ay + y),
      pz = ez - k * (az + z);
    let t =
        -0.455 * x -
        0.929 * y +
        0.01 * z +
        1.165 * y * z +
        0.412 * x * y +
        0.03 * x * z -
        0.802 * z * z -
        0.006 * y * y,
      qx = px,
      qy = py,
      qz = pz;
    const turned = (a) => {
      const c = cos(a),
        n = sin(a),
        X = qx * c + (y * qz - z * qy) * n,
        Y = qy * c + (z * qx - x * qz) * n;
      qz = qz * c + (x * qy - y * qx) * n;
      qx = X;
      qy = Y;
    };
    turned(t);
    const D0 = a.d0,
      P0 = a.p0;
    if (!this.snap) {
      // from where it was in the last tick, carried along with the arm, it turns there no faster than an arm does
      const m = (P0[0] * x + P0[1] * y + P0[2] * z) / max(0.04, 1 + D0[0] * x + D0[1] * y + D0[2] * z),
        ox = P0[0] - m * (D0[0] + x),
        oy = P0[1] - m * (D0[1] + y),
        oz = P0[2] - m * (D0[2] + z),
        n = x * (oy * qz - oz * qy) + y * (oz * qx - ox * qz) + z * (ox * qy - oy * qx);
      t = atan2(n, ox * qx + oy * qy + oz * qz);
      qx = ox;
      qy = oy;
      qz = oz;
      turned(clamp(t * (1 - exp(-13 * this.D)), -9 * this.D, 9 * this.D));
    }
    set(a.d1, x, y, z);
    unit(set(a.p1, qx, qy, qz));
    for (let j = 0; j < 3; j++) a.pole[j] = this.L[j] * s * qx + this.U[j] * qy + this.F[j] * qz;
    unit(square(a.pole, d));
  }
  // two bones from S to W, the elbow toward p; → how much too far W is
  two(a, S, W, p) {
    const L1 = this.L1,
      L2 = this.L2,
      u = set(a2, W[0] - S[0], W[1] - S[1], W[2] - S[2]),
      far = len(u),
      most = (L1 + L2) * 0.9992,
      d = clamp(far, 0.075, most);
    unit(u);
    const q = (L1 * L1 - L2 * L2 + d * d) / (2 * d),
      h = sqrt(max(0, L1 * L1 - q * q)),
      e = unit(square(set(a3, p[0], p[1], p[2]), u)),
      E = a.E;
    for (let j = 0; j < 3; j++) E[j] = S[j] + u[j] * q + e[j] * h;
    cross(ax, e, u);
    hinged(a.qu, set(a1, E[0] - S[0], E[1] - S[1], E[2] - S[2]));
    hinged(a.qf, set(a1, S[0] + u[0] * d - E[0], S[1] + u[1] * d - E[1], S[2] + u[2] * d - E[2]));
    return far > most ? far - most : far < 0.1 ? far - 0.1 : 0;
  }
  // the turn (q) of a hand that holds nothing, with its hook at a.p
  freeArm(a, S, p, q) {
    qaxis(q0, 0, 0, 1, 0, a.roll.x * a.s);
    qmul(q0, 0, this.rig.restR, a.ha * 4, q0, 0);
    turnBy(q0, 1, 0, 0, a.bend.x);
    qrot(a1, 0, q0, 0, this.middle(a, a1), 0);
    a1[1] += this.L2;
    const L1 = this.L1,
      L2 = len(a1);
    qbetween(q1, 0, 0, 1, 0, a1[0], a1[1], a1[2]);
    q1[3] = -q1[3]; // a1: from the elbow to the hook, in the forearm's axes
    const u = set(a2, a.p[0] - S[0], a.p[1] - S[1], a.p[2] - S[2]),
      d = clamp(len(u), abs(L1 - L2) + 0.06, (L1 + L2) * 0.999);
    unit(u);
    const k = (L1 * L1 - L2 * L2 + d * d) / (2 * d),
      h = sqrt(max(0, L1 * L1 - k * k)),
      e = unit(square(set(a3, p[0], p[1], p[2]), u));
    cross(ax, e, u);
    for (let j = 0; j < 3; j++) a4[j] = u[j] * (d - k) - e[j] * h;
    hinged(q, a4);
    qmul(q, 0, q, 0, q1, 0);
    qmul(q, 0, q, 0, q0, 0);
    return qnorm(q, 0);
  }
  // the middle of the branch in the hand's own axes (gibbon.json `hook`); for a palm on bark: the palm
  middle(a, o) {
    const w = smooth(a.w),
      z0 = 0.038,
      z1 = clamp(a.r, 0.012, 0.1) + 0.008,
      H = this.hook * this.hook,
      y0 = sqrt(H - z0 * z0),
      palm = a.kind === 'palm',
      y1 = palm ? 0.072 : sqrt(H - z1 * z1);
    return set(o, 0, lerp(y0, y1, w), lerp(z0, palm ? 0.011 : z1, w));
  }
  // the turn of a hand that holds: the fingers go over the branch at right angles, as far as the wrist allows
  grip(a, d) {
    const t = a.t,
      y = a1;
    if (a.kind === 'palm') {
      const n = a.rad,
        up = t[1] < 0 ? -1 : 1,
        s = cross(a2, t, n),
        k = dot(s, this.L) > 0 ? a.s : -a.s;
      for (let j = 0; j < 3; j++) y[j] = t[j] * up * 0.8 - s[j] * k * 0.55;
      frame(a.qh, y, set(a4, -n[0], -n[1], -n[2]));
      return;
    }
    const c = dot(d, t),
      w = max(0, abs(c) - 0.6) * 1.6,
      f = this.F,
      q = dot(f, t);
    for (let j = 0; j < 3; j++) y[j] = d[j] - t[j] * c * 0.8 + (f[j] - t[j] * q) * w;
    unit(y);
    cross(a3, set(a2, t[0] * a.sign, t[1] * a.sign, t[2] * a.sign), y);
    this.middle(a, a4);
    const tilt = atan2(a4[2], a4[1]);
    frame(a.qh, y, a3);
    turnBy(a.qh, 1, 0, 0, -tilt); // the middle of the branch, not the knuckles, lies straight on from the wrist
  }

  // ================================================================ 5: legs, head, and everything into the pose
  legOf(l) {
    const H = l.H,
      P = l.p,
      K = l.K,
      p = a3,
      L1 = this.T1,
      L2 = this.T2,
      ko = this.onFoot ? 0.42 : this.g.gait === 'climb' ? 0.95 : 0.22,
      u = set(a2, P[0] - H[0], P[1] - H[1], P[2] - H[2]),
      far = len(u),
      d = clamp(far, 0.075, (L1 + L2) * 0.998);
    unit(u);
    l.miss = far - d;
    // the knee: ahead with the leg down, up with the leg ahead, down with the leg behind (carried over by the smallest turn, as elbow()), and a little out
    qrot(a0, 0, this.qP, 0, Z, 0);
    qrot(a1, 0, this.qP, 0, Y, 0);
    const k0 = dot(a0, u) / max(0.04, 1 - dot(a1, u));
    for (let j = 0; j < 3; j++) p[j] = a0[j] - k0 * (u[j] - a1[j]);
    qrot(a1, 0, this.qP, 0, set(a0, l.s * ko, 0, 0), 0);
    square(a1, u);
    for (let j = 0; j < 3; j++) p[j] += a1[j];
    const q = (L1 * L1 - L2 * L2 + d * d) / (2 * d),
      h = sqrt(max(0, L1 * L1 - q * q)),
      e = unit(square(p, u));
    for (let j = 0; j < 3; j++) {
      P[j] = H[j] + u[j] * d;
      K[j] = H[j] + u[j] * q + e[j] * h;
    }
    cross(ax, e, u);
    hinged(l.qt, set(a0, K[0] - H[0], K[1] - H[1], K[2] - H[2]));
    hinged(l.qs, set(a0, P[0] - K[0], P[1] - K[1], P[2] - K[2]));
    qmul(l.q, 0, l.qs, 0, this.rig.restR, l.ft * 4);
    turnBy(l.q, 1, 0, 0, l.point.x);
    if (l.w > 0) {
      frame(q1, l.y, set(a0, -l.n[0], -l.n[1], -l.n[2]));
      turnBy(q1, 1, 0, 0, this.flat);
      qlerp(l.q, 0, l.q, 0, q1, 0, smooth(l.w));
    }
    if (!this.snap) qlerp(l.q, 0, l.qw, 0, l.q, 0, 1 - exp(-34 * this.D));
    l.qw.set(l.q);
  }
  gaze() {
    const { g, D, snap } = this,
      L = this.life,
      N = g.next,
      W = this.way;
    T.set(W);
    T[1] = g.gait === 'climb' ? 0.35 : this.onFoot ? -0.12 : -0.02;
    if (N) {
      unit(set(a1, N.x - this.M[0], N.y - this.M[1] - 0.1, N.z - this.M[2]));
      mix(T, T, a1, 0.55 * smooth((0.9 - N.in) / 0.3) * ramp(N.in, 0.05, 0.2));
      T[1] = clamp(T[1], -0.7, 0.75);
    } else if (this.still > 0.5) {
      const c = cos(L.yaw),
        s = sin(L.yaw);
      set(T, W[0] * c + W[2] * s, L.pitch * 0.7, W[2] * c - W[0] * s);
    }
    unit(T);
    if (snap) {
      this.look.set(T);
      this.lookV.fill(0);
    } else swung(this.look, this.lookV, T, this.still > 0.5 ? 16 : 11, D);
    cross(a3, Y, this.look);
    if (len(a3) < 0.2) cross(a3, Y, W);
    cross(a4, this.look, unit(a3));
    frame(q0, a4, this.look);
    qmulInv(q1, 0, this.qC, 0, q0, 0);
    qlog(a0, 0, q1, 0);
    const n = len(a0) || 1e-9,
      k = n > 1.5 ? (1.5 + 0.75 * Math.tanh((n - 1.5) / 0.75)) / n : 1;
    for (let j = 0; j < 3; j++) a0[j] *= k;
    const h = this.turnH;
    if (snap) {
      h.set(a0);
      this.turnV.fill(0);
    } else swung(h, this.turnV, a0, 30, D); // as far as a neck goes; where he would have to look over his own back it comes round the front
    qexp(this.qHead, 0, h[0] * 0.55, h[1] * 0.55, h[2] * 0.55);
    qexp(this.qNeck, 0, h[0] * 0.45, h[1] * 0.45, h[2] * 0.45);
    // an arm that goes up close by: the head makes room for it, the neck to the other side and the head upright on it
    let side = 0;
    for (let j = 0; j < 3; j++) T[j] = this.M[j] + this.U[j] * 0.15 + this.F[j] * 0.015;
    for (const a of this.arm) side += a.s * ramp(min(near(T, a.S, a.E), near(T, a.E, a.W)), 0.135, 0.075);
    follow(this.room, 0.62 * side, snap ? 1e3 : 16, D);
    if (abs(this.room.x) > 1e-3) {
      turnBy(this.qNeck, 0, 0, 1, this.room.x);
      qaxis(q4, 0, 0, 0, 1, -this.room.x);
      qmul(this.qHead, 0, q4, 0, this.qHead, 0);
    }
  }
  write() {
    const { rig } = this,
      O = this.before,
      B = this.bones,
      r = O.r,
      R = rig.restR;
    this.before = this.out;
    this.out = O;
    r.set(R);
    O.p.set(this.P);
    const put = (i, q) => r.set(q, i * 4),
      local = (i, world, parent) => {
        qmulInv(q0, 0, parent, 0, world, 0);
        put(i, qnorm(q0, 0));
      },
      bent = (i, x) => {
        qaxis(q1, 0, 1, 0, 0, x);
        qmul(r, i * 4, R, i * 4, q1, 0);
      };
    put(B.hips, this.qP);
    for (const i of B.spine) put(i, this.third);
    put(B.neck, this.qNeck);
    put(B.head, this.qHead);
    for (const a of this.arm) {
      local(a.clav, a.qc, this.qC);
      local(a.up, a.qu, a.qc);
      local(a.fo, a.qf, a.qu);
      local(a.ha, a.q, a.qf);
      a.ut = this.spread(a.up, -0.6, a.tw, a.ut, r);
      a.tau = this.spread(a.ha, 0.55, a.ft, a.tau, r);
      this.fingers(a, bent);
    }
    for (const l of this.leg) {
      const c = l.curl.x;
      local(l.th, l.qt, this.qP);
      local(l.sh, l.qs, l.qt);
      local(l.ft, l.q, l.qs);
      bent(l.toe, 0.55 * c);
      bent(l.tip, 0.9 * c);
      bent(l.big, 0.5 * c);
      bent(l.bigTip, 0.8 * c);
    }
    rig.fk(O, this.G, this.all);
    if (this.snap) this.before.copy(O);
  }
  // what a long bone turns about itself is shared out along the skin: `share` of the turn of bone i goes to the helper bone `at`
  spread(i, share, at, was, r) {
    const R = this.rig.restR;
    qmulInv(q1, 0, R, i * 4, r, i * 4);
    let w = twistOf(q1);
    if (!this.snap) {
      while (w - was > PI) w -= TAU;
      while (w - was < -PI) w += TAU;
      if (abs(w) > 4) w = wrap(w);
    }
    qaxis(q2, 0, 0, 1, 0, w * share);
    qmul(r, at * 4, R, at * 4, q2, 0);
    return w;
  }
  // the fingers: every joint as far as its piece lies against the wood. curl 0 open, 1 round it; with nothing in the hand: a loose hook
  fingers(a, bent) {
    const k = a.curl.x,
      w = smooth(a.w),
      palm = a.kind === 'palm',
      cz = clamp(a.r, 0.012, 0.1) + 0.008,
      cy = sqrt(max(0, this.hook * this.hook - cz * cz)),
      about = clamp(0.02 / a.r, 0.05, 0.5);
    for (let n = 0; n < 4; n++) {
      const f = this.f[n],
        round = clamp(a.r, 0.012, 0.1) + f.thick[0];
      let y = f.knuckle[1],
        z = f.knuckle[2],
        dir = 0;
      for (let j = 0; j < 3; j++) {
        let want = j ? about : 0.02;
        if (!palm) {
          const dy = cy - y,
            dz = cz - z,
            d = sqrt(dy * dy + dz * dz),
            L = f.joints[j],
            c = (d * d + L * L - round * round) / (2 * d * L);
          want = clamp(
            atan2(dz, dy) - (c > -1 && c < 1 ? Math.acos(c) : d > round ? Math.asin(round / d) : PI / 2) - dir,
            j ? 0 : -0.5,
            j ? 1.85 : 1.5,
          );
          if (j === 2 && d > round * 1.6) want = max(want, 0.5);
        } // from this joint the direction that ends on the circle of the branch, or touches it
        dir += want;
        y += cos(dir) * f.joints[j];
        z += sin(dir) * f.joints[j];
        const i = a.fingers[n][j],
          loose = (j === 0 ? 0.48 + 0.1 * n : j === 1 ? 0.88 + 0.08 * n : 0.64) * k;
        bent(i, lerp(loose, want * min(1, 0.25 + 0.75 * k), w) - this.lean[i]);
      }
    }
    for (let j = 0; j < 3; j++) bent(a.thumb[j], (j ? 0.32 : 0.12) * (0.4 + 0.8 * w * k));
  }
}
