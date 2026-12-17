// What a body meets on a KonstruktJS structure (js/move/solids.js things): the decks, steps and floors to stand on, the walls,
// posts, rails and roofs to bump into, climb and vault. Made from the drawn triangles themselves, so what one stands on is what one
// sees: they are laid on a grid of CELL x CELL columns in the structure's own frame, the heights each column is full between are
// joined, and equal neighbours become one rectangle. Rules only: no page; runs in node.
//
//   const R = columnsOf(group)                     group: model.group of KonstruktJS, in its own frame (not placed yet)
//   const list = solidsOf(R, P, y0, groundAt, id)  P = placed(rec) (js/konstrukt/recipe.js), y0 its height in the scene
//     → things for js/move/world.js: a rectangle that stands on the ground is a block (a wall, a step, a plinth: one stands on its
//       top) or, long and thin, a wall to tic-tac and vault; one with air under it is a lid (a deck, a beam, a roof) to stand on
//       and duck under.
// Metres, Y up. What it does not do: moving parts (a gate stays as built), ropes that give, water (js/konstrukt/water.js).
import { block, fence, lid, rectEdge } from '../move/solids.js';
import { toScene } from './recipe.js';

export const COLUMNS = {
  cell: 0.2, // m: the side of a column
  join: 0.1, // m: two heights in one column closer than this are one
  step: 0.05, // m: heights are rounded to this, so that neighbours match and join
  ground: 0.3, // m: what starts this near the ground stands on it
  flat: 0.03, // m: what is no higher than this over the ground is the ground
  thin: 0.36, // m: a standing rectangle this narrow ...
  long: 0.8, // m: ... and at least this long is a wall
  most: 2400, // rectangles at most; past it the columns get wider
};
const SKIP = new Set(['water']); // materials that are not solid

// a triangle cut to the square [x0, x1] x [z0, z1]: the lowest and highest height left, or null when nothing is left
const IN = new Float64Array(30),
  OUT = new Float64Array(30);
function clipY(t, x0, x1, z0, z1, out) {
  let n = 3,
    a = IN,
    b = OUT;
  for (let k = 0; k < 9; k++) a[k] = t[k];
  for (let side = 0; side < 4; side++) {
    const ax = side < 2 ? 0 : 2,
      lim = side === 0 ? x0 : side === 1 ? x1 : side === 2 ? z0 : z1,
      keep = side === 0 || side === 2 ? (v) => v >= lim : (v) => v <= lim;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        p = a[i * 3 + ax],
        q = a[j * 3 + ax],
        pin = keep(p),
        qin = keep(q);
      if (pin) {
        b[m * 3] = a[i * 3];
        b[m * 3 + 1] = a[i * 3 + 1];
        b[m * 3 + 2] = a[i * 3 + 2];
        m++;
      }
      if (pin !== qin) {
        const u = (lim - p) / (q - p);
        for (let c = 0; c < 3; c++) b[m * 3 + c] = a[i * 3 + c] + (a[j * 3 + c] - a[i * 3 + c]) * u;
        m++;
      }
    }
    if (!m) return null;
    n = m;
    const s = a;
    a = b;
    b = s;
  }
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, a[i * 3 + 1]);
    hi = Math.max(hi, a[i * 3 + 1]);
  }
  out[0] = lo;
  out[1] = hi;
  return out;
}

// every triangle of the structure in its own frame: [x, y, z] * 3 after each other
export function trianglesOf(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(),
    out = [];
  group.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (SKIP.has(m?.name)) return;
    const M = inv.clone().multiply(o.matrixWorld).elements,
      P = o.geometry.attributes.position,
      I = o.geometry.index,
      n = I ? I.count : P.count;
    const put = (v) => {
      const x = P.getX(v),
        y = P.getY(v),
        z = P.getZ(v);
      out.push(
        M[0] * x + M[4] * y + M[8] * z + M[12],
        M[1] * x + M[5] * y + M[9] * z + M[13],
        M[2] * x + M[6] * y + M[10] * z + M[14],
      );
    };
    for (let i = 0; i + 2 < n; i += 3) for (let k = 0; k < 3; k++) put(I ? I.getX(i + k) : i + k);
  });
  return Float64Array.from(out);
}

// The columns: per square of the grid, the heights it is full between ([lo, hi] after each other), joined.
export function columnsOf(group, cell = COLUMNS.cell) {
  const T = group.isObject3D ? trianglesOf(group) : group;
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (let i = 0; i < T.length; i += 3) {
    x0 = Math.min(x0, T[i]);
    x1 = Math.max(x1, T[i]);
    z0 = Math.min(z0, T[i + 2]);
    z1 = Math.max(z1, T[i + 2]);
  }
  if (!(x1 >= x0)) return { cell, nx: 0, nz: 0, x0: 0, z0: 0, cols: [], tris: T };
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell + 1e-9)),
    nz = Math.max(1, Math.ceil((z1 - z0) / cell + 1e-9)),
    cols = Array.from({ length: nx * nz }, () => null),
    t = new Float64Array(9),
    yy = [0, 0];
  const add = (i, j, lo, hi) => {
    const k = j * nx + i;
    (cols[k] ||= []).push(lo, hi);
  };
  for (let q = 0; q < T.length; q += 9) {
    let ax = Infinity,
      bx = -Infinity,
      az = Infinity,
      bz = -Infinity,
      ay = Infinity,
      by = -Infinity;
    for (let k = 0; k < 9; k += 3) {
      t[k] = T[q + k];
      t[k + 1] = T[q + k + 1];
      t[k + 2] = T[q + k + 2];
      ax = Math.min(ax, t[k]);
      bx = Math.max(bx, t[k]);
      ay = Math.min(ay, t[k + 1]);
      by = Math.max(by, t[k + 1]);
      az = Math.min(az, t[k + 2]);
      bz = Math.max(bz, t[k + 2]);
    }
    const i0 = Math.max(0, Math.floor((ax - x0) / cell)),
      i1 = Math.min(nx - 1, Math.floor((bx - x0) / cell)),
      j0 = Math.max(0, Math.floor((az - z0) / cell)),
      j1 = Math.min(nz - 1, Math.floor((bz - z0) / cell));
    if (i0 === i1 && j0 === j1) {
      add(i0, j0, ay, by);
      continue;
    }
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const r = clipY(t, x0 + i * cell, x0 + (i + 1) * cell, z0 + j * cell, z0 + (j + 1) * cell, yy);
        if (r) add(i, j, r[0], r[1]);
      }
  }
  // join what overlaps or nearly touches, low to high
  for (let k = 0; k < cols.length; k++) {
    const c = cols[k];
    if (!c) continue;
    const pairs = [];
    for (let i = 0; i < c.length; i += 2) pairs.push([c[i], c[i + 1]]);
    pairs.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const [lo, hi] of pairs) {
      const last = out.length - 1;
      if (last > 0 && lo <= out[last] + COLUMNS.join) out[last] = Math.max(out[last], hi);
      else out.push(lo, hi);
    }
    cols[k] = out;
  }
  return { cell, nx, nz, x0, z0, cols, tris: T };
}

// Equal neighbours become one rectangle: { i0, j0, i1, j1 (cells, inclusive), lo, hi } in the structure's frame.
export function rectsOf(R) {
  const { nx, nz, cols } = R,
    q = (v) => Math.round(v / COLUMNS.step),
    layers = new Map();
  for (let k = 0; k < cols.length; k++) {
    const c = cols[k];
    if (!c) continue;
    for (let i = 0; i < c.length; i += 2) {
      const key = q(c[i]) * 100000 + q(c[i + 1]);
      let L = layers.get(key);
      if (!L)
        layers.set(
          key,
          (L = { lo: q(c[i]) * COLUMNS.step, hi: q(c[i + 1]) * COLUMNS.step, on: new Uint8Array(nx * nz) }),
        );
      L.on[k] = 1;
    }
  }
  const out = [];
  for (const L of layers.values()) {
    const on = L.on;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        if (!on[j * nx + i]) continue;
        let i1 = i;
        while (i1 + 1 < nx && on[j * nx + i1 + 1]) i1++;
        let j1 = j;
        grow: while (j1 + 1 < nz) {
          for (let a = i; a <= i1; a++) if (!on[(j1 + 1) * nx + a]) break grow;
          j1++;
        }
        for (let b = j; b <= j1; b++) for (let a = i; a <= i1; a++) on[b * nx + a] = 0;
        out.push({ i0: i, j0: j, i1, j1, lo: L.lo, hi: Math.max(L.hi, L.lo + COLUMNS.step) });
      }
  }
  return out;
}

// The rectangles of a structure: the columns at CELL, wider when there would be too many
export function rectanglesOf(group) {
  const T = trianglesOf(group);
  let cell = COLUMNS.cell,
    R = columnsOf(T, cell),
    rects = rectsOf(R);
  while (rects.length > COLUMNS.most && cell < 0.8) {
    cell *= 1.5;
    R = columnsOf(T, cell);
    rects = rectsOf(R);
  }
  return { R, rects };
}

// The things js/move/world.js asks: R from columnsOf / rectanglesOf, rects from rectsOf, P and y0 where the structure stands,
// groundAt(x, z) the ground of the scene. Each thing's own `build` names the structure (rec.id) for whoever asks what it is.
export function solidsOf({ R, rects }, P, y0, groundAt, id) {
  const out = [],
    C = COLUMNS,
    cell = R.cell;
  for (let n = 0; n < rects.length; n++) {
    const r = rects[n],
      lx = R.x0 + ((r.i0 + r.i1 + 1) / 2) * cell,
      lz = R.z0 + ((r.j0 + r.j1 + 1) / 2) * cell,
      w = (r.i1 - r.i0 + 1) * cell,
      l = (r.j1 - r.j0 + 1) * cell,
      [cx, cz] = toScene(P, lx, lz),
      g = groundAt(cx, cz),
      lo = y0 + r.lo,
      hi = y0 + r.hi,
      key = `k${id}.${n}`,
      more = { build: id };
    if (hi < g + C.flat) continue; // it is the ground
    if (lo <= g + C.ground) {
      if (Math.min(w, l) <= C.thin && Math.max(w, l) >= C.long) {
        // a wall: along its long side, as thick as it is
        const along = w >= l,
          h = (along ? w : l) / 2 - Math.min(w, l) / 2,
          [ax, az] = toScene(P, lx - (along ? h : 0), lz - (along ? 0 : h)),
          [bx, bz] = toScene(P, lx + (along ? h : 0), lz + (along ? 0 : h));
        out.push(
          fence(key, 'wall', ax, az, bx, bz, Math.min(w, l) / 2, g - 0.2, hi, { ...more, vaultable: hi - g < 1.3 }),
        );
        continue;
      }
      const o = [];
      for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ])
        o.push(...toScene(P, lx + (sx * w) / 2, lz + (sz * l) / 2));
      const roof = [o[0], hi, o[1], o[2], hi, o[3], o[4], hi, o[5], o[0], hi, o[1], o[4], hi, o[5], o[6], hi, o[7]];
      out.push(block(key, o, Math.min(g, lo) - 0.05, [hi, hi, hi, hi], roof, more));
      continue;
    }
    const half = Math.hypot(w, l) / 2;
    out.push(
      lid(
        key,
        cx,
        cz,
        half + 0.01,
        rectEdge(cx, cz, P.yaw, w, l),
        () => lo,
        () => hi,
        hi,
        lo,
        { stand: true, ...more },
      ),
    );
  }
  return out;
}
