// The menu of breakdance mode (js/move/break-mode.js): a column on the right edge, out of the way of the stick and of him. Loaded with the mode.
//   The categories (js/move/break-kinds.js, one table): a tap opens the list of its moves under it (one at a time), a tap on a move does it,
//   and the list stays open, so that he goes on from move to move. The column scrolls when it is longer than the screen.
//   Fan (the experiment, on unless ?breakmenu=list or the Fan button is off): hold a category, its sub-types come out in a fan to the left,
//   slide onto one and its variations come out further on; let go on one and he does it. Let go on a sub-type: its first one. Let go where
//   you held: the list opens as with a tap. Let go anywhere else: nothing.
//   makeMenu({ dom, book, ask, beat, figure, battle }) → { el, show(state), open(kind), reveal(id), hide(), fan }      battle: the Battle button (js/net/battle.js)
import { sortMoves } from './break-kinds.js';
import { withFavourites } from '../library/favourites.js';

const KEEP = 'nature-studio:break-menu',
  HOLD = 260, // ms a finger stays on a category before the fan comes
  R1 = 92, // px from the held category to the sub-types at least (more when there are many: GAP between them)
  OUT = 86, // px from the sub-types out to their variations
  GAP = 80, // px between two petals on an arc
  SPAN = 110, // degrees: the arc of the sub-types, all of it to the left, none of it back over the column
  NEAR = 50; // px: a finger this near a petal is on it
const wantFan = () => {
  const q = new URLSearchParams(location.search).get('breakmenu');
  if (q === 'fan' || q === 'list') {
    try {
      localStorage.setItem(KEEP, q);
    } catch {
      /* private mode */
    }
    return q === 'fan';
  }
  try {
    return localStorage.getItem(KEEP) !== 'list';
  } catch {
    return true;
  }
};

export function makeMenu({ dom, book, ask, beat, figure, battle = null }) {
  const kinds = withFavourites(sortMoves(book)), // the moves liked in the Move library first, as a group of their own
    kindOfMove = new Map(kinds.flatMap((K) => K.moves.map((M) => [M.id, K.id]))),
    el = document.createElement('div'),
    fanEl = document.createElement('div');
  let open = '',
    fan = wantFan(),
    held = null; // the gesture: { id, kind, x, y, cx, cy, timer, opened, sub, pick, subs: [{ el, x, y }], vars: [{ el, x, y, id }] }
  el.id = 'breakbar';
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', 'Moves');
  const moveBtn = (M) =>
    `<button data-move="${M.id}" class="mv ${M.kind}" title="${M.label}${M.key ? `, key ${M.key.toUpperCase()}` : ''}">${figure(M)}<span>${M.short}</span>${M.key ? `<kbd>${M.key.toUpperCase()}</kbd>` : ''}</button>`;
  el.innerHTML = `<div class="rail">${kinds
    .map(
      (K) =>
        `<section class="kind ${K.id}" data-kind="${K.id}"><button class="cat ${K.id}" data-kind="${K.id}" aria-expanded="false" title="${K.label}: ${K.tip}">${figure(K.moves[0])}<span>${K.label}</span><i>${K.moves.length}</i></button><div class="moves" hidden>${K.subs
          .flatMap((S) => S.moves)
          .map(moveBtn)
          .join('')}</div></section>`,
    )
    .join(
      '',
    )}</div><div class="extra"><button data-move="free" aria-pressed="false" title="A set that goes on by itself, key G">Freestyle<kbd>G</kbd></button><button data-beat aria-pressed="false" title="A beat of 110, key T">Beat<kbd>T</kbd></button><button data-fan aria-pressed="false" title="Hold a category: a fan of its kinds and their moves, slide to one and let go">Fan</button>${battle ? '<button data-battle title="A battle: a circle on the ground, turns, a vote; alone, a practice">Battle</button>' : ''}</div>`;
  fanEl.id = 'breakfan';
  fanEl.hidden = true;
  fanEl.setAttribute('aria-hidden', 'true');
  dom.append(el);
  dom.append(fanEl);
  const rail = el.querySelector('.rail');

  // ---- the lists
  function setOpen(k) {
    open = k;
    for (const s of el.querySelectorAll('.kind')) {
      const on = s.dataset.kind === k;
      s.classList.toggle('open', on);
      s.querySelector('.moves').hidden = !on;
      s.querySelector('.cat').setAttribute('aria-expanded', on);
    }
    if (!k) return;
    const r = el.querySelector(`.kind[data-kind=${k}]`).getBoundingClientRect(),
      q = rail.getBoundingClientRect(); // the open one into sight, within the column only
    if (r.bottom > q.bottom) rail.scrollTop += Math.min(r.bottom - q.bottom, r.top - q.top);
    else if (r.top < q.top) rail.scrollTop -= q.top - r.top;
  }
  const toggle = (k) => setOpen(open === k ? '' : k);
  // a move: on the way down, for a beat waits for nobody; but when the column scrolls, only a press that did not move (else a scroll would dance)
  const scrolls = () => rail.scrollHeight > rail.clientHeight + 2;
  for (const b of el.querySelectorAll('[data-move]')) {
    let down = null;
    b.addEventListener('pointerdown', (e) => {
      if (!scrolls() || e.pointerType === 'mouse') {
        e.preventDefault();
        down = null;
        ask(b.dataset.move);
      } else down = { x: e.clientX, y: e.clientY, top: rail.scrollTop };
    });
    b.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12 && Math.abs(rail.scrollTop - down.top) < 6)
        ask(b.dataset.move);
      down = null;
    });
    b.addEventListener('pointercancel', () => (down = null));
    b.addEventListener('click', (e) => {
      if (e.detail === 0) ask(b.dataset.move);
    }); // a keyboard's or a screen reader's press
  }
  el.querySelector('[data-beat]').onclick = () => beat();
  if (battle) el.querySelector('[data-battle]').onclick = () => battle();
  const fanBtn = el.querySelector('[data-fan]');
  fanBtn.onclick = () => {
    fan = !fan;
    try {
      localStorage.setItem(KEEP, fan ? 'fan' : 'list');
    } catch {
      /* private mode */
    }
    fanBtn.setAttribute('aria-pressed', fan);
    el.classList.toggle('fan', fan);
  };
  fanBtn.setAttribute('aria-pressed', fan);
  el.classList.toggle('fan', fan);

  // ---- the categories: a tap, or (fan) a hold and a slide
  for (const c of el.querySelectorAll('.cat')) {
    c.addEventListener('click', (e) => {
      if (e.detail === 0 || !fan) toggle(c.dataset.kind);
    });
    c.addEventListener('pointerdown', (e) => {
      if (!fan || e.button > 0) return;
      e.preventDefault();
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* a made-up pointer */
      }
      const r = c.getBoundingClientRect();
      held = {
        id: e.pointerId,
        kind: c.dataset.kind,
        x: e.clientX,
        y: e.clientY,
        cx: r.left + Math.min(r.width / 2, 40),
        cy: r.top + r.height / 2,
      }; // a wide button: the fan from its left end
      held.timer = setTimeout(() => openFan(), HOLD);
      addEventListener('pointermove', onMove, true);
      addEventListener('pointerup', onUp, true);
      addEventListener('pointercancel', onCancel, true);
    });
  }
  const stopScroll = (e) => {
    if (held?.opened) e.preventDefault();
  };
  addEventListener('touchmove', stopScroll, { passive: false });

  const petal = (cls, M, label, n = 0) =>
    `<div class="petal ${cls} ${M.kind}">${figure(M)}<span>${label}</span>${n > 1 ? `<i>${n}</i>` : ''}</div>`;
  function openFan() {
    const K = held && kinds.find((k) => k.id === held.kind);
    if (!K) return;
    held.opened = true;
    const n = K.subs.length,
      span = Math.min(SPAN, (n - 1) * 40) * (Math.PI / 180),
      k = Math.min(1, (innerHeight / 2 - 44) / (Math.max(R1, n > 1 ? (GAP * (n - 1)) / span : 0) + OUT)), // a low screen (a phone sideways): all of it smaller
      r1 = k * Math.max(R1, n > 1 ? (GAP * (n - 1)) / span : 0),
      r2 = r1 + k * OUT,
      cy = Math.max(r2 + 40, Math.min(innerHeight - r2 - 40, held.cy)),
      cx = Math.min(held.cx, innerWidth - 36);
    Object.assign(held, { fx: cx, fy: cy, r2, k, near: Math.max(40, NEAR * k) });
    fanEl.style.setProperty('--k', k.toFixed(3));
    fanEl.innerHTML =
      `<div class="hub" style="left:${cx}px;top:${cy}px"></div>` +
      K.subs.map((S) => petal('sub', S.moves[0], S.name, S.moves.length)).join('');
    held.subs = K.subs.map((S, i) => {
      const a = Math.PI + span / 2 - (n > 1 ? (span * i) / (n - 1) : span / 2), // the first one at the top, as in the list
        e = fanEl.querySelectorAll('.sub')[i],
        x = cx + r1 * Math.cos(a),
        y = cy + r1 * Math.sin(a);
      e.style.left = `${x}px`;
      e.style.top = `${y}px`;
      return { el: e, x, y, a, S };
    });
    held.vars = [];
    held.sub = null;
    held.pick = null;
    fanEl.hidden = false;
    fanEl.className = 'open';
    navigator.vibrate?.(10);
    if (n === 1) showVars(held.subs[0]); // one kind only: its moves at once
  }
  function showVars(s) {
    if (held.sub === s) return;
    held.sub = s;
    for (const v of held.vars) v.el.remove();
    for (const q of held.subs) q.el.classList.toggle('open', q === s);
    const m = s.S.moves.length,
      step = ((GAP - 6) * held.k) / held.r2, // on the outer arc, next to each other, around the angle of their sub-type
      a0 = s.a + ((m - 1) * step) / 2;
    held.vars = s.S.moves.map((M, i) => {
      const a = a0 - i * step,
        x = Math.max(40, Math.min(innerWidth - 40, held.fx + held.r2 * Math.cos(a))),
        y = Math.max(40, Math.min(innerHeight - 40, held.fy + held.r2 * Math.sin(a)));
      fanEl.insertAdjacentHTML('beforeend', petal('var', M, M.short));
      const e = fanEl.lastElementChild;
      e.dataset.move = M.id;
      e.style.left = `${x}px`;
      e.style.top = `${y}px`;
      return { el: e, x, y, id: M.id };
    });
  }
  function onMove(e) {
    if (!held || e.pointerId !== held.id) return;
    if (!held.opened) {
      if (Math.hypot(e.clientX - held.x, e.clientY - held.y) > 14) {
        clearTimeout(held.timer); // a slide before the fan came: nothing
        held.moved = true;
      }
      return;
    }
    e.preventDefault();
    let best = null,
      d = held.near;
    for (const p of [...held.vars, ...held.subs]) {
      const q = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (q < d) {
        d = q;
        best = p;
      }
    }
    if (best && !best.id) showVars(best);
    const pick = best?.id ? best : null;
    if (pick !== held.pick) {
      held.pick = pick;
      for (const v of held.vars) v.el.classList.toggle('on', v === pick);
      if (pick) navigator.vibrate?.(6);
    }
    held.lx = e.clientX;
    held.ly = e.clientY;
  }
  function onUp(e) {
    if (!held || e.pointerId !== held.id) return;
    const h = held;
    end();
    if (!h.opened) {
      if (!h.moved) toggle(h.kind); // a tap
      return;
    }
    const x = h.lx ?? h.x,
      y = h.ly ?? h.y;
    const id = h.pick ? h.pick.id : h.sub && Math.hypot(x - h.sub.x, y - h.sub.y) < h.near ? h.sub.S.moves[0].id : '';
    if (id) {
      ask(id);
      setOpen(h.kind); // so that he sees what he is doing, lit in the list
    } else if (Math.hypot(x - h.x, y - h.y) < 30) toggle(h.kind); // held and let go where it was: the list
  }
  function onCancel(e) {
    if (held && e.pointerId === held.id) end();
  }
  function end() {
    if (held) clearTimeout(held.timer);
    held = null;
    removeEventListener('pointermove', onMove, true);
    removeEventListener('pointerup', onUp, true);
    removeEventListener('pointercancel', onCancel, true);
    fanEl.hidden = true;
    fanEl.className = '';
    fanEl.innerHTML = '';
  }

  // ---- what he does, on the buttons
  let seen = '';
  function show({ now, next, arrived, queue = [], pace = 0, free = false, beatOn = false, mark = '' }, force = false) {
    const key = `${now} ${arrived} ${next} ${queue.join()} ${free} ${beatOn} ${pace} ${mark} ${open}`;
    if (key === seen && !force) return;
    seen = key;
    if (mark && kindOfMove.get(mark) !== open) setOpen(kindOfMove.get(mark) || open);
    const lit = arrived || !next ? now : '';
    for (const b of el.querySelectorAll('.mv')) {
      const id = b.dataset.move,
        q = queue.indexOf(id);
      b.classList.toggle('on', id === lit);
      b.classList.toggle('next', id === next);
      b.classList.toggle('mark', id === mark);
      b.dataset.q = q >= 0 ? q + 1 : id === now && arrived && pace ? '»'.repeat(pace) : '';
    }
    for (const c of el.querySelectorAll('.cat')) {
      const k = c.dataset.kind;
      c.classList.toggle('on', kindOfMove.get(lit) === k);
      c.classList.toggle('next', kindOfMove.get(next) === k && next !== lit);
    }
    el.querySelector('[data-move=free]').setAttribute('aria-pressed', !!free);
    el.querySelector('[data-beat]').setAttribute('aria-pressed', !!beatOn);
  }
  return {
    el,
    kinds,
    get fan() {
      return fan;
    },
    show,
    open: setOpen,
    reveal: (id) => kindOfMove.has(id) && kindOfMove.get(id) !== open && setOpen(kindOfMove.get(id)),
    hide() {
      end();
      el.hidden = true;
    },
    unhide() {
      el.hidden = false;
      seen = '';
    },
  };
}
