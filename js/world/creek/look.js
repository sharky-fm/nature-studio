// How the creek's rocks look: one BatchedMesh for the big ones (each in the level of detail its distance asks for), a few instanced
// meshes for the cobbles round the camera, and the stone itself. Drawn exactly where js/world/creek/plan.js says.
//
// The stone (schist): silver-grey with a sheen on the flat faces, thin dark and light bands on the broken sides, where one sees the
// edges of its sheets, rust where iron came out, a vein of quartz in some, flakes of mica that flash in the sun. Wet and dark up to a line a
// hand's breadth over the water, brown with algae under it, paler above, with lichen on top and moss where it is shaded or holds earth.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { FLOOR, uniforms } from '../../render/look-materials.js';
import { defineMaterial, newMat } from '../../render/materials.js';

// metres from the camera where a rock of half width 1 goes to its next level (a smaller one sooner)
const LEVELS = [11, 30, 85],
  FAR = 240;
const hash = (ix, iz, salt) => {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- the stone
// Per instance, in the place of a colour: x the height of the water (a plane: x + its fall times the place; far below for a dry rock), y its
// fall east and south as 33 x 33 steps plus, after the point, how much moss, z its own number 0 .. 1 (packed below)
const STONE = `
  vec3 rP, rB, rS, rBump = vec3( 0.0 ); float rWet = 0.0, rMoss = 0.0, rMica = 0.0, rDist = 0.0, rDeep = 0.0, rSunk = 0.0;
  const vec3 BED = vec3( 0.046, 0.047, 0.034 );
  vec3 rStone( vec3 w, vec3 N, vec4 bed, vec3 own ) {
    float pack_ = floor( own.y ); own.y -= pack_; vec2 lean = ( vec2( floor( pack_ / 33.0 + 0.001 ), mod( pack_ + 0.001, 33.0 ) - 0.001 ) - 16.0 ) * 0.02; own.x += dot( lean, w.xz );
    rB = normalize( bed.xyz ); rDist = length( vViewPosition ); vec3 T1 = normalize( cross( rB, vec3( 0.31, 0.17, 0.93 ) ) ), T2 = cross( rB, T1 ); w += own.z * vec3( 17.0, 0.0, 31.0 );
    #ifdef COBBLE
    if ( rDist > 10.0 ) {   // far off a cobble is a few points of one colour
      vec3 c = mix( vec3( 0.150, 0.146, 0.134 ), vec3( 0.225, 0.224, 0.215 ), fract( own.z * 9.1 ) ) * mix( 0.62, 1.35, fract( own.z * 13.7 ) ); c = mix( c, vec3( 0.38, 0.36, 0.32 ), step( 0.93, fract( own.z * 5.1 ) ) ); c = mix( c, c * vec3( 1.25, 0.95, 0.72 ), step( 0.6, fract( own.z * 3.7 ) ) );
      float h = w.y - own.x; rWet = 1.0 - smoothstep( 0.03, 0.08, h ); rDeep = 1.0 - smoothstep( -0.05, 0.0, h ); return mix( c, c * vec3( 0.33, 0.32, 0.28 ), rWet ) * bed.w;
    }
    #endif
    vec3 p = rP = vec3( dot( w, T1 ), dot( w, T2 ), dot( w, rB ) ), n = vec3( dot( N, T1 ), dot( N, T2 ), dot( N, rB ) ); float flat_ = smoothstep( 0.45, 0.85, abs( n.z ) ), close = 1.0 - smoothstep( 7.0, 26.0, rDist );
    // the picture of rock laid on the flat faces; on the sides it is pressed together across the sheets
    vec2 a = p.xy * 0.62, b = vec2( p.x, p.z * 2.6 ) * 0.62, c = vec2( p.y, p.z * 2.6 ) * 0.62, bx = dFdx( b ), by = dFdy( b ), cx = dFdx( c ), cy = dFdy( c ); bool turn = abs( n.x ) > abs( n.y ); vec2 s = turn ? c : b, sx = turn ? cx : bx, sy = turn ? cy : by; rS = turn ? T2 : T1;
    vec3 pic = texture( uFloorA, vec3( a, 4.0 ) ).rgb * flat_ + textureGrad( uFloorA, vec3( s, 4.0 ), sx, sy ).rgb * ( 1.0 - flat_ ); float l = dot( pic, vec3( 0.333 ) ) / 0.105;
    #ifndef COBBLE
    if ( close > 0.0 ) { vec2 f = texture( uFloorN, vec3( a, 4.0 ) ).xy * 2.0 - 1.0, g = textureGrad( uFloorN, vec3( s, 4.0 ), sx, sy ).xy * 2.0 - 1.0; rBump = ( ( T1 * f.x - T2 * f.y ) * flat_ * 0.75 + ( rS * g.x * 0.7 - rB * g.y * 1.2 ) * ( 1.0 - flat_ ) ) * close; }
    #endif
    // the sheets, seen from the side: bands a finger wide in bands a hand wide, bent a little
    float warp = nsBlob( p.xy * 1.1 + 3.0 ) * 1.6, along = dot( p.xy, vec2( 0.8, 0.6 ) ), h = p.z * 17.0 + warp, band = nsBlob( vec2( h, along * 0.5 ) ), fine = nsBlob( vec2( h * 3.7 + 9.0, along * 1.3 ) ), edge = ( 1.0 - flat_ ) * ( 1.0 - smoothstep( 18.0, 60.0, rDist ) );
    #ifndef COBBLE
    if ( edge > 0.02 && close > 0.0 ) rBump += rB * ( nsBlob( vec2( h + 0.22, along * 0.5 ) ) - band + 0.5 * ( nsBlob( vec2( h * 3.7 + 9.35, along * 1.3 ) ) - fine ) ) * -1.5 * edge * close;
    #endif
    float big = nsBlob( p.xy * 0.9 + own.z * 40.0 ), mid = nsBlob( p.xy * 3.3 + p.z * 2.0 ), dust = nsBlob( p.xy * 9.0 + p.z * 5.0 );
    vec3 col = mix( vec3( 0.150, 0.146, 0.134 ), vec3( 0.232, 0.231, 0.222 ), clamp( big * 0.6 + mid * 0.5 + ( own.z - 0.5 ) * 0.5, 0.0, 1.0 ) );
    col = mix( col, vec3( 0.205, 0.140, 0.082 ), 0.62 * smoothstep( 0.60, 0.84, big * 0.55 + mid * 0.30 + 0.28 * fract( own.z * 7.3 ) ) );   // rust
    #ifdef COBBLE
    col *= mix( 0.62, 1.35, fract( own.z * 13.7 ) ); col = mix( col, vec3( 0.40, 0.38, 0.34 ), step( 0.93, fract( own.z * 5.1 ) ) ); col = mix( col, col * vec3( 1.25, 0.95, 0.72 ), step( 0.6, fract( own.z * 3.7 ) ) );   // some of white quartz, some brown
    #endif
    col *= mix( 1.0, 0.46 + 0.74 * band * mix( 1.0, 0.55 + 0.9 * fine, 0.7 ) + 0.18, edge ) * mix( 1.0, l, 0.62 );
    #ifndef COBBLE
    if ( close > 0.0 && own.z > 0.55 ) { float q = nsBlob( p.xy * 1.3 + p.z * 0.9 + own.z * 90.0 ) - 0.5; col = mix( col, vec3( 0.50, 0.49, 0.45 ), close * 0.75 * ( 1.0 - smoothstep( 0.004, 0.016 + 0.02 * mid, abs( q ) ) ) * smoothstep( 0.35, 0.6, big ) ); }
    #endif
    // ---- water: w.y is measured from the sheet
    float above = w.y - own.x, uneven = ( nsBlob( p.xy * 2.6 + p.z ) - 0.5 ) * 0.05 + ( dust - 0.5 ) * 0.022, line = above - 0.055 + uneven; rWet = 1.0 - smoothstep( -0.006, 0.020, line ); rDeep = 1.0 - smoothstep( -0.05, 0.0, above ); float face = smoothstep( 0.10, 0.22, length( lean ) ); rDeep *= 1.0 - face; rWet *= 1.0 - 0.45 * face;   // face: it stands in falling water, which runs over it here and there
    float damp = 1.0 - smoothstep( 0.0, 0.16, line );
    // ---- what lives on it
    float up = N.y * 0.5 + 0.5, shady = 0.5 - 0.5 * dot( normalize( N.xz + 1e-4 ), normalize( uNsSunDir.xz ) ) * length( N.xz ), dry = smoothstep( 0.04, 0.30, line );
    float li = nsBlob( p.xy * 6.1 + own.z * 11.0 ) * 0.55 + nsBlob( p.xy * 15.0 + p.z * 9.0 ) * 0.25 + big * 0.30; col = mix( col * mix( 1.0, 1.14, dry ), vec3( 0.315, 0.335, 0.272 ) * ( 0.75 + 0.4 * dust ), 0.62 * smoothstep( 0.57, 0.66, li ) * dry * smoothstep( 0.35, 0.8, up ) );
    vec3 gdx = dFdx( w ), gdy = dFdy( w ), from = abs( N ); bool top = from.y > 0.60; bool east = from.x > from.z; vec3 green = textureGrad( uFloorA, vec3( ( top ? w.xz : east ? w.zy : w.xy ) * 0.9, 2.0 ), ( top ? gdx.xz : east ? gdx.zy : gdx.xy ) * 0.9, ( top ? gdy.xz : east ? gdy.zy : gdy.xy ) * 0.9 ).rgb;   // laid on from the side it faces, or it would run down in streaks
    float grows = own.y * 0.95 + up * 0.62 + shady * 0.34 + ( 1.0 - bed.w ) * 0.35 + ( mid - 0.5 ) * 0.55 + ( big - 0.5 ) * 0.5 + ( green.g - 0.055 ) * 3.0;
    rMoss = smoothstep( 1.28, 1.52, grows ) * smoothstep( 0.02, 0.11, line ); col = mix( col, green * vec3( 1.45, 1.42, 1.15 ) * ( 0.75 + 0.6 * dust ), rMoss );
    float slime = ( damp * 0.35 + 0.45 * rDeep ) * ( 1.0 - rMoss ); col = mix( col, vec3( 0.066, 0.062, 0.028 ) * ( 0.6 + 0.8 * l * 0.6 ), slime );
    col = mix( col, col * vec3( 0.33, 0.32, 0.30 ), rWet ); rBump *= 1.0 - 0.75 * rMoss; rMica = ( 1.0 - rMoss ) * ( 1.0 - 0.6 * rWet );
    col *= mix( 0.42, 1.0, bed.w );
    #ifndef COBBLE
    rSunk = smoothstep( 0.015, 0.16, - above ) * ( 1.0 - face ); col = mix( col, BED * ( 0.7 + 0.6 * dust ), rSunk * 0.92 );   // under water a rock goes over into the bed, as silt and weed make it, and is not a dark box on which the stone floats. (Not in a fall: there it is bare)
    #endif
    return col;
  }`;
function stone(cobble) {
  const m = newMat('creekRock');
  m.defines = { ...m.defines, NS_MATTE: '', ...(cobble ? { COBBLE: '' } : {}) };
  return addShaderHook(m, `ns-creek-stone${cobble ? '-small' : ''}`, (sh) => {
    uniforms(sh, { uFloorA: FLOOR.a, uFloorN: FLOOR.n, ...(cobble ? { uReach } : {}) });
    const M = cobble ? 'instanceMatrix' : 'batchingMatrix';
    injectAfter(
      sh,
      'vertex',
      'common',
      `attribute vec4 bed; varying vec4 vBed;${cobble ? ' attribute float own; uniform vec4 uReach;' : ''}`,
    );
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      `vBed = vec4( mat3( modelMatrix ) * ( mat3( ${M} ) * bed.xyz ), bed.w );${cobble ? ' { float d = distance( ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xz, uReach.xz ) / uReach.w; transformed *= smoothstep( 0.0, 0.14, 1.0 - d * ( 0.4 + 0.6 * d ) - own * 0.82 ); }' : ''}`,
    );
    injectAfter(
      sh,
      'fragment',
      'common',
      'precision highp sampler2DArray; uniform sampler2DArray uFloorA, uFloorN; varying vec4 vBed;',
    );
    injectAfter(sh, 'fragment', 'lights_pars_begin', STONE);
    injectAfter(
      sh,
      'fragment',
      'color_fragment',
      'diffuseColor.rgb = rStone( cameraPosition - vViewPosition * mat3( viewMatrix ), normalize( vNormal * mat3( viewMatrix ) ), vBed, vColor.rgb );',
    );
    injectAfter(
      sh,
      'fragment',
      'roughnessmap_fragment',
      'roughnessFactor = mix( mix( 0.80, 0.97, rMoss ), 0.30, rWet * ( 1.0 - rMoss ) );',
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      'normal = normalize( mix( normalize( normal + ( viewMatrix * vec4( rBump, 0.0 ) ).xyz * mix( 0.85, 0.35, rWet ) ), ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz, rSunk * 0.85 ) );',
    );
    // a wet stone mirrors a little of the sky; a flake of mica here and there catches the sun
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_end',
      `{ vec3 wN = normalize( normal * mat3( viewMatrix ) ), V = normalize( vViewPosition * mat3( viewMatrix ) ); float f = 0.02 + 0.22 * pow( 1.0 - saturate( dot( wN, V ) ), 5.0 );
      reflectedLight.indirectSpecular += nsSkyOn( reflect( - V, wN ) ) * f * rWet * ( 1.0 - rDeep ) * mix( 0.35, 1.0, nsOpen );
      ${cobble ? '' : `if ( rDist < 8.0 && rMica > 0.0 ) { vec3 q = floor( rP * 170.0 ); float a = nsHash( q.xy + q.z * 7.0 ); if ( a > 0.955 ) { vec3 j = vec3( nsHash( q.yz + 3.0 ), nsHash( q.zx + 7.0 ), nsHash( q.xy + 11.0 ) ) - 0.5, H = normalize( V + uNsSunDir ); reflectedLight.directSpecular += nsSunLight * rMica * 0.55 * ( 1.0 - smoothstep( 3.0, 8.0, rDist ) ) * pow( saturate( dot( normalize( wN + j * 0.9 ), H ) ), 60.0 ); } }`} }`,
    );
  });
}

// ---------------------------------------------------------------- the meshes
const geometryOf = (shape, l) => {
  const L = shape.lods[l],
    n = L.position.length / 3,
    g = new THREE.BufferGeometry(),
    bed = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    bed.set(shape.bed, i * 4);
    bed[i * 4 + 3] = L.open[i];
  }
  g.setAttribute('position', new THREE.BufferAttribute(L.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(L.normal, 3));
  g.setAttribute('bed', new THREE.BufferAttribute(bed, 4));
  g.setIndex(new THREE.BufferAttribute(L.index, 1));
  return g;
};
const uReach = { value: new THREE.Vector4(0, 0, 0, 1) }; // where the camera was when the cobbles were laid out (x, z), how far they reach (w)
const _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _p = new THREE.Vector3(),
  _s = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _n = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0);
let defined = false;
const steps = (v) => Math.max(0, Math.min(32, Math.round(v / 0.02) + 16));
// the water round a rock as a plane, and its moss, packed as the stone's shader reads them
function water(r, L, moss, groundAt, o) {
  if (r.water < -900) return o.set(r.ground - 3, 544 + Math.max(0.02, Math.min(0.98, moss)), r.tone);
  // the plane that fits best to where the water really stands, from its middle and eight places round it
  let n = 0,
    mx = 0,
    mz = 0,
    mh = 0,
    xx = 0.12,
    zz = 0.12,
    xz = 0,
    xh = 0,
    zh = 0;
  const P = [];
  for (let a = 0; a < 9; a++) {
    const u = a < 8 ? Math.cos(a * 0.7854) * 0.95 : 0,
      v = a < 8 ? Math.sin(a * 0.7854) * 0.95 : 0,
      x = r.x + u * r.k,
      z = r.z + v * r.k,
      h = L.at(x, z);
    if (h > groundAt(x, z)) {
      P.push([u * r.k, v * r.k, h]);
      n++;
      mx += u * r.k;
      mz += v * r.k;
      mh += h;
    }
  }
  let i = 16,
    j = 16,
    c = r.water;
  if (n > 2) {
    mx /= n;
    mz /= n;
    mh /= n;
    for (const [u, v, h] of P) {
      xx += (u - mx) ** 2;
      zz += (v - mz) ** 2;
      xz += (u - mx) * (v - mz);
      xh += (u - mx) * (h - mh);
      zh += (v - mz) * (h - mh);
    }
    const D = xx * zz - xz * xz;
    i = steps((xh * zz - zh * xz) / D);
    j = steps((zh * xx - xh * xz) / D);
    c = mh - (i - 16) * 0.02 * mx - (j - 16) * 0.02 * mz;
  }
  // one that stands over a drop has no one waterline: it is wet up to the lowest water round it, and bare above
  {
    let off = 0,
      low = Infinity;
    for (const [u, v, h] of P) {
      off = Math.max(off, Math.abs(h - c - (i - 16) * 0.02 * u - (j - 16) * 0.02 * v));
      low = Math.min(low, h);
    }
    if (off > 0.22) {
      i = j = 16;
      c = low;
    }
  }
  return o.set(
    c - (i - 16) * 0.02 * r.x - (j - 16) * 0.02 * r.z,
    i * 33 + j + Math.max(0.02, Math.min(0.98, moss)),
    r.tone,
  );
}

// closed(x, z): how closed the crowns are over a place, 0 .. 1 (more moss in the shade)
export class CreekRocks {
  constructor(plan, { closed = () => 0.6, groundAt }) {
    if (!defined) {
      defined = true;
      defineMaterial('creekRock', { type: 'standard', roughness: 0.8, metalness: 0, shadow: 'both' });
    }
    this.plan = plan;
    this.groundAt = groundAt;
    this.group = new THREE.Group();
    this.group.name = 'creek rocks';
    this.detail = 1;
    this.cover = 1;
    this.at = null;
    this.work = null;
    const used = plan.shapes.filter((s) => s.kind !== 'cobble');
    let v = 0,
      i = 0;
    for (const s of used)
      for (const l of s.lods) {
        v += l.position.length / 3;
        i += l.index.length;
      }
    const b = (this.big = new THREE.BatchedMesh(plan.rocks.length, v, i, stone(false)));
    b.name = 'creek rocks';
    b.sortObjects = true;
    b.renderOrder = -5; // from the front, and before the ground: what they hide is then never shaded (the cobbles come after it: half of each is in it)
    b.castShadow = b.receiveShadow = true;
    b.raycast = () => {};
    b.frustumCulled = false;
    const ids = new Map();
    for (const s of used)
      ids.set(
        s.id,
        s.lods.map((_, l) => {
          const g = geometryOf(s, l),
            id = b.addGeometry(g);
          g.dispose();
          return id;
        }),
      );
    this.items = plan.rocks.map((r) => {
      const id = b.addInstance(ids.get(r.shape)[0]);
      b.setMatrixAt(
        id,
        _m.compose(_p.set(r.x, r.y, r.z), _q.setFromAxisAngle(UP, r.yaw), _s.set(r.k, r.k * r.ky, r.k)),
      );
      const shade = closed(r.x, r.z);
      b.setColorAt(
        id,
        water(
          r,
          plan.level,
          (r.moss * 0.75 + 0.25) * (0.45 + 0.55 * shade) * (r.role === 'step' ? 0.45 : 1),
          groundAt,
          _c,
        ),
      );
      return { r, id, geo: ids.get(r.shape), lod: -1 };
    });
    this.group.add(b);
    // cobbles: the first four shapes near by, then fewer and simpler ones
    const C = plan.shapes.filter((s) => s.kind === 'cobble');
    this.small = [
      [0, 4, 900],
      [1, 4, 3600],
      [2, 3, 8000],
    ].map(([l, n, room]) =>
      C.slice(0, n).map((s) => {
        const cap = Math.ceil((room / n) * 1.4),
          o = new THREE.InstancedMesh(geometryOf(s, l), (this.pebble ??= stone(true)), cap);
        o.geometry.setAttribute('own', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
        o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        o.name = `creek cobbles ${l}`;
        o.count = 0;
        o.visible = false;
        o.frustumCulled = false;
        o.receiveShadow = true;
        o.castShadow = false;
        o.raycast = () => {};
        this.group.add(o);
        return o;
      }),
    );
  }
  // detail: 1 = as near as it can, 0.5 = every level at half the way; cover 0 .. 1: how many cobbles
  setQuality(detail, cover) {
    this.detail = detail;
    this.cover = cover;
    this.at = null;
    this.eye = null;
  }
  update(camera) {
    const c = camera.position;
    if (!this.eye || this.eye.distanceToSquared(c) > 1) {
      (this.eye ||= new THREE.Vector3()).copy(c);
      for (const o of this.items) {
        const r = o.r,
          d = Math.max(0, Math.hypot(r.x - c.x, r.y - c.y, r.z - c.z) - r.k) / (r.k * this.detail);
        let l = d < LEVELS[0] ? 0 : d < LEVELS[1] ? 1 : d < LEVELS[2] ? 2 : d < FAR ? 3 : 4;
        if (o.lod >= 0 && l !== o.lod && Math.abs(l - o.lod) === 1) {
          const line = LEVELS[Math.min(l, o.lod)] ?? FAR;
          if (Math.abs(d - line) < line * 0.06) l = o.lod;
        }
        if (l === o.lod) continue;
        o.lod = l;
        this.big.setVisibleAt(o.id, l < 4);
        if (l < 4) this.big.setGeometryIdAt(o.id, o.geo[l]);
      }
    }
    const up = c.y - this.groundAt(c.x, c.z),
      reach = (this.reach = 40 * (0.45 + 0.55 * this.cover) * this.detail ** 0.5);
    for (const list of this.small) for (const o of list) o.visible = o.count > 0 && up < 40;
    if (
      up < 45 &&
      (!this.at || Math.hypot(this.at.x - c.x, this.at.z - c.z) > 4 || Math.abs(this.at.y - up) > 5) &&
      !this.work
    )
      this.work = this.lay(c.x, c.z, reach, Math.max(0, up - 1.7));
    if (this.work) {
      const until = performance.now() + (this.at ? 1.2 : 1e9);
      while (performance.now() < until)
        if (this.work.next().done) {
          this.work = null;
          break;
        }
    }
  }
  // every cobble has its own square on the ground and is always the same one there
  *lay(cx, cz, reach, up) {
    // up: how far the camera is above the height of a person

    const S = this.plan.stream.typical > 8 ? 0.32 : 0.28,
      R = reach + 5,
      P = this.plan,
      O = {},
      n = this.small.map((l) => l.map(() => 0)),
      N = this.small.map((l) =>
        l.map(
          (o) =>
            (o.userData.next ??= {
              m: new Float32Array(o.instanceMatrix.array.length),
              c: new Float32Array(o.instanceColor.array.length),
              w: new Float32Array(o.geometry.attributes.own.count),
            }),
        ),
      ),
      g = this.groundAt,
      L = P.level,
      most = this.cover;
    for (let ix = Math.floor((cx - R) / S); ix <= (cx + R) / S; ix++) {
      yield;
      let d4 = 1,
        jz = null;
      for (let iz = Math.floor((cz - R) / S); iz <= (cz + R) / S; iz++) {
        const k4 = iz >> 3;
        if (jz !== k4) {
          jz = k4;
          d4 = L.shore(ix * S, (k4 * 8 + 4) * S);
        }
        if (d4 < -6) continue; // nothing far from the water: asked once for eight squares
        const own = hash(ix, iz, 3);
        if (own > most) continue;
        const x = (ix + hash(ix, iz, 1)) * S,
          z = (iz + hash(ix, iz, 2)) * S,
          d = Math.hypot(x - cx, z - cz);
        if (d > R || 1 - (Math.max(0, d - 5) / reach) * (0.4 + (0.6 * Math.max(0, d - 5)) / reach) < own * 0.82)
          continue;
        const share = P.gravel(x, z, O),
          h = hash(ix, iz, 4);
        if (h > share * 0.95) continue;
        const big = hash(ix, iz, 5),
          k = 0.03 + 0.05 * hash(ix, iz, 6) + (big < 0.22 + 0.22 * (O.riffle || 0) ? 0.03 + 0.1 * hash(ix, iz, 7) : 0),
          e = Math.sqrt(d * d + up * up) / this.detail,
          l = e < 2.6 || (k > 0.12 && e < 5) ? 0 : e < 7 || (k > 0.12 && e < 11) ? 1 : 2,
          v = Math.floor(hash(ix, iz, 8) * this.small[l].length),
          o = this.small[l][v],
          i = n[l][v];
        if (i >= o.instanceMatrix.count) continue;
        const y = g(x, z);
        /* none hangs on a steep face */ if (d > 19 && L.at(x, z) > y + 0.06) continue;
        const sx = (g(x + 0.3, z) - g(x - 0.3, z)) / 0.6,
          sz = (g(x, z + 0.3) - g(x, z - 0.3)) / 0.6;
        if (sx * sx + sz * sz > 0.42) continue;
        n[l][v]++;
        const w = L.at(x, z),
          T = N[l][v];
        _n.set(-sx, 1, -sz).normalize();
        _m.compose(
          _p.set(x, y - k * 0.1, z),
          _q.setFromUnitVectors(UP, _n).multiply(_q2.setFromAxisAngle(UP, hash(ix, iz, 9) * 6.283)),
          _s.set(k, k * (0.75 + 0.5 * hash(ix, iz, 10)), k),
        ).toArray(T.m, i * 16);
        T.c[i * 3] = w === w ? w : y - 3;
        T.c[i * 3 + 1] = 544.02;
        T.c[i * 3 + 2] = hash(ix, iz, 11);
        T.w[i] = own;
      }
    }
    this.small.forEach((list, l) =>
      list.forEach((o, v) => {
        const T = N[l][v],
          A = o.instanceMatrix,
          C = o.instanceColor,
          W = o.geometry.attributes.own;
        [A.array, T.m] = [T.m, A.array];
        [C.array, T.c] = [T.c, C.array];
        [W.array, T.w] = [T.w, W.array];
        o.count = n[l][v];
        for (const b of [A, C, W]) {
          b.clearUpdateRanges();
          b.addUpdateRange(0, o.count * b.itemSize);
          b.needsUpdate = true;
        }
      }),
    );
    (this.at ||= new THREE.Vector3()).set(cx, up + 1.7, cz);
    uReach.value.set(cx, 0, cz, reach + 0.01);
    this.laid = n.map((l) => l.reduce((a, b) => a + b, 0));
  }
  dispose() {
    this.group.removeFromParent();
    this.big.dispose();
    this.big.material.dispose();
    for (const l of this.small)
      for (const o of l) {
        o.geometry.dispose();
        o.dispose();
      }
    this.pebble?.dispose();
  }
}
