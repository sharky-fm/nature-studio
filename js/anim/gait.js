// Walking and running from the captured strides: the clips nearest to the body's speed, all at the same moment of the stride,
// mixed. The moment (phase: 0 = the left foot lands) comes from the rules, which count distance, so feet and footsteps agree;
// the stride is made longer or shorter until a foot on the ground stands still under a body of exactly this speed.
import { Pose, Globals } from './skeleton.js';
import { Mixer } from './clips.js';
import { clamp, smooth } from './quat.js';
import { sprint } from './plans-sprint.js';

const SETS = {
  walk: ['walk_slow', 'walk', 'walk_fast'],
  run: ['jog', 'run', 'run_fast', 'sprint'],
  back: ['walk_back'],
  runBack: ['jog_back'],
  sideL: ['strafe_walk_l', 'strafe_jog_l'],
  sideR: ['strafe_walk_r', 'strafe_jog_r'],
  crouch: ['crouch_walk'],
  balance: ['balance_walk'],
};
const LATER = { wire: ['tightrope'] }; // from the second pack (Mesh2Motion), there once it is fetched: until then the balance walk
const FACING = { back: Math.PI, runBack: Math.PI, sideL: Math.PI / 2, sideR: -Math.PI / 2 }; // which way a set travels, seen from the body (+ = to its left)

// when each foot is down, as shares of the cycle → [[from, to] of the left, of the right]; `to` may pass 1
function contactOf(I) {
  const T = I.duration,
    side = (list, around) => {
      const L = list
          .map(([a, b]) => [a / T, b / T])
          .map(([a, b]) => (a < around - 0.35 ? [a + 1, b + 1] : [a, b]))
          .sort((p, q) => p[0] - q[0]),
        M = [];
      for (const [a, b] of L) {
        const e = M[M.length - 1];
        if (e && a - e[1] < 0.1) e[1] = Math.max(e[1], b);
        else M.push([a, b]);
      }
      return M.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
    };
  return [side(I.contacts.l, 0), side(I.contacts.r, 0.5)];
}

export class Gait {
  constructor(rig, clips) {
    this.rig = rig;
    this.clips = clips;
    this.mix = new Mixer(rig);
    this.P = new Pose(rig);
    this.run = 0;
    this.set = 'walk';
    this.contact = [
      [0, 0.6],
      [0.5, 1.1],
    ];
    this.stretch = 1;
    this.off = 0;
    this.grade = 0; // grade: the slope he runs on (+ up)

    this.sets = Object.fromEntries(Object.entries(SETS).map(([k, names]) => [k, this.setOf(names)]));
    const [la, ra] = this.sets.run[3].c;
    la[1] = 0.2;
    ra[1] = ra[0] + 0.2; // the hand-made sprint leaves the ground earlier than a person
  }
  setOf(names) {
    const I = this.clips.info;
    return names.map((n) => ({ name: n, v: I[n].speed, cycle: I[n].cycle, c: contactOf(I[n]), x: this.beside(n) }));
  }
  // how far beside its own line a captured runner keeps his hips on average (up to 10 cm): taken off, or they jump sideways where the speed goes from one clip to the next
  beside(name) {
    let x = 0;
    for (let i = 0; i < 16; i++) {
      this.clips.at(name, i / 16, this.P);
      x += this.P.p[0] / 16;
    }
    return x;
  }
  // Which way of moving fits: speed v, direction th against the body's facing (rad, + left), how hard it speeds up.
  // → true when it changed in a way that needs a blend
  choose(v, th, push, dt, style) {
    const was = this.set,
      a = Math.abs(th);
    if (style && !this.sets[style] && LATER[style]?.every((n) => this.clips.has(n)))
      this.sets[style] = this.setOf(LATER[style]);
    if (style) this.set = this.sets[style] ? style : 'balance';
    else {
      const going = was === 'back' || was === 'runBack',
        side = was === 'sideL' || was === 'sideR';
      if (a > (going ? 1.75 : 2.1)) this.set = v > (was === 'runBack' ? 1.1 : 1.4) ? 'runBack' : 'back';
      else if (a > (side ? 0.75 : 0.95) && v < (side ? 2.2 : 1.8)) this.set = th > 0 ? 'sideL' : 'sideR';
      else this.set = 'go';
    }
    const runs = v > (this.run > 0.5 ? 1.9 : push > 2 ? 1.3 : 2.1) ? 1 : 0,
      step = dt / 0.16;
    this.run = this.run < runs ? Math.min(runs, this.run + step) : Math.max(runs, this.run - step);
    return was !== this.set;
  }
  // fills S (feet under a body at the origin, facing +z) for the phase. cycle: how far the body goes per stride
  pose(S, v, phase, cycle) {
    const M = this.mix.begin(),
      C = this.contact,
      add = (set, w) => {
        if (w < 1e-3) return;
        const L = this.sets[set];
        let k = 0;
        while (k < L.length - 2 && v > L[k + 1].v) k++;
        const one = (n, u) => {
          if (u < 1e-3) return;
          const own = n.name === 'sprint' ? smooth((v - 5.2) / 1.1) * (1 - smooth((this.grade - 0.36) / 0.2)) : 0;
          if (own < 1) {
            this.clips.at(n.name, phase, this.P);
            this.P.p[0] -= n.x;
            M.add(this.P, w * u * (1 - own) + 1e-9);
          }
          if (own > 0) M.add(sprint(this.rig, this.P, phase, this.grade), w * u * own);
          reach += n.cycle * w * u;
          for (const s of [0, 1])
            for (const e of [0, 1])
              D[s][e] +=
                (n.c[s][e] - (e && own ? 0.03 * smooth((v - 6.9) / 1.2 + Math.max(0, this.grade) * 2) : 0)) * w * u;
        }; // the faster, the shorter a foot is down
        if (L.length === 1) return one(L[0], 1);
        const u = smooth(clamp((v - L[k].v) / (L[k + 1].v - L[k].v), 0, 1));
        one(L[k], 1 - u);
        one(L[k + 1], u);
      };
    let reach = 0;
    const D = [
        [0, 0],
        [0, 0],
      ],
      w = smooth(this.run);
    if (this.set === 'go') {
      add('walk', 1 - w);
      add('run', w);
    } else add(this.set, 1);
    M.finish(S);
    this.contact = D;
    this.stretch = clamp(cycle / (reach || 1), 0.25, 1.8);
    this.off = FACING[this.set] || 0;
    return S;
  }
  // is this foot (0 left, 1 right) on the ground at a phase; → how far into its stance (0..1), or -1
  down(side, phase) {
    const [a, b] = this.contact[side];
    let u = phase - a;
    u -= Math.floor(u);
    return u < b - a ? u / (b - a) : -1;
  }
  until(side, phase) {
    const u = this.contact[side][0] - phase;
    return u - Math.floor(u);
  } // the share of a cycle until it comes down again
}
