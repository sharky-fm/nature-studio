// How he hangs under a parachute (the pose of body.state 'chute', js/move/chute.js): sitting a little in the harness, hands up on the toggles,
// a toggle pulled down in a turn, both down to the hips in a flare, legs together and ready as the ground comes up; his body swings under
// the canopy as the rules say. The canopy and its lines are js/anim/chute-look.js.
//   case 'chute': return chutePose(performer, body);     → the source of the Performer: S in the frame of the body, +X left, +Y up, +Z ahead
// Reads body.trick: { open, bank, brake, riser, flare, swing: { p, r }, agl } and nothing else; writes P.S only.
import { aim, turn } from './ik.js';
import { qaxis, qmul, qnorm, clamp } from './quat.js';

const { sin, max, min, sqrt } = Math;
const Q = new Float64Array(4),
  Q2 = new Float64Array(4),
  TILT = new Float64Array(4);

const HANG = 0.95, // m: his hips over body.pos
  SIT = 0.32; // how far the harness folds him at the hips (0 standing, 1 seated)

// where a hand is, from up on the toggle (0) over at the chest (0.5) to down at the hip (1): directions of upper arm and forearm (left arm; x mirrors)
const ARM = [
  [
    [0.32, 0.92, 0.06],
    [0.1, 0.95, 0.22],
  ],
  [
    [0.55, -0.05, 0.32],
    [0.05, 0.5, 0.7],
  ],
  [
    [0.3, -0.92, 0.12],
    [0.12, -0.75, 0.5],
  ],
];
const mix = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
function armAt(u) {
  u = clamp(u, 0, 1);
  const k = u < 0.5 ? 0 : 1,
    v = u < 0.5 ? u / 0.5 : (u - 0.5) / 0.5;
  return [mix(ARM[k][0], ARM[k + 1][0], v), mix(ARM[k][1], ARM[k + 1][1], v)];
}
function dir(rig, S, G, bone, x, y, z) {
  const l = sqrt(x * x + y * y + z * z) || 1;
  aim(rig, S, G, bone, x / l, y / l, z / l, 1);
}

export function chutePose(P, b) {
  const rig = P.rig,
    T =
      b.trick?.kind === 'chute'
        ? b.trick
        : { open: 1, bank: 0, brake: 0, riser: 0, flare: 0, swing: { p: 0, r: 0 }, agl: 9 },
    S = P.S,
    G = P.GS,
    B = rig.b,
    t = P.t || 0;
  S.r.set(rig.restR);
  S.p.set(rig.restT.subarray(3, 6));
  rig.fk(S, G);
  const open = clamp(T.open ?? 1, 0, 1),
    ready = clamp(1 - ((T.agl ?? 9) - 1.2) / 3, 0, 1), // the ground comes: legs down and together
    sway = sin(t * 1.7) * 0.03;
  // ---- the back a little round, the head looks where he flies and a little down
  qaxis(Q, 0, 1, 0, 0, 0.08);
  turn(rig, S, G, B.spine1, Q);
  rig.fk(S, G);
  qaxis(Q, 0, 1, 0, 0, 0.18 + 0.12 * ready);
  turn(rig, S, G, B.neck, Q);
  rig.fk(S, G);
  // ---- arms: each pulls its toggle as far as the brakes, the turn and the flare ask; with W the hands go up the front risers
  const pull = (side) =>
    clamp(0.5 * (T.brake || 0) + (T.flare || 0) + max(0, side * (T.bank || 0)) * 0.75, 0, 1) * open;
  for (const [s, up, fore] of [
    [1, B.lUpperArm, B.lForeArm],
    [-1, B.rUpperArm, B.rForeArm],
  ]) {
    const u = pull(s === 1 ? -1 : 1), // the left hand pulls for a left turn (bank < 0)
      [a, f] = armAt(u),
      high = (T.riser || 0) * (1 - u) * 0.25;
    dir(rig, S, G, up, a[0] * s, a[1], a[2] + high);
    rig.fk(S, G);
    dir(rig, S, G, fore, f[0] * s, f[1], f[2] + high);
    rig.fk(S, G);
  }
  // ---- legs: hanging in the harness, a little seated; straight down and together as he comes in to land
  const sit = SIT * (1 - ready) * open;
  for (const [s, th, sh] of [
    [1, B.lThigh, B.lShin],
    [-1, B.rThigh, B.rShin],
  ]) {
    const spread = 0.1 * (1 - ready),
      swing = sway * s;
    dir(rig, S, G, th, spread * s, -1, sit * 1.1 + 0.05 + swing);
    rig.fk(S, G);
    dir(rig, S, G, sh, spread * 0.6 * s, -1, -0.12 + 0.05 * ready - swing * 0.5);
    rig.fk(S, G);
  }
  // ---- his whole body as it swings under the canopy (rad): forward swing leans him back, the swing out of a turn tilts him
  const sw = T.swing || { p: 0, r: 0 };
  qaxis(Q, 0, 1, 0, 0, -(sw.p || 0) * 0.9 - 0.06 * open);
  qaxis(Q2, 0, 0, 0, 1, -(sw.r || 0));
  qmul(TILT, 0, Q2, 0, Q, 0);
  qmul(S.r, 4, TILT, 0, S.r, 4);
  qnorm(S.r, 4);
  S.p[0] = 0;
  S.p[1] = HANG;
  S.p[2] = 0;
  return { key: 'chute', feet: 'free', blend: min(0.7, 0.35 + 0.35 * (1 - open)), own() {} };
}
