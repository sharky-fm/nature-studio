// Where the feet are: planted feet stand still in the world, swinging feet follow the clip over the real ground, and a body
// that stands takes small steps until its feet are under it. The result is an ankle place and a foot turn per side; the pelvis
// and the legs then follow (js/anim/performer.js). No state of the rules is asked: only contact times, places and the ground.
//
// A planted foot ROLLS: its lowest point (heel first, ball later) keeps its place from tick to tick while the foot turns as
// the clip says, so it cannot slide. When the clip lifts it, the distance to the clip's own path melts away during the swing.
import { qmul, qrot, qaxis, qbetween, qmulInv, qpart, qlerp, qnorm, clamp, smooth, wrap } from './quat.js';
import { follow, track } from './blend.js';

const Q = new Float64Array(4),
  V = new Float64Array(3),
  IDENT = new Float64Array([0, 0, 0, 1]);
const UNLOCK = 0.34,
  MAXTURN = 0.75; // m, rad: a planted foot this far from where it should be lets go
const HEAVE = 2.6; // m/s per tick: the most a swinging foot speeds up (about 16 g)

const foot = (side) => ({
  side,
  A: new Float64Array(3),
  q: new Float64Array([0, 0, 0, 1]),
  v: new Float64Array(3), // the ankle and the turn of the foot, world; its speed
  planted: false,
  off: [
    { x: 0, v: 0 },
    { x: 0, v: 0 },
  ],
  yaw: 0,
  hold: 0,
  qOff: new Float64Array([0, 0, 0, 1]),
  tilt: new Float64Array([0, 0, 0, 1]),
  g: { x: 0, v: 0 },
  yRes: 0,
  step: null,
  late: false,
  free: true,
  since: 0,
  rA: new Float64Array(3),
  rq: new Float64Array(4),
  heel: new Float64Array(3),
  ball: new Float64Array(3),
  src: new Float64Array(3),
  src0: new Float64Array(3),
  qs: new Float64Array([0, 0, 0, 1]),
});

export class Feet {
  constructor(rig, ground) {
    this.rig = rig;
    this.ground = ground;
    this.f = [foot('l'), foot('r')];
  } // ground(x, z) → height of what the feet stand on there
  free(i, A, q, dt) {
    // this tick the foot is where the body carries it (in the air, on a rope): remembered, so that landing starts from there
    const f = this.f[i];
    for (let j = 0; j < 3; j++) {
      f.v[j] = dt > 0 && !f.fresh ? clamp((A[j] - f.A[j]) / dt, -12, 12) : 0;
      f.A[j] = A[j];
    }
    for (let j = 0; j < 4; j++) f.q[j] = q[j];
    f.planted = false;
    f.free = true;
    f.step = null;
    f.late = false;
    f.fresh = false;
  }
  lift(i) {
    const f = this.f[i];
    f.planted = false;
    f.late = true;
    f.off[0].x = f.A[0] - f.src0[0];
    f.off[1].x = f.A[2] - f.src0[2];
    f.off[0].v = f.off[1].v = 0;
    f.yRes = 0;
  } // off the ground now, whatever the clip says
  moved(i, x0, z0) {
    const f = this.f[i],
      dx = f.A[0] - x0,
      dz = f.A[2] - z0;
    f.off[0].x += dx;
    f.off[1].x += dz;
    if (f.step) {
      f.step.x += dx;
      f.step.z += dz;
    }
    if (f.planted) {
      f.planted = false;
      f.late = true;
    }
  } // was put elsewhere: it goes on from there
  clear(i, most = 0.12) {
    const f = this.f[i],
      g = this.ground;
    f.A[1] = Math.max(
      f.A[1],
      Math.min(
        f.A[1] + most,
        Math.max(
          g(f.A[0] + f.heel[0], f.A[2] + f.heel[2]) - f.heel[1],
          g(f.A[0] + f.ball[0], f.A[2] + f.ball[2]) - f.ball[1],
        ),
      ),
    );
  } // moved from outside: not into the hill
  snap() {
    for (const f of this.f) {
      f.free = true;
      f.fresh = true;
      f.planted = false;
      f.step = null;
    }
  }
  yawOf(q) {
    V[0] = this.rig.ball[0] - this.rig.heel[0];
    V[1] = this.rig.ball[1] - this.rig.heel[1];
    V[2] = this.rig.ball[2] - this.rig.heel[2];
    qrot(V, 0, q, 0, V, 0);
    return Math.atan2(V[0], V[2]);
  }

  // One foot, one tick. src: the ankle as the clip has it, at the body's place, over flat ground at height 0; qs its turn; h the height
  // of its lowest sole point over that ground; base: the height of the body's own feet; cut: another clip than a tick ago; on: the clip has it on the ground; base: the height of the ground under the body.
  move(
    i,
    {
      x,
      z,
      qs,
      h,
      on,
      base = 0,
      stand = false,
      vx = 0,
      vz = 0,
      dt,
      snap = false,
      cut = false,
      narrow = null,
      bx = null,
      bz = 0,
    },
  ) {
    const f = this.f[i],
      rig = this.rig,
      g = this.ground;
    if (narrow) [x, z] = narrow(x, z, i); // on a log or a line: over its middle
    if (snap) {
      f.off[0].x = f.off[0].v = f.off[1].x = f.off[1].v = 0;
      f.qOff.set(IDENT);
      f.yRes = 0;
      f.planted = false;
      f.free = false;
      f.yaw = 0;
      f.step = null;
      f.late = false;
      f.fresh = false;
    }
    // ---- the ground's tilt under the foot
    const gx = g(x + 0.09, z) - g(x - 0.09, z),
      gz = g(x, z + 0.09) - g(x, z - 0.09),
      edge = Math.abs(gx) > 0.2 || Math.abs(gz) > 0.2;
    qbetween(Q, 0, 0, 1, 0, edge ? 0 : -gx / 0.18, 1, edge ? 0 : -gz / 0.18);
    qlerp(f.tilt, 0, f.tilt, 0, Q, 0, snap ? 1 : 1 - Math.exp(-22 * dt));
    if (cut && !snap && !f.free && !f.planted && !f.step) f.free = true; // the clip changed under a swinging foot: go on from where it is
    // ---- the turn of the foot
    const prevA = [f.A[0], f.A[1], f.A[2]];
    qmul(f.qs, 0, f.tilt, 0, qs, 0);
    if (f.free && !snap) {
      qmulInv(f.qOff, 0, f.qs, 0, f.q, 0);
      f.yaw = 0;
    } else if (!snap) qpart(f.qOff, 0, f.qOff, 0, Math.exp(-13 * dt));
    const want = this.yawOf(f.qs);
    if (f.planted) {
      f.yaw = wrap(f.hold - want);
      if (Math.abs(f.yaw) > MAXTURN) {
        f.yaw = clamp(f.yaw, -MAXTURN, MAXTURN);
        f.hold = wrap(want + f.yaw);
      }
    } else f.yaw *= Math.exp(-11 * dt);
    qaxis(Q, 0, 0, 1, 0, f.yaw);
    qmul(f.q, 0, Q, 0, f.qs, 0);
    qmul(f.q, 0, f.q, 0, f.qOff, 0);
    qnorm(f.q, 0);
    qrot(f.heel, 0, f.q, 0, rig.heel, 0);
    qrot(f.ball, 0, f.q, 0, rig.ball, 0);
    const low = Math.min(f.heel[1], f.ball[1]);
    // ---- where it is, over the ground
    if (f.free && !snap) {
      f.off[0].x = f.A[0] - x + vx * dt;
      f.off[1].x = f.A[2] - z + vz * dt;
      f.off[0].v = clamp(f.v[0] - vx, -6, 6);
      f.off[1].v = clamp(f.v[2] - vz, -6, 6);
      f.planted = false;
    }
    let hh = h,
      down = on && !f.late && (f.planted || snap || f.free ? true : f.yRes + h < 0.045),
      X,
      Z;
    if (f.free && !snap && down)
      down =
        prevA[1] +
          low -
          Math.max(g(prevA[0] + f.heel[0], prevA[2] + f.heel[2]), g(prevA[0] + f.ball[0], prevA[2] + f.ball[2])) <
        0.05; // a foot that is still up comes down first
    if (!on) f.late = false;
    if (!stand && f.step) {
      f.step = null;
      f.off[0].x = f.A[0] - x;
      f.off[1].x = f.A[2] - z;
      f.off[0].v = f.v[0] - vx;
      f.off[1].v = f.v[2] - vz;
    } // off in the middle of a step: the swing goes on from there
    if (stand && !snap) [down, hh] = this.stand(f, x, z, want, this.f[1 - i], dt, h);
    const leave = () => {
      for (const [n, j, to] of [
        [0, 0, x],
        [1, 2, z],
      ]) {
        f.off[n].x = f.A[j] - f.src0[j];
        f.off[n].v = f.v[j] - clamp((to - f.src0[j]) / dt, -9, 9);
      }
    }; // from here on it follows the clip, going on as it went
    if (f.planted && !down && !f.step) leave();
    if (down && f.planted) {
      // rolls on its lowest point
      const rA = f.rA,
        rq = f.rq; // as it was put down, before a short leg lifted the heel
      f.onHeel =
        f.heel[1] - g(rA[0] + f.heel[0], rA[2] + f.heel[2]) <
        f.ball[1] - g(rA[0] + f.ball[0], rA[2] + f.ball[2]) - 0.002;
      const was = f.onHeel ? rig.heel : rig.ball,
        now = was === rig.heel ? f.heel : f.ball;
      qrot(V, 0, rq, 0, was, 0);
      X = rA[0] + V[0] - now[0];
      Z = rA[2] + V[2] - now[2];
      if (!stand && Math.hypot(X - x, Z - z) > UNLOCK) {
        down = false;
        f.late = true;
        leave();
      }
    } else if (f.step) {
      const s = smooth(f.step.t / f.step.T);
      X = f.step.x + (x - f.step.x) * s;
      Z = f.step.z + (z - f.step.z) * s;
    } else {
      const w = 17;
      X = x + follow(f.off[0], 0, w, snap ? 0 : dt);
      Z = z + follow(f.off[1], 0, w, snap ? 0 : dt);
    }
    if (!down && !snap && !f.free) {
      // a leg has weight: no more than so much faster, or fast, than a tick ago
      let ax = (X - prevA[0]) / dt - f.v[0],
        az = (Z - prevA[2]) / dt - f.v[2];
      const a = Math.hypot(ax, az),
        top = 6 + 2.2 * Math.hypot(vx, vz);
      if (a > HEAVE) {
        ax *= HEAVE / a;
        az *= HEAVE / a;
      }
      let nx = f.v[0] + ax,
        nz = f.v[2] + az;
      const n = Math.hypot(nx, nz);
      if (n > top) {
        nx *= top / n;
        nz *= top / n;
      }
      if (a > HEAVE || n > top) {
        X = prevA[0] + nx * dt;
        Z = prevA[2] + nz * dt;
        if (!f.step) {
          f.off[0].x = X - x;
          f.off[1].x = Z - z;
          f.off[0].v = nx - clamp((x - f.src0[0]) / dt, -9, 9);
          f.off[1].v = nz - clamp((z - f.src0[2]) / dt, -9, 9);
        }
      }
    }
    if (down && !f.planted) {
      f.hold = this.yawOf(f.q);
      if (!stand) {
        f.off[0].x = X - x;
        f.off[1].x = Z - z;
      }
    }
    // ---- its height: the ground at the sole, and in the air a little ahead too, so that it lifts over what comes
    const touch = (px, pz) =>
      Math.max(
        g(px + f.heel[0], pz + f.heel[2]) - f.heel[1],
        g(px + f.ball[0], pz + f.ball[2]) - f.ball[1],
        g(px + (f.heel[0] + f.ball[0]) / 2, pz + (f.heel[2] + f.ball[2]) / 2) - (f.heel[1] + f.ball[1]) / 2,
      ); // the ankle's height there when the sole touches: along a slope too, where heel and ball stand on different heights; its middle, across a limb or a thin log
    const tall = (px, pz) =>
      touch(px, pz) > base + 0.62 ||
      (!!this.thing && (this.thing(px + f.ball[0], pz + f.ball[2]) || this.thing(px + f.heel[0], pz + f.heel[2])));
    if (bx !== null && !snap && !(down && f.planted) && tall(X, Z)) {
      // a bank as steep as a wall: the foot stops before it, it does not walk up to the hips
      let a = 0,
        e = 1;
      for (let n = 0; n < 6; n++) {
        const k = (a + e) / 2;
        if (tall(X + (bx - X) * k, Z + (bz - Z) * k)) a = k;
        else e = k;
      }
      const len = Math.hypot(bx - X, bz - Z) * e,
        most = len > 0.12 && touch(X, Z) <= base + 0.62 ? 0.12 / len : 1,
        dx = (bx - X) * e * most,
        dz = (bz - Z) * e * most;
      X += dx;
      Z += dz;
      if (f.step) {
        f.step.x += dx;
        f.step.z += dz;
      } else {
        f.off[0].x += dx;
        f.off[1].x += dz;
      }
    }
    const fx = snap || f.free ? 0 : clamp((X - prevA[0]) / dt, -12, 12),
      fz = snap || f.free ? 0 : clamp((Z - prevA[2]) / dt, -12, 12),
      here = touch(X, Z),
      climb = edge ? 0 : clamp((gx * fx + gz * fz) / 0.18, -8, 8);
    let exact = here; // climb: how fast the slope itself rises under the moving foot
    if (!snap && !f.free) {
      const gone = prevA[1] + climb * dt - exact;
      if (down && f.planted && f.sole - exact > 0.1) {
        down = false;
        f.late = true;
        leave();
      } else if (down && !f.planted && gone > 0.09) down = false;
      exact = Math.min(exact, prevA[1] + Math.max(0, climb) * dt + 0.11);
    } // the edge is gone from under it; or a step came up in front of it, which takes a moment
    f.sole = here;
    let y;
    if (down) {
      f.g.x = exact + low;
      f.g.v = 0;
      y = exact;
    } else {
      const a = touch(X + fx * 0.07, Z + fz * 0.07) - climb * 0.07,
        c = touch(X + fx * 0.15, Z + fz * 0.15) - climb * 0.15,
        to = Math.max(here, Math.min(Math.max(a, here * 0.4 + c * 0.6), base + 0.62)) + low; // what stands up out of the slope ahead
      if (snap || f.free) {
        f.g.x = to;
        f.g.v = climb;
      } else track(f.g, to, 24, dt, climb);
      y = f.g.x + Math.min(hh, Math.max(0.05, base + 0.6 - f.g.x)) - low;
    } // no higher than the knee of the other leg allows
    if (snap) f.yRes = 0;
    else if (f.free) f.yRes = prevA[1] - y;
    else if (down !== f.planted) f.yRes = prevA[1] - y;
    else f.yRes *= Math.exp(-(down ? 30 : 12) * dt);
    y = Math.max(exact, y + f.yRes);
    if (down) f.yRes = y - exact;
    if (!snap && dt > 0) {
      f.v[0] = f.free ? f.v[0] : fx;
      f.v[1] = (y - prevA[1]) / dt;
      f.v[2] = f.free ? f.v[2] : fz;
    } else f.v.fill(0);
    f.A[0] = X;
    f.A[1] = y;
    f.A[2] = Z;
    f.rA.set(f.A);
    f.rq.set(f.q);
    f.src0[0] = x;
    f.src0[2] = z;
    f.since = down === f.planted ? f.since + dt : 0;
    f.planted = down;
    f.free = false;
    return f;
  }
  // Standing: a foot stays where it is until it is too far off or turned too far, then steps there, one foot at a time
  stand(f, x, z, want, other, dt, h) {
    if (f.step) {
      f.step.t += dt;
      const u = f.step.t / f.step.T;
      if (u >= 1) {
        f.step = null;
        for (const o of f.off) o.x = o.v = 0;
        return [true, h];
      }
      return [false, h + f.step.h * Math.sin(Math.PI * Math.min(1, u))];
    }
    if (!f.planted) {
      f.step = { t: 0, T: 0.24, x: f.A[0], z: f.A[2], h: 0.03 };
      return [false, h];
    } // was in the air when the body came to a stand
    const d = Math.hypot(f.A[0] - x, f.A[2] - z),
      a = Math.abs(wrap(f.hold - want)),
      o = other,
      od = o.step
        ? 9
        : Math.hypot(o.A[0] - o.src0[0], o.A[2] - o.src0[2]) + Math.abs(wrap(o.hold - this.yawOf(o.qs))) * 0.25;
    if (d > 0.42 || ((d > 0.1 || a > 0.42) && f.since > 0.1 && !o.step && o.planted && d + a * 0.25 >= od - 0.02)) {
      // (the first: something pushed him)
      f.step = {
        t: 0,
        T: d > 0.42 ? 0.16 : clamp(0.26 + d * 0.25, 0.26, 0.42),
        x: f.A[0],
        z: f.A[2],
        h: clamp(0.045 + d * 0.12, 0.045, 0.1),
      };
      return [false, h];
    }
    return [true, h];
  }
}
