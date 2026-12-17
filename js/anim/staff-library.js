// The staff's moves in the Move Library (js/move/library-mode.js): each one played once by the real rules of the staff
// (js/move/staff.js) in the smallest world (js/move/staff-host.js), with the wall or the log it is about, and kept as a track; the
// library then poses him from the track on its stage and puts both hands on the staff (js/anim/staff.js holdStaff).
//
//   staffMade()                       → [{ id: 'made:staff.<id>', name, cat: 'staff', sub, dur, loop: false, ref: { how: 'staff', key } }]
//   poseStaff(P, move, t, S)          fills S (the frame of the stage, as js/library/pose.js) → { trick, prop, after }
//                                       after(P, body, dt, snap, stage): js/anim/library.js calls it once the pose is shown: the hands
// P is the Performer (js/anim/performer.js): its rig and clips. No three.js, no page; runs in node.
// It does not mirror a move (the staff is held the same way round), and the track is the rules', not a recording of a person.
import { STAFF_MOVES } from '../move/staff.js';
import { StaffHost, TICK } from '../move/staff-host.js';
import { staffPose, holdStaff } from './staff.js';
import { Globals, Pose } from './skeleton.js';
import { qaxis, qmul, qlerp, clamp, smooth } from './quat.js';

// what is in the way, and the hands: (seconds, body, moves done) → intent. Its whole way is put in the middle of the stage
const WALL = { x: 0, z: 6, w: 3, d: 0.4, h: 1.2 },
  LOG = { x: 0, z: 5, w: 3, d: 0.5, h: 0.5 },
  HIGH = { x: 0, z: 6, w: 3, d: 0.4, h: 3 },
  SCENES = {
    staffvault: {
      boxes: [WALL],
      s: (t, b, n) => ({ z: n ? 0 : 1, run: true, jump: !n && b.pos.z > 3.4 && b.state === 'ground' }),
    },
    staffhop: {
      boxes: [LOG],
      s: (t, b, n) => ({ z: n ? 0 : 0.5, run: true, jump: !n && b.pos.z > 3.6 && b.state === 'ground' }),
    },
    figure8: { s: (t) => ({ trick: t < 0.12 ? 1 : 0 }) },
    helicopter: { s: (t) => ({ trick: t < 0.12 ? 2 : 0 }) },
    backspin: { s: (t) => ({ trick: t < 0.12 ? 3 : 0 }) },
    sweep: { s: (t) => ({ trick: t < 0.12 ? 4 : 0 }) },
    plantflip: { s: (t, b, n) => ({ z: n ? 0 : 1, run: true, action: t > 0.9 && t < 1 }) },
    plantback: { s: (t) => ({ action: t < 0.12 }) },
    plantside: { s: (t) => ({ trick: t < 0.12 ? 5 : 0 }) },
    polekick: { s: (t) => ({ trick: t < 0.12 ? 6 : 0 }) },
    wallplant: {
      boxes: [HIGH],
      s: (t, b, n) => ({ z: b.pos.z < 3.9 ? 0.7 : 0, run: true, action: !n && b.pos.z >= 3.9 }),
    },
  },
  SUB = {
    staffvault: 'vaults',
    staffhop: 'vaults',
    figure8: 'spins',
    helicopter: 'spins',
    backspin: 'spins',
    sweep: 'spins',
  },
  LEAD = 0.35, // s of the run or the stand before the move
  AFTER = 0.5, // s on his feet after it
  BLEND = 0.2; // s from one state of the track into the next (the Studio only blends from one move to the next)

export const staffMade = () =>
  STAFF_MOVES.map((M) => ({
    id: `made:staff.${M.id}`,
    name: M.name,
    cat: 'staff',
    sub: SUB[M.id] || 'flips',
    dur: track(M.id).dur,
    loop: false,
    ref: { how: 'staff', key: M.id },
  }));

// ---------------------------------------------------------------- the track of a move, made once
const TRACKS = new Map();
export function track(id) {
  if (TRACKS.has(id)) return TRACKS.get(id);
  const S = SCENES[id],
    host = new StaffHost({ boxes: (S.boxes || []).map((B) => ({ ...B })) }),
    b = host.body,
    F = [];
  host.put(0, 0, 0);
  let begin = -1,
    down = 0;
  for (let i = 0; i < 60 * 8; i++) {
    host.tick(S.s(i * TICK, b, host.moves.length));
    const o = b.bo || {};
    F.push({
      x: b.pos.x,
      y: b.pos.y,
      z: b.pos.z,
      yaw: b.yaw,
      state: b.state,
      sp: Math.hypot(b.vel.x, b.vel.z),
      ph: b.ph,
      bo: {
        spin: o.spin && { ...o.spin },
        move: o.move && { id: o.move.id, t: o.move.t, T: o.move.T },
        tip: o.tip && { ...o.tip },
        pitch: o.pitch || 0,
        pike: o.pike || 0,
        roll: o.roll || 0,
        back: false,
      },
      trick:
        b.trick?.kind === 'air'
          ? { pitch: b.trick.pitch || 0, roll: b.trick.roll || 0, grab: b.trick.grab || 0 }
          : null,
    });
    if (begin < 0 && (b.state === 'staff' || o.spin)) begin = i;
    if (begin >= 0 && host.moves.length && b.state === 'ground' && !o.spin) down++;
    if (down > AFTER * 60) break;
  }
  const from = Math.max(0, begin - Math.round(LEAD * 60)),
    list = F.slice(from),
    x0 = list[0].x,
    z0 = (Math.min(...list.map((f) => f.z)) + Math.max(...list.map((f) => f.z))) / 2; // the whole way in the middle of the stage
  // since when each state is on, and the one before it, for the blend; what the staff did last, for a pose of the staff after it
  let since = 9,
    before = list[0],
    prev = list[0].state,
    last = list[0].bo;
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (i && f.state !== list[i - 1].state) [since, prev, before] = [0, list[i - 1].state, list[i - 1]];
    else since += TICK;
    f.since = since;
    f.prev = prev;
    f.before = before; // the last moment of the state before: its pose is what the new one comes in from
    if (f.bo.move) last = f.bo;
    f.was = last;
  }
  for (const f of list) {
    f.x -= x0;
    f.z -= z0;
    if (f.bo.tip) {
      f.bo.tip.x -= x0;
      f.bo.tip.z -= z0;
    }
  }
  const boxes = (S.boxes || []).map((B) => ({ kind: 'block', h: B.h, z: B.z - z0, d: B.d }));
  const T = { frames: list, dur: (list.length - 1) * TICK, prop: boxes[0] || null };
  TRACKS.set(id, T);
  return T;
}

// ---------------------------------------------------------------- his pose at a moment of it
const Q = new Float64Array(4),
  B = { pos: null, vel: { x: 0, y: 0, z: 0 }, yaw: 0, state: 'ground', ph: 0, bo: null };
let proxy = null;
export function poseStaff(P, M, t, S) {
  const T = track(M.ref.key),
    f = T.frames[clamp(Math.round(t / TICK), 0, T.frames.length - 1)],
    C = P.clips;
  // in the frame of his body first; a new state comes in over BLEND s from the pose of the one before, as the game's blends do
  body(P, f, f.state, t, S);
  if (f.since < BLEND) {
    const S2 = (P.staffS2 ||= new Pose(P.rig)),
      w = smooth(f.since / BLEND);
    body(P, f.before, f.prev, t, S2);
    mix(S2, S, w);
    S.copy(S2);
  }
  // then onto the stage: turned his way, where the track has him
  const s = Math.sin(f.yaw),
    c = Math.cos(f.yaw),
    x = S.p[0],
    z = S.p[2];
  qaxis(Q, 0, 0, 1, 0, f.yaw);
  qmul(S.r, 4, Q, 0, S.r, 4);
  S.p[0] = f.x + c * x + s * z;
  S.p[1] += f.y;
  S.p[2] = f.z - s * x + c * z;
  return {
    trick: f.trick && {
      kind: 'air',
      axis: 'pitch',
      move: null,
      pitch: f.trick.pitch,
      roll: f.trick.roll,
      grab: f.trick.grab,
      spin: 0,
    },
    prop: T.prop,
    after: (A, body, dt, snap, G) => hands(A, f, dt, snap, G),
  };
}
function body(P, f, state, t, S) {
  const C = P.clips;
  if (state === 'staff') {
    proxy ||= { rig: P.rig, clips: C, GS: new Globals(P.rig) };
    proxy.S = S;
    B.bo = f.bo.move ? f.bo : f.was;
    staffPose(proxy, B);
  } else if (state === 'air') C.sample('air', 0.25, S);
  else {
    // on his feet: standing, a jog, a run, mixed by his speed (each of them at the moment of the stride he is at)
    const u = (((f.ph / (2 * Math.PI)) % 1) + 1) % 1,
      at = (name) => u * (C.info[name]?.duration || 0.7);
    C.sample(C.has('staff_idle') ? 'staff_idle' : 'idle', t % 2.5, S);
    const go = smooth((f.sp - 0.2) / 0.8);
    if (go <= 0) return;
    const R = (P.staffS3 ||= new Pose(P.rig)),
      R2 = (P.staffS4 ||= new Pose(P.rig)),
      fast = smooth((f.sp - 3) / 1.4);
    C.sample('jog', at('jog'), R);
    if (fast > 0) {
      C.sample('run', at('run'), R2);
      mix(R, R2, fast);
    }
    mix(S, R, go);
  }
}
// a pose S on its way to R: a share w of the way
function mix(S, R, w) {
  for (let i = 4; i < S.r.length; i += 4) qlerp(S.r, i, S.r, i, R.r, i, w);
  for (let j = 0; j < 3; j++) S.p[j] += (R.p[j] - S.p[j]) * w;
}
// both hands on the staff, in the world: the stage's frame turned and moved, as js/anim/library.js does with the pose
const W = { pos: null, vel: { x: 0, y: 0, z: 0 }, yaw: 0, state: 'ground', ph: 0, bo: null };
function hands(A, f, dt, snap, G) {
  const s = Math.sin(G.yaw),
    c = Math.cos(G.yaw),
    T = f.bo.tip;
  W.yaw = G.yaw + f.yaw;
  W.state = f.state;
  W.ph = f.ph;
  W.bo = {
    ...f.bo,
    tip: T && { x: G.x + c * T.x + s * T.z, y: G.y + T.y, z: G.z - s * T.x + c * T.z },
  };
  A.sp = f.sp;
  A.b = W;
  holdStaff(A, W, dt, snap);
}
