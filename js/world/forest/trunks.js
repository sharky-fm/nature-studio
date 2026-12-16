// The trunks of the forest as solid things: every tree the forest draws that a body can bump into, exactly where it is
// drawn and as thick as it is drawn. Plain data, usable in node and in the browser, no three.js.
//
//   const forest = await forestTrunks(bundle);            // bundle: js/world/site-bundle.js loadBundle(...)
//   forest.trunks[i]        { id, kind, x, z, y, r, H, base, lean, off }   foot, ground height, radius at 1.3 m, tree height
//   forest.at(trunk, h, o)  { x, z, r }                   the middle of the trunk and its radius h metres above its foot (o: filled and returned)
//   forest.near(x, z, reach)  → trunks whose foot is within `reach` of (x, z), from a grid (reach up to 8 m is cheap)
//   forest.push(p, bodyR)   moves p { x, y, z } out of every trunk it is in, sideways; returns the last one touched or null
//   forest.inSwing(geo, rope)   how many trunks stand in the way of a rope swing (js/design-core.js swingGeo)
//   forest.solid()          the ones Move mode stops at, as it wants them: { rec: { id }, f (the tree), x, z, base, top, hard, climb }
//
// Not in here: the trees the app models itself (Tree Finder's scanned trees and hammock trunks, ctx.site.trees), which
// have colliders of their own, and saplings and shrubs, which a body brushes through.
// In the app, js/world/forest/index.js keeps the same object for the open site: ctx.forest.trunks (after ctx.forestReady).
import { planForest, axisShift, radiusAt } from './plan.js';

export const MIN_RADIUS = 0.025; // thinner than this is a sapling: bend it aside
export const SOLID = { from: 0.08, climb: [0.125, 0.55], hold: 0.075, high: 0.75 }; // radius at 1.3 m from which a trunk stops a body (m), between which it can be climbed, and how thin and how high up (share of the tree) a climber still holds on
const CELL = 4;

export function trunkIndex(plan) {
  const trunks = plan.trees.filter((t) => t.kind !== 'young' && t.kind !== 'app' && !t.outer && t.r >= MIN_RADIUS),
    grid = new Map(),
    key = (i, j) => i * 65536 + j;
  for (const t of trunks) {
    const k = key(Math.floor(t.x / CELL) + 30000, Math.floor(t.z / CELL) + 30000);
    (grid.get(k) || grid.set(k, []).get(k)).push(t);
  }
  const at = (t, h, o = {}) => {
    const s = axisShift(t, h);
    o.x = t.x + s[0];
    o.z = t.z + s[1];
    o.r = radiusAt(t, h);
    return o;
  };
  const near = (x, z, reach = 2) => {
    const out = [],
      i0 = Math.floor((x - reach) / CELL) + 30000,
      i1 = Math.floor((x + reach) / CELL) + 30000,
      j0 = Math.floor((z - reach) / CELL) + 30000,
      j1 = Math.floor((z + reach) / CELL) + 30000;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        for (const t of grid.get(key(i, j)) || []) if ((t.x - x) ** 2 + (t.z - z) ** 2 <= reach * reach) out.push(t);
    return out;
  };
  const push = (p, bodyR) => {
    let hit = null;
    for (const t of near(p.x, p.z, 8)) {
      // a tall tree may lean a few metres
      const h = p.y + 1 - t.y;
      if (h < -0.5 || h > t.H * 0.8) continue;
      const a = at(t, Math.max(0, h)),
        dx = p.x - a.x,
        dz = p.z - a.z,
        d = Math.hypot(dx, dz),
        want = a.r + bodyR;
      if (d >= want) continue;
      if (d < 1e-4) p.x = a.x + want;
      else {
        p.x = a.x + (dx / d) * want;
        p.z = a.z + (dz / d) * want;
      }
      hit = t;
    }
    return hit;
  };
  let bodies = null;
  const solid = () =>
    (bodies ??= trunks
      .filter((t) => t.r >= SOLID.from)
      .map((t) => {
        let top = t.H * SOLID.high;
        while (top > 3 && radiusAt(t, top) < SOLID.hold) top -= 0.5; // as far up as it can be held
        return {
          rec: { id: 'f' + t.id },
          f: t,
          x: t.x,
          z: t.z,
          base: t.y,
          top,
          hard: t.H * 0.8,
          climb: t.r >= SOLID.climb[0] && t.r <= SOLID.climb[1],
        };
      }));
  const inSwing = (geo, rope) => {
    const hit = new Set(),
      a = {};
    for (const t of near(geo.O.x, geo.O.z, rope + 3))
      for (let d = -60; d <= 60 && t.r >= SOLID.from && !hit.has(t); d += 5)
        for (let l = rope - 0.5; l <= rope + 1.6; l += 0.7) {
          const s = Math.sin((d * Math.PI) / 180) * l,
            y = geo.ya - Math.cos((d * Math.PI) / 180) * l - t.y;
          if (y < 0 || y > t.H * 0.8) continue;
          at(t, y, a);
          if (Math.hypot(geo.O.x + geo.s.x * s - a.x, geo.O.z + geo.s.z * s - a.z) < a.r + 0.45) {
            hit.add(t);
            break;
          }
        }
    return hit.size;
  };
  return { trunks, at, near, push, solid, inSwing };
}
export async function forestTrunks(bundle) {
  return trunkIndex(await planForest(bundle));
}
