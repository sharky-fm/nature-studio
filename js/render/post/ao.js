// Soft shade in corners: trunk feet, between roots, under logs, decks and shrubs (ground-truth ambient occlusion, at half
// resolution). The setting is `ao` in js/render/quality.js (high tier); ?ao=0 and ?ao=1 fix it. ?classic=1 never loads this file.
//
// How, without drawing the scene twice or into a picture of its own: it is one mesh in the middle of the opaque things.
// While it is on, they are drawn in this order (sorted below, whoever made them): ground, trunks, rocks, structures, bodies;
// then this; then grass, plants and leaves; then the sky. So when its turn comes only solid things are on the canvas: it
// copies the canvas's depth into a texture, works out the shade from that, and multiplies the canvas by it. Leaves and
// grass neither throw soft shade nor get any: from their clutter it can only make blotches. Water, shafts of sun and the
// overlay (labels, rings, handles) come later still. A browser that cannot copy the depth gets no shade and one line in the console.
//
//   1  the canvas's depth (4 samples a pixel) → a depth texture             blitFramebuffer
//   2  → metres from the eye, at half size
//   3  → how much of the sky each spot sees within RADIUS, 2 directions x 2 sides x 4 steps
//   4  → smoothed over 4 x 4 spots, not across edges
//   5  the canvas times that, at full size, each pixel from the spots that lie at its own depth; gone by FAR metres
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { Q } from '../../ui/flags.js';
import { defineMaterial, newMat } from '../materials.js';
import { quality } from '../quality.js';

const FAR = 32,
  QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
export const AO = { on: true, works: true, reset() {}, radius: 1.1, strength: 1, power: 1.5, high: 0 }; // high: set by js/render/look.js, 1 = the camera is far above the ground, where none of it would show

// What comes after the soft shade: everything drawn like a leaf, its outline too, and cords (a net makes soot of the boards behind it).
// Far crowns stand beyond FAR and may hide the ground first, as they do without the shade.
const LEAFY =
    /^(leaf|leafOne|leafFirst|leafClose|treeLeaf|treeFirst|cover|blade|rockGrass|cord|squirrelHair|squirrelTail)$/,
  SKY = 'sky';
const rank = (i) => {
  const r = i.material.userData.role;
  return r === SKY
    ? 3
    : i.object.name === 'soft shade'
      ? 1
      : LEAFY.test(r) || i.material.depthFunc === THREE.EqualDepth
        ? 2
        : 0;
}; // EqualDepth: it lights an outline that has to be there before it, or it stays black (2026-12-14)
const order = (a, b) =>
  a.groupOrder - b.groupOrder ||
  rank(a) - rank(b) ||
  a.renderOrder - b.renderOrder ||
  a.material.id - b.material.id ||
  a.z - b.z ||
  a.id - b.id;

export function createAO() {
  const full = new THREE.Vector2(),
    half = new THREE.Vector2(),
    tan = new THREE.Vector2();
  const tex = {
      format: THREE.RedFormat,
      type: THREE.FloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    },
    byte = { ...tex, type: THREE.UnsignedByteType };
  let copy = null,
    far = null,
    raw = null,
    soft = null;
  const U = {
    uDepth: { value: null },
    uFar: { value: null },
    uRaw: { value: null },
    uSoft: { value: null },
    uHalf: { value: half },
    uFull: { value: full },
    uTan: { value: tan },
    uNear: { value: new THREE.Vector2() },
    uPx: { value: 1 },
    uR: { value: 1 },
    uK: { value: 1 },
    uP: { value: 1 },
  };
  defineMaterial('aoPass', { type: 'shader', kind: 'helper', depthTest: false, depthWrite: false, fog: false });
  const pass = (fragmentShader) =>
    newMat('aoPass', {
      uniforms: U,
      vertexShader: QUAD,
      fragmentShader:
        'precision highp float; varying vec2 vUv; uniform sampler2D uDepth, uFar, uRaw, uSoft; uniform vec2 uHalf, uFull, uTan, uNear; uniform float uPx, uR;\n' +
        fragmentShader,
    });
  const METRES = 'float metres( float d ) { return uNear.x * uNear.y / ( uNear.y - d * ( uNear.y - uNear.x ) ); }\n';
  const toFar = pass(
    METRES +
      'void main() { gl_FragColor = vec4( metres( texelFetch( uDepth, ivec2( gl_FragCoord.xy ) * 2, 0 ).r ) ); }',
  );
  const shade = pass(`
    vec3 at( ivec2 p ) { float z = texelFetch( uFar, clamp( p, ivec2( 0 ), ivec2( uHalf ) - 1 ), 0 ).r; return vec3( ( ( vec2( p ) + 0.5 ) / uHalf * 2.0 - 1.0 ) * uTan * z, - z ); }
    void main() {
      ivec2 p = ivec2( gl_FragCoord.xy ); vec3 P = at( p ); if ( - P.z > ${FAR.toFixed(1)} ) { gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 ); return; }
      // which way the surface faces: from the nearer neighbour on each axis, so that an edge does not bend it
      vec3 l = P - at( p - ivec2( 1, 0 ) ), r = at( p + ivec2( 1, 0 ) ) - P, d = P - at( p - ivec2( 0, 1 ) ), u = at( p + ivec2( 0, 1 ) ) - P;
      vec3 N = normalize( cross( abs( l.z ) < abs( r.z ) ? l : r, abs( d.z ) < abs( u.z ) ? d : u ) ), V = normalize( - P );
      float px = min( uR * uPx / - P.z, 72.0 ); if ( px < 1.5 ) { gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 ); return; }
      vec2 q = mod( gl_FragCoord.xy, 4.0 ); float turn = fract( ( floor( q.x ) + floor( q.y ) * 4.0 ) * 0.4375 + 0.0625 ), push = fract( ( floor( q.y ) + floor( q.x ) * 4.0 ) * 0.3125 + 0.09 ), sum = 0.0;
      for ( int s = 0; s < 2; s ++ ) {
        float phi = ( float( s ) + turn ) * 1.5707963; vec2 dir = vec2( cos( phi ), sin( phi ) );
        vec3 D = vec3( dir, 0.0 ), O = D - dot( D, V ) * V, A = normalize( cross( D, V ) ), pN = N - A * dot( N, A ); float len = length( pN ), cosN = clamp( dot( pN, V ) / max( len, 1e-4 ), -1.0, 1.0 ), n = sign( dot( O, pN ) ) * acos( cosN );
        vec2 low = cos( vec2( n + 1.5707963, n - 1.5707963 ) ), best = low;
        for ( int i = 0; i < 4; i ++ ) {
          float t = ( float( i ) + push ) / 4.0; t = t * t; vec2 o = dir * max( t * px, float( i ) + 1.0 );
          vec3 a = at( p + ivec2( round( o ) ) ) - P, b = at( p - ivec2( round( o ) ) ) - P; float la = length( a ), lb = length( b );
          // what is farther away than the reach counts for less, so a twig far in front throws no halo
          best.x = max( best.x, mix( low.x, dot( a, V ) / la, clamp( 2.0 - 2.0 * la / uR, 0.0, 1.0 ) ) ); best.y = max( best.y, mix( low.y, dot( b, V ) / lb, clamp( 2.0 - 2.0 * lb / uR, 0.0, 1.0 ) ) );
        }
        vec2 h = vec2( acos( clamp( best.x, -1.0, 1.0 ) ), - acos( clamp( best.y, -1.0, 1.0 ) ) ); h = n + clamp( h - n, -1.5707963, 1.5707963 );
        vec2 arc = - cos( 2.0 * h - n ) + cosN + 2.0 * h * sin( n ); sum += len * 0.25 * ( arc.x + arc.y );
      }
      gl_FragColor = vec4( clamp( sum * 0.5, 0.0, 1.0 ) );
    }`);
  const blur =
    pass(`void main() { ivec2 p = ivec2( gl_FragCoord.xy ), m = ivec2( uHalf ) - 1; float z = texelFetch( uFar, p, 0 ).r; if ( z > ${FAR.toFixed(1)} ) { gl_FragColor = vec4( 1.0 ); return; } float s = 0.0, w = 0.0, k = 14.0 / z;
      for ( int y = -2; y < 2; y ++ ) for ( int x = -2; x < 2; x ++ ) { ivec2 q = clamp( p + ivec2( x, y ), ivec2( 0 ), m ); float a = max( 0.02, 1.0 - abs( texelFetch( uFar, q, 0 ).r - z ) * k ); s += a * texelFetch( uRaw, q, 0 ).r; w += a; }
      gl_FragColor = vec4( s / w ); }`);
  const lay = newMat('aoPass', {
    uniforms: U,
    vertexShader: QUAD,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    fragmentShader:
      'precision highp float; varying vec2 vUv; uniform sampler2D uDepth, uFar, uSoft; uniform vec2 uHalf, uNear; uniform float uK, uP;\n' +
      METRES +
      `void main() {
      float z = metres( texelFetch( uDepth, ivec2( gl_FragCoord.xy ), 0 ).r ), fade = 1.0 - smoothstep( ${(FAR * 0.45).toFixed(1)}, ${FAR.toFixed(1)}, z ); if ( fade <= 0.0 || uK <= 0.0 ) discard;
      vec2 c = vUv * uHalf - 0.5, f = fract( c ); ivec2 b = ivec2( floor( c ) ), m = ivec2( uHalf ) - 1; float s = 0.0, w = 0.0;
      for ( int i = 0; i < 4; i ++ ) { ivec2 o = ivec2( i & 1, i >> 1 ), q = clamp( b + o, ivec2( 0 ), m ); vec2 g = mix( 1.0 - f, f, vec2( o ) ); float a = ( g.x * g.y + 0.01 ) / ( 0.02 + abs( texelFetch( uFar, q, 0 ).r - z ) / z ); s += a * texelFetch( uSoft, q, 0 ).r; w += a; }
      float ao = mix( 1.0, min( 1.0, s / w * 1.13 ), uK * fade ); /* open ground comes out a little under 1 from the half-size depth: that is not a corner */ gl_FragColor = vec4( pow( vec3( ao ), vec3( 0.88, 0.96, 1.06 ) * uP ), 1.0 ); }`,
  }); // the dark of a corner is warm: what light gets there came off wood and earth
  const own = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    sheet = new THREE.PlaneGeometry(2, 2),
    quad = new THREE.Mesh(sheet, toFar);
  quad.frustumCulled = false;
  own.add(quad);
  const drop = () => {
    for (const t of [copy, far, raw, soft]) {
      t?.depthTexture?.dispose();
      t?.dispose();
    }
    copy = far = raw = soft = null;
  };
  const mesh = new THREE.Mesh(sheet, lay);
  mesh.name = 'soft shade';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.castShadow = mesh.receiveShadow = false;
  ctx.scene.add(mesh);
  const run = (r, m, to) => {
    quad.material = m;
    r.setRenderTarget(to);
    r.render(own, cam);
  };
  mesh.onBeforeRender = (r, scene, camera) => {
    U.uK.value = 0;
    const gl = r.getContext();
    if (r.getRenderTarget() || !camera.isPerspectiveCamera || !AO.works) return;
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    if (!copy || full.x !== w || full.y !== h) {
      drop();
      full.set(w, h);
      half.set(Math.ceil(w / 2), Math.ceil(h / 2));
      copy = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthTexture: new THREE.DepthTexture(
          w,
          h,
          THREE.UnsignedInt248Type,
          undefined,
          undefined,
          undefined,
          THREE.NearestFilter,
          THREE.NearestFilter,
          undefined,
          THREE.DepthStencilFormat,
        ),
        stencilBuffer: true,
      });
      far = new THREE.WebGLRenderTarget(half.x, half.y, tex);
      raw = new THREE.WebGLRenderTarget(half.x, half.y, byte);
      soft = new THREE.WebGLRenderTarget(half.x, half.y, byte);
      U.uDepth.value = copy.depthTexture;
      U.uFar.value = far.texture;
      U.uRaw.value = raw.texture;
      U.uSoft.value = soft.texture;
      r.setRenderTarget(copy);
      while (gl.getError());
    }
    const auto = r.autoClear;
    r.autoClear = false;
    // Windows (ANGLE on Direct3D 11) copies by drawing: it writes nothing while depth writing is off, and keeps the nearer of old and new
    r.setRenderTarget(copy);
    r.state.buffers.depth.setTest(true);
    r.state.buffers.depth.setMask(true);
    r.clear(false, true, false);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); // by hand: three.js remembers this binding, but not that binding a target changes it
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    if (!mesh.userData.asked) {
      mesh.userData.asked = true;
      const e = gl.getError();
      if (e) {
        AO.works = false;
        console.info(`soft shade: this browser does not hand over the depth of the canvas (${e})`);
      }
    }
    if (AO.works) {
      const t = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
      tan.set(t * camera.aspect, t);
      U.uNear.value.set(camera.near, camera.far);
      U.uPx.value = half.y / 2 / t;
      U.uR.value = AO.radius;
      U.uK.value = AO.strength * (1 - AO.high);
      U.uP.value = AO.power;
      run(r, toFar, far);
      run(r, shade, raw);
      run(r, blur, soft);
    }
    r.setRenderTarget(null);
    r.autoClear = auto;
  };
  AO.reset = drop;
  const fixed = Q.get('ao'),
    use = () => {
      AO.on = fixed === '1' || (fixed !== '0' && quality.get('ao'));
      if (!AO.on) drop();
    };
  use();
  quality.onChange(use);
  return {
    mesh,
    follow() {
      const now = AO.on && AO.works && AO.high < 1;
      if (now === mesh.visible && mesh.userData.set) return;
      mesh.visible = now;
      mesh.userData.set = true;
      ctx.renderer.setOpaqueSort(now ? order : null); // without it the ground may come last again: what stands on it hides much of it
    },
  };
}
