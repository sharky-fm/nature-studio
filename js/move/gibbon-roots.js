// The buttresses of the giants in the grove: drawn (js/world/grove-draw.js buttress()), but no limbs. Who runs past a giant goes round them, and
// the lens stays out of them. A plain list of fins from the plan; no three.js, no DOM.
//   const R = new Roots(grove.plan);   R.at(x, y, z, r) → is a ball in one of them?   R.steer(S, dt) turns { x, y, z, vx, vz } along the fin it would run into
import { GIBBON } from './gibbon-size.js';
import { ridge } from '../world/grove-plan.js';
const { abs, min, sqrt } = Math,
  STEP = 0.35,
  SIDE = 0.16,
  TURN = 1.3; // m: what he steps over; half of him; m/s
export class Roots {
  constructor(plan) {
    this.giants = plan.trees
      .filter((t) => plan.roots.some((r) => r.tree === t.id))
      .map((t) => ({
        x: t.x,
        z: t.z,
        r: t.r * 0.45 + 0.8 * Math.max(...plan.roots.filter((r) => r.tree === t.id).map((r) => r.length)),
      }));
    const T = new Map(plan.trees.map((t) => [t.id, t]));
    this.fins = plan.roots.map((r) => {
      const t = T.get(r.tree);
      return {
        x: t.x,
        y: t.y,
        z: t.z,
        sx: Math.sin(r.yaw),
        cz: Math.cos(r.yaw),
        from: t.r * 0.45,
        L: r.length,
        h: r.height,
        w: r.thick,
        bend: Math.sin(r.yaw * 7) * 0.3,
      };
    });
  }
  // is (x, z) within r of a fin that is higher than y there? → the fin
  over(x, y, z, r) {
    for (const f of this.fins) {
      const dx = x - f.x,
        dz = z - f.z,
        a = dx * f.sx + dz * f.cz;
      if (a < f.from || a > f.from + f.L + r || y > f.y + f.h + 0.2) continue;
      const u = min(1, (a - f.from) / f.L);
      if (
        abs(dx * f.cz - dz * f.sx - a * f.bend * u * u) < f.w * (1.25 - 0.75 * u) + r &&
        y < f.y + f.h * ridge(u) + 0.15
      )
        return f;
    }
    return null;
  }
  at(x, y, z, r) {
    return this.over(x, y - r, z, r) !== null;
  }
  // `by`: he runs past and does not want to climb: round the whole foot of the giant, in a bow, not into a corner of it
  steer(S, dt, by = false) {
    if (by)
      for (const g of this.giants) {
        const x = S.x - g.x,
          z = S.z - g.z,
          d = sqrt(x * x + z * z) || 1e-6,
          n = (S.vx * x + S.vz * z) / d;
        if (d > g.r + 1 || n >= 0) continue;
        const sp = sqrt(S.vx * S.vx + S.vz * S.vz);
        if (sp < 1.5) continue;
        const c = min(1, g.r + 1 - d),
          s = (S.vx * z - S.vz * x) / d,
          e = n * (1 - c),
          q = sqrt(Math.max(0, sp * sp - e * e)) * (s < 0 ? -1 : 1);
        S.vx = (x * e + z * q) / d;
        S.vz = (z * e - x * q) / d;
      }
    const y = S.y - GIBBON.hip + STEP,
      f = this.over(S.x + S.vx * dt, y, S.z + S.vz * dt, SIDE);
    if (!f) return;
    const x = S.x - f.x,
      z = S.z - f.z,
      a = x * f.sx + z * f.cz,
      u = min(1, Math.max(0, (a - f.from) / f.L)),
      k = 3 * f.bend * u * u,
      q = sqrt(1 + k * k),
      tx = (f.sx + f.cz * k) / q,
      tz = (f.cz - f.sx * k) / q;
    // along the fin, with its bend, and always out to its end: into the corner at the trunk there is no way on. A little off it when he is too near; no harder than TURN a step
    const side = x * f.cz - z * f.sx - a * f.bend * u * u > 0 ? 0.5 : -0.5,
      v = Math.max(S.vx * tx + S.vz * tz, 2.6);
    let ax = tx * v + f.cz * side - S.vx,
      az = tz * v - f.sx * side - S.vz;
    const n = sqrt(ax * ax + az * az),
      m = n > TURN ? TURN / n : 1;
    S.vx += ax * m;
    S.vz += az * m;
  }
}
