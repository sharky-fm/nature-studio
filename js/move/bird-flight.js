// How a bird flies when somebody steers it: the rules of the flying animals of "Other animal…" (js/move/bird-mode.js is the switch,
// js/anim/animal.js the figure). Plain numbers, no page, no meshes, no imports: runs in node.
//
//   const F = new BirdFlight({ length: 0.5 });           length = the bird from bill to tail, m (animaJS's entry.length)
//   new BirdFlight({ length, swims, short, noLand, run }) swims: on water he floats and paddles (a duck, a swan, a grebe);
//                                                         short = { ceiling, stamina }: he only flaps up for a short way (m over what
//                                                         is under, s of beating), then glides down (a hen, a pheasant);
//                                                         noLand: he never comes down onto anything (the bat); run: m/s with Shift
//   F.place(x, y, z, yaw);                                standing there
//   F.step(dt, input, world);                             one step; then F.x, F.y, F.z, F.yaw, F.vx, F.vy, F.vz, F.mode, F.wing, ...
//
// input = { x: -1..1 (A/D: bank left / right), y: -1..1 (W: forward and flap, S: brake), up: Space held, tap: Space pressed this step,
//           down: C held (dive), run: Shift held }.
// world = { floor(x, z, y) → the height of what is under (x, z) at or below y (ground, rock, log, deck), m;
//           perch(x, y, z) → the top of a branch within reach, or null (optional);
//           water(x, z) → the height of the water's face there, or NaN where there is none (optional) }.
// Water: a bird that swims floats on it, takes off from it and lands on it; one that does not cannot walk in deeper than its legs and
// does not come down onto it (it skims over and flies on).
// Out: mode 'ground' (walks, hops) | 'swim' (on the water) | 'fly'; wing 0..1 (how far the wings are open), flap 0..1 (how hard they beat), glide 0..1 (wings
// held still), bank (rad, + = rolled into a right turn), pitch (rad, + = nose up), speed (m/s along the way), height (m over what is under).
// Units: metres, seconds, radians, Y up; yaw 0 looks along +Z, ahead is (sin yaw, cos yaw), as the body of the rules has it.
// What it does not do: hit trunks or leaves (it flies through them), wind, perching on a wire.

// ---- the numbers one would want to change
export const FLIGHT = {
  cruise: 7, // m/s: the speed a bird of length 0 likes to fly at; plus `cruisePerM` for every metre of bird
  cruisePerM: 7,
  minShare: 0.45, // slower than this share of cruise he cannot hold his height: the nose goes down
  maxShare: 2.6, // a dive goes up to this share of cruise
  flapPush: 4, // m/s² forward from the wings beating hard
  climbPush: 7, // m/s² up from the wings beating hard with Space held
  gravity: 9.8, // m/s²
  drag: 0.55, // 1/s: how fast the speed goes back to cruise in a glide
  glideSink: 0.06, // rad: the way goes this far down in a glide with nothing pressed
  climbAngle: 0.42, // rad: Space held
  diveAngle: -0.75, // rad: C held
  pitchRate: 3.2, // 1/s: how fast the way follows what is asked
  bankMax: 0.95, // rad
  bankRate: 4, // 1/s
  turnFor: 1.2, // rad/s of turn at full bank and cruise speed (the bank does the turning)
  walk: 0.9, // m/s on the ground per metre of bird, at least `walkMin`
  walkMin: 0.35,
  walkTurn: 2.6, // rad/s
  takeoffUp: 3.2, // m/s up the moment he leaves the ground
  takeoffFor: 0.55, // s of hard beating after leaving
  landUnder: 0.06, // m: this close over what is under him, going down, he stands on it
  ceiling: 140, // m over the ground
  perchReach: 0.35, // m: a branch this close under his feet is taken
  lookAhead: 1, // s: flying on, the ground this far ahead is looked at ...
  clearance: 1.5, // m: ... and kept this far under him
  paddle: 1.6, // m/s on the water per metre of bird, between `paddleMin` and `paddleMax`
  paddleMin: 0.4,
  paddleMax: 1.6,
  wade: 0.35, // a share of his length: water deeper than this is over his legs (a swimmer floats, the others go no further)
  shortSink: 0.2, // rad: a hen or a pheasant out of beats glides down this steeply
  skim: 0.25, // m: over water (or anything, for the bat) he cannot come down onto, he is kept this high
};

const { sin, cos, max, min } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ease = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export class BirdFlight {
  constructor({ length = 0.4, numbers = FLIGHT, swims = false, short = null, noLand = false, run = 0 } = {}) {
    this.N = numbers;
    this.length = length;
    this.cruise = numbers.cruise + numbers.cruisePerM * length;
    this.walk = max(numbers.walkMin, numbers.walk * length);
    this.run = max(this.walk, run);
    this.paddle = clamp(numbers.paddle * length, numbers.paddleMin, numbers.paddleMax);
    this.wade = max(0.04, numbers.wade * length);
    this.swims = swims;
    this.short = short;
    this.noLand = noLand;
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
      way: 0, // the angle of the way up (+) or down (-)
      pitch: 0,
      bank: 0,
      mode: 'ground',
      wing: 0,
      flap: 0,
      glide: 0,
      boost: 0, // s of hard beating left (take-off, a tap of Space)
      height: 0,
      since: 0, // s in this mode
      perched: false,
      stamina: this.short ? this.short.stamina : Infinity, // s of beating left (short: a hen, a pheasant)
    });
    return this;
  }
  // into the air from where he stands
  takeOff() {
    const N = this.N;
    this.mode = 'fly';
    this.since = 0;
    this.speed = max(this.speed, this.cruise * 0.55);
    this.way = 0.6;
    this.vy = N.takeoffUp;
    this.boost = N.takeoffFor;
    this.perched = false;
  }
  step(dt, input = {}, world = {}) {
    if (!(dt > 0)) return this;
    this.since += dt;
    if (this.mode === 'fly') this.inAir(dt, input, world);
    else this.onGround(dt, input, world);
    return this;
  }
  // the face of the water at (x, z) when it stands over his legs there (floor: the ground under it), else NaN
  waterOver(W, x, z, floor) {
    const f = W.water ? W.water(x, z) : NaN;
    return Number.isFinite(f) && f - floor > this.wade ? f : NaN;
  }
  // on the ground, or on the water (a swimmer)
  onGround(dt, I, W) {
    const N = this.N;
    if (this.short) this.stamina = min(this.short.stamina, this.stamina + (dt * this.short.stamina) / 4); // the breath comes back
    if ((I.tap || I.up) && (!this.short || this.stamina > this.short.stamina * 0.4)) {
      this.takeOff();
      return this.inAir(dt, I, W);
    }
    const swim = this.mode === 'swim';
    this.yaw -= clamp(I.x || 0, -1, 1) * N.walkTurn * dt;
    const want = clamp(I.y || 0, -0.4, 1) * (swim ? this.paddle : I.run ? this.run : this.walk);
    this.speed = ease(this.speed, want, 8, dt);
    const s = sin(this.yaw),
      c = cos(this.yaw);
    let nx = this.x + s * this.speed * dt,
      nz = this.z + c * this.speed * dt;
    if (this.perched && W.perch) {
      // on a branch he stays on it: a step off its end is a step into the air
      const top = W.perch(nx, this.y, nz);
      if (top === null || top === undefined) {
        this.x = nx;
        this.z = nz;
        this.mode = 'fly';
        this.since = 0;
        this.perched = false;
        this.way = -0.3;
        this.speed = max(this.speed, this.cruise * 0.4);
        return;
      }
      this.y = top;
    } else {
      const floor = W.floor ? W.floor(nx, nz, this.y + 0.35) : 0,
        lake = this.waterOver(W, nx, nz, floor);
      if (Number.isFinite(lake) && !this.swims) {
        // deeper than his legs: he goes no further
        nx = this.x;
        nz = this.z;
        this.speed = 0;
      } else {
        const top = Number.isFinite(lake) ? lake : floor;
        if (top < this.y - 0.5 && !swim) {
          // over an edge: he glides off it
          this.x = nx;
          this.z = nz;
          this.mode = 'fly';
          this.since = 0;
          this.way = -0.2;
          this.speed = max(this.speed, this.cruise * 0.5);
          return;
        }
        const now = Number.isFinite(lake) ? 'swim' : 'ground';
        if (now !== this.mode) this.since = 0;
        this.mode = now;
        this.y = top;
      }
    }
    this.x = nx;
    this.z = nz;
    this.vx = s * this.speed;
    this.vz = c * this.speed;
    this.vy = 0;
    this.height = 0;
    this.wing = ease(this.wing, 0, 9, dt);
    this.flap = ease(this.flap, 0, 9, dt);
    this.glide = 0;
    this.bank = ease(this.bank, 0, 8, dt);
    this.pitch = ease(this.pitch, 0, 8, dt);
    this.way = 0;
  }
  inAir(dt, I, W) {
    const N = this.N,
      cruise = this.cruise,
      up = !!I.up,
      down = !!I.down && !up,
      fwd = clamp(I.y || 0, -1, 1);
    if (I.tap && this.stamina > 0) this.boost = max(this.boost, 0.45);
    this.boost = max(0, this.boost - dt);
    // a hen, a pheasant: out of beats, or as high as he goes, he can only glide
    const tired = this.stamina <= 0,
      high = this.short ? this.height > this.short.ceiling * 0.8 : false;
    if (tired) this.boost = 0;
    // ---- the way up or down: what is asked, and what the speed allows
    let want = down ? N.diveAngle : up || this.boost > 0 ? N.climbAngle : fwd > 0.2 ? 0 : -N.glideSink; // W: level
    if (fwd < -0.2) want = max(want, 0.15); // S: brakes with the nose up
    if (high) want = min(want, 0);
    if (tired) want = min(want, -N.shortSink);
    if (!down && !tired && (up || fwd > 0.2 || this.boost > 0) && W.floor) {
      // flying on (W, Space): the ground ahead lifts him over it; let go, he glides down onto it, C dives onto it
      const ahead = max(this.speed, 3) * N.lookAhead,
        fy = W.floor(this.x + sin(this.yaw) * ahead, this.z + cos(this.yaw) * ahead, this.y + ahead),
        gap = this.y - fy - N.clearance;
      if (gap < 0) want = max(want, min(N.climbAngle * 1.4, -gap / ahead + 0.1));
    }
    const slow = clamp((this.speed - cruise * N.minShare) / (cruise * 0.25), 0, 1);
    if (want > 0) want *= slow; // too slow to climb: he only holds his height ...
    want -= (1 - slow) * 0.35; // ... and under it the nose goes down to win speed
    this.way = ease(this.way, want, N.pitchRate, dt);
    // ---- how hard the wings beat: Space, W and a take-off beat; slow, or climbing, they beat by themselves; a dive holds them in
    let beat = up || this.boost > 0 ? 1 : fwd > 0.2 ? 0.75 : 0;
    if (!down) beat = max(beat, clamp((cruise * 0.8 - this.speed) / (cruise * 0.35), 0, 1), this.way > 0.08 ? 0.6 : 0);
    if (down || tired) beat = 0;
    if (this.short) this.stamina = max(0, this.stamina - dt * beat);
    this.flap = ease(this.flap, beat, 6, dt);
    this.glide = ease(this.glide, beat < 0.05 ? (down ? 1 : 0.85) : 0, 4, dt);
    // ---- the speed along the way: the beat pushes, going down gains, going up costs, the air brings it back to cruise
    const push = this.flap * N.flapPush * (0.4 + 0.6 * max(0, fwd) + (up ? 0.3 : 0)),
      brake = fwd < -0.2 ? 1.6 * -fwd * this.speed : 0;
    this.speed +=
      dt *
      (push - N.gravity * sin(this.way) - N.drag * (this.speed - cruise) * (this.speed > cruise ? 1 : 0.35) - brake);
    this.speed = clamp(this.speed, cruise * 0.25, cruise * N.maxShare);
    // ---- the bank turns him
    this.bank = ease(this.bank, clamp(I.x || 0, -1, 1) * N.bankMax, N.bankRate, dt);
    this.yaw -= ((N.turnFor * Math.tan(this.bank) * cruise) / max(cruise * 0.5, this.speed)) * dt;
    // ---- where he goes
    const h = this.speed * cos(this.way),
      s = sin(this.yaw),
      c = cos(this.yaw);
    let vy = this.speed * sin(this.way);
    if (this.flap > 0.3 && up && !high && !tired) vy += this.flap * N.climbPush * 0.25;
    if (this.vy > vy && this.since < 0.5) vy = this.vy + (vy - this.vy) * min(1, dt * 4); // the jump of the take-off fades out
    this.vx = s * h;
    this.vz = c * h;
    this.vy = vy;
    const nx = this.x + this.vx * dt,
      nz = this.z + this.vz * dt;
    let ny = this.y + vy * dt;
    const ground = W.floor ? W.floor(nx, nz, max(this.y, ny) + 0.05) : 0,
      lake = this.waterOver(W, nx, nz, ground),
      floor = Number.isFinite(lake) ? lake : ground, // the water's face is what is under him
      landable = !this.noLand && (this.swims || !Number.isFinite(lake));
    this.x = nx;
    this.z = nz;
    this.height = ny - floor;
    const roof = floor + (this.short ? this.short.ceiling : N.ceiling);
    if (ny > roof) {
      ny = roof;
      vy = min(vy, 0);
      this.vy = vy;
    }
    // a branch under his feet: he lands on it when he comes down slowly enough
    const top = W.perch && vy <= 0.2 && this.since > 0.4 ? W.perch(nx, ny, nz) : null;
    if (top !== null && top !== undefined && ny - top < N.perchReach && ny - top > -0.1 && !up) {
      this.land(top, true);
      return;
    }
    if (!landable && ny < floor + N.skim) {
      // water under a bird that does not swim, or the bat anywhere: he skims over it and flies on
      ny = floor + N.skim;
      this.vy = vy = max(vy, 0);
      this.way = max(this.way, 0.05);
    } else if (ny <= floor + N.landUnder && this.since > 0.25 && (vy <= 0 || ny < floor)) {
      this.land(floor, false, Number.isFinite(lake));
      return;
    }
    this.y = max(ny, floor + 0.02);
    this.wing = ease(this.wing, 1, 14, dt);
    this.pitch = this.way * 0.7 + (fwd < -0.2 ? 0.35 : 0) + (this.height < 1.2 && vy < 0 ? 0.25 : 0); // flares before the ground
  }
  land(y, perched, water = false) {
    this.mode = water ? 'swim' : 'ground';
    this.since = 0;
    this.y = y;
    this.vy = 0;
    this.height = 0;
    this.speed = min(this.speed * 0.15, this.walk);
    this.way = 0;
    this.boost = 0;
    this.perched = perched;
  }
}

// flying level and fast: what a picture of a glide or a test looks for
export const level = (F) => F.mode === 'fly' && Math.abs(F.way) < 0.12 && Math.hypot(F.vx, F.vz) > F.cruise * 0.8;
