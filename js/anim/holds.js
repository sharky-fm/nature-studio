// Hands and feet on a trunk: four holds that stay where they are while the body climbs past them, and go on to the next hold when
// they are too far behind, a hand and the opposite foot together. Up, down and round the trunk are all the same thing.
import { smooth, clamp, wrap } from './quat.js';

const LIMBS = [
  // at rest: height over the body's feet (m), how far round the trunk from the middle of the body (m along the bark, + to its left), which pair
  { k: 'lHand', y: 1.62, off: 0.2, pair: 0 },
  { k: 'rFoot', y: 0.34, off: -0.16, pair: 0 },
  { k: 'rHand', y: 1.62, off: -0.2, pair: 1 },
  { k: 'lFoot', y: 0.34, off: 0.16, pair: 1 },
];

export class Holds {
  constructor() {
    this.L = null;
    this.pair = 0;
  }
  drop() {
    this.L = null;
  }
  // trunk: { x, z, or at(y) → { x, z } when it leans, base, r(y) }; y: height of the body over the base, ang: where round the trunk; vy, va: how fast; → [{ k, p: [x, y, z], n: [x, z] outward, w }]
  step(trunk, y, ang, vy, va, dt) {
    const R = (h) => Math.max(0.05, trunk.r(Math.max(0, h))),
      half = 0.24,
      home = (l, lead = 0) => {
        const h = Math.max(
            (l.k.endsWith('Foot') ? 0.12 : 0.6) + (trunk.low || 0),
            y +
              l.y +
              lead * (l.k.endsWith('Hand') && vy > 0 ? 0.55 : 1) * Math.sign(vy) * Math.min(1, Math.abs(vy) * 4) - // a hand reaches up less far than a foot steps: an arm is shorter
              (l.k.endsWith('Hand') ? 0.12 * Math.min(1, Math.max(0, -vy) * 4) : 0), // going down, the hands hold lower: the one that waits stays in reach
          ),
          r = R(h);
        return {
          h,
          a:
            ang +
            Math.sign(l.off) * Math.min(1.25, Math.abs(l.off) / r) +
            (Math.abs(va) > 0.05 ? Math.sign(va) * 0.12 : 0),
        };
      };
    if (!this.L) {
      this.L = LIMBS.map((l) => ({ ...l, ...home(l, l.pair ? 0.12 : -0.12), t: 1, T: 1 }));
      this.pair = 0;
    }
    const speed = Math.abs(vy) + Math.abs(va) * R(y + 1),
      moving = this.L.some((l) => l.t < 1),
      err = (l) => {
        const o = home(l);
        return Math.max(Math.abs(l.h - o.h), Math.abs(wrap(l.a - o.a)) * R(l.h));
      };
    if (!moving) {
      const far = [0, 1].map((p) => Math.max(...this.L.filter((l) => l.pair === p).map(err))),
        go =
          speed < 0.04
            ? Math.max(...far) > 0.2
              ? +(far[1] > far[0])
              : -1
            : far[this.pair] > 0.1
              ? this.pair
              : far[1 - this.pair] > 0.2
                ? 1 - this.pair
                : -1;
      if (go >= 0) {
        const T = clamp((half * 1.5) / Math.max(0.3, speed), 0.1, vy < -0.2 ? 0.28 : 0.42); // going down quicker moves: the pair that waits above him stays in reach
        for (const l of this.L) if (l.pair === go) Object.assign(l, { t: 0, T, h0: l.h, a0: l.a });
        this.pair = 1 - go;
      }
    }
    return this.L.map((l) => {
      let lift = 0;
      if (l.t < 1) {
        l.t = Math.min(1, l.t + dt / l.T);
        const o = home(l, half),
          s = smooth(l.t);
        l.h = l.h0 + (o.h - l.h0) * s;
        l.a = l.a0 + wrap(o.a - l.a0) * s;
        lift = Math.sin(Math.PI * l.t) * 0.07;
      }
      const r = R(l.h) + lift,
        nx = Math.cos(l.a),
        nz = Math.sin(l.a);
      const c = trunk.at ? trunk.at(l.h) : trunk;
      return { k: l.k, y: l.y, p: [c.x + nx * r, trunk.base + l.h, c.z + nz * r], n: [nx, nz], w: 1 };
    });
  }
}
