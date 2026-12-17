// Swing Lab — physics core (2026-10-22). Pure JS, no rendering, runs in the
// [Nature Studio copy: identical to Swing Lab's sim.js except ONE line in step():
//  gravity reads cfg.g when given (Move mode's gravity dial, 2026-11-17); no cfg.g = Swing Lab exactly.]
// browser and in node (for headless tests).
//
// Model: everything lives in the vertical SWING PLANE (x = horizontal along the
// swing direction, y = absolute height in metres; the main trunk base is y = 0).
// XPBD position-based dynamics:
//   * rope  = chain of light particles, tension-only (it can go slack), elastic
//             (EA ≈ 40 kN, a 12 mm polyester-ish rope) + long-range tethers that
//             cap stretch at 8 % so it never runs away;
//   * rider = 5 particles (hands, shoulders, pelvis, knees, feet) with rigid
//             bones, a variable-length arm (pull-up) and signed-angle "muscle"
//             constraints at shoulder / hip / knee. Muscle targets are rate
//             limited, which is what bounds pumping power.
// Pumping works the way it does on a real swing: pulling up + piking the legs
// at the right phase raises the centre of mass against the rope's centripetal
// load (parametric pumping), so timing matters — which is what the ghost learns.

export const G = 9.81;
export const BODY = {
  names: ['hands', 'shoulders', 'pelvis', 'knees', 'feet'],
  frac: [0.06, 0.4, 0.28, 0.14, 0.12],
  rad: [0.06, 0.16, 0.13, 0.08, 0.07],
};
export const BONES = { torso: 0.52, thigh: 0.44, shin: 0.46 };
export const POSE = {
  rest: { arm: 0.62, hip: -0.15, knee: -0.1, sh: 0.0 },
  pump: { arm: 0.36, hip: 1.35, knee: -0.55, sh: 0.0 },
  land: { arm: 0.55, hip: 1.45, knee: -2.1, sh: 0.0 },
};
// Hands → centre of mass when hanging straight with arms extended.
export const HANG_COM = (() => {
  const off = [0, 0.62, 0.62 + 0.52, 0.62 + 0.52 + 0.44, 0.62 + 0.52 + 0.44 + 0.46];
  return off.reduce((s, o, i) => s + o * BODY.frac[i], 0);
})();

const ROPE_EA = 80000; // N, axial stiffness (static-ish 12 mm rope)
const ROPE_DAMP = 1500; // N·s/m per segment — rope hysteresis, kills the bungee bounce
const ROPE_KG_PER_M = 0.25;
const TETHER_SLACK = 1.08; // max stretch
const RATE = { arm: 1.2, hip: 5, knee: 6, sh: 3 }; // max joint speed (m/s, rad/s)
const ACC = { arm: 8, hip: 30, knee: 40, sh: 20 }; // max joint acceleration

function wrapPi(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
function rot(p, c, ang) {
  const dx = p.x - c.x,
    dy = p.y - c.y,
    cs = Math.cos(ang),
    sn = Math.sin(ang);
  p.x = c.x + dx * cs - dy * sn;
  p.y = c.y + dx * sn + dy * cs;
}

/**
 * cfg = {
 *   anchor:{x,y}, L, M, theta0 (rad, negative = pulled back toward -x),
 *   ground(x)->y, water(x)->level|null, trunkDist(x,y)->metres to bark (or null),
 *   treeTop, rope2:{x,y,L}|null, segs, iters
 * }
 */
export class SwingSim {
  constructor(cfg) {
    this.cfg = cfg;
    this.iters = cfg.iters || 8;
    this.P = [];
    this.B = [];
    for (let i = 0; i < 5; i++) this.B.push(this.addP(0, 0, 1 / (cfg.M * BODY.frac[i]), BODY.rad[i], true));
    this.ropes = [];
    this.addRope(cfg.anchor.x, cfg.anchor.y, cfg.L, cfg.segs || 8);
    if (cfg.rope2) this.addRope(cfg.rope2.x, cfg.rope2.y, cfg.rope2.L, cfg.segs || 8);
    this.reset();
  }

  addP(x, y, w, r, body) {
    this.P.push({ x, y, px: x, py: y, w, r, body: !!body, hidden: false, wet: false });
    return this.P.length - 1;
  }

  addRope(ax, ay, L, n) {
    const idx = [this.addP(ax, ay, 0, 0.02, false)];
    const seg = L / n,
      mseg = ROPE_KG_PER_M * seg;
    for (let i = 1; i <= n; i++) idx.push(this.addP(ax, ay - seg * i, 1 / mseg, 0.025, false));
    this.ropes.push({ ax, ay, L, n, seg, idx, att: -1, comp: seg / ROPE_EA, damp: ROPE_DAMP });
  }

  chain(r) {
    return r.idx.map((ix, k) => (k === r.att ? this.B[0] : ix));
  }

  reset() {
    const c = this.cfg;
    this.t = 0;
    this.state = 'ready';
    this.pose = { ...POSE.rest };
    this.pvel = { arm: 0, hip: 0, knee: 0, sh: 0 };
    this.attRope = 0;
    // rope 1 straight at theta0 with the rider on its end. If the pulled-back
    // pose would put the rider inside the (uphill) ground, the start angle is
    // reduced until it clears — a deep initial penetration is an energy bomb.
    const r1 = this.ropes[0];
    const offs = [
      0,
      POSE.rest.arm,
      POSE.rest.arm + BONES.torso,
      POSE.rest.arm + BONES.torso + BONES.thigh,
      POSE.rest.arm + BONES.torso + BONES.thigh + BONES.shin,
    ];
    const clearance = (th) => {
      const dx = Math.sin(th),
        dy = -Math.cos(th),
        hx = r1.ax + dx * r1.L,
        hy = r1.ay + dy * r1.L;
      return Math.min(...offs.map((o, i) => hy + dy * o - BODY.rad[i] - c.ground(hx + dx * o)));
    };
    let th0 = c.theta0 || 0;
    while (Math.abs(th0) > 0.005 && clearance(th0) < 0.03) th0 -= Math.sign(th0) * 0.005;
    this.theta0Used = th0;
    this.startClearance = clearance(th0);
    const dx = Math.sin(th0),
      dy = -Math.cos(th0);
    r1.idx.forEach((ix, k) => {
      const p = this.P[ix];
      p.x = r1.ax + dx * r1.seg * k;
      p.y = r1.ay + dy * r1.seg * k;
      p.px = p.x;
      p.py = p.y;
      p.hidden = false;
    });
    r1.att = r1.n;
    this.P[r1.idx[r1.n]].hidden = true;
    const H = this.P[r1.idx[r1.n]];
    this.B.forEach((bi, i) => {
      const p = this.P[bi];
      p.x = H.x + dx * offs[i];
      p.y = Math.max(H.y + dy * offs[i], c.ground(H.x + dx * offs[i]) + BODY.rad[i]);
      p.px = p.x;
      p.py = p.y;
    });
    // other ropes hang straight down (collide onto the ground if long)
    for (let ri = 1; ri < this.ropes.length; ri++) {
      const r = this.ropes[ri];
      r.att = -1;
      r.idx.forEach((ix, k) => {
        const p = this.P[ix];
        p.x = r.ax + (k ? 0.001 * k : 0);
        p.y = r.ay - r.seg * k;
        p.px = p.x;
        p.py = p.y;
        p.hidden = false;
      });
    }
    this.buildCons();
    this.bottomRef = r1.ay - r1.L - HANG_COM;
    const com = this.com();
    this.prevCom = com;
    this.m = {
      maxSpeed: 0,
      maxG: 0,
      peakT: 0,
      maxRise: com.y - this.bottomRef,
      maxAngle: Math.abs(th0),
      minTrunk: Infinity,
      minGround: Infinity,
      trunkHit: false,
      groundDrag: 0,
      release: null,
      landing: null,
      grabs: 0,
      events: [],
    };
    this.live = { speed: 0, g: 0, T: 0, theta: th0, omega: 0, rise: com.y - this.bottomRef, com };
    this.Tema = 0;
    this.lastTheta = th0;
  }

  buildCons() {
    const C = [];
    this.gripSeg = null;
    this.gripLRA = null;
    for (const r of this.ropes) {
      const ch = this.chain(r);
      for (let k = 1; k <= r.n; k++) {
        const c = { i: ch[k - 1], j: ch[k], rest: r.seg, a: r.comp, uni: true, lam: 0, damp: r.damp };
        if (k === r.att) this.gripSeg = c;
        C.push(c);
      }
      for (let k = 2; k <= r.n; k++) {
        const c = { i: ch[0], j: ch[k], rest: r.seg * k * TETHER_SLACK, a: r.comp * k * 0.5, uni: true, lam: 0 };
        if (k === r.att) this.gripLRA = c;
        C.push(c);
      }
    }
    const B = this.B;
    // arms + shoulders are a stiff spring-damper, not a rod: they cushion snatch loads the way a real grip does
    this.armCon = { i: B[0], j: B[1], rest: this.pose.arm, a: 1 / 9000, uni: false, lam: 0, damp: 900 };
    C.push(this.armCon);
    C.push({ i: B[1], j: B[2], rest: BONES.torso, a: 0, uni: false, lam: 0 });
    C.push({ i: B[2], j: B[3], rest: BONES.thigh, a: 0, uni: false, lam: 0 });
    C.push({ i: B[3], j: B[4], rest: BONES.shin, a: 0, uni: false, lam: 0 });
    this.C = C;
    this.A = [
      { a: B[0], b: B[1], c: B[2], key: 'sh', k: 0.45 },
      { a: B[1], b: B[2], c: B[3], key: 'hip', k: 0.5 },
      { a: B[2], b: B[3], c: B[4], key: 'knee', k: 0.5 },
    ];
  }

  start() {
    if (this.state === 'ready') this.state = 'swing';
  }

  com() {
    let x = 0,
      y = 0;
    for (let i = 0; i < 5; i++) {
      const p = this.P[this.B[i]];
      x += p.x * BODY.frac[i];
      y += p.y * BODY.frac[i];
    }
    return { x, y };
  }

  attached() {
    return this.state === 'swing' ? this.ropes[this.attRope] : null;
  }

  // rope angle + normalised phase of the swing the rider is on
  phase() {
    const r = this.attached() || this.ropes[0];
    const Leff = Math.max(1, (r.att > 0 ? r.att * r.seg : r.L) + HANG_COM);
    const w0 = Math.sqrt(G / Leff);
    const th = this.live.theta,
      om = this.live.omega;
    return { theta: th, omega: om, phi: Math.atan2(-om / w0, th) };
  }

  step(dt, pump) {
    if (this.state === 'ready') return;
    this.t += dt;
    const cfg = this.cfg;
    // muscle targets, rate limited
    const tgt = this.state === 'landed' ? POSE.land : pump ? POSE.pump : POSE.rest;
    for (const k of ['arm', 'hip', 'knee', 'sh']) {
      // second-order muscle: speed- and acceleration-limited, so no impulsive kicks
      const want = Math.max(-RATE[k], Math.min(RATE[k], (tgt[k] - this.pose[k]) / 0.12));
      const dv = Math.max(-ACC[k] * dt, Math.min(ACC[k] * dt, want - this.pvel[k]));
      this.pvel[k] += dv;
      this.pose[k] += this.pvel[k] * dt;
    }
    this.armCon.rest = this.pose.arm;
    // integrate
    for (let i = 0; i < this.P.length; i++) {
      const p = this.P[i];
      if (p.w === 0 || p.hidden) continue;
      let vx = p.x - p.px,
        vy = p.y - p.py;
      if (p.body) {
        const sp = Math.hypot(vx, vy) / dt;
        if (sp > 1e-6) {
          const bi = this.B.indexOf(i);
          const acc = 0.5 * 1.2 * 0.6 * BODY.frac[bi] * sp * sp * p.w; // F/m
          const f = Math.max(0, 1 - (acc * dt) / sp);
          vx *= f;
          vy *= f;
        }
      } else {
        vx *= 0.9992;
        vy *= 0.9992;
      }
      if (p.wet) {
        vx *= 0.96;
        vy *= 0.96;
      }
      const vm = Math.hypot(vx, vy),
        cap = 30 * dt; // safety net: nothing on a rope swing moves at 30 m/s
      if (vm > cap) {
        vx *= cap / vm;
        vy *= cap / vm;
      }
      p.px = p.x;
      p.py = p.y;
      p.x += vx;
      p.y += vy - (cfg.g || G) * dt * dt; // Nature Studio: optional cfg.g (gravity dial, Move mode)
    }
    for (const c of this.C) c.lam = 0;
    const adt2 = 1 / (dt * dt);
    for (let it = 0; it < this.iters; it++) {
      for (const c of this.C) this.solveDist(c, adt2);
      for (const a of this.A) this.solveAngle(a);
      this.collide(it === this.iters - 1);
    }
    this.measure(dt, adt2);
  }

  solveDist(c, adt2) {
    const p = this.P[c.i],
      q = this.P[c.j];
    const dx = p.x - q.x,
      dy = p.y - q.y;
    const d = Math.hypot(dx, dy) || 1e-9;
    const Cv = d - c.rest;
    if (c.uni && Cv <= 0) return;
    const at = c.a * adt2;
    const nx0 = dx / d,
      ny0 = dy / d;
    let gam = 0,
      rv = 0;
    if (c.damp) {
      // XPBD damping (Macklin et al.)
      gam = c.a * c.damp * Math.sqrt(adt2);
      rv = nx0 * (p.x - p.px - (q.x - q.px)) + ny0 * (p.y - p.py - (q.y - q.py));
    }
    const ws = (1 + gam) * (p.w + q.w) + at;
    if (ws === 0) return;
    const dl = (-Cv - at * c.lam - gam * rv) / ws;
    c.lam += dl;
    const nx = dx / d,
      ny = dy / d;
    p.x += p.w * dl * nx;
    p.y += p.w * dl * ny;
    q.x -= q.w * dl * nx;
    q.y -= q.w * dl * ny;
  }

  // signed relative angle from (B-A) to (C-B); rotate A and C about B with
  // inertia weighting (angular momentum about B conserved) then restore the
  // trio's centroid (linear momentum conserved).
  solveAngle(a) {
    const A = this.P[a.a],
      Bp = this.P[a.b],
      Cp = this.P[a.c];
    const ux = Bp.x - A.x,
      uy = Bp.y - A.y,
      vx = Cp.x - Bp.x,
      vy = Cp.y - Bp.y;
    const rel = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const del = wrapPi(this.pose[a.key] - rel) * a.k;
    if (Math.abs(del) < 1e-7) return;
    const mA = 1 / A.w,
      mB = 1 / Bp.w,
      mC = 1 / Cp.w,
      m = mA + mB + mC;
    const IA = mA * (ux * ux + uy * uy),
      IC = mC * (vx * vx + vy * vy);
    const cx0 = (mA * A.x + mB * Bp.x + mC * Cp.x) / m,
      cy0 = (mA * A.y + mB * Bp.y + mC * Cp.y) / m;
    rot(A, Bp, (-del * IC) / (IA + IC));
    rot(Cp, Bp, (del * IA) / (IA + IC));
    const cx1 = (mA * A.x + mB * Bp.x + mC * Cp.x) / m,
      cy1 = (mA * A.y + mB * Bp.y + mC * Cp.y) / m;
    const sx = cx1 - cx0,
      sy = cy1 - cy0;
    A.x -= sx;
    A.y -= sy;
    Bp.x -= sx;
    Bp.y -= sy;
    Cp.x -= sx;
    Cp.y -= sy;
  }

  collide(last) {
    const cfg = this.cfg;
    let bodyGround = false,
      bodyWater = false;
    for (let i = 0; i < this.P.length; i++) {
      const p = this.P[i];
      if (p.w === 0 || p.hidden) continue;
      const gy = cfg.ground(p.x);
      const wl = cfg.water ? cfg.water(p.x) : null;
      p.wet = wl != null && p.y < wl;
      if (p.wet && p.body) bodyWater = true;
      if (p.y < gy + p.r) {
        p.y = gy + p.r;
        const mu = p.body ? 0.8 : 0.5;
        p.px = p.x - (p.x - p.px) * (1 - mu);
        p.py = p.y;
        if (p.body) bodyGround = true;
      }
      if (p.body && cfg.trunkDist && p.y < cfg.treeTop) {
        const d = cfg.trunkDist(p.x, p.y) - p.r;
        if (d < 0) {
          const s = Math.sign(cfg.trunkDist(p.x + 0.01, p.y) - cfg.trunkDist(p.x - 0.01, p.y)) || 1;
          p.x += s * -d;
          p.px = p.x - (p.x - p.px) * 0.3;
          if (last) this.m.trunkHit = true;
        }
      }
    }
    if (last) {
      this.bodyGround = bodyGround;
      this.bodyWater = bodyWater;
    }
  }

  measure(dt, adt2) {
    const cfg = this.cfg,
      M = cfg.M;
    const com = this.com();
    const vx = (com.x - this.prevCom.x) / dt,
      vy = (com.y - this.prevCom.y) / dt;
    this.prevCom = com;
    const speed = Math.hypot(vx, vy);
    const L = this.live,
      m = this.m;
    L.com = com;
    L.speed = speed;
    L.vx = vx;
    L.vy = vy;
    // Rope load = the external force on the rider other than gravity, i.e.
    // M·(a_com − g), from the smoothed centre-of-mass acceleration. Robust to
    // solver internals and includes snatch loads on a grab.
    const pv = this.prevV || { vx, vy };
    this.prevV = { vx, vy };
    const k = Math.min(1, dt / 0.025);
    this.acc = this.acc || { x: 0, y: 0 };
    this.acc.x += ((vx - pv.vx) / dt - this.acc.x) * k;
    this.acc.y += ((vy - pv.vy) / dt - this.acc.y) * k;
    const r = this.attached();
    const F = M * Math.hypot(this.acc.x, this.acc.y + G);
    this.Tema = F;
    if (r) {
      const H = this.P[this.B[0]];
      const th = Math.atan2(H.x - r.ax, r.ay - H.y);
      const om = wrapPi(th - this.lastTheta) / dt;
      L.omega += (om - L.omega) * Math.min(1, dt / 0.02);
      L.theta = th;
      this.lastTheta = th;
      m.maxAngle = Math.max(m.maxAngle, Math.abs(th));
      const Lr = (r.att > 0 ? r.att : r.n) * r.seg;
      L.arc = Lr * (1 - Math.cos(Math.min(Math.PI, Math.abs(th))));
      m.maxArc = Math.max(m.maxArc || 0, L.arc);
    }
    L.T = r ? F : 0;
    L.g = F / (M * G);
    L.rise = com.y - this.bottomRef;
    if (this.t > 0.6) {
      m.maxSpeed = Math.max(m.maxSpeed, speed);
      // feet on the ground: the reading includes the ground's push, not the rope's — hold the peaks
      this.groundHold = this.bodyGround ? 0.05 : Math.max(0, (this.groundHold || 0) - dt);
      if (!this.groundHold) {
        if (r) m.peakT = Math.max(m.peakT, F);
        if (this.state !== 'landed') m.maxG = Math.max(m.maxG, L.g);
      }
    }
    if (this.state === 'swing') {
      m.maxRise = Math.max(m.maxRise, L.rise);
      for (let i = 0; i < 5; i++) {
        const p = this.P[this.B[i]];
        if (cfg.trunkDist && p.y < cfg.treeTop) m.minTrunk = Math.min(m.minTrunk, cfg.trunkDist(p.x, p.y) - p.r);
      }
      const F = this.P[this.B[4]];
      if (this.t > 0.6) {
        // foot clearance is judged on the bottom pass, where it matters
        if (Math.abs(L.theta) < 0.3) m.minGround = Math.min(m.minGround, F.y - F.r - cfg.ground(F.x));
        if (this.bodyGround) m.groundDrag += dt;
      }
    } else if (this.state === 'flight') {
      if (this.bodyGround || this.bodyWater) this.land(vx, vy, com);
    }
  }

  release() {
    const r = this.attached();
    if (!r) return false;
    const sp = this.P[r.idx[r.att]],
      H = this.P[this.B[0]];
    sp.x = H.x;
    sp.y = H.y;
    sp.px = H.px;
    sp.py = H.py;
    sp.hidden = false;
    r.att = -1;
    this.state = 'flight';
    this.m.release = {
      t: this.t,
      x: this.live.com.x,
      y: this.live.com.y,
      speed: this.live.speed,
      angle: this.live.theta,
      vx: this.live.vx,
      vy: this.live.vy,
    };
    this.m.events.push({ t: this.t, type: 'release' });
    this.buildCons();
    return true;
  }

  grabTarget(reach = 0.8) {
    if (this.state !== 'flight') return null;
    const H = this.P[this.B[0]];
    let best = null;
    this.ropes.forEach((r, ri) => {
      for (let k = 2; k <= r.n; k++) {
        const p = this.P[r.idx[k]];
        const d = Math.hypot(p.x - H.x, p.y - H.y);
        if (d < reach && (!best || d < best.d)) best = { ri, k, d };
      }
    });
    return best;
  }

  grab(reach = 0.8) {
    const g = this.grabTarget(reach);
    if (!g) return false;
    const r = this.ropes[g.ri];
    const H0 = this.P[this.B[0]];
    // the hands close on the rope where it is, at their own radius from the anchor
    const rad = Math.hypot(H0.x - r.ax, H0.y - r.ay);
    g.k = Math.max(g.k, Math.min(r.n, Math.ceil(rad / r.seg - 0.15)));
    r.att = g.k;
    this.P[r.idx[g.k]].hidden = true;
    this.attRope = g.ri;
    this.state = 'swing';
    this.bottomRef = r.ay - g.k * r.seg - HANG_COM;
    const H = this.P[this.B[0]];
    this.lastTheta = Math.atan2(H.x - r.ax, r.ay - H.y);
    this.m.grabs++;
    this.m.events.push({ t: this.t, type: 'grab', rope: g.ri });
    this.buildCons();
    return true;
  }

  land(vx, vy, com) {
    const cfg = this.cfg;
    const x = com.x;
    const slope = (Math.atan(Math.abs(cfg.ground(x + 0.5) - cfg.ground(x - 0.5))) * 180) / Math.PI;
    const water = !!this.bodyWater;
    const drop = (vy < 0 ? vy * vy : 0) / (2 * G); // equivalent free-fall drop height
    const gLand = 1 + (vy * vy) / (2 * G * 0.45); // knees-bent stop over ~45 cm
    this.m.landing = {
      t: this.t,
      x,
      vx,
      vy,
      drop,
      slope,
      water,
      gLand,
      dist: this.m.release ? x - this.m.release.x : 0,
    };
    this.m.events.push({ t: this.t, type: 'land' });
    this.state = 'landed';
  }
}

// ---- the ghost: a 4-parameter phase-window pumping policy ----
// pump while the swing phase is inside window 1 or window 2 (centre, width).
export function policyPump(prm, phi) {
  const inWin = (c, w) => {
    let d = (phi - c) % (2 * Math.PI);
    if (d < 0) d += 2 * Math.PI;
    return d < Math.abs(w);
  };
  return inWin(prm[0], prm[1]) || inWin(prm[2], prm[3]);
}

export function evalPolicy(cfg, prm, T = 16, dt = 1 / 360) {
  const sim = new SwingSim({ ...cfg, rope2: null });
  sim.start();
  const n = Math.round(T / dt);
  for (let i = 0; i < n; i++) {
    sim.step(dt, prm ? policyPump(prm, sim.phase().phi) : false);
    if (sim.m.maxAngle > 1.75) break;
  }
  const m = sim.m;
  const fit = (m.maxArc || 0) - (m.trunkHit ? 1 : 0) - Math.min(1, m.groundDrag);
  return { fit, arc: m.maxArc || 0, rise: m.maxRise, angle: m.maxAngle, t: sim.t, maxG: m.maxG };
}

// diagonal CMA-ES-lite; calls onGen after every evaluation so a UI can yield.
export async function trainGhost(cfg, { gens = 14, lam = 10, T = 16, onEval, yieldFn } = {}) {
  let mean = [-0.6, 1.4, Math.PI - 0.6, 1.4];
  let sig = [1.2, 0.5, 1.2, 0.5];
  const mu = Math.floor(lam / 2);
  const wts = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1));
  const ws = wts.reduce((a, b) => a + b, 0);
  wts.forEach((w, i) => (wts[i] = w / ws));
  const randn = () => {
    let u = 0,
      v = 0;
    while (!u) u = Math.random();
    v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  let best = { fit: -Infinity };
  const base = evalPolicy(cfg, null, T);
  const history = [];
  let evals = 0;
  for (let g = 0; g < gens; g++) {
    const pop = [];
    for (let k = 0; k < lam; k++) {
      const x = mean.map((m, i) => m + sig[i] * randn());
      x[1] = Math.max(0.15, Math.min(3.0, Math.abs(x[1])));
      x[3] = Math.max(0.0, Math.min(3.0, Math.abs(x[3])));
      const r = evalPolicy(cfg, x, T);
      evals++;
      pop.push({ x, ...r });
      if (r.fit > best.fit) best = { x: x.slice(), ...r };
      if (onEval) onEval({ gen: g, evals, best, base, history });
      if (yieldFn) await yieldFn();
    }
    pop.sort((a, b) => b.fit - a.fit);
    const old = mean.slice();
    mean = mean.map((_, i) => pop.slice(0, mu).reduce((s, p, j) => s + wts[j] * p.x[i], 0));
    sig = sig.map((s, i) => {
      const v = pop.slice(0, mu).reduce((acc, p, j) => acc + wts[j] * (p.x[i] - old[i]) ** 2, 0);
      return Math.max(0.04, 0.6 * s + 0.4 * Math.sqrt(v) * 1.3);
    });
    history.push(best.fit);
  }
  return { best, base, history, evals };
}
