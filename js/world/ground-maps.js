// The maps of a site that the default look draws with, made once from its bundle (js/world/site-bundle.js):
//
//   maps.shade    R sun that comes through the crowns, G canopy closed above, B canopy height / 50 m, A ground height
//   maps.lie      R, G the ground's normal x, z (the fine relief of the LiDAR), B trodden or hard ground, A grass
//   maps.tint     RGB the aerial photo's colour against its own average (0.5 = average), A water: 128 = the edge, 8 steps a metre, more = in the water
//   maps.brim     { value: a map }, a uniform: R how deep the water stands over the drawn ground, -1 .. 1 m as 0 .. 1 (filled in by
//                 js/world/water.js through setBrim), G how steep the drawn ground is around there, 1 - up, without its triangles
//   maps.at(x, z)  the same on the CPU: { open, closed, path, grass, brush, water (m, > 0 in it), brim (m, the water's height over the ground), built, sun, canopy (m) }
//
// Everything is in DRAWN places: the app's ground lies `park_terrain_shift` away from the true one the bundle's maps are in
// (swarm/README.md, decision "Ground"), so every map is laid down moved by that much.
import * as THREE from 'three';
import { blur, groundSums } from './ground-sums.js'; // blur and H below: for what the look adds to these maps (how steep the banks are)

const tex = (data, nx, nz, name, aniso = 4) => {
  const t = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  t.name = name;
  return t;
};
// sums: what js/world/ground-sums.js gives, when a worker is at it already; should that fail, the page does it
export async function buildGroundMaps(bundle, sun, sums = Promise.reject()) {
  const {
      nx,
      nz,
      step,
      x0,
      z0,
      lo,
      range,
      shift: sh,
      H,
      A,
      B,
      C,
      cls,
      path,
      grass,
      brush,
      closed,
      top,
      water,
    } = await sums.catch(() => groundSums(bundle, sun)),
    N = nx * nz;
  const rect = new THREE.Vector4(x0 - step / 2, z0 - step / 2, 1 / (nx * step), 1 / (nz * step));
  // ---- how steep: the widest fall within a metre and a half, so that a bank is a bank from its foot to its brink
  const fall = new Uint8ClampedArray(N),
    R = 3;
  for (let r = 0, i = 0; r < nz; r++)
    for (let c = 0; c < nx; c++, i++) {
      const a = r * nx,
        l = Math.max(0, c - R),
        q = Math.min(nx - 1, c + R),
        u = Math.max(0, r - R) * nx,
        d = Math.min(nz - 1, r + R) * nx,
        g = Math.hypot((H[a + q] - H[a + l]) / ((q - l) * step), (H[d + c] - H[u + c]) / (((d - u) / nx) * step));
      fall[i] = 255 * (1 - 1 / Math.hypot(1, g));
    }
  const steep = blur(fall, nx, nz, 1),
    rg = new Uint8Array(N * 2);
  for (let i = 0; i < N; i++) rg[i * 2 + 1] = steep[i];
  const brim = () => {
    const t = new THREE.DataTexture(rg, nx, nz, THREE.RGFormat);
    t.unpackAlignment = 1;
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    t.name = 'site brim';
    return t;
  };
  let deep = null;
  const cell = (x, z) =>
    Math.min(nz - 1, Math.max(0, Math.round((z - z0) / step))) * nx +
    Math.min(nx - 1, Math.max(0, Math.round((x - x0) / step)));
  return {
    brim: { value: brim() },
    setBrim(at) {
      // at(column, row) → metres
      deep = new Uint8Array(N);
      for (let i = 0; i < N; i++)
        if (water.data[i * water.channels] > 128 - 48)
          deep[i] = Math.max(0, Math.min(255, (at(i % nx, (i / nx) | 0) + 1) * 127.5));
      for (let i = 0; i < N; i++) rg[i * 2] = deep[i];
      this.brim.value.dispose();
      this.brim.value = brim();
    },
    shade: tex(A, nx, nz, 'site shade'),
    lie: tex(B, nx, nz, 'site lie'),
    tint: tex(C, nx, nz, 'site tint'),
    rect,
    ground: new THREE.Vector2(lo, range),
    shift: sh,
    closed: (x, z) => closed[cell(x, z)] / 255,
    at(x, z, o = {}) {
      // o: an object to fill again, for who asks thousands of times
      const i = cell(x, z),
        c = cls[i],
        cl = closed[i] / 255;
      o.closed = cl;
      o.open = 1 - cl;
      o.path = path[i] / 255;
      o.grass = grass[i] / 255;
      o.brush = brush[i] / 255;
      o.water = water ? (water.data[i * water.channels] - 128) / 8 : -16;
      o.brim = deep ? deep[i] / 127.5 - 1 : -1;
      o.built = c === 4 || c === 7;
      o.hard = c === 6;
      o.sun = A[i * 4] / 255;
      o.canopy = top[i] / 5.1;
      o.class = c;
      return o;
    },
    dispose() {
      for (const t of [this.shade, this.lie, this.tint, this.brim.value]) t.dispose();
    },
  };
}
