// The sea of the coast as numbers, no three.js and no page (so tests/ocean.test.mjs runs it in node): which patches each quality tier
// gets, the sea in each weather, how the waves die down in shallow water, and the place's depth as the shader and the CPU read it.
//   seaOfTier('high') → { spec, sea, pairsOf(i) }       seaInWeather(pairsOf, speed) → { pairs, hs, state }
//   seaDepthMap(site, level) → { px (RG bytes), nx, nz, B, depthAt(x, z) → m, damp(x, z) → 0..1 }
// The waves themselves: js/world/ocean/ (after directed-ocean, MIT). Units: metres, seconds, m/s, compass degrees.
import { blendPairs, oceanSpectrum, seaState } from '../ocean/spectrum.js';

// the patches per tier: cells along a side, the patch sizes (m)
export const OCEAN_TIERS = {
  low: { size: 64, lengths: [384, 54] },
  med: { size: 128, lengths: [384, 72, 13.5] },
  high: { size: 128, lengths: [384, 72, 13.5] },
};
// the sea in four weathers, by AllWeatherJS's wind (m/s, vendor/allweatherjs: clear 2.1, fair 4.6, rain 7.3, storm 13.2); in between
// the sea is a blend of the two next to it. wind m/s and fetch km of the sea's own wind (the waves run toward `heading`, compass
// degrees: 20 = toward the north-north-east, onto the coast), a swell from the south (height m, wavelength m).
export const SEA_STATES = [
  { at: 2.1, wind: 4.0, fetchKm: 12, heading: 20, swell: { height: 0.42, wavelength: 66, heading: 355 } },
  { at: 4.6, wind: 6.4, fetchKm: 20, heading: 20, swell: { height: 0.58, wavelength: 74, heading: 355 } },
  { at: 7.3, wind: 8.9, fetchKm: 28, heading: 22, swell: { height: 0.74, wavelength: 82, heading: 358 } },
  { at: 13.2, wind: 14.5, fetchKm: 46, heading: 25, swell: { height: 1.1, wavelength: 100, heading: 0 } },
];
export const SHALLOW = { to: 0.14, over: 4.5 }; // the waves in shallow water: this much of them at the water line, all of them from this depth (m)
// How deep the sea is every 2 m over the place, and how far the nearest dry ground is (to 60 m), as a picture for the shader:
// R = (depth + 8) / 48 m, G = distance / 60 m. The CPU reads the same numbers (createSea's depthAt), so both damp the same waves.
export function seaDepthMap(site, level) {
  const B = site.bounds,
    step = 2,
    nx = Math.round((B.x1 - B.x0) / step) + 1,
    nz = Math.round((B.z1 - B.z0) / step) + 1,
    px = new Uint8Array(nx * nz * 2),
    far = new Float32Array(nx * nz).fill(1e9);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const d = level - site.groundAtWorld(B.x0 + i * step, B.z0 + j * step);
      px[2 * (j * nx + i)] = Math.max(0, Math.min(255, Math.round(((d + 8) / 48) * 255)));
      if (d < 0.05) far[j * nx + i] = 0;
    }
  // the distance to dry ground: two sweeps of a chamfer transform (steps of 2 m and 2.83 m)
  const D = step,
    E = step * Math.SQRT2;
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let v = far[k];
      if (i > 0) v = Math.min(v, far[k - 1] + D);
      if (j > 0) v = Math.min(v, far[k - nx] + D);
      if (i > 0 && j > 0) v = Math.min(v, far[k - nx - 1] + E);
      if (i < nx - 1 && j > 0) v = Math.min(v, far[k - nx + 1] + E);
      far[k] = v;
    }
  for (let j = nz - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      let v = far[k];
      if (i < nx - 1) v = Math.min(v, far[k + 1] + D);
      if (j < nz - 1) v = Math.min(v, far[k + nx] + D);
      if (i < nx - 1 && j < nz - 1) v = Math.min(v, far[k + nx + 1] + E);
      if (i > 0 && j < nz - 1) v = Math.min(v, far[k + nx - 1] + E);
      far[k] = v;
    }
  for (let k = 0; k < nx * nz; k++) px[2 * k + 1] = Math.round(Math.min(1, far[k] / 60) * 255);
  // the depth as the shader reads it (bilinear between the 2 m cells, deep outside), and the damping of the waves it makes
  const depthAt = (x, z) => {
    const u = ((x - B.x0) / (B.x1 - B.x0)) * (nx - 1),
      v = ((z - B.z0) / (B.z1 - B.z0)) * (nz - 1);
    if (!(u >= 0 && v >= 0 && u <= nx - 1 && v <= nz - 1)) return 40;
    const i = Math.min(nx - 2, Math.floor(u)),
      j = Math.min(nz - 2, Math.floor(v)),
      fu = u - i,
      fv = v - j,
      at = (a, b) => px[2 * (b * nx + a)];
    const r =
      ((at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv) /
      255;
    return r * 48 - 8;
  };
  const damp = (x, z) => {
    const t = Math.min(1, Math.max(0, depthAt(x, z) / SHALLOW.over));
    return SHALLOW.to + (1 - SHALLOW.to) * t * t * (3 - 2 * t);
  };
  return { px, nx, nz, B, depthAt, damp };
}

// The sea in a weather: SEA_STATES blended at AllWeatherJS's wind `speed` → { pairs, hs, state }. `pairsOf(i)` makes (and keeps) the
// amplitudes of SEA_STATES[i] for a spectrum.
export function seaInWeather(pairsOf, speed) {
  const S = SEA_STATES,
    v = Math.min(S.at(-1).at, Math.max(S[0].at, speed));
  let i = 0;
  while (i < S.length - 2 && v > S[i + 1].at) i++;
  const w = (v - S[i].at) / (S[i + 1].at - S[i].at),
    a = pairsOf(i),
    b = pairsOf(i + 1);
  return {
    pairs: blendPairs(a.pairs, b.pairs, w),
    hs: a.hs * (1 - w) + b.hs * w,
    state: { ...S[i], heading: S[i].heading + (S[i + 1].heading - S[i].heading) * w },
  };
}
// the spectrum and the sea of a tier, with its four weathers made when first asked for
export function seaOfTier(tier) {
  const spec = oceanSpectrum(OCEAN_TIERS[tier] || OCEAN_TIERS.high),
    sea = seaState(spec),
    made = new Map();
  const pairsOf = (i) => {
    if (!made.has(i)) made.set(i, spec.generate(SEA_STATES[i]));
    return made.get(i);
  };
  return { spec, sea, pairsOf };
}
