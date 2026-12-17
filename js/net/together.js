// Playing together: one link, one room, everybody sees everybody run and swing.
//   ?room=<code>   joins that room;   Pause > Play together makes one and gives the link (with the place, so that the others come to the same one)
// Each page moves its own person by its own rules and tells the others where that is, 15 times a second (js/net/pose-code.js);
// the others are drawn a little in the past (0.15 s), so that they move evenly. People pass through each other. A gibbon is seen as a
// gibbon and a squirrel as a squirrel, each in his own trees (their-trees.js). Who stands still, or is alone, says so every 4 s only.
// The room itself is server/room.js; where no server offers one (the copy on Eco), the row in Pause is not there.
// Breakdance battles (js/net/battle.js) go through the same room as { t: 'b' } rows; that file is only loaded when somebody opens a
// cypher, here or in another page of the room:   battle() → the module;   onRoom(fn) every message of the room;   send(o)
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { ROOMS_AT } from '../public.js';
import { Q } from '../ui/flags.js';
import { onFrame, ORDER } from '../loop.js';
import { toast } from '../ui/dom.js';
import { esc } from '../util.js';
import { STATES } from '../move/common.js';
import { makeAnimator } from '../anim/interface.js';
import { ContactShadow } from '../character.js';
import { WebLine } from '../move/effects.js';
import { MODE } from '../move/modes.js';
import { loadSite } from '../world/site.js';
import { Track, between, packPose, readPose } from './pose-code.js';
import { noTrees, theirOak, theirTrees } from './their-trees.js';

const PATH = 'api/room',
  RATE = 15,
  STILL = 4, // s between two rows of somebody who does not move
  SQ_TIME = 0.6, // the squirrel's clock: TIME of js/move/squirrel-tune.js (tests/together.test.mjs holds the two together)
  OVER = { person: 2.15, gibbon: 1.25, squirrel: 0.34 }, // m: the name over his place
  NAME = 'nature-studio:name',
  CODE = /^[a-z0-9]{4,16}$/;
export const SHIRTS = ['#d9763a', '#4f86c6', '#c9a227', '#a65a9e', '#5aa469', '#c94f4f', '#4aa3a0', '#8b7bd8']; // by place in the room
const kept = () => {
  try {
    return localStorage.getItem(NAME) || '';
  } catch {
    return '';
  }
};
const newCode = () => {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789',
    r = crypto.getRandomValues(new Uint8Array(8));
  return [...r].map((x) => a[x % a.length]).join('');
}; // nothing that is read wrongly

// ---------------------------------------------------------------- another person (also a recorded one: the ghost of a practice battle)
export class Other {
  constructor({ id, name, slot }) {
    this.id = id;
    this.slot = slot;
    this.track = new Track();
    this.site = null;
    this.here = false;
    this.g = {};
    this.kind = 'person';
    this.t = 0;
    this.web = null;
    this.span = null;
    this.V = new THREE.Vector3();
    this.group = new THREE.Group();
    this.group.visible = false;
    ctx.scene.add(this.group);
    this.figure = makeAnimator('athlete', this.group, { world: ctx.mover.world, phone: true, ghost: 'person' });
    this.figure.ready.then(() => this.figure.ghostSink?.tint(SHIRTS[slot % SHIRTS.length]));
    this.animals = {}; // gibbon, squirrel: { figure, mod }, made when he is one for the first time
    this.shadow = new ContactShadow(this.group);
    this.line = new WebLine(this.group);
    this.tag = document.createElement('div');
    this.tag.className = 'ptag';
    this.tag.style.setProperty('--c', SHIRTS[slot % SHIRTS.length]);
    this.rename(name);
    tags().append(this.tag);
  }
  rename(name) {
    this.name = name;
    this.tag.textContent = name;
  }
  hear(s) {
    const row = s && readPose(s);
    if (!s) {
      this.site = null;
      return;
    }
    if (!row) return;
    this.site = row.site;
    this.track.push(row, performance.now() / 1000);
  }
  // his gibbon or his squirrel: the file that draws it is only loaded now
  animal(kind) {
    const A = (this.animals[kind] ||= {});
    if (!A.mod && !A.coming)
      A.coming = import(kind === 'gibbon' ? '../anim/gibbon.js' : '../anim/squirrel.js').then(
        (mod) => (A.mod = mod),
        (e) => console.warn(`the ${kind} of another player: ${e.message}`),
      );
    if (A.mod && !A.figure && !this.over) {
      const T = kind === 'squirrel' ? theirOak() : null;
      A.figure = makeAnimator(kind, this.group, {
        world: ctx.mover.world,
        phone: true,
        other: true,
        bark: T?.bark || null,
        tree: T,
      });
      A.T = T;
    }
    if (A.figure && kind === 'squirrel' && A.T !== theirOak()) {
      A.T = theirOak();
      A.figure.setBark(A.T?.bark || null);
    } // his oak has grown, or another one stands there
    return A;
  }
  asAnimal(at, dt) {
    const a = at.a.animal,
      b = at.b.kind === at.a.kind ? at.b.animal : a,
      A = this.animal(this.kind),
      p = (this.p ||= {}),
      slow = this.kind === 'squirrel' ? SQ_TIME : 1;
    this.t += dt;
    const span = at.b.t - at.a.t,
      g = A.mod ? A.mod.between(a, b, span > 0.6 ? 0 : at.u, span * slow) : a;
    [p.x, p.y, p.z] = g.pos;
    A.figure?.updateFrom(g, { dt: dt * slow, t: this.t * slow });
  }
  frame(dt) {
    const at = this.site === ctx.site?.name && ctx.site.opened ? this.track.at(performance.now() / 1000) : null;
    this.here = !!at && at.late < 6;
    this.group.visible = this.here;
    if (!this.here) {
      this.tag.hidden = true;
      return;
    }
    const kind = (at.u < 0.5 ? at.a : at.b).kind;
    if (kind !== this.kind) {
      this.kind = kind;
      this.line.update(null, null, dt);
      this.web = this.span = null;
    }
    this.figure.ghost.group.visible = kind === 'person';
    for (const k in this.animals) if (this.animals[k].figure) this.animals[k].figure.fig.group.visible = k === kind;
    if (kind === 'person') this.asPerson(at, dt);
    else this.asAnimal(at.u < 0.5 || at.a.kind === kind ? at : { ...at, a: at.b, u: 0 }, dt);
    const p = this.p,
      under = ctx.mover.world.support(p.x, p.z, p.y + 0.3);
    if (kind === 'squirrel') this.shadow.update(p.x, p.z, p.y, p.y - 50, false);
    else this.shadow.update(p.x, p.z, p.y, under.y, true);
    this.sign();
  }
  asPerson(at, dt) {
    const p = between(at, (this.p ||= {})),
      r = p.row,
      st = STATES[r.code],
      g = this.g;
    g.pos = (g.pos || new THREE.Vector3()).set(p.x, p.y, p.z);
    g.vel = (g.vel || new THREE.Vector3()).set(r.vel.x, r.vel.y, r.vel.z);
    if (at.late > 0.3) g.vel.set(0, 0, 0);
    g.yaw = p.yaw;
    g.code = at.late > 0.5 && (st === 'web' || st === 'air') ? 0 : r.code;
    g.sp = Math.hypot(g.vel.x, g.vel.z);
    g.flew = r.flew;
    g.skin = p.skin;
    g.skate = r.skate;
    g.trick = r.trick && Object.assign(r.trick, { way: p.yaw });
    g.swim = r.swim || null; // swimming: the stroke, how he lies, the moves of the water dance (js/net/pose-code.js 'u')
    g.hands = r.hands && new THREE.Vector3(r.hands.x, r.hands.y, r.hands.z);
    g.zip = r.zip || null; // on a zip line: how he hangs (js/move/zip.js)
    // the plan of a move is one object for as long as the move lasts
    const A = r.act;
    if (A && (A.from || st === 'roll' || st === 'stun')) {
      const key = `${st}${A.from ? [A.from.x, A.from.z, A.to.x, A.to.z] : A.T}`,
        S =
          this.span?.key === key
            ? this.span
            : (this.span = {
                key,
                T: A.T,
                t: 0,
                from: A.from && new THREE.Vector3(A.from.x, A.from.y, A.from.z),
                to: new THREE.Vector3(A.to?.x ?? p.x, A.to?.y ?? p.y, A.to?.z ?? p.z),
              });
      S.t = Math.max(0, Math.min(A.T, A.t + Math.max(0, at.t - r.t)));
      g.span = S;
    } else g.span = this.span = null;
    const w = g.code ? r.web : null,
      was = this.web;
    g.events = was && !w ? [{ type: 'web', on: false, hand: was.hand }] : [];
    if (w) {
      if (!was || was.x !== w.a.x || was.z !== w.a.z)
        this.web = {
          x: w.a.x,
          z: w.a.z,
          hand: w.hand ? 'r' : 'l',
          a: new THREE.Vector3(),
          c: new THREE.Vector3(),
          age: 0,
        };
      const W = this.web;
      W.hand = w.hand;
      W.a.set(w.a.x, w.a.y, w.a.z);
      W.c.set(w.c.x, w.c.y, w.c.z);
      W.age = w.age + Math.max(0, at.t - r.t);
      g.web = W;
    } else g.web = this.web = null;
    g.brk =
      r.brk && at.late < 0.5
        ? {
            ...r.brk,
            t: r.brk.t + (at.t - r.t) * r.brk.rate,
            jump: { ...r.brk.jump, since: r.brk.jump.since + at.t - r.t },
          }
        : null; // breaking: the clip goes on between two rows
    this.t += dt;
    this.figure.updateGhost(g, { dt, t: this.t, ph: p.ph });
    this.line.update(g.web, g.web && this.figure.ghostAnchor(g.web.hand + 'Hand'), dt);
  }
  // the name over the head
  sign() {
    const p = this.p,
      c = ctx.camera,
      v = this.V.set(p.x, p.y + OVER[this.kind], p.z),
      far = v.distanceTo(c.position);
    v.project(c);
    const on = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 && !ctx.mover.paused;
    this.tag.hidden = !on;
    if (on) {
      this.tag.style.transform = `translate(-50%, -100%) translate(${(((v.x + 1) / 2) * innerWidth).toFixed(1)}px, ${(((1 - v.y) / 2) * innerHeight).toFixed(1)}px) scale(${Math.max(0.7, Math.min(1, 14 / far)).toFixed(2)})`;
      this.tag.style.opacity = far > 160 ? 0.5 : 1;
    }
  }
  gone() {
    this.over = true;
    this.figure.dispose();
    for (const k in this.animals) this.animals[k].figure?.dispose();
    this.line.dispose();
    ctx.scene.remove(this.group);
    this.tag.remove();
  }
}
let layer = null;
export const tags = () =>
  layer ||
  ((layer = Object.assign(document.createElement('div'), { id: 'ptags' })), document.body.append(layer), layer);

// ---------------------------------------------------------------- the room
export const T = { code: null, me: null, name: kept(), others: new Map(), state: 'off' }; // state: 'off' | 'joining' | 'in' | 'lost'
let placed = false,
  sock = null,
  wait = 1,
  again = 0,
  acc = 0,
  last = '',
  lastAt = -STILL,
  heard = new Set();
const changed = () => {
  for (const fn of heard) fn();
};
// the battle: loaded the first time it is wanted; what came for it before it was there waits
const ears = new Set(),
  early = [];
let battleAt = null;
export const onRoom = (fn) => {
  ears.add(fn);
  for (const m of early.splice(0)) fn(m);
  return () => ears.delete(fn);
};
const tell = (m) => {
  if (!ears.size) {
    if (m.t === 'b') {
      early.push(m);
      battle();
    }
    return;
  }
  for (const fn of ears) fn(m);
};
export const battle = () =>
  (battleAt ||= import('./battle.js').then((B) => {
    B.initBattle();
    return B;
  }));
export const onChange = (fn) => {
  heard.add(fn);
  return () => heard.delete(fn);
};
const base = () => new URL(ROOMS_AT[location.hostname] || PATH, location.href.replace(/[?#].*$/, ''));
export async function offered() {
  try {
    const r = await fetch(base());
    return r.ok && (await r.json()).rooms === true;
  } catch {
    return false;
  }
}
export const link = () =>
  `${location.origin}${location.pathname}?room=${T.code}${ctx.site?.name ? `#site=${encodeURIComponent(ctx.site.name)}` : ''}`;
// the others, with the name of the place they are at when that is not this one
export const people = () =>
  [...T.others.values()].map((o) => ({
    id: o.id,
    name: o.name,
    slot: o.slot,
    here: !o.site || o.site === ctx.site?.name,
    place: ctx.site?.list?.find((p) => p.name === o.site)?.title || null,
  }));
// to somebody's side, also when he is at another place. On foot: an animal's trees are no place to be dropped into
export async function visit(id) {
  let o = T.others.get(id);
  if (!o?.site) return toast(`${esc(o?.name || 'They')} cannot be reached just now`);
  if (o.site !== ctx.site.name) {
    if (!ctx.site.list.some((p) => p.name === o.site)) return toast('That place is not in this copy of the app');
    await loadSite(o.site);
    const sel = document.getElementById('site');
    if (sel) sel.value = o.site;
  }
  for (let k = 0; k < 40 && !T.others.get(id)?.here; k++) await new Promise((r) => setTimeout(r, 100));
  o = T.others.get(id);
  if (!o?.here || o.site !== ctx.site.name) return;
  if (MODE.value === 'gibbon' || MODE.value === 'squirrel') {
    MODE.set('run');
    for (let k = 0; k < 40 && (ctx.mover.body?.gib || ctx.mover.body?.sq); k++)
      await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400)); // the lens is on its way back
  }
  beside(o.p.x, o.p.y, o.p.z);
}
// 1.3 m to the side of a place, on whatever is under it there
function beside(x, y, z) {
  const m = ctx.mover,
    B = ctx.site.bounds;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4,
      r = 1.3,
      X = Math.max(B.x0 + 2, Math.min(B.x1 - 2, x + Math.cos(a) * r)),
      Z = Math.max(B.z0 + 2, Math.min(B.z1 - 2, z + Math.sin(a) * r)),
      g = m.world.support(X, Z, y + 0.6);
    if (k < 7 && Math.abs(g.y - y) > 1.2) continue; // a hole or a wall; the last one is taken as it is
    m.dropAt(new THREE.Vector3(X, g.y + 0.3, Z));
    m.body.yaw = Math.atan2(x - X, z - Z);
    m.look.yaw = m.body.yaw;
    m.applyCam(true);
    return;
  }
}
export function setName(n) {
  T.name = String(n).trim().slice(0, 18);
  try {
    localStorage.setItem(NAME, T.name);
  } catch {
    /* private mode */
  }
  say({ t: 'hi', name: T.name });
  changed();
}
const say = (o) => {
  if (sock?.readyState === 1) sock.send(JSON.stringify(o));
};
export const send = say;

export function join(code = newCode()) {
  if (!CODE.test(code)) {
    toast('That is not a room link');
    return;
  }
  leave();
  T.code = code;
  T.state = 'joining';
  wait = 1;
  open();
  changed();
}
export function leave() {
  clearTimeout(again);
  const s = sock;
  sock = null;
  T.code = null;
  T.me = null;
  T.state = 'off';
  clear();
  s?.close();
  tell({ t: 'off' });
  changed();
}
function clear() {
  for (const o of T.others.values()) o.gone();
  T.others.clear();
  noTrees();
}
function open() {
  const u = base();
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.searchParams.set('room', T.code);
  const s = (sock = new WebSocket(u));
  last = '';
  s.onopen = () => say({ t: 'hi', name: T.name });
  s.onmessage = (e) => {
    if (s === sock && e.data !== 'pong') hear(JSON.parse(e.data));
  };
  s.onclose = (e) => {
    if (s !== sock) return;
    if (e.code === 4001) {
      toast('That room is full');
      return leave();
    }
    const was = T.state;
    clear();
    T.state = 'lost';
    tell({ t: 'lost' });
    changed();
    if (was === 'in') toast('The connection to the others was lost. Trying again…');
    if (was === 'joining' && wait > 8) {
      toast('That room cannot be reached, or it is full');
      return leave();
    }
    again = setTimeout(open, wait * 1000);
    wait = Math.min(15, wait * 2);
    T.state = was === 'in' ? 'lost' : was;
  };
}
function hear(m) {
  hearRoom(m);
  tell(m);
}
function hearRoom(m) {
  if (m.t === 'you') {
    clear();
    T.me = { id: m.id, slot: m.slot };
    T.state = 'in';
    placed = false;
    wait = 1;
    for (const p of m.all) {
      add(p);
      T.others.get(p.id).hear(p.s);
    }
    if (m.all.length) toast(`Playing with ${m.all.map((p) => `<b>${esc(p.name)}</b>`).join(', ')}`);
    changed();
  } else if (m.t === 'in') {
    const o = T.others.get(m.id);
    if (o) o.rename(m.name);
    else {
      add(m);
      toast(`<b>${esc(m.name)}</b> is here`);
    }
    changed();
  } else if (m.t === 'out') {
    const o = T.others.get(m.id);
    if (o) {
      toast(`<b>${esc(o.name)}</b> has left`);
      o.gone();
      T.others.delete(m.id);
      changed();
    }
  } else if (m.t === 's') {
    const o = T.others.get(m.id),
      was = o?.site;
    o?.hear(m.s);
    if (o && o.site !== was) {
      if (o.site && ctx.site?.name && o.site !== ctx.site.name) {
        const p = people().find((x) => x.id === m.id);
        toast(
          `<b>${esc(o.name)}</b> is at ${esc(p.place || 'another place')}`,
          9000,
          p.place ? ['Go there', () => visit(m.id)] : null,
        );
      }
      changed();
    }
  }
}
const add = (p) => {
  T.others.set(p.id, new Other(p));
  lastAt = -STILL; // he wants to know where I am
};
// everybody starts at the same spot: one step to the side for each who is there already
function aside() {
  const m = ctx.mover,
    b = m.body,
    n = T.me?.slot || 0;
  placed = true;
  if (!n || Math.hypot(b.vel.x, b.vel.z) > 0.2 || b.state !== 'ground') return;
  const side = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 1.1,
    yaw = b.yaw;
  m.dropAt(new THREE.Vector3(b.pos.x - Math.cos(yaw) * side, b.pos.y + 0.4, b.pos.z + Math.sin(yaw) * side));
  m.body.yaw = yaw;
  m.applyCam(true);
}

export function initTogether() {
  onFrame(
    'together',
    (dt, t) => {
      if (T.state === 'off') return;
      if (ctx.mover.on && ctx.mover.dirtyFlag && ctx.site?.opened) ctx.mover.rebuildWorld(); // they stand on the ground of this place, not of the last one
      const want = { gibbon: false, squirrel: false };
      for (const o of T.others.values()) {
        o.frame(dt);
        if (o.here && o.kind !== 'person') want[o.kind] = true;
      }
      theirTrees(want);
      if (sock?.readyState !== 1 || (acc += dt) < 1 / RATE) return;
      acc = Math.min(acc - 1 / RATE, 1 / RATE);
      const m = ctx.mover;
      if (!placed && T.state === 'in' && m.on && m.body && document.body.classList.contains('ready')) aside();
      const s = m.on && m.body && ctx.site?.opened ? packPose(m, t) : null,
        same = JSON.stringify(s && s.slice(1)); // all but the time
      if (same === last || !T.others.size) {
        if (s === null ? same === last : t - lastAt < STILL) return;
      }
      last = same;
      lastAt = t;
      sock.send(`{"t":"s","s":${JSON.stringify(s)}}`);
    },
    ORDER.last,
  );
  setInterval(() => sock?.readyState === 1 && sock.send('ping'), 25000); // a covered window draws no frames: the line stays open all the same
  const code = Q.get('room');
  if (code) join(code);
}
