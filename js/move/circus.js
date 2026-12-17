// The circus of the ski hill (2026-12-17), its rules: a rigging frame with a flying trapeze over a safety net, aerial silks, a
// trapeze and a long rope swing over crash mats; a tightrope over a net; three trampolines; a giant swing over a strip of mats.
// Rules only: no DOM, no meshes; runs in node. What it looks like: js/world/circus-look.js; what puts it up: js/move/circus-page.js.
//
//   const C = makeCircus({ at: [x, z] }, groundAt)        at: the middle of the rigging frame
//   site.extra = C.extra;  rules.circus = C;               js/move/world.js stands on C.extra.solids, grabs C.extra.swings, climbs
//                                                          C.extra.climbs, walks C.extra.surfs; js/move/tricks.js asks C.step(rules, dt, intent) first
//
// What is new in it, and how it works:
//   beds       a trampoline, the safety net and a crash mat are each a bed: a spring under the feet. He comes down into it, it gives
//              and throws him back up. A trampoline keeps most of the height and Jump near the bottom of the bounce adds to it (the
//              nearer the bottom, the more); Crouch kills the bounce. The net keeps a little, a mat nothing. The flips 1 to 4 are the
//              air tricks of js/move/tricks.js: landed on the feet they count, still turning they are a bail.
//   swings     the giant swing (pumped harder than a rope swing), the trapezes, the rope: Swing Lab's simulation (js/sim.js) as every
//              rope swing. The fly bar of the flying trapeze is handed over on its board (its `dock`).
//   the catch  flying from the fly bar, his hands that come within CATCH.reach of the catch bar take it, unless he is still turning.
// Units: metres, seconds, radians; three's frame (x east, y up, z south). Every swing hangs along z.
import * as THREE from 'three';
import { G0, clamp, hsp } from './common.js';
import { fence, lid, rectEdge } from './solids.js';
import { grabRope } from './traverse.js';

const { abs, max, min, hypot, sqrt, PI } = Math;

// ---------------------------------------------------------------- the numbers one would want to change
export const RIG = { w: 12, l: 28, h: 14, post: 0.16 }; // m: the rigging frame, across (x) and along (z), over its highest foot
export const FLY = {
  board: { at: -12.6, w: 2, l: 1.4, h: 7.5 }, // the flying trapeze's board: where along the frame, its size, over the ground
  out: 3.4, // m: the fly bar's rigging point this far ahead of the hands at the board
  catchAt: 6.25, // m: the catch bar's rigging point this far ahead of the fly bar's
  catchL: 5.75, // m: its ropes (tests/circus.test.mjs: from these a release anywhere from 30 to 65 degrees, or at the top, is caught)
  net: { x: [-5.2, 5.2], z: [-12.4, 5.5], up: 1.7 }, // the safety net under it, its top over the ground
};
// the catcher's bar swings to meet him: hands within `reach` of its arc (a rope of its length, up to `arc` rad either side) take it;
// hands: his hands over his feet (m); vy: not while he still rises faster than this (m/s)
export const CATCH = { reach: 0.9, arc: 0.65, hands: 2.0, vy: 6 };
export const SOUTH = {
  mat: { x: [-5.6, 5.6], z: [5.8, 13.6], up: 0.5 },
  silks: [-3.8, 9.6],
  trap: [0.2, 10.2],
  rope: [3.8, 9.6],
};
export const WIRE = { x: 10, z: [-13, 3], up: 3.2, half: 0.07, deck: 1.4, net: 1.0 }; // the tightrope, east of the frame
export const TRAMPS = [
  { x: 15, z: -9, w: 3.6, big: false },
  { x: 15, z: -2.4, w: 3.6, big: false },
  { x: 20.6, z: -5.6, w: 4.8, big: true },
];
export const GIANT = { x: -23, z: -4, L: 8.5, pump: 0.85, mat: { x: [-4.5, 4.5], z: [-22, 26], up: 0.6 } };
// what each bed does: omega (1/s) how stiff (half a bounce lasts PI / omega), keep: the share of the speed it gives back, push: m/s Jump
// adds at best, vmax: the fastest it throws (m/s), sink: how deep it may go (m)
export const BEDS = {
  tramp: { omega: 12, keep: 0.965, push: 1.9, vmax: 13.2, sink: 1.3, up: 1.0 },
  big: { omega: 11, keep: 0.975, push: 2.3, vmax: 15.2, sink: 1.6, up: 1.1 },
  net: { omega: 6.5, keep: 0.42, push: 0, vmax: 6, sink: 1.4 },
  mat: { omega: 10, keep: 0.02, push: 0, vmax: 2, sink: 0.42, settle: 4 },
};
export const TIMING = { early: 0.22, best: 0.2, settle: 1.1 }; // s: a Jump this long before he touches still counts; how far from the bottom it still adds; m/s: slower than this he stands

// ---------------------------------------------------------------- the circus
export class Circus {
  constructor({ at = [0, 0] } = {}, groundAt) {
    this.x = at[0];
    this.z = at[1];
    this.groundAt = groundAt;
    this.beds = [];
    this.solids = [];
    this.swings = [];
    this.climbs = [];
    this.surfs = [];
    this.posts = []; // [x, z, y0, y1]: what the look stands up
    this.build();
    this.extra = { solids: this.solids, swings: this.swings, climbs: this.climbs, surfs: this.surfs, zips: [] };
  }
  // the highest ground under a rectangle (local x0..x1, z0..z1); low: the lowest
  high(x0, x1, z0, z1, low = false) {
    let g = low ? Infinity : -Infinity;
    for (let x = x0; x <= x1 + 1e-6; x += max(0.5, (x1 - x0) / 8))
      for (let z = z0; z <= z1 + 1e-6; z += max(0.5, (z1 - z0) / 8)) {
        const y = this.groundAt(this.x + x, this.z + z);
        g = low ? min(g, y) : max(g, y);
      }
    return g;
  }
  // ---------------------------------------------------------------- what is solid, what swings, what is climbed
  build() {
    const X = this.x,
      Z = this.z,
      { w, l, h, post } = RIG;
    // the rigging frame: six towers, its top level over the highest foot
    const feet = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) feet.push([(sx * w) / 2, (sz * l) / 2]);
    this.top = max(...feet.map(([x, z]) => this.groundAt(X + x, Z + z))) + h;
    for (const [x, z] of feet) this.tower('circus-tower', x, z, this.top);
    // the flying trapeze: its board on two legs, the ladder up, the fly bar handed over at the board, the catch bar, the net
    const B = FLY.board;
    this.board = { x: X, z: Z + B.at, y: this.top - (RIG.h - B.h), w: B.w, l: B.l }; // at the same height under the frame, wherever the ground is
    this.floor('circus-board', 0, B.at, B.w, B.l, this.board.y, { firm: true });
    for (const sx of [-1, 1])
      this.tower('circus-board-leg', (sx * B.w) / 2 - sx * 0.1, B.at - B.l / 2 + 0.1, this.board.y);
    this.ladder('circus-board-ladder', B.w / 2 + 0.12, B.at - 0.2, this.board.y, 0); // at its side: the camera behind him on the bar looks past it
    const dock = { x: X, y: this.board.y, z: Z + B.at + B.l / 2 - 0.25 },
      reach = CATCH.hands - 0.05,
      flyZ = dock.z - Z + FLY.out,
      Lfly = hypot(FLY.out, this.top - (dock.y + reach));
    this.fly = this.swing('circus-fly', 0, flyZ, Lfly, { own: 'trapeze', dock, M: 70 });
    this.catch = this.swing('circus-catch', 0, flyZ + FLY.catchAt, FLY.catchL, { own: 'trapeze', M: 70, reach: 1.2 });
    const N = FLY.net;
    this.bed('net', 'circus-net', N.x, N.z, N.up);
    // over the mats at the south end: silks, a trapeze, a long rope
    const S = SOUTH,
      mat = this.bed('mat', 'circus-mat', S.mat.x, S.mat.z, S.mat.up),
      matY = (x, z) => this.groundAt(X + x, Z + z) + S.mat.up;
    this.silks = this.climb('circus-silks', S.silks[0], S.silks[1], matY(...S.silks), this.top - 0.4, {
      silks: true,
      pole: true,
    });
    this.trap = this.swing('circus-trapeze', S.trap[0], S.trap[1], this.top - (matY(...S.trap) + 2.35), {
      own: 'trapeze',
      M: 70,
    });
    this.rope = this.swing('circus-rope', S.rope[0], S.rope[1], this.top - (matY(...S.rope) + 2.2), {
      own: 'rope',
      M: 75,
    });
    this.matSouth = mat;
    // the tightrope: two small decks with ladders, a wire between, a net under it
    const Wd = WIRE,
      ends = Wd.z.map((z, i) => [Wd.x, z + (i ? 1 : -1) * (Wd.deck / 2 - 0.05)]),
      wy =
        max(...ends.map(([x, z]) => this.high(x - Wd.deck / 2, x + Wd.deck / 2, z - Wd.deck / 2, z + Wd.deck / 2))) +
        Wd.up;
    ends.forEach(([x, z], i) => {
      this.floor('circus-wire-deck' + i, x, z, Wd.deck, Wd.deck, wy, { firm: true });
      this.tower('circus-wire-post' + i, x, z + (i ? 1 : -1) * (Wd.deck / 2 - 0.1), wy + 2.2);
      this.ladder('circus-wire-ladder' + i, x + Wd.deck / 2 + 0.12, z, wy, 0);
    });
    const P1 = new THREE.Vector3(X + Wd.x, wy, Z + Wd.z[0]),
      P2 = new THREE.Vector3(X + Wd.x, wy, Z + Wd.z[1]);
    this.wire = { P1, P2, y: wy };
    this.surfs.push({
      kind: 'span',
      compId: 'circus-wire',
      P1,
      P2,
      sag: 0.06,
      half: Wd.half,
      net: false,
      along: new THREE.Vector3(0, 0, 1),
      side: new THREE.Vector3(-1, 0, 0),
      len: P1.distanceTo(P2),
    });
    this.bed('net', 'circus-wire-net', [Wd.x - 1.6, Wd.x + 1.6], [Wd.z[0], Wd.z[1]], Wd.net);
    // the trampolines: each bed level over the highest ground under it
    this.tramps = TRAMPS.map((t, i) => {
      const k = t.big ? 'big' : 'tramp',
        y = this.high(t.x - t.w / 2, t.x + t.w / 2, t.z - t.w / 2, t.z + t.w / 2) + BEDS[k].up;
      return this.bed(k, 'circus-tramp' + i, [t.x - t.w / 2, t.x + t.w / 2], [t.z - t.w / 2, t.z + t.w / 2], () => y);
    });
    // the giant swing: an A-frame over a long strip of mats
    const Gs = GIANT,
      ga = this.groundAt(X + Gs.x, Z + Gs.z) + Gs.mat.up, // the mat right under it: the rope's end is just in his reach from there,
      gy = ga + Gs.L + 2.8; // and his feet swing over it with room
    this.giantTop = gy;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        this.leg('circus-giant-leg', Gs.x + sx * 2.2, Gs.z + sz * 1.6, Gs.x + sx * 1.9, Gs.z, gy);
    this.giant = this.swing('circus-giant', Gs.x, Gs.z, Gs.L, { own: 'giant', pump: Gs.pump, M: 75, ya: gy });
    this.bed(
      'mat',
      'circus-giant-mat',
      [Gs.x + Gs.mat.x[0], Gs.x + Gs.mat.x[1]],
      [Gs.z + Gs.mat.z[0], Gs.z + Gs.mat.z[1]],
      Gs.mat.up,
    );
  }
  // a post that stands from the ground up to y (local x, z)
  tower(id, x, z, y) {
    const X = this.x + x,
      Z = this.z + z,
      g = this.groundAt(X, Z) - 0.3;
    this.solids.push(fence(id, 'post', X, Z, X + 0.001, Z, RIG.post, g, y));
    this.posts.push([X, Z, g, y]);
  }
  // a leg of an A-frame: from its foot (local) to the top at (tx, tz), as a slanting post
  leg(id, x, z, tx, tz, y) {
    const X = this.x + x,
      Z = this.z + z,
      g = this.groundAt(X, Z) - 0.3;
    this.solids.push(
      fence(
        id,
        'post',
        X,
        Z,
        this.x + tx + 0.001,
        this.z + tz,
        0.14,
        (u) => g + (y - g) * u - 1,
        (u) => g + (y - g) * u + 1,
      ),
    );
    this.posts.push([X, Z, g, y, this.x + tx, this.z + tz]);
  }
  // boards to stand on, w x l round local (x, z), at height y
  floor(id, x, z, w, l, y, more = {}) {
    const X = this.x + x,
      Z = this.z + z;
    this.solids.push(
      lid(
        id,
        X,
        Z,
        hypot(w, l) / 2,
        rectEdge(X, Z, 0, w, l),
        () => y - 0.12,
        () => y,
        y,
        y - 0.3,
        {
          stand: true,
          kind: 'deck',
          ...more,
        },
      ),
    );
  }
  // a ladder to climb, as the thin trunk of js/treehouse/ways.js: up from the ground at local (x, z) to a floor at y; face: the side he holds it from
  ladder(id, x, z, y, face) {
    const X = this.x + x,
      Z = this.z + z;
    return this.climb(id, x, z, this.groundAt(X, Z), y, { face, ladder: true });
  }
  climb(id, x, z, y0, y1, more) {
    const X = this.x + x,
      Z = this.z + z,
      t = {
        way: id,
        rec: { id: 'circus:' + id },
        A: { dbh: 0.07, trunkTop: 1e9, H: 1e9, limbs: [] },
        x: X,
        z: Z,
        base: y0,
        top: y1 - y0 + (more.silks ? 0 : 1.7),
        ...more,
      };
    this.climbs.push(t);
    return t;
  }
  // a rope (or a bar on two ropes) L long from the frame at local (x, z), swinging along z
  swing(id, x, z, L, { own, dock = null, pump, M = 75, reach, ya = this.top } = {}) {
    const X = this.x + x,
      Z = this.z + z,
      s = new THREE.Vector3(0, 0, 1),
      O = { x: X, z: Z },
      anchor = new THREE.Vector3(X, ya, Z),
      geo = {
        O,
        s,
        ya,
        anchor,
        ground: dock ? (u) => this.groundAt(X, Z + u) : (u) => this.floorAt(X, Z + u, ya - 0.5), // off a board he swings free of it
        trunkDist: () => 99,
        treeTop: ya + 5,
        lever: 0,
        W: (u, y) => new THREE.Vector3(X, y, Z + u),
      };
    const r = { compId: id, geo, L, M, top: anchor.clone(), own, dock, pump, reach };
    this.swings.push(r);
    return r;
  }
  // a bed (a trampoline, a net, a mat) over the local rectangle; up: its top over the ground there (a number), or a function of nothing (level)
  bed(kind, id, [x0, x1], [z0, z1], up) {
    const X0 = this.x + x0,
      X1 = this.x + x1,
      Z0 = this.z + z0,
      Z1 = this.z + z1,
      cx = (X0 + X1) / 2,
      cz = (Z0 + Z1) / 2,
      level = typeof up === 'function' ? up() : null,
      topAt = level != null ? () => level : (x, z) => this.groundAt(x, z) + up,
      B = { kind, id, x0: X0, x1: X1, z0: Z0, z1: Z1, cx, cz, top: topAt, level, ...BEDS[kind] };
    const hi = level ?? this.high(x0, x1, z0, z1) + up,
      lo = (level ?? this.high(x0, x1, z0, z1, true) + up) - 2;
    B.solid = lid(
      id,
      cx,
      cz,
      hypot(X1 - X0, Z1 - Z0) / 2,
      rectEdge(cx, cz, 0, X1 - X0, Z1 - Z0),
      (x, z) => topAt(x, z) - 0.3,
      topAt,
      hi,
      lo,
      {
        stand: true,
        kind: 'deck',
        own: 'circus-' + kind,
      },
    );
    this.solids.push(B.solid);
    this.beds.push(B);
    return B;
  }
  // the highest thing to stand on at (x, z) no higher than maxY: the beds, the boards, the ground (what a swing's feet meet)
  floorAt(x, z, maxY) {
    let y = this.groundAt(x, z);
    for (const c of this.solids) {
      if (!c.lid || c.topMax < y) continue;
      const t = c.top(x, z);
      if (t != null && t <= maxY && t > y) y = t;
    }
    return y;
  }
  bedAt(x, z) {
    for (const B of this.beds) if (x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1) return B;
    return null;
  }
  // ---------------------------------------------------------------- one step (js/move/tricks.js asks first): true when it moved him
  step(R, dt, w) {
    const b = R.body;
    if (b.bounce) return stepBed(R, dt, w);
    if (b.state !== 'air') {
      if (b.state !== 'swing') b.swungFrom = b.missTold = null;
      return false;
    }
    if (b.swungFrom?.compId === this.fly.compId && tryCatch(R, this, w)) return true;
    const B = this.bedAt(b.pos.x, b.pos.z);
    if (!B) return false;
    if (w.jump) b.tapAt = R.simT; // a Jump in the air over a trampoline: kept for the bounce to come
    if (w.crouchTap && B.push) {
      b.kill = true; // Crouch: the next touch stops the bounce
      w.crouchTap = false;
    }
    const y = B.top(b.pos.x, b.pos.z);
    if (b.vel.y < 0 && b.pos.y + b.vel.y * dt <= y) return touch(R, B, y, dt, w);
    return false;
  }
}

// ---------------------------------------------------------------- beds: a spring under the feet
function touch(R, B, y, dt, w) {
  const b = R.body,
    T = b.trick,
    turning = T?.kind === 'air' && !!T.move,
    landed = T?.kind === 'air' && !turning && (T.flips || T.spins || T.label);
  b.bounce = { B, t: 0, low: null, vIn: -b.vel.y, tap: R.simT - (b.tapAt ?? -9) < TIMING.early ? b.tapAt : null };
  b.pos.y = min(b.pos.y, y);
  R.emit('land', {
    how: B.kind,
    drop: (b.vel.y * b.vel.y) / (2 * G0),
    vy: -b.vel.y,
    speed: hsp(b.vel),
    surface: 'circus',
    airT: b.airT,
  });
  if (turning) {
    b.bounce.bail = true;
    b.trick = null;
    R.flow.brk();
    R.emit('circus', {
      text: B.push ? 'Bail! Finish the flip before you land' : 'Still turning: a soft landing',
      ms: 1600,
    });
  } else if (landed) {
    const text = T.flips ? (T.flips > 1 ? `${T.flips}x Flip` : T.label) : T.spins ? `${T.spins * 360} Spin` : T.label;
    b.trick = null;
    R.move('bounce');
    R.emit('trick', { kind: 'land', label: text + '!', chain: T.chain || 1 });
    R.emit('circus', {
      text: `${text}! ${B.kind === 'big' ? 'on the big trampoline' : B.kind === 'tramp' ? 'on the trampoline' : 'onto the ' + B.kind}`,
      ms: 1300,
    });
  }
  return stepBed(R, dt, w);
}
function stepBed(R, dt, w) {
  const b = R.body,
    O = b.bounce,
    B = O.B,
    y = B.top(b.pos.x, b.pos.z),
    k = B.omega * B.omega;
  O.t += dt;
  if (w.jump) O.tap = R.simT;
  if (w.crouchTap || w.crouch) b.kill = true;
  const depth = y - b.pos.y;
  b.vel.y += (-G0 * R.gf + k * max(0, depth)) * dt;
  b.pos.y += b.vel.y * dt;
  if (O.low == null && b.vel.y >= 0) O.low = R.simT; // the bottom of the bounce
  // across a trampoline he keeps most of his way; a net and a mat take it; he stays on it
  const f = Math.exp(-(B.push ? 2.2 : 9) * dt);
  b.vel.x *= f;
  b.vel.z *= f;
  b.pos.x = clamp(b.pos.x + b.vel.x * dt, B.x0 + 0.25, B.x1 - 0.25);
  b.pos.z = clamp(b.pos.z + b.vel.z * dt, B.z0 + 0.25, B.z1 - 0.25);
  if (y - b.pos.y > B.sink) {
    b.pos.y = y - B.sink; // the bed is at its deepest: it takes what is left
    b.vel.y = max(b.vel.y, 0);
  }
  if (b.pos.y < y || b.vel.y < 0) return true;
  // off the bed again: what it gives back, and what his legs add
  b.bounce = null;
  let v = b.vel.y * sqrt(B.keep);
  if (b.kill || O.bail) v = b.kill ? 0 : min(v, 2.5);
  else if (B.push && O.tap != null && O.low != null) {
    const off = abs(O.tap - O.low),
      q = clamp(1 - off / TIMING.best, 0, 1);
    if (q > 0) {
      v += B.push * (0.35 + 0.65 * q);
      R.emit('circus', { text: q > 0.75 ? 'Perfect timing!' : q > 0.35 ? 'Good push' : 'A little late', ms: 900, q });
      O.q = q;
    }
  }
  v = min(v, B.vmax);
  b.kill = false;
  b.tapAt = null;
  if (v < (B.settle || TIMING.settle)) {
    // too little to fly: he stands on it (a mat or the net after a fall)
    b.vel.set(0, 0, 0);
    b.pos.y = y;
    b.state = R.footState(B.solid.surf);
    b.surf = B.solid.surf;
    b.fromJump = false;
    if (O.bail && !B.push) {
      b.state = 'stun';
      b.act = { t: 0, T: 0.7, vOut: null };
    }
    return true;
  }
  b.vel.y = v;
  if (!B.push) b.vel.set(b.vel.x * 0.3, v, b.vel.z * 0.3); // out of a net he comes up, not on
  R.toAir();
  b.fromJump = true;
  b.peakY = b.pos.y;
  b.lastBounce = { q: O.q || 0, v, kind: B.kind };
  R.out.statMax('bounceSpeed', v);
  R.emit('bounce', { kind: B.kind, v, q: O.q || 0 });
  return true;
}

// ---------------------------------------------------------------- the catch
function tryCatch(R, C, w) {
  const b = R.body,
    s = C.catch,
    hx = b.pos.x - s.top.x,
    hy = b.pos.y + CATCH.hands - s.top.y,
    hz = b.pos.z - s.top.z,
    ang = Math.atan2(hz, -hy);
  if (abs(hypot(hx, hy, hz) - s.L) > CATCH.reach || abs(ang) > CATCH.arc || abs(hx) > CATCH.reach || b.vel.y > CATCH.vy)
    return false;
  if (b.trick?.kind === 'air' && b.trick.move) {
    if (!b.missTold) R.emit('circus', { text: 'Missed! Hands are not free while you turn: flip earlier', ms: 1800 });
    b.missTold = true;
    return false;
  }
  const T = b.trick,
    text =
      T?.kind === 'air' && (T.flips || T.spins)
        ? `${T.flips ? (T.flips > 1 ? T.flips + 'x Flip' : T.label) : T.label} to the catch!`
        : 'Catch!';
  b.trick = null;
  b.swungFrom = null;
  grabRope(R, s);
  R.move('catch');
  R.emit('circus', { text, ms: 1600 });
  R.emit('catch', { label: text });
  return true;
}

// the circus of a place, where there is one
export const CIRCUSES = { 'ski-hill': { at: [8, 172] } };
export function circusFor(name, groundAt) {
  const c = CIRCUSES[name];
  return c ? new Circus(c, groundAt) : null;
}
export const makeCircus = (o, groundAt) => new Circus(o, groundAt);
