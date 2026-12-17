// What the pieces of a high ropes course look like in the default look (2026-12-17): the zip line's cable, trolley and brake
// block, the Tarzan swing's cable and swivel, a log beam and a wire walk instead of the planks of a rope bridge, a cargo net.
// Drawn with js/design/shapes.js like the rest of js/design/build.js, which calls these; the plain parts of js/design/draw.js
// stay for the tap. Where the body goes is never decided here: js/move/zip.js, js/move/design-world.js and js/treehouse/ways.js.
//   dressZip(k)  dressTarzan(k)  dressBeam(k, S)  dressWire(k, S)  cargoNet(T, R, way)    k: what js/design/build.js dress() gets
import * as THREE from 'three';
import { CORD, WOOD } from '../render/build-materials.js';
import { UP, V } from '../design/shapes.js';
import { ZIPLINE } from './zipline.js';
import { ZIP } from '../move/zip.js';

const HEMP = [1, 1, 1],
  STEEL = [0.9, 0.9, 0.9],
  RED = [1.35, 0.42, 0.3];
// a cable along a cableOf, n pieces
const along = (C, n, u0 = 0, u1 = 1) => Array.from({ length: n + 1 }, (_, i) => C.at(u0 + ((u1 - u0) * i) / n));

// ---------------------------------------------------------------- the zip line
export function dressZip(k) {
  const C = k.ev.zip,
    { T, R } = k;
  if (!C) return;
  R.tint = STEEL;
  R.rope(along(C, Math.max(12, Math.round(C.L / 1.5))), 0.0065, { pic: CORD.steel, sides: 5 });
  // round each trunk: a sling of steel on a strip of webbing
  for (const [P, tree] of [
    [C.P1, k.A],
    [C.P2, k.B],
  ]) {
    const c = tree.root.position,
      r = Math.hypot(P.x - c.x, P.z - c.z),
      pts = Array.from({ length: 19 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2;
        return V(c.x + Math.cos(a) * r, P.y, c.z + Math.sin(a) * r);
      });
    R.band(pts, 0.07, 0.006, UP, { pic: CORD.web, closed: true });
  }
  // the trolley waits at the start, its handle hanging; the spring brake block before the end
  const u0 = Math.min(0.3, 1.2 / C.L),
    p = C.at(u0),
    d = C.at(u0 + 0.01)
      .sub(p)
      .normalize();
  R.ring(p.clone().add(V(0, -0.06, 0)), V(-d.z, 0, d.x), 0.055, 0.012, { pic: CORD.steel });
  R.rope([p.clone().add(V(0, -0.1, 0)), p.clone().add(V(0, -0.55, 0))], 0.009, { pic: CORD.web });
  R.bar(p.clone().add(V(-d.z * 0.2, -0.58, d.x * 0.2)), p.clone().add(V(d.z * 0.2, -0.58, -d.x * 0.2)), 0.016);
  const ub = 1 - (ZIP.block + ZIP.stop) / C.L,
    b0 = C.at(Math.max(0.5, ub)),
    b1 = C.at(Math.max(0.5, ub) + 0.6 / C.L);
  T.vary(RED, 0.05);
  T.beam(b0, b1, 0.16, 0.16, { up: UP, pic: WOOD.beam });
}

// ---------------------------------------------------------------- the Tarzan swing's cable (its rope and rider are js/design/draw.js drawSwing)
export function dressTarzan(k) {
  const geo = k.ev.swing?.geo || k.o.geo,
    C = geo?.cable,
    { R } = k;
  if (!C) return;
  R.tint = STEEL;
  R.rope(along(C, 20), 0.0075, { pic: CORD.steel, sides: 5 });
  R.ring(geo.anchor.clone().add(V(0, -0.05, 0)), V(geo.s.z, 0, -geo.s.x), 0.06, 0.014, { pic: CORD.steel });
}

// ---------------------------------------------------------------- a log beam to balance on, with a hand line over it
// S: js/design/build-clear.js spanOf of the bridge
export function dressBeam(k, S) {
  const { T, R } = k;
  T.vary([0.95, 0.85, 0.75], 0.12);
  T.old = 0.6;
  T.pole(S.at(0.01, 0, -0.17), S.at(0.99, 0, -0.17), 0.17, { pic: WOOD.pole, crook: 0.01, n: 10 });
  R.tint = STEEL;
  for (const s of [-0.45, 0.45])
    R.rope(
      Array.from({ length: 21 }, (_, i) => S.at(i / 20, s, 1.25)),
      0.006,
      { pic: CORD.steel },
    );
}
// a steel wire to walk on and one to hold, higher
export function dressWire(k, S) {
  const { R } = k;
  R.tint = STEEL;
  R.rope(
    Array.from({ length: 31 }, (_, i) => S.at(i / 30, 0, -0.01)),
    0.009,
    { pic: CORD.steel },
  );
  R.rope(
    Array.from({ length: 31 }, (_, i) => S.at(i / 30, 0, 1.55)),
    0.008,
    { pic: CORD.steel },
  );
  R.tint = HEMP;
  for (let i = 1; i < 8; i++) {
    const u = i / 8,
      top = S.at(u, 0, 1.55);
    R.rope([top, top.clone().add(V(0, -0.55, 0))], 0.008); // short ropes to hold, as on a real course
  }
}

// ---------------------------------------------------------------- a cargo net hanging from a floor's edge
export function cargoNet(T, R, way, wide = 1.7) {
  const { from, to } = way.look,
    t = way.t,
    n = Math.max(3, Math.round((to.y - from.y) / 0.32)),
    m = 6,
    at = (i, j) => {
      const u = i / n,
        bow = Math.sin(Math.PI * u) * 0.12; // it hangs out a little in its middle
      return from
        .clone()
        .lerp(to, u)
        .addScaledVector(t, (j / m - 0.5) * wide)
        .addScaledVector(way.n, bow);
    };
  R.tint = HEMP;
  for (let j = 0; j <= m; j++)
    R.rope(
      Array.from({ length: n + 1 }, (_, i) => at(i, j)),
      0.012,
    );
  for (let i = 0; i <= n; i++)
    R.rope(
      Array.from({ length: m + 1 }, (_, j) => at(i, j)),
      0.011,
    );
  T.vary([0.95, 0.88, 0.8], 0.08);
  T.pole(to.clone().addScaledVector(t, -wide / 2 - 0.1), to.clone().addScaledVector(t, wide / 2 + 0.1), 0.045, {
    n: 3,
  });
}
export { THREE };
