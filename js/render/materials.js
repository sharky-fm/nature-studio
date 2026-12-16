// Every material of the app comes from here, by the name of the role it plays.
//
//   mat('wood')                          the shared wood material: the same object every time
//   mat('ring', { color: 0x3fe0c5 })     shared too: one object per role and set of plain values
//   newMat('label', { map: texture })    your own copy: for a texture, or when you will change it later
//   defineMaterial('water', { ... })     a new role, registered from the module that owns it
//
// Shared materials live as long as the page; js/render/dispose.js leaves them alone and frees your own copies.
// Never change a shared material in place (colour, opacity, map): everything else with that role changes too.
//
// A recipe is { type, kind, shadow, ...three.js parameters }:
//   type    'lambert' | 'standard' | 'basic' | 'line' | 'dashed' | 'points' | 'sprite' | 'shader' | 'depth'
//   kind    'world'    a thing in the landscape: lit, fogged, graded
//           'overlay'  a handle or read-out (label, ring, arc, gate): should keep the colour it was authored in
//           'data'     the LiDAR point cloud
//           'sky', 'helper'
//   shadow  what js/render/shadows.js sets on meshes with it: 'both' | 'cast' | 'receive' | 'none'
//           (left out: 'both' for opaque lit materials, 'none' for the rest)
//
// In the default look two roles carry pictures and are shared by everything that grows (js/render/look-materials.js has
// the vertex attributes they read): 'bark' (trunks, limbs, twigs) and 'leaf' (leaf cards). ?classic=1 has no 'leaf'.
// The role, kind and shadow are on the material as userData.role / .kind / .shadow.
import * as THREE from 'three';
import { copyShaderHooks } from './hooks.js';

const TYPES = {
  lambert: THREE.MeshLambertMaterial,
  standard: THREE.MeshStandardMaterial,
  basic: THREE.MeshBasicMaterial,
  line: THREE.LineBasicMaterial,
  dashed: THREE.LineDashedMaterial,
  points: THREE.PointsMaterial,
  sprite: THREE.SpriteMaterial,
  shader: THREE.ShaderMaterial,
  depth: THREE.MeshDepthMaterial,
};
const both = THREE.DoubleSide;
const world = (type, params) => ({ type, kind: 'world', ...params });
const overlay = (type, params) => ({ type, kind: 'overlay', ...params });

const RECIPES = {
  // the ground (one copy per site: it carries the site's photo)
  terrain: world('lambert', { vertexColors: true }),
  terrainPhoto: world('lambert', {}),
  // trees and ground cover
  bark: world('lambert', { vertexColors: true }), // trunks and limbs (colours per vertex: scanned, guessed, bark)
  grass: world('lambert', { vertexColors: true, side: both, shadow: 'receive' }),
  fern: world('lambert', { vertexColors: true, side: both, shadow: 'receive' }),
  stone: world('lambert', { color: 0x7d8076, flatShading: true, shadow: 'receive' }),
  // placed structures
  wood: world('lambert', { color: 0xc49460 }),
  woodDark: world('lambert', { color: 0x7a5232 }),
  wall: world('lambert', { color: 0xa57a52 }),
  roof: world('lambert', { color: 0x55443a, side: both }),
  window: world('basic', { color: 0xffc46b }),
  fabric: world('lambert', { color: 0xd8573e, side: both }), // hammock
  ledge: world('lambert', { color: 0x3b5d8f, side: both }), // portaledge bed
  sling: world('lambert', { color: 0x3c8f8a }), // straps round a trunk or limb
  steel: world('lambert', { color: 0xb8c0c8 }),
  rope: world('line', { color: 0xf2e2c4 }),
  net: world('line', { color: 0x9fe0d0 }),
  woodLine: world('line', { color: 0x7a5232 }), // rail tops and knee braces, drawn as lines
  steelLine: world('line', { color: 0xb8c0c8 }), // portaledge frame
  skin: world('lambert', { color: 0xf0c8a0 }), // the head of the swing's rider
  // props: parkour obstacles and the course
  log: world('lambert', { color: 0x6b4f37 }),
  logDark: world('lambert', { color: 0x4f3a28 }),
  endGrain: world('lambert', { color: 0xcfa977 }),
  rock: world('lambert', { color: 0x8b8a80, flatShading: true }),
  moss: world('lambert', { color: 0x5f7a3a, flatShading: true }),
  bush: world('lambert', { color: 0x5f8f3a }), // the tufts on a low branch (js/parkour.js)
  gatePost: world('lambert', { color: 0xdddddd }),
  gateBanner: overlay('basic', { side: both }),
  gateRing: overlay('basic', { color: 0xffb547 }),
  startPad: overlay('basic', { color: 0x47c96b, transparent: true, opacity: 0.75, depthWrite: false }),
  startArrow: overlay('basic', { color: 0xeaffe8 }),
  finishGlow: overlay('basic', { color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false }),
  // handles and read-outs
  ghost: overlay('basic', { color: 0xef6f5e, transparent: true, opacity: 0.35, depthWrite: false }), // an item that does not fit
  label: overlay('sprite', { depthTest: false }),
  hammockLine: overlay('line', { color: 0x3fe0c5 }),
  beam: overlay('line', { color: 0xe3b341 }),
  dashed: overlay('dashed', { color: 0x3fe0c5, dashSize: 0.4, gapSize: 0.3 }),
  ring: overlay('basic', { color: 0x3fe0c5 }), // seen only where nothing is in front of it
  ringOnTop: overlay('basic', { color: 0x3fe0c5, depthTest: false }),
  spot: overlay('basic', { color: 0x46e4ca, side: both, transparent: true, opacity: 0.85, depthTest: false }), // flat rings on the ground
  hoverRing: overlay('basic', { color: 0x46e4ca, transparent: true, opacity: 0.9, depthTest: false }),
  hoverSpan: overlay('dashed', { color: 0x46e4ca, dashSize: 0.5, gapSize: 0.3 }),
  halo: overlay('basic', { transparent: true, opacity: 0.6, depthTest: false }), // load colour at an attachment
  arc: overlay('basic', { color: 0xffd27a }), // swing arcs and flight, as thin tubes
  rider: overlay('line', { color: 0x4fa3e0 }),
  pick: { type: 'basic', kind: 'helper', visible: false }, // invisible pick cylinders round the trees
  // the LiDAR cloud and the sky
  cloud: {
    type: 'points',
    kind: 'data',
    size: 1.2,
    vertexColors: true,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  },
  sky: { type: 'shader', kind: 'sky', side: THREE.BackSide, depthWrite: false, fog: false },
  treeShadow: { type: 'depth', kind: 'helper', depthPacking: THREE.RGBADepthPacking }, // what trees write into a shadow map
};

// The default look (js/render/look-materials.js) gives roles another recipe, once, before the first material is made;
// finish(material) runs on every material of that role (its shader hooks). ?classic=1 does not, so it keeps the table above.
const finishers = new Map();
export function restyle(role, recipe, finish = null) {
  const { type = recipe.type, kind, shadow } = RECIPES[role] || {};
  RECIPES[role] = { type, kind: kind || 'world', ...(shadow ? { shadow } : {}), ...recipe };
  if (finish) finishers.set(role, finish);
}
export const recipeOf = (role) => RECIPES[role];
export const roles = () => Object.keys(RECIPES);

const shared = new Map(); // role, or role + its plain values → material
const sharedSet = new WeakSet();
const listeners = [];
let look = null;

export function defineMaterial(role, recipe) {
  if (RECIPES[role]) throw new Error(`materials: the role "${role}" exists already`);
  if (!TYPES[recipe.type]) throw new Error(`materials: "${role}" has an unknown type "${recipe.type}"`);
  RECIPES[role] = { kind: 'world', ...recipe };
}

export function newMat(role, overrides = {}) {
  const recipe = RECIPES[role];
  if (!recipe) throw new Error(`materials: no role "${role}" (see js/render/materials.js, or defineMaterial)`);
  const { type, kind, shadow, ...params } = recipe;
  let m = new TYPES[type]({ ...params, ...overrides });
  Object.assign(m.userData, { role, kind }, shadow ? { shadow } : {});
  if (look) m = look(m, role) || m;
  finishers.get(role)?.(m);
  for (const fn of listeners) fn(m, role);
  return m;
}

export function mat(role, overrides = null) {
  const key = overrides ? role + JSON.stringify(overrides) : role;
  let m = shared.get(key);
  if (!m) {
    m = newMat(role, overrides || {});
    shared.set(key, m);
    sharedSet.add(m);
  }
  return m;
}

// Three.js draws opaque things in the order their materials were MADE, and where two surfaces come out at the same depth
// (common far away) the one drawn last wins. So what stands on the ground is made here, at start, before the ground of
// any site. Anything not in this list is made at its first use, and so drawn after the ground.
const BEFORE_GROUND = [
  'log',
  'logDark',
  'endGrain',
  'rock',
  'moss',
  'bush',
  'bark',
  'wood',
  'woodDark',
  'fabric',
  'ledge',
  'roof',
  'wall',
  'window',
  'sling',
  'steel',
  'rope',
  'net',
  'rider',
];
export function createMaterials() {
  for (const role of BEFORE_GROUND) mat(role);
}

export const isShared = (m) => sharedSet.has(m);

// A look changes what the factory hands out: fn(material, role) returns the material to use instead (or nothing to
// keep it). Install it once, at start, before anything is built; shared materials made earlier are passed through it,
// but a mesh that already holds one keeps it.
export function setLook(fn) {
  look = fn;
  for (const [key, m] of shared) {
    const n = fn(m, m.userData.role) || m;
    if (n !== m) {
      shared.set(key, n);
      sharedSet.add(n);
    }
  }
}

// fn(material, role) for every shared material there is and for every material made from now on: for a feature that
// must know them all (a hook on everything lit, cascaded shadow maps, quality tiers).
export function onMaterial(fn) {
  for (const m of shared.values()) fn(m, m.userData.role);
  listeners.push(fn);
}

// The same surface as a MeshStandardMaterial, with its role and its shader hooks. `m` itself is not changed.
export function toStandard(m, roughness) {
  const s = new THREE.MeshStandardMaterial({
    color: m.color,
    map: m.map,
    vertexColors: m.vertexColors,
    side: m.side,
    flatShading: m.flatShading,
    transparent: m.transparent,
    opacity: m.opacity,
    depthWrite: m.depthWrite,
    depthTest: m.depthTest,
    roughness,
    metalness: 0,
  });
  s.name = m.name;
  s.visible = m.visible;
  Object.assign(s.userData, m.userData);
  if (isShared(m)) sharedSet.add(s);
  return copyShaderHooks(m, s);
}
