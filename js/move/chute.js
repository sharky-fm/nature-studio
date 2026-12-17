// The parachute: open it high in the air, hang under it, steer it, flare it, land on your feet.
//
//   if (canOpen(R, w)) openChute(R);      Space (the jump button) while falling at least CHUTE.minHigh over the ground, or in a skydive
//   stepChute(R, dt, w)                   → true while he hangs under it; on the ground he is let go into the air a hair above it,
//                                           and the usual landing (feet, a roll, or skates) takes him from there
//
// In: R, the rules (R.body, R.world with support / terrainY / keepOnTile / pushOutTrunks, R.gf, R.emit, R.move), and w, one intent
// (js/move/rules.js): w.x / w.y or w.v the stick, w.jump the flare, w.skydive (G) lets go of the canopy.
// Out: body.state 'chute' and body.trick = { kind: 'chute', t, open, bank, brake, riser, flare, flared, swing: { p, r, vp, vr }, agl, speed }
//   open 0..1 the canopy filling, bank -1..1 the toggles (right +), brake 0..1 (S), riser 0..1 (W), flare 0..1,
//   swing: how far his body swings under the canopy, p forward and r to the side (rad), with their speeds. The figure only reads these.
// Metres, seconds, radians, Y up. Pure rules: no page, no meshes, runs in plain node.
// It does not: tangle in trees, collapse in turbulence, drift in a wind, or let two canopies touch.
// It imports nothing: the file alone is the whole of the rules (parts/README.md).

const { sin, cos, atan2, abs, max, min, sqrt, hypot } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  hsp = (v) => hypot(v.x, v.z);

export const CHUTE = {
  minHigh: 6, // m over the ground: lower than that a canopy has no time to open
  openT: 1.1, // s from the pull to a full canopy
  glide: 9.5, // m/s forward, hands up
  sink: 4.6, // m/s down, hands up
  riser: [12.5, 7.2], // W, front risers: m/s forward and down, faster and steeper
  brake: [5, 2.6], // S, half brakes: m/s forward and down
  turn: 1.25, // rad/s at a full toggle (A or D)
  turnSink: 1.6, // m/s more down in a full turn
  flareT: 1.4, // s a flare lasts before the canopy has no speed left to give
  flare: [3, 0.45], // m/s forward and down at the deepest of the flare
  stall: 5.5, // m/s down when a flare is held after it has given everything
  runOut: 7, // m/s at most across the ground when his feet touch: he runs it out
  line: 6.2, // m from the harness to the canopy (the figure draws it there)
};

const SUP = { y: 0, surf: null };
const angle = (a) => atan2(sin(a), cos(a));

// how high he is over the ground under him (m)
export function aglOf(W, b) {
  return max(0, b.pos.y - (W.terrainY ? W.terrainY(b.pos.x, b.pos.z) : 0));
}

// may he pull it now? falling high enough, or in a skydive; not on a web line, not in the wind tunnel
export function canOpen(R, w) {
  const b = R.body;
  if (!w.jump || b.flew || b.web || b.trick?.tunnel) return false;
  const air = b.state === 'air' || b.state === 'skydive' || (b.state === 'blade' && b.skate?.how === 'air');
  if (!air) return false;
  if (b.state !== 'skydive' && b.vel.y > -1) return false; // on the way up he jumped; Space is the jump's own
  return aglOf(R.world, b) >= CHUTE.minHigh;
}

export function openChute(R) {
  const b = R.body;
  b.prep = b.plant = b.absorb = b.act = b.climb = b.web = null;
  b.autoCrouch = b.under = b.slip = b.scramble = b.flew = false;
  b.surf = null;
  b.squat = b.lean = b.lift = 0;
  const sp = hsp(b.vel);
  if (sp > 0.8) b.yaw = atan2(b.vel.x, b.vel.z);
  const chain = b.trick?.chain || 0;
  b.state = 'chute';
  b.trick = {
    kind: 'chute',
    t: 0,
    open: 0,
    bank: 0,
    brake: 0,
    riser: 0,
    flare: 0,
    flareT: -1, // s since the flare began, -1 none yet
    flared: false,
    swing: { p: 0, r: 0, vp: 0, vr: 0 },
    agl: aglOf(R.world, b),
    speed: b.vel.length(),
    fall: max(14.5, -b.vel.y), // m/s: the fall he had, which the canopy brakes (a belly fall falls about this fast)
    chain,
    skates: !!b.skate,
  };
  R.move('Parachute');
  R.emit('trick', { kind: 'skydive', move: 'chute', label: 'Parachute open', chain, agl: b.trick.agl });
}

// let go of it in the air: back to a free fall (the skydive takes him, js/move/tricks.js)
export function cutAway(R) {
  const b = R.body;
  b.trick = null;
  b.state = 'air';
  b.peakY = b.pos.y;
  b.airT = 0;
  b.surf = null;
}

// the stick as [forward -1..1 (W +, S -), side -1..1 (D +)]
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
const STICK = [0, 0];

export function stepChute(R, dt, w) {
  const b = R.body,
    W = R.world,
    T = b.trick;
  if (b.state !== 'chute' || T?.kind !== 'chute') return false;
  T.t += dt;
  T.open = min(1, T.open + dt / CHUTE.openT);
  const k = T.open * T.open * (3 - 2 * T.open); // how much the canopy carries already

  // ---- his hands: toggles, risers, the flare
  const [fwd, side] = stick(b, w, STICK);
  T.bank += (side - T.bank) * min(1, 5 * dt);
  T.riser += (max(0, fwd) - T.riser) * min(1, 4 * dt);
  T.brake += (max(0, -fwd) - T.brake) * min(1, 5 * dt);
  if (w.jump && T.open > 0.85 && T.flareT < 0) T.flareT = 0;
  if (T.flareT >= 0) T.flareT += dt;
  const ft = T.flareT,
    flareTo = ft < 0 ? 0 : ft < 0.25 ? ft / 0.25 : 1; // hands go down in a quarter of a second and stay down
  T.flare += (flareTo - T.flare) * min(1, 12 * dt);
  if (ft >= 0 && !T.flared && ft > 0.25) T.flared = true;

  // ---- what the canopy does with that: the speed it flies at
  let glide = CHUTE.glide,
    sink = CHUTE.sink;
  glide += (CHUTE.riser[0] - CHUTE.glide) * T.riser - (CHUTE.glide - CHUTE.brake[0]) * T.brake;
  sink += (CHUTE.riser[1] - CHUTE.sink) * T.riser - (CHUTE.sink - CHUTE.brake[1]) * T.brake;
  sink += CHUTE.turnSink * abs(T.bank);
  if (T.flare > 0) {
    const left = ft < 0 ? 1 : clamp(1 - (ft - 0.25) / CHUTE.flareT, 0, 1); // what the flare still has to give
    glide += (CHUTE.flare[0] - glide) * T.flare;
    sink += ((left > 0 ? CHUTE.flare[1] : CHUTE.stall) - sink) * T.flare * (left > 0 ? min(1, 0.4 + left) : 1);
  }
  b.yaw = angle(b.yaw - T.bank * CHUTE.turn * k * dt); // right toggle: turns right (yaw goes down, as in the skydive)
  b.bank = T.bank;

  // ---- from the fall to the glide: as the canopy fills it takes the speed he had and gives its own
  const sp = hsp(b.vel),
    way = sp > 0.3 ? atan2(b.vel.x, b.vel.z) : b.yaw,
    turnTo = angle(b.yaw - way),
    newWay = way + turnTo * min(1, (1 + 3 * k) * dt),
    rate = 0.6 + 4.5 * k,
    nextSp = sp + (glide * k + sp * (1 - k) * 0.6 - sp) * min(1, rate * dt),
    g = 9.81 * (R.gf || 1),
    free = max(b.vel.y - g * (1 - k) * dt, -T.fall), // still falling as he fell, never faster
    nextVy = free + (-sink - free) * min(1, 4.5 * k * dt),
    ax = (nextSp - sp) / max(dt, 1e-4);
  b.vel.set(sin(newWay) * nextSp, nextVy, cos(newWay) * nextSp);
  b.pos.x += b.vel.x * dt;
  b.pos.y += b.vel.y * dt;
  b.pos.z += b.vel.z * dt;
  W.pushOutTrunks(b.pos, b.vel);
  W.collideObs?.(b.pos, b.vel, R.T?.move?.bodyH ?? 1.8, null, b.pos.y); // all of him, as in a jump: a branch or a rock wall stops him
  W.keepOnTile(b.pos, b.vel);

  // ---- how his body swings under it: a pendulum the line length long; braking speed swings him forward, a turn out to the side
  const S = T.swing,
    om = sqrt((9.81 * (R.gf || 1)) / CHUTE.line), // rad/s of the pendulum
    zeta = 0.35;
  S.vp += (-om * om * S.p - 2 * zeta * om * S.vp - (ax / CHUTE.line) * 0.9) * dt;
  S.p += S.vp * dt;
  S.vr += (-om * om * (S.r + T.bank * 0.42 * k) - 2 * zeta * om * S.vr) * dt;
  S.r += S.vr * dt;
  S.p = clamp(S.p, -1.1, 1.1);
  S.r = clamp(S.r, -0.9, 0.9);

  T.speed = b.vel.length();
  T.agl = aglOf(W, b);

  // ---- touch down: let go into the air a hair above the ground, and the usual landing takes him
  const sup = W.support(b.pos.x, b.pos.z, b.pos.y + 1.2, b.pos.y + 0.8, SUP);
  if (b.pos.y <= sup.y + 0.02) {
    const vy = -b.vel.y,
      out = min(hsp(b.vel), CHUTE.runOut),
      flared = T.flared && T.flare > 0.5;
    b.pos.y = sup.y + 0.02;
    b.vel.set(sin(b.yaw) * out, b.vel.y, cos(b.yaw) * out);
    b.trick = null;
    b.bank = 0;
    if (b.skate && R.blade && w.blade) {
      b.state = 'blade';
      b.skate.how = 'air';
      b.skate.way = b.yaw;
      b.skate.u = out;
      b.skate.airT = 0.2;
      b.surf = null;
    } else {
      b.state = 'air';
      b.airT = 0.3;
      b.surf = null;
      b.fromJump = false;
    }
    b.peakY = b.pos.y + (vy * vy) / (2 * 9.81 * (R.gf || 1)); // the fall the landing feels is the one that speed comes from
    const msg = flared ? 'Flared landing' : vy < 3 ? 'Soft landing' : 'Parachute landing';
    R.move(msg);
    R.emit('trick', { kind: 'land', label: msg, chain: T.chain || 1 });
    return false; // the landing is the usual one, this same step
  }
  return true;
}
