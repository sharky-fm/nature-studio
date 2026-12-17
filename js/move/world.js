// The world as the body feels it: what is there to stand on, bump into, climb and grab, and the questions the
// rules ask about it. No DOM, no meshes made, no state of the body: everything comes in as an argument.
//   surfs   floors { kind: 'floor', compId, w, l, y, inv, center } and spans (nets, lines)
//           { kind: 'span', compId, P1, P2, along, side, len, half, sag, net }
//   swings  ropes { compId, geo, L, M, top }      trunks  { rec, A, x, z, base, top }
//   obs     obstacle colliders (js/parkour.js colliderOf), each with a surf { kind: 'obs', c }
//   skins   rock that can be climbed (js/move/skin.js), from site.skins; empty on the places from LiDAR
//
// For every profile but legacy the world pushes back (`real`): trunks holds the forest's trunks too, and obs the logs, stumps
// and boulders of the forest floor, the big limbs of the modelled trees and the walls, rails, roofs, undersides and ropes of the
// design (js/move/solids.js says what each kind is). They stand in a grid, so a question costs the same in the densest woods.
//   limbNear(p, reach)  the limb nearest to a point;  limbEdge(pos, dir, ...)  one to grab, as findLedge answers
//   freeSpot(p)         the nearest place where a body can stand;   inside(x, y, z)  is this point in something
// A body is moved out of things by at most PUSH m a step, so that it never jumps.
import * as THREE from 'three';
import * as TH from '../th-model.js';
import * as DC from '../design-core.js';
import { heightOn, walkables } from './design-world.js';
import { colliderOf } from '../parkour.js';
import { TYPES } from '../scene-format.js';
import { MOVE, SUB_DT, clamp, isBalanceSpan } from './common.js';
import { dockOf } from '../treehouse/zipline.js';
import { CLASSIC } from '../ui/flags.js';

const {
    Grid,
    girth,
    heightOf,
    limbsOf,
    placedThing,
    floorOf,
    woodOf,
    bole: tree,
  } = CLASSIC.value ? {} : await import('./solids.js'),
  { blockers } = CLASSIC.value ? {} : await import('./blockers.js'); // ?classic=1 does not even load them
// the middle and the radius of a trunk y metres above its foot → o { x, z, r }; a trunk of the forest leans
export const bole =
  tree ||
  ((t, y, o = {}) => {
    o.x = t.x;
    o.z = t.z;
    o.r = TH.trunkRadius(t.A, clamp(y, 0, t.top));
    return o;
  });

const Rock = CLASSIC.value ? null : await import('./world-skin.js'); // rock to climb; ?classic=1 does not even load it

const near0 = () => ({
  d: 0.5,
  nx: 0.5,
  nz: 0.5,
  u: 0.5,
  y0: 0.5,
  qx: 0.5,
  qz: 0.5,
  r: 0.5,
  dx: 0.5,
  dz: 0.5,
  dy: 0.5,
  y1: 0.5,
  a: 0.5,
}); // every number in place from the start: filling it leaves no garbage
const N = near0(),
  SP = [0.5, 0.5],
  B = { x: 0.5, z: 0.5, r: 0.5 },
  G2 = [0, 0],
  Q = new THREE.Vector3(); // scratch: nothing is allocated in an ordinary step
const LEDGE_K = [0.25, 0.45, 0.65, 0.85, 1.05];
const PUSH = 0.048;
const topNear = (c, n) =>
  c.vary ? c.span(Math.min(n.d, n.r * 0.99), n, SP)[1] : c.kind === 'log' ? n.y0 + c.R : c.lid ? n.y1 : c.topMax; // the top of a thing next to the body
const wide = (c, n) => (c.vary ? n.r : c.R); // how far it reaches from its middle, here
export const isLow = (c) => c.kind === 'branch' || !!c.low; // what one ducks under: a branch, a limb, boards, a net, a roof
const isBranch = isLow;
const away = (c, x, z, r) => {
  const dx = x - c.cx,
    dz = z - c.cz,
    f = c.far + r;
  return dx * dx + dz * dz > f * f || (c.wide !== undefined && Math.abs(dz * c.dx - dx * c.dz) > c.wide + r);
}; // too far to matter

export class World {
  // src: { site(), design(), compGroup(), evals, modelOf(rec) }   (the Mover's api has them all)
  // site.forest: the trunks of the forest (js/world/forest/trunks.js), site.floor: what lies on its floor (js/world/floor-props.js)
  // real: () → does the world push back (see above). The profile decides, and may change in the middle of a run
  // fromData: floors and spans come from the design JSON and the design logic (js/move/design-world.js) instead of the drawn
  // meshes; then compGroup, evals and modelOf are not needed and the whole game runs in node.
  constructor(src, { fromData = false, real = () => false } = {}) {
    this.src = src;
    this.fromData = fromData;
    this.isReal = real;
    this.surfs = [];
    this.touch = { x: 0.5, z: 0.5 };
    this.cand = [];
    this.ropes = [];
    this.own = [];
    this.placed = [];
    this.skins = [];
    this.zips = [];
    this.made = null;
  }
  get real() {
    return this.isReal();
  }
  get trunks() {
    return this.real ? this.solids().trunks : this.own;
  }
  set trunks(list) {
    this.own = list;
    this.made = null;
  }
  get obs() {
    return this.real ? this.solids().obs : this.placed;
  }
  set obs(list) {
    this.placed = list;
    this.made = null;
  }
  get swings() {
    return this.real ? this.solids().swings : this.ropes;
  }
  set swings(list) {
    this.ropes = list;
    this.made = null;
  }
  warm() {
    const site = this.src.site();
    if (woodOf) {
      woodOf(site?.forest);
      floorOf(site?.floor);
    }
  } // a fifth of a second of work that is better done while the site is loading
  // everything solid, made when it is first asked for: { trunks, obs, swings, grid (the design's and the app's trees), wood (the forest's) }
  solids() {
    if (this.made) return this.made;
    const site = this.src.site(),
      grid = new Grid(),
      wood = woodOf(site?.forest),
      gat = (x, z) => site.groundAtWorld(x, z),
      things = this.placed.map(placedThing);
    for (const t of this.own) if (t.rec) things.push(...limbsOf(t));
    if (site?.trees && this.evals)
      for (const c of this.src.design()?.components || [])
        things.push(...blockers(c, this.evals.get(c.id), { surfs: this.surfs, groundAt: gat, gates: this.gates }));
    things.push(...floorOf(site?.floor), ...(site?.built || []), ...(site?.extra?.solids || [])); // built: what somebody has built there (js/move/tunnel.js); extra: the circus (js/move/circus.js)
    if (site?.konstrukt) things.push(...site.konstrukt); // the KonstruktJS structures of the design (js/design/structures-edit.js)
    for (const t of this.own) grid.trunk(t);
    for (const c of things) grid.thing(c);
    this.made = {
      trunks: wood ? [...this.own, ...wood.list] : this.own,
      obs: things,
      swings: this.ropes,
      grid,
      wood: wood?.grid || new Grid(),
    };
    if (wood) this.made.swings = this.ropes.map((s) => ({ ...s, geo: amongTrees(s, wood.list) }));
    return this.made;
  }

  // Read the design again. Returns false when there is no site yet (then there is nothing to stand on but obs is left as it was).
  build() {
    const site = this.src.site(),
      design = this.src.design(),
      cg = this.fromData ? null : this.src.compGroup(),
      evals = new Map(this.src.evals || []);
    const modelOf = this.src.modelOf || ((rec) => DC.modelOf(rec, design));
    this.surfs = [];
    this.swings = [];
    this.trunks = [];
    this.gates = [];
    this.evals = null;
    this.skins = (Rock && site?.skins) || [];
    if (!site?.trees || !(cg || this.fromData)) return false;
    if (this.fromData) {
      if (!design) return false;
      for (const c of design.components) if (!evals.has(c.id)) evals.set(c.id, DC.evalComp(site, design, c));
      for (const c of design.components) this.surfs.push(...walkables(c, evals.get(c.id)));
      this.evals = evals;
    } else cg.updateMatrixWorld(true);
    for (const g of cg?.children || []) {
      const id = g.userData.compId;
      if (g.userData.surfs) this.surfs.push(...g.userData.surfs); // a stair or a slide (js/design/draw.js)
      if (g.userData.span) {
        const s = g.userData.span,
          along = new THREE.Vector3(s.P2.x - s.P1.x, 0, s.P2.z - s.P1.z),
          len = along.length();
        if (len > 0.3) {
          along.multiplyScalar(1 / len);
          this.surfs.push({
            kind: 'span',
            compId: id,
            ...s,
            along,
            side: new THREE.Vector3(-along.z, 0, along.x),
            len,
          });
        }
      }
      g.traverse((o) => {
        if (!o.userData.walk) return;
        const w = o.userData.walk;
        this.surfs.push({
          kind: 'floor',
          compId: id,
          w: w.w,
          l: w.l,
          y: o.matrixWorld.elements[13] + w.top,
          inv: o.matrixWorld.clone().invert(),
          center: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld),
        });
      });
    }
    for (const c of design.components) {
      if (c.type !== 'swing' && c.type !== 'tarzan') continue;
      const ev = evals.get(c.id);
      if (!ev?.swing) continue;
      let geo = ev.swing.geo;
      const rope = {
        compId: c.id,
        geo,
        L: ev.swing.res.L,
        M: c.params.massKg,
        top: new THREE.Vector3(geo.anchor.x, geo.ya, geo.anchor.z),
      };
      if (c.type === 'tarzan') {
        // the floors under it are ground to the swing too: he swings off one and comes down on the other
        const floorAt = (x, z, maxY) => this.floorAt(x, z, maxY);
        rope.dock = dockOf(geo, rope.L, floorAt); // the rope's end is handed over there (js/treehouse/zipline.js)
        rope.tarzan = true;
      }
      this.ropes.push(rope);
    }
    this.zips = [];
    for (const c of design.components) {
      if (c.type !== 'zipline') continue;
      const ev = evals.get(c.id) || DC.evalComp(site, design, c);
      if (ev?.zip) this.zips.push({ compId: c.id, cable: ev.zip }); // what js/move/zip.js rides
    }
    for (const rec of site.trees.values()) {
      const A = modelOf(rec);
      this.own.push({
        rec,
        A,
        x: A.root.position.x,
        z: A.root.position.z,
        base: A.root.position.y,
        top: rec.kind === 'trunk' ? 4.5 : A.trunkTop,
      });
    }
    for (const c of design.components) {
      if (!TYPES[c.type]?.way) continue;
      const way = (evals.get(c.id) || DC.evalComp(site, design, c))?.way;
      if (!way) continue;
      if (way.climb) this.own.push(way.climb); // a ladder or the pole: climbed like a thin trunk (js/treehouse/ways.js)
      this.gates.push(way.gate);
    }
    const ex = site.extra; // what a place puts up itself: the circus of the ski hill (js/move/circus.js)
    if (ex) {
      this.ropes.push(...(ex.swings || []));
      this.zips.push(...(ex.zips || []));
      this.own.push(...(ex.climbs || []));
      this.surfs.push(...(ex.surfs || []));
    }
    const gat = (x, z) => site.groundAtWorld(x, z);
    this.obs = (design.obstacles || []).map((o) => colliderOf(o, gat));
    if (site.rocks && this.rocky?.() !== false) this.obs = this.placed.concat(site.rocks.solids); // the rocks of the creek (js/world/creek/plan.js)
    return true;
  }

  // ---------------------------------------------------------------- ground and surfaces
  terrainY(x, z) {
    const s = this.src.site(),
      y = s.groundAtWorld(x, z);
    return s.konstruktDip ? s.konstruktDip(x, z, y) : y; // a pool of the design is dug into the ground (js/design/structures-edit.js)
  }
  // a building of a real place in the way (js/world/real/village.js): only whoever flies asks (js/move/wingsuit.js)
  solidAt(x, y, z) {
    return this.src.site()?.real?.village?.hit(x, y, z) || null;
  }
  keepOnTile(p, v) {
    // the LiDAR tile ends: a soft wall 1 m inside its edge
    const B = this.src.site().bounds;
    if (!B) return;
    if (this.real) {
      const x0 = p.x,
        z0 = p.z;
      this.bounded(p, v, B);
      atMost(p, x0, z0);
      return;
    } // a move may have carried him over the edge: back a little at a time
    this.bounded(p, v, B);
  }
  bounded(p, v, B) {
    if (p.x < B.x0 + 1) {
      p.x = B.x0 + 1;
      if (v) v.x = Math.max(0, v.x);
    }
    if (p.x > B.x1 - 1) {
      p.x = B.x1 - 1;
      if (v) v.x = Math.min(0, v.x);
    }
    if (p.z < B.z0 + 1) {
      p.z = B.z0 + 1;
      if (v) v.z = Math.max(0, v.z);
    }
    if (p.z > B.z1 - 1) {
      p.z = B.z1 - 1;
      if (v) v.z = Math.min(0, v.z);
    }
  }
  surfY(s, x, z) {
    return s.kind === 'skin' ? Rock.skinY(s, x, z) : heightOn(s, x, z);
  } // height of a floor or span at (x, z), or null beside it
  // the highest thing to stand on at (x, z) that is not above maxY → { y, surf } (surf null = the terrain); best: filled and returned
  support(x, z, maxY, obsMax = maxY, best = { y: 0, surf: null }) {
    best.y = this.terrainY(x, z);
    best.surf = null;
    for (let i = 0; i < this.surfs.length; i++) {
      const s = this.surfs[i],
        h = this.surfY(s, x, z);
      if (h != null && h <= maxY && h > best.y) {
        best.y = h;
        best.surf = s;
      }
    }
    const real = this.real,
      list = real ? this.solids().grid.at(x, z).obs : this.placed;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.botMin > obsMax || c.topMax < best.y || away(c, x, z, 0.01)) continue;
      const h = c.top(x, z);
      if (h != null && h <= obsMax && h > best.y) {
        best.y = h;
        best.surf = c.surf;
      }
    }
    if (this.skins.length) Rock.skinSupport(this, x, z, maxY, best);
    return best;
  }
  near(x, z) {
    return this.solids().grid.at(x, z).obs;
  } // the things close to a point (real)
  // The few things that a way of `reach` m from pos along dir can meet, in a list of its own that is used again: most of the time there are none
  onTheWay(pos, dir, reach) {
    const C = this.cand,
      g = this.solids().grid,
      a = g.at(pos.x, pos.z).obs,
      b = g.at(pos.x + dir.x * reach, pos.z + dir.z * reach).obs,
      h = reach / 2,
      x = pos.x + dir.x * h,
      z = pos.z + dir.z * h;
    C.length = 0;
    for (let i = 0; i < a.length; i++) if (!away(a[i], x, z, h + 0.3)) C.push(a[i]);
    if (b !== a) for (let i = 0; i < b.length; i++) if (!away(b[i], x, z, h + 0.3) && !C.includes(b[i])) C.push(b[i]);
    return C;
  }
  // a standable top ahead of pos (obstacle, floor, net or line) between minUp and maxUp above it → { y, surf, q, up }
  findLedge(pos, dir, minUp, maxUp, reach = 1.05) {
    const real = this.real,
      way = real ? this.onTheWay(pos, dir, reach + 0.11) : this.placed;
    if (real && !way.length && !this.surfs.length) return null;
    for (const k of LEDGE_K) {
      if (k > reach + 0.11) break;
      const x = pos.x + dir.x * k,
        z = pos.z + dir.z * k,
        lo = pos.y + minUp,
        hi = pos.y + maxUp;
      let y = 0,
        surf = null;
      for (let i = 0; i < way.length; i++) {
        const c = way[i];
        if (away(c, x, z, 0.01) || c.topMax < lo || c.botMin > hi) continue;
        const t = c.top(x, z);
        if (t != null && t - pos.y >= minUp && t - pos.y <= maxUp && (!surf || t > y)) {
          y = t;
          surf = c.surf;
        }
      }
      for (const s of this.surfs) {
        if (s.kind === 'floor' && (s.y < lo || s.y > hi)) continue;
        const t = this.surfY(s, x, z);
        if (t != null && t - pos.y >= minUp && t - pos.y <= maxUp && (!surf || t > y)) {
          y = t;
          surf = s;
        }
      }
      if (surf) {
        const best = { y, surf };
        const q = new THREE.Vector3(x + dir.x * 0.3, best.y, z + dir.z * 0.3),
          t2 = best.surf.kind === 'obs' ? best.surf.c.top(q.x, q.z) : this.surfY(best.surf, q.x, q.z);
        if (t2 == null || t2 - pos.y > maxUp + 0.3 || t2 < best.y - 0.25) q.set(x, best.y, z);
        else q.y = t2;
        if (real && !this.reached(pos, dir, surf, q)) return null;
        return { ...best, y: q.y, q, up: q.y - pos.y };
      }
    }
    return real ? this.limbEdge(pos, dir, minUp, maxUp, reach) : null;
  }
  // Up from pos onto surface s at q: is there a way? Not through boards or a roof, not through a wall, and past a rail only from far enough
  // below, under its rope. On a floor q, where he will stand, is moved in until he has room there. → false when there is none
  reached(pos, dir, s, q) {
    if (this.ceiling(q) < q.y + MOVE.bodyH) return false; // he could not stand up there
    const rail = (c) => c.kind === 'rail' || c.kind === 'post' || c.kind === 'wall',
      floor = s.kind === 'floor',
      y = q.y;
    if (s.kind !== 'obs' && this.surfY(s, pos.x, pos.z) !== null && y > pos.y + 1) return false;
    if (s.c?.lid) {
      const n = s.c.near(pos.x, pos.z, N);
      if (n.d < 0 && n.y0 > pos.y + 0.5) return false;
    }
    for (const c of this.near(q.x, q.z)) {
      if (c.lid && c.surf !== s) {
        const n = c.near(q.x, q.z, N);
        if (n.d < 0 && n.y0 > pos.y + 0.5 && n.y0 < y - 0.1) return false;
        continue;
      }
      if (!rail(c) || c.kind === 'post' || c.botMin > y + 0.5 || (c.topMax < y + 0.1 && c.topMax < pos.y + 0.6))
        continue;
      const a = (q.x - pos.x) * c.dz - (q.z - pos.z) * c.dx;
      if (Math.abs(a) < 1e-6) continue;
      const t = ((c.ax - pos.x) * c.dz - (c.az - pos.z) * c.dx) / a,
        u = pos.x + (q.x - pos.x) * t,
        w = pos.z + (q.z - pos.z) * t,
        k = (u - c.ax) * c.dx + (w - c.az) * c.dz;
      if (t > 0 && t < 1 && k > -0.1 && k < c.L + 0.1 && (c.kind === 'wall' || y - pos.y < 1.3)) return false;
    }
    if (!floor) return true;
    for (let i = 0; i < 4 && this.overlapsAt(q, MOVE.crawlH, rail); i++) {
      q.x += dir.x * 0.1;
      q.z += dir.z * 0.1;
      if (this.surfY(s, q.x, q.z) === null) return false;
    }
    return !this.overlapsAt(q, MOVE.crawlH, rail);
  }

  // ---------------------------------------------------------------- limbs (real): to walk along, to hang from, to duck under
  // the limb nearest to a point in space, within `reach` of its bark → { c (its collider, c.surf to stand on), tree, limb (th-model), d (to the bark),
  // at, dir (unit, outward along it), r, up (its top over the ground there), under (its lower side over the ground), along (m from the trunk), left (m to its end) }
  limbNear(p, reach = 1) {
    let best = null;
    if (!this.real) return best;
    const cells = new Set();
    for (let x = p.x - reach; ; x = Math.min(x + 3, p.x + reach)) {
      for (let z = p.z - reach; ; z = Math.min(z + 3, p.z + reach)) {
        cells.add(this.near(x, z));
        if (z >= p.z + reach) break;
      }
      if (x >= p.x + reach) break;
    }
    for (const list of cells)
      for (const c of list) {
        if (!c.limb || c.topMax < p.y - reach - 0.3 || c.botMin > p.y + reach) continue;
        let sum = 0;
        for (let i = 0; i + 1 < c.pts.length; i++) {
          const a = c.pts[i],
            b = c.pts[i + 1],
            dx = b[0] - a[0],
            dy = b[1] - a[1],
            dz = b[2] - a[2],
            l = Math.hypot(dx, dy, dz),
            k = clamp(((p.x - a[0]) * dx + (p.y - a[1]) * dy + (p.z - a[2]) * dz) / (l * l), 0, 1),
            x = a[0] + dx * k,
            y = a[1] + dy * k,
            z = a[2] + dz * k,
            r = a[3] + (b[3] - a[3]) * k,
            d = Math.hypot(p.x - x, p.y - y, p.z - z) - r;
          if (d < reach && (!best || d < best.d))
            best = {
              c,
              tree: c.tree,
              limb: c.thLimb,
              d,
              at: { x, y, z },
              dir: { x: dx / l, y: dy / l, z: dz / l },
              r,
              along: sum + k * l,
            };
          sum += l;
        }
        if (best?.c === c) best.left = sum - best.along;
      }
    if (best) {
      const g = this.terrainY(best.at.x, best.at.z);
      best.up = best.at.y + best.r - g;
      best.under = best.at.y - best.r - g;
    }
    return best;
  }
  // a limb ahead whose top is between minUp and maxUp over pos and that bears a body → as findLedge, and { limb, r, dir (outward along it), slope }
  limbEdge(pos, dir, minUp, maxUp, reach = 1.05, thin = 0.07) {
    let best = null;
    if (!this.real) return best;
    for (const c of this.near(pos.x + dir.x * 0.5, pos.z + dir.z * 0.5)) {
      if (!c.limb || c.topMax < pos.y + minUp || c.botMin > pos.y + maxUp) continue;
      const n = c.near(pos.x + dir.x * 0.5, pos.z + dir.z * 0.5, N),
        dx = n.qx - pos.x,
        dz = n.qz - pos.z,
        d = Math.hypot(dx, dz),
        y = n.y0 + n.r;
      if (
        n.r < thin ||
        d > reach ||
        y - pos.y < minUp ||
        y - pos.y > maxUp ||
        dx * dir.x + dz * dir.z < 0.3 * d ||
        Math.abs(n.dy) > 0.75
      )
        continue;
      if (best && d >= best.d) continue;
      const q = new THREE.Vector3(n.qx, y, n.qz),
        along = { x: n.dx, z: n.dz },
        r = n.r,
        slope = n.dy;
      if (!this.reached(pos, dir, c.surf, q)) continue;
      best = { y, surf: c.surf, q, up: y - pos.y, d, limb: c, r, dir: along, slope };
    }
    return best;
  }
  // the points beside a climbing body where surface s might be stepped onto (out = away from the trunk)
  mantlePoints(s, pos, out) {
    const pts = [pos.clone(), pos.clone().addScaledVector(out, 0.5), pos.clone().addScaledVector(out, 0.9)];
    if (s.kind === 'span') {
      // the nearest point of a line / net within 1.3 m
      const dx = pos.x - s.P1.x,
        dz = pos.z - s.P1.z,
        u = clamp((dx * s.along.x + dz * s.along.z) / s.len, 0.04, 0.96);
      const q = new THREE.Vector3(s.P1.x + s.along.x * u * s.len, pos.y, s.P1.z + s.along.z * u * s.len);
      if (Math.hypot(q.x - pos.x, q.z - pos.z) < 1.3) pts.push(q);
    }
    return pts;
  }

  // ---------------------------------------------------------------- obstacles (parkour)
  // push a body of height H out of their solids, horizontally; returns the last one touched, or null. touch: the way out of what was touched
  // over: a thing whose top is not above this height does not block (the feet go over it)
  collideObs(p, v, H, skip = null, over = -Infinity) {
    if (this.real) return this.collide(p, v, H, skip, over);
    let hit = null;
    const r = MOVE.bodyR;
    for (const c of this.obs) {
      if (c === skip) continue;
      if (away(c, p.x, p.z, r + 0.04)) continue;
      const n = c.near(p.x, p.z, N);
      if (n.d >= c.R + r + 0.03) continue;
      const s = c.span(Math.max(0, Math.min(n.d, c.R + r - 1e-3) - r), n, SP);
      if (!s || (s[1] <= over && topNear(c, n) <= over)) continue;
      if (p.y + 0.1 >= s[1] || p.y + H <= s[0]) continue;
      hit = c;
      this.touch.x += n.nx;
      this.touch.z += n.nz; // touching counts as a hit (so "pushing into it" is steady), only overlap is pushed out
      if (n.d >= c.R + r) continue;
      const push = c.R + r + 0.002 - n.d;
      p.x += n.nx * push;
      p.z += n.nz * push;
      if (v) {
        const vn = v.x * n.nx + v.z * n.nz;
        if (vn < 0) {
          v.x -= vn * n.nx;
          v.z -= vn * n.nz;
        }
      }
    }
    if (this.skins.length) Rock.skinPush(this, p, v, H);
    return hit;
  }
  // the same where the world pushes back: no more than PUSH m at once, a head stops at boards, and nobody is thrown out from under a deck
  collide(p, v, H, skip, over) {
    let hit = null,
      tx = 0,
      tz = 0;
    const r = MOVE.bodyR,
      x0 = p.x,
      z0 = p.z,
      list = this.near(x0, z0);
    if (v && v.y > 0)
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.lid && !away(c, p.x, p.z, r)) {
          const n = c.near(p.x, p.z, N),
            deep = p.y + H - n.y0;
          if (n.d < r * 0.6 && deep > 0 && deep < 0.4) {
            p.y -= Math.min(deep, 0.06);
            v.y = 0;
            hit = c;
          }
        }
      }
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c === skip || c.topMax < p.y || c.botMin > p.y + H || away(c, p.x, p.z, r + 0.04)) continue;
      const n = c.near(p.x, p.z, N),
        w = wide(c, n);
      if (n.d >= w + r + 0.03) continue;
      const s = c.span(Math.max(0, Math.min(n.d, w + r - 1e-3) - r), n, SP);
      if (!s) continue;
      const top = s[1],
        low = s[0];
      if ((top <= over && topNear(c, n) <= over) || p.y + 0.1 >= top || p.y + H <= low) continue;
      if (!hit || !isLow(hit)) hit = c;
      this.touch.x += n.nx;
      this.touch.z += n.nz;
      if (n.d >= w + r) continue; // of two, the one he can duck under is told
      let nx = n.nx,
        nz = n.nz,
        push = w + r + 0.002 - n.d;
      if (c.lid && n.d < -0.12 && p.y + H - low > 0.6 && top - p.y > 0.4) {
        push = 0.03;
        tx = nx;
        tz = nz;
      } // it goes through the middle of him: out to the nearer side
      else if (c.lid && n.d < -0.12) {
        // well under it, and there is no more room: not a step further that way
        const sp = v ? Math.hypot(v.x, v.z) : 0;
        if (
          sp > 0.05 &&
          (this.terrainY(p.x + (v.x / sp) * 0.1, p.z + (v.z / sp) * 0.1) < this.terrainY(p.x, p.z) ||
            (n.d > -0.6 && v.x * nx + v.z * nz > 0.5 * sp))
        )
          continue; // but down the slope, where there is more, or out at the near edge
        if (sp > 0.05) {
          p.x -= v.x * SUB_DT * 1.02;
          p.z -= v.z * SUB_DT * 1.02;
          v.x = v.z = 0;
          continue;
        }
        const g = this.fall(p.x, p.z),
          k = Math.hypot(g[0], g[1]);
        if (k > 0.05) {
          nx = -g[0] / k;
          nz = -g[1] / k;
        }
        push = 0.02;
      }
      p.x += nx * push;
      p.z += nz * push;
      if (v) {
        const vn = v.x * nx + v.z * nz;
        if (vn < 0) {
          v.x -= vn * nx;
          v.z -= vn * nz;
        }
      }
    }
    if (tx || tz) {
      const on = (p.x - x0) * tx + (p.z - z0) * tz;
      if (on < 0.03) {
        p.x += tx * (0.03 - on);
        p.z += tz * (0.03 - on);
      }
    } // and no rail or limb holds him in there
    atMost(p, x0, z0);
    if (this.skins.length) Rock.skinPush(this, p, v, H);
    return hit;
  }
  fall(x, z, e = 0.35) {
    G2[0] = (this.terrainY(x + e, z) - this.terrainY(x - e, z)) / (2 * e);
    G2[1] = (this.terrainY(x, z + e) - this.terrainY(x, z - e)) / (2 * e);
    return G2;
  }
  inside(x, y, z) {
    // is this point in a trunk or a thing
    const S = this.solids(),
      g = this.real ? S.grid.at(x, z) : { trunks: this.own, obs: this.placed };
    for (let k = 0; k < 2; k++)
      for (const t of k ? (this.real ? S.wood.at(x, z).trunks : []) : g.trunks) {
        if (y - t.base > heightOf(t)) continue;
        bole(t, y - t.base, B);
        const dx = x - B.x,
          dz = z - B.z;
        if (dx * dx + dz * dz < B.r * B.r) return true;
      }
    for (const c of g.obs) {
      if (away(c, x, z, 0)) continue;
      const n = c.near(x, z, N);
      if (n.d > wide(c, n)) continue;
      const s = c.span(n.d, n, SP);
      if (s && s[0] <= y && s[1] >= y) return true;
    }
    return false;
  }
  // (real) The underside of the lowest boards, net or roof over a body at p whose feet are below it → its height, Infinity when there is none.
  // A roof slopes: the lowest of it over his head and shoulders, 0.28 m round him, counts.
  // skip: boards that he is on his way round;  rim: this far (m) beside their edge counts as under them
  ceiling(p, skip = null, rim = 0.1) {
    let y = Infinity;
    if (!this.real) return y;
    const L = this.near(p.x, p.z);
    for (let i = 0; i < L.length; i++) {
      const c = L[i];
      if (
        !c.lid ||
        c.surf === skip ||
        (skip && c.own === skip) ||
        c.topMax < p.y + 0.25 ||
        c.botMin > p.y + 4 ||
        away(c, p.x, p.z, 0.1)
      )
        continue;
      const n = c.near(p.x, p.z, N);
      if (n.d >= rim || n.y1 <= p.y + 0.25) continue;
      let low = n.y0;
      if (c.topMax - c.botMin > 0.3)
        for (let k = 0; k < 4; k++)
          low = Math.min(low, c.under(p.x + (k < 2 ? k * 0.56 - 0.28 : 0), p.z + (k > 1 ? k * 0.56 - 1.4 : 0)));
      if (low < y) y = low;
    }
    return y;
  }
  // (real) How deep a body at p, H high and r thick, is in limbs, walls, boards or trunks (not the trunk `but`, not the thing `on`) → m, 0 = free
  crowded(p, H, r, but = null, on = null) {
    let most = 0;
    const L = this.near(p.x, p.z),
      lo = p.y + 0.1,
      hi = p.y + H;
    for (let i = 0; i < L.length; i++) {
      const c = L[i];
      if (
        c === on ||
        (on && c.own === on) ||
        c.thin ||
        c.net ||
        c.topMax <= lo ||
        c.botMin >= hi ||
        away(c, p.x, p.z, r)
      )
        continue;
      const n = c.near(p.x, p.z, N),
        w = wide(c, n);
      if (n.d >= w + r) continue;
      const s = c.span(c.lid ? 0 : Math.max(0, n.d - r), n, SP);
      if (s && s[0] < hi && s[1] > lo) most = Math.max(most, Math.min(w + r - n.d, hi - s[0], s[1] - lo));
    }
    const S = this.solids();
    for (let k = 0; k < 2; k++) {
      const T = (k ? S.wood : S.grid).at(p.x, p.z).trunks;
      for (let i = 0; i < T.length; i++) {
        const t = T[i],
          y = p.y + 1 - t.base;
        if (t === but || y < -0.5 || y > heightOf(t)) continue;
        bole(t, y, B);
        const dx = p.x - B.x,
          dz = p.z - B.z,
          f = B.r + r;
        if (dx * dx + dz * dz < f * f) most = Math.max(most, f - Math.hypot(dx, dz));
      }
    }
    return most;
  }
  overlapsAt(p, H, pred = null) {
    // does a body of height H at p overlap any obstacle (passing pred)?
    const r = MOVE.bodyR;
    const L = this.real ? this.near(p.x, p.z) : this.placed;
    for (let i = 0; i < L.length; i++) {
      const c = L[i];
      if (c.botMin > p.y + H || (pred && !pred(c)) || away(c, p.x, p.z, r + 0.01)) continue;
      const n = c.near(p.x, p.z, N);
      if (n.d >= wide(c, n) + r) continue;
      const s = c.span(Math.max(0, n.d - r), n, SP);
      if (s && p.y + 0.1 < s[1] && p.y + H > s[0]) return c;
    }
    return null;
  }
  trunkAt(p, slack = 0.03) {
    // the trunk a body at p would be pushed out of (pushOutTrunks), or null
    if (this.real) return this.boleAt(p, MOVE.bodyR - slack);
    for (const t of this.trunks) {
      const dx = p.x - t.x,
        dz = p.z - t.z,
        yr = p.y + 1 - t.base;
      if (Math.abs(dx) > 3 || Math.abs(dz) > 3 || yr < -0.5 || yr > t.top) continue;
      if (Math.hypot(dx, dz) < TH.trunkRadius(t.A, clamp(yr, 0, t.top)) + MOVE.bodyR - slack) return t;
    }
    return null;
  }
  // a low branch within dist ahead of pos that a standing body hits but a crawling one passes under
  branchAhead(pos, dir, dist) {
    if (this.real) {
      const C = this.onTheWay(pos, dir, dist);
      let low = false;
      for (let i = 0; i < C.length; i++)
        if (isLow(C[i]) && C[i].botMin < pos.y + MOVE.bodyH && C[i].topMax > pos.y) low = true;
      if (!low) return null;
    }
    for (let k = 0; k <= dist; k += 0.1) {
      const q = Q.copy(pos).addScaledVector(dir, k),
        c = this.overlapsAt(q, MOVE.bodyH, isBranch);
      if (c && !this.overlapsAt(q, MOVE.crawlH, isBranch)) return c;
    }
    return null;
  }
  // the first obstacle (but not `skip`) within `reach` ahead of pos along dir → { c, k, up, lo } (up = its top above pos there)
  probeObs(pos, dir, reach, skip = undefined) {
    const real = this.real,
      L = real ? this.onTheWay(pos, dir, reach) : this.placed;
    if (!L.length) return null;
    for (let k = 0.1; k <= reach + 1e-6; k += 0.1) {
      const x = pos.x + dir.x * k,
        z = pos.z + dir.z * k;
      for (let i = 0; i < L.length; i++) {
        const c = L[i];
        if (c === skip || away(c, x, z, MOVE.bodyR)) continue;
        const n = c.near(x, z, N);
        if (n.d >= wide(c, n) + MOVE.bodyR * 0.5) continue;
        const s = c.span(Math.max(0, n.d - MOVE.bodyR * 0.5), n, SP);
        if (!s || s[1] < pos.y + 0.05 || (real && s[0] > pos.y + MOVE.bodyH)) continue; // a limb over his head is not ahead of him
        return { c, k, up: s[1] - pos.y, lo: s[0] - pos.y };
      }
    }
    return null;
  }

  // how far from a towards b (metres) a ball of radius r gets before it meets rock; from (x, y, z) level along (ux, uz)
  clearLine(a, b, r) {
    return this.skins.length ? Rock.skinClear(this, a, b, r) : Infinity;
  }
  clearWay(x, y, z, ux, uz, far) {
    return this.skins.length ? Rock.skinWay(this, x, y, z, ux, uz, far) : Infinity;
  }
  // ---------------------------------------------------------------- trunks and ropes
  // v (real): what goes into the bark is gone, but who meets a trunk with the shoulder keeps his run and goes on past it. → the trunk, or null
  pushOutTrunks(p, v = null) {
    if (this.real) {
      const t = this.boleAt(p, MOVE.bodyR);
      if (!t) return null;
      const x0 = p.x,
        z0 = p.z;
      for (let i = 0, o = t; o && i < 3; i++) {
        // three stems close together are left one after the other
        girth(o, p.y + 1 - o.base, B);
        const dx = p.x - B.x,
          dz = p.z - B.z,
          d = Math.sqrt(dx * dx + dz * dz),
          nx = d > 1e-4 ? dx / d : 1,
          nz = d > 1e-4 ? dz / d : 0,
          push = B.r + MOVE.bodyR + 1e-4 - d;
        this.touch.x += nx;
        this.touch.z += nz;
        p.x += nx * push;
        p.z += nz * push;
        if (v) {
          const vn = v.x * nx + v.z * nz;
          if (vn < 0) {
            const sp = Math.sqrt(v.x * v.x + v.z * v.z),
              tx = v.x - vn * nx,
              tz = v.z - vn * nz,
              side = Math.sqrt(tx * tx + tz * tz),
              k =
                side > 1e-4
                  ? Math.max(side, sp * clamp((side / sp - 0.35) / 0.4, 0, 1) * (0.5 + (0.5 * side) / sp)) / side
                  : 1;
            v.x = tx * k;
            v.z = tz * k;
          }
        }
        o = this.boleAt(p, MOVE.bodyR - 1e-3);
      }
      atMost(p, x0, z0);
      return t;
    }
    for (const t of this.trunks) {
      const dx = p.x - t.x,
        dz = p.z - t.z;
      if (Math.abs(dx) > 3 || Math.abs(dz) > 3) continue;
      const yr = p.y + 1 - t.base;
      if (yr < -0.5 || yr > t.top) continue;
      const r = TH.trunkRadius(t.A, clamp(yr, 0, t.top)) + MOVE.bodyR,
        d = Math.hypot(dx, dz);
      if (d < r) {
        if (d < 1e-4) {
          p.x = t.x + r;
          p.z = t.z;
        } else {
          p.x = t.x + (dx * r) / d;
          p.z = t.z + (dz * r) / d;
        }
      }
    }
  }
  // (real) What a body at p, going along dir (unit), runs into with its front within `reach` m: a trunk, a wall, or something higher than `high` over
  // its feet. Not what it only brushes. → o { gap (m until it touches), yaw (the way into it) }, or null
  meets(p, dir, reach, high, skip, o) {
    let gap = Infinity;
    const S = this.solids(),
      x1 = p.x + dir.x * reach,
      z1 = p.z + dir.z * reach,
      r = MOVE.bodyR;
    for (let k = 0; k < 4; k++) {
      const g = k & 1 ? S.wood : S.grid,
        T = (k < 2 ? g.at(p.x, p.z) : g.at(x1, z1)).trunks;
      for (let i = 0; i < T.length; i++) {
        const t = T[i],
          y = p.y + 1 - t.base;
        if (y < -0.5 || y > heightOf(t)) continue;
        girth(t, y, B);
        const dx = B.x - p.x,
          dz = B.z - p.z,
          on = dx * dir.x + dz * dir.z,
          q = dx * dir.z - dz * dir.x,
          R = B.r + r;
        if (on <= 0 || Math.abs(q) > R * 0.45) continue;
        const d = on - Math.sqrt(R * R - q * q);
        if (d < gap) {
          gap = d;
          o.yaw = Math.atan2(dx, dz);
        }
      }
    }
    const L = this.onTheWay(p, dir, reach);
    for (let k = 0.1; k < Math.min(reach, gap) && L.length; k += 0.1) {
      let hit = false;
      for (let i = 0; i < L.length; i++) {
        const c = L[i];
        if (c === skip || c.thin || isLow(c) || (c.kind !== 'wall' && c.topMax < p.y + high)) continue;
        const n = c.near(p.x + dir.x * k, p.z + dir.z * k, N),
          w = wide(c, n);
        if (n.d >= w + r || n.nx * dir.x + n.nz * dir.z > -0.85) continue;
        const s = c.span(Math.max(0, n.d - r), n, SP);
        if (!s || s[0] > p.y + 1.5 || s[1] < p.y + (c.kind === 'wall' ? 0.6 : high)) continue;
        const d = Math.max(0, k - (w + r - n.d));
        if (d < gap) {
          gap = d;
          o.yaw = Math.atan2(-n.nx, -n.nz);
        }
        hit = true;
      }
      if (hit) break;
    }
    if (gap > reach) return null;
    o.gap = gap;
    return o;
  }
  // (real) How deep a ball of r at a point is in a trunk, a wall, a rock or a log → o { d (m, 0 = free), nx, nz (the way out, level), R, cx, cz (of a trunk: how far from its middle the ball may not come; else R = 0) }.  skip: what he stands on
  ballIn(x, y, z, r, o, skip = null) {
    o.d = o.R = 0;
    const S = this.solids();
    for (let k = 0; k < 2; k++) {
      const T = (k ? S.wood : S.grid).at(x, z).trunks;
      for (let i = 0; i < T.length; i++) {
        const t = T[i],
          h = y - t.base;
        if (h < -0.5 || h > heightOf(t)) continue;
        bole(t, h, B);
        const dx = x - B.x,
          dz = z - B.z,
          R = B.r + r,
          d2 = dx * dx + dz * dz;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2) || 1e-6;
        if (R - d > o.d) {
          o.d = R - d;
          o.nx = dx / d;
          o.nz = dz / d;
          o.R = R;
          o.cx = B.x;
          o.cz = B.z;
        }
      }
    }
    const L = this.near(x, z);
    for (let i = 0; i < L.length; i++) {
      const c = L[i];
      if (c === skip || c.thin || c.lid || c.topMax < y - r || c.botMin > y + r || away(c, x, z, r)) continue;
      const n = c.near(x, z, N),
        w = wide(c, n);
      if (n.d >= w + r || w + r - n.d <= o.d) continue;
      const s = c.span(Math.max(0, Math.min(n.d, w - 1e-3)), n, SP);
      if (!s || y - r * 0.5 > s[1] || y + r * 0.5 < s[0]) continue;
      o.d = w + r - n.d;
      o.nx = n.nx;
      o.nz = n.nz;
      o.R = 0;
    }
    return o;
  }
  boleAt(p, r) {
    // the trunk nearer than r to a body whose feet are at p
    const S = this.solids();
    for (let k = 0; k < 2; k++) {
      const L = (k ? S.wood : S.grid).at(p.x, p.z).trunks;
      for (let i = 0; i < L.length; i++) {
        const t = L[i],
          y = p.y + 1 - t.base;
        if (y < -0.5 || y > heightOf(t)) continue;
        girth(t, y, B);
        const dx = p.x - B.x,
          dz = p.z - B.z,
          w = B.r + r;
        if (dx * dx + dz * dz < w * w) return t;
      }
    }
    return null;
  }
  // A trunk to climb within reach. any: also one that is too thin or too thick to hold (to kick off from)
  nearTrunk(p, reach = 0.75, any = false) {
    // → { t, gap, ang } (ang = where around the trunk p is)
    let best = null;
    if (this.real) {
      const S = this.solids();
      for (let k = 0; k < 2; k++)
        for (const t of (k ? S.wood : S.grid).at(p.x, p.z).trunks) {
          const y = p.y - t.base;
          if ((!any && t.climb === false) || y < -0.6 || y > t.top - 1) continue;
          bole(t, y + 1, B);
          const dx = p.x - B.x,
            dz = p.z - B.z,
            gap = Math.hypot(dx, dz) - B.r;
          if (gap < reach && (!best || gap < best.gap)) best = { t, gap, ang: Math.atan2(dz, dx) };
        }
      return best;
    }
    for (const t of this.trunks) {
      const dx = p.x - t.x,
        dz = p.z - t.z,
        d = Math.hypot(dx, dz);
      if (d > 3) continue;
      const yr = p.y - t.base;
      if (yr < -0.6 || yr > t.top - 1.0) continue;
      const gap = d - TH.trunkRadius(t.A, clamp(yr + 1, 0, t.top));
      if (gap < reach && (!best || gap < best.gap)) best = { t, gap, ang: Math.atan2(dz, dx) };
    }
    return best;
  }
  ropeInReach(p, hangH) {
    // a swing whose rope the hands (hangH above p) can take → { s, dh }
    const hands = p.clone().add(new THREE.Vector3(0, hangH, 0));
    let best = null;
    for (const s of this.swings) {
      const dh = Math.hypot(hands.x - s.top.x, hands.z - s.top.z),
        bottom = s.top.y - s.L;
      if (dh < (s.reach || 1.65) && hands.y >= bottom - 0.65 && hands.y <= s.top.y - 0.3 && (!best || dh < best.dh))
        best = { s, dh }; // forgiving grab bubble + rope tail
    }
    if (best) return best;
    for (const s of this.swings) {
      const D = s.dock; // a Tarzan rope, or a trapeze, whose end is handed over on a floor (js/treehouse/zipline.js dockOf)
      if (!D) continue;
      const dh = Math.hypot(p.x - D.x, p.z - D.z);
      if (dh < 1.2 && Math.abs(p.y - D.y) < 0.7 && (!best || dh < best.dh)) best = { s, dh, dock: true };
    }
    return best;
  }
  // a zip line whose cable the hands (hangH above p) can take → { z, u, d } (js/move/zip.js)
  zipInReach(p, hangH) {
    let best = null;
    if (!this.zips?.length) return best;
    const hands = Q.set(p.x, p.y + hangH, p.z);
    for (const z of this.zips) {
      const n = z.cable.nearest(hands),
        q = z.cable.at(n.u);
      if (n.d < 1 && q.y > hands.y - 0.9 && n.u < 0.97 && (!best || n.d < best.d)) best = { z, u: n.u, d: n.d }; // over his head, or before his face
    }
    return best;
  }
  // the highest floor of the design (not the ground) at (x, z) no higher than maxY, or null
  floorAt(x, z, maxY) {
    let y = null;
    for (const s of this.surfs) {
      if (s.kind !== 'floor') continue;
      const h = this.surfY(s, x, z);
      if (h != null && h <= maxY && (y == null || h > y)) y = h;
    }
    return y;
  }

  // everything that comes within R of (x, z), trunks and things: for who asks many questions about one neighbourhood (the follow camera)
  around(x, z, R) {
    if (!Number.isFinite(x + z + R)) return { x, z, trunks: [], obs: [] }; // there is nothing around nowhere, and the search below would never end
    const S = this.solids(),
      trunks = new Set(),
      obs = new Set();
    for (const g of [S.grid, S.wood])
      for (let X = x - R; ; X = Math.min(X + 3, x + R)) {
        for (let Z = z - R; ; Z = Math.min(Z + 3, z + R)) {
          const c = g.at(X, Z);
          for (const t of c.trunks) trunks.add(t);
          for (const o of c.obs) obs.add(o);
          if (Z >= z + R) break;
        }
        if (X >= x + R) break;
      }
    return { x, z, trunks: [...trunks], obs: [...obs].filter((c) => Math.hypot(c.cx - x, c.cz - z) < c.far + R) };
  }
  // The nearest place to p where a person can stand with room to set off: no trunk within half a metre (where he was put: none that he touches), nothing in the way, headroom, ground
  // that is not too steep, on the same floor when p is on one. p is moved there and returned; as it was when there is none within `far`.
  freeSpot(p, top = p.y + 0.4, far = 9) {
    if (!this.real) {
      this.pushOutTrunks(p);
      return p;
    }
    const here = this.support(p.x, p.z, top, top, { y: 0, surf: null }),
      // If a rail or landing crowds a drop, find space on the same walkway, not on the terrain below.
      s0 = here.surf,
      floor = s0?.kind === 'floor' || s0?.stair || (s0?.kind === 'span' && !s0.net && !isBalanceSpan(s0)) ? s0 : null,
      q = new THREE.Vector3(),
      B0 = this.src.site().bounds,
      S = { y: 0, surf: null };
    for (const room of [0.5, 0.25])
      for (let r = 0; r <= far; r += 0.3)
        for (let k = 0, n = r ? Math.max(6, Math.round(r * 9)) : 1; k < n; k++) {
          const a = (k / n) * 2 * Math.PI + r;
          q.set(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r);
          if (B0 && (q.x < B0.x0 + 2 || q.x > B0.x1 - 2 || q.z < B0.z0 + 2 || q.z > B0.z1 - 2)) continue;
          const s = this.support(q.x, q.z, top + (floor ? 0 : r), floor ? top : top + 0.2, S);
          q.y = s.y;
          if (floor ? s.surf !== floor : s.surf && r > 0) continue;
          if (this.boleAt(q, MOVE.bodyR + (r ? room : 0.12)) || this.overlapsAt(q, MOVE.bodyH + 0.1)) continue;
          if (!s.surf) {
            const g = this.fall(q.x, q.z);
            if (Math.hypot(g[0], g[1]) > (r < far * 0.7 ? 0.7 : 1)) continue;
          }
          p.x = q.x;
          p.z = q.z;
          return p;
        }
    return p;
  }
}

const atMost = (p, x0, z0) => {
  const dx = p.x - x0,
    dz = p.z - z0,
    d = Math.sqrt(dx * dx + dz * dz);
  if (d > PUSH) {
    p.x = x0 + (dx * PUSH) / d;
    p.z = z0 + (dz * PUSH) / d;
  }
};
// A rope swing among the forest's trunks: the rider meets them too, not only the tree he hangs from (js/sim.js asks trunkDist)
function amongTrees(s, list) {
  const G = s.geo,
    near = list.filter((t) => Math.hypot(t.x - G.O.x, t.z - G.O.z) < s.L + 3);
  if (!near.length) return G;
  const C = {};
  return {
    ...G,
    trunkDist: (x, y) => {
      let d = G.trunkDist(x, y);
      const X = G.O.x + G.s.x * x,
        Z = G.O.z + G.s.z * x;
      for (const t of near) {
        if (y - t.base > heightOf(t)) continue;
        bole(t, y - t.base, C);
        d = Math.min(d, Math.hypot(X - C.x, Z - C.z) - C.r);
      }
      return d;
    },
  };
}
