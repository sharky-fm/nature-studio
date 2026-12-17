// Rollerblades as a way to move (js/move/modes.js): the entry in the picker, and everything around the rules that belongs to the page, put on when
// the mode is chosen and taken off again. The parts are only fetched then:
//   blade.js the rules · blade-ground.js how smooth the ground is · blade-park.js ramps and a rail · blade-sound.js · ../anim/blade.js the figure · ../anim/blade-look.js skates, wood, leaves
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { sound } from '../audio.js';
import { MODE, registerMode } from './modes.js';

const ICON =
  '<path d="M7 3h6v7l6 2.500a2 2 0 0 1 1 1.800V16H5V5a2 2 0 0 1 2-2z"/><circle cx="7" cy="19.500" r="1.600"/><circle cx="12.500" cy="19.500" r="1.600"/><circle cx="18" cy="19.500" r="1.600"/>'.replace(
    /(\.\d)0+/g,
    '$1',
  );
const TURN = '<path d="M4 12a8 8 0 0 1 14-5.300L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.300L4 15M4 20v-5h5"/>'.replace(
  /(\.\d)0+/g,
  '$1',
);
let parts = null,
  on = null; // parts: the modules, once; on: what is there while the mode is
const load = () =>
  (parts ||= Promise.all([
    import('./blade.js'),
    import('./blade-ground.js'),
    import('./blade-park.js'),
    import('./blade-sound.js'),
    import('../anim/blade-look.js'),
    import('../anim/performer.js').then((m) => m.figureFor('blade')),
  ]).catch((e) => {
    parts = null;
    throw e;
  }));

async function enter(m) {
  const me = (on = { m, off: [], site: null });
  let P;
  try {
    P = await load();
  } catch (e) {
    console.warn('rollerblades: ' + e.message);
    if (on === me) {
      m.say('The rollerblades could not be loaded', 3000);
      MODE.set('run');
    }
    return;
  }
  if (on !== me) return; // changed his mind meanwhile
  const [rules, ground, park, snd, look] = P;
  me.look = look;
  me.park = park;
  me.ground = ground;
  m.rules.blade = rules;
  m.pad.blade = true;
  m.ring?.cut();
  me.leaves = new look.Leaves(m.group);
  me.button = button(m);
  place(me);
  me.off.push(
    m.rules.events.on('*', (e) => hear(me, e)),
    onFrame('rollerblades', (dt) => frame(me, dt, snd), ORDER.camera + 1),
  );
}
function leave(m) {
  const me = on;
  on = null;
  m.pad.blade = false;
  if (!me) return;
  for (const f of me.off) f();
  me.button?.remove();
  me.leaves?.dispose();
  me.sound?.stop();
  clear(me);
  m.ring?.cut();
}
// the ground and the wooden things of the site that is open
function place(me) {
  const { m } = me,
    W = m.world,
    site = m.api.site();
  clear(me);
  me.site = site;
  if (!site?.groundAtWorld) return;
  W.park = me.park.parkFor(site.name, site.groundAtWorld);
  if (W.park.length) {
    me.mesh = me.look.parkMesh(W.park);
    m.group.add(me.mesh);
  }
  if (site.bundle)
    me.ground.groundFor(site.bundle).then((g) => {
      if (on === me && me.site === site) Object.assign(W, g);
    });
}
function clear(me) {
  const W = me.m.world;
  if (W.park) {
    const gone = new Set(W.park);
    W.obs = W.placed.filter((c) => !gone.has(c));
  }
  W.park = W.firm = W.wet = null;
  if (me.mesh) {
    me.mesh.parent?.remove(me.mesh);
    me.mesh.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    me.mesh = null;
  }
}
function button(m) {
  const e = document.createElement('button');
  e.id = 'mTurn';
  e.setAttribute('aria-label', 'Turn round');
  e.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${TURN}</svg><span>Turn</span>`;
  e.style.cssText = 'right:74px;bottom:94px';
  e.addEventListener('pointerdown', (x) => {
    x.preventDefault();
    m.pad.pressed.action = true;
  });
  m.ui.dom.querySelector('#mbtns').append(e);
  return e;
}
function hear(me, e) {
  const S = me.m.body?.skate;
  me.sound?.hear(e);
  if (!S) return;
  if (e.type === 'skid' && e.surface === 'ground' && !e.rail) {
    me.leaves.burst(e.pos, e.way, e.speed, e.knees ? 2 : S.firm > 0.7 ? 4 : 12);
    if (S.firm > 0.7 && Math.floor(e.t * 22) % 2)
      me.m.dust.burst(e.pos, 1, { speed: 0.8 + e.speed * 0.16, up: 0.5, life: 0.4, s0: 0.3, s1: 1.2 });
  } else if (e.type === 'stroke' && e.surface === 'ground' && S.firm < 0.5 && e.speed > 2.5)
    me.leaves.burst(e.pos, S.way + (e.foot === 'l' ? 1.3 : -1.3), 1.6, 3);
  else if (e.type === 'land' && e.surface === 'ground' && e.vy > 2) me.leaves.burst(e.pos, S.way, 2, 5);
}
// every frame, after the camera has its place: it leans a touch into a turn
function frame(me, dt, snd) {
  const { m } = me,
    b = m.body;
  if (m.api.site() !== me.site) place(me);
  const run = m.paused ? 0 : dt;
  me.leaves.tick(run);
  const I = sound.instrument;
  if (I && !me.sound) me.sound = new snd.SkateSound(I);
  me.sound?.frame(b, m.on && !m.paused && sound.running);
  const S = m.on && b?.state === 'blade' ? b.skate : null,
    to = S && S.how !== 'fall' ? S.lean * 0.14 : 0;
  me.roll = (me.roll || 0) + (to - (me.roll || 0)) * (1 - Math.exp(-5 * run));
  if (m.on && ctx.mode === 'move' && Math.abs(me.roll) > 1e-4) ctx.camera.rotateZ(me.roll);
}
// what can be done right now (js/move/play-hud.js): a rail or a log that lies along his way
const D = { x: 0, y: 0, z: 0 };
function prompt(m, b) {
  const S = b.skate;
  if (!S || S.how !== 'roll' || S.u < 2) return null;
  D.x = Math.sin(S.way);
  D.z = Math.cos(S.way);
  const t = m.world.probeObs(b.pos, D, Math.min(9, S.u * 1.1), b.surf?.c);
  return t &&
    t.lo < 0.5 &&
    t.up > 0.25 &&
    t.up < 0.66 &&
    t.c.dx !== undefined &&
    Math.abs(t.c.dx * D.x + t.c.dz * D.z) > 0.8
    ? { key: 'Space', text: `Jump onto the ${t.c.kind}`, button: 'mJump' }
    : null;
}
registerMode({
  id: 'blade',
  label: 'Rollerblades',
  hint: 'Push to skate, let go to roll, pull back to stop. Crouch slides down the hill, with 1 to 4 he breaks on the way; Turn goes backward',
  icon: ICON,
  order: 20,
  touch: ['jump', 'crouch'],
  enter,
  leave,
  prompt,
});
