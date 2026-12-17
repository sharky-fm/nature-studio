// Squirrel mode: one big oak, and he is a squirrel on it. This file is the switch and loads nothing heavy: the tree begins to grow (a worker, 5 to 8 s) when the picker of modes is opened or the
// address says ?mode=squirrel; everything else (rules, lens, figure, acorns, lessons) is in js/move/squirrel-stage.js and comes with the first time.
//
//   SQUIRREL.state   'off' | 'growing' (the wait is on the screen, the person goes on as he was) | 'on' | 'leaving' (the lens flies back)
//   SQUIRREL.seen    another player is one, and his tree stands here for him (js/net/their-trees.js): it is kept;   SQUIRREL.spare()  he is not any more
//   SQUIRREL.stage   what js/move/squirrel-stage.js made of it while it is on;   SQUIRREL.grow()  the tree now, for who knows it will be wanted
// Going to the design screen or to another place ends it; the mode stays chosen and begins again on foot.
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { Q } from '../ui/flags.js';
import { registerMode, MODE } from './modes.js';

export const SQUIRREL = {
  state: 'off',
  stage: null,
  tree: null,
  wanted: false,
  seen: false,
  grow,
  spare: () => later(5000),
};
let hooked = false,
  mover = null,
  turn = 0,
  spare = 0,
  card = null;
const module = () => import('./squirrel-stage.js');

// the tree of this site: one promise, kept until the mode is left
function grow() {
  const site = ctx.site;
  if (!site?.trees) return null;
  if (SQUIRREL.tree?.site !== site) {
    drop();
    const t = (SQUIRREL.tree = { site, T: null, ready: null });
    t.ready = module()
      .then((s) => s.growTree(site))
      .then((T) => {
        if (SQUIRREL.tree !== t) {
          T.dispose();
          return null;
        }
        return (t.T = T);
      })
      .catch((e) => {
        console.warn('squirrel: ' + e.message);
        if (SQUIRREL.tree === t) SQUIRREL.tree = null;
        return null;
      });
  }
  return SQUIRREL.tree.ready;
}
// a tree that nobody has used yet stays for a while: he may come back at once
function later(ms) {
  clearTimeout(spare);
  spare = setTimeout(() => {
    if (!SQUIRREL.wanted && !SQUIRREL.seen && SQUIRREL.state === 'off') drop();
  }, ms);
}
function wait(S, m) {
  card?.();
  const off = S.waiting(m);
  return (card = () => {
    off();
    card = null;
  });
}
function drop() {
  const t = SQUIRREL.tree;
  SQUIRREL.tree = null;
  t?.T?.dispose();
}

async function begin(m) {
  const me = ++turn,
    site = ctx.site;
  SQUIRREL.state = 'growing';
  const S = await module();
  if (me !== turn) return;
  const off = wait(S, m),
    T = await grow(),
    figure = T && me === turn ? await S.figureFor(m, T) : null;
  if (me === turn) off();
  if (me !== turn || ctx.site !== site || !SQUIRREL.wanted || !m.on || !m.body) {
    figure?.dispose?.();
    if (me === turn) SQUIRREL.state = 'off';
    return;
  }
  if (!T) {
    SQUIRREL.state = 'off';
    SQUIRREL.wanted = false;
    m.say('The tree could not be grown here', 4000);
    MODE.set('run');
    return;
  }
  SQUIRREL.stage = new S.Stage(m, T, figure, site);
  SQUIRREL.state = 'on';
}
// fly: back to the person in one move of the lens; else at once
function end(fly) {
  turn++;
  card?.();
  const G = SQUIRREL.stage;
  if (SQUIRREL.state === 'off') return;
  if (!G) {
    SQUIRREL.state = 'off';
    return;
  }
  const done = () => {
    if (SQUIRREL.stage === G) SQUIRREL.stage = null;
    SQUIRREL.state = 'off';
    if (!SQUIRREL.wanted && !SQUIRREL.seen) drop();
  };
  if (SQUIRREL.state === 'leaving') {
    if (!fly) {
      G.gone();
      done();
    }
    return;
  }
  SQUIRREL.state = 'leaving';
  G.leave(fly, done);
}
function frame(dt) {
  const m = mover,
    s = SQUIRREL,
    here = m.on && !!m.body && !!ctx.site?.trees;
  if (s.stage && (s.stage.site !== ctx.site || !m.on)) end(false);
  if (s.tree && s.tree.site !== ctx.site) drop();
  if (s.wanted && here && s.state === 'off')
    begin(m).catch((e) => {
      console.error(e);
      s.state = 'off';
      s.wanted = false;
    });
  s.stage?.frame(dt);
}
function hook(m) {
  mover = m;
  if (!hooked) {
    hooked = true;
    onFrame('squirrel', frame, ORDER.camera + 1);
  }
} // right after the app's own controls have put the camera somewhere

registerMode({
  id: 'squirrel',
  label: 'Squirrel',
  hint: 'Run up the big oak, leap from limb to limb',
  order: 40,
  touch: ['jump'],
  icon: '<path d="M8 20.500c-3.800-1-5.700-4.200-5-7.800.7-3.900 4.200-5.200 5.400-8 2.700 2.200 3.200 5.400 1.500 8"/><path d="M9.500 13.500c1.800-2.200 3.700-3.300 5.700-3.600.2-2 1.400-3.400 2.900-3.900l.6-1.700 1 1.900c1.200.8 1.900 2 1.800 3.500-1.200.9-2.300 1.300-3.500 1.400 .3 3-.6 5.300-2.600 7.200l1.900 2.200H9.700c-1.800-1.700-1.800-4.400-.2-7z"/>'.replace(
    /(\.\d)00/g,
    '$1',
  ),
  enter(m) {
    SQUIRREL.wanted = true;
    hook(m);
  },
  leave() {
    SQUIRREL.wanted = false;
    end(true);
    if (SQUIRREL.state === 'off') later(60000);
  },
});
// somebody looks at the ways to move: he may want this one
if (typeof document !== 'undefined') {
  const soon = () => {
    const c = navigator.connection;
    if (ctx.mode === 'move' && MODE.value !== 'squirrel' && !c?.saveData) {
      grow();
      later(120000);
    }
  }; // not wanted after all: it goes again
  document.addEventListener(
    'click',
    (e) => {
      if (e.target.closest?.('#pMode')) soon();
    },
    { capture: true },
  );
  addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Tab' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) soon();
    },
    { capture: true },
  );
  if (Q.get('mode') === 'squirrel') {
    const t = setInterval(() => {
      if (ctx.site?.trees) {
        clearInterval(t);
        grow();
      }
    }, 200);
  }
}
