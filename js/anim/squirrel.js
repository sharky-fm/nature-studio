// The squirrel behind the animator seam (js/anim/interface.js), registered as 'squirrel': a SquirrelBody (js/anim/squirrel-body.js)
// works out the pose from body.sq (swarm/squirrel/CONTRACT.md) on the bark, the SquirrelSink (js/anim/squirrel-sink.js) shows it in his fur.
//
//   makeAnimator('squirrel', group, { bark, tree, world, phone, say })   tree: what openCloseTree gave: then sun and shade on him are those on its bark.   the page: loads its files by itself; nothing is drawn until they are there, and the old figure for good when they cannot be had
//   makeAnimator('squirrel', group, { bark, assets: { rig } })     node: rig = squirrel.json; no picture
//   A.setBark(bark)   the Bark of the close tree he runs on (or it is world.bark);   without one he stands on a plane, or on world.support when b.state is 'ground'
//   A.ready           a promise: true when he is there, false when not (A.trouble says why)
//   A.joints() and A.anchor(name) as the seam asks; anchors also 'nose' 'tail' (its middle)
//
// Somebody else's squirrel: one animator per player, { other: true } (the small body), and instead of update() and draw()
//   A.updateFrom(g, { dt, t, sent })   once per frame with the newest record there is; t = the clock here, sent = the sender's clock when he made it (s). He is drawn LATE (0.18 s)
//                                  behind it, between the records that came, so lost and late ones do not shake him.
//   A.updateFrom(g, { dt, t })     without `sent` the record is taken as it is. g = recordOf(body) of that player, plain numbers:
//     { pos: [x, y, z], yaw, gait: 0..9 (GAITS), up: [x, y, z], face: [x, y, z], phase, stride, speed, girth, alert, next: null | [x, y, z, nx, ny, nz, in], wood: 1 | 0 }
//     everything but pos, yaw and gait may be missing: then he makes it up. His steps are worked out here, on the same tree when it is there (setBark).
import * as THREE from 'three';
import { registerAnimator, makeAnimator } from './interface.js';
import { Rig } from './skeleton.js';
import { SquirrelBody } from './squirrel-body.js';
import { follow } from './blend.js';
import { qrot } from './quat.js';
import { STATES } from '../move/common.js';
import { SQUIRREL } from '../move/squirrel-size.js';

export const GAITS = ['sit', 'cling', 'walk', 'trot', 'bound', 'leap', 'land', 'swing', 'fall'];
const BASE = new URL('../../assets/', import.meta.url),
  V = new Float64Array(3);
const ROLE_OF = {
  pelvis: 'hips',
  chest: 'chest',
  neck: 'neck',
  head: 'head',
  lSh: 'lUpperArm',
  lEl: 'lForeArm',
  lHa: 'lHand',
  lHip: 'lThigh',
  lKn: 'lShin',
  lFt: 'lFoot',
  rSh: 'rUpperArm',
  rEl: 'rForeArm',
  rHa: 'rHand',
  rHip: 'rThigh',
  rKn: 'rShin',
  rFt: 'rFoot',
};
const GUESS = {
  pelvis: 0.05,
  chest: 0.05,
  head: 0.07,
  eyes: 0.075,
  nose: 0.065,
  tail: 0.06,
  lHand: 0.01,
  rHand: 0.01,
  lFoot: 0.01,
  rFoot: 0.01,
};
const r4 = (x) => Math.round(x * 1e4) / 1e4,
  r2 = (x) => Math.round(x * 100) / 100,
  xyz = (o) => (Array.isArray(o) ? { x: o[0], y: o[1], z: o[2] } : o),
  clamp = THREE.MathUtils.clamp;

// what a player has to tell the others of his squirrel, as small as it goes
export function recordOf(b) {
  const g = b.sq,
    v = (o) => [r4(o.x), r4(o.y), r4(o.z)],
    d = (o) => [r2(o.x), r2(o.y), r2(o.z)],
    N = g.next;
  return {
    pos: v(b.pos),
    yaw: r2(b.yaw),
    gait: Math.max(0, GAITS.indexOf(g.gait)),
    up: d(g.up),
    face: d(g.face),
    phase: r2(g.phase || 0),
    stride: r2(g.stride || 0.2),
    speed: r2(g.speed || 0),
    girth: r4(g.girth ?? 1),
    alert: r2(g.alert || 0),
    next: N ? [...v(N), ...d({ x: N.nx, y: N.ny, z: N.nz }), r2(N.in)] : null,
    wood: b.state === 'ground' ? 0 : 1,
  };
}
// the record between two others, u = 0 at a .. 1 at b, span = the seconds from a to b: places and directions go evenly, the gait changes with b
export function between(a, b, u, span = 0.05) {
  if (u <= 0 || a === b) return a;
  if (u >= 1) return b;
  const m = (p, q) => (p && q ? p.map((x, i) => x + (q[i] - x) * u) : p),
    n = (p, q) => (p === undefined || q === undefined ? p : p + (q - p) * u),
    N = a.next && [...a.next];
  if (N) N[6] = Math.max(0, N[6] - u * span);
  let up = a.phase;
  if (a.phase !== undefined && b.phase !== undefined) {
    const turns = Math.round(((a.speed || 0) / Math.max(0.05, a.stride || 0.2)) * span - (b.phase - a.phase));
    up = (a.phase + (b.phase + turns - a.phase) * u) % 1;
  } // whole strides may lie between two records
  return {
    ...a,
    pos: m(a.pos, b.pos),
    yaw: a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * u,
    up: m(a.up, b.up),
    face: m(a.face, b.face),
    phase: up,
    stride: n(a.stride, b.stride),
    speed: n(a.speed, b.speed),
    girth: n(a.girth, b.girth),
    alert: n(a.alert, b.alert),
    next: N,
  };
}
export const LATE = 0.18,
  GONE = 1.0; // s: so far behind his records he is drawn; so long without a new one he is taken away, and comes in again where the next one puts him
// is everything in it a number that can be one? One bad record must not stay in him
const sound = (g) =>
  !!g &&
  ok3(g.pos) &&
  Number.isFinite(g.yaw ?? 0) &&
  (g.up == null || ok3(g.up)) &&
  (g.face == null || ok3(g.face)) &&
  ['phase', 'stride', 'speed', 'girth', 'alert', 'gait'].every((k) => g[k] == null || Number.isFinite(g[k])) &&
  (g.next == null || (g.next.length === 7 && g.next.every(Number.isFinite)));
const ok3 = (p) =>
  !!p && (Array.isArray(p) ? p.length === 3 && p.every(Number.isFinite) : [p.x, p.y, p.z].every(Number.isFinite));
// the last second of records of one player, by the sender's clock; at(t) → how he was LATE seconds ago. The fastest message says how far apart the two clocks are
class Track {
  constructor() {
    this.list = [];
    this.apart = Infinity;
    this.off = [0, 0, 0];
    this.t = 0;
  }
  push(g, sent, t) {
    const L = this.list,
      last = L[L.length - 1];
    if (last && sent <= last.sent) {
      if (sent > last.sent - 3) return;
      L.length = 0;
      this.apart = Infinity;
    }
    const was = L.length ? this.raw(t).pos : null;
    this.apart = Math.min(this.apart + 0.002, t - sent);
    L.push({ g, sent });
    while (L.length > 2 && L[0].sent < sent - 1) L.shift();
    if (was) {
      const p = this.raw(t).pos;
      this.off.forEach((x, j) => {
        this.off[j] = x + was[j] - p[j];
      });
      if (Math.hypot(...this.off) > 0.5) this.off.fill(0);
    }
  } // what the new record corrects goes in softly
  at(t) {
    const k = Math.exp(-9 * Math.max(0, Math.min(0.1, t - this.t))),
      g = this.raw(t);
    this.t = t;
    this.off.forEach((x, j) => {
      this.off[j] = x * k;
    });
    return { ...g, pos: g.pos.map((x, j) => x + this.off[j]) };
  }
  raw(t) {
    const L = this.list,
      w = t - this.apart - LATE;
    let i = L.length - 1;
    while (i > 0 && L[i].sent > w) i--;
    const a = L[i],
      b = L[i + 1];
    return b
      ? between(a.g, b.g, (w - a.sent) / (b.sent - a.sent), b.sent - a.sent)
      : i && w > a.sent
        ? this.on(L[i - 1], a, Math.min(0.2, w - a.sent))
        : a.g;
  }
  on(p, a, dt) {
    const s = dt / Math.max(0.03, a.sent - p.sent),
      N = a.g.next && [...a.g.next];
    if (N) N[6] = Math.max(0, N[6] - dt);
    return {
      ...a.g,
      pos: a.g.pos.map((x, j) => x + (x - p.g.pos[j]) * s),
      next: N,
      phase:
        a.g.phase === undefined
          ? undefined
          : (a.g.phase + ((a.g.speed || 0) / Math.max(0.05, a.g.stride || 0.2)) * dt) % 1,
    };
  } // nothing newer has come: on as he went, for a fifth of a second
}

const files = {};
const get = (path) =>
  (files[path] ||= fetch(new URL(path, BASE)).then((r) => {
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r.json();
  }));
const bodies = {};
const loadBodies = (small) =>
  (bodies[small] ||= import('./squirrel-sink.js').then((m) => m.loadSquirrels(BASE, small).then((b) => ({ m, ...b })))); // once per page

export class SquirrelAnimator {
  constructor(
    parent,
    { world = null, bark = null, tree = null, assets = null, phone = false, other = false, say = () => {} } = {},
  ) {
    Object.assign(this, {
      world,
      bark,
      parent,
      phone,
      other,
      time: 1, // how fast his clock runs beside the one update() is given
      alpha: 1,
      trouble: null,
      old: null,
      sink: null,
      head: true,
      P: null,
      legLength: SQUIRREL.leg.thigh + SQUIRREL.leg.shin,
      at: new THREE.Vector3(),
      dt: 1 / 60,
      gone: false,
    });
    this.fig = { group: new THREE.Group() };
    this.ghost = { group: new THREE.Group() };
    for (const f of [this.fig, this.ghost]) {
      f.group.visible = false;
      parent.add(f.group);
    }
    if (other) this.fig.group.visible = true;
    if (assets) {
      this.equip(assets.rig);
      this.ready = Promise.resolve(true);
      return;
    }
    this.ready = Promise.all([get('character/squirrel.json'), loadBodies(phone || other)])
      .then(async ([rig, { m, main, small }]) => {
        if (this.gone) return false;
        this.equip(rig);
        this.small = small;
        this.Sink = m.SquirrelSink;
        this.sink = new m.SquirrelSink(this.rig, main, this.fig.group, { phone: phone || other, tree });
        this.sink.showHead(this.head);
        await this.warm();
        if (this.gone) return false;
        if (this.last) {
          this.update(this.last[0], { ...this.last[1], snap: true });
          this.draw(1);
        }
        return true;
      })
      .catch((e) => {
        this.trouble = e.message || String(e);
        console.warn('the squirrel could not be loaded: ' + this.trouble);
        say('The squirrel could not be loaded, so you get the simple figure', 6000);
        this.old = makeAnimator('stylized', new THREE.Group());
        this.old.fig.group.visible = true;
        this.old.fig.group.scale.setScalar(0.12);
        this.fig.group.add(this.old.fig.group);
        return false;
      });
  }
  // his shaders, before the first picture with him: worked out beside the running page, not while a frame waits
  async warm() {
    try {
      const { ctx } = await import('../ctx.js');
      if (!this.other) this.camera = ctx.camera;
      if (ctx.renderer?.compileAsync)
        await Promise.race([
          ctx.renderer.compileAsync(this.fig.group, ctx.camera, ctx.scene),
          new Promise((f) => setTimeout(f, 3500)),
        ]);
    } catch {
      /* then with the first picture */
    }
  }
  equip(json) {
    this.rig = new Rig(json);
    this.P = new SquirrelBody({ rig: this.rig, world: this.world, bark: this.bark || this.world?.bark || null });
    this.J = json;
  }
  setBark(bark) {
    this.bark = bark;
    this.P?.setBark(bark);
    this.ghostP?.setBark(bark);
  }

  update(b, o = {}, events = []) {
    this.at.copy(b.pos);
    if (this.old) return this.old.update(b, o, events);
    if (!this.P) {
      this.last = [b, o];
      return;
    }
    this.last = null;
    if (this.time !== 1) o = { ...o, dt: (o.dt || 1 / 60) * this.time }; // his own clock (TIME in js/move/squirrel-tune.js)
    if (!this.bark && this.world?.bark && this.P.skin.bark !== this.world.bark) this.P.setBark(this.world.bark);
    this.P.update(b, this.camera && o.eye === undefined ? { ...o, eye: this.camera.position } : o, events);
    this.alpha = 1;
    this.dt = o.dt || 1 / 60;
    this.calmEyes(b, o);
  }
  calmEyes(b, o) {
    const e = this.point(
      this.rig.b.head,
      this.J.eyeInHead.map((x, i) => (i ? x : 0)),
      this.P.G,
    );
    if (o.snap || !this.eye) this.eye = ['x', 'y', 'z'].map((k) => ({ x: e[k] - b.pos[k], v: 0 }));
    ['x', 'y', 'z'].forEach((k, i) => {
      follow(this.eye[i], e[k] - b.pos[k], 14, this.dt);
      e[k] = b.pos[k] + this.eye[i].x;
    });
    this.eyes0 = o.snap || !this.eyes1 ? e : this.eyes1;
    this.eyes1 = e;
  } // the view is calmer than the head
  draw(alpha = 1) {
    if (this.old) return this.old.draw(alpha);
    if (!this.P) return;
    this.alpha = alpha;
    if (this.sink) {
      this.sink.show(this.P.before, this.P.out, alpha, this.dt);
      this.sink.acorn(this.P.acorn);
    }
  }
  point(bone, local, G, out = new THREE.Vector3()) {
    V[0] = V[1] = V[2] = 0;
    if (local) qrot(V, 0, G.q, bone * 4, local, 0);
    return out.set(G.p[bone * 3] + V[0], G.p[bone * 3 + 1] + V[1], G.p[bone * 3 + 2] + V[2]);
  }
  anchor(name) {
    if (!(name in GUESS)) throw new Error(`no anchor "${name}"`);
    if (this.old) return this.old.anchor(name === 'nose' ? 'head' : name === 'tail' ? 'pelvis' : name);
    if (!this.P || (!this.eyes1 && name === 'eyes')) return this.at.clone().add(new THREE.Vector3(0, GUESS[name], 0));
    if (name === 'eyes') return this.eyes0.clone().lerp(this.eyes1, this.alpha);
    const P = this.P,
      b = this.rig.b,
      [bone, local] = {
        pelvis: [b.hips],
        chest: [b.chest],
        head: [b.head],
        nose: [b.head, this.J.noseInHead],
        tail: [b.tail6],
        lHand: [b.lHand, this.rig.palm],
        rHand: [b.rHand, this.rig.palm],
        lFoot: [b.lFoot, this.rig.ball],
        rFoot: [b.rFoot, this.rig.ball],
      }[name],
      v = this.point(bone, local, P.G);
    if (this.alpha >= 1) return v;
    const G = (this.G0 ||= { q: new Float64Array(P.G.q.length), p: new Float64Array(P.G.p.length) });
    this.rig.fk(P.before, G, P.all);
    return v.lerp(this.point(bone, local, G), 1 - this.alpha);
  }
  joints() {
    if (this.old) return this.old.joints();
    const o = {};
    if (!this.P) return o;
    const G = this.P.G,
      b = this.rig.b;
    for (const [k, role] of Object.entries(ROLE_OF)) o[k] = this.point(b[role], null, G);
    for (const s of ['l', 'r']) {
      o[s + 'Heel'] = this.point(b[s + 'Foot'], this.rig.heel, G);
      o[s + 'Ball'] = this.point(b[s + 'Foot'], this.rig.ball, G);
    }
    return o;
  }
  firstPerson(on) {
    this.head = !on;
    this.sink?.showHead(!on);
    if (this.old) this.fig.group.visible = !on;
  }

  // what this player tells the others (js/net/pose-code.js)
  record(b) {
    return recordOf(b);
  }

  // ---------------------------------------------------------------- somebody else's squirrel
  updateFrom(g, o = {}) {
    if (!this.P) return;
    const t = o.t || 0,
      good = sound(g) && (o.sent === undefined || Number.isFinite(o.sent));
    this.mine ||= new Puppet();
    let snap = false;
    if (o.sent !== undefined) {
      if (good && o.sent !== this.sent) {
        if (this.heard !== undefined && t - this.heard > GONE) {
          this.track = null;
          snap = true;
        }
        this.sent = o.sent;
        this.heard = t;
      }
      if (this.heard === undefined) return;
      const T = (this.track ||= new Track());
      if (good) T.push(g, o.sent, t);
      g = T.at(t);
    } else if (!good) return;
    this.here = snap
      ? 0
      : clamp(
          (this.here ?? 1) + ((o.sent !== undefined && t - this.heard > GONE ? -1 : 1) * (o.dt || 1 / 60)) / 0.2,
          0,
          1,
        );
    if (this.sink) this.sink.root.scale.setScalar(Math.max(1e-3, this.here));
    if (snap) this.mine = new Puppet();
    this.mine.move(this.P, g, o);
    if (!Number.isFinite(this.P.G.p[3])) {
      this.P.reset();
      this.mine = new Puppet();
      this.mine.move(this.P, g, o);
    }
    this.alpha = 1;
    if (this.sink) {
      this.sink.show(this.P.before, this.P.out, 1, Math.max(1e-3, o.dt || 1 / 60));
      this.sink.acorn(this.P.acorn);
    }
  }
  // a recorded run: only places, a state and which way he looked are known
  updateGhost(g, { dt, t }) {
    if (!this.P || !ok3(g?.pos)) return;
    if (!this.ghostP) {
      this.ghostP = new SquirrelBody({ rig: this.rig, world: this.world, bark: this.P.skin.bark });
      this.ghostMan = new Puppet();
      if (this.Sink) this.ghostSink = new this.Sink(this.rig, this.small, this.ghost.group, { ghost: true });
    }
    const st = typeof g.state === 'string' ? g.state : STATES[g.code] || 'ground';
    this.ghostMan.move(this.ghostP, { pos: g.pos, yaw: g.yaw, state: st, wood: st === 'ground' ? 0 : 1 }, { dt, t });
    this.ghostSink?.show(this.ghostP.before, this.ghostP.out, 1, Math.max(1e-3, dt || 1 / 60));
  }
  dispose() {
    this.gone = true;
    this.sink?.dispose();
    this.ghostSink?.dispose();
    this.parent.remove(this.fig.group, this.ghost.group);
  }
}

// A body for the figure from what is known of it. What is missing is made up: up from the bark (or the sky), the way he faces from the way he goes, the gait and the stride from his speed
export class Puppet {
  constructor() {
    this.t = -1;
    this.next = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, limb: 0, r: 0.03, in: 0 };
    this.b = {
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      yaw: 0,
      state: 'bark',
      sq: {
        gait: 'cling',
        up: { x: 0, y: 1, z: 0 },
        face: { x: 0, y: 0, z: 1 },
        phase: 0,
        stride: 0.2,
        speed: 0,
        turn: 0,
        bend: 0,
        foot: null,
        next: null,
        girth: 1,
        sag: 0,
        alert: 0,
        look: null,
      },
    };
    this.still = 0;
    this.at = new Float64Array(3);
    this.n = new Float64Array(3);
  }
  // told less often than 60 times a second, he goes there in steps of that size: his springs are made for them
  move(P, g, { dt = 1 / 60, t = 0 } = {}) {
    const n = Math.min(8, Math.max(1, Math.round(dt * 60))),
      p = xyz(g.pos),
      a = this.b.pos,
      x = a.x,
      y = a.y,
      z = a.z;
    if (n === 1 || this.t < 0 || t < this.t || Math.hypot(p.x - x, p.y - y, p.z - z) > 1) return this.step(P, g, dt, t);
    const ph = this.b.sq.phase,
      turns =
        g.phase === undefined
          ? 0
          : Math.round(((g.speed || 0) / Math.max(0.05, g.stride || 0.2)) * dt - (g.phase - ph));
    for (let k = 1; k <= n; k++) {
      const u = k / n,
        N = g.next && [...g.next];
      if (N) N[6] += dt * (1 - u);
      this.step(
        P,
        {
          ...g,
          pos: { x: x + (p.x - x) * u, y: y + (p.y - y) * u, z: z + (p.z - z) * u },
          phase: g.phase === undefined ? undefined : (((ph + (g.phase + turns - ph) * u) % 1) + 1) % 1,
          next: N,
        },
        dt / n,
        t - dt * (1 - u),
      );
    }
  }
  step(P, g, dt, t) {
    const b = this.b,
      q = b.sq,
      p = xyz(g.pos),
      far = this.t < 0 || t < this.t || Math.hypot(p.x - b.pos.x, p.y - b.pos.y, p.z - b.pos.z) > 1;
    if (far) b.vel.set(0, 0, 0);
    else if (dt > 0) {
      const k = 1 - Math.exp(-16 * dt),
        c = (v) => clamp(v, -12, 12);
      b.vel.x += (c((p.x - b.pos.x) / dt) - b.vel.x) * k;
      b.vel.y += (c((p.y - b.pos.y) / dt) - b.vel.y) * k;
      b.vel.z += (c((p.z - b.pos.z) / dt) - b.vel.z) * k;
    }
    this.t = t;
    b.pos.set(p.x, p.y, p.z);
    b.yaw = g.yaw || 0;
    const sp = b.vel.length(),
      air = g.state ? g.state === 'air' : g.gait === 5 || g.gait === 8;
    b.state = air ? 'air' : g.wood === 0 ? 'ground' : 'bark';
    q.speed = g.speed ?? (air ? 0 : sp);
    q.alert = g.alert || 0;
    q.girth = g.girth ?? 0.15;
    const k = far ? 1 : 1 - Math.exp(-14 * dt),
      to = (o, x, y, z) => {
        o.x += (x - o.x) * k;
        o.y += (y - o.y) * k;
        o.z += (z - o.z) * k;
        const n = Math.hypot(o.x, o.y, o.z) || 1;
        o.x /= n;
        o.y /= n;
        o.z /= n;
      };
    if (g.up) {
      const u = xyz(g.up);
      to(q.up, u.x, u.y, u.z);
    } else if (air) to(q.up, 0, 1, 0);
    else {
      P.skin.earth = g.wood === 0;
      V[0] = p.x;
      V[1] = p.y;
      V[2] = p.z;
      P.skin.out.set([q.up.x, q.up.y, q.up.z]);
      P.skin.base.set(V);
      P.skin.at(V, this.at, this.n);
      if (!P.skin.bark && b.state === 'bark') to(q.up, 0, 1, 0);
      else to(q.up, this.n[0], this.n[1], this.n[2]);
      if (g.girth === undefined && P.skin.bark && b.state === 'bark') q.girth = P.skin.o.r;
    }
    if (g.face) {
      const f = xyz(g.face);
      to(q.face, f.x, f.y, f.z);
    } else if (sp > 0.12) to(q.face, b.vel.x / sp, b.vel.y / sp, b.vel.z / sp);
    else if (far) to(q.face, Math.sin(b.yaw), 0, Math.cos(b.yaw));
    else to(q.face, q.face.x, q.face.y, q.face.z);
    const d = q.face.x * q.up.x + q.face.y * q.up.y + q.face.z * q.up.z;
    if (Math.abs(d) > 0.97) to(q.face, Math.sin(b.yaw), 0.01, Math.cos(b.yaw));
    this.still = sp < 0.06 && !air ? this.still + dt : 0;
    const was = q.gait;
    q.gait =
      g.gait !== undefined
        ? GAITS[g.gait] || 'cling'
        : air
          ? g.next || sp > 1
            ? 'leap'
            : 'fall'
          : was === 'leap' || (was === 'land' && this.landT > 0)
            ? 'land'
            : sp < 0.06
              ? this.still > 1.5 && q.up.y > 0.8
                ? 'sit'
                : 'cling'
              : sp < 0.5
                ? 'walk'
                : sp < 1.0
                  ? 'trot'
                  : 'bound';
    if (q.gait === 'land' && was !== 'land') this.landT = 0.22;
    else this.landT = (this.landT || 0) - dt;
    q.stride =
      g.stride ??
      (q.gait === 'walk' ? 0.07 + 0.12 * sp : q.gait === 'trot' ? 0.14 + 0.08 * sp : clamp(0.16 + 0.13 * sp, 0.2, 0.9));
    q.phase = g.phase ?? (q.phase + (q.speed * dt) / q.stride) % 1;
    const N = g.next;
    if (N) {
      const n = this.next;
      [n.x, n.y, n.z, n.nx, n.ny, n.nz, n.in] = N;
      q.next = n;
    } else q.next = null;
    P.update(b, { dt, t, snap: far }, []);
  }
}
registerAnimator('squirrel', (parent, opts) => new SquirrelAnimator(parent, opts));
