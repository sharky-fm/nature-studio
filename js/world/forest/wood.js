// The wood of the forest's own trees for a body that runs on it (the squirrel: js/move/squirrel-stage.js, built into his Bark by
// js/world/close-tree/build.js): the very skeleton each tree is drawn from (archetypes.js grows it again from the same seed), put where
// the tree stands just as the shader puts it (shader.js placeTree: height mapped to the tree's crown base and height, crown width,
// trunk thickness, its turn and lean; not the wind). Only the trunk and the limbs thick enough to run on. Plain data, runs in node.
//
//   forestWood(trees, { thick })   → [{ pts: [x, y, z, r, ...], parent, s0, kind, bole, tree }] for all of them, in one list:
//                                    parent = index in that list (-1 for a trunk), s0 = metres along the parent where it leaves it
//   treeWood(t, { thick })        the same for one tree record of the forest's plan (plan.js: x y z H base D r yaw arch lean off)
//   THICK                         m: limbs thinner than this at their foot are left out (he brushes past what is drawn thinner)
import { ARCHETYPES, grow, chains } from './archetypes.js';
import { axisShift } from './plan.js';

export const THICK = 0.018;
const lines = new Map(); // archetype → its chains, each with the chain it leaves and where on it
function linesOf(a) {
  if (lines.has(a)) return lines.get(a);
  const { nodes, trunks } = grow(ARCHETYPES[a]),
    C = chains(nodes, trunks),
    owner = new Int32Array(nodes.length).fill(-1),
    place = new Int32Array(nodes.length);
  C.forEach((ids, i) => {
    const from = i < trunks.length ? 0 : 1; // a limb's first id is the node it leaves, on its parent
    for (let k = from; k < ids.length; k++)
      if (owner[ids[k]] < 0) {
        owner[ids[k]] = i;
        place[ids[k]] = k;
      }
  });
  const out = C.map((ids, i) => {
    const trunk = i < trunks.length;
    return {
      ids: trunk ? ids : ids.slice(1),
      parent: trunk ? -1 : owner[ids[0]],
      at: trunk ? 0 : place[ids[0]], // index of the node it leaves, in the parent's ids
      trunk,
    };
  });
  // the parent's ids for a limb are those of its chain (a trunk: all of them; a limb: without the node it leaves)
  for (const l of out) if (l.parent >= 0 && !out[l.parent].trunk) l.at -= 1;
  const v = { nodes, list: out };
  lines.set(a, v);
  return v;
}

export function treeWood(t, { thick = THICK } = {}) {
  const A = ARCHETYPES[t.arch];
  if (!A) return [];
  const { nodes, list } = linesOf(t.arch),
    H0 = A.H,
    yb0 = A.base * A.H,
    yb = t.base,
    ws = t.D / A.D,
    rk = t.r / (A.dbh / 2),
    cs = Math.cos(t.yaw),
    sn = Math.sin(t.yaw);
  const put = (n, out, o) => {
    const y = n.y < yb0 ? (n.y * yb) / yb0 : yb + ((n.y - yb0) * (t.H - yb)) / (H0 - yb0),
      x = n.x * ws,
      z = n.z * ws,
      s = axisShift(t, y);
    out[o] = t.x + x * cs + z * sn + s[0];
    out[o + 1] = t.y + y;
    out[o + 2] = t.z + z * cs - x * sn + s[1];
    out[o + 3] = n.r * rk;
  };
  const kept = new Int32Array(list.length).fill(-1),
    out = [];
  list.forEach((l, i) => {
    if (l.ids.length < 2) return;
    const p = l.parent >= 0 ? kept[l.parent] : -1;
    if (l.parent >= 0 && p < 0) return; // what grows on a left-out limb is left out
    if (nodes[l.ids[0]].r * rk < (l.trunk ? thick * 0.5 : thick)) return;
    const pts = new Array(l.ids.length * 4);
    l.ids.forEach((id, k) => put(nodes[id], pts, k * 4));
    // where it leaves its parent: metres along the parent's line to that node
    let s0 = 0;
    if (p >= 0) {
      const P = out[p].pts,
        k = Math.min(l.at, P.length / 4 - 1);
      for (let j = 1; j <= k; j++)
        s0 += Math.hypot(P[j * 4] - P[j * 4 - 4], P[j * 4 + 1] - P[j * 4 - 3], P[j * 4 + 2] - P[j * 4 - 2]);
    }
    kept[i] = out.length;
    out.push({ pts, parent: p, s0, kind: l.trunk ? 'trunk' : 'limb', bole: l.trunk, tree: t.id, part: undefined });
  });
  return out;
}

export function forestWood(trees, o = {}) {
  const all = [];
  for (const t of trees) {
    const w = treeWood(t, o),
      at = all.length;
    for (const l of w) {
      if (l.parent >= 0) l.parent += at;
      all.push(l);
    }
  }
  return all;
}
