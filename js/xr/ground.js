// The ground of a place at every second point of its grid, while a headset is on: a quarter of the triangles (the ground was
// the biggest single cost of a frame in a headset, 2026-12-18: 115,000 to 180,000 triangles an eye). The same vertices, only
// another index, so nothing else changes: its look, its photo, the heights the body walks on (those come from the site's
// own sampler, js/design-core.js). What stands on it may float or sink a few centimetres where the ground is rough.
//   coarse(mesh) → true when it could (a regular grid, js/world/terrain.js); fine(mesh) puts the full index back
const keep = new WeakMap(); // mesh → { full, coarse }

export function coarse(mesh) {
  const g = mesh?.geometry,
    P = g?.attributes?.position;
  if (!g?.index || !P || keep.get(mesh)?.on) return !!keep.get(mesh)?.on;
  let K = keep.get(mesh);
  if (!K) {
    // the grid: rows of nx points along x, each row one z (js/world/terrain.js buildTerrain)
    const z0 = P.getZ(0);
    let nx = 1;
    while (nx < P.count && P.getZ(nx) === z0) nx++;
    const ny = P.count / nx;
    if (nx < 5 || !Number.isInteger(ny) || ny < 5 || g.index.count !== (nx - 1) * (ny - 1) * 6) return false;
    const pick = (n) => {
        const a = [];
        for (let i = 0; i < n - 1; i += 2) a.push(i);
        a.push(n - 1);
        return a;
      },
      cs = pick(nx),
      rs = pick(ny),
      idx = [];
    for (let r = 0; r < rs.length - 1; r++)
      for (let c = 0; c < cs.length - 1; c++) {
        const a = rs[r] * nx + cs[c],
          b = rs[r] * nx + cs[c + 1],
          d = rs[r + 1] * nx + cs[c],
          e = rs[r + 1] * nx + cs[c + 1];
        idx.push(a, d, b, b, d, e);
      }
    K = { full: g.index, coarse: null, on: false };
    g.setIndex(idx);
    K.coarse = g.index;
    keep.set(mesh, K);
  } else g.setIndex(K.coarse);
  K.on = true;
  return true;
}

export function fine(mesh) {
  const K = mesh && keep.get(mesh);
  if (!K?.on) return;
  mesh.geometry.setIndex(K.full);
  K.on = false;
}
