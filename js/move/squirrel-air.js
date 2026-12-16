// The squirrel off the wood: Jump, the flight, the landing, and the swing round a thin branch that he has come onto too fast. Parts of js/move/squirrel.js (me = the Squirrel).
//   press(me, w, dt)   the Jump button;   fly(me, dt, w)   a step in the air;   round(me, dt)   a step of the swing
import { GROUND, TRUNK, V, dot, set, copy, unit, flat, spin, bend, clamp, smooth, mix } from './squirrel-skin.js';
import { copyPlace } from './squirrel-leap.js';
import { RUN } from './squirrel-tune.js';

const G = 9.81,
  Y = { x: 0, y: 1, z: 0 },
  A = { ...V(), k: 0.5, r: 0.5, cx: 0.5, cy: 0.5, cz: 0.5 },
  AT = V(),
  W = V(),
  F = V(),
  E = V(),
  N = V(),
  P = V(),
  LAT = V(),
  TOP = V(),
  wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---- Jump: a tap leaps at once; held, he crouches and looks where he would land, and leaps when it is let go, a little farther
export function press(me, w, dt) {
  const sq = me.sq;
  if (w.jump) {
    me.press = 0;
    me.only = w.jumpEnd === undefined;
  }
  if (me.press >= 0) me.press += dt;
  const go = me.press >= 0 && (w.jumpEnd || me.only),
    far = me.press > RUN.tap;
  if (me.mode !== 'skin') {
    sq.aim = null;
    sq.hold = 0;
    if (go) {
      me.press = -1;
      me.buf = 0.3;
    }
    return;
  }
  if (me.press >= 0 && far && !go) {
    sq.hold = Math.min(1, sq.hold + 4 * dt);
    if ((me.n & 3) === 0) sq.aim = find(me, w, true, me.aimed) ? me.aimed : null;
  }
  if (go) {
    me.press = -1;
    sq.aim = null;
    sq.hold = 0;
    leap(me, w, far);
  } else if (me.buf > 0 && me.landT < me.landFor - 0.05 && me.press < 0) {
    me.buf = 0;
    leap(me, w, false);
  }
}
const wallOf = (me) => me.c.limb !== GROUND && Math.abs(me.c.ny) < 0.5 && me.c.r > 0.07;
// where he would land from here: the way he goes, and the more out from the wood the steeper it is
function find(me, w, far, out) {
  const { c, ask } = me,
    n = set(ask.n, c.nx, c.ny, c.nz),
    way = ask.way,
    steep = 1 - smooth(0.35, 0.8, n.y);
  copy(way, me.push ? me.want : me.dir);
  ask.speed = me.v;
  ask.far = far;
  ask.eye = w.eye || null;
  const o = n.y < -0.3 ? 0.9 : me.push ? 0.12 + 0.36 * steep : 0.15 + 1.1 * steep;
  way.x += n.x * o;
  way.y += n.y * o;
  way.z += n.z * o;
  unit(way);
  ask.wall = wallOf(me);
  ask.open = far && me.push > 0 && me.tip;
  return me.leaps.choose(ask, out);
}
export function leap(me, w, far) {
  me.S.brush = false;
  const { c, next, sq } = me,
    hop = wallOf(me) && !me.push,
    got = !hop && find(me, w, far, next),
    n = set(me.ask.n, c.nx, c.ny, c.nz),
    v0 = me.v0;
  if (got) {
    set(v0, next.vx, next.vy, next.vz);
    me.T = next.T;
    me.runs = next.run;
    next.in = me.T;
    sq.next = next;
  } else {
    me.runs = 0;
    const k = copy(W, me.push ? me.want : me.dir),
      wall = n.y < 0.45 && n.y > -0.4;
    sq.next = null;
    if (c.limb !== GROUND && !me.ask.open && !(me.push && k.y < -0.4 && Math.cos(me.last) < 0.2 && wallOf(me))) {
      if (bark(me, far)) return;
      if (me.push && k.y > 0.45) {
        me.boost = 0.34;
        me.tell('leap');
        return;
      }
    } // nothing to leap to: a bound on the wood he is on; where there is no room even for that a spurt. Into the open he goes only where he is told to: off a trunk with the stick down, and from the tip of a limb with Jump held
    if (n.y > 0.45) {
      const s = Math.max(me.v, 1.7);
      set(v0, k.x * s, Math.max(0, k.y * s) + 1.75 + (far ? 0.5 : 0), k.z * s);
    } else if (wall) {
      const s = Math.max(me.v * 0.7, 1.2);
      set(v0, k.x * s + n.x * 2.4, k.y * s * 0.5 + 1.1, k.z * s + n.z * 2.4);
    } else set(v0, k.x * me.v + n.x * 0.5, -0.6, k.z * me.v + n.z * 0.5);
  }
  set(me.g, 0, -G, 0);
  me.hop = 0;
  copy(me.p0, c);
  copy(me.n0, me.up);
  copy(me.f0, me.face);
  copy(me.at, c);
  copy(me.vel, v0);
  me.mode = 'air';
  me.airT = 0;
  me.spread = 0;
  me.lost = !got;
  me.take = -1;
  sq.gait = 'leap';
  me.v = Math.sqrt(dot(v0, v0));
  me.tell('leap');
}

// off the trunk and onto it again: the way he runs, half a metre and more; standing still, a hop up
function bark(me, far) {
  const { S, c, c2: o } = me,
    d = me.push ? (0.5 + 0.06 * me.v) * (far ? 1.25 : 1) : far ? 0.42 : 0.28;
  for (let k = 1; k > 0.3; k *= 0.7) {
    copyPlace(o, c);
    copy(F, me.push ? me.want : me.dir);
    if (!me.push && F.y < 0.2) {
      copy(F, Y);
    }
    if (flat(F, me.ask.n) < 0.1) return false;
    const gone = S.walk(o, F, d * k);
    if (
      gone < 0.15 ||
      (o.limb !== c.limb && o.limb >= GROUND) ||
      S.wood.field(o.x + o.nx * 0.05, o.y + o.ny * 0.05, o.z + o.nz * 0.05) < 0.03
    )
      continue;
    const v = me.push ? Math.max(3, me.v) : 1.7,
      T = clamp(gone / v, 0.16, 0.26),
      high = me.push ? 0.085 : 0.05;
    set(E, c.nx + o.nx, c.ny + o.ny, c.nz + o.nz);
    unit(E);
    const x = (c.x + o.x) / 2 + E.x * high,
      y = (c.y + o.y) / 2 + E.y * high,
      z = (c.z + o.z) / 2 + E.z * high;
    if (S.wood.field(x, y, z) < 0.04) continue;
    E.x *= high;
    E.y *= high;
    E.z *= high;
    bound(me, o, T, E, 0, false);
    return true;
  }
  return false;
}
// A bound that stays by the wood, to the place `to` on it: in T seconds, its middle standing out from the straight line by `out`. way: how he goes on along the limb there (1 out, -1 in, 0: as he flew); quiet: a step
// across a crotch, nobody is told
export function bound(me, to, T, out, way, quiet) {
  const { c, next, sq, v0, g } = me,
    q = 4 / T;
  copyPlace(next, to);
  set(v0, (to.x - c.x) / T + out.x * q, (to.y - c.y) / T + out.y * q, (to.z - c.z) / T + out.z * q);
  set(g, ((-2 * q) / T) * out.x, ((-2 * q) / T) * out.y, ((-2 * q) / T) * out.z);
  me.T = next.in = next.T = T;
  sq.next = next;
  me.hop = way || 2;
  me.quiet = quiet;
  copy(me.p0, c);
  copy(me.n0, me.up);
  copy(me.f0, me.face);
  copy(me.at, c);
  copy(me.vel, v0);
  me.mode = 'air';
  me.airT = 0;
  me.spread = 0;
  me.lost = false;
  me.take = -1;
  me.join = null;
  sq.gait = 'leap';
  me.v = Math.sqrt(dot(v0, v0));
  if (!quiet) me.tell('leap');
}

// ---------------------------------------------------------------- in the air
export function fly(me, dt, w) {
  const { S, p0, v0, next, sq, at, vel } = me;
  me.airT += dt;
  const t = me.airT;
  if (sq.next) {
    const u = Math.min(t, me.T);
    next.in = Math.max(0, me.T - t);
    const g = me.g,
      h = 0.5 * u * u;
    set(at, p0.x + v0.x * u + g.x * h, p0.y + v0.y * u + g.y * h, p0.z + v0.z * u + g.z * h);
    set(vel, v0.x + g.x * u, v0.y + g.y * u, v0.z + g.z * u);
    me.v = Math.sqrt(dot(vel, vel));
    if (t >= me.T) {
      copyPlace(me.c, next);
      land(me, w);
    }
    return;
  }
  // nothing promised: he steers, spreads out flat, and takes whatever comes within reach
  const v = vel,
    k = (me.spread = smooth(0.22, 0.5, t));
  v.y -= G * dt * (v.y < 0 ? 1 - 0.4 * k : 1);
  if (v.y < -RUN.fall) v.y += (-RUN.fall - v.y) * Math.min(1, (2 + 10 * k) * dt);
  const want = me.push ? me.want : me.f0,
    h = Math.sqrt(want.x * want.x + want.z * want.z);
  if (h > 0.2) {
    const s = RUN.glide * (me.push ? 1 : 0.5) * Math.min(1, h * 1.6),
      a = Math.min(1, (me.push ? 3.2 : 1) * dt);
    v.x += ((want.x / h) * s - v.x) * a;
    v.z += ((want.z / h) * s - v.z) * a;
  }
  copy(E, at);
  at.x += v.x * dt;
  at.y += v.y * dt;
  at.z += v.z * dt;
  me.v = Math.sqrt(dot(v, v));
  const o = me.c2;
  set(F, at.x + v.x * dt, at.y + v.y * dt, at.z + v.z * dt);
  if (t > 0.07 && S.ray(E, F, o) && (o.limb >= GROUND || o.s < S.end(o.limb) - 0.02)) {
    copyPlace(me.c, o);
    land(me, w);
    return;
  }
  if (t > 0.16 && (me.n & 1) === 0) {
    me.best = 1e9;
    copy(p0, at);
    set(F, at.x + v.x * 0.11, at.y + v.y * 0.11, at.z + v.z * 0.11);
    S.wood.near(F, 0.34 + 0.3 * smooth(0.3, 0.9, t), me.hear, 0.008);
    if (me.best < 1e9) {
      const T = (me.T = clamp(
        Math.sqrt((next.x - at.x) ** 2 + (next.y - at.y) ** 2 + (next.z - at.z) ** 2) / Math.max(1.5, me.v),
        0.07,
        0.3,
      ));
      set(v0, (next.x - at.x) / T, (next.y - at.y) / T + 0.5 * G * T, (next.z - at.z) / T);
      me.airT = 0;
      set(me.g, 0, -G, 0);
      me.hop = 0;
      me.runs = 0;
      next.in = next.T = T;
      sq.next = next;
    }
  }
}
// a limb he can just reach in passing (Bark.near tells them)
export function grab(me, l, o) {
  const { S, next, p0, vel: v } = me;
  if (!S.wood.kept[l] || o.s > S.end(l) - 0.05) return;
  const x = o.x - p0.x,
    y = o.y - p0.y,
    z = o.z - p0.z,
    d = Math.sqrt(x * x + y * y + z * z),
    f = (x * v.x + y * v.y + z * v.z) / (d * me.v || 1);
  if (f < 0.45 || d < 0.05 || o.nx * x + o.ny * y + o.nz * z > 0.2 * d) return;
  const cost = d + 0.5 * (1 - f) + (o.r < 0.012 ? 0.1 : 0);
  if (cost < me.best) {
    me.best = cost;
    copyPlace(next, o);
  }
}

// ---- down: front feet first, and on along the skin with the speed that is left
function land(me, w) {
  const { S, c, dir, sq, want: K, vel: v } = me;
  S.settle(c.x, c.y, c.z, c, 8);
  const n = set(N, c.nx, c.ny, c.nz),
    sp = me.v,
    hard = -dot(v, n),
    wood = c.limb < GROUND || c.limb >= TRUNK,
    free = me.lost;
  me.mode = 'skin';
  sq.next = null;
  me.lost = false;
  me.take = -1;
  me.calm = 0;
  copy(me.at, c);
  copy(P, v);
  const along = flat(P, n);
  S.axis(c, A);
  copy(dir, along > 0.6 ? P : me.face);
  if (flat(dir, n) < 0.1) {
    copy(dir, Y);
    if (flat(dir, n) < 0.1) {
      copy(dir, me.f0);
      flat(dir, n);
    }
  }
  if (me.push) {
    // the stick goes on meaning the way he flew, unless the picture says clearly something else
    const q = me.seen(w, n);
    copy(K, q > 0.2 && ((n.y < 0.45 && wood && along < 2.5) || dot(me.F, dir) > -0.2) ? me.F : dir);
    me.held = true;
    me.anchor = me.last = Math.atan2(w.x, w.y);
    copy(W, K);
  } else {
    copy(W, dir);
    me.held = false;
  }
  if (me.hop && A.k) {
    const s = me.hop === 2 ? 0 : me.hop;
    if (s) {
      me.along(s);
      copy(dir, K);
    } else {
      copy(dir, me.f0);
      flat(dir, n);
      if (me.push) copy(K, dir);
    }
  } else if (me.runs && A.k && c.limb < GROUND && flat(copy(E, A), n) > 0.2) {
    copy(dir, E);
    if (me.runs < 0) {
      dir.x = -dir.x;
      dir.y = -dir.y;
      dir.z = -dir.z;
    }
    if (me.push) me.along(me.runs);
  } // as the leap was chosen: the way on which there is wood before him
  else if (A.k && c.r < 0.09 && wood && flat(copy(E, A), n) > 0.4) {
    // on a limb: along it, the way that is nearer to where he wants to go
    const s = dot(E, W) * 1.2 + dot(E, dir) * 0.6 < 0 ? -1 : 1;
    if (Math.abs(dot(E, W)) > 0.3 || c.r < 0.03) {
      set(dir, E.x * s, E.y * s, E.z * s);
      if (me.push && c.r < 0.05) copy(K, dir);
    } else copy(dir, W);
  } else if (me.push) copy(dir, W);
  const most = mix(RUN.most[0], RUN.most[1], smooth(RUN.thick[0], RUN.thick[1], c.limb === GROUND ? 1 : c.r)),
    keep = clamp(Math.max(along, 0.92 * sp, me.push ? 1.8 : 0), 0.6, most);
  me.v = me.push ? keep : Math.min(keep * 0.35, 1.2);
  me.landFor = me.landT = free && hard > 3.5 ? 0.3 : me.v > 1 ? Math.min(0.13, 0.03 + 0.14 / me.v) : 0.13;
  sq.gait = 'land';
  me.sagV += hard * 0.12;
  // thin wood, and he comes across it too fast, or so low that he hangs under it: round it and up again
  const quiet = me.hop && me.quiet;
  if (!me.hop && c.limb < GROUND && c.r < 0.02 && Math.abs(A.y) < 0.75) {
    const x = dot(v, A),
      cross = Math.sqrt(Math.max(0, sp * sp - x * x)),
      fast = cross > 3.4;
    if (fast || n.y < -0.1) swing(me, n, fast);
  }
  me.hop = 0;
  me.tell(quiet ? 'step' : 'land');
}
function swing(me, n, fast) {
  const { c, sq, vel: v } = me,
    h = me.hang;
  set(LAT, A.y * n.z - A.z * n.y, A.z * n.x - A.x * n.z, A.x * n.y - A.y * n.x);
  copy(TOP, Y);
  if (flat(TOP, A) < 0.5) return;
  const a0 = bend(TOP, n, A),
    home = wrap(-a0),
    way = fast ? (dot(v, LAT) >= 0 ? 1 : -1) : home < 0 ? -1 : 1;
  h.a = h.from = a0;
  h.dir = way;
  h.go = fast ? home + way * (way * home > 0.6 ? 0 : 6.28319) : home;
  h.x = A.x;
  h.y = A.y;
  h.z = A.z;
  h.cx = A.cx;
  h.cy = A.cy;
  h.cz = A.cz;
  h.T = 0.2 + Math.abs(h.go) * 0.075;
  h.t = 0;
  h.v = me.v;
  h.s = c.s;
  me.mode = 'swing';
  sq.swing = h;
  sq.gait = 'swing';
  me.tell('slip');
}
// round a thin branch: down on the far side, under it, and up onto it again
export function round(me, dt) {
  const { S, c, sq } = me,
    h = me.hang;
  h.t = Math.min(h.T, h.t + dt);
  const u = h.t / h.T,
    e = u < 0.4 ? u * 1.25 : 1 - 0.5 * ((1 - u) / 0.6) ** 1.5;
  h.a = h.from + h.go * e;
  copy(TOP, Y);
  flat(TOP, h);
  copy(P, TOP);
  spin(P, h, h.a);
  const r = c.r + 0.004,
    o = me.c2;
  if (
    S.settle(h.cx + P.x * r, h.cy + P.y * r, h.cz + P.z * r, o, 10) &&
    (o.x - c.x) ** 2 + (o.y - c.y) ** 2 + (o.z - c.z) ** 2 < 0.0004
  )
    copyPlace(c, o);
  me.v = 0.02;
  copy(me.at, c);
  if (u >= 1) {
    me.mode = 'skin';
    sq.swing = null;
    sq.gait = 'land';
    me.landT = me.landFor = 0.06;
    set(N, c.nx, c.ny, c.nz);
    flat(me.dir, N);
    flat(me.want, N);
    me.v = me.push ? Math.min(h.v, 2.4) : 0.3;
  }
}
