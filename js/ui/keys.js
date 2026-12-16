// Keyboard shortcuts of Design mode (the camera keys are in js/earth-controls.js, the Move keys in js/move.js).
import { ctx } from '../ctx.js';
import { $, toast } from './dom.js';
import { undo, redo } from '../design/edits.js';
import { homeView } from '../render/views.js';
import { disarm } from './palette.js';
import { CLASSIC, NEW } from './flags.js';

// Stops whatever is being placed, picked or moved: Esc, and the button in the hint line.
export function cancelAll() {
  disarm();
  ctx.pairPick = false;
  ctx.moveMode = null;
  ctx.obsMove = null;
  ctx.mover.placing = false;
  $('navHelpCard').classList.remove('open');
}

export function initKeys() {
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.sel.comp) $('del')?.click();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.sel.obs && ctx.mode === 'design') $('odel')?.click();
    else if (e.key.toLowerCase() === 'r' && ctx.mode === 'design' && ctx.armed && ctx.armed.startsWith('obs:')) {
      ctx.previewRotOffset = (ctx.previewRotOffset + 15) % 180;
      toast(`Rotated preview (+${ctx.previewRotOffset}°)`, 1100);
    } else if (e.key.toLowerCase() === 'h' && ctx.mode === 'design' && !e.ctrlKey && !e.metaKey) {
      homeView();
    } else if (
      !CLASSIC.value &&
      ctx.mode === 'move' &&
      (e.key === 'Escape' || e.key.toLowerCase() === 'p') &&
      !e.repeat
    ) {
      e.preventDefault();
      if (e.key === 'Escape' && NEW.stopPlacing()) return;
      NEW.toggleOptions();
    } else if (e.key === 'Escape') cancelAll();
  });
}
