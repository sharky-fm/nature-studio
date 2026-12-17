// Nature Studio integration bridge for Tree Lab (https://patch.gg/blendi/tree-lab).
// Code & shaders: MIT License (Copyright (c) 2026 Blendi / @blendi).
// Original botanical artwork & textures: CC BY 4.0 ("Tree Lab by Blendi (@blendi) · CC BY 4.0").
//
// This file is only the door: the season, the list of what stands, what runs per frame. What grows and dresses a tree (some
// 70 modules, 13 MB of pictures) is in specimen.js and is fetched when the first of these trees is asked for, never at the
// start of the app. Until it is there the tree is an empty group that fills itself.
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { onFrame, ORDER } from '../../loop.js';

export const TREELAB_SEASONS = ['spring', 'summer', 'autumn', 'winter'];

// Mapping from Nature Studio Plant Studio species IDs to Tree Lab species IDs + natural height ceilings
export const TREELAB_MAP = {
  tl_maple: { tlId: 'maple', defaultSeason: 'autumn', refH: 4.6 },
  tl_sakura: { tlId: 'sakura', defaultSeason: 'spring', refH: 9.0 },
  tl_willow: { tlId: 'willow', defaultSeason: 'summer', refH: 13.5 },
  tl_pine: { tlId: 'pine', defaultSeason: 'summer', refH: 12.0 },
  tl_sequoia: { tlId: 'sequoia', defaultSeason: 'summer', refH: 38.0 },
  tl_banyan: { tlId: 'banyan', defaultSeason: 'summer', refH: 16.0 },
  tl_baobab: { tlId: 'baobab', defaultSeason: 'summer', refH: 18.0 },
  tl_dragon: { tlId: 'dragon', defaultSeason: 'summer', refH: 7.5 },
};

export function isTreeLabSpecies(speciesId) {
  return Object.hasOwn(TREELAB_MAP, speciesId);
}

let currentSeason = 'auto'; // 'auto' uses each species' signature season (autumn maple, spring sakura, summer others)
const activeSurfaces = new Set();
const sunDir = new THREE.Vector3(-0.48, 0.56, -0.67).normalize();
let elapsed = 0;
let loopHooked = false;

export function getTreeLabSeason() {
  return currentSeason;
}

export function setTreeLabSeason(season) {
  if (season !== 'auto' && !TREELAB_SEASONS.includes(season)) return;
  currentSeason = season;
  for (const entry of activeSurfaces) {
    const resolved = season === 'auto' ? entry.defaultSeason : season;
    entry.surface.update(elapsed, {
      season: resolved,
      snow: resolved === 'winter' ? 0.65 : 0,
      wind: 0.34,
      sunDirection: sunDir,
      camera: ctx.camera || undefined,
    });
  }
}

function ensureLoop() {
  if (loopHooked || typeof window === 'undefined') return;
  loopHooked = true;
  onFrame(
    'treelab',
    (dt) => {
      if (!activeSurfaces.size) return;
      elapsed += Math.min(dt, 0.05);
      // Sync sun direction with Nature Studio's active directional light
      if (ctx.sunLight?.position && ctx.sunLight.position.lengthSq() > 1e-4) {
        sunDir.copy(ctx.sunLight.position).normalize();
      }
      for (const entry of activeSurfaces) {
        if (entry.disposed) {
          activeSurfaces.delete(entry);
          continue;
        }
        // Auto-prune if removed from scene graph and not a cached preview
        if (!entry.isPreview && !entry.group.parent) {
          disposeEntry(entry);
          continue;
        }
        if (!entry.group.visible) continue;
        const resolved = currentSeason === 'auto' ? entry.defaultSeason : currentSeason;
        entry.surface.update(elapsed, {
          season: resolved,
          snow: resolved === 'winter' ? 0.65 : 0,
          wind: 0.34,
          sunDirection: sunDir,
          camera: ctx.camera || undefined,
        });
      }
    },
    ORDER.world + 2,
  );
}

function disposeEntry(entry) {
  if (entry.disposed) return;
  entry.disposed = true;
  activeSurfaces.delete(entry);
  try {
    entry.surface.dispose();
  } catch {}
  try {
    entry.tree.geometry.dispose();
  } catch {}
}

/**
 * Dispose all currently mounted Tree Lab surfaces (e.g. when switching sites or clearing placed flora).
 */
export function disposeAllTreeLab({ includePreview = false } = {}) {
  for (const entry of [...activeSurfaces]) {
    if (!includePreview && entry.isPreview) continue;
    disposeEntry(entry);
  }
}

let grow = null, // buildSpecimen of specimen.js, once it is there
  asked = null;
const fetchSpecimen = () =>
  (asked ||= import('./specimen.js').then(
    (m) => (grow = m.buildSpecimen),
    (e) => {
      asked = null;
      throw e;
    },
  ));

/**
 * One Tree Lab tree as a group: { seed, growth 0.15..1, targetHeight m, preview, worldPos }, or null for a species it does not have.
 * The very first one is still empty when it comes back; onReady(group) is called when it has grown.
 */
export function buildTreeLabMesh(speciesId, { onReady = null, ...o } = {}) {
  const cfg = TREELAB_MAP[speciesId];
  if (!cfg) return null;
  const wrapper = new THREE.Group();
  wrapper.name = `treelab-${cfg.tlId}`;
  wrapper.userData.treelab = true;
  wrapper.userData.treelabId = cfg.tlId;
  let entry = null,
    gone = false;
  wrapper.userData.disposeTreeLab = () => {
    gone = true;
    if (entry) disposeEntry(entry);
  };
  const fill = () => {
    let placed = 0;
    for (const e of activeSurfaces) if (!e.isPreview && !e.disposed) placed++;
    if (ctx.sunLight?.position && ctx.sunLight.position.lengthSq() > 1e-4) {
      sunDir.copy(ctx.sunLight.position).normalize();
    }
    entry = grow(wrapper, cfg, o, { season: currentSeason, placed, sunDir, elapsed });
    activeSurfaces.add(entry);
    ensureLoop();
  };
  if (grow) fill();
  else
    fetchSpecimen()
      .then(() => {
        if (gone || (!o.preview && !wrapper.parent)) return; // taken away again before it had grown
        fill();
        onReady?.(wrapper);
      })
      .catch((e) => console.warn('Tree Lab could not be loaded', e));
  return wrapper;
}
