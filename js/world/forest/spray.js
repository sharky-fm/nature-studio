// The leafy ends of branches, leaf by leaf: the one set of shapes that every crown of the place is made of, the forest's
// trees (archetypes.js), the shrubs, and the modelled trees a design can hang on (js/world/tree-grow.js).
//
//   within arm's reach and some 12 m more  the spray itself: twigs, and leaves that are bent, tilted and overlap (close-leaves.js)
//   farther                                a bent card with a picture of the very same spray (sprayCard below), or a clump
//
// The pictures (assets/forest/leaves.webp) are photographs of these shapes, taken by tools/forest/bake.mjs, so a card and
// the spray that takes its place have their leaves in the same spots. Change anything here and the pictures must be taken
// again: node tools/forest/bake.mjs
//
// Plain arrays, no three.js, no DOM. A spray grows from 0, 0, 0 along +Y, its upper side towards +Z; 1 = its own length.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t;
function rng(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// cells of assets/forest/leaf-one.webp (4 x 3, tools/forest/leaf_one.py); the blade takes BLADE of a cell's height
const CELL = {
    redOak: 0,
    whiteOak: 1,
    hickory: 2,
    beech: 3,
    tulipA: 4,
    tulipB: 5,
    maple: 6,
    twig: 7,
    hemlock: 8,
    spice: 9,
    chestnutOak: 10,
    dry: 11,
  },
  BLADE = [0.1, 0.97];
export const leafUv = (name) => {
  const c = CELL[name],
    u = (c % 4) / 4,
    v = 1 - Math.floor(c / 4) / 3,
    e = 0.003;
  return { left: u + e, right: u + 0.25 - e, stem: v - 1 / 3 + e, tip: v - e };
}; // one leaf, v up

// long: the spray in metres, as drawn at scale 1.  leaf: length of a blade in metres, stalk: of its stalk.  n: leaves (hickory: leaves of 5 to 7 leaflets)
// twigs: side twigs, reach: their length, spread: the angle they leave at, opposite: in pairs.  tilt: how far blades turn away from level
// wide: half the width of a blade's picture.  ends: share of the leaves that crowd at the twigs' ends.  fold: how far a blade is folded up along its middle
const KIND = {
  oak: {
    long: 1.2,
    cells: [0, 0, 1, 10],
    leaf: 0.15,
    stalk: 0.018,
    n: 104,
    twigs: 13,
    reach: 0.47,
    spread: 0.92,
    tilt: 0.62,
    wide: 0.46,
    ends: 0.4,
    fold: 0.22,
  },
  tulip: {
    long: 1.2,
    cells: [4, 5],
    leaf: 0.122,
    stalk: 0.075,
    n: 98,
    twigs: 12,
    reach: 0.45,
    spread: 0.88,
    tilt: 0.66,
    wide: 0.5,
    ends: 0.12,
    fold: 0.16,
  },
  beech: {
    long: 1.1,
    cells: [3],
    leaf: 0.092,
    stalk: 0.008,
    n: 168,
    twigs: 15,
    reach: 0.52,
    spread: 0.98,
    tilt: 0.34,
    wide: 0.34,
    ends: 0,
    fold: 0.14,
  },
  maple: {
    long: 1.1,
    cells: [6],
    leaf: 0.09,
    stalk: 0.06,
    n: 148,
    twigs: 14,
    reach: 0.47,
    spread: 0.86,
    tilt: 0.58,
    wide: 0.52,
    ends: 0.25,
    fold: 0.18,
    opposite: true,
  },
  hickory: {
    long: 1.2,
    cells: [2],
    leaf: 0.125,
    stalk: 0.06,
    n: 30,
    twigs: 8,
    reach: 0.34,
    spread: 0.9,
    tilt: 0.42,
    wide: 0.26,
    ends: 0.3,
    fold: 0.16,
    compound: true,
  },
  hemlock: {
    long: 1.2,
    cells: [8],
    leaf: 0.17,
    stalk: 0,
    n: 150,
    twigs: 20,
    reach: 0.5,
    spread: 1.05,
    tilt: 0.16,
    wide: 0.17,
    ends: 0,
    fold: 0.05,
  },
  // of the understory: short shoots with leaves as large as those above
  'beech-s': {
    long: 0.62,
    cells: [3],
    leaf: 0.086,
    stalk: 0.006,
    n: 58,
    twigs: 8,
    reach: 0.5,
    spread: 0.98,
    tilt: 0.26,
    wide: 0.34,
    ends: 0,
    fold: 0.12,
  },
  'maple-s': {
    long: 0.6,
    cells: [6],
    leaf: 0.092,
    stalk: 0.05,
    n: 42,
    twigs: 8,
    reach: 0.44,
    spread: 0.9,
    tilt: 0.45,
    wide: 0.52,
    ends: 0.25,
    fold: 0.16,
    opposite: true,
  },
  'spice-s': {
    long: 0.62,
    cells: [9],
    leaf: 0.098,
    stalk: 0.01,
    n: 54,
    twigs: 8,
    reach: 0.48,
    spread: 0.9,
    tilt: 0.5,
    wide: 0.26,
    ends: 0.1,
    fold: 0.22,
  },
  twig: { long: 1.3, cells: [], n: 0, twigs: 8, sub: 3, reach: 0.58, spread: 0.62 }, // with the leaves off: what is left of any of them
};
export const SPRAY_KINDS = Object.keys(KIND),
  VARIANTS = 2;
export const sprayLong = (kind) => KIND[kind].long;
export const PICTURE = [0.96, 1.2],
  BACK = 0.04; // width and height of a spray's picture in lengths of the spray; it starts BACK below its foot
// how far a spray hangs at a place of it: it arches over its length and to both sides. Cards are bent the same way
export const hang = (x, y) => -0.13 * y * y - 0.42 * x * x;
const keepIn = (p) => [
  0.43 * Math.tanh(p[0] / 0.43),
  p[1] < 0.84 ? p[1] : 0.84 + 0.16 * Math.tanh((p[1] - 0.84) / 0.16),
  p[2],
]; // twigs stay inside the picture

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit = (a) => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };

// One spray: { position, normal, base (of a leaf: where its stalk sits, of wood: its middle line), uv, aux, index, light (the same with half the triangles, for a few metres away) }. aux = [0 wood | 1 leaf, its turn to appear (0..1), how far it flutters (0 at its stalk, 1 at its tip), its shade / 1.2]
const made = new Map();
export const keepSpray = (m) => {
  const k = m.kind + m.variant;
  if (!made.has(k)) made.set(k, m);
}; // one that was made elsewhere (grow.js)
export function sprayModel(kind, variant = 0) {
  const key = kind + variant;
  if (made.has(key)) return made.get(key);
  const K = KIND[kind],
    R = rng(kind.length * 977 + kind.charCodeAt(0) * 31 + kind.charCodeAt(kind.length - 1) * 7 + variant * 4801),
    P = [],
    B = [],
    N = [],
    T = [],
    X = [],
    I = [],
    J = [],
    u1 = 1 / K.long;
  const push = (p, n, uv, x, at = p) => {
    P.push(...p);
    B.push(...at);
    N.push(...n);
    T.push(...uv);
    X.push(...x);
    return P.length / 3 - 1;
  };
  const uvOf = (cell, u, v) => [((cell % 4) + u) / 4, 1 - (Math.floor(cell / 4) + 1 - v) / 3]; // v up
  // the wood: ribbons. Close by they turn to whoever looks (close-leaves.js), so one is enough
  const ribbon = (pts, r0, r1) => {
    if (!K.n) {
      r0 *= 1.6;
      r1 *= 1.6;
    }
    for (let i = 0, last = -1; i < pts.length; i++) {
      const d = unit(add(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)], -1)),
        s = unit(cross(d, [0, 0, 1])),
        n = unit(cross(s, d)),
        r = mix(r0, r1, i / (pts.length - 1)),
        v = i / (pts.length - 1);
      const a = push(add(pts[i], s, -r), n, uvOf(CELL.twig, 0.1, 0.05 + 0.9 * v), [0, 0, 0, 0.83], pts[i]);
      push(add(pts[i], s, r), n, uvOf(CELL.twig, 0.5, 0.05 + 0.9 * v), [0, 0, 0, 0.83], pts[i]);
      if (i) for (const q of [I, J]) q.push(last, last + 1, a, a, last + 1, a + 1);
      last = a;
    }
  };
  const bow = (R() - 0.5) * 0.16,
    wig = R() * 6,
    mainAt = (t) => {
      const x = bow * t * t + 0.022 * Math.sin(t * 5 + wig),
        y = t * 0.8;
      return [x, y, hang(x, y)];
    };
  const lineOf = (f, n) => Array.from({ length: n + 1 }, (_, i) => f(i / n)),
    main = lineOf(mainAt, 5);
  ribbon(main, 0.0052 * u1, 0.0017 * u1);
  const twigs = [{ at: mainAt, from: 0.3, len: 0.8, main: true }];
  for (let i = 0; i < K.twigs; i++) {
    const row = K.opposite ? Math.floor(i / 2) : i,
      rows = K.opposite ? Math.ceil(K.twigs / 2) : K.twigs,
      f = 0.09 + (0.78 * (row + 0.3 * R())) / Math.max(1, rows - 1),
      o = mainAt(Math.min(f, 0.95)),
      side = i % 2 ? 1 : -1;
    // in leaf a spray is even; bare it shows how uneven it really is: some shoots long, some stunted, all striving up and out of the plane
    const a = side * K.spread * (K.n ? 0.82 + 0.36 * R() : 0.55 + 0.9 * R()),
      L = K.reach * (1.1 - 0.5 * Math.abs(f - 0.3) - 0.45 * f * f) * (K.n ? 0.78 + 0.4 * R() : 0.35 + 0.85 * R()),
      curl = -side * (K.n ? 0.15 + 0.4 * R() : 0.9 * R() - 0.15),
      lift = (R() - 0.35) * (K.n ? 0.22 : 0.8);
    const at = (t) => {
      const b = a + curl * t,
        x = o[0] + Math.sin(b) * L * t,
        y = o[1] + Math.cos(b) * L * t;
      return keepIn([x, y, hang(x, y) + lift * L * t * (1.6 - t)]);
    };
    twigs.push({ at, from: 0.2, len: L });
    ribbon(lineOf(at, K.n ? 2 : 3), 0.0026 * u1, 0.0011 * u1);
    for (let j = 0; j < (K.sub || 0); j++) {
      // bare twigs show how they divide
      const t0 = 0.24 + (0.66 * (j + 0.8 * R())) / K.sub,
        q = at(t0),
        b = a + curl * t0 + (j % 2 ? 1 : -1) * (0.42 + 0.4 * R()),
        l = L * (0.5 - 0.22 * t0) * (0.4 + 1.0 * R()),
        up = (R() - 0.2) * 0.5,
        end = (f) => [q[0] + Math.sin(b) * l * f, q[1] + Math.cos(b) * l * f, q[2] + up * l * f * f];
      ribbon([q, end(0.5), end(1)], 0.0015 * u1, 0.0009 * u1);
    }
  }
  // one blade on its stalk. `out` the way it points, `up` the way its upper side looks (both unit), all in lengths of the spray
  let count = 0;
  const leaves = []; // [first point, last point, middle, shade]
  const blade = (cell, from, out, up, L, stalk, rank, shade) => {
    const first = P.length / 3;
    blade1(cell, from, out, up, L, stalk, rank);
    leaves.push([first, P.length / 3, add(from, out, stalk + L * 0.5), shade]);
  };
  const blade1 = (cell, from, out, up, L, stalk, rank) => {
    const side = unit(cross(out, up));
    up = unit(cross(side, out));
    let at = from;
    if (stalk > 0.02 * u1) {
      // a long stalk is a hair of its own
      const e = add(add(from, out, stalk), up, stalk * 0.12),
        s = add([0, 0, 0], side, 0.0011 * u1),
        b = P.length / 3;
      for (const [p, v, f] of [
        [from, 0.1, 0],
        [e, 0.5, 0.3],
      ]) {
        push(add(p, s, -1), up, uvOf(cell, 0.497, v * BLADE[0] * 0.8), [1, rank, f, 1], from);
        push(add(p, s), up, uvOf(cell, 0.503, v * BLADE[0] * 0.8), [1, rank, f, 1], from);
      }
      I.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      at = e;
    }
    // three lines of three points: folded up along the middle, the tip bent down
    const w = L * K.wide,
      fold = K.fold * (0.4 + 1.2 * R()),
      droop = 0.1 + 0.34 * R(),
      b = P.length / 3,
      v0 = stalk > 0.02 * u1 ? BLADE[0] - 0.015 : 0.02;
    for (let r = 0; r < 3; r++) {
      const t = r / 2,
        along = L * t,
        mid = add(add(at, out, along * (1 - 0.12 * droop * t)), up, -L * droop * t * t);
      for (let c = -1; c <= 1; c++) {
        const p = add(add(mid, side, c * w * (1 - 0.1 * fold)), up, c ? w * fold : 0),
          n = unit(add(add(up, side, -c * fold * 1.3), out, 2 * droop * t));
        push(p, n, uvOf(cell, 0.5 + c * K.wide * 0.87, mix(v0, 0.995, t)), [1, rank, 0.3 + 0.7 * t, 1], from);
      }
    }
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 2; c++) {
        const s = b + r * 3 + c;
        I.push(s, s + 1, s + 3, s + 3, s + 1, s + 4);
      }
    for (let c = 0; c < 2; c++) J.push(b + c, b + c + 1, b + 6 + c, b + 6 + c, b + c + 1, b + 7 + c);
    count++;
  };
  // where leaves sit: along the twigs, on both sides in turn, some crowded at the ends
  const total = twigs.reduce((a, t) => a + t.len * (t.main ? 0.7 : 1), 0);
  let k = 0;
  if (K.n)
    for (const t of twigs) {
      const m = Math.max(2, Math.round((K.n * t.len * (t.main ? 0.7 : 1)) / total));
      for (let i = 0; i < m; i++, k++) {
        const crowd = i / m < K.ends,
          u = crowd ? 0.9 + 0.1 * R() : mix(t.from, 1, (i + 0.5 * R()) / m),
          tip = !crowd && i === m - 1,
          o = t.at(Math.min(1, u)),
          q = t.at(Math.max(0, u - 0.08)),
          along = unit(add(o, q, -1)),
          left = unit(cross([0, 0, 1], along));
        const s = K.opposite ? (i % 2 ? 1 : -1) : i % 2 ? 1 : -1,
          a = tip ? (R() - 0.5) * 0.5 : crowd ? (R() - 0.5) * 3.6 : s * (0.72 + 0.55 * R()),
          rise = crowd ? (R() - 0.4) * 0.9 : (R() - 0.5) * K.tilt * 0.7;
        const out = unit([
          along[0] * Math.cos(a) + left[0] * Math.sin(a),
          along[1] * Math.cos(a) + left[1] * Math.sin(a),
          along[2] * Math.cos(a) + rise - 0.1,
        ]);
        let up = [(R() - 0.5) * 2 * K.tilt, (R() - 0.5) * 2 * K.tilt, 1];
        up = unit(add(up, out, -dot(up, out)));
        const L = K.leaf * u1 * (0.66 + 0.5 * Math.sqrt(R())) * (tip ? 1.05 : 1),
          stalk = K.stalk * u1 * (0.6 + 0.8 * R()),
          rank = (k * 0.618034) % 1,
          shade = R();
        if (!K.compound) {
          blade(K.cells[Math.floor(R() * K.cells.length)], o, out, up, L, stalk, rank, shade);
          continue;
        }
        // a feather of leaflets: pairs along a stalk and one at its end
        const pairs = R() < 0.6 ? 2 : 3,
          long = L * (0.85 + 0.5 * pairs),
          side2 = unit(cross(out, up)),
          end = (f) => add(add(o, out, stalk + long * f), up, -0.22 * long * f * f);
        ribbon([o, end(0.5), end(1)], 0.0013 * u1, 0.0007 * u1);
        for (let p = 0; p < pairs; p++)
          for (const g of [-1, 1]) {
            const f = 0.3 + (0.62 * p) / Math.max(1, pairs - 0.5),
              o2 = unit(add(add([0, 0, 0], out, 0.62), side2, g * 0.85));
            blade(
              K.cells[0],
              end(f),
              unit(add(o2, up, -0.18 * R())),
              up,
              L * (0.72 + 0.2 * p) * (0.9 + 0.2 * R()),
              0,
              rank,
              shade,
            );
          }
        blade(K.cells[0], end(0.97), unit(add(out, up, -0.35)), up, L * 1.08, 0, rank, shade);
      }
    }
  // a leaf under others gets less light
  for (const [a, b, p, shade] of leaves) {
    let over = 0;
    for (const [, , q] of leaves) {
      const z = q[2] - p[2],
        d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (z > 0.008 && d < K.leaf * u1 * 0.8) over += (1 - d / (K.leaf * u1 * 0.8)) * Math.min(1, z / 0.03);
    }
    const v = (0.76 + 0.42 * shade) * (1 - 0.5 * Math.min(1, over * 0.45));
    for (let i = a; i < b; i++) X[i * 4 + 3] = v / 1.2;
  }
  const m = {
    kind,
    variant,
    long: K.long,
    leaves: count,
    position: Float32Array.from(P),
    base: Float32Array.from(B),
    normal: Int8Array.from(N, (v) => Math.round(clamp(v, -1, 1) * 127)),
    uv: Float32Array.from(T),
    aux: Uint8Array.from(X, (v) => Math.round(clamp(v, 0, 1) * 255)),
    index: Uint16Array.from(I),
    light: Uint16Array.from(J),
  };
  made.set(key, m);
  return m;
}

// The card of a spray: calls put(x, y, z, u, v) for its 2 x 3 points (in lengths of the spray, u and v over its picture): a low
// roof, so that it has a body from every side. CARD_INDEX: its four triangles, counted from the first point.
export const CARD_INDEX = [0, 1, 3, 3, 1, 4, 1, 2, 4, 4, 2, 5];
export function sprayCard(put) {
  for (const r of [0, 1])
    for (let c = -1; c <= 1; c++) {
      const x = (c * PICTURE[0]) / 2,
        y = r * PICTURE[1] - BACK;
      put(x, y, hang(x, y) + (r ? 0.03 : 0), c * 0.5 + 0.5, r);
    }
}

// A clump: a patch of crown, some two metres of it, on two half cards that meet in a ridge (along +Y) and lean back from it
// (+Z faces out of the crown): from no side a flat plate. put(x, y, z, u, v) for its six corners, in halves of its size.
const LEAN = 0.62,
  COS = Math.cos(LEAN),
  SIN = Math.sin(LEAN);
export const CLUMP_INDEX = [0, 1, 2, 2, 1, 3, 0, 4, 1, 1, 4, 5];
export function clumpCard(put, turn = 0) {
  for (const [u, v] of [
    [0, -1],
    [0, 1],
    [-0.94, -0.54],
    [-0.94, 0.54],
    [0.94, -0.54],
    [0.94, 0.54],
  ]) {
    // six corners round the patch, not four: a third less to fill
    const [a, b] = [
      [u, v],
      [-u, v],
      [v, u],
      [-v, u],
    ][turn & 3];
    put(u * COS, v, 0.3 - Math.abs(u) * SIN, a * 0.5 + 0.5, b * 0.5 + 0.5); // the same picture four ways
  }
}

// Where each picture lies in assets/forest/leaves.webp, in pixels from its top left: [x, y, width, height]
export const SHEET = [2048, 3792],
  TILE = {},
  CLUMPS = 3;
['oak', 'tulip', 'beech', 'maple', 'hickory', 'hemlock'].forEach((kind, i) => {
  for (const v of [0, 1]) {
    const k = i * 2 + v;
    TILE[kind + v] = [(k % 4) * 512, Math.floor(k / 4) * 640, 512, 640];
  }
  for (let v = 0; v < CLUMPS; v++) TILE[kind + '-clump' + v] = [i * 341, 2344 + v * 341, 340, 340];
});
['beech-s', 'maple-s', 'spice-s'].forEach((kind, i) => {
  for (const v of [0, 1]) TILE[kind + v] = [(i * 2 + v) * 341, 1920, 340, 424];
});
for (const v of [0, 1]) TILE['twig' + v] = [v * 341, 3368, 340, 424];
export const tileUv = (name) => {
  const [x, y, w, h] = TILE[name];
  return [x / SHEET[0], 1 - (y + h) / SHEET[1], w / SHEET[0], h / SHEET[1]];
}; // [u, v, width, height], v up
