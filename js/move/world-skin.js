// What a World does with the rock it has (world.skins, js/move/skin.js): stand on it, not walk into it, look past it.
// js/move/world.js asks these where it asks its obstacles; a world without skins never gets here.
import { newHit } from './skin.js';
import { MOVE, clamp } from './common.js';

const H = newHit(),
  P = newHit();
export const STEEP = 0.42; // `up` of the steepest rock a foot stands on by itself (65 degrees); what is steeper pushes him off

// The surface a body stands on when it stands on rock: one per world, it knows where it was asked last
export const skinSurf = () => ({ kind: 'skin', c: { kind: 'rock' }, y: 0, up: 1, skin: null });

// the highest rock under (x, z) that is not above maxY and higher than best.y → into best
export function skinSupport(W, x, z, maxY, best) {
  for (const s of W.skins)
    if (maxY > best.y && s.floor(x, z, maxY, best.y, H) && H.y > best.y) {
      best.y = H.y;
      const f = (W.skinSurf ||= skinSurf());
      f.y = H.y;
      f.up = H.up;
      f.skin = s;
      f.c.kind = H.kind === 'grass' ? 'ground' : 'rock';
      best.surf = f;
    }
}
// its height near where it was last stood on, for the slope ahead
export function skinY(s, x, z) {
  return s.skin?.floor(x, z, s.y + 0.8, s.y - 1.2, H) ? H.y : null;
}

// A body of height h at p out of the rock: three balls up its length, each pushed level out of what is steep; a roof stops the head.
// What is flat enough to stand on is the feet's business. → true when it touched something
export function skinPush(W, p, v, h) {
  const r = MOVE.bodyR;
  let hit = false;
  for (const s of W.skins) {
    if (!s.near(p.x, p.y + h / 2, p.z, h / 2 + 1)) continue;
    for (let k = 0; k < 3; k++) {
      const y = p.y + (k === 0 ? Math.min(0.5, h * 0.5) : k === 1 ? h * 0.55 : h - r);
      if (h < 0.9 && k === 1) continue;
      if (!s.project(p.x, y, p.z, P, 0.75) || P.d >= r || (k === 0 && v?.y === 0 && P.d > 0 && P.y - p.y < 0.42))
        continue; // on foot what is lower than a step is stepped over
      let ox = p.x - P.x,
        oy = y - P.y,
        oz = p.z - P.z,
        l = Math.hypot(ox, oy, oz);
      if (P.d < 0 || l < 1e-5) {
        ox = P.nx;
        oy = P.ny;
        oz = P.nz;
        l = 1;
      }
      ox /= l;
      oy /= l;
      oz /= l;
      const flat = Math.hypot(ox, oz),
        deep = r - P.d;
      if (oy > 0.8 && P.up > STEEP) continue; // the ground he stands on
      if (oy < -0.75 && k === 2) {
        hit = true;
        if (v && v.y > 0) v.y = 0;
        p.y -= Math.min(deep, 0.06);
        continue;
      } // a roof
      if (flat < 0.05) continue;
      const nx = ox / flat,
        nz = oz / flat,
        push = clamp(deep * Math.max(0.6, flat), 0, 0.12);
      p.x += nx * push;
      p.z += nz * push;
      hit = true;
      if (v) {
        const vn = v.x * nx + v.z * nz;
        if (vn < 0) {
          v.x -= vn * nx;
          v.z -= vn * nz;
        }
      }
    }
  }
  return hit;
}

// ... and level, at two heights of a body, for somebody who flies (js/move/web.js)
export function skinWay(W, x, y, z, ux, uz, far) {
  let free = far;
  for (const s of W.skins)
    for (const h of [0, 1.1])
      if (s.ray(x, y + h, z, x + ux * free, y + h, z + uz * free, H)) free = Math.min(free, H.d);
  return free;
}
// How far along the way from a to b (metres) a ball of radius r gets before it touches rock
export function skinClear(W, a, b, r = 0) {
  const len = a.distanceTo(b);
  let free = len;
  if (len < 1e-6) return 0;
  for (const s of W.skins) {
    if (s.ray(a.x, a.y, a.z, b.x, b.y, b.z, H)) free = Math.min(free, H.d);
    if (r <= 0) continue;
    for (let t = Math.min(0.3, len); t < free;) {
      const k = t / len,
        q = s.project(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k, H, r + 0.5);
      if (q && H.d < r) {
        free = Math.max(0, t);
        break;
      }
      t += q ? Math.max(0.1, H.d - r) : 0.5;
    }
  }
  return free;
}
