// Everything of a close tree that takes time and needs no graphics card, in one go: node, a worker (worker.js) or the page itself.
//   buildCloseTree({ seed, kind, height, at, groundAt | ground, limbs, coarse }) → { tree (grow.js), bark (Bark.save), skin (skin.js), leafCells, twigCells, noise, ms }
// limbs given: those are dressed (dress.js sprout) instead of growing a tree. ground: { x, z, size, n, y } a small grid of heights, for the worker
// forest: trees of the forest's plan (js/world/forest/wood.js): their trunks and thick limbs go into the Bark after the tree's own (wood), not into its picture:
// the forest draws them itself. A body runs on all of it as one (the squirrel, js/move/squirrel-stage.js)
import { growCloseTree } from './grow.js';
import { forestWood } from '../forest/wood.js';
import { Bark } from './bark.js';
import { buildSkin } from './skin.js';
import { dress, sprout, LEAF, TWIG } from './dress.js';
import { KINDS } from './kinds.js';
import { rng, clamp } from './math.js';

function heights(G) {
  // the grid as a function
  return (x, z) => {
    const u = clamp((x - G.x) / G.size, 0, G.n - 1.001),
      v = clamp((z - G.z) / G.size, 0, G.n - 1.001),
      i = Math.floor(u),
      k = Math.floor(v),
      a = u - i,
      b = v - k,
      Y = G.y,
      p = k * G.n + i;
    return (Y[p] * (1 - a) + Y[p + 1] * a) * (1 - b) + (Y[p + G.n] * (1 - a) + Y[p + G.n + 1] * a) * b;
  };
}
export function buildCloseTree(o) {
  const now = () => performance.now(),
    t0 = now(),
    kind = o.kind || 'oak',
    K = KINDS[kind],
    seed = o.seed || 1;
  let tree;
  if (o.limbs) {
    const limbs = sprout(o.limbs, K, { seed });
    tree = {
      kind,
      seed,
      at: o.at || { x: 0, y: 0, z: 0 },
      height: 0,
      limbs,
      marks: [],
      anchors: {},
      ...dress(limbs, K, { kind, seed, sun: o.sun, few: o.coarse ? 1.6 : 1 }),
    };
    if (o.coarse) tree.limbs = limbs.filter((l) => !l.thin);
    else for (const l of limbs) l.thin = undefined;
  } else tree = growCloseTree({ ...o, groundAt: o.groundAt || (o.ground ? heights(o.ground) : undefined) });
  const wood = o.forest?.length ? forestWood(o.forest) : null,
    all = wood ? tree.limbs.concat(wood) : tree.limbs;
  if (wood) all.forEach((l, i) => (l.id ??= i));
  const t1 = now(),
    bark = new Bark(all, { marks: tree.marks, lump: K.lump }),
    t2 = now(),
    skin = buildSkin(tree, bark, { coarse: !!o.coarse }),
    t3 = now();
  const leafCells = sortCells(tree.leaves, LEAF, 1.0),
    twigCells = sortCells(tree.twigs, TWIG, 1.5),
    noise = noiseBlock(48),
    t4 = now();
  return {
    tree,
    wood,
    bark: bark.save(),
    skin,
    leafCells,
    twigCells,
    noise,
    ms: { grow: Math.round(t1 - t0), bark: Math.round(t2 - t1), skin: Math.round(t3 - t2), rest: Math.round(t4 - t3) },
  };
}
// what can be handed over to another thread instead of copied
export function transferable(R) {
  const s = new Set(),
    go = (v) => {
      if (ArrayBuffer.isView(v)) s.add(v.buffer);
      else if (v && typeof v === 'object' && !Array.isArray(v)) for (const e of Object.values(v)) go(e);
    };
  go({ ...R, tree: { ...R.tree, limbs: null } });
  return [...s];
}

// things put in order of the cell they are in; inside a cell by their turn, so that a part of them can be drawn. → [{ start, count, x, y, z, r }]
function sortCells(L, W, size) {
  const D = L.data,
    f = (v) => Math.floor(v / size),
    cells = new Map();
  for (let i = 0; i < L.n; i++) {
    const k = (f(D[i * W]) + 4096) * 67108864 + (f(D[i * W + 1]) + 4096) * 8192 + f(D[i * W + 2]) + 4096;
    let c = cells.get(k);
    if (!c) cells.set(k, (c = []));
    c.push(i);
  }
  const E = new Float32Array(D.length),
    out = [];
  let n = 0;
  for (const c of cells.values()) {
    if (W === LEAF) c.sort((a, b) => D[a * W + 14] - D[b * W + 14]);
    const g = { start: n, count: c.length, x: 0, y: 0, z: 0, r: size * 0.87 + 0.35, thick: 0 };
    for (const i of c) {
      g.thick = Math.max(g.thick, D[i * W + 3]);
      g.x += D[i * W];
      g.y += D[i * W + 1];
      g.z += D[i * W + 2];
      E.set(D.subarray(i * W, i * W + W), n++ * W);
    }
    g.x /= c.length;
    g.y /= c.length;
    g.z /= c.length;
    out.push(g);
  }
  L.data = E;
  return out;
}

// A block of noise that tiles in all directions, four kinds: soft, finer, round spots, broad
export function noiseBlock(n) {
  const R = rng(4),
    N = n * n * n,
    out = new Uint8Array(N * 4);
  const soft = (cells, oct, amp = 0.55) => {
    const A = new Float32Array(N);
    let a = 1;
    for (let o = 0, c = cells; o < oct; o++, c *= 2, a *= amp) {
      const G = new Float32Array(c * c * c);
      for (let i = 0; i < G.length; i++) G[i] = R();
      const w = new Float32Array(n),
        i0 = new Int32Array(n),
        i1 = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        const u = (i / n) * c,
          j = Math.floor(u),
          f = u - j;
        w[i] = f * f * (3 - 2 * f);
        i0[i] = j % c;
        i1[i] = (j + 1) % c;
      }
      let p = 0;
      for (let z = 0; z < n; z++)
        for (let y = 0; y < n; y++) {
          const z0 = i0[z] * c * c,
            z1 = i1[z] * c * c,
            y0 = i0[y] * c,
            y1 = i1[y] * c,
            v = w[y],
            q = w[z],
            a00 = z0 + y0,
            a01 = z0 + y1,
            a10 = z1 + y0,
            a11 = z1 + y1;
          for (let x = 0; x < n; x++) {
            const x0 = i0[x],
              x1 = i1[x],
              u = w[x],
              b0 = G[a00 + x0] + (G[a00 + x1] - G[a00 + x0]) * u,
              b1 = G[a01 + x0] + (G[a01 + x1] - G[a01 + x0]) * u,
              b2 = G[a10 + x0] + (G[a10 + x1] - G[a10 + x0]) * u,
              b3 = G[a11 + x0] + (G[a11 + x1] - G[a11 + x0]) * u,
              lo = b0 + (b1 - b0) * v,
              hi = b2 + (b3 - b2) * v;
            A[p++] += a * (lo + (hi - lo) * q);
          }
        }
    }
    return A;
  };
  const spots = () => {
    const c = 6,
      P = new Float32Array(c * c * c * 4),
      A = new Float32Array(N);
    for (let i = 0; i < P.length; i++) P[i] = R();
    let p = 0;
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const u = (x / n) * c,
            v = (y / n) * c,
            w = (z / n) * c,
            i = Math.floor(u),
            j = Math.floor(v),
            k = Math.floor(w);
          let best = 0;
          for (let a = -1; a <= 1; a++)
            for (let b = -1; b <= 1; b++)
              for (let d = -1; d <= 1; d++) {
                const o = ((((k + d + c) % c) * c + ((j + b + c) % c)) * c + ((i + a + c) % c)) * 4,
                  r = 0.35 + 0.65 * P[o + 3],
                  ex = i + a + P[o] - u,
                  ey = j + b + P[o + 1] - v,
                  ez = k + d + P[o + 2] - w,
                  e = 1 - Math.sqrt(ex * ex + ey * ey + ez * ez) / r;
                if (e > best) best = e;
              }
          A[p++] = best;
        }
    return A;
  };
  [soft(3, 4), soft(8, 3), spots(), soft(2, 2)].forEach((A, k) => {
    const s = Float32Array.from(A).sort(),
      lo = k === 2 ? 0 : s[Math.floor(s.length * 0.01)],
      hi = s[Math.floor(s.length * 0.99)];
    for (let i = 0; i < N; i++) out[i * 4 + k] = clamp((A[i] - lo) / (hi - lo), 0, 1) * 255;
  });
  return { n, data: out };
}
