// How the ways up and down look (2026-12-17): the figure of js/treehouse/ways.js. Reads only what the rules wrote (ev.way).
//
//   dressWay(k)          k = what js/design/build.js dress() hands on ({ c, ev, T (timber), R (cord), extra: [] }); adds to them
//   railStyle(T, R, style, a, b, H)   one run of a rail in a style of js/scene-format.js RAILS (not 'wood': build.js draws that)
//
// The wooden ladder and the slide are KonstruktJS's (vendor/konstruktjs/, MIT, Max Liebscher): its ladder with handgrips over
// the top, its slide with the rolled edges, the runners and the legs; they stand on the same ground and reach the same floor as
// the rules have them. The rope ladder, the stairs, the pole and the rails are drawn with js/design/shapes.js like the rest
// of the treehouse. Decoration only: what Move mode stands on and climbs is in the rules, the plain parts of
// js/design/draw.js carry the tap.
import * as THREE from 'three';
import { workshop } from '../../vendor/konstruktjs/workshop/frame.js';
import { WAY, stairRail } from './ways.js';
import { cargoNet } from './course-look.js';
import { ladder as konstruktLadder, slide as konstruktSlide } from '../../vendor/konstruktjs/workshop/play-access.js';
import { V, UP, sagging } from '../design/shapes.js';
import { CORD } from '../render/build-materials.js';

const HEMP = [1, 1, 1],
  DARK = [0.92, 0.9, 0.88],
  STEEL = [0.9, 0.9, 0.9];
const LOOK = {
  ladderWidth: 0.5, // m between the stringers of the wooden ladder
  ropeGap: 0.44, // m between the two ropes of a rope ladder
  rung: 0.3, // m from rung to rung
  step: 0.19, // m a step of a stair rises
  rail: WAY.stairRailHeight, // m the hand rail of a stair stands over its treads
};

// KonstruktJS's materials, one of each for all its pieces (it makes new ones for every model)
const MATS = new Map();
function konstruktMaterial(name) {
  if (!MATS.has(name)) {
    const metal = name === 'metal' || name === 'enamel',
      m = new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: name === 'metal' ? 0.5 : name === 'enamel' ? 0.15 : 0,
        roughness: metal ? 0.42 : 0.89,
      });
    m.name = 'konstrukt ' + name;
    MATS.set(name, m);
  }
  return MATS.get(name);
}
// one KonstruktJS structure from a to b ({ x, z }), standing on ground(x, z); null when it cannot stand there
function konstrukt(kind, a, b, options, ground) {
  try {
    const f = workshop(kind, [a, b], options, ground);
    (kind === 'ladder' ? konstruktLadder : konstruktSlide)(f, options);
    const g = f.finish().group;
    g.traverse((m) => {
      if (!m.isMesh) return;
      const old = m.material;
      m.material = konstruktMaterial(old.name);
      old.dispose();
      m.raycast = () => {};
      m.userData.look = true;
      m.castShadow = m.receiveShadow = true;
    });
    return g;
  } catch {
    return null; // the ground is in the way of its legs, or it is too short: the plain one is drawn
  }
}

// ---------------------------------------------------------------- each way
export function dressWay(k) {
  const way = k.ev.way;
  if (!way) return;
  const { c, T, R, extra } = k,
    ground = k.ground;
  if (c.type === 'ladder' && c.params.style === 'net')
    cargoNet(T, R, way); // js/treehouse/course-look.js
  else if (c.type === 'ladder' && c.params.style !== 'rope') {
    const { from, to } = way.look,
      g = konstrukt('ladder', from, to, { endY: to.y, width: LOOK.ladderWidth }, ground);
    if (g) extra.push(g);
    else poleLadder(T, R, from, to, way.t);
  } else if (c.type === 'ladder') ropeLadder(T, R, way);
  else if (c.type === 'pole') firePole(T, R, way);
  else if (c.type === 'stair' && c.params.style === 'straight') straightStair(T, R, way);
  else if (c.type === 'stair') spiralStair(T, R, way);
  else if (c.type === 'slide') {
    const { start, end, color } = way.look,
      g = konstrukt('slide', start, end, { endY: way.Y, width: 0.62, color }, ground);
    if (g) extra.push(g);
    else {
      T.vary(DARK);
      T.beam(start.clone().setY(start.y + 0.2), end.clone(), 0.62, 0.04, { up: UP });
    }
  }
}
// two poles and round rungs tied on: the wooden ladder when KonstruktJS's cannot stand
function poleLadder(T, R, from, to, t) {
  const n = Math.max(2, Math.round((to.y - from.y) / LOOK.rung));
  for (const s of [-1, 1]) {
    T.vary(HEMP, 0.12);
    T.pole(
      from.clone().addScaledVector(t, s * 0.24),
      to
        .clone()
        .addScaledVector(t, s * 0.24)
        .setY(to.y + 0.9),
      0.04,
    );
  }
  for (let i = 1; i < n; i++) {
    const p = from.clone().lerp(to, i / n);
    T.pole(p.clone().addScaledVector(t, -0.27), p.clone().addScaledVector(t, 0.27), 0.022, { crook: 0.003, n: 3 });
  }
}
function ropeLadder(T, R, way) {
  const { from, to } = way.look,
    t = way.t,
    n = Math.max(2, Math.round((to.y - from.y) / LOOK.rung)),
    half = LOOK.ropeGap / 2;
  R.tint = HEMP;
  for (const s of [-1, 1]) {
    const top = to.clone().addScaledVector(t, s * half),
      knot = top
        .clone()
        .addScaledVector(way.n, -0.08)
        .setY(to.y - 0.12); // round the rim joist
    R.rope([knot, top.clone().setY(to.y + 0.02), top.clone().setY(from.y - 0.12)], 0.011);
  }
  for (let i = 0; i < n; i++) {
    const y = from.y + ((to.y - from.y) * i) / n,
      a = from
        .clone()
        .addScaledVector(t, -half - 0.05)
        .setY(y),
      b = from
        .clone()
        .addScaledVector(t, half + 0.05)
        .setY(y);
    T.vary(HEMP, 0.14);
    T.old = 0.3;
    T.pole(a, b, 0.019, { crook: 0.003, n: 3 });
    R.tint = HEMP;
    for (const s of [-1, 1])
      R.coil(
        from
          .clone()
          .addScaledVector(t, s * half)
          .setY(y),
        t,
        0.026,
        0.006,
        2.2,
        { per: 9 },
      );
  }
}
function firePole(T, R, way) {
  const { from, to, post } = way.look,
    top = to.y + 0.08;
  R.tint = STEEL;
  R.bar(from.clone().setY(from.y - 0.1), to.clone(), 0.045, { sides: 14 });
  T.vary(DARK);
  T.old = 0.25;
  T.beam(post.clone().setY(way.Y - 0.3), post.clone().setY(top + 0.1), 0.11, 0.11, { up: way.n });
  T.beam(post.clone().setY(top), to.clone().setY(top), 0.09, 0.12, { up: UP }); // the arm out to the pole
  R.tint = STEEL;
  R.bar(to.clone().setY(top - 0.08), to.clone().setY(top + 0.08), 0.06, { sides: 10 });
  R.bar(from.clone().setY(from.y - 0.05), from.clone().setY(from.y + 0.02), 0.16, { sides: 16 }); // its foot plate
}
function straightStair(T, R, way) {
  const { low, high } = way.look,
    t = way.t,
    w = WAY.stairWidth,
    rise = high.y - low.y,
    n = Math.max(2, Math.round(rise / LOOK.step)),
    up = high.clone().sub(low).normalize(),
    side = (p, s) => p.clone().addScaledVector(t, (s * w) / 2);
  T.vary(DARK);
  T.old = 0.25;
  for (const s of [-1, 1])
    T.beam(side(low, s).setY(low.y - 0.1), side(high, s).setY(high.y - 0.12), 0.05, 0.24, {
      up: t.clone().cross(up).normalize().negate(),
    });
  for (let i = 1; i <= n; i++) {
    const p = low.clone().lerp(high, i / n);
    T.vary(HEMP, 0.1);
    T.old = 0.3;
    T.beam(side(p, -1).setY(p.y - 0.035), side(p, 1).setY(p.y - 0.035), 0.27, 0.04, { up: UP });
  }
  for (const s of [-1, 1]) {
    const { a, b, start, end, radius } = stairRail(way, s);
    T.vary(HEMP, 0.12);
    for (const p of [a, a.clone().lerp(b, 0.5)])
      T.pole(p.clone().setY(p.y - 0.15), p.clone().setY(p.y + LOOK.rail), 0.035);
    T.pole(a.clone().setY(start), b.clone().setY(end), radius, { crook: 0.004 });
  }
}
function spiralStair(T, R, way) {
  const { C, a0, sweep, R: Rad, y0, Y } = way.look,
    steps = Math.max(3, Math.round((Y - y0) / LOOK.step)),
    at = (a, r, y) => V(C.x + Math.cos(a) * r, y, C.z + Math.sin(a) * r);
  T.vary(DARK);
  T.old = 0.2;
  T.pole(V(C.x, y0 - 0.2, C.z), V(C.x, Y + 1.05, C.z), 0.1, { taper: 0.92, crook: 0.003 });
  for (let i = 1; i <= steps; i++) {
    const a = a0 + (sweep * i) / steps,
      y = y0 + ((Y - y0) * i) / steps;
    T.vary(HEMP, 0.12);
    T.old = 0.3;
    T.beam(at(a, 0.06, y - 0.03), at(a, Rad, y - 0.03), 0.3, 0.045, { up: UP }); // a tread, from the post out
  }
  const rail = [],
    n = Math.max(8, Math.round(sweep * 6));
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    rail.push(at(a, Rad - 0.04, y0 + ((Y - y0) * i) / n + LOOK.rail));
  }
  T.vary(HEMP, 0.1);
  T.tube(rail, 0.028, { sides: 7 });
  for (let i = 2; i <= steps; i += 2) {
    const a = a0 + (sweep * i) / steps,
      y = y0 + ((Y - y0) * i) / steps;
    T.pole(at(a, Rad - 0.04, y - 0.05), at(a, Rad - 0.04, y + LOOK.rail), 0.016, { crook: 0.002, n: 3 });
  }
}

// ---------------------------------------------------------------- rails in other styles, along a run from a to b at the floor (y 0 of the frame), H high
export function railStyle(T, R, style, a, b, H) {
  const d = b.clone().sub(a),
    L = d.length();
  if (L < 0.05) return;
  d.divideScalar(L);
  const out = V(d.z, 0, -d.x),
    Y = (p, y) => p.clone().setY(y),
    n = Math.max(1, Math.round(L / 1.2)),
    posts = Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n));
  if (style === 'boards') {
    for (const p of posts) {
      T.vary(DARK);
      T.old = 0.25;
      T.beam(Y(p, -0.16), Y(p, H + 0.02), 0.085, 0.085, { up: out });
    }
    const k = Math.max(2, Math.round(L / 0.125));
    for (let i = 0; i < k; i++) {
      const p = a
        .clone()
        .lerp(b, (i + 0.5) / k)
        .addScaledVector(out, 0.055);
      T.vary(HEMP, 0.12);
      T.old = 0.3;
      T.beam(Y(p, 0.02), Y(p, H - 0.06), 0.1, 0.022, { up: out });
    }
    T.vary(DARK);
    T.beam(Y(a, H + 0.02), Y(b, H + 0.02), 0.15, 0.04, { up: UP });
  } else if (style === 'cable') {
    for (const p of posts) {
      T.vary(DARK);
      T.old = 0.2;
      T.beam(Y(p, -0.16), Y(p, H - 0.02), 0.09, 0.09, { up: out });
    }
    T.beam(Y(a, H), Y(b, H), 0.12, 0.05, { up: UP });
    R.tint = STEEL;
    for (let y = 0.12; y < H - 0.05; y += 0.13) R.rope([Y(a, y), Y(b, y)], 0.0035, { pic: CORD.steel });
  } else if (style === 'rope') {
    for (const p of posts) {
      T.vary(HEMP, 0.12);
      T.old = 0.3;
      T.pole(Y(p, -0.16), Y(p, H + 0.06), 0.04, { crook: 0.006 });
    }
    R.tint = HEMP;
    for (const y of [H, 0.5])
      for (let i = 0; i < n; i++) {
        const p = Y(posts[i], y),
          q = Y(posts[i + 1], y);
        R.rope(sagging(p, q, 0.06, 9), 0.016);
        R.coil(p, UP, 0.05, 0.01, 2, { per: 9 });
      }
  } else if (style === 'branch') {
    for (const p of posts) {
      T.vary(HEMP, 0.2);
      T.old = 0.6;
      T.pole(Y(p, -0.16), Y(p, H + 0.1), 0.045, { crook: 0.03, n: 6 });
    }
    T.old = 0.7;
    T.pole(Y(a, H).addScaledVector(d, -0.08), Y(b, H).addScaledVector(d, 0.08), 0.038, {
      crook: 0.035,
      n: 9,
      taper: 0.7,
    });
    for (let i = 0; i < n; i++) {
      const p = posts[i],
        q = posts[i + 1];
      T.pole(Y(p, 0.12), Y(q, H - 0.12), 0.022, { crook: 0.04, n: 6, taper: 0.6 });
      T.pole(Y(q, 0.2), Y(p.clone().lerp(q, 0.4), H - 0.25), 0.018, { crook: 0.05, n: 5, taper: 0.5 });
    }
  }
}
