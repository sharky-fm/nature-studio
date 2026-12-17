// The switch between the person and the gibbon: the trees, the body, the rules, the camera, and three short lessons the first time.
// Nothing of it is loaded before it is switched on for the first time. The button, and the row behind Pause: js/move/play-hud.js.
//
// In the picker (js/move/modes.js) he is the mode 'gibbon'; ?mode=gibbon&move=1 (or ?gibbon=1&move=1) starts as one. Not kept for the next visit.
//   GIBBON.value            he is one, or is about to be (the trees still grow)
//   setGibbon(mover, on)    what GIBBON.set() leads to;   GIBBON.state 'off' | 'growing' | 'on'
//   gibbonPrompt(m, b)      what the play screen offers him right now
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { registerFlag } from '../ui/flags.js';
import { MODE, registerMode } from './modes.js';

export const GIBBON = registerFlag({
  name: 'gibbon',
  type: 'switch',
  def: false,
  onChange: (on) => {
    forget();
    for (const fn of GIBBON.heard) fn(on);
  },
});
const forget = () => {
  try {
    localStorage.removeItem('nature-studio:flag:gibbon');
  } catch {
    /* private mode */
  }
};
if (GIBBON.from === 'device') {
  GIBBON.value = false;
  forget();
}
GIBBON.heard = new Set();
GIBBON.state = 'off';
let mover = null;
registerMode({
  id: 'gibbon',
  label: 'Gibbon',
  hint: 'Hold Swing and push the stick, let go to fly',
  order: 15,
  keep: false,
  swing: true,
  touch: ['jump', 'crouch'],
  icon: '<path d="M3 4c6 1.5 12 1.5 18 0"/><path d="M9 5.2c0 3.2 1 5 3 6.3"/><circle cx="14.2" cy="10" r="1.9"/><path d="M12 11.5c-.4 2.6 2 3.7 1.2 6M13.2 17.5l-2.7 1 1 2.5M13.2 17.5l2.3 1.6-.6 2.4M15.5 13l3.5-1.5"/>',
  enter(m) {
    if (!mover) {
      mover = m;
      GIBBON.heard.add((on) => {
        setGibbon(m, on);
        if (!on && MODE.value === 'gibbon') MODE.set('run');
      });
    }
    m.pad.spider = true;
    if (GIBBON.value) setGibbon(m, true);
    else GIBBON.set(true);
  },
  leave(m) {
    m.pad.spider = false;
    m.pad.input.web = false;
    if (GIBBON.value) GIBBON.set(false);
  },
});

const touch = () => document.documentElement.classList.contains('touch'),
  DONE = 'nature-studio:gibbon-done';
let veil = null,
  turn = 0,
  home = null,
  hooked = false,
  teach = null,
  aim = null; // aim: what stands between him and the lens, js/move/gibbon-clear.js
function dark(on) {
  // a short dip to dark, over the picture and under the buttons
  veil ||= document.body.appendChild(Object.assign(document.createElement('div'), { id: 'gveil' }));
  void veil.offsetWidth;
  veil.classList.toggle('on', on);
  return new Promise((f) => setTimeout(f, on ? 260 : 10));
}
const load = (m) =>
  Promise.all([
    import('./gibbon.js'),
    import('./gibbon-view.js'),
    import('../world/grove.js'),
    import('../anim/interface.js'),
    import('./gibbon-roots.js'),
    import('../anim/gibbon.js')
      .then(() => 'gibbon')
      .catch(async (e) => {
        console.warn("the gibbon's own figure could not be loaded: " + e.message);
        await import('../anim/gibbon-plain.js');
        return 'gibbon-plain';
      }),
  ]);

export async function setGibbon(m, on) {
  const me = ++turn;
  if (!on) return leave(m);
  if (GIBBON.state === 'on' || !m.on) return;
  GIBBON.state = 'growing';
  m.say('Growing the trees', 60000);
  const site = ctx.site;
  let parts,
    grove = null;
  try {
    [parts, grove] = await Promise.all([
      load(m),
      Promise.all([import('../world/grove.js'), import('../world/grove-draw.js'), import('./gibbon-clear.js')]).then(
        ([g, d, c]) => {
          if (!aim)
            try {
              c.clearView([d.groveWood(), d.groveFirst()]);
              aim = c.aimClear;
            } catch (e) {
              console.warn('gibbon: ' + e.message);
            }
          return me === turn ? g.showGrove(site) : null;
        },
      ),
    ]);
  } catch (e) {
    console.warn('gibbon: ' + e.message);
  }
  if (me !== turn || ctx.site !== site) return;
  if (!parts || !grove) {
    GIBBON.state = 'off';
    GIBBON.value = false;
    m.say(parts ? 'There is no room for his trees here' : 'The gibbon could not be loaded', 4000);
    for (const fn of GIBBON.heard) fn(false);
    return;
  }
  const [{ Gibbon }, { GibbonView }, , { makeAnimator }, { Roots }, name] = parts;
  await dark(true);
  if (me !== turn || ctx.site !== site || !m.on) {
    dark(false);
    return;
  }
  home = {
    site,
    pos: m.body ? m.body.pos.clone() : null,
    yaw: m.body?.yaw || 0,
    animator: m.animator,
    chase: m.rig.chase,
  };
  m.stopRecord?.(true);
  m.run = null;
  m.stopReplay?.();
  let figure;
  try {
    figure = makeAnimator(name, m.group, { world: m.world, phone: matchMedia('(pointer: coarse)').matches });
  } catch (e) {
    console.warn('gibbon: ' + e.message);
    await import('../anim/gibbon-plain.js');
    figure = makeAnimator('gibbon-plain', m.group);
  }
  if (figure.ready) await Promise.race([figure.ready, new Promise((f) => setTimeout(f, 4000))]);
  if (me !== turn || ctx.site !== site || !m.on) {
    figure.dispose?.();
    home = null;
    dark(false);
    return;
  }
  figure.ready?.then(async (there) => {
    // his own files could not be had: the simple one
    if (there || m.animator !== figure) return;
    await import('../anim/gibbon-plain.js');
    const plain = makeAnimator('gibbon-plain', m.group);
    figure.fig.group.visible = false;
    figure.dispose?.();
    m.animator = plain;
    m.posed = false;
    plain.fig.group.visible = true;
    m.pose(0, true);
  });
  home.animator.fig.group.visible = home.animator.ghost.group.visible = false;
  m.animator = figure;
  m.posed = false;
  m.world.limbs = grove.limbs;
  m.world.roots = new Roots(grove.plan);
  m.rules.gibbon = new Gibbon(m.rules);
  m.rig.chase = new GibbonView(m.rig);
  m.rig.chase.plan = grove.plan;
  GIBBON.state = 'on';
  document.documentElement.classList.add('gibbon');
  const s = grove.start;
  place(m, s, s.yaw);
  figure.fig.group.visible = true;
  dark(false);
  m.say('', 0);
  hook(m);
  try {
    if (localStorage.getItem(DONE) !== '1') lessons(m);
  } catch {
    lessons(m);
  }
}
function place(m, p, yaw) {
  const b = m.dropAt(new THREE.Vector3(p.x, p.y + 0.02, p.z));
  b.yaw = yaw;
  b.vel.set(0, 0, 0);
  if (m.rules.gibbon) {
    b.gib = m.rules.gibbon.pub;
    m.rules.gibbon.reset();
    if (p.limb !== undefined) m.rules.gibbon.place(p); // he begins up on a branch
  }
  m.look.yaw = yaw;
  m.pose(0, true);
  m.applyCam(true);
  return b;
}

async function leave(m) {
  stopLessons();
  const was = GIBBON.state;
  GIBBON.state = 'off';
  if (was === 'off') return;
  m.say('', 0);
  const h = home;
  home = null;
  (await import('../world/grove.js')).hideGrove(h?.site || ctx.site);
  if (was === 'growing' || !h) return;
  const here = m.on && ctx.site === h.site;
  if (here) await dark(true);
  const fig = m.animator;
  m.animator = h.animator;
  m.posed = false;
  m.world.limbs = m.world.roots = null;
  m.rules.gibbon = null;
  m.rig.chase = h.chase;
  h.chase.on = false;
  document.documentElement.classList.remove('gibbon');
  fig.dispose?.();
  fig.fig.group.removeFromParent();
  if (ctx.site === h.site && h.pos) {
    place(m, h.pos, h.yaw);
    if (!m.on) m.fig.group.visible = true;
  } else if (m.body) place(m, m.body.pos.clone(), m.body.yaw);
  dark(false); // on another site a body may stand already: a person, where it is
}
// another place opened, or the play screen left: a person again
function hook(m) {
  if (hooked) return;
  hooked = true;
  onFrame(
    'gibbon',
    () => {
      aim?.(ctx.camera, GIBBON.state === 'on' && m.on && m.cam !== 'first' ? m.body : null);
      if (GIBBON.state === 'on' && home && (ctx.site !== home.site || !m.on)) GIBBON.set(false);
    },
    ORDER.last,
  );
}

export function gibbonPrompt(m, b) {
  const g = b.gib,
    G = m.rules.gibbon;
  if (!g || !G) return null;
  const held = m.intent?.web,
    sp = b.vel.length();
  if (G.mode === 'hold')
    return held && sp > 5.5 && g.arc > 0.2 && !g.next
      ? { key: 'F', text: 'Let go to fly', button: 'mWeb' }
      : !held
        ? { key: 'F', text: 'Swing', button: 'mWeb' }
        : null;
  if (G.mode === 'foot' || G.mode === 'climb')
    return held ? null : { key: 'F', text: 'Into the trees', button: 'mWeb' };
  if (G.mode === 'stand') return { key: 'Space', text: 'Leap', button: 'mJump' };
  return null;
}

// ---------------------------------------------------------------- three lessons, the way of js/ui/intro.js
const STEPS = [
  {
    head: 'Into the trees',
    touch: 'Hold <b>Swing</b> and push the stick.',
    keys: 'Hold <kbd>F</kbd> and <kbd>W</kbd>.',
    when: (S) => S.catches >= 4,
    lit: 'mWeb',
  },
  {
    head: 'Let go to fly',
    touch: 'Let go of <b>Swing</b> in full flight. He takes the next branch he meets.',
    keys: 'Let go of <kbd>F</kbd> in full flight. He takes the next branch he meets.',
    when: (S) => S.flew && S.after >= 1,
    lit: 'mWeb',
  },
  {
    head: 'Up onto a branch',
    touch: 'Hang still under a thick branch and tap <b>Jump</b>. Crouch drops you down again.',
    keys: 'Hang still under a thick branch and press <kbd>Space</kbd>. <kbd>C</kbd> drops you down again.',
    when: (S) => S.up || S.t > 45,
    lit: 'mJump',
  },
];
function lessons(m) {
  stopLessons();
  const box = document.createElement('div');
  box.id = 'pteach';
  box.className = 'gib';
  box.setAttribute('aria-live', 'polite');
  box.innerHTML = '<div class="dots"></div><b></b><p></p><button>Skip</button>';
  m.ui.dom.append(box);
  document.documentElement.classList.add('teaching');
  const keep = () => {
    try {
      localStorage.setItem(DONE, '1');
    } catch {
      /* private mode */
    }
  };
  teach = {
    i: -1,
    S: null,
    box,
    off: m.rules.events.on('gibbon', (e) => {
      const S = teach?.S;
      if (!S) return;
      if (e.what === 'catch') {
        S.catches++;
        if (S.flew) S.after++;
      }
      if ((e.what === 'leap' || e.what === 'release') && !m.intent?.web && e.speed > 1.5) S.flew = true;
      if (e.what === 'land' && e.limb != null) S.up = true;
    }),
    timer: setInterval(() => tick(m, keep), 100),
  };
  box.querySelector('button').onclick = () => {
    keep();
    stopLessons();
  };
  next();
}
function next() {
  const T = teach,
    s = STEPS[++T.i];
  if (!s) return false;
  T.S = { t: 0, catches: 0, flew: false, after: 0, up: false };
  T.box.classList.remove('in', 'ok');
  void T.box.offsetWidth;
  T.box.classList.add('in');
  T.box.querySelector('.dots').innerHTML = STEPS.map(
    (_, k) => `<i class="${k < T.i ? 'was' : k === T.i ? 'now' : ''}"></i>`,
  ).join('');
  T.box.querySelector('b').textContent = s.head;
  T.touch = null;
  light(s.lit);
  return true;
}
function light(id) {
  for (const e of document.querySelectorAll('#play .teach')) e.classList.remove('teach');
  if (id) document.getElementById(id)?.classList.add('teach');
}
function tick(m, keep) {
  const T = teach,
    S = T?.S;
  if (!S || m.paused || !m.body) return;
  S.t += 0.1;
  const s = STEPS[T.i],
    t = touch();
  if (t !== T.touch) {
    T.touch = t;
    T.box.querySelector('p').innerHTML = t ? s.touch : s.keys;
  }
  if (S.t > 0.6 && s.when(S)) {
    T.S = null;
    T.box.classList.add('ok');
    setTimeout(() => {
      if (teach !== T) return;
      if (!next()) {
        keep();
        stopLessons();
      }
    }, 600);
  }
}
function stopLessons() {
  if (!teach) return;
  clearInterval(teach.timer);
  teach.off();
  teach.box.remove();
  teach = null;
  light(null);
  if (!document.querySelector('#pteach')) document.documentElement.classList.remove('teaching');
}
