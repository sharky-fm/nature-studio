import * as THREE from 'three';
import { routeAroundStones } from './contact.js';

export const V = THREE.Vector3;
export const TAU = Math.PI * 2;
export const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n));
export const mix = (a, b, t) => a + (b - a) * t;
export function smooth(t) { t = clamp(t); return t * t * (3 - 2 * t); }
export function hash(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}
export function random(seed) {
  return (lo = 0, hi = 1) => lo + (hi - lo) * (hash(seed += 0x9e3779b9) / 4294967296);
}

// Long-lived specimens spend a much smaller fraction of their timeline
// without a crown. Height, girth and axis extension use separate curves.
export const ESTABLISHMENT = { maple: 1, baobab: 0.67, banyan: 0.91, sequoia: 0.83, pine: 0.96, willow: 0.86, sakura: 0.82, dragon: 0.913 };
export const EXTENSION = 0.76;
export const bendWeight = u => u * u * (1.6 - 0.6 * u);

// A new leader ends in a slender growing tip. Its last internode fills
// out slowly as the bough approaches its full length.
export function tipTaper(distance, f) {
  const nose = smooth(distance / 1.24);
  return mix(0.19 + 0.81 * nose, 1, smooth((f - 0.82) / 0.18));
}

// The live time lapse and a tree rebuilt at any paused age use the same
// growth clock. A lateral cannot open before its point of insertion exists.
export function growthPeriod(axis, parent) {
  const count = axis.points.length - 1;
  const basal = axis.kind === 'root' && parent?.axis.kind === 'trunk';
  const attach = axis.at * (basal ? 0.63 : 1);
  const earliest = parent ? parent.start + parent.span *
    Math.pow(clamp(attach / parent.count), 1 / EXTENSION) : 0;
  const start = Math.min(0.965, Math.max(axis.birth, earliest));
  const span = Math.min(0.995 - start, Math.max(axis.duration * 0.58, axis.birth + axis.duration - start));
  return { axis, count, basal, start, span };
}

function trimTo(points, radii, extent) {
  const end = Math.ceil(extent);
  points[end].lerp(points[end - 1], end - extent);
  radii[end] = mix(radii[end], radii[end - 1], end - extent);
  points.length = radii.length = end + 1;
}

export function point(axis, at) {
  const i = Math.floor(at);
  const p = axis.points[i].clone();
  return at === i ? p : p.lerp(axis.points[i + 1], at - i);
}
export function radius(axis, at) {
  const i = Math.floor(at);
  return at === i ? axis.radii[i] : mix(axis.radii[i], axis.radii[i + 1], at - i);
}

// Each botanical axis has its own random stream. Removing a lower limb
// cannot change the geometry or leaf positions of a surviving neighbour.
export class Plant {
  constructor(meta, options) {
    this.meta = meta;
    this.seed = (options.seed ?? 42) >>> 0;
    this.age = clamp(options.age ?? 1, 0.005);
    this.development = Math.pow(this.age, ESTABLISHMENT[meta.id]);
    this.lod = Math.round(clamp(options.lod ?? 0, 0, 2));
    this.biome = options.grove === true ? options.biome : undefined;
    this.inGrove = this.biome === 'maple' ||
      (this.biome === 'banyan' && meta.id === 'banyan' && this.lod > 0 &&
        Number.isInteger(options.groveIndex) && options.groveIndex >= 0 && options.groveIndex < 8) ||
      this.lod === 2 &&
      (this.biome === 'sakura' || this.biome === 'pine' || this.biome === 'willow');
    this.groveIndex = this.inGrove ? options.groveIndex : undefined;
    this.compactWood = this.lod === 1 && options.compactWood === true;
    this.moisture = clamp(options.moisture ?? 0.7);
    this.axes = [];
    this.next = 1;
  }
  rng(id) { return random(hash(id ^ hash(this.seed))); }
  // at is the fractional control point index on the supporting axis.
  axis(parent, at, coords, baseRadius, opts = {}) {
    const id = opts.id ?? this.next++;
    const kind = opts.kind ?? (parent ? 'branch' : 'trunk');
    const order = opts.order ?? (parent ? parent.order + 1 : 0);
    const points = parent ? [point(parent, at)] : [];
    const radii = parent ? [baseRadius] : [];
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      points.push(new V(c[0], c[1], c[2]));
      radii.push(c[3]);
    }
    const axis = {
      id, parentId: parent?.id ?? 0, at, kind, order, points, radii,
      birth: opts.birth ?? 0, duration: opts.duration ?? 0.25,
      leaves: opts.leaves ?? 0, knots: opts.knots, strength: opts.strength ?? 1,
      stride: opts.stride ?? 1,
      anchored: opts.anchored ?? false,
    };
    this.axes.push(axis);
    return axis;
  }
}

export function leafSites(axis, tree, shoots, fallback) {
  const { points, radii, id } = axis;
  const n = points.length - 1;
  const l = Math.max(0, n - (fallback ? 1 : axis.leaves));
  const rnd = tree.rng(id ^ 0x9b9c47);
  const h = tree.meta.height, w = tree.meta.width;
  const stride = fallback ? 1 : axis.stride;
  for (let j = l; j < n; j += stride) {
    const a = points[j], b = points[Math.min(n, j + stride)];
    if (a.distanceToSquared(b) < 0.00001) continue;
    const light = clamp(0.55 * b.y / h + 1.25 * Math.hypot(b.x, b.z) / w);
    const vigor = clamp((0.42 + 0.6 * light) * (0.68 + 0.39 * tree.moisture) *
      axis.strength * rnd(0.8, 1.15), 0.14);
    shoots.push({ a, b, radius: radii[j], branchId: id, vigor, phase: rnd() });
    if (axis.shade) shoots[shoots.length - 1].shade = true;
    if (axis.pendant) {
      const shoot = shoots[shoots.length - 1];
      shoot.tip = (j + Math.min(n, j + stride)) / (2 * axis.leaves);
      if (axis.flank) shoot.flank = true;
    }
  }
}

// Follow the existing bend up to the point where the branch actually emerges
// from its parent. At an acute fork a fixed-length stump would be buried.
function sever(axis, parent) {
  const { points, radii } = axis;
  const path = parent.points;
  const a = new V(), d = new V(), test = new V();
  const needed = radii[0] * 0.66;
  function clearance(p) {
    let gap = Infinity;
    for (let j = 1; j < path.length; j++) {
      const begin = path[j - 1];
      d.subVectors(path[j], begin);
      const t = clamp(a.subVectors(p, begin).dot(d) / (d.lengthSq() || 1));
      const dist = a.addScaledVector(d, -t).length();
      gap = Math.min(gap, dist - mix(parent.radii[j - 1], parent.radii[j], t));
    }
    return gap;
  }
  const last = points.length - 1;
  let i = 1;
  while (i < last && clearance(points[i]) < needed) i++;
  let low = 0, high = i === last && clearance(points[i]) < needed ? 0.78 : 1;
  for (let n = 0; n < 8; n++) {
    const t = (low + high) * 0.5;
    test.lerpVectors(points[i - 1], points[i], t);
    if (clearance(test) < needed) low = t;
    else high = t;
  }
  points[i].lerp(points[i - 1], 1 - high);
  radii[i] = mix(radii[i - 1], radii[i], high) * 0.96;
  points.length = radii.length = i + 1;
  axis.extent = i - 1 + high;
  axis.kind = 'snag';
  axis.leaves = 0;
}

// The same local-to-garden orientation is used for the growth field and
// for drawing. In particular a mirrored maple must still find the same gap.
export function orientation(tree) {
  if (tree.meta.id !== 'maple' || tree.seed === 42 || tree.inGrove || tree.gardenMaple)
    return { turn: 0, mirror: 1, warp: 0, sway: 0, rise: 1, spec: 1 };
  const rng = tree.rng(0x7329);
  return { turn: rng(-1.4, 1.4), mirror: rng() < .5 ? -1 : 1, warp: rng(-.34, .34),
    sway: rng(-.48, .48), rise: rng(.86, 1.12), spec: rng(.83, 1.17) };
}

export function develop(tree, options, withFoliage = true) {
  const { age, development, meta, moisture } = tree;
  const cuts = new Set(options.pruned ?? []);
  const bends = new Map((options.bends ?? []).map(b => [b.id, b]));
  const rocks = options.obstacles ?? [];
  const ground = options.ground;
  const wind = clamp(options.wind ?? 0, -1, 1);
  const light = clamp(options.light ?? 0, -1, 1);
  const h = meta.height;
  const drought = (0.7 - moisture) * (meta.id === 'baobab' ? 0.36 : meta.id === 'willow' ? 1.25 : 1);
  const respond = light !== 0 || wind !== 0 || drought !== 0;
  const scale = Math.pow(age, 0.32) * (0.9 + moisture / 7);
  const lateral = scale * (0.7 + 0.3 * Math.sqrt(age));
  const girth = Math.pow(age, 0.68) * (0.86 + 0.2 * moisture);
  const branches = [], shoots = [], live = new Map();
  const displacement = new V();
  const { turn, mirror, warp, sway: drift, rise, spec } = orientation(tree);
  const sway = drift * lateral, scaleY = scale * rise;
  function space(p) {
    const y = Math.max(0, p.y / h);
    const theta = turn + y * warp;
    const sn = Math.sin(theta), cs = Math.cos(theta);
    const x = (p.x * cs - p.z * sn) * lateral * mirror;
    const z = (p.x * sn + p.z * cs) * lateral;
    const lean = h * lateral * (wind * (0.08 * y + 0.12 * y * y) + light * 0.059 * y * y);
    p.set(x * spec + lean + Math.sin(y * 3.7) * sway, p.y * scaleY, z);
    return p;
  }
  for (const axis of tree.axes) {
    const { id, parentId, kind, points, radii } = axis;
    const parent = live.get(parentId);
    if (axis.birth >= 1 || (parentId && (!parent || parent.cut))) continue;
    const root = kind === 'root';
    const prop = kind === 'prop';
    if (root && parent?.kind === 'trunk') {
      axis.at *= 0.63 + 0.37 * smooth(age / 0.37);
    }
    const at = axis.at;
    if (parent && at > parent.extent) continue;
    const cut = parent && cuts.has(id);
    const f = clamp((development - axis.birth) / axis.duration);
    if (f <= 0) continue;
    const count = points.length - 1;
    const extent = count * Math.pow(f, EXTENSION);
    const end = Math.ceil(extent);
    if (extent < 0.008) continue;
    const bend = bends.get(id);
    if (parent) {
      const a = Math.floor(at), b = Math.min(a + 1, parent.points.length - 1);
      const t = (at - a) / (Math.min(parent.extent, b) - a || 1);
      displacement.lerpVectors(parent.points[a], parent.points[b], t).sub(space(points[0].clone()));
    } else {
      displacement.set(0, 0, 0);
    }
    const rScale = girth * (0.16 + 0.84 * Math.sqrt(f)) * smooth(f * 21);
    const flexible = respond && kind === 'branch';
    const toward = wind * (0.046 + axis.order * 0.031);
    const sag = (drought * 0.041 + Math.abs(wind) * 0.012) * axis.order;
    if (extent < count) trimTo(points, radii, extent);
    for (let i = 0; i <= end; i++) {
      const p = space(points[i]).add(displacement);
      const t = i === end ? extent / count : i / count;
      // Interpolate against exact bud progress. Rounding up to the next
      // control point here would thicken every previous ring in a single frame.
      const progress = i === end ? 1 : i / extent;
      radii[i] *= rScale * (f < 1 ? mix(1, Math.max(0.18, f), Math.pow(progress, 3)) : 1);
      if (flexible && i) {
        // Normalise wind deflection before applying drought stress.
        const aspect = lateral / scale;
        const a = points[0], dx = (p.x - a.x) / aspect, dy = p.y - a.y, dz = (p.z - a.z) / aspect;
        const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-8;
        const x = dx + length * toward * t, y = dy - length * sag * t;
        const gain = (1 - drought * 0.082 * t)
          * length / (Math.sqrt(x * x + y * y + dz * dz) || length);
        p.set(a.x + x * gain * aspect, a.y + y * gain, a.z + dz * gain * aspect);
      }
      if (i && kind === 'branch' && (meta.id === 'willow' || meta.id === 'sakura' || meta.id === 'maple'))
        p.y = Math.max(p.y, 0.12 * scale);
      if (bend) {
        const w = bendWeight(progress);
        p.x += (bend.x ?? 0) * w; p.y += (bend.y ?? 0) * w; p.z += (bend.z ?? 0) * w;
      }
      if (!i && parent) continue;
      if (root) {
        const floor = ground ? ground(p.x, p.z) : 0;
        const settle = smooth(t * 4 + (1 - f) * i / end);
        p.y += (floor - displacement.y) * settle;
        const cover = smooth((1 - f) * 1.8) * smooth((i / end - 0.39) * 1.64);
        p.y = mix(p.y, Math.min(p.y, floor - radii[i] * 1.4), cover);
      } else if (prop && axis.anchored && t > 0.69) {
        const floor = ground ? ground(p.x, p.z) : 0;
        p.y += (floor - displacement.y) * smooth((t - 0.69) / 0.31);
      }
    }
    if (rocks.length) routeAroundStones(axis, rocks, options.obstacleGeometry);
    if (flexible) {
      const sunward = clamp(points[end].x / (meta.width * lateral * 0.5), -1, 1) * light;
      axis.strength *= clamp(1 + sunward * 0.24 - Math.abs(light) * 0.08 - drought * 0.13, 0.42, 1.2);
    }
    axis.extent = extent;
    axis.cut = Boolean(cut);
    if (cut) sever(axis, parent);
    if (parent && !root && !prop && !cut) parent.childCount = (parent.childCount ?? 0) + 1;
    branches.push(axis);
    live.set(id, axis);
  }
  if (withFoliage) flushBranches(tree, branches, shoots);
  return { branches, shoots };
}

export function flushBranches(tree, branches, shoots) {
  for (const branch of branches) {
    if (branch.kind !== 'branch' && branch.kind !== 'trunk') continue;
    if (branch.leaves) leafSites(branch, tree, shoots, false);
    else if (!branch.shade && !branch.childCount && (tree.age < 0.9 || tree.lod === 2)) leafSites(branch, tree, shoots, true);
  }
}
