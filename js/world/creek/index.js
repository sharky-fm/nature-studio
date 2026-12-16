// The rocks of the creek in the page: plan them, draw them, let the water answer them, hand them to Move mode (site.rocks, which
// js/move/world.js reads) and to the plants (js/world/forest-floor.js), and keep their levels of detail with the camera.
//   ?rocks=0  leaves them out (for a look at what they cost)
import { ctx } from '../../ctx.js';
import { Q } from '../../ui/flags.js';
import { onFrame, ORDER } from '../../loop.js';
import { eachTier } from '../../render/quality.js';
import { trunkIndex } from '../forest/trunks.js';
import { creekOf } from './site.js';
import { CreekRocks } from './look.js';
import { CreekWater } from './water-look.js';

// per tier: how far away a rock keeps its detail, how many cobbles, whether the water moves round each rock
const TIER = { low: [0.45, 0.35, false], med: [0.7, 0.65, true], high: [1, 1, true] };
let now = null,
  started = false;
export const creek = () => now;

// sheet: the water of js/world/water.js; site: { name, park, sw, bundle, maps, groundAtWorld }
export async function growCreek(site, group, sheet) {
  now?.rocks.dispose();
  now?.water.dispose();
  now = null;
  if (Q.get('rocks') === '0') return null;
  const trees = await ctx.planReady?.catch(() => null),
    plan = await creekOf({
      forest: trees && trunkIndex(trees),
      name: site.name,
      park: site.park,
      sw: site.sw,
      bundle: site.bundle,
      groundAt: site.groundAtWorld,
      level: sheet.userData.level,
    });
  if (!plan) return null;
  site.rocks = plan;
  now = {
    site,
    plan,
    rocks: new CreekRocks(plan, { closed: site.maps.closed, groundAt: site.groundAtWorld }),
    water: new CreekWater(plan, sheet),
  };
  group.add(now.rocks.group);
  if (!started) {
    started = true;
    import('./sound.js').catch((e) => console.warn(`no sound of the creek: ${e.message}`));
    eachTier((q) => {
      tier = TIER[q.tier] || TIER.high;
      set();
    });
    onFrame(
      'creek',
      () => {
        if (now && ctx.site === now.site) {
          now.rocks.update(ctx.camera);
          now.water.update(ctx.camera);
        }
      },
      ORDER.last,
    );
  } else set();
  return now;
}
let tier = TIER.high;
function set() {
  if (!now) return;
  now.rocks.setQuality(tier[0], tier[1]);
  now.water.setQuality(tier[2]);
}
