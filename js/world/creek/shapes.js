// The shapes of the creek's rocks (assets/props/creek-rocks.bin, made by tools/assets/creek-rocks.mjs, which says what they are).
// No three.js and no page: js/world/creek/look.js draws them, js/world/creek/solid.js stands on them, the tests read them in node.
//
//   const R = await rockShapes();   → [{ id, kind, bed [x, y, z], high, down, lods: [{ position, normal, open, index }] }]
// kinds: 'block' a boulder, 'flat' a stone with a broad level top, 'slab' a plate, 'shard' a broken piece, 'cobble' rounded by the
// creek. About 1 from the middle to the side (x, z within -1 .. 1); y = 0 is where it meets the ground, `high` its top, and it goes
// on `down` below that. bed: the way its sheets are stacked. open (per vertex, 0 .. 1): less in a notch or under a ledge.
const isNode = typeof process !== 'undefined' && !!process.versions?.node && !globalThis.document?.baseURI,
  FILE = new URL('../../../assets/props/creek-rocks.bin', import.meta.url);
async function read() {
  const b = isNode
    ? new Uint8Array(await (await import('node:fs/promises')).readFile(FILE)).buffer
    : await fetch(FILE).then((r) => {
        if (!r.ok) throw new Error(`creek rocks: ${r.status}`);
        return r.arrayBuffer();
      });
  const n = new DataView(b).getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
  let at = 4 + n;
  return head.shapes.map((s, id) => ({
    ...s,
    id,
    lods: s.lods.map(([v, c]) => {
      const p = new Int16Array(b, at, v * 3);
      at += Math.ceil((v * 3) / 2) * 4;
      const q = new Int8Array(b, at, v * 4),
        u = new Uint8Array(b, at, v * 4);
      at += v * 4;
      const index = new Uint16Array(b, at, c);
      at += Math.ceil(c / 2) * 4;
      const position = new Float32Array(v * 3),
        normal = new Float32Array(v * 3),
        open = new Float32Array(v);
      for (let i = 0; i < v; i++) {
        for (let j = 0; j < 3; j++) {
          position[i * 3 + j] = p[i * 3 + j] / 20000;
          normal[i * 3 + j] = q[i * 4 + j] / 127;
        }
        open[i] = u[i * 4 + 3] / 255;
      }
      return { position, normal, open, index };
    }),
  }));
}
let all = null;
export const rockShapes = () =>
  (all ??= read().catch((e) => {
    all = null;
    throw e;
  }));

// the upper side of a shape on a grid, read off the same triangles that are drawn nearest: { n, x0, step, top: heights, NaN beside it }
const GRID = 72;
export function solidOf(shape) {
  if (shape.solid) return shape.solid;
  const n = GRID,
    x0 = -1.06,
    step = 2.12 / (n - 1),
    top = new Float32Array(n * n).fill(NaN),
    { position: P, index: I } = shape.lods[0];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3,
      b = I[t + 1] * 3,
      c = I[t + 2] * 3,
      ax = P[a],
      az = P[a + 2],
      bx = P[b] - ax,
      bz = P[b + 2] - az,
      cx = P[c] - ax,
      cz = P[c + 2] - az,
      D = bx * cz - bz * cx;
    if (Math.abs(D) < 1e-9) continue;
    const u0 = Math.max(0, Math.ceil((Math.min(ax, P[b], P[c]) - x0) / step)),
      u1 = Math.min(n - 1, Math.floor((Math.max(ax, P[b], P[c]) - x0) / step)),
      v0 = Math.max(0, Math.ceil((Math.min(az, P[b + 2], P[c + 2]) - x0) / step)),
      v1 = Math.min(n - 1, Math.floor((Math.max(az, P[b + 2], P[c + 2]) - x0) / step));
    for (let v = v0; v <= v1; v++)
      for (let u = u0; u <= u1; u++) {
        const x = x0 + u * step - ax,
          z = x0 + v * step - az,
          s = (x * cz - z * cx) / D,
          q = (bx * z - bz * x) / D;
        if (s < -1e-6 || q < -1e-6 || s + q > 1 + 1e-6) continue;
        const y = P[a + 1] + (P[b + 1] - P[a + 1]) * s + (P[c + 1] - P[a + 1]) * q,
          i = v * n + u;
        if (!(top[i] >= y)) top[i] = y;
      }
  }
  return (shape.solid = { n, x0, step, top });
}
