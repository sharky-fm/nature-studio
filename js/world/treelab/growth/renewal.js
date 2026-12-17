import { V, TAU, clamp, smooth, hash, random, point } from './core.js';

// A cut carries an existing, stable axis ID. Its new axes use a separate
// range of exact Float32 integers, independent of pruning order and seed.
const SHOOT_IDS = 6000000;
const UP = new V(0, 1, 0);
const ACROSS = new V(1, 0, 0);

export function cutSites(tree) {
  if (tree.species !== 'maple') return [];
  const live = new Map(tree.branches.map(b => [b.id, b]));
  return tree.branches.filter(b => {
    if (!b.cut || b.healed || b.regrowth || b.order < 1 || b.order > 3) return false;
    const p = live.get(b.parentId);
    return p && (p.kind === 'branch' || p.kind === 'trunk') && b.radii.at(-1) > .003 &&
      b.points.at(-1).distanceToSquared(b.points.at(-2)) > 1e-8;
  });
}

export function regrowthCandidates(tree) {
  return cutSites(tree).map(branch => branch.id);
}

function transverse(tangent) {
  const ref = Math.abs(tangent.y) < .91 ? UP : ACROSS;
  return ref.clone().addScaledVector(tangent, -ref.dot(tangent)).normalize();
}

function newAxis(stump, id, parent, at, radius, phase, start, span) {
  const leader = parent === stump;
  return {
    id, parentId: parent.id, at, kind: 'branch', order: leader ? 2 : 3,
    points: [point(parent, at)], radii: [radius], cut: false,
    // The first clock follows the entire tree. The local clock only runs
    // during the short animation after a pruning action.
    birth: Math.min(.895, stump.birth + stump.duration + .14 + start * .23),
    duration: span * .23, regrowth: stump.id, opening: start, span,
    phase, leaves: 0, stride: 1, strength: 1, anchored: false,
  };
}

function elongate(axis, heading, target, count, length, rnd) {
  const { points, radii } = axis;
  const sway = transverse(target).applyAxisAngle(target, TAU * axis.phase);
  const side = new V().crossVectors(target, sway);
  const arch = rnd(.17, .42), skew = rnd(-.24, .24);
  const direction = new V();
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    // A slight stagger at the opposite nodes carries through to the next
    // pair of petioles. The tip turns into the light after the first flush.
    const angle = i * Math.PI * .5;
    direction.lerpVectors(heading, target, smooth(.82 * t + .18));
    direction.addScaledVector(sway, skew * Math.sin(Math.PI*t) + .125 * Math.sin(angle));
    direction.addScaledVector(side, .117 * Math.cos(angle));
    direction.y += arch * (t - .39);
    const step = length / count * rnd(.88, 1.12) * (1.23 - .46*t);
    points.push(points.at(-1).clone().addScaledVector(direction.normalize(), step));
    radii.push(radii[0] * (.115 + .79 * (1 - t) ** .84));
  }
  axis.extent = points.length - 1;
  axis.leaves = count;
}

function design(tree, stump) {
  const axes = [];
  const rnd = random(hash(hash(tree.seed) ^ stump.id ^ 0x7c153f));
  const end = stump.points.length - 1, tip = stump.points[end];
  const forward = tip.clone().sub(stump.points[end - 1]);
  const chord = forward.length(), radius = stump.radii[end];
  forward.normalize();
  const angle = rnd(.69, 1.19) * (rnd() < .5 ? -1 : 1);
  const radial = transverse(forward).applyAxisAngle(forward, angle);
  const light = new V(tip.x, .72, tip.z).normalize();
  const length = (.228 + .61 * (1 - Math.exp(-radius * 24))) * rnd(.91, 1.09);
  const basal = Math.min(.0142, .31 * radius + .00037);
  const first = SHOOT_IDS + 16 * stump.id;
  const count = radius > .006 ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const id = first + i*8;
    const n = Math.min(8, 4 + Math.round(length * 4) - i);
    const at = end - Math.min(.85, (i ? .44 : .32) * radius / chord);
    const lead = newAxis(stump, id, stump, at, basal * (i ? .74 : 1), rnd(), i ? .137 : .009, i ? .642 : .68);
    const ray = radial.clone().applyAxisAngle(forward, i ? Math.PI + rnd(-.21, .21) : 0);
    // The first, leafless section travels from the centreline through
    // surviving bark below the cut. New wood never erupts from the face.
    const base = lead.points[0].clone();
    lead.points.push(base.addScaledVector(ray, 1.43 * radius).addScaledVector(forward, .085 * radius));
    lead.radii.push(lead.radii[0] * .937);
    const emergence = ray.clone().multiplyScalar(.81).addScaledVector(forward, .62).addScaledVector(UP, .19).normalize();
    const aim = UP.clone().multiplyScalar(i ? .84 : 1.05).addScaledVector(forward, .32)
      .addScaledVector(ray, i ? .5 : .32).addScaledVector(light, .32).normalize();
    elongate(lead, emergence, aim, n, length * (i ? .72 : 1), rnd);
    axes.push(lead);
    if (radius <= .005) continue;
    const branches = Math.min(i ? 2 : 3, n - 2);
    for (let j = 0; j < branches; j++) {
      const station = Math.round(2 + j * (n - 2) / Math.max(1, branches - 1));
      const tangent = lead.points[station+1].clone().sub(lead.points[station-1]).normalize();
      const twist = TAU * lead.phase + Math.PI * .5 * station + (j & 1 ? Math.PI : 0);
      const side = transverse(tangent).applyAxisAngle(tangent, twist);
      const heading = tangent.clone().addScaledVector(side, rnd(.86, 1.5)).normalize();
      const turn = heading.clone().addScaledVector(UP, rnd(.23, .64)).addScaledVector(light, .31).normalize();
      const start = lead.opening + lead.span * station / lead.extent + rnd(.055, .13);
      const twig = newAxis(stump, id + 1 + j, lead, station, .49 * lead.radii[station],
        rnd(), start, Math.min(.937 - start, rnd(.215,.328)));
      elongate(twig, heading, turn, j === 0 ? 4 : 3, length * rnd(.22,.44), rnd);
      axes.push(twig);
    }
  }
  return axes;
}

export function sproutPose(axis, time) {
  const f = clamp((time - axis.opening) / axis.span);
  return f * axis.extent;
}

export function sproutWidth(axis, time, j, extent) {
  const before = extent - j;
  const girth = smooth((time - axis.opening) / (1 - axis.opening));
  return (.53 + .47 * girth) * smooth(before + 1) * smooth(extent * 2) *
    (.28 + .72 * smooth(before + (j === axis.extent ? 1 : .55)));
}

function collect(axis, time, branches, shoots) {
  const extent = sproutPose(axis, time);
  if (extent < .015) return;
  const { points, radii } = axis;
  const end = Math.ceil(extent);
  if (time < 1) {
    if (extent < end) points[end].lerp(points[end-1], end - extent);
    for (let j = 0; j <= end; j++) radii[j] = Math.max(.000018, radii[j] * sproutWidth(axis,time,j,extent));
    points.length = radii.length = end + 1;
  }
  const skip = axis.extent - axis.leaves;
  const first = axis.phase;
  axis.extent = extent;
  branches.push(axis);
  for (let j = skip; j < Math.floor(extent); j++) {
    const nodeIndex = j - skip;
    const phase = (first + nodeIndex*.25 + .009*Math.sin(axis.id+j)) % 1;
    shoots.push({
      a:points[j], b:points[j+1], radius:radii[j], branchId:axis.id, phase,
      regrowth:true, nodeIndex, vigor:axis.order === 2 ? .98 : .86,
    });
  }
}

// Place shoots after the original crown has been sampled. The shoots on
// surviving axes therefore retain their object references and random seeds.
export function renewal(tree, records) {
  const progress = new Map();
  for (const item of records) {
    if (Number.isFinite(item?.t) && item.t > 0) progress.set(item.id, clamp(item.t));
  }
  const cuts = [], branches = [], shoots = [];
  for (const stump of cutSites(tree)) {
    const t = progress.get(stump.id);
    if (!t) continue;
    cuts.push({ stump, t });
    for (const axis of design(tree, stump)) collect(axis, t, branches, shoots);
  }
  return { cuts, branches, shoots };
}
