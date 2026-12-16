// Reading pictures pixel by pixel, away from three.js, so that a worker can do it (js/render/pixel-worker.js): a page that is
// opening has better things to do. Where there are no workers js/render/textures.js runs the same functions itself.

// A picture's pixels, as they are in the file (no colour management, no premultiplying): { data, width, height }.
export async function readPixels(href, width = 0, height = 0) {
  const r = await fetch(href);
  if (!r.ok) throw new Error(`${href}: HTTP ${r.status}`);
  const blob = await r.blob(),
    open = () => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }),
    bmp = await open().catch(() => new Promise((ok) => setTimeout(ok, 300)).then(open)); // a browser short of memory may manage it the second time
  const w = width || bmp.width,
    h = height || bmp.height,
    cv =
      typeof document === 'undefined'
        ? new OffscreenCanvas(w, h)
        : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return { data: cx.getImageData(0, 0, w, h).data, width: w, height: h };
}

// The mip levels of a cut-out of cells x cells pictures, each level's alpha scaled so that it covers the same share above `cut` as the big one
export const readCutout = async (href, cut, cells) => cutoutLevels(await readPixels(href), cut, cells);
export function cutoutLevels(p, cut, cells) {
  const levels = [{ data: new Uint8Array(p.data.buffer), width: p.width, height: p.height }];
  // how often every alpha comes up in one picture: counted once, then every trial factor is a sum of 256 numbers
  const count = (l, cx, cy) => {
    const w = l.width / cells,
      h = l.height / cells,
      n = new Uint32Array(256);
    for (let y = cy * h; y < (cy + 1) * h; y++)
      for (let x = cx * w, o = (y * l.width + x) * 4 + 3; x < (cx + 1) * w; x++, o += 4) n[l.data[o]]++;
    return n;
  };
  const cover = (n, k, all) => {
    let s = 0;
    for (let a = 0; a < 256; a++) if (a * k >= cut * 255) s += n[a];
    return s / all;
  };
  const want = [];
  for (let y = 0; y < cells; y++)
    for (let x = 0; x < cells; x++)
      want.push(cover(count(levels[0], x, y), 1, (levels[0].width / cells) * (levels[0].height / cells)));
  for (let l = levels[0]; l.width > 1 || l.height > 1;) {
    const w = Math.max(1, l.width >> 1),
      h = Math.max(1, l.height >> 1),
      d = new Uint8Array(w * h * 4),
      s = l.data;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a = (Math.min(l.height - 1, 2 * y) * l.width + Math.min(l.width - 1, 2 * x)) * 4,
          b = a + (l.width > 1 ? 4 : 0),
          c = a + (l.height > 1 ? l.width * 4 : 0),
          e = c + (l.width > 1 ? 4 : 0),
          o = (y * w + x) * 4;
        const wa = s[a + 3] + 1,
          wb = s[b + 3] + 1,
          wc = s[c + 3] + 1,
          we = s[e + 3] + 1,
          W = wa + wb + wc + we;
        for (let k = 0; k < 3; k++) d[o + k] = (s[a + k] * wa + s[b + k] * wb + s[c + k] * wc + s[e + k] * we) / W;
        d[o + 3] = (s[a + 3] + s[b + 3] + s[c + 3] + s[e + 3]) / 4;
      }
    l = { data: d, width: w, height: h };
    levels.push(l);
  }
  for (let i = 1; i < levels.length; i++) {
    // after all levels are averaged, so that the scaling does not add up
    const l = levels[i];
    if (l.width < cells * 4) continue;
    const src = l.data.slice();
    for (let cy = 0; cy < cells; cy++)
      for (let cx = 0; cx < cells; cx++) {
        const goal = want[cy * cells + cx],
          n = count(l, cx, cy),
          all = (l.width / cells) * (l.height / cells);
        let lo = 0.5,
          hi = 6;
        for (let k = 0; k < 9; k++) {
          const m = (lo + hi) / 2;
          if (cover(n, m, all) < goal) lo = m;
          else hi = m;
        }
        const w = l.width / cells,
          h = l.height / cells;
        for (let y = cy * h; y < (cy + 1) * h; y++)
          for (let x = cx * w; x < (cx + 1) * w; x++) {
            const o = (y * l.width + x) * 4 + 3;
            l.data[o] = Math.min(255, src[o] * hi);
          }
      }
  }
  return levels;
}
