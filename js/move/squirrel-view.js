// The squirrel's camera: half a metre to nearly one behind and over him. What "behind" and "over" are comes from the wood he is on:
//   on a limb or the ground   behind him along the way he runs, over his back; round under a limb the lens goes with him and looks at him from below, the sky still up
//   on a trunk                out from the bark; a little below him when he climbs, above him when he comes down. Up on the picture is up the trunk, always
// It goes round with him, never stands in wood, finds a free line to him, opens out with speed and before a leap. Its up leans a little toward his and never turns over.
//
//   Lens            the thing itself: plain numbers, runs in node (tests/squirrel.test.mjs).   L.reset(me);  L.step(me, dt, hand)   hand { yaw, tilt, zoom } what the person did since the last tick
//                   → L.x { C the place, F what it looks at, up }, L.eye (intent.eye of js/move/squirrel.js), L.fov
//   SquirrelView    the same with the face of js/move/follow.js, for rig.chase (js/move/camera.js);   .draw(camera, alpha)   between the last two ticks
import { follow, track } from '../anim/blend.js';
import { TIME } from './squirrel-tune.js';
import {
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

const Y = { x: 0, y: 1, z: 0 },
  A = { ...V(), k: 0.5, r: 0.5, cx: 0.5, cy: 0.5, cz: 0.5 },
  N = V(),
  M = V(),
  P = V(),
  Q = V(),
  E = V(),
  O = V(),
  U0 = V(),
  s0 = (x = 0) => ({ x: x + 1e-9, v: 1e-9 });
export const VIEW = {
  near: 0.02,
  rest: 0.5,
  run: 0.035,
  leap: [0.6, 0.26, 0.98],
  tall: 1.32,
  fov: [56, 64],
  lean: 0.3,
  wait: 1.3,
  back: 1.2,
}; // m away; more per m/s; in a leap: at least, per metre of it, at most; on an upright screen; degrees, standing and fast; how far its up leans to his; s the helper waits after a turn by hand
const LIMB = 1.12,
  WALL = [0.62, 0.3, -0.62]; // rad from straight over him back to straight behind him: on a limb; on a trunk going up, still, coming down
const TRY = [
  [0, 0],
  [0.4, 0],
  [-0.4, 0],
  [0, -0.45],
  [0.65, -0.3],
  [-0.65, -0.3],
  [0, -0.9],
  [0.35, -0.9],
  [-0.35, -0.9],
  [0, 0.3],
]; // ways round what stands between: to the side, over him. Not far to the side: up on the picture has to stay the way he looks

export class Lens {
  constructor() {
    this.N = V();
    this.G = V();
    this.x = { C: V(), F: V(), up: V(0.5, 1, 0.5) };
    this.eye = {
      rx: 0.5,
      ry: 0.5,
      rz: 0.5,
      fx: 0.5,
      fy: 0.5,
      fz: 0.5,
      ux: 0.5,
      uy: 0.5,
      uz: 0.5,
      px: 0.5,
      py: 0.5,
      pz: 0.5,
      hand: false,
      over: 0.5,
    };
    this.o = null;
    this.portrait = false;
    this.over = 0;
    this.blind = 0;
    this.late = 1;
    this.fov = VIEW.fov[0];
    this.f = [s0(), s0(), s0()];
    this.c = [s0(), s0(), s0()];
    this.zoom = 1;
  }
  reset(me, way = null) {
    this.o = me.S.contact();
    copy(this.N, me.up);
    copy(this.G, way || me.face);
    if (flat(this.G, this.N) < 0.1) {
      copy(this.G, me.face);
      flat(this.G, this.N);
    }
    this.psi = s0(this.wants(me));
    this.dist = s0(VIEW.rest);
    this.side = s0();
    this.tilt = s0();
    this.rate = s0();
    this.vx = [s0(), s0(), s0()];
    this.lead = [s0(), s0(), s0()];
    this.rest = 9;
    this.n = 0;
    this.away = 0;
    this.pick = 0;
    this.hid = 0;
    this.free = 9;
    this.fovS = s0(VIEW.fov[0]);
    const m = this.middle(me, M);
    this.f[0].x = m.x;
    this.f[1].x = m.y;
    this.f[2].x = m.z;
    for (const q of this.f) q.v = 0;
    this.first = true;
    for (let i = 0; i < 12; i++) this.look(me);
    this.side.x = TRY[this.pick][0];
    this.tilt.x = TRY[this.pick][1];
    this.step(me, 1 / 60, null);
    this.first = false;
  }
  middle(me, o) {
    const u = me.up,
      h = 0.045 + me.sq.lift;
    return set(o, me.at.x + u.x * h, me.at.y + u.y * h - me.sq.sag * 0.5, me.at.z + u.z * h);
  }
  // is it a wall he is on: 0 a level limb, the ground; 1 a trunk
  wall(me) {
    if (me.mode === 'air') {
      const q = me.sq.next;
      if (!q || q.ny > 0.5) return 0;
      return q.limb >= GROUND ? (q.limb >= TRUNK ? 1 : 0) : smooth(0.7, 0.88, Math.abs(me.S.axis(q, A).y));
    }
    me.S.axis(me.c, A);
    return me.c.limb === GROUND ? 0 : smooth(0.7, 0.88, Math.abs(A.y)) * smooth(0.02, 0.05, me.c.r);
  }
  wants(me) {
    const w = (this.w = this.wall(me) * (1 - this.over)),
      v = me.mode === 'air' ? 0 : me.v,
      up = me.dir.y * smooth(0.2, 1.5, v);
    let back = LIMB - 0.12 * (1 - smooth(0, 2, me.v));
    if (this.over > 0) back = mix(back, clamp(Math.asin(clamp(-this.G.y, -1, 1)) + 0.24, back, 1.45), this.over); // head first down: behind him rather than over him, so that "away" stays up on the picture
    return mix(back, up > 0 ? mix(WALL[1], WALL[0], up) : mix(WALL[1], WALL[2], -up), w);
  }
  // the place for a side step a and a tilt t → o
  stand(o, psi, a, t, d) {
    const { N: n, G } = this,
      p = clamp(psi + t, -1.2, 1.45),
      c = Math.cos(p),
      s = Math.sin(p);
    copy(E, G);
    if (a) spin(E, n, a);
    const f = this.f;
    return set(o, f[0].x + (n.x * c - E.x * s) * d, f[1].x + (n.y * c - E.y * s) * d, f[2].x + (n.z * c - E.z * s) * d);
  }
  // how far from him toward p it is free
  line(me, p, d) {
    const S = me.S;
    set(Q, this.f[0].x, this.f[1].x, this.f[2].x);
    const D = S.wood.field(Q.x, Q.y, Q.z);
    if (D < 0.012) {
      copy(E, me.at);
      E.x += me.up.x * 0.05;
      E.y += me.up.y * 0.05;
      E.z += me.up.z * 0.05;
      copy(Q, E);
    } // a twig between them does not count: he is seen past it
    let gone = 0;
    for (let i = 0; i < 4; i++) {
      const h = S.ray(Q, p, this.o);
      if (!h) return d;
      gone += h.d;
      if (h.limb >= GROUND || h.r > 0.013) return gone;
      const l = d - gone;
      if (l < 0.04) return d;
      const k = (2.4 * h.r + 0.006) / l;
      if (k >= 1) return d;
      Q.x = h.x + (p.x - h.x) * k;
      Q.y = h.y + (p.y - h.y) * k;
      Q.z = h.z + (p.z - h.z) * k;
      gone += k * l;
    }
    return d;
  }
  look(me) {
    // every few ticks: from where is he seen best
    const d = this.want || VIEW.rest,
      k = this.n % TRY.length;
    let best = -1e9,
      pick = 0;
    for (let i = 0; i < TRY.length; i++) {
      if (!this.first && i !== this.pick && i !== 0 && i !== k && this.hid < 0.06) continue;
      const [a, t] = TRY[i];
      this.stand(P, this.psi.x, a, t, d);
      const g = P.y - me.S.land(P.x, P.z);
      let f = Math.min(1, this.line(me, P, d) / d);
      if (f > 0.99 && me.S.wood.project(P, this.o) && this.o.d < 0.05) f = 0.85;
      if (g < 0.05) f = Math.min(f, 0.6);
      const v = 3 * Math.min(f, 0.97) - 0.6 * Math.abs(a) - 0.45 * Math.abs(t) + (i === this.pick ? 0.25 : 0);
      if (v > best) {
        best = v;
        pick = i;
        this.free = f;
      }
    }
    this.pick = pick;
  }
  step(me, dt, hand) {
    const { N: n, G } = this,
      air = me.mode === 'air',
      v = air ? Math.min(6, me.v) : me.v;
    this.n++;
    // ---- what the person does by hand comes first; the helper waits, then comes back softly
    this.rest += dt;
    if (hand && (hand.yaw || hand.tilt)) {
      this.rest = 0;
      spin(G, n, hand.yaw);
      this.by = clamp((this.by || 0) + hand.tilt, -1.1, 1.1);
    }
    if (hand?.zoom) this.zoom = clamp(this.zoom * hand.zoom, 0.6, 2.4);
    const auto = smooth(VIEW.wait, VIEW.wait + VIEW.back, this.rest);
    this.by = (this.by || 0) * (auto > 0 && v > 0.5 ? Math.exp(-1.5 * auto * dt) : 1);
    // ---- over him: his own up, followed softly; in the air more the sky's; hanging on a twig that he swings round, as it was
    if (me.mode !== 'swing') {
      copy(M, me.up);
      if (air) {
        const q = me.sq.next;
        if (q) set(M, q.nx, q.ny, q.nz);
        M.x *= 0.6;
        M.z *= 0.6;
        M.y = M.y * 0.6 + 0.7;
        unit(M);
      }
      copy(U0, n);
      const a = Math.acos(clamp(dot(n, M), -1, 1)),
        late = (this.late = 1 + 1.2 * smooth(0.03, 0.14, this.hid) + 1.6 * smooth(0.02, 0.12, this.blind)),
        g = (air ? 3.5 : 5.5 + 4 * smooth(0.5, 1.2, a)) * late;
      toward(n, M, Math.min(a * g, 7 * late) * dt);
      carry(G, U0.x, U0.y, U0.z, n);
      flat(G, n);
    }
    // ---- behind him: the way he runs on a limb, up on a trunk. Beside the way it waits; when he runs toward the lens it goes round after a moment
    // He runs down a trunk head first and the thumb says "on" (he has come from a limb, the way bent down): the lens stays over his back as on a limb, and on the picture he still runs away from it
    const down =
      !air &&
      me.push &&
      Math.cos(me.last) > 0.3 &&
      me.dir.y < -0.35 &&
      dot(me.want, me.dir) > 0.3 &&
      me.c.limb !== GROUND;
    this.over += ((down ? 1 : 0) - this.over) * Math.min(1, (down ? 9 : me.push ? 5 : 1.2) * dt);
    if (this.over < 0.002) this.over = 0;
    const psi = this.wants(me),
      w = this.w;
    copy(P, air ? me.vel : me.dir);
    if (flat(P, n) < 0.2) copy(P, G);
    // On a limb "along" is the limb's own way, out or in: so up and down on the stick are along it and the sides are round it, however he stands on it just now
    let limb = 0;
    if (!air && me.c.limb < GROUND) {
      me.S.axis(me.c, A);
      copy(Q, A);
      if (flat(Q, n) > 0.45) {
        limb = 1 - smooth(0.2, 0.34, me.c.r);
        if (limb > 0) {
          const go = dot(P, Q),
            s = (v > 0.5 && Math.abs(go) > 0.5 ? go : dot(G, Q)) < 0 ? -1 : 1;
          P.x = mix(P.x, Q.x * s, limb);
          P.y = mix(P.y, Q.y * s, limb);
          P.z = mix(P.z, Q.z * s, limb);
          if (flat(P, n) < 0.1) copy(P, G);
        }
      }
    }
    let off = bend(G, P, n);
    const turned = Math.abs(off);
    this.away = turned > 2 && v > 0.8 ? this.away + dt : Math.max(0, this.away - 3 * dt);
    let rate =
      v > 0.4
        ? off *
          (turned > 2
            ? 4 * smooth(0.05, 0.22, this.away)
            : me.c.limb === GROUND || turned < 0.9 || limb > 0.5
              ? 3.2
              : 1.8) *
          smooth(0.2, 1.2, v)
        : me.calm > 0.3
          ? off * (limb > 0 ? 1.6 * limb : turned < 1.2 ? 0.35 : 0)
          : 0;
    if (w > 0) {
      copy(Q, Y);
      if (flat(Q, n) > 0.25) {
        const u = bend(G, Q, n);
        rate = mix(rate, u * 4.5, w);
      }
    }
    rate *= 1 + 1.6 * this.over;
    const top = 4.4 + 2 * this.over;
    follow(this.rate, clamp(rate, -top, top) * auto, 12, dt);
    spin(G, n, this.rate.x * dt);
    flat(G, n);
    follow(this.psi, psi + this.by, 4.2, dt);
    // ---- it goes with his middle, and looks a little ahead of him; in a leap toward where he lands
    this.middle(me, M);
    const q = me.sq.next || me.sq.aim,
      k = air ? 0.02 : 0.034,
      e0 = this.lead;
    let lx = me.vel.x * k,
      ly = me.vel.y * k,
      lz = me.vel.z * k,
      leap = 0;
    if (q) {
      const x = q.x - me.at.x,
        y = q.y - me.at.y,
        z = q.z - me.at.z,
        l = Math.sqrt(x * x + y * y + z * z) || 1,
        s = (Math.min(0.3 * l, 0.34) / l) * (me.sq.next ? 1 : 0.6 * me.sq.hold);
      leap = l;
      lx += x * s;
      ly += y * s;
      lz += z * s;
    }
    follow(e0[0], lx, 6, dt);
    follow(e0[1], ly, 6, dt);
    follow(e0[2], lz, 6, dt);
    const f = this.f,
      vx = this.vx,
      ww = 13;
    follow(vx[0], me.vel.x, 45, dt);
    follow(vx[1], me.vel.y, 45, dt);
    follow(vx[2], me.vel.z, 45, dt);
    if (Math.abs(M.x - f[0].x) + Math.abs(M.y - f[1].x) + Math.abs(M.z - f[2].x) > 3) {
      f[0].x = M.x;
      f[1].x = M.y;
      f[2].x = M.z;
      this.cut = true;
    }
    track(f[0], M.x, ww, dt, vx[0].x);
    track(f[1], M.y, ww, dt, vx[1].x);
    track(f[2], M.z, ww, dt, vx[2].x);
    // ---- how far, and the free line
    const tall = this.portrait ? VIEW.tall : 1,
      want = (this.want =
        (leap ? Math.min(VIEW.leap[2], VIEW.leap[0] + VIEW.leap[1] * leap) : air ? 0.85 : VIEW.rest + VIEW.run * v) *
        tall *
        this.zoom);
    if ((this.n & 3) === 0) this.look(me);
    const [a, t] = TRY[this.pick];
    follow(this.side, a, a || Math.abs(this.side.x) < 0.02 ? 7 : 2.6, dt);
    follow(this.tilt, t, t ? 7 : 2.6, dt);
    this.stand(P, this.psi.x, this.side.x, this.tilt.x, want);
    const open = this.line(me, P, want);
    this.hid = open < want - 0.06 ? Math.min(1, this.hid + dt) : Math.max(0, this.hid - 2 * dt);
    const to = open < want ? Math.max(0.16, open - 0.05) : want,
      d = this.dist;
    if (this.first) {
      d.x = to;
      d.v = 0;
    } else follow(d, to, to < d.x ? 24 : 3, dt);
    if (d.x < 0.15) {
      d.x = 0.15;
      if (d.v < 0) d.v = 0;
    }
    const C = this.stand(O, this.psi.x, this.side.x, this.tilt.x, Math.max(0.15, d.x)),
      c = this.c,
      hold = this.first || this.cut;
    me.S.clear(C, 0.075);
    const low = Math.max(me.S.land(C.x, C.z), me.S.water ? me.S.water(C.x, C.z) : -1e9) + 0.07;
    if (C.y < low) C.y = low;
    if (hold) {
      c[0].x = C.x;
      c[1].x = C.y;
      c[2].x = C.z;
      c[0].v = c[1].v = c[2].v = 0;
      this.cut = false;
    } else {
      const k = 20 + 3.5 * (this.late - 1);
      track(c[0], C.x, k, dt, vx[0].x);
      track(c[1], C.y, k, dt, vx[1].x);
      track(c[2], C.z, k, dt, vx[2].x);
    }
    set(C, c[0].x, c[1].x, c[2].x);
    this.middle(me, M);
    {
      const x = C.x - M.x,
        y = C.y - M.y,
        z = C.z - M.z,
        l = Math.sqrt(x * x + y * y + z * z) || 1,
        least = Math.min(0.36 * tall, open * 0.95);
      if (l < least) {
        const k = ((least - l) / l) * 0.16;
        C.x += x * k;
        C.y += y * k;
        C.z += z * k;
      }
    }
    me.S.clear(C, 0.025);
    if (me.S.clear(C, 0.022) < 0.022) me.S.clear(C, 0.022);
    for (let i = 0; i < 3; i++) {
      const B = me.S.full,
        D = B.field(C.x, C.y, C.z);
      if (!(B.limb >= 0 && D < 0.018)) break;
      if (B.limb >= 0 && D < 0.018) {
        const l = Math.sqrt(B.gx * B.gx + B.gy * B.gy + B.gz * B.gz) || 1,
          k = (0.021 - D) / l;
        C.x += B.gx * k;
        C.y += B.gy * k;
        C.z += B.gz * k;
      }
    }
    c[0].x = C.x;
    c[1].x = C.y;
    c[2].x = C.z;
    this.middle(me, M);
    const h = me.S.ray(M, C, this.o),
      hides = h && h.r > 0.013;
    this.blind = hides ? Math.min(0.3, this.blind + dt) : Math.max(0, this.blind - 2 * dt); // is there truly wood between them now? Then everything goes quicker, until it is past
    // ---- the picture: never upside down
    const x = this.x,
      e = this.eye;
    copy(x.C, C);
    set(x.F, f[0].x + e0[0].x, f[1].x + e0[1].x, f[2].x + e0[2].x);
    set(E, x.F.x - C.x, x.F.y - C.y, x.F.z - C.z);
    const reach = unit(E);
    this.middle(me, P);
    P.x -= C.x;
    P.y -= C.y;
    P.z -= C.z;
    unit(P);
    const beside = Math.acos(clamp(dot(E, P), -1, 1));
    if (beside > 0.2) {
      toward(E, P, (beside - 0.2) * 0.85);
      set(x.F, C.x + E.x * reach, C.y + E.y * reach, C.z + E.z * reach);
    } // however he turns, he stays on the picture
    if (Math.abs(E.y) > 0.985) {
      const h = Math.sqrt(E.x * E.x + E.z * E.z) || 1,
        k = 0.1726 / h;
      if (h > 1e-3) {
        E.x *= k;
        E.z *= k;
      } else {
        E.x = G.x * 0.1726;
        E.z = G.z * 0.1726;
      }
      E.y = E.y > 0 ? 0.985 : -0.985;
      unit(E);
      set(x.F, C.x + E.x * reach, C.y + E.y * reach, C.z + E.z * reach);
    } // never quite straight up or down: there the picture has no up
    const l = VIEW.lean * smooth(-0.35, 0.3, n.y);
    set(Q, n.x * l, Math.max(0.25, 1 - l + n.y * l), n.z * l);
    const steep = smooth(0.82, 0.97, Math.abs(E.y));
    Q.x += G.x * steep;
    Q.y += G.y * steep;
    Q.z += G.z * steep;
    if (flat(Q, E) < 0.05) copy(Q, x.up);
    if (flat(Q, E) < 0.05) copy(Q, G);
    flat(Q, E);
    if (hold) copy(x.up, Q);
    else toward(x.up, Q, Math.acos(clamp(dot(x.up, Q), -1, 1)) * 9 * dt);
    copy(Q, x.up);
    flat(Q, E);
    if (Q.y < 0.02) {
      copy(Q, Y);
      if (flat(Q, E) < 0.02) {
        copy(Q, x.up);
        flat(Q, E);
      }
      copy(x.up, Q);
    }
    e.ux = Q.x;
    e.uy = Q.y;
    e.uz = Q.z;
    e.fx = E.x;
    e.fy = E.y;
    e.fz = E.z;
    e.rx = E.y * Q.z - E.z * Q.y;
    e.ry = E.z * Q.x - E.x * Q.z;
    e.rz = E.x * Q.y - E.y * Q.x;
    e.px = C.x;
    e.py = C.y;
    e.pz = C.z;
    e.hand = this.rest < 0.25;
    e.over = this.over;
    follow(this.fovS, mix(VIEW.fov[0], VIEW.fov[1], smooth(2.5, 6, me.v)) + (this.portrait ? 6 : 0), 3, dt);
    this.fov = this.fovS.x;
  }
}

export class SquirrelView {
  constructor(rig, me) {
    this.rig = rig;
    this.m = rig.m;
    this.me = me;
    this.on = false;
    this.L = new Lens();
    this.hand = { yaw: 0, tilt: 0, zoom: 1 };
    this.a = { C: V(), F: V(), up: V() };
    this.b = { C: V(), F: V(), up: V() };
    this.fov = { x: VIEW.fov[0] };
    this.az = 0;
  }
  reset() {
    this.L.portrait = (this.m.api.camera.aspect || 1.6) < 0.9;
    this.L.reset(this.me);
    this.keep();
    this.keep();
    this.on = true;
    this.write();
  }
  keep() {
    for (const k of ['C', 'F', 'up']) {
      copy(this.a[k], this.b[k]);
      copy(this.b[k], this.L.x[k]);
    }
  }
  turn(yaw, up) {
    this.hand.yaw += yaw;
    this.hand.tilt -= up;
    this.rig.lastOrbit = this.m.time;
  }
  step(dt) {
    if (!this.on) this.reset();
    const g = this.m.pad.gamepad,
      h = this.hand;
    if (g?.on && (g.lx || g.ly)) {
      const c = (v) => v * (0.35 + 0.65 * Math.abs(v));
      this.turn(-c(g.lx) * 3 * dt, c(g.ly) * 2 * dt);
    }
    this.L.portrait = (this.m.api.camera.aspect || 1.6) < 0.9;
    this.L.step(this.me, dt * TIME, h); // his clock, as his legs have it
    h.yaw = h.tilt = 0;
    h.zoom = 1;
    this.keep();
    this.write();
  }
  fovBase() {
    return this.L.fov;
  } // as js/move/follow.js has it
  heading() {
    const e = this.L.eye;
    return Math.atan2(-e.fx, -e.fz);
  }
  write() {
    const { camera, controls } = this.m.api,
      x = this.L.x;
    controls.target.set(x.F.x, x.F.y, x.F.z);
    camera.position.set(x.C.x, x.C.y, x.C.z);
    this.az = this.heading();
    this.rig.camAnchor.copy(controls.target);
  }
  // the picture between the last two ticks
  draw(camera, alpha) {
    const { a, b } = this,
      m = (p, q) => p + (q - p) * alpha;
    camera.position.set(m(a.C.x, b.C.x), m(a.C.y, b.C.y), m(a.C.z, b.C.z));
    camera.up.set(m(a.up.x, b.up.x), m(a.up.y, b.up.y), m(a.up.z, b.up.z)).normalize();
    camera.lookAt(m(a.F.x, b.F.x), m(a.F.y, b.F.y), m(a.F.z, b.F.z));
    if (Math.abs(camera.fov - this.L.fov) > 0.02 || camera.near !== VIEW.near) {
      camera.fov = this.L.fov;
      camera.near = VIEW.near;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }
}
