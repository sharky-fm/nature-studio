// The start of the app: makes everything in order, opens the site, then does what the address asks for.
//   nothing: the intro course, on foot (js/ui/intro.js); anything below opens the design screen
//   ?site=  ?design=<file>.json  ?view=  ?tab=  ?play=demo  ?move=1  ?clean=1 (no UI)  ?shot=1 (a still picture)
//   ?room=<code>  play with the others in that room (js/net/together.js)
//   ?render=<views> (js/render/render-mode.js)  ?selftest=1|move|parkour|seams (tests/selftests/)  ?look=first
import { ctx } from './ctx.js';
import { CLASSIC, NEW, Q } from './ui/flags.js';
import { esc, fetchJSON } from './util.js';
import { $, status, toast } from './ui/dom.js';
import { createStage, stage } from './render/stage.js';
import { createMaterials } from './render/materials.js';
import { renderViews } from './render/render-mode.js';
import { frameView } from './render/views.js';
import { LOOK, lookFirst } from './look-first.js';
import { initCloud } from './world/cloud.js';
import { createGroundCover } from './world/ground-cover.js';
import { loadSites } from './world/site.js';
import { setTreeLook } from './world/trees.js';
import { rebuildAll } from './design/components.js';
import { resetHistory } from './design/edits.js';
import { initImportButton, loadDesign } from './design/files.js';
import { playDemo } from './design/parkour-edit.js';
import { selectComp } from './design/selection.js';
import { initSwingRiders } from './design/swing-rider.js';
import { initKeys } from './ui/keys.js';
import { createMover, setMode } from './ui/mode.js';
import { initNavHud } from './ui/nav-hud.js';
import { renderPalette } from './ui/palette.js';
import { renderPanel } from './ui/panels/index.js';
import { initPicking } from './ui/pick-hover.js';
import { initTopbar } from './ui/topbar.js';
import { newScene } from './scene-format.js';
import { startLoop } from './loop.js';

export async function boot() {
  ctx.RENDER = Q.get('render');
  ctx.SELFTEST = Q.has('selftest');
  ctx.SHOT = Q.has('shot') || ctx.SELFTEST || !!ctx.RENDER;
  createStage();
  if (!CLASSIC.value) {
    NEW.initOverlay(stage);
    NEW.initQuality(stage);
  }
  const look = CLASSIC.value ? null : await import('./render/look.js'); // the default look; ?classic=1 loads none of it
  if (look) {
    await look.prepareLook();
    await NEW.prepareBuild();
  } // ...and what built things are made of
  createMaterials();
  const cover = look ? createGroundCover() : null; // its pictures load while the sky is made
  if (look) {
    await look.startLook();
    const t = await import('./world/tree-look.js');
    t.initTreeLook();
    setTreeLook(t);
    (await import('./world/sun-shafts.js')).createShafts();
  }
  if (!cover) await createGroundCover();
  if (!CLASSIC.value) NEW.buildShell(); // before anyone hangs a click on the page's buttons
  createMover();
  if (CLASSIC.value && LOOK.value === 'first') lookFirst();
  if (!CLASSIC.value) {
    const { initForest, LOD } = await import('./world/forest/index.js');
    initForest();
    NEW.eachTier((q) => Object.assign(LOD, { near: q.get('forestNear'), middle: q.get('forestMid') }));
  }
  if (look) {
    let set;
    NEW.eachTier((q) =>
      (set = () =>
        look.LOOK.setQuality({
          shadowSize: q.get('shadowSize'),
          cover: q.get('coverDensity'),
          props: q.get('propDensity'),
          flora: q.get('floraDensity'),
          floraNear: q.get('floraNear'),
        }))(),
    );
    ctx.coverReady = cover.then(() => set());
    ctx.coverReady.catch(() => {}); // the plants' pictures are still on their way: js/world/site.js waits for them where it needs them
  }
  initCloud();
  initSwingRiders();
  initPicking();
  initImportButton();
  initTopbar();
  initNavHud();
  initKeys();
  if (!CLASSIC.value) NEW.TOGETHER.initTogether();
  if (new URLSearchParams(location.search).has('log')) import('./xr/device-log.js'); // a headset's errors to the dev server (--log)
  if (!CLASSIC.value && navigator.xr && !ctx.SHOT) import('./xr/vr.js').then((x) => x.initVR()); // a headset: the VR button (docs/vr.md)
  if (Q.has('clean')) document.body.classList.add('clean'); // UI hidden (thumbnails)
  renderPalette();
  if (!CLASSIC.value) import('./audio.js').then((a) => a.initAudio());
  try {
    await open();
  } catch (e) {
    status('Could not load: ' + e.message);
    throw e;
  }
}

async function open() {
  ctx.bootDesign = await linkedDesign();
  // the plain address: on your feet at the creek, or, when another place was open last time, on foot there
  const intro = !CLASSIC.value && !ctx.SHOT && !ctx.bootDesign ? NEW.introWanted() : null,
    course = intro ? await NEW.introDesign() : null;
  if (course && !intro.site) ctx.openFirst = course.site;
  await loadSites();
  if (Q.get('grove') === '1' && !CLASSIC.value)
    await (await import('./world/grove.js')).showGrove(ctx.site, { warm: false }); // the gibbon's trees, for pictures
  if (ctx.bootDesign) {
    await loadDesign(ctx.bootDesign);
    frameView(Q.get('view') && !ctx.SELFTEST ? Q.get('view') : 'overview');
  }
  if (ctx.RENDER) {
    await renderViews();
    return;
  }
  if (['tree', 'item', 'scene', 'designs', 'about'].includes(Q.get('tab'))) {
    ctx.tab = Q.get('tab');
    renderPanel();
  } // ?tab=designs opens ✨ Designed by Eco
  if (ctx.SELFTEST) {
    await selfTest();
    return;
  }
  if (!CLASSIC.value && !ctx.SHOT) (await import('./ui/workshop.js')).workshop(Q.get('treehouse'));
  startLoop();
  if (Q.get('play') === 'demo') playDemo();
  else if (intro) {
    if (course && ctx.site.name === course.site) NEW.beginIntro(course);
    else setMode('move');
  } else if (Q.has('move')) setMode('move');
  if (Q.has('closetree') && !CLASSIC.value) (await import('./world/close-tree/demo.js')).startCloseTree(); // hidden: one tree for a squirrel's eye
}

// ?design=designs/eco/<file>.json opens a saved design by link (same-origin relative paths only)
async function linkedDesign() {
  const path = Q.get('design');
  if (!path || !/^[\w./-]+\.json$/.test(path) || path.includes('..') || path.startsWith('/')) return null;
  try {
    return await fetchJSON(path);
  } catch (e) {
    console.warn('design link: ' + e.message);
    toast('Could not open the linked design: ' + esc(e.message), 6000);
    return null;
  }
}

async function selfTest() {
  const { runSelfTest } = await import('../tests/selftests/index.js'); // before the loop starts, so the test runs right after the first frame
  startLoop();
  if (Q.get('fresh') !== '0') {
    ctx.design = newScene(ctx.site.name);
    rebuildAll();
    resetHistory();
  }
  await runSelfTest(Q.get('selftest'));
  if (Q.get('view') === 'swing') {
    const c = ctx.design.components.find((x) => x.type === 'swing');
    if (c) {
      selectComp(c.id);
      $('focus').click();
    }
  }
  startLoop(); // a few more frames, so that a picture of the page shows the end of the test
}
