// The trees of the site: their records and models (js/design-core.js, shared with the command line) and their meshes.
import * as DC from '../design-core.js';
import { ctx } from '../ctx.js';
import * as THREE from 'three';
import { labelSprite } from '../ui/labels.js';
import { mat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { disposeTree } from '../render/dispose.js';
import * as TH from '../th-model.js';

// The default look draws the trees in js/world/tree-look.js; js/boot.js hands it over here. null = ?classic=1.
let grown = null;
export const setTreeLook = (look) => {
  grown = look;
};

export const woodFor = (rec) => DC.woodFor(rec);
export const dbhOf = (rec) => DC.dbhOf(rec, ctx.design);

export function buildTrees(sw) {
  ctx.treeGroup = new THREE.Group();
  ctx.siteGroup.add(ctx.treeGroup);
  grown?.clearTrees();
  DC.addTreeRecords(ctx.site, sw); // tree records + hammock pairs: js/design-core.js (shared with the CLI)
  ctx.hamGroup = new THREE.Group();
  ctx.hamGroup.visible = ctx.view.ham;
  ctx.siteGroup.add(ctx.hamGroup);
  for (const rec of ctx.site.trees.values()) drawTree(rec);
  for (const h of ctx.site.hammocks) {
    const [A, B] = h.ids.map((id) => ctx.site.trees.get(id));
    const a = A.pos.clone().add(new THREE.Vector3(0, 1.6, 0)),
      b = B.pos.clone().add(new THREE.Vector3(0, 1.6, 0)),
      pts = [];
    for (let k = 0; k <= 16; k++) {
      const u = k / 16,
        p = a.clone().lerp(b, u);
      p.y -= 0.9 * 4 * u * (1 - u);
      pts.push(p);
    }
    ctx.hamGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat('hammockLine')));
    if (h.rank <= 10) {
      const sp = labelSprite('H' + h.rank, '#3fe0c5');
      sp.position.copy(a.clone().lerp(b, 0.5)).add(new THREE.Vector3(0, 3, 0));
      sp.scale.set(2.6, 2.6, 1);
      sp.userData.ham = h;
      ctx.hamGroup.add(sp);
      ctx.pickables.push(sp);
    }
  }
}

export const modelOf = (rec) => DC.modelOf(rec, ctx.design);

// One tapered tube along `pts`, added to the arrays of a merged geometry.
// (Its triangles are wound inside-out; js/look-first.js faceOutward says why that is left alone here.)
function addTube(arr, pts, radii, segs, color) {
  const n = pts.length,
    base = arr.pos.length / 3,
    T = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)],
      b = pts[Math.min(n - 1, i + 1)];
    T.push(b.clone().sub(a).normalize());
  }
  let nrm = new THREE.Vector3(0, 1, 0);
  if (Math.abs(T[0].y) > 0.9) nrm.set(1, 0, 0);
  nrm.sub(T[0].clone().multiplyScalar(nrm.dot(T[0]))).normalize();
  for (let i = 0; i < n; i++) {
    if (i > 0) nrm.sub(T[i].clone().multiplyScalar(nrm.dot(T[i]))).normalize();
    const B = T[i].clone().cross(nrm);
    for (let j = 0; j <= segs; j++) {
      const th = (j / segs) * Math.PI * 2,
        d = nrm
          .clone()
          .multiplyScalar(Math.cos(th))
          .add(B.clone().multiplyScalar(Math.sin(th)));
      arr.pos.push(pts[i].x + d.x * radii[i], pts[i].y + d.y * radii[i], pts[i].z + d.z * radii[i]);
      arr.nor.push(d.x, d.y, d.z);
      arr.col.push(color.r, color.g, color.b);
    }
  }
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < segs; j++) {
      const a = base + i * (segs + 1) + j,
        b = a + segs + 1;
      arr.idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
}

const C_SCAN = new THREE.Color(0xd08a45),
  C_GUESS = new THREE.Color(0x8d877b),
  C_BARK = new THREE.Color(0x6e5644);
// Draws one tree (again): trunk and limbs as one mesh, an invisible cylinder to tap, a rank label or a ring.
export function drawTree(rec) {
  if (rec.group) {
    ctx.treeGroup.remove(rec.group);
    disposeTree(rec.group, { materials: false });
    const k = ctx.pickables.indexOf(rec.hit);
    if (k >= 0) ctx.pickables.splice(k, 1);
  }
  const A = modelOf(rec),
    g = new THREE.Group();
  rec.group = g;
  if (grown) grown.setTree(rec, A);
  else g.add(plainTree(rec, A));
  const hr = rec.kind === 'trunk' ? 0.9 : Math.max(1.4, rec.cw * 0.22),
    hh = rec.kind === 'trunk' ? 5 : rec.H;
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(hr, hr, hh, 8), mat('pick'));
  hit.position.copy(rec.pos).add(new THREE.Vector3(0, hh / 2, 0));
  hit.userData.treeId = rec.id;
  g.add(hit);
  rec.hit = hit;
  ctx.pickables.push(hit);
  if (rec.kind === 'scan' && rec.rank <= 30) {
    const s = labelSprite(String(rec.rank), rec.rank <= 5 ? '#e3b341' : rec.rank <= 15 ? '#7fb069' : '#a9a390');
    s.position.copy(rec.pos).add(new THREE.Vector3(0, rec.H + 2.5, 0));
    s.scale.set(5, 5, 1);
    g.add(s);
  }
  if (rec.kind === 'trunk') {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(TH.trunkRadius(A, 0.5) + 0.25, 0.05, 6, 24).rotateX(Math.PI / 2),
      mat('ring'),
    );
    ring.position.copy(rec.pos).add(new THREE.Vector3(0, 0.3, 0));
    g.add(ring);
    g.visible = ctx.view.ham || isUsed(rec.id);
  }
  ctx.treeGroup.add(setShadows(g));
  rec.drawnKey = rec.modelKey;
}
// trunk and limbs as plain tubes (?classic=1)
function plainTree(rec, A) {
  const arr = { pos: [], nor: [], col: [], idx: [] };
  const top = rec.kind === 'trunk' ? 4.5 : A.trunkTop;
  const tp = [],
    tr = [];
  for (let i = 0; i <= 10; i++) {
    const y = (top * i) / 10;
    tp.push(rec.pos.clone().add(new THREE.Vector3(0, y, 0)));
    tr.push(TH.trunkRadius(A, y));
  }
  addTube(arr, tp, tr, 10, C_BARK);
  for (const L of A.limbs)
    addTube(
      arr,
      L.pts.map((p) => p.clone().add(L.basePos).add(rec.pos)),
      L.rad,
      6,
      L.fromScan ? C_SCAN : C_GUESS,
    );
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(arr.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(arr.nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(arr.col, 3));
  geo.setIndex(arr.idx);
  return new THREE.Mesh(geo, mat('bark'));
}
// redraws the trees whose model changed (another wood, a measured trunk)
export function refreshTrees() {
  for (const r of ctx.site.trees.values()) {
    modelOf(r);
    if (r.drawnKey !== r.modelKey) drawTree(r);
  }
}
export const isUsed = (id) => ctx.design?.components.some((c) => c.trees.includes(id)) || ctx.sel.trees.includes(id);

export function treeName(rec) {
  return rec.kind === 'trunk' ? `trunk ${rec.id}` : `#${rec.rank} (crown ${rec.id})`;
}
