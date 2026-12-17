// Hands and feet on things: an edge, a rope, bark, the ground under a crawling body. Functions over the Performer A
// (js/anim/performer.js): they change A.out and A.G after the pose is there and before it is shown.
import { reach, refresh, setWorld, aim } from './ik.js';
import { qmul, qrot, qaxis, qbetween, qlerp, qnorm, clamp, smooth, lerp } from './quat.js';

const Q = new Float64Array(4),
  q = new Float64Array(4),
  V = new Float64Array(3),
  V4 = new Float64Array(4),
  HIT = { d: 0.5, nx: 0.5, nz: 0.5, R: 0.5, cx: 0.5, cz: 0.5 },
  TOES_UP = qaxis(new Float64Array(4), 0, 1, 0, 0, -0.75);

// Another thing to hold while the last one is still held: the point goes over to it, it does not jump. K keeps the last point; returns the one to use
export function shift(K, p, w, dt, over = false, quick = 1) {
  // over: from below onto a top: first up before the face, then in over the edge
  const d = (K.d ||= [0, 0, 0]),
    l = K.last,
    off = l ? Math.hypot(p[0] - l[0], p[1] - l[1], p[2] - l[2]) : 0,
    far = off > 0.15;
  if (far) K.rate = off > 0.5 ? 9 : 16; // a long way takes a moment
  if (w < 0.05) d[0] = d[1] = d[2] = 0;
  else if (far) for (let j = 0; j < 3; j++) d[j] += l[j] - p[j];
  const e = Math.exp(-(K.rate || 16) * dt);
  const wait = over && d[1] < -0.05;
  if (wait) d[1] *= Math.exp(-14 * quick * dt);
  else d[1] *= e;
  for (const j of [0, 2]) d[j] *= wait ? 1 : over ? Math.exp(-15 * quick * dt) : e;
  K.last = [p[0], p[1], p[2]];
  return [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
}
// a loose arm on a steep bank: the hand comes out of the hill, the way the hill falls
function outOfHill(A, side, dt, snap) {
  const { rig, G, out: O } = A,
    b = A.b,
    at = (A.armOut ||= { l: 0, r: 0 }),
    W = A.world,
    arm = rig.arms[side],
    k = arm[2] * 3,
    x = G.p[k],
    y = G.p[k + 1],
    z = G.p[k + 2],
    e = 0.2;
  if (!W || b.surf || (at[side] < 1e-3 && W.terrainY(x, z) + 0.05 < y)) {
    at[side] = 0;
    return;
  }
  const gx = (W.terrainY(x + e, z) - W.terrainY(x - e, z)) / (2 * e),
    gz = (W.terrainY(x, z + e) - W.terrainY(x, z - e)) / (2 * e),
    n = 1 + gx * gx + gz * gz,
    deep = Math.max(0, W.terrainY(x, z) + 0.05 - y) / n;
  const d = (at[side] += (Math.min(deep, 0.5) - at[side]) * (snap ? 1 : Math.min(1, 22 * dt)));
  if (d > 1e-3) {
    refresh(rig, O, G, [rig.b[side + 'Clavicle'], ...arm]);
    reach(rig, O, G, arm, x - gx * d, y + d, z - gz * d);
  }
}
// a loose arm beside a rock or a trunk: the hand stays on his side of it
function outOfThings(A, side, dt, snap, held = false) {
  // held: the hand has a hold now, what is left of it fades
  const W = A.world;
  if (!W || !(A.close().obs.length || A.close().trunks.length)) return;
  const { rig, G, out: O } = A,
    arm = rig.arms[side],
    k = arm[2] * 3,
    e = arm[1] * 3,
    K = (A.armIn ||= { l: 0, r: 0 }),
    x = G.p[k],
    y = G.p[k + 1],
    z = G.p[k + 2],
    dx = G.p[3] - x,
    dz = G.p[5] - z,
    l = Math.hypot(dx, dz) || 1;
  const hit = (m) => {
    const X = x + (dx / l) * m,
      Z = z + (dz / l) * m;
    return A.inside(X, y, Z) || A.inside((X + G.p[e]) / 2, (y + G.p[e + 1]) / 2, (Z + G.p[e + 2]) / 2);
  };
  let want = 0;
  if (!held && !A.inside(G.p[arm[0] * 3], G.p[arm[0] * 3 + 1], G.p[arm[0] * 3 + 2])) {
    while (want < 0.6 && hit(want)) want += 0.05;
    want = want >= 0.6 ? 0.45 : want && want + 0.04;
  }
  const m = (K[side] += (want - K[side]) * (snap ? 1 : Math.min(1, (want > K[side] ? 26 : 9) * dt)));
  if (m < 5e-3) return;
  refresh(rig, O, G, [rig.b[side + 'Clavicle'], ...arm]);
  reach(rig, O, G, arm, x + (dx / l) * m, y, z + (dz / l) * m);
}
// Both hands to their points. A pin: { limb: 'lHand', w (0..1), p [x, y, z] where the palm is, and the thing: rope | n [x, z] outward of a trunk | the top of an edge; own: the point moves as a hand does, it is not smoothed again }
export function hands(A, I, dt, snap, changed) {
  const { rig, G, out: O } = A,
    list = I.rope ? A.ropePins : I.crawl !== undefined ? A.crawlPins : I.pins || [];
  for (const side of ['l', 'r']) {
    let pin = list.find((p) => p.limb === side + 'Hand');
    if (pin && pin.w < 0.01) pin = null;
    const limb = side + 'Hand',
      P = (A.pins[limb] ||= { w: 0, pin: null });
    if (
      changed &&
      (!pin || (P.last && Math.hypot(pin.p[0] - P.last[0], pin.p[1] - P.last[1], pin.p[2] - P.last[2]) > 0.35))
    ) {
      P.w = 0;
      P.last = null;
      P.d = null;
    } // the blend carries the hand on from where it was
    P.w = snap ? pin?.w || 0 : pin ? Math.min(pin.w, P.w + dt / (I.quick || 0.11)) : Math.max(0, P.w - dt / 0.14);
    if (pin) {
      P.pin = pin;
      P.yaw = pin.yaw ?? A.b.yaw;
    }
    if (P.w < 0.01 || !P.pin) {
      P.last = null;
      P.elbow = null;
      outOfHill(A, side, dt, snap);
      outOfThings(A, side, dt, snap);
      continue;
    }
    const loose = P.w < 0.9 && A.b.state !== 'climb' && !P.pin.rope && !P.pin.up;
    if (!loose && A.armIn?.[side] > 5e-3) outOfThings(A, side, dt, snap, true);
    const s = Math.sin(P.yaw),
      c = Math.cos(P.yaw),
      arm = rig.arms[side],
      k = arm[2],
      w = smooth(P.w),
      x = P.pin,
      at = x.own ? ((P.last = x.p), (P.d = null), x.p) : shift(P, x.p, P.w, dt),
      sd = side === 'l' ? 1 : -1,
      cl = rig.b[side + 'Clavicle'],
      a = arm[0] * 3;
    refresh(rig, O, G, [cl, ...arm]);
    const hung = smooth((at[1] - G.p[a + 1] + 0.05) / 0.3);
    // which way the fingers point, which way the palm looks, where the elbow goes
    const [fingers, palm, pole] = x.rope
      ? [x.fingers, x.palm, [c * sd * 0.4 - s * 0.5, -0.8, -s * sd * 0.4 - c * 0.5, 0.7 * w]]
      : x.up
        ? [x.up, [-x.n3[0], -x.n3[1], -x.n3[2]], [c * sd * 0.7 - s * 0.45, -0.45, -s * sd * 0.7 - c * 0.45, 0.65 * w]] // flat on a slope, the fingers up it
        : x.n
          ? [
              [-x.n[0] * 0.3 + x.n[1] * sd * 0.5, 0.85, -x.n[1] * 0.3 - x.n[0] * sd * 0.5],
              [-x.n[0], -0.1, -x.n[1]],
              [c * sd * 0.7 + x.n[0] * 0.6, -0.5, -s * sd * 0.7 + x.n[1] * 0.6, 0.6 * w],
            ]
          : [
              [s + c * sd * 0.15, -0.05, c - s * sd * 0.15],
              [0, -1, 0],
              [
                c * sd * lerp(0.7, 0.45, hung) - s * lerp(0.5, 0.9, hung),
                lerp(0.2, -0.7, hung),
                -s * sd * lerp(0.7, 0.45, hung) - c * lerp(0.5, 0.9, hung),
                lerp(0.5, 0.85, hung) * w,
              ],
            ]; // elbows: down while he hangs from it, back and out when he presses
    handTurn(q, fingers, palm, sd);
    qlerp(q, 0, G.q, k * 4, q, 0, w * (x.rope ? 1 : 0.85));
    qrot(V, 0, q, 0, rig.palm, 0);
    const bow = 0.56 * w * (1 - w) * sd;
    let tx = lerp(G.p[k * 3], at[0] - V[0], w) + c * bow,
      ty = lerp(G.p[k * 3 + 1], at[1] - V[1], w),
      tz = lerp(G.p[k * 3 + 2], at[2] - V[2], w) - s * bow; // on its way it goes round the body, not through the shoulder
    const ox = tx - G.p[a],
      oy = ty - G.p[a + 1],
      oz = tz - G.p[a + 2],
      od = Math.hypot(ox, oy, oz);
    if (od < 0.2 && od > 1e-4) {
      const m = 0.2 / od;
      tx = G.p[a] + ox * m;
      ty = G.p[a + 1] + oy * m;
      tz = G.p[a + 2] + oz * m;
    }
    const far = Math.hypot(tx - G.p[a], ty - G.p[a + 1], tz - G.p[a + 2]) - (rig.upperArm + rig.foreArm) * 0.97; // the shoulder gives a little toward a far hold
    if (far > 0) {
      aim(
        rig,
        O,
        G,
        cl,
        tx - G.p[cl * 3],
        ty - G.p[cl * 3 + 1],
        tz - G.p[cl * 3 + 2],
        A.b.state === 'climb' ? clamp(far * 3, 0, 0.7) : clamp(far * 2.2, 0, 0.45),
      );
      refresh(rig, O, G, arm);
    }
    // the elbow goes round the arm toward its side at the speed of an elbow: it never jumps from one side to the other
    const el = arm[1] * 3,
      ux = tx - G.p[a],
      uy = ty - G.p[a + 1],
      uz = tz - G.p[a + 2],
      L = Math.hypot(ux, uy, uz) || 1,
      U = [ux / L, uy / L, uz / L],
      flat = (v) => {
        const d = v[0] * U[0] + v[1] * U[1] + v[2] * U[2],
          o = [v[0] - U[0] * d, v[1] - U[1] * d, v[2] - U[2] * d],
          n = Math.hypot(...o);
        return n < 1e-3 ? null : o.map((x) => x / n);
      };
    const E = flat(P.elbow || [G.p[el] - G.p[a], G.p[el + 1] - G.p[a + 1], G.p[el + 2] - G.p[a + 2]]) ||
        flat(pole) || [0, -1, 0],
      W = flat(pole) || E,
      X = [U[1] * E[2] - U[2] * E[1], U[2] * E[0] - U[0] * E[2], U[0] * E[1] - U[1] * E[0]],
      an = Math.atan2(X[0] * W[0] + X[1] * W[1] + X[2] * W[2], E[0] * W[0] + E[1] * W[1] + E[2] * W[2]),
      go = snap ? an : clamp(an * (1 - Math.exp(-12 * dt)), -11 * dt, 11 * dt),
      co = Math.cos(go),
      si = Math.sin(go);
    P.elbow = [0, 1, 2].map((j) => E[j] * co + X[j] * si);
    P.miss = reach(rig, O, G, arm, tx, ty, tz, { max: 0.995, pole: [...P.elbow, w], firm: true });
    setWorld(rig, O, G, k, q);
    if (loose) outOfThings(A, side, dt, snap); // on its way to a hold or from it the arm goes round the thing, not through it
  }
}
// A hand round a rope: the palm turned in and a little to himself, the fingers across it. up = along the rope (length 1), s = the way he faces, sd = 1 left, -1 right
export function grip(up, s, sd) {
  const across = (v, t) => {
    const d = v[0] * up[0] + v[1] * up[1] + v[2] * up[2];
    return v.map((x, j) => x - d * up[j] + t * up[j]);
  };
  return {
    palm: across([-0.92 * sd * s.z - 0.39 * s.x, 0, 0.92 * sd * s.x - 0.39 * s.z], 0),
    fingers: across([-0.39 * sd * s.z + 0.92 * s.x, 0, 0.39 * sd * s.x + 0.92 * s.z], 0.1),
  };
}
// the turn whose +Y is along the fingers and whose palm (+X of the left hand, sd = 1; -X of the right) looks along pn
export function handTurn(o, fingers, pn, sd) {
  const n = (a) => {
      const l = Math.hypot(...a) || 1;
      return a.map((x) => x / l);
    },
    y = n(fingers),
    d = pn[0] * y[0] + pn[1] * y[1] + pn[2] * y[2],
    x = n([pn[0] - y[0] * d, pn[1] - y[1] * d, pn[2] - y[2] * d]).map((v) => v * sd),
    z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const tr = x[0] + y[1] + z[2];
  if (tr > 0) {
    o[3] = 1 + tr;
    o[0] = y[2] - z[1];
    o[1] = z[0] - x[2];
    o[2] = x[1] - y[0];
  } else if (x[0] > y[1] && x[0] > z[2]) {
    o[3] = y[2] - z[1];
    o[0] = 1 + x[0] - y[1] - z[2];
    o[1] = y[0] + x[1];
    o[2] = z[0] + x[2];
  } else if (y[1] > z[2]) {
    o[3] = z[0] - x[2];
    o[0] = y[0] + x[1];
    o[1] = 1 + y[1] - x[0] - z[2];
    o[2] = z[1] + y[2];
  } else {
    o[3] = x[1] - y[0];
    o[0] = z[0] + x[2];
    o[1] = z[1] + y[2];
    o[2] = 1 + z[2] - x[0] - y[1];
  }
  return qnorm(o, 0);
}

// a foot on a point: flat on top of something, or against a trunk. pin: { p, n? }
export function footOn(A, i, pin, w) {
  const { rig, G, out: O } = A,
    leg = rig.legs[i ? 'r' : 'l'],
    k = leg[2],
    n = pin.n,
    x = pin.p[0] + (n ? n[0] * 0.125 : 0),
    y = pin.p[1] + (n ? 0 : 0.09),
    z = pin.p[2] + (n ? n[1] * 0.125 : 0),
    sd = i ? -1 : 1;
  for (let j = 0; j < 4; j++) q[j] = G.q[k * 4 + j];
  if (pin.wall) {
    // the ball of the foot against a face, the heel lower and behind it, the knee bent toward it
    const s = Math.sin(pin.yaw),
      c = Math.cos(pin.yaw);
    qaxis(Q, 0, 0, 1, 0, pin.yaw);
    qmul(Q, 0, Q, 0, pin.toes === undefined ? TOES_UP : qaxis(V4, 0, 1, 0, 0, -pin.toes), 0);
    qmul(Q, 0, Q, 0, A.flat[i], 0);
    qrot(V, 0, Q, 0, rig.ball, 0);
    reach(
      rig,
      O,
      G,
      leg,
      lerp(G.p[k * 3], pin.p[0] - V[0], w),
      lerp(G.p[k * 3 + 1], pin.p[1] - V[1], w),
      lerp(G.p[k * 3 + 2], pin.p[2] - V[2], w),
      { pole: [c * sd * (pin.out ?? 0.35) + s, 0.3, -s * sd * (pin.out ?? 0.35) + c, 0.7 * w] },
    );
    qlerp(q, 0, q, 0, Q, 0, w);
    setWorld(rig, O, G, k, q);
    return;
  }
  if (n) {
    const s = Math.sin(pin.yaw),
      c = Math.cos(pin.yaw);
    reach(rig, O, G, leg, lerp(G.p[k * 3], x, w), lerp(G.p[k * 3 + 1], y, w), lerp(G.p[k * 3 + 2], z, w), {
      pole: [c * sd + s * 0.5, 0.45, -s * sd + c * 0.5, 0.6 * w],
    });
    setWorld(rig, O, G, k, q);
    return;
  } // knees out, as one climbs a tree
  reach(rig, O, G, leg, lerp(G.p[k * 3], x, w), lerp(G.p[k * 3 + 1], y, w), lerp(G.p[k * 3 + 2], z, w));
  qaxis(Q, 0, 0, 1, 0, pin.yaw);
  if (pin.tilt) {
    qaxis(V4, 0, 1, 0, 0, -pin.tilt);
    qmul(Q, 0, Q, 0, V4, 0);
  }
  qmul(Q, 0, Q, 0, A.flat[i], 0);
  qlerp(q, 0, q, 0, Q, 0, w);
  setWorld(rig, O, G, k, q);
}

// On a rope: trunk, thighs and shins along the points of the swing's simulation; he faces the way the swing goes out. Leaves A.ropePins.
export function hangOn(A, P) {
  const { rig, G, out: O, blend } = A,
    w = blend.on ? smooth(blend.t / blend.T) : 1,
    { s, up } = P,
    to = (a, b) => [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    trunk = to(P.pelvis, P.shoulder),
    th = to(P.pelvis, P.knee),
    sh = to(P.knee, P.foot);
  qaxis(q, 0, 0, 1, 0, Math.atan2(s.x, s.z));
  qbetween(Q, 0, 0, 1, 0, trunk[0], trunk[1], trunk[2]);
  qmul(q, 0, Q, 0, q, 0);
  qaxis(Q, 0, 1, 0, 0, 0.16);
  qmul(q, 0, q, 0, Q, 0);
  qlerp(O.r, 4, O.r, 4, q, 0, w);
  for (let j = 0; j < 3; j++) O.p[j] = lerp(O.p[j], P.pelvis[j], w);
  rig.fk(O, G);
  for (const i of [0, 1]) {
    const leg = rig.legs[i ? 'r' : 'l'];
    aim(rig, O, G, leg[0], th[0], th[1], th[2], w);
    refresh(rig, O, G, leg.slice(1));
    aim(rig, O, G, leg[1], sh[0], sh[1], sh[2], w);
    refresh(rig, O, G, leg.slice(2));
  }
  const yaw = Math.atan2(s.x, s.z),
    R = 0.037; // he faces the way the swing goes out, whatever way he came. Palms turned in and a little to himself, thumbs up; the rope (26 mm) lies against the palm, not through it
  A.ropePins = [1, -1].map((sd) => {
    const { palm: n, fingers: f } = grip(up, s, sd);
    return {
      limb: sd > 0 ? 'lHand' : 'rHand',
      w: 1,
      rope: true,
      yaw,
      palm: n,
      fingers: f,
      p: [0, 1, 2].map((j) => P.hand[j] + up[j] * sd * 0.06 - n[j] * R - f[j] * 0.02),
    };
  });
  // the arms are only so long: where the swing's own simulation stretches him further, the whole body hangs that much higher
  let far = 0;
  const pull = [0, 0, 0];
  for (const p of A.ropePins) {
    const a = rig.arms[p.limb[0]][0] * 3,
      d = [0, 1, 2].map((j) => p.p[j] - G.p[a + j]),
      l = Math.hypot(...d),
      m = l - (rig.upperArm + rig.foreArm) * 0.97 - Math.hypot(...rig.palm) * 0.6;
    if (m > far) {
      far = m;
      for (let j = 0; j < 3; j++) pull[j] = (d[j] / l) * m;
    }
  }
  if (far > 0) {
    for (let j = 0; j < 3; j++) O.p[j] += pull[j] * w;
    rig.fk(O, G);
  }
}

// On hands and knees: a knee and the opposite hand go on together, as far as the body goes per cycle. Leaves A.crawlPins.
export function crawlLimbs(A, b, phase) {
  const { rig, G, out: O, blend } = A,
    s = Math.sin(b.yaw),
    c = Math.cos(b.yaw),
    w = blend.on ? smooth(blend.t / blend.T) : 1,
    go = clamp(A.sp / 0.3, 0, 1),
    D = (b.cycle || 0.9) * 0.54 * go,
    path = (u) => {
      u -= Math.floor(u);
      return u < 0.6
        ? [0.5 - u / 0.6, 0]
        : [-0.5 + smooth((u - 0.6) / 0.4), Math.sin((Math.PI * (u - 0.6)) / 0.4) * go];
    },
    flat = Math.cos(A.slope[0]),
    at = (x, z, h) => {
      z *= flat;
      h /= flat;
      const X = b.pos.x + c * x + s * z,
        Z = b.pos.z - s * x + c * z;
      return [X, A.groundAt(X, Z) + h, Z];
    };
  const hand = (x, z, h) => {
    let p = at(x, z, h);
    for (
      let n = 0;
      n < 7 &&
      A.world?.real &&
      A.world.ballIn &&
      A.world.ballIn(p[0], p[1] + 0.1, p[2], 0.07, HIT, b.surf?.c || null).d > 0;
      n++
    )
      p = at(x * 0.8 ** n, (z -= 0.08), h);
    return p;
  }; // not through a wall or a trunk before him
  A.crawlPins = [0, 1].map((i) => {
    const sd = i ? -1 : 1,
      [k, kl] = path(phase + i * 0.5),
      [h, hl] = path(phase + 0.55 - i * 0.5),
      leg = rig.legs[i ? 'r' : 'l'],
      hip = leg[0] * 3,
      K = at(sd * 0.13, k * D + 0.02, 0.06 + kl * 0.07);
    aim(rig, O, G, leg[0], K[0] - G.p[hip], K[1] - G.p[hip + 1], K[2] - G.p[hip + 2], w);
    refresh(rig, O, G, leg.slice(1));
    aim(rig, O, G, leg[1], -s, 0.02 + 0.1 * kl, -c, w);
    refresh(rig, O, G, leg.slice(2));
    return { limb: i ? 'rHand' : 'lHand', w: 1, p: hand(sd * 0.22, 0.5 + h * D, 0.02 + hl * 0.08) };
  });
}
