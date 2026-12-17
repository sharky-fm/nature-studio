// What the default look needs of a site besides park.json: its bundle (js/world/site-bundle.js) and the maps made from it.
// ctx.site.bundle and ctx.site.maps; both missing for a site without a bundle, which then gets the old ground.
import { ctx } from '../ctx.js';
import { DATA } from '../public.js';
import { fetchJSON } from '../util.js';
import { AIR } from '../render/air.js';
import { S, cameraJumped } from '../render/look.js';
import { FLOOR } from '../render/look-materials.js';
import { NEW, Q } from '../ui/flags.js';
import { loadBundle } from './site-bundle.js';
import { growGround, growPlan } from './forest/grow.js';
import { buildGroundMaps } from './ground-maps.js';
import { buildWater } from './water.js';
import { growCreek } from './creek/index.js';
import { groundMaterial, loadGround } from './ground-look.js';

let pictures = null;
export const groundPictures = () =>
  (pictures ??= loadGround()
    .then(() => {
      for (const t of [FLOOR.a.value, FLOOR.n.value]) ctx.renderer?.initTexture(t);
    })
    .catch((e) => {
      pictures = null;
      throw e;
    }));
// The address says which site will open (or it is that of the intro course, or the first of the list): its files are fetched while the page is still putting itself together (look-materials.js asks).
// js/world/site.js takes them from ctx.ahead, and sets that to null once it has begun.
let ahead = null;
export async function lookAhead(name) {
  const get = (f, from = DATA) => {
      const j = fetchJSON(from + f);
      j.catch(() => {});
      return j;
    },
    mine = (ctx.ahead = { parks: get('parks.json'), places: get('places.json', 'sites/') });
  try {
    const first = name || ctx.SHOT ? null : NEW.introWanted?.();
    name ||= first?.site || (first && (await NEW.introDesign())?.site) || (await mine.parks)[0].name;
  } catch {
    return;
  }
  if (ctx.ahead !== mine) return;
  const home = fetch('sites/private-places.json') // the places that stay at home (js/region/index.js) bring their files along too
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []),
    own = [...(await mine.places.catch(() => [])), ...(await home)].some((p) => p.name === name);
  if (ctx.ahead !== mine) return; // a place of the app's own has its files with it (js/world/site.js dataOf)
  const at = encodeURIComponent(name) + '/',
    from = own ? 'sites/' : undefined,
    sw = get(at + 'swing-trees.json', from);
  Object.assign(mine, { [name + '/park.json']: get(at + 'park.json', from), [name + '/swing-trees.json']: sw });
  ahead = { name, look: readSiteLook(name) };
  Promise.all([sw, import('./tree-look.js')])
    .then(([s, t]) => t.growAhead(s))
    .catch(() => {});
}
export function loadSiteLook(name) {
  const a = ahead;
  ahead = null;
  return a?.name === name ? a.look : readSiteLook(name);
}
async function readSiteLook(name) {
  try {
    const href = new URL(`../../sites/${encodeURIComponent(name)}/`, import.meta.url).href;
    ctx.bundleReady = loadBundle(href); // for whoever needs it too (the forest)
    const sums = growGround(href, S);
    sums.catch(() => {});
    if (Q.get('forest') !== '0') {
      ctx.planReady = growPlan(href);
      ctx.planReady.catch(() => {});
    } // who stands where, worked out beside the page meanwhile
    const [bundle] = await Promise.all([ctx.bundleReady, groundPictures()]);
    const maps = await buildGroundMaps(bundle, S, sums);
    maps.material = (photo) => groundMaterial(maps, photo);
    const shade = () => {
      AIR.uNsShadeMap.value = maps.shade;
      AIR.uNsShadeRect.value.copy(maps.rect);
      AIR.uNsShadeGround.value.copy(maps.ground);
      cameraJumped();
    }; // once the old site is gone
    return {
      bundle,
      maps,
      build: async (site, group) => {
        shade();
        const w = await buildWater(site);
        if (w) {
          group.add(w);
          await growCreek(site, group, w).catch((e) => console.warn(`no rocks in the creek: ${e.message}`));
        }
      },
    };
  } catch (e) {
    ctx.bundleReady = null;
    console.warn(`no site bundle for ${name}: ${e.message}`);
    return {
      build: async () => {
        AIR.uNsShadeRect.value.set(0, 0, 0, 0);
      },
    };
  }
}
