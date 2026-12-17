import { ramify } from './growth/ramify.js';
import { sampleBranches } from './growth/pose.js';
import { adaptCrown } from './growth/crown.js';
import * as THREE from 'three';
import { planBed, attachBed } from './growth/foot.js';
import { GARDEN_MAPLE } from './growth/maple-ancient.js';
import { Plant, develop } from './growth/core.js';
import { maple, banyan, baobab, pine, willow, limb, juvenile } from './growth/habits.js';
import { sequoia } from './growth/sequoia.js';
import { sakura, SAKURA } from './growth/sakura.js';
import { dragon, DRAGON, resinStudy } from './growth/dragon.js';
import { dragonTips } from './growth/dragon-cycle.js';
import { woodGeometry } from './growth/wood.js';
import { appendRegrowth } from './growth/regrow.js';
export { createRegrowthRig, regrowthCandidates } from './growth/regrow.js';
export { seasonFrame } from './growth/phenology.js';

// Representative mature specimens in metres. Years sets the timeline for
// the individual specimen. Reference dimensions precede seed and site effects.
export const SPECIES = [
  { id: 'maple', name: 'Laceleaf maple', latin: 'Acer palmatum Dissectum Group', origin: 'Japan', height: 4.5, width: 8, years: 110, alternateSeed: GARDEN_MAPLE },
  { id: 'banyan', name: 'Bengal banyan', latin: 'Ficus benghalensis', origin: 'Indian subcontinent', height: 18, width: 38, years: 250 },
  { id: 'sequoia', name: 'Giant sequoia', latin: 'Sequoiadendron giganteum', origin: 'Sierra Nevada, California', height: 79, width: 24, years: 2200 },
  { id: 'baobab', name: 'African baobab', latin: 'Adansonia digitata', origin: 'Sub-Saharan Africa', height: 24, width: 26, years: 1200 },
  { id: 'pine', name: 'Japanese black pine', latin: 'Pinus thunbergii', origin: 'Japan and Korea', height: 12, width: 16, years: 200 },
  { id: 'willow', name: 'Weeping willow', latin: 'Salix babylonica', origin: 'Northern China', height: 14, width: 18, years: 80 },
  SAKURA,
  DRAGON,
];
const habits = { maple, banyan, sequoia, baobab, pine, willow, sakura, dragon };

// Playback needs the original unbent framework to place its temporary buds.
// Building the skeleton alone avoids a second high-detail mesh.
export function axisModel(meta, options) {
  const model = new Plant(meta, options);
  habits[meta.id](model);
  if (!options.grove) ramify(model, limb);
  adaptCrown(model, options);
  return model;
}

/**
 * Generate one local-space tree. Age is a fraction of the specimen timeline.
 * LOD 0 is for close inspection, 1 for interactive previews, 2 for groves.
 * compactWood on LOD 1 reduces bark triangles on nearby grove companions.
 * The stored skeleton and leaf sites are unchanged. Reported bounds describe
 * the drawn wood and can vary slightly with tessellation.
 * A branch ID is retained across age, LOD, cuts and bends for the same seed.
 * Hit testing: geometry.attributes.branchId.getX(intersection.face.a).
 * Call geometry.dispose() when replacing the tree. No shared mutable state.
 *
 * @param {object} [options]
 * @param {string} [options.species='maple'] ID from SPECIES
 * @param {number} [options.seed=42]
 * @param {number} [options.age=1] Fraction of the specimen's timeline
 * @param {0|1|2} [options.lod=0]
 * @param {boolean} [options.compactWood=false]
 * @param {number} [options.wind=0] Long-term lean, -1 to 1
 * @param {number} [options.light=0] Direction toward more light, -1 to 1
 * @param {number} [options.competition=0] Neighbouring crown, -1 left to 1 right
 * @param {number} [options.moisture=0.7] Water availability, 0 to 1
 * @param {{id:number,t:number}[]} [options.regrowth] Recovery progress on maple cuts
 * @param {number[]} [options.pruned] Severed branch IDs
 * @param {{id:number,x:number,y:number,z:number}[]} [options.bends] Tip offsets in metres
 * @param {{x:number,y:number,z:number,radius:number}[]} [options.obstacles] Local spheres
 * @param {THREE.BufferGeometry} [options.obstacleGeometry] Unit training stone for root contact
 * @param {(x:number, z:number) => number} [options.ground] Local ground height
 */
export function generateTree(options = {}) {
  const meta = SPECIES.find(s => s.id === options.species) ?? SPECIES[0];
  const model = axisModel(meta, options);
  if (meta.id !== 'dragon' && model.development < .986) juvenile(model, true);
  const rootPlan = planBed(model, options);
  const adult = model.age === 1 ? model :
    Object.assign(Object.create(model), { age: 1, development: 1 });
  const mature = develop(adult, options, model.age === 1);
  const { branches, shoots } = model.age === 1 ? mature :
    sampleBranches(model, options, mature.branches);
  attachBed(model,rootPlan,branches);
  if (meta.id === 'dragon') dragonTips(branches, shoots, model);
  const finish = meta.id === 'maple' && options.regrowth?.length
    ? appendRegrowth(model, branches, shoots, options) : null;
  const geometry = woodGeometry(branches, model, options);
  finish?.(geometry);
  const bounds = geometry.boundingBox ?? new THREE.Box3().setFromBufferAttribute(geometry.attributes.position);
  const { seed, age, lod } = model;
  return {
    species: meta.id, meta, seed, age, lod, geometry, branches, shoots, bounds, rootPlan, crown: model.crown,
    ...(model.inGrove ? { biome: model.biome, groveIndex: model.groveIndex } : {}),
    ...(model.gardenMaple ? { ancient: true } : {}),
    ...(model.wound ? { resin: resinStudy(geometry) } : {}),
    height: bounds.max.y,
    width: Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z),
  };
}
