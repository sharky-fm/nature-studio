import * as THREE from 'three';
import { mix } from './core.js';
import { tessellation, ringAddress } from './wood.js';

// A replacement shoot is close enough to see its growing point. Give each
// cross-section an address so the tip follows the arc out of the bark.
export function bindRings(tree, records, offset) {
  const { geometry } = tree, { position } = geometry.attributes;
  const anchor = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
  const path = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
  const center = new THREE.Vector3(), sample = new THREE.Vector3();
  let first = 0;
  function write(point, index, count) {
    for (let i = 0; i < count; i++, first++) {
      anchor.setXYZ(first, point.x, point.y, point.z);
      path.setXYZ(first, index, index, 0);
    }
  }
  for (const record of records.values()) {
    const { axis, count } = record;
    const [sides, div] = tessellation(axis, 0, false, tree.species);
    const stride = sides + 1, end = count * div;
    const centers = new Float32Array((end + 1) * 3);
    for (let k = 0; k <= end; k++) {
      if (k % div === 0 && (k !== div || axis.order !== 2)) {
        center.copy(axis.points[k / div]);
      } else {
        center.set(0, 0, 0);
        for (let s = 0; s < sides; s++) center.add(sample.fromBufferAttribute(position, first + s));
        center.multiplyScalar(1 / sides);
      }
      center.toArray(centers, k * 3);
      write(center, offset + k, stride);
    }
    write(axis.points[count], offset + end, 1);
    write(axis.points[0], offset, stride);
    record.rings = { centers, offset, end, div };
    offset += end + 1;
  }
  geometry.setAttribute('budAnchor', anchor);
  geometry.setAttribute('budPath', path);
  return offset;
}

export function* woodBindings(tree, records) {
  const geometry = tree.geometry;
  const ids = geometry.attributes.branchId.array;
  const anchor = new Float32Array(ids.length * 4), path = new Float32Array(ids.length * 4);
  let first = 0, previous = 0;
  for (const axis of tree.branches) {
    const record = records.get(axis.id);
    const [sides, sub] = tessellation(axis, tree.lod, false, tree.species);
    const stride = sides + 1;
    let last = first + 1;
    while (last < ids.length && ids[last] === axis.id) last++;
    const baseCap = last - (tree.lod ? 0 : stride);
    // Ring boundaries come from the sweep generator, including its extra
    // tip rings for cut surfaces. The flat lower cap has a separate normal.
    let row = first;
    while (row < last) {
      const end = row === baseCap ? last : Math.min(row + stride, baseCap);
      const q = row === baseCap ? 0 : Math.min(record.count, ringAddress(axis, sub, (row - first) / stride));
      const j = Math.min(record.count - 1, Math.floor(q)), u = q - j;
      const a = axis.points[j], b = axis.points[j + 1];
      const x = mix(a.x, b.x, u), y = mix(a.y, b.y, u), z = mix(a.z, b.z, u);
      const from = record.first + j;
      for (let index = 4 * row; index < 4 * end; index += 4) {
        anchor[index] = x;
        anchor[index + 1] = y;
        anchor[index + 2] = z;
        path[index] = from;
        path[index + 1] = from + 1;
        path[index + 2] = u;
      }
      row = end;
    }
    first = last;
    if (first - previous > 16384) {
      previous = first;
      yield;
    }
  }
  const budAnchor = new THREE.BufferAttribute(anchor, 4);
  const budPath = new THREE.BufferAttribute(path, 4);
  return () => {
    geometry.setAttribute('budAnchor', budAnchor);
    geometry.setAttribute('budPath', budPath);
  };
}
