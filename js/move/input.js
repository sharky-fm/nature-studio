// The player's hands: stick, buttons and keys in, one intent per tick out (the only thing the rules see of them).
// Pad has no DOM; bindControls hangs it on the page's elements.
import * as THREE from 'three';
import { clamp } from './common.js';
import { Gamepad } from './gamepad.js';

const JOG = 0.6,
  TWICE = 0.3; // W twice within TWICE s and held: a jog, the share of a full run that the profiles call 3 m/s

export class Pad {
  // forward(): the horizontal direction "up on the stick" means, a unit vector (js/move/camera.js)
  // today: the old reading of the stick (classic, and the legacy profile): no gamepad, no jog, no let-go of the jump button
  constructor(forward, { today = true, gamepad = null } = {}) {
    this.aim = null; // () → { view, tilt }: where the middle of the picture is, from his head (js/move/climb-cam.js); asked when Swing is held
    this.spider = false; // spider mode: the swing button is there (js/move/web.js)
    this.forward = forward;
    this.today = today;
    this.gamepad = gamepad || new Gamepad();
    this.jog = false;
    this.upAt = -9;
    this.input = { x: 0, y: 0, run: false, pump: false, crouch: false, web: false };
    this.keys = new Set();
    this.stick = { x: 0, y: 0 }; // held
    this.pressed = {
      jump: false,
      action: false,
      crouch: false,
      jumpEnd: false,
      trick: 0,
      skydive: false,
      suit: false,
      wind: 0,
    }; // tapped since the last tick; jumpEnd: the jump button was let go
  }
  wish() {
    // → a horizontal wish vector in world space (camera-relative): { v, mag, x, y, run }
    const kx =
      (this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0) -
      (this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0);
    const ky =
      (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) -
      (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0);
    const g = this.gamepad,
      pad = !this.today && g.on && (g.x || g.y);
    let x = this.input.x + this.stick.x + kx,
      y = this.input.y + this.stick.y + ky;
    if (pad) {
      x += g.x;
      y += g.y;
    }
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    const fwd = this.forward();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const v = fwd.multiplyScalar(y).addScaledVector(right, x);
    if (this.today) {
      const run = !!(this.input.run || this.keys.has('shift') || Math.hypot(this.stick.x, this.stick.y) > 0.92);
      return { v, mag: Math.min(1, Math.hypot(x, y)), x, y, run };
    }
    const keyRun = !!(this.input.run || this.keys.has('shift')),
      analog = !kx && !ky && !this.input.x && !this.input.y && !!(pad || this.stick.x || this.stick.y),
      jog = this.jog && !analog && !keyRun && (kx || ky);
    if (jog) {
      v.multiplyScalar(JOG);
      x *= JOG;
      y *= JOG;
    }
    return { v, mag: Math.min(1, Math.hypot(x, y)), x, y, run: keyRun || !!jog || (g.on && g.run), analog };
  }
  // The intent of one tick of the rules (its fields: js/move/rules.js). Uses up the taps.
  // look: the yaw of the view in first person, else null
  sample(look = null) {
    if (!this.today) this.gamepad.poll();
    const w = this.wish(),
      P = this.pressed;
    w.look = look;
    w.jump = P.jump;
    w.action = P.action;
    w.crouchTap = P.crouch;
    w.trick = P.trick || 0;
    w.skydive = !!P.skydive;
    w.suit = !!P.suit; // X: the wingsuit (js/move/wingsuit.js)
    w.wind = P.wind || 0; // the wind tunnel, a step weaker or stronger
    w.crouch = !!(this.input.crouch || this.keys.has('c'));
    w.pump = this.input.pump || this.keys.has(' ') || this.keys.has('q');
    w.blade = !!this.blade; // rollerblades are on (js/move/blade-mode.js)
    if (this.dance) w.dance = this.dance; // the last press in breakdance mode (js/move/break-mode.js)
    w.web = this.spider && !!(this.input.web || this.keys.has('f'));
    if (!this.today) {
      const g = this.gamepad,
        Q = g.pressed;
      w.jumpEnd = P.jumpEnd || Q.jumpEnd;
      if (g.on) {
        w.jump ||= Q.jump;
        w.action ||= Q.action;
        w.crouchTap ||= Q.crouch;
        w.crouch ||= g.crouch;
        w.pump ||= g.pump;
        w.web ||= this.spider && g.web;
      }
    }
    w.spider = this.spider;
    const a = w.web && !this.webWas && this.aim?.();
    w.view = a ? a.view : null;
    w.tilt = a ? a.tilt : null;
    this.webWas = w.web;
    if (this.eye) {
      w.eye = this.eye(); // squirrel mode reads the stick against the whole picture (js/move/squirrel.js)
      w.dash = this.keys.has('shift');
    }
    P.jump = P.action = P.crouch = P.jumpEnd = P.skydive = P.suit = false;
    P.trick = P.wind = 0;
    return w;
  }
  // W (or the up arrow) goes down at time t (s, the rules' clock: the same keys give the same run); twice quickly = jog for as long as it is held
  forwardKey(t) {
    this.jog = t >= this.upAt && t - this.upAt < TWICE;
    this.upAt = t;
  }
}

// m = the Mover, d = the element js/move/hud.js made for the stick and the buttons
export function bindControls(m, d) {
  const pad = m.pad,
    stick = d.querySelector('#mstick'),
    knob = d.querySelector('#mknob');
  let sid = null,
    c0 = null;
  const setStick = (e) => {
    const R = 46,
      dx = clamp(e.clientX - c0.x, -R, R),
      dy = clamp(e.clientY - c0.y, -R, R),
      l = Math.hypot(dx, dy),
      k = l > R ? R / l : 1;
    pad.stick.x = (dx * k) / R;
    pad.stick.y = (-dy * k) / R;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  };
  stick.addEventListener('pointerdown', (e) => {
    sid = e.pointerId;
    stick.setPointerCapture(sid);
    const r = stick.getBoundingClientRect();
    c0 = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    setStick(e);
    e.preventDefault();
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === sid) setStick(e);
  });
  const end = (e) => {
    if (e.pointerId !== sid) return;
    sid = null;
    pad.stick.x = pad.stick.y = 0;
    knob.style.transform = '';
  };
  stick.addEventListener('pointerup', end);
  stick.addEventListener('pointercancel', end);
  const hold = (el, on, off) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      on();
    });
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
  };
  const courseOrDemo = () => {
    if (m.coursePts()) m.startCourse();
    else m.api.demo?.();
  };
  hold(
    d.querySelector('#mJump'),
    () => (pad.pressed.jump = true),
    () => (pad.pressed.jumpEnd = true),
  );
  hold(
    d.querySelector('#mAct'),
    () => {
      if (!m.body) {
        m.placing = true;
        m.say('📍 Tap the ground or an item');
      } else pad.pressed.action = true;
    },
    () => {},
  );
  hold(
    d.querySelector('#mPump'),
    () => (pad.input.pump = true),
    () => (pad.input.pump = false),
  );
  if (d.querySelector('#mWeb'))
    hold(
      d.querySelector('#mWeb'),
      () => (pad.input.web = true),
      () => (pad.input.web = false),
    );
  hold(
    d.querySelector('#mCrouch'),
    () => {
      pad.input.crouch = true;
      pad.pressed.crouch = true;
    },
    () => (pad.input.crouch = false),
  );
  d.querySelector('#mRun').onclick = courseOrDemo;
  addEventListener('keydown', (e) => {
    if (!m.on || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' ', 'q'].includes(k)) {
      if (!m.body) {
        // a movement key drops the character right at the camera target so you can move immediately
        const t = m.api.controls.target;
        m.dropAt(new THREE.Vector3(t.x, m.terrainY(t.x, t.z) + 0.3, t.z));
        m.api.onPanel();
      }
      if (k === ' ' && !e.repeat && m.body?.state !== 'swing') pad.pressed.jump = true;
      if ((k === 'w' || k === 'arrowup') && !e.repeat) pad.forwardKey(m.simT);
      pad.keys.add(k);
      e.preventDefault();
    } else if (k === 'e' && !e.repeat) {
      pad.pressed.action = true;
      e.preventDefault();
    } else if (k === 'f' && pad.spider) {
      pad.keys.add('f');
      e.preventDefault();
    } else if (k === 'c') {
      if (!e.repeat) pad.pressed.crouch = true;
      pad.keys.add('c');
      e.preventDefault();
    } else if (k === 'r' && !e.repeat) m.rules.squirrel ? m.rules.squirrel.again?.() : courseOrDemo();
    else if (k === 'v' && !e.repeat) m.setCam(m.cam === 'first' ? 'follow' : 'first');
  });
  addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (k === ' ' && pad.keys.has(k)) pad.pressed.jumpEnd = true;
    pad.keys.delete(k);
  });
  addEventListener('blur', () => pad.keys.clear());
  // first-person look: drag on the canvas
  const cv = m.api.renderer.domElement;
  let lp = null;
  cv.addEventListener('pointerdown', (e) => {
    if (m.on && m.cam === 'first') lp = { x: e.clientX, y: e.clientY };
  });
  cv.addEventListener('pointermove', (e) => {
    if (!lp) return;
    m.look.yaw -= (e.clientX - lp.x) * 0.006;
    m.look.pitch = clamp(m.look.pitch - (e.clientY - lp.y) * 0.005, -1.3, 1.3);
    lp = { x: e.clientX, y: e.clientY };
  });
  addEventListener('pointerup', () => (lp = null));
}
