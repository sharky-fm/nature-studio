// What makes a clip a person: where he looks, how he breathes, what his arms and hands do, how a landing goes through him.
// Layers over the pose of the source, inside the Performer's step 2, so a switch of clips blends them like the rest.
//
//   const L = new Layers(performer);  L.hear(b, events);  L.below(b, I);  L.above(b, I);      once per tick, in this order
//     below   before the leaning: how he stands (weight on one leg, feet a little apart)
//     above   after it: breath and landing in the spine (body.js), head and chest (gaze.js), arms and fingers (arms.js)
//
// Nothing here moves the body of the rules or a planted foot. All of it is the same on every screen: ticks, and a random
// row of its own. What the layers share is in `this`: effort 0..1, calm (s he has been standing), out (how far the arms are out).
import { seeded } from '../../clock.js';
import { Body } from './body.js';
import { Gaze } from './gaze.js';
import { Arms } from './arms.js';

export class Layers {
  constructor(P) {
    this.P = P;
    const b = P.rig.b;
    this.spine = [b.spine, b.spine1, b.chest];
    this.neck = [b.neck, b.head];
    this.body = new Body(this);
    this.gaze = new Gaze(this);
    this.arms = new Arms(this);
    this.reset();
  }
  reset() {
    this.rand = seeded(20261212);
    this.calm = 0;
    this.kick = 0;
    for (const l of [this.body, this.gaze, this.arms]) l.reset();
  }
  between(a, b) {
    return a + (b - a) * this.rand();
  }
  hear(b, events) {
    for (const e of events) {
      this.body.hear(b, e);
      this.arms.hear(b, e);
    }
  }
  below(b, I) {
    const P = this.P;
    this.calm = I.key === 'stand' && !b.prep && P.sp < 0.2 ? this.calm + P.dt : 0;
    this.body.stance(b, I);
  }
  above(b, I) {
    if (b.state === 'air') this.body.legs(b, I);
    this.body.spine(b, I);
    this.gaze.apply(b, I);
    this.arms.apply(b, I);
  }
}
