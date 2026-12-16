// On rock: in spider mode on hands and feet as fast as he runs, on foot slowly from hold to hold. Rules only: no DOM, no meshes,
// runs in plain node. The rock is asked through world.skins (js/move/skin.js, swarm/moves/CONTRACT.md); without any, nothing of
// this file runs. js/move/rules.js calls step() first in every step: true = this file has moved the body.
//
//   body.state 'skin'   body.skin = { who 'spider' | 'foot', p the middle of the body (the hips), n out of the rock, f the way the head points,
//                       l his left, g what "up on the stick" means here, q the nearest rock, d how far it is, v his speed, limbs (js/move/climb-holds.js),
//                       tired 0..1, leap (a jump to another hold), slip (he slides), landing (just come down on it), bridge (a wall on each side) }
//   body.pos            the feet, as everywhere: the hips less 0.95 m; where the rock lies flat, the rock under him. No step of it is ever a leap
//   events              grab { what: 'rock', who }, release { what: 'rock', how: 'kick' | 'drop' | 'throw' | 'slip' | 'top' | 'ground' | 'lost' },
//                       hold { limb, kind, hold, at }, tire { on }, breath { hard 0..1 }, zip { at }
//
// The stick: up is up the screen. Seen from the camera's side the way up the screen along a surface with normal n is n × right,
// which is forward on flat ground, up on a wall, and back overhead under a roof. While the stick is held that way goes with the
// surface round edges, so that a run over a top or round a corner stays one push in one direction.
import * as THREE from 'three';
import { FOOTED, MOVE, clamp, hsp } from './common.js';
import { paceOf } from './athlete.js';
import { WEB, MORE } from './web.js';
import { mantleBy } from './traverse.js';
import {
  nearRock,
  rayRock,
  inRock,
  startLimbs,
  spiderLimbs,
  climberLimbs,
  surge,
  swingIn,
  feetIn,
  air,
  grip,
  stretch,
  smooth,
} from './climb-holds.js';

export const CLIMB = {
  high: 0.95, // m: the hips over the feet
  steep: 0.62, // a normal with less up in it than this is a wall (over 52 degrees)
  spider: { h: 0.33, crawl: 3, run: 7.2, acc: 42, turn: 135, push: 3.2, n: 13, face: 9 }, // off the rock (m); m/s without and with Run; m/s² along and across; how fast he turns to the surface (1/s) and to his way (rad/s)
  foot: { h: 0.3, low: 0.6, slow: 0.4, fast: 0.9, acc: 5.5, turn: 14, push: 0.6, n: 5, face: 2 },
  jump: { out: 4.6, up: 4.2, along: 5.4 }, // m/s off the rock in spider mode
  kick: { out: 2.7, up: 2.2 }, // on foot
  dyno: [0.8, 1.9], // m: how far a jump to another hold goes
  leap: { wind: 0.18, again: 0.7, cost: 0.22, spent: 0.72 }, // s down into the knees first, s on the new hold before the next one; how much each takes out of him, and how tired he may be for one
  tire: 8,
  rest: 5,
  over: -0.26,
  blank: 0.2, // s hanging until he slips, s to have it back; from this much overhang, or with holds worse than this
  zip: { far: 26, speed: 19, acc: 75, tap: 0.22 },
};
const { sin, cos, abs, max, min, sqrt, hypot, PI } = Math,
  v3 = () => new THREE.Vector3(),
  Y = new THREE.Vector3(0, 1, 0);
const V = v3(),
  T = v3(),
  U = v3(),
  G = v3(),
  X = v3(),
  D = v3(),
  N = v3(),
  WANT = v3(),
  WAS = v3(),
  HIT = {},
  AT = {},
  SUP = { y: 0, surf: null }; // scratch. D: the wish on the surface; N: the way out of the rock, over a body's length
const wrap = (a) => Math.atan2(sin(a), cos(a));
const flat = (v, n) => v.addScaledVector(n, -v.dot(n)); // what of v lies along the surface
const turnOf = (a, b, n) => Math.atan2(V.crossVectors(a, b).dot(n), a.dot(b)); // the angle from a to b round n
function spin(v, n, a) {
  V.crossVectors(n, v);
  const c = cos(a),
    s = sin(a),
    k = n.dot(v) * (1 - c);
  return v.set(v.x * c + V.x * s + n.x * k, v.y * c + V.y * s + n.y * k, v.z * c + V.z * s + n.z * k);
}
const yawOf = (w) => Math.atan2(w.v.x, w.v.z) + Math.atan2(w.x, w.y); // where the camera looks, from the stick and what it means in the world

// ---------------------------------------------------------------- the stick
export function upScreen(o, n, yaw) {
  // the way up the screen along the surface n
  const rx = -cos(yaw),
    rz = sin(yaw);
  o.set(n.y * rz, n.z * rx - n.x * rz, -n.y * rx);
  let l = o.length(); // n × right
  if (o.y < 0 && abs(n.y) < 0.6) o.multiplyScalar(-1); // seen through the rock: up is still up
  if (l < 0.3) {
    o.addScaledVector(flat(T.copy(Y), n), 0.4);
    l = o.length();
  }
  return l < 1e-4 ? flat(o.set(sin(yaw), 0, cos(yaw)), n).normalize() : o.multiplyScalar(1 / l);
}
function stickOn(s, w, dt) {
  // keeps s.g, and → D: the wish along the surface, length 0..1
  if (w.mag < 0.12) {
    s.idle += dt;
    return D.set(0, 0, 0);
  }
  const a = Math.atan2(w.x, w.y),
    rested = s.idle > 0.1,
    fresh = rested || s.stick === null || abs(wrap(a - s.stick)) > 0.7;
  upScreen(U, s.n, yawOf(w));
  const e = turnOf(s.g, U, s.n);
  const yaw = yawOf(w),
    turns = s.yaw === undefined ? 0 : abs(wrap(yaw - s.yaw)) / dt;
  s.yaw = yaw;
  s.calm = turns < 0.5 ? (s.calm || 0) + dt : 0;
  if (fresh) {
    s.g.copy(U);
    s.stick = a;
  } else if (abs(e) < 1.9 || s.calm > 0.5) spin(s.g, s.n, clamp(e, -5 * dt, 5 * dt));
  s.idle = 0; // held, and the view is on its way round: what the thumb means stays
  flat(s.g, s.n).normalize();
  return D.copy(s.g).multiplyScalar(w.y).addScaledVector(T.crossVectors(s.g, s.n), w.x);
}

// ---------------------------------------------------------------- what the body feels of the rock: s.q, s.d, s.nd (out of the nearest place), and N
const FEEL = {
  spider: [
    [0.4, 0],
    [-0.36, 0],
    [0, 0.34],
    [0, -0.34],
  ],
  foot: [
    [0.7, 0],
    [0.35, 0.2],
    [0.35, -0.2],
    [-0.4, 0.15],
    [-0.75, -0.1],
  ],
};
function feel(W, s, reach = 1.3) {
  const r = nearRock(W, s.p.x, s.p.y, s.p.z, HIT, reach);
  if (!r) return false;
  s.q.set(r.x, r.y, r.z);
  N.copy(s.p).sub(s.q);
  const d = r.d;
  if (d > 0.03) N.multiplyScalar(1 / d);
  else N.set(r.nx, r.ny, r.nz);
  s.d = d;
  s.nd.copy(N);
  for (const [a, e] of FEEL[s.who]) {
    const x = s.p.x + s.f.x * a + s.l.x * e,
      y = s.p.y + s.f.y * a + s.l.y * e,
      z = s.p.z + s.f.z * a + s.l.z * e,
      q = nearRock(W, x, y, z, AT, 1);
    if (!q || q.d < 0.02) continue;
    const l = hypot(x - q.x, y - q.y, z - q.z) || 1,
      k = (0.45 * clamp(1.6 - l, 0.2, 1)) / l;
    N.x += (x - q.x) * k;
    N.y += (y - q.y) * k;
    N.z += (z - q.z) * k;
  }
  N.normalize();
  return true;
}
function settle(s, dt, K) {
  // the body's axes onto the surface: n follows N, f and g go with it
  const a = Math.acos(clamp(s.n.dot(N), -1, 1));
  if (a > 1e-4) {
    X.crossVectors(s.n, N);
    if (X.lengthSq() < 1e-8) X.copy(s.l);
    X.normalize();
    const k = min(a * min(1, K.n * dt), 11 * dt);
    spin(s.n, X, k).normalize();
    spin(s.f, X, k);
    spin(s.g, X, k);
    spin(s.go, X, k);
  }
  flat(s.f, s.n).normalize();
  flat(s.g, s.n).normalize();
  s.l.crossVectors(s.n, s.f);
}
const under = (s) => CLIMB.high + (s.d - CLIMB.high) * smooth((s.n.y - 0.15) / 0.8); // the hips over body.pos
function write(W, b, s, dt) {
  // the body as the others see it
  s.e += clamp(under(s) - s.e, -2.5 * dt, 2.5 * dt);
  const g = W.terrainY(s.p.x, s.p.z);
  b.pos.set(s.p.x, s.p.y - s.e, s.p.z);
  if (b.pos.y < g && s.p.y > g - 0.5) b.pos.y = g;
  b.vel.copy(s.v);
  if (b.pos.y > b.peakY || s.age < 0.05) b.peakY = b.pos.y;
  const up = abs(s.n.y),
    k = sqrt(1 - up * up),
    x = s.f.x * up - s.n.x * k,
    z = s.f.z * up - s.n.z * k;
  if (hypot(x, z) > 0.12) b.yaw += clamp(wrap(Math.atan2(x, z) - b.yaw), -9 * dt, 9 * dt);
}

// ---------------------------------------------------------------- onto the rock, and off it
function attach(R, who, n) {
  const b = R.body,
    v = b.vel.clone(),
    F = b.fell;
  if (F && F.k === R.ticks) {
    T.copy(v).sub(F.v);
    const l = T.length();
    if (l > 1.5) v.copy(F.v).addScaledVector(T, 1.5 / l);
  } // what struck him in this very tick goes out softly from here on, not at once
  const s = {
    who,
    p: b.pos.clone(),
    n: n.clone(),
    f: v3(),
    l: v3(),
    g: v3(),
    q: v3(),
    nd: n.clone(),
    go: v3(),
    v,
    d: 1,
    e: CLIMB.high,
    idle: 1,
    stick: null,
    age: 0,
    still: 0,
    tired: 0,
    up: 0,
    look: 0,
    lies: 0,
    down: 0,
    off: 0,
    gait: 0,
    leap: null,
    slip: 0,
    vs: 0,
    landing: null,
    bridge: false,
    floor: false,
    limbs: null,
  };
  s.p.y += CLIMB.high;
  flat(s.f.copy(Y), n);
  if (s.f.length() < 0.25) flat(s.f.set(sin(b.yaw), 0, cos(b.yaw)), n);
  if (who === 'spider' && flat(T.copy(v), n).length() > 4) s.f.copy(T);
  s.f.normalize();
  s.l.crossVectors(s.n, s.f);
  s.g.copy(s.f);
  if (inRock(R.world, s.p.x, s.p.y, s.p.z) || !feel(R.world, s, 2.5)) return false;
  if (b.web) {
    R.emit('web', { on: false, at: b.web.a, hand: b.web.hand, speed: v.length() });
    b.web = null;
  }
  b.state = 'skin';
  b.skin = s;
  b.flew = false;
  b.act = b.climb = b.prep = b.plant = b.absorb = null;
  b.squat = 0;
  b.autoCrouch = b.slip = b.scramble = b.under = false;
  b.settled = false;
  b.surf = null;
  b.lift = b.lean = b.bank = b.against = b.webT = b.rockT = 0;
  startLimbs(R.world, s);
  R.emit('grab', { what: 'rock', who, speed: v.length() });
  if (R.simT - (b.climbAt ?? -9) > 3) R.move('climb');
  b.climbAt = R.simT;
  return true;
}
function leave(R, how, vx, vy, vz, flew) {
  const b = R.body;
  b.skin = null;
  R.toAir();
  b.vel.set(vx, vy, vz);
  b.flew = flew;
  b.webT = 0;
  b.settled = false;
  b.fromJump = false;
  b.coyote = b.jumpBuf = b.squat = 0;
  b.rockT = 0.28;
  b.climbAt = R.simT;
  R.emit('release', { what: 'rock', how, speed: b.vel.length() });
}

// ---------------------------------------------------------------- one step
const near = (W, p, m) => {
  for (const k of W.skins) if (k.near(p.x, p.y + 1, p.z, m)) return true;
  return false;
};
const go = (R, dt, w, who) => {
  if (who === 'spider') crawl(R, dt, w);
  else climb(R, dt, w);
  return true;
};
const ended = (R, s, flew) => {
  if (s.p.y - R.world.support(s.p.x, s.p.z, s.p.y, undefined, SUP).y < 1.15) {
    if (abs(s.v.y) > 1.2) leave(R, 'ground', s.v.x, s.v.y, s.v.z, flew);
    else stand(R, 'ground', SUP.y);
  } else leave(R, 'lost', s.v.x, s.v.y, s.v.z, flew);
}; // no rock any more: at the foot of it he simply stands there
export function step(R, dt, w) {
  const b = R.body,
    who = w.spider ? 'spider' : 'foot';
  if (!R.T.pace || R.noClimb) return false;
  if (b.rockT > 0) b.rockT -= dt;
  if (b.state === 'web' && b.web?.zip) return zip(R, dt);
  if (w.spider) {
    // Swing tapped with an edge in view: to it. Held, it is the line of js/move/web.js, which goes out at the press either way
    const fresh = w.web && !b.tapHeld;
    b.tapHeld = !!w.web;
    if (fresh) {
      const e = edge(R, w);
      b.tap = e && { t: R.simT, e };
    } else if (b.tap && !w.web) {
      const { t, e } = b.tap;
      b.tap = null;
      if (R.simT - t < CLIMB.zip.tap && startZip(R, e)) return zip(R, dt);
    }
  }
  if (b.state === 'skin') {
    if (b.skin.who !== who && !b.skin.leap) {
      b.skin.who = who;
      b.skin.slip = 0;
    }
    return go(R, dt, w, b.skin.who);
  }
  if (!near(R.world, b.pos, 3)) return false;
  return FOOTED.has(b.state)
    ? meet(R, dt, w, who)
    : b.state === 'air' || b.state === 'web'
      ? fall(R, dt, w, who)
      : false;
}

// On his feet before a wall: in spider mode a push toward it is enough, on foot he leans into it for a moment first
function meet(R, dt, w, who) {
  const b = R.body,
    W = R.world,
    sp = hsp(b.vel),
    spider = who === 'spider';
  let wall = false;
  if (w.mag > 0.2 && !w.crouch && !(b.rockT > 0) && !b.prep) {
    const l = hypot(w.v.x, w.v.z) || 1,
      dx = w.v.x / l,
      dz = w.v.z / l,
      far = spider ? 0.62 + 0.11 * sp : 0.62;
    let r = null;
    for (const h of [CLIMB.high, 1.5, 0.6]) {
      const y = b.pos.y + h;
      r = rayRock(W, b.pos.x, y, b.pos.z, b.pos.x + dx * far, y, b.pos.z + dz * far, HIT);
      if (r && r.ny < CLIMB.steep && -(r.nx * dx + r.nz * dz) > (spider || sp < 1.5 ? 0.35 : 0.7 * hypot(r.nx, r.nz)))
        break;
      r = null;
    } // on foot he has to mean it: who runs along the foot of a wall runs on
    if (r) {
      wall = true;
      N.set(r.nx, r.ny, r.nz);
      b.wallT = (b.wallT || 0) + dt;
      if ((spider || b.wallT > 0.22) && attach(R, who, U.copy(N))) {
        b.wallT = 0;
        return go(R, dt, w, who);
      }
    } else if (spider && sp < 4.5 && !w.web && b.surf?.kind === 'skin' && overEdge(R, dx, dz, w))
      return go(R, dt, w, who);
  }
  if (!wall) b.wallT = 0;
  if (w.mag > 0.3 && !w.crouch && sp < 1.2 && ontoRock(R, dt, w)) return true;
  return false;
}
// A step of rock too high to walk over and too low to climb: a hand on it and up (js/move/traverse.js)
function ontoRock(R, dt, w) {
  const b = R.body,
    W = R.world,
    l = hypot(w.v.x, w.v.z) || 1,
    dx = w.v.x / l,
    dz = w.v.z / l,
    { x, y, z } = b.pos;
  for (const k of [0.4, 0.6, 0.85]) {
    const X = x + dx * k,
      Z = z + dz * k,
      q = W.support(X, Z, y + 1.45, undefined, SUP),
      up = q.y - y;
    if (up < R.T.move.stepUp - 0.02) continue;
    if (q.surf?.kind !== 'skin' || q.surf.up < 0.7 || !room(W, X, q.y, Z)) continue;
    b.stepT = (b.stepT || 0) + dt;
    if (b.stepT < 0.1) return false;
    b.stepT = 0;
    mantleBy(R, new THREE.Vector3(dx, 0, dz), { up, q: new THREE.Vector3(X, q.y, Z), surf: q.surf });
    return true;
  }
  b.stepT = 0;
  return false;
}
// over an edge, slowly: in spider mode he goes on down the face, head first
function overEdge(R, dx, dz, w) {
  const b = R.body,
    W = R.world,
    x = b.pos.x + dx * 0.4,
    z = b.pos.z + dz * 0.4,
    y = b.pos.y - 0.5;
  if (W.support(x, z, b.pos.y + 0.3, undefined, SUP).y > b.pos.y - 1.2) return false;
  const q = rayRock(W, x, y, z, b.pos.x - dx * 0.5, y, b.pos.z - dz * 0.5, HIT);
  if (!q || q.ny > CLIMB.steep || !attach(R, 'spider', U.set(0, 1, 0))) return false;
  const s = b.skin;
  s.f.set(dx, 0, dz);
  s.l.crossVectors(s.n, s.f);
  upScreen(s.g, s.n, yawOf(w));
  s.idle = 0;
  s.down = 0.5;
  return true;
}
// In the air, on a line too: in spider mode the rock he comes to holds him, feet first. On foot he takes hold where he flies into a
// wall slowly and pushes toward it; else he scrapes down it.
function fall(R, dt, w, who) {
  const b = R.body,
    W = R.world,
    v = b.vel,
    sp = v.length(),
    y = b.pos.y + CLIMB.high,
    spider = who === 'spider',
    top = W.support(b.pos.x, b.pos.z, b.pos.y + 0.9, undefined, SUP).y,
    was = (b.fell ||= { v: v3(), k: -1 }),
    grab = !w.crouch && (spider || ((w.mag > 0.2 || w.action) && sp < 7.5));
  if (was.k !== R.ticks) {
    was.k = R.ticks;
    was.v.copy(v);
  } // the speed he came into this tick with
  if (inRock(W, b.pos.x, y, b.pos.z)) {
    // flown into it after all: out the nearest way
    const r = nearRock(W, b.pos.x, y, b.pos.z, HIT, 2.5);
    if (r && r.d < 0) {
      G.set(r.x - b.pos.x, r.y - y, r.z - b.pos.z).normalize();
      b.pos.addScaledVector(G, min(0.07, 0.1 - r.d));
      const i = v.dot(G);
      if (i < 0) v.addScaledVector(G, min(-i, 2));
    }
    return false;
  }
  if (SUP.surf?.kind === 'skin' && top > b.pos.y + 0.06 && SUP.surf.up > 0.6 && v.y < 2.5) {
    b.pos.y += min(top - b.pos.y, 10 * dt);
    v.y = max(v.y, min(0, v.y + 50 * dt));
    return false;
  } // an edge under his knees: the feet come up onto it
  if (grab && sp > 0.1) {
    const far = 0.45 + sp * 0.035 + (sp * sp) / 330,
      r = rayRock(
        W,
        b.pos.x,
        y,
        b.pos.z,
        b.pos.x + (v.x / sp) * far,
        y + (v.y / sp) * far,
        b.pos.z + (v.z / sp) * far,
        HIT,
      ),
      k = r ? v.x * r.nx + v.y * r.ny + v.z * r.nz : 0;
    if (r && r.ny < CLIMB.steep && k < (b.rockT > 0 ? -2 : b.state === 'web' ? -1.5 : -0.2)) {
      const airT = b.airT;
      if (attach(R, who, U.set(r.nx, r.ny, r.nz))) {
        b.skin.landing = { t: 0, T: 0.16 + 0.02 * sp };
        R.emit('land', { how: 'feet', drop: 0.4, vy: min(6, -k), speed: sp, surface: 'rock', airT });
        return go(R, dt, w, who);
      }
    }
  }
  if (grab && !(b.rockT > 0) && w.mag > 0.2) {
    // beside the wall, pushing toward it
    const r = nearRock(W, b.pos.x, y, b.pos.z, HIT, spider ? 0.95 : 0.6),
      l = hypot(w.v.x, w.v.z) || 1;
    if (
      r &&
      r.ny < CLIMB.steep &&
      -(r.nx * w.v.x + r.nz * w.v.z) / l > 0.45 &&
      (b.state !== 'web' || r.d < 0.5) &&
      v.x * r.nx + v.y * r.ny + v.z * r.nz < 2 &&
      attach(R, who, U.set(r.nx, r.ny, r.nz))
    )
      return go(R, dt, w, who);
  }
  return false;
}

// ---------------------------------------------------------------- the body along the rock: s.v toward `want` (a speed along the surface), off the rock by K.h, round what comes
function glide(R, s, want, K, dt) {
  const W = R.world,
    v = s.v,
    sp = want.length(),
    now = v.length(),
    look = K.h + 0.12 + max(now, 1) * 0.16;
  T.copy(want);
  WAS.copy(v);
  if (max(now, sp) > 0.05) {
    // a wall, a floor or a roof ahead: he begins to turn onto it before he is there
    U.copy(now > 0.3 ? v : want).normalize();
    const r = rayRock(W, s.p.x, s.p.y, s.p.z, s.p.x + U.x * look, s.p.y + U.y * look, s.p.z + U.z * look, HIT),
      floor = s.p.y - W.terrainY(s.p.x, s.p.z) - (K.low || 0);
    let gap = r ? -r.d * (U.x * r.nx + U.y * r.ny + U.z * r.nz) : Infinity;
    if (r) G.set(r.nx, r.ny, r.nz);
    if (U.y < -0.2 && floor < gap && floor > -0.2) {
      gap = max(1e-3, floor);
      G.set(0, 1, 0);
    } // the ground at the foot of it
    if (gap < look && gap > 0) {
      const most = max(0, (gap - K.h) * 8),
        into = -T.dot(G);
      if (into > most) {
        const e = into - most;
        T.addScaledVector(G, e);
        V.copy(s.nd).addScaledVector(G, -s.nd.dot(G));
        if (V.lengthSq() > 0.01) T.addScaledVector(V.normalize(), e * (1 - clamp(T.dot(V) / max(0.1, sp), 0, 1)));
        const l = T.length();
        if (l > 1e-3) T.multiplyScalar(sp / l);
      }
      if (!K.low || (r && gap < floor))
        N.addScaledVector(G, 1.3 * clamp(1.15 - (gap - K.h) / (look - K.h), 0, 1)).normalize();
    }
  }
  T.addScaledVector(s.nd, clamp((K.h + s.off - s.d) * 9, s.d > 0.75 ? min(-K.push, -6) : -K.push, K.push));
  const along = sp > 0.05 && now > 0.05 ? T.dot(want) / sp - v.dot(want) / sp : 0;
  T.sub(v);
  const l = T.length(),
    cap = (along > l * 0.7 ? K.acc : K.turn) * dt * (K.turn < 20 && now > 1.6 ? 6 : 1);
  if (l > cap) T.multiplyScalar(cap / l);
  v.add(T);
  s.p.addScaledVector(v, dt);
  const B = W.src.site().bounds;
  if (B) {
    s.p.x = clamp(s.p.x, B.x0 + 1, B.x1 - 1);
    s.p.z = clamp(s.p.z, B.z0 + 1, B.z1 - 1);
  }
  const g = W.terrainY(s.p.x, s.p.z) + (s.who === 'foot' ? 0.9 : 0.42);
  s.floor = s.p.y < g && !inRock(W, s.p.x, g - 0.2, s.p.z);
  if (s.floor) {
    s.p.y = max(g - 0.3, min(g, s.p.y + 0.04));
    if (v.y < 0) v.y = min(0, v.y + 100 * dt);
  }
}
function sure(W, s) {
  // after the step: never in the rock, and still at it
  const r = nearRock(W, s.p.x, s.p.y, s.p.z, HIT, s.age < 0.6 ? 3 : 1.35);
  if (!r) return false;
  const d = r.d;
  if (d < 0.16) {
    if (d < -0.06) G.set(r.x - s.p.x, r.y - s.p.y, r.z - s.p.z).normalize();
    else if (d < 0.02) G.copy(s.n);
    else G.set(s.p.x - r.x, s.p.y - r.y, s.p.z - r.z).normalize();
    s.p.addScaledVector(G, min(0.16 - d, 0.03));
    const i = s.v.dot(G);
    if (i < 0) s.v.addScaledVector(G, min(-i, 0.5));
  }
  T.copy(s.v).sub(WAS);
  const c = T.length();
  if (c > 1.42) s.v.copy(WAS).addScaledVector(T, 1.42 / c);
  return true; // whatever it was: no jolt
}
const told = (R, s, l) => {
  if (l) R.emit('hold', { limb: l.k, kind: l.kind, hold: l.hold, at: l.p.clone(), speed: s.v.length(), who: s.who });
};
const room = (W, x, y, z) => !inRock(W, x, y + 0.7, z) && !inRock(W, x, y + 1.2, z) && !inRock(W, x, y + 1.7, z); // to stand

// ---------------------------------------------------------------- spider mode
function crawl(R, dt, w) {
  const b = R.body,
    W = R.world,
    s = b.skin,
    K = CLIMB.spider,
    held = !!w.web,
    fresh = held && !b.webHeld;
  b.webHeld = held;
  s.age += dt;
  s.slip = s.tired = 0;
  if (!feel(W, s, s.age < 0.6 ? 3 : 1.3)) return ended(R, s, true);
  const wish = stickOn(s, w, dt);
  if (w.jump) return jumpOff(R, wish);
  if (fresh) return throwOff(R, wish);
  if (w.crouchTap) {
    leave(R, 'drop', s.v.x * 0.5 + s.n.x * 1.5, s.v.y * 0.5, s.v.z * 0.5 + s.n.z * 1.5, true);
    b.rockT = 0.5;
    return;
  }
  const P = R.T.pace,
    pace = clamp((paceOf(R.T, w) - P.walk) / (P.sprint - P.walk), 0, 1),
    sp = w.mag < 0.12 ? 0 : w.run || w.analog ? K.crawl * 0.5 + (K.run - K.crawl * 0.5) * pace : K.crawl * w.mag;
  WANT.copy(wish);
  if (sp > 0) WANT.normalize().multiplyScalar(sp * (R.T.name === 'arcade' ? 1.1 : 1));
  s.up = WANT.y;
  if (s.down > 0) s.down -= dt;
  const L = s.landing;
  s.off = 0;
  if (L) {
    L.t += dt;
    const u = L.t / L.T;
    if (u < 1) s.off = 0.3 * (1 - u) - 0.06 * sin(PI * u);
    else s.landing = null;
  }
  glide(R, s, WANT, K, dt);
  const nx = N.y;
  settle(s, dt, K);
  // the head goes first; slowly he also goes sideways and backward as he is
  const v = s.v.length();
  if (v > 0.3) flat(s.go.copy(s.v), s.n).normalize();
  else s.go.set(0, 0, 0);
  s.still = v < 0.22 ? s.still + dt : 0;
  if (v > 0.5 && (sp > 0 || v > 3)) {
    const e = turnOf(s.f, s.go, s.n);
    if (v > 1.6 || abs(e) < 2) spin(s.f, s.n, clamp(e * 8, -K.face, K.face) * dt * clamp(v / 2.5, 0.3, 1));
  }
  s.l.crossVectors(s.n, s.f);
  const ok = sure(W, s);
  told(R, s, spiderLimbs(W, s, v, dt));
  b.ph = s.gait * 2 * PI;
  write(W, b, s, dt);
  if (!ok) return ended(R, s, true);
  if (s.age > 0.3 && s.p.y - W.terrainY(s.p.x, s.p.z) < 0.5 && s.v.y > -0.4 && (s.up < -0.3 || s.go.dot(s.nd) > 0.6))
    return stand(R, 'ground'); // down at the foot of it
  s.lies = s.n.y > 0.8 && nx > 0.78 ? s.lies + dt : 0;
  if (s.lies < 0.07 || s.age < 0.12 || s.down > 0 || (abs(s.v.y) > 1.8 && s.lies < 0.4)) return; // where the rock lies back he stands up and runs on
  const y = W.support(s.q.x, s.q.z, s.q.y + 0.3, undefined, SUP).y;
  if (abs(y - s.q.y) < 0.3 && room(W, s.q.x, y, s.q.z)) stand(R, 'top', y);
}
function stand(R, how, y = null) {
  // onto his feet
  const b = R.body,
    s = b.skin,
    W = R.world,
    h = hypot(s.v.x, s.v.z),
    sp = how === 'top' ? min(h + 0.4 * (s.v.length() - h), 7.2) : h;
  y = W.support(b.pos.x, b.pos.z, max(b.pos.y + 0.6, (y ?? -1e9) + 0.3), undefined, SUP).y;
  if (y < b.pos.y - 0.6) return;
  b.skin = null;
  b.state = 'ground';
  b.surf = SUP.surf;
  b.vel.set(h > 0.05 ? (s.v.x / h) * sp : 0, 0, h > 0.05 ? (s.v.z / h) * sp : 0);
  b.floorY = y;
  b.lift = clamp(b.pos.y - y, -0.6, 0.6);
  b.pos.y = y + b.lift;
  b.settled = true;
  b.airT = b.grade = b.jumpBuf = 0;
  b.rockT = how === 'ground' ? 0.5 : 0.1;
  b.absorb = how === 'top' ? { t: 0, T: 0.4, depth: 0.3 } : null;
  R.emit('release', { what: 'rock', how, speed: h });
}
// Off it, wherever the stick points: along the rock and away, up, or straight back
function jumpOff(R, wish) {
  const s = R.body.skin,
    J = CLIMB.jump,
    k = 1 - 0.35 * wish.length() * (wish.y > 0.3 ? 1 : 0.4),
    v = X.copy(s.n)
      .multiplyScalar(J.out * k)
      .addScaledVector(wish, J.along)
      .addScaledVector(Y, s.n.y < -0.5 ? 0 : J.up)
      .addScaledVector(flat(T.copy(s.v), s.n), 0.35);
  if (v.length() > 11) v.multiplyScalar(11 / v.length());
  R.emit('jump', { vy: v.y, speed: hsp(v), run: true, short: false });
  R.out.stat('jumps');
  leave(R, 'kick', v.x, v.y, v.z, true);
}
function throwOff(R, wish) {
  // Swing held: away from the wall, and the next line goes out at once
  const b = R.body,
    s = b.skin,
    v = X.copy(s.n).setY(0).multiplyScalar(5.5).addScaledVector(wish, 4.5);
  v.y = max(v.y, 0) * 0.4 + (s.n.y < -0.4 ? 0.5 : 5.5);
  R.emit('jump', { vy: v.y, speed: hsp(v), run: true, short: false });
  leave(R, 'throw', v.x, v.y, v.z, true);
  b.webT = 0.16;
}

// ---------------------------------------------------------------- on foot
function climb(R, dt, w) {
  const b = R.body,
    W = R.world,
    s = b.skin,
    K = CLIMB.foot,
    quick = R.T.name === 'arcade' ? 1.9 : 1;
  let push = w.mag > 0.12;
  s.age += dt;
  if (s.leap) return leaping(R, dt);
  if (!feel(W, s, s.age < 0.6 ? 2 : 1.3)) return ended(R, s, false);
  const wish = WANT.copy(stickOn(s, w, dt));
  if (w.crouchTap) {
    leave(R, 'drop', s.n.x * 0.9, min(0, s.v.y), s.n.z * 0.9, false);
    b.rockT = 0.6;
    return;
  }
  if (s.fresh > 0) s.fresh -= dt;
  if (w.jump) s.wants = 0.3;
  if ((s.wants -= dt) > 0 && !(s.fresh > 1) && s.v.length() < 1.7) {
    s.wants = 0;
    if (s.tired > CLIMB.leap.spent && wish.lengthSq() > 0.04) R.emit('breath', { hard: 1 });
    else return dyno(R, wish);
  }
  if ((s.look -= dt) <= 0) {
    // a look round, some times a second: a wall on each side (he stands across), and the top
    s.look = 0.15;
    const side = (k) => {
      const r = rayRock(W, s.p.x, s.p.y, s.p.z, s.p.x + s.l.x * k, s.p.y + s.l.y * k, s.p.z + s.l.z * k, HIT);
      return !!r && (r.nx * s.l.x + r.ny * s.l.y + r.nz * s.l.z) * k < -0.4;
    };
    s.bridge = side(0.85) && side(-0.85);
    if (wish.y > 0.2 && s.age > 0.15 && s.v.length() < 1.2 && topOut(R, s)) return;
  }
  // how fast: steep, smooth and tired make it slower. Hanging on smooth rock or far over, he has some seconds
  const good = grip(s),
    hang = clamp(-s.n.y / 0.7, 0, 1),
    lies = clamp(s.n.y / 0.5, 0, 1),
    hard = !s.bridge && (s.n.y < CLIMB.over || good < CLIMB.blank),
    was = s.tired;
  let sp = push
    ? (K.slow + (K.fast - K.slow) * clamp(0.25 + 0.55 * lies + 0.45 * good - 0.5 * hang, 0, 1)) *
      quick *
      min(1, w.mag * 1.3)
    : 0;
  s.tired = clamp(
    was +
      (hard
        ? (dt / CLIMB.tire) * (good < CLIMB.blank ? 1.6 : 1) * (push ? 1 : 0.8)
        : (-dt / CLIMB.rest) * (s.fresh > 0 ? 0 : push ? 0.5 : 1)),
    0,
    1,
  );
  if (was > 0.6 !== s.tired > 0.6) R.emit('tire', { on: s.tired > 0.6 });
  if (s.tired > 0.5 && (s.breath = (s.breath || 0) - dt) <= 0) {
    s.breath = 1.5 - s.tired * 0.8;
    R.emit('breath', { hard: s.tired });
  }
  if (s.tired >= 1 && !s.slip) {
    (b.slips ||= v3()).copy(s.p);
    s.slip = 1e-3;
    s.vs = 0;
    R.emit('slide', { on: true, speed: 0 });
  }
  if (s.slip) return slide(R, dt);
  sp *= 1 - 0.35 * s.tired;
  s.up = wish.y;
  const pace = sp;
  if (push) {
    wish.normalize();
    if (wish.y > 0.35 && !s.bridge) push = round(R, s, wish, hard, dt);
    else s.side = null;
    const tight = stretch(s, wish);
    if (tight > 0.96) sp *= clamp((1.04 - tight) / 0.08, 0.04, 1);
  } // the body waits when a limb is at its end
  s.go.copy(wish);
  wish.multiplyScalar(sp * surge(s, pace));
  if (!push && s.age > 0.5 && !s.bridge) {
    let hi = 0;
    for (const l of s.limbs)
      if (l.hand) hi = l.on ? max(hi, (l.p.x - s.p.x) * s.f.x + (l.p.y - s.p.y) * s.f.y + (l.p.z - s.p.z) * s.f.z) : 9;
    if (hi < 0.94) wish.copy(s.f).multiplyScalar(-clamp((0.98 - hi) * 2.5, 0, 0.3));
  } // at rest he lets himself down until the arms are long
  glide(R, s, wish, K, dt);
  settle(s, dt, K);
  flat(T.copy(Y), s.n);
  if (T.length() > 0.3) {
    X.copy(T).normalize();
    spin(s.f, s.n, clamp(turnOf(s.f, X, s.n) * 3, -K.face, K.face) * dt);
  }
  s.l.crossVectors(s.n, s.f); // his head stays up
  const v = s.v.length(),
    ok = sure(W, s);
  s.still = v < 0.06 ? s.still + dt : 0;
  told(R, s, climberLimbs(W, s, push ? max(pace, 0.2) : 0, dt));
  b.ph += v * dt * 5;
  write(W, b, s, dt);
  R.out.statMax('maxClimb', b.pos.y - W.terrainY(b.pos.x, b.pos.z));
  if (!ok) return ended(R, s, false);
  if (s.age < 0.3) return;
  if (s.up < -0.2) {
    const g = W.support(b.pos.x, b.pos.z, b.pos.y + 0.25, undefined, SUP).y;
    if (b.pos.y - g < 0.12) return stand(R, 'ground', g);
  } // down on a ledge or the ground
  if (
    s.n.y > 0.8 &&
    abs(W.support(s.q.x, s.q.z, s.q.y + 0.3, undefined, SUP).y - s.q.y) < 0.3 &&
    room(W, s.q.x, s.q.y, s.q.z)
  )
    stand(R, 'top', s.q.y);
}
// → is he to go on at all? He pushes up and gets no higher, or there is a ceiling, or the place where his arms gave out before: along under it to the side
// where it lets him up. No such side: the game says so
function round(R, s, wish, hard, dt) {
  const G = (s.tries ||= { y: s.p.y, t: 0, last: 0, at: -99, told: -99, p: v3(), n: v3(), ok: false });
  if (s.n.y > -0.12) {
    G.p.copy(s.p);
    G.n.copy(s.n);
    G.ok = true;
  }
  if ((G.t += dt) > 1.6) {
    G.stuck = s.p.y - G.y < 0.3;
    G.y = s.p.y;
    G.t = 0;
  }
  if (s.side) {
    const S = s.side;
    S.t -= dt;
    S.way += s.v.dot(s.l) * S.sd * dt;
    if (S.t > 0 && S.way < S.far) {
      const low = s.n.y < -0.2;
      wish
        .copy(s.f)
        .multiplyScalar(low ? -0.7 : 0.15)
        .addScaledVector(s.l, S.sd)
        .normalize();
      if (low) S.t += dt * 0.7;
      return true;
    }
    s.side = null;
    G.at = R.simT;
    G.stuck = false;
    G.t = 0;
    G.y = s.p.y;
    return true;
  }
  if (G.no) {
    if (s.p.distanceTo(G.no) > 0.9) G.no = null;
    else {
      const lat = wish.dot(s.l);
      if (abs(lat) > 0.35) wish.copy(s.l).multiplyScalar(Math.sign(lat));
      else if (s.n.y > -0.16) return false;
      else wish.copy(s.f).multiplyScalar(-1);
      return true;
    }
  } // under a roof too long for him he stays at the edge of it
  const again = R.body.slips && R.body.slips.distanceTo(s.p) < 4.5;
  if (!(G.stuck || (hard && (s.n.y < -0.7 || again))) || R.simT - G.at < 1.5) return true;
  const from = G.ok && G.p.distanceTo(s.p) < 2.2 ? G : s;
  let best = 9,
    sd = 0,
    far = 0;
  for (const k of [1, -1]) {
    U.copy(from.p);
    N.copy(from.n);
    X.copy(s.l).multiplyScalar(k);
    for (let i = 1; i <= 10; i++) {
      if (!along(R.world, X, 0.45)) break;
      if (!(i > 1 && rises(R.world))) continue;
      const c = i * 0.45 + (G.last && G.last !== k ? 1.6 : 0);
      if (c < best) {
        best = c;
        sd = k;
        far = i * 0.45 + 0.2;
      }
      break;
    }
  }
  G.at = R.simT;
  if (sd) {
    G.last = sd;
    s.side = { sd, far, way: 0, t: far * 3.5 };
  } else if (again || !roof(R.world, from)) G.no = s.p.clone();
  if (!sd && (G.no || G.stuck) && R.simT - G.told > 6) {
    G.told = R.simT;
    R.emit('hint', { key: 'rock' });
  }
  return true;
}
// may he try it? Not a ceiling of more than 2.5 m: that is out of reach for his arms. A wall that hangs over he may try, and falls where they give out
function roof(W, from) {
  U.copy(from.p);
  N.copy(from.n);
  X.copy(Y);
  let flatUnder = 0;
  for (let i = 0; i < 12; i++) {
    if (!along(W, X, 0.4)) return flatUnder < 3;
    if (N.y > CLIMB.over + 0.1 && i > 2) return true;
    if (N.y < -0.8 && ++flatUnder > 6) return false;
    X.copy(T);
    if (X.dot(N) > 0.3) X.copy(Y);
  }
  return true;
}
// U (a place off the rock) and N (out of it) go `d` m along `dir`; false where the rock ends or the ground comes
function along(W, dir, d) {
  flat(T.copy(dir), N);
  if (T.length() < 0.2) return false;
  U.addScaledVector(T.normalize(), d);
  const r = nearRock(W, U.x, U.y, U.z, HIT, 1.4);
  if (!r || inRock(W, U.x, U.y, U.z)) {
    if (!r || r.d < -0.8) return false;
  }
  N.set(r.nx, r.ny, r.nz);
  U.set(r.x, r.y, r.z).addScaledVector(N, CLIMB.foot.h + 0.05);
  return U.y > W.terrainY(U.x, U.z) + 0.5;
}
const A0 = v3(),
  A1 = v3();
function rises(W) {
  A0.copy(U);
  A1.copy(N);
  let ok = true;
  for (let i = 0; i < 4 && ok; i++) {
    const y = U.y;
    ok = along(W, Y, 0.45) && (N.y > 0.7 || (N.y > CLIMB.over + 0.06 && U.y - y > 0.12));
    if (N.y > 0.7) break;
  }
  U.copy(A0);
  N.copy(A1);
  return ok;
}
// His fingers open: down the face, the feet scraping, until there is something to hold again; from an overhang he falls
function slide(R, dt) {
  const b = R.body,
    s = b.skin,
    W = R.world,
    end = () => R.emit('slide', { on: false, speed: s.vs });
  s.slip += dt;
  if (s.n.y < CLIMB.over * 0.9) {
    end();
    leave(R, 'slip', s.v.x + s.n.x * 0.6, min(s.v.y, -0.5), s.v.z + s.n.z * 0.6, false);
    b.rockT = 0.5;
    return;
  }
  s.vs = min(5, s.vs + (9.81 * R.gf - 4.5) * dt * max(0.3, 1 - s.n.y));
  flat(WANT.set(0, -1, 0), s.n).normalize();
  s.go.copy(WANT);
  glide(R, s, WANT.multiplyScalar(s.vs), SLIDE, dt);
  settle(s, dt, SLIDE);
  if (!sure(W, s)) return leave(R, 'slip', s.v.x, s.v.y, s.v.z, false);
  let best = 0;
  for (const l of s.limbs) {
    const k = l.p.addScaledVector(s.v, dt),
      r = nearRock(W, k.x, k.y, k.z, HIT, 0.6);
    if (r) {
      k.set(r.x, r.y, r.z);
      l.n.set(r.nx, r.ny, r.nz);
      l.hold = r.hold;
      l.kind = r.kind;
    }
    l.on = true;
    if (l.hand) best = max(best, l.hold);
  }
  write(W, b, s, dt);
  if (R.rand() < dt * 12) R.emit('slide', { on: 'go', speed: s.vs });
  const g = W.support(b.pos.x, b.pos.z, b.pos.y + 0.2, undefined, SUP).y;
  if (b.pos.y - g < 0.08 && s.v.y > -0.3) {
    end();
    stand(R, 'ground', g);
    b.rockT = 1;
    return;
  }
  if (s.slip > 0.45 && best > 0.6) {
    end();
    s.slip = 0;
    s.tired = 0.75;
    startLimbs(W, s);
  }
}
const SLIDE = { ...CLIMB.foot, acc: 30, turn: 60, push: 1.5 },
  STAND = v3();
// Something to stand on over his head: chest over, a foot up, stand (js/move/traverse.js)
function topOut(R, s) {
  const b = R.body,
    W = R.world,
    h = hypot(s.n.x, s.n.z);
  if (h < 0.35 || s.n.y < -0.5) return false;
  const dx = -s.n.x / h,
    dz = -s.n.z / h;
  for (const k of [0.62, 0.8]) {
    const x = s.p.x + dx * k,
      z = s.p.z + dz * k,
      r = inRock(W, x, s.p.y + 1.05, z) ? null : rayRock(W, x, s.p.y + 1.05, z, x, s.p.y - 0.15, z, HIT);
    if (!r || r.ny < 0.8) continue;
    const y = r.y,
      up = y - b.pos.y;
    if (up < 0.75 || up > 1.95 || !room(W, x, y, z)) continue;
    const on = W.support(x, z, y + 0.15, undefined, SUP);
    if (
      abs(on.y - y) > 0.2 ||
      inRock(W, s.p.x, y + 0.35, s.p.z) ||
      rayRock(W, s.p.x, y + 0.25, s.p.z, x, y + 0.25, z, AT)
    )
      continue;
    b.skin = null;
    b.state = 'air';
    b.surf = null;
    mantleBy(R, new THREE.Vector3(dx, 0, dz), { up, q: STAND.set(x, y, z), surf: on.surf }, true, up > 1.3);
    b.rockT = 0.3;
    R.emit('release', { what: 'rock', how: 'top', speed: 0 });
    return true;
  }
  return false;
}
// A jump to a hold he cannot reach: the best one that way, up, across, or on the wall behind him. Without the stick, or down: he kicks off
function dyno(R, wish) {
  const b = R.body,
    s = b.skin,
    W = R.world,
    [lo, hi] = CLIMB.dyno,
    J = CLIMB.kick;
  if (wish.lengthSq() > 0.04) {
    wish.normalize();
    let best = 0,
      to = null;
    for (let k = lo; k <= hi - 0.45 * max(0, wish.y); k += 0.18) {
      const x = s.p.x + wish.x * k,
        y = s.p.y + wish.y * k,
        z = s.p.z + wish.z * k,
        r = nearRock(W, x, y, z, HIT, 1.1);
      if (!r || r.ny > 0.8 || y < W.terrainY(x, z) + 1 || inRock(W, x, y, z)) continue;
      const a = nearRock(W, x + s.f.x * 0.75, y + s.f.y * 0.75, z + s.f.z * 0.75, AT, 0.8),
        good = a && a.hold > 0.35 ? a.hold + 0.25 * k : 0;
      if (good > best) {
        const e = v3().set(r.x + r.nx * 0.42, r.y + r.ny * 0.42, r.z + r.nz * 0.42);
        if (clear(W, s, e)) {
          best = good;
          to = e;
        }
      }
    }
    if (to) {
      const d = to.distanceTo(s.p);
      s.leap = {
        t: 0,
        W: CLIMB.leap.wind,
        T: 0.34 + 0.14 * d,
        from: s.p.clone(),
        dir: wish.clone(),
        to,
        n: s.n.clone(),
        high: 0.16 + 0.1 * d,
        d,
        caught: false,
      };
      s.tired = min(0.97, s.tired + CLIMB.leap.cost);
      s.fresh = CLIMB.leap.again + 1;
      return;
    }
    if (wish.y > -0.5) {
      R.emit('hint', { key: 'nohold' });
      s.fresh = 1.4;
      return;
    } // who wants to go on up does not jump off into nothing
  }
  R.emit('kick', { from: 'rock', dir: { x: s.n.x, z: s.n.z } });
  leave(R, 'kick', s.n.x * J.out + wish.x * 1.5, J.up, s.n.z * J.out + wish.z * 1.5, false);
  b.kicks = 1;
}
// the way through the air to it, off the rock all along
function clear(W, s, to) {
  const high = 0.16 + 0.1 * to.distanceTo(s.p);
  for (const u of [0.2, 0.4, 0.6, 0.8]) {
    V.lerpVectors(s.p, to, u).addScaledVector(s.n, 4 * u * (1 - u) * high);
    const r = nearRock(W, V.x, V.y, V.z, AT, 0.3);
    if ((r && r.d < 0.2) || inRock(W, V.x, V.y, V.z)) return false;
  }
  return true;
}
// Down into the knees, the legs push, long arms and legs in the air, the hands take the hold, the feet swing in after them
function leaping(R, dt) {
  const b = R.body,
    s = b.skin,
    L = s.leap,
    W = R.world,
    was = L.t;
  L.t += dt;
  X.copy(s.p);
  const u = (L.t - L.W) / L.T;
  if (u < 0) s.p.copy(L.from).addScaledVector(L.dir, -0.1 * smooth(L.t / L.W));
  else if (u < 1) {
    if (was < L.W) {
      R.emit('jump', { vy: 2.5, speed: L.d / L.T, run: false, short: false });
      R.out.stat('jumps');
      L.from.addScaledVector(L.dir, -0.1);
      for (const l of s.limbs) {
        l.on = false;
        l.t = 0;
        l.from.copy(l.p);
        l.n0.copy(l.n);
      }
    }
    s.p
      .lerpVectors(L.from, L.to, (1 - (1 - u) ** 1.7) * min(1, 0.3 + u / 0.2))
      .addScaledVector(L.n, 4 * u * (1 - u) * L.high);
    air(s, u);
  } else {
    if (!L.caught) {
      L.caught = true;
      startLimbs(W, s);
      swingIn(s);
      R.emit('grab', { what: 'rock', who: 'foot', speed: 0 });
      if (grip(s) < 0.25) s.tired = max(s.tired, 0.7);
    }
    const e = (L.t - L.W - L.T) / 0.36;
    s.p.copy(L.to).addScaledVector(s.f, -0.07 * sin(PI * min(1, e)));
    if (feetIn(s, dt) && e >= 1) {
      s.leap = null;
      s.still = 0;
    }
  }
  s.v
    .copy(s.p)
    .sub(X)
    .multiplyScalar(1 / dt);
  if (s.v.length() > 7) s.v.setLength(7);
  if (feel(W, s, 2)) settle(s, dt, CLIMB.foot);
  write(W, b, s, dt);
}

// ---------------------------------------------------------------- lines on rock
// Places for a line on the rock ahead and above, at edges and under roofs: js/move/web.js asks for them where it looks for a tree.
// fn(place { x, y, z }, how far the way ahead is free (m), what it costs)
const AZ = [0.16, -0.16, 0.36, -0.36, 0.62, -0.62, 0.95, -0.95],
  EL = [0.35, 0.6, 0.85, 1.1];
MORE.places = (R, dir, y, fn) => {
  const W = R.world,
    { x, z } = R.body.pos;
  if (!near(W, R.body.pos, 40)) return;
  const way = rayRock(W, x, y - 1, z, x + dir.x * 30, y - 1, z + dir.z * 30, HIT),
    free = way ? way.d : 30;
  if (free < 5) return;
  for (const a of AZ) {
    const s = sin(a),
      c = cos(a),
      ux = dir.x * c + dir.z * s,
      uz = dir.z * c - dir.x * s;
    let last = null;
    for (const e of EL) {
      const h = cos(e),
        r = rayRock(W, x, y, z, x + ux * h * WEB.reach, y + sin(e) * WEB.reach, z + uz * h * WEB.reach, HIT);
      if (!r) {
        if (last) fn(last, free, 0);
        last = null;
        continue;
      }
      last = { x: r.x, y: r.y, z: r.z };
      fn(last, free, r.ny < -0.3 ? 0 : 0.5);
    } // the last one under open sky is at an edge: that is where one would throw it
  }
};
// The edge he looks at: the nearest to the middle of the view where rock ends and something can be stood on → { x, y, z, dx, dz } or null
export function edge(R, w) {
  const b = R.body,
    W = R.world,
    Z = CLIMB.zip;
  if (!near(W, b.pos, Z.far)) return null;
  const yaw = w.view ?? (w.mag > 0.12 ? yawOf(w) : (w.look ?? b.yaw)),
    known = w.tilt != null,
    tilt = known ? w.tilt : 0.35,
    { x: bx, z: bz } = b.pos,
    y0 = b.pos.y + 1.6;
  let best = null,
    least = known ? 0.62 : 0.75;
  for (const da of [0, 0.08, -0.08, 0.17, -0.17]) {
    const ux = sin(yaw + da),
      uz = cos(yaw + da);
    let last = null;
    for (let e = -0.35; e < 1.35; e += 0.07) {
      const c = cos(e) * Z.far,
        r = rayRock(W, bx, y0, bz, bx + ux * c, y0 + sin(e) * Z.far, bz + uz * c, HIT),
        far = r && r.ny < CLIMB.steep ? r.d * cos(e) : 0,
        q = last;
      last = far ? { x: r.x, y: r.y, z: r.z, d: r.d, e, far } : null;
      if (!q || q.d < 3 || (far && far < q.far + 0.4)) continue; // the rock ends there, or steps back
      const off = hypot(da, (q.e - tilt) * 0.8),
        k = q.d * 0.1 + 0.6,
        x = q.x + ux * 0.45,
        z = q.z + uz * 0.45;
      if (off >= least || inRock(W, x, q.y + k, z)) continue;
      const t = rayRock(W, x, q.y + k, z, x, q.y - 0.3, z, AT);
      if (t && t.ny > 0.75 && room(W, x, t.y, z)) {
        least = off;
        best = { x: q.x, y: t.y, z: q.z, dx: ux, dz: uz };
      }
    }
  }
  return best;
}
function startZip(R, e) {
  const b = R.body;
  if (b.state !== 'skin' && b.state !== 'air' && b.state !== 'web' && !FOOTED.has(b.state)) return false;
  const a = v3().set(e.x, e.y, e.z);
  if (b.web) R.emit('web', { on: false, at: b.web.a, hand: b.web.hand, speed: b.vel.length() });
  b.skin = b.prep = b.plant = b.absorb = null;
  b.squat = b.lift = b.airT = 0;
  b.settled = false;
  b.surf = null;
  b.state = 'web';
  b.flew = true;
  b.web = {
    zip: e,
    a,
    c: a.clone(),
    len: a.distanceTo(b.pos),
    want: 0,
    age: 0,
    hand: (e.x - b.pos.x) * cos(b.yaw) - (e.z - b.pos.z) * sin(b.yaw) > 0 ? 'l' : 'r',
    pull: 1,
  };
  R.emit('web', { on: true, at: a.clone(), hand: b.web.hand, speed: b.vel.length() });
  R.emit('zip', { at: a.clone() });
  return true;
}
function zip(R, dt) {
  const b = R.body,
    L = b.web,
    e = L.zip,
    Z = CLIMB.zip,
    W = R.world,
    v = b.vel;
  L.age += dt;
  b.airT += dt;
  V.set(e.x - e.dx * 0.45 - b.pos.x, e.y + 0.25 - b.pos.y, e.z - e.dz * 0.45 - b.pos.z);
  const d = V.length();
  T.copy(V)
    .multiplyScalar(min(Z.speed, 5 + d * 2.6) / (d || 1))
    .sub(v);
  const l = T.length(),
    cap = Z.acc * dt * (l > 12 ? 1.6 : 1);
  if (l > cap) T.multiplyScalar(cap / l);
  v.add(T);
  b.pos.addScaledVector(v, dt);
  W.keepOnTile(b.pos, v);
  W.collideObs(b.pos, v, MOVE.bodyH);
  b.yaw += clamp(wrap(Math.atan2(e.dx, e.dz) - b.yaw), -10 * dt, 10 * dt);
  b.bank = 0;
  if (b.pos.y > b.peakY) b.peakY = b.pos.y;
  if (d < 0.6 || L.age > 3) {
    R.emit('web', { on: false, at: L.a, hand: L.hand, speed: v.length() });
    b.web = null;
    b.state = 'air';
    b.flew = true;
    b.airT = 0;
    b.webT = 0.2;
    b.rockT = 0.35;
    v.set(e.dx * 4.2, max(2.6, min(v.y, 4)), e.dz * 4.2);
    R.move('swing');
  } // over the edge with what is left, onto his feet
  return true;
}
