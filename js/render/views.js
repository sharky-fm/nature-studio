// Where the camera goes: home, a tree, a component, and the named views (?view=, ?render=).
import { ctx } from '../ctx.js';
import * as THREE from 'three';
import { itemBox } from '../design/components.js';
import { rad, clamp } from '../util.js';

export function focusTree(rec, rec2, instant = false) {
  const c = rec2 ? rec.pos.clone().lerp(rec2.pos, 0.5) : rec.pos.clone();
  const span = rec2 ? rec.pos.distanceTo(rec2.pos) : 0;
  const portrait = ctx.camera.aspect < 1,
    k = (portrait ? 1.55 : 1) * (1 + span / 14);
  const tgt = c.clone().add(new THREE.Vector3(0, portrait ? 2 : 5, 0));
  const dir = ctx.camera.position.clone().sub(ctx.controls.target).setY(0);
  if (dir.lengthSq() < 1) dir.set(1, 0, 1);
  dir.normalize();
  const pos = tgt
    .clone()
    .add(dir.multiplyScalar(22 * k))
    .add(new THREE.Vector3(0, 11 * k, 0));
  ctx.controls.flyTo({ target: tgt, position: pos, duration: 0.55, instant });
}
export function homeView(instant = false) {
  const { w, h } = ctx.site.extent,
    k = ctx.camera.aspect < 1 ? 1 / Math.max(ctx.camera.aspect, 0.55) : 1;
  let cy = 0,
    n = 0;
  for (const r of ctx.site.trees.values()) {
    cy += r.pos.y;
    n++;
  }
  cy /= Math.max(1, n);
  const tgt = new THREE.Vector3(0, cy, ctx.camera.aspect < 1 ? h * 0.12 : 0);
  const pos = new THREE.Vector3(-w * 0.28 * k, cy + Math.max(w, h) * 0.48 * k, h * 0.62 * k);
  ctx.controls.flyTo({ target: tgt, position: pos, duration: 0.6, instant });
}
export function focusComp(id, instant = false) {
  const g = ctx.compGroup.children.find((x) => x.userData.compId === id);
  if (!g) return;
  const b = itemBox(g);
  if (b.isEmpty()) return;
  const ctr = b.getCenter(new THREE.Vector3()),
    size = b.getSize(new THREE.Vector3()).length();
  const dir = ctx.camera.position.clone().sub(ctx.controls.target).setY(0);
  if (dir.lengthSq() < 1) dir.set(1, 0, 1);
  dir.normalize();
  const k = (ctx.camera.aspect < 1 ? 1.7 : 1) * Math.max(7, size * 1.3);
  const pos = ctr
    .clone()
    .add(dir.multiplyScalar(k))
    .add(new THREE.Vector3(0, k * 0.45, 0));
  ctx.controls.flyTo({ target: ctr, position: pos, duration: 0.5, instant });
}

export function designBox() {
  const b = new THREE.Box3();
  for (const g of ctx.compGroup?.children || []) b.union(itemBox(g));
  if (b.isEmpty()) {
    const ids = ctx.sel.trees.length ? ctx.sel.trees : [];
    for (const id of ids) {
      const r = ctx.site.trees.get(id);
      if (r) b.expandByPoint(r.pos.clone()).expandByPoint(r.pos.clone().add(new THREE.Vector3(0, 6, 0)));
    }
  }
  if (b.isEmpty()) {
    const c = new THREE.Vector3(0, ctx.site.groundAtWorld(0, 0), 0);
    b.setFromCenterAndSize(c, new THREE.Vector3(30, 10, 30));
  }
  return b;
}
function openBearing(ctr, dist, skip) {
  // the compass bearing to look from with the fewest trunks in the way (ties → south-west, where the sun lights)
  const B = ctx.site.bounds;
  let best = null;
  // look ACROSS two-tree items, not along them (round 1 of the first loop, 2026-11-17: looking along 118→184 hid the net behind the trunk)
  let ax = 0,
    az = 0;
  for (const c of ctx.design.components)
    if (c.trees.length === 2) {
      const [a, b] = c.trees.map((id) => ctx.site.trees.get(id));
      if (a && b) {
        let dx = b.pos.x - a.pos.x,
          dz = b.pos.z - a.pos.z;
        const L = Math.hypot(dx, dz) || 1;
        dx /= L;
        dz /= L;
        if (dx * ax + dz * az < 0) {
          dx = -dx;
          dz = -dz;
        }
        ax += dx;
        az += dz;
      }
    }
  const AL = Math.hypot(ax, az);
  if (AL > 0) {
    ax /= AL;
    az /= AL;
  }
  for (let b = 0; b < 360; b += 15) {
    const px = ctr.x + Math.sin(rad(b)) * dist,
      pz = ctr.z - Math.cos(rad(b)) * dist;
    let cost = px < B.x0 + 3 || px > B.x1 - 3 || pz < B.z0 + 3 || pz > B.z1 - 3 ? 50 : 0;
    for (const r of ctx.site.trees.values()) {
      if (skip.has(r.id)) continue;
      const ax = r.pos.x - px,
        az = r.pos.z - pz,
        dx = ctr.x - px,
        dz = ctr.z - pz,
        L2 = dx * dx + dz * dz,
        t = clamp((ax * dx + az * dz) / L2, 0, 1);
      const d = Math.hypot(ax - t * dx, az - t * dz);
      if (d < 1.6 && t > 0.05 && t < 0.92) cost += r.kind === 'trunk' ? 0.6 : 1;
    }
    const ang = Math.abs(((b - 225 + 540) % 360) - 180) / 180;
    cost += ang * 0.5 + (AL > 0 ? 3 * Math.abs(Math.sin(rad(b)) * ax - Math.cos(rad(b)) * az) : 0);
    if (!best || cost < best.cost) best = { b, cost };
  }
  return best.b;
}
// spec: overview | close | eye | aerial | side | <name>:<bearing> | orbit:<bearing>,<elevDeg>,<distM> | pos:<x>,<y>,<h>,<tx>,<ty>,<th> (site metres, h above ground)
export function frameView(spec) {
  const box = designBox(),
    ctr = box.getCenter(new THREE.Vector3()),
    size = Math.max(6, box.getSize(new THREE.Vector3()).length());
  ctr.y = Math.min(ctr.y, box.min.y + 3); // aim at where people are, not at a hanger line's top (seen in round 2 of the first loop)
  const skip = new Set(ctx.design.components.flatMap((c) => c.trees));
  const [name, arg = ''] = String(spec).split(':'),
    nums = arg
      .split(',')
      .filter((x) => x !== '')
      .map(Number);
  const gy = (x, z) => ctx.site.groundAtWorld(x, z);
  let pos,
    target = ctr.clone(),
    info = { spec };
  const orbit = (b, e, d) => {
    info.bearing = b;
    info.elev = e;
    info.dist = +d.toFixed(1);
    return new THREE.Vector3(
      ctr.x + Math.sin(rad(b)) * Math.cos(rad(e)) * d,
      ctr.y + Math.sin(rad(e)) * d,
      ctr.z - Math.cos(rad(b)) * Math.cos(rad(e)) * d,
    );
  };
  if (name === 'pos' && nums.length >= 6) {
    const [x, y, h, tx, ty, th] = nums;
    pos = new THREE.Vector3(x, gy(x, -y) + h, -y);
    target = new THREE.Vector3(tx, gy(tx, -ty) + th, -ty);
  } else if (name === 'orbit' && nums.length >= 1) pos = orbit(nums[0], nums[1] ?? 30, nums[2] ?? size * 1.2 + 10);
  else {
    const d =
      name === 'eye'
        ? Math.max(12, size * 1.1)
        : name === 'close'
          ? size * 0.75 + 6
          : name === 'aerial'
            ? size * 1.3 + 18
            : size * 1.25 + 12;
    let b = nums.length ? nums[0] : openBearing(ctr, d, skip);
    if (name === 'side' && !nums.length) b = (b + 90) % 360;
    if (name === 'eye') {
      const px = ctr.x + Math.sin(rad(b)) * d,
        pz = ctr.z - Math.cos(rad(b)) * d;
      pos = new THREE.Vector3(px, gy(px, pz) + 1.7, pz);
      target = ctr.clone();
      info.bearing = b;
      info.dist = +d.toFixed(1);
      info.eyeLevel = true;
    } else pos = orbit(b, name === 'aerial' ? 78 : name === 'close' ? 20 : name === 'side' ? 18 : 34, d);
  }
  pos.y = Math.max(pos.y, gy(pos.x, pos.z) + 1.2);
  ctx.camera.position.copy(pos);
  ctx.controls.target.copy(target);
  ctx.camera.updateProjectionMatrix();
  ctx.controls.update();
  const S = (v) => [+v.x.toFixed(1), +(-v.z).toFixed(1), +v.y.toFixed(1)]; // back to site metres (x east, y north, z elevation)
  return { ...info, camera: S(pos), target: S(target), cameraAboveGround: +(pos.y - gy(pos.x, pos.z)).toFixed(1) };
}
