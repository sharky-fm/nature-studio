import { V, TAU, mix, point, radius, smooth } from './core.js';

// A garden maple beside the pool competes with its neighbours for light.
// Some grow as upright open vases. A steep bank can support a clump of
// leaning stems from a shared stool, with very little vertical leader.
const habits = {
  // height at crown, crown radius, lean, first fork, leaders, base radius
  0: [3.54, 3.72, .39, .73, 6, .228],
  2: [4.89, 3.16, .71, 1.26, 6, .201],
  4: [3.23, 3.38, 1.18, .43, 5, .211],
  6: [5.91, 3.61, .55, 1.43, 6, .238],
  7: [4.48, 3.55, 1.12, .425, 5, .241],
};
// Lighter open crowns flank the cherry meadow, low stools spread along
// the river, and two wind-pruned understorey forms grow below the pines.
const gardens = {
  sakura: {
    1: [5.24, 3.14, .38, 1.52, 5, .174],
    3: [4.62, 3.76, .93, .61, 5, .157],
    5: [6.11, 2.87, .24, 2.26, 4, .171],
  },
  willow: {
    1: [2.91, 2.97, .64, .33, 6, .168],
    4: [3.51, 2.56, .43, .59, 5, .178],
  },
  pine: {
    0: [3.32, 2.67, 1.24, .58, 5, .224],
    4: [2.64, 3.31, 1.51, .24, 5, .241],
  },
};
const { sin, cos } = Math;

export function groveMaple(tree, roots) {
  const { groveIndex } = tree;
  const habit = gardens[tree.biome]?.[groveIndex] ?? habits[groveIndex] ?? habits[0];
  const [height, reach, lean, split, heads, girth] = habit;
  const meadow = tree.biome === 'sakura', river = tree.biome === 'willow', wind = tree.biome === 'pine';
  const rng = tree.rng(8373);
  const azimuth = rng(0, TAU);
  const yaw = rng(0, TAU);
  const broad = wind || groveIndex === 0 || groveIndex === 4;
  const coppice = groveIndex === 7 || split < .41;
  const near = tree.compactWood && groveIndex >= 6;
  const vase = near && !coppice;
  const xAxis = new V(cos(yaw), 0, sin(yaw));
  const zAxis = new V(-sin(yaw), 0, cos(yaw));
  const stem = [];
  const count = 12;
  const forkIndex = 4;
  for (let i = 0; i <= count; i++) {
    const u = (i - forkIndex) / (count - forkIndex);
    const t = Math.max(0, u);
    const d = i < forkIndex ? split * i / forkIndex : mix(split, height * .932, t);
    const curve = d / height;
    const sway = lean * (curve * 1.09 + sin(curve * 7) * .102);
    const drift = .197 * sin(curve * 9.8) * Math.sqrt(curve);
    const p = xAxis.clone().multiplyScalar(sway).addScaledVector(zAxis, drift);
    if (i > 2) p.addScaledVector(zAxis, rng(-.057, .057) * (near && i < 5 ? .32 : 1));
    if (near) {
      const open = smooth(d / (vase ? .97 : 1.35));
      p.addScaledVector(xAxis, (.195 * sin(d * 3.2) - .106 * sin(d * 5.1)) * open);
      p.addScaledVector(zAxis, (.128 * cos(d * 2.66) + .071 * sin(d * 5.3)) * open);
    }
    const r = i === 0 ? 1.28 : i <= forkIndex ? mix(1.02, .72, i / forkIndex) :
      mix(coppice ? .42 : .663, .077, t);
    const shoulder = near ? 1 + .098 * cos(2.43 * i + yaw) + (i < 2 ? .173 : 0) : 1;
    stem.push([p.x, i ? d : -.13, p.z, r * girth * shoulder]);
  }
  const trunk = tree.axis(null, 0, stem, 0, { duration: .243 });
  const axes = [[trunk, yaw, broad ? .83 : .95]];
  tree.groveCrown = height;
  tree.groveDrop = meadow ? .049 : river ? .118 : wind ? .104 : broad ? .119 : .067;

  // The long growth units curve toward open light, with a wandering plane
  // of bifurcation. The lower stool and higher leaders stay continuous.
  function shoot(parent, at, target, heading, size, fall, vigor, steps) {
    const id = tree.next;
    const rand = tree.rng(12000 + id);
    const p = point(parent, at);
    const bend = new V(-sin(heading), 0, cos(heading));
    const out = new V(cos(heading), 0, sin(heading));
    const arc = rand(-.34, .39);
    const path = [];
    const distance = target.distanceTo(p);
    const width = Math.min(1, distance * .55);
    const jostle = rand(-.167, .191) * width;
    const lift = Math.min(distance * .21, .47);
    const end = rand(.009, .018);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, wave = sin(Math.PI * t);
      const tip = new V().lerpVectors(p, target, t);
      tip.addScaledVector(bend, arc * width * wave + jostle * sin(t * TAU) + rand(-.113,.113) * wave);
      tip.addScaledVector(out, -.18 * width * wave + rand(-.052, .059) * wave);
      tip.y += lift * wave * (fall + rand(-.29, .27));
      if (near) {
        const outward = wave * width * (steps > 6 ? (vase ? .88 : .66) : .43);
        // The older heads turn away from one another before regaining
        // height. A short elbow interrupts the long curve to each tip.
        const elbow = sin(t * 9.87 + id * 1.83);
        tip.addScaledVector(bend, outward * (.268 * elbow + .12 * sin(17 * t - id)));
        tip.addScaledVector(out, outward * (.313 - .237 * cos(t * 8.81 + id)));
        tip.y -= outward * (.284 + .158 * elbow - .056 * sin(14 * t + id));
      }
      const r = mix(size, end, t) * (1 + .067 * sin(14*t + id));
      path.push([tip.x, tip.y, tip.z, r]);
    }
    if (near && steps === 6) {
      // Keep a lateral's successive buds separated even where a short
      // increment reverses the direction of the preceding year's growth.
      for (let j = 1; j + 1 < path.length; j++) {
        const a = path[j - 1], b = path[j], c = path[j + 1];
        const shorter = Math.min(Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]),
          Math.hypot(b[0]-c[0], b[1]-c[1], b[2]-c[2]));
        const strength = .31 * (1 - smooth(shorter / .18));
        for (let k = 0; k < 3; k++) b[k] = mix(b[k], .5 * (a[k] + c[k]), strength);
      }
    }
    const axis = tree.axis(parent, at, path, size, {
      order: 1, birth: .045 + .108 * at / parent.points.length, duration: .273,
    });
    axes.push([axis, heading, vigor]);
    return axis;
  }

  for (let k = 0; k < heads; k++) {
    const a = azimuth + TAU * k / heads + rng(-.238, .241);
    const d = reach * rng(.522, .837);
    const at = forkIndex + (coppice ? rng(-1.38, 1.04) : rng(-.86, 2.63));
    const y = height * rng(broad ? .48 : .62, .887);
    const target = new V(d * cos(a), y, d * sin(a)).addScaledVector(xAxis, lean * y / height);
    if (wind) target.addScaledVector(xAxis, .32 + .21 * cos(a - yaw));
    if (meadow) target.y += .41 * (1 + cos(a - yaw));
    if (river) target.y -= d * .11;
    const r = girth * rng(.29, .493) * (meadow ? .76 : 1);
    const arm = shoot(trunk, at, target, a, r, broad ? .84 : rng(-.17,.36), rng(.89,1.16), 8);
    for (let j = 0; j < 2; j++) {
      const ix = j === 0 ? rng(2.31,3.82) : rng(4.67,6.31);
      const q = point(arm, ix);
      const dir = a + (j ? 1 : -1) * rng(.52, 1.33);
      const length = rng(.61,1.34);
      const end = q.clone().add(new V(length * cos(dir), 0, length * sin(dir)));
      const drop = Math.hypot(end.x, end.z) * (meadow ? .038 : river ? .264 : broad ? .276 : .136);
      end.y = mix(q.y, height * rng(.58,.973) - drop, .803);
      const thickness = radius(arm, ix) * rng(.552,.829);
      shoot(arm, ix, end, dir, thickness, rng(.27,1.23), rng(.7,1.03), 6);
    }
  }
  roots(tree, trunk, 1.71, girth * .87, 1.51, 8);
  if (near) {
    for (const axis of tree.axes) {
      axis.groveWood = vase && axis.points.length > 7 ? 2 : 1;
      if (axis.kind !== 'root') continue;
      const weight = .67 + .29 * sin(2.79 * axis.id);
      for (let i = 1; i < 5; i++) {
        const heel = (1 - smooth((i - 1.2) / 3.3)) * weight;
        axis.points[i].y += heel * (vase ? .221 : i === 1 ? .081 : .116);
        axis.radii[i] *= 1 + (vase ? .49 : .24) * heel;
      }
    }
  }
  return axes;
}

// Pines beyond the maple pond compete for light. Long, narrow boles
// support broken whorls of flattened branchlets. Build the taller stature
// into the actual skeleton so the sprays themselves are not stretched.
export function forestPine(tree, leader, limb) {
  const high = tree.groveIndex === 1;
  const h = high ? 21.79 : 17.139;
  const trunk = leader(tree, [
    [-.42,.773],[.256,.574],[1.06,.476],[.144*h,.429],
    [.243*h,.391],[.332*h,.37],[.42*h,.335],[.493*h,.307],
    [.56*h,.281],[.63*h,.23],[.691*h,.209],[.757*h,.177],
    [.821*h,.153],[.879*h,.126],[.925*h,.098],[.974*h,.064],[h,.029],
  ], high ? .69 : 1.01);
  const rnd = tree.rng(789);
  let angle = rnd(0, TAU), id = 2;
  const gap = high ? 4 : 2;
  for (let j = 0; j < 8; j++) {
    const t = j / 7, shoots = j === gap ? 2 : 3;
    const level = 4.3 + 1.562 * j + rnd(-.15,.15);
    angle += rnd(.46,1.84);
    for (let k = 0; k < shoots; k++) {
      const at = level + rnd(-.33,.36);
      const a = angle + k * TAU / 3 + rnd(-.36,.24);
      const f = (high ? 1 : 1.085) * rnd(.743,1.13) * (1 - .654*t*t);
      const len = f * rnd(3.93,5.077);
      const up = (t - .62) * rnd(.71,1.65) + rnd(-.54,.075);
      const stem = limb(tree,trunk,at,a,len,up,radius(trunk,at)*rnd(.39,.62),{
        id:id++, steps:5, arch:rnd(-.544,.047)*f, birth:.07 + .11*t, duration:.295, twist:.527,
      });
      for (let n = 0; n < 5; n++) {
        const at = n === 4 ? 5 : 1.114 + rnd(-.28,.32) + n*.877;
        const direction = a + (n === 4 ? rnd(-.26,.22) : (n % 2 ? 1 : -1)*rnd(.57,1.28));
        const r = radius(stem,at) * (n === 4 ? 1 : .47);
        limb(tree,stem,at,direction,f*rnd(.806,1.539),rnd(-.318,.42)+.146*t,r,{
          id:1000+id*10+n, order:2, steps:2, arch:rnd(-.211,.086)*f,
          birth:.14 + t*.105, duration:.256, leaves:1, taper:.315,
        });
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = angle + i*2.4, at = i === 3 ? 16 : 15+rnd(.12,.92);
    limb(tree,trunk,at,a,rnd(.41,.835),rnd(.19,.51),radius(trunk,at)*.52,{
      id:1900+i,order:2,steps:2,birth:.308,duration:.257,leaves:1,
    });
  }
  pineKnees(tree, tree.rng(5117), angle);
}

// Let the distant pines share a wind direction while retaining the uneven
// path of the individual leader and the natural gaps in its lower whorls.
export function grovePine(tree) {
  const rand = tree.rng(5117), spin = rand(0, TAU), side = rand(-.67,.74);
  const coast = tree.biome === 'pine', bank = tree.biome === 'willow';
  const meadow = tree.biome === 'sakura', index = (tree.groveIndex ?? 1) >>> 0;
  const tall = coast ? ([1, .73, .97, 1.124, 1, .817][index] ?? 1) :
    bank ? .786 : meadow ? (index ? 1.04 : 1.2) : index === 1 ? 1.32 : 1.04;
  const spread = coast ? (index === 1 ? 1.04 : .862) :
    bank ? .762 : meadow ? .749 : index === 1 ? .811 : .966;
  const lean = coast ? rand(1.44, 3.65) : rand(-1.52, 1.27);
  function warp(p) {
    const t = Math.max(0, p.y / 11.7);
    const bend = Math.sin(t * 4.1 + spin) - Math.sin(spin);
    const rise = smooth(t);
    const angle = side * rise;
    const c = cos(angle), s = sin(angle);
    const x = p.x * c - p.z * s, z = p.x * s + p.z * c;
    let y = p.y * tall + sin(p.x * .87 + spin) * .31 * rise;
    let across = x * spread + lean * t + side * bend;
    if (coast) {
      // After wind damage, the old leader bends and younger wood turns
      // upright again. The upwind half of each whorl stays much shorter.
      const bend = smooth((t - .09) / .29) - .58 * smooth((t - .42) / .31);
      across += bend * (.41 + index * .185) + .86 * smooth(-x * .35) * rise;
      y += (.264 * sin(13 * t + spin) - .137 * Math.abs(z)) * rise;
    }
    p.set(across, y, spread * z + .37 * rise);
  }
  for (const b of tree.axes) for (const p of b.points) warp(p);
  if (tree.lod !== 2) return;

  pineKnees(tree, rand, spin);
}

function pineKnees(tree, rand, spin) {
  // A slender forest pine still has to carry a broad wind-loaded crown.
  // A few coarse knees are visible above the duff. Each continues the
  // sweep of the enlarged bole into a different patch of forest floor.
  const trunk = tree.axes[0];
  trunk.pineBase = true;
  const center = point(trunk, 1.06);
  for (let i = 0; i < 7; i++) {
    const angle = spin + (i + rand(-.24, .24)) * TAU / 7;
    const reach = rand(1.12, 1.88), side = rand(-.39,.38);
    const width = rand(.234,.371);
    const path = [];
    for (let j = 1; j <= 4; j++) {
      const t = j / 4, turn = angle + side * t;
      const d = reach * t;
      const rise = center.y * (1 - t) - t * t * .21;
      path.push([center.x + d * cos(turn), rise,
        center.z + d * sin(turn), width * (1.076 - t)]);
    }
    tree.axis(trunk, 1.06, path, width, { id: 510 + i, order: 0, kind: 'root', duration: .41 });
  }
}


// A leaning young willow and an old, wide individual share the riverbank
// with the original mature habit. Carry the hanging twigs from their
// insertion rather than leaning the pendants along with their parent stem.
export function riverWillow(tree) {
  const young = tree.groveIndex === 3;
  const near = tree.groveIndex === 0;
  if (!young && !near && tree.groveIndex !== 5) return;
  const span = young ? .674 : near ? .917 : .963;
  const height = young ? .792 : near ? 1 : .857;
  const thickness = young ? .617 : near ? .876 : .986;
  const bank = young ? 2.38 : near ? .466 : -.917;
  for (const axis of tree.axes) {
    const curtain = axis.order > 2;
    const y = axis.points[0].y;
    for (let j = 0; j < axis.points.length; j++) {
      const p = axis.points[j], t = Math.max(0, (curtain ? y : p.y) / 12.7);
      const reach = bank * (1.18 * smooth(t * 1.36) + .13 * sin(5.71 * t));
      const upright = Math.max(0, p.y / 12.7);
      const wind = curtain ? .082 * (p.y - y) : 0;
      p.set(span * p.x + reach + wind, height * p.y,
        span * p.z + .43 * sin(t * 5) + .31 * upright);
      axis.radii[j] *= thickness;
    }
    if (young || axis.kind !== 'branch') continue;
    if (axis.order === 3) {
      // Small arch at the top of the curtain fills the shoulder before it droops.
      axis.leaves = axis.stride = 3;
      for (let j = 0; j < axis.radii.length; j++) axis.radii[j] *= .81 - .064 * j;
    }
    if (axis.order !== 4) continue;
    const start = axis.points[0], end = axis.points[4];
    const dx = end.x - start.x, dz = end.z - start.z;
    const rand = tree.rng(axis.id + 387);
    const curve = rand(-.135, .119);
    axis.riverFan = true;
    axis.stride = 2;
    axis.radii[0] *= .656;
    for (let j = 1; j <= 4; j++) {
      const t = j / 4, p = axis.points[j];
      const s = 1 - (1 - t) ** 3.3;
      const w = sin(Math.PI * t) * (1 - t) * curve;
      p.x = start.x + dx * s + w;
      p.z = start.z + dz * s + .47 * w;
      axis.radii[j] *= .656 - .244 * t;
    }
  }
}
