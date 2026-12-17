// A zip line and a Tarzan swing between two trees (2026-12-17): the cable they hang from, and what each costs the trees.
// The rules only: no page, no meshes, runs in plain node (js/design-core.js scores with it, js/move/zip.js rides it).
//
//   const C = cableOf(P1, P2, sagPct)        P1 the high end, P2 the low end (three's Vector3) → the cable
//   C.at(u, out)                             the point at u (0 at P1, 1 at P2), sagging in a parabola
//   C.grade(u)                               how much it falls per metre along it there (positive: downhill toward P2)
//   C.nearest(p)                             → { u, d }: the point of it nearest to p, and how far
//   zipOption(A, B, p, P1, P2)                the item as js/th-model.js options are, for scoreOption and the card
//   tarzanGeo(A, B, p, ground)                the swing plane of a Tarzan rope: the same shape as js/design-core.js swingGeo
//   dockOf(geo, L, floorAt)                   where on a floor by the first tree the rope's end is handed over: the start
//
// Units: metres, newtons, three's frame (x east, y up, z south). The trees are js/th-model.js models (root, dbh).
import * as THREE from 'three';
import * as TH from '../th-model.js';

// ---------------------------------------------------------------- the numbers
export const ZIPLINE = {
  hang: 2.25, // m: from the cable to his feet when he hangs from the trolley (js/move/zip.js); the cable is this high over the start floor
  riderKg: 100, // kg: rider and harness, for the pull on the trees
  cableKgM: 0.5, // kg per metre of a 12 mm steel cable
  cableCapN: 60000, // N: what a 12 mm cable holds (breaking load over a safety factor of about 2)
  sagMin: 1.5, // %: tighter than this the pull on the trees grows fast
  steep: 0.22, // grade over which it gets too fast without a brake block
};
const G = 9.81;

// ---------------------------------------------------------------- the cable
export function cableOf(P1, P2, sagPct) {
  const L = P1.distanceTo(P2),
    sag = (sagPct / 100) * L,
    dx = P2.x - P1.x,
    dy = P2.y - P1.y,
    dz = P2.z - P1.z,
    flat = Math.hypot(dx, dz) || 1;
  const at = (u, o = new THREE.Vector3()) => o.set(P1.x + dx * u, P1.y + dy * u - sag * 4 * u * (1 - u), P1.z + dz * u);
  // the fall per metre along the cable at u (the slope of its parabola, as the trolley feels it)
  const grade = (u) => -(dy - sag * 4 * (1 - 2 * u)) / L;
  const Q = new THREE.Vector3();
  function nearest(p) {
    let best = 0,
      bd = Infinity;
    for (let i = 0; i <= 48; i++) {
      const d = at(i / 48, Q).distanceToSquared(p);
      if (d < bd) {
        bd = d;
        best = i / 48;
      }
    }
    let h = 1 / 48;
    for (let k = 0; k < 12; k++) {
      h /= 2;
      for (const u of [best - h, best + h]) {
        if (u < 0 || u > 1) continue;
        const d = at(u, Q).distanceToSquared(p);
        if (d < bd) {
          bd = d;
          best = u;
        }
      }
    }
    return { u: best, d: Math.sqrt(bd) };
  }
  return { P1, P2, L, sag, sagPct, at, grade, nearest, dir: new THREE.Vector3(dx / flat, 0, dz / flat) };
}

// the pull on the trees of a cable of span D sagging `sag`, carrying `W` newtons in its middle and its own weight
function pull(D, sag, W, perM) {
  const Hf = (W * D) / (4 * sag) + (perM * D * D) / (8 * sag);
  return { Hf, T: Math.hypot(Hf, W / 2 + (perM * D) / 2) };
}

// ---------------------------------------------------------------- the zip line as an item
// P1, P2: where the cable meets the first and the second trunk
export function zipOption(A, B, p, P1, P2) {
  const D = Math.hypot(P2.x - P1.x, P2.z - P1.z),
    drop = P1.y - P2.y,
    sag = Math.max(0.05, (p.sagPct / 100) * D),
    { Hf, T } = pull(D, sag, ZIPLINE.riderKg * G * 1.6, ZIPLINE.cableKgM * G),
    grade = drop / Math.max(1, D),
    warn = [];
  if (drop < 0) warn.push('the second end is higher than the first: one would ride it backwards. Swap the trees');
  else if (grade < 0.03) warn.push(`it falls only ${(grade * 100).toFixed(1)} %: a rider stops before the end`);
  if (grade > ZIPLINE.steep)
    warn.push(`it falls ${(grade * 100).toFixed(0)} %: fast. A spring brake block at the end, and gloves`);
  if (p.sagPct < ZIPLINE.sagMin) warn.push('a tight cable multiplies the pull on both trunks');
  if (T > ZIPLINE.cableCapN) warn.push('the pull is more than a 12 mm cable should carry: more sag, or a shorter line');
  const yB = P2.y - B.root.position.y;
  return {
    kind: 'zipline',
    name: 'Zip line',
    sub: `${TH.fmt(D)} m long, from ${TH.fmt(P1.y - A.root.position.y)} m on the first tree to ${TH.fmt(yB)} m on the second, falls ${(grade * 100).toFixed(0)} %, ${TH.fmt(p.sagPct, 1)} % sag; tree-saver slings both ends.`,
    attach: [
      { kind: 'sling', tree: A, y: P1.y - A.root.position.y, load: T, th: Math.atan2(P2.x - P1.x, P2.z - P1.z) },
      { kind: 'sling', tree: B, y: yB, load: T, th: Math.atan2(P1.x - P2.x, P1.z - P2.z) },
    ],
    lateral: [
      [A, { y: P1.y - A.root.position.y, H: Hf }],
      [B, { y: yB, H: Hf }],
    ],
    limbLoads: [],
    tabs: 0,
    swayOk: true,
    girdle: true,
    temporary: false,
    gapCm: 99,
    opaqueM2: D * 0.01,
    occupancy: 1,
    stagingM2: 6,
    buildDays: 2,
    weightKg: ZIPLINE.cableKgM * D + 25,
    cost: [600 + 18 * D, 1600 + 40 * D],
    setupMin: 2 * 8 * 60,
    difficulty: 4,
    y: P1.y - A.root.position.y,
    D,
    sag,
    grade,
    Hf,
    T,
    warn,
  };
}
// where a zip line meets its trees: on the side of each trunk that faces the other, at its height over that tree's foot
export function zipEnds(A, B, p) {
  const a = A.root.position,
    b = B.root.position,
    th = Math.atan2(b.x - a.x, b.z - a.z);
  return [TH.trunkWorld(A, p.y, th, 0.05), TH.trunkWorld(B, p.y2, th + Math.PI, 0.05)];
}

// ---------------------------------------------------------------- the Tarzan swing
// The cable runs level from the first tree to the second at p.y over the first one's foot; the rope hangs from it at p.f of the way
// and swings along it. → the swing plane as js/design-core.js swingGeo has it, and the cable
export function tarzanGeo(A, B, p, ground) {
  const a = A.root.position,
    b = B.root.position,
    th = Math.atan2(b.x - a.x, b.z - a.z),
    P1 = TH.trunkWorld(A, p.y, th, 0.05),
    P2 = TH.trunkWorld(B, a.y + p.y - b.y, th + Math.PI, 0.05),
    cable = cableOf(P1, P2, 1.5),
    anchor = cable.at(p.f),
    s = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize(),
    O = { x: anchor.x, z: anchor.z };
  // only the far trunk: the first one stands behind the floor he swings off, and a body that starts along the rope would lie in it
  const trunkDist = (x, y) => Math.hypot(O.x + s.x * x - b.x, O.z + s.z * x - b.z) - TH.trunkRadius(B, y - b.y);
  return {
    O,
    s,
    ya: anchor.y,
    anchor,
    ground: (x) => ground(O.x + s.x * x, O.z + s.z * x),
    trunkDist,
    treeTop: Math.min(a.y + A.H, b.y + B.H),
    lever: 0.3,
    W: (x, y) => new THREE.Vector3(O.x + s.x * x, y, O.z + s.z * x),
    cable,
  };
}
// The cable of a Tarzan swing as an item (a level line with a rider swinging under it)
export function tarzanOption(A, B, p, geo) {
  const D = Math.hypot(geo.cable.P2.x - geo.cable.P1.x, geo.cable.P2.z - geo.cable.P1.z),
    sag = Math.max(0.05, 0.015 * D),
    { Hf, T } = pull(D, sag, p.massKg * G * 3, ZIPLINE.cableKgM * G),
    y = p.y,
    yB = geo.cable.P2.y - B.root.position.y,
    warn = [];
  if (T > ZIPLINE.cableCapN) warn.push('the pull is more than a 12 mm cable should carry: a shorter span');
  return {
    kind: 'tarzan',
    name: 'Tarzan swing',
    sub: `A ${TH.fmt(p.rope)} m rope from a steel cable ${TH.fmt(D)} m long at ${TH.fmt(y)} m, ${Math.round(p.f * 100)} % of the way to the second tree.`,
    attach: [
      { kind: 'sling', tree: A, y, load: T, th: Math.atan2(geo.s.x, geo.s.z) },
      { kind: 'sling', tree: B, y: yB, load: T, th: Math.atan2(-geo.s.x, -geo.s.z) },
    ],
    lateral: [
      [A, { y, H: Hf }],
      [B, { y: yB, H: Hf }],
    ],
    limbLoads: [],
    tabs: 0,
    swayOk: true,
    girdle: true,
    temporary: false,
    gapCm: 99,
    opaqueM2: 0.1,
    occupancy: 1,
    stagingM2: 4,
    buildDays: 1,
    weightKg: ZIPLINE.cableKgM * D + 12,
    cost: [500 + 15 * D, 1300 + 30 * D],
    setupMin: 8 * 60,
    difficulty: 3,
    y,
    D,
    Hf,
    T,
    warn,
  };
}
// Swing Lab's rows for a rope from a cable: the cable instead of the limb, then the same clearances, g and landing
export function cableVerdict(res, M) {
  const rows = [],
    F = Math.max(3 * M * G, res.peakT || 0),
    util = F / 20000;
  rows.push({
    lvl: util < 0.6 ? 'ok' : util < 1 ? 'warn' : 'bad',
    t: `Rope and its shackle at ${(util * 100).toFixed(0)}% of 20 kN`,
    d: `Design load ${(F / 1000).toFixed(2)} kN on the cable's swivel.`,
  });
  const tr = res.minTrunk;
  rows.push({
    lvl: res.trunkHit ? 'bad' : tr === Infinity ? 'ok' : tr < 0.25 ? 'bad' : tr < 0.6 ? 'warn' : 'ok',
    t: res.trunkHit
      ? 'The rider hits a trunk'
      : `Closest to the bark: ${tr === Infinity ? 'far' : tr.toFixed(2) + ' m'}`,
    d: 'Checked on every step of one full passive swing.',
  });
  rows.push({
    lvl: res.maxG < 3 ? 'ok' : res.maxG < 5 ? 'warn' : 'bad',
    t: `Peak g on the rider: ${res.maxG.toFixed(1)} g`,
    d: 'Passive swing from the start angle, no pumping.',
  });
  const order = { bad: 3, warn: 2, ok: 1 },
    worst = rows.reduce((w, r) => (order[r.lvl] > order[w] ? r.lvl : w), 'ok');
  return { rows, worst, util };
}

// Where the rope is handed over: the place on a floor by the first tree from which the rope, held at the hands, is just taut.
// floorAt(x, z, maxY) → the height of a floor there (null: none, the ground does not count). → { x, y (the floor), z, h (m from the
// anchor, toward the first tree) } or null
export function dockOf(geo, L, floorAt, reach = 1.95) {
  let best = null;
  for (let h = 0.6; h <= L; h += 0.05) {
    const x = geo.O.x - geo.s.x * h,
      z = geo.O.z - geo.s.z * h,
      y = floorAt(x, z, geo.ya - 1);
    if (y == null) continue;
    const d = Math.hypot(h, geo.ya - (y + reach));
    if (Math.abs(d - L) < 0.12 && (!best || Math.abs(d - L) < best.e)) best = { x, y, z, h, e: Math.abs(d - L) };
  }
  return best;
}
