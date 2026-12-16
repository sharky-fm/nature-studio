// The squirrel's movement: from body.sq (swarm/squirrel/CONTRACT.md, js/move/squirrel.js) to the turn of every bone, 60 times a second,
// without a picture. Nothing is captured: every pose is worked out on the very skin he runs on, so that the feet are in the bark.
//
//   const B = new SquirrelBody({ rig, bark, world });   rig: new Rig(squirrel.json) (js/anim/skeleton.js);  bark: the Skin of the rules (js/move/squirrel-skin.js: wood, ground and trunks in one; touch), or the Bark of a
//                                                       close tree alone (project), then world.support is the ground; without either he stands on a plane
//   B.update(body, { dt, snap, t }, events)             body: pos, vel, yaw, state and sq, read only. sq.foot may be missing: then he plans his own steps from phase, stride and speed
//   B.out.r, B.out.p   the pose: local turns, the hips in world space;   B.G   every bone in world space;   B.before   the tick before;   B.leg   his feet;   B.ear, B.blink, B.acorn
//
// One tick, in order:
//   1 frame   up, face and left of the body, calmed (the bark has valleys where up turns by 30 degrees in 3 cm); the skin under hips, middle and shoulders
//   2 posture how high and how far apart hips and shoulders are: plans for every gait (squirrel-plans.js), one running into the next (Ease)
//   3 feet    in the bark (they stay there), on the way to the next place, or free
//   4 spine   hips and shoulders go where the feet that hold can reach; five joints in an even arch between them
//   5 legs    two bones and a hinge, solved exactly; the long foot rolls up over its pads; toes bent until each one lies on the skin
//   6 head    level and looking, in jerks with stillness between; ears, lids, jaw, whiskers
//   7 tail    ten bones on springs, after a line that belongs to the gait (squirrel-tail.js)
import { SQUIRREL } from '../move/squirrel-size.js';
import { Pose, Globals } from './skeleton.js';
import {
  plan,
  beats,
  N_PLAN,
  HA,
  HH,
  SA,
  SH,
  ARCH,
  UPRIGHT,
  LIFT_F,
  LIFT_H,
  ROLL_F,
  ROLL_H,
  WIDE,
  HEAD,
  FOLD,
  SLIDE,
} from './squirrel-plans.js';
import { Tail } from './squirrel-tail.js';
import { V, Q4, dot, set, len, unit, cross, add, dist, mix, square, frame, fromAxes } from './squirrel-frame.js';
import { follow } from './blend.js';
import { Gait, WAIT } from '../move/squirrel-gait.js';
import { carry, spin } from '../move/squirrel-skin.js';
import {
  qmul,
  qmulInv,
  qrot,
  qrotInv,
  qnorm,
  qlerp,
  qaxis,
  qlog,
  qexp,
  qpart,
  qangle,
  qbetween,
  clamp,
  smooth,
  ramp,
  lerp,
} from './quat.js';

const { sqrt, abs, sin, cos, atan2, acos, min, max, PI, exp, floor, ceil } = Math;
const t0 = V(),
  t1 = V(),
  t2 = V(),
  t3 = V(),
  t4 = V(),
  t5 = V(),
  P0 = { x: 0.5, y: 0.5, z: 0.5 },
  q0 = Q4(),
  q1 = Q4(),
  q2 = Q4(),
  q3 = Q4(),
  EX = V(1, 0, 0),
  UPW = V(0, 1, 0);
const turnX = (q, i, a) => {
  qaxis(q3, 0, 1, 0, 0, a);
  return qmul(q, i, q, i, q3, 0);
};
const calm = (o, to, k, n = 3) => {
  for (let j = 0; j < n; j++) o[j] += (to[j] - o[j]) * k;
  return o;
};

// The ground he is on: the skin of a close tree, or the earth
export class Skin {
  constructor(bark, world) {
    this.bark = bark;
    this.world = world;
    this.o = { x: 0.5, y: 0.5, z: 0.5, nx: 0.5, ny: 1.5, nz: 0.5, limb: 0, s: 0.5, r: 0.5, d: 0.5 };
    this.earth = false;
    this.SUP = { y: 0, surf: null };
    this.base = V();
    this.out = V(0, 1, 0);
  }
  height(x, z, y) {
    return this.world?.support ? this.world.support(x, z, y + 0.15, y + 0.15, this.SUP).y : this.base[1];
  }
  // how far a point is outside the skin (below 0: in it), roughly and quickly
  deep(x, y, z) {
    const B = this.bark;
    if (!B || !B.field) return 9;
    const d = B.field(x, y, z);
    if (B.limb < 0) return 9;
    const g = sqrt(B.gx * B.gx + B.gy * B.gy + B.gz * B.gz);
    return g > 1 ? d / g : d;
  }
  // the nearest place of the skin for p: into at and n; → how far p is off it
  at(p, at, n) {
    const o = this.o;
    P0.x = p[0];
    P0.y = p[1];
    P0.z = p[2];
    if (this.bark && (this.bark.touch ? this.bark.touch(P0, o) : !this.earth && this.bark.project(P0, o))) {
      set(at, o.x, o.y, o.z);
      set(n, o.nx, o.ny, o.nz);
      return (p[0] - o.x) * o.nx + (p[1] - o.y) * o.ny + (p[2] - o.z) * o.nz < 0 ? -abs(o.d) : abs(o.d);
    }
    if (this.earth && this.world?.support) {
      const e = 0.02,
        h = this.height(p[0], p[2], p[1]);
      set(
        n,
        this.height(p[0] - e, p[2], p[1]) - this.height(p[0] + e, p[2], p[1]),
        2 * e,
        this.height(p[0], p[2] - e, p[1]) - this.height(p[0], p[2] + e, p[1]),
      );
      unit(n);
      set(at, p[0], h, p[2]);
      return p[1] - h;
    }
    const d = dot(p, this.out) - dot(this.base, this.out);
    set(at, p[0], p[1], p[2]);
    add(at, this.out, -d);
    set(n, this.out[0], this.out[1], this.out[2]);
    return d; // nothing known: the plane under his middle
  }
}

// Numbers that go from one plan to another without a jump: what was shown goes over into the new ones with the speed it had (the inertial cousin of blend.js, for plain numbers)
class Ease {
  constructor(n) {
    this.n = n;
    this.off = new Float64Array(n);
    this.v = new Float64Array(n);
    this.out = new Float64Array(n);
    this.was = new Float64Array(n);
    this.src = new Float64Array(n);
    this.w = 20;
    this.fresh = true;
  }
  step(src, changed, dt, w = 16) {
    const { off, v, out, was, n } = this,
      snap = this.fresh;
    if (changed) this.w = w;
    for (let j = 0; j < n; j++) {
      if (snap) {
        off[j] = v[j] = 0;
      } else if (changed) {
        const sv = (src[j] - this.src[j]) / dt;
        off[j] = out[j] + (out[j] - was[j]) - src[j];
        v[j] = clamp((out[j] - was[j]) / dt - 0 * sv, -6, 6);
      } else {
        const e = exp(-this.w * dt),
          c = v[j] + this.w * off[j];
        off[j] = (off[j] + c * dt) * e;
        v[j] = (v[j] - this.w * c * dt) * e;
      }
      was[j] = snap ? src[j] : out[j];
      out[j] = src[j] + off[j];
      this.src[j] = src[j];
    }
    this.fresh = false;
    return out;
  }
}

const NONE = {
  gait: 'sit',
  phase: 0,
  stride: 0.2,
  speed: 0,
  turn: 0,
  bend: 0,
  girth: 1,
  sag: 0,
  alert: 0,
  look: null,
  next: null,
  foot: null,
};
const CYCLIC = { walk: 1, trot: 1, bound: 1 };
const TWISTS = [0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.25, -1.25, 1.6, -1.6],
  LIFT = 0.5,
  RUNNING = [0, 0.27],
  SURPRISE = 0.03,
  STEP = 1 / 120,
  LEG_MAX = SQUIRREL.leg.thigh + SQUIRREL.leg.shin - 0.0006,
  ARM_MAX = SQUIRREL.arm.upper + SQUIRREL.arm.fore - 0.0005;

export class SquirrelBody {
  constructor({ rig, bark = null, world = null }) {
    this.rig = rig;
    this.J = rig.json;
    this.skin = new Skin(bark, world);
    const b = rig.b,
      N = (n) => {
        const i = rig.names.indexOf(n);
        if (i < 0) throw new Error('squirrel.json has no bone ' + n);
        return i;
      };
    this.all = rig.names.map((_, i) => i).filter((i) => i > 0);
    this.out = new Pose(rig);
    this.before = new Pose(rig);
    this.G = new Globals(rig);
    this.R0 = new Globals(rig);
    rig.fk(this.out, this.R0, this.all);
    const P = this.R0.p,
      at = (i) => P.subarray(i * 3, i * 3 + 3); // R0: the pose he was modelled in
    this.spine = [b.spine, b.spine1, b.spine2, b.chest];
    this.chestMid = V(0, 0, 0);
    {
      const a = at(b.lUpperArm),
        c = at(b.chest);
      qrotInv(this.chestMid, 0, this.R0.q, b.chest * 4, set(t0, 0, a[1] - c[1], a[2] - c[2]), 0);
    } // the middle between the shoulder joints, in the chest's axes
    this.leg = [0, 1, 2, 3].map((i) => {
      const s = i % 2 ? 'r' : 'l',
        front = i < 2,
        T = front ? this.J.fingers : this.J.toes,
        side = s === 'l' ? 1 : -1,
        pads = front ? this.J.palmPads : this.J.sole.pads,
        ball = front ? rig.palm : rig.ball;
      return {
        i,
        s: side,
        front,
        a: front ? b[s + 'UpperArm'] : b[s + 'Thigh'],
        b: front ? b[s + 'ForeArm'] : b[s + 'Shin'],
        c: front ? b[s + 'Hand'] : b[s + 'Foot'],
        clav: front ? b[s + 'Clavicle'] : -1,
        L1: front ? rig.upperArm : rig.thigh,
        L2: front ? rig.foreArm : rig.shin,
        max: front ? ARM_MAX : LEG_MAX,
        ball: V(ball[0] * side, ball[1], ball[2]),
        heel: front
          ? V(this.J.wristInHand[0] * side, this.J.wristInHand[1], this.J.wristInHand[2])
          : V(rig.heel[0] * side, rig.heel[1], rig.heel[2]),
        pads: pads.map((p) => V(p[0] * side, p[1], p[2])),
        toes: Object.entries(T).map(([n, v]) => ({
          a: N(`${n}_01_${s}`),
          b: N(`${n}_02_${s}`),
          L: v.joints,
          thick: v.thick[1],
          claw: v.claw,
          fan: ((-v.spread * PI) / 180) * side,
          set: 0.2,
          x: 0.2,
          v: 0,
        })),
        st: 'free',
        p: V(),
        n: V(0, 1, 0),
        d: V(0, 0, 1),
        from: V(),
        fromN: V(0, 1, 0),
        fromD: V(0, 0, 1),
        to: V(),
        toN: V(0, 1, 0),
        toD: V(0, 0, 1),
        u: 0,
        T: 0.1,
        t: 9,
        off: V(),
        offV: V(),
        rel: V(),
        r0: V(),
        r1: V(),
        n1: V(0, 1, 0),
        held: 0,
        gone: 0,
        missed: 0,
        over: 0,
        q: Q4(),
        shown: V(),
        was: V(),
        roll: 0,
        spin: 0,
        H: V(),
        K: V(),
        W: V(),
        hold: 0,
        fan: 0.2,
        on: false,
        tip: false,
        curl: 0.3,
        up: 0,
        pole: V(),
        fresh: true,
      };
    });
    this.tail = new Tail(this);
    this.U = V(0, 1, 0);
    this.F = V(0, 0, 1);
    this.L = V(1, 0, 0);
    this.pos = V();
    this.vel = V();
    this.H = V();
    this.S = V();
    this.hipN = V(0, 1, 0);
    this.shN = V(0, 1, 0);
    this.M = V();
    this.look = V(0, 0, 1);
    this.lookWas = V(0, 0, 1);
    this.mouth = V();
    this.acorn = { on: 0, x: 0, y: 0, z: 0, q: Q4() };
    this.say = { ...NONE };
    this.hipsWas = Q4();
    this.src = new Float64Array(N_PLAN);
    this.E = new Ease(N_PLAN);
    this.chord = [];
    this.table();
    this.setBark(bark);
    this.reset();
  }
  setBark(bark) {
    this.skin.bark = bark;
    const p = () => ({ x: 0.5, y: 0.5, z: 0.5 });
    this.steps = bark?.touch && bark.walk ? new Gait(bark) : null;
    this.me = this.steps
      ? {
          now: bark.contact(),
          c: bark.contact(),
          d: p(),
          n: p(),
          face: p(),
          e: p(),
          w: p(),
          f: { x: 0.5, y: 0.5, z: 0.5, nx: 0.5, ny: 0.5, nz: 0.5 },
        }
      : null;
  }
  reset() {
    this.fresh = true;
    this.seed = 11;
    this.gait = '';
    this.gaitT = 9;
    this.wasGait = '';
    this.E.fresh = true;
    this.base = [0, 0, 0].map(() => ({ x: 0, v: 0 }));
    this.lift = { x: 0, v: 0 };
    this.hold = { x: 0, v: 0 };
    this.dip = { x: 0, v: 0 };
    this.upright = { x: 0, v: 0 };
    this.ran = false;
    this.off = 0;
    this.late = 0;
    this.ranPh = 0;
    this.pull = V();
    this.pullS = V();
    this.offH = V();
    this.offS = V();
    this.roll2 = { x: 0, v: 0 };
    this.life = {
      next: 0.6,
      yaw: 0,
      pitch: 0,
      roll: 0,
      sy: { x: 0, v: 0 },
      sp: { x: 0, v: 0 },
      sr: { x: 0, v: 0 },
      blink: 2.1,
      blinkU: 9,
      ear: 1.3,
      earU: [9, 9],
      sniff: 0,
      munch: 0,
      flick: 1,
      flickU: 9,
      bob: 0,
    };
    this.blink = 0;
    this.jaw = { x: 0, v: 0 };
    this.headQ = Q4();
    this.headFresh = true;
    this.hasAcorn = 0;
    this.down = 0;
    this.t = 0;
    this.curlNow = 0.2;
    this.head = { x: 0, v: 0 };
    for (const l of this.leg) {
      l.st = 'free';
      l.fresh = true;
      l.off.fill(0);
      l.offV.fill(0);
      l.t = 9;
      l.on = false;
      for (const f of l.toes) {
        f.x = 0.2;
        f.v = 0;
      }
    }
    this.tail.reset();
  }
  chance() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  } // the same every time

  // how long and how steep the line from the hips to the shoulders is for an even bend k of the five joints between them: worked out once
  table() {
    const R = this.rig,
      P = new Pose(R),
      G = new Globals(R),
      list = [R.b.hips, ...this.spine];
    this.kMin = -0.22;
    this.kMax = 0.62;
    const n = 64;
    this.tab = [];
    for (let i = 0; i <= n; i++) {
      const k = lerp(this.kMin, this.kMax, i / n);
      P.r.set(R.restR);
      for (const s of this.spine) {
        qaxis(q0, 0, 1, 0, 0, k);
        qmul(P.r, s * 4, P.r, s * 4, q0, 0);
      }
      P.r.set([0, 0, 0, 1], R.b.hips * 4);
      P.p.fill(0);
      R.fk(P, G, list);
      qrot(t0, 0, G.q, R.b.chest * 4, this.chestMid, 0);
      add(t0, G.p.subarray(R.b.chest * 3, R.b.chest * 3 + 3), 1);
      this.tab.push([k, hyp(t0[1], t0[2]), atan2(t0[2], t0[1])]);
    }
    this.longest = Math.max(...this.tab.map((r) => r[1]));
    this.kLong = this.tab.findIndex((r) => r[1] === this.longest);
    this.shortest = this.tab[n][1];
  }
  bendFor(D) {
    const T = this.tab;
    let a = this.kLong,
      b = T.length - 1;
    D = clamp(D, this.shortest + 1e-5, this.longest - 1e-5);
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (T[m][1] > D) a = m;
      else b = m;
    }
    const u = (T[a][1] - D) / (T[a][1] - T[b][1] || 1);
    this.kappa = lerp(T[a][0], T[b][0], u);
    this.steep = lerp(T[a][2], T[b][2], u);
    return this.kappa;
  }

  // ================================================================ one tick
  update(b, { dt = 1 / 60, snap = false, t = 0, eye = null } = {}, events = []) {
    this.eye = eye; // { x, y, z }: the lens, when it is the player's own: the tail keeps out of its way when it is close
    const D = (this.D = dt > 0 ? dt : 1 / 60);
    if (snap) this.reset();
    const g = (this.g = this.told(b.sq || NONE, D));
    const fresh = (this.freshNow = this.fresh);
    this.fresh = false;
    this.b = b;
    this.t = t;
    set(this.pos, b.pos.x, b.pos.y, b.pos.z);
    set(this.vel, b.vel.x, b.vel.y, b.vel.z);
    this.hear(events);
    const changed = g.gait !== this.gait;
    if (changed) {
      this.wasGait = this.gait;
      this.gait = g.gait;
      this.gaitT = 0;
    } else this.gaitT += D;
    this.changed = changed;
    this.frame(b, g, fresh, D);
    this.posture(g, changed, fresh, D);
    for (const l of this.leg) this.step(l, g, D, fresh);
    this.trunk(g, D, fresh);
    this.gazeAt(g, D, fresh);
    for (const l of this.leg) this.legOf(l, D, fresh);
    this.write();
    this.tail.update(D, fresh);
    this.small(g, D);
    const O = this.out;
    this.rig.fk(O, this.G, this.all);
    if (fresh) this.before.copy(O);
    return this;
  }
  // What the rules say, and one thing more: after a leap he may land running. Then he does not stand there with all four feet while the bark goes by under him: the front feet are the first two of a
  // bound and the hind feet come after them. Without feet from the rules (another player's squirrel) his own stride then goes over into theirs.
  told(q, D) {
    const g = this.say;
    for (const k in q) g[k] = q[k];
    const run = q.gait === 'land' && q.speed > 1;
    this.running = run;
    this.asked = false;
    if (run && !this.ran) {
      this.ranT = 0;
      this.ranFor = min(0.13, 0.03 + 0.14 / q.speed);
      this.ranPh = 0.5;
    }
    if (run && q.foot) {
      this.ranT += D;
      this.landLeft = max(0, this.ranFor - this.ranT);
      g.gait = 'bound';
      g.phase = 0.5 + 0.499 * min(1, this.ranT / this.ranFor);
    } // the hind feet come down when the rules go over into the bound
    else if (run) {
      g.gait = 'bound';
      g.stride = clamp(0.18 + 0.11 * q.speed, 0.28, 0.85);
      this.ranPh = (this.ranPh + (q.speed * D) / g.stride) % 1;
      g.phase = this.ranPh;
      this.late = this.ranPh;
    } else if (this.ran && !q.foot && q.gait === 'bound') {
      const d = this.late - q.phase;
      this.off = d - floor(d + 0.5);
    }
    if (!run && this.off) {
      if (q.gait === 'bound') {
        this.off *= exp(-9 * D);
        g.phase = q.phase + this.off - floor(q.phase + this.off);
        if (abs(this.off) < 0.01) this.off = 0;
      } else this.off = 0;
    }
    this.ran = run;
    return g;
  }
  hear(events) {
    for (const e of events)
      if (e.type === 'squirrel') {
        if (e.what === 'acorn') this.hasAcorn = 10;
        else if (e.what === 'chatter') {
          this.life.bob = 1.2;
          this.life.flickU = 0;
        } else if (e.what === 'land') {
          this.tail.kick(0, clamp((e.speed || 2) * 1.2, 1, 7));
          this.dip.v += clamp((e.speed || 2) * 0.16, 0.2, 0.8);
        }
      }
  }

  // ================================================================ 1 frame
  frame(b, g, fresh, D) {
    const k = fresh ? 1 : 1 - exp(-(g.foot ? 60 : g.gait === 'leap' || g.gait === 'fall' ? 14 : 26) * D),
      { U, F, L } = this;
    if (g.up) set(t0, g.up.x, g.up.y, g.up.z);
    else set(t0, 0, 1, 0);
    unit(t0);
    follow(this.upright, g.gait === 'sit' ? 1 : 0, 9, this.D);
    if (fresh) this.upright.x = g.gait === 'sit' ? 1 : 0;
    if (this.upright.x > 0.01 && t0[1] > 0) {
      add(t0, UPW, 1.1 * this.upright.x);
      unit(t0);
    } // on a limb that rises he sits upright, not square to it
    if (g.face) set(t1, g.face.x, g.face.y, g.face.z);
    else set(t1, sin(b.yaw), 0, cos(b.yaw));
    calm(U, t0, k);
    if (len(U) < 0.2) U.set(t0);
    unit(U);
    calm(F, t1, k);
    if (len(F) < 0.2) F.set(t1);
    square(F, U);
    if (len(F) < 1e-3) {
      F.set(t1);
      square(F, U);
    }
    unit(F);
    cross(L, U, F);
    const skin = this.skin;
    skin.earth = b.state === 'ground';
    set(skin.base, b.pos.x, b.pos.y, b.pos.z);
    skin.out.set(t0);
    this.air = b.state === 'air' || g.gait === 'leap' || g.gait === 'fall';
    this.girth = skin.earth ? 9 : (g.girth ?? 0.3);
    this.thin = this.air ? 0 : 1 - ramp(this.girth, 0.012, 0.034);
    const steep = -F[1];
    this.down = g.gait === 'sit' || this.air ? 0 : ramp(steep, 0.45, 0.72) * (1 - this.thin); // head first down the bark: the hind feet are turned round
  }
  // the place of the frame `ahead` of his middle, `out` over the skin there
  put(o, ahead, side, out) {
    const { pos: p, F, L, U } = this;
    return set(
      o,
      p[0] + F[0] * ahead + L[0] * side + U[0] * out,
      p[1] + F[1] * ahead + L[1] * side + U[1] * out,
      p[2] + F[2] * ahead + L[2] * side + U[2] * out,
    );
  }

  // ================================================================ 2 posture: where hips and shoulders want to be
  posture(g, changed, fresh, D) {
    plan(this.src, g, this);
    const E = (this.X = this.E.step(
      this.src,
      changed && !fresh,
      D,
      g.gait === 'land' || this.wasGait === 'land'
        ? 26
        : g.gait === 'leap'
          ? 30
          : CYCLIC[g.gait] && CYCLIC[this.wasGait]
            ? 14
            : 13,
    ));
    const at = [E[HA], 0.5 * (E[HA] + E[SA]), E[SA]],
      n = [this.hipN, t4, this.shN];
    for (let j = 0; j < 3; j++) {
      const s = this.base[j];
      let h = 0;
      if (!this.air) {
        this.put(t0, at[j], 0, 0.012);
        this.skin.at(t0, t1, t2);
        h = clamp(dot(t1, this.U) - dot(this.pos, this.U), -0.05, 0.05);
        calm(n[j], t2, fresh ? 1 : 1 - exp(-20 * D));
        if (len(n[j]) < 0.3) n[j].set(t2);
        unit(n[j]);
      } else calm(n[j], this.U, 1 - exp(-12 * D));
      if (fresh) {
        s.x = h;
        s.v = 0;
      } else follow(s, h, 42, D);
    }
    const b = this.base,
      mid = max(0, b[1].x - 0.5 * (b[0].x + b[2].x)); // he lies over a hump, not in it
    this.hold.x = follow(this.hold, g.hold || 0, 16, D);
    follow(this.dip, 0, 24, D);
    const c = this.hold.x,
      dip = min(0.022, this.dip.x),
      over = LIFT * (g.lift || 0) - 0.3 * clamp(g.sag || 0, -0.02, 0.04) + mid - 0.013 * c,
      wag = c > 0.4 ? 0.0022 * sin(this.t * 34) * c : 0; // ready to leap: low, the weight back on the hind feet, the hips shake
    this.put(this.H, E[HA] - 0.004 * c, E[SLIDE] + wag, b[0].x + over + E[HH] - 0.3 * dip);
    this.put(this.S, E[SA] - 0.016 * c, E[SLIDE], b[2].x + over + E[SH] - dip);
    if (this.air) return;
    // the belly: what it still lacks over the bark lifts him, softly
    let need = 0;
    if (E[UPRIGHT] < 0.5) {
      const h = this.H,
        s = this.S,
        low = 0.033 + 0.02 * smooth(this.curlNow * 2.2) * 0;
      mix(t0, h, s, 0.52);
      add(t0, this.U, 0.012 + this.curlNow * 0.016);
      const d = this.skin.at(t0, t1, t2);
      need = max(0, low + 0.0165 + (this.thin > 0.5 ? 0.0 : 0.001) - d);
    }
    if (fresh) {
      this.lift.x = need;
      this.lift.v = 0;
    } else follow(this.lift, need, 45, D);
    add(this.H, this.U, this.lift.x);
    add(this.S, this.U, this.lift.x);
    // a wall before him or behind him (a limb that leaves the trunk): hips and shoulders keep their distance from that too
    for (const [at, off, least] of [
      [this.H, this.offH, E[UPRIGHT] > 0.5 ? 0.024 : 0.034],
      [this.S, this.offS, 0.029],
    ]) {
      const d = this.skin.at(at, t1, t2),
        k = max(0, least - d);
      set(t0, t2[0] * k, t2[1] * k, t2[2] * k);
      calm(off, t0, fresh ? 1 : 1 - exp(-(k > 0 ? 48 + 4000 * k : 16) * D));
      add(at, off, 1);
    }
  }

  // ================================================================ 3 feet
  // where foot l belongs under him when his middle is `ahead` of where it is now: the place on the skin, the way out, the way the toes look
  stand(l, ahead, o, n, d, wide = 1) {
    const st = l.front ? SQUIRREL.stand.front : SQUIRREL.stand.hind,
      w = this.down * (l.front ? 0 : 1),
      X = this.X,
      r = max(0.004, this.girth);
    let a = st.ahead + (l.front ? X[SA] - 0.06 : X[HA] + 0.062) * 0.85,
      side = st.side * wide * (1 + X[WIDE]);
    a = lerp(a, -0.112, w);
    side = lerp(side, 0.036, w);
    const arc = min(side / r, lerp(1.28, 1.05, ramp(r, 0.008, 0.03))),
      across = r > 0.4 ? side : r * sin(arc),
      drop = r > 0.4 ? 0 : r * (1 - cos(arc));
    for (let k = 0, more = a + ahead; k < 4; k++, more *= 0.62) {
      this.put(t5, more, across * l.s, -drop + 0.004);
      this.skin.at(t5, o, n);
      if (dist(t5, o) < 0.04) break;
    } // where the wood ends or bends away he steps shorter
    const out = (l.front ? 0.1 : 0.16) + this.thin * (l.front ? -0.35 : -0.2),
      ang = (out + w * 2.75) * l.s;
    cross(d, n, this.F);
    unit(d);
    cross(t5, d, n);
    const c = cos(ang),
      s = sin(ang);
    set(d, t5[0] * c + d[0] * s, t5[1] * c + d[1] * s, t5[2] * c + d[2] * s);
    return unit(d); // d × n: ahead on the skin; then turned to his own side
  }
  plant(l, p, n, d) {
    l.p.set(p);
    l.n.set(n);
    l.d.set(d);
    l.st = 'plant';
    l.t = 0;
    l.fitted = false;
  }
  leave(l, T) {
    if (l.st === 'swing') return;
    l.from.set(l.st === 'plant' ? l.p : l.shown);
    l.fromN.set(l.n);
    l.fromD.set(l.d);
    l.to.set(l.from);
    l.toN.set(l.n);
    l.toD.set(l.d);
    l.st = 'swing';
    l.u = 0;
    l.T = max(0.045, T);
    l.t = 0;
    l.r0.set(l.rel);
  }
  // a new source for a foot: what was shown goes over into it
  carry(l, p) {
    const land = l.st === 'plant',
      v = this.vel;
    for (let j = 0; j < 3; j++) {
      l.off[j] = l.shown[j] + v[j] * this.D * (land ? 0 : 1) - p[j];
      l.offV[j] = land ? 0 : clamp((l.shown[j] - l.was[j]) / this.D - v[j], -2, 2);
    }
  }
  step(l, g, D, fresh) {
    const gait = g.gait,
      cyc = CYCLIC[gait],
      given = g.foot && g.foot[l.i];
    l.t += D;
    const was = l.st,
      id = given ? given.x + given.y + given.z : 0;
    let free = false;
    const speed = max(0.02, g.speed || 0),
      stride = max(0.05, g.stride || 0.2),
      ph = g.phase || 0,
      B = cyc ? beats(gait, stride, l.i, t3) : null,
      phase = B ? ph - B[0] - floor(ph - B[0]) : 0,
      stride_t = stride / speed;
    if (fresh) {
      this.stand(l, 0, l.p, l.n, l.d);
      l.shown.set(l.p);
      l.was.set(l.p);
      l.st = 'plant';
      l.fitted = false;
      l.t = 1;
      l.off.fill(0);
      l.offV.fill(0);
    }
    if (gait === 'sit' && l.front) free = true;
    else if (gait === 'fall') free = true;
    else if (gait === 'leap' && !(given && given.on))
      free = l.st !== 'plant' || l.front || this.gaitT > 0.11 || !this.reaches(l);
    if (gait === 'swing' && given) {
      // round a twig: the rules lead all four of them round it
      if (l.st !== 'plant') this.plant(l, t0, this.U, this.F);
      set(l.p, given.x, given.y, given.z);
      set(l.n, given.nx, given.ny, given.nz);
      unit(l.n);
      l.d.set(this.F);
      square(l.d, l.n);
      unit(l.d);
      l.fitted = false;
    } else if (free && !(given?.on && gait !== 'sit')) {
      if (l.st !== 'free') {
        l.st = 'free';
        l.t = 0;
      }
      this.loose(l, g);
    } else if (given) {
      let on = given.on;
      if (on && l.st === 'plant' && l.over > 0.003 && l.held === id) l.gone = id;
      let reach = false;
      if (on && l.gone === id) {
        set(t0, given.x, given.y, given.z);
        t1.set(l.H);
        add(t1, this.vel, D);
        const d = dist(t1, t0);
        this.inBody(l, t0, l.r1);
        this.inBody(l, t1, t1);
        if (l.st !== 'plant' && d < l.max * 0.96 + 0.006) l.gone = 0;
        else {
          on = false;
          reach = l.r1[0] > t1[0] - 0.01;
        }
      } // it cannot reach this place: one that lies before him it goes on reaching for, one behind him it has let go of
      if (reach) {
        if (l.st !== 'swing') this.leave(l, 0.1);
        set(l.n1, given.nx, given.ny, given.nz);
        l.to.set(t0);
        const gone = max(D * 0.5, l.t);
        l.u = clamp(gone / (gone + 0.03), 0, 1);
        l.T = gone + 0.03;
        this.fly(l, D);
      } else if (on) {
        if (l.st !== 'plant' || l.held !== id) {
          this.stand(l, 0, t1, t2, l.toD);
          set(t2, given.nx, given.ny, given.nz);
          if (len(t2) < 0.5) t2.set(this.U);
          unit(t2);
          square(l.toD, t2);
          unit(l.toD);
          if (l.st === 'plant') {
            t4.set(l.d);
            square(t4, t2);
            if (len(t4) > 0.3) l.toD.set(unit(t4));
          }
          set(t0, given.x, given.y, given.z);
          this.plant(l, t0, t2, l.toD);
          l.held = id;
        }
      } else if (given.on && !cyc && !this.running) {
        this.still(l, g, D, fresh);
        if (l.st === 'swing') {
          l.u = min(1, l.u + D / l.T);
          this.fly(l, D);
        }
      } // too far from where he stands: he takes hold where he can reach
      else {
        if (l.st !== 'swing') this.leave(l, 0.1);
        const left =
            STEP *
            max(
              1,
              ceil(
                -0.01 +
                  120 *
                    (this.running
                      ? this.landLeft + (l.front ? 0.5 * stride_t : 0)
                      : cyc
                        ? phase < B[1] && this.gaitT < WAIT
                          ? WAIT - this.gaitT
                          : (1 - phase) * stride_t
                        : max(
                            0,
                            (gait === 'land' ? (l.front ? 0 : 0.096) : max(0.05, given.t + WAIT - this.gaitT)) -
                              given.t,
                          )),
              ),
            ),
          gone = max(D * 0.5, l.t); // the rules go in steps of 1/120 s
        this.target(l, g, left, cyc || this.running ? (B || RUNNING)[1] * stride : 0);
        l.u = clamp(gone / (gone + left), 0, 1);
        l.T = gone + left;
        this.fly(l, D);
      }
    } else {
      let on = true;
      if (cyc) {
        on = phase < B[1];
        if (l.st === 'plant' && !this.reaches(l, 0.012)) on = false;
      }
      if (!cyc) this.still(l, g, D, fresh);
      else if (on) {
        if (l.st !== 'plant') {
          if (phase < B[1] * 0.6 || fresh) {
            const reach = this.ahead(l, B, stride, g);
            this.stand(l, reach - phase * stride, t0, t1, t2);
            this.plant(l, t0, t1, t2);
          } else {
            this.swing(l, g, speed, stride, B, (1 - phase) * stride_t, D);
          }
        }
      } else {
        if (l.st !== 'swing') this.leave(l, min(0.4, (1 - B[1]) * stride_t));
        this.swing(l, g, speed, stride, B, (1 - phase) * stride_t, D);
      }
      if (l.st === 'swing') {
        if (!B) {
          l.u = min(1, l.u + D / l.T);
        }
        this.fly(l, D);
      }
    }
    // what is shown: the source, and what is left of the jump into it. A foot that comes down is there at once, unless nobody could see it coming (the rules changed the gait): then it has three hundredths of a second
    if (l.fresh || fresh) {
      l.off.fill(0);
      l.offV.fill(0);
      l.shown.set(l.p);
      l.was.set(l.p);
      l.fresh = false;
      frame(l.q, 0, l.d, set(t0, -l.n[0], -l.n[1], -l.n[2]));
    } else {
      if (l.st !== was && l.st === 'plant') {
        this.inWorld(l, l.rel, t0);
        const far = dist(t0, l.p),
          k =
            given && was === 'swing'
              ? (l.missed = dist(l.to, l.p))
              : (l.missed = given ? max(0, dist(l.shown, l.p) - len(this.vel) * D * 1.2) : far),
          most = was === 'free' ? 2 * SURPRISE : SURPRISE;
        for (let j = 0; j < 3; j++) {
          l.off[j] = k > most && far > most ? (t0[j] - l.p[j]) * (1 - most / far) * 0.5 : 0;
          l.offV[j] = 0;
        }
      } else if (l.st !== was && (l.st === 'free' || was === 'free')) this.carry(l, l.p);
      else if (l.st === 'plant') {
        const n = len(l.off);
        for (let j = 0; j < 3; j++) l.off[j] *= n > 0.012 ? 0.3 : 0;
      } else {
        const w = 22,
          e = exp(-w * D);
        for (let j = 0; j < 3; j++) {
          const c = l.offV[j] + w * l.off[j];
          l.off[j] = (l.off[j] + c * D) * e;
          l.offV[j] = (l.offV[j] - w * c * D) * e;
        }
      }
      l.was.set(l.shown);
      for (let j = 0; j < 3; j++) l.shown[j] = l.p[j] + l.off[j];
    }
    this.inBody(l, l.shown, l.rel);
    frame(q0, 0, l.d, set(t0, -l.n[0], -l.n[1], -l.n[2]));
    {
      const a = qangle(l.q, 0, q0, 0),
        w = 1 - exp(-(l.st === 'plant' ? (l.t < 0.06 ? 130 : 55) : l.st === 'swing' ? 30 + 45 * l.u : 20) * D);
      qlerp(l.q, 0, l.q, 0, q0, 0, fresh ? 1 : min(w, 1.0 / max(a, 1e-3)));
    }
    l.on = l.st === 'plant';
  }
  // a place in the axes of his body (ahead, to his left, out), and back
  inBody(l, p, o) {
    const { pos: P, F, L, U } = this,
      x = p[0] - P[0],
      y = p[1] - P[1],
      z = p[2] - P[2];
    return set(o, x * F[0] + y * F[1] + z * F[2], x * L[0] + y * L[1] + z * L[2], x * U[0] + y * U[1] + z * U[2]);
  }
  inWorld(l, r, o) {
    return this.put(o, r[0], r[1], r[2]);
  }
  // Where the rules will set foot l down `left` seconds from now, asked of the rules' own js/move/squirrel-gait.js for the place where his middle will be then. Into l.to, l.toN (as it will be) and
  // l.r1, l.n1: the same in the axes of his body, turned back by what the skin turns him until then
  target(l, g, left, stay) {
    const G = this.steps,
      sq = this.b.sq,
      M = this.me;
    if (!G) {
      this.stand(l, this.ahead(l, t3, 0, g) + min(0.3, g.speed * left), l.to, l.toN, l.toD);
      this.inBody(l, l.to, l.r1);
      l.r1[0] -= min(0.3, g.speed * left);
      l.n1.set(l.toN);
      return;
    }
    const c = M.c,
      S = G.S,
      v = this.vel;
    if (!this.asked) {
      this.asked = true;
      this.near = S.touch(this.b.pos, M.now);
    }
    const o = M.now;
    if (!this.near) {
      l.to.set(l.p);
      l.toN.set(l.n);
      l.toD.set(l.d);
      this.inBody(l, l.to, l.r1);
      l.n1.set(l.n);
      return;
    }
    c.x = o.x;
    c.y = o.y;
    c.z = o.z;
    c.nx = o.nx;
    c.ny = o.ny;
    c.nz = o.nz;
    c.limb = o.limb;
    c.s = o.s;
    c.r = o.r;
    const sp = len(v),
      go = min(0.45, sp * left);
    if (go > 1e-4) {
      M.d.x = v[0] / sp;
      M.d.y = v[1] / sp;
      M.d.z = v[2] / sp;
      S.walk(c, M.d, go);
    }
    M.n.x = c.nx;
    M.n.y = c.ny;
    M.n.z = c.nz;
    M.face.x = sq.face.x;
    M.face.y = sq.face.y;
    M.face.z = sq.face.z;
    carry(M.face, o.nx, o.ny, o.nz, M.n);
    if (sq.turn) spin(M.face, M.n, clamp(sq.turn * min(left, 0.06), -0.5, 0.5));
    this.take(l, stay);
    const f = M.f;
    M.e.x = f.x - c.x;
    M.e.y = f.y - c.y;
    M.e.z = f.z - c.z;
    M.w.x = o.nx;
    M.w.y = o.ny;
    M.w.z = o.nz;
    carry(M.e, c.nx, c.ny, c.nz, M.w);
    const { F, L, U } = this,
      e = M.e;
    set(
      l.r1,
      e.x * F[0] + e.y * F[1] + e.z * F[2],
      e.x * L[0] + e.y * L[1] + e.z * L[2],
      e.x * U[0] + e.y * U[1] + e.z * U[2],
    );
    e.x = f.nx;
    e.y = f.ny;
    e.z = f.nz;
    carry(e, c.nx, c.ny, c.nz, M.w);
    set(l.n1, e.x, e.y, e.z);
    const k = (1 - ramp(o.r, 0.02, 0.05)) * ramp(left, 0.012, 0.045);
    if (k > 0) {
      this.stand(l, min(stay / 2, l.front ? 0.06 : 0.075), t0, t1, t2);
      this.inBody(l, t0, t4);
      mix(l.r1, l.r1, t4, k);
      mix(l.n1, l.n1, t1, k);
      if (len(l.n1) < 0.2) l.n1.set(t1);
      unit(l.n1);
    } // along a twig nobody knows so early which side of it he will be on: first only where it belongs under him
  }
  take(l, stay) {
    const M = this.me,
      f = M.f,
      r = l.front ? SQUIRREL.reach.front : SQUIRREL.reach.hind;
    this.steps.place(M, l.i, clamp(stay / 2, 0, min(r[0], -r[1])), f);
    set(l.to, f.x, f.y, f.z);
    set(l.toN, f.nx, f.ny, f.nz);
  }
  // a foot on its way: in the axes of his body from where it was when it let go to where it will come down, lifted between; it leaves going back and arrives going back, as the bark under him does
  fly(l, D) {
    const u = l.u,
      r0 = l.r0,
      r1 = l.r1,
      k = u * u * (3 - 2 * u),
      a = u * (1 - u) * (1 - u),
      b = u * u * (1 - u),
      m = min(0.09, 0.42 * len(this.vel) * l.T),
      X = this.X,
      far = hyp(r1[0] - r0[0], r1[1] - r0[1]),
      h = (l.front ? X[LIFT_F] : X[LIFT_H]) * min(1, far / 0.05 + 0.25) * sin(PI * min(1, u * 1.02));
    this.put(
      l.p,
      r0[0] + (r1[0] - r0[0]) * k - m * a + m * b,
      r0[1] + (r1[1] - r0[1]) * k,
      r0[2] + (r1[2] - r0[2]) * k + h,
    );
    mix(l.n, l.fromN, l.n1, k);
    if (len(l.n) < 0.2) l.n.set(this.U);
    unit(l.n);
    const w = this.down * (l.front ? 0 : 1),
      out = ((l.front ? 0.1 : 0.16) + this.thin * (l.front ? -0.35 : -0.2) + w * 2.75) * l.s;
    cross(t1, l.n, this.F);
    if (len(t1) < 0.1) t1.set(this.L);
    unit(t1);
    cross(t2, t1, l.n);
    const c = cos(out),
      s = sin(out);
    set(l.d, t2[0] * c + t1[0] * s, t2[1] * c + t1[1] * s, t2[2] * c + t1[2] * s);
    unit(l.d);
    if (!this.air && u < 0.97) {
      const d = this.skin.at(l.p, t0, t1),
        low = 0.005 * min(1, 6 * u * (1 - u));
      if (d < low) add(l.p, t1, low - d);
    }
    this.reach3(l);
  }
  ahead(l, B, stride, g) {
    return min(l.front ? 0.052 : 0.066, B[1] * stride * 0.5) - (l.front && g.gait !== 'bound' ? 0.01 : 0);
  } // how far before its stand a foot comes down
  reaches(l, more = 0) {
    const h = l.front ? this.S : this.H;
    return dist(h, l.p) < (l.front ? 0.108 : 0.15) + more;
  }
  // no stride: the feet stand. One that is far from where it belongs takes a step, one at a time
  still(l, g, D, fresh) {
    this.stand(l, 0, t0, t1, t2, g.gait === 'cling' ? 1 + 0.45 * (1 - this.thin) : 1);
    if (l.st === 'free' || fresh) {
      if (fresh) {
        this.plant(l, t0, t1, t2);
        return;
      }
      this.leave(l, 0.1);
    }
    if (l.st === 'plant') {
      const far = dist(l.p, t0),
        busy = this.leg.some((m) => m !== l && m.st === 'swing' && (m.front === l.front || m.s === l.s));
      if ((far > 0.02 || (dot(l.d, t2) < 0.5 && far > 0.004)) && !busy) this.leave(l, 0.12);
      else return;
    }
    l.to.set(t0);
    l.toN.set(t1);
    l.toD.set(t2);
    this.inBody(l, t0, l.r1);
    l.n1.set(t1);
    if (l.u >= 1) this.plant(l, t0, t1, t2);
  }
  // on the way to the next place: worked out anew every tick, for where he will be then
  swing(l, g, speed, stride, B, left, D) {
    if (B) {
      this.stand(l, this.ahead(l, B, stride, g), l.to, l.toN, l.toD);
      const gone = max(D * 0.5, l.t);
      l.u = clamp(gone / (gone + left), l.u, 1);
      l.T = gone + left;
    }
    this.inBody(l, l.to, l.r1);
    l.n1.set(l.toN);
  }
  reach3(l) {
    const h = l.front ? this.S : this.H,
      m = l.front ? 0.094 : 0.135,
      d = dist(h, l.p);
    if (d <= m) return false;
    mix(l.p, h, l.p, m / d);
    return true;
  }
  // feet that hold nothing: paws together before the chest, or the stretched legs of a flight
  loose(l, g) {
    const X = this.X,
      s = l.s,
      { U, F, L } = this;
    let a,
      w,
      o,
      nx = -1,
      da = 1,
      dn = 0;
    if (g.gait === 'sit') {
      const m = this.munching;
      this.paws(l, m);
      return;
    }
    const n = g.next,
      left = n ? n.in : 9,
      near = g.gait === 'leap' ? 1 - ramp(left, 0.05, 0.17) : 0;
    if (g.gait === 'fall') {
      if (l.front) {
        a = 0.085;
        w = 0.07;
        o = 0.02;
      } else {
        a = -0.115;
        w = 0.072;
        o = 0.016;
      }
      o += 0.008 * sin(this.t * 31 + l.i * 2.1);
    } else if (l.front) {
      const push = 1 - ramp(this.gaitT, 0, 0.12);
      a = lerp(0.128, 0.075, push);
      w = 0.019;
      o = lerp(0.04, 0.022, push);
      dn = -0.25;
    } else {
      const tuck = min(1, ramp(this.gaitT, 0.15, 0.4) * 0.18 + near);
      a = lerp(-0.178, -0.03, tuck);
      w = lerp(0.022, 0.03, tuck);
      o = lerp(0.022, 0.014, tuck);
      dn = lerp(1.6, 0, tuck);
    }
    this.put(l.p, a, w * s, o);
    if (near > 0 && l.front) {
      this.landing(l, n, t0, t1);
      const d = dist(this.S, t0);
      if (d > 0.095) mix(t0, this.S, t0, 0.095 / d);
      mix(l.p, l.p, t0, near);
      mix(l.n, U, t1, near);
      unit(l.n);
    } else l.n.set(U);
    l.d.set(F);
    add(l.d, L, s * (g.gait === 'fall' ? (l.front ? 0.9 : 0.6) : 0.12));
    if (dn > 0) {
      const c = cos(dn),
        k = sin(dn);
      for (let j = 0; j < 3; j++) {
        const f = l.d[j],
          u = l.n[j];
        l.d[j] = f * c - u * k;
        l.n[j] = u * c + f * k;
      }
    } else if (dn < 0) add(l.d, U, dn);
    unit(l.d);
    square(l.n, l.d);
    unit(l.n);
    this.reach3(l);
  }
  // where the rules will put a front paw when he lands at n
  landing(l, n, o, m) {
    const M = this.me,
      f = this.b.sq.face;
    if (!M || !(n.limb >= 0)) {
      set(o, n.x, n.y, n.z);
      set(m, n.nx, n.ny, n.nz);
      cross(t2, m, this.F);
      unit(t2);
      add(o, t2, 0.017 * l.s);
      return;
    }
    const c = M.c;
    c.x = n.x;
    c.y = n.y;
    c.z = n.z;
    c.nx = n.nx;
    c.ny = n.ny;
    c.nz = n.nz;
    c.limb = n.limb;
    c.s = n.s ?? 0.5;
    c.r = n.r;
    M.face.x = f.x;
    M.face.y = f.y;
    M.face.z = f.z;
    const k = f.x * c.nx + f.y * c.ny + f.z * c.nz;
    M.face.x -= c.nx * k;
    M.face.y -= c.ny * k;
    M.face.z -= c.nz * k;
    const q = hyp3(M.face.x, M.face.y, M.face.z);
    if (q < 0.1) {
      set(o, n.x, n.y, n.z);
      set(m, n.nx, n.ny, n.nz);
      return;
    }
    M.face.x /= q;
    M.face.y /= q;
    M.face.z /= q;
    this.take(l, 1.6 * SQUIRREL.reach.front[0]);
    set(o, M.f.x, M.f.y, M.f.z);
    set(m, M.f.nx, M.f.ny, M.f.nz);
  }
  // the two paws before the mouth (m = 1) or folded on the chest
  paws(l, m) {
    const G = this.G,
      b = this.rig.b,
      c = b.chest,
      o = this.mouth;
    if (!this.mouthKnown) {
      this.put(l.p, 0.06, 0.006 * l.s, 0.1);
      l.n.set(this.U);
      l.d.set(this.F);
      return;
    }
    const q = G.q,
      at = (v, x, y, z) => {
        set(v, x, y, z);
        qrot(v, 0, q, c * 4, v, 0);
        return v;
      };
    at(t0, 0.0062 * l.s, 0.03, 0.064);
    add(t0, G.p.subarray(c * 3, c * 3 + 3), 1);
    at(t1, 0.0062 * l.s, 0, 0);
    add(t1, o, 1);
    mix(l.p, t0, t1, m);
    const w = this.t * 6;
    add(l.p, this.U, m * 0.001 * sin(w * 5.3) * this.chew);
    at(t2, -0.95 * l.s, -0.1, 0.25 - 0.5 * m);
    unit(t2);
    set(l.n, -t2[0], -t2[1], -t2[2]);
    at(l.d, -0.1 * l.s, lerp(0.75, 0.95, m), lerp(0.75, -0.1, m));
    square(l.d, t2);
    unit(l.d); // palms to each other, fingers up and round it
  }

  // ================================================================ 4 spine
  trunk(g, D, fresh) {
    const { H, S, U, F, G, X } = this,
      R = this.rig,
      b = R.b,
      q = G.q,
      p = G.p;
    // hips and shoulders come after the feet that hold, when the legs would not reach
    if (fresh) {
      this.pull.fill(0);
      this.pullS.fill(0);
    }
    for (const [at, pull, a, c, w] of [
      [H, this.pull, 2, 3, 0.1235],
      [S, this.pullS, 0, 1, 0.0925],
    ]) {
      set(t0, 0, 0, 0);
      let n = 0;
      for (const i of [a, c]) {
        const l = this.leg[i];
        if (l.st !== 'plant') continue;
        const s = (l.front ? 0.017 : 0.016) * l.s;
        set(t1, at[0] + this.L[0] * s, at[1] + this.L[1] * s, at[2] + this.L[2] * s);
        const far = dist(t1, l.p) - w + (l.over || 0) * 1.2;
        if (far > 0) {
          for (let j = 0; j < 3; j++) t0[j] += ((l.p[j] - t1[j]) / (far + w)) * far;
          n++;
        }
      }
      {
        const far = len(t0),
          most = w < 0.1 ? 0.03 : 0.026;
        if (far > most) for (let j = 0; j < 3; j++) t0[j] *= most / far;
      }
      calm(pull, t0, fresh ? 1 : 1 - exp(-(len(t0) > len(pull) ? 110 : 30) * D));
      if (!this.air && len(pull) > 0.004) {
        const room = w < 0.1 ? 0.034 : 0.038,
          d0 = this.skin.deep(at[0], at[1], at[2]),
          d1 = this.skin.deep(at[0] + pull[0], at[1] + pull[1], at[2] + pull[2]);
        if (d1 < room && d1 < d0 - 1e-4) {
          const k = clamp((d0 - room) / (d0 - d1), 0, 1);
          pull[0] *= k;
          pull[1] *= k;
          pull[2] *= k;
        }
      }
      add(at, pull, 1);
    } // but not so far that his chest or belly goes into the wood
    cross(t3, this.L, F);
    set(t0, S[0] - H[0], S[1] - H[1], S[2] - H[2]);
    const want = len(t0),
      bend = this.bendFor(want - X[ARCH] * 0.05),
      C = unit(t0);
    this.curlNow = max(0, bend);
    // the way out at the hips and at the shoulders: along his own up, partly with the skin there (he turns with a limb that turns under him)
    const up = t1;
    up.set(U);
    if (!this.air) add(up, this.hipN, 0.6);
    square(up, C);
    unit(up);
    const Lc = cross(t2, up, C);
    unit(Lc);
    const dn = cross(t4, Lc, C),
      co = cos(this.steep),
      si = sin(this.steep),
      Y = t5,
      Z = t3;
    for (let j = 0; j < 3; j++) {
      Y[j] = C[j] * co - dn[j] * si;
      Z[j] = C[j] * si + dn[j] * co;
    }
    fromAxes(q, b.hips * 4, Lc, Y, Z);
    p.set(H, b.hips * 3);
    let tw = 0;
    if (!this.air) {
      set(t3, U[0] + this.shN[0] * 0.6, U[1] + this.shN[1] * 0.6, U[2] + this.shN[2] * 0.6);
      square(t3, C);
      unit(t3);
      tw = clamp(atan2(-dot(t3, Lc), dot(t3, up)), -0.6, 0.6);
    }
    follow(this.roll2, tw, 20, D);
    if (fresh) this.roll2.x = tw;
    tw = -this.roll2.x / 4;
    const side = clamp((g.turn || 0) * 0.022 * min(1, g.speed || 0), -0.16, 0.16);
    this.side = (this.side ?? side) + (side - (this.side ?? side)) * (1 - exp(-12 * D));
    const breath = 0.006 * sin(this.t * 17);
    for (const s of this.spine) {
      qaxis(q0, 0, 1, 0, 0, bend + breath * (s === this.spine[1] ? 1 : -0.3));
      qmul(q0, 0, R.restR, s * 4, q0, 0);
      qaxis(q1, 0, 0, 1, 0, -tw);
      qmul(q0, 0, q0, 0, q1, 0);
      qaxis(q1, 0, 0, 0, 1, -this.side);
      qmul(q0, 0, q0, 0, q1, 0);
      this.child(s, q0);
    }
    // the hips turn until the shoulders are where they belong
    this.shoulders(t0);
    for (let j = 0; j < 3; j++) {
      t1[j] = t0[j] - H[j];
      t2[j] = S[j] - H[j];
    }
    qbetween(q0, 0, t1[0], t1[1], t1[2], t2[0], t2[1], t2[2]);
    qmul(q, b.hips * 4, q0, 0, q, b.hips * 4);
    for (const s of this.spine) {
      qmulInv(q1, 0, q, R.parents[s] * 4, q, s * 4);
    }
    this.respine(q0);
    if (!fresh) {
      const a = qangle(this.hipsWas, 0, q, b.hips * 4);
      if (a > 0.66) {
        qlerp(q1, 0, this.hipsWas, 0, q, b.hips * 4, 0.66 / a);
        qaxis(q0, 0, 0, 1, 0, 0);
        q2.set(q.subarray(b.hips * 4, b.hips * 4 + 4));
        q2[0] *= -1;
        q2[1] *= -1;
        q2[2] *= -1;
        qmul(q0, 0, q1, 0, q2, 0);
        q.set(q1, b.hips * 4);
        this.respine(q0);
      }
    }
    for (let j = 0; j < 4; j++) this.hipsWas[j] = q[b.hips * 4 + j]; // his weight keeps him from turning faster than 40 rad/s
    this.shoulders(this.M);
  }
  child(i, q) {
    const G = this.G,
      a = this.rig.parents[i];
    qmul(G.q, i * 4, G.q, a * 4, q, 0);
    this.place(i);
  }
  place(i) {
    const G = this.G,
      a = this.rig.parents[i];
    qrot(G.p, i * 3, G.q, a * 4, this.rig.restT, i * 3);
    for (let j = 0; j < 3; j++) G.p[i * 3 + j] += G.p[a * 3 + j];
  }
  respine(dq) {
    const q = this.G.q;
    for (const s of this.spine) {
      qmul(q, s * 4, dq, 0, q, s * 4);
      this.place(s);
    }
  }
  shoulders(o) {
    const c = this.rig.b.chest;
    qrot(o, 0, this.G.q, c * 4, this.chestMid, 0);
    return add(o, this.G.p.subarray(c * 3, c * 3 + 3), 1);
  }

  // ================================================================ 5 legs
  legOf(l, D, fresh) {
    const G = this.G,
      q = G.q,
      p = G.p,
      R = this.rig,
      X = this.X,
      { U, F, L } = this;
    if (l.front) {
      // the shoulder blade goes with the arm, before and back
      const c = this.rig.b.chest;
      qrotInv(t0, 0, q, c * 4, set(t1, l.shown[0] - this.M[0], l.shown[1] - this.M[1], l.shown[2] - this.M[2]), 0);
      const sw = clamp((t0[1] - 0.004) * 6.5, -0.5, 0.52);
      l.spin += (sw - l.spin) * (fresh ? 1 : 1 - exp(-40 * D));
      qaxis(q0, 0, 1, 0, 0, l.spin);
      qmul(q0, 0, R.restR, l.clav * 4, q0, 0);
      this.child(l.clav, q0);
    }
    this.place(l.a);
    const H = set(l.H, p[l.a * 3], p[l.a * 3 + 1], p[l.a * 3 + 2]);
    // how far the heel is up: as the gait wants it, and more when the leg would not reach otherwise
    const behind = (H[0] - l.shown[0]) * F[0] + (H[1] - l.shown[1]) * F[1] + (H[2] - l.shown[2]) * F[2],
      most = l.front ? 1.6 : 2.0; // left behind, he stands on his toes
    const fast = CYCLIC[this.g.gait] ? ramp(this.g.speed || 0, 1, 4.5) : 0,
      w0 = l.front ? lerp(0.015, -0.055, fast) : lerp(-0.005, -0.085, fast),
      w1 = l.front ? lerp(0.085, 0.07, fast) : lerp(0.125, 0.075, fast),
      tread = fast * (l.front ? 0.12 : 0.42); // fast, he runs on his toes: the heel is up when the foot comes down, and goes on up
    const want =
      l.st === 'plant'
        ? max(
            (l.front ? X[ROLL_F] : X[ROLL_H]) * ramp(l.t, 0, 0.1),
            tread,
            (1 - this.down * (l.front ? 0 : 1)) * (l.front ? 1.2 : 1.6) * ramp(behind, w0, w1),
          )
        : l.st === 'swing'
          ? lerp((l.front ? lerp(-0.7, -0.4, fast) : 0.3) * sin(PI * clamp(l.u, 0, 1)), tread, l.u * l.u)
          : l.front
            ? 0
            : 0.2;
    const least = l.front ? 0.02 : lerp(0.06, 0.55, this.down);
    let roll = max(want, l.st === 'plant' ? least : want);
    const ankle = (a, o) => {
      q1.set(l.q);
      turnX(q1, 0, a);
      qrot(o, 0, q1, 0, l.ball, 0);
      o[0] = l.shown[0] - o[0];
      o[1] = l.shown[1] - o[1];
      o[2] = l.shown[2] - o[2];
      return dist(o, H);
    }; // the foot turns about its pads
    let far = ankle(roll, l.W);
    if (l.st === 'plant' && far > l.max * 0.985) {
      for (let a = roll; a < most; a += 0.06) {
        const f = ankle(a, t0);
        if (f < far) {
          far = f;
          roll = a;
        }
        if (far <= l.max * 0.985) break;
      }
    }
    l.roll += (roll - l.roll) * (fresh ? 1 : 1 - exp(-(l.st === 'plant' ? 90 : 45) * D));
    far = ankle(l.roll, l.W);
    if (far > l.max) {
      const a0 = l.roll;
      for (let a = a0; a < most; a += 0.04) {
        const f = ankle(a, t0);
        if (f < far) {
          far = f;
          l.roll = a;
        }
        if (far <= l.max) break;
      }
      ankle(l.roll, l.W);
    }
    q1.set(l.q);
    turnX(q1, 0, l.roll);
    if (l.st !== 'plant' && !this.air && !(this.g.gait === 'sit' && l.front)) {
      const d2 = this.skin.at(l.W, t2, t3);
      if (d2 < 0.007 && d2 > -0.12) add(l.W, t3, 0.007 - d2);
    } // on its way a foot goes round the wood, not through it
    set(t0, l.W[0] - H[0], l.W[1] - H[1], l.W[2] - H[2]);
    let d = len(t0);
    l.over = max(0, d - l.max);
    const close = l.front ? 0.034 : 0.044;
    if (d < close && l.st !== 'plant') {
      // a foot that passes close under its hip goes round it on the outside, or the leg would have to whip round
      const k = sqrt(max(0, close * close - d * d));
      for (let j = 0; j < 3; j++) t0[j] += L[j] * l.s * k * 0.8 - U[j] * k * 0.6;
      for (let j = 0; j < 3; j++) l.W[j] = H[j] + t0[j];
      d = len(t0);
    }
    if (d > l.max) {
      mix(l.W, H, l.W, l.max / d);
      d = l.max;
      l.short = true;
    } else l.short = false;
    const least2 = abs(l.L1 - l.L2) + 0.014;
    if (d < least2) {
      mix(l.W, H, l.W, least2 / max(d, 1e-5));
      d = least2;
    }
    unit(t0);
    // the elbow goes back, the knee ahead and out: but never into the wood
    const pole = t1;
    cross(pole, t0, L);
    if (l.front) {
      const o = 0.3 + 1.4 * X[WIDE];
      for (let j = 0; j < 3; j++) pole[j] = -0.7 * pole[j] - 0.35 * F[j] + L[j] * l.s * o + U[j] * X[WIDE] * 0.5;
    } else {
      const o = 0.4 + 0.5 * this.down + 0.35 * X[FOLD] + X[WIDE];
      for (let j = 0; j < 3; j++) pole[j] += U[j] * 0.18 + L[j] * l.s * o;
    }
    square(pole, t0);
    if (len(pole) < 0.05) {
      pole.set(l.pole);
      square(pole, t0);
    }
    unit(pole);
    l.pole.set(pole);
    const a = (l.L1 * l.L1 - l.L2 * l.L2 + d * d) / (2 * d),
      h = sqrt(max(0, l.L1 * l.L1 - a * a)),
      joint = () => {
        for (let j = 0; j < 3; j++) l.K[j] = H[j] + t0[j] * a + pole[j] * h;
      };
    joint();
    // neither the elbow (or the knee) nor the bone below it goes through the wood: the plane of the leg turns about the line from hip to ankle until they are free, outward first
    if (!this.air && h > 0.004) {
      const free = (w) => {
        const c = cos(w),
          k = sin(w) * l.s;
        cross(t2, t0, pole);
        let low = 9;
        for (let j = 0; j < 3; j++) t3[j] = H[j] + t0[j] * a + (pole[j] * c + t2[j] * k) * h;
        for (let n = 0; n < 4; n++) {
          const u = n * 0.28;
          low = min(
            low,
            this.skin.deep(t3[0] + (l.W[0] - t3[0]) * u, t3[1] + (l.W[1] - t3[1]) * u, t3[2] + (l.W[2] - t3[2]) * u) -
              (n ? 0.004 : 0.008),
          );
        }
        return low;
      };
      let w = 0,
        best = free(0);
      if (best < 0)
        for (const x of TWISTS) {
          const f = free(x) - 0.0012 * abs(x) - (x * l.up < 0 ? 0.002 : 0);
          if (f > best) {
            best = f;
            w = x;
            if (f > 0) break;
          }
        }
      l.up += (w - l.up) * (fresh ? 1 : 1 - exp(-(abs(w) > abs(l.up) ? 60 : 25) * D));
      if (abs(l.up) > 0.01) {
        const c = cos(l.up),
          k = sin(l.up) * l.s;
        cross(t2, t0, pole);
        for (let j = 0; j < 3; j++) t3[j] = pole[j] * c + t2[j] * k;
        pole.set(t3);
        joint();
      }
    }
    cross(t4, pole, t0);
    unit(t4);
    set(t2, l.K[0] - H[0], l.K[1] - H[1], l.K[2] - H[2]);
    unit(t2);
    cross(t3, t4, t2);
    fromAxes(q, l.a * 4, t4, t2, t3); // the hinge is square to the plane of the leg, the same for both bones
    set(t2, l.W[0] - l.K[0], l.W[1] - l.K[1], l.W[2] - l.K[2]);
    unit(t2);
    cross(t3, t4, t2);
    fromAxes(q, l.b * 4, t4, t2, t3);
    p.set(l.K, l.b * 3);
    q.set(q1, l.c * 4);
    p.set(l.W, l.c * 3);
    this.toesOf(l, D, fresh);
  }
  // every toe is bent until its tip lies on the skin: asked of the bark when the foot lands, kept while it stands
  toesOf(l, D, fresh) {
    const G = this.G,
      q = G.q,
      p = G.p,
      hold = l.st === 'plant' && l.t < 0.2 + D * 0.5 + 0 * l.i,
      n = l.n,
      fan = l.st === 'plant' ? 0.35 : l.st === 'free' ? (this.g.gait === 'sit' ? 0 : 0.8) : 0.15,
      close =
        l.st === 'free'
          ? this.g.gait === 'sit' && l.front
            ? 0.55 + 0.35 * this.munching
            : this.gait === 'fall'
              ? 0.0
              : 0.42
          : 0.1 + 0.42 * sin(PI * clamp(l.u, 0, 1));
    l.fan += (fan - l.fan) * (fresh ? 1 : 1 - exp(-28 * D)); // spread over the bark, and wide in a flight
    for (const f of l.toes) {
      f.out = f.fan * l.fan;
      this.place(f.a);
      if (l.st === 'plant') {
        // the skin under this toe, as a plane: found when he lands
        if (!f.n) {
          f.n = V();
          f.o = V();
        }
        if (!l.fitted) {
          set(t0, 0, f.L[0] + f.L[1] * 0.8, 0.002);
          qmul(q0, 0, l.q, 0, this.rig.restR, f.a * 4);
          qrot(t0, 0, q0, 0, t0, 0);
          qrot(t1, 0, l.q, 0, this.rig.restT, f.a * 3);
          for (let j = 0; j < 3; j++) t0[j] += t1[j] + l.p[j];
          qrot(t1, 0, l.q, 0, l.ball, 0);
          for (let j = 0; j < 3; j++) t0[j] -= t1[j];
          if (this.skin.at(t0, f.o, f.n) === undefined || dist(t0, f.o) > 0.02) {
            f.o.set(l.p);
            f.n.set(n);
          }
        }
        const off = (a) => {
          this.toe(f, a);
          qrot(t2, 0, q, f.b * 4, set(t2, 0, f.L[1] - f.thick, f.thick * 0.9), 0);
          return (
            (p[f.b * 3] + t2[0] - f.o[0]) * f.n[0] +
            (p[f.b * 3 + 1] + t2[1] - f.o[1]) * f.n[1] +
            (p[f.b * 3 + 2] + t2[2] - f.o[2]) * f.n[2]
          );
        };
        let lo = -1.5,
          hi = 1.5;
        for (let k = 0; k < 7; k++) {
          const m = (lo + hi) / 2;
          if (off(m) > 0.0002) lo = m;
          else hi = m;
        }
        f.set = (lo + hi) / 2;
      } else f.set = close;
      const w = l.st === 'plant' ? 70 : 24;
      if (fresh) {
        f.x = f.set;
        f.v = 0;
      } else follow(f, f.set, w, D);
      this.toe(f, f.x);
    }
    if (l.st === 'plant') l.fitted = true;
  }
  toe(f, a) {
    const G = this.G,
      R = this.rig;
    qaxis(q2, 0, 1, 0, 0, a);
    if (f.out) {
      qaxis(q3, 0, 0, 0, 1, f.out);
      qmul(q2, 0, q3, 0, q2, 0);
    }
    qmul(q2, 0, R.restR, f.a * 4, q2, 0);
    qmul(G.q, f.a * 4, G.q, R.parents[f.a] * 4, q2, 0);
    this.place(f.b);
    qaxis(q2, 0, 1, 0, 0, a * 0.75 + 0.05);
    qmul(q2, 0, R.restR, f.b * 4, q2, 0);
    qmul(G.q, f.b * 4, G.q, f.a * 4, q2, 0);
  }

  // ================================================================ 6 head: before the legs, because the paws go to the mouth
  gazeAt(g, D, fresh) {
    const { U, F, L, G } = this,
      b = this.rig.b,
      S = this.life,
      X = this.X,
      alert = g.alert || 0,
      gait = g.gait,
      calmGait = gait === 'sit' || gait === 'cling',
      q = G.q;
    this.munching = this.munchS
      ? follow(this.munchS, gait === 'sit' && this.hasAcorn > 0 && alert < 0.6 && this.gaitT > 0.35 ? 1 : 0, 7, D)
      : (this.munchS = { x: 0, v: 0 }).x;
    if (this.hasAcorn > 0) this.hasAcorn -= D * (gait === 'sit' ? 1 : 0.5);
    const m = this.munching; // he runs with it in his mouth and eats it when he sits
    // quick small looks, then stillness
    S.next -= D;
    if (S.next <= 0) {
      const still = calmGait && m < 0.5;
      S.next = still ? 0.35 + 1.5 * this.chance() ** 1.5 * (1 - 0.6 * alert) : 0.8 + 1.2 * this.chance();
      const w = still ? 1 : 0.18;
      S.yaw = (this.chance() - 0.5) * 1.5 * w;
      S.pitch = (this.chance() - 0.45) * 0.5 * w;
      S.roll = still && this.chance() < 0.25 ? (this.chance() - 0.5) * 0.5 : 0;
    }
    follow(S.sy, S.yaw, 30, D);
    follow(S.sp, S.pitch, 30, D);
    follow(S.sr, S.roll, 22, D);
    if (fresh) {
      S.sy.x = S.sp.x = S.sr.x = 0;
    }
    let bob = 0;
    if (alert > 0.35) {
      S.bobT = (S.bobT || 0) + D;
      const k = S.bobT % 1.9;
      bob = k < 0.7 ? sin((k / 0.7) * TAU * 2) * 0.16 * alert : 0;
    }
    if (S.bob > 0) {
      S.bob -= D;
      bob += 0.14 * sin(S.bob * 24) * min(1, S.bob * 3);
    }
    // forward as he goes, level: what the back does in a bound does not reach the head. When something is to be looked at: there
    const lk = g.look,
      to = t0,
      up = t1;
    to.set(F);
    if (gait === 'sit') {
      add(to, U, -0.06);
    }
    if (lk) {
      set(t2, lk.x - this.pos[0], lk.y - this.pos[1], lk.z - this.pos[2]);
      if (hyp3(lk.x, lk.y, lk.z) <= 1.0001) set(t2, lk.x, lk.y, lk.z);
      if (len(t2) > 1e-3) {
        unit(t2);
        const c = dot(t2, F);
        if (c > -0.35) mix(to, to, t2, (calmGait ? 0.85 : 0.45) * ramp(c, -0.35, 0.2));
      }
    }
    if (g.next && gait === 'leap') {
      set(t2, g.next.x - this.M[0], g.next.y - this.M[1], g.next.z - this.M[2]);
      if (len(t2) > 0.02) {
        unit(t2);
        mix(to, to, t2, 0.6);
      }
    }
    unit(to);
    up.set(U);
    if (U[1] > -0.2) add(up, UPW, 0.35 * ramp(U[1], -0.2, 0.5));
    add(up, L, clamp(-(g.turn || 0) * 0.03, -0.2, 0.2) * 0);
    const pitch = X[HEAD] + S.sp.x + bob - 0.55 * m,
      yaw = S.sy.x * (1 - m * 0.9);
    square(up, to);
    unit(up);
    cross(t2, up, to);
    const cy = cos(yaw),
      sy = sin(yaw);
    for (let j = 0; j < 3; j++) t3[j] = to[j] * cy + t2[j] * sy;
    cross(t4, t3, up);
    const cp = cos(pitch),
      sp = sin(pitch);
    for (let j = 0; j < 3; j++) {
      t2[j] = t3[j] * cp + up[j] * sp;
      t5[j] = -(up[j] * cp - t3[j] * sp);
    }
    frame(q0, 0, t2, t5);
    qaxis(q1, 0, 0, 1, 0, S.sr.x * (1 - m));
    qmul(q0, 0, q0, 0, q1, 0);
    if (this.headFresh || fresh) {
      this.headQ.set(q0);
      this.headFresh = false;
    } else qlerp(this.headQ, 0, this.headQ, 0, q0, 0, 1 - exp(-(calmGait ? 34 : 18) * D));
    // half of the way to there is done by the neck; neither goes farther than a neck goes
    const R = this.rig,
      c = b.chest * 4,
      rest = q2;
    qmul(rest, 0, R.restR, b.neck * 4, R.restR, b.head * 4);
    qmul(rest, 0, q, c, rest, 0);
    qmulInv(q1, 0, rest, 0, this.headQ, 0);
    qlog(t2, 0, q1, 0);
    const a = len(t2),
      most = 1.75;
    if (a > most) for (let j = 0; j < 3; j++) t2[j] *= most / a;
    qexp(q1, 0, t2[0] * 0.5, t2[1] * 0.5, t2[2] * 0.5);
    qmul(q0, 0, R.restR, b.neck * 4, q1, 0);
    this.child(b.neck, q0);
    qmul(q0, 0, R.restR, b.head * 4, q1, 0);
    this.child(b.head, q0);
    const N = this.J.mouthInHead;
    set(t2, N[0], N[1] + lerp(-0.005, 0.0045, m), N[2] + lerp(-0.001, 0.0035, m));
    qrot(this.mouth, 0, q, b.head * 4, t2, 0);
    add(this.mouth, G.p.subarray(b.head * 3, b.head * 3 + 3), 1);
    this.mouthKnown = true;
    this.chew = m > 0.5 ? (sin(this.t * 1.7) > -0.55 ? 1 : 0) : 0;
    const A = this.acorn;
    A.on = max(m, min(1, 0.35 + 2 * this.hasAcorn) * (this.hasAcorn > 0 ? 1 : 0));
    A.x = this.mouth[0];
    A.y = this.mouth[1];
    A.z = this.mouth[2];
    qaxis(q1, 0, 1, 0, 0, 0.5 * sin(this.t * 1.1) + 1.2);
    qaxis(q2, 0, 1, 0, 0, 0.15);
    qlerp(q1, 0, q2, 0, q1, 0, m);
    qmul(A.q, 0, q, b.head * 4, q1, 0); // carried it looks out between his teeth, the cup inside
  }
  // ears, lids, jaw, whiskers
  small(g, D) {
    const S = this.life,
      r = this.out.r,
      b = this.rig.b,
      rest = this.rig.restR,
      put = (i, x, y, z) => {
        qexp(q0, 0, x, y, z);
        qmul(r, i * 4, rest, i * 4, q0, 0);
      },
      alert = g.alert || 0,
      v = g.speed || 0,
      back = (this.air ? 0.5 : 0) + min(0.55, v * 0.12);
    S.ear -= D;
    if (S.ear <= 0) {
      S.ear = 0.6 + 2.6 * this.chance();
      S.earU[this.chance() < 0.5 ? 0 : 1] = 0;
    }
    for (const [i, e] of [
      [0, b.lEar],
      [1, b.rEar],
    ]) {
      S.earU[i] += D;
      const k = S.earU[i] < 0.16 ? sin((S.earU[i] / 0.16) * PI) : 0,
        s = (this.earS ||= [
          { x: 0, v: 0 },
          { x: 0, v: 0 },
        ]);
      follow(s[i], -back * 0.9 + alert * 0.18 - k * 0.45, 26, D);
      put(e, s[i].x, k * 0.3 * (i ? -1 : 1), 0);
    }
    S.blink -= D;
    S.blinkU += D;
    if (S.blink <= 0) {
      S.blink = 2.5 + 5 * this.chance();
      S.blinkU = 0;
    }
    const u = S.blinkU,
      shut = u < 0.16 ? (u < 0.06 ? u / 0.06 : 1 - (u - 0.06) / 0.1) : 0;
    this.blink = clamp(shut, 0, 1);
    const nap = this.munching * 0.0;
    put(b.lLid, this.J.lidShut * max(this.blink, nap), 0, 0);
    put(b.rLid, this.J.lidShut * max(this.blink, nap), 0, 0);
    const bite = lerp(this.hasAcorn > 0 ? 0.27 : 0, this.chew * (0.1 + 0.09 * sin(this.t * 38)), this.munching);
    follow(this.jaw, max(0, bite) + (S.bob > 0 ? 0.2 * max(0, sin(S.bob * 24)) : 0), 60, D);
    put(b.jaw, this.jaw.x, 0, 0);
    const sniff = (v < 0.1 ? 0.1 : 0.03) * sin(this.t * 46) * (sin(this.t * 1.3) > 0 ? 1 : 0.2),
      w = -back * 0.5 + sniff;
    put(b.lWhisk, 0, 0, w);
    put(b.rWhisk, 0, 0, -w);
  }

  // from places in the world to local turns
  write() {
    const O = this.before;
    this.before = this.out;
    this.out = O;
    const { G, rig: R } = this,
      r = O.r;
    r.set(R.restR);
    const b = R.b;
    O.p.set(G.p.subarray(b.hips * 3, b.hips * 3 + 3));
    for (let j = 0; j < 4; j++) r[b.hips * 4 + j] = G.q[b.hips * 4 + j];
    const local = (i) => {
      qmulInv(r, i * 4, G.q, R.parents[i] * 4, G.q, i * 4);
    };
    const was = this.before.r,
      fresh = this.freshNow,
      calmly = (i, most) => {
        const k = i * 4,
          a = qangle(was, k, r, k);
        if (a > most && !fresh) qlerp(r, k, was, k, r, k, most / a);
      };
    for (const s of this.spine) local(s);
    for (const i of [b.neck, b.head]) {
      local(i);
      calmly(i, 0.6);
    }
    for (const l of this.leg) {
      if (l.front) local(l.clav);
      for (const i of [l.a, l.b, l.c]) {
        local(i);
        calmly(i, 2.0);
      } // nothing turns over in one tick, whatever happens
      for (const f of l.toes) {
        local(f.a);
        local(f.b);
      }
    }
  }
}
const TAU = PI * 2,
  hyp = (a, b) => sqrt(a * a + b * b),
  hyp3 = (a, b, c) => sqrt(a * a + b * b + c * c);
