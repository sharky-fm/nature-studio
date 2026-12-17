// The moves that use the things around the body: jump, vault, mantle, kick-off, climbing a trunk, the rope swing.
// Functions over the rules object of js/move/rules.js (R = { body, world, flow, out, gf, simT, ... }) and its intent w.
// A profile with an `acts` group (human, arcade, dials) gives the times, the speeds kept and the paths; legacy keeps the
// old numbers written here.
// No DOM, no meshes. GAME ANIMATION, not physics, except the rope swing, which is Swing Lab's 2-D simulation.
import * as THREE from 'three';
import * as TH from '../th-model.js';
import { SwingSim } from '../sim.js';
import { pumpAssist } from '../pump.js';
import { jump, spline, along } from './athlete.js';
import { surfaceOf } from './events.js';
import { G0, SIM_DT, FOOTED, clamp, hsp, wishDir } from './common.js';
import { bole, isLow } from './world.js';
import { CLASSIC } from '../ui/flags.js';
const Zip = CLASSIC.value ? null : await import('./zip.js'); // zip lines: ?classic=1 has none, and does not load it

const SUP = { y: 0, surf: null },
  NEAR = {},
  BOLE = {},
  wide = (c, n) => (c.vary ? n.r : c.R); // how far a thing reaches from its middle, here (a limb gets thinner)

// ---------------------------------------------------------------- which way he is going (the profiles of athlete.js)
const off = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)),
  yawOf = (d) => Math.atan2(d.x, d.z),
  onward = (b, dir) => b.vel.x * dir.x + b.vel.z * dir.z;
// A move takes the body along dir with the speed it has that way. So he has to be going there already, and facing it more or less; what
// is behind him comes after he has stopped and turned (b.turnFor, js/move/athlete.js)
export const squareTo = (b, dir, sp = hsp(b.vel)) =>
  (sp < 1.2 || onward(b, dir) > 0.64 * sp) && Math.abs(off(yawOf(dir), b.yaw)) < 1.1;
// Is there a thing that way he could mean, near enough to come back to?
export function meant(R, dir) {
  const b = R.body,
    sp = hsp(b.vel),
    far = 1.4 + (sp * sp) / 12,
    pr = R.world.probeObs(b.pos, dir, far, b.surf?.c);
  if (pr && pr.c.kind !== 'branch' && !pr.c.low && pr.c.topMax - b.pos.y > R.T.move.stepUp) return true;
  for (let k = 0; k < far; k += 0.5)
    if (R.world.findLedge(AT.copy(b.pos).addScaledVector(dir, k), dir, R.T.acts.runUpMax, R.T.move.mantleMax))
      return true;
  return false;
}
// The speed across the way of a move is not gone in one tick: it dies away over the move. A.lx, A.lz (m/s); how far aside that puts him at u
const drift = (A, u, p) => {
  if (A.lx !== undefined) {
    const k = (A.T0 ?? A.T) * u * (1 - u) * (1 - u);
    p.x += A.lx * k;
    p.z += A.lz * k;
  }
  if (A.ox) {
    const k = 1 - ease(u * 2.5);
    p.x += A.ox * k;
    p.z += A.oz * k;
  }
  return p;
}; // ox, oz: the way does not begin quite where he is (the middle of a limb beside his line): he comes onto it
function across(b, A, dir) {
  b.against = 0;
  b.turnFor = null;
  const v = onward(b, dir);
  A.lx = b.vel.x - dir.x * v;
  A.lz = b.vel.z - dir.z * v;
  A.yaw = yawOf(dir);
  return A;
}
// he turns to it at the speed of a body, also while the move has begun
const face = (R, yaw, dt) => {
  const b = R.body,
    d = off(yaw, b.yaw),
    q = R.T.ground.turnMax * 1.25 * dt;
  b.yaw = Math.abs(d) <= q ? yaw : b.yaw + Math.sign(d) * q;
};

// ---------------------------------------------------------------- from the ground: jump, or the move that fits better
export function groundJump(R, dir) {
  const b = R.body,
    sp = hsp(b.vel),
    MOVE = R.T.move;
  if (sp > 1.2 && tryVault(R, dir, 0.45 + 0.15 * sp)) return;
  if (tryMantle(R, dir, 0.9, MOVE.mantleMax)) return; // a ledge too high to hop onto: pull straight up
  const run = sp > R.T.jump.runFrom;
  b.vel.y = run ? MOVE.jumpRunV : MOVE.jumpV;
  R.toAir();
  b.jumpFrom = b.pos.y;
  b.fromJump = true;
  b.coyote = 0;
  b.squat = 0;
  R.emit('jump', { vy: b.vel.y, speed: sp, run });
  R.out.stat('jumps');
}
// the highest a round thing gets where the body would cross it
function topOver(c, pos, dir, k) {
  if (c.kind === 'log') {
    const n = c.near(pos.x + dir.x * (k + c.R), pos.z + dir.z * (k + c.R), NEAR);
    return n.y0 + wide(c, n);
  }
  if (c.kind === 'boulder' && c.h) {
    const m = Math.max(0, Math.abs((c.cx - pos.x) * dir.z - (c.cz - pos.z) * dir.x) - 0.26) / c.R;
    if (m < 1) return c.g0 + c.h * Math.sqrt(1 - m * m);
  } // past the middle of a round rock it is lower; as wide as he is
  return c.topMax;
}
// over the first obstacle within reach along dir, if it is low and short enough
export function tryVault(R, dir, reach, early = false) {
  if (R.T.acts) return vaultOver(R, dir, reach, early);
  const b = R.body,
    MOVE = R.T.move,
    pr = R.world.probeObs(b.pos, dir, reach, b.surf?.c);
  if (!(pr && pr.c.vaultable && pr.up > 0.2 && pr.up <= MOVE.vaultMax)) return false;
  const c = pr.c;
  let exitK = null;
  for (let k = pr.k; k <= pr.k + 3; k += 0.08) {
    const n = c.near(b.pos.x + dir.x * k, b.pos.z + dir.z * k);
    if (n.d >= c.R + MOVE.bodyR + 0.05) {
      exitK = k;
      break;
    }
  }
  if (exitK == null || exitK - pr.k > 2.6) return false; // too long to cross (e.g. a log you run along): no vault
  const to = b.pos.clone().addScaledVector(dir, exitK + 0.35),
    sup = R.world.support(to.x, to.z, b.pos.y + pr.up + 0.2, b.pos.y + MOVE.obsStep);
  to.y = sup.y;
  const sp = hsp(b.vel),
    dist = Math.hypot(to.x - b.pos.x, to.z - b.pos.z),
    T = clamp(dist / Math.max(sp, 2.8), 0.3, 0.65);
  const vOut = dir.clone().multiplyScalar(clamp(Math.max(sp * 1.04, 3.0), 0, MOVE.maxSp));
  b.act = {
    t: 0,
    T,
    from: b.pos.clone(),
    to,
    top: b.pos.y + pr.up,
    vOut,
    hand: b.pos
      .clone()
      .addScaledVector(dir, pr.k + 0.1)
      .setY(b.pos.y + pr.up),
  };
  b.state = 'vault';
  b.yaw = Math.atan2(dir.x, dir.z);
  b.surf = null;
  R.emit('vault', { hand: b.act.hand.clone(), up: pr.up, speed: sp, T, obstacle: c.kind });
  R.move('vault');
  return true;
}
// ---- over things, for the profiles of athlete.js
const AT = new THREE.Vector3(),
  HIP = 0.92; // HIP: the hips over the feet's path while he runs; b.pos is that path, so over a thing it goes lower than his tucked feet
// the thing as he meets it: how deep it is the way he goes, how far off square a log lies, on which side of him more of it is (+ = to his left)
function lookAt(R, dir, pr) {
  const b = R.body,
    c = pr.c,
    from = pr.k - 0.15;
  let a = null,
    z = 0;
  for (let k = Math.max(0, from); k < from + 3.4; k += 0.06) {
    const n = c.near(b.pos.x + dir.x * k, b.pos.z + dir.z * k, NEAR),
      in_ = n.d < wide(c, n);
    if (in_) {
      a ??= k;
      z = k;
    } else if (a !== null) break;
  }
  pr.in = a ?? pr.k;
  pr.deep = a === null ? 0.3 : z - a + 0.06;
  pr.mid = pr.in + pr.deep / 2;
  const lx = dir.z,
    lz = -dir.x; // l: to his left
  if (c.kind === 'log') {
    const along = c.dx * dir.x + c.dz * dir.z,
      n = c.near(b.pos.x, b.pos.z, NEAR);
    pr.ang = Math.asin(Math.min(1, Math.abs(along))) * 57.3;
    pr.side = -(n.nx * lx + n.nz * lz);
    if (n.u <= 0 || n.u >= 1) pr.ang = 0;
  } else {
    pr.ang = 0;
    pr.side = ((c.cx - b.pos.x) * lx + (c.cz - b.pos.z) * lz) / Math.max(0.3, c.R);
  }
  return pr;
}
const within = (x, [a, b]) => x >= a && x <= b;
export function chooseVault(R, pr, sp) {
  for (const [how, V] of Object.entries(R.T.acts.vaults))
    if (within(pr.up, V.up) && within(sp, V.sp) && within(pr.ang, V.ang) && within(pr.deep, V.deep)) return { how, V };
  return null;
}
// the foot he has to jump off for it: 'l', 'r', or null when either will do
export const footFor = (V, pr) =>
  V.foot === 'outer'
    ? pr.side > 0
      ? 'r'
      : 'l'
    : V.foot === 'near' && Math.abs(pr.side) > 0.3
      ? pr.side > 0
        ? 'l'
        : 'r'
      : null;
// Is there a way over? Past the thing there must be a place to land and nothing on the way to it: no
// trunk, no branch, no other rock. Something low right behind it is taken in the same leap. → { to, arc, at, drop } (the leap: its height, where its top is, ground far below behind) or null
function wayOver(R, dir, pr, V) {
  const b = R.body,
    W = R.world,
    M = R.T.move,
    C = R.T.acts,
    things = [pr.c],
    from = b.pos,
    at = (k) => AT.set(from.x + dir.x * k, from.y, from.z + dir.z * k),
    other = (c) => !things.includes(c);
  const off = (k) => {
    for (const c of things) {
      const p = at(k);
      const n = c.near(p.x, p.z, NEAR);
      if (n.d < wide(c, n) + M.bodyR + 0.05) return false;
    }
    return true;
  };
  for (let k = pr.k; k <= pr.k + Math.max(2.6, pr.deep + 1.2); k += 0.08) {
    if (!off(k)) continue;
    let next = null;
    for (const on of [0.35, 0.2, 0.06]) {
      const p = at(k + on),
        sup = W.support(p.x, p.z, from.y + pr.up + 0.2, from.y + M.obsStep, SUP);
      let drop = 0;
      p.y = sup.y;
      if (p.y < from.y - C.vaultDrop) {
        drop = from.y - p.y;
        p.y = from.y + pr.up + V.over - HIP - 0.12;
      }
      const hit = W.trunkAt(p) || W.overlapsAt(p, M.bodyH, other);
      if (hit) {
        if (hit.kind && !isLow(hit)) next = hit;
        continue;
      }
      const to = p.clone(),
        way = clearWay(R, to, pr, things, V, dir);
      if (way) return { to, drop, ...way };
    }
    if (!next || things.length > 2) return null; // a trunk, a branch, or no way through
    const up = topOver(next, at(0), dir, k) - from.y;
    if (!next.vaultable || up > M.vaultMax) return null;
    things.push(next);
    pr.up = Math.max(pr.up, up);
    pr.deep = k - pr.in + 0.5;
  }
  return null;
}
// The leap: u runs 0..1 over the way; up to its top at u = at, down again after it. No higher than the hips need, no flatter than a body can fly
export const leapY = (u, arc, at) => {
  const x = u < at ? (at - u) / at : (u - at) / (1 - at);
  return arc * (1 - x * x);
};
export function vaultPath(A, u, p) {
  // the place of the body at u; it comes in and goes out at its real speeds. (A recorded run has no more than where it began and ended)
  const k = A.k ?? 1,
    s = k * u + (1 - k) * u * u;
  p.x = A.from.x + (A.to.x - A.from.x) * s;
  p.z = A.from.z + (A.to.z - A.from.z) * s;
  p.y = A.from.y + (A.to.y - A.from.y) * u + leapY(u, A.arc ?? 0.3, A.at ?? 0.5);
  return drift(A, u, p);
}
export const hipsUnder = (A, u) => (A.hip === undefined ? 0 : leapY(u, A.hip - A.arc, A.at)); // how much lower than b.pos + the height of a runner's hips they really go
function clearWay(R, to, pr, things, V, dir) {
  const b = R.body,
    W = R.world,
    M = R.T.move,
    rise = to.y - b.pos.y,
    dist = Math.hypot(to.x - b.pos.x, to.z - b.pos.z),
    at = clamp(pr.mid / dist, 0.36, 0.62),
    T = dist / Math.max(2.4, onward(b, dir));
  const hip = Math.max(
    0.06,
    pr.up + V.over - HIP - rise * at,
    Math.min(0.34, ((G0 * T * T) / 8) * (V.hand ? 0.4 : 0.7)),
  );
  let arc = hip; // hip: the way of the hips, no higher than they need; arc: that of b.pos, his tucked feet: never deep in a thing
  for (let u = 0.1; u < 0.95; u += 0.05) {
    const x = b.pos.x + (to.x - b.pos.x) * u,
      z = b.pos.z + (to.z - b.pos.z) * u;
    for (const c of things) {
      const n = c.near(x, z, NEAR),
        s = n.d < wide(c, n) && c.span(n.d, n);
      if (s) arc = Math.max(arc, (s[1] - 0.22 - b.pos.y - rise * u) / Math.max(0.2, leapY(u, 1, at)));
    }
  }
  if (arc > pr.up + 0.6) return null;
  for (let u = 0.08; u < 1; u += 0.08) {
    AT.set(b.pos.x + (to.x - b.pos.x) * u, b.pos.y + rise * u + leapY(u, arc, at), b.pos.z + (to.z - b.pos.z) * u);
    if (W.trunkAt(AT) || W.overlapsAt(AT, M.bodyH - 0.35, (c) => !things.includes(c))) return null;
  } // tucked: not as tall as he stands
  return { arc, at, hip: hip + (things.length > 1 ? Math.max(0, arc - pr.up) : 0) };
}
// which foot is on the ground, or about to be
const footDown = (b) => {
  const ph = b.ph / (2 * Math.PI),
    at = ph - Math.floor(ph);
  return at > 0.8 || at < 0.32 ? 'l' : 'r';
};
// far: look this much farther than where he has to leave the ground (Jump was pressed: he may go early)
function vaultOver(R, dir, reach, early) {
  const b = R.body,
    M = R.T.move,
    C = R.T.acts,
    sp = onward(b, dir);
  if (!squareTo(b, dir)) return false;
  const pr = R.world.probeObs(b.pos, dir, reach, b.surf?.c);
  if (!pr) return false;
  pr.up = topOver(pr.c, b.pos, dir, pr.k) - b.pos.y;
  if (!pr.c.vaultable || pr.up <= M.stepUp || pr.up > M.vaultMax) return false; // the top itself, not the edge that is met first; what is lower is stepped over
  lookAt(R, dir, pr);
  const pick = chooseVault(R, pr, sp);
  if (!pick) return false;
  const { V } = pick;
  if (!early && pr.k > V.look[0] + V.look[1] * sp) return false;
  const D = C.styles?.divekong,
    dive = early && D && pick.how === 'kong' && sp > D.sp && pr.k > V.look[0] + V.look[1] * sp + D.far; // Jump from well before it: a dive kong
  if (early === 'dive' && !dive) return false;
  const way = wayOver(R, dir, pr, dive ? D : V);
  if (!way || (way.drop > C.vaultDrop * 3 && !early)) return false;
  return vaultBy(R, dir, pr, way, dive ? { how: 'divekong', V: D } : chooseVault(R, pr, sp) || pick);
}
// Jump pressed at a sprint, well before something kong-high: he dives at it, hands far out, and is over it in one long flight → true
export function tryDiveKong(R, dir) {
  const D = R.T.acts?.styles?.divekong;
  if (!D || onward(R.body, dir) < D.sp) return false;
  return vaultOver(R, dir, 0.6 + D.reach * onward(R.body, dir), 'dive');
}
// The body comes in with its speed, loses the share the move costs, and lands running
function vaultBy(R, dir, pr, way, { how, V }) {
  const b = R.body,
    M = R.T.move,
    C = R.T.acts,
    { to, arc, at, hip } = way,
    sp = onward(b, dir),
    v0 = Math.max(sp, 1.6),
    v1 = Math.min(M.maxSp, v0 * (C.vaultKeepAll ? 1 : V.keep));
  const dist = Math.hypot(to.x - b.pos.x, to.z - b.pos.z),
    T = Math.max(
      clamp((2 * dist) / (v0 + v1), C.vaultMinT, 1.1),
      (2 * arc) / (Math.min(at, 1 - at) * Math.sqrt(Math.max(45, 138 - v0 * v0))),
    ),
    top = b.pos.y + pr.up,
    foot = footDown(b),
    need = footFor(V, pr),
    side = V.foot === 'outer' ? (pr.side > 0 ? 'l' : 'r') : need || foot;
  if ((4 * arc + b.pos.y - to.y) / T > 15) return false; // far down behind it: that is no vault, he would be shot to the ground
  b.act = {
    t: 0,
    T,
    how,
    from: b.pos.clone(),
    to,
    top,
    up: pr.up,
    v0,
    k: (2 * v0) / (v0 + v1),
    arc,
    at,
    hip,
    vOut: dir.clone().multiplyScalar(v1),
    hand: b.pos
      .clone()
      .addScaledVector(dir, pr.k + 0.1)
      .setY(top),
    foot: V.foot === 'outer' ? (side === 'l' ? 'r' : 'l') : side,
    side,
    share: V.hand,
  };
  b.act.lands = V.land === 'same' ? b.act.foot : b.act.foot === 'l' ? 'r' : 'l';
  if (way.drop) {
    b.act.drop = true;
    b.act.vOut.y = ((-8 * arc * (1 - at)) / T) * 0.5;
  }
  across(b, b.act, dir);
  b.state = 'vault';
  b.surf = null;
  b.absorb = b.plant = b.prep = null;
  b.squat = 0;
  R.emit('vault', { hand: b.act.hand.clone(), up: pr.up, speed: sp, out: v1, T, obstacle: pr.c.kind, how });
  if (V.family) R.move(V.family, how);
  else R.move('vault', how);
  return true;
}
// ---------------------------------------------------------------- the moves one asks for (2026-12-17): Grab running at a thing
// Grab while running at something low: over it with a turn (a palm spin over a log, a reverse vault over a rock or a stump, a wall spin
// over a wall), or, at a low bar or branch with room under it, feet first through under it (an underbar). Asked from up to 4 m before:
// b.spinAsk keeps it until he is near enough (js/move/athlete.js asks trySpin every step). The kinds and their numbers: R.T.acts.styles
const SPIN_UP = [0.45, 1.2], // the top over his feet, m
  BAR = [0.8, 1.5]; // the underside of a bar or branch he goes under, over his feet, m
const canBar = (pr) => pr.c.kind === 'branch' && !pr.c.lid && !pr.c.limb && pr.lo > BAR[0] && pr.lo < BAR[1];
function spinnable(R, pr, dir) {
  if (canBar(pr)) return true;
  if (!pr.c.vaultable) return false;
  const up = topOver(pr.c, R.body.pos, dir, pr.k) - R.body.pos.y;
  return up >= SPIN_UP[0] && up <= SPIN_UP[1];
}
// Grab was pressed on the ground: is there such a thing ahead? → true when it was taken (now, or later by trySpin)
export function askSpin(R, dir) {
  const b = R.body,
    sp = onward(b, dir);
  if (!R.T.acts?.styles || sp < 2.2 || !squareTo(b, dir)) return false;
  const pr = R.world.probeObs(b.pos, dir, 4, b.surf?.c);
  if (!pr || !spinnable(R, pr, dir)) return false;
  if (trySpin(R, dir)) return true;
  b.spinAsk = { t: 0 };
  return true;
}
// near enough now? Then over (or under) it → true
export function trySpin(R, dir) {
  const b = R.body,
    C = R.T.acts,
    S = C.styles,
    sp = onward(b, dir);
  if (!S || sp < 1.8 || !squareTo(b, dir)) return false;
  const pr = R.world.probeObs(b.pos, dir, 0.55 + 0.2 * sp, b.surf?.c);
  if (!pr) return false;
  if (canBar(pr)) return underbar(R, dir, pr, S.underbar);
  if (!spinnable(R, pr, dir)) return false;
  pr.up = topOver(pr.c, b.pos, dir, pr.k) - b.pos.y;
  lookAt(R, dir, pr);
  if (pr.deep > 1.4) return false;
  const how =
      pr.c.kind === 'block' ? (pr.deep > 0.75 ? 'reverse' : 'wallspin') : pr.c.kind === 'log' ? 'palm' : 'reverse',
    V = S[how],
    way = wayOver(R, dir, pr, V);
  if (!way || way.drop > C.vaultDrop * 3) return false;
  return vaultBy(R, dir, pr, way, { how, V });
}
// Feet first under a bar: both hands take it and pull him through, lying back; he lands running on the other side
function underbar(R, dir, pr, V) {
  const b = R.body,
    W = R.world,
    M = R.T.move,
    c = pr.c;
  let k = pr.k;
  while (k < pr.k + 2.5) {
    const n = c.near(b.pos.x + dir.x * k, b.pos.z + dir.z * k, NEAR);
    if (n.d > wide(c, n) + M.bodyR + 0.1) break;
    k += 0.05;
  }
  const to = b.pos.clone().addScaledVector(dir, k + 0.55),
    sup = W.support(to.x, to.z, b.pos.y + 0.5, b.pos.y + M.obsStep, SUP);
  if (Math.abs(sup.y - b.pos.y) > 0.5) return false;
  to.y = sup.y;
  if (W.trunkAt(to) || W.overlapsAt(to, M.bodyH, (o) => o !== c && !isLow(o))) return false;
  const sp = onward(b, dir),
    v0 = Math.max(sp, 2.4),
    v1 = Math.min(M.maxSp, v0 * V.keep),
    dist = Math.hypot(to.x - b.pos.x, to.z - b.pos.z),
    T = clamp((2 * dist) / (v0 + v1), 0.55, 0.95),
    foot = footDown(b),
    bar = b.pos.y + pr.up - (c.r ?? 0.09);
  b.act = {
    t: 0,
    T,
    how: 'underbar',
    from: b.pos.clone(),
    to,
    top: bar,
    up: pr.up,
    v0,
    k: (2 * v0) / (v0 + v1),
    arc: V.arc,
    at: 0.5,
    hip: V.arc - 0.25, // lying back, the hips under the bar (js/anim/performer.js hipsUnder)
    vOut: dir.clone().multiplyScalar(v1),
    hand: b.pos
      .clone()
      .addScaledVector(dir, pr.k + 0.05)
      .setY(bar),
    foot,
    side: foot,
    share: 0,
    lands: foot === 'l' ? 'r' : 'l',
  };
  across(b, b.act, dir);
  b.state = 'vault';
  b.surf = null;
  b.absorb = b.plant = b.prep = null;
  b.squat = 0;
  R.emit('vault', { hand: b.act.hand.clone(), up: pr.up, speed: sp, out: v1, T, obstacle: c.kind, how: 'underbar' });
  R.move('underbar', 'underbar');
  return true;
}
// In the air, with the hands up, at the face of a wall whose top is out of reach of the feet but not of the hands: the hands catch the
// top and the feet go on the face (a cat leap). He hangs there: Jump climbs up, the stick away and Jump kicks off, C lets go.
// Only walls (kind 'block'): a rock or a log is climbed or vaulted as before. → true when he caught it
export function catLeap(R, w) {
  const b = R.body,
    sp = hsp(b.vel);
  if (!R.T.acts || sp < 0.8 || b.vel.y > 2.5 || b.push) return false;
  const dir = w.mag > 0.3 ? AT2.copy(w.v).setY(0).normalize() : AT2.set(b.vel.x / sp, 0, b.vel.z / sp);
  if (b.vel.x * dir.x + b.vel.z * dir.z < 0.6) return false;
  const L = R.world.findLedge(b.pos, dir, 1.15, R.T.air.reach + 0.1, 0.55);
  if (!L || L.surf?.c?.kind !== 'block') return false;
  if (!hangOn(R, dir, { x: L.q.x - dir.x * 0.3, y: L.q.y, z: L.q.z - dir.z * 0.3, surf: L.surf })) return false;
  R.move('catleap', 'catleap');
  return true;
}
const AT2 = new THREE.Vector3();
// Where the next way over begins, seen from a few strides before it → { d (m until he leaves the ground), foot } or null. js/move/athlete.js fits his steps to it
export function vaultAhead(R, dir, sp, far) {
  const b = R.body,
    M = R.T.move;
  let near = false;
  for (const c of R.world.obs) {
    const dx = c.cx - b.pos.x,
      dz = c.cz - b.pos.z,
      r = c.far + far + 1;
    if (c.vaultable && dx * dx + dz * dz < r * r) {
      near = true;
      break;
    }
  }
  if (!near) return null;
  const pr = R.world.probeObs(b.pos, dir, far + 1.6, b.surf?.c);
  if (!pr || !pr.c.vaultable) return null;
  pr.up = topOver(pr.c, b.pos, dir, pr.k) - b.pos.y;
  if (pr.up <= M.stepUp || pr.up > M.vaultMax) return null;
  lookAt(R, dir, pr);
  const p = chooseVault(R, pr, sp);
  return p && { d: pr.k - p.V.look[0] - p.V.look[1] * sp, foot: footFor(p.V, pr) };
}
// up onto a ledge ahead whose top is between minUp and maxUp above the feet
export function tryMantle(R, dir, minUp, maxUp, reach, found = typeof reach === 'object' ? reach : null) {
  // reach: how far, or the ledge that was found already
  const b = R.body,
    L = found || R.world.findLedge(b.pos, dir, minUp, maxUp, reach);
  if (!L) return false;
  if (R.T.acts)
    return !squareTo(b, dir, b.state === 'air' ? 0 : undefined) ||
      (b.state === 'air' && onward(b, dir) < -0.8) ||
      R.world.trunkAt(L.q) ||
      R.world.overlapsAt(L.q, R.T.move.crawlH, (c) => c !== L.surf?.c)
      ? false
      : mantleBy(R, dir, L); // not going there, or no room up there
  const T = clamp(0.28 + 0.22 * L.up, 0.3, 0.75),
    sp = hsp(b.vel);
  b.act = {
    t: 0,
    T,
    from: b.pos.clone(),
    to: L.q.clone(),
    vOut: dir.clone().multiplyScalar(Math.min(sp * 0.6 + 0.6, 2.4)),
    surf: L.surf,
    low: L.up < 0.8,
  };
  b.state = 'mantle';
  b.yaw = Math.atan2(dir.x, dir.z);
  b.vel.set(0, 0, 0);
  R.emit('grab', { what: 'ledge', up: L.up, T, to: b.act.to.clone(), low: b.act.low });
  if (L.up >= 0.8) R.move('mantle');
  else R.out.stat('stepUps');
  if (L.surf?.compId) R.out.use(L.surf.compId);
  return true;
}
// Up onto things for the profiles of athlete.js. Low: a foot or a hand on it and on, without stopping. Hip to chest high: one
// press. Higher: hang, pull, press, stand, which takes its time (b.act.how 'on' | 'press' | 'climbup').
// entry: how he gets to the edge: 'stand' (a spring off both feet), 'run' (a foot on the wall first), 'air' (caught in flight), 'hung' (he hangs there already)
export function mantleBy(R, dir, L, stat = true, hung = false) {
  // L: as World.findLedge answers; thin: a limb, hands and feet go on the middle of it
  if (!hung && L.up >= 0.8 && L.surf?.c?.kind === 'boulder') return slabBy(R, dir, L);
  if (L.limb && (L.r ?? 1) < 0.25) L.thin = true;
  const go = dir;
  if (!hung && !L.thin && L.up >= R.T.acts.runUpMax && L.surf?.c?.kind === 'log') dir = squareOn(R, dir, L) || dir;
  else if (!hung && L.up >= R.T.acts.runUpMax && L.surf?.c?.kind === 'block') dir = squareToWall(R, dir, L) || dir;
  const b = R.body,
    C = R.T.acts,
    sp = Math.max(0, b.vel.x * dir.x + b.vel.z * dir.z),
    up = L.up,
    how = up < C.runUpMax ? 'on' : up < C.climbUp ? 'press' : 'climbup',
    air = b.state === 'air' || hung,
    entry = hung ? 'hung' : b.state === 'air' ? 'air' : sp > C.wallFrom ? 'run' : 'stand';
  let T =
    how === 'on'
      ? C.stepOnT + C.stepOnPer * Math.max(0, up)
      : how === 'press'
        ? C.pressT + C.pressPer * (up - 0.8)
        : Math.min(C.climbUpMax, C.climbUpT + C.climbUpPer * (up - C.climbUp));
  const keep = how === 'on' ? C.stepOnKeep : how === 'press' ? C.pressKeep : 0,
    v1 =
      how === 'climbup' ? (entry === 'run' ? Math.max(C.outV, sp * C.wallKeep) : C.outV) : Math.max(C.outV, sp * keep),
    dist = Math.hypot(L.q.x - b.pos.x, L.q.z - b.pos.z);
  if (how === 'on' && sp > 2) T = clamp((2 * dist) / (sp + v1), C.stepOnT, T);
  else if (how !== 'on') T *= entry === 'run' ? C.wallT : entry === 'air' ? 0.88 : L.kip ? C.kipT : hung ? C.hungT : 1;
  const A = {
    t: 0,
    T,
    how,
    from: b.pos.clone(),
    to: L.q.clone(),
    vOut: dir.clone().multiplyScalar(v1),
    surf: L.surf,
    low: up < 0.8,
    up,
    v0: sp,
    air,
    hung,
    entry,
    hand: L.q.clone().addScaledVector(dir, L.thin ? 0 : -0.3),
    foot: footDown(b),
  };
  if (go !== dir) A.vOut.copy(go).multiplyScalar(v1);
  if (L.thin) {
    A.thin = true;
    A.vOut.multiplyScalar(0.01);
  }
  if (how === 'on') A.lands = A.foot;
  else wayUp(A, L.thin ? dist + 0.3 : dist, sp);
  across(b, A, dir);
  if (how !== 'on') {
    const q = upPath(A, 0, { x: 0, y: 0, z: 0 }),
      x = b.pos.x - q.x,
      z = b.pos.z - q.z;
    if (Math.hypot(x, z) > 0.01) {
      A.ox = x;
      A.oz = z;
    }
  }
  if (R.world.real && !freeUp(R, A)) return false;
  b.act = A;
  b.state = 'mantle';
  b.vel.set(0, 0, 0);
  b.absorb = b.plant = b.prep = b.climb = b.wall = b.stick = null;
  b.squat = 0;
  b.fromJump = false;
  b.both = false;
  R.emit('grab', { what: 'ledge', up, T, to: b.act.to.clone(), low: b.act.low, how });
  if (stat) {
    if (up >= 0.8)
      R.move('mantle', A.entry === 'run' && up >= 1.6 ? 'wallup' : null); // feet up the face of a wall from a run: a wall run up
    else R.out.stat('stepUps');
  }
  if (L.surf?.compId) R.out.use(L.surf.compId);
  return true;
}
// Up onto the side of a log he goes square to it, whatever way he came along it; on top he turns to where he wants. → the way, and L.q moved there, or null
function squareOn(R, dir, L) {
  const b = R.body,
    W = R.world,
    c = L.surf.c,
    n = c.near(b.pos.x, b.pos.z, NEAR);
  if (n.d < 0.15 || c.vary) return null;
  const d = new THREE.Vector3(-n.nx, 0, -n.nz),
    y = n.y0 + wide(c, n),
    q = new THREE.Vector3(n.qx, y, n.qz);
  if (
    d.x * dir.x + d.z * dir.z > 0.97 ||
    Math.abs(y - b.pos.y - L.up) > 0.4 ||
    W.trunkAt(q) ||
    W.overlapsAt(q, R.T.move.crawlH, (o) => o !== c)
  )
    return null;
  L.q = q;
  L.up = y - b.pos.y;
  return d;
}
// Up a wall (a block) he goes square to its face, whatever slant he came at it from: the hands on its edge straight in front of him
function squareToWall(R, dir, L) {
  const b = R.body,
    c = L.surf.c,
    n = c.near(b.pos.x, b.pos.z, NEAR),
    out = n.d - c.R;
  if (out < 0.05) return null;
  const d = new THREE.Vector3(-n.nx, 0, -n.nz);
  if (d.x * dir.x + d.z * dir.z > 0.985 || d.x * dir.x + d.z * dir.z < 0.5) return null;
  const q = new THREE.Vector3(b.pos.x + d.x * (out + 0.3), c.topMax, b.pos.z + d.z * (out + 0.3));
  if (R.world.trunkAt(q) || R.world.overlapsAt(q, R.T.move.crawlH, (o) => o !== c)) return null;
  L.q = q;
  L.up = q.y - b.pos.y;
  return d;
}
// A round rock has no edge: up it on hands and toes, straight toward its crown, until it is flat enough to stand on (b.act.how 'slab')
function slabBy(R, dir, L) {
  const b = R.body,
    W = R.world,
    C = R.T.acts,
    c = L.surf.c,
    dx = c.cx - b.pos.x,
    dz = c.cz - b.pos.z,
    l = Math.hypot(dx, dz);
  if (l < 0.2) return false;
  const d = new THREE.Vector3(dx / l, 0, dz / l),
    a = endAngle(c.R, c.h),
    q = new THREE.Vector3(c.cx - d.x * c.R * Math.cos(a), c.g0 + c.h * Math.sin(a), c.cz - d.z * c.R * Math.cos(a)),
    up = q.y - b.pos.y;
  if (up < 0.4 || l < c.R * Math.cos(a) + 0.15 || W.trunkAt(q) || W.overlapsAt(q, R.T.move.crawlH, (o) => o !== c))
    return false;
  const sp = Math.max(0, onward(b, d)),
    entry = b.state === 'air' ? 'air' : sp > C.wallFrom ? 'run' : 'stand',
    v1 = Math.max(C.outV, sp * C.slabKeep),
    A = {
      t: 0,
      T: 1,
      ua: 0.2,
      how: 'slab',
      from: b.pos.clone(),
      to: q,
      vOut: dir.clone().multiplyScalar(v1),
      surf: L.surf,
      low: false,
      up,
      v0: sp,
      entry,
      rock: { cx: c.cx, cz: c.cz, R: c.R, h: c.h, g0: c.g0 },
      hand: q.clone().addScaledVector(d, -0.3),
      foot: footDown(b),
    };
  across(b, A, d);
  const way = lineOf(A),
    P = way.at(way.sa),
    far = Math.max(0.05, way.r0 - P.r - P.ty * 0.46),
    ta = entry === 'stand' ? C.slabOn : clamp((1.25 * far) / Math.max(2.4, sp), 0.12, 0.42);
  A.T = ta + (C.slabT + C.slabPer * way.way) * (entry === 'stand' ? 1.15 : 1);
  A.ua = ta / A.T;
  if (W.real && !freeUp(R, A)) return false;
  b.act = A;
  b.state = 'mantle';
  b.vel.set(0, 0, 0);
  b.absorb = b.plant = b.prep = b.climb = b.wall = b.stick = null;
  b.squat = 0;
  b.fromJump = false;
  b.both = false;
  R.emit('grab', { what: 'ledge', up, T: A.T, to: q.clone(), low: false, how: 'slab' });
  R.move('mantle');
  return true;
}
// The way of the hips up over an edge, in four parts that the picture uses too (js/anim/plans-climb.js): 0..1 to the edge, 1..2 pull until the chest
// is over it, 2..3 press until the arms are straight, 3..4 a foot up and stand. A.m1, m2, m3: the shares of the time at which parts 1, 2 and 3 begin.
// Heights are over the edge, ways out are from the place of the hands (- = before it). b.pos is a runner's height (HIP) under the hips, never in the ground
const reachOf = { run: 1.5, stand: 1.28, air: 9, hung: 9 }; // how high over the ground the hips get before the arms have to pull
function wayUp(A, dist, sp) {
  const E = A.entry,
    from = HIP - A.up,
    hang =
      A.how === 'press'
        ? E === 'run'
          ? Math.max(-0.08, from)
          : Math.max(-0.42, from)
        : Math.max(-1.06, Math.min(-0.5, E === 'air' || E === 'hung' ? Math.max(from, -1.06) : reachOf[E] - A.up)),
    d0 = 0.3 - dist,
    deep = clamp((-0.16 - hang) / 0.9, 0.06, 1);
  let c = { run: A.how === 'press' ? 0.26 : 0.25, stand: A.how === 'press' ? 0.17 : 0.17, air: 0.1, hung: 0.1 }[E],
    p = 0.2 + 0.26 * deep,
    q = A.how === 'press' ? 0.2 : 0.26,
    go =
      E === 'run' || E === 'air'
        ? (1.8 * Math.max(0, -d0 - 0.4)) / Math.max(sp, 3)
        : E === 'stand' && A.how !== 'press'
          ? 0.22
          : 0;
  go = Math.max(go, 0.23 * Math.max(0, -d0 - 0.35));
  if (c * A.T < go) A.T = A.T * (1 - c) + go; // no faster to it than he runs, and a spring takes its time
  if (c * A.T <= go) c = go / A.T;
  A.m1 = c;
  A.m2 = c + (1 - c) * p;
  A.m3 = c + (1 - c) * (p + q);
  A.hang = hang;
  A.d0 = d0;
}
const WAYS = new WeakMap(); // the act itself is kept simple: a tape cut out of the middle has to hold it
function wayOf(A) {
  let P = WAYS.get(A);
  if (P) return P;
  const E = A.entry,
    from = HIP - A.up,
    { hang, d0 } = A;
  const near = A.how === 'press' ? -0.32 : -0.44,
    K =
      E === 'run'
        ? [
            [0, from, d0],
            [
              0.42,
              Math.max(from + 0.2, Math.min(hang, 1.18 - A.up)),
              Math.max(d0, Math.min(-0.62, near + (d0 - near) * 0.5)),
            ],
            [1, hang, near],
          ]
        : E === 'stand'
          ? [
              [0, from, d0],
              [0.4, from - 0.2, (d0 + near) / 2],
              [1, hang, near],
            ]
          : [
              [0, from, d0],
              [1, hang, near],
            ];
  P = spline([
    ...K,
    [2, A.how === 'press' ? Math.max(-0.14, hang + 0.08) : -0.14, -0.27],
    [3, 0.26, -0.16],
    [3.5, 0.52, A.thin ? -0.04 : 0.06],
    [4, HIP, A.thin ? 0 : 0.3],
  ]);
  WAYS.set(A, P);
  return P;
}
export function partOf(A, u) {
  const { m1: a, m2: b, m3: c } = A;
  return u < a ? u / a : u < b ? 1 + (u - a) / (b - a) : u < c ? 2 + (u - b) / (c - b) : 3 + (u - c) / (1 - c);
}
export function upPath(A, u, p) {
  const v = partOf(A, u),
    x = Math.sin(A.yaw),
    z = Math.cos(A.yaw),
    w = v > 3.5 ? (v - 3.5) * 2 : 0,
    d = along(wayOf(A), v, 1) + (w ? 0.06 * w * w * (1 - w) : 0) - 0.3;
  if (A.thin) {
    p.x = A.to.x + x * (d + 0.3);
    p.z = A.to.z + z * (d + 0.3);
  } else {
    p.x = A.to.x + x * d;
    p.z = A.to.z + z * d;
  }
  p.y =
    A.how === 'press'
      ? A.from.y + (A.to.y - A.from.y) * ease(clamp(u / 0.6, 0, 1))
      : Math.max(A.from.y - (A.hung || A.entry === 'air' ? 9 : 0), A.to.y + along(wayOf(A), v, 0) - HIP);
  return drift(A, u, p);
}
export const hipsOver = (A, u, p) => A.to.y + along(wayOf(A), partOf(A, u), 0) - p.y;
export const hipsAt = (A, v, c = 0) => along(wayOf(A), v, c); // the hips over b.pos: less than a runner's while he bends to spring
const ease = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  },
  part = (u, a, b) => ease(clamp((u - a) / (b - a), 0, 1));
// (real) Is the way up free? No boards, no roof and no limb through the middle of him, from where he hangs to where he will stand
const WAY = { pos: new THREE.Vector3() };
function freeUp(R, A) {
  const W = R.world,
    top = A.surf || null,
    c = top?.c || top; // the thing he climbs onto is not in his way
  for (let u = 0.15; u < 1.05; u += 0.085) {
    mantlePath(WAY, A, Math.min(u, 1));
    const p = WAY.pos;
    if (
      W.ceiling(p, top) < p.y + (u > 0.9 ? R.T.move.bodyH : 1.5) ||
      ((A.up > 0.8 || A.hung) && W.crowded(p, 1.4, 0.06, null, c) > 0.06)
    )
      return false;
  }
  return true;
}
// where the feet are at u (0..1) of such a move
function mantlePath(b, A, u) {
  return A.rock ? drift(A, u, slabPath(A, u, b.pos)) : A.m1 ? upPath(A, u, b.pos) : onPath(A, u, b.pos);
}
export function onPath(A, u, p) {
  const f = clamp(u * (A.v0 > 2 ? 1 : 0.7 + 0.3 * u), 0, 1),
    h = Math.sin((Math.min(1, u * 1.25) * Math.PI) / 2);
  p.x = A.from.x + (A.to.x - A.from.x) * f;
  p.y = A.from.y + (A.to.y - A.from.y) * h;
  p.z = A.from.z + (A.to.z - A.from.z) * f;
  return drift(A, u, p);
} // low: the leading foot is up early
// scripted moves: vault arc, mantle (up, then onto), roll (keeps the speed), stun (a hard landing)
// b.act = { t, T (s), from, to, vOut (velocity afterwards), top + hand (vault), surf + low (mantle) }
export function stepAct(R, dt, w) {
  const b = R.body,
    W = R.world,
    MOVE = R.T.move,
    A = b.act;
  A.t += dt;
  const u = clamp(A.t / A.T, 0, 1);
  if (A.yaw !== undefined) face(R, A.yaw, dt);
  if (b.state === 'vault' && A.how) {
    vaultPath(A, u, b.pos);
    b.pos.y = Math.max(b.pos.y, W.terrainY(b.pos.x, b.pos.z)); // over a log on a steep bank: the bank may rise above the arc
    b.vel.copy(A.vOut).multiplyScalar((A.k + 2 * (1 - A.k) * u) / Math.max(0.01, 2 - A.k));
  } else if (A.how === 'under') return stepUnder(R, b, A, u, w);
  else if (b.state === 'mantle' && A.how) {
    if (
      A.how === 'climbup' &&
      !A.trunk &&
      u > A.m1 &&
      u < A.m2 &&
      w.mag > 0.5 &&
      w.v.x * Math.sin(A.yaw) + w.v.z * Math.cos(A.yaw) < -0.5
    ) {
      const d = new THREE.Vector3(Math.sin(A.yaw), 0, Math.cos(A.yaw));
      if (hangOn(R, d, { x: A.hand.x, y: A.to.y, z: A.hand.z, surf: A.surf, limb: A.thin, r: A.surf?.c?.R })) return;
    } // the stick pulled back: he stays hanging from the edge
    if ((A.how === 'climbup' || A.how === 'slab') && u < 0.45 && w.crouchTap) {
      // thought better of it: let go
      b.act = null;
      b.vel.set(0, 0, 0);
      R.toAir();
      b.fromJump = false;
      R.emit('release', { what: 'ledge', how: 'drop', speed: 0 });
      return;
    }
    if (w.jump && A.how !== 'on' && A.entry === 'run' && A.v0 > 3.4 && u < (A.m2 ?? 0.6) && !A.fast) {
      A.fast = true;
      A.T0 = A.T;
      A.T *= R.T.acts.muscle;
      A.t = u * A.T;
      A.vOut.multiplyScalar(1.5);
    } // Jump again while he still has speed: one pull, straight over it
    mantlePath(b, A, u);
    b.pos.y = Math.max(b.pos.y, W.terrainY(b.pos.x, b.pos.z)); // a bank may stand between
  } else if (b.state === 'vault') {
    b.pos.lerpVectors(A.from, A.to, u);
    b.pos.y =
      A.from.y + (A.to.y - A.from.y) * u + 4 * u * (1 - u) * Math.max(0.15, A.top + 0.12 - (A.from.y + A.to.y) / 2);
    b.vel.copy(A.vOut);
  } else if (b.state === 'mantle') {
    const up = u < 0.62 ? u / 0.62 : 1,
      fw = u < 0.62 ? u * 0.25 : 0.155 + ((u - 0.62) / 0.38) * 0.845;
    b.pos.set(
      A.from.x + (A.to.x - A.from.x) * fw,
      A.from.y + (A.to.y - A.from.y) * Math.sin((up * Math.PI) / 2),
      A.from.z + (A.to.z - A.from.z) * fw,
    );
  } else if (b.state === 'roll') {
    b.vel.x = A.vOut.x;
    b.vel.z = A.vOut.z;
    b.vel.y = 0;
    b.pos.x += b.vel.x * dt;
    b.pos.z += b.vel.z * dt;
    W.pushOutTrunks(b.pos, b.vel);
    W.keepOnTile(b.pos, b.vel);
    const x = b.pos.x,
      z = b.pos.z;
    W.collideObs(b.pos, b.vel, MOVE.crawlH);
    if (R.T.acts) {
      const dx = b.pos.x - x,
        dz = b.pos.z - z,
        d = Math.hypot(dx, dz),
        most = Math.max(1.5, 5 - 0.45 * hsp(b.vel)) * dt;
      if (d > 1e-3 && u > 0.5) A.t = A.T;
      if (d > most) {
        b.pos.x = x + (dx * most) / d;
        b.pos.z = z + (dz * most) / d;
      }
    } // out of it, but not by a leap
    const sup = W.support(b.pos.x, b.pos.z, b.pos.y + MOVE.stepUp, b.pos.y + MOVE.obsStep, SUP);
    if (R.T.acts && sup.y < b.pos.y - Math.min(R.T.ground.dropOff, 0.8 * hsp(b.vel) * dt + 0.01)) {
      b.act = null;
      R.toAir();
      b.fromJump = false;
      return;
    } // rolled over an edge, or onto ground that falls away steeper than about 40 degrees: there a roll is a fall, it does not follow the ground
    const fall = Math.max(5, 1.2 * hsp(b.vel)) * dt;
    b.pos.y = R.T.acts ? b.pos.y + clamp(sup.y - b.pos.y, -fall, fall) : sup.y;
    b.surf = sup.surf;
    A.vOut.set(b.vel.x, 0, b.vel.z);
    b.ph += dt * 6;
  } else if (R.T.acts) {
    if (stumble(R, dt, w, u)) return;
  } else {
    b.vel.multiplyScalar(Math.max(0, 1 - R.T.land.stunDamp * dt));
  } // stun
  if (A.t >= A.T) {
    const sup = W.support(b.pos.x, b.pos.z, b.pos.y + 0.3, b.pos.y + 0.3);
    if (sup.y < b.pos.y - 0.35) {
      b.vel.copy(A.vOut || new THREE.Vector3());
      R.toAir();
    } else {
      if (!R.T.acts) b.pos.y = sup.y;
      else {
        A.over = clamp(b.pos.y - sup.y, -0.3, 0.6);
        b.pos.y = sup.y + A.over;
      } // down a steep slope he is still a hand over it: the next steps take that up
      b.surf = sup.surf;
      b.state = R.footState(sup.surf);
      if (A.vOut) b.vel.copy(A.vOut).setY(0);
      if (
        b.state === 'ground' &&
        (W.overlapsAt(b.pos, MOVE.bodyH, isLow) || (hsp(b.vel) > 0.6 && R.branchAhead(0.35 + 0.15 * hsp(b.vel))))
      )
        R.duck(hsp(b.vel), true); // a roll that ends under a branch flows into a slide
    }
    if (b.state === 'ground' && A.lands) {
      // out of a vault he comes down on a foot and runs on from there
      const foot = A.lands,
        first = foot === 'l' ? 0 : 0.5;
      b.ph = 2 * Math.PI * (Math.ceil(b.ph / (2 * Math.PI) - first - 1e-6) + first);
      R.emit('footstep', { foot, speed: hsp(b.vel), surface: surfaceOf(b.surf), state: b.state });
    }
    if (A.thin) b.offT = -0.8; // the push that brought him up does not walk him off the other side
    b.act = null;
    if (R.T.acts) {
      b.settled = false;
      if (A.over && b.state !== 'air') {
        b.floorY = b.pos.y - A.over;
        b.lift = A.over;
        b.settled = true;
      }
      b.fromJump = false;
      if (b.state !== 'air' && R.simT - (b.askT ?? -9) < MOVE.jumpBuf) {
        b.askT = -9;
        jump(R, w);
      }
    } // Jump pressed near the end of a move follows on from it
    else if (w.jump && b.state !== 'air') groundJump(R, wishDir(w, b.yaw));
  } else if (w.jump) {
    b.jumpBuf = MOVE.jumpBuf;
    if (R.T.acts) b.askT = R.simT;
  }
}
// A hard landing on the move: the speed carries him on over a few low, stumbling steps. A jump, a late roll, or simply pushing on once he has
// caught himself ends it sooner. → true when it did
function stumble(R, dt, w, u) {
  const b = R.body,
    W = R.world,
    M = R.T.move,
    L = R.T.land,
    A = b.act,
    sp = hsp(b.vel);
  if (w.crouchTap && A.t < L.lateRoll && sp > 1.5) {
    const v = Math.max(sp * L.rollKeep, L.rollMinV);
    b.state = 'roll';
    b.act = {
      t: 0,
      T: L.rollT,
      vOut: b.vel
        .clone()
        .setY(0)
        .multiplyScalar(v / sp),
      yaw: yawOf(b.vel),
    };
    b.squat = 0;
    R.emit('roll', { speed: v, T: L.rollT });
    return true;
  }
  const s = Math.max(0, sp - L.stunBrake * dt),
    k = sp > 1e-4 ? s / sp : 0;
  b.vel.x *= k;
  b.vel.z *= k;
  b.vel.y = 0;
  if (w.mag > 0.3 && s > 0.5) {
    const a = Math.atan2(w.v.x, w.v.z) - b.yaw,
      q = clamp(Math.atan2(Math.sin(a), Math.cos(a)), -1, 1) * 1.6 * dt,
      c = Math.cos(q),
      n = Math.sin(q),
      x = b.vel.x,
      z = b.vel.z;
    b.vel.x = x * c + z * n;
    b.vel.z = z * c - x * n;
    b.yaw += q;
  }
  b.pos.x += b.vel.x * dt;
  b.pos.z += b.vel.z * dt;
  W.pushOutTrunks(b.pos, b.vel);
  W.keepOnTile(b.pos, b.vel);
  {
    const x = b.pos.x,
      z = b.pos.z;
    W.collideObs(b.pos, b.vel, M.bodyH, b.surf?.c || null, b.pos.y + M.obsStep);
    const dx = b.pos.x - x,
      dz = b.pos.z - z,
      d = Math.hypot(dx, dz),
      most = 4 * dt;
    if (d > most) {
      b.pos.x = x + (dx * most) / d;
      b.pos.z = z + (dz * most) / d;
    }
  } // out of it, but not by a leap
  const sup = W.support(b.pos.x, b.pos.z, b.pos.y + M.stepUp, b.pos.y + M.obsStep, SUP),
    over = sup.y < b.pos.y - R.T.ground.dropOff;
  if (over) {
    b.act = null;
    b.squat = 0;
    R.toAir();
    b.fromJump = false;
    return true;
  }
  b.pos.y += clamp(sup.y - b.pos.y, -6 * dt, 4 * dt);
  b.surf = sup.surf;
  R.stride(dt, s);
  b.squat = L.depthMax * (1 - 0.7 * u);
  b.lean = 0.42 * Math.min(1, s / 3);
  b.fwdA = -L.stunBrake * Math.min(1, s);
  b.latA = 0;
  const up = (w.jump || R.simT - (b.askT ?? -9) < M.jumpBuf) && A.t > L.stunT * 0.35,
    on = w.mag > 0.3 && u > 0.5 && s < 2.5;
  if (!up && !on) return false;
  b.act = null;
  b.askT = -9;
  b.state = R.footState(b.surf);
  b.settled = false;
  b.fromJump = false;
  if (up) jump(R, w);
  else b.absorb = { t: L.absorbT * L.down, T: L.absorbT + 0.2, depth: b.squat };
  return true;
}
export function tryKick(R, gap = 0.6) {
  // in the air, next to a trunk or a rock: kick off it (once per thing per jump)
  const b = R.body,
    MOVE = R.T.move,
    C = R.T.acts;
  if ((b.kicks || 0) >= (R.T.air.kicks ?? 2)) return false;
  let n = null,
    src = null;
  const t = R.world.nearTrunk(b.pos, gap, true);
  if (t) {
    n = { x: Math.cos(t.ang), z: Math.sin(t.ang) };
    src = t.t;
  } else
    for (const c of R.world.obs) {
      if (isLow(c)) continue;
      const nn = c.near(b.pos.x, b.pos.z, NEAR);
      if (nn.d > wide(c, nn) + (c.kind === 'block' ? Math.max(gap, 0.55) : gap) + 0.04) continue; // off a flat wall the leg reaches out to it
      const s = c.span(Math.max(0, nn.d - MOVE.bodyR - 0.4), nn);
      if (!s || b.pos.y > s[1] - 0.15) continue;
      n = { x: nn.nx, z: nn.nz };
      src = c;
      break;
    }
  if (!n || src === b.lastKick) return false;
  const vn = b.vel.x * n.x + b.vel.z * n.z,
    tx = b.vel.x - vn * n.x,
    tz = b.vel.z - vn * n.z,
    out = C ? C.kickOut + Math.max(0, -vn) * C.kickOutV : 2.6 + Math.max(0, -vn) * 0.4,
    keep = C ? C.kickKeep : 0.9;
  const ticked = !!b.tic,
    facing = -(Math.sin(b.yaw) * n.x + Math.cos(b.yaw) * n.z); // 1: he looks straight at it
  if (C?.styles && !ticked && src.kind === 'block' && facing > 0.8 && vn < 0.6)
    return wallFlip(R, src, n, C.styles.wallflip);
  if (C?.styles && ticked && alongWall(R, src, n, C.styles.wallrun)) return true; // nearly along a long wall at speed: a few steps on it
  if (C) {
    // a foot goes on it and pushes: that takes a moment (stepAir of js/move/athlete.js), and he turns to where it throws him
    const y = b.pos.y + 0.62,
      vx = tx * keep + n.x * out,
      vz = tz * keep + n.z * out,
      right = vx * n.z - vz * n.x > 0;
    let x, z;
    if (t) {
      x = b.pos.x - n.x * t.gap;
      z = b.pos.z - n.z * t.gap;
    } else {
      const m = src.near(b.pos.x, b.pos.z, NEAR);
      let k = m.d;
      while (k > 0.05) {
        const q = src.near(b.pos.x - n.x * (m.d - k), b.pos.z - n.z * (m.d - k), NEAR),
          s = src.span(q.d, q);
        if (s && s[1] > y) break;
        k -= 0.04;
      }
      x = b.pos.x - n.x * (m.d - k);
      z = b.pos.z - n.z * (m.d - k);
    }
    b.push = { t: 0, T: C.kickT, x0: b.vel.x, y0: b.vel.y, z0: b.vel.z, x1: vx, y1: C.kickUp, z1: vz };
    b.kickAt = { t: 0, x, y, z, nx: n.x, nz: n.z, foot: right ? 'l' : 'r' };
    b.spin = Math.atan2(vx, vz);
    b.kicks = (b.kicks || 0) + 1;
    b.lastKick = src;
    b.peakY = b.pos.y;
    b.fromJump = true;
    b.tic = null;
    b.takeoff = b.kickAt.foot;
    b.both = false;
  } else {
    b.vel.set(tx * keep + n.x * out, 3.7, tz * keep + n.z * out);
    b.yaw = Math.atan2(b.vel.x, b.vel.z);
    b.kicks = (b.kicks || 0) + 1;
    b.lastKick = src;
    b.peakY = b.pos.y;
    b.fromJump = true;
  }
  R.emit('kick', { from: t ? 'trunk' : src.kind === 'block' ? 'wall' : 'rock', dir: n });
  R.move('kick', C?.styles && (ticked || facing < 0.7) ? 'tictac' : null); // past its side, off one foot: a tic-tac
  return true;
}
// ---- the wall run: met nearly along a long wall at a run, a tic-tac becomes two or three steps on its face, the body leaning out from it,
// carried by the speed along it and a little up; then a push off it (Jump: at once). b.wallRun = { t, T, nx, nz (out of the wall), tx, tz
// (along it), v (m/s along), step (s to the next foot), foot, src }. The steps are feet on the wall (b.kickAt, as a kick's), drawn by the figure
function alongWall(R, src, n, F) {
  const b = R.body,
    sp = hsp(b.vel),
    vn = b.vel.x * n.x + b.vel.z * n.z;
  if (!F || (src.length ?? src.L) < F.minLong || sp < F.minSp || Math.abs(vn) > F.slant * sp) return false;
  let tx = b.vel.x - vn * n.x,
    tz = b.vel.z - vn * n.z;
  const l = Math.hypot(tx, tz);
  tx /= l;
  tz /= l;
  b.wallRun = {
    t: 0,
    T: F.T,
    nx: n.x,
    nz: n.z,
    tx,
    tz,
    v: l * F.keep,
    step: 0,
    foot: footDown(b) === 'l' ? 'r' : 'l',
    src,
  };
  b.vel.set(tx * l * F.keep, Math.max(b.vel.y, F.up), tz * l * F.keep);
  b.yaw = Math.atan2(tx, tz);
  b.spin = null;
  b.tic = null;
  b.kicks = (b.kicks || 0) + 1;
  b.lastKick = src;
  b.fromJump = true;
  R.emit('kick', { from: 'wall', dir: n, run: true });
  R.move('wallrun', 'wallrun');
  return true;
}
// one step of the run on the wall (from js/move/athlete.js stepAir) → true while it goes on
export function stepWallRun(R, dt, w, g) {
  const b = R.body,
    A = b.wallRun,
    F = R.T.acts.styles.wallrun,
    c = A.src;
  A.t += dt;
  b.vel.y -= g * F.grav * dt; // the feet on the wall hold some of him
  b.vel.x = A.tx * A.v;
  b.vel.z = A.tz * A.v;
  b.pos.addScaledVector(b.vel, dt);
  const m = c.near(b.pos.x, b.pos.z, NEAR),
    out = m.d - wide(c, m),
    off = m.u <= 0.01 || m.u >= 0.99 || out > F.gap + 0.3; // past its end
  if (!off) {
    b.pos.x += m.nx * (F.gap - out) * Math.min(1, 10 * dt);
    b.pos.z += m.nz * (F.gap - out) * Math.min(1, 10 * dt);
  } // as far from the face as a leg reaches
  b.airT += dt;
  b.peakY = Math.max(b.peakY, b.pos.y);
  if ((A.step -= dt) <= 0 && !off && A.t < A.T - 0.05) {
    A.step = F.stepT;
    A.foot = A.foot === 'l' ? 'r' : 'l';
    b.kickAt = {
      t: 0,
      x: b.pos.x - m.nx * out + A.tx * 0.25,
      y: b.pos.y + 0.35,
      z: b.pos.z - m.nz * out + A.tz * 0.25,
      nx: m.nx,
      nz: m.nz,
      foot: A.foot,
      ramp: 0.06,
    };
    R.emit('footstep', { foot: A.foot, speed: A.v, surface: 'block', state: 'air' });
  }
  if (b.kickAt && (b.kickAt.t += dt) > F.stepT) b.kickAt = null;
  const top = c.topMax - 0.3,
    ground = R.world.support(b.pos.x, b.pos.z, b.pos.y + 0.1, b.pos.y + 0.1, SUP).y;
  if (b.pos.y > top) b.pos.y = top; // not over its top: that would be a climb
  if (w.jump || A.t >= A.T || off || b.pos.y < ground + 0.25) {
    // off it: a push out and on, as a tic-tac's
    b.wallRun = null;
    b.kickAt = null;
    if (!off && b.pos.y > ground + 0.25) {
      b.vel.set(A.tx * A.v * 0.92 + m.nx * F.out, F.offUp, A.tz * A.v * 0.92 + m.nz * F.out);
      b.spin = Math.atan2(b.vel.x, b.vel.z);
      R.emit('kick', { from: 'wall', dir: { x: m.nx, z: m.nz } });
    }
    return false;
  }
  return true;
}
// Jump at a wall he faces, in the air: a foot on it, he pushes up and back and turns over backward, and lands facing it (a wall flip).
// The turn is an air trick (js/move/tricks.js reads b.trick, js/anim/tricks.js draws it); it begins once the foot has left the wall
function wallFlip(R, src, n, F) {
  const b = R.body,
    m = src.near(b.pos.x, b.pos.z, NEAR),
    k = Math.max(0, m.d - wide(src, m));
  b.push = { t: 0, T: F.pushT, x0: b.vel.x, y0: b.vel.y, z0: b.vel.z, x1: n.x * F.out, y1: F.up, z1: n.z * F.out };
  b.kickAt = { t: 0, x: b.pos.x - n.x * k, y: b.pos.y + 0.45, z: b.pos.z - n.z * k, nx: n.x, nz: n.z, foot: 'r' };
  b.spin = null;
  b.yaw = Math.atan2(-n.x, -n.z);
  b.kicks = (b.kicks || 0) + 1;
  b.lastKick = src;
  b.peakY = b.pos.y;
  b.fromJump = true;
  b.tic = null;
  b.takeoff = 'r';
  b.both = false;
  b.trick = {
    kind: 'air',
    slot: 2,
    move: 'backflip',
    label: 'Wall flip',
    axis: 'pitch',
    dir: -1,
    t: -F.pushT - 0.1, // the feet are off the wall before he turns
    dur: F.dur,
    pitch: 0,
    roll: 0,
    spin: 0,
    grab: 0,
    flips: 1,
    spins: 0,
    chain: (b.trick?.chain || 0) + 1,
    agl: 0,
  };
  R.emit('kick', { from: 'wall', dir: n, flip: true });
  R.move('kick', 'wallflip');
  return true;
}

// ---------------------------------------------------------------- the action button: rope, ledge or trunk, in that order
// quiet: only try (no hint when there is nothing)
export function tryGrabOrClimb(R, w, reachH, quiet = false) {
  const b = R.body,
    W = R.world,
    MOVE = R.T.move,
    r = W.ropeInReach(b.pos, reachH);
  if (r) return grab(R, r.s);
  const z = Zip && W.zipInReach?.(b.pos, reachH);
  if (z) return Zip.startZip(R, z); // a zip line's cable (js/move/zip.js)
  const air = b.state === 'air',
    dir = wishDir(w, b.yaw);
  if (R.T.acts && W.limbNear && grabLimb(R, w, air, dir, reachH)) return true;
  if (R.T.acts && !air && askSpin(R, dir)) return true; // running at something low: a spin vault or an underbar
  if (R.T.acts && !air && w.look == null && !squareTo(b, dir) && !W.nearTrunk(b.pos) && meant(R, dir)) {
    b.turnFor = { t: 0, what: 'action', yaw: yawOf(dir) };
    return true;
  } // it is behind him: first he turns to it
  if (R.T.acts && w.mag < 0.3) {
    const L = W.findLedge(b.pos, dir, 1.5, air ? reachH + 0.15 : MOVE.mantleMax);
    if (L && hangOn(R, dir, { x: L.q.x - dir.x * 0.3, y: L.q.y, z: L.q.z - dir.z * 0.3, surf: L.surf })) return true;
  } // Action without the stick: he takes hold and hangs there
  if (tryMantle(R, dir, air ? 0.05 : 0.3, air ? MOVE.airMantleMax : MOVE.mantleMax)) return true; // a ledge in front: pull up onto it
  const t = W.nearTrunk(b.pos);
  if (t?.t.face != null) t.ang = t.t.face; // a ladder is held from its outer side (js/treehouse/ways.js)
  if (t && W.real && R.T.acts && !holdOn(R, t)) {
    if (!quiet) R.emit('hint', { key: 'nothing' });
    return false;
  } // a limb, a wall or a roof is where he would be
  if (t && R.T.acts) {
    b.absorb = b.plant = b.prep = null;
    b.squat = 0;
  }
  if (t) {
    const hop = R.T.acts && FOOTED.has(b.state) ? R.T.acts.trunkHop : 0;
    b.state = 'climb';
    const y = clamp(b.pos.y - t.t.base, 0, t.t.top);
    b.climb = { t: t.t, ang: t.ang, y };
    if (R.T.acts) {
      b.climb.from = b.surf?.kind === 'obs' ? null : b.surf;
      const up = hop && W.real && cling(R, t.t, t.ang, y + hop) > 0.03 ? 0 : hop;
      b.climb.on = { u: 0, hop: up, vx: b.vel.x, vy: b.vel.y, vz: b.vel.z };
    }
    b.vel.set(0, 0, 0);
    if (t.t.way) R.out.use(t.t.way);
    else R.out.use(null, t.t.rec.id);
    R.emit('grab', { what: 'trunk', angle: t.ang });
    R.move('climb');
    return true;
  }
  if (quiet) return false;
  const above = W.swings
    .map((s) => ({
      s,
      dh: Math.hypot(b.pos.x - s.top.x, b.pos.z - s.top.z),
      gap: s.top.y - s.L - 0.5 - (b.pos.y + reachH),
    }))
    .filter((x) => x.dh < 1.4 && x.gap > 0)
    .sort((p, q) => p.dh - q.dh)[0];
  R.emit('hint', above ? { key: 'rope', gap: above.gap } : { key: 'nothing' });
  return false;
}

// ---------------------------------------------------------------- hanging by the hands.  b.climb = { hang: 'edge' | 'limb', x, y, z (where the hands are), nx, nz (out of the wall, toward him), s (m gone sideways), surf, t, sway }
// Left and right along it, up onto it, down off it; Jump with the stick pushed away kicks off
// The edge of something in front: from `out` m before (x, z) inward, the first place whose top is within 0.12 m of y → [x, y, z] or null
const E3 = [0, 0, 0];
function edgeAt(W, x, z, nx, nz, y, out = 0.5) {
  for (let k = out; k > -0.5; k -= 0.04) {
    const X = x + nx * k,
      Z = z + nz * k,
      h = W.support(X, Z, y + 0.12, y + 0.12, SUP).y;
    if (h > y - 0.12) {
      E3[0] = X - nx * 0.03;
      E3[1] = h;
      E3[2] = Z - nz * 0.03;
      return E3;
    }
  }
  return null;
}
// A hand can hang from an edge, not from a slope: a hand's breadth outside it the thing has to be well below. (A round rock is climbed: slabBy)
function isEdge(W, x, y, z, nx, nz) {
  const X = x + nx * 0.16,
    Z = z + nz * 0.16;
  for (const c of W.obs) {
    const n = c.near(X, Z, NEAR);
    if (n.d >= wide(c, n)) continue;
    const s = c.span(n.d, n);
    if (s && s[1] > y - 0.5 && s[1] < y + 0.3) return false;
  }
  return true;
}
// How deep a body that hangs with its feet at (x, y, z) is in what is round it; surf: what it hangs from
const HP = new THREE.Vector3();
function hangs(W, x, y, z, surf) {
  HP.set(x, y, z);
  const over = y + 1.85 - W.ceiling(HP, surf || null);
  return Math.max(over, W.crowded(HP, 1.8, 0.1, null, surf?.c || null));
}
export function hangOn(R, dir, at) {
  const b = R.body,
    W = R.world,
    C = R.T.acts;
  let nx = -dir.x,
    nz = -dir.z,
    { x, y, z } = at;
  if (!at.limb) {
    const E = edgeAt(W, x, z, nx, nz, y);
    if (!E) return false;
    [x, y, z] = E;
    const a = edgeAt(W, x - nz * 0.15, z + nx * 0.15, nx, nz, y);
    if (a) {
      const p = [a[0], a[2]],
        c = edgeAt(W, x + nz * 0.15, z - nx * 0.15, nx, nz, y);
      if (c) {
        let tx = p[0] - c[0],
          tz = p[1] - c[2];
        const l = Math.hypot(tx, tz);
        if (l > 0.1) {
          tx /= l;
          tz /= l;
          const s = tx * -nz + tz * nx < 0 ? -1 : 1;
          nx = tz * s;
          nz = -tx * s;
        }
      }
    }
    if (!isEdge(W, x, y, z, nx, nz)) return false;
  } // square to the edge
  if (y - C.hang < W.terrainY(x + nx * 0.4, z + nz * 0.4) - 0.25) return false; // his feet would stand on the ground
  if (
    W.real &&
    hangs(
      W,
      x + nx * (at.limb ? (at.r ?? 0.08) + 0.06 : 0.42),
      y - C.hang,
      z + nz * (at.limb ? (at.r ?? 0.08) + 0.06 : 0.42),
      at.surf,
    ) > 0.03
  )
    return false; // a wall, a roof or another limb is where he would hang
  b.state = 'climb';
  b.climb = {
    hang: at.limb ? 'limb' : 'edge',
    x,
    y,
    z,
    nx,
    nz,
    r: at.limb ? (at.r ?? 0.08) : 0,
    s: 0,
    surf: at.surf,
    t: 0,
    sway: clamp((b.vel.x * -nx + b.vel.z * -nz) * 0.12, -0.5, 0.5),
    swayV: 0,
  };
  b.act = null;
  b.vel.set(0, 0, 0);
  b.absorb = b.plant = b.prep = null;
  b.squat = 0;
  b.fromJump = false;
  b.grabT = 0;
  b.both = false;
  R.emit('grab', { what: 'ledge', up: y - b.pos.y, T: 0, to: new THREE.Vector3(x, y, z), low: false, how: 'hang' });
  if (at.surf?.compId) R.out.use(at.surf.compId);
  R.out.stat('hangs');
  return true;
}
function stepHang(R, dt, w) {
  const b = R.body,
    W = R.world,
    C = R.T.acts,
    c = b.climb,
    f = c.nx,
    g = c.nz;
  c.t += dt; // (f, g): out of the wall
  const rx = g,
    rz = -f,
    go = Math.abs(w.x) > 0.3 ? w.x * C.shimmy : 0;
  const was = W.real && go ? { x: c.x, y: c.y, z: c.z, s: c.s, nx: c.nx, nz: c.nz } : null;
  if (go && c.t > 0.2) {
    const x = c.x + rx * go * dt,
      z = c.z + rz * go * dt,
      ahead = 0.24 * Math.sign(go);
    if (c.hang === 'limb') {
      const L = W.limbNear(AT.set(x, c.y - 0.08, z), 0.4);
      if (L && L.r > 0.03 && (L.left ?? 1) > 0.3 && (L.along ?? 1) > 0.3) {
        c.x = L.at.x;
        c.y = L.at.y + L.r;
        c.z = L.at.z;
        c.s += go * dt;
      }
    } else {
      const n = edgeAt(W, x + rx * ahead, z + rz * ahead, f, g, c.y),
        m = n && [n[0], n[1], n[2]],
        e = m && edgeAt(W, x, z, f, g, c.y),
        q = { x: 0, z: 0 };
      if (e && !W.trunkAt(AT.set(e[0] + f * 0.45, c.y - 1.2, e[2] + g * 0.45))) {
        q.x = m[0] - e[0];
        q.z = m[2] - e[2];
        const l = Math.hypot(q.x, q.z) * Math.sign(go) || 1;
        c.x = e[0];
        c.y = e[1];
        c.z = e[2];
        c.s += go * dt;
        const k = Math.min(1, 6 * dt),
          nx = -q.z / l,
          nz = q.x / l;
        if (Math.hypot(nx - f, nz - g) < 1.2) {
          c.nx += (nx - f) * k;
          c.nz += (nz - g) * k;
          const o = Math.hypot(c.nx, c.nz);
          c.nx /= o;
          c.nz /= o;
        }
      }
    }
  }
  if (was) {
    const o = c.hang === 'limb' ? (c.r ?? 0.08) + 0.06 : 0.42,
      deep = (q) => hangs(W, q.x + q.nx * o, q.y - C.hang, q.z + q.nz * o, c.surf),
      d = deep(c);
    if (d > 0.03 && d > deep(was)) Object.assign(c, was);
  } // no farther that way
  const free = c.hang === 'limb',
    out = free ? (c.r ?? 0.08) + 0.06 : 0.42;
  c.swayV += (-c.sway * 9.5 - c.swayV * (free ? 0.9 : 8)) * dt;
  c.sway += c.swayV * dt; // a hanging body swings a little
  const y = c.y - C.hang,
    k = 1 - Math.exp(-12 * dt),
    X = c.x + c.nx * out,
    Z = c.z + c.nz * out;
  const far = Math.hypot(X - b.pos.x, y - b.pos.y, Z - b.pos.z),
    step = far * k > 5 * dt ? (5 * dt) / far : k;
  b.pos.x += (X - b.pos.x) * step;
  b.pos.y += (y - b.pos.y) * step;
  b.pos.z += (Z - b.pos.z) * step;
  face(R, Math.atan2(-c.nx, -c.nz), dt);
  b.vel.set(0, 0, 0);
  b.ph += Math.abs(go) * dt * 6;
  const dir = AT.set(-c.nx, 0, -c.nz).clone(),
    off = (how) => {
      b.climb = null;
      R.toAir();
      b.fromJump = false;
      R.emit('release', { what: 'ledge', how, speed: hsp(b.vel) });
    };
  if (w.crouchTap || (w.action && c.t > 0.15) || (w.y < -0.5 && c.t > 0.5 && !w.jump)) return off('drop');
  if (w.jump && w.y < -0.3) {
    b.vel.set(c.nx * C.trunkOut, C.trunkUp, c.nz * C.trunkOut);
    off('kick');
    b.spin = b.yaw + Math.PI;
    b.fromJump = true;
    R.emit('kick', { from: free ? 'limb' : 'rock', dir: { x: c.nx, z: c.nz } });
    R.move('kick');
    return;
  }
  if ((w.y > 0.5 && c.t > 0.3) || (w.jump && c.t > 0.05)) {
    // up onto it, when there is room
    const q = new THREE.Vector3(c.x, c.y, c.z).addScaledVector(dir, free ? 0 : 0.3),
      h = W.support(q.x, q.z, c.y + 0.3, c.y + 0.3, SUP).y;
    if (!free && Math.abs(h - c.y) < 0.35) q.y = h;
    if (W.trunkAt(q) || W.overlapsAt(q, R.T.move.crawlH, (o) => o !== c.surf?.c)) return;
    mantleBy(R, dir, { up: q.y - b.pos.y, q, surf: c.surf, thin: free }, true, true);
  }
}
// A limb over his head or before his chest: he takes hold of it and hangs; from the ground he jumps for it first
function grabLimb(R, w, air, dir, reachH) {
  const b = R.body,
    W = R.world,
    M = R.T.move,
    L = W.limbNear(AT.set(b.pos.x + dir.x * 0.15, b.pos.y + reachH, b.pos.z + dir.z * 0.15), air ? 0.5 : 0.75);
  if (!L || L.r > 0.2 || L.r < 0.03 || Math.abs(L.dir.y) > 0.6 || (L.along ?? 1) < 0.25) return false;
  const top = L.at.y + L.r,
    dh = Math.hypot(L.at.x - b.pos.x, L.at.z - b.pos.z);
  if (dh > 0.75 || top - b.pos.y < 1.7) return false;
  if (!air) {
    if (top > b.pos.y + reachH + 0.1) {
      b.vel.y = M.jumpV;
      b.vel.x *= 0.5;
      b.vel.z *= 0.5;
      R.toAir();
      b.fromJump = true;
      b.both = true;
      b.takeoff = null;
      b.grabT = 0.7;
      R.emit('jump', { vy: b.vel.y, speed: hsp(b.vel), run: false, both: true });
      R.out.stat('jumps');
      return true;
    }
  }
  // across it: he faces the side he is turned to
  const l = Math.hypot(L.dir.x, L.dir.z) || 1;
  let nx = L.dir.z / l,
    nz = -L.dir.x / l;
  if (nx * dir.x + nz * dir.z < 0) {
    nx = -nx;
    nz = -nz;
  }
  return hangOn(R, { x: nx, z: nz }, { x: L.at.x, y: top, z: L.at.z, surf: L.c?.surf, limb: true, r: L.r });
}

// From a trunk under a floor: hand over hand along the boards' underside to the nearest edge that is free, facing back to the trunk, until
// he hangs outside it. Then the climb-up as anywhere else (stepAct starts it). b.act = { how: 'under', top, from, to, dir (inward), q (where he will stand) }
function goUnder(R, s, h) {
  const b = R.body,
    W = R.world,
    M = R.T.move,
    C = R.T.acts,
    p = b.pos.clone().setY(s.y).applyMatrix4(s.inv),
    out = s.inv.clone().invert(),
    y = h - C.hang;
  let best = null;
  for (const [ax, sd] of [
    ['x', 1],
    ['x', -1],
    ['z', 1],
    ['z', -1],
  ]) {
    const half = (ax === 'x' ? s.w : s.l) / 2,
      go = half - p[ax] * sd,
      at = (d) => {
        const v = p.clone();
        v[ax] = sd * (half + d);
        return v.applyMatrix4(out);
      },
      to = at(M.bodyR + 0.1),
      q = at(-0.42);
    to.y = Math.max(y, W.terrainY(to.x, to.z));
    q.y = h;
    if (
      go < 0 ||
      (best && go > best.go) ||
      W.trunkAt(to) ||
      W.trunkAt(q) ||
      W.overlapsAt(to, M.bodyH) ||
      W.overlapsAt(q, M.crawlH) ||
      W.surfs.some((o) => o !== s && W.surfY(o, to.x, to.z) != null && Math.abs(W.surfY(o, to.x, to.z) - h) < 1.5)
    )
      continue;
    best = { go, to, q, dir: q.clone().sub(to).setY(0).normalize() };
  }
  if (!best || h - best.to.y > M.mantleMax) return false;
  const far = Math.hypot(best.to.x - b.pos.x, best.to.z - b.pos.z);
  b.act = {
    t: 0,
    T: C.underT + C.underPer * far,
    how: 'under',
    from: b.pos.clone(),
    to: best.to,
    q: best.q,
    dir: best.dir,
    top: h,
    surf: s,
    up: h - b.pos.y,
    hands: Math.max(2, Math.round(far / 0.45)),
    yaw0: b.yaw,
    vOut: null,
  };
  b.state = 'mantle';
  b.climb = null;
  b.vel.set(0, 0, 0);
  R.emit('release', { what: 'trunk', how: 'floor', speed: 0 });
  R.emit('grab', { what: 'ledge', up: h - b.pos.y, T: b.act.T, to: best.q.clone(), low: false, how: 'under' });
  R.out.use(s.compId);
  R.out.stat('mantles');
  return true;
}
function stepUnder(R, b, A, u, w) {
  if (w.crouchTap) {
    b.act = null;
    b.vel.set(0, 0, 0);
    R.toAir();
    b.fromJump = false;
    R.emit('release', { what: 'ledge', how: 'drop', speed: 0 });
    return;
  }
  const f = part(u, 0, 1),
    yaw = Math.atan2(A.dir.x, A.dir.z),
    d = Math.atan2(Math.sin(yaw - A.yaw0), Math.cos(yaw - A.yaw0)),
    x = b.pos.x,
    z = b.pos.z;
  b.pos.x = A.from.x + (A.to.x - A.from.x) * f;
  b.pos.z = A.from.z + (A.to.z - A.from.z) * f;
  b.pos.y = Math.max(
    R.world.terrainY(b.pos.x, b.pos.z),
    A.from.y + (Math.min(A.to.y, A.top - R.T.acts.hang) - A.from.y) * part(u, 0, 0.35),
  );
  b.yaw = A.yaw0 + d * part(u, 0.1, 0.8);
  if (R.world.trunkAt(b.pos)) {
    const r = b.pos.clone();
    R.world.pushOutTrunks(r);
    b.pos.x = r.x;
    b.pos.z = r.z;
  } // round the trunk he comes from, not through it
  if (u >= 1 && !mantleBy(R, A.dir, { up: A.top - b.pos.y, q: A.q.clone(), surf: A.surf, kip: true }, false, true)) {
    b.act = null;
    R.toAir();
    b.fromJump = false;
    R.emit('release', { what: 'ledge', how: 'drop', speed: 0 });
  }
}

// ---------------------------------------------------------------- limbs, walls and roofs beside a trunk (real)
// How deep a body that clings to trunk t at the angle ang, y over its foot, is in anything else; a roof or boards over his head count in full
const CL = new THREE.Vector3(),
  TALL = 1.9;
function cling(R, t, ang, y) {
  const W = R.world,
    o = bole(t, Math.min(y + 1, t.top), BOLE),
    q = o.r + R.T.move.bodyR + 0.04;
  CL.set(o.x + Math.cos(ang) * q, t.base + y, o.z + Math.sin(ang) * q);
  const over = CL.y + TALL - W.ceiling(CL);
  return Math.max(W.crowded(CL, TALL, 0.14, t), over > 0 ? over : 0);
}
// He takes hold of a trunk where there is room for him, a little round it if need be; t.ang is put there. → false when there is none
function holdOn(R, t) {
  const y = clamp(R.body.pos.y - t.t.base, 0, t.t.top);
  for (const o of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75])
    if (cling(R, t.t, t.ang + o, y) < 0.03) {
      t.ang += o;
      return true;
    }
  return false;
}
// From (ang, y) to (ang + da, y + dy), as far as nothing is in the way. Under a limb, or above one on the way down, he goes round it to the
// side where the way on is nearest (c.way: how far round). He can always get out of what he is in.
function stepRound(R, dt, c, dy, da, w) {
  const C = R.T.acts,
    t = c.t,
    now = cling(R, t, c.ang, c.y),
    free = (a, y) => {
      const d = cling(R, t, a, y);
      return d < 0.02 || d < now - 1e-4;
    };
  if (da && !free(c.ang + da, c.y)) da = 0;
  c.ang += da;
  if (!dy) {
    c.way = 0;
    return;
  }
  if (free(c.ang, c.y + dy)) {
    c.y += dy;
    c.way = c.wayT = c.shut = 0;
    return;
  }
  if (Math.abs(w.x) > 0.5) return;
  c.wayT = (c.wayT || 0) - dt;
  if (!c.way && c.wayT <= 0) {
    // look for it: past the thing, and all the way there
    c.wayT = 0.3;
    const on = Math.sign(dy) * 0.3,
      side = (s) => {
        for (let o = 0.12; o < 2.2; o += 0.12) {
          if (cling(R, t, c.ang + s * o, c.y) > Math.max(0.02, now)) return 9;
          if (cling(R, t, c.ang + s * o, c.y + on) < 0.02 && cling(R, t, c.ang + s * o, c.y + on / 2) < 0.02) return o;
        }
        return 9;
      },
      l = side(1),
      r = side(-1);
    c.way = Math.min(l, r) > 8 ? 0 : l <= r ? l + 0.05 : -r - 0.05;
    c.away = false;
  }
  if (!c.way) {
    c.shut = (c.shut || 0) + dt;
    return;
  }
  c.shut = 0;
  const rad = Math.max(0.35, bole(t, Math.min(c.y + 1, t.top), BOLE).r + R.T.move.bodyR),
    go = Math.sign(c.way) * Math.min(Math.abs(c.way), (C.shimmy * 1.2 * dt) / rad);
  if (!free(c.ang + go, c.y)) {
    c.way = 0;
    return;
  }
  c.ang += go;
  c.way -= go;
}

// No way round: up onto the limb that bears him, beside the trunk. From there the trunk can be taken again over it
function ontoLimb(R, c) {
  const b = R.body,
    W = R.world,
    M = R.T.move,
    t = c.t,
    o = bole(t, Math.min(c.y + 1, t.top), BOLE),
    x = o.x,
    z = o.z,
    r = o.r;
  let best = null;
  for (const l of W.near(b.pos.x, b.pos.z)) {
    if (!l.limb || l.topMax < b.pos.y + 0.3 || l.botMin > b.pos.y + M.mantleMax) continue;
    for (const k of [0.45, 0.65, 0.85]) {
      const n = l.near(x + l.dx * (r + k), z + l.dz * (r + k), NEAR),
        q = new THREE.Vector3(n.qx, n.y0 + n.r, n.qz),
        up = q.y - b.pos.y,
        d = Math.hypot(q.x - b.pos.x, q.z - b.pos.z);
      if (
        n.r < 0.07 ||
        Math.abs(n.dy) > 0.75 ||
        up < 0.3 ||
        up > M.mantleMax ||
        d > 1.3 ||
        d < 0.05 ||
        (best && best.d < d) ||
        W.ceiling(q) < q.y + M.bodyH ||
        W.trunkAt(q) ||
        W.crowded(q, 1.5, 0.1, t, l) > 0.02
      )
        continue;
      best = { d, q, up, surf: l.surf, limb: l, r: n.r };
    }
  }
  if (!best || !mantleBy(R, best.q.clone().sub(b.pos).setY(0).normalize(), best, true, true)) return false;
  b.act.trunk = true;
  return true; // trunk: the stick points to the trunk behind him, which here does not mean back down
}

// ---------------------------------------------------------------- on a trunk.  b.climb = { t: trunk, ang, y (above its base) }
// A ladder or a fire pole (js/treehouse/ways.js) is climbed as a thin trunk: t.face holds him on the ladder's outer side, t.pole lets him
// slide down
const POLE_SLIDE = 3.4, // m/s down a fire pole, hands and knees round it
  LADDER = 1.25; // rungs are this much quicker than bark
// Taking hold: from where he is, with the speed he has, in to the bark. c.on = { u (0..1), T (s), hop (m up meanwhile), vx, vy, vz }
function takeHold(b, c, t, at, rad) {
  const O = c.on,
    x = Math.cos(c.ang) * rad,
    z = Math.sin(c.ang) * rad;
  if (O.x === undefined) {
    O.x = b.pos.x - at.x - x;
    O.y = b.pos.y - t.base - c.y;
    O.z = b.pos.z - at.z - z;
  }
  const u = O.u,
    a = 1 - ease(u),
    v = O.T * u * (1 - u) * (1 - u);
  let X = x + O.x * a + O.vx * v,
    Z = z + O.z * a + O.vz * v;
  const d = Math.hypot(X, Z) || 1;
  if (d < rad) {
    X *= rad / d;
    Z *= rad / d;
  }
  b.pos.set(at.x + X, t.base + c.y + O.y * a + O.vy * v, at.z + Z);
  if (u >= 1) c.on = null;
}
export function stepClimb(R, dt, w) {
  if (R.body.climb.hang) return stepHang(R, dt, w);
  const b = R.body,
    W = R.world,
    MOVE = R.T.move,
    c = b.climb,
    t = c.t,
    C = R.T.acts,
    sp =
      (t.pole && w.y < -0.2
        ? POLE_SLIDE // down a fire pole he slides
        : t.way
          ? (MOVE.climbFast ?? MOVE.climb * 1.4) * LADDER // rungs are quicker than bark
          : w.run
            ? (MOVE.climbFast ?? MOVE.climb * 1.4)
            : MOVE.climb) / Math.sqrt(Math.max(0.4, R.gf)),
    held = t.face != null; // a ladder: he stays on its outer side
  if (c.on) {
    const O = c.on;
    O.T ??= clamp(0.1 + 0.36 * Math.max(0, (W.nearTrunk(b.pos, 1.5)?.gap ?? 0.5) - MOVE.bodyR), 0.16, 0.26);
    const u = Math.min(1, O.u + dt / O.T);
    c.y += O.hop * (ease(u) - ease(O.u));
    O.u = u;
  } // he springs onto it: the first reach is up
  const most = Math.max(0.2, t.top - 1.7),
    round = C && W.real;
  if (round) {
    const r0 = bole(t, Math.min(c.y + 1, t.top), BOLE).r + MOVE.bodyR + 0.04;
    stepRound(
      R,
      dt,
      c,
      clamp(c.y + w.y * sp * dt, 0, most) - c.y,
      held ? 0 : (-w.x * C.shimmy * dt) / Math.max(0.35, r0),
      w,
    );
  } else c.y = clamp(c.y + w.y * sp * dt, 0, most);
  if (round && w.y > 0.2 && c.shut > 0.25) {
    c.shut = 0;
    if (ontoLimb(R, c)) {
      R.emit('release', { what: 'trunk', how: 'floor', speed: 0 });
      return;
    }
  }
  const at = bole(t, Math.min(c.y + 1, t.top), BOLE),
    rad = at.r + MOVE.bodyR + 0.04; // a trunk of the forest leans
  if (!round && !held) c.ang += (w.x * (C ? -C.shimmy : 1.45) * dt) / Math.max(0.35, rad); // facing the trunk, his right is the way the angle falls (legacy has it the wrong way round)
  if (c.on) takeHold(b, c, t, at, rad);
  else b.pos.set(at.x + Math.cos(c.ang) * rad, t.base + c.y, at.z + Math.sin(c.ang) * rad);
  if (C) b.pos.y = Math.max(b.pos.y, W.terrainY(b.pos.x, b.pos.z)); // on a hill the ground is higher on one side of the tree
  if (C) face(R, Math.atan2(at.x - b.pos.x, at.z - b.pos.z), dt);
  else b.yaw = Math.atan2(at.x - b.pos.x, at.z - b.pos.z);
  b.ph += C
    ? (((Math.abs(w.y) * sp) / 0.55) * Math.PI + Math.abs(w.x) * 2.2) * dt
    : (Math.abs(w.y) * 5.2 + Math.abs(w.x) * 2.2) * dt; // with acts: 55 cm a reach
  R.out.statMax('maxClimb', c.y);
  const out = new THREE.Vector3(Math.cos(c.ang), 0, Math.sin(c.ang)),
    onto = held ? out.clone().negate() : out; // off the top of a ladder he steps forward, onto the floor it leans on
  if (w.y > 0.2 && C)
    for (const s of W.surfs) {
      // boards over his head: there is no way through them, only round the edge
      const h = s.kind === 'floor' ? W.surfY(s, b.pos.x, b.pos.z) : null;
      if (h != null && h > b.pos.y + 0.6 && h <= b.pos.y + C.underAt && goUnder(R, s, h)) return;
    }
  if (w.y < -0.2 && C && !(t.way && c.on))
    for (const s of W.surfs) {
      // down onto boards: they bear him, he does not go through them (not while he swings onto a ladder or a pole from them)
      const h = s.kind === 'floor' || s.kind === 'span' ? W.surfY(s, b.pos.x, b.pos.z) : null;
      if (h == null || b.pos.y > h + 0.03 || b.pos.y < h - 0.2) continue;
      b.pos.y = h;
      b.surf = s;
      b.climb = null;
      b.state = R.footState(s);
      b.vel.set(0, 0, 0);
      R.out.use(s.compId);
      R.emit('release', { what: 'trunk', how: 'ground', speed: 0 });
      return;
    }
  if (w.y > 0.2) {
    // step onto a floor, net or line within reach above the feet
    for (const s of W.surfs) {
      if (C && s === c.from) continue; // the one he climbs away from
      for (const q of W.mantlePoints(s, b.pos, onto)) {
        const h = W.surfY(s, q.x, q.z);
        if (h != null && h > b.pos.y - 0.1 && h <= b.pos.y + 1.5 && C) {
          const d = q.clone().sub(b.pos).setY(0);
          if (d.lengthSq() < 1e-4) d.copy(onto);
          if (!mantleBy(R, d.normalize(), { up: h - b.pos.y, q: q.clone().setY(h), surf: s }, false)) continue;
          R.out.stat('mantles');
          R.emit('release', { what: 'trunk', how: 'floor', speed: 0 });
          return;
        }
        if (h != null && h > b.pos.y - 0.1 && h <= b.pos.y + 1.5) {
          b.pos.set(q.x, h, q.z);
          b.state = R.footState(s);
          b.surf = s;
          b.climb = null;
          b.vel.set(0, 0, 0);
          b.squat = 0.14;
          R.out.use(s.compId);
          R.out.stat('mantles');
          R.emit('release', { what: 'trunk', how: 'floor', speed: 0 });
          break;
        }
      }
      if (b.state !== 'climb') break;
    }
  }
  if (b.state === 'climb') {
    if (c.y <= 0 && w.y < -0.2) {
      b.state = 'ground';
      b.climb = null;
      const ty = W.terrainY(b.pos.x, b.pos.z),
        up = b.pos.y - ty;
      if (C && up > 0 && up < 0.6) {
        b.floorY = ty;
        b.lift = up;
        b.settled = true;
      } // the last hand's breadth down to the ground is a step, not a drop
      R.emit('release', { what: 'trunk', how: 'ground', speed: 0 });
    } else if (w.jump) {
      b.state = 'air';
      b.climb = null;
      b.vel.copy(out.multiplyScalar(C ? C.trunkOut : 2.8)).add(new THREE.Vector3(0, C ? C.trunkUp : 3.35, 0));
      R.toAir();
      if (C) b.spin = b.yaw + Math.PI;
      else b.yaw += Math.PI;
      R.emit('release', { what: 'trunk', how: 'kick', speed: hsp(b.vel) });
      R.emit('kick', { from: 'climb', dir: { x: Math.cos(c.ang), z: Math.sin(c.ang) } });
      R.move('kick');
    } else if (w.action) {
      b.state = 'air';
      b.climb = null;
      b.vel.copy(out.multiplyScalar(0.9));
      R.toAir();
      R.emit('release', { what: 'trunk', how: 'drop', speed: 0.9 });
    }
  }
}

// ---------------------------------------------------------------- on a rope.  b.swing = { sim: SwingSim, geo, s: the world's swing, t, groundT }
export const grabRope = (R, s) => grab(R, s); // for who hands him a rope himself: the catch bar of the flying trapeze (js/move/circus.js)
function grab(R, s) {
  const b = R.body,
    MOVE = R.T.move,
    geo = s.geo;
  const rel = b.pos.clone().sub(new THREE.Vector3(geo.O.x, 0, geo.O.z)),
    x0 = rel.x * geo.s.x + rel.z * geo.s.z;
  const handY = b.pos.y + (b.state === 'air' ? R.T.air.reach : MOVE.reach);
  const th = clamp(Math.atan2(x0, Math.max(0.3, geo.ya - handY)), -1.3, 1.3);
  const cfg = {
    anchor: { x: 0, y: geo.ya },
    L: s.L,
    M: s.M || 80,
    theta0: th,
    ground: geo.ground,
    water: null,
    trunkDist: geo.trunkDist,
    treeTop: geo.treeTop,
    rope2: null,
    segs: 8,
    iters: 8,
    g: G0 * R.gf,
  };
  const sim = new SwingSim(cfg);
  sim.start();
  const vpl = b.vel.x * geo.s.x + b.vel.z * geo.s.z,
    vy = b.vel.y; // carry the run-up into the swing (in its plane)
  for (const i of sim.B) {
    const P = sim.P[i];
    P.px = P.x - vpl * SIM_DT;
    P.py = P.y - vy * SIM_DT;
  }
  b.state = 'swing';
  b.swing = { sim, geo, s, t: 0, groundT: 0 };
  b.climb = null;
  R.out.use(s.compId);
  R.out.stat('swings');
  R.emit('grab', { what: 'rope', angle: th });
  return true;
}
export function stepSwing(R, dt, w, g) {
  const b = R.body,
    S = b.swing,
    sim = S.sim;
  sim.cfg.g = g;
  let k = Math.round(dt / SIM_DT);
  while (k-- > 0) {
    sim.step(SIM_DT, w.pump);
    if (w.pump) pumpAssist(sim, SIM_DT, g, S.s.pump); // a giant swing pumps harder (js/move/circus.js)
  }
  S.t += dt;
  R.out.statMax('maxSwingDeg', (Math.abs(sim.live.theta) * 180) / Math.PI);
  const F = sim.P[sim.B[4]];
  const at = S.geo.W(F.x, F.y - F.r);
  if (R.T.acts) {
    // he swings in under the rope from where he took it, he is not there at once
    if (S.ox === undefined) {
      S.ox = b.pos.x - at.x;
      S.oy = b.pos.y - at.y;
      S.oz = b.pos.z - at.z;
    }
    const l = Math.hypot(S.ox, S.oy, S.oz),
      e = l > 1e-4 ? Math.max(0, 1 - Math.max(9, 0) * dt, 1 - (3.5 * dt) / l) : 0;
    S.ox *= e;
    S.oy *= e;
    S.oz *= e;
    at.x += S.ox;
    at.y += S.oy;
    at.z += S.oz;
  }
  b.pos.copy(at);
  S.groundT = sim.bodyGround ? S.groundT + dt : 0;
  if (w.action || w.jump || S.groundT > 1.2) letGo(R);
  else if (S.s.tarzan && (b.pos.x - S.geo.O.x) * S.geo.s.x + (b.pos.z - S.geo.O.z) * S.geo.s.z > 1) {
    const y = R.world.floorAt?.(b.pos.x, b.pos.z, b.pos.y + 0.6);
    if (y != null && b.pos.y - y < 0.3) {
      letGo(R); // a Tarzan rope: his feet come down on the floor on the far side, up onto it if they come in a little low
      b.pos.y = Math.max(b.pos.y, y + 0.02);
    }
  }
}
function letGo(R) {
  const b = R.body,
    S = b.swing,
    sim = S.sim;
  sim.release();
  const com = sim.live.com,
    W = S.geo.W,
    vx = sim.live.vx || 0,
    vy = sim.live.vy || 0;
  const feet = W(com.x, com.y - 0.95);
  if (R.T.acts) {
    const d = feet.distanceTo(b.pos);
    if (d > 0.14) feet.lerp(b.pos, 1 - 0.14 / d);
  }
  b.pos.copy(feet);
  b.vel.set(S.geo.s.x * vx, vy, S.geo.s.z * vx);
  b.yaw = Math.atan2(S.geo.s.x * Math.sign(vx || 1), S.geo.s.z * Math.sign(vx || 1));
  R.toAir();
  b.swing = null;
  b.swungFrom = S.s; // the flying trapeze knows which bar he flew from (js/move/circus.js)
  b.letGoAt = feet.clone();
  b.fromJump = !(S.s.own || S.s.tarzan); // off a trapeze, the giant swing or a Tarzan rope he flies on as thrown: no stop in the air
  const sup = R.world.support(b.pos.x, b.pos.z, b.pos.y + 0.05);
  if (b.pos.y < sup.y) b.pos.y = sup.y;
  R.out.stat('letGos');
  R.emit('release', { what: 'rope', how: 'letgo', speed: b.vel.length() });
  R.move('swing');
}

// ---------------------------------------------------------------- up a round rock
// Up a round rock: it has no edge to hang from. A foot goes on it, the palms go flat on the slope over the head, and he walks up on hands and
// toes, the hips near the rock, until it is flat enough to stand. The rules (slabBy) take the place of the body from here, the
// picture (js/anim/slab.js) the hips and the places of hands and feet.  Everything follows from the act, whose
//   A.rock = { cx, cz, R, h, g0 }   the half ellipsoid (js/parkour.js);  A.from, A.to, A.T, A.ua (the share of the time until he is on it), A.v0, A.foot
// Along the rock: the line from its foot up to its crown straight before him; s: metres of it from the foot on.
const OFF = 0.46,
  STEP = 0.4,
  FLAT = 0.6,
  N = 48; // the hips from the rock while he climbs; how far apart the steps are; the slope (rise over run) he can stand up on
export const endAngle = (R, h) => Math.atan(h / (R * FLAT)); // where it is flat enough: r = R cos, y = h sin of this
const LINES = new WeakMap();
export function lineOf(A) {
  let L = LINES.get(A);
  if (L) return L;
  const { cx, cz, R, h, g0 } = A.rock,
    s = [0];
  for (let i = 1; i <= N; i++) {
    const a = (((i - 0.5) / N) * Math.PI) / 2;
    s.push(s[i - 1] + (Math.hypot(R * Math.sin(a), h * Math.cos(a)) * Math.PI) / 2 / N);
  }
  const dx = Math.sin(A.yaw),
    dz = Math.cos(A.yaw),
    sOf = (a) => {
      const x = clamp(a / (Math.PI / 2), 0, 1) * N,
        i = Math.min(N - 1, Math.floor(x));
      return s[i] + (s[i + 1] - s[i]) * (x - i);
    };
  const angle = (x) => {
    let i = 1;
    while (i < N && s[i] < x) i++;
    return (((i - 1 + clamp((x - s[i - 1]) / (s[i] - s[i - 1]), 0, 1)) / N) * Math.PI) / 2;
  };
  // a point of the line at s: { r (m before the axis), y, tr, ty (unit, up along it), slope (rad) }
  const at = (x) => {
    const a = angle(x),
      tr = -R * Math.sin(a),
      ty = h * Math.cos(a),
      l = Math.hypot(tr, ty) || 1;
    return { r: R * Math.cos(a), y: g0 + h * Math.sin(a), tr: tr / l, ty: ty / l, slope: Math.atan2(ty, -tr) };
  };
  const r0 = Math.hypot(A.from.x - cx, A.from.z - cz),
    s1 = sOf(endAngle(R, h)),
    a0 = Math.asin(clamp((A.from.y + HIP + 0.04 - g0) / h, 0.05, 0.94)),
    sa = Math.max(0.3, Math.min(sOf(a0), s1 - 0.12));
  return (LINES.set(A, (L = { cx, cz, dx, dz, r0, s1, sa, way: s1 - sa, at, R, h, g0 })), L);
}
// where the hips are over the line at a share v of the climb (0 = on the rock, 1 = stands on top of it)
function over(L, v, o) {
  const p = L.at(L.sa + L.way * v * (1.2 - 0.2 * v)),
    k = ease((v - 0.5) / 0.5);
  o.r = p.r + p.ty * OFF * (1 - k);
  o.y = p.y - p.tr * OFF * (1 - k) + (HIP - 0.03) * k;
  return o;
}
const P0 = {},
  P1 = {},
  P2 = {};
// the hips at u (0..1 of the act) → o { r, y }
export function slabHips(A, u, o = {}) {
  const L = lineOf(A),
    ua = A.ua;
  if (u >= ua) return over(L, (u - ua) / (1 - ua), o);
  over(L, 0, P0);
  over(L, 0.04, P1);
  const x = u / ua,
    x2 = x * x,
    x3 = x2 * x,
    t = ua * A.T,
    vr = (P1.r - P0.r) / (0.04 * (1 - ua) * A.T),
    vy = (P1.y - P0.y) / (0.04 * (1 - ua) * A.T),
    a = 2 * x3 - 3 * x2 + 1,
    b = x3 - 2 * x2 + x,
    c = 3 * x2 - 2 * x3,
    d = x3 - x2; // from where he is, with the speed he has, onto the line
  const low = A.v0 < 1.2 ? 0.16 * Math.sin(Math.PI * Math.min(1, x * 1.4)) * (x < 0.714 ? 1 : 0) : 0; // from standing he bends to spring, and leans the hips out to make room for the knee
  o.r = a * L.r0 - b * t * A.v0 + c * P0.r + d * t * vr + (A.v0 < 1.2 ? 0.12 * Math.sin(Math.PI * x) : 0);
  o.y = a * (A.from.y + HIP) + c * P0.y + d * t * vy - low;
  return o;
}
// how far the trunk leans forward (rad): along the slope, upright again at the top
export function slabPitch(A, u) {
  const L = lineOf(A),
    v = clamp((u - A.ua) / (1 - A.ua), 0, 1),
    on = ease(u / A.ua),
    up = ease((v - 0.6) / 0.4),
    slope = L.at(L.sa + L.way * v * (1.2 - 0.2 * v)).slope,
    a = 0.12 + (Math.PI / 2 - slope - 0.17) * on;
  return a + (0.12 - a) * up;
}
// the place of the body: under the hips, as high as they have come
export function slabPath(A, u, p) {
  const L = lineOf(A),
    q = slabHips(A, u, P2),
    y0 = A.from.y + HIP,
    y1 = A.to.y + HIP - 0.03,
    k = clamp((q.y - y0) / Math.max(0.2, y1 - y0), 0, 1);
  p.x = L.cx - L.dx * q.r;
  p.z = L.cz - L.dz * q.r;
  p.y = u >= 1 ? A.to.y : A.from.y + (A.to.y - A.from.y) * k;
  return p;
}
// Where the limbs go. s: along the line; side: + = his left; from, to: the share of the act it bears → { lFoot: [{ s, side, from, to }], rFoot, lHand, rHand }
export function slabHolds(A) {
  const L = lineOf(A),
    ua = A.ua,
    lead = A.foot === 'l' ? 'r' : 'l',
    side = { lFoot: 0.12, rFoot: -0.12, lHand: 0.2, rHand: -0.2 },
    when = (s) => {
      const x = clamp((s - L.sa) / L.way, -1, 1);
      return x <= 0
        ? ua * (1 + Math.max(-0.5, x))
        : ua + ((1 - ua) * (1.2 - Math.sqrt(Math.max(0, 1.44 - 0.8 * x)))) / 0.4;
    }; // the moment the hips are at s
  const first = Math.max(Math.min(0.42, L.s1 - 0.35), L.sa - 0.42),
    n = Math.max(1, Math.round((L.s1 + 0.06 - first) / STEP)),
    d = (L.s1 + 0.06 - first) / n,
    H = { lFoot: [], rFoot: [], lHand: [], rHand: [] },
    o = { l: 'r', r: 'l' };
  const near = (i) => 0.12 - 0.34 * ease(i / n); // low down a foot comes onto the rock under the hips, the last one before them: a step
  let f = lead;
  for (let i = 0; i <= n; i++, f = o[f]) {
    const s = first + i * d;
    H[f + 'Foot'].push({
      s,
      side: side[f + 'Foot'],
      from: i === 0 ? ua * 0.86 : when(s + near(i)),
      to: i >= n - 1 ? 2 : when(s + near(i) + 1.35 * d),
    });
  }
  let h = o[lead];
  for (let i = 0; ; i++, h = o[h]) {
    const s = Math.max(first + 0.95, L.sa + 0.5) + i * d;
    if (i > 1 && s > L.s1 + 0.3) break;
    H[h + 'Hand'].push({
      s: Math.min(s, L.s1 + 0.42),
      side: side[h + 'Hand'],
      from: i === 0 ? ua * 0.92 : i === 1 ? ua * 1.08 : when(s - 0.62),
      to: when(s - 0.62 + 1.4 * d),
    });
  }
  // a limb bears only while it reaches: the arm from the shoulder, the leg from the hip; and it needs a moment from one place to the next
  const gap = 0.17 / A.T;
  for (const [k, q] of Object.entries(H)) {
    const hand = k.endsWith('Hand'),
      most = hand ? 0.58 : 0.86,
      far = (u, e) => {
        const p = L.at(e.s),
          h = slabHips(A, u, P2),
          a = hand ? slabPitch(A, u) : 0,
          r = h.r - (hand ? 0.46 * Math.sin(a) : 0),
          y = h.y + (hand ? 0.46 * Math.cos(a) : 0);
        return Math.hypot(r - p.r, y - p.y) > most;
      };
    for (const e of q) {
      if (e.to > 1) continue;
      if (hand) {
        while (e.s > L.sa + 0.1 && far(e.from, e)) e.s -= 0.04;
        while (e.from < 0.9 && far(e.from, e)) e.from += 0.01;
        e.to = Math.max(e.to, e.from + 0.1);
      }
      let u = Math.max(0, e.from);
      while (u < e.to && !far(u, e)) u += 0.01;
      e.to = u;
    }
    if (hand) H[k] = q.filter((e) => e.to - e.from > 0.1 / A.T && e.from < 0.75);
    for (let i = 1; i < H[k].length; i++) {
      const a = H[k][i - 1],
        e = H[k][i];
      a.to = Math.min(a.to, Math.max(a.from + 0.05, e.from - gap));
      if (e.from - a.to < gap) e.from = Math.min(0.94, a.to + gap);
    }
  }
  return H;
}
