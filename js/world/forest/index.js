// The forest of the open site: every crown the laser found, standing as a tree (plan S2, F2, F3).
//
//   close    leaf by leaf, on the wood of the near model (close-leaves.js)                        up to some 12 m
//   near     the full model: every spray a card with its picture (spray.js), bark with relief     up to 0.87 x NEAR
//   middle   the light model (ends of boughs, single sprays at its skin); it casts every shadow     up to MIDDLE
//   far      one picture per tree (impostor.js), one draw call for all of them                    beyond
// Two neighbouring levels share a band: in its first half the new one grows in, in its second half the old one goes,
// so a crown is never thinner than it should be and nothing pops. Near and middle change spray by spray.
//
// Once per drawn picture update() goes through the trees, cell by cell, and writes short lists of what this camera sees
// (nearest first, so that the nearest leaves hide the rest before they cost anything). It hangs on scene.onBeforeRender,
// so any camera gets its own lists; a second picture with the same camera reuses them.
//
// Starts itself: js/boot.js calls initForest() once. Nothing is loaded or built with ?classic=1.
//   ctx.openForest    called by js/world/site.js when a site is built
//   ctx.forest        null, or { plan, trunks (trunks.js), group, models, setLeaves(on), ... } of the open site
//   ctx.forestReady   a promise for the same; loading a site waits for it. Before that the first picture is drawn, without the forest
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { CLASSIC, registerFlag, Q } from '../../ui/flags.js';
import { onFrame, ORDER, runFrameWork } from '../../loop.js';
import { stage } from '../../render/stage.js';
import { LOOK } from '../../render/look.js';
import { setShadows } from '../../render/shadows.js';
import { modelOf } from '../trees.js';
import { loadBundle } from '../site-bundle.js';
import { ARCHETYPES, SPRAY } from './archetypes.js';
import { growModels, growPlan, growSprays } from './grow.js';
import { stand, treesGrown } from '../tree-look.js';
import { bareGround, axisShift } from './plan.js';
import { status } from '../../ui/dom.js';
import { trunkIndex } from './trunks.js';
import { U, treeTable, leafMaterial, leafFirst, barkMaterial, castMaterial, farMaterial } from './shader.js';
import { CLOSE, closeLeaves } from './close-leaves.js';
import { PICTURES } from '../../render/look-materials.js';
import { updateAmbient } from './ambient.js';
import { bakeFar, FRAMES } from './impostor.js';
import { createDesignView } from './design-view.js';
import { createEdge, outerLand, treesOutside } from '../edge.js';

// The same mesh once more, for its outline in the depth buffer (shader.js leafFirst): drawn before it, seen whenever it is.
// any: is there anything of it in this picture
export function outlineOf(o, material, any, order = -5) {
  const p = new THREE.Mesh(o.geometry, material);
  p.name = o.name + ', outline';
  p.frustumCulled = p.matrixAutoUpdate = p.castShadow = p.receiveShadow = false;
  p.raycast = () => {};
  p.renderOrder = order;
  p.onBeforeRender = (...a) => o.onBeforeRender(...a);
  Object.defineProperty(p, 'visible', { get: () => o.visible && any(), set() {} });
  return p;
}

const breath = () => new Promise((r) => setTimeout(r)); // the page answers in between
const HERE = new URL('../../../', import.meta.url).href;
// distances in metres: NEAR / MIDDLE where a level ends, BAND how long it takes to hand over; small trees hand over sooner
export const LOD = { near: 30, middle: 88, band: 0.16, small: 0.6, stemEnd: 210, youngEnd: 62 };
const N = ARCHETYPES.length;

export const LEAVES = registerFlag({
  name: 'leaves',
  type: 'switch',
  def: true,
  label: 'Leaves on the trees',
  where: ['settings', 'move'],
  help: 'Off shows the winter forest, as the laser saw it.',
  onChange: (on) => ctx.forest?.setLeaves(on),
});

// ---------------------------------------------------------------- made once, for every site
const buf = (m) => {
  const g = new THREE.InstancedBufferGeometry(),
    set = (k, a, n, norm) => g.setAttribute(k, new THREE.BufferAttribute(a, n, norm));
  set('position', m.position, 3);
  set('center', m.center, 3);
  set('normal', m.normal, 4, true);
  set('uv', m.uv, 2);
  set('aux', m.aux, 4, true);
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  g.instanceCount = 1;
  return g;
};
// the materials of a forest over one table of trees
function materialsOf(table) {
  const { leafInfo: atlas, leaves, barkA, barkN } = PICTURES,
    first = (tile, soft) => leafFirst(leaves, table, atlas.tiles[tile], atlas.size, soft);
  return {
    near: barkMaterial(barkA, barkN, table, true),
    light: barkMaterial(barkA, barkN, table, false),
    leaf: leafMaterial(leaves, table),
    twig: leafMaterial(leaves, table, true),
    first: first('oak0'),
    firstClump: first('oak-clump0'),
    firstTwig: first('twig0', true),
  };
}
// One triangle with every one of them, for the graphics card to prepare while the trees still grow. It stays for the whole
// visit: three.js throws a program away with the last material that uses it, and the next site would wait for it again.
let sample = null;
function standIn(site) {
  if (sample) return sample;
  sample = new THREE.Group();
  const table = treeTable([]),
    mats = materialsOf(table),
    inst = () => new THREE.InstancedBufferAttribute(new Float32Array(4), 4);
  const g = buf({
    position: new Float32Array(9),
    center: new Float32Array(9),
    normal: new Int8Array(12),
    uv: new Float32Array(6),
    aux: new Uint8Array(12),
    index: new Uint16Array([0, 1, 2]),
  });
  g.setAttribute('aInst', inst());
  for (const k in mats)
    sample.add(
      setShadows(
        new THREE.Mesh(g, mats[k]),
        k === 'near' || k === 'light' || (!site.maps && !/^first/.test(k)) ? 'receive' : 'none',
      ),
    );
  const card = new THREE.InstancedBufferGeometry();
  for (const k of ['position', 'normal'])
    card.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  card.setAttribute('aInst', inst());
  sample.add(
    setShadows(
      new THREE.Mesh(
        card,
        farMaterial(
          { color: null, normal: null, boxes: ARCHETYPES.map(() => new THREE.Vector2(1, 0)), frames: FRAMES },
          table,
        ),
      ),
      'none',
    ),
  );
  return sample;
}
let kit = null;
async function makeKit() {
  const maps = { leaves: PICTURES.leaves, bark: PICTURES.barkA }; // look-materials.js loaded them
  const models = await growModels(); // beside the page (grow.js)
  for (const m of models)
    m.geo = {
      bark: buf(m.lod[0].bark),
      leaf: buf(m.lod[0].leaf),
      bark1: buf(m.lod[1].bark),
      leaf1: buf(m.lod[1].leaf),
      twig: buf(m.twig),
    };
  // the card of a far tree: seven rows, so that it can bend with the trunk and be narrow where only the trunk is (shader.js placeFar)
  const card = new THREE.InstancedBufferGeometry(),
    p = [],
    ix = [];
  for (let i = 0; i < 7; i++) p.push(-1, i / 3 - 1, 0, 1, i / 3 - 1, 0);
  for (let i = 0; i < 6; i++) {
    const a = i * 2;
    ix.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  card.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  card.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      p.map((v, i) => (i % 3 === 2 ? 1 : 0)),
      3,
    ),
  );
  card.setIndex(ix);
  return { maps, models, card, far: null, farLeaves: null };
}
const getKit = () => (kit ??= makeKit());

// ---------------------------------------------------------------- one site
class Forest {
  constructor(site, K, plan) {
    Object.assign(this, {
      LOD,
      site,
      K,
      plan,
      trunks: trunkIndex(plan),
      leaves: LEAVES.value,
      stats: { near: 0, middle: 0, far: 0 },
    });
    const trees = plan.trees,
      n = trees.length;
    this.group = new THREE.Group();
    this.group.name = 'forest';
    this.group.matrixAutoUpdate = false;
    for (const t of trees)
      if (t.kind === 'app') {
        // as the app has this tree: its foot, its thickness, how far up it draws the trunk
        const rec = site.trees.get(String(t.id)) || site.trees.get('h' + t.id);
        if (!rec) {
          t.sun = -0.01;
          continue;
        }
        t.y = rec.pos.y;
        t.r = (rec.dbhCm / 200) * 0.92;
        t.sun = -(rec.kind === 'trunk' ? 0.01 : modelOf(rec).trunkTop * 0.97);
      }
    this.table = treeTable(trees);
    // plain arrays for the walk through the trees
    this.X = Float32Array.from(trees, (t) => t.x + t.off[0] * 0.6 + t.lean[0] * 12);
    this.Y = Float32Array.from(trees, (t) => t.y);
    this.Z = Float32Array.from(trees, (t) => t.z + t.off[1] * 0.6 + t.lean[1] * 12);
    this.H = Float32Array.from(trees, (t) => t.H);
    this.R = Float32Array.from(trees, (t) => Math.max(t.H / 2, t.D * 0.6) + 1.5);
    this.arch = Uint8Array.from(trees, (t) => t.arch);
    this.kindOf = Uint8Array.from(trees, (t) =>
      t.kind === 'crown' || t.kind === 'app' || t.kind === 'edge' ? 0 : t.kind === 'stem' ? 1 : 2,
    );
    this.leafFade = new Float32Array(n).fill(1);
    this.order = new Uint32Array(n);
    this.dist = new Float32Array(n);
    this.bucket = new Uint16Array(n);
    this.found = new Uint32Array(n);
    this.makeCells();
    this.makeMeshes();
    if (!K.far || K.farLeaves !== this.leaves) {
      K.far = bakeFar(ctx.renderer, K.models, K.maps, this.leaves, K.far);
      K.farLeaves = this.leaves;
    }
    this.farMat = farMaterial(K.far, this.table);
    this.far = this.makeMesh(K.card, this.farMat, n, 'far');
    this.far.renderOrder = -1;
    this.group.add(setShadows(this.far, 'none'));
    this.last = { p: new THREE.Vector3(), q: new THREE.Quaternion(), f: 0 };
    this.dirty = true;
    closeLeaves.sources.forest = this.sprays;
    closeLeaves.reset();
  }
  makeCells() {
    // 40 m squares: whole squares out of sight are passed over at once
    const cells = new Map();
    this.plan.trees.forEach((t, i) => {
      const k = Math.floor(t.x / 40) * 1000 + Math.floor(t.z / 40);
      (cells.get(k) || cells.set(k, []).get(k)).push(i);
    });
    this.cells = [...cells.values()].map((ids) => {
      const box = new THREE.Box3(),
        v = new THREE.Vector3();
      for (const i of ids) {
        const r = this.R[i];
        box.expandByPoint(v.set(this.X[i] - r, this.Y[i] - 1, this.Z[i] - r));
        box.expandByPoint(v.set(this.X[i] + r, this.Y[i] + this.H[i] + 2, this.Z[i] + r));
      }
      return { ids: Uint32Array.from(ids), s: box.getBoundingSphere(new THREE.Sphere()) };
    });
  }
  instanced(g, inst) {
    // a geometry of its own over the kit's buffers
    const c = new THREE.InstancedBufferGeometry();
    for (const k in g.attributes) if (k !== 'aInst') c.setAttribute(k, g.attributes[k]);
    c.setIndex(g.index);
    c.setAttribute('aInst', inst);
    c.instanceCount = 0;
    c.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return c;
  }
  makeMesh(
    g,
    material,
    room,
    name,
    inst = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage),
  ) {
    const geo = this.instanced(g, inst);
    const m = new THREE.Mesh(geo, material);
    m.name = 'forest ' + name;
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.raycast = () => {}; // never in the way of a tap
    return m;
  }
  makeMeshes() {
    const { K, table } = this,
      { maps, models } = K,
      mats = (this.mats = materialsOf(table));
    const first = (o, key, any) => this.group.add(outlineOf(o, mats[key], any));
    this.castLeaf = castMaterial(table, maps.leaves);
    this.castBark = castMaterial(table);
    const room = new Uint32Array(N);
    for (const a of this.arch) room[a]++;
    this.kinds = models.map((m, i) => {
      if (!room[i]) return null;
      const A = m.A,
        inst = () =>
          new THREE.InstancedBufferAttribute(new Float32Array(Math.min(room[i], 2500) * 4), 4).setUsage(
            THREE.DynamicDrawUsage,
          ),
        a0 = inst(),
        a1 = inst(),
        leaf = mats.leaf;
      const k = {
        near: [
          this.makeMesh(m.geo.bark, mats.near, 0, A.name + ' bark', a0),
          this.makeMesh(m.geo.leaf, leaf, 0, A.name + ' leaves', a0),
        ],
        light: [
          this.makeMesh(m.geo.bark1, mats.light, 0, A.name + ' bark, light', a1),
          this.makeMesh(m.geo.leaf1, leaf, 0, A.name + ' leaves, light', a1),
        ],
        twigs: [],
        a0,
        a1,
        seen: 0,
        all: 0,
        n0: 0,
        A,
        model: m,
        summer: null,
        winter: null,
      };
      if (!A.evergreen)
        for (const [key, a] of [
          ['near', a0],
          ['light', a1],
        ]) {
          const t = this.makeMesh(m.geo.twig, mats.twig, 0, A.name + ' twigs', a);
          t.geometry.setDrawRange(0, m.bare);
          t.visible = false;
          k.twigs.push(t);
          k[key].push(t);
        }
      // drawn before everything else, nearest level first: they hide most of what is behind them
      const lit = (o, j) => (j && U.uAir.value ? 'none' : 'receive'); // with the look's air no crown casts, so leaves need not ask the shadow map
      k.near.forEach((o, j) => {
        o.renderOrder = -4;
        setShadows(o, lit(o, j));
        this.group.add(o);
      });
      // the light models stand in for the near ones in the shadow map: the first `seen` are drawn, all of them cast
      k.light.forEach((o, j) => {
        o.renderOrder = -3;
        setShadows(o, lit(o, j));
        o.castShadow = j < 2;
        o.customDepthMaterial = j ? this.castLeaf : this.castBark;
        o.onBeforeRender = () => {
          o.geometry.instanceCount = k.seen;
        };
        o.onBeforeShadow = () => {
          o.geometry.instanceCount = k.all;
        };
        this.group.add(o);
      });
      const near = () => k.near[1].geometry.instanceCount > 0,
        light = () => k.seen > 0;
      first(k.near[1], 'first', near);
      first(k.light[1], A.small ? 'first' : 'firstClump', light);
      k.twigs.forEach((t, i) => first(t, 'firstTwig', i ? light : near));
      return k;
    });
    this.setLeaves(this.leaves, true);
  }
  setLeaves(on, quiet = false) {
    this.leaves = on;
    U.uLeafOn.value = on ? 1 : 0;
    closeLeaves.reset();
    LOOK.setNearShade(on ? 1 : 0.4); // the baked shade is that of full crowns
    // without leaves the light model shows all its wood: nothing hides where a limb is missing, and twigs would hang in the air
    for (const k of this.kinds)
      if (k && !k.A.evergreen) {
        const b = k.light[0];
        if (on ? k.summer : !k.summer) {
          [b.geometry, k.summer] = on
            ? [k.summer, null]
            : [(k.winter ??= this.instanced(k.model.geo.bark, k.a1)), b.geometry];
        }
        for (const o of [k.near[1], k.light[1]]) o.visible = o.userData.on = on;
        for (const t of k.twigs) t.visible = t.userData.on = !on;
      }
    if (!quiet) {
      this.K.far = bakeFar(ctx.renderer, this.K.models, this.K.maps, on, this.K.far);
      this.K.farLeaves = on;
      this.dirty = true;
    }
  }

  // the lists for one camera
  update(camera) {
    const m = _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      sun = ctx.sun,
      shadows = ctx.renderer.shadowMap.enabled && sun?.castShadow;
    if (sun) {
      U.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
      const c = sun.shadow.camera;
      if (shadows) {
        const t = sun.target.position;
        U.uShadow.value.set(t.x, t.z, Math.max(10, (c.right - c.left) / 2), 1);
      } else U.uShadow.value.w = 0;
    }
    // a camera that moves gets new lists after 0.25 m or 2 degrees, not for every picture: they hold a little more than it sees
    const L = this.last,
      P = camera.projectionMatrix.elements;
    if (
      !this.dirty &&
      L.f === P[0] &&
      L.p.distanceToSquared(camera.position) < (ctx.RENDER ? 0 : 0.0625) &&
      L.q.angleTo(camera.quaternion) < 0.035
    )
      return;
    L.p.copy(camera.position);
    L.q.copy(camera.quaternion);
    L.f = P[0];
    this.dirty = false;
    _fr.setFromProjectionMatrix(m);
    const cx = camera.position.x,
      cy = camera.position.y,
      cz = camera.position.z,
      { X, Y, Z, H, R, dist, found, kindOf, leafFade, arch } = this;
    const sh = U.uShadow.value,
      sd = U.uSunDir.value,
      half = sh.z * 1.05 + 4,
      PL = _fr.planes,
      seen = (x, y, z, r) => {
        for (let i = 0; i < 6; i++) {
          const p = PL[i];
          if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant < -r) return false;
        }
        return true;
      };
    // casts into the visible part of the shadow map: the sun's box pushed along the ground towards the sun by what a tree's height throws
    const casts = shadows
      ? (x, y, z, r, h) => {
          const t = h * 0.5;
          return (
            Math.abs(x - t * 0 - sh.x) < half + r + h &&
            Math.abs(z - sh.y) < half + r + h &&
            this.sunBox(x, y + h / 2, z, r)
          );
        }
      : () => false;
    let n = 0;
    const middle = this.leaves ? LOD.middle : Math.max(LOD.middle, 64),
      far2 = middle * 1.25; // without leaves a crown costs little and is all fine lines: no pictures of it close by
    for (const c of this.cells) {
      const s = c.s,
        away = Math.hypot(s.center.x - cx, s.center.y - cy, s.center.z - cz),
        v = seen(s.center.x, s.center.y, s.center.z, s.radius + 0.3 + away * 0.04),
        near = away - s.radius < far2;
      if (!v && !(near && shadows)) continue;
      for (const i of c.ids) {
        if (this.hidden?.[i]) continue;
        const dx = X[i] - cx,
          dz = Z[i] - cz,
          top = Y[i] + H[i],
          dy = cy < Y[i] ? Y[i] - cy : cy > top ? cy - top : 0,
          d = Math.sqrt(dx * dx + dy * dy + dz * dz),
          k = kindOf[i];
        if (k === 2 ? d > LOD.youngEnd : k === 1 && d > LOD.stemEnd) continue;
        const vis = v && seen(X[i], Y[i] + H[i] * 0.5, Z[i], R[i] + 0.3 + d * 0.04);
        if (!vis && !(d < far2 && casts(X[i], Y[i], Z[i], R[i], H[i]))) continue;
        dist[i] = vis ? d : -d;
        found[n++] = i;
      }
    }
    // nearest first, by a counting sort on the distance
    const B = 256,
      count = _count.fill(0),
      order = this.order,
      bucket = this.bucket;
    for (let j = 0; j < n; j++) {
      const b = Math.min(B - 1, (Math.sqrt(Math.abs(dist[found[j]])) * 9) | 0);
      bucket[j] = b;
      count[b + 1]++;
    }
    for (let b = 0; b < B; b++) count[b + 1] += count[b];
    for (let j = 0; j < n; j++) order[count[bucket[j]]++] = found[j];
    for (const k of this.kinds) if (k) k.n0 = k.seen = k.all = 0;
    const far = this.far.geometry.attributes.aInst,
      F = far.array;
    let nf = 0,
      st = this.stats;
    st.near = st.middle = st.far = 0;
    for (let pass = 0; pass < 2; pass++)
      for (let j = 0; j < n; j++) {
        const i = order[j],
          vis = dist[i] > 0,
          d = Math.abs(dist[i]),
          k = this.kinds[arch[i]],
          small = kindOf[i] !== 0 && H[i] < 16,
          s = small ? LOD.small : 1,
          e0 = LOD.near * 0.87 * s,
          e1 = middle * s,
          lf = leafFade[i];
        if (pass === 1) {
          // ...then what only casts: the near trees' stand-ins and what is out of sight
          if (
            !shadows ||
            d > far2 ||
            (kindOf[i] === 2 && d > 30) ||
            (vis && d >= e0 * (1 + LOD.band)) ||
            !casts(X[i], Y[i], Z[i], R[i], H[i])
          )
            continue;
          const o = k.all * 4;
          if (o >= k.a1.array.length) continue;
          k.a1.array[o] = i;
          k.a1.array[o + 1] = 1;
          k.a1.array[o + 2] = lf;
          k.all++;
          continue;
        }
        if (!vis) continue;
        const end =
          kindOf[i] === 2
            ? Math.min(1, (LOD.youngEnd - d) / 10)
            : kindOf[i] === 1
              ? Math.min(1, (LOD.stemEnd - d) / 30)
              : 1; // small things end in a fade of their own
        const u0 = Math.min(1, Math.max(0, (d - e0) / (e0 * LOD.band))),
          u1 = lf < 0.98 ? 0 : Math.min(1, Math.max(0, (d - e1) / (e1 * LOD.band))); // how far the next level has taken over
        if (u0 < 1) {
          const o = k.n0 * 4;
          if (o < k.a0.array.length) {
            k.a0.array[o] = i;
            k.a0.array[o + 1] = Math.min(1, 2 - 2 * u0);
            k.a0.array[o + 2] = lf;
            k.n0++;
            st.near++;
          }
        }
        if (u0 > 0 && u1 < 1) {
          const o = k.seen * 4;
          if (o < k.a1.array.length) {
            k.a1.array[o] = i;
            k.a1.array[o + 1] = u0 < 1 ? Math.min(1, 2 * u0) : u1 > 0.5 ? -Math.min(1, 2 - 2 * u1) : Math.min(1, end);
            k.a1.array[o + 2] = lf;
            k.seen++;
            k.all++;
            st.middle++;
          }
        }
        if (u1 > 0) {
          const o = nf * 4;
          F[o] = i;
          F[o + 1] = Math.min(end, 2 * u1);
          F[o + 2] = 1;
          nf++;
        }
      }
    st.far = nf;
    this.far.geometry.instanceCount = nf;
    far.clearUpdateRanges();
    far.addUpdateRange(0, nf * 4);
    far.needsUpdate = true;
    for (const k of this.kinds) {
      if (!k) continue;
      // what has nothing to show is switched off: three.js would set it up all the same, and there are over a hundred of these meshes
      for (const o of k.near) {
        o.geometry.instanceCount = k.n0;
        o.visible = k.n0 > 0 && o.userData.on !== false;
      }
      for (const o of k.light) o.visible = (o.castShadow ? k.all : k.seen) > 0 && o.userData.on !== false;
      for (const [a, c] of [
        [k.a0, k.n0],
        [k.a1, k.all],
      ])
        if (c) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, c * 4);
          a.needsUpdate = true;
        }
    }
  }
  // the sprays near the camera, for close-leaves.js; the same sums as in shader.js placeTree
  sprays = (cam, reach, push) => {
    const { X, Y, Z, H, R, kinds, arch } = this,
      sd = U.uSunDir.value,
      T = this.plan.trees,
      off = !this.leaves;
    for (const c of this.cells) {
      if (Math.hypot(c.s.center.x - cam.x, c.s.center.y - cam.y, c.s.center.z - cam.z) > c.s.radius + reach) continue;
      for (const i of c.ids) {
        const dy = cam.y < Y[i] ? Y[i] - cam.y : cam.y > Y[i] + H[i] ? cam.y - Y[i] - H[i] : 0;
        if (Math.hypot(X[i] - cam.x, dy, Z[i] - cam.z) > R[i] + reach || this.leafFade[i] < 0.55 || !kinds[arch[i]])
          continue;
        const t = T[i],
          m = this.K.models[arch[i]],
          A = m.A,
          S = m.data,
          winter = off && !A.evergreen,
          no = closeLeaves.no[(winter ? 'twig' : A.leaf) + 0],
          H0 = A.H,
          yb0 = A.base * H0,
          yb = t.base,
          ws = t.D / A.D,
          up = (t.H - yb) / (H0 - yb0),
          cs = Math.cos(t.yaw),
          sn = Math.sin(t.yaw),
          k = Math.min(1.4, Math.max(0.72, Math.pow(ws * up, 0.42))) * Math.min(1, this.leafFade[i] * 2 - 1);
        const hi = (t.H - yb) * 0.52,
          wide = (A.D / 2) * ws,
          mx = t.off[0] * 0.9 + t.lean[0] * 18,
          mz = t.off[1] * 0.9 + t.lean[1] * 18,
          my = yb + (t.H - yb) * 0.48;
        // sorted by height: begin with the first that is high enough, end with the last that is low enough
        const lo = cam.y - t.y - reach,
          hiY = cam.y - t.y + reach,
          back = (h) => (h < yb ? (h * yb0) / yb : yb0 + (h - yb) / up);
        let j = 0,
          e = S.length / SPRAY;
        for (const want = back(lo); j < e;) {
          const q = (j + e) >> 1;
          if (S[q * SPRAY + 1] < want) j = q + 1;
          else e = q;
        }
        const top = back(hiY);
        for (j *= SPRAY; j < S.length && S[j + 1] <= top; j += SPRAY) {
          if (winter && S[j + 16] < 2) continue;
          const h = S[j + 1] < yb0 ? (S[j + 1] * yb) / yb0 : yb + (S[j + 1] - yb0) * up,
            lx = S[j] * ws,
            lz = S[j + 2] * ws;
          let x = lx * cs + lz * sn,
            z = lz * cs - lx * sn;
          const s = axisShift(t, h);
          x += s[0];
          z += s[1];
          const px = t.x + x,
            py = t.y + h,
            pz = t.z + z,
            d = Math.hypot(px - cam.x, py - cam.y, pz - cam.z);
          if (d > reach) continue;
          const qx = (x - mx) / wide,
            qy = (h - my) / hi,
            qz = (z - mz) / wide,
            b = qx * sd.x + qy * sd.y + qz * sd.z,
            sun =
              Math.exp(-(-b + Math.sqrt(Math.max(b * b - qx * qx - qy * qy - qz * qz + 1, 0))) * 0.835) *
              (0.5 + 0.5 * S[j + 11]),
            q = S[j + 15];
          push(
            no + (S[j + 16] & 1),
            d,
            px,
            py,
            pz,
            S[j + 3] * k * (winter ? 1.25 : 1),
            S[j + 4] * cs + S[j + 6] * sn,
            winter ? Math.abs(S[j + 5]) : S[j + 5],
            S[j + 6] * cs - S[j + 4] * sn,
            S[j + 7],
            S[j + 8] * cs + S[j + 10] * sn,
            S[j + 9],
            S[j + 10] * cs - S[j + 8] * sn,
            S[j + 11],
            S[j + 12] * cs + S[j + 14] * sn,
            S[j + 13],
            S[j + 14] * cs - S[j + 12] * sn,
            sun,
            t.tint[0] * (0.88 + 0.26 * q),
            t.tint[1] * (0.92 + 0.16 * q),
            t.tint[2] * (0.95 + 0.05 * q),
            h,
            t.x,
            t.z,
            t.H,
            t.yaw,
          );
        }
      }
    }
  };
  // some trees out of the way for a while (js/world/grove.js): out[i] = 1 for tree i of the plan, or null = all back. → the solid trunks there are now
  hide(out) {
    this.hidden = out;
    this.dirty = true;
    this.allTrunks ??= this.trunks;
    return (this.trunks = out ? trunkIndex({ trees: this.plan.trees.filter((t, i) => !out[i]) }) : this.allTrunks);
  }
  sunBox(x, y, z, r) {
    // inside the box of the sun's shadow camera, as it was set for the last picture
    const c = ctx.sun.shadow.camera,
      e = c.matrixWorldInverse.elements,
      u = e[0] * x + e[4] * y + e[8] * z + e[12],
      v = e[1] * x + e[5] * y + e[9] * z + e[13];
    return u > c.left - r && u < c.right + r && v > c.bottom - r && v < c.top + r;
  }
  dispose() {
    delete closeLeaves.sources.forest;
    closeLeaves.reset();
    this.edge?.dispose();
    this.view?.dispose();
    this.group.removeFromParent();
    this.table.dispose();
    for (const g of [
      this.far.geometry,
      ...this.kinds.flatMap((k) => (k ? [...[...k.near, ...k.light].map((o) => o.geometry), k.summer, k.winter] : [])),
    ])
      if (g) {
        for (const a in g.attributes) if (a !== 'aInst') g.deleteAttribute(a);
        g.setIndex(null);
        g.dispose();
      } // the buffers are the kit's and stay
    for (const m of [...Object.values(this.mats), this.castLeaf, this.castBark, this.farMat]) m.dispose();
  }
}
const _pv = new THREE.Matrix4(),
  _fr = new THREE.Frustum(),
  _count = new Uint32Array(257);

// ---------------------------------------------------------------- in the app
// Never throws: a site without a bundle has no forest.
let opened = false;
function forestSite(site) {
  ctx.forest?.dispose();
  ctx.forest = null;
  ctx.forestComing = site;
  return (ctx.forestReady = (async () => {
    // What the graphics card has to prepare goes on beside the page, all of it at once; so do the trees (grow.js) and the plan.
    const { renderer, scene, camera } = ctx,
      prepare = (what) => (ctx.SHOT ? null : renderer.compileAsync(what, camera, scene).catch(() => {}));
    const href = `${HERE}sites/${encodeURIComponent(site.name)}/`,
      planned = ctx.planReady ?? growPlan(href);
    ctx.planReady = null;
    planned.catch(() => {}); // site-look.js asked for it already
    await growSprays();
    closeLeaves.prepare();
    const ground = Promise.all([prepare(scene), prepare(stand())]),
      crowns = prepare(standIn(site)),
      bundle = await (ctx.bundleReady ?? loadBundle(href));
    status('Growing the forest…');
    const later = Promise.all([getKit(), planned, bareGround(bundle)]);
    later.catch(() => {});
    // the place itself is shown as soon as it can be, then with the trees one can build on, then the forest comes to it. (On a change of site the loop is running and draws it)
    const show = async () => {
      if (opened || ctx.SHOT || ctx.site !== site) return;
      runFrameWork(0, 0);
      stage.render();
      await breath();
    };
    await ground;
    await show();
    await treesGrown();
    await show();
    if (ctx.site !== site) return null; // another site was opened meanwhile
    opened = true;
    const [K, plan, bare] = await later;
    plan.bare = bare;
    if (ctx.site !== site) return null;
    U.uAir.value = site.maps ? 1 : 0;
    updateAmbient();
    if (site.maps) plan.trees = plan.trees.filter((t) => t.kind !== 'app'); // js/world/tree-look.js grows the app's trees with their crowns
    const own = site.outer;
    U.uRock.value = own ? 1 : 0;
    const land = own ? own.land : outerLand(site.bounds, bundle.parkHeight);
    plan.trees.push(...(own ? own.trees(plan, site.bounds) : treesOutside(plan, site.bounds, land)));
    await breath();
    const f = new Forest(site, K, plan);
    f.bundle = bundle;
    await breath();
    f.edge = own ? own.edge(f, site.bounds) : createEdge(f, site.bounds, land);
    f.view = createDesignView(f);
    await Promise.all([crowns, prepare(f.group), prepare(scene)]); // the group is not in the scene yet
    if (ctx.site !== site) {
      f.dispose();
      return null;
    }
    ctx.siteGroup.add(f.group);
    ctx.forest = f;
    site.forest = f.trunks; // Move mode and the rope swings ask the site for them
    return f;
  })()
    .catch((e) => {
      console.warn('forest: ' + (e?.stack || e));
      return null;
    })
    .finally(() => {
      if (ctx.forestComing === site) ctx.forestComing = null;
    }));
}

export function initForest() {
  if (CLASSIC.value || Q.get('forest') === '0') return;
  ctx.openForest = forestSite;
  // the lists are made right before a picture is drawn, after whatever else hangs there (the look places the sun there)
  const hook = () => {
    const before = ctx.scene.onBeforeRender;
    if (before.forest) return;
    ctx.scene.onBeforeRender = Object.assign(
      function (r, scene, camera, ...a) {
        before.call(this, r, scene, camera, ...a);
        if (camera.isPerspectiveCamera) {
          U.uPixel.value =
            2 / (camera.projectionMatrix.elements[5] * (r.getRenderTarget()?.height || r.domElement.height));
          CLOSE.reach = Math.min(12, LOD.near * 0.4);
          closeLeaves.update(camera);
        }
        if (ctx.forest && camera.isPerspectiveCamera) {
          if (ctx.RENDER) ctx.forest.view.update(0);
          ctx.forest.update(camera);
        }
      },
      { forest: true },
    );
  };
  ctx.view.cloud = Q.get('cloud') === '1'; // the laser's points and the standing trees are the same thing twice; the Cloud button still brings them
  document.getElementById('bCloud')?.classList.toggle('on', ctx.view.cloud);
  hook();
  onFrame(
    'forest',
    (dt) => {
      hook();
      U.uTime.value += dt;
      updateAmbient();
      const b = ctx.mode === 'move' && ctx.mover?.cam !== 'first' && ctx.mover?.body?.pos;
      U.uBody.value.set(b ? b.x : 0, b ? b.y + 1.1 : 0, b ? b.z : 0, b ? 1 : 0);
      ctx.forest?.view?.update(dt);
      ctx.forest?.edge?.follow();
    },
    ORDER.world,
  );
}
