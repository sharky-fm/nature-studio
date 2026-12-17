import * as THREE from 'three'
import { buildCanopy, habits } from './surface/canopy.js'
import { buildBlossoms, blossomMaterial } from './surface/bloom.js'
import { barkMaterial } from './surface/bark.js'
import { leafMaterial, setSeason, yearPalette } from './surface/leaves.js'
import { seasonFrame } from './growth/phenology.js'
import { prepareCorolla } from './surface/corolla.js'
import { attachCalendar, calendarCount, calendarFocus } from './surface/year.js'
import { shadowMaterial } from './surface/wind.js'
import { growMoss } from './surface/moss.js'
import { materialReady } from './surface/textures.js'
import { snapshot } from './surface/snapshot.js'
import { temperate, snowLayer, bindSnow } from './surface/drifts.js'
import { attachLeaves, attachMoss, detachBuds, growthVariant, growthPrograms } from './surface/timeline.js'

export { releaseTreeTextures } from './surface/textures.js'
export { sakuraPetal } from './surface/cherry.js'

const clamp = THREE.MathUtils.clamp
const V = THREE.Vector3
const windFields = new WeakMap()

/**
 * Build the wood and foliage of one growth.js specimen in tree-local metres.
 * Both meshes can also be reused as InstancedMesh prototypes. The caller
 * retains ownership of tree.geometry. Texture sources are shared per session.
 */
export function createTreeSurface(tree, options = {}) {
  const lod = clamp(Math.round(options.lod ?? tree.lod ?? 0), 0, 2)
  // A mid-distance companion can retain the finer crown silhouette while
  // sharing the grove's much simpler per-pixel lighting program.
  const distant = lod === 2 || (lod === 1 && !!options.distantShader)
  const species = tree.species || 'maple'
  const evergreen = habits[species]?.retention ?? false
  const needles = species === 'pine' || species === 'sequoia'
  const auxiliary = options.inspection === false
  // A newly sprouting limb shares the main tree's actual wind, including
  // close inspection damping. Uniform identity makes update order immaterial.
  const parentWind = windFields.get(options.parentSurface)
  const h = Math.max(.1, tree.geometry.userData.crownSize?.height ?? tree.height)
  const sway = Math.min(.85, h * (species === 'willow' ? .044 : .028))
  // Three can reuse a compiled program on replay. Keep its uniform slots
  // stable and resolve their data from the currently attached pose texture.
  const motion = { value: null }
  const uniforms = {
    tlTime: parentWind?.tlTime ?? { value: 0 },
    tlTree: parentWind?.tlTree ?? { value: new V(h, sway, (tree.seed % 307) * .205) },
    tlStem: { value: tree.branches?.find(axis => axis.kind === 'trunk')?.id ?? -1 },
    tlGrowthRef: motion,
    tlGrowthPath: { get value() { return motion.value?.rig.uniforms.tlGrowthPath.value ?? null } },
    tlGrowthAge: { get value() { return motion.value?.rig.uniforms.tlGrowthAge.value ?? 1 } },
    tlJuvenile: { get value() { return motion.value?.juvenile ? 1 : 0 } },
    tlFlush: { value: auxiliary && tree.shoots[0]?.regrowth ? 1 : 0 },
    tlGold: { value: 0 },
    tlPixel: { value: new V(1, 1, 0) },
    tlWind: parentWind?.tlWind ?? { value: 0 },
    tlTrailLimit: { value: 0 },
    tlPatina: { value: 1 },
    tlSnow: { value: 0 },
    tlNeedleLoad: { value: 0 },
    tlWinterRange: { value: 1 },
    tlYear: { value: -1 },
    tlCorolla: { value: null },
    tlPhysical: { value: 0 },
    tlHabit: { value: evergreen ? 3 : species === 'sakura' ? 1 : 0 },
    tlMoisture: { value: clamp(options.moisture ?? .7, 0, 1) },
    tlSun: { value: new V(-.485, .486, -.73).normalize() },
    tlTransmit: { value: needles ? .28 : species === 'banyan' ? .55 : .98 },
    tlShade: { value: new THREE.Color() },
    tlMid: { value: new THREE.Color() },
    tlBright: { value: new THREE.Color() },
    tlNextShade: { value: new THREE.Color() },
    tlNextMid: { value: new THREE.Color() },
    tlNextBright: { value: new THREE.Color() },
  }
  const cherry = species === 'sakura'
  const initialSeason = options.season ?? tree.meta?.defaultSeason ?? (cherry ? 'spring' : 'autumn')
  // Temporary branches and regrowth run alongside an existing specimen.
  // Keep the single inspection locus on the principal crown.
  const inspectable = !auxiliary && tree !== options.growth?.juvenile
  // Cherry flowers and leaves have distinct geometry. Create the second
  // crown on first use, preserving the tree, mesh identity and branch IDs.
  const crowns = new Map()
  function crownFor(bloom) {
    if (!crowns.has(bloom)) {
      const crown = bloom ? buildBlossoms(tree, lod, inspectable) : buildCanopy(tree, lod, inspectable, true)
      crown.material = bloom ? blossomMaterial(uniforms) : leafMaterial(species, crown.plateLod ?? lod, uniforms, distant)
      crown.depth = shadowMaterial(uniforms, crown.material, true, bloom)
      crown.bloom = bloom
      if (uniforms.tlGrowthRef.value) bindCrown(crown, uniforms.tlGrowthRef.value.rig)
      crowns.set(bloom, crown)
    }
    return crowns.get(bloom)
  }
  let active = crownFor(cherry && initialSeason === 'spring')
  let ready
  const group = new THREE.Group()
  const wood = new THREE.Mesh(tree.geometry, barkMaterial(species, distant ? 2 : lod, uniforms, options.atlas, options.basal, tree.resin, tree.ancient))
  const foliage = new THREE.Mesh(active.geometry, active.material)
  group.name = tree.meta?.name || species
  wood.name = 'Wood · ' + group.name
  foliage.customDepthMaterial = active.depth
  wood.customDepthMaterial = shadowMaterial(uniforms, wood.material)
  for (const part of [wood, foliage]) {
    part.castShadow = lod < 2
    part.receiveShadow = true
    group.add(part)
  }
  const moss = lod === 0 && !auxiliary && species !== 'dragon' ? growMoss(tree, uniforms) : null
  if (moss) group.add(moss)
  const snowClimate = temperate(species)
  let snow = null, depositsBuilt = false, snowfall = options.snow ?? 0
  let secondary = null, currentYear = null, frame = null, prepared = false

  const transmission = uniforms.tlTransmit.value
  let currentSeason, currentWind = .35, disposed = false, palette = null
  const point = new V()
  function bindCrown(crown, rig) {
    if (rig) attachLeaves(crown.geometry, tree, rig)
    else detachBuds(crown.geometry)
    growthVariant(crown.material, !!rig)
    growthVariant(crown.depth, !!rig)
  }
  function linkSnow(rig) {
    if (!snow) return
    if (rig) bindSnow(snow.geometry, rig)
    else detachBuds(snow.geometry)
    growthVariant(snow.material, !!rig)
    growthVariant(snow.customDepthMaterial, !!rig)
  }
  // The growth rig owns the wood attributes and the moving centreline
  // texture. Materials, leaves and moss belong to this specimen.
  function attachGrowth(rig) {
    if (disposed || lod >= 2 || uniforms.tlGrowthRef.value?.rig === rig) return
    if (uniforms.tlGrowthRef.value) detachGrowth()
    uniforms.tlGrowthRef.value = { rig, juvenile: tree === rig.juvenile }
    for (const crown of crowns.values()) bindCrown(crown, rig)
    if (moss) attachMoss(moss.geometry, tree)
    linkSnow(rig)
    for (const material of [wood.material, wood.customDepthMaterial, moss?.material])
      growthVariant(material, true)
  }
  function detachGrowth() {
    if (!uniforms.tlGrowthRef.value) return
    uniforms.tlGrowthRef.value = null
    for (const crown of crowns.values()) bindCrown(crown, null)
    if (moss) detachBuds(moss.geometry)
    linkSnow(null)
    for (const material of [wood.material, wood.customDepthMaterial, moss?.material])
      growthVariant(material, false)
  }
  function growthPasses() {
    // Temporary juvenile branches share the wood, blossom and depth programs.
    // The lighter leaf shader omits microscopic normal relief.
    const nursery = crowns.has(false) && lod === 0 ? leafMaterial(species, 1, uniforms) : null
    return growthPrograms(group, foliage, nursery, options.renderer?.shadowMap?.type)
  }
  function setPalette(next) {
    palette = next || null
    setSeason(uniforms, species, currentSeason, options.foliagePalettes)
    if (palette?.shade != null) uniforms.tlShade.value.set(palette.shade)
    if (palette?.mid != null) uniforms.tlMid.value.set(palette.mid)
    if (palette?.bright != null) uniforms.tlBright.value.set(palette.bright)
    uniforms.tlTransmit.value = palette?.transmit ?? transmission
  }
  function mount(mesh, crown, visible) {
    mesh.geometry = crown.geometry
    mesh.material = crown.material
    mesh.customDepthMaterial = crown.depth
    mesh.name = (crown.bloom ? 'Blossoms · ' : 'Leaves · ') + group.name
    mesh.visible = visible && crown.geometry.userData.leafCount > 0
  }
  function makeSnow() {
    if (depositsBuilt || !snowClimate || distant || auxiliary || lod !== 0) return
    depositsBuilt = true
    snow = snowLayer(tree, uniforms, options.atlas, needles ? active.focus : null)
    if (!snow) return
    snow.visible = uniforms.tlSnow.value > 0
    group.add(snow)
    if (motion.value) linkSnow(motion.value.rig)
  }
  function refreshReady() {
    ready = materialReady(group.children).then(loaded => {
      if (!disposed && lod < 2 && options.renderer?.shadowMap) options.renderer.shadowMap.needsUpdate = true
      return loaded
    })
    return ready
  }
  // Prepare the alternative crown, the annual insertion offsets and snow
  // before the first frame. The displayed detent stays exactly as it was.
  function prepareYear() {
    if (disposed || prepared) return ready
    prepared = true
    if (cherry) {
      const opposite = crownFor(!active.bloom)
      secondary = new THREE.Mesh(opposite.geometry, opposite.material)
      secondary.castShadow = foliage.castShadow
      secondary.receiveShadow = foliage.receiveShadow
      mount(secondary, opposite, false)
      group.add(secondary)
    }
    if (!evergreen) for (const crown of crowns.values()) attachCalendar(crown.geometry, tree, crown.focus)
    if (cherry && lod === 0) {
      uniforms.tlCorolla.value = prepareCorolla(crowns.get(true).geometry)
      uniforms.tlPhysical.value = uniforms.tlCorolla.value ? 1 : 0
      crowns.get(true).physical = !!uniforms.tlCorolla.value
    }
    makeSnow()
    return refreshReady()
  }
  function yearPasses() {
    prepareYear()
    return growthPrograms(group, foliage, null, options.renderer?.shadowMap?.type, false)
  }
  function update(timeSeconds, settings = {}) {
    const { year = currentYear, wind = currentWind,
      sunDirection, camera, moisture = uniforms.tlMoisture.value } = settings
    const annual = Number.isFinite(year)
    const changed = currentYear !== year
    if (annual && !prepared) prepareYear()
    if (changed) frame = annual ? seasonFrame(species, year) : null
    currentYear = annual ? year : null
    const season = settings.season ?? frame?.season ?? currentSeason ?? initialSeason
    uniforms.tlGold.value = season === 'autumn' ? uniforms.tlFlush.value : 0
    uniforms.tlYear.value = annual && !evergreen ? frame.year : -1
    if (!parentWind) uniforms.tlTime.value = timeSeconds
    uniforms.tlTrailLimit.value = lod === 0 && settings.trail === true ? .205 : 0
    snowfall = clamp(settings.snow ?? snowfall, 0, 1)
    const amount = !snowClimate ? 0 : annual ? (settings.snow ?? snowfall * frame.snow)
      : season === 'winter' ? snowfall : 0
    if (uniforms.tlSnow.value !== amount) {
      uniforms.tlSnow.value = amount
      if (species === 'pine') uniforms.tlNeedleLoad.value = THREE.MathUtils.smoothstep(amount,.06,.83)
      // Keep the foreground legible in dense snowfall. Grove instances
      // retain the stage's full haze behind the subject.
      if (lod === 0 || !inspectable) {
        const haze = species === 'sequoia' ? .42 : needles ? .28 : .18
        uniforms.tlWinterRange.value = 1 - haze * THREE.MathUtils.smoothstep(amount, .08, .75)
      }
      if (amount > 0 && !depositsBuilt && !distant && lod === 0) {
        makeSnow()
        refreshReady()
      }
      if (snow) snow.visible = amount > 0
      if (lod < 2 && options.renderer?.shadowMap) options.renderer.shadowMap.needsUpdate = true
    }
    if (annual) {
      const bloom = cherry && (frame.blossom > frame.leaf || (frame.year >= .82 && frame.year <= 1))
      if (active.bloom !== bloom) active = crownFor(bloom)
      yearPalette(uniforms, species, frame.year, settings, transmission, options.foliagePalettes)
      mount(foliage, active, (bloom ? frame.blossom : frame.leaf) > 0)
      if (secondary) mount(secondary, crownFor(!bloom), (bloom ? frame.leaf : frame.blossom) > 0)
      currentSeason = season
    } else if (season !== currentSeason || changed) {
      currentSeason = season
      setPalette(palette)
      const bloom = cherry && season === 'spring'
      if (season !== 'winter' && active.bloom !== bloom) {
        active = crownFor(bloom)
      }
      mount(foliage, active, evergreen || season !== 'winter')
      if (secondary) mount(secondary, crownFor(!active.bloom), false)
      refreshReady()
    }
    currentWind = clamp(wind, -1, 1)
    let strength = currentWind
    const { focus } = active
    if (focus && camera?.position) {
      const d = camera.position.distanceTo(point.copy(focus.position).applyMatrix4(group.matrixWorld))
      const floor = active.bloom ? .036 : .18
      strength *= floor + (1 - floor) * THREE.MathUtils.smoothstep(d / focus.size, 2, 9)
    }
    if (!parentWind) uniforms.tlWind.value = strength
    uniforms.tlMoisture.value = clamp(moisture, 0, 1)
    const age = motion.value?.rig.tree.age ?? tree.age ?? 1
    uniforms.tlPatina.value = THREE.MathUtils.smoothstep(age, .046, .47)
    if (moss) moss.visible = moisture > .12 && age >= .1
    if (sunDirection?.isVector3) uniforms.tlSun.value.copy(sunDirection).normalize()
    const viewport = (settings.renderer || options.renderer)?.domElement
    if (lod < 2 && viewport) {
      const radius = annual ? .43 + (snowClimate ? .42 : .21) * (1 - Math.min(1, frame.leaf + frame.blossom))
        : foliage.visible ? .43 : snowClimate && season === 'winter' ? .85 : .64
      uniforms.tlPixel.value.set(Math.max(1, viewport.width), Math.max(1, viewport.height), radius)
    }
  }
  function dispose() {
    if (disposed) return
    disposed = true
    uniforms.tlGrowthRef.value = null
    group.removeFromParent()
    uniforms.tlCorolla.value?.dispose()
    uniforms.tlCorolla.value = null
    wood.material.dispose()
    wood.customDepthMaterial.dispose()
    for (const crown of crowns.values()) {
      crown.material.dispose()
      crown.depth.dispose()
      crown.geometry.dispose()
    }
    crowns.clear()
    if (moss) {
      moss.geometry.dispose()
      moss.material.dispose()
    }
    if (snow) {
      snow.geometry.dispose()
      snow.material.dispose()
      snow.customDepthMaterial.dispose()
    }
  }
  if (options.growth) attachGrowth(options.growth)
  update(0, options)
  const surface = {
    group, wood, foliage, moss, update, dispose, setPalette, attachGrowth, detachGrowth, growthPasses, prepareYear, yearPasses,
    get secondaryFoliage() { return secondary },
    get leafCount() {
      if (!frame) return foliage.visible ? active.geometry.userData.leafCount : 0
      return calendarCount(crowns.get(false)?.geometry, frame.year, uniforms.tlHabit.value, frame.leaf) +
        calendarCount(crowns.get(true)?.geometry, frame.year, 2, frame.blossom)
    },
    get focus() { return calendarFocus(active, uniforms.tlYear.value, uniforms.tlHabit.value) },
    get snow() { return snow },
    get ready() { return ready },
    resetPalette: () => setPalette(null),
    toExportGroup: () => snapshot(wood, foliage, uniforms, moss, species, snow, secondary),
  }
  const { tlTime, tlWind, tlTree } = uniforms
  windFields.set(surface, { tlTime, tlWind, tlTree })
  return surface
}
