// Treehouse workspace for the current site. window.treehouse.build(recipe) is the same edit as the panel.
// All dimensions are visual metres. Construction previews never change saved geometry or Play.
import { maybePopulateHighRopes } from './spawn-spots.js';
import { stage } from '../render/stage.js';
import { ctx } from '../ctx.js';
import { evalComp } from '../design-core.js';
import { commit, undo, redo } from '../design/edits.js';
import { rebuildAll, rebuildComp } from '../design/components.js';
import { cancelAll } from './keys.js';
import { setMode } from './mode.js';
import { renderPanel } from './panels/index.js';
import { RIDGE, plan, courses } from '../treehouse/roost.js';
import { onFrame, ORDER } from '../loop.js';

const $ = (id) => document.getElementById(id);
const find = (id) => ctx.design.components.find((c) => c.id === 'roost-' + id);
const home = () => (find('home')?.params.timber ? find('home') : null);
const getRecipe = () => {
  const c = home(),
    nest = find('nest'),
    landing = find('landing');
  if (!c) return { ...RIDGE };
  return {
    home: c.trees[0],
    lookout: landing?.trees[0] || null,
    height: c.params.y,
    timber: c.params.timber,
    pitch: c.params.pitch || 'regular',
    rise: nest && landing ? +(nest.params.y - landing.params.y).toFixed(2) : 4,
    rail: landing?.params.rail || 'boards',
  };
};
let active = false,
  lastDesign;
// A reference for drawing over. Copy the rendered frame before WebGL releases its buffer.
// Projected marks indicate possible trunks, including ones occluded by the house or foliage.
function sketch() {
  const camera = ctx.camera;
  stage.render();
  const source = ctx.renderer.domElement;
  const canvas = document.createElement('canvas');
  const w = (canvas.width = source.width),
    h = (canvas.height = source.height);
  const g = canvas.getContext('2d');
  g.drawImage(source, 0, 0);
  const scale = Math.max(1, w / 1280);
  const ids = home() ? [getRecipe().home, getRecipe().lookout].filter(Boolean) : ctx.sel.trees;
  const marks = [];
  for (const id of ids) {
    const rec = ctx.site.trees.get(id);
    if (!rec) continue;
    const point = rec.pos.clone();
    const floor = id === find('landing')?.trees[0] ? find('landing') : home();
    point.y += floor?.params.y ?? 3;
    const projected = point.clone().project(camera);
    if (Math.max(Math.abs(projected.x), Math.abs(projected.y), Math.abs(projected.z)) > 1) continue;
    marks.push({
      id,
      world: point.toArray(),
      pixel: [Math.round(((1 + projected.x) * w) / 2), Math.round(((1 - projected.y) * h) / 2)],
    });
  }
  const xyz = (v) =>
    v
      .toArray()
      .map((n) => n.toFixed(2))
      .join(', ');
  const lines = [
    ctx.site.name + '   /   ' + (ids.length ? 'Tree ' + ids.join(' + ') : 'Site study'),
    'Eye ' + xyz(camera.position) + '   /   Aim ' + xyz(ctx.controls.target),
  ];
  g.fillStyle = 'rgba(25,34,28,.9)';
  g.fillRect(0, h - 56 * scale, w, 56 * scale);
  g.font = '600 ' + 15 * scale + 'px system-ui';
  g.fillStyle = '#ffdb94';
  g.fillText(lines[0], 15 * scale, h - 33 * scale, w - 30 * scale);
  g.font = 12 * scale + 'px monospace';
  g.fillStyle = '#fff';
  g.fillText(lines[1], 15 * scale, h - 12 * scale, w - 30 * scale);
  return {
    canvas,
    marks,
    site: ctx.site.name,
    eye: camera.position.toArray(),
    aim: ctx.controls.target.toArray(),
    projection: camera.projectionMatrix.toArray(),
  };
}
function message(text) {
  $('thMsg').textContent = text;
}
function preview(stage, count) {
  if (!active || ctx.mode !== 'design') throw Error('Open Treehouse to preview the build.');
  const c = home();
  ctx.roostPreview = c && stage !== 'whole' ? { id: c.id, count: stage === 'floor' ? count : null } : null;
  if (c) rebuildComp(c, true);
  refresh();
}
function build(changes = {}) {
  if (ctx.mode === 'move' || !ctx.site.opened) throw Error('Open Design first.');
  const recipe = { ...getRecipe(), ...changes };
  const made = plan(ctx.site, recipe);
  if (home()?.finishes && recipe.pitch === getRecipe().pitch) made[0].finishes = home().finishes.slice();
  const keys = new Set(
    ['home', 'steps', 'rungs', 'landing', 'crossing', 'nest', 'climb', 'pole'].map((s) => 'roost-' + s),
  );
  const keep = ctx.design.components.filter((c) => !keys.has(c.id));
  if (ctx.design.components.some((c) => keys.has(c.id) && (c.source !== 'ai' || !home())))
    throw Error('An existing piece uses this name. Keep this scene and choose another.');
  if (
    keep.some(
      (c) =>
        ['cabin', 'platform', 'deck'].includes(c.type) &&
        c.trees.some((id) => [recipe.home, recipe.lookout].includes(id)),
    )
  )
    throw Error('There is already a floor here. Pick a free tree.');
  const next = { ...ctx.design, components: keep.concat(made) };
  for (const c of made) {
    const ev = evalComp(ctx.site, next, c);
    if (ev.error || ev.o.nofit) throw Error(c.label + ' · ' + (ev.error || ev.o.why || 'does not fit'));
  }
  ctx.roostPreview = null;
  ctx.sel.comp = null;
  ctx.sel.trees = [];
  ctx.design.components = next.components;
  rebuildAll();
  commit();
  renderPanel();
  refresh();
  message('');
  return made;
}
// A course may have several pieces around a trunk. One finish applies to all of them.
function finish(row, tone) {
  const c = home();
  if (
    ctx.mode !== 'design' ||
    !c ||
    !Number.isInteger(row) ||
    row < 1 ||
    row > courses(c.params) ||
    !['oak', 'ash', 'charcoal', 'natural'].includes(tone)
  )
    throw Error('Choose an existing deck row and a finish.');
  const values = c.finishes?.slice() || [];
  while (values.length < row) values.push(null);
  values[row - 1] = tone === 'natural' ? null : tone;
  c.finishes = values;
  rebuildComp(c, true);
  commit();
  refresh();
}
function view(overhead = false) {
  const c = home();
  if (!c) return;
  const target = ctx.site.trees.get(c.trees[0]).pos.clone();
  target.y += c.params.y + 0.7;
  const position = target.clone();
  position.x += overhead ? 1.4 : 10;
  position.y += overhead ? 11 : 3.2;
  position.z += overhead ? 0 : 5.5;
  if (innerWidth < 560) position.lerp(target, -0.32);
  ctx.controls.flyTo({ position, target, duration: 0.6 });
}
function play(at = 'steps') {
  if (!home()) throw Error('Build the house first.');
  if (ctx.roostPreview) preview('whole');
  const steps = ctx.evals.get('roost-steps')?.way?.look;
  if (!steps?.low) throw Error('Restore the stair before playing.');
  const offset = steps.low.clone().sub(steps.high).setY(0).normalize();
  const start = steps.low.clone().addScaledVector(offset, 1.25);
  start.y = ctx.site.groundAtWorld(start.x, start.z) + 0.18;
  setMode('move');
  if (at === 'nest' && find('nest')) {
    ctx.mover.dropOnComponent('roost-nest');
    return;
  }
  if (at === 'inside') {
    const c = home(),
      q = ctx.site.trees.get(c.trees[0]).pos.clone();
    q.x += 0.8;
    q.z += 1;
    q.y += c.params.y + 0.15;
    start.copy(q);
  }
  ctx.camera.position.copy(start).addScaledVector(offset, 4);
  const b = ctx.mover.dropAt(start);
  b.yaw = Math.atan2(-offset.x, -offset.z);
  ctx.mover.setCam(at === 'inside' ? 'first' : 'follow');
  ctx.mover.applyCam(true);
}
function refresh() {
  const c = home(),
    r = getRecipe(),
    cut = ctx.roostPreview;
  lastDesign = ctx.design;
  $('thEmpty').hidden = !!c;
  $('thTools').hidden = !c;
  $('thDemo').hidden = ctx.site.name !== 'ski-hill';
  $('thSite').hidden = ctx.site.name === 'ski-hill';
  if (!c) return;
  for (const key of ['height', 'timber', 'pitch', 'rise', 'rail']) $('th-' + key).value = r[key];
  $('thSecond').hidden = !r.lookout;
  $('thTrees').textContent =
    'Tree ' + r.home + (r.lookout ? '  /  Tree ' + r.lookout : '') + '   ·   ' + r.height + ' m up';
  const n = courses(c.params),
    count = cut?.count ?? n;
  $('thCount').max = n;
  $('thCount').value = count;
  $('thTone').disabled = count === 0;
  $('thTone').value = c.finishes?.[count - 1] || 'natural';
  $('thRow').textContent = count ? 'Row ' + count : 'Frame only';
  $('thTotal').textContent =
    count + ' / ' + n + ' rows   ·   ' + (ctx.evals.get(c.id)?.schedule?.length || 0) + ' deck pieces';
  for (const e of document.querySelectorAll('[data-stage]'))
    e.setAttribute('aria-pressed', e.dataset.stage === (cut ? (cut.count == null ? 'room' : 'floor') : 'whole'));
}
function open() {
  active = true;
  ctx.treeWorkshop = true;
  cancelAll();
  document.body.classList.add('tree-work');
  refresh();
  if (home()) view();
}
function close() {
  if (ctx.roostPreview) preview('whole');
  active = false;
  ctx.treeWorkshop = false;
  document.body.classList.remove('tree-work');
  renderPanel();
}
function guarded(f) {
  return () => {
    try {
      f();
    } catch (error) {
      refresh();
      message(error.message);
    }
  };
}
export function workshop(demo) {
  // its stylesheet comes with it, so ?classic=1 (which never loads this file) loads none of it
  if (!document.querySelector('link[href$="css/workshop.css"]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('../../css/workshop.css', import.meta.url).href;
    document.head.append(css);
  }
  const pane = document.createElement('aside');
  pane.id = 'thPane';
  pane.setAttribute('aria-label', 'Treehouse workshop');
  pane.innerHTML = `
 <header><div><small>TREEHOUSE</small><h2>Lantern House</h2></div><button id="thBack">Design ↗</button></header>
 <div id="thEmpty">
 <p>A wraparound porch, a room around a living trunk and a high perch across the bridge.</p>
 <button id="thDemo" class="gold">Build on the ridge</button>
 <a id="thSite" href="?site=ski-hill&treehouse=1">Visit the ridge house →</a>
 <p>Or select a free tree in the landscape and build a single cabin there.</p>
 <button id="thHere">Use selected tree</button></div>
 <section id="thTools">
 <div id="thTrees"></div>
 <button class="gold" id="thPlay">▶  Play from the stairs</button>
 <div class="thRow"><button data-stage="whole">Outside</button><button data-stage="room">Inside</button><button data-stage="floor">Framing</button></div>
 <div class="thSheet"><label for="thCount">Lay the deck</label><output id="thTotal"></output>
 <input type="range" id="thCount" min="0" step="1">
 <label class="thRow" for="thTone"><span id="thRow"></span><select id="thTone" aria-label="Deck row finish"><option value="natural">Natural finish</option><option value="oak">Honey oak</option><option value="ash">Pale ash</option><option value="charcoal">Charcoal</option></select></label></div>
 <div class="thFields">
 <label>Floor height<select id="th-height"><option value="3">3 m</option><option value="4">4 m</option><option value="5">5 m</option><option value="6">6 m</option></select></label>
 <label>Siding<select id="th-timber"><option value="cedar">Red cedar</option><option value="pine">Light pine</option></select></label>
 <label>Deck boards<select id="th-pitch"><option value="fine">Narrow</option><option value="regular">Regular</option><option value="broad">Wide</option></select></label>
 </div><div id="thSecond">
 <div class="thFields"><label>Perch rise<select id="th-rise"><option value="3">3 m</option><option value="4">4 m</option><option value="5">5 m</option><option value="6">6 m</option></select></label>
 <label>Terrace rail<select id="th-rail"><option value="boards">Boards</option><option value="rope">Rope</option><option value="branch">Branches</option><option value="cable">Cable</option></select></label></div>
 <p>Follow the stairs inside. From the porch cross the bridge, then press E at the net and hold W to climb. V switches camera.</p></div>

 <div class="thRow"><button id="thInside">Start inside</button><button id="thUndo">Undo</button><button id="thRedo">Redo</button></div>
 </section>
 <button id="thSketch" title="Save the scene with tree IDs and camera coordinates to draw on">Save sketch view ↓</button>
 <div role="status" id="thMsg"></div><footer>Concept model only · No structural verification</footer>`;
  document.body.append(pane);
  // its button is "Build a treehouse" among the place's starts in the Tree panel (js/ui/panels/views.js), not in the top
  // bar, where it took the width the place's name needs; the panel is drawn again and again, so the click is caught here
  document.addEventListener('click', (e) => e.target.closest?.('#thLaunch') && open());
  $('thSketch').onclick = guarded(() => {
    const link = document.createElement('a');
    link.href = sketch().canvas.toDataURL('image/png');
    link.download = 'Treehouse-' + ctx.site.name + '.png';
    link.click();
  });
  $('thBack').onclick = close;
  $('thDemo').onclick = guarded(() => {
    build(RIDGE);
    view();
  });
  $('thHere').onclick = guarded(() => {
    build({ home: ctx.sel.trees[0], lookout: null });
    view();
  });
  $('thPlay').onclick = guarded(() => play());
  $('thInside').onclick = guarded(() => play('inside'));
  $('thUndo').onclick = () => {
    ctx.roostPreview = null;
    undo();
    refresh();
  };
  $('thRedo').onclick = () => {
    ctx.roostPreview = null;
    redo();
    refresh();
  };
  for (const e of pane.querySelectorAll('.thFields select'))
    e.onchange = guarded(() => {
      const key = e.id.slice(3);
      build({ [key]: ['height', 'rise'].includes(key) ? +e.value : e.value });
      view();
    });
  for (const e of pane.querySelectorAll('[data-stage]'))
    e.onclick = () => {
      const stage = e.dataset.stage;
      preview(stage, 0);
      view(stage !== 'whole');
    };
  $('thTone').onchange = guarded(() => finish(+$('thCount').value, $('thTone').value));
  $('thCount').oninput = () => {
    const first = ctx.roostPreview?.count == null;
    preview('floor', +$('thCount').value);
    if (first) view(true);
  };
  onFrame(
    'treehouse panel',
    () => {
      if (active && lastDesign !== ctx.design && ctx.site.opened && ctx.design) {
        const stale = !!ctx.roostPreview;
        ctx.roostPreview = null;
        if (stale && home()) rebuildComp(home(), true);
        refresh();
      }
    },
    ORDER.body,
  );
  window.treehouse = {
    sketch,
    build,
    finish,
    open,
    close,
    view,
    play,
    recipe: getRecipe,
    boards: () => ctx.evals.get('roost-home')?.schedule || [],
    inspect: preview,
  };
  if (ctx.site) renderPanel(); // the Tree panel may have been drawn before this: draw it again, with its button
  if (demo) {
    maybePopulateHighRopes();
    open();
    if (!home() && ctx.site.name === 'ski-hill') $('thDemo').click();
    if (demo === 'play' && home()) play();
  }
}
