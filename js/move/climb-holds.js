// Where the hands and feet of somebody on rock are, and which of them goes on next. Rules: the same on every screen, and the
// figure (js/anim/climb-pose.js) only draws them. No DOM, no meshes; runs in plain node.
//
//   startLimbs(W, s)                  four limbs on the rock round the body s = body.skin (js/move/climb-skin.js)
//   spiderLimbs(W, s, v, dt)          diagonal pairs, as fast as he goes
//   climberLimbs(W, s, v, dt, seen)   one after the other, each to the best hold it can reach; → true while three hold
// A limb: { k 'lHand' | 'rFoot' | ..., hand, sd (+1 left), p where it is, n the rock's normal there, hold 0..1, kind, on (it holds),
//           t, T (s of its way), from, to, nt (normal there), h1, k1, lift (how far it is off the rock on its way) }
import * as THREE from 'three';
import { clamp } from './common.js';

const { sqrt, abs, max, min, sin, PI } = Math,
  SEEN = {},
  O = {},
  A = {},
  B = {},
  V = new THREE.Vector3(),
  C = new THREE.Vector3(),
  H = new THREE.Vector3();
export const smooth = (x) => {
  x = x < 0 ? 0 : x > 1 ? 1 : x;
  return x * x * (3 - 2 * x);
};
const copy = (o, r) => {
  for (const k of ['x', 'y', 'z', 'nx', 'ny', 'nz', 'd', 'kind', 'hold']) o[k] = r[k];
  return o;
};

// ---------------------------------------------------------------- the skins of a world, asked as one
export function nearRock(W, x, y, z, o, reach) {
  let best = null;
  for (const s of W.skins) {
    const r = s.project(x, y, z, A, best ? min(reach, abs(best.d)) : reach);
    if (r && (!best || abs(r.d) < abs(best.d))) best = copy(o, r);
  }
  if (best && best.d < -0.02 && !inRock(W, x, y, z)) best.d = -best.d;
  return best; // beside a sharp edge the normal alone cannot say which side he is on
}
export function rayRock(W, ax, ay, az, bx, by, bz, o) {
  let best = null,
    d = Infinity;
  for (const s of W.skins) {
    const r = s.ray(ax, ay, az, bx, by, bz, B);
    if (!r) continue;
    const e = (r.x - ax) ** 2 + (r.y - ay) ** 2 + (r.z - az) ** 2;
    if (e < d) {
      d = e;
      best = copy(o, r);
    }
  }
  if (best) best.d = sqrt(d);
  return best;
}
export const inRock = (W, x, y, z) => W.skins.some((s) => s.solid(x, y, z));

// ---------------------------------------------------------------- where a limb is at home: along the body (f), to its side (m)
export const HOME = {
  spider: { hand: [0.52, 0.3], foot: [-0.32, 0.35] },
  foot: { hand: [0.95, 0.22], foot: [-0.64, 0.2] }, // at rest: he hangs on long arms. On the way up and down the hands work between 1.03 and 0.57 (RISE), the feet between -0.4 and -0.9
};
const RISE = { hand: 0.87, foot: -0.64 },
  DOWN = 0.17; // down again the hands stay longer up there
const ORDER = [
  ['lHand', 1],
  ['rFoot', -1],
  ['rHand', -1],
  ['lFoot', 1],
];
// the joint a limb hangs on, about where the figure has it: shoulder or hip
export function root(s, l, o) {
  const a = l.hand ? (s.who === 'spider' ? 0.43 : 0.5) : -0.03,
    b = (l.hand ? 0.19 : 0.11) * l.sd;
  return o.set(s.p.x + s.f.x * a + s.l.x * b, s.p.y + s.f.y * a + s.l.y * b, s.p.z + s.f.z * a + s.l.z * b);
}
export const LONG = { hand: 0.62, foot: 0.93 }; // m: from the shoulder to the palm, from the hip to the ball of the foot

// the rock (or the ground at its foot) at a place over the body's plane → O, or null
function place(W, s, x, y, z, reach = 0.9) {
  const r = nearRock(W, x, y, z, O, reach),
    g = W.terrainY(x, z);
  if (r && r.y >= W.terrainY(r.x, r.z) - 0.02) return r;
  if (y - g < reach && y - g > -0.9) {
    O.x = x;
    O.y = g;
    O.z = z;
    O.nx = 0;
    O.ny = 1;
    O.nz = 0;
    O.d = y - g;
    O.kind = 'ground';
    O.hold = 0.8;
    return O;
  }
  return null;
}
const home = (s, l, o, on = 0) => {
  const k = l.hand ? 'hand' : 'foot',
    [a0, b] = HOME[s.who][k],
    a = s.rise ? a0 + (RISE[k] + (l.hand ? DOWN * (s.sinks || 0) : 0) - a0) * s.rise : a0,
    e = b * l.sd;
  return o
    .set(s.p.x + s.f.x * a + s.l.x * e, s.p.y + s.f.y * a + s.l.y * e, s.p.z + s.f.z * a + s.l.z * e)
    .addScaledVector(s.go, on);
};
const within = (s, l, r, more = 0, lead = 0) => {
  root(s, l, H).addScaledVector(s.go, lead);
  return (r.x - H.x) ** 2 + (r.y - H.y) ** 2 + (r.z - H.z) ** 2 < ((l.hand ? LONG.hand : LONG.foot) + more) ** 2;
};
// no rock between the joint and the hold: round a sharp lip an arm does not go
function sees(W, s, l, x, y, z, nx, ny, nz, lead = 0) {
  root(s, l, H).addScaledVector(s.go, lead);
  const k = 0.1,
    r = rayRock(W, H.x, H.y, H.z, x + nx * k, y + ny * k, z + nz * k, SEEN);
  return !r;
}
// the rock at home, farther in toward the body where there is none out there (an edge, the top)
function atHome(W, s, l, on, more = 0.03, lead = 0) {
  // lead: how far he goes until it lands
  home(s, l, C, on);
  for (const k of [0, 0.25, 0.5, 0.75]) {
    V.copy(C).lerp(s.q, k);
    const r = place(W, s, V.x, V.y, V.z);
    if (r && within(s, l, r, more, lead) && sees(W, s, l, r.x, r.y, r.z, r.nx, r.ny, r.nz, lead)) return r;
  }
  root(s, l, V).addScaledVector(s.go, lead * 0.6);
  return place(W, s, V.x, V.y, V.z); // round a corner: straight down from the shoulder
}
const put = (l, r) => {
  l.p.set(r.x, r.y, r.z);
  l.n.set(r.nx, r.ny, r.nz);
  l.hold = r.hold;
  l.kind = r.kind;
  l.on = true;
  l.t = l.T = 0;
  l.lift = 0;
};
const aim = (l, r) => {
  l.to.set(r.x, r.y, r.z);
  l.nt.set(r.nx, r.ny, r.nz);
  l.h1 = r.hold;
  l.k1 = r.kind;
};
const lift = (l, T) => {
  l.on = false;
  l.t = l.late = 0;
  l.T = T;
  l.from.copy(l.p);
  l.n0.copy(l.n);
};
export function startLimbs(W, s) {
  s.limbs = ORDER.map(([k, sd], i) => ({
    k,
    sd,
    hand: k.endsWith('Hand'),
    i,
    p: new THREE.Vector3(),
    n: new THREE.Vector3(),
    from: new THREE.Vector3(),
    to: new THREE.Vector3(),
    nt: new THREE.Vector3(),
    n0: new THREE.Vector3(),
    on: true,
    t: 0,
    T: 0,
    hold: 0,
    h1: 0,
    kind: 'rock',
    k1: 'rock',
    lift: 0,
    since: 0,
  }));
  for (const l of s.limbs) {
    const r = atHome(W, s, l, 0, 9);
    if (r) put(l, r);
    else {
      home(s, l, l.p).addScaledVector(s.n, -s.d);
      l.n.copy(s.n);
    }
  }
  s.gait = 0;
  s.last = -1;
  s.first = 1;
  s.fuss = s.high = 0;
}
// A jump to another hold: in the air (u 0..1) the arms go up and the legs trail, long; once the hands have it the feet swing in, one after the other
export function air(s, u) {
  for (const l of s.limbs) {
    const e = l.hand ? smooth(u / 0.45) : smooth((u - 0.12) / 0.4),
      a = l.hand ? 1.05 : -0.84 + 0.2 * smooth((u - 0.6) / 0.4),
      b = (l.hand ? 0.2 : 0.11) * l.sd,
      c = l.hand ? 0.06 - s.d : -0.04 - 0.12 * u;
    V.set(
      s.p.x + s.f.x * a + s.l.x * b + s.n.x * c,
      s.p.y + s.f.y * a + s.l.y * b + s.n.y * c,
      s.p.z + s.f.z * a + s.l.z * b + s.n.z * c,
    );
    l.p.lerpVectors(l.from, V, e);
    l.n.lerpVectors(l.n0, s.n, e).normalize();
    l.lift = 0.06 * e;
  }
}
export function swingIn(s) {
  for (const l of s.limbs)
    if (!l.hand) {
      l.to.copy(l.p);
      l.nt.copy(l.n);
      l.h1 = l.hold;
      l.k1 = l.kind;
      l.p
        .copy(s.p)
        .addScaledVector(s.f, -0.66)
        .addScaledVector(s.l, l.sd * 0.11)
        .addScaledVector(s.n, -0.16);
      lift(l, l.sd > 0 ? 0.2 : 0.32);
    }
}
export const feetIn = (s, dt) => {
  let all = true;
  for (const l of s.limbs) if (!l.on && !fly(l, dt, 0.05)) all = false;
  return all;
};
// on its way: from where it was, over the rock, to where it lands
function fly(l, dt, high) {
  l.t += dt;
  const u = min(1, l.t / l.T),
    e = smooth(u);
  l.p.lerpVectors(l.from, l.to, e);
  l.n.lerpVectors(l.n0, l.nt, e);
  if (l.n.lengthSq() < 0.01) l.n.copy(l.nt);
  l.n.normalize();
  l.lift = high * sin(PI * min(1, u * 1.05));
  l.p.addScaledVector(l.n, l.lift);
  if (u >= 1) {
    l.on = true;
    l.p.copy(l.to);
    l.n.copy(l.nt);
    l.hold = l.h1;
    l.kind = l.k1;
    l.lift = 0;
    l.since = 0;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- spider: a hand and the other foot together, then the other two
export const gaitOf = (v) => {
  const k = smooth((v - 0.6) / 5);
  return { cycle: 0.62 + 1.88 * k, duty: 0.66 - 0.395 * k };
}; // m per round of all four; share of it that a limb holds
export function spiderLimbs(W, s, v, dt) {
  const { cycle, duty } = gaitOf(v),
    go = v > 0.22,
    g0 = s.gait;
  if (go) s.gait += (v * dt) / cycle;
  let land = null;
  for (const l of s.limbs) {
    const at = s.gait + (l.i < 2 ? 0 : 0.5) + (l.hand ? 0.04 : 0),
      was = at - (s.gait - g0);
    l.since += dt;
    if (l.on) {
      const due = go && Math.floor(at - duty) > Math.floor(was - duty),
        far = l.since > 0.04 && (!within(s, l, l.p, 0.02) || !sees(W, s, l, l.p.x, l.p.y, l.p.z, l.n.x, l.n.y, l.n.z)),
        off =
          !go &&
          s.still > 0.12 &&
          s.limbs.every((x) => x.on) &&
          l.p.distanceToSquared(home(s, l, C).addScaledVector(s.n, -s.d)) > 0.05;
      if (!due && !far && !off) continue;
      const u = at + duty;
      lift(l, go ? clamp(((Math.ceil(u + 0.08) - u) * cycle) / max(v, 0.3), 0.14, 0.34) : 0.17); // down again when its turn comes round
    }
    // while it is off the rock the place it goes to goes with him: ahead by half of what he does while it holds. Where there is none (over an edge) it stays in the air
    const left = go ? v * (l.T - l.t) : 0,
      r = atHome(W, s, l, left + (go ? cycle * duty * 0.5 : 0), 0, left),
      e = l.t === 0 ? 1 : min(1, 28 * dt),
      most = l.t === 0 ? Infinity : 0.09 + 0.5 * (1 - l.t / l.T);
    if (r) {
      const x = (r.x - l.to.x) * e,
        y = (r.y - l.to.y) * e,
        z = (r.z - l.to.z) * e,
        k = min(1, most / (sqrt(x * x + y * y + z * z) || 1));
      l.to.x += x * k;
      l.to.y += y * k;
      l.to.z += z * k;
      l.nt.set(r.nx, r.ny, r.nz);
      l.h1 = r.hold;
      l.k1 = r.kind;
    } else {
      l.to.lerp(home(s, l, C, left * 0.5).addScaledVector(s.n, -0.2), e);
      l.nt.copy(s.n);
      l.h1 = 0;
      l.k1 = 'air';
    }
    if (l.t + dt >= l.T) {
      const q = r && place(W, s, l.to.x, l.to.y, l.to.z, 0.5);
      if (
        q &&
        ((l.late += dt) > 0.1 || (q.x - l.to.x) ** 2 + (q.y - l.to.y) ** 2 + (q.z - l.to.z) ** 2 < 0.012) &&
        within(s, l, q, 0.04) &&
        sees(W, s, l, q.x, q.y, q.z, q.nx, q.ny, q.nz)
      )
        aim(l, q);
      else l.t = max(0, l.T - dt * 1.5);
    }
    if (fly(l, dt, 0.05 + 0.05 * min(1, v / 4))) land = l;
    else l.p.addScaledVector(s.l, l.sd * (l.hand ? 0.13 : 0.22) * sin((PI * l.t) / l.T) * min(1, v / 2)); // a foot goes round outside, not past the hip
  }
  return land;
}

// ---------------------------------------------------------------- climber: one at a time, to the best hold
const RING = [
  [0, 0],
  [0.11, 0],
  [-0.11, 0],
  [0, 0.11],
  [0, -0.11],
  [0.2, 0.09],
  [0.2, -0.09],
  [-0.17, 0.12],
  [-0.17, -0.12],
  [0.06, 0.24],
  [0.06, -0.24],
  [0.3, 0],
];
// the best hold for limb l round its home, `on` metres ahead → what is there as { x .. hold, worth }, or null
const BEST = {};
export function findHold(W, s, l, on, lead = 0) {
  // lead: how far the body itself goes until the limb is there
  home(s, l, C, on + lead);
  let best = -Infinity,
    got = null;
  const wide = l.hand ? 1 : 0.8;
  const weigh = (r, off) => {
    // a hand wants an edge, a foot anything that is not smooth; both want to be where the body needs them
    if (!within(s, l, r, l.hand ? 0.03 : -0.01, lead)) return;
    const side = ((r.x - s.p.x) * s.l.x + (r.y - s.p.y) * s.l.y + (r.z - s.p.z) * s.l.z) * l.sd,
      along =
        (r.x - s.p.x) * s.f.x +
        (r.y - s.p.y) * s.f.y +
        (r.z - s.p.z) * s.f.z -
        lead * (s.go.x * s.f.x + s.go.y * s.f.y + s.go.z * s.f.z);
    let w =
      (l.hand ? 1.1 : 0.6) * r.hold -
      2.2 * off * off -
      (side < 0.02 ? 1.5 * (0.02 - side) + 0.4 : 0) +
      (r.kind === 'ledge' ? 0.15 : 0);
    if (l.hand ? along < 0.25 : along > -0.28) w -= 0.6;
    if (l.hand && s.high) w -= 4 * abs(along - s.high);
    if (r.ny < -0.5) w -= 0.5;
    for (const m of s.limbs)
      if (m !== l && m.on && (m.p.x - r.x) ** 2 + (m.p.y - r.y) ** 2 + (m.p.z - r.z) ** 2 < 0.02) w -= 0.5;
    if (w > best && sees(W, s, l, r.x, r.y, r.z, r.nx, r.ny, r.nz, lead)) {
      best = w;
      got = copy(BEST, r);
      got.worth = w;
    }
  };
  for (const [a, b] of RING) {
    const x = C.x + (s.f.x * a + s.l.x * b) * wide,
      y = C.y + (s.f.y * a + s.l.y * b) * wide,
      z = C.z + (s.f.z * a + s.l.z * b) * wide,
      r = place(W, s, x, y, z, 0.75);
    if (r) weigh(r, sqrt(a * a + b * b));
  }
  // a wall to the side within reach, facing him: in a corner or a chimney he bridges
  if (!l.hand || s.bridge) {
    root(s, l, H);
    const d = l.sd * (l.hand ? 0.6 : 0.8),
      k = l.hand ? 0.15 : -0.5,
      r = rayRock(
        W,
        H.x,
        H.y,
        H.z,
        H.x + s.l.x * d + s.f.x * k + s.go.x * on * 0.6,
        H.y + s.l.y * d + s.f.y * k + s.go.y * on * 0.6,
        H.z + s.l.z * d + s.f.z * k + s.go.z * on * 0.6,
        O,
      );
    if (r && (r.nx * s.l.x + r.ny * s.l.y + r.nz * s.l.z) * l.sd < -0.6) {
      r.hold = max(r.hold, 0.55);
      weigh(r, 0.1);
      if (got && got.x === r.x && got.y === r.y) got.kind = 'bridge';
    }
  }
  return got;
}
// how far a limb is behind where it belongs, along the way he goes
const behind = (s, l) => {
  home(s, l, C);
  return (C.x - l.p.x) * s.go.x + (C.y - l.p.y) * s.go.y + (C.z - l.p.z) * s.go.z;
};
// The rhythm of going up: a foot, the other foot, while he hangs on long arms and the hips hardly rise; then a hand, the other hand,
// while the legs push him up. s.hands says which half it is, surge() how fast the body goes in it, as a share of its mean speed
export const surge = (s, pace) => {
  const m = s.limbs.find((l) => !l.on),
    k = 0.6 * clamp(1.7 - pace, 0.3, 1) * abs(s.go.x * s.f.x + s.go.y * s.f.y + s.go.z * s.f.z);
  return m ? 1 + (m.hand ? k : -k) : 1;
};
export function climberLimbs(W, s, v, dt) {
  let moving = null,
    landed = null;
  for (const l of s.limbs) {
    l.since += dt;
    if (!l.on) moving = l;
  }
  const go = v > 0.06,
    stride = clamp(0.4 + 0.14 * v, 0.42, 0.62),
    up = go ? abs(s.go.x * s.f.x + s.go.y * s.f.y + s.go.z * s.f.z) : 0,
    ahead = stride * 0.46;
  s.rise = (s.rise || 0) + (up - (s.rise || 0)) * min(1, 5 * dt);
  s.sinks =
    (s.sinks || 0) +
    ((go && s.go.x * s.f.x + s.go.y * s.f.y + s.go.z * s.f.z < -0.3 ? 1 : 0) - (s.sinks || 0)) * min(1, 5 * dt);
  const step = (l) =>
    go ? ahead + up * (l.hand ? 0.05 : 0.12) * (l.sd === (l.hand ? -s.first : s.first) ? 1 : -1) : 0; // never two feet side by side: the one that goes first goes high, the other stays low
  const lead = (l, t) => (go ? min(0.3, v * t * surge(s, v)) : 0);
  if (moving) {
    if (moving.t < moving.T * 0.5 || !go) {
      const r = findHold(W, s, moving, step(moving), lead(moving, moving.T - moving.t));
      if (r && (r.worth > (moving.worth ?? -9) + 0.25 || (!go && !within(s, moving, moving.to, 0.02)))) {
        aim(moving, r);
        moving.worth = r.worth;
      }
    } // he sees a better one on the way
    if (fly(moving, dt, moving.hand ? 0.07 : 0.05)) {
      landed = moving;
      if (landed.hand === !!s.hands) {
        if ((s.beat = (s.beat || 0) + 1) > 1) {
          s.hands = !s.hands;
          s.beat = 0;
        }
      }
    }
  }
  // at rest the lower hand goes up beside the other, so that both arms are long; twice at most, then he is still
  const along = (l) => (l.p.x - s.p.x) * s.f.x + (l.p.y - s.p.y) * s.f.y + (l.p.z - s.p.z) * s.f.z,
    far = go ? 0 : s.limbs.reduce((a, l) => (l.hand ? max(a, along(l)) : a), 0);
  if (go) s.fuss = 0;
  s.high = go ? 0 : clamp(far, 0.93, 1);
  const low = (l) => !go && l.hand && s.fuss < 2 && far - along(l) > 0.07;
  if (!moving || landed) {
    // the next: the one that is farthest behind, up and down the other one of the pair; never the same twice unless it must
    let next = null,
      most = go ? stride * 0.14 : 0.16;
    for (const l of s.limbs) {
      const out = within(s, l, l.p, go && behind(s, l) < 0 ? 0.12 : 0.02) ? 0 : 0.5,
        d =
          (go ? behind(s, l) : sqrt(l.p.distanceToSquared(home(s, l, C).addScaledVector(s.n, -s.d))) - 0.16) +
          out -
          (l.i === s.last ? 0.2 : 0) +
          (l.hand === !!s.hands ? 0.4 * stride * up : 0) +
          (low(l) ? 0.4 : 0);
      if (d > most) {
        most = d;
        next = l;
      }
    }
    if (next) {
      if (next.hand !== !!s.hands && up > 0.5) {
        s.hands = next.hand;
        s.beat = 0;
      }
      if (!next.hand && !s.beat) s.first = next.sd;
      next.on = false;
      const T = go ? clamp((stride / max(0.3, v) / 4) * 0.92, 0.1, 0.46) : 0.34,
        r = findHold(W, s, next, step(next), lead(next, T));
      next.on = true;
      if (r) {
        if (!go && next.hand) s.fuss++;
        lift(next, T);
        aim(next, r);
        next.worth = r.worth;
        s.last = next.i;
      }
    }
  }
  return landed;
}
// how well he holds on: the mean of what the hands have, 0..1;  how much the limbs are stretched, 1 = at their end
export const grip = (s) => {
  let a = 0,
    n = 0;
  for (const l of s.limbs) {
    const k = l.hand ? 1.4 : 0.6;
    a += (l.on ? l.hold : 0.6 * l.h1) * k;
    n += k;
  }
  return a / n;
};
// (of those he is going away from along `way`)
export function stretch(s, way) {
  let m = 0;
  for (const l of s.limbs)
    if (l.on) {
      root(s, l, H);
      if ((l.p.x - H.x) * way.x + (l.p.y - H.y) * way.y + (l.p.z - H.z) * way.z < -0.15)
        m = max(m, H.distanceTo(l.p) / (l.hand ? LONG.hand : LONG.foot));
    }
  return m;
}
