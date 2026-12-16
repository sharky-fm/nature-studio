// The light of the sky for leaves, cheap: what scene.environment gives to a surface facing each of the six directions,
// worked out once on the graphics card and read back. Leaves overlap many times over, and looking the sky up in its
// picture for each of them was half of what the forest cost.
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { U } from './shader.js';

let env,
  power,
  turn,
  last = null;
const same = () => {
  const s = ctx.scene;
  return last === s && env === s.environment && power === s.environmentIntensity && turn === s.environmentRotation.y;
};
export function updateAmbient() {
  const { scene, renderer } = ctx;
  if (same()) return;
  last = scene;
  env = scene.environment;
  power = scene.environmentIntensity;
  turn = scene.environmentRotation.y;
  const out = U.uSkyCube.value;
  for (const v of out) v.set(0, 0, 0);
  if (!env) return;
  const six = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ],
    own = new THREE.Scene();
  own.environment = env;
  own.environmentIntensity = power;
  own.environmentRotation.copy(scene.environmentRotation);
  const geo = new THREE.BufferGeometry(),
    p = [],
    n = [],
    ix = []; // six squares side by side; only their normals differ
  six.forEach((d, i) => {
    p.push(i, 0, 0, i + 1, 0, 0, i + 1, 1, 0, i, 1, 0);
    for (let k = 0; k < 4; k++) n.push(...d);
    ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geo.setIndex(ix);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, fog: false }),
    mesh = new THREE.Mesh(geo, m);
  mesh.position.y = 5000;
  own.add(mesh); // far above the trees: no shade there
  const cam = new THREE.OrthographicCamera(0, 6, 1, 0, 0.1, 10);
  cam.position.set(0, 5000, 5);
  const rt = new THREE.WebGLRenderTarget(6, 1, {
      type: THREE.FloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    }),
    old = renderer.getRenderTarget(),
    auto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(rt);
  renderer.render(own, cam);
  const px = new Float32Array(24);
  renderer.readRenderTargetPixels(rt, 0, 0, 6, 1, px);
  renderer.setRenderTarget(old);
  renderer.shadowMap.autoUpdate = auto;
  for (let i = 0; i < 6; i++) if (Number.isFinite(px[i * 4])) out[i].set(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
  rt.dispose();
  geo.dispose();
  m.dispose();
}
