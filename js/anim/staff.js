// The staff in his hands: where the staff is at every tick, and both hands on it. Also his body while it is on the planted staff
// (state 'staff' of js/move/staff.js). Arithmetic on the Performer's flat arrays (js/anim/performer.js); no three.js, runs in node.
//
//   import { holdStaff, staffPose } from './staff.js';
//   A.prop = holdStaff;            the Performer calls A.prop(A, body, dt, snap) at the end of every tick (after its hands)
//   LATER.staff → staffPose        the source of the pose while body.state is 'staff' (performer.js asks for it)
// In: body.bo of js/move/staff.js (spin, move, tip, pitch, pike, back), the Performer A (rig, clips, out, G, world).
// Out: A.staff = { c: [x, y, z], d: [x, y, z], on: 'hands' | 'back' }: the middle of the staff and the way it points (unit,
//   from its foot to its head), world space, at this tick; A.staffWas the same at the tick before (js/anim/staff-look.js draws
//   between them). Both hands are on it whenever it is not on his back: the palms on its line, the fingers round it.
// Units: metres, radians, Y up; in the frame of his chest x is to his left, y up, z ahead.
// It does not: decide anything (js/move/staff.js does), or draw (js/anim/staff-look.js).
import { reach, setWorld, refresh, turn } from './ik.js';
import { qaxis, qmul, qrot, qrotInv, qnorm, qlerp, clamp } from './quat.js';
import { Grip } from './hands.js';

// ---------------------------------------------------------------- the numbers one would want to change
export const LOOK = {
  length: 1.9, // m, as js/move/staff.js STAFF.length
  apart: 0.4, // m between the hands when he carries it
  spinApart: 0.3, // m between the hands while it spins
  rod: 0.026, // m from the palm to the middle of the staff
  follow: 32, // 1/s: how quickly the staff goes where it is to be (a new way of holding it is never a jump)
  arm: 0.58, // m from the shoulder to the palm at most, a little short of straight
  clear: 0.05, // m the staff keeps from a trunk, a wall or a rock when he carries it (it tilts up, or slides in his hands)
};
// he carries it across him: the head of it up by his right shoulder, its foot down by his left hip (chest frame)
const CARRY = { c: [0.02, -0.2, 0.36], d: [-0.5, 0.84, 0.2], g: 0.06 }, // g: where the middle of the hands is on it (m from its middle)
  BACK = { c: [0, -0.06, -0.19], d: [-0.5, 0.86, -0.05] }, // on his back, slung
  TIP_HANDS = [-0.12, -0.24, 0.3]; // planted: the middle of his hands on it, from between his shoulders (a little to his right)

const { sin, cos, sqrt, PI } = Math;
const TAU = 2 * PI,
  Q = new Float64Array(4),
  Q2 = new Float64Array(4),
  F = new Float64Array(4),
  V = new Float64Array(3),
  C = new Float64Array(3),
  D = new Float64Array(3),
  X = new Float64Array(3),
  Y = new Float64Array(3),
  Z = new Float64Array(3);
const smooth = (u) => {
  const x = clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
};
const norm = (v) => {
  const l = sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
  v[0] /= l;
  v[1] /= l;
  v[2] /= l;
  return v;
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function cross(o, a, b) {
  const x = a[1] * b[2] - a[2] * b[1],
    y = a[2] * b[0] - a[0] * b[2],
    z = a[0] * b[1] - a[1] * b[0];
  o[0] = x;
  o[1] = y;
  o[2] = z;
  return o;
}
// the turn whose axes are the columns x, y, z (unit, at right angles)
function fromBasis(o, x, y, z) {
  const m00 = x[0],
    m11 = y[1],
    m22 = z[2],
    t = m00 + m11 + m22;
  if (t > 0) {
    const s = 0.5 / sqrt(t + 1);
    o[3] = 0.25 / s;
    o[0] = (y[2] - z[1]) * s;
    o[1] = (z[0] - x[2]) * s;
    o[2] = (x[1] - y[0]) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * sqrt(1 + m00 - m11 - m22);
    o[3] = (y[2] - z[1]) / s;
    o[0] = 0.25 * s;
    o[1] = (y[0] + x[1]) / s;
    o[2] = (z[0] + x[2]) / s;
  } else if (m11 > m22) {
    const s = 2 * sqrt(1 + m11 - m00 - m22);
    o[3] = (z[0] - x[2]) / s;
    o[0] = (y[0] + x[1]) / s;
    o[1] = 0.25 * s;
    o[2] = (z[1] + y[2]) / s;
  } else {
    const s = 2 * sqrt(1 + m22 - m00 - m11);
    o[3] = (x[1] - y[0]) / s;
    o[0] = (z[0] + x[2]) / s;
    o[1] = (z[1] + y[2]) / s;
    o[2] = 0.25 * s;
  }
  return qnorm(o, 0);
}

// ---------------------------------------------------------------- what the rig is like at rest, once per rig
const REST = new WeakMap();
function restOf(rig) {
  if (REST.has(rig)) return REST.get(rig);
  const q = new Float64Array(rig.n * 4),
    p = new Float64Array(rig.n * 3);
  rig.fk({ r: rig.restR, p: rig.restT.subarray(3, 6) }, { q, p });
  const inv = (i) => Float64Array.of(-q[i * 4], -q[i * 4 + 1], -q[i * 4 + 2], q[i * 4 + 3]);
  const side = (s) => ({
    s,
    sd: s === 'l' ? 1 : -1,
    arm: rig.arms[s],
    clav: rig.b[s + 'Clavicle'],
    hand: rig.b[s + 'Hand'],
    fingers: rig.fingers
      .filter((i) => rig.names[i].endsWith('_' + s))
      .map((i) => {
        const [f, n] = rig.names[i].split('_');
        return { i, f: 'imrpt'.indexOf(f === 'pinky' ? 'p' : f[0]), j: +n - 1 };
      }),
  });
  const R = { chestInv: inv(rig.b.chest), hipsInv: inv(rig.b.hips), sides: [side('r'), side('l')] };
  REST.set(rig, R);
  return R;
}
// a direction or point of the chest frame into the world: F = the chest's turn now, times its turn at rest undone
function chestFrame(A) {
  const R = restOf(A.rig);
  qmul(F, 0, A.G.q, A.rig.b.chest * 4, R.chestInv, 0);
  return F;
}
function toWorld(o, v, at = null) {
  qrot(o, 0, F, 0, v, 0);
  if (at) {
    o[0] += at[0];
    o[1] += at[1];
    o[2] += at[2];
  }
  return o;
}

// ---------------------------------------------------------------- the staff, where it is to be now
// → C (middle), D (unit, foot to head), g (where the middle of the hands is on it, m from its middle), apart (m), how ('hands' | 'back' | 'tip')
const WANT = { g: 0, apart: 0.4, how: 'hands' };
function want(A, b, o) {
  const rig = A.rig,
    G = A.G,
    k = rig.b.chest * 3,
    chest = [G.p[k], G.p[k + 1], G.p[k + 2]];
  chestFrame(A);
  WANT.g = CARRY.g;
  WANT.apart = LOOK.apart;
  WANT.how = 'hands';
  if (o.back) {
    toWorld(C, BACK.c, chest);
    norm(toWorld(D, BACK.d));
    WANT.how = 'back';
    return WANT;
  }
  if (o.tip) {
    // its foot where the rules planted it, its line through a point ahead of and under his shoulders: the hands there, on it
    const l = rig.b.lUpperArm * 3,
      r = rig.b.rUpperArm * 3,
      T = [o.tip.x, o.tip.y, o.tip.z];
    toWorld(X, TIP_HANDS);
    for (let j = 0; j < 3; j++) V[j] = (G.p[l + j] + G.p[r + j]) / 2 + X[j] - T[j];
    const far = sqrt(dot(V, V)),
      half = LOOK.length / 2;
    D.set(norm(V));
    for (let j = 0; j < 3; j++) C[j] = T[j] + D[j] * half;
    WANT.g = clamp(far, 0.5, LOOK.length - 0.25) - half;
    WANT.apart = 0.34;
    WANT.how = 'tip';
    return WANT;
  }
  const S = o.spin;
  if (S) {
    const u = clamp(S.t / S.T, 0, 1),
      s = TAU * smooth(u),
      w = sin(PI * u); // into the spin and out of it from the carry
    WANT.apart = LOOK.spinApart + (LOOK.apart - LOOK.spinApart) * (1 - w);
    WANT.g = CARRY.g * (1 - w);
    if (S.id === 'fig8') {
      // two turns in front of him, the first on his left, the second on his right: a figure eight
      const side = 0.28 * sin(s),
        a = 2 * s,
        tilt = 0.5 * sin(s);
      X[0] = side;
      X[1] = -0.12;
      X[2] = 0.42;
      Y[0] = sin(tilt) * cos(a);
      Y[1] = cos(a);
      Y[2] = sin(a);
      blendCarry(X, Y, w, chest);
    } else if (S.id === 'heli') {
      // over his head, level, round and round
      X[0] = 0;
      X[1] = 0.55 * w - 0.2 * (1 - w);
      X[2] = 0.32; // ahead of his head: the hands never come straight over a shoulder, where an arm folds
      Y[0] = sin(2 * s);
      Y[1] = 0.06;
      Y[2] = cos(2 * s);
      blendCarry(X, Y, w, chest);
      WANT.apart = 0.2 + (LOOK.apart - 0.2) * (1 - w);
    } else if (S.id === 'back') {
      // round him at his waist, level, behind his back and out the other side
      const a = s;
      X[0] = 0.36 * sin(a);
      X[1] = -0.3;
      X[2] = 0.36 * cos(a);
      Y[0] = cos(a);
      Y[1] = 0.2 * sin(2 * a);
      Y[2] = -sin(a);
      blendCarry(X, Y, w, chest);
      WANT.apart = 0.26 + (LOOK.apart - 0.26) * (1 - w);
    } else {
      // the low sweep: its head in both hands at his waist, its foot along the ground round him (he turns with it)
      X[0] = -0.07; // its middle; the hands are 0.62 m up it from there, at his waist
      X[1] = -0.64;
      X[2] = 1.02;
      Y[0] = 0.12;
      Y[1] = 0.42;
      Y[2] = -1;
      blendCarry(X, Y, w, chest);
      WANT.g = 0.62 * w + CARRY.g * (1 - w);
    }
    return WANT;
  }
  // carried: a little swing with his stride, more when he runs
  const sp = A.sp || 0,
    ph = b.ph || 0,
    sw = clamp(sp / 5, 0, 1);
  X[0] = CARRY.c[0] + 0.04 * sw * sin(ph);
  X[1] = CARRY.c[1] - 0.03 * sw + 0.015 * sw * cos(2 * ph);
  X[2] = CARRY.c[2] + 0.04 * sw;
  Y[0] = CARRY.d[0] + 0.12 * sw * sin(ph);
  Y[1] = CARRY.d[1] - 0.3 * sw;
  Y[2] = CARRY.d[2] + 0.45 * sw;
  toWorld(C, X, chest);
  norm(toWorld(D, norm(Y)));
  return WANT;
}
// a spin's place X and way Y (chest frame), mixed with the carry by w (0 = the carry), into C and D (world)
function blendCarry(X, Y, w, chest) {
  norm(Y);
  for (let j = 0; j < 3; j++) {
    X[j] = CARRY.c[j] + (X[j] - CARRY.c[j]) * w;
    Y[j] = CARRY.d[j] + (Y[j] - CARRY.d[j]) * w;
  }
  toWorld(C, X, chest);
  norm(toWorld(D, norm(Y)));
}
// carried, it keeps out of trunks, walls and rocks: tilted up, then slid in his hands away from what it would go into
function keepOut(A, c, d) {
  if (!A.world) return;
  const hits = (cx, cy, cz, dx, dy, dz) => {
    for (let s = -0.95; s <= 0.951; s += 0.19) {
      const x = cx + dx * s,
        y = cy + dy * s,
        z = cz + dz * s;
      if (A.inside(x, y, z) || A.inside(x + LOOK.clear, y, z) || A.inside(x, y, z + LOOK.clear)) return s;
    }
    return null;
  };
  let s = hits(c[0], c[1], c[2], d[0], d[1], d[2]);
  if (s == null) return;
  // up toward standing straight, a step at a time, round its middle
  for (const a of [0.3, 0.6, 0.9, 1.2]) {
    const ux = d[0] * (1 - a / 1.2),
      uy = d[1] + (1 - d[1]) * (a / 1.2),
      uz = d[2] * (1 - a / 1.2),
      l = sqrt(ux * ux + uy * uy + uz * uz),
      h = hits(c[0], c[1], c[2], ux / l, uy / l, uz / l);
    if (h == null) {
      d[0] = ux / l;
      d[1] = uy / l;
      d[2] = uz / l;
      return;
    }
    s = h;
  }
  // still in it: the end that is in it comes back through his hands
  const back = -Math.sign(s) * 0.5;
  for (let j = 0; j < 3; j++) c[j] += d[j] * back;
}

// an end that would go into the ground slides up through his hands: c moves along d, g (the hands on it) the other way, so they stay
function aboveGround(A, c, d, S, clear) {
  if (!A.world) return;
  const half = LOOK.length / 2;
  for (const e of [-1, 1]) {
    const k = d[1] * e; // how fast this end rises as the staff slides toward it
    if (k > -0.1) continue;
    const x = c[0] + d[0] * half * e,
      y = c[1] + d[1] * half * e,
      z = c[2] + d[2] * half * e,
      under = A.groundAt(x, z) + clear - y;
    if (under <= 0) continue;
    const s = Math.min(0.6, under / -k) * -e; // along d: away from the ground
    for (let j = 0; j < 3; j++) c[j] += d[j] * s;
    S.g -= s;
  }
}
// ---------------------------------------------------------------- a hand on the staff
// the hand's turn: fingers on along the forearm, the knuckles along the staff, the palm to it; then the wrist where that puts the palm on it
function handOn(A, sd, at, d, flip) {
  const rig = A.rig,
    O = A.out,
    G = A.G,
    { arm, hand, clav, s } = sd;
  refresh(rig, O, G, [clav, ...arm]);
  const elbow = arm[1] * 3,
    wr = arm[2] * 3;
  for (let pass = 0; pass < 2; pass++) {
    // the fingers go on the way from the shoulder to the staff (after the first pass: along the forearm, half of it), not
    // the way the arm of the pose underneath happened to point: that would swing the wrist about from tick to tick
    const sh = arm[0] * 3;
    for (let j = 0; j < 3; j++) Y[j] = at[j] - G.p[sh + j];
    norm(Y);
    if (pass) {
      for (let j = 0; j < 3; j++) X[j] = G.p[wr + j] - G.p[elbow + j];
      norm(X);
      for (let j = 0; j < 3; j++) Y[j] += X[j];
      norm(Y);
    }
    // the knuckles along the staff, the thumb toward the head of it (or its foot: flip), square to the fingers
    for (let j = 0; j < 3; j++) Z[j] = d[j] * flip;
    const k = dot(Y, Z);
    for (let j = 0; j < 3; j++) Y[j] -= Z[j] * k;
    if (dot(Y, Y) < 1e-4) {
      Y[0] = -Z[1];
      Y[1] = Z[0];
      Y[2] = 0;
    }
    norm(Y);
    cross(X, Y, Z);
    fromBasis(Q, X, Y, Z);
    // the palm: rig.palm in the hand, then the staff beside it on the side the palm faces (left hand +X, right hand -X)
    qrot(V, 0, Q, 0, rig.palm, 0);
    const n = s === 'l' ? 1 : -1;
    const tx = at[0] - V[0] - X[0] * n * LOOK.rod,
      ty = at[1] - V[1] - X[1] * n * LOOK.rod,
      tz = at[2] - V[2] - X[2] * n * LOOK.rod;
    // the elbow down and out; with the hand over his head, out to his side
    const high = clamp((ty - G.p[arm[0] * 3 + 1]) / 0.35, 0, 1);
    toWorld(V, [(0.6 + 0.6 * high) * (s === 'l' ? 1 : -1), -1 + 1.2 * high, -0.2]);
    reach(rig, O, G, arm, tx, ty, tz, { pole: [V[0], V[1], V[2], 1], firm: true });
    if (pass === 1) setWorld(rig, O, G, hand, Q);
  }
}
// the fingers closed round it (js/anim/hands.js 'rope'), or let go
function fingers(A, sd, on, dt) {
  const K = (A.staffGrip ||= {}),
    g = (K[sd.s] ||= new Grip());
  g.step(on ? 'rope' : null, dt);
  if (g.w <= 0) return;
  const O = A.out,
    rig = A.rig;
  for (const f of sd.fingers) {
    g.turn(Q2, f.f, f.j, 0.35, 0, sd.sd);
    const k = f.i * 4;
    qmul(Q, 0, rig.restR, k, Q2, 0);
    qlerp(O.r, k, O.r, k, Q, 0, g.w);
  }
}

// ---------------------------------------------------------------- once a tick: the staff, and the hands on it
export function holdStaff(A, b, dt = 1 / 60, snap = false) {
  const o = b.bo;
  if (!o) return;
  const rig = A.rig,
    O = A.out,
    G = A.G;
  if (o.spin?.id === 'sweep') sweepBody(A, o.spin);
  stance(A, b, o, dt);
  rig.fk(O, G);
  const W = want(A, b, o),
    on = W.how === 'back' ? 'back' : 'hands';
  if (W.how === 'hands') keepOut(A, C, D);
  // it goes there, in the frame of his chest (so that it turns with him in a flip); a new way of holding it is never a jump.
  // Planted, it comes down onto its tip quickly and then stays on it
  const ck = rig.b.chest * 3,
    L = (A.staffLocal ||= { c: [0, 0, 0], d: [0, 1, 0], g: 0, tipT: 0, fresh: true }); // c: the middle of the hands
  L.tipT = W.how === 'tip' ? L.tipT + dt : 0;
  const k =
    snap || L.fresh
      ? 1
      : W.how === 'tip'
        ? L.tipT > 0.1
          ? 1
          : 1 - Math.exp(-40 * dt)
        : 1 - Math.exp(-LOOK.follow * dt);
  L.fresh = false;
  // what goes there is the middle of the hands and the way the staff points: the hands stay in reach on the way, it turns in them
  for (let j = 0; j < 3; j++) V[j] = C[j] + D[j] * W.g - G.p[ck + j];
  qrotInv(V, 0, F, 0, V, 0);
  qrotInv(D, 0, F, 0, D, 0);
  for (let j = 0; j < 3; j++) {
    L.c[j] += (V[j] - L.c[j]) * k;
    L.d[j] += (D[j] - L.d[j]) * k;
  }
  norm(L.d);
  L.g += (W.g - L.g) * k;
  const was = A.staff,
    now = A.staffWas && A.staffWas !== was ? A.staffWas : { c: [0, 0, 0], d: [0, 1, 0], on, g: 0 };
  for (let j = 0; j < 3; j++) V[j] = L.c[j] - L.d[j] * L.g;
  qrot(now.c, 0, F, 0, V, 0);
  for (let j = 0; j < 3; j++) now.c[j] += G.p[ck + j];
  qrot(now.d, 0, F, 0, L.d, 0);
  now.on = on;
  now.g = L.g;
  aboveGround(A, now.c, now.d, now, W.how === 'tip' ? 0 : LOOK.clear); // planted, its foot is on the ground and no deeper
  A.staffWas = was && !snap ? was : { c: [...now.c], d: [...now.d], on, g: now.g };
  A.staff = now;
  // the hands: the right one nearer its head, the left nearer its foot
  const R = restOf(rig);
  if (on === 'hands') {
    const half = W.apart / 2;
    for (const sd of R.sides) {
      const s = reachable(A, sd, now, now.g + (sd.s === 'r' ? half : -half));
      for (let j = 0; j < 3; j++) V[j] = now.c[j] + now.d[j] * s;
      const at = [V[0], V[1], V[2]];
      handOn(A, sd, at, now.d, 1);
      fingers(A, sd, true, dt);
    }
  } else for (const sd of R.sides) fingers(A, sd, false, dt);
}
// where on the staff (m from its middle) a hand can be: as near the place asked for as its arm reaches, and on the staff
function reachable(A, sd, S, want) {
  const k = sd.arm[0] * 3,
    G = A.G;
  let s0 = 0,
    p2 = 0;
  for (let j = 0; j < 3; j++) s0 += (G.p[k + j] - S.c[j]) * S.d[j];
  for (let j = 0; j < 3; j++) p2 += (G.p[k + j] - S.c[j] - S.d[j] * s0) ** 2;
  const h = Math.sqrt(Math.max(0, LOOK.arm * LOOK.arm - p2)),
    half = LOOK.length / 2 - 0.04;
  return clamp(clamp(want, s0 - h, s0 + h), -half, half);
}
// Standing still with it, his back and head as Mesh2Motion's polearm-idle has them; in the figure-8, the sway of its staff-spin
// (assets/anim/staff-clips.glb, CC0, there once Staff mode fetched it). A spring between them and what the pose had: never a jump
const TRUNK = ['spine', 'spine1', 'chest', 'neck', 'head'];
function stance(A, b, o, dt) {
  const Cl = A.clips,
    K = (A.staffTrunk ||= { idle: { x: 0, v: 0 }, spin: { x: 0, v: 0 }, P: null });
  if (!Cl?.has?.('staff_idle')) return;
  const still = b.state === 'ground' && (A.sp || 0) < 0.3 && !o.spin && !o.back ? 0.8 : 0,
    fig8 = o.spin?.id === 'fig8' ? Math.sin(PI * clamp(o.spin.t / o.spin.T, 0, 1)) * 0.7 : 0,
    e = 1 - Math.exp(-6 * dt);
  K.idle.x += (still - K.idle.x) * e;
  K.spin.x += (fig8 - K.spin.x) * e;
  const rig = A.rig,
    O = A.out,
    P = (K.P ||= { r: new Float64Array(rig.n * 4), p: new Float64Array(3) });
  for (const [name, w, t] of [
    ['staff_idle', K.idle.x, A.t % 2.5],
    ['staff_spin', K.spin.x, (o.spin ? o.spin.t / o.spin.T : 0) * 0.8],
  ]) {
    if (w < 0.01) continue;
    Cl.sample(name, t, P);
    for (const n of TRUNK) {
      const k = rig.b[n] * 4;
      qlerp(O.r, k, O.r, k, P.r, k, w);
    }
  }
}
// the low sweep: bent at the waist, the whole body turned round once
function sweepBody(A, S) {
  const rig = A.rig,
    O = A.out,
    G = A.G,
    u = clamp(S.t / S.T, 0, 1),
    w = sin(PI * u),
    b = A.b;
  rig.fk(O, G);
  const y = b?.yaw || 0;
  qaxis(Q, 0, cos(y), 0, -sin(y), 0.35 * w); // forward, round his left
  turn(rig, O, G, rig.b.spine, Q);
  rig.fk(O, G);
  qaxis(Q, 0, 0, 1, 0, TAU * smooth(u));
  qmul(O.r, 4, Q, 0, O.r, 4);
  qnorm(O.r, 4);
  O.p[1] -= 0.12 * w;
}

// ---------------------------------------------------------------- the body on the planted staff (state 'staff')
// → what Performer.source returns: the pose in the frame of the body (A.S), feet free, its own arms (holdStaff puts them on)
export function staffPose(A, b) {
  const o = b.bo || {},
    m = o.move,
    S = A.S,
    Cl = A.clips,
    rig = A.rig,
    GS = A.GS,
    u = m ? clamp(m.t / m.T, 0, 1) : 0,
    id = m?.id || 'staffvault';
  if (id === 'wallplant') Cl.sample('run', (m.t * 1.3) % 0.7, S);
  else if (id === 'plantflip' || id === 'plantback' || id === 'plantside') Cl.sample('jump_up', 0.5 + 0.38 * u, S);
  else Cl.sample('air', 0.25, S);
  const pelvisY = S.p[1];
  rig.fk(S, GS);
  // the legs drawn up (a pike, a tuck), and for the pole kick one of them out
  const pike = o.pike || 0;
  if (pike > 0.01) {
    for (const [th, sh, k] of [
      [rig.b.lThigh, rig.b.lShin, id === 'polekick' ? 0.2 : 1],
      [rig.b.rThigh, rig.b.rShin, 1],
    ]) {
      qaxis(Q, 0, 1, 0, 0, -1.25 * pike * k);
      turn(rig, S, GS, th, Q);
      rig.fk(S, GS);
      qaxis(Q, 0, 1, 0, 0, 1.5 * pike * k);
      turn(rig, S, GS, sh, Q);
      rig.fk(S, GS);
    }
    if (id === 'polekick') {
      if (Cl.has('kick_spin')) {
        // the legs of Mesh2Motion's spinning kick (CC0), the part where the left leg comes round high
        const P = (A.staffKick ||= { r: new Float64Array(rig.n * 4), p: new Float64Array(3) });
        Cl.sample('kick_spin', 0.3 + 0.35 * u, P);
        for (const n of ['lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot']) {
          const k = rig.b[n] * 4;
          qlerp(S.r, k, S.r, k, P.r, k, Math.min(1, pike * 1.6));
        }
      } else {
        qaxis(Q, 0, 0, 0, 1, 1.0 * pike); // the left leg out to the side, straight: the kick
        turn(rig, S, GS, rig.b.lThigh, Q);
      }
    }
  }
  // the whole body leant forward (or back), and over to the side
  if (o.pitch) {
    qaxis(Q, 0, 1, 0, 0, o.pitch);
    qmul(S.r, 4, Q, 0, S.r, 4);
  }
  if (o.roll) {
    qaxis(Q, 0, 0, 0, 1, -o.roll);
    qmul(S.r, 4, Q, 0, S.r, 4);
  }
  qnorm(S.r, 4);
  S.p[0] = 0;
  S.p[2] = 0;
  S.p[1] = id === 'staffvault' || id === 'staffhop' || id === 'polekick' ? 0.95 : pelvisY;
  return { key: 'staff-' + id, feet: 'free', blend: id === 'wallplant' ? 0.16 : 0.1, own() {} };
}
