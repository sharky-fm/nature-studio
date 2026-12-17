// The tree models of the forest: a small set of archetypes, each grown once at load from a few numbers and then drawn
// many times, stretched to the measured height, crown width and crown base of every tree (shader.js, warp).
// Plain arrays, no three.js, no DOM: node can run it. The same seed always grows the same tree.
//
// How a tree grows: a trunk with a slight wander; points that want leaves, scattered in the crown's envelope in lobes
// (so that a crown has clumps and sky holes, like a real one); limbs that grow step by step towards the nearest of
// those points and fork where the points part ("space colonization", Runions et al. 2007); limb thickness by the pipe
// rule (the cross-section of a limb is the sum of what it feeds); leaf sprays (spray.js) on the thin ends.
//
// A part has a position and a `center`: for bark the middle line of its limb, for a leaf spray the point it hangs on.
// The shader moves centers with the crown and keeps the offset from them at true size, so stretching a crown never
// stretches a leaf, and a fat old trunk can carry a small crown.

import { sprayCard, clumpCard, CARD_INDEX, CLUMP_INDEX, TILE, tileUv } from './spray.js';

export function rng(seed) {
  let s = (seed * 2654435761) >>> 0;
  const f = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.pick = (a) => a[Math.floor(f() * a.length)];
  return f;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// H height, D crown width, base share of H where the crown starts, dbh trunk width at 1.3 m, stem share of H the trunk stays one stem,
// env(t) crown half-width from its bottom (0) to its top (1), lobes / pts crown clumps and leaf points, limbs where limbs may leave the trunk (m apart),
// up how much limbs turn upwards, spray leaf spray length in m, cards sprays near, hang droop of the sprays, flat how level they lie
const dome = (low, peak) => (t) => Math.pow(Math.sin(Math.PI * clamp(Math.pow(t, peak) * (1 - low) + low, 0, 1)), 0.62);
export const ARCHETYPES = [
  {
    name: 'tulip-tall',
    leaf: 'tulip',
    bark: 'poplar',
    H: 37,
    D: 10.5,
    base: 0.56,
    dbh: 0.62,
    stem: 0.9,
    env: dome(0.16, 0.85),
    lobes: 15,
    pts: 1680,
    limbs: 1.0,
    up: 0.3,
    spray: 1.25,
    cards: 1170,
    hang: 0.1,
    flat: 0.45,
    seed: 11,
  },
  {
    name: 'tulip-wide',
    leaf: 'tulip',
    bark: 'poplar',
    H: 35,
    D: 14,
    base: 0.46,
    dbh: 0.78,
    stem: 0.78,
    env: dome(0.2, 0.8),
    lobes: 19,
    pts: 2280,
    limbs: 1.2,
    up: 0.26,
    spray: 1.3,
    cards: 1480,
    hang: 0.1,
    flat: 0.45,
    seed: 23,
  },
  {
    name: 'oak-broad',
    leaf: 'oak',
    bark: 'oak',
    H: 27,
    D: 18,
    base: 0.3,
    dbh: 0.88,
    stem: 0.52,
    env: dome(0.24, 0.8),
    lobes: 24,
    pts: 2940,
    limbs: 1.3,
    up: 0.1,
    spray: 1.3,
    cards: 1790,
    hang: 0.15,
    flat: 0.5,
    seed: 37,
  },
  {
    name: 'oak-tall',
    leaf: 'oak',
    bark: 'oak',
    H: 31,
    D: 12.5,
    base: 0.46,
    dbh: 0.62,
    stem: 0.66,
    env: dome(0.2, 0.8),
    lobes: 17,
    pts: 2100,
    limbs: 1.1,
    up: 0.18,
    spray: 1.25,
    cards: 1360,
    hang: 0.15,
    flat: 0.45,
    seed: 41,
  },
  {
    name: 'beech',
    leaf: 'beech',
    bark: 'beech',
    H: 25,
    D: 13.5,
    base: 0.16,
    dbh: 0.56,
    stem: 0.74,
    env: dome(0.22, 0.62),
    lobes: 22,
    pts: 2580,
    limbs: 0.9,
    up: 0.12,
    spray: 1.15,
    cards: 1790,
    hang: 0.05,
    flat: 0.85,
    seed: 53,
  },
  {
    name: 'beech-tall',
    leaf: 'beech',
    bark: 'beech',
    H: 29,
    D: 10,
    base: 0.38,
    dbh: 0.46,
    stem: 0.8,
    env: dome(0.2, 0.75),
    lobes: 16,
    pts: 1920,
    limbs: 0.9,
    up: 0.2,
    spray: 1.1,
    cards: 1330,
    hang: 0.05,
    flat: 0.8,
    seed: 67,
  },
  {
    name: 'maple',
    leaf: 'maple',
    bark: 'beech',
    H: 24,
    D: 10.5,
    base: 0.3,
    dbh: 0.42,
    stem: 0.62,
    env: dome(0.2, 0.75),
    lobes: 16,
    pts: 1980,
    limbs: 0.8,
    up: 0.3,
    spray: 1.1,
    cards: 1360,
    hang: 0.1,
    flat: 0.5,
    seed: 71,
  },
  {
    name: 'maple-tall',
    leaf: 'maple',
    bark: 'poplar',
    H: 30,
    D: 9.5,
    base: 0.5,
    dbh: 0.44,
    stem: 0.7,
    env: dome(0.2, 0.8),
    lobes: 13,
    pts: 1620,
    limbs: 0.9,
    up: 0.3,
    spray: 1.15,
    cards: 1090,
    hang: 0.1,
    flat: 0.5,
    seed: 83,
  },
  {
    name: 'hickory',
    leaf: 'hickory',
    bark: 'oak',
    H: 31,
    D: 9,
    base: 0.42,
    dbh: 0.44,
    stem: 0.86,
    env: dome(0.2, 0.75),
    lobes: 14,
    pts: 1680,
    limbs: 1.0,
    up: 0.05,
    spray: 1.2,
    cards: 1090,
    hang: 0.25,
    flat: 0.5,
    seed: 97,
  },
  {
    name: 'hemlock',
    leaf: 'hemlock',
    bark: 'poplar',
    H: 24,
    D: 8.5,
    base: 0.1,
    dbh: 0.46,
    stem: 1,
    env: (t) => Math.pow(1 - t, 0.75) * (0.75 + 0.25 * smooth(0, 0.12, t)),
    lobes: 0,
    pts: 2700,
    limbs: 0.5,
    up: -0.1,
    spray: 1.35,
    cards: 1560,
    hang: 0.35,
    flat: 1,
    evergreen: true,
    seed: 101,
  },
  // the understory
  {
    name: 'understory',
    leaf: 'beech-s',
    bark: 'beech',
    H: 9,
    D: 5,
    base: 0.4,
    dbh: 0.11,
    stem: 0.85,
    env: dome(0.25, 0.7),
    lobes: 12,
    pts: 1200,
    limbs: 0.45,
    up: 0.05,
    spray: 0.66,
    cards: 430,
    hang: 0.05,
    flat: 1,
    seed: 113,
    small: true,
  },
  {
    name: 'young-maple',
    leaf: 'maple-s',
    bark: 'beech',
    H: 11,
    D: 4,
    base: 0.5,
    dbh: 0.12,
    stem: 0.85,
    env: dome(0.22, 0.75),
    lobes: 9,
    pts: 960,
    limbs: 0.5,
    up: 0.35,
    spray: 0.66,
    cards: 340,
    hang: 0.1,
    flat: 0.6,
    seed: 127,
    small: true,
  },
  {
    name: 'sapling',
    leaf: 'beech-s',
    bark: 'beech',
    H: 3.6,
    D: 2.1,
    base: 0.2,
    dbh: 0.032,
    stem: 0.95,
    env: dome(0.3, 0.75),
    lobes: 0,
    pts: 260,
    limbs: 0.24,
    up: 0.2,
    spray: 0.56,
    cards: 100,
    hang: 0.05,
    flat: 0.9,
    seed: 131,
    small: true,
  },
  {
    name: 'sapling-maple',
    leaf: 'maple-s',
    bark: 'beech',
    H: 3.0,
    D: 1.3,
    base: 0.34,
    dbh: 0.026,
    stem: 0.95,
    env: dome(0.35, 0.8),
    lobes: 0,
    pts: 150,
    limbs: 0.28,
    up: 0.45,
    spray: 0.52,
    cards: 62,
    hang: 0.1,
    flat: 0.6,
    seed: 137,
    small: true,
  },
  // shrubs: several stems from one foot. flare: how far the stems lean apart, arch: how much they bend over
  {
    name: 'shrub-spice',
    leaf: 'spice-s',
    bark: 'beech',
    H: 2.5,
    D: 2.4,
    base: 0.22,
    dbh: 0.026,
    stem: 0.62,
    env: dome(0.34, 0.85),
    lobes: 5,
    pts: 330,
    limbs: 0.2,
    up: 0.3,
    spray: 0.5,
    cards: 150,
    hang: 0,
    flat: 0.45,
    seed: 139,
    small: true,
    stems: 7,
    flare: 0.36,
    arch: 1.15,
  },
  {
    name: 'shrub-viburnum',
    leaf: 'maple-s',
    bark: 'beech',
    H: 1.4,
    D: 1.5,
    base: 0.26,
    dbh: 0.014,
    stem: 0.7,
    env: dome(0.4, 0.8),
    lobes: 0,
    pts: 130,
    limbs: 0.2,
    up: 0.5,
    spray: 0.44,
    cards: 58,
    hang: 0.05,
    flat: 0.9,
    seed: 149,
    small: true,
    stems: 6,
    flare: 0.34,
    arch: 1.0,
  },
  {
    name: 'shrub-hazel',
    leaf: 'beech-s',
    bark: 'beech',
    H: 3.8,
    D: 3.9,
    base: 0.3,
    dbh: 0.05,
    stem: 0.8,
    env: dome(0.45, 0.95),
    lobes: 6,
    pts: 360,
    limbs: 0.28,
    up: 0.1,
    spray: 0.58,
    cards: 150,
    hang: 0.05,
    flat: 0.85,
    seed: 151,
    small: true,
    stems: 4,
    flare: 0.28,
    arch: 1.5,
  },
  {
    name: 'shrub-bramble',
    leaf: 'spice-s',
    bark: 'oak',
    H: 1.0,
    D: 2.0,
    base: 0.1,
    dbh: 0.012,
    stem: 0.75,
    env: dome(0.5, 0.75),
    lobes: 0,
    pts: 190,
    limbs: 0.14,
    up: 0.1,
    spray: 0.45,
    cards: 96,
    hang: 0.1,
    flat: 0.6,
    seed: 157,
    small: true,
    stems: 8,
    flare: 0.3,
    arch: 1.25,
  },
];
export const archetypeIndex = Object.fromEntries(ARCHETYPES.map((a, i) => [a.name, i]));

// trunk radius at a share u of the trunk's height, 1 = at breast height; the same curve everywhere (trunks.js uses it too)
export const taper = (h, H, dbhR) => {
  // h metres up, H tree height, dbhR radius at 1.3 m
  const flare = 0.62 * Math.exp(-h / Math.max(0.22, dbhR * 1.15));
  return dbhR * (Math.pow(clamp(1 - (h - 1.3) / (H * 1.04 - 1.3), 0.02, 1.12), 0.78) + flare);
};

// ---------------------------------------------------------------- growing the skeleton
// (exported for js/world/forest/wood.js: the same seed grows the same skeleton the forest is drawn from, for a body that runs on it)
export function grow(A) {
  const R = rng(A.seed),
    { H, D, dbh } = A,
    yb = A.base * H,
    crown = H - yb,
    rad = D / 2;
  const nodes = []; // { x, y, z, p (parent), kids, trunk, r }
  const add = (x, y, z, p, trunk = false) => {
    nodes.push({ x, y, z, p, kids: 0, trunk, dx: 0, dy: 1, dz: 0, r: 0 });
    if (p >= 0) nodes[p].kids++;
    return nodes.length - 1;
  };
  // the trunk
  const stems = A.stems || 1,
    trunks = [],
    stepT = H < 5 ? 0.16 : A.small ? 0.3 : 0.6;
  for (let s = 0; s < stems; s++) {
    const a = (s / stems) * 6.283 + R() * 1.2,
      out = stems > 1 ? A.flare * (0.7 + 0.6 * R()) : 0,
      foot = stems > 1 ? A.D * (0.03 + 0.05 * R()) : 0,
      wob = A.small ? 0.05 : 0.05,
      f1 = R() * 6.28,
      f2 = R() * 6.28,
      top = H * A.stem * (stems > 1 ? 0.8 + 0.3 * R() : 1);
    let p = -1;
    const ids = [];
    for (let y = 0; y <= top + 1e-6; y += stepT) {
      const u = y / H,
        w = wob * dbh * 6 * smooth(0, 0.35, u),
        w2 = A.stem < 0.8 && u > A.base ? (u - A.base) * 1.4 : 0;
      p = add(
        Math.sin(u * 5 + f1) * w + Math.cos(a) * (foot + out * H * (y / H) ** (A.arch || 1) + w2),
        y,
        Math.cos(u * 4.2 + f2) * w + Math.sin(a) * (foot + out * H * (y / H) ** (A.arch || 1) + w2),
        p,
        true,
      );
      ids.push(p);
    }
    trunks.push(ids);
  }
  // where leaves want to be
  const at = [],
    inside = (x, y, z) => {
      const t = (y - yb) / crown;
      return t > 0 && t < 1 && Math.hypot(x, z) < rad * A.env(t);
    };
  const lobes = [];
  for (let i = 0; i < A.lobes; i++) {
    const t = 0.08 + (0.86 * (i + R())) / A.lobes,
      a = i * 2.39996 + R() * 0.9,
      e = rad * A.env(t),
      d = e * Math.sqrt(R.range(0.25, 1)) * 0.78;
    lobes.push([Math.cos(a) * d, yb + t * crown, Math.sin(a) * d, rad * R.range(0.3, 0.46)]);
  }
  for (let tries = 0; at.length < A.pts && tries < A.pts * 60; tries++) {
    let x, y, z;
    if (lobes.length && R() < 0.75) {
      const L = lobes[Math.floor(R() * lobes.length)],
        r = L[3] * Math.cbrt(R.range(0.2, 1)),
        u = R.range(-1, 1),
        a = R() * 6.283,
        q = Math.sqrt(1 - u * u);
      x = L[0] + r * q * Math.cos(a);
      y = L[1] + r * u * 0.72;
      z = L[2] + r * q * Math.sin(a);
    } else {
      const a = R() * 6.283,
        d = rad * Math.sqrt(R());
      x = Math.cos(a) * d;
      z = Math.sin(a) * d;
      y = yb + R() * crown;
    }
    if (inside(x, y, z)) at.push([x, y, z]);
  }
  // only some trunk nodes may send out a limb, one every `limbs` metres
  const open = [];
  for (const ids of trunks) {
    let last = -9;
    for (const i of ids) {
      const y = nodes[i].y;
      if (y > yb * 0.86 && y - last >= A.limbs * R.range(0.75, 1.25)) {
        open.push(i);
        last = y;
      }
    }
    if (!open.includes(ids.at(-1))) open.push(ids.at(-1));
  }
  const step = A.small ? Math.max(0.1, D * 0.045) : 0.5,
    kill = step * 1.75,
    reach = rad * 1.3 + 2;
  const N = 24000,
    pullX = new Float32Array(N),
    pullY = new Float32Array(N),
    pullZ = new Float32Array(N),
    pullN = new Uint16Array(N);
  // points as plain columns (place, nearest node, its distance): these loops are most of what a tree costs, and a forest has eighteen
  let M = at.length;
  const PX = Float64Array.from(at, (a) => a[0]),
    PY = Float64Array.from(at, (a) => a[1]),
    PZ = Float64Array.from(at, (a) => a[2]),
    PN = new Int32Array(M).fill(-1),
    PD = new Float64Array(M).fill(reach * reach);
  const letGo = (i) => {
    for (let j = 0; j < M; j++)
      if (PN[j] === i) {
        PN[j] = -1;
        PD[j] = reach * reach;
      }
  };
  let FX = new Float64Array(1024),
    FY = new Float64Array(1024),
    FZ = new Float64Array(1024);
  let fresh = open;
  for (let it = 0; it < 120 && M && fresh.length; it++) {
    const F = fresh.length;
    if (F > FX.length) {
      FX = new Float64Array(F * 2);
      FY = new Float64Array(F * 2);
      FZ = new Float64Array(F * 2);
    }
    fresh.forEach((i, f) => {
      FX[f] = nodes[i].x;
      FY[f] = nodes[i].y;
      FZ[f] = nodes[i].z;
    });
    const wood = it === 0 && !A.evergreen,
      kill2 = it ? kill * kill : -1;
    let left = 0; // only new nodes have to be looked at; a point that one of them has come close to is done
    for (let j = 0; j < M; j++) {
      const x = PX[j],
        y = PY[j],
        z = PZ[j];
      let bd = PD[j],
        bi = PN[j],
        done = false;
      for (let f = 0; f < F; f++) {
        const dx = x - FX[f],
          dy = y - FY[f],
          dz = z - FZ[f];
        let d = dx * dx + dy * dy + dz * dz;
        if (d < kill2) {
          done = true;
          break;
        }
        if (wood && dy < 0.1 * Math.sqrt(d)) d *= 2.6; // limbs leave the trunk upwards
        if (d < bd) {
          bd = d;
          bi = fresh[f];
        }
      }
      if (done) continue;
      PX[left] = x;
      PY[left] = y;
      PZ[left] = z;
      PD[left] = bd;
      PN[left++] = bi;
    }
    M = left;
    const touched = [];
    for (let j = 0; j < M; j++) {
      const i = PN[j];
      if (i < 0) continue;
      const n = nodes[i],
        dx = PX[j] - n.x,
        dy = PY[j] - n.y,
        dz = PZ[j] - n.z,
        l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      if (!pullN[i]) {
        touched.push(i);
        pullX[i] = pullY[i] = pullZ[i] = 0;
      }
      pullX[i] += dx / l;
      pullY[i] += dy / l;
      pullZ[i] += dz / l;
      pullN[i]++;
    }
    fresh = [];
    for (const i of touched) {
      const n = nodes[i];
      let x = pullX[i],
        y = pullY[i],
        z = pullZ[i],
        l = Math.hypot(x, y, z) || 1;
      pullN[i] = 0;
      if ((n.kids > 3 && !n.trunk) || nodes.length > N - 2) {
        letGo(i);
        continue;
      }
      x /= l;
      y /= l;
      z /= l;
      const keep = n.trunk ? 0 : 0.85;
      x += n.dx * keep + R.range(-0.22, 0.22);
      y += n.dy * keep + A.up * 0.5 + R.range(-0.14, 0.14);
      z += n.dz * keep + R.range(-0.22, 0.22);
      if (n.trunk && n.y > H * A.stem - stepT * 1.5) y += 0.7;
      l = Math.hypot(x, y, z) || 1;
      if (!n.trunk && (x * n.dx + y * n.dy + z * n.dz) / l < 0.35) {
        letGo(i);
        continue;
      } // a limb does not turn back on itself
      const s = step * R.range(0.85, 1.15),
        k = add(n.x + (x / l) * s, n.y + (y / l) * s, n.z + (z / l) * s, i);
      Object.assign(nodes[k], { dx: x / l, dy: y / l, dz: z / l });
      fresh.push(k);
    }
  }
  // growing in steps leaves kinks; every limb is pulled towards the middle of its neighbours a few times
  const on = nodes.map(() => -1),
    sz = new Uint16Array(nodes.length).fill(1);
  for (let i = nodes.length - 1; i > 0; i--) {
    const p = nodes[i].p;
    if (p >= 0) {
      sz[p] += sz[i];
      if (on[p] < 0 || sz[i] > sz[on[p]]) on[p] = i;
    }
  }
  for (let round = 0; round < (H < 5 ? 9 : A.small ? 6 : 4); round++)
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.trunk || on[i] < 0) continue;
      const a = nodes[n.p],
        b = nodes[on[i]];
      n.x = n.x * 0.5 + (a.x + b.x) * 0.25;
      n.y = n.y * 0.5 + (a.y + b.y) * 0.25;
      n.z = n.z * 0.5 + (a.z + b.z) * 0.25;
    }
  // thickness by the pipe rule, from the tips down (children always come after their parent)
  const tip = H < 5 ? 0.0022 : A.small ? 0.004 : 0.013,
    e = 2.15,
    sum = new Float64Array(nodes.length);
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (!n.trunk || !n.kids) n.r = Math.pow(sum[i] + (n.kids ? 0 : tip ** e), 1 / e);
    if (n.p >= 0) sum[n.p] += n.r ** e;
    if (n.trunk) sum[i] = sum[i];
  }
  const tr = (y) => taper(y, H * Math.min(1, A.stem + 0.12), dbh / 2);
  let fat = 0;
  for (const n of nodes) if (!n.trunk && nodes[n.p].trunk) fat = Math.max(fat, n.r / tr(n.y));
  const scale = Math.min(3, (A.small ? 0.3 : 0.5) / (fat || 1));
  for (const n of nodes)
    n.r = n.trunk ? tr(n.y) / Math.sqrt(stems) : Math.max(tip, n.r * mix(1, scale, smooth(tip * 1.5, tip * 8, n.r)));
  return { nodes, trunks, lobes, R };
}

// ---------------------------------------------------------------- meshes
// Points and triangles in arrays that double when they are full: lists of numbers, one object each, kept the garbage collector busy a third of the time
const wider = (a, n) => {
  const b = new a.constructor(Math.max(n, a.length * 2));
  b.set(a);
  return b;
};
class Mesh {
  constructor(room = 1024) {
    this.n = 0;
    this.t = 0;
    this.pos = new Float32Array(room * 3);
    this.cen = new Float32Array(room * 3);
    this.nor = new Int8Array(room * 4);
    this.uv = new Float32Array(room * 2);
    this.aux = new Uint8Array(room * 4);
    this.idx = new Uint32Array(room * 3);
  }
  v(px, py, pz, cx, cy, cz, nx, ny, nz, u, v, a, b, c, d) {
    const i = this.n++,
      p = i * 3,
      q = i * 4;
    if (q + 4 > this.nor.length) for (const k of ['pos', 'cen', 'nor', 'uv', 'aux']) this[k] = wider(this[k], 0);
    const { pos, cen, nor, aux } = this;
    pos[p] = px;
    pos[p + 1] = py;
    pos[p + 2] = pz;
    cen[p] = cx;
    cen[p + 1] = cy;
    cen[p + 2] = cz;
    nor[q] = Math.round(clamp(nx, -1, 1) * 127);
    nor[q + 1] = Math.round(clamp(ny, -1, 1) * 127);
    nor[q + 2] = Math.round(clamp(nz, -1, 1) * 127);
    this.uv[i * 2] = u;
    this.uv[i * 2 + 1] = v;
    aux[q] = Math.round(clamp(a, 0, 1) * 255);
    aux[q + 1] = Math.round(clamp(b, 0, 1) * 255);
    aux[q + 2] = Math.round(clamp(c, 0, 1) * 255);
    aux[q + 3] = Math.round(clamp(d, 0, 1) * 255);
    return i;
  }
  tri(a, b, c) {
    const t = this.t;
    if (t + 3 > this.idx.length) this.idx = wider(this.idx, 0);
    this.idx[t] = a;
    this.idx[t + 1] = b;
    this.idx[t + 2] = c;
    this.t = t + 3;
  }
  // a shape of points b0 + list
  add(b0, list) {
    for (let i = 0; i < list.length; i += 3) this.tri(b0 + list[i], b0 + list[i + 1], b0 + list[i + 2]);
  }
  pack() {
    const n = this.n,
      I = this.idx.subarray(0, this.t);
    return {
      position: this.pos.slice(0, n * 3),
      center: this.cen.slice(0, n * 3),
      normal: this.nor.slice(0, n * 4),
      uv: this.uv.slice(0, n * 2),
      aux: this.aux.slice(0, n * 4),
      index: n > 65535 ? I.slice() : Uint16Array.from(I),
      tris: this.t / 3,
    };
  }
}

export const SPRAY = 17;
const BARK_M = 0.5; // one bark picture covers this many metres round a trunk, and BARK_UP times as many along it
const BARK_UP = 1.7;
// one limb: a tube along the nodes `ids`, starting inside its parent. aux = [light that gets in, phase, how far out on the limb, -]
function tube(M, nodes, ids, sides, A, deep) {
  const n = ids.length;
  if (n < 2) return;
  const P = ids.map((i) => nodes[i]),
    rep = Math.max(1, Math.round((2 * Math.PI * (P[0].trunk ? P[Math.min(4, n - 1)] : P[0]).r) / BARK_M));
  let nx = 1,
    ny = 0,
    nz = 0,
    len = 0;
  const base = M.n;
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)],
      b = P[Math.min(n - 1, i + 1)];
    let tx = b.x - a.x,
      ty = b.y - a.y,
      tz = b.z - a.z;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    if (i === 0 && Math.abs(tx) > 0.9) {
      nx = 0;
      nz = 1;
    }
    let d = nx * tx + ny * ty + nz * tz;
    nx -= d * tx;
    ny -= d * ty;
    nz -= d * tz;
    d = Math.hypot(nx, ny, nz) || 1;
    nx /= d;
    ny /= d;
    nz /= d;
    const bx = ty * nz - tz * ny,
      by = tz * nx - tx * nz,
      bz = tx * ny - ty * nx;
    if (i) len += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y, P[i].z - P[i - 1].z);
    const r =
        i === 0 && !P[0].trunk
          ? Math.min(P[0].r, P[1].r * 1.5)
          : i < n - 1 || (P[i].trunk && A.H > 5)
            ? P[i].r
            : P[i].r * 0.35,
      ao = deep(P[i]);
    for (let k = 0; k <= sides; k++) {
      const th = (k / sides) * Math.PI * 2,
        c = Math.cos(th),
        s = Math.sin(th);
      let rr = r;
      if (P[i].trunk && P[i].y < 1.6 && !A.small)
        rr *= 1 + (0.16 * Math.sin(th * 5 + A.seed) + 0.08 * Math.sin(th * 3 + 1)) * Math.exp(-P[i].y / 0.45); // roots push out where the trunk meets the ground
      const ox = nx * c + bx * s,
        oy = ny * c + by * s,
        oz = nz * c + bz * s;
      M.v(
        P[i].x + ox * rr,
        P[i].y + oy * rr,
        P[i].z + oz * rr,
        P[i].x,
        P[i].y,
        P[i].z,
        ox,
        oy,
        oz,
        (k / sides) * rep,
        len / BARK_M / BARK_UP,
        ao,
        0,
        P[i].trunk ? 0 : clamp(1 - r / 0.12, 0, 1),
        0,
      );
    }
  }
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < sides; k++) {
      const a = base + i * (sides + 1) + k,
        b = a + sides + 1;
      M.tri(a, a + 1, b);
      M.tri(b, a + 1, b + 1);
    }
}

// limbs as chains: from a fork always on along the thickest child
export function chains(nodes, trunks) {
  const kids = nodes.map(() => []);
  nodes.forEach((n, i) => {
    if (n.p >= 0) kids[n.p].push(i);
  });
  const out = trunks.map((ids) => ids.slice()),
    stack = [];
  for (const ids of trunks) {
    // where the trunk ends its thickest limb carries on
    const end = ids.at(-1);
    let best = -1;
    for (const k of kids[end]) if (best < 0 || nodes[k].r > nodes[best].r) best = k;
    for (const i of ids) for (const k of kids[i]) if (!nodes[k].trunk) stack.push([i, k]);
  }
  while (stack.length) {
    const [p, k0] = stack.pop(),
      ids = [p];
    let k = k0;
    for (;;) {
      ids.push(k);
      const c = kids[k];
      if (!c.length) break;
      let best = c[0];
      for (const q of c) if (nodes[q].r > nodes[best].r) best = q;
      for (const q of c) if (q !== best) stack.push([k, q]);
      k = best;
    }
    out.push(ids);
  }
  return out;
}
const thin = (ids, keep, nodes) =>
  ids.filter(
    (id, i) => i === 0 || i === ids.length - 1 || i === 1 || (nodes[id].y < 1.4 && nodes[id].trunk) || i % keep === 0,
  );

// The meshes of one archetype: { A, dims, lod: [{ bark, leaf }, { bark, leaf }], twig }; the second one is also what the far pictures are taken of
const PICTURES_AT = { tiles: Object.fromEntries(Object.keys(TILE).map((k) => [k, { uv: tileUv(k) }])) };
export function buildArchetype(A, atlas = PICTURES_AT) {
  const { nodes, trunks, R } = grow(A),
    { H, D } = A,
    yb = A.base * H,
    crown = H - yb,
    rad = D / 2,
    cy = yb + crown * 0.45;
  const depthIn = (x, y, z) => {
    const t = clamp((y - yb) / crown, 0.02, 0.98),
      e = Math.max(0.2, rad * A.env(t));
    return clamp(Math.max(Math.hypot(x, z) / e, Math.abs(t - 0.45) / 0.55), 0, 1);
  }; // 0 in the middle of the crown, 1 at its skin
  const deep = (n) => (n.y < yb ? 1 : mix(0.5, 1, smooth(0.15, 0.95, depthIn(n.x, n.y, n.z))));
  // a finer foot of the trunk, for the roots
  for (const ids of trunks)
    if (!A.small) {
      const a = nodes[ids[0]],
        b = nodes[ids[1]],
        fine = [];
      for (const y of [0.12, 0.28]) {
        nodes.push({ ...a, x: mix(a.x, b.x, y / b.y), y, z: mix(a.z, b.z, y / b.y), r: taper(y, H, A.dbh / 2) });
        fine.push(nodes.length - 1);
      }
      nodes.push({ ...a, y: -0.6, r: a.r * 1.1 });
      ids.splice(0, 1, nodes.length - 1, ids[0], ...fine);
    } else {
      nodes.push({ ...nodes[ids[0]], y: -0.15 });
      ids.unshift(nodes.length - 1);
    }
  const C = chains(nodes, trunks),
    drawn = new Set(),
    bark = [new Mesh(), new Mesh()];
  const size = C.map((ids) => nodes[ids[1]].r * Math.sqrt(ids.length)).sort((a, b) => b - a);
  const cut1 = size[Math.min(size.length - 1, A.H < 5 ? 14 : A.small ? 8 : 22)] ?? 0;
  C.forEach((ids, i) => {
    const r = nodes[ids[1]].r,
      trunk = i < trunks.length;
    if (trunk || r > (H < 5 ? 0.0018 : A.small ? 0.0036 : 0.0125)) {
      const on = thin(ids, A.small ? 1 : 2, nodes);
      for (const id of on) drawn.add(id);
      tube(bark[0], nodes, on, trunk ? (A.small ? 6 : 14) : r > 0.09 ? 8 : r > 0.04 ? 5 : 3, A, deep);
    }
    if (trunk || r * Math.sqrt(ids.length) >= cut1)
      tube(bark[1], nodes, thin(ids, trunk ? 5 : 4, nodes), trunk ? (A.small ? 3 : 7) : 3, A, deep);
  });
  // leaf sprays: on the thin ends, more of them further out
  const hold = [];
  nodes.forEach((n, i) => {
    if (!n.trunk && n.r < (H < 5 ? 0.0065 : A.small ? 0.012 : 0.035)) hold.push(i);
    if (A.small && n.trunk && n.y > H * A.stem * 0.8) hold.push(i);
  });
  const sprays = [],
    want = A.cards,
    per = want / Math.max(1, hold.length);
  for (const i of hold) {
    const n = nodes[i],
      q = n.kids ? 0.75 : 1.6;
    let k = Math.floor(per * q + R());
    for (; k > 0; k--) {
      const a = R() * 6.283,
        out = Math.hypot(n.x, n.z) || 1; // along the twig, outwards, and anywhere
      let dx = n.dx * 0.9 + (n.x / out) * 0.5 + Math.cos(a) * 0.95,
        dy = n.dy * 0.5 + R.range(-0.35, 0.55) - A.hang,
        dz = n.dz * 0.9 + (n.z / out) * 0.5 + Math.sin(a) * 0.95;
      dy *= mix(1, 0.35, A.flat);
      const l = Math.hypot(dx, dy, dz);
      dx /= l;
      dy /= l;
      dz /= l;
      // the spray's own normal: level for beech and hemlock, any way for an oak
      let ux = R.range(-1, 1) * (1 - A.flat * 0.75),
        uy = mix(R.range(-0.4, 1), 1, A.flat),
        uz = R.range(-1, 1) * (1 - A.flat * 0.75);
      const d = ux * dx + uy * dy + uz * dz;
      ux -= d * dx;
      uy -= d * dy;
      uz -= d * dz;
      const m = Math.hypot(ux, uy, uz) || 1;
      let s = A.spray * R.range(0.72, 1.15);
      s = Math.max(A.spray * 0.5, s - Math.max(0, Math.hypot(n.x + dx * s, n.z + dz * s) - rad - A.spray * 0.85)); // the crown keeps its width
      sprays.push({
        x: n.x,
        y: n.y,
        z: n.z,
        dx,
        dy,
        dz,
        nx: ux / m,
        ny: uy / m,
        nz: uz / m,
        s,
        ph: R(),
        t: R(),
        o: R(),
        v: sprays.length % 2,
        i,
      });
    }
  }
  // how open a spray hangs: the sprays above it and outside it (towards the light) that stand in its way
  const cell = A.small ? 0.8 : 1.6,
    grid = new Map(),
    key = (x, y, z) =>
      (Math.floor(x / cell) + 64) * 16384 + (Math.floor(y / cell) + 8) * 128 + Math.floor(z / cell) + 64;
  for (const s of sprays) {
    const k = key(s.x, s.y, s.z);
    (grid.get(k) || grid.set(k, []).get(k)).push(s);
  }
  for (const s of sprays) {
    let ox = s.x / rad,
      oy = ((s.y - cy) / (crown * 0.5)) * 0.7 + 0.75,
      oz = s.z / rad;
    const l = Math.hypot(ox, oy, oz);
    ox /= l;
    oy /= l;
    oz /= l;
    s.w = 0;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++)
          for (const q of grid.get(key(s.x + i * cell, s.y + j * cell, s.z + k * cell)) || []) {
            const dx = q.x - s.x,
              dy = q.y - s.y,
              dz = q.z - s.z,
              d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (d < 0.05 || d > cell) continue;
            s.w += Math.max(0, (dx * ox + dy * oy + dz * oz) / d) * (1 - d / cell);
          }
  }
  const mean = sprays.reduce((a, s) => a + s.w, 0) / sprays.length || 1;
  for (const s of sprays)
    s.open =
      clamp(Math.exp((-0.75 * s.w) / mean) * 1.5, 0.12, 1) * mix(0.55, 1, smooth(0.2, 0.95, depthIn(s.x, s.y, s.z)));
  const leaf = [new Mesh(), new Mesh()],
    base = A.leaf.split('-')[0],
    T = [atlas.tiles[A.leaf + 0], atlas.tiles[A.leaf + 1]],
    W = [atlas.tiles.twig0, atlas.tiles.twig1],
    twig = new Mesh();
  // One spray as a bent card (spray.js). The same spray is drawn leaf by leaf when the camera is near (close-leaves.js reads `sprays` below)
  const card = (M, s, size, tiles) => {
    const bx = s.dy * s.nz - s.dz * s.ny,
      by = s.dz * s.nx - s.dx * s.nz,
      bz = s.dx * s.ny - s.dy * s.nx,
      f = s.o > 0.5 ? -size : size,
      [u0, v0, uw, vh] = tiles[s.v].uv,
      b0 = M.n,
      round = 0.6;
    // normals point out of the crown (and out of its clump), not out of the card: that is what makes a crown light softly
    const ex = s.x / rad,
      ey = (s.y + s.dy * size * 0.4 - cy) / (crown * 0.5),
      ez = s.z / rad;
    sprayCard((x, y, z, u, v) => {
      const px = bx * x * f + s.dx * y * size + s.nx * z * size,
        py = by * x * f + s.dy * y * size + s.ny * z * size,
        pz = bz * x * f + s.dz * y * size + s.nz * z * size;
      const nx = ex * 1.1 + (px * round) / size + s.nx * 0.3,
        ny = ey * 0.9 + 0.3 + (py * round) / size + s.ny * 0.3,
        nz = ez * 1.1 + (pz * round) / size + s.nz * 0.3,
        l = Math.hypot(nx, ny, nz) || 1;
      M.v(
        s.x + px,
        s.y + py,
        s.z + pz,
        s.x,
        s.y,
        s.z,
        nx / l,
        ny / l,
        nz / l,
        u0 + uw * u,
        v0 + vh * v,
        s.open,
        s.ph,
        v,
        s.t,
      );
    });
    M.add(b0, CARD_INDEX);
  };
  // a patch of crown (spray.js clumpCard)
  const clumps = [0, 1, 2].map((v) => atlas.tiles[`${base === 'spice' ? 'hickory' : base}-clump${v}`]);
  const level = smooth(0.6, 1, A.flat),
    patch = (M, s, size) => {
      const f = R.range(-0.8, 0.8),
        l0 = Math.hypot(s.x, s.y - cy, s.z) || 1,
        k = level * 0.6;
      let nx = (s.x / l0 + R.range(-0.75, 0.75)) * (1 - k),
        ny = ((s.y - cy) / l0) * 0.8 + 0.2 + R.range(-0.6, 0.6) + k * 1.2,
        nz = (s.z / l0 + R.range(-0.75, 0.75)) * (1 - k);
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l; // faces out of the crown, more or less; a beech or a hemlock carries its leaves in level layers
      let dx = -ny * nx + f * nz,
        dy = 1 - ny * ny,
        dz = -ny * nz - f * nx;
      const m = Math.hypot(dx, dy, dz) || 1;
      dx /= m;
      dy /= m;
      dz /= m; // the ridge: upwards, turned a little
      const bx = dy * nz - dz * ny,
        by = dz * nx - dx * nz,
        bz = dx * ny - dy * nx,
        h = size / 2,
        [u0, v0, uw, vh] = clumps[Math.floor(s.ph * 2.999)].uv,
        b0 = M.n;
      clumpCard(
        (x, y, z, u, v) => {
          const px = (bx * x + dx * y + nx * z) * h,
            py = (by * x + dy * y + ny * z) * h,
            pz = (bz * x + dz * y + nz * z) * h;
          const qx = (s.x / rad) * 1.1 + (px * 0.9) / size,
            qy = ((s.y - cy) / (crown * 0.5)) * 0.9 + 0.3 + (py * 0.9) / size,
            qz = (s.z / rad) * 1.1 + (pz * 0.9) / size,
            q = Math.hypot(qx, qy, qz) || 1;
          M.v(
            s.x + px,
            s.y + py,
            s.z + pz,
            s.x,
            s.y,
            s.z,
            qx / q,
            qy / q,
            qz / q,
            u0 + uw * u,
            v0 + vh * v,
            s.open * mix(0.9, 1, y * 0.5 + 0.5),
            s.ph,
            y * 0.5 + 0.5,
            s.t,
          );
        },
        Math.floor(s.o * 4),
      );
      M.add(b0, CLUMP_INDEX);
    };
  // `share` of the sprays as clumps, `size` times as large; smaller at the skin of the crown, so that its outline stays fine
  const patches = (M, share, size, from = 0, to = 1) => {
    const n = Math.round(sprays.length * share);
    for (let i = 0; i < n; i++) {
      const s = sprays[Math.floor(((i + 0.5) * sprays.length) / n)],
        q = depthIn(s.x, s.y, s.z);
      if (q >= from && q <= to) patch(M, s, s.s * size * mix(1.12, 0.74, smooth(0.45, 1, q)));
    }
  };
  for (const s of sprays) card(leaf[0], s, s.s, T);
  patches(leaf[0], A.evergreen ? 0.6 : 0.2, A.small ? 1.1 : 1.35, 0.1, 0.9); // what fills the crown behind the sprays
  if (A.small) {
    // small crowns made of clumps look clipped: fewer, larger sprays
    const n = Math.round(sprays.length * (H < 5 ? 0.6 : 0.56));
    for (let i = 0; i < n; i++) {
      const s = sprays[Math.floor(((i + 0.5) * sprays.length) / n)];
      card(leaf[1], s, s.s * (H < 5 ? 1.2 : 1.42), T);
    }
    if (H > 5) patches(leaf[1], 0.14, 1.1, 0.1, 0.9);
  } else {
    patches(leaf[1], 0.36, 1.55, 0.3); // the light version: clumps, none in the middle of the crown, where nobody sees them,
    sprays.forEach((s, i) => {
      if (i % 5 === 1 && depthIn(s.x, s.y, s.z) > 0.66) card(leaf[1], s, s.s * 1.3, T);
    }); // and single sprays at its skin, for the outline
  }
  // without leaves: a quarter of the sprays as bare twigs, those that sit on a point where the wood really is drawn; after those some more, for the far pictures alone, where they make the haze of a winter crown
  {
    const ends = new Set(),
      on = sprays.filter((q) => drawn.has(q.i));
    let left = Math.round(sprays.length * 0.28); // one on every end of a limb first
    for (const q of on)
      if (!nodes[q.i].kids && !ends.has(q.i) && left > 0) {
        ends.add(q.i);
        q.bare = true;
        left--;
      }
    const more = on.filter((q) => !q.bare);
    for (let k = 0; k < left; k++) more[Math.floor(((k + 0.5) * more.length) / left)].bare = true;
  }
  let bare = 0;
  if (!A.evergreen)
    for (const rest of [false, true]) {
      sprays.forEach((q, i) => {
        if (rest ? !q.bare && i % 4 === 2 : q.bare)
          card(twig, { ...q, dy: Math.abs(q.dy) }, q.s * (rest ? 0.9 : 1.25), W);
      });
      if (!rest) bare = twig.t;
    }
  // sprays nearest the skin first is not needed: the draw order inside one tree hardly matters next to the order of the trees
  // every spray as SPRAY numbers for close-leaves.js: place, length (below 0: mirrored) | direction, phase | upper side, how open it hangs | the way the crown faces there | tint, which of the two + 2 when it stays as a bare twig in winter. Sorted by height
  const data = new Float32Array(sprays.length * SPRAY);
  sprays
    .map((q) => ({ ...q, v: q.v + (q.bare ? 2 : 0) }))
    .sort((a, b) => a.y - b.y)
    .forEach((q, i) =>
      data.set(
        [
          q.x,
          q.y,
          q.z,
          q.o > 0.5 ? -q.s : q.s,
          q.dx,
          q.dy,
          q.dz,
          q.ph,
          q.nx,
          q.ny,
          q.nz,
          q.open,
          (q.x / rad) * 1.1,
          ((q.y + q.dy * q.s * 0.4 - cy) / (crown * 0.5)) * 0.9 + 0.3,
          (q.z / rad) * 1.1,
          q.t,
          q.v,
        ],
        i * SPRAY,
      ),
    );
  return {
    A,
    data,
    dims: { H, D, yb, rad, r: A.dbh / 2, cy, crown },
    lod: [
      { bark: bark[0].pack(), leaf: leaf[0].pack() },
      { bark: bark[1].pack(), leaf: leaf[1].pack() },
    ],
    twig: twig.pack(),
    bare,
    sprays: sprays.length,
    nodes: nodes.length,
  };
}
