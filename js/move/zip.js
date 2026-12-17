// Riding a zip line (2026-12-17): he takes the cable with Action, hangs from a trolley and runs down it, and the spring brake
// block at the end stops him. The rules only: no DOM, no meshes; runs in node. The cable is js/treehouse/zipline.js cableOf.
//
//   const hit = world.zipInReach(body.pos, reach)    → { z: { compId, cable }, u } or null (js/move/world.js)
//   startZip(R, hit)                                  body.state 'zip', body.zip = { z, u, v, sw, w, t, pose }
//   stepZip(R, dt, w, g)                              one step: the trolley runs, he swings under it; Jump or Action lets go
//
// How it runs. Along the cable the slope pulls (g times its grade there), the trolley's wheels hold back a little (ROLL) and the air
// more and more with speed (DRAG, less when he tucks: Crouch). The stick back is a gloved hand on the cable (a brake), the stick
// forward when slow is hand over hand. In the last BLOCK metres the spring block takes as much speed as it must to stop him STOP
// metres before the end. There his feet come down on what is under him, or he lets go. He swings forward and back under the trolley
// as it speeds up and slows down (a pendulum of the hands to the hips). Units: metres, seconds, radians, three's frame (Y up).
import { clamp, hsp } from './common.js';
import { ZIPLINE } from '../treehouse/zipline.js';

export const ZIP = {
  hang: ZIPLINE.hang, // m: from the cable to his feet
  roll: 0.012, // the trolley's wheels: this share of g against the way he goes
  drag: 0.0038, // 1/m: the air takes drag · v² (m/s²) upright (0.5 · air · Cd · area / mass)
  tuck: 0.62, // what is left of it when he tucks his knees up (Crouch)
  glove: 2.6, // m/s²: a hand on the cable, the stick back
  pull: 0.9, // m/s: hand over hand, the stick forward, when slower than this
  block: 14, // m: the brake block works over the last metres
  stop: 1.6, // m: where he stops before the end of the cable
  arm: 1.25, // m: hands to hips, his pendulum under the trolley
  damp: 1.8, // 1/s: how fast that swing dies away
  letGoAfter: 0.3, // s: a press this soon after taking it is the press that took it, not a let-go
  land: 1.4, // m: when the trolley has stopped at the end, feet this near what is under him: he lets go and stands there
  wait: 0.6, // s: after that long at rest at the end
};

// ---------------------------------------------------------------- taking the cable
export function startZip(R, hit) {
  const b = R.body,
    C = hit.z.cable,
    d = C.dir,
    v = (b.vel.x * d.x + b.vel.z * d.z) * 0.8; // a run along it carries into the ride
  b.state = 'zip';
  b.zip = { z: hit.z, u: hit.u, v: Math.max(0, v), sw: 0, w: 0, t: 0, top: C.at(hit.u), pose: null };
  b.climb = b.swing = null;
  b.absorb = b.plant = b.prep = null;
  b.squat = 0;
  b.trick = null;
  R.out.use(hit.z.compId);
  R.out.stat('zips');
  R.emit('grab', { what: 'zip' });
  return true;
}

// ---------------------------------------------------------------- one step on the cable
export function stepZip(R, dt, w, g) {
  const b = R.body,
    Z = b.zip,
    C = Z.z.cable,
    L = C.L,
    d = C.dir;
  Z.t += dt;
  const along = w.mag > 0.2 ? (w.v.x * d.x + w.v.z * d.z) / Math.max(1e-6, Math.hypot(w.v.x, w.v.z)) : 0,
    tuck = !!w.crouch,
    end = 1 - ZIP.stop / L;
  // the slope, the wheels, the air, a hand on the cable
  const s = Math.sign(Z.v) || 0;
  let a = g * C.grade(Z.u) - s * ZIP.roll * g - s * ZIP.drag * (tuck ? ZIP.tuck : 1) * Z.v * Z.v;
  if (along < -0.4) a -= s * ZIP.glove;
  // the brake block: no faster than he can still be stopped before its end
  const left = (end - Z.u) * L;
  if (left < ZIP.block && Z.v > 0) a = Math.min(a, -(Z.v * Z.v) / (2 * Math.max(0.05, left)));
  Z.v += a * dt;
  if (along > 0.4 && Math.abs(Z.v) < ZIP.pull && Z.u < end) Z.v = Math.max(Z.v, ZIP.pull * along); // hand over hand
  if (left < ZIP.block && Z.v < 0) Z.v = 0; // the block holds him: he does not roll back off it
  Z.u = clamp(Z.u + (Z.v * dt) / L, 0, end);
  if (Z.u >= end || (Z.u <= 0 && Z.v < 0)) Z.v = 0;
  // he swings under the trolley: speeding up leaves him behind, slowing down throws him ahead
  const acc = Z.v === 0 && Z.u >= end ? 0 : a;
  Z.w += (-(g / ZIP.arm) * Math.sin(Z.sw) - (acc / ZIP.arm) * Math.cos(Z.sw) - ZIP.damp * Z.w) * dt;
  Z.sw = clamp(Z.sw + Z.w * dt, -1.1, 1.1);
  // where he is: under the trolley, his feet swung back or ahead by the swing
  const q = C.at(Z.u, Z.top),
    k = ZIP.hang - 0.35; // the feet swing round the hands
  b.pos.set(q.x + d.x * Math.sin(-Z.sw) * k, q.y - 0.35 - Math.cos(Z.sw) * k, q.z + d.z * Math.sin(-Z.sw) * k);
  b.vel.set(d.x * Z.v, -C.grade(Z.u) * Z.v, d.z * Z.v);
  b.yaw = Math.atan2(d.x, d.z);
  const ground = R.world.support(b.pos.x, b.pos.z, b.pos.y + 0.6);
  Z.agl = b.pos.y - ground.y;
  Z.pose = {
    kind: 'chute',
    open: 1,
    bank: 0,
    brake: along < -0.4 ? 0.5 : 0,
    riser: 1,
    flare: 0,
    swing: { p: Z.sw, r: 0 },
    agl: tuck ? 9 : Z.agl,
  }; // he hangs as under a canopy, hands up on the trolley's handle (js/anim/chute.js)
  R.out.statMax('zipSpeed', Math.abs(Z.v));
  if (Z.u >= end && !Z.arrived) {
    Z.arrived = true;
    R.move('zip');
  }
  // off: Jump or Action lets go; at the end his feet come down on what is under him
  if (Z.t > ZIP.letGoAfter && (w.jump || w.action)) return letGoZip(R, 'letgo');
  Z.rest = Z.v === 0 && Z.u >= end ? (Z.rest || 0) + dt : 0;
  if (Z.rest > ZIP.wait && Z.agl < ZIP.land) {
    if (Z.agl < 0.3) {
      b.pos.y = ground.y;
      return letGoZip(R, 'end', ground);
    }
    return letGoZip(R, 'end'); // a short drop onto his feet
  }
  if (Z.agl < -0.05) b.pos.y = ground.y; // a cable too low: his feet drag over the ground
}
// off the cable: into the air with the speed he had, or onto his feet at its end
export function letGoZip(R, how, sup = null) {
  const b = R.body,
    Z = b.zip;
  b.zip = null;
  R.emit('release', { what: 'zip', how, speed: hsp(b.vel) });
  if (sup) {
    b.vel.set(0, 0, 0);
    b.surf = sup.surf;
    b.state = R.footState(sup.surf);
    b.fromJump = false;
    return;
  }
  R.toAir();
  b.fromJump = false; // he flies on as he was going
  b.letGoAt = b.pos.clone();
  if (Z) b.vel.y = Math.max(b.vel.y, -1);
}
