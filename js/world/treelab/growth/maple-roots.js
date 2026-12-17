import { mix, point, radius, smooth } from './core.js';

const { sin, cos } = Math;

// The tree leans down the bank. Its oldest root carries more of the load
// on that side, rising between shorter, partly buried buttresses.
// Build the reference shape before the age and stone solvers take over.
export function laceleafFoot(tree, trunk) {
  if (tree.lod === 2 || tree.biome) return;
  const mains = new Map(), tails = [];
  let oldest = null, best = -Infinity;
  for (const axis of tree.axes) {
    if (axis.kind !== 'root') continue;
    if (axis.parentId !== trunk.id) {
      tails.push(axis);
      continue;
    }
    const p = axis.points[3];
    const rank = (-.827 * p.x + .562 * p.z) / Math.max(.01, Math.hypot(p.x, p.z));
    if (rank > best) {
      best = rank;
      oldest = axis;
    }
    mains.set(axis.id, axis);
  }

  for (const root of mains.values()) {
    const brace = root === oldest;
    root.bearing = true;
    if (brace) root.rootKnee = true;
    const random = tree.rng(2671 + root.id);
    const line = root.points, radii = root.radii;
    const side = Math.atan2(line[2].z - line[0].z, line[2].x - line[0].x);
    const crossX = -sin(side), crossZ = cos(side);
    const reach = line[3].distanceTo(line[2]);
    const twist = random(-.39, .41), echo = random(-.31, .28);
    const load = brace ? 1 : .17 + .56 * random();
    root.at = brace ? 2.157 : 1.179 + .84 * load + random(-.15, .136);
    const start = point(trunk, root.at);
    line[0].copy(start);
    const phase = random(-3, 3);
    for (let i = 0; i < line.length; i++) {
      const p = line[i], t = i / (line.length - 1);
      const spread = smooth(i * .36);
      const shoulder = 1 - smooth((i - 1) / 3.41);
      const knee = brace ? .036 * (sin(1.89 * i - .83) * (1 - smooth((i - 3.52) / 2.37)) + sin(.83)) : 0;
      const warp = reach * spread * (twist * sin(6.21 * t) + echo * sin(14.02 * t + phase)) + knee;
      p.x += warp * crossX;
      p.z += warp * crossZ;
      radii[i] *= (.786 + load * .354) * (1 + .089 * sin(i * 1.901 + phase)) * (1 - .234 * smooth(t * 2));
      if (!i) continue;
      const ledge = .021 * sin(i * 1.68 + phase) * (1 - smooth((i - 4.6) / 3.36));
      const y = start.y * Math.exp(-i * (1.46 - load * .753))
        + shoulder * radii[0] * (load - .242) * .576
        - .012 - .057 * t + ledge - .024 * smooth((i - 6.7) / 2);
      p.y = mix(p.y, y, .893);
    }
  }

  for (const arm of tails) {
    const source = mains.get(arm.parentId);
    const rand = tree.rng(6311 + arm.id);
    const high = arm.at < 3;
    const at = (high ? 1.86 : 3.76) + rand(-.33, .61);
    const p = arm.points, r = arm.radii, anchor = point(source, at);
    const base = radius(source, at) * rand(.315, .492);
    const i0 = Math.floor(at);

    // New roots run along the underside of their parent before opening
    // outward. Keep the terminal pointing away from the trunk.
    const tangent = source.points[i0 + 1].clone().sub(source.points[i0]).normalize();
    const heading = Math.atan2(.67 * tangent.z + anchor.z, .67 * tangent.x + anchor.x);
    const side = heading + (high ? 1 : -1) * rand(.406, .723);
    const dx = cos(side), dz = sin(side);
    const span = rand(.344, .619), phase = rand(-1.8, 1.8);
    const lift = rand(-.022, .009);
    arm.feeder = true;
    arm.at = at;
    p[0].copy(anchor);
    r[0] = base;
    for (let i = 1; i < p.length; i++) {
      const t = i / (p.length - 1);
      const wave = sin(Math.PI * t), step = span * t;
      const drift = span * (.058 * sin(t * 6.18 + phase) + .016 * sin(13 * t)) * wave;
      const depth = mix(anchor.y, -.016 + lift, smooth(t * 2.02)) - .046 * smooth((t - .59) / .35);
      p[i].set(anchor.x + step * dx + drift * dz, depth + .006 * wave * sin(8 * t + phase),
        anchor.z + step * dz - drift * dx);
      r[i] = base * (.041 + .941 * (1 - t) ** 1.18) * (1 + .072 * wave * sin(9 * t));
    }
    if (rand() < .362) continue;

    // Finer forks spread through shallow duff and turn into the earth.
    const pos = rand(.876, 1.762), a = point(arm, pos), theta = side - rand(.46, .89);
    const len = rand(.166, .312), size = radius(arm, pos) * .422, path = [];
    for (let i = 1; i <= 4; i++) {
      const u = i / 4, t = theta + .239 * sin(5 * u + phase);
      path.push([a.x + cos(t) * len * u, mix(a.y, -.038, u * u) - .008 * sin(6 * u),
        a.z + sin(t) * len * u, size * (1.05 - u)]);
    }
    const fork = tree.axis(arm, pos, path, size, {
      kind: 'root', order: 0, id: 34000 + arm.id, birth: .265, duration: .32,
    });
    fork.feeder = true;
  }
}
