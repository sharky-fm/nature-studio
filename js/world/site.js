// Loading a site: fetch its data, free the old one, build ground, cloud and trees, bring back its working design.
import { fetchJSON, esc } from '../util.js';
import { $, status, toast } from '../ui/dom.js';
import { ctx } from '../ctx.js';
import { DATA } from '../public.js';
import { CLASSIC, NEW, Q } from '../ui/flags.js';
import { disposeTree } from '../render/dispose.js';
import * as THREE from 'three';
import * as TH from '../th-model.js';
import { buildTerrain, disposeSpareGround } from './terrain.js';
import { buildCloud } from './cloud.js';
import { buildTrees, refreshTrees } from './trees.js';
import { normalizeScene, newScene } from '../scene-format.js';
import { applySettings, resetHistory } from '../design/edits.js';
import { rebuildAll } from '../design/components.js';
import { homeView } from '../render/views.js';
import { renderPanel } from '../ui/panels/index.js';

const track = (words, promise, weight) => (NEW.track ? NEW.track(words, promise, weight) : promise); // the loading line
const own = new Set(),
  dataOf = (name) => (own.has(name) ? 'sites/' : DATA) + encodeURIComponent(name) + '/'; // the app's own places bring theirs along (sites/places.json)

export async function loadSites() {
  const list = await (ctx.ahead?.parks ?? fetchJSON(DATA + 'parks.json'));
  if (!CLASSIC.value) {
    try {
      for (const p of await (ctx.ahead?.places ?? fetchJSON('sites/places.json'))) {
        own.add(p.name);
        list.push(p);
      }
    } catch (e) {
      console.warn('own places: ' + e.message);
    }
    // the places that stay at home, and the map of the region round them (js/region/: none in the public copy)
    const region = await import('../region/index.js'),
      home = await region.privatePlaces();
    for (const p of home) {
      own.add(p.name);
      list.push(p);
    }
    region.addMapButton(home);
  }
  $('site').innerHTML = list.map((p) => `<option value="${esc(p.name)}">${esc(p.title)}</option>`).join('');
  const want =
    ctx.bootDesign?.site || ctx.openFirst || new URLSearchParams(location.hash.slice(1)).get('site') || Q.get('site');
  if (want && list.some((p) => p.name === want)) $('site').value = want;
  $('site').onchange = () => loadSite($('site').value).catch(couldNotOpen);
  ctx.site = { list };
  await loadSite($('site').value);
}

// Takes the current site out of the scene and frees what it put on the graphics card: geometries, its own materials,
// and textures (the aerial photo, up to 64 MB of pixels, and every label).
function disposeSite() {
  ctx.scene.remove(ctx.siteGroup);
  disposeSpareGround(ctx.terrainMesh);
  disposeTree(ctx.siteGroup);
  ctx.site.maps?.dispose();
}

// A site that does not open says so, and the menu goes back to the one that is still standing.
function couldNotOpen(e) {
  console.error(e);
  status('Could not open this site: ' + e.message);
  toast('Could not open this site: ' + esc(e.message), 6000);
  if (ctx.site.name) $('site').value = ctx.site.name;
}

// One site at a time, in the order they were asked for: two quick changes never mix, and the last one asked for stays.
let last = Promise.resolve();
export function loadSite(name) {
  const mine = last.then(() => openSite(name));
  last = mine.catch(() => {});
  return mine;
}

async function openSite(name) {
  status('Loading the site…');
  const soon = CLASSIC.value ? null : import('./site-look.js').then((m) => m.loadSiteLook(name)); // beside the two files below, not after them
  const file = (f) => ctx.ahead?.[`${name}/${f}`] ?? fetchJSON(dataOf(name) + f); // the first site's are on their way already (site-look.js lookAhead)
  const [park, sw] = await Promise.all([
    track('Loading the ground', file('park.json'), 2),
    track('Loading the trees', file('swing-trees.json')),
  ]);
  ctx.ahead = null;
  if (!CLASSIC.value) import('./tree-look.js').then((t) => t.growAhead(sw)); // its trees grow while the ground is laid out
  const more = CLASSIC.value ? {} : await track('Laying out the ground', soon, 2); // { bundle, maps } for the default look
  if (ctx.siteGroup) disposeSite();
  ctx.siteGroup = new THREE.Group();
  ctx.scene.add(ctx.siteGroup);
  ctx.pickables.length = 0;
  ctx.evals.clear();
  ctx.sel = { trees: [], comp: null, obs: null, course: null };
  ctx.obsMove = null;
  ctx.suggest = null;
  ctx.armed = null;
  ctx.pending = [];
  ctx.moveMode = null;
  ctx.design = null;
  TH.settings.wood = TH.DEFAULT_SETTINGS.wood;
  TH.settings.sf = TH.DEFAULT_SETTINGS.sf;
  const list = ctx.site?.list || [];
  ctx.site = {
    list,
    name,
    title: (list.find((p) => p.name === name) || {}).title || park.title,
    park,
    sw,
    origin: park.origin,
    trees: new Map(),
    ...more,
  };
  document.body.classList.toggle('own-place', own.has(name)); // no aerial photo, no laser points of a place that is made up (css/studio.css)
  buildTerrain(park);
  await more.build?.(ctx.site, ctx.siteGroup);
  if (more.bundle?.info.place) await (await import('./place/index.js')).buildPlace(ctx.site, ctx.siteGroup); // a place of our own: its rock, its mountains
  buildCloud(park);
  buildTrees(sw);
  ctx.treeGroup.updateMatrixWorld(true);
  await ctx.coverReady; // the plants of the default look (js/boot.js)
  ctx.foliage.setSite(ctx.site);
  for (const g of ['compGroup', 'obsGroup', 'courseGroup', 'selGroup', 'hoverGroup']) {
    ctx[g] = new THREE.Group();
    ctx.siteGroup.add(ctx[g]);
  }
  ctx.controls.setGroundFn(ctx.site.groundAtWorld);
  ctx.controls.setBounds(ctx.site.bounds);
  ctx.controls.setTerrainMesh(ctx.terrainMesh);
  ctx.controls.setPickTargets(() => ctx.pickables);
  ctx.controls.setCanDblClick(
    () => ctx.mode === 'design' && !ctx.armed && !ctx.moveMode && !ctx.obsMove && !ctx.pairPick,
  );
  ctx.controls.setKeyEnabled(() => ctx.mode === 'design');
  // the working design for this site survives a reload
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem('nature-studio:current:' + name) || 'null');
  } catch {
    d = null;
  }
  const n = d ? normalizeScene(d, new Set(ctx.site.trees.keys())) : null;
  ctx.design = n && n.scene ? n.scene : newScene(name);
  ctx.design.site = name;
  applySettings();
  refreshTrees();
  resetHistory();
  rebuildAll();
  homeView(true);
  await ctx.openForest?.(ctx.site); // js/world/forest/index.js (not there with ?classic=1)
  if (ctx.forest && ctx.design.components.length) rebuildAll(); // floors and walls are sawn out round the forest's trunks, which stand only now (js/design/build-clear.js)
  history.replaceState(null, '', `#site=${encodeURIComponent(name)}`);
  ctx.mover.siteChanged();
  ctx.site.opened = true; // everything of it stands
  document.body.classList.add('ready'); // the page's buttons come with the place (css/studio.css)
  status('');
  renderPanel();
}
