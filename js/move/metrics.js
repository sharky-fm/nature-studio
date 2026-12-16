// How good is the movement, in numbers, from the joints as they are SEEN and the body's own path, tick by tick.
// Pure arithmetic on plain arrays: no three.js, no figure, no flag of the animator is asked anything. Runs in node.
//
//   const m = measure(trace, { refs });      refs = the files of tests/reference/gait/ (real strides), as a list
//   trace = { hz, legLength, ground(x, z), frames: [{ root: [x, y, z], yaw, J: { name: [x, y, z] } }, ...] }
// Joints used: pelvis, lHip lKn lFt (the ankle), lSh lEl, and the same with r. A figure with real feet also gives the points
// under its shoe, lHeel and lBall (and r): then those are what touches the ground. Without them lFt is taken as the sole.
//
// STANCE comes from positions alone, in the same way for every figure and for the captured clips it was tried on:
//   required   what must carry the body. A stride runs from the moment a foot is farthest ahead of the pelvis to the next
//              such moment; in it, the stance is the stretch in which the foot is lowest, as long as a real person's at this
//              speed (STANCE_SHARE). Slide, height and leg length are measured here. A figure cannot shorten it by lifting
//              or by sliding a foot: if the foot moves in it, that is slide; if it hovers, that is height.
//   held       what does carry it, as tests/reference/gait was extracted: near the ground and not much moving (feet()).
//              Duty factor, flight and the moment of landing come from this, so they compare with the reference.
// `lowerFoot` is a third reading with no rule at all: the speed of whichever foot is lower.
const N = 51,
  DEG = 180 / Math.PI,
  SIDES = ['l', 'r'];
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const pct = (a, p) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
};
const rms = (a, b) => Math.sqrt(mean(a.map((x, i) => (x - b[i]) ** 2)));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  len = (a) => Math.hypot(a[0], a[1], a[2]),
  flat = (a) => Math.hypot(a[0], a[2]);
const median = (a) => pct(a, 0.5);

// runs of true in a list of booleans → [[first, last], ...]
const runs = (m) => {
  const out = [];
  m.forEach((x, i) => {
    if (x) {
      if (i && m[i - 1]) out[out.length - 1][1] = i;
      else out.push([i, i]);
    }
  });
  return out;
};
function tidy(m, gap, least) {
  // fills holes of up to `gap` ticks, then drops runs shorter than `least`
  const on = [...m];
  runs(m.map((x) => !x)).forEach(([a, b]) => {
    if (a > 0 && b < m.length - 1 && b - a + 1 <= gap) for (let i = a; i <= b; i++) on[i] = true;
  });
  runs(on).forEach(([a, b]) => {
    if (b - a + 1 < least) for (let i = a; i <= b; i++) on[i] = false;
  });
  return on;
}
// share of a cycle at which the first harmonic of a closed curve peaks
function phase(x) {
  let re = 0,
    im = 0;
  const n = x.length - 1,
    m = mean(x.slice(0, n));
  for (let i = 0; i < n; i++) {
    re += (x[i] - m) * Math.cos((2 * Math.PI * i) / n);
    im += (x[i] - m) * Math.sin((2 * Math.PI * i) / n);
  }
  return (Math.atan2(im, re) / (2 * Math.PI) + 1) % 1;
}

// angles of one side at one tick, in degrees, in the plane the body faces
function angles(f, s) {
  const { J } = f,
    fx = Math.sin(f.yaw),
    fz = Math.cos(f.yaw),
    pitch = (v) => Math.atan2(v[0] * fx + v[2] * fz, -v[1]) * DEG; // 0 = straight down, forward positive
  const th = sub(J[s + 'Kn'], J[s + 'Hip']),
    sh = sub(J[s + 'Ft'], J[s + 'Kn']),
    knee = pitch(th) - pitch(sh),
    ar = sub(J[s + 'El'], J[s + 'Sh']);
  const bend =
    Math.acos(Math.max(-1, Math.min(1, (th[0] * sh[0] + th[1] * sh[1] + th[2] * sh[2]) / (len(th) * len(sh) || 1)))) *
    DEG;
  const out = { thigh: pitch(th), knee: ((knee + 540) % 360) - 180 < -5 ? -bend : bend, arm: pitch(ar) }; // a knee that bends the wrong way counts as negative
  if (J[s + 'Heel'] && J[s + 'Ball']) {
    const ft = sub(J[s + 'Ball'], J[s + 'Heel']);
    out.ankle = Math.atan2(ft[1], flat(ft)) * DEG - pitch(sh);
  }
  return out;
}

// share of a stride that one foot of a real person is down, by speed (m/s): the means of tests/reference/gait
const STANCE_SHARE = [
  [0.99, 0.639],
  [1.29, 0.602],
  [1.72, 0.576],
  [2.1, 0.55],
  [2.11, 0.37],
  [2.81, 0.35],
  [3.55, 0.317],
  [4.44, 0.311],
  [7, 0.2],
];
export function stanceShare(v) {
  const S = STANCE_SHARE;
  if (v <= S[0][0]) return S[0][1];
  for (let k = 1; k < S.length; k++)
    if (v <= S[k][0]) return S[k - 1][1] + ((S[k][1] - S[k - 1][1]) * (v - S[k - 1][0])) / (S[k][0] - S[k - 1][0]);
  return S[S.length - 1][1];
}

// what the feet do, tick by tick → { l, r, speed }: h height over the ground of the lowest sole point (p), v its speed over
// the ground, ahead = how far the foot is in front of the pelvis, held = it carries (near the ground and nearly still)
export function feet(trace) {
  const { frames: F, hz, ground } = trace,
    out = {},
    speed = F.map((f, i) => {
      const k = Math.max(1, i);
      return flat(sub(F[k].root, F[k - 1].root)) * hz;
    });
  for (const s of SIDES) {
    const pts = F[0].J[s + 'Heel'] && F[0].J[s + 'Ball'] ? [s + 'Heel', s + 'Ball'] : [s + 'Ft'],
      move = (k, i) => {
        const a = F[Math.max(0, i - 1)].J[k],
          b = F[Math.min(F.length - 1, i + 1)].J[k];
        return (flat(sub(b, a)) * hz) / (Math.min(F.length - 1, i + 1) - Math.max(0, i - 1));
      };
    out[s] = F.map((f, i) => {
      let p = pts[0],
        h = Infinity,
        held = false;
      const top = 0.05 + 0.006 * speed[i],
        still = Math.max(0.45, 0.2 + 0.55 * speed[i]);
      for (const k of pts) {
        const a = f.J[k],
          y = a[1] - ground(a[0], a[2]);
        if (y < h) {
          h = y;
          p = k;
        }
        if (y < top && move(k, i) < still) held = true;
      }
      const d = sub(f.J[s + 'Ft'], f.J.pelvis);
      return { p, h, v: move(p, i), ahead: d[0] * Math.sin(f.yaw) + d[2] * Math.cos(f.yaw), held };
    });
    tidy(
      out[s].map((x) => x.held),
      3,
      3,
    ).forEach((x, i) => {
      out[s][i].held = x;
    });
  }
  return { ...out, speed };
}
// the strides of one foot → [{ a, b (ticks: farthest ahead, to the next time), s0, s1 (the required stance), land }]
export function strides(foot, speed, hz) {
  const n = foot.length,
    tops = [],
    half = Math.round(hz * 0.12),
    x = foot.map((f) => f.ahead),
    range = Math.max(...x) - Math.min(...x),
    out = [];
  if (range < 0.1) return out;
  for (let i = half; i < n - half; i++) {
    let top = x[i] > Math.min(...x) + 0.6 * range;
    for (let j = i - half; top && j <= i + half; j++) if (x[j] > x[i] || (x[j] === x[i] && j < i)) top = false;
    if (top) tops.push(i);
  }
  for (let k = 1; k < tops.length; k++) {
    const a = tops[k - 1],
      b = tops[k],
      T = (b - a) / hz;
    if (T < 0.3 || T > 2.5) continue;
    const v = mean(speed.slice(a, b)),
      w = Math.max(2, Math.round(stanceShare(v) * (b - a)));
    let best = null;
    for (let i = Math.max(1, a - Math.round(0.1 * (b - a))); i + w < Math.min(n, b + 1); i++) {
      const h = mean(foot.slice(i, i + w).map((f) => f.h));
      if (!best || h < best.h - 1e-6) best = { h, i };
    }
    if (!best) continue;
    const s0 = best.i,
      s1 = s0 + w - 1;
    let land = s0;
    const on = runs(foot.map((f) => f.held)).find(([p, q]) => Math.min(q, s1) - Math.max(p, s0) > w / 2);
    if (on) land = on[0];
    out.push({ a, b, s0, s1, land, T, held: foot.slice(a, b).filter((f) => f.held).length / (b - a) });
  }
  return out;
}

// the reference at a speed: between the two nearest real gaits of the same kind (walks with walks, runs with runs)
export function referenceAt(refs, speed) {
  const kind = (r) => (r.duty.mean > 0.5 ? 'walk' : 'run'),
    want = speed < 2.1 ? 'walk' : 'run',
    R = refs.filter((r) => kind(r) === want).sort((a, b) => a.speed.mean - b.speed.mean);
  let k = R.findIndex((r) => r.speed.mean >= speed);
  if (k < 0) k = R.length - 1;
  const b = R[k],
    a = R[Math.max(0, k - 1)],
    u = a === b ? 0 : Math.max(0, Math.min(1, (speed - a.speed.mean) / (b.speed.mean - a.speed.mean)));
  const mix = (x, y) => x + (y - x) * u,
    val = (f) => mix(f(a), f(b));
  return {
    from: a === b ? a.gait : `${a.gait}+${b.gait}`,
    cadence: val((r) => r.cadence.mean),
    strideLength: val((r) => r.strideLength.mean),
    duty: val((r) => r.duty.mean),
    pelvisTravel: val((r) => r.pelvisTravel.mean),
    armLegPhase: val((r) => r.armLegPhase.mean),
    curves: Object.fromEntries(
      ['thigh', 'knee', 'ankle', 'arm'].map((c) => [c, a.curves[c].mean.map((x, i) => mix(x, b.curves[c].mean[i]))]),
    ),
  };
}

export function measure(trace, { refs = null, from = 0, to = trace.frames.length } = {}) {
  const F = trace.frames.slice(from, to),
    hz = trace.hz || 60,
    f = feet({ ...trace, frames: F, hz }),
    n = F.length,
    leg = trace.legLength,
    r = (x, d = 4) => +x.toFixed(d);
  const speed = mean(f.speed.slice(1)),
    A = { l: F.map((x) => angles(x, 'l')), r: F.map((x) => angles(x, 'r')) };
  // ---- the feet on the ground
  const S = SIDES.flatMap((s) => strides(f[s], f.speed, hz).map((x) => ({ ...x, s }))),
    down = S.flatMap(({ s, s0, s1 }) => f[s].slice(s0 + 1, s1)),
    lower = F.map((_, i) => (f.l[i].h <= f.r[i].h ? f.l[i] : f.r[i]));
  const creep = S.map(({ s, s0, s1 }) => {
    let d = 0;
    for (let i = s0 + 1; i < s1; i++) d += f[s][i].v / hz;
    return d;
  });
  const jump = S.map(({ s, s1 }) => {
    let m = 0;
    for (let i = Math.max(2, s1 - 3); i <= Math.min(n - 1, s1 + 5); i++) {
      const k = s + 'Ft',
        v = (j) => sub(F[j].J[k], F[j - 1].J[k]).map((x) => x * hz);
      m = Math.max(m, len(sub(v(i), v(i - 1))));
    }
    return m;
  });
  const reach = S.flatMap(({ s, s0, s1 }) =>
    F.slice(s0, s1 + 1).map((x) => len(sub(x.J[s + 'Ft'], x.J[s + 'Hip'])) / leg),
  );
  // ---- strides: from one landing of a foot to its next
  const cycles = [];
  for (const s of SIDES) {
    const on = S.filter((x) => x.s === s),
      o = s === 'l' ? 'r' : 'l';
    for (let k = 1; k < on.length; k++) {
      const a = on[k - 1].land,
        b = on[k].land,
        at = (g) =>
          [...Array(N)].map((_, i) => {
            const u = a + ((b - a) * i) / (N - 1),
              j = Math.min(n - 2, Math.floor(u));
            return g(j) + (g(j + 1) - g(j)) * (u - j);
          });
      if (on[k].a !== on[k - 1].b || b - a < 5) continue;
      const c = { T: on[k - 1].T, stride: flat(sub(F[on[k - 1].b].root, F[on[k - 1].a].root)), duty: on[k - 1].held };
      for (const key of ['thigh', 'knee', 'arm', 'ankle'])
        if (A[s][0][key] !== undefined) c[key] = at((j) => A[s][j][key]);
      c.other = at((j) => A[o][j].arm);
      c.pelvis = at((j) => F[j].J.pelvis[1] - F[j].root[1]);
      c.armLate = ((phase(c.other) - phase(c.thigh) + 1.5) % 1) - 0.5;
      cycles.push(c);
    }
  }
  const avg = (k) => [...Array(N)].map((_, i) => mean(cycles.map((c) => c[k][i]))),
    curves = cycles.length
      ? Object.fromEntries(['thigh', 'knee', 'arm', ...(cycles[0].ankle ? ['ankle'] : [])].map((k) => [k, avg(k)]))
      : {};
  // ---- how evenly the joints move, seen from the body
  const names = Object.keys(F[0].J),
    rel = F.map((x) => names.map((k) => sub(x.J[k], x.root))),
    acc = [];
  for (let i = 2; i < n; i++)
    acc.push(
      Math.max(
        ...names.map((_, k) => len([0, 1, 2].map((c) => rel[i][k][c] - 2 * rel[i - 1][k][c] + rel[i - 2][k][c])) * hz),
      ),
    ); // m/s from one tick to the next
  const bone = (a, b) => {
    const L = F.map((x) => len(sub(x.J[a], x.J[b])));
    return Math.max(...L) - Math.min(...L);
  };
  const lag = F.slice(1).map((x, i) => {
    const v = sub(x.root, F[i].root),
      l = flat(v) || 1,
      d = sub(x.J.pelvis, x.root);
    return flat(v) * hz > 0.3 ? -(d[0] * v[0] + d[2] * v[2]) / l : 0;
  });

  const out = {
    speed: r(speed, 3),
    seconds: r(n / hz, 2),
    strides: cycles.length,
    slide: {
      mean: r(mean(down.map((x) => x.v))),
      p95: r(
        pct(
          down.map((x) => x.v),
          0.95,
        ),
      ),
      perStep: r(median(creep)),
      lowerFoot: r(mean(lower.map((x) => x.v))),
    }, // m/s over the ground in the required stance; m per stance
    contact: {
      within2cm: r(down.length ? down.filter((x) => Math.abs(x.h) <= 0.02).length / down.length : 0, 3),
      lowest: r(Math.min(...lower.map((x) => x.h))),
      highest: r(Math.max(0, ...down.map((x) => x.h))),
    }, // m over the ground, in the required stance (lowest: ever)
    flight: r(mean(F.map((_, i) => +(!f.l[i].held && !f.r[i].held))), 3),
    doubleSupport: r(mean(F.map((_, i) => +(f.l[i].held && f.r[i].held))), 3),
    unlock: r(median(jump), 3), // m/s: the largest change of a foot's speed in one tick as it leaves the ground
    smooth: { p99: r(pct(acc, 0.99), 3), max: r(Math.max(0, ...acc), 3) }, // m/s: change of any joint's speed in one tick, seen from the body
    // share of the required stance with the leg at its full length (a knee under 6 degrees): a leg that has run out, not a person
    straightLeg: r(reach.length ? reach.filter((x) => x >= 0.9985).length / reach.length : 0, 3),
    kneeRange: [
      r(Math.min(...SIDES.flatMap((s) => A[s].map((x) => x.knee))), 1),
      r(Math.max(...SIDES.flatMap((s) => A[s].map((x) => x.knee))), 1),
    ],
    boneStretch: r(Math.max(...SIDES.flatMap((s) => [bone(s + 'Hip', s + 'Kn'), bone(s + 'Kn', s + 'Ft')]))),
    lag: r(mean(lag)),
  };
  if (cycles.length) {
    const p = avg('pelvis'),
      late = mean(cycles.map((c) => Math.cos(2 * Math.PI * c.armLate))),
      lateY = mean(cycles.map((c) => Math.sin(2 * Math.PI * c.armLate)));
    Object.assign(out, {
      cadence: r(120 / mean(cycles.map((c) => c.T)), 1),
      strideLength: r(mean(cycles.map((c) => c.stride)), 3),
      duty: r(mean(cycles.map((c) => c.duty)), 3),
      pelvisTravel: r(Math.max(...p) - Math.min(...p)),
      armLegPhase: r(Math.atan2(lateY, late) / (2 * Math.PI), 3),
      curves: Object.fromEntries(Object.entries(curves).map(([k, v]) => [k, v.map((x) => +x.toFixed(1))])),
    });
    if (refs) out.against = against(out, curves, referenceAt(refs, speed));
  }
  return out;
}
function against(m, curves, R) {
  const d = (k) => rms(curves[k], R.curves[k]),
    off = (a, b) => Math.abs(a - b) / b,
    r = (x) => +x.toFixed(4);
  const parts = {
    thigh: d('thigh') / 8,
    knee: d('knee') / 12,
    arm: d('arm') / 15,
    pelvis: Math.abs(m.pelvisTravel - R.pelvisTravel) / 0.04,
    phase: Math.abs(((m.armLegPhase - R.armLegPhase + 1.5) % 1) - 0.5) / 0.1,
    ...(curves.ankle ? { ankle: d('ankle') / 12 } : {}),
  };
  return {
    reference: R.from,
    degrees: {
      thigh: r(d('thigh')),
      knee: r(d('knee')),
      arm: r(d('arm')),
      ...(curves.ankle ? { ankle: r(d('ankle')) } : {}),
    },
    distance: r(mean(Object.values(parts))), // 1 = off by about as much as two real people differ (8 to 15 degrees, 4 cm, a tenth of a cycle)
    cadence: r(m.cadence / R.cadence),
    strideLength: r(m.strideLength / R.strideLength),
    duty: r(m.duty / R.duty),
    band: r(mean([off(m.cadence, R.cadence), off(m.strideLength, R.strideLength), off(m.duty, R.duty)])),
  };
}

// Ticks from a change of the input (made at tick `at`, so frames[at] is the first tick that had it) to: a joint seen to
// move by 1 cm against the body's root, and the body at 10, 50 and 90 percent of `target` speed (target 0: down to 10 percent).
export function response(trace, at, target) {
  const F = trace.frames,
    hz = trace.hz || 60,
    names = Object.keys(F[0].J),
    sp = (i) => flat(sub(F[i].root, F[i - 1].root)) * hz,
    v0 = sp(at - 1),
    rel = (i, k) => sub(F[i].J[k], F[i].root);
  const first = (ok) => {
      for (let i = at; i < F.length; i++) if (ok(i)) return i - at + 1;
      return null;
    },
    part = (p) => (target > v0 ? (i) => sp(i) >= v0 + p * (target - v0) : (i) => sp(i) <= v0 - p * (v0 - target));
  return {
    pose: first((i) => names.some((k) => len(sub(rel(i, k), rel(at - 1, k))) > 0.01)),
    to10: first(part(0.1)),
    to50: first(part(0.5)),
    to90: first(part(0.9)),
  };
}

// One number per figure, lower is better, 1 = the figure the project started with (plan D16). base and m: { [speed]: measure() },
// plus .response = ticks from the stick to the first 1 cm of the pose and to half speed, averaged.
export const WEIGHTS = { reference: 0.4, contact: 0.2, band: 0.15, smooth: 0.15, response: 0.1 };
// how much a real stride's joints change speed in one tick (m/s, 99th percentile), by body speed: the clips of assets/anim at
// 60 ticks a second. Far less is a figure that glides like a doll, far more is one that twitches: both cost.
const LIVELY = [
  [0.88, 1.09],
  [1.25, 1.4],
  [1.65, 1.49],
  [3.03, 3.13],
  [3.82, 4.07],
  [4.32, 6.23],
];
export function lively(v) {
  const S = LIVELY;
  let k = 1;
  while (k < S.length - 1 && v > S[k][0]) k++;
  const u = Math.max(0, Math.min(1, (v - S[k - 1][0]) / (S[k][0] - S[k - 1][0])));
  return S[k - 1][1] + (S[k][1] - S[k - 1][1]) * u;
}
const uneven = (m) =>
  Math.abs(Math.log(Math.max(0.01, m.smooth.p99) / lively(m.speed))) +
  Math.max(0, Math.log(m.smooth.max / (2.5 * lively(m.speed)))); // the second part: single pops
export function costs(set) {
  const all = Object.values(set.speeds);
  return {
    reference: mean(all.map((m) => m.against?.distance ?? 9)),
    contact: mean(all.map((m) => m.slide.mean / 0.5 + (1 - m.contact.within2cm) + m.straightLeg)),
    band: mean(all.map((m) => m.against?.band ?? 1)),
    smooth: mean(all.map(uneven)),
    response: mean([set.response.pose, set.response.to50]),
  };
}
export function composite(set, base) {
  const a = costs(set),
    b = costs(base),
    parts = Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, +(a[k] / b[k]).toFixed(4)]));
  return {
    score: +Object.keys(WEIGHTS)
      .reduce((s, k) => s + WEIGHTS[k] * parts[k], 0)
      .toFixed(4),
    parts,
  };
}

// what tests/tapes/game.mjs drive() returns → a trace for the functions above
export const toTrace = (run, ground, legLength, hz = 60) => ({
  hz,
  ground,
  legLength,
  frames: run.joints.map((J, i) => ({ root: run.trace[i].slice(0, 3), yaw: run.trace[i][4], J })),
});
