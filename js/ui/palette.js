// The bottom dock: structures, obstacles and course parts to place, Design, Undo and Redo.
import { ctx } from '../ctx.js';
import { showHint, $ } from './dom.js';
import { OBSTACLES, TYPES } from '../scene-format.js';
import { place, designForMe, undo, redo, canUndo, canRedo } from '../design/edits.js';
import { clearHover } from './pick-hover.js';
import { esc } from '../util.js';
import { ICONS } from '../icons.js';
import { makeCourseNow } from '../design/parkour-edit.js';
import { CLASSIC, NEW } from './flags.js';

// The next tap in the 3D view places `type` (a component, 'obs:<kind>' or 'course:<part>'). Arming it again stops.
export function arm(type) {
  ctx.previewRotOffset = 0;
  if (type.startsWith('obs:') || type.startsWith('course:')) {
    if (ctx.armed === type) {
      disarm();
      return;
    }
    ctx.armed = type;
    ctx.pending = [];
    const [k, w] = type.split(':');
    showHint(
      k === 'obs'
        ? `${OBSTACLES[w].title}: click terrain to place · R rotates · Esc stops`
        : `Click terrain to place ${w === 'start' ? (CLASSIC.value ? 'Start pad' : 'the start') : w === 'finish' ? (CLASSIC.value ? 'Finish gate' : 'the finish') : CLASSIC.value ? 'Checkpoint' : 'gates, in order'} · Esc stops`,
    );
    renderPalette();
    return;
  }
  const T = TYPES[type];
  if (ctx.armed === type) {
    disarm();
    return;
  }
  if (ctx.sel.trees.length >= T.trees[0]) {
    place(type, ctx.sel.trees.slice());
    return;
  }
  ctx.armed = type;
  ctx.pending = ctx.sel.trees.slice();
  showHint(
    `${T.title}: click ${T.trees[0] === 2 ? (ctx.pending.length ? 'the second tree' : 'two trees') : 'a tree'} · Esc cancels`,
  );
  renderPalette();
}
export function disarm() {
  ctx.armed = null;
  ctx.previewRotOffset = 0;
  clearHover();
  showHint('');
  renderPalette();
}

// the short names of the structures, as the dock shows them
export const short = {
  platform: 'Platform',
  deck: 'Floor',
  net: 'Net',
  hammock: 'Hammock',
  swing: 'Swing',
  bridge: 'Line',
  portaledge: 'Ledge',
  cabin: 'Cabin',
};
export function renderPalette() {
  if (!CLASSIC.value) {
    NEW.drawTray();
    return;
  } // today's row: js/ui/shell.js
  const order = ['platform', 'deck', 'net', 'hammock', 'swing', 'bridge', 'portaledge', 'cabin'];
  let itemsHtml = '';
  if (ctx.palCat === 'struct') {
    itemsHtml = order
      .map(
        (k) =>
          `<button class="pal-btn ${ctx.armed === k ? 'armed' : ''}" data-t="${k}" title="${esc(TYPES[k].title)}">${ICONS[k]}<span>${short[k]}</span></button>`,
      )
      .join('');
  } else if (ctx.palCat === 'obs') {
    itemsHtml = Object.entries(OBSTACLES)
      .map(
        ([k, T]) =>
          `<button class="pal-btn ${ctx.armed === 'obs:' + k ? 'armed' : ''}" data-t="obs:${k}" title="${esc(T.title)}">${ICONS[k]}<span>${T.short}</span></button>`,
      )
      .join('');
  } else {
    itemsHtml =
      `<button class="pal-btn ${ctx.armed === 'course:start' ? 'armed' : ''}" data-t="course:start" title="Where a run starts">${ICONS.start}<span>Start</span></button>` +
      `<button class="pal-btn ${ctx.armed === 'course:cp' ? 'armed' : ''}" data-t="course:cp" title="Checkpoints, passed in order">${ICONS.cp}<span>Check</span></button>` +
      `<button class="pal-btn ${ctx.armed === 'course:finish' ? 'armed' : ''}" data-t="course:finish" title="The finish gate">${ICONS.finish}<span>Finish</span></button>` +
      `<button class="pal-btn pri" id="pCourse" title="Auto-build a parkour course through your items and obstacles">${ICONS.autoCourse}<span>Auto</span></button>`;
  }
  $('palette').innerHTML =
    `<div class="pal-cats">
      <button data-cat="struct" class="${ctx.palCat === 'struct' ? 'on' : ''}">Structures</button>
      <button data-cat="obs" class="${ctx.palCat === 'obs' ? 'on' : ''}">Obstacles</button>
      <button data-cat="course" class="${ctx.palCat === 'course' ? 'on' : ''}">Course</button>
    </div>` +
    `<div class="pal-items">${itemsHtml}</div>` +
    `<div class="pal-right">
      <button class="pal-btn pri" id="pDesign" title="Auto-design a gentle structure on the selected (or best) tree">${ICONS.sparkle}<span>Design</span></button>
      <button class="pal-btn" id="pUndo" ${canUndo() ? '' : 'disabled'} title="Undo (Ctrl+Z)">${ICONS.undo}<span>Undo</span></button>
      <button class="pal-btn" id="pRedo" ${canRedo() ? '' : 'disabled'} title="Redo (Ctrl+Y)">${ICONS.redo}<span>Redo</span></button>
    </div>`;
  for (const b of $('palette').querySelectorAll('button[data-cat]'))
    b.onclick = () => {
      ctx.palCat = b.dataset.cat;
      renderPalette();
    };
  for (const b of $('palette').querySelectorAll('button[data-t]')) b.onclick = () => arm(b.dataset.t);
  $('pDesign').onclick = () => {
    disarm();
    designForMe();
  };
  if ($('pCourse'))
    $('pCourse').onclick = () => {
      disarm();
      makeCourseNow();
    };
  $('pUndo').onclick = undo;
  $('pRedo').onclick = redo;
}
