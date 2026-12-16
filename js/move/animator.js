// Today's figure behind the animator seam (what the methods mean: js/anim/interface.js): computePose's joints, followed
// softly by the stylized explorer.
import * as THREE from 'three';
import { StylizedFigure, computePose, JOINT_KEYS } from '../character.js';
import { registerAnimator } from '../anim/interface.js';
import { bodyJoints, poseKind } from './poser.js';
import { STATES } from './common.js';

export { bodyJoints, poseKind, handsOnRope } from './poser.js';

const JOINT_OF = {
  pelvis: 'pelvis',
  chest: 'chest',
  head: 'head',
  eyes: 'head',
  lHand: 'lHa',
  rHand: 'rHa',
  lFoot: 'lFt',
  rFoot: 'rFt',
};
const EYES = new THREE.Vector3(0, 0.06, 0); // from the middle of the head

export class ProceduralAnimator {
  constructor(parent, { gait } = {}) {
    // gait: 'fix' | 'off' forces the stride; left out: what the page's address says
    this.gait = gait;
    this.alpha = 1;
    this.legLength = 0.91; // legLength: hip to foot, straight (js/move/metrics.js)
    this.J = this.J0 = null; // the target joints of the last two ticks; the cameras follow these, not the softer drawn ones
    this.fig = new StylizedFigure({ ghost: false });
    parent.add(this.fig.group);
    this.fig.group.visible = false;
    this.ghost = new StylizedFigure({ ghost: true });
    parent.add(this.ghost.group);
    this.ghost.group.visible = false;
    this.seen = {};
    this.seen0 = null;
    for (const k of JOINT_KEYS) this.seen[k] = new THREE.Vector3();
  }
  update(b, { dt = 1 / 60, snap = false, t = 0 } = {}) {
    const { fig } = this;
    this.J0 = snap ? null : this.J;
    this.J = bodyJoints(b, t, this.gait);
    if (fig.smoothJ && !snap) {
      this.seen0 = this.seen0 || {};
      for (const k of JOINT_KEYS) (this.seen0[k] = this.seen0[k] || new THREE.Vector3()).copy(fig.smoothJ[k]);
    }
    fig.blend(this.J, { dt, snap, blendRate: b.state === 'roll' || b.state === 'swing' ? 28 : 18 });
    if (snap || !this.seen0) this.seen0 = null;
    this.yaw = b.yaw;
    this.alpha = 1;
  }
  draw(alpha = 1) {
    if (!this.fig.smoothJ) return;
    this.alpha = alpha;
    const S = this.fig.smoothJ,
      P = this.seen0;
    if (alpha >= 1 || !P) return this.fig.place(S, { yaw: this.yaw });
    for (const k of JOINT_KEYS) this.seen[k].lerpVectors(P[k], S[k], alpha);
    this.fig.place(this.seen, { yaw: this.yaw });
  }
  anchor(name) {
    const k = JOINT_OF[name];
    if (!k) throw new Error(`no anchor "${name}"`);
    const v = this.alpha < 1 && this.J0 ? this.J0[k].clone().lerp(this.J[k], this.alpha) : this.J[k].clone();
    return name === 'eyes' ? v.add(EYES) : v;
  }
  joints() {
    return this.fig.smoothJ;
  }
  updateGhost(g, { dt, t, ph }) {
    // g = { pos, yaw, code (index in STATES), hands, sp }, see Recorder.ghostAt
    const st = STATES[g.code] || 'ground',
      u = (t * 2) % 1;
    const kind = st === 'swing' ? 'hang' : poseKind(st, g.sp, u);
    this.ghost.update(computePose(kind, g.pos, g.yaw, ph, g.sp, { hands: g.hands, u, t }), {
      dt,
      yaw: g.yaw,
      blendRate: 22,
    });
  }
}
registerAnimator('stylized', (parent, opts) => new ProceduralAnimator(parent, opts));
