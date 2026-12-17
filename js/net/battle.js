// Breakdance battles in the page: a circle on the ground (the cypher), the bar over the scene, the turns, the vote, the result. The rules
// are js/net/battle-rules.js (no DOM); the room carries them as { t: 'b' } rows (js/net/together.js, server/room.js). Loaded the first time
// a battle is wanted: the Battle button of breakdance mode (js/move/break-menu.js), Pause > Play together, or a row of another page.
//   openHere()   a cypher where you stand; when there is one here already you join it; with nobody else at this place, a practice
//   In a turn the dancer is put in the middle in breakdance mode, everybody else at the edge, facing in, with a camera of his own on the
//   dancer (move the stick and it is yours again; Watch brings it back). Everybody here hears the beat of breakdance mode on the clock
//   of the turn, and the dancer's steps lock to it. The moves he hits go to all as he hits them; at the end each one votes (not for
//   himself; "Too close" is a vote too) beside a helper: his moves and a score (js/net/battle-score.js).
//   A practice: you and a recorded ghost of your best practice turn (kept on this device), in turn; or a timer only when there is none yet.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { toast } from '../ui/dom.js';
import { esc } from '../util.js';
import { MODE } from '../move/modes.js';
import { Beat } from '../move/break-beat.js';
import { BREAK } from '../move/break.js';
import { packPose } from './pose-code.js';
import { Cypher, BATTLE, GHOST } from './battle-rules.js';
import { scoreOf, moveName, moveKind } from './battle-score.js';
import { T, SHIRTS, Other, onRoom, send, people, visit } from './together.js';

const KEEP = 'nature-studio:battle-ghost',
  NEAR = 40, // m: who is this near the middle when a turn begins is put at the edge
  WATCH = { back: 1.6, side: -0.85, up: 2.1, look: 0.6, phone: 0.55 }; // the watcher's camera: over his left shoulder, at the dancer's middle; on an upright phone the dancer a little left, clear of the menu of moves
export const C = new Cypher({ send: (row) => send({ t: 'b', b: row }), now: () => performance.now() });
let started = false,
  beat = null,
  ring = null,
  bar = null,
  sheet = null,
  drawn = '',
  key = '',
  watching = false,
  camFirst = true,
  track = null,
  rec = null,
  best = null,
  ghost = null,
  run = null,
  shut = -1, // the battle whose result was put away on this page
  told = 0, // the last battle somebody else opened that this page has said something about
  saved = '';
const V = new THREE.Vector3(),
  W = new THREE.Vector3(),
  Cam = { p: new THREE.Vector3(), t: new THREE.Vector3() };

export function initBattle() {
  if (started) return;
  started = true;
  if (!document.getElementById('battleCss'))
    document.head.append(
      Object.assign(document.createElement('link'), {
        id: 'battleCss',
        rel: 'stylesheet',
        href: new URL('../../css/battle.css', import.meta.url).href,
      }),
    );
  C.at = (id) => id === C.me || id === GHOST || T.others.get(id)?.site === C.s.site;
  roster();
  onRoom((m) => {
    if (m.t === 'you') C.you(m.id, m.all, T.name);
    else if (m.t === 'in') C.in(m.id, m.name);
    else if (m.t === 'out') C.out(m.id);
    else if (m.t === 'b') C.heard(m.id, m.b);
    else if (m.t === 'off') {
      C.off();
      roster();
    } else if (m.t === 'lost') C.lost();
    if (m.t === 'b') news();
  });
  onFrame('battle', frame, ORDER.last); // after the others have been drawn where they are (js/net/together.js)
  window.__battle = { C, openHere, state: () => view() }; // for the tests and a look in the console
}
function roster() {
  if (T.state === 'in' && T.me)
    C.you(
      T.me.id,
      [...T.others.values()].map((o) => ({ id: o.id, name: o.name })),
      T.name || 'You',
    );
  else C.you(C.me || 1, [], T.name || 'You');
}
const here = () => C.on && ctx.mover.on && !!ctx.site?.opened && C.s.site === ctx.site.name;
const wake = () => {
  beat ||= new Beat();
  beat.wake(); // a page may only make sound after a press
};

// a cypher where you stand; or into the one that is here
export function openHere() {
  const m = ctx.mover,
    s = C.s;
  wake();
  if (!m.on || !m.body || !ctx.site?.opened) return toast('Go on foot first, then start a battle');
  shut = -1;
  if (C.on && s.site === ctx.site.name) {
    if (!s.solo && s.phase === 'ring' && !s.dancers.includes(C.me)) C.join();
    return draw(true);
  }
  if (C.on && !s.solo) return toast('There is a battle at another place', 6000, ['Go there', () => visit(s.host)]);
  const with_ = T.state === 'in' && people().some((p) => p.here);
  if (!with_) roster();
  const g = !with_ && kept();
  C.open({
    site: ctx.site.name,
    x: m.body.pos.x,
    z: m.body.pos.z,
    rounds: with_ ? 2 : g ? 2 : 1,
    secs: 30,
    solo: !with_,
    ghost: !!g,
  });
  if (!with_)
    toast(
      g
        ? 'A practice battle against your ghost: your best practice turn'
        : 'A practice battle: nobody else is at this place. Dance your turn, and the best one becomes your ghost',
      6000,
    );
  draw(true);
}
// somebody else opened one: say so once
function news() {
  const s = C.s;
  if (s.phase !== 'ring' || s.host === C.me || told === `${s.host}:${s.n}` || s.solo) return;
  told = `${s.host}:${s.n}`;
  const who = esc(C.nameOf(s.host));
  if (ctx.site?.name === s.site) toast(`<b>${who}</b> opened a breakdance cypher`, 9000, ['Join', () => join()]);
  else toast(`<b>${who}</b> opened a breakdance cypher at another place`, 9000, ['Go there', () => visit(s.host)]);
}
function join() {
  wake();
  shut = -1;
  C.join();
}

// ---------------------------------------------------------------- every frame
function frame(dt) {
  const m = ctx.mover,
    s = C.s;
  C.tick();
  const at = here();
  ctx.battleBeat = at && s.phase === 'turn';
  if (at !== document.body.classList.contains('battle-on')) document.body.classList.toggle('battle-on', at);
  layRing(at, dt);
  if (at && beat) beat.tick({ simT: C.since(), rules: null }, s.phase === 'turn' && !m.paused);
  else if (beat?.level) beat.stop();
  if (m.rules) {
    // the dancer's steps lock to the beat of the turn: his rules' clock, shifted onto it (followed slowly, so that a slow frame does not jolt him)
    const want = C.since() - m.simT,
      was = m.rules.beatShift || 0;
    if (at && s.phase === 'turn') m.rules.beatShift = Math.abs(want - was) < 0.25 ? was + (want - was) * 0.05 : want;
    else if (was) m.rules.beatShift = 0;
  }
  const k = at ? `${s.n}:${s.phase}:${s.turn}:${s.dancer}` : '';
  if (k !== key) {
    const was = key;
    key = k;
    turned(was);
  }
  follow();
  ghostFrame(dt);
  if (watching) watchCam(dt);
  draw();
}

// a new turn, the vote, the end: who goes where
function turned(was) {
  const m = ctx.mover,
    s = C.s;
  if (!key) {
    unwatch();
    endGhost();
    return;
  }
  if (s.phase !== 'turn') {
    endGhost();
    const back = was && +was.split(':')[3] === C.me && m.body; // back from the middle
    if (back) toSpot();
    if (s.phase === 'result' && s.solo) keepGhost();
    if (s.phase === 'ring' || !(back || watching)) unwatch();
    else watch(); // the vote and the result: everybody looks into the circle
    return;
  }
  if (s.dancer === C.me) {
    unwatch();
    m.run = null; // a course that was on: its clock would run through the battle
    if (MODE.value !== 'break') MODE.set('break');
    put(s.x, s.z, spotAngle()); // facing his own place at the edge
    m.say(s.solo ? 'Your turn: dance!' : 'Your turn!', 2500);
    if (s.solo) {
      if (rec) take(rec);
      rec = { turn: s.turn, rows: [], hits: [], last: -1 };
    }
    return;
  }
  if (s.dancer === GHOST) startGhost();
  const near = m.body && Math.hypot(m.body.pos.x - s.x, m.body.pos.z - s.z) < NEAR;
  if (near || s.dancers.includes(C.me)) {
    m.run = null;
    toSpot();
    watch();
  }
}
const order = () =>
  [...new Set([...C.s.dancers, ...[...C.crowd.keys()].filter((id) => C.at(id))])].sort((a, b) => a - b);
function spotAngle(id = C.me) {
  const L = order(),
    i = Math.max(0, L.indexOf(id));
  return (i / Math.max(2, L.length)) * Math.PI * 2;
}
// my place at the edge, facing the middle
function toSpot() {
  const s = C.s,
    a0 = spotAngle(),
    r = s.r + 0.55,
    m = ctx.mover;
  if (MODE.value === 'gibbon' || MODE.value === 'squirrel') MODE.set('run');
  // his place, or a little round the circle when a trunk stands there or where his camera would be
  let a = a0;
  for (const d of [0, 0.22, -0.22, 0.44, -0.44, 0.66, -0.66]) {
    const A = a0 + d,
      x = s.x + Math.sin(A) * r,
      z = s.z + Math.cos(A) * r,
      y = ground(x, z),
      cx = x + Math.sin(A) * WATCH.back,
      cz = z + Math.cos(A) * WATCH.back;
    if (!m.world?.trunkAt || (!m.world.trunkAt({ x, y, z }, -0.7) && !m.world.trunkAt({ x: cx, y, z: cz }, -0.5))) {
      a = A;
      break;
    }
  }
  put(s.x + Math.sin(a) * r, s.z + Math.cos(a) * r, Math.atan2(-Math.sin(a), -Math.cos(a)));
}
function put(x, z, yaw) {
  const m = ctx.mover,
    y = ground(x, z);
  m.dropAt(new THREE.Vector3(x, y + 0.3, z));
  m.body.yaw = yaw;
  m.look.yaw = yaw;
  m.applyCam(true);
}
const ground = (x, z) => {
  const m = ctx.mover,
    y = m.terrainY(x, z);
  return m.world?.support ? m.world.support(x, z, y + 1.2).y : y;
};

// ---------------------------------------------------------------- the circle on the ground
const N = 120;
function layRing(on, dt) {
  const s = C.s;
  if (!on) {
    if (ring) ring.group.visible = false;
    return;
  }
  if (!ring) {
    const geo = new THREE.BufferGeometry(),
      pos = new Float32Array((N + 1) * 2 * 3),
      idx = [];
    for (let i = 0; i < N; i++) {
      const a = i * 2,
        b = a + 2;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffc27a,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    ring = { group: new THREE.Group(), mesh, mat, at: '' };
    ring.group.add(mesh);
    ring.group.name = 'battle ring';
    ctx.scene.add(ring.group);
  }
  ring.group.visible = true;
  const at = `${s.n}:${s.x}:${s.z}:${ctx.site.name}`;
  if (ring.at !== at) {
    ring.at = at;
    const P = ring.mesh.geometry.attributes.position;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      for (let j = 0; j < 2; j++) {
        const rr = s.r + (j ? 0.1 : -0.1),
          x = s.x + Math.sin(a) * rr,
          z = s.z + Math.cos(a) * rr;
        P.setXYZ(i * 2 + j, x, ground(x, z) + 0.05, z);
      }
    }
    P.needsUpdate = true;
    ring.mesh.geometry.computeBoundingSphere();
  }
  // it beats with the beat while somebody dances
  const b = (C.since() * BREAK.bpm) / 60,
    pulse = s.phase === 'turn' ? Math.exp(-(b - Math.floor(b)) * 5) : 0;
  ring.mat.opacity += (0.55 + 0.4 * pulse - ring.mat.opacity) * Math.min(1, dt * 30);
}

// ---------------------------------------------------------------- the watcher's camera
function watch() {
  watching = true;
  camFirst = true;
}
function unwatch() {
  if (!watching) return;
  watching = false;
  if (ctx.mover.on && ctx.mover.body) ctx.mover.applyCam(true);
}
function dancerAt() {
  const s = C.s;
  if (s.phase !== 'turn') return { x: s.x, y: ground(s.x, s.z) - 0.3, z: s.z }; // the middle of the circle
  if (s.dancer === GHOST) return ghost?.here ? ghost.p : null;
  const o = T.others.get(s.dancer);
  return o?.here ? o.p : null;
}
function watchCam(dt) {
  const m = ctx.mover,
    b = m.body,
    P = dancerAt(),
    s = C.s;
  if (!b || !m.on || m.paused) return;
  const w = m.intent;
  if (w && (w.mag > 0.3 || w.jump)) return unwatch(); // he walks off: the camera is his again
  if (!P) return;
  const { camera, controls } = m.api,
    ox = b.pos.x - s.x,
    oz = b.pos.z - s.z,
    L = Math.hypot(ox, oz) || 1,
    ux = ox / L,
    uz = oz / L;
  V.set(b.pos.x + ux * WATCH.back + uz * WATCH.side, b.pos.y + WATCH.up, b.pos.z + uz * WATCH.back - ux * WATCH.side);
  const k2 = innerWidth < innerHeight ? WATCH.phone : 0; // the right of the picture is the menu's
  W.set(P.x + uz * k2, P.y + WATCH.look, P.z - ux * k2);
  // a camera of its own, smoothed here: the follow camera of the Mover moves it on every tick and is overruled every frame
  if (camFirst) {
    Cam.p.copy(V);
    Cam.t.copy(W);
  } else {
    const k = 1 - Math.exp(-6 * dt);
    Cam.p.lerp(V, k);
    Cam.t.lerp(W, k);
  }
  camFirst = false;
  camera.position.copy(Cam.p);
  controls.target.copy(Cam.t);
  camera.lookAt(controls.target);
  const R = m.rig;
  if (R?.true) {
    for (const [name, v] of [
      ['target', controls.target],
      ['position', camera.position],
    ]) {
      R.true[name].copy(v);
      R.drawn[name].copy(v);
    }
    R.lags = true;
  }
}

// ---------------------------------------------------------------- the moves I hit in my turn
function follow() {
  const m = ctx.mover,
    s = C.s,
    mine = s.phase === 'turn' && s.dancer === C.me && here();
  if (!mine) {
    if (track) flush();
    track = null;
    return;
  }
  const at = `${s.n}:${s.turn}`;
  if (track?.at !== at) {
    if (track) flush();
    track = { at, n: s.n, turn: s.turn, i: -1, cur: null, was: false };
  }
  if (rec && rec.turn === s.turn && m.body) {
    const t = C.since();
    if (t - rec.last >= 1 / 15) {
      rec.last = t;
      rec.rows.push(packPose(m, t));
    }
  }
  const D = m.body?.brk,
    book = m.rules?.dance?.book;
  if (!D || !book) {
    track.was = false;
    return;
  }
  if (D.arrived) {
    const M = book.move(D.move);
    if (M && M.kind !== 'help') {
      if (!track.cur || track.cur.id !== D.move || !track.was) {
        flush();
        track.i++;
        track.cur = { id: D.move, set: book.private ? 1 : 0, held: 0, rounds: 0 };
        C.hit(track.i, track.cur);
        if (rec) rec.hits.push({ t: C.since(), i: track.i, h: track.cur });
      }
      track.cur.held = D.held;
      track.cur.rounds = D.round;
    }
  }
  track.was = !!D.arrived;
}
function flush() {
  if (track?.cur) C.hit(track.i, track.cur, track.turn, track.n);
  if (track) track.cur = null;
}

// ---------------------------------------------------------------- the ghost of a practice
function kept() {
  try {
    const g = JSON.parse(localStorage.getItem(KEEP) || 'null');
    return g && Array.isArray(g.rows) && g.rows.length ? g : null;
  } catch {
    return null;
  }
}
// at the end of a practice: the best turn of it, when it is better than the ghost that was there
function keepGhost() {
  if (!rec && !best) return;
  if (rec) take(rec);
  rec = null;
  if (!best) return;
  const old = kept();
  saved = '';
  if (!old || best.score >= old.score) {
    try {
      localStorage.setItem(KEEP, JSON.stringify(best));
      saved = old ? 'Your new ghost: this was your best practice turn' : 'Your ghost: next time you battle this turn';
    } catch {
      /* too big for this device, or private mode */
    }
  }
  best = null;
}
function take(R) {
  const hits = R.hits.map((x) => ({ ...x, h: { ...x.h } })),
    score = scoreOf(hits.map((x) => x.h)).total,
    s = C.s;
  if (!R.rows.length || (best && best.score > score)) return;
  best = { score, x: s.x, y: ground(s.x, s.z), z: s.z, rows: R.rows, hits };
}
function startGhost() {
  const g = kept(),
    s = C.s;
  if (rec) {
    take(rec); // the turn before was mine
    rec = null;
  }
  if (!g) return;
  endGhost();
  ghost = new Other({ id: GHOST, name: 'Your ghost', slot: 6 });
  run = { g, t0: performance.now(), k: 0, j: 0, dx: s.x - g.x, dy: ground(s.x, s.z) - g.y, dz: s.z - g.z };
}
function ghostFrame(dt) {
  if (!ghost) return;
  const R = run,
    e = (performance.now() - R.t0) / 1000,
    site = ctx.site?.name;
  for (; R.k < R.g.rows.length && R.g.rows[R.k][0] / 1000 <= e + 0.15; R.k++) {
    const a = R.g.rows[R.k].slice();
    a[1] = site;
    a[2] += R.dx;
    a[3] += R.dy;
    a[4] += R.dz;
    if (a[11] === 'd') {
      a[16] += R.dx;
      a[17] += R.dz;
      a[22] += R.dx;
      a[23] += R.dy;
      a[24] += R.dz;
    }
    ghost.hear(a);
  }
  for (; R.j < R.g.hits.length && R.g.hits[R.j].t <= e; R.j++) C.ghostHit(R.g.hits[R.j].i, R.g.hits[R.j].h);
  ghost.frame(dt);
}
function endGhost() {
  ghost?.gone();
  ghost = run = null;
}

// ---------------------------------------------------------------- the bar and the sheet
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const colour = (id) =>
  id === GHOST ? '#9aa49c' : SHIRTS[(id === C.me ? T.me?.slot : T.others.get(id)?.slot) % SHIRTS.length] || '#ffc27a';
const who = (id) => (id === C.me ? (C.s.solo ? 'You' : `${esc(C.nameOf(id))} (you)`) : esc(C.nameOf(id)));
function view() {
  const s = C.s,
    left = C.left();
  return {
    phase: s.phase,
    here: here(),
    me: C.me,
    host: C.host,
    dancer: s.dancer,
    round: s.round,
    rounds: s.rounds,
    turn: s.turn,
    turns: s.turns,
    left,
    cue: s.phase === 'turn' && C.since() < BATTLE.cue,
    dancers: [...s.dancers],
    votes: s.votes.size,
    voted: s.votes.has(C.me),
    watching,
    tally: s.phase === 'result' ? C.tally() : null,
    solo: s.solo,
  };
}
function draw(now = false) {
  const m = ctx.mover;
  if (!bar) {
    bar = Object.assign(document.createElement('div'), { id: 'battle', hidden: true });
    sheet = Object.assign(document.createElement('div'), { id: 'battlesheet', hidden: true });
    bar.setAttribute('role', 'status');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', 'Breakdance battle');
    (m.ui?.dom || document.body).append(bar, sheet);
    bar.onclick = sheet.onclick = (e) => {
      const b = e.target.closest('[data-do]');
      if (b) act(b.dataset.do, b.dataset.v);
    };
  }
  const s = C.s,
    at = here(),
    v = view();
  let html = '',
    over = '';
  if (C.on && !at && !s.solo && m.on) html = farBar();
  else if (at && s.phase === 'ring') html = ringBar(v);
  else if (at && s.phase === 'turn') html = turnBar(v);
  else if (at && s.phase === 'vote') over = voteSheet(v);
  else if (at && s.phase === 'result' && shut !== s.n) over = resultSheet(v);
  const text = html + '|' + over;
  if (text === drawn && !now) return;
  drawn = text;
  bar.innerHTML = html;
  bar.hidden = !html;
  sheet.innerHTML = over;
  sheet.hidden = !over;
  document.body.classList.toggle('battle-over', !!over);
}
function farBar() {
  const s = C.s;
  return `<div class="line"><b>Breakdance battle</b><span>${esc(C.nameOf(s.host))} · at another place</span></div><div class="acts"><button data-do="go">Go there</button></div>`;
}
const seg = (name, list, on, what) =>
  `<div class="seg" role="group" aria-label="${name}"><span>${name}</span>${list.map((x) => `<button data-do="${what}" data-v="${x}" aria-pressed="${x === on}">${what === 'secs' ? x + ' s' : x}</button>`).join('')}</div>`;
function ringBar(v) {
  const s = C.s,
    inIt = s.dancers.includes(C.me),
    n = s.dancers.length,
    can = s.solo ? n >= 1 : n >= 2,
    names = s.dancers.map((d) => `<i style="--c:${colour(d)}">${who(d)}</i>`).join('');
  return `<div class="line"><b>${s.solo ? 'Practice battle' : 'Cypher'}</b><span>${s.solo ? (s.dancers.includes(GHOST) ? 'you and your ghost' : 'a timer, you alone') : `${n} in, ${s.rounds} × ${s.secs} s each`}</span></div>
  <div class="names">${names || '<span class="dim">Nobody in yet</span>'}</div>
  ${C.host ? `<div class="sets">${seg('Rounds', BATTLE.rounds, s.rounds, 'rounds')}${seg('Time', BATTLE.secs, s.secs, 'secs')}</div>` : ''}
  <div class="acts">${inIt ? (can ? '<button data-do="start" class="go">Start</button>' : '<span class="dim">Waiting for a second dancer</span>') : '<button data-do="join" class="go">Join in</button>'}${inIt && !s.solo ? '<button data-do="quit">Step out</button>' : ''}${C.host ? '<button data-do="close">Close</button>' : ''}</div>`;
}
function chips(list) {
  return list
    .slice(-4)
    .map((h) => `<i class="${moveKind(h) || ''}">${esc(moveName(h))}</i>`)
    .join('');
}
function turnBar(v) {
  const s = C.s,
    mine = s.dancer === C.me,
    H = C.hits.get(s.turn),
    left = v.cue ? '' : mmss(Math.min(s.secs, v.left)),
    title = v.cue
      ? `${mine ? 'Your turn' : who(s.dancer)} in ${Math.ceil(BATTLE.cue - C.since())}`
      : mine
        ? 'Your turn'
        : who(s.dancer);
  return `<div class="line ${mine ? 'mine' : ''}"><b style="--c:${colour(s.dancer)}">${title}</b><span>Round ${s.round} of ${s.rounds}</span><em>${left}</em></div>
  <div class="hits">${H ? chips(H.list.filter(Boolean)) : `<span class="dim">${mine ? 'Tap a move' : 'Waiting for the first move'}</span>`}</div>
  ${!mine && !watching ? '<div class="acts"><button data-do="watch">Watch</button></div>' : ''}`;
}
function helper(id) {
  const S = scoreOf(C.hitsOf(id));
  return `<div class="help"><div class="hits">${S.names.length ? S.names.map((n) => `<i>${esc(n)}</i>`).join('') : '<span class="dim">no moves seen</span>'}</div><div class="score" title="A helper, not the judge: variety, power, freezes, flow"><span style="--v:${S.variety / 40}">Variety</span><span style="--v:${S.power / 30}">Power</span><span style="--v:${S.freezes / 25}">Freezes</span><span style="--v:${S.flow / 20}">Flow</span><b>${S.total}</b></div></div>`;
}
function voteSheet(v) {
  const s = C.s,
    mine = s.votes.get(C.me);
  return `<div class="card"><h3>Who won?</h3><p class="dim">${s.votes.size} of ${[...C.crowd.keys()].filter((id) => C.at(id)).length} voted · ${Math.ceil(v.left)} s</p>
  ${s.dancers
    .map(
      (d) =>
        `<div class="who" style="--c:${colour(d)}">${d === C.me ? `<button disabled>${who(d)}<small>not for yourself</small></button>` : `<button data-do="vote" data-v="${d}" aria-pressed="${mine === d}">${who(d)}</button>`}${helper(d)}</div>`,
    )
    .join('')}
  <div class="acts"><button data-do="vote" data-v="0" aria-pressed="${mine === 0}">Too close to call</button></div></div>`;
}
function resultSheet(v) {
  const s = C.s,
    t = v.tally;
  let head;
  if (s.solo) {
    const me = scoreOf(C.hitsOf(C.me)).total,
      g = s.dancers.includes(GHOST) ? scoreOf(C.hitsOf(GHOST)).total : null;
    head =
      g === null
        ? `Your score: ${me}`
        : me > g
          ? `You beat your ghost, ${me} to ${g}`
          : me < g
            ? `Your ghost wins, ${g} to ${me}`
            : `Even with your ghost, ${me}`;
  } else if (s.forfeit) head = t.winners.length ? `${who(t.winners[0])} wins: the others left` : 'Nobody is left';
  else if (t.tie) head = t.winners.length ? `A tie: ${t.winners.map(who).join(' and ')}` : 'A tie';
  else head = `${who(t.winners[0])} wins`;
  const rows = s.dancers
    .map(
      (d) =>
        `<div class="who ${t.winners.includes(d) && !t.tie ? 'won' : ''}" style="--c:${colour(d)}"><div class="name">${who(d)}${s.solo ? '' : `<small>${t.counts.get(d) || 0} vote${t.counts.get(d) === 1 ? '' : 's'}</small>`}</div>${helper(d)}</div>`,
    )
    .join('');
  return `<div class="card"><h3>${head}</h3>${s.solo && saved ? `<p class="dim">${esc(saved)}</p>` : ''}${rows}<div class="acts">${C.host ? '<button data-do="again" class="go">Again</button><button data-do="close">Done</button>' : '<button data-do="hide">OK</button>'}</div></div>`;
}
function act(what, v) {
  wake();
  const n = +v;
  if (what === 'join') join();
  else if (what === 'quit') C.quit();
  else if (what === 'start') C.go();
  else if (what === 'close') C.close();
  else if (what === 'again') {
    saved = '';
    C.again();
  } else if (what === 'hide') shut = C.s.n;
  else if (what === 'vote') C.vote(n);
  else if (what === 'rounds') C.set(n, C.s.secs);
  else if (what === 'secs') C.set(C.s.rounds, n);
  else if (what === 'watch') {
    toSpot();
    watch();
  } else if (what === 'go') visit(C.s.host);
  draw(true);
}
