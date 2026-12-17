// The ground of a real place in tiles (tools/places/real/README.md): reading a tile, and the height at any spot from the sharpest
// tile there is. No three.js, no page: the same in the browser and in node (tests/real-place.test.mjs).
//
//   const g = new RealGround(index, coarse)   index: sites/<name>/real/index.json; coarse(x, z): the place's own small grid, for
//                                             where no tile has come yet
//   g.has(L, i, j)                            is there such a tile
//   g.put(L, i, j, heights)                   a tile that came (Float32Array (n+1)^2, metres in the scene's Y)
//   g.height(x, z)                            the ground at scene (x, z), from the sharpest tile held there; on the same two
//                                             triangles per cell as js/world/real/tiles.js draws, so feet stand on what is seen
//   tileOf(L, x, z)                           → [i, j] of the level-L tile over a spot
import { decodePng } from '../site-bundle.js';

// a height tile: a grey PNG, n wide and 2 m high: the high bytes of every value, then the low bytes, of a folded step from
// left + up - up-left, counted round 65536 (tools/places/real/realplace.py encode_heights)
export async function decodeHeights(bytes, base, q) {
  const p = await decodePng(bytes);
  if (p.channels !== 1 || p.nz !== 2 * p.nx)
    throw new Error(`a height tile is grey and twice as high as wide, not ${p.nx} x ${p.nz} x ${p.channels}`);
  const n = p.nx,
    m = p.nz / 2,
    d = p.data,
    lo = n * m,
    v = new Uint16Array(n * m),
    out = new Float32Array(n * m);
  for (let r = 0, i = 0; r < m; r++)
    for (let c = 0; c < n; c++, i++) {
      const z = (d[i] << 8) | d[lo + i],
        s = z & 1 ? -((z + 1) >> 1) : z >> 1,
        pr = r && c ? v[i - 1] + v[i - n] - v[i - n - 1] : c ? v[i - 1] : r ? v[i - n] : 0;
      v[i] = (pr + s) & 0xffff;
      out[i] = base + v[i] * q;
    }
  return out;
}

export class RealGround {
  constructor(index, coarse = () => 0) {
    this.I = index;
    this.n = index.n;
    this.coarse = coarse;
    this.levels = index.levels.map((l) => ({ ...l, held: new Map() }));
    this.last = null; // the tile asked last: most asks are near the one before
  }
  has(L, i, j) {
    return !!this.levels[L]?.h[`${i}_${j}`];
  }
  photo(L, i, j) {
    return this.levels[L]?.p[`${i}_${j}`] || 0;
  }
  held(L, i, j) {
    return this.levels[L].held.get(i * 65536 + j) || null;
  }
  put(L, i, j, h) {
    this.levels[L].held.set(i * 65536 + j, {
      L,
      i,
      j,
      h,
      x0: this.I.x0 + i * this.levels[L].size,
      z0: this.I.z0 + j * this.levels[L].size,
      step: this.levels[L].step,
    });
  }
  drop(L, i, j) {
    const t = this.held(L, i, j);
    if (t && this.last === t) this.last = null;
    this.levels[L].held.delete(i * 65536 + j);
  }
  tileOf(L, x, z) {
    const S = this.levels[L].size;
    return [Math.floor((x - this.I.x0) / S), Math.floor((z - this.I.z0) / S)];
  }
  inside(x, z) {
    const B = this.I.box;
    return x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1;
  }
  // the tile used for (x, z): the sharpest held
  tileAt(x, z) {
    const t = this.last;
    if (t && x >= t.x0 && z >= t.z0 && x < t.x0 + t.step * this.n && z < t.z0 + t.step * this.n) {
      // still the sharpest? only a sharper one may have come
      if (t.L === 0 || !this.sharper(t.L, x, z)) return t;
    }
    for (let L = 0; L < this.levels.length; L++) {
      const S = this.levels[L].size,
        o = this.levels[L].held.get(Math.floor((x - this.I.x0) / S) * 65536 + Math.floor((z - this.I.z0) / S));
      if (o) return (this.last = o);
    }
    return null;
  }
  sharper(L, x, z) {
    for (let k = 0; k < L; k++) {
      const S = this.levels[k].size;
      if (this.levels[k].held.has(Math.floor((x - this.I.x0) / S) * 65536 + Math.floor((z - this.I.z0) / S)))
        return true;
    }
    return false;
  }
  height(x, z) {
    const B = this.I.box;
    x = x < B.x0 ? B.x0 : x > B.x1 ? B.x1 : x;
    z = z < B.z0 ? B.z0 : z > B.z1 ? B.z1 : z;
    const t = this.tileAt(x, z);
    return t ? cellHeight(t.h, this.n + 1, (x - t.x0) / t.step, (z - t.z0) / t.step) : this.coarse(x, z);
  }
}

// within a tile: the two triangles of a cell split from (c+1, r) to (c, r+1), as the mesh is drawn (js/world/real/tiles.js)
export function cellHeight(h, w, fc, fr) {
  let c = Math.floor(fc),
    r = Math.floor(fr);
  if (c >= w - 1) c = w - 2;
  if (r >= w - 1) r = w - 2;
  if (c < 0) c = 0;
  if (r < 0) r = 0;
  const u = fc - c,
    v = fr - r,
    i = r * w + c,
    h00 = h[i],
    h10 = h[i + 1],
    h01 = h[i + w],
    h11 = h[i + w + 1];
  return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}
