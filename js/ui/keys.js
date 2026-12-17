// Keyboard shortcuts of Design mode (the camera keys are in js/earth-controls.js, the Move keys in js/move.js).
import { ctx } from '../ctx.js';
import { $, toast } from './dom.js';
import { undo, redo } from '../design/edits.js';
import { homeView } from '../render/views.js';
import { closePlantDrawer, disarm, isPlantDrawerOpen, syncPlantDrawer } from './palette.js';
import { refreshPlantHover } from './pick-hover.js';
import { disposePlantPreview, randomizePlantSeed } from '../design/plants-edit.js';
import { parsePlantArm } from '../world/flora/catalog.js';
import { CLASSIC, NEW } from './flags.js';

// Stops whatever is being placed, picked or moved: Esc, and the button in the hint line.
export function cancelAll() {
  const hadActive = !!(
    ctx.armed ||
    ctx.pairPick ||
    ctx.moveMode ||
    ctx.obsMove ||
    ctx.plantMove ||
    ctx.buildMove ||
    ctx.mover.placing
  );
  disarm();
  disposePlantPreview();
  ctx.pairPick = false;
  ctx.moveMode = null;
  ctx.obsMove = null;
  ctx.plantMove = null;
  ctx.buildMove = null;
  if (!CLASSIC.value) NEW.hidePreview();
  ctx.mover.placing = false;
  $('navHelpCard').classList.remove('open');
  if (!hadActive && isPlantDrawerOpen()) closePlantDrawer();
}

export function initKeys() {
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if ((e.ctrlKey || e.metaKey) && key === 'y') {
      e.preventDefault();
      redo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.sel.comp) $('del')?.click();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.sel.obs && ctx.mode === 'design') $('odel')?.click();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.sel.plant && ctx.mode === 'design')
      $('plDel')?.click();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.sel.build && ctx.mode === 'design')
      $('bdel')?.click();
    else if (
      key === 'r' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      ctx.mode === 'design' &&
      ctx.armed &&
      (ctx.armed.startsWith('obs:') || ctx.armed.startsWith('kon:') || parsePlantArm(ctx.armed)?.kind === 'species')
    ) {
      ctx.previewRotOffset = (ctx.previewRotOffset + 30) % 360;
      if (ctx.armed.startsWith('plant:')) {
        refreshPlantHover({ rotateOnly: true });
      }
      toast(`Rotated preview (+${ctx.previewRotOffset}°)`, 950);
    } else if (
      key === 'x' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      ctx.mode === 'design' &&
      parsePlantArm(ctx.armed)?.kind === 'species'
    ) {
      e.preventDefault();
      const armed = parsePlantArm(ctx.armed);
      randomizePlantSeed();
      refreshPlantHover();
      syncPlantDrawer();
      toast(`New ${armed.spec.name} shape`, 1050);
    } else if (key === 'h' && ctx.mode === 'design' && !e.ctrlKey && !e.metaKey) {
      homeView();
    } else if (!CLASSIC.value && ctx.mode === 'move' && (e.key === 'Escape' || key === 'p') && !e.repeat) {
      e.preventDefault();
      if (e.key === 'Escape' && NEW.stopPlacing()) return;
      NEW.toggleOptions();
    } else if (e.key === 'Escape') cancelAll();
  });
}
