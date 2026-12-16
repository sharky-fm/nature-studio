// The GLSL of the close trees: what is drawn of wood (WOOD), leaves (LEAF), twigs (TWIGS) and acorns (NUT), with one light for all of them (LIGHT).
import { HAZE_GLSL } from '../../render/air.js';
import { WIND_GLSL } from '../../render/look-materials.js';

// ---------------------------------------------------------------- for all
// where everything is moved: wind, what pushes through (uPush: place and reach; uPushBy: how strong, how it swings back), and out of the line from the lens to him
export const MOVE = /* glsl */ `
  uniform vec3 uEye, uFocus; uniform vec4 uPush[ 6 ], uSee, uShake[ 2 ]; uniform float uPushBy[ 6 ]; uniform vec2 uShakeT; ${WIND_GLSL}   // uShake: where he landed, how hard; uShakeT: how long ago
  // what a landing does there, -1 .. 1: down first, then it rings on, each place a little faster or slower than the next one
  float ringing( vec3 p ) { float s = 0.0; for ( int i = 0; i < 2; i ++ ) if ( uShake[ i ].w > 0.0 ) { float t = uShakeT[ i ], l = distance( p, uShake[ i ].xyz ); t -= l * 0.05; if ( t > 0.0 ) s -= uShake[ i ].w * exp( - 2.3 * t - 1.1 * l ) * sin( t * ( 25.0 + 4.0 * sin( p.x * 1.9 + p.z * 2.3 ) ) ); } return s; }
  vec3 bendAt( vec3 p, float flex ) {   // how far a place that can swing \`flex\` metres is from where it grew; the same for a twig and for what sits on it
    if ( flex <= 0.0 ) return vec3( 0.0 ); vec3 d = nsWindAt( p, flex );
    for ( int i = 0; i < 6; i ++ ) { float s = uPushBy[ i ]; if ( s == 0.0 ) continue; vec3 r = p - uPush[ i ].xyz; float l = length( r ), k = uPush[ i ].w; if ( l < k ) { float f = 1.0 - l / k; d += r / max( l, 0.02 ) * f * f * s * min( flex * 1.6, 0.10 ); } }
    float s = ringing( p ) * min( flex * 1.2, 0.08 ); d += vec3( 0.16 * sin( p.z * 3.0 ), 1.0, 0.16 * sin( p.x * 3.0 ) ) * s * 1.15;
    return d;
  }
  // 1 = in the way of the lens
  float inTheWay( vec3 p ) { if ( uSee.w <= 0.0 ) return 0.0; vec3 s = uFocus - uEye, r = p - uEye; float q = dot( s, s ), t = dot( r, s ) / max( q, 1e-4 ); if ( t > 0.93 ) return 0.0; float d = distance( r, s * max( t, 0.0 ) ); return 1.0 - smoothstep( uSee.w * 0.45, uSee.w, d * ( 1.0 + 0.5 * max( t, 0.0 ) ) ); }`;

// sun, sky, shade: the near shadow map, and the shade of the whole crown as a block of numbers
export const LIGHT = /* glsl */ `
  precision highp sampler3D; precision highp sampler2DShadow;
  uniform vec3 uSun, uShadeAt, uShadeSize; uniform sampler3D uShade, uNoise; uniform sampler2DShadow uNear; uniform mat4 uNearMatrix; uniform vec4 uNearBox; uniform vec3 uNsSky[ 6 ]; uniform float uOutside, uFogMore;
  vec3 nsSkyOn( vec3 n ) { vec3 q = n * n; return ( 1.0 + uNsSkyLight ) * ( q.x * uNsSky[ n.x < 0.0 ? 1 : 0 ] + q.y * uNsSky[ n.y < 0.0 ? 3 : 2 ] + q.z * uNsSky[ n.z < 0.0 ? 5 : 4 ] ); }
  vec2 shadeAt( vec3 p ) { vec3 q = ( p - uShadeAt ) / uShadeSize; return q.y > 1.0 ? vec2( 1.0 ) : mix( vec2( 1.0 ), texture( uShade, q ).rg, step( 0.0, min( min( q.x, q.z ), min( 1.0 - q.x, 1.0 - q.z ) ) ) ); }
  // flecks: what is left of the sun after a crown comes in round patches, the softer the farther the leaves are
  float fleck( vec3 p, float s ) {
    if ( s < 0.01 || s > 0.98 ) return s; vec3 r = normalize( vec3( uNsSunDir.z, 0.0, - uNsSunDir.x ) ), u = cross( uNsSunDir, r ); vec2 q = vec2( dot( p, r ), dot( p, u ) ); q += vec2( sin( uNsTime * 0.9 + q.y * 0.6 ), sin( uNsTime * 0.7 + q.x * 0.7 ) ) * 0.035;
    float n = texture( uNoise, vec3( q * 0.42, 0.37 ) ).r * 0.55 + texture( uNoise, vec3( q * 1.15 + 0.3, 0.71 ) ).r * 0.45; return smoothstep( - 0.10, 0.14, s * 0.94 - n + 0.02 );
  }
  // how much sun gets here: the near map inside its box; behind that, and everywhere else, the crown
  float sunAt( vec3 p, vec3 n, float soft ) {
    vec4 c = uNearMatrix * vec4( p + n * uNearBox.x, 1.0 ); vec3 q = c.xyz / c.w; vec2 e = min( q.xy, 1.0 - q.xy ); float in_ = q.z < 1.0 ? smoothstep( 0.0, 0.08, min( e.x, e.y ) ) : 0.0;
    float far = fleck( p, shadeAt( p + uNsSunDir * mix( 0.35, uNearBox.z, in_ ) ).r ); if ( in_ <= 0.0 || far <= 0.0 ) return far;
    float s = 0.0, w = uNearBox.y * soft; q.z -= uNearBox.w; s += texture( uNear, vec3( q.xy + vec2( - 0.94, - 0.40 ) * w, q.z ) ); s += texture( uNear, vec3( q.xy + vec2( 0.34, - 0.93 ) * w, q.z ) ); s += texture( uNear, vec3( q.xy + vec2( 0.94, 0.36 ) * w, q.z ) ); s += texture( uNear, vec3( q.xy + vec2( - 0.36, 0.92 ) * w, q.z ) ); s += texture( uNear, q );
    return far * mix( 1.0, s * 0.2, in_ );
  }
  ${HAZE_GLSL}
  vec3 air( vec3 col, vec3 p ) { vec3 r = p - cameraPosition; if ( uNsFog.w + uNsFog.x > 0.0 ) col = mix( col, nsHazeColor( normalize( r ) ), min( nsHazeAmount( r ), 1.0 ) ); return col; }
  void finish( vec3 col, vec3 p ) { gl_FragColor = vec4( air( col, p ), 1.0 ); }`;
const END = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';

// ---------------------------------------------------------------- wood
// the corners of the skin, four texels each (skin.js)
const FETCH = /* glsl */ `
  precision highp sampler3D; uniform sampler3D uNoise; uniform highp sampler2D uSkin; uniform vec3 uFocus; uniform vec2 uRelief; // uRelief: to where the bark stands out as a surface, how deep
  struct Corner { vec4 a, b, c, d; float e; };   // e: how badly the bark's picture fits there
  Corner corner( uint i ) { int k = int( i ) * 4; ivec2 p = ivec2( k & 2047, k >> 11 ); Corner o = Corner( texelFetch( uSkin, p, 0 ), texelFetch( uSkin, p + ivec2( 1, 0 ), 0 ), texelFetch( uSkin, p + ivec2( 2, 0 ), 0 ), texelFetch( uSkin, p + ivec2( 3, 0 ), 0 ), 0.0 ); float m = floor( o.c.w / 16.0 ); o.c.w -= m * 16.0; o.e = m / 15.0; return o; }
  vec3 open3( float f ) { uint u = uint( f ); return vec3( float( u >> 16 ), float( ( u >> 8 ) & 255u ), float( u & 255u ) ) / 127.5 - 1.0; }
  out vec4 vA, vB, vTa, vTb, vN; out vec3 vAt; out float vMisfit;   // vTa.w: share of A (1..0), above 1 bare wood; vTb.w: how far from him; vN.w: how closed in; vB.w its sky
`;
const BARK = /* glsl */ `
  uniform sampler2D uHeight; uniform sampler2D uSmooth; uniform vec4 uKind;   // which height; from what radius on the bark is old (metres: begins, done); how wide the picture is (metres)
  #ifdef KIND_TULIP
  #define PICK g
  #else
  #define PICK r
  #endif
  // 0..1: the zone of a joint, where the pictures of two limbs run in different directions, and wherever the picture is drawn out: there curled bark without a direction lies, and flatter
  float jointOf( float share, float misfit ) { return max( misfit, 1.0 - smoothstep( 0.10, 0.44, abs( min( share, 1.0 ) - 0.5 ) ) ); }
  // how deep the bark's cracks are on a limb r thick, metres
  float oldness( float r ) { return smoothstep( uKind.x, uKind.y, r ); }
  float reliefOf( float r ) { return min( uRelief.y, r * 0.085 ) * oldness( r ) + 0.0007 * smoothstep( 0.004, 0.02, r ); }
  // the bark's picture goes a whole number of times round a limb: twice as often on one twice as thick; between two steps both
  float wideOf( float r ) { return uKind.z * mix( 0.52, 1.0, smoothstep( 0.05, 0.42, r ) ); }   // ridges on a limb are finer than on the trunk
  vec3 stepsOf( float r, float wide ) { float l = log2( max( 1.0, 6.2832 * r / wide ) ), k = floor( l ), f = l - k; return vec3( exp2( k ), exp2( k + 1.0 ), smoothstep( 0.30, 0.70, f ) ); }
  // the same picture from another place of it in patches, so that nobody finds it again
  const vec2 OTHER = vec2( 0.37, 0.53 ); float other( vec3 p ) {
    #ifdef PLAIN
      return 0.0;
    #else
      return smoothstep( 0.45, 0.55, textureLod( uNoise, p * 0.9, 0.0 ).r );
    #endif
  }`;
export const WOOD_VERT = /* glsl */ `
  #include <common>
  ${FETCH} ${BARK}
  #ifdef PATCH
  in uvec4 aQuad; uniform float uGrid; uniform float uLod;
  float heightOf( vec4 q, vec3 at ) {   // as the pixels see it (heightAt), from the picture's level that fits the points of the patch
    float a = atan( q.y, q.x ) / 6.2832, old = oldness( q.w ), h = 0.0; vec3 n = stepsOf( q.w, wideOf( q.w ) ); float w = q.w * 6.2832 / n.x / 1024.0, lod = max( 0.0, log2( uLod / w ) );
    if ( old > 0.0 ) { float o = other( at ); vec2 u = vec2( a, q.z ) * n.x; float h0 = o < 1.0 ? textureLod( uHeight, u, lod ).PICK : 0.0; if ( o > 0.0 ) h0 = mix( h0, textureLod( uHeight, u + OTHER, lod ).PICK, o ); h = h0; if ( n.z > 0.0 ) { u *= 2.0; float h1 = o < 1.0 ? textureLod( uHeight, u, lod + 1.0 ).PICK : 0.0; if ( o > 0.0 ) h1 = mix( h1, textureLod( uHeight, u + OTHER, lod + 1.0 ).PICK, o ); h = mix( h0, h1, smoothstep( 0.35, 0.65, n.z + ( h1 - h0 ) * 0.25 * step( n.z, 0.999 ) ) ); } }
    vec3 m = stepsOf( q.w, 0.30 ); float s = textureLod( uSmooth, vec2( a, q.z ) * ( m.z > 0.5 ? m.y : m.x ), lod ).a; return mix( s, h, old );
  }
  #endif
  void main() {
    #ifdef PATCH
      Corner q0 = corner( aQuad.x ), q1 = corner( aQuad.y ), q2 = corner( aQuad.z ), q3 = corner( aQuad.w ); int n = int( uGrid ) + 1; vec2 s = vec2( float( gl_VertexID % n ), float( gl_VertexID / n ) ) / uGrid; vec4 w = vec4( ( 1.0 - s.x ) * ( 1.0 - s.y ), s.x * ( 1.0 - s.y ), ( 1.0 - s.x ) * s.y, s.x * s.y );
      vec4 a = q0.a * w.x + q1.a * w.y + q2.a * w.z + q3.a * w.w, b = q0.b * w.x + q1.b * w.y + q2.b * w.z + q3.b * w.w, c = q0.c * w.x + q1.c * w.y + q2.c * w.z + q3.c * w.w;
      vec3 n0 = open3( q0.d.x ), n1 = open3( q1.d.x ), n2 = open3( q2.d.x ), n3 = open3( q3.d.x ), N = normalize( n0 * w.x + n1 * w.y + n2 * w.z + n3 * w.w ), Ta = open3( q0.d.y ) * w.x + open3( q1.d.y ) * w.y + open3( q2.d.y ) * w.z + open3( q3.d.y ) * w.w, Tb = open3( q0.d.z ) * w.x + open3( q1.d.z ) * w.y + open3( q2.d.z ) * w.z + open3( q3.d.z ) * w.w, li = open3( q0.d.w ) * w.x + open3( q1.d.w ) * w.y + open3( q2.d.w ) * w.z + open3( q3.d.w ) * w.w;
      float misfit = dot( vec4( q0.e, q1.e, q2.e, q3.e ), w ); vec3 p = a.xyz, r = - ( w.x * dot( p - q0.a.xyz, n0 ) * n0 + w.y * dot( p - q1.a.xyz, n1 ) * n1 + w.z * dot( p - q2.a.xyz, n2 ) * n2 + w.w * dot( p - q3.a.xyz, n3 ) * n3 ); float away = distance( p, uFocus ), near = 1.0 - smoothstep( uRelief.x * 0.62, uRelief.x * 0.97, away ); p += r * 0.72;   // round between the corners
    #else
      Corner q = corner( uint( gl_VertexID ) ); float misfit = q.e; vec4 a = q.a, b = q.b, c = q.c; vec3 N = open3( q.d.x ), Ta = open3( q.d.y ), Tb = open3( q.d.z ), li = open3( q.d.w ), p = a.xyz; float away = distance( p, uFocus ), near = 1.0 - smoothstep( uRelief.x * 0.62, uRelief.x * 0.97, away );
    #endif
    vA = vec4( b.xy, a.w, b.z ); vB = vec4( c.xy, b.w, c.z ); vTa = vec4( Ta, c.w ); vTb = vec4( Tb, away ); li = li * 0.5 + 0.5; vN = vec4( N, li.x ); vMisfit = misfit;
    float share = min( c.w, 1.0 ), deep = mix( reliefOf( c.z ), reliefOf( b.z ), share ) * ( 1.0 - clamp( c.w - 1.0, 0.0, 1.0 ) ) * near * ( 1.0 - 0.7 * jointOf( c.w, misfit ) );
    #ifdef PATCH
      float h = share > 0.02 ? heightOf( vA, a.xyz ) : 0.0; if ( share < 0.98 ) { float g = heightOf( vB, a.xyz ); h = mix( g, h, smoothstep( 0.3, 0.7, share + ( h - g ) * 0.35 * step( 0.02, share ) ) ); } p -= N * deep * ( 1.0 - h );
    #else
      p -= N * ( deep * 1.05 + ( 0.0015 + b.z * 0.18 * step( b.z, 0.02 ) ) * near * step( 1e-5, uRelief.y ) );   // under the patches, for the hair cracks between them
    #endif
    vAt = p; gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
  }`;
export const WOOD_FRAG = /* glsl */ `
  #include <common>
  precision highp sampler2DArray; ${LIGHT} uniform vec2 uRelief; uniform vec3 uFocus; uniform float uGround; ${BARK}
  uniform sampler2DArray uBarkA, uBarkN, uFloorA; uniform vec3 uTint, uYoung; uniform vec4 uMoss;
  in vec4 vA, vB, vTa, vTb, vN; in vec3 vAt; in float vMisfit;
  struct Wood { vec3 c; float h; vec2 n; float deep; vec4 uv; vec2 dx, dy; };   // colour, height, slope (round, along) in metres over metres, how deep, the picture's place for the little shadows
  float gOther = 0.0;
  void old( vec2 p, vec2 dx, vec2 dy, float n, inout vec4 ch, inout vec2 nn, float w ) {
    vec2 uv = p * n, gx = dx * n, gy = dy * n; vec4 q = vec4( 0.0 ); vec2 k = vec2( 0.0 );
    if ( gOther < 1.0 ) { q = vec4( textureGrad( uBarkA, vec3( uv, LAYER ), gx, gy ).rgb, textureGrad( uHeight, uv, gx, gy ).PICK ); k = textureGrad( uBarkN, vec3( uv, LAYER ), gx, gy ).rg * 2.0 - 1.0; }
    if ( gOther > 0.0 ) { uv += OTHER; q = mix( q, vec4( textureGrad( uBarkA, vec3( uv, LAYER ), gx, gy ).rgb, textureGrad( uHeight, uv, gx, gy ).PICK ), gOther ); k = mix( k, textureGrad( uBarkN, vec3( uv, LAYER ), gx, gy ).rg * 2.0 - 1.0, gOther ); }
    ch += q * w; nn += k * w; }
  Wood bark( vec4 q, vec3 T ) {
    Wood o; float i = 1.0 / max( dot( q.xy, q.xy ), 1e-6 ), a = atan( q.y, q.x ) / 6.2832; vec2 ex = dFdx( q.xy ), ey = dFdy( q.xy ), p = vec2( a, q.z ), dx = vec2( ( q.x * ex.y - q.y * ex.x ) * i / 6.2832, dFdx( q.z ) ), dy = vec2( ( q.x * ey.y - q.y * ey.x ) * i / 6.2832, dFdy( q.z ) );
    float r = q.w, od = oldness( r ), deep = reliefOf( r ); vec4 c = vec4( 0.0 ); vec2 n = vec2( 0.0 ); o.deep = deep; o.uv = vec4( 0.0 );
    if ( od > 0.01 ) { vec3 s = stepsOf( r, wideOf( r ) ); float w = s.z;
      float nigh = 1.0 - smoothstep( 0.14, 0.36, distance( vAt, cameraPosition ) ); if ( nigh > 0.0 ) { float k = max( 1.0, nigh * 2.6 / 1024.0 / max( 1e-7, max( length( dx ), length( dy ) ) * s.x ) ); dx *= k; dy *= k; }   // nearer than the photograph was taken its grain turns into blots: softer there
      vec2 off = OTHER * step( 0.5, gOther ); if ( w > 0.0 && w < 1.0 ) { float h0 = textureGrad( uHeight, p * s.x + off, dx * s.x, dy * s.x ).PICK, h1 = textureGrad( uHeight, p * s.y + off, dx * s.y, dy * s.y ).PICK; w = smoothstep( 0.35, 0.65, w + ( h1 - h0 ) * 0.25 ); }
      if ( w < 0.99 ) old( p, dx, dy, s.x, c, n, 1.0 - w ); if ( w > 0.01 ) old( p, dx, dy, s.y, c, n, w ); float m = w > 0.5 ? s.y : s.x; o.uv = vec4( p * m + off, 6.2832 * r / m, 0.0 ); o.dx = dx * m; o.dy = dy * m; c.rgb *= uTint; n *= mix( 1.3, 0.85, 1.0 - smoothstep( 0.2, 0.6, distance( vAt, cameraPosition ) ) );
      float close = ( 1.0 - smoothstep( 0.25, 0.75, distance( vAt, cameraPosition ) ) ) * smoothstep( 0.05, 0.24, distance( vAt, cameraPosition ) ); if ( close > 0.0 ) { vec2 u = o.uv.xy * 4.7; vec3 f = textureGrad( uBarkA, vec3( u, LAYER ), o.dx * 4.7, o.dy * 4.7 ).rgb; c.rgb *= mix( 1.0, 0.62 + 2.1 * dot( f, vec3( 0.33 ) ), close * 0.42 ); n += ( textureGrad( uBarkN, vec3( u, LAYER ), o.dx * 4.7, o.dy * 4.7 ).rg * 2.0 - 1.0 ) * 0.10 * close; } }   // finer grain from nearer than the picture was taken
    if ( od < 0.99 ) { vec3 s = stepsOf( r, 0.30 ); float m = s.z > 0.5 ? s.y : s.x; vec2 uv = p * m, gx = dx * m, gy = dy * m; vec4 y = textureGrad( uSmooth, uv, gx, gy ); float e = 1.5 / 1024.0, hx = textureGrad( uSmooth, uv + vec2( e, 0.0 ), gx, gy ).a - y.a, hy = textureGrad( uSmooth, uv + vec2( 0.0, e ), gx, gy ).a - y.a; y.rgb *= uYoung;
      #ifdef KIND_BEECH
        y.rgb = mix( uYoung * 0.185, y.rgb, 0.28 ); hx *= 0.4; hy *= 0.4;   // an even grey skin: the picture's clouds and wrinkles only just
      #endif

      float f = od <= 0.0 ? 0.0 : smoothstep( 0.35, 0.65, od + ( c.a - y.a ) * 0.3 * step( 0.01, od ) ); c = mix( y, c, f ); n = mix( - vec2( hx, hy ) * 2.6, n, f ); if ( o.uv.z == 0.0 ) { o.uv = vec4( uv, 6.2832 * r / m, 1.0 ); o.dx = gx; o.dy = gy; } }
    o.c = c.rgb; o.h = c.a; o.n = n; return o;
  }
  // bark that has lost its direction, as it grows in a crotch: the same picture laid on from three sides, its ridges bent and curled; w: from which side how much; lod: of the picture
  vec3 curled( vec3 p ) { return ( p + ( texture( uNoise, p * 3.7 ).rga - 0.5 ) * 0.07 + ( texture( uNoise, p * 11.0 ).gra - 0.5 ) * 0.008 ) / 0.36; }
  float wildHeight( vec3 p, vec3 w, float lod ) { vec3 q = curled( p ); float h = 0.0; if ( w.x > 0.04 ) h += w.x * textureLod( uHeight, q.zy, lod ).PICK; if ( w.y > 0.04 ) h += w.y * textureLod( uHeight, q.xz, lod ).PICK; if ( w.z > 0.04 ) h += w.z * textureLod( uHeight, q.xy, lod ).PICK; return h; }
  vec3 wildColour( vec3 p, vec3 w, float lod ) { vec3 q = curled( p ), c = vec3( 0.0 ); if ( w.x > 0.04 ) c += w.x * textureLod( uBarkA, vec3( q.zy, LAYER ), lod ).rgb; if ( w.y > 0.04 ) c += w.y * textureLod( uBarkA, vec3( q.xz, LAYER ), lod ).rgb; if ( w.z > 0.04 ) c += w.z * textureLod( uBarkA, vec3( q.xy, LAYER ), lod ).rgb; return c * uTint; }
  #ifdef KIND_BEECH
  // where a branch has been, a beech keeps an eye: an oval scar with a brow over it. 0..1 how dark
  float eyes( vec4 q ) { float r = q.w; if ( r < 0.07 ) return 0.0; vec2 g = vec2( ( atan( q.y, q.x ) / 6.2832 + 0.5 ) * 3.0, q.z * 1.7 ), c = floor( g ), k = vec2( mod( c.x, 3.0 ), c.y ); vec4 h = fract( sin( vec4( dot( k, vec2( 12.99, 78.23 ) ), dot( k, vec2( 39.35, 11.14 ) ), dot( k, vec2( 73.16, 52.24 ) ), dot( k, vec2( 27.17, 91.7 ) ) ) ) * 4375.85 ); if ( h.x > 0.5 ) return 0.0;
    vec2 p = ( g - c - 0.5 - ( h.yz - 0.5 ) * 0.3 ) * 6.2832 * r / vec2( 3.0, 1.7 ) / ( min( 1.0, r * 4.0 ) * mix( 0.7, 1.25, h.w ) ); p.y += 0.006 * sin( p.x * 60.0 + h.y * 9.0 ); float e = length( p / vec2( 0.052, 0.024 ) ), w = 0.30; float ink = exp( - ( e - 1.0 ) * ( e - 1.0 ) / ( w * w ) ) * 0.45 + 0.50 * smoothstep( 1.1, 0.3, e );
    float brow = p.y - 0.040 + 0.50 * abs( p.x ) + 1.2 * p.x * p.x; ink = max( ink, exp( - brow * brow / 7e-5 ) * smoothstep( 0.17, 0.02, abs( p.x ) ) * 0.75 ); return ink; }
  #endif
  void main() {
    float share = min( vTa.w, 1.0 ), bare = clamp( vTa.w - 1.0, 0.0, 2.0 ) * 0.5; vec3 N = normalize( vN.xyz ), V = normalize( cameraPosition - vAt ), T, B; Wood o; gOther = other( vAt );
    if ( share > 0.985 ) { o = bark( vA, vTa.xyz ); T = vTa.xyz; } else if ( share < 0.015 ) { o = bark( vB, vTb.xyz ); T = vTb.xyz; }
    else { o = bark( vA, vTa.xyz ); Wood q = bark( vB, vTb.xyz ); float w = smoothstep( 0.3, 0.7, share + ( o.h - q.h ) * 0.35 ); o.c = mix( q.c, o.c, w ); o.h = mix( q.h, o.h, w ); o.n = mix( q.n, o.n, w ); o.deep = mix( q.deep, o.deep, w ); if ( w < 0.5 ) { o.uv = q.uv; o.dx = q.dx; o.dy = q.dy; T = vTb.xyz; } else T = vTa.xyz; }
    T = normalize( T - N * dot( N, T ) ); B = cross( T, N ); float r = mix( vB.w, vA.w, share ), up = vAt.y - uGround;
    float joint = jointOf( vTa.w, vMisfit ) * oldness( r ); o.deep *= 1.0 - 0.7 * joint;
    float px = length( fwidth( vAt ) );
    if ( joint > 0.02 ) { vec3 k = pow( abs( N ), vec3( 4.0 ) ); k /= k.x + k.y + k.z; k *= step( 0.04, k ); k /= k.x + k.y + k.z; float lod = log2( max( 1.0, px * 0.62 / 0.36 * 1024.0 ) ), e = max( 0.0016, px ), h = wildHeight( vAt, k, lod ), x = wildHeight( vAt + B * e, k, lod ) - h, y = wildHeight( vAt + T * e, k, lod ) - h;
      float w = smoothstep( 0.25, 0.75, joint + ( h - o.h ) * 0.5 * ( 1.0 - abs( 2.0 * joint - 1.0 ) ) ); o.c = mix( o.c, wildColour( vAt, k, lod ) * ( 0.58 + 0.62 * h ), w ); o.h = mix( o.h, h, w ); o.n = mix( o.n, vec2( - x, y ) / e * 0.0045, w ); if ( w > 0.5 ) o.uv.w = 1.0; }
    vec4 n1 = texture( uNoise, vAt * 1.3 ), n2 = texture( uNoise, vAt * 7.0 ), n3 = texture( uNoise, vAt * 31.0 ); vec3 c = o.c; float aged = oldness( r ), cave = mix( 0.82 + 0.18 * smoothstep( 0.15, 0.45, o.h ), smoothstep( 0.0, 0.62, o.h ), aged ), rough = 0.92, gloss = 0.03;
    c *= mix( 0.90 + 0.2 * n1.a, 0.80 + 0.42 * n1.a, aged );    // no two places alike
    #ifndef KIND_BEECH
    c = mix( c, c * vec3( 1.10, 0.98, 0.84 ), smoothstep( 0.45, 0.75, n1.g ) * mix( 0.35, 1.0, aged ) );
    #endif
    // ---- bare wood: silver where it has weathered, brown in the hole, ochre where it broke
    if ( bare > 0.0 ) { float round_ = 6.2832 * vA.w, an = atan( vA.y, vA.x ) / 6.2832, n = max( 1.0, floor( round_ * 2.6 + 0.5 ) ); vec2 p = vec2( an * n, vA.z * round_ * 0.16 ), ex = dFdx( vA.xy ), ey = dFdy( vA.xy ); float i = n / 6.2832 / max( dot( vA.xy, vA.xy ), 1e-6 ); vec2 gx = vec2( ( vA.x * ex.y - vA.y * ex.x ) * i, dFdx( vA.z ) * round_ * 0.16 ), gy = vec2( ( vA.x * ey.y - vA.y * ey.x ) * i, dFdy( vA.z ) * round_ * 0.16 );   // the grain: the bark's picture drawn out along the fibres
      float g = clamp( ( textureGrad( uBarkA, vec3( p, 0.0 ), gx, gy ).g * 0.7 + textureGrad( uBarkA, vec3( p * 3.0, 0.0 ), gx * 3.0, gy * 3.0 ).g * 0.5 ) / 0.42, 0.0, 1.0 ), crack = smoothstep( 0.34, 0.12, g ); vec3 w = mix( vec3( 0.12, 0.105, 0.088 ), vec3( 0.36, 0.335, 0.295 ), smoothstep( 0.2, 0.8, g ) ); w = mix( w, vec3( 0.26, 0.165, 0.085 ) * ( 0.45 + g ), 1.0 - min( 1.0, abs( vTa.w - 4.0 ) * 1.5 ) ); w = mix( w, vec3( 0.075, 0.05, 0.033 ) * ( 0.4 + g ), smoothstep( 4.2, 4.9, vTa.w ) ); w *= 1.0 - 0.75 * crack; float k = smoothstep( 0.25, 0.6, bare + ( n2.g - 0.5 ) * 0.3 ); c = mix( c, w, k ); o.n = mix( o.n, vec2( ( g - 0.5 ) * 2.4, 0.0 ), k ); cave = mix( cave, 0.55 + 0.45 * g, k ); o.deep *= 1.0 - k; }
    // ---- lichen in pale spots, moss on the side the weather comes from and at the foot
    vec4 n4 = texture( uNoise, vAt * 5.3 + ( n2.rga - 0.5 ) * 0.22 );
    #ifdef KIND_BEECH
      c *= mix( 0.93, 1.07, smoothstep( 0.3, 0.7, n2.a ) ); float li = smoothstep( 0.35, 1.0, n4.b * 0.55 + n1.r * 0.55 + 0.12 * n3.g ) * smoothstep( 0.02, 0.10, r ); c = mix( c, c * vec3( 1.22, 1.27, 1.18 ) + 0.006, li * 0.55 * ( 1.0 - bare ) ); if ( share > 0.9 && bare <= 0.0 ) c *= 1.0 - 0.62 * eyes( vA );
    #else
    float li = smoothstep( 0.52, 0.74, n4.b + 0.45 * ( n1.r - 0.5 ) + 0.25 * ( n3.g - 0.5 ) ) * smoothstep( 0.35, 0.6, o.h ) * smoothstep( 0.015, 0.06, r ) * uMoss.y * ( 1.0 - bare ); c = mix( c, mix( vec3( 0.30, 0.34, 0.27 ), vec3( 0.44, 0.47, 0.38 ), n3.g ) * ( 0.75 + 0.4 * n3.r ), li * 0.75 );
    #endif
    float side = dot( N, normalize( vec3( - 0.35, 0.45, - 0.82 ) ) ) * 0.5 + 0.5, mo = smoothstep( 0.56, 0.76, side * 0.52 + 0.34 * n1.r + 0.16 * n2.r + 0.30 * exp( - max( up, 0.0 ) / 0.5 ) - 0.10 + 0.12 * ( 0.6 - o.h ) ) * smoothstep( 0.02, 0.07, r ) * uMoss.x * ( 1.0 - bare * 0.6 );
    float tuft = 0.5; vec3 mc = vec3( 0.0 ); if ( mo > 0.0 ) { vec3 k = pow( abs( N ), vec3( 4.0 ) ); k /= k.x + k.y + k.z; vec3 q = vAt * 2.3; mc = texture( uFloorA, vec3( q.zy, 2.0 ) ).rgb * k.x + texture( uFloorA, vec3( q.xz, 2.0 ) ).rgb * k.y + texture( uFloorA, vec3( q.xy, 2.0 ) ).rgb * k.z; tuft = clamp( mc.g * 4.2, 0.0, 1.0 ); mc *= vec3( 2.1, 2.25, 1.5 ); }
    mo *= smoothstep( 0.0, 0.35, mo * 1.4 + tuft - 0.55 ); c = mix( c, mc, mo ); cave = mix( cave, 0.72 + 0.28 * smoothstep( 0.2, 0.7, tuft ), mo );
    // ---- the cracks as slopes, finer grain close by
    float close = 1.0 - smoothstep( 0.5, 2.2, distance( vAt, cameraPosition ) ); vec2 g = o.n * ( 1.0 - 0.6 * mo ) + ( vec2( n3.r, n3.a ) - 0.5 ) * ( 0.10 + 0.5 * mo ) * close; vec3 nn = normalize( N + B * g.x - T * g.y );
    // ---- light
    vec3 L = uNsSunDir; float nl = saturate( dot( nn, L ) ), face = dot( N, L ), sun = face > - 0.25 && nl > 0.0 ? sunAt( vAt, N, 1.6 ) : 0.0;
    #ifndef PLAIN
    if ( sun > 0.0 && o.deep > 0.0015 && close > 0.0 && o.uv.w < 0.5 ) {   // the ridges throw their shadow into the cracks
      vec2 q = vec2( dot( L, B ), dot( L, T ) ) / max( face, 0.12 ) * o.deep / o.uv.z; float j = fract( 52.98 * fract( dot( gl_FragCoord.xy, vec2( 0.0671, 0.00583 ) ) ) ), k = 0.0; for ( int i = 0; i < 7; i ++ ) { float t = ( float( i ) + 0.6 + j * 0.45 ) / 7.2 * ( 1.0 - o.h ); k = max( k, textureGrad( uHeight, o.uv.xy + q * t, o.dx, o.dy ).PICK - o.h - t ); } sun *= 1.0 - smoothstep( 0.03, 0.26, k ) * 0.90 * close; }
    #endif
    vec2 sh = shadeAt( vAt + N * 0.15 ); float ao = vN.w * vN.w * ( 0.35 + 0.65 * cave ), sky = sh.y * ao * mix( 1.0, 0.55, uOutside );
    #ifdef KIND_BEECH
      sky = mix( sky, ao, 0.16 ) * 1.35;   // thin leaves let more through than the block of numbers knows
    #endif
    vec3 col = c * ( uSun * nl * sun * RECIPROCAL_PI + nsSkyOn( nn ) * sky );
    col += c * nsSkyOn( vec3( 0.0, - 1.0, 0.0 ) ) * ( 0.35 + 0.65 * saturate( - nn.y ) ) * 0.5 * ao * vec3( 0.9, 1.1, 0.75 );   // what the leaves and the ground around give back
    vec3 H = normalize( L + V ); col += uSun * nl * sun * gloss * pow( saturate( dot( nn, H ) ), 22.0 ) * 0.6;
    finish( col, vAt );
    ${END}
  }`;
export const CAST = /* glsl */ `#include <packing>\nvoid main() { gl_FragColor = packDepthToRGBA( gl_FragCoord.z ); }`; // into the app's shadow map
export const WOOD_SHADE = /* glsl */ `void main() { gl_FragColor = vec4( 1.0 ); }`;

// ---------------------------------------------------------------- leaves
export const LEAF_VERT = /* glsl */ `
  #include <common>
  ${MOVE} uniform highp sampler2D uLeaves; uniform vec4 uFar, uMorph; uniform vec3 uFew; uniform float uStalk, uSwell, uCrown;   // uFew: how many leaves at all, close to the lens and from 5 m on, and how much larger the rest is for it; uCrown: how much larger far ones are, for a full crown
    // uFar: from where on there are fewer, how fast, the least share, ...; uMorph: where this shape begins and ends to turn into the next simpler one
  in vec2 next; in float aLeaf; out vec3 vAt, vN, vT; out vec4 vLeaf, vUv;   // vLeaf: green, sky, sun, variant; vUv: place in the picture, bent down, stalk
  void main() {
    int k = int( aLeaf + 0.5 ) * 4; ivec2 q = ivec2( k & 2047, k >> 11 ); vec4 a = texelFetch( uLeaves, q, 0 ), b = texelFetch( uLeaves, q + ivec2( 1, 0 ), 0 ), c = texelFetch( uLeaves, q + ivec2( 2, 0 ), 0 ), d = texelFetch( uLeaves, q + ivec2( 3, 0 ), 0 );
    float away = distance( a.xyz, uEye ), off = smoothstep( 2.0, 5.0, away ), few = mix( uFew.x, uFew.y, off ), part = clamp( pow( uFar.x / max( away, uFar.x ), uFar.y ), uFar.z, 1.0 ) * few, keep = smoothstep( 0.0, 0.10, part * 1.10 - d.z );
    float way = inTheWay( a.xyz + b.xyz * a.w * 0.5 ); keep *= 1.0 - way; keep *= smoothstep( 0.05, 0.16, away );
    float L = a.w * keep * min( 2.6, min( 2.2, pow( part / few, - 0.5 ) ) * mix( 1.0, pow( few, - uFew.z ), smoothstep( 1.2, 4.0, away ) ) ) * mix( 1.0, uCrown, smoothstep( 3.0, 11.0, away ) ) * uSwell; vec2 p = mix( position.xy, next, smoothstep( uMorph.x, uMorph.y, away ) ); float s = position.z;   // position.z 1: a point of the stalk
    vec3 D = b.xyz, U = c.xyz, flutter = bendAt( a.xyz, max( b.w - 0.012, 0.0 ) ); float f = uNsTime * ( 3.2 + 2.0 * d.w ) + d.z * 40.0, gust = 0.35 + 0.65 * sin( uNsTime * 0.7 + a.x * 0.3 + a.z * 0.2 ); 
    D.y += ringing( a.xyz ) * 0.45;
    for ( int i = 0; i < 6; i ++ ) if ( uPushBy[ i ] != 0.0 ) { vec3 r = a.xyz + b.xyz * a.w * 0.5 - uPush[ i ].xyz; float l = length( r ), e = saturate( 1.0 - l / uPush[ i ].w ); D += r / max( l, 0.02 ) * e * uPushBy[ i ] * 1.9; }   // turned aside by him
    D += U * ( sin( f ) * 0.10 * gust ) + cross( D, U ) * sin( f * 1.31 + 1.0 ) * 0.10 * gust; D = normalize( D ); U = normalize( U + cross( D, U ) * sin( f * 0.83 + 2.0 ) * 0.16 * gust ); U = normalize( U - D * dot( U, D ) ); vec3 S = cross( D, U );
    float curl = ( 0.10 + 0.42 * d.w ), fold = 0.10 + 0.34 * fract( d.w * 7.31 ), t = max( p.y, 0.0 ), x = p.x, wav = sin( p.y * 17.0 + d.w * 20.0 + sign( x ) ) * 0.05;   // bent down to the tip, folded up along the middle, wavy at the edge
    vec3 at = a.xyz + flutter + D * uStalk * step( 0.0, 1.0 - keep * 0.0 ) * keep; float st = min( p.y, 0.0 );
    at += ( D * ( p.y * ( 1.0 - 0.10 * curl * t ) ) + S * x * ( 1.0 - 0.12 * fold ) + U * ( abs( x ) * ( fold + wav ) - curl * t * t * 0.55 ) ) * L;
    if ( s > 0.5 ) at = a.xyz + flutter + D * uStalk * keep * ( 1.0 + p.y ) + S * x * 0.10 * a.w * keep;
    vN = normalize( U - S * sign( x ) * ( fold + wav ) * step( 0.001, abs( x ) ) * 0.9 + D * curl * 1.1 * t ); vT = D; vAt = at; vLeaf = vec4( d.x, d.y, c.w, fract( d.w * 13.7 ) ); vUv = vec4( p, way, s ); gl_Position = projectionMatrix * viewMatrix * vec4( at, 1.0 );
  }`;
export const LEAF_FRAG = /* glsl */ `
  #include <common>
  ${LIGHT} uniform sampler2D uLeaf; uniform vec4 uCell; uniform vec3 uGreen; uniform vec2 uFit; in vec3 vAt, vN, vT; in vec4 vLeaf, vUv;
  void main() {
    vec2 cell = vLeaf.w < uCell.z ? uCell.xy : uCell.xy + vec2( uCell.w, 0.0 ), uv = cell + vec2( 0.5 + vUv.x * uFit.x, uFit.y + vUv.y * uFit.x ) * 0.5; vec4 t = texture( uLeaf, uv ); vec3 N = normalize( vN ), V = normalize( cameraPosition - vAt ), T = normalize( vT ), S = cross( T, N ); float d = distance( cameraPosition, vAt ), close = 1.0 - smoothstep( 0.6, 2.5, d );
    if ( close > 0.0 ) { vec2 e = vec2( 1.2 / 2048.0, 0.0 ); float hx = texture( uLeaf, uv + e.xy ).a - t.a, hy = texture( uLeaf, uv + e.yx ).a - t.a; N = normalize( N + ( S * hx + T * hy ) * - 1.5 * close * ( dot( N, V ) < 0.0 ? - 1.0 : 1.0 ) ); }   // veins are grooves above and ribs below
    bool under = dot( N, V ) < 0.0; vec3 F = under ? - N : N, c = t.rgb * mix( vec3( 0.62, 0.76, 0.80 ), vec3( 1.06, 1.00, 0.84 ), vLeaf.x ) * uGreen; float thick = t.a;
    if ( vUv.w > 0.5 ) { c = vec3( 0.20, 0.19, 0.075 ); thick = 1.0; }
    vec3 through = c * vec3( 0.98, 1.16, 0.34 ) * mix( 1.22, 0.26, smoothstep( 0.15, 0.95, thick ) ); if ( under ) c = mix( c, vec3( 0.30, 0.345, 0.245 ), 0.42 );
    float fl = dot( F, uNsSunDir ), sun = sunAt( vAt, fl > 0.0 ? F : - F, 1.3 ); vec2 sh = shadeAt( vAt ); float sky = sh.y * mix( 1.0, 0.6, uOutside );
    vec3 col = ( fl > 0.0 ? c : through ) * abs( fl ) * 0.92 * uSun * sun * RECIPROCAL_PI + c * nsSkyOn( F ) * sky + through * nsSkyOn( - F ) * 0.55 * sky;
    if ( ! under ) { vec3 H = normalize( uNsSunDir + V ); float nh = saturate( dot( N, H ) ), fr = 0.04 + 0.96 * pow( 1.0 - saturate( dot( N, V ) ), 5.0 ); col += uSun * sun * step( 0.0, fl ) * 0.045 * pow( nh, 38.0 ) * ( 0.6 + 0.8 * thick ) + nsSkyOn( reflect( - V, N ) ) * fr * 0.42 * sky; }
    #ifdef TONE_MAPPING
    float l = dot( col, vec3( 0.25, 0.65, 0.10 ) ) * toneMappingExposure; col *= l > 0.6 ? ( 0.6 + ( l - 0.6 ) / ( 1.0 + 0.8 * ( l - 0.6 ) ) ) / l : 1.0;
    #endif
    finish( col, vAt );
    ${END}
  }`;

// ---------------------------------------------------------------- twigs: a bow of five rings and a bud
export const TWIG_VERT = /* glsl */ `
  #include <common>
  ${MOVE} uniform highp sampler2D uTwigs; uniform float uFade; in float aLeaf; out vec3 vAt, vN; out vec4 vLeaf;   // position: x, z round it, y along it; uv.x its thickness there
  void main() {
    int k = int( aLeaf + 0.5 ) * 3; ivec2 q = ivec2( k % 2046, k / 2046 ); vec4 a = texelFetch( uTwigs, q, 0 ), b = texelFetch( uTwigs, q + ivec2( 1, 0 ), 0 ), c = texelFetch( uTwigs, q + ivec2( 2, 0 ), 0 ); float t = position.y, u = min( t, 1.0 ), v = 1.0 - u;
    vec3 p = v * v * a.xyz + 2.0 * u * v * b.xyz + u * u * c.xyz, T = normalize( 2.0 * v * ( b.xyz - a.xyz ) + 2.0 * u * ( c.xyz - b.xyz ) ), X = normalize( cross( T, abs( T.y ) > 0.9 ? vec3( 1, 0, 0 ) : vec3( 0, 1, 0 ) ) ), Y = cross( T, X ); float way = inTheWay( p ), far = uFade * clamp( a.w / 0.0022, 1.0, 3.5 ), bud = step( 0.0, c.w ), flex = max( c.w, 0.0 ), fade = ( 1.0 - smoothstep( far * 0.7, far, distance( p, uEye ) ) ) * ( 1.0 - way );
    float r = t > 1.0 ? b.w * mix( 2.1 - t, uv.x, bud ) : mix( a.w, b.w, u ) * mix( 1.0, uv.x, bud ); p += T * max( t - 1.0, 0.0 ) * b.w * mix( 0.5, 2.7, bud ); p += bendAt( p, flex * u * u );
    vN = X * position.x + Y * position.z + T * ( t > 1.0 ? ( t - 1.0 ) * 0.9 : 0.0 ); vAt = p + ( X * position.x + Y * position.z ) * r * fade; vLeaf = vec4( u * bud, t > 1.0 ? bud : 0.0, fract( aLeaf * 0.618 ), atan( position.z, position.x ) ); gl_Position = projectionMatrix * viewMatrix * vec4( vAt, 1.0 );
  }`;
export const TWIG_FRAG = /* glsl */ `
  #include <common>
  ${LIGHT} uniform vec3 uTwigA, uTwigB; in vec3 vAt, vN; in vec4 vLeaf;
  void main() {
    vec3 N = normalize( vN ), V = normalize( cameraPosition - vAt ); float g = texture( uNoise, vAt * vec3( 31.0 ) ).g, p = smoothstep( 0.70, 0.78, texture( uNoise, vAt * 23.0 ).b ); vec3 c = mix( uTwigA, uTwigB, saturate( vLeaf.x * 0.8 + ( g - 0.5 ) * 0.5 + ( vLeaf.z - 0.5 ) * 0.4 ) ) * ( 0.75 + 0.5 * g ); c = mix( c, vec3( 0.30, 0.27, 0.21 ), p * 0.6 ); c = mix( c, vec3( 0.16, 0.075, 0.035 ) * ( 0.7 + 0.6 * g ), vLeaf.y );
    float nl = saturate( dot( N, uNsSunDir ) ), sun = nl > 0.0 ? sunAt( vAt, N, 1.3 ) : 0.0; vec3 H = normalize( uNsSunDir + V ); finish( c * ( uSun * nl * sun * RECIPROCAL_PI + nsSkyOn( N ) * shadeAt( vAt ).y ) + uSun * sun * nl * 0.02 * pow( saturate( dot( N, H ) ), 30.0 ), vAt );
    ${END}
  }`;

// ---------------------------------------------------------------- acorns
export const NUT_VERT = /* glsl */ `
  #include <common>
  ${MOVE} in vec4 aNut, aNut2; out vec3 vAt, vN, vAt0; void main() {   // aNut: place, size; aNut2: the way it hangs, shade
    vec3 D = normalize( aNut2.xyz ), X = normalize( cross( D, vec3( 0.31, 0.1, 0.94 ) ) ), Y = cross( D, X ); float fade = 1.0 - smoothstep( 5.0, 7.0, distance( aNut.xyz, uEye ) ); vec3 q = position * aNut.w * fade; vAt0 = position; vAt = aNut.xyz + bendAt( aNut.xyz, 0.04 ) + X * q.x + D * q.y + Y * q.z; vN = X * normal.x + D * normal.y + Y * normal.z; gl_Position = projectionMatrix * viewMatrix * vec4( vAt, 1.0 ); }`;
export const NUT_FRAG = /* glsl */ `
  #include <common>
  ${LIGHT} in vec3 vAt, vN, vAt0; void main() {
    vec3 N = normalize( vN ), V = normalize( cameraPosition - vAt ); float y = vAt0.y * 1000.0, a = atan( vAt0.z, vAt0.x ); bool cup = y < 15.0; vec3 c; float gl = 0.0;
    if ( y < 5.0 ) c = vec3( 0.16, 0.14, 0.06 ); else if ( cup ) { vec2 q = vec2( a * 3.6, y * 0.55 ); q.x += 0.5 * mod( floor( q.y ), 2.0 ); vec2 f = fract( q ) - 0.5; float s = length( f * vec2( 1.0, 0.9 ) ); c = mix( vec3( 0.34, 0.30, 0.20 ), vec3( 0.12, 0.09, 0.05 ), smoothstep( 0.2, 0.6, s ) ); N = normalize( N + vec3( f.x, f.y, 0.0 ) * 0.5 ); } else { c = mix( vec3( 0.20, 0.26, 0.07 ), vec3( 0.30, 0.25, 0.09 ), smoothstep( 17.0, 30.0, y + 3.0 * sin( a * 2.0 ) ) ) * ( 0.94 + 0.06 * sin( a * 34.0 ) ); gl = 1.0; }
    float nl = saturate( dot( N, uNsSunDir ) ), sun = sunAt( vAt, N, 1.3 ); vec3 H = normalize( uNsSunDir + V ); finish( c * ( uSun * nl * sun * RECIPROCAL_PI + nsSkyOn( N ) * shadeAt( vAt ).y ) + gl * uSun * sun * 0.10 * pow( saturate( dot( N, H ) ), 60.0 ) * step( 0.0, nl ), vAt );
    ${END}
  }`;
