// A training stone uses a non-indexed mesh. Give a shared position across
// material seams one proximity value, including the vertices at the poles.
const samples = new WeakMap();
const W = 9;
const cell = x => Math.min(W - 1, Math.max(0, Math.floor(x * (W / 2.8) + .5 * W)));

function uniquePositions(position) {
  const known = samples.get(position);
  if (known && known.version === position.version) return known;
  const remap = position.count < 65536 ? new Uint16Array(position.count) : new Uint32Array(position.count);
  const keys = new Map(), points = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    // The stone vertices are within ±1.4 in local space. Three signed
    // 17-bit cells fit into a JavaScript integer without rounding.
    const key = (Math.round(x * 32768) * 131072 + Math.round(y * 32768)) * 131072 + Math.round(z * 32768);
    let index = keys.get(key);
    if (index === undefined) {
      index = keys.size;
      keys.set(key, index);
      points.push(x, y, z);
    }
    remap[i] = index;
  }
  const first = new Int32Array(W * W * W).fill(-1), next = new Int32Array(points.length / 3);
  for (let i = 0, j = 0; i < next.length; i++, j += 3) {
    const k = cell(points[j]) + W * (cell(points[j + 1]) + W * cell(points[j + 2]));
    next[i] = first[k];
    first[k] = i;
  }
  const entry = { remap, xyz: Float32Array.from(points), first, next, version: position.version };
  samples.set(position, entry);
  return entry;
}

// The tree and the stone's matrix are both in garden space, Y up, metres.
// Return zero in open light and one at the most sheltered points. Each
// tapered segment uses the same vertical flattening as the wood surface.
export function stoneShade(tree, geometry, matrix) {
  const position = geometry.attributes.position;
  const out = new Float32Array(position.count);
  const m = matrix.elements;
  const scale = Math.hypot(m[0], m[1], m[2]);
  if (!tree?.branches?.length || scale < 1e-6) return out;
  const { remap, xyz, first, next } = uniquePositions(position);
  const shade = new Float32Array(xyz.length / 3);
  const points = new Float32Array(xyz.length);
  for (let j = 0; j < xyz.length; j += 3) {
    const x = xyz[j], y = xyz[j + 1], z = xyz[j + 2];
    points[j] = m[0] * x + m[4] * y + m[8] * z;
    points[j + 1] = m[1] * x + m[5] * y + m[9] * z;
    points[j + 2] = m[2] * x + m[6] * y + m[10] * z;
  }
  const upright = m[0] === m[5] && m[0] === m[10] && m[0] > 0 &&
    !m[1] && !m[2] && !m[4] && !m[6] && !m[8] && !m[9];
  for (const axis of tree.branches) {
    const root = axis.kind === 'root';
    if (!root && axis.kind !== 'trunk' && axis.kind !== 'prop') continue;
    const { points: line, radii } = axis;
    const sy = root ? 1 / .74 : 1;
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k];
      const threshold = 1.68 * scale + 1.74 * Math.max(radii[k - 1], radii[k]);
      const x = a.x - m[12], y = a.y - m[13], z = a.z - m[14];
      const u = b.x - a.x, v = b.y - a.y, w = b.z - a.z;
      if (Math.abs(x) > threshold + Math.abs(u) || Math.abs(y) > threshold + Math.abs(v) ||
          Math.abs(z) > threshold + Math.abs(w)) continue;
      const inv = 1 / (u * u + sy * sy * v * v + w * w || 1e-12);
      // A stone is scaled uniformly. A short piece of wood reaches
      // only a small part of its surface. Visit just those local cells.
      const reach = .184 * scale + 1.67 * Math.max(radii[k - 1], radii[k]);
      const lx = upright ? cell((x + Math.min(0, u) - reach) / scale) : 0;
      const hx = upright ? cell((x + Math.max(0, u) + reach) / scale) : W - 1;
      const ly = upright ? cell((y + Math.min(0, v) - reach / sy) / scale) : 0;
      const hy = upright ? cell((y + Math.max(0, v) + reach / sy) / scale) : W - 1;
      const lz = upright ? cell((z + Math.min(0, w) - reach) / scale) : 0;
      const hz = upright ? cell((z + Math.max(0, w) + reach) / scale) : W - 1;
      for (let iz = lz; iz <= hz; iz++) for (let iy = ly; iy <= hy; iy++) for (let ix = lx; ix <= hx; ix++) {
        for (let i = first[ix + W * (iy + W * iz)]; i >= 0; i = next[i]) {
          const j = i * 3;
          const px = points[j], py = points[j + 1], pz = points[j + 2];
          const dx = px - x, dy = py - y, dz = pz - z;
          const t = Math.max(0, Math.min(1, (dx * u + dy * v * sy * sy + dz * w) * inv));
          const r = radii[k - 1] + t * (radii[k] - radii[k - 1]);
          const rx = dx - t * u, ry = dy - t * v, rz = dz - t * w;
          const d2 = rx * rx + ry * ry * sy * sy + rz * rz;
          // The footprint spans at least the local vertex spacing. Very
          // fine roots cast a lighter penumbra across the coarse stone mesh.
          const soft = .184 * scale + .67 * r;
          if (d2 >= (r + soft) ** 2) continue;
          const facing = -(rx * px + ry * py + rz * pz) / (scale * (soft + r));
          const light = Math.max(0, Math.min(1, .61 + facing * 1.16));
          const edge = Math.min(1, (r + soft - Math.sqrt(d2)) / soft);
          const cover = edge * edge * (3 - 2 * edge) * light * r / (r + .036 * scale);
          if (cover > shade[i]) shade[i] = cover;
        }
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = shade[remap[i]];
  return out;
}
