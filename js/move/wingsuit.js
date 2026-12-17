// The wingsuit: cloth between the arms and the body and between the legs makes a falling man a glider. Off a cliff edge (X on the lip),
// from any fall (X in the air) or from a skydive he spreads it; it flies him forward fast and down slowly, till Space pulls the parachute.
//
//   if (canSuit(R, w)) startSuit(R);         X: in the air at least SUIT.minHigh over the ground, or in a skydive
//   stepSuit(R, dt, w)                        → true while he flies; false the step he touches the ground (crashed or, slow enough, landed)
//   exitJump(R)                               X standing on an edge with a drop ahead: he leaps off, and the suit opens on the way down
//
// A wingsuit is the skydive's state with its suit spread (body.state 'skydive', body.trick.suit 0..1 how far the wings are open), so
// the parachute, the camera's free fall, the trick bar and another player's copy of him know it as a skydive; this file flies it.
// In: R, the rules (R.body, R.world: support / terrainY / keepOnTile / pushOutTrunks / solidAt, R.gf, R.emit, R.move), w the intent:
//   the stick (w.x / w.y, or w.v), W forward = nose down: a dive, faster and steeper; S back = flare: slower, flatter, for a moment up;
//   A / D bank and turn; w.suit (X) folds the wings back into a skydive; Space (w.jump) the parachute (js/move/chute.js).
// Out: body.trick = { kind: 'skydive', suit, pitch (stick, -1 flare .. 1 dive), bank, path (rad, the flight path over the horizon:
//   negative = down), air (m/s along the path), speed, agl, glide (forward / down), near (m to the nearest ground or wall ahead), ... }
//
// The flight: a glider's two sums, along the path and across it. Lift and drag of the suit go with the speed squared; the stick sets
// how much lift it makes (the angle he holds his body at), and drag rises with the square of that (an aircraft's polar). Trimmed hands
// off: 46 m/s along a path 22 degrees down, 43 m/s forward and 17 m/s down: 2.5 to 1. Full W: about 66 m/s, 28 degrees down. A full
// flare from speed climbs for a second or two, then settles at about 33 m/s. In a bank the lift turns him, and holds less of him up.
// Metres, seconds, radians, Y up. Pure rules: no page, no meshes, runs in plain node (tests/wingsuit.test.mjs).
// It does not: feel the wind or thermals, stall into a spin, or let two flyers touch.

const { sin, cos, atan2, abs, max, min, sqrt, hypot, PI } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  hsp = (v) => hypot(v.x, v.z),
  angle = (a) => atan2(sin(a), cos(a));

export const SUIT = {
  minHigh: 3, // m over the ground to spread it
  spread: 1.0, // s from folded to full wings
  pull: 1, // the stick he holds by himself to pull out of a dive steeper than his trim (just off the edge): a full flare
  lift: 0.004305, // per metre: lift = lift * k(stick) * v^2 (m/s^2), trimmed
  drag0: 0.00086, // per metre: the drag of the body, any angle
  induced: 46.4, // drag that comes with lift: induced * (lift coefficient)^2
  dive: 0.46, // the share of the trimmed lift at full W
  flare: 2.7, // ... at full S
  bank: 0.95, // rad at a full A or D
  bankRate: 2.2, // 1/s, how quickly he rolls into it
  turn: 1.9, // more turn than the bank of a stiff wing gives: he twists his shoulders and hips into it
  pathRate: 1.6, // rad/s at most, how quickly the path bends
  damp: 0.85, // of the bending of the path that is kept: the rest is the lag of a body that settles (no endless porpoising)
  minAir: 3, // m/s: under this the suit has no grip at all
  crash: 13, // m/s of speed at the ground over which it is a crash, not a landing
  steep: 0.9, // the ground under a crash this steep (1 - its normal's y): a wall, not a slope
};
const SUP = { y: 0, surf: null };
const STICK = [0, 0];

function stick(b, w, o) {
  o[0] = o[1] = 0;
  if (w.mag <= 0.1) return o;
  if (w.x !== undefined && w.y !== undefined && (abs(w.x) > 0.05 || abs(w.y) > 0.05)) {
    o[0] = clamp(w.y, -1, 1);
    o[1] = clamp(w.x, -1, 1);
    return o;
  }
  const d = angle(atan2(w.v.x, w.v.z) - b.yaw);
  o[0] = cos(d) * w.mag;
  o[1] = -sin(d) * w.mag;
  return o;
}
const agl = (W, b) => max(0, b.pos.y - (W.terrainY ? W.terrainY(b.pos.x, b.pos.z) : 0));

// the lift coefficient for a stick: 1 trimmed, SUIT.dive at full W, SUIT.flare at full S
export const liftOf = (p) => SUIT.lift * (p >= 0 ? 1 - (1 - SUIT.dive) * p : 1 + (SUIT.flare - 1) * -p);
export const dragOf = (cl) => SUIT.drag0 + SUIT.induced * cl * cl;
// where a stick settles him in a straight glide: { path (rad), air (m/s), forward, down }
export function trim(p = 0, bank = 0) {
  const cl = liftOf(p),
    cd = dragOf(cl),
    path = -atan2(cd, cl * cos(bank)),
    air = sqrt((9.81 * cos(path)) / (cl * cos(bank)));
  return { path, air, forward: air * cos(path), down: -air * sin(path), glide: (cl * cos(bank)) / cd };
}

export function canSuit(R, w) {
  const b = R.body;
  if (!w.suit || b.web || b.trick?.tunnel || b.state === 'chute') return false;
  if (b.state === 'skydive') return !b.trick?.suit;
  const air = b.state === 'air' || (b.state === 'blade' && b.skate?.how === 'air');
  return air && agl(R.world, b) >= SUIT.minHigh;
}

// X standing by a drop: a leap out over it. → true if there is a drop ahead (at least 25 m down within 12 m) and he went
export function exitJump(R) {
  const b = R.body,
    W = R.world,
    fx = sin(b.yaw),
    fz = cos(b.yaw),
    here = W.terrainY(b.pos.x, b.pos.z);
  let drop = 0;
  for (let d = 2; d <= 12; d += 2) drop = max(drop, here - W.terrainY(b.pos.x + fx * d, b.pos.z + fz * d));
  if (drop < 25) return false;
  b.prep = b.plant = b.absorb = b.act = b.climb = null;
  b.surf = null;
  b.state = 'air';
  b.vel.set(fx * 5.5, 3.2, fz * 5.5);
  b.pos.y += 0.05;
  b.peakY = b.pos.y + 0.5;
  b.airT = 0;
  b.suitAfter = 0.45; // s: he spreads it once he is off
  R.move('Exit');
  R.emit('trick', { kind: 'skydive', move: 'exit', label: 'Exit', chain: 1 });
  return true;
}

export function startSuit(R) {
  const b = R.body,
    was = b.state === 'skydive' ? b.trick : null,
    v = b.vel,
    sp = v.length(),
    hs = hsp(v);
  b.prep = b.plant = b.absorb = b.act = b.climb = b.web = null;
  b.autoCrouch = b.under = b.slip = b.scramble = b.flew = false;
  b.surf = null;
  b.squat = b.lean = b.lift = 0;
  b.suitAfter = null;
  if (hs > 0.8) b.yaw = atan2(v.x, v.z);
  b.state = 'skydive';
  b.trick = {
    kind: 'skydive',
    slot: 0,
    move: 'suit',
    label: 'Wingsuit',
    t: 0,
    dive: 0,
    bank: was?.bank || 0,
    pitch: 0,
    roll: 0,
    spin: 0,
    grab: 0,
    aero: null,
    aeroT: 0,
    aeroDur: 0,
    suit: was ? 0.25 : 0.05,
    path: sp > 0.5 ? atan2(v.y, max(hs, 1e-3)) : -PI / 2,
    air: sp,
    stick: 0,
    speed: sp,
    agl: agl(R.world, b),
    glide: 0,
    near: 999,
    top: 0, // m/s, the fastest of this flight
    chain: (was?.chain || 0) + 1,
  };
  R.move('Wingsuit');
  R.emit('trick', { kind: 'skydive', move: 'suit', label: 'Wingsuit', chain: b.trick.chain, agl: b.trick.agl });
}

// fold it: back to a plain skydive (js/move/tricks.js), with the speed he has
export function foldSuit(R) {
  const T = R.body.trick;
  T.suit = 0;
  T.move = 'belly';
  T.label = 'Skydive';
  T.dive = 0;
  R.move('Skydive');
}

// how far ahead along his path the ground or a wall is, looking up to `reach` m (for the read-out and the sound of a near pass)
function nearAhead(W, b, reach = 120) {
  const v = b.vel,
    s = v.length() || 1;
  for (let d = 4; d <= reach; d += 4) {
    const x = b.pos.x + (v.x / s) * d,
      y = b.pos.y + (v.y / s) * d,
      z = b.pos.z + (v.z / s) * d;
    if (y <= W.terrainY(x, z) + 1 || W.solidAt?.(x, y, z)) return d;
  }
  return 999;
}

export function stepSuit(R, dt, w) {
  const b = R.body,
    W = R.world,
    T = b.trick,
    g = 9.81 * (R.gf || 1);
  T.t += dt;
  T.suit = min(1, T.suit + dt / SUIT.spread);
  const k = T.suit * T.suit * (3 - 2 * T.suit); // how much of the wing carries
  const [fwd, side] = stick(b, w, STICK);
  T.stick += (fwd - T.stick) * min(1, 4 * dt);
  T.pitch = 0; // (the body's own angle is the figure's, from path and stick)
  T.dive = T.stick;
  const bankTo = clamp(side, -1, 1) * SUIT.bank;
  T.bank += (bankTo - T.bank) * min(1, SUIT.bankRate * dt);
  b.bank = T.bank / SUIT.bank;

  // ---- the two sums: along the path (gravity and drag), across it (lift against gravity), and the turn
  // steeper than his stick would hold him (just off the edge, out of a skydive), he holds his body at more angle and pulls out of it
  const want = trim(T.stick, T.bank).path,
    pull = clamp((want - 0.2 - T.path) / 0.4, 0, 1) * clamp(1 - T.stick, 0, 1),
    V = max(T.air, 0.01),
    cl = (liftOf(T.stick) + (liftOf(-SUIT.pull) - liftOf(T.stick)) * pull) * k,
    cd = SUIT.drag0 * (1 + 2 * (1 - k)) + SUIT.induced * cl * cl, // folded he is a body falling: more drag than a wing
    L = cl * V * V,
    D = cd * V * V,
    grip = clamp((V - SUIT.minAir) / 6, 0, 1); // too slow and the wing does nothing yet
  T.air = max(0, V + (-g * sin(T.path) - D) * dt);
  const bend = ((L * cos(T.bank) * grip - g * cos(T.path)) / max(V, 4)) * SUIT.damp * (1 + 0.7 * max(0, -T.stick)); // a flare is a quick pull
  T.path = clamp(T.path + clamp(bend, -SUIT.pathRate, SUIT.pathRate) * dt, -PI / 2, PI / 3);
  b.yaw = angle(b.yaw - ((SUIT.turn * L * sin(T.bank) * grip) / max(V * cos(T.path), 4)) * dt); // right bank: turns right (yaw goes down)

  // ---- where that takes him
  const fx = sin(b.yaw),
    fz = cos(b.yaw),
    h = T.air * cos(T.path);
  b.vel.set(fx * h, T.air * sin(T.path), fz * h);
  b.pos.x += b.vel.x * dt;
  b.pos.y += b.vel.y * dt;
  b.pos.z += b.vel.z * dt;
  W.pushOutTrunks(b.pos, b.vel);
  W.keepOnTile(b.pos, b.vel);
  T.speed = b.vel.length();
  T.top = max(T.top, T.speed);
  T.agl = agl(W, b);
  T.glide = -b.vel.y > 0.5 ? hsp(b.vel) / -b.vel.y : 99;
  T.near = nearAhead(W, b);

  // ---- the ground, a wall or a roof: a crash at speed; slow enough, he runs it out
  const sup = W.support(b.pos.x, b.pos.z, b.pos.y + 1.2, b.pos.y + 0.8, SUP),
    roof = W.solidAt?.(b.pos.x, b.pos.y + 0.8, b.pos.z);
  if (b.pos.y <= sup.y + 0.05 || roof) {
    if (T.speed > SUIT.crash || roof) crash(R, sup, !!roof);
    else land(R, sup);
    return false;
  }
  return true;
}

function land(R, sup) {
  const b = R.body,
    sp = min(hsp(b.vel), 7);
  b.pos.y = sup.y + 0.02;
  b.vel.set(sin(b.yaw) * sp, b.vel.y, cos(b.yaw) * sp);
  b.trick = null;
  b.bank = 0;
  b.state = 'air';
  b.airT = 0.3;
  b.peakY = b.pos.y + 1.2;
  b.surf = null;
  R.move('Wingsuit landing');
  R.emit('trick', { kind: 'land', label: 'Wingsuit landing', chain: 1 });
}

// a crash: he tumbles to a stop where it hit (down a wall, to where it is less steep) and stands up again
function crash(R, sup, roof) {
  const b = R.body,
    W = R.world,
    sp = b.vel.length();
  let x = b.pos.x,
    z = b.pos.z;
  if (roof) {
    // back out of the building the way he came
    const s = hsp(b.vel) || 1;
    for (let d = 1; d < 60 && W.solidAt(x, W.terrainY(x, z) + 1, z); d++) {
      x -= (b.vel.x / s) * 1;
      z -= (b.vel.z / s) * 1;
    }
  }
  // a wall: down it, along the steepest way, to where one can stand
  const e = 1.5,
    steep = (X, Z) =>
      hypot(W.terrainY(X + e, Z) - W.terrainY(X - e, Z), W.terrainY(X, Z + e) - W.terrainY(X, Z - e)) / (2 * e);
  let wall = false;
  for (let i = 0; i < 300 && steep(x, z) > 0.9; i++) {
    wall = true;
    const gx = (W.terrainY(x + e, z) - W.terrainY(x - e, z)) / (2 * e),
      gz = (W.terrainY(x, z + e) - W.terrainY(x, z - e)) / (2 * e),
      l = hypot(gx, gz) || 1;
    x -= (gx / l) * 2;
    z -= (gz / l) * 2;
  }
  b.pos.set(x, W.terrainY(x, z), z);
  W.keepOnTile(b.pos, b.vel);
  b.vel.set(0, 0, 0);
  b.trick = null;
  b.bank = 0;
  b.surf = null;
  b.state = 'stun';
  b.lift = 0;
  b.squat = 0.6;
  b.act = { t: 0, T: 2.2, vOut: null };
  b.crashed = { at: R.simT ?? 0, speed: sp, wall, roof };
  R.flow?.brk?.();
  const label = roof ? 'Crashed into a roof' : wall ? 'Crashed into the wall' : 'Crashed';
  R.move(label);
  R.emit('crash', { speed: sp, wall, roof });
  R.emit('trick', { kind: 'land', label, chain: 0 });
}
