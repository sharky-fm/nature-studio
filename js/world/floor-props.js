// Where the fallen logs, stumps and boulders of the forest floor lie, and the maps of the ground that decide it. No three.js and no
// page: js/world/forest-floor.js draws this list, and the game walks on it (js/move/solids.js propSolid), in the page and in node.
//
//   const masks = await groundMasks(bundle);               // what js/world/ground-maps.js lays over the site, as numbers
//   const list = placeProps({ bounds, groundAt, at: masks.at, trees })   → [{ id, kind, at, params, v, turn, scale, own, c, y0, y1 }]
export function hash(ix, iz, salt) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// a box blur, twice, of one byte channel (about a Gaussian)
export function blur(src, nx, nz, r) {
  let a = src;
  const n = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(nx * nz),
      c = new Uint8ClampedArray(nx * nz);
    for (let z = 0; z < nz; z++) {
      const o = z * nx;
      let s = a[o] * (r + 1);
      for (let x = 0; x < r; x++) s += a[o + x];
      for (let x = 0; x < nx; x++) {
        s += a[o + Math.min(nx - 1, x + r)] - a[o + Math.max(0, x - r - 1)];
        b[o + x] = s / n;
      }
    }
    const s = new Float64Array(nx);
    for (let x = 0; x < nx; x++) s[x] = b[x] * (r + 1);
    for (let z = 0; z < r; z++) for (let x = 0, o = z * nx; x < nx; x++, o++) s[x] += b[o]; // line by line: going down the columns is slow for the memory
    for (let z = 0; z < nz; z++) {
      const o = z * nx,
        p = Math.min(nz - 1, z + r) * nx,
        q = Math.max(0, z - r - 1) * nx;
      for (let x = 0; x < nx; x++) {
        s[x] += b[p + x] - b[q + x];
        c[o + x] = s[x] / n;
      }
    }
    a = c;
  }
  return a;
}

export async function groundMasks(bundle) {
  const info = bundle.info,
    [ground, water, canopy] = await Promise.all([
      bundle.raster('ground'),
      info.rasters.water ? bundle.raster('water') : null,
      bundle.raster('canopy'),
    ]);
  const g = ground.grid,
    { nx, nz, step } = g,
    N = nx * nz,
    sh = info.frames.park_terrain_shift || { dx: 0, dz: 0 },
    x0 = g.x0 + sh.dx,
    z0 = g.z0 + sh.dz,
    cls = ground.data;
  const mask = (f, r) => {
    const m = new Uint8ClampedArray(N);
    for (let i = 0; i < N; i++) m[i] = f(cls[i], i) ? 255 : 0;
    return blur(m, nx, nz, r);
  };
  const path = mask((c) => c === 6 || c === 7, 1),
    grass = mask((c) => c === 2, 2),
    brush = mask((c) => c === 3, 2);
  const cg = canopy.grid,
    high = new Uint8ClampedArray(N),
    tall = new Uint8ClampedArray(N);
  for (let r = 0, i = 0; r < nz; r++)
    for (let c = 0; c < nx; c++, i++) {
      const a = Math.min(cg.nx - 1, Math.max(0, Math.round((g.x0 + c * step - cg.x0) / cg.step))),
        b = Math.min(cg.nz - 1, Math.max(0, Math.round((g.z0 + r * step - cg.z0) / cg.step)));
      const h = canopy.data[b * cg.nx + a] * (canopy.meta.scale ?? 1);
      tall[i] = h * 5.1;
      high[i] = 255 * smooth(3, 9, h);
    }
  const closed = blur(high, nx, nz, 5),
    top = blur(tall, nx, nz, 4);
  const cell = (x, z) =>
    Math.min(nz - 1, Math.max(0, Math.round((z - z0) / step))) * nx +
    Math.min(nx - 1, Math.max(0, Math.round((x - x0) / step)));
  return {
    nx,
    nz,
    step,
    x0,
    z0,
    shift: sh,
    cls,
    water,
    path,
    grass,
    brush,
    closed,
    top,
    cell,
    at(x, z, o = {}) {
      const i = cell(x, z),
        c = cls[i];
      o.closed = closed[i] / 255;
      o.path = path[i] / 255;
      o.grass = grass[i] / 255;
      o.water = water ? (water.data[i * water.channels] - 128) / 8 : -16;
      o.built = c === 4 || c === 7;
      return o;
    },
  };
}

const FILES = { log: 2, stump: 2, boulder: 1 };
// trees: [{ x, z, r }], what was there before (the trees the app models). scene format: params.h, diam, length, heading
export function placeProps({ bounds: B, groundAt: g, at, trees }) {
  const S = 13,
    list = [],
    blocked = (x, z, room) => trees.some((t) => (x - t.x) ** 2 + (z - t.z) ** 2 < (t.r + room) ** 2);
  for (let ix = Math.floor(B.x0 / S); ix <= B.x1 / S; ix++)
    for (let iz = Math.floor(B.z0 / S); iz <= B.z1 / S; iz++) {
      const r = (k) => hash(ix, iz, 900 + k);
      if (r(1) > 0.34) continue;
      const x = (ix + 0.1 + 0.8 * r(2)) * S,
        z = (iz + 0.1 + 0.8 * r(3)) * S;
      if (x < B.x0 + 1 || x > B.x1 - 1 || z < B.z0 + 1 || z > B.z1 - 1) continue;
      const m = at(x, z),
        c = { y: g(x, z), sx: g(x + 0.5, z) - g(x - 0.5, z), sz: g(x, z + 0.5) - g(x, z - 0.5) };
      if (
        m.built ||
        m.water > -1.5 ||
        m.path > 0.1 ||
        m.grass > 0.3 ||
        m.closed < 0.5 ||
        Math.min(1, Math.hypot(c.sx, c.sz)) > 0.6
      )
        continue;
      const kind = r(4) < 0.52 ? 'log' : r(4) < 0.74 ? 'stump' : 'boulder',
        v = Math.floor(r(5) * FILES[kind]),
        id = `p${ix}_${iz}`;
      if (blocked(x, z, kind === 'log' ? 1.4 : 0.9)) continue;
      const turn = r(6) * Math.PI,
        p = { id, kind, at: [x, -z], v, turn, own: r(7), c };
      if (kind === 'log') {
        const k = v === 0 ? 0.62 + 0.5 * r(8) : 1.1 + 0.6 * r(8);
        p.scale = k;
        p.params = { length: (v === 0 ? 3.7 : 2.9) * k, diam: (v === 0 ? 0.62 : 0.17) * k, heading: 0 };
        // it lies along the ground: both ends are put on it
        const L = p.params.length / 2,
          ax = Math.cos(turn),
          az = -Math.sin(turn);
        p.y0 = g(x - ax * L, z - az * L);
        p.y1 = g(x + ax * L, z + az * L);
        if (Math.abs(p.y1 - p.y0) > L * 0.9) continue;
        if (blocked(x + ax * L, z + az * L, 0.5) || blocked(x - ax * L, z - az * L, 0.5)) continue;
        p.params.heading = Math.round(((Math.atan2(ax, -az) * 180) / Math.PI + 360) % 360);
      } else if (kind === 'stump') {
        p.scale = 0.8 + 0.5 * r(8);
        p.params = { h: 0.33 * p.scale, diam: 0.72 * p.scale };
      } else {
        p.scale = 0.7 + 0.8 * r(8) * r(9);
        p.params = { h: 0.86 * p.scale };
      }
      list.push(p);
    }
  return list;
}
