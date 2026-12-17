import { smooth, clamp, mix } from './core.js';

// In the seed study only, match the ordinary growing bole to a millimetre
// scale hypocotyl. The same translation at any given height applies to
// every branch and bud, so no insertion moves away from its parent.
// Once the trunk outgrows this first internode all corrections are zero.
export function createHandoff(ground) {
  const source = new Float32Array(8 * 4);
  const delta = new Float32Array(8 * 2);
  const roots = [];
  let lastTexture, lastVersion = -1, start, count, data, tracked, limit;
  function align(rig, group) {
    const { tree } = rig;
    const texture = rig.uniforms.tlGrowthPath.value;
    data = texture.image.data;
    const age = tree.age;
    const shift = 1 - smooth((age-.014)/.046);
    if (shift <= 0 || (texture === lastTexture && lastVersion === texture.version)) return;
    if (lastTexture !== texture) {
      const axis = tree.branches.find(b => b.kind === 'trunk');
      start = 4 * rig.address(axis.points[0]);
      tracked = Math.min(axis.points.length,8);
      roots.length = 0;
      for (const branch of tree.branches) {
        if (branch.kind !== 'root') continue;
        const head = 4 * rig.address(branch.points[0]);
        roots.push([head, head + 4 * branch.points.length]);
      }
      // Leave the unused padding of the final texture row untouched.
      const last = rig.juvenile?.branches.at(-1) ?? tree.branches.at(-1);
      limit = 4 * (1 + rig.address(last.points.at(-1)));
    }
    const turn = group.quaternion;
    const cs = 1-2*turn.y*turn.y, sn = -2*turn.y*turn.w;
    source.set(data.subarray(start,start+tracked*4));
    count = 1;
    while (count<tracked && source[count*4+1] > source[(count-1)*4+1]+1e-7) count++;
    const easeIn = smooth((age-.014)/.006);
    const girth = (.191+.809*smooth((age-.018)/.041))*easeIn;
    const base = group.position;
    for (let j=0; j<count; j++) {
      const i = 4*j;
      const y = source[i+1]-base.y;
      const f = clamp(y/.07738);
      const dx = .01065 - .00672*f - .00075*Math.sin(3.45*f);
      const dz = .00424 - .00295*f;
      delta[2*j] = (base.x + dx*cs - dz*sn - source[i])*shift;
      delta[2*j+1] = (base.z + dz*cs + dx*sn - source[i+2])*shift;
    }
    // New laterals first extend from the young stem, then spread into
    // the mature silhouette. Raise the apex at the same rate.
    const spread = smooth((age - .014) / .014);
    const apex = base.y + .07738;
    for (let i=0; i<limit; i+=4) {
      const y = data[i+1];
      let j=0;
      while (j+1<count && source[4*j+5] <= y) j++;
      const k = Math.min(count-1,j+1);
      const u = k===j ? 0 : clamp((y-source[j*4+1])/(source[k*4+1]-source[j*4+1]));
      data[i] += mix(delta[2*j],delta[2*k],u);
      data[i+2] += mix(delta[2*j+1],delta[2*k+1],u);
      if (spread < 1) {
        const cx = mix(source[4*j]+delta[2*j], source[4*k]+delta[2*k], u);
        const cz = mix(source[4*j+2]+delta[2*j+1], source[4*k+2]+delta[2*k+1], u);
        data[i] = mix(cx, data[i], spread);
        data[i+2] = mix(cz, data[i+2], spread);
        if (y > apex) data[i+1] = mix(apex, y, spread);
      }
      data[i+3] *= girth;
    }
    // Lateral roots develop below the humus. Only the older, swelling
    // shoulders of the root flare eventually break the surface.
    const relief = smooth((age - .039) / .021);
    const rooted = smooth((age - .029) / .013);
    for (const [lo,hi] of roots) {
      for (let i = lo; i < hi; i += 4) {
        data[i+3] *= rooted;
        if (data[i+3] === 0) continue;
        const floor = ground ? ground(data[i],data[i+2]) : base.y;
        data[i+1] = mix(Math.min(floor - .0015,data[i+1]), data[i+1], relief);
      }
    }
    texture.needsUpdate = true;
    lastVersion = texture.version;
    lastTexture = texture;
  }

  function place(point, group, influence) {
    const y = group.position.y + .001*point.y;
    let i=0;
    while (i+1<count && data[start+4*i+5] < y) i++;
    const a = start+4*i, b = i+1<count ? a+4 : a;
    const u = a===b ? 0 : clamp((y-data[a+1])/(data[b+1]-data[a+1]));
    const dx = mix(data[a],data[b],u)-group.position.x;
    const dz = mix(data[a+2],data[b+2],u)-group.position.z;
    const turn = group.quaternion;
    const cs = 1-2*turn.y*turn.y, sn = -2*turn.y*turn.w;
    point.x = mix(point.x,1000*(dx*cs+dz*sn),influence);
    point.z = mix(point.z,1000*(dz*cs-dx*sn),influence);
  }
  return { align, place };
}
