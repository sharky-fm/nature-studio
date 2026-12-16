// What built things are made of in the default look. ?classic=1 never loads this file (js/new.js has prepareBuild, js/boot.js calls it).
//
//   mat('timber')   boards, beams, poles, end grain      mat('cord')   rope, webbing, netting, steel, braided cord
//   mat('cloth')    canvas and cotton, both sides, lets some sun through      mat('pane')   window glass
//
// One material per family, so that a whole treehouse is two or three draw calls: what a piece is made of is in its points.
//   uv      across and along the grain, see WOOD / CORD for which picture
//   color   a tint to multiply in, 1 1 1 = as the picture is
//   build   x  the picture (WOOD.* or CORD.*)          y  timber: 0 fresh .. 1 silver-grey old; cord: 0
//           z  how dark it is in its corner, 1 = free   w  cord: its radius in metres (0 = keep the shape as it is)
// A thin cord far away would be thinner than a pixel and flicker. The shader keeps it one pixel wide and lets the background
// through in proportion instead (alphaToCoverage), and keeps it as wide as a pixel of the shadow map there.
// The pictures are drawn by tools/props/pack_build.py. js/design/shapes.js makes the geometry.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from './hooks.js';
import { defineMaterial, mat, newMat, recipeOf, restyle } from './materials.js';
import { arrayTexture } from './textures.js';
import { onFrame, ORDER } from '../loop.js';
import { LOOK, S } from './look.js';

export const WOOD = { board: 0, beam: 1, pole: 2, end: 3 },
  CORD = { rope: 0, web: 1, canvas: 2, steel: 3, braid: 4 };
const MAPS = { woodA: { value: null }, woodN: { value: null }, cordA: { value: null }, cordN: { value: null } },
  uTexel = { value: 0.035 };

const VARY = 'attribute vec4 build; varying vec4 vBuild;';
// the picture's relief, laid on with the slopes of uv on the screen (no tangents needed)
const BUMP = (
  n,
  k,
) => `{ vec3 p = - vViewPosition, dx = dFdx( p ), dy = dFdy( p ); vec2 ux = dFdx( vUv ), uy = dFdy( vUv );
  vec3 a = cross( dy, normal ), b = cross( normal, dx ), T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y; float k = max( dot( T, T ), dot( B, B ) );
  vec2 n = ( ${n}.rg * 2.0 - 1.0 ) * ${k}; if ( k > 0.0 ) { k = inversesqrt( k ) * faceDirection; normal = normalize( normal + T * k * n.x + B * k * n.y ); } }`;
const BLOT = `float bH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float bV( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( bH( i ), bH( i + vec3( 1, 0, 0 ) ), f.x ), mix( bH( i + vec3( 0, 1, 0 ) ), bH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( bH( i + vec3( 0, 0, 1 ) ), bH( i + vec3( 1, 0, 1 ) ), f.x ), mix( bH( i + vec3( 0, 1, 1 ) ), bH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`;

function timber(m) {
  m.defines = { ...m.defines, USE_UV: '', NS_MATTE: '' };
  addShaderHook(m, 'ns-timber', (sh) => {
    Object.assign(sh.uniforms, { uWoodA: MAPS.woodA, uWoodN: MAPS.woodN });
    injectAfter(sh, 'vertex', 'common', VARY);
    injectAfter(sh, 'vertex', 'begin_vertex', 'vBuild = build;');
    injectAfter(
      sh,
      'fragment',
      'common',
      `precision highp sampler2DArray; uniform sampler2DArray uWoodA, uWoodN; varying vec4 vBuild; vec3 tN; ${BLOT}`,
    );
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `{ vec3 q = vec3( vUv, floor( vBuild.x + 0.5 ) ), c = texture( uWoodA, q ).rgb; tN = texture( uWoodN, q ).rgb;
      vec3 w = cameraPosition - vViewPosition * mat3( viewMatrix ); float up = normalize( vNormal * mat3( viewMatrix ) ).y, s = bV( w * 2.3 ) * 0.6 + bV( w * 7.9 ) * 0.4;
      float l = dot( c, vec3( 0.30, 0.55, 0.15 ) ), old = clamp( vBuild.y * ( 0.55 + 0.9 * s ) * ( 0.80 + 0.35 * up ), 0.0, 0.92 );   // rain and sun take the colour out, most where they reach
      c = mix( vec3( l ), c, 0.80 );   // outdoor wood is never as warm as a fresh board
      c = mix( c, vec3( 0.96, 0.95, 0.91 ) * ( l * 0.92 + 0.012 ), old );
      float damp = smoothstep( 0.56, 0.86, s * 0.75 + 0.35 * up * vBuild.y + 0.25 * ( 1.0 - tN.b ) ); c = mix( c, c * vec3( 0.62, 0.66, 0.50 ), 0.55 * damp );                 // and green-dark patches stay damp
      diffuseColor.rgb *= c * ( 0.70 + 0.30 * smoothstep( 0.0, 0.45, tN.b ) ) * vBuild.z; }`,
    );
    injectAfter(
      sh,
      'fragment',
      'roughnessmap_fragment',
      'roughnessFactor = mix( 0.94, 0.70, tN.b * ( 1.0 - 0.6 * vBuild.y ) );',
    );
    injectAfter(sh, 'fragment', 'normal_fragment_maps', BUMP('tN', '0.95'));
    injectAfter(sh, 'fragment', 'aomap_fragment', 'reflectedLight.indirectDiffuse *= vBuild.z;');
  });
}

// `px` in metres at one metre away for a picture 1080 pixels high
const WIDEN = (room) =>
  `float bGrow = 0.0; if ( build.w > 0.0 ) { vec4 bAt = modelMatrix * vec4( position, 1.0 ); ${room} transformed += normal * bGrow; }`;
function cord(m) {
  m.defines = { ...m.defines, USE_UV: '' };
  m.alphaToCoverage = true;
  addShaderHook(m, 'ns-cord', (sh) => {
    Object.assign(sh.uniforms, { uCordA: MAPS.cordA, uCordN: MAPS.cordN });
    injectAfter(sh, 'vertex', 'common', VARY + ' varying float vThin;');
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      `vBuild = build; vThin = 1.0; ${WIDEN('float px = distance( bAt.xyz, cameraPosition ) / projectionMatrix[ 1 ][ 1 ] / 540.0 * 0.62; bGrow = max( 0.0, px - build.w ); vThin = build.w / max( build.w, px );')}`,
    );
    injectAfter(
      sh,
      'fragment',
      'common',
      'precision highp sampler2DArray; uniform sampler2DArray uCordA, uCordN; varying vec4 vBuild; varying float vThin; vec3 tN;',
    );
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      '{ vec3 q = vec3( vUv, floor( vBuild.x + 0.5 ) ); diffuseColor.rgb *= texture( uCordA, q ).rgb * vBuild.z; tN = texture( uCordN, q ).rgb; diffuseColor.a = vThin; }',
    );
    injectAfter(
      sh,
      'fragment',
      'roughnessmap_fragment',
      'bool bSteel = vBuild.x > 2.5 && vBuild.x < 3.5; roughnessFactor = bSteel ? 0.42 + 0.25 * tN.b : 0.93;',
    );
    injectAfter(sh, 'fragment', 'metalnessmap_fragment', 'metalnessFactor = bSteel ? 0.80 : 0.0;');
    injectAfter(sh, 'fragment', 'normal_fragment_maps', BUMP('tN', '0.9 * vThin'));
    injectAfter(sh, 'fragment', 'aomap_fragment', 'reflectedLight.indirectDiffuse *= vBuild.z;');
  });
}
function cloth(m) {
  m.defines = { ...m.defines, USE_UV: '', NS_MATTE: '' };
  addShaderHook(m, 'ns-cloth', (sh) => {
    Object.assign(sh.uniforms, { uCordA: MAPS.cordA, uCordN: MAPS.cordN });
    injectAfter(sh, 'vertex', 'common', VARY);
    injectAfter(sh, 'vertex', 'begin_vertex', 'vBuild = build;');
    injectAfter(
      sh,
      'fragment',
      'common',
      'precision highp sampler2DArray; uniform sampler2DArray uCordA, uCordN; varying vec4 vBuild; vec3 tN;',
    );
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      '{ vec3 q = vec3( vUv, floor( vBuild.x + 0.5 ) ); diffuseColor.rgb *= texture( uCordA, q ).rgb; tN = texture( uCordN, q ).rgb; }',
    );
    injectAfter(sh, 'fragment', 'normal_fragment_maps', BUMP('tN', '0.55'));
    // the sun on the other side of the cloth shines through it, in the cloth's own colour, deeper
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_end',
      '{ float back = saturate( - dot( geometryNormal, directionalLights[ 0 ].direction ) ); reflectedLight.directDiffuse += nsSunLight * ( 0.10 + 0.52 * back ) * RECIPROCAL_PI * diffuseColor.rgb * ( 0.35 + 0.65 * diffuseColor.rgb ) * vBuild.y; }',
    );
    injectAfter(sh, 'fragment', 'aomap_fragment', 'reflectedLight.indirectDiffuse *= vBuild.z;');
  });
}

let depth = null;
export function cordDepth() {
  // in the shadow map a thin cord is at least a pixel of that map wide
  if (depth) return depth;
  return (depth = addShaderHook(newMat('treeShadow', { side: THREE.DoubleSide }), 'ns-cord-depth', (sh) => {
    sh.uniforms.uTexel = uTexel;
    injectAfter(sh, 'vertex', 'common', 'attribute vec4 build; uniform float uTexel;');
    injectAfter(sh, 'vertex', 'begin_vertex', WIDEN('bGrow = max( 0.0, uTexel * 0.48 - build.w );'));
  }));
}
const keepShadowWidth = () => {
  if (LOOK.shadowHalf) uTexel.value = Math.min(0.045, (2 * LOOK.shadowHalf) / S.map);
};

const std = (params, roughness) => ({ type: 'standard', roughness, metalness: 0, ...params });
// Once, after the look has installed its air (js/render/look.js prepareLook) and before the first design is drawn.
export async function prepareBuildMaterials() {
  const role = (name, recipe, finish) => {
    defineMaterial(name, recipe);
    restyle(name, recipeOf(name), finish);
  };
  onFrame('cord shadows', keepShadowWidth, ORDER.last);
  role('timber', std({ vertexColors: true, shadow: 'both' }, 0.85), timber);
  role('cord', std({ vertexColors: true, shadow: 'both' }, 0.93), cord);
  role('cloth', std({ vertexColors: true, side: THREE.DoubleSide, shadow: 'both' }, 0.92), cloth);
  role(
    'pane',
    std({ color: 0x8fa6a8, metalness: 0.45, emissive: 0xffa24a, emissiveIntensity: 0.006, shadow: 'receive' }, 0.1),
    null,
  );
  [MAPS.woodA.value, MAPS.woodN.value, MAPS.cordA.value, MAPS.cordN.value] = await Promise.all([
    arrayTexture('assets/props/wood-a.webp', { srgb: true }),
    arrayTexture('assets/props/wood-n.webp'),
    arrayTexture('assets/props/cord-a.webp', { srgb: true }),
    arrayTexture('assets/props/cord-n.webp'),
  ]);
  for (const r of ['timber', 'cord', 'cloth', 'pane']) mat(r); // made now, so that they are drawn before the ground (js/render/materials.js BEFORE_GROUND)
}
