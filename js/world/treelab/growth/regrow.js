import * as THREE from 'three';
import { clamp, mix, smooth } from './core.js';
import { woodGeometry } from './wood.js';
import { bindRings } from './anchors.js';
import { regrowthCandidates, renewal, sproutPose, sproutWidth } from './renewal.js';
import { woundMotion } from './callus.js';

export { regrowthCandidates } from './renewal.js';

// Keep the unopened rings together at the growing tip. Taper the last
// visible interval until the final bud has pushed out to its full length.
function ringPose(record, time, extent, data) {
  const { axis, first, rings:{ centers, offset, end, div } } = record;
  const frame = extent * div;
  const j = Math.floor(frame), u = frame-j, a = 3*j, b = Math.min(j+1,end)*3;
  const x = extent ? mix(centers[a],centers[b],u) : data[first*4];
  const y = extent ? mix(centers[a+1],centers[b+1],u) : data[first*4+1];
  const z = extent ? mix(centers[a+2],centers[b+2],u) : data[first*4+2];
  const girth = .53 + .47*smooth((time - axis.opening)/(1-axis.opening));
  const finish = axis.opening + axis.span;
  const tip = smooth((time-finish) / Math.min(.045,1-finish));
  const taper = Math.max(1, .5 * div);
  const growth = frame + tip * (taper - 1);
  for (let k = 0, i = 4*offset; k <= end; k++, i += 4) {
    data[i] = k < frame ? centers[3*k] : x;
    data[i+1] = k < frame ? centers[3*k+1] : y;
    data[i+2] = k < frame ? centers[3*k+2] : z;
    data[i+3] = girth * (k === end ? tip : smooth((growth - k) / taper));
  }
}

// Called by the ordinary geometry path for a paused, saved or exportable
// specimen. The principal model and its shoot ordering are preserved.
export function appendRegrowth(model, branches, shoots, options) {
  const { meta, seed, age, lod } = model;
  const tree = { species:meta.id, seed, age, lod, branches };
  const added = renewal(tree,options.regrowth);
  for (const cut of added.cuts) cut.stump.healed = cut.t;
  branches.push(...added.branches);
  shoots.push(...added.shoots);
  return geometry => {
    if (!added.cuts.length) return;
    // Keep the host's leaf distribution, wind field and inspection locus
    // stable if a new leader happens to reach beyond the original crown.
    const { branchId, position } = geometry.attributes;
    const end = added.branches.length ? branchId.array.indexOf(added.branches[0].id) : position.count;
    const host = new THREE.BufferAttribute(position.array.subarray(0,end*3),3);
    const { min, max } = new THREE.Box3().setFromBufferAttribute(host);
    geometry.userData.crownSize = { height:max.y, width:Math.max(max.x-min.x,max.z-min.z) };
    tree.geometry = geometry;
    woundMotion(tree,added.cuts)?.(1);
    geometry.computeBoundingBox();
  };
}

// The extra surface contains only the shoots. Their bindings use the same
// 128-wide pose texture as a full-tree time lapse. The cut faces stay in the
// original wood mesh and only those small vertex ranges are updated.
export function createRegrowthRig(parent, ids = regrowthCandidates(parent)) {
  if (parent.lod !== 0 || !ids?.length) return null;
  const { cuts, branches, shoots } = renewal(parent,ids.map(id => ({ id, t:1 })));
  if (!branches.length) return null;
  const { species, seed, meta, age, height, width } = parent;
  const tree = { species, seed, meta, age, height, width, branches, shoots, lod:0, bounds:parent.bounds.clone() };
  if (parent.ancient) tree.ancient = true;
  tree.geometry = woodGeometry(branches,tree);
  const host = parent.geometry.userData.crownSize;
  if (host) tree.geometry.userData.crownSize = { ...host };
  const records = new Map(), addresses = new WeakMap(), births = [];
  for (const axis of branches) {
    const first = births.length, count = axis.points.length - 1;
    records.set(axis.id,{ axis,first,count });
    for (let i = 0; i <= count; i++) {
      addresses.set(axis.points[i],first+i);
      births.push(axis.opening + axis.span * i / count + .008);
    }
  }
  const rows = Math.ceil(bindRings(tree, records, births.length)/128);
  const data = new Float32Array(rows*128*4);
  const texture = new THREE.DataTexture(data,128,rows,THREE.RGBAFormat,THREE.FloatType);
  texture.name = 'Maple renewal';
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  const uniforms = { tlGrowthPath:{ value:texture }, tlGrowthAge:{ value:0 } };
  const wound = woundMotion(parent,cuts);
  let disposed = false, last = -1;
  function setAge(progress) {
    const t = clamp(progress);
    if (disposed || t === last) return;
    for (const record of records.values()) {
      const { axis, first, count } = record;
      const extent = sproutPose(axis,t);
      const { points } = axis;
      const source = records.get(axis.parentId);
      const address = source ? 4*(source.first+axis.at) : 0;
      for (let j = 0, offset = 4*first; j <= count; j++, offset += 4) {
        if (extent === 0 && source) {
          // A dormant lateral follows its parent even before it is visible.
          data[offset] = data[address];
          data[offset+1] = data[address+1];
          data[offset+2] = data[address+2];
          data[offset+3] = 0;
          continue;
        }
        const node = Math.min(j,extent), k = Math.floor(node), u = node-k;
        const a = points[k], b = u === 0 ? a : points[k+1];
        data[offset] = mix(a.x,b.x,u);
        data[offset+1] = mix(a.y,b.y,u);
        data[offset+2] = mix(a.z,b.z,u);
        data[offset+3] = sproutWidth(axis,t,j,extent);
      }
      ringPose(record, t, extent, data);
    }
    if (t || last > 0) wound(t,true);
    uniforms.tlGrowthAge.value = t;
    texture.needsUpdate = true;
    last = t;
  }
  function dispose() {
    if (disposed) return;
    if (last > 0) wound(0,true);
    texture.dispose();
    tree.geometry.dispose();
    disposed = true;
  }
  setAge(0);
  return {
    tree, uniforms, setAge, dispose, ids:cuts.map(c => c.stump.id),
    address:p => addresses.get(p),
    birth:p => births[typeof p === 'number' ? p : addresses.get(p)],
  };
}
