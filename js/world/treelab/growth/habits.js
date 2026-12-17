import { groveBanyan, dressBanyan } from './banyan.js';
import { EXTENSION, TAU, V, clamp, mix, point, radius, smooth } from './core.js';
import { GARDEN_MAPLE, gardenMaple, agedLateral } from './maple-ancient.js';
import { groveMaple, forestPine, grovePine, riverWillow } from './maple-grove.js';
import { willowCurtain } from './willow.js';
import { coastalPine } from './coastal-pine.js';
import { shadeBranches } from './maple-shade.js';
import { laceleafFoot } from './maple-roots.js';

const golden = Math.PI * (3 - Math.sqrt(5));
const cos = Math.cos, sin = Math.sin;

// Structural roots broaden into the bole, flatten near the surface, and divide
// before slipping underground. Ground contact is resolved after the tree grows.
export function roots(tree, trunk, at, girth, span, count) {
  if (tree.lod === 2) return;
  const center = point(trunk, at);
  const rnd = tree.rng(991);
  const twist = rnd(0, TAU);
  const sequoia = tree.meta.id === 'sequoia';
  const flask = tree.meta.id === 'baobab';
  for (let k = 0; k < count; k++) {
    let angle = (k + rnd(-0.25, 0.25)) * TAU / count + twist;
    // A basal fire interrupts cambium growth in a sector of the bole.
    // Surviving root fans thicken to either side of the wound.
    const offset = cos(angle) - 0.11;
    const wound = sequoia ? Math.exp(-((offset / 0.56) ** 2)) * smooth(sin(angle)) : 0;
    angle -= Math.sign(offset || 1) * 0.41 * wound;
    const reach = span * rnd(0.68, 1.28);
    const turn = rnd(-0.63, 0.63);
    const r = girth * rnd(0.35, 0.68) * (1 - 0.53 * wound);
    const path = [];
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const a = angle + turn * t + sin(8 * t) * 0.16 + rnd(-0.052, 0.052);
      const d = reach * t;
      const cover = wound * smooth(t * 6) * (1 - smooth((t - 0.29) / 0.59));
      const exposure = flask ? 0.24 * smooth(t * 3.6) * (1 - smooth((t - 0.51) / 0.36)) : 0;
      const y = center.y * Math.exp(-10 * t) + r * (0.23 - 0.76 * t + 0.16 * sin(t * 10 + k) - 1.26 * cover + exposure);
      // Keep the buried centre of a giant buttress behind the hollow, even
      // for roots heading away from the fire whose broad base spans the core.
      const core = sequoia ? 0.37 + 0.63 * smooth(t / 0.35) : 1;
      path.push([center.x + cos(a) * d, y, center.z + sin(a) * d,
        r * core * (0.025 + Math.pow(1 - t, flask ? 1.25 : 1.46) * rnd(0.88, 1.13))]);
    }
    const root = tree.axis(trunk, at, path, sequoia ? 0.37 * r : r,
      { kind: 'root', order: 0, duration: 0.38, id: 500 + k });
    for (let j = 0; j < 2; j++) {
      const ix = j === 0 ? 2 : 4;
      const a = angle + (j ? -1 : 1) * rnd(0.32, 1);
      const len = reach * rnd(0.19, 0.42);
      // Always sample the same bud events, even when their geometry is culled.
      if (tree.lod) continue;
      const p = point(root, ix);
      const b = radius(root, ix) * 0.55;
      const tail = [];
      for (let i = 1; i <= 5; i++) {
        const t = i / 5, q = a + sin(t * 4) * 0.28;
        tail.push([p.x + cos(q) * len * t, mix(p.y, -0.04 * span, t),
          p.z + sin(q) * len * t, b * (1.04 - t)]);
      }
      tree.axis(root, ix, tail, b, { kind: 'root', order: 0, birth: 0.14, duration: 0.38, id: 600 + k * 2 + j });
    }
  }
}

// A woody axis follows a phototropic heading, alternating left and right at
// successive internodes. Eccentric bends are shared along each growth unit.
export function limb(tree, parent, at, angle, reach, rise, r, opts) {
  const rnd = tree.rng(opts.id);
  const count = opts.steps ?? 5;
  const p = point(parent, at);
  const path = [];
  const a = rnd(-0.24, 0.24), b = rnd(-0.1, 0.1);
  const arch = opts.arch ?? 0.12 * reach;
  const drift = opts.twist ?? 1;
  const taper = opts.taper ?? 0.16;
  for (let j = 1; j <= count; j++) {
    const t = j / count;
    const wave = sin(Math.PI * t);
    const side = reach * drift * (a * wave + b * sin(t * TAU) + rnd(-0.048, 0.048) * wave);
    const d = (opts.pendulous ? t * (1.9 - 0.9 * t) : t) * reach;
    const y = p.y + rise * (opts.pendulous ? t * (0.72 + 0.28 * t) : t)
      + wave * (arch + drift * reach * rnd(-0.075, 0.075));
    const thickness = r * (taper + (1 - taper) * Math.pow(1 - t, 0.88));
    path.push([p.x + d * cos(angle) - side * sin(angle), y,
      p.z + d * sin(angle) + side * cos(angle), thickness]);
  }
  if (at === parent.points.length - 1 && !opts.pendulous) {
    // The leading bud inherits the old axis before turning toward its new
    // light source. Laterals keep their own, wider insertion angles.
    const from = parent.points[at - 1];
    const tangent = p.clone().sub(from).normalize();
    const segment = new V().fromArray(path[0]).sub(p);
    const len = segment.length();
    const alignment = tangent.dot(segment) / (len || 1);
    const amount = 0.58 * smooth((alignment + 0.76) / 0.95);
    const correction = segment.clone().lerp(tangent.multiplyScalar(len), amount)
      .setLength(len).sub(segment);
    for (let j = 0; j < Math.min(count - 1, 2); j++) {
      const w = j === 0 ? 1 : 0.47;
      path[j][0] += correction.x * w;
      path[j][1] += correction.y * w;
      path[j][2] += correction.z * w;
    }
  }
  return tree.axis(parent, at, path, r, opts);
}

// The permanent crown takes over as individual leaves unfurl. A broad
// tropical crown needs a longer overlap than a cherry with early sprays.
const OVERLAP = { maple: 0.19, pine: 0.22, banyan: 0.25, baobab: 0.24, willow: 0.20, sequoia: 0.08, sakura: 0.08 };

export function trunkClearance(species) {
  return species === 'banyan' || species === 'pine' || species === 'willow' ? 0.3 : 0.21;
}

// Short-lived shoots occupy a young tree's lower crown. Their supporting
// internodes stop producing foliage as permanent leaders overtop them.
// These whorls matter particularly on a young sequoia, whose mature crown
// starts tens of metres above the ground.
export function juvenile(tree, collectAll = false) {
  const { development: age, lod, meta } = tree;
  const laceleaf = meta.id === 'maple';
  const cherry = meta.id === 'sakura';
  const fir = meta.id === 'sequoia', pine = meta.id === 'pine', willow = meta.id === 'willow';
  if (!collectAll && age >= 0.986) return;
  const handoff = OVERLAP[meta.id], clearing = smooth(age / trunkClearance(meta.id));
  const scale = meta.width / (cherry ? 12 : 8);
  const structural = tree.axes.filter(a => a.kind === 'trunk' || (a.kind === 'branch' && a.order === 1));
  for (const axis of structural) {
    const trunk = axis.kind === 'trunk';
    // The maple's temporary crown overlaps the first permanent leaf fans.
    // Staggered senescence keeps the interior alive while those fans expand.
    const overlap = laceleaf ? (trunk ? 0.057 : 0.115) :
      fir ? (trunk ? 0.042 : 0.141) : pine || cherry ? 0.067 : meta.id === 'banyan' ? 0.029 : 0;
    const latest = axis.birth + axis.duration + 0.26 + overlap + handoff + (fir ? 0.19 : 0);
    if (!collectAll && (age <= axis.birth || age > latest)) continue;
    const n = axis.points.length - 1;
    const whorls = trunk && fir ? 4 : trunk && pine ? 3 : 2;
    const rnd = tree.rng(790 + axis.id);
    const end = axis.points[n], begin = axis.points[0];
    const heading = trunk ? rnd(-Math.PI, Math.PI) : Math.atan2(end.z - begin.z, end.x - begin.x);
    const steps = fir && trunk ? 2 : 1;
    for (let j = 0; j < n * steps; j++) {
      const at = 1.27 + (j + rnd(0.07, 0.26)) / steps;
      if (at > n || (!trunk && j === 0)) continue;
      const dist = at / n;
      const birth = axis.birth + Math.pow(dist, 1 / EXTENSION) * axis.duration;
      // Hold the sequoia's lowest whorls until the high crown shades them.
      const extra = fir ? 0.19 * (1 - smooth((birth - 0.29) / 0.2)) : 0;
      const lifespan = Math.min(0.986 - birth, (trunk ? 0.21 : 0.19) + rnd(0.01, 0.05) + overlap + handoff + extra);
      if (lifespan <= 0) continue;
      const phase = (age - birth) / lifespan;
      if (!collectAll && (phase <= 0 || phase >= 1)) continue;
      const bare = (fir ? 0.12 : 0.32) * clearing;
      const clear = trunk ? smooth((dist - bare) / 0.12) : 1;
      const fade = collectAll ? 1 : clear * (1 - smooth((phase - 0.58) / 0.42));
      if (fade < 0.015) continue;
      for (let m = 0; m < whorls; m++) {
        if (lod === 2 && m > (trunk ? 1 : 0)) continue;
        if (lod === 2 && !trunk && (fir || (axis.id + j) % 3)) continue;
        const id = 300000 + axis.id * 1000 + j * 10 + m;
        if (laceleaf && !trunk && m && (axis.id + j) % 3 !== 0) continue;
        if (fir && !trunk && m) continue;
        if ((pine || cherry) && !trunk && m && (axis.id + j) % 2 !== 0) continue;
        const rand = tree.rng(id);
        const side = (axis.id + j + m) % 2 === 0 ? 1 : -1;
        const angle = heading + (trunk ? j * golden + TAU * m / whorls : side * rand(0.49, 1.51))
          + rand(-0.22, 0.22);
        const size = scale * rand(0.7, 1.16) * fade * (trunk ? 1 : 0.63);
        const len = (trunk && fir ? 2.74 - 1.06 * dist : 0.78 + 0.24 * dist) * size;
        const leader = laceleaf && trunk ? 1 - 0.67 * smooth((dist - 0.63) / 0.3) : 1;
        const dy = size * leader * (fir || pine ? rand(-0.13, 0.47) : willow || cherry ? rand(-0.36, 0.14) : rand(0.21, 0.66));
        const r = Math.min(radius(axis, at) * 0.31, size * (fir ? 0.085 : 0.028));
        const grouped = cherry && (lod === 2 || (lod === 1 && !trunk && (axis.id + j) % 2 === 0));
        const bud = limb(tree, axis, at, angle, len, dy, r, {
          id, order: 3, steps: 4, leaves: fir ? 3 : 2, stride: lod && fir ? 3 : grouped ? 2 : 1,
          birth, duration: trunk && dist < 0.29 ? mix(0.009, 0.036, smooth(dist / 0.28)) : cherry ? 0.032 : 0.061,
          strength: Math.sqrt(fade),
          arch: (fir ? -0.063 : willow || cherry ? 0.29 : 0.105) * len, twist: 0.62,
        });
        if (collectAll) bud.temporary = { birth, lifespan, dist, trunk, threshold: fir ? 0.12 : 0.32 };
        if (lod === 2 || (!trunk && lod === 1)) continue;
        const laterals = trunk && fir ? 3 : trunk ? 2 : 1;
        for (let k = 0; k < laterals; k++) {
          const t = (k + 1) / (laterals + 1);
          const start = 0.6 + 3.27 * t;
          const d = angle + (k & 1 ? -1 : 1) * rand(0.66, 1.29);
          const extension = len * rand(0.22, 0.46);
          const lift = size * leader * (willow || cherry ? rand(-0.71, -0.24) : rand(0.07, 0.25));
          if (lod === 1 && fir && k % 3 !== 0) continue;
          const lateral = limb(tree, bud, start, d, extension, lift,
            radius(bud, start) * 0.47, {
              id: 1000000 + id * 10 + k, order: 4, steps: 2, leaves: fir ? 2 : 1,
              stride: lod && fir ? 2 : 1,
              birth: birth + 0.024 + t * 0.021, duration: 0.042, strength: Math.sqrt(fade),
            });
          if (collectAll) lateral.temporary = bud.temporary;
        }
      }
    }
  }
}

// Branch hierarchy is generated in breadth-first layers. Distant trees keep
// the boughs. On willow we also keep the leading strand of each curtain.
function crown(tree, scaffolds, style) {
  const { lod, meta } = tree;
  const unit = meta.width / 8;
  const flat = style === 'pine';
  const cascade = style === 'willow';
  const maple = style === 'maple';
  const tropical = style === 'banyan';
  const pending = [];
  const scale = flat ? 1.25 : unit;
  for (let k = 0; k < scaffolds.length; k++) {
    const [axis, heading, force = 1] = scaffolds[k];
    const rnd = tree.rng(71000 + k);
    const count = cascade || maple ? 5 : 6;
    const end = axis.points.length - 1;
    for (let j = 0; j < count; j++) {
      // Older laterals emerge from further down their supporting stem.
      const t = j === count - 1 ? 1 : 0.42 + 0.53 * (j + rnd(0, 0.6)) / (count - 1);
      const position = tree.gardenMaple ? .237 + .763 * t : t;
      const at = Math.min(end, Math.max(1, position * end));
      const p = point(axis, at);
      const id = 1000 + k * 100 + j;
      const side = j === count - 1 ? rnd(-0.28, 0.28) : (j & 1 ? -1 : 1) * rnd(0.42, 1.46);
      const direction = heading + side;
      const len = scale * rnd(0.53, 1.07) * force;
      const rad = Math.hypot(p.x + len * cos(direction), p.z + len * sin(direction)) / unit;
      const r = Math.min(radius(axis, at) * (j === count - 1 ? 1 : maple ? 0.58 : 0.47), scale * 0.035);
      let rise;
      if (maple) {
        const target = (tree.groveCrown ?? 3.93) - (tree.groveDrop ?? .147) * rad * rad + rnd(-.42, .28);
        rise = clamp((target - p.y) * 0.72, -0.95, 1.13);
      } else if (flat) rise = rnd(0.03, 0.52) * scale;
      else if (cascade) rise = rnd(-0.24, 0.51) * scale;
      else if (tropical) rise = Math.min(rnd(0.11, 0.68) * scale, 15.1 - p.y);
      else rise = rnd(0.07, 0.76) * scale;
      const birth = 0.13 + t * 0.13 + rnd(-0.037, 0.054);
      const arm = limb(tree, axis, at, direction, len, rise, r, {
        id, order: 2, birth, duration: maple ? 0.255 : 0.29, steps: 5,
        arch: len * (flat ? 0.05 : 0.16), leaves: lod === 2 || (cascade && lod === 0) ? 1 : 0,
        taper: maple ? 0.32 : 0.24,
      });
      if (tree.gardenMaple) agedLateral(tree, arm);
      if (lod !== 2 || cascade) pending.push([arm, direction, force, birth]);
    }
  }
  for (let k = 0; k < pending.length; k++) {
    const [axis, heading, force, start] = pending[k];
    const rnd = tree.rng(80000 + k);
    const count = 4;
    for (let j = 0; j < count; j++) {
      const at = j === count - 1 ? 5 : 2 + j + rnd(-0.32, 0.37);
      const p = point(axis, at);
      const id = 10000 + k * 10 + j;
      const theta = heading + (j === count - 1 ? 0 : (j & 1 ? -1 : 1) * rnd(0.26, 1.14));
      const len = rnd(0.25, 0.62) * scale * force;
      const r = Math.min(radius(axis, at) * (j === count - 1 ? 1 : 0.54), scale * 0.0108);
      const edge = tree.gardenMaple
        ? smooth((Math.hypot(p.x, p.z) / unit - 2.08) / 2.42)
        : smooth((Math.hypot(p.x, p.z) / unit - 1.85) / 1.87);
      const rise = maple ? rnd(0.07, 0.45) - edge * 0.72 :
        cascade ? -rnd(0.02, 0.91) * scale :
        tropical ? rnd(-0.14, 0.34) * scale : rnd(-0.065, 0.37) * scale;
      const birth = start + rnd(0.11, 0.33);
      const spray = lod === 2 && j !== count - 1 ? null : limb(tree, axis, at, theta, len, rise, r, {
        id, order: 3, birth, duration: maple ? 0.183 : 0.21, steps: 3, taper: 0.39,
        leaves: !lod && cascade ? 2 : 0, arch: len * (cascade ? 0.33 : 0.15),
      });
      const side = rnd() < 0.5 ? -1 : 1;
      for (let m = 0; m < 2; m++) {
        const u = m === 0 ? rnd(1.3, 2.35) : 3;
        const tipId = 100000 + k * 100 + j * 10 + m;
        const d = theta + (m === 0 ? side * rnd(0.59, 1.36) : -side * rnd(0.12, 0.64));
        const length = (maple ? rnd(0.21, 0.47) : rnd(0.17, 0.34)) * scale * force;
        let dy;
        if (maple) dy = rnd(0.064, 0.31) - edge * rnd(0.31, 0.68);
        else if (cascade) {
          const fall = m ? rnd(2.6, 6.8) : rnd(0.95, 4.5);
          if (spray) {
            const anchor = point(spray, u);
            const distance = Math.hypot(anchor.x, anchor.z);
            const curtain = smooth((distance - 1.1) / 4.3);
            const floor = mix(2.83, 0.33, curtain) + 0.58 * Math.sin(d * 3.3 + anchor.x * 0.74);
            dy = -Math.min(Math.max(0.19, anchor.y - Math.max(0.35, floor)),
              fall * (0.54 + 0.46 * curtain));
          }
        } else dy = (flat ? rnd(0.12, 0.34) : rnd(-0.052, 0.39)) * scale;
        const twigBirth = birth + (maple ? rnd(0.04, 0.188) : rnd(0.06, 0.22));
        // The preview retains each leading twig. Its paired leaves stand in
        // for the side spray, keeping the silhouette during time-lapse growth.
        if (!spray || (lod && !m)) continue;
        const b = radius(spray, u) * (m === 0 ? 0.64 : 1);
        const stride = lod === 2 ? 4 : lod === 1 && (cascade || j === 0) ? 2 : 1;
        limb(tree, spray, u, d, cascade ? length * 0.52 : length, dy, b, {
          id: tipId, order: 4, birth: twigBirth, duration: 0.17,
          steps: cascade ? 4 : 2, leaves: cascade ? 4 : 2, stride, taper: maple ? 0.39 : 0.23,
          pendulous: cascade, arch: cascade ? 0 : length * (maple ? 0.21 : 0.075),
        });
      }
    }
  }
}

// The old framework has a few long-lived elbows and replacement leaders.
// Retaining their history keeps the central window open beneath the canopy.
export function maple(tree) {
  if (tree.inGrove) return crown(tree, groveMaple(tree, roots), 'maple');
  if (tree.seed === GARDEN_MAPLE) return gardenMaple(tree, crown, shadeBranches);
  const axes = [];
  const references = new Map();
  const trunk = tree.axis(null, 0, [
    [0,-0.14,0,0.295],[-0.018,0.065,0.01,0.243],[-0.052,0.24,0.03,0.187],
    [-0.022,0.49,-0.014,0.174],[-0.089,0.71,0.04,0.177],[-0.235,0.941,0.115,0.154],
    [-0.469,1.05,0.16,0.153],[-0.555,1.19,0.14,0.154],[-0.521,1.36,0.061,0.151],
    [-0.421,1.55,0.048,0.153],[-0.392,1.722,0.088,0.163],[-0.19,1.884,0.104,0.119],
    [0.063,1.98,0.123,0.11],[0.291,2.15,0.194,0.104],[0.45,2.317,0.335,0.105],
    [0.493,2.522,0.425,0.094],[0.56,2.662,0.39,0.084],[0.523,2.843,0.247,0.077],
    [0.435,3.02,0.164,0.074],[0.528,3.203,0.098,0.058],[0.482,3.428,0.14,0.036],
    [0.58,3.65,0.187,0.015],
  ], 0, { duration: 0.235, knots: [[3.42, 0.18, 0.46], [8.08, -0.54, 0.37], [12.45, 0.16, 0.24]] });
  axes.push([trunk, 0.64, 0.72]);
  function bow(parent, at, r, heading, coords, strength = 1) {
    // Alternate specimens retain the same growth habit, but each old limb
    // gets its own azimuth, local vigour and bend. A daughter follows its
    // parent's displaced insertion rather than returning to the reference.
    const source = references.get(parent);
    const start = point(source ?? parent, at);
    let path = coords, turn = 0, stretch = 1;
    if (tree.seed !== 42) {
      const rnd = tree.rng(14040 + tree.next);
      const base = point(parent, at);
      turn = (source?.turn ?? 0) * 0.57 + rnd(-0.39, 0.39);
      stretch = rnd(0.82, 1.18);
      const rise = rnd(0.82, 1.21);
      const weight = rnd(-0.21, 0.24), side = rnd(-0.14, 0.14);
      path = coords.map(([x, y, z, radius], j) => {
        const t = (j + 1) / coords.length;
        const theta = turn * (0.63 + t * 0.37) + side * sin(t * Math.PI);
        const dx = x - start.x, dz = z - start.z;
        return [base.x + (dx * cos(theta) - dz * sin(theta)) * stretch,
          Math.max(0.53, base.y + (y - start.y) * rise + weight * t),
          base.z + (dx * sin(theta) + dz * cos(theta)) * stretch, radius * Math.sqrt(stretch)];
      });
    }
    const n = tree.axis(parent, at, path, r * Math.sqrt(stretch), {
      order: 1, birth: 0.024 + at / parent.points.length * 0.123, duration: 0.255,
    });
    if (tree.seed !== 42) references.set(n, {
      points: [start, ...coords.map(c => new V(c[0], c[1], c[2]))], turn,
    });
    axes.push([n, heading + turn, strength * Math.sqrt(stretch)]);
    return n;
  }
  const low = bow(trunk, 3.65, 0.116, -0.47, [
    [0.145,0.802,-0.207,0.102],[0.283,1.067,-0.373,0.097],[0.455,1.237,-0.433,0.085],
    [0.772,1.321,-0.577,0.078],[1.036,1.341,-0.708,0.072],[1.185,1.424,-0.807,0.064],
    [1.211,1.621,-0.902,0.058],[1.166,1.796,-1.015,0.055],[1.246,1.953,-1.162,0.053],
    [1.511,1.941,-1.27,0.047],[1.68,2.067,-1.445,0.038],[1.978,2.116,-1.532,0.022],
  ]);
  bow(low, 7, 0.047, -0.12, [
    [1.454,1.656,-0.86,0.044],[1.632,1.559,-0.764,0.035],[1.799,1.637,-0.691,0.029],
    [2.148,1.572,-0.698,0.024],[2.34,1.668,-0.81,0.017],[2.56,1.703,-0.944,0.012],
  ], 0.89);
  bow(low, 3, 0.052, -1.49, [
    [0.407,1.446,-0.783,0.043],[0.253,1.592,-1.064,0.037],[0.262,1.683,-1.345,0.034],
    [0.095,1.901,-1.548,0.029],[-0.123,2.056,-1.779,0.024],[-0.217,2.264,-2.226,0.016],
  ]);
  const left = bow(trunk, 9.9, 0.105, 3.04, [
    [-0.456,1.962,0.314,0.096],[-0.418,2.122,0.438,0.085],[-0.316,2.253,0.544,0.079],
    [-0.41,2.359,0.632,0.074],[-0.647,2.429,0.783,0.07],[-0.9,2.408,0.923,0.064],
    [-1.13,2.36,0.984,0.065],[-1.339,2.371,1.052,0.052],[-1.527,2.25,1.128,0.044],
    [-1.839,2.224,1.134,0.037],[-2.038,2.311,1.091,0.029],[-2.244,2.301,1.208,0.019],
  ]);
  bow(left, 5, 0.048, 2.04, [
    [-0.687,2.561,1.07,0.044],[-0.832,2.58,1.273,0.038],[-0.853,2.799,1.488,0.031],
    [-0.968,2.848,1.782,0.027],[-0.911,2.805,2.071,0.023],[-1.034,2.873,2.323,0.016],
  ]);
  bow(left, 8, 0.043, 3.53, [
    [-1.36,2.225,0.839,0.039],[-1.368,2.119,0.673,0.031],[-1.526,2.02,0.493,0.026],
    [-1.802,2.064,0.365,0.023],[-1.968,2.231,0.19,0.019],[-2.23,2.149,0.034,0.014],
  ]);
  const rear = bow(trunk, 8.54, 0.081, -2.65, [
    [-0.685,1.625,-0.127,0.068],[-0.919,1.66,-0.244,0.062],[-1.106,1.571,-0.386,0.054],
    [-1.265,1.352,-0.582,0.042],[-1.44,1.306,-0.846,0.036],[-1.641,1.409,-1.025,0.033],
    [-1.801,1.641,-1.17,0.03],[-1.956,1.76,-1.308,0.024],[-2.192,1.917,-1.442,0.015],
  ]);
  bow(rear, 3, 0.043, -2.03, [
    [-1.025,1.854,-0.859,0.04],[-0.865,2.173,-1.12,0.035],[-0.958,2.318,-1.335,0.03],
    [-1.259,2.402,-1.54,0.026],[-1.177,2.508,-1.847,0.023],[-1.273,2.601,-2.101,0.016],
  ]);
  const front = bow(trunk, 14.4, 0.081, 0.29, [
    [0.635,2.497,0.706,0.071],[0.826,2.52,0.865,0.06],[1.056,2.495,0.986,0.055],
    [1.244,2.383,1.054,0.046],[1.52,2.356,1.14,0.04],[1.647,2.423,1.323,0.032],
    [1.873,2.448,1.417,0.025],[2.187,2.426,1.456,0.016],
  ]);
  bow(front, 2.65, 0.044, 1.1, [
    [0.998,2.392,1.269,0.036],[1.136,2.324,1.383,0.033],[1.127,2.215,1.626,0.029],
    [1.331,2.011,1.851,0.024],[1.567,1.984,2.004,0.019],[1.61,2.059,2.17,0.014],
  ]);
  const high = bow(trunk, 16.07, 0.071, 0.05, [
    [0.8,2.81,0.232,0.066],[1.079,2.873,0.162,0.054],[1.302,2.842,0.07,0.047],
    [1.581,2.902,0.057,0.041],[1.844,2.813,0.093,0.037],[2.057,2.818,0.199,0.032],
    [2.225,2.958,0.236,0.028],[2.494,2.906,0.263,0.018],
  ]);
  bow(high, 2.2, 0.041, -0.93, [
    [1.123,3.043,-0.195,0.036],[1.334,3.234,-0.398,0.034],[1.508,3.102,-0.586,0.03],
    [1.671,3.193,-0.754,0.026],[1.717,3.15,-1.05,0.021],[1.899,3.224,-1.193,0.016],
  ], 0.83);
  bow(trunk, 17.6, 0.064, 2.977, [
    [0.232,2.944,0.41,0.056],[0.113,3.057,0.536,0.051],[-0.124,3.111,0.575,0.046],
    [-0.369,3.045,0.632,0.041],[-0.498,3.227,0.646,0.038],[-0.748,3.273,0.679,0.035],
    [-0.988,3.233,0.664,0.03],[-1.191,3.334,0.597,0.026],[-1.488,3.356,0.651,0.018],
  ], 0.95);
  bow(trunk, 18.4, 0.053, -1.75, [
    [0.464,3.192,-0.178,0.049],[0.302,3.285,-0.44,0.044],[0.336,3.432,-0.699,0.039],
    [0.056,3.518,-0.925,0.033],[-0.028,3.442,-1.071,0.027],[-0.246,3.512,-1.299,0.019],
  ], 0.92);
  bow(trunk, 18.1, 0.045, 1.573, [
    [0.316,3.15,0.378,0.039],[0.34,3.33,0.705,0.033],[0.21,3.435,1.098,0.031],
    [0.277,3.54,1.299,0.026],[0.23,3.433,1.613,0.02],[0.167,3.358,1.846,0.016],
  ], 0.96);
  // Low, lateral replacement leaders form the laceleaf's cascading skirt.
  bow(rear, 5.47, 0.035, -3.07, [
    [-1.704,1.217,-0.778,0.029],[-1.862,1.078,-0.567,0.024],[-2.052,1.106,-0.539,0.021],
    [-2.214,1.309,-0.595,0.019],[-2.506,1.317,-0.655,0.014],[-2.807,1.476,-0.765,0.009],
  ], 0.86);
  bow(low, 4.78, 0.045, -1.18, [
    [0.935,1.452,-0.973,0.041],[0.904,1.618,-1.191,0.032],[1.032,1.821,-1.486,0.029],
    [1.217,1.918,-1.806,0.024],[1.264,2.064,-2.031,0.019],[1.397,2.212,-2.341,0.015],
  ], 0.94);
  bow(left, 7.26, 0.041, 2.58, [
    [-1.198,2.478,1.159,0.037],[-1.453,2.566,1.228,0.033],[-1.534,2.448,1.496,0.028],
    [-1.65,2.205,1.723,0.023],[-1.856,2.179,1.828,0.017],[-1.969,2.06,1.939,0.013],
  ], 0.85);
  bow(high, 4.38, 0.027, -0.603, [
    [1.948,2.681,-0.183,0.025],[2.058,2.45,-0.373,0.021],[2.286,2.372,-0.448,0.019],
    [2.367,2.283,-0.623,0.017],[2.54,2.144,-0.719,0.014],[2.708,2.172,-0.884,0.01],
  ], 0.75);
  roots(tree, trunk, 1.78, 0.22, 1.36, 10);
  laceleafFoot(tree, trunk);
  crown(tree, axes, 'maple');
  shadeBranches(tree);
}

// Profile pairs are height and equivalent radius. The leader may move laterally
// but is always a continuous piece of wood between changes in dominance.
export function leader(tree, profile, sway, knots) {
  const rnd = tree.rng(89);
  const k = rnd(0, TAU), a = rnd(-1, 1), b = rnd(-1, 1);
  const last = profile[profile.length - 1][0];
  const path = profile.map(([y, r]) => {
    const t = Math.max(y / last, 0);
    const x = sway * t * (sin(t * 6.4 + k) + a + rnd(-0.13, 0.13));
    const z = sway * t * (cos(t * 7.6 + k) + b + rnd(-0.1, 0.1));
    return [x, y, z, r];
  });
  return tree.axis(null, 0, path, 0, { duration: 0.29, knots });
}

function support(tree, stem, index, id, thick, birth, reach = 1) {
  const p = point(stem, index);
  const rnd = tree.rng(id);
  const vector = new V(rnd(-0.85, 0.85), 0, rnd(-0.85, 0.85));
  const path = [];
  const phase = rnd(0, TAU);
  for (let i = 1; i <= 9; i++) {
    const u = i / 9;
    const a = u * TAU * 1.66 + phase;
    const wave = sin(u * Math.PI) * thick;
    const x = p.x + vector.x * u + cos(a) * wave;
    const z = p.z + vector.z * u + sin(a) * wave;
    const r = thick * (0.81 + Math.pow(1 - u, 4) * 0.75 + Math.pow(u, 6) * 1.35);
    path.push([x, mix(p.y, -thick, u * reach), z, reach === 1 ? r : r * (1.04 - u)]);
  }
  const prop = tree.axis(stem, index, path, thick * 1.45, {
    kind: 'prop', order: 1, id, birth, duration: 0.32, anchored: reach === 1,
  });
  if (tree.lod || reach !== 1 || thick < 0.14) return;
  // Once a prop reaches the soil its base lays down lateral buttresses.
  // Older props can become independent, load-bearing trunks.
  const origin = point(prop, 8.34);
  for (let i = 0; i < 3; i++) {
    const theta = phase + i * TAU / 3 + rnd(-0.41, 0.41);
    const len = thick * rnd(3.4, 6.4);
    const base = thick * rnd(0.55, 0.92);
    const root = [];
    for (let k = 1; k <= 5; k++) {
      const u = k / 5, angle = theta + 0.37 * Math.sin(u * 5 + i);
      const y = origin.y * (1 - u) ** 3 - base * u * u;
      root.push([origin.x + Math.cos(angle) * len * u, y,
        origin.z + Math.sin(angle) * len * u, base * (1.06 - u)]);
    }
    tree.axis(prop, 8.34, root, base, {
      kind: 'root', order: 0, id: 500000 + id * 10 + i,
      birth: birth + 0.315, duration: 0.104,
    });
  }
}

export function banyan(tree) {
  if (tree.inGrove && tree.biome === 'banyan') return crown(tree, groveBanyan(tree, leader, limb), 'banyan');
  const trunk = leader(tree, [
    [-0.58,2.24],[0.28,1.93],[1.4,1.57],[2.66,1.36],[3.72,1.4],[4.94,1.27],
    [6.1,1.14],[7.34,0.97],[8.61,0.78],[9.99,0.62],[11.16,0.36],[12.1,0.17],
  ], 1.38, [[4.7,-0.34,0.39],[2.45,0.11,0.61]]);
  const axes = [];
  const rnd = tree.rng(72), phase = rnd(0, TAU);
  for (let j = 0; j < 17; j++) {
    const t = j / 16;
    const a = j * golden + phase + rnd(-0.19, 0.19);
    const at = 4.25 + t * 6.37;
    const len = rnd(9.3, 13.8) * (1 - 0.72 * t * t);
    const stem = limb(tree, trunk, at, a, len, rnd(2.1, 4.2), (0.79 - t * 0.62) * rnd(0.82, 1.14), {
      id: 2 + j, steps: 9, arch: rnd(-1.07, 0.84), birth: 0.061 + t * 0.097, duration: 0.31,
      taper: 0.19, twist: 0.76,
    });
    axes.push([stem, a, rnd(0.77, 1.04)]);
    if (j > 12) continue;
    for (let k = 0; k < 3; k++) {
      const r = [0.292, 0.426, 0.164][k] * rnd(0.54, 1.17);
      const u = [5.38, 2.53, 7.48][k] + rnd(-0.65, 0.65);
      if (k && tree.lod === 2) continue;
      const time = 0.21 + 0.044 * u;
      const base = 23000 + j * 100 + k * 10;
      support(tree, stem, u, base, r, time);
      if (tree.lod === 0) {
        const fringe = tree.rng(base + 1);
        for (let m = 1; m <= 4; m++) {
          support(tree, stem, u + fringe(-0.67, 0.67), base + m, r * fringe(0.05, 0.32),
            time + fringe(0.02, 0.126), m === 1 ? 1 : fringe(0.27, 0.94));
        }
      }
    }
  }
  roots(tree, trunk, 2, 1.86, 6.43, 13);
  crown(tree, axes, 'banyan');
  dressBanyan(tree);
}

export function baobab(tree) {
  const trunk = leader(tree, [
    [-0.81,4.34],[0.45,3.91],[1.3,3.64],[2.48,3.42],[4.78,3.25],[6.91,3.07],
    [8.67,2.92],[10.11,2.56],[11.21,2.24],[12.18,1.89],[13.42,1.14],[14.36,0.71],[15.52,0.36],
  ], 0.84, [[1.88,0.38,0.49],[3.38,-0.87,0.28],[7.01,0.54,0.22]]);
  const rnd = tree.rng(34), phase = rnd(0, TAU);
  const axes = [];
  for (let j = 0; j < 14; j++) {
    const t = j / 13;
    const at = 6.01 + 5.42 * t;
    const a = phase + j * golden + rnd(-0.24, 0.24);
    const len = rnd(6.6, 9.9) * (1 - 0.71 * t * t);
    const r = rnd(0.76, 1.29) * (1 - 0.58 * t);
    const stem = limb(tree, trunk, at, a, len, rnd(4.14, 7.43), r, {
      id: 2 + j, steps: 7, arch: -len * rnd(0.064, 0.25), birth: 0.12 + 0.043 * t, duration: 0.29,
    });
    axes.push([stem, a, rnd(0.83, 1.27)]);
  }
  roots(tree, trunk, 1.77, 2.31, 8.64, 9);
  crown(tree, axes, 'baobab');
}

export function pine(tree) {
  if (tree.biome === 'maple' && tree.lod === 2) return forestPine(tree, leader, limb);
  const trunk = leader(tree, [
    [-0.32,0.81],[0.19,0.69],[0.96,0.52],[1.91,0.46],[2.73,0.44],[3.54,0.432],
    [4.41,0.39],[5.36,0.36],[6.07,0.32],[6.91,0.29],[7.86,0.25],[8.52,0.207],
    [9.23,0.17],[9.9,0.142],[10.42,0.096],[10.88,0.052],[11.22,0.031],
  ], 1.72, [[3.5,-0.13,0.38],[7.72,0.42,0.35]]);
  const axes = [[trunk, 0.87, 0.83]];
  const rnd = tree.rng(789), phase = rnd(0, TAU);
  for (let j = 0; j < 15; j++) {
    const t = j / 14;
    const at = 4.34 + t * 10.73;
    const a = phase + j * golden + rnd(-0.23, 0.23);
    const len = rnd(4.7, 6.35) * (1 - 0.68 * t * t);
    const r = radius(trunk, at) * rnd(0.46, 0.72);
    const stem = limb(tree, trunk, at, a, len, rnd(-1.14, 0.23), r, {
      id: 2 + j, steps: 8, arch: rnd(-0.72, 0.18), birth: 0.068 + t * 0.087, duration: 0.28, twist: 0.87,
    });
    axes.push([stem, a, 1.17 - t * 0.28]);
  }
  if (!tree.biome) coastalPine(tree, trunk, axes);
  roots(tree, trunk, 1.62, 0.66, 3.19, 9);
  crown(tree, axes, 'pine');
  if (tree.inGrove) grovePine(tree);
}

export function willow(tree) {
  const trunk = leader(tree, [
    [-0.37,1.23],[0.22,1.02],[0.95,0.86],[1.69,0.74],[2.53,0.72],[3.41,0.64],
    [4.39,0.54],[5.37,0.43],[6.48,0.34],[7.58,0.31],[8.86,0.21],[9.95,0.16],
    [10.85,0.11],[11.89,0.069],[12.72,0.032],
  ], 1.07, [[2.94,0.2,0.41],[5.36,-1.2,0.3]]);
  const axes = [[trunk, 1.63, 1.08]];
  const rnd = tree.rng(49), phase = rnd(0, TAU);
  for (let j = 0; j < 17; j++) {
    const t = j / 16;
    const at = 3.32 + t * 8.22;
    const a = phase + j * golden + rnd(-0.21, 0.21);
    const len = rnd(4.72, 6.39) * (1 - 0.55 * t * t);
    const r = radius(trunk, at) * rnd(0.48, 0.69);
    const stem = limb(tree, trunk, at, a, len, 4.51 - t * 2.33 + rnd(-0.96, 0.97), r, {
      id: 2 + j, steps: 7, arch: len * rnd(0.22, 0.47), birth: 0.053 + t * 0.094, duration: 0.25, twist: 0.54,
    });
    axes.push([stem, a, rnd(0.86, 1.09)]);
  }
  roots(tree, trunk, 1.87, 0.92, 4, 11);
  crown(tree, axes, 'willow');
  if (tree.lod < 2 && !tree.biome) willowCurtain(tree);
  if (tree.inGrove && tree.biome === 'willow') riverWillow(tree);
}
