// Spider mode: swinging through the trees on a line from the wrist. Rules only: no DOM, no meshes, runs in plain node.
// The idea, and the way a held button goes from swing to swing (a one-way line that takes up slack and is reeled in over the
// low point, a push along the arc, a lift on the way up, waiting before the next throw), follow the web swinging of
// earthtojake/2.5d (MIT, Copyright (c) 2026 Thompson Labs LLC, CREDITS.md). Written anew for trees, hills and this body.
//
//   intent.web   the swing button is held. Hold it and he leaps, throws, swings, lets go and throws again; let go and he flies.
//   body.state 'web' while a line holds him: body.web = { a: where it holds, c: the middle of the arc, len, want, age, hand: 'l' | 'r' }
//   body.flew    in the air on such a flight (then this file moves him, not the jumps of js/move/athlete.js), until he lands
//   events       web { on: true | false, at: Vector3, hand, speed }, and the usual jump, land, roll
//
// The middle of the arc is not the tree: it lies over the way he goes, level with the place where the line holds, so that he
// swings past the trunk and not into it. A game, like the rest of Move mode: no body and no branch could do this.
import * as THREE from 'three';
import { trunkRadius } from '../th-model.js';
import { FOOTED, MOVE, SCRIPTED, clamp, hsp } from './common.js';
import { surfaceOf } from './events.js';
import { tryGrabOrClimb } from './traverse.js';

export const WEB = {
  g: 15,
  dive: 1.8, // m/s² on a line and between lines (× the gravity dial); × while he dives
  grip: 1.95,
  clear: 1.5, // m: the hand over the feet; the feet over the ground at the low point
  reach: 36,
  up: [4.5, 17],
  least: 4.5, // m: the longest line; how far over the hand it may hold; the shortest one at the low point
  leap: [7.2, 8.4], // m/s forward and up, off the ground
  cruise: 14.5,
  drift: 12,
  push: 7,
  most: 21, // m/s with the stick forward, without; m/s² along the arc; the fastest of all
  turn: 1.75,
  flyTurn: 1.5, // rad/s
  ceiling: 13, // m over the ground: higher than this he first falls a little
  catch: 95, // m/s²: the most a line pulls, so that a fall rounds into the arc
  letGo: 0.78,
  lift: [1.6, 0.7], // rad past the low point; m/s up and along on letting go
};
export const MORE = { places: null }; // other things a line holds on: js/move/climb-skin.js puts the rock here
const V = new THREE.Vector3(),
  G = new THREE.Vector3(),
  D = new THREE.Vector3(),
  AT = { x: 0, z: 0, r: 0 },
  SUP = { y: 0, surf: null },
  P0 = { x: 0, z: 0 };
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- the trees
// every trunk round (x, z) that is tall enough, the modelled ones and the forest's: fn(tree, foot height, usable height, at(h) → AT)
function eachTree(W, x, z, reach, fn) {
  for (const t of W.trunks) {
    if (t.f || t.top < 7 || (t.x - x) ** 2 + (t.z - z) ** 2 > reach * reach) continue;
    fn(t.rec.id, t.base, t.top, (h) => {
      AT.x = t.x;
      AT.z = t.z;
      AT.r = trunkRadius(t.A, clamp(h, 0, t.top));
      return AT;
    });
  }
  const F = W.src.site()?.forest;
  if (F)
    for (const t of F.near(x, z, reach))
      if (t.H > 7 && t.r > 0.06) fn('f' + t.id, t.y, t.H * 0.76, (h) => F.at(t, h, AT));
}
function rotate(v, a) {
  const s = Math.sin(a),
    c = Math.cos(a),
    x = v.x * c + v.z * s;
  v.z = v.z * c - v.x * s;
  v.x = x;
} // as a yaw grows
// the way he wants to go: the stick, else the way he flies, else the way he faces
function heading(b, w, o) {
  if (w.mag > 0.2) return o.set(w.v.x, 0, w.v.z).normalize();
  if (w.look != null) return o.set(Math.sin(w.look), 0, Math.cos(w.look));
  return hsp(b.vel) > 2 ? o.set(b.vel.x, 0, b.vel.z).normalize() : o.set(Math.sin(b.yaw), 0, Math.cos(b.yaw));
}
const lowest = (W, x, z, dir, far) => {
  let y = -Infinity;
  for (let k = 0; k <= far; k += 2) y = Math.max(y, W.terrainY(x + dir.x * k, z + dir.z * k));
  return y;
}; // the highest ground along the way

// Steep terrain cliff faces & ridges: scan forward fan rays so Spider mode web-slings off cliffs everywhere,
// even on sites whose cliffs come from the heightmap rather than world.skins.
const CLIFF_ANGLES = [0, 0.28, -0.28, 0.58, -0.58, 0.9, -0.9, 1.25, -1.25];
const CLIFF_DISTS = [6, 12, 18, 25, 33, 42];
function eachCliff(W, x, y, z, dir, fn) {
  if (!W.terrainY) return;
  const eps = 1.1;
  for (let ai = 0; ai < CLIFF_ANGLES.length; ai++) {
    const a = CLIFF_ANGLES[ai],
      ca = Math.cos(a),
      sa = Math.sin(a),
      rx = dir.x * ca + dir.z * sa,
      rz = dir.z * ca - dir.x * sa;
    for (let di = 0; di < CLIFF_DISTS.length; di++) {
      const dist = CLIFF_DISTS[di],
        qx = x + rx * dist,
        qz = z + rz * dist,
        ty = W.terrainY(qx, qz);
      if (!Number.isFinite(ty) || ty < y + WEB.up[0] - 0.8) continue;
      // Local slope gradient to confirm this is a real cliff wall / steep ridge rather than gently rolling meadow
      const gx = (W.terrainY(qx + eps, qz) - W.terrainY(qx - eps, qz)) / (2 * eps),
        gz = (W.terrainY(qx, qz + eps) - W.terrainY(qx, qz - eps)) / (2 * eps),
        slope = Math.hypot(gx, gz);
      const highRim = ty - y > 8.5 && slope > 0.28;
      if (slope < 0.48 && !highRim) continue;
      // Anchor on the cliff wall/lip at an ideal swing height, nudged slightly off the rock face toward the player
      const ay = clamp(ty - 0.3, y + WEB.up[0], y + WEB.up[1] + 3);
      const nx = slope > 0.05 ? -gx / slope : -rx,
        nz = slope > 0.05 ? -gz / slope : -rz;
      fn(qx + nx * 0.45, ay, qz + nz * 0.45, slope);
    }
  }
}

// Where the next line holds: ahead, a little to one side, high, and not twice on the same tree. → { id, a, ahead, side, floor } or null
export function pick(R, dir, lift = 0, trees = true) {
  const b = R.body,
    W = R.world,
    x = b.pos.x,
    z = b.pos.z,
    y = b.pos.y + lift + WEB.grip,
    speed = hsp(b.vel),
    best = { cost: Infinity },
    run = 10.5 + 0.2 * speed,
    was = b.lastWeb,
    cliffReach = Math.max(WEB.reach, 46);
  if (MORE.places)
    MORE.places(R, dir, y, (p, free, cost) => {
      // on rock: anywhere ahead and above, best at an edge, and not through it
      const dx = p.x - x,
        dz = p.z - z,
        ahead = dx * dir.x + dz * dir.z,
        side = dx * dir.z - dz * dir.x,
        up = p.y - y,
        off = Math.abs(side),
        c =
          ((ahead - Math.min(run, free * 0.6)) / 6) ** 2 +
          ((off - 4.5) / (off < 4.5 ? 4 : 7)) ** 2 +
          ((up - 12) / 7) ** 2 +
          cost +
          (was && Math.hypot(p.x - was.x, p.z - was.z) < 3 ? 3 : 0) +
          (was && side * was.side > 0 ? 0.4 : 0);
      if (ahead < 1.5 || up < WEB.up[0] || Math.hypot(ahead, off, up) > cliffReach || c >= best.cost) return;
      const floor = lowest(W, x, z, dir, Math.min(free, 2 * ahead));
      if (p.y - floor - WEB.grip - WEB.clear < WEB.least) return;
      Object.assign(best, { cost: c, id: 'rock', ahead, side, floor, r: 0, x: p.x, y: p.y, z: p.z });
    });
  eachCliff(W, x, y, z, dir, (cx, cy, cz, slope) => {
    const dx = cx - x,
      dz = cz - z,
      ahead = dx * dir.x + dz * dir.z,
      side = dx * dir.z - dz * dir.x,
      up = cy - y,
      off = Math.abs(side);
    if (ahead < 2.0 || up < WEB.up[0] || Math.hypot(ahead, off, up) > cliffReach) return;
    const steepBonus = -Math.min(1.1, (slope - 0.45) * 0.7);
    const c =
      ((ahead - run) / 7) ** 2 +
      ((off - 5.5) / (off < 5.5 ? 4.5 : 8)) ** 2 +
      ((up - 12) / 7) ** 2 +
      steepBonus +
      (was && Math.hypot(cx - was.x, cz - was.z) < 3.8 ? 3.5 : 0) +
      (was && side * was.side > 0 ? 0.35 : 0);
    if (c >= best.cost) return;
    const floor = Math.min(
      b.pos.y,
      W.terrainY(x + dir.x * Math.min(12, ahead * 0.6), z + dir.z * Math.min(12, ahead * 0.6)),
    );
    if (cy - floor - WEB.grip - WEB.clear < WEB.least) return;
    Object.assign(best, { cost: c, id: 'cliff', ahead, side, floor, r: 0, x: cx, y: cy, z: cz });
  });
  if (trees)
    eachTree(W, x, z, WEB.reach, (id, foot, H, at) => {
      const h = Math.min(H, y + WEB.up[1] - foot);
      if (h < 5) return;
      const q = at(h),
        dx = q.x - x,
        dz = q.z - z,
        ahead = dx * dir.x + dz * dir.z,
        side = dx * dir.z - dz * dir.x,
        up = foot + h - y,
        off = Math.abs(side); // side: positive = to his left
      if (ahead < 3.5 || ahead > 30 || off > 22 || up < WEB.up[0] || Math.hypot(ahead, off, up) > WEB.reach) return;
      let cost =
        ((ahead - run) / 6) ** 2 +
        ((off - 4.5) / (off < 4.5 ? 3 : 6)) ** 2 +
        ((up - 11) / 6) ** 2 +
        (was && was.id === id ? 4 : 0) +
        (was && side * was.side > 0 ? 0.5 : 0);
      if (cost >= best.cost) return;
      const floor = lowest(W, x, z, dir, Math.min(26, 2 * ahead));
      if (foot + h - floor - WEB.grip - WEB.clear < WEB.least) return;
      Object.assign(best, { cost, id, ahead, side, floor, r: q.r, x: q.x, y: foot + h, z: q.z });
    });
  if (!best.id) return null;
  const d = Math.hypot(best.x - x, best.z - z) || 1;
  return {
    ...best,
    a: new THREE.Vector3(best.x - ((best.x - x) / d) * best.r, best.y, best.z - ((best.z - z) / d) * best.r),
  };
}

// Between the trunks: how fast to turn (rad/s, as the yaw) so that the way ahead is free. Also keeps him on the map.
const LOOKS = [0, 0.13, -0.13, 0.27, -0.27, 0.43, -0.43, 0.62, -0.62, 0.85, -0.85, 1.2, -1.2],
  FREE = new Float64Array(LOOKS.length),
  ROCK = new Float64Array(LOOKS.length);
function thread(W, b) {
  const sp = hsp(b.vel);
  if (sp < 3) return 0;
  const far = clamp(sp * 1.15, 6, 18),
    dx = b.vel.x / sp,
    dz = b.vel.z / sp,
    y = b.pos.y + 1,
    B = W.src.site().bounds;
  FREE.fill(far);
  eachTree(W, b.pos.x, b.pos.z, far + 2, (id, foot, H, at) => {
    if (y < foot - 1 || y > foot + H) return;
    const q = at(clamp(y - foot, 0, H)),
      X = q.x - b.pos.x,
      Z = q.z - b.pos.z,
      r = q.r + 0.7;
    for (let i = 0; i < LOOKS.length; i++) {
      const s = Math.sin(LOOKS[i]),
        c = Math.cos(LOOKS[i]),
        ux = dx * c + dz * s,
        uz = dz * c - dx * s,
        f = X * ux + Z * uz;
      if (f > 0 && f < FREE[i] && Math.abs(X * uz - Z * ux) < r) FREE[i] = f;
    }
  });
  if (W.skins?.length) {
    // and round rock, when a little to the side is enough; a wall he flies straight at is where he lands (js/move/climb-skin.js)
    let round = false;
    for (let i = 0; i < LOOKS.length; i++) {
      const s = Math.sin(LOOKS[i]),
        c = Math.cos(LOOKS[i]);
      ROCK[i] = Math.max(0, W.clearWay(b.pos.x, b.pos.y + 0.4, b.pos.z, dx * c + dz * s, dz * c - dx * s, far + 1) - 1);
      if (!i && ROCK[0] >= far) break;
      if (Math.abs(LOOKS[i]) < 0.5 && ROCK[i] >= far) round = true;
    }
    if (round) for (let i = 0; i < LOOKS.length; i++) FREE[i] = Math.min(FREE[i], ROCK[i]);
  }
  if (B)
    for (let i = 0; i < LOOKS.length; i++) {
      const s = Math.sin(LOOKS[i]),
        c = Math.cos(LOOKS[i]),
        ux = dx * c + dz * s,
        uz = dz * c - dx * s,
        m = 5,
        f = Math.min(
          ux > 0 ? (B.x1 - m - b.pos.x) / ux : (B.x0 + m - b.pos.x) / ux || Infinity,
          uz > 0 ? (B.z1 - m - b.pos.z) / uz : (B.z0 + m - b.pos.z) / uz || Infinity,
        );
      if (f < 24) FREE[i] = Math.min(FREE[i], far * clamp(f / 24, 0, 1));
    }
  if (FREE[0] >= far) return 0;
  let k = 0,
    most = -Infinity;
  for (let i = 0; i < LOOKS.length; i++) {
    const v = (FREE[i] / far) * 1.8 - Math.abs(LOOKS[i]) * 0.75;
    if (v > most) {
      most = v;
      k = i;
    }
  }
  return clamp(LOOKS[k] * (3 + 6 * (1 - FREE[0] / far)), -3.4, 3.4);
}
// moves the body one step, round trunks and things; → what it stands over
function travel(R, dt) {
  const b = R.body,
    W = R.world,
    F = W.src.site()?.forest,
    y0 = b.pos.y,
    B = W.src.site()?.bounds;
  if (B) {
    const most = (m) => 1 + 3 * Math.max(0, m - 1.2);
    b.vel.x = clamp(b.vel.x, -most(b.pos.x - B.x0), most(B.x1 - b.pos.x));
    b.vel.z = clamp(b.vel.z, -most(b.pos.z - B.z0), most(B.z1 - b.pos.z));
  } // the end of the land slows him over the last metres, it is no wall
  b.pos.addScaledVector(b.vel, dt);
  P0.x = b.pos.x;
  P0.z = b.pos.z;
  W.pushOutTrunks(b.pos);
  if (F && !W.real) F.push(b.pos, MOVE.bodyR);
  const px = b.pos.x - P0.x,
    pz = b.pos.z - P0.z,
    p = Math.hypot(px, pz);
  if (p > 1e-5) {
    const n = (b.vel.x * px + b.vel.z * pz) / p;
    if (n < 0) {
      const s0 = hsp(b.vel);
      b.vel.x -= (n * px) / p;
      b.vel.z -= (n * pz) / p;
      const s1 = hsp(b.vel);
      if (s1 > 0.2) {
        const k = Math.max(1, (s0 * 0.85) / s1);
        b.vel.x *= Math.min(k, 4);
        b.vel.z *= Math.min(k, 4);
      }
    }
  } // round it, with most of the speed
  W.keepOnTile(b.pos, b.vel);
  W.collideObs(b.pos, b.vel, MOVE.bodyH);
  return W.support(b.pos.x, b.pos.z, Math.max(y0, b.pos.y) + 0.08, undefined, SUP);
}
function face(b, w, dt) {
  b.bank = (b.bank || 0) * Math.exp(-5 * dt);
  b.lean = 0;
  b.squat = 0;
  b.fwdA = b.latA = 0;
  if (w.look != null) b.yaw += angle(w.look - b.yaw) * Math.min(1, 12 * dt);
  else if (hsp(b.vel) > 1.5) b.yaw += angle(Math.atan2(b.vel.x, b.vel.z) - b.yaw) * Math.min(1, 7 * dt);
}

// ---------------------------------------------------------------- one step. → true when this file has moved the body
export function step(R, dt, w) {
  const b = R.body,
    hold = !!w.web && !w.crouch,
    fresh = hold && !b.webHeld;
  b.webHeld = hold;
  if (b.webT > 0) b.webT -= dt;
  if (fresh && b.state === 'air') b.webT = Math.min(b.webT || 0, 0);
  if (b.state === 'web') {
    swing(R, dt, w, hold);
    return true;
  }
  if (b.state === 'air') {
    if (hold && !(b.webT > 0) && (b.flew || fresh || b.vel.y < 1)) {
      b.flew = true;
      if (cast(R, w)) {
        swing(R, dt, w, hold);
        return true;
      }
    }
    if (!b.flew) return false;
    fly(R, dt, w);
    return true;
  }
  b.flew = false;
  if (!hold || SCRIPTED.has(b.state) || b.webT > 0) return false;
  if (b.state === 'climb') {
    const c = b.climb;
    D.set(b.pos.x - c.t.x, 0, b.pos.z - c.t.z).normalize();
    b.climb = null;
    R.emit('release', { what: 'trunk', how: 'kick', speed: WEB.leap[0] });
    off(R, D);
    return true;
  }
  if (!FOOTED.has(b.state)) return false;
  heading(b, w, D);
  if (!pick(R, D, 2.5)) {
    b.webT = 0.3;
    if (fresh) R.emit('hint', { key: 'web' });
    return false;
  }
  off(R, D);
  return true;
}
function off(R, dir) {
  // up and away, off the ground or a trunk
  const b = R.body,
    go = Math.max(WEB.leap[0], Math.min(hsp(b.vel), 10));
  b.prep = b.plant = b.absorb = null;
  b.autoCrouch = b.slip = b.scramble = false;
  R.toAir();
  b.settled = false;
  b.lift = 0;
  b.flew = true;
  b.fromJump = false;
  b.coyote = 0;
  b.webT = 0.3;
  b.vel.set(dir.x * go, WEB.leap[1], dir.z * go);
  b.takeoff = Math.sin(b.ph) >= 0 ? 'l' : 'r';
  R.emit('jump', { vy: b.vel.y, speed: go, run: true, short: false });
  R.out.stat('jumps');
}
// ---- a line goes out
function cast(R, w) {
  const b = R.body,
    dir = heading(b, w, D),
    t = pick(R, dir, 0, b.pos.y - R.world.terrainY(b.pos.x, b.pos.z) <= WEB.ceiling);
  if (!t) {
    b.webT = 0.1;
    return false;
  }
  const ahead = clamp(t.ahead, 5, 17),
    c = new THREE.Vector3(b.pos.x + dir.x * ahead, t.a.y, b.pos.z + dir.z * ahead),
    len = Math.hypot(ahead, t.a.y - b.pos.y - WEB.grip);
  b.web = {
    a: t.a,
    c,
    len,
    want: clamp(t.a.y - t.floor - WEB.grip - WEB.clear, WEB.least, len + 7),
    age: 0,
    hand: t.side > 0 ? 'l' : 'r',
    pull: 0,
  };
  b.lastWeb = { id: t.id, side: t.side, x: t.x, z: t.z };
  b.state = 'web';
  b.surf = null;
  const sp = hsp(b.vel);
  if (sp > 0.5) {
    const k = clamp(angle(Math.atan2(dir.x, dir.z) - Math.atan2(b.vel.x, b.vel.z)), -0.5, 0.5);
    rotate(b.vel, k);
  }
  R.emit('web', { on: true, at: t.a.clone(), hand: b.web.hand, speed: b.vel.length() });
  return true;
}
// ---- on it
function swing(R, dt, w, hold) {
  const b = R.body,
    L = b.web,
    gf = R.gf,
    v = b.vel;
  L.age += dt;
  L.foot = (L.foot || 0) - dt;
  b.airT = (b.airT || 0) + dt;
  const sup = travel(R, dt);
  v.y -= WEB.g * gf * dt;
  // the whole arc turns with the stick, and round a trunk in the way
  let turn = thread(R.world, b);
  if (w.mag > 0.2) {
    const e = angle(Math.atan2(w.v.x, w.v.z) - Math.atan2(v.x, v.z));
    turn = clamp(
      turn + clamp(e * 2.4, -WEB.turn, WEB.turn) * w.mag * (turn ? 0.45 * Math.max(0, 1 - Math.abs(turn) / 2) : 1),
      -3.4,
      3.4,
    );
  }
  V.set(L.c.x - b.pos.x, 0, L.c.z - b.pos.z);
  rotate(V, turn * dt);
  L.c.x = b.pos.x + V.x;
  L.c.z = b.pos.z + V.z;
  rotate(v, turn * dt);
  b.bank = clamp((b.bank || 0) + turn * 0.02, -0.5, 0.5);
  // taut: reeled in so far that the low point clears the ground, the speed out of the circle turned into speed along it
  const more = L.want - L.len;
  if (more < 0) L.len = Math.max(L.want, L.len - clamp(-more * 3, 0.8, 13) * dt);
  else if (v.y < 0) L.len += Math.min(more, 5 * dt); // paid out while he comes down from high up
  if (v.y > 0 && L.want > L.len - 2) L.want = Math.max(WEB.least, L.want - 0.6 * dt);
  G.set(b.pos.x - L.c.x, b.pos.y + WEB.grip - L.c.y, b.pos.z - L.c.z);
  const d = G.length() || 1;
  G.multiplyScalar(1 / d);
  L.pull *= Math.exp(-9 * dt);
  if (d > L.len) {
    const o = Math.min(v.dot(G), WEB.catch * dt),
      sp = v.length();
    if (d - L.len > 0.5) L.len = d - 0.5;
    b.pos.addScaledVector(G, -Math.min(d - L.len, 0.03));
    if (o > 0) {
      v.addScaledVector(G, -o);
      const t = v.length(),
        want = Math.sqrt(t * t + 0.85 * (sp * sp - t * t));
      if (t > 0.5) v.multiplyScalar(Math.min(want, sp) / t);
    }
    L.pull = Math.min(1, L.pull + 10 * dt);
    // the push along the arc
    const s = v.length(),
      to = w.mag > 0.2 ? WEB.cruise : WEB.drift;
    if (s > 0.5) v.multiplyScalar(1 + (clamp((to - s) * 1.4, s > to + 2 ? -4 : 0, WEB.push) * dt) / s);
  }
  // the ground ahead: the arc flattens before it comes too near, on a hillside too
  let low = 0;
  for (const t of [0.05, 0.12, 0.2, 0.28, 0.45, 0.65])
    low = Math.max(
      low,
      (R.world.terrainY(b.pos.x + v.x * t, b.pos.z + v.z * t) + 0.9 - b.pos.y - v.y * t) / (0.3 + t * t * 0.5),
    );
  if (low > 0) v.y += Math.min(low, 100) * dt;
  const s = v.length();
  if (s > WEB.most) v.multiplyScalar(WEB.most / s);
  face(b, w, dt);
  R.out.statMax('maxAir', b.airT);
  if (b.pos.y > b.peakY) b.peakY = b.pos.y;
  if (b.pos.y <= sup.y + 0.02) {
    // a foot touches: off it again, or that is the landing
    if (!hold || hsp(v) < 4) return land(R, sup);
    b.pos.y = Math.min(sup.y + 0.02, b.pos.y + 0.025 + 0.14 * Math.max(0, sup.y - b.pos.y - 0.08));
    const e = 0.4,
      W = R.world,
      gx = (W.terrainY(b.pos.x + e, b.pos.z) - W.terrainY(b.pos.x - e, b.pos.z)) / (2 * e),
      gz = (W.terrainY(b.pos.x, b.pos.z + e) - W.terrainY(b.pos.x, b.pos.z - e)) / (2 * e),
      nn = 1 + gx * gx + gz * gz,
      into = (Math.min(0, v.y - v.x * gx - v.z * gz) / nn) * Math.min(1, 22 * dt); // along the bank, not into it
    v.x += gx * into;
    v.z += gz * into;
    v.y -= into;
    const up = Math.max(
      2.5,
      Math.min(12, (R.world.terrainY(b.pos.x + v.x * 0.15, b.pos.z + v.z * 0.15) - sup.y) / 0.15),
    );
    if (v.y < up) {
      v.y = Math.min(up, v.y + 1.5);
      if (!(L.foot > 0))
        R.emit('footstep', { foot: L.hand, speed: hsp(v), surface: surfaceOf(sup.surf), state: 'web' });
      L.foot = 0.3;
    }
  }
  const sp = hsp(v) || 1,
    past = Math.atan2(((b.pos.x - L.c.x) * v.x) / sp + ((b.pos.z - L.c.z) * v.z) / sp, L.c.y - b.pos.y - WEB.grip); // the angle on the arc; positive = beyond the low point
  if ((!hold && L.age > 0.12) || past > WEB.letGo || (past > 0.35 && v.y > 0 && s < 5) || L.age > 4)
    letGo(R, hold, past);
}
function letGo(R, hold, past) {
  const b = R.body,
    L = b.web,
    v = b.vel,
    sp = hsp(v) || 1,
    good = L.age > 0.5 && past > 0.1 ? 1 : 0;
  v.y += WEB.lift[0] * good;
  v.x += (v.x / sp) * WEB.lift[1] * good;
  v.z += (v.z / sp) * WEB.lift[1] * good;
  b.web = null;
  b.state = 'air';
  b.flew = true;
  b.airT = 0;
  b.webT = hold ? clamp((v.y / (WEB.g * R.gf)) * 1.15, 0.12, 0.9) : 0;
  R.emit('web', { on: false, at: L.a, hand: L.hand, speed: v.length() });
  if (good) R.move('swing');
}
// ---- between two lines, and after the last
function fly(R, dt, w) {
  const b = R.body,
    v = b.vel;
  v.y -= WEB.g * R.gf * (w.crouch ? WEB.dive : 1) * dt;
  b.airT += dt;
  let turn = thread(R.world, b),
    sp = hsp(v);
  if (w.mag > 0.2) {
    const e = angle(Math.atan2(w.v.x, w.v.z) - Math.atan2(v.x, v.z));
    if (sp < 3 || Math.abs(e) > 2.4) {
      v.x += w.v.x * 14 * dt;
      v.z += w.v.z * 14 * dt;
    } else turn = clamp(turn + clamp(e * 2.4, -WEB.flyTurn, WEB.flyTurn) * w.mag, -3, 3);
  }
  rotate(v, turn * dt);
  b.bank = clamp((b.bank || 0) + turn * 0.015, -0.4, 0.4);
  if (v.length() > WEB.most) v.multiplyScalar(WEB.most / v.length());
  const sup = travel(R, dt);
  face(b, w, dt);
  if (b.pos.y > b.peakY) b.peakY = b.pos.y;
  R.out.statMax('maxAir', b.airT);
  if (w.action && tryGrabOrClimb(R, w, R.T.air.reach, true)) {
    b.flew = false;
    return;
  }
  if (b.pos.y <= sup.y) {
    if (v.y > 0 && b.airT < 0.15) b.pos.y = sup.y;
    else land(R, sup);
  } else if (hold0(b) && b.vel.y < 0 && b.pos.y - sup.y < 4.5) b.webT = 0; // low: the next line now
}
const hold0 = (b) => b.webHeld;
// Down: into a roll when he is fast, else onto his feet. In this mode no fall is too high.
function land(R, sup) {
  const b = R.body,
    L = R.T.land,
    vy = Math.max(0, -b.vel.y),
    sp = hsp(b.vel),
    airT = b.airT || 0,
    surf = sup.surf,
    drop = (vy * vy) / (2 * 9.81),
    fast = vy > 7 || sp > 8;
  if (b.web) R.emit('web', { on: false, at: b.web.a, hand: b.web.hand, speed: b.vel.length() });
  b.web = null;
  b.flew = false;
  b.webT = 0.12;
  b.pos.y = sup.y;
  b.floorY = sup.y;
  b.settled = true;
  b.lift = 0;
  b.surf = surf;
  b.vel.y = 0;
  b.fromJump = false;
  b.jumpBuf = 0;
  b.cut = 0;
  if (surf?.compId) R.out.use(surf.compId);
  const f = sp > 0.5 ? D.set(b.vel.x / sp, 0, b.vel.z / sp) : D.set(Math.sin(b.yaw), 0, Math.cos(b.yaw)),
    out = clamp(sp * 0.8, fast ? 3 : 0, 7.5);
  R.lastLanding = { drop, vy, gf: R.gf, onNet: !!surf?.net, fall: b.peakY - sup.y };
  const tell = (how) =>
    R.emit('land', { how, drop: Math.min(drop, 3), vy: Math.min(vy, 8), speed: sp, surface: surfaceOf(surf), airT });
  if (fast) {
    b.state = 'roll';
    b.absorb = null;
    b.act = { t: 0, T: L.rollT, vOut: f.clone().multiplyScalar(out) };
    b.yaw = Math.atan2(f.x, f.z);
    tell('roll');
    R.emit('roll', { speed: out, T: L.rollT });
    R.move('roll');
    return;
  }
  b.vel.set(f.x * out, 0, f.z * out);
  b.state = R.footState(surf);
  tell('feet');
  if (R.T.pace)
    b.absorb = {
      t: 0,
      T: L.absorbT + L.absorbPer * Math.min(drop, 2),
      depth: Math.min(L.depthMax, L.depth + L.perDrop * Math.min(drop, 2)),
    };
}
