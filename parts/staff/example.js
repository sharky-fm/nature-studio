// The staff in a page of its own: four walls on a square track, the rules of the staff, both hands on it, the wood. Nothing here comes
// from the rest of Nature Studio. Four steps: walls → host (the rules) → a figure (a plain jointed man, the hands put on the staff)
// → a loop that ticks 60 times a second. In Nature Studio the figure is the real athlete (js/anim/performer.js); the hands go on the
// staff the same way, by holdStaff.
import * as THREE from 'three';
import { StaffHost, TICK } from './host.js';
import { holdStaff } from '../../js/anim/staff.js';
import { StaffLook } from '../../js/anim/staff-look.js';
import { Rig, Pose, Globals } from '../../js/anim/skeleton.js';
import { turn } from '../../js/anim/ik.js';
import { qaxis, qmul } from '../../js/anim/quat.js';

// ---------------------------------------------------------------- a plain scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfdcd6);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
scene.add(new THREE.HemisphereLight(0xdfeaf0, 0x6b6048, 1.7));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 40 });
scene.add(sun, sun.target);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x7c8a5c, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- 1. walls across a square track, 24 m a side
const S = 12,
  boxes = [
    { x: S, z: 0, w: 3, d: 0.4, h: 1.1 },
    { x: 0, z: S, w: 0.4, d: 3, h: 0.9 },
    { x: -S, z: 0, w: 3, d: 0.4, h: 1.2 },
    { x: 0, z: -S, w: 0.4, d: 3, h: 0.6 },
  ],
  stone = new THREE.MeshStandardMaterial({ color: 0x9a968c, roughness: 0.9 });
for (const B of boxes) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(B.w, B.h, B.d), stone);
  m.position.set(B.x, B.h / 2, B.z);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
}

// ---------------------------------------------------------------- 2. the rules
const host = new StaffHost({ boxes });
host.put(S, -8, 0);

// ---------------------------------------------------------------- 3. a figure: the athlete's skeleton as a plain jointed man
const rig = new Rig(await (await fetch(new URL('../../assets/character/athlete.json', import.meta.url))).json()),
  A = { rig, out: new Pose(rig), G: new Globals(rig), clips: null, world: host.world, sp: 0, t: 0, b: host.body };
A.inside = (x, y, z) => host.world.inside(x, y, z);
A.groundAt = (x, z) => host.world.support(x, z, 99).y;
const skin = new THREE.MeshStandardMaterial({ color: 0x3f6fa8, roughness: 0.7 }),
  limbs = rig.body
    .filter((i) => rig.parents[i] > 0)
    .map((i) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 1, 8), skin);
      m.castShadow = true;
      scene.add(m);
      return { i, a: rig.parents[i], m };
    }),
  head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), skin);
head.castShadow = true;
scene.add(head);
const staff = new StaffLook(scene);
const Q = new Float64Array(4),
  UP = new THREE.Vector3(0, 1, 0),
  P0 = new THREE.Vector3(),
  P1 = new THREE.Vector3();
// his pose this tick: standing as at rest, a stride with his speed, leant and turned over as the rules say, then the hands on the staff
function pose(snap) {
  const b = host.body,
    O = A.out,
    o = b.bo || {};
  O.r.set(rig.restR);
  A.sp = Math.hypot(b.vel.x, b.vel.z);
  A.t += TICK;
  qaxis(Q, 0, 0, 1, 0, b.yaw);
  qmul(O.r, 4, Q, 0, rig.restR, 4);
  const lean = (b.state === 'staff' ? o.pitch || 0 : 0) + (b.trick?.pitch || 0),
    roll = b.trick?.roll || 0;
  qaxis(Q, 0, Math.cos(b.yaw), 0, -Math.sin(b.yaw), lean);
  qmul(O.r, 4, Q, 0, O.r, 4);
  qaxis(Q, 0, Math.sin(b.yaw), 0, Math.cos(b.yaw), roll);
  qmul(O.r, 4, Q, 0, O.r, 4);
  O.p.set([b.pos.x, b.pos.y + 0.98, b.pos.z]);
  rig.fk(O, A.G);
  const stride = b.state === 'ground' ? Math.min(1, A.sp / 4) * 0.55 : 0.6 * (o.pike || (b.state === 'air' ? 0.6 : 0));
  for (const [s, k] of [
    ['l', 1],
    ['r', -1],
  ]) {
    const a = b.state === 'ground' ? Math.sin(b.ph) * k * stride : -stride * 1.6;
    qaxis(Q, 0, Math.cos(b.yaw), 0, -Math.sin(b.yaw), -a);
    turn(rig, O, A.G, rig.b[s + 'Thigh'], Q);
    rig.fk(O, A.G);
    qaxis(Q, 0, Math.cos(b.yaw), 0, -Math.sin(b.yaw), Math.abs(a) * 1.2);
    turn(rig, O, A.G, rig.b[s + 'Shin'], Q);
    rig.fk(O, A.G);
  }
  holdStaff(A, b, TICK, snap); // 3b. both hands on the staff: js/anim/staff.js
  rig.fk(O, A.G);
}
function draw() {
  const G = A.G.p;
  for (const L of limbs) {
    P0.set(G[L.a * 3], G[L.a * 3 + 1], G[L.a * 3 + 2]);
    P1.set(G[L.i * 3], G[L.i * 3 + 1], G[L.i * 3 + 2]);
    const len = P0.distanceTo(P1);
    L.m.visible = len > 0.02;
    L.m.position.copy(P0).lerp(P1, 0.5);
    L.m.scale.set(1, Math.max(len, 1e-3), 1);
    L.m.quaternion.setFromUnitVectors(UP, P1.sub(P0).normalize());
  }
  const h = rig.b.head * 3;
  head.position.set(G[h], G[h + 1] + 0.08, G[h + 2]);
  staff.show(A, 1);
}

// ---------------------------------------------------------------- what the person does; nobody at the keys: round the track
const keys = new Set();
let press = {},
  steered = false;
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === ' ') press.jump = true;
  else if (k === 'e') press.action = true;
  else if (+k >= 1 && +k <= 6) press.trick = +k;
  else keys.add(k);
  steered ||= 'wasd'.includes(k);
  e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('pointerdown', () => (press.jump = true)); // a tap: vault
const CORNERS = [
  [S, S],
  [-S, S],
  [-S, -S],
  [S, -S],
];
let next = 0;
function wish() {
  const b = host.body;
  if (steered) {
    const f = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0),
      s = (keys.has('a') ? 1 : 0) - (keys.has('d') ? 1 : 0),
      yaw = Math.atan2(b.pos.x - camera.position.x, b.pos.z - camera.position.z);
    return {
      x: Math.sin(yaw) * f + Math.cos(yaw) * s,
      z: Math.cos(yaw) * f - Math.sin(yaw) * s,
      run: keys.has('shift'),
    };
  }
  let [cx, cz] = CORNERS[next];
  if (Math.hypot(cx - b.pos.x, cz - b.pos.z) < 1.5) [cx, cz] = CORNERS[(next = (next + 1) % 4)];
  const d = Math.hypot(cx - b.pos.x, cz - b.pos.z) || 1,
    dir = { x: (cx - b.pos.x) / d, z: (cz - b.pos.z) / d },
    wall = host.world.probeObs(b.pos, dir, 3);
  return { x: dir.x, z: dir.z, run: true, jump: !!wall && wall.k < 2.6 };
}

// ---------------------------------------------------------------- 4. the loop: whole ticks for the rules, the picture after them
const at = new THREE.Vector3();
let ahead = 0,
  first = true;
function frame(dt) {
  for (ahead -= Math.min(dt, 0.1); ahead < 0; ahead += TICK) {
    host.tick({ ...wish(), ...press });
    press = {};
    pose(first);
    first = false;
  }
  draw();
  const b = host.body;
  at.lerp(P0.set(b.pos.x, b.pos.y + 1.1, b.pos.z), 1 - Math.exp(-6 * dt));
  camera.position.lerp(
    P1.set(at.x - Math.sin(b.yaw - 0.9) * 6, at.y + 1.6, at.z - Math.cos(b.yaw - 0.9) * 6),
    1 - Math.exp(-2 * dt),
  );
  camera.lookAt(at);
  sun.target.position.copy(at);
  sun.position.copy(at).add(P1.set(5, 12, 4));
  renderer.render(scene, camera);
}
function fit() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();
pose(true);
at.set(host.body.pos.x, 1.1, host.body.pos.z);
camera.position.set(host.body.pos.x - 6, 2.6, host.body.pos.z - 4);
let last = performance.now();
renderer.setAnimationLoop((now) => {
  frame(Math.max(0, now - last) / 1000);
  last = now;
});
document.documentElement.dataset.ready = 'true';
window.example = { host, A, camera, frame }; // for the console, and for tests/parts-page.mjs
