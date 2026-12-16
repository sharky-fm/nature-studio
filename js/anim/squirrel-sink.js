// The picture of the squirrel: the skinned body of assets/character/squirrel*.glb on the pose of js/anim/squirrel-body.js, with his fur.
// The fur is the same skin drawn again a little farther out, up to sixteen times (shells): in each layer only those hairs are left that are longer than the layer is high.
// One draw call; farther away fewer layers, on a phone six at most. The long hair of the tail and the whiskers are narrow strips with hairs on them, one draw call too; the sun comes through.
// How long the hair is and which way it lies comes with the corners of the mesh (_hair, made by tools/anim/squirrel/coat.py; tools/anim/squirrel/look.py draws the same in numpy).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { defineMaterial, newMat } from '../render/materials.js';
import { addShaderHook, injectAfter } from '../render/hooks.js';
import { setShadows } from '../render/shadows.js';
import { sunDir } from '../render/look.js';
import { AIR } from '../render/air.js';
import { qlerp } from './quat.js';

// the alpha chooses the samples of a pixel (soft ends of hair); it must not stay in the picture, or the page shines through
const keepAlpha = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};
defineMaterial('squirrelSkin', { type: 'standard' });
defineMaterial('squirrelHair', { type: 'standard', alphaToCoverage: true, ...keepAlpha, shadow: 'receive' });
defineMaterial('squirrelTail', { type: 'standard', alphaToCoverage: true, side: THREE.DoubleSide, ...keepAlpha });
defineMaterial('squirrelEyes', { type: 'standard', roughness: 0.07, vertexColors: true, shadow: 'receive' });
defineMaterial('squirrelNut', { type: 'standard', roughness: 0.45, vertexColors: true });
defineMaterial('squirrelGhost', {
  type: 'standard',
  color: 0xb18cf0,
  transparent: true,
  opacity: 0.38,
  depthWrite: false,
  roughness: 0.6,
  shadow: 'none',
}); // a replayed run
// layers: near; phone: at most; least: far away; full: metres up to which all layers are drawn; near: nearer than this (m) he fills the picture, and fewer layers do for the same cost; length: metres of hair for 1 in _hair; out, over: how high a hair stands and how far it lies over, for its height h: out[0] h - out[1] h², over[0] h + over[1] h²; tile: the hair map's repeats over the picture of the skin
export const COAT = {
  layers: 16,
  phone: 6,
  least: 4,
  full: 0.75,
  near: 0.56,
  length: 0.014,
  out: [0.62, 0.3],
  over: [0.22, 0.7],
  tile: 8,
};

// → { main, small }: the scenes of the two files; a phone, and everybody else's squirrel, takes the small one
export async function loadSquirrels(base, small = false) {
  const L = new GLTFLoader(),
    load = async (f) => (await L.loadAsync(new URL('character/' + f, base).href)).scene,
    low = await load('squirrel-lod1.glb');
  return { main: small ? low : await load('squirrel.glb'), small: low };
}

// Single hairs from above, drawn out along the way they lie: red = how high each one is, green = tufts, blue = its shade. The same one in tools/anim/squirrel/coat.py strand_map.
let hairs = null;
export function strandPicture(N = 256) {
  const R = new Float32Array(N * N),
    G = new Float32Array(N * N),
    B = new Float32Array(N * N).fill(0.5);
  let s = 7;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const dot = (T, x, y, h, r, long, shade) => {
    const k = Math.ceil(r),
      l = Math.ceil(r * long),
      p = Math.trunc(x),
      q = Math.trunc(y);
    for (let j = q - l; j <= q + l; j++)
      for (let i = p - k; i <= p + k; i++) {
        const d2 = ((i + 0.5 - x) ** 2 + ((j + 0.5 - y) / long) ** 2) / (r * r);
        if (d2 >= 1) continue;
        const v = h * Math.sqrt(1 - d2),
          at = ((j + N) % N) * N + ((i + N) % N);
        if (v > T[at]) {
          T[at] = v;
          if (shade !== undefined) B[at] = shade;
        }
      }
  };
  for (let n = 0; n < 2600; n++) {
    const x = next() * N,
      y = next() * N,
      h = 0.35 + 0.65 * next() ** 0.7;
    dot(R, x, y, h, 1.5 + 1.5 * next(), 4.2, (n * 0.618) % 1);
  }
  for (let n = 0; n < 150; n++) {
    const x = next() * N,
      y = next() * N,
      h = 0.55 + 0.45 * next();
    dot(G, x, y, h, 9 + 8 * next(), 1.9);
  }
  const d = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    d[i * 4] = R[i] * 255;
    d[i * 4 + 1] = G[i] * 255;
    d[i * 4 + 2] = B[i] * 255;
    d[i * 4 + 3] = 255;
  }
  return d;
}
function hairMap() {
  if (hairs) return hairs;
  hairs = new THREE.DataTexture(strandPicture(), 256, 256);
  hairs.wrapS = hairs.wrapT = THREE.RepeatWrapping;
  hairs.magFilter = THREE.LinearFilter;
  hairs.minFilter = THREE.LinearMipmapLinearFilter;
  hairs.generateMipmaps = true;
  hairs.anisotropy = 4;
  hairs.needsUpdate = true;
  return hairs;
}

const F = (x) => x.toFixed(3),
  [O0, O1] = COAT.out,
  [V0, V1] = COAT.over,
  NOISE = (w) => `fract( 52.9829189 * fract( dot( gl_FragCoord.xy + ${w}, vec2( 0.06711056, 0.00583715 ) ) ) )`;
const HEAD =
  'attribute vec4 _hair; uniform float uLayers, uLong; uniform vec3 uPull, uSun; varying vec3 vHair; varying vec3 vComb;';
// where a layer lies: out along the skin, over along the hair, and back with the wind of his own speed
const OUT = `
  float gh = uLayers > 0.5 ? ( uLayers - float( gl_InstanceID ) ) / uLayers : 0.0; vHair = vec3( gh, _hair.w, 0.0 );
  transformed += ( normal * ( ${F(O0)} * gh - ${F(O1)} * gh * gh ) + _hair.xyz * ( ${F(V0)} * gh + ${F(V1)} * gh * gh ) ) * _hair.w * uLong;`;
const BLOWN = `transformed += uPull * ( _hair.w * gh * gh * uLong ); vComb = normalize( ( modelViewMatrix * vec4( ( skinMatrix * vec4( _hair.xyz, 0.0 ) ).xyz, 0.0 ) ).xyz + vec3( 1e-5 ) ) * min( 1.0, _hair.w * 6.0 );`;
// which hairs reach this layer. From afar a pixel sees many at once: then whole locks stand up, with gaps between them (the alpha of the colour picture)
const STRANDS = `
  float gLock, gNear; { vec2 uv = vMapUv * ${COAT.tile.toFixed(1)}, dx = dFdx( uv ), dy = dFdy( uv ); gLock = sampledDiffuseColor.a; float lod = log2( max( 1e-4, max( length( dx ), length( dy ) ) ) * 256.0 );
    // a hair is never much thinner than a pixel: farther away the same map lies on him larger, so that one goes on seeing hair and not the mean of it
    float go = clamp( lod - 1.7, 0.0, 1.6 ), k0 = floor( go ), s0 = exp2( - k0 ), s1 = s0 * 0.5; vec4 t = mix( textureGrad( uHairs, uv * s0, dx * s0 * 0.45, dy * s0 * 0.45 ), textureGrad( uHairs, uv * s1 + 0.37, dx * s1 * 0.45, dy * s1 * 0.45 ), smoothstep( 0.3, 0.7, go - k0 ) );
    float near = gNear = 1.0 - smoothstep( 0.2, 1.6, lod ), tall = mix( 0.52 + 0.48 * gLock, 0.78 + 0.22 * gLock, near ), high = t.r * mix( 0.80, 1.0, t.g * 1.15 ) * tall, one = clamp( ( high - vHair.x * 0.97 ) / max( fwidth( high ) * 0.45, 0.02 ) + 0.5, 0.0, 1.0 ), many = smoothstep( 0.0, 0.26, tall * 1.04 - vHair.x );
    float a = mix( one, many, smoothstep( 3.6, 5.2, lod ) ) * smoothstep( 0.0, 0.03, vHair.y ), q = ${NOISE('vHair.x * 57.0')};   // q: the samples of a pixel are not the same ones in every layer
    a = clamp( a + ( q - 0.5 ) * 0.3 * step( a, 0.97 ) * step( 0.03, a ), 0.0, 1.0 ); if ( a < 0.06 ) discard; diffuseColor.a = a;
    diffuseColor.rgb *= mix( 0.44 + 0.64 * vHair.x, 0.62 + 0.44 * vHair.x, near ) * mix( 0.76 + 0.30 * gLock, 0.90 + 0.14 * gLock, near ) * ( 1.0 + ( t.b - 0.5 ) * mix( 0.56, 0.30, go / 1.6 ) ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.50, 0.50, 0.49 ), mix( 0.34, 0.16, go / 1.6 ) * smoothstep( 0.70, 0.84, t.b ) * vHair.x * smoothstep( 0.10, 0.5, vHair.y ) ); }`; // every hair has its own shade, one in five a pale point: pepper and salt
const NEAR_LENS = `if ( vViewPosition.z < ( uMine > 0.5 ? 0.05 : 0.0 ) + 0.05 * ${NOISE('0.0')} ) discard;`,
  NEAR_TAIL = `if ( vViewPosition.z < 0.05 + 0.05 * ${NOISE('0.0')} ) discard;`; // what is right before the lens is not drawn; the tail often sweeps past it
const ROUND = `{ vec3 dx = dFdx( vViewPosition ), dy = dFdy( vViewPosition ); vec2 g = vec2( dFdx( gLock ), dFdy( gLock ) ) / max( 1e-5, max( length( dx ), length( dy ) ) ); normal = normalize( normal + vComb * 0.40 * vHair.x - vec3( clamp( g * 0.0011, -0.5, 0.5 ), 0.0 ) * ( 1.0 - 0.8 * gNear ) ); }`; // every lock has a light side and a dark side
// The sky light on him is that on the bark beside him (js/world/close-tree/glsl.js): six colours by the way the skin looks (NS_MATTE, js/render/air.js), and without the yellow-green that the forest's
// own shade has for what grows on its floor: up in the crown it would make a grey squirrel olive
const matte = (m) => {
  m.defines = { ...m.defines, NS_MATTE: '' };
  return m;
};
const SKY = `{ float s = uNsShade.y; vec3 was = uNsShadeRect.z > 0.0 ? mix( s * vec3( 0.98, 1.10, 0.66 ), vec3( 1.0 ), nsOpen ) : vec3( 1.0 );
  #ifdef SQ_CROWN
    float now = vLit.y;
  #else
    float now = uNsShadeRect.z > 0.0 ? mix( s, 1.0, nsOpen ) : 1.0;
  #endif
  irradiance *= now / was; iblIrradiance *= now / was; radiance *= now / was; }`;
// In a close tree sun and shade are the tree's own, the same as on its bark: its block of numbers for the crown, its flecks, its shadow map of the wood and the leaves round him (uniforms of
// js/world/close-tree/draw.js). Full sun would bleach him to cream: he gets two thirds of it, a little cooler. The app's shadow map is too coarse here: a squirrel flat on a trunk lies in the shadow of that trunk. Asked once for every corner, not for every pixel of sixteen layers (texture() and not textureLod() for the shadow map: Direct3D knows no other comparison in a vertex shader)
const CROWN = `
  #ifdef SQ_CROWN
  precision highp sampler3D; precision highp sampler2DShadow; uniform vec3 uShadeAt, uShadeSize; uniform sampler3D uShade, uNoise; uniform sampler2DShadow uNear; uniform mat4 uNearMatrix; uniform vec4 uNearBox; uniform float uOutside, uNow; varying vec2 vLit;
  vec2 crownAt( vec3 p ) { vec3 q = ( p - uShadeAt ) / uShadeSize; return q.y > 1.0 ? vec2( 1.0 ) : mix( vec2( 1.0 ), textureLod( uShade, q, 0.0 ).rg, step( 0.0, min( min( q.x, q.z ), min( 1.0 - q.x, 1.0 - q.z ) ) ) ); }
  float flecked( vec3 p, float s ) {
    if ( s < 0.01 || s > 0.98 ) return s; vec3 r = normalize( vec3( uToSun.z, 0.0, - uToSun.x ) ), u = cross( uToSun, r ); vec2 q = vec2( dot( p, r ), dot( p, u ) ); q += vec2( sin( uNow * 0.9 + q.y * 0.6 ), sin( uNow * 0.7 + q.x * 0.7 ) ) * 0.035;
    float n = textureLod( uNoise, vec3( q * 0.42, 0.37 ), 0.0 ).r * 0.55 + textureLod( uNoise, vec3( q * 1.15 + 0.3, 0.71 ), 0.0 ).r * 0.45; return smoothstep( - 0.10, 0.14, s * 0.94 - n + 0.02 );
  }
  float sunOn( vec3 p ) {
    vec4 c = uNearMatrix * vec4( p, 1.0 ); vec3 q = c.xyz / c.w; vec2 e = min( q.xy, 1.0 - q.xy ); float in_ = q.z < 1.0 ? smoothstep( 0.0, 0.08, min( e.x, e.y ) ) : 0.0, far = flecked( p, crownAt( p + uToSun * mix( 0.35, uNearBox.z, in_ ) ).r ); if ( in_ <= 0.0 || far <= 0.0 ) return far;
    float s = 0.0, w = uNearBox.y * 2.2; q.z -= uNearBox.w; s += texture( uNear, vec3( q.xy + vec2( - 0.94, - 0.40 ) * w, q.z ) ); s += texture( uNear, vec3( q.xy + vec2( 0.34, - 0.93 ) * w, q.z ) ); s += texture( uNear, vec3( q.xy + vec2( 0.94, 0.36 ) * w, q.z ) ); s += texture( uNear, vec3( q.xy + vec2( - 0.36, 0.92 ) * w, q.z ) );
    return far * mix( 1.0, s * 0.25, in_ );
  }
  #endif
`;
const CROWNED = `
  #ifdef SQ_CROWN
  { vec3 at = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz, n = normalize( mat3( modelMatrix ) * objectNormal ); vLit = vec2( sunOn( at + n * 0.004 + uToSun * 0.010 ), crownAt( at + n * 0.10 ).y * mix( 1.0, 0.55, uOutside ) ); }
  #endif
`;
// the light of the tree for a material of his (T: what openCloseTree gave, or null: then the light of the place)
const TREE = ['uShade', 'uShadeAt', 'uShadeSize', 'uNoise', 'uNear', 'uNearMatrix', 'uNearBox', 'uOutside'];
function inTree(m, T) {
  if (T) m.defines = { ...m.defines, SQ_CROWN: '' };
  return addShaderHook(
    m,
    'squirrel-light-1',
    (sh) => {
      sh.uniforms.uToSun = { value: sunDir };
      if (T) {
        for (const k of TREE) sh.uniforms[k] = T.uniforms[k];
        sh.uniforms.uNow = AIR.uNsTime;
        injectAfter(sh, 'vertex', 'common', 'uniform vec3 uToSun;' + CROWN);
        injectAfter(sh, 'vertex', 'skinning_vertex', CROWNED);
        injectAfter(sh, 'fragment', 'common', '#ifdef SQ_CROWN\nvarying vec2 vLit;\n#endif');
        injectAfter(
          sh,
          'fragment',
          'lights_pars_begin',
          '#ifdef SQ_CROWN\n#define nsSun( a, b ) ( vLit.x * vec3( 0.64, 0.69, 0.78 ) )\n#endif',
        );
      }
      injectAfter(sh, 'fragment', 'lights_fragment_maps', SKY);
    },
    { order: -1 },
  ); // what is added later stands nearer to the include: so this comes after what moves his hair
}
// light goes round a coat, and through the thin ends of it: an edge with the sun behind it glows; a sheen across the hair
const FUR_LIGHT = `
  void RE_Direct_Coat( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    float nl = dot( geometryNormal, directLight.direction ), edge = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 2.0 ) * vHair.x, behind = saturate( - dot( geometryViewDir, directLight.direction ) );
    vec3 h = normalize( directLight.direction + geometryViewDir ); float th = dot( normalize( vComb + vec3( 1e-5 ) ), h ), shine = pow( max( 0.0, 1.0 - th * th ), 30.0 ) * saturate( nl + 0.3 ) * vHair.x * vHair.x;
    reflectedLight.directDiffuse += ( saturate( ( nl + 0.3 ) / 1.3 ) + 0.7 * edge * ( 0.25 + 1.6 * behind * behind ) ) * directLight.color * BRDF_Lambert( material.diffuseColor ) + directLight.color * shine * 0.014;
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Coat`;
const SHEEN = `{ float rim = pow( 1.0 - saturate( abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ) ), 2.0 ) * vHair.x; reflectedLight.indirectDiffuse *= ( 1.20 + 0.5 * rim ) * vec3( 0.98, 1.0, 1.035 ); reflectedLight.indirectSpecular *= 0.4; }`;
// the strips: hair by hair out of their picture; s = how far out (0 the root, 1 the tip)
const STRIP = `{ float q = ${NOISE('vHair.y * 31.0')}, a = diffuseColor.a; a = clamp( a * 1.12 + ( q - 0.5 ) * 0.35 * step( a, 0.97 ), 0.0, 1.0 ); if ( a < 0.10 ) discard; diffuseColor.a = a; diffuseColor.rgb *= 0.72 + 0.45 * vHair.y; }`;
const STRIP_LIGHT = `
  void RE_Direct_Strip( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    float nl = dot( geometryNormal, directLight.direction ), behind = saturate( - dot( geometryViewDir, directLight.direction ) ); vec3 h = normalize( directLight.direction + geometryViewDir ); float th = dot( normalize( vComb + vec3( 1e-5 ) ), h ), shine = pow( max( 0.0, 1.0 - th * th ), 30.0 ) * vHair.y;
    reflectedLight.directDiffuse += ( saturate( ( nl + 0.5 ) / 1.5 ) + ( 0.35 + 1.9 * behind * behind * behind ) * ( 0.35 + 0.65 * vHair.y ) ) * directLight.color * BRDF_Lambert( material.diffuseColor ) + directLight.color * shine * 0.03;
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Strip`;
// a wet eye always shows a piece of the sky
const CATCH = `{ vec3 r = reflect( - normalize( vViewPosition ), normalize( vNormal ) ); float c = dot( r, normalize( vec3( -0.42, 0.78, 0.46 ) ) ); totalEmissiveRadiance += vec3( 0.80, 0.88, 0.95 ) * ( 0.75 * smoothstep( 0.962, 0.982, c ) + 0.03 * smoothstep( 0.3, 0.9, c ) ); }`;
// the hair does not stand in its own shadow: the light is asked for a little nearer to the sun
const LIT = (m) => `#ifdef USE_SHADOWMAP\n worldPosition.xyz += uSun * ${m};\n#endif\n`;
const VARY = 'varying vec3 vHair; varying vec3 vComb; uniform float uMine;';
function comb(m, U, what, T) {
  return addShaderHook(inTree(matte(m), T), 'squirrel-' + what + '-7', (sh) => {
    Object.assign(sh.uniforms, U, what === 'hair' ? { uHairs: { value: hairMap() } } : { uLayers: { value: 0 } });
    injectAfter(sh, 'vertex', 'common', HEAD);
    if (what !== 'skin') injectAfter(sh, 'vertex', 'worldpos_vertex', LIT(what === 'tail' ? '0.045' : '0.008'));
    if (what === 'tail') {
      injectAfter(sh, 'vertex', 'begin_vertex', 'vHair = vec3( 1.0, _hair.w, 0.0 );');
      injectAfter(
        sh,
        'vertex',
        'skinning_vertex',
        'transformed += uPull * ( _hair.w * _hair.w * 0.030 ); vComb = ( modelViewMatrix * vec4( ( skinMatrix * vec4( _hair.xyz, 0.0 ) ).xyz, 0.0 ) ).xyz;',
      );
      injectAfter(sh, 'fragment', 'common', VARY);
      injectAfter(sh, 'fragment', 'clipping_planes_fragment', NEAR_TAIL);
      injectAfter(sh, 'fragment', 'map_fragment', STRIP);
      injectAfter(sh, 'fragment', 'lights_physical_pars_fragment', STRIP_LIGHT);
      return;
    }
    injectAfter(sh, 'vertex', 'begin_vertex', OUT);
    injectAfter(sh, 'vertex', 'skinning_vertex', BLOWN);
    injectAfter(sh, 'fragment', 'common', VARY + (what === 'hair' ? ' uniform sampler2D uHairs;' : ''));
    injectAfter(sh, 'fragment', 'clipping_planes_fragment', NEAR_LENS);
    if (what === 'hair') {
      injectAfter(sh, 'fragment', 'map_fragment', STRANDS);
      injectAfter(sh, 'fragment', 'normal_fragment_maps', ROUND);
      injectAfter(sh, 'fragment', 'lights_physical_pars_fragment', FUR_LIGHT);
      injectAfter(sh, 'fragment', 'lights_fragment_end', SHEEN);
    } else
      injectAfter(
        sh,
        'fragment',
        'map_fragment',
        'diffuseColor.rgb *= mix( 1.0, 0.72, smoothstep( 0.04, 0.35, vHair.y ) );',
      ); // deep in the coat it is dark
  });
}

export class SquirrelSink {
  constructor(rig, scene, parent, { ghost = false, phone = false, tree = null } = {}) {
    this.rig = rig;
    this.group = parent;
    this.tree = tree;
    this.root = clone(scene);
    this.bones = rig.names.map(() => null);
    this.q = new Float64Array(4);
    this.mats = [];
    this.eyes = [];
    this.most = phone ? COAT.phone : COAT.layers;
    this.at = new THREE.Vector3();
    this.v = new THREE.Vector3();
    this.fresh = true;
    this.nut = null;
    this.U = {
      uLayers: { value: this.most },
      uLong: { value: COAT.length },
      uMine: { value: 0 },
      uSun: { value: sunDir },
      uPull: { value: new THREE.Vector3(0, -0.1, 0) },
    };
    const meshes = [];
    this.root.traverse((o) => {
      const i = rig.names.indexOf(o.name);
      if (o.isBone && i >= 0) this.bones[i] = o;
      if (o.isMesh) meshes.push(o);
    });
    if (this.bones.some((b) => !b))
      throw new Error('the squirrel has no bone ' + rig.names[this.bones.findIndex((b) => !b)]);
    const own = (role, from, keys) => {
      const m = newMat(role, Object.fromEntries(keys.filter((k) => from[k] != null).map((k) => [k, from[k]])));
      this.mats.push(m);
      return m;
    };
    for (const o of meshes) {
      o.frustumCulled = false;
      const from = o.material,
        name = from.name;
      if (name === 'eyes') {
        this.eyes.push(o);
        if (!ghost) from.envMapIntensity = 0.3;
        if (ghost) o.visible = false;
        else
          o.material = addShaderHook(
            inTree(own('squirrelEyes', from, ['envMapIntensity']), tree),
            'squirrel-eyes-2',
            (sh) => injectAfter(sh, 'fragment', 'emissivemap_fragment', CATCH),
          );
        continue;
      }
      if (ghost) {
        o.material = own('squirrelGhost', {}, []);
        continue;
      }
      if (name === 'tail') {
        o.material = comb(own('squirrelTail', from, ['map']), this.U, 'tail', tree);
        o.material.roughness = 0.7;
        o.material.color.setRGB(1.32, 1.36, 1.43);
        if (o.material.map) o.material.map.anisotropy = 4;
        o.renderOrder = 2;
        this.tail = o;
        continue;
      }
      o.material = comb(
        own('squirrelSkin', from, ['map', 'normalMap', 'normalScale', 'roughness', 'roughnessMap', 'metalness']),
        this.U,
        'skin',
        tree,
      );
      o.material.color.setRGB(0.96, 1.02, 1.1);
      if (o.material.map) o.material.map.anisotropy = 4;
      const g = o.geometry,
        shell = new THREE.InstancedBufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) shell.setAttribute(k, a);
      shell.setIndex(furred(g));
      shell.instanceCount = this.most;
      const hair = (this.hair = new THREE.SkinnedMesh(
        shell,
        comb(own('squirrelHair', from, ['map']), this.U, 'hair', tree),
      ));
      hair.material.roughness = 0.85;
      hair.material.color.setRGB(1.07, 1.13, 1.22);
      hair.bind(o.skeleton, o.bindMatrix);
      hair.name = 'fur';
      hair.frustumCulled = false;
      hair.renderOrder = 1;
      o.parent.add(hair);
      hair.onBeforeRender = (r, s, camera) => {
        const d = this.at.distanceTo(
            this.v2
              ? this.v2.setFromMatrixPosition(camera.matrixWorld)
              : (this.v2 = new THREE.Vector3()).setFromMatrixPosition(camera.matrixWorld),
          ),
          k = Math.min(COAT.full / Math.max(0.1, d), Math.max(0.42, d / COAT.near)),
          n = Math.round(
            THREE.MathUtils.clamp(
              this.most > COAT.phone ? this.most * k : (this.most * COAT.full) / Math.max(0.1, d),
              Math.min(COAT.least, this.most),
              this.most,
            ),
          );
        shell.instanceCount = n;
        this.U.uLayers.value = n;
      };
    }
    setShadows(this.root, ghost ? 'none' : null);
    parent.add(this.root);
    this.bones[0].position.set(0, 0, 0);
  }
  // the pose between two ticks: P0 (a = 0) to P1 (a = 1); dt: s between them, for the hair in the wind. The group stands at the hips, so the skinning sums stay small
  show(P0, P1, a = 1, dt = 1 / 60) {
    const q = this.q,
      g = this.root.position,
      B = this.bones;
    g.set(P0.p[0] + (P1.p[0] - P0.p[0]) * a, P0.p[1] + (P1.p[1] - P0.p[1]) * a, P0.p[2] + (P1.p[2] - P0.p[2]) * a);
    B[1].position.set(0, 0, 0);
    this.at.copy(g);
    for (let i = 1, k = 4; i < B.length; i++, k += 4) {
      if (a >= 1) B[i].quaternion.set(P1.r[k], P1.r[k + 1], P1.r[k + 2], P1.r[k + 3]);
      else {
        qlerp(q, 0, P0.r, k, P1.r, k, a);
        B[i].quaternion.set(q[0], q[1], q[2], q[3]);
      }
    }
    this.v.set(P1.p[0] - P0.p[0], P1.p[1] - P0.p[1], P1.p[2] - P0.p[2]).multiplyScalar(-0.1 / dt);
    const n = this.v.length();
    if (n > 0.5) this.v.multiplyScalar(0.5 / n);
    this.v.y -= 0.12;
    this.U.uPull.value.lerp(this.v, this.fresh ? 1 : 0.2);
    this.fresh = false;
  }
  // what he holds in his paws: B.acorn of js/anim/squirrel-body.js
  acorn(A) {
    if (!A || A.on < 0.35) {
      if (this.nut) this.nut.visible = false;
      return;
    }
    if (!this.nut) {
      const m = inTree(newMat('squirrelNut'), this.tree);
      this.mats.push(m);
      this.nut = new THREE.Mesh(acornShape(), m);
      this.nut.frustumCulled = false;
      setShadows(this.nut);
      this.group.add(this.nut);
    }
    this.nut.visible = true;
    this.nut.position.set(A.x, A.y, A.z);
    this.nut.quaternion.set(A.q[0], A.q[1], A.q[2], A.q[3]);
    this.nut.scale.setScalar(0.82 * Math.min(1, (A.on - 0.35) * 4));
  }
  showHead(on) {
    this.U.uMine.value = on ? 0 : 1;
    for (const o of this.eyes) o.visible = on;
    this.bones[this.rig.b.head].scale.setScalar(on ? 1 : 1e-4);
  }
  dispose() {
    this.group.remove(this.root);
    this.root.traverse((o) => o.skeleton?.dispose());
    for (const m of this.mats) m.dispose();
    this.hair?.geometry.dispose();
    if (this.nut) {
      this.group.remove(this.nut);
      this.nut.geometry.dispose();
    }
  }
}
// the triangles with hair on them, once per file
const furs = new WeakMap();
function furred(g) {
  if (furs.has(g)) return furs.get(g);
  const h = g.attributes._hair,
    I = g.index.array,
    o = [];
  for (let i = 0; i < I.length; i += 3)
    if (h.getW(I[i]) + h.getW(I[i + 1]) + h.getW(I[i + 2]) > 0.02) o.push(I[i], I[i + 1], I[i + 2]);
  const a = new THREE.BufferAttribute(new I.constructor(o), 1);
  furs.set(g, a);
  return a;
}
// a small oak's acorn: the nut, and its cup (the same in tools/anim/squirrel/film.py)
function acornShape(seg = 14) {
  const P = [
      [
        [0, 11.5],
        [3.5, 10],
        [6.2, 6],
        [7, 0.5],
        [6.2, -4],
        [4, -6.2],
      ],
      [
        [7.2, -1],
        [7.8, -3.5],
        [6.4, -6.8],
        [2.5, -8.4],
        [0, -8.6],
      ],
    ],
    col = [new THREE.Color(0.15, 0.096, 0.036), new THREE.Color(0.13, 0.105, 0.066)],
    v = [],
    n = [],
    c = [],
    f = [];
  P.forEach((prof, k) => {
    const o = v.length / 3;
    for (const [r, y] of prof)
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2,
          x = Math.cos(a),
          z = Math.sin(a);
        v.push(r * x * 1e-3, y * 1e-3, r * z * 1e-3);
        const l = Math.hypot(1, y / 12 + (k ? -0.2 : 0.3));
        n.push(x / l, (y / 12 + (k ? -0.2 : 0.3)) / l, z / l);
        c.push(col[k].r, col[k].g, col[k].b);
      }
    for (let i = 0; i < prof.length - 1; i++)
      for (let j = 0; j < seg; j++) {
        const p = o + i * seg + j,
          q = o + i * seg + ((j + 1) % seg);
        f.push(p, q, p + seg, q, q + seg, p + seg);
      }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(f);
  return g;
}
