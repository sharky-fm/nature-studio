// The sea's face at a point, worked out on the CPU from the same modes the GPU turns into the drawn sea (js/world/ocean/waves.js):
// for what swims, floats and splashes, the camera under the water, and the tests. No three.js, no page.
//   const S = oceanSurface(sea);                      // sea = seaState(...) of js/world/ocean/spectrum.js
//   S.height(x, z, t, damp) → metres the face stands over (or under) the still water at world x, z
//   S.sample(x, z, t) → { h, dx, dz }: the height and the sideways shift of the water that lies at x, z when the sea is still
//   S.tick(t)  (optional, once a frame) does a little of the work for the next picture of the sea, so no frame does all of it
// How: the same inverse FFT as the GPU's, of the bands that move the drawn sea's vertices (the first two; the finest only shades the
// face), here in plain JavaScript, every `every` seconds of sea time (0.1 s); between two of these pictures the sea is interpolated
// (an error of a millimetre or two). A picture is made in ten pieces over the frames before it is needed. A point of the face was moved
// sideways by the waves (the crests are sharper than the troughs), so to know the height at x, z one looks for the still point that
// was moved there (four steps, as directed-ocean's elevation() does) and takes its height there, as the vertex shader samples it
// (bilinear, the patches repeat).
// Units: metres, seconds. `damp(x, z)` (0..1, at the still point) is the sea's damping in shallow water; the drawn sea uses the same.
import { OCEAN, growTime } from './spectrum.js';

export const SURFACE = {
  every: 0.125, // s of sea time between two pictures of the sea (in between: interpolated, a few millimetres off)
  fine: 0.5, // of the finer moving band the CPU keeps the longer waves only: a grid this much of its own (on a desktop 2.25 m and longer)
  steps: 4, // steps to find the still point under a point of the face
  chop: 1.35, // the sideways shift, times (directed-ocean's CHOP); the GPU uses the same
};

// ---- the inverse FFT of an N x N grid (N a power of two), a band of lines at a time: lines(re, im, first, count, alongZ) transforms the
// rows first..first+count-1 along x, or (alongZ) the columns first..first+count-1 along z. Every butterfly is done for all the lines at
// once in the inner loop, with one twiddle: a lot faster in JavaScript than one line after the other.
function fftPlan(N) {
  const bits = Math.log2(N),
    rev = new Uint32Array(N),
    cos = new Float64Array(N / 2),
    sin = new Float64Array(N / 2);
  for (let i = 0; i < N; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  for (let i = 0; i < N / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / N);
    sin[i] = Math.sin((2 * Math.PI * i) / N); // + : the inverse transform, Σ X e^{+2πi jk/N}
  }
  // element i of line l: along x at l·N + i (step 1 along the line, N between lines); along z at i·N + l (N along, 1 between)
  return (re, im, first, count, alongZ) => {
    const along = alongZ ? N : 1,
      across = alongZ ? 1 : N,
      from = first * across,
      to = (first + count) * across;
    for (let i = 0; i < N; i++) {
      const j = rev[i];
      if (j <= i) continue;
      for (let l = from; l < to; l += across) {
        const a = l + i * along,
          b = l + j * along;
        let t = re[a];
        re[a] = re[b];
        re[b] = t;
        t = im[a];
        im[a] = im[b];
        im[b] = t;
      }
    }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1,
        step = N / size;
      for (let start = 0; start < N; start += size)
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step],
            wi = sin[k * step],
            ia = (start + k) * along,
            ib = ia + half * along;
          for (let l = from; l < to; l += across) {
            const a = l + ia,
              b = l + ib,
              xr = re[b] * wr - im[b] * wi,
              xi = re[b] * wi + im[b] * wr;
            re[b] = re[a] - xr;
            im[b] = im[a] - xi;
            re[a] += xr;
            im[a] += xi;
          }
        }
    }
  };
}

export function oceanSurface(sea, { bands = 2, every = SURFACE.every, chop = SURFACE.chop, fine = SURFACE.fine } = {}) {
  const spec = sea.spec,
    N = spec.size,
    use = Math.min(bands, spec.bands);
  // Per band: the grid the CPU works on (M x M: the band's own N, or for the finer moving band only its longer waves, M = N·fine),
  // and its modes: where each one sits in the spectrum and in that grid, the direction of its wave, how fast it turns (one picture's
  // worth, as cos and sin) and how fast it grows into a new sea.
  const B = [];
  for (let b = 0; b < use; b++) {
    const M = b === 0 ? N : Math.max(16, Math.round(N * fine)),
      at = [],
      to = [];
    for (let z = 0; z < N; z++)
      for (let x = 0; x < N; x++) {
        const sx = x < N / 2 ? x : x - N,
          sz = z < N / 2 ? z : z - N;
        if (Math.abs(sx) >= M / 2 || Math.abs(sz) >= M / 2) continue; // too short a wave for this grid
        at.push(b * N * N + z * N + x);
        to.push(((sz + M) % M) * M + ((sx + M) % M));
      }
    const n = at.length,
      cell = Int32Array.from(at),
      ux = new Float64Array(n),
      uz = new Float64Array(n),
      turnC = new Float64Array(n),
      turnS = new Float64Array(n),
      rate = new Float64Array(n),
      fade = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const i = cell[j],
        kx = spec.k[2 * i],
        kz = spec.k[2 * i + 1],
        k = Math.sqrt(kx * kx + kz * kz) || 1e-5,
        w = spec.omega[i];
      ux[j] = kx / k;
      uz[j] = kz / k;
      turnC[j] = Math.cos(w * every);
      turnS[j] = Math.sin(w * every);
      rate[j] = 1 / growTime(w);
      fade[j] = Math.exp(-every * rate[j]);
    }
    B.push({
      M,
      fft: fftPlan(M),
      n,
      cell,
      grid: Int32Array.from(to),
      ux,
      uz,
      turnC,
      turnS,
      rate,
      fade,
      // the phase of every mode (cos, sin of w·t) and how far it still is from the new sea (f), at picture `pn` of sea `pv`
      pc: new Float64Array(n),
      ps: new Float64Array(n),
      pf: new Float64Array(n),
      pn: NaN,
      pv: -1,
      // the work: two complex fields (the height; the shift along x + i the shift along z)
      hr: new Float64Array(M * M),
      hi: new Float64Array(M * M),
      dr: new Float64Array(M * M),
      di: new Float64Array(M * M),
    });
  }
  // a picture of the sea at time t: per band the height H, the shift along x X and along z Z on its M x M grid
  const grids = () => B.map((q) => new Float32Array(q.M * q.M));
  const picture = () => ({ n: NaN, t: NaN, version: -1, done: 0, H: grids(), X: grids(), Z: grids() });
  let A = picture(),
    Bp = picture(),
    C = picture(); // A at or before now, Bp after it, C being made for after Bp

  // the phases of band q at picture n: turned on by one picture from the last if it was the one before, else worked out afresh
  const phases = (q, n) => {
    if (q.pn === n && q.pv === sea.version) return;
    const t = n * every,
      dt = t - sea.t0;
    if (q.pn === n - 1 && q.pv === sea.version)
      for (let j = 0; j < q.n; j++) {
        const c = q.pc[j],
          s = q.ps[j];
        q.pc[j] = c * q.turnC[j] - s * q.turnS[j];
        q.ps[j] = s * q.turnC[j] + c * q.turnS[j];
        q.pf[j] *= q.fade[j];
      }
    else
      for (let j = 0; j < q.n; j++) {
        const w = spec.omega[q.cell[j]];
        q.pc[j] = Math.cos(w * t);
        q.ps[j] = Math.sin(w * t);
        q.pf[j] = dt <= 0 ? 1 : dt > 60 ? 0 : Math.exp(-dt * q.rate[j]);
      }
    q.pn = n;
    q.pv = sea.version;
  };

  // the pieces of a picture: for each band, the modes at time t, then the FFT of the rows (in two halves), then of the columns (two
  // halves, the last one keeps the result): none of them more than a millisecond or two
  const EACH = 5,
    PIECES = EACH * use;
  function piece(P, i) {
    const q = B[Math.floor(i / EACH)],
      what = i % EACH,
      M = q.M,
      { hr, hi, dr, di } = q;
    if (what === 0) {
      phases(q, P.n);
      const F = sea.from,
        T = sea.to;
      hr.fill(0);
      hi.fill(0);
      dr.fill(0);
      di.fill(0);
      for (let j = 0; j < q.n; j++) {
        const i4 = 4 * q.cell[j],
          f = q.pf[j],
          xr = T[i4] + (F[i4] - T[i4]) * f,
          xi = T[i4 + 1] + (F[i4 + 1] - T[i4 + 1]) * f,
          zr = T[i4 + 2] + (F[i4 + 2] - T[i4 + 2]) * f,
          zi = T[i4 + 3] + (F[i4 + 3] - T[i4 + 3]) * f;
        if (!xr && !xi && !zr && !zi) continue;
        const pr = q.pc[j],
          pi = -q.ps[j] * OCEAN.standing,
          // h = x·p + conj(z·p), as the GPU's evolve pass (EVOLVE_GLSL)
          r = xr * pr - xi * pi + (zr * pr - zi * pi),
          m = xr * pi + xi * pr - (zr * pi + zi * pr),
          a = q.ux[j],
          b = q.uz[j],
          g = q.grid[j];
        hr[g] = r;
        hi[g] = m;
        // i·kx/k·h + i·(i·kz/k·h): after the FFT the real part is the shift along x, the imaginary along z
        dr[g] = -a * m - b * r;
        di[g] = a * r - b * m;
      }
    } else if (what <= 2) {
      q.fft(hr, hi, what === 1 ? 0 : M / 2, M / 2, false);
      q.fft(dr, di, what === 1 ? 0 : M / 2, M / 2, false);
    } else {
      q.fft(hr, hi, what === 3 ? 0 : M / 2, M / 2, true);
      q.fft(dr, di, what === 3 ? 0 : M / 2, M / 2, true);
      if (what === 3) {
        P.done = i + 1;
        return;
      }
      const b = Math.floor(i / EACH),
        H = P.H[b],
        X = P.X[b],
        Z = P.Z[b];
      for (let c = 0; c < M * M; c++) {
        H[c] = hr[c];
        X[c] = dr[c] * chop;
        Z[c] = di[c] * chop;
      }
    }
    P.done = i + 1;
  }
  const finish = (P) => {
    while (P.done < PIECES) piece(P, P.done);
  };
  // pictures are counted: picture n is the sea at n·every seconds (counting, not adding times up, keeps them exact)
  const start = (P, n) => {
    P.n = n;
    P.t = n * every;
    P.version = sea.version;
    P.done = 0;
  };
  const is = (P, n) => P.n === n && P.version === sea.version;

  // the pictures round time t: A ≤ t < Bp; C is made in pieces while t goes from A to Bp. → how far t is from A to Bp (0..1)
  function around(t) {
    const n = Math.floor(t / every);
    if (!is(A, n) || !is(Bp, n + 1)) {
      if (is(Bp, n) && Bp.done === PIECES) {
        // moved on by one picture: Bp is now, what was being made is the next
        const old = A;
        A = Bp;
        Bp = C;
        C = old;
        if (!is(Bp, n + 1)) start(Bp, n + 1);
        finish(Bp);
      } else {
        // a jump in time, or a new sea: both at once
        start(A, n);
        finish(A);
        start(Bp, n + 1);
        finish(Bp);
      }
      start(C, n + 2);
    }
    return t / every - n;
  }
  // a little of the next picture: as many pieces as the time since A asks for, so that C is done when Bp is reached
  const tick = (t) => {
    const n = Math.floor(t / every);
    if (!is(A, n) || A.done !== PIECES || !is(C, n + 2)) return;
    const want = Math.min(PIECES, Math.ceil((t / every - n) * PIECES * 1.25) + 1);
    while (C.done < want) piece(C, C.done);
  };

  // bilinear in a grid that repeats, as the GPU's texture sampler; the grid point j lies at j·L/N
  const lerpGrid = (G, N, u, v) => {
    const x0 = Math.floor(u),
      z0 = Math.floor(v),
      fx = u - x0,
      fz = v - z0,
      a = (x0 & (N - 1)) + (z0 & (N - 1)) * N,
      b = ((x0 + 1) & (N - 1)) + (z0 & (N - 1)) * N,
      c = (x0 & (N - 1)) + ((z0 + 1) & (N - 1)) * N,
      d = ((x0 + 1) & (N - 1)) + ((z0 + 1) & (N - 1)) * N;
    return (G[a] * (1 - fx) + G[b] * fx) * (1 - fz) + (G[c] * (1 - fx) + G[d] * fx) * fz;
  };
  const out = { h: 0, dx: 0, dz: 0 };
  // the water that lies at x, z when the sea is still: its height and where the waves have moved it (m)
  const sample = (x, z, t, o = out) => {
    const w = around(t);
    let h = 0,
      dx = 0,
      dz = 0;
    for (let b = 0; b < use; b++) {
      const M = B[b].M,
        s = M / spec.lengths[b],
        u = x * s,
        v = z * s;
      h += lerpGrid(A.H[b], M, u, v) * (1 - w) + lerpGrid(Bp.H[b], M, u, v) * w;
      dx += lerpGrid(A.X[b], M, u, v) * (1 - w) + lerpGrid(Bp.X[b], M, u, v) * w;
      dz += lerpGrid(A.Z[b], M, u, v) * (1 - w) + lerpGrid(Bp.Z[b], M, u, v) * w;
    }
    o.h = h;
    o.dx = dx;
    o.dz = dz;
    return o;
  };
  // the face over world x, z (m over the still water)
  const one = () => 1;
  const height = (x, z, t, damp = one) => {
    let qx = x,
      qz = z;
    for (let i = 0; i < SURFACE.steps; i++) {
      const d = damp(qx, qz);
      sample(qx, qz, t);
      qx = x - out.dx * d;
      qz = z - out.dz * d;
    }
    return sample(qx, qz, t).h * damp(qx, qz);
  };
  return { sample, height, tick, bands: use, chop, every };
}
