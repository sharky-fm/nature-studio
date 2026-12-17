// What of a design is in the way: walls, rails and their posts, roofs, the underside of boards, hand ropes, hammocks, from its JSON and the
// design logic, as the things of js/move/solids.js. Not for the legacy profile, and ?classic=1 does not load it.
//   blockers(c, ev, { surfs, groundAt })   one component → its things
//   railOf(surf, surfs, groundAt), cabinPlan(w, l)   where a deck has its rail and the gap in it, where a cabin has its walls and its door.
//                                          js/design/draw.js draws from the same two, so that what is seen is what is met
import { FLOOR_TOP, attachPos, heightOn, spanY } from './design-world.js';
import { stairRail } from '../treehouse/ways.js';
import { cabinSize, porchDoor } from '../treehouse/roost.js';
import { chain, fence, lid, rectEdge } from './solids.js';

// ---------------------------------------------------------------- rails and cabins, in the deck's own frame (x across, z along)
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const RAIL_H = 1,
  POST = 0.035,
  GAP = 1,
  GATE_MIN = 0.16; // m: the rail opens at least this far either side of a span's line (+ 0.15): a wire walk is stepped onto as a log is
// Where a w x l deck has its rail: runs [x0, z0, x1, z1] and posts [x, z]. open(x, z) → true where one walks on over the edge there
// (a bridge, a net or another deck begins); way: the side with the gap to step off at, 'x+' | 'x-' | 'z+' | 'z-'.
// skip: the sides with no rail at all (a rail style 'none', js/move/design-world.js railStyles)
export function railRuns(w, l, way, open = () => false, skip = null) {
  const W = w / 2,
    L = l / 2,
    runs = [],
    posts = [],
    post = (x, z) => {
      if (!posts.some((p) => Math.hypot(p[0] - x, p[1] - z) < 0.05)) posts.push([x, z]);
    };
  for (const [name, ax, az, bx, bz, ox, oz] of [
    ['z-', -W, -L, W, -L, 0, -1],
    ['x+', W, -L, W, L, 1, 0],
    ['z+', W, L, -W, L, 0, 1],
    ['x-', -W, L, -W, -L, -1, 0],
  ]) {
    if (skip?.has(name)) continue;
    const D = Math.hypot(bx - ax, bz - az),
      n = Math.max(4, Math.round(D / 0.1)),
      free = (k) => {
        const u = (k + 0.5) / n,
          x = ax + (bx - ax) * u,
          z = az + (bz - az) * u;
        return (
          (name === way && Math.abs(u - 0.5) * D < Math.min(GAP, D * 0.5) / 2) || open(x + ox * 0.35, z + oz * 0.35)
        );
      };
    for (let k = 0; k < n; k++) {
      if (free(k)) continue;
      let e = k;
      while (e + 1 < n && !free(e + 1)) e++;
      if (((e + 1 - k) / n) * D > 0.15) {
        const p = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n],
          q = [ax + ((bx - ax) * (e + 1)) / n, az + ((bz - az) * (e + 1)) / n];
        runs.push([...p, ...q]);
        post(...p);
        post(...q);
      }
      k = e;
    }
  }
  return { runs, posts, h: RAIL_H, post: POST };
}
const turned = (cx, cz, yaw) => {
  const s = Math.sin(yaw),
    c = Math.cos(yaw);
  return (x, z) => [cx + x * c + z * s, cz - x * s + z * c];
}; // a point of the deck's frame in the world
// the rail of a platform or deck of a design, given every surface of it: the gap is on the side where the ground is nearest.
// gates: where a ladder, stair, slide or pole arrives (js/treehouse/ways.js way.gate); a floor with one of its own has no other gap
const SIDE_NAMES = ['z-', 'x+', 'z+', 'x-'];
export function railOf(surf, surfs, groundAt, gates = []) {
  const mine = gates.filter((g) => g.host === surf.compId);
  const yaw = surf.yaw,
    at = turned(surf.center.x, surf.center.z, yaw),
    sides = surf.deck ? ['x+', 'x-'] : ['z+', 'x+', 'z-', 'x-'],
    out = {
      'x+': [surf.w / 2 + 0.8, 0],
      'x-': [-surf.w / 2 - 0.8, 0],
      'z+': [0, surf.l / 2 + 0.8],
      'z-': [0, -surf.l / 2 - 0.8],
    };
  let way = sides[0],
    best = -Infinity;
  for (const k of sides) {
    const g = groundAt(...at(...out[k]));
    if (g > best + 0.05) {
      best = g;
      way = k;
    }
  }
  if (mine.length) way = null; // the way down is the ladder, the stair, the slide or the pole
  const [ox, oz] = out[way || sides[0]],
    l = Math.hypot(ox, oz),
    mid = at(ox - (ox / l) * 0.8, oz - (oz / l) * 0.8),
    far = at(ox, oz),
    gap = { x: mid[0], z: mid[1], dx: (far[0] - mid[0]) / 0.8, dz: (far[1] - mid[1]) / 0.8 }; // the middle of the gap, and the way out
  return {
    gap,
    ...railRuns(
      surf.w,
      surf.l,
      way,
      (x, z) => {
        const [X, Z] = at(x, z);
        if (mine.some((g) => Math.hypot(X - g.x, Z - g.z) < g.half)) return true;
        return surfs.some((s) => {
          if (s === surf || s.compId === surf.compId) return false;
          const h = heightOn(s.kind === 'span' && s.half < GATE_MIN ? { ...s, half: GATE_MIN } : s, X, Z);
          const up = h - surf.y;
          if (s.kind === 'ramp' || s.kind === 'helix') return false; // stairs and slides open it by their gate
          return h !== null && (s.kind === 'span' ? up > -1.5 && up < 1.02 : Math.abs(up) < 0.6);
        });
      },
      surf.rails ? new Set(SIDE_NAMES.filter((n, i) => surf.rails[i] === 'none')) : null,
    ),
  }; // a bridge that comes lower or higher has a ladder there (js/design/build-clear.js landings)
}
// The room on a cabin's floor (w x l): its walls [x0, z0, x1, z1, from, to] and the door in one of them.
// door: { side, u, w, h } as js/design/build-room.js has put it (toward a bridge, and where no limb is); without it the middle of the z- side, across from the window.
// side: z+ z- x+ x-, as SIDES; u: the door's middle, metres along the side from its own middle
export const SIDES = [
  [0, 1, 1, 0],
  [0, -1, -1, 0],
  [1, 0, 0, -1],
  [-1, 0, 0, 1],
]; // [out x, z, along x, z]
export function cabinPlan(w, l, door = null, style) {
  const { W, L } = cabinSize(w, l, style),
    H = 2.2,
    D = door || { side: 1, u: 0, w: Math.min(0.95, W - 0.7), h: 2.02 },
    walls = [];
  SIDES.forEach(([ox, oz, ax, az], i) => {
    const d = ox ? W / 2 : L / 2,
      half = ox ? L / 2 : W / 2,
      part = (a, b, y0, y1) => {
        if (b - a > 0.02) walls.push([ox * d + ax * a, oz * d + az * a, ox * d + ax * b, oz * d + az * b, y0, y1]);
      };
    if (i !== D.side) return part(-half, half, 0, H);
    const a = D.u - D.w / 2,
      b = D.u + D.w / 2;
    part(-half, a, 0, H);
    part(b, half, 0, H);
    part(a, b, D.h, H);
  });
  return {
    W,
    L,
    H,
    thick: 0.08,
    door: D,
    walls,
    roof: { R: Math.hypot(W, L) / 2 + 0.3, h: 1.2, k: W / L > 1 ? 1 : W / L },
  };
}

// the door of a cabin in the world, for who has to find the way through it: its middle, the way out (nx, nz), the floor, half the width and the depth of the room behind it
const doorOf = (at, P, y) => {
  const D = P.door,
    [ox, oz, ax, az] = SIDES[D.side],
    d = ox ? P.W / 2 : P.L / 2,
    x0 = ox * d + ax * D.u,
    z0 = oz * d + az * D.u,
    [x, z] = at(x0, z0),
    [fx, fz] = at(x0 + ox, z0 + oz);
  return { x, z, nx: fx - x, nz: fz - z, y, half: (ox ? P.L : P.W) / 2, deep: 2 * d };
};

// ---------------------------------------------------------------- what is in the way
// around: { surfs (every walkable of the design), groundAt }
export function blockers(c, ev, { surfs, groundAt, gates = [] }) {
  if (!ev || ev.error || ev.o.nofit) return [];
  if (ev.way) {
    if (!ev.way.surfs.some((s) => s.stair)) return [];
    // Follow the slope so the player can still pass beneath the upper flight.
    return [-1, 1].map((sign) => {
      const { a, b, start, end, radius } = stairRail(ev.way, sign);
      return fence(
        c.id + '.rail' + sign,
        'rail',
        a.x,
        a.z,
        b.x,
        b.z,
        radius,
        (u) => a.y + (b.y - a.y) * u - 0.15,
        (u) => start + (end - start) * u,
        { thin: true },
      );
    });
  }
  const out = [],
    own = surfs.filter((s) => s.compId === c.id),
    id = (k) => `${c.id}.${k}`;
  for (const s of own) {
    if (s.kind === 'span') {
      out.push(...spanBlockers(s, surfs, id));
      continue;
    }
    const at = turned(s.center.x, s.center.z, s.yaw);
    out.push(
      lid(
        id('floor'),
        s.center.x,
        s.center.z,
        Math.hypot(s.w, s.l) / 2,
        rectEdge(s.center.x, s.center.z, s.yaw, s.w, s.l),
        () => s.y - 0.185,
        () => s.y,
        s.y,
        s.y - 0.185,
        { own: s },
      ),
    ); // own: the floor whose boards it is
    if (c.type === 'cabin') {
      const P = cabinPlan(s.w, s.l, c.params.timber ? porchDoor(s.w, s.l) : ev.room, c.params.timber),
        y = s.y - FLOOR_TOP,
        R = P.roof;
      P.walls.forEach((q, i) =>
        out.push(fence(id('wall' + i), 'wall', ...at(q[0], q[1]), ...at(q[2], q[3]), P.thick / 2, y + q[4], y + q[5])),
      );
      const a = s.yaw + Math.PI / 4,
        sn = Math.sin(a),
        cs = Math.cos(a),
        A = R.R * R.k,
        B = R.R,
        g = Math.hypot(1 / A, 1 / B),
        part = (x, z) => {
          const X = x - s.center.x,
            Z = z - s.center.z;
          return [X * cs - Z * sn, X * sn + Z * cs];
        },
        high = (x, z) => {
          const [m, n] = part(x, z);
          return y + P.H + R.h * (1 - Math.min(1, Math.abs(m) / A + Math.abs(n) / B));
        };
      out.push(
        lid(
          id('roof'),
          s.center.x,
          s.center.z,
          R.R,
          (x, z, o) => {
            const [m, n] = part(x, z),
              nx = (m < 0 ? -1 : 1) / A / g,
              nz = (n < 0 ? -1 : 1) / B / g;
            o.d = (Math.abs(m) / A + Math.abs(n) / B - 1) / g;
            o.nx = nx * cs + nz * sn;
            o.nz = -nx * sn + nz * cs;
            return o;
          },
          (x, z) => high(x, z) - 0.06,
          high,
          y + P.H + R.h,
          y + P.H - 0.06,
          {
            stand: true,
            door: doorOf(at, P, s.y),
            spots: [
              [1, 1],
              [0.5, 1],
              [0, 1],
              [-0.5, 1],
              [-1, 1],
              [-1, 0.5],
              [-1, 0],
              [-1, -0.5],
              [-1, -1],
              [-0.5, -1],
              [0, -1],
              [0.5, -1],
              [1, -1],
              [1, -0.5],
              [1, 0],
              [1, 0.5],
            ].map(([x, z]) => [...at(x * (P.W / 2 - 0.3), z * (P.L / 2 - 0.3)), s.y]),
            room: (p) => {
              const X = p.x - s.center.x,
                Z = p.z - s.center.z,
                c = Math.cos(s.yaw),
                n = Math.sin(s.yaw);
              return (
                Math.abs(X * c - Z * n) < P.W / 2 &&
                Math.abs(X * n + Z * c) < P.L / 2 &&
                p.y > s.y - 0.5 &&
                p.y < s.y + P.H
              );
            },
          },
        ),
      );
    }
    if (c.type !== 'cabin' || c.params.timber) {
      const P = railOf(s, surfs, groundAt, gates);
      P.runs.forEach((q, i) =>
        out.push(
          fence(id('rail' + i), 'rail', ...at(q[0], q[1]), ...at(q[2], q[3]), 0.03, s.y, s.y + P.h, {
            vaultable: true,
            thin: true,
          }),
        ),
      );
      P.posts.forEach((q, i) => {
        const [x, z] = at(...q);
        out.push(fence(id('post' + i), 'post', x, z, x + 1e-3, z, P.post, s.y, s.y + P.h, { thin: true }));
      });
    }
  }
  if (c.type === 'hammock' || c.type === 'portaledge') out.push(...hung(c, ev, id, groundAt));
  return out;
}
function spanBlockers(s, surfs, id) {
  const out = [],
    half = (u) => (s.net ? s.half * Math.min(1, 4 * u * (1 - u) * 1.6 + 0.08) : s.half),
    cx = (s.P1.x + s.P2.x) / 2,
    cz = (s.P1.z + s.P2.z) / 2;
  const uOf = (x, z) => ((x - s.P1.x) * s.along.x + (z - s.P1.z) * s.along.z) / s.len,
    offOf = (x, z) => (x - s.P1.x) * s.side.x + (z - s.P1.z) * s.side.z,
    y = (x, z) => spanY(s, clamp(uOf(x, z), 0, 1), offOf(x, z));
  const top = Math.max(s.P1.y, s.P2.y),
    low = Math.min(s.P1.y, s.P2.y) - s.sag - (s.net ? 0.15 : 0) - 0.06;
  out.push(
    lid(
      id('under'),
      cx,
      cz,
      Math.hypot(s.len / 2, s.half),
      (x, z, o) => {
        const u = uOf(x, z),
          off = offOf(x, z),
          a = Math.abs(off) - half(clamp(u, 0, 1)),
          b = Math.max(-u, u - 1) * s.len;
        if (a > b) {
          const g = off < 0 ? -1 : 1;
          o.d = a;
          o.nx = s.side.x * g;
          o.nz = s.side.z * g;
        } else {
          const g = u < 0.5 ? -1 : 1;
          o.d = b;
          o.nx = s.along.x * g;
          o.nz = s.along.z * g;
        }
        return o;
      },
      (x, z) => y(x, z) - 0.06,
      y,
      top,
      low,
      { net: !!s.net },
    ),
  );
  if (!s.net)
    for (const g of [-1, 1]) {
      // the hand ropes, where no deck is under them
      const px = (u) => s.P1.x + s.along.x * u * s.len + s.side.x * g * 0.4,
        pz = (u) => s.P1.z + s.along.z * u * s.len + s.side.z * g * 0.4,
        over = (u) =>
          surfs.some((o) => {
            if (o === s) return false;
            const h = heightOn(o, px(u), pz(u));
            return h !== null && Math.abs(h - spanY(s, u, 0)) < 0.7;
          });
      let a = Math.min(0.2, 0.25 / s.len),
        b = 1 - a;
      while (a < 0.5 && over(a)) a += 0.01;
      while (b > 0.5 && over(b)) b -= 0.01;
      if (b - a < 0.05) continue;
      const at = (u) => spanY(s, a + (b - a) * u, 0);
      out.push(
        fence(id('rope' + (g > 0 ? 1 : 0)), 'rail', px(a), pz(a), px(b), pz(b), 0.02, at, (u) => at(u) + 1, {
          thin: true,
        }),
      );
    }
  return out;
}
function hung(c, ev, id, groundAt) {
  // as js/design/draw.js drawHammock and drawPortaledge hang them
  const { o } = ev;
  if (c.type === 'portaledge') {
    const a = o.attach[0],
      P = attachPos(a),
      y = Math.max(groundAt(P.x, P.z) + 2, P.y - 1.6),
      yaw = a.limb.az + Math.PI / 2;
    return [
      lid(
        id('ledge'),
        P.x,
        P.z,
        1.12,
        rectEdge(P.x, P.z, yaw, 2.1, 0.75),
        () => y - 0.06,
        () => y,
        y,
        y - 0.06,
        { stand: true },
      ),
    ];
  }
  const [P1, P2] = o.attach.map(attachPos),
    gy = Math.min(groundAt(P1.x, P1.z), groundAt(P2.x, P2.z));
  let e1, e2;
  if (o.mode === 'two') {
    e1 = P1.clone().lerp(P2, 0.14);
    e2 = P1.clone().lerp(P2, 0.86);
    e1.y -= 0.35;
    e2.y -= 0.35;
  } else {
    e1 = P1.clone();
    e2 = P2.clone();
    e1.y = e2.y = gy + 1.25;
  }
  const pts = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6,
      q = e1.clone().lerp(e2, t);
    pts.push([q.x, q.y - Math.sin(Math.PI * t) * 0.5 + 0.06, q.z, 0.05 + 0.2 * Math.sin(Math.PI * t) ** 0.6]);
  }
  return [chain(id('cloth'), pts, { kind: 'hammock', vaultable: true, stand: false })];
}
