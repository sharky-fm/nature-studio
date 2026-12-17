// What the rocks and the bed do to the water one sees (js/world/water.js draws the sheet; this is laid over its material, so it stays
// as it is where there is no plan of a creek): riffles that run quick, rough and white-flecked over cobbles one can see, pools that lie
// still, deep and green between them, and round every rock near the camera the cushion, the parting threads, the v and its foam, from
// the picture of js/world/creek/wake.js, which is drawn again a few metres ahead of who walks. Where a brook falls over a step (the sheet
// is steep there) the water is white threads that run down between the dark rocks, and it boils where they come down.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { uniforms } from '../../render/look-materials.js';
import { HIGH, SIDE, SIZE, STEP, fillWake } from './wake.js';

const REACH = (SIZE * STEP) / 2; // m: half of the picture's side
const picture = () => {
  const d = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = 128;
  const t = new THREE.DataTexture(d, SIZE, SIZE);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.name = 'creek wakes';
  return t;
};

export class CreekWater {
  // sheet: the mesh of js/world/water.js. Every corner of it gets: metres down the creek, metres across, riffle 0 .. 1, and 1 + how much it boils there
  constructor(plan, sheet) {
    this.plan = plan;
    this.on = true;
    this.maps = [picture(), picture()];
    this.front = 0;
    this.at = null;
    this.work = null;
    // where water comes down on a place from a steep piece of the sheet within 3 m of it, and above it, it boils (only a brook falls like that)
    const T = plan.stream,
      L = plan.level,
      tilts = new Map(),
      tilt = (x, z) => {
        const k = Math.round(x) * 8192 + Math.round(z);
        let t = tilts.get(k);
        if (t === undefined) {
          t = Math.hypot(L.at(x + 0.5, z) - L.at(x - 0.5, z), L.at(x, z + 0.5) - L.at(x, z - 0.5));
          tilts.set(k, (t = t === t ? t : 0));
        }
        return t;
      };
    const boil = (x, z) => {
      if (T.typical > 8 || tilt(x, z) > 0.8) return 0;
      let b = 0;
      const y = L.at(x, z);
      for (let u = -3; u <= 3; u++)
        for (let v = -3; v <= 3; v++) {
          const d = Math.hypot(u, v);
          if (d > 3.2 || tilt(x + u, z + v) < 0.55 || !(L.at(x + u, z + v) > y + 0.2)) continue;
          b = Math.max(b, 1 - Math.max(0, d - 0.6) / 2.6);
        }
      return b;
    };
    const p = sheet.geometry.attributes.position,
      a = new Float32Array(p.count * 4),
      o = {};
    for (let i = 0; i < p.count; i++) {
      const q = T.at(p.getX(i), p.getZ(i), o);
      if (q) a.set([o.s, o.n, o.riffle, 1 + boil(p.getX(i), p.getZ(i))], i * 4);
    }
    sheet.geometry.setAttribute('creek', new THREE.BufferAttribute(a, 4));
    this.u = { uWake: { value: this.maps[0] }, uWakeAt: { value: new THREE.Vector4(0, 0, 0, 0) } };
    if (sheet.userData.sierra) {
      const s = sheet.userData.sierra;
      s.bindWake(this.u);
      if (s.origMat) dress(s.origMat, this.u);
    } else {
      dress(sheet.material, this.u);
    }
  }
  setQuality(on) {
    this.on = on;
    if (!on) this.u.uWakeAt.value.w = 0;
    this.at = null;
    this.work = null;
  }
  update(camera) {
    if (!this.on) return;
    const c = camera.position;
    if (!this.work && (!this.at || Math.hypot(this.at.x - c.x, this.at.z - c.z) > 7)) {
      const x = Math.round(c.x / STEP) * STEP,
        z = Math.round(c.z / STEP) * STEP,
        R = REACH + 8;
      this.next = { x, z };
      this.work = fillWake(
        this.plan.rocks.filter((r) => r.wake && Math.abs(r.x - x) < R && Math.abs(r.z - z) < R),
        x - REACH + STEP / 2,
        z - REACH + STEP / 2,
        this.maps[1 - this.front].image.data,
      );
    }
    if (!this.work) return;
    const until = performance.now() + (this.at ? 1.5 : 1e9);
    while (performance.now() < until)
      if (this.work.next().done) {
        this.work = null;
        this.front = 1 - this.front;
        const t = this.maps[this.front];
        t.needsUpdate = true;
        this.at = this.next;
        this.u.uWake.value = t;
        this.u.uWakeAt.value.set(this.at.x - REACH, this.at.z - REACH, 1 / (2 * REACH), 1);
        break;
      }
  }
  dispose() {
    for (const t of this.maps) t.dispose();
  }
}

function dress(material, u) {
  addShaderHook(material, 'ns-creek-water', (sh) => {
    uniforms(sh, u);
    injectAfter(sh, 'vertex', 'common', 'attribute vec4 creek; varying vec4 vCreek; varying float vTilt;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'vCreek = creek; vTilt = length( normal.xz ) / max( normal.y, 0.2 );');
    injectAfter(
      sh,
      'fragment',
      'common',
      'uniform sampler2D uWake; uniform vec4 uWakeAt; varying vec4 vCreek; varying float vTilt; vec4 cWake = vec4( 0.0 ); vec2 cUv; float cIn = 0.0, cRif = 0.0, cFoam = 0.0, cFall = 0.0;',
    );
    injectAfter(
      sh,
      'fragment',
      'lights_pars_begin',
      `
      // a pattern that is carried down the creek at v metres a second, in two beats that fade into each other
      float cRun( vec2 q, float v, vec2 k ) { float t = uNsTime * 0.5, a = fract( t ), b = fract( t + 0.5 ); return mix( nsBlob( ( q - vec2( a * v * 2.0, 0.0 ) ) * k + floor( t ) * 3.7 ), nsBlob( ( q - vec2( b * v * 2.0, 0.0 ) ) * k + floor( t + 0.5 ) * 5.3 + 19.0 ), abs( 2.0 * a - 1.0 ) ); }
      float cRipple( vec2 q, float v ) { return cRun( q, v, vec2( 1.9, 2.6 ) ) * 0.9 + cRun( mat2( 0.83, 0.55, -0.55, 0.83 ) * q + 4.7, v, vec2( 4.6, 6.4 ) ) * 0.42 + nsBlob( q * 9.0 - vec2( uNsTime * v * 2.0, uNsTime * 0.4 ) ) * 0.14; }`,
    );
    // after the sheet's own colour is there (color_fragment comes next)
    injectAfter(
      sh,
      'fragment',
      'color_fragment',
      `
      cRif = vCreek.z * min( vCreek.w, 1.0 ); cUv = ( vAt.xz - uWakeAt.xy ) * uWakeAt.z; { vec2 e = min( cUv, 1.0 - cUv ); cIn = uWakeAt.w * smoothstep( 0.0, 0.10, min( e.x, e.y ) ); }
      if ( cIn > 0.0 ) { vec4 k = texture2D( uWake, cUv ); cWake = vec4( ( k.rg * 255.0 - 128.0 ) / 127.0 * vec2( ${SIDE.toFixed(2)}, ${HIGH.toFixed(3)} ), k.ba ) * cIn; }
      if ( vCreek.w > 0.5 ) {
        wOwn = 1.0; vec2 q = vec2( vCreek.x, vCreek.y + cWake.x ); float v = 0.22 + cRif;
        // a pool is green and deep, a riffle clear as glass with its stones under it
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.010, 0.021, 0.013 ), ( 1.0 - cRif ) * deep ); diffuseColor.a = mix( diffuseColor.a, min( diffuseColor.a, 0.46 * wEdge ), smoothstep( 0.1, 0.6, cRif ) ) * mix( 1.0, 0.88, cWake.a );
        // foam. much: says how much of it there is: along threads of the stream and on the crests where it is quick, in the seams behind the rocks,
        // down a fall and where that comes down. What one sees of it are bubbles: bub is their picture, and the more foam there is the more of them
        // stand; single flecks where there is little, a white head with darker gaps where there is much. Far off it is one soft tone.
        float near = 1.0 - smoothstep( 9.0, 30.0, wD ), bendy = nsBlob( q * vec2( 1.7, 3.1 ) + 31.0 ) - 0.5; vec2 r = q + vec2( 0.45, 0.22 ) * bendy;
        float thread = 1.0 - abs( 2.0 * cRun( r, v, vec2( 1.5, 6.0 ) ) - 1.0 ), fleck = cRun( mat2( 0.96, 0.28, -0.28, 0.96 ) * r + 7.0, v, vec2( 7.0, 15.0 ) ), patch_ = nsBlob( vec2( vCreek.x * 0.9 - uNsTime * 0.12, vCreek.y * 1.6 ) );
        float lace = thread * 0.55 + fleck * 0.55, bub = mix( 0.5, cRun( r + 3.0, v, vec2( 26.0, 36.0 ) ) * 0.58 + nsBlob( r * 79.0 - vec2( uNsTime * v * 3.0, 0.0 ) ) * 0.42, near );
        float run = cRif * cRif * smoothstep( 0.46, 1.00, lace * ( 0.55 + 0.80 * patch_ ) ) * 0.68, wake = smoothstep( 0.08, 0.95, cWake.z ) * ( 0.26 + 0.62 * lace );
        // falling: threads a finger wide that run down the face, the more the steeper it is
        cFall = smoothstep( 0.26, 0.80, vTilt ); float boil = clamp( vCreek.w - 1.0, 0.0, 1.0 ), fall = 0.0, shade = 1.0;
        if ( cFall > 0.01 ) {
          vec2 d = vec2( vCreek.x - vAt.y * 0.9, q.y + 0.10 * bendy ); float t1 = cRun( d, 2.4, vec2( 0.55, 3.6 ) ), t2 = cRun( d + 5.0, 3.1, vec2( 1.1, 11.0 ) ), t3 = cRun( d + 11.0, 2.8, vec2( 2.6, 31.0 ) );
          fall = cFall * smoothstep( 0.30, 0.80, t1 * 0.56 + t2 * 0.34 + t3 * 0.20 ); shade = mix( 1.0, 0.42 + 0.62 * t2 + 0.42 * t3, cFall ); bub = mix( bub, t3 * 0.6 + t2 * 0.2 + 0.08, cFall );
        }
        if ( boil > 0.01 ) fall = max( fall, boil * ( 0.28 + 0.75 * ( nsBlob( q * 2.3 + vec2( - uNsTime * 0.9, sin( uNsTime * 0.7 ) * 0.3 ) ) * 0.55 + nsBlob( q * 5.7 + vec2( - uNsTime * 1.7, uNsTime * 0.5 ) ) * 0.45 ) ) );
        float much = clamp( max( max( run, wake ), fall ), 0.0, 1.0 );
        cFoam = smoothstep( bub - 0.10, bub + 0.24, much ) * smoothstep( 0.05, 0.30, much ) * wEdge * ( 1.0 - 0.6 * smoothstep( 60.0, 200.0, wD ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.25, 0.28, 0.27 ), vec3( 0.50, 0.53, 0.52 ), smoothstep( 0.20, 0.80, much ) ) * ( 0.72 + 0.56 * bub ) * shade, cFoam ); diffuseColor.a = max( diffuseColor.a * mix( 1.0, 0.6, cFall ), cFoam * ( 0.55 + 0.37 * much ) );
      }`,
    );
    injectAfter(sh, 'fragment', 'roughnessmap_fragment', 'roughnessFactor = mix( roughnessFactor, 0.75, cFoam );');
    // after the sheet's own ripples: quick water is choppy, a pool nearly still, and the standing waves of the wakes lie in both
    injectAfter(
      sh,
      'fragment',
      'clearcoat_normal_fragment_begin',
      `if ( vCreek.w > 0.5 ) {
      // ripples in the creek's own measure (metres down it, metres across), so that they follow its bends
      vec2 d = vec2( 0.0 ), f = normalize( vFlow + vec2( 1e-4, 0.0 ) ), g = vec2( - f.y, f.x ), q = vec2( vCreek.x, vCreek.y + cWake.x ); float v = 0.22 + cRif, e = 0.05 + wD * 0.004, tall = ( mix( 0.011, 0.030, cRif ) + 0.030 * clamp( vCreek.w - 1.0, 0.0, 1.0 ) ) * ( 1.0 - 0.5 * cWake.a ) * ( 1.0 - 0.8 * smoothstep( 25.0, 140.0, wD ) );
      { float a = cRipple( q, v ), b = cRipple( q + vec2( e, 0.0 ), v ), c = cRipple( q + vec2( 0.0, e ), v ); d = ( f * ( b - a ) + g * ( c - a ) ) / e * tall; }
      if ( cIn > 0.0 ) { float e = ${(1 / SIZE).toFixed(7)}; d += vec2( texture2D( uWake, cUv + vec2( e, 0.0 ) ).g - texture2D( uWake, cUv - vec2( e, 0.0 ) ).g, texture2D( uWake, cUv + vec2( 0.0, e ) ).g - texture2D( uWake, cUv - vec2( 0.0, e ) ).g ) * ${(((255 / 127) * HIGH) / (2 * STEP)).toFixed(4)} * cIn * ( 0.85 + 0.3 * sin( uNsTime * 5.0 + vCreek.x * 4.0 ) ); }
      // the waves that stand in quick water, shorter than an arm, across the stream
      if ( cRif > 0.15 && wD < 60.0 ) { vec2 k = vec2( q.x * 3.1, q.y * 1.5 ); float t = uNsTime * 0.7, h = nsBlob( k + vec2( - t, t * 0.3 ) ); d += f * ( nsBlob( k + vec2( 0.25 - t, t * 0.3 ) ) - h ) / 0.08 * 0.045 * cRif * ( 1.0 - smoothstep( 25.0, 60.0, wD ) ); }
      normal = normalize( ( viewMatrix * vec4( normalize( vec3( - d.x, 1.0, - d.y ) ), 0.0 ) ).xyz ); }`,
    );
    // foam is lit from all sides and mirrors nothing; water that falls or boils is too rough to show the sky
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_end',
      'reflectedLight.directDiffuse = min( reflectedLight.directDiffuse, vec3( mix( 9.0, 0.50, smoothstep( 0.0, 0.3, cFoam ) ) ) ); reflectedLight.indirectSpecular *= ( 1.0 - cFoam ) * ( 1.0 - 0.55 * clamp( vCreek.w - 1.0 + cFall, 0.0, 1.0 ) ); reflectedLight.directSpecular = min( reflectedLight.directSpecular, vec3( 12.0 ) ) * ( 1.0 - cFoam ) * ( vCreek.w > 0.5 ? mix( 0.035, 1.0, smoothstep( 0.66, 0.86, nsBlob( vec2( vCreek.x - uNsTime * 0.6, vCreek.y ) * vec2( 13.0, 24.0 ) ) ) ) : 1.0 );' /* the sun on it: sparks, not a sheet of white */,
    );
  });
}
