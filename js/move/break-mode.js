// Breakdance mode in the page: the strip of moves, the keys and the gamepad, the beat, the board under him. What he does is in js/move/break.js
// (rules) and js/anim/break.js (poses). Loaded by the mode's enter (js/move/modes.js), never before.
//   1 to 9 and 0, Z X B N   a move, V the flare with the legs as they were recorded      the same again   faster      G   freestyle      T   the beat on or off      Space   up, and walk on
//   gamepad: cross left and right choose, X or the cross down does it, Y freestyle, LB and RB the move before and after, A up
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { canvasTexture } from './break-look.js';
import { openBook } from './break-book.js';
import { BREAK, makeDance } from './break.js';
import { Beat } from './break-beat.js';

const KEEP = 'nature-studio:break-beat',
  KIND = { top: 'Standing', floor: 'Footwork', power: 'Power', freeze: 'Freeze', up: 'Up' };
let m = null,
  on = false,
  bar = null,
  book = null,
  dance = null,
  n = 0,
  last = '',
  beat = null,
  board = null,
  seen = '',
  was = {},
  mark = 0,
  hooked = false;
const kept = () => {
  try {
    return localStorage.getItem(KEEP) !== '0';
  } catch {
    return true;
  }
};
const strip = () => book.moves.filter((M) => !M.extra); // the others have a key only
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
  if (bar) bar.hidden = true;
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
  m.pad.dance = `${n}:${last}:${beat?.on ? 'b' : ''}`;
}
function ask(id) {
  if (!m.body) {
    const t = m.api.controls.target;
    m.dropAt(new THREE.Vector3(t.x, m.terrainY(t.x, t.z) + 0.3, t.z));
    m.api.onPanel();
  }
  m.ui.pick?.(false);
  press(id);
  const i = strip().findIndex((x) => x.id === id);
  if (i >= 0) mark = i;
  if (beat?.on) beat.wake();
}

// ---------------------------------------------------------------- the strip
function draw() {
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'breakbar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Moves');
    m.ui.dom.append(bar);
    bar.innerHTML = `<div class="set">${strip()
      .map(
        (M) =>
          `<button data-move="${M.id}" class="${M.kind}" title="${M.label} (${KIND[M.kind]}), key ${M.key.toUpperCase()}">${figure(M)}<span>${M.label.replace(' freeze', '')}</span><kbd>${M.key.toUpperCase()}</kbd></button>`,
      )
      .join(
        '',
      )}</div><div class="extra"><button data-move="free" aria-pressed="false" title="A set that goes on by itself, key G">Freestyle<kbd>G</kbd></button><button data-beat aria-pressed="false" title="A beat of 110, key T">Beat<kbd>T</kbd></button></div>`;
    for (const b of bar.querySelectorAll('[data-move]'))
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        ask(b.dataset.move);
      }); // on the way down: a beat waits for nobody
    for (const b of bar.querySelectorAll('[data-move]'))
      b.addEventListener('click', (e) => {
        if (e.detail === 0) ask(b.dataset.move);
      }); // a keyboard's or a screen reader's press
    bar.querySelector('[data-beat]').onclick = () => turnBeat();
  }
  bar.hidden = false;
  seen = '';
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
  seen = '';
  show();
}
function show() {
  // the one he is in is lit, the one he is on his way to is marked, what waits has its number
  const D = m.body?.brk,
    now = D ? (D.arrived ? D.move : D.move) : '',
    next = D && !D.arrived ? D.goal : '',
    key = `${now} ${D?.arrived} ${next} ${D?.queue.join()} ${D?.free} ${beat.on} ${D ? D.pace : 0} ${mark * was.pad}`;
  if (key === seen) return;
  seen = key;
  for (const b of bar.querySelectorAll('.set button')) {
    const id = b.dataset.move,
      q = D ? D.queue.indexOf(id) : -1;
    b.classList.toggle('on', id === now && (D?.arrived || !next));
    b.classList.toggle('next', id === next);
    b.classList.toggle('mark', !!was.pad && strip()[mark]?.id === id);
    b.dataset.q = q >= 0 ? q + 1 : id === now && D?.arrived && D.pace ? '»'.repeat(D.pace) : '';
  }
  bar.querySelector('[data-move=free]').setAttribute('aria-pressed', !!D?.free);
  bar.querySelector('[data-beat]').setAttribute('aria-pressed', beat.on);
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
      if (M) ask(M.id);
      else if (k === 'g') ask('free');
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
function pad() {
  let g = null;
  for (const p of navigator.getGamepads?.() || [])
    if (p && p.connected !== false && p.axes?.length >= 2) {
      g = p;
      break;
    }
  was.pad = g ? 1 : 0;
  if (!g) return;
  const down = (i) => !!g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.4),
    tap = (i) => {
      const d = down(i),
        t = d && !was[i];
      was[i] = d;
      return t;
    },
    S = strip(),
    N = S.length;
  const step = tap(15) - tap(14);
  if (step) mark = (mark + step + N) % N;
  if (tap(2) | tap(13)) ask(S[mark].id);
  if (tap(3)) ask('free');
  const by = tap(5) - tap(4);
  if (by) {
    const at = S.findIndex((x) => x.id === (m.body?.brk?.goal || ''));
    ask(S[(at + by + N) % N].id);
  }
}
function frame(dt) {
  pad();
  show();
  const b = m.body,
    D = b?.brk;
  beat.tick(m, !!D && !m.paused);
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
