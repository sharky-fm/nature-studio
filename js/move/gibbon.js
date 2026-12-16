// Gibbon mode: hand over hand through the branches. Rules only: no DOM, no meshes, runs in plain node; js/move/rules.js gives him
// every step while rules.gibbon is there. Where the next hand goes is worked out in js/move/gibbon-plan.js (the swing itself, arm(), is there too).
//
//   rules.gibbon = new Gibbon(rules)      null = a person again;   rules.world.limbs = the branches (js/move/limbs.js Limbs)
//   body.gib     what the figure, the camera and the tests read (swarm/gibbon/CONTRACT.md); more than the contract asks: crouch 0..1 (how deep
//                he sits after a landing), home { x, y, z } (the middle of his way, under the holds, for the camera), way (yaw he travels)
//   intent.web   the Swing button: travel through the branches; let go = fly on from here;  jump, crouchTap, action as ever
//
// How he moves. On a hold his hips hang from the hand like a stone on a string whose length he changes: shorter on the way up, longer
// on the way down; that, and thrown legs while he is slow, is all that drives him. Between two holds he is a stone: gravity and
// nothing else. There is no pull toward a branch anywhere; a hold is chosen so that the swing and the flight he is on really meet it.
// LIMITS, all tested in tests/gibbon.test.mjs: legs and trunk 5 m/s², up to 7 more while he all but hangs still; a throw of the arm on letting go 1.2 m/s (only for far holds,
// 1.8 on a leap); legs 8.4 m/s. With nothing planned and the stick pushed he leans into a fall with 1.5 m/s².
import { GIBBON } from './gibbon-size.js';
import { clamp } from './common.js';
import { surfaceOf } from './events.js';
import { Planner, SWING, PLAN, V, arm, state, copyState, hold, copyHold, touches, IGNORE, aim } from './gibbon-plan.js';

export const GIB = {
  g: 1, // × the gravity dial
  fast: [2.1, 5.2],
  slow: [1.6, 2.4], // m/s under the hold, at a small and a full push: with the button, and the stick alone
  brisk: [1, 1.22], // at a small and a full push: × the speed at which holds as far apart as the widest of his last six make an even swing (even()): no faster, or he would only slap them and shoot over the next
  spot: 4.3,
  more: 2.4, // m/s swinging on the spot; how much more he may pump when nothing is in reach
  throw: 1.2,
  leap: 1.8, // m/s: the arm's throw on letting go for a far hold; on a leap
  legs: 8.4,
  pull: 4.8,
  hop: 5.4,
  auto: 6.6, // m/s: the strongest jump, the same from the arms alone, a jump to nothing, the jump the held button makes
  run: 4.2,
  walk: 2.2,
  acc: 15,
  limb: 3.3,
  perch: 0.03,
  climb: 2.4,
  limbAcc: 9,
  // perch: m, the thinnest branch (radius) he stands on; from GIBBON.walk on he runs along it
  lean: 1.5, // m/s²: in a fall, with nothing to go for
  feet: 50, // m/s²: how hard his feet stop him at a trunk
  fall: 13.5, // m/s: leaves and twigs slow a long fall
  other: -7, // what a second choice must be worth (js/move/gibbon-plan.js V), or he looks again
  out: 1, // m: how much higher than his hips the next hold may be when he lets himself fall out of a round he cannot leave
  loose: 1,
  up: 0.52,
  astray: 0.3, // after so many looks for nothing any hold will do, back or down; how far past the hold (sine) he then lets go and flies on
  twist: 1.25, // rad: how far the chest turns to each side of the way
};
const { sqrt, abs, min, max, hypot, sin, cos, atan2, PI } = Math,
  angle = (a) => atan2(sin(a), cos(a)),
  SUP = { y: 0, surf: null },
  AT = hold(),
  A = { ex: 0.5, ez: 0.5, vt: 0.5, still: false };
const BODY = GIBBON.trunk + GIBBON.neck + GIBBON.head / 2,
  HALF = GIBBON.shoulders / 2,
  KEEP = GIBBON.reach - 0.005;
// m/s under the hold at which holds d m apart are met after a swing of 33 degrees to each side and a flight between them
const even = (d) => sqrt((max(0, d - 1.09 * SWING.best) * 9.81) / 0.915 + 2 * 9.81 * SWING.best * 0.161);
const limbHold = () => ({
  on: false,
  x: 0.5,
  y: 0.5,
  z: 0.5,
  r: 0.5,
  tx: 0.5,
  ty: 0.5,
  tz: 0.5,
  limb: null,
  s: 0.5,
  t: 9.5,
  key: -1,
});

export class Gibbon {
  constructor(R) {
    this.R = R;
    this.S = state();
    this.H = hold();
    this.plan = { on: false, h: hold(), S: state(), tr: 0.5, tf: 0.5, boost: 0.5, J: 0.5 };
    this.planner = new Planner();
    this.again = this.planner.blank();
    this.up0 = { x: 0.1, y: 1.5, z: 0.1 };
    this.recent = Array.from({ length: 10 }, () => ({ limb: null, s: 0.5, x: 0.5, y: 0.5, z: 0.5, dx: 0.5, dz: 0.5 }));
    this.at = 0;
    this.W = {
      limbs: null,
      G: 9.81,
      vt: 0.5,
      dx: 0.5,
      dz: 0.5,
      leap: false,
      fall: false,
      loose: false,
      turning: false,
      easy: 0.5,
      recent: this.recent,
      low: 1.3,
      at: 0,
      loops: 0,
      hand: false,
      up: null,
      not: null,
      throw: GIB.throw,
      under: 1e9,
      stand: null,
      ground: (x, z) => R.world.terrainY(x, z),
    };
    this.pub = {
      gait: 'stand',
      up: { x: 0.1, y: 1.5, z: 0.1 },
      face: { x: 0.1, y: 0.1, z: 1.5 },
      hand: [limbHold(), limbHold()],
      foot: [limbHold(), limbHold()],
      next: null,
      arc: 0.5,
      pull: 0.5,
      drive: 0.5,
      crouch: 0.5,
      way: 0.5,
      home: { x: 0.5, y: 0.5, z: 0.5 },
    };
    this.W.up = this.pub.up;
    this.nextHold = { i: 0, x: 0.5, y: 0.5, z: 0.5, r: 0.5, tx: 0.5, ty: 0.5, tz: 0.5, in: 0.5 };
    this.work = { arm: 0.5, throw: 0.5 };
    this.gave = Array.from({ length: 6 }, () => ({ x: 1e9, z: 1e9 }));
    this.gx = this.gz = 0.5;
    this.gaps = [3, 3, 3, 3, 3, 3];
    this.reset();
  }
  forget() {
    if (this.gaveAt < 0) return;
    this.gaveAt = -1;
    for (const q of this.gave) q.x = q.z = 1e9;
  } // the places on the ground that led nowhere
  // a new body, or one put somewhere else
  reset() {
    Object.assign(this, {
      mode: 'foot',
      hand: 1,
      since: 0,
      fl: 0,
      more: 0,
      below: 1e9,
      leapT: 0,
      held: false,
      hurry: 0,
      tired: 0,
      refine: 0,
      twist: 0,
      turn: 0,
      u: 0,
      two: 0,
      still: 0,
      phase: 0,
      speed: 0,
      rx: 1,
      rz: 0,
      from: 0,
      cool: 0,
      hunt: 0,
      ph: 0,
      dir: 1,
      r0: 0.5,
      along: 0,
      ux: 0,
      uy: 0,
      uz: 0,
      soon: false,
      seen: null,
      tries: 0,
      notT: 0,
      no: null,
      wedged: 0,
      dead: 0,
      deadX: 0,
      deadZ: 0,
      fresh: false,
      loops: 0,
      bumps: 0,
      quiet: 0,
      calls: 0,
      idle: 0,
      markS: 0,
      went: 0,
      gap: 0,
      pace: 3,
      gapAt: 0,
      at0: 0,
      look: 0,
      goal: null,
      push: false,
      go: false,
      m: 0,
      way: 0,
    });
    this.planner.stop();
    this.plan.on = false;
    for (const q of this.recent) q.limb = null;
    this.gaps.fill(3);
    this.forget();
    this.work.arm = this.work.throw = 0;
    const p = this.pub;
    p.crouch = 0;
    p.gait = 'stand';
    p.next = null;
    p.arc = p.pull = p.drive = 0;
    p.up.x = p.up.z = 0;
    p.up.y = 1;
    for (const h of p.hand.concat(p.foot)) {
      h.on = false;
      h.t = 9;
    }
    const b = this.R.body,
      S = this.S;
    if (!b) return;
    S.x = b.pos.x;
    S.y = b.pos.y + GIBBON.hip;
    S.z = b.pos.z;
    S.vx = b.vel.x;
    S.vy = b.vel.y;
    S.vz = b.vel.z;
    S.L = SWING.mid;
    S.w = S.pull = 0;
    this.way = b.yaw;
    p.way = b.yaw;
    p.home.x = S.x;
    p.home.y = S.y;
    p.home.z = S.z;
    p.face.x = sin(b.yaw);
    p.face.y = 0;
    p.face.z = cos(b.yaw);
    if (b.state === 'air') this.mode = 'fly';
  }

  // ---------------------------------------------------------------- one step of 1/120 s
  step(R, dt, w) {
    const b = R.body,
      S = this.S,
      W = this.W;
    if (b.gib !== this.pub) {
      b.gib = this.pub;
      b.web = null;
      b.flew = false;
      this.reset();
    }
    W.limbs = R.world.limbs || null;
    W.G = 9.81 * GIB.g * R.gf;
    this.since += dt;
    this.cool = max(0, this.cool - dt);
    this.leapT = max(0, this.leapT - dt);
    const m = min(1, w.mag),
      push = m > 0.15;
    if (push) {
      W.dx = w.v.x / w.mag;
      W.dz = w.v.z / w.mag;
    } else {
      W.dx = sin(this.way);
      W.dz = cos(this.way);
    }
    this.push = push;
    this.m = m;
    const go = !!w.web,
      letGo = this.held && !go;
    this.held = go;
    this.go = go;
    W.leap = this.leapT > 0;
    W.throw = W.leap ? GIB.leap : GIB.throw;
    W.fall = false;
    W.under = this.below;
    W.stand = null;
    W.loose = this.tries > GIB.loose;
    W.loops = this.loops;
    W.easy = 1 - m;
    {
      const v = hypot(S.vx, S.vz);
      W.turning = push && v > 1 && S.vx * W.dx + S.vz * W.dz < 0.5 * v;
    }
    this.notT = max(0, this.notT - dt);
    W.not = this.notT > 0 ? this.no : null;
    W.hand = !go && !W.leap;
    W.vt =
      (go
        ? min(
            GIB.fast[0] + (GIB.fast[1] - GIB.fast[0]) * m,
            (GIB.brisk[0] + (GIB.brisk[1] - GIB.brisk[0]) * m) * even(this.pace),
          )
        : GIB.slow[0] + (GIB.slow[1] - GIB.slow[0]) * m) + this.more;
    this.pub.drive = push ? (go ? m : 0.4 * m) : 0;
    if (!W.limbs && this.mode !== 'fly') this.mode = 'foot';
    if (go || push || S.vx * S.vx + S.vz * S.vz > 0.5) this.quiet = 0;
    else if ((this.quiet += dt) > 7) {
      this.quiet = -14 - 9 * ((this.calls++ * 0.618) % 1);
      this.tell('call', null);
    } // sits still for a while: he calls
    switch (this.mode) {
      case 'hold':
        this.hang(R, dt, w, letGo);
        break;
      case 'fly':
        this.fly(R, dt, w);
        break;
      case 'foot':
        this.foot(R, dt, w);
        break;
      case 'stand':
        this.stand(R, dt, w);
        break;
      case 'climb':
        this.climb(R, dt, w);
        break;
      default:
        this.over(dt);
    }
    b.state = this.mode === 'fly' ? 'air' : this.mode === 'foot' ? 'ground' : 'limb';
    b.pos.set(S.x, S.y - GIBBON.hip, S.z);
    b.vel.set(S.vx, S.vy, S.vz);
    this.show(b, dt);
    b.yaw = this.way;
    if (b.pos.y > b.peakY || b.state !== 'air') b.peakY = b.pos.y;
  }
  tell(what, limb) {
    const S = this.S;
    this.R.emit('gibbon', {
      what,
      hand: this.hand ? 'r' : 'l',
      limb: limb ? limb.id : null,
      speed: hypot(S.vx, S.vy, S.vz),
    });
  }

  // ---------------------------------------------------------------- hanging and swinging from a hand
  hang(R, dt, w, letGo) {
    const S = this.S,
      H = this.H,
      W = this.W,
      P = this.plan,
      sp = hypot(S.vx, S.vy, S.vz),
      fwd = S.vx * sin(this.way) + S.vz * cos(this.way);
    if (w.crouchTap) {
      this.tell('release', H.limb);
      this.leave();
      this.below = S.y - 0.35;
      this.cool = 0.12;
      return;
    }
    if (w.jump) {
      if (sp < 2.4 && this.climbOver()) return;
      this.leapT = 0.6;
      W.leap = true;
      W.throw = GIB.leap;
      this.planner.stop();
      P.on = false;
      if (sp < 2.4 && this.spring(R, GIB.pull)) return;
      if (sp < 1.5 && H.limb.kind === 'vine') {
        this.onto(H.limb, H.s);
        return;
      }
    }
    if (letGo && sp > 1.8) {
      this.leapT = 0.45;
      W.leap = true;
      W.throw = GIB.leap;
      this.planner.stop();
      P.on = false;
      this.hurry = 1;
    }
    const travel = (this.push && (this.go || this.since > 0.15)) || this.leapT > 0;
    if (travel) {
      this.think(dt);
      if (this.mode !== 'hold') return;
    } else {
      this.planner.stop();
      P.on = false;
      this.more = 0;
    }
    if (this.loops > 1 && this.push && S.vx * W.dx + S.vz * W.dz > 1 && S.vy > 0) {
      this.loops = 0;
      this.no = H.limb;
      this.notT = 2.5;
      if (this.upToLeap()) return;
      this.tell('release', H.limb);
      this.leave();
      this.below = S.y + GIB.out;
      return;
    } // going round and round: out into the open and down a storey
    if (this.go && this.push && this.since > 0.12 && (!P.on || (P.J < V.poor && P.tr > 0.25)) && this.offGoing())
      return;
    if (P.on) {
      if (P.tr <= dt / 2) {
        this.letGo(P);
        if (this.mode !== 'hold' || this.since === 0) return;
      } else P.tr -= dt;
    } else if (this.hurry && this.leapT < 0.2 && S.vy > 0.2 && fwd > 1) {
      this.tell('release', H.limb);
      this.leave();
      return;
    }
    if (this.leapT <= 0) this.hurry = 0;
    // which way to swing
    if (P.on) aim(A, H, P.h, W);
    else {
      A.ex = W.dx;
      A.ez = W.dz;
    }
    A.still = !travel && !this.go;
    A.vt = travel ? W.vt : this.go ? GIB.spot : 0;
    const e0 = S.w;
    arm(S, H, A, W.G, dt);
    this.work.arm += S.w - e0;
    if (this.bump(H.limb, P.on ? P.h.limb : null) && sp < 0.6) {
      if ((this.wedged += dt) > 0.35 && travel) {
        this.wedged = 0;
        const o = IGNORE.hit;
        this.tell('release', H.limb);
        if (o?.kind === 'limb' && this.place({ x: IGNORE.x, y: IGNORE.y, z: IGNORE.z }, 0.3)) return;
        this.leave();
        this.cool = 0.1;
        return;
      }
    } else this.wedged = max(0, this.wedged - dt); // he lies on another branch: onto it, or off
    if (hypot(S.x - H.x, S.y - H.y, S.z - H.z) > SWING.long + 0.04) {
      this.tell('release', H.limb);
      this.leave();
      return;
    } // pushed off it: no arm is that long
    const floor = R.world.terrainY(S.x, S.z) + 0.34;
    if (S.y < floor) {
      S.y = floor;
      if (S.vy < 0) S.vy = 0;
      if (!travel && sp < 1.2) {
        this.tell('release', H.limb);
        this.mode = 'foot';
        this.since = 0;
        this.hands();
      }
    }
    this.still = A.still && sp < 0.6 ? this.still + dt : 0;
  }
  // the planner's answer, kept up to date
  think(dt) {
    const Pl = this.planner,
      P = this.plan,
      W = this.W,
      S = this.S;
    if (Pl.state !== 'idle' && (Pl.dx * W.dx + Pl.dz * W.dz < 0.94 || abs(Pl.vt - W.vt) > 0.9 || Pl.leap !== W.leap)) {
      Pl.stop();
      if (P.on && W.turning) {
        const x = P.h.x - this.H.x,
          z = P.h.z - this.H.z;
        if (x * W.dx + z * W.dz < 0.2 * hypot(x, z)) P.on = false;
      }
    }
    if (Pl.state === 'idle') {
      if (this.tired > 0) {
        this.tired -= dt;
        return;
      }
      Pl.dx = W.dx;
      Pl.dz = W.dz;
      Pl.vt = W.vt;
      Pl.leap = W.leap;
      Pl.begin(W, this.S, this.H, this.since, this.gap);
      this.seen = null;
      this.fresh = true;
    }
    Pl.work(dt);
    if (Pl.best && Pl.best !== this.seen) {
      const c = Pl.best;
      this.seen = c;
      const age = Pl.age - dt;
      if (c.tr - age > -dt / 2) this.adopt(c, age);
      else {
        const n = this.here();
        if (Pl.scan(n, c, PLAN.horizon) && Pl.clear(n, c)) this.adopt(c, 0);
        else {
          Pl.stop();
          return;
        }
      }
    }
    if (Pl.state !== 'done') return;
    if (
      !Pl.best ||
      (this.fresh && Pl.best.J < V.poor && (Pl.best.h.x - this.H.x) * W.dx + (Pl.best.h.z - this.H.z) * W.dz < 0.6)
    ) {
      // nothing to go for, or nothing worth it: higher, then with both arms, then up onto the branch to leap with the legs, or let go
      this.fresh = false;
      P.on = false;
      if (!Pl.met) this.more = min(GIB.more, this.more + 0.6);
      this.tired = 0.06;
      const n = ++this.tries;
      if (this.H.limb.kind === 'vine' && n > 1 && this.go) {
        Pl.stop();
        this.onto(this.H.limb, this.H.s);
        return;
      }
      if (n > 2 && this.go && this.spring(this.R, GIB.pull)) return;
      if (n > 3 && this.go && this.upToLeap()) return;
      if (n > 18) {
        this.tell('release', this.H.limb);
        this.leave();
        this.cool = 0.08;
        return;
      }
      if (!Pl.best || n < 5) {
        Pl.stop();
        return;
      }
      const here = this.here(),
        c = Pl.best;
      if (Pl.scan(here, c, PLAN.horizon) && Pl.clear(here, c)) this.adopt(c, 0); // then that
    }
    if (!P.on) {
      Pl.stop();
      return;
    }
    if (
      this.go &&
      P.tr > 0.6 &&
      this.tries === 0 &&
      S.vx * S.vx + S.vy * S.vy + S.vz * S.vz < 8 &&
      this.since < 0.6 &&
      this.spring(this.R, GIB.pull)
    )
      return; // out of a hang: no long swinging up, both arms throw him at the next hold
    if (P.on && (this.refine += dt) > 0.05 && P.tr > 0.02) {
      this.refine = 0;
      const c = this.again;
      copyHold(c.h, P.h);
      c.pre = 0;
      const n = this.here();
      if (
        (Pl.scan(n, c, P.tr + 0.05, P.tr - 0.05) && Pl.clear(n, c)) ||
        (Pl.scan(n, c, P.tr + 0.02, max(0, P.tr - 0.01)) && Pl.clear(n, c))
      )
        this.adopt(c, 0);
      else this.other();
    } // (the best moment near it may lie behind a limb: then the moment itself)
  }
  // nothing to go for and the swing is running out: he does not ride it up to a standstill, he lets go while it still carries him and takes what comes, lower down
  offGoing() {
    const S = this.S,
      H = this.H,
      W = this.W,
      v = hypot(S.vx, S.vz);
    if (
      v < 1.8 ||
      S.vy < 0.3 ||
      S.vx * W.dx + S.vz * W.dz < GIB.astray * v ||
      ((S.x - H.x) * S.vx + (S.z - H.z) * S.vz) / v < GIB.up * hypot(S.x - H.x, S.y - H.y, S.z - H.z)
    )
      return false;
    this.tell('release', H.limb);
    this.leave();
    this.cool = 0.02;
    return true;
  }
  // the hold he was going for is out of his reach now: another one at once, or look again
  other() {
    const Pl = this.planner,
      c = Pl.second(this.W, this.here());
    if (c && c.J > GIB.other) this.adopt(c, 0);
    else {
      this.plan.on = false;
      Pl.stop();
    }
  }
  here() {
    const n = (this.me ||= {
      S: state(),
      H: hold(),
      on: true,
      own: true,
      lv: 0,
      paths: [],
      ways: 0,
      slow: false,
      held: 0,
      gap: 0,
    });
    n.ways = 0;
    n.gap = this.gap;
    copyState(n.S, this.S);
    copyHold(n.H, this.H);
    n.held = this.since;
    return n;
  }
  adopt(c, age) {
    const P = this.plan;
    P.on = true;
    copyHold(P.h, c.h);
    copyState(P.S, c.S);
    P.tr = c.tr - age;
    P.tf = c.tf;
    P.boost = c.boost;
    P.J = c.J;
  }
  letGo(P) {
    const S = this.S,
      c = this.again;
    copyHold(c.h, P.h);
    if (!this.planner.meets(this.W, S, c, P.boost) || (c.tf > 0.1 && !this.planner.clear(this.here(), c))) {
      this.other();
      return;
    }
    P.tf = c.tf;
    copyState(P.S, c.S); // asked once more, from where he really is
    const sp = hypot(S.vx, S.vy, S.vz);
    if (P.boost && sp > 1) {
      const k = 1 + P.boost / sp;
      S.vx *= k;
      S.vy *= k;
      S.vz *= k;
      this.work.throw += ((sp + P.boost) ** 2 - sp * sp) / 2;
    }
    if (P.tf <= 0.012) {
      this.take(P.h);
      return;
    } // the other hand already has the next one
    this.tell(this.leapT > 0 ? 'leap' : 'release', this.H.limb);
    this.leave();
    P.on = true;
    this.fl = P.tf;
    this.ahead(P);
  }
  ahead(P) {
    // while he flies: the way on from the hold he flies to
    const Pl = this.planner,
      W = this.W;
    Pl.stop();
    this.seen = null;
    this.soon = this.push;
    if (!this.push) return;
    const l = W.leap,
      f = W.fall;
    W.leap = W.fall = false;
    Pl.dx = W.dx;
    Pl.dz = W.dz;
    Pl.vt = W.vt;
    Pl.leap = false;
    Pl.begin(W, P.S, P.h, 0, this.H.limb ? hypot(P.h.x - this.H.x, P.h.y - this.H.y, P.h.z - this.H.z) : 0);
    W.leap = l;
    W.fall = f;
  }
  leave() {
    const u = this.pub.up,
      o = this.up0;
    o.x = u.x;
    o.y = u.y;
    o.z = u.z;
    this.mode = 'fly';
    this.since = 0;
    this.plan.on = false;
    this.hunt = 0;
    this.soon = false;
    this.more = 0;
    this.hurry = 0;
    this.planner.stop();
    this.R.body.airT = 0;
    this.hands();
  }
  hands() {
    const p = this.pub;
    for (let i = 0; i < 2; i++) {
      const a = p.hand[i],
        b = p.foot[i];
      if (a.on) {
        a.on = false;
        a.t = 0;
      }
      if (b.on) {
        b.on = false;
        b.t = 0;
      }
    }
  }
  // the free hand closes round h
  take(h) {
    const S = this.S,
      p = this.pub,
      flew = this.mode === 'fly';
    if (hypot(S.x - h.x, S.y - h.y, S.z - h.z) > SWING.long + 0.02) {
      this.plan.on = false;
      this.planner.stop();
      this.hunt = 0;
      this.soon = false;
      if (flew) this.tell('miss', h.limb);
      return;
    } // not where he thought: nobody is pulled to a branch
    this.hand = 1 - this.hand;
    this.gap = this.H.limb ? hypot(h.x - this.H.x, h.y - this.H.y, h.z - this.H.z) : 0;
    this.gaps[(this.gapAt = (this.gapAt + 1) % this.gaps.length)] = min(this.gap, 3);
    this.pace = 1;
    for (let i = 0; i < this.gaps.length; i++) this.pace = max(this.pace, this.gaps[i]);
    copyHold(this.H, h);
    const e = p.hand[this.hand];
    setHold(e, h, h.limb, h.s);
    e.on = true;
    e.t = 0;
    for (const f of p.foot)
      if (f.on) {
        f.on = false;
        f.t = 0;
      }
    let back = false;
    for (let i = 1; i < 4; i++) {
      const o = this.recent[(this.at + 10 - i) % 10];
      if (
        o.limb &&
        o.dx * this.W.dx + o.dz * this.W.dz > 0.3 &&
        hypot(h.x - o.x, h.y - o.y, h.z - o.z) < (i > 2 ? 2.2 : 1.2)
      )
        back = true;
    }
    this.loops = back ? this.loops + 1 : 0;
    const q = this.recent[(this.at = (this.at + 1) % this.recent.length)];
    q.limb = h.limb;
    q.s = h.s;
    q.x = h.x;
    q.y = h.y;
    q.z = h.z;
    q.dx = this.W.dx;
    q.dz = this.W.dz;
    this.W.at = this.at;
    S.L = clamp(hypot(S.x - h.x, S.y - h.y, S.z - h.z), SWING.short, SWING.long);
    this.mode = 'hold';
    this.since = 0;
    this.below = 1e9;
    this.more = 0;
    this.tries = 0;
    this.dead = 0;
    this.plan.on = false;
    this.two = 0;
    this.leapT = 0;
    this.hurry = 0;
    this.tired = 0;
    this.forget();
    this.tell('catch', h.limb);
    if (flew && this.soon && this.push) this.planner.age = 0;
    else this.planner.stop();
    this.soon = false;
    this.seen = null;
  }
  nearHand(h) {
    const f = this.pub.face;
    return (h.x - this.S.x) * -f.z + (h.z - this.S.z) * f.x > 0 ? 1 : 0;
  }

  // ---------------------------------------------------------------- in the air: a stone, until a hand has something
  fly(R, dt, w) {
    const S = this.S,
      W = this.W,
      P = this.plan,
      b = R.body;
    b.airT = (b.airT || 0) + dt;
    S.pull = 0;
    const y0 = S.y;
    S.x += S.vx * dt;
    S.z += S.vz * dt;
    S.y += S.vy * dt - (W.G * dt * dt) / 2;
    S.vy -= W.G * dt;
    if (w.crouchTap) {
      P.on = false;
      this.planner.stop();
      this.soon = false;
      this.below = S.y - 0.35;
      this.cool = 0.1;
    }
    if (P.on) {
      this.fl -= dt;
      if (
        this.push &&
        this.fl > 0.04 &&
        this.planner.state !== 'idle' &&
        this.planner.dx * W.dx + this.planner.dz * W.dz < 0.94
      )
        this.ahead(P);
      if (this.soon) {
        this.planner.work(dt);
        this.planner.age = 0;
      }
      if (this.bump(P.h.limb, this.since < 0.12 ? this.H.limb : null) && !this.still_(P)) {
        P.on = false;
        this.tell('miss', P.h.limb);
        this.hunt = 0;
        this.planner.stop();
        this.soon = false;
      } else if (this.fl <= dt / 2) {
        this.take(P.h);
        return;
      }
    } else {
      if (this.push) {
        const k = GIB.lean * dt;
        S.vx += W.dx * k;
        S.vz += W.dz * k;
        const v = hypot(S.vx, S.vz);
        if (v > 7) {
          S.vx *= 7 / v;
          S.vz *= 7 / v;
        }
      }
      if (S.vy < -GIB.fall) S.vy = -GIB.fall;
      this.bump(null, null);
      if (W.limbs && this.cool <= 0 && !w.crouch) this.reach(dt);
      if (!P.on && S.vy < -0.5 && this.alight()) return;
    }
    b.pos.set(S.x, S.y - GIBBON.hip, S.z);
    R.world.keepOnTile(b.pos);
    S.x = b.pos.x;
    S.z = b.pos.z;
    const sup = R.world.support(S.x, S.z, max(y0, S.y) - GIBBON.hip + 0.06, undefined, SUP);
    if (S.y - GIBBON.hip <= sup.y && S.vy <= 0) this.land(R, sup);
  }
  // he brushed something: does he still come to P.h?
  still_(P) {
    const c = this.again;
    copyHold(c.h, P.h);
    this.W.fall = true;
    const yes = this.planner.meets(this.W, this.S, c, 0);
    this.W.fall = false;
    if (!yes || c.tf < 0.01) return false;
    P.tf = this.fl = c.tf;
    copyState(P.S, c.S);
    const u = this.pub.up,
      o = this.up0;
    o.x = u.x;
    o.y = u.y;
    o.z = u.z;
    return true;
  }
  // nothing planned: any hold that this fall meets
  reach(dt) {
    const Pl = this.planner,
      W = this.W;
    W.fall = true;
    if (Pl.state === 'idle') {
      if ((this.hunt -= dt) > 0) return;
      const l = W.leap;
      W.leap = false;
      Pl.begin(W, this.S, null);
      W.leap = l;
    }
    Pl.work(dt);
    if (!Pl.nodes[0].done) return;
    const c = Pl.best,
      t = c ? c.tf - Pl.age + dt : -1;
    if (t > 0 && t < 1.4) {
      this.hand = 1 - this.nearHand(c.h);
      this.adopt(c, 0);
      this.fl = t;
      const u = this.pub.up,
        o = this.up0;
      o.x = u.x;
      o.y = u.y;
      o.z = u.z;
      this.ahead(this.plan);
    } else {
      Pl.stop();
      this.hunt = 0.04;
    }
  }
  alight() {
    // feet onto a thick branch under him
    const S = this.S,
      W = this.W;
    if (!W.limbs) return false;
    const y = S.y - GIBBON.hip,
      l = beneath(W.limbs, S.x, y, S.z, 0.2 + max(0, -S.vy) / 120);
    if (!l || !walkable(l, UNDER.s) || y > UNDER.y + UNDER.r + 0.06 || this.below < UNDER.y + 0.5) return false;
    const v = S.vy;
    this.put(l, UNDER.s);
    this.tell('land', l);
    this.pub.crouch = clamp(-v / 9, 0.2, 1);
    W.limbs.at(l, UNDER.s, AT);
    this.speed = this.went = clamp(S.vx * AT.tx + S.vz * AT.tz, -GIB.limb, GIB.limb);
    return true;
  }
  // onto a branch, standing, from anywhere: the nearest walkable place to p within 1 m. → true when there is one (reach less than 1: he gets there by himself)
  place(p, reach = 1) {
    const W = this.W,
      S = this.S;
    W.limbs = this.R.world.limbs || null;
    if (!W.limbs) return false;
    const l = beneath(W.limbs, p.x, p.y, p.z, reach);
    if (!l || !walkable(l, UNDER.s)) return false;
    this.put(l, UNDER.s);
    W.limbs.at(l, UNDER.s, AT);
    copyInto(this.H, AT);
    if (reach === 1) {
      S.x = AT.x;
      S.y = AT.y + AT.r + GIBBON.hip;
      S.z = AT.z;
    }
    S.vx = S.vy = S.vz = 0;
    return true;
  }
  put(l, s) {
    this.W.limbs ||= this.R.world.limbs;
    const W = this.W,
      at = (q) => {
        W.limbs.at(l, q, AT);
        return touchUp(W, AT.x, AT.y + AT.r + GIBBON.hip, AT.z, l);
      };
    if (at(s))
      for (let d = 0.1; d < 1.2; d += 0.1) {
        if (s + d < l.length && walkable(l, s + d) && !at(s + d)) {
          s += d;
          break;
        }
        if (s - d > 0 && !at(s - d)) {
          s -= d;
          break;
        }
      } // where there is room for him
    this.mode = 'stand';
    this.H.limb = l;
    this.H.s = this.markS = s;
    this.since = 0;
    this.speed = this.went = 0;
    this.idle = 0;
    this.below = 1e9;
    this.planner.stop();
    this.plan.on = false;
    this.hands();
    this.hunt = 0.2;
  }
  land(R, sup) {
    // soft, on all fours, from any height
    const S = this.S,
      b = R.body,
      vy = max(0, -S.vy),
      sp = hypot(S.vx, S.vz),
      keep = clamp(1 - vy * 0.04, 0.4, 0.95);
    S.y = sup.y + GIBBON.hip;
    S.vy = 0;
    S.vx *= keep;
    S.vz *= keep;
    this.mode = 'foot';
    this.since = 0;
    this.below = 1e9;
    this.planner.stop();
    this.plan.on = false;
    this.pub.crouch = clamp(vy / 8, 0.1, 1);
    b.surf = sup.surf;
    this.cool = 0.15 + 0.03 * vy;
    R.emit('land', {
      how: 'feet',
      drop: min((vy * vy) / 19.62, 2.5),
      vy: min(vy, 7),
      speed: sp,
      surface: surfaceOf(sup.surf),
      airT: b.airT || 0,
    });
    this.tell('land', null);
    this.hands();
  }

  // ---------------------------------------------------------------- on the ground: upright, arms up
  foot(R, dt, w) {
    const S = this.S,
      W = this.W,
      b = R.body,
      M = this.pub;
    M.crouch = max(0, M.crouch - dt * (this.push ? 3.2 : 2));
    let want = this.push ? (this.go || w.run || w.analog ? GIB.run * this.m : GIB.walk) : 0,
      dx = W.dx,
      dz = W.dz;
    if (W.limbs && this.go && this.cool <= 0 && (this.hunt -= dt) <= 0) {
      this.hunt = 0.1;
      const wx = W.dx,
        wz = W.dz;
      if (!this.push) {
        const a = this.way + 2.4 * this.look++;
        W.dx = sin(a);
        W.dz = cos(a);
      } // nobody says where to: he looks round for a branch to jump to, one way after the other
      const off = this.spring(R, this.since > 0.5 ? GIB.legs : GIB.auto);
      W.dx = wx;
      W.dz = wz;
      if (off) return;
      const was = this.goal,
        G = (this.goal = this.toward(S, W));
      if (!was || !G || hypot(G.x - this.gx, G.z - this.gz) > 0.5) this.at0 = 0;
      else if (hypot(G.x - S.x, G.z - S.z) < 1 || hypot(S.vx, S.vz) < 0.3) this.at0 += 0.1;
      if (G) {
        this.gx = G.x;
        this.gz = G.z;
      }
      if (G && !this.push && this.at0 > 0.5) {
        const q = this.gave[(this.gaveAt = (this.gaveAt + 1) % this.gave.length)];
        q.x = G.x;
        q.z = G.z;
        this.goal = null;
        this.at0 = 0;
        this.hunt = 0;
      } // he is there and it leads nowhere: the next place, and a trunk or a vine at that
    }
    if (this.go && this.goal) {
      const x = this.goal.x - S.x,
        z = this.goal.z - S.z,
        d = hypot(x, z);
      if (d > (this.goal.climb ? 0.2 : 0.6) && (!this.push || (x * dx + z * dz) / d > 0.5)) {
        const k = this.push ? 0.6 : 1;
        dx = dx * (1 - k) + (x / d) * k;
        dz = dz * (1 - k) + (z / d) * k;
        const n = hypot(dx, dz) || 1;
        dx /= n;
        dz /= n;
        if (!this.push) want = GIB.run * 0.8;
      }
    }
    want *= 1 - 0.7 * M.crouch;
    const ax = dx * want - S.vx,
      az = dz * want - S.vz,
      a = hypot(ax, az),
      k = a > GIB.acc * dt ? (GIB.acc * dt) / a : 1;
    S.vx += ax * k;
    S.vz += az * k;
    R.world.roots?.steer(S, dt, !this.go && want > 3);
    b.pos.set(S.x + S.vx * dt, S.y - GIBBON.hip, S.z + S.vz * dt);
    b.vel.set(S.vx, 0, S.vz);
    R.world.pushOutTrunks(b.pos);
    R.world.keepOnTile(b.pos, b.vel);
    const wall = R.world.collideObs(b.pos, b.vel, GIBBON.stand);
    S.x = b.pos.x;
    S.z = b.pos.z;
    S.vx = b.vel.x;
    S.vz = b.vel.z;
    const sup = R.world.support(S.x, S.z, b.pos.y + 0.35, undefined, SUP);
    if (sup.y < b.pos.y - 0.4) {
      this.leave();
      S.vy = 0;
      return;
    }
    S.y = sup.y + GIBBON.hip;
    S.vy = 0;
    b.surf = sup.surf;
    S.pull = 0;
    this.stride(dt, sup.surf);
    if (wall && this.push && this.cool <= 0 && !wall.lid && !wall.limb && hypot(S.vx, S.vz) < 0.8) {
      const top = Math.min(wall.topMax, wall.top(S.x + dx * 0.5, S.z + dz * 0.5) ?? wall.topMax) - sup.y;
      if (top > 0.2 && top < 1.3) {
        S.vy = sqrt(2 * W.G * (top + 0.2));
        S.vx = dx * 1.8;
        S.vz = dz * 1.8;
        this.leave();
        this.cool = 0.12;
        return;
      }
    } // a rock or a log in his way: up onto it
    if (W.limbs) {
      const l = this.trunkNear(this.go ? 0.55 : 0.34);
      if (
        l &&
        (w.action ||
          ((this.go || w.jump) &&
            (l.kind === 'vine' ? this.go : NEAR.d < 0.34 && (this.push ? this.into() > 0.55 : this.goal?.l === l))))
      ) {
        this.onto(l, NEAR.s);
        return;
      }
      const y = S.y;
      if (this.bump(null, null)) {
        S.y = y;
        S.vy = 0;
        const o = IGNORE.hit;
        if (this.push && this.cool <= 0 && o?.kind === 'limb') {
          const top = IGNORE.y + IGNORE.wide - sup.y;
          if (top < 1.1 && IGNORE.wide > 0.06) {
            S.vy = sqrt(2 * W.G * (max(0, top) + 0.18));
            S.vx = W.dx * 1.6;
            S.vz = W.dz * 1.6;
            const t = this.cool;
            this.leave();
            this.cool = max(t, 0.1);
            return;
          }
        }
      }
    } // a fallen trunk: up onto it
    if (w.jump) {
      if (W.limbs && this.spring(R, GIB.legs)) return;
      S.vy = GIB.hop;
      this.leave();
      this.cool = 0.05;
      R.emit('jump', { vy: S.vy, speed: hypot(S.vx, S.vz), run: true, short: false });
    }
  }
  into() {
    const x = NEAR.x - this.S.x,
      z = NEAR.z - this.S.z,
      d = hypot(x, z) || 1;
    return (x * this.W.dx + z * this.W.dz) / d;
  }
  toward(S, W) {
    GOAL.gave = this.gave;
    GOAL.only = !this.push && this.gaveAt >= 0;
    GOAL.d = 1e9;
    GOAL.on = GOAL.climb = false;
    GOAL.l = null;
    GOAL.sx = S.x;
    GOAL.sy = S.y;
    GOAL.sz = S.z;
    GOAL.dx = W.dx;
    GOAL.dz = W.dz;
    W.limbs.near(S.x + W.dx * 3, S.y + 2, S.z + W.dz * 3, 7, seek);
    if (GOAL.on) return GOAL;
    // none within reach: the nearest one at all, when nobody says where to
    if (this.push) return null;
    for (const l of W.limbs.list) {
      if (l.kind === 'limb' && (GOAL.only || l.pts[1] > S.y + 4)) continue;
      const P = l.pts;
      if (given(P[0], P[2])) continue;
      const x = P[0] - S.x,
        z = P[2] - S.z,
        d = hypot(x, z);
      if (d < GOAL.d) {
        GOAL.d = d;
        GOAL.x = P[0];
        GOAL.z = P[2];
        GOAL.on = true;
        GOAL.l = l;
        GOAL.climb = l.kind !== 'limb';
      }
    }
    return GOAL.on ? GOAL : null;
  }
  stride(dt, surf) {
    const sp = hypot(this.S.vx, this.S.vz),
      h = Math.floor(this.ph / PI);
    this.ph += (sp * dt * PI) / (0.28 + 0.1 * sp);
    this.R.body.ph = this.ph;
    const n = Math.floor(this.ph / PI);
    if (n !== h)
      this.R.emit('footstep', {
        foot: n % 2 ? 'r' : 'l',
        speed: sp * 0.6,
        surface: surf === 'wood' ? 'wood' : surfaceOf(surf),
        state: this.mode === 'stand' ? 'limb' : 'ground',
      });
  }
  // from his legs to a hold: true when he is off
  spring(R, most) {
    const W = this.W,
      S = this.S;
    W.vt = GIB.fast[0] + (GIB.fast[1] - GIB.fast[0]) * max(this.m, 0.5);
    W.low = this.mode === 'foot' ? 2 : 1.3;
    const own = W.stand;
    if (this.mode === 'hold') W.stand = this.H.limb;
    const c = this.planner.spring(W, S, most, this.dead ? -14 : this.mode === 'climb' ? -5 : -1);
    W.low = 1.3;
    W.stand = own;
    if (!c) return false;
    const from = this.mode === 'hold' ? this.H.limb : null;
    this.work.throw += max(0, (c.vx ** 2 + c.vy ** 2 + c.vz ** 2 - (S.vx ** 2 + S.vy ** 2 + S.vz ** 2)) / 2);
    S.vx = c.vx;
    S.vy = c.vy;
    S.vz = c.vz;
    if (!from) this.hand = 1 - this.nearHand(c.h);
    this.tell('leap', from);
    if (this.mode === 'foot') R.emit('jump', { vy: c.vy, speed: hypot(c.vx, c.vz), run: true, short: false });
    this.leave();
    this.adopt(c, 0);
    this.fl = c.tf;
    this.ahead(this.plan);
    return true;
  }

  // ---------------------------------------------------------------- on top of a branch: upright, arms out
  stand(R, dt, w) {
    const S = this.S,
      H = this.H,
      W = this.W,
      l = H.limb,
      M = this.pub;
    W.stand = l;
    M.crouch = max(0, M.crouch - 2.5 * dt);
    W.limbs.at(l, H.s, AT);
    const th = hypot(AT.tx, AT.tz) || 1,
      along = (W.dx * AT.tx + W.dz * AT.tz) / th;
    let want =
      this.push && abs(along) > 0.35
        ? along * (this.go ? 1 : 0.75) * this.m * GIB.limb * clamp(H.r / GIBBON.walk, 0.35, 1)
        : 0;
    if (touchUp(W, S.x, S.y, S.z, l)) want = ((S.x - IGNORE.x) * AT.tx + (S.z - IGNORE.z) * AT.tz > 0 ? 1 : -1) * 1.2; // too near the trunk, or another limb: away from it along his own
    this.speed += clamp(want - this.speed, -GIB.limbAcc * dt, GIB.limbAcc * dt);
    let s = clamp(H.s + this.speed * dt, 0.05, l.length - 0.05);
    W.limbs.at(l, s, AT);
    if (
      s !== H.s &&
      (AT.r < GIB.perch ||
        abs(AT.ty) > 0.72 ||
        (touchUp(W, AT.x, AT.y + AT.r + GIBBON.hip, AT.z, l) &&
          ((IGNORE.x - AT.x) * AT.tx + (IGNORE.z - AT.z) * AT.tz) * this.speed > 0))
    ) {
      s = H.s;
      this.speed = 0;
      W.limbs.at(l, s, AT);
    }
    this.went += clamp((s - H.s) / dt - this.went, -45 * dt, 45 * dt);
    const went = this.went;
    H.s = s;
    copyInto(H, AT); // went: what he really does, not what he wanted
    if (abs(s - this.markS) > 0.25) {
      this.markS = s;
      this.idle = 0;
    } else this.idle += dt;
    const top = sqrt(max(0.05, 1 - AT.ty * AT.ty)),
      k = min(1, 14 * dt),
      nx = AT.x - S.x,
      ny = AT.y + AT.r / top + GIBBON.hip - S.y,
      nz = AT.z - S.z;
    S.vx = AT.tx * went;
    S.vy = AT.ty * went;
    S.vz = AT.tz * went;
    S.x += nx * k;
    S.y += ny * k;
    S.z += nz * k;
    S.pull = 0;
    this.stride(dt, 'wood');
    if (w.crouchTap) {
      this.under();
      return;
    }
    if (w.jump) {
      if (this.spring(R, GIB.legs)) return;
      S.vy = GIB.hop * 0.8;
      this.leave();
      this.cool = 0.25;
      return;
    }
    if (this.go && this.since > 0.2 && (this.hunt -= dt) <= 0) {
      this.hunt = 0.12;
      if (this.push && this.spring(R, this.since > 0.6 ? GIB.legs : GIB.auto)) return;
      if (this.dead && W.dx * this.deadX + W.dz * this.deadZ < 0.8) this.dead = 0;
      if (!this.push || (this.idle > 0.5 && !this.dead)) {
        this.under();
        return;
      }
      // the way ends here for good: off it and down a storey, over there it may go on, or the ground does
      if (this.idle > 0.9) this.further();
    }
  }
  further() {
    const S = this.S,
      W = this.W;
    this.dead = 0;
    this.no = this.H.limb;
    this.notT = 2.5;
    W.limbs.at(this.H.limb, this.H.s, AT);
    const y = AT.y,
      t = hypot(AT.tx, AT.tz) || 1,
      k = (W.dx * -AT.tz + W.dz * AT.tx) / t < 0 ? -1 : 1;
    this.tell('release', this.H.limb);
    this.leave();
    S.vx = (-AT.tz / t) * k * 2.2;
    S.vz = (AT.tx / t) * k * 2.2;
    S.vy = 0.8;
    this.below = y - 0.4;
    this.cool = 0.1;
    return true;
  }
  // ---- from under a branch onto it, and back: round its side, hands on it
  upToLeap() {
    if (!this.climbOver()) return false;
    this.dead = 1;
    this.deadX = this.W.dx;
    this.deadZ = this.W.dz;
    return true;
  } // the way ends here: up, and off with the legs, or stand and look
  climbOver() {
    const H = this.H,
      l = H.limb,
      W = this.W,
      S = this.S;
    if (!walkable(l, H.s) || hypot(S.vx, S.vy, S.vz) > 3) return false;
    W.limbs.at(l, H.s, AT);
    if (touchUp(W, AT.x, AT.y + AT.r + GIBBON.hip, AT.z, l)) return false;
    // round the side he hangs on, or the other one when there is wood there
    const t = hypot(AT.tx, AT.tz) || 1,
      x = -AT.tz / t,
      z = AT.tx / t,
      d = (S.x - AT.x) * x + (S.z - AT.z) * z,
      px = AT.x,
      py = AT.y,
      pz = AT.z;
    let side = abs(d) > 0.05 ? Math.sign(d) : S.vx * x + S.vz * z < 0 ? -1 : 1;
    const room = (k) => {
      const a0 = atan2(S.y - py, d * k),
        r0 = hypot(S.y - py, d),
        r1 = AT.r + GIBBON.hip,
        mid = 0.34 + AT.r;
      for (let i = 1; i < 10; i++) {
        const u = i / 10,
          q = u * u * (3 - 2 * u),
          a = a0 + (PI / 2 - a0) * q,
          m = 3 * q * (1 - q),
          r = (r0 + (r1 - r0) * q) * (1 - m) + mid * m,
          c = cos(a) * r,
          h = sin(a) * r;
        let ux = -x * k * c,
          uy = -h,
          uz = -z * k * c;
        const n = hypot(ux, uy, uz) || 1,
          f = 1 - u * u;
        ux = (ux / n) * f;
        uz = (uz / n) * f;
        uy = (uy / n) * f + 1 - f;
        if (
          touches(W, px + x * k * c, py + h, pz + z * k * c, 0.09) ||
          touches(W, px + x * k * c + ux * BODY, py + h + uy * BODY, pz + z * k * c + uz * BODY, 0.08)
        )
          return false;
      }
      return true;
    };
    if (!room(side)) {
      if (abs(d) > 0.3 || !room(-side)) return false;
      side = -side;
    }
    this.swingRound(1, side);
    return true;
  }
  under() {
    const S = this.S;
    this.W.limbs.at(this.H.limb, this.H.s, AT);
    if (AT.r <= GIBBON.hold[1] + 0.03) {
      this.swingRound(-1);
      return;
    }
    this.leave();
    const t = hypot(AT.tx, AT.tz) || 1;
    S.vx += (-AT.tz / t) * 1.6;
    S.vz += (AT.tx / t) * 1.6;
    S.vy = -0.5;
    this.cool = 0.05;
    this.below = this.H.y - 0.1;
  }
  swingRound(dir, side = 0) {
    // dir 1: up, -1: down; side: which side of the branch, when that is settled
    const H = this.H,
      S = this.S,
      p = this.pub;
    this.W.limbs.at(H.limb, H.s, AT);
    copyInto(H, AT);
    const t = hypot(H.tx, H.tz) || 1;
    this.rx = -H.tz / t;
    this.rz = H.tx / t;
    const d = (S.x - H.x) * this.rx + (S.z - H.z) * this.rz,
      v = S.vx * this.rx + S.vz * this.rz;
    if (side ? side < 0 : abs(d) > 0.05 ? d < 0 : v < 0) {
      this.rx = -this.rx;
      this.rz = -this.rz;
    }
    this.along = ((S.x - H.x) * H.tx + (S.z - H.z) * H.tz) / (t * t);
    const y = S.y - H.y - H.ty * this.along,
      e = side ? d * side : abs(d);
    this.from = atan2(y, e);
    this.r0 = hypot(y, e);
    this.u = 0;
    this.ux = S.vx;
    this.uy = S.vy;
    this.uz = S.vz;
    this.dir = dir;
    this.mode = dir > 0 ? 'up' : 'down';
    this.since = 0;
    this.planner.stop();
    this.plan.on = false;
    for (let i = 0; i < 2; i++) {
      const h = p.hand[i];
      if (!h.on) {
        h.on = true;
        h.t = 0;
      }
      const s = clamp(H.s + (i === this.hand ? 0 : 0.26), 0, H.limb.length);
      this.W.limbs.at(H.limb, s, AT);
      setHold(h, AT, H.limb, s);
    }
  }
  over(dt) {
    const S = this.S,
      H = this.H,
      up = this.dir > 0,
      T = up ? 0.62 : 0.42;
    this.u = min(1, this.u + dt / T);
    const u = this.u,
      k = u * u * (3 - 2 * u),
      a = this.from + ((up ? PI / 2 : -PI / 2) - this.from) * k,
      r1 = up ? H.r + GIBBON.hip : 0.86,
      mid = 0.34 + H.r,
      q = 3 * k * (1 - k),
      r = (this.r0 + (r1 - this.r0) * k) * (1 - q) + mid * q,
      c = cos(a) * r,
      o = this.along * (1 - k),
      e = T * u * (1 - u) * (1 - u) * (1 - u); // e: the swing he came with runs out
    const x = H.x + this.rx * c + H.tx * o + this.ux * e,
      y = H.y + sin(a) * r + H.ty * o + this.uy * e,
      z = H.z + this.rz * c + H.tz * o + this.uz * e;
    S.vx = (x - S.x) / dt;
    S.vy = (y - S.y) / dt;
    S.vz = (z - S.z) / dt;
    S.x = x;
    S.y = y;
    S.z = z;
    S.pull = 25;
    if (u < 1) return;
    if (up) {
      S.vx = S.vy = S.vz = 0;
      this.put(H.limb, H.s);
      this.tell('land', H.limb);
      this.pub.crouch = 0.5;
      this.hunt = 0.3;
      return;
    }
    S.vx = -this.rx * 1.2;
    S.vz = -this.rz * 1.2;
    S.vy = 0;
    const free = this.pub.hand[1 - this.hand];
    free.on = false;
    free.t = 0;
    S.L = r;
    this.mode = 'hold';
    this.since = 0;
    this.tired = 0;
    this.still = 0;
    this.two = 0;
  }

  // ---------------------------------------------------------------- up a trunk or a vine
  trunkNear(gap) {
    NEAR.l = null;
    NEAR.d = gap;
    const S = this.S;
    this.W.limbs.near(S.x, S.y, S.z, 1.2, nearTrunk);
    return NEAR.l;
  }
  onto(l, s) {
    const S = this.S,
      H = this.H;
    this.W.limbs.at(l, s, AT);
    H.limb = l;
    H.s = s;
    copyInto(H, AT);
    let x = S.x - AT.x,
      z = S.z - AT.z,
      d = hypot(x, z);
    if (d < 0.03) {
      x = -this.W.dx;
      z = -this.W.dz;
      d = 1;
    }
    this.rx = x / d;
    this.rz = z / d;
    const gap = H.r + (l.kind === 'vine' ? 0.15 : 0.2),
      x0 = this.rx,
      z0 = this.rz;
    for (let i = 0; i < 8; i++) {
      const a = (i & 1 ? 1 : -1) * ((i + 1) >> 1) * 0.8;
      this.rx = x0 * cos(a) - z0 * sin(a);
      this.rz = z0 * cos(a) + x0 * sin(a);
      if (!touchUp(this.W, H.x + this.rx * gap, H.y, H.z + this.rz * gap, l)) break;
    } // on the side where there is room
    this.mode = 'climb';
    this.since = 0;
    this.speed = clamp(S.vy, 0, 3);
    this.turn = 0;
    this.planner.stop();
    this.plan.on = false;
    this.phase = 0;
    this.hunt = 0.2;
    this.hands();
    this.tell('catch', l);
    this.R.body.surf = null;
  }
  climb(R, dt, w) {
    const S = this.S,
      H = this.H,
      W = this.W,
      l = H.limb,
      fwd = this.push ? -(W.dx * this.rx + W.dz * this.rz) * this.m : 0,
      side = this.push ? (W.dx * -this.rz + W.dz * this.rx) * this.m : 0,
      tall = l.length - 0.35;
    W.stand = l;
    let want = this.go ? (this.push || H.s < 2 ? 1 : 0) : abs(fwd) > 0.3 ? Math.sign(fwd) : 0;
    if (w.crouch) want = -1.3;
    want *= GIB.climb * (this.go ? 1.15 : 1);
    this.speed += clamp(want - this.speed, -14 * dt, 14 * dt);
    H.s += this.speed * dt;
    if (H.s > tall) {
      H.s = tall;
      this.speed = 0;
    }
    if (H.s < 0.1) H.s = 0.1;
    W.limbs.at(l, H.s, AT);
    copyInto(H, AT);
    const gap = AT.r + (l.kind === 'vine' ? 0.15 : 0.2);
    this.turn += clamp((abs(side) > 0.35 ? (side * 1.7) / max(0.35, gap) : 0) - this.turn, -12 * dt, 12 * dt);
    const a = this.turn * dt,
      c = cos(a),
      n = sin(a),
      x = this.rx * c - this.rz * n,
      z = this.rz * c + this.rx * n;
    this.rx = x;
    this.rz = z;
    if (touchUp(W, AT.x + x * gap, AT.y, AT.z + z * gap, l)) {
      let ax = AT.x + x * gap - IGNORE.x,
        az = AT.z + z * gap - IGNORE.z;
      const q = hypot(ax, az) || 1;
      ax /= q;
      az /= q;
      const k = 14 * dt;
      this.rx = x + ax * k;
      this.rz = z + az * k;
      const r = hypot(this.rx, this.rz) || 1;
      this.rx /= r;
      this.rz /= r;
      W.limbs.at(l, H.s, AT);
    } // another trunk beside it: round to the free side
    const k = min(1, 16 * dt) / dt;
    S.vx = (AT.x + x * gap - S.x) * k;
    S.vz = (AT.z + z * gap - S.z) * k;
    S.vy = (AT.y - S.y) * k;
    const v = hypot(S.vx, S.vy, S.vz);
    if (v > 4) {
      S.vx *= 4 / v;
      S.vy *= 4 / v;
      S.vz *= 4 / v;
    }
    S.x += S.vx * dt;
    S.y += S.vy * dt;
    S.z += S.vz * dt;
    S.pull = 12;
    this.phase += (abs(this.speed) * dt) / 0.42;
    const g = R.world.terrainY(S.x, S.z) + GIBBON.hip;
    if (S.y < g && this.speed <= 0) {
      S.y = g;
      S.vy = 0;
      this.mode = 'foot';
      this.since = 0;
      this.cool = 0.4;
      this.hands();
      this.tell('release', l);
      return;
    }
    if (w.crouchTap) {
      this.tell('release', l);
      this.leave();
      S.vx += this.rx * 0.8;
      S.vz += this.rz * 0.8;
      this.below = S.y - 0.35;
      this.cool = 0.2;
      return;
    }
    if (w.jump) {
      if (fwd > 0.3 || !this.push) {
        W.dx = this.rx;
        W.dz = this.rz;
      }
      if (this.spring(R, GIB.legs)) return;
      S.vx = this.rx * 3.2;
      S.vz = this.rz * 3.2;
      S.vy = 3.4;
      this.leave();
      this.cool = 0.05;
      return;
    }
    if (this.go && this.since > 0.35 && (this.hunt -= dt) <= 0) {
      this.hunt = 0.1;
      if (this.spring(R, this.since > 0.9 ? GIB.legs : GIB.auto)) return;
      if (H.s >= tall - 0.02 || this.since > 2.5) {
        const a = this.since * 2.4;
        W.dx = this.rx * cos(a) - this.rz * sin(a);
        W.dz = this.rz * cos(a) + this.rx * sin(a);
        this.dead = 1;
        const off = this.spring(R, GIB.legs);
        this.dead = 0;
        if (off) return;
        this.idle = this.speed < 0.2 ? this.idle + 0.1 : 0;
        if (this.since > 6 || this.idle > 1) {
          this.idle = 0;
          this.tell('release', l);
          this.leave();
          S.vx = this.rx * 2;
          S.vz = this.rz * 2;
          this.cool = 0.3;
        }
      }
    }
  }

  // ---------------------------------------------------------------- wood he must not go through: pushed out of it, the speed into it lost
  bump(a, c) {
    const S = this.S,
      W = this.W,
      u = this.pub.up;
    if (!W.limbs) return false;
    let hit = false;
    const v0 = hypot(S.vx, S.vy, S.vz);
    if (v0 > 2 && !this.plan.on) {
      // no way chosen and something right ahead: his feet are there first and take the speed off
      IGNORE.a = a;
      IGNORE.b = c;
      IGNORE.c = null;
      const q = min(0.5, v0 * 0.075) / v0;
      if (touches(W, S.x + S.vx * q, S.y + S.vy * q, S.z + S.vz * q, PLAN.body) && IGNORE.wide > 0.028) {
        let nx = IGNORE.x - S.x,
          ny = IGNORE.y - S.y,
          nz = IGNORE.z - S.z;
        const d = hypot(nx, ny, nz) || 1;
        nx /= d;
        ny /= d;
        nz /= d;
        const into = S.vx * nx + S.vy * ny + S.vz * nz,
          may = 0.4 + sqrt(max(0, 2 * GIB.feet * (d - IGNORE.wide - PLAN.body)));
        if (into > may) {
          const k = min(into - may, (GIB.feet * 1.35) / 120);
          S.vx -= nx * k;
          S.vy -= ny * k;
          S.vz -= nz * k;
          this.bumps++;
        }
      }
    }
    for (let i = 0; i < 3; i++) {
      IGNORE.a = a;
      IGNORE.b = c;
      IGNORE.c = null;
      const k = i === 0 ? 0 : i === 1 ? BODY : 0.28,
        x = S.x + u.x * k,
        y = S.y + u.y * k - (i === 0 ? 0.08 : 0),
        z = S.z + u.z * k,
        r = (i === 1 ? PLAN.head : PLAN.body) - 0.035;
      if (!touches(W, x, y, z, r)) continue;
      let nx = x - IGNORE.x,
        ny = y - IGNORE.y,
        nz = z - IGNORE.z;
      const n = hypot(nx, ny, nz) || 1;
      nx /= n;
      ny /= n;
      nz /= n;
      const v = S.vx * nx + S.vy * ny + S.vz * nz,
        p = min(IGNORE.deep, 0.05 + max(0, -v) / 120);
      S.x += nx * p;
      S.y += ny * p;
      S.z += nz * p;
      if (v < 0) {
        const k = max(v, -0.48);
        S.vx -= k * nx;
        S.vy -= k * ny;
        S.vz -= k * nz;
      }
      hit = true;
      this.bumps++;
    }
    return hit;
  }

  // ---------------------------------------------------------------- what is seen of it: body.gib
  show(b, dt) {
    const S = this.S,
      H = this.H,
      W = this.W,
      p = this.pub,
      P = this.plan,
      hang = this.mode === 'hold',
      fly = this.mode === 'fly',
      round = this.mode === 'up' || this.mode === 'down',
      sp = hypot(S.vx, S.vz);
    for (let i = 0; i < 2; i++) {
      p.hand[i].t += dt;
      p.foot[i].t += dt;
    }
    // the way he travels
    let to = this.way;
    if (P.on && hang) to = atan2(P.h.x - H.x, P.h.z - H.z);
    else if (fly) to = sp > 1 ? atan2(S.vx, S.vz) : to;
    else if (this.mode === 'climb') to = atan2(-this.rx, -this.rz);
    else if (this.mode === 'stand' && abs(this.speed) > 0.3) to = atan2(S.vx, S.vz);
    else if (round) to = this.way;
    else if (this.push && (!hang || sp < 2.5)) to = atan2(W.dx, W.dz);
    this.way = angle(this.way + clamp(angle(to - this.way) * min(1, 9 * dt), -7 * dt, 7 * dt));
    p.way = this.way;
    const fx = sin(this.way),
      fz = cos(this.way);
    p.arc = hang ? clamp(((S.x - H.x) * fx + (S.z - H.z) * fz) / 0.62, -1, 1) : 0;
    p.pull = clamp(S.pull / 29.4, 0, 1);
    // the second hand: still for a while, it comes up beside the first; after a change-over without a flight the old one lets go a moment later
    const one = p.hand[this.hand],
      two = p.hand[1 - this.hand];
    if (hang) {
      if (two.on && !this.two && one.t > 0.1) {
        two.on = false;
        two.t = 0;
      } else if (two.on && this.two && this.still <= 0) {
        two.on = false;
        two.t = 0;
        this.two = 0;
      } else if (this.still > 0.9 && !two.on) {
        const q = p.face,
          v = p.up,
          k =
            (H.tx * (q.y * v.z - q.z * v.y) + H.ty * (q.z * v.x - q.x * v.z) + H.tz * (q.x * v.y - q.y * v.x)) *
            (this.hand ? -1 : 1),
          s = H.s + (k > 0 ? 0.28 : -0.28);
        W.limbs.at(H.limb, clamp(s, 0.05, H.limb.length - 0.05), AT); // on the side of its own shoulder
        if (AT.r <= GIBBON.hold[1] + 0.02 && this.far(AT, 1 - this.hand) < KEEP - 0.02) {
          setHold(two, AT, H.limb, s);
          two.on = true;
          two.t = 0;
          this.two = 1;
        }
      }
    }
    // trunk and chest: about half a turn from hold to hold, the shoulder of the hand that reaches goes first
    const side = this.hand ? 1 : -1,
      lively = clamp((hypot(S.vx, S.vy, S.vz) - 0.6) / 2.2, 0, 1),
      tw = hang
        ? P.on || this.push || this.go
          ? -side * GIB.twist * p.arc * (0.35 + 0.65 * lively)
          : -side * 0.5 * p.arc
        : fly && (P.on || this.since < 0.4)
          ? -side * GIB.twist * (P.on ? 1 : 0.4)
          : 0;
    this.twist += (tw - this.twist) * min(1, 13 * dt);
    const yaw = this.way + this.twist,
      cx = sin(yaw),
      cz = cos(yaw),
      u = p.up;
    let ux = 0,
      uy = 1,
      uz = 0,
      rate = 9;
    if (hang || round) {
      const t2 = this.two && two.on,
        r =
          hypot(
            (t2 ? (H.x + two.x) / 2 : H.x) - S.x,
            (t2 ? (H.y + two.y) / 2 : H.y) - S.y,
            (t2 ? (H.z + two.z) / 2 : H.z) - S.z,
          ) || 1;
      ux = ((t2 ? (H.x + two.x) / 2 : H.x) - S.x) / r;
      uy = ((t2 ? (H.y + two.y) / 2 : H.y) - S.y) / r;
      uz = ((t2 ? (H.z + two.z) / 2 : H.z) - S.z) / r;
      rate = t2 ? 8 : 60;
      if (round) {
        const k = this.dir > 0 ? 1 - this.u * this.u : this.u * this.u,
          d = this.dir > 0 ? 1 - k : 1 - this.u * this.u;
        ux *= k;
        uz *= k;
        uy = uy * k + d;
        rate = 12;
      }
    } else if (fly && P.on) {
      const r = hypot(P.h.x - P.S.x, P.h.y - P.S.y, P.h.z - P.S.z) || 1;
      ux = (P.h.x - P.S.x) / r;
      uy = (P.h.y - P.S.y) / r;
      uz = (P.h.z - P.S.z) / r;
      const o = this.up0,
        q = clamp(1 - this.fl / max(P.tf, 0.02), 0, 1);
      ux = o.x + (ux - o.x) * q;
      uy = o.y + (uy - o.y) * q;
      uz = o.z + (uz - o.z) * q;
      rate = 40;
    } // just as the planner thought it
    else if (fly) {
      ux = -fx * 0.1;
      uz = -fz * 0.1;
    } else if (this.mode === 'climb') {
      ux = -this.rx * 0.1;
      uz = -this.rz * 0.1;
    } else {
      const l = 0.05 + 0.03 * sp + 0.35 * p.crouch;
      ux = fx * l;
      uz = fz * l;
      rate = 12;
    }
    const k = min(1, rate * dt);
    this.upTo(u.x + (ux - u.x) * k, u.y + (uy - u.y) * k, u.z + (uz - u.z) * k, cx, cz);
    // a straight arm is as long as it is: the trunk gives way
    if (hang)
      for (let i = 0; i < 10 && this.far(one, this.hand) > KEEP; i++) {
        const r = hypot(H.x - S.x, H.y - S.y, H.z - S.z) || 1,
          f = p.face,
          g = (HALF / GIBBON.trunk) * side;
        this.upTo(
          u.x + ((H.x - S.x) / r - (f.y * u.z - f.z * u.y) * g - u.x) * 0.4,
          u.y + ((H.y - S.y) / r - (f.z * u.x - f.x * u.z) * g - u.y) * 0.4,
          u.z + ((H.z - S.z) / r - (f.x * u.y - f.y * u.x) * g - u.z) * 0.4,
          cx,
          cz,
        );
      }
    if (hang && two.on && this.far(two, 1 - this.hand) > KEEP) {
      two.on = false;
      two.t = 0;
      this.two = 0;
      this.still = min(this.still, 0.4);
    }
    // where the free hand is going
    const N = this.nextHold;
    if (P.on && (hang || fly)) {
      p.next = N;
      N.i = 1 - this.hand;
      N.x = P.h.x;
      N.y = P.h.y;
      N.z = P.h.z;
      N.r = P.h.r;
      N.tx = P.h.tx;
      N.ty = P.h.ty;
      N.tz = P.h.tz;
      N.in = max(0, fly ? this.fl : P.tr + P.tf);
    } else p.next = null;
    if (this.mode === 'climb') this.grips(p);
    else if (this.mode === 'stand') this.soles(p);
    else if (!round)
      for (const f of p.foot)
        if (f.on) {
          f.on = false;
          f.t = 0;
        }
    p.gait = hang
      ? this.push || this.go || this.leapT > 0
        ? 'brach'
        : 'hang'
      : fly
        ? 'fly'
        : this.mode === 'climb' || round
          ? 'climb'
          : (this.mode === 'stand' ? abs(this.speed) : sp) > 0.25
            ? 'walk'
            : 'stand';
    // the calm middle of it all, for the camera: under the holds, not at the hips
    const h = p.home;
    if (hang) {
      h.x = H.x;
      h.y = H.y - 0.9;
      h.z = H.z;
    } else if (fly && P.on) {
      h.x = P.h.x;
      h.y = P.h.y - 0.9;
      h.z = P.h.z;
    } else {
      h.x = S.x;
      h.y = S.y;
      h.z = S.z;
    }
    b.bank = 0;
    b.squat = p.crouch;
    b.lean = 0;
  }
  // the trunk this way, the chest as near to (cx, cz) as it can be square to it
  upTo(x, y, z, cx, cz) {
    const p = this.pub,
      u = p.up,
      f = p.face;
    let n = hypot(x, y, z) || 1;
    u.x = x / n;
    u.y = y / n;
    u.z = z / n;
    const d = cx * u.x + cz * u.z;
    x = cx - d * u.x;
    y = -d * u.y;
    z = cz - d * u.z;
    n = hypot(x, y, z);
    if (n < 0.05) return;
    f.x = x / n;
    f.y = y / n;
    f.z = z / n;
  }
  // from shoulder i to the hold e
  far(e, i) {
    const S = this.S,
      u = this.pub.up,
      f = this.pub.face,
      k = i ? HALF : -HALF;
    return hypot(
      e.x - S.x - u.x * GIBBON.trunk - (f.y * u.z - f.z * u.y) * k,
      e.y - S.y - u.y * GIBBON.trunk - (f.z * u.x - f.x * u.z) * k,
      e.z - S.z - u.z * GIBBON.trunk - (f.x * u.y - f.y * u.x) * k,
    );
  }
  // climbing: hands and feet on the bark, one hand and the other foot at a time
  grips(p) {
    const H = this.H,
      L = this.W.limbs;
    for (let i = 0; i < 4; i++) {
      const e = i < 2 ? p.hand[i] : p.foot[i - 2],
        ph = (this.phase + (i === 1 || i === 2 ? 1 : 0)) / 2,
        n = Math.floor(ph);
      if (e.on && (e.key === n || ph - n > 0.72)) continue;
      e.key = n;
      e.on = true;
      e.t = 0;
      const s = clamp(
        H.s + (i < 2 ? 0.68 : -0.14) + (this.speed > 0.1 ? 0.21 : this.speed < -0.1 ? -0.21 : 0),
        0.02,
        H.limb.length - 0.02,
      );
      L.at(H.limb, s, AT);
      setHold(e, AT, H.limb, s);
    }
  }
  soles(p) {
    const H = this.H,
      L = this.W.limbs;
    for (let i = 0; i < 2; i++) {
      const e = p.foot[i],
        a = this.ph / PI + i,
        n = Math.floor(a / 2);
      if (e.on && (e.key === n || a - 2 * n > 0.5)) continue;
      e.key = n;
      e.on = true;
      e.t = 0;
      const s = clamp(
        H.s + (abs(this.speed) > 0.2 ? Math.sign(this.speed) * 0.12 : i ? 0.07 : -0.07),
        0,
        H.limb.length,
      );
      L.at(H.limb, s, AT);
      setHold(e, AT, H.limb, s);
    }
  }
}
function setHold(e, a, l, s) {
  e.x = a.x;
  e.y = a.y;
  e.z = a.z;
  e.r = a.r;
  e.tx = a.tx;
  e.ty = a.ty;
  e.tz = a.tz;
  e.limb = l.id;
  e.s = s;
}
function copyInto(h, a) {
  h.x = a.x;
  h.y = a.y;
  h.z = a.z;
  h.r = a.r;
  h.tx = a.tx;
  h.ty = a.ty;
  h.tz = a.tz;
}
const NEAR = { l: null, d: 0.5, s: 0.5, x: 0.5, z: 0.5 },
  UNDER = { l: null, d: 0.5, s: 0.5, y: 0.5, r: 0.5 },
  GOAL = {
    d: 0.5,
    x: 0.5,
    z: 0.5,
    on: false,
    l: null,
    climb: false,
    only: false,
    gave: null,
    sx: 0.5,
    sy: 0.5,
    sz: 0.5,
    dx: 0.5,
    dz: 0.5,
  };
function nearTrunk(l, o) {
  if (l.kind === 'limb') return;
  const d = o.d - o.r;
  if (d < NEAR.d) {
    NEAR.d = d;
    NEAR.l = l;
    NEAR.s = o.s;
    NEAR.x = o.x;
    NEAR.z = o.z;
  }
}
function under(l, o) {
  if (l.kind !== 'limb') return;
  const d = o.d - o.r;
  if (d < UNDER.d) {
    UNDER.d = d;
    UNDER.l = l;
    UNDER.s = o.s;
    UNDER.y = o.y;
    UNDER.r = o.r;
  }
}
function beneath(L, x, y, z, reach) {
  UNDER.l = null;
  UNDER.d = reach;
  L.near(x, y, z, reach + 0.3, under);
  return UNDER.l;
}
function seek(l, o) {
  const g = GOAL;
  if (o.y > g.sy + 4 && l.kind === 'limb') return;
  const c = l.kind !== 'limb';
  if ((g.only && !c) || given(o.x, o.z)) return;
  const x = o.x - g.sx,
    z = o.z - g.sz,
    d = hypot(x, z) - (x * g.dx + z * g.dz) * 0.6 + max(0, o.y - g.sy - 2) * 0.8;
  if (d < g.d) {
    g.d = d;
    g.x = o.x;
    g.z = o.z;
    g.on = true;
    g.l = l;
    g.climb = c;
  }
}
function given(x, z) {
  const G = GOAL.gave;
  for (let i = 0; i < G.length; i++) if (hypot(G[i].x - x, G[i].z - z) < 1.2) return true;
  return false;
}
function walkable(l, s) {
  if (l.kind !== 'limb') return false;
  const P = l.pts;
  let i = 1;
  while (i < l.n - 1 && l.along[i] < s) i++;
  const a = i * 4 - 4,
    b = i * 4,
    d = l.along[i] - l.along[i - 1] || 1e-9,
    u = (s - l.along[i - 1]) / d;
  return P[a + 3] + (P[b + 3] - P[a + 3]) * u >= GIB.perch && abs(P[b + 1] - P[a + 1]) < 0.66 * d;
}
// is there wood where his trunk and head are when his hips are here, upright?
function touchUp(W, x, y, z, own) {
  IGNORE.a = null;
  IGNORE.b = null;
  IGNORE.c = own;
  return touches(W, x, y, z, 0.12) || touches(W, x, y + 0.28, z, 0.11) || touches(W, x, y + BODY, z, 0.1);
}
