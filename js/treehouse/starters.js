// Starting designs (2026-12-17): a whole treehouse placed in one tap, then changed piece by piece like anything placed by hand.
// The rules only: plain data out, no page; tools/ns.mjs and the tests can make them too.
//
//   const r = starter(site, design, 'classic', treeId, { newId })   → { components: [...] } or { error }
//   kinds: STARTERS (classic: a cabin on one tree with a ladder; village: three trees, a platform on each, bridges between,
//   a spiral stair, a rope ladder and a slide; nest: a small platform high up with a spiral stair and a fire pole)
//
// Heights, sizes and edges come from the design logic (js/design-core.js autoParams and wayPlace), so a starting design fits the
// tree it is put on as well as the pieces would one by one. It does not check what is already there; the score does.
import * as DC from '../design-core.js';
import { normalizeParams } from '../scene-format.js';

export const STARTERS = {
  classic: { title: 'Classic one-tree house: a cabin with a deck round it and a ladder', short: 'Classic' },
  village: { title: 'Village: three trees, a platform on each, bridges between, stairs, a slide', short: 'Village' },
  nest: { title: "Crow's nest: a small platform high up, a spiral stair and a fire pole", short: "Crow's nest" },
};
const NEST = { w: 2.2, share: 0.62, low: 6, high: 12 }; // m; the crow's nest stands at this share of the tree's height, between low and high
const REACH = [3.5, 18]; // m: how far the village's trees stand from each other

// the partners of a tree for the village: the nearest one in reach, then the one nearest to both
function neighbours(site, id) {
  const a = site.trees.get(id),
    near = [...site.trees.values()]
      .filter((r) => r.id !== id && r.kind === 'scan')
      .map((r) => ({ r, d: Math.hypot(r.lx - a.lx, r.ly - a.ly) }))
      .filter((x) => x.d >= REACH[0] && x.d <= REACH[1])
      .sort((p, q) => p.d - q.d);
  if (near.length < 2) return null;
  const b = near[0].r,
    c = near
      .slice(1)
      .map((x) => ({ r: x.r, d: x.d + Math.hypot(x.r.lx - b.lx, x.r.ly - b.ly) }))
      .filter((x) => Math.hypot(x.r.lx - b.lx, x.r.ly - b.ly) >= REACH[0])
      .sort((p, q) => p.d - q.d)[0]?.r;
  return c ? [b.id, c.id] : null;
}

export function starter(site, design, kind, id, { newId }) {
  if (!STARTERS[kind]) return { error: `no starting design "${kind}"` };
  if (!site.trees.get(id)) return { error: 'that tree is not on this site' };
  const made = [],
    work = { ...design, components: [...design.components] },
    add = (type, trees, params, more = {}) => {
      const c = {
        id: newId(work),
        type,
        trees,
        params: normalizeParams(type, params),
        label: '',
        source: 'user',
        ...more,
      };
      made.push(c);
      work.components.push(c);
      return c;
    },
    auto = (type, trees) => DC.autoParams(site, work, type, trees),
    way = (type, host, params = {}) => {
      const at = DC.wayPlace(site, work, type, host.trees, { on: host.id });
      return add(
        type,
        [host.trees[0]],
        { ...at.params, ...params, edge: params.edge || at.params.edge },
        { on: host.id },
      );
    };
  if (kind === 'classic') {
    const cabin = add('cabin', [id], { ...auto('cabin', [id]), w: 4, l: 4, rotDeg: 0 });
    way('ladder', cabin, { style: 'wood' });
  } else if (kind === 'nest') {
    const r = site.trees.get(id),
      y = Math.round(Math.min(NEST.high, Math.max(NEST.low, (r.H || 16) * NEST.share)) * 10) / 10,
      p = auto('platform', [id]),
      deck = add('platform', [id], { ...p, y, w: NEST.w, l: NEST.w, rail: 'boards' });
    if (DC.evalComp(site, work, deck).o.nofit)
      deck.params = normalizeParams('platform', {
        ...p,
        mount: p.mount === 'hung' ? 'tabs' : 'hung',
        y,
        w: NEST.w,
        l: NEST.w,
        rail: 'boards',
      });
    way('stair', deck, { style: 'spiral' });
    way('pole', deck);
  } else {
    const two = neighbours(site, id);
    if (!two) return { error: `a village needs two more trees ${REACH[0]} to ${REACH[1]} m from this one` };
    const ids = [id, ...two],
      y = auto('platform', [id]).y,
      foot = (t) => site.trees.get(t).pos.y, // each height is over the tree's own foot: the floors are level with each other
      decks = ids.map((t) =>
        add('platform', [t], {
          ...auto('platform', [t]),
          y: +(y + foot(id) - foot(t)).toFixed(2),
          w: 3,
          l: 3,
          rail: 'rope',
        }),
      );
    add('bridge', [ids[0], ids[1]], { y, sagPct: 3 });
    add('bridge', [ids[1], ids[2]], { y: decks[1].params.y, sagPct: 3 });
    way('stair', decks[0], { style: 'spiral' });
    way('slide', decks[1]);
    way('ladder', decks[2], { style: 'rope' });
  }
  return { components: made };
}
