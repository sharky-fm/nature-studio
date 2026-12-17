import { TAU, mix, point, radius, smooth } from './core.js';
import { leader, limb, roots } from './habits.js';

const golden = Math.PI * (3 - Math.sqrt(5));
const { cos, sin } = Math;

// The oldest boughs are trees in their own right. A heavy lateral grows
// outward from the bole, acquires a low elbow under load, then turns up to
// replace the lost leader. Some survive only as downward sweeping fans.
function scaffold(tree, trunk, at, angle, length, rise, r, id, tier, turn, weight) {
  const rnd = tree.rng(id);
  const p = point(trunk, at);
  const path = [];
  const bend = rnd(0.23, 0.62);
  const hinge = rnd(0.41, 0.74);
  const hook = rnd(-0.21, 0.21);
  const twist = rnd(-0.22, 0.22);
  const offset = rnd(-0.064, 0.064);
  const stub = rnd(0.14, 0.28);
  const swell = rnd(0.11, 0.26);
  const bole = radius(trunk, at);
  for (let j = 1; j <= 7; j++) {
    const t = j / 7;
    const wave = sin(Math.PI * t);
    const elbow = smooth((t - bend) / (1.14 - bend));
    const d = length * (t + turn * 0.194 * wave);
    const side = length * (wave * (twist + offset * cos(t * TAU) + rnd(-0.02, 0.02))
      + hook * smooth((t - hinge + 0.15) / 0.5));
    const y = p.y + rise * mix(t, elbow, turn * 0.78)
      + length * wave * (weight + 0.047 * sin((t - hinge) * TAU) + rnd(-0.023, 0.023));
    // A broad shoulder persists beyond the insertion, where the bough
    // carries the greatest bending load. The later elbow swells separately.
    const shoulder = Math.exp(-((d / bole - 0.96) ** 2) * 3.72);
    const width = r * (stub + (1 - stub) * (1 - t) ** 0.88)
      * (1 + 0.178 * shoulder + swell * Math.exp(-((t - hinge) ** 2) * 135));
    path.push([p.x + d * cos(angle) - side * sin(angle), y,
      p.z + d * sin(angle) + side * cos(angle), width]);
  }
  const knots = !tree.lod && r > 0.46 && rnd() < 0.65 ?
    [[rnd(2.93, 4.64), rnd(-2.22, 2.22), rnd(0.32, 0.45)]] : undefined;
  return tree.axis(trunk, at, path, r, { id, birth: 0.13 + tier * 0.099, duration: 0.24, knots });
}

// Each tier retains its own terminal buds. Short pendant branches run
// underneath the upright sprays of the same bough, leaving breaks between
// the larger masses of foliage.
function sprays(tree, arm, heading, force, start, index, pendulous) {
  const { lod } = tree;
  const rnd = tree.rng(80000 + index);
  for (let j = 0; j < 3; j++) {
    const end = j === 2;
    const at = end ? 5 : 1.64 + 1.5 * j + rnd(-0.33, 0.48);
    const p = point(arm, at);
    const a = heading + (end ? 0 : (j ? -1 : 1) * rnd(0.47, 1.42));
    const len = rnd(0.57, 1.26) * force;
    const r = Math.min(radius(arm, at) * (end ? 1 : 0.48), 0.048);
    const fall = pendulous || (j === 0 && rnd() < 0.44);
    const dy = fall ? -rnd(0.41, 1.38) * force : Math.min(rnd(-0.13, 1.04), 78.67 - p.y);
    const birth = start + rnd(0.11, 0.33);
    const spray = limb(tree, arm, at, a, len, dy, r, {
      id: 10000 + index * 10 + j, order: 3, birth, duration: 0.21,
      steps: 3, taper: 0.39, arch: len * (fall ? 0.19 : -0.053),
    });
    const side = rnd() < 0.5 ? -1 : 1;
    for (let m = 0; m < 2; m++) {
      const u = m ? 3 : rnd(1.23, 2.19);
      const d = a + (m ? -side * rnd(0.12, 0.64) : side * rnd(0.59, 1.36));
      const length = rnd(0.31, 0.78) * force;
      const lift = fall ? rnd(-0.84, -0.11) * force : Math.min(rnd(-0.41, 0.76), 79.4 - spray.points[3].y);
      const twigBirth = birth + rnd(0.06, 0.22);
      if (lod && !m) continue;
      limb(tree, spray, u, d, length, lift, radius(spray, u) * (m ? 1 : 0.64), {
        id: 100000 + index * 100 + j * 10 + m, order: 4, birth: twigBirth,
        duration: 0.17, steps: 2, leaves: 2, stride: lod ? 2 : 1, taper: 0.23, arch: length * 0.09,
        strength: 1.04 + 0.032 * Math.min(force, 1.65),
      });
    }
  }
}

function crown(tree, boughs) {
  const pending = [];
  for (let k = 0; k < boughs.length; k++) {
    const [axis, heading, force, upright] = boughs[k];
    const rnd = tree.rng(71000 + k);
    const end = axis.points.length - 1;
    for (let j = 0; j < 4; j++) {
      const leader = j === 3;
      const t = leader ? 1 : 0.37 + (j + rnd(0.06, 0.8)) * 0.19;
      const at = (k ? t : 0.68 + 0.32 * t) * end;
      const p = point(axis, at);
      const a = heading + (k ? leader ? rnd(-0.49, 0.49) :
        (j & 1 ? -1 : 1) * rnd(0.69, 1.77) : j * golden);
      const extension = k && ((upright && leader) || (j === 1 && rnd() < 0.39));
      const droop = k && !extension && (rnd() < (leader ? 0.17 : 0.32));
      const len = rnd(1.16, 2.3) * force * (extension ? 0.62 : 1);
      const r = Math.min(radius(axis, at) * (leader ? 1 : extension ? 0.61 : 0.48), 0.239);
      const rise = extension ? rnd(2.8, 4.87) : droop ? rnd(-2.82, -0.36) : rnd(-0.37, 2.52);
      const birth = 0.13 + t * 0.13 + rnd(-0.037, 0.054);
      const arm = limb(tree, axis, at, a, len, Math.min(rise, 78.14 - p.y), r, {
        id: 1000 + k * 100 + j, order: 2, birth, duration: 0.29, steps: 5,
        arch: len * (droop ? 0.17 : -0.13), leaves: tree.lod === 2 ? 1 : 0, taper: 0.18,
      });
      if (tree.lod !== 2) pending.push([arm, a, force, birth, k * 4 + j, droop]);
    }
  }
  for (const item of pending) sprays(tree, ...item);
}

// Shade and breakage leave healed stumps on the lower trunk. Higher up,
// heavier torn limbs retain parts of the old fork among the living sprays.
function weatheredLimbs(tree, trunk, phase, rnd) {
  for (let i = 0; i < 21; i++) {
    const a = golden * i + phase;
    const at = rnd(4.5, 12.4);
    const b = radius(trunk, at);
    const length = rnd(1.05, 1.8), rise = rnd(-0.56, 0.67), r = rnd(0.14, 0.52);
    const broken = at > 8.1 && (i % 3 === 2 || i === 3);
    const width = r * (broken ? 1.63 : 0.83);
    const fall = rise < 0;
    const len = broken ? b * (1.13 + length * 0.87) : b + width * (length * 2.3 - 2.11);
    const lift = broken ? 1.37 * rise + (fall ? -0.83 : 0.54) : rise * 0.61;
    const snag = limb(tree, trunk, at, a, len, lift, width, {
      id: 300 + i, kind: 'snag', birth: 0.21, steps: broken ? 5 : 3,
      arch: broken ? len * (fall ? 0.15 : -0.10) : 0, taper: broken ? 0.32 : 0.69,
    });
    if (broken && !tree.lod) {
      const weather = tree.rng(3010 + i);
      const at = weather(2.78, 3.93);
      const side = weather() < 0.5 ? -1 : 1;
      limb(tree, snag, at, a + side * weather(0.38, 1.22), weather(0.63, 1.67),
        weather(0.45, 1.88) * (fall ? 1 : -1), radius(snag, at) * 0.65, {
          kind: 'snag', id: 340 + i, birth: 0.38, steps: 3, taper: 0.37,
        });
    }
  }
}

export function sequoia(tree) {
  const trunk = leader(tree, [
    [-1.26,5.22],[0.22,4.94],[2.42,4.06],[5.1,3.59],[9.6,3.05],[14,2.77],[19,2.64],
    [25,2.49],[31,2.4],[36,2.35],[41,2.32],[46,2.27],[51,2.21],[56,2.12],
    [61,1.77],[65,1.48],[69,1.1],[72,0.79],[74.6,0.56],[76,0.28],[77.2,0.084],
  ], 0.93, [[1.64,-0.42,0.16],[1.91,0.51,0.126],[2.57,0.74,0.144],
    [3.29,-0.56,0.16],[4.32,0.43,0.104],[5.23,0.81,0.195],[5.74,-0.43,0.119],
    [6.1,-1.21,0.26],[7.31,0.28,0.135],[8.72,0.68,0.33],[11.1,0.08,0.18]]);
  // Keep the root plate fixed. Successive leaders diverge slightly from
  // the centre of the old trunk as competing limbs reach the light.
  for (let j = 3; j < trunk.points.length; j++) {
    const p = trunk.points[j];
    const sway = 1 + 0.41 * smooth((j - 2) / 7);
    p.x *= sway;
    p.z *= sway;
  }
  const rnd = tree.rng(110), phase = rnd(0, TAU);
  const site = tree.rng(881), exposure = site(0, TAU), shade = site(0.06, 0.23);
  const breach = site(0.36, 0.91), spread = site(0.98, 1.073);
  const boughs = [[trunk, phase + 0.7, 0.8, false]];
  for (let j = 0; j < 39; j++) {
    const t = j / 38;
    const weather = tree.rng(560 + j);
    const at = 9.59 + 9.18 * t ** 0.84 + weather(-0.23, 0.32) * (1 - 0.76 * t);
    const a = phase + golden * j + rnd(-0.37, 0.37);
    // Boughs on the exposed side stay short. The shelter of an older
    // neighbour sustains taller, clustered reiterations on the other side.
    const shelter = 0.5 + 0.5 * cos(a - phase + 3.46 * t);
    const old = (1 - t) ** 2;
    const upright = weather() < 0.38 + 0.14 * shelter;
    const outer = cos(a - exposure);
    const damage = Math.exp(-((t - breach) ** 2) * 57) * Math.max(0, outer);
    const force = (1.54 - 0.38 * t) * (0.91 + 0.16 * shelter) * (1 - 0.16 * damage);
    const length = rnd(6.01, 9.67) * (0.88 + 0.215 * shelter - 0.155 * t ** 3 - 0.219 * t ** 8)
      * (upright ? 0.91 : 1) * spread * (1 - 0.55 * shade * outer - 0.21 * damage);
    const r = Math.min(radius(trunk, at) * 0.58, rnd(0.36, 0.96) * (1.17 - 0.83 * t) + old * 0.11);
    const rise = rnd(1.14, 6.23) * (1 - t * 0.45) + (upright ? 2.3 : -1.55) - 1.23 * damage;
    const weight = 0.17 - rnd(0.077, 0.28) - weather(0, 0.12) * old;
    const turn = upright ? weather(0.77, 1.03) : weather(0.14, 0.46);
    const stem = scaffold(tree, trunk, at, a, length, Math.min(rise, 77.83 - point(trunk, at).y),
      r, 2 + j, t, turn, weight);
    boughs.push([stem, a, force, upright]);
  }
  if (tree.lod !== 2) weatheredLimbs(tree, trunk, phase, rnd);
  roots(tree, trunk, 1.65, 3.6, 11.1, 12);
  crown(tree, boughs);
}
