// Beyond the site (plan F6). The laser's data ends at the edge of the tile; the land must not. Outside it goes on as:
//   a skirt     ground from the edge out to the horizon: the site's own ground mirrored, drawn with the site's own
//               material (lawn stays lawn, the aerial photo carries on too), turning into wooded hills
//   trees       the site's own forest, carried over the edge (js/world/forest/index.js draws them like all others);
//               where the site is open a wood closes in from 60 m on, so that no field ends in nothing;
//               then single far pictures, thinner and larger with the distance, up to the hills under the haze
// Nothing out here is measured and nobody can walk here (js/move/world.js keepOnTile).
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { defineMaterial, newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { quality } from '../render/quality.js';
import { patchShader, addShaderHook, injectAfter } from '../render/hooks.js';
import { ARCHETYPES, archetypeIndex, rng } from './forest/archetypes.js';
import { U, treeTable, farMaterial } from './forest/shader.js';

defineMaterial('edgeGround', { type: 'standard', roughness: 1, metalness: 0, shadow: 'receive' });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t,
  smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
export const NEAR_LAND = 230; // how far out the site's own trees are carried, m

// a smooth random surface, -1..1
const hash = (i, j) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function noise(x, z) {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = x - i,
    v = z - j,
    a = u * u * (3 - 2 * u),
    b = v * v * (3 - 2 * v);
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b) * 2 - 1;
}

// { outside(x, z), height(x, z) } for the land around a site with these bounds (scene metres)
export function outerLand(B, parkHeight) {
  const fold = (v, a, b) => {
    const w = b - a;
    let t = (v - a) % (2 * w);
    if (t < 0) t += 2 * w;
    return a + (t > w ? 2 * w - t : t);
  };
  let mean = 0,
    n = 0;
  for (let i = 0; i <= 20; i++)
    for (let j = 0; j <= 20; j++) {
      mean += parkHeight(mix(B.x0, B.x1, i / 20), mix(B.z0, B.z1, j / 20));
      n++;
    }
  mean /= n;
  const outside = (x, z) => Math.hypot(Math.max(B.x0 - x, 0, x - B.x1), Math.max(B.z0 - z, 0, z - B.z1));
  const height = (x, z) => {
    const d = outside(x, z),
      own = parkHeight(fold(x, B.x0, B.x1), fold(z, B.z0, B.z1));
    if (d < 60) return own;
    const hills =
      mean +
      (noise(x / 470 + 11.3, z / 470 - 4.1) * 0.65 + noise(x / 190 - 7, z / 190 + 2) * 0.22) * (26 + d * 0.035) +
      d * 0.022;
    return mix(own, hills, smooth(60, 620, d));
  };
  return { outside, height, mean, fold };
}

// The site's trees once more, outside its edge: rows for the forest's own table, so every level and the wind work on them.
export function treesOutside(plan, B, land) {
  const out = [],
    W = B.x1 - B.x0,
    D = B.z1 - B.z0,
    CELL = 7,
    grid = new Set(),
    key = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
  const wrap = (v, a, w) => a + ((((v - a) % w) + w) % w);
  for (let sx = -1; sx <= 1; sx++)
    for (let sz = -1; sz <= 1; sz++) {
      if (!sx && !sz) continue;
      for (const t of plan.trees) {
        if (t.kind === 'app') continue;
        // mirrored over the edge, then pushed along it, so that no tree stands face to face with its own copy
        const ux = wrap(t.x + (sz ? 137 : 0), B.x0, W),
          uz = wrap(t.z + (sx ? 151 : 0), B.z0, D);
        const x = sx < 0 ? 2 * B.x0 - ux : sx > 0 ? 2 * B.x1 - ux : ux,
          z = sz < 0 ? 2 * B.z0 - uz : sz > 0 ? 2 * B.z1 - uz : uz,
          d = land.outside(x, z);
        if (d < 0.8 || d > (t.kind === 'crown' ? NEAR_LAND : t.kind === 'stem' ? 70 : 34)) continue;
        if (t.kind === 'crown') grid.add(key(x, z));
        out.push({
          ...t,
          kind: t.kind === 'crown' ? 'edge' : t.kind,
          outer: true,
          id: `${t.id}@${sx}${sz}`,
          x,
          z,
          y: land.height(x, z),
          lean: [-t.lean[0], t.lean[1]],
          off: [-t.off[0], t.off[1]],
          yaw: t.yaw + 2.1,
          base: t.base * (d < 25 ? 0.8 : 1),
        });
      }
    }
  // the wood that closes in where the mirrored land is open: first single trees and thickets, whole from about 170 m on
  const G = 8.5,
    i0 = Math.floor((B.x0 - NEAR_LAND) / G),
    i1 = Math.ceil((B.x1 + NEAR_LAND) / G),
    j0 = Math.floor((B.z0 - NEAR_LAND) / G),
    j1 = Math.ceil((B.z1 + NEAR_LAND) / G);
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const x = (i + 0.1 + hash(i, j * 3 + 1) * 0.8) * G,
        z = (j + 0.1 + hash(i * 5 + 2, j) * 0.8) * G,
        d = land.outside(x, z);
      if (d < 55 || d > NEAR_LAND) continue;
      const thick = smooth(70, 175, d + noise(x / 60 + 3, z / 60 - 8) * 48 + noise(x / 21, z / 21 + 40) * 22);
      if (hash(i + 77, j - 31) > thick * 0.97) continue;
      let near = false;
      for (const [a, b] of [
        [0, 0],
        [2.5, 0],
        [-2.5, 0],
        [0, 2.5],
        [0, -2.5],
      ])
        near ||= grid.has(key(x + a, z + b));
      if (near || (d < 150 && plan.bare?.(land.fold(x, B.x0, B.x1), land.fold(z, B.z0, B.z1)))) continue;
      const R = rng(i * 4099 + j * 7 + 5),
        arch = archetypeIndex[R.pick(POOL)],
        A = ARCHETYPES[arch],
        rim = 1 - thick,
        H = mix(R.range(20, 31), R.range(8, 19), R() < 0.25 + rim * 0.6 ? 1 : 0),
        g = R(),
        b = R.range(0.85, 1.15);
      out.push({
        kind: 'edge',
        outer: true,
        id: `w${i}.${j}`,
        x,
        z,
        y: land.height(x, z),
        H,
        base: H * A.base * mix(0.85, 0.35, rim),
        D: clamp(((H * A.D) / A.H) * 1.25, 4, 15),
        r: H * 0.0085,
        lean: [R.range(-0.04, 0.04), R.range(-0.04, 0.04)],
        off: [0, 0],
        yaw: R() * 6.28,
        arch,
        tint: [b * mix(0.9, 1.15, g), b, b * 0.92],
        sun: 0.4,
      });
    }
  return out;
}

const FAR_END = 1750,
  LOW_END = 620,
  POOL = ['oak-broad', 'oak-tall', 'tulip-wide', 'maple', 'beech', 'tulip-tall', 'hickory'];
// Single pictures from NEAR_LAND to FAR_END: one list per eighth of the compass, so that what lies behind the camera is not drawn.
export function farTrees(B, land) {
  const sectors = Array.from({ length: 8 }, () => []),
    R = rng(4711),
    pool = POOL.map((n) => archetypeIndex[n]);
  const cx = (B.x0 + B.x1) / 2,
    cz = (B.z0 + B.z1) / 2,
    half = Math.max(B.x1 - B.x0, B.z1 - B.z0) / 2;
  for (let d = NEAR_LAND - 8; d < FAR_END;) {
    const grow = mix(1.05, 2.1, smooth(NEAR_LAND, FAR_END, d)),
      gap = 10.5 * grow,
      r = half + d,
      around = Math.floor((8 * r) / gap); // square rings, like the edge itself
    for (let k = 0; k < around; k++) {
      const s = ((k + R() * 0.9) / around) * 4,
        side = Math.floor(s),
        u = (s - side) * 2 - 1,
        e = d + R() * gap,
        q = half + e;
      const x = cx + [u * q, q, -u * q, -q][side],
        z = cz + [-q, u * q, q, -u * q][side];
      const arch = pool[Math.floor(R() * pool.length)],
        A = ARCHETYPES[arch],
        H = R.range(21, 33) * mix(1, 1.18, grow - 1),
        b = R.range(0.8, 1.2),
        g = R();
      sectors[Math.floor(((Math.atan2(z - cz, x - cx) + Math.PI) / (2 * Math.PI)) * 8) % 8].push({
        x,
        z,
        y: land.height(x, z) - 1.5 * grow,
        H,
        base: H * A.base * 0.75,
        D: Math.min(A.D * 1.25 * grow, H * 1.3),
        r: 0.25,
        lean: [0, 0],
        off: [0, 0],
        yaw: R() * 6.28,
        arch,
        tint: [b * mix(0.9, 1.18, g), b, b * 0.9],
        sun: 0.5,
      });
    }
    d += gap * 0.86;
  }
  return sectors;
}

// What the land outside turns into, by how far out it lies: darker under the trees, then the roof of the forest itself.
// `c` is the ground's colour so far. Told by place, so it does not stretch; without leaves the far hills are bare wood.
const WOODED = /* glsl */ `
  varying vec3 vEdge, vEdgeN; varying float vOut; uniform float uLeafOn;
  float eH( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
  float eV( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( eH( i ), eH( i + vec2( 1, 0 ) ), f.x ), mix( eH( i + vec2( 0, 1 ) ), eH( i + 1.0 ), f.x ), f.y ); }
  vec3 wooded( vec3 c ) {
    float far = eV( vEdge.xz / 46.0 ), tops = eV( vEdge.xz / 9.0 ) * 0.6 + eV( vEdge.xz / 3.7 ) * 0.4, fine = 1.0 - smoothstep( 500.0, 1600.0, length( vViewPosition ) );
    c = mix( c, mix( c * 0.4, vec3( 0.030, 0.042, 0.014 ), 0.45 ), smoothstep( 110.0, 215.0, vOut + ( far - 0.5 ) * 60.0 ) );
    vec3 roof = mix( vec3( 0.105, 0.088, 0.072 ), mix( vec3( 0.030, 0.056, 0.016 ), vec3( 0.052, 0.078, 0.022 ), far ), uLeafOn ) * mix( 1.0, 0.55 + 0.9 * tops, fine );
    return mix( c, roof, smoothstep( 260.0, 360.0, vOut ) );
  }`;
const woodedHook = (own) => (sh) => {
  sh.uniforms.uLeafOn = U.uLeafOn;
  injectAfter(sh, 'vertex', 'common', 'attribute float aOut; varying vec3 vEdge, vEdgeN; varying float vOut;');
  injectAfter(sh, 'vertex', 'begin_vertex', 'vEdge = position; vEdgeN = normal; vOut = aOut;');
  injectAfter(sh, 'fragment', 'common', WOODED);
  injectAfter(sh, 'fragment', 'color_fragment', 'diffuseColor.rgb = wooded( diffuseColor.rgb );');
  // Only the inner rings use ground-look's map normals. The plain roof
  // already gets the mesh normal from MeshStandardMaterial.
  if (own)
    sh.fragmentShader = patchShader(sh.fragmentShader, ['gN = vec3( 0.0, 1.0, 0.0 );', 'gN = normalize( vEdgeN );']);
};

export function createEdge(forest, B, land) {
  const group = new THREE.Group();
  group.name = 'edge';
  const own = [];
  // ---- the ground: rings of points round the edge of the app's terrain, the first one exactly on it
  const step = 2,
    nx = Math.round((B.x1 - B.x0) / step),
    nz = Math.round((B.z1 - B.z0) / step),
    rim = [];
  for (let i = 0; i < nx; i++) rim.push([B.x0 + i * step, B.z0]);
  for (let i = 0; i < nz; i++) rim.push([B.x1, B.z0 + i * step]);
  for (let i = 0; i < nx; i++) rim.push([B.x1 - i * step, B.z1]);
  for (let i = 0; i < nz; i++) rim.push([B.x0, B.z1 - i * step]);
  const OWN = 380,
    cx = (B.x0 + B.x1) / 2,
    cz = (B.z0 + B.z1) / 2,
    rings = [
      0,
      2,
      5,
      9,
      14,
      20,
      27,
      35,
      44,
      54,
      66,
      80,
      96,
      114,
      134,
      156,
      180,
      208,
      240,
      280,
      325,
      OWN,
      450,
      540,
      650,
      790,
      960,
      1180,
      1460,
      1800,
      2200,
      2700,
      3400,
    ],
    n = rim.length,
    N = rings.length * n;
  const pos = new Float32Array(N * 3),
    col = new Float32Array(N * 3),
    out = new Float32Array(N),
    idx = [],
    leafy = [0.04, 0.066, 0.019];
  // what the app's own terrain has at a place: its colours and, once the photo is there, where the photo lies
  const T = ctx.site.park.terrain,
    shown = ctx.terrainMesh,
    fromTerrain = (name, k) => {
      const a = shown?.geometry.attributes[name]?.array;
      return (
        a &&
        ((x, z) => {
          const u = clamp((land.fold(x, B.x0, B.x1) - T.x0) / T.step, 0, T.nx - 1.001),
            v = clamp((T.y_top + land.fold(z, B.z0, B.z1)) / T.step, 0, T.ny - 1.001),
            i = Math.floor(u),
            j = Math.floor(v),
            at = (p, q, m) => a[((j + q) * T.nx + i + p) * k + m];
          return Array.from({ length: k }, (_, m) =>
            mix(mix(at(0, 0, m), at(1, 0, m), u - i), mix(at(0, 1, m), at(1, 1, m), u - i), v - j),
          );
        })
      );
    };
  const painted = fromTerrain('color', 3);
  rings.forEach((d, r) =>
    rim.forEach(([ex, ez], k) => {
      const l = Math.max(Math.abs(ex - cx) / (B.x1 - B.x0), Math.abs(ez - cz) / (B.z1 - B.z0)) * (B.x1 - B.x0),
        f = 1 + d / l,
        x = cx + (ex - cx) * f,
        z = cz + (ez - cz) * f,
        i = r * n + k,
        o = i * 3;
      // far out the ground stands for the roof of the forest, and the single trees poke out of it; on the last ridges it is the trees
      const roof =
        smooth(NEAR_LAND + 40, NEAR_LAND + 420, d) * 17 + smooth(1500, 2000, d) * (hash(k * 7, r * 13) - 0.5) * 9;
      pos[o] = x;
      pos[o + 1] = land.height(x, z) + roof - (r === 1 ? 0.02 : 0);
      pos[o + 2] = z;
      out[i] = d;
      const c = painted?.(x, z) ?? [0.3, 0.4, 0.25],
        g = smooth(120, OWN, d);
      for (let m = 0; m < 3; m++) col[o + m] = mix(c[m], leafy[m] / 0.5, g);
    }),
  );
  if (ctx.site.maps)
    for (const k of ['shade', 'lie', 'tint']) {
      const t = ctx.site.maps[k];
      if (t) {
        t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
        t.needsUpdate = true;
      }
    } // the land outside is the site's own, mirrored: so are its maps
  let cut = 0;
  for (let r = 0; r < rings.length - 1; r++) {
    if (rings[r] === OWN) cut = idx.length;
    for (let k = 0; k < n; k++) {
      const a = r * n + k,
        b = r * n + ((k + 1) % n),
        c = a + n,
        d = b + n;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aOut', new THREE.BufferAttribute(out, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * 2), 2));
  geo.addGroup(0, cut, 0);
  geo.addGroup(cut, idx.length - cut, 1);
  // up to OWN the site's own ground, which has turned into the roof of the forest by then; from there on that roof alone
  const plain = addShaderHook(newMat('edgeGround', { defines: { NS_MATTE: '' } }), 'edge-roof-v1', woodedHook(false)),
    same = ctx.site.maps?.material
      ? addShaderHook(ctx.site.maps.material(null), 'edge-own-v1', woodedHook(true))
      : null;
  const ground = new THREE.Mesh(geo, [same ?? shown?.userData.plainMat ?? plain, plain]);
  ground.name = 'edge ground';
  ground.raycast = () => {};
  ground.matrixAutoUpdate = false;
  ground.receiveShadow = true;
  ground.renderOrder = 2;
  group.add(ground);
  own.push(() => {
    geo.dispose();
    plain.dispose();
    same?.dispose();
  });
  // the Photo button changes the terrain's material: the land outside goes along, with the photo mirrored like the rest
  let photo = false;
  const follow = () => {
    const p = ctx.camera.position,
      up = smooth(22, 60, p.y - land.height(p.x, p.z));
    const reach = quality.get('edgeReach'); // the rows drawn from the ground: LOW_END, fewer in a headset
    for (const f of far)
      f.g.instanceCount = Math.round(mix(reach < LOW_END ? f.rows.filter((d) => d < reach).length : f.few, f.all, up));
    const t = ctx.terrainMesh;
    if (!t) return;
    const isPhoto = t.material === t.userData.imgMat;
    if (isPhoto && !photo) {
      const at = fromTerrain('uv', 2),
        a = geo.attributes.uv;
      if (!at) return;
      photo = true;
      for (let i = 0; i < N; i++) {
        const [u, v] = at(pos[i * 3], pos[i * 3 + 2]);
        a.setXY(i, u, v);
      }
      a.needsUpdate = true;
    }
    ground.material[0] = isPhoto ? t.material : (same ?? t.material);
  };
  // ---- the far trees, nearest first. Near the ground the first few rows hide the rest, so only they are drawn
  const far = [];
  for (const list of farTrees(B, land)) {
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
    const rows = [];
    for (const t of list) rows.push(Math.max(B.x0 - t.x, t.x - B.x1, B.z0 - t.z, t.z - B.z1));
    far.push({ g, all: list.length, few: rows.filter((d) => d < LOW_END).length, rows });
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'edge trees';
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
    follow,
    dispose() {
      group.removeFromParent();
      for (const f of own) f();
    },
  };
}
