// What is selected (ctx.sel: one or two trees, or one component, obstacle, course part, plant or KonstruktJS structure (build)) and how it is shown.
import { ctx } from '../ctx.js';
import * as TH from '../th-model.js';
import * as PK from '../parkour.js';
import { modelOf, isUsed } from '../world/trees.js';
import * as THREE from 'three';
import { mat } from '../render/materials.js';
import { itemBox } from './components.js';
import { focusTree } from '../render/views.js';
import { renderPanel } from '../ui/panels/index.js';
import { disposeTree } from '../render/dispose.js';
import { CLASSIC, NEW } from '../ui/flags.js';
import { peekPanel } from '../ui/topbar.js';
import { PLANT_SPECIES } from '../world/flora/catalog.js';
import { getPlantGroup } from './plants-edit.js';

export function drawSelection() {
  if (!CLASSIC.value) return drawMarks();
  disposeTree(ctx.selGroup, { materials: false });
  ctx.selGroup.clear();
  ctx.sel.trees.forEach((id, k) => {
    const rec = ctx.site.trees.get(id);
    if (!rec) return;
    const r = TH.trunkRadius(modelOf(rec), 0.5) + 0.6;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.09, 8, 40).rotateX(Math.PI / 2),
      mat('ringOnTop', { color: k ? 0x3fe0c5 : 0xe3b341 }),
    );
    ring.renderOrder = 5;
    ring.position.copy(rec.pos).add(new THREE.Vector3(0, 0.35, 0));
    ctx.selGroup.add(ring);
    const beam = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        rec.pos.clone(),
        rec.pos.clone().add(new THREE.Vector3(0, rec.kind === 'trunk' ? 6 : rec.H + 1, 0)),
      ]),
      mat('beam', { color: k ? 0x3fe0c5 : 0xe3b341 }),
    );
    ctx.selGroup.add(beam);
  });
  if (ctx.sel.trees.length === 2) {
    const [a, b] = ctx.sel.trees.map((id) => ctx.site.trees.get(id));
    ctx.selGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          a.pos.clone().add(new THREE.Vector3(0, 0.4, 0)),
          b.pos.clone().add(new THREE.Vector3(0, 0.4, 0)),
        ]),
        mat('dashed'),
      ).computeLineDistances(),
    );
  }
  const c = ctx.sel.comp && ctx.design.components.find((x) => x.id === ctx.sel.comp),
    g = c && ctx.compGroup.children.find((x) => x.userData.compId === c.id);
  if (g) {
    const b = itemBox(g);
    if (!b.isEmpty()) ctx.selGroup.add(new THREE.Box3Helper(b.expandByScalar(0.3), 0xffd27a));
  }
  const og = ctx.sel.obs && ctx.obsGroup.children.find((x) => x.userData.obsId === ctx.sel.obs);
  if (og) {
    const b = new THREE.Box3().setFromObject(og);
    if (!b.isEmpty()) ctx.selGroup.add(new THREE.Box3Helper(b.expandByScalar(0.2), 0xffd27a));
  }
  const pg = ctx.sel.plant && getPlantGroup()?.children.find((x) => x.userData.plantId === ctx.sel.plant);
  if (pg) {
    const b = new THREE.Box3().setFromObject(pg);
    if (!b.isEmpty()) ctx.selGroup.add(new THREE.Box3Helper(b.expandByScalar(0.18), 0x8fe88f));
  }
  const kg = ctx.sel.build && NEW.builtGroup?.(ctx.sel.build);
  if (kg) {
    const b = new THREE.Box3().setFromObject(kg);
    if (!b.isEmpty()) ctx.selGroup.add(new THREE.Box3Helper(b.expandByScalar(0.2), 0xffd27a));
  }
  showTrunks();
}
function showTrunks() {
  for (const rec of ctx.site.trees.values())
    if (rec.kind === 'trunk' && rec.group) rec.group.visible = ctx.view.ham || isUsed(rec.id);
}

// The same, quieter: a thin ring on the ground round a tree, a line between two, corners round a thing.
const PICKED = 0xf2b84b; // --sun in css/studio.css
// Not the thing itself: what it hangs from, what only explains it, and what moves in it.
const NOT_BODY = new Set([
  'rope',
  'ropeSolid',
  'sling',
  'steel',
  'halo',
  'arc',
  'spot',
  'rider',
  'skin',
  'cloth',
  'pick',
  'label',
  'ghost',
]);
export function bodyParts(g) {
  const all = [],
    moves = (o) => {
      for (let p = o; p && p !== g.parent; p = p.parent) if (p.userData.anim) return true;
      return false;
    };
  g.traverse((o) => {
    if (
      o.isMesh &&
      o.visible &&
      !Array.isArray(o.material) &&
      (o.material.userData.kind || 'world') === 'world' &&
      !moves(o)
    )
      all.push(o);
  });
  const body = all.filter(
    (o) => o.userData.look || !NOT_BODY.has(o.material.userData.role),
  ); /* 'cloth' is a rider's too: what js/design/build.js made counts */
  return body.length ? body : all;
}
// the plain parts that have the shape of what hangs, also when a finer one is drawn in their place
const HANGS = { net: 'netSolid', bridge: 'wood', hammock: 'fabric', portaledge: 'ledge' },
  FINE = { hammock: 'cloth' }; // FINE: this one's drawn shape is another one (its edges stand higher), the mark lies on that
// what shows that this item is the selected one: on the thing itself, never round empty air (js/ui/marks.js)
function markOf(g) {
  const c = ctx.design.components.find((x) => x.id === g.userData.compId),
    parts = bodyParts(g);
  let floor = null,
    rope = null;
  const shape = [];
  g.traverse((o) => {
    if (o.userData.walk) floor = o;
    if (
      o.isMesh &&
      o.userData.anim &&
      (o.material.userData.kind || 'world') === 'world' &&
      o.material.userData.role !== 'skin'
    )
      rope ||= o;
    if (o.isMesh && o.material.userData.role === HANGS[c?.type]) shape.push(o);
  });
  if (rope) return NEW.ropeMark(rope, PICKED);
  if (floor) return NEW.floorEdge(floor, PICKED);
  const fine = parts.filter((o) => o.material.userData.role === FINE[c?.type]);
  if (fine.length) return NEW.rim(fine, PICKED, g.userData.span);
  if (shape.length) return NEW.rim(shape, PICKED, g.userData.span);
  return NEW.bodyCorners(parts, PICKED);
}
// an obstacle: a round one has a ring on the ground, a long one a line along its sides
function obstacleMark(o) {
  const c = PK.colliderOf(o, ctx.site.groundAtWorld);
  if (c.ax != null)
    return NEW.logEdge(
      new THREE.Vector3(c.ax, c.ya, c.az),
      new THREE.Vector3(c.bx, c.yb, c.bz),
      o.kind === 'branch' ? c.r * 1.2 : c.r,
      PICKED,
    );
  return NEW.groundRing(
    new THREE.Vector3(c.cx, ctx.site.groundAtWorld(c.cx, c.cz), c.cz),
    c.R * (o.kind === 'stump' ? 1.18 : 1) + 0.16,
    PICKED,
  );
}
function drawMarks() {
  disposeTree(ctx.selGroup, { materials: false });
  ctx.selGroup.clear();
  const recs = ctx.sel.trees.map((id) => ctx.site.trees.get(id)).filter(Boolean);
  if (!ctx.sel.comp)
    recs.forEach((rec, k) =>
      ctx.selGroup.add(NEW.groundRing(rec.pos, TH.trunkRadius(modelOf(rec), 0.5) + 0.55, PICKED)),
    );
  if (recs.length === 2 && !ctx.sel.comp) {
    const up = new THREE.Vector3(0, 1.2, 0);
    ctx.selGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(recs.map((r) => r.pos.clone().add(up))),
        mat('dashed', { color: PICKED }),
      ).computeLineDistances(),
    );
  }
  const g = ctx.sel.comp && ctx.compGroup.children.find((x) => x.userData.compId === ctx.sel.comp);
  const m = g && markOf(g);
  if (m) ctx.selGroup.add(m);
  const og = ctx.sel.obs && ctx.obsGroup.children.find((x) => x.userData.obsId === ctx.sel.obs);
  const om = og && obstacleMark(ctx.design.obstacles.find((o) => o.id === ctx.sel.obs));
  if (om) ctx.selGroup.add(om);
  const prec = ctx.sel.plant && (ctx.design.plants || []).find((p) => p.id === ctx.sel.plant);
  if (prec) {
    const spec = PLANT_SPECIES[prec.species];
    const x = prec.at[0],
      z = -prec.at[1];
    const rad = (spec?.group === 'tree' ? 1.4 : spec?.group === 'shrub' ? 0.9 : 0.55) * (prec.scale || 1);
    ctx.selGroup.add(NEW.groundRing(new THREE.Vector3(x, ctx.site.groundAtWorld(x, z), z), rad, PICKED));
  }
  const kg = ctx.sel.build && NEW.builtGroup(ctx.sel.build); // a KonstruktJS structure: corners round its meshes
  if (kg) {
    const parts = [];
    kg.traverse((o) => o.isMesh && parts.push(o));
    if (parts.length) ctx.selGroup.add(NEW.bodyCorners(parts, PICKED));
  }
  showTrunks();
}

// The camera goes to a point on the ground: an obstacle or a gate that was placed from far away.
export function lookThere(p) {
  const C = ctx.controls,
    at = p.clone().setY(ctx.site.groundAtWorld(p.x, p.z) + 0.7),
    dir = ctx.camera.position.clone().sub(C.target).setY(0),
    k = ctx.camera.aspect < 1 ? 1.5 : 1;
  if (dir.lengthSq() < 1) dir.set(1, 0, 1);
  dir.normalize();
  C.flyTo({
    target: at,
    position: at
      .clone()
      .addScaledVector(dir, 9 * k)
      .add(new THREE.Vector3(0, 5 * k, 0)),
    duration: 0.6,
  });
}

export function selectTree(id, { asSecond = false, fly = true } = {}) {
  peekPanel();
  if (!ctx.site.trees.has(id)) return;
  if (asSecond && ctx.sel.trees[0] && ctx.sel.trees[0] !== id) ctx.sel.trees = [ctx.sel.trees[0], id];
  else ctx.sel.trees = [id];
  ctx.sel.comp = null;
  ctx.sel.build = null;
  ctx.tab = 'tree';
  if (fly) focusTree(ctx.site.trees.get(asSecond ? ctx.sel.trees[0] : id), asSecond ? ctx.site.trees.get(id) : null);
  drawSelection();
  renderPanel();
}
export function selectPair(h) {
  peekPanel();
  ctx.sel.trees = h.ids.slice();
  ctx.sel.comp = null;
  ctx.sel.build = null;
  ctx.tab = 'tree';
  focusTree(ctx.site.trees.get(h.ids[0]), ctx.site.trees.get(h.ids[1]));
  drawSelection();
  renderPanel();
}
export function selectObs(id) {
  peekPanel();
  ctx.sel = { trees: [], comp: null, obs: id, course: null, plant: null };
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
}
export function selectPlant(id) {
  peekPanel();
  ctx.sel = { trees: [], comp: null, obs: null, course: null, plant: id };
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
}
export function selectComp(id) {
  peekPanel();
  ctx.sel.obs = null;
  ctx.sel.course = null;
  ctx.sel.plant = null;
  ctx.sel.build = null;
  ctx.sel.comp = id;
  const c = ctx.design.components.find((x) => x.id === id);
  if (c) ctx.sel.trees = c.trees.slice();
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
}
