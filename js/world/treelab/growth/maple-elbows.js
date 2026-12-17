import { V, smooth } from './core.js';

// These old interior laterals have a clear run of wood before the first
// fork. Model their short, uneven growth increments inside that interval.
// The last station precedes the first bud and returns exactly to its line.
// Each record gives the width gain, then stations as (internode, X, Y, Z).
const elbows = {
  3: [.125, [.53, .04, -.047, .041], [1.17, -.014, .054, -.019], [1.78, .017, .036, .015], [2.39]],
  7: [.214, [.64, -.046, .026, .019], [1.05, -.036, .023, -.016],
    [1.63, .016, .022, -.031], [2.16, -.014, .009, .026], [2.58]],
  17: [.48, [.55, -.014, .043, .034], [1.09, .015, -.043, -.019],
    [1.72, .034, -.067, -.042], [2.37, .008, .025, -.013], [2.79]],
  20: [.37, [.61, -.08, -.041, .032], [1.26, .032, -.036, .017],
    [1.89, .059, .056, -.042], [2.57]],
  1100: [.19, [.59, -.042, -.018, .009], [1.21, .073, .016, .046], [1.81]],
  1102: [.29, [.46, -.072, .008, .019], [1.14, -.105, .048, -.019], [1.71]],
  2200: [.32, [.45, -.012, -.031, .013], [1.06, .019, .026, -.012], [1.59]],
  2600: [.42, [.53, -.058, .006, -.04], [1.13, -.031, .025, -.013],
    [1.56, .054, .023, .028], [2.02]],
};

export function mapleElbow(axis) {
  if (!axis.cut && !axis.regrowth && axis.kind === 'branch') return elbows[axis.id];
}

export function shapeElbow(axis, curve, tree) {
  const { points, radii } = axis;
  const length = curve.at(-1)[0];
  const free = smooth(((axis.extent ?? points.length - 1) - length) * .73);
  const maturity = smooth((tree.age - .17) / .49);
  const growth = Math.min(1.2, radii[0] * 47) * free * maturity;
  const controls = [new V()], steps = [0];
  const dir = new V();
  for (let i = 1; i < curve.length; i++) {
    const [q, x = 0, y = 0, z = 0] = curve[i];
    const j = Math.min(Math.floor(q), points.length - 2);
    dir.subVectors(points[j + 1], points[j]);
    const d = dir.length();
    dir.normalize();
    // Bend across the axis. This preserves the direction of extension and
    // avoids pushing adjacent cambium rings through a short internode.
    const v = new V(x, y, z);
    v.addScaledVector(dir, -dir.dot(v)).multiplyScalar(growth).clampLength(0, d * .286);
    controls.push(v);
    steps.push(q);
  }
  function offset(q, center) {
    if (q <= 0 || q >= length) return center;
    let i = 1;
    while (q > steps[i]) i++;
    const t = smooth((q - steps[i - 1]) / (steps[i] - steps[i - 1]));
    return center.addScaledVector(controls[i - 1], 1 - t).addScaledVector(controls[i], t);
  }
  function width(q) {
    const broad = smooth(q * 1.6) * (1 - smooth((q - 2.43) / 2.35));
    return 1 + broad * growth * (curve[0] + .103 * Math.sin(q * 6.3 + axis.id));
  }
  return { offset, width };
}
