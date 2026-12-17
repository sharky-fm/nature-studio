import { V, TAU, mix, smooth, point } from './core.js';

// Socotra dragon tree. A flush ends at a tight joint. After flowering,
// one or several axillary shoots replace the former terminal rosette.
export const DRAGON = {
  id: 'dragon', name: 'Dragon’s blood tree', latin: 'Dracaena cinnabari',
  origin: 'Socotra, Yemen', height: 8.5, width: 12.6, years: 420, defaultSeason: 'summer',
};

const { sin, cos, PI } = Math;
const polar = (angle, length, y) => new V(cos(angle) * length, y, sin(angle) * length);
const ring = (p, r) => [p.x, p.y, p.z, r];
const UP = new V(0, 1, 0);

// The knoll has weathered out between these large roots. Each shoulder
// divides into irregular fingers that return to the rock at different depths.
function shoulders(tree, trunk) {
  const { lod } = tree;
  if (lod === 2) return;
  const rnd = tree.rng(731);
  const spin = rnd(0, TAU);
  const count = 13;
  for (let k = 0; k < count; k++) {
    const id = 510 + k, random = tree.rng(id);
    const at = random(2.62, 3.63);
    const a = spin + (k + random(-.14, .14)) * TAU / count;
    const bend = random(-.28, .29), phase = random(0, TAU);
    const reach = random(2.71, 4.05);
    const r = random(.159, .237);
    const start = point(trunk, at);
    const root = [];
    for (let i = 1; i <= 15; i++) {
      const t = i / 15;
      const angle = a + bend * t + .046 * sin(phase + 9.3 * t) + random(-.012, .012);
      const arch = start.y * (1 - smooth(t * 2.57)) * (1 - t * .61);
      const h = arch + r * (.245 + .31 * sin(t * 11 + phase) + random(-.135, .135)) - .224 * smooth((t - .795) * 5);
      const p = polar(angle, reach * t, h);
      // Start each root at the leaning trunk's centre. The first ring
      // cannot fold back into a branch on the uphill side of the knoll.
      const align = 1 - smooth(t * 2.09);
      p.x += start.x * align;
      p.z += start.z * align;
      const grain = .99 + .068 * cos(t * 13 + phase) + random(-.063, .069);
      const rad = r * (1 - .39 * t - .505 * t ** 4) * grain;
      root.push(ring(p, rad));
    }
    const main = tree.axis(trunk, at, root, r * .92, { kind: 'root', order: 0, duration: .31, id });
    for (let j = 0; j < (lod ? 2 : 4); j++) {
      const ix = [4.25, 8, 6, 11][j] + random(-.51, .56);
      const p = point(main, ix);
      const dir = (j < 2 ? 1 : -1) * random(.23, .48);
      const len = random(.96, 1.51) * (j === 1 ? 1.14 : 1);
      const d = main.radii[Math.floor(ix)] * random(.48, .807);
      const path = [];
      for (let i = 1; i <= 6; i++) {
        const f = i / 6;
        const target = polar(a + dir * (1.31 - f * .58) + .076 * sin(i + phase), len * f, 0).add(p);
        target.y = mix(p.y, d * (.22 + .35 * sin(i * 1.2 + a)), smooth(f * 2)) - .122 * smooth((f - .64) * 3);
        path.push(ring(target, d * (1 - .85 * f * f) * random(.856, 1.122)));
      }
      tree.axis(main, ix, path, d, { kind: 'root', order: 0, duration: .35, id: 600 + k * 4 + j });
    }
    // Short, densely forked roots bind the core where soil has eroded
    // between two larger buttresses. Their lower half remains embedded.
    if (lod) continue;
    const minor = tree.rng(id + 210);
    const base = minor(1.83, 2.93);
    const center = point(trunk, base);
    const angle = a + TAU / count * minor(.36, .69);
    const length = minor(1.71, 2.74), rad = r * minor(.497, .769);
    const phi = minor(0, TAU), side = minor(-.201, .218);
    const shape = [];
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const dir = angle + side * t + .042 * sin(phi + t * 13);
      const y = center.y * (1 - smooth(t * 1.67)) * (1 - .48 * t);
      const tip = polar(dir, length * t, y + rad * (.21 + .27 * sin(14.1 * t + a)) - .14 * smooth((t - .72) / .28));
      const pin = 1 - smooth(t * 3.1);
      tip.x += center.x * pin;
      tip.z += center.z * pin;
      shape.push(ring(tip, rad * (1 - .89 * t ** 2) * minor(.91, 1.09)));
    }
    tree.axis(trunk, base, shape, rad * .876, { kind: 'root', order: 0, duration: .41, id: id + 210 });
  }
}

function pillar(tree) {
  const rnd = tree.rng(0x174e);
  const lean = rnd(-.34, .29), fore = rnd(-.32, .21);
  const size = rnd(.92, 1.085), tall = rnd(.91, 1.07);
  const path = [
    [0, -.331, 0, .506], [.004, .19, -.037, .542],
    [.037, .58, -.044, .529], [.066, .977, -.049, .496],
    [.043, 1.32, -.025, .464], [-.009, 1.73, .027, .428],
    [-.053, 2.03, .062, .407], [-.098, 2.46, .119, .448],
    [-.026, 2.88, .078, .508], [-.019, 3.18, .042, .57],
    [-.003, 3.49, .017, .457],
  ].map(([x, y, z, r]) => [x + lean * y / 3.5, y * tall, z + fore * y / 3.5, r * size]);
  const axis = tree.axis(null, 0, path, 0, { duration: .13 });
  shoulders(tree, axis);
  return axis;
}

// A tightly packed vault of exposed growing points. Equal-area spacing in
// plan becomes more crowded towards the rim where the dome turns down.
function receivers(tree, trunk) {
  const rnd = tree.rng(817);
  const crown = trunk.points.at(-1);
  const count = Math.round(rnd(513, 573));
  const outer = 7, groups = Array.from({ length: outer + 1 }, () => []);
  const phase = rnd(0, TAU), spin = rnd(0, TAU), size = rnd(.939, 1.07);
  const width = rnd(5.93, 6.22) * size, depth = rnd(5.68, 6.11) * size;
  const lift = rnd(4.45, 5.02);
  const lean = rnd(-.32, .25);
  for (let i = 0; i < count; i++) {
    const t = (i + .5) / count;
    const angle = i * 2.39996322972865 + spin;
    const u = Math.sqrt(1.31 * t - .31 * t * t);
    const a = u * cos(angle), b = u * sin(angle);
    const irregular = 1 + .037 * sin(angle * 3 + phase) + .022 * sin(angle * 5 - phase);
    const x = a * width * irregular + rnd(-.113, .113);
    const z = b * depth * irregular + rnd(-.113, .113);
    // Neighbouring heads share broad undulations. The exposed rim
    // scallops around the ends of the largest fans.
    const rim = t * t * (.18 * cos(7 * angle + phase) + .12 * sin(11 * angle - spin));
    const rise = lift - 1.38 * t - 1.32 * t ** 4 + rim;
    const ripple = a * lean + .15 * sin(x * .91 - z * .57 + phase) + .075 * cos(1.57 * z + phase);
    const group = t < .103 ? outer : Math.floor((angle - spin + TAU + .017 * sin(u * 9)) * outer / TAU) % outer;
    groups[group].push(new V(x, rise + ripple + rnd(-.122, .122), z).add(crown));
  }
  return groups;
}

function centerOf(group) {
  const p = new V();
  for (const tip of group) p.add(tip);
  return p.multiplyScalar(1 / group.length);
}

// Split a fan along its longest dimension. Following the two daughter
// centres from the previous joint keeps neighbouring sprays separate.
function divide(group, p, rnd) {
  let xx = 0, zz = 0, xz = 0;
  for (const tip of group) {
    const x = tip.x - p.x, z = tip.z - p.z;
    xx += x * x; zz += z * z; xz += x * z;
  }
  const a = .5 * Math.atan2(2 * xz, xx - zz) + rnd(-.39, .39);
  const x = cos(a), z = sin(a);
  group.sort((a, b) => x * (a.x - b.x) + z * (a.z - b.z));
  const at = Math.round(group.length * rnd(.414, .587));
  return [group.slice(0, at), group.slice(at)];
}

function distal(tree, parent, at, group, id, depth, birth) {
  const rnd = tree.rng(id ^ 0x289a);
  const start = point(parent, at);
  const n = group.length;
  // Group rosettes only for distant trees. Interactive previews keep all flowering forks.
  const last = n <= (tree.lod === 2 ? 8 : 1);
  const target = centerOf(group);
  const arm = target.clone().sub(start);
  const spread = new V(-arm.z, 0, arm.x).normalize();
  const h = Math.hypot(arm.x, arm.z);
  const extension = .69 * Math.sqrt(n);
  const low = smooth((h - 1.02) / 3.6);
  const end = target.clone();
  if (!last) {
    // Long nearly horizontal first arms bend upward at their periphery.
    const weight = 1 / (1 + Math.log2(n) * .62);
    const reach = weight * rnd(.89, 1.25);
    end.lerpVectors(start, target, reach);
    end.y -= Math.min(.196, arm.y * .18) * low;
    end.addScaledVector(spread, rnd(-.165, .165) * Math.min(1, extension));
    end.y += rnd(-.048, .067);
    // Even on the lower rim, leave headroom under every tip for its
    // daughter joints and the short straight neck below the leaf bases.
    let lowest = Infinity;
    for (const tip of group) if (tip.y < lowest) lowest = tip.y;
    const limit = lowest - .209 - .122 * Math.log2(n);
    end.y = Math.min(limit, Math.max(start.y + .124, end.y));
  }
  const distance = start.distanceTo(end);
  const radius = Math.pow(n, .439) * rnd(.035, .043);
  const endRadius = last ? rnd(.0355, .047) : radius * rnd(.79, .89);
  const tilt = new V().subVectors(end, start).normalize();
  const deviation = Math.min(.177, distance * (last ? .093 : .158));
  const drift = rnd(-deviation, deviation), bow = rnd(-.61, .46) * deviation;
  const lead = tilt.clone().lerp(UP, last ? .52 : .16).normalize();
  const endLength = Math.min(distance * .393, rnd(.103, .136));
  const shoulder = last ? end.clone().addScaledVector(lead, -endLength) : end;
  const shape = [];
  const steps = depth < 3 ? 7 : 5;
  const phase = rnd(0, TAU);
  const sections = Math.min(depth < 3 ? 3 : 2, Math.max(1, Math.round((distance + .063 * cos(phase)) / .391)));
  const crooked = rnd(-.317, .317) * deviation;
  const elbow = Math.min(distance * .052, .115) * cos(phase * 1.74);
  const sag = Math.min(distance * .084, .161) * low;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const q = i / (last ? steps - 1 : steps);
    const p = i === steps ? end : new V().lerpVectors(start, shoulder, q);
    if (q < 1) {
      p.addScaledVector(spread, sin(q * PI) * drift + sin(2 * q * PI) * crooked);
      p.y += sin(q * PI) * (bow - sag) + elbow * sin(q * TAU);
    }
    // A branch can carry more than one flowering interval between forks.
    // Constrictions break the silhouette between plump growth segments.
    const swell = t * sections + .057 * sin(t * TAU) * cos(phase);
    const single = .254 + .103 * sin(phase);
    const belly = sections === 1 ? 1 + single * sin(t * PI) ** 2 :
      .969 + .082 * sin(t * PI) ** 2 + (.278 + .069 * sin(phase)) * sin(swell * PI) ** 2;
    const joint = .978 + .043 * cos(phase + t * TAU);
    const base = mix(radius, endRadius, t);
    const underLeaf = last && i === steps - 1 ? 1 + single * sin(t * PI) ** 2 : belly;
    shape.push(ring(p, i === steps ? endRadius : base * underLeaf * joint));
  }
  const duration = (last ? .123 : (depth < 3 ? .106 : .087)) * rnd(.75, 1.09);
  const branch = tree.axis(parent, at, shape, radius * .90, {
    id, order: depth < 2 ? 1 : depth < 4 ? 2 : depth < 6 ? 3 : 4,
    birth, duration: Math.min(.995 - birth, duration), leaves: last ? 1 : 0, strength: 1.11,
  });
  if (last) return;
  const divisions = divide(group, target, rnd);
  const first = id < 10 ? 8192 + (id - 2) * 2048 + 2 : id + (id % 2048);
  let offset = depth < 3 ? .002 : .001;
  for (let index = 0; index < 2; index++) {
    const child = divisions[index];
    const next = birth + branch.duration + rnd(0, .014);
    const latest = .941 - .055 * Math.log2(child.length);
    distal(tree, branch, steps, child, first + index, depth + 1, Math.min(next, latest) + offset);
    offset = 0;
  }
}

function closeForks(tree) {
  const branches = new Map();
  for (const branch of tree.axes) {
    if (branch.kind !== 'branch') continue;
    branches.set(branch.id, branch);
    const parent = branches.get(branch.parentId);
    if (!parent) continue;
    // Sink the bases inside the supporting wood, preserving each leader's
    // distal curve and the exact positions of the mature rosettes.
    const n = parent.points.length - 1, p = branch.points;
    const reach = parent.points[n].distanceTo(parent.points[n - 1]);
    const tuck = Math.min(.697, .85 * parent.radii[n] / reach);
    branch.at = n - tuck;
    const join = point(parent, branch.at);
    const offset = join.clone().sub(p[0]);
    p[0].copy(join);
    p[1].addScaledVector(offset, .34);
    branch.radii[0] *= .767;
  }
}

export function dragon(tree) {
  resinWound(tree);
  const trunk = pillar(tree);
  const groups = receivers(tree, trunk);
  const rnd = tree.rng(638);
  for (let i = 0; i < groups.length; i++) {
    const at = i === groups.length - 1 ? 10 : rnd(8.04, 9.87);
    distal(tree, trunk, at, groups[i], i + 2, 0, .134 + rnd(0, .023));
  }
  closeForks(tree);
}

// An old bark injury on the seaward face. Raised margins wrap the darker
// interior. Bark and sap use the same continuous mask on the actual surface.
function resinWound(tree) {
  const life = smooth((tree.age - .24) / .27);
  const phase = tree.rng(1267)(0, TAU);
  if (tree.lod || !life) return;
  tree.wound = (angle, row, data) => {
    const h = row - 5.12, u = angle - .414;
    const x = u / .229 - h * .264 + .057 * sin(h * 13 + phase);
    const y = h / .441;
    const a = Math.atan2(y, x);
    const edge = 1 + .071 * cos(a * 3 - phase) + .043 * sin(a * 5 + phase) + .051 * sin(a * 7);
    const d = Math.hypot(x, y) / edge;
    const rim = Math.exp(-((d - 1.034) ** 2) * 29);
    const cut = 1 - smooth((d - .63) / .44);
    const floor = .094 + .012 * sin(x * 8 + y * 9 + phase) + .009 * cos(14 * x - 8 * y);
    data.depth = (.053 * rim - floor * cut) * life;
    data.wood = cut * life;
    data.shade = life * (.188 * cut + .123 * rim);
  };
}

export function resinStudy(geometry) {
  const { position, normal, branchId, barkData } = geometry.attributes;
  const p = new V(), n = new V(), sample = new V();
  let weight = 0, size = 0;
  for (let i = 0; i < position.count && branchId.getX(i) === 1; i++) {
    const v = barkData.getZ(i);
    if (v < .45) continue;
    const w = v * v;
    p.addScaledVector(sample.fromBufferAttribute(position, i), w);
    n.addScaledVector(sample.fromBufferAttribute(normal, i), w);
    weight += w;
    size = Math.max(size, barkData.getX(i) * .493);
  }
  if (weight > 0) return { position: p.multiplyScalar(1 / weight), normal: n.normalize(), size };
}
