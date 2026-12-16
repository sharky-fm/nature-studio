// Nature Studio scene format: "nature-studio/scene@1" (2026-11-17).
//
// One JSON object per design. A later AI step writes exactly this: it reads the
// site's trees (Tree Finder data) and returns a `components` list. Units are
// metres and degrees. Unknown keys are ignored; missing params get defaults;
// numbers are clamped to the ranges below.
//
// {
//   "format": "nature-studio/scene@1",
//   "name": "Creek hang v1",
//   "site": "hill-wood",                 // a Tree Finder park name
//   "created": "2026-11-17T18:00:00Z", "updated": "…",
//   "settings": { "wood": "oak", "sf": 4 },  // optional model overrides
//   "trees": { "1471": { "dbh_cm": 66 } },    // optional measured values per tree
//   "components": [
//     { "id": "c1", "type": "platform", "trees": ["1471"],
//       "params": { "mount": "tabs", "y": 3.2, "w": 3.2, "l": 3.2, "rotDeg": 0 },
//       "label": "Reading deck", "source": "user" }   // source: user | design-for-me | ai
//   ]
// }
//
// Tree ids are strings: a Tree Finder crown id ("1471") for a modelled tree, or
// "h<crown id>" ("h738") for a trunk found by Tree Finder's hammock-pair scan
// (trunk only: no height, crown or limbs).
// Move mode (added 2026-11-17, additive: a reader that ignores unknown keys still works):
//   "settings": { "gravity": 1 }              // the gravity dial, in Earth g (0.1–3)
//   "runs": [ {                               // recorded runs through the design (max 12)
//     "id": "r1", "name": "Run 1", "created": "…", "gravity": 1, "hz": 15, "duration": 12.4,
//     "used": ["c1", "c2"],                    // components the body stood on, climbed onto or rode
//     "trees": ["1471"],                       // trunks it climbed
//     "stats": { "distance": 31.2, "ascent": 3.4, "maxAboveGround": 3.1, "jumps": 2, "climbs": 1,
//                "mantles": 1, "swings": 1, "letGos": 1, "maxAir": 0.9, "maxSwingDeg": 48,
//                "hardestLanding": 1.2, … },     // hardestLanding = fall speed as an Earth wall height (m)
//     "frames": [ [t, x, y, z, heading, state], …          // 15 per second
//                 [t, x, y, z, heading, 3, hx, hy, hz] ]   // on a rope: + the hands
//   } ]
//   t seconds from the start; x, y, z metres in Tree Finder's site-local frame (x east,
//   y north, z = elevation, the same frame as park.json), the FEET point; heading =
//   compass bearing in degrees; state 0 ground, 1 air, 2 climb, 3 swing, 4 on a line.
//
// Parkour game (added 2026-11-17 evening, additive like the Move keys):
//   "obstacles": [ {                          // things to move over, onto and under (max 200)
//     "id": "o1", "kind": "log",               // log | boulder | stump | branch
//     "at": [x, y],                            // site-local metres (x east, y north); it sits on the terrain
//     "params": { "length": 4, "diam": 0.5, "heading": 90 },   // per kind, see OBSTACLES below
//     "source": "user" } ]                     // user | demo | generated
//   "course": {                               // one course per design
//     "start": { "at": [x, y], "heading": 90 },   // heading = compass bearing it faces (aimed at the first gate)
//     "checkpoints": [ { "at": [x, y] } ],     // passed in order (optional, max 20)
//     "finish": { "at": [x, y] },
//     "source": "user",                        // user | generated ("Make me a course") | demo
//     "best": [ <run>, … ] }                   // the 3 fastest finished runs, same shape as a Move run plus
//        "time": 31.4, "splits": [9.1, 20.3], "flow": { "score": 820, "maxChain": 6, "moves": { "vault": 2, … } }
//   Run frames gain state codes 5 vault, 6 mantle, 7 roll, 8 crawl, 9 balance, 10 stun (hard landing), 11 slide.
//
// Limb indices (`limb`) count the tree's limbs in Nature Studio's model: the
// first ones are the limbs Tree Finder detected, in its order; the rest are
// modelled guesses (shown grey in the scene).

export const FORMAT = 'nature-studio/scene@1';

// type → { trees: [min,max], icon, title, params: {key: spec} }
// spec: {def, min, max, step, unit, label} for numbers; {def, options, label} for choices.
export const TYPES = {
  platform: {
    icon: '🟫',
    title: 'Treehouse platform',
    trees: [1, 1],
    params: {
      mount: { def: 'tabs', options: { tabs: 'bolted (4 TABs)', hung: 'hung from limbs, no bolts' }, label: 'Mount' },
      y: { def: 3.2, min: 1.5, max: 14, step: 0.1, unit: 'm', label: 'Height' },
      w: { def: 3.2, min: 1.5, max: 6, step: 0.1, unit: 'm', label: 'Width' },
      l: { def: 3.2, min: 1.5, max: 6, step: 0.1, unit: 'm', label: 'Length' },
      rotDeg: { def: 0, min: 0, max: 180, step: 5, unit: '°', label: 'Turn' },
    },
  },
  deck: {
    icon: '🪵',
    title: 'Floor / deck between two trees',
    trees: [2, 2],
    params: {
      y: { def: 3, min: 1.5, max: 10, step: 0.1, unit: 'm', label: 'Height' },
      w: { def: 2.4, min: 1.2, max: 4, step: 0.1, unit: 'm', label: 'Width' },
    },
  },
  net: {
    icon: '🕸',
    title: 'Net',
    trees: [2, 2],
    params: {
      y: { def: 3, min: 1, max: 12, step: 0.1, unit: 'm', label: 'Height' },
      width: { def: 3, min: 1.5, max: 5, step: 0.1, unit: 'm', label: 'Width' },
      sagPct: { def: 10, min: 4, max: 20, step: 1, unit: '%', label: 'Sag' },
      people: { def: 3, min: 1, max: 5, step: 1, unit: '', label: 'People' },
    },
  },
  hammock: {
    icon: '🛏',
    title: 'Hammock',
    trees: [1, 2],
    params: {
      mode: { def: 'two', options: { two: 'between two trunks', limb: 'from one limb' }, label: 'Hang' },
      y: { def: 1.8, min: 1.2, max: 3, step: 0.1, unit: 'm', label: 'Strap height' },
      limb: { def: 0, limb: true, label: 'Limb' },
    },
  },
  swing: {
    icon: '🪢',
    title: 'Rope swing',
    trees: [1, 1],
    params: {
      limb: { def: 0, limb: true, label: 'Limb' },
      f: { def: 0.6, min: 0.1, max: 0.85, step: 0.01, unit: '', label: 'Along the limb' },
      rope: { def: 4, min: 1.5, max: 14, step: 0.1, unit: 'm', label: 'Rope length' },
      dir: {
        def: 'across',
        options: { across: 'across the limb', 'across-rev': 'across, other way', along: 'along the limb' },
        label: 'Swing',
      },
      startDeg: { def: 45, min: 10, max: 75, step: 1, unit: '°', label: 'Start angle' },
      releaseDeg: { def: 25, min: 0, max: 70, step: 1, unit: '°', label: 'Let go at' },
      massKg: { def: 80, min: 30, max: 120, step: 1, unit: 'kg', label: 'Rider' },
    },
  },
  bridge: {
    icon: '🌉',
    title: 'Line / rope bridge',
    trees: [2, 2],
    params: {
      y: { def: 3, min: 1, max: 14, step: 0.1, unit: 'm', label: 'Height' },
      sagPct: { def: 4, min: 1, max: 12, step: 0.5, unit: '%', label: 'Sag' },
    },
  },
  portaledge: {
    icon: '⛺',
    title: 'Portaledge',
    trees: [1, 1],
    params: {
      limb: { def: 0, limb: true, label: 'Limb' },
      f: { def: 0.3, min: 0.1, max: 0.85, step: 0.01, unit: '', label: 'Along the limb' },
    },
  },
  cabin: {
    icon: '🛖',
    title: 'Tiny cabin',
    trees: [1, 2],
    params: {
      y: { def: 3, min: 2, max: 8, step: 0.1, unit: 'm', label: 'Height' },
      w: { def: 3.6, min: 2.4, max: 5, step: 0.1, unit: 'm', label: 'Width' },
      l: { def: 3.6, min: 2.4, max: 5, step: 0.1, unit: 'm', label: 'Length' },
      rotDeg: { def: 0, min: 0, max: 180, step: 5, unit: '°', label: 'Turn' },
    },
  },
};

// Parkour obstacles (2026-11-17): kind → { icon, title, short, params, presets }
export const OBSTACLES = {
  log: {
    icon: '🪵',
    title: 'Fallen log',
    short: 'Log',
    params: {
      length: { def: 4, min: 1.5, max: 12, step: 0.5, unit: 'm', label: 'Length' },
      diam: { def: 0.5, min: 0.25, max: 1, step: 0.05, unit: 'm', label: 'Thickness' },
      heading: { def: 0, min: 0, max: 179, step: 1, unit: '°', label: 'Lies toward' },
    },
    presets: { Short: { length: 2.5 }, Medium: { length: 4 }, Long: { length: 7 }, Giant: { length: 10, diam: 0.8 } },
  },
  boulder: {
    icon: '🪨',
    title: 'Boulder',
    short: 'Boulder',
    params: {
      h: { def: 1.4, min: 0.4, max: 3, step: 0.1, unit: 'm', label: 'Height' },
    },
    presets: { Small: { h: 0.8 }, Medium: { h: 1.4 }, Big: { h: 2.2 } },
  },
  stump: {
    icon: '🪓',
    title: 'Stump',
    short: 'Stump',
    params: {
      h: { def: 0.5, min: 0.25, max: 1.4, step: 0.05, unit: 'm', label: 'Height' },
      diam: { def: 0.7, min: 0.35, max: 1.4, step: 0.05, unit: 'm', label: 'Width' },
    },
    presets: { Low: { h: 0.4 }, Mid: { h: 0.6 }, Tall: { h: 1.0 } },
  },
  branch: {
    icon: '🌿',
    title: 'Low branch (crawl under)',
    short: 'Branch',
    params: {
      length: { def: 4, min: 2, max: 8, step: 0.5, unit: 'm', label: 'Length' },
      h: { def: 0.95, min: 0.75, max: 1.4, step: 0.05, unit: 'm', label: 'Height' },
      heading: { def: 0, min: 0, max: 179, step: 1, unit: '°', label: 'Lies toward' },
    },
    presets: { Low: { h: 0.8 }, Mid: { h: 0.95 }, High: { h: 1.2 } },
  },
};

export const RUN_STATES = [
  'ground',
  'air',
  'climb',
  'swing',
  'line',
  'vault',
  'mantle',
  'roll',
  'crawl',
  'balance',
  'stun',
  'slide',
];
const num = (v, a, b, d) => {
  v = +v;
  return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d;
};
// Validate recorded runs (Move mode); bad ones are dropped with a message.
export function normalizeRuns(raw, errors = []) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    errors.push('runs is not a list; ignored');
    return [];
  }
  const out = [];
  raw.forEach((r, n) => {
    const frames =
      r && Array.isArray(r.frames)
        ? r.frames
            .filter((f) => Array.isArray(f) && (f.length === 6 || f.length === 9) && f.every((v) => Number.isFinite(v)))
            .slice(0, 15 * 200)
        : [];
    if (frames.length < 2) {
      errors.push(`run ${n + 1}: no usable frames; dropped`);
      return;
    }
    const stats = {};
    for (const [k, v] of Object.entries(r.stats && typeof r.stats === 'object' ? r.stats : {}))
      if (Number.isFinite(+v)) stats[k] = +v;
    const run = {
      id: String(r.id || 'r' + (n + 1)),
      name: String(r.name || `Run ${n + 1}`).slice(0, 60),
      created: String(r.created || ''),
      gravity: num(r.gravity, 0.1, 3, 1),
      hz: num(r.hz, 1, 60, 15),
      duration: frames[frames.length - 1][0],
      used: Array.isArray(r.used) ? r.used.map(String).slice(0, 50) : [],
      trees: Array.isArray(r.trees) ? r.trees.map(String).slice(0, 50) : [],
      stats,
      frames,
    };
    if (Number.isFinite(+r.time) && +r.time > 0) run.time = +r.time; // a finished course run (parkour)
    if (Array.isArray(r.splits))
      run.splits = r.splits
        .filter((v) => Number.isFinite(+v))
        .map(Number)
        .slice(0, 21);
    if (r.flow && typeof r.flow === 'object') {
      const m = {};
      for (const [k, v] of Object.entries(r.flow.moves || {})) if (Number.isFinite(+v)) m[String(k).slice(0, 20)] = +v;
      run.flow = { score: num(r.flow.score, 0, 1e7, 0), maxChain: num(r.flow.maxChain, 0, 1e4, 0), moves: m };
    }
    out.push(run);
  });
  const seen = new Set();
  for (const r of out) {
    while (seen.has(r.id)) r.id += '_';
    seen.add(r.id);
  }
  return out.slice(-12);
}

export function newScene(site, name = 'Untitled design') {
  const now = new Date().toISOString();
  return { format: FORMAT, name, site, created: now, updated: now, settings: {}, trees: {}, components: [] };
}

const XY = (a) =>
  Array.isArray(a) && a.length >= 2 && Number.isFinite(+a[0]) && Number.isFinite(+a[1])
    ? [+(+a[0]).toFixed(2), +(+a[1]).toFixed(2)]
    : null;
export function normalizeObstacles(raw, errors = []) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    errors.push('obstacles is not a list; ignored');
    return [];
  }
  const out = [];
  raw.slice(0, 200).forEach((o, n) => {
    const T = OBSTACLES[o && o.kind];
    if (!T) {
      errors.push(`obstacle ${n + 1}: unknown kind "${o && o.kind}"`);
      return;
    }
    const at = XY(o.at);
    if (!at) {
      errors.push(`obstacle ${n + 1} (${o.kind}): "at" must be [x, y] in metres`);
      return;
    }
    out.push({
      id: String(o.id || 'o' + (n + 1)),
      kind: o.kind,
      at,
      params: normalizeSpec(T.params, o.params || {}),
      source: ['user', 'demo', 'generated'].includes(o.source) ? o.source : 'user',
    });
  });
  const seen = new Set();
  for (const o of out) {
    while (seen.has(o.id)) o.id += '_';
    seen.add(o.id);
  }
  return out;
}
export function normalizeCourse(raw, errors = []) {
  if (raw == null) return null;
  if (typeof raw !== 'object') {
    errors.push('course is not an object; ignored');
    return null;
  }
  const c = {
    start: null,
    checkpoints: [],
    finish: null,
    source: ['user', 'generated', 'demo'].includes(raw.source) ? raw.source : 'user',
    best: [],
  };
  if (raw.start) {
    const at = XY(raw.start.at);
    if (at) c.start = { at, heading: num(raw.start.heading, 0, 360, 0) % 360 };
    else errors.push('course start: bad "at"; dropped');
  }
  if (raw.finish) {
    const at = XY(raw.finish.at);
    if (at) c.finish = { at };
    else errors.push('course finish: bad "at"; dropped');
  }
  for (const [k, cp] of (Array.isArray(raw.checkpoints) ? raw.checkpoints : []).slice(0, 20).entries()) {
    const at = XY(cp && cp.at);
    if (at) c.checkpoints.push({ at });
    else errors.push(`course checkpoint ${k + 1}: bad "at"; dropped`);
  }
  c.best = normalizeRuns(raw.best, errors)
    .filter((r) => r.time > 0)
    .sort((a, b) => a.time - b.time)
    .slice(0, 3);
  return c;
}

function normalizeSpec(spec, params) {
  const out = {};
  for (const [k, s] of Object.entries(spec)) {
    let v = params[k];
    if (s.options) v = Object.prototype.hasOwnProperty.call(s.options, v) ? v : s.def;
    else if (s.limb) v = Number.isInteger(+v) && +v >= 0 ? +v : s.def;
    else {
      v = Number.isFinite(+v) && v !== null && v !== '' ? +v : s.def;
      v = Math.min(s.max, Math.max(s.min, v));
    }
    out[k] = v;
  }
  return out;
}
export const normalizeObstacleParams = (kind, params = {}) => normalizeSpec(OBSTACLES[kind].params, params);

export function normalizeParams(type, params = {}) {
  const T = TYPES[type],
    out = {};
  for (const [k, s] of Object.entries(T.params)) {
    let v = params[k];
    if (s.options) v = Object.prototype.hasOwnProperty.call(s.options, v) ? v : s.def;
    else if (s.limb) v = Number.isInteger(+v) && +v >= 0 ? +v : s.def;
    else {
      v = Number.isFinite(+v) && v !== null && v !== '' ? +v : s.def;
      v = Math.min(s.max, Math.max(s.min, v));
    }
    out[k] = v;
  }
  return out;
}

// Validate + normalise a scene; returns {scene, errors[]} (errors are per dropped component).
export function normalizeScene(raw, knownTreeIds) {
  const errors = [];
  if (!raw || typeof raw !== 'object') return { scene: null, errors: ['not a JSON object'] };
  if (raw.format && raw.format !== FORMAT) errors.push(`format "${raw.format}" is not ${FORMAT}; reading it anyway`);
  const s = newScene(String(raw.site || ''), String(raw.name || 'Imported design'));
  s.created = raw.created || s.created;
  s.updated = raw.updated || s.updated;
  s.settings = typeof raw.settings === 'object' && raw.settings ? { ...raw.settings } : {};
  if ('gravity' in s.settings) {
    const g = num(s.settings.gravity, 0.1, 3, null);
    if (g == null) delete s.settings.gravity;
    else s.settings.gravity = g;
  }
  const runs = normalizeRuns(raw.runs, errors);
  if (runs.length) s.runs = runs;
  const obs = normalizeObstacles(raw.obstacles, errors);
  if (obs.length) s.obstacles = obs;
  const course = normalizeCourse(raw.course, errors);
  if (course) s.course = course;
  s.trees = {};
  for (const [id, v] of Object.entries(raw.trees || {}))
    if (v && Number.isFinite(+v.dbh_cm) && +v.dbh_cm > 5 && +v.dbh_cm < 300)
      s.trees[String(id)] = { dbh_cm: +v.dbh_cm };
  let n = 0;
  for (const c of Array.isArray(raw.components) ? raw.components : []) {
    n++;
    const T = TYPES[c && c.type];
    if (!T) {
      errors.push(`component ${n}: unknown type "${c && c.type}"`);
      continue;
    }
    const trees = (Array.isArray(c.trees) ? c.trees : []).map(String);
    if (trees.length < T.trees[0] || trees.length > T.trees[1]) {
      errors.push(
        `component ${n} (${c.type}): needs ${T.trees[0]}${T.trees[1] > T.trees[0] ? '–' + T.trees[1] : ''} tree(s), got ${trees.length}`,
      );
      continue;
    }
    if (knownTreeIds) {
      const bad = trees.filter((t) => !knownTreeIds.has(t));
      if (bad.length) {
        errors.push(`component ${n} (${c.type}): tree ${bad.join(', ')} is not on this site`);
        continue;
      }
    }
    if (trees.length === 2 && trees[0] === trees[1]) {
      errors.push(`component ${n}: the same tree twice`);
      continue;
    }
    s.components.push({
      id: String(c.id || 'c' + n),
      type: c.type,
      trees,
      params: normalizeParams(c.type, c.params || {}),
      label: c.label ? String(c.label).slice(0, 80) : '',
      source: ['user', 'design-for-me', 'ai'].includes(c.source) ? c.source : 'user',
    });
  }
  const seen = new Set();
  for (const c of s.components) {
    while (seen.has(c.id)) c.id += '_';
    seen.add(c.id);
  }
  return { scene: s, errors };
}
