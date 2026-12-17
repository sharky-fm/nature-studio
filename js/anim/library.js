// The athlete in the Move Library (js/move/library-mode.js): takes the whole tick over from the Performer while the library is
// open, the way js/anim/break.js does for breakdance, and shows the move the library's player says, at its moment, on a stage.
//
//   const S = new Studio(performer, poser);   performer.studio = S;   (performer.studio = null gives him back)
//   S.player = player (js/library/player.js);   S.stage = { x, y, z, yaw } (m, rad: the middle of the floor he plays on)
//   S.prop    what the move is about (a block, a ledge, a bar), for the mode to draw, or null
// Recorded moves are posed by js/library/pose.js, the moves of code by js/anim/library-made.js. A change of move, a start
// again, the mirror: dead blending (blend.js), as everywhere else. Nothing of him goes into the floor of the stage.
import { Pose } from './skeleton.js';
import { applyAirTrick } from './tricks.js';
import { poseMade } from './library-made.js';
import { follow } from './blend.js';
import { qaxis, qmul, clamp } from './quat.js';

const BLEND = 0.3, // s: from one move into the next
  SKIN = [
    ['head', 0.11],
    ['chest', 0.11],
    ['hips', 0.1],
    ['lHand', 0.04],
    ['rHand', 0.04],
    ['lForeArm', 0.04],
    ['rForeArm', 0.04],
    ['lFoot', 0.04],
    ['rFoot', 0.04],
    ['lShin', 0.05],
    ['rShin', 0.05],
  ], // m round each part: what stays out of the floor
  Q = new Float64Array(4),
  STILL = [0, 0, 0];

export class Studio {
  constructor(P, poser) {
    this.poser = poser;
    this.player = null;
    this.stage = { x: 0, y: 0, z: 0, yaw: 0 };
    this.X = new Pose(P.rig); // the move at this moment, in the world
    this.S = new Pose(P.rig); // the same in the frame of the stage
    this.lift = { x: 0, v: 0 }; // how far he is lifted out of the floor, as a spring
    this.prop = null;
    this.key = '';
    this.skin = SKIN.map(([role, r]) => [role === 'hips' ? 1 : P.rig.b[role], r]);
  }
  // what the moment of the move is, in the frame of the stage → S; { trick, prop }
  source(P) {
    const N = this.player?.now,
      M = N?.move,
      S = this.S;
    if (!M) {
      P.clips.sample('idle', P.t || 0, S);
      return {};
    }
    if (M.kind === 'made') return poseMade(P, M, N.t, S, N.mirror);
    if (this.poser.can(M)) return this.poser.pose(M, N.t, S, N.mirror);
    P.clips.sample('idle', P.t || 0, S); // its clips are not loaded (yet): he stands
    return {};
  }
  update(P, b, { dt = 1 / 60, snap = false, t = 0 } = {}) {
    const rig = P.rig,
      X = this.X,
      S = this.S,
      G = this.stage,
      D = dt > 0 ? dt : 1 / 60;
    P.t = t;
    const fresh = snap || P.key !== 'library',
      info = this.source(P) || {},
      key = this.player?.now.key || '',
      changed = key !== this.key;
    this.key = key;
    this.prop = info.prop || (info.bar ? { kind: 'bar', h: info.bar, z: 0 } : null);
    // ---- from the stage into the world
    const s = Math.sin(G.yaw),
      c = Math.cos(G.yaw);
    X.r.set(S.r);
    qaxis(Q, 0, 0, 1, 0, G.yaw);
    qmul(X.r, 4, Q, 0, S.r, 4);
    X.p[0] = G.x + c * S.p[0] + s * S.p[2];
    X.p[1] = G.y + S.p[1];
    X.p[2] = G.z - s * S.p[0] + c * S.p[2];
    if (info.trick) {
      this.proxy ||= { rig, clips: P.clips, S2: new Pose(rig), G: P.G, groundAt: null };
      this.proxy.out = X;
      this.proxy.G = this.G2 ||= { q: new Float64Array(P.G.q.length), p: new Float64Array(P.G.p.length) };
      rig.fk(X, this.proxy.G);
      applyAirTrick(this.proxy, { trick: info.trick, yaw: G.yaw });
    }
    // ---- out of the floor: what would go into it lifts him, softly, and lets him down again
    const L = (this.G2 ||= { q: new Float64Array(P.G.q.length), p: new Float64Array(P.G.p.length) });
    rig.fk(X, L);
    let low = 9;
    for (const [j, r] of this.skin) low = Math.min(low, L.p[j * 3 + 1] - r - G.y);
    const want = Math.max(0, -low);
    if (fresh) this.lift.x = want;
    else if (want > this.lift.x) this.lift.x = want;
    else follow(this.lift, want, 12, D);
    X.p[1] += this.lift.x;
    // ---- shown: blended from what was on the screen when the move changed, as the Performer does
    if (fresh || changed) {
      if (snap) P.blend.stop();
      else P.blend.begin(P.out, P.before, D, BLEND, P.A, X.p, STILL);
    }
    const O = P.before;
    P.before = P.out;
    P.out = O;
    O.copy(X);
    P.blend.apply(O, D);
    rig.fk(O, P.G);
    if (info.after) {
      info.after(P, b, D, snap || fresh || changed, G); // a thing in his hands, put on after the pose (js/anim/staff-library.js)
      rig.fk(O, P.G);
    }
    if (snap) P.before.copy(O);
    for (let j = 0; j < 3; j++) {
      P.A.v[j] = snap ? 0 : clamp((O.p[j] - P.A.p[j]) / D, -14, 14);
      P.A.p[j] = O.p[j];
    }
    P.key = 'library';
    P.was = { x: b.pos.x, z: b.pos.z, y: b.pos.y, vx: 0, vz: 0, vy: 0, state: b.state };
    return P;
  }
}
