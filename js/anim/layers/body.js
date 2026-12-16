// The trunk: breathing that rises with effort and settles again, the weight that goes from one leg to the other while he
// stands, and what a landing, a brake or a stumble does to the spine.
import { follow } from '../blend.js';
import { qmul, qaxis, clamp, smooth } from '../quat.js';

const Q = new Float64Array(4),
  TAU = Math.PI * 2;
// a weight on a spring that swings a little past its rest; s = { x, v }
export function bounce(s, w, damp, dt) {
  const a = -w * w * s.x - 2 * damp * w * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
  return s.x;
}

const bell = (u, a, m, b) => (u < m ? smooth((u - a) / (m - a)) : smooth((b - u) / (b - m))); // 0 at a, 1 at m, 0 at b
export class Body {
  constructor(L) {
    this.L = L;
  }
  reset() {
    Object.assign(this, {
      effort: 0,
      breath: 0,
      air: 0,
      side: { x: 0, v: 0 },
      to: 0.6,
      next: 2,
      fold: { x: 0, v: 0 },
      tip: { x: 0, v: 0 },
      tired: { x: 0, v: 0 },
      apart: 0,
      rough: 0,
    });
  }
  hear(b, e) {
    const some = { jump: 0.035, vault: 0.05, grab: e.how === 'climbup' ? 0.12 : 0.04, roll: 0.05, kick: 0.05 }[e.type];
    if (some) this.effort = Math.min(1, this.effort + some);
    // a landing folds him forward by how fast he came down; the knees are the rules' (b.squat). Coming down fast and running on, he has to catch himself
    if (e.type === 'land' && e.how !== 'roll' && e.how !== 'net') {
      this.fold.v += Math.min(4.2, 0.55 * e.vy);
      if (e.how === 'hard') this.L.arms.stumble(1);
      if (e.how === 'feet' && e.drop > 1.1) this.L.arms.stumble(clamp((e.drop - 1.1) / 1.2, 0.25, 1));
      this.tip.v += (this.L.rand() - 0.5) * Math.min(2, 0.3 * e.vy);
    }
    if (e.type === 'bump') {
      this.fold.v += Math.min(3, 0.45 * e.speed);
      this.L.arms.stumble(0.15);
    }
    if (e.type === 'plant') {
      this.fold.v += 0.16 * e.speed;
      this.L.arms.stumble(0.18 + 0.04 * e.speed);
    }
  }
  // how he stands: weight on one leg, the other knee loose, feet a hand apart and turned out a little
  stance(b, I) {
    const { L } = this,
      { P } = L,
      { S, GS, dt, F } = P,
      still = I.key === 'stand' && !b.prep;
    let w = 0;
    this.apart += (+still - this.apart) * Math.min(1, 7 * dt);
    if (still) {
      if ((this.next -= dt) < 0) {
        this.to = -Math.sign(this.to) * L.between(0.45, 1);
        this.next = L.between(3, 8);
      }
      w = this.to * smooth((L.calm - 0.3) / 1.2);
      for (const i of [0, 1]) {
        const sd = i ? -1 : 1,
          f = F[i];
        f.p[0] += sd * 0.04;
        f.p[2] += i ? -0.035 : 0.045;
        qaxis(Q, 0, 0, 1, 0, sd * (i ? 0.2 : 0.07));
        qmul(f.q, 0, Q, 0, f.q, 0);
      }
    }
    const x = follow(this.side, w, still ? 2.6 : 9, dt);
    if (Math.abs(x) < 1e-3) return;
    S.p[0] += 0.052 * x;
    S.p[1] -= 0.014 * Math.abs(x);
    qaxis(Q, 0, 0, 0, 1, 0.06 * x);
    qmul(S.r, 4, Q, 0, S.r, 4);
    qmul(GS.q, 4, Q, 0, GS.q, 4);
    P.hips += 0.07 * x;
    qaxis(Q, 0, 0, 0, 1, -0.085 * x);
    P.bend(L.spine, Q, 0.34);
  }
  // the legs of a flight: the one that jumped comes through for the landing; on a long way down they tread the air
  legs(b, I) {
    const { P } = this.L,
      B = P.rig.b,
      u = P.airU,
      T = P.airT + P.left,
      j = P.jump,
      turn = (i, fwd, knee) => {
        qaxis(Q, 0, 1, 0, 0, -fwd);
        P.bend([i ? B.rThigh : B.lThigh], Q, 1);
        const k = (i ? B.rShin : B.lShin) * 4;
        qaxis(Q, 0, 1, 0, 0, knee);
        qmul(P.S.r, k, P.S.r, k, Q, 0);
      };
    if (j?.run && !I.crafted) {
      // the knee drives up, both legs gather in the middle (the longer the flight the more), the front one reaches for the ground. No two alike
      if (j.own === undefined) j.own = this.L.between(0.75, 1.25);
      const i = j.foot === 'r' ? 1 : 0,
        a = smooth((u - 0.5) / 0.45),
        up = bell(u, -0.15, 0.2, 0.5),
        g = bell(u, 0.18, 0.48, 0.86) * clamp(0.68 + 1.2 * (T - 0.5), 0.45, 1.05) * j.own;
      turn(1 - i, 0.28 * up + 0.12 * g - 0.16 * a, 0.5 * up + 0.95 * g - 0.1 * a);
      turn(i, 0.5 * g + 0.55 * a, 0.45 * g + 0.15 * a);
    }
    const far = smooth((T - 0.8) / 0.5) * smooth(P.airT / 0.35) * smooth(P.left / 0.3);
    if (far > 0.01) {
      const a = P.airT * 7;
      for (const i of [0, 1])
        turn(i, far * 0.34 * Math.sin(a + i * Math.PI), far * (0.3 + 0.3 * Math.cos(a + i * Math.PI)));
    }
  }
  spine(b, I) {
    const { L } = this,
      { P } = L,
      { dt, sp } = P,
      st = b.state,
      climbing =
        st === 'climb'
          ? Math.abs(P.climbV || 0) > 0.05
            ? 0.8
            : 0.35
          : st === 'swing'
            ? 0.45
            : st === 'mantle'
              ? 0.8
              : 0;
    const work = Math.max(climbing, clamp((sp - 1.3) / 5.2, 0, 1) + clamp((b.grade || 0) * sp * 0.12, 0, 0.4));
    this.effort += ((Math.min(1, work) - this.effort) * dt) / (work > this.effort ? 11 : 15);
    const E = (L.effort = this.effort);
    this.breath += dt * (0.23 + 0.52 * E);
    if (this.breath > 1) this.breath -= 1;
    const u = this.breath,
      air = u < 0.42 ? smooth(u / 0.42) : 1 - smooth((u - 0.42) / 0.58),
      loud = sp > 1.5 ? 0.35 : 1;
    this.air = air * loud; // in quicker than out; a runner's chest is busy with running
    const spent = follow(this.tired, I.key === 'stand' ? 0.36 * smooth((E - 0.25) / 0.6) : 0, 3, dt); // out of breath: bent a little forward, shoulders up
    const fold = bounce(this.fold, 12, 0.62, dt),
      tip = bounce(this.tip, 9, 0.45, dt);
    let a = spent + clamp(fold, -0.12, 0.42) - this.air * (0.014 + 0.05 * E);
    if (I.feet === 'free' && st !== 'stun') {
      this.fold.x *= 0.8;
      this.fold.v *= 0.8;
    }
    if (st === 'slide') {
      // over leaves and roots: the trunk rocks, the front leg gives
      this.rough += dt * (4 + 2.2 * sp);
      const k = clamp(sp / 5, 0, 1),
        r = Math.sin(this.rough) * 0.6 + Math.sin(this.rough * 1.73 + 2) * 0.4,
        B = P.rig.b;
      qaxis(Q, 0, 0, 0, 1, 0.07 * k * r);
      P.bend(L.spine, Q, 0.34);
      a += 0.05 * k * Math.sin(this.rough * 0.8);
      for (const [up, low, sh] of [
        [B.rThigh, B.rShin, 0],
        [B.lThigh, B.lShin, 1.9],
      ]) {
        const g = k * (0.5 + 0.5 * Math.sin(this.rough * 0.7 + sh));
        qaxis(Q, 0, 1, 0, 0, -0.1 * g);
        P.bend([up], Q, 1);
        qaxis(Q, 0, 1, 0, 0, 0.2 * g);
        qmul(P.S.r, low * 4, P.S.r, low * 4, Q, 0);
      }
    }
    qaxis(Q, 0, 1, 0, 0, a);
    P.bend(L.spine, Q, 0.34);
    if (Math.abs(tip) > 1e-3) {
      qaxis(Q, 0, 0, 0, 1, clamp(tip, -0.2, 0.2));
      P.bend(L.spine, Q, 0.34);
    }
  }
}
