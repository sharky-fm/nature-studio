// The parkour courses of the places (2026-12-17): one line of walls, boxes, logs and a bar for the moves of js/move/traverse.js, with
// a start, checkpoints and a finish. Plain data on a lane: s metres along it, off metres to its left. tools/move/parkour-courses.mjs
// finds a clear, flat lane at each place and writes the course as a design (designs/parkour/<place>.json) that opens like any other.
//   layOut(template, lane) → { obstacles, course } in the scene format (js/scene-format.js): lane { x0, z0, dx, dz } in three's frame
// What each thing is for is said beside it; every one can also be run past, round or over in the plain way.
import { bearingOf } from '../parkour.js';

const wall = (s, o) => ({ kind: 'block', s, ...o });
// along: true = the thing lies along the lane (its heading the lane's), else across it; turn: degrees more
export const TEMPLATES = {
  // Walls and boxes: the whole set of moves, in the order a person learns them
  walls: {
    title: 'Walls',
    length: 64,
    things: [
      wall(5, { h: 0.95, thick: 0.35, length: 3, why: 'vault it; Grab as you run at it: a wall spin' }),
      wall(11, { h: 1.1, thick: 1, length: 1.4, why: 'kong it; Jump well before it at a sprint: a dive kong' }),
      wall(18, {
        h: 2.6,
        thick: 0.4,
        length: 6,
        along: true,
        off: -1.2,
        why: 'run at it on a slant and Jump: a tic-tac',
      }),
      wall(25, {
        h: 2.3,
        thick: 1,
        length: 4,
        why: 'Jump running straight at it: up the wall (a wall run); roll off the far side',
      }),
      { kind: 'branch', s: 32, h: 1.15, length: 4, why: 'Grab as you run at it: an underbar; or slide under it' },
      wall(39, {
        h: 1.2,
        thick: 1.2,
        length: 5,
        along: true,
        why: 'run along its top and jump off the end at the next wall',
      }),
      wall(44.4, { h: 2.9, thick: 1.2, length: 4, why: 'the hands catch its top: a cat leap; the stick up climbs it' }),
      { kind: 'log', s: 52, diam: 0.85, length: 3, why: 'Grab as you run at it: a palm spin' },
      { kind: 'stump', s: 56.5, h: 0.5, diam: 0.7, why: 'precision: jump onto it, the stick let go sticks it' },
      { kind: 'stump', s: 58.6, off: 0.3, h: 0.55, diam: 0.7, why: 'and on' },
      wall(3, {
        h: 3.3,
        thick: 0.4,
        length: 4,
        off: 5,
        why: 'beside the start: jump at it and Jump again, a wall flip',
      }),
    ],
    checkpoints: [29, 48],
    finish: 62,
  },
  // Flow: low things only, for speed and chains (vaults, spins, kongs, precisions, an underbar)
  flow: {
    title: 'Flow',
    length: 60,
    things: [
      { kind: 'log', s: 6, diam: 0.6, length: 3, why: 'speed vault, or Grab: a palm spin' },
      wall(11, { h: 1.05, thick: 0.9, length: 1.4, why: 'kong, or a dive kong from far' }),
      { kind: 'stump', s: 15.5, h: 0.45, diam: 0.75, why: 'precision' },
      { kind: 'stump', s: 17.8, off: -0.4, h: 0.5, diam: 0.7, why: 'precision' },
      wall(23, { h: 0.9, thick: 0.35, length: 3, why: 'vault, or Grab: a wall spin' }),
      { kind: 'branch', s: 28.5, h: 1.15, length: 4, why: 'underbar (Grab) or slide' },
      wall(34, {
        h: 2.5,
        thick: 0.4,
        length: 6,
        along: true,
        off: 1.2,
        why: 'run at it on a slant and Jump: a tic-tac',
      }),
      wall(41, { h: 1, thick: 0.9, length: 1.2, why: 'reverse vault (Grab) or kong' }),
      wall(47, { h: 1.3, thick: 1, length: 3, along: true, why: 'up onto it, run its top' }),
      { kind: 'boulder', s: 53, h: 0.9, why: 'off the wall onto the rock: a precision' },
    ],
    checkpoints: [20, 38],
    finish: 58,
  },
};

// a template on a lane → { obstacles, course }
export function layOut(T, lane, prefix = 'pk') {
  const { x0, z0, dx, dz } = lane,
    bear = bearingOf(dx, dz),
    at = (s, off = 0) => [+(x0 + dx * s - dz * off).toFixed(2), +-(z0 + dz * s + dx * off).toFixed(2)],
    head = (along, turn = 0) => +((((along ? bear : bear + 90) + turn) % 180) + 180) % 180;
  const obstacles = T.things.map((t, i) => {
    const o = { id: `${prefix}${i + 1}`, kind: t.kind, at: at(t.s, t.off || 0), source: 'generated', note: t.why };
    if (t.kind === 'block')
      o.params = { length: t.length, h: t.h, thick: t.thick, heading: +head(t.along, t.turn).toFixed(1) };
    else if (t.kind === 'log' || t.kind === 'branch')
      o.params = {
        length: t.length,
        heading: +head(t.along, t.turn).toFixed(1),
        ...(t.kind === 'log' ? { diam: t.diam } : { h: t.h }),
      };
    else o.params = t.kind === 'stump' ? { h: t.h, diam: t.diam } : { h: t.h };
    return o;
  });
  const course = {
    start: { at: at(0), heading: Math.round(bear) },
    checkpoints: T.checkpoints.map((s) => ({ at: at(s) })),
    finish: { at: at(T.finish) },
    source: 'generated',
    best: [],
  };
  return { obstacles, course };
}
