// Breakdance on the athlete: the pose for what the rules say in body.brk (js/move/break.js), from the clips of the book (js/move/break-book.js).
// Takes the whole tick over from the Performer while the body is in the state 'break'. Only loaded then.
//
//   const D = await join(performer);   performer.dancer = D;   D.update(performer, body, { dt, snap, t })
//
// 1 every clip still heard in the blend is played on its own stage, and laid over the one before it: both go on moving while one fades into the other,
//   so the speed of every limb is carried over;  2 hands and feet that bear weight stand still on the floor, whatever the blend does, until the clip lifts them;
// 3 the hips give way so that arms and legs reach, and nothing sinks into the floor;  4 arms and legs are solved.
import { Pose, Globals } from './skeleton.js';
import { ClipSet } from './clips.js';
import { openBook } from '../move/break-book.js';
import { floorAt } from '../move/break.js';
import { refresh, setWorld, turn } from './ik.js';
import { follow } from './blend.js';
import { qmul, qrot, qrotInv, qaxis, qbetween, qlerp, qlog, qexp, qnorm, clamp, smooth, wrap } from './quat.js';

const KNUCKLE = new Float64Array([0, 0.105, 0]),
  WRIST = new Float64Array(3),
  Q = new Float64Array(4),
  V = new Float64Array(3),
  U = new Float64Array(3),
  FL = { y: 0, gx: 0, gz: 0 };
const FAR = 0.3,
  LOSE = 0.55,
  NEAR = 0.2,
  HOP = 0.17; // m: a planted hand this far from where the clip has it steps over, and lets go altogether beyond LOSE; a limb this near may be put down; s: how long such a step takes
// what must not sink into the floor while two clips are mixed: [role, m around it]
const SKIN = [
  ['head', 0.12],
  ['chest', 0.12],
  ['hips', 0.11],
  ['lUpperArm', 0.07],
  ['rUpperArm', 0.07],
  ['lForeArm', 0.05],
  ['rForeArm', 0.05],
  ['lThigh', 0.09],
  ['rThigh', 0.09],
  ['lShin', 0.065],
  ['rShin', 0.065],
];
const shared = new Map(); // book → its clips on this rig
export async function join(P, book = null) {
  book ||= await openBook(); // js/anim/slide.js brings the free one
  let s = shared.get(book);
  if (!s || s.rig !== P.rig)
    shared.set(
      book,
      (s = {
        rig: P.rig,
        book,
        clips: new ClipSet(
          book.bytes,
          { clips: Object.fromEntries(book.clips.filter((c) => !c.of).map((c) => [c.name, {}])) },
          P.rig,
        ),
      }),
    );
  return new Dancer(P.rig, s);
}

const C4 = new Float64Array(4),
  R = new Float64Array(4),
  CONJ = (q, i) => {
    C4[0] = -q[i];
    C4[1] = -q[i + 1];
    C4[2] = -q[i + 2];
    C4[3] = q[i + 3];
    return C4;
  };
// from a to b by w at an even speed, the way round that their signs say
function slerp(o, i, a, b, w) {
  const c = clamp(a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3], -1, 1);
  let p = 1 - w,
    q = w;
  if (c < 0.995 && c > -0.97) {
    const t = Math.acos(c),
      s = Math.sin(t);
    p = Math.sin((1 - w) * t) / s;
    q = Math.sin(w * t) / s;
  }
  for (let j = 0; j < 4; j++) o[i + j] = a[i + j] * p + b[i + j] * q;
  qnorm(o, i);
}
// Something that is told where to be. When that jumps, or is suddenly told another speed (more than HARD m/s at once), it goes on as it went and comes over softly: what it is off melts like a spring without overshoot
const HARD = 4,
  SOFT = 19;
class Ease {
  constructor() {
    this.r = new Float64Array(3);
    this.v = new Float64Array(3);
    this.was = new Float64Array(3);
    this.sp = new Float64Array(3);
  }
  here(T, dt, last) {
    for (let i = 0; i < 3; i++) {
      this.sp[i] = dt ? (T[i] - last[i]) / dt : 0;
      this.r[i] = this.v[i] = 0;
      this.was[i] = T[i];
    }
  } // from now on exactly there; last: where it was a tick ago
  step(T, dt, fresh, hard = HARD) {
    const { r, v, was, sp } = this;
    if (fresh || !dt) {
      r.fill(0);
      v.fill(0);
      sp.fill(0);
      was.set(T);
      return;
    }
    const x = (T[0] - was[0]) / dt - sp[0],
      y = (T[1] - was[1]) / dt - sp[1],
      z = (T[2] - was[2]) / dt - sp[2],
      a = Math.hypot(x, y, z),
      k = a > hard ? 1 - hard / a : 0,
      e = Math.exp(-SOFT * dt);
    const j = [x, y, z];
    for (let i = 0; i < 3; i++) {
      const now = (T[i] - was[i]) / dt,
        cut = j[i] * k;
      was[i] = T[i];
      r[i] -= cut * dt;
      const c = v[i] + SOFT * r[i];
      r[i] = (r[i] + c * dt) * e;
      v[i] = (v[i] - SOFT * c * dt) * e;
      sp[i] = now - cut;
      T[i] += r[i];
    }
    const l = Math.hypot(sp[0], sp[1], sp[2]);
    if (l > 14) for (let i = 0; i < 3; i++) sp[i] *= 14 / l;
  }
}
// the same for a turn: no more than TWIST rad at once
const TWIST = 0.34,
  qa = new Float64Array(4),
  la = new Float64Array(3);
class Roll {
  constructor() {
    this.r = new Float64Array(3);
    this.v = new Float64Array(3);
    this.was = new Float64Array([0, 0, 0, 1]);
  }
  here(R) {
    this.r.fill(0);
    this.v.fill(0);
    this.was.set(R);
  }
  step(R, dt, fresh, most) {
    const { r, v, was } = this;
    if (fresh || !dt) {
      r.fill(0);
      v.fill(0);
      was.set(R);
      return;
    }
    qmul(qa, 0, R, 0, CONJ(was, 0), 0);
    qlog(la, 0, qa, 0);
    was.set(R);
    const a = Math.hypot(la[0], la[1], la[2]),
      k = a > most ? 1 - most / a : 0,
      e = Math.exp(-SOFT * dt);
    if (k) {
      qexp(qa, 0, r[0], r[1], r[2]);
      const b = new Float64Array(4);
      qexp(b, 0, -la[0] * k, -la[1] * k, -la[2] * k);
      qmul(qa, 0, qa, 0, b, 0);
      qlog(r, 0, qa, 0);
    }
    for (let i = 0; i < 3; i++) {
      const c = v[i] + SOFT * r[i];
      r[i] = (r[i] + c * dt) * e;
      v[i] = (v[i] - SOFT * c * dt) * e;
    }
    if (r[0] || r[1] || r[2]) {
      qexp(qa, 0, r[0], r[1], r[2]);
      qmul(R, 0, qa, 0, R, 0);
      qnorm(R, 0);
    }
  }
}
// the way an elbow or knee points, as a turn about the line from shoulder to wrist: it never flips over, and stays `to` rad or nearer to the upright when the floor is below.
// Where the blend takes it through the floor to the other side, it waits at the edge until the way over the top is the shorter one
const angle = (a, b, X) =>
  Math.atan2(
    X[0] * (a[1] * b[2] - a[2] * b[1]) + X[1] * (a[2] * b[0] - a[0] * b[2]) + X[2] * (a[0] * b[1] - a[1] * b[0]),
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  );
class Bend {
  constructor() {
    this.n = new Float64Array(3);
    this.r = 0;
    this.v = 0;
    this.off = true;
  }
  step(N, X, top, to, dt, fresh, flip) {
    // N: where the blend has it, X: the line, both of length 1 → where it points
    const n = this.n,
      W = 16,
      P2 = Math.PI * 2,
      k = n[0] * X[0] + n[1] * X[1] + n[2] * X[2];
    for (let j = 0; j < 3; j++) n[j] -= X[j] * k;
    const l = Math.hypot(n[0], n[1], n[2]),
      first = fresh || this.off || !dt || l < 0.05;
    if (first) {
      n.set(N);
      this.r = this.v = 0;
      this.off = false;
    } else for (let j = 0; j < 3; j++) n[j] /= l;
    const psi = angle(n, N, X);
    let t = psi,
      lo = -9,
      hi = 9;
    if (to < 9) {
      const up = angle(n, top, X);
      lo = up - to;
      hi = up + to;
      t = 9;
      for (const q of [psi, psi - P2, psi + P2])
        if (q >= lo && q <= hi && Math.abs(q) < 3.4 && Math.abs(q) < Math.abs(t)) t = q;
      if (t === 9) t = clamp(psi, lo, hi);
    }
    let d = t + this.r;
    if (to >= 9 && Math.abs(d) > Math.PI) {
      const s = Math.sign(d) * P2;
      d -= s;
      t -= s;
    }
    if (Math.abs(d) > flip) this.r -= d - Math.sign(d) * flip;
    const c = this.v + W * this.r,
      e = Math.exp(-W * dt);
    this.r = (this.r + c * dt) * e;
    this.v = (this.v - W * c * dt) * e;
    if (first) this.r = this.v = 0;
    const out = clamp(t + this.r, lo, hi),
      s = Math.sin(out),
      o = Math.cos(out),
      x = n[0],
      y = n[1],
      z = n[2];
    n[0] = x * o + (X[1] * z - X[2] * y) * s;
    n[1] = y * o + (X[2] * x - X[0] * z) * s;
    n[2] = z * o + (X[0] * y - X[1] * x) * s;
    return n;
  }
}
// a bone of length L, as a vector, that has to go up by h at least: turned up as far as it must
function tall(U, L, h, up) {
  const y = U[0] * up[0] + U[1] * up[1] + U[2] * up[2];
  h = Math.min(h, L * 0.999);
  if (y >= h) return;
  const a = Math.sqrt(Math.max(1e-9, L * L - y * y)),
    k = Math.sqrt(L * L - h * h) / a;
  for (let j = 0; j < 3; j++) U[j] = (U[j] - up[j] * y) * k + up[j] * h;
}
export class Dancer {
  constructor(rig, { book, clips }) {
    this.rig = rig;
    this.book = book;
    this.clips = clips;
    this.S = new Pose(rig);
    this.GS = new Globals(rig);
    this.mix = new Pose(rig);
    this.layers = [];
    this.up = new Float64Array([0, 1, 0]);
    this.tilt = new Float64Array(4);
    this.give = [0, 1, 2].map(() => ({ x: 0, v: 0 }));
    this.lift = { x: 0, v: 0 };
    this.stuck = 0;
    this.hips = new Ease();
    this.shoe = 0; // m: what he has under his soles (skates: js/anim/slide.js)
    this.axis = new Float64Array(3);
    this.side = new Float64Array(3);
    this.over = new Float64Array(3);
    this.limbs = ['lHand', 'rHand', 'lFoot', 'rFoot'].map((k, i) => ({
      k,
      i,
      hand: i < 2,
      chain: i < 2 ? rig.arms[k[0]] : rig.legs[k[0]],
      end: rig.b[k],
      on: false,
      p: new Float64Array(3),
      q: new Float64Array([0, 0, 0, 1]),
      pt: new Float64Array(3),
      run: null,
      w: 0,
      hop: null,
      want: new Float64Array(3),
      wq: new Float64Array(4),
      held: false,
      off: 9,
      miss: 0,
      rise: { x: 0, v: 0 },
      least: 0.02,
      knee: new Ease(),
      bent: new Float64Array(3),
      T: new Float64Array(3),
      R: new Float64Array([0, 0, 0, 1]),
      ease: new Ease(),
      last: new Float64Array(3),
      at: new Float64Array(3),
      speed: [0, 0, 0],
      roll: new Roll(),
      bend: new Bend(),
    }));
    this.short = new Uint8Array(rig.n);
    for (const m of this.limbs) for (const i of m.chain) this.short[i] = 1;
    this.close = this.limbs.map((l) => {
      const [a, b] = l.hand ? [rig.upperArm, rig.foreArm] : [rig.thigh, rig.shin];
      return Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(l.hand ? 0.3 : 0.33));
    }); // elbows and knees bend to about 160 degrees
    this.reach = this.limbs.map((l) =>
      l.hand ? (rig.upperArm + rig.foreArm) * 0.995 : (rig.thigh + rig.shin) * 0.995,
    );
  }
  soles(i) {
    return i === 0 ? this.rig.heel : this.rig.ball;
  }

  // the clip of layer L at its time, on its stage, in the world → this.S, this.GS
  source(L, b) {
    const { S, GS, rig } = this,
      c = L.c,
      s = Math.sin(L.stage.yaw),
      k = Math.cos(L.stage.yaw),
      M = b.pos;
    this.clips.sample(c.base, clamp(L.t, 0, c.T), S, c.mirror);
    const x = L.stage.x + k * S.p[0] + s * S.p[2] - M.x,
      z = L.stage.z - s * S.p[0] + k * S.p[2] - M.z;
    V[0] = x;
    V[1] = S.p[1];
    V[2] = z;
    qrot(V, 0, this.tilt, 0, V, 0);
    S.p[0] = M.x + V[0];
    S.p[1] = M.y + V[1];
    S.p[2] = M.z + V[2];
    qaxis(Q, 0, 0, 1, 0, L.stage.yaw);
    qmul(Q, 0, this.tilt, 0, Q, 0);
    qmul(S.r, 4, Q, 0, S.r, 4);
    rig.fk(S, GS);
    return S;
  }
  // the hips of one clip over to the other's. One may spin while the other stands: by how much more the one has turned about the upright since they met
  // is counted, taken out, and given back by its share, so that nobody ever goes round the wrong way
  turns(L, M, S, w) {
    const u = this.up,
      H = (L.hips ||= {
        S: new Float64Array(4),
        M: new Float64Array(4),
        spin: 0,
        a: new Float64Array(4),
        b: new Float64Array(4),
      }),
      by = (q, o) => {
        qmul(Q, 0, q, 4, CONJ(o, 0), 0);
        return wrap(2 * Math.atan2(Q[0] * u[0] + Q[1] * u[1] + Q[2] * u[2], Q[3]));
      };
    if (!L.first) H.spin += by(S, H.S) - by(M, H.M);
    for (let j = 0; j < 4; j++) {
      H.S[j] = S[4 + j];
      H.M[j] = M[4 + j];
    }
    qaxis(R, 0, u[0], u[1], u[2], -H.spin);
    qmul(Q, 0, R, 0, S, 4);
    const was = (q, i, o) => (o[0] * q[i] + o[1] * q[i + 1] + o[2] * q[i + 2] + o[3] * q[i + 3] < 0 ? -1 : 1),
      g = L.first ? was(Q, 0, H.M) : was(Q, 0, H.b),
      h = L.first ? 1 : was(M, 4, H.a);
    for (let j = 0; j < 4; j++) {
      H.a[j] = M[4 + j] * h;
      H.b[j] = Q[j] * g;
    }
    slerp(Q, 0, H.a, H.b, w);
    qaxis(R, 0, u[0], u[1], u[2], H.spin * w);
    qmul(M, 4, R, 0, Q, 0);
    qnorm(M, 4);
  }
  // over the floor, along its normal
  high(p, i, b) {
    const u = this.up;
    return (p[i] - b.pos.x) * u[0] + (p[i + 1] - b.pos.y) * u[1] + (p[i + 2] - b.pos.z) * u[2];
  }

  update(P, b, { dt = 1 / 60, snap = false } = {}) {
    const { rig, book, layers, limbs, up } = this,
      D = b.brk,
      n = rig.n,
      c0 = book.clips[D.clip];
    if (!c0 || (D.set !== undefined && !!D.set !== book.private)) {
      b.state = 'ground';
      b.brk = null;
      return P.update(b, { dt, snap });
    } // another player with moves that are not here: he stands
    const fresh = snap || P.key !== 'break',
      O = P.before;
    if (snap) P.reset();
    floorAt(D, b.pos.x, b.pos.z, FL);
    const l = Math.hypot(FL.gx, 1, FL.gz);
    up[0] = -FL.gx / l;
    up[1] = 1 / l;
    up[2] = -FL.gz / l;
    qbetween(this.tilt, 0, 0, 1, 0, up[0], up[1], up[2]);

    // ---- 1 the clips. A new one lies on top; what is under it goes on until it is covered
    if (fresh) {
      layers.length = 0;
      for (const m of limbs) {
        m.on = m.held = false;
        m.hop = null;
        m.w = 0;
        m.miss = 0;
      }
      for (const g of [...this.give, this.lift]) g.x = g.v = 0;
      this.stuck = 0;
      this.born = -1;
    }
    if (D.jump.n !== this.born) {
      for (const m of limbs) m.hop = null; // where that hand was going is no place any more
      this.born = D.jump.n;
      const L = {
        c: book.clips[D.clip],
        clip: D.clip,
        t: D.t,
        stage: D.stage,
        T: snap ? 0 : fresh ? Math.max(0.28, D.jump.T) : D.jump.T,
        since: 0,
        src: new Float64Array(n * 4),
        under: new Float64Array(n * 4),
        first: true,
        frozen: null,
      };
      if (fresh && !snap)
        layers.push({
          c: null,
          T: 0,
          since: 1,
          still: new Pose(rig).copy(P.out),
          v: P.A.v.slice(),
          p: P.A.p.slice(),
          first: true,
        }); // from standing or walking: the last pose, carried on a moment
      const last = layers[layers.length - 1],
        F = D.jump.from;
      if (last?.c && F && last.clip === F.clip) {
        last.t = F.t;
        last.stage = F.stage;
        last.held = true;
      } // where he was when he went over
      layers.push(L);
    } else {
      const L = layers[layers.length - 1];
      L.t = D.t;
      L.stage = D.stage;
    }
    const top = layers[layers.length - 1];
    let from = 0;
    for (let i = layers.length - 1; i > 0; i--)
      if (layers[i].since >= layers[i].T) {
        from = i;
        break;
      }
    if (from) layers.splice(0, from);
    const M = this.mix;
    for (const [i, L] of layers.entries()) {
      if (L !== top && L.c && !L.held) {
        L.t += dt * (L.rate ?? 1);
        if (L.t > L.c.T) {
          if (L.c.adv) {
            const s = Math.sin(L.stage.yaw),
              k = Math.cos(L.stage.yaw),
              a = L.c.adv;
            L.stage = {
              x: L.stage.x + a[0] * k + a[1] * s,
              z: L.stage.z + a[1] * k - a[0] * s,
              yaw: L.stage.yaw + a[2],
            };
            L.t -= L.c.T;
          } else L.t = L.c.T;
        }
      }
      L.since += dt;
      let S;
      if (L.c) S = this.source(L, b);
      else {
        S = L.still;
        for (let j = 0; j < 3; j++) {
          L.v[j] *= Math.exp(-7 * dt);
          S.p[j] += L.v[j] * dt;
        }
      }
      if (i === 0) {
        M.copy(S);
        continue;
      }
      const w = L.T > 0 ? smooth(L.since / L.T) : 1;
      this.turns(L, M.r, S.r, w);
      for (let k = 8; k < n * 4; k += 4) {
        // always round the same way, also when the two are half a turn apart; arms and legs the short way: where that changes over, step 2 and 4 make it soft
        const g =
            L.first || this.short[k >> 2]
              ? Math.sign(
                  M.r[k] * S.r[k] + M.r[k + 1] * S.r[k + 1] + M.r[k + 2] * S.r[k + 2] + M.r[k + 3] * S.r[k + 3],
                ) || 1
              : Math.sign(
                  L.src[k] * S.r[k] + L.src[k + 1] * S.r[k + 1] + L.src[k + 2] * S.r[k + 2] + L.src[k + 3] * S.r[k + 3],
                ) || 1,
          h =
            L.first || this.short[k >> 2]
              ? 1
              : Math.sign(
                  L.under[k] * M.r[k] +
                    L.under[k + 1] * M.r[k + 1] +
                    L.under[k + 2] * M.r[k + 2] +
                    L.under[k + 3] * M.r[k + 3],
                ) || 1;
        for (let j = 0; j < 4; j++) {
          L.src[k + j] = S.r[k + j] * g;
          L.under[k + j] = M.r[k + j] * h;
        }
        slerp(M.r, k, L.under, L.src, w);
      }
      for (let j = 0; j < 3; j++) M.p[j] += (S.p[j] - M.p[j]) * w;
      L.first = false;
      L.w = w;
    }
    for (const L of layers) L.held = false;
    top.rate = D.rate;
    const cover = layers.length > 1 ? top.w : 1,
      GS = this.GS; // GS: the top clip by itself, in the world
    P.before = P.out;
    P.out = O;
    O.copy(M);
    const G = rig.fk(O, P.G);

    // ---- 2 what bears weight, and where: hands and feet stand on their spot on the floor until the clip lifts them, whatever the blend does
    const calm = layers.length === 1 && top.since > 0.1; // one clip alone: it is smooth enough as it is
    const bear = (L, i) =>
      L.c?.con[i].find(([a, z]) => L.t >= a - (calm ? 1e-4 : 0.02) && L.t <= z + (calm ? 1e-4 : 0.01));
    for (const m of limbs) {
      const e = m.end,
        now = bear(top, m.i),
        old = layers.length > 1 && bear(layers[layers.length - 2], m.i),
        d = m.want,
        qs = m.wq,
        pt = m.pt;
      for (let j = 0; j < 4; j++) qs[j] = GS.q[e * 4 + j];
      const T = m.T,
        R = m.R,
        c = m.hand ? rig.b.chest : 1,
        inBody = (o, v) => {
          for (let j = 0; j < 3; j++) V[j] = v[j] - G.p[c * 3 + j];
          qrotInv(o, 0, G.q, c * 4, V, 0);
        },
        inWorld = (o, v) => {
          qrot(V, 0, G.q, c * 4, v, 0);
          for (let j = 0; j < 3; j++) o[j] = V[j] + G.p[c * 3 + j];
        };
      // where it goes by itself: as the blend has it, but going on from where it is with the speed it has, seen from the chest or the hips
      for (let j = 0; j < 3; j++) T[j] = G.p[e * 3 + j];
      for (let j = 0; j < 4; j++) R[j] = G.q[e * 4 + j];
      inBody(T, T);
      m.ease.step(T, dt, fresh, calm && !m.held ? 14 : HARD);
      inWorld(T, T);
      m.roll.step(R, dt, fresh, calm ? 1.2 : TWIST);
      // the point of it that bears: the knuckles, or heel, ball or tip of the foot, in the axes of the hand or foot
      let rolled = false;
      if (m.hand) pt.set(KNUCKLE);
      else if (now && !m.hop && (m.run !== now || !m.on)) {
        rolled = m.on && m.run !== now;
        m.run = now;
        if (now[2] === 2) {
          const t = rig.legs[m.k[0]][3];
          qrot(V, 0, GS.q, t * 4, rig.tip, 0);
          for (let j = 0; j < 3; j++) V[j] += GS.p[t * 3 + j] - GS.p[e * 3 + j];
          qrotInv(pt, 0, qs, 0, V, 0);
        } else pt.set(now[2] === 0 ? rig.heel : rig.ball);
      }
      qrot(V, 0, qs, 0, pt, 0);
      for (let j = 0; j < 3; j++) d[j] = GS.p[e * 3 + j] + V[j]; // where the clip has it
      if (rolled) {
        qrot(V, 0, m.q, 0, pt, 0);
        for (let j = 0; j < 3; j++) m.p[j] = m.at[j] + V[j];
      } // a standing foot rolls on over another point of its sole, from where it is
      const was = m.on,
        held = m.on || m.hop;
      if (held && now) qlerp(m.q, 0, m.q, 0, qs, 0, Math.min(1, (cover >= 1 && m.off < 0.02 ? 60 : 16) * dt));
      qrot(U, 0, held ? m.q : R, 0, pt, 0);
      const w = m.p,
        x = T[0] + U[0],
        y = T[1] + U[1],
        z = T[2] + U[2],
        to = (T) => {
          m.hop = {
            t: 0,
            a: new Float64Array(m.on ? w : [x, y, z]),
            T,
            up: 0.2 * clamp(Math.hypot(d[0] - w[0], d[2] - w[2]) / 0.25, 0.15, 1),
            v: m.on || fresh ? [0, 0, 0] : m.speed.map((q) => clamp(q, -7, 7)),
          };
          w.set(m.hop.a);
          m.on = false;
        }; // x y z: where it is
      m.off = now ? Math.hypot(d[0] - (m.on ? w[0] : x), d[2] - (m.on ? w[2] : z)) : 9;
      if (m.hop) {
        const h = m.hop;
        h.t += dt;
        const u = h.t / h.T;
        if (!now || (m.off > LOSE && m.miss > 0.1)) m.hop = null;
        else if (u >= 1) {
          m.hop = null;
          m.on = true;
          w.set(d);
        } else {
          const s = smooth(u);
          for (let j = 0; j < 3; j++)
            w[j] = h.a[j] + (d[j] - h.a[j]) * s + up[j] * h.up * u * (1 - u) + h.v[j] * h.T * u * (1 - u) * (1 - u);
        }
      } else if (m.on) {
        if (!(now || (old && cover < 0.4)) || (!now && (m.miss > 0.02 || Math.hypot(w[0] - x, w[2] - z) > 0.26)))
          m.on = false;
        else if (now && (m.off > LOSE || (cover < 0.4 && m.miss > 0.03))) m.on = false;
        else if (now && cover >= 0.4 && (m.off > FAR || m.miss > 0.03)) to(Math.max(HOP, m.off / 4.5));
        else {
          const f = this.high(w, 0, b),
            aim = !m.hand ? clamp(f, 0, 0.015) : now ? this.high(d, 0, b) : f;
          for (let j = 0; j < 3; j++) w[j] += up[j] * (aim - f) * Math.min(1, 14 * dt);
        } // it stays; only its height follows the floor and the roll of the hand
      } else if (now && (m.off < 0.03 || (cover > 0.3 && m.off < NEAR) || (cover > 0.8 && m.off < LOSE))) {
        const far = Math.hypot(d[0] - x, d[1] - y, d[2] - z);
        if (far < 0.012) {
          w.set(d);
          m.on = true;
        } else if (far < 0.045) {
          w.set([x, y, z]);
          const f = this.high(w, 0, b) - this.high(d, 0, b);
          for (let j = 0; j < 3; j++) w[j] -= up[j] * f;
          m.on = true;
        } else to(Math.max(HOP, far / 4.5));
      }
      const hold = m.on || m.hop;
      if (hold && !m.held) m.q.set(R);
      m.held = !!hold;
      m.w = m.on ? 1 : 0;
      if (hold) {
        R.set(m.q);
        m.roll.here(R);
        qrot(V, 0, R, 0, pt, 0);
        for (let j = 0; j < 3; j++) T[j] = w[j] - V[j];
        inBody(U, T);
        m.ease.here(U, was || m.hop?.t > 0 ? dt : 0, m.last);
      }
      for (let j = 0; j < 3; j++) {
        m.speed[j] = dt ? (T[j] - m.at[j]) / dt : 0;
        m.at[j] = T[j];
      }
      inBody(m.last, T);
      if (!m.hand) {
        follow(m.rise, hold ? 0 : Math.min(0.06, 0.3 * Math.hypot(m.ease.r[0], m.ease.r[1], m.ease.r[2])), 30, dt);
        if (m.held || fresh) m.rise.x = m.rise.v = 0;
        for (let j = 0; j < 3; j++) T[j] += up[j] * m.rise.x;
      } // a foot that still has a way to go is lifted, not dragged
      let sink = 0;
      for (const p of m.hand ? [KNUCKLE, rig.palm, WRIST] : [rig.heel, rig.ball]) {
        qrot(V, 0, R, 0, p, 0);
        V[0] += T[0];
        V[1] += T[1];
        V[2] += T[2];
        qrot(U, 0, GS.q, e * 4, p, 0);
        for (let j = 0; j < 3; j++) U[j] += GS.p[e * 3 + j];
        sink = Math.max(sink, Math.min(0.022, this.high(U, 0, b)) + (m.hand ? 0 : this.shoe) - this.high(V, 0, b));
      }
      if (sink > 0) for (let j = 0; j < 3; j++) T[j] += up[j] * sink;
    }

    // ---- 3 the hips: out of the floor, and where arms and legs reach
    const g = [0, 0, 0],
      L0 = this.lift.x;
    for (let r = 0; r < 4; r++)
      for (const m of limbs) {
        if (!m.held) continue;
        const a = m.chain[0] * 3,
          x = m.T[0] - G.p[a] - g[0] - up[0] * L0,
          y = m.T[1] - G.p[a + 1] - g[1] - up[1] * L0,
          z = m.T[2] - G.p[a + 2] - g[2] - up[2] * L0,
          f = Math.hypot(x, y, z) || 1e-6,
          over = (f - this.reach[m.i]) * 0.7,
          near = Math.min(0, f - this.close[m.i]) * 0.7,
          by = over > 0 ? over : near;
        if (by) {
          g[0] += (x / f) * by;
          g[1] += (y / f) * by;
          g[2] += (z / f) * by;
        }
      }
    const O1 = this.give;
    for (let j = 0; j < 3; j++) {
      if (snap) {
        O1[j].x = g[j];
        O1[j].v = 0;
      } else follow(O1[j], clamp(g[j], -0.35, 0.35), 30, dt);
    }
    let sink = this.stuck;
    const down = O1[0].x * up[0] + O1[1].x * up[1] + O1[2].x * up[2];
    for (const [role, r] of SKIN) {
      const i = rig.b[role] * 3;
      sink = Math.max(sink, Math.min(r, Math.max(0.02, this.high(GS.p, i, b))) - this.high(G.p, i, b) - down);
    }
    follow(this.lift, Math.max(0, sink), sink > this.lift.x ? 34 : 12, dt);
    if (snap || this.lift.x < sink - 0.025) {
      if (snap) this.lift.v = 0;
      this.lift.x = Math.max(0, snap ? sink : sink - 0.025);
    }
    for (let j = 0; j < 3; j++) O.p[j] += O1[j].x + up[j] * Math.max(0, this.lift.x);
    this.hips.step(O.p, dt, fresh, calm ? 14 : 2.5);
    rig.fk(O, G);
    // ---- 4 arms and legs, elbows and knees out of the floor
    let stuck = 0;
    for (const m of limbs) {
      const [a, k, e] = m.chain,
        A = a * 3,
        B = k * 3,
        E = e * 3,
        X = this.axis,
        N = this.side,
        U1 = this.over,
        L1 = rig.restT[B + 1],
        L2 = rig.restT[E + 1];
      let far = 0,
        l0 = 0,
        c0 = 0,
        r0 = 0;
      for (let j = 0; j < 3; j++) {
        X[j] = m.T[j] - G.p[A + j];
        far += X[j] * X[j];
        V[j] = G.p[E + j] - G.p[A + j];
        l0 += V[j] * V[j];
      }
      far = Math.sqrt(far) || 1e-6;
      l0 = Math.sqrt(l0) || 1e-6;
      for (let j = 0; j < 3; j++) {
        X[j] /= far;
        V[j] /= l0;
        c0 += (G.p[B + j] - G.p[A + j]) * V[j];
      }
      const l = clamp(far, this.close[m.i], (L1 + L2) * 0.9985),
        c = (l * l + L1 * L1 - L2 * L2) / (2 * l),
        r = Math.sqrt(Math.max(0, L1 * L1 - c * c));
      m.miss = Math.abs(far - l);
      if (m.held && l > far + 0.01) stuck = Math.max(stuck, l - far);
      for (let j = 0; j < 3; j++) {
        N[j] = G.p[B + j] - G.p[A + j] - V[j] * c0;
        r0 += N[j] * N[j];
      }
      if (r0 < 2e-4 && !fresh) N.set(m.bend.n);
      else {
        qbetween(Q, 0, V[0], V[1], V[2], X[0], X[1], X[2]);
        qrot(N, 0, Q, 0, N, 0);
      }
      let n0 = 0,
        nl = 0;
      for (let j = 0; j < 3; j++) n0 += N[j] * X[j];
      for (let j = 0; j < 3; j++) {
        N[j] -= X[j] * n0;
        nl += N[j] * N[j];
      }
      nl = Math.sqrt(nl) || 1e-6;
      for (let j = 0; j < 3; j++) N[j] /= nl;
      // the joint goes round the line from shoulder to wrist as the blend has it, without a flip and never through the floor
      const least = (m.least +=
        (Math.min(m.hand ? 0.05 : 0.075, Math.max(0.02, this.high(GS.p, B, b))) - m.least) *
        (fresh ? 1 : Math.min(1, 9 * dt)));
      let mid = 0,
        du = 0,
        ul = 0;
      for (let j = 0; j < 3; j++) {
        U[j] = G.p[A + j] + X[j] * c;
        du += up[j] * X[j];
      }
      mid = this.high(U, 0, b);
      for (let j = 0; j < 3; j++) {
        U1[j] = up[j] - X[j] * du;
        ul += U1[j] * U1[j];
      }
      ul = Math.sqrt(ul) || 1e-6;
      for (let j = 0; j < 3; j++) U1[j] /= ul;
      const need = ul > 0.05 && r > 0.004 ? (least - mid) / (r * ul) : -1,
        n = m.bend.step(N, X, U1, need > -1 ? Math.acos(Math.min(1, need)) : 9, dt, fresh, calm ? 0.3 : 0.1);
      if (need > 1) stuck = Math.max(stuck, least - mid - r * ul);
      for (let j = 0; j < 3; j++) U[j] = X[j] * c + n[j] * r;
      // a hand that passes close by its shoulder would whirl the elbow about: the elbow comes first then, and the hand follows it
      if (m.held) m.knee.here(U, dt, m.bent);
      else {
        m.knee.step(U, dt, fresh, calm ? 14 : HARD);
        const q = L1 / (Math.hypot(U[0], U[1], U[2]) || 1);
        for (let j = 0; j < 3; j++) U[j] *= q;
        tall(U, L1, least - this.high(G.p, A, b), up);
        const on = U[0] * X[0] + U[1] * X[1] + U[2] * X[2];
        if (L1 * L1 - on * on > 4e-4) for (let j = 0; j < 3; j++) n[j] = U[j] - X[j] * on;
      }
      m.bent.set(U);
      for (let j = 0; j < 3; j++) V[j] = X[j] * l - U[j];
      if (!m.held) {
        const q = L2 / (Math.hypot(V[0], V[1], V[2]) || 1),
          at =
            Math.min(m.hand ? 0.045 : 0.2, this.high(m.T, 0, b)) -
            this.high(G.p, A, b) -
            (U[0] * up[0] + U[1] * up[1] + U[2] * up[2]);
        for (let j = 0; j < 3; j++) V[j] *= q;
        tall(V, L2, at, up);
      }
      qbetween(Q, 0, G.p[B] - G.p[A], G.p[B + 1] - G.p[A + 1], G.p[B + 2] - G.p[A + 2], U[0], U[1], U[2]);
      turn(rig, O, G, a, Q);
      refresh(rig, O, G, [k, e]);
      qbetween(Q, 0, G.p[E] - G.p[B], G.p[E + 1] - G.p[B + 1], G.p[E + 2] - G.p[B + 2], V[0], V[1], V[2]);
      turn(rig, O, G, k, Q);
      refresh(rig, O, G, [e]);
      setWorld(rig, O, G, m.end, m.R);
    }
    this.stuck = snap ? 0 : Math.min(0.3, stuck + (stuck > 0 ? Math.max(0, this.lift.x) : 0));
    rig.fk(O, G);
    if (snap) P.before.copy(O);

    // ---- for whoever takes over: the Performer goes on from here when he walks away
    for (let j = 0; j < 3; j++) {
      P.A.v[j] = snap ? 0 : clamp((O.p[j] - P.before.p[j]) / dt, -14, 14);
      P.A.p[j] = O.p[j];
    }
    P.key = 'break';
    P.grounded = false;
    P.base.x = b.pos.y;
    P.base.v = 0;
    P.drop.x = 0;
    P.lean.x = P.lean.v = P.bank.x = P.bank.v = 0;
    P.b = b;
    P.dt = dt;
    P.still = 1;
    P.going = false;
    P.ref = b.pos.y;
    for (const i of [0, 1]) {
      const a = rig.b[i ? 'rFoot' : 'lFoot'];
      P.feet.free(i, G.p.subarray(a * 3, a * 3 + 3), G.q.subarray(a * 4, a * 4 + 4), snap ? 0 : dt);
      P.footW[i] = 0;
    }
    P.was = { x: b.pos.x, z: b.pos.z, y: b.pos.y, vx: b.vel.x, vz: b.vel.z, vy: 0, state: 'break' };
    return P;
  }
}
