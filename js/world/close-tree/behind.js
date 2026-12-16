// The forest behind, while the lens is at a squirrel's height: softer and cheaper. More haze with distance stands in for the depth of field of a small lens, and the
// trees behind it change to their simpler shapes sooner.     soften(true) ... soften(false)
import { S } from '../../render/look.js';
import { LOD } from '../forest/index.js';
const NEAR = { fogAll: 0.0042, near: 16, middle: 52 };
let was = null;
export function soften(on) {
  if (on === !!was) return;
  if (on) {
    was = { fogAll: S.fogAll, near: LOD.near, middle: LOD.middle };
    S.fogAll = NEAR.fogAll;
    LOD.near = Math.min(LOD.near, NEAR.near);
    LOD.middle = Math.min(LOD.middle, NEAR.middle);
  } else {
    S.fogAll = was.fogAll;
    LOD.near = was.near;
    LOD.middle = was.middle;
    was = null;
  }
}
