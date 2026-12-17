// The Move Library in a page of its own: the list of moves, a figure of sticks, play, speed, mirror and stars.
// Nothing here comes from the rest of Nature Studio. Four steps: the files → the library (rules) → a figure → a loop.
import * as THREE from 'three';
import { openLibrary } from './host.js';
import { pick } from '../../js/library/catalogue.js';
import { CATEGORIES } from '../../js/library/kinds.js';

// ---------------------------------------------------------------- a plain scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd6ddd8);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
scene.add(new THREE.HemisphereLight(0xeef2f4, 0x6b6048, 2.2));
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(3, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x35566e }),
);
scene.add(floor);

// ---------------------------------------------------------------- 1. the files, 2. the library
const ROOT = new URL('../../', import.meta.url);
const get = async (path) => new Uint8Array(await (await fetch(new URL(path, ROOT))).arrayBuffer());
const host = await openLibrary({ get, storage: localStorage });
host.play('clip:jump_run');

// ---------------------------------------------------------------- 3. a figure: a stick from every joint to the one it hangs on
const rig = host.rig,
  bones = rig.body.filter((i) => !rig.isFinger[i] && rig.parents[i] > 0),
  stick = new THREE.CylinderGeometry(0.035, 0.035, 1, 8).translate(0, 0.5, 0),
  skin = new THREE.MeshStandardMaterial({ color: 0xc98b5a }),
  sticks = bones.map(() => scene.add(new THREE.Mesh(stick, skin)).children.at(-1)),
  head = scene.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), skin)).children.at(-1);
const a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0);
function drawFigure() {
  const p = host.G.p;
  bones.forEach((i, k) => {
    const j = rig.parents[i];
    a.set(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]);
    b.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    sticks[k].position.copy(a);
    sticks[k].scale.set(1, a.distanceTo(b), 1);
    sticks[k].quaternion.setFromUnitVectors(UP, b.sub(a).normalize());
  });
  const h = rig.b.head * 3;
  head.position.set(p[h], p[h + 1] + 0.08, p[h + 2]);
}

// ---------------------------------------------------------------- the list, and what the buttons do
const $ = (s) => document.querySelector(s),
  ask = { words: '', cat: '', only: '' };
$('#cat').innerHTML =
  '<option value="">Every kind</option>' +
  CATEGORIES.filter((c) => host.catalogue.counts.cat[c.id])
    .map((c) => `<option value="${c.id}">${c.label} (${host.catalogue.counts.cat[c.id]})</option>`)
    .join('');
function list() {
  const L = pick(host.catalogue.list, { ...ask, favs: host.favourites });
  $('#list').innerHTML = L.map(
    (M) =>
      `<li><button data-play="${M.id}">${M.name} <small>${M.sourceLabel}</small></button>` +
      `<button data-star="${M.id}" aria-pressed="${host.favourites.has(M.id)}" aria-label="Like ${M.name}">Like</button></li>`,
  ).join('');
}
$('#find').oninput = (e) => {
  ask.words = e.target.value;
  list();
};
$('#cat').onchange = (e) => {
  ask.cat = e.target.value;
  list();
};
$('#favs').onclick = (e) => {
  ask.only = ask.only ? '' : 'fav';
  e.target.setAttribute('aria-pressed', !!ask.only);
  list();
};
$('#list').onclick = (e) => {
  const id = e.target.closest('button')?.dataset;
  if (id?.play) host.play(id.play);
  if (id?.star) host.favourites.toggle(id.star);
  if (id?.star) list();
};
$('#pause').onclick = () => host.player.pause();
$('#speed').onchange = (e) => (host.player.speed = +e.target.value);
$('#mirror').onclick = (e) => e.target.setAttribute('aria-pressed', (host.player.mirror = !host.player.mirror));
list();

// ---------------------------------------------------------------- 4. the loop
const at = new THREE.Vector3();
let ready = false;
function frame(dt) {
  host.tick(dt);
  drawFigure();
  at.lerp(host.body.pos, ready ? 1 - Math.exp(-4 * dt) : 1);
  camera.position.set(at.x + 3.2, 1.6, at.z + 3.2);
  camera.lookAt(at.x, 1, at.z);
  renderer.render(scene, camera);
  ready = true;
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
  frame(Math.min(0.1, Math.max(0, now - last) / 1000));
  last = now;
});
document.documentElement.dataset.ready = true;
window.example = { host, camera, frame }; // for the console, and for tests/parts-page.mjs
