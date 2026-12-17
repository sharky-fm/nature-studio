// Grass that stands on the rock of a place this repository made itself: real blades on the ledges and the heads of the towers, where
// js/world/place/rock.js paints soil. js/world/forest-floor.js does the same for the ground; it knows one height for a spot, and a
// ledge has the valley under it. A spot's grass is always the same (worked out from the skin's points), so nothing moves about.
//   const T = createTufts(skin, tier);   group.add(T.mesh);   T.update(camera position);   T.setTier(tier)
import * as THREE from 'three';
import { newHit } from '../../move/skin.js';
import { patchShader, addShaderHook, injectAfter } from '../../render/hooks.js';
import { defineMaterial, newMat } from '../../render/materials.js';
import { FLOOR, WIND_GLSL, uniforms } from '../../render/look-materials.js';
import { setShadows } from '../../render/shadows.js';

const REACH = 17,
  ROOM = { low: 700, med: 2200, high: 5200 },
  EACH = { low: 2, med: 4, high: 6 },
  H = newHit(),
  { floor, hypot, cos, sin, min } = Math;
const hash = (a, b, c) => {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// one tuft, 1 high: blades that arch out of a spot; uv = (which shade, how far up)
function tuft(n) {
  const p = [],
    nor = [],
    uv = [],
    ix = [];
  for (let k = 0; k < n; k++) {
    const r = (i) => hash(k, 5, i),
      a = r(1) * 6.283,
      d = Math.sqrt(r(2)) * 1.5,
      h = 0.45 + 0.55 * r(3),
      f = r(4) * 6.283,
      out = 0.15 + 0.5 * r(5),
      x = cos(a) * d,
      z = sin(a) * d,
      sx = cos(f) * 0.05,
      sz = sin(f) * 0.05,
      ox = -sin(f),
      oz = cos(f),
      b = p.length / 3;
    for (const [t, w] of [
      [0, 1],
      [0.5, 0.8],
      [1, 0],
    ])
      for (const e of w ? [-1, 1] : [0]) {
        p.push(x + ox * out * t * t + sx * e * w, h * (t - 0.14 * t * t) - 0.03, z + oz * out * t * t + sz * e * w);
        nor.push(ox * 0.35, 1, oz * 0.35);
        uv.push(r(6), t * h);
      }
    ix.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  return g;
}

// the colour of rock.js's own soil and moss at the same spot, so that a blade grows out of what is painted under it
export function grassMaterial() {
  const m = newMat('rockGrass');
  return addShaderHook(m, 'ns-rock-grass-v1', (sh) => {
    uniforms(sh, { uFloorA: FLOOR.a });
    injectAfter(
      sh,
      'vertex',
      'common',
      `${WIND_GLSL} precision highp sampler2DArray; attribute vec4 aTuft; uniform sampler2DArray uFloorA; varying vec3 vGrass; varying vec2 vBlade, vLit;`,
    );
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      `{ vec3 at = instanceMatrix[ 3 ].xyz; float d = distance( at, cameraPosition ), s = 1.0 - smoothstep( 0.55, 1.0, d / ${REACH.toFixed(1)} + 0.45 * ( aTuft.z - 0.5 ) );
      transformed *= s; transformed.xz += nsWindAt( at, 0.05 ).xz / length( instanceMatrix[ 0 ].xyz ) * uv.y * uv.y * s; vBlade = uv; vLit = aTuft.xy;
      vGrass = textureLod( uFloorA, vec3( at.xz * 0.52, 5.0 ), 4.5 ).rgb * mix( vec3( 0.80, 0.92, 0.66 ), vec3( 0.98, 0.96, 0.66 ), aTuft.w ); }`,
    );
    injectAfter(sh, 'fragment', 'common', 'varying vec3 vGrass; varying vec2 vBlade, vLit;');
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      'diffuseColor.rgb = vGrass * mix( vec3( 0.62, 0.66, 0.60 ), vec3( 1.50, 1.40, 1.12 ), smoothstep( 0.0, 0.8, vBlade.y ) ) * ( 0.78 + 0.44 * vBlade.x ); diffuseColor.rgb = mix( diffuseColor.rgb, dot( diffuseColor.rgb, vec3( 0.333 ) ) * vec3( 1.50, 1.18, 0.58 ), 0.65 * smoothstep( 0.70, 0.95, vBlade.x ) );',
    );
    injectAfter(sh, 'fragment', 'normal_fragment_begin', 'normal = normalize( vNormal ); nonPerturbedNormal = normal;');
    injectAfter(
      sh,
      'fragment',
      'lights_physical_fragment',
      'material.specularColor *= 0.5; material.specularColorBlended = material.specularColor; material.specularF90 = 0.2;',
    );
    const look = 'nsLook( cameraPosition - vViewPosition * mat3( viewMatrix ) );',
      chunk = THREE.ShaderChunk.lights_fragment_begin; // the rock's own sun, as in rock.js
    sh.fragmentShader = patchShader(sh.fragmentShader, [
      '#include <lights_fragment_begin>',
      patchShader(chunk, [look, `${look}\n nsShadeHere = smoothstep( 0.0, 0.5, vLit.y ); nsOpen = 1.0;`]),
    ]);
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_end',
      'reflectedLight.indirectDiffuse *= ( 0.30 + 0.70 * vLit.x ) * mix( 0.62, 1.0, smoothstep( 0.0, 0.6, vBlade.y ) );',
    );
  });
}

let defined = false;
export function createTufts(skin, tier) {
  if (!defined) {
    defined = true;
    defineMaterial('rockGrass', {
      type: 'standard',
      roughness: 0.85,
      metalness: 0,
      side: THREE.DoubleSide,
      shadow: 'receive',
    });
  }
  const L = skin.L,
    S = skin.h * 16,
    geo = tuft(11),
    mesh = new THREE.InstancedMesh(geo, grassMaterial(), ROOM.high),
    more = new THREE.InstancedBufferAttribute(new Float32Array(ROOM.high * 4), 4),
    made = new Map(),
    want = [];
  geo.setAttribute('aTuft', more);
  more.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.name = 'rock grass';
  setShadows(mesh, 'receive');
  // the tufts of one block of the skin: x y z size turn open sun own dry
  function grow(b) {
    const out = [],
      X = L.pos[b * 3] * 16,
      Y = L.pos[b * 3 + 1] * 16,
      Z = L.pos[b * 3 + 2] * 16;
    let v = skin.base[b];
    for (let r = 0; r < 256; r++)
      for (let m = L.mask[b * 256 + r]; m; m &= m - 1, v++) {
        const w = L.a[2][v],
          full = w >> 4;
        if ((w & 15) !== 1 || full < 9 || skin.nor[v * 3 + 1] < 88) continue;
        const cx = X + 31 - Math.clz32(m & -m),
          cy = Y + (r & 15),
          cz = Z + (r >> 4),
          x = skin.x0 + cx * skin.h + skin.PX[v] * skin.q,
          y = skin.y0 + cy * skin.h + skin.PY[v] * skin.q,
          z = skin.z0 + cz * skin.h + skin.PZ[v] * skin.q;
        for (let k = 0; k < 6; k++) {
          const q = (i) => hash(v, k, i),
            px = x + (q(1) - 0.5) * 0.8,
            pz = z + (q(2) - 0.5) * 0.8;
          if (q(3) > full / 15 || !skin.floor(px, pz, y + 0.35, y - 0.35, H) || H.up < 0.8 || H.kind !== 'grass')
            continue;
          out.push(
            px,
            H.y,
            pz,
            0.09 + 0.14 * q(4) ** 1.5,
            q(5) * 6.283,
            L.a[0][v] / 255,
            L.a[1][v] / 255,
            (k + q(6)) / 6,
            q(7),
          );
        }
      }
    return Float32Array.from(out);
  }
  let at = new THREE.Vector3(1e9, 0, 0),
    kind = tier;
  const put = () => {
    const M = mesh.instanceMatrix.array,
      A = more.array,
      room = ROOM[kind],
      each = EACH[kind] / 6;
    let n = 0;
    for (const b of want) {
      const T = made.get(b);
      if (T)
        for (let i = 0; i < T.length && n < room; i += 9) {
          const own = T[i + 7];
          if (
            own > each ||
            (hypot(T[i] - at.x, T[i + 1] - at.y, T[i + 2] - at.z) - 2.2) / REACH + 0.45 * (own - 0.5) > 1
          )
            continue; // the shader would hide it
          const s = T[i + 3],
            c = cos(T[i + 4]) * s,
            d = sin(T[i + 4]) * s,
            o = n * 16;
          M[o] = c;
          M[o + 1] = 0;
          M[o + 2] = -d;
          M[o + 3] = 0;
          M[o + 4] = 0;
          M[o + 5] = s;
          M[o + 6] = 0;
          M[o + 7] = 0;
          M[o + 8] = d;
          M[o + 9] = 0;
          M[o + 10] = c;
          M[o + 11] = 0;
          M[o + 12] = T[i];
          M[o + 13] = T[i + 1];
          M[o + 14] = T[i + 2];
          M[o + 15] = 1;
          A[n * 4] = T[i + 5];
          A[n * 4 + 1] = T[i + 6];
          A[n * 4 + 2] = T[i + 7];
          A[n * 4 + 3] = T[i + 8];
          n++;
        }
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = more.needsUpdate = true;
    mesh.instanceMatrix.clearUpdateRanges();
    more.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, n * 16);
    more.addUpdateRange(0, n * 4);
  };
  return {
    mesh,
    setTier(t) {
      kind = ROOM[t] ? t : 'high';
      at.x = 1e9;
    },
    // before a picture; `all`: whatever it takes (a still picture), else 2 ms of new blocks a frame, the nearest first
    update(c, all = false) {
      let turn = false;
      if (at.distanceToSquared(c) > 2.2 * 2.2) {
        at.copy(c);
        want.length = 0;
        turn = true;
        const R = REACH + 2,
          lo = [c.x - R - skin.x0, c.y - R - skin.y0, c.z - R - skin.z0].map((v) => Math.max(0, floor(v / S))),
          hi = [c.x + R - skin.x0, c.y + R - skin.y0, c.z + R - skin.z0].map((v, a) =>
            min([skin.nx, skin.ny, skin.nz][a] - 1, floor(v / S)),
          );
        for (let k = lo[2]; k <= hi[2]; k++)
          for (let j = lo[1]; j <= hi[1]; j++)
            for (let i = lo[0]; i <= hi[0]; i++) {
              const b = skin.block[i + skin.nx * (j + skin.ny * k)];
              if (b >= 0) want.push(b);
            }
        const off = (b) =>
          hypot(
            (L.pos[b * 3] + 0.5) * S + skin.x0 - c.x,
            (L.pos[b * 3 + 1] + 0.5) * S + skin.y0 - c.y,
            (L.pos[b * 3 + 2] + 0.5) * S + skin.z0 - c.z,
          );
        want.sort((p, q) => off(p) - off(q));
        if (made.size > 400) for (const b of made.keys()) if (!want.includes(b)) made.delete(b);
      }
      const until = performance.now() + 2;
      for (const b of want)
        if (!made.has(b)) {
          made.set(b, grow(b));
          turn = true;
          if (!all && performance.now() > until) break;
        }
      if (turn) put();
    },
    dispose() {
      geo.dispose();
      mesh.material.dispose();
      mesh.dispose();
    },
  };
}
