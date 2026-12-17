// The smallest world the dig site needs: a ground, the square of dirt on it, the two machines, and one of them driven. No DOM, no
// meshes; runs in node.
//
//   const host = new DiggerHost({ ground: (x, z) => y });   // the ground round it (m); optional: size (m, the side of the dirt)
//   host.tick(dt, hands)        // s, once a frame; hands of js/dig/machines.js: drive, steer, lift, curl, tilt, dig (each -1..1)
//   host.drive('backhoe')       // which machine the hands drive ('dozer' or 'backhoe')
//   host.groundAt(x, z) → m     // the ground with the dirt in it: what someone walking there stands on
//   host.body                   // the driven machine: pos (a Vector3), yaw;   host.site: the DigSite (js/dig/dig-site.js)
//   host.autopilot(t) → hands   // a little show for an example page: the dozer pushes a pile up, backs off, goes again
//
// Units: metres, seconds, radians, Y up. The machines run in steps of 1/60 s whatever dt is (a fast and a slow screen dig the same).
import { Vector3 } from 'three';
import { DigSite } from '../../js/dig/dig-site.js';

const STEP = 1 / 60;

export class DiggerHost {
  constructor({ ground = (x, z) => 0.03 * x + 0.3 * Math.sin(z / 9), size = 36 } = {}) {
    this.site = new DigSite({ x: 0, z: 0, size, ground, yaw: Math.PI });
    this.groundAt = this.site.groundAt;
    this.driven = 'dozer';
    this.body = { pos: new Vector3(), yaw: 0 };
    this.time = 0;
    this.left = 0;
    this.write();
  }
  get machine() {
    return this.site[this.driven];
  }
  drive(kind) {
    if (kind === 'dozer' || kind === 'backhoe') this.driven = kind;
  }
  tick(dt, hands = {}) {
    this.left = Math.min(0.1, this.left + dt);
    while (this.left >= STEP) {
      this.left -= STEP;
      this.time += STEP;
      this.site.step(STEP, { [this.driven]: hands });
    }
    this.write();
  }
  write() {
    const m = this.machine;
    this.body.pos.set(m.x, m.y, m.z);
    this.body.yaw = m.yaw;
  }
  // 16 s round: blade down, push, blade up, back, a little turn
  autopilot(t) {
    const k = t % 16;
    if (k < 1.5) return { lift: -1 };
    if (k < 7) return { drive: 1 };
    if (k < 8.5) return { lift: 1 };
    if (k < 13.5) return { drive: -1 };
    return { steer: k < 14.5 ? 0.6 : 0 };
  }
}
