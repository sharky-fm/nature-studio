// The smallest world the wildlife needs: a gentle ground with a meadow, a wood, a hedge and a pond, and somebody walking round in it.
// No DOM, no meshes; runs in node.
//
//   const host = new WildlifeHost({ amount: 'some' });   'some' | 'lots' (js/wildlife/cast.js AMOUNT)
//   host.tick(dt)               s, once a frame: the walker goes on, the animals round him live
//   host.living                 js/wildlife/living.js: .world.actors (every animal: key, x, y, z, heading, state), .wanted (model packs)
//   host.body                   the walker: pos (a Vector3), yaw
//   host.world                  the world as living.js asks for it: groundAt, habitatAt, waterAt, trees, bounds; also POND, WOOD
//
// Units: metres, seconds, radians, Y up. In a game the world comes from the level instead (js/world/wildlife-run.js does that for
// Nature Studio): its ground, what grows where, where the water is, its trees.
import { Vector3 } from 'three';
import { createLiving } from '../../js/wildlife/living.js';

export const POND = { x: 20, z: -8, r: 9, deep: 1.3 }; // m
export const WOOD = -12; // m: west of this a wood
export const HEDGE = { z: 22, half: 2 }; // m: a hedge along x, this wide on each side
const WALK = { r: 15, speed: 1.2 }; // m, m/s: the walker goes round the middle

export function smallWorld() {
  const base = (x, z) => 0.6 * Math.sin(x / 23) + 0.4 * Math.cos(z / 17);
  const fromPond = (x, z) => Math.hypot(x - POND.x, z - POND.z);
  const level = base(POND.x, POND.z) + 0.05;
  const groundAt = (x, z) => {
    const d = fromPond(x, z) / POND.r;
    return base(x, z) - (d < 1 ? POND.deep * (1 - d * d) : 0);
  };
  const waterAt = (x, z) => (fromPond(x, z) < POND.r ? level : NaN);
  const habitatAt = (x, z) => {
    const d = fromPond(x, z);
    if (d < POND.r - 0.5) return 'water';
    if (d < POND.r + 3) return 'shore';
    if (x < WOOD) return 'woodland';
    if (Math.abs(z - HEDGE.z) < HEDGE.half) return 'hedgerow';
    return 'meadow';
  };
  // trunks on a shaken grid of 5 m in the wood: { x, z, r, H, base }
  const trunk = (i, j) => {
    const h = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453,
      f = h - Math.floor(h);
    return { x: i * 5 + 1 + f * 3, z: j * 5 + 1 + ((f * 7) % 1) * 3, r: 0.18 + f * 0.2, H: 14 + f * 10, base: 5 };
  };
  const trees = (x, z, reach) => {
    const out = [];
    for (let i = Math.floor((x - reach) / 5) - 1; i <= Math.floor((x + reach) / 5); i++)
      for (let j = Math.floor((z - reach) / 5) - 1; j <= Math.floor((z + reach) / 5); j++) {
        const t = trunk(i, j);
        if (t.x < WOOD - 1 && Math.hypot(t.x - x, t.z - z) <= reach) out.push(t);
      }
    return out;
  };
  return { groundAt, waterAt, habitatAt, trees, bounds: { minX: -150, maxX: 150, minZ: -150, maxZ: 150 }, POND, WOOD };
}

export class WildlifeHost {
  constructor({ amount = 'some', has = () => true, seed = 2026 } = {}) {
    this.world = smallWorld();
    this.has = has; // which animals can be drawn: the example says so as their models arrive (node: all of them)
    this.living = createLiving({ host: { ...this.world, has: (key) => this.has(key) }, amount, seed });
    this.body = { pos: new Vector3(), yaw: 0 };
    this.time = 0;
    this.write();
  }
  tick(dt) {
    this.time += dt;
    this.write();
    const p = this.body.pos;
    this.living.step(dt, { player: { x: p.x, z: p.z, speed: WALK.speed }, eye: { x: p.x, y: p.y + 1.6, z: p.z } });
  }
  // the walker: round the middle, through the meadow and along the edge of the wood
  write() {
    const a = (this.time * WALK.speed) / WALK.r,
      x = Math.cos(a) * WALK.r - 4,
      z = Math.sin(a) * WALK.r;
    this.body.pos.set(x, this.world.groundAt(x, z), z);
    this.body.yaw = Math.atan2(-Math.sin(a), Math.cos(a));
  }
}
