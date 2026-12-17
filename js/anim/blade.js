// The skater: a pose worked out from what the body does, with no recording behind it. Part of the Performer's tick (js/anim/performer.js)
// when body.state is 'blade'; it reads body.skate (js/move/blade.js) and nothing else of the rules. Loaded with the mode, or when another
// player skates. No DOM, no meshes: runs in node.
//
// Every stance is a list of numbers (P below): where the pelvis is and how it is turned, the trunk, the look, where each skate is, where
// each hand is. Stances are mixed as such lists, by weights that move like a body does, and only then bones are worked out: the trunk,
// the arms (ik.js), and, after the Performer's own blending, the legs down to where the wheels touch. So a knee or a foot never jumps.
// Frame of the body: x to his left, y up, z ahead, the origin on the ground under him, facing body.yaw.
//
// What it is measured against (speed and fitness skating): 0.6 to 1.1 s a stroke, the knee of the gliding leg 110 to 130 degrees, the whole
// weight over that leg, the push out to the side until the leg is long, the toe last, the foot back under the hip; the lean in a turn is
// atan(v² / (g r)), the same number the rules hold him by.
import { reach, setWorld } from './ik.js';
import { follow, track } from './blend.js';
import { qmul, qrot, qaxis, qbetween, qlerp, clamp, smooth, ramp, wrap, lerp } from './quat.js';

export const SKATE = 0.08,
  HA = 0.172,
  MID = 0.055; // m: the wheels lift the shoe by this; the ankle over the ground; the middle of the frame ahead of the ankle
const PI = Math.PI,
  TAU = PI * 2,
  Q = new Float64Array(4),
  R = new Float64Array(4),
  V = new Float64Array(3),
  W3 = new Float64Array(3),
  SUP = { y: 0, surf: null };
// the places in a list: pelvis x y z, its yaw pitch roll; trunk yaw pitch roll; look yaw (beside the way) pitch; then a foot: x lift z, yaw, pitch (toe up), how far the knee is out, sliding (1: not along its wheels);
// then a hand: x y z from between the shoulders, and how much of the trunk's pitch it goes with
const PX = 0,
  PY = 1,
  PZ = 2,
  YAW = 3,
  PITCH = 4,
  ROLL = 5,
  TY = 6,
  TP = 7,
  TR = 8,
  HY = 9,
  HP = 10,
  FOOT = 11,
  FN = 7,
  HAND = 25,
  HN = 4,
  N = 33;
const list = () => new Float64Array(N),
  THIGH = 0.4501,
  SHIN = 0.4517;
const foot = (o, i, x, y, z, yaw = 0, pitch = 0, out = 0.25, slide = 0) => {
  const k = FOOT + i * FN;
  o[k] = x;
  o[k + 1] = y;
  o[k + 2] = z;
  o[k + 3] = yaw;
  o[k + 4] = pitch;
  o[k + 5] = out;
  o[k + 6] = slide;
};
const hand = (o, i, x, y, z, with_ = 0) => {
  const k = HAND + i * HN;
  o[k] = x;
  o[k + 1] = y;
  o[k + 2] = z;
  o[k + 3] = with_;
};
const mixTo = (o, p, w) => {
  if (w <= 0) return;
  if (w >= 1) {
    o.set(p);
    return;
  }
  for (let i = 0; i < N; i++) o[i] += (p[i] - o[i]) * w;
};
// the height of the pelvis (trunk() first) over a skate dx beside its hip and at fz, the knee bent to `deg`
function high(o, deg, dx = 0, fz = 0) {
  const dz = fz - o[PZ],
    d2 = THIGH * THIGH + SHIN * SHIN - 2 * THIGH * SHIN * Math.cos((deg * PI) / 180);
  return HA + 0.012 + Math.sqrt(Math.max(0.04, d2 - dx * dx - (dz - MID) * (dz - MID)));
}
// trunk t rad forward in all, the hips as far back as that needs
function trunk(o, t, back = 0) {
  o[PITCH] = t * 0.56;
  o[TP] = t * 0.44;
  o[PZ] = -0.015 - 0.26 * Math.sin(t) + back;
  o[YAW] = o[ROLL] = o[TY] = o[TR] = o[HY] = 0;
  o[HP] = -0.1;
  o[PX] = 0;
}

// ================================================================ the stances
const fast = (u) => smooth((u - 1.5) / 7);
function stand(o, t) {
  trunk(o, 0.14 + 0.012 * Math.sin(t * 1.5));
  o[PX] = 0.02 * Math.sin(t * 0.5);
  foot(o, 0, 0.13, 0, 0.06, 0.2, 0, 0.35);
  foot(o, 1, -0.13, 0, -0.06, -0.26, 0, 0.35);
  o[PY] = high(o, 157, 0.03);
  hand(o, 0, 0.3, -0.5, 0.09);
  hand(o, 1, -0.3, -0.5, 0.09);
}
// rolling on: deep knees, the skates one ahead of the other, in a turn the inner one; after a while the hands go behind the back
function glide(o, S, rest) {
  const u = S.u,
    f = fast(u),
    z = clamp(0.06 + S.lean * 0.42, -0.17, 0.17);
  trunk(o, lerp(0.3, 0.66, f));
  foot(o, 0, 0.095, 0, z, 0, 0, 0.12);
  foot(o, 1, -0.095, 0, -z, 0, 0, 0.12);
  o[PY] = high(o, lerp(136, 119, f));
  for (const i of [0, 1]) {
    const sd = i ? -1 : 1;
    hand(
      o,
      i,
      sd * lerp(0.34, i ? 0.05 : 0.02, rest),
      lerp(-0.44, i ? -0.42 : -0.39, rest),
      lerp(0.14, i ? -0.15 : -0.13, rest),
      lerp(0.2, 1, rest),
    );
  }
}
function tuck(o, S) {
  trunk(o, 1.12, 0.02);
  foot(o, 0, 0.085, 0, 0.1, 0, 0, 0.1);
  foot(o, 1, -0.085, 0, -0.1, 0, 0, 0.1);
  o[PY] = high(o, 94, 0);
  o[HP] = -0.02;
  hand(o, 0, 0.04, -0.2, 0.36, 0.55);
  hand(o, 1, -0.04, -0.22, 0.34, 0.55);
}

// one leg through its cycle: q 0 the skate comes down under him, to 0.5 he glides on it and then pushes it out, until 0.57 while the other one is
// already down, to 1 it comes back, behind and under the hip. → x outward, lift, z, pitch, yaw outward
const OUT = [0, 0, 0, 0, 0],
  LAST = 0.57;
function strokeLeg(q, far) {
  if (q < LAST) {
    const s = q * 2;
    OUT[0] = 0.005 + 0.065 * smooth(s / 0.45) + (far - 0.07) * smooth((s - 0.4) / 0.74);
    OUT[1] = 0;
    OUT[2] = lerp(0.08, -0.02, smooth(s / 0.5)) - 0.15 * smooth((s - 0.45) / 0.69);
    OUT[3] = -0.16 * smooth((s - 0.98) / 0.16);
    OUT[4] = 0;
    return OUT;
  }
  const r = (q - LAST) / (1 - LAST),
    up = Math.sin(PI * Math.min(1, r * 1.02));
  OUT[0] = lerp(far, 0.005, smooth(r * 1.12));
  OUT[1] = 0.1 * Math.pow(Math.max(0, up), 0.8) * (1 - 0.35 * r);
  OUT[2] = lerp(-0.17, 0.08, smooth(r)) - 0.2 * Math.max(0, up) * (1 - 0.4 * r);
  OUT[3] = -0.16 * (1 - r) - 0.4 * Math.max(0, up) * (1 - r * 0.5);
  OUT[4] = 0.22 * Math.max(0, up);
  return OUT;
}
const wide = (S, a) =>
  Math.min(
    0.25 + 0.42 * a,
    0.14 + 0.5 * Math.max(0, S.u) * (S.T || 1),
    0.49 + 0.07 * smooth((S.u - 1) / 6) - 0.3 * Math.abs(S.grade || 0),
  ); // how far out a push goes: as far as the skate can roll out at this speed
function stride(o, S, ph, a) {
  const p = ph / TAU - Math.floor(ph / TAU),
    f = fast(S.u),
    far = wide(S, a),
    side = Math.sin(TAU * (p + 0.07));
  trunk(o, lerp(0.4, 0.8, f) + 0.06 * a);
  o[PX] = (0.045 + 0.06 * a) * side;
  o[PY] = high(o, lerp(128, 114, a * smooth(S.u / 4)), 0.03) + 0.008 * Math.cos(TAU * 2 * p);
  o[ROLL] = 0.05 * a * side;
  o[YAW] = -0.07 * a * Math.cos(TAU * p);
  o[TY] = 0.17 * a * Math.cos(TAU * p);
  o[TR] = -0.09 * a * side;
  for (const i of [0, 1]) {
    const sd = i ? -1 : 1,
      q = p + (i ? 0.5 : 0),
      L = strokeLeg(q - Math.floor(q), far * (1 - clamp(S.lean * sd * 1.5, 0, 0.75)));
    foot(o, i, sd * L[0], L[1], L[2], sd * L[4], L[3], 0.12);
    const k = -Math.cos(TAU * (p + (i ? 0.5 : 0)) - 0.25) * (0.35 + 0.65 * a),
      F = Math.max(0, k),
      Bk = Math.max(0, -k),
      M = 1 - F - Bk;
    hand(
      o,
      i,
      sd * (M * 0.3 + F * -0.02 + Bk * 0.37),
      M * -0.5 + F * -0.17 + Bk * -0.2,
      M * 0.12 + F * 0.43 + Bk * -0.42,
      0,
    ); // across and up in front, long out behind
  }
}
// crossing over: the outer skate pushes out, then steps over in front of the inner one; the inner one pushes away under him, behind. inner: 0 left, 1 right
function cross(o, S, ph, a) {
  const p = ph / TAU - Math.floor(ph / TAU),
    inner = S.lean >= 0 ? 0 : 1,
    n = inner ? -1 : 1;
  trunk(o, lerp(0.42, 0.74, fast(S.u)));
  o[PY] = high(o, lerp(126, 114, a), 0.04);
  o[PX] = 0;
  o[TY] = 0.16 * n;
  o[YAW] = 0.05 * n;
  for (const i of [0, 1]) {
    let q = p + (i ? 0.5 : 0);
    q -= Math.floor(q);
    const on = q < LAST,
      s = smooth(q / LAST),
      r = (q - LAST) / (1 - LAST),
      up = on ? 0 : Math.sin(PI * r);
    let x, z, y;
    if (i !== inner) {
      x = on ? lerp(0.15, -0.46 * a, s) : lerp(-0.46 * a, 0.15, smooth(r));
      z = on ? lerp(0.2, -0.1, s) : lerp(-0.1, 0.2, smooth(r * 1.15)) + 0.07 * up;
      y = 0.13 * up;
    } // the outer one, over
    else {
      x = on ? lerp(0.17, -0.3 * a, s) : lerp(-0.3 * a, 0.17, smooth(r));
      z = on ? lerp(0.02, -0.2, s) : lerp(-0.2, 0.02, smooth(r)) - 0.1 * up;
      y = 0.07 * up;
    } // the inner one, under
    foot(o, i, n * x, y, z, 0, -0.3 * up, 0.12);
    const sd = i ? -1 : 1,
      k = -Math.cos(TAU * (p + (i ? 0.5 : 0)) - 0.25) * 0.55;
    hand(o, i, sd * (0.4 - 0.24 * Math.max(0, k)), -0.4 + 0.16 * Math.abs(k), 0.12 + 0.3 * k, 0);
  }
}
// backward: upright, looking over the shoulder; pushing, both skates draw one hourglass after the other
function backward(o, S, ph, a, look) {
  const w = (1 - Math.cos(ph * 2)) / 2,
    x = 0.1 + (0.02 + 0.17 * a) * w;
  trunk(o, 0.3 + 0.04 * a, 0.05);
  foot(o, 0, x, 0, -0.03 + 0.1 * look, 0, 0, 0.2);
  foot(o, 1, -x, 0, -0.03 - 0.1 * look, 0, 0, 0.2);
  o[PY] = high(o, 138 - 14 * a * w, x - 0.11);
  o[TY] = 0.34 * look;
  o[YAW] = 0.1 * look;
  o[HY] = 1.15 * look;
  o[HP] = -0.06;
  hand(o, 0, 0.5, -0.3, 0.12 - 0.16 * look);
  hand(o, 1, -0.5, -0.3, 0.12 + 0.16 * look);
}
function drag(o, back) {
  // the T-stop: on the right skate, the left one across behind it
  if (back) {
    trunk(o, 0.34, 0.06);
    foot(o, 0, 0.27, 0, 0, -0.5, 0, 0.3, 1);
    foot(o, 1, -0.27, 0, 0, 0.5, 0, 0.3, 1);
    o[PY] = high(o, 130, 0.16);
    o[HY] = 0.9;
    hand(o, 0, 0.5, -0.3, 0.2);
    hand(o, 1, -0.5, -0.3, 0.2);
    return;
  }
  trunk(o, 0.2);
  o[PX] = -0.03;
  foot(o, 1, -0.05, 0, 0.13, 0, 0, 0.1);
  foot(o, 0, 0.0, 0, -0.27, 1.3, 0, 0.7, 1);
  o[PY] = high(o, 134, 0.06, 0.13);
  hand(o, 0, 0.45, -0.32, 0.22);
  hand(o, 1, -0.45, -0.32, 0.24);
}
function hockey(o, t) {
  // both skates across the way, t: on which side of him that is; low, the chest turned to where he came to
  trunk(o, 0.5);
  foot(o, 0, 0.15 + 0.07 * t, 0, 0.07 * t, 0, 0, 0.1, 1);
  foot(o, 1, -0.15 + 0.07 * t, 0, -0.07 * t, 0, 0, 0.1, 1);
  o[PY] = high(o, 108, 0.08);
  o[TY] = 0.55 * t;
  o[YAW] = 0.12 * t;
  hand(o, 0, 0.45, -0.26, 0.3);
  hand(o, 1, -0.45, -0.26, 0.3);
}
// round to the other side: a three-turn on both skates at once, or a mohawk, one after the other. The shoulders go first
function turning(o, S, face) {
  const T = S.turn,
    u = clamp(T.t / T.T, 0, 1),
    from = T.to - T.dir * PI,
    bell = Math.sin(PI * u);
  trunk(o, 0.3);
  o[TY] = T.dir * 0.5 * Math.sin(PI * Math.min(1, u * 1.25));
  o[PY] = high(o, 140 + 12 * bell, 0);
  for (const i of [0, 1]) {
    const first = T.dir > 0 ? 0 : 1,
      e = T.kind === 'three' ? ramp(u, 0.28, 0.66) : i === first ? ramp(u, 0.06, 0.46) : ramp(u, 0.5, 0.94),
      up = 4 * e * (1 - e);
    foot(
      o,
      i,
      (i ? -1 : 1) * (0.1 + (T.kind === 'three' ? 0 : 0.06 * bell)),
      (T.kind === 'three' ? 0.012 : 0.06) * up,
      0.05 * (i ? -1 : 1),
      wrap(from + T.dir * PI * e - face),
      0,
      0.25,
      1,
    );
  }
  hand(o, 0, 0.48 - 0.14 * bell, -0.28, 0.2);
  hand(o, 1, -0.48 + 0.14 * bell, -0.28, 0.2);
}
function flying(o, S, vy, spin) {
  const up = S.hop ? 0.07 * smooth(1 - Math.abs(vy) / 1.6) : 0.24 * smooth(1 - Math.abs(vy) / 3.3),
    k = smooth(Math.abs(spin) / 7);
  trunk(o, 0.3 + 0.5 * up);
  o[PY] = high(o, S.hop ? 128 : 146, 0) + up * 0.35;
  o[HP] = -0.28;
  foot(o, 0, 0.11, up, 0.05, 0.06, 0.1 * up, 0.25, 1);
  foot(o, 1, -0.11, up * 0.92, -0.05, -0.06, 0.1 * up, 0.25, 1);
  for (const i of [0, 1]) {
    const sd = i ? -1 : 1;
    hand(o, i, sd * lerp(0.52, 0.1, k), lerp(-0.12, -0.22, k), lerp(0.18, 0.3, k));
  }
  o[TY] = 0.35 * Math.sign(spin) * k;
}
function onRail(o, S, side) {
  // the skates across the rail, the arms out and busy
  const low = S.tuck;
  trunk(o, 0.42 + 0.3 * low);
  foot(o, 0, 0.25, 0, 0, 0.1, 0, 0.35, 1);
  foot(o, 1, -0.25, 0, 0, -0.1, 0, 0.35, 1);
  o[PY] = high(o, lerp(102, 84, low), 0.13);
  o[HY] = 0.35 * -side;
  hand(o, 0, 0.6, -0.08 + 0.3 * S.bal * side, 0.12);
  hand(o, 1, -0.6, -0.08 - 0.3 * S.bal * side, 0.12);
}
function fallen(o, u) {
  // down on the knee pads, sliding, the hands before him; then one skate on the ground, and up
  const up = smooth((u - 0.62) / 0.3);
  trunk(o, lerp(0.34, 0.75, up));
  o[PY] = lerp(0.5, 0.74, up);
  o[PZ] = lerp(-0.14, -0.16, up);
  hand(o, 0, 0.3, -0.34, 0.36);
  hand(o, 1, -0.3, -0.34, 0.36);
  o[HP] = -0.15;
  foot(o, 0, 0.13, lerp(0.02, 0, up), lerp(-0.5, 0.2, up), 0, lerp(-1.25, 0, up), 0.1, 1);
  foot(o, 1, -0.14, 0.02, lerp(-0.5, -0.36, up), 0, lerp(-1.25, -0.8, up), 0.1, 1);
}

// ================================================================ 1: the pose
const A0 = list(),
  B0 = list();
function state(A, b) {
  return (A.blade ||= {
    v: list(),
    was: list(),
    w: {},
    base: { x: 0, v: 0 },
    rest: 0,
    look: 1,
    lk: 1,
    spin: 0,
    dip: { x: 0, v: 0 },
    t: 0,
    side: 1,
    f: [0, 1].map(() => ({ x: 0, z: 0, y: { x: 0, v: 0 }, off: { x: 0, v: 0 }, fresh: true, C: new Float64Array(3) })),
    tx: 0,
    tz: 0,
    hy: { x: 0, v: 0 },
    hp: { x: 0, v: 0 },
    fresh: true,
  });
}
// a recorded run has only places and a state: he glides, or strokes when he is quick enough
function guess(M, b) {
  const u = Math.hypot(b.vel.x, b.vel.z),
    S = (M.made ||= {
      how: 'roll',
      back: false,
      lean: 0,
      push: 0,
      amp: 0,
      cross: 0,
      tuck: 0,
      sink: { x: 0 },
      T: 0.95,
      t: 0,
      bal: 0,
      om: { x: 0 },
    });
  S.u = u;
  S.way = u > 0.5 ? Math.atan2(b.vel.x, b.vel.z) : b.yaw;
  S.back = u > 0.5 && Math.cos(S.way - b.yaw) < -0.3;
  S.amp = 0.7 * smooth((u - 1) / 2);
  return S;
}

// → what Performer.source returns: the pose in A.S, and own: the legs, worked out after the blending
export function skater(A, b) {
  const M = state(A, b),
    S = b.skate || guess(M, b),
    v = M.v,
    w = M.w,
    dt = A.dt,
    snap = A.key !== 'blade',
    ph = b.skate ? b.ph : (M.ph = (M.ph || 0) + PI * dt);
  if (snap) {
    M.fresh = true;
    for (const f of M.f) f.fresh = true;
    M.base.x = b.pos.y;
    M.base.v = 0;
  }
  M.t += dt;
  const face = wrap(b.yaw - S.way),
    how = S.how,
    roll = how === 'roll',
    go = (k, to, rate) => {
      const s = (w[k] ||= { x: 0, v: 0 });
      if (M.fresh) {
        s.x = to;
        s.v = 0;
      } else follow(s, to, rate * 1.7, dt);
      return clamp(s.x, 0, 1);
    },
    turn = roll && S.turn,
    back = S.back && !turn;
  const a = clamp(S.amp, 0, 1),
    on = smooth(a / 0.42);
  M.rest = clamp(
    M.rest +
      (roll && a < 0.1 && !S.stop && !S.turn && !S.prep && S.u > 2 && Math.abs(S.lean) < 0.3 && S.tuck < 0.2
        ? dt * 0.9
        : -dt * 3.2),
    0,
    2,
  );
  M.spin += ((S.spin || 0) - M.spin) * (1 - Math.exp(-9 * dt));
  if (Math.abs(S.om?.x || 0) > 0.3 && back) M.look = -Math.sign(S.om.x);
  M.lk += (M.look - M.lk) * (1 - Math.exp(-4.5 * dt));

  // ---- the stances of rolling, then what interrupts them
  stand(v, M.t);
  glide(A0, S, smooth(M.rest - 1));
  mixTo(v, A0, smooth((S.u - 0.25) / 1.1));
  const st = go('stride', back ? 0 : on, 14),
    cr = S.cross * st;
  if (st > 0.004) {
    stride(A0, S, ph, a);
    if (cr > 0.004) {
      cross(B0, S, ph, Math.max(0.5, a));
      mixTo(A0, B0, smooth(cr));
    }
    mixTo(v, A0, st);
  }
  const bk = go('back', back ? smooth((S.u - 0.1) / 0.5) : 0, 9);
  if (bk > 0.004) {
    backward(A0, S, ph, a, M.lk);
    mixTo(v, A0, bk);
  }
  const tk = go('tuck', roll ? S.tuck : 0, 14);
  if (tk > 0.004) {
    tuck(A0, S);
    mixTo(v, A0, tk * (back ? 0.5 : 1));
  }
  const dk = go('duck', roll && S.duck ? 1 : 0, 10);
  if (dk > 0.004) {
    v[PY] -= 0.2 * dk;
    v[TP] += 0.24 * dk;
    v[PITCH] += 0.06 * dk;
    v[HP] -= 0.12 * dk;
  } // right down, under a branch
  const dr = go('drag', roll && S.stop === 'drag' ? 1 : 0, 9);
  if (S.stop === 'drag') M.dragB = S.back;
  if (dr > 0.004) {
    drag(A0, M.dragB);
    mixTo(v, A0, dr);
  }
  if (S.stop === 'hockey') M.side = Math.sin(-face) >= 0 ? 1 : -1;
  const hk = go('hockey', roll && S.stop === 'hockey' ? 1 : 0, S.stop !== 'hockey' && S.u < 0.5 ? 5.5 : 13);
  if (hk > 0.004) {
    hockey(A0, M.side);
    mixTo(v, A0, hk);
  }
  const tn = go('turn', turn ? 1 : 0, turn ? 18 : 9);
  if (tn > 0.004) {
    if (turn) {
      turning(A0, S, face);
      M.keep = M.keep || list();
      M.keep.set(A0);
    } else A0.set(M.keep);
    mixTo(v, A0, tn);
  }
  const gr = go('grind', how === 'grind' ? 1 : 0, 16);
  if (gr > 0.004) {
    onRail(A0, S, S.side || 1);
    mixTo(v, A0, gr);
  }
  const ai = go('air', how === 'air' ? 1 : 0, how === 'air' ? 20 : 13);
  M.vy = how === 'air' ? b.vel.y : (M.vy || 0) - 60 * dt;
  if (ai > 0.004) {
    flying(A0, S, M.vy, M.spin); // landed: the feet stay down, whatever is left of the pose
    mixTo(v, A0, ai);
  }
  const fl = go('fall', how === 'fall' ? (S.t / (S.T2 || 1) > 0.9 ? 0 : 1) : 0, how === 'fall' ? 12 : 8);
  if (how === 'fall') M.down = clamp(S.t / (S.T2 || 1), 0, 1);
  if (fl > 0.004) {
    fallen(A0, M.down);
    mixTo(v, A0, fl);
  }

  // ---- deep in a turn: lower, the outer leg long, and the trunk not as far over as the legs
  {
    const l = Math.abs(S.lean);
    v[PY] -= 0.26 * l * l * (roll ? 1 : 0);
    v[TR] += 0.3 * S.lean * Math.cos(face);
    v[ROLL] += 0.06 * S.lean * Math.cos(face);
  }

  // ---- what the ground does to him: the knees take a bump and a landing, rough ground shakes a little
  const dip = follow(M.dip, S.prep ? 0.17 : 0, 30, dt) + clamp(S.sink?.x || 0, -0.03, 0.36),
    rough = (1 - (S.firm ?? 0.6)) * smooth(S.u / 5) * (roll ? 1 : 0),
    t = M.t * (9 + S.u * 2.6);
  v[PY] -= dip;
  v[PZ] -= dip * 0.3;
  v[TP] += dip * 0.7;
  v[PITCH] += dip * 0.35;
  v[PY] += 0.009 * rough * (Math.sin(t) + 0.6 * Math.sin(t * 1.7 + 1));
  v[TP] += 0.014 * rough * Math.sin(t * 0.83 + 2) - 0.014 * Math.sin(M.t * (1.7 + 0.28 * S.u)); // and he breathes
  if (roll || how === 'fall') {
    track(M.base, b.pos.y, 20, dt, (S.u * (S.grade || 0)) / Math.sqrt(1 + (S.grade || 0) ** 2));
    M.base.x = clamp(M.base.x, b.pos.y - 0.13, b.pos.y + 0.13);
  } else {
    M.base.x += (b.pos.y - M.base.x) * Math.min(1, 25 * dt);
    if (Math.abs(M.base.x - b.pos.y) > 0.13) M.base.x = b.pos.y + 0.13 * Math.sign(M.base.x - b.pos.y);
    M.base.v = 0;
  }

  // ---- bones. The whole of him leans the way he is pushed: into the turn, ahead when he speeds up, back when he brakes; on a hill he rolls down that is square to the hill
  const { S: O, rig, GS } = A,
    C = A.clips,
    e = M.fresh
      ? 1
      : 1 - Math.exp(-(M.calm = roll && S.u < 0.5 && !S.stop ? 7 : Math.min(16, (M.calm || 16) + 40 * dt)) * dt),
    cf = Math.cos(face),
    sf = Math.sin(face),
    la = Math.tan(clamp(S.lean, -0.85, 0.85)),
    pu =
      clamp(S.push, -0.75, 0.6) * (roll ? 0.82 : 0.4) * (roll && S.stop ? 0.3 + 0.7 * smooth(S.u / 1.7) : 1) +
      (how === 'fall' ? -0.1 : 0); // in the frame of the body: left of the way = (cos, sin) of the face, the way = (-sin, cos)
  M.tx += (la * cf - pu * sf - M.tx) * e;
  M.tz += (la * sf + pu * cf - M.tz) * e;
  qbetween(Q, 0, 0, 1, 0, M.tx, 1, M.tz);
  const T = (M.tilt ||= new Float64Array(4));
  T.set(Q);
  M.fresh = false;
  if (!M.idle) {
    C.sample('idle', 0, O);
    M.idle = O.r.slice();
  }
  O.r.set(M.idle);
  O.p[0] = v[PX];
  O.p[1] = v[PY];
  O.p[2] = v[PZ];
  qrot(O.p, 0, T, 0, O.p, 0);
  O.p[1] += M.base.x - b.pos.y;
  const body = (M.body ||= new Float64Array(4)),
    tw = (M.tw ||= new Float64Array(4));
  qaxis(body, 0, 0, 1, 0, v[YAW]);
  qaxis(Q, 0, 1, 0, 0, v[PITCH]);
  qmul(body, 0, body, 0, Q, 0);
  qaxis(Q, 0, 0, 0, 1, v[ROLL]);
  qmul(body, 0, body, 0, Q, 0);
  qmul(body, 0, T, 0, body, 0);
  for (let j = 0; j < 4; j++) R[j] = rig.restR[4 + j];
  qmul(O.r, 4, body, 0, R, 0);
  rig.fk(O, GS);
  // the trunk: turned about its own length, bent on, leaned; a third in each of three bones
  qaxis(tw, 0, 0, 1, 0, v[TY]);
  qaxis(Q, 0, 1, 0, 0, v[TP]);
  qmul(tw, 0, tw, 0, Q, 0);
  qaxis(Q, 0, 0, 0, 1, v[TR]);
  qmul(tw, 0, tw, 0, Q, 0);
  const up = (M.up ||= new Float64Array(4));
  qmul(up, 0, body, 0, tw, 0); // up: the whole turn of the chest
  {
    const inv = [-body[0], -body[1], -body[2], body[3]];
    qmul(Q, 0, body, 0, tw, 0);
    qmul(Q, 0, Q, 0, inv, 0);
    A.bend((M.spine ||= [rig.b.spine, rig.b.spine1, rig.b.chest]), Float64Array.from(Q), 0.335);
  }
  // the head: level, to where he goes, and a little into the turn before he is there
  V[0] = 0;
  V[1] = 0;
  V[2] = 1;
  qrot(V, 0, up, 0, V, 0);
  const hy = Math.atan2(V[0], V[2]),
    hp = Math.asin(clamp(V[1], -1, 1)),
    ahead = back ? 0 : clamp(wrap(-face) * (roll || how === 'grind' ? 1 : 0.6) + (S.om?.x || 0) * 0.32, -1.25, 1.25);
  const yw = follow(M.hy, ahead + v[HY], turn || how === 'air' ? 6.5 : 10, dt),
    pw = follow(M.hp, v[HP] - 0.25 * (S.grade || 0) * (roll ? 1 : 0), 8, dt);
  if (snap) {
    M.hy.x = ahead;
    M.hp.x = v[HP];
  }
  const dy = clamp(wrap(yw - hy), -1.15, 1.15),
    dp = clamp(pw - hp, -0.5, 1.05),
    left = [Math.cos(hy + dy), 0, -Math.sin(hy + dy)];
  qaxis(Q, 0, 0, 1, 0, dy);
  qaxis(R, 0, left[0], 0, left[2], -dp);
  qmul(Q, 0, R, 0, Q, 0);
  V[0] = 1;
  V[1] = V[2] = 0;
  qrot(V, 0, up, 0, V, 0);
  qaxis(R, 0, Math.sin(hy), 0, Math.cos(hy), -Math.asin(clamp(V[1], -1, 1)) * 0.6);
  qmul(Q, 0, Q, 0, R, 0);
  A.bend((M.neck ||= [rig.b.neck, rig.b.head]), Float64Array.from(Q), 0.5);
  rig.fk(O, GS);
  // the arms: each hand to its place, the elbow out and back
  const l = rig.arms.l[0] * 3,
    r = rig.arms.r[0] * 3,
    mx = (GS.p[l] + GS.p[r]) / 2,
    my = (GS.p[l + 1] + GS.p[r + 1]) / 2,
    mz = (GS.p[l + 2] + GS.p[r + 2]) / 2,
    tp = v[PITCH] + v[TP];
  for (const i of [0, 1]) {
    const k = HAND + i * HN,
      sd = i ? -1 : 1,
      arm = rig.arms[i ? 'r' : 'l'];
    qaxis(Q, 0, 0, 1, 0, v[YAW] + v[TY]);
    qaxis(R, 0, 1, 0, 0, tp * v[k + 3]);
    qmul(Q, 0, Q, 0, R, 0);
    qmul(Q, 0, T, 0, Q, 0);
    W3[0] = v[k];
    W3[1] = v[k + 1];
    W3[2] = v[k + 2];
    qrot(V, 0, Q, 0, W3, 0);
    const X = mx + V[0],
      Y = my + V[1],
      Z = mz + V[2];
    W3[0] = sd * 0.75;
    W3[1] = -0.35;
    W3[2] = -0.75;
    qrot(W3, 0, Q, 0, W3, 0);
    reach(rig, O, GS, arm, X, Y, Z, { max: 0.985, pole: [W3[0], W3[1], W3[2], 1], firm: true });
  }
  return { key: 'blade', feet: 'free', blend: 0.25, own: legs, skate: S };
}

// ================================================================ 2: the legs, down to the wheels (after the Performer's blending, in world space)
function legs(A, b, I, snap, dt) {
  const { rig, G, out: O } = A,
    M = A.blade,
    v = M.v,
    S = I.skate,
    s = Math.sin(b.yaw),
    c = Math.cos(b.yaw),
    how = S.how,
    ground = how === 'roll' || how === 'fall',
    most = (rig.thigh + rig.shin) * 0.996,
    y0 = b.pos.y,
    W = A.world,
    high0 = y0 + 0.3;
  const height = (x, z) => (ground && W ? clamp(W.support(x, z, high0, high0, SUP).y, y0 - 0.45, y0 + 0.4) : y0);
  for (const i of [0, 1]) {
    // where each skate touches
    const f = M.f[i],
      k = FOOT + i * FN,
      x = v[k],
      z = v[k + 2],
      X = b.pos.x + c * x + s * z,
      Z = b.pos.z - s * x + c * z,
      h = height(X, Z);
    if (f.fresh) f.come = snap ? 1 : 0; // from another movement: the legs come over to the skates' places, they are not there at once
    f.come = Math.min(1, (f.come ?? 1) + dt / 0.3);
    if (f.fresh || snap) {
      f.y.x = h;
      f.y.v = 0;
      f.off.x = f.off.v = 0;
      f.x = X;
      f.z = Z;
    } else
      track(f.y, h, how === 'roll' ? 45 : 60, dt, clamp((h - f.h) / dt, -3, 3) * (Math.abs(h - f.h) < 0.05 ? 1 : 0));
    f.h = h;
    const vx = (X - f.x) / dt,
      vz = (Z - f.z) / dt,
      sp = Math.hypot(vx, vz),
      yaw = b.yaw + v[k + 3],
      down = smooth(1 - v[k + 1] / 0.03) * (1 - v[k + 6]) * (ground ? 1 : 0);
    let d = 0;
    if (sp > 0.3 && !f.fresh) {
      d = wrap(Math.atan2(vx, vz) - yaw);
      if (d > PI / 2) d -= PI;
      else if (d < -PI / 2) d += PI;
    } // the wheels stand along the way this skate really goes
    follow(f.off, clamp(d, -0.85, 0.85) * down * smooth((sp - 0.5) / 1), down > 0.5 ? 110 : 16, dt);
    f.yaw = yaw + f.off.x;
    f.spin =
      ((f.spin || 0) +
        (v[k + 1] < 0.02 && ground ? (vx * Math.sin(f.yaw) + vz * Math.cos(f.yaw)) / 0.04 : f.roll0 || 0) * dt) %
      TAU;
    f.roll0 =
      v[k + 1] < 0.02 && ground
        ? clamp((vx * Math.sin(f.yaw) + vz * Math.cos(f.yaw)) / 0.04, -250, 250)
        : (f.roll0 || 0) * 0.99;
    f.x = X;
    f.z = Z;
    f.X = X;
    f.Z = Z;
    f.fresh = false;
  }
  // no lower leg than there is: over a dip the hips come down
  let low = 0;
  for (const i of [0, 1]) {
    const f = M.f[i],
      k = FOOT + i * FN,
      h = rig.legs[i ? 'r' : 'l'][0] * 3,
      d = Math.hypot(f.X - G.p[h], f.Z - G.p[h + 2]);
    if (v[k + 1] < 0.01 && d < 0.34)
      low = Math.max(low, G.p[h + 1] - (f.y.x + HA) - Math.sqrt(Math.max(0.05, most * most - d * d)));
  }
  const L = (M.low ||= { x: 0, v: 0 });
  if (snap) {
    L.x = low;
    L.v = 0;
  } else {
    follow(L, low, 18, dt);
    L.x = Math.max(L.x, low);
  }
  if (L.x > 1e-4) {
    O.p[1] -= L.x;
    rig.fk(O, G);
  }
  for (const i of [0, 1]) {
    const f = M.f[i],
      k = FOOT + i * FN,
      leg = rig.legs[i ? 'r' : 'l'],
      h = leg[0] * 3,
      sd = i ? -1 : 1,
      sy = Math.sin(f.yaw),
      cy = Math.cos(f.yaw);
    let X = f.X,
      Z = f.Z,
      Y = f.y.x + v[k + 1],
      roll = 0,
      ax = 0,
      ay = 0,
      az = 0;
    const e = 0.13,
      g = ground
        ? clamp((height(X + sy * e, Z + cy * e) - height(X - sy * e, Z - cy * e)) / (2 * e), -1.3, 1.3)
        : how === 'air'
          ? 0
          : 0;
    f.g = (f.g || 0) + (g - (f.g || 0)) * (snap ? 1 : Math.min(1, 22 * dt));
    const pitch = Math.atan(f.g) + v[k + 4];
    Y += 0.12 * Math.sin(Math.max(0, -v[k + 4])) * (how === 'fall' ? 0 : 1);
    for (let n = 0; n < 2; n++) {
      // the boot stands in line with the leg: on its edge when the leg leans; the wheels stay where they touch
      const dx = G.p[h] - X,
        dy = G.p[h + 1] - Y,
        dz = G.p[h + 2] - Z,
        side = dx * cy - dz * sy;
      roll = clamp(Math.atan2(side, Math.max(0.15, dy)) * 0.94, -0.95, 0.95) * (how === 'fall' ? 0.3 : 1);
      qaxis(Q, 0, 0, 1, 0, f.yaw);
      qaxis(R, 0, 1, 0, 0, -pitch);
      qmul(Q, 0, Q, 0, R, 0);
      qaxis(R, 0, 0, 0, 1, -roll);
      qmul(Q, 0, Q, 0, R, 0);
      W3[0] = 0;
      W3[1] = HA;
      W3[2] = -MID;
      qrot(V, 0, Q, 0, W3, 0);
      ax = X + V[0];
      ay = Y + V[1];
      az = Z + V[2];
      const far = Math.hypot(ax - G.p[h], ay - G.p[h + 1], az - G.p[h + 2]);
      if (far <= most) break; // the leg is out: the skate is as far as it reaches
      const hy = G.p[h + 1] - ay,
        flat = Math.hypot(ax - G.p[h], az - G.p[h + 2]) || 1,
        room = Math.sqrt(Math.max(0.0025, most * most - hy * hy)),
        q = Math.max(0, 1 - room / flat);
      X -= (ax - G.p[h]) * q;
      Z -= (az - G.p[h + 2]) * q;
    }
    f.C[0] = X;
    f.C[1] = Y;
    f.C[2] = Z;
    f.roll = roll;
    f.pitch = pitch;
    const out = v[k + 5] * sd,
      px = sy + cy * out + (s - sy) * 0.4,
      pz = cy - sy * out + (c - cy) * 0.4;
    qmul(Q, 0, Q, 0, A.flat[i], 0);
    const come = f.come < 1 ? smooth(f.come) : 1,
      e3 = leg[2] * 3;
    if (come < 1) {
      ax = lerp(G.p[e3], ax, come);
      ay = Math.max(y0 + 0.06, lerp(G.p[e3 + 1], ay, come));
      az = lerp(G.p[e3 + 2], az, come);
      qlerp(Q, 0, G.q, leg[2] * 4, Q, 0, come);
    }
    reach(rig, O, G, leg, ax, ay, az, {
      max: 0.9985,
      pole: [px, how === 'fall' ? -0.6 : 0.15, pz, come],
      firm: come === 1,
    });
    setWorld(rig, O, G, leg[2], Q);
    for (let j = 0; j < 4; j++) O.r[leg[3] * 4 + j] = rig.restR[leg[3] * 4 + j];
    A.feet.free(i, G.p.subarray(leg[2] * 3, leg[2] * 3 + 3), G.q.subarray(leg[2] * 4, leg[2] * 4 + 4), snap ? 0 : dt);
  }
}
