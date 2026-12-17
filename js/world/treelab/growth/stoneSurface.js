// The garden uses a single irregular stone mesh with uniform scaling.
// Cache its highest surface in local XZ for all placements and tree ages.
const cache = new WeakMap();
const N = 65, SCALE = (N - 1) / 2.8, CENTER = (N - 1) / 2;

function heightField(geometry) {
  const field = new Float32Array(N * N).fill(-2);
  const p = geometry.attributes.position, indices = geometry.index?.array;
  const length = indices ? indices.length : p.count;
  for (let f = 0; f < length; f += 3) {
    const a = indices ? indices[f] : f;
    const b = indices ? indices[f + 1] : f + 1;
    const c = indices ? indices[f + 2] : f + 2;
    const x = p.getX(a) * SCALE + CENTER, y = p.getY(a), z = p.getZ(a) * SCALE + CENTER;
    const ax = p.getX(b) * SCALE + CENTER - x, az = p.getZ(b) * SCALE + CENTER - z;
    const bx = p.getX(c) * SCALE + CENTER - x, bz = p.getZ(c) * SCALE + CENTER - z;
    const ay = p.getY(b) - y, by = p.getY(c) - y;
    const det = ax * bz - az * bx;
    if (Math.abs(det) < 1e-8) continue;
    const i0 = Math.max(0, Math.ceil(x + Math.min(0, ax, bx)));
    const i1 = Math.min(N - 1, Math.floor(x + Math.max(0, ax, bx)));
    const j0 = Math.max(0, Math.ceil(z + Math.min(0, az, bz)));
    const j1 = Math.min(N - 1, Math.floor(z + Math.max(0, az, bz)));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const u = ((i - x) * bz - (j - z) * bx) / det;
        const v = ((j - z) * ax - (i - x) * az) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
        const k = i + j * N;
        field[k] = Math.max(field[k], y + ay * u + by * v);
      }
    }
  }
  cache.set(geometry, field);
  return field;
}

function height(field, x, z) {
  const u = x * SCALE + CENTER, v = z * SCALE + CENTER;
  if (u < 0 || u >= N - 1 || v < 0 || v >= N - 1) return -2;
  const i = u | 0, j = v | 0, k = i + N * j;
  const a = field[k] + (u - i) * (field[k + 1] - field[k]);
  const b = field[k + N] + (u - i) * (field[k + N + 1] - field[k + N]);
  return a + (b - a) * (v - j);
}

const SECTION = [[0, 0, 0.77]];
for (const radius of [0.56, 0.92]) {
  for (let j = 0; j < 10; j++) {
    const angle = 2 * Math.PI * j / 10;
    SECTION.push([radius * Math.cos(angle), radius * Math.sin(angle), 0.77 * Math.sqrt(1 - radius * radius)]);
  }
}

export function fitRoot(axis, stone, geometry) {
  const field = cache.get(geometry) || heightField(geometry);
  const { points, radii } = axis;
  const R = stone.radius;
  const contacts = [];
  // Each root cross-section is vertically flattened. Probe its underside
  // across the width of the root as it travels over the stone.
  for (let j = 0; j < points.length - 1; j++) {
    const a = points[j], b = points[j + 1];
    const dx = b.x - a.x, dz = b.z - a.z, fromX = a.x - stone.x, fromZ = a.z - stone.z;
    const distance = Math.sqrt(dx * dx + dz * dz) || 1e-6;
    const reach = 1.35 * R + Math.max(radii[j], radii[j + 1]);
    if (Math.abs(fromX) > reach + Math.abs(dx) || Math.abs(fromZ) > reach + Math.abs(dz)) continue;
    const interval = axis.feeder ? .048 : .13;
    const n = Math.max(3, Math.min(24, Math.ceil(distance / (R * interval))));
    const spread = Math.min(2.3, Math.max(0.8, 0.56 * R / distance));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const x = (fromX + dx * t) / R, z = (fromZ + dz * t) / R;
      const r = (radii[j] + t * (radii[j + 1] - radii[j])) / R;
      if (x * x + z * z > (1.36 + r) ** 2) continue;
      // If a buttress is as wide as its support, include the flared
      // lower rim in the lateral probes of the stone.
      const pad = axis.bearing ? Math.min(1, Math.max(0, (r - .38) * 2.4)) : 0;
      const side = r * (1 + .16 * pad);
      let roof = -Infinity;
      for (let l = 0; l < SECTION.length; l++) {
        const top = height(field, x + SECTION[l][0] * side, z + SECTION[l][1] * side);
        if (top > -0.8) roof = Math.max(roof, top + SECTION[l][2] * r);
      }
      const y = stone.y + R * (roof + 0.012);
      const depth = y - (a.y * (1 - t) + b.y * t);
      if (depth > 0) contacts.push({ j, t, y, spread, depth, load: 0 });
    }
  }
  if (!contacts.length) return;
  // A reaction at one contact helps support the neighbouring sections of
  // the root. Solve the reactions together so they can relax when another
  // contact takes the load. This avoids a tall arch over a flat-topped rock.
  const n = points.length;
  const mean = contacts.reduce((sum, c) => sum + c.spread, 0) / contacts.length;
  const spread = Math.max(0.56, Math.min(1.4, mean * 0.74));
  const weights = new Float64Array(n * n);
  // The parent insertion stays fixed at node zero.
  for (let i = 1; i < n; i++) {
    for (let k = 1; k < n; k++) {
      const q = Math.abs(i - k) / spread;
      weights[i * n + k] = (1 + q) * Math.exp(-q);
    }
  }
  if (axis.rootKnee) {
    // The fine tail emerging beyond a ledge is more flexible than the
    // thick bearing wood. Reduce the distance over which it carries load
    // once it clears the stone, leaving actual contacts intact.
    for (let i = 3; i < n; i++) {
      const p = points[i];
      const d = Math.hypot(p.x - stone.x, p.z - stone.z) / R;
      const u = Math.min(1, Math.max(0, (d - 1.23) * 1.42));
      const loading = 1 - u * u * (3 - 2 * u) * Math.min(.78, (i - 2) * .35);
      for (let j = 1; j < n; j++) {
        weights[i * n + j] *= loading;
        weights[j * n + i] *= loading;
      }
    }
  }
  contacts.sort((a, b) => b.depth - a.depth);
  for (let pass = 0; pass < 9; pass++) {
    let worst = 0;
    for (const c of contacts) {
      const { j, t } = c, u = 1 - t;
      const gap = c.y - (points[j].y * u + points[j + 1].y * t);
      if (gap <= 0 && (!c.load || pass === 8)) continue;
      const lo = j * n, hi = (j + 1) * n;
      const response = u * u * weights[lo + j] + t * t * weights[hi + j + 1] + 2 * u * t * weights[lo + j + 1];
      // Soften constraints next to the fixed base to avoid a vertical kink.
      const slack = Math.max(0, (axis.feeder ? .198 : .45) - response);
      const next = Math.max(0, c.load + (gap - slack * c.load) / (response + slack));
      const change = next - c.load;
      c.load = next;
      worst = Math.max(worst, Math.abs(change));
      for (let k = 1; k < n; k++) points[k].y += change * (u * weights[lo + k] + t * weights[hi + k]);
    }
    if (worst < 0.001 * R) break;
  }
}
