// The camera in the wingsuit (js/move/wingsuit.js): behind him along his flight path and a little above, so the ground and the wall
// he flies along are in the picture with him; wider with speed. Dragged by hand, it keeps that side of him for a while.
//   suitCam(rig, dt)      in place of the follow camera's step (js/move/camera.js follow), while the suit is spread
import * as THREE from 'three';

const soft = (x) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
};
const DIR = new THREE.Vector3(),
  WANT = new THREE.Vector3(),
  LOOK = new THREE.Vector3();

export const SUIT_CAM = { back: 6.2, perSpeed: 0.05, up: 1.7, ahead: 16, fov: [62, 88], fovFrom: 15, fovTo: 60 };

export function suitCam(rig, dt) {
  const m = rig.m,
    { camera, controls } = m.api,
    b = m.body,
    T = b.trick,
    C = SUIT_CAM,
    sp = b.vel.length();
  if (sp > 4) DIR.copy(b.vel).divideScalar(sp);
  else DIR.set(Math.sin(b.yaw), -0.4, Math.cos(b.yaw)).normalize();
  const S = (rig.suit ||= {
    pos: camera.position.clone(),
    dir: DIR.clone(),
    fov: camera.fov,
    orbit: new THREE.Vector3(),
  });
  if (rig.suitFresh) {
    S.pos.copy(camera.position);
    S.dir.copy(DIR);
    S.fov = camera.fov;
    rig.suitFresh = false;
  }
  const k = 1 - Math.exp(-3.2 * Math.min(dt, 0.1));
  S.dir.lerp(DIR, k).normalize();
  const hand = m.time - rig.lastOrbit < 3; // turned by hand: that side of him stays
  if (hand) S.orbit.copy(camera.position).sub(controls.target);
  const back = C.back + C.perSpeed * sp;
  WANT.copy(b.pos)
    .addScaledVector(S.dir, -back)
    .add(LOOK.set(0, C.up + 0.9, 0));
  if (hand)
    WANT.copy(b.pos)
      .add(LOOK.set(0, 0.9, 0))
      .add(S.orbit.setLength(back));
  const g = m.terrainY(WANT.x, WANT.z) + 1.8;
  if (WANT.y < g) WANT.y = g; // never in the ground beside a wall he skims
  S.pos.lerp(WANT, 1 - Math.exp(-(sp > 30 ? 9 : 6) * Math.min(dt, 0.1)));
  if (S.pos.distanceTo(b.pos) > back * 3) S.pos.copy(WANT); // after a warp, or the start
  camera.position.copy(S.pos);
  controls.target
    .copy(b.pos)
    .addScaledVector(S.dir, hand ? 0 : C.ahead * Math.min(1, sp / 30))
    .add(LOOK.set(0, 0.9, 0));
  camera.lookAt(controls.target);
  const fov =
    C.fov[0] + (C.fov[1] - C.fov[0]) * soft((sp - C.fovFrom) / (C.fovTo - C.fovFrom)) + (T?.near < 50 ? 3 : 0);
  S.fov += (fov - S.fov) * (1 - Math.exp(-2.5 * Math.min(dt, 0.1)));
  if (Math.abs(camera.fov - S.fov) > 0.03) {
    camera.fov = S.fov;
    camera.updateProjectionMatrix();
  }
}
