// The frame of the screen (everyone but ?classic=1): puts the page's elements into the new layout, keeps their ids, and
// looks after what the layout itself does: the row of pieces at the bottom, the card on the right (a sheet on a phone),
// and that what you look at stands in the middle of what you can see, not behind the card. Styles: css/studio.css.
import { ctx } from '../ctx.js';
import { ICONS as I } from '../icons.js';
import { OBSTACLES, TYPES } from '../scene-format.js';
import { esc } from '../util.js';
import { onFrame, ORDER } from '../loop.js';
import { canRedo, canUndo, designForMe, redo, undo } from '../design/edits.js';
import { makeCourseNow } from '../design/parkour-edit.js';
import { arm, disarm, short } from './palette.js';
import { $ } from './dom.js';
import { cancelAll } from './keys.js';
import { fillRanges, lookAround } from './panels/views.js';
import { touchDevice } from '../render/quality.js';

export const sheetLayout = () => innerWidth < 560 || (innerWidth < 820 && innerHeight > 500); // the card is a sheet at the bottom: the same words as in css/studio.css
export const smallScreen = () => sheetLayout() || innerHeight < 500; // a phone, either way up: the card starts folded

const layer = (id, icon, words, title, on) =>
  `<button id="${id}" class="${on ? 'on' : ''}" title="${title}" aria-label="${words}">${icon}<span>${words}</span></button>`;
export function buildShell() {
  document.documentElement.classList.toggle('touch', touchDevice());
  const site = $('site'),
    top = $('top');
  top.innerHTML = `<div class="slab place"><h1>${I.tree}<span>Nature Studio</span></h1></div>
    <div class="slab layers">${layer('bImg', I.photo, 'Photo', 'The aerial photo on the ground (needs the internet)', true)}${layer('bGrass', I.grass, 'Grass', 'Grass, ferns and what lies on the forest floor', true)}${layer('bCloud', I.points, 'Laser', 'The points the laser measured from the air')}${layer('bHam', I.spots, 'Spots', 'Show every tree you can build on, and the pairs for a hammock')}<i class="gap"></i>${layer('bHome', I.site, 'Whole site', 'Fly back to the whole site (H)')}</div>
    <div class="slab hist"><button id="pUndo" class="square" title="Undo (Ctrl+Z)" aria-label="Undo">${I.undo}</button><button id="pRedo" class="square" title="Redo (Ctrl+Y)" aria-label="Redo">${I.redo}</button><button id="bWarn" class="square" title="What is estimated" aria-label="What is estimated">${I.warn}</button></div>
    <button id="bMode" class="playbtn" title="Move through it">${I.run}<span>Play</span></button>`;
  site.title = 'Another place';
  site.setAttribute('aria-label', 'Place');
  top.querySelector('.place').append(Object.assign(document.createElement('span'), { id: 'siteName' }), site);
  site.addEventListener('change', namePlace);
  $('warnbar').innerHTML =
    `<b>What is estimated here.</b> Trunks are guessed from the crown until you measure one. The wood strengths are unchecked, and blue limbs are guesses of the model. This is not an engineer's approval: where to build stays your call. <a href="#" id="warnClose">Hide</a>`;
  for (const [id, icon, words] of [
    ['navTool', I.hand, 'A drag moves the ground'],
    ['navZoomIn', I.plus, 'Nearer (+)'],
    ['navZoomOut', I.minus, 'Further (-)'],
    ['navHelp', I.help, 'How to look around'],
  ]) {
    const b = $(id);
    b.innerHTML = icon;
    b.title = words;
    b.setAttribute('aria-label', words);
  }
  $('navCompass').title = 'North up (N)';
  $('nav2d3d').title = 'From above, or tilted (Space)';
  $('compassSvg').innerHTML =
    '<circle cx="20" cy="20" r="17.5" fill="none" stroke="rgba(243,234,217,.2)" stroke-width="1.2"/><path d="M20 5l4.2 15h-8.4z" fill="#f2b84b"/><path d="M20 35l4.2-15h-8.4z" fill="#7d7160"/>';
  $('navHelpCard').innerHTML =
    `<header><h4>Looking around</h4><button class="square quiet" id="navHelpX" aria-label="Close">${I.close}</button></header><div></div>`;
  $('navHelpX').onclick = () => $('navHelpCard').classList.remove('open');
  $('navHelp').addEventListener('click', () => {
    $('navHelpCard').lastChild.innerHTML = lookAround();
  });
  $('tabs').querySelector('[data-tab=about]').textContent = 'About';
  $('bMin').title = 'Fold or open this card';
  const say = document.createElement('div');
  say.id = 'say';
  say.append($('hint'), $('toast'));
  document.body.append(say);
  $('hint').setAttribute('role', 'status');
  $('toast').setAttribute('role', 'status');
  buildTray();
  addEventListener('resize', () => {
    dir = null;
  });
  if (!ctx.SHOT) onFrame('room beside the card', makeRoom, ORDER.camera);
}

// The menu of places shows the part of the name that tells it apart ("Creek Valley"), its list the whole name.
// The menu itself lies over these words, unseen, and is what gets the click and the keys.
export const shortPlace = (name) =>
  String(name || '')
    .split(' — ')
    .pop()
    .replace(/ \(.*\)$/, '')
    .replace(/^./, (c) => c.toUpperCase());
function namePlace() {
  const o = $('site').selectedOptions[0],
    t = shortPlace(o?.textContent);
  if ($('siteName').textContent !== t) $('siteName').textContent = t;
  $('site').title = o ? `${o.textContent}. Another place` : 'Another place';
}

// ---------------------------------------------------------------- the row of pieces
const GROUPS = [
  [
    'struct',
    'Structures',
    ['platform', 'deck', 'net', 'hammock', 'swing', 'bridge', 'portaledge', 'cabin'].map((k) => [
      k,
      I[k],
      short[k],
      TYPES[k].title,
    ]),
  ],
  ['obs', 'Obstacles', Object.entries(OBSTACLES).map(([k, T]) => ['obs:' + k, I[k], T.short, T.title])],
  [
    'course',
    'Course',
    [
      ['course:start', I.start, 'Start', 'Where a run starts'],
      ['course:cp', I.cp, 'Gate', 'A gate to run through, in order'],
      ['course:finish', I.finish, 'Finish', 'The finish'],
      ['', I.autoCourse, 'Auto', 'Make a course through what is here'],
    ],
  ],
];
const piece = ([type, icon, words, title]) =>
  `<button class="pal-btn" ${type ? `data-t="${type}"` : 'id="pCourse"'} title="${esc(title)}" aria-pressed="false">${icon}<span>${words}</span></button>`;
function buildTray() {
  const box = $('palette');
  box.setAttribute('role', 'toolbar');
  box.setAttribute('aria-label', 'Pieces to place');
  box.innerHTML = `<div class="pal-cats">${GROUPS.map(([k, words]) => `<button data-cat="${k}">${words}</button>`).join('')}</div>
    <div class="pal-row"><button class="pal-btn" id="pDesign" title="Let the studio design something for the chosen tree, or for the best one">${I.sparkle}<span>Design it</span></button><div class="pal-items">${GROUPS.map(([k, words, list]) => `<div class="pal-group" data-group="${k}" aria-label="${words}">${list.map(piece).join('')}</div>`).join('')}</div></div>`;
  for (const b of box.querySelectorAll('[data-t]')) b.onclick = () => arm(b.dataset.t);
  $('pDesign').onclick = () => {
    disarm();
    designForMe();
  };
  $('pCourse').onclick = () => {
    disarm();
    makeCourseNow();
  };
  $('pUndo').onclick = undo;
  $('pRedo').onclick = redo;
  // where the row does not fit: a tap on a heading brings that group to the front, a swipe does too
  const row = box.querySelector('.pal-items'),
    group = (k) => row.querySelector(`[data-group="${k}"]`);
  for (const b of box.querySelectorAll('[data-cat]'))
    b.onclick = () => {
      ctx.palCat = b.dataset.cat;
      row.scrollTo({ left: Math.max(0, group(ctx.palCat).offsetLeft - row.offsetLeft - 8), behavior: 'smooth' });
      drawTray();
    };
  const ends = () => {
    box.classList.toggle('more', row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
    box.classList.toggle('less', row.scrollLeft > 4);
  };
  row.addEventListener(
    'scroll',
    () => {
      ends();
      const x = row.scrollLeft + row.offsetLeft + 60,
        at =
          row.scrollLeft + row.clientWidth >= row.scrollWidth - 4
            ? 'course'
            : GROUPS.map(([k]) => k)
                .filter((k) => group(k).offsetLeft <= x)
                .pop();
      if (at && at !== ctx.palCat) {
        ctx.palCat = at;
        drawTray();
      }
    },
    { passive: true },
  );
  row.addEventListener(
    'wheel',
    (e) => {
      if (!e.deltaX && row.scrollWidth > row.clientWidth) {
        row.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    },
    { passive: false },
  );
  new ResizeObserver(ends).observe(row);
  drawTray();
}
export function drawTray() {
  const box = $('palette');
  if (!box.firstElementChild) return;
  for (const b of box.querySelectorAll('[data-t]')) {
    const on = ctx.armed === b.dataset.t;
    if (on && !b.classList.contains('armed'))
      b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    b.classList.toggle('armed', on);
    b.setAttribute('aria-pressed', on);
  }
  const at = !ctx.armed
    ? ctx.palCat
    : ctx.armed.startsWith('obs:')
      ? 'obs'
      : ctx.armed.startsWith('course:')
        ? 'course'
        : 'struct'; // the heading of what is being placed
  for (const b of box.querySelectorAll('[data-cat]')) b.classList.toggle('on', b.dataset.cat === at);
  $('pUndo').disabled = !canUndo();
  $('pRedo').disabled = !canRedo();
}

// ---------------------------------------------------------------- the card
let shownTab = '';
// a finger taps, a mouse clicks: the cards are written for the mouse
function forFingers(root) {
  if (!document.documentElement.classList.contains('touch')) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const t = w.currentNode;
    if (/click/i.test(t.data) && t.parentElement.tagName !== 'TEXTAREA')
      t.data = t.data.replace(/\bclick\b/g, 'tap').replace(/\bClick\b/g, 'Tap');
  }
}
export function panelDrawn(body) {
  namePlace();
  fillRanges(body);
  forFingers(body);
  const now =
    ctx.tab + (ctx.tab === 'tree' ? ctx.sel.trees.join() : ctx.tab === 'item' ? ctx.sel.comp || ctx.sel.obs : '');
  if (now !== shownTab) {
    shownTab = now;
    body.scrollTop = 0;
  }
  $('tabs')
    .querySelector('[data-tab=item]')
    .classList.toggle('faint', !(ctx.sel.comp || ctx.sel.obs || ctx.sel.course));
}
export const foldIcon = (folded) => (folded === sheetLayout() ? I.up : I.down);

// ---------------------------------------------------------------- what you look at stands in the middle of the free part of the screen
let dir = null,
  dx = 0,
  dy = 0,
  set = false;
function makeRoom(dt) {
  const cam = ctx.camera,
    W = innerWidth,
    H = innerHeight,
    away = ctx.mode !== 'design' || document.body.classList.contains('clean');
  if (!dir || dir.key !== `${W}x${H}${document.body.className}`) {
    const r = $('panel').getBoundingClientRect(),
      open = !away && !document.body.classList.contains('pmin');
    dir = {
      key: `${W}x${H}${document.body.className}`,
      x: open && !sheetLayout() ? (W - r.left) / 2 : 0,
      y: open && sheetLayout() ? (H - r.top + (H - r.top > 60 ? 70 : 0)) / 2 - 40 : 0,
    };
  }
  const k = away ? 1 : 1 - Math.exp(-dt * 7);
  dx += (dir.x - dx) * k;
  dy += (dir.y - dy) * k;
  if (Math.abs(dir.x - dx) < 0.3) dx = dir.x;
  if (Math.abs(dir.y - dy) < 0.3) dy = dir.y;
  if (!dx && !dy) {
    if (set) {
      cam.clearViewOffset();
      set = false;
    }
    return;
  }
  const v = cam.view;
  if (set && v?.enabled && v.offsetX === dx && v.offsetY === dy && v.fullWidth === W && v.fullHeight === H) return;
  cam.setViewOffset(W, H, dx, dy, W, H);
  set = true;
}

// ---------------------------------------------------------------- words: no emoji, "click" for a mouse and "tap" for a finger
const SAY = [
  [/then ✨/g, 'then Design it'],
  [/In 🏃 Move:/g, 'In Play:'],
  [/Go to 🏃 Move to run it/g, 'Press Play to run it'],
  [/Tap 🏁 to run it/g, 'Press R, or Run the course in the pause menu'],
  [/↶ Undo/g, 'Undo'],
  [/in Tree tab/g, 'on the Tree tab'],
  [/ · Esc (cancels|stops)/g, ''],
  [/ · tap the button again to stop/g, ''],
  [/tree respect/g, 'score'],
  [/ · /g, ', '],
];
export function tidy(html) {
  let t = String(html);
  for (const [a, b] of SAY) t = t.replace(a, b);
  t = t
    .replace(/[\p{Extended_Pictographic}️‍]/gu, (c) => (c === '©' || c === '®' || c === '™' ? c : ''))
    .replace(/^\s+/, '')
    .replace(/ {2,}/g, ' ');
  const touch = document.documentElement.classList.contains('touch');
  return touch
    ? t.replace(/\bclick\b/g, 'tap').replace(/\bClick\b/g, 'Tap')
    : t.replace(/\btap\b/g, 'click').replace(/\bTap\b/g, 'Click');
}
export function drawHint(text) {
  const e = $('hint');
  e.style.display = text ? 'flex' : 'none';
  if (!text) {
    e.textContent = '';
    return;
  }
  const touch = document.documentElement.classList.contains('touch'),
    t = tidy(text)
      .replace(' · R rotates', '')
      .replace(', R rotates', touch ? '' : '. R turns it');
  e.innerHTML = `<span>${esc(t)}</span><button>${touch ? 'Cancel' : 'Esc'}</button>`;
  e.lastChild.onclick = cancelAll;
}
