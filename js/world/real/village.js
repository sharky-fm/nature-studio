// The buildings of a real place (village.json, tools/places/real/citygml.py) drawn as the houses of a Bernese Oberland village: their
// real outline, height and roof, each made one of a few kinds by its size, its walls' height, its roof and what the data says it is
// (typeOf):
//   chalet   white plaster below, dark larch boards above, rows of windows with shutters and red geraniums, balconies with
//            sawn-board railings across the gable front (and on a long side of some), the roof carried far out over the walls
//   hotel    plaster in a few pale colours, a grid of tall windows, wooden balconies along the long sides on some, a wooden top
//            storey on some
//   barn     a hut or a hay barn: weathered upright boards on a stone foot, a big door, no windows
//   modern   a flat or nearly flat roof: light plaster, wide windows without shutters, metal railings
//   church   white, tall arched windows, its tower with louvres and a clock, the spire as the data has it (the importer keeps it)
//   stone    a big wall, a tank;  open: a roof on posts;  bridge: a covered bridge, its roof only (js/world/real/fixtures.js the rest)
// Windows, doors and boards are painted on the walls by the shader; the balconies, flower boxes and roof edges are geometry ("the
// details"), drawn only near the eye. The layout of the windows is worked out here, per side of the outline (how many, how far
// apart), and handed to the shader, so that the flower boxes sit under the very windows it paints. The proportions of the
// shutters (each half as wide as its window, two iron bands at a fifth and four fifths of its height) are Fachwerk3D's (Max
// Liebscher, MIT: src/gen/openings.js); its half-timbered houses themselves do not fit these chalets and are not used.
// One mesh of walls and one of roofs per square of 400 m, so the far ones cost a draw call each and the hidden ones nothing; the
// details in squares of 200 m, shown within DETAIL_NEAR of the eye (update(camera), every frame).
//
//   const v = buildVillage(doc, { tier })   → { group, hit(x, y, z), count, types, find(type), solids(), update(camera), dispose() }
// hit() is for whoever flies (js/move/wingsuit.js crashes on a roof); solids() are the same buildings as a body on foot meets them
// (js/move/solids.js block: nobody walks through a wall, one may stand on a roof), made the first time they are asked for.
// types counts the buildings of each kind; find(type) lists them ({ n, x, z, g, top, type, o }), for tests and for placing things.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { newMat } from '../../render/materials.js';
import { block } from '../../move/solids.js';

export const TYPES = ['chalet', 'hotel', 'barn', 'modern', 'church', 'stone', 'open', 'bridge'];
const T = Object.fromEntries(TYPES.map((t, i) => [t, i]));
const CHUNK = 400,
  CELL = 200,
  DETAIL_NEAR = { low: 170, med: 300, high: 380 };
// per type: storey height, window pitch along a wall, window width and height, sill over the storey's floor (m); the shader has
// the same numbers
const LAYOUT = [
  { H: 2.6, pitch: 2.3, ww: 0.85, wh: 1.15, sill: 0.95 }, // chalet
  { H: 3.0, pitch: 2.6, ww: 1.0, wh: 1.45, sill: 0.85 }, // hotel
  { H: 2.8, pitch: 0, ww: 0, wh: 0, sill: 0 }, // barn: no windows
  { H: 3.0, pitch: 3.1, ww: 1.6, wh: 1.5, sill: 0.8 }, // modern
  { H: 8.0, pitch: 4.2, ww: 1.1, wh: 3.6, sill: 2.0 }, // church: one row, tall
  { H: 3, pitch: 0, ww: 0, wh: 0, sill: 0 },
  { H: 3, pitch: 0, ww: 0, wh: 0, sill: 0 },
  { H: 3, pitch: 0, ww: 0, wh: 0, sill: 0 },
];
const MARGIN = 0.5; // m of wall kept free of windows at each end of a side
const M = MARGIN.toFixed(2),
  M2 = (2 * MARGIN).toFixed(2);

const PARS = `varying vec4 vWall; varying vec4 vSeg; varying float vSlope; varying vec3 vAt;
float vH( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float vN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( vH( i ), vH( i + vec2( 1, 0 ) ), f.x ), mix( vH( i + vec2( 0, 1 ) ), vH( i + 1.0 ), f.x ), f.y ); }
float box2( vec2 p, vec2 a, vec2 b ) { return step( a.x, p.x ) * step( p.x, b.x ) * step( a.y, p.y ) * step( p.y, b.y ); }`;
// the walls. vWall: u (m along this side), v (m over the foot), seed, type; vSeg: windows on this side, their pitch, flags
// (1 a door, 2 the tower of a church), the wall's top at u = 0 (m over the foot); vSlope: how the top rises per m of u
const WALL = `{
  float u = vWall.x, v = vWall.y, seed = vWall.z, ty = floor( vWall.w + 0.5 );
  float n = vSeg.x, cw = vSeg.y, flags = vSeg.z, top = vSeg.w + vSlope * u, Ls = max( n, 1.0 ) * cw + ${M2};
  float dist = distance( cameraPosition, vAt ), far = smoothstep( 150.0, 700.0, dist ), near = 1.0 - smoothstep( 30.0, 160.0, dist );
  bool chalet = ty < 0.5, hotel = ty == 1.0, barn = ty == 2.0, modern = ty == 3.0, church = ty == 4.0, stone = ty == 5.0;
  float H = chalet ? 2.6 : hotel ? 3.0 : barn ? 2.8 : modern ? 3.0 : church ? 8.0 : 3.0;
  // plaster: white, or for some hotels cream, a pale yellow or a pale pink
  vec3 plaster = vec3( 0.80, 0.79, 0.75 );
  if ( hotel && seed > 0.55 ) plaster = seed > 0.85 ? vec3( 0.80, 0.70, 0.66 ) : seed > 0.7 ? vec3( 0.84, 0.77, 0.58 ) : vec3( 0.82, 0.78, 0.68 );
  if ( modern ) plaster = mix( vec3( 0.78, 0.78, 0.76 ), vec3( 0.62, 0.61, 0.58 ), step( 0.6, seed ) );
  plaster *= 0.94 + 0.06 * vN( vec2( u, v ) * 1.3 );
  // dark larch boards, lying (a chalet's upper storeys); weathered upright boards (a barn)
  float plank = fract( v / 0.19 ), knot = vN( vec2( u * 0.5, floor( v / 0.19 ) * 7.0 ) );
  vec3 wood = mix( vec3( 0.11, 0.058, 0.026 ), vec3( 0.24, 0.13, 0.06 ), seed * 0.6 + 0.4 * knot ) * mix( 1.0, 0.6, smoothstep( 0.85, 1.0, plank ) * ( 1.0 - far ) );
  float board = fract( u / 0.17 ), grain = vN( vec2( floor( u / 0.17 ) * 5.3, v * 0.7 ) );
  vec3 weathered = mix( vec3( 0.20, 0.15, 0.11 ), vec3( 0.36, 0.31, 0.26 ), 0.35 * seed + 0.65 * grain ) * mix( 1.0, 0.55, smoothstep( 0.86, 1.0, board ) * ( 1.0 - far ) );
  // how high the plaster goes: a chalet's ground floor (some two storeys); a hotel all of it but a wooden top storey on some
  float sill = chalet ? H * ( seed > 0.82 ? 2.0 : 1.0 ) + 0.1 : hotel ? ( seed < 0.3 ? max( top - H + 0.2, H + 0.1 ) : 999.0 ) : barn ? -1.0 : 999.0;
  vec3 c = barn ? weathered : v < sill ? plaster : wood;
  if ( stone ) c = vec3( 0.48, 0.47, 0.44 ) * ( 0.75 + 0.35 * vN( floor( vec2( u / 0.6 + floor( v / 0.35 ) * 0.5, v / 0.35 ) ) * 3.1 ) ) * mix( 1.0, 0.7, step( 0.92, fract( v / 0.35 ) ) );
  if ( v < ( barn ? 0.6 : 0.45 ) && ! stone ) c = vec3( 0.43, 0.42, 0.40 ) * ( 0.8 + 0.35 * vN( vec2( u, v ) * 3.0 ) );   // the stone foot
  // the windows: n of them along this side, one per cell of cw m, in rows a storey apart, where the whole window fits under the top
  float x = ( u - ${M} ) / max( cw, 0.01 ), i = floor( x ), px = ( fract( x ) - 0.5 ) * cw;
  float st = floor( v / H ), y = v - st * H;
  float ww = chalet ? 0.85 : hotel ? 1.0 : modern ? 1.6 : 1.1, wh = chalet ? 1.15 : hotel ? 1.45 : modern ? 1.5 : 3.6, sb = chalet ? 0.95 : hotel ? 0.85 : modern ? 0.8 : 2.0;
  ww = min( ww, max( cw * ( chalet || hotel ? 0.48 : 0.8 ), 0.3 ) );
  float uc = ${M} + ( i + 0.5 ) * cw, wTop = st * H + sb + wh;
  float fits = step( wTop + 0.3, vSeg.w + vSlope * ( uc - ww * 0.5 ) ) * step( wTop + 0.3, vSeg.w + vSlope * ( uc + ww * 0.5 ) );
  float inside = step( 0.0, x ) * step( x, n );
  float on = step( 0.5, n ) * inside * fits * ( church ? step( st, 0.5 ) : 1.0 ) * ( 1.0 - far * 0.7 );
  bool tower = church && flags >= 2.0;
  if ( tower ) on = 0.0;
  float door = mod( flags, 2.0 ) > 0.5 && i == floor( n * 0.5 ) && st == 0.0 && inside > 0.0 ? 1.0 : 0.0;
  float dx = px;
  if ( barn ) { on = 0.0; dx = u - Ls * 0.5; door = mod( flags, 2.0 ) > 0.5 && abs( dx ) < 1.25 && v < 2.75 ? 1.0 : 0.0; }
  float win = box2( vec2( abs( px ), y ), vec2( 0.0, sb ), vec2( ww * 0.5, sb + wh ) ) * on * ( 1.0 - door );
  if ( church && win > 0.0 ) { vec2 q = vec2( px, y - ( sb + wh - ww * 0.5 ) ); if ( q.y > 0.0 && length( q ) > ww * 0.5 ) win = 0.0; }
  float fw = modern ? 0.07 : 0.06;
  float pane = box2( vec2( abs( px ), y ), vec2( 0.0, sb + fw ), vec2( ww * 0.5 - fw, sb + wh - fw ) );
  float bar = ( chalet || hotel ) ? max( step( abs( px ), 0.025 ), step( abs( y - ( sb + wh * 0.62 ) ), 0.025 ) ) : modern ? step( abs( px ), 0.03 ) : max( step( abs( px ), 0.03 ), step( 0.5, fract( ( y - sb ) / 0.45 ) ) * step( fract( ( y - sb ) / 0.45 ), 0.56 ) );
  vec3 glass = vec3( 0.05, 0.07, 0.09 ) + 0.12 * vec3( 0.6, 0.72, 0.85 ) * smoothstep( sb + wh * 0.4, sb + wh, y ) + 0.04 * vN( vAt.xz * 0.3 );
  vec3 frame = modern ? vec3( 0.16, 0.16, 0.17 ) : church ? vec3( 0.55, 0.53, 0.50 ) : vec3( 0.90, 0.89, 0.86 );
  c = mix( c, mix( frame, glass, pane * ( 1.0 - bar * near ) ), win );
  // the shutters, each half as wide as the window, beside it; green, red-brown or dark, the same on all of one house
  float shut = ( chalet || hotel && seed > 0.35 ) ? box2( vec2( abs( px ), y ), vec2( ww * 0.5 + 0.04, sb ), vec2( ww + 0.04, sb + wh ) ) * on * ( 1.0 - door ) : 0.0;
  vec3 sc = seed > 0.62 ? vec3( 0.10, 0.26, 0.14 ) : seed > 0.3 ? vec3( 0.36, 0.10, 0.06 ) : vec3( 0.25, 0.15, 0.08 );
  if ( hotel ) sc = vec3( 0.11, 0.28, 0.16 );
  float slat = 0.85 + 0.15 * step( 0.5, fract( y * 11.0 ) ) * near, band = step( abs( y - ( sb + wh * 0.18 ) ), 0.03 ) + step( abs( y - ( sb + wh * 0.82 ) ), 0.03 );
  c = mix( c, mix( sc * slat, vec3( 0.12 ), clamp( band, 0.0, 1.0 ) * near ), shut );
  // the door: dark wood with a light frame; a barn's big board door
  float dw = barn ? 1.25 : 0.55, dh = barn ? 2.75 : 2.15;
  float dr = door * box2( vec2( abs( dx ), v ), vec2( 0.0, 0.1 ), vec2( dw, dh ) );
  vec3 dc = barn ? weathered * 0.7 : vec3( 0.20, 0.11, 0.05 ) * ( 0.85 + 0.15 * step( 0.5, fract( dx * 4.0 ) ) );
  c = mix( c, mix( barn ? weathered * 1.2 : vec3( 0.86 ), dc, box2( vec2( abs( dx ), v ), vec2( 0.0, 0.1 ), vec2( dw - 0.07, dh - 0.07 ) ) ), dr );
  // a church tower: louvres under its top, a clock under them
  if ( tower ) {
    float cx = u - Ls * 0.5, ct = top - 6.3;
    float lv = box2( vec2( abs( cx ), v ), vec2( 0.0, top - 4.2 ), vec2( 0.55, top - 1.6 ) );
    c = mix( c, vec3( 0.12, 0.10, 0.09 ) * ( 0.7 + 0.4 * step( 0.5, fract( v * 5.0 ) ) ), lv );
    float r = length( vec2( cx, v - ct ) );
    c = mix( c, vec3( 0.10, 0.10, 0.11 ), step( r, 1.0 ) );
    c = mix( c, vec3( 0.88, 0.86, 0.80 ), step( r, 0.88 ) );
    float a = atan( v - ct, cx ), tick = step( 0.93, fract( a / 6.2832 * 12.0 + 0.04 ) ) * step( 0.66, r ) * step( r, 0.82 );
    float hand = step( abs( cx ), 0.04 ) * step( 0.0, v - ct ) * step( r, 0.7 ) + step( abs( v - ct ), 0.04 ) * step( 0.0, cx ) * step( r, 0.5 );
    c = mix( c, vec3( 0.08 ), clamp( tick + hand, 0.0, 1.0 ) * step( r, 0.88 ) );
  }
  diffuseColor.rgb = c;
}`;
const ROOF = `{
  float seed = vWall.z;
  vec2 p = vAt.xz; float row = fract( dot( p, vec2( 0.7, 0.7 ) ) * 3.2 ), far = smoothstep( 60.0, 400.0, distance( cameraPosition, vAt ) );
  vec3 c = vRoof * 0.95 * ( 0.82 + 0.3 * vN( p * vec2( 2.5, 6.0 ) ) );   // its colour in the aerial photo, with shingles in it
  c *= mix( 1.0, 0.7, smoothstep( 0.82, 1.0, row ) * ( 1.0 - far ) );
  if ( ! gl_FrontFacing ) c = vec3( 0.13, 0.075, 0.035 ) * ( 0.85 + 0.3 * fract( dot( p, vec2( 1.0, 0.0 ) ) * 5.0 ) );   // the boards under the eaves
  diffuseColor.rgb = c;
}`;
// the details: vertex colours, and a pattern by aD.x: 0 plain wood or paint, 1 a sawn-board balcony railing, 2 geraniums,
// 3 a metal railing; aD.yz are m along and up the piece
const DETAIL = `{
  float k = floor( vD.x + 0.5 ), u = vD.y, v = vD.z, near = 1.0 - smoothstep( 25.0, 140.0, distance( cameraPosition, vAt ) );
  vec3 c = vColor.rgb;
  if ( k == 1.0 ) {   // upright boards with a cut-out between each two, a rail along the top
    float b = fract( u / 0.16 ), shape = length( vec2( ( b - 0.5 ) * 0.16, ( v - 0.53 ) * 0.45 ) );
    c *= mix( 1.0, 0.72, step( 0.9, b ) * near ) * ( 0.9 + 0.1 * vN( vec2( u * 6.0, v ) ) );
    if ( v > 0.9 ) c = vColor.rgb * 1.2;
    if ( step( shape, 0.075 ) * near > 0.5 ) c = vec3( 0.05, 0.04, 0.03 );
  } else if ( k == 2.0 ) {   // red and pink geraniums in their leaves
    float f = vN( vec2( u, v ) * 9.0 ) + 0.5 * vN( vec2( u, v ) * 23.0 );
    c = f > 0.8 ? ( vN( vec2( u * 3.0, 2.0 ) ) > 0.45 ? vec3( 0.78, 0.07, 0.10 ) : vec3( 0.85, 0.30, 0.45 ) ) : vec3( 0.10, 0.24, 0.07 ) * ( 0.7 + 0.5 * f );
  } else if ( k == 3.0 ) {   // bars
    c *= 0.75 + 0.5 * step( 0.5, fract( u / 0.12 ) );
  } else {
    c *= 0.92 + 0.12 * vN( vec2( u, v ) * vec2( 1.5, 6.0 ) );
  }
  diffuseColor.rgb = c;
}`;
function mat(role, code, id, attrs) {
  // both faces: the walls go round either way, the eaves are seen from under
  const m = newMat(role, {
    side: THREE.DoubleSide,
    ...(role === 'wood' ? { color: 0xffffff, vertexColors: true } : {}),
  });
  return addShaderHook(m, id, (sh) => {
    injectAfter(sh, 'vertex', 'common', attrs.decl);
    injectAfter(sh, 'vertex', 'worldpos_vertex', `vAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; ${attrs.copy}`);
    injectAfter(sh, 'fragment', 'common', attrs.frag + PARS);
    injectAfter(sh, 'fragment', 'color_fragment', code);
  });
}
const VARY = 'varying vec4 vWall; varying vec4 vSeg; varying float vSlope; varying vec3 vAt;';
const WALL_ATTRS = {
    decl: `attribute vec4 aWall; attribute vec4 aSeg; attribute float aSlope; ${VARY}`,
    copy: 'vWall = aWall; vSeg = aSeg; vSlope = aSlope;',
    frag: '',
  },
  ROOF_ATTRS = {
    decl: `attribute vec4 aWall; attribute vec3 aRoof; ${VARY} varying vec3 vRoof;`,
    copy: 'vWall = aWall; vRoof = aRoof;',
    frag: 'varying vec3 vRoof;',
  },
  DETAIL_ATTRS = {
    decl: `attribute vec3 aD; ${VARY} varying vec3 vD;`,
    copy: 'vD = aD;',
    frag: 'varying vec3 vD;',
  };

const lin = (h) => Math.pow(parseInt(h, 16) / 255, 2.2);
export const hash = (n, k) => {
  let h = (n * 374761393 + k * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// what kind of house it is, from what the data says it is and its measures (m: area m², eave = its lowest wall's height, pitch =
// how far the roof rises over that, seed: the house's own 0..1)
export function typeOf(b, m) {
  if (b.a === 'church' || (b.a === 'chapel' && m.area < 900)) return 'church';
  if (b.a === 'tank' || b.a === 'wall') return 'stone';
  if (b.a === 'bridge') return 'bridge';
  if (b.k === 'open') return 'open';
  if (b.k === 'shed' || m.area < 30) return 'barn';
  if (m.pitch < 0.9 && m.area > 50) return 'modern';
  if (m.eave < 3.2 || (m.eave < 4.6 && (m.seed ?? 0) < 0.45)) return 'barn'; // a storey of wall under a big roof: a barn, or a low chalet
  if (m.area > 320 || m.eave > 10.5 || b.k === 'big') return 'hotel';
  return 'chalet';
}

export function buildVillage(doc, { tier = 'high' } = {}) {
  const chunks = new Map(),
    cells = new Map(),
    grid = new Map(), // for hit(): buildings by 20 m cell
    list = [],
    types = Object.fromEntries(TYPES.map((t) => [t, 0]));
  const chunkOf = (x, z) => {
    const k = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    if (!chunks.has(k)) chunks.set(k, { wp: [], wn: [], wa: [], ws: [], wl: [], rp: [], rn: [], ra: [], rc: [] });
    return chunks.get(k);
  };
  const cellOf = (x, z) => {
    const i = Math.floor(x / CELL),
      j = Math.floor(z / CELL),
      k = `${i},${j}`;
    if (!cells.has(k)) cells.set(k, { list: [], x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, mesh: null });
    return cells.get(k);
  };
  doc.buildings.forEach((b, n) => {
    const o = b.o,
      N = o.length / 2,
      seed = hash(n, 1);
    let cx = 0,
      cz = 0,
      area = 0,
      roofTop = -Infinity;
    for (let i = 0; i < N; i++) {
      cx += o[2 * i] / N;
      cz += o[2 * i + 1] / N;
      const j = (i + 1) % N;
      area += o[2 * i] * o[2 * j + 1] - o[2 * j] * o[2 * i + 1];
    }
    for (let k = 1; k < b.r.length; k += 3) roofTop = Math.max(roofTop, b.r[k]);
    const sgn = area > 0 ? 1 : -1,
      m = { area: Math.abs(area) / 2, eave: Math.min(...b.t) - b.g, pitch: roofTop - Math.min(...b.t), seed },
      type = typeOf(b, m),
      ty = T[type],
      Lt = LAYOUT[ty],
      C = chunkOf(cx, cz),
      D = cellOf(cx, cz);
    types[type]++;
    // ---- the sides of the outline
    const sides = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N,
        ax = o[2 * i],
        az = o[2 * i + 1],
        dx = o[2 * j] - ax,
        dz = o[2 * j + 1] - az,
        L = Math.hypot(dx, dz);
      if (L < 0.05) continue;
      sides.push({
        ax,
        az,
        tx: dx / L,
        tz: dz / L,
        nx: (sgn * dz) / L,
        nz: (-sgn * dx) / L,
        L,
        ta: b.t[i],
        tb: b.t[j],
      });
    }
    // windows on a side: how many, their pitch; a door on the longest side that is a storey high
    let doorSide = null;
    for (const s of sides) {
      s.win = Lt.pitch && s.L >= 1.6 ? Math.max(1, Math.floor((s.L - 2 * MARGIN) / Lt.pitch)) : 0;
      s.cw = s.win ? (s.L - 2 * MARGIN) / s.win : s.L - 2 * MARGIN;
      if (
        type !== 'stone' &&
        type !== 'church' &&
        s.L > 2.8 &&
        Math.min(s.ta, s.tb) - b.g > 2.8 &&
        (!doorSide || s.L > doorSide.L)
      )
        doorSide = s;
    }
    if (doorSide) doorSide.door = true;
    // ---- walls: two triangles a side, foot a, foot b, top b / foot a, top b, top a
    let top = b.g;
    const maxT = Math.max(...b.t),
      inset = 0.01 + 0.03 * seed; // a wall a hair inside its outline, by a little more or less for each house: two houses whose walls meet in one plane do not flicker
    if (type !== 'open' && type !== 'bridge')
      for (const s of sides) {
        const y0 = b.g - 0.8,
          ax = s.ax - s.nx * inset,
          az = s.az - s.nz * inset,
          bx = ax + s.tx * s.L,
          bz = az + s.tz * s.L,
          tower = type === 'church' && maxT - b.g > 14 && Math.min(s.ta, s.tb) > maxT - 1 && s.L < 9; // the tower: its walls reach the highest
        top = Math.max(top, s.ta, s.tb);
        const P = [ax, y0, az, bx, y0, bz, bx, s.tb, bz, ax, y0, az, bx, s.tb, bz, ax, s.ta, az],
          U = [0, s.L, s.L, 0, s.L, 0],
          V = [y0 - b.g, y0 - b.g, s.tb - b.g, y0 - b.g, s.tb - b.g, s.ta - b.g];
        for (let k = 0; k < 6; k++) {
          C.wp.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
          C.wn.push(s.nx, 0, s.nz);
          C.wa.push(U[k], V[k], seed, ty);
          C.ws.push(s.win, s.cw, (s.door ? 1 : 0) + (tower ? 2 : 0), s.ta - b.g);
          C.wl.push((s.tb - s.ta) / s.L);
        }
      }
    // ---- the roof
    const r = b.r,
      col = b.c ? [lin(b.c.slice(0, 2)), lin(b.c.slice(2, 4)), lin(b.c.slice(4, 6))] : [0.06, 0.055, 0.05]; // the roof's colour in the photo
    for (let k = 0; k < r.length; k += 9) {
      const ax = r[k],
        ay = r[k + 1],
        az = r[k + 2],
        e1 = [r[k + 3] - ax, r[k + 4] - ay, r[k + 5] - az],
        e2 = [r[k + 6] - ax, r[k + 7] - ay, r[k + 8] - az];
      let nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(...nn) || 1;
      nn = nn.map((v) => v / l);
      const order = nn[1] < 0 ? [0, 2, 1] : [0, 1, 2];
      if (nn[1] < 0) nn = nn.map((v) => -v);
      for (const q of order) {
        C.rp.push(r[k + q * 3], r[k + q * 3 + 1], r[k + q * 3 + 2]);
        C.rn.push(...nn);
        C.ra.push(0, 0, seed, ty);
        C.rc.push(...col);
        top = Math.max(top, r[k + q * 3 + 1]);
      }
    }
    // ---- the details are made when the eye first comes near (update): what they need of this house
    if (type !== 'stone' && type !== 'church') D.list.push({ b, n, sides, type, Lt, seed, cx, cz });
    const rec = {
      n,
      o,
      g: b.g,
      top,
      kind: b.k,
      type,
      x: cx,
      z: cz,
      area: m.area,
      x0: 1e9,
      x1: -1e9,
      z0: 1e9,
      z1: -1e9,
    };
    for (let i = 0; i < N; i++) {
      rec.x0 = Math.min(rec.x0, o[2 * i]);
      rec.x1 = Math.max(rec.x1, o[2 * i]);
      rec.z0 = Math.min(rec.z0, o[2 * i + 1]);
      rec.z1 = Math.max(rec.z1, o[2 * i + 1]);
    }
    list.push(rec);
    for (let gx = Math.floor(rec.x0 / 20); gx <= Math.floor(rec.x1 / 20); gx++)
      for (let gz = Math.floor(rec.z0 / 20); gz <= Math.floor(rec.z1 / 20); gz++) {
        const k = gx * 100003 + gz;
        (grid.get(k) || grid.set(k, []).get(k)).push(rec);
      }
  });
  const group = new THREE.Group();
  group.name = 'village';
  const wallMat = mat('wall', WALL, 'real-wall-v2', WALL_ATTRS),
    roofMat = mat('roof', ROOF, 'real-roof-v2', ROOF_ATTRS),
    detailMat = mat('wood', DETAIL, 'real-detail-v1', DETAIL_ATTRS);
  const mesh = (name, m, attrs) => {
    const g = new THREE.BufferGeometry();
    for (const [a, arr, size] of attrs) g.setAttribute(a, new THREE.Float32BufferAttribute(arr, size));
    g.computeBoundingSphere();
    const me = new THREE.Mesh(g, m);
    me.name = name;
    me.castShadow = me.receiveShadow = true;
    me.matrixAutoUpdate = false;
    me.raycast = () => {};
    return me;
  };
  for (const C of chunks.values()) {
    if (C.wp.length)
      group.add(
        mesh('walls', wallMat, [
          ['position', C.wp, 3],
          ['normal', C.wn, 3],
          ['aWall', C.wa, 4],
          ['aSeg', C.ws, 4],
          ['aSlope', C.wl, 1],
        ]),
      );
    if (C.rp.length)
      group.add(
        mesh('roofs', roofMat, [
          ['position', C.rp, 3],
          ['normal', C.rn, 3],
          ['aWall', C.ra, 4],
          ['aRoof', C.rc, 3],
        ]),
      );
  }
  const near = DETAIL_NEAR[tier] ?? DETAIL_NEAR.high,
    cellList = [...cells.values()].filter((D) => D.list.length);
  let showDetails = true,
    detailTris = 0;
  // the details of one square: the edges of the roofs, the balconies, the flower boxes
  const makeDetails = (D) => {
    const A = new Pieces();
    for (const h of D.list) {
      if (tier !== 'low') roofEdges(A, h);
      if (h.type === 'chalet' || h.type === 'hotel' || h.type === 'modern') details(A, h, tier);
    }
    D.mesh = A.n ? A.mesh(detailMat) : false;
    if (D.mesh) {
      D.mesh.updateMatrixWorld(true);
      group.add(D.mesh);
      detailTris += A.n / 3;
    }
  };
  // inside a building: within its outline and under its roof
  const inside = (o, x, z) => {
    let c = false;
    for (let i = 0, j = o.length / 2 - 1; i < o.length / 2; j = i++) {
      const xi = o[2 * i],
        zi = o[2 * i + 1],
        xj = o[2 * j],
        zj = o[2 * j + 1];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const hit = (x, y, z) => {
    const cell = grid.get(Math.floor(x / 20) * 100003 + Math.floor(z / 20));
    if (!cell) return null;
    for (const b of cell)
      if (
        b.kind !== 'open' &&
        b.type !== 'bridge' &&
        y < b.top &&
        y > b.g - 1 &&
        x >= b.x0 &&
        x <= b.x1 &&
        z >= b.z0 &&
        z <= b.z1 &&
        inside(b.o, x, z)
      )
        return b;
    return null;
  };
  let solid = null;
  return {
    group,
    hit,
    count: list.length,
    types,
    get detailTris() {
      return detailTris;
    },
    find: (type) => list.filter((b) => !type || b.type === type),
    solids: () =>
      (solid ??= doc.buildings.flatMap((b, n) =>
        b.k === 'open' || b.a === 'bridge' ? [] : [block(`house${n}`, b.o, b.g, b.t, b.r)],
      )),
    // the details of the squares near the eye: made when first wanted (one square a frame, all of them when `all`), shown while
    // near, thrown away when far
    update(camera, all = false) {
      const p = camera.position;
      let made = 0;
      for (const D of cellList) {
        const d = Math.hypot(D.x - p.x, D.z - p.z),
          want = d < near + CELL * 0.71;
        if (want && D.mesh === null && (all || !made++)) makeDetails(D);
        if (D.mesh) D.mesh.visible = showDetails && want;
        if (D.mesh && d > near * 2 + CELL) {
          group.remove(D.mesh);
          D.mesh.geometry.dispose();
          detailTris -= D.mesh.geometry.attributes.position.count / 3;
          D.mesh = null;
        }
      }
    },
    // for a test that weighs what the details cost
    showDetails(v) {
      showDetails = v;
    },
    dispose() {
      for (const m of group.children) m.geometry.dispose();
      wallMat.dispose();
      roofMat.dispose();
      detailMat.dispose();
    },
  };
}

// ------------------------------------------------------------------ the details
// the triangles of one square's details, written into arrays that grow as needed: position, normal, colour, pattern
class Pieces {
  constructor() {
    this.n = 0; // vertices
    this.cap = 4096;
    this.a = new Float32Array(this.cap * 12);
  }
  vert(x, y, z, nx, ny, nz, col, k, u, v) {
    if (this.n === this.cap) {
      const b = new Float32Array((this.cap *= 2) * 12);
      b.set(this.a);
      this.a = b;
    }
    const a = this.a,
      i = this.n++ * 12;
    a[i] = x;
    a[i + 1] = y;
    a[i + 2] = z;
    a[i + 3] = nx;
    a[i + 4] = ny;
    a[i + 5] = nz;
    a[i + 6] = col[0];
    a[i + 7] = col[1];
    a[i + 8] = col[2];
    a[i + 9] = k;
    a[i + 10] = u;
    a[i + 11] = v;
  }
  mesh(m) {
    const g = new THREE.BufferGeometry(),
      buf = new THREE.InterleavedBuffer(this.a.slice(0, this.n * 12), 12);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(buf, 3, 3));
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(buf, 3, 6));
    g.setAttribute('aD', new THREE.InterleavedBufferAttribute(buf, 3, 9));
    g.computeBoundingSphere();
    const me = new THREE.Mesh(g, m);
    me.name = 'details';
    me.castShadow = me.receiveShadow = true;
    me.matrixAutoUpdate = false;
    me.raycast = () => {};
    return me;
  }
}
// one quad (two triangles) a, b, c, d of colour col, its pattern k, u along a→b (L m), v up d→a (h m)
function quad(D, a, b, c, d, nn, col, k, L, h) {
  const [nx, ny, nz] = nn;
  D.vert(a[0], a[1], a[2], nx, ny, nz, col, k, 0, h);
  D.vert(b[0], b[1], b[2], nx, ny, nz, col, k, L, h);
  D.vert(c[0], c[1], c[2], nx, ny, nz, col, k, L, 0);
  D.vert(a[0], a[1], a[2], nx, ny, nz, col, k, 0, h);
  D.vert(c[0], c[1], c[2], nx, ny, nz, col, k, L, 0);
  D.vert(d[0], d[1], d[2], nx, ny, nz, col, k, 0, 0);
}
// a box on a wall: from u0 to u1 along the side (t), from w0 to w1 out from it (n), from y0 to y1 up; pattern k on its long faces.
// faces: which to draw, of o (out), i (in, toward the wall), e (the two ends), t (top), u (under)
function wallBox(D, s, u0, u1, w0, w1, y0, y1, col, k, faces) {
  const at = (u, w, y) => [s.ax + s.tx * u + s.nx * w, y, s.az + s.tz * u + s.nz * w],
    L = u1 - u0,
    W = w1 - w0,
    h = y1 - y0,
    k2 = k === 2 ? 2 : 0;
  if (faces.includes('o'))
    quad(D, at(u0, w1, y1), at(u1, w1, y1), at(u1, w1, y0), at(u0, w1, y0), [s.nx, 0, s.nz], col, k, L, h);
  if (faces.includes('i'))
    quad(D, at(u1, w0, y1), at(u0, w0, y1), at(u0, w0, y0), at(u1, w0, y0), [-s.nx, 0, -s.nz], col, k, L, h);
  if (faces.includes('e')) {
    quad(D, at(u0, w0, y1), at(u0, w1, y1), at(u0, w1, y0), at(u0, w0, y0), [-s.tx, 0, -s.tz], col, k2, W, h);
    quad(D, at(u1, w1, y1), at(u1, w0, y1), at(u1, w0, y0), at(u1, w1, y0), [s.tx, 0, s.tz], col, k2, W, h);
  }
  if (faces.includes('t'))
    quad(D, at(u0, w0, y1), at(u1, w0, y1), at(u1, w1, y1), at(u0, w1, y1), [0, 1, 0], col, k2, L, W);
  if (faces.includes('u'))
    quad(D, at(u0, w1, y0), at(u1, w1, y0), at(u1, w0, y0), at(u0, w0, y0), [0, -1, 0], col, 0, L, W);
}
// a board 0.24 m deep under every edge of a roof that no other of its triangles shares
function roofEdges(D, h) {
  const r = h.b.r,
    seen = new Map(),
    key = (k) => `${Math.round(r[k] * 10)},${Math.round(r[k + 1] * 10)},${Math.round(r[k + 2] * 10)}`;
  for (let k = 0; k < r.length; k += 9)
    for (let e = 0; e < 3; e++) {
      const a = k + e * 3,
        c = k + ((e + 1) % 3) * 3,
        ka = key(a),
        kc = key(c),
        id = ka < kc ? ka + '|' + kc : kc + '|' + ka;
      seen.set(id, seen.has(id) ? null : [a, c]);
    }
  const paint =
    h.type === 'chalet' || h.type === 'barn' || h.type === 'bridge' || h.type === 'open'
      ? [0.13, 0.07, 0.033]
      : [0.7, 0.69, 0.66];
  for (const e of seen.values()) {
    if (!e) continue;
    const [a, c] = e;
    const ax = r[a],
      ay = r[a + 1],
      az = r[a + 2],
      bx = r[c],
      by = r[c + 1],
      bz = r[c + 2],
      L = Math.hypot(bx - ax, bz - az);
    if (L < 0.3) continue;
    let nx = (bz - az) / L,
      nz = -(bx - ax) / L;
    if (nx * ((ax + bx) / 2 - h.cx) + nz * ((az + bz) / 2 - h.cz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    quad(D, [ax, ay, az], [bx, by, bz], [bx, by - 0.24, bz], [ax, ay - 0.24, az], [nx, 0, nz], paint, 0, L, 0.24);
  }
}
// balconies and flower boxes of one house, from its sides and the window layout the wall shader paints
function details(D, { b, sides, type, Lt, seed, n }, tier) {
  const g = b.g,
    H = Lt.H,
    chalet = type === 'chalet',
    modern = type === 'modern',
    wood = chalet ? [0.15, 0.08, 0.035] : [0.2, 0.11, 0.05],
    metal = [0.12, 0.12, 0.13],
    boxWood = [0.2, 0.11, 0.05],
    flowers = chalet ? seed < 0.75 : type === 'hotel' && seed > 0.5,
    covered = new Set(); // the windows a balcony stands in front of: no flower box
  // the facades: sides in a straight line, with the wall's top along them
  const fac = [];
  for (const s of sides) {
    const f = fac.at(-1);
    if (f && f.tx * s.tx + f.tz * s.tz > 0.995) {
      f.parts.push(s);
      f.L += s.L;
    } else fac.push({ ...s, parts: [s] });
  }
  if (fac.length > 1 && fac[0].tx * fac.at(-1).tx + fac[0].tz * fac.at(-1).tz > 0.995) {
    const f = fac.pop();
    fac[0] = { ...f, parts: [...f.parts, ...fac[0].parts], L: f.L + fac[0].L };
  }
  for (const f of fac) {
    // the top sampled every 0.25 m; a gable: higher in its middle than at both ends
    const tops = [];
    let u = 0;
    for (const s of f.parts) {
      for (let a = 0; a < s.L; a += 0.25) tops.push([u + a, s.ta + ((s.tb - s.ta) * a) / s.L]);
      u += s.L;
    }
    tops.push([f.L, f.parts.at(-1).tb]);
    const ends = Math.min(tops[0][1], tops.at(-1)[1]),
      peak = Math.max(...tops.map((t) => t[1])),
      gable = peak - ends > 1.2,
      long = !gable && f.L > 7;
    const want = chalet
      ? gable || (long && seed > 0.55)
      : type === 'hotel'
        ? f.L > 6 && (gable || seed > 0.35)
        : modern && long && seed > 0.5;
    if (!want || f.L < 3) continue;
    const depth = chalet ? 1.1 : 1.3,
      levels = chalet && !gable ? [1] : [1, 2, 3, 4, 5, 6];
    for (const s0 of levels) {
      const floor = g + s0 * H;
      // the longest run along the facade where a door onto the balcony fits under the top
      let best = null,
        start = null;
      for (const [uu, t] of tops) {
        if (t - floor >= 2.35) start ??= uu;
        else if (start !== null) {
          if (!best || uu - start > best[1] - best[0]) best = [start, uu];
          start = null;
        }
      }
      if (start !== null && (!best || f.L - start > best[1] - best[0])) best = [start, f.L];
      if (!best) break;
      const u0 = best[0] + 0.35,
        u1 = best[1] - 0.35;
      if (u1 - u0 < 2.2) continue;
      const rail = modern ? metal : wood,
        k = modern ? 3 : 1;
      wallBox(D, f, u0, u1, 0, depth, floor - 0.16, floor, wood, 0, 'oetu'); // the floor
      wallBox(D, f, u0, u1, depth - 0.05, depth, floor, floor + 1.0, rail, k, 'oit'); // the railing
      wallBox(
        D,
        { ...f, tx: f.nx, tz: f.nz, nx: -f.tx, nz: -f.tz, ax: f.ax + f.tx * u0, az: f.az + f.tz * u0 },
        0,
        depth - 0.05,
        -0.05,
        0,
        floor,
        floor + 1.0,
        rail,
        k,
        'oit',
      );
      wallBox(
        D,
        { ...f, tx: f.nx, tz: f.nz, nx: -f.tx, nz: -f.tz, ax: f.ax + f.tx * u1, az: f.az + f.tz * u1 },
        0,
        depth - 0.05,
        0,
        0.05,
        floor,
        floor + 1.0,
        rail,
        k,
        'oit',
      );
      if (flowers && !modern) {
        // geraniums along the railing, outside it
        const a = u0 + 0.25,
          z = Math.min(u1 - 0.25, a + Math.max(1.2, (u1 - u0) * (0.5 + 0.4 * seed)));
        wallBox(D, f, a, z, depth, depth + 0.2, floor + 0.72, floor + 0.92, boxWood, 0, 'oeu');
        wallBox(D, f, a - 0.04, z + 0.04, depth - 0.02, depth + 0.26, floor + 0.92, floor + 1.18, [1, 1, 1], 2, 'oiet');
      }
      for (const s of f.parts) covered.add(`${s.ax},${s.az},${s0}`);
    }
  }
  if (!flowers || tier === 'low') return;
  // a flower box under every window of the rows a balcony does not stand in front of (the windows the shader paints)
  for (const s of sides) {
    if (!s.win) continue;
    const ww = Math.min(Lt.ww, Math.max(s.cw * 0.48, 0.3)),
      slope = (s.tb - s.ta) / s.L;
    for (let st = 0; st < 8; st++) {
      const y0 = st * H + Lt.sill;
      if (y0 + Lt.wh + 0.3 > Math.max(s.ta, s.tb) - g) break;
      if (covered.has(`${s.ax},${s.az},${st}`)) continue;
      if (st === 0 && hash(n, 7) > 0.5) continue; // the ground floor of half of them has none
      for (let i = 0; i < s.win; i++) {
        const uc = MARGIN + (i + 0.5) * s.cw,
          t1 = s.ta + slope * (uc - ww / 2) - g,
          t2 = s.ta + slope * (uc + ww / 2) - g;
        if (y0 + Lt.wh + 0.3 > Math.min(t1, t2)) continue;
        if (s.door && i === Math.floor(s.win / 2) && st === 0) continue;
        const y = g + y0;
        wallBox(D, s, uc - ww / 2 - 0.05, uc + ww / 2 + 0.05, 0.02, 0.24, y - 0.22, y - 0.02, boxWood, 0, 'oe');
        wallBox(D, s, uc - ww / 2 - 0.08, uc + ww / 2 + 0.08, 0.0, 0.3, y - 0.02, y + 0.22, [1, 1, 1], 2, 'oet');
      }
    }
  }
}
