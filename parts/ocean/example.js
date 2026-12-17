// The sea by itself: directed-ocean's waves in three.js, and a buoy that floats on the same waves worked out on the CPU.
// Three steps a frame, the same three any game takes: the rules (host.tick), the waves on the GPU (waves.update), the picture.
import * as THREE from 'three';
import { createOceanWaves } from '../../js/world/ocean/waves.js';
import { oceanMaterial, oceanSheet } from '../../js/world/ocean/look.js';
import { OceanHost } from './host.js';

// ---- the picture
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fb3d6);
scene.fog = new THREE.Fog(0x8fb3d6, 150, 600);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 2000);
camera.position.set(-14, 7, 16);
camera.lookAt(0, 0, 0);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
scene.add(new THREE.HemisphereLight(0xdfeeff, 0x22343a, 1.4));
const sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
sun.position.set(30, 50, -80);
scene.add(sun);

// ---- the rules: a sea from a wind, a buoy on it
const host = new OceanHost({ wind: 8 });

// ---- the waves on the GPU, and the sheet that shows them
const waves = createOceanWaves(renderer, host.sea);
const sea = new THREE.Mesh(
  oceanSheet(600, 300),
  oceanMaterial(waves, { sunDirection: sun.position.clone().normalize() }),
);
scene.add(sea);

// ---- the buoy: an orange float with a mast
const buoy = new THREE.Group();
const paint = new THREE.MeshStandardMaterial({ color: 0xf2561c, roughness: 0.6 });
const float = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.55, 1.1, 24), paint);
const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 8), paint);
mast.position.y = 1.2;
buoy.add(float, mast);
scene.add(buoy);

// ---- the switch: four winds
const WINDS = { 1: 4, 2: 8, 3: 11, 4: 16 };
let pick = 2;
const choose = (k) => {
  pick = k;
  host.setWind(WINDS[k]);
};
addEventListener('keydown', (e) => WINDS[e.key] && choose(+e.key));
renderer.domElement.addEventListener('pointerdown', () => choose((pick % 4) + 1));

// ---- one frame
function frame(dt) {
  host.tick(dt);
  waves.update(host.time, dt);
  const b = host.body;
  buoy.position.copy(b.pos);
  buoy.rotation.set(Math.atan(b.tilt.z), 0, -Math.atan(b.tilt.x));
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
window.example = { host, frame, waves };
