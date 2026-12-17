// Nature Studio — parkour game layer (v0, 2026-11-17 evening).
// Obstacles (fallen log, boulder, stump, low branch) that sit on the real LiDAR
// terrain, their collision shapes for Move mode, their meshes, the course
// (start, checkpoints, finish), the flow score, "Make me a course" and the
// ready-made demo course per site.
//
// GAME ANIMATION, NOT PHYSICS: the moves that use these (vault, mantle, roll,
// crawl, balance, kick-off) are hand-authored, procedurally posed game moves
// with forgiving timing. Nothing here says what a real body could do.
import * as THREE from 'three';
import { mat, newMat } from './render/materials.js';
import { setShadows } from './render/shadows.js';
import { CLASSIC, NEW } from './ui/flags.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const dirOfBearing = (deg) => {
  const r = (deg * Math.PI) / 180;
  return { x: Math.sin(r), z: -Math.cos(r) };
}; // compass bearing → three (x east, z south)
export const bearingOf = (dx, dz) => ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
export const yawOfBearing = (deg) => {
  const d = dirOfBearing(deg);
  return Math.atan2(d.x, d.z);
}; // Mover yaw: forward = (sin yaw, 0, cos yaw)
const hash = (s) => {
  let h = 2166136261;
  for (const c of String(s)) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
const rng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// ------------------------------------------------------------------ colliders
// A collider answers, in three's world frame (Y up):
//   near(x, z) → { d, nx, nz, y0, u, qx, qz }  horizontal distance from its axis / centre, unit push-out direction
//   span(d, n) → [lo, hi] | null               the solid's vertical extent at horizontal distance d
//   top(x, z)  → y | null                      a standable top at that point
// R = footprint radius around the axis / centre. far = nothing of it is farther than this from (cx, cz).
// near and span fill the object or array given as the last argument and return it: the rules ask hundreds of times a second.
const TOP = {};
export function colliderOf(o, groundAt) {
  const p = o.params,
    X = o.at[0],
    Z = -o.at[1];
  const c = { o, id: o.id, kind: o.kind, vaultable: o.kind !== 'branch', small: o.kind !== 'branch' };
  if (o.kind === 'log' || o.kind === 'branch') {
    const d = dirOfBearing(p.heading),
      L = p.length,
      r = o.kind === 'log' ? p.diam / 2 : 0.09;
    const ax = X - (d.x * L) / 2,
      az = Z - (d.z * L) / 2,
      bx = X + (d.x * L) / 2,
      bz = Z + (d.z * L) / 2;
    const lift = o.kind === 'log' ? r * 0.92 : p.h;
    let ya = groundAt(ax, az) + lift,
      yb = groundAt(bx, bz) + lift;
    if (o.kind === 'log') {
      // a log rests on the high points under it, never sunk into a hump
      let up = 0;
      for (let k = 1; k < 10; k++) {
        const u = k / 10;
        up = Math.max(up, groundAt(ax + (bx - ax) * u, az + (bz - az) * u) + lift - (ya + (yb - ya) * u));
      }
      ya += up;
      yb += up;
    }
    Object.assign(c, { R: r, r, L, dx: d.x, dz: d.z, ax, az, bx, bz, ya, yb, cx: X, cz: Z });
    c.near = (x, z, o = {}) => {
      const u = clamp(((x - ax) * d.x + (z - az) * d.z) / L, 0, 1),
        qx = ax + d.x * u * L,
        qz = az + d.z * u * L;
      let nx = x - qx,
        nz = z - qz;
      const dd = Math.hypot(nx, nz);
      if (dd > 1e-6) {
        nx /= dd;
        nz /= dd;
      } else {
        nx = -d.z;
        nz = d.x;
      }
      o.d = dd;
      o.nx = nx;
      o.nz = nz;
      o.u = u;
      o.y0 = ya + (yb - ya) * u;
      o.qx = qx;
      o.qz = qz;
      return o;
    };
    c.span = (dd, n, o = []) => {
      if (dd >= r) return null;
      const k = Math.sqrt(r * r - dd * dd);
      o[0] = n.y0 - k;
      o[1] = n.y0 + k;
      return o;
    };
    c.top =
      o.kind === 'log'
        ? (x, z) => {
            const n = c.near(x, z, TOP);
            return n.d > r * 0.8 ? null : n.y0 + Math.sqrt(r * r - n.d * n.d);
          }
        : () => null;
    c.topMax = Math.max(ya, yb) + r;
  } else if (o.kind === 'block') {
    blockCollider(c, p, X, Z, groundAt);
  } else {
    const h = p.h,
      R = o.kind === 'boulder' ? 0.75 * h + 0.15 : p.diam / 2;
    let g0 = groundAt(X, Z);
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      g0 = Math.min(g0, groundAt(X + Math.cos(a) * R * 0.7, Z + Math.sin(a) * R * 0.7));
    }
    Object.assign(c, { R, h, g0, cx: X, cz: Z });
    c.near = (x, z, o = {}) => {
      const dx = x - X,
        dz = z - Z,
        dd = Math.hypot(dx, dz),
        in_ = dd > 1e-6;
      o.d = in_ ? dd : 0;
      o.nx = in_ ? dx / dd : 1;
      o.nz = in_ ? dz / dd : 0;
      o.y0 = g0;
      o.qx = X;
      o.qz = Z;
      return o;
    };
    if (o.kind === 'boulder') {
      c.span = (dd, n, o = []) => {
        if (dd >= R) return null;
        o[0] = g0 - 0.5;
        o[1] = g0 + h * Math.sqrt(1 - (dd / R) ** 2);
        return o;
      };
      c.top = (x, z) => {
        const dd = Math.hypot(x - X, z - Z);
        return dd > 0.8 * R ? null : g0 + h * Math.sqrt(1 - (dd / R) ** 2);
      };
    } else {
      c.span = (dd, n, o = []) => {
        if (dd >= R) return null;
        o[0] = g0 - 0.3;
        o[1] = g0 + h;
        return o;
      };
      c.top = (x, z) => (Math.hypot(x - X, z - Z) > R ? null : g0 + h);
    }
    c.topMax = g0 + h;
  }
  c.surf = { kind: 'obs', c };
  c.far = c.R + (c.L || 0) / 2;
  return c;
}

// A block: a wall of stone or concrete with a flat top (2026-12-17, the parkour moves: tic-tac, wall run, cat leap, wall flip,
// precision onto its top, vaults over a low one). Long along its heading, `thick` across, h high over the lowest ground under it.
// A box: near() says how far a point is from its middle line as a round thing would (d < R inside, R = half the thickness): outside
// it is R + the distance to the box, inside R - the distance to the nearest side, and n points out through that side.
const BLOCK_N = {};
function blockCollider(c, p, X, Z, groundAt) {
  const d = dirOfBearing(p.heading),
    L = p.length,
    R = p.thick / 2,
    half = L / 2;
  const ax = X - d.x * half,
    az = Z - d.z * half,
    bx = X + d.x * half,
    bz = Z + d.z * half;
  let g0 = Infinity;
  for (let k = 0; k <= 8; k++) {
    const u = k / 8;
    for (const s of [-1, 1])
      g0 = Math.min(g0, groundAt(ax + (bx - ax) * u + s * d.z * R, az + (bz - az) * u - s * d.x * R));
  } // stands on the lowest ground under it: on a slope the high side is a little lower
  const top = g0 + p.h;
  Object.assign(c, { R, r: R, h: p.h, g0, L, dx: d.x, dz: d.z, ax, az, bx, bz, ya: g0 + R, yb: g0 + R });
  Object.assign(c, { cx: X, cz: Z, thick: p.thick, length: L, small: L < 2.5 && p.h < 1.5 });
  c.near = (x, z, o = {}) => {
    const a = (x - X) * d.x + (z - Z) * d.z, // along it, from the middle
      v = (x - X) * -d.z + (z - Z) * d.x, // across (+ to the left of its heading)
      ea = Math.abs(a) - half,
      ev = Math.abs(v) - R;
    let nx, nz, dd;
    if (ea <= 0 && ev <= 0) {
      // inside: out through the nearer side
      if (ev > ea) {
        dd = R + ev;
        nx = -d.z * Math.sign(v || 1);
        nz = d.x * Math.sign(v || 1);
      } else {
        dd = R + ea;
        nx = d.x * Math.sign(a || 1);
        nz = d.z * Math.sign(a || 1);
      }
    } else {
      const oa = Math.max(0, ea) * Math.sign(a),
        ov = Math.max(0, ev) * Math.sign(v),
        l = Math.hypot(oa, ov);
      dd = R + l;
      nx = (d.x * oa - d.z * ov) / l;
      nz = (d.z * oa + d.x * ov) / l;
    }
    const u = clamp((a + half) / L, 0, 1);
    o.d = Math.max(0, dd);
    o.nx = nx;
    o.nz = nz;
    o.u = u;
    o.y0 = g0;
    o.qx = ax + d.x * u * L;
    o.qz = az + d.z * u * L;
    return o;
  };
  c.span = (dd, n, o = []) => {
    if (dd >= R) return null;
    o[0] = g0 - 0.3;
    o[1] = top;
    return o;
  };
  c.top = (x, z) => (c.near(x, z, BLOCK_N).d > R ? null : top);
  c.topMax = top;
}

// ------------------------------------------------------------------ meshes
function cylBetween(a, b, r0, r1, material, seg = 12) {
  const d = new THREE.Vector3().subVectors(b, a),
    L = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, L, seg), material);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
export function obstacleMesh(c) {
  const look = !CLASSIC.value && NEW.obstacleLook?.(c); // the default look: scanned wood and stone in the collider's own shape (js/world/props.js)
  if (look) return setShadows(look);
  const g = new THREE.Group(),
    o = c.o,
    R = rng(hash(o.id + o.kind));
  if (c.kind === 'log' || c.kind === 'branch') {
    const A = new THREE.Vector3(c.ax, c.ya, c.az),
      B = new THREE.Vector3(c.bx, c.yb, c.bz);
    if (c.kind === 'log') {
      g.add(cylBetween(A, B, c.r, c.r * 0.92, mat('log'), 14));
      const dir = new THREE.Vector3().subVectors(B, A).normalize();
      for (const [P, s] of [
        [A, -1],
        [B, 1],
      ]) {
        const cap = new THREE.Mesh(new THREE.CircleGeometry(c.r * (s > 0 ? 0.92 : 1) * 0.97, 14), mat('endGrain'));
        cap.position.copy(P).addScaledVector(dir, s * 0.003);
        cap.lookAt(P.clone().addScaledVector(dir, s));
        g.add(cap);
      }
      const st = A.clone().lerp(B, 0.3 + 0.3 * R());
      g.add(
        cylBetween(
          st,
          st.clone().add(new THREE.Vector3(-dir.z * 0.5, 0.35, dir.x * 0.5)),
          c.r * 0.22,
          c.r * 0.08,
          mat('logDark'),
          6,
        ),
      ); // a broken stub
    } else {
      g.add(cylBetween(A, B, c.r * 1.2, c.r * 0.7, mat('log'), 8));
      for (const [P, k] of [
        [A, 0.12],
        [B, 0.88],
      ]) {
        // forked props down to the ground
        const q = A.clone().lerp(B, k),
          gy = q.y - c.o.params.h;
        g.add(cylBetween(new THREE.Vector3(q.x - 0.15, gy, q.z), q, 0.05, 0.045, mat('logDark'), 6));
        g.add(cylBetween(new THREE.Vector3(q.x + 0.15, gy, q.z + 0.1), q, 0.05, 0.045, mat('logDark'), 6));
      }
      for (let k = 0; k < 5; k++) {
        const q = A.clone().lerp(B, 0.15 + 0.7 * R()),
          l = new THREE.Mesh(new THREE.SphereGeometry(0.22 + 0.15 * R(), 6, 5), mat('bush'));
        l.position.copy(q).add(new THREE.Vector3((R() - 0.5) * 0.3, 0.12, (R() - 0.5) * 0.3));
        l.scale.y = 0.55;
        g.add(l);
      }
    }
  } else if (c.kind === 'block') {
    // a dry-stone wall: one box from below the ground to its flat top, a coping stone a little wider on top
    const L = c.length,
      T = c.thick,
      base = c.g0 - 0.3,
      body = new THREE.Mesh(new THREE.BoxGeometry(T, c.h + 0.3, L), mat('rock'));
    body.position.set(c.cx, base + (c.h + 0.3) / 2, c.cz);
    body.rotation.y = Math.atan2(c.dx, c.dz);
    g.add(body);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(T + 0.04, 0.08, L + 0.04), mat('rock'));
    cap.position.set(c.cx, c.g0 + c.h - 0.035, c.cz);
    cap.rotation.y = body.rotation.y;
    g.add(cap);
  } else if (c.kind === 'boulder') {
    const geo = new THREE.IcosahedronGeometry(1, 2),
      pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const k =
        0.93 +
        0.1 *
          rng(
            hash(o.id) +
              Math.round(pos.getX(i) * 50) * 7919 +
              Math.round(pos.getY(i) * 50) * 104729 +
              Math.round(pos.getZ(i) * 50),
          )();
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat('rock'));
    m.scale.set(c.R, c.h, c.R);
    m.position.set(c.cx, c.g0, c.cz);
    m.rotation.y = R() * 6.28;
    g.add(m);
    const moss = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, 0.5), mat('moss'));
    moss.scale.set(c.R * 0.6, c.h * 1.005, c.R * 0.6);
    moss.position.copy(m.position);
    g.add(moss);
  } else {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(c.R, c.R * 1.18, c.h + 0.3, 14), mat('log'));
    m.position.set(c.cx, c.g0 - 0.3 + (c.h + 0.3) / 2, c.cz);
    g.add(m);
    const top = new THREE.Mesh(new THREE.CircleGeometry(c.R * 0.97, 16).rotateX(-Math.PI / 2), mat('endGrain'));
    top.position.set(c.cx, c.g0 + c.h + 0.003, c.cz);
    g.add(top);
    for (let k = 0; k < 3; k++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(c.R * (0.2 + 0.25 * k), c.R * (0.22 + 0.25 * k), 16).rotateX(-Math.PI / 2),
        mat('logDark'),
      );
      ring.position.set(c.cx, c.g0 + c.h + 0.006, c.cz);
      g.add(ring);
    }
  }
  g.traverse((x) => {
    x.userData.obsId = o.id;
  });
  return setShadows(g);
}

// ------------------------------------------------------------------ course
// course (data frame) → three points: start {p, yaw}, gates [{p, kind: 'cp'|'finish', i}]
export function coursePoints(course, groundAt) {
  if (!course || !course.start || !course.finish) return null;
  const P = (at) => new THREE.Vector3(at[0], groundAt(at[0], -at[1]), -at[1]);
  const gates = [
    ...(course.checkpoints || []).map((c, i) => ({ p: P(c.at), kind: 'cp', i })),
    { p: P(course.finish.at), kind: 'finish', i: (course.checkpoints || []).length },
  ];
  const s = P(course.start.at),
    f = gates[0].p;
  return { start: { p: s, yaw: Math.atan2(f.x - s.x, f.z - s.z) }, gates };
}
export const GATE_R = 2.2;
function flagTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 32;
  const x = cv.getContext('2d');
  for (let i = 0; i < 16; i++)
    for (let j = 0; j < 4; j++) {
      x.fillStyle = (i + j) % 2 ? '#111' : '#f4f1e6';
      x.fillRect(i * 8, j * 8, 8, 8);
    }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  return t; // one for the whole page: js/render/dispose.js leaves it alone
}
let FLAG = null;
// (The rings and the banner have their own materials: js/design/parkour-edit.js highlightGate recolours them.)
// Meshes for the start pad, the checkpoint rings and the finish gate; `gates` lets Move mode light the next one.
export function courseMesh(course, groundAt) {
  const g = new THREE.Group(),
    gates = [];
  const pts = course && (course.start || course.finish || course.checkpoints?.length) ? course : null;
  if (!pts) return { group: g, gates };
  const P = (at) => new THREE.Vector3(at[0], groundAt(at[0], -at[1]), -at[1]);
  const seq = [
    course.start && P(course.start.at),
    ...(course.checkpoints || []).map((c) => P(c.at)),
    course.finish && P(course.finish.at),
  ].filter(Boolean);
  const dirAt = (k) => {
    const a = seq[Math.max(0, k - 1)],
      b = seq[Math.min(seq.length - 1, k + 1)];
    const d = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
    return d.lengthSq() > 1e-4 ? d.normalize() : new THREE.Vector3(0, 0, -1);
  };
  let k = 0;
  if (course.start) {
    const p = seq[k],
      d = dirAt(k);
    const pad = new THREE.Mesh(new THREE.CircleGeometry(1.1, 28).rotateX(-Math.PI / 2), mat('startPad'));
    pad.position.copy(p).add(new THREE.Vector3(0, 0.05, 0));
    pad.userData.courseKey = 'start';
    g.add(pad);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 3).rotateX(Math.PI / 2), mat('startArrow'));
    arrow.position
      .copy(p)
      .addScaledVector(d, 0.5)
      .add(new THREE.Vector3(0, 0.12, 0));
    arrow.lookAt(arrow.position.clone().add(d));
    arrow.scale.y = 0.15;
    arrow.userData.courseKey = 'start';
    g.add(arrow);
    k++;
  }
  (course.checkpoints || []).forEach((c, i) => {
    const p = seq[k],
      d = dirAt(k);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.07, 8, 36), newMat('gateRing'));
    ring.position.copy(p).add(new THREE.Vector3(0, 1.45, 0));
    ring.lookAt(ring.position.clone().add(d));
    ring.userData.courseKey = 'cp:' + i;
    g.add(ring);
    gates.push(ring);
    k++;
  });
  if (course.finish) {
    const p = seq[k],
      d = dirAt(k),
      side = new THREE.Vector3(-d.z, 0, d.x),
      grp = new THREE.Group();
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 8), mat('gatePost'));
      post.position
        .copy(p)
        .addScaledVector(side, s * 1.6)
        .add(new THREE.Vector3(0, 1.3, 0));
      grp.add(post);
    }
    FLAG = FLAG || flagTexture();
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.55), newMat('gateBanner', { map: FLAG }));
    ban.position.copy(p).add(new THREE.Vector3(0, 2.35, 0));
    ban.lookAt(ban.position.clone().add(d));
    grp.add(ban);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1.5, 28).rotateX(-Math.PI / 2), mat('finishGlow'));
    glow.position.copy(p).add(new THREE.Vector3(0, 0.05, 0));
    grp.add(glow);
    grp.traverse((x) => {
      x.userData.courseKey = 'finish';
    });
    g.add(grp);
    gates.push(ban);
  }
  return { group: setShadows(g), gates };
}

// ------------------------------------------------------------------ flow score
// Every move adds points × the chain multiplier (1 + 0.25 per move already in the chain, up to ×3).
// The chain breaks after ~1 s standing still, or on a hard landing (a missed roll).
export const MOVE_POINTS = {
  vault: 100,
  mantle: 120,
  precision: 120,
  roll: 150,
  crawl: 80,
  slide: 100,
  balance: 90,
  kick: 150,
  climb: 60,
  swing: 150,
  catleap: 160, // 2026-12-17: new families score their own (the vault, kick, mantle and roll kinds score their family's)
  underbar: 140,
  spin: 160,
  wallrun: 180,
};
export const MOVE_NAMES = {
  vault: 'Vault',
  mantle: 'Mantle',
  precision: 'Precision',
  roll: 'Roll',
  crawl: 'Crawl under',
  slide: 'Slide under',
  balance: 'Balance',
  kick: 'Kick-off',
  climb: 'Climb',
  swing: 'Swing',
  zip: 'Zip line',
  catch: 'Catch', // the flying trapeze (js/move/circus.js)
  bounce: 'Bounce',
  catleap: 'Cat leap',
  underbar: 'Underbar',
  spin: 'Spin vault',
  wallrun: 'Wall run',
};
export class Flow {
  constructor() {
    this.reset();
  }
  reset() {
    this.score = 0;
    this.chain = 0;
    this.maxChain = 0;
    this.moves = {};
    this.idle = 0;
    this.last = null;
    this.breaks = 0;
  }
  add(m) {
    this.chain++;
    this.maxChain = Math.max(this.maxChain, this.chain);
    const mult = 1 + 0.25 * Math.min(this.chain - 1, 8),
      pts = Math.round((MOVE_POINTS[m] || 50) * mult);
    this.score += pts;
    this.moves[m] = (this.moves[m] || 0) + 1;
    this.idle = 0;
    this.last = { m, pts, chain: this.chain, mult };
    return this.last;
  }
  tick(dt, speed, busy) {
    if (busy || speed > 0.8) this.idle = 0;
    else if ((this.idle += dt) > 1.0 && this.chain) {
      this.chain = 0;
      this.breaks++;
    }
  }
  brk() {
    if (this.chain) this.breaks++;
    this.chain = 0;
  }
  toJSON() {
    return { score: this.score, maxChain: this.maxChain, moves: { ...this.moves } };
  }
}

// ------------------------------------------------------------------ "Make me a course"
// targets: [{ p: Vector3 (three), r: footprint radius, name }]; near: Vector3 to start from.
// A nearest-neighbour tour (≤ 8 stops, legs ≤ 35 m); a checkpoint just past each stop, so the
// runner has to go over / onto / under it; the finish past the last one.
export function makeCourse(targets, near, bounds) {
  if (!targets.length) return null;
  const pool = targets.slice();
  pool.sort((a, b) => a.p.distanceTo(near) - b.p.distanceTo(near));
  const tour = [pool.shift()];
  while (pool.length && tour.length < 8) {
    const last = tour[tour.length - 1].p;
    let bi = -1,
      bd = 1e9;
    pool.forEach((t, i) => {
      const d = Math.hypot(t.p.x - last.x, t.p.z - last.z);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    if (bd > 35) break;
    tour.push(pool.splice(bi, 1)[0]);
  }
  const keep = (v) => {
    if (bounds) {
      v.x = clamp(v.x, bounds.x0 + 3, bounds.x1 - 3);
      v.z = clamp(v.z, bounds.z0 + 3, bounds.z1 - 3);
    }
    return v;
  };
  const hd = (a, b) => {
    const d = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
    return d.lengthSq() > 1e-4 ? d.normalize() : new THREE.Vector3(1, 0, 0);
  };
  const d0 = tour.length > 1 ? hd(tour[0].p, tour[1].p) : new THREE.Vector3(1, 0, 0);
  const start = keep(tour[0].p.clone().addScaledVector(d0, -(tour[0].r + 6)));
  const gates = [];
  let prev = start;
  tour.forEach((t, i) => {
    const dIn = hd(prev, t.p),
      next = tour[i + 1],
      dOut = next ? hd(t.p, next.p) : dIn;
    const dir = dIn.clone().add(dOut).normalize();
    if (!Number.isFinite(dir.x) || dir.lengthSq() < 0.5) dir.copy(dIn);
    gates.push(keep(t.p.clone().addScaledVector(dir, t.r + (next ? 1.8 : 3))));
    prev = gates[gates.length - 1];
  });
  const D = (v) => [+v.x.toFixed(2), +(-v.z).toFixed(2)];
  const finish = gates.pop();
  return {
    start: {
      at: D(start),
      heading: Math.round(
        bearingOf(
          gates[0] ? gates[0].x - start.x : finish.x - start.x,
          gates[0] ? gates[0].z - start.z : finish.z - start.z,
        ),
      ),
    },
    checkpoints: gates.map((v) => ({ at: D(v) })),
    finish: { at: D(finish) },
    source: 'generated',
    best: [],
    stops: tour.map((t) => t.name),
  };
}

// ------------------------------------------------------------------ the demo course (one per site, deterministic)
// Finds a straight, clear, gently sloped 50 m lane on the site and lays out:
// log across (vault) · two low stumps (precision hops) · a big boulder (jump + mantle, then drop
// off it: roll) · checkpoint · a low branch across (slide / crawl under) · a long log along the
// lane (balance) · checkpoint · a small boulder (vault) · finish.
export const DEMO_LEN = 50;
export function demoCourse({ trunks, bounds, groundAt, prefer }) {
  const L = DEMO_LEN,
    inset = 12;
  let best = null;
  const cx0 = (bounds.x0 + bounds.x1) / 2,
    cz0 = (bounds.z0 + bounds.z1) / 2,
    W = bounds.x1 - bounds.x0,
    H = bounds.z1 - bounds.z0;
  for (let gx = -6; gx <= 6; gx++)
    for (let gz = -6; gz <= 6; gz++) {
      const cx = cx0 + (gx * W) / 14,
        cz = cz0 + (gz * H) / 14;
      for (let ai = 0; ai < 12; ai++) {
        const a = (ai * Math.PI) / 12,
          dx = Math.cos(a),
          dz = Math.sin(a);
        const x0 = cx - (dx * L) / 2,
          z0 = cz - (dz * L) / 2,
          x1 = cx + (dx * L) / 2,
          z1 = cz + (dz * L) / 2;
        if (
          Math.min(x0, x1) < bounds.x0 + inset ||
          Math.max(x0, x1) > bounds.x1 - inset ||
          Math.min(z0, z1) < bounds.z0 + inset ||
          Math.max(z0, z1) > bounds.z1 - inset
        )
          continue;
        let clear = 9;
        for (const t of trunks) {
          if (Math.abs(t.x - cx) > 35 || Math.abs(t.z - cz) > 35) continue; // more than 9 m from the lane: it cannot count (a forest has thousands)
          const u = clamp(((t.x - x0) * dx + (t.z - z0) * dz) / L, 0, 1),
            d = Math.hypot(t.x - (x0 + dx * u * L), t.z - (z0 + dz * u * L));
          clear = Math.min(clear, d);
        }
        let grade = 0,
          rough = 0,
          prevY = groundAt(x0, z0),
          prevG = 0;
        for (let k = 1; k <= 25; k++) {
          const u = k / 25,
            y = groundAt(x0 + dx * u * L, z0 + dz * u * L),
            gr = (y - prevY) / (L / 25);
          grade += Math.abs(gr);
          if (k > 1) rough += Math.abs(gr - prevG);
          prevY = y;
          prevG = gr;
        }
        grade /= 25;
        const toPref = prefer ? Math.hypot(cx - prefer.x, cz - prefer.z) : 0;
        const score = Math.min(clear, 6) * 2 - grade * 40 - rough * 2 - toPref * 0.02;
        if (!best || score > best.score) best = { score, x0, z0, dx, dz, clear, grade };
      }
    }
  if (!best) return null;
  const { x0, z0, dx, dz } = best,
    bear = bearingOf(dx, dz),
    across = +((bear + 90) % 180).toFixed(1),
    along = +(bear % 180).toFixed(1);
  const at = (s, off = 0) => [+(x0 + dx * s - dz * off).toFixed(2), +(-(z0 + dz * s + dx * off)).toFixed(2)];
  const obstacles = [
    { kind: 'log', at: at(8), params: { length: 4, diam: 0.5, heading: across } },
    { kind: 'stump', at: at(13), params: { h: 0.45, diam: 0.75 } },
    { kind: 'stump', at: at(15.4, 0.4), params: { h: 0.5, diam: 0.7 } },
    { kind: 'boulder', at: at(21), params: { h: 2.0 } },
    { kind: 'branch', at: at(29.5), params: { length: 4.5, h: 0.95, heading: across } },
    { kind: 'log', at: at(36.5), params: { length: 7, diam: 0.6, heading: along } },
    { kind: 'boulder', at: at(44), params: { h: 0.9 } },
  ].map((o) => ({ ...o, source: 'demo' }));
  const course = {
    start: { at: at(0), heading: Math.round(bear) },
    checkpoints: [{ at: at(25.5) }, { at: at(41) }],
    finish: { at: at(48.5) },
    source: 'demo',
    best: [],
  };
  return {
    obstacles,
    course,
    lane: { x0, z0, dx, dz, L, clear: +best.clear.toFixed(2), grade: +best.grade.toFixed(3) },
  };
}
