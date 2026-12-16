// One order of js/world/forest/grow.js, carried out: in a worker, or on the page where there are none.
import { ARCHETYPES, buildArchetype } from './archetypes.js';
import { planForest } from './plan.js';
import { sprayModel } from './spray.js';
import { loadBundle } from '../site-bundle.js';
import { growParts } from '../tree-grow.js';
import { groundSums } from '../ground-sums.js';

export async function work({ arch, spray, tree, options, plan, ground, sun }) {
  if (tree) return growParts(tree, options);
  if (spray) return sprayModel(...spray);
  if (ground) return groundSums(await loadBundle(ground), sun);
  if (plan) return planForest(await loadBundle(plan));
  const { A, ...model } = buildArchetype(ARCHETYPES[arch]);
  return model; // A holds functions, which cannot be sent; grow.js puts it back
}
