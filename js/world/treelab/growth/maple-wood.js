import { V, smooth } from './core.js';

// Relief follows the cambium along a limb. On a tight elbow short folds
// gather on the inside while a longer ridge wraps around the tension side.
// Describing each crease in the transported frame keeps the UV seam closed.
const { sin, cos, exp } = Math;
export function mapleSkin(axis, tree, phase, ground) {
  const trunk = axis.kind === 'trunk', root = axis.kind === 'root';
  const onBank = axis.bearing || axis.feeder;
  const foot = root && axis.parentId === 1;
  const points = axis.points, age = smooth((tree.age - .048) / .42);
  const a = new V(), b = new V();
  const curves = points.map((p, i) => {
    if (i === 0 || i === points.length - 1 || root) return new V();
    a.subVectors(p, points[i - 1]).normalize();
    b.subVectors(points[i + 1], p).normalize();
    return b.clone().sub(a);
  });
  let q = 0, radius = 0, stepX = 0, stepY = 0, nyX = 0, nyY = 0;
  let ridge = 0, strength = 0, soil = 0, bias = 0, shift = 0;
  function row(index, r, p, x, y) {
    q = index;
    radius = r;
    const j = Math.floor(q), t = smooth(q - j);
    a.lerpVectors(curves[j], curves[Math.min(j + 1, curves.length - 1)], t);
    stepX = x.dot(a);
    stepY = y.dot(a);
    nyX = x.y;
    nyY = y.y;
    strength = age * smooth(r / (trunk ? .057 : .022)) * (trunk ? .64 + .36 * smooth(q / 2.45) : 1);
    shift = sin(q * 1.4 + phase) * .069 + cos(q * .62 - phase) * .129;
    if (root) {
      if (!onBank) strength *= foot ? 1 - .75 * smooth((q - 2.1) / 2.6) : .35;
      const y0 = ground ? ground(p.x, p.z) : 0;
      soil = (p.y - y0) / Math.max(.001, r);
      // A spreading root forms a narrow buttress where it carries the
      // load, broadens against the soil, then disappears below the litter.
      ridge = foot ? smooth((q - .44) / .98) * (1 - smooth((q - 1.48) / 2.12)) : 0;
      bias = .51 + .37 * cos(phase * 3 + .6);
    }
  }
  const relief = { row, sample, delta: 0, occlusion: 0, lift: 0, pinch: 0 };
  function sample(ca, sa, angle) {
    const up = nyX * ca + nyY * sa;
    const c = angle + shift + .028 * sin(angle * 3 + q * 1.23);
    const growth = c * (trunk ? 8 : 5) + .82 * sin(3 * angle + q * .46 + phase)
      + .72 * cos(angle * 2 - q * .82) + q * .19;
    const channel = exp((cos(growth) - 1) * (trunk ? 2.75 : 1.44));
    const scar = sin(c * 3 + q * 2.41 - phase) * cos(c * 2 - q * .27);
    const hollow = (trunk ? .115 : .084) * (.31 - channel);
    let delta = hollow + .051 * scar, shade = .172 * channel;
    if (root) {
      const pressure = smooth((.57 - soil - up * .72) * .86);
      const height = ridge * bias * smooth(up * 1.16);
      const cover = smooth((q - (foot ? 3.27 : 1.17)) / (foot ? 2.5 : 1.9));
      const buried = age * cover * (onBank ? .241 : .405) * (1 - smooth(soil * 2.1));
      relief.lift = (strength * height * up * 1.29 - buried) * radius;
      relief.pinch = strength * height * .293;
      delta += .045 * sin(c * 3 + q * 1.31);
      if (onBank) {
        // Short longitudinal ribs rise to a folded ridge on the knee,
        // fading down the sides and along the buried tail.
        const curl = .094 * sin(c * 4 + q * .74 + phase) + .029 * cos(c * 7 - .882 * q);
        const seam = exp(2.749 * (cos(c * 5 + .627 * sin(q * 1.86 + phase) - .6 * q) - 1));
        delta += curl - .117 * seam;
        shade += .133 * seam + .056 * smooth(.6 - soil - up);
        relief.lift *= foot ? .916 : .715;
        const lip = smooth(1 - Math.abs(up - .89) * 3.64);
        const groove = exp((cos(c * 6 + 2.17 * shift + phase) - 1) * 2.42);
        const flank = smooth((q - .79) * .61) * (1 - smooth((q - 4.7) * .32));
        delta += flank * (.071 * lip - .106 * groove + .047 * sin(5 * c + q * 1.07));
        shade += flank * (.175 * groove + (foot ? .037 : .14));
        relief.pinch += .051 * strength * ridge;
      }
      shade += .49 * pressure + .087 * (1 - up);
    } else {
      const turn = stepX * ca + stepY * sa;
      const inside = smooth((turn - .036) * 1.36);
      const outside = smooth((-turn - .11) * 1.64);
      const curve = 2 * q + .29 * sin(angle * 3 + phase) + .31 * sin(q * 1.8);
      const fold = exp((cos(curve * Math.PI) - 1) * 1.38);
      const swell = cos(angle * 3 + q * .79 + phase);
      delta += outside * (.077 + .062 * swell) + inside * (.057 - .112 * fold);
      shade += inside * (.093 + .125 * fold) + .068 * smooth(-up);
      if (trunk) {
        // Old bark at the base is pulled into irregular vertical ribs,
        // ending at different heights between the spreading buttresses.
        const foot = 1 - smooth((q - .89 + .21 * sin(c * 4)) / 2.96);
        const groove = exp((cos(c * 7 + phase + .48 * sin(c * 4 + q)) - 1) * 1.94);
        delta += foot * (.08 - .156 * groove + .047 * cos(4 * c - q * .67));
        shade += foot * (.139 + .121 * groove);
        delta += .024 * sin(c * 12 + sin(angle * 3 - q * 1.33) + q * .87);
      }
    }
    relief.delta = strength * delta;
    relief.occlusion = strength * shade;
  }
  return relief;
}

// A ring on the inside of a tight bend can overtake the preceding ring.
// Project an inverted triangle back into the tangent plane of its smooth
// bark normal. The signed-area gradients divide the small adjustment
// between the three corners. End rings and the branch path stay fixed.
export function relaxMapleFolds(folds, pos, normals, rest = null) {
  const normal = new V(), a = new V(), b = new V(), c = new V(), point = new V();
  const before = rest ? new V() : null, after = rest ? new V() : null;
  let start, end, offset;

  function shift(i, gradient, amount) {
    if (i < start || i >= end) return;
    point.fromArray(pos, i).addScaledVector(gradient, amount).toArray(pos, i);
    // Both copies of a vertex at the UV seam must move in unison.
    const column = (i - start) % offset;
    if (!column) point.toArray(pos, i + offset - 3);
    if (column === offset - 3) point.toArray(pos, i - offset + 3);
  }

  function check(i, j, k) {
    const ux = pos[j] - pos[i], uy = pos[j + 1] - pos[i + 1], uz = pos[j + 2] - pos[i + 2];
    const vx = pos[k] - pos[i], vy = pos[k + 1] - pos[i + 1], vz = pos[k + 2] - pos[i + 2];
    const nx = normals[i] + normals[j] + normals[k];
    const ny = normals[i + 1] + normals[j + 1] + normals[k + 1];
    const nz = normals[i + 2] + normals[j + 2] + normals[k + 2];
    let correction;
    normal.set(nx, ny, nz);
    if (rest) {
      // At a stone lip a neighbouring fold can be drawn past a short one.
      // Share its pressure while preserving the area facing the open air.
      const base = start - offset;
      a.fromArray(rest, i - base);
      b.fromArray(rest, j - base).sub(a);
      c.fromArray(rest, k - base).sub(a);
      before.crossVectors(b, c);
      after.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      const loss = .391 * before.lengthSq() - before.dot(after);
      if (loss > 0) {
        normal.copy(before);
        correction = 1.14 * loss;
      } else {
        correction = 1.14 * (.13 * Math.max(0, before.dot(normal)) - after.dot(normal));
        if (correction <= 0) return false;
      }
    } else {
      const area = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
      if (area >= 0) return false;
      const square = (ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz);
      correction = .12 * Math.sqrt(square * normal.lengthSq()) - area;
    }
    a.set(ux - vx, uy - vy, uz - vz).cross(normal);
    b.set(vx, vy, vz).cross(normal);
    c.set(-ux, -uy, -uz).cross(normal);
    const weight = (i >= start && i < end ? a.lengthSq() : 0)
      + (j >= start && j < end ? b.lengthSq() : 0)
      + (k >= start && k < end ? c.lengthSq() : 0);
    if (!weight || rest && weight < 1e-39) return false;
    const amount = correction / weight;
    shift(i, a, amount);
    shift(j, b, amount);
    shift(k, c, amount);
    return true;
  }

  for (const { base, stride, rows } of folds) {
    if (rows < 3) continue;
    offset = 3 * stride;
    start = 3 * base + offset;
    end = start + offset * (rows - 2);
    let low = 3 * base, high = end;
    // Most limbs need only one pass. After a correction only adjacent
    // bands can share an affected corner, so revisit that interval.
    for (let pass = 0; pass < 72; pass++) {
      let first = high, last = low;
      for (let row = low; row < high; row += offset) {
        for (let i = row; i < row + offset - 3; i += 3) {
          const left = check(i, i + 3, i + offset);
          const right = check(i + offset, i + 3, i + offset + 3);
          if (left || right) {
            first = Math.min(first, row);
            last = Math.max(last, row + offset);
          }
        }
      }
      if (last <= first) break;
      low = Math.max(3 * base, first - offset);
      high = Math.min(end, last + offset);
    }
  }
}
