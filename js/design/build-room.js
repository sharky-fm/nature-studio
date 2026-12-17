// The room of the cabin in the default look: boards with battens over their joints, a door, windows with bars, a shingled
// roof on rafters the trunk comes out of. Limbs that go through a wall or the roof have a hole sawn for them and a collar of
// canvas round them; door and windows are put where no limb is. Called by js/design/build.js; decoration only, like everything there.
import { cabinSize, porchDoor } from '../treehouse/roost.js';
import * as THREE from 'three';
import { CORD, WOOD } from '../render/build-materials.js';
import { sawn, timber } from './build-clear.js';
import { UP, V, clamp, lerp } from './shapes.js';

const WALL = [1.12, 1.12, 1.08],
  OAK = [1.3, 1.24, 1.12],
  PINE = [1.36, 1.44, 1.44],
  GREEN = [0.62, 0.74, 0.7],
  FLOOR = 0.025,
  IN = 1.3; // IN: how light the inner side of walls and roof is (over 1: the light that windows and door throw about inside)

// frame: the room's own metres → world (its floor at y = 0). trunk: { at, r, tree } when the tree goes up through the middle.
// land: the bridges that come to the floor (js/design/build-clear.js landings); the door is towards the first one, and always stands open:
// Move mode goes through it. Where it is is left in ev.room for js/move/blockers.js, so that the opening one sees is the one one walks through.
// way: the limbs and trunks in the room's metres.
export function room({ T, R, C, panes, p, ev }, frame, trunk, land, way) {
  const { W, L } = cabinSize(p.w, p.l, p.timber),
    H = 2.2,
    x = W / 2,
    z = L / 2;
  for (const t of [T, R, C]) t.frame.copy(frame);
  // the sides: out = which way it looks, along = along it, l = its length
  const sides = [
    { c: V(0, 0, z), out: V(0, 0, 1), along: V(1, 0, 0), l: W, win: [0.72, 0.62] },
    { c: V(0, 0, -z), out: V(0, 0, -1), along: V(-1, 0, 0), l: W, win: [0.72, 0.62] },
    { c: V(x, 0, 0), out: V(1, 0, 0), along: V(0, 0, -1), l: L, win: [1.1, 0.7] },
    { c: V(-x, 0, 0), out: V(-1, 0, 0), along: V(0, 0, 1), l: L, win: [1.1, 0.7] },
  ];
  // how much room there is round an opening in side s: its middle u, height y, width, height; deep = also this far before and behind it
  const room = (s, [u, y, w, h], deep = 0) => {
    let m = 9;
    const q = V(),
      a = Math.ceil(w / 0.14),
      b = Math.ceil(h / 0.14);
    for (const d of deep ? [0, 0.35, 0.7, deep, -0.3] : [0])
      for (let i = 0; i <= a; i++)
        for (let j = 0; j <= b; j++) {
          q.copy(s.c)
            .addScaledVector(s.along, u + (i / a - 0.5) * w)
            .addScaledVector(s.out, d)
            .setY(y + (j / b - 0.5) * h);
          m = Math.min(m, way.dist(q.x, q.y, q.z));
        }
    return m;
  };
  const best = (tries, free) => {
    let top = null;
    for (const t of tries) {
      t.free = free(t);
      if (t.free > 0.07) return t;
      if (!top || t.free > top.free) top = t;
    }
    return top;
  }; // the first with room enough, or the one with the most
  const doorAt = (s, u, open) => {
      const w = open ? 0.98 : 0.78,
        e = s.l / 2 - w / 2 - 0.13;
      return { s, open, hole: [clamp(u, -e, e), 0.98, w, 1.9] };
    },
    set = (t) => {
      if (t) Object.assign(t.s, { hole: t.hole, door: t.open ? 'open' : 'shut' });
    };
  if (p.timber) {
    const d = porchDoor(p.w, p.l);
    set({ s: sides[d.side], open: true, hole: [d.u, 1.025, d.w, 2] });
    for (const s of sides) s.win = [Math.min(2.3, s.l - 0.45), 1.08];
  }
  for (const g of p.timber ? [] : land)
    for (const s of sides) {
      const k = g.d.dot(s.out);
      if (k < 0.05 || s.door) continue;
      const q = g.mid.clone().addScaledVector(g.d, s.c.clone().sub(g.mid).dot(s.out) / k),
        u = q.sub(s.c).dot(s.along);
      if (Math.abs(u) > s.l / 2) continue;
      set(
        best(
          [0, 0.2, -0.2, 0.4, -0.4, 0.7, -0.7, 1, -1].map((d) => doorAt(s, u + d, true)),
          (t) => room(s, t.hole, 0.9),
        ),
      );
    }
  if (!sides.some((s) => s.door))
    set(
      best(
        [2, 3, 0, 1].flatMap((i) => [-0.16, 0, 0.16, -0.32, 0.32].map((f) => doorAt(sides[i], sides[i].l * f, true))),
        (t) => room(t.s, t.hole, 0.9),
      ),
    );
  {
    const i = sides.findIndex((s) => s.door),
      h = sides[i].hole;
    if (ev) ev.room = { side: i, u: h[0], w: h[2], h: FLOOR + h[3] };
  }
  for (const s of sides)
    if (!s.door) {
      const [w, h] = s.win,
        t = best(
          [1, 0.75, 0.55].flatMap((k) =>
            [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.85, -0.85].flatMap((u) =>
              Math.abs(u) + (w * k) / 2 + 0.14 > s.l / 2 ? [] : [{ hole: [u, 1.35, w * k, Math.max(0.4, h * k)] }],
            ),
          ),
          (q) => room(s, q.hole) - 0.03,
        );
      s.hole = t && t.free > 0.02 ? t.hole : null;
    }
  for (const s of sides)
    wall(
      {
        T,
        R,
        C,
        panes,
        frame,
        way,
        stain: p.timber === 'cedar' ? [1.34, 0.88, 0.59] : p.timber === 'pine' ? [1.42, 1.44, 1.28] : WALL,
      },
      s,
      H,
    );
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    T.vary(OAK, 0.08);
    T.old = 0.25;
    timber(T, way, V(sx * x, FLOOR, sz * z), V(sx * x, H + 0.02, sz * z), 0.1, 0.1, { up: V(0, 0, 1) });
  }
  if (p.timber) {
    T.frame.copy(frame);
    for (const side of [-1, 1]) {
      // Copper-capped porch lights on the entry corner posts. Batched with the room.
      const z0 = side * z,
        x0 = x + 0.19;
      if (way.dist(x0, 1.7, z0) < 0.18) continue;
      const rim = [0.34, 0.28, 0.22];
      T.old = 0;
      T.tint = rim;
      T.beam(V(x, 1.98, z0), V(x0 + 0.08, 1.98, z0), 0.045, 0.05);
      T.beam(V(x0, 1.98, z0), V(x0, 1.91, z0), 0.028, 0.028);
      for (const y of [1.56, 1.9]) T.beam(V(x0, y - 0.024, z0), V(x0, y + 0.024, z0), 0.25, 0.25);
      T.tint = [5, 3.1, 0.75];
      T.beam(V(x0, 1.57, z0), V(x0, 1.89, z0), 0.18, 0.18);
      T.tint = rim;
      for (const dx of [-0.095, 0.095])
        for (const dz of [-0.095, 0.095]) T.beam(V(x0 + dx, 1.57, z0 + dz), V(x0 + dx, 1.89, z0 + dz), 0.018, 0.018);
    }
  }
  if (!ev?.cutaway) roof({ T, R, C, frame, way, lantern: !!p.timber }, W, L, H, trunk);
}
// boards in a plane with limbs sawn out: M puts the plane's metres (y out of it, z along the boards) into the room's
function plane(T, frame, way, M, box) {
  const flat = way.in(M, box),
    m = frame.clone().multiply(M);
  return {
    flat,
    board: (b, others) =>
      sawn(
        flat,
        b,
        (q, cut) => {
          T.frame.copy(m);
          T.board({ ...b, ...q, steps: cut ? 8 : 1 });
          T.frame.copy(frame);
        },
        others,
        0.03,
      ),
  };
}

// Where a limb goes through a plane (M as above, inside(x, z) = is that on the plane's own surface): oiled canvas from the
// edge of the hole to the limb, tied to both with cord. It keeps the rain out and gives when the limb moves.
function collars({ C, R, frame }, flat, M, inside, n = 22) {
  const m = frame.clone().multiply(M),
    P = V(),
    keep = [C.frame.clone(), R.frame.clone()];
  C.frame.copy(m);
  R.frame.copy(m);
  for (const ch of flat.chains)
    if (!ch.main)
      for (let i = 0; i < ch.pts.length - 1; i++) {
        const a = ch.pts[i],
          b = ch.pts[i + 1];
        if (a.y > 0 === b.y > 0) continue;
        const t = a.y / (a.y - b.y),
          c = a.clone().lerp(b, t),
          up = b.y > a.y ? 1 : -1,
          d = b.clone().sub(a).normalize().multiplyScalar(up),
          r = lerp(ch.rad[i], ch.rad[i + 1], t);
        if (!inside(c.x, c.z) || r < 0.012 || d.y < 0.16) continue;
        const walk = (s) => {
          let k = up > 0 ? i + 1 : i,
            q = c.clone(),
            left = s,
            rad = r;
          for (; ch.pts[k]; k += up) {
            const e = q.distanceTo(ch.pts[k]);
            if (e >= left) {
              q.lerp(ch.pts[k], left / e);
              rad = lerp(rad, ch.rad[k], left / e);
              break;
            }
            left -= e;
            q.copy(ch.pts[k]);
            rad = ch.rad[k];
          }
          return { q, rad };
        }; // s metres along the limb, outwards
        const far = walk(clamp((0.07 + r * Math.sqrt(1 - d.y * d.y)) / d.y + 0.03, 0.12, 1.0)),
          A = [],
          B = [];
        for (let k = 0; k <= n; k++) {
          const w = (k / n) * Math.PI * 2,
            x = Math.cos(w),
            z = Math.sin(w);
          let q = r * 0.8;
          while (
            q < 1.4 &&
            Math.min(
              flat.dist(c.x + x * q, -0.014, c.z + z * q, false, ch),
              flat.dist(c.x + x * q, 0.014, c.z + z * q, false, ch),
            ) < 0
          )
            q += 0.01;
          q += 0.035;
          A.push(V(c.x + x * q, 0.034, c.z + z * q));
          P.set(x, 0, z).addScaledVector(d, -d.dot(P)).normalize();
          B.push(far.q.clone().addScaledVector(P, far.rad + 0.008 + 0.004 * Math.sin(w * 5)));
        }
        const edge = (k) => lerp(0, 1, k);
        C.sheet(
          n,
          4,
          (k, j) => {
            const u = edge(j / 4),
              q = A[k].clone().lerp(B[k], u);
            q.y += 0.02 * Math.sin(Math.PI * u) * (1 + 0.5 * Math.sin(k * 1.9));
            return q;
          },
          { tintOf: () => [0.5, 0.47, 0.38], pic: CORD.canvas, wide: 6.28 * r, long: 0.3, size: 0.16, through: 0.5 },
        );
        R.tint = [1, 1, 1];
        R.rope(
          A.map((q) => q.clone().setY(0.04)),
          0.0065,
        );
        for (const s of [0, 0.016, 0.032])
          R.rope(
            B.map((q) => q.clone().addScaledVector(d, -s).add(P.copy(q).sub(far.q).normalize().multiplyScalar(0.006))),
            0.0065,
          );
      }
  C.frame.copy(keep[0]);
  R.frame.copy(keep[1]);
}

function wall(k, s, H) {
  const { T, R, panes, frame, way } = k,
    M = new THREE.Matrix4().makeBasis(V().crossVectors(s.out, UP), s.out, UP).setPosition(s.c),
    { flat, board } = plane(T, frame, way, M, { x: s.l / 2 + 0.1, z: H + 0.1, y0: -0.15, y1: 0.2 }); // the plane's x is -u
  const P = (u, y, d = 0) => s.c.clone().addScaledVector(s.along, u).addScaledVector(s.out, d).setY(y),
    none = !s.hole,
    [hu, hy, hw, hh] = s.hole || [0, 1, 0, 0],
    a = none ? 99 : hu - hw / 2,
    b = none ? 99 : hu + hw / 2,
    lo = s.door ? FLOOR : hy - hh / 2,
    hi = s.door ? FLOOR + hh : hy + hh / 2,
    n = Math.round(s.l / 0.155),
    bw = s.l / n;
  const up = (u, y0, y1, w, t, d, o) => {
      if (y1 - y0 > 0.03 && w > 0.01)
        board({
          x0: -u - w / 2,
          x1: -u + w / 2,
          y0: d - t / 2,
          y1: d + t / 2,
          zs: y0,
          ze: y1,
          ease: 0.007,
          pic: WOOD.beam,
          under: IN,
          ...o,
        });
    },
    skin = { pic: WOOD.board, side: 0.7, ease: 0.003 },
    plank = { pic: WOOD.board };
  const flatBoard = (u0, u1, y, h, t, d) => {
    T.vary(OAK, 0.08);
    timber(T, way, P(u0, y, d), P(u1, y, d), t, h, { pic: WOOD.board, under: 0.8 });
  };
  for (let i = 0; i < n; i++) {
    const u0 = -s.l / 2 + i * bw,
      u1 = u0 + bw,
      m = (u0 + u1) / 2,
      w = bw - 0.002;
    T.vary(k.stain, 0.16);
    T.old = clamp(0.55 + (T.R() - 0.5) * 0.35, 0, 1);
    if (u1 <= a || u0 >= b) up(m, FLOOR, H, w, 0.024, 0, skin);
    else {
      up(m, FLOOR, lo, w, 0.024, 0, skin);
      up(m, hi, H, w, 0.024, 0, skin);
      if (u0 < a) up((u0 + a) / 2, lo, hi, a - u0, 0.024, 0, skin);
      if (u1 > b) up((b + u1) / 2, lo, hi, u1 - b, 0.024, 0, skin);
    }
    if (!i) continue;
    T.vary(k.stain, 0.12); // the batten over the joint
    if (u0 < a - 0.08 || u0 > b + 0.08) up(u0, FLOOR + 0.1, H - 0.09, 0.042, 0.016, 0.02, skin);
    else {
      up(u0, hi + 0.08, H - 0.09, 0.042, 0.016, 0.02, skin);
      if (!s.door) up(u0, FLOOR + 0.1, lo - 0.05, 0.042, 0.016, 0.02, skin);
    }
  }
  collars(k, flat, M, (x, z) => Math.abs(x) < s.l / 2 && z > FLOOR && z < H);
  // sill and top plate, a rail along the inside, and the frame round the opening
  T.old = 0.22;
  const foot = FLOOR + 0.055;
  if (s.door) {
    flatBoard(-s.l / 2, a - 0.07, foot, 0.1, 0.035, 0.024);
    flatBoard(b + 0.07, s.l / 2, foot, 0.1, 0.035, 0.024);
  } else flatBoard(-s.l / 2, s.l / 2, foot, 0.1, 0.035, 0.024);
  flatBoard(-s.l / 2, s.l / 2, H - 0.05, 0.1, 0.04, 0.026);
  flatBoard(-s.l / 2, s.l / 2, H - 0.04, 0.09, 0.05, -0.037);
  if (none) return;
  flatBoard(a - 0.075, b + 0.075, hi + 0.035, 0.07, 0.04, 0.028);
  if (!s.door) flatBoard(a - 0.095, b + 0.095, lo - 0.02, 0.04, 0.085, 0.045);
  for (const u of [a - 0.035, b + 0.035]) {
    T.vary(OAK, 0.08);
    up(u, lo, hi, 0.07, 0.04, 0.028, plank);
  }
  if (s.door === 'open') {
    // the leaf stands open, flat against the wall beside the opening
    const side = a + s.l / 2 > s.l / 2 - b ? -1 : 1,
      e = side < 0 ? a - 0.08 : b + 0.08,
      q = (b - a) / 5;
    for (let i = 0; i < 5; i++) {
      T.vary(GREEN, 0.1);
      T.old = 0.28;
      up(e + side * q * (i + 0.5), lo + 0.012, hi - 0.004, q - 0.004, 0.028, 0.075, plank);
    }
    for (const y of [lo + 0.3, hi - 0.28]) {
      T.vary([0.55, 0.66, 0.62], 0.08);
      timber(T, way, P(e + side * 0.03, y, 0.097), P(e + side * (b - a - 0.03), y, 0.097), 0.02, 0.11, plank);
      R.tint = [0.5, 0.48, 0.45];
      R.band([P(e - side * 0.05, y, 0.06), P(e + side * 0.28, y, 0.112)], 0.045, 0.006, UP, { pic: CORD.steel });
    }
  } else if (s.door) {
    const q = (b - a) / 5,
      y2 = [lo + 0.3, hi - 0.28];
    for (let i = 0; i < 5; i++) {
      T.vary(GREEN, 0.1);
      T.old = 0.28;
      up(a + q * (i + 0.5), lo + 0.012, hi - 0.004, q - 0.004, 0.028, -0.004, plank);
    }
    for (const y of y2) {
      T.vary([0.55, 0.66, 0.62], 0.08);
      T.beam(P(a + 0.03, y, 0.018), P(b - 0.03, y, 0.018), 0.02, 0.11, plank);
      R.tint = [0.5, 0.48, 0.45];
      R.band([P(a + 0.005, y, 0.032), P(a + 0.3, y, 0.032)], 0.045, 0.006, UP, { pic: CORD.steel });
    }
    R.ring(P(b - 0.1, (lo + hi) / 2, 0.035), s.out, 0.035, 0.006);
  } else {
    panes.push([
      [P(a, lo, -0.006), P(b, lo, -0.006), P(b, hi, -0.006), P(a, hi, -0.006)].map((v) => v.applyMatrix4(frame)),
      s.out.clone().transformDirection(frame),
    ]);
    const nx = Math.max(2, Math.round(hw / 0.36));
    for (let i = 1; i < nx; i++) {
      T.vary(OAK, 0.05);
      up(lerp(a, b, i / nx), lo, hi, 0.026, 0.026, 0.004, plank);
    }
    flatBoard(a, b, (lo + hi) / 2, 0.026, 0.026, 0.004);
  }
}

// The plain roof's height and eaves, a hand wider: rafters from the eaves to the ridges and to a frame round the trunk, boards
// on them, shingles in rows on the boards, and boards on the ridges
function roof(k, W, L, H, trunk) {
  const { T, R, frame, way } = k;
  const ez = (Math.hypot(W, L) / 2 + 0.3) / Math.SQRT2 + 0.12,
    ex = (ez - 0.12) * (W / L > 1 ? 1 : W / L) + 0.16,
    y0 = H - 0.02,
    top = H + 1.2,
    apex = V(0, top, 0),
    eaves = [V(-ex, y0, ez), V(ex, y0, ez), V(ex, y0, -ez), V(-ex, y0, -ez)],
    inv = frame.clone().invert(),
    floorY = trunk ? V().setFromMatrixPosition(frame).y - trunk.tree.root.position.y : 0;
  const stem = (y, a, off = 0) => {
    const q = trunk.at(floorY + y, a).applyMatrix4(inv),
      o = trunk.at(floorY + y, a + Math.PI).applyMatrix4(inv),
      d = V(q.x - o.x, 0, q.z - o.z).normalize();
    return { q: q.addScaledVector(d, off), d };
  }; // the bark, in the room's metres
  const heart = trunk ? stem(top - 0.2, 0).q.lerp(stem(top - 0.2, Math.PI).q, 0.5) : null,
    free = trunk ? trunk.r + 0.05 : 0,
    stop = 1 - (trunk ? free + 0.1 : 0.07) / Math.min(ex, ez); // how far up the rafters go
  for (let s = 0; s < 4; s++) {
    const a = eaves[s],
      b = eaves[(s + 1) % 4],
      m = a.clone().add(b).multiplyScalar(0.5),
      len = a.distanceTo(b),
      slope = apex.clone().sub(m),
      sl = slope.length(),
      su = slope.normalize(),
      al = b.clone().sub(a).normalize(),
      out = V().crossVectors(al, su).normalize();
    if (out.y < 0) out.negate();
    const turn = Math.sign(V().crossVectors(out, su).dot(al));
    // the boards under the shingles, and what carries them
    const X = V().crossVectors(out, al),
      sg = Math.sign(X.dot(su)),
      M = new THREE.Matrix4().makeBasis(X, out, al).setPosition(m),
      { flat, board } = plane(T, frame, way, M, { x: sl + 0.1, z: len / 2 + 0.1, y0: -0.15, y1: 0.2 }),
      wide = (v) => (len / 2) * (1 - v / sl),
      nb = Math.round(sl / 0.168);
    for (let i = 0; i < nb; i++) {
      const v0 = (i / nb) * sl + 0.002,
        v1 = ((i + 1) / nb) * sl - 0.002;
      if (wide(v0) < 0.06) continue;
      T.vary(PINE, 0.12);
      T.old = 0.08 + 0.12 * T.R();
      board({
        x0: Math.min(sg * v0, sg * v1),
        x1: Math.max(sg * v0, sg * v1),
        y0: -0.028,
        y1: -0.008,
        zs: (x) => -Math.max(0.002, wide(Math.abs(x))),
        ze: (x) => Math.max(0.002, wide(Math.abs(x))),
        pic: WOOD.board,
        ease: 0.002,
        top: 0.5,
        side: 0.6,
        under: IN,
      });
    }
    collars(k, flat, M, (x, z) => x * sg > 0 && Math.abs(z) < wide(x * sg) - 0.03);
    const on = (u, v, d) => m.clone().addScaledVector(al, u).addScaledVector(su, v).addScaledVector(out, d),
      wood = { pic: WOOD.board, under: IN, side: 0.9, top: 0.6 };
    for (let i = 0, c = Math.ceil((len - 0.36) / 0.5); i <= c; i++) {
      const u = lerp(-len / 2 + 0.18, len / 2 - 0.18, i / c),
        v = Math.min(stop, 1 - Math.abs(u) / (len / 2)) * sl - 0.03;
      if (v < 0.12) continue;
      T.vary(PINE, 0.1);
      T.old = 0.12;
      timber(T, way, on(u, 0.03, -0.072), on(u, v, -0.072), 0.045, 0.088, { ...wood, up: out });
    }
    T.vary(PINE, 0.06);
    T.old = 0.12;
    timber(
      T,
      way,
      on(-wide(stop * sl), stop * sl, -0.08),
      on(wide(stop * sl), stop * sl, -0.08),
      0.05,
      0.11,
      { ...wood, up: out },
      true,
    ); // the frame round the trunk
    timber(
      T,
      way,
      a.clone().add(V(0, -0.095, 0)),
      a
        .clone()
        .lerp(apex, stop)
        .add(V(0, -0.095, 0)),
      0.055,
      0.12,
      wood,
      true,
    ); // the rafter under the ridge
    const rows = Math.round(sl / 0.175);
    for (let r = 0; r < rows; r++) {
      const t = r / rows,
        half = (len / 2) * (1 - t) + 0.02;
      let u = -half + (T.R() - 0.5) * 0.05;
      while (u < half - 0.035) {
        const w = Math.min(0.09 + 0.11 * T.R(), half - u),
          um = u + w / 2,
          h = Math.min(0.36 + 0.04 * T.R(), sl * (1 - t) + 0.04),
          q = m
            .clone()
            .addScaledVector(al, u + w / 2)
            .addScaledVector(su, t * sl - 0.02 + (T.R() - 0.5) * 0.022)
            .addScaledVector(out, 0.022),
          e = q.clone().addScaledVector(su, h).addScaledVector(out, -0.019);
        u += w + 0.005;
        if (heart) {
          const d = Math.hypot(e.x - heart.x, e.z - heart.z),
            d0 = Math.hypot(q.x - heart.x, q.z - heart.z);
          if (d0 < free + 0.04) continue;
          if (d < free) e.lerp(q, Math.min(0.7, (free - d) / Math.max(0.05, d0 - d)));
        } // cut short at the trunk
        T.vary(k.lantern ? [0.38, 0.65, 0.59] : [0.66, 0.63, 0.6], 0.24);
        T.old = clamp(0.72 + (T.R() - 0.5) * 0.4, 0, 1);
        const long = e.distanceTo(q),
          top = lerp(0.86, 1, T.R()),
          dir = e.clone().sub(q).divideScalar(long);
        for (const [b0, b1] of way.free(q, e, 0.012, true, 0.05, al.clone().multiplyScalar(w * 0.45)))
          T.beam(q.clone().addScaledVector(dir, b0), q.clone().addScaledVector(dir, b1), w, 0.013, {
            up: out,
            pic: WOOD.board,
            ease: 0.002,
            top,
            steps: 2,
            ze: (x) => clamp((1 - Math.abs(um + turn * x) / (len / 2)) * sl - t * sl + 0.05 - b0, 0.02, b1 - b0),
          });
      }
    }
    T.vary(OAK, 0.06);
    T.old = 0.25;
    timber(
      T,
      way,
      a
        .clone()
        .addScaledVector(al, -0.02)
        .add(V(0, -0.045, 0)),
      b
        .clone()
        .addScaledVector(al, 0.02)
        .add(V(0, -0.045, 0)),
      0.026,
      0.13,
      { pic: WOOD.board },
    ); // the board along the eaves
    T.vary([0.62, 0.58, 0.54], 0.1);
    T.old = 0.6;
    timber(
      T,
      way,
      a.clone().add(V(0, 0.035, 0)),
      a
        .clone()
        .lerp(apex, trunk ? 1 - (free + 0.06) / Math.hypot(ex, ez) : 1)
        .add(V(0, 0.035, 0)),
      0.11,
      0.02,
      { pic: WOOD.board },
      true,
    );
  }
  if (!trunk) {
    T.vary(OAK);
    T.old = 0.4;
    T.pole(V(0, top - 0.1, 0), V(0, top + 0.3, 0), 0.045, { taper: 0.6, crook: 0 });
    return;
  }
  // a sleeve of oiled canvas, tied to the trunk, keeps the rain out and gives when the tree sways
  const hi = top + 0.1,
    off = [0.2, 0.11, 0.035, 0.012];
  T.tint = [0.42, 0.4, 0.34];
  const rows = 14,
    cols = 64,
    at = (i, j) => {
      const k = (i / rows) * 3,
        f = Math.min(2, Math.floor(k)),
        w = (j / cols) * Math.PI * 2,
        foot = stem(top - 0.36, w, off[0]).q,
        low = top - (top - y0) * Math.max(Math.abs(foot.x) / ex, Math.abs(foot.z) / ez) + 0.034,
        y = lerp(low, hi, i / rows),
        { q, d } = stem(y, w, lerp(off[f], off[f + 1], k - f) + 0.006 * Math.sin(w * 5));
      return { q: q.setY(y), d };
    },
    G = [],
    cut = [];
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) {
      const g = at(i, j);
      G.push(g);
      cut.push(way.dist(g.q.x, g.q.y, g.q.z, true) < -0.005);
    }
  const W1 = cols + 1,
    place = G.map(({ q }, k) => {
      // where a limb leaves the trunk in the middle of it, the canvas is cut to the limb
      if (!cut[k]) return q;
      const i = Math.floor(k / W1),
        j = k % W1;
      for (const [a, b] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const v = i + a,
          u = (j + b + cols) % cols;
        if (v < 0 || v > rows || cut[v * W1 + u]) continue;
        let p = q.clone(),
          o = G[v * W1 + u].q.clone();
        for (let s = 0; s < 6; s++) {
          const h = p.clone().lerp(o, 0.5);
          if (way.dist(h.x, h.y, h.z, true) < -0.005) p = h;
          else o = h;
        }
        return o;
      }
      return q;
    });
  for (const s of [1, -1]) {
    const i0 = T.p.length / 3;
    G.forEach(({ d }, k) => {
      const q = place[k];
      T.put(
        q.x,
        q.y,
        q.z,
        d.x * 0.9 * s,
        0.4 * s,
        d.z * 0.9 * s,
        ((k % W1) / cols) * 1.68,
        q.y,
        WOOD.pole,
        0.2,
        s > 0 ? 1 : 0.8,
      );
    }); // its outside, and its inside as one sees it from the room
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const a = i * W1 + j,
          b = a + W1;
        if (cut[a] && cut[b] && cut[a + 1] && cut[b + 1]) continue;
        T.tri(i0 + a, i0 + b, i0 + a + 1);
        T.tri(i0 + a + 1, i0 + b, i0 + b + 1);
      }
  }
  R.tint = [1, 1, 1];
  for (const y of [hi - 0.055, hi - 0.035, hi - 0.015])
    R.rope(
      Array.from({ length: 25 }, (_, j) => stem(y, (j / 24) * Math.PI * 2, 0.022).q.setY(y)),
      0.0095,
    );
}
