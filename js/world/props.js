// How the parkour things look in the default look: logs, boulders, stumps and low branches in the shape of their colliders.
// Not loaded by ?classic=1 (js/new.js hands obstacleLook and prepareBuild over).
//
// What the feet and hands meet is colliderOf() in js/parkour.js, and that never changes. So the picture is fitted to it, not
// the other way round: where one can stand or put a hand, the surface lies within 3 cm of the collider's top; further down
// the sides it may be as uneven as it likes, mostly inwards. tools/props/fit.mjs measures this for every kind and size.
//   boulder   a scanned rock (assets/props/boulder.glb), turned differently each time, drawn onto the collider's dome with its own relief
//   log, stump, branch   shaped here round the collider, with the photographed bark of assets/bark and sawn ends: the scanned
//             ones are too crooked (log) or stand in a mound (stump) and could not be walked on where the collider says so
// Geometries are kept per shape, so a preview that follows the pointer costs nothing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addShaderHook, copyShaderHooks, injectAfter } from '../render/hooks.js';
import { defineMaterial, mat } from '../render/materials.js';
import { WOOD, prepareBuildMaterials } from '../render/build-materials.js';
import { FLOOR, PICTURES, THROUGH } from '../render/look-materials.js';
import { leafUv } from './forest/spray.js';
import { Shape, V, clamp, lerp, random, smooth } from '../design/shapes.js';

const _v = V();
const hash = (s) => [...String(s)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const TILE = 0.5; // metres of bark across one picture, as on the trees (js/world/tree-grow.js)
let ROCK = null; // the scanned rock: { n, dir, out, uv, index, weld }, see rockOf
export const TOLERANCE = 0.03;

// ---------------------------------------------------------------- loading
export async function prepareBuild() {
  const loader = new GLTFLoader(),
    [, gltf] = await Promise.all([
      prepareBuildMaterials(),
      loader.loadAsync(new URL('../../assets/props/boulder.glb', import.meta.url).href),
    ]);
  let o = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((x) => {
    if (x.isMesh) o ??= x;
  });
  ROCK = rockOf(o.geometry.attributes.position, o.geometry.attributes.uv, o.geometry.index, o.matrixWorld);
  const m = o.material;
  for (const t of ['map', 'normalMap', 'roughnessMap']) if (m[t]) m[t].userData.shared = true;
  defineMaterial('rockFit', {
    type: 'standard',
    map: m.map,
    normalMap: m.normalMap,
    roughnessMap: m.roughnessMap,
    roughness: 1,
    metalness: 0,
    shadow: 'both',
  });
  stone(mat('rockFit'), [0.175, 0.116, 0.072]);
  // single leaves on a low branch. (The role 'leaf' is for crowns: near the eye its cards make way for js/world/near-leaves.js.)
  defineMaterial('sprig', {
    type: 'standard',
    map: PICTURES.leafOne,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.42,
    roughness: 0.7,
    metalness: 0,
    shadow: 'both',
  });
  const s = mat('sprig');
  s.alphaToCoverage = true;
  s.defines = { ...s.defines, NS_MATTE: '' };
  addShaderHook(s, 'ns-sprig', (sh) => {
    injectAfter(sh, 'fragment', 'common', '#define NS_THROUGH 0.55');
    injectAfter(sh, 'fragment', 'lights_fragment_end', THROUGH);
  });
  // a preview under the pointer draws see-through copies (js/ui/pick-hover.js): three.js copies neither hooks nor defines
  for (const role of ['bark', 'timber', 'rockFit', 'sprig']) {
    const m = mat(role);
    m.clone = function () {
      const c = Object.getPrototypeOf(this).clone.call(this);
      c.defines = { ...this.defines };
      return copyShaderHooks(this, c);
    };
  }
}
export const giveRock = (r) => {
  ROCK = r;
}; // for tools/props/fit.mjs, which has no page

// The scan is brown, nearly black, and pulled over a larger dome than it came from. So it gives the big pattern and the
// relief; the fine grain is the ground's own rock, laid on from three sides, with moss and dust on what looks up.
function stone(m, mean) {
  m.defines = { ...m.defines, NS_MATTE: '' };
  return addShaderHook(m, 'ns-rock', (sh) => {
    sh.uniforms.uFloorA = FLOOR.a;
    sh.uniforms.uFloorN = FLOOR.n;
    injectAfter(
      sh,
      'fragment',
      'common',
      `precision highp sampler2DArray; uniform sampler2DArray uFloorA, uFloorN; vec3 rBump; float rMoss;
      float rH( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
      float rV( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( rH( i ), rH( i + vec2( 1, 0 ) ), f.x ), mix( rH( i + vec2( 0, 1 ) ), rH( i + 1.0 ), f.x ), f.y ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `{ vec3 mean = vec3( ${mean.join(', ')} ), w = cameraPosition - vViewPosition * mat3( viewMatrix ), N = normalize( vNormal * mat3( viewMatrix ) ), k = pow( abs( N ), vec3( 4.0 ) ); k /= k.x + k.y + k.z; vec3 q = w * 0.75;
      vec3 c = texture( uFloorA, vec3( q.zy, 4.0 ) ).rgb * k.x + texture( uFloorA, vec3( q.xz, 4.0 ) ).rgb * k.y + texture( uFloorA, vec3( q.xy, 4.0 ) ).rgb * k.z;
      vec3 a = texture( uFloorN, vec3( q.zy, 4.0 ) ).rgb * 2.0 - 1.0, b = texture( uFloorN, vec3( q.xz, 4.0 ) ).rgb * 2.0 - 1.0, d = texture( uFloorN, vec3( q.xy, 4.0 ) ).rgb * 2.0 - 1.0; rBump = vec3( 0.0, - a.y, a.x ) * k.x + vec3( b.x, 0.0, - b.y ) * k.y + vec3( d.x, - d.y, 0.0 ) * k.z;
      float l = dot( diffuseColor.rgb, vec3( 0.333 ) ) / dot( mean, vec3( 0.333 ) );
      diffuseColor.rgb = c * vec3( 1.10, 1.09, 1.02 ) * mix( 0.55, 1.12, smoothstep( 0.15, 1.5, l ) ) * mix( vec3( 1.0 ), diffuseColor.rgb / mean / max( l, 0.05 ), 0.25 );
      float g = rV( w.xz * 2.3 + w.y ) * 0.5 + rV( w.xz * 9.0 - w.y * 3.0 ) * 0.3 + rV( w.xz * 37.0 + w.y * 21.0 ) * 0.2; rMoss = smoothstep( 0.60, 0.80, N.y * 0.42 + g * 0.80 - 0.10 * l );
      diffuseColor.rgb = mix( diffuseColor.rgb, texture( uFloorA, vec3( w.xz * 1.3, 2.0 ) ).rgb * 1.1, 0.9 * rMoss ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      'normal = normalize( normal + ( viewMatrix * vec4( rBump, 0.0 ) ).xyz * mix( 0.85, 0.35, rMoss ) );',
    );
  });
}

// ---------------------------------------------------------------- a scanned rock drawn onto a dome
// The scan as directions from its middle and how far out it is there, compared with the smooth body that fits it.
export function rockOf(pos, uv, index, matrix) {
  const n = pos.count,
    v = V(),
    P = new Float32Array(n * 3),
    B = new THREE.Box3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    v.toArray(P, i * 3);
    B.expandByPoint(v);
  }
  const c = B.getCenter(V()),
    h = B.getSize(V()).multiplyScalar(0.5);
  c.y = B.min.y + h.y * 0.8;
  const dir = new Float32Array(n * 3),
    out = new Float32Array(n),
    bins = new Float32Array(16 * 8),
    count = new Float32Array(16 * 8),
    bin = (i) =>
      Math.min(7, Math.floor((dir[i * 3 + 1] * 0.5 + 0.5) * 8)) * 16 +
      (Math.floor(((Math.atan2(dir[i * 3 + 2], dir[i * 3]) / Math.PI) * 0.5 + 0.5) * 16) % 16);
  for (let i = 0; i < n; i++) {
    v.set((P[i * 3] - c.x) / h.x, (P[i * 3 + 1] - c.y) / (h.y * 1.1), (P[i * 3 + 2] - c.z) / h.z);
    out[i] = v.length();
    v.divideScalar(out[i] || 1);
    v.toArray(dir, i * 3);
    bins[bin(i)] += out[i];
    count[bin(i)]++;
  }
  const all = bins.reduce((x, y) => x + y, 0) / n,
    B2 = bins.map((x, k) => (count[k] > 3 ? x / count[k] : all)),
    mean = (u, v) => {
      const i = Math.floor(u),
        j = Math.floor(v),
        f = u - i,
        g = v - j,
        q = (a, b) => B2[clamp(b, 0, 7) * 16 + ((a + 16) % 16)];
      return lerp(lerp(q(i, j), q(i + 1, j), f), lerp(q(i, j + 1), q(i + 1, j + 1), f), g);
    };
  for (let i = 0; i < n; i++)
    out[i] =
      out[i] /
        mean(
          ((Math.atan2(dir[i * 3 + 2], dir[i * 3]) / Math.PI) * 0.5 + 0.5) * 16 - 0.5,
          (dir[i * 3 + 1] * 0.5 + 0.5) * 8 - 0.5,
        ) -
      1; // its own roughness, without the lean of the whole
  const weld = new Uint32Array(n),
    seen = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P[i * 3] * 2000)},${Math.round(P[i * 3 + 1] * 2000)},${Math.round(P[i * 3 + 2] * 2000)}`;
    weld[i] = seen.get(k) ?? (seen.set(k, i), i);
  } // points that lie on each other where the picture has a seam
  for (let i = 0; i < n; i++) if (weld[i] !== i) out[i] = out[weld[i]];
  const U = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    U[i * 2] = uv.getX(i);
    U[i * 2 + 1] = uv.getY(i);
  }
  return finer({ n, dir, out, uv: U, index: Uint32Array.from(index.array), weld });
}
// Triangles that span much of the dome would cut straight through it: their long edges are halved until every edge is short (radians).
function finer(S, most = 0.13) {
  for (let pass = 0; pass < 5; pass++) {
    const D = Array.from(S.dir),
      O = Array.from(S.out),
      U = Array.from(S.uv),
      W = Array.from(S.weld),
      I = [],
      made = new Map(),
      twins = new Map();
    let n = S.n;
    const long = (a, b) =>
        D[a * 3] * D[b * 3] + D[a * 3 + 1] * D[b * 3 + 1] + D[a * 3 + 2] * D[b * 3 + 2] < Math.cos(most),
      half = (a, b) => {
        const k = a < b ? a * 1e7 + b : b * 1e7 + a;
        if (made.has(k)) return made.get(k);
        const x = D[a * 3] + D[b * 3],
          y = D[a * 3 + 1] + D[b * 3 + 1],
          z = D[a * 3 + 2] + D[b * 3 + 2],
          l = Math.hypot(x, y, z) || 1,
          wa = W[a],
          wb = W[b],
          t = wa < wb ? wa * 1e7 + wb : wb * 1e7 + wa;
        D.push(x / l, y / l, z / l);
        O.push((O[a] + O[b]) / 2);
        U.push((U[a * 2] + U[b * 2]) / 2, (U[a * 2 + 1] + U[b * 2 + 1]) / 2);
        W.push(twins.get(t) ?? (twins.set(t, n), n));
        made.set(k, n);
        return n++;
      };
    for (let k = 0; k < S.index.length; k += 3) {
      const v = [S.index[k], S.index[k + 1], S.index[k + 2]],
        m = [0, 1, 2].map((e) => (long(v[e], v[(e + 1) % 3]) ? half(v[e], v[(e + 1) % 3]) : -1)),
        c = m.filter((x) => x >= 0).length;
      if (!c) I.push(...v);
      else if (c === 3) I.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
      else {
        const e = c === 1 ? m.findIndex((x) => x >= 0) : (m.findIndex((x) => x < 0) + 1) % 3,
          a = v[e],
          b = v[(e + 1) % 3],
          d = v[(e + 2) % 3],
          p = m[e],
          q = m[(e + 1) % 3];
        if (c === 1) I.push(a, p, d, p, b, d);
        else I.push(p, b, q, a, p, q, a, q, d);
      }
    }
    const grown = n > S.n;
    S = {
      n,
      dir: Float32Array.from(D),
      out: Float32Array.from(O),
      uv: Float32Array.from(U),
      index: Uint32Array.from(I),
      weld: Uint32Array.from(W),
    };
    if (!grown) break;
  }
  return S;
}
// c = the collider: a dome R wide and h high over (cx, g0, cz). Standable within 0.8 R of the middle.
export function boulderGeometry({ R, h }, seed) {
  const rnd = random(seed),
    S = ROCK,
    { n, dir, out, weld } = S,
    turn = rnd() * 6.283,
    c = Math.cos(turn),
    s = Math.sin(turn),
    p = new Float32Array(n * 3),
    lean = [rnd() * 6.283, rnd() * 6.283];
  for (let i = 0; i < n; i++) {
    const x = dir[i * 3] * c - dir[i * 3 + 2] * s,
      z = dir[i * 3] * s + dir[i * 3 + 2] * c,
      y = dir[i * 3 + 1],
      f = Math.hypot(x, z),
      side = smooth(0.87, 1.0, f) + (y < 0 ? 1 : 0);
    const slope = Math.max(0.35, Math.abs(y)),
      tiny = clamp(out[i] * 0.3 * h, -0.019, 0.015) * slope,
      a = Math.atan2(z, x),
      big =
        clamp(out[i] * 1.0, -0.2, 0.05) - 0.05 + 0.06 * Math.sin(a * 2 + lean[0]) + 0.045 * Math.sin(a * 3 + lean[1]),
      k = Math.min(1, side),
      q = 1 + (tiny / h) * (1 - k) + big * k;
    p[i * 3] = x * q * R;
    p[i * 3 + 1] = y * q * h * (y < 0 ? 0.5 : 1);
    p[i * 3 + 2] = z * q * R;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(S.uv, 2));
  g.setIndex(new THREE.BufferAttribute(S.index, 1));
  // normals that run on over the seams of the picture
  const N = new Float32Array(n * 3),
    I = S.index,
    a = V(),
    b = V(),
    d = V();
  for (let k = 0; k < I.length; k += 3) {
    a.fromArray(p, I[k] * 3);
    b.fromArray(p, I[k + 1] * 3).sub(a);
    d.fromArray(p, I[k + 2] * 3).sub(a);
    b.cross(d);
    for (let e = 0; e < 3; e++) {
      const w = weld[I[k + e]] * 3;
      N[w] += b.x;
      N[w + 1] += b.y;
      N[w + 2] += b.z;
    }
  }
  for (let i = 0; i < n; i++)
    if (weld[i] === i)
      a.fromArray(N, i * 3)
        .normalize()
        .toArray(N, i * 3);
  for (let i = 0; i < n; i++) if (weld[i] !== i) N.copyWithin(i * 3, weld[i] * 3, weld[i] * 3 + 3);
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return g;
}

// ---------------------------------------------------------------- bark shapes: the attributes of the role 'bark' (js/render/look-materials.js)
class Bark {
  constructor(layer) {
    this.layer = layer;
    this.p = [];
    this.uv = [];
    this.c = [];
    this.b = [];
    this.i = [];
    this.seams = [];
  }
  // rings of points: at(i, a) → a point, i = ring, a = angle; along(i) = metres, girth = metres round; tint(i, a) → [r, g, b], twig(i)
  skin(n, segs, at, { along, girth, tint = () => DEAD, twig = () => 0 }) {
    const reps = Math.max(1, Math.round(girth / TILE)),
      vs = reps / girth / 1.7,
      base = this.p.length / 3;
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= segs; j++) {
        const a = ((j % segs) / segs) * Math.PI * 2,
          q = at(i, a),
          t = tint(i, a);
        this.p.push(q.x, q.y, q.z);
        this.uv.push((j / segs) * reps, along(i) * vs);
        this.c.push(t[0], t[1], t[2]);
        this.b.push(this.layer, twig(i), 0, 1);
      }
    const P = (k, o) => o.fromArray(this.p, k * 3),
      mid = Array.from({ length: n }, (_, i) => {
        const m = V();
        for (let j = 0; j < segs; j++) m.addScaledVector(P(base + i * (segs + 1) + j, _v), 1 / segs);
        return m;
      }),
      a = V(),
      b = V(),
      c = V();
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < segs; j++) {
        const k = base + i * (segs + 1) + j,
          l = k + segs + 1;
        for (const t of [
          [k, k + 1, l],
          [l, k + 1, l + 1],
        ]) {
          P(t[0], a);
          P(t[1], b).sub(a);
          P(t[2], c).sub(a);
          if (b.cross(c).dot(a.sub(mid[i])) < 0) t.reverse();
          this.i.push(...t);
        }
      } // away from the middle of its own ring
    this.seams.push([base, n, segs]);
  }
  geometry() {
    const g = new THREE.BufferGeometry(),
      F = (a, k) => new THREE.Float32BufferAttribute(a, k),
      a = V();
    g.setAttribute('position', F(this.p, 3));
    g.setAttribute('uv', F(this.uv, 2));
    g.setAttribute('color', F(this.c, 3));
    g.setAttribute('bark', F(this.b, 4));
    g.setIndex(this.i);
    g.computeVertexNormals();
    const N = g.attributes.normal;
    for (const [base, n, segs] of this.seams)
      for (let i = 0; i < n; i++) {
        const p = base + i * (segs + 1),
          q = p + segs;
        a.set(N.getX(p) + N.getX(q), N.getY(p) + N.getY(q), N.getZ(p) + N.getZ(q)).normalize();
        N.setXYZ(p, a.x, a.y, a.z);
        N.setXYZ(q, a.x, a.y, a.z);
      }
    return g;
  }
}
// dead bark is browner than that of the standing trees, and green where it stays damp
const DEAD = [0.7, 0.6, 0.48],
  GREEN = [0.5, 0.66, 0.26],
  blend = (t, dark) => DEAD.map((v, k) => lerp(v, GREEN[k], t) * dark);
// a sawn end: a disc with rings, its edge where the bark is. edge(a) → a point; N = which way it looks
function sawn(T, c, N, edge, segs) {
  const t0 = T.R() * 6.283,
    m = T.put(c.x, c.y, c.z, N.x, N.y, N.z, 0.5, 0.5, WOOD.end, T.old),
    k = [];
  for (let j = 0; j < segs; j++) {
    const a = (j / segs) * Math.PI * 2,
      q = edge(a);
    k.push(
      T.put(
        q.x,
        q.y,
        q.z,
        N.x,
        N.y,
        N.z,
        0.5 + 0.455 * Math.cos(a + t0),
        0.5 + 0.455 * Math.sin(a + t0),
        WOOD.end,
        T.old,
      ),
    );
  }
  for (let j = 0; j < segs; j++) T.tri(m, k[j], k[(j + 1) % segs]);
}

// A log along +z from -L/2 to L/2, round (0, 0): the group's matrix lays it along the collider's axis.
// Collider: top = sqrt(r² - d²) within 0.8 r of the axis, also a little past the ends; there the log is that much longer.
export function logGeometry({ r, L }, seed) {
  const rnd = random(seed),
    B = new Bark(seed % 3 === 1 ? 1 : 0),
    T = new Shape(seed + 3),
    over = 0.3 * r,
    n = Math.max(8, Math.round((L + 2 * over) / 0.22)),
    segs = r > 0.3 ? 34 : 26,
    ph = Array.from({ length: 6 }, () => rnd() * 6.283),
    z = (i) => -L / 2 - over + ((L + 2 * over) * i) / (n - 1);
  const wave = (a, q) =>
      0.5 * Math.sin(2 * a + ph[0] + q * 0.9) +
      0.3 * Math.sin(3 * a + ph[1] - q * 1.7) +
      0.25 * Math.sin(5 * a + ph[2] + q * 2.3),
    at = (i, a) => {
      const top = smooth(0.2, 0.52, Math.sin(a)),
        q = z(i),
        k = r + wave(a, q) * lerp(Math.min(0.035, r * 0.12), 0.0085, top) - 0.004;
      return V(Math.cos(a) * k, Math.sin(a) * k, q);
    };
  const green = (q, a) =>
    smooth(0.15, 0.8, Math.sin(a) * 0.6 + 0.5 * Math.sin(q * 1.3 + ph[3]) + 0.3 * Math.sin(q * 3.7 + a * 2 + ph[4])) *
    0.8;
  B.skin(n, segs, at, {
    along: z,
    girth: 2 * Math.PI * r,
    tint: (i, a) => blend(green(z(i), a), lerp(0.45, 1, smooth(-1, 0.0, Math.sin(a)))),
  });
  T.old = 0.35;
  T.tint = [0.95, 0.92, 0.88];
  for (const [i, s] of [
    [0, -1],
    [n - 1, 1],
  ])
    sawn(T, V(0, 0, z(i)), V(0, 0, s), (a) => at(i, a), segs);
  // what is left of its branches: short stubs on the flanks, below where a foot or a hand goes
  for (let k = 0, m = 1 + Math.round(L * 0.5); k < m; k++) {
    const q = lerp(-0.42, 0.42, (k + 0.2 + 0.6 * rnd()) / m) * L,
      a = (k % 2 ? 0 : Math.PI) + (rnd() - 0.6) * 0.5,
      l = 0.07 + 0.1 * rnd(),
      w = r * (0.16 + 0.1 * rnd()),
      d = V(Math.cos(a), Math.sin(a), 0.35 * (rnd() - 0.3)).normalize(),
      o = V(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86, q),
      x = V(0, 0, 1).addScaledVector(d, -d.z).normalize(),
      y = V().crossVectors(d, x),
      p = (i, b) =>
        o
          .clone()
          .addScaledVector(d, ((r * 0.14 + l) * i) / 2)
          .addScaledVector(x, Math.cos(b) * w * [1.5, 1.05, 0.92][i])
          .addScaledVector(y, Math.sin(b) * w * [1.5, 1.05, 0.92][i]);
    B.skin(3, 9, p, { along: (i) => (i * l) / 2, girth: 0.5, tint: () => [0.6, 0.5, 0.4] });
    sawn(T, o.clone().addScaledVector(d, r * 0.14 + l), d, (b) => p(2, b), 9);
  }
  return { bark: B.geometry(), timber: T.geometry() };
}

// A stump round (0, 0), its flat top at h, the foot at 0 and roots that run into the ground. Collider: flat to the edge R.
export function stumpGeometry({ R, h }, seed) {
  const rnd = random(seed),
    B = new Bark(seed % 3 === 1 ? 1 : 0),
    T = new Shape(seed + 3),
    segs = 36,
    ph = Array.from({ length: 5 }, () => rnd() * 6.283),
    lobes = 4 + Math.floor(rnd() * 3),
    ys = [-0.45, -0.2, -0.06, 0.02, 0.1, 0.2, 0.32, 0.5, 0.75, 1, 1.3].filter((y) => y < h - 0.08);
  ys.push(h - 0.035, h - 0.004);
  const at = (i, a) => {
    const y = ys[i],
      k = Math.exp(-Math.max(y, -0.25) / 0.13),
      top = smooth(h - 0.14, h - 0.02, y),
      q =
        R *
          (1 +
            0.16 * k +
            0.2 * k * Math.max(0, Math.cos(a * lobes + ph[0]) + 0.4 * Math.cos(a * 2 + ph[1])) +
            lerp(0.03, 0.012, top) * (1 + Math.sin(a * 3 + ph[2] + y)) +
            0.01 * (1 + Math.sin(a * 7 + ph[3]))) +
        0.008 -
        (i === ys.length - 1 ? 0.006 : 0);
    return V(Math.cos(a) * q, y, Math.sin(a) * q);
  };
  B.skin(ys.length, segs, at, {
    along: (i) => ys[i],
    girth: 2 * Math.PI * R,
    tint: (i, a) =>
      blend(
        smooth(0.35, 0, ys[i]) * 0.5 + smooth(0.2, 0.9, Math.sin(a + ph[4])) * 0.35,
        lerp(0.5, 1, smooth(-0.02, 0.16, ys[i])),
      ),
  });
  T.old = 0.45;
  T.tint = [0.95, 0.92, 0.88];
  const rim = ys.length - 1,
    tilt = (a, f) => 0.004 * Math.sin(a + ph[1]) * f;
  // the cut: rings of points, so that it can be a little uneven, a step where the last of it broke
  const mid = T.put(0, h, 0, 0, 1, 0, 0.5, 0.5, WOOD.end, T.old),
    t0 = rnd() * 6.283;
  let last = null;
  for (const f of [0.35, 0.7, 1]) {
    const ring = [];
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2,
        q = at(rim, a),
        y = h + tilt(a, f) - (f === 1 ? 0.004 : 0);
      ring.push(
        T.put(
          q.x * f,
          y,
          q.z * f,
          0,
          1,
          0,
          0.5 + 0.455 * f * Math.cos(a + t0),
          0.5 + 0.455 * f * Math.sin(a + t0),
          WOOD.end,
          T.old,
        ),
      );
    }
    for (let j = 0; j < segs; j++) {
      const b = (j + 1) % segs;
      if (!last) T.tri(mid, ring[j], ring[b]);
      else {
        T.tri(last[j], ring[j], ring[b]);
        T.tri(last[j], ring[b], last[b]);
      }
    }
    last = ring;
  }
  return { bark: B.geometry(), timber: T.geometry() };
}

// A low branch from (0, 0, -L/2) to (0, 0, L/2), r thick, with side shoots in leaf, on two forked poles set in the ground.
// foot(z) → how far down the ground is there. Its upper side is where the collider's is (within 3 cm); it thins out only past the poles.
export function branchGeometry({ r, L }, seed, foot) {
  const rnd = random(seed),
    B = new Bark(2),
    B2 = new Bark(0),
    leaf = { p: [], n: [], uv: [], l: [], i: [] },
    n = Math.max(10, Math.round(L / 0.2)),
    f1 = rnd() * 6,
    f2 = rnd() * 6,
    z = (i) => -L / 2 + (L * i) / (n - 1),
    rad = (u) => r * lerp(1.06, 0.8, u),
    mid = (u) => V(0.015 * Math.sin(u * L * 1.5 + f1), r - rad(u) + 0.01 * Math.sin(u * L * 2.1 + f2), 0);
  B.skin(
    n,
    12,
    (i, a) => {
      const u = i / (n - 1),
        q = rad(u) * (1 + 0.05 * Math.sin(2 * a + i * 0.7) + 0.04 * Math.sin(3 * a - i)),
        m = mid(u);
      return V(m.x + Math.cos(a) * q, m.y + Math.sin(a) * q, z(i));
    },
    {
      along: z,
      girth: 2 * Math.PI * r,
      tint: (i, a) => blend(0.4 * Math.max(0, Math.sin(a)), 0.62 * lerp(0.7, 1, smooth(-1, 0.2, Math.sin(a)))),
    },
  );
  const T = new Shape(seed + 3);
  T.old = 0.2;
  T.tint = [1, 0.96, 0.9];
  for (const [i, s] of [
    [0, -1],
    [n - 1, 1],
  ]) {
    const u = i / (n - 1),
      m = mid(u);
    sawn(
      T,
      V(m.x, m.y, z(i)),
      V(0, 0, s),
      (a) => {
        const q = rad(u) * (1 + 0.05 * Math.sin(2 * a + i * 0.7) + 0.04 * Math.sin(3 * a - i));
        return V(m.x + Math.cos(a) * q, m.y + Math.sin(a) * q, z(i));
      },
      12,
    );
  }
  const tube = (pts, r0, r1, twig, S = B) => {
    const k = pts.length,
      P = pts.map((p) => p.clone());
    S.skin(
      k,
      7,
      (i, a) => {
        const d = P[Math.min(k - 1, i + 1)]
            .clone()
            .sub(P[Math.max(0, i - 1)])
            .normalize(),
          x = (Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0))
            .addScaledVector(d, -(Math.abs(d.y) > 0.9 ? d.x : d.y))
            .normalize(),
          y = V().crossVectors(d, x),
          q = lerp(r0, r1, i / (k - 1));
        return P[i]
          .clone()
          .addScaledVector(x, Math.cos(a) * q)
          .addScaledVector(y, Math.sin(a) * q);
      },
      { along: (i) => P[i].distanceTo(P[0]), girth: Math.max(0.2, 6.28 * r0), twig: () => twig },
    );
  };
  // the shoots: out to the sides and down a little, never up where hands go over it, each with sprays of leaves
  const m = Math.round(L * 3.2),
    cell = leafUv('beech');
  for (let k = 0; k < m; k++) {
    const u = lerp(0.06, 0.97, (k + rnd()) / m),
      s = k % 2 ? 1 : -1,
      o = mid(u).setZ(lerp(-L / 2, L / 2, u)),
      d = V(s * (0.75 + 0.3 * rnd()), 0.18 - 0.42 * rnd(), 0.55 + 0.35 * rnd()).normalize(),
      len = (0.35 + 0.45 * rnd()) * Math.min(1, L / 3),
      tip = o
        .clone()
        .addScaledVector(d, len)
        .add(V(0, -0.1 * len, 0));
    tube(
      [
        o,
        o
          .clone()
          .lerp(tip, 0.5)
          .add(V(0, 0.04 * len, 0)),
        tip,
      ],
      0.016,
      0.005,
      0.8,
    );
    const many = Math.round((13 * len) / 0.5);
    for (let j = 0; j < many; j++) {
      // leaves left and right of the shoot, the largest in the middle
      const t = 0.22 + (0.8 * (j + 0.5)) / many,
        at =
          t < 0.5
            ? o
                .clone()
                .lerp(tip, t)
                .add(V(0, 0.07 * len * t, 0))
            : o.clone().lerp(tip, Math.min(1, t)),
        e = j % 2 ? 1 : -1,
        ds = V(d.z, 0, -d.x).normalize(),
        g = d
          .clone()
          .multiplyScalar(t > 0.98 ? 1.2 : 0.55)
          .addScaledVector(ds, t > 0.98 ? 0 : e * (0.8 + 0.3 * rnd()))
          .add(V(0, -0.35 * rnd() - 0.05, 0))
          .normalize(),
        size = 0.115 * (0.75 + 0.5 * rnd()) * (1.1 - 0.45 * Math.abs(t - 0.5)),
        w = V()
          .crossVectors(g, V(0, 1, 0))
          .normalize()
          .applyAxisAngle(g, (rnd() - 0.5) * 0.9),
        N = V().crossVectors(w, g).normalize();
      if (N.y < 0) N.negate();
      const b = leaf.p.length / 3,
        q = 0.8 + 0.4 * rnd(),
        y = 0.85 + 0.3 * rnd();
      for (let k2 = 0; k2 <= 2; k2++)
        for (const f of [-1, 1]) {
          const u2 = k2 / 2,
            p = at
              .clone()
              .addScaledVector(g, size * (u2 + 0.04))
              .addScaledVector(w, f * size * 0.5)
              .addScaledVector(N, -size * 0.16 * u2 * u2 + size * 0.05);
          leaf.p.push(p.x, p.y, p.z);
          leaf.n.push(N.x - g.x * 0.3 * u2, N.y, N.z - g.z * 0.3 * u2);
          leaf.uv.push(f < 0 ? cell.left : cell.right, lerp(cell.stem, cell.tip, u2));
          leaf.l.push(q * y, q, q * 0.85);
        }
      for (const k2 of [0, 2]) leaf.i.push(b + k2, b + k2 + 1, b + k2 + 2, b + k2 + 1, b + k2 + 3, b + k2 + 2);
    }
  }
  // two forked poles hold it: each stands in the ground and opens under the branch
  for (const u of [0.12, 0.88]) {
    const q = mid(u).setZ(lerp(-L / 2, L / 2, u)),
      y = foot(q.z) - 0.25,
      fork = q.y - rad(u) - 0.1,
      b = V(q.x + (rnd() - 0.5) * 0.1, y, q.z + (rnd() - 0.5) * 0.12),
      f = V(q.x, fork, q.z);
    tube(
      [
        b,
        b
          .clone()
          .lerp(f, 0.5)
          .add(V(0.012, 0, 0.01)),
        f,
      ],
      0.052,
      0.043,
      0.1,
      B2,
    );
    for (const s of [-1, 1])
      tube(
        [
          f.clone().add(V(0, -0.03, 0)),
          f.clone().add(V(s * (rad(u) * 0.75), 0.045, 0)),
          f.clone().add(V(s * (rad(u) + 0.035), 0.15, 0)),
          f.clone().add(V(s * (rad(u) + 0.05), 0.24 + 0.04 * rnd(), 0.01)),
        ],
        0.036,
        0.022,
        0.2,
        B2,
      );
  }
  const g = new THREE.BufferGeometry(),
    F = (a, k) => new THREE.Float32BufferAttribute(a, k);
  g.setAttribute('position', F(leaf.p, 3));
  g.setAttribute('normal', F(leaf.n, 3));
  g.setAttribute('uv', F(leaf.uv, 2));
  g.setAttribute('color', F(leaf.l, 3));
  g.setIndex(leaf.i);
  return { bark: B.geometry(), poles: B2.geometry(), timber: T.geometry(), leaf: g };
}

// ---------------------------------------------------------------- for js/parkour.js
const kept = new Map(),
  KEEP = 60;
function shape(key, make) {
  let g = kept.get(key);
  if (g) kept.delete(key);
  else g = make();
  kept.set(key, g);
  if (kept.size > KEEP) kept.delete(kept.keys().next().value);
  return g;
}
// c = colliderOf(o). Returns a group whose meshes carry userData.obsId, or null when it cannot (the plain shapes then do).
export function obstacleLook(c) {
  if (c.kind === 'block') return null; // a wall of stone: js/parkour.js draws it
  const o = c.o,
    g = new THREE.Group(),
    seed = hash(o.id + o.kind) % 1000003,
    add = (geo, role) => {
      const m = new THREE.Mesh(geo, mat(role));
      m.name = `built ${o.kind} ${role}`;
      g.add(m);
      return m;
    };
  if (c.kind === 'boulder') {
    if (!ROCK) return null;
    add(
      shape(`b${c.R},${c.h},${seed}`, () => boulderGeometry(c, seed)),
      'rockFit',
    );
    g.position.set(c.cx, c.g0, c.cz);
  } else if (c.kind === 'stump') {
    const s = shape(`s${c.R},${c.h},${seed}`, () => stumpGeometry(c, seed));
    add(s.bark, 'bark');
    add(s.timber, 'timber');
    g.position.set(c.cx, c.g0, c.cz);
  } else {
    // the collider's axis climbs with the ground, its cross-section stands upright: so the shape is sheared along it, not turned
    const L = c.L,
      Z = V(c.dx, (c.yb - c.ya) / L, c.dz),
      X = V(c.dz, 0, -c.dx);
    g.matrixAutoUpdate = false;
    g.matrix.makeBasis(X, V(0, 1, 0), Z).setPosition((c.ax + c.bx) / 2, (c.ya + c.yb) / 2, (c.az + c.bz) / 2);
    if (c.kind === 'log') {
      const s = shape(`l${c.r},${L},${seed}`, () => logGeometry(c, seed));
      add(s.bark, 'bark');
      add(s.timber, 'timber');
    } else {
      const h = o.params.h,
        s = shape(`t${c.r},${L},${h},${seed}`, () => branchGeometry(c, seed, () => -h));
      add(s.bark, 'bark');
      add(s.poles, 'bark');
      add(s.timber, 'timber');
      add(s.leaf, 'sprig');
    }
  }
  g.traverse((x) => {
    x.userData.obsId = o.id;
  });
  g.updateMatrixWorld(true);
  return g;
}
