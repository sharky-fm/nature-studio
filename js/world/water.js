// Creek and pond of the default look: a thin sheet over the bed, made from the bundle's water mask and the creek's
// levels. The bed is the app's own ground, coloured wet by js/world/ground-look.js; the sheet adds depth, ripples that run
// with the water, the sky in it and the sun on it. One draw call. Sites without water get nothing.
// Where the sheet lies and why: js/world/creek/level.js. maps.setBrim() keeps how deep the water stands over the drawn ground, every
// half metre: the sheet fades, foams and ripples by it, and the ground is wet by it, so the two always meet on one line.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../render/hooks.js';
import { uniforms } from '../render/look-materials.js';
import { defineMaterial, newMat } from '../render/materials.js';
import { creekLevel, FALL } from './creek/level.js';

let defined = false;
export async function buildWater(site) {
  const { maps } = site,
    L = await creekLevel(site.bundle, site.groundAtWorld);
  if (!L) return null;
  const { g, S, nx, nz, N, Y, gr, fl, shift: sh } = L;
  // ---- the mesh
  const id = new Int32Array(N).fill(-1),
    pos = [],
    flow = [],
    idx = [];
  for (let i = 0; i < N; i++)
    if (!Number.isNaN(Y[i])) {
      id[i] = pos.length / 3;
      pos.push(g.x0 + (i % nx) * S * g.step + sh.dx, Y[i], g.z0 + ((i / nx) | 0) * S * g.step + sh.dz);
      flow.push(fl[i * 2], fl[i * 2 + 1]);
    }
  for (let r = 0; r < nz - 1; r++)
    for (let c = 0; c < nx - 1; c++) {
      const a = r * nx + c,
        q = [a, a + 1, a + nx, a + nx + 1];
      if (
        q.some((i) => id[i] < 0) ||
        q.every((i) => Y[i] < gr[i] - 0.12) ||
        Math.max(...q.map((i) => Y[i])) - Math.min(...q.map((i) => Y[i])) > FALL
      )
        continue;
      const [A, B, D, E] = q.map((i) => id[i]);
      idx.push(A, D, B, B, D, E);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // ---- how deep it stands over the drawn ground, for the places of the fine grid
  maps.setBrim((c, r) => {
    const y = L.on(c, r);
    return Number.isNaN(y) ? -1 : y - site.groundAtWorld(g.x0 + c * g.step + sh.dx, g.z0 + r * g.step + sh.dz);
  });
  if (!defined) {
    defined = true;
    defineMaterial('water', {
      type: 'standard',
      color: 0xffffff,
      roughness: 0.12,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      shadow: 'receive',
    });
  }
  const mesh = new THREE.Mesh(geo, waterMaterial(maps));
  mesh.name = 'water';
  mesh.userData.level = L;
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  mesh.renderOrder = 1;
  return mesh;
}

function waterMaterial(maps) {
  return addShaderHook(newMat('water'), 'ns-water', (sh) => {
    uniforms(sh, { uTint: { value: maps.tint }, uRect: { value: maps.rect }, uBrim: maps.brim });
    injectAfter(sh, 'vertex', 'common', 'attribute vec2 flow; varying vec2 vFlow; varying vec3 vAt;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'vFlow = flow; vAt = position;');
    injectAfter(
      sh,
      'fragment',
      'lights_pars_begin',
      `
      uniform sampler2D uTint, uBrim; uniform vec4 uRect; varying vec2 vFlow; varying vec3 vAt; float wOwn = 0.0;   // 1: the creek makes its own ripples (js/world/creek/water-look.js)
      float wB( vec2 p ) { vec2 i = floor( p ), f = p - i; f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ); return mix( mix( nsHash( i ), nsHash( i + vec2( 1, 0 ) ), f.x ), mix( nsHash( i + vec2( 0, 1 ) ), nsHash( i + 1.0 ), f.x ), f.y ); }
      float wH( vec2 p ) { return wB( p ) * 0.62 + wB( mat2( 0.8, 0.6, -0.6, 0.8 ) * p * 2.03 + 4.7 ) * 0.28 + wB( mat2( 0.6, -0.8, 0.8, 0.6 ) * p * 4.1 + 1.3 ) * 0.10; }
      // ripples stretched along the stream and carried by it, in two beats that fade into each other
      float wRip( vec2 p, vec2 f ) { float v = length( f ) * 0.55; f = v > 0.0 ? f / length( f ) : vec2( 1.0, 0.0 ); vec2 q = vec2( dot( p, f ) * 1.5, dot( p, vec2( - f.y, f.x ) ) * 2.1 );
        float t = uNsTime * 0.45, a = fract( t ), b = fract( t + 0.5 ); return mix( wH( q - vec2( a * v * 3.0, 0.0 ) + floor( t ) * 3.7 ), wH( q - vec2( b * v * 3.0, 0.0 ) + floor( t + 0.5 ) * 5.1 ), abs( 2.0 * a - 1.0 ) ) + 0.35 * wB( p * 1.1 + uNsTime * vec2( 0.16, 0.11 ) ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `
      vec2 wUv = ( vAt.xz - uRect.xy ) * uRect.zw; float wS = ( texture2D( uTint, wUv ).a * 255.0 - 128.0 ) / 8.0, wD = distance( cameraPosition, vAt ), wH0 = texture2D( uBrim, wUv ).r * 2.0 - 1.0;
      float wN = nsBlob( vAt.xz * 3.1 ) * 0.6 + nsBlob( vAt.xz * 8.3 + 4.0 ) * 0.4, wet = wH0 + ( wN - 0.5 ) * 0.07 + ( nsBlob( vAt.xz * 0.9 + 11.0 ) - 0.5 ) * 0.09; if ( wet < 0.0 ) discard;
      float deep = 1.0 - exp( - ( max( wH0, 0.0 ) * 1.6 + max( wS, 0.0 ) * 0.34 ) );
      diffuseColor.rgb = mix( vec3( 0.018, 0.020, 0.012 ), vec3( 0.008, 0.015, 0.011 ), deep );
      float wEdge = smoothstep( 0.0, 0.055, wet ); diffuseColor.a = wEdge * mix( 0.30, 0.92, deep );
      // a thin broken line where the water laps at the ground
      float wLap = wet + 0.012 * sin( uNsTime * 1.3 + vAt.x * 1.7 + vAt.z * 2.3 ), wFoam = smoothstep( 0.0, 0.010, wLap ) * ( 1.0 - smoothstep( 0.014, 0.040, wLap ) ) * smoothstep( 0.42, 0.70, nsBlob( vAt.xz * 5.0 - vFlow * uNsTime * 0.25 ) );
      wFoam *= 0.42 * ( 1.0 - smoothstep( 14.0, 40.0, wD ) ) * ( 1.0 - smoothstep( 0.3, 1.2, wS ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.46, 0.47, 0.40 ), wFoam ); diffuseColor.a = max( diffuseColor.a, wFoam * 0.8 );`,
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      `if ( wOwn < 0.5 ) { float e = 0.05 + wD * 0.004, k = 0.055 * ( 1.0 - smoothstep( 25.0, 140.0, wD ) * 0.8 ), h = wRip( vAt.xz, vFlow );
      vec2 d = vec2( wRip( vAt.xz + vec2( e, 0.0 ), vFlow ) - h, wRip( vAt.xz + vec2( 0.0, e ), vFlow ) - h ) / e; normal = normalize( ( viewMatrix * vec4( normalize( vec3( - d.x * k, 1.0, - d.y * k ) ), 0.0 ) ).xyz ); }`,
    );
    // what it mirrors: the sky picture knows no trees, so the canopy's height (the shade map) is asked where the mirrored ray
    // goes, near and farther off, and where crowns stand in the way the water is dark green
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_maps',
      `#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
      { vec3 r = reflect( normalize( vAt - cameraPosition ), normalize( normal * mat3( viewMatrix ) ) ); r.y = abs( r.y ); float l = max( length( r.xz ), 1e-3 ), up = r.y / l; vec2 d = r.xz / l, q0 = vec2( atan( d.y, d.x ) * 9.0, up * 6.0 ); float block = 0.0;
        for ( int i = 0; i < 2; i ++ ) { float s = i == 0 ? 9.0 : 24.0; vec4 t = texture2D( uNsShadeMap, ( vAt.xz + d * s - uNsShadeRect.xy ) * uNsShadeRect.zw ); float top = t.b * 50.0 * smoothstep( 0.1, 0.5, t.g ) + t.a * uNsShadeGround.y + uNsShadeGround.x - vAt.y; block = max( block, 1.0 - smoothstep( 0.55, 1.15, up * s / max( top, 0.5 ) + ( nsBlob( q0 ) - 0.5 ) * 0.5 ) ); }
        block *= 1.0 - 0.85 * smoothstep( 0.60, 0.80, nsBlob( q0 * 3.1 + 7.0 ) ) * smoothstep( 0.1, 0.5, up );   // sky through the gaps of the crowns
        if ( uNsShadeRect.z > 0.0 ) radiance = mix( radiance, mix( vec3( 0.028, 0.036, 0.020 ), vec3( 0.26, 0.33, 0.12 ), smoothstep( 0.42, 0.80, nsBlob( q0 * 1.6 ) * 0.4 + nsBlob( q0 * vec2( 5.5, 2.6 ) + 3.0 ) * 0.3 + up * 0.42 ) ), block * 0.88 ); }
      #endif`,
    );
    // the sheet is clear, but what it mirrors is not: the shinier a spot, the less of the bed shows
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_end',
      'float wShine = dot( reflectedLight.directSpecular + reflectedLight.indirectSpecular, vec3( 0.333 ) ); diffuseColor.a = clamp( diffuseColor.a + ( 1.0 - diffuseColor.a ) * smoothstep( 0.0, 0.5, wShine ) * wEdge * ( 1.0 - wFoam ), 0.0, 1.0 ); reflectedLight.directSpecular = min( reflectedLight.directSpecular, vec3( 14.0 ) );',
    );
  });
}
