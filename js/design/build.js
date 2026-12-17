// How the placed things look in the default look: real boards with a hole sawn for the trunk, joists, beams on steel bolts,
// braces, posts with netting, ropes that go round the tree, cloth that hangs. Not loaded by ?classic=1.
//
//   dress(k)   k = what js/design/draw.js hands to its drawers: { c, g, o, A, B, p, rootA, ev }. Returns meshes to add.
//
// DECORATION ONLY. The plain parts of js/design/draw.js stay in the group, unseen: they carry what Move mode stands on
// (userData.walk and .span), and a tap finds them. Every size that a score or a stored design depends on comes from the same
// numbers here: the top of a deck, the line of a bridge, the sag of a net are where the plain parts have them.
// The cabin's room is in js/design/build-room.js; js/design/build-clear.js knows what wood is in the way and where a bridge meets a floor.
import { cabinSize, courseWidth } from '../treehouse/roost.js';
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import * as TH from '../th-model.js';
import { mat } from '../render/materials.js';
import { CORD, WOOD } from '../render/build-materials.js';
import { realWood } from '../world/tree-look.js';
import { attachPos } from './parts.js';
import {
  THICK,
  TOP,
  Way,
  bark,
  landed,
  landings,
  floorOf,
  netWidth,
  rotY,
  sawn,
  spanOf,
  spans,
  stem,
  timber,
} from './build-clear.js';
import { room } from './build-room.js';
import { Shape, UP, V, clamp, curve, lerp, random, sagging, smooth } from './shapes.js';
import { dressWay, railStyle } from '../treehouse/ways-look.js';
import { dressBeam, dressTarzan, dressWire, dressZip } from '../treehouse/course-look.js';
import { railStyles } from '../move/design-world.js';

export const HEMP = [1, 1, 1],
  STRAP = [0.4, 0.46, 0.36],
  STEEL = [0.9, 0.9, 0.9],
  DARK = [0.92, 0.9, 0.88];
const seedOf = (id) => [...String(id)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

// a limb as it is drawn, at the model's point i: its middle, radius and direction
function limbAt(limb, i, rec) {
  const real = rec && realWood(rec.id)?.limbs[limb.k],
    o = limb.tree.root.position;
  const P = real ? real.pts : limb.pts.map((p) => p.clone().add(limb.basePos)),
    k = real ? i + 1 : i,
    a = P[Math.max(0, k - 1)],
    b = P[Math.min(P.length - 1, k + 1)];
  return { p: P[k].clone().add(o), r: real ? real.rad[k] : limb.rad[i], d: b.clone().sub(a).normalize() };
}
// points of the bark all the way round at a height, pushed `out` metres off it
function girth(at, y, out, n = 30, from = 0, to = Math.PI * 2) {
  const c = V();
  for (let k = 0; k < 16; k++) c.addScaledVector(at(y, (k / 8) * Math.PI), 1 / 16);
  return Array.from({ length: n + 1 }, (_, i) => {
    const p = at(y, lerp(from, to, i / n)),
      d = V(p.x - c.x, 0, p.z - c.z).normalize();
    return p.addScaledVector(d, out);
  });
}

// ---------------------------------------------------------------- round the tree
// a strap round the trunk that comes together at `to` (a point beside it)
function choker(R, at, y, to, { wide = 0.05, tint = STRAP } = {}) {
  const c = V();
  for (let k = 0; k < 16; k++) c.addScaledVector(at(y, (k / 8) * Math.PI), 1 / 16);
  const d = Math.hypot(to.x - c.x, to.z - c.z),
    a0 = Math.atan2(to.z - c.z, to.x - c.x),
    q = at(y, a0),
    r = Math.hypot(q.x - c.x, q.z - c.z) + 0.006,
    f = Math.acos(clamp(r / Math.max(d, r * 1.02), -1, 1));
  const pts = girth(at, y, 0.006, 34, a0 + f, a0 + Math.PI * 2 - f);
  for (const p of pts) p.y += (to.y - c.y) * 0.35 * Math.cos(Math.atan2(p.z - c.z, p.x - c.x) - a0);
  R.tint = tint;
  return R.band([to.clone(), ...pts, to.clone()], wide, 0.005, UP);
}
// rope laid `turns` times round a limb, over a strip of webbing that saves the bark; returns the point under it where the rope leaves
function hitch(R, L, r, turns = 3) {
  const u = V(0, 1, 0).addScaledVector(L.d, -L.d.y).normalize(),
    s = V().crossVectors(L.d, u),
    q = L.r * 1.02,
    pts = [];
  for (let i = 0; i <= 18; i++) {
    const t = (i / 9) * Math.PI;
    pts.push(
      L.p
        .clone()
        .addScaledVector(u, Math.cos(t) * (q + 0.004))
        .addScaledVector(s, Math.sin(t) * (q + 0.004)),
    );
  }
  R.tint = STRAP;
  R.band(pts, (turns + 1.6) * r * 2.05, 0.005, L.d, { closed: true });
  R.tint = HEMP;
  R.coil(L.p, L.d, q + 0.007 + r, r, turns, { start: 0.4, per: 14 });
  return L.p.clone().addScaledVector(u, -(q + 0.007 + r));
}
// a treehouse bolt: the collar on the bark, the pin, the nut; out of the trunk at `a` (on the bark) along d
function bolt(R, a, d, len = 0.24) {
  const q = (t) => a.clone().addScaledVector(d, t);
  R.tint = STEEL;
  R.bar(q(-0.06), q(0.022), 0.066, { sides: 14 });
  R.bar(q(0.01), q(len), 0.036, { sides: 12 });
  R.bar(q(len - 0.005), q(len + 0.03), 0.055, { sides: 6 });
}
function plate(R, c, d, w, h) {
  const s = V().crossVectors(UP, d).normalize(),
    at = (k, o) =>
      c
        .clone()
        .addScaledVector(UP, k * h)
        .addScaledVector(d, o);
  R.tint = STEEL;
  R.band([at(-0.5, 0), at(0.5, 0)], w, 0.008, s, { pic: CORD.steel });
  for (const k of [-0.3, 0.3]) R.bar(at(k, -0.012), at(k, 0.016), 0.011, { sides: 6 });
}

// ---------------------------------------------------------------- a floor
// Boards run along z over the rectangle w x l; what comes through (way) is sawn out of them.
function boards(T, w, l, way, { joists = [], old = 0.34, wide = 0.142, count = Infinity, schedule, finishes } = {}) {
  const n = Math.max(3, Math.round(w / wide)),
    ws = Array.from({ length: n }, () => 0.88 + 0.24 * T.R()),
    sum = ws.reduce((a, b) => a + b, 0),
    at = (f, s) => (typeof f === 'function' ? f(s) : f);
  let x = -w / 2;
  for (const [i, q] of ws.entries()) {
    const bw = (q / sum) * w,
      x0 = x + 0.0035,
      x1 = x + bw - 0.0035,
      y = TOP - 0.0022 * T.R(),
      e0 = -l / 2 + 0.007 * T.R(),
      e1 = l / 2 - 0.007 * T.R();
    x += bw;
    if (i >= count) continue;
    const tone = finishes?.[i];
    const tint = { oak: [1.42, 0.83, 0.42], ash: [1.57, 1.52, 1.43], charcoal: [0.4, 0.46, 0.48] }[tone];
    T.vary(tint || HEMP, 0.15);
    T.old = clamp(old + (T.R() - 0.5) * 0.34, 0, 0.9);
    sawn(way, { x0, x1, y0: y - THICK, y1: y, zs: e0, ze: e1 }, (b, cut) => {
      const { zs, ze } = b;
      if (schedule) {
        const profile = Array.from({ length: 9 }, (_, j) => {
          const x = lerp(b.x0, b.x1, j / 8);
          return [x, at(zs, x), at(ze, x)].map((v) => +v.toFixed(4));
        });
        schedule.push({
          row: i + 1,
          finish: tone || 'natural',
          piece: 1 + schedule.filter((p) => p.row === i + 1).length,
          cut,
          profile,
        });
      }
      T.board({ ...b, y0: y - THICK, y1: y, steps: cut ? 8 : 1 });
      for (const j of joists)
        for (const s of [0.24, 0.76]) {
          const sx = lerp(b.x0, b.x1, s);
          if (j > at(zs, sx) + 0.02 && j < at(ze, sx) - 0.02) nail(T, sx, y, j + (s - 0.5) * 0.012);
        }
    });
  }
}
function nail(T, x, y, z) {
  const t = T.tint,
    o = T.old,
    P = (a, r, h) => T.put(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r, 0, 1, 0, 0.5, 0.5, WOOD.pole, 0);
  T.tint = [0.2, 0.19, 0.18];
  const c = P(0, 0, 0.0012),
    k = [0, 1, 2, 3, 4].map((i) => P(i * 1.2566, 0.0052, 0.0008));
  for (let i = 0; i < 5; i++) T.tri(c, k[i], k[(i + 1) % 5]);
  T.tint = t;
  T.old = o;
}
// timbers along x at the given z, y = their top
function joistsAcross(T, zs, w, way, y, h = 0.14, b = 0.045) {
  for (const z of zs) {
    T.vary(DARK);
    timber(T, way, V(-w / 2, y - h / 2, z), V(w / 2, y - h / 2, z), b, h, { top: 0.6, under: 0.7, side: 0.72 });
  }
}
const spread = (l, step, inset) => {
  const n = Math.max(2, Math.ceil((l - 2 * inset) / step) + 1);
  return Array.from({ length: n }, (_, k) => -l / 2 + inset + ((l - 2 * inset) * k) / (n - 1));
};
// the boards that close the rim
function rim(T, w, l, way, y, h) {
  const X = w / 2,
    Z = l / 2,
    i = 0.03;
  T.old = 0.3;
  for (const [a, b] of [
    [V(-X, y, -Z + i), V(X, y, -Z + i)],
    [V(X, y, Z - i), V(-X, y, Z - i)],
    [V(-X + i, y, Z - i), V(-X + i, y, -Z + i)],
    [V(X - i, y, -Z + i), V(X - i, y, Z - i)],
  ]) {
    T.vary([0.9, 0.86, 0.8]);
    timber(T, way, a, b, 0.03, h, { pic: WOOD.board, side: 0.95 });
  }
}

// Posts of peeled poles with a rail on top, the rail tied on with rope; between them a net ('net') or four ropes ('rope').
// It is open where a bridge comes in (land), where a limb or a trunk goes through it, and where Move mode walks on or steps off:
// met = the runs of js/move/blockers.js railOf, [x0, z0, x1, z1] on the floor's edge.
// styles: a style of js/scene-format.js RAILS for each side (z-, x+, z+, x-), or null: all as before (ways-look.js draws the others)
function railing(T, R, w, l, fill, land, way, met, { inset = 0.07, styles = null } = {}) {
  const X = w / 2 - inset,
    Z = l / 2 - inset,
    corners = [V(-X, 0, -Z), V(X, 0, -Z), V(X, 0, Z), V(-X, 0, Z)],
    H = 1.0,
    r = 0.036,
    long = [2 * X, 2 * Z, 2 * X, 2 * Z],
    all = 4 * (X + Z),
    from = [0, 2 * X, 2 * (X + Z), 4 * X + 2 * Z];
  const round = (p) => {
      const d = [Math.abs(p.z + Z), Math.abs(p.x - X), Math.abs(p.z - Z), Math.abs(p.x + X)],
        s = d.indexOf(Math.min(...d));
      return from[s] + clamp([p.x + X, p.z + Z, X - p.x, Z - p.z][s], 0, long[s]);
    },
    wrap = (v) => ((v % all) + all) % all; // a point of the edge as metres round it
  const gaps = land.flatMap((g) => {
      let [a, b] = g.posts.map(round);
      const m = round(g.mid);
      if (wrap(m - a) > wrap(b - a)) [a, b] = [b, a];
      const e = g.steps ? 0.1 : g.tall ? 0 : 0.02;
      a -= e;
      b = a + wrap(b - a) + 2 * e;
      return [
        [a, b, g.tall],
        [a - all, b - all, g.tall],
        [a + all, b + all, g.tall],
      ];
    }),
    longer = (s, t) =>
      gaps.some(([a, b, tall]) => tall && Math.min(Math.abs(a - from[s] - t), Math.abs(b - from[s] - t)) < 1e-6); // ladders() puts the longer post there
  const sides = corners.map((c, s) => {
    const d = corners[(s + 1) % 4].clone().sub(c).normalize(),
      whole = long[s];
    let runs = spans(
      (t) => {
        let m = 9;
        for (let y = -0.24; y < H + 0.12; y += 0.16) m = Math.min(m, way.dist(c.x + d.x * t, y, c.z + d.z * t));
        return m - 0.05;
      },
      0,
      whole,
    );
    if (met) {
      const t = (x, z) => clamp([x + X, z + Z, X - x, Z - z][s], 0, whole),
        on = met
          .filter(([x0, z0, x1, z1]) =>
            s % 2 ? x0 === x1 && x0 * (s === 1 ? 1 : -1) > 0 : z0 === z1 && z0 * (s === 2 ? 1 : -1) > 0,
          )
          .map(([x0, z0, x1, z1]) => [t(x0, z0), t(x1, z1)]);
      runs = runs.flatMap(([a, b]) => on.map(([p, q]) => [Math.max(a, Math.min(p, q)), Math.min(b, Math.max(p, q))]));
    }
    for (const [p, q] of gaps)
      runs = runs.flatMap(([a, b]) => [
        [a, Math.min(b, p - from[s])],
        [Math.max(a, q - from[s]), b],
      ]);
    return { c, d, whole, runs: runs.filter(([a, b]) => b - a > 0.25) };
  });
  for (let s = 0; s < 4; s++) {
    const { c, d, whole, runs } = sides[s],
      out = V(d.z, 0, -d.x),
      Y = (q, y) => q.clone().setY(y),
      rail = H + (s % 2) * 0.034,
      next = sides[(s + 1) % 4].runs[0]?.[0] === 0;
    const style = styles?.[s] || 'wood';
    if (style === 'none') continue;
    if (style !== 'wood') {
      for (const [u0, u1] of runs)
        railStyle(T, R, style, c.clone().addScaledVector(d, u0), c.clone().addScaledVector(d, u1), H);
      continue;
    }
    for (const [u0, u1] of runs) {
      const a = c.clone().addScaledVector(d, u0),
        b = c.clone().addScaledVector(d, u1),
        L = u1 - u0,
        n = Math.max(1, Math.round(L / 1.35)),
        last = u1 < whole - 1e-6 || !next ? n : n - 1; // the corner post belongs to the next side
      for (let k = 0; k <= last; k++) {
        const p = a.clone().lerp(b, k / n),
          corner = !k && u0 === 0,
          end = !corner && (k === 0 || k === n);
        T.vary(HEMP, 0.12);
        T.old = 0.22 + 0.2 * T.R();
        if (!end || !longer(s, k ? u1 : u0))
          T.pole(
            Y(p, corner ? -0.28 : -0.15),
            Y(p, H + (corner || end ? 0.09 : -0.01)),
            r * (corner || end ? 1.1 : 0.92),
            { crook: 0.006, n: 5 },
          );
        if (!corner) {
          R.tint = STEEL;
          R.bar(Y(p, -0.08).addScaledVector(out, -0.05), Y(p, -0.08).addScaledVector(out, 0.075), 0.008, { sides: 6 });
        }
        R.tint = HEMP;
        R.coil(Y(p, H - 0.06), UP, (corner || end ? r : r * 0.85) + 0.006, 0.006, 4, { per: 10 });
        R.coil(Y(p, rail).addScaledVector(d, 0.02), V(d.x * 0.8, 0.6, d.z * 0.8), r * 1.28, 0.006, 2, { per: 10 });
      }
      T.vary(HEMP, 0.1);
      T.old = 0.22;
      T.pole(
        Y(a, rail).addScaledVector(d, u0 ? -0.03 : -0.1),
        Y(b, rail).addScaledVector(d, u1 < whole - 1e-6 ? 0.03 : 0.1),
        0.031,
        { taper: 0.94, crook: 0.004, n: 7 },
      );
      R.tint = HEMP;
      if (fill === 'rope')
        for (const y of [0.16, 0.36, 0.56, 0.78])
          for (let k = 0; k < n; k++) {
            const p = Y(a.clone().lerp(b, k / n), y),
              q = Y(a.clone().lerp(b, (k + 1) / n), y);
            R.rope(sagging(p, q, 0.012, 5), 0.0075);
            R.coil(p, UP, r + 0.008, 0.0075, 1.6, { per: 9 });
            if (k === n - 1 && last === n) R.coil(q, UP, r + 0.008, 0.0075, 1.6, { per: 9 });
          }
      else netPanel(R, Y(a, 0.07), d, L, 0.9, 0.115, 0.0032);
    }
  }
}
// Where a bridge or a net comes to a floor at another height there is a short ladder: two poles and the rungs tied to them.
// It belongs to the floor; the rungs go down outside the edge, or up from the boards.
function ladders(T, R, land) {
  for (const g of land) {
    const [a, b] = g.posts,
      Y = (p, y) => p.clone().setY(y),
      cabin = g.F.cabin,
      lo = g.steps ? g.up - 0.22 : -0.15,
      hi = g.steps ? 0.95 : Math.max(1.09, g.up + 1.15);
    if (!g.steps && !g.tall && !cabin) continue; // the posts of the rail do
    for (const p of [a, b]) {
      T.vary(HEMP, 0.12);
      T.old = 0.28;
      T.pole(Y(p, lo), Y(p, hi), 0.041, { crook: 0.006, n: 7, taper: 0.94 });
      R.tint = STEEL;
      for (const y of [-0.05, -0.13])
        if (y > lo)
          R.bar(Y(p, y).addScaledVector(g.d, -0.075), Y(p, y).addScaledVector(g.d, 0.055), 0.008, { sides: 6 });
    }
    const s = b.clone().sub(a).normalize(),
      from = g.steps ? g.up + 0.16 : 0.27,
      to = g.steps ? -0.12 : g.up - 0.14,
      n = Math.round((to - from) / 0.27);
    if (g.steps || g.up >= 0.3)
      for (let i = 0; i <= Math.max(0, n); i++) {
        const y = n > 0 ? lerp(from, to, i / n) : (from + to) / 2,
          o = g.d.clone().multiplyScalar(0.055);
        T.vary(HEMP, 0.12);
        T.old = 0.3;
        T.pole(Y(a, y).add(o).addScaledVector(s, -0.07), Y(b, y).add(o).addScaledVector(s, 0.07), 0.026, {
          taper: 0.96,
          crook: 0.006,
          n: 4,
        });
        R.tint = HEMP;
        for (const p of [a, b])
          R.coil(Y(p, y).addScaledVector(g.d, 0.02), V(s.x * 0.7, 0.7, s.z * 0.7), 0.058, 0.006, 3, { per: 10 });
      }
  }
}
// a flat net with square holes standing on their corners, between two cords
function netPanel(R, at, d, L, H, cell, r) {
  const P = (x, y) =>
      at
        .clone()
        .addScaledVector(d, x)
        .setY(at.y + y - 0.012 * Math.sin(Math.PI * clamp(x / L, 0, 1)) * (1 - y / H)),
    m = cell * Math.SQRT2,
    n = Math.ceil((L + H) / m);
  R.tint = [1.1, 1.06, 0.96];
  for (let k = 0; k <= n; k++)
    for (const s of [0, 1]) {
      const x0 = k * m - H,
        a = Math.max(0, x0),
        b = Math.min(L, x0 + H);
      if (b - a < 0.02) continue;
      const q = (x) => (s ? P(L - x, x - x0) : P(x, x - x0));
      R.rope([q(a), q((a + b) / 2), q(b)], r, { sides: 3, pic: CORD.braid });
    }
  R.tint = HEMP;
  for (const y of [0, H])
    R.rope(
      Array.from({ length: 9 }, (_, i) => P((L * i) / 8, y)),
      r * 2,
    );
}

// ---------------------------------------------------------------- what comes through a floor
// `frame` puts local → world. The trunks the thing hangs on where the floor is, in the floor's own metres.
function trunksIn(k, frame) {
  const inv = frame.clone().invert(),
    y = V().setFromMatrixPosition(frame).y;
  return [
    [k.A, k.recA],
    [k.B, k.recB],
  ]
    .filter(([t]) => t)
    .map(([tree, rec]) => {
      const s = stem(tree, rec, Math.max(0, y - tree.root.position.y)),
        p = s.c.clone().applyMatrix4(inv);
      return { x: p.x, z: p.z, r: s.r, tree, at: s.at };
    });
}

// ---------------------------------------------------------------- the things themselves
const DRESS = {
  platform: floorOnTree,
  cabin: floorOnTree,
  deck: floorBetween,
  net,
  bridge,
  hammock,
  portaledge,
  swing: swingTop,
  zipline: dressZip,
  tarzan: dressTarzan,
  ladder: dressWay,
  stair: dressWay,
  slide: dressWay,
  pole: dressWay,
};
export function dress(k) {
  const T = new Shape(seedOf(k.c.id + k.c.type)),
    R = new Shape(seedOf(k.c.id) + 5),
    C = new Shape(3),
    panes = [],
    parts = [],
    extra = [];
  DRESS[k.c.type]({
    ...k,
    T,
    R,
    C,
    panes,
    extra,
    ground: ctx.site.groundAtWorld,
    recA: k.ev.recs?.[0],
    recB: k.ev.recs?.[1],
  });
  for (const [s, role] of [
    [T, 'timber'],
    [R, 'cord'],
    [C, 'cloth'],
  ])
    if (!s.empty) parts.push(s.mesh(role));
  if (panes.length) {
    const g = new THREE.BufferGeometry(),
      p = [],
      n = [],
      ix = [];
    for (const [q, N] of panes) {
      const b = p.length / 3;
      for (const v of q) {
        p.push(v.x, v.y, v.z);
        n.push(N.x, N.y, N.z);
      }
      ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setIndex(ix);
    const m = new THREE.Mesh(g, mat('pane'));
    m.name = 'built pane';
    m.raycast = () => {};
    m.userData.look = true;
    parts.push(m);
  }
  return parts.concat(extra); // extra: what js/treehouse/ways-look.js made with KonstruktJS
}

// A floor round one trunk (or a cabin between two), on bolts or on ropes
function floorOnTree(k) {
  const { c, o, A, B, p, rootA, T, R } = k,
    cabin = c.type === 'cabin',
    between = cabin && B;
  let yaw = THREE.MathUtils.degToRad(p.rotDeg || 0),
    at = rootA.clone().add(V(0, p.y, 0));
  if (between) {
    at = rootA.clone().lerp(B.root.position, 0.5);
    at.y = rootA.y + p.y;
    yaw = A.spec.partner.az + Math.PI / 2;
  }
  // the bolts of a platform sit at ±x, those of a cabin at ±z: turn the floor's own frame so that they are at ±x, and the beams lie on them along z
  const turn = cabin && !B,
    frame = rotY(yaw + (turn ? Math.PI / 2 : 0)).setPosition(at),
    w = turn ? p.l : p.w,
    l = turn ? p.w : p.l,
    hung = o.kind === 'suspended',
    gap = hung ? 0.28 : 0.05,
    under = TOP - THICK;
  const main = trunksIn(k, frame)[0],
    way = new Way(frame, { x: w / 2 + 0.5, z: l / 2 + 0.5, y0: -2.6, y1: cabin ? 4.4 : 1.4 }, k, gap);
  T.frame.copy(frame);
  R.frame.copy(frame);
  if (between)
    floorBeams(
      k,
      { frame: frame.clone().multiply(rotY(Math.PI / 2)), w: l, l: w, under },
      way.in(rotY(Math.PI / 2), { x: l / 2 + 0.5, z: w / 2 + 0.5, y0: -2.6, y1: 1.4 }),
    );
  else {
    const js = spread(l, 0.46, 0.06),
      bx = Math.min(w / 2 - 0.14, main.r + 0.07),
      yb = under - 0.13,
      hb = 0.19,
      y0 = yb - hb;
    const inspect = p.timber && ctx.roostPreview?.id === c.id ? ctx.roostPreview : null;
    if (p.timber) {
      k.ev.schedule = [];
      k.ev.cutaway = !!inspect;
    }
    boards(T, w, l, way, {
      joists: js,
      wide: courseWidth(p.pitch),
      count: inspect?.count,
      schedule: k.ev.schedule,
      finishes: c.finishes,
    });
    joistsAcross(T, js, w - 0.07, way, under, 0.13);
    rim(T, w, l, way, under - 0.075, 0.16);
    for (const s of [-1, 1]) {
      T.vary(DARK);
      T.old = 0.25;
      timber(
        T,
        way,
        V(s * bx, yb - hb / 2, -l / 2 + 0.1),
        V(s * bx, yb - hb / 2, l / 2 - 0.1),
        0.085,
        hb,
        { top: 0.6 },
        true,
      );
    }
    if (hung) hang(k, { w, l, y0 });
    else braces(k, { frame, bx, w, l, under, y0, main, way });
    R.frame.copy(frame);
  }
  const F = floorOf(c),
    land = landings(c, F);
  F.cabin = cabin;
  if (cabin) {
    const size = cabinSize(p.w, p.l, p.timber),
      W = size.W / 2 + 0.45,
      L = size.L / 2 + 0.45;
    if (k.ev.cutaway && ctx.roostPreview?.count != null) return;
    room(
      k,
      F.frame,
      between ? null : main,
      land,
      way.in(turn ? rotY(-Math.PI / 2) : new THREE.Matrix4(), { x: W, z: L, y0: -0.1, y1: 3.8 }),
    );
    T.frame.copy(F.frame);
    R.frame.copy(F.frame);
    if (p.timber)
      railing(
        T,
        R,
        p.w,
        p.l,
        'net',
        land,
        way.in(rotY(turn ? -Math.PI / 2 : 0), { x: p.w / 2 + 0.5, z: p.l / 2 + 0.5, y0: -0.1, y1: 1.5 }),
        k.rail?.runs,
        { styles: Array(4).fill('boards') },
      );
  } else railing(T, R, w, l, 'net', land, way, k.rail?.runs, { styles: railStyles(p) });
  ladders(T, R, land);
}
// two more timbers close the frame from below; a rope at every corner goes up round a limb
function hang({ o, rootA, recA, T, R }, { w, l, y0 }) {
  for (const s of [-1, 1]) {
    T.vary(DARK);
    T.beam(
      V(-w / 2 + 0.02, y0 - 0.055, s * (l / 2 - 0.16)),
      V(w / 2 - 0.02, y0 - 0.055, s * (l / 2 - 0.16)),
      0.09,
      0.11,
    );
  }
  R.frame.identity();
  o.attach.forEach((a, i) => {
    const q = o.corners[i].clone().add(rootA),
      top = hitch(R, limbAt(a.limb, a.i, recA), 0.014, 3),
      foot = q.clone().add(V(0, y0 - 0.14, 0)),
      Y = (y) => q.clone().add(V(0, y, 0));
    R.rope([...curve([top, q], 8), foot], 0.014);
    R.knot(foot.clone().add(V(0, -0.02, 0)), UP, 0.014);
    R.knot(top.clone().lerp(q, 0.06), UP, 0.014, 2.2);
    // under the floor it runs inwards, beneath the lower timber, so that the frame sits in it
    const inn = V(rootA.x - q.x, 0, rootA.z - q.z).normalize();
    R.rope([Y(y0 - 0.1), Y(y0 - 0.125).addScaledVector(inn, 0.3)], 0.014);
  });
}
// bolts under the beams of a one-tree floor, and the braces that hold its edges up from the lower bolts
function braces({ o, rootA, T, R }, { frame, bx, w, l, under, y0, main, way }) {
  const inv = frame.clone().invert(),
    y = V().setFromMatrixPosition(frame).y - rootA.y;
  for (const t of o.attach) {
    const low = t.y < y - 0.5,
      d = V(Math.sin(t.th), 0, Math.cos(t.th)),
      a = main.at(Math.max(0.1, low ? t.y : y + y0 - 0.04), Math.atan2(d.z, d.x)).applyMatrix4(inv);
    d.transformDirection(inv);
    bolt(R, a, d, low ? 0.2 : Math.max(0.2, bx - Math.hypot(a.x - main.x, a.z - main.z) + 0.09));
    if (!low) continue;
    const foot = a.clone().addScaledVector(d, 0.125),
      s = Math.sign(d.x),
      goals =
        Math.abs(d.x) > 0.6
          ? [V(s * (w / 2 - 0.13), under - 0.13, 0), V(s * bx, y0, -l * 0.37), V(s * bx, y0, l * 0.37)]
          : [V(d.x * w * 0.42, under - 0.13, d.z * l * 0.42)];
    for (const g of goals) if (clear(way, foot, g)) brace(T, R, foot, g, V(0, 0, 1));
    plate(R, a.clone().addScaledVector(d, 0.21), d, 0.11, 0.17);
  }
}
const clear = (way, a, b) => {
  const f = way.free(a, b, 0.05, true);
  return f.length === 1 && f[0][1] - f[0][0] > a.distanceTo(b) - 0.01;
}; // no brace where a limb or another trunk is in its way
function brace(T, R, foot, g, pin) {
  const d = g.clone().sub(foot).normalize(),
    q = g
      .clone()
      .addScaledVector(d, -0.05)
      .add(V(0, 0.02, 0));
  T.vary(HEMP, 0.1);
  T.old = 0.3;
  T.pole(foot.clone().addScaledVector(d, 0.02), g.clone().addScaledVector(d, 0.025), 0.052, {
    taper: 0.86,
    crook: 0.008,
  });
  R.tint = STEEL;
  R.ring(foot.clone().addScaledVector(d, 0.1), d, 0.055, 0.007, { n: 14 });
  R.bar(q.clone().addScaledVector(pin, 0.07), q.clone().addScaledVector(pin, -0.07), 0.009, { sides: 6 });
}

// A floor between two trunks, which stand at ±z of its frame
function floorBetween(k) {
  const { A, B, p, rootA, T, R } = k,
    len = A.spec.partner.dist + 1.2,
    at = rootA.clone().lerp(B.root.position, 0.5);
  at.y = rootA.y + p.y;
  const frame = rotY(A.spec.partner.az).setPosition(at);
  const way = new Way(frame, { x: p.w / 2 + 0.5, z: len / 2 + 0.5, y0: -2.6, y1: 1.4 }, k),
    land = landings(k.c, floorOf(k.c));
  floorBeams(k, { frame, w: p.w, l: len, under: TOP - THICK }, way);
  railing(T, R, p.w, len, 'rope', land, way, k.rail?.runs, { styles: railStyles(p) });
  ladders(T, R, land);
}
// boards across, joists along, two long beams past both trunks, a cross timber on the bolt of each, braces from the lower bolts
function floorBeams(k, { frame, w, l, under }, way) {
  const { o, T, R } = k,
    cross = frame.clone().multiply(rotY(Math.PI / 2)),
    over = way.in(rotY(Math.PI / 2), { x: l / 2 + 0.5, z: w / 2 + 0.5, y0: -2.6, y1: 1.4 }),
    js = spread(w, 0.52, 0.06); // in `cross` the boards run along z
  T.frame.copy(cross);
  boards(T, l, w, over, { joists: js });
  joistsAcross(T, js, l - 0.07, over, under, 0.12);
  rim(T, l, w, over, under - 0.07, 0.15);
  T.frame.copy(frame);
  R.frame.copy(frame);
  const inv = frame.clone().invert(),
    base = V().setFromMatrixPosition(frame).y,
    ts = trunksIn(k, frame).sort((a, b) => a.z - b.z),
    sx = Math.min(w / 2 - 0.1, Math.max(...ts.map((t) => t.r + Math.abs(t.x))) + 0.06),
    y1 = under - 0.12,
    hb = 0.21,
    y2 = y1 - hb,
    hc = 0.16,
    y3 = y2 - hc;
  const z0 = Math.min(-l / 2 + 0.06, ts[0].z - ts[0].r),
    z1 = Math.max(l / 2 - 0.06, ts[1].z + ts[1].r);
  for (const s of [-1, 1]) {
    T.vary(DARK);
    T.old = 0.25;
    timber(T, way, V(s * sx, y1 - hb / 2, z0), V(s * sx, y1 - hb / 2, z1), 0.09, hb, { top: 0.6 }, true);
  }
  for (const t of ts) {
    const s = t.z < 0 ? 1 : -1,
      local = base - t.tree.root.position.y,
      d = V(0, 0, s),
      dw = d.clone().transformDirection(frame),
      a0 = Math.atan2(dw.z, dw.x),
      hi = t.at(Math.max(0.2, local + y3 - 0.04), a0).applyMatrix4(inv),
      zc = hi.z + s * 0.12;
    bolt(R, hi, d, 0.22);
    T.vary(DARK);
    T.old = 0.25;
    timber(T, way, V(-sx - 0.16, y2 - hc / 2, zc), V(sx + 0.16, y2 - hc / 2, zc), 0.1, hc, {}, true);
    const low = Math.min(...o.attach.filter((q) => q.kind.startsWith('TAB') && q.tree === t.tree).map((q) => q.y));
    if (low > local - 0.5) continue;
    const lo = t.at(Math.max(0.2, low), a0).applyMatrix4(inv),
      foot = lo.clone().addScaledVector(d, 0.12);
    bolt(R, lo, d, 0.2);
    plate(R, lo.clone().addScaledVector(d, 0.205), d, 0.12, 0.17);
    for (const e of [-1, 1]) {
      const g = V(e * sx, y2, zc + s * Math.min(1.0, (ts[1].z - ts[0].z) * 0.24));
      if (clear(way, foot, g)) brace(T, R, foot, g, V(1, 0, 0));
    }
  }
}

const line = (f, c) => Array.from({ length: c + 1 }, (_, i) => f(i / c));

function net(k) {
  const { A, B, p, R, recA, recB } = k,
    S = spanOf(k),
    w = p.width,
    taper = netWidth,
    land = landed(k.c, S),
    P = (u, s) => S.at(u, ((s * w) / 2) * taper(u), -0.15 * Math.sin(Math.PI * u) * (1 - Math.abs(s)));
  const cell = S.span * w > 24 ? 0.16 : 0.125,
    ends = [0, 1].map((e) => {
      const g = land[e];
      return g ? Math.max(...line((t) => g.edge((t - 0.5) * w * taper(g.u + 0.03), 0.1), 12)) / S.flat : 0.045;
    }),
    a = ends[0],
    z = 1 - ends[1],
    n = Math.max(12, Math.round((S.span * (z - a)) / cell)),
    m = Math.max(8, Math.round(w / cell)),
    r = 0.0056,
    u = (i) => lerp(a, z, i / n),
    CORDS = [1.12, 1.08, 0.98],
    thin = { pic: CORD.braid, sides: 4 };
  R.tint = CORDS;
  for (let j = 1; j < m; j++)
    R.rope(
      line((t) => P(lerp(a, z, t), (j / m) * 2 - 1), Math.round(n / 2)),
      r,
      thin,
    );
  for (let i = 0; i <= n; i++)
    R.rope(
      line((t) => P(u(i), t * 2 - 1), 8),
      r,
      thin,
    );
  for (let i = 1; i < n; i++)
    for (let j = 1; j < m; j++) {
      // a knot at every crossing
      const q = P(u(i), (j / m) * 2 - 1),
        h = 0.0105,
        b = R.p.length / 3;
      for (const d of [
        [0, 1, 0],
        [1, 0, 0],
        [0, 0, 1],
        [-1, 0, 0],
        [0, 0, -1],
        [0, -1, 0],
      ])
        R.put(
          q.x + d[0] * h,
          q.y + d[1] * h * 0.8,
          q.z + d[2] * h,
          d[0],
          d[1],
          d[2],
          d[0] * 0.3 + 0.5,
          d[2] * 0.3,
          CORD.braid,
          h * 0.5,
        );
      for (let e = 1; e < 5; e++) {
        const g = (e % 4) + 1;
        R.i.push(b, b + e, b + g, b + 5, b + g, b + e);
      }
    }
  // the rope round the edge, whipped to the net, and the steel ring at each end where everything comes together
  for (const s of [-1, 1]) {
    R.tint = HEMP;
    R.rope(
      line((t) => P(lerp(a, z, t), s), 40),
      0.013,
    );
    for (let i = 1; i < n; i += 2) {
      const q = P(u(i), s);
      R.coil(
        q,
        P(u(i) + 0.01, s)
          .sub(q)
          .normalize(),
        0.0165,
        0.004,
        1.5,
        { per: 7 },
      );
    }
  }
  for (const [tree, rec, e, P0] of [
    [A, recA, 0, S.P1],
    [B, recB, 1, S.P2],
  ]) {
    const s = e ? -1 : 1,
      end = e ? z : a;
    R.tint = HEMP;
    R.rope(
      line((t) => P(end, t * 2 - 1), 10),
      0.011,
    );
    if (land[e]) {
      eyes(
        R,
        S,
        land[e],
        Array.from({ length: m + 1 }, (_, j) => P(end, (j / m) * 2 - 1)),
        0.0075,
      );
      continue;
    } // laced to the edge of the floor there
    const hub = S.at(e + s * 0.018).addScaledVector(S.along, s * 0.03);
    choker(R, bark(tree, rec), P0.y - tree.root.position.y, hub.clone().addScaledVector(S.along, -s * 0.03), {
      wide: 0.06,
    });
    R.tint = STEEL;
    R.ring(hub, S.side, 0.042, 0.008);
    R.tint = HEMP;
    for (let j = 0; j <= m; j++) {
      const q = P(end, (j / m) * 2 - 1),
        edge = !(j % m);
      R.rope(
        [
          hub,
          hub
            .clone()
            .lerp(q, 0.5)
            .add(V(0, -0.012, 0)),
          q,
        ],
        edge ? 0.013 : r,
        edge ? {} : thin,
      );
    }
  }
}

// cords from the points `pts` of a span to steel eyes in the rim of the floor it comes to
function eyes(R, S, g, pts, r) {
  const out = S.along.clone().multiplyScalar(g.e ? -1 : 1),
    O = g.e ? S.P2 : S.P1,
    top = g.F.y + TOP;
  for (const p of pts) {
    const off = p.clone().sub(O).dot(S.side),
      t = g.edge(off, 0) || g.t,
      q = O.clone()
        .addScaledVector(S.side, off)
        .addScaledVector(out, t + 0.022)
        .setY(top + clamp(p.y - top, -0.15, -0.085));
    R.tint = STEEL;
    R.ring(q, S.side, 0.02, 0.0045, { n: 10 });
    R.bar(q.clone().addScaledVector(out, -0.05), q.clone().addScaledVector(out, -0.018), 0.007, { sides: 6 });
    R.tint = HEMP;
    R.rope([q.clone().addScaledVector(out, 0.016), p], r);
    R.knot(p, out, r, 2.0);
  }
}

// A rope bridge. Where it comes to a floor it ends there: boards, foot ropes and lacing at the edge, the hand ropes on the posts.
function bridge(k) {
  if (k.p.style === 'beam') return dressBeam(k, spanOf(k)); // a log to balance on (js/treehouse/course-look.js)
  if (k.p.style === 'wire') return dressWire(k, spanOf(k)); // a wire walk
  const { A, B, T, R, recA, recB } = k,
    S = spanOf(k),
    n = Math.max(8, Math.round(S.span / 0.235)),
    foot = 0.335,
    hand = 0.43,
    low = -0.052,
    land = landed(k.c, S),
    U = (e, t) => (e ? 1 - t / S.flat : t / S.flat);
  const clearOf = (u, off) =>
    Math.min(...land.map((g, e) => (g ? (e ? 1 - u : u) * S.flat - g.edge(off, g.steps ? 0.12 : 0.02) : 9))); // how far a point of the bridge is outside the floors
  for (let i = 1; i < n; i++) {
    // the boards: their upper side on the line the body walks along
    const u = i / n;
    if (Math.min(u, 1 - u) * S.span < 0.16) continue;
    const q = S.at(u),
      d = S.at(u + 0.004)
        .sub(S.at(u - 0.004))
        .normalize(),
      up = V().crossVectors(d, S.side).normalize();
    if (up.y < 0) up.negate();
    const half = 0.39 + 0.014 * T.R(),
      s = S.side
        .clone()
        .addScaledVector(d, (T.R() - 0.5) * 0.05)
        .normalize(),
      c = q.clone().addScaledVector(up, -0.019),
      wide = 0.172 + 0.02 * T.R(),
      v = (0.5 * wide) / S.flat;
    T.vary(HEMP, 0.16);
    T.old = clamp(0.42 + (T.R() - 0.5) * 0.4, 0, 1);
    for (const [a, b] of spans((x) => Math.min(clearOf(u - v, x), clearOf(u + v, x)), -half, half))
      if (b - a > 0.14)
        T.beam(c.clone().addScaledVector(s, a), c.clone().addScaledVector(s, b), wide, 0.036, {
          up,
          pic: WOOD.board,
          ease: 0.006,
        }); // sawn short where it comes in at an angle
    R.tint = HEMP;
    for (const e of [-1, 1])
      if (clearOf(u, e * foot) > 0.06)
        R.coil(
          q
            .clone()
            .addScaledVector(S.side, e * foot)
            .addScaledVector(up, -0.031),
          d,
          (t) => 0.03 + 0.01 * Math.abs(Math.sin(t)),
          0.0062,
          1.7,
          { per: 8 },
        );
  }
  // each rope is one rope that goes round the trunk at its end, over a strip of webbing, or is tied to the floor there
  const round = (tree, rec, e, y, s) => {
    // from where it leaves the bark on side s to the back of the trunk
    const at = bark(tree, rec),
      dir = S.along.clone().multiplyScalar(e ? -1 : 1),
      w = S.side.clone().multiplyScalar(s),
      a0 = Math.atan2(dir.z, dir.x);
    let t = Math.atan2(w.z, w.x) - a0;
    while (t > Math.PI) t -= 2 * Math.PI;
    while (t < -Math.PI) t += 2 * Math.PI;
    return girth(
      at,
      y - tree.root.position.y,
      0.018,
      12,
      a0 + Math.sign(t) * 0.46 * Math.PI,
      a0 + Math.sign(t) * Math.PI,
    );
  };
  const post = (g, s) => g.posts[s < 0 ? 0 : 1].clone().applyMatrix4(g.F.frame),
    start = (g, e, off) => (g ? U(e, g.edge(off, g.steps ? 0.12 : 0.02) + 0.05) : e ? 0.93 : 0.07);
  const tie = (g, e, s, y, r) => {
    // turns round the post, with the end hanging
    const p = post(g, s),
      q = S.at(start(g, e, hand * s), hand * s, y);
    p.y = q.y;
    R.tint = HEMP;
    R.coil(p, UP, 0.041 + r, r, 2.6, { per: 12 });
    const o = q
        .clone()
        .sub(p)
        .setY(0)
        .normalize()
        .multiplyScalar(0.041 + r),
      b = p.clone().add(o);
    R.rope([b, b.clone().add(V(o.z * 0.3, -0.12, -o.x * 0.3)), b.clone().add(V(o.x * 0.2, -0.26, o.z * 0.2))], r * 0.8);
    return [p.clone().add(o)];
  };
  for (const [off, y, r] of [
    [foot, low, 0.015],
    [hand, 1.0, 0.0135],
  ]) {
    for (const s of [-1, 1]) {
      const ends = [
        [A, recA, S.P1],
        [B, recB, S.P2],
      ].map(([tree, rec, P0], e) => {
        const g = land[e];
        if (!g) return round(tree, rec, e, P0.y + y, s);
        if (off === hand || g.steps || g.up + low > 0.03) return tie(g, e, s, y, r);
        eyes(R, S, g, [S.at(start(g, e, off * s), off * s, y)], r);
        return [];
      });
      const u0 = start(land[0], 0, off * s),
        u1 = start(land[1], 1, off * s);
      R.tint = HEMP;
      R.rope(curve([...ends[0].reverse(), ...line((t) => S.at(lerp(u0, u1, t), off * s, y), 28), ...ends[1]], 120), r);
    }
    R.tint = STRAP;
    [
      [A, recA, S.P1],
      [B, recB, S.P2],
    ].forEach(([tree, rec, P0], e) => {
      if (!land[e])
        R.band(girth(bark(tree, rec), P0.y - tree.root.position.y + y, 0.0035), 0.075, 0.005, UP, { closed: true });
    });
  }
  // a cord laced up and down between foot rope and hand rope
  for (const s of [-1, 1]) {
    const u0 = Math.max(start(land[0], 0, foot * s), start(land[0], 0, hand * s)),
      u1 = Math.min(start(land[1], 1, foot * s), start(land[1], 1, hand * s)),
      m = Math.max(3, Math.round((S.span * (u1 - u0)) / 0.42)),
      u = (i) => lerp(u0, u1, i / m);
    R.tint = HEMP;
    for (let i = 0; i < m; i++) {
      const hi = S.at(u(i + 0.5), hand * s, 1.0),
        lo = (j) => S.at(u(j), foot * s, low);
      R.rope([lo(i), hi], 0.0048);
      R.rope([hi, lo(i + 1)], 0.0048);
      R.coil(hi, S.along, 0.018, 0.0048, 1.6, { per: 8 });
    }
  }
}

function hammock(k) {
  const { o, A, B, R, C, recA, recB } = k,
    P1 = attachPos(o.attach[0]),
    P2 = attachPos(o.attach[1]),
    gy = Math.min(ctx.site.groundAtWorld(P1.x, P1.z), ctx.site.groundAtWorld(P2.x, P2.z));
  let e1, e2;
  if (o.mode === 'two') {
    e1 = P1.clone().lerp(P2, 0.14);
    e2 = P1.clone().lerp(P2, 0.86);
    e1.y -= 0.35;
    e2.y -= 0.35;
  } else {
    e1 = P1.clone();
    e2 = P2.clone();
    e1.y = e2.y = gy + 1.25;
  }
  const d = e2.clone().sub(e1).setY(0).normalize(),
    side = V(-d.z, 0, d.x),
    N = 48,
    M = 46,
    rnd = random(seedOf(k.c.id) + 9),
    ph = [rnd() * 6, rnd() * 6, rnd() * 6];
  // the cloth: wide in the middle, its edges higher than its floor, pulled together at the ends in folds that run out along it
  const at = (i, j) => {
    const t = j / M,
      s = (i / N) * 2 - 1,
      b = Math.sin(Math.PI * t),
      w = 0.035 + 0.6 * b ** 0.62,
      near = smooth(0, 0.16, Math.min(t, 1 - t)),
      fold =
        (0.052 * (1 - b) ** 1.2 * near + 0.012 * (1 - near) + 0.005) *
        (Math.sin(s * 19 + ph[0]) + 0.5 * Math.sin(s * 34 + ph[1] + t * 3)),
      q = e1.clone().lerp(e2, t);
    q.y +=
      -0.5 * b + 0.26 * b ** 0.8 * Math.abs(s) ** 2.3 * (1 + 0.1 * Math.sin(t * 9 + ph[2] + (s > 0 ? 2 : 0))) + fold;
    return q.addScaledVector(side, (w * Math.sin(s * 1.25)) / Math.sin(1.25) + fold * 0.35);
  };
  const dye = { a: [0.74, 0.66, 0.52], b: [0.42, 0.105, 0.058], c: [0.09, 0.13, 0.17] },
    stripes = [
      [-1, 'a'],
      [-0.9, 'b'],
      [-0.62, 'a'],
      [-0.54, 'c'],
      [-0.46, 'a'],
      [-0.2, 'b'],
      [0.2, 'a'],
      [0.46, 'c'],
      [0.54, 'a'],
      [0.62, 'b'],
      [0.9, 'a'],
    ];
  C.sheet(N, M, at, {
    tintOf: (i) => dye[stripes.filter(([s]) => (i / N) * 2 - 1 >= s - 1e-6).at(-1)[1]],
    wide: 1.7,
    long: e1.distanceTo(e2) * 1.15,
    size: 0.16,
    dark: (s, t) => lerp(0.62, 1, Math.sin(Math.PI * t) ** 0.5),
  });
  R.tint = [0.95, 0.9, 0.8];
  for (const i of [0, N])
    R.rope(
      line((t) => at(i, t * M), M / 2),
      0.006,
      { pic: CORD.braid },
    );
  for (const [e, P0, j, tree, rec, a] of [
    [e1, P1, 0, A, recA, o.attach[0]],
    [e2, P2, M, B || A, B ? recB : recA, o.attach[1]],
  ]) {
    const out = P0.clone().sub(e).normalize(),
      q = (t) => e.clone().addScaledVector(out, t),
      tip = q(0.16);
    C.tint = dye.a;
    C.tube([at(N / 2, j).addScaledVector(out, -0.04), q(0.05), q(0.11)], (i, u) => lerp(0.048, 0.03, u), {
      sides: 12,
      pic: CORD.canvas,
      turns: 2,
      per: 0.16,
      w: 0.4,
      capPic: CORD.canvas,
      lump: 0.08,
    });
    R.tint = HEMP;
    R.coil(q(0.085), out, 0.04, 0.0065, 5, { per: 12 });
    R.rope([q(0.09), tip], 0.01);
    R.tint = STEEL;
    R.ring(tip, side, 0.034, 0.006);
    if (o.mode === 'two') {
      const near = (t) => P0.clone().addScaledVector(out, -t);
      choker(R, bark(tree, rec), P0.y - tree.root.position.y, near(0.1), { wide: 0.045 });
      R.tint = STRAP;
      R.band([near(0.07), near(0.4)], 0.03, 0.005, side);
      R.tint = HEMP;
      R.rope([near(0.36), tip], 0.0075);
      R.knot(near(0.4), out, 0.0075, 2.2);
    } else {
      const top = hitch(R, limbAt(a.limb, a.i, recA), 0.012, 3);
      R.rope([top, tip], 0.012);
      R.knot(tip.clone().add(V(0, 0.08, 0)), UP, 0.012, 2.1);
    }
  }
}

function portaledge({ o, R, C, recA }) {
  const a = o.attach[0],
    P = attachPos(a),
    gy = ctx.site.groundAtWorld(P.x, P.z),
    frame = rotY(a.limb.az + Math.PI / 2).setPosition(V(P.x, Math.max(gy + 2, P.y - 1.6), P.z)),
    top = hitch(R, limbAt(a.limb, a.i, recA), 0.012, 3),
    hub = V(0, 1, 0).applyMatrix4(frame);
  R.rope([top, hub], 0.012);
  R.knot(hub.clone().add(V(0, 0.07, 0)), UP, 0.012, 2.2);
  R.frame.copy(frame);
  C.frame.copy(frame);
  const x = 1.05,
    z = 0.375,
    q = [V(-x, 0, -z), V(x, 0, -z), V(x, 0, z), V(-x, 0, z)],
    N = 14,
    M = 26,
    in_ = 0.035;
  R.tint = [0.96, 0.98, 1.0];
  for (let i = 0; i < 4; i++) {
    R.bar(q[i], q[(i + 1) % 4], 0.0155);
    R.bar(q[i].clone().add(V(0, -0.02, 0)), q[i].clone().add(V(0, 0.02, 0)), 0.022);
  }
  R.tint = STEEL;
  R.ring(V(0, 1, 0), V(1, 0, 0), 0.04, 0.008);
  // the bed: cloth laced into the frame, so its edge runs in small waves from hole to hole
  const bed = (i, j) => {
    const u = (i / N) * 2 - 1,
      v = (j / M) * 2 - 1,
      e = (1 - u ** 4) * (1 - v ** 6);
    return V(
      v * (x - in_ * (1 - 0.35 * Math.cos(i * Math.PI))),
      0.004 - 0.045 * e + 0.004 * Math.sin(v * 21 + u * 3) * e,
      u * (z - in_ * (1 - 0.35 * Math.cos(j * Math.PI))),
    );
  };
  C.sheet(N, M, bed, {
    tintOf: (i, j) => (i < 2 || i > N - 2 || j < 2 || j > M - 2 ? [0.1, 0.105, 0.1] : [0.46, 0.2, 0.055]),
    wide: 0.75,
    long: 2.1,
    size: 0.12,
    through: 0.8,
  });
  R.tint = [0.95, 0.92, 0.85];
  const lace = (p, f, axis) => {
    R.rope([p, f], 0.0024);
    R.coil(f, axis, 0.0185, 0.0024, 1, { per: 6 });
  };
  for (let j = 0; j <= M; j++)
    for (const i of [0, N]) {
      const p = bed(i, j);
      lace(p, V(p.x, 0, i ? z : -z), V(1, 0, 0));
    }
  for (let i = 1; i < N; i++)
    for (const j of [0, M]) {
      const p = bed(i, j);
      lace(p, V(j ? x : -x, 0, p.z), V(0, 0, 1));
    }
  for (const p of [...q, V(0, 0, -z), V(0, 0, z)]) {
    // webbing up to the ring, with a buckle to set its length
    const d = V(0, 1, 0).sub(p).normalize(),
      s = V(1, 0, 0).addScaledVector(d, -d.x),
      b = (t) => p.clone().addScaledVector(d, t);
    R.tint = [0.4, 0.17, 0.06];
    R.band([b(0), V(0, 0.965, 0)], 0.022, 0.003, s);
    R.tint = [0.16, 0.17, 0.17];
    R.band([p.clone().add(V(0, -0.022, 0)), b(0.07)], 0.03, 0.006, s);
    R.tint = STEEL;
    R.band([b(0.2), b(0.245)], 0.034, 0.01, s, { pic: CORD.steel });
  }
}

// the rope swing's hitch on the limb; the rope itself moves (js/design/swing-rider.js)
function swingTop({ o, R, recA }) {
  const a = o.attach[0],
    top = hitch(R, limbAt(a.limb, a.i, recA), 0.017, 4);
  R.knot(top.clone().add(V(0, -0.05, 0)), UP, 0.017, 2.1);
  R.rope([top, top.clone().add(V(0, -0.12, 0))], 0.017);
}
// One rope of `len` metres from 0 up along +y, as stretch() in js/design/swing-rider.js wants it: the far end has the knots for the hands.
export function swingRope(len) {
  const R = new Shape(11),
    t = len + 0.06;
  R.rope(
    line((u) => V(0, u * len, 0), 13),
    0.017,
    { sides: 7 },
  );
  R.knot(V(0, len + 0.03, 0), UP, 0.017, 3.1);
  R.knot(V(0, len - 0.42, 0), UP, 0.017, 2.4);
  for (let k = 0; k < 9; k++) {
    const c = Math.cos(k * 0.7),
      s = Math.sin(k * 0.7);
    R.rope(
      [V(0, t, 0), V(c * 0.012, t + 0.05, s * 0.012), V(c * 0.024, t + 0.1 + 0.012 * (k % 3), s * 0.024)],
      0.0042,
      { sides: 3 },
    );
  }
  const m = R.mesh('cord');
  m.userData.len = len;
  return m;
}
