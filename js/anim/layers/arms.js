// Arms and hands: they drive a start, reach out on a log, steady a flight and a stumble, hang loose when he stands, and the
// fingers open before they take hold and close on it.
import { follow } from '../blend.js';
import { Pose } from '../skeleton.js';
import { bounce } from './body.js';
import { Grip, gripFor } from '../hands.js';
import { qmul, qlerp, qnorm, qaxis, clamp, smooth, lerp } from '../quat.js';

const Q = new Float64Array(4),
  R = new Float64Array(4),
  TAU = Math.PI * 2;
// how far each finger closes when the hand does, and how it spreads: [share of the curl per joint], spread (rad)
const FINGER = {
  index: [0.85, 0.9, 0.8, 0.06],
  middle: [1, 1, 0.9, -0.1],
  ring: [1.1, 1.05, 0.95, -0.26],
  pinky: [1.2, 1.1, 1, -0.4],
  thumb: [0.14, 0.34, 1, 0],
};

export class Arms {
  constructor(L) {
    this.L = L;
    const { rig } = L.P;
    this.B = new Pose(rig);
    this.side = ['l', 'r'].map((s) => ({
      sd: s === 'l' ? 1 : -1,
      clav: rig.b[s + 'Clavicle'],
      up: rig.b[s + 'UpperArm'],
      fore: rig.b[s + 'ForeArm'],
      hand: rig.b[s + 'Hand'],
      name: s + 'Hand',
      fingers: rig.fingers
        .filter((i) => rig.names[i].endsWith('_' + s))
        .map((i) => {
          const [f, n] = rig.names[i].split('_');
          return {
            i,
            f: 'imrpt'.indexOf(f === 'pinky' ? 'p' : f[0]),
            j: +n - 1,
            k: FINGER[f][+n - 1],
            spread: n === '01' ? FINGER[f][3] : 0,
          };
        }),
    }));
    this.reset();
  }
  reset() {
    Object.assign(this, {
      log: { x: 0, v: 0 },
      curl: [
        { x: 0.45, v: 0 },
        { x: 0.45, v: 0 },
      ],
      open: { x: 0.3, v: 0 },
      sway: { x: 0, v: 0 },
      drop: { x: 0, v: 0 },
      trip: 0,
      tripT: 0,
      fly: { x: 0, v: 0 },
      wheel: 0,
      ease: { x: 0, v: 0 },
      drive: { x: 0, v: 0 },
      shake: 0,
      shakeIn: 7,
      drift: 0,
      slid: 0,
    });
  }
  stumble(a) {
    if (a > this.trip) {
      this.trip = a;
      this.tripT = 0;
    }
  }
  hear(b, e) {
    if (e.type === 'land') this.drop.v += Math.min(7, 0.9 * e.vy);
    if (e.type === 'footstep' && (b.state === 'balance' || b.state === 'line'))
      this.sway.v += (this.L.rand() - 0.5) * (1.6 + 0.9 * e.speed); // every step on a log wants to be put right
  }
  // an arm, in the frame of the body: out to its side, forward, and the elbow
  move(s, out, fwd, bend) {
    const { P } = this.L,
      { S, GS, rig } = P;
    qmul(GS.q, s.clav * 4, GS.q, rig.parents[s.clav] * 4, S.r, s.clav * 4);
    if (out || fwd) {
      qaxis(Q, 0, 0, 0, 1, s.sd * out);
      qaxis(R, 0, 1, 0, 0, -fwd);
      qmul(Q, 0, Q, 0, R, 0);
      P.bend([s.up], Q, 1);
    }
    if (bend) {
      qaxis(Q, 0, 1, 0, 0, bend);
      qmul(S.r, s.fore * 4, S.r, s.fore * 4, Q, 0);
      qnorm(S.r, s.fore * 4);
    }
  }
  apply(b, I) {
    const { L, side } = this,
      { P } = L,
      { S, dt, sp, clips } = P,
      st = b.state,
      E = L.effort,
      ph = b.ph / TAU,
      held = I.pins?.length || I.rope || I.crawl !== undefined;
    // ---- on a log or a line the arms are the balancing pole, also when he runs along it
    const on = follow(this.log, I.log ? (P.gait.set === 'balance' && I.key === 'go' ? 0.0 : 0.8) : 0, 7, dt),
      wob = bounce(this.sway, 5.5, 0.35, dt);
    if (on > 0.01) {
      clips.at('balance_walk', ph, this.B);
      for (const s of side)
        for (const i of [s.clav, s.up, s.fore, s.hand]) qlerp(S.r, i * 4, S.r, i * 4, this.B.r, i * 4, on * 0.85);
    }
    // ---- standing: loose, a little away from the body, never quite still. After hard work he shakes them out
    const ease = follow(this.ease, I.key === 'stand' && !b.prep ? 1 : 0, 6, dt);
    this.drift += dt;
    if (L.calm > 0 && (this.shakeIn -= dt) < 0) {
      this.shakeIn = L.between(14, 30) - 8 * E;
      this.shake = 1.25;
    }
    if (L.calm === 0) {
      this.shake = 0;
      this.shakeIn = Math.max(this.shakeIn, 2.5);
    }
    const shk = this.shake > 0 ? smooth((1.25 - this.shake) / 0.25) * smooth(this.shake / 0.3) : 0;
    this.shake = Math.max(0, this.shake - dt);
    // ---- running: they drive the start and the hill, and cross less on the way down
    const go = I.feet === 'gait' && !I.log,
      drive = follow(
        this.drive,
        go ? clamp((P.acc[0] - 1.5) / 5, 0, 1) * 0.34 + clamp(b.grade || 0, 0, 0.5) * 0.3 : 0,
        8,
        dt,
      ),
      steep = go ? clamp(-(b.grade || 0) - 0.12, 0, 0.5) * 0.9 * smooth(sp / 2) : 0;
    // ---- in the air: up and out as he leaves, forward for the landing; long falls make them circle
    const air = st === 'air',
      u = P.airU ?? 0,
      T = (P.airT ?? 0) + (P.left ?? 0),
      fly = follow(this.fly, air ? 1 : 0, air ? 14 : 9, dt),
      far = smooth((T - 0.85) / 0.5);
    if (air) this.wheel += dt * 7.5;
    // ---- a stumble: both fly out, one after the other
    let trip = 0;
    if (this.trip > 0) {
      this.tripT += dt;
      const t = this.tripT / (0.35 + 0.35 * this.trip);
      trip = t < 1 ? this.trip * Math.sin(Math.PI * Math.min(1, Math.sqrt(t))) : 0;
      if (t >= 1) this.trip = 0;
    }
    const drop = clamp(bounce(this.drop, 13, 0.5, dt), -0.3, 0.5),
      lift = 0.02 + 0.075 * E,
      breath = L.body.air;
    side.forEach((s, i) => {
      let out = 0,
        fwd = 0,
        bend = 0;
      const sgn = i ? 1 : -1,
        swing = Math.cos(TAU * ph) * sgn; // the right arm is forward when the left foot lands
      qaxis(Q, 0, 0, 0, 1, s.sd * (breath * lift - drop * 0.18 + E * 0.05 * ease));
      P.S && this.shrug(s, Q);
      if (st === 'slide' && i) {
        const a = (this.slid += dt * (3 + sp)),
          k = clamp(sp / 4, 0, 1);
        out += k * 0.16 * Math.sin(a * 0.9);
        fwd += k * 0.24 * Math.sin(a * 0.62 + 1);
      } // the free arm rides the bumps
      if (!held) {
        if (ease > 0.01) {
          const a = this.drift * 0.5 + i * 2.1,
            sv = L.body.side.x * s.sd;
          out += ease * (0.07 + 0.015 * Math.sin(a * 1.3) - 0.02 * sv);
          fwd += ease * (0.04 + 0.03 * Math.sin(a) + 0.05 * E);
          bend += ease * (0.2 + 0.03 * Math.sin(a * 0.7 + 1) + 0.12 * E);
          if (shk) {
            bend += shk * (0.3 + 0.22 * Math.sin(this.shake * 34 + i));
            out += shk * 0.12;
          }
        }
        fwd += drive * swing;
        bend += drive * 0.5 * (go ? 1 : 0);
        out += steep + wob * s.sd * 0.5;
        if (steep) bend += steep * 0.6;
        if (fly > 0.01 && I.crafted) {
          const w = this.wheel + i * 2.2;
          out += fly * far * (0.15 + 0.3 * Math.sin(w));
          fwd += fly * far * 0.45 * Math.cos(w);
        } // the flight has its own arms; only a long fall makes them circle
        else if (fly > 0.01) {
          const w = this.wheel + i * 2.2,
            leap = P.jump?.run,
            hop = P.jump && !leap ? 0.35 : 1,
            lead = leap && i === (P.jump.foot === 'r' ? 1 : 0),
            own = P.jump?.own ?? 1;
          if (leap) {
            const up = smooth((u + 0.1) / 0.2) * smooth((0.6 - u) / 0.35),
              mid = Math.sin(Math.PI * clamp(u * 1.1, 0, 1)),
              down = smooth((u - 0.6) / 0.4);
            fwd += fly * ((lead ? 0.6 : -0.18) * up * own + (lead ? -0.3 : 0.12) * down);
            out += fly * (0.3 * mid * own + (lead ? 0.08 : 0.18) * mid + 0.16 * down);
            bend += fly * ((lead ? 0.25 : 0) * up - 0.35 * mid);
            out += fly * far * (0.35 + 0.3 * Math.sin(w));
            fwd += fly * far * 0.45 * Math.cos(w);
          } else {
            out += fly * (0.42 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * hop + far * (0.35 + 0.3 * Math.sin(w)));
            fwd += fly * (hop * 0.5 * smooth((u - 0.45) / 0.5) * (i ? 1 : 0.75) + far * 0.45 * Math.cos(w));
            bend += fly * 0.25 * smooth((u - 0.5) / 0.5);
          }
        }
        out += trip * (0.75 + 0.25 * Math.sin(this.tripT * 14 + i * 2.4));
        fwd += trip * 0.55 * Math.sin(this.tripT * 11 + i * Math.PI) + drop * 0.3;
        bend += trip * 0.15 + Math.max(0, -drop) * 0.4;
        this.move(s, out, fwd, bend);
      }
      this.fingers(s, i, b, I, shk);
    });
  }
  shrug(s, q) {
    const { P } = this.L,
      { S, GS, rig } = P;
    qmul(GS.q, s.clav * 4, GS.q, rig.parents[s.clav] * 4, S.r, s.clav * 4);
    P.bend([s.clav], q, 1);
  }
  // closed (0 flat .. 1 a fist) and spread, by what the hand is for
  fingers(s, i, b, I, shk) {
    const { L, open } = this,
      { P } = L,
      { S, rig, dt, sp } = P,
      pin = I.pins?.find((p) => p.limb === s.name),
      st = b.state;
    let c = lerp(0.34, 0.5, smooth(sp / 5)),
      w = 0.35,
      q = 9;
    if (I.rope) {
      c = 1;
      w = 0;
      q = 18;
    } else if (st === 'climb') {
      c = 0.26;
      w = 0.7;
    } else if (pin) {
      const on = pin.w > 0.6;
      c = on ? (I.hang ? 0.55 : 0.1) : 0.12;
      w = on ? 0.6 : 1;
      q = 20;
    } else if (st === 'vault' || st === 'mantle' || st === 'roll' || st === 'stun') {
      c = 0.2;
      w = 0.7;
      q = 14;
    } else if (st === 'air') {
      c = 0.2;
      w = 0.85;
      q = 12;
    } else if (I.log) {
      c = 0.16;
      w = 0.8;
    } else if (st === 'slide' || st === 'crawl') {
      c = 0.14;
      w = 0.6;
    } else if (L.calm > 0) {
      c =
        0.34 +
        0.07 * Math.sin(this.drift * 0.37 + i * 1.7) +
        0.1 * Math.max(0, Math.sin(this.drift * 0.83 + i * 2.6) - 0.75) * 4 -
        shk * 0.2;
    }
    if (this.trip > 0) {
      c = 0.12;
      w = 0.9;
    }
    const k = follow(this.curl[i], c, q, dt),
      sp1 = i ? open.x : follow(open, w, 10, dt);
    const g = (s.grip ||= new Grip());
    g.step(gripFor(I, st, pin), dt);
    for (const f of s.fingers) {
      g.turn(Q, f.f, f.j, f.k * k * 1.45, f.spread * sp1, s.sd);
      qmul(S.r, f.i * 4, rig.restR, f.i * 4, Q, 0);
    }
  }
}
