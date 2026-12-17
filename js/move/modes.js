// The ways to move: on foot, spider mode, and whatever else registers itself. One is on at a time; the button at the top of the
// play screen (js/move/play-hud.js) opens the picker, ?mode=<id> opens the app in one, and the last one is remembered on this device.
//
//   registerMode({ id: 'blade', label: 'Rollerblades', hint: 'one line about the controls', icon: '<path ...>', order: 50,
//                  enter(mover) {}, leave(mover) {}, touch: ['jump', 'crouch'] })
//   MODE.value   the id that is on;   MODE.set(id);   onMode((id, before) => ...)   called after the change
// enter and leave do the rest themselves: another figure, other rules (a body state of their own, hung into js/move/rules.js as
// js/move/web.js is), what is shown in the world. They get the Mover, must be quick, and leave() undoes all of enter().
// again(mover): it is chosen while it is on (the animals open their list again). now: what it is at the moment, said on the button.
// swing: true: it has the Swing button (hold mWeb, F, RT).   keep: false: not remembered for the next visit (its trees take seconds to grow).
// touch: which of the round buttons the mode wants besides its own: 'jump' 'crouch' 'act' (default: all three).
import { Q } from '../ui/flags.js';

const KEY = 'nature-studio:mode',
  modes = new Map(),
  ears = new Set();
let mover = null,
  want = null;
export const ICONS = {
  run: '<circle cx="14" cy="4.5" r="1.8"/><path d="M6 12l3.5-4 4 1 2 3.500 3 1M11.500 9l-1.500 5 3.500 3 .5 4.500M10 14l-2 3.500-4 .5"/>'.replace(
    /(\.\d)0+/g,
    '$1',
  ),
  web: '<path d="M12 2v20M2 12h20M5 5l14 14M19 5L5 19"/><path d="M12 7.5L8.8 8.8 7.5 12l1.3 3.2L12 16.5l3.2-1.3L16.5 12l-1.3-3.2z"/>',
};
export function registerMode(o) {
  if (modes.has(o.id)) throw new Error(`mode ${o.id} is there twice`);
  modes.set(o.id, { order: 50, touch: ['jump', 'crouch', 'act'], ...o });
  if (mover && want === o.id) MODE.set(o.id);
  return o;
}
export const modeList = () => [...modes.values()].sort((a, b) => a.order - b.order);
export const modeOf = (id) => modes.get(id);
export const onMode = (fn) => {
  ears.add(fn);
  return () => ears.delete(fn);
};
export const MODE = {
  value: 'run',
  set(id) {
    if (!modes.has(id) || !mover) return;
    if (id === this.value) return void modes.get(id).again?.(mover); // chosen again: a mode with more in it shows it (js/move/animal-mode.js: the list)
    const before = this.value;
    modes.get(before).leave?.(mover);
    this.value = id;
    this.before = before; // what it was: a mode that may be called off (js/move/animal-mode.js) goes back to it
    want = null;
    mover.ring?.cut();
    modes.get(id).enter?.(mover);
    if (modes.get(id).keep !== false)
      try {
        localStorage.setItem(KEY, id);
      } catch {
        /* private mode */
      }
    for (const fn of ears) fn(id, before);
  },
};
// called once, when the Mover and its screen are there
export function startModes(m) {
  mover = m;
  let kept = null;
  try {
    kept = localStorage.getItem(KEY);
  } catch {
    /* private mode */
  }
  want = Q.get('mode') || (Q.get('gibbon') === '1' ? 'gibbon' : kept);
  if (want && modes.has(want)) MODE.set(want);
}

registerMode({
  id: 'run',
  label: 'On foot',
  hint: 'Run, jump, vault, climb. Push against a cliff to climb it',
  icon: ICONS.run,
  order: 0,
});
registerMode({
  id: 'spider',
  label: 'Spider',
  hint: 'Hold Swing (F) among tall trees or cliffs, let go to fly. Run straight at a cliff to go up it',
  icon: ICONS.web,
  order: 10,
  swing: true,
  enter(m) {
    m.pad.spider = true;
  },
  leave(m) {
    m.pad.spider = false;
    m.pad.input.web = false;
  },
});
// Breakdance: everything of it is loaded the first time it is chosen (js/move/break-mode.js)
const dance = () => import('./break-mode.js');
registerMode({
  id: 'break',
  label: 'Breakdance',
  hint: 'Open a kind on the right, tap a move, then another: he flows on',
  icon: '<path d="M3 5l7 10 2 4M12 15l9-8M7 20h9M12 19l3 1"/><circle cx="6" cy="18.5" r="1.8"/>',
  order: 30,
  touch: ['jump'],
  enter(m) {
    dance().then((o) => {
      if (MODE.value === 'break') o.enter(m);
    });
  },
  leave() {
    dance().then((o) => o.leave());
  },
});
// The Move Library: every move he has, to play with on a floor of its own (js/move/library-mode.js, the part parts/library); loaded the first time
const library = () => import('./library-mode.js');
registerMode({
  id: 'library',
  label: 'Move library',
  hint: 'Every move he has, by kind: play one slowly, turn round him, chain moves, keep favourites',
  icon: '<path d="M4 4.5h4.500v15H4zM10.500 4.5H15v15h-4.500z"/><path d="M16.700 5.300l3.800 13.800"/>'.replace(
    /(\.\d)00/g,
    '$1',
  ),
  order: 31,
  touch: [],
  enter(m) {
    library().then((o) => {
      if (MODE.value === 'library') o.enter(m);
    });
  },
  leave() {
    library().then((o) => o.leave());
  },
});
