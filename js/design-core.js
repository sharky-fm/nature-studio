// Nature Studio's design logic with no screen (2026-11-17, "Eco designs it" job).
// The page (js/app.js) and the command line (tools/ns.mjs) both use THIS file, so an
// agent working from a shell sees exactly the scores the page shows: one model of the
// world, not two. Moved out of app.js unchanged (site sampling, tree records, tree
// models, evaluating an item, auto params, the ✨ generators' mapping); only the globals
// became arguments (site, design).
import * as THREE from 'three';
import * as TH from './th-model.js';
import { runSwing, swingVerdict } from './swing.js';
import { TYPES, normalizeParams } from './scene-format.js';
import { hostOf, isFloor, nearestEdge, wayOf } from './treehouse/ways.js';
import { walkables } from './move/design-world.js';
import { cableOf, cableVerdict, tarzanGeo, tarzanOption, zipEnds, zipOption } from './treehouse/zipline.js';

export const V = (x, y, z) => new THREE.Vector3(x, z, -y); // data (x east, y north, z up) → three (X east, Y up, Z south)
export const hashStr = (s) => {
  let h = 2166136261;
  for (const c of String(s)) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
const deg = (r) => (r * 180) / Math.PI,
  rad = (d) => (d * Math.PI) / 180;
const clamp = TH.clamp;
const b64i16 = (s) => {
  const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return new Int16Array(b.buffer);
};

// ------------------------------------------------------------------ the site
export function terrainSampler(park) {
  const q = park.q,
    T = park.terrain,
    zq = b64i16(T.z),
    nx = T.nx,
    ny = T.ny;
  const zAt = (c, r) => zq[clamp(r, 0, ny - 1) * nx + clamp(c, 0, nx - 1)] * q;
  const terrainH = (x, y) => {
    // data-local metres → ground height (bilinear)
    const fc = (x - T.x0) / T.step,
      fr = (T.y_top - y) / T.step,
      c = Math.floor(fc),
      r = Math.floor(fr),
      u = fc - c,
      v = fr - r;
    return (
      zAt(c, r) * (1 - u) * (1 - v) +
      zAt(c + 1, r) * u * (1 - v) +
      zAt(c, r + 1) * (1 - u) * v +
      zAt(c + 1, r + 1) * u * v
    );
  };
  // the same in three's frame, in one piece: Move mode asks it thousands of times a second (tests/move-solid.test.mjs: equal to the last bit)
  const { x0, y_top: top, step } = T,
    groundAtWorld = (X, Z) => {
      const fc = (X - x0) / step,
        fr = (top - -Z) / step,
        c = Math.floor(fc),
        r = Math.floor(fr),
        u = fc - c,
        v = fr - r,
        a = Math.max(0, Math.min(nx - 1, c)),
        b = Math.max(0, Math.min(nx - 1, c + 1)),
        i = Math.max(0, Math.min(ny - 1, r)) * nx,
        j = Math.max(0, Math.min(ny - 1, r + 1)) * nx;
      return (
        zq[i + a] * q * (1 - u) * (1 - v) +
        zq[i + b] * q * u * (1 - v) +
        zq[j + a] * q * (1 - u) * v +
        zq[j + b] * q * u * v
      );
    };
  return {
    zq,
    terrainH,
    groundAtWorld,
    extent: { w: nx * T.step, h: ny * T.step },
    bounds: { x0: T.x0, x1: T.x0 + (nx - 1) * T.step, z0: -T.y_top, z1: -(T.y_top - (ny - 1) * T.step) }, // three coords
  };
}

// tree records (no drawing): Tree Finder's modelled trees + the hammock-pair trunks
export function addTreeRecords(site, sw) {
  const o = site.origin;
  for (const t of sw.trees) {
    const lx = t.trunk.x - o[0],
      ly = t.trunk.y - o[1];
    const rec = {
      id: String(t.id),
      kind: 'scan',
      rank: t.rank,
      tf: t,
      lx,
      ly,
      pos: V(lx, ly, site.terrainH(lx, ly)),
      H: t.height_m,
      cw: t.crown_diam_m,
      cb: t.crown_base_m || 5,
      dbhCm: t.dbh_cm || TH.dbhFromCrown(t.crown_diam_m) * 100,
      dbhSrc: t.dbh_source || 'allometry from the crown',
      species: t.species,
      slope: t.slope_deg,
    };
    site.trees.set(rec.id, rec);
  }
  site.hammocks = [];
  for (const h of sw.hammocks || []) {
    const ids = h.trunks.map((tr) => {
      const id = site.trees.has(String(tr.crown_id)) ? String(tr.crown_id) : 'h' + tr.crown_id;
      if (!site.trees.has(id)) {
        const lx = tr.local[0],
          ly = tr.local[1];
        site.trees.set(id, {
          id,
          kind: 'trunk',
          rank: null,
          tf: tr,
          lx,
          ly,
          pos: V(lx, ly, site.terrainH(lx, ly)),
          H: 16,
          cw: 9,
          cb: 6,
          dbhCm: tr.dbh_cm || 30,
          dbhSrc: 'Tree Finder hammock-pair scan (trunk only)',
          species: tr.species,
          slope: h.slope_deg,
          hamRank: h.rank,
        });
      }
      return id;
    });
    site.hammocks.push({ ...h, ids });
  }
}

// a whole site from Tree Finder's park.json + swing-trees.json (what the CLI uses)
export function siteFromData(name, park, sw, list = []) {
  const site = {
    list,
    name,
    title: (list.find((p) => p.name === name) || {}).title || park.title,
    park,
    sw,
    origin: park.origin,
    trees: new Map(),
  };
  Object.assign(site, terrainSampler(park));
  addTreeRecords(site, sw);
  return site;
}

// ------------------------------------------------------------------ trees
const WOOD_RE = [
  ['oak', /oak|quercus/i],
  ['beech', /beech|fagus/i],
  ['poplar', /poplar|liriodendron/i],
];
export function woodFor(rec) {
  for (const [k, re] of WOOD_RE) if (rec.species && re.test(rec.species)) return { wood: k, fromSpecies: true };
  return { wood: TH.settings.wood, fromSpecies: false };
}
export function dbhOf(rec, design) {
  const m = design?.trees?.[rec.id]?.dbh_cm;
  return m
    ? { cm: m, src: 'measured (your number)', measured: true }
    : { cm: rec.dbhCm, src: rec.dbhSrc, measured: false };
}
export function modelOf(rec, design) {
  const dbh = dbhOf(rec, design),
    w = woodFor(rec),
    key = `${dbh.cm}|${w.wood}`;
  if (rec.model && rec.modelKey === key) return rec.model;
  const lim = rec.kind === 'scan' ? rec.tf.limbs || [] : [];
  const hints = TH.limbHintsFromTreeFinder(lim);
  const spec = {
    form: w.wood,
    wood: w.wood,
    H: rec.H,
    cb: clamp(rec.cb, 2, rec.H * 0.6),
    cw: rec.cw,
    dbh: dbh.cm / 100,
    limbHints: hints,
    pos: rec.pos.clone(),
    noLimbs: rec.kind === 'trunk',
  };
  rec.model = TH.makeTreeModel(spec, (hashStr(rec.id) % 100000) + 7);
  rec.modelKey = key;
  return rec.model;
}
export function applySettings(design) {
  const s = design.settings || {};
  TH.settings.wood = ['oak', 'beech', 'poplar'].includes(s.wood) ? s.wood : TH.DEFAULT_SETTINGS.wood;
  TH.settings.sf = Number.isFinite(+s.sf) && +s.sf >= 2 && +s.sf <= 8 ? +s.sf : TH.DEFAULT_SETTINGS.sf;
}
export function nearestNeighbour(site, id, min = 0, max = 20) {
  const a = site.trees.get(id);
  let best = null;
  for (const r of site.trees.values()) {
    if (r.id === id) continue;
    const d = Math.hypot(r.lx - a.lx, r.ly - a.ly);
    if (d >= min && d <= max && (!best || d < best.d)) best = { r, d };
  }
  return best;
}

// ------------------------------------------------------------------ evaluate one item (the page's referee)
export function evalComp(site, design, c) {
  const recs = c.trees.map((id) => site.trees.get(id));
  if (recs.some((r) => !r)) return { error: 'a tree of this item is not on this site' };
  if (TYPES[c.type]?.way) return evalWay(site, design, c, recs);
  const A = modelOf(recs[0], design),
    B = recs[1] ? modelOf(recs[1], design) : null;
  TH.linkPartner(A, B);
  const p = c.params;
  let o;
  switch (c.type) {
    case 'platform':
      o =
        p.mount === 'hung'
          ? TH.genSuspended(A, B, { y: p.y, w: p.w, l: p.l, rot: rad(p.rotDeg) })
          : TH.genTabDeck(A, B, { y: p.y, w: p.w, l: p.l, rot: rad(p.rotDeg) });
      break;
    case 'deck':
      o = TH.genTwoTree(A, B, { y: p.y, w: p.w, force: true });
      break;
    case 'net':
      o = TH.genNet(A, B, { y: p.y, width: p.width, sagPct: p.sagPct, people: p.people });
      break;
    case 'hammock':
      o =
        p.mode === 'two'
          ? TH.genHammock(A, B, { mode: 'two', y: p.y })
          : TH.genHammock(A, null, { mode: 'limb', limb: p.limb });
      break;
    case 'swing':
      o = TH.genSwing(A, B, { limb: p.limb, f: p.f, massKg: p.massKg });
      break;
    case 'bridge':
      o = TH.genBridge(A, B, { y: p.y, sagPct: p.sagPct, force: true });
      break;
    case 'portaledge':
      o = TH.genPortaledge(A, B, { limb: p.limb, f: p.f });
      break;
    case 'cabin':
      o = TH.genCabin(A, B, { y: p.y, w: p.w, l: p.l, rot: rad(p.rotDeg), twoTree: !!B, force: true });
      break;
    case 'zipline': {
      const [P1, P2] = zipEnds(A, B, p);
      o = zipOption(A, B, p, P1, P2);
      break;
    }
    case 'tarzan': {
      const geo = tarzanGeo(A, B, p, site.groundAtWorld);
      o = tarzanOption(A, B, p, geo);
      o.geo = geo;
      break;
    }
  }
  if (!o.nofit) TH.scoreOption(o, A);
  const ev = { o, A, B, recs };
  if (c.type === 'swing' && !o.nofit) ev.swing = evalSwing(site, c, A, o);
  if (c.type === 'zipline') {
    const [P1, P2] = zipEnds(A, B, p);
    ev.zip = cableOf(P1, P2, p.sagPct); // what js/move/zip.js rides
  }
  if (c.type === 'tarzan') {
    const geo = o.geo,
      res = runSwing(geo, { rope: p.rope, startDeg: 40, releaseDeg: 30, massKg: p.massKg });
    ev.swing = { geo, res, verdict: cableVerdict(res, p.massKg), tarzan: true };
  }
  return ev;
}
// ------------------------------------------------------------------ ways up and down (js/treehouse/ways.js has their geometry)
// What each costs the tree and the builder, roughly: they stand on the ground (no bolt in the tree), so the score is about
// the root zone they stand in and the shade they make. cost in USD, setup in minutes, staging = trampled ground in m².
const WAY_BUILD = {
  ladder: (w) => ({
    stagingM2: 2,
    buildDays: 0.5,
    weightKg: 10 + 6 * w.rise,
    cost: [60 + 25 * w.rise, 160 + 50 * w.rise],
    setupMin: 150,
    opaqueM2: 0.2,
  }),
  rope: (w) => ({
    stagingM2: 0.5,
    buildDays: 0.2,
    weightKg: 2 + 2 * w.rise,
    cost: [40 + 15 * w.rise, 120 + 30 * w.rise],
    setupMin: 40,
    opaqueM2: 0.05,
    temporary: true,
  }),
  pole: (w) => ({
    stagingM2: 1.5,
    buildDays: 0.5,
    weightKg: 8 + 4 * w.rise,
    cost: [150 + 30 * w.rise, 400 + 60 * w.rise],
    setupMin: 240,
    opaqueM2: 0.1,
  }),
  straight: (w) => ({
    stagingM2: 3 + 1.5 * w.look.run,
    buildDays: 2,
    weightKg: 40 * w.look.run,
    cost: [300 + 140 * w.look.run, 900 + 300 * w.look.run],
    setupMin: 16 * 60,
    opaqueM2: 0.9 * w.look.run,
  }),
  spiral: (w) => ({
    stagingM2: 7,
    buildDays: 3,
    weightKg: 70 * w.rise,
    cost: [1200 + 400 * w.rise, 3200 + 900 * w.rise],
    setupMin: 24 * 60,
    opaqueM2: 3.1,
  }),
  slide: (w) => ({
    stagingM2: 2 + 1.2 * w.look.L,
    buildDays: 1,
    weightKg: 50 + 14 * w.look.L,
    cost: [500 + 120 * w.look.L, 1500 + 260 * w.look.L],
    setupMin: 6 * 60,
    opaqueM2: 0.6 * w.look.L,
  }),
};
const WHAT = {
  ladder: (w) => (w.style === 'net' ? 'Cargo net' : w.style === 'rope' ? 'Rope ladder' : 'Wooden ladder'),
  stair: (w) => (w.style === 'straight' ? 'Straight stair' : 'Spiral stair'),
  slide: () => 'Slide',
  pole: () => 'Fire pole',
};
function evalWay(site, design, c, recs) {
  const A = modelOf(recs[0], design),
    host = hostOf(design, c),
    name = WHAT[c.type]({ style: c.params.style }),
    no = (why, more = {}) => ({ o: { kind: c.type, name, nofit: true, why }, A, B: null, recs, ...more });
  if (!host) return no('it needs a platform, floor or cabin on this tree to stand at: place one first');
  const keep = [...new Set([...host.trees, ...c.trees])].map((id) => site.trees.get(id)).filter(Boolean),
    models = keep.map((r) => modelOf(r, design)),
    was = models.map((m) => m.spec.partner),
    hev = evalComp(site, design, host);
  models.forEach((m, i) => (m.spec.partner = was[i])); // the host's own evaluation leaves its trees as they were
  if (hev.error || hev.o.nofit) return no(`its floor (${host.id}) does not fit yet`, { host: host.id });
  const floor = walkables(host, hev)[0],
    net = c.type === 'ladder' && c.params.style === 'net',
    way = wayOf({ ...c, on: host.id }, floor, net ? floorsBelow(site, design, host, floor.y) : site.groundAtWorld);
  way.gate.host = host.id;
  if (way.why) return no(way.why, { host: host.id });
  const kind =
      c.type === 'ladder'
        ? c.params.style !== 'wood'
          ? 'rope'
          : 'ladder'
        : c.type === 'stair'
          ? c.params.style
          : c.type,
    b = WAY_BUILD[kind](way),
    o = {
      kind: c.type,
      name,
      sub: `${name} from ${TH.fmt(way.rise)} m up to ${way.onto ? 'the floor ' + way.onto : 'the ground'}, at the ${c.params.edge} edge of ${host.id}.`,
      attach: [],
      limbLoads: [],
      lateral: [],
      tabs: 0,
      swayOk: true,
      girdle: false,
      temporary: false,
      gapCm: 99,
      occupancy: 1,
      difficulty: 1,
      y: way.rise,
      warn: [],
      ...b,
    };
  TH.scoreOption(o, A);
  const root = A.root.position,
    inRoots = way.feet.filter((q) => Math.hypot(q.x - root.x, q.z - root.z) < o.crz).length;
  if (inRoots)
    o.warn.push(
      `it stands in the tree's critical root zone (${TH.fmt(o.crz, 1)} m): dig its footing by hand, no concrete, and keep it small`,
    );
  if (!b.temporary)
    o.warn.push('the tree sways and the ground does not: fix the top with a joint that can slide, not with bolts');
  if (c.type === 'slide' && way.rise > 4)
    o.warn.push(`a slide from ${TH.fmt(way.rise)} m is long and fast: a tube or a run-out would be safer`);
  return { o, A, B: null, recs, way, host: host.id };
}
// The ground under a cargo net: the highest floor below its own (by 0.6 m or more), else the terrain. → ground(x, z), and
// ground.onto(x, z): the id of that floor, or null
function floorsBelow(site, design, host, Y) {
  const below = [];
  for (const x of design.components) {
    if (x === host || !isFloor(x)) continue;
    const ev = evalComp(site, design, x);
    for (const f of walkables(x, ev)) if (f.kind === 'floor' && f.y < Y - 0.6) below.push([x.id, f]);
  }
  const P = new THREE.Vector3(),
    on = (x, z) => {
      let best = null;
      for (const [id, f] of below) {
        P.set(x, f.y, z).applyMatrix4(f.inv);
        if (Math.abs(P.x) <= f.w / 2 - 0.3 && Math.abs(P.z) <= f.l / 2 - 0.3 && (!best || f.y > best[1].y))
          best = [id, f];
      }
      return best;
    },
    ground = (x, z) => Math.max(site.groundAtWorld(x, z), on(x, z)?.[1].y ?? -Infinity);
  ground.onto = (x, z) => on(x, z)?.[0] ?? null;
  return ground;
}
// where a new way goes: its floor (the one asked for, else the first on the tree) and the edge nearest a point, or the edge
// with the shortest way down that no other way and no bridge uses yet → { on, params } or null
export function wayPlace(site, design, type, ids, { on = null, point = null } = {}) {
  const host =
    (on && design.components.find((x) => x.id === on && isFloor(x))) ||
    design.components.find((x) => isFloor(x) && x.trees.includes(ids[0]));
  if (!host) return null;
  const hev = evalComp(site, design, host);
  if (hev.error || hev.o.nofit) return { on: host.id, params: normalizeParams(type, {}) };
  const f = walkables(host, hev)[0];
  if (point) return { on: host.id, params: normalizeParams(type, nearestEdge(f, point.x, point.z)) };
  const taken = new Set(
    design.components.filter((x) => TYPES[x.type]?.way && hostOf(design, x)?.id === host.id).map((x) => x.params.edge),
  );
  let best = null;
  for (const edge of ['front', 'right', 'back', 'left']) {
    const w = wayOf({ type, params: normalizeParams(type, { edge }), id: '?' }, f, site.groundAtWorld),
      far = w.P.clone().addScaledVector(w.n, 2.5),
      busy =
        taken.has(edge) ||
        design.components.some(
          (x) =>
            /^(bridge|net|deck)$/.test(x.type) &&
            x !== host &&
            x.trees.some((t) => host.trees.includes(t)) &&
            towards(site, x, host, w),
        ),
      v = (busy ? -100 : 0) + (w.why ? -50 : 0) + site.groundAtWorld(far.x, far.z) * 0.2 - w.rise;
    if (!best || v > best.v) best = { v, edge };
  }
  return { on: host.id, params: normalizeParams(type, { edge: best.edge }) };
}
// does a bridge, net or floor from the host's tree go out over this edge?
function towards(site, x, host, w) {
  const other = x.trees.find((t) => !host.trees.includes(t)),
    r = other && site.trees.get(other);
  if (!r) return false;
  const dx = r.pos.x - w.P.x,
    dz = r.pos.z - w.P.z,
    d = Math.hypot(dx, dz) || 1;
  return (dx * w.n.x + dz * w.n.z) / d > 0.6;
}

export function swingGeo(site, A, L, i, dir) {
  const anchor = TH.limbRestWorld(L, i),
    ya = anchor.y - L.rad[i];
  const ld = new THREE.Vector3(Math.sin(L.az), 0, Math.cos(L.az));
  const s =
    dir === 'along'
      ? ld.clone().negate()
      : new THREE.Vector3(ld.z, 0, -ld.x).multiplyScalar(dir === 'across-rev' ? -1 : 1);
  const O = { x: anchor.x, z: anchor.z },
    root = A.root.position;
  const ground = (x) => site.groundAtWorld(O.x + s.x * x, O.z + s.z * x);
  const trunkDist = (x, y) =>
    Math.hypot(O.x + s.x * x - root.x, O.z + s.z * x - root.z) - TH.trunkRadius(A, y - root.y);
  return {
    O,
    s,
    ya,
    anchor,
    ground,
    trunkDist,
    treeTop: root.y + A.H,
    lever: Math.hypot(anchor.x - root.x, anchor.z - root.z),
    W: (x, y) => new THREE.Vector3(O.x + s.x * x, y, O.z + s.z * x),
  };
}
export function evalSwing(site, c, A, o) {
  const at = o.attach[0],
    L = at.limb,
    i = at.i,
    p = c.params;
  const geo = swingGeo(site, A, L, i, p.dir);
  const res = runSwing(geo, { rope: p.rope, startDeg: p.startDeg, releaseDeg: p.releaseDeg, massKg: p.massKg });
  const verdict = swingVerdict(res, {
    M: p.massKg,
    lever: geo.lever,
    limbDiamCm: L.d0 * 100,
    limbDiamEst: true,
    anchorDiamCm: 2 * L.rad[i] * 100,
    wood: TH.WOOD[A.spec.wood],
  });
  return { geo, res, verdict };
}

// ------------------------------------------------------------------ first-guess params when an item is placed
export function autoParams(site, design, type, ids) {
  const recs = ids.map((id) => site.trees.get(id)),
    A = modelOf(recs[0], design),
    B = recs[1] ? modelOf(recs[1], design) : null;
  TH.linkPartner(A, B);
  let p = {};
  if (TYPES[type]?.way) return (wayPlace(site, design, type, ids) || { params: normalizeParams(type, {}) }).params;
  if (type === 'platform') {
    let o = TH.genTabDeck(A, B);
    if (o.nofit) {
      const h = TH.genSuspended(A, B);
      o = h.nofit ? null : h;
      p = o ? { mount: 'hung', y: o.y, w: o.w, l: o.l, rotDeg: Math.round(deg(o.rot)) } : { mount: 'tabs' };
    } else p = { mount: 'tabs', y: o.y, w: o.w, l: o.l, rotDeg: 0 };
  } else if (type === 'deck') {
    const o = TH.genTwoTree(A, B, { force: true });
    p = { y: floorHeight(site, design, ids) ?? o.y, w: o.w };
  } else if (type === 'net') {
    const o = TH.genNet(A, B);
    p = { y: o.y };
  } else if (type === 'bridge') {
    const o = TH.genBridge(A, B, { force: true });
    p = { y: floorHeight(site, design, ids) ?? o.y }; // a bridge between two floors meets them level
  } else if (type === 'cabin') {
    const o = TH.genCabin(A, B, { force: true, twoTree: !!B });
    p = { y: o.y, w: o.w, l: o.l };
  } else if (type === 'zipline') {
    const f = floorHeight(site, design, ids.slice(0, 1));
    p = { y: f != null ? f + 2.3 : 8 }; // the cable at the hands of one who stands on the first tree's floor
  } else if (type === 'tarzan') {
    const f = floorHeight(site, design, ids.slice(0, 1));
    if (f != null) p = { y: f + 9, rope: 8.6 };
  } else if (type === 'portaledge') {
    const o = TH.genPortaledge(A, B);
    p = o.nofit ? { limb: 0 } : { limb: o.limb, f: +o.f.toFixed(2) };
  } else if (type === 'hammock') {
    if (B) p = { mode: 'two', y: 1.8 };
    else {
      const o = TH.genHammock(A, null, { mode: 'limb' });
      p = o.nofit ? { mode: 'limb', limb: 0 } : { mode: 'limb', limb: o.limb };
    }
  } else if (type === 'swing') {
    const o = TH.genSwing(A, B, {});
    if (!o.nofit) {
      const L = A.limbs[o.limb],
        i = TH.limbPointAtX(L, o.f * L.xh[L.xh.length - 1]);
      const scanned = L.scanIndex != null ? recs[0].tf.limbs[L.scanIndex] : null;
      const f = scanned && scanned.reach_m ? clamp(scanned.reach_m / L.xh[L.xh.length - 1], 0.15, 0.85) : o.f;
      const geo = swingGeo(site, A, L, TH.limbPointAtX(L, f * L.xh[L.xh.length - 1]), 'across');
      const g0 = geo.ground(0),
        maxRope = Math.max(1.5, geo.ya - g0 - 1.95);
      p = { limb: o.limb, f: +f.toFixed(2), rope: +clamp(geo.ya - g0 - 2.7, 1.5, maxRope).toFixed(1) };
      // swing toward the lower ground (a downhill landing is the usual creek-swing shape)
      const fwd = geo.ground(5),
        back = swingGeo(site, A, L, i, 'across-rev').ground(5);
      if (back < fwd - 0.3) p.dir = 'across-rev';
      if (site.forest) {
        // where the forest stands too (not with ?classic=1): the way with the fewest trunks in it, that one first
        let least = Infinity;
        for (const dir of [p.dir || 'across', 'across-rev', 'across', 'along']) {
          const n = site.forest.inSwing(
            swingGeo(site, A, L, TH.limbPointAtX(L, p.f * L.xh[L.xh.length - 1]), dir),
            p.rope,
          );
          if (n < least) {
            least = n;
            p.dir = dir;
          }
        }
      }
    }
  }
  return normalizeParams(type, p);
}

// the height of a platform or cabin already on one of these trees (the first tree first): what a bridge or a floor snaps to
function floorHeight(site, design, ids) {
  for (const id of ids) {
    const f = design?.components.find((x) => (x.type === 'platform' || x.type === 'cabin') && x.trees[0] === id);
    if (f) return +(f.params.y + site.trees.get(id).pos.y - site.trees.get(ids[0]).pos.y).toFixed(2); // over the first tree's foot
  }
  return null;
}

// the trees a new item goes on (a one-tree hammock looks for a partner 3.4–5.6 m away), or an error
export function treesFor(site, type, ids) {
  const T = TYPES[type];
  ids = ids.slice(0, T.trees[1]);
  if (type === 'hammock' && ids.length === 1) {
    const nb = nearestNeighbour(site, ids[0], 3.4, 5.6);
    if (nb) ids = [ids[0], nb.r.id];
  }
  if (ids.length < T.trees[0]) return { error: `${T.title} needs ${T.trees[0]} trees` };
  return { ids };
}

// ✨ "Design it for me": a generator option → a scene component
export function optionToComp(o, idA, idB) {
  switch (o.kind) {
    case 'hammock':
      return o.mode === 'two'
        ? { type: 'hammock', trees: [idA, idB], params: { mode: 'two', y: o.y } }
        : { type: 'hammock', trees: [idA], params: { mode: 'limb', limb: o.limb } };
    case 'portaledge':
      return { type: 'portaledge', trees: [idA], params: { limb: o.limb, f: +o.f.toFixed(2) } };
    case 'suspended':
      return {
        type: 'platform',
        trees: [idA],
        params: { mount: 'hung', y: o.y, w: o.w, l: o.l, rotDeg: Math.round(deg(o.rot)) },
      };
    case 'tab':
      return { type: 'platform', trees: [idA], params: { mount: 'tabs', y: o.y, w: o.w, l: o.l, rotDeg: 0 } };
    case 'twotree':
      return { type: 'deck', trees: [idA, idB], params: { y: o.y, w: o.w } };
    case 'bridge':
      return { type: 'bridge', trees: [idA, idB], params: { y: o.y, sagPct: 4 } };
    case 'cabin':
      return { type: 'cabin', trees: o.twoTree ? [idA, idB] : [idA], params: { y: o.y, w: o.w, l: o.l, rotDeg: 0 } };
  }
  return null;
}
export function suggestFor(site, design, idA, idB = null) {
  let partnerNote = idB ? 'your second tree' : '';
  if (!idB) {
    const nb = nearestNeighbour(site, idA, 2.5, 20);
    if (nb) {
      idB = nb.r.id;
      partnerNote = `nearest tree, ${TH.fmt(nb.d)} m away`;
    }
  }
  const A = modelOf(site.trees.get(idA), design),
    B = idB ? modelOf(site.trees.get(idB), design) : null;
  const { fit, nofit } = TH.generateOptions(A, B);
  return {
    idA,
    idB,
    partnerNote,
    fit: fit.map((o) => ({
      kind: o.kind,
      name: o.name,
      sub: o.sub,
      nd: o.nd,
      over: o.over,
      setupMin: o.setupMin,
      cost: o.cost,
      comp: optionToComp(o, idA, idB),
    })),
    nofit: nofit.map((o) => ({ name: o.name, why: o.why })),
  };
}

// ------------------------------------------------------------------ plain summaries (CLI + "Copy brief")
const r1 = (v) => Math.round(v * 10) / 10;
export function evalSummary(c, ev) {
  const T = TYPES[c.type],
    out = {
      id: c.id,
      type: c.type,
      title: T.title,
      label: c.label || '',
      trees: c.trees,
      params: c.params,
      source: c.source,
    };
  if (ev.error) return { ...out, fits: false, why: ev.error };
  const o = ev.o;
  if (o.nofit) return { ...out, fits: false, why: o.why };
  Object.assign(out, {
    fits: true,
    treeRespect: Math.round(o.nd * 100),
    overLimit: !!o.over,
    worstLoadPct: Math.round(o.umax * 100),
    bolts: o.tabs || 0,
    packsOut: !!o.temporary,
    setupMin: Math.round(o.setupMin),
    costUsd: o.cost.map(Math.round),
    weightKg: Math.round(o.weightKg),
    parts: Object.fromEntries(
      Object.entries(o.comp).map(([k, x]) => [
        k,
        { label: TH.WEIGHT_LABEL[k], score: Math.round(x.v * 100), why: x.why },
      ]),
    ),
    warnings: o.warn || [],
  });
  if (ev.A?.spec.partner && c.trees.length === 2) out.treeGapM = r1(ev.A.spec.partner.dist);
  if (ev.swing) {
    const { res, verdict } = ev.swing;
    out.swing = {
      verdict: verdict.worst,
      ropeM: r1(res.L),
      ropeCapped: !!res.ropeCapped,
      periodS: r1(res.period),
      checks: verdict.rows.map((r) => ({ level: r.lvl, check: r.t, detail: r.d })),
    };
  }
  return out;
}

// design-level notes the per-item score does not cover yet (honest, rough: same tree + height gap)
export function designNotes(site, design, evals) {
  const notes = [],
    byTree = new Map();
  for (const c of design.components)
    for (const id of c.trees) {
      if (!byTree.has(id)) byTree.set(id, []);
      byTree.get(id).push(c);
    }
  for (const [id, cs] of byTree)
    if (cs.length > 1) {
      notes.push(
        `tree ${id} carries ${cs.length} items (${cs.map((c) => c.id).join(', ')}): each is scored on its own; the loads do not add up in the model yet`,
      );
      const ys = cs
        .filter((c) => c.params.y != null)
        .map((c) => ({ id: c.id, y: c.params.y }))
        .sort((a, b) => a.y - b.y);
      for (let k = 1; k < ys.length; k++)
        if (ys[k].y - ys[k - 1].y < 1.8)
          notes.push(
            `${ys[k - 1].id} (${ys[k - 1].y} m) and ${ys[k].id} (${ys[k].y} m) on tree ${id} are less than 1.8 m apart in height: they may clash (no clearance check yet)`,
          );
    }
  for (const c of design.components) {
    const e = evals.get(c.id);
    if (e && !e.error && !e.o.nofit && e.o.over) notes.push(`${c.id} is over an allowable load: its score is halved`);
  }
  const guessed = new Set();
  for (const c of design.components)
    for (const id of c.trees) {
      const r = site.trees.get(id);
      if (r && !dbhOf(r, design).measured) guessed.add(id);
    }
  if (guessed.size) notes.push(`trunk sizes guessed (not measured) for ${[...guessed].join(', ')}`);
  return notes;
}

export const HONESTY =
  'Trunk sizes are guessed from the crown unless measured; wood strengths are recalled from the USDA Wood Handbook and unchecked; limbs beyond the ones the LiDAR found are modelled guesses; each item is scored on its own; static loads only; decay and hidden defects are invisible. Not an engineering sign-off: where to build stays your call.';
