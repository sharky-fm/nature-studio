// A draped root crosses the exposed shoulder of a training stone. The top
// height field solves the approach. A radial query continues over the lip
// and along the shaded, sometimes undercut side of the same mesh.
const surfaces = new WeakMap();
const N = 12;
function bin(x) { return min(N - 1, max(0, Math.floor((1 + x) * N * .5))); }
const { cos, sin, atan2, hypot, min, max, sqrt } = Math;
const ramp = x => { const t = min(1, max(0, x)); return t * t * (3 - 2 * t); };

export function shell(geometry) {
  const known = surfaces.get(geometry);
  if (known) return known;
  const p = geometry.attributes.position, index = geometry.index?.array;
  const count = index ? index.length : p.count;
  const faces = new Float64Array(count * 3);
  const cells = Array.from({ length: N * N * N }, () => []);
  let end = 0;
  for (let f = 0; f < count; f += 3) {
    const a = index ? index[f] : f;
    const b = index ? index[f + 1] : f + 1;
    const c = index ? index[f + 2] : f + 2;
    const ax = p.getX(a), ay = p.getY(a), az = p.getZ(a);
    const bx = p.getX(b), by = p.getY(b), bz = p.getZ(b);
    const cx = p.getX(c), cy = p.getY(c), cz = p.getZ(c);
    const ux = by * cz - bz * cy, uy = bz * cx - bx * cz, uz = bx * cy - by * cx;
    const det = ax * ux + ay * uy + az * uz;
    if (Math.abs(det) < 1e-10) continue;
    // A projected point is a normalized convex combination of the three
    // vertex directions. The least pairwise dot product bounds the
    // normalization, including near an angular cell boundary.
    const la = hypot(ax, ay, az), lb = hypot(bx, by, bz), lc = hypot(cx, cy, cz);
    const ab = (ax * bx + ay * by + az * bz) / (la * lb);
    const bc = (bx * cx + by * cy + bz * cz) / (lb * lc);
    const ca = (cx * ax + cy * ay + cz * az) / (lc * la);
    const dot = min(ab, bc, ca), grow = dot > 0 ? 1 / sqrt(dot) : 1e9;
    const low = a => bin(a < 0 ? a * grow : a);
    const high = a => bin(a > 0 ? a * grow : a);
    const x0 = low(min(ax / la, bx / lb, cx / lc)), x1 = high(max(ax / la, bx / lb, cx / lc));
    const y0 = low(min(ay / la, by / lb, cy / lc)), y1 = high(max(ay / la, by / lb, cy / lc));
    const z0 = low(min(az / la, bz / lb, cz / lc)), z1 = high(max(az / la, bz / lb, cz / lc));
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) cells[x + N * (y + N * z)].push(end);
    }
    const inv = 1 / det;
    faces[end++] = ux * inv;
    faces[end++] = uy * inv;
    faces[end++] = uz * inv;
    faces[end++] = (cy * az - cz * ay) * inv;
    faces[end++] = (cz * ax - cx * az) * inv;
    faces[end++] = (cx * ay - cy * ax) * inv;
    faces[end++] = (ay * bz - az * by) * inv;
    faces[end++] = (az * bx - ax * bz) * inv;
    faces[end++] = (ax * by - ay * bx) * inv;
  }
  // Invert each triangle's three radius vectors once. The signs of the
  // barycentric coordinates locate the ray and their sum gives its depth.
  function reach(x, y, z, pad) {
    const candidates = cells[bin(x) + N * (bin(y) + N * bin(z))];
    for (let k = 0; k < candidates.length; k++) {
      const i = candidates[k];
      const u = faces[i] * x + faces[i + 1] * y + faces[i + 2] * z;
      if (u < -1e-8) continue;
      const v = faces[i + 3] * x + faces[i + 4] * y + faces[i + 5] * z;
      if (v < -1e-8) continue;
      const w = faces[i + 6] * x + faces[i + 7] * y + faces[i + 8] * z;
      if (w < -1e-8) continue;
      const nx = faces[i] + faces[i + 3] + faces[i + 6];
      const ny = faces[i + 1] + faces[i + 4] + faces[i + 7];
      const nz = faces[i + 2] + faces[i + 5] + faces[i + 8];
      return (1 + hypot(nx, ny * .74, nz) * pad) / (u + v + w);
    }
    return 1 + pad;
  }
  surfaces.set(geometry, reach);
  return reach;
}

function tighten(axis, stone, reach, ground, maturity) {
  const { points, radii, bearing } = axis;
  const R = stone.radius;
  let closest = Infinity, at = 0, peak = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const d = hypot(p.x - stone.x, p.y - stone.y, p.z - stone.z) - radii[i];
    if (d < closest) { closest = d; at = i; }
    if (p.y > points[peak].y) peak = i;
  }
  if (bearing && radii[at] > .434 * R) return;
  if (closest > 1.22 * R || points[peak].y - stone.y < .32 * R) return;
  const top = max(1, min(at, peak)), last = points.length - 1;
  const start = max(1, top - 1);
  let free = false, carry = 0;
  for (let i = start; i <= last; i++) {
    const p = points[i], r = radii[i];
    const dx = p.x - stone.x, dy = p.y - stone.y, dz = p.z - stone.z;
    const d = hypot(dx, dz), floor = ground?.(p.x, p.z) ?? 0;
    const off = d / R;
    const active = max(0, min(1, (d - .67 * R) / (.35 * R)));
    if (free || (i > at && dy < -.64 * R)) break;
    if (off > 1.89 || i < top && dy < .18 * R) continue;
    const exiting = i > top && (dy < .42 * R || off > 1.12);
    // As the root turns down, retain most of its height but draw its
    // horizontal reach inwards. Allow a short crooked knee at soil level.
    const turn = atan2(dz, dx);
    const tilt = atan2(dy, exiting && d > R ? R : d);
    const side = exiting ? .043 * sin(i * 2.8 + axis.id) * active : 0;
    const x = cos(turn + side) * cos(tilt), z = sin(turn + side) * cos(tilt), y = sin(tilt);
    const radius = bearing ? reach(x, y, z, .827 * r / R) * R + .0038 * R
      : reach(x, y, z, r / R) * R + min(.018 * R, .19 * r);
    const gap = hypot(dx, dy, dz) - radius;
    const influence = maturity * .957;
    if (gap < .005 * R || (!exiting && gap > .21 * R)) continue;
    const target = p.clone().set(stone.x + x * radius, stone.y + y * radius, stone.z + z * radius);
    if (exiting && p.y - floor < max(.09 * R, 2 * r)) {
      const soil = ground?.(target.x, target.z) ?? 0;
      target.y = min(target.y, soil - .21 * r);
      free = true;
    }
    if (i > top && dy < .12 * R) free = true;
    const bound = p.distanceTo(points[i - 1]);
    const travel = p.distanceTo(target);
    const oldX = p.x, oldZ = p.z;
    p.lerp(target, min(influence, .835 * bound / max(.0001, travel)));
    if (free && bearing) {
      // Keep the buried tail in line with the root that reaches the
      // ground. Ease out the offset across the next three internodes.
      const blend = axis.rootKnee ? .62 : .82;
      for (let n = 1; n <= 3 && i + n < points.length; n++) {
        const weight = blend * (1 - ramp((n - 1) / 2.61));
        const tail = points[i + n];
        tail.x += (p.x - oldX) * weight;
        tail.z += (p.z - oldZ) * weight;
        const earth = ground?.(tail.x, tail.z) ?? 0;
        tail.y = min(tail.y, earth - .37 * radii[i + n]);
      }
      if (!axis.rootKnee && dy < .12 * R) {
        const settle = ramp((.14 * R - dy) / (.25 * R));
        p.y += settle * .74 * (min(p.y, (ground?.(p.x, p.z) ?? 0) - .12 * r) - p.y);
      }
    }
    carry = max(carry, influence);
  }
  if (carry > .14 && bearing && peak > 1 && peak < last) {
    axis.ledge = peak;
  }
  return carry;
}

// Keep the centre of every tapered span outside the local surface.
// A long chord can cut through a convex ledge even when both ends touch
// the stone correctly. Add a control there rather than lifting the ends.
function support(axis, stone, reach, ground, insert) {
  const { points, radii } = axis, R = stone.radius;
  const extra = [], axisBase = points.length;
  if (insert) {
    for (let i = 1; i < axisBase; i++) {
      const a = points[i - 1], b = points[i];
      const distance = b.distanceTo(a);
      if (distance < .264 * R) continue;
      const p = b.clone().lerp(a, .5), r = (radii[i - 1] + radii[i]) * .5;
      const x = p.x - stone.x, y = p.y - stone.y, z = p.z - stone.z;
      const d = hypot(x, y, z);
      if (d > 1.32 * R + r || d < .1 * R || p.y < (ground?.(p.x, p.z) ?? 0) - r) continue;
      const target = reach(x / d, y / d, z / d, r / R) * R;
      if (target - d > max(.011 * R, .075 * r)) {
        const u = (target + .011 * R - d) / d;
        p.x += u * x;
        p.y += u * y;
        p.z += u * z;
        extra.push([i, p, r]);
      }
    }
    if (extra.length) {
      for (let j = extra.length - 1; j >= 0; j--) {
        const [i, p, r] = extra[j];
        points.splice(i, 0, p);
        radii.splice(i, 0, r);
        if (axis.ledge >= i) axis.ledge++;
      }
      axis.extent += extra.length;
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    let worst = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const dist = b.distanceTo(a);
      const n = min(14, max(3, Math.ceil(dist / (.091 * R))));
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t, r = u * radii[i - 1] + t * radii[i];
        const x = a.x * u + b.x * t - stone.x;
        const y = a.y * u + b.y * t - stone.y;
        const z = a.z * u + b.z * t - stone.z;
        const d = hypot(x, y, z);
        if (d > 1.38 * R + r || d < .19 * R || y < -.67 * R) continue;
        const target = reach(x / d, y / d, z / d, r * (axis.bearing ? .874 : 1.022) / R) * R;
        const depth = target - d + (axis.bearing ? .0035 * R : min(.014 * R, .0012 + .1 * r));
        if (depth <= .0001) continue;
        const step = min(.14 * R, depth / (i > 1 ? t * t + u * u : max(.43, t))) / d;
        worst = max(worst, depth);
        if (i > 1) {
          a.x += x * u * step;
          a.y += y * u * step;
          a.z += z * u * step;
        }
        b.x += x * t * step;
        b.y += y * t * step;
        b.z += z * t * step;
      }
    }
    if (worst < .0004) break;
  }
  return extra;
}

// Over a ledge, the old root carries a rolled oval where a small lateral
// died away. Resolve a few extra sections here to follow the narrow lip.
function wound(axis, branches, tree) {
  const q = axis.ledge, a = axis.points[q], b = axis.points[q + 1];
  const width = axis.radii[q], length = a.distanceTo(b);
  if (length < width || width < .009 || tree.age < .39 || axis.extent < axis.points.length - 1) return;
  const count = min(5, max(1, Math.round(length / width) - 1));
  const rows = [], radii = [];
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    const p = a.clone().lerp(b, t);
    p.y += width * .094 * sin(Math.PI * t);
    radii.push((width * (1 - t) + axis.radii[q + 1] * t) * (1 + .086 * sin(Math.PI * t)));
    rows.push(p);
  }
  axis.points.splice(q + 1, 0, ...rows);
  axis.radii.splice(q + 1, 0, ...radii);
  axis.extent += count;
  for (const arm of branches) {
    if (arm.parentId === axis.id && arm.at > q) {
      arm.at += count * min(1, arm.at - q);
      const i = Math.floor(arm.at);
      arm.points[0].lerpVectors(axis.points[i], axis.points[min(i + 1, axis.points.length - 1)], arm.at - i);
    }
  }
  const amount = .29 + .56 * ramp((tree.age - .39) / .41);
  axis.knots = [[q + .46 * (count + 1), 1.29, amount], [q + count + 2.52, .621, .334]];
}

// Lateral woody roots follow different seams of the same support. Some
// end on the moss. Others thicken near the turn and sink into the soil.
function rootFans(tree, branches, ledges, reach, ground) {
  const used = new Set(), occupied = [], scale = ramp((tree.age - .31) / .42);
  if (!scale) return;
  ledges.sort((a, b) => b.rank - a.rank);
  for (const { axis, stone } of ledges) {
    const R = stone.radius;
    const i = min(axis.points.length - 2, axis.ledge + 1);
    const p = axis.points[i], before = axis.points[i - 1];
    if (i < 1 || !p || p.y < stone.y + .28 * R || axis.radii[i] < .032 * R) continue;
    if (p.distanceTo(stone) > R * 1.34) continue;
    if (used.has(axis.id) || occupied.some(a => p.distanceTo(a) < .96 * R)) continue;
    const dx = p.x - stone.x, dz = p.z - stone.z;
    const spin = dx * (p.z - before.z) >= dz * (p.x - before.x) ? 1 : -1;
    const rng = tree.rng(49241 + axis.id);
    const primary = !occupied.length;
    const size = min(.064 * R, axis.radii[i] * (primary ? .481 : .306)) * scale;
    const id = 35500 + axis.id * 4;
    function trace(parent, at, width, span, length, slot) {
      const from = parent.points[at];
      const x = from.x - stone.x, y = from.y - stone.y, z = from.z - stone.z;
      const theta = atan2(z, x), phi = atan2(y, hypot(x, z));
      const phase = rng(0, Math.PI * 2);
      const steps = slot ? 7 : 13;
      const path = [];
      const spin = span > 0 ? 1 : -1;
      const end = theta + span;
      const floor = ground?.(stone.x + R * cos(end), stone.z + R * sin(end)) ?? 0;
      const tilt = atan2(floor - stone.y - .095 * R, R);
      for (let j = 1; j <= steps; j++) {
        const t = j / steps;
        const wave = sin(Math.PI * t);
        const side = theta + span * (1 - (1 - t) ** 1.69)
          + spin * wave * (.032 * sin(9.7 * t + phase) + .013 * sin(19 * t - phase));
        const dip = phi + (tilt - phi) * length * t * (.587 + .413 * t)
          - wave * .025 * sin(8.91 * t + phase);
        const ux = cos(side) * cos(dip), uz = sin(side) * cos(dip), uy = sin(dip);
        const gain = 1 + wave * (.13 * sin(11 * t + phase) + .092 * cos(17 * t));
        const r = width * gain * (.139 + .86 * (1 - t) ** .86);
        const d = R * reach(ux, uy, uz, r * 1.041 / R) + min(.162 * r, .008 * R);
        const px = stone.x + d * ux, pz = stone.z + d * uz;
        let py = stone.y + d * uy;
        const soil = ground?.(px, pz) ?? 0;
        if (j === steps && length > .95) py = min(py, soil - .032 * R);
        path.push([px, py, pz, r]);
        if (py < soil - .03 * R && j > 3) break;
      }
      const thread = tree.axis(parent, at, path, width, {
        kind: 'root', id: id + slot, order: 0, birth: slot ? .47 : .36, duration: .384,
      });
      thread.feeder = true;
      thread.extent = path.length;
      for (let k = 1; k < path.length; k++) {
        const pos = thread.points[k];
        const mid = thread.points[k - 1].clone().lerp(thread.points[k + 1], .5);
        pos.lerp(mid, slot ? .461 : .312);
      }
      support(thread, stone, reach, ground, false);
      branches.push(thread);
      return thread;
    }
    const long = trace(axis, i, size, spin * rng(.71, .88), 1, 0);
    if (long.points.length > 6) trace(long, 5, size * .398, spin * rng(.49, .712), rng(.43, .81), 1);
    if (primary && long.points.length > 10) {
      trace(long, 9, size * .249, -spin * rng(.246, .417), 1, 2);
    }
    if (axis.rootKnee) wound(axis, branches, tree);
    occupied.push(p);
    used.add(axis.id);
    if (occupied.length === 2) return;
  }
}
// Fine hairs fork only from longer runner roots pressed into the moss.
// Their size, heading and last turn follow the local crevices.
function forklets(tree, branches, roots, reach, ground) {
  const open = ramp((tree.age - .38) / .38);
  if (!open) return;
  let made = 0;
  for (const { axis, stone } of roots.values()) {
    if (!stone || !axis.feeder || axis.points.length < 4) continue;
    const R = stone.radius;
    const at = axis.points.length - 3, a = axis.points[at];
    if (a.y - stone.y < .448 * R || a.distanceTo(stone) > 1.19 * R) continue;
    const source = axis.points[at - 1], b = axis.points[at + 1];
    const rng = tree.rng(4211 + axis.id);
    const w = min(.012 * R, .406 * axis.radii[at]) * open;
    const twist = rng(.63, 1.09) * (rng() > .53 ? 1 : -1);
    const length = rng(.171, .366), wave = rng(-.16, .16);
    const radial = a.clone().sub(stone).normalize();
    const tangent = b.clone().sub(source);
    tangent.addScaledVector(radial, -radial.dot(tangent));
    if (tangent.lengthSq() < 1e-12) continue;
    tangent.normalize();
    const side = radial.clone().cross(tangent);
    const direction = radial.clone();
    const path = [];
    for (let j = 1; j <= 5; j++) {
      const f = j / 5, turn = twist + wave * sin(5.7 * f) + .048 * cos(12 * f + axis.id);
      direction.copy(radial).multiplyScalar(cos(length * f))
        .addScaledVector(tangent, sin(length * f) * cos(turn))
        .addScaledVector(side, sin(length * f) * sin(turn));
      const { x, y, z } = direction, r = w * (1.02 - .93 * f);
      const span = reach(x, y, z, r / R) * R + r * .18;
      path.push([stone.x + x * span, stone.y + y * span, stone.z + z * span, r]);
    }
    const child = tree.axis(axis, at, path, w, {
      kind: 'root', id: 36900 + axis.id % 100 + (axis.id >= 34000 ? 100 : 0),
      order: 0, birth: .483, duration: .312,
    });
    child.feeder = true;
    child.extent = path.length;
    support(child, stone, reach, ground, false);
    branches.push(child);
    if (++made === 4) break;
  }
}

// A new lateral can be confined between a large buttress and the stone.
// Round only a folded turn before pressing the fine root into place.
function unfold(points, stone) {
  let changed = false;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], p = points[i], b = points[i + 1];
    const length = a.distanceTo(p) * b.distanceTo(p);
    if (!length || p.distanceTo(stone) > 1.42 * stone.radius) continue;
    const dot = ((p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y) + (p.z - a.z) * (b.z - p.z)) / length;
    if (dot > -.08) continue;
    p.lerp(a.clone().lerp(b, .5), .78 * ramp((.084 - dot) / .72));
    changed = true;
  }
  return changed;
}

// A side root that left a ledge high above the soil would grow down
// the rock before spreading through the duff. Preserve its point of
// insertion and split just the unsupported span.
function descend(axis, stone, ground, strength) {
  const { points, radii } = axis;
  const a = points[0], b = points[1], R = stone.radius;
  const dx = a.x - stone.x, dz = a.z - stone.z;
  const d = hypot(dx, dz) / R;
  if (points.length < 3 || d < .79 || d > 1.22 || b.y - (ground?.(b.x, b.z) ?? 0) > .055 * R) return;
  if (a.y - b.y < .372 * R || hypot(b.x - stone.x, b.z - stone.z) < 1.18 * R) return;
  const phase = axis.id * 1.61 + .286;
  const span = atan2(dz, dx) - .32 * sin(phase);
  const target = a.clone();
  target.x = stone.x + 1.052 * R * cos(span);
  target.z = stone.z + 1.052 * R * sin(span);
  target.y = (ground?.(target.x, target.z) ?? 0) - .53 * radii[1];
  const drive = min(1, .75 * a.distanceTo(b) / (target.distanceTo(b) || .001)) * strength;
  const delta = target.sub(b).multiplyScalar(drive);
  b.add(delta);
  points[2].addScaledVector(delta, .42);
  const row = [], sizes = [];
  for (let k = 1; k <= 2; k++) {
    const t = k / 3, p = a.clone().lerp(b, t);
    const turn = R * sin(k * 2.07 + phase) * .052;
    p.x += sin(span) * turn;
    p.z -= cos(span) * turn;
    row.push(p);
    sizes.push((radii[0] * (1 - t) + radii[1] * t) * (1 + .082 * cos(k + phase)));
  }
  points.splice(1, 0, ...row);
  radii.splice(1, 0, ...sizes);
  axis.extent += 2;
  return true;
}

export function trainMapleRoots(tree, branches, options) {
  const { obstacleGeometry, obstacles, ground } = options;
  if (!obstacleGeometry?.attributes?.position || !obstacles?.length || tree.age <= .19 || tree.gardenMaple) return;
  const rise = ramp((tree.age - .19) / .32);
  const reach = shell(obstacleGeometry);
  const roots = new Map(), ledges = [];
  for (const axis of branches) {
    if (!(axis.bearing || axis.feeder)) continue;
    const parent = roots.get(axis.parentId);
    const extra = [];
    if (parent?.active) {
      const branch = parent.axis;
      for (const additions of parent.extra) {
        const at = axis.at;
        for (const [i] of additions) axis.at += min(1, max(0, at - i + 1));
      }
      const i = Math.floor(axis.at), t = (axis.at - i) / (min(branch.extent, i + 1) - i || 1);
      axis.points[0].lerpVectors(branch.points[i], branch.points[min(branch.points.length - 1, i + 1)], t);
    }
    const record = { axis, extra, active: false };
    roots.set(axis.id, record);
    for (const stone of obstacles) {
      // A pebble narrower than a structural root is buried against it.
      // The ordinary underside contact is enough at this scale.
      if (!(stone.radius > .13)) continue;
      const descends = axis.feeder && parent?.active && descend(axis, stone, ground, rise);
      if (descends) extra.push([[1], [1]]);
      const draped = tighten(axis, stone, reach, ground, rise);
      if (draped && axis.feeder) {
        // Slender roots wander across the irregular pits in the bark and
        // moss. Their shorter forks turn independently near the tips.
        const p = axis.points, phase = (axis.id * 1.087) % (2 * Math.PI);
        for (let j = 1; j < p.length; j++) {
          const a = p[j - 1], q = p[j], b = p[min(j + 1, p.length - 1)];
          const dx = b.x - a.x, dz = b.z - a.z, d = hypot(dx, dz);
          if (!d || q.distanceTo(stone) > stone.radius * 1.26) continue;
          const wave = sin(j * 1.66 + phase) + .46 * cos(j * 2.39 + phase);
          const shift = wave * min(.048 * stone.radius, .105 * d) * rise;
          q.x += shift * dz / d;
          q.z -= shift * dx / d;
        }
      }
      const folded = axis.feeder && unfold(axis.points, stone);
      if (!folded && !draped && !parent?.active) continue;
      record.active = true;
      if (draped) record.stone = stone;
      const added = support(axis, stone, reach, ground, true);
      if (added.length) extra.push(added);
      if (draped && axis.ledge) ledges.push({ axis, stone, rank: (axis.rootKnee ? 1 : 0) + axis.radii[axis.ledge] });
    }
  }
  rootFans(tree, branches, ledges, reach, ground);
  forklets(tree, branches, roots, reach, ground);
}
