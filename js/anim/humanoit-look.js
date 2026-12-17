// Humanoit-inspired runner shading for Nature Studio (MIT, ported from github.com/azakhary/humanoit):
// - Skin: pre-integrated 6-Gaussian RGB subsurface scattering LUT (d'Eon et al., GPU Gems 3), dual-lobe GGX
//   specular (base skin + smoother natural oil film), screen-space curvature, warm rim back-scatter, grazing
//   peach-fuzz lift, and subtle procedural micro-pore relief (masked off eyeballs & dark brows).
// - Clothes: seamless procedural 2/2 woven twill normal/brightness/dye tile, subtle yarn mottling, and soft
//   grazing cloth fiber sheen + backlit rim.
// - Hair: dual-lobe shifted anisotropic Kajiya-Kay / Marschner-style specular bands along hair card flow,
//   warm pigment-tinted secondary sheen, and backlit edge halo.
// - Instant zero-reload live switch (?runner=humanoit|original + floating on-screen toggle button).
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../render/hooks.js';
import { registerFlag } from '../ui/flags.js';

export const RUNNER_LOOK = registerFlag({
  name: 'runner',
  type: 'choice',
  def: 'humanoit',
  label: 'Runner shading',
  where: 'move',
  options: { humanoit: 'Humanoit (SSS, cloth & hair)', original: 'Original' },
  onChange: (mode) => {
    uHmOn.value = mode === 'humanoit' ? 1 : 0;
  },
});

const uHmOn = { value: RUNNER_LOOK.value === 'humanoit' ? 1 : 0 };

// ---- Shared procedural LUTs (generated once lazily, pure JS, zero external binaries) ----

// d'Eon et al., GPU Gems 3 ch. 14, six radial Gaussians (ported from Humanoit src/skin/diffusion.js, MIT).
const SKIN_PROFILE = [
  [0.08, 0.233, 0.455, 0.649],
  [0.22, 0.1, 0.336, 0.344],
  [0.432, 0.118, 0.198, 0],
  [0.753, 0.113, 0.007, 0.007],
  [1.411, 0.358, 0.004, 0],
  [2.722, 0.078, 0, 0],
];

let shared = null;

function createDiffusionMap() {
  const width = 129;
  const height = 65;
  const data = new Uint16Array(width * height * 4);
  for (let j = 0; j < height; j++) {
    const curvature = 1.5 * (j / (height - 1)) ** 2;
    const samples = [];
    for (const [sigma, r, g, b] of SKIN_PROFILE) {
      for (let i = -32; i <= 32; i++) {
        const t = i / 8;
        const angle = curvature * sigma * t;
        if (Math.abs(angle) > Math.PI) continue;
        samples.push([Math.cos(angle), Math.sin(angle), Math.exp(-0.5 * t * t), r, g, b]);
      }
    }
    for (let i = 0; i < width; i++) {
      const cosine = (i * 2) / (width - 1) - 1;
      const sine = Math.sqrt(Math.max(0, 1 - cosine * cosine));
      let r = 0,
        g = 0,
        b = 0,
        rw = 0,
        gw = 0,
        bw = 0;
      for (const [x, y, w, a, c, d] of samples) {
        const irradiance = w * (Math.max(0, x * cosine + y * sine) - Math.max(0, cosine));
        r += irradiance * a;
        g += irradiance * c;
        b += irradiance * d;
        rw += w * a;
        gw += w * c;
        bw += w * d;
      }
      const k = (j * width + i) * 4;
      data[k] = THREE.DataUtils.toHalfFloat(r / rw);
      data[k + 1] = THREE.DataUtils.toHalfFloat(g / gw);
      data[k + 2] = THREE.DataUtils.toHalfFloat(b / bw);
      data[k + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.name = 'Humanoit skin diffusion LUT';
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}

// Seamless 2/2 twill fabric normal + yarn brightness + mottled dye tile
// (ported from Humanoit src/clothing/shader-twill.js, MIT).
function createTwillTile() {
  const size = 256;
  const threads = 32;
  const step = size / threads;
  let seed = 0x3fc44;
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  const heights = new Float32Array(size * size);
  const data = new Uint8ClampedArray(4 * size * size);
  const index = (x, y) => ((y + size) % size) * size + ((x + size) % size);
  const dye = new Float32Array(size * size);
  for (let n = 8; n <= size; n *= 2) {
    const grid = Float32Array.from({ length: n * n }, noise);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const a = (x * n) / size;
        const b = (y * n) / size;
        const i = Math.floor(a);
        const j = Math.floor(b);
        const u = a - i;
        const v = b - j;
        const r = (i + 1) % n;
        const t = (j + 1) % n;
        dye[y * size + x] +=
          (1 - v) * ((1 - u) * grid[j * n + i] + u * grid[j * n + r]) +
          v * ((1 - u) * grid[t * n + i] + u * grid[t * n + r]);
      }
    }
  }
  const warp = Float32Array.from({ length: threads }, noise);
  const weft = Float32Array.from({ length: threads }, noise);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = index(x, y);
      const i = Math.floor(x / step);
      const j = Math.floor(y / step);
      const u = (x + 0.5) / step - i - 0.5;
      const v = (y + 0.5) / step - j - 0.5;
      const over = (i - j + threads) % 4 < 2;
      const a = over ? u : v;
      const b = over ? v : u;
      const thread = over ? warp[i] : weft[j];
      const twist = Math.sin(16 * a + 6.283 * b + thread * 5);
      const crown = Math.sqrt(Math.max(0, 1 - 4 * a * a));
      const bend = Math.sin((i - j + u - v + 0.5) * Math.PI * 0.5);
      const h = 0.61 * crown + 0.39 * Math.abs(bend);
      heights[k] = h + 0.045 * twist + 0.13 * noise();
      data[4 * k + 2] = 127 + 203 * (h - 0.73) + 24 * twist + 48 * thread + 62 * noise() + (over ? 17 : -17);
      data[4 * k + 3] = 127 + 78 * dye[k];
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = index(x, y);
      data[4 * k] = 127.5 + 202 * (heights[index(x - 1, y)] - heights[index(x + 1, y)]);
      data[4 * k + 1] = 127.5 + 202 * (heights[index(x, y - 1)] - heights[index(x, y + 1)]);
    }
  }
  const tile = new THREE.DataTexture(new Uint8Array(data.buffer), size, size, THREE.RGBAFormat);
  tile.name = 'Humanoit 2/2 twill cloth';
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.magFilter = THREE.LinearFilter;
  tile.generateMipmaps = true;
  tile.anisotropy = 4;
  tile.userData.shared = true;
  tile.needsUpdate = true;
  return tile;
}

// Seamless tileable skin micro-relief + pore cavity + organic dermis mottling (pure JS, zero external assets).
function createSkinMicroTile() {
  const size = 256;
  const cells = 24;
  let seed = 0x91a7c3;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  const pDepth = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    px[i] = 0.15 + 0.7 * rand();
    py[i] = 0.15 + 0.7 * rand();
    pDepth[i] = 0.45 + 0.55 * rand();
  }
  const mottle = new Float32Array(size * size);
  for (let n = 4; n <= 32; n *= 2) {
    const g = Float32Array.from({ length: n * n }, () => rand() - 0.5);
    const amp = 1 / Math.sqrt(n);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const a = (x * n) / size;
        const b = (y * n) / size;
        const i = Math.floor(a);
        const j = Math.floor(b);
        const u = a - i;
        const v = b - j;
        const sx = u * u * (3 - 2 * u);
        const sy = v * v * (3 - 2 * v);
        const r = (i + 1) % n;
        const t = (j + 1) % n;
        const val =
          (1 - sy) * ((1 - sx) * g[j * n + i] + sx * g[j * n + r]) + sy * ((1 - sx) * g[t * n + i] + sx * g[t * n + r]);
        mottle[y * size + x] += val * amp;
      }
    }
  }
  const hMap = new Float32Array(size * size);
  const cav = new Float32Array(size * size);
  const idx = (x, y) => ((y + size) % size) * size + ((x + size) % size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const gy = (y / size) * cells;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      let d1 = 9,
        d2 = 9,
        dep = 0.7;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (cx + ox + cells) % cells;
          const ny = (cy + oy + cells) % cells;
          const k = ny * cells + nx;
          const dx = cx + ox + px[k] - gx;
          const dy = cy + oy + py[k] - gy;
          const d = Math.hypot(dx, dy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            dep = pDepth[k];
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      const pore = Math.exp(-d1 * d1 * 18.0) * dep;
      const ridge = Math.min(1, Math.max(0, (d2 - d1) * 1.4));
      const k = idx(x, y);
      cav[k] = pore;
      hMap[k] = 0.55 * ridge - 0.65 * pore + 0.35 * mottle[k];
    }
  }
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = idx(x, y);
      const dx = hMap[idx(x - 1, y)] - hMap[idx(x + 1, y)];
      const dy = hMap[idx(x, y - 1)] - hMap[idx(x, y + 1)];
      data[4 * k] = 127.5 + 165 * dx;
      data[4 * k + 1] = 127.5 + 165 * dy;
      data[4 * k + 2] = Math.min(255, Math.max(0, cav[k] * 255));
      data[4 * k + 3] = Math.min(255, Math.max(0, 128 + mottle[k] * 145));
    }
  }
  const tile = new THREE.DataTexture(new Uint8Array(data.buffer), size, size, THREE.RGBAFormat);
  tile.name = 'Humanoit skin micro-relief';
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.magFilter = THREE.LinearFilter;
  tile.generateMipmaps = true;
  tile.anisotropy = 4;
  tile.userData.shared = true;
  tile.needsUpdate = true;
  return tile;
}

function getShared() {
  if (!shared) {
    shared = {
      diffusion: createDiffusionMap(),
      twill: createTwillTile(),
      skinMicro: createSkinMicroTile(),
    };
  }
  return shared;
}

// ---- Shared tangent frame helper (from Humanoit src/clothing/shader-glsl.js, MIT) ----

const HM_TANGENT_GLSL = `
vec3 hmUnit( vec3 v ) {
  return v * inversesqrt( max( dot( v, v ), 1.e-20 ) );
}
mat3 hmFrame( vec3 n, vec2 st ) {
  vec3 dx = dFdx( -vViewPosition );
  vec3 dy = dFdy( -vViewPosition );
  vec2 a = dFdx( st );
  vec2 b = dFdy( st );
  float det = a.x * b.y - a.y * b.x;
  float orient = det < 0.0 ? -1.0 : 1.0;
  vec3 warp = ( dx * b.y - dy * a.y ) * orient;
  warp -= n * dot( warp, n );
  if ( dot( warp, warp ) < 1.e-18 ) warp = cross( abs( n.y ) < 0.94 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 ), n );
  warp = hmUnit( warp );
  vec3 weft = cross( n, warp );
  if ( dot( weft, dy * a.x - dx * b.x ) * orient < 0.0 ) weft = -weft;
  return mat3( warp, weft, n );
}
float hmResolved( vec2 st ) {
  vec2 f = max( abs( dFdx( st ) ), abs( dFdy( st ) ) );
  return 1.0 - smoothstep( 0.35, 0.85, max( f.x, f.y ) );
}
`;

// ---- 1. Dermal / Skin Hook (pre-integrated SSS + dual-lobe GGX + back-scatter + micro-pores) ----

const SKIN_PARS = `
uniform float uHmOn;
uniform sampler2D uHmDiffusion;
uniform sampler2D uHmSkinMicro;
varying vec2 vHmUv;
float hmSkinWeight = 0.0;
float hmSkinCurvature = 0.18;
float hmSkinOil = 0.28;
vec3 hmMacroN = vec3( 0.0, 0.0, 1.0 );
${HM_TANGENT_GLSL}
vec3 hmDiffuseProfile( float cosine, vec3 curvature ) {
  vec3 uv = ( sqrt( clamp( curvature / 1.5, 0.0, 1.0 ) ) * 64.0 + 0.5 ) / 65.0;
  float x = ( clamp( cosine, -1.0, 1.0 ) * 64.0 + 64.5 ) / 129.0;
  return vec3(
    texture2D( uHmDiffusion, vec2( x, uv.r ) ).r,
    texture2D( uHmDiffusion, vec2( x, uv.g ) ).g,
    texture2D( uHmDiffusion, vec2( x, uv.b ) ).b
  );
}
void RE_Direct_HmSkin(
  const in IncidentLight directLight,
  const in vec3 geometryPosition,
  const in vec3 geometryNormal,
  const in vec3 geometryViewDir,
  const in vec3 geometryClearcoatNormal,
  const in PhysicalMaterial material,
  inout ReflectedLight reflectedLight
) {
  if ( uHmOn < 0.5 || hmSkinWeight <= 0.001 ) {
    RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    return;
  }
  vec3 L = directLight.direction;
  vec3 N = geometryNormal;
  vec3 V = geometryViewDir;
  float nl = saturate( dot( N, L ) );
  float t = clamp( dot( hmMacroN, L ), -1.0, 1.0 );

  // Dual-lobe GGX specular: broad dermal base + sharper natural sebum/oil highlight
  PhysicalMaterial oilMat = material;
  oilMat.roughness = min( material.roughness, 0.26 );
  vec3 baseSpec = BRDF_GGX( L, V, N, material );
  vec3 oilSpec = BRDF_GGX( L, V, N, oilMat );
  vec3 sheen = mix( baseSpec, oilSpec, hmSkinWeight * hmSkinOil );
  reflectedLight.directSpecular += nl * directLight.color * sheen * 1.25;

  // Pre-integrated RGB subsurface scattering (d'Eon 6-Gaussian LUT + warm terminator band)
  const vec3 skinSpread = vec3( 1.45, 0.58, 0.28 );
  vec3 scatter = skinSpread * hmSkinCurvature;
  vec3 filtered = max( vec3( 0.0 ), vec3( max( t, 0.0 ) ) + hmDiffuseProfile( t, scatter ) );
  vec3 blend = hmSkinWeight * min( vec3( 1.0 ), skinSpread * vec3( 1.4, 0.88, 0.66 ) );
  vec3 delta = ( filtered - vec3( nl ) ) * blend;
  // Warm hemoglobin scatter right across the shadow terminator (clearly readable at 2-4m)
  float termBand = exp( -pow( ( t + 0.06 ) * 2.6, 2.0 ) );
  vec3 subDermal = vec3( 0.42, 0.12, 0.04 ) * ( termBand * hmSkinWeight * ( 0.35 + 0.65 * hmSkinCurvature ) );

  // Warm backlit rim transmission on grazing silhouettes (ears, nose, fingers, arms)
  float nv = saturate( dot( hmMacroN, V ) );
  float rimThin = pow( 1.0 - nv, 2.2 );
  float back = max( 0.0, -t + 0.15 );
  float phase = mix( 0.42, 1.0, pow( saturate( -dot( L, V ) ), 2.0 ) );
  vec3 trans = vec3( 1.0, 0.34, 0.16 ) * ( 0.62 * hmSkinWeight * back * phase * rimThin );

  vec3 lit = directLight.color * BRDF_Lambert( material.diffuseColor );
  reflectedLight.directDiffuse += lit * max( vec3( 0.0 ), vec3( nl ) + delta + subDermal + trans );

  // Grazing peach-fuzz velvet lift (Humanoit diffusion.js)
  float fuzz = pow( 1.0 - nv, 2.8 ) * ( 0.22 + 0.78 * max( t, 0.0 ) );
  reflectedLight.directSpecular += directLight.color * vec3( 1.0, 0.90, 0.82 ) * ( fuzz * 0.26 * hmSkinWeight );
}
#undef RE_Direct
#define RE_Direct RE_Direct_HmSkin
`;

const SKIN_SURFACE = `
{
  hmMacroN = hmUnit( nonPerturbedNormal );
  vec3 hmDx = dFdx( -vViewPosition );
  vec3 hmDy = dFdy( -vViewPosition );
  // Screen-space curvature scaled from inverse metres into dermal scattering units (0.22..1.38)
  float hmKx = length( dFdx( hmMacroN ) ) / max( 1.e-4, length( hmDx ) );
  float hmKy = length( dFdy( hmMacroN ) ) / max( 1.e-4, length( hmDy ) );
  float hmCurv = clamp( max( hmKx, hmKy ) * 0.022, 0.24, 1.38 );

  vec2 hmPoreUv = vHmUv * 38.0;
  vec2 hmGrainUv = vHmUv * 16.0;
  vec2 hmMottleUv = vHmUv * 5.5;
  float hmResFine = hmResolved( hmPoreUv );
  float hmResMid = hmResolved( hmGrainUv );
  vec4 hmPore = texture2D( uHmSkinMicro, hmPoreUv );
  vec4 hmGrain = texture2D( uHmSkinMicro, hmGrainUv );
  vec4 hmBroad = texture2D( uHmSkinMicro, hmMottleUv );
  mat3 hmTbn = hmFrame( normal, hmGrainUv );

  // Mask dermal pixels cleanly away from white eye sclera and dark brows/lashes (same sheet)
  vec3 hmCol = diffuseColor.rgb;
  float hmLuma = dot( hmCol, vec3( 0.2126, 0.7152, 0.0722 ) );
  float hmMaxC = max( hmCol.r, max( hmCol.g, hmCol.b ) );
  float hmMinC = min( hmCol.r, min( hmCol.g, hmCol.b ) );
  float hmSat = ( hmMaxC - hmMinC ) / max( hmMaxC, 1e-4 );
  float hmWarm = smoothstep( 0.01, 0.06, hmCol.r - hmCol.b );
  float hmNotWhiteEye = 1.0 - smoothstep( 0.44, 0.62, hmLuma ) * ( 1.0 - smoothstep( 0.12, 0.26, hmSat ) );
  float hmNotDarkBrow = smoothstep( 0.02, 0.065, hmLuma );
  float hmMask = hmWarm * hmNotWhiteEye * hmNotDarkBrow * uHmOn;

  hmSkinWeight = hmMask;
  hmSkinCurvature = hmCurv;

  if ( hmMask > 0.001 ) {
    float hmCav = hmPore.b * hmResFine * 0.65 + hmGrain.b * hmResMid * 0.35;
    float hmMottle = ( hmBroad.a - 0.5 ) * 0.65 + ( hmGrain.a - 0.5 ) * 0.35;
    // Healthy organic dermal warmth & micro-tone depth (replaces flat beige)
    vec3 hmTint = vec3( 1.04, 0.985, 0.945 ) * exp( vec3( 0.14, -0.18, -0.24 ) * hmMottle );
    diffuseColor.rgb *= mix( vec3( 1.0 ), hmTint * ( 1.0 - 0.09 * hmCav ), hmMask );
    // Two-scale dermal normal relief (readable both at mid-distance and close-up)
    vec2 hmSlope = ( ( hmPore.rg - 0.5 ) * 0.45 * hmResFine + ( hmGrain.rg - 0.5 ) * 0.32 * hmResMid ) * hmMask;
    normal = hmUnit( normal + hmTbn[ 0 ] * hmSlope.x + hmTbn[ 1 ] * hmSlope.y );
    // Natural satin dermal roughness (soft skin gloss instead of dry chalk)
    float hmTargetRough = clamp( mix( roughnessFactor, 0.46, 0.65 ) + 0.08 * hmCav - 0.06 * hmMottle, 0.30, 0.72 );
    roughnessFactor = mix( roughnessFactor, hmTargetRough, hmMask );
    hmSkinOil = clamp( 0.42 + 0.18 * hmMottle - 0.12 * hmCav, 0.22, 0.62 );
  }
}
`;

const SKIN_INDIRECT_WARMTH = `
if ( uHmOn > 0.5 && hmSkinWeight > 0.001 ) {
  // Living subsurface bounce & satin sky sheen under canopy shade
  float hmNv = saturate( dot( hmMacroN, geometryViewDir ) );
  float hmRim = pow( 1.0 - hmNv, 2.3 );
  float hmTop = saturate( dot( hmMacroN, normalize( vec3( 0.15, 0.85, 0.50 ) ) ) );
  // Warm sub-dermal scatter in shadowed curves so shaded skin stays alive, never gray-green
  reflectedLight.indirectDiffuse *= mix( vec3( 1.0 ), vec3( 1.12, 1.00, 0.90 ), hmSkinWeight * 0.75 );
  // Soft satin skin sheen & rosy rim from ambient sky dome
  vec3 hmSatin = reflectedLight.indirectDiffuse * ( vec3( 0.28, 0.21, 0.17 ) * hmRim + vec3( 0.14, 0.12, 0.10 ) * pow( hmTop, 3.0 ) );
  reflectedLight.indirectSpecular += hmSatin * hmSkinWeight;
}
`;

// ---- 2. Woven Cloth Hook (Humanoit 2/2 twill normal/dye + grazing fiber sheen) ----

const CLOTH_PARS = `
uniform float uHmOn;
uniform sampler2D uHmTwill;
varying vec2 vHmUv;
float hmClothWeight = 0.0;
float hmClothSheen = 0.0;
${HM_TANGENT_GLSL}
void RE_Direct_HmCloth(
  const in IncidentLight directLight,
  const in vec3 geometryPosition,
  const in vec3 geometryNormal,
  const in vec3 geometryViewDir,
  const in vec3 geometryClearcoatNormal,
  const in PhysicalMaterial material,
  inout ReflectedLight reflectedLight
) {
  RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  if ( uHmOn < 0.5 || hmClothWeight <= 0.001 ) return;
  vec3 L = directLight.direction;
  vec3 N = geometryNormal;
  vec3 V = geometryViewDir;
  float nl = dot( N, L );
  float nv = saturate( dot( N, V ) );
  float grazing = pow( 1.0 - nv, 2.3 );
  // Pronounced cotton/athletic velvet grazing fiber sheen along shoulders, sleeves & folds
  float wrap = saturate( ( nl + 0.42 ) / 1.42 );
  float backlit = pow( saturate( -dot( L, V ) ), 2.0 );
  vec3 fiberTint = mix( material.diffuseColor * 1.35 + vec3( 0.08 ), vec3( 1.0 ), 0.42 );
  reflectedLight.directSpecular += directLight.color * fiberTint * ( hmClothSheen * grazing * ( 0.30 * wrap + 0.26 * backlit ) );
  // Soft cloth wrap diffuse so folds feel like woven fabric, not hard plastic
  float wrapExtra = max( 0.0, wrap - max( 0.0, nl ) ) * 0.24 * hmClothWeight;
  reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor ) * wrapExtra;
}
#undef RE_Direct
#define RE_Direct RE_Direct_HmCloth
`;

const CLOTH_SURFACE = `
{
  // Two scales: mid-scale cotton heather/slub visible at 2-5m + fine 2/2 twill weave up close
  vec2 hmHeatherUv = vHmUv * 11.0;
  vec2 hmClothUv = vHmUv * 36.0;
  float hmResFine = hmResolved( hmClothUv );
  float hmResMid = hmResolved( hmHeatherUv );
  vec2 hmDrift = vec2( texture2D( uHmTwill, hmClothUv * 0.31 ).a, texture2D( uHmTwill, hmClothUv * 0.37 ).a ) - 0.5;
  vec4 hmYarn = texture2D( uHmTwill, hmClothUv + 0.009 * hmDrift );
  vec4 hmHeather = texture2D( uHmTwill, hmHeatherUv );
  float hmDye = texture2D( uHmTwill, hmHeatherUv * 0.45 ).a - 0.5;
  mat3 hmTbn = hmFrame( normal, hmClothUv );

  // Full effect on woven shirt & trousers; gentler on very dark/glossy shoe soles
  float hmLuma = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  float hmFabric = smoothstep( 0.18, 0.42, roughnessFactor ) * smoothstep( 0.004, 0.025, hmLuma );
  hmClothWeight = hmFabric * uHmOn;
  hmClothSheen = hmClothWeight * ( 0.92 + 0.28 * ( hmYarn.b - 0.5 ) );

  if ( hmClothWeight > 0.001 ) {
    float hmPick = hmYarn.b - 0.5;
    float hmMidPick = hmHeather.b - 0.5;
    float hmNap = hmHeather.a - 0.5;
    // Readable cotton heather & twill weave modulation across viewing distances
    float hmMod = ( 0.20 * hmPick * hmResFine + 0.16 * hmMidPick * hmResMid + 0.18 * hmNap + 0.16 * hmDye ) * hmClothWeight;
    diffuseColor.rgb *= clamp( 0.94 + hmMod, 0.74, 1.24 );
    // Two-scale woven cloth normal relief
    vec2 hmSlope = ( ( hmYarn.rg - 0.5 ) * 0.90 * hmResFine + ( hmHeather.rg - 0.5 ) * 0.55 * hmResMid ) * hmClothWeight;
    normal = hmUnit( normal + hmTbn[ 0 ] * hmSlope.x + hmTbn[ 1 ] * hmSlope.y );
    // Rich matte cotton roughness (eliminates smooth plastic look)
    float hmRough = clamp( max( roughnessFactor, 0.86 ) + 0.08 * hmNap, 0.80, 0.98 );
    roughnessFactor = mix( roughnessFactor, hmRough, hmClothWeight );
  }
}
`;

const CLOTH_INDIRECT_SHEEN = `
if ( uHmOn > 0.5 && hmClothWeight > 0.001 ) {
  // Soft grazing velvet fiber rim in canopy shade so cloth silhouettes glow softly
  float hmGraz = pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 2.4 );
  vec3 hmSkySheen = mix( diffuseColor.rgb * 1.4 + vec3( 0.08 ), vec3( 0.92, 0.96, 1.0 ), 0.45 );
  reflectedLight.indirectSpecular += reflectedLight.indirectDiffuse * hmSkySheen * ( 0.42 * hmGraz * hmClothWeight );
}
`;

// ---- 3. Anisotropic Hair Hook (Humanoit dual-lobe shifted Kajiya-Kay specular + backlit halo) ----

const HAIR_PARS = `
uniform float uHmOn;
varying vec2 vHmUv;
vec3 hmHairTangent = vec3( 0.0, 1.0, 0.0 );
float hmHairStrand = 0.5;
${HM_TANGENT_GLSL}
float hmHairHash( float x ) {
  return fract( sin( x * 127.1 + 311.7 ) * 43758.5453 );
}
void RE_Direct_HmHair(
  const in IncidentLight directLight,
  const in vec3 geometryPosition,
  const in vec3 geometryNormal,
  const in vec3 geometryViewDir,
  const in vec3 geometryClearcoatNormal,
  const in PhysicalMaterial material,
  inout ReflectedLight reflectedLight
) {
  if ( uHmOn < 0.5 ) {
    RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    return;
  }
  vec3 L = directLight.direction;
  vec3 N = geometryNormal;
  vec3 V = geometryViewDir;
  vec3 T = hmHairTangent;

  // Cylindrical wrapped diffuse mixed with card facing (Humanoit hair-studio/render.js)
  float facing = clamp( dot( N, L ) * 0.55 + 0.54, 0.14, 1.0 );
  float tl = dot( T, L );
  float cylDiff = sqrt( max( 0.0, 1.0 - tl * tl ) );
  float nl = max( 0.0, dot( N, L ) );
  float diffTerm = mix( nl, cylDiff * facing, 0.68 );
  vec3 hairAlbedo = max( material.diffuseColor, vec3( 0.045, 0.032, 0.024 ) );
  reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( hairAlbedo ) * diffTerm;

  // Silky dual-lobe shifted hair cuticle specular (primary clean band + warm secondary band)
  vec3 H = hmUnit( L + V );
  float jitter = ( hmHairStrand - 0.5 ) * 0.16;
  float th = dot( T, H );
  float h1 = th - 0.08 + jitter;
  float h2 = th + 0.20 + jitter * 0.6;
  float primaryLobe = exp( -pow( abs( h1 ) * 6.5, 2.0 ) );
  float secondaryLobe = exp( -pow( abs( h2 ) * 3.8, 2.0 ) );
  vec3 warmTint = max( sqrt( hairAlbedo ), vec3( 0.24, 0.17, 0.12 ) );
  vec3 hairSpec = facing * ( primaryLobe * vec3( 0.62, 0.58, 0.54 ) + secondaryLobe * warmTint * 0.65 );

  // Warm backlit hair halo when sun is behind the head
  float nv = abs( dot( N, V ) );
  float rim = pow( 1.0 - nv, 2.6 );
  float backlit = pow( saturate( -dot( L, V ) ), 1.8 );
  vec3 halo = ( warmTint * 0.65 + vec3( 0.24, 0.18, 0.12 ) ) * ( rim * ( 0.22 + 0.72 * backlit ) * cylDiff );

  reflectedLight.directSpecular += directLight.color * ( hairSpec * ( 0.68 + 0.64 * hmHairStrand ) + halo ) * 0.22; // the sun here is several times as bright as the studio this was made for: short curls would flicker white and black
}
#undef RE_Direct
#define RE_Direct RE_Direct_HmHair
`;

const HAIR_SURFACE = `
{
  mat3 hmTbn = hmFrame( normal, vHmUv );
  hmHairTangent = hmUnit( hmTbn[ 1 ] );
  // Strand-to-strand variation along card width so locks catch broken anisotropic highlights
  float hmS = vHmUv.x * 95.0;
  float hmI = floor( hmS );
  float hmF = fract( hmS );
  hmHairStrand = mix( hmHairHash( hmI ), hmHairHash( hmI + 1.0 ), hmF * hmF * ( 3.0 - 2.0 * hmF ) );
  if ( uHmOn > 0.5 ) {
    // Lift crushed black locks subtly with warm strand variation so hair shows volume
    diffuseColor.rgb = diffuseColor.rgb * ( 0.88 + 0.30 * hmHairStrand ) + vec3( 0.016, 0.011, 0.008 ) * hmHairStrand;
  }
}
`;

const HAIR_INDIRECT_SHEEN = `
if ( uHmOn > 0.5 ) {
  // Humanoit sky/studio anisotropic crown sheen so hair stays silky and volumetric even in shade
  vec3 hmSkyH = hmUnit( geometryViewDir + vec3( 0.28, 0.62, 0.25 ) );
  float hmCrownBand = exp( -pow( abs( dot( hmHairTangent, hmSkyH ) ) * 4.5, 2.0 ) );
  float hmRim = pow( 1.0 - abs( dot( normal, geometryViewDir ) ), 2.3 );
  vec3 hmTint = max( sqrt( diffuseColor.rgb ), vec3( 0.24, 0.18, 0.14 ) );
  vec3 hmAmbient = max( reflectedLight.indirectDiffuse, vec3( 0.12, 0.11, 0.10 ) );
  reflectedLight.indirectSpecular += 0.4 * hmAmbient * (
    vec3( 0.55, 0.52, 0.50 ) * hmCrownBand * ( 0.55 + 0.70 * hmHairStrand ) +
    hmTint * ( 0.42 * hmRim + 0.14 * hmHairStrand )
  );
}
`;

// ---- Material hook entry point called by js/anim/sink.js ----

const HOOK_MAP = {
  athleteSkin: {
    id: 'ns-humanoit-skin-v1',
    apply(mat, res) {
      addShaderHook(
        mat,
        'ns-humanoit-skin-v1',
        (sh) => {
          sh.uniforms.uHmOn = uHmOn;
          sh.uniforms.uHmDiffusion = { value: res.diffusion };
          sh.uniforms.uHmSkinMicro = { value: res.skinMicro };
          injectAfter(sh, 'vertex', 'common', 'varying vec2 vHmUv;');
          injectAfter(sh, 'vertex', 'uv_vertex', 'vHmUv = uv;');
          injectAfter(sh, 'fragment', 'lights_physical_pars_fragment', SKIN_PARS);
          injectAfter(sh, 'fragment', 'normal_fragment_maps', SKIN_SURFACE);
          injectAfter(sh, 'fragment', 'lights_fragment_end', SKIN_INDIRECT_WARMTH);
        },
        { order: 5 },
      );
    },
  },
  athleteClothes: {
    id: 'ns-humanoit-clothes-v1',
    apply(mat, res) {
      addShaderHook(
        mat,
        'ns-humanoit-clothes-v1',
        (sh) => {
          sh.uniforms.uHmOn = uHmOn;
          sh.uniforms.uHmTwill = { value: res.twill };
          injectAfter(sh, 'vertex', 'common', 'varying vec2 vHmUv;');
          injectAfter(sh, 'vertex', 'uv_vertex', 'vHmUv = uv;');
          injectAfter(sh, 'fragment', 'lights_physical_pars_fragment', CLOTH_PARS);
          injectAfter(sh, 'fragment', 'normal_fragment_maps', CLOTH_SURFACE);
          injectAfter(sh, 'fragment', 'lights_fragment_end', CLOTH_INDIRECT_SHEEN);
        },
        { order: 5 },
      );
    },
  },
  athleteHair: {
    id: 'ns-humanoit-hair-v1',
    apply(mat) {
      addShaderHook(
        mat,
        'ns-humanoit-hair-v1',
        (sh) => {
          sh.uniforms.uHmOn = uHmOn;
          injectAfter(sh, 'vertex', 'common', 'varying vec2 vHmUv;');
          injectAfter(sh, 'vertex', 'uv_vertex', 'vHmUv = uv;');
          injectAfter(sh, 'fragment', 'lights_physical_pars_fragment', HAIR_PARS);
          injectAfter(sh, 'fragment', 'normal_fragment_maps', HAIR_SURFACE);
          injectAfter(sh, 'fragment', 'lights_fragment_end', HAIR_INDIRECT_SHEEN);
        },
        { order: 5 },
      );
    },
  },
};

export function dressRunnerMaterial(mat, role) {
  const hook = HOOK_MAP[role];
  if (!hook) return mat;
  hook.apply(mat, getShared());
  return mat;
}
