// The athlete's skeleton without any mesh: bone names, rest pose and lengths from assets/character/athlete.json, poses as
// flat number arrays, and where every joint is for a pose. Runs in node and in the page; the picture is made elsewhere
// (js/anim/sink.js) from the same numbers.
//
//   const rig = new Rig(json);  const P = new Pose(rig);      P.r  local turn of every bone (x, y, z, w each), P.p  the pelvis' place
//   rig.fk(P, G);                                             G = new Globals(rig): G.q turns and G.p places in the frame of the pelvis' parent
// Axes: metres, Y up, the figure faces +Z, its left is +X, every bone points along its own +Y.
import { qmul, qrot } from './quat.js';

export class Pose {
  constructor(rig) {
    this.r = new Float64Array(rig.n * 4);
    this.p = new Float64Array(3);
    this.r.set(rig.restR);
    this.p.set(rig.restT.subarray(3, 6));
  }
  copy(o) {
    this.r.set(o.r);
    this.p.set(o.p);
    return this;
  }
}
export class Globals {
  constructor(rig) {
    this.q = new Float64Array(rig.n * 4);
    this.p = new Float64Array(rig.n * 3);
  }
}

export class Rig {
  constructor(json) {
    this.json = json;
    this.names = json.bones;
    this.n = json.bones.length;
    this.parents = Int16Array.from(json.parents);
    this.restT = Float64Array.from(json.restT.flat());
    this.restR = Float64Array.from(json.restR.flat());
    for (let i = 0; i < this.n; i++) {
      const k = i * 4,
        n = Math.hypot(...this.restR.subarray(k, k + 4));
      for (let j = 0; j < 4; j++) this.restR[k + j] /= n;
    }
    const at = (name) => {
      const i = this.names.indexOf(name);
      if (i < 0) throw new Error(`athlete.json has no bone ${name}`);
      return i;
    };
    this.b = Object.fromEntries(Object.entries(json.roles).map(([role, name]) => [role, at(name)])); // rig.b.lThigh → its number
    this.twin = Int16Array.from(this.names, (n) => {
      const m = n.endsWith('_l') ? n.slice(0, -2) + '_r' : n.endsWith('_r') ? n.slice(0, -2) + '_l' : n;
      return at(m);
    }); // the same bone on the other side
    this.thigh = json.lengths.thigh;
    this.shin = json.lengths.shin;
    this.leg = json.lengths.legMax;
    this.upperArm = json.lengths.upperArm;
    this.foreArm = json.lengths.foreArm;
    this.heel = Float64Array.from(json.sole.heelInFoot);
    this.ball = Float64Array.from(json.sole.ballInFoot);
    this.tip = Float64Array.from(json.sole.tipInToe);
    this.palm = Float64Array.from(json.palmInHand);
    this.fingers = this.names
      .map((n, i) => (/^(index|middle|pinky|ring|thumb)_/.test(n) ? i : -1))
      .filter((i) => i >= 0);
    this.isFinger = Uint8Array.from(this.names, (_, i) => +this.fingers.includes(i));
    this.body = this.names.map((_, i) => i).filter((i) => i > 0 && !this.isFinger[i]); // all but root and fingers, parents first
    this.legs = {
      l: [this.b.lThigh, this.b.lShin, this.b.lFoot, this.b.lToe],
      r: [this.b.rThigh, this.b.rShin, this.b.rFoot, this.b.rToe],
    };
    this.arms = {
      l: [this.b.lUpperArm, this.b.lForeArm, this.b.lHand],
      r: [this.b.rUpperArm, this.b.rForeArm, this.b.rHand],
    };
  }
  // the pelvis at P.p with the turn P.r[pelvis]; everything else from it. Fingers are left out (the sink lets three.js do them).
  fk(P, G, list = this.body) {
    const { parents, restT } = this,
      q = G.q,
      p = G.p;
    for (let n = 0; n < list.length; n++) {
      const i = list[n],
        k = i * 4,
        m = i * 3;
      if (i === 1) {
        for (let j = 0; j < 4; j++) q[4 + j] = P.r[4 + j];
        for (let j = 0; j < 3; j++) p[3 + j] = P.p[j];
        continue;
      }
      const a = parents[i];
      qrot(p, m, q, a * 4, restT, m);
      p[m] += p[a * 3];
      p[m + 1] += p[a * 3 + 1];
      p[m + 2] += p[a * 3 + 2];
      qmul(q, k, q, a * 4, P.r, k);
    }
    return G;
  }
  // left and right changed over
  mirror(from, to) {
    for (let i = 0; i < this.n; i++) {
      const a = i * 4,
        b = this.twin[i] * 4;
      to.r[b] = from.r[a];
      to.r[b + 1] = -from.r[a + 1];
      to.r[b + 2] = -from.r[a + 2];
      to.r[b + 3] = from.r[a + 3];
    }
    to.p[0] = -from.p[0];
    to.p[1] = from.p[1];
    to.p[2] = from.p[2];
    return to;
  }
}
