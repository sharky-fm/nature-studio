// The procedural pose: where the joints of the figure are, for one kind of movement at one moment.
// Pure functions of their arguments (plus ?gait=fix, read once): no DOM, no meshes, runs in plain node.
// js/character/figure.js draws what this returns; js/move/animator.js decides which kind to ask for.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// The names in a joint dictionary (each a THREE.Vector3 in world space), in drawing order.
export const JOINT_KEYS = [
  'pelvis',
  'chest',
  'neck',
  'head',
  'lSh',
  'rSh',
  'lEl',
  'rEl',
  'lHa',
  'rHa',
  'lHip',
  'rHip',
  'lKn',
  'rKn',
  'lFt',
  'rFt',
];

// ?gait=fix | off: the corrected walk/run stride. In the page it is on unless ?classic=1 or ?gait=off says otherwise
// (2026-12-12). Read once from the page URL; a caller (tests/gait-probe.mjs) can force it either way with
// x.gait = 'fix' | 'off' in computePose. This file may not import from outside js/character/ (the probe copies it).
const ADDRESS = typeof location === 'undefined' ? null : new URLSearchParams(location.search),
  CLASSIC = ADDRESS?.has('classic') && !/^(0|off|no|false)$/i.test(ADDRESS.get('classic'));
const GAIT_FIX = !!ADDRESS && (ADDRESS.get('gait') === 'fix' || (!CLASSIC && ADDRESS.get('gait') !== 'off'));
const THIGH = 0.45,
  SHIN = 0.46;
const legLen = (b) => Math.sqrt(THIGH * THIGH + SHIN * SHIN + 2 * THIGH * SHIN * Math.cos(b)); // hip to foot at knee bend b
const BEND0 = 0.08,
  LEG0 = legLen(BEND0); // the least knee bend a leg ever takes (the idle stance's), and the leg's length there
const GAIT_RISE = [0.055, 0.01, 0.0]; // how far the hips may rise over the planted foot (m): base, + at a full walk, + at a sprint
// One leg of the corrected stride. p = this leg's gait phase, X = how far the planted foot reaches ahead of and behind
// the pelvis (m), duty = the share of the cycle a foot is on the ground, H = how high the hips are above the ground
// the foot stands on right now (m), clear = how high the swinging foot lifts (m), hipFwd = where this hip sits ahead of
// the pelvis (m).
// Stance starts where the old code began to sweep the thigh back: the foot goes back in a straight line in phase,
// which is body speed, at a fixed height, so it stays put on the ground. In swing the foot comes forward on a curve
// that leaves and meets the ground at the stance foot's speed, lifted by a smooth bump.
// Thigh angle a and knee bend b are then the one pair that puts the foot there with two fixed segment lengths (closed
// form; the knee always points forward). Nothing is locked in world space: it is still a pure function of the phase.
function fixedLeg(p, X, duty, H, clear, hipFwd) {
  const q = (((p - Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI),
    qs = 2 * Math.PI * duty; // q = 0: the foot lands
  let xf,
    y = 0;
  if (q < qs) {
    xf = X * (1 - (2 * q) / qs);
  } else {
    const u = (q - qs) / (2 * Math.PI - qs),
      u2 = u * u,
      u3 = u2 * u,
      m = (-2 * X * (2 * Math.PI - qs)) / qs,
      k = Math.sin(Math.PI * u);
    xf = X * (-4 * u3 + 6 * u2 - 1) + m * (2 * u3 - 3 * u2 + u); // cubic from -X to +X whose slope at both ends is the stance foot's
    y = clear * k * k;
  }
  const dx = xf - hipFwd,
    dy = H - y;
  const R = clamp(Math.hypot(dx, dy), 0.3, LEG0); // out of reach (the swing foot runs on a little past each end): the foot stays on the line to it
  const b = Math.acos(clamp((R * R - THIGH * THIGH - SHIN * SHIN) / (2 * THIGH * SHIN), -1, 1));
  const a = Math.atan2(dx, dy) + Math.atan2(SHIN * Math.sin(b), THIGH + SHIN * Math.cos(b));
  return { a, b };
}

// ------------------------------------------------------------------ Expressive Procedural Kinematics
// Produces full joint dictionary (with chest, spine counter-rotation, banking, breathing, landing squash,
// velocity-aware airborne pose, athletic sprint, dynamic parkour moves).
export function computePose(kind, P, yaw, ph, sp = 0, x = {}) {
  const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const r = new THREE.Vector3(-f.z, 0, f.x); // character's right in Three.js RH coords
  const bank = clamp(x.bank || 0, -0.35, 0.35);
  const squat = clamp(x.squat || 0, 0, x.lean !== undefined ? 0.46 : 0.32);
  const vy = x.vy || 0;
  const breath = Math.sin((x.t || 0) * 2.4) * 0.012;

  const at = (o, df, dr, du) => o.clone().addScaledVector(f, df).addScaledVector(r, dr).addScaledVector(UP, du);
  const J = {};

  // ---- Hanging / swinging ghost pose
  if (kind === 'hang' && x.hands) {
    const H = x.hands,
      F = P,
      k = (t) => H.clone().lerp(F, t);
    const side = new THREE.Vector3().subVectors(F, H).cross(UP).normalize();
    if (!Number.isFinite(side.x) || side.lengthSq() < 0.5) side.copy(r);
    J.lHa = H.clone().addScaledVector(side, -0.08);
    J.rHa = H.clone().addScaledVector(side, 0.08);
    J.neck = k(0.32);
    J.chest = k(0.45);
    J.head = J.neck.clone().addScaledVector(f, 0.08).addScaledVector(UP, 0.14);
    J.lSh = J.neck.clone().addScaledVector(side, -0.19);
    J.rSh = J.neck.clone().addScaledVector(side, 0.19);
    J.lEl = J.lSh.clone().lerp(J.lHa, 0.5).addScaledVector(f, 0.06);
    J.rEl = J.rSh.clone().lerp(J.rHa, 0.5).addScaledVector(f, 0.06);
    J.pelvis = k(0.6);
    J.lHip = J.pelvis.clone().addScaledVector(side, -0.11);
    J.rHip = J.pelvis.clone().addScaledVector(side, 0.11);
    J.lKn = k(0.79).addScaledVector(side, -0.1).addScaledVector(f, 0.08);
    J.rKn = k(0.79).addScaledVector(side, 0.1).addScaledVector(f, 0.08);
    J.lFt = F.clone().addScaledVector(side, -0.1);
    J.rFt = F.clone().addScaledVector(side, 0.1);
    return J;
  }

  // ---- Parkour special body poses: Roll, Slide, Crawl
  if (kind === 'crawl' || kind === 'slide' || kind === 'roll') {
    const L = (df, du, dr = 0, o = P) => at(o, df, dr, du);
    if (kind === 'roll') {
      const a = (x.u || 0) * Math.PI * 2,
        C = at(P, 0, 0, 0.44);
      const R = (df, du, dr) => {
        const f2 = df * Math.cos(a) + du * Math.sin(a),
          u2 = -df * Math.sin(a) + du * Math.cos(a);
        return at(C, f2, dr, u2);
      };
      Object.assign(J, {
        head: R(0.22, 0.22, 0),
        neck: R(0.08, 0.17, 0),
        chest: R(-0.04, 0.07, 0),
        lSh: R(0.08, 0.15, -0.19),
        rSh: R(0.08, 0.15, 0.19),
        lEl: R(0.25, 0.0, -0.2),
        rEl: R(0.25, 0.0, 0.2),
        lHa: R(0.18, -0.16, -0.14),
        rHa: R(0.18, -0.16, 0.14),
        pelvis: R(-0.16, -0.06, 0),
        lHip: R(-0.16, -0.06, -0.11),
        rHip: R(-0.16, -0.06, 0.11),
        lKn: R(0.2, 0.02, -0.12),
        rKn: R(0.2, 0.02, 0.12),
        lFt: R(-0.02, -0.3, -0.1),
        rFt: R(-0.02, -0.3, 0.1),
      });
      return J;
    }
    if (kind === 'slide') {
      Object.assign(J, {
        pelvis: L(0, 0.22),
        chest: L(-0.18, 0.42),
        lHip: L(0, 0.22, -0.11),
        rHip: L(0, 0.22, 0.11),
        lKn: L(0.45, 0.15, -0.12),
        rKn: L(0.32, 0.42, 0.14),
        lFt: L(0.92, 0.05, -0.12),
        rFt: L(0.64, 0.1, 0.14),
        neck: L(-0.34, 0.62),
        head: L(-0.32, 0.84),
        lSh: L(-0.34, 0.59, -0.19),
        rSh: L(-0.34, 0.59, 0.19),
        lEl: L(-0.56, 0.34, -0.27),
        rEl: L(-0.08, 0.5, 0.3),
        lHa: L(-0.68, 0.06, -0.3),
        rHa: L(0.14, 0.42, 0.34),
      });
      return J;
    }
    const s1 = Math.sin(ph),
      s2 = Math.sin(ph + Math.PI);
    Object.assign(J, {
      pelvis: L(-0.32, 0.48),
      chest: L(-0.02, 0.53),
      lHip: L(-0.32, 0.48, -0.11),
      rHip: L(-0.32, 0.48, 0.11),
      lKn: L(-0.28 + 0.16 * s1, 0.07, -0.13),
      rKn: L(-0.28 + 0.16 * s2, 0.07, 0.13),
      lFt: L(-0.72 + 0.12 * s1, 0.09, -0.12),
      rFt: L(-0.72 + 0.12 * s2, 0.09, 0.12),
      neck: L(0.26, 0.58),
      head: L(0.45, 0.67),
      lSh: L(0.26, 0.56, -0.19),
      rSh: L(0.26, 0.56, 0.19),
      lEl: L(0.34 + 0.08 * s2, 0.3, -0.2),
      rEl: L(0.34 + 0.08 * s1, 0.3, 0.2),
      lHa: L(0.39 + 0.16 * s2, 0.04, -0.19),
      rHa: L(0.39 + 0.16 * s1, 0.04, 0.19),
    });
    return J;
  }

  // ---- Athletic locomotion, airborne, climbing, vaulting, balance, idle
  const sprint = clamp((sp - 2.6) / 3.0, 0, 1);
  const walkAmt = kind === 'walk' ? clamp(sp / 2.2, 0, 1) : 0;
  const amp = walkAmt * (0.42 + 0.48 * sprint);

  // Subtle spine counter-twist during walk/run gait!
  const hipTwist = kind === 'walk' ? Math.sin(ph) * (0.09 + 0.1 * sprint) : 0;
  const shTwist = kind === 'walk' ? -Math.sin(ph) * (0.14 + 0.16 * sprint) : 0;

  const gaitFix = kind === 'walk' && (x.gait ? x.gait === 'fix' : GAIT_FIX);
  let fixH = 0,
    fixX = 0,
    fixDuty = 0.5,
    fixClear = 0,
    fixFade = 0;
  if (gaitFix) {
    // 1.15 + 0.28 * sp = metres per gait cycle, the rule that advances the phase (js/move.js stepFooted). A foot is on
    // the ground for `duty` of the cycle and the body passes over it meanwhile, so it reaches half of that ahead and
    // half behind. Up to 1.6 m/s a foot is down half the time (a walk). Faster than that it is a run: less time on the
    // ground (0.42 of the cycle at 2.5 m/s, 0.34 at 4.8 m/s) and a moment in the air between steps. With half the
    // cycle on the ground at every speed the legs had to reach 0.46 m and 0.62 m each way, more than they have.
    // Below 0.8 m/s the reach fades out, so starting and stopping do not pop between the idle stance and a full
    // stride (the foot slides a little there).
    fixFade = clamp(sp / 0.8, 0, 1);
    fixDuty = 0.5 - 0.08 * clamp((sp - 1.6) / 0.9, 0, 1) - 0.08 * clamp((sp - 2.5) / 2.3, 0, 1);
    const cycle = x.cycle || 1.15 + 0.28 * sp; // x.cycle: the rules say how long a stride is (js/move/athlete.js)
    if (x.cycle) fixDuty = Math.min(fixDuty, 0.86 / cycle); // a long running stride: no farther than 43 cm ahead and behind, the rest is flight
    fixX = ((cycle * fixDuty) / 2) * fixFade;
    // Hip height above the ground. Where a foot lands and where it leaves, the leg is at full reach, which fixes the
    // low point. A leg kept straight would then lift the hips over it in an arc (the stiff vault of the first version:
    // `arc` below). The hips follow that arc scaled down to a capped rise, and the stance knee gives the rest: it
    // bends as the weight comes on, is deepest at mid-stance and straightens into the push-off. In the air the hips
    // make the small hop gravity allows.
    const off = 0.06 * Math.sin(0.09 + 0.1 * sprint),
      arc = (xf) => Math.sqrt(Math.max(0.09, LEG0 * LEG0 - (Math.abs(xf) + off) ** 2));
    const low = arc(fixX),
      vault = LEG0 - low;
    const share =
      vault > 1e-6 ? Math.min(1, (GAIT_RISE[0] + GAIT_RISE[1] * walkAmt + GAIT_RISE[2] * sprint) / vault) : 1;
    const w = ((((ph - Math.PI / 2) % Math.PI) + Math.PI) % Math.PI) / Math.PI / (2 * fixDuty); // 0..1 through whichever leg is in stance, above 1 in the air
    if (w < 1) fixH = low + (arc(fixX * (1 - 2 * w)) - low) * share;
    else {
      const air = ((1 - 2 * fixDuty) * cycle) / (2 * Math.max(sp, 0.1)),
        k = Math.sin((Math.PI * (w - 1) * 2 * fixDuty) / (1 - 2 * fixDuty)); // seconds in the air
      fixH = low + ((9.81 * air * air) / 8) * k * k;
    }
    fixH -= squat * 0.47;
    fixClear = fixFade * (0.04 + 0.085 * walkAmt + 0.26 * sprint);
  }
  const legs = {},
    arms = {};
  for (const s of [-1, 1]) {
    const p = ph + (s > 0 ? Math.PI : 0);
    let a = amp * Math.sin(p) + squat * 0.9;
    let b = amp * (1.25 + 0.45 * sprint) * Math.max(0, -Math.cos(p)) + 0.08 + squat * 1.9;
    let c = -amp * (0.95 + 0.3 * sprint) * Math.sin(p);
    let bend = 0.25 + sprint * 1.15;
    let side = false;
    if (gaitFix) ({ a, b } = fixedLeg(p, fixX, fixDuty, fixH, fixClear, Math.sin(hipTwist) * s * 0.06));

    if (kind === 'air') {
      // Dynamic airborne pose based on vertical velocity!
      if (vy > 1.2) {
        // Rising athletic drive: one knee tucked high, arms driving up
        a = s > 0 ? 0.92 : -0.18;
        b = s > 0 ? 1.45 : 0.45;
        c = s > 0 ? 1.8 : 2.35;
        bend = 0.55;
      } else if (vy < -2.2) {
        // Falling prepare-to-land: legs reaching forward/down, arms out for balance
        a = 0.45 + (s > 0 ? 0.18 : 0);
        b = 0.65;
        c = 1.9 + s * 0.15;
        bend = 0.35;
        side = true;
      } else {
        // Apex hang
        a = 0.58 + (s > 0 ? 0.26 : -0.05);
        b = 1.18;
        c = 2.05 + s * 0.22;
        bend = 0.45;
      }
    } else if (kind === 'vault') {
      a = 1.25 + s * 0.18;
      b = 1.65;
      c = 0.45;
      bend = 0.12;
    } else if (kind === 'crouch') {
      a = 1.08;
      b = 2.05;
      c = 0.72;
      bend = 0.55;
    } else if (kind === 'climb') {
      a = 0.68 + 0.42 * Math.sin(p);
      b = 1.25 + 0.38 * Math.sin(p);
      c = 2.65 + 0.42 * Math.sin(p + Math.PI);
      bend = 0.42;
    } else if (kind === 'line') {
      side = true;
      a = amp * Math.sin(p) * 0.65;
      b = 0.14;
      c = 0;
    } else if (kind === 'idle') {
      a = 0.04 + squat * 0.9;
      b = 0.08 + squat * 1.9;
      c = -0.04 + breath * 1.5;
      bend = 0.18;
    }
    legs[s] = { a, b };
    arms[s] = { c, bend, side };
  }

  const ext = (L) => Math.cos(L.a) * 0.45 + Math.cos(L.a - L.b) * 0.46;
  const bounce = kind === 'walk' ? Math.abs(Math.sin(ph)) * (0.03 + 0.055 * sprint) : 0; // not used by ?gait=fix: it lifted the planted foot 3 to 8 cm at each end of stance
  const lean =
    kind === 'walk'
      ? 0.06 + 0.16 * sprint
      : kind === 'climb'
        ? 0.1
        : kind === 'vault'
          ? 0.32
          : kind === 'crouch'
            ? 0.22
            : 0.02;
  const pelvisH =
    kind === 'climb'
      ? 0.9
      : gaitFix
        ? Math.max(0.55, fixH + 0.05) // hips 2 cm under the pelvis point, planted foot 3 cm over the body point, as in every other pose
        : Math.max(0.55, Math.max(ext(legs[-1]), ext(legs[1])) + 0.05 + bounce - squat * 0.35);

  const hipSway = kind === 'idle' ? Math.sin((x.t || 0) * 1.1) * 0.015 : 0;
  J.pelvis = at(P, kind === 'climb' ? -0.15 : 0, hipSway, pelvisH);
  if (x.lean !== undefined && (kind === 'walk' || kind === 'idle')) {
    // a trunk that leans by a true angle, forward and sideways
    const sl = Math.sin(x.lean),
      sb = Math.sin(bank),
      up = Math.sqrt(Math.max(0.2, 1 - sl * sl - sb * sb));
    J.chest = at(J.pelvis, 0.27 * sl, 0.27 * sb, 0.27 * up + breath * 0.5);
    J.neck = at(J.pelvis, 0.51 * sl, 0.51 * sb, 0.51 * up + breath);
    J.head = at(J.neck, 0.21 * Math.sin(x.lean * 0.35) + 0.02, 0.21 * sb * 0.3, 0.205); // the head stays nearly upright
  } else {
    J.chest = at(J.pelvis, lean * 1.35, bank * 0.28, 0.27 + breath * 0.5);
    J.neck = at(J.pelvis, lean * 2.55, bank * 0.52, 0.51 + breath);
    J.head = at(J.neck, lean * 0.75, bank * 0.12, 0.21);
  }

  for (const s of [-1, 1]) {
    const k = s < 0 ? 'l' : 'r',
      L = legs[s],
      A = arms[s];
    const hip = at(J.pelvis, Math.sin(hipTwist) * s * 0.06, s * 0.115 * Math.cos(hipTwist), -0.02);
    const kn = at(hip, Math.sin(L.a) * 0.45, s * 0.02, -Math.cos(L.a) * 0.45);
    const ft = at(kn, Math.sin(L.a - L.b) * 0.46, 0, -Math.cos(L.a - L.b) * 0.46);
    J[k + 'Hip'] = hip;
    J[k + 'Kn'] = kn;
    J[k + 'Ft'] = ft;

    const sh = at(J.neck, Math.sin(shTwist) * s * 0.09, s * 0.195 * Math.cos(shTwist), -0.035);
    let el, ha;
    if (A.side) {
      const w = kind === 'line' ? 0.11 * Math.sin(ph * 0.75 + s) : 0.06;
      el = at(sh, 0.04, s * 0.29, 0.04 + w);
      ha = at(sh, 0.08, s * 0.56, 0.1 + 2.2 * w);
    } else {
      el = at(sh, Math.sin(A.c) * 0.28, s * (0.04 + 0.03 * sprint), -Math.cos(A.c) * 0.28);
      ha = at(el, Math.sin(A.c + A.bend) * 0.26, -s * 0.02 * sprint, -Math.cos(A.c + A.bend) * 0.26);
    }
    J[k + 'Sh'] = sh;
    J[k + 'El'] = el;
    J[k + 'Ha'] = ha;
  }
  // a mark for StylizedFigure.update, kept off the list of joints (not enumerable): how fast the drawn knees and feet follow
  if (gaitFix) Object.defineProperty(J, 'legRate', { value: 18 + 30 * fixFade });
  return J;
}
