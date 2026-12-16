// Moves with contacts, written down as a timeline: which clip at which moment, how high and how far the pelvis is over the path the
// rules move the body on, how the trunk turns, and which hand or foot is on which point from when to when.
//
//   const plan = planMove('vault', { how, up, hand, top, to, yaw, mirror });     → { kind, how, track, high, pitch, roll, pins }
//   const at = playMove(plan, u, S, clips);                                      fills pose S; → { high, fwd, pitch, roll, pins: [{ limb, w, p }] }
// u runs 0..1 over the time of the rules (b.act.t / b.act.T), so the picture always ends when the rules do.
// A plan is data: a crafted vault replaces one entry of PLANS and nothing else. Points come from the rules' own targets.
import { Pose } from './skeleton.js';
import { Mixer } from './clips.js';
import { smooth, clamp } from './quat.js';
import { pose, sample } from './craft.js';
import { VAULTS } from './plans-vault.js';
import { CLIMBS, ONTO } from './plans-climb.js';

// through the points [[u, value], ...], easing in and out of each
export function curve(K, u) {
  if (!K) return 0;
  if (u <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++)
    if (u <= K[i][0])
      return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * smooth((u - K[i - 1][0]) / (K[i][0] - K[i - 1][0]));
  return K[K.length - 1][1];
}

// track: [u, clip, time in it]. Between two entries of the same clip it plays, between two clips it blends.
// high: pelvis over the feet's path (m); fwd: ahead of it; pitch forward, roll to the left hand's side (rad); side: the pelvis to the left (m)
// hands / feet: [limb, from, to, sideways (m, + left), ahead of the hand point (m)]
// wall: [foot, from, to, sideways, how high up the face of the thing, as a share of its height]: where he pushes off it on the way up
// close: [from, full, until, gone]: the hips go in to the face, as near as a body gets to it (js/anim/performer.js, nearFace)
const PLANS = {
  vault: VAULTS,
  mantle: {
    ...ONTO,
    press: {
      track: [
        [0, 'jump_up', 0.62],
        [0.12, 'jump_up', 0.76],
        [0.24, 'climb_up_1m', 0.12],
        [0.38, 'climb_up_1m', 0.2],
        [0.56, 'climb_rungs', 3.6],
        [0.84, 'climb_rungs', 3.8],
        [1, 'walk_slow', 0.1],
      ],
      high: [
        [0, 0.9],
        [0.08, 0.8],
        [0.24, 0.88],
        [0.5, 0.74],
        [0.78, 0.7],
        [1, 0.86],
      ],
      close: [0.06, 0.2, 0.55, 0.9],
      pitch: [
        [0, 0],
        [0.24, 0.12],
        [0.45, 0.45],
        [0.66, 0.5],
        [0.86, 0.22],
        [1, 0.08],
      ],
      hands: [
        ['lHand', 0.1, 0.56, 0.24, 0.08],
        ['rHand', 0.12, 0.52, -0.24, 0.08],
      ],
      wall: [['lFoot', 0.2, 0.5, 0.14, 0.34]],
      feet: [
        ['rFoot', 0.42, 1, -0.12, 0.2],
        ['lFoot', 0.82, 1, 0.12, 0.28],
      ],
    },
    // bend, spring up to the edge, feet onto the face and walk up it while the arms pull, chest over, press, a foot up between the hands, stand
    climbup: {
      track: [
        [0, 'jump_up', 0.55],
        [0.06, 'jump_up', 0.7],
        [0.12, 'jump_up', 0.87],
        [0.2, 'climb_rungs', 2.1],
        [0.34, 'climb_rungs', 2.55],
        [0.5, 'climb_rungs', 2.9],
        [0.66, 'climb_rungs', 3.3],
        [0.76, 'climb_rungs', 3.6],
        [0.88, 'climb_rungs', 3.8],
        [1, 'walk_slow', 0.1],
      ],
      high: [
        [0, 0.92],
        [0.06, 0.78],
        [0.13, 1],
        [0.22, 0.96],
        [0.45, 0.84],
        [0.64, 0.78],
        [0.84, 0.66],
        [1, 0.86],
      ],
      fwd: [
        [0, -0.04],
        [0.15, -0.06],
        [1, 0],
      ],
      close: [0.1, 0.22, 0.7, 0.95],
      pitch: [
        [0, 0],
        [0.12, -0.02],
        [0.22, 0.05],
        [0.4, 0.15],
        [0.62, 0.55],
        [0.78, 0.6],
        [0.9, 0.3],
        [1, 0.08],
      ],
      roll: [
        [0.12, 0],
        [0.24, 0.1],
        [0.36, -0.1],
        [0.5, 0.06],
        [0.6, 0],
      ],
      hands: [
        ['lHand', 0.1, 0.75, 0.24, 0.06],
        ['rHand', 0.12, 0.72, -0.24, 0.06],
      ],
      wall: [
        ['rFoot', 0.2, 0.36, -0.14, 0.2],
        ['lFoot', 0.27, 0.48, 0.14, 0.38],
        ['rFoot', 0.41, 0.6, -0.14, 0.56],
        ['lFoot', 0.53, 0.74, 0.13, 0.68],
      ],
      feet: [
        ['rFoot', 0.66, 1, -0.12, 0.2],
        ['lFoot', 0.87, 1, 0.12, 0.28],
      ],
    },
  },
};
PLANS.mantle.hangup = {
  ...PLANS.mantle.climbup,
  track: [[0, 'hang', 0.5], [0.12, 'hang', 0.6], [0.3, 'climb_rungs', 2.55], ...PLANS.mantle.climbup.track.slice(5)],
  high: [[0, 0.98], [0.12, 0.98], ...PLANS.mantle.climbup.high.slice(4)],
  pitch: [[0, 0.02], [0.22, 0.05], ...PLANS.mantle.climbup.pitch.slice(3)], // the same for one who hangs there already
  hands: [
    ['lHand', -0.1, 0.75, 0.24, 0.06],
    ['rHand', -0.1, 0.72, -0.24, 0.06],
  ],
};
export const MOVES = { vault: PLANS.vault, mantle: PLANS.mantle };
PLANS.climb = CLIMBS; // up over an edge with the hands on it, how 'run' | 'stand' | 'hung' | 'air': its hips are where the rules have them, so it is no plan by itself

// targets: how, up (m), hand [x, y, z] (the middle of the edge), yaw (where the body faces), mirror (the other hand leads)
export function planMove(kind, t) {
  const how =
      kind === 'mantle' && t.how === 'on' && t.up < 0.66
        ? 'hop'
        : kind === 'vault' && t.how === 'step' && t.up < 0.64
          ? 'stride'
          : t.how,
    K = PLANS[kind]?.[how];
  if (!K) throw new Error(`no plan for ${kind} ${t.how}`);
  const s = Math.sin(t.yaw),
    c = Math.cos(t.yaw),
    pin = ([limb, from, to, side, on]) => {
      if (t.mirror) {
        limb = (limb[0] === 'l' ? 'r' : 'l') + limb.slice(1);
        side = -side;
      }
      return {
        limb,
        from,
        to,
        p: [t.hand[0] + c * side + s * on, t.hand[1], t.hand[2] - s * side + c * on],
        foot: limb.endsWith('Foot'),
      };
    };
  const wall = t.face
    ? (K.wall || [])
        .map(([limb, from, to, side, share]) => {
          const q = pin([limb, from, to, side, 0]),
            at = t.face(q.p[0], q.p[2], share, Math.max(0, from));
          return at && { ...q, p: at, n: [-s, -c], wall: true };
        })
        .filter(Boolean)
    : []; // face(x, z, share) → the point of the wall there, or null
  return { kind, how, mirror: !!t.mirror, ...K, pins: [...(K.hands || []), ...(K.feet || [])].map(pin).concat(wall) };
}

let A = null,
  B = null,
  M = null;
export function playMove(plan, u, S, clips) {
  if (!M || M.n !== clips.rig.n * 4) {
    A = new Pose(clips.rig);
    B = new Pose(clips.rig);
    M = new Mixer(clips.rig);
  }
  if (plan.craft) return playCraft(plan, u, S, clips.rig);
  const K = plan.track;
  let i = 1;
  while (i < K.length - 1 && u > K[i][0]) i++;
  const a = K[i - 1],
    b = K[i],
    w = clamp((u - a[0]) / (b[0] - a[0]), 0, 1);
  if (a[1] === b[1]) clips.sample(a[1], a[2] + (b[2] - a[2]) * w, S, plan.mirror);
  else {
    clips.sample(a[1], a[2], A, plan.mirror);
    clips.sample(b[1], b[2], B, plan.mirror);
    M.begin()
      .add(A, 1 - smooth(w) + 1e-9)
      .add(B, smooth(w) + 1e-9)
      .finish(S);
  }
  const side = plan.mirror ? -1 : 1;
  return {
    side: curve(plan.side, u) * side,
    high: curve(plan.high, u),
    fwd: curve(plan.fwd, u),
    close: plan.close
      ? smooth((u - plan.close[0]) / (plan.close[1] - plan.close[0])) *
        smooth((plan.close[3] - u) / (plan.close[3] - plan.close[2]))
      : 0,
    pitch: curve(plan.pitch, u),
    roll: curve(plan.roll, u) * side,
    pins: plan.pins.map((p) => ({
      limb: p.limb,
      foot: p.foot,
      p: p.p,
      n: p.n,
      wall: p.wall,
      w: smooth((u - p.from) / 0.1 + 1) * smooth((p.to - u) / 0.1 + 1) * (u > p.from - 0.1 && u < p.to + 0.1 ? 1 : 0),
    })),
  };
}
// the same for a plan made of angles; plan.part: the share of the time → the time of the plan, when that has parts of its own (js/anim/craft.js): the turn of the body is in the pose already
const weight = (p, u, r) =>
  smooth((u - p.from) / r + 1) * smooth((p.to - u) / r + 1) * (u > p.from - r && u < p.to + r ? 1 : 0);
function playCraft(plan, u, S, rig) {
  const r = plan.part ? 0.16 : 0.09;
  if (plan.part) u = plan.part(u);
  const side = plan.mirror ? -1 : 1,
    H = plan.craft.hips;
  pose(rig, plan.craft, u, S, plan.mirror);
  return {
    crafted: true,
    high: sample(H, u, 0),
    fwd: sample(H, u, 1),
    side: sample(H, u, 2) * side,
    close: 0,
    pitch: 0,
    roll: 0,
    pins: plan.pins.map((p) => ({
      limb: p.limb,
      foot: p.foot,
      p: p.p,
      n: p.n,
      wall: p.wall,
      tilt: p.tilt,
      w: weight(p, u, r) * (p.max ?? 1),
    })),
  };
}
