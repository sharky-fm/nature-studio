// Trees that hold up from a squirrel's eye (swarm/gibbon/CLOSE-TREES.md). README.md in this folder says how it all hangs together.
//
//   const T = await openCloseTree({ seed, kind: 'oak' | 'beech' | 'tulip', height, at, groundAt, forest })      grown in a worker, drawn, and to be asked:
//     (forest: trees of the forest's plan whose trunks and thick limbs go into T.bark after the tree's own; T.wood is that list: js/world/forest/wood.js)
//     T.tree     the plain data: limbs (for js/move/limbs.js), twigs, leaves, anchors ...
//     T.bark     Bark: project, walk, ray, near (bark.js)
//     T.group    to put into the scene;  T.focus(p, reach) where he is;  T.push(i, p, r, strength) what moves through the leaves;  T.update(camera, dt) before every picture;  T.dispose()
//   const D = await dressLimbs(limbs, { seed, kind })      the same for limbs that somebody else grew (js/world/grove.js); thin wood is added to them; coarse (the default here): seen from some metres, not from 25 cm
//   growCloseTree, Bark, buildCloseTree: the parts of it, also for node
import { drawCloseTree, tierOf } from './draw.js';
import { Bark } from './bark.js';
import { buildCloseTree } from './build.js';
export { growCloseTree } from './grow.js';
export { Bark, buildCloseTree, drawCloseTree, tierOf };

function inWorker(o) {
  return new Promise((ok, no) => {
    let w;
    const here = () => {
      try {
        ok(buildCloseTree(o));
      } catch (e) {
        no(e);
      }
    };
    try {
      w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    } catch {
      here();
      return;
    }
    w.onmessage = ({ data }) => {
      w.terminate();
      if (data.error) no(new Error(data.error));
      else ok(data.R);
    };
    w.onerror = (e) => {
      e.preventDefault?.();
      w.terminate();
      here();
    };
    w.postMessage(o);
  });
}
async function open(o, opt) {
  const R = await inWorker(o),
    bark = new Bark(R.wood ? R.tree.limbs.concat(R.wood) : R.tree.limbs, { made: R.bark }),
    D = await drawCloseTree(R, opt);
  return Object.assign(D, { tree: R.tree, bark, wood: R.wood || null, ms: R.ms });
}

export function openCloseTree({
  seed = 7,
  kind = 'oak',
  height = 0,
  at = { x: 0, y: 0, z: 0 },
  groundAt = null,
  sun = null,
  coarse = false,
  forest = null,
  ...opt
} = {}) {
  let ground = null;
  if (groundAt) {
    const n = 49,
      size = 0.25;
    ground = { n, size, x: at.x - 6, z: at.z - 6, y: new Float32Array(n * n) };
    for (let k = 0; k < n; k++)
      for (let i = 0; i < n; i++) ground.y[k * n + i] = groundAt(ground.x + i * size, ground.z + k * size);
  }
  return open(
    { seed, kind, height, at: { x: at.x, y: at.y, z: at.z }, ground, sun, coarse, forest },
    { groundY: at.y, ...opt },
  );
}
export function dressLimbs(limbs, { seed = 1, kind = 'oak', sun = null, coarse = true, ...opt } = {}) {
  return open(
    {
      seed,
      kind,
      sun,
      coarse,
      limbs: limbs.map((l) => ({
        id: l.id,
        kind: l.kind,
        order: l.order,
        tree: l.tree,
        parent: l.parent,
        s0: l.s0,
        part: l.part,
        pts: Array.from(l.pts),
      })),
    },
    { leaves: 0.6, ...opt },
  );
}
