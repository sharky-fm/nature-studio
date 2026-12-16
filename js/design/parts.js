// The building blocks placed components are drawn with: planks, rails, ropes, and the marks where a load meets a tree.
import * as THREE from 'three';
import { mat, newMat } from '../render/materials.js';
import * as TH from '../th-model.js';

export function box(w, h, d, m) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
}
export function line(pts, m = mat('rope')) {
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m);
  if (m.isLineDashedMaterial) l.computeLineDistances();
  return l;
}
export function tubeLine(pts, color, r = 0.05) {
  // a visible-on-a-phone line (WebGL lines are 1 px)
  if (pts.length < 2) return new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.Mesh(
    new THREE.TubeGeometry(curve, Math.min(400, pts.length * 2), r, 5, false),
    mat('arc', { color }),
  );
}
export function attachPos(a) {
  return a.limb ? TH.limbRestWorld(a.limb, a.i) : TH.trunkWorld(a.tree, a.y, a.th ?? 0, 0.03);
}
export function attachMarker(g, a) {
  const p = attachPos(a),
    col = TH.heatColor(a.util ?? 0.2);
  const core = a.kind.startsWith('TAB')
    ? new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 8), mat('steel'))
    : new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 6, 14), mat('sling'));
  core.position.copy(p);
  g.add(core);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), newMat('halo', { color: col }));
  halo.renderOrder = 6;
  halo.position.copy(p);
  g.add(halo);
  if (a.tree && !a.limb && !a.kind.startsWith('TAB')) {
    // strap / sling around the trunk
    const r = TH.trunkRadius(a.tree, a.y) + 0.02,
      ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.03, 6, 24).rotateX(Math.PI / 2), mat('sling'));
    ring.position.copy(a.tree.root.position).add(new THREE.Vector3(0, a.y, 0));
    g.add(ring);
  }
  return p;
}
export function deckMesh(w, l, planks = mat('wood')) {
  const g = new THREE.Group(),
    n = Math.max(3, Math.round(w / 0.16));
  for (let k = 0; k < n; k++) {
    const b = box(w / n - 0.012, 0.05, l, planks);
    b.position.x = -w / 2 + ((k + 0.5) * w) / n;
    g.add(b);
  }
  for (const s of [-1, 1]) {
    const j = box(w, 0.14, 0.08, mat('woodDark'));
    j.position.set(0, -0.09, s * (l / 2 - 0.05));
    g.add(j);
  }
  return g;
}
export function railing(g, w, l, way = null) {
  // way: { runs, posts } of js/move/blockers.js railRuns; without it all round, as today
  if (way) {
    for (const [x, z] of way.posts) {
      const p = box(0.07, 1, 0.07, mat('woodDark'));
      p.position.set(x, 0.5, z);
      g.add(p);
    }
    for (const [x0, z0, x1, z1] of way.runs)
      g.add(line([new THREE.Vector3(x0, 1, z0), new THREE.Vector3(x1, 1, z1)], mat('woodLine')));
    return;
  }
  const posts = [
    [-w / 2, -l / 2],
    [w / 2, -l / 2],
    [w / 2, l / 2],
    [-w / 2, l / 2],
  ];
  for (const [x, z] of posts) {
    const p = box(0.07, 1, 0.07, mat('woodDark'));
    p.position.set(x, 0.5, z);
    g.add(p);
  }
  const top = posts.map(([x, z]) => new THREE.Vector3(x, 1, z));
  top.push(top[0].clone());
  g.add(line(top, mat('woodLine')));
}
export function ghostMarker(at) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), mat('ghost'));
  m.position.copy(at).add(new THREE.Vector3(0, 2, 0));
  return m;
}
