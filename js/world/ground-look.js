// The ground of the default look: leaf litter, soil, moss, path, rock and grass, laid by the site's maps (ground-maps.js),
// the slope and the wet, with the LiDAR's own fine relief in the shading. One material per site; js/world/terrain.js owns it.
import * as THREE from 'three';
import { arrayTexture } from '../render/textures.js';
import { addShaderHook, injectAfter } from '../render/hooks.js';
import { newMat, restyle } from '../render/materials.js';
import { FLOOR, uniforms } from '../render/look-materials.js';

export async function loadGround() {
  [FLOOR.a.value, FLOOR.n.value] = await Promise.all([
    arrayTexture('assets/ground/floor-a.webp', { srgb: true }),
    arrayTexture('assets/ground/floor-n.webp'),
  ]);
  for (const r of ['terrain', 'terrainPhoto'])
    restyle(r, { type: 'standard', roughness: 1, metalness: 0, vertexColors: false, shadow: 'receive' });
}

// The wide changes of tone, for the ground and for the blades that stand on it (js/world/forest-floor.js), which must match it.
export const GROUND_TONE = `
float gH( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float gV( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( gH( i ), gH( i + vec2( 1, 0 ) ), f.x ), mix( gH( i + vec2( 0, 1 ) ), gH( i + 1.0 ), f.x ), f.y ); }
const mat2 TURN = mat2( 0.8253, 0.5646, -0.5646, 0.8253 ), WIDE = mat2( -0.2588, 0.9659, -0.9659, -0.2588 );
float gWide( vec2 p ) { return gV( p * 0.085 ) * 0.55 + gV( TURN * p * 0.193 + 9.0 ) * 0.45; }
vec3 gTone( vec2 p, float n1, vec3 tint, float share ) { return ( 0.80 + 0.42 * n1 * 0.6 + 0.42 * gV( WIDE * p * 0.027 + 5.0 ) * 0.4 ) * mix( vec3( 1.0 ), clamp( tint * 2.0, 0.45, 1.8 ), share ); }
// grass: lush and thin patches a few metres wide, others as wide as a house, some of them drying out
vec3 gMeadow( vec2 p ) {
  float a = smoothstep( 0.22, 0.78, gV( p * 0.052 + 3.0 ) * 0.55 + gV( TURN * p * 0.17 + 21.0 ) * 0.30 + gV( p * 0.61 ) * 0.15 ), b = smoothstep( 0.60, 0.92, gV( WIDE * p * 0.034 + 77.0 ) * 0.6 + gV( p * 0.23 + 13.0 ) * 0.4 );
  return mix( vec3( 0.58, 0.76, 0.70 ), vec3( 1.02, 1.10, 1.05 ), a ) * mix( vec3( 1.0 ), vec3( 1.26, 1.10, 0.95 ), b );
}`;

const PARS =
  GROUND_TONE +
  `
precision highp sampler2DArray;
uniform sampler2DArray uFloorA, uFloorN; uniform sampler2D uLie, uTint, uBrim; uniform vec4 uRect; varying vec3 vGround, vGeo;
// what one pixel needs to know before it looks at a layer: places, their change per pixel, and how the near and the far pattern mix
vec2 gP, gDx, gDy; float gFar, gTurn;
void gAdd( float layer, mat2 m, float s, vec2 off, float w, inout vec3 c, inout vec3 n ) {
  if ( w < 0.004 ) return; float calm = s < 0.2 ? 1.0 + 7.0 * smoothstep( 60.0, 220.0, length( cameraPosition - vGround ) ) : 1.0; vec2 uv = m * gP * s + off, dx = m * gDx * s * calm, dy = m * gDy * s * calm;   // from high up the pattern's repeat would show: it goes smooth
  c += w * textureGrad( uFloorA, vec3( uv, layer ), dx, dy ).rgb;
  vec3 t = textureGrad( uFloorN, vec3( uv, layer ), dx, dy ).rgb; vec2 q = ( t.xy * 2.0 - 1.0 ) * vec2( 1.0, -1.0 ); n += w * vec3( q * m, t.z );
}
// one layer: the pattern in two turnings that take turns over the ground, and a wider one that takes over with distance
// spots about four pixels wide at any distance, so that a lawn or a wood's floor is never a smooth wash: two sizes that take turns
float gGrain( vec2 p, float px, float least ) { float e = log2( max( px * 4.0, least ) ), i = floor( e ); return mix( gV( p * exp2( - i ) + i * 17.0 ), gV( p * exp2( - i - 1.0 ) + i * 17.0 + 17.0 ), e - i ) - 0.5; }
void gLayer( float layer, float s, float w, inout float total, inout vec3 col, inout vec3 nor ) {
  if ( w < 0.01 ) return; vec3 c = vec3( 0.0 ), n = vec3( 0.0 );
  gAdd( layer, mat2( 1.0 ), s, vec2( 0.0 ), ( 1.0 - gFar ) * ( 1.0 - gTurn ), c, n );
  gAdd( layer, TURN, s * 0.86, vec2( 0.37, 0.71 ), ( 1.0 - gFar ) * gTurn, c, n );
  gAdd( layer, WIDE, s * 0.29, vec2( 0.13, 0.42 ), gFar, c, n );
  w *= 0.25 + n.z * 1.5; w *= w;              // the high parts of a layer win where two meet
  col += w * c; nor += w * n; total += w;
}`;
const COLOUR = `
  vec2 gUv = ( vGround.xz - uRect.xy ) * uRect.zw; vec4 gLie = texture2D( uLie, gUv ), gTint = texture2D( uTint, gUv );
  vec3 gN; gN.xz = gLie.xy * 2.0 - 1.0; gN.y = sqrt( max( 0.05, 1.0 - dot( gN.xz, gN.xz ) ) );
  vec2 gOut = abs( gUv - 0.5 ); if ( max( gOut.x, gOut.y ) > 0.5 ) gN = vec3( 0.0, 1.0, 0.0 );
  gP = vGround.xz; gDx = dFdx( gP ); gDy = dFdy( gP ); float gD = length( cameraPosition - vGround );
  vec4 gSh = texture2D( uNsShadeMap, gUv ); vec2 gBrim = texture2D( uBrim, gUv ).rg; float gPx = sqrt( length( gDx ) * length( gDy ) ) + 1e-4;
  float n1 = gWide( gP ), n2 = gV( gP * 0.37 + 31.0 ), n3 = gV( gP * 1.9 + 7.0 ), n4 = gV( gP * 6.3 + 3.0 ), rough = ( n2 * 0.5 + n3 * 0.3 + n4 * 0.2 );
  gTurn = smoothstep( 0.42, 0.58, gV( gP * 0.31 + 57.0 ) * 0.7 + n3 * 0.3 ); gFar = smoothstep( 8.0, 42.0, gD );
  // seen from high up a step in the ground is a line two or three pixels wide: drawn as steep as it is it becomes a black zigzag, so from there it is a soft bank
  float steep = 1.0 - gN.y; nsStep = uNsHigh * max( smoothstep( 0.03, 0.14, gBrim.g ), smoothstep( 0.02, 0.10, steep ) ); steep = mix( steep, min( steep, gBrim.g ), nsStep );
  float water = ( gTint.a * 255.0 - 128.0 ) / 8.0, damp = smoothstep( -7.0, -0.4, water + ( n2 - 0.5 ) * 3.0 ), closed = gSh.g;
  float wPath = smoothstep( 0.22, 0.82, gLie.b + ( rough - 0.5 ) * 0.75 );
  float wGrass = smoothstep( 0.30, 0.72, gLie.a * 0.9 + ( 1.0 - closed ) * 0.62 - steep * 1.15 + ( rough - 0.5 ) * 0.7 ) * ( 1.0 - wPath );
  float wRock = smoothstep( 0.23, 0.36, steep + ( rough - 0.5 ) * 0.22 ) * ( 1.0 - wPath );
  float wMoss = smoothstep( 0.50, 0.78, n1 * 0.55 + n2 * 0.35 + damp * 0.42 + closed * 0.12 - steep * 0.5 + ( n3 - 0.5 ) * 0.3 ) * 0.9;
  float wSoil = smoothstep( 0.50, 0.74, gV( gP * 0.13 + 91.0 ) * 0.55 + n2 * 0.25 + steep * 1.5 + damp * 0.30 + ( n3 - 0.5 ) * 0.35 ) * 0.85;
  // above: metres over the water; bed: gravel in it and a hand's breadth up the shore
  float above = 1.0 - 2.0 * gBrim.r, bed = 1.0 - smoothstep( 0.02, 0.26, above + ( rough - 0.5 ) * 0.22 ); wPath = max( wPath, bed ); wGrass *= 1.0 - bed; wMoss *= ( 1.0 - bed ) * ( 1.0 - wPath );
  float rest = 1.0 - max( max( wPath, wGrass ), wRock ); wMoss *= rest; wSoil *= rest * ( 1.0 - wMoss ); float wLit = rest * ( 1.0 - wMoss ) * ( 1.0 - wSoil );
  float gW = 1e-4; vec3 gC = vec3( 0.0 ), gD3 = vec3( 0.0 );
  gLayer( 0.0, 0.36, wLit, gW, gC, gD3 ); gC *= vec3( 0.80, 0.93, 1.30 ); { vec3 p = vec3( 0.0 ); float w = 1e-4; gLayer( 1.0, 0.62, wSoil, w, p, gD3 ); gC += p * 1.4; gW += w; } gLayer( 2.0, 0.40, wMoss, gW, gC, gD3 );
  { vec3 p = vec3( 0.0 ); float w = 1e-4; gLayer( 3.0, 0.36, wPath, w, p, gD3 ); gC += p * vec3( 0.74, 0.97, 1.12 ); gW += w; } gLayer( 4.0, 0.46, wRock, gW, gC, gD3 ); gLayer( 5.0, 0.55, wGrass, gW, gC, gD3 );
  gC /= gW; gD3 /= gW; float lawn = wGrass / max( wGrass + wLit + wSoil + wMoss + wPath + wRock, 1e-3 );
  if ( lawn > 0.01 ) { gC = mix( gC, textureLod( uFloorA, vec3( gP * 0.55, 5.0 ), 5.5 ).rgb, 0.55 * lawn ) * mix( vec3( 1.0 ), gMeadow( gP ), lawn ); }   // the blades that stand on it make the pattern, not the picture
  // steep banks: earth and stone laid on from the side, or the picture would be drawn out into streaks
  vec3 gG = normalize( vGeo ), gSide = vec3( 0.0 ), gGx = dFdx( vGround ), gGy = dFdy( vGround ); float gLump = 0.5, cliff = smoothstep( 0.09, 0.26, gBrim.g + ( rough - 0.5 ) * 0.10 );   // told by the map, not by the triangles one would see
  if ( cliff > 0.0 ) {
    vec2 k = gG.xz * gG.xz + 1e-4; k /= k.x + k.y; float stone = smoothstep( 0.52, 0.72, gV( vec2( vGround.x + vGround.z, vGround.y * 2.2 ) * 0.9 ) * 0.6 + n3 * 0.4 ); vec2 a = vGround.zy, b = vGround.xy;
    vec2 ax = gGx.zy, ay = gGy.zy, bx = gGx.xy, by = gGy.xy;
    #define SIDE( T, q, qx, qy, S, L ) textureGrad( T, vec3( q * S, L ), qx * S, qy * S ).rgb
    vec3 c = mix( SIDE( uFloorA, a, ax, ay, 0.62, 1.0 ) * k.x + SIDE( uFloorA, b, bx, by, 0.62, 1.0 ) * k.y, SIDE( uFloorA, a, ax, ay, 0.46, 4.0 ) * k.x + SIDE( uFloorA, b, bx, by, 0.46, 4.0 ) * k.y, stone );
    c *= mix( vec3( 1.20, 1.24, 1.34 ), vec3( 0.80, 0.76, 0.68 ), stone );
    vec3 u = mix( SIDE( uFloorN, a, ax, ay, 0.62, 1.0 ), SIDE( uFloorN, a, ax, ay, 0.46, 4.0 ), stone ), v = mix( SIDE( uFloorN, b, bx, by, 0.62, 1.0 ), SIDE( uFloorN, b, bx, by, 0.46, 4.0 ), stone );
    // lumps a step wide and ledges where roots hold the earth: the light tells them, the ground itself is the map's
    #define LUMP( q ) ( gV( q * vec2( 0.9, 1.7 ) ) * 0.60 + gV( q * vec2( 2.6, 4.4 ) + 9.0 ) * 0.40 )
    float la = LUMP( a ), lb = LUMP( b ); gLump = la * k.x + lb * k.y; vec2 da = vec2( LUMP( a + vec2( 0.10, 0.0 ) ), LUMP( a + vec2( 0.0, 0.10 ) ) ) - la, db = vec2( LUMP( b + vec2( 0.10, 0.0 ) ), LUMP( b + vec2( 0.0, 0.10 ) ) ) - lb;
    gSide = vec3( 0.0, u.y - 0.5, u.x - 0.5 ) * k.x + vec3( v.x - 0.5, v.y - 0.5, 0.0 ) * k.y - ( vec3( 0.0, da.y, da.x ) * k.x + vec3( db.x, db.y, 0.0 ) * k.y ) * 0.9; gSide.y = max( gSide.y, - 0.22 );   // no lump hangs over so far that it goes black
    c *= 0.85 + 0.75 * gLump; float green = smoothstep( 0.50, 0.72, gLump * 0.55 + n3 * 0.25 + closed * 0.08 + gG.y * 0.22 ) * ( 1.0 - bed ); c = mix( c, textureGrad( uFloorA, vec3( gP * 0.4, 2.0 ), gDx * 0.4, gDy * 0.4 ).rgb * vec3( 1.0, 0.98, 0.95 ), green * 0.85 ); float hang = wMoss * 0.8; gC = mix( gC, c, cliff * ( 1.0 - hang ) ); gD3 = mix( gD3, vec3( 0.0, 0.0, u.z * k.x + v.z * k.y ), cliff );
  }
  gC *= 1.0 - 0.14 * nsStep;
  // farther off than plants are drawn the floor of a wood takes the colour of what grows on it; grass shows its tufts as grain
  float gSpot = gGrain( gP, gPx, 0.09 );
  { float far = smoothstep( 26.0, 95.0, gD ), wood = closed * ( 1.0 - wPath ) * ( 1.0 - lawn ) * far; gC = mix( gC, mix( vec3( 0.040, 0.052, 0.020 ), vec3( 0.085, 0.100, 0.034 ), clamp( n2 * 0.6 + n1 * 0.4 + gSpot * 0.8, 0.0, 1.0 ) ), 0.72 * wood ); }
  gC *= 1.0 + gSpot * mix( 0.45, 0.80, lawn ) * smoothstep( 4.0, 16.0, gD ) * ( 1.0 - bed );
  // wide changes of tone, the photo's tint (it shows treetops where the canopy is closed, so it counts less there), the wet edge
  gC *= gTone( gP, n1, gTint.rgb, mix( 0.55, 0.16, closed ) * ( 1.0 - bed ) );
  float wet = 1.0 - smoothstep( 0.0, 0.17, above + ( n3 - 0.5 ) * 0.10 + ( n4 - 0.5 ) * 0.05 ); gC *= 1.0 - 0.58 * wet;
  float gAo = mix( 0.62, 1.0, smoothstep( 0.1, 0.62, gD3.z ) );`;

export function groundMaterial(maps, photo = null) {
  const m = newMat(photo ? 'terrainPhoto' : 'terrain', photo ? { map: photo } : {});
  return addShaderHook(m, photo ? 'ns-ground-photo' : 'ns-ground', (sh) => {
    uniforms(sh, {
      uFloorA: FLOOR.a,
      uFloorN: FLOOR.n,
      uLie: { value: maps.lie },
      uTint: { value: maps.tint },
      uRect: { value: maps.rect },
      uBrim: maps.brim,
    });
    injectAfter(sh, 'vertex', 'common', 'varying vec3 vGround, vGeo;');
    injectAfter(
      sh,
      'vertex',
      'worldpos_vertex',
      'vGround = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vGeo = normal;',
    );
    injectAfter(sh, 'fragment', 'lights_pars_begin', PARS);
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      COLOUR +
        (photo
          ? '\n  { vec3 ph = mix( vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) ), diffuseColor.rgb, 0.66 ) * 1.35 + 0.02; float near = 1.0 - smoothstep( 6.0, 60.0, gD ); diffuseColor.rgb = ph * mix( vec3( 1.0 ), gC / max( dot( gC, vec3( 0.333 ) ), 0.02 ) * ( 0.6 + 0.8 * gD3.z ), 0.7 * near ); }'
          : '\n  diffuseColor.rgb = gC;') +
        '\n  diffuseColor.rgb *= mix( 1.0, gAo, mix( 0.75, 0.4, lawn ) );',
    );
    injectAfter(sh, 'fragment', 'roughnessmap_fragment', 'roughnessFactor = mix( 0.96, 0.34, wet );');
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      `{ float k = mix( 1.15, 0.45, gFar ) * ( 1.0 - 0.5 * wGrass ); gN = normalize( vec3( gN.x + gD3.x * k, gN.y, gN.z + gD3.y * k ) ); if ( cliff > 0.0 ) gN = normalize( mix( gN, gG + gSide * 1.5, cliff * ( 1.0 - nsStep ) ) ); gN = normalize( mix( gN, vec3( gN.x * 0.35, 1.0, gN.z * 0.35 ), nsStep ) ); normal = normalize( ( viewMatrix * vec4( gN, 0.0 ) ).xyz ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'lights_physical_fragment',
      'material.specularColor *= mix( 0.45, 1.0, wet ); material.specularColorBlended = material.specularColor; material.specularF90 = mix( 0.15, 1.0, wet );',
    ); // dry ground has no sheen
    injectAfter(sh, 'fragment', 'lights_fragment_end', 'reflectedLight.indirectDiffuse *= gAo;');
  });
}
