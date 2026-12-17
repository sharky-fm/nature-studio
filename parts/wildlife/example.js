// Animals living round somebody who walks: a meadow, a wood, a hedge and a pond, and whoever lives there comes and goes round him.
// Three steps a frame, the same three any game takes: the walker and the animals (host.tick), the picture of them (look.update), the draw.
import * as THREE from 'three';
import { makeLivingLook, packLoader } from '../../js/wildlife/look.js';
import { WildlifeHost, HEDGE } from './host.js';

// ---- the picture
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb7d3e8);
scene.fog = new THREE.Fog(0xb7d3e8, 50, 120);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 300);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
scene.add(new THREE.HemisphereLight(0xeef6ff, 0x4f5f3a, 1.4));
const sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
sun.position.set(-20, 40, 15);
scene.add(sun);

// ---- the rules: the world, the walker, the animals
const host = new WildlifeHost({ amount: 'some' });
const W = host.world;

// ---- the world as one can see it: the ground coloured by what grows there, the pond, the trunks of the wood
const COLOUR = { meadow: 0x7fa64e, woodland: 0x4d5a31, hedgerow: 0x3f6b2d, shore: 0x8e8a5a, water: 0x52615a };
const land = new THREE.PlaneGeometry(240, 240, 160, 160).rotateX(-Math.PI / 2);
const P = land.attributes.position,
  colours = [],
  c = new THREE.Color();
for (let i = 0; i < P.count; i++) {
  const x = P.getX(i),
    z = P.getZ(i);
  P.setY(i, W.groundAt(x, z));
  c.setHex(COLOUR[W.habitatAt(x, z)] || 0x777777);
  colours.push(c.r, c.g, c.b);
}
land.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
land.computeVertexNormals();
scene.add(new THREE.Mesh(land, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
const pond = new THREE.Mesh(
  new THREE.CircleGeometry(W.POND.r, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x5f8aa0, roughness: 0.1, transparent: true, opacity: 0.55 }),
);
pond.position.set(W.POND.x, W.waterAt(W.POND.x, W.POND.z), W.POND.z);
scene.add(pond);
const bark = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 1 }),
  crown = new THREE.MeshStandardMaterial({ color: 0x3e5a2a, roughness: 1 });
for (const t of W.trees(-40, 0, 40)) {
  const g = W.groundAt(t.x, t.z),
    stem = new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.6, t.r, t.H, 7), bark),
    top = new THREE.Mesh(new THREE.SphereGeometry(t.H * 0.22, 8, 6), crown);
  stem.position.set(t.x, g + t.H / 2, t.z);
  top.position.set(t.x, g + t.H * 0.78, t.z);
  scene.add(stem, top);
}
const hedge = new THREE.Mesh(new THREE.BoxGeometry(70, 1.4, HEDGE.half * 1.2), crown);
hedge.position.set(10, 0.6, HEDGE.z);
scene.add(hedge);
// the walker: a plain post, so one sees where "the player" is
const walker = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.25, 1.2, 4, 8),
  new THREE.MeshStandardMaterial({ color: 0xc0583a }),
);
scene.add(walker);

// ---- the animals: their models arrive pack by pack, the most wanted first; an animal comes once its model is there
const models = new Map();
host.has = (key) => models.has(key);
const loader = packLoader(new URL('../../assets/animals/', import.meta.url).href);
const HERE = new Set(['butterflies', 'core', 'meadow', 'woodlandEdge', 'freshwater', 'amphibians']); // the packs this copy brings
let loading = null;
function loadNext() {
  if (loading) return;
  const next = host.living.wanted.find(
    (w) => HERE.has(w.pack) && !loader.loaded.has((w.insect ? 'i:' : 'a:') + w.pack),
  );
  if (next) loading = loader.load(next, models).finally(() => (loading = null));
}
const look = makeLivingLook({ parent: scene, living: host.living, models, groundAt: W.groundAt, waterAt: W.waterAt });

// ---- once a frame
function frame(dt) {
  host.tick(dt);
  loadNext();
  const p = host.body.pos;
  walker.position.set(p.x, p.y + 0.85, p.z);
  // the camera a few steps behind him and above, looking at the ground ahead of him, where the animals he meets are
  const ax = Math.sin(host.body.yaw),
    az = Math.cos(host.body.yaw);
  camera.position.set(p.x - ax * 4.5, p.y + 3.4, p.z - az * 4.5);
  camera.lookAt(p.x + ax * 6, p.y, p.z + az * 6);
  const seen = look.update(camera);
  renderer.render(scene, camera);
  if (models.size && host.living.world.actors.length) document.documentElement.dataset.ready = 'true';
  return seen;
}
let last = performance.now();
renderer.setAnimationLoop((now) => {
  frame(Math.min(0.1, Math.max(0, (now - last) / 1000)));
  last = now;
  const n = host.living.world.actors.length;
  document.getElementById('count').textContent = `${n} animals round him`;
});
window.example = { host, frame, look, models };
