// KonstruktJS structures on a slope, and a walker that goes over them: the rules (host.js) build them and say where one stands,
// the look (js/konstrukt/look.js) draws them with their own meshes and grain. Tap the picture: one more structure, of another kind.
import * as THREE from 'three';
import { KINDS, KonstruktHost } from './host.js';
import { dressModel, waterOf } from '../../js/konstrukt/look.js';

// ---- the picture
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c7e0);
scene.fog = new THREE.Fog(0xa9c7e0, 50, 140);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x4a5a3a, 1.4));
const sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
sun.position.set(-20, 40, 15);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25 });
scene.add(sun);

// ---- the ground: a gentle slope, and a lawn on it
const ground = (x, z) => 0.04 * x + 0.25 * Math.sin(z / 7);
const lawnGeo = new THREE.PlaneGeometry(120, 120, 60, 60).rotateX(-Math.PI / 2),
  P = lawnGeo.attributes.position;
for (let i = 0; i < P.count; i++) P.setY(i, ground(P.getX(i), P.getZ(i)));
lawnGeo.computeVertexNormals();
const lawn = new THREE.Mesh(lawnGeo, new THREE.MeshStandardMaterial({ color: 0x6f9a4a, roughness: 1 }));
lawn.receiveShadow = true;
scene.add(lawn);

// ---- the rules: structures where they stand ([kind, preset, x east, y north, turn])
const host = await KonstruktHost.open({ ground });
function put(kind, preset, x, y, turn) {
  const it = host.place({ kind, preset, at: [x, y], turn });
  scene.add(dressModel(host.K, it.model, it.P, it.y0, it.rec.id));
  const water = waterOf(host.K, it.model.plan, it.P, it.y0);
  if (water) scene.add(water.mesh);
  return it;
}
put('playTower', 'original', -9, 4, 0);
put('archBridge', 'original', 0, 0, 0);
put('terraceStairs', 'original', 9, 3, 270);
put('boardwalk', 'original', 2, -7, 0);
put('basin', 'octagon', -8, -6, 0);
// the walker's way: along the boardwalk, over the bridge, up the stairs and back
host.walk([
  [-3, 7],
  [7, 7],
  [7, 0],
  [3.8, 0],
  [-3.8, 0],
  [-6, 0],
  [-6, -4],
  [9, -3],
  [9, 4],
  [9, 8],
]);
const walker = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.22, 1.2, 4, 10).translate(0, 0.82, 0),
  new THREE.MeshStandardMaterial({ color: 0xd2452f }),
);
walker.castShadow = true;
scene.add(walker);

// ---- a tap: one more, of the next kind, somewhere free
let next = 0;
renderer.domElement.addEventListener('pointerdown', () => {
  const kind = KINDS[next++ % KINDS.length],
    a = next * 2.4;
  put(kind, 'original', Math.cos(a) * 22, Math.sin(a) * 22, (next * 47) % 360);
});

// ---- one frame
let t = 0;
function frame(dt) {
  t += dt;
  host.tick(dt);
  walker.position.copy(host.body.pos);
  const a = t * 0.08;
  camera.position.set(Math.sin(a) * 26, 14, Math.cos(a) * 26);
  camera.lookAt(0, 1, 0);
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
