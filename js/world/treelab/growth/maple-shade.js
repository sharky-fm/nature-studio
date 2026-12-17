import { V, point, radius, mix } from './core.js';

// Inside a laceleaf canopy the old lateral shoots retain short forks and
// spurs while a few thin leaders descend through the gaps toward light.
// Their independent IDs keep the established foliage and editing sites fixed.
const skirts = [
  // Supporting limb, fork, heading, reach, drop, base radius
  [5, 4.31, 2.69, .79, .38, .024], [5, 7.53, 3.19, .82, .41, .018],
  [5, 9.69, 2.56, .83, .4, .017], [6, 2.87, 2.38, .61, .66, .016],
  [7, 3.71, 3.5, .74, .59, .017], [8, 2.26, -2.61, .83, .49, .021],
  [8, 6.33, 3.35, .85, .51, .015], [9, 3.29, -2.4, .77, .63, .014],
  [2, 6.43, -.57, .88, .39, .024], [2, 9.47, .27, .84, .64, .017],
  [3, 3.25, .94, .66, .36, .014], [4, 4.13, -2.76, .68, .38, .015],
  [10, 3.8, -.56, .98, .64, .024], [10, 5.68, .23, .7, .77, .017],
  [11, 2.03, -.18, .69, .58, .016], [11, 4.85, .17, .85, .51, .014],
  [12, 4.63, -.59, 1.06, .71, .019], [13, 2.76, -.62, .66, .43, .013],
  [14, 4.25, 2.74, .82, .38, .015], [15, 3.38, -1.22, .79, .49, .017],
  [17, 3.27, -2.78, .84, .41, .014], [18, 2.55, -.68, .63, .53, .014],
  [19, 3.11, 2.79, .74, .56, .015], [20, 3.62, .82, .88, .57, .012],
  [3, 2.54, .76, .69, .74, .025], [17, 2.79, 2.72, .62, .44, .015],
  [7, 3.23, 2.71, .64, .33, .015],
];

export function shadeBranches(tree, positions = skirts) {
  if (tree.lod || tree.inGrove) return;
  const byId = new Map(tree.axes.map(b => [b.id, b]));
  const { cos, sin } = Math;
  const startId = 47000;
  function spray(parent, at, id, a, reach, drop, r, steps, birth, leaves, depth) {
    const rng = tree.rng(id ^ 0x7838), path = [];
    const start = point(parent, at);
    const side = new V(-sin(a), 0, cos(a));
    const arch = rng(-.024,.175) * reach;
    const elbow = rng(.36, .67), twist = rng(-.25,.24) * reach;
    const plumb = Math.min(drop, Math.max(.09, start.y - .66));
    const waviness = rng(.037,.079) * reach;
    const phase = rng(0, 6.28);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, wave = sin(t * Math.PI);
      const d = reach * (t + .096 * sin(t * 4.7) * wave);
      const p = start.clone().add(new V(d * cos(a), 0, d * sin(a)));
      p.addScaledVector(side, wave * twist + waviness * sin(phase+i*1.48) + rng(-.036,.036) * reach);
      const weight = mix(t * t, t, elbow);
      p.y += wave * arch - plumb * weight + sin(i * 1.69) * waviness + rng(-.035,.035)*reach;
      if (i === steps) p.y += .069 * reach;
      const rad = mix(r, depth === 2 ? .00124 : .00231, t) * (1 + .073 * cos(i*1.23));
      path.push([p.x, p.y, p.z, rad]);
    }
    if (tree.gardenMaple && depth < 2) {
      // A new spur turns in the direction of its first bud. Limit the
      // tightest reversals so the inside of the elbow remains open.
      const v = new V(), w = new V();
      for (let k = 1; k + 1 < path.length; k++) {
        const a = path[k - 1], b = path[k], c = path[k + 1];
        v.set(b[0]-a[0], b[1]-a[1], b[2]-a[2]).normalize();
        w.set(c[0]-b[0], c[1]-b[1], c[2]-b[2]).normalize();
        const amount = Math.max(0, .094 - v.dot(w) * .31);
        for (let i = 0; i < 3; i++) b[i] = mix(b[i], (a[i] + c[i]) * .5, amount);
      }
    }
    const axis = tree.axis(parent, at, path, r, {
      id, order: depth === 0 ? 3 : 4, birth, duration: .159,
      leaves, strength: .43,
    });
    axis.shade = true;
    return axis;
  }
  for (let i = 0; i < positions.length; i++) {
    const [anchor, at, heading, reach, drop, base] = positions[i];
    const parent = byId.get(anchor), id = startId + i * 12;
    const rng = tree.rng(id);
    const a = heading + rng(-.12,.15);
    const r = Math.min(base, radius(parent, at) * .68);
    const birth = rng(.338,.502);
    const stem = spray(parent, at, id, a, reach, drop, r, 8, birth, 1, 0);
    for (let j = 0; j < 3; j++) {
      const sign = j % 2 === 0 ? 1 : -1;
      const u = 2.06 + j * 1.96 + rng(-.35,.49);
      const side = a + sign * rng(.48,1.37);
      const rank = id + 1 + j*3;
      const dt = birth + .076 + .016*j;
      const twig = spray(stem,u,rank,side,reach*rng(.34,.61),rng(.05,.29),
        radius(stem,u)*.634, 4,dt,j ? 1 : 0, 1);
      const v = rng(1.4, 2.74);
      spray(twig,v,rank+1,side-sign*rng(.58,1.13),rng(.112,.23),
        rng(-.047,.127),radius(twig,v)*.64, 3,dt+.081,0,2);
    }
  }
}
