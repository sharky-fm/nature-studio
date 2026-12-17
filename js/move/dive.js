// The dive: running, jump, then Crouch in the air: he throws himself forward, turns three quarters of a front flip and comes down on his
// back with his feet ahead, straight into the slide. Crouch once more, or 1 to 4, while he is in the air: he comes down into a breakdance
// move instead (the one picked last, a backspin if none was), and it starts the moment his back touches.
//
//   if (canDive(R, w)) startDive(R, w);      in the air on foot, after a run-up, with time left before the ground
//   whyNoDive(R)                             → null, or why a Crouch now would not dive ('not' 'slow' 'high' 'late' 'steep')
//   stepDive(R, dt, w, land)                 → true while he is in the air; on the ground it calls land(R, slot), slot 0 the plain slide
//
// In: R, the rules (R.body, R.world with support / terrainY / keepOnTile / pushOutTrunks / collideObs, R.gf, R.emit, R.move,
// R.breakPick: the move asked for last, 1..4), and w, one intent: w.crouchTap, w.trick (1..4).
// Out: body.trick = { kind: 'air', move: 'dive', t, T (s planned in the air), pitch (rad, forward), grab 0..1 (the tuck), reach 0..1 (arms
// thrown ahead), into: 0 the slide or 1..4 the move he lands in, chain }. body.state stays 'air': for the camera and the rest he is in the air.
// Metres, seconds, radians, Y up. Pure rules: no page, no meshes, runs in plain node. The pose is js/anim/tricks.js, the slide js/anim/slide.js.
// It does not: dive from skates (there Crouch is the tuck), or turn a drop a roll is for into a dive (there Crouch is the safety roll, as before).
import { MOVE, clamp, hsp } from './common.js';
import { surfaceOf } from './events.js';

const { sin, cos, max, min, sqrt, PI } = Math;

export const DIVE = {
  minRun: 1.4, // m/s across the ground: a dive needs a run-up, a jog is enough (2.4 was too fast for a stick pushed half way on a phone)
  minLeft: 0.14, // s still in the air: later than that the flip has no time, and Crouch is the safety roll as before
  lift: 1.6, // m/s up as he throws himself: a dive springs a little, so a short hop has room for the flip
  minVy: -3, // m/s up: a dive is thrown on the way up or near the top of the jump; falling faster than this, Crouch is the roll
  steepest: 0.3, // the ground where he would land, rise over run (17 degrees): steeper, and Crouch is not a dive
  maxDrop: 4, // m he falls before he lands (as the landing measures it, from his speed down): from higher up Crouch is the safety roll
  // and where the landing is one a roll is for (R.T.move.rollMin m or more), Crouch in its last R.T.move.rollWin s is the roll, as before
  turn: PI * 1.5, // rad: three quarters of a front flip, so he lies on his back with his feet ahead
  maxRate: 15, // rad/s at most; more time than the turn needs, and he holds it lying in the air
  push: 0.7, // m/s more forward as he throws himself
  pick: 2, // the move when none was picked yet: the backspin
};

const SUP = { y: 0, surf: null };

// when will he be down, from here (s), and how fast is he falling then (m/s): his path traced ahead in steps of STEP s, up to 3 s
const STEP = 1 / 30;
export function timeToGround(W, b, g) {
  let x = b.pos.x,
    y = b.pos.y,
    z = b.pos.z,
    vy = b.vel.y,
    was = y - W.support(x, z, y + 0.2, y + 0.2, SUP).y;
  if (was <= 0) return { t: 0, vy: -vy, y: y - was };
  for (let t = STEP; t < 3; t += STEP) {
    x += b.vel.x * STEP;
    z += b.vel.z * STEP;
    y += (vy - (g * STEP) / 2) * STEP;
    vy -= g * STEP;
    const h = y - W.support(x, z, y + 0.2, y + 0.2, SUP).y;
    if (h <= 0) {
      const k = was / (was - h); // where between the two steps it crossed
      return { t: t - STEP * (1 - k), vy: -(vy + g * STEP * (1 - k)), y: y - h * (1 - k) };
    }
    was = h;
  }
  return { t: 3, vy: -vy, y: y - was };
}

export function canDive(R, w) {
  return !!w.crouchTap && whyNoDive(R) === null;
}
// null when a dive may start now; else why not: 'not' (not in the air on foot), 'slow' (no run-up), 'high' (a drop a roll is for),
// 'late' (the ground too close), 'steep' (he would come down on a slope steeper than DIVE.steepest). The play screen says 'slow' when Crouch was pressed, and calls the Crouch button Dive while it is null.
export function whyNoDive(R) {
  const b = R.body;
  if (b.state !== 'air' || b.flew || b.web || b.trick?.move === 'dive') return 'not';
  if (hsp(b.vel) < DIVE.minRun) return 'slow';
  if (b.vel.y < DIVE.minVy) return 'high'; // falling fast already: Crouch asks for the roll at the landing, as it always did
  const g = 9.81 * (R.gf || 1),
    vy = b.vel.y,
    now = timeToGround(R.world, b, g),
    drop = (now.vy * now.vy) / (2 * g),
    M = R.T?.move || {};
  if (drop > DIVE.maxDrop) return 'high';
  if (drop >= (M.rollMin ?? 1.2) && now.t < (M.rollWin ?? 0.36) + 0.04) return 'high'; // just before a landing a roll is for: the roll
  b.vel.y += DIVE.lift; // as it would be once he springs
  const p = timeToGround(R.world, b, g);
  b.vel.y = vy;
  if (p.t < DIVE.minLeft) return 'late';
  // where he would come down: on his back down a steep wooded slope is no slide (there Crouch is what it was)
  const G = R.world.fall?.(b.pos.x + b.vel.x * p.t, b.pos.z + b.vel.z * p.t);
  return G && Math.hypot(G[0], G[1]) > DIVE.steepest ? 'steep' : null;
}

export function startDive(R, w) {
  const b = R.body,
    g = 9.81 * (R.gf || 1),
    sp = hsp(b.vel),
    k = (sp + DIVE.push) / max(sp, 1e-3);
  b.vel.x *= k;
  b.vel.z *= k;
  b.vel.y += DIVE.lift;
  // he turns to the way he flies at a body's speed (stepDive), not in one tick: pushed aside by a tree he may face another way
  b.push = b.kickAt = b.spin = b.tic = b.wallRun = null; // a kick off a trunk he dives out of ends here, as at a landing (2026-12-17: it waited, frozen, through the dive and the slide, and the next jump put his foot back on that trunk metres away)
  const p = timeToGround(R.world, b, g);
  b.trick = {
    kind: 'air',
    move: 'dive',
    label: 'Dive',
    slot: 0,
    t: 0,
    T: max(p.t, DIVE.turn / DIVE.maxRate),
    dur: p.t,
    pitch: 0,
    roll: 0,
    spin: 0,
    grab: 0,
    reach: 0,
    into: w.trick >= 1 && w.trick <= 4 ? w.trick : 0,
    chain: (b.trick?.chain || 0) + 1,
    flips: 0,
    spins: 0,
  };
  R.move('Dive');
  R.emit('trick', { kind: 'air', move: 'dive', label: 'Dive', chain: b.trick.chain });
}

// one step in the air; land(R, slot, w) when his back touches
export function stepDive(R, dt, w, land) {
  const b = R.body,
    W = R.world,
    T = b.trick,
    g = 9.81 * (R.gf || 1);
  if (b.state !== 'air' || T?.move !== 'dive') return false;
  // ---- what he will come down in
  if (w.trick >= 1 && w.trick <= 4) {
    T.into = w.trick;
    R.breakPick = w.trick;
  } else if (w.crouchTap && !T.into) T.into = R.breakPick || DIVE.pick;
  if (T.into) T.label = 'Dive';
  // ---- the fall
  T.t += dt;
  b.vel.y -= g * dt;
  b.pos.x += b.vel.x * dt;
  b.pos.y += b.vel.y * dt;
  b.pos.z += b.vel.z * dt;
  W.keepOnTile(b.pos, b.vel);
  W.pushOutTrunks(b.pos, b.vel);
  W.collideObs(b.pos, b.vel, R.T?.move?.bodyH ?? MOVE.bodyH, null, b.pos.y); // all of him, as in any jump: a branch stops him, it does not go through
  b.airT = (b.airT || 0) + dt;
  if (hsp(b.vel) > 0.5) {
    const q = Math.atan2(b.vel.x, b.vel.z) - b.yaw;
    b.yaw += clamp(Math.atan2(Math.sin(q), Math.cos(q)), -8 * dt, 8 * dt);
  } // to the way he flies, at most 8 rad/s
  // ---- the turn: planned so that three quarters are done as he lands; planned again each step, the ground may not be where it seemed
  const left = timeToGround(W, b, g).t;
  T.T = max(T.t + left, DIVE.turn / DIVE.maxRate);
  const u = clamp(T.t / T.T, 0, 1),
    e = u * u * (3 - 2 * u) * 0.55 + (1 - (1 - u) * (1 - u)) * 0.45; // he throws himself at once, and comes round softly
  T.pitch = DIVE.turn * e;
  T.grab = sin(clamp((u - 0.12) / 0.7, 0, 1) * PI) * 0.85; // tucked in the middle of it, long again to lie down
  const r0 = min(1, T.t / 0.16);
  T.reach = r0 * r0 * (3 - 2 * r0) * max(0, 1 - u / 0.4); // thrown ahead in a tenth of a second, and back in as he tucks
  // ---- down: on his back
  const sup = W.support(b.pos.x, b.pos.z, b.pos.y + 0.6, b.pos.y + 0.45, SUP);
  if (b.pos.y <= sup.y + 0.01) {
    const vy = max(0, -b.vel.y),
      sp = hsp(b.vel);
    b.pos.y = sup.y;
    b.floorY = sup.y;
    b.surf = sup.surf;
    b.vel.y = 0;
    R.emit('land', { how: 'roll', drop: (vy * vy) / (2 * g), vy, speed: sp, surface: surfaceOf(b.surf), airT: T.t });
    land(R, T.into || 0, w, T);
  }
  return true;
}
