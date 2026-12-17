// A small animal of "Other animal…" (an insect, a frog, a salamander, a snail, a worm): the switch between the app and its rules
// (js/move/insect-rules.js). js/move/animal-mode.js starts it when the animal it became is one of js/anim/insect-list.js and stops
// it when he is something else. While it is on, the rules of the person rest (m.rules.tick is ours), the body goes where the
// small animal takes it, and the camera is a small one: centimetres behind it, low, its near plane so close that nothing is cut
// off, the grass a forest. Everything is put back when he leaves it. The figure is js/anim/insect.js.
//
//   startSmall(m, figure, info)     info = the row of js/anim/insect-list.js
//   stopSmall(m)
//
// Keys, as a bird's (js/move/bird-mode.js): W forward, S back, A/D turn, Shift faster; a flier: Space up (on the ground it takes
// off), C down (onto the ground it lands); a crawler: Space a small jump; a cricket or a frog: Space a long leap, a frog hops on
// with W and swims in water. Phone: the stick, the jump button (Space) and the crouch button (C). A gamepad: stick, A, B.
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { SmallBody } from './insect-rules.js';
import { AO } from '../render/post/ao.js';

const { sin, cos, max, min, atan2, hypot } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a) => atan2(sin(a), cos(a));
const SUB = 2; // steps of the small animal in one tick of the rules (1/60 s)

// ---- the numbers one would want to change
export const LOOK = {
  behind: 2.4, // lengths of animal the camera is behind it ...
  plus: 0.025, // ... and this many metres more
  fast: 0.025, // s of its speed more (a dragonfly at 6 m/s: 15 cm farther)
  min: 0.035, // m: never closer
  max: 1.6, // m: never farther
  side: 0, // rad round it from straight behind (a picture from the side: 1.4)
  rise: 0.4, // rad over it, on the ground ...
  riseAir: 0.7, // ... and in the air: more from above, to see the wings spread (from behind they are edge on)
  near: 0.06, // the near plane: this share of the camera's distance ...
  nearMin: 0.002, // ... m, at least
  nearMax: 0.2,
  over: 0.4, // lengths: the camera is kept this far over the ground
};

let on = null, // { m, S, fig, info, home, cam, W }
  hooked = false;

export const smallOn = () => on;

function worldOf(m) {
  const W = m.world,
    R = m.rules,
    S = { y: 0, surf: null };
  return {
    floor: (x, z, y) => W.support(x, z, y, y, S).y,
    water: R.water ? (x, z) => R.water(x, z) : null,
    // the branches of a grove (gibbon mode puts them on the world): the top of one within reach under the feet
    perch: W.limbs
      ? (x, y, z) => {
          let best = null;
          W.limbs.near(x, y, z, 0.3, (l, o) => {
            if (l.kind === 'vine' || o.r < 0.01) return;
            const top = o.y + o.r;
            if (top <= y + 0.05 && hypot(o.x - x, o.z - z) < o.r + 0.05 && (best === null || top > best)) best = top;
          });
          return best;
        }
      : null,
  };
}

export function startSmall(m, fig, info) {
  if (on) stopSmall(m);
  const b = m.body;
  if (!b) return;
  const sp = fig.speeds,
    S = new SmallBody({ how: info.how, length: sp.length, walk: sp.walk, fly: sp.fly, leap: sp.leap, up: sp.up }),
    W = worldOf(m);
  fig.floor = W.floor;
  const y = W.floor(b.pos.x, b.pos.z, b.pos.y + 0.3);
  S.place(b.pos.x, y, b.pos.z, b.yaw);
  const { camera } = m.api;
  const home = {
    tick: m.rules.tick,
    own: Object.hasOwn(m.rules, 'tick'),
    near: camera.near,
    shadow: m.effects.shadow,
    ao: [AO.radius, AO.power],
  };
  // no person-sized shadow under it, and the shade in corners as small as it is
  m.effects.shadow.update?.(0, 0, 0, 0, false);
  m.effects.shadow = { mesh: home.shadow.mesh, update() {}, drape() {} };
  AO.radius = clamp(sp.length * 2, 0.01, 0.16);
  on = { m, S, fig, info, home, cam: null, W };
  b.vel.set(0, 0, 0);
  m.rules.tick = (w) => tick(m, w);
  write(m);
  hook();
  // what to press: keys, or the buttons of a phone (the touch controls are on: html.touch, js/move/play-hud.js)
  const phone = typeof document !== 'undefined' && document.documentElement.classList.contains('touch'),
    [jump, down, go] = phone ? ['Jump', 'Crouch', 'the stick'] : ['Space', 'C', 'W'];
  const keys =
    info.how === 'fly'
      ? `${jump} to fly (tap it to climb), ${go} forward, ${down} to land`
      : info.how === 'frog'
        ? `${go} hops, ${jump} leaps`
        : info.how === 'hop'
          ? `${go} crawls, ${jump} leaps far`
          : info.how === 'creep'
            ? `${go} crawls${phone ? '' : ', Shift faster'}`
            : `${go} crawls${phone ? '' : ', Shift faster'}, ${jump} jumps`;
  m.say(`You are a ${info.name.toLowerCase()}: ${keys}`, 4500);
}
export function stopSmall(m) {
  if (!on) return;
  const { home } = on;
  if (home.own) m.rules.tick = home.tick;
  else delete m.rules.tick;
  const { camera } = m.api;
  camera.near = home.near;
  camera.updateProjectionMatrix();
  m.effects.shadow = home.shadow;
  [AO.radius, AO.power] = home.ao;
  if (m.body) {
    const b = m.body,
      y = m.world.support(b.pos.x, b.pos.z, b.pos.y + 0.3).y;
    b.pos.y = max(y, min(b.pos.y, y + 0.05));
    b.vel.set(0, 0, 0);
    b.state = 'ground';
    b.small = null;
  }
  on = null;
  m.rig?.applyCam?.(true); // the follow camera again, behind him
}

// one tick of the rules: the intent of the player (js/move/input.js Pad.sample) into the small animal's rules
function tick(m, w) {
  const { S } = on,
    I = { x: w.x || 0, y: w.y || 0, up: !!w.pump, tap: !!w.jump, down: !!w.crouch, fast: !!w.run };
  if (!on.W.perch !== !m.world.limbs) {
    on.W = worldOf(m); // a grove came or went
    on.fig.floor = on.W.floor;
  }
  for (let i = 0; i < SUB; i++) {
    S.step(1 / 60 / SUB, I, on.W);
    I.tap = false;
  }
  write(m);
  return [];
}
// the small animal onto the body of the rules, which everything else reads
function write(m) {
  const { S } = on,
    b = m.body;
  b.pos.set(S.x, S.y, S.z);
  b.vel.set(S.vx, S.vy, S.vz);
  b.yaw = S.yaw;
  b.state = S.mode === 'ground' ? 'ground' : S.mode === 'swim' ? 'swim' : 'air';
  b.small = {
    mode: S.mode,
    wing: S.wing,
    bank: S.bank,
    pitch: S.pitch,
    hop: S.hop,
    height: S.height,
    climbing: S.climbing,
  };
}

// the camera: centimetres behind it and a little above, farther the faster it goes; never in the ground
function camera(dt) {
  const m = on?.m;
  if (!m || !m.on || !m.body || m.paused) return;
  const { camera: cam, controls } = m.api,
    b = m.body,
    L = on.S.length,
    v = m.view.at(b, m.clock?.alpha ?? 1),
    p = v.pos,
    sp = hypot(b.vel.x, b.vel.y, b.vel.z),
    air = b.state === 'air',
    dist =
      clamp(L * LOOK.behind + LOOK.plus + sp * LOOK.fast, LOOK.min, LOOK.max) *
      clamp(1.3 / max(0.4, cam.aspect), 1, 1.5),
    look = { x: p.x, y: p.y + L * 0.25, z: p.z };
  const near = clamp(dist * LOOK.near, LOOK.nearMin, LOOK.nearMax);
  if (cam.near !== near) {
    cam.near = near;
    cam.updateProjectionMatrix();
  }
  if (m.cam === 'first') return;
  controls.enabled = false;
  dt = min(dt || 1 / 60, 0.1);
  const C = (on.cam ||= { yaw: b.yaw, el: LOOK.rise });
  C.yaw += wrap(b.yaw - C.yaw) * (1 - Math.exp(-(air ? 3.5 : 2.5) * dt));
  C.el = damp(C.el, (air ? LOOK.riseAir : LOOK.rise) - clamp(b.vel.y / 10, -0.2, 0.15), 3, dt);
  const az = C.yaw + LOOK.side;
  let x = look.x - sin(az) * cos(C.el) * dist,
    z = look.z - cos(az) * cos(C.el) * dist,
    y = look.y + sin(C.el) * dist;
  const ground = on.W.floor(x, z, y + 0.05) + max(L * LOOK.over, near * 2);
  if (y < ground) y = ground;
  cam.position.set(x, y, z);
  cam.lookAt(look.x, look.y, look.z);
  if (controls.target) controls.target.set(look.x, look.y, look.z);
}

function hook() {
  if (hooked) return;
  hooked = true;
  onFrame('small', (dt) => on && camera(dt), ORDER.camera + 1);
}

// for tests and pictures: the camera straight behind it now (it otherwise follows in the page's own frames)
export function aimSmall() {
  if (!on) return;
  on.cam = null;
  camera(1 / 60);
}
// for tests and pictures: the small animal as it is now
export function smallState() {
  if (!on) return null;
  const S = on.S,
    c = on.m.api.camera;
  return {
    key: on.info.key,
    how: S.how,
    mode: S.mode,
    x: S.x,
    y: S.y,
    z: S.z,
    yaw: S.yaw,
    speed: S.speed,
    height: S.height,
    wing: S.wing,
    hop: S.hop,
    length: S.length,
    walk: S.walk,
    fly: S.fly,
    near: c.near,
    camDist: hypot(c.position.x - S.x, c.position.y - S.y, c.position.z - S.z),
    rig: on.fig.rig,
    site: ctx.site?.name || null,
  };
}
