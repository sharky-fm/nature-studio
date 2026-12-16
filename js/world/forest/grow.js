// Growing trees without making the page wait: a few workers (grow-worker.js) take the orders in turn. Where a browser has
// no module workers the page grows them itself, one per picture.
//
//   growModels()               the forest's tree models (archetypes.js buildArchetype), once for the whole visit
//   growSprays()               all the sprays (spray.js sprayModel), kept there
//   growPlan(href)             who stands where (plan.js planForest) in the site whose bundle lies at `href`
//   growGround(href, sun)      the sums of its ground maps (js/world/ground-sums.js groundSums)
//   growTreeParts(model, o)    one modelled tree as plain arrays (js/world/tree-grow.js growParts)
import { ARCHETYPES } from './archetypes.js';
import { SPRAY_KINDS, VARIANTS, keepSpray } from './spray.js';
import { work } from './grow-work.js';

const HANDS = Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency || 2) - 1));
let hands = null,
  next = 1;
const waiting = [],
  out = new Map(); // out: order number → { resolve, reject, order }

function broken() {
  // a worker that cannot start: everything is grown here
  if (hands?.length === 0 && !waiting.length && !out.size) return;
  for (const h of hands || []) h.worker.terminate();
  hands = [];
  const left = [...out.values(), ...waiting.splice(0)];
  out.clear();
  (async () => {
    for (const j of left) {
      try {
        j.resolve(await work(j.order));
      } catch (e) {
        j.reject(e);
      }
      await new Promise((r) => setTimeout(r));
    }
  })();
}
function hire() {
  // a browser without workers throws here, one without module workers tells onerror a little later
  hands = [];
  try {
    for (let i = 0; i < HANDS; i++) {
      const h = { worker: new Worker(new URL('./grow-worker.js', import.meta.url), { type: 'module' }), busy: 0 };
      hands.push(h);
      h.worker.onerror = (e) => {
        e.preventDefault?.();
        console.warn('grow: ' + (e.message || 'no worker'));
        broken();
      };
      h.worker.onmessage = ({ data }) => {
        const j = out.get(data.id);
        out.delete(data.id);
        h.busy--;
        if (data.error) j?.reject(new Error(data.error));
        else j?.resolve(data.result);
        hand();
      };
    }
  } catch (e) {
    console.warn('grow: ' + e.message);
    broken();
  }
}
// One order at a time each, so that an urgent one is never far from its turn. Once the urgent ones are out, every other worker
// takes the last kind first: a worker that stays with one kind of work gets much quicker at it.
const turn = (odd) => {
  const last = waiting.at(-1).rank,
    at = odd && waiting[0].rank > 2 ? waiting.findIndex((j) => j.rank === last) : 0;
  return waiting.splice(at, 1)[0];
};
function hand() {
  for (let more = true; more && waiting.length;) {
    more = false;
    for (const [i, h] of hands.entries())
      if (!h.busy && waiting.length) {
        const j = turn(i % 2),
          id = next++;
        out.set(id, j);
        h.busy++;
        h.worker.postMessage({ id, order: j.order });
        more = true;
      }
  }
}
// What the first picture waits for goes first: rank 0 the ground, 1 the sprays, 2 who stands where, 3 the modelled trees, 4 the models of the forest
function grow(order, rank) {
  if (!hands) hire();
  if (!hands.length) return new Promise((r) => setTimeout(r)).then(() => work(order));
  return new Promise((resolve, reject) => {
    const at = waiting.findIndex((j) => j.rank > rank);
    waiting.splice(at < 0 ? waiting.length : at, 0, { order, rank, resolve, reject });
    hand();
  });
}

let models = null,
  sprays = null;
export const growModels = () =>
  (models ??= Promise.all(ARCHETYPES.map((A, arch) => grow({ arch }, 4).then((m) => Object.assign(m, { A })))));
export const growSprays = () =>
  (sprays ??= Promise.all(
    SPRAY_KINDS.flatMap((kind) =>
      Array.from({ length: VARIANTS }, (_, v) => grow({ spray: [kind, v] }, 1).then(keepSpray)),
    ),
  ));
export const growPlan = (href) => grow({ plan: href }, 2);
export const growGround = (href, { az, el }) => grow({ ground: href, sun: { az, el } }, 0);
// what growParts reads of a model (js/th-model.js makeTreeModel), without its ties to other objects
const bare = (A) => {
  const v = (p) => ({ x: p.x, y: p.y, z: p.z });
  return {
    H: A.H,
    cb: A.cb,
    cw: A.cw,
    dbh: A.dbh,
    trunkTop: A.trunkTop,
    limbs: A.limbs.map((l) => ({
      pts: l.pts.map(v),
      rad: [...l.rad],
      basePos: v(l.basePos),
      L: l.L,
      d0: l.d0,
      fromScan: l.fromScan,
    })),
  };
};
export const growTreeParts = (model, { sun, ...o }) =>
  grow({ tree: bare(model), options: { ...o, ...(sun ? { sun: { x: sun.x, y: sun.y, z: sun.z } } : {}) } }, 3);
