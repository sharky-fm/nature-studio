// Where the squirrel's tree stands on each site, and where the ten acorns lie on it. Plain data, runs in node.
//   placeOf(site)                       → { x, y, z }: a fixed place near where people start, on level ground (looked for with the trunks of the forest and the slope); any other site: the middle of it
//   acornsOf(skin, tree, seed)          → [{ x, y, z, nx, ny, nz, near, kind: 'easy' | 'out' | 'tip' | 'hole', got }]   near: how close he has to come (m)
//   waterOf(site)                       → null, or (x, z) → the height of the water's face there (far down where there is none), as js/world/water.js has laid it
//   ROOM                                m: forest trees that stand nearer than this are left out while his tree is there
//   PATCH, patchOf(trees, at)           m: the forest's trees within this of his tree (outside ROOM) he can climb and leap between; → those records, plain (for the worker)
import { V, set, flat, unit } from './squirrel-skin.js';
import { rng } from '../world/close-tree/math.js';

export const ROOM = 8.5,
  PATCH = 32, // m round his tree: the trees of the forest in it are his too, trunks and thick limbs (js/world/forest/wood.js), and so far he may go
  TREE = { seed: 7, kind: 'oak' };
const PLACES = {
  // scene x and z
  'creek-valley': [188, 265], // on the flat by the creek, 13 m from the start of the intro course
  'hill-wood': [-52.3, -35.4],
  'left-out-a': [4.8, -2.1],
  'left-out-b': [20.4, -7.6],
};
export function placeOf(site) {
  const B = site.bounds,
    [x, z] = PLACES[site.name] || [(B.x0 + B.x1) / 2, (B.z0 + B.z1) / 2];
  return { x, y: site.groundAtWorld(x, z), z };
}

export function waterOf(site) {
  const M = site.maps,
    img = M?.brim?.value?.image,
    R = M?.rect;
  if (!img?.width || !R || !M.at) return null;
  const step = 1 / (R.z * img.width),
    x0 = R.x + step / 2,
    z0 = R.y + step / 2,
    o = {},
    H = [0.5, 0.5, 0.5, 0.5];
  let ci = 1e9,
    cj = 1e9;
  const at = (i, j) => {
    const x = x0 + i * step,
      z = z0 + j * step,
      b = M.at(x, z, o).brim;
    return b > -0.95 ? site.groundAtWorld(x, z) + b : -1e3;
  };
  return (x, z) => {
    const u = (x - x0) / step,
      v = (z - z0) / step,
      i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j;
    if (i !== ci || j !== cj) {
      ci = i;
      cj = j;
      H[0] = at(i, j);
      H[1] = at(i + 1, j);
      H[2] = at(i, j + 1);
      H[3] = at(i + 1, j + 1);
    }
    if (H[0] < -900 || H[1] < -900 || H[2] < -900 || H[3] < -900) return -1e3;
    return (H[0] * (1 - a) + H[1] * a) * (1 - b) + (H[2] * (1 - a) + H[3] * a) * b;
  };
}

export function acornsOf(S, tree, seed = 1) {
  const R = rng(seed * 17 + 3),
    B = S.full,
    out = [],
    o = S.contact(),
    A = { ...V(), k: 0, r: 0, cx: 0, cy: 0, cz: 0 },
    p = V(),
    limbs = tree.limbs.filter((l) => l.order > 0 && !l.part && S.wood.kept[l.id]);
  const free = (q, d) => out.every((a) => Math.hypot(a.x - q.x, a.y - q.y, a.z - q.z) > d),
    put = (kind, q, near = 0.12) =>
      out.push({
        x: q.x + q.nx * 0.012,
        y: q.y + q.ny * 0.012,
        z: q.z + q.nz * 0.012,
        nx: q.nx,
        ny: q.ny,
        nz: q.nz,
        near,
        kind,
        got: false,
      });
  // on top of limb l, s metres along it → the contact, or null
  const on = (l, s) => {
    const c = B.spot(l.id, s);
    if (c.r < 0.0062) return null;
    set(A, c.tx, c.ty, c.tz);
    set(p, 0, 1, 0);
    if (flat(p, A) < 0.5) return null;
    return S.settle(c.x + p.x * (c.r + 0.003), c.y + p.y * (c.r + 0.003), c.z + p.z * (c.r + 0.003), o, 12) &&
      o.limb === l.id &&
      o.ny > 0.6
      ? o
      : null;
  };
  const some = (kind, n, list, at, apart) => {
    for (let t = 0, k = 0; t < 4000 && k < n; t++) {
      const l = list[Math.floor(R() * list.length)],
        q = l && on(l, at(l));
      if (!q || !free(q, apart)) continue;
      put(kind, q);
      k++;
    }
  };
  const h = S.holes[0];
  if (h) {
    const q = { x: h.x, y: h.y, z: h.z, nx: h.nx, ny: h.ny, nz: h.nz };
    out.push({
      x: q.x - q.nx * 0.025,
      y: q.y - q.ny * 0.025 - h.tall * 0.35,
      z: q.z - q.nz * 0.025,
      nx: q.nx,
      ny: q.ny,
      nz: q.nz,
      near: 0.19,
      kind: 'hole',
      got: false,
    });
  }
  // one on the trunk at the height of his first look, the rest of the easy ones on big limbs not far from it
  {
    const y = tree.at.y + 2.6,
      a = h ? Math.atan2(h.nz, h.nx) + 2.6 : 1;
    set(p, tree.at.x + Math.cos(a) * 0.5, y, tree.at.z + Math.sin(a) * 0.5);
    if (S.wood.project(p, o)) put('easy', o);
  }
  const low = limbs.filter((l) => l.order === 1 && l.pts[1] - tree.at.y < 6 && B.length[l.id] > 4),
    mid = limbs.filter((l) => l.order <= 2 && B.length[l.id] > 3 && l.pts[1] - tree.at.y < 11),
    thin = limbs.filter((l) => l.order >= 2 && B.length[l.id] > 1 && S.end(l.id) > 0.6 && l.pts[1] - tree.at.y < 9);
  some('easy', 2, low, () => 0.9 + R() * 0.8, 1.5);
  some('out', 3, mid, (l) => 1.6 + R() * Math.min(3, B.length[l.id] - 2), 1.8);
  some('tip', 10 - out.length, thin, (l) => S.end(l.id) - 0.06 - R() * 0.06, 1.8);
  for (const a of out) unit(set(p, a.nx, a.ny, a.nz));
  return out;
}

// the forest's trees he may run on: within PATCH of his tree, not those left out for its crown, not the app's own; plain records for the worker
export function patchOf(trees, at, reach = PATCH) {
  const out = [];
  for (const t of trees || []) {
    if (t.kind === 'app' || t.outer || t.arch == null) continue;
    const d = Math.hypot(t.x - at.x, t.z - at.z);
    if (d < ROOM || d > reach) continue;
    out.push({
      id: t.id,
      x: t.x,
      y: t.y,
      z: t.z,
      H: t.H,
      base: t.base,
      D: t.D,
      r: t.r,
      yaw: t.yaw,
      arch: t.arch,
      lean: [...t.lean],
      off: [...t.off],
    });
  }
  return out;
}
