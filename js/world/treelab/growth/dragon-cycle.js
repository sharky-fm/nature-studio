import { hash, smooth } from './core.js';
import { woodGeometry } from './wood.js';

// The active rosette travels with the elongating stem. Its attachment points
// need separate animation addresses from the two fully developed wood rings.
export function dragonTips(branches, shoots, tree) {
  for (const shoot of shoots) {
    shoot.a = shoot.a.clone();
    shoot.b = shoot.b.clone();
  }
  // Some high forks have yet to open when playback pauses near maturity.
  if (tree.age < .9 || tree.age === 1 || tree.lod === 2) return;
  for (const axis of branches) {
    if (!axis.leaves && !axis.childCount && axis.kind === 'branch') {
      shoots.push(rosette(axis, tree.seed));
    }
  }
}

function rosette(axis, seed) {
  const { id, points } = axis;
  const a = points.at(-2).clone(), b = points.at(-1).clone();
  const phase = hash(id ^ hash(seed + 715)) / 4294967296;
  return { a, b, radius: Math.min(.045, axis.radii.at(-1)), vigor: .87 + .126 * phase, phase, branchId: id };
}

export function dragonNursery(tree) {
  const shoots = [];
  // Count real flowering forks. The mesh's coarser order field groups
  // several generations into one tessellation budget.
  const tiers = new Map();
  for (const axis of tree.branches) {
    if (axis.kind === 'trunk' || axis.kind === 'branch' && !axis.leaves) {
      const shoot = rosette(axis, tree.seed);
      shoot.tier = (tiers.get(axis.parentId) ?? -1) + 1;
      tiers.set(axis.id, shoot.tier);
      shoots.push(shoot);
    }
  }
  // These temporary sites follow actual growing stems. They have no extra
  // branch geometry and do not become part of the exported mature model.
  const { meta } = tree;
  return {
    ...tree, branches: [], shoots, lod: 1, bounds: tree.bounds.clone(),
    geometry: woodGeometry([], { meta, lod: 1 }),
  };
}

// Each terminal shoot carries one tuft until the next flowering flush.
// A newly formed pair retains the old tuft briefly while both blades open.
export function scheduleHeads(tree, nursery, records, addresses, birth) {
  const heads = [], split = new Map();
  for (const record of records.values()) {
    if (record.axis.kind !== 'branch') continue;
    const id = record.axis.parentId;
    split.set(id, Math.min(record.start, split.get(id) ?? 1));
  }
  let end = 0;
  function assign(shoot, temporary) {
    const record = records.get(shoot.branchId);
    const first = birth.length;
    const sprout = record.parent ? record.start : -.019;
    const overlap = shoot.tier < 4 ? .057 : .048;
    const drop = temporary ? Math.min(.998, (split.get(shoot.branchId) ?? record.start + record.span) + overlap) : 2;
    if (temporary) end = Math.max(end, drop);
    addresses.set(shoot.a, first);
    addresses.set(shoot.b, first + 1);
    birth.push(sprout, sprout);
    heads.push({ first, record, drop, temporary });
  }
  for (const head of tree.shoots) assign(head, false);
  for (const head of nursery.shoots) assign(head, true);
  function update(path, dev) {
    for (const { first, record, drop, temporary } of heads) {
      const tip = Math.ceil(record.extent);
      const x = (record.first + tip) * 4;
      // Leaf bases occupy the last internode. Slide their lower reference
      // continuously one interval behind the apex as each new ring rises.
      const stem = Math.max(0, record.extent - 1);
      const previous = (record.first + Math.floor(stem)) * 4;
      const t = stem - Math.floor(stem);
      const slot = first * 4;
      // A rootless seedling starts with a single crown close to the ground.
      // The last moving ring always follows the exact tip, even when the
      // last mature internode has not begun to elongate.
      const born = smooth((dev - record.start) * (record.parent ? 54 : 98));
      const alive = temporary ? .091 * smooth((drop - dev) / .038) : 1;
      const width = born * alive;
      path[slot] = path[previous] + t * (path[previous + 4] - path[previous]);
      path[slot + 1] = path[previous + 1] + t * (path[previous + 5] - path[previous + 1]);
      path[slot + 2] = path[previous + 2] + t * (path[previous + 6] - path[previous + 2]);
      path[slot + 3] = width;
      path[slot + 4] = path[x];
      path[slot + 5] = path[x + 1];
      path[slot + 6] = path[x + 2];
      path[slot + 7] = width;
    }
  }
  return { end, update };
}
