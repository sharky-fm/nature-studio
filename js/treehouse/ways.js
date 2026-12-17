// Ways up and down a treehouse, and how they snap to a floor (2026-12-17): ladder, rope ladder, spiral or straight stair, slide,
// fire pole. The rules only: no page, no meshes, runs in plain node (js/design-core.js scores with it, tools/ns.mjs too).
//
//   const host = hostOf(design, c)                    the platform, floor or cabin a way stands at (c.on, or the first one on its tree)
//   const way = wayOf(site, c, floor)                  floor: the host's walkable (js/move/design-world.js walkables) → the geometry
//   way = { kind, P, n, t, Y, rise, gate, surfs, climb, feet, look, why }   (why: set when it does not fit)
//   const { edge, at } = nearestEdge(floor, x, z)      the edge of a floor nearest a point, for a tap
//
// What the body meets is in `surfs` (stairs and slides: the same kinds of surfaces js/move/world.js stands on) and `climb` (ladders
// and the pole: a thin "trunk" js/move/traverse.js climbs, with face = the side he holds it from, lean = how it slopes, pole = he can
// slide down it). `gate` says where the rail of the floor opens. `look` holds what js/treehouse/ways-look.js needs to draw it.
// Units: metres, radians, three's frame (x east, y up, z south). It does not draw, and it does not score (js/design-core.js does).
import * as THREE from 'three';
import { EDGES } from '../scene-format.js';

// ---------------------------------------------------------------- the numbers
export const WAY = {
  ladderOut: 0.02, // m: the top of a wooden ladder stands this far outside the edge of the floor
  ladderLean: 0.55, // m: its foot stands this much further out (KonstruktJS's ladder needs at least 0.5)
  ropeOut: 0.14, // m: a rope ladder hangs this far outside the edge
  netOut: 0.32, // m: a cargo net this far (it hangs from a beam out from the edge); it goes down to a floor below, or the ground
  poleOut: 0.62, // m: the fire pole stands this far out
  poleOver: 2.1, // m: the pole goes this far above the floor, to its arm
  climbOver: 1.7, // m: a ladder's "trunk" goes this far above the floor: the feet then reach the boards
  ladderR: 0.034, // m: how thick a ladder is to the hands (a pole 0.045)
  poleR: 0.045,
  stairGrade: 0.72, // rise over run of a straight stair (about 36 degrees)
  stairWidth: 0.86, // m
  stairRailHeight: 0.92,
  spiralR: 1.0, // m: outer radius of the spiral stair's treads
  spiralIn: 0.3, // m: inner radius where one can stand (the post is 0.1)
  spiralPitch: 2.4, // m: how much it rises in one full turn (head room under the turn above)
  slideWidth: 0.62, // m: as KonstruktJS's slide
  slideRatio: 1.5, // its length over its height
  slideLen: [2.2, 7], // m: KonstruktJS's slide is 1.1 to 7 m long
  slideMaxRise: 6, // m: higher than this is no slide
  minRise: 0.6, // m: lower than this needs no way up
  gateHalf: 0.45, // m: half the opening in the rail where a way arrives
};
const SIDES = {
  'z-': { o: [0, -1], a: [1, 0] },
  'x+': { o: [1, 0], a: [0, 1] },
  'z+': { o: [0, 1], a: [-1, 0] },
  'x-': { o: [-1, 0], a: [0, -1] },
}; // the outward normal and the direction along each edge, in the floor's own frame (as js/move/blockers.js railRuns)
const FLOORS = new Set(['platform', 'deck', 'cabin']);
const UP = new THREE.Vector3(0, 1, 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- the host
export const isFloor = (c) => !!c && FLOORS.has(c.type);
export function hostOf(design, c) {
  const list = design?.components || [];
  if (c.on != null) {
    const h = list.find((x) => x.id === c.on);
    if (isFloor(h)) return h;
  }
  return list.find((x) => isFloor(x) && x.trees.includes(c.trees[0])) || null;
}
// the ways that stand at a floor
export const waysAt = (design, host, isWay) =>
  (design?.components || []).filter((c) => isWay(c) && hostOf(design, c)?.id === host.id);

// ---------------------------------------------------------------- edges of a floor
// floor: { center, yaw, w, l, y } as js/move/design-world.js floor() makes it
const turn = (f, x, z) => {
  const s = Math.sin(f.yaw),
    c = Math.cos(f.yaw);
  return [x * c + z * s, -x * s + z * c];
}; // a direction of the floor's frame in the world
export function edgeOf(f, side, at = 0) {
  const S = SIDES[side],
    half = S.o[0] ? f.w / 2 : f.l / 2, // how far the edge is from the middle
    len = S.o[0] ? f.l : f.w, // how long it is
    u = clamp(at, -0.5, 0.5) * len,
    lx = S.o[0] * half + S.a[0] * u,
    lz = S.o[1] * half + S.a[1] * u,
    [dx, dz] = turn(f, lx, lz),
    [nx, nz] = turn(f, ...S.o),
    [tx, tz] = turn(f, ...S.a);
  return {
    side,
    len,
    P: new THREE.Vector3(f.center.x + dx, f.y, f.center.z + dz),
    n: new THREE.Vector3(nx, 0, nz),
    t: new THREE.Vector3(tx, 0, tz),
  };
}
// the edge of floor f nearest to (x, z), and how far along it → { edge (front | right | back | left), at }
export function nearestEdge(f, x, z) {
  const s = Math.sin(f.yaw),
    c = Math.cos(f.yaw),
    X = x - f.center.x,
    Z = z - f.center.z,
    lx = X * c - Z * s,
    lz = X * s + Z * c; // into the floor's frame
  let best = null;
  for (const [name, side] of Object.entries(EDGES)) {
    const S = SIDES[side],
      half = S.o[0] ? f.w / 2 : f.l / 2,
      len = S.o[0] ? f.l : f.w,
      d = Math.abs(lx * S.o[0] + lz * S.o[1] - half),
      u = lx * S.a[0] + lz * S.a[1];
    if (!best || d < best.d) best = { d, edge: name, at: +clamp(u / len, -0.4, 0.4).toFixed(2) };
  }
  return { edge: best.edge, at: best.at };
}

// ---------------------------------------------------------------- surfaces the body stands on
// Post bases and handrail endpoints shared by the drawing and the two solid sides.
export function stairRail(way, sign) {
  const side = (p) => p.clone().addScaledVector(way.t, sign * (WAY.stairWidth / 2 + 0.04));
  const a = side(way.look.low),
    b = side(way.look.high);
  return { a, b, start: a.y + WAY.stairRailHeight, end: b.y + WAY.stairRailHeight - 0.05, radius: 0.03 };
}

// a straight slope from (low, y0) to (high, y1), w wide; prof: 'lin' (a stair) or 'slide' (KonstruktJS's slide, below)
function ramp(compId, low, high, y0, y1, w, prof, more = {}) {
  const center = low
      .clone()
      .lerp(high, 0.5)
      .setY((y0 + y1) / 2),
    yaw = Math.atan2(high.x - low.x, high.z - low.z), // the frame's +z runs uphill
    l = Math.hypot(high.x - low.x, high.z - low.z),
    inv = new THREE.Matrix4()
      .compose(center, new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(1, 1, 1))
      .invert();
  return { kind: 'ramp', compId, w, l, y0, y1, prof, inv, center, yaw, y: y1, ...more };
}
// KonstruktJS's slide: flat for the last tenth at the bottom, flat at the top, a smooth S between (its play.js slide pt())
export function slideShape(t) {
  const u = clamp((t - 0.1) / 0.83, 0, 1);
  return u * u * (3 - 2 * u);
}
// a spiral of treads round (cx, cz) from height y0 at angle a0, rising `pitch` a turn, one surface for each turn (a surface has one
// height at a point; the turn above is another one)
function helix(compId, cx, cz, a0, y0, sweep, pitch, r0, r1) {
  const out = [];
  for (let k = 0; k * Math.PI * 2 < sweep - 1e-6; k++) {
    const from = k * Math.PI * 2;
    out.push({
      kind: 'helix',
      compId,
      cx,
      cz,
      a0: a0 + from,
      sweep: Math.min(Math.PI * 2, sweep - from),
      y0: y0 + (from / (Math.PI * 2)) * pitch,
      pitch,
      r0,
      r1,
      y: y0 + (Math.min(sweep, from + Math.PI * 2) / (Math.PI * 2)) * pitch,
    });
  }
  return out;
}
// height of a ramp or a helix at (x, z), or null beside it (js/move/design-world.js heightOn asks)
const AT = new THREE.Vector3();
export function wayHeight(s, x, z) {
  if (s.kind === 'ramp') {
    const v = AT.set(x, s.y, z).applyMatrix4(s.inv);
    if (Math.abs(v.x) > s.w / 2 + 0.05) return null;
    const t = (v.z + s.l / 2) / s.l;
    if (t < -0.03 || t > 1.03) return null;
    const u = clamp(t, 0, 1);
    return s.y0 + (s.y1 - s.y0) * (s.prof === 'slide' ? slideShape(u) : u);
  }
  const dx = x - s.cx,
    dz = z - s.cz,
    d = Math.hypot(dx, dz);
  if (d < s.r0 || d > s.r1 + 0.05) return null;
  const a = (((Math.atan2(dz, dx) - s.a0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  if (a > s.sweep + 1e-6) return null;
  return s.y0 + (a / (Math.PI * 2)) * s.pitch;
}
// the share of a ramp from its low end (0) to its high end (1) at (x, z), and how far aside → [t, side]
export function rampAt(s, x, z) {
  const v = AT.set(x, s.y, z).applyMatrix4(s.inv);
  return [(v.z + s.l / 2) / s.l, v.x];
}

// ---------------------------------------------------------------- a way at a floor
// c: the way (its type and params), f: the host's floor, ground(x, z): the terrain's height. Everything it needs comes in.
export function wayOf(c, f, ground) {
  const p = c.params,
    e = edgeOf(f, EDGES[p.edge] || 'z+', p.at || 0),
    { P, n, t } = e,
    Y = f.y,
    G = (q) => ground(q.x, q.z),
    out = (k) => P.clone().addScaledVector(n, k),
    way = {
      kind: c.type,
      style: p.style,
      side: e.side,
      P,
      n,
      t,
      Y,
      rise: 0,
      surfs: [],
      climb: null,
      feet: [],
      look: {},
    };
  way.gate = { host: c.on, x: P.x + n.x * 0.35, z: P.z + n.z * 0.35, half: WAY.gateHalf };
  const no = (why) => Object.assign(way, { why });
  const thin = (q, base, top, rad, more) => ({
    way: c.id,
    rec: { id: 'way:' + c.id },
    A: { dbh: 2 * rad, trunkTop: 1e9, H: 1e9, limbs: [] }, // TH.trunkRadius of this is rad (a little more at its foot)
    x: q.x,
    z: q.z,
    base,
    top,
    ...more,
  });
  if (c.type === 'ladder' && p.style !== 'rope' && p.style !== 'net') {
    const T = out(WAY.ladderOut),
      B = out(WAY.ladderOut + WAY.ladderLean),
      g = G(B),
      rise = Y - g;
    way.rise = rise;
    if (rise < WAY.minRise) return no('the floor is too near the ground for a ladder here');
    way.climb = thin(B, g, rise + WAY.climbOver, WAY.ladderR, {
      lean: { x: (T.x - B.x) / rise, z: (T.z - B.z) / rise, h: rise },
      face: Math.atan2(n.z, n.x),
    });
    way.feet = [B];
    way.look = { from: B.clone().setY(g), to: T.clone().setY(Y) };
  } else if (c.type === 'ladder') {
    const T = out(p.style === 'net' ? WAY.netOut : WAY.ropeOut),
      g = G(T),
      rise = Y - g;
    way.rise = rise;
    way.onto = ground.onto?.(T.x, T.z) ?? null; // a cargo net that ends on a floor below (js/design-core.js floorsBelow)
    if (rise < WAY.minRise) return no('the floor is too near the ground for a ladder here');
    way.climb = thin(T, g, rise + WAY.climbOver, WAY.ladderR, { face: Math.atan2(n.z, n.x), net: p.style === 'net' });
    way.look = { from: T.clone().setY(g + (way.onto ? 0.05 : 0.25)), to: T.clone().setY(Y) };
  } else if (c.type === 'pole') {
    const Q = out(WAY.poleOut),
      g = G(Q),
      rise = Y - g;
    way.rise = rise;
    way.gate.half = 0.5;
    if (rise < WAY.minRise) return no('the floor is too near the ground for a pole here');
    way.climb = thin(Q, g, rise + WAY.poleOver, WAY.poleR, { pole: true });
    way.feet = [Q];
    way.look = {
      from: Q.clone().setY(g),
      to: Q.clone().setY(Y + WAY.poleOver),
      post: P.clone().addScaledVector(t, 0.55),
    };
  } else if (c.type === 'stair' && p.style === 'straight') {
    let run = 3,
      g = 0;
    for (let k = 0; k < 4; k++) {
      g = G(out(run));
      run = Math.max(0.5, (Y - g) / WAY.stairGrade);
    } // the foot is where the slope meets the ground
    const low = out(run);
    g = G(low);
    way.rise = Y - g;
    way.gate.half = WAY.stairWidth / 2 + 0.05;
    if (way.rise < WAY.minRise) return no('the floor is too near the ground for stairs here');
    way.surfs = [ramp(c.id, low, P.clone(), g, Y, WAY.stairWidth, 'lin', { stair: true, host: c.on })];
    way.feet = [low];
    way.look = { low: low.clone().setY(g), high: P.clone(), run };
  } else if (c.type === 'stair') {
    const R = WAY.spiralR,
      C = out(R + 0.08),
      top = Math.atan2(P.z - C.z, P.x - C.x); // the top tread points back at the floor
    let g = G(C);
    for (let k = 0; k < 3; k++) {
      const a = top - ((Y - g) / WAY.spiralPitch) * Math.PI * 2;
      g = ground(C.x + Math.cos(a) * R * 0.65, C.z + Math.sin(a) * R * 0.65);
    } // the lowest tread lies on the ground where it is
    way.rise = Y - g;
    way.gate.half = 0.5;
    if (way.rise < WAY.minRise) return no('the floor is too near the ground for stairs here');
    const sweep = (way.rise / WAY.spiralPitch) * Math.PI * 2,
      a0 = top - sweep;
    way.surfs = helix(c.id, C.x, C.z, a0, g, sweep, WAY.spiralPitch, WAY.spiralIn, R);
    way.feet = [C];
    way.look = { C: C.clone().setY(g), a0, sweep, pitch: WAY.spiralPitch, R, y0: g, Y };
  } else if (c.type === 'slide') {
    let L = 3,
      bottom = 0;
    const W = WAY.slideWidth;
    for (let k = 0; k < 4; k++) {
      const S = out(L);
      bottom = -Infinity;
      for (const dx of [-0.04, 0, 0.04])
        for (const dz of [-W / 2, 0, W / 2])
          bottom = Math.max(bottom, ground(S.x + n.x * dx + t.x * dz, S.z + n.z * dx + t.z * dz));
      L = clamp((Y - bottom) * WAY.slideRatio, ...WAY.slideLen);
    } // KonstruktJS stands the slide on the highest ground under its foot (its access() levels)
    const S = out(L),
      end = bottom + Math.min(0.2, (Y - bottom) * 0.24);
    way.rise = Y - bottom;
    way.gate.half = W / 2 + 0.08;
    if (way.rise < WAY.minRise) return no('the floor is too near the ground for a slide here');
    if (way.rise > WAY.slideMaxRise)
      return no(
        `the floor is ${way.rise.toFixed(1)} m up: a slide is for up to ${WAY.slideMaxRise} m. A lower floor, or a pole`,
      );
    way.surfs = [ramp(c.id, S, P.clone(), end, Y, W, 'slide', { ride: true, dx: n.x, dz: n.z })];
    way.feet = [S, out(L * 0.16)];
    way.look = { start: S.clone().setY(bottom), end: P.clone(), L, bottom, color: p.color };
  }
  return way;
}
