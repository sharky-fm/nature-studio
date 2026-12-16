// Arms and legs that reach a point: two bones and a hinge, solved exactly. The limb keeps the plane it already bends in, so
// a knee never goes to the other side; lengths never change. Everything works on a Pose and its Globals (js/anim/skeleton.js).
import { qmul, qmulInv, qrot, qbetween, qaxis, qnorm, clamp, ramp } from './quat.js';

const Q = new Float64Array(4),
  V = new Float64Array(3),
  W = new Float64Array(3),
  FLEX = 0.03; // FLEX: the least bend of a knee or elbow (rad)

// G of bones a, b, c (a chain, parents first) from P and G of a's parent
export function refresh(rig, P, G, chain) {
  for (let n = 0; n < chain.length; n++) {
    const i = chain[n],
      a = rig.parents[i];
    qrot(G.p, i * 3, G.q, a * 4, rig.restT, i * 3);
    for (let j = 0; j < 3; j++) G.p[i * 3 + j] += G.p[a * 3 + j];
    qmul(G.q, i * 4, G.q, a * 4, P.r, i * 4);
  }
}
// Turns bone `i` (and all that hangs on it) by the world-space turn q; G of i is put right, its children are not
export function turn(rig, P, G, i, q, qi = 0) {
  const k = i * 4;
  qmul(G.q, k, q, qi, G.q, k);
  qnorm(G.q, k);
  qmulInv(P.r, k, G.q, rig.parents[i] * 4, G.q, k);
}
// sets the world-space turn of bone i
export function setWorld(rig, P, G, i, q, qi = 0) {
  const k = i * 4;
  for (let j = 0; j < 4; j++) G.q[k + j] = q[qi + j];
  qmulInv(P.r, k, G.q, rig.parents[i] * 4, G.q, k);
}
// points bone i (its own +Y) along a world direction, by the smallest turn
export function aim(rig, P, G, i, x, y, z, share = 1) {
  V[0] = 0;
  V[1] = 1;
  V[2] = 0;
  qrot(V, 0, G.q, i * 4, V, 0);
  qbetween(Q, 0, V[0], V[1], V[2], x, y, z);
  if (share < 1) {
    Q[0] *= share;
    Q[1] *= share;
    Q[2] *= share;
    Q[3] = 1 - share + Q[3] * share;
    qnorm(Q, 0);
  }
  turn(rig, P, G, i, Q);
}

// The end of the chain [upper, lower, end] to (x, y, z). reach: longest share of the limb used (0.998: never quite straight).
// pole: [x, y, z, share], a world direction the middle joint should point to. → how far the target is out of reach (m, 0 = reached)
export function reach(rig, P, G, chain, x, y, z, { max = 0.9985, pole = null, firm = false } = {}) {
  const [a, b, c] = chain,
    L1 = rig.restT[b * 3 + 1],
    L2 = rig.restT[c * 3 + 1],
    hx = G.p[a * 3],
    hy = G.p[a * 3 + 1],
    hz = G.p[a * 3 + 2],
    dx = x - hx,
    dy = y - hy,
    dz = z - hz,
    far = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
  const d = clamp(far, Math.abs(L1 - L2) + 0.08, (L1 + L2) * max),
    want = Math.max(FLEX, Math.acos(clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1)));
  for (let n = 0; n < 2; n++) {
    // the hinge: its own X axis. Twice, because a real knee's axis is not exactly square to the bones
    refresh(rig, P, G, [b, c]);
    let ax = G.p[c * 3] - hx,
      ay = G.p[c * 3 + 1] - hy,
      az = G.p[c * 3 + 2] - hz;
    let now = Math.acos(clamp((ax * ax + ay * ay + az * az - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
    if (P.r[b * 4] * P.r[b * 4 + 3] < -0.01) now = -now; // a blend can leave a knee bent the wrong way: from there it is farther, and not folded the other way
    if (Math.abs(want - now) < 1e-5) break;
    qaxis(Q, 0, 1, 0, 0, want - now);
    qmul(P.r, b * 4, P.r, b * 4, Q, 0);
    qnorm(P.r, b * 4);
  }
  refresh(rig, P, G, [b, c]);
  qbetween(Q, 0, G.p[c * 3] - hx, G.p[c * 3 + 1] - hy, G.p[c * 3 + 2] - hz, dx, dy, dz);
  turn(rig, P, G, a, Q);
  refresh(rig, P, G, [b, c]);
  if (pole && pole[3] > 0) {
    // round the line from the first joint to the target; a joint that points the opposite way stays (either way round would do, so it would flicker), unless firm: the caller keeps the pole steady)
    const ux = dx / far,
      uy = dy / far,
      uz = dz / far,
      kx = G.p[b * 3] - hx,
      ky = G.p[b * 3 + 1] - hy,
      kz = G.p[b * 3 + 2] - hz,
      k = kx * ux + ky * uy + kz * uz,
      p = pole[0] * ux + pole[1] * uy + pole[2] * uz;
    V[0] = kx - ux * k;
    V[1] = ky - uy * k;
    V[2] = kz - uz * k;
    W[0] = pole[0] - ux * p;
    W[1] = pole[1] - uy * p;
    W[2] = pole[2] - uz * p;
    const s = ux * (V[1] * W[2] - V[2] * W[1]) + uy * (V[2] * W[0] - V[0] * W[2]) + uz * (V[0] * W[1] - V[1] * W[0]),
      co = V[0] * W[0] + V[1] * W[1] + V[2] * W[2];
    if (Math.abs(s) + Math.abs(co) > 1e-7) {
      const a = Math.atan2(s, co);
      qaxis(Q, 0, ux, uy, uz, a * pole[3] * (firm ? 1 : 1 - ramp(Math.abs(a), 2.1, Math.PI)));
      turn(rig, P, G, a, Q);
      refresh(rig, P, G, [b, c]);
    }
  }
  return Math.max(0, far - (L1 + L2) * max);
}
