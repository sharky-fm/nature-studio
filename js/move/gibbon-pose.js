// The simplest gibbon: from body.gib to the places of his joints, two-bone arms and legs, nothing captured or painted. It stands in
// while the real figure (js/anim/gibbon.js) loads or when it cannot, and the tests and the filmstrips (tools/anim/film_gibbon.mjs) look at it.
//   const P = new GibbonPose();   P.step(body, dt, snap)  → P.J = { hips, chest, neck, head, lSh, lEl, lHa, rSh, ..., lHip, lKn, lFt, ... }, each { x, y, z }
import { GIBBON } from './gibbon-size.js';

const G = GIBBON,
  NAMES = [
    'hips',
    'chest',
    'neck',
    'head',
    'lSh',
    'lEl',
    'lHa',
    'rSh',
    'rEl',
    'rHa',
    'lHip',
    'lKn',
    'lFt',
    'rHip',
    'rKn',
    'rFt',
  ],
  UP = G.arm.upper,
  LOW = G.arm.fore + G.arm.hand,
  TH = G.leg.thigh,
  SH = G.leg.shin + G.leg.sole;
export const BONES = [
  ['hips', 'chest', 0.085],
  ['chest', 'neck', 0.095],
  ['neck', 'head', 0.055],
  ['lSh', 'lEl', 0.034],
  ['lEl', 'lHa', 0.026],
  ['rSh', 'rEl', 0.034],
  ['rEl', 'rHa', 0.026],
  ['lHip', 'lKn', 0.045],
  ['lKn', 'lFt', 0.03],
  ['rHip', 'rKn', 0.045],
  ['rKn', 'rFt', 0.03],
];
const v = () => ({ x: 0, y: 0, z: 0 }),
  cl = (x, a, b) => Math.max(a, Math.min(b, x));
// the middle joint of two bones from a to b, bent toward (px, py, pz); b is drawn in when it is too far
function bend(a, b, l1, l2, px, py, pz, m) {
  let dx = b.x - a.x,
    dy = b.y - a.y,
    dz = b.z - a.z;
  const D = Math.hypot(dx, dy, dz) || 1e-6,
    d = cl(D, Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.002);
  dx /= D;
  dy /= D;
  dz /= D;
  b.x = a.x + dx * d;
  b.y = a.y + dy * d;
  b.z = a.z + dz * d;
  const q = (l1 * l1 - l2 * l2 + d * d) / (2 * d),
    h = Math.sqrt(Math.max(0, l1 * l1 - q * q)),
    k = px * dx + py * dy + pz * dz;
  px -= k * dx;
  py -= k * dy;
  pz -= k * dz;
  const n = Math.hypot(px, py, pz) || 1;
  m.x = a.x + dx * q + (px / n) * h;
  m.y = a.y + dy * q + (py / n) * h;
  m.z = a.z + dz * q + (pz / n) * h;
}
export class GibbonPose {
  constructor() {
    this.J = Object.fromEntries(NAMES.map((n) => [n, v()]));
    this.free = [v(), v()];
    this.paw = [v(), v()];
  } // free, paw: where the hands and feet that hold nothing are, from the hips
  step(b, dt = 1 / 60, snap = false) {
    const g = b.gib,
      J = this.J,
      u = g.up,
      f = g.face,
      rx = f.y * u.z - f.z * u.y,
      ry = f.z * u.x - f.x * u.z,
      rz = f.x * u.y - f.y * u.x,
      H = J.hips;
    H.x = b.pos.x;
    H.y = b.pos.y + G.hip;
    H.z = b.pos.z;
    const on = (o, a, c, d) => {
        o.x = H.x + u.x * a + rx * c + f.x * d;
        o.y = H.y + u.y * a + ry * c + f.y * d;
        o.z = H.z + u.z * a + rz * c + f.z * d;
        return o;
      },
      ease = snap ? 1 : 1 - Math.exp(-14 * dt),
      walk = g.gait === 'walk' || g.gait === 'stand',
      sp = Math.hypot(b.vel.x, b.vel.z);
    on(J.chest, G.trunk * 0.6, 0, 0);
    on(J.neck, G.trunk + 0.02, 0, 0);
    on(J.lSh, G.trunk, -G.shoulders / 2, 0);
    on(J.rSh, G.trunk, G.shoulders / 2, 0);
    on(J.lHip, 0, -G.hips / 2, 0);
    on(J.rHip, 0, G.hips / 2, 0);
    const wx = Math.sin(g.way),
      wz = Math.cos(g.way),
      up = G.neck + G.head / 2;
    J.head.x = J.neck.x + u.x * up * 0.9 + wx * 0.03;
    J.head.y = J.neck.y + u.y * up * 0.9 + 0.01;
    J.head.z = J.neck.z + u.z * up * 0.9 + wz * 0.03; // he looks where he goes
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1,
        h = g.hand[i],
        S = i ? J.rSh : J.lSh,
        E = i ? J.rEl : J.lEl,
        A = i ? J.rHa : J.lHa,
        F = this.free[i],
        T = { x: 0, y: 0, z: 0 };
      if (h.on) {
        A.x = h.x;
        A.y = h.y;
        A.z = h.z;
        F.x = A.x - H.x;
        F.y = A.y - H.y;
        F.z = A.z - H.z;
      } else {
        if (g.next && g.next.i === i) {
          const n = g.next,
            k = cl(1 - (n.in - 0.1) / 0.5, 0, 1),
            d = Math.hypot(n.x - S.x, n.y - S.y, n.z - S.z) || 1,
            q = Math.min(d, 0.35 + 0.4 * k) / d;
          on(A, 0.5, s * 0.2, 0.25);
          T.x = A.x * (1 - k) + (S.x + (n.x - S.x) * q) * k;
          T.y = A.y * (1 - k) + (S.y + (n.y - S.y) * q) * k;
          T.z = A.z * (1 - k) + (S.z + (n.z - S.z) * q) * k;
        } else if (walk) {
          on(T, G.trunk + 0.42 - 0.25 * g.crouch * 2, s * 0.42, 0.12);
        } else if (g.gait === 'hang') on(T, -0.12, s * 0.2, 0.1);
        else on(T, G.trunk + 0.1, s * 0.38, 0.3);
        F.x += (T.x - H.x - F.x) * ease;
        F.y += (T.y - H.y - F.y) * ease;
        F.z += (T.z - H.z - F.z) * ease;
        A.x = H.x + F.x;
        A.y = H.y + F.y;
        A.z = H.z + F.z;
      }
      bend(
        S,
        A,
        UP,
        LOW,
        rx * s * 0.7 - f.x * 0.5 - u.x * 0.6,
        ry * s * 0.7 - f.y * 0.5 - u.y * 0.6,
        rz * s * 0.7 - f.z * 0.5 - u.z * 0.6,
        E,
      );
      const L = i ? J.rHip : J.lHip,
        K = i ? J.rKn : J.lKn,
        P = i ? J.rFt : J.lFt,
        p = g.foot[i],
        W = this.paw[i];
      if (p.on) {
        P.x = p.x;
        P.y = p.y + (walk ? p.r : 0);
        P.z = p.z;
        if (g.gait === 'climb') {
          const d = Math.hypot(p.x - H.x, p.z - H.z) || 1;
          P.x -= ((p.x - H.x) / d) * p.r;
          P.z -= ((p.z - H.z) / d) * p.r;
        }
        W.x = P.x - H.x;
        W.y = P.y - H.y;
        W.z = P.z - H.z;
      } else {
        if (walk) {
          const a = (b.ph || 0) + (i ? Math.PI : 0),
            k = cl(sp / 1.2, 0, 1),
            st = (0.14 + 0.045 * sp) * k;
          T.x = L.x + wx * Math.sin(a) * st;
          T.y = b.pos.y + Math.max(0, Math.cos(a)) * 0.09 * k;
          T.z = L.z + wz * Math.sin(a) * st;
        } else {
          const lift =
            g.gait === 'brach' || g.gait === 'fly'
              ? 0.12 + 0.13 * Math.max(0, g.arc) + (g.gait === 'fly' ? 0.08 : 0)
              : 0;
          T.x = L.x - u.x * (0.36 - lift) + (wx * 0.75 + f.x * 0.25) * lift * 1.2;
          T.y = L.y - u.y * (0.36 - lift);
          T.z = L.z - u.z * (0.36 - lift) + (wz * 0.75 + f.z * 0.25) * lift * 1.2;
        }
        const e = walk ? 1 : ease;
        W.x += (T.x - H.x - W.x) * e;
        W.y += (T.y - H.y - W.y) * e;
        W.z += (T.z - H.z - W.z) * e;
        P.x = H.x + W.x;
        P.y = H.y + W.y;
        P.z = H.z + W.z;
      }
      const q = walk ? 1 : 0.8;
      bend(
        L,
        P,
        TH,
        SH,
        wx * q + f.x * (1 - q) + rx * s * 0.25,
        0.25 + ry * s * 0.25,
        wz * q + f.z * (1 - q) + rz * s * 0.25,
        K,
      );
    }
    return J;
  }
}
