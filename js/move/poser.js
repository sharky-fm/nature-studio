// From the state of the body to the joints of the stick figure (js/character/pose.js computePose), for today's figure and
// the ghost of a recorded run. Pure: no meshes, runs in node.
import * as THREE from 'three';
import { computePose } from '../character/pose.js';
import { clamp } from './common.js';

// the kind of pose computePose is asked for, per state
export function poseKind(st, sp, u = 0) {
  switch (st) {
    case 'air':
    case 'climb':
    case 'vault':
    case 'roll':
    case 'crawl':
    case 'slide':
      return st;
    case 'line':
    case 'balance':
      return 'line';
    case 'mantle':
      return u < 0.62 ? 'climb' : 'crouch';
    case 'stun':
      return 'crouch';
    default:
      return sp > 0.12 ? 'walk' : 'idle';
  }
}

// the joints of a body at this moment; gait: 'fix' | 'off' forces the stride (undefined = what the page says)
export function bodyJoints(b, t, gait) {
  if (b.state === 'swing') return swingJoints(b.swing);
  const sp = Math.hypot(b.vel.x, b.vel.z),
    u = b.act ? clamp(b.act.t / b.act.T, 0, 1) : 0;
  const kind = poseKind(b.state, sp, u);
  const J = computePose(kind, b.pos, b.yaw, b.ph, sp, {
    u,
    bank: b.bank || 0,
    squat: b.squat || 0,
    vy: b.vel.y || 0,
    t,
    gait,
    lean: b.lean,
    cycle: b.cycle,
  }); // lean, cycle: only the bodies of athlete.js have them
  if (b.state === 'vault' && b.act?.hand && u < 0.6) {
    // both hands on top of the thing
    const H = b.act.hand,
      side = new THREE.Vector3(Math.cos(b.yaw), 0, -Math.sin(b.yaw));
    J.lHa.copy(H).addScaledVector(side, 0.15);
    J.rHa.copy(H).addScaledVector(side, -0.15);
    J.lEl.lerpVectors(J.lSh, J.lHa, 0.5);
    J.rEl.lerpVectors(J.rSh, J.rHa, 0.5);
  }
  return J;
}
// on the rope the simulation's five points are the body: hands, shoulders, pelvis, knees, feet
export const handsOnRope = (swing) => {
  const P = swing.sim.P[swing.sim.B[0]];
  return swing.geo.W(P.x, P.y);
};
function swingJoints({ sim, geo }) {
  const s = geo.s,
    n = new THREE.Vector3(-s.z, 0, s.x);
  const pt = (i) => {
    const P = sim.P[sim.B[i]];
    return geo.W(P.x, P.y);
  };
  const H = pt(0),
    Sh = pt(1),
    Pe = pt(2),
    Kn = pt(3),
    Ft = pt(4),
    off = (v, k) => v.clone().addScaledVector(n, k);
  const up = Sh.clone().sub(Pe).normalize();
  const J = {
    lHa: off(H, -0.07),
    rHa: off(H, 0.07),
    lSh: off(Sh, -0.19),
    rSh: off(Sh, 0.19),
    neck: Sh.clone(),
    chest: Pe.clone().lerp(Sh, 0.55),
    head: Sh.clone().addScaledVector(up, 0.22),
    pelvis: Pe.clone(),
    lHip: off(Pe, -0.11),
    rHip: off(Pe, 0.11),
    lKn: off(Kn, -0.11),
    rKn: off(Kn, 0.11),
    lFt: off(Ft, -0.1),
    rFt: off(Ft, 0.1),
  };
  J.lEl = J.lSh.clone().lerp(J.lHa, 0.5).addScaledVector(n, -0.08);
  J.rEl = J.rSh.clone().lerp(J.rHa, 0.5).addScaledVector(n, 0.08);
  return J;
}
