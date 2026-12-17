import { V, mix, point, radius, smooth } from './core.js';
import { roots, limb } from './habits.js';
import { framework } from './cherryArms.js';

export const SAKURA = {
  id: 'sakura', name: 'Weeping cherry', latin: 'Prunus itosakura ‘Pendula’',
  origin: 'Fukushima, Japan', height: 13.5, width: 25, years: 1000, defaultSeason: 'spring',
};

const { sin, cos, PI } = Math;
const emerging = (parent, at) =>
  parent.birth + parent.duration * Math.pow(at / (parent.points.length - 1), 1 / 0.76);

// An old cherry develops separate umbrellas along the outgoing leaders.
// Each one starts with a rising lateral, fans out, then bows under the
// load of two finer flowering shoots. A few short spurs rise into the light.
function cascades(tree, scaffold) {
  const { lod } = tree;
  const arms = [];
  for (let k = 0; k < scaffold.length; k++) {
    const { axis, heading, power, start } = scaffold[k];
    const rnd = tree.rng(71550 + k);
    const end = axis.points.length - 1;
    for (let j = 0; j < 5; j++) {
      const apex = j === 4;
      const at = apex ? end : end * mix(start, 0.975, (j + rnd(0, 0.63)) / 4);
      const p = point(axis, at);
      const side = (j + k) % 2 ? -1 : 1;
      const heading2 = heading + (apex ? rnd(-0.21, 0.21) : side * rnd(0.61, 1.42));
      const len = power * rnd(1.07, 2.44);
      const r = Math.min(radius(axis, at) * (apex ? 1 : 0.46), 0.093 * power);
      const rise = Math.min(12.63 - p.y, rnd(0.21, 1.27) * (apex ? 0.71 : 1));
      const arm = limb(tree, axis, at, heading2, len, rise, r, {
        id: 1000 + k * 100 + j, order: 2, steps: 5, taper: 0.31,
        birth: emerging(axis, at) + rnd(0.014, 0.049), duration: 0.157,
        arch: len * rnd(0.083, 0.266), twist: 1.04,
        leaves: lod === 2 && arms.length % 2 ? 0 : 1,
      });
      arms.push({ axis: arm, heading: heading2, power });
    }
  }
  for (let k = 0; k < arms.length; k++) {
    const { axis, heading, power } = arms[k];
    for (let j = 0; j < 3; j++) {
      if (lod === 2 && j < 2) continue;
      const id = 10000 + k * 10 + j;
      const rnd = tree.rng(id ^ 0x531d87);
      const at = j === 2 ? 5 : j + rnd(2.2, 2.92);
      const a = point(axis, at);
      const side = (j + k) % 2 ? 1 : -1;
      const angle = heading + side * (j === 2 ? rnd(0.04, 0.37) : rnd(0.55, 1.36));
      const len = rnd(0.72, 1.48) * power;
      const b = radius(axis, at) * (j === 2 ? 1 : 0.52);
      const arch = Math.min(13.09 - a.y, rnd(0.24, 0.77));
      const weight = rnd(0.025, 0.45);
      const bend = rnd(-0.28, 0.28);
      const sweep = [];
      for (let m = 1; m <= 4; m++) {
        const t = m / 4;
        const angle2 = angle + bend * t + 0.093 * sin(5 * t + k);
        const x = len * t * (1.64 - 0.64 * t);
        const y = arch * sin(t * 2.75) - weight * t * t + rnd(-0.075, 0.075);
        sweep.push([a.x + x * cos(angle2), a.y + y, a.z + x * sin(angle2), b * (1 - 0.59 * t)]);
      }
      const spray = tree.axis(axis, at, sweep, b, {
        id, order: 3, birth: emerging(axis, at) + rnd(0.006, 0.031),
        duration: 0.115, leaves: lod === 0 ? 1 : 0,
      });
      for (let m = lod ? 1 : 0; m < 2; m++) {
        const tipId = 100000 + k * 100 + j * 10 + m;
        const sprout = tree.rng(tipId ^ 0x152193);
        const start = m ? 4 : sprout(2.04, 3.15);
        // On stout flowering sprays the fork is visible in winter. Leave
        // room for an arc from this lateral to the hanging terminal.
        if (!m && b >= 0.02 && start < 2.82) spray.flowerFork = start;
        const p = point(spray, start);
        const r = Math.min(0.0127, radius(spray, start) * (m ? 1 : 0.56));
        const d = angle + (m ? sprout(-0.47, 0.47) : side * sprout(0.57, 1.26));
        const reach = sprout(0.32, 1.12) * power;
        const height = smooth((p.y - 5.1) / 5.7);
        const exposed = smooth((Math.hypot(p.x, p.z) - 3.1) / 4.82);
        const floor = 0.11 + 0.45 * sprout() + (1 - exposed) * 1.71;
        const fall = (m ? sprout(1.64, 3.92) : sprout(0.66, 2.38))
          * (1 - height * 0.31) * (0.74 + 0.4 * exposed);
        const drop = Math.max(0.097, Math.min(p.y - floor, fall));
        const lift = m ? 0 : sprout(0.095, 0.46);
        const sway = sprout(-0.37, 0.37);
        const tip = [];
        for (let h = 1; h <= 4; h++) {
          const t = h / 4;
          const s = sin(PI * t);
          const distance = reach * t * (1.82 - 0.82 * t);
          const theta = d + sway * t + sprout(-0.081, 0.081);
          const y = p.y - drop * t * (0.66 + 0.34 * t) + lift * s;
          tip.push([p.x + distance * cos(theta), y, p.z + distance * sin(theta),
            r * (1 - t * 0.79)]);
        }
        tree.axis(spray, start, tip, r, {
          id: tipId, order: 4, birth: emerging(spray, start) + sprout(0.008, 0.032),
          duration: 0.125, leaves: 4, stride: 1 << lod, strength: sprout(0.91, 1.16),
        });
      }
    }
  }
}

// Inspired by the preserved leader and uneven crown of Miharu Takizakura.
// The short bole divides into low spreading limbs and taller, crooked leaders.
export function sakura(tree) {
  const scaffold = [];
  const references = new Map();
  const trunk = tree.axis(null, 0, [
    [0,-0.55,0,1.76],[0.06,0.08,-0.02,1.58],[0.21,0.81,0.15,1.31],
    [0.35,1.58,0.22,1.23],[0.52,2.21,0.16,1.18],[0.67,2.92,0.26,0.96],
    [0.45,3.58,0.12,0.82],[0.72,4.04,0.04,0.71],[0.64,4.62,0.11,0.62],
    [0.14,5.05,-0.05,0.515],[-0.17,5.61,-0.32,0.45],[-0.28,6.2,-0.22,0.4],
    [-0.72,6.72,-0.46,0.37],[-1.12,7.4,-0.33,0.32],[-1.36,7.93,-0.24,0.31],
    [-1.85,8.3,-0.18,0.295],[-2.16,8.92,-0.4,0.26],[-2.03,9.37,-0.63,0.241],
    [-2.49,9.85,-0.48,0.205],[-2.68,10.36,-0.5,0.18],[-2.42,10.77,-0.72,0.15],
    [-2.45,11.11,-0.94,0.15],[-2.98,11.29,-0.96,0.126],
    [-3.35,11.81,-1.12,0.115],[-3.79,12,-0.93,0.071],
  ], 0, { duration: 0.207, knots: [[2.61,0.16,0.51],[4.88,1.36,0.37],[7.2,-0.39,0.46],[11.3,0.71,0.32]] });
  scaffold.push({ axis: trunk, heading: 3.19, power: 0.78, start: 0.821 });

  // Each alternative seed keeps the same branch ancestry while displacing
  // every bend about its actual, already displaced point of insertion.
  function branch(parent, at, base, heading, power, coords, start = 0.53) {
    const id = scaffold.length + 1;
    const rnd = tree.rng(531 + id);
    const fixed = tree.seed === 42;
    const source = references.get(parent);
    const origin = point(source ?? parent, at);
    const anchor = point(parent, at);
    const turn = fixed ? 0 : (source?.turn ?? 0) * 0.47 + rnd(-0.39, 0.39);
    const scale = fixed ? 1 : rnd(0.81, 1.17);
    const slope = fixed ? 0 : rnd(-0.72, 0.93);
    const r = base * Math.sqrt(scale);
    const path = coords.map(([x, y, z], i) => {
      const t = (i + 1) / coords.length;
      const a = turn * (0.69 + t * 0.31);
      const dx = x - origin.x, dz = z - origin.z;
      const rad = mix(Math.min(0.071, r * 0.36), r, Math.pow(1 - t, 0.92));
      return [anchor.x + scale * (dx * cos(a) - dz * sin(a)), anchor.y + y - origin.y + slope * t,
        anchor.z + scale * (dx * sin(a) + dz * cos(a)), rad * rnd(0.9, 1.105)];
    });
    // The lowermost branch starts behind the basal hollow. Its first ring
    // represents the narrower core buried inside the old wood.
    const arm = tree.axis(parent, at, path, parent === trunk && at < 3 ? r * 0.7 : r, {
      id, order: 1, birth: emerging(parent, at) + rnd(0.01, 0.022),
      duration: parent === trunk ? 0.18 : 0.135,
    });
    references.set(arm, { points: [origin, ...coords.map(c => new V(...c))], turn });
    scaffold.push({ axis: arm, heading: heading + turn, power: power * Math.sqrt(scale), start });
    return arm;
  }
  framework(branch, trunk);
  roots(tree, trunk, 1.79, 1.24, 5.86, 11);
  cascades(tree, scaffold);
}
