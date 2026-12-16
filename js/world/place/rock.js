// The rock of a place this repository made itself, drawn: the very quads js/move/skin.js answers with, so what a hand finds is
// what the eye sees. The file holds the rock three times, each grade half as fine; pieces of about 45 m change grade with distance.
// A piece reaches one cell into its neighbour, so that two grades side by side leave no gap.
//
// Light: every point carries how open it is to the sky and whether the (fixed) sun reaches it past the rest of the rock, worked
// out when the place was made; near the body the app's shadow map sharpens that. Colour: sandstone in beds, stained, streaked,
// grown over with lichen, by place, on the two pictures of assets/rock/.
import * as THREE from 'three';
import { SkinGrid } from '../../move/skin.js';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { defineMaterial, newMat } from '../../render/materials.js';
import { FLOOR, uniforms } from '../../render/look-materials.js';
import { setShadows } from '../../render/shadows.js';
import { arrayTexture } from '../../render/textures.js';

const UX = [0, 0, 1],
  UY = [1, 0, 0],
  UZ = [0, 1, 0],
  VX = [0, 1, 0],
  VY = [0, 0, 1],
  VZ = [1, 0, 0];
export const ROCK = { a: { value: null }, n: { value: null } };
export const loadRock = async () => {
  [ROCK.a.value, ROCK.n.value] = await Promise.all([
    arrayTexture('assets/rock/rock-a.webp', { srgb: true }),
    arrayTexture('assets/rock/rock-n.webp'),
  ]);
};
// distances in metres at which a piece goes from the finest grade to the middle one, and from that to the coarse one
export const REACH = { low: [26, 90], med: [60, 170], high: [125, 320] };

// pieces of `per` blocks a side → [{ key, geometry }]
function cut(G, per, nor) {
  const L = G.L,
    S = per * 16,
    groups = new Map(),
    { h, q } = G;
  for (let b = 0; b < L.blocks; b++) {
    const k = `${Math.floor(L.pos[b * 3] / per)},${Math.floor(L.pos[b * 3 + 1] / per)},${Math.floor(L.pos[b * 3 + 2] / per)}`;
    (groups.get(k) || groups.set(k, []).get(k)).push(b);
  }
  // the quads of the first layer of cells beyond a piece belong to it as well: they close the seam
  const extra = new Map();
  for (let b = 0; b < L.blocks; b++) {
    const at = [0, 1, 2].map((a) => Math.floor(L.pos[b * 3 + a] / per)),
      low = [0, 1, 2].map((a) => L.pos[b * 3 + a] % per === 0);
    for (let c = 1; c < 8; c++) {
      if ([0, 1, 2].some((a) => (c >> a) & 1 && !low[a])) continue;
      const k = at.map((v, a) => v - ((c >> a) & 1)).join();
      if (groups.has(k)) (extra.get(k) || extra.set(k, []).get(k)).push([b, c]);
    }
  }
  const local = new Int32Array(L.verts).fill(-1),
    out = [],
    wet = L.a[2];
  for (const [key, list] of groups) {
    const ids = [],
      cells = [],
      idx = [],
      add = (v, x, y, z) => {
        if (local[v] < 0) {
          local[v] = ids.length;
          ids.push(v);
          cells.push(x, y, z);
        }
        return local[v];
      };
    const block = (b, edge) => {
      const X = L.pos[b * 3] * 16,
        Y = L.pos[b * 3 + 1] * 16,
        Z = L.pos[b * 3 + 2] * 16;
      let v = G.base[b];
      for (let r = 0; r < 256; r++) {
        const m0 = L.mask[b * 256 + r];
        for (let m = m0; m; m &= m - 1, v++) {
          let code = L.quad[v];
          if (!code) continue;
          const x = X + 31 - Math.clz32(m & -m),
            y = Y + (r & 15),
            z = Z + (r >> 4);
          if (edge && ((edge & 1 && x !== X) || (edge & 2 && y !== Y) || (edge & 4 && z !== Z))) continue;
          for (let a = 0; a < 3; a++, code = (code / 5) | 0) {
            const t = code % 5;
            if (!t) continue;
            const x1 = x - UX[a],
              y1 = y - UY[a],
              z1 = z - UZ[a],
              x2 = x1 - VX[a],
              y2 = y1 - VY[a],
              z2 = z1 - VZ[a],
              x3 = x - VX[a],
              y3 = y - VY[a],
              z3 = z - VZ[a];
            const p = add(v, x, y, z),
              p1 = add(G.at(x1, y1, z1), x1, y1, z1),
              p2 = add(G.at(x2, y2, z2), x2, y2, z2),
              p3 = add(G.at(x3, y3, z3), x3, y3, z3);
            if (t === 1) idx.push(p, p1, p2, p, p2, p3);
            else if (t === 2) idx.push(p, p1, p3, p1, p2, p3);
            else if (t === 3) idx.push(p, p2, p1, p, p3, p2);
            else idx.push(p, p3, p1, p1, p3, p2);
          }
        }
      }
    };
    for (const b of list) block(b, 0);
    for (const [b, c] of extra.get(key) || []) block(b, c);
    if (!idx.length) {
      for (const v of ids) local[v] = -1;
      continue;
    }
    const n = ids.length,
      pos = new Float32Array(n * 3),
      nr = new Int8Array(n * 4),
      lit = new Uint8Array(n * 4);
    let x0 = 1e9,
      y0 = 1e9,
      z0 = 1e9,
      x1 = -1e9,
      y1 = -1e9,
      z1 = -1e9;
    for (let i = 0; i < n; i++) {
      const v = ids[i],
        x = (pos[i * 3] = G.x0 + cells[i * 3] * h + G.PX[v] * q),
        y = (pos[i * 3 + 1] = G.y0 + cells[i * 3 + 1] * h + G.PY[v] * q),
        z = (pos[i * 3 + 2] = G.z0 + cells[i * 3 + 2] * h + G.PZ[v] * q);
      nr[i * 4] = nor[v * 3];
      nr[i * 4 + 1] = nor[v * 3 + 1];
      nr[i * 4 + 2] = nor[v * 3 + 2];
      const w = wet[v],
        kind = w & 15;
      lit[i * 4] = L.a[0][v];
      lit[i * 4 + 1] = L.a[1][v];
      lit[i * 4 + 2] = kind === 1 ? 255 : kind === 3 ? (w >> 4) * 6 : 0;
      lit[i * 4 + 3] = kind === 2 || kind === 0 ? (w >> 4) * 17 : 0;
      local[v] = -1;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true));
    g.setAttribute('aRock', new THREE.BufferAttribute(lit, 4, true));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? Uint16Array.from(idx) : Uint32Array.from(idx), 1));
    g.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    out.push({ key: key.split(',').map(Number), g, side: S });
  }
  return out;
}

export function buildRock(data, skin, tier = 'high') {
  if (!defined) {
    defined = true;
    defineMaterial('cliff', { type: 'standard', color: 0xffffff, roughness: 1, metalness: 0, shadow: 'both' });
  }
  const group = new THREE.Group(),
    m = rockMaterial(),
    tree = new Map();
  group.name = 'rock';
  let tris = 0;
  // the coarse pieces are the roots; under each lie up to eight places, each with a middle and a fine piece
  const L = data.levels,
    grids = [skin, new SkinGrid(L[1]), new SkinGrid(L[2])],
    per = [4, 2, 2];
  for (let k = 2; k >= 0; k--)
    for (const { key, g } of cut(grids[k], per[k], k ? grids[k].normals() : skin.nor)) {
      const mesh = new THREE.Mesh(g, m);
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      mesh.name = `rock ${k}`;
      mesh.raycast = () => {};
      setShadows(mesh, k === 0 ? 'both' : 'receive');
      group.add(mesh);
      tris += g.index.count / 3;
      const root = (k === 2 ? key : key.map((v) => v >> 1)).join(),
        T = tree.get(root) || tree.set(root, { far: null, parts: new Map(), box: new THREE.Box3() }).get(root);
      if (k === 2) {
        T.far = mesh;
        T.box.union(g.boundingBox);
      } else {
        const p =
          T.parts.get(key.join()) ||
          T.parts.set(key.join(), { mid: null, near: null, box: new THREE.Box3() }).get(key.join());
        p[k === 1 ? 'mid' : 'near'] = mesh;
        p.box.union(g.boundingBox);
        T.box.union(g.boundingBox);
      }
    }
  const nodes = [...tree.values()];
  let reach = REACH[tier],
    last = new THREE.Vector3(1e9, 0, 0);
  return {
    group,
    tris,
    setTier(t) {
      reach = REACH[t] || REACH.high;
      last.x = 1e9;
    },
    // before a picture: which grade where. A piece that has changed waits 6 % before it changes back
    update(c) {
      if (last.distanceToSquared(c) < 4) return;
      last.copy(c);
      const back = (d, r, was) => d < r * (was ? 1.06 : 1);
      for (const T of nodes) {
        const near = back(T.box.distanceToPoint(c), reach[1], T.open) && T.parts.size > 0;
        T.open = near;
        if (T.far) T.far.visible = !near;
        for (const p of T.parts.values()) {
          const fine = near && p.near && (back(p.box.distanceToPoint(c), reach[0], p.fine) || !p.mid);
          p.fine = fine;
          if (p.near) p.near.visible = !!fine;
          if (p.mid) p.mid.visible = near && !fine;
        }
      }
    },
    dispose() {
      for (const o of group.children) o.geometry.dispose();
      m.dispose();
    },
  };
}
let defined = false;

// ---------------------------------------------------------------- how it looks
export const ROCK_GLSL = `
float rH( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float rV( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( rH( i ), rH( i + vec2( 1, 0 ) ), f.x ), mix( rH( i + vec2( 0, 1 ) ), rH( i + 1.0 ), f.x ), f.y ); }
// the hue of sandstone at a place: b = how high in the pile of beds. Grey-buff, with warmer and paler beds, and stains as wide as a house
vec3 rockHue( vec3 p, float b ) {
  float band = rV( vec2( b * 0.21, 3.7 ) ) * 0.62 + rV( vec2( b * 0.83, 9.1 ) ) * 0.38, wide = rV( p.xz * 0.021 + p.y * 0.017 ) * 0.6 + rV( vec2( p.x - p.z, p.y * 1.7 ) * 0.053 + 7.0 ) * 0.4;
  vec3 c = mix( vec3( 0.345, 0.315, 0.275 ), vec3( 0.520, 0.440, 0.335 ), smoothstep( 0.30, 0.75, band ) ); c = mix( c, vec3( 0.500, 0.330, 0.195 ), 0.60 * smoothstep( 0.60, 0.86, band * 0.45 + wide * 0.62 ) ); return mix( c, vec3( 0.360, 0.355, 0.350 ), 0.55 * smoothstep( 0.45, 0.16, wide ) );
}`;
// The ground of the place (js/world/ground-look.js): its steep earth is sand washed out of this rock, not the red clay of a creek bank, and
// grass and gravel hold on slopes of talus; bare earth only where it is steeper than that. A second hook on the ground's own material.
export const placeGround = (m) =>
  addShaderHook(
    m,
    'place-ground-v2',
    (sh) => {
      for (const [a, b] of [
        ['vec3( 1.20, 1.24, 1.34 )', 'vec3( 1.02, 1.00, 0.90 )'],
        ['smoothstep( 0.09, 0.26, gBrim.g', 'smoothstep( 0.21, 0.40, gBrim.g'],
      ]) {
        if (!sh.fragmentShader.includes(a)) console.warn('place: the ground has changed: ' + a);
        sh.fragmentShader = sh.fragmentShader.replace(a, b);
      }
    },
    { order: 5 },
  );
export function rockMaterial() {
  const m = newMat('cliff', { defines: { NS_MATTE: '' } });
  return addShaderHook(m, 'ns-cliff-v1', (sh) => {
    uniforms(sh, { uRockA: ROCK.a, uRockN: ROCK.n, uFloorA: FLOOR.a });
    injectAfter(sh, 'vertex', 'common', 'attribute vec4 aRock; varying vec4 vRock; varying vec3 vAt, vOut;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'vRock = aRock; vAt = position; vOut = normal;');
    injectAfter(
      sh,
      'fragment',
      'lights_pars_begin',
      `precision highp sampler2DArray; uniform sampler2DArray uRockA, uRockN, uFloorA; varying vec4 vRock; varying vec3 vAt, vOut; ${ROCK_GLSL}
      vec3 rN; float rAo, rWet;
      // one picture laid on from the side a face looks to (the joints' own two directions, and from above): colour with height, and relief in the world's axes
      const mat2 RT = mat2( 0.9511, -0.3090, 0.3090, 0.9511 );
      void rLay( float layer, float s, vec3 p, vec3 dx, vec3 dy, vec3 n, vec3 w, out vec4 c, out vec3 t ) {
        c = vec4( 0.0 ); t = vec3( 0.0 );
        if ( w.x > 0.02 ) { vec3 q = vec3( p.zy * s, layer ); vec2 a = dx.zy * s, b = dy.zy * s; c += w.x * textureGrad( uRockA, q, a, b ); vec2 r = textureGrad( uRockN, q, a, b ).xy * 2.0 - 1.0; t += w.x * vec3( 0.0, - r.y, r.x ); }
        if ( w.z > 0.02 ) { vec3 q = vec3( p.xy * s + 0.37, layer ); vec2 a = dx.xy * s, b = dy.xy * s; c += w.z * textureGrad( uRockA, q, a, b ); vec2 r = textureGrad( uRockN, q, a, b ).xy * 2.0 - 1.0; t += w.z * vec3( r.x, - r.y, 0.0 ); }
        if ( w.y > 0.02 ) { vec3 q = vec3( p.xz * s + 0.71, layer ); vec2 a = dx.xz * s, b = dy.xz * s; c += w.y * textureGrad( uRockA, q, a, b ); vec2 r = textureGrad( uRockN, q, a, b ).xy * 2.0 - 1.0; t += w.y * vec3( r.x, 0.0, - r.y ); }
      }`,
    );
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `
      vec3 gx = dFdx( vAt ), gy = dFdy( vAt ), flat_ = normalize( cross( gx, gy ) ), soft = normalize( vOut ); if ( dot( flat_, cameraPosition - vAt ) < 0.0 ) flat_ = - flat_;
      float far = distance( cameraPosition, vAt ), bend = 1.0 - dot( flat_, soft ); vec3 n = normalize( mix( soft, flat_, 0.78 * smoothstep( 0.012, 0.10, bend ) ) );
      float open = vRock.x * vRock.x, rim = smoothstep( 0.03, 0.20, bend ) * smoothstep( 0.42, 0.75, open );
      // in the axes of the joints
      vec3 p = vec3( RT * vAt.xz, vAt.y ).xzy, dx = vec3( RT * gx.xz, gx.y ).xzy, dy = vec3( RT * gy.xz, gy.y ).xzy, m = vec3( RT * n.xz, n.y ).xzy, w = abs( m ); w *= w; w *= w; w /= w.x + w.y + w.z;
      vec4 c0, c1 = vec4( 0.5 ), c2; vec3 t0, t1 = vec3( 0.0 ), t2; rLay( 0.0, 0.205, p, dx, dy, m, w, c0, t0 ); rLay( 0.0, 0.0373, p + 11.0, dx, dy, m, w, c2, t2 ); float near = 1.0 - smoothstep( 14.0, 40.0, far ); if ( near > 0.0 ) rLay( 1.0, 0.83, p, dx, dy, m, w, c1, t1 );
      float b = vAt.y + 0.045 * vAt.x - 0.03 * vAt.z, up = n.y, side = rV( vec2( ( vAt.x + vAt.z ) * 0.31, vAt.y * 0.05 ) );
      vec3 col = rockHue( vAt, b ); float tone = mix( 1.0, c0.g * 1.9, 0.85 ) * mix( 1.0, c2.g * 1.9, 0.55 ) * mix( 1.0, c1.g * 1.9, 0.8 * near ); col *= tone;
      // old faces go grey in the weather, faces under a roof keep the warm colour of the stone; a fresh scar is pale
      col = mix( col, vec3( dot( col, vec3( 0.33 ) ) ) * vec3( 0.98, 0.99, 1.0 ), 0.48 * smoothstep( 0.35, 0.9, open + 0.3 * ( side - 0.5 ) ) ); col *= mix( vec3( 1.18, 1.0, 0.78 ), vec3( 1.0 ), smoothstep( 0.15, 0.55, open ) );
      // water comes down the walls in lines: dark ones (algae), a few white ones (lime)
      float u = w.x > w.z ? p.z : p.x + 50.0, wall = 1.0 - smoothstep( 0.35, 0.75, abs( up ) ), run = rV( vec2( u * 0.62, vAt.y * 0.028 + 5.0 ) ) * 0.60 + rV( vec2( u * 2.3, vAt.y * 0.06 ) ) * 0.40, reach = rV( vec2( u * 0.08 + 40.0, vAt.y * 0.035 ) );
      float dark = wall * smoothstep( 0.47, 0.66, run + 0.30 * ( reach - 0.5 ) ) * smoothstep( 0.28, 0.60, reach ); col *= mix( vec3( 1.0 ), vec3( 0.40, 0.42, 0.45 ), dark ); col = mix( col, vec3( 0.55, 0.53, 0.49 ) * tone, 0.5 * wall * smoothstep( 0.72, 0.84, rV( vec2( u * 1.7 + 90.0, vAt.y * 0.035 ) ) ) * smoothstep( 0.6, 0.35, reach ) );
      // lichen: grey-green and rust-yellow spots where rain and light reach
      float spots = rV( vAt.xy * 2.1 + vAt.z * 1.3 ) * 0.55 + rV( ( vAt.zy + vAt.x ) * 6.3 ) * 0.45; col = mix( col, vec3( 0.31, 0.32, 0.25 ) * mix( 1.0, tone, 0.7 ), 0.42 * smoothstep( 0.52, 0.82, spots + 0.45 * ( c0.a - 0.5 ) + 0.3 * ( c1.a - 0.5 ) ) * smoothstep( 0.2, 0.8, open ) * smoothstep( -0.1, 0.5, up + 0.25 ) ); col = mix( col, vec3( 0.44, 0.31, 0.10 ) * tone, 0.5 * near * smoothstep( 0.66, 0.80, rV( p.xy * 13.0 + p.z * 11.0 ) * 0.55 + rV( p.zy * 3.1 + p.x * 2.3 ) * 0.45 + 0.5 * ( c1.a - 0.5 ) ) * smoothstep( 0.4, 0.9, open ) );
      col *= 1.0 + 0.40 * rim;                                                        // worn edges are light
      // the foot stands in the earth: splashed, mossy
      float foot = smoothstep( 0.02, 0.34, vRock.z + 0.10 * ( c0.a - 0.5 ) + 0.06 * ( spots - 0.5 ) ) * ( 1.0 - smoothstep( 0.36, 0.60, vRock.z ) ); col = mix( col, mix( vec3( 0.105, 0.085, 0.052 ), vec3( 0.075, 0.095, 0.032 ), smoothstep( 0.35, 0.65, spots ) ) * ( 0.5 + c0.g ), 0.72 * foot );
      // grass and moss in the soil of the ledges
      float green = smoothstep( 0.42, 0.62, vRock.z * ( 0.6 + 0.4 * smoothstep( 0.5, 0.85, up ) ) + 0.35 * ( c0.a - 0.5 ) + 0.25 * ( spots - 0.5 ) ) * smoothstep( 0.35, 0.65, up ); if ( green > 0.0 ) { vec3 g = textureGrad( uFloorA, vec3( vAt.xz * 0.52, 5.0 ), gx.xz * 0.52, gy.xz * 0.52 ).rgb * vec3( 0.80, 0.92, 0.66 ), s = textureGrad( uFloorA, vec3( vAt.xz * 0.45, 2.0 ), gx.xz * 0.45, gy.xz * 0.45 ).rgb; col = mix( col, mix( s, g, smoothstep( 0.35, 0.65, rV( vAt.xz * 0.7 ) ) ), green ); }
      rWet = vRock.w; col *= 1.0 - 0.6 * rWet;
      diffuseColor.rgb = col * 1.12;
      rAo = mix( 0.55, 1.0, smoothstep( 0.18, 0.60, c0.a ) ) * mix( 1.0, mix( 0.6, 1.0, smoothstep( 0.25, 0.6, c1.a ) ), near ) * ( 0.20 + 0.80 * vRock.x * vRock.x );
      vec3 t = t0 * 1.15 + t2 * 0.45 + t1 * 0.75 * near; t = vec3( t.xz * RT, t.y ).xzy; rN = normalize( n + ( t - n * dot( t, n ) ) * ( 1.0 - 0.7 * green ) );`,
    );
    injectAfter(sh, 'fragment', 'roughnessmap_fragment', 'roughnessFactor = mix( 0.97, 0.30, rWet );');
    injectAfter(sh, 'fragment', 'normal_fragment_maps', 'normal = normalize( ( viewMatrix * vec4( rN, 0.0 ) ).xyz );');
    injectAfter(
      sh,
      'fragment',
      'lights_physical_fragment',
      'material.specularColor *= mix( 0.5, 1.0, rWet ); material.specularF90 = mix( 0.12, 1.0, rWet );',
    );
    // the rock knows its own sun; where the shadow map reaches, that one draws the edge
    const look = 'nsLook( cameraPosition - vViewPosition * mat3( viewMatrix ) );',
      chunk = THREE.ShaderChunk.lights_fragment_begin;
    if (!chunk.includes(look)) throw new Error('rock: the lights have changed (js/render/air.js)');
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', () =>
      chunk.replace(
        look,
        `${look}\n nsShadeHere = mix( smoothstep( 0.0, 0.5, vRock.y ), vRock.y, smoothstep( 40.0, 90.0, far ) ); nsOpen = 1.0;`,
      ),
    );
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_end',
      'reflectedLight.indirectDiffuse *= rAo; reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3( 0.40, 0.33, 0.24 ) * ( 0.5 * ( 1.0 - vRock.x ) + 0.30 * vRock.x * ( 1.0 - max( rN.y, 0.0 ) ) * ( 1.0 - 0.6 * smoothstep( 60.0, 220.0, distance( cameraPosition, vAt ) ) ) ) * rAo;',
    ); // light from the sunlit walls across, and from the sunny ledge a small shaded face stands on
  });
}
