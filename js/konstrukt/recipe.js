// A placed structure of the design, as KonstruktJS (vendor/konstruktjs/, MIT, Max Liebscher) wants it: its kind, its path and its
// settings, in the structure's own frame (metres, Y up, the middle where it was placed). Rules only: no page, no meshes; runs in node.
//
//   const lib = await loadKonstrukt()               the library and its studio catalogue, fetched the first time only
//   const r = recipeOf(lib, rec)                    rec: a structure of the design (js/scene-format.js normalizeStructures)
//     → { kind, points, options, length, entry, fields }   entry: the catalogue's line; fields: the settings to show for it
//   presetsOf(lib, kind) → [{ id, label }]          'original' first
//   placed(rec) → { x, z, yaw }                     where its frame stands in the scene (x east, z south; yaw as three.js turns)
//
// The record keeps only what differs from the chosen preset (rec.options), the length of its path (rec.length, null: the preset's)
// and where it stands (rec.at = [x east, y north] in the site's frame, rec.turn in degrees). Every kind's own studio recipe stays
// the starting point, so a design saved today builds the same tomorrow.
import { ROUND } from './menu.js';

let lib = null;
// KonstruktJS itself and its catalogue, loaded once and only when a structure is wanted
export function loadKonstrukt() {
  lib ||= Promise.all([
    import('../../vendor/konstruktjs/index.js'),
    import('../../vendor/konstruktjs/demo/catalog.js'),
    import('../../vendor/konstruktjs/demo/presets.js'),
  ]).then(([K, C, P]) => ({
    ...K,
    catalog: C.catalog,
    example: C.example,
    modelOptions: C.modelOptions,
    visible: C.visible,
    presets: P.presets,
  }));
  return lib;
}
// only the catalogue (names, presets, settings), without the library: for the menu
let cat = null,
  catNow = null;
export function loadCatalogue() {
  cat ||= Promise.all([
    import('../../vendor/konstruktjs/demo/catalog.js'),
    import('../../vendor/konstruktjs/demo/presets.js'),
  ]).then(([C, P]) => (catNow = { catalog: C.catalog, example: C.example, visible: C.visible, presets: P.presets }));
  return cat;
}
// the name the catalogue gives a kind, once it is here (else the kind itself)
export const nameOfKind = (kind) => catNow?.catalog.find((e) => e.kind === kind)?.name || kind;

export const LIMITS = { min: 0.5, max: 60 }; // m: the length of a path (KonstruktJS takes 0.5 to 100)

export const entryOf = (c, kind) => c.catalog.find((e) => e.kind === kind) || null;
export function presetsOf(c, kind) {
  const entry = entryOf(c, kind),
    rows = c.presets[kind] || [];
  const first = rows.find((r) => r[0] === 'original');
  return [
    { id: 'original', label: first ? first[1] : entry?.name || kind },
    ...rows.filter((r) => r[0] !== 'original').map((r) => ({ id: r[0], label: r[1] })),
  ];
}
// how long a path is along its points
export const pathLength = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.z - pts[i].z), 0);

// The studio's example of this kind and preset: points round the middle, the options of every setting. 'original' when the preset
// is not known (a design from a newer KonstruktJS).
function base(c, kind, preset) {
  try {
    return c.example(kind, preset || 'original');
  } catch {
    return c.example(kind, 'original');
  }
}
export function defaultLength(c, kind, preset) {
  return +pathLength(base(c, kind, preset).points).toFixed(2);
}

export function recipeOf(c, rec) {
  const entry = entryOf(c, rec.kind);
  if (!entry) throw new RangeError(`KonstruktJS has no structure "${rec.kind}"`);
  const b = base(c, rec.kind, rec.preset),
    options = { ...b.options, ...(rec.options || {}) },
    L0 = pathLength(b.points),
    round = ROUND.has(rec.kind),
    L = round || !rec.length ? L0 : Math.min(LIMITS.max, Math.max(LIMITS.min, rec.length)),
    k = L0 > 1e-6 ? L / L0 : 1,
    points = b.points.map((p) => ({ x: +(p.x * k).toFixed(4), z: +(p.z * k).toFixed(4) }));
  const fields = entry.fields.filter((f) => c.visible(f, options));
  return {
    kind: rec.kind,
    points,
    options: c.modelOptions ? c.modelOptions({ kind: rec.kind, points, options }) : options,
    raw: options,
    length: +L.toFixed(2),
    round,
    entry,
    fields,
  };
}

// where the structure's own frame stands: its middle on the ground at `at`, turned by `turn` degrees
export function placed(rec) {
  return { x: rec.at[0], z: -rec.at[1], yaw: (((rec.turn || 0) % 360) * Math.PI) / 180 };
}
// from the structure's frame to the scene and back (x, z only; the frame is upright)
export function toScene(P, x, z) {
  const c = Math.cos(P.yaw),
    s = Math.sin(P.yaw);
  return [P.x + x * c + z * s, P.z - x * s + z * c];
}
export function toLocal(P, X, Z) {
  const c = Math.cos(P.yaw),
    s = Math.sin(P.yaw),
    dx = X - P.x,
    dz = Z - P.z;
  return [dx * c - dz * s, dx * s + dz * c];
}

// Builds the structure in its own frame on the ground of the scene: groundAt(x, z) of the scene, y0 = the ground under its middle.
// → { model, r, y0, P, fallback } or throws. When the saved settings do not build here (a slider pushed too far, a stair approach
// that runs into this slope), it tries the preset as it is, the preset at its own length, then the kind's first preset: a design
// always shows something it can stand on, and `fallback` says why it is not as set.
// more: settings for every try, not kept in the design (the detail level: KonstruktJS's 'low' leaves out small members)
export function buildRecord(K, rec, groundAt, more = {}) {
  const P = placed(rec),
    y0 = groundAt(P.x, P.z),
    terrain = (x, z) => {
      const [X, Z] = toScene(P, x, z);
      return groundAt(X, Z) - y0;
    };
  const tries = [
    rec,
    { ...rec, options: {} },
    { ...rec, options: {}, length: null },
    { ...rec, options: {}, length: null, preset: 'original' },
  ];
  let err = null;
  for (const t of tries) {
    try {
      const r = recipeOf(K, t);
      const model = K.buildStructure(r.kind, r.points, { ...r.options, ...more }, terrain);
      return {
        model,
        r,
        y0,
        P,
        fallback: t !== rec ? `Not as set here: ${err?.message} It is drawn as its preset.` : null,
      };
    } catch (e) {
      err ||= e;
    }
  }
  // the ground here is too steep for it (a driveway's tracks, a road): built level, at the height of its middle
  try {
    const r = recipeOf(K, { ...rec, options: {} });
    const model = K.buildStructure(r.kind, r.points, { ...r.options, ...more }, () => 0);
    return { model, r, y0, P, fallback: `Not on this slope: ${err.message} It is built level here.` };
  } catch {
    throw err;
  }
}
