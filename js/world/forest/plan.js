// Which trees stand where: the site bundle's crowns and stems turned into a list of trees to draw. No three.js, no DOM,
// the same in the browser and in node, the same every time. js/world/forest/trunks.js hands the trunks of this very
// list to whoever needs them as solid things, so what is drawn and what is bumped into cannot differ.
//
// A tree: { id, kind, x, y, z, H, base, D, r, lean: [x, z], off: [x, z], yaw, arch, tint: [r, g, b], sun }
//   kind   'crown'  one of forest.json's crowns: measured height, width, crown base, trunk
//          'app'    a tree the app models itself (js/world/trees.js): only its crown, round the app's own trunk and limbs
//          'stem'   a further stem the laser found, with no crown of its own: an understory tree or a slim neighbour
//          'young'  a sapling or a shrub put in by us where the forest floor allows it (not measured; never solid)
//   x z    the foot of the trunk, y the ground there as the app draws it (bundle.parkHeight)
//   r      trunk radius at breast height, m.  lean  metres sideways per metre up, over the lower 14 m
//   off    how far the middle of the crown stands from the trunk, m (the trunk bends over to it)
//   arch   index in ARCHETYPES.  sun  share of direct sun that reaches the ground there (the site's shade map)
// Left out: roofs taken for trees, trees that would stand in the water and are
// more than 4 m from its bank (the others step onto the bank).
import { ARCHETYPES, archetypeIndex, rng, taper } from './archetypes.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t;
export const LEAN_TOP = 14;
const WIDE = 1.3; // Tree Finder cuts crowns apart where they meet, without leaves; the photo from above (naip.webp) shows a closed canopy
// (a place whose crowns are measured whole says its own: bundle.json forest.look.wide; and how dark each kind is against the leaf
// pictures, forest.look.tone: the spruce of an alpine valley are near black from afar)
const hash = (a, b = 0) => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// The middle line of a trunk at h metres above its foot: sideways shift from the foot. shader.js does the same sum.
export function axisShift(t, h) {
  const l = h < LEAN_TOP ? Math.max(0, h) : LEAN_TOP + 7 * (1 - Math.exp(-(h - LEAN_TOP) / 7));
  const a = t.base * 0.55,
    b = mix(t.base, t.H, 0.6),
    u = clamp((h - a) / (b - a), 0, 1),
    s = u * u * (3 - 2 * u);
  return [t.lean[0] * l + t.off[0] * s, t.lean[1] * l + t.off[1] * s];
}
// ...and its radius there. The models are drawn with their own height mapped onto the tree's, so the same is done here.
export function radiusAt(t, h) {
  const A = ARCHETYPES[t.arch],
    yb0 = A.base * A.H,
    h0 = h < t.base ? (h * yb0) / t.base : yb0 + ((h - t.base) * (A.H - yb0)) / (t.H - t.base);
  return (
    ((taper(Math.max(0, h0), A.H * Math.min(1, A.stem + 0.12), A.dbh / 2) / Math.sqrt(A.stems || 1)) * t.r) /
    (A.dbh / 2)
  );
}

const canopy = ARCHETYPES.map((A, i) => ({ A, i })).filter((a) => !a.A.small);
function chooseArch(H, D, baseF, evergreen, rnd) {
  if (evergreen) return archetypeIndex.hemlock;
  let best = -1,
    bs = 1e9;
  for (const { A, i } of canopy) {
    if (A.evergreen) continue;
    const s =
      Math.abs(Math.log(H / A.H)) * 1.5 +
      Math.abs(Math.log(D / H / (A.D / A.H))) * 1.6 +
      Math.abs(baseF - A.base) * 2.2 +
      rnd() * 0.75;
    if (s < bs) {
      bs = s;
      best = i;
    }
  }
  return best;
}
// where the leaves start: the laser's own crown base is often 0 because of what grows underneath, so the height below
// which only a small part of the returns lie is used as well
function crownBase(c) {
  const p = c.densityProfile;
  let all = 0;
  for (let i = 2; i < 12; i++) all += p[i];
  let s = 0,
    q = 2;
  while (q < 11 && (s += p[q]) < all * 0.16) q++;
  return clamp(Math.max((c.base / c.height) * 0.92, (q / 12) * 0.9), 0.2, 0.64);
}
const hex = (h) => [0, 2, 4].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));

export async function planForest(bundle) {
  const R = bundle.info.rasters,
    [water, ground, cover, canopyH, slope, shade] = await Promise.all(
      ['water', 'ground', 'cover', 'canopy', 'slope', Object.keys(R).find((k) => k.startsWith('shade'))].map((k) =>
        k && R[k] ? bundle.raster(k) : null,
      ),
    );
  // the masks lie at their true place, the app's ground a little east and south of it (bundle.json frames.park_terrain_shift)
  const { dx, dz } = bundle.info.frames.park_terrain_shift,
    at = (m, x, z) => m.at(x - dx, z - dz),
    val = (m, x, z) => m.value(x - dx, z - dz);
  const B = bundle.bounds,
    inside = (x, z, m = 0.5) => x > B.x0 + m && x < B.x1 - m && z > B.z0 + m && z < B.z1 - m;
  const trees = [],
    left = { app: 0, roof: 0, water: 0, outside: 0, taken: 0 };
  let moved = 0;
  // a spot on dry land, at most 4 m away, or null
  const dry = (x, z, r) => {
    if (bundle.info.forest.own_ground || !water || val(water, x, z) < -r) return [x, z];
    for (let d = 0.5; d <= 4; d += 0.5)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * 6.2832,
          X = x + Math.cos(a) * d,
          Z = z + Math.sin(a) * d;
        if (val(water, X, Z) < -r - 0.25) {
          moved++;
          return [X, Z];
        }
      }
    return null;
  };
  // one colour per crown from the aerial photo, taken as a small shift away from the site's mean green
  const crowns = bundle.forest.crowns,
    mean = [0, 0, 0];
  for (const c of crowns)
    hex(c.tint).forEach((v, i) => {
      mean[i] += v / crowns.length;
    });
  const look = bundle.info.forest.look || {},
    wide = look.wide ?? WIDE,
    tone = (c) => look.tone?.[c.species] || [1, 1, 1];
  const tintOf = (c, k) => {
    const t = hex(c.tint),
      l = (v) => v[0] * 0.3 + v[1] * 0.6 + v[2] * 0.1,
      lt = l(t) / l(mean);
    return t.map(
      (v, i) =>
        clamp(mix(1, v / mean[i] / lt, 0.4) * mix(1, Math.pow(lt, 0.5), 0.35) * mix(0.86, 1.14, k), 0.6, 1.5) *
        tone(c)[i],
    );
  };
  const sunAt = (x, z) => (shade ? val(shade, x, z) : 0.35);
  const own = !!bundle.info.forest.own_ground; // a place of our own: trees stand on ledges too, where the file says
  const put = (t, c) => {
    t.y = own && c && c.trunk.x === t.x ? c.trunk.y : bundle.parkHeight(t.x, t.z);
    t.sun = own ? (c ? c.sun : clamp(sunAt(t.x, t.z) * 2, 0.1, 1)) : sunAt(t.x, t.z);
    if (own && c && t.y - bundle.parkHeight(t.x, t.z) > 1) t.ledge = true;
    trees.push(t);
    return t;
  };

  // who stands already: the app's own trees, then every tree put down
  const CELL = 2,
    grid = new Map(),
    key = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
  const mark = (x, z, r) => {
    const k = key(x, z);
    (grid.get(k) || grid.set(k, []).get(k)).push([x, z, r]);
  };
  const free = (x, z, gap) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const p of grid.get(key(x + i * CELL, z + j * CELL)) || [])
          if (Math.hypot(p[0] - x, p[1] - z) < p[2] + gap) return false;
    return true;
  };
  for (const c of crowns) if (c.app) mark(c.app.x, c.app.z, 0.4);
  // the trees the app models keep their own trunk and limbs; what is added here is the rest of the tree: the crown
  for (const c of crowns)
    if (c.app) {
      left.app++;
      const rnd = rng(c.id * 7 + 3),
        H = c.height,
        D = clamp(c.diameter * WIDE, 4, H * 0.95),
        o = [c.center.x - c.app.x, c.center.z - c.app.z],
        lo = Math.hypot(...o),
        max = Math.min(D * 0.3, 3),
        base = Math.max(crownBase(c), 0.3);
      put({
        id: c.id,
        kind: 'app',
        app: c.app.kind,
        x: c.app.x,
        z: c.app.z,
        H,
        base: base * H,
        D,
        r: (clamp((c.diameter - 1.85) / 0.21, 25, 115) / 200) * 0.9,
        lean: [0, 0],
        off: lo > max ? o.map((v) => (v * max) / lo) : o,
        yaw: rnd() * 6.2832,
        arch: chooseArch(H, D, base, false, rnd),
        tint: tintOf(c, rnd()),
      });
    }

  for (const c of crowns) {
    if (c.app) continue;
    if (c.roof > 0.5) {
      left.roof++;
      continue;
    }
    const rnd = rng(c.id * 7 + 3),
      T = c.trunk,
      H = c.height;
    const D = clamp(c.diameter * wide, 3.6, H * 0.95),
      r = clamp(mix((c.diameter - 1.85) / 0.21, H * 1.4, 0.45) * 1.08, 12, 115) / 200;
    const spot = dry(clamp(T.x, B.x0 + 0.5, B.x1 - 0.5), clamp(T.z, B.z0 + 0.5, B.z1 - 0.5), r);
    if (!spot) {
      left.water++;
      continue;
    }
    const base = crownBase(c),
      evergreen = c.species === 'conifer' || (c.species !== 'broadleaf' && c.cover > 0.78 && H < 33);
    let lean = [T.leanX, T.leanZ];
    const ll = Math.hypot(...lean);
    if (ll > 0.2) lean = lean.map((v) => (v * 0.2) / ll); // what is left of a stronger lean goes into the crown's shift
    const t = {
      id: c.id,
      kind: 'crown',
      x: spot[0],
      z: spot[1],
      H,
      base: base * H,
      D,
      r,
      lean,
      off: [0, 0],
      yaw: rnd() * 6.2832,
      arch: 0,
      tint: tintOf(c, rnd()),
    };
    const s = axisShift(t, H * 0.75),
      o = [c.center.x - t.x - s[0], c.center.z - t.z - s[1]],
      lo = Math.hypot(...o),
      max = Math.min(D * 0.36, H * 0.12, 4.5);
    t.off = lo > max ? o.map((v) => (v * max) / lo) : o;
    t.arch = chooseArch(H, D, base, evergreen, rnd);
    mark(t.x, t.z, r);
    put(t, c);
  }
  bundle.forest.stems.forEach((s, i) => {
    const rnd = rng(i * 13 + 900001);
    if (!inside(s.x, s.z)) {
      left.outside++;
      return;
    }
    if (!free(s.x, s.z, 0.7)) {
      left.taken++;
      return;
    }
    const spot = dry(s.x, s.z, 0.1);
    if (!spot) {
      left.water++;
      return;
    }
    const over = canopyH ? Math.max(5, val(canopyH, s.x, s.z)) : 20,
      slim = s.traced >= 17;
    const H = slim
      ? Math.min(s.traced * 1.12 + 2, Math.max(over, 12), 36)
      : clamp(s.traced * 1.05 + rnd.range(1, 3), 4, Math.max(5, Math.min(15, over)));
    const D = slim ? clamp(H * rnd.range(0.16, 0.25), 3, 7) : clamp(H * rnd.range(0.38, 0.62), 2, 6.5),
      r = slim ? (clamp(H * rnd.range(0.42, 0.62), 9, 22) / 100) * 0.9 : clamp(H * 0.62, 2.5, 9) / 100;
    const arch = slim
      ? rnd.pick([
          archetypeIndex['beech-tall'],
          archetypeIndex['maple-tall'],
          archetypeIndex['maple-tall'],
          archetypeIndex['tulip-tall'],
          archetypeIndex.hickory,
        ])
      : H < 5
        ? archetypeIndex.sapling
        : rnd() < 0.6
          ? archetypeIndex.understory
          : archetypeIndex['young-maple'];
    const A = ARCHETYPES[arch],
      k = rnd();
    mark(spot[0], spot[1], r);
    put({
      id: 's' + i,
      kind: 'stem',
      x: spot[0],
      z: spot[1],
      H,
      base: H * clamp(A.base * rnd.range(0.85, 1.2), 0.1, 0.62),
      D,
      r,
      lean: [s.leanX * 0.8 + rnd.range(-0.05, 0.05), s.leanZ * 0.8 + rnd.range(-0.05, 0.05)],
      off: [rnd.range(-0.07, 0.07) * H, rnd.range(-0.07, 0.07) * H],
      yaw: rnd() * 6.2832,
      arch,
      tint: [mix(0.9, 1.2, k), mix(0.95, 1.16, k), mix(0.85, 1.05, rnd())],
    });
  });
  // saplings and shrubs: in clumps, on forest floor and in brush, not on paths, water, steep banks or under houses
  // a place may say that none are put in (bundle.json forest.young false): a measured valley of many square kilometres would get millions
  if (ground && bundle.info.forest.young !== false) {
    const G = 2.6,
      n = Math.floor((B.x1 - B.x0) / G),
      m = Math.floor((B.z1 - B.z0) / G);
    for (let j = 1; j < m; j++)
      for (let i = 1; i < n; i++) {
        const x = B.x0 + (i + hash(i, j * 3 + 1) * 0.9) * G,
          z = B.z0 + (j + hash(i * 5 + 2, j) * 0.9) * G,
          cls = at(ground, x, z);
        if (cls !== 1 && cls !== 3) continue;
        const clump =
            hash(Math.floor(i / 5), Math.floor(j / 5) + 7) * 0.6 +
            hash(Math.floor((i + 2) / 3), Math.floor((j + 1) / 3) + 31) * 0.4,
          cov = cover ? val(cover, x, z) : 0.5;
        if (hash(i, j + 5000) > (cls === 3 ? 0.55 : 0.02 + 0.5 * Math.pow(clump, 2.2)) * mix(1.15, 0.6, cov)) continue;
        if ((slope && val(slope, x, z) > 42) || (water && val(water, x, z) > -1.2) || !free(x, z, 0.8)) continue;
        let path = false;
        for (const [a, b] of [
          [1.6, 0],
          [-1.6, 0],
          [0, 1.6],
          [0, -1.6],
        ])
          if (at(ground, x + a, z + b) > 3) path = true;
        if (path) continue;
        // nothing on a lawn: no open ground within two steps, and where it is not brush, trees overhead on most sides (where they are missing the ground is drawn as grass, js/world/ground-maps.js)
        let lawn = 0,
          roof = 0;
        for (let q = 0; q < 8; q++) {
          const X = x + Math.cos(q * 0.785) * 2.2,
            Z = z + Math.sin(q * 0.785) * 2.2;
          if (at(ground, X, Z) === 2) lawn++;
          if (!canopyH || val(canopyH, X, Z) > 5) roof++;
        }
        if (lawn || (cls === 1 && roof < 6)) continue;
        const rnd = rng(i * 4099 + j),
          kind = rnd(),
          patchy = hash(Math.floor(i / 4) + 11, Math.floor(j / 4) + 77),
          k = rnd(),
          sun = sunAt(x, z);
        // which: spicebush and viburnum stand in company, witch hazel and saplings anywhere, bramble where the sun comes in
        const name =
            kind < 0.16
              ? 'sapling'
              : kind < 0.3
                ? 'sapling-maple'
                : (cls === 3 && kind < 0.62) || (sun > 0.5 && kind < 0.5)
                  ? 'shrub-bramble'
                  : kind < 0.42
                    ? 'shrub-hazel'
                    : patchy < 0.5 === kind < 0.92
                      ? 'shrub-spice'
                      : 'shrub-viburnum',
          A = ARCHETYPES[archetypeIndex[name]];
        const shrub = !!A.stems,
          H = A.H * (shrub ? mix(0.5, 1.22, Math.pow(rnd(), 0.8)) : rnd.range(0.42, 1.2)),
          D = ((H * A.D) / A.H) * rnd.range(0.78, 1.3),
          shade = mix(0.74, 1.08, clamp(sun * 1.5, 0, 1));
        put({
          id: `y${i}.${j}`,
          kind: 'young',
          x,
          z,
          H,
          base: H * A.base * rnd.range(0.8, 1.2),
          D,
          r: (((A.dbh / 2) * H) / A.H) * rnd.range(0.85, 1.25),
          lean: [rnd.range(-0.08, 0.08), rnd.range(-0.08, 0.08)],
          off: [0, 0],
          yaw: rnd() * 6.2832,
          arch: archetypeIndex[name],
          tint: [mix(0.9, 1.15, k) * shade, mix(0.98, 1.1, k) * shade, mix(0.85, 1.05, k) * shade],
        });
      }
  }
  return { trees, left, moved };
}

// where nothing is to be planted outside the site, where its land goes on as its mirror image (js/world/edge.js): water, paths, roads
export async function bareGround(bundle) {
  const R = bundle.info.rasters,
    [water, ground] = await Promise.all(['water', 'ground'].map((k) => (R[k] ? bundle.raster(k) : null))),
    { dx, dz } = bundle.info.frames.park_terrain_shift;
  return (x, z) => (water && water.value(x - dx, z - dz) > -2) || (ground && ground.at(x - dx, z - dz) > 3);
}
