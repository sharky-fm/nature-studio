import { EXTENSION, growthPeriod, bendWeight, tipTaper, clamp, smooth, mix, flushBranches } from './core.js';
import { trunkClearance } from './habits.js';
import { growAlong } from './foot.js';

// Use the same storage and the same internode sampler for paused geometry,
// GLB exports and the GPU growth path. Site deformation, contact and bends
// are solved once at maturity before a shoot is clipped to its present age.
export function addRecord(records, byId, axis, first) {
  const parent = byId.get(axis.parentId);
  const temporary = axis.temporary;
  const root = axis.kind === 'root';
  const { count, basal, start, span } = growthPeriod(axis, parent);
  const self = { axis, parent, first, count, root, basal, start, span, extent: 0, temporary };
  records.push(self);
  byId.set(axis.id, self);
  return self;
}

export function sampleAxes(records, path, age, dev, species, options, bounds) {
  const ground = options.ground;
  const stones = !!options.obstacles?.length;
  const scale = Math.pow(age, 0.32);
  const across = scale * (0.7 + 0.3 * Math.sqrt(age));
  const girth = Math.pow(age, 0.68);
  const rootExtent = 0.63 + 0.37 * smooth(age / 0.37);
  const clearing = smooth(dev / trunkClearance(species));
  let x0 = Infinity, y0 = Infinity, z0 = Infinity;
  let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const rec of records) {
    const { parent, axis, count, first, temporary } = rec;
    const { points, radii } = axis;
    const origin = points[0];
    let x = origin.x * across, y = origin.y * scale, z = origin.z * across;
    if (parent) {
      const at = axis.at * (rec.basal ? rootExtent : 1);
      const j = Math.min(parent.count - 1, Math.floor(at));
      // A curved cherry spray has a dedicated ring at its fork. Follow
      // that moving ring while the supporting internode is still opening.
      const u = at === parent.axis.flowerFork ? at - j : clamp((at - j) / clamp(parent.extent - j, 0.00001));
      const i = 4 * (parent.first + j);
      x = mix(path[i], path[i + 4], u);
      y = mix(path[i + 1], path[i + 5], u);
      z = mix(path[i + 2], path[i + 6], u);
    }
    if (axis.bed) {
      rec.extent = growAlong(axis,dev,age,x,y,z,path,4*first);
      for(let j=0,i=4*first;j<=Math.ceil(rec.extent);j++,i+=4) {
        const r=radii[j]*path[i+3], px=path[i],py=path[i+1],pz=path[i+2];
        x0=Math.min(x0,px-r);y0=Math.min(y0,py-r);z0=Math.min(z0,pz-r);
        x1=Math.max(x1,px+r);y1=Math.max(y1,py+r);z1=Math.max(z1,pz+r);
      }
      continue;
    }
    let life = 1;
    if (temporary) {
      const phase = (dev - temporary.birth) / temporary.lifespan;
      life = 1 - smooth((phase - 0.58) / 0.42);
      if (temporary.trunk) life *= smooth((temporary.dist - temporary.threshold * clearing) / 0.12);
    }
    // On stony soil the mature root's route is already solved in world
    // coordinates. Extend the tip along that route so a bend over a rock
    // stays put. A daughter root can only open after its fork has arrived.
    const fixed = stones && rec.root;
    let f = clamp((dev - rec.start) / rec.span);
    if (fixed && parent.root) f *= smooth((parent.extent - axis.at) * 0.83);
    rec.life = life;
    const active = life > 0 && f > 0;
    const extension = active ? count * Math.pow(f, EXTENSION) * (fixed ? across : 1) : 0;
    rec.extent = extension;
    if (!active) {
      // A dormant or senescent axis degenerates at its point of insertion.
      for (let j = 0, i = first * 4; j <= count; j++, i += 4) {
        path[i] = x; path[i + 1] = y; path[i + 2] = z; path[i + 3] = 0;
      }
      continue;
    }
    const radius = girth * (0.16 + 0.84 * Math.sqrt(f)) * smooth(f * 21) * life;
    const extending = f < 1 && axis.kind === 'branch' && axis.order <= 2;
    const lateral = across * life, rise = scale * life;
    for (let j = 0, i = first * 4; j <= count; j++, i += 4) {
      const node = Math.min(j, extension);
      const base = Math.floor(node), t = node - base;
      const a = points[base], b = t ? points[base + 1] : a;
      let px = x + (mix(a.x, b.x, t) - origin.x) * lateral;
      let pz = z + (mix(a.z, b.z, t) - origin.z) * lateral;
      let py = y + (mix(a.y, b.y, t) - origin.y) * rise;
      if (fixed && j) {
        const blend = Math.max(0, 1 - node);
        px = mix(a.x, b.x, t) + (x - origin.x) * blend;
        py = mix(a.y, b.y, t) + (y - origin.y) * blend;
        pz = mix(a.z, b.z, t) + (z - origin.z) * blend;
      } else if (stones && axis.anchored && axis.kind === 'prop') {
        // The foot of a banyan prop becomes a fixed root bed as it lands.
        const reach = smooth((node / count - 0.64) / 0.36);
        px = mix(px, mix(a.x, b.x, t), reach);
        py = mix(py, mix(a.y, b.y, t), reach);
        pz = mix(pz, mix(a.z, b.z, t), reach);
      } else if (rec.root && j && age < 1) {
        const floor = ground ? ground(px, pz) : 0;
        const cover = smooth((1 - f) * 1.8) * smooth((node / extension - 0.39) * 1.64);
        const currentRadius = mix(radii[base], radii[t ? base + 1 : base], t);
        py = mix(py, Math.min(py, floor - currentRadius * radius * 1.4), cover);
      }
      if (rec.bend && age < 1 && !fixed && j) {
        // A bend is entered in metres at the current tip. Remove the
        // mature displacement and ease in the user's offset as it opens.
        const rest = mix(bendWeight(base / count), bendWeight((base + 1) / count), t);
        const target = bendWeight(node / extension) * smooth(extension) * life;
        px += (rec.bend.x ?? 0) * (target - rest * lateral);
        py += (rec.bend.y ?? 0) * (target - rest * rise);
        pz += (rec.bend.z ?? 0) * (target - rest * lateral);
      }
      let taper = f < 1 ? mix(1, Math.max(0.18, f), (node / extension) ** 3) : 1;
      if (extending) taper *= tipTaper(extension - node, f);
      const w = j <= extension ? radius * taper : radius * taper * smooth(1 + extension - j);
      // At the final frame each point is bit-identical to the original
      // control point converted to float, even after deep branch ancestry.
      path[i] = age === 1 ? a.x : px;
      path[i + 1] = age === 1 ? a.y : py;
      path[i + 2] = age === 1 ? a.z : pz;
      path[i + 3] = w;
      if (j > Math.ceil(extension)) continue;
      const r = radii[j] * w;
      if (px - r < x0) x0 = px - r;
      if (py - r < y0) y0 = py - r;
      if (pz - r < z0) z0 = pz - r;
      if (px + r > x1) x1 = px + r;
      if (py + r > y1) y1 = py + r;
      if (pz + r > z1) z1 = pz + r;
    }
  }
  if (bounds) {
    bounds.min.set(x0, y0, z0);
    bounds.max.set(x1, y1, z1);
  }
}

export function sampleBranches(model, options, axes) {
  const { age, development, meta } = model;
  const records = [], byId = new Map();
  let size = 0;
  for (const axis of axes) size += addRecord(records, byId, axis, size).count + 1;
  for (const bend of options.bends ?? []) {
    const record = byId.get(bend.id);
    if (record && !record.axis.cut) record.bend = bend;
  }
  const path = new Float64Array(size * 4);
  sampleAxes(records, path, age, development, meta.id, options);
  const branches = [], shoots = [];
  for (const rec of records) {
    const { axis, extent, parent, first, temporary } = rec;
    if (extent < .008 || parent && !parent.live) continue;
    const end = Math.ceil(extent);
    const { points, radii } = axis;
    points.length = radii.length = end + 1;
    for (let j = 0, k = first * 4; j <= end; j++, k += 4) {
      points[j].fromArray(path, k);
      radii[j] = Math.max(1e-7, radii[j] * path[k+3]);
    }
    axis.extent = extent;
    axis.childCount = 0;
    if (parent && axis.kind === 'branch') parent.axis.childCount++;
    if (temporary) axis.strength *= Math.sqrt(rec.life);
    rec.live = true;
    branches.push(axis);
  }
  flushBranches(model, branches, shoots);
  return { branches, shoots };
}
