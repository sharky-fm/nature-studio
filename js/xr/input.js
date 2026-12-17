// The two controllers of a headset (Meta Quest Touch, the "xr-standard" mapping of WebXR) as the player's hands.
// What moves the body goes into the same intent as a gamepad (js/move/gamepad.js, Gamepad.sources: read once per tick), so
// every way to move that reads a gamepad reads these too. The rest is read once per frame by js/xr/vr.js (edges()).
//
//   left stick   move (W A S D): a small push walks, all the way runs    right stick  left, right: turn (a step, or smooth)
//   left trigger run (Shift)                                             right trigger  grab, climb, let go (E); on the wrist panel: choose
//   left grip    pump on a rope (Q)                                      right grip   swing (spider, gibbon)
//   X  trick 1, an animal's own move 1 (key 1)                           A  jump (Space): tap or hold
//   Y  trick 2 (key 2)                                                   B  crouch, slide, roll, dive (C)
//   left stick press   trick 3 (key 3)                                   right stick press  trick 4 (key 4)
//   right stick up     skydive; under a parachute: let go (G)            right stick down   wingsuit (X key)
// xr-standard: buttons 0 trigger, 1 grip, 3 stick press, 4 A or X, 5 B or Y; axes 2 and 3 the stick (up is negative).
import { Gamepad } from '../move/gamepad.js';

const TRIGGER = 0,
  GRIP = 1,
  STICK = 3,
  LOWER = 4, // A (right), X (left)
  UPPER = 5, // B (right), Y (left)
  FLICK = 0.7, // a stick past this is a flick (a turn, a skydive) ...
  REST = 0.35; // ... and has to come back under this before the next one
const down = (s, i) => {
  const b = s?.gamepad?.buttons?.[i];
  return !!b && (b.pressed || b.value > 0.5);
};
const axis = (s, i) => s?.gamepad?.axes?.[i] || 0;
const OUT = [0, 0];

export class XRHands {
  constructor() {
    this.left = null; // the XRInputSource of each hand, or null
    this.right = null;
    this.on = false; // a session is running
    this.menu = false; // the right trigger went down on the wrist panel: it is the panel's until let go
    this.pointing = false; // the right controller points at the panel (js/xr/vr.js sets it every frame)
    this.was = {};
    this.flick = { x: 0, y: 0 }; // the right stick's last flick, until it rests
  }
  // the hands from the session's input sources (they come and go: a controller put down, batteries)
  read(session) {
    this.left = this.right = null;
    for (const s of session?.inputSources || [])
      if (s.gamepad && (s.handedness === 'left' || s.handedness === 'right')) this[s.handedness] = s;
  }
  // into the intent, once per tick (Gamepad.sources)
  fill(H) {
    if (!this.on || !(this.left || this.right)) return;
    const L = this.left,
      R = this.right;
    H.any = true;
    Gamepad.round(axis(L, 2), -axis(L, 3), OUT);
    H.x += OUT[0];
    H.y += OUT[1];
    H.jump ||= down(R, LOWER);
    H.crouch ||= down(R, UPPER);
    H.run ||= down(L, TRIGGER);
    H.grab ||= down(R, TRIGGER) && !this.menu && !this.pointing; // pointed at the panel, the trigger is the panel's
    H.web ||= down(R, GRIP);
    H.pump ||= down(L, GRIP);
  }
  // once per frame: what was pressed since the last frame, and the right stick across (-1..1) for a smooth turn
  edges() {
    const L = this.left,
      R = this.right,
      now = {
        x: down(L, LOWER),
        y: down(L, UPPER),
        l3: down(L, STICK),
        r3: down(R, STICK),
        rt: down(R, TRIGGER),
      },
      W = this.was,
      e = { turnX: axis(R, 2), turn: 0, up: false, down: false };
    for (const k in now) e[k] = now[k] && !W[k];
    e.rtUp = !now.rt && !!W.rt;
    this.was = now;
    const rx = axis(R, 2),
      ry = -axis(R, 3),
      F = this.flick;
    if (Math.abs(rx) < REST) F.x = 0;
    else if (!F.x && Math.abs(rx) > FLICK && Math.abs(rx) > Math.abs(ry)) e.turn = F.x = Math.sign(rx);
    if (Math.abs(ry) < REST) F.y = 0;
    else if (!F.y && Math.abs(ry) > FLICK && Math.abs(ry) > Math.abs(rx)) {
      F.y = Math.sign(ry);
      e.up = F.y > 0;
      e.down = F.y < 0;
    }
    return e;
  }
  // the right trigger held (for the panel)
  get rtHeld() {
    return down(this.right, TRIGGER);
  }
}
