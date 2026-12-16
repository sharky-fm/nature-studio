// From one movement to the next without a jump: dead blending (Holden, "Dead Blending", 2023). At a switch the pose that was on
// the screen goes on by itself with the speed it had, slowing down, while the new one takes over. Nothing has to be known
// about the old source any more, so a switch may come at any moment, also in the middle of another one.
//   const B = new DeadBlend(rig);   B.begin(last, before, dt, 0.2);   B.apply(pose, dt);      poses in world space
import { qmulInv, qmul, qlog, qexp, qnorm, smooth } from './quat.js';

const MAXW = 9,
  MAXV = 7,
  Q = new Float64Array(4),
  V = new Float64Array(3); // rad/s, m/s: no joint is carried on faster than this
export class DeadBlend {
  constructor(rig) {
    this.n = rig.n;
    this.hinge = new Uint8Array(rig.n);
    for (const l of [rig.legs.l, rig.legs.r, rig.arms.l, rig.arms.r]) this.hinge[l[1]] = 1; // knees and elbows: they do not go on far, or they would bend the wrong way
    this.ext = new Float64Array(rig.n * 4);
    this.w = new Float64Array(rig.n * 3);
    this.p = new Float64Array(3);
    this.v = new Float64Array(3);
    this.src = new Float64Array(rig.n * 4);
    this.t = this.T = 0;
  }
  stop() {
    this.T = 0;
  }
  // last: what was shown; before: one tick earlier; off: where the new source's pelvis is now (its place is blended as a distance to the source)
  begin(last, before, dt, T, pelvisFrom, srcP, srcV) {
    this.t = 0;
    this.T = T;
    this.src.set(last.r);
    for (let i = 1; i < this.n; i++) {
      qmulInv(Q, 0, before.r, i * 4, last.r, i * 4);
      qlog(V, 0, Q, 0);
      const a = Math.hypot(V[0], V[1], V[2]) / dt,
        k = (a > MAXW ? MAXW / a : 1) / dt;
      for (let j = 0; j < 3; j++) this.w[i * 3 + j] = V[j] * k;
      for (let j = 0; j < 4; j++) this.ext[i * 4 + j] = last.r[i * 4 + j];
    }
    for (let j = 0; j < 3; j++) {
      this.p[j] = pelvisFrom.p[j] + pelvisFrom.v[j] * dt - srcP[j];
      this.v[j] = pelvisFrom.v[j] - srcV[j];
    }
    const v = Math.hypot(...this.v);
    if (v > MAXV) for (let j = 0; j < 3; j++) this.v[j] *= MAXV / v;
  }
  get on() {
    return this.T > 0;
  }
  apply(P, dt) {
    if (!this.T) return P;
    this.t += dt;
    const u = this.t / this.T;
    if (u >= 1.6) {
      this.T = 0;
      return P;
    }
    const s = smooth(u),
      slow1 = Math.exp(-dt * 11),
      slowH = Math.exp(-dt * 30),
      E = this.ext,
      S = this.src;
    if (u < 1)
      for (let i = 1; i < this.n; i++) {
        const m = i * 3,
          k = i * 4,
          slow = this.hinge[i] ? slowH : slow1;
        qexp(Q, 0, this.w[m] * dt, this.w[m + 1] * dt, this.w[m + 2] * dt);
        qmul(this.ext, k, this.ext, k, Q, 0);
        this.w[m] *= slow;
        this.w[m + 1] *= slow;
        this.w[m + 2] *= slow;
        // always round the same way, also when the two are half a turn apart
        const g = P.r[k] * S[k] + P.r[k + 1] * S[k + 1] + P.r[k + 2] * S[k + 2] + P.r[k + 3] * S[k + 3] < 0 ? -1 : 1;
        for (let j = 0; j < 4; j++) {
          S[k + j] = P.r[k + j] * g;
          P.r[k + j] = E[k + j] * (1 - s) + S[k + j] * s;
        }
        qnorm(P.r, k);
      }
    const w = 5.5 / this.T; // the pelvis: a spring without overshoot onto the source's path, done at about T
    for (let j = 0; j < 3; j++) {
      const x = this.p[j],
        v = this.v[j],
        e = Math.exp(-w * dt),
        c = v + w * x;
      this.p[j] = (x + c * dt) * e;
      this.v[j] = (v - w * c * dt) * e;
      P.p[j] += this.p[j] * (1 - smooth((u - 1) / 0.6));
    }
    return P;
  }
}
// a number that follows another like a spring without overshoot; s = { x, v }
export function follow(s, to, w, dt, vTo = 0) {
  const x = s.x - to,
    v = s.v - vTo,
    e = Math.exp(-w * dt),
    c = v + w * x;
  s.x = to + (x + c * dt) * e;
  s.v = vTo + (v - w * c * dt) * e;
  return s.x;
}
// the same after something that moves by itself at vTo: it does not hang behind it (follow with vTo still does, by 2 vTo / w; the camera is tuned with that)
export const track = (s, to, w, dt, vTo) => {
  s.x += vTo * dt;
  return follow(s, to, w, dt, vTo);
};
