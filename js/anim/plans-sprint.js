// The sprint, as angles over one cycle (js/anim/craft.js): 0 = the left foot lands, on the ball of it, nearly under him; 0.2 it leaves behind him with the leg
// long; the heel comes up to the seat, the knee drives up to the height of the hip, and the foot comes down again. The right side is half a cycle later.
// Drawn from what is measured on sprinters at 7 to 8 m/s: front knee to 75 to 85 degrees, swing knee bent 120 to 130, trunk 5 to 10 degrees forward,
// elbows near a right angle, opening behind [E]. The captured sprint of the clip library keeps its knees low and leans like a start; it stays for what is below 5.5 m/s.
import { build, spline, sample } from './craft.js';

const LEG = [
  [0, 36, 1, 4, 24, 14],
  [0.05, 26, 1, 4, 34, 0],
  [0.1, 14, 1, 4, 38, -12],
  [0.16, -8, 1, 4, 28, 12],
  [0.21, -24, 1, 4, 16, 38],
  [0.28, -20, 2, 4, 50, 40],
  [0.38, 10, 3, 4, 112, 26],
  [0.5, 50, 3, 4, 132, 10],
  [0.61, 84, 2, 4, 116, 0],
  [0.69, 95, 1, 4, 94, -4],
  [0.79, 84, 1, 4, 58, -2],
  [0.9, 54, 1, 4, 24, 8],
];
const ARM = [
  [0, -44, 12, 10, 92],
  [0.08, -38, 12, 10, 88],
  [0.24, 0, 10, 6, 74],
  [0.42, 48, 8, -2, 96],
  [0.5, 58, 8, -4, 104],
  [0.58, 52, 8, -2, 102],
  [0.74, 4, 10, 6, 82],
  [0.9, -38, 12, 10, 92],
]; // the arm of the same side: back when its foot lands
const cycle = (K) =>
  spline([...K.slice(-3).map(([t, ...v]) => [t - 1, ...v]), ...K, ...K.slice(0, 4).map(([t, ...v]) => [t + 1, ...v])]);
const L = cycle(LEG),
  A = cycle(ARM),
  P = Math.PI;
let u = 0;
const side = (S, i, off) => {
  let t = u + off;
  t -= Math.floor(t);
  return sample(S, t, i);
};
const at = (k, i) => {
  if (k === 'lLeg') return side(L, i, 0);
  if (k === 'rLeg') return side(L, i, 0.5);
  if (k === 'lArm') return side(A, i, 0);
  if (k === 'rArm') return side(A, i, 0.5);
  if (k === 'turn')
    return i === 0
      ? 7 + 1.5 * Math.cos(4 * P * (u - 0.2))
      : i === 1
        ? -3.5 * Math.cos(2 * P * (u - 0.1))
        : 8 * Math.cos(2 * P * (u + 0.02)) * -1;
  if (k === 'spine') return i === 0 ? 4 : i === 1 ? 3 * Math.cos(2 * P * (u - 0.1)) : 15 * Math.cos(2 * P * (u + 0.02));
  return 0;
};
export function sprint(rig, S, phase, grade = 0) {
  u = phase - Math.floor(phase);
  build(rig, at, S);
  S.p[0] = -0.012 * Math.cos(2 * P * (u - 0.1));
  S.p[1] = 0.935 - Math.min(0.13, Math.max(0, grade) * 0.42) - 0.03 * Math.cos(4 * P * (u - 0.1));
  S.p[2] = 0.02;
  return S;
} // uphill the hips stay lower: the foot behind him is lower too
