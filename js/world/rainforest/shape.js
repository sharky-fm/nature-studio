// The wood of one piece of the canopy (chunks.js) as arrays, near or far. The same tubes, collars and buttresses as the small groves have
// (js/world/grove-shape.js). No three.js: js/world/rainforest/wood-worker.js calls it.
//   shapeOf(plan, chunk, near, groundAt) → { p, q, u, c, b, g, i, n, m }  positions, normals, uv, colour, bark, graft, index; n points, m index numbers
import { Buf, LAYER, buttress, plateOf, tube } from '../grove-shape.js';
import { rng } from '../grove-plan.js';

const skins = new Map(); // what limbs grow out of, as drawn: needed once per parent
const LIANA = { kind: 'tree', species: 'beech', hue: 0.2 };
export function shapeOf(plan, c, near, groundAt) {
  const B = new Buf(near ? 1400 : 500, near),
    t = c.tree,
    L = plan.limbs;
  if (skins.size > 900) skins.clear();
  for (const l of c.limbs) {
    const loose = l.kind === 'liana' || l.kind === 'fig' || l.kind === 'vine';
    if (!near && l.kind === 'liana' && l.id % 2) continue; // thinner than a pixel from there
    const parent = !loose && l.parent !== null ? L[l.parent] : null;
    const as = l.kind === 'fig' ? { ...l, kind: 'limb', storey: 2 } : l.kind === 'liana' ? { ...l, kind: 'vine' } : l;
    tube(B, as, { near, tree: l.kind === 'liana' ? LIANA : t, parent, skins: near ? skins : null });
  }
  if (c.trunk) {
    if (t.kind === 'fallen') for (const l of plateOf(t, rng(plan.seed * 31 + t.x * 100))) tube(B, l, { near, tree: t });
    for (const r of plan.roots) if (r.tree === t.id) buttress(B, r, t, groundAt, near);
  }
  return B;
}
export const isVine = (l) => l.kind === 'liana' || l.kind === 'vine';
export { LAYER };
