// The smallest world the sea needs: a wind, the patches, and something floating on it. No DOM, no meshes; runs in node.
//
//   const host = new OceanHost({ wind: 8 });       // m/s; optional: heading, fetchKm, swell { height, wavelength, heading }, size, lengths
//   host.tick(dt);                                  // s, once a frame: the sea's clock, the CPU's next picture of it, the buoy
//   host.height(x, z) → m                           // the face over the still water at x, z now: what is drawn, worked out on the CPU
//   host.setWind(14)                                // the sea grows into the new one (each wave in 0.45 to 14 s)
//   host.body                                       // the buoy: pos (its middle on the water), tilt { x, z } (rise per metre)
//   host.sea                                        // give it to createOceanWaves(renderer, host.sea) for the picture (js/world/ocean/waves.js)
//
// Units: metres, seconds, m/s; headings in compass degrees the waves run toward (0 = north = -z). This file is also the list of what
// the waves ask of whoever runs them: a time that only goes forward, and the same time for the GPU (waves.update(host.time, dt)).
import { Vector3 } from 'three';
import { oceanSpectrum, seaState } from '../../js/world/ocean/spectrum.js';
import { oceanSurface } from '../../js/world/ocean/surface.js';

export const BUOY = {
  arm: 0.9, // m: it feels the water this far round its middle
  spring: 40, // 1/s²: how hard the water pulls it to the face
  damping: 9, // 1/s: and how fast that settles (directed-ocean's buoy)
};

export class OceanHost {
  constructor({
    wind = 8,
    heading = 20,
    fetchKm = 30,
    swell = { height: 0.6, wavelength: 80, heading: 0 },
    size = 128,
    lengths = [384, 72, 13.5],
    at = [0, 0],
  } = {}) {
    this.spec = oceanSpectrum({ size, lengths });
    this.sea = seaState(this.spec);
    this.surface = oceanSurface(this.sea);
    this.weather = { heading, fetchKm, swell };
    this.time = 0;
    this.sea.set({ wind, ...this.weather }, 0, { now: true });
    // the buoy: heave and tilt pulled toward the water round it
    this.body = { at, pos: new Vector3(at[0], 0, at[1]), vel: new Vector3(), tilt: { x: 0, z: 0 } };
  }
  setWind(wind, now = false) {
    this.sea.set({ wind, ...this.weather }, this.time, { now });
  }
  height(x, z) {
    return this.surface.height(x, z, this.time);
  }
  tick(dt) {
    this.time += dt;
    this.surface.tick(this.time);
    const b = this.body,
      [x, z] = b.at,
      r = BUOY.arm,
      e = this.height(x + r, z),
      w = this.height(x - r, z),
      n = this.height(x, z - r),
      s = this.height(x, z + r),
      goal = [(e + w + n + s) / 4, (e - w) / (2 * r), (s - n) / (2 * r)],
      now = [b.pos.y, b.tilt.x, b.tilt.z],
      v = [b.vel.y, b.vel.x, b.vel.z];
    for (let k = 0; k < 4; k++) {
      const h = dt / 4;
      for (let i = 0; i < 3; i++) {
        v[i] += ((goal[i] - now[i]) * BUOY.spring - v[i] * BUOY.damping) * h;
        now[i] += v[i] * h;
      }
    }
    // it also goes round with the water it sits in (the waves move the face sideways: the crests forward, the troughs back)
    const s0 = this.surface.sample(x, z, this.time);
    b.pos.set(x + s0.dx, now[0], z + s0.dz);
    b.tilt.x = now[1];
    b.tilt.z = now[2];
    b.vel.set(v[1], v[0], v[2]);
  }
}
