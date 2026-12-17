// The dig site in the page: a square of dirt with a bulldozer and a backhoe (js/dig/, parts/digger) on the places that have one
// (DIG_SITES), getting in and out, the hands of a keyboard, a gamepad and a phone, the camera, the sound, keeping the dirt on
// this device, and "Digger" in the list of ways to move. Importing this file is all it takes (js/new.js).
//
// On foot next to a machine: E (Grab on a phone, X on a gamepad) gets in. In it, E again gets out beside it.
//   keys      W S drive (in dig mode: the arm out and in), A D turn (dig mode: swing), Space up, C down, F G the second part
//             (blade tilt; the bucket: F scoop, G dump), T the backhoe's seat round: drive or dig
//   gamepad   left stick drive, right stick up and down (and tilt), RT scoop, LT dump, A up, B down, Y drive or dig, X out
//   phone     the stick, Up and Down for the part that is lit, a button that picks the part, Drive or Dig, Get out
// The ground with the dirt in it is the place's ground from then on (site.groundAtWorld): he walks up a heap, jumps off it,
// lands in a hole. The place's own ground mesh is lowered under the square (it would show through a hole), nothing grows there.
//   DIG.now    { site, S (js/dig/dig-site.js), ... } of the place that is open, or null;   DIG.on  { machine, ... } while he drives
//   digIn(kind)   into 'dozer' or 'backhoe' (tests);   digOut();   flattenDirt()
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { TICK } from '../clock.js';
import { sound } from '../audio.js';
import { FOOTED } from './common.js';
import { MODE, registerMode } from './modes.js';
import { PROMPTS } from './play-hud.js';
import { getSpawnSpots, registerSpawnSpots } from '../ui/spawn-spots.js';
import { DigSite } from '../dig/dig-site.js';
import { dirtLook } from '../dig/dirt-look.js';
import { machineLook } from '../dig/machine-look.js';
import { DIG_SITES } from '../dig/places.js';

export { DIG_SITES };

const KEY = 'nature-studio:dig:', // + the place: the dirt and where the machines stand
  NAMES = { dozer: 'bulldozer', backhoe: 'backhoe' },
  REACH = 4.4, // m from a machine's middle: near enough to get in
  fin = (v, d = 0) => (Number.isFinite(v) ? v : d);

export const DIG = { now: null, on: null };
let seen = null,
  hooked = null;

// ---------------------------------------------------------------- the site
function put(site) {
  take();
  seen = site;
  const conf = DIG_SITES[site.name];
  if (!conf || !site.groundAtWorld) return;
  const T = site.park?.terrain,
    size = conf.size;
  let { x, z } = conf;
  if (T?.step && size % T.step === 0) {
    // the square's edges on the ground's own grid lines: the ground's triangles end where the dirt begins
    const gx = T.x0,
      gz = -T.y_top;
    x = gx + Math.round((x - size / 2 - gx) / T.step) * T.step + size / 2;
    z = gz + Math.round((z - size / 2 - gz) / T.step) * T.step + size / 2;
  }
  const base = site.groundAtWorld,
    S = new DigSite({ x, z, size, ground: base, yaw: conf.yaw }),
    key = KEY + site.name;
  try {
    const kept = localStorage.getItem(key);
    if (kept) S.load(kept);
  } catch {
    /* private mode: it starts flat each time */
  }
  site.groundAtWorld = S.groundAt; // everybody who asks the ground from now on gets the dirt too
  const F = S.field,
    rect = { x0: F.x0, z0: F.z0, x1: F.x0 + F.size, z1: F.z0 + F.size };
  lowerGround(rect);
  bare(site, rect);
  const group = new THREE.Group();
  group.name = 'dig site';
  const dirt = dirtLook(F),
    looks = S.machines.map(machineLook);
  group.add(dirt.mesh, ...looks.map((l) => l.group), fence(rect, conf.yaw));
  (ctx.siteGroup || ctx.scene).add(group);
  DIG.now = { site, S, conf, key, group, dirt, looks, saved: F.changes, savedAt: 0, acc: 0, rect };
  warpSpot(site.name, conf, x, z);
}
function take() {
  const me = DIG.now;
  DIG.now = null;
  if (!me) return;
  if (DIG.on) out(ctx.mover, false);
  keep(me);
  me.group.parent?.remove(me.group);
  me.dirt.dispose();
  for (const l of me.looks) l.dispose();
}
// the place's own ground mesh, under the square, out of the way: else it would show through every hole
function lowerGround(r) {
  const mesh = ctx.terrainMesh,
    P = mesh?.geometry?.attributes?.position;
  if (!P) return;
  const e = 0.01;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i),
      z = P.getZ(i);
    if (x > r.x0 + e && x < r.x1 - e && z > r.z0 + e && z < r.z1 - e) P.setY(i, P.getY(i) - 9);
  }
  P.needsUpdate = true;
}
// nothing grows on the dirt: the forest floor asks maps.at (js/world/forest-floor.js), the square answers 'built'
function bare(site, r) {
  const M = site.maps;
  if (M?.at && !M.at.dig) {
    const at = M.at,
      paths = at.paths;
    M.at = (x, z, o) => {
      const c = at.call(M, x, z, o);
      if (x > r.x0 - 0.6 && x < r.x1 + 0.6 && z > r.z0 - 0.6 && z < r.z1 + 0.6) c.built = true;
      return c;
    };
    M.at.dig = true;
    M.at.paths = paths;
  }
  const f = ctx.foliage;
  if (f?.kinds) {
    for (const k of f.kinds) k.at = null; // placed again, without the square
    f.propAt = null;
  }
}
// a low orange safety fence round the square, open on the side the machines face out of
function fence(r, yaw) {
  const g = new THREE.Group(),
    G = ctx.site.groundAtWorld,
    net = new THREE.MeshStandardMaterial({ color: 0xff6a13, roughness: 0.8, transparent: true, opacity: 0.85 }),
    post = new THREE.MeshStandardMaterial({ color: 0x5b5b5b, roughness: 0.7 }),
    open = Math.cos(yaw) < 0 ? 'z1' : 'z0'; // facing north: the gap on the south side, where the warp lands
  const side = (ax, az, bx, bz, gap) => {
    const len = Math.hypot(bx - ax, bz - az),
      n = Math.max(1, Math.round(len / 3));
    for (let i = 0; i < n; i++) {
      const t0 = i / n,
        t1 = (i + 1) / n,
        mid = (t0 + t1) / 2;
      if (gap && Math.abs(mid - 0.5) < 0.2) continue;
      const x0 = ax + (bx - ax) * t0,
        z0 = az + (bz - az) * t0,
        x1 = ax + (bx - ax) * t1,
        z1 = az + (bz - az) * t1,
        y0 = G(x0, z0),
        y1 = G(x1, z1),
        p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 6), post);
      p.position.set(x0, y0 + 0.55, z0);
      g.add(p);
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, len / n), net);
      s.position.set((x0 + x1) / 2, (y0 + y1) / 2 + 0.75, (z0 + z1) / 2);
      s.rotation.y = Math.atan2(x1 - x0, z1 - z0);
      g.add(s);
    }
  };
  side(r.x0, r.z0, r.x1, r.z0, open === 'z0');
  side(r.x1, r.z0, r.x1, r.z1, false);
  side(r.x1, r.z1, r.x0, r.z1, open === 'z1');
  side(r.x0, r.z1, r.x0, r.z0, false);
  g.name = 'dig fence';
  return g;
}
function warpSpot(name, conf, x, z) {
  const spots = getSpawnSpots(name).filter((s) => s.id !== 'dig-site'),
    w = conf.warp;
  registerSpawnSpots(name, [
    ...spots,
    {
      id: 'dig-site',
      label: 'Dig site',
      sub: 'A bulldozer and a backhoe: dig holes, push up piles of dirt, then jump off them',
      x: w ? w.x + (x - conf.x) : x,
      z: w ? w.z + (z - conf.z) : z,
      yaw: w ? w.yaw : 0,
      yOffset: 0.1,
    },
  ]);
}
// the dirt kept on this device, now and then and when it is left
function keep(me, now = true) {
  if (!me || me.saved === me.S.field.changes) return;
  const t = performance.now();
  if (!now && t - me.savedAt < 2500) return;
  me.saved = me.S.field.changes;
  me.savedAt = t;
  try {
    if (me.S.field.edited()) localStorage.setItem(me.key, me.S.save());
    else localStorage.removeItem(me.key);
  } catch {
    /* full or private: it is only lost on the next visit */
  }
}
export function flattenDirt() {
  const me = DIG.now;
  if (!me) return false;
  me.S.reset();
  me.saved = -1;
  keep(me);
  if (DIG.on) write(ctx.mover, DIG.on.machine);
  ctx.mover?.say?.('The dirt is flat again', 2000);
  return true;
}

// ---------------------------------------------------------------- getting in and out
const nearest = (p) => {
  const me = DIG.now;
  if (!me || !p) return null;
  let best = null,
    d0 = REACH;
  for (const M of me.S.machines) {
    const d = Math.hypot(M.x - p.x, M.z - p.z);
    if (d < d0) {
      d0 = d;
      best = M;
    }
  }
  return best;
};
function into(m, M) {
  if (DIG.on || !m?.body || !M) return false;
  hook(m);
  const R = m.rules,
    home = { tick: R.tick, own: Object.hasOwn(R, 'tick') };
  DIG.on = { m, M, machine: M, home, rules: R, part: 0, dig: false, cam: null, up: false, down: false };
  R.tick = (w) => tick(m, w);
  m.stopRecord?.(true);
  m.endTape?.();
  const fig = m.animator?.fig?.group;
  if (fig) fig.visible = false;
  write(m, M);
  panel(true);
  sound.start?.();
  const touch = document.documentElement.classList.contains('touch');
  m.say(
    M.kind === 'dozer'
      ? touch
        ? 'The bulldozer: the stick drives. Down lowers the blade into the dirt, then drive into it and push'
        : 'The bulldozer: W/S drive, A/D turn, C lowers the blade, Space lifts it, F/G tilt it. E gets out'
      : touch
        ? 'The backhoe: the stick drives, Up/Down the loader. Tap Dig to turn round to the digging arm'
        : 'The backhoe: W/S drive, Space/C the loader, F scoop, G dump. T turns round to the digging arm. E gets out',
    6000,
  );
  return true;
}
// out beside the machine (to: false when he was carried somewhere else already, by a warp)
function out(m, to = true) {
  const D = DIG.on;
  if (!D) return false;
  DIG.on = null;
  const R = D.rules;
  if (D.home.own) R.tick = D.home.tick;
  else delete R.tick;
  const b = m?.body,
    me = DIG.now;
  if (b && to && me) {
    const [x, y, z] = D.machine.door(me.S.W);
    b.pos.set(x, y + 0.05, z);
    b.yaw = D.machine.yaw;
  }
  if (b) {
    b.vel.set(0, 0, 0);
    b.state = 'ground';
  }
  const fig = m?.animator?.fig?.group;
  if (fig) fig.visible = m.cam !== 'first';
  panel(false);
  if (m?.body) m.pose?.(0, true);
  m?.rig?.applyCam?.(true);
  return true;
}
const back = () => (MODE.before && MODE.before !== 'dig' ? MODE.before : 'run');
const later = (fn) => queueMicrotask(fn);
export function digIn(kind = 'dozer') {
  const m = ctx.mover,
    me = DIG.now;
  if (!m || !me) return false;
  const M = me.S.machines.find((x) => x.kind === kind);
  if (!m.body) m.dropAt(new THREE.Vector3(...M.door(me.S.W)));
  if (DIG.on && DIG.on.machine !== M) out(m);
  if (!DIG.on) into(m, M);
  if (MODE.value !== 'dig') MODE.set('dig');
  return true;
}
export function digOut() {
  const ok = out(ctx.mover);
  if (MODE.value === 'dig') MODE.set(back());
  return ok;
}

// ---------------------------------------------------------------- the hands
const keys = new Set();
function gamepad(m) {
  const list = m.pad?.gamepad?.list?.() || [];
  for (const p of list) if (p && p.connected !== false && p.axes?.length >= 2) return p;
  return null;
}
const was = {};
function hands(m, w) {
  const D = DIG.on,
    M = D.machine,
    g = gamepad(m),
    btn = (i) => !!g?.buttons?.[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.4),
    axis = (i) => {
      const v = fin(g?.axes?.[i]);
      return Math.abs(v) < 0.15 ? 0 : v;
    };
  // up and down: Space (or Q) and C, or a tape's pump and crouch; not the gamepad's own pump and crouch (Y and LT are other things here)
  const K = m.pad?.keys || new Set(),
    space = m.tape ? !!w.pump : K.has(' ') || K.has('q') || !!m.pad?.input?.pump,
    crouch = m.tape ? !!w.crouch : K.has('c') || !!m.pad?.input?.crouch;
  let main = (space ? 1 : 0) - (crouch ? 1 : 0),
    second = (keys.has('f') ? 1 : 0) - (keys.has('g') ? 1 : 0);
  if (g) {
    main += -axis(3) + (btn(0) ? 1 : 0) - (btn(1) ? 1 : 0);
    second += (M.kind === 'dozer' ? axis(2) : 0) + fin(g.buttons?.[7]?.value) - fin(g.buttons?.[6]?.value);
    const y = btn(3);
    if (y && !was.y && M.kind === 'backhoe') D.dig = !D.dig;
    was.y = y;
  }
  // the phone's two buttons: the part that is lit; a bucket's Up is Dump
  const pressed = (D.up ? 1 : 0) - (D.down ? 1 : 0);
  if (D.part === 0) main += pressed;
  else second += M.kind === 'dozer' ? pressed : -pressed;
  const c = (v) => Math.max(-1, Math.min(1, fin(v)));
  return {
    drive: c(w.y),
    steer: c(w.x),
    lift: c(main),
    tilt: c(second),
    curl: c(second),
    dig: M.kind === 'backhoe' && D.dig,
  };
}
// one tick of the rules while he drives: the machine moves, he sits in it
function tick(m, w) {
  const D = DIG.on,
    me = DIG.now,
    b = m.body;
  if (!D || !me || !b) return [];
  const M = D.machine;
  if (Math.hypot(b.pos.x - M.x, b.pos.z - M.z) > 3) {
    // he was carried away (a warp): out, where he is now
    out(m, false);
    later(() => MODE.value === 'dig' && MODE.set(back()));
    return [];
  }
  if (w.action) {
    out(m);
    later(() => MODE.value === 'dig' && MODE.set(back()));
    return [];
  }
  me.S.step(TICK, { [M.kind]: hands(m, w) });
  write(m, M);
  return [];
}
// he is where the machine is (the camera, the ground cover and the read-outs follow him)
function write(m, M) {
  const b = m.body;
  if (!b) return;
  b.pos.set(M.x, M.y, M.z);
  b.vel.set(Math.sin(M.yaw) * M.speed, 0, Math.cos(M.yaw) * M.speed);
  b.yaw = M.yaw;
  b.state = 'ground';
}

// ---------------------------------------------------------------- what is on the screen
let ui = null;
const PARTS = {
  dozer: [
    ['Blade', 'Up', 'Down'],
    ['Tilt', 'Tilt ↶', 'Tilt ↷'],
  ],
  backhoe: [
    ['Loader', 'Up', 'Down'],
    ['Bucket', 'Dump', 'Scoop'],
  ],
  arm: [
    ['Arm', 'Up', 'Down'],
    ['Bucket', 'Dump', 'Scoop'],
  ],
};
const KEYS = {
  dozer: 'W S drive · A D turn\nSpace / C blade up, down\nF G tilt · E get out',
  backhoe: 'W S drive · A D steer\nSpace / C loader up, down\nF scoop · G dump\nT the digging arm · E get out',
  arm: 'W S arm out, in · A D swing\nSpace / C arm up, down\nF scoop · G dump\nT drive again · E get out',
};
function panel(show) {
  if (!ui && show) build();
  if (!ui) return;
  ui.root.hidden = !show;
  document.documentElement.classList.toggle('digging', !!show);
  if (show) label();
}
function build() {
  const st = document.createElement('style');
  st.textContent = `
#dig { position:fixed; right:var(--edge-r, .9rem); bottom:var(--edge-b, .9rem); z-index:7; display:flex; flex-direction:column-reverse; align-items:flex-end; gap:.4rem; pointer-events:none; font-family:var(--sign, system-ui, sans-serif); }
#dig[hidden] { display:none !important; }
#dig button { pointer-events:auto; border:0; cursor:pointer; font:inherit; font-weight:650; color:var(--hud-ink, #f4f1e8); background:rgba(33,29,24,.74); border-radius:12px; min-height:40px; padding:0 .9rem; touch-action:none; user-select:none; -webkit-user-select:none; }
#dig button:active { transform:scale(.96); }
#dig .row { display:flex; gap:.4rem; align-items:center; }
#dig .keys { white-space:pre-line; font-size:.82rem; line-height:1.45; color:var(--hud-ink, #f4f1e8); background:rgba(33,29,24,.62); padding:.35rem .8rem; border-radius:10px; max-width:15rem; text-align:right; }
#dig #digOut { background:var(--go, #f2b84b); color:var(--on-sun, #2a2112); }
#dig .pad { display:none; }
.touch #dig { flex-direction:column; }
.touch #dig .keys { display:none; }
.touch #dig .pad { display:grid; grid-template-columns:auto auto; gap:.45rem; }
.touch #dig .pad button { width:88px; height:88px; border-radius:50%; font-size:.9rem; }
.touch #dig .pad #digUp, .touch #dig .pad #digDown { background:rgba(33,29,24,.82); box-shadow:inset 0 0 0 3px var(--go, #f2b84b); }
.touch #dig .pad #digPart, .touch #dig .pad #digMode { width:88px; height:52px; border-radius:14px; }
html.digging.touch #mbtns { display:none !important; }
@media (max-height:480px) { .touch #dig .pad button { width:70px; height:70px; } .touch #dig .pad #digPart, .touch #dig .pad #digMode { width:70px; height:44px; } }
`;
  document.head.appendChild(st);
  const root = document.createElement('div');
  root.id = 'dig';
  root.hidden = true;
  root.innerHTML = `
    <div class="pad"><button id="digPart"></button><button id="digMode"></button><button id="digUp"></button><button id="digDown"></button></div>
    <div class="row"><button id="digFlat" title="Flatten the dirt and bring both machines back">Flatten dirt</button><button id="digOut" title="Get out (E)">Get out</button></div>
    <div class="keys"></div>`;
  (ctx.mover?.ui?.dom || document.body).appendChild(root);
  const q = (s) => root.querySelector(s),
    hold = (el, k) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture?.(e.pointerId);
        if (DIG.on) DIG.on[k] = true;
      });
      const up = () => DIG.on && (DIG.on[k] = false);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
    };
  hold(q('#digUp'), 'up');
  hold(q('#digDown'), 'down');
  q('#digPart').onclick = () => {
    if (!DIG.on) return;
    DIG.on.part = 1 - DIG.on.part;
    label();
  };
  q('#digMode').onclick = () => {
    if (DIG.on?.machine.kind !== 'backhoe') return;
    DIG.on.dig = !DIG.on.dig;
    label();
  };
  q('#digFlat').onclick = () => flattenDirt();
  q('#digOut').onclick = () => digOut();
  ui = { root, q, part: q('#digPart'), mode: q('#digMode'), up: q('#digUp'), down: q('#digDown'), keys: q('.keys') };
}
function label() {
  const D = DIG.on;
  if (!ui || !D) return;
  const kind = D.machine.kind === 'backhoe' && D.dig ? 'arm' : D.machine.kind,
    [name, up, down] = PARTS[kind][D.part],
    other = PARTS[kind][1 - D.part][0];
  ui.part.textContent = `${name} ⇄ ${other}`;
  ui.up.textContent = `▲ ${up}`;
  ui.down.textContent = `▼ ${down}`;
  ui.mode.style.visibility = D.machine.kind === 'backhoe' ? '' : 'hidden'; // its place stays: Up and Down do not move
  ui.mode.textContent = D.dig ? 'Drive' : 'Dig';
  ui.keys.textContent = KEYS[kind];
  D.shown = kind + D.part;
}

// the camera: behind the machine and above it; while the backhoe digs, behind the arm, looking at the bucket
function camera(dt) {
  const D = DIG.on,
    m = D?.m;
  if (!D || !m?.on || m.paused || m.cam === 'first') return;
  const { camera: cam, controls } = m.api,
    M = D.machine,
    dig = M.kind === 'backhoe' && M.dig,
    k = Math.min(1.5, Math.max(1, 1.3 / Math.max(0.4, cam.aspect))),
    dist = (dig ? 10 : 12) * k,
    want = dig ? M.yaw + Math.PI + M.arm.swing * 0.6 + 0.75 : M.yaw, // digging: from behind the cab and to one side, arm and hole in view
    el = dig ? 0.62 : 0.36,
    look = dig
      ? [(M.arm.post[0] + M.arm.tip[0]) / 2, Math.max(M.arm.tip[1], M.y) + 0.6, (M.arm.post[2] + M.arm.tip[2]) / 2]
      : [M.x, M.y + 1.6, M.z];
  controls.enabled = false;
  dt = Math.min(fin(dt, 1 / 60) || 1 / 60, 0.1);
  const C = (D.cam ||= { yaw: want, el });
  C.yaw += Math.atan2(Math.sin(want - C.yaw), Math.cos(want - C.yaw)) * (1 - Math.exp(-3 * dt));
  C.el += (el - C.el) * (1 - Math.exp(-3 * dt));
  const x = look[0] - Math.sin(C.yaw) * Math.cos(C.el) * dist,
    z = look[2] - Math.cos(C.yaw) * Math.cos(C.el) * dist;
  let y = look[1] + Math.sin(C.el) * dist;
  y = Math.max(y, ctx.site.groundAtWorld(x, z) + 0.6);
  cam.position.set(x, y, z);
  cam.lookAt(look[0], look[1], look[2]);
  if (controls.target) controls.target.set(look[0], look[1], look[2]);
}

// the engine and the scrape of steel in dirt, made here from noise and a low saw (js/audio.js); silent till he first gets in
let S0 = null;
function noises(I) {
  const out = I.gain(0),
    saw = I.ac.createOscillator(),
    low = I.filter('lowpass', 300, 1.2),
    rumble = I.loop(I.brown),
    rumbleG = I.gain(0.5),
    grit = I.loop(I.hiss),
    band = I.filter('bandpass', 900, 0.8),
    scrape = I.gain(0);
  saw.type = 'sawtooth';
  saw.frequency.value = 42;
  saw.connect(low);
  rumble.connect(rumbleG).connect(low);
  low.connect(out);
  saw.start();
  grit.connect(band).connect(scrape);
  out.connect(I.dry);
  scrape.connect(I.dry);
  return { I, out, saw, low, scrape, band };
}
function hear() {
  const I = sound.instrument,
    D = DIG.on;
  if (!I || (!D && !S0)) return;
  if (!S0 || S0.I !== I) S0 = noises(I);
  const t = I.ac.currentTime,
    M = D?.machine,
    on = !!M && ctx.mode === 'move' && !ctx.mover?.paused,
    e = Math.max(0, Math.min(1, fin(M?.engine))),
    s = Math.max(0, Math.min(1.5, fin(M?.scrape)));
  S0.out.gain.setTargetAtTime(on ? fin(0.16 + 0.22 * e) : 0, t, 0.2);
  S0.saw.frequency.setTargetAtTime(fin(38 + 34 * e, 40), t, 0.25);
  S0.low.frequency.setTargetAtTime(fin(220 + 700 * e, 300), t, 0.25);
  S0.scrape.gain.setTargetAtTime(on ? fin(0.4 * Math.min(1, s / 0.6)) : 0, t, 0.08);
  S0.band.frequency.setTargetAtTime(fin(700 + 500 * Math.min(1, s), 900), t, 0.2);
}

// what the play screen says on foot next to a machine (js/move/play-hud.js PROMPTS)
PROMPTS.add((m, b) => {
  if (DIG.on || !DIG.now || !['run', 'spider'].includes(MODE.value)) return null;
  const M = nearest(b.pos);
  return M ? { key: 'E', text: `Get in the ${NAMES[M.kind]}`, button: 'mAct' } : null;
});

// ---------------------------------------------------------------- once a frame, and the hooks into the Mover
function hook(m) {
  if (hooked === m) return;
  hooked = m;
  const next = m.nextIntent;
  // E next to a machine (on foot, as himself) gets in instead of grabbing
  m.nextIntent = function () {
    const w = next.call(this);
    const b = this.body;
    if (w?.action && !DIG.on && DIG.now && b && FOOTED.has(b.state) && ['run', 'spider'].includes(MODE.value)) {
      const M = nearest(b.pos);
      if (M && into(this, M)) {
        w.action = false;
        later(() => MODE.value !== 'dig' && MODE.set('dig'));
      }
    }
    return w;
  };
}
addEventListener('keydown', (e) => {
  if (!DIG.on || e.ctrlKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) return;
  const k = e.key.toLowerCase();
  if (k === 'f' || k === 'g') {
    keys.add(k);
    e.preventDefault();
    e.stopImmediatePropagation();
  } else if (k === 't' && !e.repeat && DIG.on.machine.kind === 'backhoe') {
    DIG.on.dig = !DIG.on.dig;
    label();
    e.preventDefault();
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
addEventListener('pagehide', () => keep(DIG.now));

onFrame(
  'dig',
  (dt) => {
    const m = ctx.mover,
      site = ctx.site;
    if (!m || !site?.opened) return;
    hook(m);
    if (site !== seen) put(site);
    const me = DIG.now;
    if (!me) return;
    if (DIG.on && (m.rules !== DIG.on.rules || !m.body)) out(m, false); // the rules were made new, or he is gone
    if (!DIG.on || !m.on) {
      // nobody drives: the dirt still slides and the machines settle on it
      me.acc = Math.min(0.1, me.acc + fin(dt));
      while (me.acc >= TICK) {
        me.acc -= TICK;
        me.S.step(TICK, {});
      }
    }
    me.dirt.update();
    for (const l of me.looks) l.update();
    if (DIG.on && DIG.on.shown !== (DIG.on.machine.dig ? 'arm' : DIG.on.machine.kind) + DIG.on.part) label();
    keep(me, false);
  },
  ORDER.body - 1,
);
onFrame('dig camera', camera, ORDER.camera + 1);
onFrame('dig sound', hear, ORDER.hud);

// ---------------------------------------------------------------- the row in the list of ways to move
registerMode({
  id: 'dig',
  label: 'Digger',
  hint: 'A bulldozer and a backhoe at the dig site: dig holes, push up piles of dirt, then jump off them',
  icon: '<path d="M2 18h11v-4H8l-2-4H3v8zM13 16h3l5-8-2-2-4 5"/><circle cx="5" cy="19.5" r="1.5"/><circle cx="10.5" cy="19.5" r="1.5"/>',
  order: 47,
  touch: [],
  keep: false,
  enter(m) {
    if (DIG.on) return;
    const me = DIG.now;
    if (!me) {
      m.say('The dig site is at Hill Wood: open that place, then Warp → Dig site', 5000);
      later(() => MODE.value === 'dig' && MODE.set(back()));
      return;
    }
    const M = nearest(m.body?.pos) || me.S.dozer;
    if (!m.body || Math.hypot(m.body.pos.x - M.x, m.body.pos.z - M.z) > REACH) {
      m.dropAt(new THREE.Vector3(...M.door(me.S.W)));
      m.applyCam?.(true);
    }
    into(m, M);
  },
  leave(m) {
    out(m);
  },
  prompt(m) {
    const D = DIG.on;
    if (!D) return null;
    return { key: 'E', text: `Get out of the ${NAMES[D.machine.kind]}`, button: 'mAct' };
  },
});
