// Parkour pieces in Design mode: obstacles and the course, placing them, generating a course, the demo course.
import { ctx } from '../ctx.js';
import { disposeTree } from '../render/dispose.js';
import * as PK from '../parkour.js';
import { OBSTACLES, normalizeObstacleParams } from '../scene-format.js';
import { CLASSIC, NEW } from '../ui/flags.js';
import { commit } from './edits.js';
import { drawSelection, lookThere } from './selection.js';
import { renderPanel } from '../ui/panels/index.js';
import { toast } from '../ui/dom.js';
import * as THREE from 'three';
import { setMode } from '../ui/mode.js';

export const gAt = (x, z) => ctx.site.groundAtWorld(x, z);
export function rebuildObstacles() {
  disposeTree(ctx.obsGroup, { materials: false });
  ctx.obsGroup.clear();
  for (let k = ctx.pickables.length - 1; k >= 0; k--) if (ctx.pickables[k].userData.obsId) ctx.pickables.splice(k, 1);
  for (const o of ctx.design.obstacles || []) {
    const g = PK.obstacleMesh(PK.colliderOf(o, gAt));
    g.userData.obsId = o.id;
    ctx.obsGroup.add(g);
    ctx.pickables.push(g);
  }
  if (ctx.sel.obs && !(ctx.design.obstacles || []).some((o) => o.id === ctx.sel.obs)) ctx.sel.obs = null;
  ctx.mover.markDirty();
}
export function rebuildCourse() {
  if (ctx.mover.lastResult && !(ctx.design.course?.best || []).length) ctx.mover.lastResult = null; // a new or changed course: no stale "last run"
  disposeTree(ctx.courseGroup, { materials: false });
  ctx.courseGroup.clear();
  for (let k = ctx.pickables.length - 1; k >= 0; k--)
    if (ctx.pickables[k].userData.courseKey) ctx.pickables.splice(k, 1);
  const m = (CLASSIC.value ? PK.courseMesh : NEW.courseMarks)(ctx.design.course, gAt);
  ctx.courseGroup.add(m.group);
  ctx.courseGates = m.gates;
  m.group.traverse((o) => {
    if (o.userData.courseKey && o.isMesh) ctx.pickables.push(o);
  });
}
// Lights gate `i` of the course (the next one to run through); -1 = none.
export function highlightGate(i) {
  if (!CLASSIC.value) {
    ctx.courseGates.forEach((g, k) => NEW.colourGate(g, k === i));
    return;
  }
  ctx.courseGates.forEach((g, k) => {
    g.material.color?.set(k === i ? 0x3fe0c5 : g.userData.courseKey === 'finish' ? 0xffffff : 0xffb547);
    g.scale.setScalar(k === i ? 1.15 : 1);
  });
}
function newObsId() {
  const os = ctx.design.obstacles || [];
  let k = os.length + 1;
  while (os.some((o) => o.id === 'o' + k)) k++;
  return 'o' + k;
}
// a point in the scene → [x east, y north], the way a design file stores it
export const D2 = (v) => [+v.x.toFixed(2), +(-v.z).toFixed(2)];
export function camBearing() {
  const f = ctx.controls.target.clone().sub(ctx.camera.position);
  return PK.bearingOf(f.x, f.z);
}
// a button in the message, when what was placed is far away (its pin says where: js/ui/label-atlas.js)
const goSee = (p) =>
  !CLASSIC.value && ctx.camera.position.distanceTo(p) > 30 ? ['Look at it', () => lookThere(p)] : null;
export function placeObstacle(kind, point, { params = {}, source = 'user', quiet = false } = {}) {
  const T = OBSTACLES[kind],
    p = { ...params };
  if ('heading' in T.params && p.heading == null)
    p.heading = Math.round((camBearing() + 90 + ctx.previewRotOffset) % 180); // lies across your view (+ any R rotation)
  const o = { id: newObsId(), kind, at: D2(point), params: normalizeObstacleParams(kind, p), source };
  ctx.design.obstacles = [...(ctx.design.obstacles || []), o];
  rebuildObstacles();
  commit();
  ctx.sel = { trees: [], comp: null, obs: o.id, course: null };
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
  if (!quiet)
    toast(
      `${T.icon} ${T.title} placed. In 🏃 Move: ${kind === 'branch' ? 'crawl or slide under it' : kind === 'block' && o.params.h > 1.3 ? 'jump past it to tic-tac, run at it to run up, jump at it to cat leap' : kind === 'boulder' && o.params.h > 1.25 ? 'jump at it to pull up' : 'run at it to vault'}.`,
      CLASSIC.value ? 3200 : 4200,
      goSee(point),
    );
  return o;
}
export function placeCourse(what, point) {
  const c = (ctx.design.course = ctx.design.course || {
    start: null,
    checkpoints: [],
    finish: null,
    source: 'user',
    best: [],
  });
  if (c.source !== 'user') {
    c.source = 'user';
  }
  c.best = []; // a changed course: old times no longer compare
  if (what === 'start') c.start = { at: D2(point), heading: Math.round(camBearing()) };
  else if (what === 'finish') c.finish = { at: D2(point) };
  else c.checkpoints.push({ at: D2(point) });
  aimStart();
  rebuildCourse();
  commit();
  ctx.sel = { trees: [], comp: null, obs: null, course: what };
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
  toast(
    what === 'start'
      ? '🟢 Start placed'
      : what === 'finish'
        ? '🏁 Finish placed'
        : `⭕ ${CLASSIC.value ? 'Checkpoint' : 'Gate'} ${c.checkpoints.length} placed`,
    CLASSIC.value ? 3200 : 4200,
    goSee(point),
  );
}
// turns the start pad towards the first gate
export function aimStart() {
  const c = ctx.design.course;
  if (!c?.start) return;
  const g = c.checkpoints[0] || c.finish;
  if (g) c.start.heading = Math.round(PK.bearingOf(g.at[0] - c.start.at[0], -(g.at[1] - c.start.at[1])));
}
// what a generated course can run through: every obstacle, floor, line and rope
function courseTargets() {
  ctx.mover.rebuildWorld();
  const t = ctx.mover.obs
    .filter((c) => !c.limb && !c.lid && !c.thin && c.kind !== 'wall' && (!c.prop || c.topMax - gAt(c.cx, c.cz) > 0.5))
    .map((c) => ({ p: new THREE.Vector3(c.cx, c.topMax, c.cz), r: c.R, name: `${c.kind} ${c.id}` }));
  for (const s of ctx.mover.surfs) {
    if (s.kind === 'floor') t.push({ p: s.center.clone(), r: Math.max(s.w, s.l) / 2, name: s.compId });
    else t.push({ p: s.P1.clone().lerp(s.P2, 0.5), r: s.len / 2, name: s.compId });
  }
  for (const s of ctx.mover.swings)
    t.push({ p: s.top.clone().add(new THREE.Vector3(0, -s.L, 0)), r: 1.5, name: s.compId });
  return t;
}
export function makeCourseNow() {
  let t = courseTargets(),
    added = 0;
  if (t.length < 2) {
    const d = demoLayout();
    if (d) {
      for (const o of d.obstacles) {
        o.id = newObsId();
        o.source = 'generated';
        ctx.design.obstacles = [...(ctx.design.obstacles || []), o];
        added++;
      }
      rebuildObstacles();
      t = courseTargets();
    }
  }
  const near = ctx.mover.body ? ctx.mover.body.pos : ctx.controls.target;
  const c = PK.makeCourse(t, near, ctx.site.bounds);
  if (!c) {
    toast('Nothing to build a course through: place obstacles or items first');
    return null;
  }
  const stops = c.stops;
  delete c.stops;
  if (!CLASSIC.value)
    for (const g of [c.start, ...c.checkpoints, c.finish])
      g.at = D2(ctx.mover.world.freeSpot(new THREE.Vector3(g.at[0], gAt(g.at[0], -g.at[1]), -g.at[1]))); // clear of trunks and rocks
  ctx.design.course = c;
  rebuildCourse();
  commit();
  renderPanel();
  toast(
    `🎲 Course made through ${stops.length} stop${stops.length === 1 ? '' : 's'}${added ? ` (and ${added} obstacles laid out first: the design had almost nothing to run through)` : ''}. ${ctx.mode === 'move' ? 'Tap 🏁 to run it.' : 'Go to 🏃 Move to run it.'}`,
    5000,
  );
  return c;
}
function demoLayout() {
  const trunks = [...ctx.site.trees.values()].map((r) => ({ x: r.pos.x, z: r.pos.z })).concat(ctx.site.rockSpots || []);
  if (!CLASSIC.value) trunks.push(...(ctx.forest?.trunks.solid() || [])); // rock that stands in the way counts like trunks
  const top = [...ctx.site.trees.values()].filter((r) => r.kind === 'scan').sort((a, b) => a.rank - b.rank)[0];
  return PK.demoCourse({
    trunks,
    bounds: ctx.site.bounds,
    groundAt: gAt,
    prefer: top ? { x: top.pos.x, z: top.pos.z } : null,
  });
}
// the ready-made demo course: laid out on clear ground on this site, then run straight away
function ensureDemo() {
  if (ctx.design.course?.source === 'demo' && (ctx.design.obstacles || []).some((o) => o.source === 'demo'))
    return true;
  if (
    ctx.design.course &&
    ctx.design.course.source !== 'demo' &&
    (ctx.design.course.start || ctx.design.course.finish) &&
    !ctx.SELFTEST &&
    CLASSIC.value &&
    !confirm("Replace this design's course with the demo course? (↶ Undo brings it back.)")
  )
    return false;
  const mine =
    !CLASSIC.value &&
    ctx.design.course &&
    ctx.design.course.source !== 'demo' &&
    (ctx.design.course.start || ctx.design.course.finish); // his own course makes room: say so, and how to get it back
  const d = demoLayout();
  if (!d) {
    toast('Could not find clear ground for the demo course on this site');
    return false;
  }
  if (mine)
    setTimeout(
      () => toast('The demo course took the place of yours. Back in Design, Undo brings yours back.', 7000),
      600,
    );
  ctx.design.obstacles = (ctx.design.obstacles || []).filter((o) => o.source !== 'demo');
  for (const o of d.obstacles) {
    o.id = newObsId();
    ctx.design.obstacles.push(o);
  }
  ctx.design.course = d.course;
  rebuildObstacles();
  rebuildCourse();
  commit();
  return true;
}
export function playDemo() {
  if (!ensureDemo()) return false;
  if (ctx.mode !== 'move') setMode('move');
  ctx.mover.rebuildWorld();
  ctx.mover.startCourse();
  renderPanel();
  return true;
}
