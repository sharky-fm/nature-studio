// What grows and lies on the ground of a place besides the grass and the dead leaves of js/world/forest-floor.js: wild
// flowers in open ground, low plants along paths, ferns and spring flowers in the shade, sedges and rushes at the water,
// nettles and brambles at the edge of the wood; and stones: scree under steep ground and at the foot of rock walls, gravel
// at the water and on paths, bedrock that comes out of a slope. Nothing here is solid: a body walks through all of it, as
// through the grass, so what Move mode stands on and runs into does not change.
//
// Pure: no page and no three.js, so it runs in node (tests/plants.test.mjs). js/world/forest-floor.js places these kinds
// with its own rules for distance and density; tools/plants/bake.mjs makes their shapes into assets/plants/.
//   const P = profileOf(siteName)          what this place grows and what its stone is
//   KINDS_MORE.meadow.grow(c, r)            → height in metres (0: nothing here); c = the ground (ground-maps at + c.P)
//   KINDS_MORE.meadow.pick(c, r)            → the species (or stone shape) for that spot
// The shapes come from two MIT projects by Max Liebscher: plants from WeedsJS (vendor/weedsjs), stones from GeoloJS
// (vendor/geolojs). CREDITS.md says more.

// ---------------------------------------------------------------- the shapes that are baked (tools/plants/bake.mjs)
// species: [shapes for far off, shapes for close up], each a variant of the WeedsJS 'far' and 'mid' level. One each: every
// shape is one more draw call, and turning and sizing each plant already makes them differ
export const PLANTS = {
  oxeyeDaisy: [1, 1],
  redClover: [1, 1],
  brownKnapweed: [1, 1],
  yarrow: [1, 1],
  wildCarrot: [1, 1],
  chicory: [1, 1],
  greatBurnet: [1, 1],
  bugloss: [1, 1],
  mullein: [1, 0],
  thistle: [1, 1],
  whiteClover: [1, 1],
  daisy: [1, 1],
  plantain: [1, 1],
  dandelion: [1, 1],
  woodFern: [1, 1],
  woodAnemone: [1, 1],
  wildGarlic: [1, 1],
  hartsTongue: [1, 0],
  sedge: [1, 1],
  rush: [1, 1],
  yellowIris: [1, 1],
  marshMarigold: [1, 1],
  cattail: [1, 0],
  nettle: [1, 1],
  bramble: [1, 0],
};
// stone: GeoloJS lithologies and kinds of piece; seeds per kind; levels 'far' (42 triangles) and 'mid' (110)
export const ROCKS = {
  liths: ['granite', 'limestone'],
  pieces: { talus: 2, pebble: 2, chip: 1, slab: 1, field: 1 },
};

// ---------------------------------------------------------------- places
// mix: species and weight. density: 0..1 for each kind (0 = none of it here). rock: the stone of the place.
// wild: open ground is not mown (an alpine meadow, a canyon), so flowers stand in all of it, not only towards the trees.
// tone: the stone's colour is GeoloJS's times this, to sit with the light and the ground of the place
const TEMPERATE = {
  name: 'temperate',
  rock: 'granite',
  tone: 0.55,
  wild: 0,
  density: { meadow: 1, low: 1, wood: 1, wet: 1, edge: 1, scree: 0.7, gravel: 1, outcrop: 1 },
  meadow: { oxeyeDaisy: 3, redClover: 1.5, wildCarrot: 2, chicory: 2, yarrow: 2, brownKnapweed: 1 },
  low: { whiteClover: 3, plantain: 3, dandelion: 2, daisy: 1 },
  wood: { woodFern: 4, woodAnemone: 3, wildGarlic: 2, hartsTongue: 0.4 },
  wet: { sedge: 3, rush: 3, yellowIris: 1, marshMarigold: 1.5, cattail: 0.4 },
  edge: { nettle: 3, bramble: 3, thistle: 0.6, mullein: 0.4 },
};
export const PROFILES = {
  temperate: TEMPERATE,
  // an alpine hill: hay-meadow flowers all over the open slopes, limestone scree
  alpine: {
    ...TEMPERATE,
    name: 'alpine',
    rock: 'limestone',
    tone: 0.6,
    wild: 1,
    density: { ...TEMPERATE.density, meadow: 0.8, scree: 1, edge: 0.6 },
    meadow: { yarrow: 3, oxeyeDaisy: 3, redClover: 1.5, brownKnapweed: 2, greatBurnet: 0.7 },
    edge: { thistle: 2, mullein: 1, nettle: 2 },
  },
  // a dry sandstone valley: plants of dry, stony ground; ferns only in the shade and the spray of the fall; pale stone
  canyon: {
    ...TEMPERATE,
    name: 'canyon',
    rock: 'limestone',
    tone: 0.62,
    wild: 1,
    density: { ...TEMPERATE.density, meadow: 0.55, low: 0.5, scree: 1, outcrop: 1 },
    meadow: { yarrow: 3, wildCarrot: 2, bugloss: 1, chicory: 1, oxeyeDaisy: 1, mullein: 0.7, thistle: 0.7 },
    low: { plantain: 2, dandelion: 2 },
    wood: { woodFern: 3, hartsTongue: 0.7 },
    edge: { mullein: 2, thistle: 2, bramble: 1 },
  },
  // a rain forest: no meadows; broad leaves and ferns on the floor, sedges at the river
  tropic: {
    ...TEMPERATE,
    name: 'tropic',
    rock: 'granite',
    wild: 0,
    density: { meadow: 0, low: 0, wood: 1, wet: 1, edge: 0.4, scree: 0.6, gravel: 1, outcrop: 0.8 },
    wood: { woodFern: 4, wildGarlic: 2, hartsTongue: 0.6 },
    wet: { sedge: 3, rush: 2, cattail: 0.5 },
    edge: { bramble: 1 },
  },
};
const BY_SITE = { 'ski-hill': 'alpine', 'high-cliffs': 'canyon', rainforest: 'tropic' };
export const profileOf = (site) => PROFILES[BY_SITE[site] || 'temperate'];

// ---------------------------------------------------------------- the rules
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
export function hash(ix, iz, salt) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// slow patches, 0..1 (the same kind of noise as forest-floor.js)
const noise = (x, z) =>
  0.5 + 0.25 * (Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.23)) + Math.sin(z * 0.37 + 1.3 * Math.sin(x * 0.19 + 2)));
// drifts: where a kind stands thick and where there is none, metres across ~ 1 / f
const drift = (c, f, salt) => clamp(noise(c.x * f + salt, c.z * f - salt * 0.7) * 2.2 - 0.7, 0, 1);
// how high the water stands over the ground here, metres (< 0: dry): the creek's level or the site's own water map (ponds)
const water = (c) => Math.max(c.brim, c.water ?? -16);
// how open the ground is (grass in the sun) and how wild (nobody mows it): the same sums as forest-floor.js
const open = (c) => Math.max(c.grass * (1 - c.closed * 0.45), (1 - c.closed) * 0.8) * (1 - c.path);
const wild = (c) => c.P.wild || Math.min(1, 4 * c.closed * (1 - c.closed) + c.brush + c.steep * 1.5 + 0.5 * c.damp);

// one name of a weighted list; species grow in clumps: within a cell of `cell` metres most spots take the cell's own
function choose(mix, c, r, cell, salt) {
  const names = Object.keys(mix);
  let sum = 0;
  for (const n of names) sum += mix[n];
  const u = r(21) < 0.72 ? hash(Math.floor(c.x / cell), Math.floor(c.z / cell), salt) : r(22);
  let t = u * sum;
  for (const n of names) if ((t -= mix[n]) < 0) return n;
  return names[names.length - 1];
}
// the height of a species in metres (WeedsJS catalog, rounded); a stone's is its width
export const HEIGHT = {
  oxeyeDaisy: 0.67,
  redClover: 0.36,
  brownKnapweed: 0.8,
  yarrow: 0.7,
  wildCarrot: 0.98,
  chicory: 1.05,
  greatBurnet: 0.98,
  bugloss: 0.86,
  mullein: 1.6,
  thistle: 1.05,
  whiteClover: 0.074,
  daisy: 0.068,
  plantain: 0.11,
  dandelion: 0.1,
  woodFern: 0.77,
  woodAnemone: 0.17,
  wildGarlic: 0.3,
  hartsTongue: 0.54,
  sedge: 0.62,
  rush: 0.8,
  yellowIris: 0.91,
  marshMarigold: 0.36,
  cattail: 1.65,
  nettle: 1.03,
  bramble: 1.15,
};
const tall = (name, r, lo = 0.72, hi = 1.12) => HEIGHT[name] * (lo + (hi - lo) * r(4));

// Every kind: step = size of a square in metres (one spot each), reach = how far from the camera, room = most at once (high
// quality; the tiers scale it), tilt = lies on the slope (1) or stands up (0), bend = in the wind, near = within this many
// metres the finer shape (0: one level only), flora = plants (flora density) or rock = stones (prop density), sink = share of its
// height in the ground, wet = may stand at and in the water, steep = needs the slope for its rule, foot = needs `c.foot`
// (the foot of a rock wall), cast = throws a shadow, pieces = the GeoloJS pieces a stone kind takes, least = none of it
// below this density (the quality tiers: a slow phone gets only the kinds one sees most), margin = share of the reach placed
// beyond it, so that a walk has time (more: placed again less often; forest-floor.js has 0.14 for its own kinds).
// grow(c, r) → 1 when something stands here; pick(c, r) → its shape; size(shape, c, r) → its height (a stone: width) in metres.
export const KINDS_MORE = {
  meadow: {
    flora: true,
    step: 0.8,
    reach: 30,
    margin: 0.22,
    room: 1300,
    tilt: 0.12,
    bend: 0.55,
    near: 5,
    grow(c, r) {
      if (water(c) > -0.15) return 0;
      const o = open(c);
      if (o < 0.3) return 0;
      const p = o * (0.28 + 0.7 * wild(c)) * (0.15 + 0.85 * drift(c, 0.06, 3)) * c.P.density.meadow;
      return r(3) < p ? 1 : 0;
    },
    pick: (c, r) => choose(c.P.meadow, c, r, 3.5, 11),
    size: (name, c, r) => tall(name, r) * (0.8 + 0.25 * wild(c)),
  },
  // low plants of a trodden lawn and of the edges of paths
  low: {
    flora: true,
    least: 0.4,
    step: 0.5,
    reach: 11,
    margin: 0.22,
    room: 900,
    tilt: 0.85,
    bend: 0.15,
    near: 3.5,
    grow(c, r) {
      if (water(c) > -0.1 || c.path > 0.85) return 0;
      const lawn = Math.max(c.grass, (1 - c.closed) * 0.7) * (1 - c.path),
        edge = 4 * c.path * (1 - c.path);
      const p = (lawn * 0.27 * (1 - 0.6 * wild(c)) + edge * 0.85) * c.P.density.low;
      return r(3) < p ? 1 : 0;
    },
    pick: (c, r) => choose(c.P.low, c, r, 1.6, 13),
    size: (name, c, r) => tall(name, r, 0.8, 1.3),
  },
  // the floor of the wood: ferns where it is damp or steep, spring flowers on the level
  wood: {
    flora: true,
    steep: true,
    step: 1.2,
    reach: 30,
    margin: 0.22,
    room: 700,
    tilt: 0.3,
    bend: 0.25,
    near: 5,
    grow(c, r) {
      if (water(c) > -0.12 || c.closed < 0.25) return 0;
      const p =
        c.closed *
        (1 - c.path) *
        (0.32 + 0.7 * c.damp + 0.64 * c.steep) *
        (0.2 + 0.8 * drift(c, 0.08, 7)) *
        c.P.density.wood;
      return r(3) < p ? 1 : 0;
    },
    pick(c, r) {
      const n = choose(c.P.wood, c, r, 4, 17);
      return n === 'hartsTongue' && c.steep < 0.25 ? 'woodFern' : n; // hart's-tongue on banks and ledges
    },
    size: (name, c, r) => tall(name, r, 0.65, 1.15),
  },
  // the edge of the water: a band from half a metre over it to a hand's breadth in it
  wet: {
    flora: true,
    wet: true,
    step: 0.6,
    reach: 26,
    margin: 0.22,
    room: 900,
    tilt: 0.15,
    bend: 0.45,
    near: 5,
    grow(c, r) {
      const w = water(c);
      if (w > 0.12) return 0;
      const band = w > -0.6 ? 1 - Math.abs(w + 0.2) / 0.42 : 0,
        p = (Math.max(0, band) * 0.95 + c.damp * 0.14 * (1 - c.closed)) * (1 - c.path) * c.P.density.wet;
      return r(3) < p ? 1 : 0;
    },
    pick(c, r) {
      const n = choose(c.P.wet, c, r, 2.5, 19);
      return water(c) > 0.02 && !(n in IN_WATER) ? (c.P.wet.cattail ? 'cattail' : 'rush') : n;
    },
    size: (name, c, r) => tall(name, r),
  },
  // nettles and brambles where the wood meets open ground, and in the brush
  edge: {
    flora: true,
    least: 0.4,
    step: 1.15,
    reach: 32,
    margin: 0.22,
    room: 450,
    tilt: 0.15,
    bend: 0.3,
    near: 5,
    grow(c, r) {
      if (water(c) > -0.2) return 0;
      const e = c.brush * 0.7 + 4 * c.closed * (1 - c.closed) * 0.4 * (1 - c.closed),
        p = e * (1 - c.path) * (0.2 + 0.8 * drift(c, 0.07, 23)) * 0.75 * c.P.density.edge;
      return r(3) < p ? 1 : 0;
    },
    pick: (c, r) => choose(c.P.edge, c, r, 5, 29),
    size: (name, c, r) => tall(name, r, 0.6, 1.1),
  },
  // broken stone under steep ground and at the foot of a wall of rock
  scree: {
    rock: true,
    pieces: ['talus'],
    steep: true,
    foot: true,
    step: 1.3,
    reach: 45,
    margin: 0.22,
    room: 900,
    tilt: 0.75,
    sink: 0.3,
    near: 12,
    grow(c, r) {
      if (water(c) > -0.05) return 0;
      const p = (smooth(0.5, 1.1, c.steep) * 0.68 + (c.foot ? 0.95 : 0)) * (1 - c.path) * c.P.density.scree;
      return r(3) < p ? 1 : 0;
    },
    pick: (c, r) => 'talus' + Math.floor(r(5) * ROCKS.pieces.talus),
    size: (name, c, r) => 0.14 + 0.42 * r(4) ** 2.5 + (c.foot ? 0.35 * r(6) ** 2 : 0),
  },
  // pebbles at the water's edge, chips on paths
  gravel: {
    rock: true,
    least: 0.6,
    pieces: ['pebble', 'chip'],
    wet: true,
    step: 0.6,
    reach: 16,
    margin: 0.22,
    room: 1100,
    tilt: 0.9,
    sink: 0.35,
    near: 0,
    grow(c, r) {
      const w = water(c),
        bank = w > -0.42 && w < 0.05 ? 0.75 : 0,
        path = c.path > 0.55 ? 0.12 : 0;
      return r(3) < (bank + path) * c.P.density.gravel ? 1 : 0;
    },
    pick: (c, r) =>
      water(c) > -0.42
        ? 'pebble' + Math.floor(r(5) * ROCKS.pieces.pebble)
        : 'chip' + Math.floor(r(5) * ROCKS.pieces.chip),
    size: (name, c, r) => (name.startsWith('pebble') ? 0.06 + 0.18 * r(4) ** 2 : 0.035 + 0.05 * r(4)),
  },
  // bedrock that comes out of a slope: wide, mostly in the ground
  outcrop: {
    rock: true,
    pieces: ['slab', 'field'],
    steep: true,
    cast: true,
    step: 3.2,
    reach: 70,
    margin: 0.22,
    room: 220,
    tilt: 0.85,
    sink: 0.55,
    near: 18,
    grow(c, r) {
      if (water(c) > -0.3) return 0;
      const p = 0.24 * smooth(0.3, 0.75, c.steep) * (1 - c.path) * c.P.density.outcrop;
      return r(3) < p ? 1 : 0;
    },
    pick: (c, r) => (r(5) < 0.5 ? 'slab0' : 'field0'),
    size: (name, c, r) => 0.7 + 1.0 * r(4) ** 2,
  },
};
const IN_WATER = { cattail: 1, yellowIris: 1, rush: 1, sedge: 1 };

// The names of the shapes a kind can use in a place: plants by species, stones as `<lith>:<piece><seed>`
export function shapesOf(kind, P) {
  const K = KINDS_MORE[kind];
  if (K.rock) {
    const all = [];
    for (const piece of K.pieces) for (let i = 0; i < ROCKS.pieces[piece]; i++) all.push(piece + i);
    return all.map((s) => P.rock + ':' + s);
  }
  return Object.keys(P[kind]);
}
