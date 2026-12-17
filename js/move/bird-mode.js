// A bird of "Other animal…" flies: the switch between the app and the flight rules (js/move/bird-flight.js). js/move/animal-mode.js
// starts it when the animal it became is a bird (ANIMALS flies: true, js/anim/animal.js) and stops it when he is something else.
// While it is on, the rules of the person rest (m.rules.tick is ours), the body goes where the flight takes it, and the camera
// stays behind the bird. The figure reads body.bird (wing, flap, glide, bank, pitch, mode): js/anim/animal.js.
//
//   startBird(m, figure, info)     info = the row of ANIMALS
//   stopBird(m)
//
// Keys: W forward and flap, Space up (tap: a few beats, held: climbs), C down (dive), A/D bank, S brake; on the ground W walks,
// Space takes off. Phone: the stick, the jump button (a tap = a few beats) and the crouch button (dive). A gamepad: stick, A, B.
// How each one gets about (info.move, js/anim/animal.js): 'fly'; 'short' (poultry and game birds: they walk, run with Shift and flap up
// only a little way, SHORT); water birds swim on the water (info.swims); 'bat' (it flies and never lands); 'fish' (js/move/fish-swim.js:
// under water, W on, A/D turn, Space up, C or Shift down; chosen on land it is put in the nearest water, or it is the person again).
// The camera comes as close as the animal is small: a wren, a stickleback fill a good part of the picture.
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { BirdFlight } from './bird-flight.js';
import { FishSwim, findWater } from './fish-swim.js';

// how high (m over what is under) and how long (s of beating) the birds that hardly fly go up: animaJS's flush, a burst off the ground
// and a glide down. A chick only flutters; wild game birds go farthest.
const SHORT = {
  chick: [0.3, 0.4],
  hen: [2.5, 1.6],
  rooster: [2.5, 1.6],
  turkey: [1.6, 1.4],
  'guinea-fowl': [6, 3],
  'domestic-duck': [1.2, 1.2],
  'domestic-goose': [1.5, 1.4],
};
const WILD = [15, 4]; // pheasants, partridges, quail, grouse, capercaillie

const { sin, cos, max, min, atan2, hypot } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a) => atan2(sin(a), cos(a));
const SUB = 2; // flight steps in one tick of the rules (1/60 s)

let on = null, // { m, F, fig, home, cam }
  hooked = false;

export const birdOn = () => on;

function worldOf(m) {
  const W = m.world;
  return {
    floor: (x, z, y) => W.support(x, z, y, y).y,
    // the sea, a pond, a creek (js/move/swim-page.js); on the sea its face now, so a duck rides the waves the GPU draws
    water: (x, z) => {
      const f = m.rules.water?.(x, z),
        sea = ctx.site?.sea;
      if (!Number.isFinite(f)) return NaN;
      return sea && m.rules.water === sea.at ? sea.height(x, z) : f;
    },
    // the branches of a grove (gibbon mode puts them on the world): the top of one within reach under the feet
    perch: W.limbs
      ? (x, y, z) => {
          let best = null;
          W.limbs.near(x, y, z, 0.45, (l, o) => {
            if (l.kind === 'vine' || o.r < 0.025) return;
            const top = o.y + o.r;
            if (top <= y + 0.12 && hypot(o.x - x, o.z - z) < o.r + 0.12 && (best === null || top > best)) best = top;
          });
          return best;
        }
      : null,
  };
}

// the rules of one animal of the list: its flight, or its swimming
function moverOf(info, fig) {
  const length = info.length || fig.span * 0.6;
  if (info.move === 'fish') return new FishSwim({ length: fig.span || length });
  const s = info.move === 'short' ? SHORT[info.key] || WILD : null;
  return new BirdFlight({
    length,
    swims: !!info.swims,
    noLand: info.move === 'bat',
    short: s && { ceiling: s[0], stamina: s[1] },
    run: s ? Math.min(6, (info.dash || 1) * 0.8) : 0, // a hen, a pheasant run with Shift
  });
}
// → false when it cannot be here (a fish with no water near)
export function startBird(m, fig, info) {
  if (on) stopBird(m);
  const b = m.body;
  if (!b) return false;
  const F = moverOf(info, fig),
    W = worldOf(m),
    fish = info.move === 'fish';
  F.place(b.pos.x, b.pos.y, b.pos.z, b.yaw);
  if (fish) {
    const to = findWater(W, b.pos.x, b.pos.z, { length: F.length });
    if (!to) return false;
    F.place(to.x, to.y, to.z, b.yaw);
  } else if (info.move === 'bat') {
    F.takeOff(); // a bat is in the air from the start
    F.y += 1.5;
  }
  const home = { tick: m.rules.tick, own: Object.hasOwn(m.rules, 'tick'), near: m.api.camera.near };
  on = { m, F, fig, info, home, cam: null, W, fish };
  shadowFor(m, fish ? 0 : clamp((fig.span || 0.6) / 1.3, 0.08, 1));
  b.state = 'ground';
  b.vel.set(0, 0, 0);
  m.rules.tick = (w) => tick(m, w);
  write(m);
  hook();
  m.say(
    `You are a ${info.name.toLowerCase()}: ${
      fish
        ? 'W swim, A/D turn, Space up, C down'
        : info.move === 'bat'
          ? 'W flap, A/D bank, Space up, C down'
          : info.move === 'short'
            ? 'W walk, Shift run, Space flap up'
            : 'Space to fly, W flap, A/D bank, C dive'
    }${info.swims ? '; it swims on water' : ''}`,
    4500,
  );
  return true;
}
export function stopBird(m) {
  if (!on) return;
  const { home } = on;
  if (home.own) m.rules.tick = home.tick;
  else delete m.rules.tick;
  shadowFor(m, null);
  const cam = m.api.camera;
  if (cam.near !== home.near) {
    cam.near = home.near;
    cam.updateProjectionMatrix();
  }
  if (m.body) {
    const b = m.body,
      y = m.world.support(b.pos.x, b.pos.z, b.pos.y + 0.3).y;
    b.pos.y = max(y, min(b.pos.y, y + 0.05));
    b.vel.set(0, 0, 0);
    b.state = 'ground';
    b.bird = null;
  }
  on = null;
  m.rig?.applyCam?.(true); // the follow camera again, behind him
}

// one tick of the rules: the intent of the player (js/move/input.js Pad.sample) into the flight
function tick(m, w) {
  const { F } = on,
    I = {
      x: w.x || 0,
      y: w.y || 0,
      up: !!w.pump,
      tap: !!w.jump,
      down: !!w.crouch || (on.fish && !!w.run),
      run: !!w.run,
    };
  if (!on.W.perch !== !m.world.limbs) on.W = worldOf(m); // a grove came or went
  for (let i = 0; i < SUB; i++) {
    F.step(1 / 60 / SUB, I, on.W);
    I.tap = false;
  }
  write(m);
  return [];
}
// the flight onto the body of the rules, which everything else reads
function write(m) {
  const { F } = on,
    b = m.body;
  b.pos.set(F.x, F.y, F.z);
  b.vel.set(F.vx, F.vy, F.vz);
  b.yaw = F.yaw;
  b.state = F.mode === 'fly' ? 'air' : 'ground';
  b.bird = {
    mode: F.mode,
    wing: F.wing,
    flap: F.flap,
    glide: F.glide,
    bank: F.bank,
    pitch: F.pitch,
    height: F.height,
    since: F.since,
  };
}

// how near the camera comes, as a share of a big bird's distance: a buzzard 1, a wren or a stickleback a fifth (they fill a good part of the
// picture on a desktop and on a phone)
export const nearShare = (span) => clamp(span / 1.2, 0.2, 1);
// the dark patch on the ground at the feet (js/character/fx.js ContactShadow) is the size of a person: for a small bird it covered the
// whole bird. While one of these is on it is drawn at the animal's own size (k, a share of a person's; 0: none, for a fish under water);
// null: as it was.
function shadowFor(m, k) {
  const S = m.effects?.shadow;
  if (!S) return;
  if (k === null) {
    if (S.own) {
      S.drape = S.own.drape;
      S.update = S.own.update;
      S.own = null;
    }
    S.mesh.scale.setScalar(1);
    return;
  }
  const own = (S.own ||= { drape: S.drape, update: S.update });
  S.drape = (...a) => {
    if (!k) a[4] = false; // visible
    own.drape.apply(S, a);
    S.mesh.scale.setScalar(k || 1);
  };
  S.update = (...a) => {
    if (!k) a[4] = false;
    own.update.apply(S, a);
    S.mesh.scale.multiplyScalar(k || 1);
  };
}
// the camera: behind the bird and a little above, farther the bigger and the faster he is; never in the ground. A fish: behind it, in the
// water with it.
function camera(dt) {
  const m = on?.m;
  if (!m || !m.on || !m.body || m.cam === 'first' || m.paused) return;
  const { camera: cam, controls } = m.api,
    b = m.body,
    v = m.view.at(b, m.clock?.alpha ?? 1),
    p = v.pos,
    span = on.fig.span || 0.6,
    k = nearShare(span),
    sp = hypot(b.vel.x, b.vel.z),
    dist = k * clamp(1.6 + span * 2.2 + sp * 0.12 * k, 2, 9) * clamp(1.3 / max(0.4, cam.aspect), 1, 1.5),
    look = { x: p.x, y: p.y + span * (on.fish ? 0.05 : 0.35), z: p.z };
  controls.enabled = false;
  dt = min(dt || 1 / 60, 0.1);
  // a small one: the near end of the lens comes nearer too (as for the squirrel), else the grass in front of it is cut open
  const near = min(on.home.near, dist * 0.08);
  if (Math.abs(cam.near - near) > 1e-4) {
    cam.near = near;
    cam.updateProjectionMatrix();
  }
  const C = (on.cam ||= { yaw: b.yaw, el: 0.22, x: p.x, y: p.y, z: p.z }),
    side = on.fish ? 0.5 : 0; // a fish is thin seen from behind: a little from the side
  C.yaw += wrap(b.yaw + side - C.yaw) * (1 - Math.exp(-(b.state === 'air' ? 3.5 : 2.2) * dt));
  C.el = damp(
    C.el,
    on.fish ? 0.12 : (b.state === 'air' ? 0.34 : 0.24) - clamp(b.vel.y / 25, -0.2, 0.15), // from above in the air: over the crowns
    3,
    dt,
  );
  let x = look.x - sin(C.yaw) * cos(C.el) * dist,
    z = look.z - cos(C.yaw) * cos(C.el) * dist,
    y = look.y + sin(C.el) * dist;
  const ground = m.world.support(x, z, y + 2).y + max(0.05, 0.4 * k);
  if (y < ground) y = ground;
  if (on.fish && on.F.mode === 'swim') {
    const face = on.W.water(x, z);
    if (Number.isFinite(face)) y = min(y, face - 0.04); // under the face with him
  }
  C.x = x;
  C.y = y;
  C.z = z;
  cam.position.set(x, y, z);
  cam.lookAt(look.x, look.y, look.z);
  if (controls.target) controls.target.set(look.x, look.y, look.z);
}

function hook() {
  if (hooked) return;
  hooked = true;
  onFrame('bird', (dt) => on && camera(dt), ORDER.camera + 1);
}

// for tests and pictures: the flight as it is now
export function birdState() {
  if (!on) return null;
  const F = on.F;
  return {
    mode: F.mode,
    x: F.x,
    y: F.y,
    z: F.z,
    yaw: F.yaw,
    speed: F.speed,
    height: F.height,
    wing: F.wing,
    flap: F.flap,
    glide: F.glide,
    bank: F.bank,
    pitch: F.pitch,
    depth: F.depth ?? null,
    stamina: F.stamina ?? null,
    camNear: on.m.api.camera.near,
    site: ctx.site?.name || null,
  };
}
