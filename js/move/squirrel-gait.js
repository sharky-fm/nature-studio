// His feet: which gait at which speed, when each of the four is down, and the place on the skin where it stands. Read by the figure (js/anim/squirrel.js) and by the claws one hears.
//   const G = new Gait(skin);   G.step(me, dt)      me: js/move/squirrel.js. Writes me.sq.gait, phase, stride, foot
import { SQUIRREL as SIZE } from './squirrel-size.js';
import { V, set, clamp, mix } from './squirrel-skin.js';

// when a foot is down, in shares of a stride: [from, to]; front left, front right, hind left, hind right. A bound: the hind feet together, flight, the front feet one shortly after the other
const DOWN = {
  walk: [
    [0.27, 0.95],
    [0.77, 1.45],
    [0.02, 0.7],
    [0.52, 1.2],
  ],
  trot: [
    [0.5, 0.98],
    [0.0, 0.48],
    [0.02, 0.5],
    [0.52, 1.0],
  ],
  bound: [
    [0.5, 0.72],
    [0.55, 0.78],
    [0.0, 0.27],
    [0.03, 0.3],
  ],
};
const { stand, reach, stride, speed } = SIZE,
  D = V(),
  N = V();
export const WAIT = 0.033; // s: when the gait changes, a foot in the air comes down this much later: it has to get there first
export const footBlank = () => ({ on: true, x: 0.5, y: 0.5, z: 0.5, nx: 0.5, ny: 0.5, nz: 0.5, t: 0.5 });
export const strideOf = (gait, v) =>
  gait === 'walk'
    ? stride.walk * (0.75 + 0.5 * clamp(v / speed.walk, 0, 1.6))
    : gait === 'trot'
      ? stride.trot * (0.6 + (0.5 * v) / speed.trot)
      : mix(stride.bound[0], stride.bound[1], clamp((v - 1) / (speed.most - 1), 0, 1));

export class Gait {
  constructor(skin) {
    this.S = skin;
    this.o = skin.contact();
    this.up = 0;
    this.wait = 0;
  }
  // the place of foot i on the skin, ahead of his middle by `more` beyond where it stands at rest
  place(me, i, more, f) {
    const front = i < 2,
      q = front ? stand.front : stand.hind,
      left = i % 2 === 0,
      c = me.c,
      o = this.o;
    o.x = c.x;
    o.y = c.y;
    o.z = c.z;
    o.nx = c.nx;
    o.ny = c.ny;
    o.nz = c.nz;
    o.limb = c.limb;
    o.s = c.s;
    o.r = c.r;
    const a = q.ahead + more,
      k = a < 0 ? -1 : 1;
    set(D, me.face.x * k, me.face.y * k, me.face.z * k);
    this.S.walk(o, D, Math.abs(a));
    // to the side: square to the way he goes and to the skin there; on thin wood the feet hold its flanks
    set(N, o.nx, o.ny, o.nz);
    const s = left ? 1 : -1,
      w = Math.min(q.side, 0.35 * q.side + o.r * 1.1);
    set(D, (N.y * D.z - N.z * D.y) * k * s, (N.z * D.x - N.x * D.z) * k * s, (N.x * D.y - N.y * D.x) * k * s);
    this.S.walk(o, D, w);
    f.x = o.x;
    f.y = o.y;
    f.z = o.z;
    f.nx = o.nx;
    f.ny = o.ny;
    f.nz = o.nz;
  }
  lift(me) {
    for (const f of me.sq.foot)
      if (f.on) {
        f.on = false;
        f.t = 0;
      }
  }
  step(me, dt) {
    const q = me.sq,
      v = me.v,
      F = q.foot;
    for (let i = 0; i < 4; i++) F[i].t += dt;
    if (me.mode !== 'skin') {
      if (me.mode === 'swing') {
        for (let i = 0; i < 4; i++) {
          if (!F[i].on) {
            F[i].on = true;
            F[i].t = 0;
          }
          this.place(me, i, 0, F[i]);
        }
      } else this.lift(me);
      return;
    }
    const was = q.gait,
      still = v < 0.05;
    let g = was;
    this.wait -= dt;
    if (me.landT > 0) g = 'land';
    else if (still) g = me.calm > 1.5 && me.flatHere ? 'sit' : 'cling';
    else if (was === 'bound' ? v > 0.95 : v > 1.15) g = 'bound';
    else if (was === 'trot' || was === 'bound' ? v > 0.5 : v > 0.6) g = 'trot';
    else g = 'walk';
    if (g !== was) {
      q.gait = g;
      if (g === 'bound') q.phase = 0;
      if (g !== 'land' && was !== 'land') this.wait = WAIT;
    } // out of a landing too: his hind feet come down now, ahead of him
    if (g === 'land' && v > 1) {
      q.stride = strideOf('bound', v);
      for (let i = 0; i < 4; i++) {
        const f = F[i];
        if (i > 1) {
          if (f.on) {
            f.on = false;
            f.t = 0;
          }
        } else if (f.on) this.keep(me, i, f);
        else if (me.landT > me.landFor - 0.02) {
          this.place(me, i, 0.8 * reach.front[0], f);
          f.on = true;
          f.t = 0;
        }
      }
      return;
    } // fast: the front feet take him, and are left behind at once
    if (g === 'cling' || g === 'sit' || g === 'land') {
      q.stride = 0.1;
      this.settle(me, g === 'land');
      return;
    }
    const L = (q.stride = strideOf(g, v)),
      p0 = q.phase,
      p1 = p0 + (v * dt) / L,
      T = DOWN[g];
    q.phase = p1 % 1;
    let steps = 0;
    for (let i = 0; i < 4; i++) {
      const [a, b] = T[i],
        f = F[i],
        p = q.phase,
        on = (p >= a && p < b) || p < b - 1;
      if (on === f.on) {
        if (on) this.keep(me, i, f);
        continue;
      }
      if (on && this.wait > 0) continue;
      f.on = on;
      f.t = 0;
      if (!on) continue;
      const [most, least] = i < 2 ? reach.front : reach.hind,
        half = ((b - a) * L) / 2;
      this.place(me, i, clamp(half, 0, Math.min(most, -least)), f);
      steps++; // it comes down ahead and is left behind by as much
    }
    if (steps && (g !== 'walk' || v > 0.3)) {
      this.up += steps;
      if (g === 'bound' ? F[2].t === 0 || F[0].t === 0 : true) me.tell('step');
    }
  }
  // a foot on the ground that the body has left as far behind as a leg reaches (fast; a sharp turn) lets go
  keep(me, i, f) {
    const q = i < 2 ? stand.front : stand.hind,
      c = me.c,
      x = f.x - c.x,
      y = f.y - c.y,
      z = f.z - c.z,
      d = Math.sqrt(x * x + y * y + z * z),
      a = x * me.face.x + y * me.face.y + z * me.face.z;
    if (d > Math.abs(q.ahead) + (i < 2 ? 0.06 : 0.1) || a < (i < 2 ? -0.03 : -0.139)) {
      f.on = false;
      f.t = 0;
    }
  }
  // he stands: each foot where it belongs; one that is off it (he turned, he has just stopped) is lifted and set down there, two at a time
  settle(me, all) {
    const F = me.sq.foot;
    let moving = 0;
    for (const f of F) if (!f.on) moving++;
    for (let i = 0; i < 4; i++) {
      const f = F[i],
        q = i < 2 ? stand.front : stand.hind;
      if (!f.on) {
        if ((f.t > 0.05 && this.wait <= 0) || (all && (i < 2 || f.t > 0.07 + me.landFor * 0.2))) {
          this.place(me, i, 0, f);
          f.on = true;
          f.t = 0;
        }
        continue;
      }
      const c = me.c,
        a = me.face,
        u = me.up,
        ex = f.x - c.x,
        ey = f.y - c.y,
        ez = f.z - c.z,
        al = ex * a.x + ey * a.y + ez * a.z - q.ahead,
        l = i % 2 ? 1 : -1,
        sx = a.y * u.z - a.z * u.y,
        sy = a.z * u.x - a.x * u.z,
        sz = a.x * u.y - a.y * u.x,
        si = ex * sx + ey * sy + ez * sz - l * Math.min(q.side, 0.35 * q.side + c.r * 1.1);
      if (al * al + si * si > 0.028 * 0.028 && moving < 2) {
        f.on = false;
        f.t = 0;
        moving++;
      }
    }
  }
}
