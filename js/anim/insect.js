// A small animal instead of the person: an insect, a frog, a salamander, a snail or a worm out of animaJS (vendor/animajs, MIT,
// by Max Liebscher). Registered as 'insect'; js/move/animal-mode.js makes one with makeAnimator('insect', parent, { key }) for
// an animal of js/anim/insect-list.js. What the methods mean: js/anim/interface.js.
//
// The rules (js/move/insect-rules.js, switched on by js/move/insect-mode.js) move the body and write body.small { mode, wing,
// bank, pitch, hop, climbing }; this puts animaJS's model where the body is and moves it the way animaJS moves it:
//   wings   a flier's wings open, beat at the beat animaJS gives its kind (a butterfly's flutter, a bee's buzz, a dragonfly's
//           patrol) and fold when it lands: animaJS's own stroke tables (vendor/animajs/group.js, field.js)
//   legs    six (or four) feet are set down on the ground and lifted in two alternating tripods as far as the body goes, the
//           way animaJS's ground beetle walks (vendor/animajs/motion.js makeGroundBeetle); animaJS bends the legs to them
//   own     the frogs, salamanders, snails, slugs, worms, the pond skaters, the diving beetles and the gnats keep animaJS's own
//           motion of each (makeAnimalMotion): it runs on a flat patch of its own, its clock is wound on as far as the player
//           goes (a step of the player's is a step of the animal's), and the whole of it is carried to where the body is.
//           A frog's leap is the player's: the frog's legs push and fold through animaJS's hop (hopPhase) as the body flies.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { registerAnimator } from './interface.js';
import { loadPack } from './animal.js';
import { smallOf } from './insect-list.js';
import { makeAnimalGroup, makeAnimalMotion, makeSurface } from '../../vendor/animajs/index.js';
import { makeFrame } from '../../vendor/animajs/frame.js';

const TAU = Math.PI * 2,
  Y = new THREE.Vector3(0, 1, 0),
  clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  smooth = (a, b, x) => {
    const u = clamp((x - a) / (b - a), 0, 1);
    return u * u * (3 - 2 * u);
  },
  wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  mod = (x, n) => x - n * Math.floor(x / n);

// ---- the numbers one would want to change
export const GAIT = {
  stride: 0.45, // lengths of animal the body goes in one step of a foot
  cadence: 12, // steps a second at most: faster than that the steps get longer
  duty: 0.62, // share of a step a foot is on the ground
  lift: 0.06, // lengths: how high a foot is lifted
  turn: 0.35, // a turn on the spot counts as this many lengths of animal per radian
  memory: 240, // ticks of the way the body went, to set the feet down on
};
// what is animaJS's own motion and not our legs: by motion, and by pack
const OWN_MOTION = new Set(['hop', 'crawl', 'glide', 'burrow', 'glimmer', 'skate', 'dive', 'skim', 'swarm', 'signal']);

// a flier of animaJS's extended catalogue: its wing stroke by its motion (vendor/animajs/field.js beats and wings, copied:
// field.js does not export them) — [beats a second, arc, lag of the hind wing, fold]
const BEATS = {
  flutter: [3.65, 0.72, 0.16, 0],
  silk: [5.45, 0.51, 0.28, 0],
  forage: [9.44, 0.53, 0.23, 0.72],
  search: [8.14, 0.41, 0.28, 0.43],
  patrol: [8.24, 0.48, 0.31, 0.47],
  dart: [9.81, 0.44, 0, 0],
  lace: [5.31, 0.45, 0.44, 0],
  drift: [8.54, 0.46, 0, 0],
  sally: [10.1, 0.48, 0, 0],
};
const RESTING = { 'monarch-butterfly': 0.77, swallowtail: 0.82, 'dead-leaf-butterfly': 1.43 };
function wings(pose, model, motion, f) {
  pose.flight = f;
  pose.stroke = BEATS[motion];
  if (!pose.stroke) return pose; // the original eight: vendor/animajs/group.js has their strokes
  pose.wingSweep = 0;
  pose.wingAngle = f * 0.11;
  pose.wingRoll = 0;
  if (motion === 'flutter') {
    const spread = RESTING[model.key] ?? 0,
      folded =
        model.key === 'dead-leaf-butterfly'
          ? 0
          : model.key === 'brimstone'
            ? 1.21
            : spread
              ? 0.31
              : 0.22 + 0.15 * Math.sin(2.4 * pose.seconds);
    pose.wingAngle = (0.36 - spread) * f + (1 - f) * folded;
    pose.wingSweep = f * 0.15;
  } else if (motion === 'silk') pose.wingAngle = 0.08 + 0.32 * f;
  else if (motion === 'lace') {
    pose.wingSweep = 1.12 * f;
    pose.wingRoll = 1.1 * f;
  } else if (motion === 'sally' || motion === 'dart' || motion === 'drift')
    pose.wingSweep = f * (model.key === 'crane-fly' ? 0.23 : 0.68);
  return pose;
}

const V = new THREE.Vector3(),
  W = new THREE.Vector3(),
  Q = new THREE.Quaternion(),
  Q2 = new THREE.Quaternion();
// the facing of the body (yaw: ahead is (sin, 0, cos)) as animaJS's heading (ahead is (cos, 0, sin))
const headingOf = (yaw) => Math.PI / 2 - yaw;
// what is the same between two ticks, read by draw()
const STEP = ['x', 'y', 'z', 'wing', 'bank', 'pitch', 'cycle', 'nx', 'ny', 'nz'];

export class InsectFigure {
  constructor(parent, { key = 'ground-beetle', groundAt = null } = {}) {
    const a = smallOf(key);
    if (!a) throw new Error(`no small animal "${key}"`);
    this.info = a;
    this.key = key;
    this.actions = [];
    // floor(x, z, y): what is under (x, z) at or below y; js/move/insect-mode.js gives the world's (stones, logs)
    this.floor = groundAt || ((x, z) => ctx.site?.groundAtWorld?.(x, z) ?? 0);
    this.fig = { group: new THREE.Group() };
    this.ghost = { group: new THREE.Group() };
    this.fig.group.name = 'insect ' + key;
    for (const f of [this.fig, this.ghost]) {
      f.group.visible = false;
      parent.add(f.group);
    }
    this.model = this.group = null;
    this.time = 0;
    this.posed = false;
    this.pose = null;
    this.yaw = 0;
    this.pos = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
    this.legLength = 0.01;
    this.height = 0.01;
    this.now = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      wing: 0,
      bank: 0,
      pitch: 0,
      cycle: 0,
      nx: 0,
      ny: 1,
      nz: 0,
      t: 0,
      mode: 'ground',
    };
    this.was = { ...this.now };
    this.ready = loadPack(a.pack)
      .then((lib) => {
        if (this.gone) return false;
        const model = lib.get(key);
        if (!model) throw new Error(`${key} is not in ${a.pack}`);
        this.model = model;
        this.group = makeAnimalGroup(this.fig.group, model, 1);
        for (const p of this.group.parts || []) if (p.mesh) p.mesh.castShadow = true;
        this.setUp(model);
        return true;
      })
      .catch((e) => {
        console.warn('insect: ' + e.message);
        return false;
      });
  }
  get span() {
    return this.model?.span || 0.03;
  }
  // the speeds in m/s, for the rules: crawling (lengths a second times the length), flying, the leap
  get speeds() {
    const a = this.info,
      s = this.span;
    return (this._speeds ||= { walk: Math.max(0.004, a.crawl * s), fly: a.fly, leap: a.leap, up: a.up, length: s });
  }
  setUp(model) {
    const a = this.info;
    this.legLength = Math.max(0.001, -model.foot);
    this.height = Math.max(0.004, model.span * 0.3);
    this.wings = (model.parts || []).some((p) => p.side);
    // how it is drawn: 'own' (animaJS's motion carried along), 'legs' (our feet, animaJS's legs), 'plain' (the body and wings)
    const feet = model.key === 'ground-beetle' ? 6 : model.feet?.length || 0;
    this.rig = OWN_MOTION.has(a.motion) || model.key === 'whirligig-beetle' ? 'own' : feet ? 'legs' : 'plain';
    this.pose = { ...makeFrame(), seconds: 0, phase: 0, flight: 0, pitch: 0, bank: 0 };
    if (this.rig === 'legs') this.makeLegs(model);
    if (this.rig === 'own') this.makeOwn(model);
  }

  // ---------------------------------------------------------------- our feet for animaJS's legs
  makeLegs(model) {
    let rest;
    if (model.key === 'ground-beetle') {
      // its six feet are in vendor/animajs/motion.js (footprints, for its 39 mm mesh)
      rest = [
        [0.01682, -0.01281],
        [0.01682, 0.01281],
        [0.00092, -0.01866],
        [0.00092, 0.01866],
        [-0.01477, -0.01366],
        [-0.01477, 0.01366],
      ].map(([x, z], i) => ({ x, z, tripod: ((i >> 1) + (i & 1)) % 2 }));
    } else if (model.joints) {
      rest = model.feet.map(([x, , z], i) => ({ x, z, tripod: (model.joints[i].row + Number(z > 0)) % 2 }));
    } else {
      // as vendor/animajs/field.js pairs them: front, middle, hind by how far forward the hip is, left and right
      const parts = model.parts.filter((p) => p.limb != null).sort((a, b) => a.limb - b.limb),
        byX = [...parts].sort((a, b) => b.pivot.x - a.pivot.x);
      rest = parts.map((p) => {
        const [x, , z] = model.feet[p.limb];
        return { x, z, tripod: (Math.floor(byX.indexOf(p) / 2) + Number(z > 0)) % 2 };
      });
    }
    this.feet = rest.map((r) => ({
      ...r,
      position: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
      at: new THREE.Vector3(), // where it stands this step
      cycle: null, // the step it stands for
      planted: true,
      lift: 0,
    }));
    this.pose.feet = this.feet;
    this.trail = []; // the way the body went: { c, x, y, z, yaw }
  }
  // the body at step c (of the cycle count): from the way it went, or on ahead of where it is
  bodyAt(c, now, out) {
    const T = this.trail;
    if (c >= now.c || !T.length) {
      const d = (c - now.c) * this.L * now.dir;
      out.x = now.x + Math.sin(now.yaw) * d;
      out.z = now.z + Math.cos(now.yaw) * d;
      out.y = now.y;
      out.yaw = now.yaw;
      return out;
    }
    let i = T.length - 1;
    while (i > 0 && T[i - 1].c > c) i--;
    const b = T[i],
      a = T[i - 1] || b,
      k = b.c > a.c ? clamp((c - a.c) / (b.c - a.c), 0, 1) : 1;
    out.x = a.x + (b.x - a.x) * k;
    out.y = a.y + (b.y - a.y) * k;
    out.z = a.z + (b.z - a.z) * k;
    out.yaw = a.yaw + wrap(b.yaw - a.yaw) * k;
    return out;
  }
  // where foot f stands for step c: under the body at that step, its own place beside it, on the ground
  footAt(f, c, now, out) {
    const B = this.bodyAt(c, now, (this._b ||= {})),
      s = Math.sin(B.yaw),
      k = Math.cos(B.yaw);
    // the body's ahead is (sin, cos); its right (animaJS's +Z, across) is (-cos, sin)
    const x = B.x + s * f.x - k * f.z,
      z = B.z + k * f.x + s * f.z;
    let y = this.floor(x, z, B.y + this.span);
    if (!(y > B.y - this.span)) y = B.y - this.span * 0.3; // over an edge: the foot stays near the body's level
    return out.set(x, y, z);
  }
  // the feet now (draw): planted ones stay where they were set down, the others swing to their next place
  stepFeet(now, up, tucked) {
    const G = GAIT,
      lift = this.span * G.lift;
    for (const f of this.feet) {
      if (tucked) {
        // in the air or up the side of a stone: the feet held under the body, where they belong
        f.cycle = null;
        f.planted = false;
        f.position.copy(this.pose.position).addScaledVector(this.pose.forward, f.x * 0.9);
        f.position.addScaledVector(this.pose.across, f.z * 0.9).addScaledVector(this.pose.up, this.model.foot * 0.8);
        f.up.copy(up);
        continue;
      }
      const u = now.c + 0.5 * f.tripod,
        k = Math.floor(u),
        progress = u - k,
        lock = k - 0.5 * f.tripod + 0.5 * G.duty; // the step's middle
      if (f.cycle !== k) {
        this.footAt(f, lock, now, f.at);
        f.cycle = k;
      }
      f.up.copy(up);
      if (progress < G.duty) {
        f.planted = true;
        f.lift = 0;
        f.position.copy(f.at);
      } else {
        const swing = (progress - G.duty) / (1 - G.duty);
        this.footAt(f, lock + 1, now, W);
        f.planted = false;
        f.lift = lift * Math.sin(Math.PI * swing) ** 2;
        f.position.lerpVectors(f.at, W, smooth(0, 1, swing)).addScaledVector(up, f.lift);
      }
    }
  }

  // ---------------------------------------------------------------- animaJS's own motion, carried along
  makeOwn(model) {
    const flat = makeSurface(),
      a = this.info,
      straight = (v) => (t, out) => out.set(t * v, 0);
    const opts = { model, ground: flat, water: flat, phase: 0 };
    // the snail, the slug and the gnats go straight (their own way is a circle); the others' ways are short loops
    if (a.pack === 'gastropods') opts.path = straight(model.key === 'red-slug' ? 0.0076 : 0.0045);
    if (a.pack === 'twilight') opts.path = straight(0.05);
    this.own = makeAnimalMotion(opts);
    this.ownT = 0; // its clock, s
    this.ownMoved = 0; // m it has gone on its own patch
    this.ownWant = 0; // m the player has gone
    this.ownXZ = new THREE.Vector2();
    this.frog = a.how === 'frog';
    this.timed = a.pack === 'twilight' || this.frog; // their clocks run with time (wing beats, breath)
    this.ownPose = this.sampleOwn(0);
    this.ownXZ.set(this.ownPose.position.x, this.ownPose.position.z);
    this.carried = { ...this.ownPose };
    for (const k of ['position', 'up', 'forward', 'across']) this.carried[k] = new THREE.Vector3();
    this.carriedFeet = this.ownPose.feet?.map((f) => ({
      ...f,
      position: new THREE.Vector3(),
      up: new THREE.Vector3(),
    }));
  }
  sampleOwn(t) {
    const S = this.lastSmall;
    return this.own({
      seconds: t,
      hopPhase: this.frog ? (S && S.hop >= 0 ? S.hop : -0.79) : undefined,
      wingOpen: S ? S.wing : 0,
      pitch: 0,
      bank: 0,
    });
  }
  // once per tick: wind its clock on as far as the body went (d, m), or with the time
  windOwn(d, dt, small) {
    this.lastSmall = small;
    if (this.timed) {
      // a gnat's wings beat while it flies and rest when it sits; a frog breathes
      if (this.frog || small.mode !== 'ground') this.ownT += dt;
      this.ownPose = this.sampleOwn(this.ownT);
      return;
    }
    this.ownWant += d;
    if (this.ownMoved >= this.ownWant) return;
    let p = this.ownPose,
      n = 0;
    while (this.ownMoved < this.ownWant && n++ < 400) {
      this.ownT += 1 / 120;
      p = this.sampleOwn(this.ownT);
      this.ownMoved += Math.hypot(p.position.x - this.ownXZ.x, p.position.z - this.ownXZ.y);
      this.ownXZ.set(p.position.x, p.position.z);
    }
    if (n >= 400) this.ownWant = this.ownMoved; // it rests a long while on its own: no catching up
    this.ownPose = p;
  }
  // the own pose, from its patch to where the body is: turned to its heading, tilted to its ground, the feet with it
  carry(G, heading, up) {
    const P = this.ownPose,
      out = this.carried,
      mh = Math.atan2(P.forward.z, P.forward.x);
    Object.assign(out, P, {
      position: out.position,
      up: out.up,
      forward: out.forward,
      across: out.across,
      feet: this.carriedFeet,
    });
    Q.setFromAxisAngle(Y, mh - heading);
    Q2.setFromUnitVectors(Y, up);
    Q.premultiply(Q2);
    const ox = P.position.x,
      oz = P.position.z,
      rise = this.frog ? P.rise || 0 : 0;
    // its height over its own ground (a frog's leap is the player's, not the frog's own)
    out.position
      .set(0, P.position.y - rise, 0)
      .applyQuaternion(Q)
      .add(G);
    out.forward.copy(P.forward).applyQuaternion(Q);
    out.up.copy(P.up).applyQuaternion(Q);
    out.across.copy(P.across).applyQuaternion(Q);
    if (P.feet)
      P.feet.forEach((f, i) => {
        const c = this.carriedFeet[i];
        Object.assign(c, f, { position: c.position, up: c.up });
        c.position
          .set(f.position.x - ox, f.position.y, f.position.z - oz)
          .applyQuaternion(Q)
          .add(G);
        c.up.copy(f.up).applyQuaternion(Q);
      });
    return out;
  }

  // ---------------------------------------------------------------- once per tick, after the rules
  update(b, { dt = 1 / 60, snap = false } = {}) {
    if (!b?.pos || !this.model) return;
    const S = b.small || { mode: 'ground', wing: 0, bank: 0, pitch: 0, hop: -1 },
      n = this.now,
      w = this.was;
    this.time += dt;
    const moved = snap || !this.posed ? 0 : Math.hypot(b.pos.x - n.x, b.pos.z - n.z),
      turned = snap || !this.posed ? 0 : Math.abs(wrap(b.yaw - n.yaw));
    if (snap || !this.posed) Object.assign(n, { x: b.pos.x, y: b.pos.y, z: b.pos.z, yaw: b.yaw });
    Object.assign(w, n);
    // the ground's slope under it (on the ground; flying it is level)
    const e = Math.max(0.01, this.span * 0.6),
      grounded = S.mode === 'ground' || S.mode === 'swim',
      top = b.pos.y + this.span;
    if (grounded) {
      const hx = this.floor(b.pos.x - e, b.pos.z, top) - this.floor(b.pos.x + e, b.pos.z, top),
        hz = this.floor(b.pos.x, b.pos.z - e, top) - this.floor(b.pos.x, b.pos.z + e, top);
      V.set(clamp(hx, -e * 1.5, e * 1.5), 2 * e, clamp(hz, -e * 1.5, e * 1.5)).normalize();
      if (S.mode === 'swim') V.set(0, 1, 0);
    } else V.set(0, 1, 0);
    const k = 1 - Math.exp(-12 * dt);
    n.nx += (V.x - n.nx) * k;
    n.ny += (V.y - n.ny) * k;
    n.nz += (V.z - n.nz) * k;
    const travel = grounded ? moved + turned * this.span * GAIT.turn : 0;
    this.L = Math.max(this.span * GAIT.stride, (this.speeds.walk * 2.2) / GAIT.cadence);
    n.cycle += travel / this.L;
    if (snap) w.cycle = n.cycle;
    // forwards or backwards: where the feet are put on ahead
    const ahead = Math.sin(b.yaw) * (b.pos.x - n.x) + Math.cos(b.yaw) * (b.pos.z - n.z);
    if (moved > 1e-6) this.dir = ahead < 0 ? -1 : 1;
    Object.assign(n, {
      x: b.pos.x,
      y: b.pos.y,
      z: b.pos.z,
      yaw: b.yaw,
      wing: S.wing,
      bank: S.bank,
      pitch: S.pitch,
      mode: S.mode,
      climbing: !!S.climbing,
      t: this.time,
    });
    if (this.trail) {
      if (snap || !grounded) this.trail.length = 0;
      this.trail.push({ c: n.cycle, x: n.x, y: n.y, z: n.z, yaw: n.yaw });
      if (this.trail.length > GAIT.memory) this.trail.shift();
    }
    if (this.own) this.windOwn(grounded || this.frog ? travel : 0, dt, S);
    this.yaw = b.yaw;
    this.pos.copy(b.pos);
    this.posed = true;
  }
  // ---------------------------------------------------------------- once per frame: between the last two ticks
  draw(alpha = 1) {
    if (!this.group || !this.posed) return;
    const w = this.was,
      n = this.now,
      I = (this._i ||= {});
    for (const k of STEP) I[k] = w[k] + (n[k] - w[k]) * alpha;
    I.yaw = w.yaw + wrap(n.yaw - w.yaw) * alpha;
    I.t = w.t + (n.t - w.t) * alpha;
    const up = this.up.set(I.nx, I.ny, I.nz).normalize(),
      heading = headingOf(I.yaw),
      G = V.set(I.x, I.y, I.z);
    let pose;
    if (this.rig === 'own') {
      pose = this.carry(G, heading, up);
      if (this.info.pack === 'twilight') {
        pose.position.copy(G).addScaledVector(up, -this.model.foot);
        pose.pitch = I.pitch;
        pose.bank = I.bank;
      }
    } else {
      pose = this.pose;
      pose.seconds = I.t;
      pose.up.copy(up);
      pose.forward.set(Math.cos(heading), 0, Math.sin(heading));
      pose.across.crossVectors(pose.forward, pose.up).normalize();
      pose.forward.crossVectors(pose.up, pose.across).normalize();
      pose.position.copy(G).addScaledVector(up, -this.model.foot);
      pose.pitch = I.pitch;
      pose.bank = I.bank;
      if (this.wings) wings(pose, this.model, this.info.motion, clamp(I.wing, 0, 1));
      else pose.flight = 0;
      if (this.info.motion === 'glow') pose.glow = (0.5 + 0.5 * Math.sin(5.6 * I.t)) ** 4;
      if (this.rig === 'legs') {
        const tucked = n.mode !== 'ground' || n.climbing;
        this.stepFeet({ c: I.cycle, x: I.x, y: I.y, z: I.z, yaw: I.yaw, dir: this.dir || 1 }, up, tucked);
      }
    }
    this.drawn = pose;
    // never culled and always the near model: the camera is always close to it (a culling against a camera that moved after
    // this draw lost it for whole seconds)
    this.group.reset(null);
    if (this.fig.group.visible) {
      try {
        this.group.place(pose);
      } catch (e) {
        if (!this.warned) console.warn('insect pose: ' + e.message);
        this.warned = true;
      }
    }
    this.group.finish();
  }
  // a point of the animal where it is now: its middle, or its head
  at(name, out) {
    const P = this.drawn;
    out.copy(P ? P.position : this.pos);
    if (name === 'head' || name === 'eyes') out.addScaledVector(P ? P.forward : Y, this.span * 0.4);
    return out;
  }
  anchor(name) {
    const o = new THREE.Vector3();
    switch (name) {
      case 'pelvis':
      case 'chest':
      case 'lHand':
      case 'rHand':
        return this.at('chest', o);
      case 'head':
      case 'eyes':
        return this.at('head', o);
      case 'lFoot':
      case 'rFoot':
        return o.copy(this.pos);
      default:
        throw new Error(`no anchor "${name}"`);
    }
  }
  joints() {
    const j = {};
    for (const k of ['pelvis', 'chest', 'head']) j[k] = this.anchor(k);
    j.neck = j.chest.clone();
    j.lFt = this.pos.clone();
    j.rFt = this.pos.clone();
    return j;
  }
  updateGhost() {
    this.ghost.group.visible = false;
  }
  firstPerson(on) {
    this.fig.group.visible = !on;
  }
  dispose() {
    this.gone = true;
    this.group?.dispose?.();
    this.fig.group.removeFromParent();
    this.ghost.group.removeFromParent();
  }
}
registerAnimator('insect', (parent, opts) => new InsectFigure(parent, opts));
export { TAU, mod };
