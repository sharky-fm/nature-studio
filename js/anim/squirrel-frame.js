// Small arithmetic on three numbers (Float64Array) and turns from axes, for the squirrel's body and tail. Every function writes into its first argument and returns it.
import { qnorm } from './quat.js';
const { sqrt, abs } = Math;
export const V = (x = 0, y = 0, z = 0) => new Float64Array([x, y, z]),
  Q4 = () => new Float64Array([0, 0, 0, 1]);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  set = (o, x, y, z) => {
    o[0] = x;
    o[1] = y;
    o[2] = z;
    return o;
  },
  len = (a) => sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export const unit = (o) => {
    const n = 1 / (len(o) || 1e-9);
    o[0] *= n;
    o[1] *= n;
    o[2] *= n;
    return o;
  },
  cross = (o, a, b) => set(o, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
export const add = (o, a, k) => {
    o[0] += a[0] * k;
    o[1] += a[1] * k;
    o[2] += a[2] * k;
    return o;
  },
  dist = (a, b) => sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2),
  mix = (o, a, b, t) => set(o, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
export const square = (o, n) => add(o, n, -dot(o, n)); // what of o is at right angles to the unit vector n
const fx = V(),
  fz = V(),
  fv = V();
// the turn with +Y along y and +Z as near to z as can be
export function frame(o, i, y, z) {
  const Y = unit(set(fv, y[0], y[1], y[2]));
  cross(fx, Y, z);
  if (dot(fx, fx) < 1e-12) cross(fx, Y, abs(Y[0]) < 0.9 ? set(fz, 1, 0, 0) : set(fz, 0, 0, 1));
  unit(fx);
  cross(fz, fx, Y);
  return fromAxes(o, i, fx, Y, fz);
}
export function fromAxes(o, n, X, Y, Z) {
  const a = X[0],
    b = Y[0],
    c = Z[0],
    d = X[1],
    e = Y[1],
    f = Z[1],
    g = X[2],
    h = Y[2],
    i = Z[2],
    t = a + e + i;
  if (t > 0) {
    const s = 0.5 / sqrt(t + 1);
    o[n + 3] = 0.25 / s;
    o[n] = (h - f) * s;
    o[n + 1] = (c - g) * s;
    o[n + 2] = (d - b) * s;
  } else if (a > e && a > i) {
    const s = 2 * sqrt(1 + a - e - i);
    o[n + 3] = (h - f) / s;
    o[n] = 0.25 * s;
    o[n + 1] = (b + d) / s;
    o[n + 2] = (c + g) / s;
  } else if (e > i) {
    const s = 2 * sqrt(1 + e - a - i);
    o[n + 3] = (c - g) / s;
    o[n] = (b + d) / s;
    o[n + 1] = 0.25 * s;
    o[n + 2] = (f + h) / s;
  } else {
    const s = 2 * sqrt(1 + i - a - e);
    o[n + 3] = (d - b) / s;
    o[n] = (c + g) / s;
    o[n + 1] = (f + h) / s;
    o[n + 2] = 0.25 * s;
  }
  return qnorm(o, n);
}
