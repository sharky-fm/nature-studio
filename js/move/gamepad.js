// A gamepad (standard mapping) as a part of the Pad (js/move/input.js): asked once per tick, no events, no DOM.
//   left stick   move: how far says how fast (walk, jog, run, sprint)      right stick  look around
//   A jump       B crouch, slide, roll      X grab, climb, let go          RT or LB  run (in spider mode RT swings)       Y or LT  pump on the rope
const DEAD = 0.14,
  FULL = 0.95;
const B = { jump: 0, crouch: 1, action: 2, pump: 3, run: 4, pump2: 6, run2: 7 };

export class Gamepad {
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
    const P = this.pressed;
    P.jump = P.jumpEnd = P.action = P.crouch = false;
    let g = null;
    for (const p of this.list() || [])
      if (p && p.connected !== false && p.axes?.length >= 2) {
        g = p;
        break;
      }
    if (!g) {
      if (this.on) {
        this.x = this.y = this.lx = this.ly = 0;
        this.run = this.crouch = this.pump = this.web = this.on = false;
        this.was = {};
      }
      return this;
    }
    this.on = true;
    const down = (i) => {
      const b = g.buttons[i];
      return !!b && (b.pressed || b.value > 0.4);
    };
    Gamepad.round(g.axes[0], -g.axes[1], OUT);
    this.x = OUT[0];
    this.y = OUT[1];
    Gamepad.round(g.axes[2] || 0, g.axes[3] || 0, OUT);
    this.lx = OUT[0];
    this.ly = OUT[1];
    const j = down(B.jump),
      a = down(B.action),
      c = down(B.crouch),
      W = this.was;
    P.jump = j && !W.j;
    P.jumpEnd = !j && !!W.j;
    P.action = a && !W.a;
    P.crouch = c && !W.c;
    W.j = j;
    W.a = a;
    W.c = c;
    this.crouch = c;
    this.web = down(B.run2);
    this.run = down(B.run) || this.web;
    this.pump = down(B.pump) || down(B.pump2);
    return this;
  }
}
const OUT = [0, 0];
