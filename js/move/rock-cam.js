// What the follow camera (js/move/follow.js) does beside rock and in a long fall. On rock itself it is js/move/climb-cam.js.
//   falling(F, b)              0 in a jump, 1 in a fall: the camera then goes down with him and looks down where he is going. Sooner when
//                              a wall has pushed the lens close to him: there he is out of the picture after a metre
//   jumped(F, p)               was he put somewhere else since the last tick? Only then may the view cut
//   rockRoom(F, eye, T, D)     how far out the lens can stand now, and in the next third of a second → ROOM { now, soon }
//   rockWay(F, b, az, D)       the way to look from, near az, that has room for the lens; az itself when that has
import * as THREE from 'three';
import { clamp } from './common.js';
import { rayRock } from './climb-holds.js';

const A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  HIT = {},
  ROOM = { now: 0, soon: 0 },
  angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  soft = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  };
const AHEAD = 0.34,
  LENS = 0.26,
  OFFS = [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.1, -2.1, 2.7, -2.7];

export function falling(F, b) {
  if (b.state !== 'air' && !b.flew) {
    if (!F.m.world.skins?.length || b.state === 'swing') return 0;
    F.sink = b.vel.y < -1 ? b.vel.y : (b.grade || 0) * Math.hypot(b.vel.x, b.vel.z);
    return soft((-F.sink - 2.5) / 3);
  }
  F.sink = b.vel.y;
  const close = clamp(1.6 - (2 * F.dist.x) / F.want.x, 0, 1);
  return soft((-b.vel.y - (b.flew ? 13 : 5.5 - 3.5 * close)) / (b.flew ? 6 : 4.5 - close));
}
// 1 as a rule; toward 0 when rock has pushed the lens up to him: then the view turns on him, not on a place ahead of him
export function closeUp(F, dt, snap) {
  if (!F.m.world.skins?.length) return 1;
  const to = soft((F.dist.x / F.want.x - 0.25) / 0.4);
  F.open = snap ? 1 : F.open + (to - F.open) * (1 - Math.exp(-12 * dt));
  return F.open;
}
export function jumped(F, p) {
  const w = (F.wasAt ||= new THREE.Vector3(NaN)),
    far = w.distanceToSquared(p) > 16;
  w.copy(p);
  return far;
}

export function rockRoom(F, eye, T, D) {
  const W = F.m.world;
  ROOM.now = W.clearLine(eye, F.at(B, T, F.az, D), LENS);
  A.set(F.vx.x, clamp(F.py.v, -12, 4), F.vz.x)
    .multiplyScalar(AHEAD)
    .add(eye);
  let k = AHEAD;
  const r = rayRock(W, eye.x, eye.y, eye.z, A.x, A.y, A.z, HIT);
  if (r) k *= clamp((r.d - 0.4) / Math.max(0.01, eye.distanceTo(A)), 0, 1); // he will not go through the wall either
  A.lerpVectors(eye, A, k / AHEAD);
  F.at(B, T, F.az + F.turn.x * AHEAD, D, F.vx.x * k, F.vz.x * k);
  B.y += A.y - eye.y;
  ROOM.soon = W.clearLine(A, B, LENS);
  return ROOM;
}
function room(F, b, az, el, D) {
  const x = F.px.x,
    y = F.py.x + Math.max(0.5, F.h.x),
    z = F.pz.x,
    c = Math.cos(el) * D,
    r = rayRock(F.m.world, x, y, z, x + Math.sin(az) * c, y + Math.sin(el) * D, z + Math.cos(az) * c, HIT);
  return r ? Math.max(0, r.d - LENS) : D;
}
export function rockWay(F, b, az, D) {
  const el = F.tall.x,
    here = room(F, b, az, el, D);
  if (here > D * 0.75 || !F.m.world.skins.some((s) => s.near(b.pos.x, b.pos.y + 1, b.pos.z, D + 1))) {
    F.around = 0;
    return az;
  }
  let best = here / D,
    at = 0;
  for (const o of OFFS) {
    const v =
      Math.min(room(F, b, az + o, el, D), D * 0.85) / D -
      0.13 * Math.abs(o) -
      0.07 * Math.abs(angle(az + o - F.az)) +
      (Math.sign(o) === Math.sign(F.around || 0) ? 0.12 : 0);
    if (v > best + 0.04) {
      best = v;
      at = o;
    }
  }
  F.around = at;
  return az + at;
}
