// The sums behind js/world/ground-maps.js: what the maps of a site hold, worked out from its bundle as plain arrays. Over a million
// places, half a second and more: js/world/forest/grow.js has a worker do it (growGround). No three.js, no DOM.
import { readPixels } from '../render/pixel-work.js';
import { blur, groundMasks } from './floor-props.js'; // Move mode and the tests in node need the same masks

export { blur };

export async function groundSums(bundle, sun) {
  const shadeName = `shade-az${sun.az}-el${sun.el}`,
    info = bundle.info;
  const [normal, masks, shade, photo] = await Promise.all([
    bundle.raster('normal'),
    groundMasks(bundle),
    bundle.raster(info.rasters[shadeName] ? shadeName : Object.keys(info.rasters).find((k) => k.startsWith('shade'))),
    info.rasters.naip ? readPixels(bundle.url('naip')) : null,
  ]);
  const { nx, nz, step, x0, z0, shift: sh, cls, water, path, grass, brush, closed, top } = masks,
    N = nx * nz; // classes with soft edges, canopy
  // ---- shade, with the ground's height
  let lo = 1e9,
    hi = -1e9;
  const H = new Float32Array(N);
  for (let r = 0, i = 0; r < nz; r++)
    for (let c = 0; c < nx; c++, i++) {
      const h = (H[i] = bundle.parkHeight(x0 + c * step, z0 + r * step));
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  const A = new Uint8Array(N * 4),
    B = new Uint8Array(N * 4),
    C = new Uint8Array(N * 4),
    range = Math.max(1, hi - lo);
  for (let i = 0, o = 0; i < N; i++, o += 4) {
    A[o] = shade.data[i * shade.channels];
    A[o + 1] = closed[i];
    A[o + 2] = top[i];
    A[o + 3] = ((H[i] - lo) / range) * 255;
    B[o] = normal.data[i * 3];
    B[o + 1] = normal.data[i * 3 + 2];
    B[o + 2] = path[i];
    B[o + 3] = grass[i];
    C[o] = C[o + 1] = C[o + 2] = 128;
    C[o + 3] = water ? water.data[i * water.channels] : 0;
  }
  // ---- the photo against its own average over open ground, so that a hazy or a dark picture gives the same tint everywhere
  if (photo && photo.width === nx && photo.height === nz) {
    const lin = new Float32Array(256);
    for (let v = 0; v < 256; v++) lin[v] = (v / 255) ** 2.2;
    const P = photo.data,
      sum = [0, 0, 0],
      sq = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < N; i += 3)
      if (cls[i] === 2 || cls[i] === 1) {
        n++;
        for (let k = 0; k < 3; k++) {
          const v = lin[P[i * 4 + k]];
          sum[k] += v;
          sq[k] += v * v;
        }
      }
    const mean = sum.map((s) => s / Math.max(1, n)),
      sd = sq.map((s, k) => Math.sqrt(Math.max(1e-8, s / Math.max(1, n) - mean[k] ** 2)) / mean[k]);
    const gain = sd.map((s) => 0.36 / Math.max(0.12, s)); // the same contrast for every site
    for (let i = 0, o = 0; i < N; i++, o += 4)
      for (let k = 0; k < 3; k++)
        C[o + k] = Math.min(255, Math.max(0, 128 * (1 + (lin[P[o + k]] / mean[k] - 1) * gain[k])));
  }
  return {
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
    water: water && { data: water.data, channels: water.channels },
  };
}
