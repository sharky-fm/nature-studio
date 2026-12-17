// Rollerblades: the rules. No DOM, no meshes, runs in plain node. Loaded by js/move/blade-mode.js when the mode is chosen, never before.
// The idea: an inline skate rolls almost freely along its wheels and hardly at all across them. So a skater is one number, his speed
// along the ground, and one direction, the way he rolls; what he does is push, lean, brake, turn his body round, and jump.
//
//   intent.blade  the skates are on. The stick says where to: ahead of him = stroke, to the side = lean into a turn, against the way he
//                 rolls = brake (a drag; from speed a hockey stop), nothing = roll on.   crouch = tuck.   jump.   action = turn round
//   body.state 'blade', and body.skate, everything else about it (the figure reads the same: js/anim/blade.js):
//     how    'roll' | 'air' | 'grind' | 'fall'
//     way    the direction he moves in (a yaw), also in body.way for the camera;   u  m/s along the ground;   grade  its rise over run that way
//     back   he rolls backward;   face.x  how far the body is turned from the way (0, or half a turn when backward, between in turns and stops)
//     om.x   rad/s: how fast the way turns;   lean  rad, + to his left when he faces the way: tan(lean) = u * om / g, always
//     on, amp, T, effort   stroking or not, how big (0..1), seconds per stroke;   body.ph: pi per stroke, the left leg's first
//     cross  0..1 crossing over in a turn;   tuck 0..1;   push  the acceleration along the way / g;   sink.x  m: how far the knees give
//     stop   null | 'drag' | 'hockey';   turn  null | { t, T, dir, kind: 'mohawk' | 'three' };   bal  -1..1 on a rail;   t, T2  the clock of a fall
//   events  stroke { foot, power, speed, surface }   skid { speed, surface, way }   grind { on, speed, surface }   tumble { speed }
//           and the usual jump, land, bump, move ('180', '360', 'Big air', 'Grind')
//
// world.firm(x, z) → 0 (leaves and roots) .. 1 (path, road, deck), world.wet(x, z) → m into the water: js/move/blade-ground.js; may be missing.
// world.park: the wooden ramps and the rail (js/move/blade-park.js), put among the obstacles while the skates are on.
import { bole } from './world.js';
import { follow } from '../anim/blend.js';
import { G0, FOOTED, clamp, hsp } from './common.js';
import { surfaceOf } from './events.js';

const BOLE = { x: 0.5, z: 0.5, r: 0.5 };

export const BLADE = {
  over: 0.64,
  step: 0.24,
  tall: 1.8,
  low: 0.78, // m: what one jump clears; what he rides or hops over; the body's height, and in a tuck
  roll: { path: 0.14, rough: 0.36, wood: 0.1, log: 0.42, rock: 0.28, net: 1.5, water: 3.4 }, // m/s²: what rolling costs
  drag: [0.0028, 0.0016], // 1/m: the air, upright and in a tuck
  soft: 0.006, // 1/m: leaves and roots take more the faster he goes
  pace: { cruise: 9.6, sprint: 13.4, back: 6.4, wade: 2.0 },
  most: 28, // m/s
  push: { acc: 4.8, power: 9.2, sprint: 13.8, back: 5.0 }, // m/s², W/kg
  edge: [0.5, 0.73],
  turn: 3.2,
  scrub: 1.2, // rad: the most he can lean on leaves and on a path; rad/s at walking speed; m/s² lost at 45°
  stroke: [0.42, 0.78], // s
  brake: [0.9, 2.9],
  hockey: [4.6, 6.2, 4.3], // m/s²: a drag and a T-stop; a hockey stop on leaves, on a path, and from what speed
  stand: 1.1, // m/s²: a slope he can stand on, skates across
  jump: [2.35, 3.3],
  dip: 0.11,
  tuck: 0.24, // m/s: a tap and a full one; s; m the feet are pulled up
  spin: 13.5, // rad/s
  fallHit: 4.6,
  fallDrop: 2.5,
  fallT: 1.15, // m/s into a thing; m; s
  rail: 1.0, // m/s² lost on a rail
};
const B = BLADE,
  PI = Math.PI,
  SUP = { y: 0, surf: null },
  FAR = { y: 0, surf: null },
  G = [0, 0],
  P0 = { x: 0, z: 0 },
  DIR = { x: 0, y: 0, z: 0 },
  isBranch = (c) => c.kind === 'branch';
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  lerp = (a, b, t) => a + (b - a) * t,
  smooth = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  };
const at = (W, x, z, top, o) => W.support(x, z, top, top, o),
  spring = (x = 0) => ({ x, v: 0 });

// ---------------------------------------------------------------- on and off
export function skates(way = 0, u = 0) {
  return {
    how: 'roll',
    way,
    u,
    back: false,
    face: spring(),
    om: spring(),
    lean: 0,
    grade: 0,
    push: 0,
    on: false,
    amp: 0,
    effort: 0,
    T: B.stroke[0],
    cross: 0,
    crossT: 0,
    tuck: 0,
    sink: spring(),
    stop: null,
    side: 1,
    turn: null,
    prep: null,
    wait: 0,
    firm: 0.6,
    airT: 0,
    rot: 0,
    goal: 0,
    spin: 0,
    duck: false,
    hop: false,
    leapt: false,
    dodge: 0,
    dodgeT: 0,
    dodgeN: 0,
    dodgeAt: 0,
    pressT: 0,
    bal: 0,
    balV: 0,
    off: 0,
    rail: null,
    t: 0,
    T2: 0,
    buf: 0,
    skidT: 0,
    last: 1,
  };
}
function on(R) {
  const b = R.body,
    sp = hsp(b.vel),
    air = b.state === 'air';
  for (const k of ['prep', 'plant', 'absorb', 'web', 'act', 'climb']) b[k] = null;
  for (const k of ['slip', 'scramble', 'autoCrouch', 'under', 'flew', 'settled', 'fromJump']) b[k] = false;
  b.squat = b.bank = b.lean = b.lift = 0;
  b.state = 'blade';
  b.skate = skates(sp > 0.5 ? Math.atan2(b.vel.x, b.vel.z) : b.yaw, sp);
  b.floorY = b.pos.y;
  b.ph = 0;
  if (air) {
    b.skate.how = 'air';
    b.surf = null;
  }
}
export function off(R) {
  const b = R.body,
    S = b.skate,
    air = S && (S.how === 'air' || S.how === 'grind');
  if (S && S.u > 1) b.yaw = S.way;
  delete b.skate;
  delete b.way;
  delete b.floorY;
  b.grade = 0;
  b.lift = 0;
  b.settled = false;
  b.ph = 0;
  const v = hsp(b.vel),
    k = v > 6.5 ? 6.5 / v : 1;
  b.vel.x *= k;
  b.vel.z *= k;
  if (air) R.toAir();
  else {
    b.vel.y = 0;
    b.state = R.footState(b.surf);
  }
}

// → true when this file has moved the body
export function step(R, dt, w) {
  const b = R.body,
    W = R.world;
  if (!w.blade) {
    if (b.state === 'blade') off(R);
    return false;
  }
  if (b.state !== 'blade') {
    if (!FOOTED.has(b.state) && b.state !== 'air') return false;
    on(R);
  } else if (!b.skate) on(R);
  if (W.park?.length && W.placed[W.placed.length - 1] !== W.park[W.park.length - 1]) W.obs = W.placed.concat(W.park); // placed: what is put there; obs, read, is everything solid
  const S = b.skate;
  S.buf = w.jump ? 0.15 : Math.max(0, S.buf - dt);
  S.wait = Math.max(0, S.wait - dt);
  if (W.obs.some(isBranch) && S.how === 'roll') {
    DIR.x = Math.sin(S.way);
    DIR.z = Math.cos(S.way);
    S.duck = !!W.overlapsAt(b.pos, B.tall, isBranch) || (S.u > 0.8 && !!W.branchAhead(b.pos, DIR, 0.5 + 0.4 * S.u));
  } else S.duck = false; // under a low branch he ducks by himself
  S.tuck += ((w.crouch || S.duck ? 1 : 0) - S.tuck) * (1 - Math.exp(-9 * dt));
  const K = S.sink;
  K.v += (-150 * K.x - 19 * K.v) * dt;
  K.x = clamp(K.x + K.v * dt, -0.04, 0.4);
  if (S.how === 'roll') roll(R, dt, w);
  else if (S.how === 'air') air(R, dt, w);
  else if (S.how === 'grind') grind(R, dt, w);
  else fall(R, dt, w);
  S.way = angle(S.way);
  b.way = S.way;
  b.grade = S.how === 'roll' || S.how === 'fall' ? S.grade : 0;
  return true;
}

// ---------------------------------------------------------------- what is under him
const kindOf = (s) =>
  !s
    ? null
    : s.kind === 'floor' || s.kind === 'ramp' || s.kind === 'helix'
      ? 'wood'
      : s.kind === 'span'
        ? 'net'
        : s.c.kind === 'ramp' || s.c.kind === 'rail'
          ? 'wood'
          : s.c.kind === 'boulder' || s.c.kind === 'rock'
            ? 'rock'
            : s.c.kind === 'ground'
              ? null
              : 'log';
// rise over run along (sx, sz) of the surface he is on
function slope(W, b, sx, sz, e = 0.16) {
  const s = b.surf,
    x = b.pos.x,
    z = b.pos.z;
  if (!s) return (W.terrainY(x + sx * e, z + sz * e) - W.terrainY(x - sx * e, z - sz * e)) / (2 * e);
  if (s.kind === 'span' || s.kind === 'skin') {
    const a = W.surfY(s, x - sx * e, z - sz * e),
      c = W.surfY(s, x + sx * e, z + sz * e);
    return a == null || c == null ? 0 : (c - a) / (2 * e);
  }
  if (s.kind === 'obs' && s.c.kind === 'ramp') return s.c.slope(x, z, sx, sz);
  if (s.kind === 'obs' && s.c.kind === 'log') return ((s.c.yb - s.c.ya) / s.c.L) * (sx * s.c.dx + sz * s.c.dz);
  return 0;
}
function gradient(W, b, surf) {
  const keep = b.surf;
  b.surf = surf;
  G[0] = slope(W, b, 1, 0, 0.25);
  G[1] = slope(W, b, 0, 1, 0.25);
  b.surf = keep;
  return G;
}
// Trunks and big rocks: a little help to go round the one right ahead → rad/s
function thread(R, b, S) {
  const W = R.world,
    F = W.src.site()?.forest,
    u = S.u;
  if (u < 2) return 0;
  const sx = Math.sin(S.way),
    sz = Math.cos(S.way),
    far = clamp(u * 1.05, 2.5, 9);
  let near = far,
    out = 0;
  const see = (x, z, r) => {
    const X = x - b.pos.x,
      Z = z - b.pos.z,
      f = X * sx + Z * sz;
    if (f < 0.2 || f > near) return;
    const q = X * sz - Z * sx,
      room = r + 0.62;
    if (Math.abs(q) > room) return; // q: + to his left
    near = f;
    out = -(q >= 0 ? 1 : -1) * Math.min(2.4, (2 * (room - Math.abs(q)) * u) / (f * f) + 0.15);
  };
  for (const t of W.trunks)
    if (Math.abs(t.x - b.pos.x) < far + 1 && Math.abs(t.z - b.pos.z) < far + 1 && b.pos.y - t.base < t.top) {
      bole(t, clamp(b.pos.y + 1 - t.base, 0, t.top), BOLE);
      see(BOLE.x, BOLE.z, BOLE.r);
    }
  for (const c of W.obs)
    if (
      (c.kind === 'boulder' || c.kind === 'stump') &&
      c.topMax - b.pos.y > B.over &&
      Math.abs(c.cx - b.pos.x) < far + c.R &&
      Math.abs(c.cz - b.pos.z) < far + c.R
    )
      see(c.cx, c.cz, c.R);
  if (F && !W.real)
    for (const t of F.near(b.pos.x + (sx * far) / 2, b.pos.z + (sz * far) / 2, far / 2 + 1)) see(t.x, t.z, t.r);
  return out;
}
// The body goes one step along its velocity, and out of what is there. → the speed it lost into something (m/s), 0 when nothing is there
function travel(R, dt, H, over, floor) {
  const b = R.body,
    W = R.world,
    F = W.src.site()?.forest,
    v = b.vel,
    p = b.pos,
    v0 = hsp(v);
  p.x += v.x * dt;
  p.z += v.z * dt;
  P0.x = p.x;
  P0.z = p.z;
  W.pushOutTrunks(p);
  if (F && !W.real) F.push(p, 0.25);
  const px = p.x - P0.x,
    pz = p.z - P0.z,
    d = Math.hypot(px, pz);
  let hit = false;
  if (d > 1e-5) {
    const n = (v.x * px + v.z * pz) / d;
    hit = true;
    if (n < 0) {
      v.x -= (n * px) / d;
      v.z -= (n * pz) / d;
    }
  }
  const x = p.x,
    z = p.z;
  if (W.collideObs(p, v, H, b.surf?.c || null, over) || p.x !== x || p.z !== z) {
    hit = true;
    const ex = p.x - x,
      ez = p.z - z,
      e = Math.hypot(ex, ez),
      most = Math.max(5, v0 * 1.2) * dt;
    if (e > most) {
      p.x = x + (ex * most) / e;
      p.z = z + (ez * most) / e;
    }
  } // out of it, but never by a leap
  if (W.park) for (const c of W.park) if (c.side?.(p, v, floor + B.step)) hit = true; // against the side of a ramp
  const h = hsp(v);
  W.keepOnTile(p, v);
  rim = h - hsp(v) > 1e-6;
  return hit ? Math.max(1e-3, v0 - h) : 0;
}
let rim = false; // the edge of the map took speed from him in the last travel(); it is no thing one falls over
// The last metres before the edge of the map: the stick cannot push him on over it, and when he comes too fast he turns along it by himself,
// or, when he comes straight at it, stops. → the intent as it may be, mostly the same one
function brim(W, b, S, w) {
  const E = W.src.site()?.bounds,
    p = b.pos,
    far = 2 + (S.u * S.u) / 5;
  if (!E || (p.x - E.x0 > far && E.x1 - p.x > far && p.z - E.z0 > far && E.z1 - p.z > far)) return w;
  let x = w.v.x,
    z = w.v.z,
    same = true;
  const sx = Math.sin(S.way),
    sz = Math.cos(S.way);
  for (let k = 0; k < 4; k++) {
    const nx = k === 0 ? -1 : k === 1 ? 1 : 0,
      nz = k === 2 ? -1 : k === 3 ? 1 : 0,
      d = (k === 0 ? p.x - E.x0 : k === 1 ? E.x1 - p.x : k === 2 ? p.z - E.z0 : E.z1 - p.z) - 1;
    if (d > far) continue;
    const to = sx * nx + sz * nz,
      out = S.u * to,
      most = Math.sqrt(5.2 * Math.max(0, d - 0.4)),
      wish = x * nx + z * nz;
    if (out > (S.stop ? 0.2 : most + 0.3)) {
      same = false;
      if (to > 0.85) return { ...w, v: { x: -sx, z: -sz }, mag: 1 };
      const tx = -nz,
        tz = nx,
        t = x * tx + z * tz,
        way = sx * tx + sz * tz,
        s = Math.sign(Math.abs(t) > 0.3 && Math.abs(way) < 0.7 ? t : way) * Math.max(0.25, Math.abs(t));
      x = tx * s - nx * 0.06;
      z = tz * s - nz * 0.06;
    } else if (wish > 0) {
      const off = wish * (1 - clamp(most - Math.max(0, out), 0, 1));
      if (off > 1e-6) {
        same = false;
        x -= nx * off;
        z -= nz * off;
      }
    }
  }
  return same ? w : { ...w, v: { x, z }, mag: Math.hypot(x, z) };
}

// ---------------------------------------------------------------- rolling
function paceOf(w, back) {
  const P = B.pace,
    v = w.analog ? P.sprint * Math.pow(w.mag, 1.15) : (w.run ? P.sprint : P.cruise) * w.mag;
  return back ? Math.min(v, P.back) : v;
}
const pulse = (s) => (s < 0.35 ? 0 : 3.08 * Math.sin((PI * (s - 0.35)) / 0.65) ** 2); // when in a stroke the push comes; its mean is 1

function roll(R, dt, w) {
  const b = R.body,
    S = b.skate,
    W = R.world,
    gf = R.gf,
    g = G0 * gf,
    K = kindOf(b.surf);
  w = brim(W, b, S, w);
  const wet = !b.surf && W.wet ? W.wet(b.pos.x, b.pos.z) > 0.25 : false;
  const firm = K ? (K === 'wood' ? 1 : 0.6) : wet ? 0 : W.firm ? W.firm(b.pos.x, b.pos.z) : 0.6;
  S.firm += (firm - S.firm) * Math.min(1, 8 * dt);
  let sx = Math.sin(S.way),
    sz = Math.cos(S.way);
  const gr = slope(W, b, sx, sz),
    cos = 1 / Math.sqrt(1 + gr * gr),
    pull = g * gr * cos;
  S.grade += (gr - S.grade) * Math.min(1, 18 * dt);
  const cost =
    (wet ? B.roll.water * Math.min(1, S.u / 1.5) : K ? B.roll[K] : lerp(B.roll.rough, B.roll.path, S.firm)) *
      Math.min(gf, 1.5) +
    (lerp(...B.drag, S.tuck) + (K || wet ? 0 : B.soft * (1 - S.firm))) * S.u * S.u;

  // ---- what the stick asks for
  const steer = w.mag > 0.2 ? Math.atan2(w.v.x, w.v.z) + (S.dodgeT > 0 ? S.dodge : 0) : (w.look ?? null),
    slow = S.u < 0.6,
    held = w.mag > 0.2 && slow && S.stop !== 'hockey';
  let want = 0,
    drive = 0,
    brake = 0,
    round = false; // round: he steps round on the spot, on his edges, and no slope takes him meanwhile
  S.dodgeT = Math.max(0, S.dodgeT - dt);
  S.dodgeAt = Math.max(0, S.dodgeAt - dt);
  S.pressT = Math.max(0, S.pressT - dt);
  if (w.action) turnRound(R, S);
  if (S.u > 3 && !S.prep && !S.stop && !S.turn && S.tuck < 0.5 && low(W, b, S, sx, sz)) S.buf = 0.02; // over a log that lies across his way he jumps by himself, as he vaults on foot
  if (S.prep) {
    S.prep.t += dt;
    if (w.jumpEnd) S.prep.short = true;
    if (S.prep.t >= B.dip) return leap(R, S.prep.short);
  } else if (S.buf > 0 && S.stop !== 'hockey') {
    S.prep = { t: 0, short: false };
    S.buf = 0;
  }
  if (held && !S.turn && !S.stop) {
    if (!S.wait) {
      const behind = S.dodgeT > 0 ? S.back : Math.abs(angle(steer - b.yaw)) > (S.back ? 1.6 : 2.1);
      if (behind !== S.back && S.u > 0.12) {
        S.u *= Math.exp(-12 * dt);
        round = true;
      } else if (behind !== S.back) {
        S.back = behind;
        S.way = b.yaw + (behind ? PI : 0);
        S.face.x = behind ? PI : 0;
        S.face.v = 0;
        S.u = 0;
        S.om.x = S.om.v = 0;
      }
      if (!round) {
        const e = angle(steer - S.way);
        want = clamp(e * 4.5, -B.turn, B.turn);
        drive = clamp((1.7 - Math.abs(e)) / 0.7, 0, 1);
        round = Math.abs(e) > 1;
      }
    }
  } else if (steer !== null && (!slow || S.stop === 'drag')) {
    const e = angle(steer - S.way),
      against = w.mag > 0.2 && Math.abs(e) > (S.stop ? 1.9 : 2.2),
      fast = w.mag > 0.75 && S.u > B.hockey[2] && !S.back && !S.turn && !wet;
    if (against) {
      if (!S.stop || (S.stop === 'drag' && fast)) {
        S.stop = fast ? 'hockey' : 'drag';
        S.side = S.om.x > 0.1 ? 1 : S.om.x < -0.1 ? -1 : -S.side;
        S.t = 0;
      }
      brake = w.mag;
    } else {
      if (S.stop && !(S.stop === 'hockey' && S.t < 0.3)) S.stop = null;
      want = clamp(e * 2.5, -B.turn, B.turn);
      if (w.mag > 0.2) drive = Math.abs(e) < 1.75 ? Math.max(0.5, Math.cos(e)) : 0.3;
    }
  } else if (S.stop && !(S.stop === 'hockey' && (S.t < 0.3 || slow))) S.stop = null;
  if ((S.tuck > 0.4 && !(S.duck && S.u < 1.5)) || S.turn || S.stop || S.prep) drive = 0;

  // ---- the turn: leaning on the edges. The lean is what holds him, so it cannot be more than the ground gives
  const most = (Math.tan(lerp(...B.edge, S.firm)) * g) / Math.max(0.5, S.u);
  if (!slow && !S.stop) want += thread(R, b, S) * (w.mag > 0.2 ? 1 : 0.8);
  if (S.stop === 'hockey') want = 0;
  follow(S.om, clamp(want, -most, most), slow ? 16 : Math.max(8.5, 13 - 0.5 * S.u), dt);
  if (Math.abs(S.om.x) > most) {
    S.om.x = Math.sign(S.om.x) * most;
    S.om.v = 0;
  }
  S.way += S.om.x * dt;
  const tan = (S.om.x * S.u) / g,
    scrub = B.scrub * tan * tan * (1 - 0.4 * S.cross);
  S.lean = Math.atan(tan);
  // across a slope steeper than the edges hold he slips down it
  const cr = slope(W, b, sz, -sx),
    hold = 0.85,
    slip = Math.abs(cr) > hold ? ((Math.abs(cr) - hold) / (1 + cr * cr)) * g * -Math.sign(cr) : 0;
  if (slip) S.way += clamp(slip / Math.max(1.5, S.u), -4, 4) * dt;

  // ---- pushing
  let a = round ? -cost : -cost - scrub - pull;
  const vt = wet ? Math.min(B.pace.wade, paceOf(w, S.back)) : paceOf(w, S.back) * lerp(0.86, 1, S.firm),
    P = B.push;
  const strong =
    drive *
    lerp(0.8, 1, S.firm) *
    Math.min(
      P.acc + Math.max(0, pull) * smooth((2 - S.u) / 0.9),
      ((S.back ? P.back : w.run || w.analog ? P.sprint : P.power) / Math.max(0.7, S.u)) * (slow ? 2 : 1),
    ); // up a bank at a walk he steps on his edges, and slips back less
  const need = drive ? clamp((vt - S.u) * 1.5 + cost + scrub + pull, 0, strong) : 0;
  S.effort += ((strong > 0 ? need / strong : 0) - S.effort) * Math.min(1, 4 * dt);
  const T0 = lerp(...B.stroke, smooth((S.u - 0.6) / 5)) - (w.run ? 0.14 * smooth((S.u - 6) / 3) : 0);
  if (need > 0.04 && !S.on) {
    S.on = true;
    b.ph = PI * Math.round(b.ph / PI);
    S.T = T0;
  }
  if (S.on) {
    S.T += (T0 - S.T) * Math.min(1, 3 * dt);
    const p0 = b.ph / PI,
      k0 = Math.floor(p0);
    b.ph += (PI * dt) / S.T;
    const p1 = b.ph / PI,
      s = p1 - Math.floor(p1);
    a += need * lerp(1, pulse(s), 0.8 * smooth((S.u - 0.4) / 2));
    if (p0 - k0 < 0.5 && s >= 0.5)
      R.emit('stroke', { foot: Math.floor(p1) % 2 ? 'r' : 'l', power: S.amp, speed: S.u, surface: surfaceOf(b.surf) });
    if (Math.floor(p1) !== k0 && !(need > 0.04)) {
      S.on = false;
      b.ph = PI * Math.floor(p1);
    } // a stroke is finished before he glides
  }
  S.amp += ((S.on ? 0.45 + 0.55 * S.effort : 0) - S.amp) * (1 - Math.exp(-(S.on ? 7 : 5) * dt));
  S.crossT = S.on && !S.back && Math.abs(S.lean) > 0.15 && S.u > 2.4 ? S.crossT + dt : 0;
  const p = b.ph / PI,
    k = Math.floor(p);
  if (S.crossT > 0.4 && (S.cross > 0 || (k % 2 === (S.lean > 0 ? 1 : 0) && p - k > 0.15 && p - k < 0.6)))
    S.cross = Math.min(1, S.cross + 2.8 * dt);
  else S.cross = Math.max(0, S.cross - 3.2 * dt); // it begins with a push of the outer leg

  // ---- braking
  S.t += dt;
  const ease = clamp(0.25 + 0.75 * S.u, 0, 1); // the last of it goes softly, and the lean with it
  if (S.stop === 'hockey') {
    a = (-lerp(B.hockey[0], B.hockey[1], S.firm) * smooth(S.t / 0.22) - pull * 0.5) * ease;
    if ((S.skidT -= dt) < 0 && S.t > 0.1 && S.u > 0.5) {
      S.skidT = 0.045;
      R.emit('skid', { speed: S.u, surface: surfaceOf(b.surf), way: S.way });
    }
  } else if (S.stop) {
    a -= lerp(...B.brake, brake);
    if (a < 0) a *= ease;
  }
  // ---- round to the other side (a mohawk or a three-turn), and where the body faces
  if (S.turn) {
    const Q = S.turn;
    Q.t += dt;
    const u = clamp(Q.t / Q.T, 0, 1),
      e = smooth(u) * 0.6 + u * 0.4;
    S.face.x = Q.from + (Q.to - Q.from) * e;
    S.face.v = 0;
    if (u >= 1) {
      S.turn = null;
      S.back = Math.cos(S.face.x) < 0;
    }
  } else {
    const base = S.stop === 'hockey' ? S.side * 1.45 : S.back ? PI : 0;
    follow(S.face, S.face.x + angle(base - S.face.x), S.stop === 'hockey' ? 15 : 9, dt);
  }

  // ---- the speed along the ground
  const still = S.u < 0.25 && !need && (Math.abs(pull) < B.stand || S.pressT > 0);
  let u = still ? 0 : S.u + a * dt;
  if (!still && u < 0 && a + pull < 0 && Math.abs(pull) < B.stand) u = 0; // what brakes him does not push him back
  S.push += ((u - S.u) / dt / g - S.push) * Math.min(1, 14 * dt);
  if (u < 0 && (S.pressT > 0 || held)) u = 0; // a tree holds him up; or he stands on his edges and is about to go
  if (u < 0) {
    u = -u;
    S.way = angle(S.way + PI);
    S.back = !S.back;
    const f = S.face.x;
    S.face.x = angle(b.yaw - S.way);
    if (S.turn) {
      S.face.x = f + angle(S.face.x - f);
      S.turn.from += S.face.x - f;
      S.turn.to += S.face.x - f;
    }
    S.on = false;
  } // up a hill until the speed is gone, and he rolls back down
  sx = Math.sin(S.way);
  sz = Math.cos(S.way);
  if (S.stop === 'hockey' && u < 0.06) {
    u = 0;
    S.stop = null;
    S.way = b.yaw;
    S.face.x = S.face.v = 0;
    S.back = false;
    S.wait = 0.28;
    S.om.x = S.om.v = 0;
  } else if (S.stop && u < 0.06) {
    u = 0;
    S.wait = 0.4;
    S.stop = null;
  }
  S.u = Math.min(u, B.most);

  // ---- along the ground
  const g1 = slope(W, b, sx, sz),
    c1 = 1 / Math.sqrt(1 + g1 * g1),
    vy = S.u * g1 * c1;
  b.vel.set(sx * S.u * c1, 0, sz * S.u * c1);
  const y0 = b.floorY,
    top = y0 + B.step;
  if (met(R, travel(R, dt, lerp(B.tall, B.low, S.tuck), top, y0), c1)) return;
  if (rim) {
    const h = hsp(b.vel);
    S.u = Math.min(S.u, h / c1);
    if (h > 0.3) {
      const d = angle(Math.atan2(b.vel.x, b.vel.z) - S.way);
      S.way += d;
      S.face.x -= d;
    }
  } // along the edge of the map, and no faster than he really goes
  const sup = at(W, b.pos.x, b.pos.z, top, SUP);
  if (S.u > 1.2) {
    const t = 0.1,
      free = y0 + vy * t - (g * t * t) / 2,
      f = at(W, b.pos.x + b.vel.x * t, b.pos.z + b.vel.z * t, Math.max(top, free + 0.1), FAR);
    if (sup.y < y0 - 0.1 - Math.abs(g1) * S.u * dt * 2 || (f.y < free - 0.07 && sup.y < y0 + vy * dt + 1e-3))
      return toAir(R, vy); // the ground falls away faster than he does
    if (
      S.u > 1.8 &&
      f.surf &&
      f.surf !== b.surf &&
      f.surf.kind !== 'span' &&
      f.surf.c?.kind !== 'ramp' &&
      f.y - y0 > 0.06
    ) {
      const up = f.y - y0;
      toAir(R, Math.sqrt(2 * g * (up + 0.05)) + Math.max(0, vy));
      S.hop = true;
      S.u *= 0.97;
      return;
    } // a root, a thin log, a kerb: a little hop
  } else if (sup.y < y0 - 0.35) return toAir(R, 0);
  const jump = sup.y - y0;
  b.floorY = sup.y;
  if (Math.abs(jump) > Math.abs(g1) * S.u * dt * 2 + 0.02) b.lift = clamp((b.lift || 0) - jump, -0.4, 0.4);
  b.lift = (b.lift || 0) * Math.exp(-13 * dt);
  if (Math.abs(b.lift) < 1e-4) b.lift = 0;
  b.pos.y = b.floorY + b.lift;
  b.surf = sup.surf;
  if (sup.surf?.compId) R.out.use(sup.surf.compId);
  b.yaw = angle(S.way + S.face.x);
}
// Into something: fast and head-on he goes down, else he is turned along it. → true when he fell
function met(R, lost, cos) {
  const b = R.body,
    S = b.skate,
    v = hsp(b.vel);
  if (!lost) return false;
  if (lost > 0.5) R.emit('bump', { speed: lost, yaw: S.way });
  if (lost > B.fallHit) {
    down(R);
    return true;
  } // stopped by it and still pushing: he goes round it, one side, then the other, each time farther (S.dodge)
  if (lost < 0.004) return false;
  S.u = v / cos;
  if (v < 0.35 && lost > v * 0.6) {
    S.u = 0;
    S.on = false;
    b.vel.x = b.vel.z = 0;
    const again = S.pressT > 0;
    S.pressT = 0.4;
    if (again) return false;
    S.wait = 0.3;
    if (S.dodgeT < 0.6 || S.dodgeN) {
      S.dodgeN = S.dodgeAt > 0 ? Math.min(5, S.dodgeN + 1) : 0;
      S.dodge = (S.dodge > 0 ? -1 : 1) * (1.2 + 0.32 * S.dodgeN);
      S.dodgeT = 1 + 0.5 * S.dodgeN;
      S.dodgeAt = S.dodgeT + 2;
    }
  } else {
    const d = angle(Math.atan2(b.vel.x, b.vel.z) - S.way);
    S.way += d;
    S.face.x -= d;
  }
  return false;
}
// a thing ahead that one jump clears, unless he goes along it (onto a rail or along a log one jumps when one wants to)
function low(W, b, S, sx, sz) {
  if (!W.obs.length) return false;
  DIR.x = sx;
  DIR.z = sz;
  const t = W.probeObs(b.pos, DIR, S.u * 0.36 + 0.1, b.surf?.c);
  return (
    !!t &&
    t.lo < 0.3 &&
    t.c.topMax - b.pos.y > B.step &&
    t.c.topMax - b.pos.y < B.over &&
    !(t.c.dx !== undefined && Math.abs(t.c.dx * sx + t.c.dz * sz) > 0.7)
  );
}
function turnRound(R, S) {
  if (S.turn || S.stop === 'hockey' || S.prep) return;
  const sharp = Math.abs(S.lean) > 0.1 && S.u > 1,
    dir = sharp ? Math.sign(S.lean) : (S.last = -S.last);
  S.stop = null;
  S.turn = {
    t: 0,
    T: S.u < 0.6 || sharp ? 0.56 : 0.48,
    from: S.face.x,
    to: (S.back ? PI * Math.round(S.face.x / PI) || PI : 0) + dir * PI,
    dir,
    kind: sharp ? 'mohawk' : 'three',
  };
  S.u *= 0.97;
}

// ---------------------------------------------------------------- in the air
function toAir(R, vy) {
  const b = R.body,
    S = b.skate;
  S.how = 'air';
  S.airT = 0;
  S.rot = S.goal = S.spin = 0;
  S.hop = false;
  S.leapt = false;
  S.on = false;
  S.prep = null;
  S.turn = null;
  S.stop = null;
  S.om.v = 0;
  b.vel.y = vy;
  b.surf = null;
  b.peakY = b.pos.y;
  b.lift = 0;
  b.airT = 0;
}
function leap(R, short) {
  const b = R.body,
    S = b.skate,
    g1 = S.grade,
    up = S.how === 'grind' ? 0 : (S.u * g1) / Math.sqrt(1 + g1 * g1),
    v = B.jump[short ? 0 : 1];
  R.emit('jump', { vy: v, speed: S.u, run: false, short, surface: surfaceOf(b.surf) });
  toAir(R, Math.max(0, up) + v);
  S.leapt = true;
  R.out.stat('jumps');
}
function toLand(R, tuck) {
  // s until the wheels touch
  const b = R.body,
    W = R.world,
    g = G0 * R.gf,
    h = 1 / 30;
  let y = b.pos.y,
    v = b.vel.y;
  for (let i = 1; i < 60; i++) {
    const y1 = y + v * h - (g * h * h) / 2;
    v -= g * h;
    if (v < 0) {
      const s = at(W, b.pos.x + b.vel.x * h * i, b.pos.z + b.vel.z * h * i, y + tuck, FAR).y;
      if (y1 <= s) return (i - 1 + clamp((y - s) / Math.max(1e-6, y - y1), 0, 1)) * h;
    }
    y = y1;
  }
  return 2;
}
function air(R, dt, w) {
  const b = R.body,
    S = b.skate,
    W = R.world,
    g = G0 * R.gf,
    v = b.vel,
    tuck = S.hop ? 0.12 : B.tuck;
  v.y -= g * dt;
  S.airT += dt;
  b.airT = S.airT;
  S.amp *= Math.exp(-8 * dt);
  S.cross *= Math.exp(-8 * dt);
  S.lean *= Math.exp(-5 * dt);
  S.push *= Math.exp(-6 * dt);
  S.om.x *= Math.exp(-5 * dt);
  if (w.mag > 0.2) {
    v.x += w.v.x * 0.9 * dt;
    v.z += w.v.z * 0.9 * dt;
  }
  // ---- spinning: the stick to the side turns him half round, held with the button, or on a long flight, all the way; he is round when he lands
  const left = toLand(R, tuck),
    side = w.mag > 0.4 ? (w.v.x * Math.cos(S.way) - w.v.z * Math.sin(S.way)) / w.mag : 0;
  if (!S.hop) {
    if (!S.goal && Math.abs(side) > 0.82 && left > 0.26 && S.airT > 0.02) S.goal = Math.sign(side) * PI;
    if (w.action && left > 0.24) S.goal = S.goal ? Math.sign(S.goal) * 2 * PI : (side < -0.3 ? -1 : 1) * PI;
    if (Math.abs(S.goal) === PI && Math.abs(side) > 0.82 && S.airT + left > 0.95 && left > 0.4) S.goal *= 2;
  }
  let turn = 0;
  if (S.goal) {
    const rate = clamp((S.goal - S.rot) / Math.max(0.05, left - 0.05), -B.spin, B.spin);
    S.spin += (rate - S.spin) * Math.min(1, 22 * dt);
    turn = Math.abs(S.goal - S.rot) < Math.abs(S.spin * dt) ? S.goal - S.rot : S.spin * dt;
    S.rot += turn;
  } else {
    const f = S.face.x;
    follow(S.face, f + angle((S.back ? PI : 0) - f), 9, dt);
    turn = S.face.x - f;
  } // out of a turn or a stop he was still in
  b.yaw = angle(b.yaw + turn);
  // ---- flying
  const y0 = b.pos.y,
    lost = travel(R, dt, B.tall - 0.4, y0 + tuck + 0.02, y0 + tuck - B.step);
  b.pos.y += v.y * dt;
  if (b.pos.y > b.peakY) b.peakY = b.pos.y;
  R.out.statMax('maxAir', S.airT);
  if (lost > 0.5) R.emit('bump', { speed: lost, yaw: S.way });
  if (hsp(v) > 0.4) S.way = Math.atan2(v.x, v.z);
  S.face.x = angle(b.yaw - S.way);
  S.u = v.length();
  if (S.airT < 0.1 && !S.leapt && S.buf > 0 && !S.hop && v.y < 1) {
    S.buf = 0;
    return leap(R, false);
  } // pressed a moment after the edge
  if (v.y < 1 && rail(R)) return;
  const sup = at(W, b.pos.x, b.pos.z, Math.max(y0, b.pos.y) + tuck, SUP);
  if (b.pos.y > sup.y) return;
  const [gx, gz] = gradient(W, b, sup.surf);
  if (v.y > v.x * gx + v.z * gz) {
    b.pos.y = Math.max(b.pos.y, sup.y);
    return;
  } // still going up, along the bank
  land(R, sup, gx, gz);
}
function land(R, sup, gx, gz) {
  const b = R.body,
    S = b.skate,
    v = b.vel,
    n = 1 / Math.sqrt(1 + gx * gx + gz * gz),
    into = -(v.y - v.x * gx - v.z * gz) * n,
    drop = (into * into) / (2 * G0),
    airT = S.airT;
  v.x -= gx * n * into;
  v.z -= gz * n * into;
  v.y += n * into; // what goes into the ground is gone, what goes along it stays
  const h = hsp(v),
    u = v.length(),
    fell = b.pos.y - sup.y;
  if (h > 0.4) S.way = Math.atan2(v.x, v.z);
  const face = angle(b.yaw - S.way),
    dev = Math.min(Math.abs(face), PI - Math.abs(face)),
    tell = (how) => R.emit('land', { how, drop, vy: into, speed: u, surface: surfaceOf(sup.surf), airT });
  b.floorY = sup.y;
  b.lift = clamp(fell, -0.3, 0);
  b.pos.y = sup.y + b.lift;
  b.surf = sup.surf;
  if (sup.surf?.compId) R.out.use(sup.surf.compId);
  R.lastLanding = { drop, vy: into, gf: R.gf, onNet: !!sup.surf?.net, fall: b.peakY - sup.y };
  S.leapt = false;
  v.y = 0;
  S.back = Math.abs(face) > PI / 2;
  S.face.x = face;
  S.face.v = 0;
  S.u = Math.min(B.most, u * (1 - 0.45 * Math.sin(dev) ** 2));
  S.how = 'roll';
  S.sink.v += Math.min(3.4, 0.62 * into);
  S.t = 0;
  const spun = Math.round(Math.abs(S.rot) / PI);
  S.goal = S.rot = S.spin = 0;
  if (drop > B.fallDrop || (dev > 0.95 && u > 3)) {
    tell('hard');
    return down(R);
  }
  tell('feet');
  if (spun && airT > 0.2) R.move(spun === 1 ? '180' : '360');
  else if (airT > 0.85) R.move('Big air');
}

// ---------------------------------------------------------------- on a rail, a log, the edge of a deck
function lines(W, x, y, z, fn) {
  for (const c of W.obs)
    if ((c.kind === 'log' || c.kind === 'rail') && Math.abs(c.cx - x) < c.L && Math.abs(c.cz - z) < c.L)
      fn({
        ax: c.ax,
        az: c.az,
        dx: c.dx,
        dz: c.dz,
        L: c.L,
        ya: c.ya + c.R,
        yb: c.yb + c.R,
        sag: 0,
        surf: c.surf,
        edge: false,
      });
  for (const s of W.surfs) {
    if (s.kind === 'span') {
      if (!s.net)
        fn({
          ax: s.P1.x,
          az: s.P1.z,
          dx: s.along.x,
          dz: s.along.z,
          L: s.len,
          ya: s.P1.y,
          yb: s.P2.y,
          sag: s.sag || 0,
          surf: s,
          edge: false,
        });
      continue;
    }
    if (Math.abs(s.y - y) > 0.4 || (s.center.x - x) ** 2 + (s.center.z - z) ** 2 > (s.w + s.l) ** 2) continue;
    const e = s.inv.elements,
      cx = s.center.x,
      cz = s.center.z,
      ux = e[0],
      uz = e[8],
      vx = e[2],
      vz = e[10]; // the deck's own two directions
    for (const k of [1, -1]) {
      fn({
        ax: cx + (ux * k * s.w) / 2 - (vx * s.l) / 2,
        az: cz + (uz * k * s.w) / 2 - (vz * s.l) / 2,
        dx: vx,
        dz: vz,
        L: s.l,
        ya: s.y,
        yb: s.y,
        sag: 0,
        surf: s,
        edge: true,
      });
      fn({
        ax: cx + (vx * k * s.l) / 2 - (ux * s.w) / 2,
        az: cz + (vz * k * s.l) / 2 - (uz * s.w) / 2,
        dx: ux,
        dz: uz,
        L: s.w,
        ya: s.y,
        yb: s.y,
        sag: 0,
        surf: s,
        edge: true,
      });
    }
  }
}
const railY = (L, s) => {
  const k = clamp(s / L.L, 0, 1);
  return L.ya + (L.yb - L.ya) * k - L.sag * 4 * k * (1 - k);
};
function rail(R) {
  const b = R.body,
    S = b.skate,
    v = b.vel,
    h = hsp(v);
  if (h < 1.6 || S.hop) return false;
  let best = null,
    far = 0.34;
  lines(R.world, b.pos.x, b.pos.y, b.pos.z, (L) => {
    const X = b.pos.x - L.ax,
      Z = b.pos.z - L.az,
      s = X * L.dx + Z * L.dz,
      off = X * L.dz - Z * L.dx,
      al = (v.x * L.dx + v.z * L.dz) / h,
      up = b.pos.y - railY(L, s);
    if (
      s < 0.05 ||
      s > L.L - 0.05 ||
      Math.abs(al) < 0.82 ||
      up > 0.06 ||
      up < -B.tuck - 0.04 ||
      Math.abs(off) > (L.edge ? 0.16 : far) ||
      (al > 0 ? L.L - s : s) < 0.5
    )
      return;
    far = Math.abs(off);
    best = Object.assign(L, { s, dir: Math.sign(al), off });
  });
  if (!best) return false;
  const into = Math.max(0, -v.y);
  S.how = 'grind';
  S.rail = best;
  S.off = best.off;
  S.u = h * 0.97;
  S.way = Math.atan2(best.dx * best.dir, best.dz * best.dir);
  S.face.x = angle(b.yaw - S.way);
  S.face.v = 0;
  S.side = S.face.x >= 0 ? 1 : -1;
  S.bal = clamp(best.off * 0.5 * best.dir, -0.2, 0.2) || 0.06 * S.side;
  S.balV = 0;
  S.t = 0;
  S.sink.v += Math.min(2.4, 0.5 * into);
  b.surf = best.surf;
  S.goal = S.rot = S.spin = 0;
  if (best.surf.compId) R.out.use(best.surf.compId);
  R.emit('land', { how: 'feet', drop: 0, vy: into, speed: h, surface: surfaceOf(best.surf), airT: S.airT });
  R.emit('grind', { on: true, speed: h, surface: surfaceOf(best.surf) });
  return true;
}
function grind(R, dt, w) {
  const b = R.body,
    S = b.skate,
    L = S.rail,
    gr = ((railY(L, L.s + 0.2) - railY(L, L.s - 0.2)) / 0.4) * L.dir,
    side = w.mag > 0.2 ? w.v.x * Math.cos(S.way) - w.v.z * Math.sin(S.way) : 0;
  S.t += dt;
  S.u += (-B.rail - (G0 * R.gf * gr) / Math.sqrt(1 + gr * gr)) * dt;
  S.grade = gr;
  S.amp *= Math.exp(-8 * dt);
  S.push = -0.1;
  S.off *= Math.exp(-9 * dt);
  L.s += S.u * L.dir * dt;
  // he tips like a pole on a hand: the longer, the more; the stick brings him back, low is steadier
  S.balV += ((5 - 2.4 * S.tuck) * S.bal + 8 * side + 0.8 * Math.sin(S.t * 5.1 + L.L) - 1.4 * S.balV) * dt;
  S.bal += S.balV * dt;
  S.lean = S.bal * 0.35;
  follow(S.face, (S.side * PI) / 2, 13, dt);
  b.pos.x = L.ax + L.dx * L.s + L.dz * S.off;
  b.pos.z = L.az + L.dz * L.s - L.dx * S.off;
  b.pos.y = b.floorY = railY(L, L.s);
  b.vel.set(L.dx * L.dir * S.u, 0, L.dz * L.dir * S.u);
  b.yaw = angle(S.way + S.face.x);
  if ((S.skidT -= dt) < 0) {
    S.skidT = 0.07;
    R.emit('skid', { speed: S.u, surface: surfaceOf(L.surf), way: S.way, rail: true });
  }
  const end = L.s <= 0.02 || L.s >= L.L - 0.02 || S.u < 0.7,
    tip = Math.abs(S.bal) > 1,
    hop = S.buf > 0;
  if (!end && !tip && !hop) return;
  R.emit('grind', { on: false, speed: S.u, surface: surfaceOf(L.surf) });
  if (S.t > 0.25) R.move('Grind');
  const go = Math.sign(S.bal || 1),
    slow = S.u < 0.7;
  S.rail = null;
  S.back = side * S.side > 0.5; // off it forward; with the stick over his shoulder, backward
  if (hop && !tip) {
    S.buf = 0;
    return leap(R, false);
  }
  toAir(R, end ? 0.5 : 0.8);
  if (tip || slow) {
    b.vel.x += Math.cos(S.way) * go * 1.3;
    b.vel.z -= Math.sin(S.way) * go * 1.3;
  }
}

// ---------------------------------------------------------------- down, and up again: on the knee pads, short
function down(R) {
  const b = R.body,
    S = b.skate;
  S.how = 'fall';
  S.t = 0;
  S.T2 = B.fallT;
  S.on = false;
  S.stop = S.turn = S.prep = null;
  S.back = false;
  S.om.x = S.om.v = 0;
  S.u = Math.min(S.u, 7);
  R.flow.brk();
  R.emit('tumble', { speed: S.u });
}
function fall(R, dt) {
  const b = R.body,
    S = b.skate,
    W = R.world;
  S.t += dt;
  const u = S.t / S.T2,
    sx = Math.sin(S.way),
    sz = Math.cos(S.way),
    gr = slope(W, b, sx, sz),
    c = 1 / Math.sqrt(1 + gr * gr);
  S.grade += (gr - S.grade) * Math.min(1, 15 * dt);
  S.lean *= Math.exp(-6 * dt);
  S.amp *= Math.exp(-8 * dt);
  S.cross = 0;
  S.push = -0.1;
  S.u = Math.min(B.most, Math.max(0, S.u - Math.max(0.5, (u < 0.7 ? 5.2 : 1.5) + G0 * R.gf * gr * c) * dt));
  follow(S.face, S.face.x + angle(-S.face.x), 9, dt);
  b.vel.set(sx * S.u * c, 0, sz * S.u * c);
  if (travel(R, dt, 0.9, b.floorY + B.step, b.floorY) || rim) S.u = hsp(b.vel) / c;
  const sup = at(W, b.pos.x, b.pos.z, b.floorY + B.step, SUP);
  if (sup.y < b.floorY - 0.3) return toAir(R, 0);
  const jump = sup.y - b.floorY;
  b.floorY = sup.y;
  if (Math.abs(jump) > 0.04) b.lift = clamp((b.lift || 0) - jump, -0.4, 0.4);
  b.lift = (b.lift || 0) * Math.exp(-13 * dt);
  b.pos.y = b.floorY + b.lift;
  b.surf = sup.surf;
  b.yaw = angle(S.way + S.face.x);
  if ((S.skidT -= dt) < 0 && S.u > 1) {
    S.skidT = 0.08;
    R.emit('skid', { speed: S.u, surface: surfaceOf(b.surf), way: S.way, knees: true });
  }
  if (u >= 1) {
    S.how = 'roll';
    S.t = 0;
    S.wait = 0.05;
  }
}
