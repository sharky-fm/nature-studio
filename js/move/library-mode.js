// The Move Library, a way to move (js/move/modes.js, "Move library"): every move he has, from every catalogue, in one list by category,
// on a practice floor where he is. Tap one and he does it; slow it, stop it, go frame by frame, mirror it, walk round him with the
// camera; put moves in a chain and he plays them one into the next; like a move and it stays liked on this device.
// The switch of the part parts/library: the only file of it that knows the app. Loaded by the mode's enter, never before.
//   the rules   js/library/catalogue.js (the list), kinds.js (what each move is), player.js (time), favourites.js (kept liked)
//   the figure  js/library/pose.js (recorded moves), js/anim/library-made.js (moves of code), js/anim/library.js (the Performer's tick)
//   keys        Space play / pause    Left Right a frame    [ ] slower, faster    L loop    M mirror    F like the move that is on
import * as THREE from 'three';
import { onFrame, ORDER } from '../loop.js';
import { setShadows } from '../render/shadows.js';
import { layBoard } from './break.js';
import { openBook, openFreeBook } from './break-book.js';
import { buildCatalogue, pick } from '../library/catalogue.js';
import { CATEGORIES, subLabel } from '../library/kinds.js';
import { Favourites } from '../library/favourites.js';
import { Player, PLAY } from '../library/player.js';
import { MovePoser } from '../library/pose.js';
import { madeMoves } from '../anim/library-made.js';
import { Studio } from '../anim/library.js';
import { StaffLook } from '../anim/staff-look.js'; // the wood, for the moves of the staff

export const LIB = {
  mat: 2.8, // m: the radius of the practice floor
  far: 4.4, // m: the camera from him, on a wide screen (a phone: 5.4)
  first: 'clip:idle', // what he does when the library opens
  views: { front: [0, 0.12], side: [Math.PI / 2, 0.12], back: [Math.PI, 0.12], top: [0.35, 1.32] }, // [round him from his face (rad), up (rad)]
};
const KEEP = 'nature-studio:library-last'; // the move that was on, for the next visit

let m = null,
  on = false,
  P = null,
  studio = null,
  player = null,
  favs = null,
  poser = null,
  cat = null, // the catalogue
  stage = null, // { x, y, z, yaw }
  mat = null,
  props = null,
  el = null,
  hooked = false,
  m2m = false,
  view = null, // the camera on its way to a view: { from: [az, el, r], to, t }
  ask = { words: '', cat: '', only: '', set: 'all' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const icon = (d, fill = false) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  star: '<path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12"/>',
  back: '<path d="M7 6v12M18 6.5l-8 5.5 8 5.5z"/>',
  fore: '<path d="M17 6v12M6 6.5l8 5.5-8 5.5z"/>',
  add: '<path d="M12 6v12M6 12h12"/>',
  sheet: '<path d="M6 15l6-6 6 6"/>',
  loop: '<path d="M17 3l3 3-3 3"/><path d="M4 12V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3"/><path d="M20 12v3a3 3 0 0 1-3 3H4"/>',
  mirror: '<path d="M12 3v18M9 7L4 12l5 5zM15 7l5 5-5 5z"/>',
};
const phone = () => document.documentElement.classList.contains('touch') && innerWidth < 760;
const kept = () => {
  try {
    return localStorage.getItem(KEEP);
  } catch {
    return null;
  }
};

export async function enter(mover) {
  m = mover;
  on = true;
  if (!document.getElementById('libraryCss'))
    document.head.append(
      Object.assign(document.createElement('link'), {
        id: 'libraryCss',
        rel: 'stylesheet',
        href: new URL('../../css/library.css', import.meta.url).href,
      }),
    );
  loading ||= load();
  if (!(await loading) || !on) return;
  hook();
  if (m.on) begin(); // else when the play screen is there (hook, every frame): a visit that starts in this mode starts in the design screen
}
// once: the athlete, the books, the list
let loading = null,
  live = false; // the floor is laid and he is on it
async function load() {
  await m.animator?.ready;
  P = m.animator?.P;
  if (!P) {
    m.say('The move library needs the athlete, and he could not be loaded', 5000);
    loading = null;
    return false;
  }
  const free = await openFreeBook().catch(() => null),
    own = await openBook().catch(() => null),
    books = [free, own?.private ? own : null].filter(Boolean);
  poser = new MovePoser(P.rig, P.clips);
  for (const B of books) poser.addBook(B);
  m2m = P.clips.has('tightrope');
  cat = buildCatalogue({ clips: P.clips, books, made: madeMoves() });
  favs = new Favourites(typeof localStorage === 'undefined' ? null : localStorage);
  player = new Player();
  studio = new Studio(P, poser);
  studio.player = player;
  player.play(cat.byId.get(kept()) || cat.byId.get(LIB.first));
  return true;
}
function begin() {
  if (live) return;
  live = true;
  if (!m.body) {
    const t = m.api.controls.target;
    m.dropAt(new THREE.Vector3(t.x, m.terrainY(t.x, t.z) + 0.3, t.z));
  }
  floor();
  P.studio = studio;
  m.rules.dance = hold;
  m.rig.studio = look;
  draw();
  turnTo('front', true);
}

export function leave() {
  on = false;
  if (!m || !live) return;
  live = false;
  if (P?.studio === studio) P.studio = null;
  if (m.rules.dance === hold) m.rules.dance = null;
  if (m.rig.studio === look) m.rig.studio = null;
  if (el) el.hidden = true;
  if (mat) mat.visible = false;
  if (props) props.visible = false;
  staff?.hide();
  const b = m.body;
  if (b && stage) {
    b.pos.y = Math.max(m.terrainY(b.pos.x, b.pos.z), stage.ground);
    b.vel.set(0, 0, 0);
    m.view.cut(b);
    m.applyCam?.(true);
  }
}

// ---------------------------------------------------------------- the practice floor: a clear, level place near him
function floor() {
  const b = m.body,
    W = m.rules.world,
    spot = layBoard(W, b.pos.x, b.pos.z, b.pos.y, 2.2) || { x: b.pos.x, z: b.pos.z };
  let top = -Infinity,
    low = Infinity;
  for (let k = 0; k < 17; k++) {
    const r = k ? LIB.mat * (k > 8 ? 1 : 0.55) : 0,
      a = k * 0.785,
      x = spot.x + Math.sin(a) * r,
      z = spot.z + Math.cos(a) * r,
      y = m.support ? m.support(x, z, b.pos.y + 1.5, b.pos.y + 1.5, {}).y : m.terrainY(x, z);
    top = Math.max(top, y);
    low = Math.min(low, y);
  }
  stage = { x: spot.x, y: top + 0.08, z: spot.z, yaw: b.yaw, ground: low };
  studio.stage = stage;
  b.pos.set(stage.x, stage.y, stage.z);
  b.vel.set(0, 0, 0);
  b.state = 'ground';
  m.view.cut(b);
  if (!mat) {
    mat = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 48),
      new THREE.MeshStandardMaterial({ color: 0x35566e, roughness: 0.92 }),
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.93, 0.96, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xe9e2cf, transparent: true, opacity: 0.55 }),
    );
    ring.position.y = 0.502;
    mat.userData.library = 'floor';
    mat.add(ring);
    setShadows(mat);
    m.group.add(mat);
    props = new THREE.Group();
    m.group.add(props);
  }
  const deep = stage.y - low + 0.3;
  mat.scale.set(LIB.mat, deep, LIB.mat);
  mat.position.set(stage.x, stage.y - deep / 2, stage.z);
  mat.visible = true;
}

// what a move is about: a block, a ledge, a bar (js/anim/library.js studio.prop), on the floor in the frame of the stage
let propKey = '',
  staff = null; // the staff in his hands (js/anim/staff-look.js), made the first time a move of the staff is played
function showProp(Q) {
  const key = Q ? `${Q.kind}${Q.h}${Q.z}${Q.d}${Q.across}` : '';
  props.visible = !!Q;
  if (key === propKey) return;
  propKey = key;
  props.clear();
  if (!Q) return;
  const wood = new THREE.MeshStandardMaterial({
      color: 0x8a7458,
      roughness: 0.85,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }), // seen through: from the front it would hide him
    s = Math.sin(stage.yaw),
    c = Math.cos(stage.yaw);
  let o;
  if (Q.kind === 'bar') {
    o = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, Q.across ? 7 : 1.8, 12), wood);
    o.rotation.set(Q.across ? Math.PI / 2 : 0, 0, Q.across ? 0 : Math.PI / 2);
    o.position.set(0, Q.h, 0);
  } else {
    o = new THREE.Mesh(new THREE.BoxGeometry(1.8, Q.h, Q.d || 0.4), wood);
    o.position.set(0, Q.h / 2, 0);
  }
  setShadows(o);
  props.add(o);
  props.position.set(stage.x + s * Q.z, stage.y, stage.z + c * Q.z);
  props.rotation.y = stage.yaw;
}

// ---------------------------------------------------------------- the rules: he stays on the floor, the player's clock goes on
function hold(R, dt) {
  const b = R.body;
  b.pos.set(stage.x, stage.y, stage.z);
  b.vel.set(0, 0, 0);
  b.state = 'ground';
  player.tick(dt);
  return true;
}

// ---------------------------------------------------------------- the camera: round the floor, the views
const target = new THREE.Vector3();
function look() {
  const { camera, controls } = m.api,
    hips = P.G.p,
    y = Math.min(stage.y + 2, Math.max(stage.y + 0.7, hips[4] + 0.1));
  // he stands in the middle of what the panel leaves free: left of a column on the right, above a sheet at the bottom
  const r = el && !el.hidden ? el.getBoundingClientRect() : null,
    far = camera.position.distanceTo(controls.target) || LIB.far,
    high = 2 * far * Math.tan((camera.fov * Math.PI) / 360),
    wide = high * camera.aspect;
  let side = 0,
    down = 0;
  if (r?.width && r.left > innerWidth * 0.3) side = ((innerWidth - r.left) / 2 / innerWidth) * wide;
  else if (r?.height && r.top > innerHeight * 0.15) down = ((innerHeight - r.top) / 2 / innerHeight) * high;
  const dx = controls.target.x - camera.position.x,
    dz = controls.target.z - camera.position.z,
    l = Math.hypot(dx, dz) || 1;
  target.set(stage.x - (dz / l) * side, y - down, stage.z + (dx / l) * side); // moved to the right of the view: he is drawn further left
  const d = target
    .clone()
    .sub(controls.target)
    .multiplyScalar(view ? 1 : 0.15);
  controls.target.add(d);
  camera.position.add(d);
  if (view) {
    view.t = Math.min(1, view.t + 1 / 60 / 0.45);
    const k = view.t * view.t * (3 - 2 * view.t),
      az = view.from[0] + angle(view.to[0] - view.from[0]) * k,
      e = view.from[1] + (view.to[1] - view.from[1]) * k,
      r = view.from[2] + (view.to[2] - view.from[2]) * k;
    camera.position.set(
      controls.target.x + Math.sin(az) * Math.cos(e) * r,
      controls.target.y + Math.sin(e) * r,
      controls.target.z + Math.cos(az) * Math.cos(e) * r,
    );
    if (view.t >= 1) view = null;
  }
  camera.lookAt(controls.target);
}
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function turnTo(name, now = false) {
  const { camera, controls } = m.api,
    [a, e] = LIB.views[name],
    o = camera.position.clone().sub(controls.target),
    r0 = o.length() || LIB.far;
  view = {
    from: [Math.atan2(o.x, o.z), Math.asin(Math.max(-1, Math.min(1, o.y / r0))), r0],
    to: [stage.yaw + a, e, phone() ? LIB.far + 1 : LIB.far],
    t: now ? 1 : 0,
  };
  if (now) {
    controls.target.set(stage.x, stage.y + 1, stage.z);
    view.from = view.to;
    look();
  }
  for (const b of el.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === name);
}

// ---------------------------------------------------------------- the panel
function draw() {
  if (!el) {
    el = document.createElement('div');
    el.id = 'library';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Move library');
    m.ui.dom.append(el);
    el.innerHTML = `
      <div class="head"><button class="grip" data-sheet aria-expanded="false" title="The list of moves">${icon(ICON.sheet)}<span>Moves</span></button>
        <input type="search" placeholder="Search moves" aria-label="Search moves" enterkeyhint="search"><b class="count"></b></div>
      <div class="chips" role="toolbar" aria-label="Categories"></div>
      <div class="filters"><button data-only="fav" aria-pressed="false" title="Only the moves you like">${icon(ICON.star, true)}<span>Favourites</span></button>
        <span class="sets"><button data-set="all" aria-pressed="true">All</button><button data-set="open" aria-pressed="false" title="The moves anyone may have">Open</button><button data-set="own" aria-pressed="false" title="The moves only on this computer">Private</button></span></div>
      <ul class="list" aria-label="Moves"></ul>
      <div class="chain" hidden><span class="what">Chain</span><span class="links"></span><button data-chain>Play chain</button><button data-clear title="Empty the chain">Clear</button></div>
      <div class="deck">
        <div class="now"><button class="fav" data-favnow aria-pressed="false" title="Like this move (F)">${icon(ICON.star, true)}</button><span><b></b><small></small></span><span class="time"></span></div>
        <input class="scrub" type="range" min="0" max="1000" value="0" aria-label="Where in the move">
        <div class="keys"><button data-step="-1" title="A frame back (Left)" aria-label="A frame back">${icon(ICON.back)}</button><button data-pause title="Play or stop (Space)" aria-label="Play or stop"></button><button data-step="1" title="A frame on (Right)" aria-label="A frame on">${icon(ICON.fore)}</button>
          <span class="speeds" role="group" aria-label="Speed">${PLAY.speeds.map((s) => `<button data-speed="${s}" aria-pressed="${s === 1}">${s === 0.25 ? '¼' : s === 0.5 ? '½' : s}×</button>`).join('')}</span>
          <button data-loop aria-pressed="true" title="Round again (L)">${icon(ICON.loop)}<span>Loop</span></button><button data-mirror aria-pressed="false" title="The other side (M)">${icon(ICON.mirror)}<span>Mirror</span></button></div>
        <div class="views" role="group" aria-label="Camera">${Object.keys(LIB.views)
          .map((v) => `<button data-view="${v}" aria-pressed="false">${v[0].toUpperCase() + v.slice(1)}</button>`)
          .join('')}</div>
      </div>`;
    wire();
  }
  el.hidden = false;
  el.classList.toggle('low', true);
  el.querySelector('.sets').hidden = !cat.counts.own;
  chips();
  list();
  shown();
}
function chips() {
  const n = cat.counts.cat;
  el.querySelector('.chips').innerHTML =
    `<button data-cat="" aria-pressed="${!ask.cat}">All<i>${cat.counts.all}</i></button>` +
    CATEGORIES.filter((c) => n[c.id])
      .map(
        (c) =>
          `<button data-cat="${c.id}" aria-pressed="${ask.cat === c.id}">${esc(c.label)}<i>${n[c.id]}</i></button>`,
      )
      .join('');
}
function list() {
  const L = pick(cat.list, { ...ask, favs }),
    now = player.move?.id;
  el.querySelector('.count').textContent = `${L.length}`;
  let last = '';
  el.querySelector('.list').innerHTML =
    L.map((M) => {
      const group = favs.has(M.id) ? 'fav' : `${M.cat}/${M.sub}`,
        head =
          group !== last
            ? `<li class="group" role="presentation">${group === 'fav' ? 'Favourites' : esc(`${ask.cat ? '' : CATEGORIES.find((c) => c.id === M.cat).label + ': '}${subLabel(M.cat, M.sub)}`)}</li>`
            : '';
      last = group;
      return `${head}<li class="row${M.id === now ? ' on' : ''}${M.open ? '' : ' own'}" data-id="${esc(M.id)}"><button class="mv" data-go title="Play ${esc(M.name)}"><b>${esc(M.name)}</b><small>${esc(subLabel(M.cat, M.sub))} · ${esc(M.sourceLabel)}${M.open ? '' : ' · private'}</small></button><button class="add" data-add title="Add to the chain" aria-label="Add ${esc(M.name)} to the chain">${icon(ICON.add)}</button><button class="fav" data-fav aria-pressed="${favs.has(M.id)}" title="Like" aria-label="Like ${esc(M.name)}">${icon(ICON.star, true)}</button></li>`;
    }).join('') || `<li class="none">No move is called that${ask.only ? ' among your favourites' : ''}.</li>`;
}
function chain() {
  const C = el.querySelector('.chain');
  C.hidden = !player.chain.length;
  C.querySelector('.links').innerHTML = player.chain
    .map(
      (M, i) =>
        `<button data-link="${i}" class="${player.at === i ? 'on' : ''}" title="Take it out of the chain">${esc(M.name)}</button>`,
    )
    .join('');
}
// what is on: its name, the time, the buttons that say how
let was = '';
function shown() {
  const N = player.now,
    M = N.move;
  if (!M) return;
  const key = `${M.id}|${player.paused}|${player.speed}|${player.loop}|${player.mirror}|${favs.has(M.id)}|${player.at}|${player.chain.length}`;
  el.querySelector('.time').textContent = `${N.t.toFixed(2)} / ${M.dur.toFixed(2)} s`;
  const S = el.querySelector('.scrub');
  if (document.activeElement !== S || !S.matches(':active')) S.value = Math.round(N.u * 1000);
  if (key === was) return;
  was = key;
  el.querySelector('.now b').textContent = M.name;
  el.querySelector('.now small').textContent = `${subLabel(M.cat, M.sub)} · ${M.sourceLabel}`;
  el.querySelector('[data-favnow]').setAttribute('aria-pressed', favs.has(M.id));
  el.querySelector('[data-pause]').innerHTML = icon(player.paused ? ICON.play : ICON.pause, player.paused);
  el.querySelector('[data-loop]').setAttribute('aria-pressed', player.loop);
  el.querySelector('[data-mirror]').setAttribute('aria-pressed', player.mirror);
  for (const b of el.querySelectorAll('[data-speed]'))
    b.setAttribute('aria-pressed', +b.dataset.speed === player.speed);
  for (const r of el.querySelectorAll('.row')) r.classList.toggle('on', r.dataset.id === M.id);
  chain();
}

// every press, in one place
export const library = {
  get on() {
    return on && live;
  },
  play(id) {
    const M = cat.byId.get(id);
    if (!M) return false;
    player.play(M);
    try {
      localStorage.setItem(KEEP, id);
    } catch {
      /* private mode */
    }
    shown();
    return true;
  },
  like(id = player.move?.id) {
    if (!id) return false;
    const v = favs.toggle(id);
    list();
    shown();
    return v;
  },
  add(id) {
    const M = cat.byId.get(id);
    if (M) player.add(M);
    shown();
  },
  view: (name) => turnTo(name),
  find(words) {
    ask.words = words;
    el.querySelector('input[type=search]').value = words;
    list();
  },
  show(o) {
    Object.assign(ask, o);
    for (const b of el.querySelectorAll('[data-only]')) b.setAttribute('aria-pressed', ask.only === b.dataset.only);
    for (const b of el.querySelectorAll('[data-set]')) b.setAttribute('aria-pressed', ask.set === b.dataset.set);
    chips();
    list();
  },
  sheet(open = el.classList.contains('low')) {
    el.classList.toggle('low', !open);
    el.querySelector('[data-sheet]').setAttribute('aria-expanded', open);
  },
  state: () => ({
    ...player.now,
    move: player.move?.id,
    speed: player.speed,
    loop: player.loop,
    chain: player.chain.map((M) => M.id),
    favs: favs.list(),
    counts: cat.counts,
  }),
  get catalogue() {
    return cat;
  },
  get player() {
    return player;
  },
};
function wire() {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = b.closest('.row')?.dataset.id;
    if (b.matches('[data-go]')) {
      library.play(id);
      if (phone()) library.sheet(false);
    } else if (b.matches('[data-fav]')) library.like(id);
    else if (b.matches('[data-favnow]')) library.like();
    else if (b.matches('[data-add]')) library.add(id);
    else if (b.matches('[data-link]')) {
      player.drop(+b.dataset.link);
      shown();
    } else if (b.matches('[data-chain]')) {
      player.playChain();
      shown();
    } else if (b.matches('[data-clear]')) {
      player.clear();
      shown();
    } else if (b.matches('[data-cat]')) library.show({ cat: b.dataset.cat });
    else if (b.matches('[data-only]')) library.show({ only: ask.only === 'fav' ? '' : 'fav' });
    else if (b.matches('[data-set]')) library.show({ set: b.dataset.set });
    else if (b.matches('[data-pause]')) player.pause();
    else if (b.matches('[data-step]')) player.step(+b.dataset.step);
    else if (b.matches('[data-speed]')) player.speed = +b.dataset.speed;
    else if (b.matches('[data-loop]')) player.loop = !player.loop;
    else if (b.matches('[data-mirror]')) player.mirror = !player.mirror;
    else if (b.matches('[data-view]')) turnTo(b.dataset.view);
    else if (b.matches('[data-sheet]')) library.sheet();
    shown();
  });
  const S = el.querySelector('input[type=search]');
  S.addEventListener('input', () => {
    ask.words = S.value;
    list();
    if (phone() && S.value) library.sheet(true);
  });
  S.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const id = el.querySelector('.row')?.dataset.id;
      if (id) library.play(id);
      S.blur();
    } else if (e.key === 'Escape') S.blur();
    e.stopPropagation();
  });
  S.addEventListener('focus', () => phone() && library.sheet(true));
  el.querySelector('.scrub').addEventListener('input', (e) => {
    player.scrub(e.target.value / 1000);
    shown();
  });
}

// ---------------------------------------------------------------- keys, every frame
function hook() {
  if (hooked) return;
  hooked = true;
  addEventListener(
    'keydown',
    (e) => {
      if (!on || !m.on || m.paused || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || !document.getElementById('pmodes')?.hidden) return;
      const k = e.key.toLowerCase(),
        S = PLAY.speeds,
        i = S.indexOf(player.speed);
      if (k === ' ') player.pause();
      else if (k === 'arrowleft') player.step(-1);
      else if (k === 'arrowright') player.step(1);
      else if (k === '[') player.speed = S[Math.max(0, i - 1)];
      else if (k === ']') player.speed = S[Math.min(S.length - 1, i + 1)];
      else if (k === 'l') player.loop = !player.loop;
      else if (k === 'm') player.mirror = !player.mirror;
      else if (k === 'f') library.like();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
      shown();
    },
    true,
  );
  onFrame(
    'move library',
    () => {
      if (!on || !cat || !m.on) return;
      if (!live) begin();
      shown();
      showProp(studio.prop);
      if (player.now.move?.ref?.how === 'staff' && P.staff)
        (staff ||= new StaffLook(m.group)).show(P, m.animator.alpha ?? 1);
      else staff?.hide();
      if (!m2m && P.clips.has('tightrope')) {
        // Mesh2Motion's moves came after the list was made
        m2m = true;
        cat = buildCatalogue({
          clips: P.clips,
          books: [...poser.books.values()].map((B) => B.book),
          made: madeMoves(),
        });
        draw();
      }
    },
    ORDER.hud,
  );
  onFrame(
    'move library in the design screen',
    () => {
      if (!m.on && mat?.visible) {
        mat.visible = false;
        props.visible = false;
      } else if (m.on && live && mat && !mat.visible) mat.visible = true;
    },
    ORDER.last,
  );
}
