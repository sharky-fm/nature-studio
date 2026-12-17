// The mountains round a place this repository made itself: the heights come with the place (far.bin, two grids), the first
// metres are the place's own ground carried on, then ranges of the same rock with woods on their gentler slopes, out to the
// haze. Only a picture: nobody can walk there (js/move/world.js keepOnTile). It takes the place of js/world/edge.js.
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { patchShader, addShaderHook, injectAfter } from '../../render/hooks.js';
import { uniforms } from '../../render/look-materials.js';
import { defineMaterial, newMat } from '../../render/materials.js';
import { setShadows } from '../../render/shadows.js';
import { farTrees, treesOutside } from '../edge.js';
import { ARCHETYPES, archetypeIndex, rng } from '../forest/archetypes.js';
import { farMaterial, treeTable } from '../forest/shader.js';
import { ROCK, ROCK_GLSL, placeGround } from './rock.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t,
  smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
const hash = (i, j) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
async function unzip(b) {
  return b[0] === 0x1f && b[1] === 0x8b
    ? new Uint8Array(
        await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
      )
    : b;
}

// { outside(x, z), height(x, z), wooded(x, z) }: what js/world/edge.js outerLand gives for the other places, and where trees can stand
export async function outsideLand(site, bytes, info) {
  const raw = await unzip(bytes),
    grids = [];
  let at = 0;
  for (const g of info.grids) {
    const n = g.nx * g.nz,
      d = new Int16Array(raw.buffer, raw.byteOffset + at, n),
      h = new Float32Array(n);
    at += n * 2;
    const a = new Int16Array(n);
    for (let r = 0, i = 0; r < g.nz; r++)
      for (let c = 0, left = 0; c < g.nx; c++, i++) {
        left = ((left + d[i]) << 16) >> 16;
        a[i] = left + (r ? a[i - g.nx] : 0);
        h[i] = a[i] * g.scale;
      }
    grids.push({ ...g, h });
  }
  const read = (g, x, z) => {
    const c = clamp((x - g.x0) / g.step, 0, g.nx - 1.001),
      r = clamp((z - g.z0) / g.step, 0, g.nz - 1.001),
      i = c | 0,
      j = r | 0,
      u = c - i,
      v = r - j,
      k = j * g.nx + i;
    return (g.h[k] * (1 - u) + g.h[k + 1] * u) * (1 - v) + (g.h[k + g.nx] * (1 - u) + g.h[k + g.nx + 1] * u) * v;
  };
  const B = site.bounds,
    [near, wide] = grids,
    end = -near.x0,
    outside = (x, z) => Math.hypot(Math.max(B.x0 - x, 0, x - B.x1), Math.max(B.z0 - z, 0, z - B.z1)),
    far = (x, z) => {
      const m = Math.max(Math.abs(x), Math.abs(z)),
        t = smooth(end - 140, end - 12, m);
      return t >= 1 ? read(wide, x, z) : t <= 0 ? read(near, x, z) : mix(read(near, x, z), read(wide, x, z), t);
    };
  const height = (x, z) => {
    const d = outside(x, z);
    return d >= 30
      ? far(x, z)
      : mix(site.groundAtWorld(clamp(x, B.x0, B.x1), clamp(z, B.z0, B.z1)), far(x, z), smooth(0, 30, d));
  };
  const slope = (x, z, e = 7) =>
    Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)) / (2 * e);
  const fold = (v, a, b) => {
    const w = b - a;
    let t = (v - a) % (2 * w);
    if (t < 0) t += 2 * w;
    return a + (t > w ? 2 * w - t : t);
  };
  return {
    outside,
    height,
    slope,
    fold,
    wooded: (x, z) => {
      const y = height(x, z);
      return (
        slope(x, z) < 0.78 - 0.3 * hash(Math.round(x / 31), Math.round(z / 31)) &&
        y < 330 + 60 * hash(Math.round(x / 90), Math.round(z / 90))
      );
    },
  };
}
const pines = (list, land, share) => {
  const R = rng(77),
    a = archetypeIndex.hemlock,
    A = ARCHETYPES[a];
  return list
    .filter((t) => land.wooded(t.x, t.z))
    .map((t) => {
      if (R() > share + smooth(60, 260, t.y) * 0.4) return t;
      const H = t.H * 0.85;
      return { ...t, arch: a, H, D: Math.min(t.D * 0.6, H * 0.42), base: H * A.base };
    });
};
export const placeTrees = (plan, B, land) =>
  pines(treesOutside({ ...plan, trees: plan.trees.filter((t) => !t.ledge) }, B, land), land, 0.45);

const FAR_GLSL = `${ROCK_GLSL}
  precision highp sampler2DArray; uniform sampler2DArray uRockA, uRockN; varying vec3 vFar, vFarN; varying vec4 vFarA; float fRock;
  vec4 fSide( sampler2DArray T, vec3 p, vec3 w, float s ) { return texture( T, vec3( p.zy * s, 0.0 ) ) * w.x + texture( T, vec3( p.xy * s + 0.4, 0.0 ) ) * w.z + texture( T, vec3( p.xz * s + 0.7, 0.0 ) ) * w.y; }
  vec3 farLook( vec3 c, float d ) {
    vec3 n = normalize( vFarN ), w = n * n; float dist = distance( cameraPosition, vFar ), m = rV( vFar.xz * 0.013 ) * 0.6 + rV( vFar.xz * 0.043 ) * 0.4, fine = rV( vFar.xz * 0.14 ) * 0.6 + rV( vFar.xz * 0.37 ) * 0.4, b = vFar.y + 0.045 * vFar.x - 0.03 * vFar.z;
    float t1 = fSide( uRockA, vFar, w, 0.031 ).g, t2 = fSide( uRockA, vFar + 31.0, w, 0.0061 ).g, steep = 1.0 - n.y + ( t2 - 0.5 ) * 0.22 + ( m - 0.5 ) * 0.10;
    float u = n.x * n.x > n.z * n.z ? vFar.z : vFar.x, run = rV( vec2( u * 0.085, vFar.y * 0.008 + m * 2.0 ) ) * 0.6 + rV( vec2( u * 0.31, vFar.y * 0.021 ) ) * 0.4;
    vec3 rock = rockHue( vFar, b * 0.34 + 9.0 * m + 2.0 * fine ) * ( 0.22 + 1.45 * mix( t2, t1 * t2 * 2.0, 1.0 - smoothstep( 1200.0, 3200.0, dist ) ) ) * ( 0.74 + 0.40 * rV( vec2( b * 0.052 + 2.0 * m, 1.0 ) ) ) * mix( 1.0, 0.55, smoothstep( 0.48, 0.72, run ) ) * 0.92;
    // the beds and joints of a wall too far off to be built: blocks that stand a little out or in, each bed with its shade under it
    float bed = b / 15.0 + 1.3 * rV( vFar.xz * 0.011 ), bi = floor( bed ), bf = bed - bi, jo = ( u + 5.0 * rV( vec2( vFar.y * 0.05, bi ) ) ) / ( 11.0 + 16.0 * rH( vec2( bi, 3.0 ) ) ) + 7.0 * rH( vec2( bi, 5.0 ) ), jf = jo - floor( jo ), block = rH( vec2( floor( jo ), bi ) ), near_ = 1.0 - smoothstep( 900.0, 2600.0, dist );
    float roof = smoothstep( 0.14, 0.02, 1.0 - bf ) * step( 0.30, rH( vec2( bi, 7.0 ) ) ) * ( 0.35 + 0.65 * block ), crack = smoothstep( 0.07, 0.0, jf ) * step( 0.45, block );
    rock *= mix( 1.0, ( 0.80 + 0.40 * block ) * ( 1.0 - 0.50 * roof ) * ( 1.0 - 0.45 * crack ) * ( 1.0 + 0.22 * smoothstep( 0.10, 0.0, bf ) ), near_ );
    float line = smoothstep( 300.0, 430.0, vFar.y + ( m - 0.5 ) * 120.0 ), calm = 1.0 - smoothstep( 700.0, 2400.0, dist );
    vec3 wood = mix( vec3( 0.026, 0.044, 0.018 ), vec3( 0.047, 0.066, 0.022 ), m ) * mix( 1.0, 0.55 + 0.9 * fine, calm ), grass = mix( vec3( 0.105, 0.120, 0.040 ), vec3( 0.150, 0.140, 0.065 ), m ), scree = vec3( 0.30, 0.28, 0.25 ) * ( 0.7 + 0.6 * t1 );
    vec3 soft = mix( wood, mix( grass, scree, smoothstep( 0.10, 0.24, steep ) ), line ); fRock = smoothstep( 0.20, 0.33, steep ); vec3 land = mix( soft, rock, fRock );
    return mix( c, land, smoothstep( 35.0, 190.0, d + ( m - 0.5 ) * 60.0 ) );
  }`;
export const farHook = (own) => (sh) => {
  uniforms(sh, { uRockA: ROCK.a, uRockN: ROCK.n });
  injectAfter(
    sh,
    'vertex',
    'common',
    'attribute vec4 aFar; attribute float aOut; varying vec3 vFar, vFarN; varying vec4 vFarA;',
  );
  injectAfter(sh, 'vertex', 'begin_vertex', 'vFar = position; vFarN = normal; vFarA = vec4( aFar.xyz, aOut );');
  injectAfter(sh, 'fragment', 'lights_pars_begin', FAR_GLSL);
  injectAfter(sh, 'fragment', 'alphamap_fragment', 'diffuseColor.rgb = farLook( diffuseColor.rgb, vFarA.w );');
  if (own)
    sh.fragmentShader = patchShader(sh.fragmentShader, ['gN = vec3( 0.0, 1.0, 0.0 );', 'gN = normalize( vFarN );']);
  else
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      '{ vec3 n = normalize( vFarN ), w = n * n, r = fSide( uRockN, vFar, w, 0.0125 ).xyz * 1.2 + fSide( uRockN, vFar + 17.0, w, 0.047 ).xyz * 0.8 - 1.0; vec3 t = vec3( r.x * w.z, - r.y * ( w.x + w.z ), r.x * w.x ); n = normalize( n + t * 2.2 * fRock ); normal = normalize( ( viewMatrix * vec4( n, 0.0 ) ).xyz ); }',
    );
  const look = 'nsLook( cameraPosition - vViewPosition * mat3( viewMatrix ) );',
    chunk = THREE.ShaderChunk.lights_fragment_begin;
  sh.fragmentShader = patchShader(sh.fragmentShader, [
    '#include <lights_fragment_begin>',
    patchShader(chunk, [
      look,
      `${look}\n float fOut = smoothstep( 0.0, 40.0, vFarA.w ); nsShadeHere = mix( nsShadeHere, vFarA.y, fOut ); nsOpen = mix( nsOpen, 1.0, fOut );`,
    ]),
  ]);
  injectAfter(
    sh,
    'fragment',
    'lights_fragment_end',
    'reflectedLight.indirectDiffuse *= mix( 1.0, vFarA.x, smoothstep( 20.0, 120.0, vFarA.w ) );',
  );
};

let defined = false;
// the same calls as js/world/edge.js createEdge gives back
export function createOutside(forest, B, land, sun) {
  if (!defined) {
    defined = true;
    defineMaterial('farLand', { type: 'standard', roughness: 1, metalness: 0, shadow: 'receive' });
  }
  const group = new THREE.Group(),
    own = [];
  group.name = 'outside';
  const step = 2,
    nx = Math.round((B.x1 - B.x0) / step),
    nz = Math.round((B.z1 - B.z0) / step),
    rim = [];
  for (let i = 0; i < nx; i++) rim.push([B.x0 + i * step, B.z0]);
  for (let i = 0; i < nz; i++) rim.push([B.x1, B.z0 + i * step]);
  for (let i = 0; i < nx; i++) rim.push([B.x1 - i * step, B.z1]);
  for (let i = 0; i < nz; i++) rim.push([B.x0, B.z1 - i * step]);
  const rings = [0];
  while (rings.at(-1) < 6000) {
    const d = rings.at(-1);
    rings.push(d + Math.max(2 + d * 0.08, Math.min(d * 0.036 + 4, 1e3)));
    if (rings.length < 4) rings[rings.length - 1] = [2, 5, 9][rings.length - 2];
  }
  const n = rim.length,
    N = rings.length * n,
    cx = (B.x0 + B.x1) / 2,
    cz = (B.z0 + B.z1) / 2,
    pos = new Float32Array(N * 3),
    out = new Float32Array(N),
    far = new Uint8Array(N * 4);
  rings.forEach((d, r) =>
    rim.forEach(([ex, ez], k) => {
      const l = Math.max(Math.abs(ex - cx) / (B.x1 - B.x0), Math.abs(ez - cz) / (B.z1 - B.z0)) * (B.x1 - B.x0),
        f = 1 + d / l,
        x = cx + (ex - cx) * f,
        z = cz + (ez - cz) * f,
        i = r * n + k;
      pos[i * 3] = x;
      pos[i * 3 + 1] = land.height(x, z) - (r === 1 ? 0.02 : 0);
      pos[i * 3 + 2] = z;
      out[i] = d;
    }),
  );
  // light on it: how far it lies below what is round it, and whether a ridge towards the sun hides it
  for (let i = 0; i < N; i++) {
    const x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2];
    let s = 1,
      o = 0;
    if (out[i] > 1) {
      for (let t = 30; t < 1500; t *= 1.45) {
        const over = land.height(x + sun.x * t, z + sun.z * t) - y - sun.y * t - 2;
        if (over > 0) s = Math.min(s, 1 - smooth(0, 4 + t * 0.03, over));
      }
      const e = 30 + out[i] * 0.05;
      for (const [a, b] of [
        [e, 0],
        [-e, 0],
        [0, e],
        [0, -e],
      ])
        o += (land.height(x + a, z + b) - y) / e;
    }
    far[i * 4] = 255 * clamp(1 - Math.max(0, o / 4) * 0.8, 0.35, 1);
    far[i * 4 + 1] = 255 * s;
  }
  const maps = ctx.site.maps;
  for (const k of ['shade', 'lie', 'tint']) {
    const t = maps[k];
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    t.needsUpdate = true;
  }
  const A = {
      position: new THREE.BufferAttribute(pos, 3),
      aOut: new THREE.BufferAttribute(out, 1),
      aFar: new THREE.BufferAttribute(far, 4, true),
    },
    whole = new THREE.BufferGeometry(),
    idx = [];
  for (let r = 0; r < rings.length - 1; r++)
    for (let k = 0; k < n; k++) {
      const a = r * n + k,
        b = r * n + ((k + 1) % n);
      idx.push(a, b, a + n, b, b + n, a + n);
    }
  whole.setAttribute('position', A.position);
  whole.setIndex(idx);
  whole.computeVertexNormals();
  A.normal = whole.attributes.normal;
  A.color = new THREE.BufferAttribute(new Uint8Array(N * 4).fill(128), 4, true);
  const near = addShaderHook(placeGround(maps.material(null)), 'place-near-v1', farHook(true)),
    plain = addShaderHook(newMat('farLand', { defines: { NS_MATTE: '' } }), 'place-far-v1', farHook(false)),
    cut = rings.findIndex((d) => d > 265),
    SEC = 12;
  for (const [from, to, m] of [
    [0, cut, near],
    [cut, rings.length - 1, plain],
  ])
    for (let s = 0; s < SEC; s++) {
      const k0 = Math.floor((s * n) / SEC),
        k1 = Math.floor(((s + 1) * n) / SEC),
        ix = [],
        box = new THREE.Box3(),
        v = new THREE.Vector3();
      for (let r = from; r < to; r++)
        for (let k = k0; k < k1; k++) {
          const a = r * n + k,
            b = r * n + ((k + 1) % n);
          ix.push(a, b, a + n, b, b + n, a + n);
          box.expandByPoint(v.fromArray(pos, a * 3));
          box.expandByPoint(v.fromArray(pos, (b + n) * 3));
        }
      const g = new THREE.BufferGeometry();
      for (const q in A) g.setAttribute(q, A[q]);
      g.setIndex(ix);
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(g, m);
      mesh.name = 'mountains';
      mesh.raycast = () => {};
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      group.add(mesh);
      own.push(() => g.dispose());
    }
  own.push(() => {
    near.dispose();
    plain.dispose();
  });
  for (const list0 of farTrees(B, land)) {
    const list = pines(
      list0.filter((t) => land.outside(t.x, t.z) < 1100),
      land,
      0.55,
    );
    if (!list.length) continue;
    const table = treeTable(list),
      m = farMaterial(forest.K.far, table),
      g = forest.K.card.clone(),
      a = new Float32Array(list.length * 4),
      s = new THREE.Box3(),
      v = new THREE.Vector3();
    list.forEach((t, i) => {
      a.set([i, 1, 1, 0], i * 4);
      s.expandByPoint(v.set(t.x, t.y, t.z));
      s.expandByPoint(v.set(t.x, t.y + t.H, t.z));
    });
    g.setAttribute('aInst', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = list.length;
    g.boundingSphere = s.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'far trees';
    mesh.raycast = () => {};
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 1;
    group.add(setShadows(mesh, 'none'));
    own.push(() => {
      g.dispose();
      m.dispose();
      table.dispose();
    });
  }
  ctx.siteGroup.add(group);
  return {
    group,
    land,
    follow() {},
    dispose() {
      group.removeFromParent();
      for (const f of own) f();
    },
  };
}
