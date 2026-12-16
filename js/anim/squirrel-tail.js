// The squirrel's tail: ten bones on springs. Every gait has a line the tail would like to lie in (how far each joint is bent up and to the side); the ten points of it are drawn to that line,
// firmly at the root and softly at the tip, have their own weight and speed, keep their distances and stay out of the wood. So it follows, streams in a leap, whips after a landing, balances a turn.
//   T.update(dt, fresh)      after the hips are known; writes the local turns of the tail's bones into body.out.r
//   T.kick(side, up)         a push (a landing, a flick)
import { qmul, qmulInv, qrot, qaxis, qbetween, qnorm, qlerp, clamp, ramp, lerp } from './quat.js';
import { frame } from './squirrel-frame.js';
const { sqrt, sin, cos, exp, abs, min, max, PI } = Math,
  TAU = PI * 2,
  N = 10;
const V = () => new Float64Array(3),
  Q = () => new Float64Array([0, 0, 0, 1]),
  q0 = Q(),
  q1 = Q(),
  q2 = Q(),
  a0 = V(),
  a1 = V(),
  a2 = V(),
  a3 = V(),
  Y = new Float64Array([0, 1, 0]);

// up (rad) for the joint at the root and for each of the next nine
export const LINES = {
  walk: [0.18, -0.1, -0.12, -0.06, 0.02, 0.06, 0.08, 0.08, 0.06, 0.04],
  trot: [0.22, -0.1, -0.12, -0.08, 0.0, 0.05, 0.08, 0.08, 0.06, 0.04],
  bound: [0.26, -0.08, -0.12, -0.1, -0.04, 0.02, 0.05, 0.06, 0.05, 0.04],
  sit: [1.02, 0.62, 0.46, 0.3, 0.1, -0.1, -0.26, -0.38, -0.46, -0.44], // up the back, the end curled away from it
  cling: [0.16, -0.06, -0.06, -0.04, 0.0, 0.03, 0.05, 0.06, 0.06, 0.05],
  alarm: [0.95, 0.5, 0.36, 0.22, 0.1, -0.04, -0.14, -0.2, -0.24, -0.24],
  leap: [0.1, -0.03, -0.03, -0.02, 0, 0, 0, 0.01, 0.02, 0.02],
  land: [0.55, 0.16, 0.08, 0.02, -0.02, -0.04, -0.05, -0.05, -0.04, -0.02],
  swing: [0.1, 0.04, 0.04, 0.04, 0.04, 0.03, 0.02, 0.02, 0.02, 0.02],
  fall: [0.35, 0.08, 0.06, 0.04, 0.02, 0, 0, 0, 0, 0],
};

export class Tail {
  constructor(body) {
    this.B = body;
    const R = body.rig;
    this.bones = Array.from({ length: N }, (_, k) => R.b['tail' + (k + 1)]);
    this.L = R.json.lengths.tailBone;
    this.x = Array.from({ length: N + 1 }, V);
    this.v = Array.from({ length: N + 1 }, V);
    this.old = Array.from({ length: N + 1 }, V);
    this.speed = Array.from({ length: N + 1 }, V);
    this.aim = Array.from({ length: N + 1 }, V);
    this.aimWas = Array.from({ length: N + 1 }, V);
    this.line = new Float64Array(N);
    this.yaw = new Float64Array(N);
    this.q = new Float64Array(N * 4);
    this.n = V();
    this.p = V();
    this.reset();
  }
  reset() {
    this.t = 0;
    this.wave = 0;
    this.flick = 0;
    this.next = 1.4;
    this.k = [0, 0];
    this.known = false;
    this.aside = 0;
    this.hand = 1;
    this.way ||= V();
  }
  kick(side, up) {
    this.k[0] += side;
    this.k[1] += up;
  }
  // A lens close behind him looks along his tail: then the tail goes out of the line between the two, to the side and down, instead of filling the picture. The nearer to the lens a point of it is the
  // farther; the whole cone that he himself fills stays free
  clear(B, aim, D, fresh) {
    const e = B.eye;
    let want = 0;
    if (e) {
      for (let j = 0; j < 3; j++) a1[j] = (B.H[j] + B.S[j]) / 2;
      a2[0] = e.x;
      a2[1] = e.y;
      a2[2] = e.z;
      for (let j = 0; j < 3; j++) a3[j] = a1[j] - a2[j];
      const far = sqrt(a3[0] ** 2 + a3[1] ** 2 + a3[2] ** 2);
      want = far > 0.05 ? 1 - ramp(far, 0.34, 0.62) : 0;
      if (want > 0) for (let j = 0; j < 3; j++) this.way[j] = a3[j] / far;
    }
    this.aside += (want - this.aside) * (fresh ? 1 : 1 - exp(-7 * D));
    if (this.aside < 0.02 || !e) return;
    const w = this.way;
    let s = 0;
    for (let j = 0; j < 3; j++) s += B.L[j] * (aim[N][j] - aim[0][j]);
    if (abs(s) > 0.03) this.hand = s < 0 ? -1 : 1; // the side it is on already
    for (let j = 0; j < 3; j++) a3[j] = B.L[j] * this.hand * 0.8 - B.U[j] * 0.45;
    const q = a3[0] * w[0] + a3[1] * w[1] + a3[2] * w[2];
    for (let j = 0; j < 3; j++) a3[j] -= w[j] * q;
    const n = 1 / (sqrt(a3[0] ** 2 + a3[1] ** 2 + a3[2] ** 2) || 1);
    for (let j = 0; j < 3; j++) a3[j] *= n;
    for (let k = 1; k <= N; k++) {
      const X = aim[k];
      let along = 0,
        side = 0;
      for (let j = 0; j < 3; j++) {
        along += (X[j] - a2[j]) * w[j];
        side += (X[j] - a2[j]) * a3[j];
      }
      const need = (0.045 + 0.36 * max(0, along)) * ramp(k / N, 0.0, 0.55),
        m = max(0, need - side) * this.aside;
      for (let j = 0; j < 3; j++) X[j] += a3[j] * m;
    }
  }
  update(D, fresh) {
    const B = this.B,
      R = B.rig,
      G = B.G,
      g = B.g,
      h = R.b.hips,
      { x, v, aim, aimWas, old, L } = this,
      ease = fresh ? 1 : 1 - exp(-9 * D),
      speed = g.speed || 0,
      alert = g.alert || 0,
      still = g.gait === 'sit' || g.gait === 'cling';
    this.t += D;
    // the line he would like it to lie in
    const line = LINES[g.gait] || LINES.cling,
      alarm = still && g.gait !== 'sit' ? ramp(alert, 0.35, 0.8) * (1 - B.thin * 0.3) : 0,
      ph = (g.phase || 0) * TAU,
      beat = g.gait === 'bound' ? 1 : g.gait === 'trot' ? 0.4 : 0,
      A = beat * min(1, (g.stride || 0) / 0.5);
    // flicks: one now and then, waves of them when he is alarmed
    this.next -= D;
    if (this.next <= 0) {
      this.next = alert > 0.35 ? 0.45 + 0.9 * B.chance() : 2.5 + 5 * B.chance();
      this.flick = still ? (alert > 0.35 ? 1 : 0.35) : 0;
      this.side = B.chance() < 0.5 ? -1 : 1;
      this.flickT = 0;
    }
    this.flickT = (this.flickT || 0) + D;
    if (this.flickT > 0.55) this.flick = 0;
    this.lean =
      (this.lean || 0) +
      (clamp(-(g.turn || 0) * min(1, speed + 0.3) * 0.03, -0.22, 0.22) - (this.lean || 0)) * (1 - exp(-10 * D));
    for (let k = 0; k < N; k++) {
      let to = lerp(line[k], LINES.alarm[k], alarm) + A * (k ? 0.15 : 0.3) * sin(ph + 1.2 - k * 0.55),
        side =
          this.lean * (k < 5 ? 1 : 0.5) +
          (still ? 0.018 * sin(this.t * 1.1 - k * 0.5) : 0.03 * sin(this.t * 3.1 - k * 0.6));
      if (g.gait === 'sit') to += 0.02 * sin(this.t * 1.5 - k * 0.6);
      if (this.flick) {
        const u = this.flickT * 15 - k * 0.55;
        if (u > 0 && u < TAU * 1.5) {
          to += this.flick * 0.34 * sin(u) * (k < 2 ? 0.5 : 1);
          side += this.flick * 0.12 * this.side * sin(u);
        }
      }
      this.line[k] += (to - this.line[k]) * ease * (this.flick ? 1.8 : 1);
      this.yaw[k] += (side - this.yaw[k]) * ease * (this.flick ? 1.8 : 1);
    }
    // that line from where the hips are now, laid in the frame of the whole body: the hips go up and down by 40 degrees in a bound, the tail does not; fast, the air lays it out behind him
    const base = this.bones[0];
    qrot(a0, 0, G.q, h * 4, R.restT, base * 3);
    for (let j = 0; j < 3; j++) x[0][j] = aim[0][j] = G.p[h * 3 + j] + a0[j];
    qmul(q0, 0, G.q, h * 4, R.restR, base * 4);
    for (let j = 0; j < 3; j++) a3[j] = -B.F[j];
    frame(q2, 0, a3, B.U);
    qlerp(q0, 0, q0, 0, q2, 0, 0.82);
    const V2 = B.vel,
      sp = sqrt(V2[0] ** 2 + V2[1] ** 2 + V2[2] ** 2),
      air = ramp(sp, 1.5, 6) * (B.air ? 0.65 : 0.25);
    for (let k = 0; k < N; k++) {
      qaxis(q1, 0, 1, 0, 0, this.line[k]);
      qmul(q0, 0, q0, 0, q1, 0);
      qaxis(q1, 0, 0, 0, 1, this.yaw[k]);
      qmul(q0, 0, q0, 0, q1, 0);
      if (air > 0) {
        qrot(a1, 0, q0, 0, Y, 0);
        const f = air * 0.35;
        qbetween(
          q1,
          0,
          a1[0],
          a1[1],
          a1[2],
          a1[0] * (1 - f) - (V2[0] / sp) * f,
          a1[1] * (1 - f) - (V2[1] / sp) * f,
          a1[2] * (1 - f) - (V2[2] / sp) * f,
        );
        qmul(q0, 0, q1, 0, q0, 0);
      }
      qrot(a1, 0, q0, 0, Y, 0);
      for (let j = 0; j < 3; j++) aim[k + 1][j] = aim[k][j] + a1[j] * L;
    }
    this.clear(B, aim, D, fresh);
    if (fresh || !this.known) {
      this.known = true;
      for (let k = 0; k <= N; k++) {
        x[k].set(aim[k]);
        aimWas[k].set(aim[k]);
        v[k].fill(0);
        old[k].fill(0);
        this.speed[k].set(V2);
      }
    }
    // the points: how far each is off the line (v = how fast that changes): a spring draws it back, and what the line itself is thrown about by, the points feel as a weight
    for (let k = 1; k <= N; k++) {
      const u = k / N,
        w = lerp(46, g.gait === 'sit' ? 17 : 13, Math.pow(u, 0.6)) * (this.flick ? 1.25 : 1),
        z = 0.55,
        X = x[k],
        S = v[k],
        T = aim[k],
        was = aimWas[k],
        A0 = this.speed[k],
        heavy = lerp(0.25, 0.85, u);
      if (this.k[0] || this.k[1])
        for (let j = 0; j < 3; j++) S[j] += (B.U[j] * this.k[1] + B.L[j] * this.k[0]) * u * 0.25;
      for (let j = 0; j < 3; j++) {
        const vt = clamp((T[j] - was[j]) / D, -14, 14),
          push = fresh ? 0 : clamp((vt - A0[j]) / D, -160, 160) * heavy;
        A0[j] = vt;
        let e = old[k][j],
          s = S[j];
        for (let n = 0; n < 3; n++) {
          const h = D / 3;
          s += (-w * w * e - 2 * z * w * s - push) * h;
          e += s * h;
        }
        old[k][j] = e;
        S[j] = s;
        X[j] = T[j] + e;
      }
    }
    this.k[0] = this.k[1] = 0;
    qmul(q0, 0, G.q, h * 4, R.restR, base * 4);
    qrot(a2, 0, q0, 0, Y, 0); // the way the root points: no joint bends by more than a tail does
    for (let k = 1; k <= N; k++) {
      const a = x[k - 1],
        b = x[k];
      let dx = b[0] - a[0],
        dy = b[1] - a[1],
        dz = b[2] - a[2],
        n = sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      dx /= n;
      dy /= n;
      dz /= n;
      const c = dx * a2[0] + dy * a2[1] + dz * a2[2],
        lim = k === 1 ? 0.0 : 0.62;
      if (c < lim) {
        let px = dx - c * a2[0],
          py = dy - c * a2[1],
          pz = dz - c * a2[2];
        const m = sqrt(px * px + py * py + pz * pz) || 1e-6,
          s = sqrt(1 - lim * lim);
        dx = a2[0] * lim + (px / m) * s;
        dy = a2[1] * lim + (py / m) * s;
        dz = a2[2] * lim + (pz / m) * s;
        n = sqrt(dx * dx + dy * dy + dz * dz);
        dx /= n;
        dy /= n;
        dz /= n;
      }
      b[0] = a[0] + dx * L;
      b[1] = a[1] + dy * L;
      b[2] = a[2] + dz * L;
      if (!B.air && k % 2 === 0) {
        const d = B.skin.at(b, this.p, this.n),
          need = 0.01 - (0.003 * k) / N;
        if (d < need && d > -0.06) {
          const m = need - d;
          for (let j = 0; j < 3; j++) b[j] += this.n[j] * m;
          dx = b[0] - a[0];
          dy = b[1] - a[1];
          dz = b[2] - a[2];
          n = sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
          dx /= n;
          dy /= n;
          dz /= n;
          b[0] = a[0] + dx * L;
          b[1] = a[1] + dy * L;
          b[2] = a[2] + dz * L;
        }
      }
      a2[0] = dx;
      a2[1] = dy;
      a2[2] = dz;
    }
    for (let k = 1; k <= N; k++) {
      const e = old[k],
        S = v[k];
      for (let j = 0; j < 3; j++) {
        const now = x[k][j] - aim[k][j];
        if (fresh) {
          S[j] = 0;
        } else S[j] = clamp(S[j] + ((now - e[j]) / D) * 0.6, -9, 9);
        e[j] = fresh ? 0 : now;
      }
      aimWas[k].set(aim[k]);
    } // what the length of the bones and the wood took away
    // the bones lie along the points, each turned as little as it can be against the one before it
    const r = B.out.r;
    let par = h;
    for (let k = 0; k < N; k++) {
      const i = this.bones[k];
      qmul(q0, 0, G.q, par * 4, R.restR, i * 4);
      qrot(a1, 0, q0, 0, Y, 0);
      qbetween(q1, 0, a1[0], a1[1], a1[2], x[k + 1][0] - x[k][0], x[k + 1][1] - x[k][1], x[k + 1][2] - x[k][2]);
      qmul(q2, 0, q1, 0, q0, 0);
      qnorm(q2, 0);
      G.q.set(q2, i * 4);
      qmulInv(r, i * 4, G.q, par * 4, q2, 0);
      par = i;
    }
  }
}
