// A coarse vertical optical-depth field for a single winter specimen. Each
// internode deposits its horizontal silhouette, distributed between adjacent
// columns. Summing from the crown down gives the shelter at every elevation.
// The field is CPU-only and is never built for a non-snow surface.
export function createSnowExposure(tree) {
  const { min, max } = tree.bounds;
  const extent = Math.max(max.x - min.x, max.z - min.z, 0.01);
  const height = Math.max(max.y - min.y, 0.01);
  const evergreen = tree.species === 'pine' || tree.species === 'sequoia';
  const width = tree.lod === 2 ? 24 : tree.lod === 1 ? 34 : 44;
  const layers = Math.max(16, Math.min(54, Math.ceil(height * width / extent)));
  const plane = width * width;
  const field = new Float32Array(plane * layers);
  const scale = (width - 6) / extent, vertical = (layers - 3) / height;
  const ox = 2.5 - min.x * scale, oz = 2.5 - min.z * scale, oy = 1 - min.y * vertical;

  function deposit(x, y, z, amount) {
    if (x < 0 || x >= width - 1 || z < 0 || z >= width - 1 || y < 0 || y >= layers - 1) return;
    const i = x | 0, j = z | 0;
    const address = i + j * width + (y | 0) * plane;
    const u = x - i, v = z - j;
    field[address] += amount * (1 - u) * (1 - v);
    field[address + 1] += amount * u * (1 - v);
    field[address + width] += amount * (1 - u) * v;
    field[address + width + 1] += amount * u * v;
  }

  for (const axis of tree.branches) {
    // Evergreen spray coverage already includes the terminal twigs.
    if (axis.kind === 'root' || (evergreen && axis.order > 2)) continue;
    const { points, radii } = axis;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const r = (radii[i - 1] + radii[i]) * 0.5 * scale;
      if (r < 0.004) continue;
      const dx = (b.x - a.x) * scale, dz = (b.z - a.z) * scale;
      const dy = (b.y - a.y) * vertical;
      const length = Math.sqrt(dx * dx + dz * dz);
      const n = Math.max(1, Math.ceil(Math.max(length, Math.abs(dy))));
      const mass = Math.min(5, (2 * length + Math.abs(dy) * r) * r / n);
      const x = a.x * scale + ox, z = a.z * scale + oz, y = a.y * vertical + oy;
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n;
        const u = x + dx * t, v = z + dz * t, w = y + dy * t;
        if (r <= 0.8) deposit(u, w, v, mass);
        else {
          const d = Math.min(2.2, r * 0.57);
          deposit(u, w, v, 0.32 * mass);
          deposit(u - d, w, v, 0.17 * mass);
          deposit(u + d, w, v, 0.17 * mass);
          deposit(u, w, v - d, 0.17 * mass);
          deposit(u, w, v + d, 0.17 * mass);
        }
      }
    }
  }
  if (evergreen) {
    // The evergreen sprays are porous. Distant trees have fewer, larger
    // sprays per internode, so each represents a correspondingly wider pad.
    const area = (tree.species === 'pine' ? 0.00049 : 0.00041) * (width - 6) ** 2;
    const samples = tree.lod === 2 ? (tree.species === 'pine' ? 13 : 10) : tree.lod === 1 ? 2.15 : 1;
    for (const { a, b, vigor } of tree.shoots) {
      deposit((a.x + b.x) * scale * 0.5 + ox, (a.y + b.y) * vertical * 0.5 + oy,
        (a.z + b.z) * scale * 0.5 + oz, area * samples * (0.45 + 0.55 * (vigor ?? 1)));
    }
  }
  for (let i = field.length - plane - 1; i >= 0; i--) field[i] += field[i + plane];

  function depth(x, z, layer, t) {
    if (x < 0 || x >= width - 1 || z < 0 || z >= width - 1) return 0;
    const i = x | 0, j = z | 0;
    const u = x - i, v = z - j, k = layer + j * width + i, h = k + plane;
    const a = (field[k] * (1 - u) + field[k + 1] * u) * (1 - v)
      + (field[k + width] * (1 - u) + field[k + width + 1] * u) * v;
    const b = (field[h] * (1 - u) + field[h + 1] * u) * (1 - v)
      + (field[h + width] * (1 - u) + field[h + width + 1] * u) * v;
    return a + t * (b - a);
  }

  // Query once per ring or spray in tree-local metres. A short vertical
  // offset clears self-shadowing. The wide footprint softens grid boundaries.
  return function snowExposure(point, radius = 0) {
    const y = Math.max(0, (point.y + radius) * vertical + oy + 0.86);
    if (y >= layers - 1) return 1;
    const layer = (y | 0) * plane, t = y - (y | 0);
    const x = point.x * scale + ox, z = point.z * scale + oz;
    const d = Math.min(2.5, 0.6 + radius * scale * 0.68);
    const shelter = 0.44 * depth(x, z, layer, t) + 0.14 * (
      depth(x + d, z, layer, t) + depth(x - d, z, layer, t) +
      depth(x, z + d, layer, t) + depth(x, z - d, layer, t));
    return Math.exp(-0.84 * shelter);
  };
}
