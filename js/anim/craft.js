// A pose written down as angles, the way a coach would say it, and a movement as a few of them in time with a smooth curve
// through every angle. What no captured clip has (vaults, climb-ups, hanging) is made here; hands and feet that hold something
// are put there afterwards (js/anim/hold.js), so the angles only have to be about right.
//
//   const M = craft({ turn: [[0, 8], [0.3, 60]], lLeg: [[0, 30, 0, 0, 40, 0], ...], ... });      each row: [u, values...]; once, when the file loads
//   pose(rig, M, u, S, mirrored)                                                                 fills the pose S, in the frame of the body
//
// Degrees. Every channel has its own keys; one that is left out stays at 0.
//   hips   over the path of the rules (m), ahead of it, to his left      js/anim/moves.js puts the pelvis there
//   turn   pitch (forward +), roll (to his left +), yaw (to his left +)        the pelvis, and all that hangs on it
//   spine  flex (curl forward +), side (to his left +), twist (to his left +)  over three bones
//   lLeg, rLeg   hip flexion (knee up +), out to its side +, twist (toes out +), knee flexion, toes pointed +
//   lArm, rArm   shoulder flexion (hand forward and up +), out to its side +, twist (elbow out +), elbow flexion
//   shrug  both shoulders up +
// The limbs are seen from the pelvis (legs) and from the chest (arms): 0 is hanging straight down.
import { qmul, qmulInv, qaxis, qnorm } from './quat.js';
import { spline, along as sample } from '../move/athlete.js';
export { spline, sample };

const D = Math.PI / 180,
  SIZE = { hips: 3, turn: 3, spine: 3, lLeg: 5, rLeg: 5, lArm: 4, rArm: 4, shrug: 1 };
export function craft(K) {
  const M = {};
  for (const [k, size] of Object.entries(SIZE)) if (K[k]) M[k] = spline(K[k], size);
  return M;
}

const Q = new Float64Array(4),
  R = new Float64Array(4),
  T = new Float64Array(4),
  V = new Float64Array(4 * 80),
  CH = new Float64Array(4),
  FT = new Float64Array(4);
const LEG0 = new Float64Array([1, 0, 0, 0]),
  ARM0 = new Float64Array([0, 0, 1, 0]); // a thigh straight down, its knee bending backward; an upper arm straight down, its elbow bending forward (turns of half a circle about x, about z)
const euler = (q, p, r, y) => {
  qaxis(q, 0, 0, 1, 0, y * D);
  qaxis(Q, 0, 0, 0, 1, -r * D);
  qmul(q, 0, q, 0, Q, 0);
  qaxis(Q, 0, 1, 0, 0, p * D);
  return qmul(q, 0, q, 0, Q, 0);
};
const limb = (q, flex, out, twist, first) => {
  qaxis(q, 0, 1, 0, 0, -flex * D);
  qaxis(Q, 0, 0, 0, 1, out * D);
  qmul(q, 0, q, 0, Q, 0);
  qmul(q, 0, q, 0, first, 0);
  qaxis(Q, 0, 0, 1, 0, twist * D);
  return qmul(q, 0, q, 0, Q, 0);
};

// One moment as numbers: at(channel, i). pose() reads the curves, but anything that can say its angles can be posed
export function build(rig, at, S) {
  const B = rig.b,
    r = S.r;
  for (const i of rig.body) for (let j = 0; j < 4; j++) r[i * 4 + j] = rig.restR[i * 4 + j];
  // ---- pelvis and spine: V holds the turn of every bone done so far, in the frame of the body
  euler(R, at('turn', 0), at('turn', 1), at('turn', 2));
  qmul(r, 4, R, 0, rig.restR, 4);
  for (let j = 0; j < 4; j++) V[4 + j] = r[4 + j];
  for (let j = 0; j < 4; j++) CH[j] = R[j];
  euler(T, at('spine', 0) / 3, at('spine', 1) / 3, at('spine', 2) / 3);
  for (const i of [B.spine, B.spine1, B.chest]) {
    const a = rig.parents[i];
    qmul(V, i * 4, V, a * 4, rig.restR, i * 4);
    qmulInv(Q, 0, CH, 0, V, i * 4);
    qmul(CH, 0, CH, 0, T, 0);
    qmul(V, i * 4, CH, 0, Q, 0);
    qmulInv(r, i * 4, V, a * 4, V, i * 4);
    qnorm(r, i * 4);
  }
  for (const i of [B.neck, B.head]) qmul(V, i * 4, V, rig.parents[i] * 4, rig.restR, i * 4);
  for (const s of ['l', 'r']) {
    const sd = s === 'l' ? 1 : -1,
      L = s + 'Leg',
      A = s + 'Arm',
      [th, sh, ft] = rig.legs[s],
      [ua, fa] = rig.arms[s],
      cl = B[s + 'Clavicle'];
    // ---- leg
    limb(T, at(L, 0), sd * at(L, 1), -sd * at(L, 2), LEG0);
    qmul(V, th * 4, R, 0, T, 0);
    qmulInv(r, th * 4, V, 4, V, th * 4);
    qaxis(r, sh * 4, 1, 0, 0, Math.max(2, at(L, 3)) * D);
    const toe = at(L, 4);
    qaxis(Q, 0, 1, 0, 0, -toe * D);
    flat(rig, s);
    qmul(r, ft * 4, Q, 0, FT, 0);
    // ---- arm: the shoulder comes up with a hand that is over it
    const f = at(A, 0),
      out = at(A, 1),
      up = at('shrug', 0) + Math.max(0, f - 70) * 0.22 + Math.max(0, out - 60) * 0.2;
    qmul(V, cl * 4, V, B.chest * 4, rig.restR, cl * 4);
    if (up) {
      qmulInv(T, 0, CH, 0, V, cl * 4);
      qaxis(Q, 0, 0, 0, 1, sd * up * D);
      qmul(T, 0, Q, 0, T, 0);
      qmul(V, cl * 4, CH, 0, T, 0);
      qmulInv(r, cl * 4, V, B.chest * 4, V, cl * 4);
    }
    limb(T, f, sd * out, -sd * at(A, 2), ARM0);
    qmul(V, ua * 4, CH, 0, T, 0);
    qmulInv(r, ua * 4, V, cl * 4, V, ua * 4);
    qaxis(r, fa * 4, 1, 0, 0, Math.max(3, at(A, 3)) * D);
  }
  return S;
}
// the foot as it stands flat on the floor under a straight leg
const FLAT = {};
function flat(rig, s) {
  if (!FLAT[s]) {
    const G = { q: new Float64Array(rig.n * 4), p: new Float64Array(rig.n * 3) };
    rig.fk({ r: rig.restR, p: rig.restT.subarray(3, 6) }, G);
    FLAT[s] = qmulInv(new Float64Array(4), 0, LEG0, 0, G.q, rig.legs[s][2] * 4);
  }
  FT.set(FLAT[s]);
  return FT;
}
let AT = null;
const U = { M: null, u: 0 },
  SIGN = { turn: [1, -1, -1], spine: [1, -1, -1] },
  read = (k, i) => {
    const M = U.M[k];
    return M ? sample(M, U.u, i) : 0;
  };
const other = (k) => (k[0] === 'l' ? 'r' : k[0] === 'r' ? 'l' : k[0]) + k.slice(1),
  swap = (k, i) => (SIGN[k] ? SIGN[k][i] * read(k, i) : k === 'shrug' ? read(k, i) : read(other(k), i));
export function pose(rig, M, u, S, mirrored = false) {
  U.M = M;
  U.u = u;
  return build(rig, mirrored ? swap : read, S);
}
