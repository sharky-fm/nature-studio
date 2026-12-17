// The wood of the canopy on the graphics card. Far: every piece in one light batch, made once. Near: the pieces within NEAR metres,
// made by the worker when the camera comes to them, in a fixed number of places ("slots") of a few sizes that are used again and again.
//   const w = new Wood(material, boxes, ask);   w.far(shapes)   w.got(piece, shape)   w.update(eye, sees)   w.dispose()
import * as THREE from 'three';
import { flagShadows } from '../../render/shadows.js';

// how many places there are for detailed pieces, by the corners they hold, for each quality
const SLOTS = {
    high: [
      [640, 190],
      [1500, 130],
      [2700, 36],
      [4400, 10],
    ],
    med: [
      [640, 120],
      [1500, 80],
      [2700, 22],
      [4400, 7],
    ],
    low: [
      [640, 60],
      [1500, 36],
      [2700, 10],
      [4400, 4],
    ],
  },
  REACH = { high: 21, med: 14, low: 9 },
  INDEX = 5.8,
  ASKED = 10; // index numbers for a corner; orders out at a time
const A = (a, k, norm = false) => new THREE.BufferAttribute(a, k, norm);
function geometry(s) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', A(s.position, 3));
  g.setAttribute('normal', A(s.normal, 4, true));
  g.setAttribute('uv', A(s.uv, 2));
  g.setAttribute('color', A(s.color, 4, true));
  g.setAttribute('bark', A(s.bark, 4));
  if (s.graft) g.setAttribute('graft', A(s.graft, 3));
  g.setIndex(A(s.index, 1));
  return g;
}
const NONE = (graft) =>
  geometry({
    position: new Float32Array(9),
    normal: new Int8Array(12),
    uv: new Float32Array(6),
    color: new Uint8Array(12),
    bark: new Float32Array(12),
    ...(graft && { graft: new Float32Array(9) }),
    index: new Uint32Array([0, 1, 2]),
  });
const I4 = new THREE.Matrix4();
function batch(n, v, i, material, name) {
  const b = new THREE.BatchedMesh(n, v, i, material);
  b.name = name;
  b.raycast = () => {};
  b.sortObjects = false;
  b.perObjectFrustumCulled = false;
  b.frustumCulled = false;
  b.matrixAutoUpdate = false;
  return b;
}

export class Wood {
  constructor(material, boxes, ask, tier) {
    Object.assign(this, { material, boxes, ask, n: boxes.length / 6, group: new THREE.Group(), out: new Set(), tier });
    this.group.name = 'canopy wood';
    this.state = new Uint8Array(this.n); // 1: its detailed wood stands
    this.shown = new Uint8Array(this.n);
    this.slotOf = new Int32Array(this.n).fill(-1);
    this.dist = new Float32Array(this.n);
    this.sizes = new Uint32Array(this.n); // corners of its detailed wood, once known
    this.light = null;
    this.slots();
  }
  slots() {
    const S = SLOTS[this.tier];
    let v = 0,
      m = 0;
    for (const [c, n] of S) {
      v += c * n;
      m += Math.ceil(c * INDEX) * n;
    }
    const b = (this.near = batch(
        S.reduce((a, s) => a + s[1], 0),
        v,
        m,
        this.material,
        'canopy wood, near',
      )),
      none = NONE(true);
    this.free = S.map(() => []);
    this.slot = [];
    S.forEach(([c, n], k) => {
      for (let i = 0; i < n; i++) {
        const g = b.addGeometry(none, c, Math.ceil(c * INDEX)),
          id = b.addInstance(g);
        b.setMatrixAt(id, I4);
        b.setVisibleAt(id, false);
        this.slot.push({ g, id, k, c, m: Math.ceil(c * INDEX), piece: -1 });
        this.free[k].push(this.slot.length - 1);
      }
    });
    none.dispose();
    b.renderOrder = -9;
    flagShadows(b, 'both');
    this.group.add(b);
  }
  setTier(t) {
    if (t === this.tier) return;
    this.tier = t;
    for (let i = 0; i < this.n; i++) {
      if (this.slotOf[i] >= 0 && this.shown[i]) this.light?.setVisibleAt(i, true);
      this.slotOf[i] = -1;
      this.state[i] = 0;
    }
    this.near.removeFromParent();
    this.near.dispose();
    this.slots();
    this.was = null;
  }
  far(shapes) {
    const b = (this.light = batch(
        this.n,
        shapes.reduce((a, s) => a + Math.max(3, s.n), 0),
        shapes.reduce((a, s) => a + Math.max(3, s.m), 0),
        this.material,
        'canopy wood, far',
      )),
      none = NONE(false);
    for (const s of shapes) {
      const g = s.n ? geometry(s) : none,
        id = b.addInstance(b.addGeometry(g));
      b.setMatrixAt(id, I4);
      b.setVisibleAt(id, false);
      g.dispose();
    }
    b.renderOrder = -8;
    flagShadows(b, 'receive');
    this.group.add(b);
    this.shown.fill(0);
    this.was = null;
  }
  // the detailed wood of a piece has come
  got(i, s) {
    this.out.delete(i);
    this.sizes[i] = s.n;
    if (this.slotOf[i] >= 0 || this.dist[i] > REACH[this.tier] + 4) return;
    let k = 0;
    while (
      k < this.free.length &&
      (SLOTS[this.tier][k][0] < s.n || Math.ceil(SLOTS[this.tier][k][0] * INDEX) < s.m || !this.free[k].length)
    )
      k++;
    if (k === this.free.length) return; // all taken: it stays light
    const at = this.free[k].pop(),
      S = this.slot[at],
      g = geometry(s);
    this.near.setGeometryAt(S.g, g);
    g.dispose();
    S.piece = i;
    this.slotOf[i] = at;
    this.state[i] = 1;
    this.near.setVisibleAt(S.id, true);
    if (this.light) this.light.setVisibleAt(i, false);
  }
  drop(i) {
    const at = this.slotOf[i];
    if (at < 0) return;
    const S = this.slot[at];
    S.piece = -1;
    this.near.setVisibleAt(S.id, false);
    this.free[S.k].push(at);
    this.slotOf[i] = -1;
    this.state[i] = 0;
    if (this.light && this.shown[i]) this.light.setVisibleAt(i, true);
  }
  // seen: 1 for every piece the camera sees (index.js); dist: how far each is
  update(seen, dist) {
    this.dist.set(dist);
    const R = REACH[this.tier],
      want = [];
    for (let i = 0; i < this.n; i++) {
      const d = dist[i];
      if (this.slotOf[i] >= 0) {
        if (d > R + 4) this.drop(i);
      } else if (d < R && !this.out.has(i)) want.push(i);
      if (this.light && this.shown[i] !== seen[i]) {
        this.shown[i] = seen[i];
        if (this.slotOf[i] < 0) this.light.setVisibleAt(i, !!seen[i]);
      }
    }
    if (!this.light || !want.length) return false;
    want.sort((a, b) => dist[a] - (seen[a] ? 5 : 0) - dist[b] + (seen[b] ? 5 : 0));
    for (const i of want) {
      if (this.out.size >= ASKED) break;
      if (this.sizes[i] && !this.free.some((f, k) => f.length && SLOTS[this.tier][k][0] >= this.sizes[i])) continue;
      this.out.add(i);
      this.ask(i);
    }
    return this.out.size > 0;
  }
  get waiting() {
    return this.out.size;
  }
  dispose() {
    this.group.removeFromParent();
    this.near.dispose();
    this.light?.dispose();
  }
}
