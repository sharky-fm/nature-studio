// What the squirrel's hips and shoulders do in every gait, as plain numbers of the place in the stride or of the time since it began; and when each foot is down.
// js/anim/squirrel-body.js lets one plan run into the next. Places in metres in the frame of the body: ahead of his middle (b.pos), out from the skin.
//   plan(out, sq, body)          out[HA] ...: hip joints and shoulder joints ahead and out, how the legs work, the pitch of the head
//   beats(gait, stride, i, o)    o[0] = when in the stride (0..1) foot i (front left, front right, hind left, hind right) comes down, o[1] = for how much of it it stays
// Phase 0: the hind feet come down (in a walk the left one). The bound: hind feet together, a long flight, the front feet one just after the other, a short flight with the back curled up.
import { clamp, smooth, ramp, lerp } from './quat.js';
const { cos, sin, min, PI } = Math,
  TAU = PI * 2;
export const HA = 0,
  HH = 1,
  SA = 2,
  SH = 3,
  ARCH = 4,
  UPRIGHT = 5,
  LIFT_F = 6,
  LIFT_H = 7,
  ROLL_F = 8,
  ROLL_H = 9,
  WIDE = 10,
  HEAD = 11,
  FOLD = 12,
  SLIDE = 13,
  N_PLAN = 14;
const put = (o, ha, hh, sa, sh, arch, upright, liftF, liftH, rollF, rollH, wide, head, fold = 0, slide = 0) => {
  o[0] = ha;
  o[1] = hh;
  o[2] = sa;
  o[3] = sh;
  o[4] = arch;
  o[5] = upright;
  o[6] = liftF;
  o[7] = liftH;
  o[8] = rollF;
  o[9] = rollH;
  o[10] = wide;
  o[11] = head;
  o[12] = fold;
  o[13] = slide;
  return o;
};

const WALK = [0.27, 0.77, 0.02, 0.52],
  TROT = [0.5, 0, 0.02, 0.52],
  BOUND = [0.5, 0.55, 0, 0.03]; // the same as in js/move/squirrel-gait.js
export function beats(gait, stride, i, o) {
  if (gait === 'walk') {
    o[0] = WALK[i];
    o[1] = 0.68;
  } else if (gait === 'trot') {
    o[0] = TROT[i];
    o[1] = 0.48;
  } else {
    o[0] = BOUND[i];
    o[1] = i > 1 ? 0.27 : 0.225;
  }
  return o;
}

export function plan(o, g, B) {
  const ph = g.phase || 0,
    t = B.gaitT,
    v = g.speed || 0,
    thin = B.thin,
    low = 0.007 * thin,
    down = B.down;
  switch (g.gait) {
    case 'walk': {
      const w = cos(TAU * 2 * ph),
        s = sin(TAU * ph);
      return put(
        o,
        -0.053,
        0.049 - low + 0.0014 * w,
        0.054,
        0.048 - low - 0.0012 * w,
        0,
        0,
        0.01,
        0.011,
        0.16,
        0.16 + 0.2 * thin,
        0,
        0.04,
        0,
        0.0025 * s * (1 - thin * 0.5),
      );
    }
    case 'trot': {
      const w = cos(TAU * 2 * ph - 0.6);
      return put(
        o,
        -0.056,
        0.052 - low + 0.0022 * w,
        0.057,
        0.049 - low + 0.002 * w,
        0,
        0,
        0.014,
        0.015,
        0.22,
        0.32,
        0,
        0.02,
      );
    }
    case 'bound': {
      // heavy: nobody falls farther in a short flight than 9.81 m/s2 lets him: the faster the stride, the more level he goes
      const A = clamp((g.stride - 0.1) / 0.4, 0.25, 1),
        T = g.stride / Math.max(0.5, v),
        heavy = clamp((T / 0.22) ** 2, 0.12, 1),
        P = 0.55 + 0.45 * heavy,
        hop = 0.0075 * A * heavy * cos(2 * TAU * (ph - 0.44)) + 0.004 * A,
        D = 0.111 - 0.004 * A + 0.024 * A * cos(TAU * (ph - 0.43)),
        hh = 0.052 - low + hop + 0.011 * A * P * cos(TAU * (ph - 0.76)),
        sh = 0.047 - low + hop + 0.009 * A * P * cos(TAU * (ph - 0.27)),
        run = Math.sqrt(Math.max(0.004, D * D - (hh - sh) ** 2)),
        mid = -0.002 - 0.004 * A * cos(TAU * (ph - 0.2));
      return put(
        o,
        mid - run * 0.52,
        hh,
        mid + run * 0.48,
        sh,
        0,
        0,
        0.014 + 0.008 * A,
        0.012 + 0.006 * A,
        0.18,
        0.3 + 0.3 * A,
        0,
        -0.02,
        0.3,
      );
    }
    case 'sit':
      return put(o, -0.038, 0.031, 0.02, 0.097, 0, 1, 0.012, 0.01, 0, 0.0, -0.05, 0.02, 1);
    case 'leap': {
      const left = g.next ? g.next.in : 9,
        push = 1 - ramp(t, 0.02, 0.13),
        near = (1 - ramp(left, 0.03, 0.15)) * (1 - push),
        D = 0.133 - 0.022 * near - 0.006 * push,
        a = 0.1 + 0.16 * push - 0.1 * near,
        ha = -0.071 + 0.01 * near;
      return put(
        o,
        ha,
        0.046 - 0.004 * push,
        ha + D * cos(a),
        0.046 + D * sin(a),
        0,
        0,
        0.02,
        0.02,
        0,
        0.5,
        0,
        0.0,
        0.4 * near,
      );
    }
    case 'land': {
      const u = ramp(t, 0, 0.07) * (1 - ramp(t, 0.1, 0.26));
      return put(
        o,
        -0.058 + 0.016 * u,
        0.05 - low + 0.018 * u,
        0.056 - 0.008 * u,
        0.043 - low - 0.01 * u,
        0,
        0,
        0.02,
        0.024,
        0.2,
        0.35,
        0,
        0.12,
        0.6,
      );
    }
    case 'swing': {
      const hang = 0.016 * ramp(-B.U[1], -0.2, 0.7);
      return put(o, -0.056, 0.05 + hang, 0.052, 0.046 + hang, 0, 0, 0.02, 0.02, 0.1, 0.3, 0, 0.1, 0.2);
    } // round a twig, all four feet on it: under it he hangs a little lower
    case 'fall':
      return put(o, -0.064, 0.026, 0.062, 0.03, 0, 0, 0.02, 0.02, 0, 0, 0.3, 0.2, 0);
    default: {
      // cling: flat on the bark, still
      const rest = 0.4 + 0.6 * ramp(g.alert || 0, 0.1, 0.5);
      return put(
        o,
        -0.054,
        lerp(0.048, 0.04, rest) - low * 0.6,
        0.056,
        lerp(0.041, 0.034, rest) - low * 0.6,
        0,
        0,
        0.01,
        0.01,
        0.04,
        0.08,
        0.35,
        0.16 + 0.1 * down,
        0.4,
      );
    }
  }
}
