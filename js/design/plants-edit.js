// Placed procedural trees and native plants in Design mode (ctx.design.plants).
// Supports 0 ms cached hover preview & instant R rotation, X shape randomization,
// Shift+Scroll true botanical growth, Biome Paintbrush drag-painting (1 Undo step/stroke),
// Undo/Redo (via commit + rebuildAll), Move, Copy, Re-seed, Growth/Size, and Delete.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { disposeTree } from '../render/dispose.js';
import { setShadows } from '../render/shadows.js';
import {
  DEFAULT_GROWTH,
  MIN_GROWTH,
  MAX_GROWTH,
  PLANT_BRUSHES,
  PLANT_SPECIES,
  growthStageLabel,
  growthToHeight,
  scaleToGrowth,
} from '../world/flora/catalog.js';
import { buildPlantMesh } from '../world/flora/builder.js';
import { disposeAllTreeLab } from '../world/treelab/index.js';
import { D2, gAt, camBearing } from './parkour-edit.js';
import { commit } from './edits.js';
import { drawSelection, lookThere } from './selection.js';
import { renderPanel } from '../ui/panels/index.js';
import { $, showHint, toast } from '../ui/dom.js';
import { disarm } from '../ui/palette.js';
import { esc, fmt } from '../util.js';
import { CLASSIC } from '../ui/flags.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

let plantGroup = null;
let plantSeedSeq = 101;
let liveGrowth = DEFAULT_GROWTH;
let liveBrushRadius = 12;

// Cached live hover preview host (stays in scene, never disposed by clearHover!)
let previewHost = null;
let previewCache = null; // { key, group }
let previewRing = null;
let brushRingLine = null;
let brushRingFill = null;
const previewMatCache = new Map();
const BRUSH_RING_SEGS = 48;

export function getPlantState() {
  return {
    seed: plantSeedSeq,
    growth: liveGrowth,
    brushRadius: liveBrushRadius,
  };
}

export function setPlantGrowth(g) {
  liveGrowth = +clamp(g, MIN_GROWTH, MAX_GROWTH).toFixed(3);
  return liveGrowth;
}

export function stepPlantGrowth(delta) {
  return setPlantGrowth(liveGrowth + delta);
}

export function setBrushRadius(r) {
  liveBrushRadius = +clamp(r, 4, 24).toFixed(1);
  return liveBrushRadius;
}

export function stepBrushRadius(delta) {
  return setBrushRadius(liveBrushRadius + delta);
}

export function randomizePlantSeed() {
  plantSeedSeq = (((plantSeedSeq * 1664525 + 1013904223 + Math.floor(Math.random() * 99991)) >>> 0) % 900000) + 100;
  return plantSeedSeq;
}

export function getPlantGroup() {
  if (!plantGroup && ctx.scene) {
    plantGroup = new THREE.Group();
    plantGroup.name = 'placed-plants';
    ctx.scene.add(plantGroup);
  } else if (plantGroup && ctx.scene && plantGroup.parent !== ctx.scene) {
    ctx.scene.add(plantGroup);
  }
  return plantGroup;
}

function getPreviewHost() {
  if (!ctx.scene) return null;
  if (!previewHost) {
    previewHost = new THREE.Group();
    previewHost.name = 'plant-preview-host';
    previewHost.visible = false;
    ctx.scene.add(previewHost);
  } else if (previewHost.parent !== ctx.scene) {
    ctx.scene.add(previewHost);
  }
  return previewHost;
}

function applyPreviewSeeThrough(group, opacity = 0.68) {
  group.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const key = o.material.uuid + ':' + opacity;
    if (!previewMatCache.has(key)) {
      const m = o.material.clone();
      m.transparent = true;
      m.opacity = opacity;
      m.userData = { ...(o.material.userData || {}), shared: true };
      previewMatCache.set(key, m);
    }
    o.material = previewMatCache.get(key);
  });
  return setShadows(group, 'none');
}

function ensurePlantRing() {
  if (previewRing) return previewRing;
  const geo = new THREE.RingGeometry(0.76, 1.0, 36).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x6ce38a,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.userData.shared = true;
  previewRing = new THREE.Mesh(geo, mat);
  previewRing.renderOrder = 9;
  return previewRing;
}

function ensureBrushRings() {
  if (brushRingLine && brushRingFill) return;
  const linePos = new Float32Array(BRUSH_RING_SEGS * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: 0x62eb88,
    transparent: true,
    opacity: 0.95,
    depthTest: true,
  });
  lineMat.userData.shared = true;
  brushRingLine = new THREE.LineLoop(lineGeo, lineMat);
  brushRingLine.renderOrder = 10;

  // Inner soft glowing disk hugging terrain
  const fillPos = new Float32Array((BRUSH_RING_SEGS + 1) * 3);
  const idx = [];
  for (let i = 1; i <= BRUSH_RING_SEGS; i++) {
    idx.push(0, i, i === BRUSH_RING_SEGS ? 1 : i + 1);
  }
  const fillGeo = new THREE.BufferGeometry();
  fillGeo.setAttribute('position', new THREE.BufferAttribute(fillPos, 3));
  fillGeo.setIndex(idx);
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0x4fd978,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  fillMat.userData.shared = true;
  brushRingFill = new THREE.Mesh(fillGeo, fillMat);
  brushRingFill.renderOrder = 8;
}

// 0 ms cached hover preview: rebuilds geometry ONLY when (speciesId, seed, growth) changes!
export function updatePlantPreview(speciesId, point, rotDeg = 0, opts = {}) {
  const host = getPreviewHost();
  const spec = PLANT_SPECIES[speciesId];
  if (!host || !spec || !point) return null;

  const seed = opts.seed != null ? opts.seed : plantSeedSeq;
  const growth =
    opts.growth != null
      ? clamp(opts.growth, MIN_GROWTH, MAX_GROWTH)
      : opts.scale != null
        ? scaleToGrowth(spec, opts.scale)
        : liveGrowth;
  const key = `${opts.moveId || 'place'}|${speciesId}|${seed}|${Math.round(growth * 200)}`;

  if (!previewCache || previewCache.key !== key) {
    if (previewCache) {
      host.remove(previewCache.group);
      previewCache.group.userData?.disposeTreeLab?.();
      disposeTree(previewCache.group, { materials: false });
      previewCache = null;
    }
    const mesh = buildPlantMesh(speciesId, { seed, growth, preview: true, onReady: (g) => setShadows(g, 'none') });
    if (!mesh.userData?.treelab) applyPreviewSeeThrough(mesh, opts.opacity ?? 0.68);
    else setShadows(mesh, 'none');
    previewCache = { key, group: mesh };
    host.add(mesh);
  }

  const y = gAt(point.x, point.z);
  previewCache.group.visible = true;
  previewCache.group.position.set(point.x, y, point.z);
  previewCache.group.rotation.y = (rotDeg * Math.PI) / 180;

  const ring = ensurePlantRing();
  if (ring.parent !== host) host.add(ring);
  const h = growthToHeight(spec, growth);
  const r =
    spec.group === 'tree' || spec.group === 'hero'
      ? Math.max(0.75, Math.min(2.6, h * 0.1))
      : spec.group === 'shrub'
        ? 0.9
        : 0.6;
  ring.visible = true;
  ring.position.set(point.x, y + 0.09, point.z);
  ring.scale.setScalar(r);

  if (brushRingLine) brushRingLine.visible = false;
  if (brushRingFill) brushRingFill.visible = false;
  host.visible = true;
  return previewCache.group;
}

// Instant 0 ms rotation without touching geometry or raycasting!
export function rotatePlantPreviewInstant(rotDeg) {
  if (!previewCache?.group) return false;
  previewCache.group.rotation.y = (rotDeg * Math.PI) / 180;
  return true;
}

// Terrain-following green Biome Paintbrush ground ring (0 allocations per move!)
export function updateBrushRing(point, radius = liveBrushRadius) {
  const host = getPreviewHost();
  if (!host || !point) return;
  ensureBrushRings();
  if (brushRingLine.parent !== host) host.add(brushRingLine);
  if (brushRingFill.parent !== host) host.add(brushRingFill);

  const lAttr = brushRingLine.geometry.getAttribute('position');
  const fAttr = brushRingFill.geometry.getAttribute('position');
  const cx = point.x,
    cz = point.z;
  const cy = gAt(cx, cz) + 0.14;
  fAttr.setXYZ(0, cx, cy, cz);

  for (let i = 0; i < BRUSH_RING_SEGS; i++) {
    const a = (i / BRUSH_RING_SEGS) * Math.PI * 2;
    const x = cx + Math.cos(a) * radius;
    const z = cz + Math.sin(a) * radius;
    const y = gAt(x, z) + 0.16;
    lAttr.setXYZ(i, x, y, z);
    fAttr.setXYZ(i + 1, x, y - 0.04, z);
  }
  lAttr.needsUpdate = true;
  fAttr.needsUpdate = true;
  brushRingLine.geometry.computeBoundingSphere();
  brushRingFill.geometry.computeBoundingSphere();

  if (previewCache?.group) previewCache.group.visible = false;
  if (previewRing) previewRing.visible = false;
  brushRingLine.visible = true;
  brushRingFill.visible = true;
  host.visible = true;
}

export function hidePlantPreview() {
  if (previewHost) previewHost.visible = false;
}

export function disposePlantPreview() {
  if (previewCache && previewHost) {
    previewHost.remove(previewCache.group);
    previewCache.group.userData?.disposeTreeLab?.();
    disposeTree(previewCache.group, { materials: false });
    previewCache = null;
  }
  if (previewHost) previewHost.visible = false;
}

function newPlantId() {
  const list = ctx.design.plants || [];
  let k = list.length + 1;
  while (list.some((p) => p.id === 'p' + k)) k++;
  return 'p' + k;
}

const goSee = (p) =>
  !CLASSIC.value && ctx.camera.position.distanceTo(p) > 35 ? ['Look at it', () => lookThere(p)] : null;

export function buildPlacedPlant(rec) {
  const spec = PLANT_SPECIES[rec.species];
  const x = rec.at[0];
  const z = -rec.at[1];
  const y = gAt(x, z);
  const opts =
    rec.growth != null
      ? { seed: rec.seed || 1, growth: rec.growth, worldPos: { x, y, z } }
      : { seed: rec.seed || 1, scale: rec.scale || 1, worldPos: { x, y, z } };
  opts.onReady = () => ctx.sel.plant === rec.id && drawSelection(); // the frame round it, now that it has a size
  const g = buildPlantMesh(rec.species, opts);
  g.position.set(x, y, z);
  g.rotation.y = ((rec.rotDeg || 0) * Math.PI) / 180;
  g.traverse((o) => {
    o.userData.plantId = rec.id;
  });
  g.userData.plantId = rec.id;
  if (spec && rec.growth != null && rec.scale == null) {
    rec.scale = +(growthToHeight(spec, rec.growth) / spec.height).toFixed(2);
  }
  return g;
}

// Backward-compatible preview helper (delegates to cached builder)
export function previewPlantMesh(speciesId, point, rotDeg = 0) {
  const g = buildPlantMesh(speciesId, { seed: plantSeedSeq, growth: liveGrowth });
  g.position.set(point.x, gAt(point.x, point.z), point.z);
  g.rotation.y = (rotDeg * Math.PI) / 180;
  return g;
}

function appendPlacedPlant(rec) {
  const grp = getPlantGroup();
  if (!grp || !PLANT_SPECIES[rec.species]) return null;
  const g = buildPlacedPlant(rec);
  grp.add(g);
  ctx.pickables.push(g);
  return g;
}

export function rebuildPlants() {
  const grp = getPlantGroup();
  if (!grp) return;
  disposeAllTreeLab({ includePreview: false });
  disposeTree(grp, { materials: false });
  grp.clear();
  for (let k = ctx.pickables.length - 1; k >= 0; k--) {
    if (ctx.pickables[k].userData.plantId) ctx.pickables.splice(k, 1);
  }
  const list = ctx.design?.plants || [];
  for (const rec of list) {
    if (!PLANT_SPECIES[rec.species]) continue;
    const g = buildPlacedPlant(rec);
    grp.add(g);
    ctx.pickables.push(g);
  }
  if (ctx.sel.plant && !list.some((p) => p.id === ctx.sel.plant)) ctx.sel.plant = null;
  ctx.mover?.markDirty?.();
}

export function placePlant(
  speciesId,
  point,
  { growth = null, scale = null, rotDeg = null, seed = null, quiet = false } = {},
) {
  const spec = PLANT_SPECIES[speciesId];
  if (!spec) return null;
  const rot = rotDeg == null ? Math.round((camBearing() + ctx.previewRotOffset) % 360) : rotDeg;
  const gVal =
    growth != null ? clamp(growth, MIN_GROWTH, MAX_GROWTH) : scale != null ? scaleToGrowth(spec, scale) : liveGrowth;
  const h = growthToHeight(spec, gVal);
  const sVal = +(h / spec.height).toFixed(2);
  const usedSeed = seed == null ? plantSeedSeq : seed;
  const rec = {
    id: newPlantId(),
    species: speciesId,
    at: D2(point),
    growth: +gVal.toFixed(3),
    scale: sVal,
    rotDeg: ((rot % 360) + 360) % 360,
    seed: usedSeed,
  };
  ctx.design.plants = [...(ctx.design.plants || []), rec];
  appendPlacedPlant(rec);
  ctx.mover?.markDirty?.();
  commit();
  // Advance seed automatically so the next tree planted gets a fresh natural shape!
  if (seed == null) randomizePlantSeed();
  ctx.sel = { trees: [], comp: null, obs: null, course: null, plant: rec.id };
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
  if (!quiet) {
    toast(`Planted ${spec.name} · ${fmt(h, h < 2 ? 2 : 1)} m (${growthStageLabel(spec, gVal)})`, 3200, goSee(point));
  }
  return rec;
}

// ---- Biome Paintbrush Cluster Painting (incremental mesh add, 1 Undo step on pointerup!) ----

function pickWeightedEntry(entries) {
  let total = 0;
  for (const e of entries) total += e.weight;
  let r = Math.random() * total;
  for (const e of entries) {
    r -= e.weight;
    if (r <= 0) return e;
  }
  return entries[entries.length - 1];
}

function insideSiteBounds(x, z) {
  const B = ctx.site?.bounds;
  if (!B) return true;
  return x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1;
}

export function paintBrushCluster(brushId, point, { radius = liveBrushRadius } = {}) {
  const brush = PLANT_BRUSHES[brushId];
  if (!brush || !point) return 0;
  if (!ctx.design.plants) ctx.design.plants = [];
  const existing = ctx.design.plants;
  const siteTrees = ctx.site?.trees ? [...ctx.site.trees.values()] : [];

  const area = Math.PI * radius * radius;
  const attempts = clamp(Math.round(area / (brush.densityDiv || 20)) * 2, 6, 42);
  const maxAdd = clamp(Math.round(area / ((brush.densityDiv || 20) * 1.45)), 3, 18);
  let added = 0;

  for (let a = 0; a < attempts && added < maxAdd; a++) {
    const entry = pickWeightedEntry(brush.entries);
    const spec = PLANT_SPECIES[entry.id];
    if (!spec) continue;
    const rad = radius * Math.sqrt(Math.random());
    const theta = Math.random() * Math.PI * 2;
    const wx = point.x + Math.cos(theta) * rad;
    const wz = point.z + Math.sin(theta) * rad;
    if (!insideSiteBounds(wx, wz)) continue;

    const [gLo, gHi] = entry.growth || [0.42, 0.9];
    const gVal = clamp(gLo + Math.random() * (gHi - gLo), MIN_GROWTH, MAX_GROWTH);
    const isTree = spec.group === 'tree';
    const minSpace = (entry.space || (isTree ? 5.2 : 1.3)) * (0.72 + 0.38 * gVal);

    // Avoid stacking on scanned site tree trunks
    if (isTree) {
      let hitScan = false;
      for (const t of siteTrees) {
        if (Math.hypot(t.pos.x - wx, t.pos.z - wz) < 2.4) {
          hitScan = true;
          break;
        }
      }
      if (hitScan) continue;
    }

    // Smart botanical spacing: trees clear trees widely; understory ferns/shrubs can tuck under tree canopies!
    let tooClose = false;
    for (const p of existing) {
      const px = p.at[0],
        pz = -p.at[1];
      const d = Math.hypot(px - wx, pz - wz);
      const otherSpec = PLANT_SPECIES[p.species];
      const otherTree = otherSpec?.group === 'tree';
      let req;
      if (isTree && otherTree) {
        req = minSpace;
      } else if (isTree || otherTree) {
        // Shrub/fern/flower near a tree trunk: clear trunk base (~1.35 m) without blocking canopy understory
        req = 1.35;
      } else {
        req = minSpace;
      }
      if (d < req) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const h = growthToHeight(spec, gVal);
    const rec = {
      id: newPlantId(),
      species: spec.id,
      at: [+wx.toFixed(2), +(-wz).toFixed(2)],
      growth: +gVal.toFixed(3),
      scale: +(h / spec.height).toFixed(2),
      rotDeg: Math.floor(Math.random() * 360),
      seed: Math.floor(Math.random() * 900000) + 100,
    };
    existing.push(rec);
    appendPlacedPlant(rec);
    added++;
  }
  return added;
}

export function finishBrushStroke(brushId, totalAdded) {
  if (!totalAdded) return;
  const brush = PLANT_BRUSHES[brushId];
  ctx.mover?.markDirty?.();
  commit();
  toast(`Painted ${totalAdded} ${brush ? brush.name : 'biome'} plant${totalAdded === 1 ? '' : 's'}`, 2600);
}

// ---- Selected Plant Inspector Panel ----

export function renderPlantTab(body, rec) {
  const spec = PLANT_SPECIES[rec.species];
  if (!spec) return;
  const curGrowth = rec.growth != null ? rec.growth : scaleToGrowth(spec, rec.scale || 1);
  const curH = growthToHeight(spec, curGrowth);
  const curStage = growthStageLabel(spec, curGrowth);

  body.innerHTML = `<h2>${esc(spec.name)}</h2>
    <div class="dim"><i>${esc(spec.latin)}</i> · ${esc(rec.id)} · at ${rec.at.map((v) => fmt(v, 1)).join(', ')} m</div>
    <p class="dim" style="margin:.45rem 0 .6rem">${esc(spec.desc)}</p>
    <div id="plctls">
      <div class="ctl"><span>Growth</span><input type="range" data-k="growth" min="${MIN_GROWTH}" max="${MAX_GROWTH}" step="0.01" value="${curGrowth}"><span data-v="growth">${fmt(curH, curH < 2 ? 2 : 1)} m</span></div>
      <div class="ctl"><span>Stage</span><span class="dim" data-v="stage" style="grid-column:2 / -1">${esc(curStage)} (${fmt(spec.minHeight, spec.minHeight < 2 ? 1 : 0)} to ${fmt(spec.maxHeight, spec.maxHeight < 2 ? 1 : 0)} m)</span></div>
      <div class="ctl"><span>Turn</span><input type="range" data-k="rotDeg" min="0" max="355" step="5" value="${rec.rotDeg || 0}"><span data-v="rotDeg">${Math.round(rec.rotDeg || 0)}°</span></div>
    </div>
    <div class="row" style="margin-top:.6rem">
      <button id="plVar">Randomize</button>
      <button id="plMove">Move</button>
      <button id="plDup">Copy</button>
      <button id="plDel" style="color:var(--bad)">Delete</button>
    </div>`;

  const live = () => {
    rebuildPlants();
    drawSelection();
  };
  for (const inp of body.querySelectorAll('#plctls [data-k]')) {
    const k = inp.dataset.k;
    inp.oninput = () => {
      const val = +inp.value;
      if (k === 'growth') {
        rec.growth = +val.toFixed(3);
        const h = growthToHeight(spec, rec.growth);
        rec.scale = +(h / spec.height).toFixed(2);
        const out = body.querySelector('[data-v="growth"]');
        if (out) out.textContent = `${fmt(h, h < 2 ? 2 : 1)} m`;
        const st = body.querySelector('[data-v="stage"]');
        if (st)
          st.textContent = `${growthStageLabel(spec, rec.growth)} (${fmt(spec.minHeight, spec.minHeight < 2 ? 1 : 0)} to ${fmt(spec.maxHeight, spec.maxHeight < 2 ? 1 : 0)} m)`;
      } else {
        rec[k] = val;
        const out = body.querySelector(`[data-v="${k}"]`);
        if (out) out.textContent = `${Math.round(rec.rotDeg)}°`;
      }
      live();
    };
    inp.onchange = () => {
      live();
      commit();
    };
  }
  $('plVar').onclick = () => {
    rec.seed = (((rec.seed || 1) * 1103515245 + 12345 + Math.floor(Math.random() * 9999)) % 900000) + 100;
    live();
    commit();
  };
  $('plMove').onclick = () => {
    disarm();
    ctx.plantMove = rec.id;
    showHint(`Click terrain to move ${spec.name} · Esc cancels`);
  };
  $('plDup').onclick = () => {
    placePlant(rec.species, new THREE.Vector3(rec.at[0] + (spec.group === 'tree' ? 5 : 1.6), 0, -rec.at[1]), {
      growth: rec.growth != null ? rec.growth : scaleToGrowth(spec, rec.scale || 1),
      rotDeg: (rec.rotDeg + 47) % 360,
    });
  };
  $('plDel').onclick = () => {
    ctx.design.plants = (ctx.design.plants || []).filter((p) => p.id !== rec.id);
    ctx.sel.plant = null;
    rebuildPlants();
    commit();
    drawSelection();
    renderPanel();
    toast(`Removed ${spec.name}`);
  };
}
