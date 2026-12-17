// The front door: the app opens on your feet, beside the creek, at the start of a short course. The first time a few lines
// teach the moves one at a time, each when it is needed; after that the course and its clock are just there.
//   plain address            this (js/boot.js asks introWanted())
//   ?intro=1  ?intro=0       always, never (then it opens on the design screen, as any address with ?site=, ?design= ... does)
//   ?weather=rain             (and ?touch, ?quality, ?profile, ?room) ask for nothing else: the front door, in that weather
// The course is a design like any other (designs/intro.json), but it never replaces a working design: ctx.guest holds it while
// it is open, nothing is saved, and going to Design brings back what was there.
import { ctx } from '../ctx.js';
import { fetchJSON } from '../util.js';
import { normalizeScene, newScene } from '../scene-format.js';
import { applySettings, resetHistory } from '../design/edits.js';
import { rebuildAll } from '../design/components.js';
import { refreshTrees } from '../world/trees.js';
import { setMode } from './mode.js';
import { Q } from './flags.js';
import { MODE } from '../move/modes.js';

const KEY = 'nature-studio:intro-done',
  FILE = 'designs/intro.json';
const seen = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};
const keep = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* private mode */
  }
};
const hashSite = () => new URLSearchParams(location.hash.slice(1)).get('site');

// → null, or where to begin: { file } the course, or { site } another place that was open last time, on foot there
export function introWanted() {
  if (Q.has('intro')) return Q.get('intro') === '0' ? null : { file: FILE };
  if ([...Q.keys()].some((k) => !['touch', 'quality', 'profile', 'room', 'weather'].includes(k))) return null; // an address that asks for something gets that
  return { file: FILE, site: hashSite() };
}
export async function introDesign() {
  try {
    return await fetchJSON(FILE);
  } catch (e) {
    console.warn('intro: ' + e.message);
    return null;
  }
}

function put(scene) {
  ctx.design = scene;
  scene.site = ctx.site.name;
  applySettings();
  ctx.sel = { trees: [], comp: null, obs: null, course: null };
  refreshTrees();
  rebuildAll();
  resetHistory();
}
// the site is open: lay the course out and stand at its start
export function beginIntro(raw, { teach = !seen() } = {}) {
  const { scene } = normalizeScene(raw, new Set(ctx.site.trees.keys()));
  if (!scene || raw.site !== ctx.site.name) {
    setMode('move');
    return false;
  }
  if (teach) MODE.set('run');
  ctx.guest ||= { back: ctx.design };
  put(scene);
  setMode('move');
  ctx.mover.rebuildWorld();
  ctx.mover.startCourse();
  lookAcross();
  if (teach) {
    ctx.mover.run = null;
    ctx.mover.stopRecord(true);
    start();
  }
  return true;
}
// The first picture: over the water, then the view comes round behind him. Any push of the stick or a drag brings it home at once.
const ACROSS = -1.05,
  HOLD = 1.3,
  ROUND = 2.6; // rad (the creek is on his right), s
function lookAcross() {
  const m = ctx.mover,
    F = m.rig.chase;
  if (!F?.on || m.cam === 'first' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const home = F.az,
    drag = m.rig.lastOrbit;
  let t = 0,
    last = performance.now();
  const at = () => {
    const u = Math.min(1, Math.max(0, (t - HOLD) / ROUND)),
      s = u * u * u * (u * (6 * u - 15) + 10);
    F.az = home + ACROSS * (1 - s);
    return u < 1;
  };
  at();
  const step = (now) => {
    if (!m.on || m.rig.chase !== F || m.rig.lastOrbit > drag) return;
    const w = m.pad.wish();
    if (!m.paused) t += Math.min(0.1, Math.max(0, now - last) / 1000) * (w.mag > 0.05 ? 7 : 1);
    last = now;
    if (w.mag > 0.05) t = Math.max(t, HOLD);
    if (at()) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// from js/ui/mode.js, when the design screen comes: the working design of this place again
export function leaveIntro() {
  stop();
  if (!ctx.guest) return;
  const g = ctx.guest;
  ctx.guest = null;
  ctx.mover.run = null;
  put(g.back || newScene(ctx.site.name));
}
export async function replayIntro() {
  if (!ctx.guest) {
    location.href = location.pathname + '?intro=1';
    return;
  }
  beginIntro(await introDesign(), { teach: true });
}

// ---------------------------------------------------------------- the lessons
// when(m, S): learnt. S = { t: seconds in this lesson, way: metres moved in it, turned: radians the view turned, saw: events since it began }
const STEPS = [
  {
    head: 'Walk along the creek',
    touch: 'Push the stick on the left. All the way is a run.',
    keys: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to move, <kbd>Shift</kbd> to run.',
    when: (m, S) => S.way > 5,
  },
  {
    head: 'Look around',
    touch: 'Drag anywhere on the picture.',
    keys: 'Drag with the mouse.',
    when: (m, S) => S.turned > 0.5 || S.way > 14 || S.t > 12,
  },
  {
    head: 'Run at the log',
    touch: 'Run straight at it, or tap Jump just before it.',
    keys: 'Run straight at it, or press <kbd>Space</kbd> just before it.',
    when: (m, S) => S.saw.has('vault') || S.past > 10,
  },
  {
    head: 'Up onto the boulder',
    touch: 'Run to the big rock and tap Jump in front of it.',
    keys: 'Run to the big rock and press <kbd>Space</kbd> in front of it.',
    when: (m, S) => S.saw.has('ledge') || S.past > 25,
  },
  {
    head: 'Under the branch',
    touch: 'Hold Crouch. Running, he slides.',
    keys: 'Hold <kbd>C</kbd>. Running, he slides.',
    when: (m, S) => S.saw.has('low') || S.past > 33,
  },
  {
    head: 'Now swing',
    touch: 'Tap <b>On foot</b> at the top and choose <b>Spider</b>.',
    keys: 'Click <b>On foot</b> at the top and choose <b>Spider</b>.',
    when: () => MODE.value === 'spider',
    lit: 'pMode',
  },
  {
    head: 'Hold to swing',
    touch: 'Hold <b>Swing</b> and steer with the stick. Let go to fly.',
    keys: 'Hold <kbd>F</kbd> and steer with <kbd>A</kbd><kbd>D</kbd>. Let go to fly.',
    when: (m, S) => S.swings >= 2,
    lit: 'mWeb',
  },
];
let T = null;
function start() {
  stop();
  const m = ctx.mover,
    box = document.createElement('div');
  box.id = 'pteach';
  box.setAttribute('aria-live', 'polite');
  box.innerHTML = '<div class="dots"></div><b></b><p></p><button id="pSkip">Skip</button>';
  m.ui.dom.append(box);
  document.documentElement.classList.add('teaching');
  T = { box, i: -1, off: m.rules.events.on('*', (e) => hear(e)), S: null, done: false, timer: setInterval(tick, 100) };
  box.querySelector('#pSkip').onclick = () => {
    if (T?.done) return explore();
    keep();
    stop();
    ctx.mover.startCourse();
  };
  next();
}
function stop() {
  if (!T) return;
  clearInterval(T.timer);
  T.off();
  T.box.remove();
  light(null);
  document.documentElement.classList.remove('teaching');
  T = null;
}
function light(id) {
  for (const e of document.querySelectorAll('#play .teach')) e.classList.remove('teach');
  if (id) document.getElementById(id)?.classList.add('teach');
}
const view = () =>
  Math.atan2(ctx.camera.position.x - ctx.controls.target.x, ctx.camera.position.z - ctx.controls.target.z);
function along() {
  const c = ctx.design.course?.start,
    b = ctx.mover.body;
  if (!c || !b) return 0;
  const a = (c.heading * Math.PI) / 180;
  return (b.pos.x - c.at[0]) * Math.sin(a) + (-b.pos.z - c.at[1]) * Math.cos(a);
} // metres past the start pad
function next() {
  T.i++;
  const s = STEPS[T.i],
    box = T.box,
    b = ctx.mover.body;
  if (!s) return finish();
  T.S = {
    t: 0,
    way: 0,
    turned: 0,
    swings: 0,
    past: along(),
    saw: new Set(),
    at: b && b.pos.clone(),
    az: view(),
    hand: ctx.mover.rig.lastOrbit,
  };
  box.classList.remove('in');
  void box.offsetWidth;
  box.classList.add('in');
  box.querySelector('.dots').innerHTML = STEPS.map(
    (_, k) => `<i class="${k < T.i ? 'was' : k === T.i ? 'now' : ''}"></i>`,
  ).join('');
  box.querySelector('b').textContent = s.head;
  T.touch = null;
  words();
  light(s.lit);
}
function words() {
  const t = document.documentElement.classList.contains('touch'),
    s = STEPS[T.i];
  if (t === T.touch || !s) return;
  T.touch = t;
  T.box.querySelector('p').innerHTML = t ? s.touch : s.keys;
}
function hear(e) {
  const S = T?.S;
  if (!S) return;
  if (e.type === 'vault') S.saw.add('vault');
  if (e.type === 'grab' && e.what === 'ledge' && (e.up ?? 1) > 0.6) S.saw.add('ledge');
  if ((e.type === 'slide' && e.on === true) || (e.type === 'crouch' && e.on)) S.saw.add('low');
  if (e.type === 'web' && e.on) S.swings++;
}
function tick() {
  const m = ctx.mover;
  if (!T || T.done || m.paused || !m.body || m.rules.squirrel) return;
  const S = T.S,
    b = m.body;
  S.t += 0.1;
  words();
  if (S.at) {
    const d = Math.hypot(b.pos.x - S.at.x, b.pos.z - S.at.z);
    S.way += d < 5 ? d : 0;
    S.at.copy(b.pos);
  }
  S.past = along();
  const a = view(),
    d = Math.atan2(Math.sin(a - S.az), Math.cos(a - S.az));
  S.az = a;
  if (m.rig.lastOrbit > S.hand) S.turned += Math.abs(d);
  if (S.t > 0.6 && STEPS[T.i].when(m, S)) {
    T.box.classList.add('ok');
    T.S = null;
    T.done = true;
    setTimeout(() => {
      if (!T) return;
      T.done = false;
      T.box.classList.remove('ok');
      next();
    }, 550);
  }
}
function finish() {
  keep();
  T.done = true;
  light(null);
  const box = T.box;
  box.classList.add('end');
  box.querySelector('.dots').innerHTML = '';
  box.querySelector('b').textContent = 'That is all of it';
  box.querySelector('p').textContent =
    'Run the course against the clock, or go wherever you like. Design is where you build in the trees.';
  box.querySelector('#pSkip').textContent = 'Explore';
  const go = document.createElement('button');
  go.className = 'go';
  go.textContent = 'Run the course';
  go.onclick = () => {
    stop();
    ctx.mover.startCourse();
  };
  box.querySelector('#pSkip').before(go);
}
function explore() {
  stop();
}
