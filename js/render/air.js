// What the air does to every surface in the default look: shade of the canopy where no shadow map reaches, less sky light
// under the trees, and haze that is thicker low down and warm towards the sun. ?classic=1 never loads this file.
//
// How: installAir() rewrites a few of three.js's shader chunks ONCE, before any material is compiled, so every lit or
// fogged material gets it, whoever made it. The numbers come in through the uniforms in AIR, which bindAir(material)
// attaches. js/render/look.js binds everything that comes out of the material factory; call bindAir yourself for a
// material made elsewhere (a loaded GLB). A material that is not bound still draws: plain sun, plain FogExp2.
//
// material.defines: NS_MATTE = '' for a dull surface, NS_LEAF = '' for leaves (both save time; look.js sets them by role).
// Flecks of sun fall on everything but leaves; what is drawn like a leaf and lies on the ground asks for them with NS_FLECK = ''.
// A material that works out by itself how much sun the trees let through gets material.defines.NS_OWN_SHADE = ''.
//
// In a fragment hook of a lit material, after the lights: `nsSunLight` = the sun that arrives here (colour, shadows and
// shade in it), `nsOpen` = how open the sky is here (1 = field, 0 = closed canopy), `nsWorld` = the world position.
import * as THREE from 'three';
import { addShaderHook } from './hooks.js';

// The tone curve as a table: AgX (strong light goes pale, not neon), then colour brought back by `sat`. Worked out once here
// for 33 x 33 x 33 strengths of red, green and blue on a logarithmic scale; a pixel then costs one look-up and no powers, which
// counts because leaves lie over each other many times. The numbers are three.js's own AgXToneMapping (r170).
const TONE_N = 33,
  TONE_LOW = -11,
  TONE_HIGH = 5;
function toneTable(sat) {
  const mul = (m, [a, b, c]) => [
      m[0] * a + m[3] * b + m[6] * c,
      m[1] * a + m[4] * b + m[7] * c,
      m[2] * a + m[5] * b + m[8] * c,
    ],
    clip = (v) => Math.min(1, Math.max(0, v));
  const WIDE = [0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.088, 0.0433, 0.0113, 0.8956],
    BACK = [1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187];
  const IN = [
    0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903,
    0.0482516061458583, 0.101439036467562, 0.811302368396859,
  ];
  const OUT = [
    1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272,
    -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405,
  ];
  const curve = (x) =>
    15.5 * x ** 6 - 40.14 * x ** 5 + 31.96 * x ** 4 - 6.868 * x ** 3 + 0.4298 * x * x + 0.1191 * x - 0.00232;
  const N = TONE_N,
    d = new Uint16Array(N * N * N * 4),
    at = (i) => 2 ** (TONE_LOW + ((TONE_HIGH - TONE_LOW) * i) / (N - 1)),
    half = THREE.DataUtils.toHalfFloat;
  for (let b = 0, o = 0; b < N; b++)
    for (let g = 0; g < N; g++)
      for (let r = 0; r < N; r++, o += 4) {
        let c = mul(IN, mul(WIDE, [at(r), at(g), at(b)])).map((v) =>
          curve(clip((Math.log2(Math.max(v, 1e-10)) + 12.47393) / 16.499999)),
        );
        c = mul(
          BACK,
          mul(OUT, c).map((v) => Math.max(0, v) ** 2.2),
        ).map((v) => clip(v) ** (1 / 2.2));
        const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
        for (let k = 0; k < 3; k++) d[o + k] = half(l + (c[k] - l) * sat);
        d[o + 3] = half(1);
      }
  const t = new THREE.Data3DTexture(d, N, N, N);
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  t.name = 'tone curve';
  t.userData.shared = true;
  return t;
}

const blank = new THREE.DataTexture(new Uint8Array([255, 0, 0, 0]), 1, 1);
blank.needsUpdate = true;
blank.userData.shared = true;
export const AIR = {
  uNsTime: { value: 0 }, // seconds, for wind and water
  uNsWind: { value: new THREE.Vector3(1, 0, 0.35) }, // x, z = direction times strength, y = not used
  uNsSunDir: { value: new THREE.Vector3(0, 1, 0) }, // towards the sun
  // the site's shade map (js/world/ground-maps.js): R sun through the crowns, G canopy closed above, B canopy height / 50 m, A ground height
  uNsShadeMap: { value: blank },
  uNsShadeRect: { value: new THREE.Vector4(0, 0, 0, 0) }, // x0, z0, 1 / width, 1 / depth; a width of 0 = no map
  uNsShadeGround: { value: new THREE.Vector2(0, 1) }, // lowest ground, height range: A = (y - x) / y
  // how much of the shade map is used where the shadow map reaches too (x: 1, because crowns do not cast into it), the least sky light under trees (y), its tint is green
  uNsShade: { value: new THREE.Vector2(1, 0.4) },
  uNsFog: { value: new THREE.Vector4(0, 0, 0, 0) }, // thickness at the height z, thinning per metre up, that height, thickness everywhere
  uNsFogFrom: { value: new THREE.Vector2() }, // metres in front of the eye with no ground haze (x), with none of the air's own blue (y)
  uNsFogSun: { value: 0 }, // how many times more of the ground haze shows towards the sun, where it is lit from behind
  uNsHigh: { value: 0 }, // 1 = the camera is far above the ground
  uNsSkyLight: { value: new THREE.Vector3() }, // the sky's light times 1 + this (so that a material nobody bound, where it is 0, still has its light)
  uNsClear: { value: new THREE.Vector4(0, 0, 0, 0) }, // a place whose crowns are folded away: x, z, radius, how much
  uNsCrown: { value: 1 }, // how much darker the lower sides of crowns are where they stand close (what draws them knows only its own crown)
  uNsGrade: { value: new THREE.Vector3(0.55, 1.28, 0) }, // contrast, colour
  uNsTone: { value: null }, // the tone curve (toneTable)
  uNsSky: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3()) }, // the sky's light on a surface facing +x -x +y -y +z -z (sky-colours.js), for dull things and leaves
  uNsHaze: { value: new THREE.Color(0x9fb6c4) },
  uNsHazeSun: { value: new THREE.Color(0xffe2b0) },
  uNsCloud: { value: new THREE.Vector4(0, 0, 0, 0) }, // the weather's clouds in the sky (sky-dome.js): how many, how dark, lightning
};

// fn bound as a hook on one material
export function bindAir(m) {
  return addShaderHook(m, 'ns-air', attachAir, { order: -10 });
}
// for a shader about to be compiled: the uniforms, and the tone curve from the table (a material without them uses the long sum)
export function attachAir(shader) {
  for (const k in AIR) shader.uniforms[k] = AIR[k];
  if (AIR.uNsTone.value) shader.fragmentShader = '#define NS_TONE\n' + shader.fragmentShader;
}

export const HAZE_GLSL = `
vec3 nsHazeColor( vec3 d ) { float s = max( dot( d, uNsSunDir ), 0.0 ); return mix( uNsHaze, uNsHazeSun, 0.55 * pow( s, 4.0 ) + 0.35 * pow( s, 24.0 ) ); }
// one share per colour: far air scatters blue most, so a far hill turns blue before it turns pale
vec3 nsHazeAmount( vec3 r ) {
  float L = length( r ), k = uNsFog.y * r.y; vec3 c = cameraPosition;
  float low = uNsFog.x * exp( - clamp( uNsFog.y * ( c.y - uNsFog.z ), -2.0, 20.0 ) ) * max( L - uNsFogFrom.x, 0.0 ) * ( 1.0 + uNsFogSun * pow( max( dot( r, uNsSunDir ) / L, 0.0 ), 3.0 ) ) * ( abs( k ) > 1e-3 ? ( 1.0 - exp( - k ) ) / k : 1.0 );
  return 1.0 - exp( - ( low + uNsFog.w * max( L - uNsFogFrom.y, 0.0 ) * vec3( 0.62, 0.92, 1.45 ) ) );
}`;
const UNIFORMS = `
#ifndef NS_AIR
#define NS_AIR
uniform float uNsTime; uniform vec3 uNsWind, uNsSunDir, uNsHaze, uNsHazeSun; uniform vec4 uNsShadeRect, uNsFog, uNsClear; uniform vec2 uNsShadeGround, uNsShade, uNsFogFrom; uniform float uNsFogSun, uNsHigh, uNsCrown; uniform vec3 uNsSkyLight;
#endif
`;

// How much sun and how much sky there is at a place under the trees: nsLook( place ) sets nsShadeHere and nsOpen.
const SHADE_GLSL = `
uniform sampler2D uNsShadeMap; 
vec3 nsSunLight = vec3( 0.0 ), nsWorld = vec3( 0.0 ); float nsOpen = 1.0, nsShadeHere = 1.0, nsStep = 0.0;   // nsStep: a small step in the ground seen from high up, 0..1: no hard shadow on it
float nsHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float nsBlob( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( nsHash( i ), nsHash( i + vec2( 1, 0 ) ), f.x ), mix( nsHash( i + vec2( 0, 1 ) ), nsHash( i + 1.0 ), f.x ), f.y ); }
// The shade map knows how much sun a spot gets, half a metre fine. Close by that share is broken into flecks of sun, the
// same along the sun's ray (so a fleck runs up a trunk), and the wind in the crowns moves them.
float nsDapple( vec3 p, float s ) {
  float far = smoothstep( 30.0, 80.0, distance( p, cameraPosition ) ); if ( far >= 1.0 || s < 0.02 || s > 0.97 ) return s;
  vec3 r = normalize( vec3( uNsSunDir.z, 0.0, - uNsSunDir.x ) ), u = cross( uNsSunDir, r ); vec2 q = vec2( dot( p, r ), dot( p, u ) );
  q += vec2( sin( uNsTime * 0.9 + q.y * 0.4 ), sin( uNsTime * 0.7 + q.x * 0.5 ) ) * 0.07 + vec2( sin( uNsTime * 2.3 + q.x ), 0.0 ) * 0.02;
  float n = nsBlob( q * 2.9 ) * 0.48 + nsBlob( q * 6.7 + 17.0 ) * 0.32 + nsBlob( q * 1.0 + 5.0 ) * 0.20;
  #ifdef NS_BARK
  return mix( smoothstep( - 0.20, 0.26, s - ( n - 0.5 ) * 1.55 - 0.46 ), s, far );   // a trunk is seen from close by: softer edges
  #else
  return mix( smoothstep( - 0.12, 0.16, s - ( n - 0.5 ) * 1.55 - 0.46 ), s, far );
  #endif
}
void nsTrees( vec3 p ) {
  nsWorld = p; if ( uNsShadeRect.z <= 0.0 ) return;
  vec4 t = texture2D( uNsShadeMap, ( p.xz - uNsShadeRect.xy ) * uNsShadeRect.zw );
  float up = max( p.y - ( uNsShadeGround.x + t.a * uNsShadeGround.y ), 0.0 ), top = max( t.b * 50.0, 4.0 );
  #ifdef NS_OWN_SHADE
  #ifndef NS_LEAF
  nsShadeHere = nsDapple( p, nsShadeHere );
  #endif
  nsOpen = 1.0 - t.g * ( 1.0 - smoothstep( 0.35, 0.95, up / top ) );
  nsShadeHere *= 1.0 - uNsCrown * t.g * 0.85 * ( 1.0 - smoothstep( 0.55, 1.02, up / top ) ); return;   // where crowns stand close only their tops have the sun
  #endif
  nsShadeHere = t.r;
  float raised = smoothstep( 0.4, 1.6, up ); if ( raised > 0.0 ) {   // above the ground: the shade that falls where this point's own ray comes down (eased in: a step would show as a line on a boulder)
    vec4 g = texture2D( uNsShadeMap, ( p.xz - uNsSunDir.xz / max( uNsSunDir.y, 0.2 ) * up - uNsShadeRect.xy ) * uNsShadeRect.zw );
    nsShadeHere = mix( t.r, mix( g.r, 1.0, smoothstep( 0.45, 1.0, up / max( max( g.b * 50.0, t.b * 50.0 ), 4.0 ) ) ), raised );
  }
  #if ! defined( NS_LEAF ) || defined( NS_FLECK )
  #ifdef NS_WATER
  nsShadeHere = mix( nsShadeHere, nsDapple( p, nsShadeHere ), 0.3 );
  #else
  nsShadeHere = nsDapple( p, nsShadeHere );
  #endif
  #endif
  nsOpen = 1.0 - t.g * ( 1.0 - smoothstep( 0.5, 1.05, up / top ) );
}
void nsLook( vec3 p ) {
  nsTrees( p ); if ( uNsClear.w <= 0.0 ) return;
  float away = distance( p.xz, uNsClear.xy ) / uNsClear.z; if ( away > 1.8 ) return;
  float k = uNsClear.w * ( 1.0 - smoothstep( 0.80, 1.45, away + ( nsBlob( p.xz * 0.11 ) - 0.5 ) * 0.5 ) );
  nsShadeHere = mix( nsShadeHere, 1.0, 0.9 * k ); nsOpen = mix( nsOpen, 1.0, k );
}
`;
// Leaves lie over each other many times, so for them the haze and the shade are worked out at the corners of the card.
const CORNERS = 'defined( NS_LEAF ) && ! defined( NS_FLECK )';

let done = false;
// sat: how much colour the tone curve brings back; null = no table (another tone curve is being tried out)
export function installAir(sat = null) {
  if (done) return;
  done = true;
  if (sat !== null) AIR.uNsTone.value = toneTable(sat);
  const C = THREE.ShaderChunk,
    put = (chunk, from, to) => {
      if (!C[chunk]?.includes(from))
        throw new Error(`air: ${chunk} of three.js r${THREE.REVISION} has no "${from.slice(0, 40)}"`);
      if (C[chunk].indexOf(from) !== C[chunk].lastIndexOf(from))
        throw new Error(`air: ambiguous patch in ${chunk}: ${from}`);
      C[chunk] = C[chunk].replace(from, () => to);
    };
  C.common += UNIFORMS;
  // ---- haze, mixed in as light (before the tone curve), not on the finished picture
  put(
    'fog_pars_vertex',
    'varying float vFogDepth;',
    `varying float vFogDepth;\n#if ${CORNERS}\nvarying vec4 vNsFar, vNsLit; \n${HAZE_GLSL}\n${SHADE_GLSL}\n#else\nvarying vec3 vNsRay;\n#endif`,
  );
  put(
    'fog_vertex',
    'vFogDepth = - mvPosition.z;',
    `vFogDepth = - mvPosition.z;\n{ vec3 ray = mvPosition.xyz * mat3( viewMatrix );\n#if ${CORNERS}\n\tnsLook( cameraPosition + ray ); vec3 far = nsHazeAmount( ray ), air = nsHazeColor( normalize( ray ) ); vNsFar = vec4( far, air.r ); vNsLit = vec4( air.gb, nsShadeHere, nsOpen );\n#else\n\tvNsRay = ray;\n#endif\n}`,
  );
  put(
    'fog_pars_fragment',
    'varying float vFogDepth;',
    `varying float vFogDepth;\n#if ${CORNERS}\nvarying vec4 vNsFar, vNsLit;\n#else\nvarying vec3 vNsRay;\n${HAZE_GLSL}\n#endif`,
  );
  const fog = C.fog_fragment;
  // a leaf card right in front of the eye is a green smear across the picture: it is cut away from its edges as it comes near
  put(
    'alphatest_fragment',
    '#ifdef USE_ALPHATEST',
    '#if defined( NS_LEAF ) && defined( USE_ALPHATEST )\n\tdiffuseColor.a *= smoothstep( 0.6, 2.0, length( vViewPosition ) );\n#endif\n#ifdef USE_ALPHATEST',
  );
  // a leaf in full sun stays green: without this the strongest ones under the trees, where the eye is wide open, go white
  C.opaque_fragment += `
#if defined( NS_LEAF ) && defined( TONE_MAPPING )
  { float l = dot( gl_FragColor.rgb, vec3( 0.25, 0.65, 0.10 ) ) * toneMappingExposure; gl_FragColor.rgb *= l > 0.55 ? ( 0.55 + ( l - 0.55 ) / ( 1.0 + 0.9 * ( l - 0.55 ) ) ) / l : 1.0; }
#endif
// and so do bark, stone and dry ground: a patch of sun is bright, not white. Most of all on a trunk, which stands square to the sun
#if defined( NS_MATTE ) && ! defined( NS_LEAF ) && defined( TONE_MAPPING )
  { float l = dot( gl_FragColor.rgb, vec3( 0.25, 0.65, 0.10 ) ) * toneMappingExposure; 
  #ifdef NS_BARK
    const float a = 0.20, b = 2.8;
  #else
    const float a = 0.34, b = 1.2;
  #endif
    gl_FragColor.rgb *= l > a ? ( a + ( l - a ) / ( 1.0 + b * ( l - a ) ) ) / l : 1.0; }
#endif
#if defined( USE_FOG ) && defined( FOG_EXP2 )
  #define NS_FOGGED
  #if ${CORNERS}
  if ( uNsFog.w + uNsFog.x > 0.0 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( vNsFar.a, vNsLit.xy ), vNsFar.rgb );
  #else
  if ( uNsFog.w + uNsFog.x > 0.0 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, nsHazeColor( normalize( vNsRay ) ), nsHazeAmount( vNsRay ) );
  #endif
  else gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth ) );
#endif`;
  C.fog_fragment = `#ifndef NS_FOGGED\n${fog}\n#endif`;
  // ---- the tone curve: AgX (strong light goes pale, not neon), then some contrast and colour back, which AgX alone lacks
  put(
    'tonemapping_pars_fragment',
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    `uniform vec3 uNsGrade;
vec3 CustomToneMapping( vec3 color ) {
  color = AgXToneMapping( color ); if ( uNsGrade.y <= 0.0 ) return color; vec3 c = pow( max( color, 0.0 ), vec3( 1.0 / 2.2 ) ); float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, uNsGrade.y ); c = mix( c, c * c * ( 3.0 - 2.0 * c ), uNsGrade.x );
  c *= mix( vec3( 0.985, 1.0, 1.02 ), vec3( 1.035, 1.0, 0.95 ), smoothstep( 0.1, 0.8, l ) ); return pow( clamp( c, 0.0, 1.0 ), vec3( 2.2 ) );
}`,
  );
  // the same by the table, straight to the values of the screen: contrast, a little warmth in the light and cool in the dark
  C.common += `
#if defined( NS_TONE ) && defined( TONE_MAPPING )
  uniform highp sampler3D uNsTone;
  vec3 nsTone( vec3 c ) {
    c = clamp( ( log2( max( c * toneMappingExposure, 1e-6 ) ) - ${TONE_LOW.toFixed(1)} ) / ${(TONE_HIGH - TONE_LOW).toFixed(1)}, 0.0, 1.0 ); c = texture( uNsTone, c * ${((TONE_N - 1) / TONE_N).toFixed(6)} + ${(0.5 / TONE_N).toFixed(6)} ).rgb;
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); c = mix( c, c * c * ( 3.0 - 2.0 * c ), uNsGrade.x ); c = clamp( c * mix( vec3( 0.985, 1.0, 1.02 ), vec3( 1.035, 1.0, 0.95 ), smoothstep( 0.1, 0.8, l ) ), 0.0, 1.0 );
    return max( c * 1.006 - 0.0020 / max( c, 0.02 ), c * 0.5 );   // the screen's own curve is not quite a power of 2.2
  }
#endif`;
  put(
    'tonemapping_fragment',
    'gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );',
    '#ifdef NS_TONE\n\tgl_FragColor.rgb = nsTone( gl_FragColor.rgb );\n\t#else\n\tgl_FragColor.rgb = toneMapping( gl_FragColor.rgb );\n\t#endif',
  );
  put(
    'colorspace_fragment',
    'gl_FragColor = linearToOutputTexel( gl_FragColor );',
    '#if ! defined( NS_TONE ) || ! defined( TONE_MAPPING )\n\tgl_FragColor = linearToOutputTexel( gl_FragColor );\n#endif',
  );
  // ---- sun and sky light under the trees
  C.lights_pars_begin += `
${SHADE_GLSL}
uniform vec3 uNsSky[ 6 ];
vec3 nsSkyOn( vec3 n ) { vec3 q = n * n; return q.x * uNsSky[ n.x < 0.0 ? 1 : 0 ] + q.y * uNsSky[ n.y < 0.0 ? 3 : 2 ] + q.z * uNsSky[ n.z < 0.0 ? 5 : 4 ]; }
float nsSun( float real, vec3 c ) {          // real = the shadow map's answer, c = the place in it
  vec2 e = min( c.xy, 1.0 - c.xy ); float near = ( 1.0 - nsStep ) * ( c.z > 0.0 && c.z < 1.0 ? smoothstep( 0.0, 0.07, min( e.x, e.y ) ) : 0.0 );
  return mix( nsShadeHere, real * mix( 1.0, nsShadeHere, uNsShade.x ), near );
}`;
  put(
    'lights_fragment_begin',
    'IncidentLight directLight;',
    `IncidentLight directLight;\n#if defined( USE_FOG ) && ${CORNERS}\n\tnsShadeHere = vNsLit.z; nsOpen = vNsLit.w; nsWorld = cameraPosition - vViewPosition * mat3( viewMatrix );\n#else\n\tnsLook( cameraPosition - vViewPosition * mat3( viewMatrix ) );\n#endif`,
  );
  put(
    'lights_fragment_begin',
    `directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif`,
    `directLight.color *= nsSun( ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0, vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w );
		#else
		directLight.color *= nsShadeHere;
		#endif
		nsSunLight += directLight.color;`,
  );
  // dull things (leaves, bark, dry ground) do not mirror the sky: that look-up is left out for them, and leaves, which are
  // drawn over each other many times, ask the shadow map once instead of five times
  put(
    'lights_fragment_maps',
    '#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )',
    '#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular ) && ! defined( NS_MATTE )',
  );
  put(
    'lights_fragment_maps',
    'iblIrradiance += getIBLIrradiance( geometryNormal );',
    '#ifdef NS_MATTE\n\t\t\tiblIrradiance += PI * nsSkyOn( normalize( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz ) );\n\t\t#else\n\t\t\tiblIrradiance += getIBLIrradiance( geometryNormal );\n\t\t#endif',
  ); // six colours instead of the picture: these cover most of the screen, many times over
  // Keep r187's initialized shadow and single return. An early return inside
  // the frustum test trips ANGLE's uninitialized return warning on D3D.
  const pcf = 'vec2 radius = shadowRadius * texelSize;';
  put(
    'shadowmap_pars_fragment',
    pcf,
    `#ifdef NS_LEAF
      shadow = texture( shadowMap, shadowCoord.xyz );
    #else
    ${pcf}`,
  );
  put('shadowmap_pars_fragment', ') * 0.2;', ') * 0.2;\n#endif');
  C.lights_fragment_maps += `
#if defined( RE_IndirectDiffuse )
  { vec3 nsDim = uNsShadeRect.z > 0.0 ? mix( uNsShade.y * vec3( 0.98, 1.10, 0.66 ), vec3( 1.0 ), nsOpen ) : vec3( 1.0 ); nsDim *= 1.0 + uNsSkyLight;
    irradiance *= nsDim; iblIrradiance *= nsDim;
    #if defined( RE_IndirectSpecular )
      radiance *= nsDim;
    #endif
  }
#endif`;
}
