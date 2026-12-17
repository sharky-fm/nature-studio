// How he swims (the pose of body.state 'swim', js/move/swim.js): treading water upright, the breaststroke and the crawl lying on the water,
// under it the frog kick and, fast, the dolphin kick with the arms ahead; and the moves of the water dance on top of those: the barrel roll
// round his long axis, the dolphin wave down the whole body, the somersault tucked, the spin upright with the arms wide. Climbing out: the
// hands on the edge, a press, a knee up.
//   case 'swim': return swimPose(performer, body);     → the source of the Performer: S in the frame of the body, +X left, +Y up, +Z ahead
// Reads body.swim: { style, stroke, pitch, roll, flip, spin, wave, open, tuck, out } and nothing else; writes P.S only. Made by hand from how
// these strokes go (arms and legs as directions); once Mesh2Motion's swimming clips are there (assets/anim/m2m-clips.glb, CC0) the crawl,
// the breaststroke (on top and under the water) and treading water are those real strokes instead, faded in and out as the style changes;
// the moves of the water dance and climbing out stay hand-made, and the game still lays the body on the water (pitch, roll).
import { aim, turn } from './ik.js';
import { follow } from './blend.js';
import { qaxis, qmul, qmulInv, qnorm, clamp } from './quat.js';

const { sin, cos, max, sqrt, PI } = Math;
const Q = new Float64Array(4),
  Q2 = new Float64Array(4),
  TILT = new Float64Array(4);
const MID = 0.92; // m: his middle over body.pos (js/move/swim.js SWIM.mid)
const STILL = {
  style: 'tread',
  stroke: 0,
  pitch: 0.3,
  roll: 0,
  flip: 0,
  spin: 0,
  wave: 0,
  open: 0,
  tuck: 0,
  out: null,
};

const CLIP = { tread: 'swim_tread', breast: 'swim_breast', glide: 'swim_breast', crawl: 'swim_crawl' }, // 'fly' (dolphin kick) stays hand-made
  CLIPS = ['swim_tread', 'swim_breast', 'swim_crawl'],
  MEAN = new Map();
// a swimming clip at phase u, the whole body turned from how the clip lies on average (the line from the hips to the neck, the line from
// the right hip to the left) to standing: the game lays him down itself
function clipPose(P, name, u, out) {
  const C = P.clips,
    rig = P.rig,
    B = rig.b;
  let m = MEAN.get(name);
  if (!m) {
    const G = P.GS,
      up = [0, 0, 0],
      left = [0, 0, 0];
    for (let i = 0; i < 24; i++) {
      C.at(name, i / 24, out);
      rig.fk(out, G);
      for (let j = 0; j < 3; j++) {
        up[j] += G.p[B.neck * 3 + j] - G.p[B.hips * 3 + j];
        left[j] += G.p[B.lThigh * 3 + j] - G.p[B.rThigh * 3 + j];
      }
    }
    const n = (v) => {
        const l = Math.hypot(...v) || 1;
        return v.map((x) => x / l);
      },
      Y = n(up),
      d = left[0] * Y[0] + left[1] * Y[1] + left[2] * Y[2],
      X = n(left.map((x, j) => x - d * Y[j])),
      Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
    MEAN.set(name, (m = fromAxes(X, Y, Z)));
  }
  C.at(name, u, out);
  qmulInv(out.r, 4, m, 0, out.r, 4); // the pelvis, and with it the whole body, turned back by the clip's mean lie
  return out;
}
// the turn whose matrix has the columns X, Y, Z
function fromAxes(X, Y, Z) {
  const t = X[0] + Y[1] + Z[2],
    q = new Float64Array(4);
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    q.set([(Y[2] - Z[1]) / s, (Z[0] - X[2]) / s, (X[1] - Y[0]) / s, 0.25 * s]);
  } else if (X[0] > Y[1] && X[0] > Z[2]) {
    const s = Math.sqrt(1 + X[0] - Y[1] - Z[2]) * 2;
    q.set([0.25 * s, (Y[0] + X[1]) / s, (Z[0] + X[2]) / s, (Y[2] - Z[1]) / s]);
  } else if (Y[1] > Z[2]) {
    const s = Math.sqrt(1 + Y[1] - X[0] - Z[2]) * 2;
    q.set([(Y[0] + X[1]) / s, 0.25 * s, (Z[1] + Y[2]) / s, (Z[0] - X[2]) / s]);
  } else {
    const s = Math.sqrt(1 + Z[2] - X[0] - Y[1]) * 2;
    q.set([(Z[0] + X[2]) / s, (Z[1] + Y[2]) / s, 0.25 * s, (X[1] - Y[0]) / s]);
  }
  return qnorm(q, 0);
}
function dir(rig, S, G, bone, x, y, z, share = 1) {
  const l = sqrt(x * x + y * y + z * z) || 1;
  aim(rig, S, G, bone, x / l, y / l, z / l, share);
}
const mix3 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
const ease = (x) => {
  x = clamp(x, 0, 1);
  return x * x * (3 - 2 * x);
};
// a left arm (upper arm, forearm) or leg (thigh, shin) for every stroke at phase u (0..1); x is mirrored for the right
function strokeOf(style, u, side) {
  if (style === 'crawl') {
    // one arm reaches ahead (over his head) and pulls down under him to the hip, then comes back over the water, the elbow high
    const a = (u + (side < 0 ? 0.5 : 0)) % 1,
      th = a * 2 * PI,
      under = sin(th) > 0;
    const up = [0.18, cos(th), sin(th) * (under ? 0.9 : 0.6)],
      fore = under ? [0.1, cos(th) * 1.1, sin(th) * 0.7 + 0.15] : [0.35, cos(th) + 0.2, -0.25];
    const kick = sin((u * 6 + (side < 0 ? 0.5 : 0)) * PI) * 0.22;
    return { up, fore, thigh: [0.05, -1, kick], shin: [0.03, -1, kick * 1.4 - 0.08] };
  }
  if (style === 'breast' || style === 'glide') {
    // the pull out and round to the chest, the hands shoot ahead together, then the frog kick, then the glide
    const deep = style === 'glide' ? 1 : 0;
    let up, fore;
    if (u < 0.35) {
      const v = ease(u / 0.35);
      up = mix3([0.12, 1, 0.12], [0.75, 0.35 - 0.6 * deep, 0.45], v);
      fore = mix3([0.08, 1, 0.12], [0.35, -0.1 - 0.7 * deep, 0.9], v);
    } else if (u < 0.55) {
      const v = ease((u - 0.35) / 0.2);
      up = mix3([0.75, 0.35 - 0.6 * deep, 0.45], [0.25, 0.75, 0.6], v);
      fore = mix3([0.35, -0.1 - 0.7 * deep, 0.9], [0.0, 1, 0.3], v);
    } else {
      const v = ease((u - 0.55) / 0.2);
      up = mix3([0.25, 0.75, 0.6], [0.12, 1, 0.12], v);
      fore = mix3([0.0, 1, 0.3], [0.08, 1, 0.12], v);
    }
    // legs: the heels come up behind (knees bent, wide), sweep out and round, and close
    const k =
      u < 0.4 ? ease(u / 0.4) * 0.15 : u < 0.62 ? 0.15 + ease((u - 0.4) / 0.22) * 0.85 : 1 - ease((u - 0.62) / 0.25);
    const thigh = [0.06 + 0.3 * k, -1, 0.35 * k],
      shin = [0.08 + 0.5 * k, -1 + 1.0 * k, -0.75 * k];
    return { up, fore, thigh, shin };
  }
  if (style === 'fly') {
    const s = sin(u * 2 * PI);
    return {
      up: [0.07, 1, 0.08],
      fore: [0.03, 1, 0.05],
      thigh: [0.06, -1, 0.3 * s],
      shin: [0.05, -1, 0.3 * s - 0.35 * max(0, sin(u * 2 * PI - 0.9))],
    };
  }
  // treading water: the hands scull before him, the legs pedal round
  const s = sin(u * 2 * PI);
  return {
    up: [0.85, -0.15, 0.45 + 0.2 * s],
    fore: [0.5, -0.05, 0.75 + 0.45 * sin(u * 4 * PI)],
    thigh: [0.18, -0.75, 0.42 + 0.3 * s],
    shin: [0.1, -1, -0.15 - 0.35 * s],
  };
}

export function swimPose(P, b) {
  const rig = P.rig,
    W = b.swim && b.swim.style ? b.swim : STILL,
    S = P.S,
    G = P.GS,
    B = rig.b,
    t = P.t || 0,
    style = W.style || 'tread',
    u = ((((W.stroke || 0) / (2 * PI)) % 1) + 1) % 1;
  S.r.set(rig.restR);
  S.p.set(rig.restT.subarray(3, 6));
  rig.fk(S, G);
  const open = clamp(W.open || 0, 0, 1),
    tuck = clamp(W.tuck || 0, 0, 1),
    wave = clamp(W.wave || 0, 0, 1),
    out = W.out ? clamp(W.out.t / (W.out.T || 1), 0, 1) : 0,
    press = W.out ? ease(out / 0.5) * (1 - ease((out - 0.75) / 0.25)) : 0;
  // ---- the back: a wave runs down it when he kicks like a dolphin, and more in the dolphin wave
  const flow = (style === 'fly' ? 0.16 : 0.03) + 0.3 * wave,
    ph = (W.stroke || 0) + (wave > 0.01 ? t * 7 : 0);
  for (const [bone, lag] of [
    [B.chest, 0],
    [B.spine1, 0.9],
    [B.spine, 1.8],
  ]) {
    qaxis(Q, 0, 1, 0, 0, flow * sin(ph - lag) + 0.12 * tuck - 0.08 * press);
    turn(rig, S, G, bone, Q);
    rig.fk(S, G);
  }
  // the head: up out of the water when he treads or swims the breaststroke, along the body under it, to the side to breathe in the crawl
  const lying = clamp((W.pitch || 0) / (PI / 2), 0, 1.6),
    look =
      style === 'tread' || W.out
        ? -0.1
        : style === 'breast'
          ? -0.75 * lying * (0.6 + 0.4 * sin(u * 2 * PI))
          : style === 'glide' || style === 'fly'
            ? 0.1
            : -0.2;
  qaxis(Q, 0, 1, 0, 0, look * 0.55);
  turn(rig, S, G, B.neck, Q);
  rig.fk(S, G);
  qaxis(Q, 0, 1, 0, 0, look * 0.45);
  turn(rig, S, G, B.head, Q);
  if (style === 'crawl') {
    qaxis(Q2, 0, 0, 1, 0, 0.9 * max(0, sin(u * 2 * PI)) ** 2);
    turn(rig, S, G, B.head, Q2);
  }
  rig.fk(S, G);
  // ---- arms and legs
  for (const side of [1, -1]) {
    const L = side > 0,
      sk = strokeOf(style, u, side),
      m = (v) => [v[0] * side, v[1], v[2]];
    let up = sk.up,
      fore = sk.fore,
      thigh = sk.thigh,
      shin = sk.shin;
    if (wave > 0.01) {
      // streamlined: the hands together ahead, the legs together
      up = mix3(up, [0.06, 1, 0.06], wave);
      fore = mix3(fore, [0.02, 1, 0.04], wave);
      thigh = mix3(thigh, [0.05, -1, 0.35 * sin(ph - 2.6)], wave);
      shin = mix3(shin, [0.04, -1, 0.35 * sin(ph - 2.6) - 0.4 * max(0, sin(ph - 3.4))], wave);
    }
    if (open > 0.01) {
      // the arms out wide, the hands open, the legs together and long
      up = mix3(up, [1, 0.08, 0.02], open);
      fore = mix3(fore, [1, 0.12, 0.05], open);
      thigh = mix3(thigh, [0.05, -1, 0.02], open * 0.8);
      shin = mix3(shin, [0.03, -1, -0.04], open * 0.8);
    }
    if (tuck > 0.01) {
      // knees to the chest, the hands round the shins
      up = mix3(up, [0.35, -0.2, 0.9], tuck);
      fore = mix3(fore, [0.15, -0.75, 0.55], tuck);
      thigh = mix3(thigh, [0.14, 0.35, 0.95], tuck);
      shin = mix3(shin, [0.08, -1, 0.15], tuck);
    }
    if (W.out) {
      // the hands on the edge ahead of him, a press, then a knee up onto it
      up = mix3(up, [0.4, -0.6 + 0.9 * (1 - press), 0.7], max(press, out < 0.5 ? ease(out * 4) : 0));
      fore = mix3(fore, [0.2, -0.95, 0.2], press);
      if (L) {
        const knee = ease((out - 0.45) / 0.3) * (1 - ease((out - 0.85) / 0.15));
        thigh = mix3(thigh, [0.15, 0.1, 1], knee);
        shin = mix3(shin, [0.05, -1, 0.05], knee);
      }
    }
    dir(rig, S, G, L ? B.lUpperArm : B.rUpperArm, ...m(up));
    rig.fk(S, G);
    dir(rig, S, G, L ? B.lForeArm : B.rForeArm, ...m(fore));
    rig.fk(S, G);
    dir(rig, S, G, L ? B.lThigh : B.rThigh, ...m(thigh));
    rig.fk(S, G);
    dir(rig, S, G, L ? B.lShin : B.rShin, ...m(shin));
    rig.fk(S, G);
  }
  // ---- the real strokes (Mesh2Motion), where there is one for the style: faded by style, not used in the dance moves or climbing out
  const want = P.clips.has?.(CLIP[style]) ? CLIP[style] : null,
    mixW = (P.swimMix ||= { swim_tread: 0, swim_breast: 0, swim_crawl: 0 }),
    springs = (P.swimSprings ||= Object.fromEntries(CLIPS.map((n) => [n, { x: 0, v: 0 }]))),
    fresh = P.key !== 'swim',
    keep = 1 - Math.max(open, tuck, wave, W.out ? 1 : 0);
  let real = 0;
  for (const n of CLIPS) {
    const f = springs[n],
      to = n === want ? 1 : 0;
    if (fresh) Object.assign(f, { x: to, v: 0 });
    else follow(f, to, 7, P.dt || 1 / 60); // a spring: the change of stroke starts and ends slowly, no limb jerks into it
    real += mixW[n] = clamp(f.x, 0, 1);
  }
  if (real * keep > 0.005) {
    const M = P.mix.begin().add(S, 1 - real * keep + 1e-6);
    for (const n of CLIPS) if (mixW[n] > 0.003) M.add(clipPose(P, n, u, P.S2), mixW[n] * keep);
    M.finish(S);
  }
  // ---- the whole body: how he lies (pitch, the somersault with it), turned round his long axis (the roll, the crawl's rock, the spin)
  const rock = style === 'crawl' ? 0.55 * sin(u * 2 * PI) * (1 - mixW.swim_crawl * keep) : 0,
    pitch = (W.pitch || 0) * (1 - press) + (W.flip || 0),
    round = (W.roll || 0) + (W.spin || 0) + rock;
  qaxis(Q, 0, 0, 1, 0, round);
  qaxis(Q2, 0, 1, 0, 0, pitch);
  qmul(TILT, 0, Q2, 0, Q, 0);
  qmul(S.r, 4, TILT, 0, S.r, 4);
  qnorm(S.r, 4);
  S.p[0] = 0;
  S.p[1] = MID;
  S.p[2] = 0;
  return { key: 'swim', feet: 'free', blend: 0.35, own() {} }; // own: no gaze, no arms swinging, no hands on things: all of it is above
}
