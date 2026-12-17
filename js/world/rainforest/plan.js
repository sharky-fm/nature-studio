// The canopy of the rain forest as it lies in its file (sites/rainforest/canopy.bin): the same plan that js/world/grove-plan.js gives for
// the gibbon's small groves, and `extra`, the thin lianas and fig roots nobody holds. Plain data: the page, its worker and node read it.
//   const plan = await openCanopy(bytes)  → { trees, limbs, roots, start, starts, perch, at, radius, extra }
// The file: 4 bytes length, JSON, then four rows of 16-bit numbers, gzip round it all. x, y, z in 5 mm steps and the radius in half
// millimetres, each limb written as where it begins and then how its step changes (a limb bends softly, so these are small).
const KINDS = ['limb', 'trunk', 'vine', 'liana', 'fig'];
export const FINE = 0.005,
  THIN = 0.0005;

export function packCanopy(p, extra) {
  // → bytes, not yet zipped (tools/places/rainforest/pack.mjs)
  const all = [...p.limbs, ...extra],
    n = all.reduce((a, l) => a + l.pts.length / 4, 0),
    rows = [0, 1, 2, 3].map(() => new Int16Array(n)),
    treeAt = new Map(p.trees.map((t, i) => [t.id, i]));
  let o = 0;
  for (const l of all) {
    const m = l.pts.length / 4;
    for (let c = 0; c < 4; c++) {
      const k = c < 3 ? FINE : THIN;
      let was = 0,
        step = 0;
      for (let i = 0; i < m; i++) {
        const v = Math.round(l.pts[i * 4 + c] / k),
          d = v - was;
        rows[c][o + i] = i < 2 ? d : d - step;
        step = i ? d : 0;
        was = v;
      }
    }
    o += m;
  }
  const r3 = (v) => Math.round(v * 1000) / 1000,
    spot = (s) =>
      s && { x: r3(s.x), y: r3(s.y), z: r3(s.z), yaw: r3(s.yaw), ...(s.limb !== undefined && { limb: s.limb }) };
  const head = {
    at: p.at,
    radius: p.radius,
    seed: p.seed,
    trees: p.trees.map((t) => ({
      id: t.id,
      kind: t.kind,
      x: r3(t.x),
      y: r3(t.y),
      z: r3(t.z),
      r: r3(t.r),
      H: r3(t.H),
      base: r3(t.base || 0),
      species: t.species,
      hue: r3(t.hue),
      yaw: r3(t.yaw),
      lean: t.lean.map((v) => Math.round(v * 1e5) / 1e5),
      bend: (t.bend || [0, 0]).map(r3),
      ...(t.fig && { fig: true }),
      trunk: t.trunk.id,
    })),
    roots: p.roots.map((r) => ({
      tree: r.tree,
      yaw: r3(r.yaw),
      length: r3(r.length),
      height: r3(r.height),
      thick: r3(r.thick),
    })),
    start: spot(p.start),
    starts: p.starts.map(spot),
    perch: spot(p.perch),
    limbs: p.limbs.length,
    n: all.map((l) => l.pts.length / 4),
    kind: all.map((l) => KINDS.indexOf(l.kind)),
    storey: all.map((l) => l.storey ?? -1),
    tree: all.map((l) => treeAt.get(l.tree) ?? -1),
    parent: p.limbs.map((l) => l.parent ?? -1),
    to: Object.fromEntries(p.limbs.filter((l) => l.to !== undefined).map((l) => [l.id, l.to])),
    sweep: p.limbs.filter((l) => l.sweep).map((l) => l.id),
  };
  let text = JSON.stringify(head);
  while ((text.length + 4) % 2) text += ' ';
  const out = new Uint8Array(4 + text.length + n * 8);
  new DataView(out.buffer).setUint32(0, text.length, true);
  for (let i = 0; i < text.length; i++) out[4 + i] = text.charCodeAt(i);
  rows.forEach((r, c) => out.set(new Uint8Array(r.buffer), 4 + text.length + c * n * 2));
  return out;
}

export async function openCanopy(bytes) {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b)
    bytes = new Uint8Array(
      await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
    );
  const len = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + len))),
    n = head.n.reduce((a, v) => a + v, 0),
    raw = bytes.slice(4 + len),
    rows = [0, 1, 2, 3].map((c) => new Int16Array(raw.buffer, c * n * 2, n)),
    list = [];
  let o = 0;
  head.n.forEach((m, id) => {
    const pts = new Array(m * 4);
    for (let c = 0; c < 4; c++) {
      const k = c < 3 ? FINE : THIN;
      let v = 0,
        step = 0;
      for (let i = 0; i < m; i++) {
        step = i === 1 ? rows[c][o + i] : step + rows[c][o + i];
        v += step;
        if (!i) step = 0;
        pts[i * 4 + c] = v * k;
      }
    }
    o += m;
    const t = head.trees[head.tree[id]];
    list.push({
      id,
      tree: t?.id ?? null,
      kind: KINDS[head.kind[id]],
      storey: head.storey[id],
      parent: head.parent[id] >= 0 ? head.parent[id] : null,
      pts,
    });
  });
  const limbs = list.slice(0, head.limbs);
  for (const id in head.to) limbs[id].to = head.to[id];
  for (const id of head.sweep) limbs[id].sweep = true;
  const trees = head.trees.map((t) => ({ ...t, trunk: limbs[t.trunk] }));
  const { at, radius, seed, roots, start, starts, perch } = head;
  return { at, radius, seed, trees, limbs, roots, start, starts, perch, extra: list.slice(head.limbs) };
}
