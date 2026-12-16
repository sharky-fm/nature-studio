// What scene.environment gives to a surface that faces each of the six directions, worked out once on the graphics card and
// read back, for leaves: they lie over each other many times, and looking the sky up in its picture for each costs too much.
import * as THREE from 'three';

// out: six Vector3, light from +x -x +y -y +z -z
export function skyColours(renderer, scene, out) {
  const own = new THREE.Scene();
  own.environment = scene.environment;
  own.environmentIntensity = scene.environmentIntensity;
  own.environmentRotation.copy(scene.environmentRotation);
  const at = [],
    normal = [],
    index = [],
    geo = new THREE.BufferGeometry(); // six squares side by side; only their normals differ
  [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ].forEach((d, i) => {
    at.push(i, 0, 0, i + 1, 0, 0, i + 1, 1, 0, i, 1, 0);
    for (let k = 0; k < 4; k++) normal.push(...d);
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setIndex(index);
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, fog: false }),
    mesh = new THREE.Mesh(geo, m);
  mesh.position.y = 5000;
  own.add(mesh); // far above everything: no shade there
  const cam = new THREE.OrthographicCamera(0, 6, 1, 0, 0.1, 10);
  cam.position.set(0, 5000, 5);
  const to = new THREE.WebGLRenderTarget(6, 1, {
      type: THREE.FloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    }),
    was = renderer.getRenderTarget(),
    px = new Float32Array(24);
  renderer.setRenderTarget(to);
  renderer.render(own, cam);
  renderer.readRenderTargetPixels(to, 0, 0, 6, 1, px);
  renderer.setRenderTarget(was);
  to.dispose();
  geo.dispose();
  m.dispose();
  out.forEach((v, i) => v.set(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]));
}
