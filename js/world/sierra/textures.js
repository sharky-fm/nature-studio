// Procedural tileable water textures:
// - createSurfaceAtlas(): ported from Sierra Water by Rehan (https://patch.gg/rehan/sierra-water, MIT License).
//   RG = dual wave slopes, B = intensity field, A = Voronoi bubble-edge distance.
// - createFrothMap(): procedural multi-scale cellular webbing & fine bubble clusters for organic whitewater foam.
import * as THREE from 'three';

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const packed = (x) => Math.min(255, Math.max(0, Math.round(255 * x)));

export function createSurfaceAtlas(anisotropy = 4) {
  const n = 256,
    m = n - 1,
    size = n * n;
  const rng = makeRng(0x719cada);
  const randomTable = () => Float32Array.from({ length: size }, rng);
  const random = randomTable();

  function tile(x, y, cells, offset) {
    x *= cells;
    y *= cells;
    const i = Math.floor(x),
      j = Math.floor(y),
      wrap = cells - 1;
    const a = (i & wrap) + offset,
      b = ((i + 1) & wrap) + offset;
    const c = (j & wrap) * n,
      d = ((j + 1) & wrap) * n;
    x -= i;
    y -= j;
    x *= x * (3 - 2 * x);
    y *= y * (3 - 2 * y);
    return (random[c + a] * (1 - x) + random[c + b] * x) * (1 - y) + (random[d + a] * (1 - x) + random[d + b] * x) * y;
  }

  const foamX = randomTable(),
    foamY = randomTable();
  function edge(x, y) {
    x *= 16;
    y *= 16;
    const ix = Math.floor(x),
      iy = Math.floor(y);
    let d1 = 10,
      d2 = 10;
    for (let j = iy - 1; j <= iy + 1; j++) {
      for (let i = ix - 1; i <= ix + 1; i++) {
        const p = (i & 15) + (j & 15) * 16;
        const dx = i + foamX[p] - x,
          dy = j + foamY[p] - y;
        const d = dx * dx + dy * dy;
        d2 = Math.min(d2, Math.max(d1, d));
        d1 = Math.min(d1, d);
      }
    }
    return Math.sqrt(d2) - Math.sqrt(d1);
  }

  const data = new Uint8Array(size * 4);
  const height = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const u = (i & m) / n,
      v = (i >> 8) / n;
    const x = u + 0.066 * tile(u, v, 8, 0) + 0.012 * tile(u, v, 16, 16);
    const y = v + 0.065 * tile(u, v, 8, 32) + 0.012 * tile(u, v, 16, 48);
    const a = tile(x, y, 4, 60);
    const b = tile(x, y, 8, 64);
    const c = tile(x, y, 16, 72);
    const d = tile(x, y, 32, 88);
    const e = tile(x, y, 64, 120);
    height[i] = 0.43 * b + 0.33 * c + 0.17 * d + 0.07 * e;
    data[4 * i + 2] = packed(a * 0.41 + b * 0.29 + c * 0.19 + d * 0.18 + e * 0.13 - 0.1);
    data[4 * i + 3] = packed(edge(x, y) * 1.64);
  }
  for (let i = 0; i < size; i++) {
    const row = i & ~m;
    const dx = height[row + ((i + 1) & m)] - height[row + ((i - 1) & m)];
    const dz = height[(i + n) & (size - 1)] - height[(i - n) & (size - 1)];
    data[4 * i] = packed(0.5 - dx * 3.6);
    data[4 * i + 1] = packed(0.5 - dz * 3.6);
  }

  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  tex.name = 'sierra surface atlas';
  tex.userData.shared = true;
  return tex;
}

// Multi-scale lacy foam webbing:
// R = broad foam raft density, G = cellular lace filaments (Voronoi edges), B = fine bubble sparkle/grain.
export function createFrothMap(anisotropy = 2) {
  const n = 256,
    m = n - 1,
    size = n * n;
  const rng = makeRng(0x51e22a91);
  const noise = Float32Array.from({ length: size }, rng);

  function tile(x, y, cells, off) {
    x *= cells;
    y *= cells;
    const i = Math.floor(x),
      j = Math.floor(y),
      wrap = cells - 1;
    const a = (i & wrap) + off,
      b = ((i + 1) & wrap) + off;
    const c = (j & wrap) * n,
      d = ((j + 1) & wrap) * n;
    x -= i;
    y -= j;
    x *= x * (3 - 2 * x);
    y *= y * (3 - 2 * y);
    return (noise[c + a] * (1 - x) + noise[c + b] * x) * (1 - y) + (noise[d + a] * (1 - x) + noise[d + b] * x) * y;
  }

  function makeVoronoi(cells) {
    const px = Float32Array.from({ length: cells * cells }, rng);
    const py = Float32Array.from({ length: cells * cells }, rng);
    const mask = cells - 1;
    return (u, v) => {
      const x = u * cells,
        y = v * cells;
      const ix = Math.floor(x),
        iy = Math.floor(y);
      let d1 = 10,
        d2 = 10;
      for (let jj = iy - 1; jj <= iy + 1; jj++) {
        for (let ii = ix - 1; ii <= ix + 1; ii++) {
          const idx = (ii & mask) + (jj & mask) * cells;
          const dx = ii + px[idx] - x,
            dy = jj + py[idx] - y;
          const d = dx * dx + dy * dy;
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      return Math.sqrt(d2) - Math.sqrt(d1);
    };
  }

  const vCoarse = makeVoronoi(8);
  const vMid = makeVoronoi(16);
  const vFine = makeVoronoi(32);
  const data = new Uint8Array(size * 4);

  for (let i = 0; i < size; i++) {
    const u = (i & m) / n,
      v = (i >> 8) / n;
    const wx = u + 0.045 * (tile(u, v, 8, 3) - 0.5);
    const wy = v + 0.045 * (tile(u, v, 8, 19) - 0.5);
    const raft =
      0.45 * tile(wx, wy, 4, 0) + 0.3 * tile(wx, wy, 8, 11) + 0.17 * tile(wx, wy, 16, 23) + 0.08 * tile(wx, wy, 32, 41);
    const webCoarse = 1 - Math.min(1, vCoarse(wx, wy) * 3.1);
    const webMid = 1 - Math.min(1, vMid(wx, wy) * 3.4);
    const lace = Math.min(1, 0.55 * webCoarse + 0.55 * webMid + 0.25 * (raft - 0.5));
    const bubbles = Math.min(1, (1 - Math.min(1, vFine(u, v) * 2.8)) * 0.72 + 0.35 * tile(u, v, 64, 53));
    data[4 * i] = packed(raft);
    data[4 * i + 1] = packed(lace);
    data[4 * i + 2] = packed(bubbles);
    data[4 * i + 3] = 255;
  }

  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  tex.name = 'sierra froth map';
  tex.userData.shared = true;
  return tex;
}
