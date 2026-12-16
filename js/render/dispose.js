// Freeing GPU memory. Three.js frees nothing by itself: geometries, materials and textures stay on the card until
// dispose() is called on each.
import { isShared } from './materials.js';

const TEXTURE_SLOTS = [
  'map',
  'alphaMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
];

// A material that belongs to one object, with its textures. Shared ones (js/render/materials.js) are left alone, and
// so is a texture marked texture.userData.shared = true.
export function disposeMaterial(m) {
  if (!m || isShared(m)) return;
  for (const slot of TEXTURE_SLOTS) if (m[slot] && !m[slot].userData.shared) m[slot].dispose();
  m.dispose();
}

// Everything under `root` as it is now: geometries always, materials and their textures too unless { materials: false }.
// A material that is kept aside and not showing (js/world/terrain.js has one) is not found here: free it yourself.
// Use materials: false for small things that are rebuilt all the time (a ring that follows the pointer): freeing the
// last material of a kind also drops its compiled program, and the next one would have to be compiled again.
export function disposeTree(root, { materials = true } = {}) {
  if (!root) return;
  root.traverse((o) => {
    if (!o.isSprite) o.geometry?.dispose?.(); // all sprites share one geometry inside three.js
    if (o.isInstancedMesh) o.dispose();
    const own = o.isSprite || materials ? [].concat(o.material || []) : []; // a label's texture is its own in any case
    for (const m of own) disposeMaterial(m);
  });
}
