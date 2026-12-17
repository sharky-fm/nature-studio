import * as THREE from 'three'

// One eleven-byte entry for each leaf, spray or focal flower group. Recording
// the ends of the contiguous vertex runs lets an existing mature tree be
// animated without regenerating a second copy of its canopy.
const books = new WeakMap()

export function budBook(lod, capacity) {
  const ends = new Uint32Array(capacity), sites = new Uint16Array(capacity)
  const along = new Float32Array(capacity)
  const blades = new Uint8Array(capacity)
  let count = 0
  return {
    add(end, site, t, number = 1) {
      ends[count] = end
      sites[count] = site
      blades[count] = number
      along[count++] = t
    },
    finish(geometry) { books.set(geometry, { ends, sites, along, blades, count }) },
  }
}

export const readBuds = geometry => books.get(geometry)

function attributeWriter(g) {
  const n = g.attributes.position.count
  const anchors = new Float32Array(n * 4), paths = new Float32Array(n * 4)
  g.setAttribute('budAnchor', new THREE.BufferAttribute(anchors, 4))
  g.setAttribute('budPath', new THREE.BufferAttribute(paths, 4))
  return (start, end, point, addressA, addressB, t, birth, phase) => {
    for (let i = start * 4; i < end * 4; i += 4) {
      anchors[i] = point.x
      anchors[i + 1] = point.y
      anchors[i + 2] = point.z
      anchors[i + 3] = birth
      paths[i] = addressA
      paths[i + 1] = addressB
      paths[i + 2] = t
      paths[i + 3] = phase
    }
  }
}

export function attachLeaves(geometry, tree, rig) {
  const book = books.get(geometry)
  if (!book) return
  const write = attributeWriter(geometry)
  const blade = geometry.attributes.leafData
  const point = new THREE.Vector3()
  let start = 0, site = -1, a, b, addressA, addressB, birthA, birthB
  for (let i = 0; i < book.count; i++) {
    if (site !== book.sites[i]) {
      site = book.sites[i]
      a = tree.shoots[site].a
      b = tree.shoots[site].b
      addressA = rig.address(a)
      addressB = rig.address(b)
      birthA = rig.birth(a)
      birthB = rig.birth(b)
    }
    const end = book.ends[i], t = book.along[i]
    point.lerpVectors(a, b, t)
    const birth = Math.min(.998, birthA + (birthB - birthA) * t)
    write(start, end, point, addressA, addressB, t, birth, blade.getY(start))
    start = end
  }
}

export function attachSupports(geometry, rig, records) {
  const write = attributeWriter(geometry)
  const point = new THREE.Vector3()
  for (const { start, end, a, b, t } of records) {
    const addressA = rig.address(a), addressB = rig.address(b)
    const birth = THREE.MathUtils.lerp(rig.birth(a), rig.birth(b), t)
    write(start, end, point.lerpVectors(a, b, t), addressA, addressB, t, birth, 0)
  }
}

export function trackMossRoots(geometry, roots) {
  books.set(geometry, roots)
}

// Each tuft retains its triangle and barycentric weights. The rig numbers
// successive nodes of a branch consecutively. Interpolating those addresses
// uses the very same section of wood, even at a fork or a swollen buttress.
export function attachMoss(geometry, tree) {
  const roots = books.get(geometry)
  const { budPath: path, budAnchor: anchor } = tree.geometry.attributes
  const index = tree.geometry.index.array
  const write = attributeWriter(geometry)
  const target = new THREE.Vector3(), p = new THREE.Vector3()
  const address = i => path.getX(i) + (path.getY(i) - path.getX(i)) * path.getZ(i)
  for (let i = 0, start = 0; i < roots.length; i += 3, start += 4) {
    const f = roots[i], u = roots[i + 1], v = roots[i + 2]
    const a = index[f], b = index[f + 1], c = index[f + 2]
    target.fromBufferAttribute(anchor, a).multiplyScalar(1 - u - v)
      .addScaledVector(p.fromBufferAttribute(anchor, b), u)
      .addScaledVector(p.fromBufferAttribute(anchor, c), v)
    const slot = address(a) * (1 - u - v) + address(b) * u + address(c) * v
    const first = Math.floor(slot)
    write(start, start + 4, target, first, Math.ceil(slot), slot - first, 0, 0)
  }
}

export function detachBuds(geometry) {
  if (!geometry.hasAttribute('budAnchor')) return
  // Release the associated GL buffers before removing the attributes.
  geometry.dispose()
  geometry.deleteAttribute('budAnchor')
  geometry.deleteAttribute('budPath')
}

export function growthVariant(material, enabled) {
  if (!material || !!material.defines?.TL_TIMELAPSE === enabled) return
  material.defines = { ...material.defines }
  if (enabled) material.defines.TL_TIMELAPSE = 1
  else delete material.defines.TL_TIMELAPSE
  material.needsUpdate = true
}

// Compile-only meshes. Their source geometry carries all the standard Three
// attributes. The two custom path attributes are allocated when growth starts.
// The caller retains these materials until the live programs have been drawn.
export function growthPrograms(source, foliage, nurseryLeaves, shadowType, animate = true) {
  const group = new THREE.Group()
  function warm(part, material, depth = false) {
    const variant = material.clone()
    variant.defines = { ...material.defines }
    variant.onBeforeCompile = material.onBeforeCompile
    variant.customProgramCacheKey = material.customProgramCacheKey
    growthVariant(variant, animate)
    if (depth) {
      // Match WebGLShadowMap's substitutions, including the base map on wood.
      const color = part.material
      variant.side = color.shadowSide ?? (shadowType === THREE.VSMShadowMap ? color.side :
        [THREE.BackSide, THREE.FrontSide, THREE.DoubleSide][color.side])
      variant.map = color.map
      variant.alphaTest = color.alphaTest
      variant.alphaMap = color.alphaMap
    }
    group.add(new THREE.Mesh(part.geometry, variant))
  }
  for (const part of source.children) {
    warm(part, part.material)
    if (part.castShadow && part.customDepthMaterial) warm(part, part.customDepthMaterial, true)
  }
  if (nurseryLeaves) {
    warm(foliage, nurseryLeaves)
    nurseryLeaves.dispose()
  }
  return {
    group,
    dispose() {
      for (const pass of group.children) pass.material.dispose()
      group.clear()
    },
  }
}

// One path lookup for each endpoint of the parent internode. gl_Position
// and the shadow camera always deform from the same coordinates.
export const pathShader = /* glsl */ `
attribute vec4 budAnchor;
attribute vec4 budPath;
uniform highp sampler2D tlGrowthPath;
uniform float tlGrowthAge;
uniform float tlJuvenile;
uniform float tlFlush;
vec4 pathAt(float address) {
  int k = int(address);
  return texelFetch(tlGrowthPath, ivec2(k % 128, k / 128), 0);
}
`

export function growthShader(leaves) {
  const open = leaves ? /* glsl */ `
    float start = min(.998, budAnchor.w + .011 * budPath.w);
    float duration = (.035 + .023 * budPath.w) * (1. + 1.19 * tlFlush);
    float unfold = smoothstep(start, min(1., start + duration), tlGrowthAge);
    float fullGirth = mix(.028, .09, tlJuvenile);
    float size = mix(1., .32 + .68 * smoothstep(.02, .23, tlGrowthAge), tlJuvenile);
    tlGrowthScale = size * unfold * smoothstep(.0003, fullGirth, pose.w);
    // Every triangle belongs to one bud. A closed bud lies outside the
    // view and can skip wind, lighting and shadow-coordinate calculations.
    if (tlGrowthScale <= 0.) {
      gl_Position = vec4(2., 0., 0., 1.);
      return;
    }
    // The new blade starts folded upwards along the twig. Both offsets and
    // flutter vanish when the bud is closed, including in the shadow pass.
    float curl = (1. - unfold) * leafData.w * (1. + 3.2 * tlFlush);
    offset.y += .78 * length(offset) * curl;
    offset.xz *= 1. - .53 * curl;
  ` : 'tlGrowthScale = pose.w;'
  return /* glsl */ `
  float tlGrowthScale = 1.;
  if (tlGrowthAge < 1. || tlJuvenile > .5) {
    vec4 pose = mix(pathAt(budPath.x), pathAt(budPath.y), budPath.z);
    vec3 offset = position - budAnchor.xyz;
    ${open}
    transformed = pose.xyz + offset * tlGrowthScale;
  }
  `
}
