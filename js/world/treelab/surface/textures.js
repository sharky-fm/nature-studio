import { acquire, loads, mapleSpray, willowSpray } from './sprays.js'
export { releaseTreeTextures } from './sprays.js'

// Pigment density, vascular relief, necrotic spots and silhouette. Both plates
// start at the petiole, centered on u=.5. The distant plate represents a spray.
const plates = {
  sakura: [
    new URL('./maps/sakura.png.webp', import.meta.url).href,
    new URL('./maps/sakura-spray.png.webp', import.meta.url).href,
  ],
  maple: [
    new URL('./maps/maple.png.webp', import.meta.url).href,
    mapleSpray,
  ],
  pine: [
    new URL('./maps/pine.png.webp', import.meta.url).href,
    new URL('./maps/pine-spray.png.webp', import.meta.url).href,
  ],
  sequoia: [
    new URL('./maps/sequoia.png.webp', import.meta.url).href,
    new URL('./maps/sequoia-spray.png.webp', import.meta.url).href,
  ],
  banyan: [
    new URL('./maps/banyan.png.webp', import.meta.url).href,
    new URL('./maps/banyan-spray.png.webp', import.meta.url).href,
  ],
  baobab: [
    new URL('./maps/baobab.png.webp', import.meta.url).href,
    new URL('./maps/baobab-spray.png.webp', import.meta.url).href,
  ],
  willow: [
    new URL('./maps/willow.png.webp', import.meta.url).href,
    willowSpray,
  ],
}

const surfaceMaps = new WeakMap()
export function trackSurfaceMaps(material, ...maps) {
  surfaceMaps.set(material, maps)
}

export async function materialReady(parts) {
  const pending = []
  for (const { material } of parts) {
    const extra = surfaceMaps.get(material) || []
    for (const tex of [material.map, material.normalMap, material.roughnessMap, ...extra]) {
      if (loads.has(tex)) pending.push(loads.get(tex))
    }
  }
  return (await Promise.all(pending)).every(Boolean)
}

export function getLeafTexture(species = 'maple', lod = 0) {
  if (species === 'dragon')
    return acquire(new URL('./maps/dragon-blade.png.webp', import.meta.url).href, false, true, 'dragon-blade.png')
  const kind = Object.hasOwn(plates, species) ? species : 'maple'
  return acquire(plates[kind][lod >= 2 ? 1 : 0], false, false, kind + (lod >= 2 ? '-spray.png' : '.png'))
}

export function canopyPlate(species, lod) {
  if (species === 'banyan' && lod >= 2)
    return acquire(new URL('./maps/banyan-branch.png.webp', import.meta.url).href, false, false, 'banyan-branch.png')
  if (species === 'banyan')
    return acquire(new URL('./maps/banyan-crown.png.webp', import.meta.url).href, false, false, 'banyan-crown.png')
  if (species === 'willow' && lod < 2)
    return acquire(new URL('./maps/salix.png.webp', import.meta.url).href, false, false, 'salix.png')
  if (species === 'pine' && lod >= 2)
    return acquire(new URL('./maps/fascicles.png.webp', import.meta.url).href, false, false, 'fascicles.png')
  // A hanging branch in the garden subtends a much larger angle than
  // the shelterbelt trees. Resolve the fine lateral twigs for this plate.
  if (species === 'willow' && lod >= 2)
    return acquire(new URL('./maps/cascade.png.webp', import.meta.url).href, false, false, 'cascade.png')
  if (species === 'maple' && lod >= 2)
    return acquire(new URL('./maps/lace-spray.png.webp', import.meta.url).href, false, false, 'lace-spray.png')
  // Each redwood crown quad spans a branch of small, imbricate shoots.
  // Its macro fascicle still reads the original seven-pixel tissue swatch.
  if (species === 'sequoia' && lod < 2)
    return acquire(new URL('./maps/sequoia-crown.png.webp', import.meta.url).href, false, false, 'sequoia-crown.png')
  if (species === 'maple' && lod < 2) {
    const crown = acquire(new URL('./maps/maple-crown.png.webp', import.meta.url).href, false, false, 'maple-crown.png')
    // The tight spray envelopes and a modest mip bias retain leaf edges.
    // Trilinear samples cost much less at the oblique angles under a crown.
    crown.anisotropy = 1
    return crown
  }
  return getLeafTexture(species, lod)
}

export function getMossTips() {
  return acquire(new URL('./maps/moss-tips.png.webp', import.meta.url).href, true, false, 'moss-tips.png')
}

export function getMossLawn() {
  return acquire(new URL('./maps/moss-lawn.png.webp', import.meta.url).href, true, false, 'moss-lawn.png')
}

export function getBlossoms() {
  return acquire(new URL('./maps/blossom.png.webp', import.meta.url).href, true, false, 'blossom.png')
}

const barks = {
  salix: [
    new URL('./maps/salix-bark.jpg.webp', import.meta.url).href,
    new URL('./maps/salix-bark-normal.jpg.webp', import.meta.url).href,
    new URL('./maps/salix-bark-rough.jpg.webp', import.meta.url).href,
  ],
  kuromatsu: [
    new URL('./maps/kuro.jpg.webp', import.meta.url).href,
    new URL('./maps/kuro-normal.jpg.webp', import.meta.url).href,
    new URL('./maps/kuro-rough.jpg.webp', import.meta.url).href,
  ],
  momiji: [
    new URL('./maps/momiji.jpg.webp', import.meta.url).href,
    new URL('./maps/momiji-normal.jpg.webp', import.meta.url).href,
    new URL('./maps/momiji-rough.jpg.webp', import.meta.url).href,
  ],
  dragon: [
    new URL('./maps/dragon-bark.jpg.webp', import.meta.url).href,
    new URL('./maps/dragon-bark-normal.jpg.webp', import.meta.url).href,
    new URL('./maps/dragon-bark-rough.jpg.webp', import.meta.url).href,
  ],
  sakura: [
    new URL('./maps/sakura-bark.jpg.webp', import.meta.url).href,
    new URL('./maps/sakura-bark-normal.jpg.webp', import.meta.url).href,
    new URL('./maps/sakura-bark-rough.jpg.webp', import.meta.url).href,
  ],
  maple: [
    new URL('../assets/maple.jpg.webp', import.meta.url).href,
    new URL('../assets/maple-normal.jpg.webp', import.meta.url).href,
    new URL('../assets/maple-rough.jpg.webp', import.meta.url).href,
  ],
  pine: [
    new URL('../assets/pine.jpg.webp', import.meta.url).href,
    new URL('../assets/pine-normal.jpg.webp', import.meta.url).href,
    new URL('../assets/pine-rough.jpg.webp', import.meta.url).href,
  ],
}

function barkSet(species) {
  if (species === 'maple') return barks.momiji
  return species === 'pine' || species === 'sequoia' ? barks.pine : barks[species] || barks.maple
}

function barkTexture(set, channel) {
  const bark = set === barks.salix ? 'salix-bark' : set === barks.kuromatsu ? 'kuro' :
    set === barks.momiji ? 'momiji' : set === barks.dragon ? 'dragon-bark' :
    set === barks.sakura ? 'sakura-bark' : set === barks.pine ? 'pine' : 'maple'
  const suffix = ['.jpg', '-normal.jpg', '-rough.jpg'][channel]
  return acquire(set[channel], channel === 0, true, bark + suffix)
}

export function getBarkMap(species) {
  return barkTexture(barkSet(species), 0)
}

export function getFurrows() {
  return acquire(new URL('./maps/furrows.png.webp', import.meta.url).href, false, true, 'furrows.png')
}

export function getBarkTextures(species, atlas) {
  const set = species === 'pine' ? barks.kuromatsu :
    species === 'willow' ? barks.salix : barkSet(species)
  return {
    map: barkTexture(set, 0),
    normalMap: barkTexture(set, 1),
    roughnessMap: barkTexture(set, 2),
    resin: species === 'dragon' ?
      acquire(new URL('./maps/dragon-resin.jpg.webp', import.meta.url).href, false, false, 'dragon-resin.jpg') : null,
    islands: species === 'banyan' || species === 'dragon' || species === 'maple' || species === 'pine' ?
      acquire(new URL('./maps/dragon-lichen.jpg.webp', import.meta.url).href, false, true, 'dragon-lichen.jpg') : null,
    furrows: species === 'sequoia' ? getFurrows() : null,
    crust: atlas?.moss?.map || acquire(new URL('../assets/moss.jpg.webp', import.meta.url).href, true, true, 'moss.jpg'),
    moss: atlas?.velvet?.map || acquire(new URL('../assets/velvet.jpg.webp', import.meta.url).href, true, true, 'velvet.jpg'),
    mossNormal: atlas?.velvet?.normalMap || acquire(new URL('../assets/velvet-normal.jpg.webp', import.meta.url).href, false, true, 'velvet-normal.jpg'),
  }
}
