// What the fingers do with the thing in the hand. The arms layer closes a hand by one number (loose, running, a fist); a hand
// that HOLDS something takes one of these shapes instead, and goes into it and out of it in about a tenth of a second.
//   flat   the palm on a rock: fingers long and a little apart, the tips give          limb  round a branch or a trunk's bark
//   edge   hooked over an edge: the first joint nearly straight, the other two bent     rope  closed round it, the thumb over the fingers
import { qaxis, qmul } from './quat.js';

// per finger: bend of its three joints, spread (rad); the thumb adds how far it comes round to face the fingers
const SHAPES = {
  flat: {
    index: [0.06, 0.14, 0.12, 0.13],
    middle: [0.02, 0.12, 0.12, 0.02],
    ring: [0.05, 0.14, 0.12, -0.1],
    pinky: [0.08, 0.18, 0.14, -0.26],
    thumb: [-0.1, 0.1, 0.1, 0.1, 0],
  },
  limb: {
    index: [0.52, 0.68, 0.42, 0.08],
    middle: [0.58, 0.72, 0.45, 0],
    ring: [0.62, 0.74, 0.46, -0.06],
    pinky: [0.6, 0.76, 0.48, -0.14],
    thumb: [0.22, 0.42, 0.42, 0, 0.45],
  },
  rope: {
    index: [0.22, 0.82, 0.7, 0.02],
    middle: [0.52, 0.96, 0.75, 0],
    ring: [0.42, 0.9, 0.72, -0.03],
    pinky: [0.1, 0.65, 0.6, -0.08],
    thumb: [0.0, 0.35, 0.45, 0.4, 0.2],
  },
  edge: {
    index: [0.24, 1.05, 0.72, 0.06],
    middle: [0.28, 1.1, 0.76, 0],
    ring: [0.3, 1.08, 0.76, -0.05],
    pinky: [0.3, 1.0, 0.72, -0.12],
    thumb: [0.06, 0.24, 0.3, 0.08, 0.15],
  },
};
export const GRIPS = Object.keys(SHAPES);
const Q = new Float64Array(4),
  R = new Float64Array(4);

// which shape, from what the pose asks for (I: js/anim/performer.js) and the point this hand is on
export function gripFor(I, state, pin) {
  if (I.rope) return 'rope';
  if (state === 'climb') return 'limb';
  if (!pin || pin.w < 0.45) return null;
  return I.hang ? (pin.round ? 'limb' : 'edge') : pin.n ? 'flat' : pin.round ? 'limb' : 'flat'; // pin.round: the thing is a branch or a log no thicker than a thigh
}

export class Grip {
  constructor() {
    this.w = 0;
    this.s = new Float64Array(5 * 5);
    this.fresh = true;
  }
  // once per tick; kind = a name above, or null: the hand is free
  step(kind, dt) {
    const e = 1 - Math.exp(-dt * (kind ? 22 : 14));
    this.w += ((kind ? 1 : 0) - this.w) * e;
    if (!kind) {
      if (this.w < 0.02) {
        this.w = 0;
        this.fresh = true;
      }
      return;
    }
    const S = SHAPES[kind];
    let i = 0;
    for (const f in S) {
      const v = S[f];
      for (let j = 0; j < 5; j++, i++) {
        const to = v[j] || 0;
        this.s[i] += (to - this.s[i]) * (this.fresh ? 1 : e);
      }
    }
    this.fresh = false;
  }
  // one joint: finger 0..4 (index, middle, ring, pinky, thumb), joint 0..2; bend, spread = what the free hand would do; side 1 = left
  turn(o, finger, joint, bend, spread, side) {
    const k = finger * 5,
      w = this.w,
      b = bend + (this.s[k + joint] - bend) * w,
      sp = joint ? 0 : spread + (this.s[k + 3] - spread) * w;
    qaxis(Q, 0, 1, 0, 0, b);
    if (sp) {
      qaxis(R, 0, 0, 0, 1, side * sp);
      qmul(Q, 0, R, 0, Q, 0);
    }
    if (finger === 4 && !joint && w > 0) {
      qaxis(R, 0, 0, 1, 0, side * this.s[k + 4] * w);
      qmul(Q, 0, R, 0, Q, 0);
    }
    for (let j = 0; j < 4; j++) o[j] = Q[j];
    return o;
  }
}
