// Two-band directional k^-4 spectral wave engine ported from Sierra Water by Rehan
// (https://patch.gg/rehan/sierra-water, MIT License, Copyright (c) 2026 Rehan and Sierra Water contributors).
// Computes real-time dispersing gravity + capillary wave slopes (RG = long band 26.4 m, BA = short band 5.82 m)
// via a WebGL 2 Stockham FFT when float render targets are available, with a portable CPU radix-4 FFT fallback.
import * as THREE from 'three';

export const PERIODS = [26.4, 5.82];
export const WAVE_BANDS = [
  { length: PERIODS[0], peak: 4.6, heading: 0.48, spread: 3.9, rms: 0.081 },
  { length: PERIODS[1], peak: 0.96, heading: 0.26, spread: 2.25, rms: 0.051 },
];

const TAU = 2 * Math.PI;
const CUTOFF = 0.45;
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const rand = (seed) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

export const dispersion = (k) => Math.sqrt(9.81 * k + 0.000074 * k ** 3);
export const spatialFrequency = (i, n) => (i < n / 2 ? i : i - n);

const peakK = TAU / WAVE_BANDS[0].peak;
const peakRate = dispersion(peakK);
const branchMass = WAVE_BANDS.map(({ spread }) => {
  const step = Math.PI / 1024;
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += Math.cos((i + 0.5) * step) ** spread;
  return (sum * step) / Math.sqrt(TAU);
});

export function windSpread(ca, k, band) {
  const { spread } = WAVE_BANDS[band];
  let forward = Math.max(0, ca) ** spread;
  const weight = smooth(1.15, 2.75, k / peakK);
  if (weight > 0) {
    const inv = peakRate / dispersion(k);
    const angle = Math.min(Math.PI / 4, 2 * Math.exp(-2.12 * inv));
    const width = 0.43 - (0.145 / 3) * (4 * inv * inv - inv ** 8);
    const theta = Math.acos(Math.min(1, Math.max(-1, ca)));
    const a = (theta - angle) / width;
    const b = (theta + angle) / width;
    const c = (theta + angle - TAU) / width;
    const pair =
      ((Math.exp(-0.5 * a * a) + Math.exp(-0.5 * b * b) + Math.exp(-0.5 * c * c)) * branchMass[band]) / width;
    forward += weight * (pair - forward);
  }
  return 0.012 + 0.96 * forward + 0.08 * Math.max(0, -ca) ** (spread * 0.53);
}

export function waveSeeds(n) {
  const data = new Float32Array(4 * n * n);
  const random = rand(3847103);
  WAVE_BANDS.forEach(({ length, peak, heading, rms }, band) => {
    const step = length / n;
    const frequency = TAU / length;
    const kp = TAU / peak;
    let slopeVariance = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = spatialFrequency(i, n);
        const z = spatialFrequency(j, n);
        const m = Math.hypot(x, z);
        if (!m || m >= n * CUTOFF) continue;
        const k = frequency * m;
        const ca = (Math.cos(heading) * z + Math.sin(heading) * x) / m;
        const directional = windSpread(ca, k, band);
        const taper = 1 - smooth(0.24, CUTOFF, m / n);
        const density = (directional * taper * taper * Math.exp(-1.28 * (kp / k) ** 2)) / k ** 4;
        const amp = Math.sqrt(-2 * Math.log(Math.max(1e-7, random())) * density);
        const phase = TAU * random();
        const idx = 4 * (i + j * n) + 2 * band;
        data[idx] = amp * Math.cos(phase);
        data[idx + 1] = amp * Math.sin(phase);
        const dx = Math.sin((TAU * x) / n) / step;
        const dz = Math.sin((TAU * z) / n) / step;
        slopeVariance += 0.5 * amp * amp * (dx * dx + dz * dz);
      }
    }
    const factor = rms / Math.sqrt(slopeVariance || 1);
    for (let i = band * 2; i < data.length; i += 4) {
      data[i] *= factor;
      data[i + 1] *= factor;
    }
  });
  return data;
}

// ---------------------------------------------------------------- GPU Stockham FFT (WebGL 2 + EXT_color_buffer_float)
function createGpuSpectrum(renderer) {
  const size = 64;
  const seeds = waveSeeds(size);
  const init = new THREE.DataTexture(seeds, size, size, THREE.RGBAFormat, THREE.FloatType);
  init.minFilter = init.magFilter = THREE.NearestFilter;
  init.needsUpdate = true;
  init.name = 'sierra wave seeds';

  const scratch = (type = THREE.FloatType) =>
    new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false,
      stencilBuffer: false,
      type,
      format: THREE.RGFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
    });

  const result = scratch(THREE.HalfFloatType);
  const a = scratch(THREE.FloatType);
  const b = scratch(THREE.FloatType);
  result.texture.magFilter = THREE.LinearFilter;
  result.texture.minFilter = THREE.LinearFilter;
  result.texture.name = 'sierra wave height';

  const gradients = new THREE.WebGLRenderTarget(size, size, {
    depthBuffer: false,
    stencilBuffer: false,
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
  });
  gradients.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  gradients.texture.name = 'sierra wave slopes';

  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.PlaneGeometry(2, 2);
  const u = {
    seed: { value: init },
    clock: { value: 0 },
    inputMap: { value: null },
    vertical: { value: false },
    lengthPair: { value: new THREE.Vector2(...PERIODS) },
    subsize: { value: 2 },
  };

  const pass = (code) => {
    const scene = new THREE.Scene();
    const material = new THREE.ShaderMaterial({
      uniforms: u,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float;
        const int n = ${size};
        const float tau = 6.283185307179586;
        uniform highp sampler2D seed, inputMap;
        uniform float clock;
        uniform vec2 lengthPair;
        uniform int subsize;
        uniform bool vertical;
        ${code}`,
    });
    const mesh = new THREE.Mesh(quad, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { scene, material };
  };

  const advance = pass(`
    void main() {
      ivec2 uv0 = ivec2(gl_FragCoord.xy);
      vec2 modes = vec2((uv0 + ivec2(n / 2)) % n - ivec2(n / 2));
      if (dot(modes, modes) >= ${(size * CUTOFF) ** 2}) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }
      vec2 k = (tau * length(modes)) / lengthPair;
      vec2 omega = sqrt(9.81 * k + 0.000074 * k * k * k);
      vec4 a = texelFetch(seed, uv0, 0);
      vec4 b = texelFetch(seed, (ivec2(n) - uv0) % n, 0);
      vec2 c = cos(omega * clock);
      vec2 s = sin(omega * clock);
      vec2 re = 0.5 * ((a.xz + b.xz) * c + (a.yw + b.yw) * s);
      vec2 im = 0.5 * ((a.yw - b.yw) * c - (a.xz - b.xz) * s);
      gl_FragColor = vec4(re.x - im.y, im.x + re.y, 0.0, 1.0);
    }`);

  const butterfly = pass(`
    vec2 turn(vec2 x, vec2 w) {
      return x * w.x + vec2(-x.y, x.x) * w.y;
    }
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy);
      int i = vertical ? p.y : p.x;
      ivec2 axis = vertical ? ivec2(0, 1) : ivec2(1, 0);
      if (subsize == 2) {
        ivec2 a = vertical ? ivec2(p.x, i / 2) : ivec2(i / 2, p.y);
        vec2 x = texelFetch(inputMap, a, 0).rg;
        vec2 y = texelFetch(inputMap, a + axis * (n / 2), 0).rg;
        gl_FragColor = vec4((i % 2 == 0) ? x + y : x - y, 0.0, 1.0);
        return;
      }
      int mask = (subsize >> 2) - 1;
      int j = ((i >> 2) & ~mask) | (i & mask);
      ivec2 a = vertical ? ivec2(p.x, j) : ivec2(j, p.y);
      ivec2 d = axis * (n / 4);
      float phase = tau * float(i & (subsize - 1)) / float(subsize);
      vec2 w = vec2(cos(phase), sin(phase));
      vec2 w2 = vec2(w.x * w.x - w.y * w.y, 2.0 * w.x * w.y);
      vec2 even = texelFetch(inputMap, a, 0).rg + turn(texelFetch(inputMap, a + 2 * d, 0).rg, w2);
      vec2 odd = texelFetch(inputMap, a + d, 0).rg + turn(texelFetch(inputMap, a + 3 * d, 0).rg, w2);
      gl_FragColor = vec4(even + turn(odd, w), 0.0, 1.0);
    }`);

  const derivatives = pass(`
    vec2 h(ivec2 q) { return texelFetch(inputMap, (q + ivec2(n)) % n, 0).rg; }
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy), d = ivec2(1, 0);
      vec2 dx = h(p - d) - h(p + d);
      vec2 dz = h(p - d.yx) - h(p + d.yx);
      vec2 k = 1.1 * float(n) / lengthPair;
      gl_FragColor = 0.5 + vec4(dx.x, dz.x, dx.y, dz.y) * k.xxyy;
    }`);

  const draw = (p, target) => {
    renderer.setRenderTarget(target);
    renderer.render(p.scene, cam);
  };

  let last = -1;
  function update(time) {
    if (last >= 0 && time >= last && time - last < 0.032) return;
    if (renderer.getContext()?.isContextLost?.()) return;
    last = time;
    const oldTarget = renderer.getRenderTarget();
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    u.clock.value = time;
    draw(advance, a);
    let source = a;
    for (let axis = 0; axis < 2; axis++) {
      u.vertical.value = axis !== 0;
      for (let stride = size === 128 ? 2 : 4; stride <= size; stride *= 4) {
        u.subsize.value = stride;
        u.inputMap.value = source.texture;
        const dest = stride === size && axis === 1 ? result : source === a ? b : a;
        draw(butterfly, dest);
        source = dest;
      }
    }
    u.inputMap.value = result.texture;
    draw(derivatives, gradients);
    renderer.setRenderTarget(oldTarget);
    renderer.autoClear = oldAuto;
  }

  function dispose() {
    init.dispose();
    a.dispose();
    b.dispose();
    result.dispose();
    gradients.dispose();
    quad.dispose();
    advance.material.dispose();
    butterfly.material.dispose();
    derivatives.material.dispose();
  }

  update(0);
  return { texture: gradients.texture, height: result.texture, update, dispose, gpu: true, size };
}

// ---------------------------------------------------------------- Portable 64^2 CPU radix-4 FFT fallback
function createPortableSpectrum(renderer) {
  const n = 64;
  const size = n * n;
  const mask = n - 1;
  const reverse = (i) => ((i & 3) << 4) | (i & 12) | ((i >> 4) & 3);
  const turns = new Float64Array((n / 4) * 6);
  for (let k = 0; k < n / 4; k++) {
    for (let p = 1; p <= 3; p++) {
      const a = (TAU * k * p) / n;
      const i = 6 * k + 2 * (p - 1);
      turns[i] = Math.cos(a);
      turns[i + 1] = Math.sin(a);
    }
  }
  function transform(f, step, line) {
    for (let row = 0; row < n; row++) {
      const start = row * line;
      const end = start + n * step;
      for (let group = 1; group < n; group *= 4) {
        const stride = group * step;
        const delta = turns.length / group;
        for (let base = start; base < end; base += 4 * stride) {
          for (let k = 0, a = base; k < turns.length; k += delta, a += step) {
            const b = a + stride,
              c = b + stride,
              d = c + stride;
            const br = f[b] * turns[k] - f[b + 1] * turns[k + 1],
              bi = f[b] * turns[k + 1] + f[b + 1] * turns[k];
            const cr = f[c] * turns[k + 2] - f[c + 1] * turns[k + 3],
              ci = f[c] * turns[k + 3] + f[c + 1] * turns[k + 2];
            const dr = f[d] * turns[k + 4] - f[d + 1] * turns[k + 5],
              di = f[d] * turns[k + 5] + f[d + 1] * turns[k + 4];
            const er = f[a] + cr,
              ei = f[a + 1] + ci,
              fr = f[a] - cr,
              fi = f[a + 1] - ci;
            const or = br + dr,
              oi = bi + di,
              gr = br - dr,
              gi = bi - di;
            f[a] = er + or;
            f[a + 1] = ei + oi;
            f[c] = er - or;
            f[c + 1] = ei - oi;
            f[b] = fr - gi;
            f[b + 1] = fi + gr;
            f[d] = fr + gi;
            f[d + 1] = fi - gr;
          }
        }
      }
    }
  }

  const seeds = waveSeeds(n);
  const layers = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const index = i + j * n;
      const other = (-i & mask) + (-j & mask) * n;
      if (other <= index || !(seeds[4 * index] || seeds[4 * index + 1])) continue;
      const r = spatialFrequency(i, n) ** 2 + spatialFrequency(j, n) ** 2;
      (layers[r] ??= []).push(index);
    }
  }
  const shells = [],
    coords = [],
    pairs = [];
  for (let r = 1; r < layers.length; r++) {
    if (!layers[r]) continue;
    for (const index of layers[r]) {
      const x = index & mask,
        z = Math.floor(index / n);
      coords.push(2 * (reverse(x) + n * reverse(z)), 2 * (reverse(-x) + n * reverse(-z)));
      const i = 4 * index,
        j = 4 * ((-x & mask) + n * (-z & mask));
      for (let b = 0; b < 4; b += 2) {
        const p = i + b,
          q = j + b;
        pairs.push(
          0.5 * (seeds[p] + seeds[q]),
          0.5 * (seeds[p + 1] + seeds[q + 1]),
          0.5 * (seeds[p + 1] - seeds[q + 1]),
          0.5 * (seeds[q] - seeds[p]),
        );
      }
    }
    const k = TAU * Math.sqrt(r);
    shells.push({ end: coords.length, long: dispersion(k / PERIODS[0]), short: dispersion(k / PERIODS[1]) });
  }
  const indices = new Uint16Array(coords);
  const modes = new Float64Array(pairs);
  const f = new Float64Array(size * 2);

  const height = new THREE.DataTexture(new Uint16Array(size), n, n, THREE.RedFormat, THREE.HalfFloatType);
  height.wrapS = height.wrapT = THREE.RepeatWrapping;
  height.minFilter = height.magFilter = THREE.LinearFilter;
  const texture = new THREE.DataTexture(new Uint16Array(size * 4), n, n, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.min(4, renderer?.capabilities?.getMaxAnisotropy?.() || 1);

  const pack = (dst, src) => {
    for (let i = 0; i < src.length; i++) dst[i] = THREE.DataUtils.toHalfFloat(src[i]);
  };
  const slope = new Float32Array(4 * size);
  const mips = [];
  for (let width = n; width >= 1; width >>= 1) {
    const data = width === n ? texture.image.data : new Uint16Array(width * width * 4);
    texture.mipmaps.push({ width, height: width, data });
    mips.push({ width, values: width === n ? slope : new Float32Array(data.length), data });
  }
  const kLong = (1.1 * n) / PERIODS[0];
  const kShort = (1.1 * n) / PERIODS[1];

  let last = -1;
  function update(time) {
    if (last >= 0 && time >= last && time - last < 0.016) return;
    last = time;
    f.fill(0);
    let idx = 0,
      p = 0;
    for (let i = 0; i < shells.length; i++) {
      const { end, long, short } = shells[i];
      const c = Math.cos(time * long),
        s = Math.sin(time * long);
      const u = Math.cos(time * short),
        v = Math.sin(time * short);
      for (; idx < end; p += 8) {
        const a = indices[idx++],
          b = indices[idx++];
        const h0 = c * modes[p] + s * modes[p + 1];
        const h1 = c * modes[p + 2] + s * modes[p + 3];
        const h2 = u * modes[p + 4] + v * modes[p + 5];
        const h3 = u * modes[p + 6] + v * modes[p + 7];
        f[a] = h0 - h3;
        f[a + 1] = h1 + h2;
        f[b] = h0 + h3;
        f[b + 1] = h2 - h1;
      }
    }
    transform(f, 2, 2 * n);
    transform(f, 2 * n, 2);
    const red = height.image.data;
    for (let index = 0; index < size; index++) {
      const x = index & mask,
        q = index * 2;
      const a = x === 0 ? q + 2 * mask : q - 2,
        b = x === mask ? q - 2 * mask : q + 2;
      const c = (q - 2 * n) & (2 * size - 1),
        d = (q + 2 * n) & (2 * size - 1);
      red[index] = THREE.DataUtils.toHalfFloat(f[q]);
      slope[2 * q] = 0.5 + kLong * (f[a] - f[b]);
      slope[2 * q + 1] = 0.5 + kLong * (f[c] - f[d]);
      slope[2 * q + 2] = 0.5 + kShort * (f[a + 1] - f[b + 1]);
      slope[2 * q + 3] = 0.5 + kShort * (f[c + 1] - f[d + 1]);
    }
    pack(mips[0].data, slope);
    for (let i = 1; i < mips.length; i++) {
      const src = mips[i - 1].values,
        { width, values, data } = mips[i],
        step = 8 * width;
      let k = 0;
      for (let y = 0; y < width; y++) {
        for (let x = 0; x < width; x++) {
          const a = 2 * y * step + 8 * x;
          for (let j = a; j < a + 4; j++)
            values[k++] = 0.25 * (src[j] + src[j + 4] + src[j + step] + src[j + step + 4]);
        }
      }
      pack(data, values);
    }
    height.needsUpdate = texture.needsUpdate = true;
  }

  update(0);
  return {
    texture,
    height,
    update,
    dispose() {
      height.dispose();
      texture.dispose();
    },
    gpu: false,
    size: n,
  };
}

export function createSpectrum(renderer, low = false) {
  const canFloat = renderer?.extensions?.has?.('EXT_color_buffer_float') && renderer?.capabilities?.isWebGL2;
  return canFloat ? createGpuSpectrum(renderer, low) : createPortableSpectrum(renderer);
}
