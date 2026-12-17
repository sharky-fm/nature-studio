// The wind tunnel, its rules: a glass tube with a net at the bottom and air that comes up through it, a room beside it with a door, a ramp up to that.
// Rules only: no DOM, no meshes; runs in node. What it looks and sounds like: js/world/tunnel-look.js, what switches it on at a place: js/move/tunnel-page.js.
//
//   const T = makeTunnel({ at: [x, z], yaw }, groundAt);     yaw: the way from the tube to its room
//   site.built = T.solids;  rules.tunnel = T;                 js/move/tricks.js then asks T.step(rules, dt, intent) first → true: it moved the body
//   body.state 'skydive' with body.trick.tunnel, so the figure, the camera and the moves 1 to 4 are those of the sky (js/move/tricks.js)
//   body.air = { level, u }: which step the wind stands at, and how fast it is now (m/s); it belongs to the body, so a tape plays it back
//
// How he flies. The air pushes with the square of how fast it comes against him, and by how much of him it meets: for every way to hold himself there is a
// speed of the air that carries him (VT). Less area, a higher one: flat and wide 43 m/s, on his belly 50, upright 66, head down 74. The tube grows wider toward
// the top, so the air is slower there: he comes to rest at a height, higher in a stronger wind. Nothing ever runs out: he may stay for as long as he likes.
import { G0, FOOTED, clamp, hsp } from './common.js';
import { askAero, skyStick, skyTrick, turnAero } from './tricks.js';
import { fence, lid, rectEdge } from './solids.js';

const { sin, cos, hypot, abs, max, min, exp } = Math,
  lerp = (a, b, t) => a + (b - a) * t,
  smooth = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  };
export const WIND = [0, 44, 47, 50, 54, 59]; // m/s, the steps of the control; the third carries him on his belly in the middle of the tube
export const USUAL = 3;
export const TUBE = {
  R: 2.4, // m: the glass
  H: 13, // m: from the net to where the air turns
  net: 0.34, // m: his middle no lower than this over the net
  top: 1.15, // m: nor nearer to the top
  reach: [1.02, 0.5], // m: how far his hands and feet reach from his middle, flat and upright: that far it stays away from the glass
  soft: 0.35, // m: from here on the air along the glass pushes him back
  door: { half: 0.68, high: 2.3 },
  room: { from: 1.95, to: 7.6, half: 2.75, high: 2.9, gap: 0.8 },
  ramp: { long: 6.2, half: 1.15 },
  up: 1.1, // m: the net over the ground
  MID: 0.92, // m: his middle over body.pos (js/anim/tricks.js skydivePose)
};
const VT = { flat: 43, belly: 50, up: 66, head: 74, far: 47 },
  STICK = [0, 0];

export class Tunnel {
  constructor({ at, yaw = 0 }, groundAt) {
    const { room, ramp, R, H, up } = TUBE;
    this.x = at[0];
    this.z = at[1];
    this.yaw = yaw;
    this.ox = sin(yaw); // outward, through the door
    this.oz = cos(yaw);
    let g = -Infinity;
    for (let a = -R - 0.5; a <= room.to; a += 0.5)
      for (let s = -room.half; s <= room.half; s += 0.5) g = max(g, groundAt(...this.world(s, a)));
    this.g = g;
    this.F = g + up; // the net and the floor of the room
    this.foot = groundAt(...this.world(0, room.to + ramp.long)); // where the ramp begins
    this.low = this.foot - 1.5;
    this.solids = this.build(groundAt);
  }
  // s to the side (his left when he looks out of the door), a outward → x, z
  world(s, a) {
    return [this.x + this.oz * s + this.ox * a, this.z - this.ox * s + this.oz * a];
  }
  side(p) {
    return (p.x - this.x) * this.oz - (p.z - this.z) * this.ox;
  }
  out(p) {
    return (p.x - this.x) * this.ox + (p.z - this.z) * this.oz;
  }
  // ---------------------------------------------------------------- what is solid: floors, the ramp, the glass
  build(groundAt) {
    const { R, H, door, room, ramp } = TUBE,
      { F, yaw } = this,
      list = [],
      flat = { stand: true, kind: 'deck' },
      glass = { own: 'glass' }, // one looks through it, and so does the camera (js/move/follow.js)
      box = (id, a0, a1, half, over, more) => {
        const [x, z] = this.world(0, (a0 + a1) / 2);
        list.push(
          lid(
            id,
            x,
            z,
            hypot(half, (a1 - a0) / 2),
            rectEdge(x, z, yaw, half * 2, a1 - a0),
            more.under || ((X, Z) => groundAt(X, Z) - 1),
            over,
            more.top,
            more.bot ?? this.low,
            more,
          ),
        );
      };
    box('tunnel-floor', -R - 0.45, room.to, room.half + 0.1, () => F, { ...flat, top: F });
    const end = room.to + ramp.long,
      rise = (X, Z) => {
        const u = clamp((end - ((X - this.x) * this.ox + (Z - this.z) * this.oz)) / ramp.long, 0, 1);
        return lerp(this.foot + 0.02, F, u);
      };
    box('tunnel-ramp', room.to, end, ramp.half, rise, { ...flat, top: F });
    const wall = (id, s0, a0, s1, a1, lo, hi) => {
      const [ax, az] = this.world(s0, a0),
        [bx, bz] = this.world(s1, a1);
      list.push(fence(id, 'wall', ax, az, bx, bz, 0.04, lo, hi, glass));
    };
    // the tube: sixteen panes, the door left open
    for (const [k, [a, b]] of this.panes().entries())
      wall('tunnel-pane' + k, R * sin(a), R * cos(a), R * sin(b), R * cos(b), F, F + H);
    wall('tunnel-lintel', -door.half, this.sill, door.half, this.sill, F + door.high, F + H);
    // the room
    const { half, from, to, high, gap } = room,
      chord = Math.sqrt(R * R - from * from);
    for (const s of [-1, 1]) {
      wall('tunnel-back' + s, s * chord, from, s * half, from, F, F + high);
      wall('tunnel-side' + s, s * half, from, s * half, to, F, F + high);
      wall('tunnel-front' + s, s * half, to, s * gap, to, F, F + high);
    }
    box('tunnel-roof', from, to, half, () => F + high + 0.1, {
      ...flat,
      ...glass,
      under: () => F + high,
      top: F + high + 0.1,
      bot: F + high,
    });
    const r = R + 0.5;
    list.push(
      lid(
        'tunnel-hood',
        this.x,
        this.z,
        r,
        (x, z, o) => {
          const dx = x - this.x,
            dz = z - this.z,
            d = hypot(dx, dz);
          o.d = d - r;
          o.nx = d > 1e-6 ? dx / d : 1;
          o.nz = d > 1e-6 ? dz / d : 0;
        },
        () => F + H,
        () => F + H + 1.9,
        F + H + 1.9,
        F + H,
        flat,
      ),
    );
    return list;
  }
  get sill() {
    return Math.sqrt(TUBE.R ** 2 - TUBE.door.half ** 2);
  }
  // the panes of the tube as angles from the door round to the door
  panes(n = 16) {
    const a = Math.asin(TUBE.door.half / TUBE.R),
      step = (2 * Math.PI - 2 * a) / n;
    return Array.from({ length: n }, (_, k) => [a + k * step, a + (k + 1) * step]);
  }

  // ================================================================ one step
  step(R, dt, w) {
    const b = R.body,
      A = (b.air ||= { level: USUAL, u: 0, wait: 0 }),
      far = hypot(b.pos.x - this.x, b.pos.z - this.z),
      T = b.state === 'skydive' && b.trick?.tunnel ? b.trick : null;
    this.air = A; // for the picture and the sound
    if (far > 14 && !T) {
      A.u *= exp(-0.8 * dt);
      return false;
    }
    if (w.wind && far < 9) {
      A.level = clamp(A.level + w.wind, 0, WIND.length - 1);
      R.emit('wind', { level: A.level, u: WIND[A.level] });
    }
    const to = WIND[A.level] * (T ? 1 : far < 9 ? 0.72 : 0.4); // it idles while nobody is in it
    A.u += (to - A.u) * (1 - exp(-(T ? 2.2 : 0.9) * dt));
    A.wait = max(0, A.wait - dt);
    if (T) {
      this.fly(R, dt, w, T, A);
      return true;
    }
    if (!A.level || A.wait > 0 || far > TUBE.R - 0.45 || abs(b.pos.y - this.F) > 1.2) return false;
    if (!FOOTED.has(b.state) && b.state !== 'air' && b.state !== 'blade' && b.state !== 'bdslide') return false;
    this.begin(R, A);
    return true;
  }
  // through the door: the air takes him
  begin(R, A) {
    const b = R.body,
      sp = hsp(b.vel),
      k = sp > 2 ? 2 / sp : 1;
    b.vel.set(b.vel.x * k, max(0, b.vel.y), b.vel.z * k);
    skyTrick(b, { tunnel: true, stand: 1, leave: false, label: 'Wind tunnel', chain: 0, fromBlade: !!b.skate });
    b.peakY = b.pos.y;
    b.settled = false;
    A.u = max(A.u, WIND[A.level] * 0.8);
    R.emit('trick', { kind: 'skydive', move: 'tunnel', label: 'You are flying', chain: 0, agl: 0 });
  }
  fly(R, dt, w, T, A) {
    const b = R.body,
      p = b.pos,
      v = b.vel,
      { F } = this,
      { H, R: RAD, MID } = TUBE;
    T.t += dt;
    if (w.jump) T.hold = true;
    if (w.jumpEnd) T.hold = false;
    if (w.skydive) T.leave = !T.leave; // G: down and out of the door; once more: no, stay
    const [dive, bank] = T.leave ? ((STICK[0] = STICK[1] = 0), STICK) : skyStick(b, w, STICK);
    askAero(R, T, w);
    turnAero(T, dt);
    const still = A.level === 0 && A.u < 34,
      upright = T.leave || w.crouch || still ? 1 : 0,
      flat = (w.pump || T.hold) && !upright ? -1 : dive; // Space, the Jump button: as wide as he can
    T.dive += (clamp(flat, -1, 1) - T.dive) * min(1, 5.5 * dt);
    T.bank += (clamp(bank * 0.82, -0.82, 0.82) - T.bank) * min(1, 6 * dt);
    T.stand += (upright - T.stand) * (1 - exp(-(upright ? 4.5 : T.t < 1.2 ? 2 : 3.5) * dt));
    b.bank = T.bank;
    b.yaw = Math.atan2(sin(b.yaw - T.bank * 2.25 * dt), cos(b.yaw - T.bank * 2.25 * dt));

    // ---- up and down: the air against how much of him it meets
    const mid = p.y + MID - F, // his middle over the net
      wide = T.aero?.axis === 'super' ? lerp(VT.belly, VT.far, T.grab) : VT.belly,
      vt = lerp(
        (T.dive >= 0 ? lerp(wide, VT.head, T.dive) : lerp(wide, VT.flat, -T.dive)) +
          (T.aero && T.aero.axis !== 'super' ? 2.5 : 0),
        VT.up,
        T.stand,
      ),
      u = A.u * (1.06 - (0.12 * mid) / H) * (1 - 0.34 * smooth((mid - (H - 3.2)) / 2.4)),
      rel = u - v.y;
    let ay = G0 * R.gf * clamp((rel * abs(rel)) / (vt * vt) - 1, -1.6, 2.2) - 0.5 * v.y;
    const tall =
        (1 - T.stand) *
        max(
          0.62 * abs(sin(max(0, T.dive) * 0.46)),
          0.7 * abs(sin(T.pitch)) + 0.18 * (1 - cos(T.pitch)),
          0.62 * abs(sin(T.roll - T.bank * 1.15)) + 0.12 * (1 - cos(T.roll)),
        ), // head down, or in the middle of a flip, he is taller than he is thick
      low = lerp(TUBE.net, MID, T.stand) + tall, // upright his feet come down on the net
      deep = low + 0.4 - mid,
      high = mid - (H - TUBE.top - tall - 0.8);
    if (deep > 0) ay += 34 * deep - 5 * v.y; // the net gives, and the air is thick just over it
    if (high > 0) ay -= 16 * high + 3.5 * max(0, v.y);

    // ---- to the sides: head down he goes forward, flat a little back, leaning over to that side; the middle of the stream holds him a little
    const s = sin(b.yaw),
      c = cos(b.yaw),
      on = 1 - T.stand,
      fwd = (T.dive >= 0 ? 2.6 : 1.9) * T.dive * on,
      right = 3.1 * T.bank * on;
    let ax = s * fwd - c * right,
      az = c * fwd + s * right;
    const push = T.leave ? 0 : w.mag > 0.1 ? 1.5 * T.stand : 0; // upright he walks on the air where the stick says
    ax += w.v.x * push - 0.45 * (p.x - this.x) - 1.5 * v.x;
    az += w.v.z * push - 0.45 * (p.z - this.z) - 1.5 * v.z;

    // ---- the door: low, at it, and pushed that way, or told to leave
    const a = this.out(p),
      q = this.side(p),
      lean = w.mag > 0.4 ? w.v.x * this.ox + w.v.z * this.oz : 0;
    if (!T.leave && T.t > 1 && mid < 1.7 && a > 0.7 && abs(q) < 0.8 && lean > 0.55) T.leave = true;
    let gate = false;
    if (T.leave) {
      const there = abs(q) < 0.36 && abs(p.y - this.F) < 0.3 && T.stand > 0.8,
        far = a > 1 && there ? RAD + 1.2 : 1.2, // first down to the sill, then through
        [tx, tz] = this.world(0, far);
      gate = there;
      ax = 7 * (tx - p.x) - 4.2 * v.x;
      az = 7 * (tz - p.z) - 4.2 * v.z;
      ay = clamp(9 * (this.F + 0.02 - p.y) - 5 * v.y, -7, 8);
    }
    v.x += ax * dt;
    v.y += ay * dt;
    v.z += az * dt;
    const top = gate ? 2 : 3.6,
      h = hsp(v);
    if (h > top) {
      v.x *= top / h;
      v.z *= top / h;
    }
    v.y = clamp(v.y, -9, 9);
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;

    // ---- never through the glass, the net or the top
    if (!gate) this.keep(p, v, T, dt);
    const lo = F + low - MID,
      hi = F + H - TUBE.top - MID - tall * 0.5;
    if (p.y < lo) {
      p.y = min(lo, p.y + 5 * dt);
      if (p.y < lo - 0.2) p.y += (lo - 0.2 - p.y) * min(1, 20 * dt);
      v.y = max(0, v.y);
    }
    if (p.y > hi) {
      p.y = max(hi, p.y - 5 * dt);
      v.y = min(0, v.y);
    }
    b.peakY = p.y;
    b.grade = 0;
    T.agl = max(0, p.y + MID - F);
    T.speed = A.u * 0.45 + v.length();
    if ((gate && this.out(p) > RAD + 0.25) || (still && T.stand > 0.93 && T.agl < MID + 0.06)) this.end(R, A, w, gate);
  }
  keep(p, v, T, dt) {
    const most = TUBE.R - lerp(TUBE.reach[0], TUBE.reach[1], T.stand),
      x = p.x - this.x,
      z = p.z - this.z,
      d = hypot(x, z) || 1e-9,
      nx = x / d,
      nz = z / d,
      near = d - (most - TUBE.soft),
      vn = v.x * nx + v.z * nz;
    if (near > 0) {
      const k = (26 * near + 5 * max(0, vn)) * dt;
      v.x -= nx * k;
      v.z -= nz * k;
    }
    if (d > most) {
      // lying down he needs more room than upright: he is not thrown inward for it
      const back = min(d - most, max(1.6 * dt, d - (TUBE.R - TUBE.reach[1])));
      p.x -= nx * back;
      p.z -= nz * back;
      if (vn > 0) {
        v.x -= nx * vn * 1.15;
        v.z -= nz * vn * 1.15;
      }
    }
  }
  // out of the door, or down on the net when the wind was turned off
  end(R, A, w, out) {
    const b = R.body;
    b.trick = null;
    b.pos.y = this.F;
    b.floorY = this.F;
    b.peakY = this.F;
    b.lean = b.bank = b.lift = 0;
    if (out) {
      b.vel.set(this.ox * 1.7, 0, this.oz * 1.7);
      A.wait = 1.2;
    } else b.vel.set(0, 0, 0);
    if (w.blade && R.blade) {
      b.state = 'blade';
      b.skate = R.blade.skates(out ? this.yaw : b.yaw, out ? 1.7 : 0);
      b.way = b.skate.way;
      b.yaw = b.skate.way;
    } else {
      if (b.skate) {
        delete b.skate;
        delete b.way;
      }
      b.state = 'ground';
      b.settled = true;
    }
    R.emit('land', { how: 'feet', drop: 0, vy: 0.5, speed: hsp(b.vel), surface: 'wood', airT: 1 });
  }
}
export const makeTunnel = (spec, groundAt) => new Tunnel(spec, groundAt);

// where they stand
export const TUNNELS = { 'ski-hill': { at: [0, -196.5], yaw: 0 } };
export const tunnelFor = (name, groundAt) => (TUNNELS[name] ? makeTunnel(TUNNELS[name], groundAt) : null);
