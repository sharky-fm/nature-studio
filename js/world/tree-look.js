// The modelled trees in the default look (the ones a design can hang on): grown once per tree (tree-grow.js), kept in four
// batches, near and far, wood and leaves, so all of them together are four draw calls. js/world/trees.js still makes each
// tree's record, its invisible cylinder to tap and its label.
//
//   setTree(rec, model)   a tree is new or its model changed; it grows in a worker, then the batches are rebuilt
//   realWood(id)          its wood as it is drawn, for straps and ropes that lie on it
//   treesGrown()          a promise: nothing is growing any more
//   clearTrees()          the site goes
// Design mode: the limbs of the chosen trees are tinted, amber = measured by the LiDAR, blue-grey = a guess of the model.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { mat, defineMaterial } from '../render/materials.js';
import { flagShadows } from '../render/shadows.js';
import { LOOK } from '../render/look.js';
import { leafDepth, limbColours } from '../render/look-materials.js';
import { registerFlag } from '../ui/flags.js';
import { quality } from '../render/quality.js';
import * as DC from '../design-core.js';
import { partsGeometry, SPRAY, woodOf } from './tree-grow.js';
import { growTreeParts } from './forest/grow.js';
import { closeLeaves } from './forest/close-leaves.js';
import { U } from './forest/shader.js';

const BAND = 5; // metres: closer than quality's treeNear (50 m; none in a headset) a tree has all its twigs and leaves
const trees = new Map(); // id → { rec, parts, ids: { nearBark, ... }, near }
let group = null,
  batches = null,
  dirty = false,
  chosen = '',
  tinted = null;

export const LIMBS = registerFlag({
  name: 'limbs',
  type: 'switch',
  def: false,
  label: 'Show on every tree which limbs were measured',
  help: 'Amber: the LiDAR saw this limb. Blue-grey: a guess of the model. Chosen trees always show it in Design mode.',
  onChange: () => paint(),
});
const paint = () => {
  limbColours.value = LIMBS.value && ctx.mode === 'design' ? 0.8 : 0;
};

export function initTreeLook() {
  defineMaterial('limbSeen', {
    type: 'basic',
    kind: 'overlay',
    color: 0xffa02e,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  defineMaterial('limbGuess', {
    type: 'basic',
    kind: 'overlay',
    color: 0x7fb0dd,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  closeLeaves.sources.trees = sprays;
  onFrame('trees', update, ORDER.world);
}

const speciesOf = (rec) => {
  const w = DC.woodFor(rec);
  if (w.fromSpecies) return w.wood;
  const k = DC.hashStr(rec.id) % 10;
  return k < 5 ? 'oak' : k < 8 ? 'poplar' : 'beech';
}; // the picture only: the model keeps the wood of the settings
// The tree grows beside the page (js/world/forest/grow.js); until it is there its old shape stays, or nothing is drawn of it.
let growing = new Set();
// no forest stands round these trees and none is on its way: then their own crowns have to cast the shade
const bare = () => LOOK.bare && !ctx.forestComing;
// Shapes of nothing with the materials of the trees, for the graphics card to prepare while the trees still grow (forest/index.js)
export function stand() {
  const g = new THREE.Group(),
    geo = (leaf) => {
      const q = new THREE.BufferGeometry(),
        set = (k, A, n, norm) => q.setAttribute(k, new THREE.BufferAttribute(new A(3 * n), n, norm));
      set('position', Float32Array, 3);
      set('normal', Int8Array, 4, true);
      set('uv', leaf ? Uint16Array : Float32Array, 2, leaf);
      if (leaf) set('leaf', Uint8Array, 4, true);
      else {
        set('color', Uint8Array, 3, true);
        set('bark', Float32Array, 4);
      }
      q.setIndex([0, 1, 2]);
      return q;
    };
  for (const role of ['bark', 'leaf', 'leafFirst']) {
    const b = new THREE.BatchedMesh(1, 3, 3, mat(role));
    b.addInstance(b.addGeometry(geo(role !== 'bark')));
    flagShadows(b, role === 'bark' ? null : 'receive');
    if (role === 'leaf') b.receiveShadow = !bare();
    if (role === 'leafFirst') b.receiveShadow = false;
    g.add(b);
  }
  return g;
}
const orderFor = (rec) => ({
  seed: DC.hashStr(rec.id) % 100000,
  species: speciesOf(rec),
  leafy: rec.kind === 'trunk' ? 0.8 : 1,
});
// The trees of a site that is about to open start to grow as soon as their list is there (site-look.js, site.js), not after the ground is laid.
let aheadOf = null;
const ahead = new Map(); // id → { key, job }; setTree takes them, unless the design says otherwise about a tree
export function growAhead(sw) {
  if (aheadOf === sw) return;
  aheadOf = sw;
  const site = { origin: [0, 0, 0], trees: new Map(), terrainH: () => 0 };
  DC.addTreeRecords(site, sw);
  ahead.clear();
  for (const rec of site.trees.values()) {
    const model = DC.modelOf(rec, null),
      order = orderFor(rec),
      job = growTreeParts(model, order);
    job.catch(() => {});
    ahead.set(rec.id, { key: rec.modelKey + JSON.stringify(order), job });
  }
}
export function setTree(rec, model) {
  const old = trees.get(rec.id),
    key = rec.modelKey;
  if (old?.key === key && old.rec === rec) return;
  const order = orderFor(rec),
    t = { rec, key, model, seed: order.seed, parts: old?.parts || null, near: null };
  trees.set(rec.id, t);
  const early = ahead.get(rec.id),
    grown = early?.key === key + JSON.stringify(order) ? early.job : growTreeParts(model, order);
  ahead.delete(rec.id);
  const job = grown
    .then((parts) => {
      if (trees.get(rec.id) !== t) return;
      free(t);
      t.parts = partsGeometry(parts);
      dirty = true;
      closeLeaves.reset();
    })
    .catch((e) => console.warn('tree ' + rec.id + ': ' + e.message))
    .finally(() => growing.delete(job));
  growing.add(job);
}
// the wood of a tree as it is drawn, at once, for what is tied round it (tree-grow.js woodOf); null where there is none
export const realWood = (id) => {
  const t = trees.get(id);
  return t ? (t.real ??= woodOf(t.model, t)) : null;
};
export async function treesGrown() {
  while (growing.size) await Promise.all(growing);
} // when nothing is growing any more
const free = (t) => {
  if (t?.parts) for (const l of ['near', 'far']) for (const g of Object.values(t.parts[l])) g.dispose();
};
export function clearTrees() {
  for (const t of trees.values()) free(t);
  trees.clear();
  dropBatches();
  closeLeaves.reset();
  chosen = '';
  tinted = null;
}
function dropBatches() {
  if (!group) return;
  group.removeFromParent();
  for (const b of Object.values(batches)) b.dispose();
  group = batches = null;
}

function sphereOf(P) {
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < P.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const v = P[i + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
  const c = new THREE.Vector3(...lo).add(new THREE.Vector3(...hi)).multiplyScalar(0.5);
  let d = 0;
  for (let i = 0; i < P.length; i += 3)
    d = Math.max(d, (P[i] - c.x) ** 2 + (P[i + 1] - c.y) ** 2 + (P[i + 2] - c.z) ** 2);
  return new THREE.Sphere(c, Math.sqrt(d));
}
function build() {
  dirty = false;
  dropBatches();
  const ready = [...trees.values()].filter((t) => t.parts);
  if (!ready.length) return;
  group = new THREE.Group();
  group.name = 'modelled trees';
  batches = {};
  const m4 = new THREE.Matrix4();
  for (const lod of ['near', 'far'])
    for (const part of ['bark', 'leaf']) {
      let v = 0,
        i = 0;
      for (const t of ready) {
        const g = t.parts[lod][part];
        v += g.attributes.position.count;
        i += g.index.count;
      }
      const b = new THREE.BatchedMesh(ready.length, v, i, mat(part));
      b.name = `trees ${lod} ${part}`;
      flagShadows(b, part === 'leaf' ? 'receive' : null);
      if (part === 'leaf') b.customDepthMaterial = leafDepth(); // the shade of crowns comes from the baked map (js/render/look.js setNearShade)
      const around = [];
      b.getBoundingSphereAt = (k, to) => to.copy(around[k]); // three.js asks for every tree's in the first picture and works them out point by point, half a second
      for (const t of ready) {
        const at = b.addGeometry(t.parts[lod][part]),
          id = b.addInstance(at);
        around[at] = sphereOf(t.parts[lod][part].attributes.position.array);
        b.setMatrixAt(id, m4.makeTranslation(t.rec.pos.x, t.rec.pos.y, t.rec.pos.z));
        (t.ids ||= {})[lod + part] = id;
        t.near = null;
      }
      batches[lod + part] = b;
      group.add(b);
      if (part === 'leaf') group.children.push(outlineOf(b));
    }
  ctx.treeGroup.add(group);
}

// The same batch once more, for the outline of its leaves in the depth buffer, drawn before it. A BatchedMesh cannot share its
// buffers, so the second one is the first one with another material: whatever it is asked for, the first one answers.
function outlineOf(b) {
  const p = Object.create(b, {
    material: { value: mat('leafFirst') },
    renderOrder: { value: -5 },
    castShadow: { value: false },
    name: { value: b.name + ', outline' },
  });
  b.renderOrder = -4;
  return p;
}
// the sprays near the camera, for close-leaves.js
function sprays(cam, reach, push) {
  const off = U.uLeafOn.value < 0.5,
    mix = (a, b, t) => a + (b - a) * t;
  for (const t of trees.values()) {
    if (!t.parts) continue;
    const S = t.parts.sprays,
      P = t.rec.pos,
      px = cam.x - P.x,
      py = cam.y - P.y,
      pz = cam.z - P.z;
    if (Math.hypot(px, pz) > t.rec.H * 0.5 + reach) continue;
    const no = closeLeaves.no[(off ? 'twig' : t.parts.kind) + 0];
    for (let i = 0; i < S.length; i += SPRAY) {
      if (off && S[i + 18] < 2) continue;
      const d = Math.hypot(S[i] - px, S[i + 1] - py, S[i + 2] - pz);
      if (d > reach) continue;
      const h = S[i + 14];
      push(
        no + (S[i + 18] & 1),
        d,
        S[i] + P.x,
        S[i + 1] + P.y,
        S[i + 2] + P.z,
        S[i + 3],
        S[i + 4],
        S[i + 5],
        S[i + 6],
        S[i + 7],
        S[i + 8],
        S[i + 9],
        S[i + 10],
        1 - S[i + 15],
        S[i + 11],
        S[i + 12],
        S[i + 13],
        S[i + 16],
        mix(0.8, 1.18, h),
        mix(0.86, 1.1, h),
        mix(0.9, 1, h),
        S[i + 1],
        0,
        0,
        0,
        S[i + 17],
      );
    }
  }
}

const at = new THREE.Vector3();
function update() {
  if (dirty && !growing.size) build();
  if (!batches) return;
  const c = ctx.camera.position,
    NEAR = quality.get('treeNear');
  for (const b of [batches.nearleaf, batches.farleaf]) {
    b.castShadow = bare();
    b.receiveShadow = !bare();
  } // what casts does not receive: leaf cards would speckle themselves
  for (const t of trees.values()) {
    if (!t.ids) continue;
    const p = t.rec.pos,
      d = at.set(p.x, THREE.MathUtils.clamp(c.y, p.y, p.y + t.rec.H), p.z).distanceTo(c),
      near = d < NEAR - (t.near ? -BAND : BAND); // two distances, so that a tree on the line does not flicker
    if (near === t.near) continue;
    t.near = near;
    for (const part of ['bark', 'leaf']) {
      batches['near' + part].setVisibleAt(t.ids['near' + part], near);
      batches['far' + part].setVisibleAt(t.ids['far' + part], !near);
    }
  }
  paint();
  const key = ctx.mode === 'design' ? ctx.sel.trees.join() : '';
  if (key !== chosen || (tinted && tinted.parent !== ctx.treeGroup)) {
    chosen = key;
    tint();
  }
}
// the limbs of the chosen trees, as see-through sleeves
function tint() {
  if (tinted) {
    tinted.removeFromParent();
    tinted.traverse((o) => o.geometry?.dispose());
    tinted = null;
  }
  if (!chosen) return;
  tinted = new THREE.Group();
  for (const id of ctx.sel.trees) {
    const t = trees.get(id);
    if (!t) continue;
    for (const L of t.model.limbs) {
      const pts = L.pts.map((p) => p.clone().add(L.basePos).add(t.rec.pos)),
        g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 1, 8, false),
        P = g.attributes.position,
        N = g.attributes.normal;
      for (let i = 0; i < P.count; i++) {
        const u = (Math.floor(i / 9) / 20) * (L.rad.length - 1),
          a = Math.floor(u),
          r = L.rad[a] + ((L.rad[a + 1] ?? L.rad[a]) - L.rad[a]) * (u - a);
        P.setXYZ(
          i,
          P.getX(i) + N.getX(i) * (r * 1.22 + 0.03 - 1),
          P.getY(i) + N.getY(i) * (r * 1.22 + 0.03 - 1),
          P.getZ(i) + N.getZ(i) * (r * 1.22 + 0.03 - 1),
        );
      }
      const m = new THREE.Mesh(g, mat(L.fromScan ? 'limbSeen' : 'limbGuess'));
      m.renderOrder = 3;
      tinted.add(m);
    }
  }
  ctx.treeGroup.add(tinted);
}
