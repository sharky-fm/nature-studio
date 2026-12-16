// Time in Nature Studio's game: one fixed tick, whatever the screen does, and random numbers that repeat.
//
//   const clock = new TickClock();
//   for (let n = clock.advance(dt); n > 0; n--) oneTick();     // 60 ticks a second, always exactly TICK long
//   draw(clock.alpha);                                         // how far the picture is from the tick before to the last tick, 0..1
//
// The ticks run just AHEAD of the picture: a tick is computed as soon as the picture leaves the tick before it, and is
// then shown bit by bit. So a key press is on its way to the screen at once; nothing waits for the next tick to be full.
// On a 60 Hz screen that is one tick a frame and alpha = 1: what is drawn is the tick itself.
//
// Real frame times wobble by a few tenths of a millisecond, and a 60 Hz screen is not exactly 1/60 s. When the screen's
// own rate, averaged, is a whole multiple or a whole part of the tick (30, 60, 120, 240 Hz, within 0.6 %), the clock falls
// into step with it: frames count as exactly that long, and the picture catches up until it shows whole ticks. Without
// this it could stay almost a full tick behind for as long as the page is open. Other rates (75, 90, 144) run as they are.
export const TICK = 1 / 60; // s: one step of the game (input is read once per tick)
export const SUB_DT = 1 / 120; // s: the rules run two of these per tick
export const MAX_TICKS = 6; // a frame longer than this (0.1 s) loses time instead of running away

const STEP = 0.006; // share by which a screen may be off and still be in step
const EPS = 1e-6; // s: a clock reading this close to a tick counts as on it (1/60 is not exact in binary)

export class TickClock {
  constructor() {
    this.reset();
  }
  reset() {
    this.lead = 0;
    this.ticks = 0;
    this.mean = 0;
    this.odd = 0;
    this.steady = false;
  } // lead: how far the last tick is ahead of the picture (s); mean: the screen's usual frame
  inStep(dt) {
    // dt as a whole number of the screen's own frames, when those fit the tick
    if (!(dt > 0)) return dt;
    if (!this.mean || Math.abs(dt / this.mean - 1) > 0.3) {
      if (!this.mean || ++this.odd > 10) {
        this.mean = dt;
        this.odd = 0;
      }
    } else {
      this.mean += (dt - this.mean) * 0.03;
      this.odd = 0;
    }
    const r = this.mean / TICK,
      whole = r > 0.8 ? Math.round(r) : 1 / Math.round(1 / r);
    this.steady = Math.abs(r / whole - 1) < STEP * (this.steady ? 2 : 1);
    if (!this.steady) return dt; // harder to lose than to find
    const unit = Math.min(1, whole) * TICK,
      n = Math.round(dt / unit);
    if (n < 1 || Math.abs(dt - n * unit) > 0.002) return dt;
    const late = this.lead - Math.floor(this.lead / unit + EPS) * unit; // how far the picture is from showing whole ticks (or halves, at 120 Hz)
    return n * unit + Math.max(0, Math.min(late, 0.0004));
  }
  advance(dt) {
    // the picture moves on by dt seconds → how many ticks to run now
    this.lead -= this.inStep(dt);
    let n = 0;
    while (this.lead < -EPS) {
      if (n === MAX_TICKS) {
        this.lead = 0;
        break;
      }
      this.lead += TICK;
      n++;
    }
    this.ticks += n;
    return n;
  }
  get alpha() {
    return this.lead < EPS ? 1 : 1 - this.lead / TICK;
  }
}

// A repeatable random source (mulberry32): the same seed gives the same numbers. .state can be saved and put back.
export function seeded(seed = 1) {
  const r = () => {
    r.state = (r.state + 0x6d2b79f5) >>> 0;
    let t = r.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.state = seed >>> 0;
  return r;
}
