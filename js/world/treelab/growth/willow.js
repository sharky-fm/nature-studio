import { V, TAU, mix, point, radius, smooth } from './core.js';

const { sin, cos, hypot, atan2, PI } = Math;

// Control stations along the smaller laterals. Each row holds horizontal
// reach, sideways turn, lift, descent and remaining radius as fractions.
const LATERAL = [
  [.49,  .426, .286, .243, .89],
  [.827, .857, .083, .725, .573],
  [1,    .73,  0,    1,    .264],
];

// A longer spray arches out from a supporting bow. The tip turns slightly
// inward below the sixth station. Entries are reach, drop, lift and radius.
const ARC = [
  [.264, 0,    .683, .903],
  [.579, 0,    1,    .827],
  [.818, 0,    .81,  .713],
  [.964, .078, .42,  .566],
  [1.05, .398, .174, .401],
  [1.067, .784, .069, .289],
  [1.04, 1,    0,    .154],
];

// Long rods under their own weight hang from bent shoulders. The exposed
// parts of a spray carry smaller laterals where two neighbouring fans part.
export function willowCurtain(tree) {
  const target = new V();
  const bend = new Map(), choice = [], arms = [];
  for (const a of tree.axes) {
    if (a.kind !== 'branch') continue;
    const p = a.points;
    if (!tree.lod && a.order === 2) {
      const tip = p.at(-1);
      const dist = hypot(tip.x, tip.z);
      const exposure = .85*smooth((dist-2.39)/4.74)+.79*smooth((tip.y-7)/5.2);
      const noise = tree.rng(a.id+6781)();
      arms.push({a, rank:exposure+.39*noise});
    }
    if (a.order === 3) {
      bend.set(a.id, a);
      // A continuous crown arc has an outward and a descending tangent.
      // Softening the transition at the top keeps the leading strand clear.
      const first = p[0], end = p[3];
      const dx = end.x - first.x, dz = end.z - first.z;
      const span = hypot(dx, dz), h = end.y - first.y;
      const arch = Math.min(span * .47, .152 + .123 * span);
      p[1].lerp(target.set(first.x + .454 * dx, first.y + .189 * h + .77 * arch,
        first.z + .454 * dz), .62);
      p[2].lerp(target.set(first.x + .798 * dx, first.y + .555 * h + .82 * arch,
        first.z + .798 * dz), .72);
      if (hypot(end.x, end.z) > 5.3) a.willowBow = true;
    }
    if (a.order !== 4) continue;
    const parent = bend.get(a.parentId);
    if (!parent || p.length !== 5) continue;
    const start = p[0], end = p[4], dir = atan2(end.z-start.z, end.x-start.x);
    const r = tree.rng(a.id + 18327);
    const reach = hypot(end.x-start.x, end.z-start.z);
    const drop = start.y - end.y;
    start.copy(point(parent, a.at));
    const dist = hypot(start.x, start.z);
    const out = smooth((dist - 3.55) / 3.94);
    const shift = (.335 + .665 * out) * Math.min(1, drop/1.55);
    const yaw = r(-.53, .53), dx = cos(dir+yaw), dz = sin(dir+yaw);
    const drift = r(.026, .173) * drop * shift;
    const flex = r(-.19, .184) * shift;
    const edge = r(-.129, .094);
    const kink = r(-.118, .208);
    const phase = r(0, TAU);
    const sag = mix(.23, 1, smooth((drop-.37)/1.65));
    const belt = smooth((Math.abs(start.x) - 3.27)/2.62);
    const reaches = (1 + .168 * belt) * drop * r(.967, 1.052);
    const minY = .31 + belt * (.554 + .263 * sin(phase + start.x * .62));
    const fall = Math.min(reaches, Math.max(.095, start.y-minY));
    // Sheltered sprays retain their outward set. On longer, more exposed
    // sides the weight of the terminal foliage turns the stem back to plumb.
    const hang = smooth((Math.abs(start.x)/Math.max(.1, dist)-.19)/.64) * sag;
    const angle = atan2(start.z, start.x);
    const radX = cos(angle), radZ = sin(angle);
    const scale = reach * r(1.03, 1.78) + drift * .384;
    a.pendant = true;
    for (let j = 1; j <= 4; j++) {
      const t = j/4;
      const turn = sin(PI*t);
      const arc = t * (1.74 - .74*t);
      const bow = 1 - (1-t)**2.83;
      const flow = mix(arc, bow, hang);
      const sweep = scale * flow + (.106 * sin(phase+t*5.37) + kink) * sag * turn;
      const cross = flex * turn + edge * sin(phase+t*4.539) * sag;
      const path = drift * mix(.386 * t + .614 * flow, .683 * bow, hang) * out;
      const lift = turn * Math.min(fall * .173, .367) * (1.13-t);
      p[j].set(start.x + dx*sweep - dz*cross + path*radX,
        start.y - t*fall + lift,
        start.z + dz*sweep + dx*cross + path*radZ);
      // The taper is continuous to the last narrow, pliant bud.
      a.radii[j] *= mix(1.076, .76, t*t*t);
    }
    if (tree.lod || drop < .79) continue;
    const rand = tree.rng(a.id + 112733);
    const score = .61 * out + .123 * smooth((start.y-8)/3.6)
      + .156 * smooth((drop-1)/3.3) + rand(.003, .81);
    choice.push({a, parent, score, dir, drop});
  }
  if (tree.lod) return spreadWillow(tree);

  // Rank with a seeded component so a bare gap in a sheltered fork survives.
  // Flank placement is independent of pruning and of the displayed age.
  choice.sort((a, b) => b.score-a.score);
  const selected = choice.slice(0, 212);
  for (const {a, parent, dir, drop} of selected) {
    const rand = tree.rng(a.id + 31747);
    const upper = rand() < .535;
    const branch = upper ? parent : a;
    const at = upper ? rand(.33, 2.41) : rand(.242, 2.614);
    const p = point(branch, at);
    if (p.y < .91) continue;
    const dx = cos(dir), dz = sin(dir);
    const sign = rand()<.5 ? -1 : 1;
    const side = dir + sign*rand(.48, 1.38);
    const arc = upper ? rand(.34, .618) : rand(.217, .43);
    const fall = Math.min(rand(.563, .957), p.y-.31, .69*drop);
    const up = upper ? rand(.111, .294) : rand(.027, .106);
    const curl = rand(-.106, .106);
    const size = Math.min(.00364, radius(branch, at)*.54);
    const cx = cos(side), cz = sin(side);
    const coords = [];
    for (const [reach, turn, lift, descent, taper] of LATERAL) {
      const d = arc * reach, sway = curl * turn;
      coords.push([p.x + d*cx + dx*sway, p.y + up*lift - fall*descent,
        p.z + d*cz + dz*sway, size*taper]);
    }
    const axis = tree.axis(branch, at, coords, size,{
      id: 701000+a.id, order: 4, leaves: 3, birth: Math.min(.809, a.birth+rand(.01, .133)),
      duration: .141, strength: rand(.71, .91),
    });
    axis.pendant = true;
    axis.flank = true;
  }

  // New shoots on the shoulder reach the light before they come down under
  // their own weight. An overlapping fringe follows these bowed branches.
  arms.sort((a, b)=>b.rank-a.rank);
  for (const {a} of arms.slice(0, 40)) {
    const rand = tree.rng(a.id+7061);
    const at = rand(2.39, 4.88), p = point(a, at);
    const d = a.points[Math.floor(at)+1].clone().sub(a.points[Math.floor(at)]);
    const side = rand()<.5 ? -1 : 1;
    const theta = atan2(d.z, d.x) + side*rand(.28, 1.105);
    const dx = cos(theta), dz = sin(theta);
    const lift = rand(.17, .496), reach = rand(.66, 1.24);
    const tilt = rand(-.24, .176), steer = rand(.03, .25)*side;
    const fall = rand(.71, 1.267);
    const r = Math.min(radius(a, at)*.305, .0061);
    const coords = [];
    for (const [f, descent, arch, taper] of ARC) {
      const y = p.y + f*tilt + lift*arch - descent*fall;
      const cross = steer * sin(PI*f) + rand(-.057, .031);
      coords.push([p.x + dx*reach*f + dz*cross, y, p.z + dz*reach*f - dx*cross, r*taper]);
    }
    const fan = tree.axis(a, at, coords, r, {
      id: 820000+a.id, order: 4, leaves: 7, birth: a.birth + rand(.171, .339),
      duration: .259, strength: rand(.821, .993),
    });
    fan.pendant = true;
    fan.flank = true;
  }
  // A single vigorous spray above open water also carries short, young
  // hanging branchlets between its much older pendants. Choose the most
  // exposed long leader by location rather than relying on a specimen ID.
  let leading = null, exposure = -Infinity;
  for (const {a, parent} of choice) {
    if (a.at !== 3 || a.points[0].y - a.points.at(-1).y < 2.45) continue;
    const p = parent.points[3];
    const east = p.x + .423*p.z;
    if (east > exposure) { exposure = east; leading = parent; }
  }
  if (leading) {
    const d = leading.points[3].clone().sub(leading.points[0]);
    const yaw = atan2(d.z, d.x);
    const rand = tree.rng(leading.id + 8184);
    for (let i = 0; i < 5; i++) {
      const at = [.239, .725, 1.143, 1.927, 2.451][i] + rand(-.078, .071);
      const base = point(leading, at);
      const bearing = yaw + [.336, -.678, 1.181, -.111, .743][i] + rand(-.184, .222);
      const steps = [5, 4, 6, 8, 5][i];
      const reach = rand(.244, .53);
      const fall = [1.092, .772, 1.646, 2.277, 1.23][i]*rand(.95, 1.039);
      const lift = rand(.118, .269);
      const turn = rand(-.109, .091);
      const r = Math.min(.0038, radius(leading, at)*.486);
      const c = cos(bearing), s = sin(bearing);
      const coords = [];
      for (let j = 1; j <= steps; j++) {
        const t = j/steps, wave = sin(PI*t);
        const u = reach*(1 - (1-t)**3.2);
        const sway = turn * wave + rand(-.032, .029);
        coords.push([base.x + u*c - sway*s,
          base.y + lift*wave*(1-t)*2 - fall*t,
          base.z + u*s + sway*c, r*mix(1, .147, t)]);
      }
      const shoot = tree.axis(leading, at, coords, r,{
        id: 870000 + leading.id*5 + i, order: 4, leaves: steps,
        birth: leading.birth + rand(.065, .19), duration: .153, strength: rand(.676, .875),
      });
      shoot.pendant = true;
      shoot.flank = true;
    }
  }
  spreadWillow(tree);
}

// Longer branches sit over the open bank, while the inner curtain stays
// clear beneath the crown. The temporary canopy uses these same headings.
export function spreadWillow(tree) {
  for (const a of tree.axes) {
    if (a.kind !== 'branch') continue;
    for (const p of a.points) {
      const amount = smooth((Math.abs(p.x) - 3.26) / 4.38);
      p.x += Math.sign(p.x)*1.156*amount;
    }
  }
}
