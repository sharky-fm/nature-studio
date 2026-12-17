// Animals living round a player on their own: animaJS's wildlife simulation (vendor/animajs/wildlife.js, MIT) kept full round
// wherever he goes. No page, no meshes, no three.js: runs in node. The picture of it: js/wildlife/look.js.
//
//   const living = createLiving({ host, amount: 'some' });          amount: 'some' | 'lots' (js/wildlife/cast.js AMOUNT)
//   living.step(dt, { player: { x, z, speed }, eye: { x, y, z } });  once a frame; s, m, m/s
//   living.world      animaJS's world: .actors (each { id, key, x, y, z, heading, state, alert, ... }), .events
//   living.wanted     the model files it would like, most wanted first: [{ pack, insect }] (load them, then say so with has)
//
// host (the world it lives in; all optional but groundAt and habitatAt):
//   groundAt(x, z) → m                 the ground's height
//   habitatAt(x, z) → a habitat of js/wildlife/cast.js ('meadow', 'woodland', 'water', ...) or null where nothing lives (a house)
//   waterAt(x, z) → m | NaN            the height of the water's face there, NaN where there is none
//   trees(x, z, reach) → [{ x, z, r, H, base }]   trunks whose foot is within reach (m): birds perch in them, nobody stands in them
//   solid(x, y, z) → boolean           inside rock
//   inView(x, z) → boolean             the camera sees that spot: new animals rather come where he does not look
//   has(key) → boolean                 the model of this animal is loaded (an animal is only placed once it can be drawn)
//   bounds { minX, maxX, minZ, maxZ }  where they may go at all (m)
//   site { month, hour, weather }      animaJS's site: weather 'sun' | 'cloud' | 'rain'; change it with living.setSite({ ... })
//
// How: one animaJS world for the whole level. Round the player (radius of the amount) the ground is read in squares of CELL metres and
// given food and shelter (patches: flowers on grass, litter and branches in a wood, reeds by the water); squares he has left behind lose
// theirs. Every MANAGE seconds the animals too far away go and new ones come, out of sight if it can be, so that about `total` live
// round him, each kind on its own ground and each no farther than its size allows (a bee near, a deer far). Everything else, where they
// go, what they eat, how they run from him, is animaJS's: near ones are worked out 30 times a second, farther ones 10 and 2 (near, far).
// What it does not do: keep the animals when he goes away and comes back (new ones come), share them with other players (each sees
// his own), or let them climb onto things the host does not know.
import { createWildlife, wildlifeProfiles } from '../../vendor/animajs/wildlife.js';
import { animalActivity } from '../../vendor/animajs/ecology.js';
import { animalSpecies } from '../../vendor/animajs/animals.js';
import { AMOUNT, BIOME, HABITATS, HOUR, MONTH, NEAREST, SPAN, castOf } from './cast.js';

// ---- the numbers one would want to change
export const LIVING = {
  cell: 12, // m: the squares the ground is read in, for food and shelter
  keepCells: 24, // m: a square stays this much longer than the radius
  manage: 0.25, // s: how often animals come and go
  comeAtOnce: 2, // new animals per look round (more while it is still empty)
  goneAt: 1.35, // an animal goes when it is this many times its own distance from the player
  survey: 2, // s: how often the kinds of ground round him are counted
  samples: 48, // spots read to count them
  near: 10, // m: closer to the player or the camera: worked out 30 times a second; up to far 10 times, beyond 2 times
  far: 35,
  needRate: 0.35, // how fast they get hungry and tired, against animaJS's own
};
// food and shelter on each kind of ground: [kind, height above the ground (m), cover 0..1]. Kinds are animaJS's (life-profiles.js)
const PATCHES = {
  meadow: [
    ['flower', 0.3, 0.3],
    ['flower', 0.35, 0.3],
    ['grass', 0, 0.5],
    ['seed', 0, 0.3],
  ],
  woodland: [
    ['litter', 0, 0.6],
    ['leaf', 0, 0.5],
    ['woodland', 0, 0.8],
    ['nut', 0, 0.4],
    ['soil', 0, 0.3],
    ['fruit', 0.5, 0.6],
  ],
  hedgerow: [
    ['hedge', 0.8, 0.9],
    ['thicket', 0.6, 0.9],
    ['fruit', 0.6, 0.7],
    ['flower', 0.4, 0.4],
  ],
  water: [
    ['water', 0, 0.2],
    ['algae', 0, 0.2],
    ['larvae', 0, 0.2],
    ['plankton', 0, 0.1],
  ],
  shore: [
    ['reed', 0.5, 0.8],
    ['grass', 0, 0.5],
    ['stone', 0, 0.5],
  ],
  town: [
    ['roof', 4, 0.6],
    ['seed', 0, 0.2],
    ['grain', 0, 0.2],
  ],
  alpine: [
    ['ridge', 0, 0.5],
    ['stone', 0, 0.6],
    ['grass', 0, 0.4],
    ['burrow', 0, 0.9],
  ],
  sea: [
    ['water', 0, 0.1],
    ['larvae', 0, 0.1],
  ],
  tropics: [
    ['flower', 0.6, 0.4],
    ['leaf', 0.5, 0.5],
    ['fruit', 1, 0.6],
  ],
  tropicwater: [
    ['water', 0, 0.2],
    ['reed', 0.5, 0.8],
  ],
};
const TREE_HABITATS = new Set(['woodland', 'hedgerow', 'meadow', 'town', 'tropics']); // where the trunks of the host give branches
const TAU = Math.PI * 2;
const SMALL = 15; // m: an animal that lives nearer than this to the player is a little one (AMOUNT.small)

// how far from the player an animal lives (m): a bird by its length (animaJS's catalogue, bill to tail) x SPAN, a mammal by how fast it
// can run (a squirrel 28 m, a fox 42, a hare or a deer the whole radius), the little ones near (NEAREST, frogs and fish a little more)
function reachOf(key, radius) {
  const p = wildlifeProfiles[key],
    a = animalSpecies[key],
    r =
      a?.kind === 'bird'
        ? (a.length || 0.3) * SPAN
        : p.kind === 'mammal'
          ? p.dash * 14
          : p.kind === 'fish' || p.kind === 'amphibian' || p.kind === 'reptile'
            ? 14
            : NEAREST;
  return Math.min(radius, Math.max(NEAREST, r));
}
// a little random number source that repeats (mulberry32)
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createLiving({ host, amount = 'some', seed = 2026 }) {
  const A = AMOUNT[amount];
  if (!A) throw new Error(`living: no amount "${amount}" (some or lots)`);
  const H = { waterAt: () => NaN, trees: null, solid: null, inView: null, has: () => true, ...host },
    random = rng(seed),
    site = { biome: 'meadow', month: MONTH, hour: HOUR, sunrise: 5.5, sunset: 20.5, weather: 'sun', ...host.site },
    b = host.bounds || { minX: -1e4, maxX: 1e4, minZ: -1e4, maxZ: 1e4 },
    env = Object.fromEntries(HABITATS.map((h) => [h, Object.freeze({ biome: BIOME[h] })]));
  // the ground at a spot as animaJS's world asks it: the biome there (for who is out), and where one may walk or swim
  const depth = (x, z) => {
    const w = H.waterAt(x, z);
    return Number.isFinite(w) ? w - H.groundAt(x, z) : -1;
  };
  const walkable = (x, z, subject) => {
    const p = wildlifeProfiles[subject.key];
    if (p.water) return depth(x, z) > (p.submerged ? 0.25 : 0.05);
    if (depth(x, z) > 0.12) return false;
    if (!H.habitatAt(x, z)) return false;
    return !(H.solid && H.solid(x, H.groundAt(x, z) + 0.3, z));
  };
  const world = createWildlife({
    seed,
    limit: Math.ceil(A.total * 1.4) + 8,
    near: LIVING.near,
    far: LIVING.far,
    needRate: LIVING.needRate,
    bounds: b,
    site,
    environmentAt: (x, z) => env[H.habitatAt(x, z)] || null,
    walkable,
  });

  // ---- food and shelter, square by square round the player
  const cells = new Map(); // key → [patch ids]
  let patchSerial = 0;
  function fillCell(i, j) {
    const C = LIVING.cell,
      x0 = i * C,
      z0 = j * C,
      ids = [],
      votes = {};
    for (let k = 0; k < 5; k++) {
      const h = H.habitatAt(x0 + C * (k ? random() : 0.5), z0 + C * (k ? random() : 0.5));
      if (h) votes[h] = (votes[h] || 0) + 1;
    }
    const h = Object.keys(votes).sort((p, q) => votes[q] - votes[p])[0];
    for (const [kind, y, cover] of PATCHES[h] || []) {
      const x = x0 + C * (0.15 + 0.7 * random()),
        z = z0 + C * (0.15 + 0.7 * random());
      if (H.habitatAt(x, z) !== h) continue;
      ids.push(world.addPatch({ id: 'w' + ++patchSerial, kind, x, z, y, cover, radius: 1.5 }).id);
    }
    // branches: in the crowns of the trunks in this square (two at most), at a third of the way from the crown's foot to its top
    if (H.trees && TREE_HABITATS.has(h)) {
      let n = 0;
      for (const t of H.trees(x0 + C / 2, z0 + C / 2, C * 0.71)) {
        if (n >= 2 || t.x < x0 || t.x >= x0 + C || t.z < z0 || t.z >= z0 + C || !(t.H > 4)) continue;
        const a = random() * TAU,
          out = (t.r || 0.2) + 0.5 + random(),
          foot = t.base || t.H * 0.4,
          y = Math.min(14, Math.max(2, foot + (t.H - foot) * 0.3));
        ids.push(
          world.addPatch({
            id: 'w' + ++patchSerial,
            kind: 'branch',
            x: t.x + Math.cos(a) * out,
            z: t.z + Math.sin(a) * out,
            y,
            cover: 0.8,
            radius: 1,
          }).id,
          world.addPatch({
            id: 'w' + ++patchSerial,
            kind: 'tree',
            x: t.x + Math.cos(a) * out,
            z: t.z + Math.sin(a) * out,
            y: y * 0.7,
            cover: 0.8,
            radius: 1,
          }).id,
        );
        n++;
      }
    }
    cells.set(i * 65536 + j, ids);
  }
  function keepCells(px, pz) {
    const C = LIVING.cell,
      R = A.radius + C,
      far = A.radius + LIVING.keepCells + C;
    for (let i = Math.floor((px - R) / C); i <= Math.floor((px + R) / C); i++)
      for (let j = Math.floor((pz - R) / C); j <= Math.floor((pz + R) / C); j++)
        if (!cells.has(i * 65536 + j) && Math.hypot((i + 0.5) * C - px, (j + 0.5) * C - pz) < R) fillCell(i, j);
    for (const [k, ids] of cells) {
      const i = Math.round(k / 65536),
        j = k - i * 65536;
      if (Math.hypot((i + 0.5) * C - px, (j + 0.5) * C - pz) > far) {
        for (const id of ids) world.removePatch(id);
        cells.delete(k);
      }
    }
  }

  // ---- which kinds live round him: the ground counted, the casts of each ground, who is out now
  const out = new Map(); // `${key} ${habitat}` → active
  const activeIn = (key, h) => {
    const k = key + ' ' + h;
    if (!out.has(k)) out.set(k, animalActivity(key, { ...site, biome: BIOME[h] }).active);
    return out.get(k);
  };
  let pool = [], // [{ key, weight, group, far, habitats: Set, pack, insect }]
    share = {}; // habitat → share of the spots read
  function survey(px, pz) {
    const count = {};
    for (let k = 0; k < LIVING.samples; k++) {
      const a = random() * TAU,
        d = A.radius * Math.sqrt(random()),
        h = H.habitatAt(px + Math.cos(a) * d, pz + Math.sin(a) * d);
      if (h) count[h] = (count[h] || 0) + 1;
    }
    share = Object.fromEntries(Object.entries(count).map(([h, n]) => [h, n / LIVING.samples]));
    const by = new Map();
    for (const [h, f] of Object.entries(share))
      for (const c of castOf(h, amount)) {
        let e = by.get(c.key);
        if (!e) {
          by.set(
            c.key,
            (e = {
              ...c,
              weight: 0,
              far: reachOf(c.key, A.radius),
              habitats: new Set(),
              out: false,
            }),
          );
        }
        e.weight += c.weight * Math.sqrt(f);
        e.habitats.add(h);
        if (activeIn(c.key, h)) e.out = true;
      }
    pool = [...by.values()].filter((e) => e.out).sort((p, q) => q.weight - p.weight);
    const packs = new Map();
    for (const e of pool) {
      const k = (e.insect ? 'i:' : 'a:') + e.pack;
      if (!packs.has(k) && packs.size < A.packs) packs.set(k, { pack: e.pack, insect: e.insect });
    }
    living.wanted = [...packs.values()];
  }

  // ---- coming and going
  const home = new Map(); // actor id → the pool entry it came as
  function goAway(px, pz) {
    for (const a of [...world.actors]) {
      const e = home.get(a.id),
        far = e ? e.far : A.radius;
      if (a.removed || Math.hypot(a.x - px, a.z - pz) > far * LIVING.goneAt + 4) {
        world.despawn(a.id);
        home.delete(a.id);
      }
    }
    for (const id of home.keys()) if (!world.get(id)) home.delete(id); // eaten, starved, gone of itself
  }
  function placeFor(e, px, pz, last) {
    const near = Math.min(e.far * 0.3, 12);
    for (let t = 0; t < 10; t++) {
      const a = random() * TAU,
        d = near + (e.far - near) * Math.sqrt(random()),
        x = px + Math.cos(a) * d,
        z = pz + Math.sin(a) * d;
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      if (!e.habitats.has(H.habitatAt(x, z))) continue;
      if (!walkable(x, z, e)) continue;
      // out of sight if it can be: in view only far away, or at the last tries
      if (H.inView && t < 7 && !last && d < e.far * 0.75 && H.inView(x, z)) continue;
      if (
        H.trees &&
        !wildlifeProfiles[e.key].water &&
        H.trees(x, z, 1.5).some((q) => Math.hypot(q.x - x, q.z - z) < (q.r || 0.3) + 0.4)
      )
        continue;
      return { x, z };
    }
    return null;
  }
  function come(px, pz, fill) {
    const here = pool.filter((e) => H.has(e.key));
    if (!here.length) return;
    const sum = here.reduce((s, e) => s + e.weight, 0),
      have = new Map();
    for (const e of home.values()) have.set(e.key, (have.get(e.key) || 0) + 1);
    let total = world.actors.length,
      small = 0,
      n = fill ? 8 : LIVING.comeAtOnce;
    for (const e of home.values()) if (e.far < SMALL) small++;
    // the kind that lacks most, against its share of the total
    const lack = here
      .map((e) => ({ e, want: Math.min(A.cap * e.group, Math.max(1, Math.round((A.total * e.weight) / sum))) }))
      .map((w) => ({ ...w, lack: (w.want - (have.get(w.e.key) || 0)) / w.want }))
      .filter((w) => w.lack > 0)
      .sort((p, q) => q.lack - p.lack);
    for (const { e } of lack) {
      if (n <= 0 || total >= A.total) break;
      if (e.far < SMALL && small >= A.total * A.small) continue; // enough little ones: room for the bigger ones
      if (e.far < SMALL) small += e.group;
      const at = placeFor(e, px, pz, fill);
      if (!at) continue;
      for (let g = 0; g < e.group && total < A.total; g++) {
        const x = at.x + (g ? (random() - 0.5) * 3 : 0),
          z = at.z + (g ? (random() - 0.5) * 3 : 0);
        // the group spreads 1.5 m round the spot placeFor checked, so each one is checked against the world's edge too
        if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
        if (g && !walkable(x, z, e)) continue;
        const p = wildlifeProfiles[e.key];
        let a;
        try {
          a = world.spawn({ key: e.key, x, z, y: p.aloft ? p.air : undefined, heading: random() * TAU, readyIn: 4 });
        } catch (err) {
          if (!(err instanceof RangeError)) throw err;
          continue; // animaJS refuses an actor it cannot place (for example no ground height there): skip it, never the frame
        }
        if (!a) return;
        home.set(a.id, e);
        total++;
        n--;
      }
    }
  }

  // ---- once a frame
  let manageIn = 0,
    surveyIn = 0,
    last = null;
  const players = [{ id: 'player', x: 0, z: 0, radius: 0.4, noise: 0.6 }];
  const living = {
    world,
    amount,
    wanted: [],
    get pool() {
      return pool;
    },
    get share() {
      return share;
    },
    cells,
    step(dt, { player, eye = null } = {}) {
      if (!player) return world.stats;
      dt = dt > 0 ? Math.min(dt, 0.25) : 0; // a clock that went back (a first frame) or a long pause: no jump
      const px = player.x,
        pz = player.z,
        jumped = !last || Math.hypot(px - last.x, pz - last.z) > A.radius * 0.5; // a warp, a new start
      if (jumped) {
        surveyIn = manageIn = 0;
        last = { x: px, z: pz };
      }
      if ((surveyIn -= dt) <= 0) {
        surveyIn = LIVING.survey;
        survey(px, pz);
      }
      if ((manageIn -= dt) <= 0) {
        manageIn = LIVING.manage;
        keepCells(px, pz);
        goAway(px, pz);
        come(px, pz, world.actors.length < A.total * 0.5);
        last = { x: px, z: pz };
      }
      players[0].x = px;
      players[0].z = pz;
      players[0].noise = Math.min(1.2, 0.6 + (player.speed || 0) * 0.15); // animaJS's alarm distance times this: a runner is heard sooner
      return world.step(dt, { eye, players });
    },
    // the weather or the month changed: who is out is asked again
    setSite(changes) {
      Object.assign(site, changes);
      world.setSite(changes);
      out.clear();
      surveyIn = 0;
    },
    clear() {
      for (const a of [...world.actors]) world.despawn(a.id);
      home.clear();
    },
  };
  return living;
}
