// Draws the cards of dress.js: three kinds, two draw calls each (their outline into the depth first, then their light). Which pieces of
// the canopy are seen changes as the camera moves; then the cards of those pieces are copied, nearest first, into the buffer that is drawn.
import * as THREE from 'three';
import { flagShadows } from '../../render/shadows.js';

const PARTS = [
  ['f', 'cAt', 4, false],
  ['q', 'cTurn', 4, true],
  ['kind', 'cKind', 4, false],
  ['leaf', 'leaf', 4, true],
  ['up', 'cUp', 4, true],
];
// a card that can bend: rows along it, two corners each (three for the long ones, so that they fold along their middle)
function shape(rows, across = 1) {
  const p = [],
    idx = [],
    w = across + 1;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= across; c++) p.push(c / across - 0.5, r / rows, 0);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < across; c++) {
      const a = r * w + c;
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  return [new Float32Array(p), idx];
}

export class CardField {
  // shade: { none, cast }: not drawn, only its shadow is
  constructor(data, { rows, across, most, materials, name, order, shade = null }) {
    if (shade) materials = [shade.none];
    this.data = data;
    this.most = Math.min(most, data.n);
    const g = (this.geo = new THREE.InstancedBufferGeometry()),
      [p, idx] = shape(rows, across);
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.length).fill(0.577), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((p.length / 3) * 2), 2));
    g.setIndex(idx);
    this.parts = PARTS.map(([k, attr, size, norm]) => {
      const a = new THREE.InstancedBufferAttribute(new data[k].constructor(this.most * size), size, norm);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(attr, a);
      return [data[k], a, size];
    });
    g.instanceCount = 0;
    this.meshes = materials.map((m, i) => {
      const o = new THREE.Mesh(g, m);
      o.name = name + (i ? '' : ', outline');
      o.frustumCulled = false;
      o.matrixAutoUpdate = false;
      o.raycast = () => {};
      o.renderOrder = order + i * 2;
      flagShadows(o, shade ? 'cast' : i ? 'receive' : 'none');
      if (shade) o.customDepthMaterial = shade.cast;
      return o;
    });
  }
  // list: the pieces to draw, nearest first
  show(list, count = list.length) {
    const { from } = this.data;
    let n = 0;
    for (let j = 0; j < count; j++) {
      const i = list[j],
        a = from[i],
        m = Math.min(from[i + 1] - a, this.most - n);
      if (m <= 0) continue;
      for (const [src, at, k] of this.parts) at.array.set(src.subarray(a * k, (a + m) * k), n * k);
      n += m;
      if (n === this.most) break;
    }
    this.geo.instanceCount = n;
    for (const [, at, k] of this.parts) {
      at.clearUpdateRanges();
      at.addUpdateRange(0, n * k);
      at.needsUpdate = true;
    }
    for (const o of this.meshes) o.visible = n > 0;
  }
  dispose() {
    this.geo.dispose();
  }
}
