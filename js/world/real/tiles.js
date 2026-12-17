// The ground of a real place, drawn: a tree of square tiles (tools/places/real/README.md), each tile 128 x 128 cells of its level's
// step (0.5 m in the sharpest, 64 m in the coarsest), the aerial photo on it. Near the camera a tile gives way to its four children,
// as far as there are any; a tile whose children have not come yet stands in for them. Skirts under every edge hide the steps
// between two levels side by side.
//
//   const t = new RealTerrain({ url, index, ground, tier })    url: the place's folder; ground: js/world/real/heights.js RealGround
//   t.group                       add it to the scene
//   t.update(camera)              once a frame: which tiles, what to fetch
//   t.ready(x, z)                 → a promise: the sharpest ground over that spot is held (for a warp)
//   t.setTier(tier)               'low' | 'med' | 'high': how fine the meshes, how far before a tile splits
//   t.dispose()
//
// The look: the photo, and on faces too steep for a photo seen from above, limestone (the rock pictures of assets/rock/) in the
// photo's own colour there, in beds. js/render/look.js does the light, the air and the shade of the mountains as for any ground.
import * as THREE from 'three';
import { patchShader, addShaderHook, injectAfter } from '../../render/hooks.js';
import { newMat } from '../../render/materials.js';
import { FLOOR, uniforms } from '../../render/look-materials.js';
import { ROCK, ROCK_GLSL } from '../place/rock.js';
import { Q } from '../../ui/flags.js';
import { decodeHeights } from './heights.js';

const TIER = {
  low: { cells: 32, near: 64, split: 1.3, keep: 160, fetch: 4 },
  med: { cells: 64, near: 128, split: 1.6, keep: 260, fetch: 6 },
  high: { cells: 64, near: 128, split: 2.0, keep: 420, fetch: 8 },
};
const key = (L, i, j) => (L * 4096 + i) * 4096 + j + 2048 * 4097;

const GLSL = `${ROCK_GLSL}
precision highp sampler2DArray; uniform sampler2DArray uRockA, uRockN, uFloorA; uniform vec4 uPhotoRect; varying vec3 vReal, vRealN; varying float vWall; float rRock;
// the photo as the eye sees the valley: an aerial photo is brighter and more coloured than the ground looks from on it (taken
// through less air, its greens pushed); a little less colour and light, the shadows kept (tools/places/real/README.md, Looks)
uniform vec2 uPhotoTone;
vec3 rTone( vec3 c ) { return max( mix( vec3( dot( c, vec3( 0.3, 0.59, 0.11 ) ) ), c, uPhotoTone.x ), 0.0 ) * uPhotoTone.y; }
vec4 rSide( sampler2DArray T, vec3 p, vec3 w, float s ) { return texture( T, vec3( p.zy * s, 0.0 ) ) * w.x + texture( T, vec3( p.xy * s + 0.4, 0.0 ) ) * w.z + texture( T, vec3( p.xz * s + 0.7, 0.0 ) ) * w.y; }`;
const COLOUR = `
  vec2 rUv = vec2( ( vReal.x - uPhotoRect.x ) * uPhotoRect.z, 1.0 - ( vReal.z - uPhotoRect.y ) * uPhotoRect.w );
  vec3 rN = normalize( vRealN ), rW = rN * rN; rW /= rW.x + rW.y + rW.z;
  vec3 rPh = rTone( texture( map, rUv ).rgb ), rAvg = texture( map, rUv, 3.5 ).rgb;
  float rDist = distance( cameraPosition, vReal ), rSteep = 1.0 - rN.y;
  // limestone where the photo seen from above is drawn out down a wall: its colour from the photo round about, its grain from the rock pictures, in beds
  rRock = smoothstep( 0.40, 0.62, min( rSteep, vWall + 0.08 ) + 0.10 * ( rV( vReal.xz * 0.05 + vReal.y * 0.02 ) - 0.5 ) ) * mix( 1.0, 0.45, smoothstep( 900.0, 4500.0, length( cameraPosition - vReal ) ) );   // from far the photo tells the wall well enough
  vec3 rCol = rPh;
  if ( rRock > 0.0 ) {
    float t1 = rSide( uRockA, vReal, rW, 0.045 ).g, t2 = rSide( uRockA, vReal + 31.0, rW, 0.011 ).g;
    float bed = vReal.y / ( 4.0 + 7.0 * rV( vec2( vReal.y * 0.004, 1.0 ) ) ) + 1.6 * rV( vReal.xz * 0.009 ), bf = fract( bed ), band = rH( vec2( floor( bed ), 3.0 ) ) * smoothstep( 0.2, 0.8, rV( vReal.xz * 0.02 + 5.0 ) );
    float u = rN.x * rN.x > rN.z * rN.z ? vReal.z : vReal.x, streak = rV( vec2( u * 0.09, vReal.y * 0.004 ) ) * 0.6 + rV( vec2( u * 0.37, vReal.y * 0.011 ) ) * 0.4;
    float grey = dot( rAvg, vec3( 0.3, 0.59, 0.11 ) );
    vec3 lime = mix( vec3( grey ), rAvg, 0.45 ) * 1.18 + 0.025;
    lime *= ( 0.42 + 1.25 * mix( t2, t1 * t2 * 2.0, 1.0 - smoothstep( 300.0, 1500.0, rDist ) ) ) * ( 0.9 + 0.18 * band ) * ( 1.0 - 0.2 * smoothstep( 0.9, 1.0, bf ) );
    lime *= mix( 1.0, 0.62, smoothstep( 0.55, 0.78, streak ) );   // the dark streaks water leaves down a limestone wall
    rCol = mix( rPh, lime, rRock );
  }
  // close by the photo's own small things (cars, shadows, the edges of roofs it saw from the side) would lie on the ground as smears:
  // there its colour is taken blurred, the shadows it saw (the app throws its own) lit up to the ground round about, and the grain
  // is the app's own grass, or gravel and tar, by how green the photo is
  float rClose = ( 1.0 - smoothstep( 18.0, 70.0, rDist ) ) * ( 1.0 - rRock );
  if ( rClose > 0.0 ) {
    vec3 soft = rTone( texture( map, rUv, 2.6 ).rgb ), wide = rTone( texture( map, rUv, 5.0 ).rgb );
    float lS = dot( soft, vec3( 0.3, 0.59, 0.11 ) ), lW = dot( wide, vec3( 0.3, 0.59, 0.11 ) ), dim = smoothstep( 0.8, 0.45, lS / max( lW, 1e-3 ) );
    soft = mix( soft, mix( soft * clamp( lW / max( lS, 1e-3 ), 1.0, 2.6 ), wide, 0.5 ), dim * 0.75 );
    float green = smoothstep( -0.005, 0.03, soft.g - max( soft.r, soft.b ) );
    vec3 gr = texture( uFloorA, vec3( vReal.xz * 0.55, 5.0 ) ).rgb, pa = texture( uFloorA, vec3( vReal.xz * 0.36, 3.0 ) ).rgb;
    vec3 gm = textureLod( uFloorA, vec3( 0.5, 0.5, 5.0 ), 12.0 ).rgb, pm = textureLod( uFloorA, vec3( 0.5, 0.5, 3.0 ), 12.0 ).rgb;
    vec3 det = mix( pa / max( pm, 0.02 ), gr / max( gm, 0.02 ), green );
    rCol = mix( rCol, soft * mix( vec3( 1.0 ), det, 0.75 ), rClose );
  }
  // close by: a little grain, so that a picture of a meadow is not a smooth wash under one's feet
  float rNear = 1.0 - smoothstep( 8.0, 70.0, rDist );
  if ( rNear > 0.0 ) rCol *= 1.0 + rNear * 0.22 * ( rV( vReal.xz * 3.1 ) * 0.6 + rV( vReal.xz * 11.0 ) * 0.4 - 0.5 );
  diffuseColor.rgb *= rCol * 1.12;`;

// how much colour and light of the photo is kept (x: saturation, y: gain); ?phototone=s,g to try others
export const PHOTO_TONE = { value: new THREE.Vector2(0.9, 0.8) };
if (Q.get('phototone')) PHOTO_TONE.value.fromArray(Q.get('phototone').split(',').map(Number));
let blank = null;
function material(rect) {
  blank ??= new THREE.DataTexture(new Uint8Array([90, 110, 70, 255]), 1, 1);
  blank.needsUpdate = true;
  const m = newMat('terrainPhoto', { map: blank });
  m.userData.rect = { value: rect };
  return addShaderHook(m, 'real-ground-v5', function (sh) {
    uniforms(sh, {
      uRockA: ROCK.a,
      uRockN: ROCK.n,
      uFloorA: FLOOR.a,
      uPhotoRect: this.userData.rect,
      uPhotoTone: PHOTO_TONE,
    });
    injectAfter(sh, 'vertex', 'common', 'attribute float aWall; varying vec3 vReal, vRealN; varying float vWall;');
    injectAfter(
      sh,
      'vertex',
      'worldpos_vertex',
      'vReal = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vRealN = normalize( mat3( modelMatrix ) * objectNormal ); vWall = aWall;',
    );
    injectAfter(sh, 'fragment', 'lights_pars_begin', GLSL);
    sh.fragmentShader = patchShader(sh.fragmentShader, ['#include <map_fragment>', COLOUR]);
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      `if ( rRock > 0.0 ) { vec3 r = rSide( uRockN, vReal, rW, 0.045 ).xyz * 1.2 + rSide( uRockN, vReal + 17.0, rW, 0.011 ).xyz * 0.8 - 1.0; vec3 t = vec3( r.x * rW.z, - r.y * ( rW.x + rW.z ), r.x * rW.x ); normal = normalize( ( viewMatrix * vec4( normalize( rN + t * 1.6 * rRock ), 0.0 ) ).xyz ); }`,
    );
  });
}

// the index of one grid of `k` cells a side with its skirt, shared by every tile of that fineness
const grids = new Map();
function gridIndex(k) {
  if (grids.has(k)) return grids.get(k);
  const w = k + 1,
    idx = [];
  for (let r = 0; r < k; r++)
    for (let c = 0; c < k; c++) {
      const a = r * w + c,
        b = a + 1,
        d = a + w,
        e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  // the skirt: each edge's points once more, hanging down; both faces, it is seen from either side
  const s0 = w * w,
    edges = [
      Array.from({ length: w }, (_, c) => c),
      Array.from({ length: w }, (_, r) => r * w + k),
      Array.from({ length: w }, (_, c) => k * w + k - c),
      Array.from({ length: w }, (_, r) => (k - r) * w),
    ];
  edges.forEach((e, n) => {
    for (let t = 0; t < k; t++) {
      const a = e[t],
        b = e[t + 1],
        A = s0 + n * w + t,
        B = A + 1;
      idx.push(a, A, b, b, A, B, a, b, A, b, B, A);
    }
  });
  const I = new THREE.BufferAttribute(new Uint32Array(idx), 1);
  grids.set(k, { I, edges });
  return grids.get(k);
}

export class RealTerrain {
  constructor({ url, index, ground, tier = 'high' }) {
    this.url = url;
    this.I = index;
    this.ground = ground;
    this.group = new THREE.Group();
    this.group.name = 'real ground';
    this.nodes = new Map(); // key → { L, i, j, h, state, mesh, used, lo, hi }
    this.photos = new Map(); // key → { tex, state, used }
    this.queue = [];
    this.busy = 0;
    this.frame = 0;
    this.waits = [];
    this.top = index.levels.length - 1;
    this.roots = Object.keys(index.levels[this.top].h).map((t) => t.split('_').map(Number));
    this.setTier(tier);
  }
  setTier(tier) {
    this.T = TIER[tier] || TIER.high;
    for (const n of this.nodes.values()) this.unmesh(n);
  }
  node(L, i, j) {
    const k = key(L, i, j);
    let n = this.nodes.get(k);
    if (!n) {
      if (!this.ground.has(L, i, j)) return null;
      const S = this.I.levels[L].size;
      n = {
        L,
        i,
        j,
        k,
        h: null,
        state: 0,
        mesh: null,
        used: 0,
        x0: this.I.x0 + i * S,
        z0: this.I.z0 + j * S,
        S,
        lo: 0,
        hi: 0,
      };
      this.nodes.set(k, n);
    }
    return n;
  }
  // ---------------------------------------------------------------- fetching
  want(n, pri) {
    if (n.state) return;
    n.state = 1;
    this.queue.push({ n, pri });
  }
  pump() {
    this.queue.sort((a, b) => a.pri - b.pri);
    while (this.busy < this.T.fetch && this.queue.length) {
      const { n } = this.queue.shift();
      this.busy++;
      const [base, q] = this.I.levels[n.L].h[`${n.i}_${n.j}`];
      fetch(`${this.url}real/h${n.L}/${n.i}_${n.j}.png`)
        .then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => decodeHeights(new Uint8Array(b), base, q))
        .then((h) => {
          n.h = h;
          n.state = 2;
          let lo = 1e9,
            hi = -1e9;
          for (const v of h) {
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          n.lo = lo;
          n.hi = hi;
          this.ground.put(n.L, n.i, n.j, h);
          this.settle();
        })
        .catch((e) => {
          console.warn(`real ground h${n.L}/${n.i}_${n.j}: ${e.message}`);
          n.state = 3;
        })
        .finally(() => {
          this.busy--;
          this.pump();
        });
    }
  }
  // the photo for a tile: its own once it has come, till then the nearest one above it that has
  photoFor(n) {
    for (let L = n.L, i = n.i, j = n.j; L <= this.top; L++, i >>= 1, j >>= 1) {
      if (!this.ground.photo(L, i, j)) continue;
      const k = key(L, i, j);
      let p = this.photos.get(k);
      if (!p) {
        p = { L, i, j, tex: null, state: 1, used: this.frame };
        this.photos.set(k, p);
        new THREE.TextureLoader().load(
          `${this.url}real/p${L}/${i}_${j}.webp`,
          (t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = 4;
            t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
            p.tex = t;
            p.state = 2;
          },
          undefined,
          () => (p.state = 3),
        );
      }
      p.used = this.frame;
      if (p.tex) return p;
    }
    return null;
  }
  // ---------------------------------------------------------------- meshes
  mesh(n) {
    if (n.mesh) return n.mesh;
    const k = Math.min(n.L <= 1 ? this.T.near : this.T.cells, this.I.n), // the sharpest tiles whole: feet stand on their very triangles
      f = this.I.n / k,
      w = k + 1,
      W = this.I.n + 1,
      step = this.I.levels[n.L].step,
      s = step * f,
      B = this.I.box,
      { I, edges } = gridIndex(k),
      pos = new Float32Array((w * w + 4 * w) * 3),
      nor = new Float32Array((w * w + 4 * w) * 3),
      wall = new Float32Array(w * w + 4 * w), // how steep over some 6 m: a wall, not the bank of a road
      R6 = Math.max(f, Math.min(16, Math.round(6 / step))),
      h = n.h,
      at = (r, c) => h[Math.min(W - 1, Math.max(0, r)) * W + Math.min(W - 1, Math.max(0, c))];
    for (let r = 0, v = 0; r < w; r++)
      for (let c = 0; c < w; c++, v++) {
        const R = r * f,
          C = c * f,
          x = Math.min(B.x1, Math.max(B.x0, n.x0 + c * s)) - n.x0,
          z = Math.min(B.z1, Math.max(B.z0, n.z0 + r * s)) - n.z0;
        pos[v * 3] = x;
        pos[v * 3 + 1] = at(R, C);
        pos[v * 3 + 2] = z;
        const gx = (at(R, C + f) - at(R, C - f)) / (2 * s),
          gz = (at(R + f, C) - at(R - f, C)) / (2 * s),
          l = Math.hypot(gx, 1, gz);
        nor[v * 3] = -gx / l;
        nor[v * 3 + 1] = 1 / l;
        nor[v * 3 + 2] = -gz / l;
        const wx = (at(R, C + R6) - at(R, C - R6)) / (2 * R6 * step),
          wz = (at(R + R6, C) - at(R - R6, C)) / (2 * R6 * step);
        wall[v] = 1 - 1 / Math.hypot(wx, 1, wz);
      }
    const drop = Math.max(2, s * 4);
    edges.forEach((e, m) =>
      e.forEach((a, t) => {
        const v = w * w + m * w + t;
        pos[v * 3] = pos[a * 3];
        pos[v * 3 + 1] = pos[a * 3 + 1] - drop;
        pos[v * 3 + 2] = pos[a * 3 + 2];
        nor[v * 3] = nor[a * 3];
        nor[v * 3 + 1] = nor[a * 3 + 1];
        nor[v * 3 + 2] = nor[a * 3 + 2];
        wall[v] = wall[a];
      }),
    );
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aWall', new THREE.BufferAttribute(wall, 1));
    g.setIndex(I);
    g.computeBoundingSphere();
    const rect = new THREE.Vector4(),
      mat = material(rect),
      m = new THREE.Mesh(g, mat);
    m.name = `ground ${n.L}/${n.i}_${n.j}`;
    m.position.set(n.x0, 0, n.z0);
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    m.receiveShadow = true;
    m.castShadow = false;
    m.userData.rect = rect;
    m.userData.photo = null;
    m.raycast = () => {}; // the place's own coarse ground answers rays (js/world/terrain.js)
    n.mesh = m;
    this.group.add(m);
    return m;
  }
  unmesh(n) {
    if (!n.mesh) return;
    n.mesh.removeFromParent();
    n.mesh.geometry.dispose();
    n.mesh.material.dispose();
    n.mesh = null;
  }
  dress(n) {
    const m = this.mesh(n),
      p = this.photoFor(n);
    if (p && m.userData.photo !== p) {
      m.userData.photo = p;
      m.material.map = p.tex;
      const S = this.I.levels[p.L].size;
      m.userData.rect.set(this.I.x0 + p.i * S, this.I.z0 + p.j * S, 1 / S, 1 / S);
    }
    m.visible = !!p;
    return m;
  }
  // ---------------------------------------------------------------- each frame
  update(camera) {
    this.frame++;
    const cam = camera.position,
      show = [],
      far = (n) => {
        const dx = Math.max(n.x0 - cam.x, 0, cam.x - n.x0 - n.S),
          dz = Math.max(n.z0 - cam.z, 0, cam.z - n.z0 - n.S),
          dy = n.state === 2 ? Math.max(n.lo - cam.y, 0, cam.y - n.hi) : 0;
        return Math.hypot(dx, dy, dz);
      };
    const visit = (n) => {
      n.used = this.frame;
      if (n.state !== 2) {
        this.want(n, n.L * 1e6 + far(n));
        return false;
      }
      const d = far(n);
      if (n.L > 0 && d < this.T.split * n.S) {
        const kids = [];
        for (const [a, b] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const c = this.node(n.L - 1, 2 * n.i + a, 2 * n.j + b);
          if (!c) {
            // outside the data this is nothing; inside it, this level has no sharper tiles here
            const S = n.S / 2,
              x = n.x0 + a * S,
              z = n.z0 + b * S,
              B = this.I.box;
            if (x < B.x1 && z < B.z1 && x + S > B.x0 && z + S > B.z0) {
              kids.length = 0;
              break;
            }
            continue;
          }
          kids.push(c);
        }
        if (kids.length) {
          for (const c of kids) {
            c.used = this.frame;
            if (c.state !== 2) this.want(c, c.L * 1e6 + far(c));
          }
          if (kids.every((c) => c.state === 2 || c.state === 3)) {
            const ok = kids.filter((c) => c.state === 2);
            if (ok.length === kids.length) {
              for (const c of kids) visit(c);
              return true;
            }
          }
        }
      }
      show.push(n);
      return true;
    };
    for (const [i, j] of this.roots) {
      const r = this.node(this.top, i, j);
      if (r) visit(r);
    }
    for (const c of this.group.children) c.visible = false;
    for (const n of show) this.dress(n);
    this.shown = show.length;
    this.pump();
    // what has not been used for a while goes
    if (this.frame % 60 === 0) this.tidy();
    if (this.waits.length) this.settle();
  }
  tidy() {
    const meshes = [...this.nodes.values()].filter((n) => n.mesh).sort((a, b) => a.used - b.used);
    for (let k = 0; k < meshes.length - this.T.keep; k++) if (meshes[k].used < this.frame - 2) this.unmesh(meshes[k]);
    const data = [...this.nodes.values()]
      .filter((n) => n.state === 2 && n.L < this.top - 1)
      .sort((a, b) => a.used - b.used);
    for (let k = 0; k < data.length - this.T.keep * 2; k++) {
      const n = data[k];
      if (n.used > this.frame - 120 || n.pin) continue;
      this.unmesh(n);
      this.ground.drop(n.L, n.i, n.j);
      n.h = null;
      n.state = 0;
    }
    const ph = [...this.photos.values()].filter((p) => p.tex).sort((a, b) => a.used - b.used);
    for (let k = 0; k < ph.length - this.T.keep; k++) {
      const p = ph[k];
      if (p.used > this.frame - 120 || p.L >= this.top - 1) continue;
      for (const n of this.nodes.values()) if (n.mesh?.userData.photo === p) n.mesh.userData.photo = null;
      p.tex.dispose();
      this.photos.delete(key(p.L, p.i, p.j));
    }
  }
  // ---------------------------------------------------------------- the ground under a spot, sharpest first, before anything stands there
  ready(x, z, pin = false) {
    const out = [];
    for (let L = this.top; L >= 0; L--) {
      const [i, j] = this.ground.tileOf(L, x, z),
        n = this.node(L, i, j);
      if (!n) continue;
      n.used = this.frame;
      if (pin) n.pin = true;
      this.want(n, -1e9 + L);
      out.push(n);
    }
    this.pump();
    return new Promise((res) => {
      this.waits.push({ out, res });
      this.settle();
    });
  }
  settle() {
    this.waits = this.waits.filter((w) => {
      if (w.out.every((n) => n.state >= 2)) {
        w.res();
        return false;
      }
      return true;
    });
  }
  dispose() {
    for (const n of this.nodes.values()) this.unmesh(n);
    for (const p of this.photos.values()) p.tex?.dispose();
    this.group.removeFromParent();
  }
}
