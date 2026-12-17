// KonstruktJS structures (vendor/konstruktjs/, MIT, Max Liebscher) in a world of your own: built where you put them, fitted to
// your ground, and solid where they are drawn. Runs in node; no DOM. The picture is js/konstrukt/look.js (example.js shows it).
//
//   const host = await KonstruktHost.open({ ground: (x, z) => y })
//   const it = host.place({ kind: 'archBridge', preset: 'original', at: [x, y north], turn: 0 })   → { model, P, y0, solids, rec }
//   host.support(x, z, maxY)    → the height one stands on there (a structure's deck, step or wall top, else your ground)
//   host.waterAt(x, z)          → the face of the water of a pool, basin or rill there, or NaN
//   host.walk([[x, z], ...]); host.tick(dt)    a walker goes round those points at 1.4 m/s, up and down what it meets;
//   host.body.pos               where it is (what example.js draws)
// Metres, seconds, Y up; x east, z south, as three.js has it (rec.at is [east, north], as a Nature Studio design keeps it).
// What it does not do: a body with legs (that is the game's), moving gates and swings, a tipped-over structure.
import { Vector3 } from 'three';
import { buildRecord, loadKonstrukt } from '../../js/konstrukt/recipe.js';
import { rectanglesOf, solidsOf } from '../../js/konstrukt/solid.js';
import { KINDS } from '../../js/konstrukt/menu.js';

export { KINDS };
const WALK = { speed: 1.4, step: 0.5 }; // m/s; m: the most it climbs onto at once

export class KonstruktHost {
  static async open({ ground = () => 0 } = {}) {
    return new KonstruktHost(await loadKonstrukt(), ground);
  }
  constructor(K, ground) {
    this.K = K;
    this.ground = ground;
    this.items = [];
    this.body = { pos: new Vector3(), along: 0 };
    this.route = [];
  }
  place(rec) {
    const full = { id: 's' + this.items.length, preset: 'original', turn: 0, length: null, options: {}, ...rec },
      b = buildRecord(this.K, full, this.ground),
      solids = solidsOf(rectanglesOf(b.model.group), b.P, b.y0, this.ground, full.id),
      it = { rec: full, model: b.model, P: b.P, y0: b.y0, solids, fallback: b.fallback };
    this.items.push(it);
    return it;
  }
  support(x, z, maxY = Infinity) {
    let y = this.ground(x, z);
    for (const it of this.items)
      for (const c of it.solids) {
        if (c.topMax < y || c.botMin > maxY) continue;
        const h = c.top(x, z);
        if (h != null && h <= maxY && h > y) y = h;
      }
    return y;
  }
  waterAt(x, z) {
    for (const it of this.items) {
      const plan = it.model.plan;
      if (plan.kind !== 'basin') continue;
      const c = Math.cos(it.P.yaw),
        s = Math.sin(it.P.yaw),
        dx = x - it.P.x,
        dz = z - it.P.z,
        y = this.K.createBasinWater(plan).waterAt(dx * c - dz * s, dx * s + dz * c);
      if (y != null) return it.y0 + y;
    }
    return NaN;
  }
  walk(points) {
    this.route = points;
    this.body.along = 0;
    const [x, z] = points[0];
    this.body.pos.set(x, this.support(x, z, this.ground(x, z) + 1), z);
  }
  tick(dt) {
    const R = this.route;
    if (R.length < 2) return;
    const b = this.body,
      seg = (i) => [R[i % R.length], R[(i + 1) % R.length]];
    let left = WALK.speed * dt;
    while (left > 1e-9) {
      const i = Math.floor(b.along),
        [a, c] = seg(i),
        L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1e-6,
        u = b.along - i,
        go = Math.min(left, (1 - u) * L);
      b.along = i + u + go / L;
      if (b.along >= R.length) b.along -= R.length;
      left -= go;
    }
    const i = Math.floor(b.along),
      [a, c] = seg(i),
      u = b.along - i,
      x = a[0] + (c[0] - a[0]) * u,
      z = a[1] + (c[1] - a[1]) * u;
    b.pos.set(x, this.support(x, z, b.pos.y + WALK.step), z);
  }
}
