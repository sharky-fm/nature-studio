// The canopy in pieces that are drawn or left out as a whole: a trunk with its vines and buttresses, a main limb with all that grows on
// it, a handful of crown limbs, a few thin lianas. No three.js.   chunksOf(plan, groundAt) → [{ tree, limbs, box: [x0, y0, z0, x1, y1, z1], trunk, ground: [[x, z], ...] plants }]
import { rng } from '../grove-plan.js';

export function chunksOf(plan, groundAt) {
  const L = plan.limbs,
    T = new Map(plan.trees.map((t) => [t.id, t])),
    at = new Map();
  const put = (k, t, l, trunk = false) => {
    let c = at.get(k);
    if (!c) at.set(k, (c = { tree: t, limbs: [], trunk: false, box: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] }));
    c.limbs.push(l);
    if (trunk) c.trunk = true;
  };
  for (const l of L) {
    const t = T.get(l.tree);
    let q = l;
    while (q.kind === 'limb' && q.parent !== null && L[q.parent] !== t.trunk) q = L[q.parent];
    if (q === t.trunk) put(t.id + '.trunk', t, l, true);
    else if (l.kind === 'vine') put(t.id + '.vine' + Math.floor(l.id / 3), t, l);
    else put(t.id + (q.storey === 9 ? `.crown${Math.floor(q.id / 4)}` : '.' + q.id), t, l);
  }
  plan.extra.forEach((l, i) => put(l.tree + '.' + l.kind + Math.floor(i / 6), T.get(l.tree), l));
  // the forest floor between the trees: plants in squares of 9 m
  const R = rng(plan.seed * 13 + 3),
    e = plan.radius + 8;
  for (let x = -e; x < e; x += 9)
    for (let z = -e; z < e; z += 9) {
      const list = [];
      for (let k = 0; k < 9; k++) {
        const X = plan.at.x + x + R() * 9,
          Z = plan.at.z + z + R() * 9;
        if (
          Math.hypot(X - plan.at.x, Z - plan.at.z) < e &&
          plan.trees.every((t) => Math.hypot(t.x - X, t.z - Z) > t.r + 0.9)
        )
          list.push([X, Z]);
      }
      if (list.length)
        at.set(`floor${x}.${z}`, {
          tree: plan.trees[0],
          limbs: [],
          ground: list,
          trunk: false,
          box: [plan.at.x + x - 1, 0, plan.at.z + z - 1, plan.at.x + x + 10, 1, plan.at.z + z + 10],
        });
    }
  const out = [...at.values()];
  for (const c of out) {
    const b = c.box;
    if (c.ground) {
      const g = c.ground.map(([x, z]) => groundAt(x, z));
      b[1] = Math.min(...g);
      b[4] = Math.max(...g) + 2.5;
    }
    for (const l of c.limbs)
      for (let i = 0; i < l.pts.length; i += 4)
        for (let k = 0; k < 3; k++) {
          b[k] = Math.min(b[k], l.pts[i + k] - l.pts[i + 3]);
          b[k + 3] = Math.max(b[k + 3], l.pts[i + k] + l.pts[i + 3]);
        }
    if (c.trunk)
      for (const r of plan.roots)
        if (r.tree === c.tree.id) {
          const e = c.tree.r * 0.5 + r.length;
          for (const k of [0, 2]) {
            const m = k ? c.tree.z : c.tree.x;
            b[k] = Math.min(b[k], m - e);
            b[k + 3] = Math.max(b[k + 3], m + e);
          }
        }
  }
  return out;
}
