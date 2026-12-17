// The trails of a real place, laid on its ground: packed earth, gravel, stone where they climb steeply, wooden decks where they cross
// water. Their lines come from a file that may not be passed on (a city's park data, all rights reserved), so it is not in git: it
// stands under assets/private/places/<site>/paths.json where tools/places/real/trails.py wrote it on this machine, and a copy without
// it simply has no trails drawn. Format: tools/places/real/trails.py.
//
//   const p = await loadPaths(siteName)      → null, or { group, count, km, credit, on(x, z), solids(), dispose() }
//   p.on(x, z)        is that spot on a trail (nothing grows there: js/world/real/index.js tells the forest floor)
//   p.solids()        the bridge decks as things a body meets on foot (js/move/solids.js block): one walks over the creek on them
import * as THREE from 'three';
import { newMat } from '../../render/materials.js';
import { block } from '../../move/solids.js';

const lin = (r, g, b) => [r, g, b].map((v) => Math.pow(v, 2.2)); // written as one sees them (sRGB), used as light is (linear)
const SURFACE = {
  drive: lin(0.62, 0.57, 0.47), // the gravel road
  hard: lin(0.56, 0.52, 0.45),
  soft: lin(0.42, 0.33, 0.24), // packed earth
  stone: lin(0.48, 0.47, 0.44), // steps and rock where the trail climbs hard
  deck: lin(0.32, 0.24, 0.17), // weathered boards
};
const hash = (a, b) => {
  const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

export async function loadPaths(site) {
  let doc;
  try {
    const r = await fetch(`assets/private/places/${encodeURIComponent(site)}/paths.json`);
    if (!r.ok) return null;
    doc = await r.json();
  } catch {
    return null;
  }
  const pos = [],
    col = [],
    idx = [],
    bare = new Set(), // the metre squares a trail covers
    decks = []; // [x, y, z, ...] of each stretch on a bridge, and its width
  const sq = (x, z) => (Math.floor(x) + 32768) * 65536 + Math.floor(z) + 32768;
  let km = 0;
  for (const P of doc.paths) {
    const p = P.p,
      n = p.length / 3,
      half = P.w / 2;
    for (let k = 0; k < n; k++) {
      const a = Math.max(0, k - 1),
        b = Math.min(n - 1, k + 1);
      let dx = p[b * 3] - p[a * 3],
        dz = p[b * 3 + 2] - p[a * 3 + 2];
      const L = Math.hypot(dx, dz) || 1;
      dx /= L;
      dz /= L;
      const rise = Math.abs(p[b * 3 + 1] - p[a * 3 + 1]) / L,
        deck = P.b[k] === 1,
        base = deck
          ? SURFACE.deck
          : rise > 0.36
            ? SURFACE.stone
            : P.k === 'drive'
              ? SURFACE.drive
              : SURFACE[P.s] || SURFACE.soft,
        x = p[k * 3],
        y = p[k * 3 + 1] + (deck ? 0 : 0.07),
        z = p[k * 3 + 2];
      const o = pos.length / 3;
      for (const s of [-1, 1]) {
        const j = 0.88 + 0.24 * hash(x + s, z), // a little unevenness, a few shades
          step = rise > 0.36 && !deck ? 0.82 + 0.3 * (Math.floor(k * 1.3) % 2) : 1; // the steps' edges
        pos.push(x - dz * half * s, y, z + dx * half * s);
        col.push(base[0] * j * step, base[1] * j * step, base[2] * j * step);
      }
      if (k) idx.push(o - 2, o, o - 1, o - 1, o, o + 1);
      for (let a = -half - 0.3; a <= half + 0.3; a += 0.5) bare.add(sq(x - dz * a, z + dx * a)); // and a little past its edge
      if (deck) {
        if (!P.b[k - 1] || !decks.length || decks[decks.length - 1].end) decks.push({ w: P.w, p: [] });
        decks[decks.length - 1].p.push(x, y, z);
        if (P.b[k + 1] !== 1) decks[decks.length - 1].end = true;
      }
      if (k) km += Math.hypot(p[k * 3] - p[k * 3 - 3], p[k * 3 + 2] - p[k * 3 - 1]) / 1000;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = newMat('terrain', {
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'trails';
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.name = 'trails';
  group.add(mesh);
  // a deck as blocks of up to 8 m each: its outline a box along the trail, its top the deck, 0.35 m thick
  let solid = null;
  const solids = () =>
    (solid ??= decks.flatMap((D, n) => {
      const out = [],
        p = D.p,
        m = p.length / 3,
        h = Math.max(1.2, D.w / 2);
      for (let a = 0; a < m - 1; a += 4) {
        const b = Math.min(m - 1, a + 4),
          [x0, y0, z0] = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]],
          [x1, y1, z1] = [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]],
          L = Math.hypot(x1 - x0, z1 - z0) || 1,
          ux = (x1 - x0) / L,
          uz = (z1 - z0) / L,
          nx = -uz * h,
          nz = ux * h,
          o = [x0 + nx, z0 + nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz, x0 - nx, z0 - nz],
          top = [y0, y1, y1, y0],
          r = [o[0], y0, o[1], o[2], y1, o[3], o[4], y1, o[5], o[0], y0, o[1], o[4], y1, o[5], o[6], y0, o[7]];
        out.push(block(`deck${n}_${a}`, o, Math.min(y0, y1) - 0.35, top, r));
      }
      return out;
    }));
  return {
    group,
    on: (x, z) => bare.has(sq(x, z)),
    solids,
    decks: decks.length,
    count: doc.paths.length,
    km: +km.toFixed(1),
    credit: doc.credit,
    marks: doc.marks || [],
    dispose() {
      g.dispose();
      m.dispose();
    },
  };
}
