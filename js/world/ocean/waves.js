// The sea's waves on the GPU, in three.js render targets: every frame the modes of js/world/ocean/spectrum.js are turned on in time,
// an inverse FFT makes them into a patch of sea per cascade, and a last pass writes what the sea's material reads: the shift of every
// point of the patch (x, height, z) and the face's normal with the foam on it (whitecaps where the face folds over, kept a while and
// blown along by the wind).
//   const waves = createOceanWaves(renderer, sea);    // sea = seaState(...); its from / to / t0 are read again when sea.version changes
//   waves.update(t, dt);                               // once a frame, before the sea is drawn; t in seconds, the same t the CPU is asked
//   waves.uniforms → { uOceanDisp0..2, uOceanDetail0..2, uOceanLengths }: give them to the material (they follow the ping-pong)
//   waves.dispose()
// The patches: RGBA16F, repeating, mipmapped (the far sea reads a blurred one); displacement = (shift x · chop, height, shift z · chop, foam),
// detail = (normal, foam). Units: metres, seconds. Not here: how the sea looks (js/world/shore/sea.js), the CPU's copy (surface.js).
// Ported from directed-ocean's WebGL2 path (webgl.js: evolve, Stockham FFT, surface pass; MIT, Copyright (c) 2026 Directed Games and
// directed-ocean contributors), rewritten for three.js render targets; the mode at time t is a formula here (spectrum.js), not a step.
import * as THREE from 'three';
import { EVOLVE_GLSL } from './spectrum.js';
import { SURFACE } from './surface.js';

export const WAVES = {
  foamLife: 1.9, // s: how long the foam of a breaking crest lasts (its half-life is 0.69 of this)
  foamDrift: 1.35, // the foam moves with the wind at this many times ... of the patch per second (directed-ocean's)
};

const VS = /* glsl */ `
  void main() { vec2 p = vec2( gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0 ); gl_Position = vec4( p, 0.0, 1.0 ); }`;

// the modes now, as complex height and shift (spectrum.js EVOLVE_GLSL), for every cell of every band (bands stacked: y = band·N + z)
const EVOLVE = (N) => /* glsl */ `
  precision highp float;
  uniform sampler2D uFrom, uTo; uniform float uTime, uT0; uniform vec4 uLengths;
  layout( location = 0 ) out vec4 outWaves;
  ${EVOLVE_GLSL}
  void main() {
    ivec2 px = ivec2( gl_FragCoord.xy ); int band = px.y / ${N};
    ivec2 cell = ivec2( px.x, px.y - band * ${N} );
    vec2 idx = vec2( cell.x >= ${N / 2} ? cell.x - ${N} : cell.x, cell.y >= ${N / 2} ? cell.y - ${N} : cell.y );
    float len = band == 0 ? uLengths.x : band == 1 ? uLengths.y : uLengths.z;
    outWaves = oceanWaves( texelFetch( uFrom, px, 0 ), texelFetch( uTo, px, 0 ), idx * 6.28318530718 / len, uTime, uT0 );
  }`;

// one stage of the Stockham inverse FFT, along the rows or the columns of every band at once
const FFT = (N) => /* glsl */ `
  precision highp float;
  uniform sampler2D uSource; uniform int uSpan, uVertical;
  layout( location = 0 ) out vec4 outVal;
  vec2 cmul( vec2 a, vec2 b ) { return vec2( a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x ); }
  void main() {
    ivec2 px = ivec2( gl_FragCoord.xy ); int band = px.y / ${N}, yLocal = px.y - band * ${N};
    int idx = uVertical == 1 ? yLocal : px.x, step2 = uSpan * 2, block = idx / step2, j = idx - block * step2;
    int k = j >= uSpan ? j - uSpan : j, in0 = block * uSpan + k, in1 = in0 + ${N / 2};
    ivec2 p0 = uVertical == 1 ? ivec2( px.x, band * ${N} + in0 ) : ivec2( in0, px.y );
    ivec2 p1 = uVertical == 1 ? ivec2( px.x, band * ${N} + in1 ) : ivec2( in1, px.y );
    vec4 even = texelFetch( uSource, p0, 0 ), odd = texelFetch( uSource, p1, 0 );
    float angle = 6.28318530718 * float( k ) / float( step2 );
    vec2 tw = vec2( cos( angle ), sin( angle ) );
    vec4 rot = vec4( cmul( odd.xy, tw ), cmul( odd.zw, tw ) );
    outVal = j >= uSpan ? even - rot : even + rot;
  }`;

// a band's patch: shift and height, the normal, the foam (where the face folds: the Jacobian; kept and blown along)
const SURFACE_FS = (N) => /* glsl */ `
  precision highp float;
  uniform sampler2D uSpatial, uPrev; uniform int uBand; uniform float uLength, uDt, uChop, uLife, uDrift; uniform vec2 uWind;
  layout( location = 0 ) out vec4 outDisp;
  layout( location = 1 ) out vec4 outDetail;
  vec4 at( int x, int z ) { return texelFetch( uSpatial, ivec2( x & ${N - 1}, uBand * ${N} + ( z & ${N - 1} ) ), 0 ); }
  void main() {
    ivec2 px = ivec2( gl_FragCoord.xy );
    float deriv = 0.5 * float( ${N} ) / uLength;
    vec3 gain = vec3( uChop, 1.0, uChop ) * deriv;
    vec3 ex = ( at( px.x + 1, px.y ).zxw - at( px.x - 1, px.y ).zxw ) * gain;
    vec3 ez = ( at( px.x, px.y + 1 ).zxw - at( px.x, px.y - 1 ).zxw ) * gain;
    vec3 tx = vec3( 1.0, 0.0, 0.0 ) + ex, tz = vec3( 0.0, 0.0, 1.0 ) + ez;
    vec3 normal = normalize( cross( tz, tx ) );
    float mean = 0.5 * ( tx.x + tz.z ), gap = 0.5 * ( tx.x - tz.z );
    float squeeze = mean - sqrt( max( gap * gap + tz.x * tx.z, 0.0 ) );
    float downwind = smoothstep( 0.0, 0.2, dot( normal.xz, uWind ) );
    float crest = clamp( 1.0 - squeeze, 0.0, 1.0 ) * downwind;
    vec2 uv = ( vec2( px ) + 0.5 ) / float( ${N} ) - uWind * uDrift * uDt / uLength;
    float prev = textureLod( uPrev, uv, 0.0 ).w;
    float foam = max( crest, prev * exp( - uDt / uLife ) );
    vec4 v = at( px.x, px.y );
    outDisp = vec4( v.z * uChop, v.x, v.w * uChop, foam );
    outDetail = vec4( normal, foam );
  }`;

export function createOceanWaves(renderer, sea, { chop = SURFACE.chop } = {}) {
  const spec = sea.spec,
    N = spec.size,
    bands = spec.bands,
    H = N * bands,
    float = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
  // the spectrum: what the sea is now and what it grows into
  const data = (src) => {
    const t = new THREE.DataTexture(new Float32Array(src), N, H, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    return t;
  };
  const from = data(sea.from),
    to = data(sea.to);
  let version = sea.version;
  const flat = () =>
    new THREE.WebGLRenderTarget(N, H, {
      type: float,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
  const fft = [flat(), flat()];
  const patch = () =>
    new THREE.WebGLRenderTarget(N, N, {
      count: 2,
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: true,
      anisotropy: 4,
    });
  const patches = Array.from({ length: bands }, () => [patch(), patch()]);
  let cur = 0;

  const pass = (fs, uniforms) =>
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VS,
      fragmentShader: fs,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
  const lengths = new THREE.Vector4(...[...spec.lengths, 0, 0, 0].slice(0, 4));
  const evolve = pass(EVOLVE(N), {
    uFrom: { value: from },
    uTo: { value: to },
    uTime: { value: 0 },
    uT0: { value: sea.t0 },
    uLengths: { value: lengths },
  });
  const stage = pass(FFT(N), { uSource: { value: null }, uSpan: { value: 1 }, uVertical: { value: 0 } });
  const surface = pass(SURFACE_FS(N), {
    uSpatial: { value: null },
    uPrev: { value: null },
    uBand: { value: 0 },
    uLength: { value: 1 },
    uDt: { value: 0 },
    uChop: { value: chop },
    uLife: { value: WAVES.foamLife },
    uDrift: { value: WAVES.foamDrift },
    uWind: { value: new THREE.Vector2(0, -1) },
  });
  // one big triangle over the target (gl_VertexID makes it; three wants a position all the same)
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  const quad = new THREE.Mesh(geo, evolve);
  quad.frustumCulled = false;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const draw = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad, cam);
  };

  const uniforms = {
    uOceanLengths: { value: lengths },
    ...Object.fromEntries(Array.from({ length: 3 }, (_, b) => [`uOceanDisp${b}`, { value: null }])),
    ...Object.fromEntries(Array.from({ length: 3 }, (_, b) => [`uOceanDetail${b}`, { value: null }])),
  };
  const show = () => {
    for (let b = 0; b < 3; b++) {
      const P = patches[Math.min(b, bands - 1)][cur];
      uniforms[`uOceanDisp${b}`].value = P.textures[0];
      uniforms[`uOceanDetail${b}`].value = P.textures[1];
    }
  };
  show();

  let at = NaN; // the time the patches show
  function update(t, dt) {
    at = t;
    if (sea.version !== version) {
      version = sea.version;
      from.image.data.set(sea.from);
      to.image.data.set(sea.to);
      from.needsUpdate = to.needsUpdate = true;
    }
    const keep = renderer.getRenderTarget(),
      xr = renderer.xr.enabled,
      clear = renderer.autoClear;
    renderer.xr.enabled = false;
    renderer.autoClear = false;
    // 1. the modes at time t
    evolve.uniforms.uTime.value = t;
    evolve.uniforms.uT0.value = sea.t0;
    draw(evolve, fft[0]);
    // 2. the inverse FFT: rows, then columns
    let src = 0;
    for (let vertical = 0; vertical < 2; vertical++) {
      stage.uniforms.uVertical.value = vertical;
      for (let s = 0; s < Math.log2(N); s++) {
        stage.uniforms.uSource.value = fft[src].texture;
        stage.uniforms.uSpan.value = 1 << s;
        draw(stage, fft[src ^ 1]);
        src ^= 1;
      }
    }
    // 3. every band's patch: shift, normal, foam (the foam of the last frame read back, blown along)
    const heading = ((sea.state?.heading ?? 0) * Math.PI) / 180;
    surface.uniforms.uWind.value.set(Math.sin(heading), -Math.cos(heading));
    surface.uniforms.uSpatial.value = fft[src].texture;
    surface.uniforms.uDt.value = Math.min(Math.max(dt, 0), 0.1);
    const next = cur ^ 1;
    for (let b = 0; b < bands; b++) {
      surface.uniforms.uBand.value = b;
      surface.uniforms.uLength.value = spec.lengths[b];
      surface.uniforms.uPrev.value = patches[b][cur].textures[0];
      draw(surface, patches[b][next]);
    }
    cur = next;
    show();
    renderer.setRenderTarget(keep);
    renderer.xr.enabled = xr;
    renderer.autoClear = clear;
  }

  return {
    uniforms,
    update,
    bands,
    size: N,
    get t() {
      return at;
    },
    // for a test: the patch of band b as numbers (half floats), what the material reads now
    read(b, out = new Uint16Array(N * N * 4)) {
      renderer.readRenderTargetPixels(patches[b][cur], 0, 0, N, N, out);
      return out;
    },
    dispose() {
      for (const t of [...fft, ...patches.flat()]) t.dispose();
      for (const m of [evolve, stage, surface]) m.dispose();
      from.dispose();
      to.dispose();
      geo.dispose();
    },
  };
}
