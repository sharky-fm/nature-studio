// Staff mode (js/move/modes.js): he carries a wooden staff. The switch of the part: the entry in the picker, the keys and the trick
// bar, the prompt, the moves' names in the chain, putting the rules and the figure on and taking them off again. The parts are only
// fetched when the mode is chosen:
//   staff.js the rules · ../anim/staff.js both hands on it, his body on it · ../anim/staff-look.js the wood · assets/anim/staff-clips.* (CC0)
// Controls: Space at a run vaults on it (at a jog: a hop); E (Grab) plants it and flips: forward at a run, backward standing, off a wall
// or a trunk ahead; 1 figure-8, 2 helicopter, 3 behind the back, 4 low sweep, 5 side flip, 6 pole kick. A pad: A, X, the d-pad.
import { onFrame, ORDER } from '../loop.js';
import { MOVE_POINTS, MOVE_NAMES } from '../parkour.js';
import { MODE, registerMode } from './modes.js';
import { moreKeys } from './tricks-ui.js';
import { STAFF, STAFF_MOVES, nameMoves, vaultFrom } from './staff.js';

const ICON = '<path d="M5 21L19 3"/><path d="M8.5 16.5l2 1.6M15.5 7.5l-2-1.6"/>';
const HINT =
  'Space at a run: staff vault (a jog: hop). E: plant flip, off a wall too. 1 figure-8, 2 helicopter, 3 behind the back, 4 sweep, 5 side flip, 6 pole kick';
const BAR = [
  [1, 'Figure-8'],
  [2, 'Helicopter'],
  [3, 'Behind back'],
  [4, 'Sweep'],
  [5, 'Side flip'],
  [6, 'Pole kick'],
];
nameMoves(MOVE_POINTS, MOVE_NAMES); // "Staff vault +150 › Helicopter › Plant flip" in the chain

let parts = null,
  on = null;
const BASE = new URL('../../assets/anim/', import.meta.url);
const load = () =>
  (parts ||= Promise.all([
    import('../anim/staff.js'),
    import('../anim/staff-look.js'),
    import('../anim/performer.js').then((m) => m.figureFor('staff')),
    Promise.all([
      fetch(new URL('staff-clips.glb', BASE)).then((r) => (r.ok ? r.arrayBuffer() : null)),
      fetch(new URL('staff-clips.json', BASE)).then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]), // without them he still does every move; standing still he stands as he always does
  ]).catch((e) => {
    parts = null;
    throw e;
  }));

async function enter(m) {
  const me = (on = { m, off: [] });
  m.rules.staff = (await import('./staff.js')).staffRules;
  let P;
  try {
    P = await load();
  } catch (e) {
    console.warn('staff: ' + e.message);
    if (on === me) {
      m.say('The staff could not be loaded', 3000);
      MODE.set('run');
    }
    return;
  }
  if (on !== me) return;
  const [figure, look, , [glb, json]] = P;
  me.look = new look.StaffLook(m.group);
  const hold = () => {
    const A = m.animator.P;
    if (!A || on !== me) return;
    A.prop = figure.holdStaff;
    if (glb && json && !m.animator.clips.has('staff_idle')) m.animator.clips.add(new Uint8Array(glb), json);
  };
  hold();
  m.animator.ready?.then(hold); // the athlete may still be on his way
  me.bar = bar(m);
  me.off.push(
    onFrame('staff', () => frame(me), ORDER.camera + 1),
    m.rules.events.on('staff', (e) => {
      if (e.what === 'plant')
        m.dust?.burst?.(e.pos.set(e.tip.x, e.tip.y, e.tip.z), 4, { speed: 0.6, up: 0.4, life: 0.4 }); // a puff where the tip goes in
    }),
  );
  moreKeys.add(key);
}
function leave(m) {
  const me = on;
  on = null;
  m.rules.staff = null;
  moreKeys.delete(key);
  const b = m.body;
  if (b?.state === 'staff') m.rules.toAir(); // let go of it in the middle of a move: he falls from where he is
  if (b) b.bo = null;
  const A = m.animator.P;
  if (A) {
    A.prop = null;
    A.staff = A.staffWas = A.staffLocal = null;
  }
  if (!me) return;
  for (const f of me.off) f();
  me.look?.dispose();
  me.bar?.remove();
}
// every frame, after the camera: the staff where the figure is drawn, and the trick bar while he is on his feet
function frame(me) {
  const { m } = me,
    A = m.animator.P,
    b = m.body;
  if (!b || !A?.staff || m.animator.old) me.look.hide();
  else me.look.show(A, m.animator.alpha ?? 1);
  const other = document.getElementById('nsTrickBar'),
    foot = !!b && m.on && b.state === 'ground' && !(m.pad.keys.has('c') || m.pad.input.crouch);
  me.bar.hidden = !foot || (other && !other.hidden);
}
// the keys of the bar, from the keyboard and from a pad's d-pad (js/move/tricks-ui.js trickKey): 1 to 6 on his feet
function key(k, m) {
  const n = +k;
  if (!(n >= 1 && n <= 6) || m.body?.state !== 'ground' || m.pad.keys.has('c') || m.pad.input.crouch) return false;
  m.pad.pressed.trick = n;
  return true;
}
function bar(m) {
  if (!document.getElementById('nsStaffCss')) {
    const st = document.createElement('style');
    st.id = 'nsStaffCss';
    st.textContent = `#nsStaffBar{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:28;display:flex;align-items:center;gap:6px;
padding:6px 10px;border-radius:999px;background:rgba(16,22,18,.72);border:1px solid rgba(255,255,255,.16);color:#eef3ec;
font:500 12px/1.1 system-ui,sans-serif;user-select:none;max-width:calc(100vw - 24px);overflow-x:auto}
#nsStaffBar[hidden]{display:none}#nsStaffBar b{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#e2c49b}
#nsStaffBar button{appearance:none;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.08);color:#f4f7f2;border-radius:999px;
padding:5px 10px;font:600 12px/1 system-ui,sans-serif;display:inline-flex;gap:5px;align-items:center;white-space:nowrap;cursor:pointer}
#nsStaffBar kbd{min-width:14px;text-align:center;padding:2px 4px;border-radius:4px;font:700 10px/1 ui-monospace,monospace;background:rgba(0,0,0,.42)}
@media (max-width:720px),(pointer:coarse){#nsStaffBar{bottom:auto;top:132px}#nsStaffBar kbd{display:none}}`;
    document.head.append(st);
  }
  const e = document.createElement('div');
  e.id = 'nsStaffBar';
  e.hidden = true;
  e.innerHTML =
    '<b>Staff</b>' +
    BAR.map(([n, t]) => `<button data-staff="${n}"><kbd>${n}</kbd>${t}</button>`).join('') +
    '<button data-staff="e"><kbd>E</kbd>Plant flip</button>';
  for (const btn of e.querySelectorAll('button'))
    btn.addEventListener('pointerdown', (x) => {
      x.preventDefault();
      const n = btn.dataset.staff;
      if (n === 'e') m.pad.pressed.action = true;
      else m.pad.pressed.trick = +n;
    });
  document.body.append(e);
  return e;
}
// what can be done right now (js/move/play-hud.js)
function prompt(m, b) {
  const R = m.rules;
  if (!R.staff || b.state !== 'ground') return null;
  const sp = Math.hypot(b.vel.x, b.vel.z);
  if (sp >= STAFF.vaultFrom && vaultFrom(R, 'staffvault'))
    return { key: 'Space', text: 'Staff vault', button: 'mJump' };
  if (sp >= STAFF.hopFrom && sp < STAFF.vaultFrom && vaultFrom(R, 'staffhop'))
    return { key: 'Space', text: 'Staff hop', button: 'mJump' };
  return { key: 'E', text: sp >= 2 ? 'Plant flip' : 'Plant back flip', button: 'mAct' };
}
registerMode({
  id: 'staff',
  label: 'Staff',
  hint: HINT,
  icon: ICON,
  order: 25,
  touch: ['jump', 'crouch', 'act'],
  moves: STAFF_MOVES, // every move with its name and its category, for a list of all moves
  enter,
  leave,
  prompt,
});
