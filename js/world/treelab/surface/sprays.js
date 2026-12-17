import * as THREE from 'three'

// Only these two distant canopies grow in Supercell's shelterbelts. Keep
// the cache and their two plates separate from the close-up bark collection.
export const mapleSpray = new URL('./maps/maple-spray.png.webp', import.meta.url).href
export const willowSpray = new URL('./maps/willow-spray.png.webp', import.meta.url).href

export function windbreakTexture(species) {
  return acquire(species === 'willow' ? willowSpray : mapleSpray, false, false,
    (species === 'willow' ? 'willow' : 'maple') + '-spray.png')
}

// One copy of each source is shared across every tree and every rebuild.
const cache = new Map()
const loader = new THREE.TextureLoader()
export const loads = new WeakMap()
export function acquire(url, color = false, tiled = false, label = '') {
  if (cache.has(url)) return cache.get(url)
  let tex
  if (typeof document === 'undefined') tex = new THREE.Texture()
  else {
    const promise = new Promise(resolve => {
      tex = loader.load(url, () => resolve(true), undefined, () => {
        console.warn('Tree Lab map unavailable', label || url.slice(0, 120))
        resolve(false)
      })
    })
    loads.set(tex, promise)
  }
  // An embedded image can be several megabytes of base64. Use the source
  // label in glTF exports for both offline and hashed production builds.
  tex.name = label || (url.startsWith('data:') ? 'tree-map' : url.slice(url.lastIndexOf('/') + 1))
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  // Keep opaque photographic plates small in exported GLBs. Tangent-space
  // normals and cutouts retain lossless channel precision on export.
  if (/\.jpg$/i.test(tex.name) && !tex.name.includes('-normal')) tex.userData.mimeType = 'image/jpeg'
  tex.anisotropy = tiled ? 4 : 2
  if (tiled) tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.userData.shared = true
  cache.set(url, tex)
  return tex
}

export function releaseTreeTextures() {
  for (const tex of cache.values()) tex.dispose()
  cache.clear()
}
