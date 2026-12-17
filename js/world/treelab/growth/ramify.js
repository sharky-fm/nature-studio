import { point, radius, smooth, clamp } from './core.js';

const { sin, cos, hypot, atan2, PI, min, max } = Math;

// Pine shoots form short fans near the tips of much older arms. Let an
// exposed outer fan turn upwards after a period of drooping, while younger
// shoots closer to the trunk seek an opening above the previous tier.
function pine(tree, limb) {
  const frame = tree.axes.slice();
  for (const a of frame) {
    if (a.kind !== 'branch' || a.order > 2) continue;
    const path = a.points, n = path.length - 1;
    const start = path[0], end = path[n];
    const rng = tree.rng(a.id + 9377);
    const dx = end.x - start.x, dz = end.z - start.z;
    const reach = hypot(dx, dz), angle = atan2(dz, dx);
    const windward = smooth((end.x + 4.8) / 8);
    const arch = a.order === 1 ? rng(.024,.156) : rng(.04,.254);
    const low = 1 - smooth((end.y - 3.1) / 7.8);
    const drop = (.28 + .72 * low) * arch * min(5.2,reach);
    const sway = rng(-.063,.071) * reach;
    const exposed = smooth((end.y - 3.15) / 7.3);
    const slip = a.order === 1 ? (.031 + .109 * exposed) * reach : .087 * reach;
    const up = rng(.017,.068) * min(reach,4.1);
    for (let j = 1; j <= n; j++) {
      const u = j / n;
      // Keep each socket fixed. Descendant displacements are propagated
      // once by develop(), including the stubs left by earlier storms.
      const weight = smooth((u - .23) / .69);
      const curl = smooth((u - .73) / .27);
      const p = path[j];
      p.y += up * curl - weight * drop;
      p.x += weight * reach * (.046 - .083 * windward) * cos(angle) - sin(angle) * sway * weight - slip * weight;
      p.z += weight * reach * (.046 - .083 * windward) * sin(angle) + cos(angle) * sway * weight;
    }
    if (tree.lod === 2) continue;
    if (a.order === 2 && rng() > .53) continue;
    const fans = a.order === 1 && reach > 3.65 ? 3 : 1;
    for (let k = 0; k < fans; k++) {
      const base = 6120000 + 50 * a.id + 7 * k;
      const t = a.order === 1 ? .31 + k * .22 + rng(-.06,.09) : rng(.37,.7);
      const at = n * t, side = (a.id + k) % 2 ? 1 : -1;
      const heading = angle + side * rng(.62,1.34);
      const spread = a.order === 1 ? rng(.63,1.41) : rng(.27,.57);
      const width = min(radius(a, at) * .56, spread * .043);
      const rise = a.order === 1 ? rng(-.43,.36) : rng(.03,.31);
      const birth = a.birth + a.duration * t + rng(.04,.13);
      const fan = limb(tree,a,at,heading,spread,rise,width,{
        id:base, order:3, steps:4, birth, duration:.211, taper:.33,
        arch:-spread * rng(.1,.28), twist:.78,
      });
      const buds = a.order === 1 ? 5 : 3;
      for (let j = 0; j < buds; j++) {
        const endBud = j === buds - 1;
        const u = endBud ? 4 : 1.64 + j * 2.16 / (buds - 1);
        const yaw = heading + (endBud ? 0 : (j%2 ? -1 : 1) * rng(.54,1.46));
        const length = rng(.16,.43) * (endBud ? 1.18 : 1);
        limb(tree,fan,u,yaw,length,rng(.126,.37),radius(fan,u) * (endBud ? 1 : .61),{
          id:base+j+1, order:4, steps:3, birth:birth+.083+.041*j, duration:.167,
          leaves:2, stride:tree.lod ? 2 : 1, arch:-length * .164, twist:.46, strength:rng(.68,.96),
        });
      }
    }
  }
}

// On a laceleaf maple the tips of a pad turn down and branch again. A pair
// of side buds emerges from a shared node, often with just one long survivor.
// These sprays use single leaves so the edge thins into a lacework of wood.
function maple(tree, limb) {
  if (tree.lod === 2) return;
  const leaders = new Map();
  for (const a of tree.axes)
    if (a.order === 4 && !a.shade && a.at === 3 && a.id % 10 === 1) leaders.set(a.parentId,a);
  for (const axis of tree.axes.slice()) {
    if (axis.kind !== 'branch' || axis.order !== 3 || axis.shade) continue;
    const last = axis.points.length - 1;
    const tip = axis.points[last];
    const rim = smooth((hypot(tip.x, tip.z) - 1.37) / 2.17);
    const rng = tree.rng(axis.id + 71361);
    if (rng() > .103 + .397 * rim) continue;
    const base = 7200000 + 8 * axis.id;
    const yaw = atan2(tip.z,tip.x) + rng(-.84,.84);
    const outer = rim > .19 && rng() < .68 && leaders.get(axis.id);
    const host = outer || axis;
    const at = (host.points.length - 1) * rng(.57,.94);
    const start = point(host,at);
    const reach = rng(.134,.326);
    const fall = clamp(rng(.31,.79) * (.43 + .68 * rim), .06, max(.08, start.y-.51));
    const r = min(.0063, radius(host,at) * .72);
    const birth = min(.785,host.birth + host.duration * .58);
    const leader = limb(tree,host,at,yaw,reach,-fall,r,{
      id:base, order:4, steps:5, birth, duration:.171, taper:.22, leaves:3,
      pendulous:true, arch:.049, twist:.88, strength:.75,
    });
    leader.shade = true;
    for (let node = 0; node < 2; node++) {
      const u = 1.83 + node * 1.56;
      const direction = yaw + .34 + node * PI * .5;
      const tilt = rng(.78,1.19);
      for (let i = 0; i < 2; i++) {
        if (i && rng() < .38) continue;
        const twig = limb(tree,leader,u,direction+(i ? PI : 0),reach * rng(.32,.73),
          -fall * rng(.12,.43) * tilt,radius(leader,u)*.611,{
            id:base + 1 + 2*node + i, order:4, steps:3, birth:birth+.051 + .036*node,
            duration:.107, leaves:2, taper:.24, arch:.018, twist:.72, strength:.61,
          });
        twig.shade = true;
      }
    }
  }
}

export function ramify(tree, limb) {
  if (tree.inGrove) return;
  if (tree.meta.id === 'pine') pine(tree,limb);
  if (tree.meta.id === 'maple') maple(tree,limb);
}
