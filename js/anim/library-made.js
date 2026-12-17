// The moves of the Move Library that are worked out by code, not recorded (js/move/library-mode.js): every vault, jump, climb-up
// and hang of the plans (plans-vault.js, plans-air.js, plans-climb.js, moves.js), the air tricks and the skydive moves of
// js/move/tricks.js, the skydive, wingsuit and parachute poses. Read from those tables, so a move added there is here too.
//
//   madeMoves()                              → [{ id, name, cat, sub, dur, loop, ref }] for js/library/catalogue.js
//   poseMade(P, move, t, S, mirror) → { trick, prop }   fills S (the frame of the stage, as js/library/pose.js); trick: what
//                                            js/anim/tricks.js applyAirTrick turns on top of it afterwards, or null; prop: a block,
//                                            a ledge or a bar the move is about ({ kind, h, z, d } m), or null
// P is the Performer (js/anim/performer.js): its rig, clips, and the scratch poses the skydive and parachute poses write into.
// These are the plans as they are written, on a stage: no fitting to a real thing, no hands put on anything.
import { pose, sample } from './craft.js';
import { VAULTS } from './plans-vault.js';
import { AIR } from './plans-air.js';
import { CLIMBS, ONTO, HANG } from './plans-climb.js';
import { MOVES, planMove, playMove } from './moves.js';
import { skydivePose } from './tricks.js';
import { chutePose } from './chute.js';
import { AIR_MOVES, SKY_MOVES } from '../move/tricks.js';
import { qaxis, qmul, smooth, clamp } from './quat.js';
import { staffMade, poseStaff } from './staff-library.js'; // the staff's moves (Staff mode), played by its rules

const TAU = Math.PI * 2;
// ---- the numbers of the stage (m, s)
const VAULT = { travel: 2.4, arc: 0.3, block: 0.95, dur: 0.8 }, // over a block this high, this far in all
  JUMP = { short: 1.6, long: 3, both: 1.2, stick: 0.4, drop: 0.6, stride: 2.2 }, // m forward in each jump of plans-air.js
  LEDGE = { h: 1.3, dur: 1.5 }, // the top that a climb-up goes onto
  STEP = { h: 0.6, dur: 0.85 }, // the top a hop or a step goes onto
  BAR = 2.3, // the bar or edge a hang hangs from (js/library/pose.js STAGE.bar)
  FLIGHT = 0.64; // m: the top of a flip's jump above where he leaves the ground (0.72 s in the air)

const NAMES = {
  hurdle: 'Hurdle vault',
  step: 'Step vault',
  stride: 'Stride vault',
  speed: 'Speed vault',
  kong: 'Kong vault',
  dash: 'Dash vault',
  lazy: 'Lazy vault',
  reverse: 'Reverse vault',
  palm: 'Palm spin',
  wallspin: 'Wall spin',
  divekong: 'Dive kong',
  underbar: 'Underbar',
  limb: 'Up onto a limb',
  run: 'Climb-up from a run',
  stand: 'Climb-up standing',
  hung: 'Climb-up from a hang',
  air: 'Climb-up from the air',
  press_run: 'Press-up from a run',
  press_stand: 'Press-up standing',
  press_air: 'Press-up from the air',
  press_hung: 'Press-up from a hang',
  hop: 'Hop on',
  on: 'Step on',
  press: 'Mantle press',
  climbup: 'Mantle climb-up',
  hangup: 'Mantle from a hang',
  wall: 'Hang on a wall',
  edge: 'Hang from an edge',
  free: 'Hang free',
};
const AIR_NAMES = {
  short: 'Bound',
  long: 'Long jump',
  both: 'Two-foot jump',
  stick: 'Stuck landing',
  drop: 'Drop',
  stride: 'Stride jump',
};
const named = (k) => NAMES[k] || k.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
const own = (o, cat, sub) =>
  o?.category ? { cat: String(o.category).toLowerCase(), sub: o.subcategory || sub } : { cat, sub };

// the skydive and parachute poses, and how each one moves
const SKY = [
  ['belly', 'Belly to earth', 'skydive', {}],
  ['headdown', 'Head-down dive', 'skydive', { dive: 1 }],
  ['track', 'Flat track', 'skydive', { dive: -1 }],
  ['tunnel', 'Upright in the wind tunnel', 'skydive', { stand: 1 }],
  ['glide', 'Wingsuit glide', 'wingsuit', { suit: 1, path: -0.35 }],
  ['suitdive', 'Wingsuit dive', 'wingsuit', { suit: 1, stick: 1, path: -0.7 }],
  ['suitflare', 'Wingsuit flare', 'wingsuit', { suit: 1, stick: -1, path: -0.1 }],
];
const CHUTE = [
  ['canopy', 'Under the canopy', 'parachute', 3, true],
  ['turn', 'Canopy turn', 'parachute', 3, true],
  ['flare', 'Landing flare', 'parachute', 1.6, false],
  ['zip', 'Zip line', 'rope', 3, true],
];

export function madeMoves() {
  const out = [],
    add = (id, name, k, dur, loop, ref) => out.push({ id: `made:${id}`, name, cat: k.cat, sub: k.sub, dur, loop, ref });
  for (const [k, v] of Object.entries(VAULTS))
    add(`vault.${k}`, named(k), own(v, 'parkour', 'vaults'), k === 'underbar' ? 1.1 : VAULT.dur, false, {
      how: 'vault',
      key: k,
    });
  for (const [k, v] of Object.entries(AIR))
    add(
      `air.${k}`,
      AIR_NAMES[k] || named(k),
      own(v, 'parkour', k === 'stick' || k === 'drop' ? 'rolls' : 'jumps'),
      0.8,
      false,
      {
        how: 'air',
        key: k,
      },
    );
  for (const [k, v] of Object.entries(CLIMBS))
    add(`climb.${k}`, named(k), own(v, 'climbing', 'up'), LEDGE.dur, false, { how: 'climb', key: k });
  for (const [k, v] of Object.entries(ONTO))
    add(`onto.${k}`, named(k), own(v, 'climbing', 'up'), STEP.dur, false, { how: 'onto', key: k });
  for (const [k, v] of Object.entries(MOVES.mantle))
    if (!ONTO[k] && v.track)
      add(`mantle.${k}`, named(k), own(v, 'climbing', 'up'), 1.8, false, { how: 'mantle', key: k });
  for (const [k, v] of Object.entries(HANG))
    add(`hang.${k}`, named(k), own(v, 'climbing', 'hang'), 2, true, { how: 'hang', key: k });
  for (const m of Object.values(AIR_MOVES))
    add(
      `trick.${m.id}`,
      m.label.replace(/flip$/, ' flip').replace(/  +/g, ' '),
      own(m, 'parkour', 'flips'),
      m.dur + 0.4,
      false,
      {
        how: 'trick',
        key: m.id,
      },
    );
  for (const m of Object.values(SKY_MOVES))
    add(`sky.${m.id}`, m.label, own(m, 'air', 'skydive'), m.dur + 0.3, false, { how: 'sky', key: m.id });
  for (const [k, name, sub, o] of SKY) add(`sky.${k}`, name, { cat: 'air', sub }, 2, true, { how: 'sky', key: k, o });
  for (const [k, name, sub, dur, loop] of CHUTE)
    add(`chute.${k}`, name, { cat: sub === 'rope' ? 'circus' : 'air', sub }, dur, loop, { how: 'chute', key: k });
  out.push(...staffMade());
  return out;
}

const Q = new Float64Array(4),
  ZERO = [0, 0, 0];
const bump = (u) => 4 * u * (1 - u); // 0 at both ends, 1 in the middle
const bell = (u, a, b) => smooth((u - a) / 0.15) * smooth((b - u) / 0.15);

export function poseMade(P, M, t, S, mirror) {
  const R = M.ref,
    u = clamp(t / M.dur, 0, 1),
    rig = P.rig,
    side = mirror ? -1 : 1;
  switch (R.how) {
    case 'vault':
    case 'air':
    case 'onto':
    case 'hang':
    case 'climb': {
      const K =
        R.how === 'vault'
          ? VAULTS[R.key].craft
          : R.how === 'air'
            ? AIR[R.key]
            : R.how === 'hang'
              ? HANG[R.key]
              : (R.how === 'onto' ? ONTO : CLIMBS)[R.key].craft;
      pose(rig, K, u, S, mirror);
      const H = K.hips,
        at = (i) => (H ? sample(H, u, i) : 0);
      S.p[0] = at(2) * side;
      S.p[1] = at(0);
      S.p[2] = at(1);
      if (R.how === 'vault') {
        const under = R.key === 'underbar';
        S.p[2] += VAULT.travel * u;
        S.p[1] += under ? 0 : VAULT.arc * bump(u);
        return {
          prop: under
            ? { kind: 'bar', h: 1.05, z: VAULT.travel / 2 }
            : { kind: 'block', h: VAULT.block, z: VAULT.travel / 2, d: 0.4 },
        };
      }
      if (R.how === 'air') {
        S.p[2] += (JUMP[R.key] ?? 1.5) * smooth(u);
        S.p[1] += R.key === 'drop' ? 1.2 * (1 - smooth(u)) : 0.35 * bump(u);
        return { prop: R.key === 'drop' ? { kind: 'block', h: 1.2, z: -0.6, d: 1 } : null };
      }
      if (R.how === 'onto') {
        S.p[1] += STEP.h * smooth(u * 1.4 - 0.2);
        S.p[2] += 0.9 * smooth(u);
        return { prop: { kind: 'block', h: STEP.h, z: 1.3, d: 1.2 } };
      }
      if (R.how === 'hang') {
        S.p[1] = BAR - 1.25;
        return { prop: { kind: 'bar', h: BAR, z: 0.05 } };
      }
      // a climb-up: its hips are where the rules have them; here, from the foot of the ledge up and over its edge
      S.p[1] = 0.95 + (R.key.endsWith('hung') ? -0.1 : 0) + LEDGE.h * smooth(u * 1.25 - 0.1);
      S.p[2] = 0.75 * smooth(u * 1.3 - 0.3);
      return { prop: { kind: 'block', h: LEDGE.h, z: 1.05, d: 1.2 } };
    }
    case 'mantle': {
      const plan = ((M.plan ||= {})[side] ||= planMove('mantle', {
        how: R.key,
        up: LEDGE.h,
        hand: [0, LEDGE.h, 0.45],
        yaw: 0,
        mirror,
      }));
      const at = playMove(plan, u, S, P.clips);
      S.p[0] = S.p[0] * 0.3 + at.side;
      S.p[1] = at.high + LEDGE.h * smooth(u * 1.3 - 0.25);
      S.p[2] = at.fwd + 0.7 * smooth(u * 1.3 - 0.3);
      turn(S, at.pitch, 1, 0, 0);
      return { prop: { kind: 'block', h: LEDGE.h, z: 1.05, d: 1.2 } };
    }
    case 'trick': {
      // a jump off both feet, the trick in the air between take-off and landing
      const m = Object.values(AIR_MOVES).find((x) => x.id === R.key),
        a = clamp((t - 0.2) / m.dur, 0, 1),
        k = smooth(a);
      pose(rig, AIR.both, clamp(0.15 + 0.7 * a, 0, 1), S, mirror);
      S.p[0] = 0;
      S.p[1] = 0.93 + FLIGHT * bump(a) - 0.12 * (bell(t / M.dur, 0, 0.2) + bell(t / M.dur, 0.82, 1));
      S.p[2] = (m.axis === 'pitch' ? 0.6 : 0.3) * k;
      const T = { kind: 'air', axis: m.axis, move: m.id, t: a * m.dur, grab: 0, pitch: 0, spin: 0, roll: 0 };
      if (m.axis === 'pitch') {
        T.pitch = m.dir * TAU * k;
        T.grab = 0.8 * bell(a, 0.08, 0.85);
      } else if (m.axis === 'spin') T.spin = m.dir * TAU * k * side;
      else if (m.axis === 'roll') T.roll = m.dir * TAU * k * side;
      else T.grab = bell(a, 0.15, 0.8);
      return { trick: T };
    }
    case 'sky': {
      const m = Object.values(SKY_MOVES).find((x) => x.id === R.key),
        T = { kind: 'skydive', dive: 0, speed: 30, ...(R.o || {}) };
      if (m) {
        const a = smooth(clamp((t - 0.15) / m.dur, 0, 1));
        if (m.axis === 'pitch') T.pitch = m.dir * TAU * a;
        else if (m.axis === 'roll') T.roll = m.dir * TAU * a * side;
        else if (m.axis === 'super') {
          T.aero = { axis: 'super' };
          T.grab = bell(t / M.dur, 0.1, 0.9);
        }
      }
      skydivePose(P, { trick: T });
      S.copy(P.S);
      if (mirror) mirrorPose(rig, S);
      S.p[1] = 1.35;
      return {};
    }
    case 'staff':
      return poseStaff(P, M, t, S); // with the staff in his hands: js/anim/staff-library.js
    case 'chute': {
      const c = R.key,
        w = t / M.dur,
        T = {
          kind: 'chute',
          open: 1,
          bank: c === 'turn' ? 0.8 * Math.sin(w * TAU) * side : 0,
          brake: 0,
          riser: c === 'zip' ? 1 : 0,
          flare: c === 'flare' ? smooth(w * 1.4) : 0,
          swing: { p: c === 'zip' ? 0.08 * Math.sin(w * TAU) : 0, r: 0 },
          agl: c === 'flare' ? 3 * (1 - w) : 9,
        };
      chutePose(P, { trick: T });
      S.copy(P.S);
      if (mirror && c !== 'turn') mirrorPose(rig, S);
      S.p[1] += c === 'flare' ? 0.5 * (1 - smooth(w)) : 0.5;
      return { prop: c === 'zip' ? { kind: 'bar', h: 2.4, z: 0, across: true } : null };
    }
  }
  S.r.set(rig.restR);
  S.p.set(ZERO);
  return {};
}

const T2 = { r: null, p: new Float64Array(3) };
function mirrorPose(rig, S) {
  T2.r ||= new Float64Array(S.r.length);
  T2.r.set(S.r);
  T2.p.set(S.p);
  rig.mirror(T2, S);
}
// the whole body turned about an axis through the hips (rad)
function turn(S, a, x, y, z) {
  if (!a) return;
  qaxis(Q, 0, x, y, z, a);
  qmul(S.r, 4, Q, 0, S.r, 4);
}
