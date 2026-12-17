// How a KonstruktJS structure (vendor/konstruktjs/, MIT, Max Liebscher) is drawn in the scene: its own merged meshes (one per
// material, 1 to 4 a structure), on shared materials with its wood and stone grain, placed, and kept still. Reads only what the
// rules made (js/konstrukt/recipe.js buildRecord).
//
//   const g = dressModel(K, model, P, y0, id)      the model's group, placed at P (x, z, yaw) and y0, ready to add to the scene
//   const w = waterOf(K, model.plan, P, y0)        the water a pool, a basin or a rill holds: { mesh, at(x, z), dip(x, z) } or null
//   disposeModel(g, model)                         when it goes: its geometry (the shared materials stay)
//
// Draw calls: KonstruktJS merges every part of one material into one mesh, so a structure costs one draw per material; every
// structure shares the same few materials (one per KonstruktJS material name), so the renderer switches no program between them.
// KonstruktJS marks a structure that never moves (userData.staticSubtree, staticShadow): its matrices are worked out once here
// and not again every frame. A tap or a hover only tests the boxes of its meshes, never its many triangles.
import * as THREE from 'three';
import { defineMaterial, newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';

defineMaterial('konstrukt', { type: 'standard', vertexColors: true });
defineMaterial('konstruktWater', {
  type: 'standard',
  color: 0x2c6476,
  roughness: 0.06,
  metalness: 0.05,
  transparent: true,
  opacity: 0.86,
  side: THREE.DoubleSide,
  shadow: 'receive',
});

// KonstruktJS's materials by name (and side: a cloth is seen from below too), one of each for every structure
const MATS = new Map();
let finishes = null;
function shared(K, name, old) {
  const key = `${name}|${old?.side ?? 0}|${old?.transparent ? old.opacity : 1}`;
  if (!MATS.has(key)) {
    const m = newMat('konstrukt', {
      metalness: old?.metalness ?? 0,
      roughness: old?.roughness ?? 0.85,
      side: old?.side ?? THREE.FrontSide,
      transparent: !!old?.transparent,
      opacity: old?.opacity ?? 1,
      depthWrite: old?.depthWrite ?? true,
    });
    m.name = name; // KonstruktJS's finishes give wood, stone and end grain their grain by this name
    MATS.set(key, m);
  }
  return MATS.get(key);
}

const BOX = new THREE.Box3(),
  RAY = new THREE.Ray(),
  INV = new THREE.Matrix4(),
  HIT = new THREE.Vector3();
// a tap finds the mesh by its box: fast, and near enough for choosing what to edit
function boxRaycast(raycaster, hits) {
  const g = this.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  INV.copy(this.matrixWorld).invert();
  RAY.copy(raycaster.ray).applyMatrix4(INV);
  if (!RAY.intersectBox(BOX.copy(g.boundingBox), HIT)) return;
  HIT.applyMatrix4(this.matrixWorld);
  const d = raycaster.ray.origin.distanceTo(HIT);
  if (d < raycaster.near || d > raycaster.far) return;
  hits.push({ distance: d, point: HIT.clone(), object: this });
}

export function dressModel(K, model, P, y0, id) {
  const g = model.group;
  g.traverse((o) => {
    if (!o.isMesh) return;
    const old = o.material;
    o.material = Array.isArray(old) ? old.map((m) => shared(K, m.name, m)) : shared(K, old.name, old);
    for (const m of [old].flat()) m.dispose();
    o.raycast = boxRaycast;
    o.userData.buildId = id;
  });
  finishes ||= K.createFinishes({ size: 256 });
  finishes.apply(g); // the grain of wood and stone (KonstruktJS's own, made in code), once per shared material
  setShadows(g);
  g.position.set(P.x, y0, P.z);
  g.rotation.set(0, P.yaw, 0);
  g.userData.buildId = id;
  g.updateMatrixWorld(true);
  if (g.userData.staticSubtree) g.traverse((o) => (o.matrixAutoUpdate = false)); // placed once: the matrices stay as they are
  return g;
}

// a flat polygon [{ x, y, z }] (in the structure's frame) as a mesh, with holes cut out
function sheet(ring, holes = []) {
  const shape = new THREE.Shape(ring.map((p) => new THREE.Vector2(p.x, -p.z)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, -p.z))));
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, ring[0].y, 0);
  return geo;
}
// is (x, z) inside the polygon ring (x, z of its points)
export function inside(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

// The water a structure holds, drawn and asked: at(x, z) the height of its face in the scene or NaN; dip(x, z) the height of the
// ground in the scene where it is lower than the scene's own ground (a pool is dug in), or NaN. Pools, basins and stone rills.
export function waterOf(K, plan, P, y0) {
  const c = Math.cos(P.yaw),
    s = Math.sin(P.yaw),
    local = (X, Z) => {
      const dx = X - P.x,
        dz = Z - P.z;
      return [dx * c - dz * s, dx * s + dz * c];
    };
  let geo = null,
    at = null,
    dug = null;
  if (plan.kind === 'pool' && plan.waterline?.length >= 3) {
    const ring = plan.waterline,
      y = ring[0].y,
      floor = plan.pool?.foundationY ?? y - 3;
    geo = sheet(ring);
    at = (x, z) => (inside(ring, x, z) ? y : null);
    dug = (x, z) => (inside(ring, x, z) ? floor : null); // the ground under the pool is dug out: its floor is what one stands on
  } else if (plan.kind === 'basin' && plan.basin) {
    const w = K.createBasinWater(plan);
    if (!w.waterline.length) return null;
    geo = sheet(w.waterline, w.holes);
    at = (x, z) => w.waterAt(x, z);
  } else if (plan.kind === 'stonePath' && plan.stonePath?.profile === 'rill') {
    const w = K.createRillWater(plan);
    if (!w.depth) return null;
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(w.positions), 3));
    geo.setIndex(new THREE.BufferAttribute(w.indices, 1));
    geo.computeVertexNormals();
    at = (x, z) => w.waterAt(x, z);
  } else return null;
  const mesh = new THREE.Mesh(geo, newMat('konstruktWater'));
  mesh.name = 'konstrukt water';
  mesh.raycast = () => {};
  mesh.position.set(P.x, y0, P.z);
  mesh.rotation.set(0, P.yaw, 0);
  mesh.renderOrder = 2;
  setShadows(mesh);
  mesh.updateMatrixWorld(true);
  mesh.matrixAutoUpdate = false;
  return {
    mesh,
    at: (X, Z) => {
      const [x, z] = local(X, Z),
        y = at(x, z);
      return y == null ? NaN : y0 + y;
    },
    dip: dug
      ? (X, Z) => {
          const [x, z] = local(X, Z),
            y = dug(x, z);
          return y == null ? NaN : y0 + y;
        }
      : null,
  };
}

export function disposeModel(g, model, water) {
  g?.removeFromParent();
  g?.traverse((o) => {
    if (o.isMesh) o.geometry.dispose();
  });
  if (water) {
    water.mesh.removeFromParent();
    water.mesh.geometry.dispose();
    water.mesh.material.dispose();
  }
}
