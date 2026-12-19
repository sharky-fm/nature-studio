// VR in a headset's own browser (WebXR; a Meta Quest 2 first, 2026-12-18): the play screen seen from his eyes, at real size.
// No game engine, nothing to install: three.js (r187) draws the two eyes. Nothing of this runs until the page finds a headset
// (navigator.xr says "immersive-vr"); then a VR button stands on the play screen. How to open it on the Quest: docs/vr.md.
//
//   js/xr/rig.js      where the head goes: on the body's eyes, level, turned by the right stick (plain numbers)
//   js/xr/input.js    the two controllers into the same intent as a gamepad, and which button is what
//   js/xr/menu.js     the panel over the left hand: leave VR, how to move, warp, the turn, the dark edge, recenter
//   js/xr/comfort.js  those settings, kept on the device, and the dark edge round the view
//   js/xr/ground.js   the ground at every second point of its grid while it is on
//
// How the view gets there. The loop runs on the session's frames (js/loop.js loopOnXR). The body is the game's own, in first
// person (m.cam 'first'): its rules, its modes, its animals. Every frame the rig ("room": a turn and a place) is set so that
// his head is on the body's eyes; the head's yaw is the view's yaw (m.look), which the rules turn the body to and the stick
// walks along. Right before the frame is drawn the room is put onto the eye cameras three.js made from the headset, and
// ctx.camera is set to where the head is, so the rest of the app (the forest's detail, the ground cover, the sky) works as it
// does on a screen. Only the room turns, about the vertical: no bob, no roll, no tilt in a fall, no camera of the game's own.
// The quality goes to its 'vr' level (js/render/quality.js VR) while the headset is on, and back after.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { loopOnXR, onFrame, ORDER } from '../loop.js';
import { quality, VR } from '../render/quality.js';
import { Gamepad } from '../move/gamepad.js';
import { MODE } from '../move/modes.js';
import { ANIMAL, animalAct, wantAnimal } from '../move/animal-mode.js';
import { trickKey } from '../move/tricks-ui.js';
import { getSpawnSpots, warpTo } from '../ui/spawn-spots.js';
import { closeOptions } from '../ui/options.js';
import { AMOUNTS, WILDLIFE } from '../world/wildlife.js';
import { XRRig, vignetteOf, wrap } from './rig.js';
import { XRHands } from './input.js';
import { WristMenu } from './menu.js';
import { COMFORT, makeVignette, nextTurn, turnWords } from './comfort.js';
import { coarse, fine } from './ground.js';

// the ways to move the panel offers (the squirrel and the gibbon have cameras of their own, and stay on the screen)
const BODIES = [
  ['Person', 'run', null],
  ['Horse', 'horse', null],
  ['Cat', 'run', 'domestic-cat'],
  ['Red fox', 'run', 'red-fox'],
  ['Red deer', 'run', 'red-deer'],
  ['Brown bear', 'run', 'brown-bear'],
];
const EYE_SMOOTH = 0.22; // s: how slowly the view follows the eyes of the figure up and down (a step's bob is gone, a crouch is not)

const S = {
  supported: false,
  on: false,
  starting: false,
  session: null,
  rig: new XRRig(),
  hands: new XRHands(),
  room: null, // the rig in the scene: the controllers hang in it
  menu: null,
  edge: null, // the dark edge
  page: 'main',
  keep: null, // what is put back when it ends
  head: new THREE.Vector3(), // world
  headQ: new THREE.Quaternion(), // world
  local: { yaw: 0, pitch: 0 }, // the head in the room
  eye: new THREE.Vector3(), // where the head is put
  off: new THREE.Vector3(), // the eyes from the body, smoothed
  fresh: true, // the next frame puts the head on the eyes at once (start, warp, a change of body)
  headOk: false,
  views: [], // this frame's eyes in the room (Matrix4, from the viewer pose): placeEyes puts the room on them
  frame: null, // the last XR frame step() saw
  count: { steps: 0, placed: 0, unplaced: 0, sameFrame: 0 }, // for js/xr/device-log.js
  target: null, // the session's picture
  blink: 0, // the dark edge after a step of the turn
  edgeNow: 0,
  ground: null, // the ground mesh drawn coarse (js/xr/ground.js), and the one that was tried
  groundOf: null,
  grips: [],
  rays: [],
  error: '',
};
export const VRSTATE = S;

// Once, from js/boot.js when the browser has navigator.xr. Adds the button when a headset can show it.
export async function initVR() {
  if (S.inited || !navigator.xr) return;
  S.inited = true;
  let ok = false;
  try {
    ok = await navigator.xr.isSessionSupported('immersive-vr');
  } catch {
    ok = false;
  }
  if (!ok) return;
  S.supported = true;
  ctx.vr = API;
  Gamepad.sources.push((H) => S.hands.fill(H));
  onFrame('vr', (dt) => step(dt), ORDER.camera); // after the body and the game's camera, before the world looks at the camera
  addButton();
}

function addButton() {
  const top = document.getElementById('ptop');
  if (!top || document.getElementById('pVR')) return;
  const b = document.createElement('button');
  b.id = 'pVR';
  b.title = 'Go in with your headset';
  b.setAttribute('aria-label', 'Enter VR');
  b.innerHTML = '<span>VR</span>';
  b.onclick = () => (S.on ? exit() : enter());
  top.querySelector('#pMode')?.after(b) || top.append(b);
}

// ---------------------------------------------------------------- in and out
export async function enter() {
  const r = ctx.renderer,
    m = ctx.mover;
  if (S.on || S.starting || !S.supported || !m) return false;
  S.starting = true;
  S.error = '';
  let session = null;
  try {
    // first of all: a headset's browser only opens a session from the click itself
    session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
    r.xr.enabled = true;
    r.xr.setReferenceSpaceType('local-floor');
    r.xr.setFramebufferScaleFactor(VR.framebufferScale);
    if (!S.listening) {
      S.listening = true;
      r.xr.addEventListener('sessionend', () => end());
    }
    if (!S.room) build(r); // the controllers before the session: their "connected" says which hand is which
    loopOnXR(r); // before the session starts: three.js then stops the window's frames itself, and only the headset's drive it
    await r.xr.setSession(session);
    r.xr.setFoveation(VR.foveation);
    begin(session);
    return true;
  } catch (e) {
    S.error = String(e?.message || e);
    console.warn('VR did not start: ' + S.error);
    m.say?.('VR did not start: ' + S.error, 5000);
    r.xr.enabled = false;
    loopOnXR(null);
    session?.end?.().catch?.(() => {});
    return false;
  } finally {
    S.starting = false;
  }
}

export function exit() {
  if (S.session) S.session.end().catch(() => end());
}

function begin(session) {
  const r = ctx.renderer,
    m = ctx.mover,
    cam = ctx.camera;
  S.session = session;
  S.on = S.hands.on = true;
  S.keep = { far: cam.far, near: cam.near, cam: m.cam, render: r.render, auto: r.xr.cameraAutoUpdate };
  closeOptions(); // a pause sheet cannot be seen in there: the game runs
  S.keep.wild = WILDLIFE.value; // Lots of wildlife is Some in a headset, unless he chooses on the panel
  if (WILDLIFE.value === 'lots') WILDLIFE.set('some');
  m.ui.pick?.(false);
  quality.vr = true; // fewer trees, plants and lights: js/render/quality.js VR
  cam.far = VR.viewFar;
  cam.near = 0.05; // a cat's nose, and the panel on the hand
  cam.updateProjectionMatrix();
  if (m.cam !== 'first') m.setCam('first');
  m.rig.forward = () => new THREE.Vector3(Math.sin(m.look.yaw), 0, Math.cos(m.look.yaw)); // the head's yaw, in every way to move
  // three.js draws the eyes; the room is put on them here (placeEyes), and the eyes see every layer ctx.camera sees
  r.xr.cameraAutoUpdate = false;
  const plain = S.keep.render;
  r.render = function (scene, camera) {
    if (!S.on || !r.xr.isPresenting) return plain.call(r, scene, camera);
    if (camera !== ctx.camera) {
      // a picture of its own (a bake, a sky colour): not through the headset's eyes
      r.xr.enabled = false;
      try {
        return plain.call(r, scene, camera);
      } finally {
        r.xr.enabled = true;
      }
    }
    placeEyes();
    const t = r.getRenderTarget();
    if (t?.isXRRenderTarget) S.target = t;
    else if (t === null && S.target) r.setRenderTarget(S.target); // js/ui/overlay.js draws over "the canvas": here the headset's picture
    r.xr.updateCamera(camera);
    const X = r.xr.getCamera(),
      mask = camera.layers.mask; // three.js would give layers 1 and 2 to one eye each; the app's overlay uses them (js/ui/overlay.js LAYER)
    X.layers.mask = mask;
    for (const c of X.cameras) c.layers.mask = mask;
    plain.call(r, scene, camera);
    if (t === null) r.setRenderTarget(null);
  };
  // the room (the hands hang in it), the panel, the dark edge
  ctx.scene.add(S.room, S.menu.group, S.edge.mesh);
  S.rig.calibrated = false;
  S.fresh = true;
  S.page = 'main';
  S.menu.hidden = false;
  showPage();
  document.body.classList.add('vr');
  document.getElementById('pVR')?.classList.add('on');
}

// the session is over (Exit, the headset's own button, taken off): everything back as it was
function end() {
  if (!S.on) return;
  const r = ctx.renderer,
    m = ctx.mover,
    cam = ctx.camera,
    K = S.keep;
  S.on = S.hands.on = false;
  S.session = null;
  S.target = S.frame = null;
  S.views.length = 0;
  loopOnXR(null);
  r.render = K.render;
  r.xr.cameraAutoUpdate = K.auto;
  r.xr.enabled = false;
  ctx.scene.remove(S.room, S.menu.group, S.edge.mesh);
  fine(S.ground);
  S.ground = S.groundOf = null;
  delete m.rig.forward; // the CameraRig's own again
  cam.far = K.far;
  cam.near = K.near;
  cam.quaternion.identity();
  cam.updateProjectionMatrix();
  quality.vr = false;
  if (K.wild === 'lots' && WILDLIFE.value === 'some' && !K.wildChosen) WILDLIFE.set('lots');
  if (K.cam !== 'first') m.setCam(K.cam);
  else m.applyCam(true);
  document.body.classList.remove('vr');
  document.getElementById('pVR')?.classList.remove('on');
  dispatchEvent(new Event('resize')); // the canvas back to the window
}

// ---------------------------------------------------------------- the hands and the panel
function build(r) {
  S.room = new THREE.Group();
  S.room.name = 'vr room';
  const skin = new THREE.MeshBasicMaterial({ color: 0x3a342c, fog: false }),
    tip = new THREE.MeshBasicMaterial({ color: 0xf2b84b, fog: false }),
    body = new THREE.BoxGeometry(0.032, 0.036, 0.1),
    knob = new THREE.SphereGeometry(0.012, 10, 8);
  for (let i = 0; i < 2; i++) {
    const g = r.xr.getControllerGrip(i),
      ray = r.xr.getController(i),
      shape = new THREE.Mesh(body, skin),
      t = new THREE.Mesh(knob, tip);
    shape.position.z = 0.02;
    t.position.set(0, 0.018, -0.02);
    g.add(shape, t);
    for (const o of [g, ray])
      o.addEventListener('connected', (e) => {
        o.userData.hand = e.data?.handedness || '';
      });
    S.room.add(g, ray);
    S.grips.push(g);
    S.rays.push(ray);
  }
  S.menu = new WristMenu();
  S.edge = makeVignette();
}
// the controller of a hand: by what it said when it came, else by the order of the session's input sources (three.js gives
// them the controllers in that order)
const handOf = (list, hand) =>
  list.find((o, i) => (o.userData.hand || S.session?.inputSources?.[i]?.handedness) === hand && o.visible) || null;

function showPage() {
  const m = ctx.mover,
    M = S.menu,
    back = { text: '‹ Back', act: () => go('main') },
    go = (p) => {
      S.page = p;
      showPage();
    };
  if (S.page === 'modes')
    return M.show(
      'How you move',
      [
        ...BODIES.map(([text, mode, animal]) => ({
          text: (bodyNow() === text ? '● ' : '') + text,
          act: () => {
            setBody(m, mode, animal);
            go('main');
          },
        })),
        back,
      ].slice(-7),
    );
  if (S.page === 'warp') {
    const spots = getSpawnSpots().slice(0, 6);
    return M.show('Warp', [
      ...spots.map((s) => ({
        text: s.label,
        act: () => {
          if (warpTo(s)) S.fresh = true;
          go('main');
        },
      })),
      back,
    ]);
  }
  const rows = [
    { text: 'Leave VR', act: () => exit() },
    { text: `Move as: ${bodyNow()} ›`, act: () => go('modes') },
  ];
  if (getSpawnSpots().length) rows.push({ text: 'Warp ›', act: () => go('warp') });
  rows.push(
    {
      text: `Turn: ${turnWords()}`,
      act: () => {
        nextTurn();
        showPage();
      },
    },
    {
      text: `Dark edge when moving: ${COMFORT.vignette ? 'on' : 'off'}`,
      act: () => {
        COMFORT.vignette = !COMFORT.vignette;
        COMFORT.save();
        showPage();
      },
    },
    {
      text: `Wildlife: ${AMOUNTS[WILDLIFE.value] || WILDLIFE.value}`,
      act: () => {
        const k = Object.keys(AMOUNTS);
        WILDLIFE.set(k[(k.indexOf(WILDLIFE.value) + 1) % k.length]); // Off → Some → Lots → Off (js/world/wildlife.js)
        S.keep.wildChosen = true;
        showPage();
      },
    },
    {
      text: `My body: ${COMFORT.body ? 'shown' : 'hidden'}`,
      act: () => {
        COMFORT.body = !COMFORT.body;
        COMFORT.save();
        if (COMFORT.body) ctx.mover.applyCam(); // the game shows it again as first person does
        showPage();
      },
    },
    {
      text: 'Recenter',
      act: () => {
        S.rig.calibrated = false;
        S.fresh = true;
      },
    },
  );
  M.show('Nature Studio VR', rows);
}
function bodyNow() {
  if (MODE.value === 'horse') return 'Horse';
  const a = ANIMAL.want && BODIES.find((b) => b[2] === ANIMAL.want);
  return a ? a[0] : ANIMAL.want ? 'an animal' : MODE.value === 'run' ? 'Person' : MODE.value;
}
function setBody(m, mode, animal) {
  if (MODE.value !== mode) MODE.set(mode);
  if (mode === 'run') wantAnimal(m, animal);
  S.fresh = true;
}

// ---------------------------------------------------------------- every frame
const _v = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _up = new THREE.Vector3(0, 1, 0),
  _dir = new THREE.Vector3(),
  _from = new THREE.Vector3(),
  R = {};

function step(dt) {
  if (!S.on) return;
  const r = ctx.renderer,
    m = ctx.mover,
    f = r.xr.getFrame(),
    space = r.xr.getReferenceSpace(),
    pose = f && space ? f.getViewerPose(space) : null;
  S.headOk = !!pose;
  S.count.steps++;
  if (f && f === S.frame) S.count.sameFrame++;
  S.frame = f;
  if (ctx.terrainMesh !== S.groundOf) {
    fine(S.ground); // another place
    S.groundOf = ctx.terrainMesh;
    S.ground = coarse(S.groundOf) ? S.groundOf : null;
  }
  if (!pose) return;
  // the eyes as the headset gives them, kept apart from three.js's eye cameras: placeEyes sets those from these every time
  const vs = pose.views;
  S.views.length = vs.length;
  for (let i = 0; i < vs.length; i++) (S.views[i] ||= new THREE.Matrix4()).fromArray(vs[i].transform.matrix);
  const p = pose.transform.position,
    o = pose.transform.orientation,
    rig = S.rig,
    H = S.hands;
  S.local = XRRig.yawOf(o);
  H.read(S.session);
  if (!rig.calibrated) {
    rig.calibrate(p);
    if (m.body) rig.face(m.body.yaw, S.local.yaw);
  }
  // the right stick: turn, and the buttons that are taps
  const e = H.edges(),
    turn0 = rig.turn;
  if (COMFORT.turn === 'smooth') {
    const x = Math.abs(e.turnX) > 0.2 ? e.turnX : 0;
    if (x) rig.smooth(x, dt);
  } else if (e.turn) {
    rig.snap(e.turn, COMFORT.snapDeg);
    S.blink = 1;
  }
  const animal = ANIMAL.state === 'on',
    key = (n) => (animal ? animalAct(m, n) : trickKey(String(n)));
  if (e.x) key(1);
  if (e.y) key(2);
  if (e.l3) key(3);
  if (e.r3) key(4);
  if (e.up && !animal) trickKey('g');
  if (e.down && !animal) trickKey('x');
  // where the head goes
  eyeTarget(m, dt);
  rig.place(S.eye, p, R);
  S.room.position.set(R.x, R.y, R.z);
  S.room.rotation.set(0, R.turn, 0);
  S.room.updateMatrixWorld(true);
  XRRig.toWorld(p, R, S.head);
  _q.setFromAxisAngle(_up, R.turn);
  S.headQ.set(o.x, o.y, o.z, o.w).premultiply(_q);
  m.look.yaw = S.local.yaw + rig.turn;
  m.look.pitch = S.local.pitch;
  if (!COMFORT.body && m.animator?.fig) m.animator.fig.group.visible = false; // the game's first person shows it; js/xr/comfort.js
  ctx.camera.position.copy(S.head); // for the rest of this frame's work; the eyes themselves are placed in placeEyes
  ctx.camera.quaternion.copy(S.headQ);
  ctx.camera.updateMatrixWorld(true);
  // the panel over the left hand, the ray of the right
  const left = handOf(S.grips, 'left'),
    right = handOf(S.rays, 'right'),
    M = S.menu;
  M.place(left ? left.getWorldPosition(_v) : null, S.head);
  let row = -1;
  if (right) {
    right.getWorldQuaternion(_q);
    row = M.aim(right.getWorldPosition(_from), _dir.set(0, 0, -1).applyQuaternion(_q));
  } else M.aim(null);
  H.pointing = row >= 0;
  if (e.rt && row >= 0) {
    H.menu = true;
    M.pick();
  }
  if (!H.rtHeld) H.menu = false;
  // the dark edge
  const b = m.body,
    rate = dt > 0 && !e.turn ? Math.abs(wrap(rig.turn - turn0)) / dt : 0, // a smooth turn; a step blinks instead
    want = COMFORT.vignette
      ? Math.max(
          vignetteOf({
            turnRate: rate,
            speed: b ? Math.hypot(b.vel.x, b.vel.z) : 0,
            fall: b ? -b.vel.y : 0,
          }),
          S.blink * 0.85,
        )
      : 0;
  S.blink = Math.max(0, S.blink - dt / 0.18);
  S.edgeNow += (want - S.edgeNow) * (1 - Math.exp(-dt / 0.12));
  S.edge.set(S.edgeNow);
}

// the body's eyes, with the bob of its steps smoothed away
function eyeTarget(m, dt) {
  const b = m.body;
  if (!b) {
    if (S.fresh) S.eye.copy(ctx.camera.position);
    return S.eye;
  }
  const v = m.view.at(b, m.clock.alpha);
  let e = m.posed && m.animator?.anchor ? m.animator.anchor('eyes') : null;
  if (!e || !Number.isFinite(e.y)) e = _v.copy(v.pos).add({ x: 0, y: 1.65, z: 0 });
  const dx = e.x - v.pos.x,
    dy = e.y - v.pos.y,
    dz = e.z - v.pos.z,
    k = S.fresh ? 1 : 1 - Math.exp(-dt / EYE_SMOOTH);
  S.off.x += (dx - S.off.x) * k;
  S.off.y += (dy - S.off.y) * k;
  S.off.z += (dz - S.off.z) * k;
  if (S.fresh) {
    S.fresh = false;
    if (S.rig.calibrated) S.rig.face(b.yaw, S.local.yaw); // a warp or a new body: look where it looks
  }
  return S.eye.copy(v.pos).add(S.off);
}

// right before a picture of the headset is drawn: the room onto the eye cameras three.js made from the headset. Set from this
// frame's own eyes (S.views) every time, never multiplied onto what the cameras hold: on the Quest 2 (2026-12-19, its browser
// draws through a WebXR projection layer) a once-per-frame multiply onto three.js's cameras left the eyes at the room's own
// origin, under the ground, while the stand-in headset was fine.
function placeEyes() {
  const X = ctx.renderer.xr.getCamera(),
    C = X.cameras,
    V = S.views;
  if (!S.headOk || !V.length || !C.length) {
    S.count.unplaced++;
    return;
  }
  const M = S.room.matrixWorld;
  for (let i = 0; i < C.length; i++) {
    const c = C[i];
    c.matrix.multiplyMatrices(M, V[Math.min(i, V.length - 1)]);
    c.matrix.decompose(c.position, c.quaternion, c.scale);
  }
  X.matrix.copy(C[0].matrix); // as three.js does: the camera of both eyes stands where the first one does
  X.matrix.decompose(X.position, X.quaternion, X.scale);
  S.count.placed++;
}

// ---------------------------------------------------------------- for the console and the tests (ctx.vr)
const API = {
  get supported() {
    return S.supported;
  },
  get on() {
    return S.on;
  },
  enter,
  exit,
  state: S,
  comfort: COMFORT,
  // the head and the eyes in the world, and the yaw the body is steered by
  where() {
    const r = (v) => Math.round(v * 1000) / 1000;
    return {
      head: [r(S.head.x), r(S.head.y), r(S.head.z)],
      eye: [r(S.eye.x), r(S.eye.y), r(S.eye.z)],
      yaw: r(ctx.mover.look.yaw),
      turn: r(S.rig.turn),
      edge: r(S.edgeNow),
    };
  },
  // a row of the panel in the world (the tests point the stand-in's right controller at it)
  rowPoint: (i) => S.menu?.rowPoint(i).toArray(),
  roomPoint: (i) => S.room && S.menu && S.room.worldToLocal(S.menu.rowPoint(i)).toArray(), // the same in the room's own space
  rows: () => S.menu?.rows.map((x) => x.text) || [],
};
