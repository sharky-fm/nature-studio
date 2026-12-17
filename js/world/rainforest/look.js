// The materials of the rain forest: bark under moss and lichen, wet; and one material for every card of leaves there is (dress.js).
// The light on both is the app's own (js/render/look-materials.js); what is added: where a card stands and how it hangs, worked out on the
// graphics card from 36 bytes, the shine of wet leaves, and that cards grow and shrink with the distance in place of appearing.
import * as THREE from 'three';
import { patchShader, addShaderHook, injectAfter } from '../../render/hooks.js';
import { newMat } from '../../render/materials.js';
import { mossyBark } from '../grove-draw.js';
import { CELLS, RECTS, WIDE } from './cells.js';

let sheet = null;
export const leafSheet = () =>
  (sheet ??= new THREE.ImageBitmapLoader()
    .setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' })
    .loadAsync(new URL('../../../assets/rainforest/leaves.webp', import.meta.url).href)
    .then((im) => {
      const t = new THREE.Texture(im);
      t.name = 'rain forest leaves';
      t.flipY = false;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      t.needsUpdate = true;
      t.userData.shared = true;
      return t;
    })
    .catch((e) => {
      sheet = null;
      throw e;
    }));

let wood = null;
export function canopyWood() {
  if (wood) return wood;
  wood = addShaderHook(mossyBark(), 'rain-bark', (sh) => {
    const swap = (a, b) => {
      sh.fragmentShader = patchShader(sh.fragmentShader, [a, b]);
    };
    // more moss than in the small groves, in three greens, and pale lichen where there is none
    swap('float much = ( vBark.w - 1.0 ) * 2.5;', 'float much = ( vBark.w - 1.0 ) * 2.5 * 1.15 + 0.14;');
    swap(
      'float l = 0.7 + 0.6 * gvN( w * 42.0 );',
      `float l = 0.62 + 0.76 * gvN( w * 42.0 ), old = gvN( w * 0.9 + 7.0 ), li = smoothstep( 0.60, 0.72, gvN( w * 5.3 + 3.0 ) * 0.7 + gvN( w * 21.0 ) * 0.3 ) * ( 1.0 - m ) * 0.55;
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.30, 0.34, 0.27 ) * ( 0.8 + 0.4 * l ), li ); diffuseColor.rgb *= mix( 1.0, 0.78, smoothstep( 0.45, 0.75, old ) );`,
    );
    swap(
      'mix( vec3( 0.075, 0.110, 0.026 ), vec3( 0.150, 0.180, 0.055 ), n ) * l',
      'mix( mix( vec3( 0.026, 0.050, 0.010 ), vec3( 0.082, 0.118, 0.022 ), n * n * 1.3 ), vec3( 0.125, 0.115, 0.040 ), smoothstep( 0.62, 0.85, old ) * 0.7 ) * ( l * 0.55 + 0.75 * gvN( w * 90.0 ) )',
    );
  });
  wood.color.setRGB(1.3, 1.24, 1.12); // the worker sends the light of the wood halved, so that it fits into bytes; and it is a little paler here
  wood.name = 'rain forest bark';
  return wood;
}

export const SHOW = {
  near: { value: new THREE.Vector2(22, 27) },
  far: { value: new THREE.Vector2(20, 26) },
  eye: { value: new THREE.Vector3() },
};
const CARD_V = `
  attribute vec4 cAt, cTurn, cKind, cUp; uniform vec4 uCells[${RECTS.length}]; uniform float uWide[${RECTS.length}]; uniform vec2 uShow; uniform vec3 uEye; uniform float uFar; varying float vDew; varying vec3 vTint;
  vec3 cardTurn( vec3 v ) { vec4 q = cTurn; return v + 2.0 * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }`,
  CARD_N = `
  vec3 cR = cardTurn( vec3( 1.0, 0.0, 0.0 ) ), cD = cardTurn( vec3( 0.0, 1.0, 0.0 ) ), cN;
  // a spray turns a little about its twig towards who looks, so that leaves are seen as leaves and not from their edge
  { vec3 side = cross( cD, normalize( uEye - cAt.xyz ) ); float l = length( side ), q; side /= max( l, 0.1 ); q = dot( side, cR ); if ( cUp.w < 0.3 ) cR = normalize( mix( cR, q < 0.0 ? - side : side, 0.62 * smoothstep( 0.2, 0.6, l ) * smoothstep( 0.0, 0.4, abs( q ) ) ) ); cN = cross( cR, cD ); }
  int cI = int( cKind.x + 0.5 ); float cDroop = cKind.y * ( 1.5 / 255.0 ), cWide = cKind.z * ( 2.0 / 255.0 ) * uWide[ cI ]; vDew = cKind.w / 255.0; vTint = cI == ${CELLS.orchid} ? mix( vec3( 1.0, 0.62, 0.86 ), vec3( 1.0, 0.80, 0.34 ), step( 0.5, leaf.y ) ) * 0.8 : vec3( 0.86 + 0.28 * leaf.y, 0.92 + 0.12 * fract( leaf.y * 7.0 ), 0.80 + 0.22 * fract( leaf.y * 3.0 ) );
  { vec3 face = normalize( cross( cR, cD - vec3( 0.0, 2.0 * cDroop * position.y, 0.0 ) ) - cR * position.x * 0.9 ); face *= face.y < 0.0 ? - 1.0 : 1.0; objectNormal = normalize( mix( cUp.xyz, face, clamp( cUp.w, 0.0, 1.0 ) ) ); }`,
  CARD_P = `
  { float d = distance( cAt.xyz, uEye ), s = smoothstep( uShow.x, uShow.y, d ); s = uFar > 1.5 ? 1.0 : uFar > 0.5 ? s : 1.0 - s; float L = cAt.w * s;
    transformed = cAt.xyz + ( cD * position.y + cR * position.x * cWide - cN * position.x * position.x * 0.5 * cWide ) * L; transformed.y -= cDroop * L * position.y * position.y; }`,
  CARD_UV = `vMapUv = uCells[ cI ].xy + vec2( position.x + 0.5, position.y ) * uCells[ cI ].zw;`;
// wet leaves: the sky lies on them as a sheen, the sun as a glint
const WET = `
  { vec3 fn = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) ); float nv = abs( dot( fn, geometryViewDir ) ), f = 0.04 + 0.5 * pow( 1.0 - nv, 4.0 );
    vec3 r = normalize( ( vec4( reflect( - geometryViewDir, fn * sign( dot( fn, geometryViewDir ) ) ), 0.0 ) * viewMatrix ).xyz ); float spot = 0.55 + 0.9 * dot( diffuseColor.rgb, vec3( 2.0 ) );
    reflectedLight.indirectSpecular += nsSkyOn( r ) * max( 0.15, r.y * 0.6 + 0.4 ) * f * vDew * 1.5 * spot * mix( 0.25, 1.0, nsOpen );
    vec3 h = normalize( directionalLights[ 0 ].direction + geometryViewDir ); reflectedLight.directSpecular += nsSunLight * vLeaf.w * vDew * 0.10 * pow( abs( dot( fn, h ) ), 48.0 ) * spot; }`;
const ON = { value: 1 },
  CLOSE = { value: 1.1 };
function carded(role, far, map) {
  const m = newMat(role, { map });
  addShaderHook(m, `rain-card-${role}${far ? '-far' : ''}`, (sh) => {
    Object.assign(sh.uniforms, {
      uCells: { value: RECTS.map((r) => new THREE.Vector4(...r)) },
      uWide: { value: WIDE },
      uShow: far ? SHOW.far : SHOW.near,
      uEye: SHOW.eye,
      uFar: { value: far ? 1 : 0 },
      uLeafOn: ON, // never winter here
      uClose: CLOSE,
    });
    injectAfter(sh, 'vertex', 'common', CARD_V);
    injectAfter(sh, 'vertex', 'beginnormal_vertex', CARD_N);
    injectAfter(sh, 'vertex', 'begin_vertex', CARD_P);
    // the first pass has no use for a normal, but the turn is worked out with it
    injectAfter(sh, 'vertex', 'uv_vertex', '');
    sh.vertexShader = patchShader(sh.vertexShader, [
      '#include <project_vertex>',
      `${CARD_UV}\n#include <project_vertex>`,
    ]);
    if (role === 'leaf') {
      injectAfter(sh, 'fragment', 'common', 'varying float vDew; varying vec3 vTint;');
      injectAfter(sh, 'fragment', 'map_fragment', 'diffuseColor.rgb *= vTint;');
      injectAfter(sh, 'fragment', 'lights_fragment_end', WET);
    }
  });
  m.name = `rain forest ${role}${far ? ', far' : ''}`;
  return m;
}
// the heaps once more, for the sun alone: seen by nobody, they throw the shade of the crowns
function shadeOnly(map) {
  const hook = (m, id, gone) =>
    addShaderHook(m, id, (sh) => {
      Object.assign(sh.uniforms, {
        uCells: { value: RECTS.map((r) => new THREE.Vector4(...r)) },
        uWide: { value: WIDE },
        uShow: SHOW.far,
        uEye: SHOW.eye,
        uFar: { value: 2 },
      });
      injectAfter(sh, 'vertex', 'common', 'attribute vec4 leaf;' + CARD_V);
      injectAfter(
        sh,
        'vertex',
        'begin_vertex',
        gone ? 'transformed = vec3( 0.0 );' : `vec3 objectNormal; ${CARD_N} ${CARD_P}`,
      );
      if (!gone)
        sh.vertexShader = patchShader(sh.vertexShader, [
          '#include <project_vertex>',
          `${CARD_UV}\n#include <project_vertex>`,
        ]);
    });
  const none = hook(
      newMat('pick', {
        visible: true,
        colorWrite: false,
        depthWrite: false,
        map,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
      }),
      'rain-card-none',
      true,
    ),
    cast = hook(newMat('treeShadow', { map, alphaTest: 0.45, side: THREE.DoubleSide }), 'rain-card-cast', false);
  none.name = 'rain forest shade';
  return { none, cast };
}
let made = null;
export function cardMaterials(map) {
  return (made ??= {
    near: [carded('leafFirst', false, map), carded('leaf', false, map)],
    far: [carded('leafFirst', true, map), carded('leaf', true, map)],
    shade: shadeOnly(map),
  });
}
