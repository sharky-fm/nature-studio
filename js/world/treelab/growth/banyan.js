import { TAU, mix, point, radius, smooth } from './core.js';

// The outer grove alternates broad old platforms with younger upright
// figs. Heights are local metres before the gardener's instance transform.
// Columns are bole height, radius, crown reach, leaning and branch count.
const FIGS = [
  [11.8, 1.81, 15.2, 1.42, 18],
  [16.6, .82, 8.8, 1.19, 16],
  [10.7, 1.62, 13.8, 2.84, 17],
  [15.1, .98, 10.8, 1.86, 17],
  [13.6, 1.94, 15.9, 1.18, 17],
  [18.4, .71, 8.32, .97, 16],
  [11.84, 1.86, 14.25, 1.65, 10],
  [14.3, 1.17, 11.02, 2.32, 10],
];
const { sin, cos, exp } = Math;

// Several drops reach the same patch of earth. They gradually fuse on
// their way down, with thin late arrivals still running along the sheath.
function figColumn(tree, axis, at, id, width, drift, secondary, hangs) {
  const rnd = tree.rng(id), start = point(axis, at), far = tree.lod === 2;
  const count = far ? 4 : secondary ? 7 : 9;
  const phi = rnd(0, TAU), bias = rnd(-.61, .61), turn = rnd(-1.56, 1.56);
  const spread = secondary ? drift.width + width : width * .43;
  const rise = hangs ? rnd(.17, .74) : 1;
  const floor = -Math.max(.62, width * 1.6);
  const path = [];
  for (let j = 1; j <= count; j++) {
    const t = j / count, u = t * rise;
    const arc = phi + turn * u + .16 * sin(7 * t + bias);
    const weight = spread * smooth(t * 4.1) * (.96 - .83 * sin(t * Math.PI) ** 2);
    const down = mix(start.y, floor, u);
    const x = mix(start.x, drift.x, u) + cos(arc) * weight;
    const z = mix(start.z, drift.z, u) + sin(arc) * weight;
    const r = width * (hangs ? 1.14 - t : .79 + .77 * (1 - t) ** 5 + 1.47 * t ** 5);
    path.push([x, down, z, r]);
  }
  if (far && !hangs) {
    // The same distant crown sits both uphill and downhill. Continue the
    // lower chord below grade without narrowing its visible flared toe.
    const mid = path[1], end = path[3];
    const extra = (2.64 + end[1]) / (mid[1] - end[1]);
    end[3] += (end[3] - mid[3]) * extra;
    end[1] = -2.64;
  }
  const base = tree.axis(axis, at, path, Math.min(1.09 * width, radius(axis, at) * .48), {
    kind: 'prop', order: 1, id, birth: .29, duration: .32, anchored: !hangs,
  });
  base.fig = secondary ? hangs ? 3 : 2 : 1;
  return base;
}

function figButtresses(tree, trunk, at, phase, count, size, id) {
  const rnd = tree.rng(id), p = point(trunk, at);
  for (let j = 0; j < count; j++) {
    const angle = phase + j * TAU / count + rnd(-.27, .27);
    const width = size * rnd(.32, .64);
    const turn = rnd(-.27, .27), reach = rnd(1.94, 3.4) * size;
    const path = [];
    for (let i = 1; i <= 4; i++) {
      const t = i * .25, a = angle + turn * t + .096 * sin(7 * t);
      const x = p.x + reach * t * cos(a), z = p.z + reach * t * sin(a);
      const y = p.y * (1 - t) ** 3 - size * t * t * .33;
      path.push([x, y, z, width * (1.22 - t)]);
    }
    tree.axis(trunk, at, path, width, {
      kind: 'root', order: 0, id: id + j, birth: .51, duration: .146,
    });
  }
}

export function groveBanyan(tree, leader, limb) {
  const i = tree.groveIndex, tall = i % 2, near = tree.lod === 1;
  const [h, girth, span, lean, n] = FIGS[i];
  const rnd = tree.rng(9218), phase = rnd(0, TAU);
  const trunk = leader(tree, [
    [-.97, 1.51], [.026, 1.31], [.133, 1.14], [.214, 1],
    [.316, 1.05], [.421, .94], [.536, .82], [.636, .701],
    [.727, .56], [.806, .418], [.92, .286], [1, .144],
  ].map(([y,r]) => [y < 0 ? y : y * h, r * girth]), lean);
  trunk.groveWood = 2;
  const scaffolds = [];
  const cluster = [0, 2, 4, 5, 8, 11].map((j,k) =>
    phase + TAU * k / 6 + .21 * sin(i * j + .75) + rnd(-.15, .15));
  for (let j = 0; j < n; j++) {
    const t = j / (n - 1);
    const a = cluster[(j * 5) % 6] + rnd(-.32, .32) + .63 * t;
    const at = (tall ? 4.95 + t * 5.81 : 3.47 + t * 7.33) + rnd(-.18, .18);
    const reach = span * (1 - .628 * t * t) * rnd(.73, 1.15) * (1 + .164 * sin(a + phase));
    const lift = tall ? rnd(2.36, 4.42) - 1.13 * t : rnd(1.08, 3.3) + .87 * t;
    const width = (tall ? .51 : .86) * (1 - t * .678) * rnd(.83, 1.17);
    const axis = limb(tree, trunk, at, a, reach, lift, width, {
      id: 2 + j, steps: near ? 9 : 7, birth: .068 + .139 * t, duration: .29,
      arch: rnd(-.114, .059) * reach, taper: .218, twist: rnd(.58, .9),
    });
    axis.groveWood = j < 3 ? 2 : 1;
    scaffolds.push([axis, a, (tall ? .743 : .994) * rnd(.88, 1.21)]);
    if (t > (tall ? .47 : .773)) continue;
    const max = axis.points.length - 1;
    const pairs = tall ? (j % 3 === 1 ? 2 : 1) : j % 3 ? 2 : 3;
    for (let k = 0; k < pairs; k++) {
      const u = max * ([.442, .743, .213][k] + rnd(-.084, .067));
      const site = point(axis, u), id = 23000 + j * 100 + 10 * k;
      const r = width * (k === 1 ? rnd(.22, .43) : rnd(.44, .76));
      const drift = { x: site.x + rnd(-.79, .79), z: site.z + rnd(-.69, .69), width: r };
      const pillar = figColumn(tree, axis, u, id, r, drift, false, false);
      const chain = near ? (j % 3 ? 2 : 4) : Number(k === 0 && !tall);
      for (let m = 1; m <= chain; m++) {
        const start = u + rnd(-.68, .71);
        figColumn(tree, axis, start, id + m, r * rnd(.094, .44), drift, true, m > 1 && rnd() < .64);
      }
      if (near && r > .26) figButtresses(tree, pillar, 7.42, a, 3, r * 1.14, 500000 + 10 * id);
    }
  }
  if (near) figButtresses(tree, trunk, 2.19, phase, 11, girth, 500);
  return scaffolds;
}

// Old prop roots are under load. The descent is nearly plumb above a
// long eccentric base. Neighbouring roots meet, split apart and sometimes
// meet again, leaving narrow openings between the strands.
function loadColumn(axis, tree) {
  const p = axis.points, r = axis.radii;
  const last = p.length - 1, a = p[0], b = p[last];
  const rnd = tree.rng(axis.id + 51237), angle = rnd(0, TAU), arc = rnd(-1.46, 1.46);
  const width = r[0] / 1.45, bow = width * rnd(-1.27, 1.27);
  const stress = rnd(.617, 1.21), hip = rnd(.166, .513);
  for (let j = 1; j < last; j++) {
    const t = j / last, u = t * (.68 + .32 * t), wave = sin(t * Math.PI);
    const phi = angle + arc * t;
    const x = cos(phi), z = sin(phi);
    const away = wave * (bow + width * .318 * sin(7.6 * t - angle));
    const along = width * wave * (.23 * cos(13.5 * t + angle) + .081 * sin(23 * t));
    p[j].x = mix(a.x, b.x, u) + away * x - along * z;
    p[j].z = mix(a.z, b.z, u) + away * z + along * x;
    r[j] *= mix(1, stress, wave) + .243 * exp(-((t - hip) ** 2) * 121) + wave * .07 * cos(14 * t + angle);
  }
  axis.fig = 1;
}

function secondaryColumn(axis, parent, tree) {
  const p = axis.points, r = axis.radii, a = p[0];
  const rnd = tree.rng(axis.id + 61187);
  const phase = rnd(0, TAU), turn = rnd(-3.47, 3.47);
  const bias = rnd(.29, .71), span = rnd(1.06, 1.54);
  const last = p.length - 1, full = axis.anchored;
  const vertical = Math.max(.3, a.y - p[last].y);
  const coat = full ? rnd(1.04, 1.84) : rnd(.43, .97);
  const start = parent.points[0], end = parent.points[last];
  const separate = !full && rnd() > .28;
  for (let j = 1; j <= last; j++) {
    const t = j / last, u = t * vertical / Math.max(.4, start.y - end.y);
    const mixIn = smooth(t * 4.51);
    const theta = phase + turn * u + .174 * cos(12.1 * t);
    const px = point(parent, Math.min(u, 1) * last);
    const touch = radius(parent, Math.min(u, 1) * last);
    const room = touch * (.61 + span * .54 * (1 - exp(-((u - bias) ** 2) * 67)));
    const x = separate ? a.x + .19 * u * cos(phase) : px.x + cos(theta) * room;
    const z = separate ? a.z + .19 * u * sin(phase) : px.z + sin(theta) * room;
    const wiggle = Math.min(.048, vertical * .021) * mixIn;
    p[j].x = mix(a.x, x, mixIn) + wiggle * sin(14 * t + phase);
    p[j].z = mix(a.z, z, mixIn) + wiggle * cos(11 * t - phase);
    r[j] *= mix(1, coat, mixIn);
  }
  axis.fig = full ? 2 : 3;
}

// A flush of fine aerial roots begins as an uneven copper fringe. Its
// leading strands hang beyond shorter, repeatedly divided rootlets.
function rootSpray(tree, branch, column) {
  const rnd = tree.rng(48971 + column.id), at = column.at;
  if (rnd() > .736) return;
  const host = radius(branch, at);
  const size = rnd(.32, 1.31), drift = rnd(0, TAU);
  const count = Math.round(rnd(4, 9));
  for (let i = 0; i < count; i++) {
    const u = Math.min(branch.points.length - 1, Math.max(.01, at + rnd(-.11, .34) + .715));
    const a = point(branch, u), theta = drift + rnd(-2.68, 2.62);
    const thickness = rnd(.0042, .0132);
    const length = Math.min(a.y * .6, host + size * rnd(.41, 1.22));
    const width = Math.min(.23, length * .38);
    const start = rnd(.387, .692), path = [];
    const shift = rnd(.08, .63);
    for (let j = 1; j <= 5; j++) {
      const t = j * .2, radial = width * t * (.81 + .47 * cos(5.4 * t + theta));
      const sway = width * t * rnd(-.156, .156);
      const x = a.x + cos(theta) * radial + shift * t * width * cos(drift) - sway * sin(theta);
      const z = a.z + sin(theta) * radial + shift * t * width * sin(drift) + sway * cos(theta);
      path.push([x, a.y - length * t, z, thickness * (1.063 - .90 * t)]);
    }
    const thread = tree.axis(branch, u, path, thickness, {
      id: 281000 + (column.id - 23000) * 10 + i, kind: 'prop', order: 1,
      birth: start, duration: .187,
    });
    thread.fig = 4;
  }
}


// Trunk-adjacent roots knit together just outside the old bole. The
// vertical progression follows the parent trunk's own taper and curvature.
function trunkCurtain(tree, trunk, stem) {
  const rnd = tree.rng(8761 + stem.id);
  const base = rnd(.65, 1.79), phase = rnd(0, TAU), torsion = rnd(-.96, .96);
  const group = Math.round(rnd(3.25, 6.4)), spread = rnd(.096, .237);
  const out = point(stem, base), centre = point(trunk, stem.at);
  const azimuth = Math.atan2(out.z - centre.z, out.x - centre.x);
  const span = rnd(.822, 1.15);
  for (let m = 0; m < group; m++) {
    const at = Math.max(.18, base + rnd(-.49, .49)), a = point(stem, at);
    const id = 310400 + stem.id * 10 + m;
    const size = m === 0 ? rnd(.22, .337) : rnd(.042, .175);
    const rows = m ? 11 : 13;
    const angle = azimuth + spread * (m - .42 * group);
    const gap = rnd(-.065, .236), delay = rnd(.29, .57);
    const tilt = rnd(-.405, .405), end = rnd(.78, 1.21);
    const path = [];
    const turn = phase + m * 2.4;
    for (let j = 1; j <= rows; j++) {
      const t = j / rows;
      const y = mix(a.y, -Math.max(.21, size * 1.2), t);
      let k = 0;
      while (k + 2 < trunk.points.length && trunk.points[k + 1].y < y) k++;
      const f = k + (y - trunk.points[k].y) / (trunk.points[k + 1].y - trunk.points[k].y);
      const axis = point(trunk, f), r = radius(trunk, f);
      const contact = smooth(t / delay);
      // Neighbouring drops start apart, become a folded woody sheet
      // halfway down and separate again at the pressure root.
      const phi = angle + torsion * t * (.68 + .32 * t)
        + tilt * sin(t * 4.55) + .073 * sin(t * 11.7 + turn);
      const flare = smooth((t - .81) / .19);
      const push = gap + .096 * cos(9.8 * t + turn) + .14 * cos(4.41 * t + phase);
      const d = r * span + size * .28 + push + flare * (end - .48);
      const x = mix(a.x, axis.x + d * cos(phi), contact);
      const z = mix(a.z, axis.z + d * sin(phi), contact);
      const width = size * (1 + .132 * cos(t * 11.8 + turn) + .026 * sin(t * 32.4) + .81 * flare);
      path.push([x, y, z, width]);
    }
    const column = tree.axis(stem, at, path, Math.min(size * 1.14, radius(stem, at) * .48), {
      id, kind: 'prop', order: 1, birth: .23 + .027 * m + .001 * stem.id,
      duration: rnd(.29, .412), anchored: true,
    });
    column.fig = 2;
    if (!m) {
      column.loaded = true;
      spreadingToe(tree, column, 440000 + stem.id * 10);
    }
  }
}

// Long, slimmer roots meet older load-bearing ones in fluted ribs. Their
// alignment follows the host all the way down, including its basal turn.
function propRibs(tree, stem, pier) {
  const rnd = tree.rng(62861 + pier.id), w = pier.radii[4];
  const n = w > .176 ? Math.ceil(rnd(.82, 3.87)) : rnd() < .37 ? 1 : 0;
  const phase = rnd(0, TAU);
  for (let m = 0; m < n; m++) {
    const at = Math.max(.05, Math.min(8.98, pier.at + rnd(-.52, .48)));
    const a = point(stem, at), heading = phase + 1.61 * m;
    const twist = rnd(-2.54, 2.54), bias = rnd(.06, .5);
    const thickness = w * rnd(.117, .307), count = 12;
    const opening = rnd(.31, .87), flare = rnd(.8, 1.74);
    const trace = [];
    for (let j = 1; j <= count; j++) {
      const t = j / count, u = 9 * t;
      const centre = point(pier, u), width = radius(pier, u);
      const arc = heading + twist * t + bias * cos(9 * t + heading) + .084 * sin(18.1 * t + m);
      const move = smooth(t * 4.2);
      const aperture = exp(-((t - opening) ** 2) * 47);
      const d = width * (.922 + .163 * sin(7 * t + heading) + .55 * aperture + .3 * flare * t ** 6);
      const x = mix(a.x, centre.x + d * cos(arc), move);
      const z = mix(a.z, centre.z + d * sin(arc), move);
      const y = mix(a.y, Math.min(-thickness * 2, pier.points[9].y), t);
      trace.push([x, y, z, thickness * (1.05 + .148 * cos(13 * t + heading) + t ** 6 * flare)]);
    }
    const rib = tree.axis(stem, at, trace, Math.min(thickness * 1.31, radius(stem, at) * .47), {
      id: 376000 + (pier.id - 23000) * 10 + m,
      kind: 'prop', order: 1, birth: pier.birth + .023 * m + .047, duration: .316,
      anchored: true,
    });
    rib.fig = 2;
  }
}

// The leading edge advances outwards as an isolated root takes hold
// below a secondary bough. The shoulder can lean toward the older tree
// for years before its foot has thickened enough to carry a new limb.
function outerPiers(tree) {
  const candidates = [];
  for (const stem of tree.axes) {
    if (stem.kind !== 'branch' || stem.order !== 2) continue;
    const at = 1.58, a = point(stem, at), d = Math.hypot(a.x, a.z), r = radius(stem, at);
    if (d < 9.1 || a.y > 11.8 || r < .067) continue;
    candidates.push({ stem, at, a, d, r });
  }
  const chosen = [];
  for (const phase of [-.19, 2.87, 2.07]) {
    let best = null, score = 0;
    for (const site of candidates) {
      const { a, d, r } = site;
      const aspect = (a.x * cos(phase) + a.z * sin(phase)) / d;
      if (aspect < .77 || chosen.some(p => p.distanceToSquared(a) < 32)) continue;
      const value = d * r * (aspect - .71) * (1.59 - a.y / 13);
      if (value > score) { best = site; score = value; }
    }
    if (!best) continue;
    const { a, stem, at, r, d } = best, id = 24501 + chosen.length;
    chosen.push(a);
    const rnd = tree.rng(61725 + stem.id);
    const w = Math.min(.258, r * rnd(1.28, 1.77)), arc = rnd(-.97, .97);
    const tilt = rnd(-1.09, .62), phase0 = rnd(0, TAU);
    const path = [];
    for (let j = 1; j <= 9; j++) {
      const t = j / 9, wave = sin(t * Math.PI);
      const out = t * tilt + wave * arc;
      const step = wave * sin(8.61 * t + phase0) * .19 + t * arc;
      const x = a.x + (a.x * out - a.z * step) / d;
      const z = a.z + (a.z * out + a.x * step) / d;
      const girth = w * (.79 + .112 * sin(11 * t + phase0) + 1.36 * t ** 5);
      path.push([x, mix(a.y, -.23, t), z, girth]);
    }
    const pier = tree.axis(stem, at, path, r * .43, {
      id, kind: 'prop', order: 1, birth: .46, duration: .372, anchored: true,
    });
    pier.fig = 1;
    propRibs(tree, stem, pier);
    figButtresses(tree, pier, 7.91, phase, 3, w * 1.51, 410000 + 10 * chosen.length);
  }
}

// Beneath a flat bough, nearby runners follow the same small bends.
// A vigorous strand leads each cluster. Some lose the race to the soil,
// leaving fine divided copper tips just beyond the thicker brown cords.
function aerialFringe(tree, stem, site, id) {
  const rnd = tree.rng(id);
  const arms = Math.round(rnd(3, 6)), breadth = rnd(.15, .53);
  const lean = rnd(-.17, .28), phase = rnd(0, TAU);
  const reach = rnd(.52, .84);
  for (let arm = 0; arm < arms; arm++) {
    const leader = site + breadth * (arm / (arms - 1) - .5) * 2;
    const arc = rnd(0, TAU), drag = rnd(-.25, .17);
    const count = Math.round(rnd(2, 4.4));
    const vigour = arm ? rnd(.29, 1.07) : 1.07;
    const sway = rnd(.066, .152);
    for (let i = 0; i < count; i++) {
      const at = leader + rnd(-.074, .088), a = point(stem, at);
      const size = i === 0 ? rnd(.017, .031) : rnd(.006, .015);
      const full = reach * vigour * rnd(.63, 1.17);
      const y = Math.max(1.928 + .21 * sin(3.3 * arm + 1.4 * i + phase), a.y * (1 - full) + .078 * i);
      const length = a.y - y;
      if (length < .37) continue;
      const turn = rnd(-2.2, 2.2), start = rnd(.39, .62);
      const slip = rnd(-.08, .11), trace = [];
      const n = Math.min(12, Math.ceil(5 + length * 1.24));
      for (let j = 1; j <= n; j++) {
        const t = j / n, f = smooth(t * 5.2);
        const w = arc + t * 1.9 + .37 * sin(7.85 * t + phase);
        const x = a.x + lean * t + f * (drag * cos(w) + sway * cos(12.1 * t + arc)
          + slip * cos(6.4 * t + turn) + .019 * sin(28.7 * t + turn));
        const z = a.z + f * (drag * sin(w) - sway * sin(8.9 * t + arc)
          + slip * sin(6.4 * t + turn) + .018 * cos(21 * t + turn));
        const r = size * (1.08 + .075 * cos(turn + t * 13.7) - .46 * t - .39 * t ** 7);
        trace.push([x, a.y - length * t, z, r]);
      }
      const thread = tree.axis(stem, at, trace, size, {
        id: id + 10 * arm + i, kind: 'prop', order: 1,
        birth: start + .019 * i, duration: .271,
      });
      thread.fig = i === 0 || size > .011 ? 3 : 4;
    }
  }
}

// The leading edge travels horizontally once a loaded drop touches the
// soil, while later arrivals split off along the sides of its buttress.
function spreadingToe(tree, column, id) {
  const rnd = tree.rng(74011 + id);
  const last = column.points.length - 1;
  const base = column.points[last], facing = Math.atan2(base.z, base.x);
  const angle = facing + rnd(-.64, .22);
  const width = column.radii[last] * rnd(.28, .46);
  const count = Math.round(rnd(1.9, 3.8));
  for (let k = 0; k < count; k++) {
    const u = last - rnd(1.05, 1.62), a = point(column, u);
    const theta = angle + k * .85 + rnd(-.225, .22);
    const w = width * (k ? rnd(.42, .88) : 1);
    const reach = (.32 + width * 5) * rnd(.69, 1.17);
    const bend = rnd(-.51, .47), trace = [];
    for (let j = 1; j <= 6; j++) {
      const t = j / 6, s = t * t * (2 - t);
      const turn = theta + bend * t + .078 * sin(t * 9.1 + theta);
      const x = mix(a.x, base.x, smooth(1.89 * t)) + reach * s * cos(turn);
      const z = mix(a.z, base.z, smooth(1.89 * t)) + reach * s * sin(turn);
      const down = mix(a.y, .11 * w, smooth(t * 1.54)) - w * .82 * s;
      trace.push([x, down, z, w * (1.04 + .087 * sin(t * 5 + theta) - .911 * t ** 1.9)]);
    }
    const toe = tree.axis(column, u, trace, w, {
      id: id + k, kind: 'root', order: 0, birth: .52, duration: .193,
    });
    toe.loaded = true;
  }
}

export function dressBanyan(tree) {
  const pillars = new Map(), frame = new Map(tree.axes.map(axis => [axis.id, axis]));
  for (const axis of tree.axes) {
    if (axis.kind !== 'prop') continue;
    if (!(axis.id % 10)) {
      loadColumn(axis, tree);
      pillars.set(axis.id, axis);
    } else secondaryColumn(axis, pillars.get(axis.id - axis.id % 10), tree);
    // Bury the top cap inside its host. A mature prop can grow thicker
    // than that host again below the union.
    const host = radius(frame.get(axis.parentId), axis.at);
    axis.radii[0] = Math.min(axis.radii[0], host * .46);
  }
  if (tree.lod) return;
  outerPiers(tree);
  for (const [id, at] of [[2, 6.32], [3, 4.46], [4, 3.27], [6, 5.94],
    [6, 8.27], [8, 3.87], [8, 6.43], [10, 4.21], [11, 5.03], [12, 6.38]]) {
    aerialFringe(tree, frame.get(id), at, 460000 + 200 * id + (at > 6 ? 100 : 0));
  }
  for (let j = 2; j <= 11; j++) trunkCurtain(tree, tree.axes[0], frame.get(j));
  for (const axis of pillars.values()) {
    const stem = frame.get(axis.parentId);
    rootSpray(tree, stem, axis);
    propRibs(tree, stem, axis);
  }
}
