// The figure on rock (body.state 'skin', js/move/climb-skin.js): the whole body turned to the surface, hands and feet where the rules
// have them (js/move/climb-holds.js), everything between worked out here. Called by the Performer instead of its own steps 1 to 5.
//
//   climbPose(A, b, { dt, snap, t }, events)      A = the Performer; leaves A.out, A.before, A.G as its own update does
//
// The frame of the body on rock: its left is s.l, up (toward the head) s.f, ahead (the way the belly looks) into the rock, -s.n.
//   spider    flat to the rock, elbows and knees out, the spine bends with the diagonal pairs, the head up along the way
//   climber   hips in, shoulders a little back, arms long, legs that push; he looks at the hand that moves
import * as THREE from 'three';
import { nearRock, startLimbs, spiderLimbs, climberLimbs } from '../move/climb-holds.js';
import { reach, setWorld, aim, refresh, turn as turnBone } from './ik.js';
import { qmul, qrot, qaxis, qlerp, clamp, smooth, lerp } from './quat.js';
import { follow } from './blend.js';
import { handTurn } from './hold.js';

const Q = new Float64Array(4),
  q = new Float64Array(4),
  B = new Float64Array(4),
  V = new Float64Array(3),
  NR = {},
  RN = [0, 0, 1],
  TAU = Math.PI * 2,
  v3 = (o) => [o.x, o.y, o.z];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  unit = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    a[0] /= l;
    a[1] /= l;
    a[2] /= l;
    return a;
  },
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  wrap = (a) => a - TAU * Math.round(a / TAU),
  sub3 = (v, u) => {
    const d = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
    return [v[0] - u[0] * d, v[1] - u[1] * d, v[2] - u[2] * d];
  }; // v without its share along the unit u
const mix = (a, x, b, y, c, z) => [
  a[0] * x + b[0] * y + c[0] * z,
  a[1] * x + b[1] * y + c[1] * z,
  a[2] * x + b[2] * y + c[2] * z,
];
// the turn whose axes are x, y, z (square to each other)
function basis(o, x, y, z) {
  const t = x[0] + y[1] + z[2];
  if (t > 0) {
    o[3] = 1 + t;
    o[0] = y[2] - z[1];
    o[1] = z[0] - x[2];
    o[2] = x[1] - y[0];
  } else if (x[0] > y[1] && x[0] > z[2]) {
    o[3] = y[2] - z[1];
    o[0] = 1 + x[0] - y[1] - z[2];
    o[1] = y[0] + x[1];
    o[2] = z[0] + x[2];
  } else if (y[1] > z[2]) {
    o[3] = z[0] - x[2];
    o[0] = y[0] + x[1];
    o[1] = 1 + y[1] - x[0] - z[2];
    o[2] = z[1] + y[2];
  } else {
    o[3] = x[1] - y[0];
    o[0] = z[0] + x[2];
    o[1] = z[1] + y[2];
    o[2] = 1 + z[2] - x[0] - y[1];
  }
  const l = 1 / Math.hypot(o[0], o[1], o[2], o[3]);
  for (let j = 0; j < 4; j++) o[j] *= l;
  return o;
}

// how much a hand hooks the rock: fingers on an edge, the wrist under it and off the rock. 0: the palm lies on it (a ledge, a wall he presses against)
const hooks = (m) => (m.kind === 'bridge' || m.kind === 'ground' ? 0 : 1 - smooth((m.n.y - 0.2) / 0.4));
export function climbPose(A, b, { dt = 1 / 60, snap = false, t = 0 } = {}, events = []) {
  if (!A.key) snap = true;
  if (snap) A.reset();
  const D = dt > 0 ? dt : 1 / 60,
    s = b.skin,
    { rig, S, clips } = A,
    fresh = snap || A.key !== 'skin',
    spider = s.who === 'spider',
    v = Math.hypot(s.v.x, s.v.y, s.v.z);
  Object.assign(A, { dt: D, t, b, sp: v });
  A.hear(b, events);
  const K =
    fresh || !A.rock
      ? (A.rock = {
          x: { x: 0, v: 0 },
          y: { x: 0, v: 0 },
          z: { x: 0, v: 0 },
          pitch: { x: 0, v: 0 },
          roll: { x: 0, v: 0 },
          yaw: { x: 0, v: 0 },
          look: { x: 0, v: 0 },
          turn: { x: 0, v: 0 },
          run: { x: spider ? clamp(v / 6, 0, 1) : 0, v: 0 },
          lean: { x: 0, v: 0 },
          limb: {},
          shake: 0,
          away: 0,
          t: 0,
        })
      : A.rock;
  K.t += D;
  K.spider = spider;
  const l = v3(s.l),
    f = v3(s.f),
    n = v3(s.n),
    at = v3(s.p),
    L = s.limbs,
    run = follow(K.run, spider ? clamp(v / 6, 0, 1) : 0, 8, D),
    ph = (s.gait || 0) * TAU,
    go = smooth(v / 1.2);

  // ---- 1 the trunk, in the frame of the body: what the limbs are doing moves the hips and bends the spine
  let x = 0,
    y = 0,
    z = 0,
    pitch = 0,
    roll = 0,
    yaw = 0,
    look = 0,
    turn = 0,
    lean = 0,
    tw = 0;
  const hang = clamp(-s.n.y, 0, 1),
    free = L.find((m) => !m.on),
    land = s.landing ? 1 - smooth(s.landing.t / s.landing.T) : 0;
  if (spider) {
    const w = Math.sin(ph),
      c = Math.cos(ph);
    x = 0.035 * w * go;
    y = 0.02 * Math.sin(2 * ph) * go;
    z = (0.02 * Math.cos(2 * ph) - 0.01) * go;
    roll = 0.13 * w * go;
    yaw = 0.2 * c * go;
    pitch = 0.06 + 0.07 * Math.sin(2 * ph + 0.6) * run - 0.35 * land;
    look = -0.95 + 0.2 * hang;
    y -= 0.14 * land;
    turn =
      clamp(
        Math.atan2(
          s.go.x * s.l.x + s.go.y * s.l.y + s.go.z * s.l.z,
          Math.max(0.2, s.go.x * s.f.x + s.go.y * s.f.y + s.go.z * s.f.z),
        ),
        -0.8,
        0.8,
      ) * go;
  } else {
    const side = (m) => (m.p.x - s.p.x) * l[0] + (m.p.y - s.p.y) * l[1] + (m.p.z - s.p.z) * l[2],
      up = (m) => (m.p.x - s.p.x) * f[0] + (m.p.y - s.p.y) * f[1] + (m.p.z - s.p.z) * f[2],
      [lh, rf, rh, lf] = L;
    // He hangs on long arms while the feet go up, and at rest; the legs push him up past them while a hand goes on. One hip comes to the rock on the side that reaches, that knee turns in
    const going = free || s.still < 0.25,
      low = L.reduce(
        (a, m) =>
          !m.on
            ? a
            : Math.min(
                a,
                m.hand ? 0.6 + Math.sqrt(Math.max(0, 0.22 - (Math.abs(side(m)) - 0.19) ** 2)) - up(m) : -0.36 - up(m),
              ),
        9,
      ),
      flying = s.leap && s.leap.t > s.leap.W;
    if (free?.hand && free.i !== K.side) {
      const a = free.to,
        h = Math.abs(a.x * 7.31 + a.y * 3.17 + a.z * 5.73) % 1;
      K.side = free.i;
      K.twist = -free.sd * (0.42 + 0.4 * h) * (1 - 0.7 * smooth((s.n.y - 0.1) / 0.4)) * (s.bridge ? 0.2 : 1);
    } else if (s.still > 1.2 && Math.abs(K.twist || 0) > 0.35) K.twist *= 0.99;
    const foot = free && !free.hand ? -free.sd : 0,
      tip = clamp((up(lh) - up(rh)) * 0.22, -0.14, 0.14);
    tw = K.twist || 0;
    x = clamp((side(lf) + side(rf)) * 0.3 + foot * 0.06 - tw * 0.05, -0.16, 0.16);
    y = free?.hand ? 0.05 : clamp(low, 0, going ? 0.13 : 0.2) * -1;
    roll = clamp((up(lf) - up(rf)) * 0.3, -0.16, 0.16) - tip * 0.5;
    lean = tip;
    pitch = free?.hand ? -0.24 : going ? -0.36 : -0.44;
    pitch += 0.2 * hang;
    z = -0.02 - 0.07 * Math.abs(tw);
    if (flying) {
      y = 0;
      pitch = -0.22;
      tw = 0;
    }
    look = free?.hand || s.leap ? -0.5 : free ? 0.3 : s.up > 0.1 ? -0.4 : s.up < -0.1 ? 0.45 : -0.15;
    turn = (free ? clamp(side(free) * 0.9, -0.7, 0.7) : 0) - tw * 0.4;
    yaw = tw;
    if (s.slip) {
      look = 0.5;
      pitch = -0.05;
    }
    const tired = smooth((s.tired - 0.55) / 0.45);
    K.shake = tired;
    if (tired > 0) {
      const a = t * 47;
      x += 0.006 * tired * Math.sin(a) + 0.004 * tired * Math.sin(a * 1.37 + 1);
      y += 0.005 * tired * Math.sin(a * 0.83);
      roll += 0.012 * tired * Math.sin(a * 1.1);
    }
  }
  const breath = 0.018 * Math.sin(t * lerp(1.9, 4.2, Math.max(run, s.tired || 0))),
    r = spider ? 22 : 8;
  lean = follow(K.lean, lean, r, D);
  x = follow(K.x, x, r, D);
  y = follow(K.y, y, r, D);
  z = follow(K.z, z, r, D);
  pitch = follow(K.pitch, pitch, r, D);
  roll = follow(K.roll, roll, r, D);
  yaw = follow(K.yaw, yaw, r, D);
  look = follow(K.look, look, spider ? 9 : 5, D);
  turn = follow(K.turn, turn, spider ? 8 : 5, D);
  clips.sample('climb_rungs', 1.1, S);
  S.p[0] = x;
  S.p[1] = y;
  S.p[2] = -z;
  straight(A, S, spider ? 0.85 : 0.35);
  qaxis(Q, 0, 1, 0, 0, pitch);
  qaxis(q, 0, 0, 0, 1, roll);
  qmul(Q, 0, q, 0, Q, 0);
  qaxis(q, 0, 0, 1, 0, yaw);
  qmul(Q, 0, q, 0, Q, 0);
  qmul(S.r, 4, Q, 0, S.r, 4);
  rig.fk(S, A.GS);
  const spine = A.over.spine,
    neck = A.over.neck;
  qaxis(Q, 0, 0, 1, 0, (spider ? -1.5 : -0.75) * yaw);
  A.bend(spine, Q, 0.34);
  qaxis(Q, 0, 0, 0, 1, -1.7 * roll - lean);
  A.bend(spine, Q, 0.34);
  qaxis(Q, 0, 1, 0, 0, (spider ? -0.12 : 0.04) + breath);
  A.bend(spine, Q, 0.34);
  qaxis(Q, 0, 1, 0, 0, look);
  A.bend(neck, Q, 0.5);
  qaxis(Q, 0, 0, 1, 0, turn);
  A.bend(neck, Q, 0.5);
  const arms = A.over.arms,
    pins = L.filter((m) => m.hand).map((m) => ({ limb: m.k, w: m.on ? 1 : 0.3 }));
  arms.side.forEach((a, i) => arms.fingers(a, i, b, { pins, hang: !spider && hooks(L[i ? 2 : 0]) > 0.5 }, 0));

  // ---- 2 into the world, and on from what was on the screen
  const P = A.S2;
  basis(B, l, f, [-n[0], -n[1], -n[2]]);
  P.r.set(S.r);
  qmul(P.r, 4, B, 0, S.r, 4);
  qrot(V, 0, B, 0, S.p, 0);
  for (let j = 0; j < 3; j++) P.p[j] = at[j] + V[j];
  if (snap) A.blend.stop();
  else if (fresh) A.blend.begin(A.out, A.before, D, s.landing ? 0.14 : 0.2, A.A, P.p, v3(s.v));
  A.key = 'skin';
  let older = null;
  if (fresh && !snap) {
    rig.fk(A.before, A.G);
    older = ends(A, A.G);
  }
  const O = A.before;
  A.before = A.out;
  A.out = O;
  O.copy(P);
  A.blend.apply(O, D);
  for (let j = 0; j < 3; j++) A.A.v[j] = snap ? 0 : clamp((O.p[j] - A.A.p[j]) / D, -14, 14);
  A.A.p.set(O.p);
  const G = A.G;
  if (fresh) {
    rig.fk(A.before, G);
    here(A, K, older, D);
  }
  rig.fk(O, G);
  // head, chest and shoulders are never in the rock, also while he is still turning to it: then the whole body goes out a little
  let deep = 0;
  for (const i of [rig.b.head, rig.b.chest, rig.b.lUpperArm, rig.b.rUpperArm])
    deep = Math.max(deep, 0.1 - solidAt(A, [G.p[i * 3], G.p[i * 3 + 1], G.p[i * 3 + 2]]));
  // a knee that the hip cannot turn out of the rock (a knee never goes round behind him) takes the hips out with it: from the tick before
  for (const k of ['lFoot', 'rFoot']) deep = Math.max(deep, (K.limb[k]?.stuck || 0) * 0.8);
  K.away = snap ? deep : K.away + clamp(deep - K.away, -1.2 * D, (K.t < 0.3 ? 14 : 3) * D);
  if (K.away > 1e-3) {
    for (let j = 0; j < 3; j++) O.p[j] += n[j] * K.away;
    rig.fk(O, G);
  }

  // ---- 3 the limbs
  for (const m of L) {
    if (m.hand) arm(A, K, m, s, l, f, n, snap, D, run);
    else leg(A, K, m, s, l, f, n, snap, D, run);
  }
  rig.fk(O, G);
  if (snap) A.before.copy(O);
  // ---- what the Performer's own steps find when he is off the rock again
  for (const i of [0, 1]) {
    const k = rig.legs[i ? 'r' : 'l'][2];
    A.feet.free(i, G.p.subarray(k * 3, k * 3 + 3), G.q.subarray(k * 4, k * 4 + 4), snap ? 0 : D);
    A.footW[i] = 0;
    A.rise[i] = 0;
  }
  A.base.x = b.pos.y;
  A.base.v = 0;
  A.drop.x = A.drop.v = 0;
  A.grounded = false;
  for (const k of ['lHand', 'rHand']) A.pins[k] = { w: 0, pin: null };
  A.was = { x: b.pos.x, z: b.pos.z, y: b.pos.y, vx: b.vel.x, vz: b.vel.z, vy: b.vel.y, state: b.state };
  return A;
}
// the clip stands a little bent and turned; on rock he is straighter: a share of the way back to the rest pose, trunk only
function straight(A, S, k) {
  for (const i of [A.rig.b.hips, ...A.over.spine, ...A.over.neck]) qlerp(S.r, i * 4, S.r, i * 4, A.rig.restR, i * 4, k);
}
const mid = (G, [a, b]) => [0, 1, 2].map((j) => G.p[b * 3 + j] - G.p[a * 3 + j]); // where a knee or an elbow was, from its hip or shoulder
const ends = (A, G) => {
  const { rig } = A,
    o = {};
  for (const side of ['l', 'r'])
    for (const [k, c, at] of [
      ['Hand', rig.arms[side], rig.palm],
      ['Foot', rig.legs[side], rig.ball],
    ]) {
      const h = c[2];
      qrot(V, 0, G.q, h * 4, at, 0);
      o[side + k] = [G.p[h * 3] + V[0], G.p[h * 3 + 1] + V[1], G.p[h * 3 + 2] + V[2]];
    }
  return o;
};
function here(A, K, old, dt) {
  const { rig, G } = A,
    now = ends(A, G);
  for (const side of ['l', 'r'])
    for (const [k, c] of [
      ['Hand', rig.arms[side]],
      ['Foot', rig.legs[side]],
    ]) {
      const n = side + k,
        p = now[n];
      K.limb[n] = {
        was: p,
        go: old ? p.map((x, j) => clamp((x - old[n][j]) / dt, -12, 12)) : [0, 0, 0],
        off: [0, 1, 2].map(() => ({ x: 0, v: 0 })),
        q: G.q.slice(c[2] * 4, c[2] * 4 + 4),
        fresh: true,
        joint: mid(G, c),
      };
    }
}
// where the end of a limb is to be: the rules' place, and whatever it was away from that when it last jumped, going out
function target(K, m, p, dt, snap) {
  // M.go: how fast it goes. At a leap of the place the end goes on as it went, and comes to the new one like a spring
  const M = (K.limb[m.k] ||= {
      was: [...p],
      go: [0, 0, 0],
      off: [0, 1, 2].map(() => ({ x: 0, v: 0 })),
      q: new Float64Array(4),
    }),
    far = Math.hypot(p[0] - M.was[0], p[1] - M.was[1], p[2] - M.was[2]),
    leap = M.fresh || far > 0.4;
  M.fresh = false;
  if (leap || !M.w) M.w = K.spider && far < 0.5 ? 25 : 17;
  M.away = 0;
  for (let j = 0; j < 3; j++) {
    const o = M.off[j];
    if (snap) {
      o.x = o.v = M.go[j] = 0;
    } else if (leap) {
      o.x += M.was[j] - p[j];
      o.v += M.go[j];
      M.go[j] = 0;
    } else M.go[j] = (p[j] - M.was[j]) / dt;
    M.was[j] = p[j];
    follow(o, 0, M.w, dt);
    p[j] += o.x;
    M.away = Math.max(M.away, Math.abs(o.x));
  }
  return M;
}
const solidAt = (A, p, nOut = null) => {
  let d = 9;
  if (nOut) nOut[0] = nOut[1] = nOut[2] = 0;
  for (const k of A.world?.skins || []) {
    const r = k.project(p[0], p[1], p[2], NR, 0.3);
    if (!r) continue;
    d = Math.min(d, r.d);
    if (nOut) {
      const w = Math.max(0.01, 0.2 - r.d);
      nOut[0] += r.nx * w;
      nOut[1] += r.ny * w;
      nOut[2] += r.nz * w;
    }
  }
  if (nOut) unit(nOut);
  return d;
}; // nOut: the way out of all rock near it
// Two bones to p, and the joint between them along `pole`: it goes round there at the speed of a knee or an elbow, and farther out of the
// rock the nearer it comes to it. M keeps where it was (joint) and how much it is held out (out).
// hip: for a leg, what a hip can do: { lat: his left, front: his belly's way (units), sd: +1 left leg, want, lo, hi: radians }. The knee's turn is measured round the
// line from hip to foot, from where it goes when the hip only bends (u x lat: ahead when he stands) toward his side (+): it stays in
// [lo, hi], and goes round the front, never round his back (tests/climb/knees.mjs measures the same)
function bend(A, chain, p, pole, side, n, clear, max, M, dt, snap, hip = null) {
  const { rig, G, out: O } = A,
    [a, b, c] = chain,
    at = (i) => [G.p[i * 3], G.p[i * 3 + 1], G.p[i * 3 + 2]],
    h = at(a),
    L = rig.restT[b * 3 + 1] + rig.restT[c * 3 + 1],
    near = 1 - Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]) / (0.5 * L);
  if (near > 0 && !hip) p = mix(p, 1, side, 0.42 * L * near * near, n, 0); // a hand goes past its shoulder outside, not through it: there the arm would turn over (a knee is held in the hip's own frame)
  const ds = L * 0.045,
    d0 = Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]),
    k = d0 > L - ds ? (L - ds * Math.exp(-(d0 - L + ds) / ds)) / d0 : 1; // near its end a limb gives out slowly: a knee does not snap straight
  const far =
      reach(rig, O, G, chain, h[0] + (p[0] - h[0]) * k, h[1] + (p[1] - h[1]) * k, h[2] + (p[2] - h[2]) * k, { max }) +
      d0 * (1 - k),
    e = at(c),
    u = unit([e[0] - h[0], e[1] - h[1], e[2] - h[2]]),
    off = (v) => {
      const d = dot(v, u);
      return [v[0] - u[0] * d, v[1] - u[1] * d, v[2] - u[2] * d];
    };
  const go = (dir) => {
    const m = at(b),
      k = off([m[0] - h[0], m[1] - h[1], m[2] - h[2]]);
    if (dot(k, k) < 1e-6) return;
    qaxis(Q, 0, u[0], u[1], u[2], Math.atan2(dot(cross(k, dir), u), dot(k, dir)));
    turnBone(rig, O, G, a, Q);
    refresh(rig, O, G, [b, c]);
  };
  M.out = snap ? 0 : M.out || 0;
  // Z: where the knee goes when the hip only bends (u x lat: ahead when he stands, up when he sits); a leg out to his side has none,
  // there it is his front. X: turned out from Z (an abducted leg's knee turned out looks up)
  const ok = !!hip,
    c0 = ok && Math.hypot(...cross(u, hip.lat)),
    Z = ok && unit(mix(cross(u, hip.lat), 1, off(hip.front), 0.6 * Math.max(0, 1 - c0 / 0.35), n, 0)),
    X = ok && cross(Z, u).map((v) => v * hip.sd),
    turnOf = (v) => Math.atan2(dot(v, X), dot(v, Z)),
    toTurn = (a) => mix(Z, Math.cos(a), X, Math.sin(a), Z, 0),
    within = (a) =>
      a >= hip.lo && a <= hip.hi ? a : Math.abs(wrap(a - hip.hi)) < Math.abs(wrap(a - hip.lo)) ? hip.hi : hip.lo; // past a limit: the nearer one, round his back
  // out of the rock: a knee goes the way out of it (the rock nearest to it: in a chimney the side) as far as a hip allows
  M.rn ||= [...n];
  const esc =
    ok &&
    ((a) => (a >= hip.lo && a <= hip.hi ? a : a < hip.lo && a > hip.lo - 1.1 ? hip.lo : hip.hi))(turnOf(off(M.rn))); // a wall beside him: in; the rock ahead: out
  if (ok) pole = toTurn(hip.want + (esc - hip.want) * Math.min(1, M.out / 2));
  const P = ok ? pole : unit(mix(pole, 1, M.rn, M.out, n, 0)), // an elbow: out of the rock nearest to it
    w = off(P),
    sure = Math.hypot(...w),
    W = sure > 0.02 ? unit([...w]) : null;
  let E = M.joint && !snap ? off(M.joint) : W || off([0, 1, 0]);
  if (dot(E, E) < 0.003) E = W || E;
  E = unit([...E]); // from where it was, the nearest way
  const spin = (by) => {
      const S = cross(u, E),
        co = Math.cos(by),
        si = Math.sin(by);
      E = [0, 1, 2].map((i) => E[i] * co + S[i] * si);
    },
    angle = (to) => Math.atan2(dot(cross(E, to), u), dot(E, to));
  M.rate = snap ? 0 : M.rate || 0;
  const press = Math.min(1, M.out);
  // a knee turns in the frame of the hip, the way a hip can turn it, not the nearest way round his back
  if (W) {
    const an = ok ? within(turnOf(W)) - turnOf(E) : angle(W),
      most = (9 + 12 * press) * dt,
      want = clamp(an * 13 * dt * smooth(sure * 2.2), -most, most);
    M.rate += clamp(want - M.rate, -1.6 * dt, 1.6 * dt) * (1 + 2 * press);
    if (ok) E = toTurn(turnOf(E) + (snap ? an : M.rate));
    else spin(snap ? an : M.rate);
  }
  if (ok) {
    const a = turnOf(E),
      to = within(a);
    if (to !== a) E = toTurn(snap || !hip.soft ? to : a + clamp(wrap(to - a), -0.4, 0.4)); // past what the hip allows: back at once, or at a knee's speed just after he took hold (coming from another pose)
  }
  go(E); // it begins to turn and stops softly
  const d = solidAt(A, at(b), RN);
  if (d < clear + 0.3) for (let j = 0; j < 3; j++) M.rn[j] = RN[j]; // kept for the next tick: the pole turns at a knee's speed anyway
  if (d < clear + 0.05) M.out = Math.min(5, M.out + (clear + 0.05 - d) * 260 * dt);
  else M.out *= Math.exp(-2.5 * dt);
  if (d < 0.03) {
    const o = off(n);
    if (dot(o, o) > 0.01) {
      const most = clamp(0.06 - d, 0, 0.1) * 3.2;
      if (ok) {
        const a = turnOf(E);
        E = toTurn(a + clamp(esc - a, -most, most));
      } else {
        const r = off(M.rn);
        spin(clamp(angle(unit(dot(r, r) > 0.01 ? r : o)), -most, most));
      }
      go(E);
    }
  } // in the rock: out of it, at once but not in one leap (a knee: as far as the hip lets it)
  const m = at(b);
  M.joint = [m[0] - h[0], m[1] - h[1], m[2] - h[2]];
  if (ok) {
    // stuck: a knee in the rock that the hip cannot turn out of it; the hips then come out (climbPose, step 2)
    const d2 = solidAt(A, m);
    M.stuck = snap
      ? 0
      : clamp(
          (M.stuck || 0) + clamp(clear - d2, -0.02, 0.05) * (d2 < clear ? smooth((dot(RN, n) - 0.15) / 0.3) : 0.5),
          0,
          0.25,
        ); // only the rock he faces: the hips come out from it, not from a wall beside him
  }
  return far;
}

function arm(A, K, m, s, l, f, n, snap, dt, run) {
  const { rig, G, out: O } = A,
    side = m.sd > 0 ? 'l' : 'r',
    sd = m.sd,
    chain = rig.arms[side],
    k = chain[2],
    cl = rig.b[side + 'Clavicle'],
    a = chain[0] * 3,
    hn = v3(m.n),
    spider = s.who === 'spider';
  refresh(rig, O, G, [cl, ...chain]);
  const hook = spider ? 0 : hooks(m),
    off = 0.018 + 0.022 * hook,
    p = [m.p.x + hn[0] * off, m.p.y + hn[1] * off, m.p.z + hn[2] * off];
  const M = target(K, m, p, dt, snap);
  // fingers: along the way and a little out (spider); up the rock, or over an edge into it (climber). The palm looks at the rock
  const lip = spider ? 0 : smooth((hn[1] - 0.3) / 0.4),
    air = m.on ? 0 : Math.min(1, m.lift / 0.06) * 0.5,
    fingers = spider
      ? mix(f, 0.9, l, sd * 0.32, n, 0.25 * air)
      : lip > 0
        ? mix(f, 0.5 * (1 - lip), n, -lip, l, sd * 0.08)
        : mix(f, 1, l, -sd * 0.12, n, -0.15 - 0.4 * hook + 0.5 * air),
    palm = mix(hn, -1, n, 0, f, spider ? 0 : -0.2 - 0.25 * air);
  handTurn(q, fingers, palm, sd);
  if (snap || M.q[0] + M.q[1] + M.q[2] + M.q[3] === 0) M.q.set(q);
  else qlerp(M.q, 0, M.q, 0, q, 0, 1 - Math.exp(-(m.on ? 26 : 16) * dt));
  qrot(V, 0, M.q, 0, rig.palm, 0);
  const x = p[0] - V[0],
    y = p[1] - V[1],
    z = p[2] - V[2],
    far = Math.hypot(x - G.p[a], y - G.p[a + 1], z - G.p[a + 2]) - (rig.upperArm + rig.foreArm) * 0.96;
  if (far > 0) {
    aim(rig, O, G, cl, x - G.p[cl * 3], y - G.p[cl * 3 + 1], z - G.p[cl * 3 + 2], clamp(far * 2.4, 0, 0.5));
    refresh(rig, O, G, chain);
  } // the shoulder goes with a far hold
  M.miss = bend(
    A,
    chain,
    [x, y, z],
    spider ? mix(l, sd, n, 0.6 + 0.25 * run, f, -0.3) : mix(l, sd * 0.6, n, 0.5, f, -0.8),
    mix(l, sd, n, 0, n, 0),
    n,
    0.06,
    0.995,
    M,
    dt,
    snap,
  );
  setWorld(rig, O, G, k, M.q);
}

function leg(A, K, m, s, l, f, n, snap, dt, run) {
  const { rig, G, out: O } = A,
    i = m.sd > 0 ? 0 : 1,
    sd = m.sd,
    chain = rig.legs[i ? 'r' : 'l'],
    k = chain[2],
    hn = v3(m.n),
    spider = s.who === 'spider',
    air = m.on ? 0 : Math.min(1, m.lift / 0.05);
  const p = [m.p.x + hn[0] * 0.012, m.p.y + hn[1] * 0.012, m.p.z + hn[2] * 0.012],
    low = -((m.p.x - s.p.x) * f[0] + (m.p.y - s.p.y) * f[1] + (m.p.z - s.p.z) * f[2]),
    tw = spider ? 0 : K.yaw.x,
    open =
      tw * sd < 0
        ? 1 - 1.7 * smooth((Math.abs(tw) - 0.12) / 0.4) * smooth((low - 0.36) / 0.2)
        : s.leap && !m.on
          ? 0.25
          : 1;
  const M = target(K, m, p, dt, snap); // the knee of the hip that is in: turned in and down, if the foot is low enough
  // how far the knee is turned out from ahead (radians, as tests/climb/knees.mjs measures it): a climber's knees go out to the side,
  // the more the higher the foot; the knee of the hip that is in (a drop knee) in and down; a spider's flat out. Never behind him
  const hl = G.p.subarray(rig.legs.l[0] * 3, rig.legs.l[0] * 3 + 3),
    hr = G.p.subarray(rig.legs.r[0] * 3, rig.legs.r[0] * 3 + 3),
    lat = unit([hl[0] - hr[0], hl[1] - hr[1], hl[2] - hr[2]]),
    hp = i ? hr : hl,
    wide = smooth((dot(unit([p[0] - hp[0], p[1] - hp[1], p[2] - hp[2]]), lat) * sd - 0.2) / 0.35), // a foot out to his side (bridging a chimney): the knee ahead and up
    want = spider
      ? 1.45
      : s.leap && !m.on
        ? 0.5
        : lerp(lerp(lerp(1.2, 1.6, smooth((0.75 - low) / 0.5)), -0.8, clamp((1 - open) / 1.7, 0, 1)), 0.8, wide),
    ch = rig.b.chest * 3,
    hb = rig.b.hips * 3,
    hip = {
      lat,
      front: unit(cross(lat, [G.p[ch] - G.p[hb], G.p[ch + 1] - G.p[hb + 1], G.p[ch + 2] - G.p[hb + 2]])),
      sd,
      want,
      lo: -1,
      hi: 1.85,
      soft: K.t < 0.4,
    };
  // the sole: spider: on the ball, the heel up; climber: toes on the edge and into the rock, or the ball pressed flat against it. The toes
  // point the way the knee does, turned toward the rock by as much as an ankle turns (the inside edge of a turned-out foot): never a
  // foot that looks at the rock while its knee looks away (tests/climb/knees.mjs, ankle)
  const flat = spider ? 0 : smooth((hn[1] - 0.3) / 0.4),
    h0 = [G.p[chain[0] * 3], G.p[chain[0] * 3 + 1], G.p[chain[0] * 3 + 2]],
    u = unit([p[0] - h0[0], p[1] - h0[1], p[2] - h0[2]]),
    jut = M.joint && !snap ? sub3(M.joint, u) : null,
    kn = jut && Math.hypot(...jut) > 0.03 && [h0[0] + M.joint[0], h0[1] + M.joint[1], h0[2] + M.joint[2]];
  let toe;
  if (kn) {
    const sh = unit([p[0] - kn[0], p[1] - kn[1], p[2] - kn[2]]),
      k = unit(sub3(unit(jut), sh)),
      w = unit(sub3([-n[0], -n[1], -n[2]], sh)),
      a = Math.atan2(dot(cross(k, w), sh), dot(k, w)),
      by = -clamp(a, -0.5, 0.5),
      c = Math.cos(by),
      si = Math.sin(by),
      ks = cross(sh, k);
    toe = unit(
      mix(
        mix(k, c, ks, si, k, 0),
        1,
        sh,
        spider ? 0.25 + 0.3 * air : -0.4 * smooth((dot(hn, n) - 0.3) / 0.4) + 0.6 * air,
        n,
        0,
      ),
    ); // a climber stands with the heel down, the toes up the rock he faces (not on a wall beside him); the foot points when it lifts
    if (flat > 0) toe = unit(mix(toe, 1 - flat, unit(sub3(toe, hn)), flat, n, 0));
  } else
    toe = unit(
      spider
        ? mix(f, 0.8, l, sd * 0.62, n, -0.5 - 0.2 * run + 0.25 * air)
        : mix(n, -lerp(0.62, 0.95, flat), f, lerp(0.62, 0.05, flat) - 0.2 * air, l, sd * 0.35 * open),
    );
  let sole = spider ? hn : mix(hn, 1, f, 0.9, n, 0);
  const d = dot(sole, toe);
  sole = unit([sole[0] - toe[0] * d, sole[1] - toe[1] * d, sole[2] - toe[2] * d]);
  basis(q, cross(sole, toe), sole, toe);
  qmul(q, 0, q, 0, A.flat[i], 0);
  if (snap || M.q[0] + M.q[1] + M.q[2] + M.q[3] === 0) M.q.set(q);
  else qlerp(M.q, 0, M.q, 0, q, 0, 1 - Math.exp(-(m.on ? 24 : 15) * dt));
  qrot(V, 0, M.q, 0, rig.ball, 0);
  M.miss = bend(
    A,
    chain,
    [p[0] - V[0], p[1] - V[1], p[2] - V[2]],
    spider ? mix(l, sd, n, 0.75, f, 0.35) : mix(l, sd * open, n, 0.45 + 0.3 * (1 - Math.abs(open)), f, 0.3 * open),
    mix(l, sd, n, 0, n, 0),
    n,
    0.08,
    0.9985,
    M,
    dt,
    snap,
    hip,
  );
  setWorld(rig, O, G, k, M.q);
}

// Somebody on rock of whom only the place, the normal and the four holds are known (js/net/pose-code.js, a recorded run): a body to draw → false when there is no rock
const L4 = ['lHand', 'rFoot', 'rHand', 'lFoot'];
export function ghostSkin(b, g, world, dt) {
  const k = g.skin;
  if (!k) return guessed(b, world, dt);
  b.guess = null;
  const vec = (x, y, z) => ({ x, y, z }),
    n = unit([k.n.x, k.n.y, k.n.z]),
    d = k.f.x * n[0] + k.f.y * n[1] + k.f.z * n[2],
    f = unit([k.f.x - n[0] * d, k.f.y - n[1] * d, k.f.z - n[2] * d]),
    l = cross(n, f),
    v = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
  b.skin = {
    who: k.who,
    p: vec(b.pos.x, b.pos.y + k.e, b.pos.z),
    n: vec(...n),
    f: vec(...f),
    l: vec(...l),
    v: b.vel,
    go: v > 0.3 ? vec(b.vel.x / v, b.vel.y / v, b.vel.z / v) : vec(0, 0, 0),
    gait: k.gait,
    up: b.vel.y,
    tired: 0,
    slip: 0,
    leap: null,
    landing: null,
    limbs: k.limbs.map((p, i) => {
      const on = !!((k.on >> i) & 1);
      let m = n;
      for (const s of world?.skins || []) {
        const r = s.project(p.x, p.y, p.z, NR, 0.4);
        if (r) {
          m = [r.nx, r.ny, r.nz];
          break;
        }
      }
      return {
        k: L4[i],
        hand: !(i & 1),
        sd: i === 0 || i === 3 ? 1 : -1,
        p: vec(p.x, p.y, p.z),
        n: vec(...m),
        on,
        lift: on ? 0 : 0.05,
        hold: 0.5,
        kind: 'rock',
      };
    }),
  };
  return true;
}
// only a place and a speed: the rock that is there now, and hands and feet that go as the rules would have them
function guessed(b, world, dt) {
  const G = b.guess,
    at = new THREE.Vector3(b.pos.x, b.pos.y + 0.95, b.pos.z),
    r = world?.skins?.length ? nearRock(world, at.x, at.y, at.z, NR, 1.3) : null;
  if (!r) {
    b.skin = b.guess = null;
    return false;
  }
  const v = new THREE.Vector3(b.vel.x, b.vel.y, b.vel.z),
    sp = v.length(),
    n = new THREE.Vector3(r.nx, r.ny, r.nz);
  const s =
    G ||
    (b.guess = {
      who: 'foot',
      n: n.clone(),
      f: new THREE.Vector3(0, 1, 0),
      l: new THREE.Vector3(),
      q: new THREE.Vector3(),
      nd: n.clone(),
      go: new THREE.Vector3(),
      up: 0,
      tired: 0,
      slip: 0,
      leap: null,
      landing: null,
      gait: 0,
      still: 0,
      d: r.d,
    });
  if (sp > 1.6) s.who = 'spider';
  s.p = at;
  s.v = v;
  s.q.set(r.x, r.y, r.z);
  s.d = Math.max(0.05, r.d);
  s.nd.copy(n);
  s.n.lerp(n, 1 - Math.exp(-10 * dt)).normalize();
  const f = s.who === 'spider' && sp > 0.8 ? v.clone() : new THREE.Vector3(0, 1, 0);
  f.addScaledVector(s.n, -f.dot(s.n));
  if (f.length() > 0.2) s.f.lerp(f.normalize(), 1 - Math.exp(-6 * dt));
  s.f.addScaledVector(s.n, -s.f.dot(s.n)).normalize();
  s.l.crossVectors(s.n, s.f);
  if (sp > 0.2) s.go.copy(v).multiplyScalar(1 / sp);
  else s.go.set(0, 0, 0);
  s.up = v.y;
  s.still = sp < 0.2 ? s.still + dt : 0;
  if (!G) startLimbs(world, s);
  (s.who === 'spider' ? spiderLimbs : climberLimbs)(world, s, sp, dt || 1 / 60);
  b.skin = s;
  return true;
}
