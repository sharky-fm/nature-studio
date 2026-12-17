// Downhill Breakdance-Slide, Aerial Tricks, and Skydive Mode — pure rules (no DOM, no meshes, runs in Node).
// Hooked from js/move/rules.js before footed/blade/air steps.
//
//   body.state === 'bdslide'  spinning/sliding downhill in a real breakdance move (windmill, backspin, headspin, onehand)
//   body.state === 'skydive'  belly-to-earth skydiving / tracking glide with dive/flare/bank and mid-fall aerobatics
//   body.trick                live state read by js/anim/tricks.js and js/move/tricks-ui.js:
//     { kind: 'bdslide' | 'air' | 'skydive', move, label, t, pitch, roll, spin, grab,
//       gx, gz, speed, agl, dive, bank, combo, chain, fromBlade, aero, aeroT, aeroDur }
//     in the wind tunnel: tunnel (true), stand (0..1: upright)
//     sliding: slot (0 the plain slide, 1..4 the move asked for), again (how often it was asked for again), way, rise (null, or 0..1: he is getting up).
//     a dive (js/move/dive.js) lands in it with dive: true; R.breakPick is the move asked for last (1..4), what a dive lands in.
//   body.state === 'chute'    under a parachute: js/move/chute.js
//   a skydive with trick.suit > 0 is the wingsuit: js/move/wingsuit.js flies it (stepWing below)
//     These rules only say what he is to do. Which movement that is, and how one goes over into the next, is the figure's: js/anim/slide.js
import { FOOTED, G0, MOVE, clamp, hsp } from './common.js';
import { surfaceOf } from './events.js';
import { canOpen, openChute, stepChute, cutAway } from './chute.js';
import { canDive, startDive, stepDive, whyNoDive } from './dive.js';
import { canSuit, exitJump, foldSuit, startSuit, stepSuit } from './wingsuit.js';

const { sin, cos, abs, atan2, hypot, sqrt, max, min, PI } = Math;
const TAU = PI * 2;
const SUP = { y: 0, surf: null };
const angle = (a) => atan2(sin(a), cos(a));

export const BDSLIDE_MOVES = {
  0: { id: 'powerslide', label: 'Downhill Slide' },
  1: { id: 'windmill', label: 'Windmill Slide' },
  2: { id: 'backspin', label: 'Backspin Slide' },
  3: { id: 'headspin', label: 'Headspin Slide' },
  4: { id: 'onehand', label: 'Freeze Slide' },
};
// s: from the floor back onto his feet, he slides on meanwhile; out of the plain slide, out of each move, from upside down
const RISE = [0.5, 0.85, 0.7, 1.02, 0.74, 1.02];
export const riseTime = (T) => RISE[T.slot === 4 && T.again % 2 ? 5 : T.slot] || RISE[1];

export const AIR_MOVES = {
  1: { id: 'frontflip', label: 'Frontflip', axis: 'pitch', dir: 1, rate: 8.6, dur: 0.72 },
  2: { id: 'backflip', label: 'Backflip', axis: 'pitch', dir: -1, rate: 8.6, dur: 0.72 },
  3: { id: 'spin360', label: '360 Spin', axis: 'spin', dir: 1, rate: 9.2, dur: 0.68 },
  4: { id: 'grab', label: 'Method Grab', axis: 'grab', dir: 1, rate: 0, dur: 0.78 },
  5: { id: 'sideflip', label: 'Side flip', axis: 'roll', dir: 1, rate: 8.6, dur: 0.7 }, // 2026-12-17, the parkour moves
};
// What a flip is called by how he left the ground (2026-12-17): a backflip while running forward is a gainer, a frontflip off one foot
// at a run a webster. Only for the first trick of a jump, right after the feet left the ground
export function flipName(m, b, airT) {
  if (m.axis !== 'pitch' || airT > 0.35 || hsp(b.vel) < 2.5) return m.label;
  if (m.dir < 0) return 'Gainer';
  return b.takeoff && !b.both ? 'Webster' : m.label;
}

export const SKY_MOVES = {
  1: { id: 'skyfront', label: 'Sky Frontflip', axis: 'pitch', dir: 1, dur: 0.85 },
  2: { id: 'skyback', label: 'Sky Backflip', axis: 'pitch', dir: -1, dur: 0.85 },
  3: { id: 'barrel', label: 'Barrel Roll', axis: 'roll', dir: 1, dur: 0.82 },
  4: { id: 'superman', label: 'Superman Track', axis: 'super', dir: 1, dur: 1.15 },
};

// the slope of what is under him, a ramp too; over an edge it is the ground's
function surfaceGrad(W, x, z, y) {
  const e = 0.45,
    s0 = W.support(x, z, y + 0.8, y + 0.8, SUP),
    y0 = s0.y,
    surf = s0.surf,
    at = (X, Z) => {
      const h = W.support(X, Z, y + 0.8, y + 0.8, SUP).y;
      return abs(h - y0) < 0.75 ? h : y0 + clamp(W.terrainY(X, Z) - W.terrainY(x, z), -0.6, 0.6);
    },
    gx = (at(x + e, z) - at(x - e, z)) / (2 * e),
    gz = (at(x, z + e) - at(x, z - e)) / (2 * e);
  return { y: y0, surf, gx: clamp(gx, -1.35, 1.35), gz: clamp(gz, -1.35, 1.35) };
}

function isAirborne(b) {
  return b.state === 'air' || (b.state === 'blade' && b.skate?.how === 'air');
}

function canStartBdSlide(b, w) {
  if (b.surf?.ride) return false; // down a playground slide of a treehouse (js/move/athlete.js ride): no breakdance on it
  if (b.state === 'slide') return true;
  if (b.state === 'blade' && b.skate?.how === 'roll') {
    const sp = b.skate.u || hsp(b.vel);
    const gr = b.skate.grade || 0;
    // Allow one-tap breakdance-slide whenever rolling fast or downhill (great for one-thumb mobile too!)
    return sp > 1.8 || gr < -0.05 || (w.crouch && sp > 0.9);
  }
  if (FOOTED.has(b.state) && b.state !== 'balance' && b.state !== 'line') {
    const sp = hsp(b.vel);
    return w.crouch && (sp > 1.0 || (b.grade || 0) < -0.05);
  }
  return false;
}

function aglOf(W, b) {
  const gy = W.terrainY ? W.terrainY(b.pos.x, b.pos.z) : 0;
  return max(0, b.pos.y - gy);
}

function emitTrick(R, payload) {
  R.emit('trick', payload);
}

// ========================================================================= Breakdance-Slide
function startBdSlide(R, slot, w, { locked = false, dive = false } = {}) {
  const b = R.body,
    W = R.world,
    m = BDSLIDE_MOVES[slot] ?? BDSLIDE_MOVES[1];
  const fromBlade = b.state === 'blade' || !!w.blade;
  let sp = fromBlade && b.skate ? max(hsp(b.vel), b.skate.u || 0) : hsp(b.vel);
  let yaw = sp > 0.6 ? atan2(b.vel.x, b.vel.z) : b.yaw;
  const g0 = surfaceGrad(W, b.pos.x, b.pos.z, b.pos.y);
  // If starting near-still on a downhill slope, nudge smoothly down the fall line
  const slopeMag = hypot(g0.gx, g0.gz);
  if (sp < 2.8) {
    if (slopeMag > 0.08) yaw = atan2(-g0.gx, -g0.gz);
    sp = max(sp, 3.6);
  }
  b.vel.set(sin(yaw) * sp, 0, cos(yaw) * sp);
  b.prep = b.plant = b.absorb = b.act = b.climb = b.web = null;
  b.autoCrouch = b.under = b.slip = b.scramble = b.flew = false;
  b.state = 'bdslide';
  const face = b.yaw; // his body turns to the way he slides at a body's speed (stepBdSlide, T.way): a dive stopped by a tree, then nudged down the fall line, is not thrown round in one tick
  b.settled = true;
  b.lift = 0;
  b.floorY = g0.y;
  const prevChain = b.trick?.chain || 0;
  b.trick = {
    kind: 'bdslide',
    slot,
    again: 0,
    move: m.id,
    label: m.label,
    t: 0,
    rise: null,
    climb: 0, // m/s: how fast the ground carries him up
    spin: 0,
    pitch: 0,
    roll: 0,
    grab: 0,
    gx: g0.gx,
    gz: g0.gz,
    way: face,
    speed: sp,
    minT: 0.32,
    locked: !!locked || !w.crouch, // one-tap mobile breakdance-slide stays sliding until Stand/Jump/Crouch-tap/stop!
    dive, // he came down from a dive, on his back: the figure begins lying (js/anim/slide.js)
    fromBlade,
    chain: slot > 0 ? prevChain + 1 : prevChain,
    moves: [m.label],
    bestSpeed: sp,
  };
  if (slot > 0) {
    R.breakPick = slot;
    R.move(m.label);
    emitTrick(R, { kind: 'bdslide', move: m.id, label: m.label, chain: b.trick.chain, speed: sp });
  }
}

function exitBdSlide(R, w, jumpOut = false, offLip = false, vyLip = 0) {
  const b = R.body,
    T = b.trick,
    sp = hsp(b.vel),
    way = sp > 0.4 ? atan2(b.vel.x, b.vel.z) : (T?.way ?? b.yaw);
  const chain = T?.chain || 1;
  const wantBlade = !!w.blade && !!R.blade;
  b.yaw = wantBlade ? way : (T?.way ?? way); // on foot he gets up facing the way his body was; the speed keeps its way

  if (jumpOut || offLip) {
    const vy = jumpOut ? 6.4 + max(0, vyLip * 0.55) : vyLip;
    const boost = jumpOut ? 1.06 : 1.0;
    b.vel.set(sin(way) * sp * boost, vy, cos(way) * sp * boost);
    if (wantBlade) {
      b.state = 'blade';
      b.skate = Object.assign(R.blade.skates(way, hypot(b.vel.x, b.vel.y, b.vel.z)), { how: 'air', leapt: jumpOut });
      b.way = way;
      b.surf = null;
      b.peakY = b.pos.y;
    } else {
      noSkates(b);
      R.toAir();
      b.vel.set(sin(way) * sp * boost, vy, cos(way) * sp * boost);
    }
    if (jumpOut) {
      R.emit('jump', { vy, speed: sp, run: true, short: false, surface: surfaceOf(b.surf) });
      R.out.stat('jumps');
    }
    // Keep chain alive so aerial tricks stack onto the breakdance-slide combo!
    b.trick = {
      kind: 'air',
      slot: 0,
      move: null,
      label: '',
      t: 0,
      dur: 0,
      pitch: 0,
      roll: 0,
      spin: 0,
      grab: 0,
      flips: 0,
      spins: 0,
      chain,
      fromBdSlide: true,
      fromBlade: wantBlade,
    };
    return;
  }

  // On his feet again: skates as new (nothing is left of the turn, the push or the tuck he went down with), or a run
  b.trick = null;
  b.vel.y = 0;
  b.lean = b.bank = b.lift = 0;
  if (wantBlade) {
    b.state = 'blade';
    b.skate = R.blade.skates(way, sp);
    b.skate.grade = b.grade || 0;
    b.way = way;
    b.ph = 0;
  } else {
    noSkates(b);
    b.state = R.footState(b.surf);
  }
}
// the mode was changed while he lay there: no skates are left on him
function noSkates(b) {
  if (!b.skate) return;
  delete b.skate;
  delete b.way;
}

function stepBdSlide(R, dt, w) {
  const b = R.body,
    W = R.world,
    T = b.trick,
    g = G0 * R.gf;
  if (!T || T.kind !== 'bdslide') return false;

  // ---- what he is to do
  const ask = (slot) => {
    const m = BDSLIDE_MOVES[slot],
      same = slot === T.slot && T.rise === null;
    T.again = same ? T.again + 1 : 0; // the same once more: faster, or the other freeze
    T.slot = slot;
    T.move = m.id;
    T.label = m.label;
    T.rise = null; // on his way up already: down again
    T.minT = slot ? 0.15 : 0.1;
    if (!slot) return;
    R.breakPick = slot;
    T.locked = !w.crouch;
    if (same) return;
    T.chain = (T.chain || 0) + 1;
    R.move(T.chain > 1 ? `${m.label} ×${T.chain}` : m.label);
    emitTrick(R, { kind: 'bdslide', move: m.id, label: m.label, chain: T.chain, speed: T.speed });
  };
  const up = () => (T.rise ??= 0);
  // Stand up explicitly (mobile Stand button sends trick === 9, or tapping Crouch while locked)
  if (w.trick === 9 || (T.locked && w.crouchTap && T.t > 0.25)) up();
  // Back to the plain slide: the thumb came back to the middle of Crouch (trick === 10), or Crouch was pressed while he was getting up
  else if ((w.trick === 10 && T.slot !== 0) || (T.rise !== null && w.crouchTap)) {
    ask(0);
    T.locked = !w.crouch;
  }
  // Another move, or the same again, in the middle of it
  else if (w.trick >= 1 && w.trick <= 4) ask(w.trick);

  T.t += dt;
  T.minT = max(0, T.minT - dt);

  // Local slope under runner
  const gr = surfaceGrad(W, b.pos.x, b.pos.z, b.pos.y);
  T.gx += (gr.gx - T.gx) * min(1, 12 * dt);
  T.gz += (gr.gz - T.gz) * min(1, 12 * dt);

  // Current heading & speed
  let sp = hsp(b.vel);
  let way = sp > 0.35 ? atan2(b.vel.x, b.vel.z) : T.way;
  const sx = sin(way),
    sz = cos(way);

  // Downhill gravity acceleration along travel direction + gentle fall-line pull
  const slopeAlong = T.gx * sx + T.gz * sz; // negative when going downhill!
  // after a dive on foot, ground that gets steep ends it: he gets up (on his back down a steep wooded slope is no slide)
  if (T.dive && !T.fromBlade && T.rise === null && T.t > 0.2 && hypot(T.gx, T.gz) > 0.47) up();
  const cosS = 1 / sqrt(1 + slopeAlong * slopeAlong);
  const gravAlong = -g * slopeAlong * cosS * 1.18;

  // Steering: A/D or stick carves across the hill; S brakes gently; W pumps slightly
  let carve = 0,
    push = 0;
  if (w.mag > 0.15) {
    const wishYaw = atan2(w.v.x, w.v.z);
    const diff = angle(wishYaw - way);
    carve = clamp(diff * 2.2, -2.6, 2.6);
    const align = cos(diff);
    if (align > 0.25) push = align * 2.2;
    else if (align < -0.45) push = align * 6.5; // braking when pulling back
  }
  if (T.dive && slopeAlong > -0.05) push = min(push, 0); // after a dive on level ground W does not carry him on: he slides out
  // Cross-slope fall-line curve so spinning naturally flows downhill
  const slopeCross = T.gx * sz - T.gz * sx;
  const fallCurve = clamp(slopeCross * 1.35, -1.6, 1.6);
  way = angle(way + (carve + fallCurve) * dt);

  // Low-friction ski-hill slide drag
  const friction = slopeAlong < -0.05 ? 0.42 : T.dive && !T.slot && !T.fromBlade ? 3 : 1.55; // on his back on level ground: a few metres
  const airDrag = 0.0065 * sp * sp;
  const acc = gravAlong + push - friction - airDrag;
  sp = clamp(sp + acc * dt, 0, 29);
  if (T.rise !== null && !w.blade && sp > 8) sp += (8 - sp) * (1 - Math.exp(-4 * dt)); // on foot he can only run on as fast as legs go: his heels brake him

  const nx = sin(way),
    nz = cos(way);
  b.vel.set(nx * sp, 0, nz * sp);
  b.pos.x += b.vel.x * dt;
  b.pos.z += b.vel.z * dt;
  W.keepOnTile(b.pos, b.vel);
  W.collideObs(b.pos, b.vel, MOVE.crawlH, b.surf?.c || null);
  W.pushOutTrunks(b.pos, b.vel); // last, and with his speed: a tree turns him aside or stops him
  const F = W.src.site()?.forest;
  if (F && !W.real) F.push(b.pos, 0.3);

  // Ground support / ramp launch detection
  const sup = W.support(b.pos.x, b.pos.z, b.pos.y + 0.75, b.pos.y + 0.55, SUP);
  const vySlope = sp * slopeAlong;
  if (sup.y < b.pos.y - 0.2 - abs(vySlope) * dt * 2) {
    // Flew off a kicker ramp, a cliff edge, or the step of a rock (more than 20 cm down in a tick: he does not snap down it)
    exitBdSlide(R, w, false, true, max(1.2, T.climb));
    return true;
  }
  T.climb += (clamp((sup.y - b.pos.y) / dt, -12, 9) - T.climb) * min(1, 14 * dt);

  b.pos.y = sup.y;
  b.floorY = sup.y;
  b.surf = sup.surf;
  T.way = angle(T.way + clamp(angle(way - T.way) * (1 - Math.exp(-20 * dt)), -8 * dt, 8 * dt)); // a tree may throw him round at once, his body comes after it
  b.yaw = T.way;
  b.grade = slopeAlong;
  T.speed = sp;
  T.bestSpeed = max(T.bestSpeed || 0, sp);

  if (R.rand() < dt * 16 && sp > 2.2) R.emit('slide', { on: 'go', speed: sp });

  // Jump out of breakdance-slide into air!
  if (w.jump) {
    exitBdSlide(R, w, true, false, max(0, T.climb));
    return true;
  }

  // Up when it is too slow on flat ground, or when C / the Crouch button is let go (if it was held to slide)
  if ((sp < 0.95 && slopeAlong > -0.05) || (!T.locked && !w.crouch && T.minT <= 0)) up();
  if (T.rise !== null) {
    T.rise += dt / riseTime(T);
    if (T.rise >= 1) exitBdSlide(R, w);
  }
  return true;
}

// ========================================================================= Skydive Mode
function startSkydive(R, w) {
  const b = R.body,
    W = R.world;
  const fromBlade = b.state === 'blade' || !!w.blade;
  const sp = hsp(b.vel);
  const yaw = sp > 0.8 ? atan2(b.vel.x, b.vel.z) : b.yaw;
  const fwd = max(sp, 11.5);
  b.vel.set(sin(yaw) * fwd, min(b.vel.y, -2.5), cos(yaw) * fwd);
  b.yaw = yaw;
  b.peakY = max(b.peakY || b.pos.y, b.pos.y);
  const prevChain = b.trick?.chain || 0;
  skyTrick(b, { speed: b.vel.length(), agl: aglOf(W, b), fromBlade, chain: prevChain + 1 });
  R.move('Skydive');
  emitTrick(R, { kind: 'skydive', move: 'belly', label: 'Skydive', chain: b.trick.chain, agl: b.trick.agl });
}

function exitSkydive(R, w, landed = false, sup = null) {
  const b = R.body,
    T = b.trick;
  const wantBlade = !!w.blade && !!R.blade;
  const sp = hsp(b.vel);
  const way = sp > 0.4 ? atan2(b.vel.x, b.vel.z) : b.yaw;
  b.yaw = way;

  if (!landed) {
    // Exit back to normal air (or Spider web flight)
    b.trick = null;
    if (wantBlade && b.skate) {
      b.state = 'blade';
      b.skate.how = 'air';
      b.skate.way = way;
      b.skate.u = b.vel.length();
      b.skate.airT = 0.2;
      b.surf = null;
    } else {
      R.toAir();
    }
    return;
  }

  // Stylish flared landing from Skydive!
  const y = sup ? sup.y : R.world.terrainY(b.pos.x, b.pos.z);
  const chain = T?.chain || 1;
  b.pos.y = y;
  b.floorY = y;
  b.surf = sup?.surf || null;
  b.lift = 0;
  b.settled = true;
  b.trick = null;
  R.emit('land', { how: 'roll', drop: 2.2, vy: abs(b.vel.y), speed: sp, surface: surfaceOf(b.surf), airT: T?.t || 1 });

  if (wantBlade && b.skate) {
    const outSp = clamp(sp * 0.78, 5, 22);
    b.state = 'blade';
    b.skate.how = 'roll';
    b.skate.way = way;
    b.skate.u = outSp;
    b.skate.back = false;
    b.skate.face.x = 0;
    b.skate.face.v = 0;
    b.skate.stop = null;
    b.skate.turn = null;
    b.skate.sink.v = 2.6;
    b.vel.set(sin(way) * outSp, 0, cos(way) * outSp);
  } else {
    const outSp = clamp(sp * 0.48, 3.5, 9.0);
    b.vel.set(sin(way) * outSp, 0, cos(way) * outSp);
    b.state = 'ground';
    b.squat = 0.72;
  }
  const msg = chain > 1 ? `Skydive Landing ×${chain}!` : 'Skydive Flare!';
  R.move(msg);
  emitTrick(R, { kind: 'land', label: msg, chain });
}

// ---- what flying on the air has in common, high over the ground and in the wind tunnel (js/move/tunnel.js)
// the stick: → [dive -1..1 (forward is head down, back is flat), bank -1..1 (right)]
export function skyStick(b, w, o = [0, 0]) {
  o[0] = o[1] = 0;
  if (w.mag <= 0.1) return o;
  if (w.y !== undefined && w.x !== undefined && (abs(w.x) > 0.05 || abs(w.y) > 0.05)) {
    o[0] = clamp(w.y, -1, 1);
    o[1] = clamp(w.x, -1, 1);
  } else {
    const diff = angle(atan2(w.v.x, w.v.z) - b.yaw);
    o[0] = cos(diff) * w.mag;
    o[1] = -sin(diff) * w.mag;
  }
  return o;
}
// 1 Frontflip, 2 Backflip, 3 Barrel Roll, 4 Superman
export function askAero(R, T, w) {
  if (!w.trick || !SKY_MOVES[w.trick] || (T.aero && T.aeroT <= T.aeroDur * 0.55)) return;
  const m = SKY_MOVES[w.trick];
  T.aero = m;
  T.aeroT = 0;
  T.aeroDur = m.dur;
  T.label = m.label;
  T.chain = (T.chain || 1) + 1;
  R.move(`${m.label} ×${T.chain}`);
  emitTrick(R, { kind: 'skydive', move: m.id, label: m.label, chain: T.chain, agl: T.agl });
}
export function turnAero(T, dt) {
  if (!T.aero) {
    const k = Math.exp(-8 * dt);
    T.pitch *= k;
    T.roll *= k;
    T.grab *= k;
    return;
  }
  T.aeroT += dt;
  const u = clamp(T.aeroT / T.aeroDur, 0, 1),
    smooth = u * u * (3 - 2 * u);
  T.pitch = T.roll = T.grab = 0;
  if (T.aero.axis === 'pitch') T.pitch = T.aero.dir * TAU * smooth;
  else if (T.aero.axis === 'roll') T.roll = T.aero.dir * TAU * smooth;
  else T.grab = sin(u * PI);
  if (u >= 1) {
    T.aero = null;
    T.pitch = T.roll = T.grab = 0; // a whole turn is none
  }
}
// what every way to fly begins with
export function skyTrick(b, more) {
  b.prep = b.plant = b.absorb = b.act = b.climb = b.web = null;
  b.autoCrouch = b.under = b.slip = b.scramble = b.flew = false;
  b.surf = null;
  b.squat = b.lean = b.lift = 0;
  b.state = 'skydive';
  return (b.trick = {
    kind: 'skydive',
    slot: 0,
    move: 'belly',
    label: 'Skydive',
    t: 0,
    dive: 0, // -1 flat flare glide .. 0 belly spread-eagle .. +1 steep head-down dive
    bank: 0,
    pitch: 0,
    roll: 0,
    spin: 0,
    grab: 0,
    aero: null,
    aeroT: 0,
    aeroDur: 0,
    speed: 0,
    agl: 0,
    ...more,
  });
}
const STICK = [0, 0];

function stepSkydive(R, dt, w) {
  const b = R.body,
    W = R.world,
    T = b.trick;
  if (!T || T.kind !== 'skydive') return false;
  if (T.suit) return stepWing(R, dt, w);
  // X: the wingsuit spreads (js/move/wingsuit.js)
  if (w.suit && !T.tunnel) {
    startSuit(R);
    return stepWing(R, dt, { ...w, suit: false });
  }

  // Space: the parachute (js/move/chute.js)
  if (canOpen(R, w)) {
    openChute(R);
    return stepChute(R, dt, { ...w, jump: false });
  }
  // Press G again to exit Skydive, OR F in Spider mode to shoot a web mid-fall!
  if (w.skydive || (w.web && w.spider)) {
    exitSkydive(R, w, false);
    return false;
  }

  T.t += dt;

  askAero(R, T, w);

  // Forward/back pitch control from stick Y (W = dive steep, S = flat flare glide)
  // Left/right bank & turn from stick X (A/D)
  const [pitchIn, bankIn] = skyStick(b, w, STICK);

  const agl = aglOf(W, b);
  T.agl = agl;
  // Auto-flare gently in the final 4 m before ground
  const nearFlare = agl < 4.5 ? clamp((4.5 - agl) / 3.5, 0, 1) : 0;
  const targetDive = clamp(pitchIn - nearFlare * 0.85, -1, 1);
  T.dive += (targetDive - T.dive) * min(1, 5.5 * dt);

  const targetBank = clamp(bankIn * 0.82, -0.82, 0.82);
  T.bank += (targetBank - T.bank) * min(1, 6.0 * dt);
  b.bank = T.bank;

  // Banking carves yaw cleanly! (positive bankIn = right = decreasing yaw in +Z forward, +X left coordinates)
  const yawRate = -T.bank * 2.25;
  b.yaw = angle(b.yaw + yawRate * dt);

  // Aerodynamic target speeds based on dive (-1 flare .. 0 belly .. +1 head-down dive)
  const isSuper = T.aero?.axis === 'super';
  const targetSink =
    T.dive >= 0
      ? 14.5 + T.dive * 22.0 // 14.5 m/s belly → 36.5 m/s head-down dive
      : 14.5 + T.dive * 6.5; // 14.5 m/s belly → 8.0 m/s flat tracking flare
  const targetFwd = (T.dive >= 0 ? 16.5 + T.dive * 13.5 : 16.5 - T.dive * 6.5) * (isSuper ? 1.18 : 1.0);

  const curFwd = hsp(b.vel);
  const nextFwd = curFwd + (targetFwd - curFwd) * min(1, 3.2 * dt);
  const nextVy = b.vel.y + (-targetSink - b.vel.y) * min(1, 4.0 * dt);

  b.vel.set(sin(b.yaw) * nextFwd, nextVy, cos(b.yaw) * nextFwd);
  b.pos.x += b.vel.x * dt;
  b.pos.y += b.vel.y * dt;
  b.pos.z += b.vel.z * dt;
  W.pushOutTrunks(b.pos);
  W.keepOnTile(b.pos, b.vel);
  T.speed = b.vel.length();

  turnAero(T, dt);

  // Touchdown check
  const sup = W.support(b.pos.x, b.pos.z, b.pos.y + 1.2, b.pos.y + 0.8, SUP);
  if (b.pos.y <= sup.y + 0.08) {
    exitSkydive(R, w, true, sup);
    return true;
  }
  return true;
}

// ---- in the wingsuit (js/move/wingsuit.js): Space the parachute, X folds it back into a skydive, G lets go into a plain fall
function stepWing(R, dt, w) {
  if (canOpen(R, w)) {
    openChute(R);
    return stepChute(R, dt, { ...w, jump: false });
  }
  if (w.suit) {
    foldSuit(R);
    return stepSkydive(R, dt, { ...w, suit: false });
  }
  if (w.skydive) {
    exitSkydive(R, w, false);
    return false;
  }
  stepSuit(R, dt, w); // the step he touches down it puts him on the ground (a landing or a crash) itself
  return true;
}

// ========================================================================= Aerial Tricks (layered on air / blade-air / web-flight)
function stepAirTricks(R, dt, w) {
  const b = R.body,
    W = R.world;
  const air = isAirborne(b);

  // Landed from an aerial trick? Award clean combo!
  if (!air) {
    if (b.trick && b.trick.kind === 'air') {
      if (b.trick.move || b.trick.flips || b.trick.spins) {
        const parts = [];
        if (b.trick.flips) parts.push(b.trick.flips > 1 ? `${b.trick.flips}x Flip` : b.trick.label);
        else if (b.trick.spins) parts.push(`${b.trick.spins * 360} Spin`);
        else if (b.trick.label) parts.push(b.trick.label);
        const combo = b.trick.chain > 1 ? ` ×${b.trick.chain}` : '';
        const text = `${parts.join(' + ') || 'Clean Air'}${combo}!`;
        R.move(text);
        emitTrick(R, { kind: 'land', label: text, chain: b.trick.chain || 1 });
      }
      b.trick = null;
    }
    return;
  }

  // Pressing G in air enters Skydive Mode when high enough!
  const agl = aglOf(W, b);
  if (w.skydive && agl >= 1.8) {
    startSkydive(R, w);
    return;
  }

  // Start or chain an aerial trick on 1/2/3/4!
  if (w.trick && AIR_MOVES[w.trick]) {
    const m = AIR_MOVES[w.trick];
    const T = b.trick?.kind === 'air' ? b.trick : null;
    const sameBusy = T && T.move === m.id && T.t < T.dur * 0.72;
    if (!sameBusy) {
      const chain = (T?.chain || 0) + 1;
      const flips = (T?.flips || 0) + (m.axis === 'pitch' ? 1 : 0);
      const spins = (T?.spins || 0) + (m.axis === 'spin' ? 1 : 0);
      const title =
        m.axis === 'pitch' && flips > 1
          ? `Double ${m.label}`
          : m.axis === 'spin' && spins > 1
            ? `${spins * 360} Spin`
            : T
              ? m.label
              : flipName(m, b, b.airT ?? 9);
      b.trick = {
        kind: 'air',
        slot: w.trick,
        move: m.id,
        label: title,
        axis: m.axis,
        dir: m.dir,
        t: 0,
        dur: m.dur,
        pitch: 0,
        roll: 0,
        spin: 0,
        grab: 0,
        flips,
        spins,
        chain,
        agl,
      };
      R.move(chain > 1 ? `${title} ×${chain}` : title);
      emitTrick(R, { kind: 'air', move: m.id, label: title, chain, agl });
    }
  }

  const T = b.trick;
  if (!T || T.kind !== 'air' || !T.move) return;
  T.t += dt;
  T.agl = agl;
  const u = clamp(T.t / T.dur, 0, 1);
  // Ease in/out so the landing finishes upright and crisp
  const ease = u * u * (3 - 2 * u);
  if (T.axis === 'pitch') {
    T.pitch = T.dir * TAU * ease;
    T.grab = sin(u * PI) * 0.7;
  } else if (T.axis === 'spin') {
    T.spin = T.dir * TAU * ease;
    T.grab = sin(u * PI) * 0.4;
  } else if (T.axis === 'grab') {
    T.grab = sin(u * PI);
    T.roll = sin(u * PI) * 0.42;
    T.pitch = -sin(u * PI) * 0.22;
  } else if (T.axis === 'roll') {
    T.roll = T.dir * TAU * ease; // a side flip: over his shoulder, the knees in
    T.grab = sin(u * PI) * 0.6;
  }
  if (u >= 1) {
    T.pitch = T.roll = T.spin = T.grab = 0;
    T.move = null;
  }
}

// a dive comes down on his back: into the slide, or straight into the move asked for
function landDive(R, slot, w, D) {
  const chain = D?.chain || 0;
  R.body.trick = { chain };
  startBdSlide(R, slot, { ...w, crouch: false }, { locked: true, dive: true });
  R.body.trick.chain = Math.max(R.body.trick.chain, chain);
  if (!slot) R.move('Dive slide');
}

// ========================================================================= Entry point called from Rules.step()
// → true when Tricks moved the body this tick (bdslide or skydive); false when normal rules should run.
export function stepTricks(R, dt, w) {
  const b = R.body;
  // Don't interfere with standalone animal/breakdance modes
  if (R.squirrel || R.gibbon || R.dance) return false;
  if (R.tunnel?.step(R, dt, w)) return true; // the wind tunnel of this place: js/move/tunnel.js
  if (R.circus?.step(R, dt, w)) return true; // the circus of this place, its trampolines, nets and the catch: js/move/circus.js

  if (b.state === 'bdslide') return stepBdSlide(R, dt, w);
  if (b.state === 'skydive') return stepSkydive(R, dt, w);
  if (b.state === 'chute') {
    if (!w.skydive) return stepChute(R, dt, w); // false the step he touches down: the usual landing takes him
    cutAway(R); // G: he lets go of it, and falls free
    startSkydive(R, w);
    return stepSkydive(R, dt, { ...w, skydive: false });
  }
  if (b.state === 'air' && b.trick?.move === 'dive') return stepDive(R, dt, w, landDive);
  // X: the wingsuit, in the air high enough; standing on the lip of a drop, a leap off it first
  if (b.suitAfter != null && b.state === 'air') {
    b.suitAfter -= dt;
    if (b.suitAfter <= 0 && aglOf(R.world, b) >= 2) {
      startSuit(R);
      return stepSkydive(R, dt, w);
    }
  } else if (b.suitAfter != null) b.suitAfter = null;
  if (canSuit(R, w)) {
    startSuit(R);
    return stepSkydive(R, dt, { ...w, suit: false });
  }
  if (w.suit && FOOTED.has(b.state) && !exitJump(R)) R.emit('nosuit', { why: 'low' });
  // Crouch in the air after a run-up: the dive (js/move/dive.js)
  if (canDive(R, w)) {
    startDive(R, w);
    return stepDive(R, dt, { ...w, crouchTap: false, trick: 0 }, landDive);
  }
  // Crouch in the air on foot without enough run: say so (a drop or the last moment before landing is the roll, which needs no word)
  if (w.crouchTap && b.state === 'air' && !b.flew && whyNoDive(R) === 'slow') R.emit('nodive', { why: 'slow' });
  // Space high in a fall: the parachute (not over a trampoline or the circus's net, where Space is the push of the next bounce)
  if (canOpen(R, w) && !R.circus?.bedAt(b.pos.x, b.pos.z)) {
    openChute(R);
    return stepChute(R, dt, { ...w, jump: false });
  }

  // Trigger Breakdance-Slide directly on 1/2/3/4 while rolling on Rollerblades or crouching/sliding
  if (w.trick && w.trick >= 1 && w.trick <= 4 && BDSLIDE_MOVES[w.trick] && canStartBdSlide(b, w)) {
    startBdSlide(R, w.trick, w, { locked: !w.crouch });
    return stepBdSlide(R, dt, { ...w, trick: 0 });
  }

  // On Rollerblades (or fast on foot): pressing Crouch while moving fast or going downhill drops into a downhill slide!
  if (
    w.crouch &&
    ((b.state === 'blade' &&
      b.skate?.how === 'roll' &&
      !b.skate.duck &&
      ((b.skate.u || 0) > 1.8 || (b.skate.grade || 0) < -0.05)) ||
      (b.state === 'slide' && (b.grade || 0) < -0.08))
  ) {
    startBdSlide(R, 0, w, { locked: false });
    return stepBdSlide(R, dt, { ...w, trick: 0 });
  }

  // Trigger Skydive directly when pressing G while airborne and high enough
  if (w.skydive && isAirborne(b) && aglOf(R.world, b) >= 1.8) {
    startSkydive(R, w);
    return stepSkydive(R, dt, { ...w, skydive: false });
  }

  // Layer aerial tricks on top of normal air / blade-air / web-flight
  stepAirTricks(R, dt, w);
  return false;
}
