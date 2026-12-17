// A picture of sea foam that repeats without a seam, made once when the sea is built: R a web of foam with open water between, G fine
// bubbles, B a soft mist. The sea's material mixes them where the waves break (js/world/shore/sea.js).
//   foamPicture(256) → Uint8Array(256 · 256 · 4), RGBA
// No three.js, no page. Some 40 ms for 256 x 256 on a desktop; phones make 128 x 128.
// Ported from directed-ocean (foam.js, MIT, Copyright (c) 2026 Directed Games and directed-ocean contributors), unchanged but for the form.

function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// value noise on a cells x cells grid that repeats
function periodicNoise(u, v, cells, seed) {
  const x = u * cells,
    y = v * cells,
    x0 = Math.floor(x) % cells,
    y0 = Math.floor(y) % cells,
    x1 = (x0 + 1) % cells,
    y1 = (y0 + 1) % cells,
    fx = x - Math.floor(x),
    fy = y - Math.floor(y),
    sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy),
    a = hash(x0, y0, seed),
    b = hash(x1, y0, seed),
    c = hash(x0, y1, seed),
    d = hash(x1, y1, seed);
  return a + (b - a) * sx + (c + (d - c) * sx - (a + (b - a) * sx)) * sy;
}
// Worley: the distances to the nearest and second nearest point, on a cells x cells grid that repeats
function worley(cells, seed) {
  const px = new Float32Array(cells * cells),
    py = new Float32Array(cells * cells);
  for (let y = 0; y < cells; y++)
    for (let x = 0; x < cells; x++) {
      px[y * cells + x] = 0.12 + 0.76 * hash(x, y, seed);
      py[y * cells + x] = 0.12 + 0.76 * hash(x, y, seed + 97);
    }
  const out = [0, 0];
  return (u, v) => {
    const gx = u * cells,
      gy = v * cells,
      ix = Math.floor(gx),
      iy = Math.floor(gy),
      fx = gx - ix,
      fy = gy - iy;
    let d1 = 9,
      d2 = 9;
    for (let oy = -1; oy <= 1; oy++) {
      const cy = (iy + oy + cells) % cells;
      for (let ox = -1; ox <= 1; ox++) {
        const i = cy * cells + ((ix + ox + cells) % cells),
          dx = ox + px[i] - fx,
          dy = oy + py[i] - fy,
          d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) d2 = d;
      }
    }
    out[0] = Math.sqrt(d1);
    out[1] = Math.sqrt(d2);
    return out;
  };
}

export function foamPicture(size = 256) {
  const wA = worley(7, 11),
    wB = worley(15, 29),
    wC = worley(28, 53),
    wD = worley(48, 83),
    data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size,
        // a warp keeps the webs from looking like a grid
        warpX = (periodicNoise(u, v, 8, 101) - 0.5) * 0.055 + (periodicNoise(u, v, 16, 131) - 0.5) * 0.02,
        warpY = (periodicNoise(u, v, 8, 173) - 0.5) * 0.055 + (periodicNoise(u, v, 16, 199) - 0.5) * 0.02,
        wu = (u + warpX + 1) % 1,
        wv = (v + warpY + 1) % 1;
      const [a1] = wA(wu, wv),
        [b1, b2] = wB(wu, wv),
        [c1, c2] = wC(wu, wv),
        [d1] = wD(wu, wv),
        fbm =
          0.52 * periodicNoise(wu, wv, 8, 211) +
          0.3 * periodicNoise(wu, wv, 16, 241) +
          0.18 * periodicNoise(wu, wv, 32, 277);
      // R: dark pockets of open water framed by bright lacy veins
      const macro = Math.min(
        1,
        Math.max(
          0,
          0.52 * smoothstep(0.24, 0.58, a1) +
            0.32 * smoothstep(0.22, 0.56, b1) +
            0.34 * (1 - smoothstep(0.03, 0.22, b2 - b1)) +
            0.26 * fbm -
            0.22,
        ),
      );
      // G: small foam cells and frothy threads
      const fine = Math.min(
        1,
        Math.max(
          0,
          0.48 * smoothstep(0.18, 0.54, d1) + 0.42 * (1 - smoothstep(0.02, 0.18, c2 - c1)) + 0.28 * fbm - 0.14,
        ),
      );
      // B: a soft mist
      const mist = Math.min(1, Math.max(0, 0.65 * fbm + 0.35 * smoothstep(0.15, 0.65, c1)));
      const i = 4 * (y * size + x);
      data[i] = Math.round(macro * 255);
      data[i + 1] = Math.round(fine * 255);
      data[i + 2] = Math.round(mist * 255);
      data[i + 3] = 255;
    }
  }
  return data;
}
