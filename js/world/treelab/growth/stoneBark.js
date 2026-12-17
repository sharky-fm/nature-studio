import { Triangle, Vector3 } from 'three';

// The centreline follows the stone's upper profile. An irregular edge may
// still touch the side of a root. Seat those individual bark folds against
// the nearest rock face after shaping collars. The user's stone geometry
// is shared by every placement, so its small spatial index is reusable.
const shells = new WeakMap();
const N = 14;
const cell = x => Math.min(N - 1, Math.max(0, Math.floor((x + 1.4) * N / 2.8)));
function buildShell(geometry) {
  const cells = new Array(N * N * N);
  const p = geometry.attributes.position, indices = geometry.index?.array;
  const count = indices ? indices.length : p.count;
  const read = i => new Vector3().fromBufferAttribute(p, indices ? indices[i] : i);
  const lo = new Vector3(), hi = new Vector3();
  for (let f = 0; f < count; f += 3) {
    const a = read(f), b = read(f + 1), c = read(f + 2);
    const face = new Triangle(a, b, c);
    lo.copy(a).min(b).min(c).addScalar(-0.205);
    hi.copy(a).max(b).max(c).addScalar(0.205);
    const x1 = cell(hi.x), y1 = cell(hi.y), z1 = cell(hi.z);
    for (let z = cell(lo.z); z <= z1; z++) {
      for (let y = cell(lo.y); y <= y1; y++) {
        for (let x = cell(lo.x); x <= x1; x++) {
          const k = x + N * (y + N * z);
          (cells[k] ??= []).push(face);
        }
      }
    }
  }
  shells.set(geometry, cells);
  return cells;
}

export function createStoneContact(geometry, obstacles) {
  const target = new Vector3(), nearest = new Vector3(), d = new Vector3(), normal = new Vector3();
  const shift = new Vector3();
  let cells = shells.get(geometry);
  return (pos, normals, bark, first, end, feeder = false, drape = 0, bearing = false) => {
    function settle(end) {
      if (!shift.lengthSq()) return;
      for (let i = end - drape; i < end; i++) {
        pos[3 * i] += shift.x;
        pos[3 * i + 1] += shift.y;
        pos[3 * i + 2] += shift.z;
      }
    }
    for (const stone of obstacles) {
      const R = stone.radius;
      if (!(R > 0)) continue;
      let best = .2;
      for (let v = first; v < end; v++) {
        if (drape && (v - first) % drape === 0) {
          if (v > first) settle(v);
          best = .2;
          shift.set(0, 0, 0);
        }
        const j = 3 * v;
        const x = (pos[j] - stone.x) / R, y = (pos[j + 1] - stone.y) / R, z = (pos[j + 2] - stone.z) / R;
        if (x * x + y * y + z * z > 1.93 || y < -0.65 || y > 1.16) continue;
        cells ??= buildShell(geometry);
        const faces = cells[cell(x) + N * (cell(y) + N * cell(z))];
        if (!faces) continue;
        let sq = 0.04;
        target.set(x, y, z);
        for (const face of faces) {
          face.closestPointToPoint(target, nearest);
          const dist = nearest.distanceToSquared(target);
          if (dist >= sq) continue;
          d.subVectors(nearest, target);
          sq = dist;
        }
        if (sq >= 0.04 || sq < 1e-14) continue;
        // The rock is radial about its local origin. Move embedded bark out
        // and let the exterior grow into shallow gaps. Leave room for the
        // straight chords between neighbouring vertices on a convex face.
        const gap = Math.sqrt(sq), inside = d.dot(target) > 0;
        const t = bearing && inside ? 1 : Math.min(1, (0.2 - gap) / 0.064);
        const r = bark[4 * v] / R;
        const bias = drape ? Math.min(.0044, .053 * r) : Math.min(.028, .14 * r);
        const correction = inside ? gap + bias : (gap - bias) * (gap < bias ? 1 : drape ? .236 : .4);
        // A fine secondary root can flatten against the edge of a rock
        // without following every facet on its coarser parent.
        const extrusion = feeder ? .293 : drape ? .318 : bearing ? .457 : .34;
        const inward = feeder ? .144 : drape ? .182 : .24;
        const bound = inside ? extrusion : inward;
        const move = t * t * (3 - 2 * t) * Math.min(r * bound, correction);
        const amount = R * move / gap;
        // Let the whole girth rest against a ledge. Following only the
        // nearest face preserves the round underside, since neighbouring
        // folds aren't individually pulled flat against the support.
        if (drape) {
          const remaining = inside ? move - gap : gap - move;
          if (remaining < best) {
            best = remaining;
            const pressure = Math.min(.94 * Math.max(0, remaining - bias), .218 * r);
            shift.copy(d).multiplyScalar(R * t * t * (3 - 2 * t) * pressure / gap);
          }
        }
        pos[j] += d.x * amount;
        pos[j + 1] += d.y * amount;
        pos[j + 2] += d.z * amount;
        // Flatten the approaching side of the root gently against the rock.
        d.multiplyScalar((inside ? -1 : 1) / gap);
        const facing = normal.fromArray(normals, j).dot(d);
        if (facing > 0) normal.lerp(d, 0.36 * t * t * facing).normalize().toArray(normals, j);
      }
      if (drape && end > first) settle(end);
    }
  };
}
