// What every role looks like in the default look (js/render/materials.js has the roles). ?classic=1 never loads this file.
//
// TWO ROLES FOR EVERYTHING THAT GROWS: mat('bark') and mat('leaf'). Any mesh can use them (Mesh, InstancedMesh, BatchedMesh):
//
// 'bark'  trunk, limb and twig tubes.   uv.x = turns around the tube x whole repeats (so that it closes; about one repeat
//         per 0.9 m of girth), uv.y = metres along it / 1.6.   color (REQUIRED, vec3) = a tint to multiply in, 1 1 1 = none
//         (use it for dark forks and a green foot).   bark (optional, vec4):
//            x  which bark: 0 oak, 1 tulip poplar, 2 beech; + the tube's radius in metres (up to 0.4) if it should never get thinner than a pixel
//            y  0 = old bark .. 1 = smooth twig
//            z  how far it bends in the wind, metres            w  1 = nothing, 2 = limb measured by the LiDAR, 3 = guessed limb (colours in Design mode)
// 'leaf'  leaf cards.   uv = a picture in assets/forest/leaves.webp (js/world/forest/spray.js tileUv), v runs up.
//         normal = the way the CROWN faces there, not the card (both sides are lit with it).   leaf (optional, vec4, bytes are enough):
//            x  bends in the wind, in halves of a metre    y  0..1 another shade of green per card    z  0..1 how deep inside the crown (less sky)
//            w  0..1 how much sun gets there through the rest of its own crown
//         Instances may carry instanceColor: it multiplies. Shadows: give the mesh customDepthMaterial = leafDepth().
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { Q } from '../ui/flags.js';
import { AIR } from './air.js';
import { patchShader, addShaderHook, injectAfter } from './hooks.js';
import { defineMaterial, newMat, recipeOf, restyle, roles } from './materials.js';
import { arrayTexture } from './textures.js';
import { growModels, growSprays } from '../world/forest/grow.js';
import { BARE, SLENDER, SOFT, STREW, U } from '../world/forest/shader.js';
import { SHEET, TILE, tileUv } from '../world/forest/spray.js';

export const PICTURES = {};
export const FLOOR = { a: { value: null }, n: { value: null } }; // the ground's layers (js/world/ground-look.js fills them in), as uniforms
// Design mode shows which limbs the LiDAR measured (amber) and which are guessed (grey-blue): 0 = off
export const limbColours = { value: 0 };

// v runs up in these
const leafPicture = (path, anisotropy) =>
  new THREE.ImageBitmapLoader()
    .setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' })
    .loadAsync(new URL('../../' + path, import.meta.url).href)
    .then((im) => {
      const t = new THREE.Texture(im);
      t.name = path;
      t.flipY = false;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = anisotropy;
      t.needsUpdate = true;
      t.userData.shared = true;
      return t;
    });
export async function loadLookPictures() {
  const next = new URLSearchParams(location.hash.slice(1)).get('site') || Q.get('site'); // as js/world/site.js reads it
  import('../world/site-look.js')
    .then((m) => {
      m.groundPictures();
      if (!Q.has('design')) m.lookAhead(next);
    })
    .catch(() => {}); // the ground is on its way as well
  growSprays();
  growModels(); // the forest's trees start to grow now, beside the page
  const [barkA, barkN, leaves, leafOne, leafInfo] = await Promise.all([
    arrayTexture('assets/bark/bark-a.webp', { srgb: true }),
    arrayTexture('assets/bark/bark-n.webp'),
    leafPicture('assets/forest/leaves.webp', 4),
    leafPicture('assets/forest/leaf-one.webp', 4),
    fetch(new URL('../../assets/forest/leaves.json', import.meta.url)).then((r) => r.json()),
  ]);
  for (const t of [barkA, barkN, leaves, leafOne]) ctx.renderer?.initTexture(t); // onto the graphics card while the page waits for other files anyway, not in the middle of the first picture
  return Object.assign(PICTURES, { barkA, barkN, leaves, leafOne, leafInfo });
}

export const uniforms = (shader, o) => {
  for (const k in o) shader.uniforms[k] = o[k];
};
// the wind, the same for wood and leaves: a slow lean that travels over the land, and a quicker swing
export const WIND_GLSL = `
vec3 nsWindAt( vec3 p, float bend ) {
  float t = uNsTime, g = sin( t * 0.7 + p.x * 0.05 + p.z * 0.04 ) * 0.5 + 0.5; g = 0.35 + 0.65 * g * g;
  float s = sin( t * 1.9 + p.x * 0.23 + p.z * 0.31 + p.y * 0.12 ) + 0.4 * sin( t * 4.3 + p.x * 0.9 - p.z * 0.7 );
  return vec3( uNsWind.x, 0.0, uNsWind.z ) * bend * g * ( 0.6 + 0.5 * s );
}`;
// the place in the world a vertex stands at before any wind, for the kinds of mesh there are
export const WORLD_AT = `
vec4 nsAt = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  nsAt = batchingMatrix * nsAt;
#endif
#ifdef USE_INSTANCING
  nsAt = instanceMatrix * nsAt;
#endif
nsAt = modelMatrix * nsAt;`;
// moves `transformed` by a world vector `nsPush`
export const PUSH = `
#ifdef USE_BATCHING
  nsPush = nsPush * mat3( batchingMatrix ) / max( dot( batchingMatrix[ 0 ].xyz, batchingMatrix[ 0 ].xyz ), 1e-6 );
#endif
#ifdef USE_INSTANCING
  nsPush = nsPush * mat3( instanceMatrix ) / max( dot( instanceMatrix[ 0 ].xyz, instanceMatrix[ 0 ].xyz ), 1e-6 );
#endif
transformed += nsPush;`;

// ---------------------------------------------------------------- bark
function finishBark(m) {
  m.defines = { ...m.defines, USE_UV: '' };
  addShaderHook(m, 'ns-bark', (sh) => {
    uniforms(sh, {
      uBarkA: { value: PICTURES.barkA },
      uBarkN: { value: PICTURES.barkN },
      uLimbs: limbColours,
      uPixel: U.uPixel,
    });
    injectAfter(
      sh,
      'vertex',
      'common',
      `attribute vec4 bark; varying vec4 vBark; varying vec3 vBarkAlong; varying vec3 vBarkWorldN; varying vec3 vBarkWorldP; ${SLENDER} ${WIND_GLSL}`,
    );
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      `vBark = bark;
      { ${WORLD_AT} vBarkWorldP = nsAt.xyz; vec3 wn = objectNormal;
        #ifdef USE_BATCHING
          wn = mat3( batchingMatrix ) * wn;
        #endif
        #ifdef USE_INSTANCING
          wn = mat3( instanceMatrix ) * wn;
        #endif
        vBarkWorldN = normalize( mat3( modelMatrix ) * wn );
        if ( bark.z > 0.0 ) { vec3 nsPush = nsWindAt( nsAt.xyz, bark.z ); ${PUSH} } }
      { float r = fract( bark.x ); if ( r > 0.0005 && r < 0.2 ) { ${WORLD_AT} transformed += normalize( objectNormal ) * r * ( slender( r, distance( nsAt.xyz, cameraPosition ) ) - 1.0 ); } }`,
    );
    injectAfter(
      sh,
      'fragment',
      'common',
      'precision highp sampler2DArray; uniform sampler2DArray uBarkA, uBarkN; uniform float uLimbs; varying vec4 vBark; varying vec3 vBarkWorldN; varying vec3 vBarkWorldP;',
    );
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `
      float bLayer = floor( vBark.x + 0.5 ), bTwig = clamp( vBark.y, 0.0, 1.0 ); vec3 bN = texture( uBarkN, vec3( vUv, bLayer ) ).rgb;
      float bMoss = 0.0;
      { vec3 c = texture( uBarkA, vec3( vUv, bLayer ) ).rgb, c2 = texture( uBarkA, vec3( vUv * 0.31 + 0.37, bLayer ) ).rgb;
        c *= 0.72 + 0.5 * dot( c2, vec3( 0.333 ) ) / 0.22 * 0.5;                          // big patches, so that the repeat does not show
        c = mix( c, vec3( 0.150, 0.125, 0.098 ), bTwig );
        // Tree Lab-inspired mossy upper branch shoulders & damp north-facing bark crevices
        float mUp = smoothstep( 0.26, 0.78, normalize( vBarkWorldN ).y );
        float mCol = 0.5 + 0.32 * sin( vBarkWorldP.x * 1.9 + vBarkWorldP.z * 1.4 ) * cos( vBarkWorldP.y * 1.3 - vBarkWorldP.x * 0.8 ) + 0.18 * sin( vBarkWorldP.y * 4.7 + vBarkWorldP.z * 3.9 );
        bMoss = mUp * smoothstep( 0.32, 0.76, mCol + 0.28 * ( 1.0 - bN.b ) ) * ( 1.0 - 0.85 * bTwig ) * 0.68;
        vec3 mossCol = mix( vec3( 0.11, 0.20, 0.06 ), vec3( 0.23, 0.34, 0.10 ), clamp( mCol, 0.0, 1.0 ) );
        c = mix( c, mossCol, bMoss );
        diffuseColor.rgb *= c * ( 0.55 + 0.45 * smoothstep( 0.05, 0.5, bN.b + bTwig ) ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'roughnessmap_fragment',
      'roughnessFactor = mix( mix( 0.96, 0.82, bN.b ), 0.98, bMoss * 0.75 );',
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      `
      { vec3 p = - vViewPosition, dx = dFdx( p ), dy = dFdy( p ); vec2 ux = dFdx( vUv ), uy = dFdy( vUv );
        vec3 a = cross( dy, normal ), b = cross( normal, dx ), T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y; float k = max( dot( T, T ), dot( B, B ) );
        vec2 n = ( bN.rg * 2.0 - 1.0 ) * ( 1.0 - 0.85 * bTwig ) * 1.15; if ( k > 0.0 ) { k = inversesqrt( k ) * faceDirection; normal = normalize( normal + T * k * n.x - B * k * n.y ); } }`,
    );
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_end',
      `
      if ( uLimbs > 0.0 && vBark.w > 1.5 ) { vec3 c = vBark.w > 2.5 ? vec3( 0.30, 0.42, 0.58 ) : vec3( 0.95, 0.46, 0.08 ); float l = dot( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3( 0.333 ) );
        reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse, c * ( l * 3.0 + 0.12 ), uLimbs ); reflectedLight.indirectDiffuse *= 1.0 - uLimbs; }`,
    );
  });
}

// ---------------------------------------------------------------- leaves
const LEAF_PUSH = `if ( leaf.x > 0.0 ) { ${WORLD_AT} vec3 nsPush = nsWindAt( nsAt.xyz, leaf.x * 0.5 ); float f = uNsTime * 5.0 + dot( nsAt.xyz, vec3( 3.1, 2.3, 2.7 ) ); nsPush += vec3( sin( f ), sin( f * 1.3 + 1.0 ), cos( f * 1.1 ) ) * min( leaf.x * 0.5, 0.3 ) * 0.10; ${PUSH} }`;
export const THROUGH = `   // the sun through a leaf: seen from the shaded side it glows yellow-green
  { float back = saturate( - dot( geometryNormal, directionalLights[ 0 ].direction ) ) * 0.6 + 0.25 + 0.5 * pow( saturate( dot( - geometryViewDir, directionalLights[ 0 ].direction ) ), 4.0 );
    reflectedLight.directDiffuse += nsSunLight * back * NS_THROUGH * RECIPROCAL_PI * diffuseColor.rgb * vec3( 1.06, 1.12, 0.46 ); }`;
// The light on a leaf is the forest's (js/world/forest/shader.js), so that a tree one can build on looks like its neighbours:
// sun on the lit side and through the leaf on the other, sky on both sides, from six colours (air.js nsSkyOn).
export const SEE = { value: new THREE.Vector4(0, 0, 0, 0) }; // what the camera wants to see, and how wide the way to it is kept free of leaves (0 = not at all)
const LEAF_LIGHT = `
  const vec3 NS_LET = vec3( 0.62, 0.86, 0.20 );   // what is left of sunlight that came through a leaf
  void RE_Direct_NsLeaf( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    vec3 sun = directLight.color * vLeaf.w; float nl = dot( geometryNormal, directLight.direction );
    reflectedLight.directDiffuse += saturate( nl * 0.7 + 0.3 ) * 0.85 * sun * BRDF_Lambert( material.diffuseColor );
    float back = saturate( 0.3 - nl * 0.7 ), glow = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), 4.0 );
    reflectedLight.directDiffuse += ( back * 0.75 + glow * 0.7 ) * 1.5 * sun * NS_LET * BRDF_Lambert( material.diffuseColor );
    vec3 h = normalize( directLight.direction + geometryViewDir ); reflectedLight.directSpecular += saturate( abs( nl ) ) * sun * 0.02 * pow( saturate( dot( geometryNormal, h ) ), 18.0 );
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_NsLeaf`;
const LEAF_SKY = `
  #undef USE_ENVMAP
  #undef RE_IndirectSpecular
  { vec3 n = normalize( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz ); irradiance += PI * ( nsSkyOn( n ) + 0.6 * nsSkyOn( - n ) * NS_LET ); }`;
const before = (sh, chunk, code) => {
  const mark = `#include <${chunk}>`;
  if (!sh.fragmentShader.includes(mark)) throw new Error('leaf: no ' + mark);
  sh.fragmentShader = sh.fragmentShader.replace(mark, () => code + '\n' + mark);
};
// leaves that stand in the way of what the camera looks at, or right in front of it, are left out
const LEAF_SEE = `
  uniform vec4 uNsSee;
  float nsKeep( vec3 r, float close ) {   // r = from the camera to the leaf, in world axes
    float keep = close > 0.0 ? smoothstep( close * 0.72, close, length( r ) ) : smoothstep( 0.35, 0.8, length( r ) );
    if ( uNsSee.w > 0.0 ) { vec3 s = uNsSee.xyz - cameraPosition; float t = clamp( dot( r, s ) / max( dot( s, s ), 1e-3 ), 0.0, 1.0 ); keep *= smoothstep( 0.5, 1.4, distance( r, s * t ) / uNsSee.w + 3.0 * smoothstep( 0.72, 0.95, t ) ); }
    return keep;
  }`;
// Like the forest's leaves (js/world/forest/shader.js leafFirst) these are drawn twice: `first` writes only their outline
// into the depth buffer, mat('leaf') then lights what is left to see. A card is gone where its leaves are drawn one by one (uClose).
// In winter (uLeafOn = 0) the cards that sit at the end of a branch (tree-grow.js `bare`) show bare twigs instead: the pictures lie in a grid, so a place in one picture is
// easily turned into the same place in another.
const winter = () => {
  const [u, v, w, h] = tileUv('twig0'),
    rows = SHEET[1] / TILE.oak0[3];
  return `
  if ( uLeafOn < 0.5 ) { vec2 g = vec2( vMapUv.x * 4.0, ( 1.0 - vMapUv.y ) * ${rows.toFixed(5)} ); diffuseColor = g.y > 3.0 || mod( floor( vLeaf.y * 255.0 + 0.5 ), 2.0 ) < 0.5 ? vec4( 0.0 ) : texture2D( map, vec2( ${u.toFixed(6)}, ${v.toFixed(6)} ) + vec2( fract( g.x ), 1.0 - fract( g.y ) ) * vec2( ${w.toFixed(6)}, ${h.toFixed(6)} ) ); }`;
};
const CUT = `diffuseColor.a *= nsKeep( - vViewPosition * mat3( viewMatrix ), uClose * 0.93 );
  { vec3 fn = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) ); diffuseColor.a *= smoothstep( 0.03, 0.2, abs( dot( fn, normalize( vViewPosition ) ) ) ); }   // a card seen from its edge is not there`;
const keep = (k) =>
  `{ vec2 q = vMapUv * vec2( ${PICTURES.leafInfo.size.map((v) => v.toFixed(1)).join(', ')} ); vec2 a = dFdx( q ), b = dFdy( q ); float l = clamp( 0.5 * log2( max( dot( a, a ), dot( b, b ) ) ), 0.0, 7.99 ); float K[9] = float[9]( ${k.map((v) => v.toFixed(3)).join(', ')} ); int i = int( l ); diffuseColor.a *= mix( K[i], K[i + 1], fract( l ) ); }`;
const finishLeaf = (first) => (m) => {
  addShaderHook(m, first ? 'ns-leaf-first' : 'ns-leaf', (sh) => {
    uniforms(sh, { uNsSee: SEE, uClose: U.uClose, uLeafOn: U.uLeafOn });
    sh.vertexShader = 'invariant gl_Position;\n' + sh.vertexShader;
    injectAfter(sh, 'vertex', 'common', `attribute vec4 leaf; varying vec4 vLeaf; ${WIND_GLSL}`);
    injectAfter(sh, 'vertex', 'begin_vertex', `vLeaf = leaf; ${LEAF_PUSH}`);
    injectAfter(
      sh,
      'fragment',
      'common',
      'uniform float uClose, uLeafOn; varying vec4 vLeaf;' + (first ? LEAF_SEE : ''),
    );
    if (first) {
      // after the alpha test nothing more is worked out
      injectAfter(
        sh,
        'fragment',
        'map_fragment',
        winter() +
          `if ( uLeafOn < 0.5 ) diffuseColor.a *= ${SOFT.toFixed(1)}; else ${keep(PICTURES.leafInfo.tiles.oak0.mipAlpha)}` +
          CUT,
      );
      before(
        sh,
        'alphatest_fragment',
        `if ( uLeafOn < 0.5 ) { if ( diffuseColor.a < 0.02 ) discard; diffuseColor.a += ${STREW}; if ( diffuseColor.a < 0.02 ) discard; gl_FragColor = vec4( min( diffuseColor.a, 1.0 ) ); return; }
        if ( true ) { float w = 0.25 * fwidth( diffuseColor.a ), a = smoothstep( 0.5 - w, 0.5 + w, diffuseColor.a ); if ( a < 0.02 ) discard; gl_FragColor = vec4( a ); return; }`,
      ); // bare twigs are cut by how much of a pixel they cover (shader.js SOFT)
      return;
    }
    injectAfter(
      sh,
      'fragment',
      'lights_physical_pars_fragment',
      patchShader(
        LEAF_LIGHT,
        ['* 1.5 * sun', '* 1.5 * uLeafOn * sun'],
        ['directLight.color * vLeaf.w', `directLight.color * mix( ${BARE}.y, vLeaf.w, uLeafOn )`],
      ),
    ); // no light comes through a twig
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      winter() +
        `float lOpen = mix( ${BARE}.x, 1.0 - clamp( vLeaf.z, 0.0, 1.0 ), uLeafOn );
      diffuseColor.rgb *= 1.3 * mix( vec3( 0.80, 0.86, 0.90 ), vec3( 1.18, 1.10, 1.0 ), vLeaf.y ) * mix( 0.68, 1.0, lOpen ); if ( ! gl_FrontFacing ) diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.333 ) ) ), 0.18 ) * 1.15;`,
    );
    injectAfter(sh, 'fragment', 'normal_fragment_begin', 'normal = normalize( vNormal ); nonPerturbedNormal = normal;');
    before(sh, 'lights_fragment_maps', LEAF_SKY);
    injectAfter(sh, 'fragment', 'aomap_fragment', 'reflectedLight.indirectDiffuse *= mix( 0.42, 1.0, lOpen );');
  });
};
let depth = null;
export function leafDepth() {
  if (depth) return depth;
  depth = newMat('treeShadow', { map: PICTURES.leaves, alphaTest: 0.42, side: THREE.DoubleSide });
  return addShaderHook(depth, 'ns-leaf-depth', (sh) => {
    uniforms(sh, { uNsTime: AIR.uNsTime, uNsWind: AIR.uNsWind });
    injectAfter(sh, 'vertex', 'common', `attribute vec4 leaf; ${WIND_GLSL}`);
    injectAfter(sh, 'vertex', 'begin_vertex', LEAF_PUSH);
  });
}

// ---------------------------------------------------------------- wood, stone and cloth without pictures of their own
const NOISE = `
float nsH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float nsV( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( nsH( i ), nsH( i + vec3( 1, 0, 0 ) ), f.x ), mix( nsH( i + vec3( 0, 1, 0 ) ), nsH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( nsH( i + vec3( 0, 0, 1 ) ), nsH( i + vec3( 1, 0, 1 ) ), f.x ), mix( nsH( i + vec3( 0, 1, 1 ) ), nsH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`;
// small uneven colour from the place in the world; `stretch` = how fine it is
const speckle = (stretch, amount) => (m) =>
  addShaderHook(m, `ns-speckle-${stretch}-${amount}`, (sh) => {
    injectAfter(sh, 'fragment', 'lights_pars_begin', NOISE);
    injectAfter(
      sh,
      'fragment',
      'color_fragment',
      `{ vec3 w = cameraPosition - vViewPosition * mat3( viewMatrix ); float n = nsV( w * ${stretch.toFixed(1)} ) * 0.6 + nsV( w * ${(stretch * 4.3).toFixed(1)} ) * 0.4; diffuseColor.rgb *= 1.0 + ${amount.toFixed(2)} * ( n - 0.5 ) * 2.0; }`,
    );
  });

// stone: the ground's rock, laid on from three sides; moss on what faces up, as much as `moss` says
const stony = (moss) => (m) =>
  addShaderHook(m, `ns-stony-${moss}`, (sh) => {
    uniforms(sh, { uFloorA: FLOOR.a, uFloorN: FLOOR.n });
    injectAfter(sh, 'vertex', 'common', 'varying vec3 vRound;');
    injectAfter(sh, 'vertex', 'defaultnormal_vertex', 'vRound = transformedNormal;'); // round, though the role says flatShading
    injectAfter(
      sh,
      'fragment',
      'common',
      'precision highp sampler2DArray; uniform sampler2DArray uFloorA, uFloorN; varying vec3 vRound; vec3 sBump; float sMoss;',
    );
    injectAfter(
      sh,
      'fragment',
      'color_fragment',
      `{ vec3 w = cameraPosition - vViewPosition * mat3( viewMatrix ), N = normalize( vRound * mat3( viewMatrix ) ), k = pow( abs( N ), vec3( 4.0 ) ); k /= k.x + k.y + k.z; w *= 0.7;
    vec3 c = texture( uFloorA, vec3( w.zy, 4.0 ) ).rgb * k.x + texture( uFloorA, vec3( w.xz, 4.0 ) ).rgb * k.y + texture( uFloorA, vec3( w.xy, 4.0 ) ).rgb * k.z;
    vec3 a = texture( uFloorN, vec3( w.zy, 4.0 ) ).rgb * 2.0 - 1.0, b = texture( uFloorN, vec3( w.xz, 4.0 ) ).rgb * 2.0 - 1.0, d = texture( uFloorN, vec3( w.xy, 4.0 ) ).rgb * 2.0 - 1.0;
    sBump = vec3( 0.0, - a.y, a.x ) * k.x + vec3( b.x, 0.0, - b.y ) * k.y + vec3( d.x, - d.y, 0.0 ) * k.z; vec3 g = texture( uFloorA, vec3( w.xz * 1.3, 2.0 ) ).rgb;
    sMoss = smoothstep( 0.55, 0.85, N.y * ${moss.toFixed(2)} + ( g.g - 0.12 ) * 1.4 + 0.1 * a.z ); diffuseColor.rgb = mix( c * 1.5 * diffuseColor.rgb / 0.2, g * 1.25, sMoss ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      'normal = normalize( normalize( vRound ) + ( viewMatrix * vec4( sBump, 0.0 ) ).xyz * mix( 0.9, 0.35, sMoss ) );',
    );
  });
// a log or a stump (a cylinder along its own Y): bark round it
const barky = (m) =>
  addShaderHook(m, 'ns-barky', (sh) => {
    uniforms(sh, { uBarkA: { value: PICTURES.barkA }, uBarkN: { value: PICTURES.barkN } });
    injectAfter(sh, 'vertex', 'common', 'varying vec3 vObj;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'vObj = position;');
    injectAfter(
      sh,
      'fragment',
      'common',
      'precision highp sampler2DArray; uniform sampler2DArray uBarkA, uBarkN; varying vec3 vObj; vec3 oN;',
    );
    injectAfter(
      sh,
      'fragment',
      'color_fragment',
      `{ float r = max( length( vObj.xz ), 0.02 ), n = max( 1.0, floor( r * 6.2832 / 0.5 + 0.5 ) ), a = atan( vObj.z, vObj.x ) / 6.2832 * n, b = atan( - vObj.z, - vObj.x ) / 6.2832 * n + 0.5 * n; vec2 q = fwidth( a ) < fwidth( b ) ? vec2( a, vObj.y / 0.85 ) : vec2( b, vObj.y / 0.85 );
    vec3 c = texture( uBarkA, vec3( q, 0.0 ) ).rgb; oN = texture( uBarkN, vec3( q, 0.0 ) ).rgb; diffuseColor.rgb *= c / 0.28 * ( 0.5 + 0.5 * smoothstep( 0.05, 0.5, oN.b ) ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      '{ vec3 up = normalize( dFdx( vObj.y ) * cross( dFdy( - vViewPosition ), normal ) + dFdy( vObj.y ) * cross( normal, dFdx( - vViewPosition ) ) + vec3( 1e-6 ) ), side = cross( up, normal ); normal = normalize( normal + side * ( oN.x * 2.0 - 1.0 ) - up * ( oN.y * 2.0 - 1.0 ) ); }',
    );
  });

const std = (params, roughness = 0.9) => ({ type: 'standard', roughness, metalness: 0, ...params });
export function restyleAll() {
  // handles and read-outs keep the colour they were drawn in: no haze, no tone curve. So does the LiDAR cloud.
  for (const role of roles()) {
    const r = recipeOf(role);
    if (r.kind === 'overlay' || r.kind === 'data') restyle(role, { ...r, fog: false, toneMapped: false });
  }
  restyle('bark', std({ vertexColors: true }, 0.95), finishBark);
  restyle(
    'leaf',
    std(
      { map: PICTURES.leaves, side: THREE.DoubleSide, depthFunc: THREE.EqualDepth, depthWrite: false, shadow: 'both' },
      0.72,
    ),
    finishLeaf(false),
  );
  defineMaterial(
    'leafFirst',
    std(
      {
        map: PICTURES.leaves,
        side: THREE.DoubleSide,
        alphaTest: 0.5,
        alphaToCoverage: true,
        colorWrite: false,
        shadow: 'none',
      },
      0.72,
    ),
  );
  restyle('leafFirst', recipeOf('leafFirst'), finishLeaf(true));
  // placed structures: weathered larch, dark oak, canvas
  restyle('wood', std({ color: 0xa8814f }, 0.82), speckle(7, 0.16));
  restyle('woodDark', std({ color: 0x5d4028 }, 0.88), speckle(7, 0.18));
  restyle('wall', std({ color: 0x8a6440 }, 0.86), speckle(5, 0.18));
  restyle('roof', std({ color: 0x3f352c, side: THREE.DoubleSide }, 0.9), speckle(5, 0.2));
  restyle('fabric', std({ color: 0xb9442d, side: THREE.DoubleSide }, 0.92));
  restyle('ledge', std({ color: 0x2f4d7c, side: THREE.DoubleSide }, 0.85));
  restyle('sling', std({ color: 0x2f7d78 }, 0.85));
  restyle('steel', std({ color: 0x9aa3ab, metalness: 0.6 }, 0.42));
  restyle('skin', std({ color: 0xd9a981 }, 0.7));
  restyle('log', std({ color: 0x6f5a45 }, 0.95), barky);
  restyle('logDark', std({ color: 0x4d3b2c }, 0.95), barky);
  restyle('endGrain', std({ color: 0xa98457 }, 0.85), speckle(12, 0.16));
  restyle('rock', std({ color: 0x77756c, flatShading: true }, 0.92), stony(0.45));
  restyle('moss', std({ color: 0x77756c, flatShading: true }, 1), stony(1.1));
  restyle('bush', std({ color: 0x54782f }, 0.9), speckle(16, 0.4));
  restyle('gatePost', std({ color: 0xcfcfca }, 0.7));
}
