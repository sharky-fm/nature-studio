// What is in the way of a thing that is built, and how the things meet (default look, decoration only).
//
//   const way = new Way(frame, box, k)        all the wood that stands or grows through `box` (metres of the frame): the trunks
//                                             and limbs of the modelled trees as they are drawn, and the trunks of the forest
//   way.dist(x, y, z)                         how far that wood is, less the gap a carpenter leaves round it; below 0 = in it
//   way.free(a, b, pad)                       the parts of the line a → b that are free, [[from, to]] in metres
//   way.in(M, box)                            the same wood in another frame: M puts that one into this one
//   timber(T, way, a, b, w, h)                a timber in the pieces that are left of it
//   sawn(way, b, piece)                       a board along z with everything sawn out of it that goes through
//
//   floorOf(c)                                a platform, deck or cabin of the design: { frame, inv, w, l, y }
//   landings(c, F)  landed(c, S)              where the bridges and nets of the design meet a floor: seen from the floor, from the span
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import * as DC from '../design-core.js';
import * as TH from '../th-model.js';
import { realWood } from '../world/tree-look.js';
import { attachPos } from './parts.js';
import { UP, V, clamp, lerp } from './shapes.js';

export const TOP = 0.025,
  THICK = 0.04; // a floor's boards: their upper side and how thick they are
export const rotY = (a) => new THREE.Matrix4().makeRotationY(a);

// ---------------------------------------------------------------- the tree as it is drawn
// at(y, angle): a point of the bark y metres up the tree (angle from +x towards +z), in the world
export function bark(tree, rec) {
  const real = rec && realWood(rec.id),
    o = tree.root.position;
  return real
    ? (y, a) => real.at(y, a).add(o)
    : (y, a) => {
        const r = TH.trunkRadius(tree, y);
        return V(Math.cos(a) * r, y, Math.sin(a) * r).add(o);
      };
}
// the middle of the trunk at a height, and how thick it is there at most
export function stem(tree, rec, y, n = 24) {
  const at = bark(tree, rec),
    c = V(),
    ring = Array.from({ length: n }, (_, k) => at(y, (k / n) * 2 * Math.PI));
  let r = 0;
  for (const p of ring) c.addScaledVector(p, 1 / n);
  for (const p of ring) r = Math.max(r, Math.hypot(p.x - c.x, p.z - c.z));
  return { c, r, at };
}
const SWAY = 0.045,
  MAIN = 0.05,
  OTHER = 0.05; // the gap left round a limb, the own trunk, another trunk
// the wood of the place as chains of round pieces: { pts, rad, gap, main } in the world, between two heights
function* woodNear(at, reach, lo, hi, own, gap) {
  for (const rec of ctx.site.trees.values()) {
    const main = own.has(String(rec.id)),
      far = Math.hypot(rec.pos.x - at.x, rec.pos.z - at.z) - reach;
    if (!main && far > 12) continue;
    const tree = DC.modelOf(rec, ctx.design),
      o = tree.root.position,
      real = realWood(rec.id);
    if (main || far < 1.5) {
      const pts = [],
        rad = [];
      for (let y = Math.max(0, lo - o.y), top = Math.min(tree.trunkTop, hi - o.y); y < top + 0.4; y += 0.4) {
        const s = stem(tree, rec, Math.min(y, tree.trunkTop), 16);
        pts.push(s.c);
        rad.push(s.r);
      }
      if (pts.length > 1) yield { pts, rad, gap: main ? gap : OTHER, main };
    }
    for (const L of tree.limbs) {
      const r = real?.limbs[L.k];
      if (o.y + L.y > hi + 6) continue;
      yield {
        pts: r ? r.pts.map((p) => p.clone().add(o)) : L.pts.map((p) => p.clone().add(L.basePos).add(o)),
        rad: r ? r.rad : L.rad,
        gap: SWAY,
        main: false,
      };
    }
  }
  const F = ctx.forest;
  if (!F?.trunks || F.site !== ctx.site) return;
  for (const t of F.trunks.near(at.x, at.z, reach + 2.5)) {
    const pts = [],
      rad = [];
    for (let h = Math.max(-0.3, lo - t.y), top = Math.min(t.H * 0.95, hi - t.y); h < top + 0.5; h += 0.5) {
      const q = F.trunks.at(t, Math.max(0, h));
      pts.push(V(q.x, t.y + h, q.z));
      rad.push(q.r * 1.04);
    }
    if (pts.length > 1) yield { pts, rad, gap: OTHER, main: false };
  }
}

export class Way {
  constructor(frame, box, k, gap = MAIN) {
    if (!k) return; // in() fills it
    const at = V().setFromMatrixPosition(frame),
      chains = [
        ...woodNear(at, Math.hypot(box.x, box.z), at.y + box.y0, at.y + box.y1, new Set(k.c.trees.map(String)), gap),
      ];
    this.take(chains, frame, box);
  }
  take(chains, frame, box) {
    const inv = frame.clone().invert();
    this.box = box;
    this.chains = [];
    this.segs = [];
    for (const c of chains) {
      const pts = c.pts.map((p) => p.clone().applyMatrix4(inv)),
        ch = { ...c, pts };
      let any = false;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i],
          b = pts[i + 1],
          r = Math.max(c.rad[i], c.rad[i + 1]) + 0.12;
        if (
          Math.min(a.x, b.x) - r > box.x ||
          Math.max(a.x, b.x) + r < -box.x ||
          Math.min(a.z, b.z) - r > box.z ||
          Math.max(a.z, b.z) + r < -box.z ||
          Math.min(a.y, b.y) - r > box.y1 ||
          Math.max(a.y, b.y) + r < box.y0
        )
          continue;
        const dx = b.x - a.x,
          dy = b.y - a.y,
          dz = b.z - a.z;
        this.segs.push({
          x: a.x,
          y: a.y,
          z: a.z,
          dx,
          dy,
          dz,
          l: dx * dx + dy * dy + dz * dz || 1e-9,
          r0: c.rad[i] + c.gap,
          dr: c.rad[i + 1] - c.rad[i],
          main: c.main,
          ch,
        });
        any = true;
      }
      if (any) this.chains.push(ch);
    }
    return this;
  }
  in(M, box) {
    return new Way().take(this.chains, M, box);
  }
  // others: without the trunks the thing itself hangs on, for what is built close to them on purpose. only: one chain
  dist(x, y, z, others = false, only = null) {
    let d = 9;
    for (const s of this.segs) {
      if ((others && s.main) || (only && s.ch !== only)) continue;
      const px = x - s.x,
        py = y - s.y,
        pz = z - s.z,
        t = clamp((px * s.dx + py * s.dy + pz * s.dz) / s.l, 0, 1),
        e = Math.sqrt((px - s.dx * t) ** 2 + (py - s.dy * t) ** 2 + (pz - s.dz * t) ** 2) - s.r0 - s.dr * t;
      if (e < d) d = e;
    }
    return d;
  }
  // tall: half the height of the thing as a vector, so that its upper and lower edge are free as well
  free(a, b, pad = 0.03, others = false, least = 0.08, tall = null) {
    const L = a.distanceTo(b),
      q = V();
    if (!this.segs.length) return [[0, L]];
    return spans(
      (t) => {
        q.lerpVectors(a, b, t / L);
        let m = this.dist(q.x, q.y, q.z, others);
        if (tall && m < 0.3)
          m = Math.min(
            m,
            this.dist(q.x + tall.x, q.y + tall.y, q.z + tall.z, others),
            this.dist(q.x - tall.x, q.y - tall.y, q.z - tall.z, others),
          );
        return m - pad;
      },
      0,
      L,
    ).filter(([s, e]) => e - s > least);
  }
}
// where f > 0 between a and b; f may not change faster than its argument (it is a distance), so free room is crossed in big steps
export function spans(f, a, b) {
  const out = [];
  let t = a,
    v = f(a),
    s = v > 0 ? a : null;
  while (t < b) {
    const t1 = Math.min(b, t + Math.max(0.012, Math.abs(v) * 0.95)),
      v1 = f(t1);
    if (v1 > 0 !== v > 0) {
      let lo = t,
        hi = t1;
      for (let i = 0; i < 7; i++) {
        const m = (lo + hi) / 2;
        if (f(m) > 0 === v > 0) lo = m;
        else hi = m;
      }
      if (v1 > 0) s = hi;
      else {
        out.push([s, lo]);
        s = null;
      }
    }
    t = t1;
    v = v1;
  }
  if (s !== null) out.push([s, b]);
  return out;
}
// A timber from a to b, w wide and h high (Shape.beam), in the pieces that what goes through leaves of it
export function timber(T, way, a, b, w, h, o = {}, others = false, least = 0.08) {
  const d = b.clone().sub(a).normalize(),
    up = o.up || UP,
    tall = up
      .clone()
      .addScaledVector(d, -up.dot(d))
      .normalize()
      .multiplyScalar(h / 2),
    at = (t) => a.clone().addScaledVector(d, t);
  for (const [s, e] of way.free(a, b, w / 2 + 0.005, others, least, tall)) T.beam(at(s), at(e), w, h, o);
}
// A board along z (b = { x0, x1, y0, y1, zs, ze } of Shape.board, in the frame of `way`) in the pieces that are left of it:
// piece({ x0, x1, zs, ze }, cut) with ends that follow what goes through. Pieces nowhere longer than `least` are waste. others: see Way.dist.
export function sawn(way, b, draw, others = false, least = 0.05) {
  const n = 9,
    at = (q, x) => (typeof q === 'function' ? q(x) : q),
    xs = Array.from({ length: n }, (_, i) => lerp(b.x0, b.x1, i / (n - 1))),
    holes = [];
  const piece = (zs, ze, cut) => {
    // without the corners where nothing is left
    const len = xs.map((x) => at(ze, x) - at(zs, x));
    if (Math.max(...len) < least) return;
    let i = 0,
      j = n - 1;
    while (len[i] < 0.006) i++;
    while (len[j] < 0.006) j--;
    draw(
      {
        x0: i ? lerp(xs[i - 1], xs[i], 0.6) : b.x0,
        x1: j < n - 1 ? lerp(xs[j + 1], xs[j], 0.6) : b.x1,
        zs,
        ze: (x) => Math.max(at(ze, x), at(zs, x) + 0.001),
      },
      cut,
    );
  };
  if (way.segs.length)
    xs.forEach((x, i) => {
      const s = at(b.zs, x),
        e = at(b.ze, x);
      if (e <= s) return;
      let last = s;
      for (const [p, q] of [
        ...spans((z) => Math.min(way.dist(x, b.y0, z, others), way.dist(x, b.y1, z, others)), s, e),
        [e, e],
      ]) {
        if (p - last > 0.004) holes.push({ i, lo: last, hi: p });
        last = q;
      }
    });
  if (!holes.length) {
    piece(b.zs, b.ze, false);
    return;
  }
  holes.sort((p, q) => p.lo - q.lo);
  const groups = [];
  for (const h of holes) {
    const g = groups.at(-1);
    if (g && h.lo <= g.hi + 0.03) {
      g.of.push(h);
      g.hi = Math.max(g.hi, h.hi);
    } else groups.push({ of: [h], hi: h.hi });
  }
  let from = b.zs;
  for (const g of groups) {
    const lo = [],
      hi = [];
    for (let i = 0; i < n; i++) {
      const own = g.of.filter((h) => h.i === i);
      if (own.length) {
        lo.push(Math.min(...own.map((h) => h.lo)));
        hi.push(Math.max(...own.map((h) => h.hi)));
      } else {
        const q = g.of.reduce((p, h) => (Math.abs(h.i - i) < Math.abs(p.i - i) ? h : p)),
          m = clamp((q.lo + q.hi) / 2, at(b.zs, xs[i]), at(b.ze, xs[i]));
        lo.push(m - 0.001);
        hi.push(m + 0.001);
      }
    }
    const along = (v) => (x) => {
      const t = clamp((x - b.x0) / (b.x1 - b.x0), 0, 1) * (n - 1),
        k = Math.min(n - 2, Math.floor(t));
      return lerp(v[k], v[k + 1], t - k);
    };
    piece(from, along(lo), true);
    from = along(hi);
  }
  piece(from, b.ze, true);
}

// ---------------------------------------------------------------- floors, and the bridges and nets that come to them
export const isFloor = (c) => /^(platform|deck|cabin)$/.test(c.type),
  isSpan = (c) => /^(bridge|net)$/.test(c.type);
// where js/design/draw.js puts the floor of a platform, deck or cabin
export function floorOf(c) {
  const [a, b] = c.trees.map((id) => ctx.site.trees.get(String(id))?.pos),
    p = c.params;
  if (!a || (c.type === 'deck' && !b)) return null;
  const az = b ? Math.atan2(b.x - a.x, b.z - a.z) : 0,
    at = b && c.type !== 'platform' ? a.clone().lerp(b, 0.5) : a.clone();
  at.y = a.y + p.y;
  const frame = rotY(
    b && c.type === 'deck' ? az : b && c.type === 'cabin' ? az + Math.PI / 2 : THREE.MathUtils.degToRad(p.rotDeg || 0),
  ).setPosition(at);
  return {
    frame,
    inv: frame.clone().invert(),
    w: p.w,
    l: c.type === 'deck' ? Math.hypot(b.x - a.x, b.z - a.z) + 1.2 : p.l,
    y: at.y,
  };
}
// the line a bridge or a net hangs along: the same curve as js/design/draw.js drawSpan
export function spanOf({ o, p }) {
  const P1 = attachPos(o.attach[0]),
    P2 = attachPos(o.attach[1]),
    span = P1.distanceTo(P2),
    sag = (p.sagPct / 100) * span,
    along = P2.clone().sub(P1).setY(0),
    flat = along.length();
  along.divideScalar(flat);
  const side = V(-along.z, 0, along.x);
  return {
    P1,
    P2,
    span,
    flat,
    along,
    side,
    at: (u, off = 0, y = 0) =>
      P1.clone()
        .lerp(P2, u)
        .addScaledVector(side, off)
        .add(V(0, -sag * 4 * u * (1 - u) + y, 0)),
  };
}
// another item of the design, judged while this one is drawn: the trees must not notice (js/th-model.js keeps the partner on the tree)
function judged(c) {
  const trees = c.trees.map((id) => ctx.site.trees.get(String(id)));
  if (trees.some((t) => !t)) return null;
  const A = DC.modelOf(trees[0], ctx.design),
    keep = A.spec.partner,
    ev = DC.evalComp(ctx.site, ctx.design, c);
  A.spec.partner = keep;
  return ev.error || ev.o.nofit ? null : ev;
}
const LOW = -1.5,
  HIGH = 1.02,
  HALF = 0.47; // a span this far below or above a floor ends at it; the way in is twice HALF wide
export const netWidth = (u) => Math.min(1, 4 * u * (1 - u) * 1.6 + 0.08);
// The span S (its end e, 0 or 1) comes out over the floor F: where it crosses the edge. null when it does not, or passes well above or below.
//   steps  it comes in so low that a ladder goes down to it   tall  its ropes need longer posts than the rail has
//   t, u   metres from the bark and share of the span   up   the line's height over the boards there   posts   [left, right], metres of the floor
//   edge(off, out)   the same t for a line `off` metres beside the middle one, `out` metres outside the edge
function meet(F, S, e) {
  const O = (e ? S.P2 : S.P1).clone().applyMatrix4(F.inv),
    D = S.along
      .clone()
      .multiplyScalar(e ? -1 : 1)
      .transformDirection(F.inv),
    N = S.side.clone().transformDirection(F.inv);
  const edge = (off, out = 0) => {
    let a = -1e9,
      b = 1e9;
    for (const [o, d, h] of [
      [O.x + N.x * off, D.x, F.w / 2 + out],
      [O.z + N.z * off, D.z, F.l / 2 + out],
    ]) {
      if (Math.abs(d) < 1e-6) {
        if (Math.abs(o) > h) return 0;
        continue;
      }
      const p = (-h - o) / d,
        q = (h - o) / d;
      a = Math.max(a, Math.min(p, q));
      b = Math.min(b, Math.max(p, q));
    }
    return b > Math.max(a, 0) ? b : 0;
  };
  const t = edge(0),
    u = t / S.flat;
  if (t < 0.02 || u > 0.9) return null;
  const up = S.at(e ? 1 - u : u).y - F.y - TOP;
  if (up < LOW || up > HIGH) return null;
  const steps = up < -0.3,
    out = steps ? 0.045 : -0.07,
    post = (off) => {
      const q = edge(off, out) || t;
      return V(O.x + N.x * off + D.x * q, 0, O.z + N.z * off + D.z * q);
    }; // a ladder stands outside the edge, posts are set in as those of the rail
  return {
    e,
    t,
    u,
    up,
    steps,
    tall: !steps && up > -0.03,
    edge,
    posts: [post(-HALF), post(HALF)],
    mid: V(O.x + D.x * t, 0, O.z + D.z * t),
    d: D,
    F,
  };
}
const shared = (a, b) => a.trees.map(String).filter((t) => b.trees.map(String).includes(t));
// the spans of the design that come to the floor c
export function landings(c, F) {
  const out = [];
  for (const b of ctx.design?.components || []) {
    if (!isSpan(b)) continue;
    const s = shared(b, c);
    if (s.length !== 1) continue;
    const ev = judged(b);
    if (!ev) continue;
    const m = meet(F, spanOf({ o: ev.o, p: b.params }), b.trees.map(String).indexOf(s[0]));
    if (m) out.push({ ...m, net: b.type === 'net' });
  }
  return out;
}
// the floors at the two ends of the span c: [landing or null, landing or null]
export function landed(c, S) {
  const out = [null, null];
  for (const f of ctx.design?.components || []) {
    if (!isFloor(f)) continue;
    const s = shared(f, c);
    if (s.length !== 1) continue;
    const F = floorOf(f),
      e = c.trees.map(String).indexOf(s[0]),
      m = F && judged(f) ? meet(F, S, e) : null;
    if (m && (!out[e] || m.t > out[e].t)) out[e] = m;
  }
  return out;
}
