import { fitRoot } from './stoneSurface.js';

// Each contact is solved as a continuous tapered segment. Spreading a correction
// across nearby nodes keeps long internodes from threading through a small stone.
export function routeAroundStones(axis, obstacles, obstacleGeometry) {
  const { points, radii, kind } = axis;
  const root = kind === 'root';
  const end = points.length - 1;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity;
  let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i <= end; i++) {
    const p = points[i], r = radii[i] * 1.15;
    if (p.x - r < x0) x0 = p.x - r;
    if (p.y - r < y0) y0 = p.y - r;
    if (p.z - r < z0) z0 = p.z - r;
    if (p.x + r > x1) x1 = p.x + r;
    if (p.y + r > y1) y1 = p.y + r;
    if (p.z + r > z1) z1 = p.z + r;
  }
  for (const sphere of obstacles) {
    const { x, y, z, radius } = sphere;
    // Ground-level stones deflect roots. Moving an established trunk to
    // clear one stone could drive the whole root junction into another.
    if (kind === 'trunk' && y - radius <= Math.max(0, points[1].y)) continue;
    if (!(radius > 0)) continue;
    const shaped = root && obstacleGeometry?.attributes?.position;
    const reach = shaped ? 1.4 * radius : radius;
    if (x - reach > x1 || x + reach < x0 ||
        y - reach > y1 || y + reach < y0 ||
        z - reach > z1 || z + reach < z0) continue;
    if (shaped) {
      fitRoot(axis, sphere, obstacleGeometry);
      continue;
    }
    const limit = root ? 4 : 3;
    for (let step = 0; step < limit; step++) {
      let depth = 0, dx = 0, dy = 0, dz = 0, at = 0;
      let px = 0, py = 0, pz = 0, reach = 0;
      for (let i = 0; i < end; i++) {
        const a = points[i], b = points[i + 1];
        const sx = b.x - a.x, sy = b.y - a.y, sz = b.z - a.z;
        const len = sx * sx + sy * sy + sz * sz;
        const t = Math.min(1, Math.max(0, ((x - a.x) * sx + (y - a.y) * sy + (z - a.z) * sz) / (len || 1)));
        const rx = a.x + sx * t - x, ry = a.y + sy * t - y, rz = a.z + sz * t - z;
        const thick = radii[i] * (1 - t) + radii[i + 1] * t;
        const r = radius * 1.015 + thick * (root ? 0.74 : 1.087);
        const distanceSq = rx * rx + ry * ry + rz * rz;
        if (distanceSq >= r * r || i + t < 0.01) continue;
        const dist = Math.sqrt(distanceSq);
        if (r - dist <= depth) continue;
        depth = r - dist;
        at = i + t;
        px = rx + x; py = ry + y; pz = rz + z;
        reach = Math.max(Math.sqrt(len) * 0.76, r * (root ? 0.91 : 1.31));
        if (root) {
          // A root running along soil wraps the stone rather than diving below it.
          const lift = Math.sqrt(Math.max(0, r * r - rx * rx - rz * rz)) - ry;
          dx = rx * depth * 0.47 / r; dz = rz * depth * 0.47 / r;
          dy = Math.max(0, lift);
        } else {
          let nx = rx, ny = ry, nz = rz;
          if (dist < r * 0.15) {
            const vertical = Math.abs(sy) > Math.sqrt(len) * 0.72;
            const side = vertical ? sx : sy;
            const dot = side / (len || 1);
            nx += ((vertical ? 1 : 0) - dot * sx) * r * 0.37;
            ny += ((vertical ? 0 : 1) - dot * sy) * r * 0.37;
            nz -= dot * sz * r * 0.37;
          }
          const gain = depth / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          dx = nx * gain; dy = ny * gain; dz = nz * gain;
        }
      }
      if (depth <= radius * 0.001) break;
      const invRange = 0.5 / (reach * reach);
      const weight = i => {
        if (!i) return 0;
        const p = points[i];
        const u = p.x - px, v = p.y - py, w = p.z - pz;
        return Math.exp(-(u * u + v * v + w * w) * invRange);
      };
      const j = Math.floor(at), k = at - j;
      const inv = 1 / Math.max(0.54, weight(j) * (1 - k) + weight(Math.min(end, j + 1)) * k);
      for (let i = 1; i <= end; i++) {
        const p = points[i], amount = weight(i) * inv;
        p.x += dx * amount; p.y += dy * amount; p.z += dz * amount;
      }
    }
  }
}
