// The third-person camera while he is on rock (body.state 'skin'): it goes round with the surface, so that up the wall is up the
// screen, stands out from the rock, a little behind the way he goes, and sees what comes. It works on the same springs as the follow
// camera (js/move/follow.js), which calls it first in every tick: so there is nothing to join when he comes onto the rock or leaves it.
//   climbView(F, b, dt)   F = the Follow; → true when it has moved the camera
//   aimOf(m)              where the middle of the view points, as seen from his head: { view (yaw), tilt (up) }, for the line to an edge
import * as THREE from 'three';
import { follow } from '../anim/blend.js';
import { clamp } from './common.js';
import { nearRock, rayRock, inRock, smooth } from './climb-holds.js';

const V3 = () => new THREE.Vector3(),
  O = V3(),
  D = V3(),
  P = V3(),
  E = V3(),
  HIT = {},
  angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  toward = (o, az, el) => o.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
const CLEAR = 0.34,
  LOW = -1.12,
  HIGH = 1.2,
  LEAST = 2.5; // m round the lens; how far up and down it may look (rad): never straight up, or the picture would turn over; m: not nearer to him than this while there is any other way
const SOON = [0, 0.3, 0.65],
  WEIGH = [0.4, 0.35, 0.25],
  EVERY = 4; // s: where he is now and where he will be; what each of them counts; ticks from one look round to the next
const TURNS = [[0, 0]];
for (const e of [0, 0.45, -0.45, 0.9, -0.9])
  for (const a of [0, 0.4, -0.4, 0.85, -0.85, 1.4, -1.4, 2.1, -2.1]) if (a || e) TURNS.push([a, e]);

// where he will be: along the rock with the speed he has → K.way [{ p a little out of the rock, n }]
function ahead(W, s, K) {
  const way = (K.way ||= SOON.map(() => ({ p: V3(), n: V3() }))),
    v = E.copy(s.v);
  way[0].p.copy(s.p).addScaledVector(s.n, 0.25);
  way[0].n.copy(s.n);
  for (let i = 1; i < way.length; i++) {
    const w = way[i],
      a = way[i - 1],
      dt = SOON[i] - SOON[i - 1];
    w.p.copy(a.p);
    w.n.copy(a.n);
    if (v.lengthSq() < 0.1) continue;
    const l = v.length(),
      f = rayRock(W, a.p.x, a.p.y, a.p.z, a.p.x + v.x * dt, a.p.y + v.y * dt, a.p.z + v.z * dt, HIT),
      k = f ? Math.max(0, f.d - 0.3) / l : dt;
    w.p.addScaledVector(v, k);
    const r = nearRock(W, w.p.x, w.p.y, w.p.z, HIT, 3);
    if (!r) continue;
    if (r.d > 0.05) {
      w.n.set(w.p.x - r.x, w.p.y - r.y, w.p.z - r.z).multiplyScalar(1 / r.d);
      if (f) w.n.lerp(D.set(f.nx, f.ny, f.nz), 0.5).normalize();
    } else w.n.set(r.nx, r.ny, r.nz);
    w.p.set(r.x, r.y, r.z).addScaledVector(w.n, 0.55);
    v.addScaledVector(w.n, -v.dot(w.n));
    const q = v.length();
    if (q > 0.01) v.multiplyScalar(l / q);
  }
  return way;
}
// the best way to look from: room for the lens now and where he goes, near the way it should look from and near the way it looks from → K.pick { az, el, free }
function look(W, K, az, el, A, B, most) {
  const pick = (K.pick ||= { az, el, free: 0, ok: true }),
    good = Math.max(LEAST, most * 0.85);
  toward(O, az, el);
  toward(D, A, B);
  let best = -9;
  const ox = O.x,
    oy = O.y,
    oz = O.z,
    dx = D.x,
    dy = D.y,
    dz = D.z,
    n = TURNS.length;
  for (let i = -2; i < n; i++) {
    const a = i === -2 ? A : i === -1 ? pick.az : az + TURNS[i][0],
      e = i === -2 ? B : i === -1 ? pick.el : clamp(el + TURNS[i][1], LOW, HIGH);
    toward(P, a, e);
    const far = Math.acos(clamp(P.x * ox + P.y * oy + P.z * oz, -1, 1)),
      turn = Math.acos(clamp(P.x * dx + P.y * dy + P.z * dz, -1, 1));
    let w = 1.02 - 0.2 * far - 0.13 * turn + (i === -1 ? 0.04 : 0);
    if (w <= best) continue;
    let free = 0;
    for (let k = 0; k < SOON.length && w > best; k++) {
      const r = Math.min(room(W, K.way[k].p, a, e, most), good);
      if (!k) free = r;
      w -= WEIGH[k] * (1 - r / good) + (r < LEAST ? 0.25 * WEIGH[k] : 0);
    }
    if (w > best) {
      best = w;
      K.next = { az: a, el: e, free };
    }
  }
  Object.assign(pick, K.next);
  return pick;
}

export function climbView(F, b, dt) {
  const s = b.skin;
  if (F.m.world.skins?.length) remember(F, dt);
  if (!s) {
    if (F.rock) {
      F.rock = null;
      F.el = clamp(F.tall.x, -0.45, 1.45);
      F.joining = { age: 0 };
      afresh(F);
    }
    return false;
  }
  const fresh = !F.rock,
    K = (F.rock ||= {
      out: [0, 1, 2].map(() => ({ x: 0, v: 0 })),
      el: { x: 0, v: 0 },
      tilt: { x: 0, v: 0 },
      up: { x: 0, v: 0 },
      n: s.n.clone(),
      go: V3(),
      blind: 0,
      tick: 0,
      cut: -9,
      cuts: 0,
    });
  const { m } = F,
    W = m.world,
    v = s.v.length(),
    spider = s.who === 'spider',
    soft = (x) => 1 - Math.exp(-x * dt),
    rest = m.time - F.rig.lastOrbit;
  F.auto = F.rig.autoCam ? smooth((rest - 1.5) / 1.8) : 0;
  F.rope = F.joining = null;
  F.hung = false;
  F.since = 9;
  if (Math.hypot(b.pos.x - F.px.x, b.pos.z - F.pz.x) > 4 || Math.abs(b.pos.y - F.py.x) > 6) {
    F.reset(F.az - Math.PI);
    K.out.forEach((o) => {
      o.x = o.v = 0;
    });
  }
  (F.wasAt ||= V3()).copy(b.pos); // rock-cam.js would take the way he climbed for a leap
  // ---- the point: his hips, a little ahead of him along the rock. On foot it goes evenly, though he goes in pushes
  const at = spider ? 11 : 6;
  follow(F.vx, b.vel.x, spider ? 9 : 2.5, dt);
  follow(F.vz, b.vel.z, spider ? 9 : 2.5, dt);
  follow((K.vy ||= { x: b.vel.y, v: 0 }), b.vel.y, spider ? 60 : 2.5, dt);
  follow(F.px, b.pos.x, at, dt, F.vx.x);
  follow(F.pz, b.pos.z, at, dt, F.vz.x);
  follow(F.py, b.pos.y, spider ? 9 : 5, dt, K.vy.x * 0.95);
  follow(F.h, s.e + 0.2 * smooth(s.n.y / 0.4 + 1), 5, dt);
  const a = clamp(v * 0.19, 0, 1.3) / Math.max(0.1, v);
  follow(F.lead[0], s.v.x * a, 3.2, dt);
  follow(F.lead[1], s.v.z * a, 3.2, dt);
  follow(F.up, s.v.y * a, 3.2, dt);
  F.dip.v += (-225 * F.dip.x - 16.5 * F.dip.v) * dt;
  F.dip.x += F.dip.v * dt;
  follow(F.side, 0, 3, dt);
  follow(F.dodge, 0, 4, dt);
  follow(F.lift, 0, 6, dt);
  // ---- the direction: out of the rock where he is and will be, turned back against the way he goes; on rock that lies back more behind him than over him
  const way = ahead(W, s, K);
  O.set(0, 0, 0);
  way.forEach((w, i) => O.addScaledVector(w.n, WEIGH[i]));
  if (O.lengthSq() < 0.05) O.copy(s.n);
  K.n.lerp(O.normalize(), soft(7)).normalize();
  K.go.lerp(v > 0.4 ? D.copy(s.v).multiplyScalar(1 / Math.max(v, 2.5)) : D.set(0, 0, 0), soft(3.2));
  const lies = smooth((K.n.y - 0.2) / 0.65),
    back = 0.16 + 0.34 * Math.min(1, K.go.length()) + lies * 0.85;
  O.copy(K.n).multiplyScalar(Math.cos(back));
  if (K.go.length() > 0.15) O.addScaledVector(D.copy(K.go).normalize(), -Math.sin(back));
  else if (lies > 0.3) O.addScaledVector(D.copy(s.f), -Math.sin(back));
  else O.y += 0.08;
  O.normalize();
  const flat = Math.hypot(O.x, O.z),
    el0 = clamp(Math.asin(clamp(O.y, -1, 1)), LOW, HIGH),
    az0 = flat > 0.22 ? Math.atan2(O.x, O.z) : F.az,
    most = F.want.x;
  if (fresh) {
    K.el.x = F.tall.x;
    K.el.v = 0;
  }
  if (fresh || K.tick++ % EVERY === 0 || K.blind > 0.05) look(W, K, az0, el0, F.az, F.tall.x, most);
  const pick = K.pick,
    { az, el } = pick;
  // a cut: only where rock stays between him and the lens, and there is a place that sees him
  const { x: cx, y: cy, z: cz } = m.api.camera.position;
  let cut = fresh && inRock(W, cx, cy, cz);
  if (K.blind > 0.12 && m.time - K.cut > 0.8 && pick.free > LEAST && F.auto > 0.5) cut = true;
  if (cut) {
    F.az = az;
    F.el = K.el.x = el;
    K.el.v = K.tilt.x = K.tilt.v = F.turn.x = F.turn.v = 0;
    F.dist.x = Math.max(1.3, Math.min(pick.free, most));
    F.dist.v = 0;
    K.blind = 0;
    K.cut = m.time;
    K.cuts++;
    F.lead.forEach((l) => {
      l.v = 0;
    });
  }
  const off = angle(az - F.az),
    tight = 1 + 0.9 * smooth((0.8 - (K.free ?? 9) / most) / 0.4),
    cap = 2.5 * tight,
    sure = Math.abs(angle(az - az0)) < 0.01 ? smooth((flat - 0.15) / 0.35) : smooth((Math.cos(el) - 0.2) / 0.4);
  follow(F.turn, clamp(off * 3.4 * tight, -cap, cap) * F.auto * sure * (Math.abs(off) > 2.8 ? 0.5 : 1), 10, dt);
  F.az = angle(F.az + F.turn.x * dt);
  follow(K.tilt, clamp((el - F.el) * 3 * tight, -1.7 * tight, 1.7 * tight) * F.auto, 10, dt);
  F.el += K.tilt.x * dt;
  follow(K.el, F.el, 14, dt);
  F.tall.x = K.el.x;
  F.tall.v = K.el.v;
  const wide = F.portrait ? 1.2 : 1,
    sp = smooth((v - 1.5) / 5.5);
  follow(F.want, clamp((spider ? 4.1 + 1.5 * sp : 3.9) * wide, 3.5, 6.4) * F.zoom, 2.4, dt);
  follow(F.fov, F.fovBase() + 6 * sp, 3, dt);
  // ---- out of the rock: first the point, then the lens. It comes in and goes out at a limited speed; where he is hidden for a moment, for a moment
  const { T, C } = F;
  T.set(
    F.px.x + F.lead[0].x + Math.cos(F.az) * F.side.x,
    F.py.x + F.h.x + F.up.x + F.dip.x,
    F.pz.x + F.lead[1].x - Math.sin(F.az) * F.side.x,
  );
  const r = nearRock(W, T.x, T.y, T.z, HIT, 0.9),
    e = r && r.d < 0.5 ? 0.5 - r.d : 0;
  ['x', 'y', 'z'].forEach((k, j) => {
    const o = K.out[j];
    follow(o, e ? r['n' + k] * e : 0, e ? 16 : 5, dt);
    T[k] += o.x;
  });
  const free = room(W, T, F.az, F.tall.x, most),
    soon = room(
      W,
      P.copy(T)
        .addScaledVector(s.v, 0.22)
        .addScaledVector(s.n, 0.1 - 0.22 * s.v.dot(s.n)),
      F.az + F.turn.x * 0.22,
      F.tall.x + K.tilt.x * 0.22,
      most,
    ),
    d = F.dist,
    none = pick.free < LEAST;
  K.free = Math.min(free, soon);
  const to = none || F.auto < 0.5 ? Math.max(1.2, K.free) : Math.max(LEAST, K.free);
  follow(d, Math.min(to, most), to < d.x ? 10 : 2.2 + 3 * smooth((3.6 - d.x) / 1.5), dt);
  if (d.v < -9) d.v = -9;
  F.at(C, T, F.az, d.x);
  const g = m.terrainY(C.x, C.z) + 0.6 - C.y;
  follow(K.up, g > 0 && g + C.y < T.y + 1.5 ? g + 0.05 : 0, g > K.up.x ? 18 : 6, dt);
  C.y += K.up.x;
  const hidden =
    free < d.x - 0.1 &&
    (!!rayRock(W, C.x, C.y, C.z, s.p.x + s.n.x * 0.15, s.p.y + s.n.y * 0.15, s.p.z + s.n.z * 0.15, HIT) ||
      inRock(W, C.x, C.y, C.z));
  K.blind = hidden ? K.blind + dt : Math.max(0, K.blind - 3 * dt);
  join(F, K, cut, fresh, dt);
  F.write();
  return true;
}
// What the follow camera remembers of the lens is from before the climb: its way aside, its speed, what hid him. From here it begins anew
function afresh(F) {
  if (F.slip) F.slip.at = null;
  if (F.raw) F.raw.n = 0;
  if (F.ease) for (const k of ['x', 'y', 'z']) F.ease[k].x = F.ease[k].v = 0;
  F.hid = F.legs = F.crowd = 0;
  F.peeks = F.way = null;
  F.tight = F.dist.x;
}
// From the view he had before he took hold: what is left of the way between the two, and of the speed, goes out softly
const spots = (F, o) => {
  const { controls, camera } = F.m.api;
  return (
    ['x', 'y', 'z'].forEach((k, j) => {
      o[j] = controls.target[k];
      o[j + 3] = camera.position[k];
    }),
    o
  );
};
function remember(F, dt) {
  const now = spots(F, []),
    L = F.seen;
  F.seen = { at: now, v: now.map((x, j) => (L ? clamp((x - L.at[j]) / dt, -20, 20) : 0)) };
}
// the same when he is off the rock again: js/move/follow.js calls it before it writes the camera
export function eased(F, dt) {
  const K = F.joining;
  if (!K) return;
  join(F, K, false, !K.age, dt);
  if ((K.age += dt) > 1.2) F.joining = null;
}
function join(F, K, cut, fresh, dt) {
  const { T, C } = F,
    raw = [T.x, T.y, T.z, C.x, C.y, C.z];
  if (fresh) {
    const L = F.seen;
    K.join = raw.map((x, j) => ({ x: L && !cut ? L.at[j] + L.v[j] * dt - x : 0, v: 0 }));
    K.v0 = L?.v;
    if (K.join.some((o) => Math.abs(o.x) > 3))
      K.join.forEach((o) => {
        o.x = 0;
      });
  } else {
    K.join.forEach((o, j) => {
      if (K.v0 && !cut && o.x) o.v = clamp(K.v0[j] - (raw[j] - K.raw[j]) / dt, -8, 8);
      if (cut) o.x = o.v = 0;
      follow(o, 0, 7, dt);
    });
    K.v0 = null;
  }
  K.raw = raw;
  ['x', 'y', 'z'].forEach((k, j) => {
    T[k] += K.join[j].x;
    C[k] += K.join[j + 3].x;
  });
}
// how far out the lens can be in this direction (m)
function room(W, T, az, el, most) {
  const c = Math.cos(el) * most,
    r = rayRock(W, T.x, T.y, T.z, T.x + Math.sin(az) * c, T.y + Math.sin(el) * most, T.z + Math.cos(az) * c, HIT);
  return r ? Math.max(0, r.d - CLEAR) : most;
}

export function aimOf(m) {
  const b = m.body,
    { camera, controls } = m.api;
  if (!b) return null;
  if (m.cam === 'first') return { view: m.look.yaw, tilt: m.look.pitch };
  const c = camera.position,
    d = D.copy(controls.target).sub(c).normalize(),
    far = 32,
    r = rayRock(m.world, c.x, c.y, c.z, c.x + d.x * far, c.y + d.y * far, c.z + d.z * far, HIT),
    k = r ? r.d : far;
  const x = c.x + d.x * k - b.pos.x,
    y = c.y + d.y * k - b.pos.y - 1.6,
    z = c.z + d.z * k - b.pos.z;
  return { view: Math.atan2(x, z), tilt: Math.atan2(y, Math.hypot(x, z)) };
}
