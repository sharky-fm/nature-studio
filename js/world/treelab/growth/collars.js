import { V, clamp, smooth } from './core.js';

// A branch collar is asymmetric. The loaded underside develops a long raised
// ridge and the acute crotch collects a narrow dark crease. Evaluate the
// neighbouring tapered axis only in a short window around each union.
export function healForks(ranges, positions, normals, bark, maple = false) {
  const p = new V(), closest = new V(), other = new V(), normal = new V(), tangent = new V();
  // Adjacent forks can share a vertex, especially among the root buttresses.
  // Resolve the strongest union once so adding neighbours cannot fold the skin.
  let count = 0, longest = 0;
  for (const { base, stride, rows, axis } of ranges.values()) {
    count = Math.max(count, base + stride * rows);
    longest = Math.max(longest, axis.spurHost || axis.exposedBase ? rows : axis.points.length);
  }
  const lift = new Float32Array(count), strength = new Float32Array(count);
  const field = new Float32Array(count * 3);
  const segments = new Float64Array(longest * 9);
  function dress(surface, start, end, neighbour, lo, hi, size) {
    const { base, stride, sub } = surface;
    const first = base + stride * Math.max(0, Math.floor(start * sub));
    const last = base + stride * (Math.min(surface.rows - 1, Math.ceil(end * sub)) + 1);
    const path = neighbour.axis.points, radii = neighbour.axis.radii;
    const min = Math.max(0, Math.floor(lo)), max = Math.min(path.length - 1, Math.ceil(hi));
    const pressure = surface.axis.fig === 1 || neighbour.axis.fig === 1
      || (surface.axis.loaded && neighbour.axis.loaded);
    const reach = size * (pressure ? 1.94 : 1.45);
    // Prepare each local segment once instead of rebuilding its projection
    // for every surrounding bark vertex. Entries store start, delta, 1/L²,
    // starting radius and change in radius.
    let used = 0;
    const saddle = (surface.axis.exposedBase && neighbour.axis.spurHost)
      || (neighbour.axis.exposedBase && surface.axis.spurHost);
    if (saddle) {
      // Fine, exposed deadwood has a rolled lip rather than a bark crease.
      // Use the bent skin of the fork itself so both sides meet on its ridge.
      const n = neighbour.stride - 1;
      let x = 0, y = 0, z = 0, r = 0;
      for (let row = min * neighbour.sub; row <= max * neighbour.sub; row++) {
        const off = neighbour.base + row * neighbour.stride;
        let sx = 0, sy = 0, sz = 0;
        for (let i = 0; i < n; i++) {
          const k = (off + i) * 3;
          sx += positions[k]; sy += positions[k + 1]; sz += positions[k + 2];
        }
        sx /= n; sy /= n; sz /= n;
        const radius = bark[4 * off];
        if (row > min * neighbour.sub) {
          segments[used] = x; segments[used + 1] = y; segments[used + 2] = z;
          p.set(sx-x, sy-y, sz-z).toArray(segments, used + 3);
          segments[used + 6] = 1 / (p.lengthSq() || 1);
          segments[used + 7] = r;
          segments[used + 8] = radius - r;
          used += 9;
        }
        x = sx; y = sy; z = sz; r = radius;
      }
    } else for (let j = min; j < max; j++) {
      const a = path[j], b = path[j + 1];
      a.toArray(segments, used);
      p.subVectors(b, a).toArray(segments, used + 3);
      segments[used + 6] = 1 / (p.lengthSq() || 1);
      segments[used + 7] = radii[j];
      segments[used + 8] = radii[j + 1] - radii[j];
      used += 9;
    }
    for (let i = first; i < last; i++) {
      const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2];
      let gap = reach, found = false;
      for (let j = 0; j < used; j += 9) {
        const dx = px - segments[j], dy = py - segments[j + 1], dz = pz - segments[j + 2];
        const vx = segments[j + 3], vy = segments[j + 4], vz = segments[j + 5];
        const t = clamp((dx * vx + dy * vy + dz * vz) * segments[j + 6]);
        const x = dx - t * vx, y = dy - t * vy, z = dz - t * vz;
        const r = segments[j + 7] + t * segments[j + 8];
        const sq = x * x + y * y + z * z;
        if (gap + r <= 0 || sq >= (gap + r) * (gap + r) || !sq) continue;
        const distance = Math.sqrt(sq);
        gap = distance - r;
        closest.set(x, y, z).multiplyScalar(1 / distance);
        found = true;
      }
      if (!found || gap < -size * 0.83) continue;
      normal.fromArray(normals, i * 3);
      const facing = normal.dot(closest);
      const load = clamp(0.6 - normal.y * 0.36);
      const blend = smooth(1 - Math.max(0, gap) / (size * (pressure ? 1.65 : 0.65 + load * 0.8)));
      const fade = smooth(1 + Math.min(0, gap) / (size * 0.84));
      const relief = blend * fade * (1 - smooth(bark[4 * i + 2] * 8));
      // A collar may reach the much thinner end of its supporting branch.
      // Bound displacement in terms of the local ring, so the relief cannot
      // push adjacent vertices past one another at the tapered tip.
      const local = bark[4 * i];
      const scale = Math.min(size, local * Math.min(1, 14 / (stride - 1)));
      const mapleFork = maple && !surface.axis.cut && !neighbour.axis.cut;
      // A narrow groove separates the outer fold from the trunk.
      // Leave root contacts and exposed ends on their original profiles.
      const loadedFork = !saddle && !pressure && surface.axis.kind !== 'root'
        && neighbour.axis.kind !== 'root' && !surface.axis.cut && !neighbour.axis.cut;
      const rim = loadedFork ? smooth((size-.012)/.059) * smooth((stride-5)/10) : 0;
      const shoulder = rim * Math.exp(-(((gap / size - .35) * 4.5) ** 2));
      const inset = rim * Math.exp(-(((gap / size - .064) * 7.1) ** 2));
      const depth = (0.044 + .074*shoulder - .032*inset + load * 0.091) * scale * relief * (saddle ? 1.89 : mapleFork && stride < 32 ? 1.19 : 1);
      // Keep the two surfaces distinct below the cambium. Lift the visible
      // edge and average both normal fields only within the swelling.
      lift[i] = Math.max(lift[i], depth);
      if (strength[i] >= relief) continue;
      strength[i] = relief;
      other.copy(closest);
      if (facing < -0.82) other.addScaledVector(tangent, 0.24);
      normal.lerp(other, relief * (saddle || pressure ? .508 : mapleFork && stride > 32 ? .323 : .43)).normalize().toArray(field, i * 3);
      const j = 4 * i;
      bark[j + 1] *= 1 - inset*(.171+.171*load) + .038*shoulder;
      bark[j + 1] *= 1 - relief * (0.095 + 0.16 * Math.max(0, -facing));
      if (saddle) {
        const union = smooth(relief * 1.24);
        const shade = .81 - smooth(.34 - facing) * .222;
        bark[j + 1] += union * (shade - bark[j + 1]);
      }
      if (pressure) bark[j + 1] *= 1 - .12 * relief * smooth(.49 - facing * .52);
      if (mapleFork) {
        // Occlusion is strongest where the two outward normals oppose
        // one another. Convex shoulders receive mostly skylight.
        const hollow = smooth(.51 - facing * .58);
        bark[j + 1] *= 1 - relief * (.044 + .26 * hollow);
      }
      // Negative values describe exposed deadwood all the way through a fork.
      if (bark[j + 3] >= 0) bark[j + 3] = Math.max(bark[j + 3], blend);
    }
  }
  for (const child of ranges.values()) {
    const axis = child.axis;
    if (!axis.parentId || axis.kind === 'prop' && axis.fig !== 1 && !axis.loaded) continue;
    const parent = ranges.get(axis.parentId);
    if (!parent) continue;
    const { points, radii } = parent.axis;
    const at = Math.min(axis.at, points.length - 1);
    const j = Math.max(0, Math.min(points.length - 2, Math.floor(at)));
    const r = radii[j] + (radii[j + 1] - radii[j]) * (at - j);
    const size = axis.fig === 1 ? Math.min(r, Math.max(axis.radii[0], .86 * axis.radii[1]))
      : Math.min(r, axis.radii[0]);
    if (size < 0.003 || size < r * 0.12) continue;
    tangent.subVectors(points[j + 1], points[j]).normalize();
    const root = axis.kind === 'root';
    const a = axis.points;
    const d = r * 1.6 + size * 1.6;
    let last = 1;
    while (last < a.length - 1 && a[last].distanceToSquared(a[0]) < d * d) last++;
    const extent = root ? 1.4 : 2.2;
    dress(child, 0, last, parent, at - extent, at + extent, size);
    dress(parent, at - extent, at + extent, child, 0, last, size);
  }
  for (let i = 0; i < count; i++) {
    if (!strength[i]) continue;
    const j = i * 3;
    p.fromArray(positions, j).addScaledVector(normal.fromArray(normals, j), lift[i]);
    p.toArray(positions, j);
    normal.fromArray(field, j).toArray(normals, j);
  }
}
