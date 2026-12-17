import * as THREE from 'three';
import { V, TAU, mix, clamp, hash, smooth, point } from './core.js';
import { mapleElbow, shapeElbow } from './maple-elbows.js';
import { pineSkin } from './coastal-pine.js';
import { mapleSkin, relaxMapleFolds } from './maple-wood.js';
import { healForks } from './collars.js';
import { createStoneContact } from './stoneBark.js';

// Circumferential and axial subdivisions by botanical order.
const TESS = [
  [[48, 7], [17, 3], [8, 2], [5, 1], [4, 1]],
  [[22, 3], [10, 2], [5, 1], [4, 1], [3, 1]],
  [[8, 1], [4, 1], [3, 1], [3, 1], [3, 1]],
];
const ROOT = [[11, 2], [6, 1], [3, 1]];
const WILLOW_BOW = [6, 3];
const PINE_TRUNK = [80, 9];
const PINE_BOUGH = [20, 5];
const PINE_BREAK = [17, 3];
const PINE_SPUR = [11, 2];
const PINE_SPUR_HOST = [23, 6];
const PINE_SPUR_TIP = [19, 6];
const MAPLE_TRUNK = [56, 8];
const MAPLE_LIMB = [21, 4];
const MAPLE_ROOT = [14, 3];
const MAPLE_KNEE = [20, 4];
const SEQUOIA_TRUNK = [96, 8];
const SEQUOIA_SNAG = [12, 2];
const GIANT_ROOT = [16, 3];
const BAOBAB_TRUNK = [96, 7];
const DRAGON_TRUNK = [88, 13];
const DRAGON_ROOT = [14, 3];
const DRAGON_SPRAY = [6, 1];
const DRAGON_TIP = [5, 1];
const CHERRY_TRUNK = [70, 8];
const CHERRY_BOUGH = [21, 4];
const CHERRY_SPRAY = [5, 4];
const PROP = [[8, 1], [5, 1], [3, 1]];
const COMPACT = [[13, 1], [5, 1], [3, 1], [3, 1], [3, 1]];
const COMPACT_ROOT = [4, 1];
const CUT = [[0.962, 0.059, 0.18], [0.866, 0.074, 0.31], [0.784, 0.036, 0.56],
  [0.563, 0.018, 0.69], [0.312, 0.005, 0.86], [0.13, 0.001, 0.945]];
const SPLINTERS = [[.734, .064, .77], [.422, .072, .86], [.202, .022, .93]];

function endRings(axis, lod, pine) {
  if (lod) return null;
  if (axis.cut) return CUT;
  if (pine && axis.kind === 'snag' && axis.radii.at(-1) > .003) return SPLINTERS;
  return null;
}

export function tessellation(axis, lod, compact, species) {
  if (axis.willowBow && !lod) return WILLOW_BOW;
  if (axis.pineBase) return [14, 1];
  // Short toes under secondary banyan columns need fewer sections
  // than the broad roots of the parent trunk.
  if (!lod && species === 'banyan' && axis.kind === 'root' && axis.parentId >= 23000) {
    return axis.radii[0] < .223 && !axis.loaded ? [7, 1] : [9, 2];
  }
  if (axis.fig && !lod) {
    if (axis.fig === 1) return axis.radii[0] > .113 ? [11, 3] : [11, 2];
    if (axis.fig === 2) {
      if (axis.loaded) return [10, 2];
      if (axis.radii[0] >= .18) return [10, 1];
      return axis.radii[0] < .067 ? [4, 1] : [6, 1];
    }
    return axis.fig === 3 ? [4, 1] : [3, 1];
  }
  if (compact && axis.fig === 1) return [5, 1];
  if (compact && axis.groveWood) {
    if (axis.kind === 'trunk') return [19, 3];
    if (axis.kind === 'root') return [6, 2];
    return axis.groveWood === 2 ? [9, 2] : [6, 2];
  }
  if (compact) return axis.kind === 'root' ? COMPACT_ROOT : axis.kind === 'prop' ? PROP[2] : COMPACT[axis.order];
  if (axis.regrowth && !lod) return axis.order === 2 ? [9, 4] : [6, 2];
  if (axis.cut && lod === 0) return [axis.order <= 1 ? 22 : 10, 3];
  if (!lod && species === 'pine') {
    if (axis.kind === 'trunk') return PINE_TRUNK;
    if (axis.kind === 'root' && axis.parentId === 1) return MAPLE_ROOT;
    if (axis.kind === 'branch' && axis.order === 1 && axis.radii[0] > .045) return PINE_BOUGH;
    // Reserve enough rows to trace the crotch of a fallen, bleached fork.
    if (axis.spurHost) return PINE_SPUR_HOST;
    if (axis.exposedBase && axis.order === 2) return PINE_SPUR_TIP;
    if (axis.kind === 'snag') return axis.order === 1 ? PINE_BREAK : PINE_SPUR;
  }
  if (!lod && species === 'maple') {
    if (axis.kind === 'trunk') return MAPLE_TRUNK;
    if (axis.rootKnee) return MAPLE_KNEE;
    if (mapleElbow(axis)) return axis.order === 1 ? [17, 6] : [10, 5];
    if (axis.kind === 'root' && axis.parentId === 1) return MAPLE_ROOT;
    if (axis.kind === 'branch' && axis.order === 1 && axis.radii[0] > .042) return MAPLE_LIMB;
  }
  if (!lod && species === 'sequoia' && axis.kind === 'snag' && axis.order === 1) return SEQUOIA_SNAG;
  if (!lod && axis.kind === 'trunk') {
    if (species === 'dragon') return DRAGON_TRUNK;
    if (species === 'sequoia') return SEQUOIA_TRUNK;
    if (species === 'baobab') return BAOBAB_TRUNK;
    if (species === 'sakura') return CHERRY_TRUNK;
  }
  if (!lod && species === 'dragon') {
    if (axis.kind === 'root' && axis.parentId === 1) return DRAGON_ROOT;
    if (axis.order >= 3) return axis.order === 3 ? DRAGON_SPRAY : DRAGON_TIP;
  }
  if (!lod && species === 'sakura' && axis.order === 1 && axis.radii[0] > 0.14) return CHERRY_BOUGH;
  if (!lod && axis.flowerFork && axis.points.length === 5 &&
      (3 - axis.flowerFork) * axis.points[2].distanceTo(axis.points[3]) > 3 * axis.radii[3]) return CHERRY_SPRAY;
  if (!lod && (species === 'sequoia' || species === 'baobab') && axis.kind === 'root' && axis.parentId === 1) {
    return GIANT_ROOT;
  }
  return axis.kind === 'root' ? ROOT[lod] : axis.kind === 'prop' ? PROP[lod] : TESS[lod][axis.order];
}

// The grove repeats these meshes many times. Keep the public skeleton and
// its foliage anchors intact while drawing only the essential changes in
// direction. Large framework limbs retain every fork.
function distantAxis(axis) {
  const { points, radii, order, kind } = axis;
  const n = points.length - 1;
  if (n <= 2 || (order < 2 && kind !== 'prop')) return axis;
  if (axis.riverFan && n === 4) {
    return { ...axis, points: [points[0], points[2], points[n]], radii: [radii[0], radii[2], radii[n]] };
  }
  if (axis.fig === 1 && n === 4) {
    return { ...axis, points: [points[0], points[1], points[3], points[4]],
      radii: [radii[0], radii[1], radii[3], radii[4]] };
  }
  if (kind === 'prop') {
    const middle = Math.round(n * 0.45);
    return { ...axis, points: [points[0], points[middle], points[n]], radii: [radii[0], radii[middle], radii[n]] };
  }
  // The last internode carries the leaf spray. Willow's long pendants
  // instead use a single leaf-bearing chord between their two endpoints.
  if (order > 2 && (!axis.leaves || axis.stride >= n)) {
    return { ...axis, points: [points[0], points[n]], radii: [radii[0], radii[n]] };
  }
  if (axis.leaves > 1) return axis;
  return { ...axis, points: [points[0], points[n - 1], points[n]], radii: [radii[0], radii[n - 1], radii[n]] };
}

function companionAxis(axis) {
  if (axis.order === 3 && !axis.leaves && axis.childCount === 1) return distantAxis(axis);
  if (axis.order === 4 && axis.stride >= axis.points.length - 1) {
    return { ...axis, points: [axis.points[0], axis.points.at(-1)], radii: [axis.radii[0], axis.radii.at(-1)] };
  }
  return axis;
}

// A cherry spray has one lateral between control points 2 and 3. Put a
// ring exactly at its insertion, and use that same address during growth.
// The terminal internode remains straight where the blossoms are attached.
export function ringAddress(axis, divisions, row) {
  const q = row / divisions;
  if (divisions !== 4 || !axis.flowerFork || q <= 1 || q >= 3) return q;
  return q <= 2 ? mix(1, axis.flowerFork, q - 1) : mix(axis.flowerFork, 3, q - 2);
}

function sprayArc(list, knot, q, p) {
  const left = q <= 2, t = left ? q - 1 : q - 2;
  const a = left ? list[0] : list[1], b = left ? list[1] : knot;
  const c = left ? knot : list[3], d = left ? list[3] : list[4];
  const chord = b.distanceTo(c), after = Math.max(1e-7, c.distanceTo(d));
  const start = left ? 0.5 : chord / Math.max(1e-7, a.distanceTo(b) + chord);
  const finish = left ? chord / (after + chord) : Math.min(1.88, 1.68 * chord / after);
  const h = t * (1 - t) * (1 - t);
  const x = h * start, y = -t * t * (1 - t) * finish, z = t * t * (3 - 2 * t);
  p.copy(b).multiplyScalar(1 - z).addScaledVector(c, z + x).addScaledVector(a, -x);
  p.addScaledVector(d, y).addScaledVector(left ? b : c, -y);
  if (!left) {
    // Arch against the pull of the terminal, then turn into its direction.
    const rise = h * chord * 0.79 / after;
    p.addScaledVector(c, rise).addScaledVector(d, -rise);
  }
  return p;
}

// Keep the metre-scale transition from the giant's root flare into its bole
// smooth across the sampled diameters. Limit tangents to avoid overshooting
// a tapering tip, including the last short growth interval.
function boleRadius(radii, j, t) {
  const delta = radii[j + 1] - radii[j];
  const before = j ? radii[j] - radii[j - 1] : delta;
  const after = j + 2 < radii.length ? radii[j + 2] - radii[j + 1] : delta;
  const left = before * delta > 0 ? 2 * delta * before / (delta + before) : 0;
  const right = after * delta > 0 ? 2 * delta * after / (delta + after) : 0;
  return radii[j] + t * delta + t * (1 - t) * ((1 - t) * (left - delta) - t * (right - delta));
}

// A replacement leader first passes through the bark, then turns towards
// the light. Join these two directions with a short tangent arc, ending
// before the first petiole. The paired leaves keep their original anchors.
function leaderArc(list, q, p) {
  const a = list[0], b = list[1], c = list[2];
  const left = a.distanceTo(b), right = b.distanceTo(c);
  const reach = Math.min(left * .69, right * .64);
  const offset = (q - 1) * (q < 1 ? left : right);
  if (Math.abs(offset) >= reach) {
    return q < 1 ? p.lerpVectors(a, b, q) : p.lerpVectors(b, c, q - 1);
  }
  const t = .5 + .5 * offset / reach;
  const x = (1 - t) * (1 - t) * reach / left, y = t * t * reach / right;
  return p.copy(b).multiplyScalar(1 - x - y).addScaledVector(a, x).addScaledVector(c, y);
}

function evaluate(axis, divisions, i, p, knot, elbow) {
  const list = axis.points;
  if (axis.regrowth && axis.order === 2 && list.length > 2 && i > 0 && i < divisions * 2) {
    return leaderArc(list, i / divisions, p);
  }
  if (knot && i > divisions && i < divisions * 3) return sprayArc(list, knot, i / divisions, p);
  const j = Math.floor(i / divisions);
  const t = i / divisions - j;
  if (t === 0) return elbow ? elbow.offset(j, p.copy(list[j])) : p.copy(list[j]);
  const a = list[Math.max(0, j - 1)], b = list[j], c = list[j + 1], d = list[Math.min(j + 2, list.length - 1)];
  const t2 = t * t, t3 = t2 * t;
  // A just-emerging tip can be millimetres long beside a mature internode.
  // Bound each shared Hermite tangent by the shorter adjacent chord so the
  // spline never loops back over that new growth.
  const span = b.distanceToSquared(c);
  const before = a === b ? span : a.distanceToSquared(b);
  const after = c === d ? span : c.distanceToSquared(d);
  const left = Math.min(span, before), right = Math.min(span, after);
  const gain0 = left * 4 >= Math.max(span, before) ? 1 : Math.sqrt(4 * left / Math.max(span, before));
  const gain1 = right * 4 >= Math.max(span, after) ? 1 : Math.sqrt(4 * right / Math.max(span, after));
  const u = (0.5 * t - t2 + 0.5 * t3) * gain0, v = (0.5 * t3 - 0.5 * t2) * gain1;
  const blend = 3 * t2 - 2 * t3;
  p.copy(b).multiplyScalar(1 - blend - v).addScaledVector(c, blend + u)
    .addScaledVector(a, -u).addScaledVector(d, v);
  // Buds are anchored on internodes shared by every LOD. A thin, sharply
  // curved twig must still contain that chord after spline interpolation.
  const x = mix(b.x, c.x, t), y = mix(b.y, c.y, t), z = mix(b.z, c.z, t);
  const dx = p.x - x, dy = p.y - y, dz = p.z - z;
  const sq = dx * dx + dy * dy + dz * dz;
  if (knot && j === 0) return p;
  const max = mix(axis.radii[j], axis.radii[j + 1], t) * 0.42;
  if (sq > max * max) {
    const amount = max / Math.sqrt(sq);
    p.set(x + amount * dx, y + amount * dy, z + amount * dz);
  }
  return elbow ? elbow.offset(j + t, p) : p;
}

// The geometry always uses dense, non-interleaved xyz buffers. Accumulate
// area-weighted normals directly into those buffers, joining each UV seam
// before normalisation so its two half-rings give the same smooth normal.
// A short hook at the active tip can weight a rim normal towards the
// previous row. Keep the shared rim facing out of the end cap.
function alignRim(normals, k, cap) {
  const j = 3 * k, h = 3 * cap;
  const dot = normals[j] * normals[h] + normals[j + 1] * normals[h + 1] + normals[j + 2] * normals[h + 2];
  if (dot < -.36) {
    const side = Math.max(0, 1 - dot * dot);
    const back = side > 1e-5 ? .24 * Math.sqrt(side) : -.1;
    const inv = 1 / Math.sqrt(side + back * back);
    for (let l = 0; l < 3; l++) normals[j + l] = (normals[j + l] - (dot + back) * normals[h + l]) * inv;
  }
}

function woodNormals(pos, indices, seams, tips) {
  const normal = new Float32Array(pos.length);
  let tip = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    // A flat tip can dwarf the side triangles while a bud is just opening.
    // Limit its contribution at the shared rim so it cannot invert shading.
    let weight = 1;
    if (tip < tips.length && i >= tips[tip]) {
      weight = tips[tip + 2];
      if (i + 3 === tips[tip + 1]) tip += 3;
    }
    const x = (uy * vz - uz * vy) * weight, y = (uz * vx - ux * vz) * weight, z = (ux * vy - uy * vx) * weight;
    normal[a] += x; normal[a + 1] += y; normal[a + 2] += z;
    normal[b] += x; normal[b + 1] += y; normal[b + 2] += z;
    normal[c] += x; normal[c + 1] += y; normal[c + 2] += z;
  }
  for (let i = 0; i < seams.length; i += 2) {
    const a = seams[i] * 3, b = seams[i + 1] * 3;
    for (let j = 0; j < 3; j++) {
      pos[b + j] = pos[a + j];
      normal[a + j] += normal[b + j];
      normal[b + j] = normal[a + j];
    }
  }
  for (let i = 0; i < normal.length; i += 3) {
    const x = normal[i], y = normal[i + 1], z = normal[i + 2];
    const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    normal[i] = x * inv; normal[i + 1] = y * inv; normal[i + 2] = z * inv;
  }
  return normal;
}

/**
 * One indexed geometry, in metres, for all woody surfaces. Rings are carried on
 * rotation-minimising frames so a bend through vertical cannot flip the grain.
 * barkData = (radius, ambient visibility, exposed wood, branch collar).
 */
export function woodGeometry(branches, tree, options) {
  const { lod, seed, compactWood } = tree;
  const seat = !lod && options?.obstacles?.length && options.obstacleGeometry?.attributes?.position
    ? createStoneContact(options.obstacleGeometry, options.obstacles) : null;
  const pine = tree.meta.id === 'pine';
  const maple = tree.meta.id === 'maple' && !lod;
  const willow = tree.meta.id === 'willow' && lod < 2 && !tree.biome;
  const sequoia = tree.meta.id === 'sequoia';
  const dragon = tree.meta.id === 'dragon';
  const wound = tree.wound ? { depth: 0, shade: 0, wood: 0 } : null;
  const fireAge = sequoia ? smooth((tree.age - 0.23) / 0.33) : 0;
  const visible = compactWood ? branches.map(companionAxis) : lod === 2 ? branches.map(distantAxis) : branches;
  let verts = 0, tris = 0, seamCount = 0;
  for (const axis of visible) {
    const [sides, sub] = tessellation(axis, lod, compactWood, tree.meta.id);
    const rows = (axis.points.length - 1) * sub + 1 + (endRings(axis, lod, pine)?.length || 0);
    const startCap = lod === 0 ? 1 : 0;
    verts += (rows + startCap) * (sides + 1) + 1;
    tris += sides * (2 * rows - 1 + startCap);
    seamCount += rows;
  }
  const pos = new Float32Array(verts * 3), uv = new Float32Array(verts * 2);
  const data = new Float32Array(verts * 4), ids = new Float32Array(verts);
  const indices = verts < 65536 ? new Uint16Array(tris * 3) : new Uint32Array(tris * 3);
  const seams = new Uint32Array(seamCount * 2);
  const bases = new Uint32Array(lod ? 0 : branches.length * 3);
  const p = new V(), prev = new V(), next = new V(), tan = new V();
  const x = new V(), y = new V(), normal = new V();
  const earlier = new V(), later = new V(), bisector = new V();
  const ranges = new Map();
  const tips = [];
  const banyan = !lod && tree.meta.id === 'banyan';
  const folds = maple || banyan ? [] : null;
  let index = 0, v = 0, seam = 0, cap = 0;
  const phases = new Map();
  for (const axis of visible) {
    const [sides, sub] = tessellation(axis, lod, compactWood, tree.meta.id);
    const stride = sides + 1;
    let lut = phases.get(sides);
    if (!lut) {
      lut = [];
      for (let i = 0; i <= sides; i++) {
        let theta = (i / sides - 0.5) * TAU;
        // Reserve extra samples for the narrow cambium lips of the fire scar.
        if (sequoia && sides === SEQUOIA_TRUNK[0]) theta -= 0.38 * Math.sin(theta) + 0.06 * Math.sin(2 * theta);
        if (wound && sides === DRAGON_TRUNK[0]) theta -= .58 * Math.sin(theta);
        lut.push([Math.cos(theta), Math.sin(theta), theta]);
      }
      phases.set(sides, lut);
    }
    const { points, radii, id, order, kind, knots } = axis;
    const end = (points.length - 1) * sub;
    const base = v;
    if (lod === 0 && (order <= 2 || dragon && order <= 3) && (kind !== 'prop' || axis.fig === 1 || axis.loaded) && !axis.regrowth) {
      ranges.set(id, { axis, base: v, stride, sub, rows: end + 1 });
    }
    const trunk = kind === 'trunk', root = kind === 'root', cut = kind === 'snag';
    const detail = (lod === 0 || axis.groveWood) && order <= 1 && kind !== 'prop';
    if (folds && !cut && !axis.regrowth) {
      folds.push({ base: v, stride, rows: end + 1 });
    }
    const phase = TAU * (hash(id ^ seed) / 4294967296);
    const r0 = radii[0];
    const curve = maple && mapleElbow(axis);
    const elbow = curve ? shapeElbow(axis, curve, tree) : null;
    const skin = detail && !axis.cut && !axis.regrowth
      ? maple ? mapleSkin(axis, tree, phase, options?.ground)
        : pine && !cut && !lod ? pineSkin(axis, tree, phase, options?.ground) : null
      : null;
    const basal = trunk || root;
    const fluted = trunk && sequoia;
    const buttress = sequoia && root && detail && axis.parentId === 1;
    const seated = root && axis.parentId === 1 && maple && !tree.biome;
    const driftwood = pine && cut && !axis.cut;
    const spall = (sequoia || pine) && cut && !axis.cut && !lod;
    const grainStart = axis.grainStart ?? (axis.exposedBase ? .72 : .25);
    const figStart = axis.fig === 1 ? .101 : axis.fig === 2 ? .272 : axis.fig === 3 ? .48 : .927;
    const figTip = axis.fig === 1 ? .235 : axis.fig === 2 ? .411 : axis.fig === 3 ? .883 : .995;
    // Pressure from a horizontal limb lengthens the upper shoulder of
    // a load-bearing root along the underside of the limb.
    let shoulder = 0, hostX = 0, hostZ = 0;
    if (banyan && axis.fig === 1 && !cut && r0 > .046) {
      const host = ranges.get(axis.parentId)?.axis;
      if (host) {
        const j = Math.min(host.points.length - 2, Math.floor(axis.at));
        const a = host.points[j], b = host.points[j + 1];
        const length = Math.max(.001, a.distanceTo(b));
        hostX = (b.x - a.x) / length;
        hostZ = (b.z - a.z) / length;
        shoulder = mix(host.radii[j], host.radii[j + 1], axis.at - j);
      }
    }
    const broken = driftwood && !lod;
    const capRings = endRings(axis, lod, pine);
    let fracture = 0;
    const pleated = trunk && tree.meta.id === 'banyan';
    const flask = trunk && tree.meta.id === 'baobab';
    const ancient = tree.meta.id === 'sakura' && (trunk || (detail && kind === 'branch'));
    // At emergence the final internode can be shorter than the diameter
    // of the preceding ring. Carry both rings in a common bisecting plane
    // until the bud is long enough for its own rotation.
    let emerging = 0;
    if (points.length > 2) {
      const span = points.at(-2).distanceToSquared(points.at(-1));
      const radius = radii.at(-2);
      if (span < radius * radius * 9) {
        emerging = 1 - smooth((Math.sqrt(span) / radius - 0.95) / 2.05);
        bisector.subVectors(points.at(-2), points.at(-3)).normalize();
        bisector.add(later.subVectors(points.at(-1), points.at(-2)).normalize()).normalize();
        if (bisector.lengthSq() < 1e-12) emerging = 0;
      }
    }
    let dist = 0;
    const fork = sub === 4 && axis.flowerFork ? point(axis, axis.flowerFork) : null;
    evaluate(axis, sub, 0, prev, fork, elbow);
    p.copy(prev);
    for (let k = 0; k <= end; k++) {
      evaluate(axis, sub, Math.min(k + 1, end), next, fork, elbow);
      let q = fork ? ringAddress(axis, sub, k) : k / sub;
      const j = Math.floor(q), t = q - j;
      let r = t === 0 ? radii[j] : fluted || skin ? boleRadius(radii, j, t) : mix(radii[j], radii[j + 1], t);
      // An emerging bud can be submicron at 50 m. Give its cap four
      // Float32 spacing intervals so the glTF positions remain distinct.
      if ((sequoia || maple || pine || willow || banyan) && r < 0.00004 && tree.age < 1) {
        const scale = Math.max(1, Math.abs(p.x), Math.abs(p.y), Math.abs(p.z));
        r = Math.max(r, scale * (4 * 2 ** -23) * (1.5 - 0.5 * k / end));
      }
      if (elbow) r *= elbow.width(q);
      if ((detail || elbow || axis.fig === 1 || axis.loaded) && sub > 1) {
        const step = Math.max(0.0001, prev.distanceTo(next));
        // An ordinary sweep folds in on itself where the bend radius is
        // smaller than the stem. Use a longer secant through those elbows.
        const reach = Math.min(sub * 1.22, Math.max(elbow ? sub * .46 : 1, 2.65 * r / step));
        evaluate(axis, sub, Math.max(0, k - reach), earlier, undefined, elbow);
        evaluate(axis, sub, Math.min(end, k + reach), later, undefined, elbow);
        tan.subVectors(later, earlier);
      } else tan.subVectors(next, prev);
      if ((pine || maple && axis.shade) && !tree.biome && order >= 2 && sub === 1 && k && k < end) {
        // An exposed sprig can double back into the wind. A length-weighted
        // tangent may face away from its shorter segment at a sharp turn.
        earlier.subVectors(p, prev);
        later.subVectors(next, p);
        if (earlier.dot(later) < 0) {
          earlier.normalize();
          later.normalize();
          if (pine) tan.addVectors(earlier, later);
          else {
            const turn = smooth((-earlier.dot(later) - .24) / .13);
            if (turn) tan.normalize().lerp(earlier.add(later).normalize(), turn);
          }
        }
      }
      if (tan.lengthSq() < 1e-14) tan.set(0, 1, 0);
      else tan.normalize();
      if (emerging && k >= end - sub) tan.lerp(bisector, emerging).normalize();
      if (k === 0) {
        if (Math.abs(tan.z) > 0.84) x.set(0, 1, 0);
        else x.set(0, 0, 1);
      }
      x.addScaledVector(tan, -x.dot(tan)).normalize();
      if (x.lengthSq() < 1e-12) {
        if (Math.abs(tan.x) > 0.87) x.set(0, 1, 0);
        else x.set(1, 0, 0);
        x.cross(tan).normalize();
      }
      y.crossVectors(tan, x);
      // On an emerging internode the bark extends at the same rate as
      // the bud. Unfolding a full pattern over a sub-millimetre tip
      // would crumple both its rim and the neighbouring side normals.
      if (maple && skin && emerging && tree.age < 1 && k > end - sub) {
        q -= emerging * ((k - end + sub) / sub);
      }
      const along = dist / Math.max(r0, 0.001);
      // Keep a new broken tip within the wood it has actually produced.
      if (spall && k === end) fracture = broken ? Math.min(r, .54 * prev.distanceTo(p)) : r;
      const collar = trunk ? 0 : Math.exp(-0.33 * along * along);
      const flare = trunk ? Math.exp(-0.79 * along) : 0;
      let swell = r * (1 + (root ? 0.29 : 0.21) * collar + (fluted ? 0.181 : 0.13) * flare);
      // Widen each old maple buttress as it leaves the trunk. Inside the
      // bole the overlapping roots must fit beneath the bark on all sides.
      if (seated && q < 1.14) swell *= 0.59 + 0.41 * smooth(q / 1.14);
      // A drop emerging from its pressure root is still pale above ground.
      const raised = root && banyan && axis.parentId >= 23000 ? smooth((p.y - .059) / .237) : 0;
      const ao = (1 - 0.24 * collar - 0.14 * flare) * (root ? 0.77 + .253 * raised : 1);
      const fire = fluted && lod !== 2 && q < 4.22 ? fireAge * (1 - smooth((q - 3.48) / 0.74)) : 0;
      const u = fire ? clamp((q - 0.8) / 3.1) : 0;
      const centre = fire ? 0.119 + 0.036 * Math.sin(q * 1.76) - 0.068 * u
        + 0.029 * Math.sin(q * 4.13 + 0.68) + 0.008 * Math.cos(q * 9.6) : 0;
      const width = fire ? (0.269 - 0.129 * u) * (1 + 0.127 * Math.sin(3.37 * q - 0.11)) : 0;
      const lean = fire ? (0.19 * Math.sin(q * 2.03 + 0.48) - 0.051 * Math.cos(q * 5.3))
        * (1 - 0.68 * smooth((q - 2.42) / 1.07)) : 0;
      const foot = fluted && detail ? 1 - smooth((q - 0.73) / 4.17) : 0;
      // Broad root shoulders leave the flare as narrow raised ridges.
      // Keep the underside fixed where it bears on soil or a stone.
      const bridge = buttress ? smooth((q - 1.2) / 1.55) * (1 - smooth((q - 5.72) / 1.92)) : 0;
      const proximity = bridge ? Math.hypot(p.x, p.z) / Math.max(branches[0].radii[0], .001) : 0;
      const heel = bridge ? 1.35 * (1 - smooth((proximity - 0.72) / 0.39)) - 0.21 * smooth((proximity - 1) / 0.21) : 0;
      const cuffHeight = foot ? Math.exp(-((q - 1.57) ** 2) * 1.59) : 0;
      // Deep fissures close where the buttress disappears into soil.
      const exposed = fluted && detail ? smooth((q - 0.44) * 0.84) : 0;
      const fold = flask && detail ? smooth((q - 2.49) / 2.67) * (1 - smooth((q - 7.91) / 3.48)) : 0;
      const aging = ancient ? smooth((tree.age - 0.07) / 0.53) * smooth(r / 0.28) : 0;
      skin?.row(q, r, p, x, y, dist);
      const lip = shoulder ? smooth(dist / (.61 * shoulder))
        * (1 - smooth((dist - .83 * shoulder) / (shoulder + 3.61 * r0))) : 0;
      const row = v;
      seams[seam++] = row; seams[seam++] = row + sides;
      for (let s = 0; s <= sides; s++) {
        const values = lut[s];
        const ca = values[0], sa = values[1], theta = values[2];
        let grainBend = 0;
        let factor = 1, occlusion = 0, scar = cut && k === end ? (axis.cut ? 0.08 : 0.29) : 0;
        if (detail || trunk) {
          const theta0 = theta + 0.036 * along + 0.081 * Math.sin(0.64 * along + phase);
          factor += (basal ? 0.073 : 0.044) * Math.cos(theta0 * 3 + phase);
          factor += (basal ? 0.039 : 0.023) * Math.sin(theta0 * 5 - phase + along * 0.22);
          factor += (0.017 + (flask ? 0.058 : fluted ? 0.086 : 0.118) * flare) * Math.cos(theta * 8 + phase + along * 0.31);
          if (trunk && detail) {
            factor += 0.019 * Math.sin(theta0 * 7.0 + Math.sin(q + phase) + q * 0.73);
            factor += 0.012 * Math.cos(theta0 * 12.0 + Math.cos(q * 1.3) - q * 0.54);
            factor += 0.007 * Math.sin(theta0 * 16.0 + Math.sin(q * 2.31) * 1.6);
            factor += 0.012 * Math.cos(theta0 * 4.0 + q * 5.37);
            if (fluted) {
              // The surviving cambium bridges deep irregular channels in
              // the fire-thick bark. Widen the ribs into buttresses below
              // the first old branch scars. Keep both UV seam samples equal.
              const flow = theta + 0.035 * Math.sin(q * 1.27 + theta * 3)
                + 0.043 * Math.sin(q * 0.47 + theta * 5 + phase);
              const rib = flow * 20 + 0.86 * Math.sin(theta * 8 + q * 0.24) + 0.41 * Math.cos(q * 0.94 - phase);
              const seam = Math.exp((Math.cos(rib) - 1) * 1.75);
              let shoulder = 0, solid = 1;
              if (foot) {
                const a = flow * 7 + 0.8 * Math.sin(theta * 3 + phase) + 0.27 * Math.cos(q * 1.07 - theta * 5);
                shoulder = Math.exp((Math.cos(a) - 1) * 1.91);
                const localWidth = width * (theta > centre ? 1 + lean : 1 - lean);
                if (fire) solid -= fire * (1 - smooth((Math.abs(theta - centre) / localWidth - 0.72) / 0.73));
                factor += foot * solid * (0.127 * shoulder - 0.021 + 0.023 * Math.sin(q * 2.8 + theta * 4));
                const cuff = cuffHeight * Math.exp((Math.cos(theta * 9 + 0.45 * Math.cos(q * 1.71) + phase) - 1) * 1.6);
                factor += 0.093 * cuff * solid * exposed;
              }
              factor -= (0.019 + 0.054 * exposed * solid) * seam;
              occlusion = 0.22 * seam + 0.076 * foot * (1 - shoulder);
            } else if (pleated) {
              const rib = Math.sin(theta0 * 10 + Math.sin(q * 0.61));
              factor -= 0.094 * rib * rib;
            }
          } else factor += 0.013 * Math.sin(theta0 * 4 + q * 2.85 + phase);
          if (fold) {
            // The fused stems of a baobab form broad columns separated by
            // narrow vertical furrows below the first scaffold branches.
            const a = theta * 8 + phase + 1.07 * Math.sin(theta * 3 + q * 0.23)
              + 0.34 * Math.sin(theta * 5 - q * 0.31) + 0.31 * Math.sin(q * 0.74 + phase);
            const valley = Math.exp((Math.cos(a) - 1) * 2.05);
            factor += (0.055 - 0.156 * valley - 0.035 * Math.cos(a)) * fold;
            occlusion = 0.28 * valley * fold;
          }
          if (aging) {
            // Long strands of callus follow the surviving wood around
            // shallow ridges and old fractures in the lower branches.
            const a = theta * 7 + 0.65 * Math.sin(theta * 4 + phase + along * 0.26)
              + 0.56 * Math.cos(q * 0.9 + phase) + 0.13 * q;
            const seam = Math.exp((Math.cos(a) - 1) * 2.81);
            const bead = Math.cos(theta * 4 - 0.27 * q + phase) * Math.sin(2.47 * q + 1.14 * Math.sin(theta * 3));
            factor += aging * ((trunk ? 0.11 : 0.067) * (0.29 - seam) + bead * 0.055);
            occlusion = 0.17 * aging * seam;
          }
          if (fire) {
            // An old burn is open at the ground and pinches out in a point.
            // The cambium swells on both sides and folds into the charred core.
            const right = theta > centre;
            const edge = Math.abs(theta - centre) / (width * (right ? 1 + lean : 1 - lean));
            if (edge < 2.1) {
              const rim = Math.exp(-((edge - 1.18) ** 2) * 9);
              const depth = 1 - smooth((edge - 0.46) / 0.83);
              const lip = 0.083 + 0.046 * Math.sin(q * 3.11 + (right ? 0 : 2.23));
              factor += (lip * rim - 0.391 * depth) * fire;
              const char = edge + 0.064 * Math.sin(q * 7.17 + theta * 19);
              scar = Math.max(scar, fire * (1 - smooth((char - 0.55) / 0.66)));
            }
          }
          if (knots && lod !== 2) {
            for (let n = 0; n < knots.length; n++) {
              const knot = knots[n];
              const basalWound = (flask || ancient) && n === 0;
              const oldKnot = fluted && knot[0] < 4;
              const dy = (q - knot[0]) / (knot[2] * (basalWound ? 2.76 : oldKnot ? 1.61 : 1.21));
              if (Math.abs(dy) > 2.25) continue;
              // A knot crossing the chart cut must have identical relief on
              // both copies of that vertex. Measure the shortest angular arc.
              const delta = theta - knot[1];
              const arc = delta - TAU * Math.round(delta / TAU);
              const dx = arc / (knot[2] * (basalWound ? 0.38 : 0.83))
                + dy * 0.17 + (basalWound ? Math.sin(dy * 4.1) * 0.14 : 0);
              const d2 = dx * dx + dy * dy;
              if (d2 > 5) continue;
              // Bend the intervening longitudinal fibres around the stub.
              // The material blends into a shared chart at the back seam.
              grainBend -= .48 * arc * Math.exp(-.86*d2) * (1-smooth(d2-4));
              if (skin) {
                // Ridges of living tissue roll inward from either side of
                // an old broken stub. The dry tip is gradually occluded.
                const slit = dx + .127 * Math.sin(dy * 3.9) + .11 * dy * dy;
                const edge = Math.sqrt(1.63 * slit * slit + .736 * dy * dy);
                const curve = edge - 1 + .089 * Math.sin(4.33 * dy + n);
                const wood = Math.exp(-edge * edge * 1.81);
                const dip = .171 * Math.exp(-curve * curve * 7.9) - wood * .329;
                factor += pine ? .61 * dip : dip;
                scar = Math.max(scar, wood * .42);
                occlusion += wood * .296;
                continue;
              }
              const band = Math.sqrt(d2) - 1 + 0.063 * Math.sin(dx * 7 + dy * 3.2);
              const wound = Math.exp(-d2 * 1.88);
              const giant = fluted || flask;
              const lip = basalWound ? 0.048 : giant ? 0.037 : ancient ? 0.093 : 0.153;
              const depth = basalWound ? 0.32 : oldKnot ? 0.118 : giant ? 0.162 : 0.34;
              factor += Math.exp(-band * band * 11.4) * lip - depth * wound;
              scar = Math.max(scar, wound);
            }
          }
        }
        if (axis.fig && axis.fig < 3) {
          // Bark follows the ridges where neighbouring columns fuse.
          const u = k / end;
          const twist = theta + phase + .64 * Math.sin(u * 4.7 + phase) + .38 * u;
          const seam = .5 + .5 * Math.cos(twist * 3 + .23 * Math.sin(q * .76));
          const furrow = seam ** 5;
          factor += .126 * Math.sin(2 * twist + .37 * q) + .052 * Math.sin(twist * 4) - .13 * furrow;
          occlusion += .178 * furrow + .106 * u ** 3;
          if (lip) {
            const across = hostX * (ca * x.x + sa * y.x) + hostZ * (ca * x.z + sa * y.z);
            factor += lip * (.47 * across ** 4 - .039 - .069 * across);
            occlusion += lip * .085 * (1 - across * across);
          }
        }
        if (axis.pineBase) {
          const root = 1 - smooth((q - 1) / 2.35);
          const turn = theta + phase + .123 * Math.sin(q + theta * 2);
          const flute = Math.cos(turn * 5 + .47 * Math.sin(q + turn * 3));
          const channel = .5 + .5 * Math.cos(turn * 3 - q * .71);
          factor += (.071 + .115 * root) * flute + root * (.26 * channel - .043);
          occlusion += .078 * (1 - flute) + root * (.24 - .113 * channel);
        }
        if (dragon && trunk) {
          // Channels between the buttresses climb up the flaring base
          // and reappear between the thick arms of the old crown.
          const low = 1 - smooth((q - 1.9) / 2.9);
          const upper = smooth((q - 5.69) / 2.96);
          const turn = theta + .04 * Math.sin(q * 1.49 + theta * 4) + .046 * Math.cos(theta * 3 - q);
          const seam = Math.exp((Math.cos(turn * 13 + q * .51 + phase) - 1) * 1.83);
          const pleat = Math.cos(turn * 6 + q * .78 - phase);
          const fold = .62 * Math.sin(q * 2.91 + theta * 3.0) + .38 * Math.sin(1.7 * q - theta * 7 + phase);
          factor += (low + .77 * upper) * (.048 * pleat + .092 * fold - .089 * seam);
          occlusion += (.146 * low + .091 * upper) * seam + .198 * low;
        }
        if (dragon && root) {
          const edge = Math.sin(3 * theta + phase + q * .81);
          factor += .027 * edge;
          occlusion += .09 - .017 * edge + .19 * smooth(-normal.y);
        }
        if (wound && trunk && q > 4.32 && q < 5.95 && theta > -.21 && theta < .99) {
          tree.wound(theta, q, wound);
          factor += wound.depth;
          occlusion += wound.shade;
          scar = wound.wood;
        }
        if (skin) {
          skin.sample(ca, sa, theta);
          factor += skin.delta;
          occlusion += skin.occlusion;
        }
        const rr = swell * factor;
        normal.copy(x).multiplyScalar(ca).addScaledVector(y, sa);
        if (skin && root) {
          normal.x *= 1 - skin.pinch;
          normal.z *= 1 - skin.pinch;
          normal.y += skin.lift / Math.max(1e-6, rr);
        }
        if (bridge && normal.y > 0) {
          const top = bridge * smooth(normal.y * 1.31);
          const channel = Math.cos(theta * 5 + phase + q * 0.61 + 0.52 * Math.sin(q * 1.63 + theta * 3));
          const width = 1 - top * (0.39 - 0.052 * channel);
          normal.x *= width;
          normal.z *= width;
          normal.y *= 1 + top * (heel + 0.073 * channel);
          occlusion += top * (0.116 - 0.081 * channel);
        }
        pos[3 * v] = p.x + normal.x * rr;
        pos[3 * v + 1] = p.y + normal.y * rr * (root ? 0.74 : 1);
        pos[3 * v + 2] = p.z + normal.z * rr;
        if (fracture) {
          // Unsawn snags splinter along the grain under their own weight.
          const split = broken
            ? fracture * .51 * (0.433 * Math.sin(theta - phase) + 0.279 * Math.cos(theta * 4 + phase)
              + 0.171 * Math.sin(7 * theta - phase) + .524 * Math.pow(Math.max(0, Math.cos(3 * theta - phase)), 11))
            : fracture * (0.23 * Math.sin(theta * 3 + phase) + 0.16 * Math.cos(theta * 7 - phase));
          pos[3 * v] += tan.x * split;
          pos[3 * v + 1] += tan.y * split;
          pos[3 * v + 2] += tan.z * split;
        }
        uv[2 * v] = (theta + grainBend * (1 - smooth((Math.abs(theta) - 1.62) / 1.36))) * r;
        uv[2 * v + 1] = dist + phase;
        data[4 * v] = r;
        data[4 * v + 1] = clamp(ao * (0.95 + (factor - 1) * 0.52 - scar * 0.38 - occlusion), 0.15);
        data[4 * v + 2] = scar;
        data[4 * v + 3] = axis.fig ? -mix(figStart, figTip, k / end)
          : driftwood ? -mix(grainStart, 1, k / end) : collar;
        ids[v] = id;
        if (k && s !== sides) {
          indices[index++] = v - stride;
          indices[index++] = v - stride + 1;
          indices[index++] = v;
          indices[index++] = v;
          indices[index++] = v - stride + 1;
          indices[index++] = v + 1;
        }
        v++;
      }
      dist += p.distanceTo(next);
      prev.copy(p); p.copy(next);
    }
    if (capRings) {
      const outside = v - stride;
      const radius = radii.at(-1);
      for (const [scale, height, scar] of capRings) {
        seams[seam++] = v; seams[seam++] = v + sides;
        for (let s = 0; s <= sides; s++, v++) {
          const [ca, sa, theta] = lut[s];
          const grain = 0.055 * Math.sin(phase + 3 * sa) * (1 - scale);
          const ring = normal.fromArray(pos, 3 * (outside + s)).lerp(p, 1 - scale);
          // Broken fibres project away from a darker recessed heart.
          // Keep each fibre on its own radius for a closed end in export.
          const fibre = broken
            ? Math.sin(3 * theta - phase + ca * .54) + .53 * Math.sin(6 * theta + phase + sa)
            : 0;
          const offset = broken ? fracture * (height * fibre + .061 * scale) : radius * height;
          ring.addScaledVector(tan, offset).toArray(pos, v * 3);
          uv[2 * v] = ca * scale * radius;
          uv[2 * v + 1] = dist + phase + sa * scale * radius;
          data[4 * v] = radius;
          data[4 * v + 1] = broken ? .666 + fibre * .165 : 0.88;
          data[4 * v + 2] = scar + grain;
          data[4 * v + 3] = broken ? -1 : scale;
          ids[v] = id;
          if (s === sides) continue;
          indices[index++] = v - stride;
          indices[index++] = v - stride + 1;
          indices[index++] = v;
          indices[index++] = v;
          indices[index++] = v - stride + 1;
          indices[index++] = v + 1;
        }
      }
    }
    pos[3 * v] = p.x; pos[3 * v + 1] = p.y; pos[3 * v + 2] = p.z;
    uv[2 * v + 1] = dist + phase + (axis.cut ? 0 : radii.at(-1));
    data[4 * v] = radii.at(-1);
    data[4 * v + 1] = broken ? .43 : cut ? 0.74 : 0.96;
    data[4 * v + 2] = cut ? 1 : 0;
    if (driftwood) data[4 * v + 3] = -1;
    if (axis.fig) data[4 * v + 3] = -figTip;
    ids[v] = id;
    if (emerging && !axis.cut) {
      const length = points.at(-2).distanceTo(points.at(-1)) / sub;
      const weight = clamp(length * 0.76 / radii.at(-1), 0.00001);
      tips.push(index, index + sides * 3, weight);
    }
    for (let s = 0; s < sides; s++) {
      indices[index++] = v;
      indices[index++] = v - stride + s;
      indices[index++] = v - stride + s + 1;
    }
    v++;
    if (!lod) {
      // Closed bases keep the high-resolution export solid if a user isolates
      // a branch in a modelling application.
      points[0].toArray(pos, v * 3);
      uv[2 * v + 1] = phase;
      data[4 * v] = r0; data[4 * v + 1] = 0.5; data[4 * v + 3] = 1;
      ids[v] = id;
      bases[cap++] = base; bases[cap++] = v + 1; bases[cap++] = sides;
      for (let s = 0; s < sides; s++) {
        const edge = v + 1 + s;
        p.fromArray(pos, (base + s) * 3).toArray(pos, 3 * edge);
        uv[2 * edge] = lut[s][0] * r0;
        uv[2 * edge + 1] = phase + lut[s][1] * r0;
        data[4 * edge] = r0; data[4 * edge + 1] = 0.5; data[4 * edge + 3] = 1;
        ids[edge] = id;
        indices[index++] = v;
        indices[index++] = v + 1 + (s + 1) % sides;
        indices[index++] = edge;
      }
      v += stride;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'Wood · ' + tree.meta.name;
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('branchId', new THREE.BufferAttribute(ids, 1));
  geometry.setAttribute('barkData', new THREE.BufferAttribute(data, 4));
  const normals = woodNormals(pos, indices, seams, tips);
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (ranges.size) healForks(ranges, pos, normals, data, maple);
  if (banyan) {
    for (let i = 0; i < tips.length; i += 3) {
      const first = tips[i], last = tips[i + 1];
      const cap = indices[first];
      for (let k = indices[first + 1]; k <= indices[last - 1]; k++) alignRim(normals, k, cap);
    }
  }
  // Seat the finished bark after adding relief to the buttress junctions.
  if (seat) {
    if (folds) relaxMapleFolds([...ranges.values()].filter(r => r.axis.bearing), pos, normals);
    for (const { axis, base, stride, rows } of ranges.values()) {
      if (axis.kind !== 'root') continue;
      const cap = base + rows * stride;
      if (!axis.bearing && !axis.feeder) {
        seat(pos, normals, data, base + stride, cap);
        continue;
      }
      // On a fine emerging root, move the tip and its rim as one plane.
      // Individual radial adjustments at the cap can invert its fan.
      const rest = axis.bearing ? pos.slice(3 * base, 3 * (cap + 1)) : null;
      const x = pos[3 * cap], y = pos[3 * cap + 1], z = pos[3 * cap + 2];
      seat(pos, normals, data, base + stride, cap - stride, axis.feeder, axis.ledge ? stride : 0, axis.bearing);
      seat(pos, normals, data, cap, cap + 1, axis.feeder);
      const dx = pos[3 * cap] - x;
      const dy = pos[3 * cap + 1] - y;
      const dz = pos[3 * cap + 2] - z;
      for (let k = cap - stride; k < cap; k++) {
        pos[3 * k] += dx;
        pos[3 * k + 1] += dy;
        pos[3 * k + 2] += dz;
        alignRim(normals, k, cap);
      }
      if (rest) relaxMapleFolds([{ base, stride, rows }], pos, normals, rest);
    }
  }
  if (folds) relaxMapleFolds(folds, pos, normals);
  // The flat caps use separate normals but share exact boundary positions.
  for (let i = 0; i < bases.length; i += 3) {
    pos.copyWithin(3 * bases[i + 1], 3 * bases[i], 3 * (bases[i] + bases[i + 2]));
  }
  geometry.computeBoundingBox();
  return geometry;
}
