// Builds the canopy beside the page: opens the file again, cuts it into pieces, dresses it, makes the light wood of all of it at once and
// the detailed wood of a piece whenever the page asks (js/world/rainforest/wood.js).
//   in   { file, ground: { h, nx, nz, x0, z0, step, scale }, wet }      then  { near: piece }
//   out  { boxes, cards }, { far }, { near: piece, ... }
import { openCanopy } from './plan.js';
import { chunksOf } from './chunks.js';
import { dress } from './dress.js';
import { shapeOf } from './shape.js';

let plan = null,
  chunks = null,
  groundAt = null;
// the arrays as the graphics card gets them: small numbers for what needs no more
function pack(B, near) {
  const n = B.n,
    i8 = (a, k, by) => {
      const o = new Int8Array(n * 4);
      for (let i = 0; i < n; i++)
        for (let c = 0; c < k; c++) o[i * 4 + c] = Math.max(-127, Math.min(127, a[i * k + c] * by));
      return o;
    },
    colour = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) colour[i * 4 + c] = Math.max(0, Math.min(255, B.c[i * 3 + c] * 127));
  return {
    n,
    m: B.m,
    position: B.p.slice(0, n * 3),
    normal: i8(B.q, 3, 127),
    uv: B.u.slice(0, n * 2),
    color: colour,
    bark: B.b.slice(0, n * 4),
    ...(near && { graft: B.g.slice(0, n * 3) }),
    index: B.i.slice(0, B.m),
  };
}
const buffers = (o) =>
  Object.values(o)
    .filter((v) => ArrayBuffer.isView(v))
    .map((v) => v.buffer);

onmessage = async ({ data }) => {
  try {
    if (data.file) {
      const g = data.ground,
        at = (x, z) => {
          const c = Math.min(Math.max((x - g.x0) / g.step, 0), g.nx - 1.001),
            r = Math.min(Math.max((z - g.z0) / g.step, 0), g.nz - 1.001),
            i = c | 0,
            j = r | 0,
            u = c - i,
            v = r - j,
            k = j * g.nx + i;
          return (
            ((g.h[k] * (1 - u) + g.h[k + 1] * u) * (1 - v) + (g.h[k + g.nx] * (1 - u) + g.h[k + g.nx + 1] * u) * v) *
            g.scale
          );
        };
      groundAt = at;
      plan = await openCanopy(new Uint8Array(data.file));
      if (data.wet) {
        const w = data.wet;
        plan.wet = (x, z) =>
          w.d[
            Math.min(w.nz - 1, Math.max(0, Math.round((z - w.z0) / w.step))) * w.nx +
              Math.min(w.nx - 1, Math.max(0, Math.round((x - w.x0) / w.step)))
          ] > 124;
      }
      chunks = chunksOf(plan, groundAt);
      const boxes = new Float32Array(chunks.length * 6),
        D = dress(plan, chunks, groundAt),
        send = [boxes.buffer],
        cards = {};
      chunks.forEach((c, i) => boxes.set(c.box, i * 6));
      for (const k in D) {
        const { n, f, q, k: kind, leaf, up, from } = D[k];
        cards[k] = { n, f, q, kind, leaf, up, from };
        send.push(...buffers(cards[k]));
      }
      postMessage({ boxes, cards }, send);
      const far = chunks.map((c) => pack(shapeOf(plan, c, false, groundAt), false));
      postMessage({ far }, far.flatMap(buffers));
    } else if (data.near !== undefined) {
      const o = pack(shapeOf(plan, chunks[data.near], true, groundAt), true);
      postMessage({ near: data.near, shape: o }, buffers(o));
    }
  } catch (e) {
    postMessage({ error: String(e?.stack || e) });
  }
};
