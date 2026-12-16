// The little riders that replay each placed rope swing in Design mode: swing, let go, land, over and over.
import { ctx } from '../ctx.js';
import * as THREE from 'three';
import { onFrame, ORDER } from '../loop.js';
import { mat } from '../render/materials.js';

let riders = []; // { compId, frames, W, rope, body, head, anchor }: frames from js/swing.js, W = swing plane → world; solid + low: a rope mesh and where it hangs

export const addSwingRider = (r) => riders.push(r);
export const dropSwingRider = (compId) => {
  riders = riders.filter((r) => r.compId !== compId);
};
export const clearSwingRiders = () => {
  riders = [];
};

// Today's way: the rope hangs still, and swings with its rider while the swing is selected or under the pointer.
const UP = new THREE.Vector3(0, 1, 0),
  dir = new THREE.Vector3(),
  ROPE = new THREE.CylinderGeometry(0.018, 0.018, 1, 7).translate(0, 0.5, 0);
export const solidRope = () => new THREE.Mesh(ROPE.clone(), mat('ropeSolid'));
function stretch(mesh, a, b) {
  dir.copy(b).sub(a);
  const l = dir.length();
  mesh.position.copy(a);
  mesh.scale.set(1, l / (mesh.userData.len || 1), 1); // userData.len: a rope made as long as it is
  mesh.quaternion.setFromUnitVectors(UP, dir.divideScalar(l || 1));
}
function playQuiet(s, t) {
  const design = ctx.mode !== 'move',
    on = design && s.frames.length && (ctx.sel.comp === s.compId || ctx.hoverInfo.compId === s.compId);
  s.body.visible = s.head.visible = !!on;
  s.solid.visible = design; // Move mode: the body brings its own ropes
  if (!design) return;
  if (!on) {
    s.since = null;
    stretch(s.solid, s.anchor, s.low);
    return;
  }
  s.since ??= t;
  const n = s.frames.length,
    f = s.frames[Math.min(Math.floor((t - s.since) * 80) % (n + 80), n - 1)],
    pts = f.b.map(([x, y]) => s.W(x, y));
  s.body.geometry.setFromPoints(pts);
  stretch(s.solid, s.anchor, f.att ? pts[0] : s.low);
  s.head.position.copy(pts[1]).addScaledVector(dir.copy(pts[1]).sub(pts[2]).normalize(), 0.22);
}

export function initSwingRiders() {
  onFrame(
    'swing riders',
    (dt, t) => {
      for (const s of riders) {
        if (s.solid) {
          playQuiet(s, t);
          continue;
        }
        const show = ctx.mode !== 'move';
        s.body.visible = s.head.visible = show;
        if (!show) {
          s.rope.visible = false;
          continue;
        } // Move mode: the rope hangs for the body instead
        const n = s.frames.length;
        if (!n) continue;
        const k = Math.floor(t * 80) % (n + 80),
          f = s.frames[Math.min(k, n - 1)];
        const pts = f.b.map(([x, y]) => s.W(x, y));
        s.body.geometry.setFromPoints(pts);
        s.rope.visible = f.att;
        if (f.att) s.rope.geometry.setFromPoints([s.anchor, pts[0]]);
        const up = pts[1].clone().sub(pts[2]).normalize();
        s.head.position.copy(pts[1]).addScaledVector(up, 0.22);
      }
    },
    ORDER.replay,
  );
}
