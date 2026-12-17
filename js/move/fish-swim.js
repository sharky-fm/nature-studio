// How a fish swims when somebody steers it: the rules of the fish of "Other animal…" (a roach, a stickleback). js/move/bird-mode.js is
// the switch (the same as for a bird), js/anim/animal.js the figure (animaJS's own fish motion). Plain numbers, no page: runs in node.
//
//   const S = new FishSwim({ length: 0.25 });            length = the fish from snout to tail, m
//   S.place(x, y, z, yaw);                                there, in the water
//   S.step(dt, input, world);                             one step; then S.x, S.y, S.z, S.yaw, S.vx, S.vy, S.vz, S.mode, S.bank, ...
//   findWater(world, x, z, y)                            → { x, y, z } in water near (x, z) deep enough for a fish, or null
//
// input = { x: -1..1 (A/D: turn), y: -1..1 (W: on, S: back), up: Space held, down: C or Shift held }.
// world = { floor(x, z, y) → the height of the bed under (x, z), m; water(x, z) → the height of the water's face there, or NaN }.
// He stays in the water: under its face, over its bed, and he does not swim out where it is too shallow (he stops at the edge).
// Out: mode 'swim' (in the water) | 'dry' (no water where he is); bank, pitch (rad), speed (m/s), depth (m under the face); the same
// fields as js/move/bird-flight.js (wing, flap, glide 0, height 0), so the switch writes them the same way.
// Units: metres, seconds, radians, Y up; yaw 0 looks along +Z, ahead is (sin yaw, cos yaw).

export const SWIM_FISH = {
  speed: 3, // m/s per metre of fish, at least `speedMin`, at most `speedMax`
  speedMin: 0.35,
  speedMax: 1.1,
  acc: 3, // 1/s: how fast his speed follows what is asked
  turn: 2.4, // rad/s
  rise: 0.5, // m/s up (Space) or down (C)
  under: 0.05, // m: his back stays this far under the face (plus a third of his length)
  over: 0.04, // m: his belly stays this far over the bed (plus a fifth of his length)
  deep: 0.18, // m: water shallower than this he does not swim into
};

const { sin, cos, max, min, atan2, hypot } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ease = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

// the water at (x, z): { top, bed } (top: the highest he may be, bed: the lowest), or null where it is not deep enough
function room(W, x, z, length, N) {
  const f = W.water ? W.water(x, z) : NaN;
  if (!Number.isFinite(f)) return null;
  const bed = W.floor ? W.floor(x, z, f) : f - 10,
    deep = f - bed;
  if (!(deep > N.deep)) return null;
  const top = f - N.under - length / 3,
    low = bed + N.over + length / 5;
  return { top: max(top, (top + low) / 2), bed: min(low, (top + low) / 2), face: f };
}

// water near (x, z) a fish can be in: the nearest of rings round it, out to `far` m; in the middle of its depth (at most 0.6 m down)
export function findWater(W, x, z, { length = 0.2, far = 160, numbers = SWIM_FISH } = {}) {
  for (let r = 0; r <= far; r += r < 10 ? 1 : 3) {
    const n = r ? Math.ceil((2 * Math.PI * r) / (r < 10 ? 1 : 3)) : 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI,
        px = x + sin(a) * r,
        pz = z + cos(a) * r,
        R = room(W, px, pz, length, numbers);
      if (R && R.top - R.bed > 0.02) return { x: px, y: max(R.bed, R.top - 0.6), z: pz };
    }
  }
  return null;
}

export class FishSwim {
  constructor({ length = 0.2, numbers = SWIM_FISH } = {}) {
    this.N = numbers;
    this.length = length;
    this.top = clamp(numbers.speed * length, numbers.speedMin, numbers.speedMax);
    this.cruise = this.top; // what a camera reads to know how fast he goes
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
      pitch: 0,
      bank: 0,
      turn: 0,
      mode: 'swim',
      wing: 0,
      flap: 0,
      glide: 0,
      height: 0,
      depth: 0,
      since: 0,
    });
    return this;
  }
  step(dt, I = {}, W = {}) {
    if (!(dt > 0)) return this;
    const N = this.N;
    this.since += dt;
    const here = room(W, this.x, this.z, this.length, N);
    if (!here) {
      // out of the water (it went, or he was put on land): he lies still
      if (this.mode !== 'dry') this.since = 0;
      this.mode = 'dry';
      this.speed = this.vx = this.vy = this.vz = 0;
      return this;
    }
    if (this.mode !== 'swim') this.since = 0;
    this.mode = 'swim';
    // ---- turn, speed on, up and down
    this.turn = ease(this.turn, -clamp(I.x || 0, -1, 1) * N.turn, 8, dt);
    this.yaw += this.turn * dt;
    this.speed = ease(this.speed, clamp(I.y || 0, -0.3, 1) * this.top, N.acc, dt);
    const vy = I.up && !I.down ? N.rise : I.down && !I.up ? -N.rise : 0;
    this.vy = ease(this.vy, vy, 5, dt);
    const s = sin(this.yaw),
      c = cos(this.yaw);
    let nx = this.x + s * this.speed * dt,
      nz = this.z + c * this.speed * dt;
    // ---- not out of the water: where it is too shallow ahead he stops, or slides along the edge
    let there = room(W, nx + s * this.length * 0.5, nz + c * this.length * 0.5, this.length, N);
    if (!there) {
      if (room(W, nx, this.z, this.length, N)) nz = this.z;
      else if (room(W, this.x, nz, this.length, N)) nx = this.x;
      else {
        nx = this.x;
        nz = this.z;
        this.speed *= 0.5;
      }
      there = room(W, nx, nz, this.length, N) || here;
    }
    const ny = clamp(this.y + this.vy * dt, there.bed, there.top);
    this.vx = (nx - this.x) / dt;
    this.vz = (nz - this.z) / dt;
    this.vy = (ny - this.y) / dt;
    this.x = nx;
    this.y = ny;
    this.z = nz;
    this.depth = there.face - ny;
    this.pitch = ease(this.pitch, atan2(this.vy, max(0.15, hypot(this.vx, this.vz))) * 0.8, 6, dt);
    this.bank = ease(this.bank, clamp(-this.turn * 0.18, -0.5, 0.5), 6, dt);
    return this;
  }
}
