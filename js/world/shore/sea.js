// The sea of a coast (js/world/shore/index.js): one sheet from the cove out to the horizon, moved by the waves of directed-ocean (an FFT
// sea of three cascades made from the wind and a swell from far away, js/world/ocean/), with the sky and the sun in it, clear water over
// sand that goes from turquoise to deep blue with the depth, whitecaps where the waves fold, foam where they run onto the beach and wash
// against the rocks. Seen from under the water, the sky shows through a round window overhead, the rest of the face is a mirror of the
// deep (total reflection beyond 48.6 degrees).
//   createSea(site, level, tier, renderer) → { mesh, depth(x, z) → m, height(x, z, t) → the face there over the still water (the same
//   waves the GPU draws, js/world/ocean/surface.js), setWeather(speed), frame(sun, camera), hs, dispose() }
// The optics follow Sierra Water (Rehan, MIT, js/world/sierra/; credited in CREDITS.md): its exact dielectric Fresnel and its sky; the
// colours of shallow water and the foam follow directed-ocean (MIT, CREDITS.md). On phones (tier 'low') two cascades of 64, fewer
// rings, a smaller glint.
import * as THREE from 'three';
import { defineMaterial, newMat } from '../../render/materials.js';
import { AIR } from '../../render/air.js';
import { oceanSurface } from '../ocean/surface.js';
import { SHALLOW, seaDepthMap, seaOfTier, seaInWeather } from './sea-state.js';
import { createOceanWaves } from '../ocean/waves.js';

// ---- the numbers one would change: the sea in each weather and on each tier are in sea-state.js
const FOAM_URL = './assets/sea/foam.png'; // js/world/ocean/foam.js, baked by tools/assets/sea-foam.mjs

const COMMON = /* glsl */ `
  uniform float uSea, uSeaDeep, uSeaLow, uSeaHs;
  uniform sampler2D uSeaDepth; uniform vec4 uSeaRect;
  uniform vec4 uOceanLengths;
  // how deep the sea is here (m), from the ground of the place; outside it, deep. y: metres to the nearest dry ground (to 60 m)
  vec2 seaDepth( vec2 p ) {
    vec2 uv = ( p - uSeaRect.xy ) * uSeaRect.zw;
    if ( any( lessThan( uv, vec2( 0.0 ) ) ) || any( greaterThan( uv, vec2( 1.0 ) ) ) ) return vec2( uSeaDeep, 60.0 );
    vec2 e = min( uv, 1.0 - uv ); float rim = 1.0 - smoothstep( 0.0, 0.04, min( e.x, e.y ) );
    vec2 m = texture2D( uSeaDepth, uv ).rg;
    return mix( vec2( m.r * 48.0 - 8.0, m.g * 60.0 ), vec2( uSeaDeep, 60.0 ), rim );
  }
  // the waves in shallow water (the CPU has the same: createSea's damp)
  float seaDamp( float d ) { return mix( ${SHALLOW.to.toFixed(3)}, 1.0, smoothstep( 0.0, ${SHALLOW.over.toFixed(2)}, d ) ); }
`;

const VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>
  ${COMMON}
  uniform sampler2D uOceanDisp0, uOceanDisp1;
  attribute float aStep;
  varying vec3 vWorld; varying vec2 vQ, vDeep; varying float vH; varying vec4 vClip;
  // the shift of the still point q (x, height, z): the two coarser cascades, each read as blurred as the sheet's own spacing here
  vec3 oceanShift( vec2 q, float stepM ) {
    float n = float( OCEAN_N );
    float l0 = log2( max( stepM * n / uOceanLengths.x, 1.0 ) ), l1 = log2( max( stepM * n / uOceanLengths.y, 1.0 ) );
    return textureLod( uOceanDisp0, q / uOceanLengths.x + 0.5 / n, l0 ).xyz + textureLod( uOceanDisp1, q / uOceanLengths.y + 0.5 / n, l1 ).xyz;
  }
  void main() {
    vec3 world = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
    vec2 q = world.xz, d = seaDepth( q );
    float far = distance( cameraPosition.xz, q );
    float damp = seaDamp( d.x ) * ( 1.0 - smoothstep( 1500.0, 3500.0, far ) );
    vec3 D = oceanShift( q, aStep ) * damp;
    world = vec3( q.x + D.x, uSea + D.y, q.y + D.z );
    vWorld = world; vQ = q; vDeep = d; vH = D.y;
    vec4 worldPosition = vec4( world, 1.0 );
    vec4 mvPosition = viewMatrix * worldPosition;
    vec3 transformedNormal = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );
    vClip = projectionMatrix * mvPosition;
    gl_Position = vClip;
    #include <shadowmap_vertex>
    #include <fog_vertex>
  }
`;

const FRAG = /* glsl */ `
  #include <common>
  #include <packing>
  #include <fog_pars_fragment>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  ${COMMON}
  uniform float uSeaT; uniform vec3 uSunColor; uniform vec2 uSeaWind;
  uniform sampler2D uOceanDetail0, uOceanDetail1, uOceanDetail2, uSeaFoam;
  varying vec3 vWorld; varying vec2 vQ, vDeep; varying float vH; varying vec4 vClip;

  float sunHere() {
    nsLook( vWorld );
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow light = directionalLightShadows[ 0 ];
      float real = getShadow( directionalShadowMap[ 0 ], light.shadowMapSize, light.shadowIntensity, light.shadowBias, light.shadowRadius, vDirectionalShadowCoord[ 0 ] );
      return nsSun( real, vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w );
    #else
      return nsShadeHere;
    #endif
  }
  // Sierra Water: exact unpolarized dielectric Fresnel (n = 1.333)
  float fresnelOf( float v ) {
    v = clamp( v, 0.0, 1.0 ); float t = sqrt( 0.43722 + 0.56278 * v * v );
    float rs = ( v - 1.333 * t ) / ( v + 1.333 * t ), rp = ( t - 1.333 * v ) / ( t + 1.333 * v );
    return 0.5 * ( rs * rs + rp * rp );
  }
  // the sky in the water (after Sierra Water's, without the crowns over it: here the sky is open)
  vec3 skyIn( vec3 R ) {
    vec3 d = normalize( vec3( R.x, max( R.y, 0.01 ), R.z ) ); float h = d.y, s = max( dot( d, uNsSunDir ), 0.0 );
    vec3 sky = mix( vec3( 0.27, 0.53, 0.98 ), vec3( 0.075, 0.215, 0.60 ), pow( clamp( h, 0.0, 1.0 ), 0.55 ) );
    sky += vec3( 1.0, 0.86, 0.64 ) * ( 0.28 * pow( s, 6.0 ) + 0.65 * pow( s, 48.0 ) ) * smoothstep( 0.0, 0.15, h );
    return mix( sky, nsHazeColor( d ), 0.85 * exp( - max( h, 0.0 ) * 9.0 ) );
  }
  // directed-ocean: the face's normal from the cascades' own (a sum of their tilts), flat where the water is shallow; and their foam
  vec4 oceanDetail( vec2 q ) {
    float n = float( OCEAN_N );
    vec4 s0 = texture2D( uOceanDetail0, q / uOceanLengths.x + 0.5 / n ), s1 = texture2D( uOceanDetail1, q / uOceanLengths.y + 0.5 / n );
    vec3 N = vec3( 0.0, 1.0, 0.0 ) + ( normalize( s0.xyz ) - vec3( 0.0, 1.0, 0.0 ) ) + ( normalize( s1.xyz ) - vec3( 0.0, 1.0, 0.0 ) );
    float foam = max( s0.w, s1.w );
    #if OCEAN_BANDS > 2
      vec4 s2 = texture2D( uOceanDetail2, q / uOceanLengths.z + 0.5 / n );
      N += normalize( s2.xyz ) - vec3( 0.0, 1.0, 0.0 ); foam = max( foam, s2.w );
    #endif
    float damp = seaDamp( vDeep.x );
    return vec4( normalize( mix( vec3( 0.0, 1.0, 0.0 ), normalize( N ), damp ) ), foam * damp );
  }

  void main() {
    vec3 V = normalize( cameraPosition - vWorld );
    float dist = distance( cameraPosition, vWorld ), d = max( vDeep.x, 0.0 );
    if ( vDeep.x < -0.05 ) discard; // over dry ground
    vec4 detail = oceanDetail( vQ );
    vec3 N = detail.xyz;
    float sun = sunHere();
    vec3 col; float alpha;
    if ( gl_FrontFacing ) {
      float F = fresnelOf( dot( V, N ) );
      // ---- through the water: the bed seen through it (the page drew it, with the light the water left it), and the light the water
      // itself sends back: deep blue-green out at sea, turquoise over sand (directed-ocean's colours, its Beer-Lambert falloff)
      float path = d * ( 1.0 + 1.0 / max( V.y, 0.3 ) );
      float T = exp( - path * 0.085 );
      float shallow = exp( - 0.16 * d ) * ( 1.0 - smoothstep( 0.0, 18.0, d ) );
      vec3 deep = vec3( 0.0052, 0.042, 0.056 ), turquoise = vec3( 0.0103, 0.341, 0.305 );
      vec3 body = mix( deep, turquoise * 0.55, clamp( shallow * 1.05, 0.0, 1.0 ) ) * ( 0.6 + 0.4 * sun ) * ( 0.75 + 0.5 * nsOpen ) * 0.8;
      body += vec3( 0.0, 0.05, 0.045 ) * pow( max( dot( - V, uNsSunDir ), 0.0 ), 4.0 ) * clamp( vH * 2.0 + 0.3, 0.0, 1.0 ) * sun; // light through the crests
      vec3 sky = skyIn( reflect( - V, N ) );
      // ---- the sun on it: a sharp highlight, wider with the distance
      vec3 Hs = normalize( V + uNsSunDir ); float nh = max( dot( N, Hs ), 0.0 );
      float rough = 0.012 + 0.03 * smoothstep( 10.0, 400.0, dist ), aa = rough * rough;
      float dn = 1.0 - nh * nh * ( 1.0 - aa ), D = aa / ( 3.14159 * dn * dn );
      vec3 glint = uSunColor * min( uSeaLow > 0.5 ? 6.0 : 30.0, D * 0.25 ) * fresnelOf( max( dot( Hs, V ), 0.0 ) ) * smoothstep( 0.0, 0.1, uNsSunDir.y ) * sun;
      // ---- foam (directed-ocean's compositeFoam): whitecaps where the face folds, a surf line on the beach, and here also the wash
      // where the waves meet rock (the nearer dry ground, the more; the higher the wave there, the more)
      vec2 drift = uSeaWind * uSeaT * 0.035;
      float macroWeb = texture2D( uSeaFoam, vQ / 22.0 - drift ).r;
      vec2 fineUV = vec2( vQ.x * 0.866 - vQ.y * 0.5, vQ.x * 0.5 + vQ.y * 0.866 ) / 7.5 - drift * 1.6;
      float fineBubbles = texture2D( uSeaFoam, fineUV ).g;
      float pattern = clamp( macroWeb * 0.56 + fineBubbles * 0.56, 0.0, 1.0 );
      float crestRaw = smoothstep( 0.11, 0.56, detail.w );
      float crestFoam = crestRaw * smoothstep( 0.15, 0.62, pattern + crestRaw * 0.48 );
      float surf = 0.76 + 0.24 * sin( d * 5.5 - uSeaT * 2.6 + macroWeb * 3.2 );
      float band = ( 1.0 - smoothstep( 0.05, 1.9, d ) ) * surf;
      float wave = smoothstep( -0.25, 0.35, vH / max( 0.25 * uSeaHs, 0.05 ) );
      float rock = ( 1.0 - smoothstep( 0.0, 2.5 + 3.0 * min( uSeaHs, 2.5 ), vDeep.y + ( macroWeb - 0.5 ) * 2.5 ) ) * ( 0.45 + 0.75 * wave ) * smoothstep( 0.2, 1.2, d );
      float shoreFoam = max( band, rock ) * smoothstep( 0.16, 0.62, pattern + max( band, rock ) * 0.52 );
      float foam = clamp( max( crestFoam, shoreFoam ), 0.0, 1.0 ) * ( 1.0 - smoothstep( 150.0, 600.0, dist ) );
      vec3 foamCol = ( uSunColor * 0.12 * sun + nsSkyOn( vec3( 0.0, 1.0, 0.0 ) ) ) * vec3( 0.9, 0.95, 0.95 );
      // what is seen: the bed through the water, the water's own light, the sky and the sun on the face (blended over the bed below)
      alpha = 1.0 - T * ( 1.0 - F );
      col = ( body * ( 1.0 - T ) * ( 1.0 - F ) + sky * F ) / max( alpha, 1e-3 ) + glint / max( alpha, 0.2 );
      col = mix( col, foamCol, foam ); alpha = max( alpha, foam * 0.92 );
      alpha *= smoothstep( -0.05, 0.08, vDeep.x );
    } else {
      // ---- from under the water: the sky through a window overhead, a mirror of the deep around it, the edge of the window bright
      vec3 up = - V; float c = up.y + ( N.x * up.x + N.z * up.z ) * 0.5;
      float win = smoothstep( 0.62, 0.7, c );
      vec3 Ru = refract( up, - N, 1.333 );
      vec3 through = skyIn( length( Ru ) > 0.0 ? Ru : up ) * 1.4;
      vec3 mirror = vec3( 0.006, 0.04, 0.055 ) * ( 0.6 + 0.4 * sun );
      col = mix( mirror, through, win ) + vec3( 0.1, 0.25, 0.25 ) * ( 1.0 - abs( win * 2.0 - 1.0 ) ) * 0.4 * sun;
      col = mix( col, vec3( 0.75, 0.85, 0.85 ) * ( 0.4 + 0.6 * sun ), smoothstep( 0.3, 0.8, detail.w ) * 0.5 ); // foam seen from below
      alpha = 1.0;
    }
    #if defined( USE_FOG ) && defined( FOG_EXP2 )
      if ( uNsFog.w + uNsFog.x > 0.0 ) col = mix( col, nsHazeColor( normalize( vNsRay ) ), nsHazeAmount( vNsRay ) );
      else col = mix( col, fogColor, 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth ) );
    #endif
    gl_FragColor = vec4( col, alpha );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Rings round the camera, close together near it (0.35 m) and ever wider out to the horizon. aStep: the spacing at each ring (m), so
// the vertex shader reads the waves as blurred as the sheet can show them.
function sheet(tier) {
  const seg = tier === 'low' ? 128 : tier === 'med' ? 224 : 288,
    radii = [0],
    steps = [0.35];
  let r = 0,
    step = tier === 'low' ? 0.6 : 0.35;
  while (r < 9000) {
    r += step;
    radii.push(r);
    steps.push(Math.max(step, (2 * Math.PI * r) / seg));
    step *= tier === 'low' ? 1.075 : 1.05;
  }
  const pos = [0, 0, 0],
    st = [steps[0]],
    idx = [];
  for (let i = 1; i < radii.length; i++)
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      pos.push(Math.cos(a) * radii[i], 0, Math.sin(a) * radii[i]);
      st.push(steps[i]);
    }
  for (let k = 0; k < seg; k++) idx.push(0, 1 + ((k + 1) % seg), 1 + k);
  for (let i = 1; i < radii.length - 1; i++)
    for (let k = 0; k < seg; k++) {
      const a = 1 + (i - 1) * seg + k,
        b = 1 + (i - 1) * seg + ((k + 1) % seg),
        c = a + seg,
        d = b + seg;
      idx.push(a, b, c, b, d, c);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aStep', new THREE.Float32BufferAttribute(st, 1));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9000);
  return geo;
}

let defined = false;
export function createSea(site, level, tier, renderer) {
  if (!defined) {
    defined = true;
    defineMaterial('sea', {
      type: 'shader',
      kind: 'world',
      transparent: true,
      depthWrite: false,
      fog: true,
      lights: true,
      shadow: 'receive',
    });
  }
  const M = seaDepthMap(site, level),
    B = M.B,
    map = new THREE.DataTexture(M.px, M.nx, M.nz, THREE.RGFormat, THREE.UnsignedByteType);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.unpackAlignment = 1; // rows of an odd number of bytes
  map.needsUpdate = true;
  map.name = 'sea depth';

  // ---- the waves: the spectrum of this tier, the sea in the weather, the GPU's patches and the CPU's copy of them
  const { spec, sea, pairsOf } = seaOfTier(tier);
  let wind = NaN, // the AllWeatherJS wind the sea was last set for
    setAt = -1e9;
  const setWeather = (speed, t, now = false) => {
    const W = seaInWeather(pairsOf, speed);
    sea.setPairs(W.pairs, t, { now, state: W.state, hs: W.hs });
    wind = speed;
    setAt = t;
  };
  setWeather(4.6, AIR.uNsTime.value, true);
  const waves = createOceanWaves(renderer, sea),
    surface = oceanSurface(sea);

  const foamTex = new THREE.TextureLoader().load(FOAM_URL);
  foamTex.wrapS = foamTex.wrapT = THREE.RepeatWrapping;
  foamTex.anisotropy = 4;
  foamTex.name = 'sea foam';
  const U = {
    ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog, THREE.UniformsLib.lights]),
    ...waves.uniforms,
    uSea: { value: level },
    uSeaDeep: { value: 40 },
    uSeaLow: { value: tier === 'low' ? 1 : 0 },
    uSeaHs: { value: sea.hs },
    uSeaDepth: { value: map },
    uSeaRect: { value: new THREE.Vector4(B.x0, B.z0, 1 / (B.x1 - B.x0), 1 / (B.z1 - B.z0)) },
    uSeaT: { value: 0 },
    uSeaWind: { value: new THREE.Vector2(0, -1) },
    uSeaFoam: { value: foamTex },
    uSunColor: { value: new THREE.Color(1, 0.9, 0.76) },
  };
  const mat = newMat('sea', { uniforms: U, vertexShader: VERT, fragmentShader: FRAG });
  mat.defines = { ...mat.defines, OCEAN_N: spec.size, OCEAN_BANDS: spec.bands };
  mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(sheet(tier), mat);
  mesh.name = 'sea';
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  const depth = (x, z) => level - site.groundAtWorld(x, z);
  // the face's height at a place over the still water (m), as the vertex shader draws it near the camera
  const height = (x, z, t = AIR.uNsTime.value) => surface.height(x, z, t, M.damp);
  let lastT = NaN;
  return {
    mesh,
    uniforms: mat.uniforms,
    depth,
    height,
    damp: M.damp,
    surface,
    waves,
    sea,
    get hs() {
      return sea.hs;
    },
    // the wind of the weather (AllWeatherJS m/s): the sea grows into the new state (not more often than every 2 s; small changes kept)
    setWeather(speed, now = false) {
      const t = AIR.uNsTime.value;
      if (now || (Math.abs(speed - wind) > 0.5 && t - setAt > 2)) setWeather(speed, t, now);
    },
    get wind() {
      return wind;
    },
    frame(sun, camera) {
      const t = AIR.uNsTime.value,
        dt = Number.isFinite(lastT) ? t - lastT : 0;
      if (t !== lastT) waves.update(t, dt);
      lastT = t;
      surface.tick(t);
      mat.uniforms.uSeaT.value = t;
      mat.uniforms.uSeaHs.value = sea.hs;
      const h = ((sea.state?.heading ?? 0) * Math.PI) / 180;
      mat.uniforms.uSeaWind.value.set(Math.sin(h), -Math.cos(h));
      if (camera) mesh.position.set(camera.position.x, 0, camera.position.z);
      if (sun) mat.uniforms.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity * 0.45);
    },
    dispose() {
      mesh.geometry.dispose();
      mat.dispose();
      map.dispose();
      foamTex.dispose();
      waves.dispose();
    },
  };
}
