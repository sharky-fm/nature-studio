// A tape: a stretch of play kept as the player's inputs, tick by tick. Played back into the same world with the same
// profile it gives the same run, in node and in the page. No DOM; runs in plain node.
//
//   { format: 'nature-studio/tape@1', name, note?, profile, seed, gravity,
//     world: { site, design } | { flat: true } | { slope: [degrees, compass-like yaw uphill] },   design = a scene JSON, or null
//     start: { pos: [x, y, z], yaw, vel? } | { state },      three's frame (X east, Y up, Z south); state = saveState()
//     ticks, rows: [[n, change], ...], check?: [[tick, x, y, z], ...] }
// A row is n ticks (60 a second) with the same intent; change holds only what is new since the row before:
//   v [x, z] the wish in the world (length 0..1)   m its size   s [right, forward] the stick   r run   c crouch   p pump
//   l the view's yaw in first person, or null      n a real stick (the push alone says how fast)   w the swing button, k on in spider mode, e [yaw, up] where he looks when Swing is pressed   b rollerblades on
//   d the last press in breakdance mode ('n:move:flags', js/move/break.js)
//   t taps in the row's FIRST tick: 'j' jump, 'u' jump let go, 'a' action, 'c' crouch, '1'..'9' a trick, '0' back to the plain slide, 'g' skydive (js/move/tricks.js), 'x' the wingsuit (js/move/wingsuit.js), '+' '-' the wind (js/move/tunnel.js)
// dials?: where the sliders stood, when the profile is 'dials' (js/move/tuning.js profileOf)
// The wish is kept in the world, not as keys, so a tape needs no camera.
import * as THREE from 'three';
import { STATES } from './common.js';

export const TAPE_FORMAT = 'nature-studio/tape@1';
const REST = { v: [0, 0], m: 0, s: [0, 0], r: 0, c: 0, p: 0, l: null, n: 0, w: 0, k: 0, e: null, b: 0, d: '' };

// ---------------------------------------------------------------- intents ↔ rows
export const pack = (w) => ({
  v: [w.v.x, w.v.z],
  m: w.mag,
  s: [w.x, w.y],
  r: +!!w.run,
  c: +!!w.crouch,
  p: +!!w.pump,
  l: w.look ?? null,
  n: +!!w.analog,
  w: +!!w.web,
  k: +!!w.spider,
  e: w.tilt == null ? null : [w.view, w.tilt],
  b: +!!w.blade,
  d: w.dance || '',
  t:
    (w.jump ? 'j' : '') +
    (w.jumpEnd ? 'u' : '') +
    (w.action ? 'a' : '') +
    (w.crouchTap ? 'c' : '') +
    (w.trick ? w.trick % 10 : '') +
    (w.skydive ? 'g' : '') +
    (w.suit ? 'x' : '') +
    (w.wind ? (w.wind > 0 ? '+' : '-') : ''),
});
export const unpack = (k, taps = '') => ({
  v: new THREE.Vector3(k.v[0], 0, k.v[1]),
  mag: k.m,
  x: k.s[0],
  y: k.s[1],
  run: !!k.r,
  crouch: !!k.c,
  pump: !!k.p,
  look: k.l,
  analog: !!k.n,
  web: !!k.w,
  spider: !!k.k,
  view: k.e ? k.e[0] : null,
  tilt: k.e ? k.e[1] : null,
  blade: !!k.b,
  dance: k.d || null,
  jump: taps.includes('j'),
  jumpEnd: taps.includes('u'),
  action: taps.includes('a'),
  crouchTap: taps.includes('c'),
  trick: /\d/.test(taps) ? +/\d/.exec(taps)[0] || 10 : 0,
  skydive: taps.includes('g'),
  suit: taps.includes('x'),
  wind: taps.includes('+') ? 1 : taps.includes('-') ? -1 : 0,
});
const same = (a, b) => (Array.isArray(a) && Array.isArray(b) ? a[0] === b[0] && a[1] === b[1] : a === b);

export function toRows(list) {
  // packed intents, one per tick → rows
  const rows = [];
  let held = REST;
  for (const k of list) {
    const change = {};
    let news = false;
    for (const f of Object.keys(REST))
      if (!same(k[f], held[f])) {
        change[f] = k[f];
        news = true;
      }
    if (k.t) {
      change.t = k.t;
      news = true;
    }
    if (!news && rows.length) rows[rows.length - 1][0]++;
    else rows.push([1, change]);
    held = k;
  }
  return rows;
}

// An intent for a script or a test: where to (yaw in the world), how hard, and what is pressed.
export function intent({
  yaw = 0,
  push = 0,
  run = false,
  crouch = false,
  pump = false,
  look = null,
  up = push,
  side = 0,
  jump = false,
  jumpEnd = false,
  action = false,
  crouchTap = false,
  trick = 0,
  skydive = false,
  suit = false,
  wind = 0,
  analog = false,
  web = false,
  spider = false,
  view = null,
  tilt = null,
  blade = false,
  dance = null,
} = {}) {
  return {
    v: new THREE.Vector3(Math.sin(yaw) * push, 0, Math.cos(yaw) * push),
    mag: push,
    x: side,
    y: up,
    run,
    crouch,
    pump,
    look,
    analog,
    web,
    spider,
    view,
    tilt,
    blade,
    dance,
    jump,
    jumpEnd,
    action,
    crouchTap,
    trick,
    skydive,
    suit,
    wind,
  };
}

// ---------------------------------------------------------------- what happened, as one short text
// Over every tick: place, speed, heading, gait phase, state, score, to the last bit. Equal hashes = the same run.
export class TraceHash {
  constructor() {
    this.a = 0x811c9dc5;
    this.b = 0x1b873593;
    this.n = 0;
    this.row = new Float64Array(10);
    this.words = new Uint32Array(this.row.buffer);
  }
  push({ body: b, flow }) {
    this.row.set([
      b.pos.x,
      b.pos.y,
      b.pos.z,
      b.vel.x,
      b.vel.y,
      b.vel.z,
      b.yaw,
      b.ph,
      STATES.indexOf(b.state),
      flow.score,
    ]);
    this.n++;
    for (const w of this.words) {
      this.a = Math.imul(this.a ^ w, 0x01000193);
      this.b = Math.imul(this.b ^ w, 0x85ebca6b);
      this.b ^= this.b >>> 13;
      this.a ^= this.a >>> 15;
    }
  }
  toString() {
    return [this.a, this.b].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('') + ':' + this.n;
  }
}

// ---------------------------------------------------------------- playing
export class TapePlayer {
  // onEnd(player), onTick(rules, player): called after the tick. trace: true keeps [x, y, z, state index] of every tick.
  constructor(tape, { onEnd = null, onTick = null, trace = false } = {}) {
    if (tape.format !== TAPE_FORMAT) throw new Error(`not a tape: format ${tape.format}`);
    this.tape = tape;
    this.onEnd = onEnd;
    this.onTick = onTick;
    this.held = { ...REST };
    this.row = -1;
    this.left = 0;
    this.tick = 0;
    this.done = false;
    this.hash = new TraceHash();
    this.trace = trace ? [] : null;
    this.finished = new Promise((r) => {
      this.resolve = r;
    });
  }
  begin(rules) {
    // the body and the rules as they were when the tape starts
    const s = this.tape.start;
    rules.reset(this.tape.seed);
    if (s.state) return loadState(rules, s.state);
    rules.spawn(new THREE.Vector3(...s.pos), () => s.yaw);
    rules.body.yaw = s.yaw;
    if (s.vel) rules.body.vel.set(...s.vel);
  }
  next() {
    // the intent of the next tick; null after the last
    let taps = '';
    while (!this.left) {
      const r = this.tape.rows[++this.row];
      if (!r) return null;
      this.left = r[0];
      Object.assign(this.held, r[1]);
      taps = r[1].t || '';
    }
    this.left--;
    return unpack(this.held, taps);
  }
  after(rules) {
    this.tick++;
    this.hash.push(rules);
    const b = rules.body;
    this.trace?.push([b.pos.x, b.pos.y, b.pos.z, STATES.indexOf(b.state)]);
    this.onTick?.(rules, this);
    if (!this.left && this.row >= this.tape.rows.length - 1) {
      this.done = true;
      this.onEnd?.(this);
      this.resolve(this);
    }
  }
}

// ---------------------------------------------------------------- the whole state of the rules as JSON
// null when it cannot be written down: on the rope (its simulation has a history of its own).
export function saveState(R) {
  const b = R.body,
    W = R.world;
  if (!b || b.state === 'swing' || b.gib) return null; // nor a gibbon: what he plans is not in the body
  const put = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (v.isVector3) return { v: v.toArray() };
    if (Array.isArray(v)) return { a: v.map(put) };
    if (v.kind === 'obs' && v.c) return { obs: v.c.id };
    if (v.o && v.surf) return { col: v.id };
    if (v.rec && v.A) return { trunk: v.rec.id };
    if (v.kind === 'floor' || v.kind === 'span' || v.kind === 'ramp' || v.kind === 'helix')
      return { surf: W.surfs.indexOf(v) };
    if (v.project && v.solid) return { rock: W.skins.indexOf(v) }; // what he stands on or climbs: which rock, never the rock itself (a hundred megabytes a second)
    return {
      o: Object.fromEntries(
        Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .map(([k, x]) => [k, put(x)]),
      ),
    };
  };
  const body = {};
  for (const [k, v] of Object.entries(b)) if (v !== undefined && k !== 'swing') body[k] = put(v);
  return {
    body,
    simT: R.simT,
    hintT: R.hintT ?? null,
    rand: R.rand.state,
    flow: { ...R.flow, moves: { ...R.flow.moves } },
  };
}
export function loadState(R, s) {
  const W = R.world;
  const get = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (v.v) return new THREE.Vector3(...v.v);
    if (v.a) return v.a.map(get);
    if ('obs' in v) return W.obs.find((c) => c.id === v.obs)?.surf ?? null;
    if ('col' in v) return W.obs.find((c) => c.id === v.col) ?? null;
    if ('trunk' in v) return W.trunks.find((t) => t.rec.id === v.trunk) ?? null;
    if ('surf' in v) return W.surfs[v.surf] ?? null;
    if ('rock' in v) return W.skins[v.rock] ?? null;
    return Object.fromEntries(Object.entries(v.o).map(([k, x]) => [k, get(x)]));
  };
  if (!R.body) R.spawn(get(s.body.pos));
  const b = R.T.pace ? R.blank() : R.body;
  if (!R.T.pace) for (const k of Object.keys(b)) delete b[k];
  for (const [k, v] of Object.entries(s.body)) b[k] = get(v);
  R.simT = s.simT;
  R.hintT = s.hintT ?? undefined;
  R.low = b.state === 'slide' || b.state === 'crawl' ? b.state : null;
  R.rand.state = s.rand;
  Object.assign(R.flow, s.flow, { moves: { ...s.flow.moves } });
  R.predict(); // what the next air step reads of it follows from the body alone
}

// ---------------------------------------------------------------- the last seconds of play
// Keeps every intent and, once a second, the whole state, so that a tape can start in the middle of a run.
const KEY_EVERY = 60,
  KEEP = 60 * 60; // ticks
export class TapeRing {
  constructor() {
    this.clear();
  }
  clear() {
    this.now = { list: [], keys: [] };
    this.last = null;
  }
  // the body was put somewhere else, or the world changed: what came before cannot be joined to what follows
  cut() {
    if (this.now.list.length > 60) this.last = this.now;
    this.now = { list: [], keys: [] };
  }
  push(rules, w) {
    // before the tick
    const S = this.now,
      i = S.list.length;
    if (i % KEY_EVERY === 0 || !S.keys.length) {
      const state = saveState(rules);
      if (state) S.keys.push({ i, state, at: rules.body.pos.toArray() });
    }
    S.list.push(pack(w));
    if (S.list.length > KEEP + 600) {
      const cut = 600;
      S.list.splice(0, cut);
      S.keys = S.keys.map((k) => ({ ...k, i: k.i - cut })).filter((k) => k.i >= 0);
    }
  }
  // → { start, rows, ticks, seconds, check } of about the last `seconds` (a little more: it starts at a kept state), or null.
  // A body that was put down less than 3 s ago: the stretch before that, which is probably the one that is meant.
  take(seconds = 10) {
    const S = this.now.list.length < 180 && this.last ? this.last : this.now,
      want = S.list.length - seconds * 60;
    const key = [...S.keys].reverse().find((k) => k.i <= want) || S.keys[0];
    if (!key || key.i >= S.list.length) return null;
    const list = S.list.slice(key.i);
    return {
      start: { state: key.state },
      rows: toRows(list),
      ticks: list.length,
      check: S.keys.filter((k) => k.i > key.i).map((k) => [k.i - key.i, ...k.at]),
    };
  }
}
