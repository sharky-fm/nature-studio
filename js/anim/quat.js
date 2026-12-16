// Rotation arithmetic on flat arrays: no objects, nothing allocated. Quaternions are x, y, z, w. Every function writes into
// `o` from place `i` on and returns o; o may be one of the inputs.
const { sqrt, abs, sin, cos, acos, atan2, max, min } = Math;

export function qmul(o, i, a, ai, b, bi) {
  const ax = a[ai],
    ay = a[ai + 1],
    az = a[ai + 2],
    aw = a[ai + 3],
    bx = b[bi],
    by = b[bi + 1],
    bz = b[bi + 2],
    bw = b[bi + 3];
  o[i] = aw * bx + ax * bw + ay * bz - az * by;
  o[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[i + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
  return o;
}
// conj(a) * b
export function qmulInv(o, i, a, ai, b, bi) {
  const ax = -a[ai],
    ay = -a[ai + 1],
    az = -a[ai + 2],
    aw = a[ai + 3],
    bx = b[bi],
    by = b[bi + 1],
    bz = b[bi + 2],
    bw = b[bi + 3];
  o[i] = aw * bx + ax * bw + ay * bz - az * by;
  o[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[i + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
  return o;
}
export function qrot(o, i, q, qi, v, vi) {
  const x = q[qi],
    y = q[qi + 1],
    z = q[qi + 2],
    w = q[qi + 3],
    a = v[vi],
    b = v[vi + 1],
    c = v[vi + 2];
  const tx = 2 * (y * c - z * b),
    ty = 2 * (z * a - x * c),
    tz = 2 * (x * b - y * a);
  o[i] = a + w * tx + y * tz - z * ty;
  o[i + 1] = b + w * ty + z * tx - x * tz;
  o[i + 2] = c + w * tz + x * ty - y * tx;
  return o;
}
export function qrotInv(o, i, q, qi, v, vi) {
  const x = -q[qi],
    y = -q[qi + 1],
    z = -q[qi + 2],
    w = q[qi + 3],
    a = v[vi],
    b = v[vi + 1],
    c = v[vi + 2];
  const tx = 2 * (y * c - z * b),
    ty = 2 * (z * a - x * c),
    tz = 2 * (x * b - y * a);
  o[i] = a + w * tx + y * tz - z * ty;
  o[i + 1] = b + w * ty + z * tx - x * tz;
  o[i + 2] = c + w * tz + x * ty - y * tx;
  return o;
}
export function qnorm(o, i) {
  const n = 1 / (sqrt(o[i] * o[i] + o[i + 1] * o[i + 1] + o[i + 2] * o[i + 2] + o[i + 3] * o[i + 3]) || 1);
  o[i] *= n;
  o[i + 1] *= n;
  o[i + 2] *= n;
  o[i + 3] *= n;
  return o;
}
// from a to b by t along the short way, straight and then normalised: good for the small steps between keys and for blends
export function qlerp(o, i, a, ai, b, bi, t) {
  const d = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3],
    u = d < 0 ? -t : t,
    s = 1 - t;
  o[i] = a[ai] * s + b[bi] * u;
  o[i + 1] = a[ai + 1] * s + b[bi + 1] * u;
  o[i + 2] = a[ai + 2] * s + b[bi + 2] * u;
  o[i + 3] = a[ai + 3] * s + b[bi + 3] * u;
  return qnorm(o, i);
}
export function qaxis(o, i, x, y, z, angle) {
  const s = sin(angle / 2);
  o[i] = x * s;
  o[i + 1] = y * s;
  o[i + 2] = z * s;
  o[i + 3] = cos(angle / 2);
  return o;
}
// the smallest turn that takes direction a to direction b (any lengths)
export function qbetween(o, i, ax, ay, az, bx, by, bz) {
  const n = 1 / (sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz)) || 1),
    d = (ax * bx + ay * by + az * bz) * n;
  if (d < -0.99999) {
    if (abs(ax) < 0.9 * sqrt(ax * ax + ay * ay + az * az)) {
      o[i] = 0;
      o[i + 1] = -az;
      o[i + 2] = ay;
    } else {
      o[i] = az;
      o[i + 1] = 0;
      o[i + 2] = -ax;
    }
    o[i + 3] = 0;
    return qnorm(o, i);
  }
  o[i] = (ay * bz - az * by) * n;
  o[i + 1] = (az * bx - ax * bz) * n;
  o[i + 2] = (ax * by - ay * bx) * n;
  o[i + 3] = 1 + d;
  return qnorm(o, i);
}
// as an axis times an angle (rad), the short way round; and back
export function qlog(o, i, q, qi) {
  const s = q[qi + 3] < 0 ? -1 : 1,
    x = q[qi] * s,
    y = q[qi + 1] * s,
    z = q[qi + 2] * s,
    n = sqrt(x * x + y * y + z * z),
    k = n > 1e-7 ? (2 * atan2(n, q[qi + 3] * s)) / n : 2;
  o[i] = x * k;
  o[i + 1] = y * k;
  o[i + 2] = z * k;
  return o;
}
export function qexp(o, i, x, y, z) {
  const a = sqrt(x * x + y * y + z * z),
    k = a > 1e-7 ? sin(a / 2) / a : 0.5;
  o[i] = x * k;
  o[i + 1] = y * k;
  o[i + 2] = z * k;
  o[i + 3] = cos(a / 2);
  return o;
}
export function qangle(a, ai, b, bi) {
  return 2 * acos(min(1, abs(a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3])));
}
// a share t of the turn q
export function qpart(o, i, q, qi, t) {
  const s = q[qi + 3] < 0 ? -1 : 1;
  o[i] = q[qi] * s * t;
  o[i + 1] = q[qi + 1] * s * t;
  o[i + 2] = q[qi + 2] * s * t;
  o[i + 3] = 1 - t + q[qi + 3] * s * t;
  return qnorm(o, i);
}

export const clamp = (x, a, b) => max(a, min(b, x));
export const smooth = (x) => {
  x = x < 0 ? 0 : x > 1 ? 1 : x;
  return x * x * (3 - 2 * x);
};
export const ramp = (x, a, b) => smooth((x - a) / (b - a));
export const wrap = (a) => atan2(sin(a), cos(a));
export const lerp = (a, b, t) => a + (b - a) * t;
