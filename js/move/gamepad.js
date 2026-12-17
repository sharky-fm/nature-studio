// A gamepad (standard mapping) as a part of the Pad (js/move/input.js): asked once per tick, no events, no DOM.
//   left stick   move: how far says how fast (walk, jog, run, sprint)      right stick  look around
//   A jump       B crouch, slide, roll      X grab, climb, let go          RT or LB  run (in spider mode RT swings)       Y or LT  pump on the rope
// Which button is which stands in the one table of js/move/devices/map.js (XBOX); the other buttons (tricks, the menu, pause) are
// read by js/move/devices/devices-page.js.
// Other devices add to the same intent: Gamepad.sources (a joystick that was learned, MIDI pads) each fill a Held each tick, and
// Gamepad.skip(p) leaves out a gamepad that such a source reads itself (one that is not "standard").
import { CLASSIC } from '../ui/flags.js';

const DEAD = 0.14,
  FULL = 0.95;
// ?classic=1 keeps the buttons it always had and does not load the table
const B = CLASSIC.value
  ? { jump: [0], crouch: [1], grab: [2], run: [4, 7], pump: [3, 6] }
  : (await import('./devices/map.js')).xboxIntent();
const WEB = 7; // RT: in spider mode the swing

export class Gamepad {
  // what a source fills: axes -1..1 (added up), holds, and taps that came and went between two ticks
  static sources = [];
  static skip = () => false;
  constructor(list = () => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [])) {
    this.list = list;
    this.was = {};
    this.x = this.y = this.lx = this.ly = 0;
    this.run = this.crouch = this.pump = this.web = false;
    this.on = false;
    this.pressed = { jump: false, jumpEnd: false, action: false, crouch: false };
  }
  // a round dead zone, and full a little before the rim: [x, y] → in this.out
  static round(x, y, out) {
    const l = Math.hypot(x, y),
      k = l < DEAD ? 0 : Math.min(1, (l - DEAD) / (FULL - DEAD)) / l;
    out[0] = x * k;
    out[1] = y * k;
    return out;
  }
  poll() {
    const P = this.pressed,
      H = HELD;
    P.jump = P.jumpEnd = P.action = P.crouch = false;
    H.x = H.y = H.lx = H.ly = 0;
    H.jump = H.grab = H.crouch = H.run = H.pump = H.web = H.any = false;
    H.tap.jump = H.tap.jumpEnd = H.tap.grab = H.tap.crouch = false;
    let g = null;
    for (const p of this.list() || [])
      if (p && p.connected !== false && p.axes?.length >= 2 && !Gamepad.skip(p)) {
        g = p;
        break;
      }
    if (g) {
      H.any = true;
      const down = (i) => {
          const b = g.buttons[i];
          return !!b && (b.pressed || b.value > 0.4);
        },
        some = (L) => L.some(down);
      Gamepad.round(g.axes[0], -g.axes[1], OUT);
      H.x = OUT[0];
      H.y = OUT[1];
      Gamepad.round(g.axes[2] || 0, g.axes[3] || 0, OUT);
      H.lx = OUT[0];
      H.ly = OUT[1];
      H.jump = some(B.jump);
      H.grab = some(B.grab);
      H.crouch = some(B.crouch);
      H.web = down(WEB);
      H.run = some(B.run);
      H.pump = some(B.pump);
    }
    for (const s of Gamepad.sources) s(H);
    if (!H.any) {
      if (this.on) {
        this.x = this.y = this.lx = this.ly = 0;
        this.run = this.crouch = this.pump = this.web = this.on = false;
        this.was = {};
      }
      return this;
    }
    this.on = true;
    const cl = (v) => Math.max(-1, Math.min(1, v));
    this.x = cl(H.x);
    this.y = cl(H.y);
    this.lx = cl(H.lx);
    this.ly = cl(H.ly);
    const j = H.jump,
      a = H.grab,
      c = H.crouch,
      W = this.was;
    P.jump = (j && !W.j) || H.tap.jump;
    P.jumpEnd = (!j && !!W.j) || H.tap.jumpEnd;
    P.action = (a && !W.a) || H.tap.grab;
    P.crouch = (c && !W.c) || H.tap.crouch;
    W.j = j;
    W.a = a;
    W.c = c;
    this.crouch = c;
    this.web = H.web;
    this.run = H.run || this.web;
    this.pump = H.pump;
    return this;
  }
}
const OUT = [0, 0],
  HELD = { tap: {} };
