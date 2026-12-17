// The bones of the skin that nobody animates (tools/anim/helpers.py makes them; the 53 of athlete.json stay what they are):
//   helpers  follow one of the 53 half-way, so that a knee, a hip, an elbow, a shoulder or a wrist does not collapse when it
//            is bent far:  local turn = rest * swing(d)^k * twist(d)^t,  d = how far that bone is turned from its rest pose.
//            Some also stand aside by `push` (metres) while the swing grows from bend[0] to bend[1] radians: a thigh at the chest
//   springs  hang on one bone and come after it: the hem of the shirt, the loose cloth round the shins, hair. They move once
//            per tick (60 a second) and are shown between two ticks like everything else, so every screen sees the same.
// What each one does is in the GLB (node extras, userData here); nothing is allocated per frame.
import { qmul, qmulInv, qrot, qrotInv, qexp, qnorm } from './quat.js';

const D = new Float64Array(4),
  T = new Float64Array(4),
  S = new Float64Array(4),
  V = new Float64Array(3),
  W = new Float64Array(3);
const AMAX = 18,
  SUB = 2; // m/s²: cloth is dragged by air and by the body under it; a harder jolt moves it no further

// q^k for a turn near or far, the short way round
function qpow(o, q, k) {
  const s = q[3] < 0 ? -1 : 1,
    w = Math.min(1, q[3] * s),
    a = Math.acos(w),
    n = Math.sin(a),
    f = n < 1e-6 ? k : Math.sin(k * a) / n;
  o[0] = q[0] * s * f;
  o[1] = q[1] * s * f;
  o[2] = q[2] * s * f;
  o[3] = Math.cos(k * a);
  return o;
}

// o = the local turn of a helper: rest (its own), r = the turn of the bone it follows (at i), r0 = that bone's rest
export function helperTurn(o, rest, r, i, r0, j, k, t) {
  qmulInv(D, 0, r0, j, r, i);
  const n = Math.sqrt(D[1] * D[1] + D[3] * D[3]);
  if (n < 1e-8) {
    T[0] = T[1] = T[2] = 0;
    T[3] = 1;
  } else {
    T[0] = T[2] = 0;
    T[1] = D[1] / n;
    T[3] = D[3] / n;
  }
  T[1] = -T[1];
  qmul(S, 0, D, 0, T, 0);
  T[1] = -T[1]; // D = swing * twist
  qpow(S, S, k);
  qpow(T, T, t);
  qmul(o, 0, S, 0, T, 0);
  qmul(o, 0, rest, 0, o, 0);
  return qnorm(o, 0);
}

// how much of its push a helper makes: 0..1 for that bone's swing (r at i, r0 = its rest)
export function helperPush(r, i, r0, j, from, to) {
  qmulInv(D, 0, r0, j, r, i);
  const a = 2 * Math.acos(Math.min(1, Math.sqrt(D[1] * D[1] + D[3] * D[3]))),
    u = Math.max(0, Math.min(1, (a - from) / (to - from)));
  return u * u * (3 - 2 * u);
}

export class Extras {
  // nodes: the bones of the skin in order (name, userData, position, quaternion, parent)
  constructor(nodes, rig) {
    this.rig = rig;
    this.help = [];
    this.soft = [];
    const at = new Map(rig.names.map((n, i) => [n, i]));
    for (const b of nodes) {
      const u = b.userData,
        rest = Float64Array.from([b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]);
      if (u.of)
        this.help.push({
          b,
          rest,
          of: at.get(u.of),
          k: u.k,
          t: u.t,
          push: u.push || null,
          bend: u.bend,
          at: [b.position.x, b.position.y, b.position.z],
        });
      else if (u.spring) {
        const own = this.soft.findIndex((s) => s.b.name === b.parent.name),
          s = u.spring;
        this.soft.push({
          b,
          own,
          of: own < 0 ? at.get(b.parent.name) : -1,
          off: Float64Array.from([b.position.x, b.position.y, b.position.z]),
          w: 2 * Math.PI * s.f,
          z: s.z,
          len: Math.abs(s.up),
          up: Math.sign(s.up),
          reach: s.reach,
          g: s.g || 0,
          only: s.only || 0,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          ax: 0,
          ay: 0,
          bx: 0,
          by: 0,
          p: new Float64Array(3),
          v: new Float64Array(3),
          a: new Float64Array(3),
          q: new Float64Array([0, 0, 0, 1]),
          q1: new Float64Array([0, 0, 0, 1]),
        });
      }
    }
  }
  rest() {
    for (const s of this.soft) {
      s.x = s.y = s.vx = s.vy = s.ax = s.ay = s.bx = s.by = 0;
      s.fresh = 0;
      s.a.fill(0);
    }
  }
  // once per tick. G = every bone in world space (js/anim/skeleton.js)
  // wind 0..1: the air he falls through, or that comes up at him: it pulls at all of it, unevenly
  tick(G, dt, snap = false, wind = 0) {
    if (snap) this.rest();
    if (!(dt > 0)) return;
    if (wind) this.gust = (this.gust || 0) + dt;
    let nth = 0;
    for (const s of this.soft) {
      nth++;
      const soft = 1 - Math.exp(-dt / 0.05),
        par = s.own >= 0 ? this.soft[s.own] : null,
        q = par ? par.q1 : G.q,
        qi = par ? 0 : s.of * 4,
        p = par ? par.p : G.p,
        pi = par ? 0 : s.of * 3;
      qrot(V, 0, q, qi, s.off, 0);
      for (let j = 0; j < 3; j++) {
        const x = p[pi + j] + V[j],
          v = s.fresh ? (x - s.p[j]) / dt : 0,
          a = s.fresh > 1 ? (v - s.v[j]) / dt : 0;
        s.a[j] += (Math.max(-AMAX, Math.min(AMAX, a)) - s.a[j]) * soft;
        W[j] = -s.a[j];
        s.p[j] = x;
        s.v[j] = v;
      }
      s.fresh = Math.min(2, (s.fresh || 0) + 1);
      if (wind) {
        const t = this.gust * 34 + nth * 2.1;
        W[0] += wind * 13 * Math.sin(t) * (0.6 + 0.4 * Math.sin(t * 0.31));
        W[1] += wind * 9;
        W[2] += wind * 13 * Math.sin(t * 1.27 + 1.3);
      }
      qrotInv(W, 0, q, qi, W, 0);
      V[0] = 0;
      V[1] = -1;
      V[2] = 0;
      qrotInv(V, 0, q, qi, V, 0);
      let much = Math.hypot(W[0], W[2]);
      much = much > 0 ? Math.max(0, much - 1.2) / much : 0;
      W[0] *= much;
      W[2] *= much; // breathing and balancing move no cloth
      const fx = W[0] / s.len,
        fy = W[2] / s.len,
        gx = V[0] * s.g,
        gy = V[2] * s.g,
        h = dt / SUB;
      for (let k = 0; k < SUB; k++) {
        s.vx += h * (s.w * s.w * (gx - s.x) - 2 * s.z * s.w * s.vx + fx);
        s.vy += h * (s.w * s.w * (gy - s.y) - 2 * s.z * s.w * s.vy + fy);
        s.x += h * s.vx;
        s.y += h * s.vy;
      }
      // never further than its reach (it comes there softly), and a hem never into the body
      const n = Math.hypot(s.x, s.y),
        f = n > 1e-9 ? (s.reach * Math.tanh(n / s.reach)) / n : 1;
      s.ax = s.bx;
      s.ay = s.by;
      s.bx = s.only ? 0 : s.x * f;
      s.by = s.y * f;
      if (s.only && s.by * s.only < 0) s.by *= 0.12;
      {
        const dx = s.bx - s.ax,
          dy = s.by - s.ay,
          d = Math.hypot(dx, dy),
          most = FAST * dt;
        if (d > most) {
          s.bx = s.ax + (dx * most) / d;
          s.by = s.ay + (dy * most) / d;
        }
      }
      if (s.fresh < 2) {
        s.ax = s.bx;
        s.ay = s.by;
      }
      this.turn(s, 1, s.q);
      qmul(s.q1, 0, q, qi, s.q, 0);
    }
  }
  turn(s, a, o) {
    const x = s.ax + (s.bx - s.ax) * a,
      y = s.ay + (s.by - s.ay) * a;
    return qexp(o, 0, s.up * y, 0, -s.up * x);
  } // the end of the lever goes to (x, y) in the plane across it
  // into the scene: r = the local turns shown now, between two ticks (a = 0..1)
  show(r, a) {
    for (const h of this.help) {
      helperTurn(S2, h.rest, r, h.of * 4, this.rig.restR, h.of * 4, h.k, h.t);
      h.b.quaternion.set(S2[0], S2[1], S2[2], S2[3]);
      if (h.push) {
        const f = helperPush(r, h.of * 4, this.rig.restR, h.of * 4, h.bend[0], h.bend[1]),
          p = h.push,
          o = h.at;
        h.b.position.set(o[0] + p[0] * f, o[1] + p[1] * f, o[2] + p[2] * f);
      }
    }
    for (const s of this.soft) {
      this.turn(s, a, S2);
      s.b.quaternion.set(S2[0], S2[1], S2[2], S2[3]);
    }
  }
}
const S2 = new Float64Array(4),
  FAST = 6.6; // rad/s: no hem flicks faster than this, also on the tick a foot lands
