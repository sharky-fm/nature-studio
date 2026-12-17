// The athlete's movement: from the body of the rules to the turn of every bone, 60 times a second, without a picture.
//
//   const A = new Performer({ rig, clips, world });      world: js/move/world.js (what the feet stand on), or left out: flat at the body's feet
//   A.update(body, { dt, snap, t }, events);             body: js/move/rules.js, read only (or a stand-in with pos, vel, yaw, state, ph)
//   A.out.r, A.out.p     the pose: local turns, the pelvis in world space;  A.G   every bone in world space;  A.before   the tick before
//
// One tick, in order:
//   1 source   a pose for what the body does: strides by speed (gait.js), a clip played by the rules' own clock, or a planned move (moves.js)
//   2 layers   leaning into pushes and turns, knees after a landing
//   3 blend    when the source changed: carried on from what was on the screen (blend.js)
//   4 feet     planted feet stand still on the real ground (feet.js), the pelvis comes down until both legs reach, then the legs (ik.js)
//   5 hands    onto what is held: an edge, a rope, bark, the ground (hold.js)
import { Pose, Globals } from './skeleton.js';
import { Mixer } from './clips.js';
import { Gait } from './gait.js';
import { Feet } from './feet.js';
import { Holds } from './holds.js';
import { DeadBlend, follow, track } from './blend.js';
import { planMove, playMove, curve } from './moves.js';
import { fitMove, fitAt, solidTop } from './fit.js';
import { pose } from './craft.js';
import { HANG } from './plans-climb.js';
import { AIR, mixed } from './plans-air.js';
import { vaultPath, onPath, hipsUnder, upPath, hipsOver, hipsAt, partOf } from '../move/traverse.js';
import { reach, turn, setWorld, refresh } from './ik.js';
import { grip, hands, hangOn, crawlLimbs, footOn, shift } from './hold.js';
import { slabPose } from './slab.js';
import { qmul, qrot, qaxis, qpart, qlerp, clamp, smooth, ramp, wrap, lerp } from './quat.js';
import { Layers } from './layers/index.js';
import { bole } from '../move/world.js';
import { climbPose } from './climb-pose.js';
import { skydivePose, applyAirTrick } from './tricks.js';
import { swimPose } from './swim.js';
import { chutePose } from './chute.js';
const ZIP_POSE = { kind: 'chute', open: 1, bank: 0, brake: 0, riser: 1, flare: 0, swing: { p: 0, r: 0 }, agl: 9 }; // js/move/zip.js

const G0 = 9.81,
  TAU = Math.PI * 2,
  Q = new Float64Array(4),
  R = new Float64Array(4),
  V = new Float64Array(3),
  SUP = { y: 0, surf: null },
  AHEAD = { x: 0, y: 0, z: 0 },
  NEAR = {},
  BOLE = {},
  HIT = { d: 0.5, nx: 0.5, nz: 0.5, l: 0.5, R: 0.5, cx: 0.5, cz: 0.5 },
  UNDER = { x: 0.5, y: 0.5, z: 0.5 };
const hyp = (a, b) => Math.sqrt(a * a + b * b);
const pitchQ = (q, a) => qaxis(q, 0, 1, 0, 0, a); // forward is positive
const rigArm = (rig, s, k) => rig.b[s + k];
const ROOM = [
  [0.27, 1.4, 0],
  [-0.27, 1.4, 0],
  [0.1, 1.62, 0.06],
  [-0.1, 1.62, 0.06],
  [0.31, 1.15, 0],
  [-0.31, 1.15, 0],
  [0.19, 0.95, 0.02],
  [-0.19, 0.95, 0.02],
  [0.08, 1.3, 0.13],
  [-0.08, 1.3, 0.13],
]; // what must stay outside: [to his left, over the feet, ahead]: shoulders, head, upper arms, hips, chest
const legOf = (rig, i) => rig.legs[i ? 'r' : 'l'];
// poses of ways to move that are loaded when somebody moves that way (he, or another player): state → (performer, body) → what source() returns; own: the legs, done by that file too
const LATER = {
    blade: () => import('./blade.js').then((m) => m.skater),
    staff: () => import('./staff.js').then((m) => m.staffPose), // on a planted staff (js/move/staff.js)
  },
  LATE = {},
  asked = {};
export const figureFor = (state) => (asked[state] ||= LATER[state]().then((f) => (LATE[state] = f)));

const LONG = new Set(['bdslide', 'skydive', 'chute', 'zip', 'swim']);

export class Performer {
  constructor({ rig, clips, world = null }) {
    this.rig = rig;
    this.clips = clips;
    this.world = world;
    this.gait = new Gait(rig, clips);
    this.mix = new Mixer(rig);
    this.blend = new DeadBlend(rig);
    this.holds = new Holds();
    this.S = new Pose(rig);
    this.S2 = new Pose(rig);
    this.GS = new Globals(rig); // the source, in the frame of the body
    this.out = new Pose(rig);
    this.before = new Pose(rig);
    this.G = new Globals(rig); // what is shown, in world space
    this.feet = new Feet(rig, (x, z) => this.groundAt(x, z));
    this.feet.thing = (x, z) => this.blocks(x, z);
    this.ref = 0; // ref: the height the feet are about: which of several floors is meant
    this.A = { p: new Float64Array(3), v: new Float64Array(3) }; // the pelvis before it is let down to the feet, and its speed
    this.F = [0, 1].map(() => ({ p: new Float64Array(3), q: new Float64Array(4), h: 0 }));
    this.T = [new Float64Array(4), new Float64Array(4)];
    this.yawQ = new Float64Array(4);
    this.tiltQ = new Float64Array(4);
    this.headQ = new Float64Array(4);
    const P = new Pose(rig);
    clips.sample('idle', 0, P);
    rig.fk(P, this.GS);
    this.flat = [0, 1].map((i) => {
      const k = legOf(rig, i)[2] * 4;
      return this.GS.q.slice(k, k + 4);
    }); // a foot flat on the floor
    this.over = new Layers(this);
    this.reset();
  }
  reset() {
    Object.assign(this, {
      key: null,
      base: { x: 0, v: 0 },
      drop: { x: 0, v: 0 },
      lean: { x: 0, v: 0 },
      bank: { x: 0, v: 0 },
      slope: [0, 0],
      acc: [0, 0],
      th: 0,
      back: false,
      hips: 0,
      pins: {},
      footW: [0, 0],
      rise: [0, 0],
      push: [
        [0, 0],
        [0, 0],
      ],
      splay: [0, 0],
      splaySide: [0, 0],
      drawn: [0, 0],
      kneeAt: [null, null],
      footK: [{}, {}],
      lastPin: [null, null],
      shot: null,
      glides: null,
      reachT: 0,
      plan: null,
      plans: 0,
      was: null,
      still: 0,
      going: false,
      jump: null,
      hopped: null,
      airT: null,
      slid: 0,
      g: G0,
      grounded: false,
      left: 0,
      landY: null,
      airU: 0,
      climbV: 0,
      held: 0,
      brace: null,
      stuck: 0,
    });
    this.holds.drop();
    this.blend.stop();
    this.feet.snap();
    this.over.reset();
  }
  groundAt(x, z) {
    if (!this.world) return this.ref;
    const y = this.world.support(x, z, this.ref + 0.5, this.ref + 0.5, SUP).y,
      b = this.b;
    return y < this.ref - 0.42 &&
      b &&
      (b.state === 'balance' || b.state === 'line') &&
      hyp(x - b.pos.x, z - b.pos.z) < 0.5
      ? this.ref
      : y;
  } // a heel or a toe beside a limb is not down on the ground below it
  // the side of a thing that is higher than a step stands in the way of a foot like a bank as steep as a wall (feet.js)
  blocks(x, z) {
    return (
      !!this.world &&
      this.inside(x, this.ref + 0.1, z) &&
      (this.inside(x, this.ref + 0.46, z) ||
        this.close().obs.some((c) => c.kind === 'boulder' && c.topMax > this.ref + 0.62 && c.near(x, z, NEAR).d < c.R))
    );
  } // a round rock too, whose foot stands out before its side

  // fetched when somebody slides downhill, or a little before (js/move/tricks-ui.js)
  readySlide() {
    this.sliding ||= import('./slide.js')
      .then((m) => m.join(this))
      .then((s) => {
        this.slider = s;
      })
      .catch(() => (this.sliding = null));
  }
  // ================================================================ one tick
  update(b, { dt = 1 / 60, snap = false, t = 0 } = {}, events = []) {
    if (this.studio) return this.studio.update(this, b, { dt, snap: snap || !this.key, t }); // the Move Library: js/anim/library.js
    if (b.state === 'bdslide') {
      if (this.slider) return this.slider.update(this, b, { dt: dt > 0 ? dt : 1 / 60, snap: snap || !this.key });
      this.readySlide();
    } // breakdance on the way downhill: js/anim/slide.js, loaded when somebody does it; until then he slides as under a branch
    else if (b.trick?.move === 'dive') this.readySlide(); // a dive lands in it
    if (b.state === 'skin') return climbPose(this, b, { dt, snap, t }, events); // on rock: js/anim/climb-pose.js
    if (b.state === 'break' && b.brk) {
      if (this.dancer) return this.dancer.update(this, b, { dt, snap: snap || !this.key });
      this.dancing ||= import('./break.js')
        .then((m) => m.join(this))
        .then((d) => {
          this.dancer = d;
        });
    } // breakdance: js/anim/break.js, loaded when somebody does it
    if (!this.key) snap = true;
    if (snap) this.reset();
    const w = this.was,
      D = dt > 0 ? dt : 1 / 60,
      S = this.S,
      rig = this.rig,
      sp = hyp(b.vel.x, b.vel.z); // pushing against a rock is not running, whatever the rules' speed says
    const went = w && !snap ? hyp(b.pos.x - w.x, b.pos.z - w.z) / D : sp;
    Object.assign(this, {
      dt: D,
      t,
      b,
      sp: b.against > 0 || (this.brace?.t < 0.2 && sp < 0.6) ? 0 : went < sp * 0.5 && b.state === 'ground' ? went : sp,
    });
    this.hear(b, events);
    this.ref = b.floorY !== undefined && b.settled ? b.floorY : b.pos.y;
    // what the body feels: told by the rules, or worked out from its speed (legacy, ghosts)
    if (b.fwdA !== undefined && b.state === 'ground') {
      this.acc[0] = b.fwdA;
      this.acc[1] = b.latA;
    } else if (w) {
      const k = Math.min(1, 10 * D),
        ax = clamp((b.vel.x - w.vx) / D, -20, 20),
        az = clamp((b.vel.z - w.vz) / D, -20, 20),
        s = Math.sin(b.yaw),
        c = Math.cos(b.yaw);
      this.acc[0] += (ax * s + az * c - this.acc[0]) * k;
      this.acc[1] += (ax * c - az * s - this.acc[1]) * k;
    }

    const I = (this.I = this.source(b)),
      changed = I.key !== this.key || I.again;
    if (changed && !snap && LONG.has(this.key)) I.blend = Math.max(I.blend ?? 0.2, 0.4); // from lying on the floor or on the air: that is a longer way
    this.key = I.key; // 1
    this.layers(b, I); // 2
    const foot = I.feet !== 'free';
    if (foot && !snap && this.grounded) track(this.base, b.pos.y, 30, D, (b.pos.y - w.y) / D);
    else {
      this.base.x = b.pos.y;
      this.base.v = 0;
    }
    this.grounded = foot;
    const s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      P = this.S2;
    P.r.set(S.r);
    qaxis(Q, 0, 0, 1, 0, b.yaw);
    qmul(P.r, 4, Q, 0, S.r, 4); // from the frame of the body into the world
    P.p[0] = b.pos.x + c * S.p[0] + s * S.p[2];
    P.p[1] = this.base.x + S.p[1];
    P.p[2] = b.pos.z - s * S.p[0] + c * S.p[2];
    if (snap) this.blend.stop();
    else if (changed)
      this.blend.begin(this.out, this.before, D, I.blend ?? 0.2, this.A, P.p, [
        b.vel.x,
        foot ? this.base.v : b.vel.y,
        b.vel.z,
      ]);
    const O = this.before;
    this.before = this.out;
    this.out = O;
    O.copy(P);
    this.blend.apply(O, D); // 3
    const fast = Math.max(14, b.vel.length() + 6); // as fast as he really falls or skates: held lower, whatever comes next would be pulled back
    for (let j = 0; j < 3; j++) this.A.v[j] = snap ? 0 : clamp((O.p[j] - this.A.p[j]) / D, -fast, fast);
    this.A.p.set(O.p);

    if (foot) {
      const h = O.p[1] - this.base.x;
      if (h < 0.52) O.p[1] = this.base.x + 0.38 + 0.14 * Math.exp((h - 0.52) / 0.14);
    } // a landing carries the hips down, but never onto the ground
    rig.fk(O, this.G);
    if (I.own) I.own(this, b, I, snap, D, changed);
    else if (foot || b.state === 'air' || I.crawl !== undefined) this.clear(b, snap, D, changed, I.crawl !== undefined);
    if (b.state !== 'swing' && (b.state !== 'mantle' || b.act?.low)) this.stoop(b);
    if (foot) this.stand(b, I, snap, D, changed);
    else this.loose(b, I, snap, D, changed); // 4
    if (!I.own) hands(this, I, D, snap, changed); // 5
    if (b.trick?.kind === 'air') applyAirTrick(this, b);
    if (this.prop) this.prop(this, b, D, snap); // a thing in both hands, put there by its mode (js/anim/staff.js holdStaff)
    rig.fk(O, this.G);
    if (snap) this.before.copy(O);
    this.was = { x: b.pos.x, z: b.pos.z, y: b.pos.y, vx: b.vel.x, vz: b.vel.z, vy: b.vel.y, state: b.state };
    return this;
  }
  hear(b, events) {
    this.over.hear(b, events);
    for (const e of events) {
      if (e.type === 'jump' || e.type === 'kick') {
        this.jump = {
          id: ++this.plans,
          run: e.type === 'kick' || (!e.both && (e.speed ?? 0) > 2.4),
          clip: (e.speed ?? 0) > 0.8 ? 'jump_stand' : 'jump_up',
          foot: b.takeoff || (Math.sin(b.ph) >= 0 ? 'l' : 'r'),
        };
        this.airT = null;
      } else if (e.type === 'web' && !e.on) {
        this.jump = null;
        this.airT = null;
        this.glides = { id: ++this.plans, hand: e.hand, t: 0 };
      } else if (e.type === 'bump') {
        const B = this.brace,
          T = 0.45 + 0.04 * e.speed;
        if (B?.soon) {
          B.soon = false;
          B.T = B.t + T;
        } else this.brace = { t: 0, T, yaw: e.yaw, at: null };
      } // seen coming: the hands are there already
      else if (e.type === 'release' && e.what === 'rope') this.jump = { run: false, clip: 'jump_stand', foot: 'l' };
    }
    const was = this.was?.state;
    if (!was || was === b.state) return;
    if (was === 'slide' && b.state === 'ground') this.shot = { clip: 'slide_exit', t: 0.1, rate: 1.25, end: 0.46 };
    else this.shot = null;
    if (b.state !== 'air') this.glides = null;
    if (b.state !== 'air') {
      this.airT = null;
      this.hopped = this.jump && !this.jump.run ? this.jump.clip : null;
      this.jump = null;
    }
    if (b.state !== 'vault' && b.state !== 'mantle') this.plan = null;
    if (b.state !== 'climb') this.holds.drop();
    if (b.state !== 'ground') {
      this.brace = null;
      this.stuck = 0;
    }
  }

  // ================================================================ 1: a pose for what the body does
  // → { key: a new one means blend, blend: s, feet: 'gait' | 'stand' | 'free',
  //     knees: how much of the landing's knee bend the legs take, flat: lies along the slope, tilt [pitch, roll], pins: hands and feet on points, ... }
  source(b) {
    const st = b.state,
      S = this.S,
      C = this.clips,
      u = b.act ? clamp(b.act.t / b.act.T, 0, 1) : 0;
    switch (st) {
      case 'air':
        return this.glides ? this.glide(b) : this.air(b);
      case 'vault':
      case 'mantle':
        return this.move(b, u);
      case 'climb':
        return this.climb(b);
      case 'swing':
        return this.rope(b);
      case 'web':
        return b.web ? this.line(b) : this.air(b);
      case 'roll': {
        // captured from a run over a mat; here he comes from above: over the feet and down onto the hands without the clip's leap
        const t =
          u < 0.09
            ? lerp(0.3, 0.38, u / 0.09)
            : u < 0.32
              ? lerp(0.38, 0.8, (u - 0.09) / 0.23)
              : lerp(0.8, b.act?.T < 0.6 ? 1.5 : 1.64, (u - 0.32) / 0.68);
        C.sample('roll_dive', t, S);
        if (u < 0.32) S.p[1] = lerp(0.82, 0.6, smooth(u / 0.32));
        return { key: 'roll', feet: 'free', flat: true, blend: 0.14 };
      }
      case 'stun':
        if (b.lean !== undefined && this.sp > (this.key === 'stumble' ? 0.9 : 1.6)) return this.stumble(b);
        C.sample('land_hard', lerp(0.9, 3, u), S);
        return { key: 'stun', feet: 'free', flat: true, blend: 0.17 };
      case 'skydive':
        return skydivePose(this, b);
      case 'chute':
        return chutePose(this, b); // under a parachute: js/anim/chute.js
      case 'zip':
        return chutePose(this, { trick: b.zip?.pose || ZIP_POSE }); // on a zip line he hangs as under a canopy, hands up on the trolley
      case 'swim':
        return swimPose(this, b); // in the water: js/anim/swim.js
      case 'bdslide':
      case 'slide': {
        this.slid = this.key === 'slide' ? this.slid + this.dt : 0;
        const a = 0.14 + this.slid * 1.35;
        if (a < 0.83) C.sample('slide_start', a, S);
        else C.sample('slide', a - 0.83, S);
        return { key: 'slide', feet: 'free', flat: true, blend: 0.14 };
      }
      case 'crawl':
        return this.crouched(b);
      case 'blade':
        if (LATE.blade) return LATE.blade(this, b);
        figureFor('blade');
        break;
      case 'staff':
        if (LATE.staff) return LATE.staff(this, b);
        figureFor('staff');
        break;
    }
    if (this.shot) {
      const s = this.shot;
      s.t += this.dt * s.rate;
      if (s.t < s.end) {
        C.sample(s.clip, s.t, S);
        return { key: s.clip, feet: 'free', flat: true, blend: 0.1 };
      }
      this.shot = null;
    }
    return this.hold(b, this.walk(b));
  }
  // a hard landing that carries him on: low running steps to catch himself, the trunk thrown forward, the arms out (layers/arms.js)
  stumble(b) {
    const S = this.S,
      v = this.sp,
      phase = b.ph / TAU;
    this.aside(b, 18);
    this.gait.run = 1;
    this.gait.choose(Math.max(v, 2.2), this.th, 0, this.dt, null);
    this.gait.pose(S, Math.max(v, 2.4), phase, b.cycle || 1.8);
    pitchQ(Q, 0.22);
    S.p[2] += 0.05;
    qmul(S.r, 4, Q, 0, S.r, 4);
    return { key: 'stumble', feet: 'gait', phase, blend: 0.12, knees: 0.8 };
  }
  // ran into something: the hands meet it at chest height, the elbows give, then he stands before it
  hold(b, I) {
    this.stuck = b.against > 0 ? this.stuck + this.dt : 0;
    if (this.stuck > 0.2 && !this.brace) this.brace = { t: 0, T: 0.3, yaw: b.yaw, at: null }; // he pushes on against it: the hands stay
    if (b.meet < 0.27 && b.state === 'ground') {
      if (!this.brace) this.brace = { t: 0, T: 0.3, yaw: b.meetYaw, at: null, soon: true };
      if (this.brace.soon) {
        this.brace.T = this.brace.t + 0.25;
        this.brace.at = null;
      }
    }
    const B = this.brace;
    if (!B) return I;
    B.t += this.dt;
    if (this.stuck > 0.1) B.T = Math.max(B.T, B.t + 0.25);
    if (B.t > B.T || (this.sp > 1.5 && !B.soon) || b.state !== 'ground') {
      this.brace = null;
      return I;
    }
    if (!B.at) {
      const s = Math.sin(B.yaw),
        c = Math.cos(B.yaw);
      B.at = [1, -1].map((sd) => {
        for (const o of [0.2, 0.12, 0.05]) {
          const p = this.wall(b, B.yaw, b.pos.x + c * o * sd, b.pos.z - s * o * sd, 1.3, B.soon ? 1.6 : 0.8);
          if (p) return p;
        }
        return null;
      });
      B.n = [-s, -c];
    }
    {
      const s = Math.sin(b.yaw),
        c = Math.cos(b.yaw);
      if (
        B.at.some(
          (p, i) =>
            p &&
            Math.hypot(
              p[0] - b.pos.x - c * (i ? -0.19 : 0.19),
              p[1] - b.pos.y - 1.38,
              p[2] - b.pos.z + s * (i ? -0.19 : 0.19),
            ) > 0.55,
        )
      )
        B.T = Math.min(B.T, B.t + 0.16);
    } // he has gone on along it: the hands come off before the arms are too short
    const w = smooth(B.t / 0.09) * smooth((B.T - B.t) / 0.2),
      pins = B.at.map((p, i) => p && { limb: i ? 'rHand' : 'lHand', p, n: B.n, w }).filter(Boolean);
    if (pins.length) {
      I.pins = pins;
      I.give = w;
    }
    return I;
  }
  wall(b, yaw, x, z, h, far = 0.8) {
    // the surface in front of him, a thing or a trunk
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      y = b.pos.y + h;
    if (!this.world) return null;
    for (let k = 0.1; k < far; k += 0.04) {
      const X = x + s * k,
        Z = z + c * k;
      if (y < this.world.terrainY(X, Z) || this.inside(X, y, Z)) return [X - s * 0.02, y, Z - c * 0.02];
    }
    return null;
  }
  // what is near him this tick, so that the questions below stay cheap
  close() {
    const b = this.b,
      C = (this.about ||= { t: -1, obs: [], trunks: [] });
    if (C.t === this.t && C.x === b.pos.x) return C;
    C.t = this.t;
    C.x = b.pos.x;
    C.obs = this.world.obs.filter((o) => {
      const dx = o.cx - b.pos.x,
        dz = o.cz - b.pos.z,
        r = (o.far ?? 9) + 2.4;
      return dx * dx + dz * dz < r * r;
    });
    C.trunks = this.world.trunks.filter((t) => Math.abs(b.pos.x - t.x) < 3 && Math.abs(b.pos.z - t.z) < 3);
    return C;
  }
  inside(x, y, z) {
    return this.world.inside(x, y, z);
  }
  aside(b, rate) {
    const v = this.sp,
      to = v > 0.1 ? wrap(Math.atan2(b.vel.x, b.vel.z) - b.yaw) : 0;
    this.th = wrap(this.th + wrap(to - this.th) * Math.min(1, (v > 0.1 ? rate : 6) * this.dt));
  } // th: which way he moves, seen from where he faces
  walk(b) {
    // on foot: strides, or standing
    const moved = this.key?.startsWith('move'),
      S = this.S,
      S2 = this.S2,
      C = this.clips,
      v = this.sp,
      log = b.state === 'balance' || b.state === 'line',
      M = this.mix;
    this.aside(b, 18);
    const A = b.absorb;
    if ((A && b.stick) || (A && this.key === 'stick')) {
      // a jump that sticks: deep over both feet, the arms ahead, then up
      mixed(this.rig, AIR.stick, null, 0, clamp(A.t / A.T, 0, 1), S, false);
      S.p[1] -= 0.3 * Math.max(0, A.depth - 0.22) * Math.sin(Math.PI * clamp((A.t / A.T) * 1.4, 0, 1));
      this.going = false;
      this.still = 1;
      return { key: 'stick', feet: 'stand', blend: 0.07 };
    }
    if (A && v < 0.8) {
      // landing on the spot: the knees take it, then he stands up
      const u = clamp(A.t / A.T, 0, 1),
        deep = clamp(A.depth / 0.42, 0.25, 1);
      const h = this.hopped,
        [t0, t1, t2] = h === 'jump_up' ? [1.44, 1.6, 2.04] : h ? [1.44, 1.62, 2.25] : [0.03, 0.2, 0.85];
      C.sample(h || 'land', u < 0.22 ? lerp(t0, t1, u / 0.22) : lerp(t1, t2, (u - 0.22) / 0.78), S2);
      C.sample('idle', this.t, S);
      M.begin()
        .add(S, 1 - deep + 1e-6)
        .add(S2, deep)
        .finish(S);
      this.going = false;
      return { key: 'landed', feet: 'stand', blend: 0.1 };
    }
    this.still = v < (this.going ? 0.12 : 0.2) ? this.still + this.dt : 0;
    this.going = this.still === 0;
    const wire = log && b.surf?.half < 0.2 && C.has('tightrope'); // on a wire (Mesh2Motion's tightrope walk: one foot before the other, arms out)
    if (!this.going) {
      if (wire) this.onWire(S, 1.18 + 0.05 * Math.sin(this.t * 0.9));
      else if (log) C.sample('balance_walk', 0.3, S);
      else C.sample('idle', this.t, S);
      if (b.prep && !log) {
        const u = smooth((b.prep.t / b.prep.T) * 1.5);
        C.sample('jump_stand', lerp(0.6, 0.84, b.prep.t / b.prep.T), S2);
        M.begin()
          .add(S, 1 - u + 1e-6)
          .add(S2, u + 1e-6)
          .finish(S);
        return { key: 'stand', feet: 'stand', knees: 0.5 };
      }
      return { key: log ? 'poise' : 'stand', feet: 'stand', blend: moved ? 0.5 : 0.28, knees: 1, log };
    }
    if (this.key !== 'go') {
      this.look = { x: v, v: 0 };
      this.gait.run = +(v > 2);
    }
    this.gait.grade = b.grade || 0;
    const push = this.acc[0],
      slow = log && v < 1.5,
      turned = slow && this.backs(),
      again = this.gait.choose(v, this.th, push, this.dt, slow ? (wire ? 'wire' : 'balance') : null) || turned,
      phase = (b.ph / TAU) * (slow && this.back ? -1 : 1);
    this.gait.pose(
      S,
      follow(this.look, v + clamp(push * 0.12, -0.6, 1), 14, this.dt),
      phase,
      b.cycle || 1.05 + 0.42 * v,
    ); // pushing off looks like a faster run than it is yet. Ghosts and the legacy body have no stride table
    if (slow && this.back) this.gait.off = Math.PI;
    return {
      key: 'go',
      again,
      feet: 'gait',
      phase,
      blend: moved ? 0.24 : again ? 0.2 : 0.16,
      knees: b.prep ? 0.45 : 1,
      log,
    };
  }
  // the tightrope clip's pelvis path is its own: the hips over the wire, at the height of a stride
  onWire(S, t) {
    if (t !== undefined) this.clips.sample('tightrope', t, S);
    S.p[0] *= 0.3;
    S.p[2] = 0;
  }
  backs() {
    const was = this.back,
      a = Math.abs(this.th);
    this.back = a > (was ? 1.3 : 1.85);
    return was !== this.back;
  } // low or on a log there is no clip for going backward: the same steps, run backward
  // up a bank that is too steep to walk: hands and toes on it, the trunk along it, a hand and the other foot go on together
  scramble(b) {
    const S = this.S,
      s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      up = (this.bankUp ||= { x: 0, v: 0 }),
      at = (d) => this.groundAt2(b.pos.x + s * d, b.pos.z + c * d),
      to = Math.max(Math.atan2(at(0.5) - at(-0.25), 0.75), Math.atan2(at(0.65) - at(0), 0.65));
    if (this.key !== 'scramble') {
      up.x = to;
      up.v = 0;
    }
    const th = clamp(follow(up, to, 9, this.dt), 0.5, 1.35),
      co = Math.cos(th),
      si = Math.sin(th),
      D = clamp(((b.cycle || 0.5) / co) * 0.6, 0.2, 0.6),
      go = smooth(this.sp / 0.4);
    this.clips.sample('climb_rungs', 1.1, S);
    S.p[0] = 0.04 * Math.sin(b.ph);
    S.p[1] = 0.1 * si + 0.36 * co;
    S.p[2] = 0.1 * co - 0.36 * si;
    const pin = (limb, sd, along, ph) => {
      let u = b.ph / TAU + ph;
      u -= Math.floor(u);
      const held = u < 0.6,
        d = along + D * go * (held ? 0.5 - u / 0.6 : -0.5 + smooth((u - 0.6) / 0.4));
      let x = b.pos.x + s * d * co + c * sd,
        z = b.pos.z + c * d * co - s * sd;
      const lift = held ? 0 : 0.09 * go * Math.sin((Math.PI * (u - 0.6)) / 0.4);
      if (this.rear > 0.25 && limb.endsWith('Hand')) {
        const q = this.wall(b, b.yaw, b.pos.x + c * sd, b.pos.z - s * sd, 0.95);
        if (q) return { limb, p: q, n: [-s, -c], w: 1 };
      } // something stands before him: the hands go on it
      if (this.world && limb.endsWith('Hand'))
        while (Math.hypot(x - b.pos.x, z - b.pos.z) > 0.25 && this.inside(x, this.groundAt2(x, z) + 0.12, z)) {
          x -= s * 0.06;
          z -= c * 0.06;
        }
      const p = [x - s * lift, this.groundAt2(x, z) + lift * 0.6, z - c * lift];
      let w = 1;
      if (limb.endsWith('Hand')) {
        const t = Math.PI / 2 - th - 0.12 - (this.rear || 0),
          f = S.p[2] + 0.48 * Math.sin(t);
        w =
          1 -
          smooth(
            (Math.hypot(
              p[0] - b.pos.x - s * f - c * sd * 0.8,
              p[1] - b.pos.y - S.p[1] - 0.48 * Math.cos(t),
              p[2] - b.pos.z - c * f + s * sd * 0.8,
            ) -
              0.56) /
              0.12,
          );
      }
      return { limb, p, n: [-s, -c], w, foot: limb.endsWith('Foot'), wall: limb.endsWith('Foot') };
    }; // what is out of reach on a broken bank is not held
    let rear = 0;
    const lean = Math.PI / 2 - th - 0.12,
      near = this.world && this.close().obs.length,
      head = (a) =>
        this.inside(
          b.pos.x + s * (S.p[2] + 0.62 * Math.sin(a) + 0.1),
          b.pos.y + S.p[1] + 0.62 * Math.cos(a),
          b.pos.z + c * (S.p[2] + 0.62 * Math.sin(a) + 0.1),
        );
    if (near) while (rear < 0.8 && head(lean - rear)) rear += 0.1;
    this.rear = this.key === 'scramble' ? lerp(this.rear || 0, rear, Math.min(1, 9 * this.dt)) : rear; // something before his head: he raises himself at it
    return {
      key: 'scramble',
      feet: 'free',
      blend: 0.25,
      over: 1,
      tilt: [lean - this.rear, 0.05 * Math.sin(b.ph)],
      pins: [
        pin('lHand', 0.24, 0.74, 0),
        pin('rFoot', -0.15, -0.3, 0),
        pin('rHand', -0.24, 0.74, 0.5),
        pin('lFoot', 0.15, -0.3, 0.5),
      ],
    };
  }
  groundAt2(x, z) {
    return this.world ? this.world.terrainY(x, z) : this.ref;
  } // the ground itself, however high
  crouched(b) {
    // under something: on hands and knees; in the open: bent low
    if (b.scramble) return this.scramble(b);
    const S = this.S,
      C = this.clips,
      v = this.sp;
    AHEAD.x = Math.sin(b.yaw);
    AHEAD.z = Math.cos(b.yaw);
    this.aside(b, 14);
    if (b.under || (b.pos.isVector3 && this.world?.branchAhead(b.pos, AHEAD, 0.9))) {
      C.sample('crawl', 0.1, S);
      return { key: 'crawl', feet: 'free', flat: true, blend: 0.22, crawl: b.ph / TAU };
    }
    if (v < 0.15) {
      C.sample('crouch_idle', this.t, S);
      return { key: 'crouch', feet: 'stand', blend: 0.25, knees: 1 };
    }
    const turned = this.backs(),
      phase = (b.ph / TAU) * (this.back ? -1 : 1);
    this.gait.choose(v, this.th, 0, this.dt, 'crouch');
    this.gait.pose(S, v, phase, b.cycle || 0.9);
    if (this.back) this.gait.off = Math.PI;
    return { key: 'crouch', again: turned, feet: 'gait', phase, blend: 0.25, knees: 1 };
  }
  // in the air: the flight of a captured jump, its moments spread over the flight this one will have
  air(b) {
    const S = this.S,
      S2 = this.S2,
      C = this.clips,
      M = this.mix;
    if (this.airT == null) {
      this.airT = this.airU = 0;
      this.strideFoot = Math.sin(b.ph) >= 0 ? 'l' : 'r';
    } else this.airT += this.dt;
    let left = this.toLand(b);
    if (b.wallRun && C.has('wall_run')) {
      // steps along a wall (js/move/traverse.js stepWallRun): Mesh2Motion's wall run (CC0), made for a wall on his left, else mirrored;
      // its feet go onto the face by the pins of the steps
      const A = b.wallRun,
        onLeft = A.nx * Math.cos(b.yaw) - A.nz * Math.sin(b.yaw) < 0;
      C.sample('wall_run', 0.1 + A.t * 1.2, S, !onLeft); // a little faster than captured: a sprint
      this.left = left;
      return { key: 'wallrun', feet: 'free', blend: 0.12, ...(b.kickAt ? this.offWall(b) : {}) };
    }
    if (this.airT > 0) {
      const was = Math.max(0, this.left - this.dt);
      left = clamp(left, was - 5 * this.dt, was + 2 * this.dt);
    }
    this.left = left = Math.max(0, left); // the place may jump from one side of an edge to the other: the pose does not
    const T = this.airT + left,
      u = (this.airU = clamp(T > 0 ? this.airT / T : 1, this.airU, this.airU + (2.2 * this.dt) / Math.max(0.25, T))),
      j = this.jump,
      run = j ? j.run : this.sp > 2.2,
      m = j?.foot === 'r',
      rig = this.rig;
    if (this.airT === 0)
      this.flew = run && j ? 'run' : j ? (this.sp > 0.9 || j.clip === 'kick' ? 'both' : 'up') : 'drop';
    if (this.flew === 'up') {
      // straight up, off both feet: captured
      const [clip, f0, f1] = ['jump_up', 0.883, 1.44],
        t = lerp(f0, f1, u);
      C.sample(clip, t, S, m);
      S.p[1] -= 0.5 * G0 * Math.max(0, (t - f0) * (f1 - t));
      const long = ramp(T, 0.75, 1.15) * smooth(u * 3) * smooth(left / 0.28);
      if (long > 0.01) {
        C.sample('air', this.t, S2, m);
        M.begin()
          .add(S, 1 - long + 1e-6)
          .add(S2, long)
          .finish(S);
      }
      return { key: 'hop' + (j?.id || ''), feet: 'free', blend: 0.13 };
    }
    if (this.flew === 'run') mixed(rig, AIR.short, AIR.long, ramp(T, 0.42, 0.68), u, S, m);
    else if (this.flew === 'both') mixed(rig, AIR.both, AIR.drop, ramp(T, 0.9, 1.4) * 0.5, u, S, m);
    else mixed(rig, AIR.drop, AIR.stride, ramp(this.sp, 2, 3.4), u, S, this.strideFoot === 'r');
    // a long fall (off a cliff, off the high ropes): arms up and waving, legs loose (Mesh2Motion's freefall), gone again before the landing
    const want = b.trick || !C.has('freefall') ? 0 : ramp(-b.vel.y, 7, 11) * smooth((left - 0.35) / 0.4),
      F = (this.fallS ||= { x: 0, v: 0 });
    if (this.airT === 0) Object.assign(F, { x: 0, v: 0 });
    const fall = (this.fallW = clamp(follow(F, want, 7, this.dt), 0, 1)); // a spring: never at once, never a jerk
    if (fall > 0.01) {
      C.sample('freefall', this.t, S2);
      S2.p.set(S.p);
      M.begin()
        .add(S, 1 - fall + 1e-6)
        .add(S2, fall)
        .finish(S);
    }
    return {
      key: (this.flew === 'drop' ? 'fall' : 'fly') + (j?.id || ''),
      feet: 'free',
      crafted: true,
      blend: this.flew === 'drop' ? 0.2 : 0.11,
      ...(b.kickAt ? this.offWall(b) : {}),
    };
  }
  // a foot on the trunk he kicks off: there while it pushes, then it lets go
  offWall(b) {
    const K = b.kickAt;
    return {
      quickFoot: true,
      pins: [
        {
          limb: K.foot + 'Foot',
          foot: true,
          wall: true,
          p: [K.x, K.y, K.z],
          n: [K.nx, K.nz],
          yaw: Math.atan2(-K.nx, -K.nz),
          w: K.ramp
            ? smooth(K.t / K.ramp) * (1 - smooth((K.t - K.ramp - 0.02) / 0.08)) // a step of a wall run: on the wall and off it before the next
            : 1 - smooth((K.t - (b.push?.T ?? 0.11) - 0.02) / 0.06),
        },
      ],
    };
  }
  toLand(b) {
    // s until the feet touch, on the path of a thrown body (a recorded run knows it)
    if (b.lands) {
      this.landY = b.lands.y;
      return Math.max(0, b.lands.t);
    }
    if (this.was?.state === 'air' && this.was.vy > b.vel.y + 0.02)
      this.g = clamp((this.was.vy - b.vel.y) / this.dt, 1, 40);
    let y = b.pos.y,
      v = b.vel.y;
    const h = 1 / 30;
    for (let i = 1; i <= 60; i++) {
      const y0 = y;
      v -= this.g * h;
      y += v * h;
      if (v > 0) continue;
      const top = this.world
        ? this.world.support(b.pos.x + b.vel.x * i * h, b.pos.z + b.vel.z * i * h, y0 + 0.15, y0 + 0.15, SUP).y
        : this.ref;
      if (y <= top)
        return ((this.landY = top), Math.max(0, (i - 1 + clamp((y0 - top) / Math.max(1e-6, y0 - y), 0, 1)) * h));
    }
    return 2;
  }
  // under boards, from a trunk to the edge: one hand after the other takes hold farther on, the legs hang and swing
  under(b, A, u) {
    const S = this.S,
      w = A.dir,
      D = hyp(A.to.x - A.from.x, A.to.z - A.from.z),
      edge = Math.max(0, D - 0.32),
      K = A.hands + 1;
    if (this.climber !== A) {
      this.climber = A;
      this.plans++;
    }
    this.clips.sample('hang', 0.3 + u * 0.9, S);
    S.p[0] = 0.04 * Math.sin(u * K * Math.PI);
    S.p[1] = 0.98;
    S.p[2] = -0.04;
    const at = (d, sd) => [
        A.from.x - w.x * (d - 0.12) + w.z * 0.22 * sd,
        A.top - (d >= edge ? 0 : 0.07),
        A.from.z - w.z * (d - 0.12) - w.x * 0.22 * sd,
      ],
      pins = [0, 1].map((j) => {
        let d = 0.05 - j * 0.1,
          lift = 0;
        for (let k = j; k < K; k += 2) {
          const s = smooth(((u / 0.92) * K - k) / 0.75),
            to = Math.min(edge, ((k + 1) / (K - 1)) * edge);
          d += (to - d) * s;
          lift = Math.max(lift, 4 * s * (1 - s));
        }
        const p = at(d, j ? -1 : 1);
        p[1] -= 0.06 * lift;
        return { limb: j ? 'rHand' : 'lHand', p, w: smooth(u / 0.12 + 0.3) };
      });
    return {
      key: 'under',
      feet: 'free',
      blend: 0.35,
      over: 1,
      hang: true,
      tilt: [0.14 * Math.sin(u * K * Math.PI * 0.9), 0.07 * Math.sin(u * K * Math.PI)],
      pins,
    };
  }
  move(b, u) {
    // over and onto things: a planned move on the rules' path
    const A = b.act || {};
    if (A.how === 'under') return this.under(b, A, u);
    if (A.rock) return slabPose(this, b, A, u);
    if (!this.plan || this.plan.act !== A) {
      const body = b;
      if (A.yaw !== undefined) b = Object.assign(Object.create(body), { yaw: A.yaw }); // he may still be turning to it: the plan is made for the way the move goes
      const top = A.top ?? A.to?.y ?? b.pos.y,
        up = A.up ?? top - (A.from?.y ?? b.pos.y),
        hand = A.hand || A.to || b.pos,
        how = A.hung
          ? 'hangup'
          : A.how ||
            (b.state === 'vault'
              ? up < 0.7
                ? 'step'
                : up < 1
                  ? 'speed'
                  : 'kong'
              : up < 0.95
                ? 'on'
                : up < 1.3
                  ? 'press'
                  : 'climbup');
      const over = A.m1
        ? (x, z, below, v) => {
            // where a foot goes on the face: not round the belly of a log, where the leg would go through it
            const y = top + hipsAt(A, v + 0.15),
              p = this.face(b, x, z, y - below, 0),
              d = hipsAt(A, v + 0.15, 1) - 0.12,
              s = Math.sin(b.yaw),
              c = Math.cos(b.yaw),
              X = x + s * d,
              Z = z + c * d;
            return p &&
              ![0.35, 0.6, 0.85].some((m) =>
                this.inside(X + (p[0] - X) * m - s * 0.05, y + (p[1] - y) * m, Z + (p[2] - Z) * m - c * 0.05),
              )
              ? p
              : null;
          }
        : null;
      this.plan = planMove(over ? 'climb' : b.state, {
        how: over ? (A.thin ? 'limb' : how === 'press' ? 'press_' + A.entry : A.entry) : how,
        up,
        yaw: b.yaw,
        mirror: A.foot ? A.foot === 'r' : Math.sin(b.ph) < 0,
        hand: b.state === 'vault' ? this.onward(b, A, this.edge(b, hand, top)) : this.edge(b, hand, top),
        face: over || ((x, z, share) => this.face(b, x, z, A.from?.y ?? b.pos.y, up * share)),
      });
      this.plan.act = A;
      if (over) this.plan.part = (q) => partOf(A, q);
      this.plan.id = ++this.plans;
      if (this.world)
        for (const p of this.plan.pins)
          if (p.foot && !p.n) {
            const h = (k) =>
                this.world.support(
                  p.p[0] + Math.sin(b.yaw) * k,
                  p.p[2] + Math.cos(b.yaw) * k,
                  top + 0.6,
                  top + 0.6,
                  SUP,
                ).y,
              g0 = top - 0.25;
            let k = 0;
            if (this.plan.craft) while (k < 0.5 && h(k) < g0) k += 0.05;
            if (k && k < 0.5) {
              p.p[0] += Math.sin(b.yaw) * k;
              p.p[2] += Math.cos(b.yaw) * k;
            }
            const y = h(0),
              up = (v) => (v > y - 0.16 ? v : y - 0.08),
              f = Math.min(y + 0.15, up(h(0.13))),
              g = Math.min(y + 0.15, up(h(-0.05))),
              t = clamp((f - g) / 0.18, -0.6, 0.6);
            p.tilt = Math.atan(t);
            p.p[1] = Math.max(f - 0.13 * t, g + 0.05 * t, y) + 0.008;
          } // feet on what is really there
      if (over && this.world)
        fitMove(this, this.plan, {
          path: (q, o) => {
            upPath(A, q, o);
            o.y += hipsOver(A, q, o);
          },
          yaw: b.yaw,
          T: A.T,
          world: this.world,
          top,
          solid: (x, y, z) => this.inside(x, y, z),
          floor: A.entry === 'stand' || A.entry === 'run' ? A.from.y : undefined,
        });
      if (this.world && this.plan.craft && how === 'on' && A.from && A.to)
        fitMove(this, this.plan, { path: (q, o) => onPath(A, q, o), yaw: b.yaw, T: A.T, world: this.world, top });
      if (this.world && this.plan.craft && b.state === 'vault' && A.from && A.to)
        fitMove(this, this.plan, {
          path: (q, o) => {
            vaultPath(A, q, o);
            o.y += hipsUnder(A, q);
          },
          yaw: b.yaw,
          T: A.T,
          world: this.world,
          top,
        });
      b = body;
    }
    const S = this.S,
      at = playMove(this.plan, u, S, this.clips);
    S.p[0] = (at.crafted ? 0 : S.p[0] * 0.3) + at.side;
    S.p[1] = at.high + (A.m1 ? hipsOver(A, u, b.pos) : at.crafted && b.state === 'vault' ? hipsUnder(A, u) : 0);
    S.p[2] = at.fwd;
    if (at.close > 0) S.p[2] += (this.nearFace(b, at) - at.fwd) * at.close;
    const F = this.plan.fit;
    if (F) {
      const s = Math.sin(b.yaw),
        c = Math.cos(b.yaw),
        x = fitAt(F.d[0], u),
        z = fitAt(F.d[2], u);
      S.p[0] += c * x - s * z;
      S.p[1] += fitAt(F.d[1], u);
      S.p[2] += s * x + c * z;
    }
    return {
      key: 'move' + this.plan.id,
      feet: 'free',
      low: A.how === 'on' && !this.plan.craft,
      quick: at.crafted && !A.m1 ? 0.06 : A.m1 ? 0.11 * clamp(A.T / 1.5, 0.3, 1) : 0,
      lift: F && [fitAt(F.lift[0], u), fitAt(F.lift[1], u)],
      push: F?.push && [fitAt(F.push[0], u), fitAt(F.push[1], u)],
      knees: 0,
      wide: (b.state === 'mantle' && !!A.m1) || (A.how === 'step' && b.state === 'vault') || A.how === 'on',
      blend: this.key === 'climb' ? 0.4 : 0.13,
      tilt: [at.pitch, -at.roll],
      pins: at.pins,
      over: 1 - u,
    };
  }
  // the rules aim at the height of the top; a round thing is only there further in. The first place, along the way he goes, where a hand finds hold
  edge(b, hand, top) {
    if (!this.world) return [hand.x, top, hand.z];
    const s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      h = (k) => this.world.support(hand.x + s * k, hand.z + c * k, top + 0.1, top + 0.1, SUP).y;
    for (let k = -0.2; k < 1; k += 0.04) {
      const y = h(k);
      if (y > top - 0.2 && h(k + 0.08) - y < 0.08) {
        const q = h(k + 0.03),
          in_ = q > y - 0.1 ? 0.03 : 0;
        return [hand.x + s * (k + in_), in_ ? q : y, hand.z + c * (k + in_)];
      }
    }
    return [hand.x, top, hand.z]; // a thin thing may end right behind its edge
  }
  // over a deep thing the hands go down where the shoulders come past, not at its near edge, or the arms would trail behind him
  onward(b, A, p) {
    if (!this.world || !A.from || !A.to) return p;
    const s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      want = A.share
        ? A.share * hyp(A.to.x - A.from.x, A.to.z - A.from.z)
        : 0.36 * hyp(A.to.x - A.from.x, A.to.z - A.from.z) + 0.2,
      h = (k) => this.world.support(p[0] + s * k, p[2] + c * k, p[1] + 0.5, p[1] + 0.5, SUP).y;
    let k = 0,
      y = p[1];
    const at = (p[0] - A.from.x) * s + (p[2] - A.from.z) * c;
    while (at + k < want) {
      const n = h(k + 0.04);
      if (n < y - 0.02) break;
      k += 0.04;
      y = n;
    }
    return [p[0] + s * k, y, p[2] + c * k];
  }
  // the face of the thing in front of him at a height over the ground: from half a metre before (x, z) on, the first place that is solid
  face(b, x, z, y0, h) {
    if (!this.world) return null;
    const s = Math.sin(b.yaw),
      c = Math.cos(b.yaw);
    for (let k = -1.1; k < 0.5; k += 0.05) {
      const X = x + s * k,
        Z = z + c * k;
      if (this.inside(X, y0 + h, Z)) {
        let a = k - 0.05,
          e = k;
        for (let n = 0; n < 4; n++) {
          const m = (a + e) / 2;
          if (this.inside(x + s * m, y0 + h, z + c * m)) e = m;
          else a = m;
        }
        return [x + s * a, y0 + h, z + c * a];
      }
    }
    return null;
  }
  // how far ahead of the rules' place the hips can be, so that thighs, hips and chest are just off the face: a body pulls itself up close to it
  nearFace(b, at) {
    const s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      y = b.pos.y + at.high,
      N = (this.close ||= { x: at.fwd, v: 0, plan: null });
    if (N.plan !== this.plan) {
      N.plan = this.plan;
      N.x = at.fwd;
      N.v = 0;
      N.to = at.fwd;
    }
    let to = Infinity;
    for (const [h, off] of [
      [-0.35, 0.26],
      [-0.1, 0.2],
      [0.15, 0.18],
      [0.4, 0.17],
    ])
      for (let k = 0; k < 1.1; k += 0.05)
        if (k < to + off + 1.2 && this.inside(b.pos.x + s * k, y + h, b.pos.z + c * k)) {
          to = Math.min(to, k - off - Math.max(0, h) * Math.sin(at.pitch));
          break;
        }
    // past the hands his shoulders go behind them, an arm's bend away
    const hand = at.pins.find((p) => !p.foot && p.w > 0.5);
    if (hand) {
      const G = this.G.p,
        l = this.rig.b.lUpperArm * 3,
        m = this.rig.b.rUpperArm * 3,
        up = (G[l + 1] + G[m + 1]) / 2 - G[4],
        on = ((G[l] + G[m]) / 2 - G[3]) * s + ((G[l + 2] + G[m + 2]) / 2 - G[5]) * c,
        dy = y + up - hand.p[1],
        lim = (hand.p[0] - b.pos.x) * s + (hand.p[2] - b.pos.z) * c - Math.sqrt(Math.max(0, 0.3 * 0.3 - dy * dy)) - on;
      if (Math.abs(dy) < 0.3) to = Math.min(to, lim);
    }
    if (to < Infinity) N.to = clamp(to, -0.3, 0.6);
    return follow(N, N.to, 13, this.dt);
  }
  climb(b) {
    if (b.climb.hang) return this.hanging(b);
    const S = this.S,
      c = b.climb,
      t = c.t,
      on = this.key === 'climb';
    this.held = on ? this.held + this.dt : 0;
    const vy = on ? (c.y - this.cy) / this.dt : 0,
      va = on ? wrap(c.ang - this.ca) / this.dt : 0;
    this.cy = c.y;
    this.ca = c.ang;
    this.climbV = Math.abs(vy) > 0.03 ? vy : Math.abs(va) > 0.05 ? 0.051 : 0;
    this.clips.sample('climb_rungs', 1.1, S);
    const H = this.holds.step(
      {
        at: (y) => bole(t, y, BOLE),
        base: t.base,
        low: Math.max(0, this.groundAt2(b.pos.x, b.pos.z) - t.base),
        r: (y) => bole(t, y, BOLE).r,
      },
      c.y,
      c.ang,
      vy,
      va,
      this.dt,
    );
    const up = H.reduce((a, h) => a + (h.p[1] - b.pos.y - h.y) / 4, 0),
      side = H.reduce((a, h) => a + (h.k === 'lFoot' ? 1 : h.k === 'rFoot' ? -1 : 0) * h.p[1], 0);
    S.p[0] = clamp(side * 0.08, -0.05, 0.05);
    S.p[1] = 0.98 + clamp(up * 0.5, -0.1, 0.1);
    S.p[2] = -0.08;
    return {
      key: 'climb',
      feet: 'free',
      splay: this.held > 0.5,
      quick: 0.15,
      blend: 0.3,
      late: this.held < 0.45,
      over: 1,
      tilt: [-0.12, clamp(side * 0.25, -0.12, 0.12)],
      pins: H.map((h) => ({ limb: h.k, foot: h.k.endsWith('Foot'), p: h.p, n: h.n, own: true, w: 1 })),
    };
  }
  // by the hands from an edge or a limb: hand after hand when he goes along it, feet on the face if there is one, and a little swing
  hanging(b) {
    const S = this.S,
      c = b.climb,
      free = c.hang === 'limb',
      to = Math.atan2(-c.nx, -c.nz),
      s = Math.sin(to),
      k = Math.cos(to),
      dt = this.dt;
    b = Object.assign(Object.create(b), { yaw: to }); // he may still be turning to it; the holds are where the edge is
    let H = this.grips;
    if (this.key !== 'hang' || H?.c !== c)
      H = this.grips = {
        c,
        L: [
          ['lHand', 0.24, 0],
          ['rHand', -0.24, 0],
          ['lFoot', 0.15, 0.52],
          ['rFoot', -0.14, 0.44],
        ].map(([limb, side, below]) => ({ limb, side, below, at: null, off: c.s, t: 1 })),
        next: 0,
      };
    const spot = (g, s0) => {
      const a = -(s0 - c.s) + g.side,
        x = c.x + k * a,
        z = c.z - s * a;
      if (g.below) return free ? null : this.face(b, x, z, c.y - 1.08 - g.below, 0);
      return free
        ? [x - s * 0.6 * (c.r ?? 0.08), c.y - 0.02, z - k * 0.6 * (c.r ?? 0.08)]
        : this.edge(b, { x: x - s * 0.02, z: z - k * 0.02 }, c.y);
    }; // c.s grows to his right
    for (const g of H.L)
      if (!g.at) {
        const p = spot(g, g.off);
        g.at = p && { p, from: p };
      }
    const fast = (this.slideV = lerp(this.slideV || 0, Math.abs(c.s - (H.s ?? c.s)) / dt, 0.4)),
      far = (g) => Math.abs(c.s - g.off),
      pair = [
        [0, 3],
        [1, 2],
      ][H.next],
      moving = H.L.some((g) => g.t < 1);
    if (!moving && Math.max(...H.L.map(far)) > 0.1) {
      for (const i of pair) {
        const g = H.L[i];
        g.t = 0;
        g.T = clamp(0.16 / fast, 0.09, 0.3);
        g.was = g.at?.p;
        g.to = c.s + Math.sign(c.s - g.off) * (0.1 + 0.6 * fast * g.T);
        g.off = g.to;
        const p = spot(g, g.to);
        g.at = p && { p, from: g.was || p };
      }
      H.next = 1 - H.next;
    }
    H.s = c.s;
    const bare = !free && !H.L[2].at && !H.L[3].at,
      on = (this.onFace =
        this.key === 'hang'
          ? follow((this.faceS ||= { x: 0, v: 0 }), bare ? 0 : 1, 10, dt)
          : (this.faceS = { x: bare ? 0 : 1, v: 0 }).x);
    if (!free && on < 0.01 && this.clips.has('ledge_hang')) this.clips.sample('ledge_hang', this.t, S);
    else if (free || on < 0.01) pose(this.rig, free ? HANG.free : HANG.edge, 0, S);
    else {
      pose(this.rig, HANG.wall, 0, S);
      if (on < 0.99) {
        if (this.clips.has('ledge_hang')) this.clips.sample('ledge_hang', this.t, this.S2);
        else pose(this.rig, HANG.edge, 0, this.S2);
        this.mix
          .begin()
          .add(S, on + 1e-6)
          .add(this.S2, 1 - on + 1e-6)
          .finish(S);
      }
    } // no face under the edge (boards): the legs hang
    const pins = [];
    for (const g of H.L) {
      g.t = Math.min(1, g.t + dt / (g.T || 0.3));
      if (!g.at) continue;
      const u = smooth(g.t),
        up = Math.sin(Math.PI * g.t) * (g.below ? 0.02 : 0.07),
        o = Math.sin(Math.PI * g.t) * (g.below ? 0.07 : 0.03),
        p = g.at.p.map((v, j) => g.at.from[j] + (v - g.at.from[j]) * u);
      p[1] += up;
      p[0] -= s * o;
      p[2] -= k * o;
      pins.push({ limb: g.limb, foot: !!g.below, wall: !!g.below, p, n: g.below ? [-s, -k] : undefined, w: 1 });
    }
    const sway = c.sway || 0,
      breath = Math.sin(this.t * 1.7) * 0.012;
    S.p[0] = 0;
    S.p[1] = c.y - (free ? 1.07 : 1) - b.pos.y + breath;
    S.p[2] = free ? Math.sin(sway) * 1.05 : lerp(0.2 + Math.sin(sway) * 0.5, -0.02, on);
    if (free) S.p[1] += (1 - Math.cos(sway)) * 1.05;
    return {
      key: 'hang',
      feet: 'free',
      blend: 0.22,
      over: 1,
      hang: true,
      wide: !free && on > 0.5,
      tilt: [free ? -sway * 0.9 : lerp(-sway * 0.45, sway * 0.2, on), 0],
      pins,
    };
  }
  // on a line through the trees (js/move/web.js): one hand holds it, the body hangs from that shoulder. Coming down the legs trail, through
  // the low point they swing ahead, going up the knees come in
  line(b) {
    const { S, S2, clips: C, mix: M } = this,
      L = b.web,
      s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      left = L.hand === 'l',
      sd = left ? 1 : -1,
      y = b.pos.y + 0.98,
      X = L.a.x - b.pos.x,
      Z = L.a.z - b.pos.z,
      Y = L.a.y - b.pos.y - 1.5,
      far = Math.hypot(X, Y, Z) || 1;
    const on = (X * s + Z * c) / far,
      side = (X * c - Z * s) / far,
      up = Y / far,
      k = (this.arc ||= { x: 0, v: 0 }),
      fresh = this.key !== 'line' + L.hand,
      cx = (L.c.x - b.pos.x) * s + (L.c.z - b.pos.z) * c,
      to = clamp(-cx / Math.max(4, L.c.y - y), -1, 1);
    if (fresh) {
      k.x = to;
      k.v = 0;
    }
    follow(k, to, 9, this.dt);
    const down = smooth((0.15 - k.x) / 0.6),
      rise = smooth((k.x - 0.05) / 0.5);
    C.sample('jump_run', 0.62, S, left);
    C.sample('air', this.t * 0.6, S2, !left);
    M.begin()
      .add(S, 0.35 + 0.55 * down)
      .add(S2, 0.2 + 0.6 * rise)
      .finish(S);
    const pitch = clamp(Math.atan2(on, Math.max(0.3, up)) * 0.6, -0.55, 0.7) - 0.16 * rise,
      roll = clamp(-Math.atan2(side, Math.max(0.4, up)) * 0.55, -0.5, 0.5) + (b.bank || 0) * 0.5,
      sp = Math.sin(pitch),
      cp = Math.cos(pitch),
      sr = Math.sin(roll);
    S.p[0] = sr * 0.5;
    S.p[1] = 0.98;
    S.p[2] = -sp * 0.5;
    const h = 0.46,
      lx = 0.17 * sd + -sr * h,
      lz = sp * h + S.p[2],
      G = this.G.p,
      q = this.rig.b[(left ? 'l' : 'r') + 'UpperArm'] * 3,
      W = (this.shoulder ||= [0, 0, 0]),
      est = [c * (S.p[0] + lx) + s * lz, 0.98 + cp * h, -s * (S.p[0] + lx) + c * lz],
      was = this.was; // where that shoulder is: where it was a moment ago, from his place then
    for (let j = 0; j < 3; j++) {
      const now = was && !fresh ? G[q + j] - [was.x, was.y, was.z][j] : est[j];
      W[j] = fresh ? est[j] : W[j] + (now - W[j]) * Math.min(1, 20 * this.dt);
    }
    const sx = b.pos.x + W[0],
      sy = b.pos.y + W[1],
      sz = b.pos.z + W[2];
    const hx = L.a.x - sx,
      hy = L.a.y - sy,
      hz = L.a.z - sz,
      hl = Math.hypot(hx, hy, hz) || 1,
      r = 0.66 - 0.12 * rise,
      g = grip([hx / hl, hy / hl, hz / hl], { x: s, z: c }, sd),
      pins = [
        {
          limb: left ? 'lHand' : 'rHand',
          w: smooth(L.age / 0.12 + 0.25),
          rope: true,
          own: true,
          ...g,
          p: [hx, hy, hz].map((d, j) => [sx, sy, sz][j] + (d / hl) * r - g.palm[j] * 0.037 - g.fingers[j] * 0.02),
        },
      ];
    return { key: 'line' + L.hand, feet: 'free', blend: 0.16, over: 1, tilt: [pitch, roll], pins };
  }
  // let go of one line, not yet on the next: the knees come in over the top of the flight, then he opens out; near the ground the legs reach for it
  glide(b) {
    const { S, S2, clips: C, mix: M } = this,
      K = this.glides,
      left = K.hand === 'l',
      g = this.toLand(b),
      land = (this.reachT = clamp((this.reachT || 0) + ((g < 0.4 && b.vel.y < 0 ? 1 : -1) * this.dt) / 0.25, 0, 1)),
      top = Math.exp(-((b.vel.y / 4.5) ** 2)),
      open = (this.openX ||= { x: 0, v: 0 });
    K.t += this.dt;
    follow(open, 1 - top, 7, this.dt);
    C.sample('air', this.t * 0.6, S2, !left);
    C.sample(land > 0 ? 'land' : 'jump_run', land > 0 ? 0 : 0.62, S, left);
    M.begin()
      .add(S, (land > 0 ? smooth(land) : 0.15 + 0.5 * open.x * smooth(K.t / 0.3)) + 1e-6)
      .add(S2, land > 0 ? 1 - smooth(land) + 1e-6 : 0.6)
      .finish(S);
    return {
      key: 'glide' + K.id + (land > 0 ? 'd' : ''),
      feet: 'free',
      blend: 0.3,
      tilt: [clamp(0.25 - b.vel.y * 0.02, -0.1, 0.5) * (1 - smooth(land)), (b.bank || 0) * 0.6],
    };
  }
  rope(b) {
    // the five points of the swing's own simulation are his hands, shoulders, pelvis, knees and feet
    const { sim, geo } = b.swing,
      at = (i) => {
        const p = sim.P[sim.B[i]],
          w = geo.W(p.x, p.y),
          k = i / 4;
        return [w.x + (b.swing.ox || 0) * k, w.y + (b.swing.oy || 0) * k, w.z + (b.swing.oz || 0) * k];
      },
      hand = at(0),
      top = b.swing.s?.top,
      up = top ? [top.x - hand[0], top.y - hand[1], top.z - hand[2]] : [0, 1, 0],
      l = Math.hypot(...up) || 1;
    if (this.clips.has('rope_hang'))
      this.clips.sample('rope_hang', this.t, this.S); // the spine, head and fingers of a rope hang (Mesh2Motion)
    else this.clips.sample('hang', 0.35, this.S);
    return {
      key: 'rope',
      feet: 'free',
      blend: 0.22,
      rope: { hand, shoulder: at(1), pelvis: at(2), knee: at(3), foot: at(4), s: geo.s, up: up.map((x) => x / l) },
    };
  }

  // ================================================================ 2: what the moment adds
  bend(bones, q, share) {
    // turns a chain of the source by a turn given in the frame of the body, bone by bone, the same share each
    const { rig, GS, S } = this;
    qpart(R, 0, q, 0, share);
    for (const i of bones) {
      qmul(GS.q, i * 4, GS.q, rig.parents[i] * 4, S.r, i * 4);
      turn(rig, S, GS, i, R);
    }
  }
  layers(b, I) {
    if (I.own) return; // such a figure leans and looks by itself
    const { S, rig, GS, gait, F, dt } = this,
      B = rig.b,
      foot = I.feet !== 'free',
      spine = (this.spine ||= [B.spine, B.spine1, B.chest]),
      neck = (this.neck ||= [B.neck, B.head]);
    // ---- the feet, before anything leans: they belong to the ground, not to the trunk
    rig.fk(S, GS);
    this.hips = 0;
    if (foot) {
      const go = I.feet === 'gait',
        turned = go ? wrap(this.th - gait.off) : 0,
        hip = S.p[2],
        hips = (this.hips = turned * (this.sp > 2.6 ? 0.55 : 0.7)),
        s = Math.sin(hips),
        c = Math.cos(hips),
        cx = Math.sin(gait.off),
        cz = Math.cos(gait.off);
      qaxis(Q, 0, 0, 1, 0, turned * 0.85);
      for (const i of [0, 1]) {
        const k = legOf(rig, i)[2],
          f = F[i];
        for (let j = 0; j < 3; j++) f.p[j] = GS.p[k * 3 + j];
        qrot(V, 0, GS.q, k * 4, rig.heel, 0);
        const low = V[1];
        qrot(V, 0, GS.q, k * 4, rig.ball, 0);
        f.h = Math.max(0, f.p[1] + Math.min(low, V[1]));
        if (!go) {
          for (let j = 0; j < 4; j++) f.q[j] = GS.q[k * 4 + j];
          continue;
        }
        const x = f.p[0],
          z = f.p[2] - hip,
          d = x * cx + z * cz,
          ax = x - d * cx,
          az = z - d * cz,
          along = d * gait.stretch; // along the way the clip travels: stretched, and turned to where the body goes; across it: turned with the hips
        f.p[0] = ax * c + az * s + Math.sin(this.th) * along;
        if (!I.log) {
          const sd = i ? -1 : 1,
            own = (0.075 - 0.045 * smooth((this.sp - 1.5) / 4)) * (1 - smooth(Math.abs(Math.sin(this.th)) * 1.6)),
            miss = own - sd * f.p[0];
          if (miss > 0) f.p[0] += sd * miss * (1 - smooth(Math.abs(Math.sin(this.th)) * 1.6));
        }
        f.p[2] = hip - ax * s + az * c + Math.cos(this.th) * along;
        qmul(f.q, 0, Q, 0, GS.q, k * 4);
      }
    }
    this.over.below(b, I);
    // ---- leaning: into the push, against the brake, into the turn. The pelvis goes with it, about the feet; the head stays level
    const lean = !foot
        ? 0
        : b.lean !== undefined
          ? clamp(b.lean - 0.02 * Math.min(this.sp, 6), -0.34, 0.4)
          : clamp(0.5 * Math.atan(this.acc[0] / G0), -0.3, 0.3),
      bank = !foot ? 0 : clamp(-0.62 * Math.atan(this.acc[1] / G0), -0.42, 0.42);
    const room = foot && I.feet !== 'free' ? this.room(b, this.stuck > 0.15 ? lean * 0.45 : lean, bank) : [lean, bank];
    let pitch = follow(this.lean, room[0], room[0] < lean - 0.05 ? 20 : this.stuck > 0.15 ? 6 : 16, dt),
      roll = follow(this.bank, room[1], room[1] !== bank ? 22 : 14, dt);
    if (I.tilt) {
      pitch += I.tilt[0];
      roll += I.tilt[1];
    }
    const want = I.flat ? this.slopeAt(b) : [0, 0],
      k = Math.min(1, 14 * dt);
    for (const j of [0, 1]) this.slope[j] += (want[j] - this.slope[j]) * k;
    if (I.flat) {
      pitch += this.slope[0];
      roll += this.slope[1];
    }
    const squat = I.knees ? clamp(b.squat || 0, 0, 0.46) * I.knees : 0;
    if (squat > 0.005) {
      S.p[1] -= squat * 0.92;
      S.p[2] -= squat * 0.16;
      pitch += squat * 0.25;
      pitchQ(Q, squat * 0.75);
      this.bend(spine, Q, 0.34);
    }
    if (pitch || roll || this.hips) this.tip(foot, I, pitch, roll);
    this.over.above(b, I);
  }
  // Leaning needs room: beside a rock or a trunk he stays upright, or leans a little away, so that shoulder and head do not go into it → [pitch, roll]
  room(b, pitch, roll) {
    const W = this.world,
      o = (this.roomy ||= [0, 0]);
    o[0] = pitch;
    o[1] = roll;
    if (!W) return o;
    const C = this.close(),
      x = b.pos.x,
      z = b.pos.z,
      y = b.pos.y;
    if (!C.obs.some((c) => c.near(x, z, NEAR).d < c.R + 0.75) && !(C.trunks.length && W.nearTrunk(b.pos, 0.75)))
      return o;
    const s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      hit = (p, r, side) => {
        const sp = Math.sin(p),
          sr = Math.sin(r);
        for (const [a, h, f] of ROOM) {
          if (side && a * side < 0) continue;
          const l = a - h * sr,
            u = h * sp + f;
          if (this.inside(x + c * l + s * u, y + h * Math.cos(p) * Math.cos(r), z - s * l + c * u)) return true;
        }
        return false;
      };
    if (!hit(pitch, roll)) return o;
    const l = hit(0, 0, 1) || hit(pitch, roll, 1),
      g = hit(0, 0, -1) || hit(pitch, roll, -1); // on his left, on his right
    if (l !== g)
      for (let k = 0; k <= 8; k++) {
        const to = roll + (l ? 1 : -1) * k * 0.07;
        if (Math.abs(to) > Math.max(0.2, Math.abs(roll))) break;
        o[1] = to;
        if (!hit(pitch, to)) return o;
      }
    for (let k = 1; k <= 6; k++) {
      o[0] = pitch - k * 0.07;
      if (o[0] < -0.12) {
        o[0] = -0.12;
        return o;
      }
      if (!hit(o[0], o[1])) return o;
    }
    return o;
  }
  tip(foot, I, pitch, roll) {
    // the whole body turned about the feet
    const { S, GS, spine, neck } = this,
      q = this.tiltQ;
    pitchQ(q, pitch);
    qaxis(Q, 0, 0, 0, 1, roll);
    qmul(q, 0, Q, 0, q, 0);
    if (!I.tilt) {
      const s = I.flat ? 1 : 0.85;
      qrot(V, 0, q, 0, S.p, 0);
      for (let j = 0; j < 3; j++) S.p[j] += (V[j] - S.p[j]) * s;
    }
    qaxis(Q, 0, 0, 1, 0, this.hips);
    qmul(Q, 0, q, 0, Q, 0);
    qmul(S.r, 4, Q, 0, S.r, 4);
    qmul(GS.q, 4, Q, 0, GS.q, 4);
    if (foot) {
      qaxis(Q, 0, 0, 1, 0, -this.hips);
      this.bend(spine, Q, 0.36);
      if (pitch < 0) {
        pitchQ(Q, -pitch * 0.9);
        this.bend(spine, Q, 0.34);
      } // braking: the hips go back, the chest stays over the knees
      pitchQ(Q, -pitch * (pitch < 0 ? 0.1 : 0.55));
      qaxis(R, 0, 0, 0, 1, -roll * 0.6);
      qmul(this.headQ, 0, R, 0, Q, 0);
      this.bend(neck, this.headQ, 0.5);
    }
  }
  slopeAt(b) {
    const s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      x = b.pos.x,
      z = b.pos.z,
      e = 0.35,
      g = (u, v) => this.groundAt(x + (s * u + c * v) * e, z + (c * u - s * v) * e);
    const most = b.slip || b.scramble ? 1.1 : 0.7;
    return [
      clamp(-Math.atan((g(1, 0) - g(-1, 0)) / (2 * e)), b.slip ? -0.15 : -most, most),
      clamp(Math.atan((g(0, 1) - g(0, -1)) / (2 * e)), -most, most),
    ];
  }

  // ================================================================ 3b: head and chest stay out of what he runs into
  // They go back over the hips as far as they have to, at once; from there they come forward again slowly. What is left, the hips give
  clear(b, snap, dt, changed, flat) {
    // flat: on hands and knees there is no bending back, all of him gives
    const W = this.world;
    if (!W?.real || !W.ballIn) return;
    const C = snap ? (this.back2 = { x: 0, z: 0, px: 0, pz: 0 }) : (this.back2 ||= { x: 0, z: 0, px: 0, pz: 0 }),
      { rig, G, out: O } = this,
      B = rig.b,
      skip = b.surf?.c || null,
      e = snap ? 0 : Math.exp(-7 * dt),
      chain = (this.upper ||= [B.spine, B.spine1, B.chest, B.neck, B.head, B.lClavicle, B.rClavicle]);
    if (changed) C.x = C.z = 0; // the blend goes on from the pose that was shown, and this is in it
    C.x *= e;
    C.z *= e;
    C.px *= e;
    C.pz *= e;
    let a = hyp(C.x, C.z);
    if (a < 1e-3) C.x = C.z = a = 0;
    if (hyp(C.px, C.pz) < 1e-3) C.px = C.pz = 0;
    const back = (x, z) => {
      const l = hyp(x, z);
      if (l < 1e-5) return;
      qaxis(Q, 0, z / l, 0, -x / l, l);
      for (let n = 0; n < 3; n++) {
        qpart(R, 0, Q, 0, 1 / 3);
        turn(rig, O, G, chain[n], R);
        refresh(rig, O, G, chain.slice(n + 1));
      }
    }; // the trunk turned so that its upper end goes toward (x, z)
    if (C.px || C.pz) {
      O.p[0] += C.px;
      O.p[2] += C.pz;
      rig.fk(O, G);
    }
    back(C.x, C.z);
    // out of a trunk he leans to the side he himself is on, not to the one where the head happens to be: or it would be left behind a stem he runs past
    const ball = (x, y, z, r) => {
      W.ballIn(x, y, z, r, HIT, skip);
      if (!HIT.d || !HIT.R) return;
      const ox = b.pos.x - HIT.cx,
        oz = b.pos.z - HIT.cz,
        l = hyp(ox, oz);
      if (l < 0.05) return;
      const nx = ox / l,
        nz = oz / l,
        hx = x - HIT.cx,
        hz = z - HIT.cz,
        on = hx * nx + hz * nz,
        off = hx * nz - hz * nx,
        e = HIT.R * HIT.R - off * off;
      if (e <= 0) return;
      HIT.d = Math.max(0, Math.sqrt(e) - on);
      HIT.nx = nx;
      HIT.nz = nz;
    };
    const deep = () => {
      const h = B.head * 3,
        c = B.chest * 3;
      ball(G.p[h], G.p[h + 1] + 0.07, G.p[h + 2], 0.12);
      if (HIT.d > 0) {
        HIT.l = G.p[h + 1] - G.p[4];
      } else HIT.l = 0;
      const d = HIT.d,
        x = HIT.nx,
        z = HIT.nz,
        l = HIT.l;
      ball(G.p[c], G.p[c + 1] + 0.05, G.p[c + 2], 0.13);
      if (HIT.d > d) HIT.l = G.p[c + 1] - G.p[4];
      else {
        HIT.d = d;
        HIT.nx = x;
        HIT.nz = z;
        HIT.l = l;
      }
      return HIT.d;
    };
    if (!flat && this.sp > 1.5 && a < 0.5) {
      // what his head will meet in the next tenth of a second he leans away from now
      const h = B.head * 3;
      ball(G.p[h] + b.vel.x * 0.1, G.p[h + 1] + 0.07, G.p[h + 2] + b.vel.z * 0.1, 0.13);
      if (HIT.d > 0.01) {
        const g = Math.min(3.5 * dt, (1.25 * HIT.d) / Math.max(0.15, G.p[h + 1] - G.p[4]));
        C.x += HIT.nx * g;
        C.z += HIT.nz * g;
        back(HIT.nx * g, HIT.nz * g);
      }
    }
    let n0x = 0,
      n0z = 0;
    for (let n = 0; n < 4 && deep() > 0.004; n++) {
      const nx = HIT.nx,
        nz = HIT.nz,
        d = HIT.d;
      if (n0x * nx + n0z * nz < -0.2) break;
      n0x = nx;
      n0z = nz; // between two stems there is no better place than the middle
      const room = flat ? 0 : 0.6 - hyp(C.x, C.z),
        g = Math.min(Math.max(0, room), (1.25 * d) / Math.max(0.15, HIT.l));
      if (g > 0.01 && n < 3) {
        C.x += nx * g;
        C.z += nz * g;
        back(nx * g, nz * g);
      } else {
        const px = C.px,
          pz = C.pz,
          s = Math.min(d, 0.15) / d; // a tick moves the hips 15 cm out at most: the push of the loop's four rounds could carry them a metre
        C.px += nx * d * s;
        C.pz += nz * d * s;
        const l = hyp(C.px, C.pz),
          most = flat ? 0.45 : 0.3,
          k = l > most ? most / l : 1;
        C.px *= k;
        C.pz *= k;
        O.p[0] += C.px - px; // the hips go as far as what is kept says, not farther
        O.p[2] += C.pz - pz;
        rig.fk(O, G);
      }
    }
  }

  stoop(b) {
    // under boards or a roof the head stays below them, whatever the pose is on its way to
    const W = this.world;
    if (!W?.real || !W.ceiling || W.ceiling(b.pos) === Infinity) return;
    const { rig, G, out: O } = this,
      h = rig.b.head * 3;
    UNDER.x = G.p[h];
    UNDER.y = b.pos.y;
    UNDER.z = G.p[h + 2];
    const over = G.p[h + 1] + 0.14 - W.ceiling(UNDER);
    if (over > 0) {
      O.p[1] -= Math.min(over, 0.7);
      rig.fk(O, G);
    }
  }

  // ================================================================ 4: feet, pelvis, legs
  stand(b, I, snap, dt, changed) {
    // feet that belong to the ground
    const { rig, G, out: O, feet, yawQ, T } = this,
      s = Math.sin(b.yaw),
      c = Math.cos(b.yaw),
      narrow = I.log ? this.overLine(b) : b.surf && this.world && this.sp < 2.6 ? this.onTop(b) : null;
    qaxis(yawQ, 0, 0, 1, 0, b.yaw);
    this.footW[0] = this.footW[1] = 0;
    for (const i of [0, 1]) {
      const f = this.F[i];
      qmul(T[i], 0, yawQ, 0, f.q, 0);
      feet.move(i, {
        x: b.pos.x + c * f.p[0] + s * f.p[2],
        z: b.pos.z - s * f.p[0] + c * f.p[2],
        qs: T[i],
        h: f.h,
        base: b.pos.y,
        bx: b.surf ? null : b.pos.x,
        bz: b.pos.z,
        on: I.feet === 'stand' || this.gait.down(i, I.phase) >= 0,
        stand: I.feet === 'stand',
        vx: b.vel.x,
        vz: b.vel.z,
        dt,
        snap,
        cut: changed,
        narrow,
      });
    }
    // ---- down until both legs reach; a foot that is about to leave comes up on its toes first
    const most = (rig.thigh + rig.shin) * 0.994;
    let need = 0,
      soft = 0;
    for (const i of [0, 1]) {
      const f = feet.f[i],
        h = legOf(rig, i)[0] * 3,
        short = () => {
          const d = hyp(f.A[0] - G.p[h], f.A[2] - G.p[h + 2]);
          return G.p[h + 1] - f.A[1] - Math.sqrt(Math.max(0.02, most * most - d * d));
        };
      let e = short();
      if (e > 0.01 && f.planted && I.feet === 'gait' && this.gait.down(i, I.phase) > 0.35) {
        const bx = f.A[0] + f.ball[0],
          by = f.A[1] + f.ball[1],
          bz = f.A[2] + f.ball[2],
          ya = feet.yawOf(f.q);
        for (let n = 0, tot = 0; n < 4 && e > 0.006 && tot < 0.5; n++) {
          const a = Math.min(0.16, e / 0.15);
          tot += a;
          qaxis(Q, 0, Math.cos(ya), 0, -Math.sin(ya), a);
          qmul(f.q, 0, Q, 0, f.q, 0);
          qrot(f.ball, 0, f.q, 0, rig.ball, 0);
          qrot(f.heel, 0, f.q, 0, rig.heel, 0);
          f.A[0] = bx - f.ball[0];
          f.A[1] = by - f.ball[1];
          f.A[2] = bz - f.ball[2];
          e = short();
        }
      }
      if (
        f.planted &&
        !f.step &&
        I.feet === 'gait' &&
        !snap &&
        e > this.drop.x + 0.012 &&
        this.gait.down(i, I.phase) > 0.75
      )
        feet.lift(i); // the leg is out: the foot pushes off now, it does not pull the hips down for one last moment
      if (f.planted || f.step) need = Math.max(need, e);
      else {
        const soon = I.feet === 'gait' ? 1 - smooth(this.gait.until(i, I.phase) / 0.25) : 0;
        soft = Math.max(soft, e > 0.04 ? 0.04 + (e - 0.04) * soon : e);
      } // down a hill the next step is deeper: the hips begin to sink while the foot is still on its way
    }
    const d = this.drop,
      to = Math.max(need, soft);
    if (snap) {
      d.x = to;
      d.v = 0;
    } else {
      follow(d, to, to > d.x ? 20 : 12, dt);
      if (d.x < need) {
        d.x = need;
        d.v = Math.max(d.v, 0);
      }
    }
    d.x = Math.min(d.x, 0.45);
    O.p[1] -= d.x;
    rig.fk(O, G);
    for (const i of [0, 1]) {
      // no foot as high as the hips: on a steep face it finds its place farther back
      const f = feet.f[i],
        h = legOf(rig, i)[0] * 3,
        top = Math.max(G.p[h + 1] - 0.3, b.pos.y + 0.18),
        x0 = f.A[0],
        y0 = f.A[1],
        z0 = f.A[2];
      if (y0 <= top) continue;
      f.A[1] = top;
      feet.clear(i, 9);
      if (f.A[1] > top + 1e-3) {
        let a = 0,
          e = 1;
        for (let n = 0; n < 6; n++) {
          const k = (a + e) / 2;
          f.A[0] = lerp(x0, G.p[h], k);
          f.A[2] = lerp(z0, G.p[h + 2], k);
          f.A[1] = top;
          feet.clear(i, 9);
          if (f.A[1] > top + 1e-3) a = k;
          else e = k;
        }
        f.A[0] = lerp(x0, G.p[h], e);
        f.A[2] = lerp(z0, G.p[h + 2], e);
        f.A[1] = top;
        feet.clear(i, 0.2);
      }
      const far = Math.hypot(f.A[0] - x0, f.A[1] - y0, f.A[2] - z0),
        k = snap ? 1 : Math.min(1, (9 * dt) / (far || 1));
      f.A[0] = lerp(x0, f.A[0], k);
      f.A[1] = lerp(y0, f.A[1], k);
      f.A[2] = lerp(z0, f.A[2], k);
      feet.moved(i, x0, z0); // at the speed of a foot
    }
    for (const i of [0, 1]) {
      // a swinging foot that is farther out than the leg is long comes in, it does not float up
      const f = feet.f[i],
        h = legOf(rig, i)[0] * 3,
        dy = G.p[h + 1] - f.A[1],
        dx = f.A[0] - G.p[h],
        dz = f.A[2] - G.p[h + 2],
        far = hyp(dx, dz),
        room = Math.sqrt(Math.max(0.0025, (most + 0.025) ** 2 - dy * dy));
      if (f.planted || far <= room) continue;
      const k = 1 - room / far;
      const x0 = f.A[0],
        z0 = f.A[2];
      f.A[0] -= dx * k;
      f.A[2] -= dz * k;
      feet.moved(i, x0, z0);
      feet.clear(i);
    }
    for (const i of [0, 1]) {
      const f = feet.f[i],
        leg = legOf(rig, i);
      reach(rig, O, G, leg, f.A[0], f.A[1], f.A[2]);
      setWorld(rig, O, G, leg[2], f.q);
      if (b.hitT < 0.25 || Math.abs(this.splay[i]) > 0.01) this.apart(i, leg, b.hitT < 0.25, dt);
    }
  }
  loose(b, I, snap, dt, changed) {
    // feet that go with the body: in the air, lying, on a rope, or held on a point
    const { rig, G, out: O, feet } = this;
    this.drop.x *= Math.exp(-14 * dt);
    this.drop.v = 0;
    if (this.drop.x > 1e-3) {
      O.p[1] -= this.drop.x;
      rig.fk(O, G);
    }
    if (I.rope) {
      hangOn(this, I.rope);
      for (let j = 0; j < 3; j++) {
        this.A.v[j] = snap ? 0 : clamp((O.p[j] - this.before.p[j]) / dt, -14, 14);
        this.A.p[j] = O.p[j];
      }
    }
    if (I.crawl !== undefined) crawlLimbs(this, b, I.crawl);
    for (const i of [0, 1]) {
      const leg = legOf(rig, i),
        k = leg[2],
        held = this.footW[i] > 0.05,
        pin = I.pins?.find((p) => p.foot && p.w > 0.01 && p.limb[0] === (i ? 'r' : 'l'));
      if (pin?.wall && I.wide && this.world) this.upFace(leg, pin);
      if (changed && !pin) this.footW[i] = 0;
      const fresh = this.footW[i] < 0.02,
        hurry = I.wide ? clamp((b.act?.T || 1) / 1.7, 0.25, 1) : 1;
      this.footW[i] += clamp(
        (pin ? pin.w : 0) - this.footW[i],
        -dt / (I.quickFoot ? 0.08 : 0.24 * hurry),
        dt / (I.late ? 0.34 : I.quickFoot ? 0.07 : 0.16 * hurry),
      );
      if (pin) {
        const K = this.footK[i];
        if (fresh) {
          K.last = null;
          K.d = null;
        } else if (K.wall && !pin.wall && I.wide) {
          const A = this.feet.f[i].A;
          K.last = [A[0], A[1] - 0.09, A[2]];
        }
        K.wall = pin.wall;
        this.lastPin[i] = {
          p: shift(K, pin.p, this.footW[i], dt, I.wide && !pin.wall, 1 / hurry),
          n: pin.n,
          wall: pin.wall,
          toes: pin.toes,
          out: pin.out,
          tilt: pin.tilt,
          yaw: pin.yaw ?? b.yaw,
        };
      }
      if (I.lift && I.lift[i] + (I.push?.[i] || 0) > 1e-3) {
        const out = I.push?.[i] || 0;
        for (let j = 0; j < 4; j++) Q[j] = G.q[k * 4 + j];
        const h = leg[0] * 3,
          x = G.p[k * 3] - Math.sin(b.yaw) * out,
          z = G.p[k * 3 + 2] - Math.cos(b.yaw) * out,
          d = hyp(x - G.p[h], z - G.p[h + 2]),
          low = G.p[h + 1] - Math.sqrt(Math.max(0, 0.3 * 0.3 - d * d)),
          y = G.p[k * 3 + 1];
        reach(rig, O, G, leg, x, d < 0.3 && y < low ? Math.min(y + I.lift[i], low) : y + I.lift[i], z);
        setWorld(rig, O, G, k, Q);
      } // over the thing, not through it; but a leg folds only so far
      const on = this.footW[i] > 0.01 && this.lastPin[i];
      if (!on) this.kneeAt[i] = null;
      if (on) {
        footOn(this, i, this.lastPin[i], smooth(this.footW[i]));
        this.steadyKnee(i, leg, snap ? 0 : dt);
      } else if (!I.rope && !(I.over > 0.5 && !I.low) && I.crawl === undefined) {
        // never into the ground
        this.drawIn(i, leg, dt);
        let up = 0;
        for (const p of [rig.heel, rig.ball]) {
          qrot(V, 0, G.q, k * 4, p, 0);
          const X = G.p[k * 3] + V[0],
            Y = G.p[k * 3 + 1] + V[1],
            Z = G.p[k * 3 + 2] + V[2],
            T = this.world ? solidTop(this.close(), X, Z, Y + 0.45) : -Infinity;
          up = Math.max(up, Math.max(T, this.groundAt(X, Z)) - Y);
        }
        let gx = 0,
          gz = 0;
        if (up > 0.04 && this.world) {
          const X = G.p[k * 3],
            Z = G.p[k * 3 + 2],
            e = 0.15,
            g = this.groundAt2.bind(this);
          if (!(this.groundAt(X, Z) > g(X, Z) + 1e-6)) {
            gx = (g(X + e, Z) - g(X - e, Z)) / (2 * e);
            gz = (g(X, Z + e) - g(X, Z - e)) / (2 * e);
          }
        } // out of a steep bank square to it, not straight up
        const to = up / (1 + gx * gx + gz * gz),
          D = this.push[i];
        this.rise[i] = up = Math.max(
          Math.min(to, 0.06),
          this.rise[i] + (Math.min(to, 0.4) - this.rise[i]) * Math.min(1, 25 * dt),
        );
        for (const [n, v] of [
          [0, gx],
          [1, gz],
        ])
          D[n] += (v - D[n]) * Math.min(1, 20 * dt);
        if (up > 0.001) {
          for (let j = 0; j < 4; j++) Q[j] = G.q[k * 4 + j];
          reach(rig, O, G, leg, G.p[k * 3] - D[0] * up, G.p[k * 3 + 1] + up, G.p[k * 3 + 2] - D[1] * up);
          setWorld(rig, O, G, k, Q);
        }
      }
      if (I.wide || I.splay || Math.abs(this.splay[i]) > 0.01) this.apart(i, leg, I.wide || I.splay, dt);
      feet.free(i, G.p.subarray(k * 3, k * 3 + 3), G.q.subarray(k * 4, k * 4 + 4), snap ? 0 : dt);
    }
  }
  // a foot on a face comes up it when the leg is straight: it drags along the bark, it does not stay behind and pull the leg through it
  upFace(leg, pin) {
    const G = this.G.p,
      h = leg[0] * 3,
      most = this.rig.thigh + this.rig.shin + 0.04,
      d = hyp(pin.p[0] - G[h], pin.p[2] - G[h + 2]),
      low = G[h + 1] - Math.sqrt(Math.max(0.01, most * most - d * d));
    if (pin.p[1] >= low) return;
    const y = Math.min(low, G[h + 1] - 0.3),
      p = this.face({ yaw: Math.atan2(-pin.n[0], -pin.n[1]) }, pin.p[0], pin.p[2], y, 0);
    pin.p = p || [pin.p[0], y, pin.p[2]];
  }
  // the knee of a held foot goes round the leg at the speed of a knee: it never flips from one side to the other
  steadyKnee(i, leg, dt) {
    const { rig, G, out: O } = this,
      p = G.p,
      h = leg[0] * 3,
      k = leg[1] * 3,
      f = leg[2] * 3,
      u = [p[f] - p[h], p[f + 1] - p[h + 1], p[f + 2] - p[h + 2]],
      L = Math.hypot(...u) || 1;
    for (let j = 0; j < 3; j++) u[j] /= L;
    const flat = (v) => {
        const d = v[0] * u[0] + v[1] * u[1] + v[2] * u[2],
          o = v.map((x, j) => x - u[j] * d),
          n = Math.hypot(...o);
        return n < 1e-3 ? null : o.map((x) => x / n);
      },
      now = flat([p[k] - p[h], p[k + 1] - p[h + 1], p[k + 2] - p[h + 2]]),
      was = this.kneeAt[i] && flat(this.kneeAt[i]);
    if (!now) return;
    if (was && dt > 0) {
      const X = [
          was[1] * now[2] - was[2] * now[1],
          was[2] * now[0] - was[0] * now[2],
          was[0] * now[1] - was[1] * now[0],
        ],
        a = Math.atan2(X[0] * u[0] + X[1] * u[1] + X[2] * u[2], was[0] * now[0] + was[1] * now[1] + was[2] * now[2]),
        most = 16 * dt,
        over = Math.abs(a) > most ? a - Math.sign(a) * most : 0;
      if (over) {
        for (let j = 0; j < 4; j++) R[j] = G.q[leg[2] * 4 + j];
        qaxis(Q, 0, u[0], u[1], u[2], -over);
        turn(rig, O, G, leg[0], Q);
        rig.fk(O, G, leg.slice(1));
        setWorld(rig, O, G, leg[2], R);
      }
    }
    this.kneeAt[i] = [p[k] - p[h], p[k + 1] - p[h + 1], p[k + 2] - p[h + 2]];
  }
  // a foot that flies by a rock or falls along it: it stays on his side of it, nearer under him
  drawIn(i, leg, dt) {
    if (!this.world || !(this.close().obs.length || this.close().trunks.length)) {
      this.drawn[i] = 0;
      return;
    }
    const { rig, G, out: O, b } = this,
      k = leg[2],
      x = G.p[k * 3],
      y = G.p[k * 3 + 1],
      z = G.p[k * 3 + 2],
      dx = b.pos.x - x,
      dz = b.pos.z - z,
      P = [rig.heel, rig.ball].map((p) => {
        qrot(V, 0, G.q, k * 4, p, 0);
        return [x + V[0], y + V[1] + 0.03, z + V[2]];
      });
    let want = 0;
    if (P.some((p) => this.inside(p[0], p[1], p[2]) && solidTop(this.close(), p[0], p[2], 99) > p[1] + 0.2)) {
      want = 0.1;
      while (want < 1 && P.some((p) => this.inside(p[0] + dx * want, p[1], p[2] + dz * want))) want += 0.1;
    }
    const m = (this.drawn[i] += (want - this.drawn[i]) * Math.min(1, (want > this.drawn[i] ? 24 : 9) * dt));
    if (m < 0.01) return;
    for (let j = 0; j < 4; j++) Q[j] = G.q[k * 4 + j];
    reach(rig, O, G, leg, x + dx * m, y, z + dz * m);
    setWorld(rig, O, G, k, Q);
  }
  // a knee that would be in the rock goes out to its side: the leg turns about the line from hip to ankle, as little as it has to
  apart(i, leg, look, dt) {
    const { rig, G, out: O } = this,
      h = leg[0] * 3,
      k = leg[1] * 3,
      f = leg[2] * 3,
      p = G.p,
      sd = i ? -1 : 1,
      ux = p[f] - p[h],
      uy = p[f + 1] - p[h + 1],
      uz = p[f + 2] - p[h + 2],
      L = Math.hypot(ux, uy, uz) || 1,
      kx = p[k] - p[h],
      ky = p[k + 1] - p[h + 1],
      kz = p[k + 2] - p[h + 2];
    let want = 0;
    const at = (a) => {
        qaxis(Q, 0, ux / L, uy / L, uz / L, a);
        V[0] = kx;
        V[1] = ky;
        V[2] = kz;
        qrot(V, 0, Q, 0, V, 0);
        return V;
      },
      hit = (a) => {
        const v = at(a),
          X = p[h] + v[0],
          Y = p[h + 1] + v[1],
          Z = p[h + 2] + v[2],
          s = Math.sin(this.b.yaw) * 0.05,
          c = Math.cos(this.b.yaw) * 0.05;
        return (
          this.inside(X + s, Y, Z + c) ||
          this.inside(X - v[0] * 0.4 + s, Y - v[1] * 0.4, Z - v[2] * 0.4 + c) ||
          this.inside(X * 0.65 + p[f] * 0.35, Y * 0.65 + p[f + 1] * 0.35, Z * 0.65 + p[f + 2] * 0.35)
        );
      };
    const side =
      Math.abs(this.splay[i]) > 0.02 && this.splaySide[i]
        ? this.splaySide[i]
        : (this.splaySide[i] = (() => {
            const a = at(0.3),
              b = a[0] * Math.cos(this.b.yaw) - a[2] * Math.sin(this.b.yaw),
              c = at(-0.3),
              d = c[0] * Math.cos(this.b.yaw) - c[2] * Math.sin(this.b.yaw);
            return (b - d) * sd > 0 ? 1 : -1;
          })());
    if (look && this.world && hit(0)) {
      want = 1.5;
      for (let a = 0.2; a < 1.5; a += 0.2) {
        if (!hit(a * side)) {
          want = a;
          break;
        }
        if (a < 0.9 && !this.I.splay && !hit(-a * side)) {
          want = -a;
          break;
        }
      }
    }
    const a = (this.splay[i] +=
      (want - this.splay[i]) * Math.min(1, (Math.abs(want) > Math.abs(this.splay[i]) ? 30 : 7) * dt));
    if (Math.abs(a) < 0.01) return;
    for (let j = 0; j < 4; j++) R[j] = G.q[leg[2] * 4 + j];
    qaxis(Q, 0, ux / L, uy / L, uz / L, a * side);
    turn(rig, O, G, leg[0], Q);
    rig.fk(O, G, leg.slice(1));
    setWorld(rig, O, G, leg[2], R);
  }
  // on top of something with a way down beside it: a foot that would come down there comes down on the top, nearer to him
  onTop(b) {
    const low = this.ref - 0.42,
      x0 = b.pos.x,
      z0 = b.pos.z,
      at = (x, z) => this.groundAt(x, z) > low;
    return (x, z) => {
      const e = 0.05,
        dx = x - x0,
        dz = z - z0,
        d = hyp(dx, dz);
      if (d < 1e-3 || at(x + (dx / d) * e, z + (dz / d) * e) || !at(x0, z0)) return [x, z];
      let a = 0,
        k = 1;
      for (let n = 0; n < 5; n++) {
        const m = (a + k) / 2;
        if (at(x0 + dx * m + (dx / d) * e, z0 + dz * m + (dz / d) * e)) a = m;
        else k = m;
      }
      return [x0 + dx * a, z0 + dz * a];
    };
  }
  overLine(b) {
    // feet over the middle of a log or line, a little to their own side
    const surf = b.surf,
      c = surf?.c,
      ax = c ? c.dx : surf?.along?.x,
      az = c ? c.dz : surf?.along?.z,
      ox = c ? c.cx : surf?.P1?.x,
      oz = c ? c.cz : surf?.P1?.z;
    if (ax === undefined || ox === undefined) return null;
    const r = Math.min(0.09, (c ? c.R : surf.half || 0.05) * 0.4);
    return (x, z) => {
      const d = (x - ox) * -az + (z - oz) * ax,
        e = d - clamp(d * 0.4, -r, r);
      return [x + az * e, z - ax * e];
    };
  }
}
