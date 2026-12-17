import * as THREE from 'three';
import { axisModel } from '../growth.js';
import { sampleAxes, addRecord } from './pose.js';
import { develop, ESTABLISHMENT, EXTENSION, clamp, smooth } from './core.js';
import { juvenile as collectBuds } from './habits.js';
import { woodGeometry } from './wood.js';
import { woodBindings } from './anchors.js';
import { dragonNursery, scheduleHeads } from './dragon-cycle.js';

// The shader reads one RGBA texel per control point. Its xyz position is in
// tree-local metres and w scales a ring relative to its mature radius. Both
// ends of an internode use exactly the same addresses in wood and foliage.
const WIDTH = 128;

function* nursery(tree, options) {
  if (tree.species === 'dragon') return dragonNursery(tree);
  // Position temporary buds before rotation, climate and bends are applied.
  // This preserves the first whorl's heading when the user pauses or edits.
  const model = axisModel(tree.meta, { ...options, seed: tree.seed, age: 1, lod: 0 });
  const parents = new Set(tree.branches.filter(b => b.kind === 'trunk' ||
    b.kind === 'branch' && b.order === 1).map(b => b.id));
  model.axes = model.axes.filter(axis => parents.has(axis.id));

  yield;
  collectBuds(model, true);
  model.lod = 1;
  const growth = develop(model, options);
  const branches = growth.branches.filter(b => b.temporary);
  const shoots = growth.shoots.filter(s => !parents.has(s.branchId));
  yield;
  return {
    species: tree.species, meta: tree.meta, seed: tree.seed, age: 1, lod: 1,
    height: tree.height, width: tree.width, bounds: tree.bounds.clone(),
    geometry: woodGeometry(branches, model), branches, shoots,
  };
}

function schedule(tree, juvenile) {
  const records = [], byId = new Map(), addresses = new WeakMap();
  const birth = [];
  let nurseryEnd = 0;
  function append(axis) {
    const { first, count, start, span, temporary } = addRecord(records, byId, axis, birth.length);
    if (temporary) nurseryEnd = Math.max(nurseryEnd, temporary.birth + temporary.lifespan);
    for (let i = 0; i <= count; i++) {
      addresses.set(axis.points[i], first + i);
      const reached = span * Math.pow(i / count, 1 / EXTENSION);
      // Temporary leaves unfold from the progressing tip. The innermost
      // buds are already present when the sapling first clears the soil.
      const bud = temporary?.trunk && temporary.dist < 0.29;
      birth.push(bud ? Math.max(0, start + 0.18 * reached - 0.018) :
        start + (temporary ? 0.53 : 1) * reached);
    }
  }
  for (const b of tree.branches) append(b);
  for (const b of juvenile.branches) append(b);
  const heads = tree.species === 'dragon' && scheduleHeads(tree, juvenile, byId, addresses, birth);
  if (heads) nurseryEnd = heads.end;
  return { records, byId, addresses, birth, nurseryEnd, heads };
}

function unbind(geometry) {
  // Release both temporary attributes through Three's normal geometry
  // cleanup hook before unlinking them. CPU-side buffers remain reusable.
  geometry.dispose();
  geometry.deleteAttribute('budAnchor');
  geometry.deleteAttribute('budPath');
}

function* construct(tree, options) {
  if (tree.age !== 1 || tree.lod !== 0) throw new Error('Playback requires the mature high-detail tree.');
  const original = { bounds: tree.bounds, height: tree.height, width: tree.width, age: tree.age };
  const juvenile = yield* nursery(tree, options);
  yield;
  const { records, byId, addresses, birth, nurseryEnd, heads } = schedule(tree, juvenile);
  for (const bend of options.bends ?? []) {
    const record = byId.get(bend.id);
    if (record && !record.axis.cut) record.bend = bend;
  }
  yield;
  // Leave the shared mature mesh untouched while preparation yields. An
  // interrupted scrub discards only private CPU buffers up to this point.
  const bindAdult = yield* woodBindings(tree, byId);
  const bindJuvenile = yield* woodBindings(juvenile, byId);
  const height = Math.ceil(birth.length / WIDTH);
  const path = new Float32Array(WIDTH * height * 4);
  const texture = new THREE.DataTexture(path, WIDTH, height, THREE.RGBAFormat, THREE.FloatType);
  texture.name = 'Growth · ' + tree.meta.name;
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  const uniforms = { tlGrowthPath: { value: texture }, tlGrowthAge: { value: 1 } };
  const exponent = ESTABLISHMENT[tree.species];
  const bounds = new THREE.Box3();
  const correction = new THREE.Box3();
  let disposed = false, lastAge = -1;
  let showNursery = false;

  function setAge(input) {
    if (disposed) return false;
    const age = clamp(input, 0.005);
    if (age === lastAge) return showNursery;
    lastAge = age;
    const dev = Math.pow(age, exponent);
    showNursery = dev < nurseryEnd;
    sampleAxes(records, path, age, dev, tree.species, options, bounds);
    if (heads) heads.update(path, dev);
    // Correct the centreline envelope for the sculpted trunk and curved
    // tangents gradually. This removes a framing step on the last frame.
    if (age === 1) {
      correction.min.subVectors(original.bounds.min, bounds.min);
      correction.max.subVectors(original.bounds.max, bounds.max);
    }
    const fit = smooth((age - 0.68) / 0.32);
    bounds.min.addScaledVector(correction.min, fit);
    bounds.max.addScaledVector(correction.max, fit);
    tree.age = age;
    tree.bounds = bounds;
    tree.height = bounds.max.y;
    tree.width = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
    uniforms.tlGrowthAge.value = dev;
    texture.needsUpdate = true;
    return showNursery;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    Object.assign(tree, original);
    unbind(tree.geometry);
    juvenile.geometry.dispose();
    texture.dispose();
  }

  setAge(1);
  bindAdult();
  bindJuvenile();
  return {
    tree, juvenile, uniforms, setAge, dispose,
    address: point => addresses.get(point),
    birth: point => birth[typeof point === 'number' ? point : addresses.get(point)],
  };
}

/** Synchronous constructor for offline checks and deterministic captures. */
export function createGrowthRig(tree, options = {}) {
  options.signal?.throwIfAborted();
  const steps = construct(tree, options);
  let step;
  do { step = steps.next(); } while (!step.done);
  return step.value;
}

/** Spread the initial bindings across browser turns without delaying playback frames. */
export async function prepareTimeline(tree, options = {}) {
  const steps = construct(tree, options);
  let start = performance.now();
  while (true) {
    options.signal?.throwIfAborted();
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - start < 4) continue;
    await new Promise(resolve => setTimeout(resolve, 0));
    start = performance.now();
  }
}
