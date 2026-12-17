// Breakdance on the way downhill: the pose of the state 'bdslide' (js/move/tricks.js), from real movements: the way down and up again and the
// plain slide from the athlete's own clips, the moves from the book of breakdance (js/move/break-book.js). Loaded when somebody slides the first time.
//
//   const S = await join(performer);   performer.slider = S;   S.update(performer, body, { dt, snap })
//
// What lies between two movements is worked out by the Dancer (js/anim/break.js), as in breakdance mode: both go on while one fades into the other,
// hands that bear weight stay on their spot, hips and limbs are kept out of the floor. It works on a level floor that stands still; here that floor is
// a piece of the slope that travels with him: level in its own axes, its middle under his hips, turned the way he slides. So 20 m/s downhill are
// nothing to it, and nothing it remembers is ever left behind on the hill.
//
// Going over: of all the moments of the movement that is asked for, the one whose body is nearest to what is on now, where it is and where it is going.
// When a much nearer one comes up within a moment, he waits for it: so a windmill goes over into the slide when it faces that way anyhow.
import { Pose, Globals } from './skeleton.js';
import { join as joinDancer } from './break.js';
import { openFreeBook } from '../move/break-book.js';
import { riseTime } from '../move/tricks.js';
import { follow } from './blend.js';
import { qmul, qrot, qrotInv, qaxis, qbetween, clamp } from './quat.js';

const { sin, cos, hypot, max, min, PI } = Math,
  TAU = PI * 2,
  Q = new Float64Array(4),
  R = new Float64Array(4),
  V = new Float64Array(3);
const wave = (a, b, T) => (t) => a + (b - a) * (0.5 - 0.5 * cos((t / T) * TAU)); // there and back, softly, once in T
const ALL = [[0, 1e9]],
  NONE = [[], [], [], []];
// The movements. of: whose clip, at: which moment of it at time t; T: how long it lasts, round: it begins anew then, turned by a whole turn;
// ahead: he faces the way he slides; spin: turned about his head as well, once in T; con: hands that bear weight (left, right), else what the book says
const LIST = [
  { id: 'down', of: 'slide_start', at: (t) => t, T: 0.8, ahead: true, con: NONE },
  { id: 'slide', of: 'slide', at: (t) => t, T: 1e9, ahead: true, con: NONE },
  { id: 'up', of: 'slide_exit', at: (t) => t, T: 0.5, ahead: true, con: NONE },
  { id: 'down', of: 'slide_start', at: (t) => t, T: 0.8, ahead: true, con: NONE, mirror: true },
  { id: 'slide', of: 'slide', at: (t) => t, T: 1e9, ahead: true, con: NONE, mirror: true },
  { id: 'up', of: 'slide_exit', at: (t) => t, T: 0.5, ahead: true, con: NONE, mirror: true },
  { id: 'windmill', of: 'windmill', at: (t) => t, T: 1, round: true },
  { id: 'backspin', of: 'backspin', at: (t) => t, T: 0.8, round: true },
  {
    id: 'headspin',
    of: 'headspin',
    at: wave(0.5, 1.22, 2.3),
    T: 1.15 * 2,
    turns: 2,
    round: true,
    spin: true,
    con: NONE,
  },
  { id: 'baby', of: 'headspin', at: wave(2.43, 2.97, 2.6), T: 1e9, con: [[], ALL, [], []] },
  { id: 'baby', of: 'headspin', at: wave(2.43, 2.97, 2.6), T: 1e9, con: [ALL, [], [], []], mirror: true },
  { id: 'onehand', of: 'onehand', at: wave(2.43, 2.67, 2.2), T: 1e9, con: [[], ALL, [], []] },
  { id: 'onehand', of: 'onehand', at: wave(2.43, 2.67, 2.2), T: 1e9, con: [ALL, [], [], []], mirror: true },
];
// out of these he comes down to the low freeze first: from standing on his head straight onto his feet there is no way
const HIGH = new Set(['headspin', 'onehand']);
const SEATED = 0.4, // s into the way down: he is on the floor, from there on he may go over to a move
  HZ = 30,
  WAIT = 0.5, // s: how long he waits at most for a better moment
  POINTS = ['hips', 'chest', 'head', 'lHand', 'rHand', 'lFoot', 'rFoot', 'lShin', 'rShin', 'lForeArm', 'rForeArm'],
  SKATES = 0.08, // m: the soles are so much higher on wheels
  LIES = {
    hips: 0.1,
    chest: 0.1,
    head: 0.1,
    lUpperArm: 0.05,
    rUpperArm: 0.05,
    lForeArm: 0.04,
    rForeArm: 0.04,
    lHand: 0.02,
    rHand: 0.02,
    lShin: 0.05,
    rShin: 0.05,
    lFoot: 0.06,
    rFoot: 0.06,
  }, // what he can lie or stand on, and the skin round it (m)
  HEAVY = [2.2, 2, 1.3, 0.7, 0.7, 0.9, 0.9, 1, 1, 0.7, 0.7],
  SUM = HEAVY.reduce((a, b) => a + b);

let shared = null;
export const ready = () => openFreeBook(); // fetched ahead, while he is still only skating; always the free set, which has every move here
export async function join(P) {
  const dancer = await joinDancer(P, await openFreeBook());
  if (shared?.rig !== P.rig) shared = moves(P.rig, P.clips, dancer.clips);
  return new Slider(P, dancer, shared);
}

// Every movement as a clip of its own, and where eleven points of the body are in it, 30 times a second.
function moves(rig, own, book) {
  const head = rig.b.head * 3,
    S = new Pose(rig),
    G = new Globals(rig);
  const list = LIST.map((m, i) => {
    const set = own.anims.has(m.of) ? own : book,
      n =
        m.T > 100
          ? Math.round((m.id === 'slide' ? 2 : 2.6) * HZ)
          : Math.max(2, Math.floor(m.T * HZ) + (m.round ? 0 : 1)),
      info = book.info[m.of];
    return {
      ...m,
      i,
      n,
      set,
      base: i,
      mirror: false, // sample() below has done that
      adv: m.round ? [0, 0, TAU * (m.turns || 1)] : undefined,
      con: m.con || [[], [], [], []],
      info,
    };
  });
  const clips = {
    sample(i, t, out) {
      const m = list[i];
      m.set.sample(m.of, m.at(t), out, !!m.mirrored);
      if (!m.spin) return out;
      // the same, going round on the head
      rig.fk(out, G);
      const a = (t / m.T) * TAU * m.turns,
        x = out.p[0] - G.p[head],
        z = out.p[2] - G.p[head + 2];
      out.p[0] = x * cos(a) + z * sin(a);
      out.p[2] = z * cos(a) - x * sin(a);
      qaxis(Q, 0, 0, 1, 0, a);
      qmul(out.r, 4, Q, 0, out.r, 4);
      return out;
    },
  };
  for (const [i, m] of list.entries()) {
    m.mirrored = !!LIST[i].mirror;
    m.at3 = new Float64Array(m.n * POINTS.length * 3);
    m.face = new Float64Array(m.n); // how much the chest looks up (1) or into the floor (-1)
    for (let k = 0; k < m.n; k++) {
      clips.sample(i, k / HZ, S);
      rig.fk(S, G);
      points(rig, G, m.at3, k * POINTS.length * 3);
      V[0] = V[1] = 0;
      V[2] = 1;
      qrot(V, 0, G.q, rig.b.chest * 4, V, 0);
      m.face[k] = V[1];
    }
  }
  return { rig, list, clips };
}
function points(rig, G, out, o) {
  for (const [k, n] of POINTS.entries()) {
    const j = (n === 'hips' ? 1 : rig.b[n]) * 3;
    for (let a = 0; a < 3; a++) out[o + k * 3 + a] = G.p[j + a];
  }
}

const NP = POINTS.length,
  A = new Float64Array(NP * 3),
  A1 = new Float64Array(NP * 3),
  OFF = new Float64Array(NP * 3),
  SHOWN = new Float64Array(NP * 3);
const row = (m, t) =>
  min(
    m.n - 1,
    Math.floor(m.T > 100 ? (t * HZ) % m.n : m.round ? (((t % m.T) + m.T) % m.T) * HZ : clamp(t * HZ, 0, m.n - 1)),
  );
// where a movement has the points at time t, on a stage
function place(m, t, s, out) {
  const o = row(m, t) * NP * 3,
    si = sin(s.yaw),
    co = cos(s.yaw);
  for (let k = 0; k < NP * 3; k += 3) {
    const x = m.at3[o + k],
      z = m.at3[o + k + 2];
    out[k] = s.x + x * co + z * si;
    out[k + 1] = m.at3[o + k + 1];
    out[k + 2] = s.z + z * co - x * si;
  }
  return out;
}
// How far the body is from moment j of movement m (m, root of the mean square), with where both are going (DT later), when the new stage is laid
// as well as it can be; ahead: that stage has its yaw given.
const DT = 3; // ticks of the table: 0.1 s
function compare(m, j, yaw, out) {
  const o = j * NP * 3,
    j1 = m.round ? (j + DT) % m.n : min(m.n - 1, j + DT),
    o1 = j1 * NP * 3,
    B = m.at3;
  let ax = 0,
    az = 0,
    bx = 0,
    bz = 0;
  for (let k = 0; k < NP; k++) {
    const w = HEAVY[k] / SUM,
      i = k * 3;
    ax += w * A[i];
    az += w * A[i + 2];
    bx += w * B[o + i];
    bz += w * B[o + i + 2];
  }
  if (yaw === null) {
    let re = 0,
      im = 0;
    for (let k = 0; k < NP; k++) {
      const w = HEAVY[k],
        i = k * 3,
        x = A[i] - ax,
        z = A[i + 2] - az,
        u = B[o + i] - bx,
        v = B[o + i + 2] - bz;
      re += w * (x * u + z * v);
      im += w * (x * v - z * u);
    }
    yaw = Math.atan2(im, re);
  }
  const s = sin(yaw),
    c = cos(yaw);
  let e = 0;
  for (let k = 0; k < NP; k++) {
    const i = k * 3,
      w = HEAVY[k] / SUM,
      u = B[o + i] - bx,
      v = B[o + i + 2] - bz,
      dx = A[i] - ax - (u * c + v * s),
      dy = A[i + 1] - B[o + i + 1],
      dz = A[i + 2] - az - (v * c - u * s);
    e += w * (dx * dx + dy * dy + dz * dz);
    const u1 = B[o1 + i] - B[o + i],
      v1 = B[o1 + i + 2] - B[o + i + 2],
      ex = A1[i] - A[i] - (u1 * c + v1 * s),
      ey = A1[i + 1] - A[i + 1] - (B[o1 + i + 1] - B[o + i + 1]),
      ez = A1[i + 2] - A[i + 2] - (v1 * c - u1 * s);
    e += 0.35 * w * (ex * ex + ey * ey + ez * ez);
  }
  if (out) {
    out.yaw = yaw;
    out.x = ax - (bx * c + bz * s);
    out.z = az - (bz * c - bx * s);
  }
  return Math.sqrt(e);
}

export class Slider {
  constructor(P, dancer, { rig, list, clips }) {
    this.rig = rig;
    this.list = list;
    dancer.book = { clips: list, private: false };
    dancer.clips = clips;
    this.dancer = dancer;
    // the one the Dancer works on: this body, in the axes of the travelling floor
    this.P = {
      rig,
      out: new Pose(rig),
      before: new Pose(rig),
      G: new Globals(rig),
      A: { p: new Float64Array(3), v: new Float64Array(3) },
      base: {},
      drop: {},
      lean: {},
      bank: {},
      feet: { free() {} },
      footW: [0, 0],
      key: null,
      reset() {},
      update() {},
    };
    this.b = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, brk: null, state: 'break' };
    this.mid = [0, 0, 0, 0]; // x z and their speeds: what lies over body.pos
    this.floor = new Float64Array(4);
    this.n = 0;
    this.due = null; // the better moment he waits for
    this.down = { x: 0, v: 0 }; // how much he is let down, where the way between two movements leads over the floor
  }
  // what he is to do: which movements will do
  goal(T) {
    if (T.rise != null) return 'up';
    return ['slide', 'windmill', 'backspin', 'headspin', T.again % 2 ? 'onehand' : 'baby'][T.slot] || 'slide';
  }
  over(D, i, t, stage, T) {
    const from = { clip: D.clip, t: D.t, stage: D.stage };
    D.clip = i;
    D.t = t;
    D.stage = stage;
    D.rate = 1;
    D.jump = { n: ++this.n, T, since: 0, from };
  }
  // the first tick: the Dancer begins from a pose that stands still; hands and feet go on with the speed they had, and come over softly
  carry(P, dt) {
    const { rig } = this,
      G0 = rig.fk(P.before, (this.G0 ||= new Globals(rig))),
      at = (G, m, o) => {
        const c = m.hand ? rig.b.chest : 1;
        for (let j = 0; j < 3; j++) V[j] = G.p[m.end * 3 + j] - G.p[c * 3 + j];
        qrotInv(o, 0, G.q, c * 4, V, 0);
        return o;
      };
    for (const m of this.dancer.limbs) {
      const a = at(G0, m, new Float64Array(3)),
        b = at(P.G, m, new Float64Array(3)),
        v = [0, 1, 2].map((j) => (b[j] - a[j]) / dt),
        l = hypot(...v),
        k = l > 4 ? 4 / l : 1;
      for (let j = 0; j < 3; j++) m.ease.v[j] = v[j] * k;
    }
  }
  // from a run or off his skates: which moment of the way down, and to which side, is nearest to how he stands and where his legs are going.
  // id: out of a dive he is on his back already: then the moment of the slide, or of the move asked for, that is nearest to him
  begin(P, id = 'down') {
    const { rig, P: L } = this;
    points(rig, rig.fk(L.out, L.G), A, 0);
    points(rig, P.G, SHOWN, 0);
    points(rig, rig.fk(P.before, (this.G0 ||= new Globals(rig))), A1, 0);
    for (let k = 0; k < NP * 3; k += 3) {
      for (let j = 0; j < 3; j++) V[j] = (SHOWN[k + j] - SHOWN[j] - (A1[k + j] - A1[j])) * 60 * 0.06; // a little ahead: legs swing back again
      qrotInv(V, 0, this.floor, 0, V, 0);
      for (let j = 0; j < 3; j++) A1[k + j] = A[k + j] + V[j];
    }
    // the leg that is ahead is the one he puts out: the right one, or the left one in the mirror
    const ahead = A[6 * 3 + 2] - A[5 * 3 + 2];
    let best = null;
    const down = id === 'down';
    for (const m of this.list)
      if (m.id === id)
        for (let j = 0, n = down ? 7 : id === 'slide' ? min(m.n, HZ) : m.n; j < n; j++) {
          const cost =
            compare(m, j, m.ahead ? 0 : null, null) +
            (down ? j * 0.015 + 0.6 * max(0, m.mirrored ? ahead : -ahead) : 0);
          if (!best || cost < best.cost) best = { i: m.i, j, cost };
        }
    best.t = best.j / HZ;
    best.stage = { x: 0, z: 0, yaw: 0 };
    compare(this.list[best.i], best.j, this.list[best.i].ahead ? 0 : null, best.stage);
    return best;
  }
  // the points as they are w seconds from now: the movement he is in, and what the last fade still keeps him from it
  ahead(D, w) {
    const c = this.list[D.clip],
      t = D.t + w * D.rate,
      k = Math.exp(-7 * w);
    place(c, t, D.stage, A);
    place(c, c.round || t + DT / HZ < c.T ? t + (DT / HZ) * D.rate : t, D.stage, A1);
    for (let j = 0; j < NP * 3; j++) {
      A[j] += OFF[j] * k;
      A1[j] += OFF[j] * k;
    }
    return c.face[row(c, t)];
  }
  // the best moment to go over to `id`, at most `wait` from now: → { wait, i: which clip, t, stage, cost }
  find(D, id, wait, turned) {
    const c = this.list[D.clip];
    let best = null;
    points(this.rig, this.P.G, SHOWN, 0);
    place(c, D.t, D.stage, A);
    const fading = D.jump.since < D.jump.T;
    for (let j = 0; j < NP * 3; j++) OFF[j] = fading ? SHOWN[j] - A[j] : 0;
    for (let w = 0; w <= wait + 1e-6; w += 1 / HZ) {
      if (w && !c.round && D.t + w * D.rate > c.T) break;
      const face = this.ahead(D, w);
      for (const m of this.list) {
        if (m.id !== id) continue;
        const last = id === 'up' ? 4 : id === 'down' ? 14 : m.n - 1,
          belly = m.ahead ? 0.3 * clamp(0.2 - face, 0, 1) : 0; // sitting up from his belly he would have to roll over in the air
        for (let j = 0; j <= last; j++) {
          const cost = compare(m, j, m.ahead ? -turned : null, null) + w * 0.4 + belly;
          if (!best || cost < best.cost - 1e-9) best = { wait: w, i: m.i, j, cost };
        }
      }
    }
    if (best && best.wait < 1e-6) {
      this.ahead(D, 0);
      best.stage = { x: 0, z: 0, yaw: 0 };
      compare(this.list[best.i], best.j, this.list[best.i].ahead ? -turned : null, best.stage);
      best.t = best.j / HZ;
    }
    return best;
  }

  update(P, b, { dt = 1 / 60, snap = false } = {}) {
    const { rig, P: L, b: B } = this,
      T = b.trick?.kind === 'bdslide' ? b.trick : this.guess(P, b),
      fresh = snap || P.key !== 'bdslide',
      F = this.floor,
      mid = this.mid;
    // ---- the piece of slope he is on
    const l = hypot(T.gx, 1, T.gz),
      way = T.way ?? b.yaw;
    if (fresh) this.turned = 0;
    qbetween(F, 0, 0, 1, 0, -T.gx / l, 1 / l, -T.gz / l);
    const want = this.goal(T);
    let D = B.brk;
    const cur = D && !fresh ? this.list[D.clip] : null;
    // a freeze is carried round slowly; what faces ahead is laid against that when it comes
    this.spin = fresh
      ? 0
      : this.spin + ((cur?.id === 'baby' || cur?.id === 'onehand' ? 0.45 : 0) - this.spin) * min(1, 3 * dt);
    if (!cur?.ahead) this.turned += this.spin * dt;
    qaxis(R, 0, 0, 1, 0, way + this.turned);
    qmul(F, 0, F, 0, R, 0);

    if (fresh) {
      // ---- down to the floor: from what was shown last, as it moved
      const O = P.out,
        w = P.was,
        v = L.A.v;
      L.out.copy(O);
      const last = w && !snap ? w : b.pos; // where the body was when that was shown
      for (let j = 0; j < 3; j++) V[j] = O.p[j] - [last.x, last.y, last.z][j];
      qrotInv(V, 0, F, 0, V, 0);
      L.out.p.set(V);
      const inv = [-F[0], -F[1], -F[2], F[3]];
      qmul(L.out.r, 4, inv, 0, O.r, 4);
      const go = w && !snap ? [b.pos.x - w.x, b.pos.y - w.y, b.pos.z - w.z].map((x) => x / dt) : [0, 0, 0];
      for (let j = 0; j < 3; j++) V[j] = snap ? 0 : (O.p[j] - P.before.p[j]) / dt - go[j];
      const a = hypot(V[0], V[1], V[2]);
      if (a > 4) for (let j = 0; j < 3; j++) V[j] *= 4 / a;
      qrotInv(V, 0, F, 0, V, 0);
      v.set(V);
      L.A.p.set(L.out.p);
      L.key = null;
      mid[0] = L.out.p[0];
      mid[1] = L.out.p[2];
      mid[2] = v[0];
      mid[3] = v[2];
      const lying = P.key === 'slide' && P.slid > 0.3, // he slides already, as under a branch
        dive = !snap && !!T.dive && P.key !== 'slide', // down from a dive: on his back already, straight into it
        q = snap
          ? { i: this.list.findIndex((m) => m.id === (want === 'up' ? 'slide' : want)), t: 0 }
          : dive
            ? this.begin(P, want === 'up' ? 'slide' : want)
            : lying
              ? { i: 0, t: min(0.79, 0.14 + (P.slid || 0) * 1.35) }
              : this.begin(P);
      D = B.brk = {
        clip: q.i,
        t: q.t,
        rate: 1,
        stage: q.stage || { x: 0, z: 0, yaw: 0 },
        jump: { n: ++this.n, T: snap ? 0 : lying ? 0.14 : dive ? 0.26 : 0.3, since: 0 },
        floor: { x: 0, y: 0, z: 0, gx: 0, gz: 0 },
        was: null,
        over: 1,
      };
    } else {
      D.jump.since += dt;
      const c = cur;
      let rate = 1;
      if (c.round) rate = 1 + 0.12 * min(1, (T.speed || 0) / 15) + (T.again ? 0.14 * min(3, T.again) : 0);
      if (c.id === 'down' && want !== 'slide') rate = 1.15;
      if (c.id === 'up' && T.rise != null) rate = clamp((0.43 - D.t) / max(dt, (1 - T.rise) * riseTime(T)), 0.3, 1.9); // on his feet when the rules say so
      D.rate += (rate - D.rate) * min(1, 10 * dt);
      D.t += dt * D.rate;
      if (c.round && D.t >= c.T) D.t -= c.T; // a whole number of turns: the stage stands as it stood
      // ---- over to what is asked for
      const at = this.list[D.clip],
        down = at.id === 'down';
      const free = D.jump.since >= D.jump.T * 0.55 && (!down || D.t >= SEATED || want === 'up');
      if (this.due && (this.due.want !== want || this.due.n !== D.jump.n)) this.due = null;
      if (at.id !== want && !(down && want === 'slide') && free && !(this.due && (this.due.t -= dt) > 0)) {
        const by = HIGH.has(at.id) && (want === 'up' || want === 'slide') ? 'baby' : want,
          left = T.rise == null ? 9 : (1 - T.rise) * riseTime(T), // s until he has to stand
          q = this.find(D, by, this.due ? 0 : by !== want ? 0.1 : clamp(left - 0.42, 0, WAIT), this.turned);
        if (q.stage) {
          this.due = null;
          this.over(D, q.i, q.t, q.stage, clamp(0.3 + 0.42 * q.cost, 0.32, want === 'up' ? 0.42 : 0.66));
        } else this.due = { want, n: D.jump.n, t: q.wait };
      } else if (down && D.t >= 0.8) this.over(D, at.i + 1, 0, { ...D.stage }, 0.15); // the slide on the same side
    }
    // ---- the Dancer, on his level floor
    this.dancer.shoe = b.skate || T.skates ? SKATES : 0;
    this.dancer.update(L, B, { dt, snap });
    if (fresh && !snap) this.carry(P, dt);
    const O = L.out;
    let low = 9;
    for (const n in LIES)
      low = min(
        low,
        L.G.p[(n === 'hips' ? 1 : rig.b[n]) * 3 + 1] - LIES[n] - (n.endsWith('Foot') ? this.dancer.shoe : 0),
      );
    if (fresh) this.down.x = this.down.v = 0;
    else {
      const m = this.list[D.clip].id,
        to = m === 'down' || (m === 'up' && D.t > 0.26) ? 0 : clamp(low - 0.05, 0, 0.4);
      follow(this.down, to, to < this.down.x ? 34 : 16, dt);
      this.down.x = min(this.down.x, max(0, low - 0.01));
    }

    // ---- and out into the world
    const k = 5.5,
      e = Math.exp(-k * dt);
    for (const j of [0, 1]) {
      const to = O.p[j * 2];
      if (snap) {
        mid[j] = to;
        mid[j + 2] = 0;
        continue;
      }
      const x = mid[j] - to,
        c = mid[j + 2] + k * x;
      mid[j] = to + (x + c * dt) * e;
      mid[j + 2] = (mid[j + 2] - k * c * dt) * e;
    }
    const old = P.before;
    P.before = P.out;
    P.out = old;
    old.copy(O);
    qmul(old.r, 4, F, 0, O.r, 4);
    // on the first ticks he is still where he was; then his hips go over to the middle
    V[0] = O.p[0] - mid[0] * (this.come = fresh ? (snap ? 1 : 0) : min(1, this.come + dt / 0.5));
    V[1] = O.p[1] - this.down.x;
    V[2] = O.p[2] - mid[1] * this.come;
    qrot(V, 0, F, 0, V, 0);
    old.p[0] = b.pos.x + V[0];
    old.p[1] = b.pos.y + V[1];
    old.p[2] = b.pos.z + V[2];
    const G = rig.fk(old, P.G);
    if (snap) P.before.copy(old);

    // ---- for whoever takes over: he goes on from here
    for (let j = 0; j < 3; j++) {
      P.A.v[j] = snap ? 0 : (old.p[j] - P.before.p[j]) / dt;
      P.A.p[j] = old.p[j];
    }
    P.key = 'bdslide';
    P.grounded = false;
    P.base.x = b.pos.y;
    P.base.v = 0;
    P.drop.x = P.drop.v = 0;
    P.lean.x = P.lean.v = P.bank.x = P.bank.v = 0;
    P.b = b;
    P.dt = dt;
    P.still = 0;
    P.going = true;
    P.ref = b.pos.y;
    for (const i of [0, 1]) {
      const a = rig.b[i ? 'rFoot' : 'lFoot'];
      P.feet.free(i, G.p.subarray(a * 3, a * 3 + 3), G.q.subarray(a * 4, a * 4 + 4), snap ? 0 : dt);
      P.footW[i] = 0;
    }
    P.was = { x: b.pos.x, z: b.pos.z, y: b.pos.y, vx: b.vel.x, vz: b.vel.z, vy: b.vel.y, state: 'bdslide' };
    return P;
  }
  // a run that is played back, or another player with an older page: nobody tells what he does, only where he is
  guess(P, b) {
    const e = 0.45,
      h = (x, z) => P.groundAt(b.pos.x + x, b.pos.z + z),
      g = (this.known ||= { kind: 'bdslide', slot: 0, again: 0, gx: 0, gz: 0, rise: null });
    P.ref = b.pos.y;
    g.gx += (clamp((h(e, 0) - h(-e, 0)) / (2 * e), -1.3, 1.3) - g.gx) * 0.2;
    g.gz += (clamp((h(0, e) - h(0, -e)) / (2 * e), -1.3, 1.3) - g.gz) * 0.2;
    g.way = b.yaw;
    g.speed = hypot(b.vel.x, b.vel.z);
    return g;
  }
}
