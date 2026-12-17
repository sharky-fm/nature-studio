import { clamp, hash, smooth, orientation } from './core.js';

// A neighbourhood of potential foliage, evaluated once before the age
// clock runs. Use second-order tips rather than individual leaves so the
// coarser previews see the same shade as a fully tessellated crown.
export function adaptCrown(tree, options) {
  if (options.grove || tree.inGrove) return;
  const { axes, meta } = tree;
  const light = clamp(options.light ?? 0, -1, 1);
  const crowd = clamp(options.competition ?? 0, -1, 1);
  const pressure = Math.abs(crowd), contrast = Math.abs(light);
  const span = meta.width * .5;
  const obstacles = options.obstacles ?? [];
  const { turn, warp, mirror, sway, spec, rise } = orientation(tree);
  const patches = axes.filter(a => a.kind === 'branch' && a.order === 2).map(a => ({ id: a.id, tip: a.points.at(-1).clone() }));
  const parents = new Set(axes.map(a => a.parentId));
  const resting = new Set();
  const dry = Math.max(0, .7 - tree.moisture);
  const susceptibility = meta.id === 'willow' ? .39 : meta.id === 'baobab' || meta.id === 'dragon' ? .09 : .23;
  const drought = dry * susceptibility;
  const site = clamp(pressure + contrast + dry);
  const scale = 1 / (.214 * span);
  const rigidity = meta.id === 'dragon' ? .61 : meta.id === 'banyan' ? .77 : 1;
  let exposure = 0, potential = 0;
  for (const axis of axes) {
    const { id, order, points, radii } = axis;
    if (resting.has(axis.parentId)) resting.add(id);
    if (axis.kind !== 'branch') continue;
    potential++;
    const tip = points.at(-1), start = points[0];
    const height = tip.y / meta.height, theta = turn + height * warp;
    const cs = Math.cos(theta) * mirror, sn = -Math.sin(theta) * mirror;
    const x = ((tip.x * cs + tip.z * sn) * spec + Math.sin(height * 3.7) * sway) / span;
    const z = (tip.z * cs - tip.x * sn) * mirror / span;
    // An adjacent, rounded crown shades one flank and leaves an opening
    // above its shoulder. Directional light can reinforce or oppose it.
    const flank = smooth((Math.sign(crowd) * x + .23 - .41 * z*z) / .91);
    const blocked = pressure * flank * (1 - .71 * smooth((height - .68) / .48));
    const sun = clamp(light * x * 1.45, -contrast, contrast);
    const shade = (contrast - sun) * .5;
    let depth = 0, gx = 0, gz = 0;
    for (const patch of patches) {
      if (patch.id === id) continue;
      const p = patch.tip;
      const dx = (tip.x - p.x) * scale, dz = (tip.z - p.z) * scale;
      const r2 = dx*dx + dz*dz;
      if (r2 > 6) continue;
      const dy = (p.y - tip.y) * scale;
      if (dy < -1.3) continue;
      // Local occupation tapers off in 3D. Overhead shade persists below
      // a patch even when the two branches are unlikely to touch.
      const weight = Math.exp(-.84 * r2);
      depth += weight * smooth((dy + .79) / 1.53);
      const contact = weight * Math.exp(-.61 * dy*dy);
      gx += contact * dx;
      gz += contact * dz;
    }
    // Only a potential bud near an obstacle responds to it. The separate
    // segment solver still handles solid contact along the intervening wood.
    let exclusion = 0, lift = 0;
    for (const rock of obstacles) {
      if (!(rock.radius > 0)) continue;
      const rx = x * span - rock.x, ry = tip.y * rise - rock.y, rz = z * span - rock.z;
      const distance = Math.hypot(rx, ry, rz);
      const influence = smooth(1 - (distance - rock.radius) / (.114 * span));
      if (!influence) continue;
      const force = 3 * influence / (distance || 1);
      gx += force * (cs * rx - sn * mirror * rz);
      gz += force * (sn * rx + cs * mirror * rz);
      lift = Math.max(lift, influence * clamp(ry / rock.radius));
      exclusion = Math.max(exclusion, influence);
    }
    const shelter = 1 - Math.exp(-.28 * depth);
    const available = (1 - .88 * exclusion) * (1 - .88 * blocked) * (1 - .66 * shade) * (1 - .49 * shelter);
    exposure += available;
    // Tolerances are fixed per bud. Increasing shade progressively leaves
    // more lateral buds dormant. Keep the scaffolds and prop-bearing arms.
    const limit = hash(id ^ hash(tree.seed + 971)) / 4294967296;
    const deficit = clamp(.81 * exclusion + .68 * blocked + .43 * shade + drought + .25 * shelter - .13);
    const terminal = !parents.has(id);
    const threshold = terminal ? .85 : order >= 3 && meta.id !== 'dragon' ? .31 : 0;
    if (order >= 3 && limit < threshold * deficit) resting.add(id);
    if (resting.has(id)) continue;

    const pendant = axis.pendant || (meta.id === 'willow' && order >= 4);
    const response = rigidity * (order === 1 ? .58 : order === 2 ? .88 : 1);
    const extension = response * (-.22 * exclusion + .19 * sun - .52 * blocked + .12 * pressure * (1 - flank)
      - drought * .66 + .033 - .12 * shelter);
    const seek = response * (.14 * light - crowd * (.11 + .22 * flank));
    const gap = response * (.085 + .073 * site) / (1 + Math.hypot(gx, gz));
    const tx = cs * seek + gap * gx, tz = sn * seek + gap * gz;
    const count = points.length - 1;
    axis.strength *= clamp(1 + .17 * sun - .43 * blocked - .14 * shelter - drought, .35, 1.2);
    axis.birth += deficit * response * Math.min(.085, (1 - axis.birth) * .21);
    for (let j = 0; j <= count; j++) {
      const u = j / count;
      radii[j] *= 1 + extension * (.32 + .19 * u);
      if (!j) continue;
      const p = points[j];
      const dx = p.x - start.x, dy = p.y - start.y, dz = p.z - start.z;
      const length = Math.hypot(dx, dy, dz);
      const reach = (pendant ? .05 : 1) * length * u;
      const vx = dx + tx * reach, vz = dz + tz * reach;
      const vy = dy + (.31 * lift + .12 * blocked) * reach * response;
      const gain = length * (1 + extension * (.49 + .51 * u) * (pendant ? .31 : 1))
        / (Math.hypot(vx, vy, vz) || 1);
      p.set(start.x + vx * gain, start.y + vy * gain, start.z + vz * gain);
    }
  }
  if (resting.size) tree.axes = axes.filter(a => !resting.has(a.id));
  // In a dragon tree the rosette remains at the apex when all buds
  // of a flowering fork rest. Do not leave a naked, live stem.
  if (meta.id === 'dragon' && resting.size) {
    const forks = new Set(tree.axes.map(a => a.parentId));
    for (const a of tree.axes)
      if (a.kind === 'branch' && !forks.has(a.id)) a.leaves = 1;
  }
  tree.crown = { potential, suppressed: resting.size, exposure: exposure / (potential || 1) };
}
