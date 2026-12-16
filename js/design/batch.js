// One placed component as few draw calls: everything in it that shares a material becomes one mesh, and lines (ropes,
// nets, rails, braces) become thin round rods, which the light, the fog and the distance treat like the real thing.
// What the rest of the app reads stays: g.userData, the floor (userData.walk with its own transform), the moving rider
// (userData.anim). The lines themselves stay too, unseen, because a tap near a rope picks it (within 1 m, as always).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { defineMaterial, mat, newMat } from '../render/materials.js';

defineMaterial('ropeSolid', { type: 'standard', color: 0xcdbb93, roughness: 0.95 });
defineMaterial('netSolid', { type: 'standard', color: 0xbfb79d, roughness: 0.95 });
// what a line is made of, how thick (radius in m), and how round
const RODS = {
  rope: ['ropeSolid', 0.014, 5],
  net: ['netSolid', 0.0085, 4],
  woodLine: ['woodDark', 0.032, 6],
  steelLine: ['steel', 0.014, 6],
};

// A rod of radius r along pts, as a geometry with normals and uv (u round it, v metres along it).
export function rodGeometry(pts, r, sides) {
  const P = pts.filter((p, k) => !k || p.distanceToSquared(pts[k - 1]) > 1e-8),
    n = P.length;
  if (n < 2) return null;
  const pos = [],
    nor = [],
    uv = [],
    idx = [],
    T = P.map((_, i) =>
      P[Math.min(n - 1, i + 1)]
        .clone()
        .sub(P[Math.max(0, i - 1)])
        .normalize(),
    );
  let a = Math.abs(T[0].y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0),
    v = 0;
  for (let i = 0; i < n; i++) {
    a = a.clone().addScaledVector(T[i], -a.dot(T[i])).normalize();
    const b = T[i].clone().cross(a);
    if (i) v += P[i].distanceTo(P[i - 1]);
    for (let j = 0; j <= sides; j++) {
      const th = (j / sides) * Math.PI * 2,
        c = Math.cos(th),
        s = Math.sin(th),
        x = a.x * c + b.x * s,
        y = a.y * c + b.y * s,
        z = a.z * c + b.z * s;
      pos.push(P[i].x + x * r, P[i].y + y * r, P[i].z + z * r);
      nor.push(x, y, z);
      uv.push(j / sides, v);
      if (i && j < sides) {
        const q = (i - 1) * (sides + 1) + j,
          w = q + sides + 1;
        idx.push(q, q + 1, w, q + 1, w + 1, w);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const bag = (map, key, make) => {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
};

export function mergeParts(g) {
  g.updateMatrixWorld(true); // g itself stands at the origin: world = the group's own space
  const solids = new Map(),
    lines = new Map(),
    halos = [],
    gone = [];
  const inMotion = (o) => {
    for (let p = o; p && p !== g; p = p.parent) if (p.userData.anim) return true;
    return false;
  };
  g.traverse((o) => {
    if ((!o.isMesh && !o.isLine) || inMotion(o)) return;
    const role = o.material.userData.role;
    if (o.isMesh && role !== 'spot') {
      // the landing ring keeps its place in the order of drawing
      const geo = o.geometry.clone();
      if (role === 'halo') geo.scale(0.55, 0.55, 0.55);
      geo.applyMatrix4(o.matrixWorld);
      if (!geo.attributes.uv)
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (role === 'halo') {
        const c = o.material.color,
          n = geo.attributes.position.count;
        geo.setAttribute(
          'color',
          new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3),
        );
        halos.push(geo);
      } else bag(solids, o.material, () => []).push(geo);
      gone.push(o);
    } else if (o.isLine && !o.isLineSegments) {
      const A = o.geometry.attributes.position,
        pts = Array.from({ length: A.count }, (_, k) =>
          new THREE.Vector3().fromBufferAttribute(A, k).applyMatrix4(o.matrixWorld),
        );
      const seg = bag(lines, o.material, () => []);
      for (let k = 1; k < pts.length; k++) seg.push(pts[k - 1], pts[k]);
      const rod = RODS[role];
      if (rod) {
        const geo = rodGeometry(pts, rod[1], rod[2]);
        if (geo) bag(solids, mat(rod[0]), () => []).push(geo);
      }
      gone.push(o);
    }
  });
  for (const o of gone) {
    o.removeFromParent();
    o.geometry.dispose();
  }
  const empty = [];
  g.traverse((o) => {
    if (o !== g && o.isGroup && !o.children.length && !o.userData.walk) empty.push(o);
  });
  for (const o of empty) o.removeFromParent();
  const add = (list, material) => {
    const geo = mergeGeometries(list, false);
    for (const x of list) x.dispose();
    const m = new THREE.Mesh(geo, material);
    g.add(m);
    return m;
  };
  for (const [material, list] of solids) add(list, material);
  if (halos.length) add(halos, newMat('halo', { color: 0xffffff, vertexColors: true })).renderOrder = 6;
  for (const [material, pts] of lines) {
    const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), material);
    l.visible = !RODS[material.userData.role];
    g.add(l);
  }
  return g;
}
