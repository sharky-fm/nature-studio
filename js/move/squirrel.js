// The squirrel: how he moves, 120 steps a second. Rules only: no DOM, no meshes, runs in plain node, the same run every time. Hung into js/move/rules.js with one line.
//
//   R.squirrel = new Squirrel({ bark, ground, water, trunks, trunkAt, home, acorns, roam });  R.squirrel.begin(R, place, way)      (js/move/squirrel-mode.js, tests/squirrel-rig.mjs)
// He is a place on the skin (c; squirrel-skin.js: wood, ground and trunks as one surface), a direction along it (dir) and a speed (v). Everything else hangs on these:
//   the place   is walked along the skin and never leaves it. up, face and lift are smoothed (squirrel-body.js), for the skin turns sharply in crotches
//   the stick   is read against the picture when it is pushed, and then carried along with the skin (want): so "up" goes on meaning the same way round a trunk, over a fork and under a limb,
//               whatever the lens does meanwhile. It is read anew when the thumb goes somewhere else, or when the person turns the view
//   the road    along a limb he keeps to the top of it by himself, goes round what stands on it, and takes the fork the stick points at (pace, way, fork)
//               He thinks in roads: a limb, and out or in on it (lockL, lockA). What he only touches in passing is no road (onto): he skips past it (skip: a short bound that stays by the wood).
//               Where a limb ends in its parent it is settled a good way before how it goes on (meet, join): up a trunk while the thumb says up, else the way nearer to the one he has
//   the leap    squirrel-leap.js chooses where; in the air he goes exactly along that arc. With no place to go to: a bound on the wood he is on; into the open only off a trunk with the stick down, or from a tip with Jump held: spread flat
//               and steering until something catches him (squirrel-air.js)
// Intent: w.x, w.y, w.mag (stick), w.jump, w.jumpEnd, and w.eye { rx, ry, rz, fx, fy, fz, ux, uy, uz, px, py, pz, hand }: right, forward, up and place of the lens; hand: the person turns it just now
//
// b.sq (swarm/squirrel/CONTRACT.md), and more than is written there:
//   lift   m his middle is over where it would be on flat skin (he spans a crotch): the middle of his body is pos + up * (half his height + lift)
//   aim    null, or as `next`: where he would land, while Jump is held;   hold  0..1 how long it is held: he crouches for it
//   swing  while gait is 'swing': { x, y, z the way of the limb he hangs on, a how far round it (rad, 0 = on top), go the whole turn, dir }
import {
  Skin,
  GROUND,
  TRUNK,
  V,
  dot,
  set,
  copy,
  unit,
  flat,
  spin,
  bend,
  carry,
  toward,
  clamp,
  smooth,
  mix,
} from './squirrel-skin.js';
import { Leaps, copyPlace } from './squirrel-leap.js';
import { Gait, footBlank } from './squirrel-gait.js';
import { press, leap, bound, fly, round, grab } from './squirrel-air.js';
import { body, mind } from './squirrel-body.js';
import { RUN, TIME } from './squirrel-tune.js';

const NONE = [],
  Y = { x: 0, y: 1, z: 0 },
  A = { ...V(), k: 0.5, r: 0.5, cx: 0.5, cy: 0.5, cz: 0.5 },
  A2 = { ...A },
  W = V(),
  T = V(),
  N = V(),
  P = V(),
  RAD = V(),
  TOP = V(),
  LAT = V(),
  KID = V(),
  E = V(),
  OLD = V(),
  WAS = V(),
  wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const STILL = { x: 0, y: 0, mag: 0, v: V(0, 0, 0), jump: false, jumpEnd: false, eye: null }; // asleep: the lens is still on its way to him
const landing = () => ({
  ...V(),
  nx: 0.5,
  ny: 0.5,
  nz: 0.5,
  limb: 0,
  r: 0.5,
  in: 0.5,
  s: 0.5,
  T: 0.5,
  vx: 0.5,
  vy: 0.5,
  vz: 0.5,
  cost: 0.5,
  run: 0,
});

export class Squirrel {
  constructor({ bark, ground, water = null, trunks = null, trunkAt = null, home = null, acorns = [], roam = null }) {
    const S = (this.S = new Skin({ bark, ground, water, trunks, trunkAt, home }));
    this.home = home;
    this.roam = roam || RUN.home; // m from his tree: from here he turns round by himself, beyond this he does not go
    this.leaps = new Leaps(S);
    this.gait = new Gait(S);
    this.acorns = acorns;
    this.c = S.contact();
    this.c2 = S.contact();
    for (const k of ['at', 'vel', 'dir', 'face', 'up', 'want', 'world', 'lane', 'F', 'D', 'p0', 'v0', 'n0', 'f0', 'g'])
      this[k] = V(); // F, D: where the stick points on the picture, along the skin and in space; p0, v0, n0, f0: how a leap began; g: what pulls at him in it
    this.ask = { c: this.c, n: V(), way: V(), speed: 0.5, far: false, eye: null, wall: false, open: false };
    this.next = landing();
    this.aimed = landing();
    this.hang = {
      ...V(),
      a: 0.5,
      from: 0.5,
      go: 0.5,
      dir: 1,
      cx: 0.5,
      cy: 0.5,
      cz: 0.5,
      T: 0.5,
      t: 0.5,
      v: 0.5,
      s: 0.5,
    };
    this.sq = {
      gait: 'cling',
      up: this.up,
      face: this.face,
      phase: 0.5,
      stride: 0.5,
      speed: 0.5,
      turn: 0.5,
      bend: 0.5,
      foot: [footBlank(), footBlank(), footBlank(), footBlank()],
      next: null,
      girth: 0.5,
      sag: 0.5,
      alert: 0.5,
      look: V(),
      lift: 0.5,
      aim: null,
      swing: null,
      hold: 0.5,
    };
    this.hear = (l, o) => grab(this, l, o);
    this.beside = (l, o) => this.hem(l, o);
    this.block = Array.from({ length: 9 }, () => ({ a: 0.5, need: 0.5, k: 0.5 }));
    this.m = 0;
    this.mx = 1;
    this.mr = 0.5;
  }
  // put down at p, or at the skin nearest to it; way: which way he looks
  begin(R, p, way = Y) {
    const b = R.body,
      { S, c, sq, up, dir } = this;
    this.R = R;
    S.lx = 1e9;
    S.about(p);
    if (!S.touch(p, c)) {
      const q = set(P, p.x, S.land(p.x, p.z) + 0.01, p.z);
      if (!S.touch(q, c) && this.home) S.touch(set(P, this.home.x + 0.6, this.home.y + 1.2, this.home.z), c);
    } // nothing within reach: the ground under it
    Object.assign(this, {
      time: TIME,
      mode: 'skin',
      v: 0,
      t: 0,
      n: 0,
      calm: 0,
      push: 0,
      held: false,
      fresh: 0,
      anchor: 0,
      last: 0,
      side: 1,
      press: -1,
      only: false,
      buf: 0,
      take: -1,
      laneT: 0,
      laneL: -1,
      laneD: 0,
      lockL: -1,
      lockA: 0,
      lockT: 0,
      landT: 0,
      landFor: 0,
      boost: 0,
      blocked: 0,
      stubT: 0,
      takeT: 0,
      tight: 0,
      join: null,
      odd: 0,
      thenTo: -1,
      thenWay: 1,
      firm: 0,
      wet: 0,
      hop: 0,
      runs: 0,
      quiet: false,
      level: null,
      airT: 0,
      T: 0,
      spread: 0,
      lost: false,
      best: 1e9,
      chat: 5,
      flatHere: false,
      tip: false,
      sagV: 0,
    });
    set(up, c.nx, c.ny, c.nz);
    copy(dir, way);
    if (flat(dir, up) < 0.05) {
      set(dir, 1, 0, 0);
      if (flat(dir, up) < 0.05) {
        set(dir, 0, 0, 1);
        flat(dir, up);
      }
    }
    for (const k of ['face', 'want', 'f0']) copy(this[k], dir);
    copy(this.lane, up);
    copy(this.at, c);
    copy(sq.look, c);
    Object.assign(sq, {
      gait: 'cling',
      phase: 0,
      stride: 0.1,
      speed: 0,
      turn: 0,
      bend: 0,
      next: null,
      girth: c.r,
      sag: 0,
      alert: 1,
      lift: 0,
      aim: null,
      swing: null,
      hold: 0,
    });
    for (let i = 0; i < 4; i++) {
      const f = sq.foot[i];
      this.gait.place(this, i, 0, f);
      f.on = true;
      f.t = 1;
    }
    b.sq = sq;
    b.surf = null;
    b.vel.set(0, 0, 0);
    this.out(b);
    return b;
  }
  tell(what) {
    this.R.emit('squirrel', { what, limb: this.mode === 'air' ? null : this.c.limb, speed: this.v });
  }

  // dt: s of his own time (js/move/rules.js gives him the player's times this.time)
  step(R, dt, w) {
    if (this.asleep) w = STILL;
    const b = R.body,
      { S, c } = this,
      was = S.lx;
    this.R = R;
    this.t += dt;
    this.n++;
    S.about(b.pos);
    S.brush = true;
    S.road(c.limb, this.take >= 0 || !this.join ? this.take : this.join.to);
    if (S.lx !== was && this.mode === 'skin') S.settle(c.x, c.y, c.z, c, 8);
    S.brush = false; // other trunks near by
    this.landT = Math.max(0, this.landT - dt);
    this.boost = Math.max(0, this.boost - dt);
    this.buf = Math.max(0, this.buf - dt);
    this.read(w, dt);
    press(this, w, dt);
    if (this.mode === 'skin') {
      S.brush = true;
      this.run(dt, w);
      S.brush = false;
    } else if (this.mode === 'swing') round(this, dt);
    else fly(this, dt, w);
    body(this, dt);
    S.brush = true;
    S.road(c.limb, this.take >= 0 || !this.join ? this.take : this.join.to);
    this.gait.step(this, dt);
    S.brush = false;
    mind(this, dt);
    this.out(b);
    this.pick(b);
  }

  // ================================================================ the stick: what it means on the skin under him
  // the way it points on the picture → D in space, F along the skin; → how clear that is, 0..1
  seen(w, n) {
    const e = w.eye,
      ny = Math.abs(n.y),
      a = mix(0.35 + ny, 1.2, e?.over || 0),
      k = 1 - 0.6 * ny,
      D = this.D;
    if (e) {
      set(
        D,
        w.x * e.rx + w.y * (e.fx * a + e.ux * k),
        w.x * e.ry + w.y * (e.fy * a + e.uy * k),
        w.x * e.rz + w.y * (e.fz * a + e.uz * k),
      );
      this.side = n.x * e.fx + n.y * e.fy + n.z * e.fz > 0.15 ? -1 : 1;
    } else set(D, w.v.x, w.y * (1 - ny), w.v.z);
    const l = unit(D);
    copy(this.F, D);
    return l > 1e-6 ? flat(this.F, n) : 0;
  }
  read(w, dt) {
    const n = this.mode === 'air' ? this.up : set(N, this.c.nx, this.c.ny, this.c.nz);
    if (w.mag <= 0.12) {
      this.push = this.fresh = 0;
      this.held = false;
      return;
    }
    this.push = Math.min(1, w.mag);
    const a = Math.atan2(w.x, w.y),
      q = (this.fresh = this.seen(w, n)),
      K = this.want,
      F = this.F;
    if (!this.held) {
      this.held = true;
      this.lockL = -1;
      this.join = null;
      this.anchor = this.last = a;
      copy(K, q > 0.12 ? F : this.dir);
      this.take = -1;
      this.round(n);
      return;
    }
    if (a !== this.last) {
      spin(K, n, -wrap(a - this.last) * this.side);
      this.last = a;
    }
    flat(K, n);
    this.anchor += wrap(a - this.anchor) * 0.9 * dt;
    const off = Math.acos(clamp(dot(K, F), -1, 1)); // small moves of the thumb turn it by as much; a thumb that creeps is no new word
    if (Math.abs(wrap(a - this.anchor)) > 0.5 || w.eye?.hand) {
      this.anchor = a;
      this.lockL = -1;
      this.join = null;
      if (q > 0.25) copy(K, F);
      this.take = -1;
      this.round(n);
    } // somewhere else: what it says on the picture now
    else if (q > 0.5 && this.mode === 'skin') {
      if (off < 0.6) {
        this.odd = 0;
        toward(K, F, off * 1.6 * dt);
      } else if (
        this.lockL !== this.c.limb &&
        this.take < 0 &&
        !this.join &&
        this.level === null &&
        (this.odd += dt) > 0.45 &&
        off < 2.4
      )
        toward(K, F, 3 * dt);
    } // nothing holds him to a road, and for half a second the picture has said something else
  }

  // to the side, on a trunk: he is meant to go round it, and at the height where he is
  round(n) {
    const c = this.c;
    this.level =
      c.limb < GROUND &&
      c.r > 0.1 &&
      Math.abs(n.y) < 0.6 &&
      Math.abs(this.want.y) < 0.4 &&
      (c.limb === 0 || this.S.limbs[c.limb].bole || this.S.limbs[c.limb].part === 'root')
        ? c.y
        : null;
  }

  // ================================================================ on the skin
  run(dt, w) {
    const { S, c, dir, want: K } = this,
      limb = c.limb;
    set(N, c.nx, c.ny, c.nz);
    let most = 0;
    this.tip = false;
    if (this.push) {
      copy(W, K);
      flat(W, N);
      most = this.pace(w, dt);
      if (this.mode !== 'skin') return;
    } else copy(W, dir);
    // turning: on the spot when he is slow, in a bow when he is fast; nearly back the way he came: he brakes first
    const a = bend(dir, W, N),
      aa = Math.abs(a),
      rate = Math.min(RUN.turn[0], RUN.turn[1] / Math.max(0.5, this.v));
    spin(dir, N, clamp(a, -rate * dt, rate * dt));
    const to = most * (aa < 0.55 ? 1 : aa > 1.4 ? 0 : 1 - (aa - 0.55) / 0.85);
    this.v =
      this.v < to
        ? Math.min(to, this.v + RUN.acc * (this.boost > 0 ? 1.7 : 1) * dt)
        : Math.max(to, this.v - RUN.brake * dt);
    if (this.tip && c.limb < GROUND && S.limbs[c.limb].part === 'stub' && (this.stubT += dt) > 0.12) {
      this.stubT = 0;
      leap(this, w, false);
      return;
    } // at the end of a dead stub there is nothing but to leap off it
    if (this.v < 1e-3) {
      this.v = 0;
      copy(this.at, c);
      return;
    }
    const x = N.x,
      y = N.y,
      z = N.z,
      step = this.v * dt;
    copy(OLD, dir);
    const rad = c.r,
      old = c.s;
    let gone = S.walk(c, dir, step);
    if (gone < step * 0.35) gone += this.over(dir);
    set(N, c.nx, c.ny, c.nz);
    // On big wood what the stick means goes round with the skin. On thin wood it stays the way in space that it was: a twig is crossed in a step, and to go round with it would turn him back
    const thin = c.limb < GROUND && Math.min(c.r, rad) < 0.06,
      g = this.world,
      h = g.x * x + g.y * y + g.z * z,
      q = Math.sqrt(Math.max(0, 1 - h * h));
    if (thin) {
      set(g, K.x * q + x * h, K.y * q + y * h, K.z * q + z * h);
      copy(K, g);
      if (flat(K, N) < 0.3) {
        copy(K, dir);
        flat(K, N);
      }
    } else {
      carry(K, x, y, z, N);
      flat(K, N);
      copy(g, K);
    }
    carry(this.lane, x, y, z, N);
    copy(this.at, c);
    const on = this.lockL === c.limb && this.lockT > 0.05 ? this.lockA : 0;
    if (on && this.push && c.limb < GROUND && c.limb === limb) {
      // something stands close before him, or a crotch folds his way back: past it
      const fold = dot(dir, OLD) < 0.55 && (S.axis(c, A), dot(dir, A) * on < dot(OLD, A) * on - 0.4);
      if (
        (fold || (gone < step * 0.35 && (this.n & 1) === 0)) &&
        this.v > 0.2 &&
        this.skip(c.limb, c.s + on * (0.12 + c.r), on * 0.08, 4, on)
      )
        return;
      if (fold) {
        copy(dir, OLD);
        if (flat(dir, N) < 0.2) copy(dir, K);
      }
    }
    if (gone < step * 0.35) {
      this.blocked += dt;
      if (this.blocked > 0.06) {
        this.v *= 0.5;
        spin(dir, N, (Math.floor(this.blocked * 8) % 2 ? -1 : 1) * 0.5);
      }
    } else this.blocked = Math.max(0, this.blocked - 2 * dt); // held up: a little to the one side, then to the other
    if (c.limb !== limb) this.onto(limb, old, OLD);
  }
  // he has come from one limb onto another
  onto(limb, old, was) {
    const { S, c, dir, want: K } = this,
      B = S.full,
      J = this.join,
      to = c.limb;
    this.laneT = 0;
    this.stubT = 0;
    if (to === this.take) {
      S.axis(c, A);
      copy(P, A);
      if (flat(P, N) > 0.2) {
        copy(K, P);
        this.anchor = this.last;
      }
      this.take = -1;
      this.join = null;
      return;
    } // onto the limb he was going for: the stick means along it now
    if (this.take >= 0 && B.parent[this.take] !== to) this.take = -1;
    if (limb >= GROUND || to >= GROUND) {
      this.join = null;
      return;
    }
    if (J && J.t > 0 && to !== J.to && J.round) {
      if (to === this.thenTo) {
        this.join = null;
        this.along(this.thenWay);
        return;
      }
      if (c.r < 0.045) {
        J.from = to;
        return;
      }
      this.join = null;
      S.axis(c, A);
      const s = dot(was, A);
      if (Math.abs(s) > 0.3 && S.limbs[to].part !== 'root') this.along(s > 0 ? 1 : -1);
      return;
    }
    if (J && (to === J.from || (to === J.to && Math.abs(c.s - J.s) < J.h + J.r + 0.1))) {
      if (to === J.to) {
        this.along(J.way);
        if (dot(dir, K) < -0.1 && this.skip(to, c.s + J.way * 0.12, J.way * 0.06, 4, J.way)) return;
      }
      return;
    }
    this.join = null;
    if (S.limbs[to].part === 'root') return;
    S.axis(c, A);
    const s = dot(was, A),
      up = B.parent[limb] === to;
    if (this.lockL === limb && this.take < 0) {
      // he was following the one: what he only touches in passing he goes round, and on along it
      const q = B.spot(limb, old),
        w = this.lockA;
      if (!up && (w < 0 || S.end(limb) - old > 0.25)) {
        this.thenTo = J && !J.round ? J.to : -1;
        this.thenWay = J ? J.way : 1; // where he was bound for
        if (this.skip(limb, old + w * (0.1 + 1.5 * Math.min(c.r, 0.06)), w * 0.07, 4, w)) return;
        const j = this.mind();
        j.x = c.x - q.x;
        j.y = c.y - q.y;
        j.z = c.z - q.z;
        set(P, q.tx, q.ty, q.tz);
        flat(j, P);
        j.tx = q.tx;
        j.ty = q.ty;
        j.tz = q.tz;
        j.cx = q.x;
        j.cy = q.y;
        j.cz = q.z;
        j.from = to;
        j.to = limb;
        j.way = w;
        j.s = old;
        j.r = q.r;
        j.h = 0.12 + 2 * c.r;
        j.near = 1e9;
        j.sharp = 0;
        j.t = 1e-6;
        j.round = true;
        return;
      }
      if (Math.abs(s) > 0.25) {
        this.along(s > 0 ? 1 : -1);
        if (dot(dir, P) < 0) copy(dir, P);
        return;
      } // else along the other one, the way that is nearer to the one he had
    }
    if (c.r < 0.12 && dot(dir, was) < 0) {
      copy(P, A);
      if (Math.abs(s) > 0.3 && flat(P, N) > 0.3) {
        if (s < 0) {
          P.x = -P.x;
          P.y = -P.y;
          P.z = -P.z;
        }
        copy(dir, P);
        if (dot(K, P) < 0) copy(K, P);
      }
    } // a crotch folds the way over, and the skin alone would send him back
  }
  // A skip to a free place on limb l, from s0 metres along it on, by steps of ds (n of them): past what stands in his way, across a sharp crotch, onto a limb that leaves this one. way: how he goes on there
  skip(l, s0, ds, n, way) {
    const { S, c, c2: o } = this,
      B = S.full,
      F = S.wood;
    let best = 9,
      bs = 0,
      ba = 0,
      bm = 0;
    S.brush = false;
    const px = c.x + c.nx * 0.03,
      py = c.y + c.ny * 0.03,
      pz = c.z + c.nz * 0.03,
      end = S.end(l) - 0.04;
    for (let i = 0; i < n; i++) {
      const s = s0 + ds * i;
      if (s < 0.04 || s > end) continue;
      const q = B.spot(l, s),
        r = q.r + 0.004;
      set(KID, q.tx, q.ty, q.tz);
      set(RAD, px - q.x, py - q.y, pz - q.z);
      if (flat(RAD, KID) < 1e-3) continue;
      copy(TOP, Y);
      const lev = flat(TOP, KID);
      for (let j = 0; j < 9; j++) {
        const a = (j % 2 ? -1 : 1) * ((j + 1) >> 1) * 0.45;
        copy(P, RAD);
        spin(P, KID, a);
        const x = q.x + P.x * r,
          y = q.y + P.y * r,
          z = q.z + P.z * r,
          far = Math.sqrt((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2),
          cost = 0.3 * Math.abs(a) + 0.2 * i + 0.4 * lev * (1 - dot(P, TOP)) + Math.max(0, far - 0.5) * 3;
        if (cost >= best || far < 0.05) continue;
        if (F.field(x + P.x * 0.045, y + P.y * 0.045, z + P.z * 0.045) < 0.025) continue;
        for (let m = 0; m < 2; m++) {
          this.middle(m, x, y, z, P, far, q);
          let ok = true;
          for (let k = 1; k < 4 && ok; k++) {
            const u = k / 4,
              h = 4 * u * (1 - u);
            ok =
              F.field(
                c.x + (x - c.x) * u + E.x * h + (c.nx + (P.x - c.nx) * u) * 0.03,
                c.y + (y - c.y) * u + E.y * h + (c.ny + (P.y - c.ny) * u) * 0.03,
                c.z + (z - c.z) * u + E.z * h + (c.nz + (P.z - c.nz) * u) * 0.03,
              ) > 0.012;
          }
          if (ok) {
            best = cost + 0.1 * m;
            bs = s;
            ba = a;
            bm = m;
            break;
          }
        }
      }
    }
    if (best > 8) {
      S.brush = true;
      return false;
    }
    const q = B.spot(l, bs),
      r = q.r + 0.004;
    set(KID, q.tx, q.ty, q.tz);
    set(RAD, px - q.x, py - q.y, pz - q.z);
    flat(RAD, KID);
    spin(RAD, KID, ba);
    const ok = S.settle(q.x + RAD.x * r, q.y + RAD.y * r, q.z + RAD.z * r, o, 12) && o.limb === l;
    S.brush = true;
    if (!ok) return false;
    const far = Math.sqrt((o.x - c.x) ** 2 + (o.y - c.y) ** 2 + (o.z - c.z) ** 2);
    this.middle(bm, o.x, o.y, o.z, RAD, far, q);
    bound(this, o, clamp(far / Math.max(2, this.v), 0.07, 0.22), E, way, true);
    return true;
  }
  // E: how far the middle of such a skip stands out from the straight line: 0 away from both skins, 1 sideways round limb l
  middle(m, x, y, z, n, far, q) {
    const c = this.c,
      h = 0.012 + 0.07 * far;
    set(E, c.nx + n.x, c.ny + n.y, c.nz + n.z);
    if (unit(E) < 0.2) copy(E, n);
    if (m) {
      set(E, (x - c.x) / 2 + n.x * 0.05, (y - c.y) / 2 + n.y * 0.05, (z - c.z) / 2 + n.z * 0.05);
      const a = E.x * q.tx + E.y * q.ty + E.z * q.tz;
      E.x -= a * q.tx;
      E.y -= a * q.ty;
      E.z -= a * q.tz;
      return;
    }
    E.x *= h;
    E.y *= h;
    E.z *= h;
  }
  mind() {
    return (this.join = this.spare ||=
      {
        ...V(),
        tx: 0.5,
        ty: 0.5,
        tz: 0.5,
        cx: 0.5,
        cy: 0.5,
        cz: 0.5,
        from: 0,
        to: 0,
        way: 1,
        s: 0.5,
        r: 0.5,
        h: 0.5,
        near: 0.5,
        sharp: 0.5,
        t: 0.5,
        round: false,
      });
  }
  // from here on the stick means along this limb, out (1) or in (-1)
  along(way) {
    const { S, c, want: K } = this;
    S.axis(c, A);
    set(P, A.x * way, A.y * way, A.z * way);
    if (flat(P, N) > 0.2) copy(K, P);
    this.anchor = this.last;
    this.lockL = c.limb;
    this.lockA = way;
    this.lockT = 0.1;
    this.level = null;
    this.firm = 0.4;
  }
  // a crease too sharp to walk through, or a ledge in the skin (there are some of 2 cm where roots meet): a short step across it. → metres
  over(dir) {
    const { S, c, c2: o } = this;
    for (let k = 0.008; k < 0.026; k += 0.004) {
      if (!S.settle(c.x + dir.x * k + c.nx * k, c.y + dir.y * k + c.ny * k, c.z + dir.z * k + c.nz * k, o, 14))
        continue;
      const x = o.x - c.x,
        y = o.y - c.y,
        z = o.z - c.z,
        d = Math.sqrt(x * x + y * y + z * z);
      if (d > 0.034 || x * dir.x + y * dir.y + z * dir.z < 0.003) continue;
      carry(dir, c.nx, c.ny, c.nz, set(P, o.nx, o.ny, o.nz));
      copyPlace(c, o);
      flat(dir, P);
      return d;
    }
    return 0;
  }
  // how fast he may go here; and W, the way he wants, becomes the way he takes
  pace(w, dt) {
    const { S, c, dir, want: K } = this,
      q = this.push,
      m = q > 0.92 ? 1 : 0.12 + 0.88 * ((q - 0.12) / 0.8) ** 1.35,
      earth = c.limb === GROUND;
    S.axis(c, A);
    let most = mix(RUN.most[0], RUN.most[1], smooth(RUN.thick[0], RUN.thick[1], earth ? 1 : c.r));
    if (w.dash) most *= RUN.dash;
    if (this.boost > 0) most *= 1.3;
    if (S.water) {
      if (!earth) this.wet = 0;
      else if ((this.n & 3) === 0) this.wet = smooth(0.012, 0.05, S.deep(c.x, c.z));
      if (this.wet > 0) most = mix(most, RUN.swim, this.wet);
    }
    let road = 0;
    if (A.k && c.limb < GROUND && Math.abs(dot(A, N)) > 0.93) A.k = 0; // where a trunk stands in the ground, or on the end of a limb: there is no way along
    if (A.k) {
      const tree = c.limb < GROUND,
        root = tree && S.limbs[c.limb].part === 'root';
      copy(T, A);
      const q = flat(T, N);
      if (this.firm > 0) {
        this.firm -= dt;
        if (q > 0.35 && this.lockL === c.limb) {
          set(P, T.x * this.lockA, T.y * this.lockA, T.z * this.lockA);
          toward(K, P, 9 * dt);
          copy(W, K);
        }
      } // he has just come onto it, out of a crotch where no way is the way along: until he is clear of that
      const cos = dot(W, T);
      if (tree) set(RAD, c.x - A.cx, c.y - A.cy, c.z - A.cz);
      else copy(RAD, N);
      if (flat(RAD, A) < 1e-4) {
        copy(RAD, N);
        flat(RAD, A);
      }
      set(LAT, A.y * RAD.z - A.z * RAD.y, A.z * RAD.x - A.x * RAD.z, A.x * RAD.y - A.y * RAD.x); // out of the wood; to the side of the limb
      const meets = this.join && this.pass(dt);
      if (this.mode !== 'skin') return 0;
      if (tree && !root && !meets) {
        this.fork(cos, dt);
        if (this.mode !== 'skin') return 0;
      } else this.take = -1;
      if (meets) road = 1;
      else if (this.take < 0 && q > 0.5 && !root) {
        const ac = Math.abs(cos),
          bulk = tree ? S.full.bulk[c.limb] : 0,
          slim = tree ? 1 - smooth(0.12, 0.28, c.r) : 0,
          thin = tree ? (1 - smooth(0.04, 0.085, c.r)) * (bulk ? smooth(bulk, bulk + 0.12, c.s) : 1) : 0,
          k = (road = Math.max(smooth(0.76 - 0.14 * slim, 0.93 - 0.08 * slim, ac), thin)),
          lock = this.lockL === c.limb && this.lockT > 0.08,
          along = lock
            ? this.lockA
            : ac < (this.v > 0.5 ? 0.45 * Math.max(0.4, thin) : 0.1)
              ? dot(dir, T) >= 0
                ? 1
                : -1
              : cos >= 0
                ? 1
                : -1;
        if (k > 0.5) {
          this.lockT = this.lockL === c.limb && this.lockA === along ? this.lockT + dt : 0;
          this.lockL = c.limb;
          this.lockA = along;
          if (tree) this.meet(along);
        } // out or in: once chosen it stays, until the thumb says something new
        if (thin) most *= mix(1, 0.35 + 0.65 * smooth(0.1, 0.5, ac), thin); // on thin wood there are only two ways: along it, out or in
        if (k > 0) {
          if ((this.laneT -= dt) <= 0 || this.laneL !== c.limb || this.laneD !== along) {
            this.laneT = 0.05;
            this.laneL = c.limb;
            this.laneD = along;
            if (tree) this.way(along);
            else copy(this.lane, RAD);
          }
          copy(P, this.lane);
          flat(P, A);
          const off = bend(RAD, P, A),
            v = Math.max(0.6, this.v),
            lim = (6.5 * (c.r + 0.02)) / v,
            side = clamp(clamp((clamp(off, -1.6, 1.6) * (c.r + 0.012)) / (0.07 + 0.045 * v), -0.8, 0.8), -lim, lim),
            f = along * Math.sqrt(1 - side * side);
          W.x = mix(W.x, T.x * f + LAT.x * side, k);
          W.y = mix(W.y, T.y * f + LAT.y * side, k);
          W.z = mix(W.z, T.z * f + LAT.z * side, k);
          flat(W, N);
          set(P, T.x * along, T.y * along, T.z * along);
          toward(K, P, Math.acos(clamp(dot(K, P), -1, 1)) * 3.2 * k * dt); // the road bends, and what the stick means bends with it
        }
      }
      if (tree && c.limb !== 0 && !S.limbs[c.limb].bole && !root) this.level = null;
      if (tree && this.level !== null && this.take < 0 && !meets) {
        // round the trunk: over or under what grows out of it, whichever is nearer, and at his height again
        let hi = this.level,
          lo = hi;
        const kids = c.limb === 0 || S.limbs[c.limb].bole ? S.kids(c.limb) : NONE; // the oak's trunk, or a trunk of the forest (js/world/forest/wood.js)
        for (let t = 0; t < 4; t++)
          for (let i = 0; i < kids.length; i++) {
            const k = kids[i];
            if (k.s > c.s + 1.2) break;
            if (k.s < c.s - 1.2) continue;
            this.foot(k, KID);
            const m = k.id < 0 ? 0.17 : k.r * 1.7 + 0.09;
            if ((hi < KID.y - m || hi > KID.y + m) && (lo < KID.y - m || lo > KID.y + m)) continue;
            set(P, KID.x - c.x, 0, KID.z - c.z);
            const a = P.x * K.x + P.z * K.z;
            if (a < -0.06 - k.r || a > 0.35 + 0.16 * this.v + 1.5 * k.r) continue;
            if (Math.abs(hi - KID.y) <= m) hi = KID.y + m + 0.001;
            if (Math.abs(lo - KID.y) <= m) lo = KID.y - m - 0.001;
          }
        const y = lo < (this.home ? this.home.y : -1e9) + 0.35 || Math.abs(hi - c.y) <= Math.abs(lo - c.y) ? hi : lo;
        W.y += clamp((y - c.y) * 7, -1.3, 1.3);
        flat(W, N);
        K.y *= 1 - Math.min(1, 6 * dt);
        flat(K, N);
      }
      const turn = Math.abs(dot(W, LAT)),
        out = dot(W, T);
      if (turn > 0.02) most = Math.min(most, (RUN.round * (1 + 0.6 * road) * (c.r + 0.045)) / turn);
      if (tree && out > 0 && !root && this.take < 0) {
        const left = S.end(c.limb) - c.s - (S.limbs[c.limb].part === 'stub' ? 0.07 : 0.035);
        if (left < 1.4) if (left < 0.06 && out > 0.35) this.tip = true;
        most =
          left < 0.004 && out > 0.35 ? 0 : Math.min(most, Math.sqrt(26 * Math.max(0.0001, left)) / Math.max(0.25, out));
      } // he stops where it gets too thin
      if (!tree && W.y > 0) {
        const left = RUN.climb - c.s;
        if (left < 1.5) most = Math.min(most, Math.sqrt(18 * Math.max(0, left)) / Math.max(0.2, W.y));
      }
    } else if (this.home) {
      // on the ground: the farther out, the more his way bends round his tree
      this.take = -1;
      const x = c.x - this.home.x,
        z = c.z - this.home.z,
        d = Math.sqrt(x * x + z * z),
        k = smooth(this.roam[0], this.roam[1], d),
        o = d > 1 ? (W.x * x + W.z * z) / d : 0;
      if (k > 0 && o > 0) {
        W.x -= (x / d) * o * k * 1.02;
        W.z -= (z / d) * o * k * 1.02;
        if (flat(W, N) < 0.15) {
          set(W, -z / d, 0, x / d);
          flat(W, N);
        }
        toward(K, W, 2 * k * dt);
      }
    }
    for (let i = 0; i < S.holes.length; i++) {
      // round the hole, or he stops at its edge and looks in
      const h = S.holes[i];
      set(P, h.x - c.x, h.y - c.y, h.z - c.z);
      const d = Math.sqrt(dot(P, P));
      if (d > h.r + 0.08 || flat(P, N) < 1e-4) continue;
      const o = dot(W, P);
      const e = dot(dir, P);
      if (e > 0) {
        dir.x -= P.x * e;
        dir.y -= P.y * e;
        dir.z -= P.z * e;
        if (unit(dir) < 0.1) {
          copy(dir, LAT);
          this.v = 0;
        }
        flat(dir, N);
      }
      if (o > 0) {
        W.x -= P.x * o;
        W.y -= P.y * o;
        W.z -= P.z * o;
        if (unit(W) < 0.35) {
          const s =
            (dir.y * P.z - dir.z * P.y) * N.x + (dir.z * P.x - dir.x * P.z) * N.y + (dir.x * P.y - dir.y * P.x) * N.z <
            0
              ? -1
              : 1;
          set(W, (P.y * N.z - P.z * N.y) * s, (P.z * N.x - P.x * N.z) * s, (P.x * N.y - P.y * N.x) * s);
          most *= 0.5;
        }
        flat(W, N);
      }
    }
    if (this.tight > 0) most = Math.min(most, mix(6, 2, this.tight)); // a wall before his nose: he gathers himself
    return most * m * (1 - (W.y > 0 ? RUN.up * W.y : -RUN.down * W.y));
  }
  // he runs in on a limb: what comes where it leaves its parent? Up a trunk while the thumb says up; on another limb the way that is nearer to the one he has. Settled once, a good way before it
  meet(along) {
    const { S, c } = this,
      B = S.full,
      p = B.parent[c.limb],
      J = this.join;
    if (along > 0 || p < 0) {
      if (J && J.from === c.limb && !J.t) this.join = null;
      return;
    }
    if (J && J.from === c.limb) return;
    const s0 = B.s0[c.limb];
    if (c.s > 0.6 + 0.35 * this.v + B.bulk[c.limb]) return;
    const q = B.spot(p, s0),
      k = S.kids(p).find((e) => e.id === c.limb);
    if (!k) return;
    const wall = smooth(0.55, 0.8, Math.abs(q.ty)),
      go =
        -(k.tx * q.tx + k.ty * q.ty + k.tz * q.tz) +
        (0.55 * wall + 1.6 * smooth(p === 0 ? 0.7 : 0.86, p === 0 ? 0.82 : 0.94, Math.abs(q.ty))) *
          q.ty *
          Math.cos(this.last),
      way = go >= 0 ? 1 : -1,
      sharp = (k.tx * q.tx + k.ty * q.ty + k.tz * q.tz) * way;
    const j = this.mind();
    j.round = false;
    j.x = k.x;
    j.y = k.y;
    j.z = k.z;
    set(P, q.tx, q.ty, q.tz);
    flat(j, P);
    j.tx = q.tx;
    j.ty = q.ty;
    j.tz = q.tz;
    j.cx = q.x;
    j.cy = q.y;
    j.cz = q.z;
    j.from = c.limb;
    j.to = p;
    j.way = way;
    j.s = s0;
    j.r = q.r;
    j.h = 0.14 + 1.6 * k.r;
    j.near = q.r + 0.1 + 0.6 * k.r;
    j.sharp = smooth(0.45, 0.75, sharp);
    j.t = 0;
  }
  // over the joint he has in mind: W goes to a place a little way along the other limb. → is he that near
  pass(dt) {
    const { S, c, want: K } = this,
      J = this.join,
      on = c.limb === J.to;
    if ((!on && c.limb !== J.from) || (J.t > 0 && (J.t += dt) > (J.round ? 0.5 : 0.9))) {
      this.join = null;
      if (!on && J.round) {
        const s = dot(this.dir, A);
        this.along(s > 0 ? 1 : -1);
      }
      return false;
    }
    if (on && (c.s - J.s) * J.way > J.h * 0.75) {
      this.join = null;
      this.along(J.way);
      return false;
    }
    if (!on && J.sharp > 0 && this.across(J)) return true;
    if (!on && !J.t && c.s > J.near + 0.05 * this.v) return false;
    if (!J.t) J.t = dt;
    if (
      J.round &&
      (this.dir.x * J.tx + this.dir.y * J.ty + this.dir.z * J.tz) * J.way >
        (S.full.parent[c.limb] === J.to ? 0.8 : 0.35)
    ) {
      copy(W, this.dir);
      copy(K, W);
      return true;
    } // straight over it
    set(T, J.tx, J.ty, J.tz);
    set(LAT, J.ty * J.z - J.tz * J.y, J.tz * J.x - J.tx * J.z, J.tx * J.y - J.ty * J.x);
    const side =
        clamp(((c.x - J.cx) * LAT.x + (c.y - J.cy) * LAT.y + (c.z - J.cz) * LAT.z) / J.r, -1, 1) *
        (0.5 + 0.5 * J.sharp),
      f = Math.sqrt(1 - side * side * 0.8); // on the flank on which he comes
    set(
      P,
      J.cx + J.tx * J.way * J.h + (J.x * f + LAT.x * side) * J.r - c.x,
      J.cy + J.ty * J.way * J.h + (J.y * f + LAT.y * side) * J.r - c.y,
      J.cz + J.tz * J.way * J.h + (J.z * f + LAT.z * side) * J.r - c.z,
    );
    if (flat(P, N) > 0.03) {
      if (J.round && dot(P, this.dir) < -0.1) {
        this.join = null;
        const s = dot(this.dir, A);
        if (Math.abs(s) > 0.25) this.along(s > 0 ? 1 : -1);
        return false;
      }
      copy(W, P);
      copy(K, P);
    }
    return true;
  }
  // a sharp crotch: he does not run down into it and up again, he skips across where it is narrow, up onto the other limb
  across(J) {
    const { c } = this,
      x = c.x - J.cx,
      y = c.y - J.cy,
      z = c.z - J.cz,
      al = x * J.tx + y * J.ty + z * J.tz;
    set(P, x - al * J.tx, y - al * J.ty, z - al * J.tz);
    const d = unit(P),
      gap = d - J.r;
    if (gap > 0.16 + 0.03 * this.v || gap < -0.02) return false;
    return this.skip(
      J.to,
      Math.max(0.1, J.s + al + J.way * (0.08 + 0.04 * this.v + 0.5 * Math.max(0, gap))),
      J.way * 0.07,
      4,
      J.way,
    );
  }
  // which way round the limb: on top, and past what grows out of it a little farther on. → lane, square to the limb
  way(along) {
    const { S, c } = this,
      hor = Math.sqrt(Math.max(0, 1 - A.y * A.y)),
      w0 = 0.75 * smooth(0.3, 0.75, hor),
      look = 0.22 + 0.17 * this.v + 0.4 * c.r,
      kids = S.kids(c.limb);
    copy(TOP, Y);
    flat(TOP, A);
    const at = bend(TOP, RAD, A);
    let best = 1e9,
      pick = 0;
    // other limbs that pass close over this one
    // on the way in, near the limb it grew from: to the side that looks where he will go on; where that is a sharp crotch, on its flank
    const J = this.join,
      joint = J !== null && J.from === c.limb && along < 0;
    let to = 0;
    if (joint) {
      set(P, J.tx * J.way, J.ty * J.way, J.tz * J.way);
      to = flat(P, A) > 0.2 ? bend(RAD, P, A) : -9;
    }
    this.m = 0;
    const far = Math.min(0.45, look) / 2;
    if (c.r < 0.12) {
      this.mx = along;
      this.mr = 2 * far + 0.05;
      set(P, c.x + A.x * along * far, c.y + A.y * along * far, c.z + A.z * along * far);
      S.wood.near(P, far + 0.1, this.beside, 0.006);
    }
    for (let j = -8; j <= 8; j++) {
      const o = j * 0.33;
      let cost = w0 * Math.abs(wrap(at + o)) + (w0 > 0.2 ? 0.12 : 0.5) * Math.abs(o);
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i],
          ds = (k.s - c.s) * along,
          on = (k.tx * A.x + k.ty * A.y + k.tz * A.z) * along;
        if (ds < -0.05 - k.r * (1 + 2.5 * Math.max(0, on)) || ds > look + (on < 0 ? k.r * 2 : 0)) continue;
        set(P, k.x, k.y, k.z);
        if (flat(P, A) < 1e-4) continue;
        const to = bend(RAD, P, A),
          d = Math.abs(wrap(to - o)),
          need = Math.min(2.4, ((k.r * 1.3 + 0.07) / (c.r + 0.03)) * (1 + 0.4 * Math.max(0, on)));
        if (d < need) cost += 2.6 * (1 - d / need) * (1 - (0.6 * Math.max(0, ds)) / look);
        else if (to * o > 0 && Math.abs(to) < Math.abs(o)) cost += 1.0 * (1 - Math.max(0, ds) / look);
      } // in the way there, or to be passed on the way there
      for (let i = 0; i < this.m; i++) {
        const q = this.block[i],
          d = Math.abs(wrap(q.a - o));
        if (d < q.need) cost += q.k * (1 - d / q.need);
      }
      if (joint && to > -8) {
        const d = Math.abs(wrap(to - o));
        cost += 2.2 * smooth(0.8, 2.2, d) + 1.2 * J.sharp * (1 - smooth(0.3, 1.1, d));
      }
      if (cost < best) {
        best = cost;
        pick = o;
      }
    }
    if (w0 > 0.2) {
      const fine = wrap(-(at + pick));
      if (Math.abs(fine) < 0.17) pick += fine;
    }
    copy(this.lane, RAD);
    spin(this.lane, A, pick);
  }
  hem(l, o) {
    const c = this.c,
      p = this.S.full.parent;
    if (this.m > 7 || l === c.limb || p[l] === c.limb || p[c.limb] === l || !this.S.wood.kept[l]) return;
    set(KID, o.x - A.cx, o.y - A.cy, o.z - A.cz);
    const ds = dot(KID, A) * this.mx;
    if (ds < -0.06 || ds > this.mr) return;
    KID.x -= A.x * ds * this.mx;
    KID.y -= A.y * ds * this.mx;
    KID.z -= A.z * ds * this.mx;
    const h = unit(KID),
      gap = h - c.r;
    if (gap > 0.1 || h < 1e-4) return;
    const q = this.block[this.m++];
    q.a = bend(RAD, KID, A);
    q.need = Math.min(1.9, 0.35 + (0.045 + o.r) / h);
    q.k = 1.7 * clamp(1.25 - gap / 0.09, 0, 1);
  }
  // a fork near by: does the stick point along what leaves here, more than along this limb? Then he goes for it
  fork(cos, dt) {
    const { S, c, D, want: K } = this,
      kids = S.kids(c.limb);
    if (this.take < 0 && this.takeT < 0) this.takeT += dt;
    if (this.take < 0 && this.takeT >= 0 && (this.n & 3) === 0 && this.fresh > 0.3 && kids.length) {
      const go = dot(D, A);
      const left = S.end(c.limb) - c.s,
        last = left < 0.35 && go > 0.2;
      let best = last ? 0.2 : this.level !== null ? 0.93 : Math.abs(go) + 0.1;
      const ahead = 0.16 + 0.12 * this.v + c.r; // last: this limb ends here, and what leaves it goes on
      if (!last && (go * cos < -0.1 || dot(this.F, K) < 0.8)) return; // the lens still on its way round: what the picture says is not yet what the thumb means
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i];
        if (k.s > c.s + ahead) break;
        if (k.s < c.s - ahead || k.stub || S.end(k.id) < 0.7) continue;
        const f = D.x * k.tx + D.y * k.ty + D.z * k.tz;
        if (f <= best) continue;
        this.foot(k, KID);
        set(P, KID.x - c.x, KID.y - c.y, KID.z - c.z);
        const l = unit(P);
        if (l > ahead + 0.25 || dot(P, W) < 0.1) continue;
        set(P, KID.x + k.tx * 0.25 - c.x, KID.y + k.ty * 0.25 - c.y, KID.z + k.tz * 0.25 - c.z);
        if (flat(P, N) < 0.06 || dot(P, K) < 0.5) continue;
        best = f;
        this.take = k.id;
        this.takeT = 0;
      }
    }
    if (this.take < 0) return;
    if ((this.takeT += dt) > 0.9) {
      this.take = -1;
      this.takeT = -0.7;
      return;
    }
    let k = null;
    for (let i = 0; i < kids.length; i++) if (kids[i].id === this.take) k = kids[i];
    if (!k || Math.abs(k.s - c.s) > 0.75) {
      this.take = -1;
      return;
    }
    if (
      Math.abs(k.s - c.s) < 0.2 + 0.05 * this.v + k.r &&
      dot(this.dir, K) > 0.3 &&
      this.skip(k.id, A.r + 0.06 + 0.03 * this.v, 0.06, 4, 1)
    )
      return; // over the crotch in one skip
    this.foot(k, KID);
    set(P, KID.x + k.tx * 0.25 - c.x, KID.y + k.ty * 0.25 - c.y, KID.z + k.tz * 0.25 - c.z);
    if (flat(P, N) > 0.04 && dot(P, K) > 0.35) copy(W, P);
    else {
      this.take = -1;
      this.takeT = -0.4;
    } // not to its foot, which lies in the crotch, but to a place a little way out on it
  }
  // the place where limb k leaves the one he is on
  foot(k, o) {
    const l = Math.sqrt(k.x * k.x + k.y * k.y + k.z * k.z) || 1,
      d = k.s - this.c.s,
      q = (this.c.r * 1.1) / l;
    return set(
      o,
      A.cx + A.x * d + k.x * q + k.tx * k.r,
      A.cy + A.y * d + k.y * q + k.ty * k.r,
      A.cz + A.z * d + k.z * q + k.tz * k.r,
    );
  }

  // ================================================================ what the others read
  out(b) {
    const { sq, c, face, at, vel } = this,
      air = this.mode === 'air';
    b.pos.x = at.x;
    b.pos.y = at.y;
    b.pos.z = at.z;
    b.state = air ? 'air' : c.limb === GROUND ? 'ground' : 'bark';
    sq.speed = this.v;
    if (!air) {
      sq.girth = c.r;
      set(vel, this.dir.x * this.v, this.dir.y * this.v, this.dir.z * this.v);
    }
    b.vel.x = vel.x;
    b.vel.y = vel.y;
    b.vel.z = vel.z;
    if (face.x * face.x + face.z * face.z > 0.06) b.yaw = Math.atan2(face.x, face.z);
    b.airT = air ? this.airT : 0;
    b.grade = 0;
  }
  pick(b) {
    for (let i = 0; i < this.acorns.length; i++) {
      const q = this.acorns[i];
      if (q.got) continue;
      const x = q.x - b.pos.x - this.up.x * 0.04,
        y = q.y - b.pos.y - this.up.y * 0.04,
        z = q.z - b.pos.z - this.up.z * 0.04;
      if (x * x + y * y + z * z < q.near * q.near) {
        q.got = true;
        this.tell('acorn');
      }
    }
  }
}
export { TRUNK };
