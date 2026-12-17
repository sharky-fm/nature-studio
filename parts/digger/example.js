// A bulldozer and a backhoe by themselves: a square of dirt on a gentle ground, both machines on it, the keyboard on the one
// that is driven. Three steps a frame, the same three any game takes: the hands, the rules (host.tick), the picture.
import * as THREE from 'three';
import { dirtLook } from '../../js/dig/dirt-look.js';
import { machineLook } from '../../js/dig/machine-look.js';
import { DiggerHost } from './host.js';

// ---- the picture
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c7e0);
scene.fog = new THREE.Fog(0xa9c7e0, 60, 160);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x4a5a3a, 1.3));
const sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
sun.position.set(-20, 40, 15);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25 });
scene.add(sun);

// ---- the rules: a ground, the dirt on it, two machines
const ground = (x, z) => 0.03 * x + 0.3 * Math.sin(z / 9);
const host = new DiggerHost({ ground });

// ---- the grass round the dirt: a grid that leaves out the square of dirt
const F = host.site.field;
const grass = new THREE.PlaneGeometry(120, 120, 60, 60).rotateX(-Math.PI / 2);
const P = grass.attributes.position;
for (let i = 0; i < P.count; i++) P.setY(i, ground(P.getX(i), P.getZ(i)) - (F.inside(P.getX(i), P.getZ(i)) ? 3 : 0));
grass.computeVertexNormals();
const lawn = new THREE.Mesh(grass, new THREE.MeshStandardMaterial({ color: 0x6f9a4a, roughness: 1 }));
lawn.receiveShadow = true;
scene.add(lawn);

// ---- the dirt and the machines
const dirt = dirtLook(F);
scene.add(dirt.mesh);
const looks = host.site.machines.map(machineLook);
for (const l of looks) scene.add(l.group);

// ---- the switch: keys on the driven machine; Tab or a tap the other one
const keys = new Set();
let lastKey = -99,
  dig = false;
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'tab') {
    host.drive(host.driven === 'dozer' ? 'backhoe' : 'dozer');
    e.preventDefault();
  } else if (k === 't' && !e.repeat) dig = !dig;
  else keys.add(k);
  lastKey = host.time;
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
renderer.domElement.addEventListener('pointerdown', () => {
  host.drive(host.driven === 'dozer' ? 'backhoe' : 'dozer');
  lastKey = host.time;
});
const held = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
function hands() {
  if (host.time - lastKey > 4 && host.driven === 'dozer') return host.autopilot(host.time);
  const second = held('f', 'g');
  return {
    drive: held('w', 's'),
    steer: held('d', 'a'),
    lift: held(' ', 'c'),
    tilt: second,
    curl: second,
    dig: host.driven === 'backhoe' && dig,
  };
}

// ---- one frame
const eye = new THREE.Vector3(0, 12, 22);
function frame(dt) {
  host.tick(dt, hands());
  dirt.update();
  for (const l of looks) l.update();
  const b = host.body;
  const want = new THREE.Vector3(b.pos.x - Math.sin(b.yaw) * 13, b.pos.y + 7, b.pos.z - Math.cos(b.yaw) * 13);
  eye.lerp(want, 1 - Math.exp(-2 * dt));
  camera.position.copy(eye);
  camera.lookAt(b.pos.x, b.pos.y + 1.2, b.pos.z);
  renderer.render(scene, camera);
}
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  frame(dt);
});
frame(1 / 60);
document.documentElement.dataset.ready = 'true';
window.example = { host, frame };
