// The realistic athlete behind the animator seam (js/anim/interface.js), registered as 'athlete': a Performer works out the
// pose from the captured clips, the Sink shows it as a clothed, skinned body.
//
//   makeAnimator('athlete', group, { world })                    the page: loads its files by itself; until they are there, and for
//                                                                 good when they cannot be had, the old figure stands in for it
//   makeAnimator('athlete', group, { world, assets })            node: assets = { rig: athlete.json, clips: Uint8Array of the GLB, clipsJson,
//                                                                 more: { glb, json } of m2m-clips (optional) }; no picture
//   A.ready   a promise: true when the athlete is there, false when the old figure stays (A.trouble says why)
import * as THREE from 'three';
import { registerAnimator, makeAnimator } from './interface.js';
import { Rig } from './skeleton.js';
import { ClipSet } from './clips.js';
import { Performer } from './performer.js';
import { ghostSkin } from './climb-pose.js';
import { follow } from './blend.js';
import { qrot } from './quat.js';
import { STATES } from '../move/common.js';

const bodies = new Map(); // the two files of the body, read once per page
const bodiesFor = (m, phone) => bodies.get(phone) || bodies.set(phone, m.loadBodies(BASE, phone)).get(phone);
const BASE = new URL('../../assets/', import.meta.url),
  EYES = new Float64Array([0, 0.065, 0.105]),
  V = new Float64Array(3),
  W = new Float64Array(3),
  V3 = new THREE.Vector3(); // EYES: from the head bone, in its axes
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
};

// what a way to move hangs on the drawn body (js/anim/blade-look.js: skates): fetched when somebody moves that way, he or another player
let extras = null,
  asked = null;
let chute = null,
  chuteAsked = null,
  suit = null,
  suitAsked = null;
const wear = (sink, P) => {
  const st = P.b?.state;
  if (sink && ((st === 'skydive' && P.b.trick?.suit) || sink.suit)) {
    if (suit) suit.dress(sink, P);
    else suitAsked ||= import('./suit-look.js').then((m) => (suit = m)); // the wingsuit's cloth (js/move/wingsuit.js)
  }
  if (sink && (st === 'chute' || sink.canopy)) {
    if (chute) chute.dress(sink, P);
    else chuteAsked ||= import('./chute-look.js').then((m) => (chute = m)); // the parachute's canopy and lines
  } else if (!chute && (st === 'skydive' || (st === 'air' && P.b.vel.y < -6)))
    chuteAsked ||= import('./chute-look.js').then((m) => (chute = m)); // fetched while he falls, ready before he pulls
  if (!sink || (P.key !== 'blade' && !sink.skates && !P.b?.skate && !P.b?.trick?.skates)) return;
  if (extras) extras.dress(sink, P);
  else asked ||= import('./blade-look.js').then((m) => (extras = m));
};
const get = async (path, how) => {
  const r = await fetch(new URL(path, BASE));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r[how]();
};
let loading = null; // once per page
const loadAssets = () =>
  (loading ||= Promise.all([
    get('character/athlete.json', 'json'),
    get('anim/athlete-clips.glb', 'arrayBuffer'),
    get('anim/clips.json', 'json'),
  ]).then(([rig, clips, clipsJson]) => ({ rig, clips: new Uint8Array(clips), clipsJson })));
// Mesh2Motion's moves (CC0, tools/anim/make_m2m.py): ropes, the wire, swimming strokes, falls, flips. Fetched after the athlete stands
// there; whoever uses one of them asks clips.has(name) and does what it did before until they are there
let more = null;
export const loadMoreClips = () =>
  (more ||=
    globalThis.location && new URLSearchParams(location.search).get('m2m') === '0'
      ? Promise.resolve(null) // ?m2m=0: without them, as before (pictures before and after)
      : Promise.all([get('anim/m2m-clips.glb', 'arrayBuffer'), get('anim/m2m-clips.json', 'json')])
          .then(([glb, json]) => ({ glb: new Uint8Array(glb), json }))
          .catch((e) => {
            console.warn('the extra moves could not be loaded: ' + (e.message || e));
            return null;
          }));

export class AthleteAnimator {
  constructor(parent, { world = null, assets = null, phone = false, ghost = true, say = () => {} } = {}) {
    // ghost: 'person' = drawn like him, not as a ghost: another player (js/net/together.js)
    this.world = world;
    this.parent = parent;
    this.phone = phone;
    this.alpha = 1;
    this.snapNext = true;
    this.trouble = null;
    this.old = null;
    this.sink = null;
    this.head = true;
    this.fig = { group: new THREE.Group() };
    this.ghost = { group: new THREE.Group() };
    for (const f of [this.fig, this.ghost]) {
      f.group.visible = false;
      parent.add(f.group);
    }
    if (assets) {
      this.equip(assets);
      this.ready = Promise.resolve(true);
      return;
    }
    this.old = makeAnimator('stylized', new THREE.Group());
    this.old.fig.group.visible = this.old.ghost.group.visible = true;
    this.fig.group.add(this.old.fig.group);
    this.ghost.group.add(this.old.ghost.group); // seen when the groups above are
    this.ready = Promise.all([
      loadAssets(),
      import('./sink.js').then((m) => bodiesFor(m, phone).then((bodies) => ({ m, bodies }))),
    ])
      .then(([a, { m, bodies }]) => {
        this.equip(a);
        loadMoreClips().then((m) => m && !this.clips.has('tightrope') && this.clips.add(m.glb, m.json));
        const person = ghost === 'person';
        if (!person) {
          this.sink = new m.Sink(this.rig, bodies.main, this.fig.group);
          this.sink.showHead(this.head);
        }
        this.ghostSink = new m.Sink(this.rig, bodies.small, this.ghost.group, { ghost: !person });
        this.fig.group.remove(this.old.fig.group);
        this.ghost.group.remove(this.old.ghost.group);
        this.old = null;
        this.snapNext = true;
        if (!this.head) this.fig.group.visible = true;
        if (this.last) {
          this.update(...this.last);
          this.draw(1);
        }
        return true;
      })
      .catch((e) => {
        this.trouble = e.message || String(e);
        console.warn('the athlete could not be loaded: ' + this.trouble);
        say('The athlete could not be loaded, so you get the simple figure', 6000);
        return false;
      });
  }
  equip({ rig, clips, clipsJson, more = null }) {
    this.rig = new Rig(rig);
    this.clips = new ClipSet(clips, clipsJson, this.rig);
    if (more) this.clips.add(more.glb, more.json); // node: assets.more = { glb, json } of assets/anim/m2m-clips.*
    this.P = new Performer({ rig: this.rig, clips: this.clips, world: this.world });
    this.ghostP = new Performer({ rig: this.rig, clips: this.clips, world: this.world });
    this.legLength = this.rig.leg;
    this.shown = this.P.out;
  }
  get legLength() {
    return this.leg ?? 0.91;
  }
  set legLength(v) {
    this.leg = v;
  }

  update(b, o = {}, events = []) {
    if (this.old) {
      this.last = [b, { ...o, snap: true }, []];
      this.old.update(b, o, events);
      return;
    }
    const snap = o.snap || this.snapNext;
    this.snapNext = false;
    this.P.update(b, { ...o, snap }, events);
    this.alpha = 1;
    this.sink?.tick(this.P.G, o.dt, snap, b.state === 'skydive' ? Math.min(1, (b.trick?.speed || 0) / 28) : 0);
    // the eyes: the head bobs, a person's view hardly does. Most of the fast up and down is taken out, what lasts (a crouch, a landing) stays
    const e = this.point(this.rig.b.head, EYES, this.P.G),
      y = e.y - b.pos.y;
    if (snap) this.eye = { x: y, v: 0 };
    follow(this.eye, y, b.state === 'ground' || b.state === 'balance' ? 8 : 30, o.dt || 1 / 60);
    e.y = b.pos.y + this.eye.x + (y - this.eye.x) * 0.2;
    // and they stay over the body: a glance, a nod and the sway of a stride turn the head, not the view
    const calm = b.state === 'ground' || b.state === 'balance' || b.state === 'line' || b.state === 'crawl',
      sn = Math.sin(b.yaw),
      cs = Math.cos(b.yaw),
      ex = e.x - b.pos.x,
      ez = e.z - b.pos.z,
      side = ex * cs - ez * sn,
      on = ex * sn + ez * cs;
    if (snap) {
      this.eyeS = { x: side, v: 0 };
      this.eyeF = { x: on, v: 0 };
    }
    const a = follow(this.eyeS, calm ? side * 0.4 : side, calm ? 4 : 14, o.dt || 1 / 60),
      f = follow(this.eyeF, on, calm ? 4 : 14, o.dt || 1 / 60);
    e.x = b.pos.x + a * cs + f * sn;
    e.z = b.pos.z - a * sn + f * cs;
    this.eyes0 = snap ? e : this.eyes1;
    this.eyes1 = e;
  }
  draw(alpha = 1) {
    if (this.old) return this.old.draw(alpha);
    this.alpha = alpha;
    this.sink?.show(this.P.before, this.P.out, alpha);
    wear(this.sink, this.P);
  }
  // the place of a joint, or of a point that hangs on it, at the last update or between the last two
  point(bone, local, G, out = new THREE.Vector3()) {
    V[0] = V[1] = V[2] = 0;
    if (local) qrot(V, 0, G.q, bone * 4, local, 0);
    return out.set(G.p[bone * 3] + V[0], G.p[bone * 3 + 1] + V[1], G.p[bone * 3 + 2] + V[2]);
  }
  anchor(name) {
    if (this.old) return this.old.anchor(name);
    if (name === 'eyes') return this.eyes0.clone().lerp(this.eyes1, this.alpha);
    const a = ANCHOR[name];
    if (!a) throw new Error(`no anchor "${name}"`);
    const P = this.P,
      bone = this.rig.b[a[0]],
      local = a[1] === 'palm' ? this.rig.palm : a[1],
      v = this.point(bone, local, P.G);
    if (this.alpha >= 1) return v;
    const G = (this.G0 ||= { q: new Float64Array(P.G.q.length), p: new Float64Array(P.G.p.length) });
    this.rig.fk(P.before, G);
    return v.lerp(this.point(bone, local, G), 1 - this.alpha);
  }
  joints() {
    if (this.old) return this.old.joints();
    const G = this.P.G,
      b = this.rig.b,
      o = {};
    for (const [k, role] of Object.entries(ROLE_OF)) o[k] = this.point(b[role], null, G);
    for (const s of ['l', 'r']) {
      o[s + 'Heel'] = this.point(b[s + 'Foot'], this.rig.heel, G);
      o[s + 'Ball'] = this.point(b[s + 'Foot'], this.rig.ball, G);
    }
    return o;
  }
  // first person: his own body without the head, which would fill the picture (the old figure is not shown at all)
  firstPerson(on) {
    this.head = !on;
    this.sink?.showHead(!on);
    if (this.old) this.fig.group.visible = !on;
  }

  // A recorded run: only places, a state and a speed are known, so a body is made up from them
  updateGhost(g, { dt, t, ph }) {
    if (this.old) return this.old.updateGhost(g, { dt, t, ph });
    const st = STATES[g.code] || 'ground',
      P = this.ghostP,
      b = (this.gb ||= { vel: new THREE.Vector3(), pos: new THREE.Vector3(), state: 'ground' }),
      far = !this.gt || b.pos.distanceTo(g.pos) > 1.5 + (g.vel ? g.vel.length() * dt : 0) || t < this.gt;
    if (!far && dt > 0)
      b.vel.lerp(
        V3.copy(g.pos)
          .sub(b.pos)
          .multiplyScalar(1 / dt),
        b.state !== 'air' && st === 'air' ? 1 : 1 - Math.exp(-14 * dt),
      );
    else b.vel.set(Math.sin(g.yaw) * g.sp, 0, Math.cos(g.yaw) * g.sp);
    if (g.vel) b.vel.copy(g.vel);
    if (b.state !== st) b.since = t;
    const age = t - (b.since ?? t);
    b.brk = g.brk || null;
    b.pos.copy(g.pos);
    if (st === 'ground') b.vel.y = 0;
    Object.assign(b, {
      yaw: g.yaw,
      ph,
      state: st,
      surf: null,
      act: { t: Math.min(age, 0.7), T: 0.7 },
      climb: null,
      swing: null,
      web: g.web || null,
      flew: !!g.flew,
      skate: g.skate || null,
      trick: g.trick || null,
      zip: g.zip || null, // on a zip line (js/move/zip.js)
      swim: g.swim || null,
      lands: st === 'air' && g.span ? { t: g.span.T - g.span.t, y: g.span.to.y } : null,
    });
    this.ghostGrip = null;
    const hold = {
      skin: () => ghostSkin(b, g, this.world, dt),
      swing: () => this.ghostRope(b, g),
      climb: () => this.ghostTrunk(b),
      vault: () => this.ghostOver(b, g),
      mantle: () => this.ghostOver(b, g),
    }[st];
    if (hold && !hold()) {
      b.state = 'air';
      b.lands = g.span ? { t: g.span.T - g.span.t, y: g.span.to.y } : null;
    }
    if (g.span && (st === 'roll' || st === 'stun')) b.act = { t: g.span.t, T: g.span.T };
    this.gt = t;
    P.update(b, { dt, snap: far, t }, g.events || []);
    this.ghostSink?.show(P.out, P.out, 1);
    wear(this.ghostSink, P);
  }
  ghostAnchor(name) {
    if (this.old) return this.old.anchor(name);
    const a = ANCHOR[name];
    return this.point(this.rig.b[a[0]], a[1] === 'palm' ? this.rig.palm : a[1], this.ghostP.G);
  }
  // on a rope: hung up between the recorded hands and feet, in the plane of the swing that is there now (or the way he flies)
  ghostRope(b, g) {
    if (!g.hands) return false;
    const H = g.hands,
      near = (this.world?.swings || [])
        .map((s) => ({ s, d: Math.abs(H.distanceTo(s.top) - s.L) + Math.max(0, H.y - s.top.y) }))
        .sort((p, q) => p.d - q.d)[0],
      sw = near && near.d < 1.5 ? near.s : null;
    const v = Math.hypot(b.vel.x, b.vel.z),
      s = sw
        ? sw.geo.s
        : v > 0.3
          ? (this.gs = { x: b.vel.x / v, z: b.vel.z / v })
          : this.gs || { x: Math.sin(b.yaw), z: Math.cos(b.yaw) },
      D = b.pos.clone().sub(H),
      d = D.length() || 1,
      bow = 0.5 * Math.sqrt(Math.max(0, 2.03 ** 2 - d * d));
    const at = (f, on) =>
        H.clone()
          .addScaledVector(D, f)
          .add(new THREE.Vector3(s.x * on, 0, s.z * on)),
      pts = [H, at(0.32, -0.1 * bow), at(0.56, -0.2 * bow), at(0.78, 0.45 * bow), at(0.98, 0)];
    b.swing = {
      sim: { P: pts.map((_, x) => ({ x, y: 0 })), B: [0, 1, 2, 3, 4] },
      geo: { W: (x) => pts[x], s },
      s: sw && { top: sw.top },
    };
    this.ghostGrip = sw && { top: sw.top, hands: H, compId: sw.compId };
    return true;
  }
  ghostTrunk(b) {
    // the trunk he is at
    let best = null;
    for (const t of this.world?.trunks || []) {
      const d = Math.hypot(b.pos.x - t.x, b.pos.z - t.z);
      if (b.pos.y > t.base - 1 && b.pos.y < t.base + t.top && d < 1.6 && (!best || d < best.d)) best = { t, d };
    }
    if (!best) return false;
    const { t } = best;
    b.climb = { t, y: b.pos.y - t.base, ang: Math.atan2(b.pos.z - t.z, b.pos.x - t.x) };
    b.yaw = Math.atan2(t.x - b.pos.x, t.z - b.pos.z);
    return true;
  }
  ghostOver(b, g) {
    // a vault or a climb-up, from where to where the recording says
    const S = g.span;
    if (!S || !this.world) return false;
    if (this.gSpan === S.from) {
      b.act = this.gAct;
      b.act.t = S.t;
      return true;
    }
    const d = S.to.clone().sub(S.from),
      l = Math.hypot(d.x, d.z) || 1,
      mid = S.from.clone().lerp(S.to, 0.5);
    let top = S.to.y;
    if (b.state === 'vault')
      for (let k = 0.15; k < 0.9; k += 0.05) {
        const p = S.from.clone().lerp(S.to, k),
          y = this.world.support(p.x, p.z, S.from.y + 1.5, S.from.y + 1.5).y;
        if (y > top) {
          top = y;
          mid.copy(p);
        }
      }
    const up = top - S.from.y;
    if (up < 0.15) return false;
    b.yaw = l > 0.2 ? Math.atan2(d.x, d.z) : b.yaw;
    const hand = b.state === 'vault' ? mid : S.to.clone().addScaledVector(d, -0.3 / l);
    b.act = this.gAct = { t: S.t, T: S.T, from: S.from, to: S.to, top, up, hand, foot: 'l' };
    this.gSpan = S.from;
    const c =
      b.state === 'mantle' && up >= 0.8 && this.world.support(S.to.x, S.to.z, S.to.y + 0.1, S.to.y + 0.1).surf?.c;
    if (c && c.kind === 'boulder')
      Object.assign(b.act, {
        how: 'slab',
        rock: { cx: c.cx, cz: c.cz, R: c.R, h: c.h, g0: c.g0 },
        yaw: Math.atan2(c.cx - S.from.x, c.cz - S.from.z),
        v0: 2.5,
        ua: Math.min(0.3, 0.25 / S.T),
      });
    return true; // up a round rock: on hands and toes
  }
  dispose() {
    this.sink?.dispose();
    this.ghostSink?.dispose();
  }
}
registerAnimator('athlete', (parent, opts) => new AthleteAnimator(parent, opts));
