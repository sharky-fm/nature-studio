// Animal modes: he is a horse, or any other animal of animaJS (vendor/animajs). Two rows in the picker of modes (js/move/modes.js):
// 'horse', and 'animal', "Other animal…", which opens the big list (js/ui/animal-list.js) and is then that animal.
// The rules stay the person's (js/move/rules.js), with the speed and the jump of the animal (the dials of js/move/tuning.js), the
// camera is farther and higher for a big one (js/move/follow.js size), and the figure is js/anim/animal.js. Nothing of it is loaded
// before a row is chosen. ?mode=horse, ?mode=animal&animal=red-fox open the app as one.
//
//   ANIMAL.key     the animal of 'animal' (kept on this device);   ANIMAL.want  the one to be now (null: the person)
//   ANIMAL.state   'off' | 'loading' | 'on';   wantAnimal(m, key)   what choosing one leads to
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { Q } from '../ui/flags.js';
import { MODE, modeOf, registerMode } from './modes.js';

const KEY = 'nature-studio:animal';
export const ANIMAL = { key: null, want: null, state: 'off', figure: null, sculpt: true };
try {
  ANIMAL.key = Q.get('animal') || localStorage.getItem(KEY);
} catch {
  ANIMAL.key = Q.get('animal');
}
const figure = () => import('../anim/animal.js'),
  birds = () => import('./bird-mode.js'), // a bird flies: its own rules while he is one
  smalls = () => Promise.all([import('./insect-mode.js'), import('../anim/insect.js')]).then(([s]) => s), // an insect, a frog, a snail
  tuning = () => import('./tuning.js'),
  list = () => import('../ui/animal-list.js');
let turn = 0,
  flight = null, // js/move/bird-mode.js, once a bird has been one
  small = null, // js/move/insect-mode.js, once a small animal has been one
  opened = false,
  home = null,
  hooked = false;

// how fast and how high: the dials of the person, set to the animal (a sprint of the person is 7.1 m/s). animaJS's dash is a calm
// wild animal getting away (a fox 3 m/s, a hare 4.3); to play, 2.4 times that, at most 14 m/s (a horse, a deer, a wolf flat out),
// at least 1.6 (a frog, a hedgehog). A fast animal also gets there sooner (grip: the push of the feet and the brake).
export function animalDials(a, height) {
  const top = Math.min(14, Math.max(1.6, a.dash * 2.4)),
    speed = top / 7.1;
  return {
    speed,
    jump: Math.min(1.15, Math.max(0.12, height / 1.6)),
    grip: Math.min(2.2, Math.max(1, speed * 1.1)),
  };
}

async function become(m, key) {
  const me = ++turn,
    site = ctx.site;
  const [A, T] = await Promise.all([figure(), tuning()]);
  if (me !== turn) return false;
  const info = A.animalOf(key);
  if (info?.flies || info?.fish) flight ||= await birds();
  if (info?.small) small ||= await smalls();
  if (!info) {
    ANIMAL.want = null;
    m.say(`There is no animal "${key}"`, 3000);
    return false;
  }
  ANIMAL.state = 'loading';
  m.say(`Becoming a ${info.name.toLowerCase()}…`, 0);
  const { makeAnimator } = await import('../anim/interface.js');
  const fig = makeAnimator(info.small ? 'insect' : 'animal', m.group, { key, sculpt: ANIMAL.sculpt });
  const there = await fig.ready;
  if (me !== turn || ctx.site !== site || !m.on || !there) {
    fig.dispose();
    if (me === turn) {
      ANIMAL.state = ANIMAL.figure ? 'on' : 'off';
      if (!there) {
        ANIMAL.want = null;
        m.say(`The ${info.name.toLowerCase()} could not be loaded`, 4000);
      }
    }
    return false;
  }
  unbecome(m, false); // one animal into another: the person's own things stay in home
  if (!home)
    home = {
      animator: m.animator,
      tuning: m.rules.T,
      size: m.rig.chase?.size || 1,
    };
  home.animator.fig.group.visible = false;
  if (home.animator.ghost) home.animator.ghost.group.visible = false;
  m.stopRecord?.(true);
  m.stopReplay?.();
  m.animator = fig;
  m.posed = false;
  fig.fig.group.visible = m.cam !== 'first';
  m.setTuning(T.dialled(animalDials(info, fig.height)));
  if (m.rig.chase) m.rig.chase.size = Math.min(6, Math.max(info.flies || info.fish ? 0.1 : 0.25, fig.span / 1.6));
  ANIMAL.figure = fig;
  ANIMAL.state = 'on';
  m.rules.animal = key; // no tricks, no cliffs, no web line for an animal (js/move/rules.js)
  document.documentElement.classList.add('animal');
  if (m.body) m.pose?.(0, true);
  if (info.flies || info.fish) {
    hook(m);
    if (flight.startBird(m, fig, info) === false) {
      // a fish with no water near: the person again
      ANIMAL.want = null;
      m.say(`There is no water near here for a ${info.name.toLowerCase()}`, 4000);
    }
    return true;
  }
  if (info.small) {
    small.startSmall(m, fig, info);
    hook(m);
    return true;
  }
  m.say(
    `You are a ${info.name.toLowerCase()}${A.hasSculpt(key) ? (fig.sculpt ? ' (the sculpt: M for the plain one)' : ' (M for the sculpt)') : ''}${fig.actions.length ? ' · ' + actHint(fig) : ''}`,
    fig.actions.length ? 5000 : 3500,
  );
  hook(m);
  return true;
}
// back to the person (all of it: when the mode is left); keep: another animal follows at once
function unbecome(m, all = true) {
  const fig = ANIMAL.figure;
  if (fig && flight?.birdOn()?.fig === fig) flight.stopBird(m); // a bird: the person's rules back
  if (fig && small?.smallOn()?.fig === fig) small.stopSmall(m); // a small one: the person's rules and camera back
  if (fig) {
    if (m.animator === fig) m.animator = home?.animator || m.animator;
    fig.dispose();
    ANIMAL.figure = null;
  }
  if (!all || !home) return;
  m.animator = home.animator;
  m.posed = false;
  m.animator.fig.group.visible = m.cam !== 'first';
  m.setTuning(home.tuning);
  if (m.rig.chase) m.rig.chase.size = home.size;
  home = null;
  ANIMAL.state = 'off';
  m.rules.animal = null;
  document.documentElement.classList.remove('animal');
  if (m.body) m.pose?.(0, true);
}
// what is wished (ANIMAL.want) happens once he stands somewhere on the play screen; leaving it makes him the person again for a while
function frame(m) {
  const A = ANIMAL;
  if (A.state === 'loading') return;
  if (A.state === 'on' && (!m.on || !A.want)) {
    turn++;
    unbecome(m);
  } else if (
    A.want &&
    m.on &&
    m.body &&
    (A.state === 'off' || A.figure?.key !== A.want || (A.figure?.canSculpt && A.figure.wantSculpt !== A.sculpt))
  )
    become(m, A.want).catch((e) => {
      console.error(e);
      A.state = A.figure ? 'on' : 'off';
      A.want = null;
    });
}
function hook(m) {
  if (hooked) return;
  hooked = true;
  onFrame('animal', () => frame(m), ORDER.last);
  // M: the sculpt or the plain model, for the twelve that have one
  addEventListener('keydown', (e) => {
    if (
      e.code !== 'KeyM' ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      !m.on ||
      ANIMAL.state !== 'on' ||
      !ANIMAL.figure?.canSculpt
    )
      return;
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    ANIMAL.sculpt = !ANIMAL.sculpt;
  });
  // 1 to 4, standing still: the animal's own actions (js/anim/animal.js actionsOf: alert, graze, rest, a roar, a shake, ...); the same
  // key again, or walking off, ends it. An animal has no tricks (js/move/tricks-ui.js), so the keys are free.
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !/^[1-4]$/.test(e.key)) return;
    if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '') || document.querySelector('#pmodes:not([hidden])'))
      return;
    if (animalAct(m, Number(e.key))) e.preventDefault();
  });
}
// the action of key n (1 to 4) of the animal he is now → true when there is one
export function animalAct(m, n) {
  const fig = ANIMAL.figure;
  if (!m.on || ANIMAL.state !== 'on' || !fig?.actions?.length) return false;
  const pick = fig.actions[n - 1];
  if (!pick) return false;
  const now = fig.act(fig.actor.act === pick[0] ? null : pick[0]);
  m.say(now ? pick[1] : 'Moving on', 1500);
  return true;
}
// "1 Alert · 2 Graze · 3 Rest" for the hint when he becomes one
const actHint = (fig) => fig.actions.map(([, name], i) => `${i + 1} ${name}`).join(' · ');
// be this one (null: the person)
export function wantAnimal(m, key) {
  ANIMAL.want = key;
  hook(m);
  if (!key && ANIMAL.state !== 'off') {
    turn++;
    unbecome(m);
  }
}

const HORSE =
  '<path d="M4 20l1.5-6.5C4 12 3.6 9.6 5 8l3-1.2 3.2-3.3 1 2.2 2.300.6 3.200 4.500-1.400 1.400-3-1.500-1 2.300 1.500 7"/><path d="M8 13.5l-1 6.5M12.500 13.500l.5 6.5"/>'.replace(
    /(\.\d)00/g,
    '$1',
  );
const PAW =
  '<ellipse cx="12" cy="15.5" rx="4" ry="3.300"/><circle cx="6.300" cy="10.500" r="1.700"/><circle cx="10" cy="7" r="1.700"/><circle cx="14" cy="7" r="1.700"/><circle cx="17.700" cy="10.500" r="1.700"/>'.replace(
    /(\.\d)00/g,
    '$1',
  );

registerMode({
  id: 'horse',
  label: 'Horse',
  hint: 'Walk, trot, canter, gallop: the faster you go, the faster his gait',
  icon: HORSE,
  order: 45,
  touch: ['jump', 'crouch'],
  enter(m) {
    wantAnimal(m, 'horse');
  },
  leave(m) {
    wantAnimal(m, null);
  },
});
// the big list; was: the mode to go back to when it is closed without a choice and no animal is on yet
function openList(m, was) {
  list().then(({ openAnimalList }) =>
    openAnimalList({
      chosen: ANIMAL.want || ANIMAL.key,
      pick(key) {
        ANIMAL.key = key;
        try {
          localStorage.setItem(KEY, key);
        } catch {
          /* private mode */
        }
        name(key);
        if (MODE.value === 'animal') wantAnimal(m, key);
      },
      cancel() {
        if (MODE.value === 'animal' && !ANIMAL.want) MODE.set(was && was !== 'animal' ? was : 'run');
      },
    }),
  );
}
const other = registerMode({
  id: 'animal',
  label: 'Other animal…',
  hint: 'A big list: deer, fox, wolf, bear, hare, cat, dog, cow, pig, lizard, snake, the birds (owl, wren, duck, swan, hen…), a bat, fish, and butterflies, bees, beetles, crickets, frogs',
  icon: PAW,
  order: 46,
  touch: ['jump', 'crouch'],
  keep: false,
  enter(m) {
    // the address names one: that one, without the list
    if (!opened && Q.get('mode') === 'animal' && Q.get('animal')) {
      opened = true;
      wantAnimal(m, Q.get('animal'));
      return;
    }
    opened = true;
    openList(m, MODE.before);
  },
  // chosen again while one is on: the list, to change
  again(m) {
    openList(m, null);
  },
  leave(m) {
    wantAnimal(m, null);
  },
});
void other;
// the row stays "Other animal…" (choosing it again opens the list); what he is now is said under it and on the button at the top
async function name(key) {
  const A = await figure(),
    a = A.animalOf(key),
    o = modeOf('animal');
  if (!a || !o) return;
  o.now = a.name;
  o.hint = `Now: ${a.name}. Choose this again for the list of all animals`;
  const b = typeof document !== 'undefined' && document.querySelector('#pMode span');
  if (b && MODE.value === 'animal') b.textContent = a.name;
}
if (ANIMAL.key) name(ANIMAL.key);
