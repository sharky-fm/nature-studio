import { V, TAU, hash, smooth, mix } from './core.js';
import { tessellation } from './wood.js';

// Final cross section of a closing wound. The cambium rolls in over the
// surrounding cut, leaving a small dark patch of older heartwood exposed.
// The six entries correspond to the six concentric cap rings in wood.js.
const PROFILE = [
  [1.064,.128,.006], [.977,.259,.009], [.781,.335,.014],
  [.505,.327,.026], [.254,.213,.12], [.154,.097,.60],
];

function patch(geometry, stump, first) {
  const { position, normal, barkData } = geometry.attributes;
  const [sides, sub] = tessellation(stump, 0, false, 'maple');
  const stride = sides + 1, outer = first + (stump.points.length - 1) * sub * stride;
  const begin = outer + stride, count = PROFILE.length * stride + 1;
  const changes = [position,normal,barkData].map(attribute => {
    const width = attribute.itemSize, start = begin * width;
    const from = attribute.array.slice(start, start + count*width);
    return { attribute, start, from, to:from.slice() };
  });
  const [vertices,normals,mask] = changes.map(c => c.to);
  const origin = stump.points.at(-1);
  const axis = origin.clone().sub(stump.points.at(-2)).normalize();
  const radius = stump.radii.at(-1), phase = TAU * hash(stump.id)/4294967296;
  const ray = new V(), p = new V();
  for (let s = 0; s <= sides; s++) {
    const angle = s % sides * TAU / sides;
    const wrinkle = .09*Math.sin(3*angle + phase) + .044*Math.cos(5*angle - phase);
    const lobe = .22 * Math.cos(angle + phase) + wrinkle;
    ray.fromBufferAttribute(position,outer+s).sub(origin);
    for (let k = 0; k < PROFILE.length; k++) {
      const [r,h,scar] = PROFILE[k];
      const j = s + k*stride;
      const radial = r * (1 + lobe * (.06 + .112*k));
      p.copy(origin).addScaledVector(ray, radial)
        .addScaledVector(axis, h * radius * (1 + lobe)).toArray(vertices,j*3);
      mask[j*4+1] = .86 - .052*Math.cos(phase+angle) - .21*scar;
      mask[j*4+2] = scar * (1 + .22*wrinkle);
      // Retain a radial coordinate on the exposed face as the opening
      // closes. The remaining annual rings keep their physical spacing.
      mask[j*4+3] = radial;
    }
  }
  p.copy(origin).addScaledVector(axis,radius*.062).toArray(vertices,(count-1)*3);
  const tangent = new V(), inward = new V();
  for (let j = 0; j < count-1; j++) {
    const s = j % stride, row = j-s;
    const before = row + (s+sides-1) % sides, after = row + (s+1) % sides;
    tangent.fromArray(vertices,after*3).sub(p.fromArray(vertices,before*3));
    inward.fromArray(vertices,Math.min(count-1,j+stride)*3);
    if (j < stride) inward.sub(p.fromBufferAttribute(position,outer+s));
    else inward.sub(p.fromArray(vertices,(j-stride)*3));
    tangent.cross(inward).normalize().toArray(normals,3*j);
  }
  axis.toArray(normals,(count-1)*3);
  mask[(count-1)*4+1] = .63;
  return changes;
}

// Only the selected cap rings are dynamic. Reusing the original ring at
// their boundary keeps the healed side attached to the stationary stump.
export function woundMotion(tree, cuts) {
  if (tree.lod || !cuts.length) return null;
  const ids = tree.geometry.attributes.branchId.array;
  const changes = [];
  let cursor = 0;
  for (const { stump, t } of cuts) {
    while (cursor < ids.length && ids[cursor] !== stump.id) cursor++;
    if (cursor === ids.length) break;
    changes.push({ t, parts: patch(tree.geometry,stump,cursor) });
  }
  return (time, live = false) => {
    for (const { t, parts } of changes) {
      const u = smooth((t*time) ** .74);
      for (const { attribute, start, from, to } of parts) {
        const data = attribute.array;
        if (u === 0 || u === 1) data.set(u === 1 ? to : from,start);
        else {
          for (let j = 0; j < from.length; j++) data[start+j] = mix(from[j],to[j],u);
          if (attribute === tree.geometry.attributes.normal) {
            for (let j = start; j < start+from.length; j += 3) {
              const length = Math.hypot(data[j],data[j+1],data[j+2]) || 1;
              data[j] /= length; data[j+1] /= length; data[j+2] /= length;
            }
          }
        }
        if (live) {
          attribute.addUpdateRange(start,from.length);
          attribute.needsUpdate = true;
        }
      }
    }
  };
}
