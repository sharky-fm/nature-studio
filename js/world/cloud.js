// The LiDAR point cloud, coloured by height above the ground.
import { b64i16, b64u8, clamp } from '../util.js';
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { newMat } from '../render/materials.js';
import { CLASSIC } from '../ui/flags.js';
import { onFrame, ORDER } from '../loop.js';

const hagColor = (h, out, i) => {
  const t = Math.min(h / 30, 1);
  out[i] = 0.35 + 0.35 * t;
  out[i + 1] = 0.42 + 0.45 * Math.min(h / 12, 1) - 0.1 * t;
  out[i + 2] = 0.22 + 0.4 * t * t;
};
export function buildCloud(park) {
  ctx.cloudPts = null;
  if (CLASSIC.value || ctx.view.cloud) makeCloud(park); // else not before somebody asks for it
}
// The Cloud button. Today it is a layer of Design mode (js/ui/overlay.js) that starts switched off.
export function showCloud(on) {
  if (on && !ctx.cloudPts && ctx.site?.park) makeCloud(ctx.site.park);
  if (ctx.cloudPts) ctx.cloudPts.visible = on;
}
function makeCloud(park) {
  const q = park.q,
    P = b64i16(park.cloud.xyz),
    H = b64u8(park.cloud.hag),
    n = park.cloud.n;
  const cp = new Float32Array(n * 3),
    cc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    cp[i * 3] = P[i * 3] * q;
    cp[i * 3 + 1] = P[i * 3 + 2] * q;
    cp[i * 3 + 2] = -P[i * 3 + 1] * q;
    hagColor(H[i] / 4, cc, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(cp, 3));
  g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  ctx.cloudPts = new THREE.Points(g, newMat('cloud'));
  ctx.cloudPts.visible = ctx.view.cloud;
  ctx.siteGroup.add(ctx.cloudPts);
}

// The cloud thins out as you zoom in, so it never hides the design.
export function initCloud() {
  onFrame(
    'cloud detail',
    () => {
      if (!ctx.cloudPts) return;
      const d = ctx.camera.position.distanceTo(ctx.controls.target),
        m = ctx.cloudPts.material;
      m.size = clamp(d / 160, 0.14, 1.25);
      m.opacity = clamp(d / 220, 0.22, 0.62);
    },
    ORDER.last,
  );
}
// The finer cloud of the ?render= pictures.
export function setPictureCloud() {
  if (!ctx.cloudPts) return;
  const d = ctx.camera.position.distanceTo(ctx.controls.target),
    m = ctx.cloudPts.material;
  m.size = clamp(d / 160, 0.12, 1.2) * 0.5;
  m.opacity = clamp(d / 220, 0.22, 0.6) * 0.8;
}
