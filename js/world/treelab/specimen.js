// The heavy half of Tree Lab in Nature Studio: grows one tree and dresses it. Only loaded by index.js, when the first one is asked for.
// Code & shaders: MIT License (Copyright (c) 2026 Blendi / @blendi).
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { generateTree } from './growth.js';
import { createTreeSurface } from './surface.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/**
 * Fill `wrapper` with a showcase Tree Lab 3D specimen for Nature Studio's Plant Studio. Returns what index.js keeps of it.
 * - Uses true botanical growth age from `growth` (0.15 sapling .. 1.0 mature giant)
 * - Uses LOD 1 for snappy hover previews and LOD 0 (with 3D branch moss tufts) for hero placements
 * - Automatically hugs Nature Studio's local terrain slope when `worldPos` is supplied
 */
export function buildSpecimen(
  wrapper,
  cfg,
  { seed = 42, growth = 0.72, targetHeight = null, preview = false, worldPos = null },
  { season, placed, sunDir, elapsed },
) {
  const g = clamp(Number.isFinite(growth) ? growth : 0.72, 0.15, 1.0);
  // Map growth [0.15..1.0] to Tree Lab biological age [0.22..1.0] so saplings have real juvenile form
  const age = clamp(0.18 + g * 0.82, 0.22, 1.0);

  // Keep FPS smooth if user places a big grove: first 12 placed heroes get full LOD 0 (3D moss + ultra bark),
  // hover previews and large groves use LOD 1 (still full curved bark + backlit leaf sprays + wind!)
  const lod = preview || placed >= 12 ? 1 : 0;

  // Optional local terrain callback so Tree Lab's buttress roots hug slopes cleanly!
  let groundFn = null;
  if (worldPos && ctx.site?.groundAtWorld) {
    const wx = worldPos.x,
      wz = worldPos.z,
      wy = worldPos.y;
    const gAt = ctx.site.groundAtWorld;
    groundFn = (lx, lz) => {
      const y = gAt(wx + lx, wz + lz);
      return Number.isFinite(y) ? clamp(y - wy, -3.5, 3.5) : 0;
    };
  }

  const tree = generateTree({
    species: cfg.tlId,
    seed: Math.abs(Math.floor(seed)) || 42,
    age,
    lod,
    compactWood: lod >= 1,
    moisture: 0.74,
    ...(groundFn ? { ground: groundFn } : {}),
  });

  const resolvedSeason = season === 'auto' ? cfg.defaultSeason : season;
  const surface = createTreeSurface(tree, {
    lod,
    season: resolvedSeason,
    moisture: 0.74,
    snow: resolvedSeason === 'winter' ? 0.65 : 0,
    renderer: ctx.renderer || undefined,
  });

  // Scale cleanly to targetHeight when specified (keeping realistic botanical proportions within species cap)
  const inner = surface.group;
  if (targetHeight && tree.height > 0.2) {
    const s = clamp(targetHeight / tree.height, 0.35, 1.65);
    inner.scale.setScalar(s);
  }
  wrapper.add(inner);

  // Initial shader sync so first frame is lit & colored immediately
  surface.update(elapsed, {
    season: resolvedSeason,
    snow: resolvedSeason === 'winter' ? 0.65 : 0,
    wind: 0.34,
    sunDirection: sunDir,
    camera: ctx.camera || undefined,
  });

  wrapper.userData.treelabHeight = tree.height * inner.scale.y;
  return { group: wrapper, tree, surface, defaultSeason: cfg.defaultSeason, isPreview: !!preview, disposed: false };
}
