// Swimming: in water deeper than he stands in, he swims. On the surface, down under it, and in the water's whole depth; moves of a dance
// under water on 1 to 4, one after the other like those of the skydive. Pure rules: no page, no meshes, runs in plain node.
//
//   R.water = (x, z) => the height of the water's face there, or NaN where there is none        (js/move/swim-page.js gives it in the page)
//   step(R, dt, w)  → true when it moved the body this step (he swims, or has just gone in); js/move/rules.js asks it before the tricks
//
// He goes in: walking in until the water stands over his chest (SWIM.enterDeep), or falling into it from anywhere (a jump, a fall, a skydive, the
// parachute): the water takes his speed quickly (drag that grows with the square of it), so the higher he jumps from, the deeper he goes, but
// never more than a few metres; then he comes up by himself. He comes out: walking up a beach (where it is shallower than SWIM.standDeep he
// stands), or climbing onto an edge that stands up to SWIM.outUp over the water (push against it, or Space).
// On the surface: the stick swims (Shift: the crawl, else the breaststroke), still he treads water; C (or tapped) dives down. Under: the stick
// swims, C held goes down, Space held goes up, nothing held and he rises slowly. A breath lasts SWIM.breath seconds under; at the surface it
// comes back. Out of breath he goes up by himself. 1 to 4: Barrel Roll, Dolphin Wave, Somersault, Water Spin (SWIM_MOVES).
//
// body.state 'swim', body.swim = { t, under (head under), depth (his middle under the face, m), level (of the face), floor, air (0..1 of a breath),
//   style ('tread' | 'breast' | 'crawl' | 'glide' | 'fly'), stroke (phase, rad), pitch (0 upright .. PI/2 lying on the water .. PI head down),
//   lean (rad, his turn), move (SWIM_MOVES row or null), moveT, chain, label, roll, flip, spin, wave, open (0..1 arms out), tuck (0..1),
//   out ({ t, T, from, to, yaw } while he climbs out), up (Space held), gasp (out of breath), auto (he comes up after going in) }
// What he looks like: js/anim/swim.js. Metres, seconds, radians, Y up.
import { FOOTED, G0, clamp, hsp } from './common.js';
import { stepTricks } from './tricks.js';

const { sin, cos, abs, atan2, hypot, max, min, exp, PI } = Math;
const TAU = PI * 2;
const angle = (a) => atan2(sin(a), cos(a));
const SUP = { y: 0, surf: null };

export const SWIM = {
  enterDeep: 1.35, // m of water where his feet are: he swims (chest deep)
  standDeep: 1.05, // m: shallower than this under him at the surface, he stands up
  mid: 0.92, // m: his middle over body.pos, as the figure is drawn (js/anim/swim.js)
  float: 0.16, // m: his middle under the face when he lies on it and swims
  tread: 0.6, // m: when he treads water upright, the head out
  slow: 1.15, // m/s on the surface, breaststroke
  crawl: 1.9, // m/s, the crawl (Shift)
  glide: 1.45, // m/s under water
  fly: 2.35, // m/s under water with Shift: the dolphin kick
  acc: 2.4, // m/s² to his speed
  down: 1.6, // m/s with C held
  up: 1.9, // m/s with Space held
  buoy: 0.5, // m/s he rises by himself
  surge: 1.25, // m/s he comes up after going in, or out of breath
  drag: 0.45, // per metre per second of speed more than he wants: the water takes a fast body's speed quickly
  ease: 1.6, // per second: and a slow one's gently
  duck: 2.6, // m/s down when he dives from the surface
  head: 0.75, // m: his middle this far under the face, all of him is under
  breath: 32, // s of air under water
  refill: 3.5, // s to a full breath at the surface
  outUp: 1.95, // m: the highest edge over the water he climbs out onto
  outT: 1.15, // s to climb out
  floor: 0.42, // m: his middle never nearer the floor than this
};
export const SWIM_MOVES = {
  1: { id: 'roll', label: 'Barrel Roll', dur: 1.0, push: 1.3 },
  2: { id: 'wave', label: 'Dolphin Wave', dur: 1.25, push: 2.4 },
  3: { id: 'flip', label: 'Somersault', dur: 1.15, push: 0.3 },
  4: { id: 'spin', label: 'Water Spin', dur: 1.45, push: 0, rise: 0.35 },
};
const STATES_IN = new Set([
  'ground',
  'line',
  'balance',
  'crawl',
  'slide',
  'air',
  'skydive',
  'chute',
  'bdslide',
  'blade',
  'web',
  'stun',
  'roll',
]);

// the water at a place: { level, floor, deep } or null; floor is what he would stand on there
export function waterAt(R, x, z, top = 1e4) {
  const f = R.water?.(x, z);
  if (!Number.isFinite(f)) return null;
  const floor = R.world.support(x, z, min(top, f + 0.5), min(top, f + 0.5), SUP).y;
  return { level: f, floor, deep: f - floor };
}
export const swimming = (b) => b.state === 'swim' && !!b.swim;

function begin(R, W, from) {
  const b = R.body;
  b.prep = b.plant = b.absorb = b.act = b.climb = b.web = null;
  b.autoCrouch = b.under = b.slip = b.scramble = b.flew = b.settled = false;
  b.surf = null;
  b.squat = b.lean = b.lift = 0;
  b.trick = null;
  if (b.skate) {
    delete b.skate;
    delete b.way;
  }
  if (b.state === 'chute') R.emit('chute', { on: false, how: 'water' });
  b.state = 'swim';
  b.swim = {
    t: 0,
    under: false,
    depth: W.level - (b.pos.y + SWIM.mid),
    level: W.level,
    floor: W.floor,
    air: b.swim?.air ?? 1,
    style: 'tread',
    stroke: 0,
    pitch: from === 'walk' ? 0.15 : 0.4,
    lean: 0,
    move: null,
    moveT: 0,
    chain: 0,
    label: '',
    roll: 0,
    flip: 0,
    spin: 0,
    mr: 0, // the move's own turns, and what is left of the one before (rr rf rs)
    mf: 0,
    ms: 0,
    rr: 0,
    rf: 0,
    rs: 0,
    wave: 0,
    open: 0,
    tuck: 0,
    out: null,
    up: false,
    gasp: false,
    auto: from === 'fall',
    dive: 0,
    pushT: 0,
  };
  return b.swim;
}

// he goes in, if he is where the water is deep enough and he is in it; → true when he did
function enter(R, w) {
  const b = R.body;
  if (!STATES_IN.has(b.state)) return false;
  const W = waterAt(R, b.pos.x, b.pos.z, b.pos.y + 1.5);
  if (!W || W.deep < SWIM.enterDeep) return false;
  if (
    FOOTED.has(b.state) ||
    b.state === 'stun' ||
    b.state === 'roll' ||
    (b.state === 'blade' && b.skate?.how !== 'air')
  ) {
    if (W.level - b.pos.y < SWIM.enterDeep) return false; // standing: the water to his chest
    const S = begin(R, W, 'walk');
    b.vel.y = 0;
    b.pos.y = W.level - SWIM.tread - SWIM.mid;
    S.depth = SWIM.tread;
    R.emit('swim', { on: true, how: 'walk' });
    return true;
  }
  if (b.pos.y > W.level - 0.05) return false; // falling: once his feet are in it
  const speed = b.vel.length(),
    vy = b.vel.y;
  begin(R, W, 'fall');
  b.pos.y = min(b.pos.y, W.level - 0.05);
  R.emit('splash', { speed, vy, x: b.pos.x, y: W.level, z: b.pos.z, big: speed > 9 });
  R.emit('swim', { on: true, how: 'fall', speed });
  if (speed > 6) R.move(speed > 16 ? 'Cliff Dive' : 'Splash');
  return true;
}

// on his feet again, where it is shallow
function stand(R, W) {
  const b = R.body;
  b.swim = null;
  b.trick = null;
  b.pos.y = W.floor;
  b.vel.y = 0;
  b.state = R.footState?.(null) || 'ground';
  b.settled = true;
  b.squat = 0.2;
  R.emit('swim', { on: false, how: 'stand' });
}

// an edge he can climb out onto, ahead the way dir points: → { x, y, z } (where he will stand) or null
function edgeAhead(R, S, dx, dz) {
  const b = R.body,
    lv = S.level;
  for (const k of [0.45, 0.75, 1.05]) {
    const x = b.pos.x + dx * k,
      z = b.pos.z + dz * k,
      top = R.world.support(x, z, lv + SWIM.outUp + 0.2, lv + SWIM.outUp + 0.2, SUP).y;
    if (top < lv - 0.25 || top > lv + SWIM.outUp) continue;
    if (top - S.floor < 0.8) return null; // the ground just rises: a beach, he will stand up on it
    const x2 = b.pos.x + dx * (k + 0.55),
      z2 = b.pos.z + dz * (k + 0.55),
      on = R.world.support(x2, z2, top + 0.5, top + 0.5, SUP).y;
    if (abs(on - top) > 0.5) continue; // no room to stand up there
    return { x: x2, y: on, z: z2 };
  }
  return null;
}
function climbOut(R, S, to) {
  const b = R.body;
  S.out = {
    t: 0,
    T: SWIM.outT,
    from: { x: b.pos.x, y: b.pos.y, z: b.pos.z },
    to,
    yaw: atan2(to.x - b.pos.x, to.z - b.pos.z),
  };
  S.move = null;
  b.vel.set(0, 0, 0);
  R.emit('swim', { on: false, how: 'climb', up: to.y - S.level });
}
function stepOut(R, S, dt) {
  const b = R.body,
    O = S.out;
  O.t += dt;
  const u = clamp(O.t / O.T, 0, 1),
    up = u < 0.55 ? smooth(u / 0.55) : 1, // hands on the edge, a pull and a press up
    on = u < 0.4 ? 0 : smooth((u - 0.4) / 0.6); // then a knee on it, and he stands
  b.yaw = O.yaw;
  b.pos.x = O.from.x + (O.to.x - O.from.x) * on;
  b.pos.z = O.from.z + (O.to.z - O.from.z) * on;
  b.pos.y = O.from.y + (O.to.y - O.from.y) * up;
  S.pitch = 0.2 * sin(u * PI);
  if (u < 1) return;
  b.swim = null;
  b.pos.set(O.to.x, O.to.y, O.to.z);
  b.vel.set(0, 0, 0);
  b.state = 'ground';
  b.settled = true;
  b.squat = 0.35;
  R.move('Climb Out');
}
const smooth = (x) => {
  x = clamp(x, 0, 1);
  return x * x * (3 - 2 * x);
};

// 1 Barrel Roll, 2 Dolphin Wave, 3 Somersault, 4 Water Spin; a new one once the one before is more than half done
function askMove(R, S, w) {
  const m = SWIM_MOVES[w.trick];
  if (!m || S.gasp || S.out || (S.move && S.moveT < S.move.dur * 0.55)) return;
  if (S.move) {
    S.rr += S.mr; // the one before goes on to its end beside this one (turnMove)
    S.rf += S.mf;
    S.rs += S.ms;
    S.mr = S.mf = S.ms = 0;
  }
  S.move = m;
  S.moveT = 0;
  S.chain = (S.chain || 0) + 1;
  S.label = m.label;
  if (!S.under) {
    R.body.vel.y = min(R.body.vel.y, -SWIM.duck); // from the surface he dives into it
    S.auto = false;
  }
  R.move(S.chain > 1 ? `${m.label} ×${S.chain}` : m.label);
  R.emit('trick', { kind: 'swim', move: m.id, label: m.label, chain: S.chain });
}
// what a move does to the figure and to his way, this step
function turnMove(R, S, dt) {
  const m = S.move,
    k = exp(-7 * dt);
  // what is left of a move that the next one cut short goes on round to a whole turn, beside the new one
  const rest = (a) => {
    const t = Math.round(a / TAU) * TAU,
      n = a + (t - a) * (1 - exp(-5 * dt));
    return abs(t - n) < 0.02 ? 0 : n; // a whole turn is none
  };
  S.rr = rest(S.rr);
  S.rf = rest(S.rf);
  S.rs = rest(S.rs);
  if (!m) {
    S.mr = S.mf = S.ms = 0;
    S.wave *= k;
    S.open *= k;
    S.tuck *= k;
    if (S.t - (S.lastT ?? -9) > 1.6) S.chain = 0; // the chain lasts while one move follows the next
  } else {
    S.moveT += dt;
    S.lastT = S.t;
    const u = clamp(S.moveT / m.dur, 0, 1),
      e = smooth(u),
      bell = sin(u * PI);
    S.wave = m.id === 'wave' ? max(bell, S.wave * k) : S.wave * k;
    S.open =
      m.id === 'spin'
        ? smooth(min(1, u * 3)) * (1 - smooth((u - 0.8) * 5))
        : m.id === 'roll'
          ? max(bell * 0.6, S.open * k)
          : S.open * k;
    S.tuck = m.id === 'flip' ? max(bell, S.tuck * k) : S.tuck * k;
    S.mr = m.id === 'roll' ? TAU * e : 0;
    S.mf = m.id === 'flip' ? -TAU * e : 0;
    S.ms = m.id === 'spin' ? TAU * 1.5 * e : 0;
    if (u >= 1) {
      S.move = null;
      S.mr = S.mf = S.ms = 0; // a whole turn is none
    }
  }
  S.roll = S.rr + S.mr;
  S.flip = S.rf + S.mf;
  S.spin = S.rs + S.ms;
  return m && S.move ? m.push * sin(clamp(S.moveT / m.dur, 0, 1) * PI) * 1.6 : 0; // m/s ahead, most in the middle of the move
}

// A cliff over deep water, as the ground of a place has it: one height a place, so its face is a slope two metres wide, and who falls past it
// would land on that slope and slide down the face into the water. Over such a face (steeper than FACE) with deep water just out from it,
// the fall is his own until he is in the water: nothing on the face holds him, and he goes a little away from it (b.swim.fall).
const FACE = 1.8,
  WALL = 6;
function overFace(R, b) {
  const W = R.world,
    x = b.pos.x,
    z = b.pos.z,
    e = 0.6,
    gx = (W.terrainY(x + e, z) - W.terrainY(x - e, z)) / (2 * e),
    gz = (W.terrainY(x, z + e) - W.terrainY(x, z - e)) / (2 * e),
    s = hypot(gx, gz);
  if (s < FACE) return null;
  // only a fall past the face, or a body on the face itself (much steeper than any bank one walks beside)
  if (s < WALL && (b.state !== 'air' || b.pos.y - W.terrainY(x, z) < 0.6)) return null;
  const ox = -gx / s,
    oz = -gz / s; // down the face: away from the rock
  for (const k of [1.2, 2.4, 3.6]) {
    const A = waterAt(R, x + ox * k, z + oz * k);
    if (A && A.deep > 2 && b.pos.y > A.level) return { ox, oz };
  }
  return null;
}
function stepFall(R, dt, w) {
  const b = R.body,
    F = b.swim;
  // the tricks of the air go on (flips on the way down; a skydive, the parachute take him over)
  if (stepTricks(R, dt, w) || b.state !== 'air') {
    if (b.swim === F) b.swim = null;
    return true;
  }
  b.vel.y -= G0 * R.gf * dt;
  const out = b.vel.x * F.ox + b.vel.z * F.oz;
  if (out < 1.4) {
    b.vel.x += F.ox * (1.4 - out) * min(1, 6 * dt);
    b.vel.z += F.oz * (1.4 - out) * min(1, 6 * dt);
  }
  b.pos.addScaledVector(b.vel, dt);
  R.world.keepOnTile(b.pos, b.vel);
  b.airT += dt;
  b.peakY = max(b.peakY, b.pos.y);
  const A = waterAt(R, b.pos.x, b.pos.z);
  if (A && b.pos.y <= A.level - 0.05) {
    b.swim = null;
    enter(R, w);
    return true;
  }
  if (!A && !overFace(R, b) && b.pos.y <= R.world.terrainY(b.pos.x, b.pos.z) + 0.05) b.swim = null; // on land after all: the usual landing
  return true;
}

// one step in the water (or going in); → true when the body was moved here
export function step(R, dt, w) {
  const b = R.body;
  if (b.state !== 'swim') {
    if (!R.water) return false;
    if (b.state === 'air' && b.swim?.fall) return stepFall(R, dt, w);
    if ((b.state === 'air' || b.state === 'slide') && b.vel.y < 0.5) {
      const F = overFace(R, b);
      if (F) {
        if (b.state === 'slide') {
          R.toAir();
          b.vel.y = min(b.vel.y, 0);
        }
        b.swim = { fall: true, ox: F.ox, oz: F.oz };
        return stepFall(R, dt, w);
      }
    }
    if (b.swim) b.swim = null;
    if (!enter(R, w)) return false;
  }
  const S = b.swim,
    Wt = R.world;
  if (!S) {
    b.state = 'air';
    return false;
  }
  S.t += dt;
  if (S.out) {
    stepOut(R, S, dt);
    return true;
  }
  const c0 = b.pos.y + SWIM.mid,
    W = waterAt(R, b.pos.x, b.pos.z, c0 + 0.6);
  if (!W) {
    // no water here any more (he was carried off its edge): he falls
    b.swim = null;
    R.toAir();
    return true;
  }
  S.level = W.level;
  S.floor = W.floor;
  S.depth = W.level - c0;
  S.under = S.depth > SWIM.head;
  if (w.jump) S.up = true;
  if (w.jumpEnd) S.up = false;

  // ---- the breath
  if (S.under) S.air = max(0, S.air - (dt / SWIM.breath) * (w.run ? 1.35 : 1) * (S.move ? 1.25 : 1));
  else S.air = min(1, S.air + dt / SWIM.refill); // the head out of the water
  if (S.air <= 0 && !S.gasp) {
    S.gasp = true;
    S.move = null;
    R.emit('breath', { out: true });
  }
  if (S.gasp && !S.under) {
    S.gasp = false;
    R.emit('breath', { out: false });
  }

  // ---- what he is asked to do
  if (w.trick >= 1 && w.trick <= 4) askMove(R, S, w);
  const ahead = turnMove(R, S, dt);
  const surface = S.depth < SWIM.head && !S.auto && !(b.vel.y < -0.8),
    fast = !!w.run,
    sp = surface ? (fast ? SWIM.crawl : SWIM.slow) : fast ? SWIM.fly : SWIM.glide,
    mag = clamp(w.mag || 0, 0, 1),
    wx = mag > 0.08 ? (w.v.x / (hypot(w.v.x, w.v.z) || 1)) * mag * sp : 0,
    wz = mag > 0.08 ? (w.v.z / (hypot(w.v.x, w.v.z) || 1)) * mag * sp : 0,
    fx = sin(b.yaw),
    fz = cos(b.yaw);
  // up and down
  let vyWant;
  if (surface) {
    // on the surface: lying on it as he swims, upright as he treads water
    if ((w.crouchTap || (w.crouch && S.t > 0.3)) && S.air > 0.3) {
      b.vel.y = -SWIM.duck;
      vyWant = -SWIM.down;
      S.auto = false;
      S.dive = 0.9; // a tap takes him a good way down; held, he goes on down
      R.emit('swim', { on: true, how: 'dive' });
    } else {
      const lying = smooth(hsp(b.vel) / 0.7),
        want = SWIM.tread + (SWIM.float - SWIM.tread) * lying;
      vyWant = clamp((S.depth - want) * 3.2, -1.2, 1.2);
    }
  } else if (S.gasp || S.auto) {
    vyWant = SWIM.surge;
    if ((S.t > 0.5 && (mag > 0.3 || w.crouch)) || S.move || (S.depth < SWIM.tread && b.vel.y > 0)) S.auto = false;
  } else vyWant = w.crouch || (S.dive > 0 && !S.up) ? -SWIM.down : S.up ? SWIM.up : SWIM.buoy;
  S.dive = max(0, (S.dive || 0) - dt);
  if (S.move?.rise) vyWant += S.move.rise;
  if (!S.under && S.depth < SWIM.tread + 0.3 && vyWant > 0 && !surface)
    vyWant = min(vyWant, (S.depth - SWIM.float) * 3);
  // the water's hold: what he wants, and what he still carries comes to it quickly when it is a lot and gently when it is a little
  const gx = wx + fx * ahead,
    gz = wz + fz * ahead,
    dx = b.vel.x - gx,
    dy = b.vel.y - vyWant,
    dz = b.vel.z - gz,
    more = hypot(dx, dy, dz),
    hold = exp(-(SWIM.ease + SWIM.drag * more) * dt),
    reach = mag > 0.08 || ahead > 0 ? exp(-(SWIM.acc / max(sp, 0.5)) * dt) : hold;
  b.vel.x = gx + dx * min(hold, reach);
  b.vel.z = gz + dz * min(hold, reach);
  b.vel.y = vyWant + dy * hold;
  // ---- moving; rock that stands higher than his middle is a wall he swims along, not into
  const x0 = b.pos.x,
    z0 = b.pos.z,
    c1 = b.pos.y + SWIM.mid,
    open = (x, z) => {
      const A = waterAt(R, x, z, c1 + 0.6);
      return !!A && A.floor < c1 - 0.25;
    };
  b.pos.y += b.vel.y * dt;
  b.pos.x += b.vel.x * dt;
  b.pos.z += b.vel.z * dt;
  if (!open(b.pos.x, b.pos.z)) {
    if (open(b.pos.x, z0)) {
      b.pos.z = z0;
      b.vel.z = 0;
    } else if (open(x0, b.pos.z)) {
      b.pos.x = x0;
      b.vel.x = 0;
    } else {
      b.pos.x = x0;
      b.pos.z = z0;
      b.vel.x = b.vel.z = 0;
    }
  }
  Wt.pushOutTrunks(b.pos, b.vel);
  Wt.keepOnTile(b.pos, b.vel);
  const W2 = waterAt(R, b.pos.x, b.pos.z, b.pos.y + SWIM.mid + 0.6) || W;
  // never through the floor, nor out of the top of the water by more than his head
  const lowest = W2.floor + SWIM.floor - SWIM.mid;
  if (b.pos.y < lowest) {
    b.pos.y = lowest;
    if (b.vel.y < 0) b.vel.y = 0;
  }
  const highest = W2.level - SWIM.float * 0.5 - SWIM.mid;
  if (b.pos.y > highest) {
    b.pos.y = highest;
    if (b.vel.y > 0) b.vel.y = 0;
  }
  S.depth = W2.level - (b.pos.y + SWIM.mid);
  S.under = S.depth > SWIM.head;
  if (!S.under && S.wasUnder) R.emit('swim', { on: true, how: 'surface', air: S.air });
  S.wasUnder = S.under;
  // ---- which way he faces, how he lies, how he strokes
  const h = hsp(b.vel);
  if (h > 0.25 && !S.move) b.yaw = angle(b.yaw + clamp(angle(atan2(b.vel.x, b.vel.z) - b.yaw), -3 * dt, 3 * dt));
  else if (mag > 0.08 && !S.move) b.yaw = angle(b.yaw + clamp(angle(atan2(wx, wz) - b.yaw), -2.2 * dt, 2.2 * dt));
  const pitchWant = surface
    ? 0.25 + (fast ? 1.15 : 0.92) * smooth(h / 0.7) // the breaststroke with the head up out of the water, the crawl flatter
    : S.move?.id === 'spin'
      ? 0.12
      : h + abs(b.vel.y) > 0.35
        ? clamp(atan2(h, b.vel.y), 0.25, PI - 0.25)
        : 0.85;
  S.pitch += (pitchWant - S.pitch) * (1 - exp(-3.5 * dt));
  S.style = surface ? (h < 0.35 ? 'tread' : fast ? 'crawl' : 'breast') : fast && h > 0.6 ? 'fly' : 'glide';
  const cycle = { tread: 1.1, breast: 1.25, crawl: 1.0, glide: 1.35, fly: 0.62 }[S.style];
  S.stroke += (TAU / cycle) * dt * (S.style === 'tread' ? 0.8 : 0.45 + 0.55 * clamp(h / sp, 0, 1.3));
  if (surface && S.style !== 'tread') {
    const half = Math.floor(S.stroke / PI);
    if (half !== S.half) R.emit('stroke', { style: S.style, speed: h });
    S.half = half;
  }
  // ---- out of the water: shallow enough to stand, or an edge to climb onto
  if (!S.under && W2.deep < SWIM.standDeep && (mag < 0.08 || b.vel.y >= -0.2)) {
    stand(R, W2);
    return true;
  }
  if (!S.under && S.depth < 1.0 && !S.move) {
    const go = mag > 0.3 || w.jump;
    S.pushT = go ? S.pushT + dt : 0;
    if (go && (S.pushT > 0.25 || w.jump)) {
      const dx2 = mag > 0.3 ? wx / (hypot(wx, wz) || 1) : fx,
        dz2 = mag > 0.3 ? wz / (hypot(wx, wz) || 1) : fz,
        to = edgeAhead(R, S, dx2, dz2);
      if (to) climbOut(R, S, to);
    }
  }
  return true;
}
