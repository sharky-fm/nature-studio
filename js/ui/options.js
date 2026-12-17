// The sheet behind the pause button of Play. The game stands still while it is open.
// Rows of registerFlag({ where: 'move' }) (js/ui/flags.js) are drawn under "Movement" in the order they were registered, and
// drawn again after every change, because some are only there for some choices (their `when`).
import { ctx } from '../ctx.js';
import { NEW, renderFlagRows } from './flags.js';
import { ICONS as I } from '../icons.js';
import { GRAVITY_PRESETS } from '../move/common.js';
import { fillRanges, keyList } from './panels/views.js';
import { setMode } from './mode.js';
import { $, toast } from './dom.js';
import { onFrame, ORDER } from '../loop.js';

const KEYS = [
  ['W A S D', 'Walk'],
  ['W twice', 'Jog: press it twice quickly and hold'],
  ['Shift', 'Run, as long as you hold it'],
  [
    'Space',
    'Jump: tap for a small one, hold for a big one. At a log or a rock: over it, or up. High in a fall: the parachute',
  ],
  ['Under a parachute', 'A and D turn, W faster, S brake, Space flare to land soft, G let go'],
  ['E', 'Grab a rope, a trunk or an edge; again to let go'],
  ['C', 'Crouch and crawl. While running: slide. Just before you land: roll'],
  ['Run, jump, C', 'Dive: a flip onto your back into the slide. C again, or 1 to 4: land in that breakdance move'],
  ['Tab', 'Choose how to move'],
  ['F', 'Spider and gibbon: hold it to swing'],
  ['E and C', 'On skates: turn round, and tuck'],
  ['1 to 0', 'Breakdance: one move each'],
  ['Drag', 'Look around'],
  ['V', 'First person, and back'],
  ['R', 'The course from the start'],
  ['M', 'Sound off and on'],
  ['Esc or P', 'Pause'],
];
const TOUCH = [
  ['Left thumb', 'A small push walks, further jogs, all the way runs'],
  ['Jump', 'Tap for a small one, hold for a big one. At a log or a rock: over it, or up'],
  ['Grab', 'A rope, a trunk or an edge; again to let go'],
  ['Crouch', 'Hold to crawl. While running: slide. Just before you land: roll. In a running jump: dive onto your back'],
  ['Jump, high up', 'Falling from high up: the parachute. Under it: the flare'],
  ['Pump', 'On a rope: hold it through the bottom of the swing'],
  ['Swing', 'Spider: hold it among tall trees. Gibbon: hold it and push the stick, let go to fly'],
  ['Turn', 'On skates: round to go backward, and back again'],
  ['Drag', 'Anywhere else: look around'],
];
// the gamepad: from the one table of js/move/devices/map.js; all of it on the card (Controllers > Controller help, or View + Menu)
const PAD = [
  ['Left stick', 'A small push walks, further jogs, all the way runs'],
  ['Right stick', 'Look around'],
  ['A', 'Jump: tap or hold'],
  ['X', 'Grab, let go'],
  ['B', 'Crouch, slide, roll'],
  ['RT or LB', 'Run'],
  ['Y or LT', 'Pump on a rope'],
  ['Cross', 'Tricks in the air, sliding, in the water'],
  ['RB', 'Skydive'],
  ['View, Menu', 'Ways to move, pause'],
];
const PICTURE = new Set(['leaves', 'sound', 'weather', 'wildlife']); // rows the Play screen asked for that are not about how you move

let sheet = null,
  m = null;
export const optionsOpen = () => !!sheet && !sheet.hidden;

export function openOptions(mover = ctx.mover) {
  m = mover;
  if (!m.on) return;
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.id = 'opts';
    sheet.hidden = true;
    sheet.innerHTML = `<div class="box" role="dialog" aria-label="Paused" tabindex="-1"><header><h2>Paused</h2><button id="oGo" class="go">${I.play}<span>Resume</span></button></header><div class="roll"></div></div>`;
    sheet.addEventListener('pointerdown', (e) => {
      if (e.target === sheet) closeOptions();
    });
    sheet.querySelector('#oGo').onclick = closeOptions;
    const roll = sheet.querySelector('.roll');
    roll.addEventListener('scroll', more, { passive: true });
    new ResizeObserver(more).observe(roll);
    roll.addEventListener('change', (e) => {
      if (e.target.dataset.flag) setTimeout(refreshOptions);
    });
    document.body.append(sheet);
    addEventListener(
      'keydown',
      (e) => {
        // the game's keys rest; Esc and P close, also from inside a row
        if (!optionsOpen()) return;
        const k = e.key.toLowerCase(),
          typing = e.target.matches?.('input[type=text], input[type=number]');
        if (k === 'escape' || (k === 'p' && !typing && !e.ctrlKey && !e.metaKey)) {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) closeOptions();
        } else if (!e.target.closest?.('input, select')) e.stopPropagation();
      },
      true,
    );
  }
  m.paused = true;
  m.pad.keys.clear();
  sheet.hidden = false;
  document.body.classList.add('paused');
  refreshOptions();
  sheet.querySelector('.roll').scrollTop = 0;
  more();
  sheet.firstChild.focus({ preventScroll: true });
}
// is there more below? the end of the sheet fades then
function more() {
  const r = sheet.querySelector('.roll');
  r.classList.toggle('more', r.scrollTop + r.clientHeight < r.scrollHeight - 6);
}
export function closeOptions() {
  if (!optionsOpen()) return;
  sheet.hidden = true;
  document.body.classList.remove('paused');
  document.activeElement?.blur?.();
  if (m) {
    m.paused = false;
    m.pad.keys.clear();
    for (const k of Object.keys(m.pad.pressed)) m.pad.pressed[k] = false;
  }
}
export const toggleOptions = () => (optionsOpen() ? closeOptions() : openOptions());
// "Start somewhere else" was pressed and nothing was chosen yet: Esc stays where you are. true = there was something to stop.
// Walking on says the same: after WALKED m it stops by itself.
const WALKED = 2;
let unwatch = null;
function startPlacing() {
  const touch = document.documentElement.classList.contains('touch'),
    from = m.body?.pos.clone();
  m.placing = true;
  m.say('');
  toast(
    touch ? 'Tap where you want to stand' : 'Click where you want to stand',
    3.6e6,
    from ? ['Stay here', stopPlacing] : null,
  );
  unwatch?.();
  unwatch = onFrame(
    'start somewhere else',
    () => {
      if (m.placing && from && m.body && Math.hypot(m.body.pos.x - from.x, m.body.pos.z - from.z) > WALKED)
        m.placing = false;
      if (!m.placing) {
        $('toast').style.display = 'none';
        unwatch();
        unwatch = null;
      }
    },
    ORDER.hud,
  );
}
export function stopPlacing() {
  const M = ctx.mover;
  if (!M.placing || !M.body) return false;
  M.placing = false;
  M.say('You stay here', 1500);
  $('toast').style.display = 'none';
  return true;
}

// Play together: only where a server offers rooms
const touch = () => document.documentElement.classList.contains('touch');
let rooms = null,
  listening = false;
async function together(el) {
  const N = NEW.TOGETHER,
    T = N.T;
  if (!listening) {
    listening = true;
    N.onChange(() => {
      const e = document.getElementById('oTogether');
      if (e && optionsOpen() && document.activeElement?.id !== 'oName') together(e);
    });
  }
  rooms ??= await N.offered();
  if (!rooms && T.state === 'off') return;
  const esc = m.api.esc,
    on = T.state !== 'off';
  el.hidden = false;
  el.innerHTML = `<h3>Play together</h3><label class="ctl"><span>Your name</span><input type="text" id="oName" maxlength="18" autocomplete="off" placeholder="Somebody"></label>${
    on
      ? `<div class="who"><span>You</span>${N.people()
          .map(
            (o) =>
              `<button data-who="${o.id}" style="--c:${N.SHIRTS[o.slot % N.SHIRTS.length]}" title="Go to ${esc(o.name)}">${esc(o.name)}${o.here ? '' : `<small>${esc(o.place || 'another place')}</small>`}</button>`,
          )
          .join(
            '',
          )}</div><p class="dim">${T.state === 'in' ? (T.others.size ? 'Choose a name to go there.' : 'Nobody else is here yet. Send them the link.') : 'Connecting…'}</p><div class="acts"><button id="oLink">${navigator.share && touch() ? 'Send the link' : 'Copy the link'}</button>${T.state === 'in' ? '<button id="oBattle">Breakdance battle here</button>' : ''}<button id="oLeave">Leave the room</button></div>`
      : '<div class="acts"><button id="oRoom">Make a room</button></div><p class="dim">Whoever opens the link sees you run and swing, and you them.</p>'
  }`;
  const name = el.querySelector('#oName');
  name.value = T.name;
  name.onchange = () => N.setName(name.value);
  name.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') name.blur();
  };
  const b = (id, fn) => {
    const e = el.querySelector(id);
    if (e) e.onclick = fn;
  };
  b('#oRoom', () => N.join());
  b('#oLeave', () => N.leave());
  b('#oBattle', () => {
    closeOptions();
    N.battle().then((B) => B.openHere()); // a cypher where you stand (js/net/battle.js)
  });
  for (const e of el.querySelectorAll('[data-who]'))
    e.onclick = () => {
      closeOptions();
      N.visit(+e.dataset.who);
    };
  b('#oLink', async (e) => {
    if (navigator.share && touch()) {
      navigator.share({ title: 'Nature Studio', url: N.link() }).catch(() => {}); // closed again without choosing
      return;
    }
    try {
      await navigator.clipboard.writeText(N.link());
      e.target.textContent = 'Copied';
    } catch {
      e.target.textContent = N.link();
    }
  });
}
const seg = (name, list, on, attr) =>
  `<div class="ctl seg"><span>${name}</span><div role="group" aria-label="${name}">${list.map(([words, v]) => `<button data-${attr}="${v}" class="${on(v) ? 'on' : ''}" aria-pressed="${!!on(v)}">${words}</button>`).join('')}</div></div>`;
export function refreshOptions() {
  if (!optionsOpen()) return;
  const esc = m.api.esc,
    d = m.api.design(),
    runs = d.runs || [],
    has = !!m.coursePts(),
    best = d.course?.best || [],
    touch = document.documentElement.classList.contains('touch');
  const box = sheet.querySelector('.roll'),
    y = box.scrollTop,
    focus = box.contains(document.activeElement) && document.activeElement.dataset.flag;
  box.innerHTML = `
    <div class="acts">${has ? `<button data-do="run">${I.course}<span>${m.run && !m.run.done ? 'Restart the course' : 'Run the course'}</span></button>` : `<button data-do="demo">${I.course}<span>Run the demo course</span></button>`}<button data-do="learn">${I.help || ''}<span>Show me how to play</span></button><button data-do="place">${I.focus}<span>Start somewhere else</span></button><button data-do="design">${I.design}<span>Back to design</span></button></div>
    ${best.length ? `<p class="dim">Best times: ${best.map((r) => r.time.toFixed(1) + ' s').join(', ')}</p>` : ''}
    <section id="oTogether" hidden></section>
    <section><h3>Movement</h3><div id="oMove"></div>${seg('Gravity', GRAVITY_PRESETS, (v) => Math.abs(m.gf - v) < 0.005, 'g')}</section>
    <section id="oDevices" hidden></section>
    <section><h3>Controls</h3><div class="two">${touch ? keyList(TOUCH) : keyList(KEYS)}<div><h4>Gamepad</h4>${keyList(PAD)}</div></div></section>
    <section><h3>Camera</h3>${seg(
      'View',
      [
        ['Behind you', 'follow'],
        ['First person', 'first'],
      ],
      (v) => (m.cam === 'first') === (v === 'first'),
      'cam',
    )}<label class="ctl"><span>Turns with you</span><input type="checkbox" id="oAuto" ${m.autoCam ? 'checked' : ''}></label></section>
    <section><h3>Picture and sound</h3><div id="oMore"></div><div id="oSet"></div></section>
    <section><h3>Courses and runs</h3>
      <div class="acts">${has ? '<button data-do="demo">Demo course</button>' : ''}<button data-do="make">Course through my design</button>${best.length ? '<button data-do="forget">Forget the best times</button>' : ''}${m.rec && !m.run ? '<button data-do="stop">Stop and keep the run</button>' : '<button data-do="rec">Record a run</button>'}${m.replay ? '<button data-do="noghost">Stop the replay</button>' : ''}</div>
      ${
        runs.length
          ? runs
              .slice()
              .reverse()
              .map(
                (r) =>
                  `<div class="run"><span>${esc(r.name)}<small>${(r.duration || 0).toFixed(1)} s, ${(r.stats?.distance || 0).toFixed(0)} m</small></span><button data-play="${esc(r.id)}">Replay</button><button class="square" data-drop="${esc(r.id)}" title="Delete" aria-label="Delete this run">${I.trash}</button></div>`,
              )
              .join('')
          : '<p class="dim">No recorded runs yet. A recorded run can be watched again from any side.</p>'
      }</section>
    <p class="dim small">This is a game. It says nothing about what a real body, branch or rope would do there.</p>`;
  renderFlagRows(box.querySelector('#oMove'), 'move', (f) => !PICTURE.has(f.name));
  renderFlagRows(box.querySelector('#oMore'), 'move', (f) => PICTURE.has(f.name));
  renderFlagRows(box.querySelector('#oSet'), 'settings', (f) => !PICTURE.has(f.name));
  together(box.querySelector('#oTogether'));
  if (ctx.devices)
    import('../move/devices/devices-ui.js').then(
      (U) => optionsOpen() && U.fillControllers(box.querySelector('#oDevices'), ctx.devices),
    ); // gamepads, a joystick, MIDI pads
  fillRanges(box);
  box.scrollTop = y;
  more();
  if (focus) box.querySelector(`[data-flag="${focus}"]`)?.focus({ preventScroll: true });

  const DO = {
    run: () => {
      closeOptions();
      m.startCourse();
    },
    demo: () => {
      closeOptions();
      m.api.demo?.();
    },
    make: () => {
      if (m.api.makeCourse?.()) {
        closeOptions();
        m.startCourse();
      }
    },
    learn: () => {
      closeOptions();
      NEW.replayIntro();
    },
    place: () => {
      closeOptions();
      startPlacing();
    },
    design: () => {
      closeOptions();
      setMode('design');
    },
    rec: () => {
      closeOptions();
      m.startRecord();
    },
    stop: () => {
      m.stopRecord();
      refreshOptions();
    },
    noghost: () => {
      m.stopReplay();
      refreshOptions();
    },
    forget: () => {
      d.course.best = [];
      m.api.commit();
      refreshOptions();
    },
  };
  const on = (sel, fn) => {
    for (const b of box.querySelectorAll(sel)) b.onclick = () => fn(b.dataset);
  };
  on('[data-do]', (a) => DO[a.do]());
  on('[data-g]', (a) => {
    m.setGravity(+a.g);
    refreshOptions();
  });
  on('[data-cam]', (a) => {
    m.setCam(a.cam);
    refreshOptions();
  });
  on('[data-play]', (a) => {
    closeOptions();
    m.playRun(a.play);
  });
  on('[data-drop]', (a) => {
    d.runs = runs.filter((r) => r.id !== a.drop);
    if (m.replay?.run.id === a.drop) m.stopReplay();
    m.api.commit();
    refreshOptions();
  });
  box.querySelector('#oAuto').onchange = (e) => {
    m.autoCam = e.target.checked;
  };
}
