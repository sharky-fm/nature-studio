// The sea's waves as numbers: a JONSWAP spectrum made from the wind (and a swell from far away), cut into cascades of square patches
// that repeat (384 m, 72 m and 13.5 m on a desktop), and how the sea goes from one state to the next. No three.js, no page: the
// GPU (js/world/ocean/waves.js) and the CPU (js/world/ocean/surface.js) both read what is made here, so what floats and what is
// drawn ride the same waves.
//   const spec = oceanSpectrum({ size: 128, lengths: [384, 72, 13.5] });
//   const sea = seaState(spec); sea.set({ wind: 8, heading: 20 }, t);   // later sea.set(...) again: the sea grows into it
//   sea.from, sea.to (Float32Array, 4 per cell), sea.t0, sea.version: what the GPU uploads; sea.modesAt(t) every mode now
// Units: metres, seconds, radians inside; wind in m/s, headings in compass degrees the waves run TOWARD (0 = north = -z, 90 = east
// = +x). A cell holds two complex amplitudes: h0(k) and h0(-k) (xy, zw), as Tessendorf writes them.
// Ported from directed-ocean (https://github.com/directed-games/directed-ocean, spectrum.js and the evolve pass of webgl.js, MIT,
// Copyright (c) 2026 Directed Games and directed-ocean contributors). New here: the swell, the sea that grows from one state into the
// next by a formula (so the CPU knows it without reading the GPU back), several sizes. Not here: the FFT itself, the foam.

// ---- the numbers one would change
export const OCEAN = {
  gravity: 9.81, // m/s²
  size: 128, // cells along a side of every patch (a power of two)
  lengths: [384, 72, 13.5], // m: the patches; each band of wavenumbers lives in one of them
  seed: 0x9283ae72, // the random phases (the same sea every time)
  upwind: 0.126, // share of energy left in waves running against the wind
  peakEnhance: 3.3, // JONSWAP's gamma
  standing: 0.94, // < 1: a little of every wave stands instead of running (directed-ocean's 6%)
  grow: [8, 0.45, 14], // s: a wave of angular frequency w reaches a new state in 8 / w seconds, kept between 0.45 and 14
};

const TAU = 2 * Math.PI;
const smoothstep = (a, b, x) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
// ln Γ(x), Lanczos with g = 7
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];
function logGamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  x -= 1;
  let sum = LANCZOS[0];
  for (let i = 1; i < LANCZOS.length; i++) sum += LANCZOS[i] / (x + i);
  const t = x + 7.5;
  return 0.5 * Math.log(TAU) + (x + 0.5) * Math.log(t) - t + Math.log(sum);
}
// Q(s): the integral of Q(s)·cos(θ/2)^(2s) over a full turn is one
export const spreadingNorm = (s) => Math.exp(logGamma(s + 1) - logGamma(s + 0.5)) / (2 * Math.sqrt(Math.PI));
// the same from a table (s runs from 0.5 to 14.66): the spectrum asks for it some 100 000 times
const NORM_STEP = 0.01,
  NORM = Float64Array.from({ length: 1500 }, (_, i) => spreadingNorm(0.5 + i * NORM_STEP));
const normOf = (s) => {
  const u = Math.min(NORM.length - 1.001, (s - 0.5) / NORM_STEP),
    i = Math.floor(u);
  return NORM[i] + (NORM[i + 1] - NORM[i]) * (u - i);
};
// Mitsuyasu: narrowest at the peak, wider on both sides
export const spreadingExponent = (ratio) => Math.max(0.5, 1.5 * 9.77 * ratio ** (ratio < 1 ? 5 : -2.5));

// The spectrum of one set of patches.
//   oceanSpectrum({ size, lengths, seed }) → { size, lengths, bands, cells, k: Float32Array (kx, kz per cell), omega, bandWindow(b, k),
//   generate(state) → { pairs, peakLength, hs } }
export function oceanSpectrum({ size = OCEAN.size, lengths = OCEAN.lengths, seed = OCEAN.seed } = {}) {
  const bands = lengths.length,
    count = size * size,
    cells = count * bands;
  // the random numbers: a complex Gaussian per cell, the same every time
  const gaussian = new Float32Array(cells * 2);
  let s = seed >>> 0;
  const random = () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return (s + 0.5) / 4294967296;
  };
  for (let i = 0; i < gaussian.length; i += 2) {
    const radius = Math.sqrt(-2 * Math.log(random())),
      phase = TAU * random();
    gaussian[i] = radius * Math.cos(phase);
    gaussian[i + 1] = radius * Math.sin(phase);
  }
  // neighbouring bands share a 1.5x band of wavenumbers round a crossover at two thirds of the coarser band's Nyquist limit;
  // the windows of all bands add up to one at every wavenumber
  const crossover = lengths.map((length) => (Math.PI * size) / (1.5 * length));
  const bandWindow = (band, k) => {
    const below = band ? smoothstep(crossover[band - 1] / 1.5, crossover[band - 1] * 1.5, k) : 1;
    return below * (1 - smoothstep(crossover[band] / 1.5, crossover[band] * 1.5, k));
  };
  // the wavenumber and angular frequency of every cell
  const kxz = new Float32Array(cells * 2),
    omega = new Float32Array(cells);
  for (let band = 0; band < bands; band++) {
    const dk = TAU / lengths[band];
    for (let z = 0; z < size; z++)
      for (let x = 0; x < size; x++) {
        const i = band * count + z * size + x,
          kx = (x < size / 2 ? x : x - size) * dk,
          kz = (z < size / 2 ? z : z - size) * dk;
        kxz[2 * i] = kx;
        kxz[2 * i + 1] = kz;
        omega[i] = Math.sqrt(OCEAN.gravity * Math.hypot(kx, kz));
      }
  }

  // energy of one cell of a JONSWAP sea; spec = { peak, alpha, east, south }
  const cellEnergy = (spec, kx, kz, k, dk) => {
    const w = Math.sqrt(OCEAN.gravity * k),
      ratio = w / spec.peak,
      sigma = ratio < 1 ? 0.07 : 0.09,
      bump = Math.exp(-0.5 * ((ratio - 1) / sigma) ** 2),
      frequencyEnergy =
        ((spec.alpha * OCEAN.gravity ** 2) / w ** 5) * Math.exp(-1.25 / ratio ** 4) * OCEAN.peakEnhance ** bump,
      halfAngle = Math.max(0, Math.min(1, (1 + (kx * spec.east + kz * spec.south) / k) / 2)), // cos²(θ/2), θ from the wind
      sp = spreadingExponent(ratio),
      spread = normOf(sp) * halfAngle ** sp * (OCEAN.upwind + (1 - OCEAN.upwind) * halfAngle);
    return ((frequencyEnergy * spread * w) / (2 * k * k)) * dk * dk;
  };
  // a sea from its wind: automatic = the peak from the fetch (fully developed at most), else from the wavelength
  const seaOf = ({ wind, heading = 0, fetchKm = 40, wavelength = 60, automatic = true }) => {
    const U = Math.max(wind, 0.01),
      fetch = Math.max(100, fetchKm * 1000),
      dimensionlessFetch = (OCEAN.gravity * fetch) / (U * U),
      peak = automatic
        ? (Math.max(0.855, 22 * dimensionlessFetch ** (-1 / 3)) * OCEAN.gravity) / U
        : Math.sqrt((TAU * OCEAN.gravity) / wavelength),
      alpha = automatic ? 0.076 * dimensionlessFetch ** -0.22 : 0.076 * ((U * peak) / (22 * OCEAN.gravity)) ** 0.66,
      a = ((heading % 360) * Math.PI) / 180;
    return { peak, alpha, east: Math.sin(a), south: -Math.cos(a), on: wind > 0 };
  };

  // the energy of every cell of one sea (0 where its band does not hold that wavenumber) → Float32Array(cells)
  const energies = (sea) => {
    const E = new Float32Array(cells);
    if (!sea.on) return E;
    for (let band = 0; band < bands; band++) {
      const dk = TAU / lengths[band];
      for (let z = 0; z < size; z++)
        for (let x = 0; x < size; x++) {
          if ((!x && !z) || x === size / 2 || z === size / 2) continue;
          const index = band * count + z * size + x,
            kx = kxz[2 * index],
            kz = kxz[2 * index + 1],
            k = Math.hypot(kx, kz),
            window = bandWindow(band, k);
          if (window === 0 || k >= (size * dk) / 2) continue;
          E[index] = cellEnergy(sea, kx, kz, k, dk) * window;
        }
    }
    return E;
  };
  // what the waves of these energies add up to: each mode carries its cell's energy twice (its two conjugate terms, as
  // directed-ocean has it), so the variance of the drawn sea is twice the sum
  const varianceOf = (E) => {
    let v = 0;
    for (let i = 0; i < E.length; i++) v += 2 * E[i];
    return v;
  };

  // state = { wind m/s, heading °, fetchKm, wavelength m, automatic, swell: { height m, heading °, wavelength m } | null }
  //   → { pairs: Float32Array(cells * 4), peakLength m, hs: significant wave height m (4 standard deviations), hsWind, hsSwell }
  function generate(state) {
    const sea = seaOf(state),
      E = energies(sea),
      hsWind = 4 * Math.sqrt(varianceOf(E));
    let hsSwell = 0;
    if (state.swell?.height > 0) {
      // a swell from far away: a narrow JONSWAP round its wavelength, made as high as asked
      const S = energies(seaOf({ wind: 10, ...state.swell, automatic: false })),
        v = varianceOf(S),
        f = v > 0 ? (state.swell.height / 4) ** 2 / v : 0;
      for (let i = 0; i < cells; i++) E[i] += S[i] * f;
      hsSwell = state.swell.height;
    }
    const pairs = new Float32Array(cells * 4);
    for (let band = 0; band < bands; band++)
      for (let z = 0; z < size; z++)
        for (let x = 0; x < size; x++) {
          const index = band * count + z * size + x;
          if (!(E[index] > 0)) continue;
          const scale = Math.SQRT1_2 * Math.sqrt(E[index]),
            mirror = band * count + ((size - z) % size) * size + ((size - x) % size);
          pairs[4 * index] = pairs[4 * mirror + 2] = gaussian[2 * index] * scale;
          pairs[4 * index + 1] = pairs[4 * mirror + 3] = gaussian[2 * index + 1] * scale;
        }
    return {
      pairs,
      peakLength: (TAU * OCEAN.gravity) / (sea.peak * sea.peak),
      hs: 4 * Math.sqrt(varianceOf(E)),
      hsWind,
      hsSwell,
    };
  }
  return { size, lengths, bands, count, cells, k: kxz, omega, bandWindow, generate };
}

// Between two seas of the same spectrum (the same phases): out = a + (b - a)·w, amplitude by amplitude
export function blendPairs(a, b, w, out = new Float32Array(a.length)) {
  for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * w;
  return out;
}

// How fast a mode of angular frequency w takes on a new state (s)
export const growTime = (w) => Math.min(OCEAN.grow[2], Math.max(OCEAN.grow[1], OCEAN.grow[0] / Math.max(w, 0.01)));

// The sea now and the sea it is becoming. Every mode goes from `from` to `to` as to + (from - to)·exp(-(t - t0) / growTime(w)): one
// formula, so the GPU and the CPU work out the same sea at any time without a step that only one of them takes.
//   seaState(spec) → { spec, from, to, t0, version, state, set(state, t), modesAt(t, out) }
export function seaState(spec) {
  const S = {
    spec,
    from: new Float32Array(spec.cells * 4),
    to: new Float32Array(spec.cells * 4),
    t0: 0,
    version: 0,
    state: null,
    hs: 0,
    // a new sea to grow into, from its numbers (spec.generate: some 60 ms on a desktop) ...
    set(state, t, { now = false } = {}) {
      const next = spec.generate(state);
      return S.setPairs(next.pairs, t, { now, state, hs: next.hs, peakLength: next.peakLength });
    },
    // ... or from amplitudes made before (blend() of two of them: well under a millisecond)
    setPairs(pairs, t, { now = false, state = null, hs = 0, peakLength = 0 } = {}) {
      if (now || !S.version) S.from.set(pairs);
      else S.modesAt(t, S.from);
      S.to.set(pairs);
      S.t0 = t;
      S.state = state;
      S.hs = hs;
      S.peakLength = peakLength;
      S.version++;
      return S;
    },
    // every mode at time t (4 floats a cell) into out
    modesAt(t, out = new Float32Array(spec.cells * 4)) {
      const dt = Math.max(0, t - S.t0);
      for (let i = 0; i < spec.cells; i++) {
        const f = Math.exp(-dt / growTime(spec.omega[i]));
        for (let c = 0; c < 4; c++) {
          const j = 4 * i + c;
          out[j] = S.to[j] + (S.from[j] - S.to[j]) * f;
        }
      }
      return out;
    },
  };
  return S;
}

// The GLSL of the same: the mode of a cell at time t, and its height and sideways shift as complex numbers (ready for the FFT)
export const EVOLVE_GLSL = /* glsl */ `
  float oceanGrow( float w ) { return clamp( ${OCEAN.grow[0].toFixed(3)} / max( w, 0.01 ), ${OCEAN.grow[1].toFixed(3)}, ${OCEAN.grow[2].toFixed(3)} ); }
  vec2 oceanMul( vec2 a, vec2 b ) { return vec2( a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x ); }
  // → ( h.re, h.im, (i kx/k h + i·i kz/k h).re, .im ): after the inverse FFT x = height, z = shift along x, w = shift along z
  vec4 oceanWaves( vec4 from, vec4 to, vec2 k, float t, float t0 ) {
    float km = length( k ), w = sqrt( ${OCEAN.gravity.toFixed(2)} * km );
    vec4 a = to + ( from - to ) * exp( - max( t - t0, 0.0 ) / oceanGrow( w ) );
    vec2 phase = vec2( cos( w * t ), - sin( w * t ) * ${OCEAN.standing.toFixed(3)} );
    vec2 h = oceanMul( a.xy, phase ) + oceanMul( a.zw, phase ) * vec2( 1.0, -1.0 );
    vec2 u = k / max( km, 0.00001 ), plusI = vec2( - h.y, h.x );
    return vec4( h, plusI * u.x - h * u.y );
  }
`;
