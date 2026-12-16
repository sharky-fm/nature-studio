// The picture of the way up a round rock (js/move/traverse.js, from lineOf on): the hips over the line the rules give, the trunk along the slope, palms flat on it with
// the fingers up, the balls of the feet under the hips with narrow knees; a hand and the other foot go on together. Returns what Performer.source wants.
import { lineOf, slabHips, slabHolds, slabPitch } from '../move/traverse.js';
import { clamp, smooth, lerp } from './quat.js';

const H = {},
  HOLDS = new WeakMap();
// a place on the rock, `side` metres to the left of the line → { p, up: the way up the slope, n: out of the rock }
function spot(L, s, side) {
  const { R, h, g0, dx, dz } = L,
    q = L.at(s);
  let r = q.r;
  const most = Math.sqrt(Math.max(0, (0.985 * R) ** 2 - side * side));
  if (r > most) r = most;
  const c = Math.hypot(r, side) / R,
    y = g0 + h * Math.sqrt(Math.max(0, 1 - c * c));
  const x = -dx * r + dz * side,
    z = -dz * r - dx * side,
    n = [x / (R * R), (y - g0) / (h * h), z / (R * R)],
    l = Math.hypot(...n) || 1;
  for (let j = 0; j < 3; j++) n[j] /= l;
  const k = dx * n[0] + dz * n[2],
    up = [dx - n[0] * k, -n[1] * k, dz - n[2] * k],
    m = Math.hypot(...up) || 1;
  return { p: [L.cx + x, y, L.cz + z], up: up.map((v) => v / m), n, slope: q.slope };
}
export function slabPose(P, b, A, u) {
  const L = lineOf(A),
    S = P.S,
    s = Math.sin(b.yaw),
    c = Math.cos(b.yaw),
    q = slabHips(A, u, H),
    x = L.cx - L.dx * q.r - b.pos.x,
    z = L.cz - L.dz * q.r - b.pos.z;
  let G = HOLDS.get(A);
  if (!G) {
    HOLDS.set(A, (G = slabHolds(A)));
    P.plans++;
  }
  const v = clamp((u - A.ua) / (1 - A.ua), 0, 1),
    on = smooth(u / A.ua),
    up = smooth((v - 0.6) / 0.4),
    k = A.foot === 'l' ? 1 : -1;
  P.clips.sample('climb_rungs', 1.1, S);
  S.p[0] = c * x - s * z + 0.035 * on * Math.sin(v * Math.PI * 2) * k;
  S.p[1] = q.y - b.pos.y;
  S.p[2] = s * x + c * z;
  const pitch = slabPitch(A, u),
    ta = A.T,
    pins = [];
  // the foot he comes off stays on the ground until the other one is on the rock
  for (const f of ['l', 'r']) {
    const foot = f + 'Foot',
      hand = f + 'Hand',
      F = along(L, G[foot], u, ta, 0.1, true),
      K = along(L, G[hand], u, ta, 0.07, false, L.sa + L.way * v * (1.2 - 0.2 * v), v);
    if (F && F.w > 0.01)
      pins.push({
        limb: foot,
        foot: true,
        wall: true,
        toes: clamp(F.slope * 0.72, 0.15, 0.85),
        out: 1.6 * (1 - up) + 0.3,
        p: F.p,
        n: [-s, -c],
        w: F.w,
        yaw: Math.atan2(L.dx, L.dz),
      });
    else if (f === A.foot && u < A.ua * 1.05)
      pins.push({
        limb: foot,
        foot: true,
        p: [
          A.from.x + L.dx * 0.06 + L.dz * 0.09 * (f === 'l' ? 1 : -1),
          A.from.y,
          A.from.z + L.dz * 0.06 - L.dx * 0.09 * (f === 'l' ? 1 : -1),
        ],
        w: 1 - smooth((u / A.ua - 0.7) / 0.35),
        yaw: Math.atan2(L.dx, L.dz),
      });
    if (K && K.w > 0.01) pins.push({ limb: hand, p: K.p, up: K.up, n3: K.n, w: K.w });
  }
  return {
    key: 'slab' + P.plans,
    feet: 'free',
    blend: 0.16,
    over: 1,
    quickFoot: true,
    quick: 0.07,
    tilt: [pitch, 0.04 * Math.sin(v * Math.PI * 2) * k * on],
    pins,
  };
}
// where a limb is now: on its place, or on the way to the next one, a little off the rock
function along(L, list, u, T, lift, foot, here = 0, v = 0) {
  if (!list.length) return null;
  const reach = 0.13 / T,
    wide = 0.36 / T;
  let i = 0;
  while (i < list.length - 1 && u > list[i].to) i++;
  const a = list[i],
    was = list[i - 1];
  if (was && u < a.from) {
    const x = clamp((u - was.to) / Math.max(1e-3, a.from - was.to), 0, 1),
      q = spot(L, lerp(was.s, a.s, smooth(x)), a.side),
      o = lift * Math.sin(Math.PI * x) * (a.from - was.to > wide ? 1.6 : 1);
    q.p = q.p.map((v, j) => v + q.n[j] * o);
    q.w = 1;
    return q;
  }
  if (!foot && u > a.to && v < 0.8) {
    const x = smooth((u - a.to) / (0.2 / T)),
      q = spot(L, lerp(a.s, Math.max(a.s, Math.min(here + 0.5, L.s1 + 0.3)), x), a.side);
    q.p = q.p.map((c, j) => c + q.n[j] * 0.12 * x);
    q.w = 1 - smooth((v - 0.5) / 0.3);
    return q;
  } // nothing more to hold: it stays ready over the rock while he stands up
  const q = spot(L, a.s, a.side);
  q.w =
    smooth((u - a.from + reach) / reach) *
    (a.to > 1 ? 1 : smooth((a.to + reach * (foot ? 1 : 1.6) - u) / (reach * (foot ? 1 : 1.6))));
  return q;
}
