// A bulldozer and a backhoe that drive over the ground and move dirt in a DirtField (js/dig/dirt.js).
//
//   const dozer = new Dozer({ x, z, yaw }), hoe = new Backhoe({ x, z, yaw });
//   dozer.step(dt, I, W)      once a tick. W = { ground(x, z) → y (with the dirt), field: a DirtField or null,
//                             bounds: { x0, z0, x1, z1 } where it may drive, others: [the other machines] }
//   I (the hands, each -1..1): drive (forward +), steer (right +), lift (up +), curl (scoop +, dump -), tilt (dozer: blade),
//                             dig (backhoe: true = the seat turned round to the digging arm; then drive = reach out +, steer = swing)
//   m.x, m.y, m.z, m.yaw      where it stands (y: the ground under its middle);  m.basis {F, U, L}: forward, up, left (unit)
//   m.at(left, up, fwd)       a point on the machine → [x, y, z]
//   m.blade (dozer) / m.loader, m.arm (backhoe): their parts, for the picture;  m.load: m³ in the bucket
//   m.engine 0..1 how hard it works, m.scrape m³/s of dirt it cuts (for the sound)
//
// Metres, seconds, radians, Y up; yaw 0 faces +z (south), a turn to the right makes yaw smaller. Pure rules: no page, no meshes;
// imports nothing. It does not: tip over, slide down a slope, sink into the dirt, or let one machine push another.

const { sin, cos, atan, atan2, acos, abs, min, max, hypot, sqrt, PI } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const toward = (a, b, step) => (a < b ? min(b, a + step) : max(b, a - step));

export const DOZER = {
  length: 4.4, // m, the body
  gauge: 2.3, // m between the middles of the tracks
  track: 3.3, // m of track on the ground
  speed: 2.8, // m/s forward at full stick
  back: 2.0, // m/s in reverse
  accel: 2.6, // m/s² to get there (and to stop)
  turn: 1.0, // rad/s: it turns on the spot, one track forward and one back
  climb: 38, // degrees: steeper than this up or down, it will not go
  blade: { w: 3.6, h: 1.15, ahead: 2.75, lift: [-0.5, 1.1], rate: 0.75, tilt: 0.2, tiltRate: 0.35 },
};
export const BACKHOE = {
  length: 5.8,
  gauge: 1.9, // m between the wheels of an axle
  base: 2.2, // m between the axles
  speed: 4.5,
  back: 2.4,
  accel: 2.4,
  steer: 0.6, // rad: the front wheels turned all the way
  steerRate: 1.6, // rad/s
  climb: 32,
  loader: {
    w: 2.3,
    depth: 0.85,
    ahead: 3.0,
    lift: [-0.25, 2.7],
    rate: 0.95,
    curl: [-1.0, 0.55],
    curlRate: 1.4,
    cap: 0.9,
    dump: 1.4,
  },
  arm: {
    pivot: [0, 1.25, -2.55], // left, up, forward from the middle: the swing post at the back
    boom: 2.7,
    stick: 2.1,
    bucket: 0.8,
    swing: 1.35, // rad either side of straight back
    reach: [1.3, 4.7], // m out from the post (the wrist)
    high: [-3.4, 2.4], // m over the post (the wrist)
    rate: 1.6, // m/s the wrist goes at full stick
    swingRate: 0.9,
    curl: [-0.7, 2.3], // rad: open (dump) .. curled in (full)
    curlRate: 1.8,
    cap: 0.5, // m³ a full bucket
    dig: 0.8, // m³/s at most it takes when the teeth are in the dirt
    dump: 1.2,
    bite: 0.5, // m: the teeth cut this wide round the tip
  },
};

class Machine {
  constructor(spec, { x = 0, z = 0, yaw = 0 } = {}) {
    this.spec = spec;
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.y = 0;
    this.pitch = 0; // nose up +
    this.roll = 0; // left side up +
    this.speed = 0;
    this.load = 0;
    this.engine = 0;
    this.scrape = 0;
    this.basis = { F: [0, 0, 1], U: [0, 1, 0], L: [1, 0, 0] };
    this.placed = false;
  }
  // a point on the machine (left, up, forward from the middle of its footprint on the ground) → [x, y, z]
  at(l, u, f, out = [0, 0, 0]) {
    const { F, U, L } = this.basis;
    out[0] = this.x + L[0] * l + U[0] * u + F[0] * f;
    out[1] = this.y + L[1] * l + U[1] * u + F[1] * f;
    out[2] = this.z + L[2] * l + U[2] * u + F[2] * f;
    return out;
  }
  // the ground under the four ends of the tracks (or the wheels) if it stood at x, z, yaw → { y, pitch, roll }
  lie(W, x, z, yaw) {
    const s = sin(yaw),
      c = cos(yaw),
      hl = this.spec.track ? this.spec.track / 2 : this.spec.base / 2,
      hw = this.spec.gauge / 2,
      g = (f, l) => W.ground(x + s * f + c * l, z + c * f - s * l),
      fl = g(hl, hw),
      fr = g(hl, -hw),
      bl = g(-hl, hw),
      br = g(-hl, -hw),
      // a track rests on the higher of its end and its middle (on a narrow heap it rides over the top)
      ml = g(0, hw),
      mr = g(0, -hw),
      front = (fl + fr) / 2,
      backY = (bl + br) / 2,
      left = (fl + bl + 2 * ml) / 4,
      right = (fr + br + 2 * mr) / 4;
    return {
      y: max((front + backY) / 2, (ml + mr) / 2),
      pitch: atan((front - backY) / (2 * hl)),
      roll: atan((left - right) / (2 * hw)),
    };
  }
  place(W) {
    const p = this.lie(W, this.x, this.z, this.yaw);
    this.y = p.y;
    this.pitch = p.pitch;
    this.roll = p.roll;
    this.frame();
    this.placed = true;
  }
  // forward, up and left from yaw, pitch and roll
  frame() {
    const sy = sin(this.yaw),
      cy = cos(this.yaw),
      tp = Math.tan(this.pitch),
      tr = Math.tan(this.roll),
      F = norm([sy, tp, cy]),
      L0 = norm([cy, tr, -sy]),
      U = norm(cross(F, L0)),
      L = cross(U, F);
    this.basis = { F, U, L };
  }
  // drive: speed toward what the stick asks, the new place tried first: too steep, a wall, the edge or the other machine stops it
  drive(dt, W, want, turn) {
    const S = this.spec;
    this.speed = toward(this.speed, want, S.accel * dt);
    const yaw = this.yaw + turn * dt,
      x = this.x + sin(yaw) * this.speed * dt,
      z = this.z + cos(yaw) * this.speed * dt;
    let ok = true;
    const B = W.bounds,
      r = S.length / 2;
    if (B && (x < B.x0 + r || x > B.x1 - r || z < B.z0 + r || z > B.z1 - r)) {
      // over the edge of where it may go: only a move back inwards
      const inward =
        (x < B.x0 + r && x < this.x) ||
        (x > B.x1 - r && x > this.x) ||
        (z < B.z0 + r && z < this.z) ||
        (z > B.z1 - r && z > this.z);
      if (inward) ok = false;
    }
    for (const o of W.others || []) {
      if (o === this) continue;
      const d = hypot(x - o.x, z - o.z),
        room = (S.length + o.spec.length) * 0.42;
      if (d < room && d < hypot(this.x - o.x, this.z - o.z)) ok = false;
    }
    const p = this.lie(W, x, z, yaw);
    if (abs(p.pitch) > (S.climb * PI) / 180 || abs(p.roll) > (S.climb * PI) / 180) ok = false;
    if (!ok) {
      this.speed = 0;
      // still turn on the spot when a track machine is stuck (or nothing would get it out)
      if (this.spec.track && turn) {
        const q = this.lie(W, this.x, this.z, yaw);
        if (abs(q.pitch) <= (S.climb * PI) / 180) {
          this.yaw = yaw;
          this.settle(q, dt);
        }
      }
      return false;
    }
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.settle(p, dt);
    return true;
  }
  settle(p, dt) {
    const k = 1 - Math.exp(-14 * dt);
    this.y += (p.y - this.y) * k;
    this.pitch += (p.pitch - this.pitch) * k;
    this.roll += (p.roll - this.roll) * k;
    this.frame();
  }
  stand(W, dt) {
    this.settle(this.lie(W, this.x, this.z, this.yaw), dt); // the ground under it may change (dirt slides)
  }
  // where a driver gets out: beside the cab on the left, on the ground
  door(W) {
    const p = this.at(this.spec.gauge / 2 + 1.1, 0, 0.2);
    return [p[0], W.ground(p[0], p[2]), p[2]];
  }
}

export class Dozer extends Machine {
  constructor(o) {
    super(DOZER, o);
    this.kind = 'dozer';
    this.blade = { lift: 0.4, tilt: 0, at: [0, 0, 0], ahead: 0 };
  }
  step(dt, I, W) {
    if (!this.placed) this.place(W);
    const S = DOZER,
      Bd = this.blade,
      B = S.blade,
      v = clamp(+I.drive || 0, -1, 1),
      st = clamp(+I.steer || 0, -1, 1);
    Bd.lift = clamp(Bd.lift + clamp(+I.lift || 0, -1, 1) * B.rate * dt, B.lift[0], B.lift[1]);
    Bd.tilt = clamp(Bd.tilt + clamp(+I.tilt || 0, -1, 1) * B.tiltRate * dt, -B.tilt, B.tilt);
    // a full blade is heavy: slower
    const heavy = 1 / (1 + Bd.ahead * 0.12);
    this.drive(dt, W, v * (v > 0 ? S.speed * heavy : S.back), -st * S.turn);
    let cut = 0;
    const P = this.at(0, Bd.lift, B.ahead, Bd.at);
    if (W.field) {
      const F = this.basis.F,
        fx = F[0],
        fz = F[2],
        l = hypot(fx, fz) || 1,
        yaw = atan2(fx, fz);
      // what stands over the blade's lower edge in a strip as wide as the blade goes in front of it
      cut = W.field.cutBox(P[0], P[2], yaw, B.w / 2, 0.22, P[1], Infinity, B.h * 1.4, Math.tan(Bd.tilt));
      if (cut > 0) W.field.depositBox(P[0] + (fx / l) * 0.62, P[2] + (fz / l) * 0.62, yaw, B.w / 2 - 0.1, 0.36, cut);
      // how much rides in front of the blade (for the picture and how slow it goes): the dirt in the strip before it
      Bd.ahead = Bd.ahead * 0.9 + (cut > 0 ? 0.1 * min(6, cut / dt / 3) : 0);
    }
    this.scrape = this.scrape * 0.85 + (cut / dt) * 0.15;
    this.engine = clamp(
      abs(this.speed) / S.speed + abs(st) * 0.4 + abs(+I.lift || 0) * 0.3 + min(1, this.scrape) * 0.5,
      0,
      1,
    );
    if (!this.speed && !st) this.stand(W, dt);
  }
}

export class Backhoe extends Machine {
  constructor(o) {
    super(BACKHOE, o);
    this.kind = 'backhoe';
    this.steer = 0;
    this.dig = false;
    this.legs = 0; // 0 up .. 1 down (the feet that hold it while it digs)
    this.loader = { lift: 0.15, curl: 0.2, at: [0, 0, 0], load: 0 };
    this.arm = {
      swing: 0,
      reach: 2.2,
      high: 0.9,
      curl: 1.6,
      load: 0,
      a1: 0,
      a2: 0,
      a3: 0,
      post: [0, 0, 0],
      wrist: [0, 0, 0],
      tip: [0, 0, 0],
    };
    this.solve();
  }
  get load() {
    return (this.loader?.load || 0) + (this.arm?.load || 0);
  }
  set load(v) {
    /* worked out from the two buckets */
  }
  step(dt, I, W) {
    if (!this.placed) this.place(W);
    const S = BACKHOE,
      Ld = this.loader,
      LS = S.loader,
      A = this.arm,
      AS = S.arm,
      v = clamp(+I.drive || 0, -1, 1),
      st = clamp(+I.steer || 0, -1, 1),
      lift = clamp(+I.lift || 0, -1, 1),
      curl = clamp(+I.curl || 0, -1, 1);
    this.dig = !!I.dig;
    this.legs = toward(this.legs, this.dig ? 1 : 0, dt * 1.5);
    let cut = 0;
    if (!this.dig) {
      // ---- driving, with the loader in front
      this.steer = toward(this.steer, -st * S.steer, S.steerRate * dt);
      const want = this.legs > 0.02 ? 0 : v * (v > 0 ? S.speed : S.back);
      this.drive(dt, W, want, (this.speed * Math.tan(this.steer)) / S.base);
      Ld.lift = clamp(Ld.lift + lift * LS.rate * dt, LS.lift[0], LS.lift[1]);
      Ld.curl = clamp(Ld.curl + curl * LS.curlRate * dt, LS.curl[0], LS.curl[1]);
      const P = this.at(0, Ld.lift, LS.ahead, Ld.at);
      if (W.field) {
        const F = this.basis.F,
          yaw = atan2(F[0], F[2]),
          l = hypot(F[0], F[2]) || 1;
        if (Ld.curl > -0.25) {
          // the lip in the dirt: what is over it goes into the bucket, and once it is full, is pushed along in front
          const room = LS.cap - Ld.load,
            got = W.field.cutBox(P[0], P[2], yaw, LS.w / 2, LS.depth / 2, P[1], room, 1.0);
          Ld.load += got;
          cut += got;
          if (Ld.load >= LS.cap - 1e-6) {
            const more = W.field.cutBox(P[0], P[2], yaw, LS.w / 2, 0.2, P[1], Infinity, 1.2);
            if (more > 0)
              W.field.depositBox(P[0] + (F[0] / l) * 0.75, P[2] + (F[2] / l) * 0.75, yaw, LS.w / 2 - 0.1, 0.32, more);
            cut += more;
          }
        } else if (Ld.load > 0) {
          // tipped: the load runs out over the lip
          const out = min(Ld.load, LS.dump * dt * clamp((-Ld.curl - 0.25) * 2, 0, 1));
          if (out > 0) {
            Ld.load -= out;
            W.field.deposit(P[0] + (F[0] / l) * 0.6, P[2] + (F[2] / l) * 0.6, out, 0.9);
          }
        }
      }
    } else {
      // ---- digging: the seat turned round, the arm at the back; the machine stands
      this.speed = toward(this.speed, 0, S.accel * dt);
      if (this.speed) this.drive(dt, W, 0, 0);
      A.reach = clamp(A.reach + v * AS.rate * dt, AS.reach[0], AS.reach[1]);
      A.high = clamp(A.high + lift * AS.rate * dt, AS.high[0], AS.high[1]);
      A.swing = clamp(A.swing - st * AS.swingRate * dt, -AS.swing, AS.swing); // stick right: the arm goes to his right
      A.curl = clamp(A.curl + curl * AS.curlRate * dt, AS.curl[0], AS.curl[1]);
    }
    this.solve();
    if (W.field && this.dig) {
      const T = A.tip,
        top = W.ground(T[0], T[2]);
      if (curl >= 0 && T[1] < top && A.load < AS.cap) {
        // the teeth in the dirt: it fills, a little at a time, and curls in by itself as it fills (a child only has to push it down)
        const got = W.field.cutDisc(T[0], T[2], AS.bite, T[1], min(AS.cap - A.load, AS.dig * dt));
        A.load += got;
        cut += got;
        if (got > 0) A.curl = min(AS.curl[1], max(A.curl, 0.3) + (got / AS.cap) * 1.6);
      } else if (A.curl < 1 && A.load > 0) {
        // opened past level: the load runs out, the more open the faster
        const out = min(A.load, AS.dump * dt * clamp((1 - A.curl) * 1.5, 0, 1));
        A.load -= out;
        W.field.deposit(T[0], T[2], out, 0.75);
      }
      // the arm does not go into the ground deeper than the teeth bite at a time: it rests on the dirt
      if (T[1] < top - 0.5) {
        A.high += top - 0.5 - T[1];
        this.solve();
      }
    }
    this.scrape = this.scrape * 0.85 + (cut / dt) * 0.15;
    this.engine = clamp(
      abs(this.speed) / S.speed +
        (this.dig ? abs(v) + abs(st) + abs(lift) + abs(curl) : abs(lift) + abs(curl)) * 0.3 +
        min(1, this.scrape) * 0.6,
      0,
      1,
    );
    if (!this.speed) this.stand(W, dt);
  }
  // the arm's joints from where the wrist should be: two bones (boom and stick) and the bucket's curl
  solve() {
    const A = this.arm,
      S = BACKHOE.arm,
      L1 = S.boom,
      L2 = S.stick;
    let R = A.reach,
      Y = A.high;
    const d0 = hypot(R, Y),
      d = clamp(d0, abs(L1 - L2) + 0.1, L1 + L2 - 0.05);
    if (d !== d0) {
      R *= d / d0;
      Y *= d / d0;
      A.reach = R;
      A.high = Y;
    }
    A.a1 = atan2(Y, R) + acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1)); // the boom, elbow up
    A.a2 = atan2(Y - L1 * sin(A.a1), R - L1 * cos(A.a1)); // the stick
    A.a3 = A.a2 - A.curl; // the bucket, from the wrist to the teeth
    // in the world: the post at the back, the arm's plane turned by the swing from straight back
    const P = this.at(S.pivot[0], S.pivot[1], S.pivot[2], A.post),
      h = this.yaw + PI + A.swing,
      dx = sin(h),
      dz = cos(h),
      wr = R,
      wy = Y,
      tr = R + S.bucket * cos(A.a3),
      ty = Y + S.bucket * sin(A.a3);
    A.wrist[0] = P[0] + dx * wr;
    A.wrist[1] = P[1] + wy;
    A.wrist[2] = P[2] + dz * wr;
    A.tip[0] = P[0] + dx * tr;
    A.tip[1] = P[1] + ty;
    A.tip[2] = P[2] + dz * tr;
  }
}

function norm(v) {
  const l = sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
  v[0] /= l;
  v[1] /= l;
  v[2] /= l;
  return v;
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
