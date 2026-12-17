// Nature Studio — tree model, design generators and the A3 non-disruption score.
//
// COPIED FROM Treehouse Lab (treehouse-lab @ 7c69558, app.js, built
// 2026-10-22) on 2026-11-17 and made headless: the same wood table, settings,
// limb/trunk stress model, the seven generators and scoreOption(), with three
// changes only:
//   1. makeTreeModel() keeps the skeleton (trunk rings, limb points, radii) and
//      drops the meshes and leaves (Nature Studio draws its own scene).
//   2. Generators take an optional params object `p`. Called with no params
//      they behave exactly as in Treehouse Lab (that is what "Design it for me"
//      uses); called with params (height, size, rotation, limb…) they score a
//      component the user placed by hand.
//   3. scoreOption(o, A) takes the main tree as an argument instead of the
//      global state.A.
// Plus three component types Treehouse Lab does not have, built from its own
// pieces: a net (bridge maths, wider and saggier), a rope swing (one sling on
// a limb at 3 g, Swing Lab's design load) and generic per-component wrappers.
//
// NOTHING HERE IS AN ENGINEERING SIGN-OFF. Trunk sizes on scan trees are
// guessed from the crown; the wood numbers are recalled from the USDA Wood
// Handbook and unchecked. Where to build stays your call.
import * as THREE from 'three';

export const G = 9.81;
export const IN = 0.0254,
  FT = 0.3048;
// Green-wood modulus of rupture (MPa), USDA Wood Handbook (FPL-GTR-282, 2021) Table 5-3a, "green" column.
export const WOOD = {
  oak: { name: 'White oak (Quercus alba)', mor: 57, rho: 1000, growthCmYr: 0.3, crzMult: 1.5 },
  beech: { name: 'American beech (Fagus grandifolia)', mor: 59, rho: 1000, growthCmYr: 0.25, crzMult: 1.0 },
  poplar: { name: 'Tulip poplar (Liriodendron tulipifera)', mor: 41, rho: 850, growthCmYr: 0.5, crzMult: 1.0 },
};
export const SPECIES_FORM = {
  oak: { H: 21, cb: 4.5, cw: 19, dbh: 0.78, nLimbs: 7, elev: [0.1, 0.45], reach: 0.95, bend: [-0.02, 0.1] },
  beech: { H: 22, cb: 3.5, cw: 15, dbh: 0.62, nLimbs: 9, elev: [0.3, 0.65], reach: 0.85, bend: [0.0, 0.08] },
  poplar: { H: 32, cb: 12, cw: 11, dbh: 0.72, nLimbs: 7, elev: [0.55, 0.95], reach: 0.75, bend: [0.0, 0.06] },
};
export const DEFAULT_SETTINGS = {
  wood: 'oak', // wood-strength assumption for real (species-unknown) trees
  sf: 4, // safety factor on green MOR for living limbs
  spacingIn: 18, // min vertical gap between bolts on one trunk (brief: one bolt per 18 in)
  tabCapKN: 8.9, // working load per TAB (2,000 lbf, low end of tested 2k-12k lbf)
  liveKPa: 1.92, // 40 psf deck live load (IRC R301.5)
  dyn: 1.5, // dynamic factor on people loads
  weights: { pen: 0.2, load: 0.2, grow: 0.15, light: 0.1, root: 0.15, rev: 0.2 },
};
export const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
export const WEIGHT_LABEL = {
  pen: 'Penetrations',
  load: 'Limb load',
  grow: 'Growth & sway',
  light: 'Canopy light',
  root: 'Root zone',
  rev: 'Reversibility',
};

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const fmt = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString();
export const heatColor = (u) => {
  // 0 teal → 0.5 gold → 1 red → >1 magenta
  const c = new THREE.Color();
  if (u <= 0.5) c.setRGB(lerp(0.25, 1.0, u / 0.5), lerp(0.75, 0.82, u / 0.5), lerp(0.7, 0.3, u / 0.5));
  else if (u <= 1) c.setRGB(1.0, lerp(0.82, 0.25, (u - 0.5) / 0.5), lerp(0.3, 0.2, (u - 0.5) / 0.5));
  else c.setRGB(0.9, 0.2, 0.75);
  return c;
};
export const cssHeat = (u) => '#' + heatColor(u).getHexString();
export function dbhFromCrown(cw) {
  return clamp((cw - 1.85) / 0.21, 25, 115) / 100;
} // Treehouse Lab's rough open-grown hardwood allometry, m

// ------------------------------------------------------------- tree skeleton
// spec: { form, wood, H, cb, cw, dbh (m), limbHints:[{y, az, L, e?, d0?}], pos: Vector3 (world base) }
// Tree-local frame: y up from the ground at the trunk; a limb at angle az points
// along (sin az, 0, cos az). The world placement is root.position.
export function makeTreeModel(spec, seed) {
  const r = rng(seed),
    form = SPECIES_FORM[spec.form] || SPECIES_FORM.oak,
    wood = WOOD[spec.wood] || WOOD.oak;
  const H = spec.H,
    cb = spec.cb,
    cw = spec.cw,
    dbh = spec.dbh;
  const root = { position: (spec.pos || new THREE.Vector3()).clone() };
  const tree = { spec, root, limbs: [], H, cb, cw, dbh, wood, form: spec.form };
  const topY = spec.form === 'poplar' ? H * 0.92 : H * 0.8;
  tree.trunkTop = topY;
  const tp = [],
    tr = [],
    nT = 26;
  for (let i = 0; i < nT; i++) {
    const y = (topY * i) / (nT - 1);
    tp.push(new THREE.Vector3(0, y, 0));
    tr.push(trunkRadius(tree, y));
  }
  tree.trunkPts = tp;
  tree.trunkR = tr;
  const hints = (spec.limbHints || []).slice(0, 8);
  const n = spec.noLimbs ? hints.length : Math.max(form.nLimbs, hints.length + 3);
  const golden = 2.39996;
  const defs = [];
  for (const h of hints)
    defs.push({
      y: clamp(h.y, 1.2, H * 0.85),
      az: h.az,
      L: clamp(h.L, 2, 25), // scanned limbs keep their scanned length
      e: h.e,
      d0: h.d0,
      fromScan: true,
      scanIndex: h.scanIndex,
    });
  for (let i = 0; i < n - hints.length; i++) {
    const t = (i + 0.5) / (n - hints.length);
    const y =
      lerp(cb, Math.max(cb + 2, H * (spec.form === 'poplar' ? 0.82 : 0.7)), Math.pow(t, 0.9)) + (r() - 0.5) * 0.6;
    const L = (cw / 2) * form.reach * lerp(1.15, 0.6, t) * (0.85 + r() * 0.3);
    defs.push({ y, az: i * golden + r() * 0.5 + seed, L });
  }
  defs.forEach((d, k) => {
    const e = d.e != null ? d.e : lerp(form.elev[0], form.elev[1], r()) + ((d.y - cb) / H) * 0.25;
    const bend = d.fromScan ? 0.02 : lerp(form.bend[0], form.bend[1], r());
    const baseR = trunkRadius(tree, d.y);
    const dir = new THREE.Vector3(Math.sin(d.az), 0, Math.cos(d.az));
    const basePos = trunkCenter(tree, d.y).add(dir.clone().multiplyScalar(baseR * 0.6));
    const pts = [],
      rad = [],
      xh = [],
      nP = 14;
    const dTrunk = trunkRadius(tree, d.y) * 2;
    const d0 = d.d0 ? clamp(d.d0, 0.07, dTrunk * 0.7) : clamp(dTrunk * lerp(0.38, 0.55, r()), 0.07, 0.6);
    for (let i = 0; i < nP; i++) {
      const s = i / (nP - 1);
      const p = dir
        .clone()
        .multiplyScalar(d.L * s * Math.cos(e))
        .add(new THREE.Vector3(0, d.L * (s * Math.sin(e) + bend * s * s), 0));
      pts.push(p);
      rad.push(Math.max(0.012, (d0 / 2) * Math.pow(1 - 0.88 * s, 1.15)));
      xh.push(Math.hypot(p.x, p.z));
    }
    tree.limbs.push({
      k,
      basePos,
      pts,
      rad,
      xh,
      L: d.L,
      y: d.y,
      az: d.az,
      d0,
      e,
      fromScan: !!d.fromScan,
      scanIndex: d.scanIndex,
      loads: [],
      tree,
    });
  });
  tree.crownArea = Math.PI * (cw / 2) ** 2;
  return tree;
}
export function trunkRadius(tree, y) {
  const R = tree.dbh / 2,
    f = 1 + 0.45 * Math.exp(-y / 0.7);
  const t = clamp(y / (tree.trunkTop || tree.H * 0.85));
  return Math.max(0.05, R * f * (1 - 0.72 * Math.pow(t, 1.1)));
}
export function trunkCenter(tree, y) {
  return new THREE.Vector3(0, y, 0);
}

// --------------------------------------------------------- load / stress model
// Bending stress along a limb treated as a cantilever from its trunk junction.
// M(s) = Σ F_i · (x_i − x_s)+  over added point loads and the limb's own weight beyond s.
// σ = M / S, S = π d³ / 32;  utilisation u = σ / (MOR_green / SF).
export function limbStress(limb, extra) {
  const wood = limbWood(limb.tree),
    allow = (wood.mor * 1e6) / settings.sf;
  const n = limb.pts.length,
    seg = [];
  for (let i = 0; i < n - 1; i++) {
    const l = limb.pts[i].distanceTo(limb.pts[i + 1]),
      rr = (limb.rad[i] + limb.rad[i + 1]) / 2;
    seg.push({ x: (limb.xh[i] + limb.xh[i + 1]) / 2, F: wood.rho * Math.PI * rr * rr * l * G * 1.15 });
  }
  const loads = extra || limb.loads;
  const u = [],
    uSelf = [];
  for (let i = 0; i < n; i++) {
    const xs = limb.xh[i];
    let M = 0,
      Ms = 0;
    for (const s of seg)
      if (s.x > xs) {
        Ms += s.F * (s.x - xs);
      }
    M = Ms;
    for (const L of loads) if (L.x > xs) M += L.F * (L.x - xs);
    const S = (Math.PI * (2 * limb.rad[i]) ** 3) / 32;
    u.push(M / S / allow);
    uSelf.push(Ms / S / allow);
  }
  const lim = Math.max(2, Math.floor(n * 0.8));
  let umax = 0,
    uSelfMax = 0;
  for (let i = 0; i < lim; i++) {
    umax = Math.max(umax, u[i]);
    uSelfMax = Math.max(uSelfMax, uSelf[i]);
  }
  return { u, umax, uSelfMax };
}
export function limbWood(tree) {
  return WOOD[tree.spec.wood] || WOOD.oak;
}
export function trunkStress(tree, lateral) {
  const wood = limbWood(tree),
    allow = (wood.mor * 1e6) / settings.sf;
  return tree.trunkPts.map((p, i) => {
    let M = 0;
    for (const L of lateral) if (L.y > p.y) M += L.H * (L.y - p.y);
    const S = (Math.PI * (2 * tree.trunkR[i]) ** 3) / 32;
    return M / S / allow;
  });
}
export function limbPointAtX(limb, x) {
  let best = 0,
    bd = 1e9;
  const lim = Math.floor(limb.pts.length * 0.85);
  for (let i = 1; i < lim; i++) {
    const d = Math.abs(limb.xh[i] - x);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}
export function limbRestWorld(limb, i) {
  return limb.pts[i].clone().add(limb.basePos).add(limb.tree.root.position);
}
export function trunkWorld(tree, y, th = 0, out = 0) {
  const r = trunkRadius(tree, y) + out;
  return new THREE.Vector3(Math.sin(th) * r, y, Math.cos(th) * r).add(tree.root.position);
}

// Tree Finder v1 limbs (swing-trees.json) → makeTreeModel limb hints. NEW in Nature Studio.
// The limb starts at its junction on the trunk (at least 1.2 m up: a junction at 0 m is a
// co-dominant stem) and is pitched so it passes through Tree Finder's rope anchor.
export function limbHintsFromTreeFinder(limbs) {
  return (limbs || []).map((L, i) => {
    const y = clamp(L.junction_height_m ?? L.height_m, 1.2, 60),
      top = L.height_m ?? y,
      reach = Math.max(0.5, L.reach_m || 1);
    const e = clamp(Math.atan2(top - y, reach), -0.6, 1.2);
    return {
      y,
      az: Math.PI - ((L.azimuth_deg || 0) * Math.PI) / 180,
      e,
      L: Math.max(L.length_m || 3, (reach / Math.cos(e)) * 1.3),
      d0: L.base_thickness_m || L.thickness_m,
      scanIndex: i,
    };
  });
}

// partner geometry for a pair (A main, B partner) — sets A.spec.partner like Treehouse Lab's specFor()
export function linkPartner(A, B) {
  if (!B) {
    A.spec.partner = null;
    return null;
  }
  const dx = B.root.position.x - A.root.position.x,
    dz = B.root.position.z - A.root.position.z;
  A.spec.partner = {
    dist: Math.hypot(dx, dz),
    az: Math.atan2(dx, dz),
    dy: B.root.position.y - A.root.position.y,
    hypothetical: false,
  };
  return A.spec.partner;
}

// ---------------------------------------------------------------- generators
// Each returns a design or {nofit, why}. Params `p` are optional (see header).
function deckLoadN(area, deadKPa) {
  return area * (settings.liveKPa + deadKPa) * 1000;
}
function personN(n, gearKg = 15) {
  return n * (100 + gearKg) * G * settings.dyn;
}

export function genHammock(A, B, p = {}) {
  const W = personN(1, 5);
  const pr = A.spec.partner;
  const wantTwo =
    p.mode === 'two' || (p.mode == null && B && pr && pr.dist >= 3.4 && pr.dist <= 5.6 && B.dbh * 100 >= 15);
  if (wantTwo && B && pr) {
    const D = pr.dist,
      y = p.y ?? 1.8;
    const hang = { ang: (30 * Math.PI) / 180 };
    const T = W / (2 * Math.sin(hang.ang)),
      Hf = T * Math.cos(hang.ang);
    const warn = [];
    if (D < 3.4 || D > 5.6) warn.push(`trunks ${fmt(D)} m apart; a hammock hangs best 3.5–5.5 m`);
    if (B.dbh * 100 < 15 || A.dbh * 100 < 15) warn.push('a trunk under 15 cm across (Leave No Trace: at least 6 in)');
    return {
      kind: 'hammock',
      name: 'Hammock, two trees',
      sub: `Straps around both trunks, ${fmt(D)} m apart, 30° hang.`,
      attach: [
        { kind: 'strap', tree: A, y, load: T, th: pr.az },
        { kind: 'strap', tree: B, y: Math.max(0.3, y - (pr.dy || 0)), load: T, th: pr.az + Math.PI },
      ],
      lateral: [
        [A, { y, H: Hf }],
        [B, { y, H: Hf }],
      ],
      limbLoads: [],
      tabs: 0,
      swayOk: true,
      girdle: false,
      temporary: true,
      gapCm: 99,
      opaqueM2: 1.4,
      occupancy: 0.15,
      stagingM2: 0,
      buildDays: 0,
      weightKg: 1.5,
      cost: [0, 120],
      setupMin: 10,
      difficulty: 1,
      D,
      y,
      mode: 'two',
      warn,
    };
  }
  if (p.mode === 'two')
    return { kind: 'hammock', name: 'Hammock, two trees', nofit: true, why: 'Needs a second tree.' };
  // single-limb hang: two lines from one low, near-horizontal limb (needs ≥ 4 m reach, 2.5–7 m up)
  let best = null;
  const cands = p.limb != null ? [A.limbs[p.limb]].filter(Boolean) : A.limbs;
  for (const L of cands) {
    const reach = L.xh[Math.floor(L.pts.length * 0.8)];
    if (p.limb == null && (L.y < 2.2 || L.y > 7.5 || reach < 4.4)) continue;
    const i1 = limbPointAtX(L, 0.9),
      i2 = limbPointAtX(L, Math.min(4.4, reach));
    const loads = [
      { x: L.xh[i1], F: W / 2 },
      { x: L.xh[i2], F: W / 2 },
    ];
    const st = limbStress(L, loads);
    const dy = Math.abs(L.pts[i2].y - L.pts[i1].y);
    if (!best || st.umax + dy * 0.05 < best.st.umax + best.dy * 0.05) best = { L, i1, i2, loads, st, dy };
  }
  if (!best) {
    const low = Math.min(...A.limbs.map((l) => l.y));
    return {
      kind: 'hammock',
      name: 'Hammock (single-limb hang)',
      nofit: true,
      why: `No limb long and low enough: lowest limb ≈ ${fmt(low)} m, need one 2.2–7.5 m up reaching ≥ 4.4 m. A two-tree hang needs a partner 3.5–5.5 m away.`,
    };
  }
  return {
    kind: 'hammock',
    name: 'Hammock, single-limb hang',
    sub: `Two lines from one limb ${fmt(best.L.y)} m up. Tree-saver slings, nothing in the wood.`,
    attach: [
      { kind: 'sling', limb: best.L, i: best.i1, load: W / 2 },
      { kind: 'sling', limb: best.L, i: best.i2, load: W / 2 },
    ],
    limbLoads: [[best.L, best.loads]],
    lateral: [],
    tabs: 0,
    swayOk: true,
    girdle: false,
    temporary: true,
    gapCm: 99,
    opaqueM2: 1.4,
    occupancy: 0.15,
    stagingM2: 0,
    buildDays: 0,
    weightKg: 2.5,
    cost: [0, 160],
    setupMin: 20,
    difficulty: 2,
    limb: best.L.k,
    mode: 'limb',
    warn: [],
  };
}

export function genPortaledge(A, B, p = {}) {
  const W = personN(1, 20);
  let best = null;
  const cands = p.limb != null ? [A.limbs[p.limb]].filter(Boolean) : A.limbs;
  for (const L of cands) {
    if (p.limb == null && (L.y < 4 || L.y > 14)) continue;
    const i = p.f != null ? limbPointAtX(L, p.f * L.xh[L.xh.length - 1]) : limbPointAtX(L, 1.3),
      loads = [{ x: L.xh[i], F: W }],
      st = limbStress(L, loads);
    if (p.limb == null && L.xh[i] < 0.9) continue;
    const sc = st.umax - L.y * 0.01;
    if (!best || sc < best.sc) best = { L, i, loads, st, sc };
  }
  if (!best)
    return {
      kind: 'portaledge',
      name: 'Portaledge (your rig)',
      nofit: true,
      why: 'No limb 4–14 m up with a clear drop 1.3 m out from the trunk.',
    };
  const yAnchor = limbRestWorld(best.L, best.i).y - A.root.position.y;
  return {
    kind: 'portaledge',
    name: 'Portaledge — your rig',
    sub: `Hung from one sling ${fmt(best.L.y)} m up, ledge at ${fmt(Math.max(2, yAnchor - 1.6))} m. Bug net over you, tarp as blanket.`,
    attach: [{ kind: 'sling', limb: best.L, i: best.i, load: W }],
    limbLoads: [[best.L, best.loads]],
    lateral: [],
    tabs: 0,
    swayOk: true,
    girdle: false,
    temporary: true,
    gapCm: 99,
    opaqueM2: 2.5,
    occupancy: 0.1,
    stagingM2: 2,
    buildDays: 0.05,
    weightKg: 9,
    cost: [0, 650],
    setupMin: 75,
    difficulty: 3,
    limb: best.L.k,
    f: best.L.xh[best.i] / best.L.xh[best.L.xh.length - 1],
    needsClimb: true,
    warn: [],
  };
}

export function genSuspended(A, B, p = {}) {
  const w = p.w ?? 3.0,
    l = p.l ?? 3.0,
    area = w * l - Math.PI * 0.6 ** 2,
    dead = 0.38;
  const W = deckLoadN(area, dead),
    Fc = W / 4;
  let best = null;
  const yMax = Math.min(A.cb + 2.5, A.H * 0.45);
  const ys = p.y != null ? [p.y] : [];
  if (p.y == null) for (let y = 2.5; y <= Math.max(2.6, yMax - 1.6); y += 0.5) ys.push(y);
  const rots = p.rot != null ? [p.rot] : [];
  if (p.rot == null) for (let rot = 0; rot < Math.PI / 2; rot += Math.PI / 12) rots.push(rot);
  for (const y of ys)
    for (const rot of rots) {
      const corners = [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ].map(([a, b]) => new THREE.Vector3((a * w) / 2, y, (b * l) / 2).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot));
      const pick = [];
      const used = new Map();
      let ok = true,
        penalty = 0;
      for (const c of corners) {
        let cb = null;
        for (const L of A.limbs) {
          const lim = Math.floor(L.pts.length * 0.82);
          for (let i = 2; i < lim; i++) {
            const pp = L.pts[i].clone().add(L.basePos);
            if (pp.y < y + 1.8) continue;
            const off = Math.hypot(pp.x - c.x, pp.z - c.z),
              ang = Math.atan2(off, pp.y - y);
            if (ang > 0.35) continue; // line within 20° of vertical
            const prev = used.get(L) || [];
            const st = limbStress(L, [...prev, { x: L.xh[i], F: Fc }]);
            const sc = st.umax + ang * 0.8 + (pp.y - y) * 0.02;
            if (!cb || sc < cb.sc) cb = { L, i, sc, ang, st };
          }
        }
        if (!cb) {
          ok = false;
          break;
        }
        used.set(cb.L, [...(used.get(cb.L) || []), { x: cb.L.xh[cb.i], F: Fc }]);
        pick.push(cb);
        penalty += cb.ang;
      }
      if (!ok) continue;
      let umax = 0;
      for (const [L, loads] of used) umax = Math.max(umax, limbStress(L, loads).umax);
      const sc = umax + penalty * 0.2;
      if (!best || sc < best.sc) best = { y, rot, pick, used, umax, sc, corners };
    }
  if (!best)
    return {
      kind: 'suspended',
      name: 'Suspended deck',
      nofit: true,
      why:
        p.y != null
          ? `No limbs above a ${fmt(w)}×${fmt(l)} m deck at ${fmt(p.y)} m (lines within 20° of vertical, ≥ 1.8 m of headroom). Try another height or turn it.`
          : `No set of limbs above a 3×3 m deck (lines within 20° of vertical, ≥ 1.8 m of headroom). Crown base ≈ ${fmt(A.cb)} m.`,
    };
  return {
    kind: 'suspended',
    name: 'Suspended deck — no bolts',
    sub: `${fmt(w)}×${fmt(l)} m deck at ${fmt(best.y)} m, hung by 4 lines from ${best.used.size} limb${best.used.size > 1 ? 's' : ''}. Floats around the trunk with a 30 cm gap.`,
    attach: best.pick.map((pk) => ({ kind: 'sling', limb: pk.L, i: pk.i, load: Fc })),
    limbLoads: [...best.used.entries()],
    lateral: [],
    tabs: 0,
    swayOk: true,
    girdle: true,
    temporary: false,
    gapCm: 30,
    opaqueM2: area * 0.9,
    occupancy: 1,
    stagingM2: 15,
    buildDays: 3,
    weightKg: (area * dead * 1000) / G + 25,
    cost: [900, 1800],
    setupMin: 3 * 8 * 60,
    difficulty: 4,
    y: best.y,
    rot: best.rot,
    w,
    l,
    corners: best.corners,
    warn: [],
  };
}

function tabSet(tree, y, specs) {
  return specs.map((s) => ({ kind: s.float ? 'TAB-float' : 'TAB', tree, y: y + s.dy, th: s.th }));
}
export function spacingViolations(tabs) {
  const rule = settings.spacingIn * IN;
  let v = 0;
  for (let i = 0; i < tabs.length; i++)
    for (let j = i + 1; j < tabs.length; j++) {
      const a = tabs[i],
        b = tabs[j];
      if (a.tree !== b.tree) continue;
      const r = trunkRadius(a.tree, (a.y + b.y) / 2);
      let dth = Math.abs(a.th - b.th) % (Math.PI * 2);
      if (dth > Math.PI) dth = Math.PI * 2 - dth;
      const arc = dth * r,
        dy = Math.abs(a.y - b.y);
      if (dy < rule && arc < 6 * IN * 2) v++;
    }
  return v;
}

export function genTabDeck(A, B, p = {}) {
  if (A.dbh * 100 < 10 / 0.3937)
    return {
      kind: 'tab',
      name: 'Single-tree TAB deck',
      nofit: true,
      why: `Trunk too thin for TABs (DBH ≈ ${fmt(A.dbh * 100, 0)} cm; Treehouse Supplies has seen 10 in ≈ 25 cm as the practical minimum).`,
    };
  const y = p.y ?? clamp(A.cb - 0.8, 2.4, 4.2),
    w = p.w ?? 3.2,
    l = p.l ?? 3.2,
    gap = 0.05,
    rot = p.rot ?? 0;
  const r = trunkRadius(A, y),
    area = w * l - Math.PI * (r + gap) ** 2,
    dead = 0.4;
  const W = deckLoadN(area, dead),
    braceDy = -1.4;
  const tabs = tabSet(A, y, [
    { dy: 0, th: Math.PI / 2 + rot },
    { dy: 0, th: -Math.PI / 2 + rot },
    { dy: braceDy, th: Math.PI / 2 + rot },
    { dy: braceDy, th: -Math.PI / 2 + rot },
  ]);
  tabs[0].load = tabs[1].load = W * 0.3;
  tabs[2].load = tabs[3].load = W * 0.2;
  const clash = A.limbs.filter((L) => L.y > y - 0.2 && L.y < y + 2.2 && L.xh[3] < w / 2).length;
  const warn = [];
  if (clash)
    warn.push(
      `${clash} limb${clash > 1 ? 's' : ''} pass through the deck zone — design around them, never cut a scaffold limb for a deck.`,
    );
  if (w * l > 16) warn.push('a deck this big on one trunk wants knee braces on all four sides (not modelled)');
  return {
    kind: 'tab',
    name: 'Wrap-around deck on TABs',
    sub: `${fmt(w)}×${fmt(l)} m deck at ${fmt(y)} m on 4 treehouse attachment bolts, knee braces, 5 cm growth gap.`,
    attach: tabs,
    limbLoads: [],
    lateral: [],
    tabs: 4,
    swayOk: true,
    girdle: false,
    temporary: false,
    gapCm: gap * 100,
    opaqueM2: area * 0.9,
    occupancy: 1,
    stagingM2: 25,
    buildDays: 3,
    weightKg: (area * dead * 1000) / G + 40,
    cost: [1300, 2400],
    setupMin: 3 * 8 * 60,
    difficulty: 3,
    y,
    w,
    l,
    rot,
    gap,
    clash,
    warn,
  };
}

export function genTwoTree(A, B, p = {}) {
  const pr = A.spec.partner;
  if (!B || !pr) return { kind: 'twotree', name: 'Two-tree floating deck', nofit: true, why: 'No partner tree.' };
  if (!p.force && (pr.dist > 6.2 || pr.dist < 2.5))
    return {
      kind: 'twotree',
      name: 'Two-tree floating deck',
      nofit: true,
      why: `Nearest partner is ${fmt(pr.dist)} m away; a beam deck wants 2.5–6 m. (Try the rope bridge.)`,
    };
  if (!p.force && B.dbh * 100 < 25)
    return { kind: 'twotree', name: 'Two-tree floating deck', nofit: true, why: 'Partner trunk too thin for a TAB.' };
  const D = pr.dist,
    y = p.y ?? clamp(Math.min(A.cb, B.cb) - 0.8, 2.4, 4.0),
    w = p.w ?? 2.4,
    len = D + 1.2,
    dead = 0.4,
    area = w * len;
  const W = deckLoadN(area, dead);
  const thA = pr.az,
    thB = pr.az + Math.PI,
    yB = Math.max(0.3, y - (pr.dy || 0));
  const tabs = [
    { kind: 'TAB', tree: A, y, th: thA, load: W * 0.3 },
    { kind: 'TAB-float', tree: B, y: yB, th: thB, load: W * 0.3 },
    { kind: 'TAB', tree: A, y: y - 1.3, th: thA, load: W * 0.2 },
    { kind: 'TAB', tree: B, y: yB - 1.3, th: thB, load: W * 0.2 },
  ];
  const warn = [];
  if (D > 6.2 || D < 2.5)
    warn.push(`trunks ${fmt(D)} m apart; a beam deck wants 2.5–6 m (the beam span is not checked here)`);
  if (B.dbh * 100 < 25 || A.dbh * 100 < 25) warn.push('a trunk under ~25 cm is too thin for a TAB');
  return {
    kind: 'twotree',
    name: 'Two-tree deck, floating bracket',
    sub: `${fmt(len)}×${fmt(w)} m deck between two trees ${fmt(D)} m apart: fixed on one, sliding bracket on the other.`,
    attach: tabs,
    limbLoads: [],
    lateral: [],
    tabs: 4,
    swayOk: true,
    girdle: false,
    temporary: false,
    gapCm: 5,
    opaqueM2: area * 0.9,
    occupancy: 1,
    stagingM2: 30,
    buildDays: 4,
    weightKg: (area * dead * 1000) / G + 60,
    cost: [1500, 2800],
    setupMin: 4 * 8 * 60,
    difficulty: 4,
    y,
    w,
    len,
    D,
    warn,
  };
}

export function genBridge(A, B, p = {}) {
  const pr = A.spec.partner;
  if (!B || !pr) return { kind: 'bridge', name: 'Rope bridge', nofit: true, why: 'No partner tree.' };
  if (!p.force && (pr.dist < 3 || pr.dist > 20))
    return {
      kind: 'bridge',
      name: 'Rope bridge',
      nofit: true,
      why: `Partner ${fmt(pr.dist)} m away (bridge range 3–20 m).`,
    };
  const D = pr.dist,
    y = p.y ?? clamp(Math.min(A.cb, B.cb) - 1, 2.5, 4.5),
    sagPct = p.sagPct ?? 4,
    sag = (sagPct / 100) * D;
  const wPl = 9 * G,
    people = personN(2, 0);
  const Wt = wPl * D + people,
    Hf = (Wt * D) / (8 * sag);
  const T = Math.hypot(Hf, Wt / 2);
  const warn = [];
  if (D < 3 || D > 20) warn.push(`span ${fmt(D)} m is outside Treehouse Lab's 3–20 m bridge range`);
  if (sagPct < 3) warn.push('a tight line multiplies the pull on both trunks');
  return {
    kind: 'bridge',
    name: 'Rope bridge between two trees',
    sub: `${fmt(D)} m span at ${fmt(y)} m, ${fmt(sagPct, 0)}% sag, wide tree-saver slings both ends.`,
    attach: [
      { kind: 'sling', tree: A, y, load: T, th: pr.az },
      { kind: 'sling', tree: B, y: Math.max(0.3, y - (pr.dy || 0)), load: T, th: pr.az + Math.PI },
    ],
    lateral: [
      [A, { y, H: Hf }],
      [B, { y: Math.max(0.3, y - (pr.dy || 0)), H: Hf }],
    ],
    limbLoads: [],
    tabs: 0,
    swayOk: true,
    girdle: true,
    temporary: false,
    gapCm: 99,
    opaqueM2: D * 0.35,
    occupancy: 1,
    stagingM2: 8,
    buildDays: 1.5,
    weightKg: 9 * D + 8,
    cost: [300 + 45 * D, 600 + 80 * D],
    setupMin: 12 * 60,
    difficulty: 3,
    y,
    D,
    sag,
    sagPct,
    Hf,
    T,
    warn,
  };
}

// NEW in Nature Studio (not in Treehouse Lab): a woven net floor between two trees.
// Same parabolic-cable maths as the bridge; the net is wider (default 3 m), sags more
// (default 10 %) and carries up to 3 people; it packs out like a hammock.
export function genNet(A, B, p = {}) {
  const pr = A.spec.partner;
  if (!B || !pr) return { kind: 'net', name: 'Tree net', nofit: true, why: 'A net needs two trees.' };
  const D = pr.dist,
    y = p.y ?? clamp(Math.min(A.cb, B.cb) - 1, 2.5, 5),
    width = p.width ?? 3,
    sagPct = p.sagPct ?? 10,
    sag = (sagPct / 100) * D;
  const people = personN(p.people ?? 3, 0),
    wNet = 2.5 * width * G; // ~2.5 kg/m² knotless net
  const Wt = wNet * D + people,
    Hf = (Wt * D) / (8 * sag),
    T = Math.hypot(Hf, Wt / 2);
  const warn = [];
  if (D > 9) warn.push(`a ${fmt(D)} m net span is long; nets are usually under ~8 m`);
  if (D < 2.5) warn.push('trunks closer than 2.5 m: barely room to lie down');
  warn.push('net edge ropes are modelled as two lines, one strap per trunk (a real net uses 2–4 per tree)');
  return {
    kind: 'net',
    name: 'Tree net (packs out)',
    sub: `${fmt(D)}×${fmt(width)} m net at ${fmt(y)} m, ${fmt(sagPct, 0)}% sag, for ${p.people ?? 3}.`,
    attach: [
      { kind: 'strap', tree: A, y, load: T, th: pr.az },
      { kind: 'strap', tree: B, y: Math.max(0.3, y - (pr.dy || 0)), load: T, th: pr.az + Math.PI },
    ],
    lateral: [
      [A, { y, H: Hf }],
      [B, { y: Math.max(0.3, y - (pr.dy || 0)), H: Hf }],
    ],
    limbLoads: [],
    tabs: 0,
    swayOk: true,
    girdle: false,
    temporary: true,
    gapCm: 99,
    opaqueM2: D * width * 0.25,
    occupancy: 0.2,
    stagingM2: 4,
    buildDays: 0.1,
    weightKg: 2.5 * width * D + 4,
    cost: [250, 900],
    setupMin: 90,
    difficulty: 2,
    y,
    D,
    width,
    sag,
    sagPct,
    Hf,
    T,
    warn,
  };
}

// NEW in Nature Studio: a rope swing scored as one sling on a limb at a 3 g design load
// (Swing Lab's "full 90° drop" design force). Left up long-term it rubs the bark.
export function genSwing(A, B, p = {}) {
  const M = p.massKg ?? 80,
    F = 3 * M * G;
  let best = null;
  const scanned = A.limbs.filter((L) => L.fromScan);
  const cands = p.limb != null ? [A.limbs[p.limb]].filter(Boolean) : scanned.length ? scanned : A.limbs;
  for (const L of cands) {
    const xEnd = L.xh[L.xh.length - 1];
    const i = p.f != null ? limbPointAtX(L, p.f * xEnd) : limbPointAtX(L, Math.min(xEnd * 0.7, 4.5));
    const loads = [{ x: L.xh[i], F }],
      st = limbStress(L, loads);
    const sc = st.umax - L.y * 0.02;
    if (!best || sc < best.sc) best = { L, i, loads, st, sc };
  }
  if (!best) return { kind: 'swing', name: 'Rope swing', nofit: true, why: 'No limb to hang a rope from.' };
  const warn = [];
  if (!best.L.fromScan) warn.push('this limb is a modelled guess, not one the LiDAR found');
  return {
    kind: 'swing',
    name: 'Rope swing',
    sub: `One rope from a limb ${fmt(best.L.y)} m up, ${fmt(best.L.xh[best.i])} m out from the trunk.`,
    attach: [{ kind: 'sling', limb: best.L, i: best.i, load: F }],
    limbLoads: [[best.L, best.loads]],
    lateral: [],
    tabs: 0,
    swayOk: true,
    girdle: !p.packsOut,
    temporary: !!p.packsOut,
    gapCm: 99,
    opaqueM2: 0.1,
    occupancy: 0.1,
    stagingM2: 3,
    buildDays: 0.1,
    weightKg: 4,
    cost: [40, 150],
    setupMin: 45,
    difficulty: 2,
    limb: best.L.k,
    f: best.L.xh[best.i] / best.L.xh[best.L.xh.length - 1],
    warn,
  };
}

export function genCabin(A, B, p = {}) {
  const pr = A.spec.partner;
  const twoTree = p.twoTree ?? !!(B && pr && pr.dist >= 4.0 && pr.dist <= 6.5 && B.dbh * 100 >= 30);
  if (A.dbh * 100 < 45 && !twoTree && !p.force)
    return {
      kind: 'cabin',
      name: 'Tiny cabin',
      nofit: true,
      why: `A one-tree cabin wants a big trunk (DBH ≥ ~45 cm; this one ≈ ${fmt(A.dbh * 100, 0)} cm) or a partner 4–6.5 m away (room fits between the trunks).`,
    };
  const y = p.y ?? clamp(A.cb - 0.6, 2.6, 4.0),
    w = p.w ?? 3.6,
    l = p.l ?? 3.6,
    dead = 0.4 + 0.95,
    rot = p.rot ?? 0;
  const area = w * l,
    W = deckLoadN(area, dead);
  let tabs;
  if (twoTree && B && pr) {
    const yB = Math.max(0.3, y - (pr.dy || 0));
    tabs = [
      { kind: 'TAB', tree: A, y, th: pr.az },
      { kind: 'TAB', tree: A, y, th: pr.az + 2.2 },
      { kind: 'TAB-float', tree: B, y: yB, th: pr.az + Math.PI },
      { kind: 'TAB-float', tree: B, y: yB, th: pr.az + Math.PI - 2.2 },
      { kind: 'TAB', tree: A, y: y - 1.4, th: pr.az + 1.1 },
      { kind: 'TAB', tree: B, y: yB - 1.4, th: pr.az + Math.PI - 1.1 },
    ];
  } else
    tabs = tabSet(A, y, [
      { dy: 0, th: rot },
      { dy: 0, th: Math.PI + rot },
      { dy: -1.3, th: Math.PI / 2 + rot },
      { dy: -1.3, th: -Math.PI / 2 + rot },
      { dy: -1.3 - 0.6, th: Math.PI / 4 + rot },
      { dy: -1.3 - 0.6, th: Math.PI * 1.25 + rot },
    ]);
  tabs.forEach((t) => (t.load = (W / tabs.length) * 1.25));
  const warn = [];
  if (A.dbh * 100 < 45 && !twoTree)
    warn.push(`trunk ≈ ${fmt(A.dbh * 100, 0)} cm; Treehouse Lab wants ≥ ~45 cm for a one-tree cabin`);
  return {
    kind: 'cabin',
    name: twoTree ? 'Tiny cabin, two trees' : 'Tiny cabin on one trunk',
    sub: `${fmt(w)}×${fmt(l)} m cabin deck at ${fmt(y)} m, ${tabs.length} TABs${twoTree ? ', floating on the partner' : ''}.`,
    attach: tabs,
    limbLoads: [],
    lateral: [],
    tabs: tabs.length,
    swayOk: true,
    girdle: false,
    temporary: false,
    gapCm: 5,
    opaqueM2: area + 1.5,
    occupancy: 1,
    stagingM2: 45,
    buildDays: 14,
    weightKg: (area * dead * 1000) / G + 150,
    cost: [6000, 12000],
    setupMin: 14 * 8 * 60,
    difficulty: 5,
    y,
    w,
    l,
    rot,
    twoTree,
    D: pr?.dist,
    warn,
  };
}

// ---------------------------------------------------------------- scoring (A3)
export function scoreOption(o, A) {
  let umax = 0,
    uSelf = 0,
    worstLimb = null;
  for (const [L, loads] of o.limbLoads) {
    const st = limbStress(L, loads);
    if (st.umax > umax) {
      umax = st.umax;
      uSelf = st.uSelfMax;
      worstLimb = L;
    }
  }
  for (const t of o.attach)
    if (t.kind.startsWith('TAB')) {
      t.cap = settings.tabCapKN * 1000 * (t.tree.dbh > 0.55 ? 1.5 : 1);
      t.util = t.load / t.cap;
      umax = Math.max(umax, t.util);
    }
  for (const t of o.attach)
    if (!t.kind.startsWith('TAB') && t.limb) {
      const st = limbStress(t.limb, o.limbLoads.find((x) => x[0] === t.limb)[1]);
      t.util = st.umax;
    }
  let uTrunk = 0;
  for (const [T, lat] of o.lateral) {
    const u = Math.max(...trunkStress(T, [lat]));
    uTrunk = Math.max(uTrunk, u);
  }
  for (const t of o.attach) if (t.tree && !t.kind.startsWith('TAB')) t.util = uTrunk;
  umax = Math.max(umax, uTrunk);
  const viol = spacingViolations(o.attach.filter((a) => a.kind.startsWith('TAB')));
  const grow = WOOD[A.spec.wood].growthCmYr;
  const yrsGap = o.gapCm >= 99 ? Infinity : o.gapCm / grow;
  const c = {};
  c.pen = {
    v: clamp(1 - 0.12 * o.tabs - 0.25 * viol),
    why: o.tabs
      ? `${o.tabs} bolt${o.tabs > 1 ? 's' : ''} into living wood${viol ? `, ${viol} closer than ${settings.spacingIn} in` : ''}. Each is a permanent wound the tree must compartmentalise (CODIT).`
      : 'No penetrations: straps/slings only.',
  };
  c.load = {
    v: umax <= 0.5 ? 1 : clamp(1 - 1.4 * (umax - 0.5)),
    why: `Worst utilisation ${fmt(umax * 100, 0)}% of allowable (green MOR ${WOOD[A.spec.wood].mor} MPa ÷ SF ${settings.sf}${o.tabs ? `, TAB ${settings.tabCapKN} kN` : ''})${worstLimb ? `; limb's own weight alone uses ${fmt(uSelf * 100, 0)}%` : ''}.`,
  };
  let g = 1;
  const gw = [];
  if (!o.swayOk) {
    g -= 0.4;
    gw.push('rigid link between independently swaying trees');
  }
  if (o.girdle && !o.temporary) {
    g -= 0.25;
    gw.push('slings/rope left on bark long-term — re-seat each season or they girdle');
  }
  if (o.gapCm < 5) {
    g -= 0.2;
    gw.push('growth gap under 5 cm');
  }
  if (isFinite(yrsGap)) {
    if (yrsGap < 15) g -= 0.15;
    gw.push(`trunk closes the ${o.gapCm} cm gap in ≈ ${fmt(yrsGap, 0)} yr at ${grow} cm/yr radial growth`);
  }
  if (o.kind === 'twotree' || (o.kind === 'cabin' && o.twoTree))
    gw.push('floating bracket lets the partner sway freely');
  c.grow = {
    v: clamp(g),
    why: gw.length ? gw.join('; ') + '.' : 'Hangs free: moves with the tree, nothing to grow into.',
  };
  const shade = (o.opaqueM2 * o.occupancy) / A.crownArea;
  c.light = {
    v: clamp(1 - shade * 5),
    why: `Adds ${fmt(o.opaqueM2 * o.occupancy, 1)} m² of shade under a ${fmt(A.crownArea, 0)} m² crown${o.temporary ? ' (only while you are in it)' : ''}.`,
  };
  const crz = ((A.dbh * 100) / 2.54) * FT * WOOD[A.spec.wood].crzMult,
    crzA = Math.PI * crz * crz;
  const foot = o.stagingM2 * Math.min(1, o.buildDays / 5) + (o.kind === 'tab' || o.kind === 'cabin' ? 0.6 : 0);
  c.root = {
    v: clamp(1 - (foot / crzA) * 6),
    why: `Critical root zone r = ${fmt(crz, 1)} m (${WOOD[A.spec.wood].crzMult === 1.5 ? '1.5' : '1'} ft per inch DBH); build trampling ≈ ${fmt(o.stagingM2)} m² for ${fmt(o.buildDays)} day(s), no posts.`,
  };
  c.rev = {
    v: o.temporary ? 1 : clamp(0.95 - 0.07 * o.tabs - (o.kind === 'cabin' ? 0.15 : 0)),
    why: o.temporary
      ? 'Packs out completely; the tree is as you found it.'
      : o.tabs
        ? 'TABs stay in the tree for life once installed; the rest can come down.'
        : 'Comes down fully; check bark under slings.',
  };
  const W = settings.weights,
    sumW = Object.values(W).reduce((a, b) => a + b, 0) || 1;
  let nd = 0;
  for (const k in W) nd += W[k] * c[k].v;
  nd /= sumW;
  if (umax > 1) nd *= 0.5;
  o.comp = c;
  o.nd = nd;
  o.umax = umax;
  o.viol = viol;
  o.crz = crz;
  o.yrsGap = yrsGap;
  o.over = umax > 1;
  return o;
}

// Treehouse Lab's generateOptions(), minus the UI sort: every design the tree(s) can carry, ranked by score.
export function generateOptions(A, B) {
  linkPartner(A, B);
  const all = [
    genHammock(A, B),
    genPortaledge(A, B),
    genSuspended(A, B),
    genTabDeck(A, B),
    genBridge(A, B),
    genTwoTree(A, B),
    genCabin(A, B),
  ];
  const fit = all.filter((o) => !o.nofit).map((o) => scoreOption(o, A)),
    nofit = all.filter((o) => o.nofit);
  fit.sort((a, b) => b.nd - a.nd || a.setupMin - b.setupMin);
  return { fit, nofit };
}
