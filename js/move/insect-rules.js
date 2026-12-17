// How a small animal moves when somebody steers it: an insect, a frog, a salamander, a snail or a worm of "Other animal…"
// (js/move/insect-mode.js is the switch, js/anim/insect.js the figure). Plain numbers, no page, no meshes, no imports: runs in node.
//
//   const S = new SmallBody({ how: 'fly', length: 0.05, walk: 0.1, fly: 2, leap: 0.9 });
//   S.place(x, y, z, yaw);                                standing there
//   S.step(dt, input, world);                             one step; then S.x, S.y, S.z, S.yaw, S.vx, S.vy, S.vz, S.mode, S.wing, ...
//
// how: 'fly'   takes off with Space, hovers, flies where it is steered, lands (a butterfly, a bee, a dragonfly, a fly)
//      'walk'  crawls; Space a small jump (a beetle, an ant, a bug)
//      'hop'   crawls; Space a long leap (a cricket, a locust, a treehopper, a click beetle)
//      'frog'  W hops, Space a long leap, swims where there is water
//      'creep' crawls, never jumps (a snail, a slug, a worm, a salamander)
// input = { x: -1..1 (A/D: turn left / right), y: -1..1 (W: forward, S: back), up: Space held (in the air a tap climbs a
//           little: SMALL.boost), tap: Space pressed this step,
//           down: C held, fast: Shift held }.
// world = { floor(x, z, y) → the height of what is under (x, z) at or below y (ground, rock, log), m;
//           water(x, z) → the level of the water there, or null (optional);
//           perch(x, y, z) → the top of a branch within reach, or null (optional) }.
// Out: mode 'ground' | 'fly' | 'air' (a jump or a leap) | 'swim'; wing 0..1 (how far the wings are open and beating),
// bank (rad, + = rolled into a right turn), pitch (rad, + = nose up), speed (m/s along the way), height (m over what is under),
// hop (-1, or how far through a leap: 0 at the take-off, 1 at the landing, up to 1.44 while it settles; a frog's legs read it),
// climbing (true while it goes up the side of a rock or a log).
// Units: metres, seconds, radians, Y up; yaw 0 looks along +Z, ahead is (sin yaw, cos yaw), as the body of the rules has it.
// What it does not do: hit trunks or leaves (it flies through them), wind, walking upside down under a branch.

// ---- the numbers one would want to change
export const SMALL = {
  fast: 2.2, // Shift: this many times as fast
  accel: 3.5, // 1/s: how fast the speed in the air follows the stick
  turnAir: 2.2, // rad/s with the stick full over, in the air
  turnGround: 2.8, // rad/s on the ground
  bankMax: 0.55, // rad
  climbShare: 0.55, // Space held in the air: up at this share of the flying speed ...
  climbMin: 0.5, // ... and at least this, m/s
  back: 0.4, // S in the air: back at this share of the flying speed (an insect can)
  ceiling: 60, // m over the ground
  clearance: 1.5, // lengths of animal kept over the ground ahead while flying on
  lookAhead: 0.4, // s: flying on, the ground this far ahead is looked at
  landAfter: 0.3, // s in the air before it can land again
  boost: 0.4, // s a tap of Space climbs in the air
  gravity: 9.8, // m/s²
  reach: 0.6, // m: a walker climbs onto anything this much higher (a stone, a log) ...
  climbSpeed: 1.2, // ... going up its side at this share of its walking speed
  drop: 1.5, // lengths: a step down by more than this is a fall
  jumpUp: 2.5, // lengths: the height of the small jump of a walker
  frogHop: 0.28, // a frog's hop on W: this share of its long leap
  frogRest: 0.12, // s between two hops on W
  swim: 0.35, // m/s a frog swims
  kick: 1.6, // kicks a second while it swims
  float: 0.25, // lengths under the water's level, swimming
  settle: 0.17, // s a frog's legs take to fold after a landing
};

const { sin, cos, max, min, abs, sqrt, exp } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ease = (a, b, k, dt) => a + (b - a) * (1 - exp(-k * dt));

export class SmallBody {
  // length: the animal from head to tail, m; walk: its speed crawling, m/s; fly: flying, m/s; leap: how far its long leap goes, m
  // (and up: how high it goes, m: by default a third of that)
  constructor({ how = 'walk', length = 0.03, walk = 0.1, fly = 2, leap = 0.6, up = null, numbers = SMALL } = {}) {
    this.N = numbers;
    this.how = how;
    this.length = length;
    this.walk = walk;
    this.fly = fly;
    this.leap = leap;
    this.leapUp = up ?? leap / 3;
    this.place(0, 0, 0, 0);
  }
  place(x, y, z, yaw = 0) {
    Object.assign(this, {
      x,
      y,
      z,
      yaw,
      vx: 0,
      vy: 0,
      vz: 0,
      speed: 0,
      mode: 'ground',
      wing: 0,
      bank: 0,
      pitch: 0,
      height: 0,
      since: 0, // s in this mode
      hop: -1,
      air: 0, // s a leap is in the air
      rest: 0, // s until a frog hops again
      climbing: false,
      perched: false,
      kicks: 0,
      boost: 0, // s of climbing left from a tap of Space (a phone's jump button is tapped, not held)
    });
    return this;
  }
  get canFly() {
    return this.how === 'fly';
  }
  step(dt, input = {}, world = {}) {
    if (!(dt > 0)) return this;
    this.since += dt;
    if (this.mode === 'fly') this.inFlight(dt, input, world);
    else if (this.mode === 'air') this.inLeap(dt, input, world);
    else if (this.mode === 'swim') this.inWater(dt, input, world);
    else this.onGround(dt, input, world);
    return this;
  }
  // what is under (x, z) up to y: the ground, a stone, a log, or the water over them
  under(x, z, y, W) {
    let f = W.floor ? W.floor(x, z, y) : 0;
    const w = W.water ? W.water(x, z) : null;
    if (Number.isFinite(w) && w > f) f = w;
    return f;
  }
  deepAt(x, z, W) {
    const w = W.water ? W.water(x, z) : null;
    if (!Number.isFinite(w)) return null;
    const f = W.floor ? W.floor(x, z, w + 0.5) : 0;
    return w - f > this.length * 0.6 ? w : null;
  }
  // ---- on the ground: crawl, turn, take off, jump
  onGround(dt, I, W) {
    const N = this.N,
      fast = I.fast ? N.fast : 1;
    this.hop = this.hop >= 1 ? min(1.44, this.hop + (0.44 * dt) / N.settle) : -1;
    if (this.hop >= 1.44) this.hop = -1;
    if (this.canFly && (I.tap || I.up)) return this.takeOff(dt, I, W);
    if (I.tap && this.how !== 'creep') return this.jump(this.how === 'walk' ? 'small' : 'long', I);
    if (this.how === 'frog') {
      // W: one hop after the other; A/D turn it where it sits
      this.rest = max(0, this.rest - dt);
      this.yaw -= clamp(I.x || 0, -1, 1) * N.turnGround * dt;
      if ((I.y || 0) > 0.2 && this.rest <= 0 && this.hop < 0) return this.jump('hop', I);
      this.speed = 0;
      this.vx = this.vz = this.vy = 0;
      this.settle(dt);
      return;
    }
    this.yaw -= clamp(I.x || 0, -1, 1) * N.turnGround * dt;
    const want = clamp(I.y || 0, -0.5, 1) * this.walk * fast;
    this.speed = ease(this.speed, want, 12, dt);
    const s = sin(this.yaw),
      c = cos(this.yaw),
      nx = this.x + s * this.speed * dt,
      nz = this.z + c * this.speed * dt;
    const floor = this.under(nx, nz, this.y + N.reach, W);
    this.climbing = false;
    if (floor > this.y + this.length * 0.5) {
      // the side of a stone or a log: up it, where it is, before going on
      this.climbing = true;
      this.y = min(floor, this.y + max(this.walk, 0.02) * fast * N.climbSpeed * dt);
      this.vx = this.vz = 0;
      this.vy = 0;
      this.pitch = ease(this.pitch, 1.2, 8, dt);
      return;
    }
    if (floor < this.y - max(0.03, this.length * N.drop)) {
      // over an edge: it falls (a flier opens its wings)
      this.x = nx;
      this.z = nz;
      if (this.canFly) {
        this.mode = 'fly';
        this.since = 0;
        this.vy = 0;
        return;
      }
      this.mode = 'air';
      this.since = this.air = 0;
      this.hop = -1;
      this.vx = s * this.speed;
      this.vz = c * this.speed;
      this.vy = 0;
      return;
    }
    if (this.deepAt(nx, nz, W) !== null && this.how === 'frog') {
      this.x = nx;
      this.z = nz;
      return this.intoWater(W);
    }
    this.x = nx;
    this.z = nz;
    this.y = floor;
    this.vx = s * this.speed;
    this.vz = c * this.speed;
    this.vy = 0;
    this.settle(dt);
  }
  settle(dt) {
    this.height = 0;
    this.wing = ease(this.wing, 0, 7, dt);
    this.bank = ease(this.bank, 0, 8, dt);
    this.pitch = ease(this.pitch, 0, 8, dt);
  }
  // ---- a leap or a jump: off the ground on a curve, no steering until it lands
  // kind: 'small' (a walker), 'long' (Space: a hopper's or a frog's leap), 'hop' (a frog's hop on W)
  jump(kind, I = {}) {
    const N = this.N,
      fast = I.fast ? 1.3 : 1;
    let far = this.leap * fast,
      up = this.leapUp * fast;
    if (kind === 'small') {
      up = this.length * N.jumpUp;
      far = this.length * 2;
    } else if (kind === 'hop') {
      far = this.leap * N.frogHop * fast;
      up = this.leapUp * N.frogHop * 0.8;
    }
    const g = N.gravity,
      vy = sqrt(2 * g * max(up, 1e-4)),
      T = (2 * vy) / g,
      v = (I.y || 0) < -0.2 ? -far / T / 3 : far / T;
    this.mode = 'air';
    this.since = this.air = 0;
    this.T = T;
    this.hop = 0;
    this.vx = sin(this.yaw) * v;
    this.vz = cos(this.yaw) * v;
    this.vy = vy;
    this.speed = abs(v);
    this.climbing = false;
  }
  inLeap(dt, I, W) {
    const N = this.N;
    this.air += dt;
    if (this.canFly && I.tap) {
      this.mode = 'fly';
      this.since = 0;
      this.hop = -1;
      return;
    }
    this.vy -= N.gravity * dt;
    const nx = this.x + this.vx * dt,
      nz = this.z + this.vz * dt,
      ny = this.y + this.vy * dt,
      floor = this.under(nx, nz, max(this.y, ny) + 0.02, W);
    this.x = nx;
    this.z = nz;
    if (this.hop >= 0) this.hop = clamp(this.air / (this.T || 0.3), 0, 0.999);
    this.pitch = clamp(this.vy * 0.12, -0.5, 0.5);
    if (ny <= floor && this.vy <= 0) {
      this.y = floor;
      this.vy = 0;
      this.height = 0;
      this.mode = 'ground';
      this.since = 0;
      this.speed = 0;
      this.vx = this.vz = 0;
      this.hop = this.hop >= 0 ? 1 : -1;
      this.rest = N.frogRest;
      if (this.how === 'frog' && this.deepAt(nx, nz, W) !== null) this.intoWater(W);
      return;
    }
    this.y = ny;
    this.height = ny - floor;
  }
  // ---- a frog in the water: it floats, kicks on with W, turns with A/D, leaps out with Space
  intoWater(W) {
    this.mode = 'swim';
    this.since = 0;
    this.hop = -1;
    this.vy = 0;
    const w = this.deepAt(this.x, this.z, W);
    if (w !== null) this.y = w - this.length * this.N.float;
  }
  inWater(dt, I, W) {
    const N = this.N,
      w = this.deepAt(this.x, this.z, W);
    if (w === null) {
      this.mode = 'ground';
      this.since = 0;
      this.y = this.under(this.x, this.z, this.y + N.reach, W);
      return;
    }
    if (I.tap) {
      this.y = w;
      return this.jump('long', I);
    }
    this.yaw -= clamp(I.x || 0, -1, 1) * N.turnGround * dt;
    const want = clamp(I.y || 0, 0, 1) * N.swim * (I.fast ? N.fast : 1);
    this.speed = ease(this.speed, want, 3, dt);
    this.kicks = want > 0.01 ? this.kicks + dt * N.kick : 0;
    this.hop = want > 0.01 ? this.kicks % 1 : -1; // each kick is a leap's push of the legs
    this.x += sin(this.yaw) * this.speed * dt;
    this.z += cos(this.yaw) * this.speed * dt;
    this.vx = sin(this.yaw) * this.speed;
    this.vz = cos(this.yaw) * this.speed;
    this.vy = 0;
    this.y = ease(this.y, w - this.length * N.float, 6, dt);
    this.height = 0;
    this.pitch = ease(this.pitch, 0, 6, dt);
  }
  // ---- flying: it hovers when nothing is pressed
  takeOff(dt, I, W) {
    this.mode = 'fly';
    this.since = 0;
    this.climbing = false;
    this.perched = false;
    this.vy = this.climbRate();
    this.hop = -1;
    return this.inFlight(dt, I, W);
  }
  climbRate() {
    return max(this.N.climbMin, this.fly * this.N.climbShare);
  }
  inFlight(dt, I, W) {
    const N = this.N,
      fast = I.fast ? N.fast : 1,
      fwd = clamp(I.y || 0, -1, 1);
    if (I.tap) this.boost = N.boost;
    this.boost = max(0, this.boost - dt);
    const up = !!I.up || this.boost > 0,
      down = !!I.down && !up;
    const want = (fwd >= 0 ? fwd : fwd * N.back) * this.fly * fast;
    this.speed = ease(this.speed, want, N.accel, dt);
    this.yaw -= clamp(I.x || 0, -1, 1) * N.turnAir * dt;
    let vyWant = up ? this.climbRate() : down ? -this.climbRate() * 1.4 : 0;
    const s = sin(this.yaw),
      c = cos(this.yaw);
    if (!down && W.floor && this.speed > 0.05) {
      // flying on: the ground ahead lifts it over
      const ahead = this.speed * N.lookAhead,
        fy = this.under(this.x + s * ahead, this.z + c * ahead, this.y + ahead + 0.5, W),
        gap = this.y - fy - this.length * N.clearance;
      if (gap < 0) vyWant = max(vyWant, (-gap / N.lookAhead) * 1.5);
    }
    this.vy = ease(this.vy, vyWant, 9, dt);
    this.vx = s * this.speed;
    this.vz = c * this.speed;
    const nx = this.x + this.vx * dt,
      nz = this.z + this.vz * dt;
    let ny = this.y + this.vy * dt;
    const floor = this.under(nx, nz, max(this.y, ny) + 0.02, W);
    this.x = nx;
    this.z = nz;
    if (ny > floor + N.ceiling) ny = floor + N.ceiling;
    // a branch under its feet: it lands on it, coming down
    const top = W.perch && this.vy < 0 && this.since > N.landAfter ? W.perch(nx, ny, nz) : null;
    if (top !== null && top !== undefined && ny - top < this.length && ny - top > -0.05) return this.land(top, true);
    if (ny <= floor && this.since > N.landAfter && !up) return this.land(floor, false);
    this.y = max(ny, floor);
    this.height = this.y - floor;
    this.wing = ease(this.wing, 1, 14, dt);
    this.bank = ease(
      this.bank,
      clamp(I.x || 0, -1, 1) * N.bankMax * (0.35 + 0.65 * min(1, this.speed / this.fly)),
      6,
      dt,
    );
    // an insect leans into the way it goes: nose down flying on, up braking or backing
    const lean = -0.15 * clamp(this.speed / this.fly, -1, 1.5) + 0.12 * clamp(this.vy / this.climbRate(), -1, 1);
    this.pitch = ease(this.pitch, clamp(lean, -0.45, 0.35), 5, dt);
  }
  land(y, perched) {
    this.mode = 'ground';
    this.since = 0;
    this.y = y;
    this.vy = 0;
    this.vx = this.vz = 0;
    this.speed = 0;
    this.height = 0;
    this.perched = perched;
  }
}
