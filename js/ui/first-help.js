// One quiet line the first time someone plays on this device: how to move. It goes away with the first steps and does
// not come back. The whole list is in the pause menu (js/ui/options.js).
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';

const KEY = 'nature-studio:has-moved';
const known = () => {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
};
let line = null,
  off = null,
  from = null,
  way = 0;

export function firstHelp() {
  if (line || known() || ctx.SHOT || document.body.classList.contains('clean')) return;
  const touch = document.documentElement.classList.contains('touch');
  line = document.createElement('div');
  line.id = 'pfirst';
  line.innerHTML = touch
    ? '<span>Walk with your left thumb. Drag anywhere else to look around.</span>'
    : '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>to walk, drag to look around,</span><kbd>Space</kbd><span>to jump</span>';
  document.getElementById('play').append(line);
  off = onFrame(
    'first help',
    () => {
      const b = ctx.mover.body;
      if (ctx.mode !== 'move') {
        stop();
        return;
      }
      if (!b) {
        from = null;
        return;
      }
      if (from && from.b === b) {
        const d = Math.hypot(b.pos.x - from.x, b.pos.z - from.z);
        if (d < 0.5) way += d;
      } // a jump to another place is no walk
      from = { b, x: b.pos.x, z: b.pos.z };
      if (way > 2) {
        try {
          localStorage.setItem(KEY, '1');
        } catch {
          /* private mode: it will be said again */
        }
        line.classList.add('done');
        setTimeout(stop, 600);
        off();
      }
    },
    ORDER.hud,
  );
}
function stop() {
  off?.();
  line?.remove();
  line = off = from = null;
  way = 0;
}
