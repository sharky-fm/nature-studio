// The body as it is drawn: between the last two ticks. The rules only know whole ticks (60 a second); on a screen that
// draws at another rate the picture would stutter, so everything that shows the body (shadow, ropes, recorder) asks here.
//   view.push(b)            after every tick;   view.cut(b) after the body was put somewhere (nothing to glide from)
//   view.at(b, alpha)       → { pos, vel, yaw, state, swing, hands, surf }; alpha 1 = the last tick itself
// The figure and the follow camera keep their own last two states (js/move/animator.js, js/move/camera.js).
import * as THREE from 'three';
import { handsOnRope } from './poser.js';

const snap = (b) => ({
  pos: b.pos.clone(),
  vel: b.vel.clone(),
  yaw: b.yaw,
  hands: b.swing ? handsOnRope(b.swing) : null,
});

export class BodyView {
  constructor() {
    this.a = this.b = null;
    this.out = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), hands: new THREE.Vector3() };
  }
  cut(b) {
    this.a = this.b = snap(b);
  }
  push(b) {
    this.a = this.b;
    this.b = snap(b);
    this.a = this.a || this.b;
  }
  at(body, alpha) {
    const { a, b, out } = this;
    Object.assign(out, { state: body.state, swing: body.swing, web: body.web || null, surf: body.surf });
    if (alpha >= 1 || !a) {
      out.pos.copy(body.pos);
      out.vel.copy(body.vel);
      out.yaw = body.yaw;
      if (body.swing) out.hands.copy(handsOnRope(body.swing));
      return out;
    }
    out.pos.lerpVectors(a.pos, b.pos, alpha);
    out.vel.lerpVectors(a.vel, b.vel, alpha);
    out.yaw = a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * alpha;
    if (b.hands) out.hands.lerpVectors(a.hands || b.hands, b.hands, alpha);
    return out;
  }
}
