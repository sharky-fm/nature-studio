// The placed components in the 3D view: score each one, draw it, label it, and keep the pick list right.
import * as DC from '../design-core.js';
import { ctx } from '../ctx.js';
import * as THREE from 'three';
import { drawComp } from './draw.js';
import { clearSwingRiders, dropSwingRider } from './swing-rider.js';
import { disposeTree } from '../render/dispose.js';
import { labelSprite } from '../ui/labels.js';
import { scoreHex } from '../util.js';
import { rebuildObstacles, rebuildCourse } from './parkour-edit.js';
import { rebuildPlants } from './plants-edit.js';
import { drawSelection } from './selection.js';
import { CLASSIC, NEW } from '../ui/flags.js';
import { TYPES } from '../scene-format.js';
import { hostOf } from '../treehouse/ways.js';

const isFloor = (c) => /^(platform|deck|cabin)$/.test(c.type),
  isSpan = (c) => /^(bridge|net)$/.test(c.type),
  isWay = (c) => !!TYPES[c.type]?.way,
  waysOn = (c) => ctx.design.components.filter((x) => isWay(x) && hostOf(ctx.design, x)?.id === c.id); // the ladders, stairs ... at a floor
export const evalComp = (c) => DC.evalComp(ctx.site, ctx.design, c); // js/design-core.js: the same referee the CLI uses

export function itemBox(g) {
  // meshes and lines only (not the score label), world space
  g.updateMatrixWorld(true);
  const b = new THREE.Box3();
  g.traverse((o) => {
    if ((o.isMesh || o.isLine) && !o.userData.anim) b.expandByObject(o);
  });
  return b;
}
const BODY = new Set(['wood', 'wall', 'roof', 'fabric', 'ledge', 'netSolid']); // what a person would point at: not the ropes it hangs from
function bodyBox(g) {
  const b = new THREE.Box3();
  g.updateMatrixWorld(true);
  g.traverse((o) => {
    if (o.isMesh && BODY.has(o.material.userData.role)) b.expandByObject(o);
  });
  return b.isEmpty() ? itemBox(g) : b;
}
function compCenter(g) {
  const b = CLASSIC.value ? itemBox(g) : bodyBox(g);
  return b.isEmpty() ? null : b.getCenter(new THREE.Vector3()).setY(b.max.y);
}

// Evaluates and draws one component again, in place of what was there.
export function rebuildComp(c, alone = false) {
  // alone: leave the decks beside it, whose rails open toward it, as they are
  const old = ctx.compGroup.children.find((x) => x.userData.compId === c.id);
  if (old) {
    ctx.compGroup.remove(old);
    disposeTree(old, { materials: false });
    const k = ctx.pickables.indexOf(old);
    if (k >= 0) ctx.pickables.splice(k, 1);
  }
  dropSwingRider(c.id);
  const ways = isFloor(c) && !alone ? waysOn(c) : [];
  for (const w of ways) ctx.evals.delete(w.id); // they stand where this floor is now: its rail asks them again
  const ev = evalComp(c);
  ctx.evals.set(c.id, ev);
  const g = drawComp(c, ev);
  g.traverse((o) => {
    o.userData.compId = c.id;
  });
  const ctr = compCenter(g);
  if (ctr && !ev.error) {
    const v = ev.o.nofit ? null : ev.o.nd;
    const s = labelSprite(v == null ? '✕' : String(Math.round(v * 100)), v == null ? '#ef6f5e' : scoreHex(v), 160);
    s.position.copy(ctr).add(new THREE.Vector3(0, 0.95, 0));
    s.scale.set(0.95, 0.76, 1);
    s.userData.compId = c.id;
    g.add(s);
  }
  g.userData.trees = c.trees.map(String);
  ctx.compGroup.add(g);
  ctx.pickables.push(g);
  ctx.mover.markDirty();
  if (!alone) {
    for (const w of ways) rebuildComp(w, true);
    const host = isWay(c) && hostOf(ctx.design, c);
    if (host) rebuildComp(host, true); // its rail opens where the way arrives
  }
  if (alone || CLASSIC.value || !(isFloor(c) || isSpan(c))) return; // a bridge ends at the edge of a floor, the rail is open there and a cabin has its door (js/design/build-clear.js): draw what it meets, and what it met before
  const on = new Set([...g.userData.trees, ...(old?.userData.trees || [])]),
    other = isFloor(c) ? isSpan : isFloor;
  for (const d of ctx.design.components)
    if (d !== c && other(d) && d.trees.some((t) => on.has(String(t)))) rebuildComp(d, true);
}
// Everything in the design again: components, obstacles, course, plants, KonstruktJS structures (they follow when built), selection.
export function rebuildAll() {
  disposeTree(ctx.compGroup, { materials: false });
  ctx.compGroup.clear();
  clearSwingRiders();
  ctx.evals.clear();
  for (let k = ctx.pickables.length - 1; k >= 0; k--) if (ctx.pickables[k].userData.compId) ctx.pickables.splice(k, 1);
  for (const c of ctx.design.components) rebuildComp(c, true);
  rebuildObstacles();
  rebuildCourse();
  rebuildPlants();
  if (!CLASSIC.value) NEW.rebuildStructures?.(); // KonstruktJS structures: the new app only (not loaded in node tests)
  drawSelection();
  ctx.mover.markDirty();
}
