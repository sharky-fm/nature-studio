// Where I am and what I do, as one short row of numbers for the others in the room, and back. No DOM; runs in node.
//   packPose(mover, seconds) → [ ... ]      readPose(row) → { t, site, pos, vel, yaw, code, ph, act, web } or null
// A row: time (ms, the sender's), site, place x y z, speed x y z, yaw, state (index in STATES), phase of the stride, then what the state needs:
//   'w', hand, a (3), c (3), age        on a line of spider mode            'f'  flying from one to the next
//   'k', who, hips over the place (m), normal (3), way of the head (3), round of the gait, which limbs hold (bits), four places (12)      on rock
//   'b', then SKATE numbers          on rollerblades: what the figure reads of body.skate (js/move/blade.js)
//   'd', set, clip, t, rate, stage x z yaw, jump n T since, floor x y z and its slope (2)     breaking (js/move/break.js)
//   'g', GIBBON numbers              a gibbon      'q', SQUIRREL numbers     a squirrel (his place to a tenth of a millimetre): `animal` on the other side
//   'm', t, T, from (3), to (3)         in a move with a plan (vault, climb-up, roll)            'r', hands (3)   on a rope
import { STATES } from '../move/common.js';

const r3 = (v) => Math.round(v * 1000) / 1000,
  v3 = (v) => [r3(v.x), r3(v.y), r3(v.z)],
  V = (a, i) => ({ x: a[i], y: a[i + 1], z: a[i + 2] });
const HOW = ['roll', 'air', 'grind', 'fall'],
  STOP = [null, 'drag', 'hockey'],
  SKATE = 20,
  on = (x) => r3(x || 0);
const skateRow = (S) => [
  HOW.indexOf(S.how),
  +!!S.back,
  on(S.way),
  on(S.u),
  on(S.amp),
  on(S.lean),
  on(S.push),
  on(S.cross),
  on(S.tuck),
  STOP.indexOf(S.stop),
  on(S.sink?.x),
  on(S.grade),
  on(S.firm),
  on(S.spin),
  S.turn ? on(S.turn.t / S.turn.T) : -1,
  S.turn ? S.turn.dir * (S.turn.kind === 'three' ? 1 : 2) : 0,
  on(S.T2 ? S.t / S.T2 : 0),
  on(S.bal),
  S.side || 1,
  on(S.om?.x),
];
// What a gibbon and a squirrel tell of themselves, m.animator.record(body) (recordOf in js/anim/gibbon.js and squirrel.js), as a row of numbers and back
const r4 = (x) => Math.round(x * 1e4) / 1e4,
  GIBBON = 47,
  SQUIRREL = 21,
  none = (n) => Array(n).fill(0);
const gibbonRow = (g) => {
  const all = [...g.hand, ...g.foot];
  return [
    g.gait,
    ...g.up,
    ...g.face,
    g.way,
    g.crouch,
    all.reduce((n, e, i) => n + (e ? 1 << i : 0), g.next ? 16 : 0), // which hands and feet hold, and whether the next hold is known
    ...all.flatMap((e) => e || none(7)),
    ...(g.next || none(9)),
  ];
};
const readGibbon = (a, i) => {
  const bits = a[i + 9],
    hold = (k) => (bits & (1 << k) ? a.slice(i + 10 + k * 7, i + 17 + k * 7) : null);
  return {
    pos: a.slice(2, 5),
    yaw: a[8],
    gait: a[i],
    up: a.slice(i + 1, i + 4),
    face: a.slice(i + 4, i + 7),
    way: a[i + 7],
    crouch: a[i + 8],
    hand: [hold(0), hold(1)],
    foot: [hold(2), hold(3)],
    next: bits & 16 ? a.slice(i + 38, i + 47) : null,
  };
};
const squirrelRow = (g) => [
  g.gait,
  ...g.up,
  ...g.face,
  g.phase,
  g.stride,
  g.speed,
  g.girth,
  g.alert,
  g.wood,
  +!!g.next,
  ...(g.next || none(7)),
];
const readSquirrel = (a, i) => ({
  pos: a.slice(2, 5),
  yaw: a[8],
  gait: a[i],
  up: a.slice(i + 1, i + 4),
  face: a.slice(i + 4, i + 7),
  phase: a[i + 7],
  stride: a[i + 8],
  speed: a[i + 9],
  girth: a[i + 10],
  alert: a[i + 11],
  wood: a[i + 12],
  next: a[i + 13] ? a.slice(i + 14, i + 21) : null,
});
const readSkate = (a, i) => {
  const n = (k) => a[i + k];
  return {
    how: HOW[n(0)] || 'roll',
    back: !!n(1),
    way: n(2),
    u: n(3),
    amp: n(4),
    lean: n(5),
    push: n(6),
    cross: n(7),
    tuck: n(8),
    stop: STOP[n(9)] ?? null,
    sink: { x: n(10) },
    grade: n(11),
    firm: n(12),
    spin: n(13),
    turn:
      n(14) < 0
        ? null
        : {
            t: n(14),
            T: 1,
            dir: Math.sign(n(15)) || 1,
            kind: Math.abs(n(15)) === 1 ? 'three' : 'mohawk',
            to: (n(1) ? Math.PI : 0) + (Math.sign(n(15)) || 1) * Math.PI,
          },
    t: n(16),
    T2: 1,
    bal: n(17),
    side: n(18),
    om: { x: n(19) },
    T: 1,
    hop: false,
  };
};
export function packPose(m, seconds) {
  const b = m.body,
    R = b.gib || b.sq ? m.animator.record?.(b) : null, // not a person
    row = [
      Math.round(seconds * 1000),
      m.api.site().name,
      ...(b.sq ? [b.pos.x, b.pos.y, b.pos.z].map(r4) : v3(b.pos)),
      ...v3(b.vel),
      r3(Math.atan2(Math.sin(b.yaw), Math.cos(b.yaw))),
      Math.max(0, STATES.indexOf(b.state)),
      r3(b.ph % (Math.PI * 200)),
    ];
  if (R) row.push(b.sq ? 'q' : 'g', ...(b.sq ? squirrelRow(R) : gibbonRow(R)));
  else if (b.skate) row.push('b', ...skateRow(b.skate));
  else if (b.skin) {
    const s = b.skin;
    row.push(
      'k',
      s.who === 'spider' ? 1 : 0,
      r3(s.p.y - b.pos.y),
      ...v3(s.n),
      ...v3(s.f),
      r3(s.gait % 1000),
      s.limbs.reduce((a, l, i) => a + (l.on ? 1 << i : 0), 0),
      ...s.limbs.flatMap((l) => v3(l.p)),
    );
  } else if (b.web) row.push('w', b.web.hand === 'l' ? 0 : 1, ...v3(b.web.a), ...v3(b.web.c), r3(b.web.age));
  else if (b.flew) row.push('f');
  else if (b.state === 'swing' && m.animator.anchor)
    row.push('r', ...v3(m.animator.anchor('lHand').lerp(m.animator.anchor('rHand'), 0.5)));
  else if (b.brk) {
    const D = b.brk,
      F = D.floor;
    row.push(
      'd',
      +!!m.rules?.dance?.book.private,
      D.clip,
      r3(D.t),
      r3(D.rate),
      r3(D.stage.x),
      r3(D.stage.z),
      r3(D.stage.yaw),
      D.jump.n % 4096,
      r3(D.jump.T),
      r3(D.jump.since),
      r3(F.x),
      r3(F.y),
      r3(F.z),
      r3(F.gx),
      r3(F.gz),
    );
  } else if (b.act?.from && b.act?.to) row.push('m', r3(b.act.t), r3(b.act.T), ...v3(b.act.from), ...v3(b.act.to));
  else if (b.act?.T) row.push('m', r3(b.act.t), r3(b.act.T));
  return row;
}
const LENGTH = { k: 34, w: 20, f: 12, r: 15, m: [14, 20], b: 12 + SKATE, d: 27, g: 12 + GIBBON, q: 12 + SQUIRREL };
export function readPose(a) {
  if (
    !Array.isArray(a) ||
    a.length < 11 ||
    typeof a[1] !== 'string' ||
    a.some((v, i) => i !== 1 && i !== 11 && !Number.isFinite(v)) ||
    !STATES[a[9]]
  )
    return null;
  const k = a[11],
    n = k === undefined ? 11 : LENGTH[k];
  if (n === undefined || ![].concat(n).includes(a.length)) return null;
  const o = {
    t: a[0] / 1000,
    site: a[1],
    pos: V(a, 2),
    vel: V(a, 5),
    yaw: a[8],
    code: a[9],
    ph: a[10],
    web: null,
    flew: k === 'f' || k === 'w',
    act: null,
    hands: null,
    skate: k === 'b' ? readSkate(a, 12) : null,
    skin: null,
    kind: k === 'g' ? 'gibbon' : k === 'q' ? 'squirrel' : 'person',
    animal: k === 'g' ? readGibbon(a, 12) : k === 'q' ? readSquirrel(a, 12) : null,
  };
  if (k === 'k') {
    if (STATES[a[9]] !== 'skin') return null;
    o.skin = {
      who: a[12] ? 'spider' : 'foot',
      e: a[13],
      n: V(a, 14),
      f: V(a, 17),
      gait: a[20],
      on: a[21],
      limbs: [0, 1, 2, 3].map((i) => V(a, 22 + i * 3)),
    };
  } else if (STATES[a[9]] === 'skin') return null;
  else if (k === 'w') o.web = { hand: a[12] ? 'r' : 'l', a: V(a, 13), c: V(a, 16), age: a[19] };
  else if (k === 'r') o.hands = V(a, 12);
  else if (k === 'm')
    o.act = { t: a[12], T: a[13], from: a.length > 14 ? V(a, 14) : null, to: a.length > 14 ? V(a, 17) : null };
  else if (k === 'd')
    o.brk = {
      set: a[12],
      clip: a[13],
      t: a[14],
      rate: a[15],
      stage: { x: a[16], z: a[17], yaw: a[18] },
      jump: { n: a[19], T: a[20], since: a[21] },
      floor: { x: a[22], y: a[23], z: a[24], gx: a[25], gz: a[26] },
    };
  return o;
}

// The last second of somebody's rows, and where they were at any moment in it. Rows come in bunches and late: what is shown
// runs `behind` seconds behind, steadily, so that a row that is a little late is still in time.
export class Track {
  constructor(behind = 0.15) {
    this.behind = behind;
    this.rows = [];
    this.shift = null;
  }
  push(row, now) {
    // now: seconds on this page's clock
    const last = this.rows[this.rows.length - 1];
    if (last && (row.t <= last.t || row.site !== last.site)) {
      if (row.t > last.t - 2 && row.site === last.site) return;
      this.rows = [];
      this.shift = null;
    }
    const s = now - row.t;
    this.shift = this.shift === null || s < this.shift ? s : this.shift + (s - this.shift) * 0.01; // the quickest way here is the true difference of the clocks; a drift is followed slowly
    this.rows.push(row);
    while (this.rows.length > 40) this.rows.shift();
  }
  // → { a, b, u, late }: between rows a and b at share u; late = seconds since the last row ran out
  at(now) {
    const R = this.rows;
    if (!R.length) return null;
    const t = now - this.shift - this.behind;
    let i = R.length - 1;
    while (i > 0 && R[i].t > t) i--;
    const a = R[i],
      b = R[i + 1] || a;
    return {
      a,
      b,
      u: b === a ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))),
      t,
      late: Math.max(0, t - R[R.length - 1].t),
    };
  }
}
// on rock: what turns and what is on its way goes over evenly; a hand that holds is in the same place in both
const mixed = (p, q, u) => ({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, z: p.z + (q.z - p.z) * u });
function onRock(p, q, u) {
  const c = u < 0.5 ? p : q;
  if (!p || !q || p.who !== q.who) return c;
  return {
    who: c.who,
    e: p.e + (q.e - p.e) * u,
    n: mixed(p.n, q.n, u),
    f: mixed(p.f, q.f, u),
    gait: q.gait >= p.gait ? p.gait + (q.gait - p.gait) * u : q.gait,
    on: p.on & q.on,
    limbs: p.limbs.map((l, i) =>
      Math.hypot(l.x - q.limbs[i].x, l.y - q.limbs[i].y, l.z - q.limbs[i].z) < 2.2
        ? mixed(l, q.limbs[i], u)
        : c.limbs[i],
    ),
  };
}
// the place on the way from a to b that also has their speeds (a cubic), and what does not jump in between
export function between({ a, b, u, t, late }, o) {
  const T = b.t - a.t;
  if (a === b || T > 0.6) {
    const k = Math.min(late, 0.25),
      c = a;
    o.x = c.pos.x + c.vel.x * k;
    o.y = c.pos.y;
    o.z = c.pos.z + c.vel.z * k;
    o.yaw = c.yaw;
    o.ph = c.ph;
    o.row = c;
    o.skin = c.skin;
    return o;
  } // nothing newer: a little farther the same way, then he waits
  const u2 = u * u,
    u3 = u2 * u,
    h = [2 * u3 - 3 * u2 + 1, u3 - 2 * u2 + u, 3 * u2 - 2 * u3, u3 - u2];
  for (const k of ['x', 'y', 'z']) o[k] = h[0] * a.pos[k] + h[1] * T * a.vel[k] + h[2] * b.pos[k] + h[3] * T * b.vel[k];
  o.yaw = a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * u;
  o.ph = b.ph >= a.ph ? a.ph + (b.ph - a.ph) * u : b.ph;
  o.row = u < 0.5 ? a : b;
  o.skin = onRock(a.skin, b.skin, u);
  return o;
}
