// The gibbon behind the animator seam (js/anim/interface.js), registered as 'gibbon': a GibbonBody (js/anim/gibbon-body.js)
// works out the pose from body.gib, the GibbonSink (js/anim/gibbon-sink.js) shows it in his coat.
//
//   makeAnimator('gibbon', group, { world, phone, say })      the page: loads its files by itself; nothing is drawn until they are there, and the old
//                                                             figure for good when they cannot be had
//   makeAnimator('gibbon', group, { world, assets: { rig } }) node: rig = gibbon.json; no picture
//   A.ready    a promise: true when he is there, false when not (A.trouble says why)
//
// Somebody else's gibbon: one animator per player, { other: true } (the small body), and instead of update() and draw()
//   A.updateFrom(g, { dt, t, sent })   once per frame with the newest record there is; t = the clock here, sent = the sender's clock when he made it (s). He is
//                                  drawn LATE (0.18 s) behind it, between the records that came, so lost and late ones do not shake him.
//   A.updateFrom(g, { dt, t })     without `sent` the record is taken as it is: once per record with the time since the last one, or once per frame with
//                                  one that the caller has made for this very moment: between(a, b, u). g = recordOf(body) of that player, plain numbers:
//     { pos: [x, y, z], yaw, gait: 0..5 (GAITS), up: [x, y, z], face: [x, y, z], hand: [h, h], foot: [h, h], next: null | [i, x, y, z, r, tx, ty, tz, in], way, crouch }
//     h = [x, y, z, r, tx, ty, tz] while it holds, else null. up, face, hand, foot, next, way and crouch may be missing: then he makes them up.
import * as THREE from 'three';
import { registerAnimator, makeAnimator } from './interface.js';
import { Rig } from './skeleton.js';
import { GibbonBody } from './gibbon-body.js';
import { follow } from './blend.js';
import { qrot } from './quat.js';
import { STATES } from '../move/common.js';
import { GIBBON } from '../move/gibbon-size.js';

export const GAITS = ['stand', 'walk', 'hang', 'brach', 'fly', 'climb'];
const BASE = new URL('../../assets/', import.meta.url),
  EYES = new Float64Array([0, 0.055, 0.075]),
  V = new Float64Array(3),
  TAU = Math.PI * 2;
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
const ANCHOR = {
    pelvis: ['hips'],
    chest: ['chest'],
    head: ['head'],
    lHand: ['lHand', 'palm'],
    rHand: ['rHand', 'palm'],
    lFoot: ['lFoot'],
    rFoot: ['rFoot'],
  },
  GUESS = { pelvis: 0.43, chest: 0.7, head: 0.9, eyes: 0.94, lHand: 0.9, rHand: 0.9, lFoot: 0.05, rFoot: 0.05 };
const r3 = (x) => Math.round(x * 1000) / 1000,
  xyz = (o) => (Array.isArray(o) ? { x: o[0], y: o[1], z: o[2] } : o);

// what a player has to tell the others of his gibbon, as small as it goes
export function recordOf(b) {
  const g = b.gib,
    h = (e) => (e.on ? [e.x, e.y, e.z, e.r, e.tx, e.ty, e.tz].map(r3) : null),
    v = (o) => [r3(o.x), r3(o.y), r3(o.z)],
    N = g.next;
  return {
    pos: v(b.pos),
    yaw: r3(b.yaw),
    gait: GAITS.indexOf(g.gait),
    up: v(g.up),
    face: v(g.face),
    hand: g.hand.map(h),
    foot: g.foot.map(h),
    next: N ? [N.i, N.x, N.y, N.z, N.r, N.tx, N.ty, N.tz, N.in].map(r3) : null,
    way: r3(g.way ?? b.yaw),
    crouch: r3(g.crouch || 0),
  };
}

// the record between two others, u = 0 at a .. 1 at b, span = the seconds from a to b: places and directions go evenly, what he holds changes with b
export function between(a, b, u, span = 0.05) {
  if (u <= 0 || a === b) return a;
  if (u >= 1) return b;
  const m = (p, q) => (p && q ? p.map((x, i) => x + (q[i] - x) * u) : p),
    turn = (p, q) => (p === undefined ? p : p + Math.atan2(Math.sin(q - p), Math.cos(q - p)) * u),
    N = a.next && [...a.next];
  if (N) N[8] = Math.max(0, N[8] - u * span);
  return {
    ...a,
    pos: m(a.pos, b.pos),
    yaw: turn(a.yaw, b.yaw),
    way: turn(a.way, b.way ?? a.way),
    up: m(a.up, b.up),
    face: m(a.face, b.face),
    next: N,
    crouch: (a.crouch || 0) + ((b.crouch || 0) - (a.crouch || 0)) * u,
  };
}
export const LATE = 0.18;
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
      if (Math.hypot(...this.off) > 1.5) this.off.fill(0);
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
    if (N) N[8] = Math.max(0, N[8] - dt);
    return { ...a.g, pos: a.g.pos.map((x, j) => x + (x - p.g.pos[j]) * s), next: N };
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
  (bodies[small] ||= import('./gibbon-sink.js').then((m) => m.loadGibbons(BASE, small).then((b) => ({ m, ...b })))); // once per page

export class GibbonAnimator {
  constructor(parent, { world = null, assets = null, phone = false, other = false, say = () => {} } = {}) {
    Object.assign(this, {
      world,
      parent,
      phone,
      alpha: 1,
      trouble: null,
      old: null,
      sink: null,
      head: true,
      P: null,
      legLength: GIBBON.leg.thigh + GIBBON.leg.shin,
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
    this.ready = Promise.all([get('character/gibbon.json'), loadBodies(phone || other)])
      .then(async ([rig, { m, main, small }]) => {
        if (this.gone) return false;
        this.equip(rig);
        this.small = small;
        this.Sink = m.GibbonSink;
        this.sink = new m.GibbonSink(this.rig, main, this.fig.group, { phone: phone || other });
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
        console.warn('the gibbon could not be loaded: ' + this.trouble);
        say('The gibbon could not be loaded, so you get the simple figure', 6000);
        this.old = makeAnimator('stylized', new THREE.Group());
        this.old.fig.group.visible = true;
        this.fig.group.add(this.old.fig.group);
        return false;
      });
  }
  // his shaders, before the first picture with him: worked out beside the running page, not while a frame waits
  async warm() {
    try {
      const { ctx } = await import('../ctx.js');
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
    this.P = new GibbonBody({ rig: this.rig, world: this.world });
  }

  update(b, o = {}, events = []) {
    this.at.copy(b.pos);
    if (this.old) return this.old.update(b, o, events);
    if (!this.P) {
      this.last = [b, o];
      return;
    }
    this.last = null;
    this.P.update(b, o);
    this.alpha = 1;
    this.dt = o.dt || 1 / 60;
    const e = this.point(this.rig.b.head, EYES, this.P.G);
    if (o.snap || !this.eye)
      this.eye = [
        { x: e.x - b.pos.x, v: 0 },
        { x: e.y - b.pos.y, v: 0 },
        { x: e.z - b.pos.z, v: 0 },
      ];
    ['x', 'y', 'z'].forEach((k, i) => {
      follow(this.eye[i], e[k] - b.pos[k], 14, this.dt);
      e[k] = b.pos[k] + this.eye[i].x;
    });
    this.eyes0 = o.snap || !this.eyes1 ? e : this.eyes1;
    this.eyes1 = e; // the view is calmer than the head
  }
  draw(alpha = 1) {
    if (this.old) return this.old.draw(alpha);
    if (!this.P) return;
    this.alpha = alpha;
    this.sink?.show(this.P.before, this.P.out, alpha, this.dt);
  }
  point(bone, local, G, out = new THREE.Vector3()) {
    V[0] = V[1] = V[2] = 0;
    if (local) qrot(V, 0, G.q, bone * 4, local, 0);
    return out.set(G.p[bone * 3] + V[0], G.p[bone * 3 + 1] + V[1], G.p[bone * 3 + 2] + V[2]);
  }
  anchor(name) {
    if (!(name in GUESS)) throw new Error(`no anchor "${name}"`);
    if (this.old) return this.old.anchor(name);
    if (!this.P || (!this.eyes1 && name === 'eyes')) return this.at.clone().add(new THREE.Vector3(0, GUESS[name], 0));
    if (name === 'eyes') return this.eyes0.clone().lerp(this.eyes1, this.alpha);
    const P = this.P,
      [role, palm] = ANCHOR[name],
      bone = this.rig.b[role],
      local = palm ? this.rig.palm : null,
      v = this.point(bone, local, P.G);
    if (this.alpha >= 1) return v;
    const G = (this.G0 ||= { q: new Float64Array(P.G.q.length), p: new Float64Array(P.G.p.length) });
    this.rig.fk(P.before, G);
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

  // ---------------------------------------------------------------- somebody else's gibbon
  updateFrom(g, o = {}) {
    if (!this.P) return;
    this.mine ||= new Puppet(this.world);
    if (o.sent !== undefined) {
      const T = (this.track ||= new Track());
      T.push(g, o.sent, o.t || 0);
      g = T.at(o.t || 0);
    }
    this.mine.move(this.P, g, o);
    this.alpha = 1;
    this.sink?.show(this.P.before, this.P.out, 1, Math.max(1e-3, o.dt || 1 / 60));
  }
  // a recorded run: only places, a state and which way he looked are known
  updateGhost(g, { dt, t }) {
    if (!this.P) return;
    if (!this.ghostP) {
      this.ghostP = new GibbonBody({ rig: this.rig, world: this.world });
      this.ghostMan = new Puppet(this.world);
      if (this.Sink) this.ghostSink = new this.Sink(this.rig, this.small, this.ghost.group, { ghost: true });
    }
    const st = STATES[g.code] || 'ground';
    this.ghostMan.move(
      this.ghostP,
      {
        pos: g.pos,
        yaw: g.yaw,
        gait:
          st === 'air'
            ? 'fly'
            : st === 'limb' || st === 'climb' || st === 'swing'
              ? ''
              : g.sp > 0.25
                ? 'walk'
                : 'stand',
      },
      { dt, t },
    );
    this.ghostSink?.show(this.ghostP.before, this.ghostP.out, 1, Math.max(1e-3, dt || 1 / 60));
  }
  dispose() {
    this.gone = true;
    this.sink?.dispose();
    this.ghostSink?.dispose();
    this.parent.remove(this.fig.group, this.ghost.group);
  }
}

// A body for the figure from what is known of it. What is missing is made up: speed and stride from the places, the holds from the branches near him
const NEAR = { l: null, w: 0, s: 0 };
class Puppet {
  constructor(world) {
    this.world = world;
    const h = () => ({ on: false, x: 0, y: 0, z: 0, r: 0.03, tx: 1, ty: 0, tz: 0, t: 9 });
    this.next = { i: 0, x: 0, y: 0, z: 0, r: 0.03, tx: 1, ty: 0, tz: 0, in: 0 };
    this.t = -1;
    this.side = 0;
    this.b = {
      told: true,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      yaw: 0,
      ph: 0,
      state: 'ground',
      gib: {
        gait: 'stand',
        up: { x: 0, y: 1, z: 0 },
        face: { x: 0, y: 0, z: 1 },
        hand: [h(), h()],
        foot: [h(), h()],
        next: null,
        arc: 0,
        pull: 0,
        drive: 0,
        crouch: 0,
        way: 0,
      },
    };
  }
  // told less often than 60 times a second, he goes there in steps of that size: his springs are made for them
  move(P, g, { dt = 1 / 60, t = 0 } = {}) {
    const n = Math.min(8, Math.max(1, Math.round(dt * 60))),
      p = xyz(g.pos),
      a = this.b.pos,
      x = a.x,
      y = a.y,
      z = a.z;
    if (n === 1 || this.t < 0 || t < this.t || Math.hypot(p.x - x, p.y - y, p.z - z) > 2) return this.step(P, g, dt, t);
    const N = g.next,
      left = N ? (Array.isArray(N) ? N[8] : N.in) : 0;
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      this.step(
        P,
        {
          ...g,
          pos: { x: x + (p.x - x) * u, y: y + (p.y - y) * u, z: z + (p.z - z) * u },
          ...(N
            ? { next: Array.isArray(N) ? [...N.slice(0, 8), left + dt * (1 - u)] : { ...N, in: left + dt * (1 - u) } }
            : {}),
        },
        dt / n,
        t - dt * (1 - u),
      );
    }
  }
  step(P, g, dt, t) {
    const b = this.b,
      G = b.gib,
      p = xyz(g.pos),
      far = this.t < 0 || t < this.t || Math.hypot(p.x - b.pos.x, p.y - b.pos.y, p.z - b.pos.z) > 2;
    if (far) b.vel.set(0, 0, 0);
    else if (dt > 0) {
      const k = 1 - Math.exp(-18 * dt),
        c = (v) => Math.max(-14, Math.min(14, v));
      b.vel.x += (c((p.x - b.pos.x) / dt) - b.vel.x) * k;
      b.vel.y += (c((p.y - b.pos.y) / dt) - b.vel.y) * k;
      b.vel.z += (c((p.z - b.pos.z) / dt) - b.vel.z) * k;
    }
    this.t = t;
    b.pos.set(p.x, p.y, p.z);
    b.yaw = g.yaw;
    const sp = Math.hypot(b.vel.x, b.vel.z);
    b.ph = (b.ph + (sp * dt * Math.PI) / (0.28 + 0.1 * sp)) % (TAU * 64);
    G.way = g.way ?? g.yaw;
    G.crouch = g.crouch || 0;
    const gait = typeof g.gait === 'number' ? GAITS[g.gait] : g.gait;
    for (const [to, from] of [
      [G.hand, g.hand],
      [G.foot, g.foot],
    ])
      for (let i = 0; i < 2; i++) {
        const e = to[i],
          f = from?.[i];
        e.t += dt;
        if (f && f.on !== false) {
          const a = Array.isArray(f) ? f : [f.x, f.y, f.z, f.r, f.tx, f.ty, f.tz];
          if (!e.on) e.t = 0;
          e.on = true;
          [e.x, e.y, e.z] = a;
          e.r = a[3] ?? 0.03;
          e.tx = a[4] ?? 1;
          e.ty = a[5] ?? 0;
          e.tz = a[6] ?? 0;
        } else if (from && e.on) {
          e.on = false;
          e.t = 0;
        }
      }
    G.gait = gait || 'fly';
    if (!gait) this.guess(G, b);
    else if (!g.hand && gait !== 'brach' && gait !== 'hang') for (const e of G.hand) e.on = false;
    if (!g.foot) for (const e of G.foot) e.on = false;
    b.state =
      G.gait === 'stand' || G.gait === 'walk'
        ? G.foot[0].on || G.foot[1].on
          ? 'limb'
          : 'ground'
        : G.gait === 'fly'
          ? 'air'
          : 'limb';
    const N = g.next;
    if (N) {
      const n = this.next;
      if (Array.isArray(N)) [n.i, n.x, n.y, n.z, n.r, n.tx, n.ty, n.tz, n.in] = N;
      else Object.assign(n, N);
      G.next = n;
    } else G.next = null;
    const on = G.hand[0].on && G.hand[1].on ? null : G.hand.find((e) => e.on),
      sx = Math.sin(G.way),
      cz = Math.cos(G.way);
    G.arc = on ? Math.max(-1, Math.min(1, ((p.x - on.x) * sx + (p.z - on.z) * cz) / 0.62)) : 0;
    const set = (o, x, y, z) => {
      const n = Math.hypot(x, y, z) || 1;
      o.x = x / n;
      o.y = y / n;
      o.z = z / n;
    };
    if (g.up) {
      const u = xyz(g.up);
      set(G.up, u.x, u.y, u.z);
    } else {
      const k = far ? 1 : 1 - Math.exp(-12 * dt),
        u = G.up,
        hip = p.y + GIBBON.hip;
      let x = sx * 0.06,
        y = 1,
        z = cz * 0.06;
      if (on && G.gait !== 'climb') {
        x = on.x - p.x;
        y = Math.max(0.1, on.y - hip);
        z = on.z - p.z;
        const n = Math.hypot(x, y, z);
        x /= n;
        y /= n;
        z /= n;
      }
      set(u, u.x + (x - u.x) * k, u.y + (y - u.y) * k, u.z + (z - u.z) * k);
    }
    if (g.face) {
      const f = xyz(g.face);
      set(G.face, f.x, f.y, f.z);
    } else {
      const turn = on && G.gait === 'brach' ? (on === G.hand[1] ? -1 : 1) * 1.1 * G.arc : 0,
        a = G.way + turn,
        u = G.up;
      let x = Math.sin(a),
        z = Math.cos(a);
      const d = x * u.x + z * u.z;
      set(G.face, x - d * u.x, -d * u.y, z - d * u.z);
    }
    P.update(b, { dt, t, snap: far });
  }
  // he is on wood and nobody says which: the branch a hand would have now; he keeps it while it is in reach and passes on to the other hand
  guess(G, b) {
    const L = this.world?.limbs,
      x = b.pos.x,
      y = b.pos.y + GIBBON.hip,
      z = b.pos.z,
      v = Math.hypot(b.vel.x, b.vel.z),
      H = G.hand,
      held = H.find((e) => e.on),
      back = held && (held.x - x) * b.vel.x + (held.z - z) * b.vel.z < -0.25 * v,
      gone = held && Math.hypot(held.x - x, held.y - y, held.z - z) > GIBBON.reach + GIBBON.trunk - 0.04;
    G.gait = held && !gone ? (v > 0.5 ? 'brach' : 'hang') : 'fly';
    if (held && !gone && !(back && v > 0.8)) return;
    if (!L) {
      if (gone) held.on = false;
      return;
    }
    const ax = x + b.vel.x * 0.12,
      az = z + b.vel.z * 0.12;
    NEAR.l = null;
    NEAR.w = 1e9;
    L.near(ax, y + 0.8, az, 0.75, (l, o) => {
      if (o.y < y + 0.25 || (held && Math.hypot(o.x - held.x, o.y - held.y, o.z - held.z) < 0.35)) return;
      const far = Math.hypot(o.x - x, o.y - y, o.z - z),
        w = Math.abs(far - 0.95) - (0.3 * ((o.x - x) * b.vel.x + (o.z - z) * b.vel.z)) / (v + 0.5);
      if (far < 1.05 && w < NEAR.w) {
        NEAR.w = w;
        NEAR.l = l;
        NEAR.s = o.s;
      }
    });
    if (!NEAR.l) {
      if (gone) {
        held.on = false;
        held.t = 0;
      }
      return;
    }
    const i = held ? 1 - H.indexOf(held) : this.side,
      e = H[i];
    if (held) {
      held.on = false;
      held.t = 0;
    }
    L.at(NEAR.l, NEAR.s, e);
    e.on = true;
    e.t = 0;
    this.side = 1 - i;
    G.gait = v > 0.5 ? 'brach' : 'hang';
  }
}
registerAnimator('gibbon', (parent, opts) => new GibbonAnimator(parent, opts));
