// Edits to the design: place, move, design-for-me, and undo / redo with autosave.
import { ctx } from '../ctx.js';
import { renderPalette } from '../ui/palette.js';
import { refreshTrees, drawTree } from '../world/trees.js';
import { rebuildAll, rebuildComp } from './components.js';
import { renderPanel } from '../ui/panels/index.js';
import { toast } from '../ui/dom.js';
import * as DC from '../design-core.js';
import { TYPES, normalizeParams } from '../scene-format.js';
import { esc } from '../util.js';
import { drawSelection, selectTree } from './selection.js';
import { CLASSIC } from '../ui/flags.js';
import { peekPanel } from '../ui/topbar.js';
import { focusComp } from '../render/views.js';

let lastSaved = ''; // JSON of the design at the last commit (what undo goes back to)
const undoStack = [],
  redoStack = [];
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
// The design as it is now becomes the starting point: nothing to undo.
export function resetHistory() {
  lastSaved = JSON.stringify(ctx.design);
  undoStack.length = 0;
  redoStack.length = 0;
}

function persist() {
  if (ctx.guest) return; // the intro course is not his design
  ctx.design.updated = new Date().toISOString();
  try {
    localStorage.setItem('nature-studio:current:' + ctx.site.name, JSON.stringify(ctx.design));
  } catch {
    /* storage full or private mode */
  }
}
// Call after every change to ctx.design: adds an undo step and saves the working design on this device.
export function commit() {
  const now = JSON.stringify(ctx.design);
  if (now === lastSaved) return;
  undoStack.push(lastSaved);
  if (undoStack.length > 80) undoStack.shift();
  redoStack.length = 0;
  lastSaved = now;
  persist();
  renderPalette();
}
function restore(json) {
  ctx.design = JSON.parse(json);
  lastSaved = json;
  applySettings();
  if (ctx.sel.comp && !ctx.design.components.some((c) => c.id === ctx.sel.comp)) ctx.sel.comp = null;
  refreshTrees();
  rebuildAll();
  persist();
  renderPanel();
  renderPalette();
}
export function undo() {
  if (!undoStack.length) return;
  redoStack.push(lastSaved);
  restore(undoStack.pop());
  toast('Undone');
}
export function redo() {
  if (!redoStack.length) return;
  undoStack.push(lastSaved);
  restore(redoStack.pop());
  toast('Redone');
}
export function newId() {
  let k = ctx.design.components.length + 1;
  while (ctx.design.components.some((c) => c.id === 'c' + k)) k++;
  return 'c' + k;
}
const autoParams = (type, ids) => DC.autoParams(ctx.site, ctx.design, type, ids);

// After something was placed: from far above the crowns hide it, so the camera goes there. Nearer by a button in the message does.
function showPlaced(c) {
  if (CLASSIC.value || ctx.SHOT) return null;
  const a = ctx.site.trees.get(c.trees[0]),
    d = a ? ctx.camera.position.distanceTo(a.pos) : 0;
  if (d > 60) focusComp(c.id);
  return d > 30 && d <= 60 ? ['Look at it', () => focusComp(c.id)] : null;
}
// Places a component of `type` on the trees `ids`, scores it and selects it. Returns the component, or null.
export function place(type, ids, { params = null, source = 'user', quiet = false } = {}) {
  const T = TYPES[type];
  const tf = DC.treesFor(ctx.site, type, ids);
  if (tf.error) {
    toast(esc(tf.error));
    return null;
  }
  ids = tf.ids;
  const c = {
    id: newId(),
    type,
    trees: ids,
    params: params ? normalizeParams(type, params) : autoParams(type, ids),
    label: '',
    source,
  };
  if (type === 'hammock' && ids.length === 1) c.params.mode = 'limb';
  ctx.design.components.push(c);
  rebuildComp(c);
  commit();
  ctx.sel.comp = c.id;
  ctx.sel.trees = ids.slice();
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
  if (!quiet) {
    if (!CLASSIC.value) peekPanel();
    const act = showPlaced(c),
      ev = ctx.evals.get(c.id),
      sw = !CLASSIC.value && !ev.o.nofit && ev.swing?.verdict.worst === 'bad';
    toast(
      ev.o.nofit
        ? `${T.icon} Placed, but it does not fit yet: ${esc(ev.o.why)}`
        : sw
          ? `${esc(T.title)} placed, but do not hang it like this: see the card`
          : `${T.icon} ${esc(T.title)} placed · tree respect ${Math.round(ev.o.nd * 100)}`,
      act || sw ? 5000 : 3200,
      act,
    );
  }
  return c;
}

// "Design it for me": Treehouse Lab's generators over the selected tree (and its
// partner), ranked by the A3 score; the best one is placed as editable components.
export function designForMe() {
  let idA = ctx.sel.trees[0];
  if (!idA) {
    // No tree selected yet? Pick the site's top-ranked tree and fly to it automatically!
    const top = [...ctx.site.trees.values()].filter((r) => r.kind === 'scan').sort((a, b) => a.rank - b.rank)[0];
    if (!top) {
      toast('Tap a tree first, then ✨');
      return null;
    }
    selectTree(top.id, { fly: true });
    idA = top.id;
  }
  ctx.suggest = DC.suggestFor(ctx.site, ctx.design, idA, ctx.sel.trees[1] || null);
  const fit = ctx.suggest.fit;
  if (!fit.length) {
    ctx.tab = 'tree';
    renderPanel();
    toast('Nothing fits this tree in the generators; see the reasons in Tree');
    return ctx.suggest;
  }
  const best = ctx.suggest.fit[0];
  const c = place(best.comp.type, best.comp.trees, { params: best.comp.params, source: 'design-for-me', quiet: true });
  if (c) showPlaced(c);
  toast(
    `✨ Placed the best fit: <b>${esc(best.name)}</b> · tree respect ${Math.round(best.nd * 100)}. Other ${fit.length - 1} option${fit.length === 2 ? '' : 's'} in Tree tab.`,
    5000,
  );
  return c;
}
// puts an existing component on other trees
export function moveTo(c, ids) {
  c.trees = ids;
  if (c.type === 'hammock') c.params.mode = ids.length === 2 ? 'two' : 'limb';
  if (['swing', 'portaledge'].includes(c.type) || (c.type === 'hammock' && c.params.mode === 'limb'))
    Object.assign(c.params, autoParams(c.type, c.trees));
  rebuildComp(c);
  commit();
  ctx.sel.comp = c.id;
  ctx.sel.trees = ids.slice();
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
  toast('Moved');
}
// after a tree's own data changed (a measured trunk): draw it again and score what hangs on it
export function refreshTree(rec) {
  drawTree(rec);
  for (const c of ctx.design.components) if (c.trees.includes(rec.id)) rebuildComp(c);
  ctx.suggest = null;
  commit();
  drawSelection();
  renderPanel();
}

// the design's wood and safety factor → the model
export function applySettings() {
  DC.applySettings(ctx.design);
}
