// Where the headset's view goes, as plain numbers (no three.js, no DOM: tests/vr.test.mjs runs it in node).
//
// The headset tells where the head is in the room (the "local-floor" space: y up from the floor, metres). The rig is one turn
// about the vertical and one place in the world, and puts that room onto the game: the head lands on the eyes of the body he
// plays, at real size. Only a turn about the vertical, never a tilt: in a fall, a skydive or a wingsuit the horizon stays level.
//   rig.calibrate(head)        the first frame (and Recenter): how tall he stands, and where in the room he is
//   rig.place(eye, head)       → { x, y, z, turn }: the rig for this frame, so that his head is at `eye` in the world
//   rig.yawOf(q)               → the game's yaw (forward = sin yaw, cos yaw) and pitch of the head
//   rig.snap(dir) / rig.smooth(x, dt)   the right stick: a step of `snapDeg` or a turn at `smoothDegS`
// Leaning moves the view up to LEAN m; a step beyond that takes the room with him (the view stays on the body).
export const LEAN = 0.25;
export const SNAP_DEG = 30,
  SMOOTH_DEG_S = 90;

export class XRRig {
  constructor() {
    this.turn = 0; // rad, in the game's yaw: the room turned this much
    this.standH = 1.6; // m: his head over the floor when he stands, at the last calibrate()
    this.cx = 0; // the middle of where he stands in the room
    this.cz = 0;
    this.calibrated = false;
  }
  calibrate(head) {
    this.standH = Math.min(2.1, Math.max(0.9, head.y)); // sitting or tall, the view starts at the body's eyes
    this.cx = head.x;
    this.cz = head.z;
    this.calibrated = true;
  }
  // q = the head's orientation {x, y, z, w} in the room → { yaw, pitch } in the room; add this.turn for the world
  static yawOf(q) {
    // forward = q * (0, 0, -1)
    const { x, y, z, w } = q,
      fx = -(2 * (x * z + w * y)),
      fy = -(2 * (y * z - w * x)),
      fz = -(1 - 2 * (x * x + y * y));
    return { yaw: Math.atan2(fx, fz), pitch: Math.asin(Math.max(-1, Math.min(1, fy))) };
  }
  // turn the room so that the head looks along `yaw` (the game's) when it looks along `localYaw` in the room
  face(yaw, localYaw) {
    this.turn = wrap(yaw - localYaw);
  }
  // a step to the right (dir 1) or left (-1): right lowers the game's yaw (js/move/input.js: right = (-fwd.z, fwd.x))
  snap(dir, deg = SNAP_DEG) {
    this.turn = wrap(this.turn - (dir * deg * Math.PI) / 180);
  }
  smooth(x, dt, degS = SMOOTH_DEG_S) {
    this.turn = wrap(this.turn - (x * degS * Math.PI * dt) / 180);
  }
  // eye = where his eyes are in the world, head = the head in the room → where the room goes
  place(eye, head, out = {}) {
    if (!this.calibrated) this.calibrate(head);
    let dx = head.x - this.cx,
      dz = head.z - this.cz;
    const l = Math.hypot(dx, dz);
    if (l > LEAN) {
      // the room comes along: the middle follows the head to LEAN away
      const k = 1 - LEAN / l;
      this.cx += dx * k;
      this.cz += dz * k;
    }
    // world = Ry(turn) * room + rig; the middle of the room lands on the eyes, so a lean of d puts the head at eye + Ry d
    const c = Math.cos(this.turn),
      s = Math.sin(this.turn);
    out.x = eye.x - (c * this.cx + s * this.cz);
    out.z = eye.z - (-s * this.cx + c * this.cz);
    out.y = eye.y - this.standH; // he crouches in the room: the view goes down
    out.turn = this.turn;
    return out;
  }
  // a point of the room → the world, with a rig from place()
  static toWorld(p, r, out = {}) {
    const c = Math.cos(r.turn),
      s = Math.sin(r.turn);
    out.x = r.x + c * p.x + s * p.z;
    out.y = r.y + p.y;
    out.z = r.z - s * p.x + c * p.z;
    return out;
  }
}

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// The dark edge (0..1) for how fast the view goes by: turning (rad/s), going (m/s across), falling (m/s down). Below a walk
// nothing; a run, a smooth turn, a jump down or a fall darkens it, a sprint or a fast fall the most.
export function vignetteOf({ turnRate = 0, speed = 0, fall = 0 }) {
  const t = Math.min(1, Math.max(0, (Math.abs(turnRate) - 0.4) / 1.6)),
    g = Math.min(1, Math.max(0, (speed - 3) / 6)),
    f = Math.min(1, Math.max(0, (fall - 4) / 10));
  return Math.min(0.85, Math.max(t, g, f) * 0.85);
}
