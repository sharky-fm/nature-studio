// Breakdance mode in the page: the menu of moves (js/move/break-menu.js), the keys and the gamepad, the beat, the board under him. What he does is in
// js/move/break.js (rules) and js/anim/break.js (poses). Loaded by the mode's enter (js/move/modes.js), never before.
//   1 to 9 and 0, Z X B N   a move, V the flare with the legs as they were recorded      the same again   faster      G   freestyle      T   the beat on or off      Space   up, and walk on
//   gamepad, MIDI pads, a joystick: js/move/devices/ (the table of what each button does: js/move/devices/map.js), through `dancer` below:
//     the cross up and down the category, left and right the move in it, X does it, Y freestyle, LB and RB the move before and after,
//     B held keeps the move going, LT the beat, A up. Pads: js/move/devices/instrument.js
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { canvasTexture } from './break-look.js';
import { openBook } from './break-book.js';
import { BREAK, makeDance, beatAt, bpmOf } from './break.js';
import { sortMoves } from './break-kinds.js';
import { makeMenu } from './break-menu.js';
import { Beat } from './break-beat.js';
import { likedNow } from '../library/favourites.js';

const KEEP = 'nature-studio:break-beat';
let m = null,
  on = false,
  menu = null,
  book = null,
  dance = null,
  n = 0,
  last = '',
  beat = null,
  board = null,
  hooked = false,
  kinds = [], // the moves by category, as the menu has them
  cat = 0,
  pick = 0, // the category and the move in it that a device marks
  marked = 0, // until when (s, page clock) the mark shows on the menu
  play = { hold: false, energy: null, flow: null, bpm: null }, // what a device adds to a press (js/move/break.js flags)
  once = ''; // a flag for one press only
const kept = () => {
  try {
    return localStorage.getItem(KEEP) !== '0';
  } catch {
    return true;
  }
};
const strip = () => book.moves.filter((M) => !M.extra); // the round of moves of LB and RB; the others have a key only
const figure = (M) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${M.icon}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${M.head[0]}" cy="${M.head[1]}" r="${M.head[2]}" fill="currentColor"/></svg>`;

export async function enter(mover) {
  m = mover;
  on = true;
  if (!document.getElementById('breakCss'))
    document.head.append(
      Object.assign(document.createElement('link'), {
        id: 'breakCss',
        rel: 'stylesheet',
        href: new URL('../../css/break.css', import.meta.url).href,
      }),
    );
  try {
    book = await openBook();
  } catch (e) {
    if (on) m.say('The moves could not be loaded', 4000);
    console.warn(e.message);
    return;
  }
  const P = m.animator?.P;
  if (P && !P.dancer) P.dancer = await (await import('../anim/break.js')).join(P); // the poses too, so that the first tap finds him ready
  if (!on) return;
  kinds = sortMoves(book);
  dance ||= makeDance(book);
  m.rules.dance = dance;
  beat ||= new Beat();
  beat.on = kept();
  press('');
  draw();
  hook();
  up('Up');
}
const up = (t) => {
  const s = document.querySelector('#mJump span');
  if (s) s.textContent = t;
}; // in this mode the button gets him up
export function leave() {
  on = false;
  if (!m) return;
  up('Jump');
  if (dance) dance.stop(m.rules);
  if (m.rules.dance === dance) m.rules.dance = null;
  m.pad.dance = null;
  beat?.stop();
  menu?.hide();
  if (board) board.group.visible = false;
  bare(null);
  if (m.body && m.animator) m.view.cut(m.body);
}
// a press: counted, so that the same move twice is two presses; kept in the intent until the next
function press(id) {
  if (id) {
    n++;
    last = id;
  }
  const f =
    (beat?.on || ctx.battleBeat ? 'b' : '') + // in a battle the battle's beat plays (js/net/battle.js)
    (play.hold ? 'h' : '') +
    (play.energy != null ? 'e' + play.energy : '') +
    (once || (play.flow != null ? 'f' + play.flow : '')) +
    (play.bpm && !ctx.battleBeat ? 't' + play.bpm : ''); // a battle keeps its own tempo
  once = '';
  m.pad.dance = `${n}:${last}:${f}`;
}
function ask(id) {
  if (!m.body) {
    const t = m.api.controls.target;
    m.dropAt(new THREE.Vector3(t.x, m.terrainY(t.x, t.z) + 0.3, t.z));
    m.api.onPanel();
  }
  m.ui.pick?.(false);
  press(id);
  kinds.forEach((K, c) => {
    const j = K.moves.findIndex((x) => x.id === id);
    if (j >= 0) [cat, pick] = [c, j];
  });
  if (beat?.on) beat.wake();
}

// ---------------------------------------------------------------- what devices do here (js/move/devices/devices-page.js)
const digit = (v) => (v == null ? null : Math.max(0, Math.min(9, Math.round(v * 9))));
export const dancer = {
  on: () => on && !!book && !!m?.on,
  kinds: () => kinds,
  // a move, as from the menu; energy 0..1 (how hard a pad was hit), hold (the pad is held), quick (two pads together)
  ask(id, { energy = null, hold = false, quick = false } = {}) {
    if (!dancer.on()) return;
    play.energy = digit(energy);
    play.hold = !!hold;
    if (quick) once = 'f9';
    ask(id);
    if (id !== 'free') menu?.reveal(id);
  },
  // change what goes with the press he is in, without a new press: { hold, energy 0..1, flow 0..1, bpm }
  set(o) {
    if (!dancer.on()) return;
    if ('hold' in o) play.hold = !!o.hold;
    if ('energy' in o) play.energy = digit(o.energy);
    if ('flow' in o) play.flow = digit(o.flow);
    if ('bpm' in o) play.bpm = o.bpm;
    press('');
  },
  bpm: () => play.bpm || bpmOf(m?.rules),
  beatNow: () => (m ? beatAt(m.rules, m.simT + (m.rules.beatShift || 0)) : 0),
  beat: () => dancer.on() && turnBeat(),
  free: () => dancer.on() && ask('free'),
  // the mark: a category up or down (dc), a move in it left or right (dm); it shows on the menu
  nav(dc, dm) {
    if (!dancer.on() || !kinds.length) return;
    if (dc) {
      cat = (cat + dc + kinds.length) % kinds.length;
      pick = Math.min(pick, kinds[cat].moves.length - 1);
    }
    if (dm) pick = (pick + dm + kinds[cat].moves.length) % kinds[cat].moves.length;
    marked = performance.now() + 4000;
    menu?.reveal(dancer.marked());
    show();
  },
  marked: () => kinds[cat]?.moves[pick]?.id || '',
  doMark() {
    if (dancer.on() && dancer.marked()) dancer.ask(dancer.marked());
  },
  // the move before or after the one he is going to, in the round of moves
  step(by) {
    if (!dancer.on()) return;
    const S = strip(),
      N = S.length,
      at = S.findIndex((x) => x.id === (m.body?.brk?.goal || ''));
    dancer.ask(S[(at + by + N) % N].id);
  },
  state: () => {
    const D = m?.body?.brk;
    return { now: D ? D.move : '', next: D && !D.arrived ? D.goal : '', queue: D ? D.queue : [], free: !!D?.free };
  },
};
ctx.dancer = dancer; // for js/move/devices/devices-page.js, which does not load this file itself

// ---------------------------------------------------------------- the menu (js/move/break-menu.js)
function draw() {
  if (menu && menu.liked !== likedNow()) {
    menu.el.remove(); // liked moves came or went in the Move library: the menu is made again with them
    document.getElementById('breakfan')?.remove();
    menu = null;
  }
  menu ||= makeMenu({
    dom: m.ui.dom,
    book,
    ask,
    beat: () => turnBeat(),
    figure,
    battle: () => import('../net/together.js').then((N) => N.battle()).then((B) => B.openHere()),
  });
  menu.liked = likedNow();
  menu.unhide();
  show();
}
function turnBeat() {
  beat.on = !beat.on;
  try {
    localStorage.setItem(KEEP, beat.on ? '1' : '0');
  } catch {
    /* private mode */
  }
  press('');
  if (beat.on) beat.wake();
  else beat.stop();
  show();
}
function show() {
  // the one he is in is lit, the one he is on his way to is marked, what waits has its number
  const D = m.body?.brk;
  menu.show({
    now: D ? D.move : '',
    next: D && !D.arrived ? D.goal : '',
    arrived: !!D?.arrived,
    queue: D ? D.queue : [],
    pace: D ? D.pace : 0,
    free: !!D?.free,
    beatOn: beat.on,
    mark: performance.now() < marked ? dancer.marked() : '',
  });
}

// ---------------------------------------------------------------- keys, gamepad, every frame
function hook() {
  if (hooked) return;
  hooked = true;
  addEventListener(
    'keydown',
    (e) => {
      if (
        !on ||
        !m.on ||
        m.paused ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) ||
        !document.getElementById('pmodes')?.hidden
      )
        return;
      const k = e.key.toLowerCase(),
        M = book.moves.find((x) => x.key === k);
      if (M) {
        ask(M.id);
        menu?.reveal(M.id); // its category opens, so that he sees it lit
      } else if (k === 'g') ask('free');
      else if (k === 't') turnBeat();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  onFrame(
    'breakdance',
    (dt) => {
      if (on && m.on) frame(dt);
    },
    ORDER.camera,
  );
  onFrame(
    'breakdance in the design screen',
    () => {
      if (!m.on && board?.group.visible) {
        board.group.visible = false;
        bare(null);
        beat.stop();
      }
    },
    ORDER.last,
  );
}
function frame(dt) {
  show();
  const b = m.body,
    D = b?.brk;
  beat.tick(m, !!D && !m.paused && !ctx.battleBeat);
  if (D && D.beat !== (beat.on || !!ctx.battleBeat)) press(''); // a battle's beat came or went: the steps lock to it too
  // ---- the board: it comes up out of the ground where he dances, the next one before he has left the last
  if (D && !D.floor.deck && !(D.floor.flat && m.api.site?.()?.name === 'plane')) {
    board ||= new Board(m.group);
    board.put(D.floor, dt);
    bare(D.floor);
  } else if (board) {
    board.sink(dt);
    if (!board.group.visible) bare(null);
  }
}
const bare = (F) => {
  const u = ctx.foliage?.constructor && bareUniform;
  if (u) {
    if (F) u.value.set(F.x, F.z, BREAK.board * 1.52);
    else u.value.set(1e6, 1e6, 0);
  }
};
let bareUniform = null;
import('../world/forest-floor.js')
  .then((f) => {
    bareUniform = f.uBare;
  })
  .catch(() => {});

class Board {
  constructor(group) {
    const s = BREAK.board * 2 + 0.3,
      top = newMat('wood', { map: canvasTexture('boards'), color: 0xffffff }),
      side = newMat('woodDark');
    this.geo = new THREE.BoxGeometry(s, 1, s);
    this.geo.translate(0, -0.5, 0);
    this.group = new THREE.Group();
    this.mats = [side, side, top, side, side, side];
    this.list = [];
    group.add(this.group);
    for (let i = 0; i < 2; i++) {
      const o = new THREE.Mesh(this.geo, this.mats);
      o.visible = false;
      o.userData.up = 0;
      setShadows(o);
      this.group.add(o);
      this.list.push(o);
    }
    this.q = new THREE.Quaternion();
    this.n = new THREE.Vector3();
    this.group.visible = false;
  }
  put(F, dt) {
    this.group.visible = true;
    if (this.floor !== F) {
      this.floor = F;
      this.list.reverse();
      const o = this.list[0];
      o.userData.up = 0;
      o.userData.F = F;
      this.n.set(-F.gx, 1, -F.gz).normalize();
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.n);
      o.scale.y = Math.min(1.6, Math.max(0.06, F.gap + 0.1));
    }
    this.move(this.list[0], 1, dt);
    this.move(this.list[1], 0, dt);
  }
  sink(dt) {
    if (!this.group.visible) return;
    this.floor = null;
    let any = false;
    for (const o of this.list) {
      this.move(o, 0, dt);
      any ||= o.visible;
    }
    this.group.visible = any;
  }
  move(o, to, dt) {
    const F = o.userData.F;
    if (!F) return;
    o.userData.up += Math.sign(to - o.userData.up) * Math.min(Math.abs(to - o.userData.up), dt / 0.35);
    const u = o.userData.up,
      k = u * u * (3 - 2 * u);
    o.visible = u > 0.001;
    o.position.set(F.x, F.y - (1 - k) * (o.scale.y + 0.05), F.z);
  }
}
