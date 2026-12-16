// The gibbon in a page of his own: a row of trees, his rules, his figure. Nothing here comes from the rest of Nature Studio.
// Four steps: branches → host (the rules) → figure (the picture) → a loop that ticks 60 times a second.
import * as THREE from 'three';
import { GibbonHost, TICK, straightBranch } from './host.js';
import { makeAnimator } from '../../js/anim/interface.js';
import '../../js/anim/gibbon.js'; // registers the figure 'gibbon'

// ---------------------------------------------------------------- a plain scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfdcd6);
scene.fog = new THREE.Fog(0xcfdcd6, 18, 60);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);

scene.add(new THREE.HemisphereLight(0xdfeaf0, 0x6b6048, 1.6));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 });
scene.add(sun, sun.target);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x7c8a5c, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- 1. branches: a ring of trees whose limbs reach into each other
const RING = 16,
  TREES = 18,
  branches = [];
for (let i = 0; i < TREES; i++) {
  const a = (i / TREES) * Math.PI * 2,
    x = Math.sin(a) * RING,
    z = Math.cos(a) * RING;
  branches.push(straightBranch(`trunk${i}`, [x, -0.2, z], [x, 9, z], 0.16, 'trunk'));
  for (let k = 0; k < 8; k++) {
    // two storeys of limbs, all round the trunk
    const b = a + k * 2.4,
      y = 4.2 + (k % 2) * 2 + (k % 3) * 0.25,
      length = 3.4;
    branches.push(
      straightBranch(`limb${i}.${k}`, [x, y, z], [x + Math.sin(b) * length, y + 0.5, z + Math.cos(b) * length], 0.035),
    );
  }
}
const bark = new THREE.MeshStandardMaterial({ color: 0x6a5844, roughness: 0.95 }),
  UP = new THREE.Vector3(0, 1, 0);
for (const { pts } of branches) {
  const from = new THREE.Vector3(pts[0], pts[1], pts[2]),
    to = new THREE.Vector3().fromArray(pts, pts.length - 4);
  const wood = new THREE.Mesh(new THREE.CylinderGeometry(pts.at(-1), pts[3], from.distanceTo(to), 10), bark);
  wood.position.copy(from).lerp(to, 0.5);
  wood.quaternion.setFromUnitVectors(UP, to.sub(from).normalize());
  wood.castShadow = wood.receiveShadow = true;
  scene.add(wood);
}

// ---------------------------------------------------------------- 2. his rules, 3. his figure
const host = new GibbonHost({ branches });
host.hang(1, 2);
const figure = makeAnimator('gibbon', scene, { world: host.world });
figure.ready.then((there) => {
  figure.fig.group.visible = there;
  document.documentElement.dataset.ready = there;
});

// ---------------------------------------------------------------- what the person does
const keys = new Set(),
  WAYS = {
    ArrowUp: [0, 1],
    KeyW: [0, 1],
    ArrowDown: [0, -1],
    KeyS: [0, -1],
    ArrowLeft: [1, 0],
    KeyA: [1, 0],
    ArrowRight: [-1, 0],
    KeyD: [-1, 0],
  };
let jump = false,
  steered = false,
  finger = null;
addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    jump = true;
    e.preventDefault();
  } else if (WAYS[e.code]) {
    keys.add(e.code);
    steered = true;
    e.preventDefault();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const touch = (e) => {
  finger = [1 - (2 * e.clientX) / innerWidth, 1 - (2 * e.clientY) / innerHeight];
  steered = true;
};
renderer.domElement.addEventListener('pointerdown', touch);
renderer.domElement.addEventListener('pointermove', (e) => {
  if (finger) touch(e);
});
for (const end of ['pointerup', 'pointercancel'])
  addEventListener(end, () => {
    finger = null;
  });

function wish() {
  const p = host.body.pos;
  if (!steered) {
    // nobody at the keys: round the ring
    const a = Math.atan2(p.x, p.z) + 0.35;
    const x = Math.sin(a) * RING - p.x,
      z = Math.cos(a) * RING - p.z,
      d = Math.hypot(x, z) || 1;
    return { x: x / d, z: z / d, swing: true };
  }
  let side = 0,
    on = 0;
  if (finger) [side, on] = finger;
  else
    for (const k of keys) {
      side += WAYS[k][0];
      on += WAYS[k][1];
    }
  const size = Math.hypot(side, on),
    yaw = Math.atan2(p.x - camera.position.x, p.z - camera.position.z);
  if (size < 0.1) return {};
  const s = side / Math.max(1, size),
    o = on / Math.max(1, size);
  return { x: Math.sin(yaw) * o + Math.cos(yaw) * s, z: Math.cos(yaw) * o - Math.sin(yaw) * s, swing: true };
}

// ---------------------------------------------------------------- 4. the loop: whole ticks for the rules, the picture in between
const at = new THREE.Vector3(),
  eye = new THREE.Vector3();
let ahead = 0,
  time = 0,
  yaw = host.body.gib.way;
figure.update(host.body, { dt: TICK, snap: true, t: 0 });

function frame(dt) {
  for (ahead -= Math.min(dt, 0.1); ahead < 0; ahead += TICK) {
    host.tick({ ...wish(), jump });
    jump = false;
    time += TICK;
    figure.update(host.body, { dt: TICK, snap: false, t: time });
  }
  figure.draw(1 - ahead / TICK);

  const turn = host.body.gib.way - yaw; // the camera follows behind, calmly
  yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-1.5 * dt));
  at.lerp(figure.anchor('chest'), camera.userData.on ? 1 - Math.exp(-8 * dt) : 1);
  eye.set(at.x - Math.sin(yaw + 0.7) * 4, at.y + 0.5, at.z - Math.cos(yaw + 0.7) * 4);
  camera.position.lerp(eye, camera.userData.on ? 1 - Math.exp(-5 * dt) : 1);
  camera.userData.on = true;
  camera.lookAt(at);
  sun.target.position.copy(at);
  sun.position.copy(at).add(eye.set(6, 12, 4));
  renderer.render(scene, camera);
}

function fit() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();

let last = performance.now();
renderer.setAnimationLoop((now) => {
  frame(Math.max(0, now - last) / 1000);
  last = now;
});
window.example = { host, figure, camera, frame }; // for the console, and for tests/parts-page.mjs
