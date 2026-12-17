// Skeletal poses for Skydive Mode and Aerial Tricks (the slide downhill is in js/anim/slide.js).
// No DOM, no Three.js meshes: operates directly on Performer's Pose & Globals (js/anim/skeleton.js).
import { aim, turn } from './ik.js';
import { qmul, qrot, qaxis, qnorm, qlerp, clamp } from './quat.js';

const { sin, cos, sqrt, max, PI } = Math;
const Q = new Float64Array(4),
  Q2 = new Float64Array(4),
  TILT = new Float64Array(4),
  AXIS = new Float64Array(3);

const DIVE_SKIN = [
  ['hips', 0.1],
  ['chest', 0.1],
  ['head', 0.1],
  ['lHand', 0.03],
  ['rHand', 0.03],
  ['lFoot', 0.06],
  ['rFoot', 0.06],
  ['lShin', 0.05],
  ['rShin', 0.05],
]; // m round each part: what may not go into the ground in a dive

function norm3(x, y, z) {
  const l = sqrt(x * x + y * y + z * z) || 1;
  return [x / l, y / l, z / l];
}

function aimDir(rig, P, G, bone, x, y, z, share = 1) {
  const [nx, ny, nz] = norm3(x, y, z);
  aim(rig, P, G, bone, nx, ny, nz, share);
}

// ========================================================================= Skydive Pose
// Arched belly-to-earth spread-eagle pose with dynamic head-down dive, flat tracking flare,
// banking roll, aerodynamic limb flutter, and mid-fall aerobatics (flips, barrel roll, superman).
// In the frame of the body, for Performer.source: the Performer puts it in the world and blends in and out of it like any other movement.
export function skydivePose(P, b) {
  const rig = P.rig,
    T = b.trick?.kind === 'skydive' ? b.trick : { dive: 0, speed: 15 },
    S = P.S,
    G = P.GS,
    B = rig.b,
    t = P.t;

  const dive = clamp(T.dive || 0, -1, 1); // -1 flare .. 0 belly .. +1 steep dive
  const isSuper = T.aero?.axis === 'super' ? T.grab || 0 : 0;
  const up = clamp(T.stand || 0, 0, 1), // upright in the wind tunnel: going in and out, or C held
    to = (a, b) => a + (b - a) * up;
  const flutter = sin(t * 26) * 0.06 * clamp((T.speed || 15) / 28, 0.3, 1.2);
  const flutter2 = cos(t * 31) * 0.06 * clamp((T.speed || 15) / 28, 0.3, 1.2);

  // Start in clean body-local rest pose (+X left, +Y up, +Z forward)
  S.r.set(rig.restR);
  S.p.set(rig.restT.subarray(3, 6));
  rig.fk(S, G);

  // Arch spine backwards (opens chest toward ground in belly-to-earth skydiving!)
  const arch = (0.28 - 0.16 * dive) * (1 - 0.55 * isSuper) * (1 - 0.8 * up);
  qaxis(Q, 0, 1, 0, 0, -arch * 0.45);
  turn(rig, S, G, B.spine, Q);
  rig.fk(S, G);
  qaxis(Q, 0, 1, 0, 0, -arch * 0.55);
  turn(rig, S, G, B.spine1, Q);
  rig.fk(S, G);
  qaxis(Q, 0, 1, 0, 0, -arch * 0.45);
  turn(rig, S, G, B.chest, Q);
  rig.fk(S, G);

  // Head lifted up looking ahead along the flight path
  qaxis(Q, 0, 1, 0, 0, to(-0.52 + 0.15 * dive, 0.12));
  turn(rig, S, G, B.neck, Q);
  rig.fk(S, G);
  qaxis(Q, 0, 1, 0, 0, to(-0.35, 0));
  turn(rig, S, G, B.head, Q);
  rig.fk(S, G);

  // Arms: boxman spread-eagle -> swept back in dive -> stretched forward in Superman!
  const armSide = 0.88 - 0.38 * max(0, dive) - 0.58 * isSuper;
  const armUp = 0.28 - 0.55 * max(0, dive) + 0.68 * isSuper;
  const armBack = -0.32 - 0.22 * max(0, dive) + 0.32 * isSuper;
  aimDir(rig, S, G, B.lUpperArm, to(armSide, 0.95), to(armUp, 0.1) + flutter, to(armBack, 0.05));
  aimDir(rig, S, G, B.rUpperArm, -to(armSide, 0.95), to(armUp, 0.1) - flutter, to(armBack, 0.05));
  rig.fk(S, G);

  const foreSide = 0.36 - 0.15 * max(0, dive) - 0.25 * isSuper;
  const foreUp = 0.82 - 0.58 * max(0, dive) + 0.2 * isSuper;
  const foreFwd = 0.38 - 0.68 * max(0, dive) + 0.15 * isSuper;
  aimDir(rig, S, G, B.lForeArm, to(foreSide, 0.6), to(foreUp, 0.55) + flutter2, to(foreFwd, 0.4));
  aimDir(rig, S, G, B.rForeArm, -to(foreSide, 0.6), to(foreUp, 0.55) - flutter2, to(foreFwd, 0.4));
  rig.fk(S, G);

  // Legs: spread slightly wide with knees bent back (~50°) in classic skydive arch (straighter in dive/superman)
  const legSpread = 0.34 - 0.18 * max(0, dive) - 0.22 * isSuper;
  const legBack = -0.36 + 0.22 * max(0, dive) + 0.24 * isSuper;
  aimDir(rig, S, G, B.lThigh, to(legSpread, 0.16), to(-0.86, -1), to(legBack, 0.1));
  aimDir(rig, S, G, B.rThigh, -to(legSpread, 0.16), to(-0.86, -1), to(legBack, 0.02));
  rig.fk(S, G);

  const shinBack = -0.82 + 0.45 * max(0, dive) + 0.55 * isSuper;
  const shinDown = -0.52 - 0.35 * max(0, dive) - 0.32 * isSuper;
  aimDir(rig, S, G, B.lShin, to(legSpread * 0.85, 0.1), to(shinDown, -1) + flutter, to(shinBack, -0.12) + flutter2);
  aimDir(rig, S, G, B.rShin, -to(legSpread * 0.85, 0.1), to(shinDown, -1) - flutter, to(shinBack, -0.2) - flutter2);

  // The wingsuit (js/move/wingsuit.js): arms straight out to the sides and a little back, the cloth spread between them and the body;
  // legs long and apart for the wing between them; the back flatter; he lies along his flight path, nose a little up of it
  const suit = clamp(T.suit || 0, 0, 1);
  if (suit > 0) {
    rig.fk(S, G);
    const s = suit * suit * (3 - 2 * suit),
      d = clamp(T.stick || 0, -1, 1), // dive: arms a little more back, flare: more forward and down
      back = -0.2 - 0.18 * max(0, d) + 0.16 * max(0, -d),
      down = -0.2 - 0.1 * max(0, -d);
    aimDir(rig, S, G, B.lUpperArm, 0.95, down, back, s);
    aimDir(rig, S, G, B.rUpperArm, -0.95, down, back, s);
    rig.fk(S, G);
    aimDir(rig, S, G, B.lForeArm, 0.95, down - 0.05, back + 0.02, s);
    aimDir(rig, S, G, B.rForeArm, -0.95, down - 0.05, back + 0.02, s);
    rig.fk(S, G);
    aimDir(rig, S, G, B.lThigh, 0.24, -1, -0.08, s);
    aimDir(rig, S, G, B.rThigh, -0.24, -1, -0.08, s);
    rig.fk(S, G);
    aimDir(rig, S, G, B.lShin, 0.3, -1, -0.12 + flutter * 0.4, s);
    aimDir(rig, S, G, B.rShin, -0.3, -1, -0.12 - flutter * 0.4, s);
  }
  // World orientation of the skydiver:
  // 1) Belly-to-earth pitch (+PI*0.48 belly, +PI*0.72 head-down dive, +PI*0.33 flare) + aerobatic flip
  const flyPitch = PI / 2 - clamp(T.path ?? -0.38, -PI / 2, PI / 3) - 0.14 - 0.1 * (T.stick || 0) * -1; // along the path, nose up of it
  const basePitch = to(PI * 0.48 + dive * 0.46, 0.06) * (1 - suit) + flyPitch * suit + (T.pitch || 0);
  const bankRoll = -(T.bank || 0) * (1.15 - 0.15 * suit) + (T.roll || 0);

  // Roll (local Z) * Pitch (local X); the yaw comes with the frame
  qaxis(Q, 0, 1, 0, 0, basePitch);
  qaxis(Q2, 0, 0, 0, 1, bankRoll);
  qmul(TILT, 0, Q2, 0, Q, 0);
  qmul(S.r, 4, TILT, 0, S.r, 4);
  qnorm(S.r, 4);

  S.p[0] = 0;
  S.p[1] = 0.92;
  S.p[2] = 0;
  return { key: 'skydive', feet: 'free', blend: 0.4, own() {} }; // own: no gaze, no swinging arms, no hands on things: all of it is above
}

// ========================================================================= Aerial Trick Pose Modifier
// Applied on top of normal air / rollerblade-air pose inside Performer.update() before final rig.fk()!
export function applyAirTrick(P, b) {
  const T = b.trick;
  if (!T || T.kind !== 'air' || (!T.pitch && !T.spin && !T.roll && !T.grab)) return;
  const rig = P.rig,
    O = P.out,
    G = P.G,
    B = rig.b;

  // A flip: the tucked body of a real back flip (Mesh2Motion's, at the top of it), every joint but the hips; the turn itself is the trick's
  if (T.axis === 'pitch' && T.grab > 0.02 && P.clips?.has?.('backflip')) {
    const g = clamp(T.grab / 0.7, 0, 1),
      S = P.S2;
    P.clips.sample('backflip', 1.12, S);
    for (let i = 2; i < rig.n; i++) qlerp(O.r, i * 4, O.r, i * 4, S.r, i * 4, g * g * (3 - 2 * g));
  } // Athletic knee tuck & grab during flips / method grabs
  else if (T.grab > 0.02) {
    const g = clamp(T.grab, 0, 1);
    rig.fk(O, G);
    // Pelvis local right (+X in body space rotated into world space)
    AXIS[0] = 1;
    AXIS[1] = 0;
    AXIS[2] = 0;
    qrot(AXIS, 0, O.r, 4, AXIS, 0);
    // Tuck knees forward/up toward chest
    qaxis(Q, 0, AXIS[0], AXIS[1], AXIS[2], -1.05 * g);
    turn(rig, O, G, B.lThigh, Q);
    turn(rig, O, G, B.rThigh, Q);
    rig.fk(O, G);
    qaxis(Q, 0, AXIS[0], AXIS[1], AXIS[2], 1.45 * g);
    turn(rig, O, G, B.lShin, Q);
    turn(rig, O, G, B.rShin, Q);
    // Reach arms down toward knees/skates
    qaxis(Q, 0, AXIS[0], AXIS[1], AXIS[2], -0.75 * g);
    turn(rig, O, G, B.lUpperArm, Q);
    turn(rig, O, G, B.rUpperArm, Q);
  }

  // A dive (js/move/dive.js): legs long and together, so that, turned over, they lie ahead of him as the slide begins with them
  if (T.move === 'dive') {
    const l0 = clamp((T.t || 0) / 0.2, 0, 1),
      ls = l0 * l0 * (3 - 2 * l0),
      fx = sin(b.yaw),
      fz = cos(b.yaw),
      lx = cos(b.yaw),
      lz = -sin(b.yaw);
    rig.fk(O, G);
    for (const [s, th, sh] of [
      [1, B.lThigh, B.lShin],
      [-1, B.rThigh, B.rShin],
    ]) {
      aimDir(rig, O, G, th, fx * 0.1 + lx * s * 0.07, -1, fz * 0.1 + lz * s * 0.07, ls);
      rig.fk(O, G);
      aimDir(rig, O, G, sh, -fx * 0.06 + lx * s * 0.05, -1, -fz * 0.06 + lz * s * 0.05, ls);
      rig.fk(O, G);
    }
  }
  // and throws his arms ahead and up as he goes, before he tucks
  if (T.move === 'dive' && T.reach > 0.02) {
    const r = clamp(T.reach, 0, 1),
      fx = sin(b.yaw),
      fz = cos(b.yaw);
    rig.fk(O, G);
    for (const [s, up, fore] of [
      [1, B.lUpperArm, B.lForeArm],
      [-1, B.rUpperArm, B.rForeArm],
    ]) {
      const lx = cos(b.yaw) * s * 0.22,
        lz = -sin(b.yaw) * s * 0.22;
      aimDir(rig, O, G, up, fx * 0.7 + lx, 0.62, fz * 0.7 + lz, r);
      rig.fk(O, G);
      aimDir(rig, O, G, fore, fx * 0.75 + lx * 0.5, 0.6, fz * 0.75 + lz * 0.5, r);
      rig.fk(O, G);
    }
  }

  // Rotate whole body cleanly around its center of mass for flips, 360/720 spins, and grab leans
  // Local right axis (for pitch flip), local up axis (for 360 spin), local forward axis (for grab roll)
  const sy = sin(b.yaw),
    cy = cos(b.yaw);
  if (T.spin) {
    qaxis(Q, 0, 0, 1, 0, T.spin);
    qmul(O.r, 4, Q, 0, O.r, 4);
  }
  if (T.pitch) {
    // World right vector perpendicular to facing yaw (+X in body frame = (cy, 0, -sy))
    qaxis(Q, 0, cy, 0, -sy, T.pitch);
    qmul(O.r, 4, Q, 0, O.r, 4);
  }
  if (T.move === 'dive') {
    const u = clamp((T.pitch - PI * 0.9) / (PI * 0.6), 0, 1); // only once he is over the top: upside down he stays high
    O.p[1] -= 0.68 * u * u * (3 - 2 * u); // turning over onto his back he comes down to the ground with it, hips first
    if (P.groundAt) {
      // and nothing of him goes into the ground on the way: what would, lifts him
      rig.fk(O, G);
      let low = 9;
      for (const [n, skin] of DIVE_SKIN) {
        const j = (n === 'hips' ? 1 : B[n]) * 3;
        low = Math.min(low, G.p[j + 1] - skin - P.groundAt(G.p[j], G.p[j + 2]));
      }
      if (low < 0.01) O.p[1] += 0.01 - low;
    }
  }
  if (T.roll) {
    qaxis(Q, 0, sy, 0, cy, T.roll);
    qmul(O.r, 4, Q, 0, O.r, 4);
  }
  qnorm(O.r, 4);
}
