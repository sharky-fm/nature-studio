// The pointer in the 3D view: what a tap picks or places, what is shown under a mouse before the click,
// 0 ms cached plant hover preview, Shift+Scroll growth/radius control, and Biome Paintbrush drag-painting.
import * as THREE from 'three';
import { mat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { disposeTree } from '../render/dispose.js';
import { ctx } from '../ctx.js';
import { $, cancelWords, showHint, toast } from './dom.js';
import { D2, gAt, camBearing, rebuildObstacles, placeObstacle, placeCourse } from '../design/parkour-edit.js';
import {
  disposePlantPreview,
  finishBrushStroke,
  getPlantState,
  hidePlantPreview,
  paintBrushCluster,
  placePlant,
  rebuildPlants,
  rotatePlantPreviewInstant,
  stepBrushRadius,
  stepPlantGrowth,
  updateBrushRing,
  updatePlantPreview,
} from '../design/plants-edit.js';
import { PLANT_SPECIES, growthStageLabel, growthToHeight, parsePlantArm } from '../world/flora/catalog.js';
import * as PK from '../parkour.js';
import { esc, fmt } from '../util.js';
import { OBSTACLES, normalizeObstacleParams, TYPES } from '../scene-format.js';
import * as TH from '../th-model.js';
import { modelOf, treeName } from '../world/trees.js';
import { commit, moveTo, place, placeStarter } from '../design/edits.js';
import { drawSelection, selectObs, selectPlant, selectComp, selectPair, selectTree } from '../design/selection.js';
import { renderPanel } from './panels/index.js';
import { disarm, short, syncPlantDrawer } from './palette.js';
import { CLASSIC, NEW } from './flags.js';
// KonstruktJS structures (js/design/structures-edit.js) are the new app's: ?classic=1 has none
const K = () => (CLASSIC.value ? null : NEW);

const ray = new THREE.Raycaster(),
  ptr = new THREE.Vector2();
ray.layers.enableAll(); // also what is drawn in the overlay: labels, arcs, gates (js/ui/overlay.js)
let down = null,
  lastHoverT = 0,
  touched = false;
let lastCursor = null; // { cx, cy, pt }
let brushStroke = null; // { pointerId, brushId, lastPt, totalAdded }
export const lastTap = { why: '', held: 0, moved: 0, mark: null }; // what became of the last press on the picture (tests/ui-check.mjs)

// how far apart two trees may stand for something between them (m)
export const REACH = [2.2, 22];
export const inReach = (a, b) => {
  const d = Math.hypot(a.lx - b.lx, a.ly - b.ly);
  return d >= REACH[0] && d <= REACH[1];
};

function clearNonPlantHover() {
  if (ctx.hoverGroup) {
    disposeTree(ctx.hoverGroup, { materials: false });
    ctx.hoverGroup.clear();
  }
  ctx.hoverInfo.treeId = null;
  ctx.hoverInfo.compId = null;
}

export function clearHover() {
  clearNonPlantHover();
  hidePlantPreview();
  K()?.hidePreview();
  $('hovertip').style.display = 'none';
}

// a preview of an obstacle: the real mesh, in see-through copies of its materials
const seeThroughCopies = new Map();
function seeThrough(group, opacity) {
  group.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const key = o.material.uuid + opacity;
    if (!seeThroughCopies.has(key))
      seeThroughCopies.set(key, Object.assign(o.material.clone(), { transparent: true, opacity }));
    o.material = seeThroughCopies.get(key);
  });
  return setShadows(group, 'none');
}

const PAPER = 0xf3ead9,
  SUN = 0xf2b84b,
  NO = 0xec8468; // --ink, --sun and --bad of css/studio.css
function drawHoverGroundRing(pt, color = 0x46e4ca, r = 0.65) {
  if (!CLASSIC.value) {
    ctx.hoverGroup.add(NEW.groundRing(pt, r, SUN, { w: 0.07 }));
    return;
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.72, r, 28).rotateX(-Math.PI / 2), mat('spot', { color }));
  ring.renderOrder = 9;
  ring.position.copy(pt).add(new THREE.Vector3(0, 0.08, 0));
  ctx.hoverGroup.add(ring);
}

function showHoverTip(cx, cy, html) {
  const tip = $('hovertip');
  if (!html) {
    tip.style.display = 'none';
    return;
  }
  tip.innerHTML = html;
  tip.style.display = 'block';
  tip.style.left = Math.min(innerWidth - (CLASSIC.value ? 260 : tip.offsetWidth + 22), Math.max(8, cx)) + 'px';
  tip.style.top = Math.max(48, cy) + 'px';
}

function plantTooltipHtml(spec) {
  const { growth } = getPlantState();
  const h = growthToHeight(spec, growth);
  const stage = growthStageLabel(spec, growth);
  return `<b>${esc(spec.name)}</b> · ${fmt(h, h < 2 ? 2 : 1)} m (${esc(stage)}) <span class="sub">· R rotate · X random · Shift+Scroll grow</span>`;
}

function brushTooltipHtml(brush) {
  const { brushRadius } = getPlantState();
  return `<b>${esc(brush.name)} Brush</b> · ${Math.round(brushRadius)} m radius <span class="sub">· Click/drag to paint · Shift+Scroll size</span>`;
}

// Instantly refreshes the active plant preview (0 ms on R rotate; rebuilds on X randomize / Shift+Scroll growth / brush resize)
export function refreshPlantHover({ rotateOnly = false } = {}) {
  const armed = parsePlantArm(ctx.armed);
  if (!armed) return;
  if (armed.kind === 'species') {
    const rot = Math.round((camBearing() + ctx.previewRotOffset) % 360);
    if (rotateOnly && rotatePlantPreviewInstant(rot)) {
      if (lastCursor?.pt) showHoverTip(lastCursor.cx, lastCursor.cy, plantTooltipHtml(armed.spec));
      return;
    }
    if (lastCursor?.pt) {
      updatePlantPreview(armed.id, lastCursor.pt, rot);
      showHoverTip(lastCursor.cx, lastCursor.cy, plantTooltipHtml(armed.spec));
    }
  } else if (armed.kind === 'brush') {
    if (lastCursor?.pt) {
      updateBrushRing(lastCursor.pt, getPlantState().brushRadius);
      showHoverTip(lastCursor.cx, lastCursor.cy, brushTooltipHtml(armed.brush));
    }
  }
}

function raycastTerrain(cx, cy) {
  if (!ctx.renderer || !ctx.terrainMesh) return null;
  const r = ctx.renderer.domElement.getBoundingClientRect();
  ptr.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, ctx.camera);
  return ray.intersectObject(ctx.terrainMesh, false)[0] || null;
}

function updateHover(cx, cy) {
  if (!ctx.site?.trees || !ctx.hoverGroup || !ctx.terrainMesh || ctx.controls._mode !== 'none') {
    clearHover();
    return;
  }
  const r = ctx.renderer.domElement.getBoundingClientRect();
  ptr.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, ctx.camera);

  // Terrain elevation under cursor (shown in scale bar readout!)
  const gh = ray.intersectObject(ctx.terrainMesh, false)[0];
  ctx.hoverInfo.groundElev = gh ? gh.point.y : null;
  ctx.hoverInfo.point = gh ? gh.point : null;
  lastCursor = { cx, cy, pt: gh ? gh.point.clone() : null };

  // Fast 0 ms path for armed plants, biome brushes, or moving a plant: never destroys cached mesh!
  const plantArm = parsePlantArm(ctx.armed);
  if (ctx.mode === 'design' && (ctx.plantMove || plantArm)) {
    clearNonPlantHover();
    if (!gh) {
      hidePlantPreview();
      $('hovertip').style.display = 'none';
      return;
    }
    if (ctx.plantMove) {
      const orig = (ctx.design.plants || []).find((x) => x.id === ctx.plantMove);
      if (orig && PLANT_SPECIES[orig.species]) {
        updatePlantPreview(orig.species, gh.point, orig.rotDeg || 0, {
          seed: orig.seed,
          growth: orig.growth,
          scale: orig.scale,
          moveId: orig.id,
          opacity: 0.62,
        });
        showHoverTip(cx, cy, `<b>Click to move ${esc(PLANT_SPECIES[orig.species].name)} here</b>`);
      }
      return;
    }
    if (plantArm.kind === 'brush') {
      updateBrushRing(gh.point, getPlantState().brushRadius);
      showHoverTip(cx, cy, brushTooltipHtml(plantArm.brush));
      return;
    }
    const rot = Math.round((camBearing() + ctx.previewRotOffset) % 360);
    updatePlantPreview(plantArm.id, gh.point, rot);
    showHoverTip(cx, cy, plantTooltipHtml(plantArm.spec));
    return;
  }

  clearHover();

  // Move mode waiting to drop character: show crisp ground drop reticle
  if (ctx.mode === 'move') {
    if ((ctx.mover.placing || !ctx.mover.body) && gh) {
      drawHoverGroundRing(gh.point, 0x46e4ca, 0.75);
      showHoverTip(cx, cy, '<b>Click to drop here</b>');
    }
    return;
  }

  // Armed for a KonstruktJS structure, or moving one: the structure itself, see-through, where it would stand
  const buildArm = K()?.parseBuildArm(ctx.armed),
    moving = ctx.buildMove && K()?.findStructure(ctx.buildMove);
  if (buildArm || moving) {
    if (!gh) return;
    if (moving) K().previewStructure(moving, gh.point, moving.turn);
    else K().previewStructure(buildArm, gh.point, K().turnHere());
    drawHoverGroundRing(gh.point, 0xff9d3c, 0.9);
    showHoverTip(
      cx,
      cy,
      moving ? '<b>Click to move it here</b>' : `<b>Click to place it</b> <span class="sub">R turns it</span>`,
    );
    return;
  }

  // Armed for obstacle or course placement (or moving an obstacle): live 3D ghost on terrain!
  if ((ctx.armed && (ctx.armed.startsWith('obs:') || ctx.armed.startsWith('course:'))) || ctx.obsMove) {
    if (!gh) return;
    if (ctx.obsMove) {
      const orig = (ctx.design.obstacles || []).find((x) => x.id === ctx.obsMove);
      if (orig) {
        const prev = { ...orig, at: D2(gh.point) };
        ctx.hoverGroup.add(seeThrough(PK.obstacleMesh(PK.colliderOf(prev, gAt)), 0.58));
        drawHoverGroundRing(gh.point, 0xff9d3c, 0.9);
        showHoverTip(cx, cy, `<b>Click to move ${esc(OBSTACLES[orig.kind].short)} here</b>`);
      }
      return;
    }
    const [k, what] = ctx.armed.split(':');
    if (k === 'obs') {
      const T = OBSTACLES[what],
        p = {};
      if ('heading' in T.params) p.heading = Math.round((camBearing() + 90 + ctx.previewRotOffset) % 180);
      const o = {
        id: 'preview',
        kind: what,
        at: D2(gh.point),
        params: normalizeObstacleParams(what, p),
        source: 'user',
      };
      ctx.hoverGroup.add(seeThrough(PK.obstacleMesh(PK.colliderOf(o, gAt)), 0.62));
      drawHoverGroundRing(gh.point, 0xff9d3c, 0.85);
      showHoverTip(
        cx,
        cy,
        `<b>Place ${esc(T.short)}</b>${'heading' in T.params ? (CLASSIC.value ? ' <span class="sub">· press R to rotate</span>' : ' <span class="sub">R turns it</span>') : ''}`,
      );
    } else {
      const col = what === 'start' ? 0x47c96b : what === 'finish' ? 0xffffff : 0xffb547;
      drawHoverGroundRing(gh.point, col, 1.3);
      showHoverTip(cx, cy, `<b>Place ${what === 'start' ? 'Start' : what === 'finish' ? 'Finish' : 'Checkpoint'}</b>`);
    }
    return;
  }

  // Raycast pickable trees / components
  const hits = ray.intersectObjects(
    ctx.pickables.filter((o) => o.visible !== false && (!o.parent || o.parent.visible !== false)),
    true,
  );
  let comp = null,
    tree = null;
  for (const h of hits) {
    let o = h.object;
    while (o && !o.userData.compId && !o.userData.treeId && !o.userData.ham && !o.userData.obsId) o = o.parent;
    if (!o) continue;
    if (o.userData.compId && !comp) comp = { id: o.userData.compId, d: h.distance };
    if (o.userData.treeId && !tree) tree = { id: o.userData.treeId, d: h.distance };
    if (tree && comp) break;
  }
  const mark = CLASSIC.value ? null : NEW.markAt(cx - r.left, cy - r.top);
  if (mark) tree = { id: mark, d: 0 };

  if (!ctx.armed && !ctx.moveMode && comp && (!tree || comp.d <= tree.d + 2)) {
    const c = ctx.design.components.find((x) => x.id === comp.id);
    if (c) {
      const ev = ctx.evals.get(c.id);
      const sc = ev && !ev.error && !ev.o.nofit ? Math.round(ev.o.nd * 100) : null;
      showHoverTip(
        cx,
        cy,
        `<b>${esc(c.label || TYPES[c.type].title)}</b>${sc != null ? ` <span class="sub">${CLASSIC.value ? '· respect' : 'score'} ${sc}${!CLASSIC.value && ev.swing?.verdict.worst === 'bad' ? ', do not hang it like this' : ''}</span>` : ''}`,
      );
      ctx.hoverInfo.compId = c.id;
    }
    return;
  }

  if (tree) {
    const rec = ctx.site.trees.get(tree.id);
    if (!rec) return;
    ctx.hoverInfo.treeId = rec.id;
    const radT = TH.trunkRadius(modelOf(rec), 0.5) + 0.55;
    const col = ctx.armed || ctx.moveMode || ctx.pairPick ? 0xff9d3c : 0x46e4ca;
    const ring = !CLASSIC.value
      ? NEW.groundRing(rec.pos, radT, ctx.armed || ctx.moveMode || ctx.pairPick ? SUN : PAPER, { w: 0.07 })
      : new THREE.Mesh(
          new THREE.TorusGeometry(radT, 0.08, 8, 36).rotateX(Math.PI / 2),
          mat('hoverRing', { color: col }),
        );
    if (CLASSIC.value) {
      ring.renderOrder = 8;
      ring.position.copy(rec.pos).add(new THREE.Vector3(0, 0.45, 0));
    }
    ctx.hoverGroup.add(ring);

    // If picking a second tree for a 2-tree structure, draw live span preview line + distance!
    const firstId =
      (ctx.armed && TYPES[ctx.armed]?.trees[0] === 2 && ctx.pending[0]) ||
      (ctx.moveMode && ctx.moveMode.need === 2 && ctx.moveMode.picked[0]) ||
      (ctx.pairPick && ctx.sel.trees[0]);
    if (firstId && firstId !== rec.id) {
      const recA = ctx.site.trees.get(firstId);
      if (recA) {
        const dist = Math.hypot(recA.lx - rec.lx, recA.ly - rec.ly);
        const good = inReach(recA, rec);
        const p1 = recA.pos.clone().add(new THREE.Vector3(0, 2.2, 0));
        const p2 = rec.pos.clone().add(new THREE.Vector3(0, 2.2, 0));
        const spanLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([p1, p2]),
          mat('hoverSpan', { color: CLASSIC.value ? (good ? 0x46e4ca : 0xf07464) : good ? SUN : NO }),
        ).computeLineDistances();
        ctx.hoverGroup.add(spanLine);
        showHoverTip(
          cx,
          cy,
          CLASSIC.value
            ? `<b>${esc(treeName(rec))}</b> <span class="sub">· ${fmt(dist, 1)} m span ${good ? '✓' : '(far)'}</span>`
            : `<b>${fmt(dist, 1)} m</b> <span class="sub">to ${NEW.treeWords(rec)}${good ? '' : dist > REACH[1] ? ', too far' : ', too close'}</span>`,
        );
        return;
      }
    }
    const actionTxt =
      ctx.armed && TYPES[ctx.armed]
        ? `Click to place ${TYPES[ctx.armed].title}`
        : rec.kind === 'scan'
          ? `${fmt(rec.H, 0)} m · ${(rec.tf.limbs || []).length} LiDAR limbs`
          : 'Hammock-pair trunk';
    if (CLASSIC.value)
      showHoverTip(cx, cy, `<b>${esc(treeName(rec))}</b> <span class="sub">· ${esc(actionTxt)}</span>`);
    else {
      const n = NEW.treeWords(rec);
      showHoverTip(
        cx,
        cy,
        `<b>${n[0].toUpperCase()}${n.slice(1)}</b> <span class="sub">${ctx.armed && TYPES[ctx.armed] ? `click for the ${esc(short[ctx.armed].toLowerCase())}` : rec.kind === 'scan' ? `${fmt(rec.H, 0)} m high, ${(rec.tf.limbs || []).length || 'no'} limb${(rec.tf.limbs || []).length === 1 ? '' : 's'} seen` : 'for a hammock'}</span>`,
      );
    }
  }
}

function pick(cx, cy) {
  const r = ctx.renderer.domElement.getBoundingClientRect();
  ptr.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, ctx.camera);
  if (ctx.mode === 'move') {
    ctx.mover.onTap(ray);
    return;
  }
  const buildArm = K()?.parseBuildArm(ctx.armed);
  if (buildArm || (ctx.buildMove && K())) {
    // a KonstruktJS structure goes on the ground where it was tapped
    const g = ray.intersectObject(ctx.terrainMesh, false)[0];
    if (!g) return;
    if (ctx.buildMove) {
      const id = ctx.buildMove;
      ctx.buildMove = null;
      showHint('');
      K().hidePreview();
      K().moveStructure(id, g.point);
      return;
    }
    K().placeStructure(buildArm.kind, buildArm.preset, g.point);
    showHint('Click the ground for another · R turns it · Esc stops');
    return;
  }
  if (
    (ctx.armed &&
      (ctx.armed.startsWith('obs:') || ctx.armed.startsWith('course:') || ctx.armed.startsWith('plant:'))) ||
    ctx.obsMove ||
    ctx.plantMove
  ) {
    // parkour pieces and plants go on the ground
    const g = ray.intersectObject(ctx.terrainMesh, false)[0];
    if (!g) return;
    if (ctx.plantMove) {
      const rec = (ctx.design.plants || []).find((x) => x.id === ctx.plantMove);
      ctx.plantMove = null;
      disposePlantPreview();
      showHint('');
      if (rec) {
        rec.at = D2(g.point);
        rebuildPlants();
        commit();
        ctx.sel.plant = rec.id;
        drawSelection();
        renderPanel();
        toast('Moved');
      }
      return;
    }
    if (ctx.obsMove) {
      const o = (ctx.design.obstacles || []).find((x) => x.id === ctx.obsMove);
      ctx.obsMove = null;
      showHint('');
      if (o) {
        o.at = D2(g.point);
        rebuildObstacles();
        commit();
        ctx.sel.obs = o.id;
        drawSelection();
        renderPanel();
        toast('Moved');
      }
      return;
    }
    const plantArm = parsePlantArm(ctx.armed);
    if (plantArm) {
      if (plantArm.kind === 'brush') {
        // Fallback single-tap paint for touch devices
        const added = paintBrushCluster(plantArm.id, g.point);
        finishBrushStroke(plantArm.id, added);
        return;
      }
      placePlant(plantArm.id, g.point);
      lastCursor = { cx, cy, pt: g.point.clone() };
      refreshPlantHover();
      syncPlantDrawer();
      showHint(
        `${plantArm.spec.name}: click terrain for another · R rotate · X random · Shift+Scroll grow · Esc stops`,
      );
      return;
    }
    const [k, what] = ctx.armed.split(':');
    if (k === 'obs') placeObstacle(what, g.point);
    else placeCourse(what, g.point);
    if (k === 'course' && what !== 'cp') disarm();
    else showHint(`${k === 'obs' ? OBSTACLES[what].icon : '⭕'} Click the ground for another · R rotates · Esc stops`);
    return;
  }
  const pin = CLASSIC.value ? null : NEW.pinAt(cx - r.left, cy - r.top, touched ? 12 : 4); // an obstacle or a gate by its pin, from above
  if (pin) {
    if (pin.obs) selectObs(pin.obs);
    else {
      ctx.sel = { trees: [], comp: null, obs: null, course: pin.course };
      ctx.tab = 'item';
      drawSelection();
      renderPanel();
    }
    return;
  }
  const hits = ray.intersectObjects(
    ctx.pickables.filter((o) => o.visible !== false && (!o.parent || o.parent.visible !== false)),
    true,
  );
  // prefer a component unless a tree is clearly nearer; while placing, trees win
  let comp = null,
    tree = null,
    ham = null;
  for (const h of hits) {
    let o = h.object;
    while (
      o &&
      !o.userData.compId &&
      !o.userData.treeId &&
      !o.userData.ham &&
      !o.userData.obsId &&
      !o.userData.plantId &&
      !o.userData.buildId &&
      !o.userData.courseKey
    )
      o = o.parent;
    if (!o) continue;
    if (
      !ctx.armed &&
      !ctx.moveMode &&
      !comp &&
      !tree &&
      (o.userData.obsId || o.userData.plantId || o.userData.courseKey || o.userData.buildId)
    ) {
      // nearest hit is a parkour piece, a placed plant or a KonstruktJS structure
      if (o.userData.buildId) K()?.selectStructure(o.userData.buildId);
      else if (o.userData.obsId) selectObs(o.userData.obsId);
      else if (o.userData.plantId) selectPlant(o.userData.plantId);
      else {
        ctx.sel = { trees: [], comp: null, obs: null, course: o.userData.courseKey };
        ctx.tab = 'item';
        drawSelection();
        renderPanel();
      }
      return;
    }
    if (o.userData.compId && !comp) comp = { id: o.userData.compId, d: h.distance, point: h.point };
    if (o.userData.treeId && !tree) tree = { id: o.userData.treeId, d: h.distance };
    if (o.userData.ham && !ham) ham = o.userData.ham;
  }
  const mark = CLASSIC.value ? null : NEW.markAt(cx - r.left, cy - r.top, touched ? 14 : 5);
  lastTap.mark = mark;
  if (mark) tree = { id: mark, d: 0 };
  if (ctx.armed || ctx.moveMode) {
    const host = comp && ctx.design.components.find((x) => x.id === comp.id);
    if (ctx.armed && TYPES[ctx.armed]?.way && host && (!tree || comp.d <= tree.d + 2)) {
      const t = ctx.armed; // a ladder, stair, slide or pole: it snaps to the edge of the floor nearest where it was clicked
      disarm();
      place(t, host.trees.slice(), { on: host.id, point: comp.point });
      return;
    }
    if (tree) onTreeTap(tree.id);
    return;
  }
  if (comp && (!tree || comp.d <= tree.d + 2)) {
    selectComp(comp.id);
    return;
  }
  if (tree) {
    onTreeTap(tree.id);
    return;
  }
  if (ham) {
    selectPair(ham);
    return;
  }
}

function onTreeTap(id) {
  if (ctx.moveMode) {
    const c = ctx.design.components.find((x) => x.id === ctx.moveMode.id);
    if (!c) {
      ctx.moveMode = null;
      showHint('');
      return;
    }
    if (!ctx.moveMode.picked.includes(id)) ctx.moveMode.picked.push(id);
    if (ctx.moveMode.picked.length >= ctx.moveMode.need) {
      const ids = ctx.moveMode.picked;
      ctx.moveMode = null;
      showHint('');
      moveTo(c, ids);
    } else showHint('↪ Now tap the second tree');
    return;
  }
  if (ctx.armed?.startsWith('starter:')) {
    const kind = ctx.armed.slice(8);
    disarm();
    placeStarter(kind, id);
    return;
  }
  if (ctx.armed && TYPES[ctx.armed]?.way) {
    const t = ctx.armed;
    disarm();
    place(t, [id]);
    return;
  }
  if (ctx.armed) {
    if (!ctx.pending.includes(id)) ctx.pending.push(id);
    const T = TYPES[ctx.armed];
    ctx.sel.trees = ctx.pending.slice(0, 2);
    drawSelection();
    if (ctx.pending.length >= T.trees[0]) {
      const t = ctx.armed;
      disarm();
      place(t, ctx.pending.slice());
      ctx.pending = [];
    } else if (
      !CLASSIC.value &&
      ctx.pending.length === 1 &&
      ![...ctx.site.trees.values()].some((r) => inReach(r, ctx.site.trees.get(id)))
    )
      showHint(`${T.title}: no other tree stands within ${REACH[1]} m of this one. ${cancelWords()} to start again`);
    else showHint(`${T.icon} ${T.title}: now tap the ${ctx.pending.length === 1 ? 'second' : 'first'} tree`);
    return;
  }
  if (ctx.pairPick) {
    ctx.pairPick = false;
    showHint('');
    selectTree(id, { asSecond: true, fly: false });
    return;
  }
  selectTree(id, { fly: !ctx.sel.trees.includes(id) });
}

export function initPicking() {
  const canvas = ctx.renderer.domElement;

  // Capture Shift+Scroll BEFORE EarthControls zooms the camera: grows/shrinks plants or resizes Biome Brush!
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.target !== canvas || !e.shiftKey || ctx.mode !== 'design') return;
      const armed = parsePlantArm(ctx.armed);
      if (!armed) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const dir = e.deltaY < 0 ? 1 : -1;
      if (armed.kind === 'brush') {
        stepBrushRadius(dir * 1.5);
      } else {
        stepPlantGrowth(dir * 0.055);
      }
      if (!lastCursor?.pt) {
        const gh = raycastTerrain(e.clientX, e.clientY);
        if (gh) lastCursor = { cx: e.clientX, cy: e.clientY, pt: gh.point.clone() };
      }
      refreshPlantHover();
      syncPlantDrawer();
    },
    { capture: true, passive: false },
  );

  // Capture left-drag BEFORE EarthControls pans when a Biome Paintbrush is armed!
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target !== canvas || ctx.mode !== 'design') return;
      if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const armed = parsePlantArm(ctx.armed);
      if (!armed || armed.kind !== 'brush') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const gh = raycastTerrain(e.clientX, e.clientY);
      if (!gh) return;
      const radius = getPlantState().brushRadius;
      lastCursor = { cx: e.clientX, cy: e.clientY, pt: gh.point.clone() };
      updateBrushRing(gh.point, radius);
      const n = paintBrushCluster(armed.id, gh.point, { radius });
      brushStroke = {
        pointerId: e.pointerId,
        brushId: armed.id,
        lastPt: gh.point.clone(),
        totalAdded: n,
      };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
    },
    { capture: true },
  );

  window.addEventListener('pointermove', (e) => {
    if (!brushStroke || e.pointerId !== brushStroke.pointerId) return;
    const gh = raycastTerrain(e.clientX, e.clientY);
    if (!gh) return;
    const radius = getPlantState().brushRadius;
    lastCursor = { cx: e.clientX, cy: e.clientY, pt: gh.point.clone() };
    updateBrushRing(gh.point, radius);
    const step = Math.max(1.8, radius * 0.36);
    if (gh.point.distanceTo(brushStroke.lastPt) >= step) {
      brushStroke.totalAdded += paintBrushCluster(brushStroke.brushId, gh.point, { radius });
      brushStroke.lastPt.copy(gh.point);
    }
    const armed = parsePlantArm(ctx.armed);
    if (armed?.kind === 'brush') {
      showHoverTip(
        e.clientX,
        e.clientY,
        `<b>Painting ${esc(armed.brush.name)}</b> · ${brushStroke.totalAdded} planted`,
      );
    }
  });

  const endBrush = (e) => {
    if (!brushStroke || e.pointerId !== brushStroke.pointerId) return;
    const finished = brushStroke;
    brushStroke = null;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {}
    finishBrushStroke(finished.brushId, finished.totalAdded);
    refreshPlantHover();
  };
  window.addEventListener('pointerup', endBrush);
  window.addEventListener('pointercancel', endBrush);

  canvas.addEventListener('pointermove', (e) => {
    if (brushStroke || e.pointerType !== 'mouse') return;
    const now = performance.now();
    const minDt = ctx.armed?.startsWith('plant:') || ctx.plantMove ? 14 : 32;
    if (now - lastHoverT < minDt) return;
    lastHoverT = now;
    updateHover(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerleave', () => {
    if (!brushStroke) clearHover();
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (brushStroke) return;
    if (e.button !== 0 && e.pointerType === 'mouse') {
      down = null;
      return;
    }
    down = { x: e.clientX, y: e.clientY, t: e.timeStamp }; // the events' own clock: a tap stays a tap when a frame takes long
  });
  // A tap: a press that hardly moved. How long it took does not matter: a slow finger, or a page that is busy for half a
  // second between the press and the release, must not lose it (it did until 2026-12-13, as it still does with ?classic=1).
  canvas.addEventListener('pointerup', (e) => {
    if (brushStroke) return;
    const moved = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 0,
      held = down ? e.timeStamp - down.t : 0;
    lastTap.why = !down
      ? 'no press before it'
      : e.button !== 0 && e.pointerType === 'mouse'
        ? 'another button'
        : ctx.controls.wasDrag()
          ? 'the camera was dragged'
          : moved > 8
            ? 'it moved'
            : CLASSIC.value && held > 550
              ? 'held too long'
              : '';
    Object.assign(lastTap, { held: Math.round(held), moved: Math.round(moved), mark: null });
    down = null;
    if (lastTap.why) return;
    touched = e.pointerType === 'touch';
    pick(e.clientX, e.clientY);
  });
}
