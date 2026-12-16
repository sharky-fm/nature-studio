// The creek of a site, whole: what js/world/creek/plan.js needs to know of it, gathered the same way in the page and in node.
//   const plan = await creekOf({ name, park, sw, bundle, groundAt });      park, sw: Tree Finder's park.json and swing-trees.json;
//   level, forest: what js/world/creek/level.js and js/world/forest/trunks.js gave already, when somebody has it
import { siteFromData } from '../../design-core.js';
import { forestTrunks } from '../forest/trunks.js';
import { planCreek } from './plan.js';

export async function creekOf({ name, park, sw, bundle, groundAt, level = null, forest = null }) {
  if (!bundle?.creek || !bundle.info.rasters.water) return null;
  forest ??= await forestTrunks(bundle);
  const own = siteFromData(name, park, sw).trees.values();
  return planCreek({
    bundle,
    groundAt,
    level,
    trees: [
      ...forest.trunks.map((t) => ({ x: t.x, z: t.z, r: t.r })),
      ...[...own].map((t) => ({ x: t.pos.x, z: t.pos.z, r: t.kind === 'trunk' ? 0.3 : 0.6 })),
    ],
  });
}
