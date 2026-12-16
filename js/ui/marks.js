// Marks on the ground: a thin ring that lies on the terrain; and what shows that a thing is selected: the lit
// edge of a floor, a net, a hammock or a log, the lit rope of a swing, a ring round a boulder. tests/ui-check.mjs measures that they lie on the thing.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { mat } from '../render/materials.js';
import { rodGeometry } from '../design/batch.js';
import { beforeDraw } from './overlay.js';

// A ring of radius r (m) and width w round a point, following the ground.
export function groundRing(at, r, color, { w = 0.09, lift = 0.1, opacity = 0.95 } = {}) {
  const n = Math.max(28, Math.round(r * 24)),
    pos = [],
    idx = [],
    gy = (x, z) => ctx.site.groundAtWorld(x, z);
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2,
      c = Math.cos(a),
      s = Math.sin(a);
    for (const q of [r - w / 2, r + w / 2]) {
      const x = at.x + c * q,
        z = at.z + s * q;
      pos.push(c * q, gy(x, z) + lift - at.y, s * q);
    }
    if (k < n) {
      const i = k * 2;
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat('spot', { color, opacity }));
  m.position.copy(at);
  m.renderOrder = 5;
  return m;
}

// The corners round a selected thing, in the thing's own directions: a turned platform gets a turned frame, close to its
// boards. `objects`: the meshes and lines that are the thing itself. The frame is the smallest rectangle, seen from above,
// that holds all their points, as high as they are. Returns null when there is nothing to frame.
const v = new THREE.Vector3();
function outline(objects) {
  const P = [];
  let lo = Infinity,
    hi = -Infinity;
  for (const o of objects) {
    o.updateWorldMatrix(true, false);
    const A = o.geometry.attributes.position,
      n = A.count,
      step = Math.max(1, Math.floor(n / 6000));
    for (let i = 0; i < n; i += step) {
      v.fromBufferAttribute(A, i).applyMatrix4(o.matrixWorld);
      P.push([v.x, v.z]);
      lo = Math.min(lo, v.y);
      hi = Math.max(hi, v.y);
    }
  }
  if (!P.length) return null;
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); // the convex hull (Andrew's monotone chain)
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length > 1 && cross(h.at(-2), h.at(-1), p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  const hull = [...half(P), ...half([...P].reverse())];
  if (!hull.length) hull.push(P[0]);
  let best = null; // the smallest rectangle has one side along a side of the hull
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i],
      b = hull[(i + 1) % hull.length],
      L = Math.hypot(b[0] - a[0], b[1] - a[1]),
      c = L > 1e-3 ? (b[0] - a[0]) / L : 1,
      s = L > 1e-3 ? (b[1] - a[1]) / L : 0;
    let u0 = Infinity,
      u1 = -Infinity,
      w0 = Infinity,
      w1 = -Infinity;
    for (const [x, z] of hull) {
      const u = x * c + z * s,
        w = -x * s + z * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      w0 = Math.min(w0, w);
      w1 = Math.max(w1, w);
    }
    const area = (u1 - u0 + 0.01) * (w1 - w0 + 0.01);
    if (!best || area < best.area - 1e-6) best = { area, c, s, u0, u1, w0, w1 };
  }
  return { ...best, lo, hi };
}
// eight corners in the frame u (along c, s), w (across) and y; each with three short legs along the edges it belongs to
function brackets({ c, s, u0, u1, w0, w1, y0, y1 }, color, o = { x: 0, z: 0 }) {
  const pts = [],
    at = (u, y, w) => new THREE.Vector3(o.x + u * c - w * s, y, o.z + u * s + w * c),
    leg = (len) => Math.min(0.45, len * 0.3),
    lu = leg(u1 - u0),
    lw = leg(w1 - w0),
    ly = leg(y1 - y0);
  for (const u of [u0, u1])
    for (const y of [y0, y1])
      for (const w of [w0, w1]) {
        const p = at(u, y, w);
        pts.push(
          p,
          at(u + (u === u0 ? lu : -lu), y, w),
          p,
          at(u, y + (y === y0 ? ly : -ly), w),
          p,
          at(u, y, w + (w === w0 ? lw : -lw)),
        );
      }
  const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), mat('beam', { color }));
  l.renderOrder = 6;
  return l;
}
// what has no better mark: an item that does not fit
export function bodyCorners(objects, color, { room = 0.06 } = {}) {
  const b = outline(objects);
  if (!b) return null;
  return brackets(
    {
      c: b.c,
      s: b.s,
      u0: b.u0 - room,
      u1: b.u1 + room,
      w0: b.w0 - room,
      w1: b.w1 + room,
      y0: b.lo - room,
      y1: b.hi + room,
    },
    color,
  );
}
// a bright cord along points: a thin round one near by, and a line of one pixel that is still there from far away
function cord(pts, color, r = 0.018) {
  const g = new THREE.Group(),
    solid = new THREE.Mesh(rodGeometry(pts, r, 5), mat('spot', { color, opacity: 0.95 })),
    thin = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat('beam', { color }));
  solid.renderOrder = thin.renderOrder = 6;
  g.add(solid, thin);
  return g;
}
// a closed cord through points
export const loop = (pts, color) => cord([...pts, pts[0].clone()], color);
// A floor (an object with userData.walk: { w, l }): its own edge is lit, at the height of the boards.
export function floorEdge(floor, color) {
  const { w, l, top } = floor.userData.walk,
    x = w / 2 + 0.015,
    z = l / 2 + 0.015;
  floor.updateWorldMatrix(true, false);
  return loop(
    [
      [-x, -z],
      [x, -z],
      [x, z],
      [-x, z],
    ].map(([a, b]) => new THREE.Vector3(a, top, b).applyMatrix4(floor.matrixWorld)),
    color,
  );
}
// A log or a branch from A to B, r thick: a line along both its sides.
export function logEdge(A, B, r, color) {
  const d = B.clone().sub(A).normalize(),
    s = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(r + 0.02),
    e = d.multiplyScalar(0.03);
  return loop(
    [A.clone().sub(e).sub(s), B.clone().add(e).sub(s), B.clone().add(e).add(s), A.clone().sub(e).add(s)],
    color,
  );
}
// What hangs and sags has no box: its own edge is lit, from one end along one side and back along the other. span = { P1, P2 }
// the two ends; without it the long way of the thing.
export function rim(objects, color, span = null) {
  const b = outline(objects);
  if (!b) return null;
  let a = b.u1 - b.u0 >= b.w1 - b.w0 ? [b.c, b.s] : [-b.s, b.c];
  if (span) {
    const x = span.P2.x - span.P1.x,
      z = span.P2.z - span.P1.z,
      L = Math.hypot(x, z) || 1;
    a = [x / L, z / L];
  }
  let u0 = Infinity,
    u1 = -Infinity;
  const P = [];
  for (const o of objects) {
    const A = o.geometry.attributes.position;
    for (let i = 0; i < A.count; i++) {
      v.fromBufferAttribute(A, i).applyMatrix4(o.matrixWorld);
      const u = v.x * a[0] + v.z * a[1];
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      P.push([u, -v.x * a[1] + v.z * a[0], v.clone()]);
    }
  }
  const n = 22,
    left = new Array(n + 1),
    right = new Array(n + 1);
  for (const p of P) {
    const k = Math.round(((p[0] - u0) / (u1 - u0 || 1)) * n);
    if (!left[k] || p[1] < left[k][1]) left[k] = p;
    if (!right[k] || p[1] > right[k][1]) right[k] = p;
  }
  const pts = [...left.filter(Boolean), ...right.filter(Boolean).reverse()].map((p) => p[2]);
  pts.push(pts[0].clone());
  return cord(pts, color);
}

// A swing is a rope: the rope itself is lit, with a ring where it is tied and one at the end that is held. All three go with
// the rope while it swings. solid = the rope's mesh, from its own (0, 0, 0) to (0, userData.len || 1, 0).
const moving = new Set(),
  end = new THREE.Vector3();
export function ropeMark(solid, color) {
  const g = new THREE.Group(),
    geo = solid.geometry.clone(),
    A = geo.attributes.position,
    N = geo.attributes.normal,
    m = mat('spot', { color, opacity: 0.95 });
  for (let i = 0; i < A.count; i++)
    A.setXYZ(i, A.getX(i) + N.getX(i) * 0.012, A.getY(i), A.getZ(i) + N.getZ(i) * 0.012);
  const skin = new THREE.Mesh(geo, m),
    ring = (r) => new THREE.Mesh(new THREE.TorusGeometry(r, 0.018, 7, 30).rotateX(Math.PI / 2), m),
    tie = ring(0.17),
    seat = ring(0.2);
  for (const o of [skin, tie, seat]) {
    o.renderOrder = 6;
    g.add(o);
  }
  const follow = () => {
    skin.position.copy(solid.position);
    skin.quaternion.copy(solid.quaternion);
    skin.scale.copy(solid.scale);
    tie.position.copy(solid.position);
    seat.quaternion.copy(solid.quaternion);
    solid.updateMatrix();
    seat.position.copy(end.set(0, solid.userData.len || 1, 0).applyMatrix4(solid.matrix));
  };
  follow();
  moving.add({ g, follow });
  return g;
}
beforeDraw(() => {
  for (const x of moving)
    if (x.g.parent) {
      x.follow();
      x.g.updateMatrixWorld(true);
    } else moving.delete(x);
});
