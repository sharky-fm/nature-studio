// The picture of the gibbon: the skinned body of assets/character/gibbon*.glb on the pose of js/anim/gibbon-body.js, and its coat.
// The coat is the same skin drawn again a little farther out, up to fourteen times (shells): in each layer only those hairs are
// left that are longer than the layer is high. One draw call; far away fewer layers, on a phone five at most.
// How long the hair is and which way it lies comes with the corners of the mesh (_hair, made by tools/anim/gibbon/coat.py).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { defineMaterial, newMat } from '../render/materials.js';
import { addShaderHook, injectAfter } from '../render/hooks.js';
import { setShadows } from '../render/shadows.js';
import { qlerp } from './quat.js';

// the alpha chooses the samples of a pixel (soft ends of hair); it must not stay in the picture, or the page shines through
const keepAlpha = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};
defineMaterial('gibbonSkin', { type: 'standard' });
defineMaterial('gibbonHair', { type: 'standard', alphaToCoverage: true, ...keepAlpha, shadow: 'receive' });
defineMaterial('gibbonEyes', { type: 'standard', roughness: 0.16, vertexColors: true, shadow: 'none' });
defineMaterial('gibbonGhost', {
  type: 'standard',
  color: 0xb18cf0,
  transparent: true,
  opacity: 0.38,
  depthWrite: false,
  roughness: 0.6,
  shadow: 'none',
}); // a replayed run
export const COAT = { layers: 14, phone: 5, least: 4, full: 2.6, length: 0.085, tile: 7 }; // full: metres up to which all layers are drawn; length: metres of hair drawn for 1 in _hair (the file means 5.5 cm; a little more of it shows); tile: the hair map's repeats over the picture of the skin

// → { main, small }: the scenes of the two files; a phone, and everybody else's gibbon, takes the small one
export async function loadGibbons(base, small = false) {
  const L = new GLTFLoader(),
    load = async (f) => (await L.loadAsync(new URL('character/' + f, base).href)).scene,
    low = await load('gibbon-lod1.glb');
  return { main: small ? low : await load('gibbon.glb'), small: low };
}

// Single hairs from above: red = how high each one is, green = tufts, blue = its shade. The same one in tools/anim/gibbon/coat.py strand_map.
let hairs = null;
export function strandPicture(N = 256) {
  const R = new Float32Array(N * N),
    G = new Float32Array(N * N),
    B = new Float32Array(N * N).fill(0.5);
  let s = 7;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const dot = (T, x, y, h, r, shade) => {
    const k = Math.ceil(r),
      p = Math.trunc(x),
      q = Math.trunc(y);
    for (let j = q - k; j <= q + k; j++)
      for (let i = p - k; i <= p + k; i++) {
        const d2 = ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2) / (r * r);
        if (d2 >= 1) continue;
        const v = h * Math.sqrt(1 - d2),
          at = ((j + N) % N) * N + ((i + N) % N);
        if (v > T[at]) {
          T[at] = v;
          if (shade !== undefined) B[at] = shade;
        }
      }
  };
  for (let n = 0; n < 2100; n++) {
    const x = next() * N,
      y = next() * N,
      h = 0.35 + 0.65 * next() ** 0.7;
    dot(R, x, y, h, 2.4 + 2.6 * next(), (n * 0.618) % 1);
  }
  for (let n = 0; n < 130; n++) {
    const x = next() * N,
      y = next() * N,
      h = 0.55 + 0.45 * next();
    dot(G, x, y, h, 13 + 11 * next());
  }
  const d = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    d[i * 4] = R[i] * 255;
    d[i * 4 + 1] = G[i] * 255;
    d[i * 4 + 2] = B[i] * 255;
    d[i * 4 + 3] = 255;
  }
  return d;
}
function hairMap() {
  if (hairs) return hairs;
  hairs = new THREE.DataTexture(strandPicture(), 256, 256);
  hairs.wrapS = hairs.wrapT = THREE.RepeatWrapping;
  hairs.magFilter = THREE.LinearFilter;
  hairs.minFilter = THREE.LinearMipmapLinearFilter;
  hairs.generateMipmaps = true;
  hairs.anisotropy = 4;
  hairs.needsUpdate = true;
  return hairs;
}

// where a layer lies: out along the skin, over along the comb, down by its weight and back with the wind of his own speed
const OUT = `
  float gh = uLayers > 0.5 ? ( uLayers - float( gl_InstanceID ) ) / uLayers : 0.0; vHair = vec3( gh, _hair.w, 0.0 );
  transformed += ( normal * gh * ( 1.0 - 0.42 * gh ) + _hair.xyz * ( 0.30 * gh + 0.62 * gh * gh ) ) * _hair.w * uLong;`;
const BLOWN = `transformed += uPull * ( _hair.w * gh * gh * uLong ); vComb = normalize( ( modelViewMatrix * vec4( ( skinMatrix * vec4( _hair.xyz, 0.0 ) ).xyz + uPull * 0.5, 0.0 ) ).xyz + vec3( 1e-5 ) ) * min( 1.0, _hair.w * 6.0 );`;
const HEAD =
  'attribute vec4 _hair; uniform float uLayers, uLong; uniform vec3 uPull; varying vec3 vHair; varying vec3 vComb;';
// Which hairs reach this layer. From afar a pixel sees many at once: then whole locks stand up, with gaps between them (the alpha of the colour picture: tools/anim/gibbon/coat.py).
const STRANDS = `
  float gLock; { vec2 uv = vMapUv * ${COAT.tile.toFixed(1)}; vec4 t = texture2D( uHairs, uv ); gLock = sampledDiffuseColor.a; float lod = log2( max( 1e-4, max( length( dFdx( uv ) ), length( dFdy( uv ) ) ) ) * 256.0 );
    float tall = 0.30 + 0.70 * gLock, high = t.r * mix( 0.62, 1.0, t.g * 1.15 ) * tall, one = clamp( ( high - vHair.x * 0.97 ) / max( fwidth( high ), 0.02 ) + 0.5, 0.0, 1.0 ), many = smoothstep( 0.0, 0.26, tall * 1.04 - vHair.x );
    float a = mix( one, many, smoothstep( 1.2, 2.8, lod ) ) * smoothstep( 0.0, 0.05, vHair.y ), q = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + vHair.x * 57.0, vec2( 0.06711056, 0.00583715 ) ) ) );   // q: the samples of a pixel are not the same ones in every layer
    a = clamp( a + ( q - 0.5 ) * 0.3 * step( a, 0.97 ) * step( 0.03, a ), 0.0, 1.0 ); if ( a < 0.06 ) discard; diffuseColor.a = a;
    diffuseColor.rgb *= ( 0.34 + 0.74 * vHair.x ) * ( 0.40 + 0.78 * gLock ) * ( 0.88 + 0.24 * t.b ); }`;
// through his own eyes: what is nearer to the lens than a hand's breadth is not drawn, or one would look into a cut arm
const NEAR_LENS = `if ( uMine > 0.5 && vViewPosition.z < 0.17 + 0.13 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) ) discard;`;
// every lock is round: its light side and its dark side
const ROUND = `{ vec3 dx = dFdx( vViewPosition ), dy = dFdy( vViewPosition ); vec2 g = vec2( dFdx( gLock ), dFdy( gLock ) ) / max( 1e-4, max( length( dx ), length( dy ) ) ); normal = normalize( normal + vComb * 0.42 * vHair.x - vec3( clamp( g * 0.006, -0.6, 0.6 ), 0.0 ) ); }`;
// light goes round a coat, and through the thin ends of it: an edge with the sun behind it glows
const FUR_LIGHT = `
  void RE_Direct_Coat( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    float nl = dot( geometryNormal, directLight.direction ), edge = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 2.0 ) * vHair.x, through = pow( saturate( 0.25 - 0.75 * dot( geometryViewDir, directLight.direction ) ), 2.0 );
    reflectedLight.directDiffuse += ( saturate( ( nl + 0.3 ) / 1.3 ) * ( 0.80 + 0.30 * edge ) + 1.1 * edge * through ) * directLight.color * BRDF_Lambert( material.diffuseColor );
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Coat`;
const SHEEN = `{ float rim = pow( 1.0 - saturate( abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ) ), 2.0 ) * vHair.x; reflectedLight.indirectDiffuse *= 1.12 + 0.6 * rim; reflectedLight.indirectSpecular *= 0.5; }`;
function comb(m, U, layers) {
  return addShaderHook(m, layers ? 'gibbon-hair-6' : 'gibbon-skin-2', (sh) => {
    Object.assign(sh.uniforms, U, layers ? { uHairs: { value: hairMap() } } : { uLayers: { value: 0 } });
    injectAfter(sh, 'vertex', 'common', HEAD);
    injectAfter(sh, 'vertex', 'begin_vertex', OUT);
    injectAfter(sh, 'vertex', 'skinning_vertex', BLOWN);
    injectAfter(
      sh,
      'fragment',
      'common',
      'varying vec3 vHair; varying vec3 vComb; uniform float uMine;' +
        (layers ? ' uniform sampler2D uHairs;' : ' uniform float uThin;'),
    );
    injectAfter(sh, 'fragment', 'clipping_planes_fragment', NEAR_LENS);
    if (layers) {
      injectAfter(sh, 'fragment', 'map_fragment', STRANDS);
      injectAfter(sh, 'fragment', 'normal_fragment_maps', ROUND);
      injectAfter(sh, 'fragment', 'lights_physical_pars_fragment', FUR_LIGHT);
      injectAfter(sh, 'fragment', 'lights_fragment_end', SHEEN);
    } else
      injectAfter(
        sh,
        'fragment',
        'map_fragment',
        'diffuseColor.rgb *= mix( 1.0, uThin, smoothstep( 0.02, 0.14, vHair.y ) );',
      ); // deep in the coat it is dark
  });
}

export class GibbonSink {
  constructor(rig, scene, parent, { ghost = false, phone = false } = {}) {
    this.rig = rig;
    this.group = parent;
    this.root = clone(scene);
    this.bones = rig.names.map(() => null);
    this.q = new Float64Array(4);
    this.mats = [];
    this.eyes = [];
    this.most = phone ? COAT.phone : COAT.layers;
    this.at = new THREE.Vector3();
    this.v = new THREE.Vector3();
    this.fresh = true;
    this.U = {
      uLayers: { value: this.most },
      uLong: { value: COAT.length },
      uMine: { value: 0 },
      uPull: { value: new THREE.Vector3(0, -0.3, 0) },
      uThin: { value: 0.62 },
    };
    const meshes = [];
    this.root.traverse((o) => {
      const i = rig.names.indexOf(o.name);
      if (o.isBone && i >= 0) this.bones[i] = o;
      if (o.isMesh) meshes.push(o);
    });
    if (this.bones.some((b) => !b))
      throw new Error('the gibbon has no bone ' + rig.names[this.bones.findIndex((b) => !b)]);
    const own = (role, from, keys) => {
      const m = newMat(role, Object.fromEntries(keys.filter((k) => from[k] != null).map((k) => [k, from[k]])));
      this.mats.push(m);
      return m;
    };
    for (const o of meshes) {
      o.frustumCulled = false;
      const from = o.material;
      if (from.name === 'eyes') {
        this.eyes.push(o);
        if (ghost) o.visible = false;
        else o.material = own('gibbonEyes', from, []);
        continue;
      }
      if (ghost) {
        o.material = own('gibbonGhost', {}, []);
        continue;
      }
      o.material = comb(
        own('gibbonSkin', from, ['map', 'normalMap', 'normalScale', 'roughness', 'roughnessMap', 'metalness']),
        this.U,
        false,
      );
      const g = o.geometry,
        shell = new THREE.InstancedBufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) shell.setAttribute(k, a);
      shell.setIndex(furred(g));
      shell.instanceCount = this.most;
      const hair = (this.hair = new THREE.SkinnedMesh(shell, comb(own('gibbonHair', from, ['map']), this.U, true)));
      hair.material.roughness = 0.82;
      hair.bind(o.skeleton, o.bindMatrix);
      hair.name = 'coat';
      hair.frustumCulled = false;
      hair.renderOrder = 1;
      o.parent.add(hair);
      hair.onBeforeRender = (r, s, camera) => {
        const d = this.at.distanceTo(camera.position),
          n = Math.round(
            THREE.MathUtils.clamp(
              (this.most * COAT.full) / Math.max(0.1, d),
              Math.min(COAT.least, this.most),
              this.most,
            ),
          );
        shell.instanceCount = n;
        this.U.uLayers.value = n;
      };
    }
    setShadows(this.root, ghost ? 'none' : null);
    parent.add(this.root);
    this.bones[0].position.set(0, 0, 0);
  }
  // the pose between two ticks: P0 (a = 0) to P1 (a = 1); dt: s between them, for the hair in the wind. The group stands at the pelvis, so the skinning sums stay small
  show(P0, P1, a = 1, dt = 1 / 60) {
    const q = this.q,
      g = this.root.position,
      B = this.bones;
    g.set(P0.p[0] + (P1.p[0] - P0.p[0]) * a, P0.p[1] + (P1.p[1] - P0.p[1]) * a, P0.p[2] + (P1.p[2] - P0.p[2]) * a);
    B[1].position.set(0, 0, 0);
    this.at.copy(g);
    for (let i = 1, k = 4; i < B.length; i++, k += 4) {
      if (a >= 1) B[i].quaternion.set(P1.r[k], P1.r[k + 1], P1.r[k + 2], P1.r[k + 3]);
      else {
        qlerp(q, 0, P0.r, k, P1.r, k, a);
        B[i].quaternion.set(q[0], q[1], q[2], q[3]);
      }
    }
    this.v.set(P1.p[0] - P0.p[0], P1.p[1] - P0.p[1], P1.p[2] - P0.p[2]).multiplyScalar(-0.11 / dt);
    const n = this.v.length();
    if (n > 0.6) this.v.multiplyScalar(0.6 / n);
    this.v.y -= 0.3;
    this.U.uPull.value.lerp(this.v, this.fresh ? 1 : 0.15);
    this.fresh = false;
  }
  // without his head: the view is his own. An arm is close to the lens then: shorter hair, so that its layers lie close
  showHead(on) {
    this.U.uMine.value = on ? 0 : 1;
    this.U.uLong.value = COAT.length * (on ? 1 : 0.4);
    for (const o of this.eyes) o.visible = on;
    this.bones[this.rig.b.head].scale.setScalar(on ? 1 : 1e-4);
  }
  dispose() {
    this.group.remove(this.root);
    this.root.traverse((o) => o.skeleton?.dispose());
    for (const m of this.mats) m.dispose();
    this.hair?.geometry.dispose();
  } // the skeleton's own small picture of its bones goes too
}
// the triangles with hair on them, once per file
const furs = new WeakMap();
function furred(g) {
  if (furs.has(g)) return furs.get(g);
  const h = g.attributes._hair,
    I = g.index.array,
    o = [];
  for (let i = 0; i < I.length; i += 3)
    if (h.getW(I[i]) + h.getW(I[i + 1]) + h.getW(I[i + 2]) > 0.01) o.push(I[i], I[i + 1], I[i + 2]);
  const a = new THREE.BufferAttribute(new I.constructor(o), 1);
  furs.set(g, a);
  return a;
}
