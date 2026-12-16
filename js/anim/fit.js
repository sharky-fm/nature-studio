// Fits a written-down move (js/anim/plans-*.js) to the thing it is done on, once, when it begins: the rules know the whole way of the
// body, so the move is played through in advance, and then
//   - every hand goes down where the arms can bear on it, for as long as they reach it (the windows of the plan are made shorter, never longer)
//   - the body is drawn toward its hands where the arms are a little too short (`d`, smooth over the whole move)
//   - the feet are lifted over what they would go through (`lift`)
//   fitMove(P, plan, { path: (u, out) => place of the rules, yaw, T, world, top })      P = the Performer; → plan.fit;  fitAt(plan.fit.d, u, j)
import { pose, sample } from './craft.js';
import { Pose, Globals } from './skeleton.js';
import { qrot, qaxis, clamp, smooth } from './quat.js';

const N = 40,
  OUT = 0.515,
  MOST = 0.32; // samples; how far a shoulder may be from its hand (m); how far the body is drawn to it at most
const NEAR = {},
  SPAN = [],
  V = new Float64Array(3),
  Y = new Float64Array(4),
  AT = { x: 0, y: 0, z: 0 };
let S = null,
  G = null;
// where a hand may go instead of where the plan has it: [what that costs, ahead, to the left, nearer to the other hand]
const PLACES = [];
for (const q of [0, 0.3, 0.55])
  for (let l = -5; l <= 5; l++)
    for (let k = -8; k <= 8; k++)
      PLACES.push([0.12 * (k * 0.08) ** 2 + 0.6 * (l * 0.08) ** 2 + 0.1 * q * q, k * 0.08, l * 0.08, q]);
PLACES.sort((a, b) => a[0] - b[0]);
// the highest solid at a place that is not over y: the real side of rocks and logs too, not only where one can stand
export function solidTop(W, x, z, y) {
  let top = -Infinity;
  for (const c of W.obs) {
    if (c.kind === 'branch') continue;
    const dx = x - c.cx,
      dz = z - c.cz;
    if (dx * dx + dz * dz > c.far * c.far) continue;
    const n = c.near(x, z, NEAR);
    if (n.d >= c.R) continue;
    const s = c.span(n.d, n, SPAN);
    if (s && s[1] > top && s[1] <= y) top = s[1];
  }
  return top;
}
const spread = (a, slope) => {
  const o = a.slice();
  for (let i = 1; i < o.length; i++) o[i] = Math.max(o[i], o[i - 1] - slope);
  for (let i = o.length - 2; i >= 0; i--) o[i] = Math.max(o[i], o[i + 1] - slope);
  return o;
};
const soft = (a) =>
  a.map((_, i) => {
    let s = 0,
      w = 0;
    for (let k = -2; k <= 2; k++) {
      const j = i + k;
      if (j < 0 || j >= a.length) continue;
      const q = 3 - Math.abs(k);
      s += a[j] * q;
      w += q;
    }
    return s / w;
  });
export const fitAt = (a, u) => {
  const x = clamp(u, 0, 1) * N,
    i = Math.min(N - 1, Math.floor(x));
  return a[i] + (a[i + 1] - a[i]) * (x - i);
};

export function fitMove(P, plan, { path, yaw, T, world, top, solid = null, floor = -Infinity }) {
  // solid(x, y, z): for a move up a face: the body stays before it; floor: what he springs off
  path(0.5, AT);
  const W = {
    obs: world.obs.filter((o) => {
      const dx = o.cx - AT.x,
        dz = o.cz - AT.z,
        r = (o.far ?? 9) + 3;
      return dx * dx + dz * dz < r * r;
    }),
  }; // only what is near the way
  const { rig } = P,
    M = plan.craft,
    H = M.hips,
    s = Math.sin(yaw),
    c = Math.cos(yaw),
    dt = T / N,
    sd = plan.mirror ? -1 : 1;
  S ||= new Pose(rig);
  G ||= new Globals(rig);
  qaxis(Y, 0, 0, 1, 0, yaw);
  const put = (p, k, o) => {
      V[0] = p[k * 3];
      V[1] = p[k * 3 + 1];
      V[2] = p[k * 3 + 2];
      o[0] = AT.x + c * V[0] + s * V[2];
      o[1] = AT.y + V[1];
      o[2] = AT.z - s * V[0] + c * V[2];
      return o;
    },
    rows = [];
  for (let i = 0; i <= N; i++) {
    const u0 = i / N,
      u = plan.part ? plan.part(u0) : u0;
    pose(rig, M, u, S, plan.mirror);
    S.p[0] = sample(H, u, 2) * sd;
    S.p[1] = sample(H, u, 0);
    S.p[2] = sample(H, u, 1);
    rig.fk(S, G);
    path(u0, AT);
    const r = { u, trunk: [], sh: {}, sole: [], hip: put(G.p, 1, [0, 0, 0]) };
    for (const q of ['l', 'r']) {
      r.sh[q + 'Hand'] = put(G.p, rig.arms[q][0], [0, 0, 0]);
      const k = rig.legs[q][2],
        o = [];
      for (const l of [rig.heel, rig.ball]) {
        qrot(V, 0, G.q, k * 4, l, 0);
        const x = G.p[k * 3] + V[0],
          y = G.p[k * 3 + 1] + V[1],
          z = G.p[k * 3 + 2] + V[2];
        o.push([AT.x + c * x + s * z, AT.y + y, AT.z - s * x + c * z]);
      }
      r.sole.push(o);
    }
    if (solid)
      for (const [k, q] of [
        [1, 0.13],
        [rig.b.spine1, 0.13],
        [rig.b.chest, 0.15],
        [rig.b.neck, 0.12],
        [rig.b.head, 0.14],
      ])
        r.trunk.push([...put(G.p, k, [0, 0, 0]), q]);
    if (solid)
      for (const q of ['l', 'r']) {
        const [h, k] = rig.legs[q],
          a = put(G.p, h, [0, 0, 0]),
          e = put(G.p, k, [0, 0, 0]);
        for (const m of [0.45, 0.75]) r.trunk.push([...a.map((v, j) => v + (e[j] - v) * m), 0.015, 1]);
      }
    rows.push(r);
  }
  const d = [0, 1, 2].map(() => Array(N + 1).fill(0));
  if (solid) {
    // out of the face, as far as hips and chest are thick; and no farther
    const out = rows.map((r) => {
        let most = 0;
        for (const [x, y, z, q, leg] of r.trunk)
          if (!leg || r.u < 3) {
            const w = leg ? (r.u < 0.9 ? 0.04 : r.u > 2.4 ? -0.02 : 0) : q;
            for (let k = 0.5; k > most - w; k -= 0.04)
              if (solid(x - s * k, y - 0.04, z - c * k)) {
                most = k + w;
                break;
              }
          }
        return clamp(most, 0, 0.5);
      }),
      a = soft(spread(out, 1.6 * dt));
    for (let i = 0; i <= N; i++) {
      const k = a[i] * smooth(i / 3);
      d[0][i] = -s * k;
      d[2][i] = -c * k;
    }
  }
  // ---- the hands: one place along the way for all of them, then the time each of them can bear
  const hands = plan.pins.filter((p) => !p.foot),
    in_ = (p, r) => r.u >= p.from - 1e-6 && r.u <= p.to + 1e-6,
    off = (p, r, k = 0) =>
      Math.hypot(p.p[0] + s * k - r.sh[p.limb][0], p.p[1] - r.sh[p.limb][1], p.p[2] + c * k - r.sh[p.limb][2]);
  if (hands.length && !solid) {
    // where along it, and how far to the side (at the end of a log, on something narrow, both hands go over to where there is something), and how near each other
    const mean = [0, 2].map((j) => hands.reduce((a, p) => a + p.p[j], 0) / hands.length),
      at = (p, k, l, q) => [
        p.p[0] + s * k + c * l + (mean[0] - p.p[0]) * q,
        p.p[2] + c * k - s * l + (mean[1] - p.p[2]) * q,
      ],
      bears = hands.map((p) => rows.filter((r) => in_(p, r)));
    let best = null,
      least = Infinity;
    for (const [e0, k, l, q] of PLACES) {
      // the nearest first: usually the first few are as good as it gets
      let e = e0;
      if (e >= least) break;
      if (q && hands.length < 2) continue;
      // how far the shoulders are from it, as if it were as high as the top: cheap, and it settles most of them; only then whether there is something
      for (let n = 0; n < hands.length && e < least; n++) {
        const [x, z] = at(hands[n], k, l, q),
          y = top + 0.04;
        for (const r of bears[n]) {
          const a = r.sh[hands[n].limb],
            o = Math.hypot(x - a[0], y - a[1], z - a[2]) - OUT;
          if (o > 0) e += o * o * 1.5;
        }
      }
      if (e >= least) continue;
      e = e0;
      for (let n = 0; n < hands.length && e < least; n++) {
        const p = hands[n],
          [x, z] = at(p, k, l, q),
          y = solidTop(W, x, z, top + 0.2);
        if (
          !(y > top - 0.3) ||
          solidTop(W, x + s * 0.05, z + c * 0.05, top + 0.2) < y - 0.12 ||
          solidTop(W, x - s * 0.05, z - c * 0.05, top + 0.2) < y - 0.12 ||
          solidTop(W, x + c * 0.04, z - s * 0.04, top + 0.2) < y - 0.12 ||
          solidTop(W, x - c * 0.04, z + s * 0.04, top + 0.2) < y - 0.12
        ) {
          e = Infinity;
          break;
        }
        e += 0.5 * (top - y) ** 2;
        for (const r of bears[n]) {
          const a = r.sh[p.limb],
            o = Math.hypot(x - a[0], y - a[1], z - a[2]) - OUT;
          if (o > 0) e += o * o * 1.5;
        }
      }
      if (e < least) {
        least = e;
        best = [k, l, q];
      }
    }
    if (best) {
      const to = hands.map((p) => at(p, ...best));
      hands.forEach((p, i) => {
        [p.p[0], p.p[2]] = to[i];
        p.p[1] = solidTop(W, p.p[0], p.p[2], top + 0.2);
      });
    } else for (const p of hands) p.max = 0; // nothing there for a hand: it does not pretend
  }
  if (!solid)
    for (const p of hands) {
      const ok = rows.filter((r) => in_(p, r) && off(p, r) < OUT + MOST);
      if (ok.length < 3) {
        let near = rows.filter((r) => in_(p, r)).sort((a, b) => off(p, a) - off(p, b))[0];
        if (!near) continue;
        p.from = near.u - 0.03;
        p.to = near.u + 0.03;
        p.max = clamp(1.6 - (off(p, near) - OUT) * 4, 0, 1);
        continue;
      }
      p.from = ok[0].u;
      p.to = ok.at(-1).u;
    }
  for (let n = 0; n < 4; n++) {
    // toward the hands: a little more each time, because it is smoothed
    const add = [0, 1, 2].map(() => Array(N + 1).fill(0));
    rows.forEach((r, i) => {
      for (const p of hands) {
        if (p.max !== undefined || !in_(p, r)) continue;
        const v = [0, 1, 2].map((j) => p.p[j] - r.sh[p.limb][j] - d[j][i]),
          l = Math.hypot(...v),
          e = l - OUT;
        if (e > 0)
          for (let j = 0; j < 3; j++) {
            const a = (v[j] / l) * e;
            if (Math.abs(a) > Math.abs(add[j][i])) add[j][i] = a;
          }
        if (solid && l < 0.3) {
          const k = Math.min(0.12, 0.31 - l);
          if (k > Math.abs(add[0][i] * s + add[2][i] * c)) {
            add[0][i] = -s * k;
            add[2][i] = -c * k;
          }
        }
      }
    }); // too short an arm: nearer; the chest against the hands: back
    for (let j = 0; j < 3; j++) {
      const sl = 2.2 * dt,
        pos = spread(
          add[j].map((x) => Math.max(0, x)),
          sl,
        ),
        neg = spread(
          add[j].map((x) => Math.max(0, -x)),
          sl,
        ),
        a = pos.map((x, i) => x - neg[i]);
      for (let i = 0; i <= N; i++) d[j][i] += a[i];
    }
  }
  for (let j = 0; j < 3; j++) {
    d[j] = soft(d[j]);
    const e0 = d[j][0],
      e1 = d[j][N];
    for (let i = 0; i <= N; i++) d[j][i] -= e0 * smooth(1 - i / 8) + e1 * smooth(1 - (N - i) / 8);
  }
  if (solid)
    for (const p of hands) {
      const at = (r) => Math.hypot(...[0, 1, 2].map((j) => p.p[j] - r.sh[p.limb][j] - d[j][rows.indexOf(r)])) < 0.56,
        on = rows.filter((r) => in_(p, r)),
        n = on.findIndex((r) => r.u > 1.2);
      for (let i = Math.max(0, n); i < on.length; i++)
        if (!at(on[i])) {
          p.to = on[Math.max(0, i - 1)].u;
          break;
        }
      if (p.from > 0)
        for (const r of on)
          if (r.u > 1 || at(r)) {
            p.from = Math.max(p.from, r.u);
            break;
          }
    } // he lets go when the arms are straight
  // ---- the feet, over it
  const push = [null, null],
    lift = [0, 1].map((q) => {
      if (solid) {
        // up a face: a foot that is on its way stays before it, or goes over the edge
        const on = plan.pins.filter((p) => p.foot && p.limb[0] === (q ? 'r' : 'l')),
          up = [],
          out = [];
        for (const r of rows) {
          let a = 0,
            b = 0;
          const i = up.length;
          for (const [, y] of r.sole[q]) a = Math.max(a, floor - y - d[1][i]);
          if (!on.some((p) => r.u > p.from && r.u < p.to))
            for (const [x0, y0, z0] of r.sole[q]) {
              const x = x0 + d[0][i],
                y = y0 + d[1][i],
                z = z0 + d[2][i];
              if (!solid(x, y, z)) continue;
              let h = 0.04,
                k = 0.04;
              while (h < 0.5 && solid(x, y + h, z)) h += 0.04;
              while (k < 0.8 && solid(x - s * k, y, z - c * k)) k += 0.04;
              if ((r.u > 2.5 && h < 0.4) || k > 0.7) a = Math.max(a, h + 0.03);
              else b = Math.max(b, k + 0.02);
            }
          up.push(a);
          out.push(b);
        }
        push[q] = soft(spread(out, 3 * dt));
        return soft(spread(up, 3 * dt));
      }
      const on = plan.pins.filter((p) => p.foot && p.limb[0] === (q ? 'r' : 'l')),
        a = rows.map((r, i) => {
          let up = 0;
          if (on.some((p) => r.u > p.from && r.u < p.to)) return 0;
          for (const [x, y, z] of r.sole[q]) {
            const X = x + d[0][i],
              Z = z + d[2][i];
            let t = solidTop(W, X, Z, top + 0.3);
            t = Math.max(
              t,
              solidTop(W, X + s * 0.06, Z + c * 0.06, top + 0.3),
              solidTop(W, X - s * 0.06, Z - c * 0.06, top + 0.3),
            );
            if (t > -Infinity) up = Math.max(up, t + 0.06 - y - d[1][i]);
          }
          return Math.min(0.5, Math.max(0, up)) * (1 - smooth((r.u - 0.8) / 0.18));
        });
      return soft(spread(a, 3.2 * dt).map((x) => x && x + 0.01));
    }); // at its end he comes down, whatever stands there next
  plan.fit = { d, lift, push: solid && push };
  return plan;
}
