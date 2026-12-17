import { patchShader } from '../../../render/hooks.js'
import * as THREE from 'three'
import { windShader } from './wind.js'
import { getMossTips, getMossLawn } from './textures.js'
import { cushionMoss } from './maple/pads.js'
import { barkProfile } from './bark.js'
import { trackMossRoots } from './timeline.js'

const { min, sin, PI } = Math
const { smoothstep } = THREE.MathUtils
const V = THREE.Vector3

// Sample the same object-space stain field as the bark vertex shader.
function node(n) {
  const x = sin(n) * 2613.54
  return x - Math.floor(x)
}
function weathering(p, scale) {
  const x = p.x * scale, y = p.y * scale, z = p.z * scale
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z)
  const t = smoothstep(x - i, 0, 1), u = smoothstep(y - j, 0, 1), v = smoothstep(z - k, 0, 1)
  const n = i + j * 79 + k * 173
  const lower = (node(n) * (1-t) + node(n+1) * t) * (1-u) + (node(n+79) * (1-t) + node(n+80) * t) * u
  const upper = (node(n+173) * (1-t) + node(n+174) * t) * (1-u) + (node(n+252) * (1-t) + node(n+253) * t) * u
  return lower * (1-v) + upper * v
}

// Sample the actual, fluted surface instead of the nominal branch radius.
// A single draw adds short fronds and a few sporophytes to the silhouette.
export function growMoss(tree, uniforms) {
  const { geometry, species } = tree
  if (!['maple', 'willow', 'banyan', 'pine', 'sakura'].includes(species)) return null
  const moisture = uniforms.tlMoisture.value
  const [, , , , , cover, scale] = barkProfile(species)
  if (moisture < .12 || tree.age < .1) return null
  const { position, normal, barkData } = geometry.attributes
  const stem = uniforms.tlStem?.value ?? -1
  const index = geometry.index.array
  const a = new V(), b = new V(), c = new V(), dir = new V()
  const p = new V(), n = new V(), tangent = new V()
  let seed = tree.seed ^ 0x4db27
  function random() {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0
    return seed / 4294967296
  }
  const faces = []
  let area = 0
  for (let face = 0; face < index.length; face += 3) {
    const i = index[face], j = index[face+1], k = index[face+2]
    const radius = barkData.getX(i)
    if (radius < .021 || barkData.getZ(i) > .14) continue
    if (species === 'pine' && barkData.getW(i) < -.01) continue
    if (species === 'maple' && barkData.getZ(i) > .004 && geometry.attributes.branchId.getX(i) !== stem) continue
    const ny = normal.getY(i)
    if (ny < -.44) continue
    a.fromBufferAttribute(position, i)
    if (a.y < -.12) continue
    const foot = 1 - smoothstep(a.y, .025, .53)
    const niche = .42 * ny + .21 * barkData.getW(i) + .11 * foot + .16 * normal.getX(i)
    const bed = .29 * (weathering(a, 1.65 * scale) - .54) + .18 * (weathering(a, 7.5 * scale) - .49)
    let density = smoothstep(moisture * .83 + .073 + niche + bed, .60, .91) * smoothstep(radius, .021, .048)
    if (species === 'maple') {
      // Reserve tall strands for the damp upper face of old bends.
      // At ground level a much shorter nap blends into the basal stain.
      const elbow = smoothstep(radius,.047,.103) * smoothstep(ny,-.16,.58)
      const sheltered = smoothstep(a.y,-.048,.048)*(1.-smoothstep(a.y,.165,.704)) *
        (tree.ancient ? 1 : .687)
      density *= .114 + smoothstep(a.y,.32,1.12)*(.84+.98*elbow)
        + sheltered*(.878+.967*elbow)*smoothstep(ny,-.021,.745)
    }
    if (density < .055) continue
    b.fromBufferAttribute(position, j).sub(a)
    c.fromBufferAttribute(position, k).sub(a)
    const amount = .5 * b.cross(c).length() * density
    if (amount <= 0) continue
    area += amount
    faces.push(face, area)
  }
  const count = Math.floor(min(7600 * cover, area * 860 * cover))
  if (count < 10) return null
  const pos = new Float32Array(count * 12)
  const nor = new Float32Array(count * 12)
  const uv = new Float32Array(count * 8)
  const color = new Uint8Array(count * 12)
  const roots = new Float32Array(count * 3)
  const indices = new Uint16Array(count * 6)
  const up = new V(0, 1, 0), east = new V(1, 0, 0)
  const ranges = []
  let cursor = 0
  for (let q = 0; q < count; q++) {
    const threshold = (q + random()) * area / count
    while (faces[cursor + 1] < threshold) cursor += 2
    const face = faces[cursor], i = index[face], j = index[face+1], k = index[face+2]
    const branchId = geometry.attributes.branchId.getX(i)
    const last = ranges[ranges.length - 1]
    if (last?.branchId === branchId) last.count += 4
    else ranges.push({ branchId, start: q * 4, count: 4 })
    let x = random(), y = random()
    if (x + y > 1) { x = 1 - x; y = 1 - y }
    roots[q*3] = face
    roots[q*3+1] = x
    roots[q*3+2] = y
    p.fromBufferAttribute(position, i).multiplyScalar(1 - x - y)
      .addScaledVector(b.fromBufferAttribute(position, j), x).addScaledVector(c.fromBufferAttribute(position, k), y)
    n.fromBufferAttribute(normal, i).multiplyScalar(1 - x - y)
      .addScaledVector(b.fromBufferAttribute(normal, j), x).addScaledVector(c.fromBufferAttribute(normal, k), y).normalize()
    tangent.crossVectors(n, n.y > .96 ? east : up).normalize().applyAxisAngle(n, random() * 2 * PI)
    dir.copy(n).addScaledVector(a.crossVectors(n, tangent), (random() - .5) * 1.16)
      .addScaledVector(tangent, (random() - .5) * .78).addScaledVector(up, .42).normalize()
    p.addScaledVector(n, -.0027)
    const maple = species === 'maple'
    const bend = maple ? smoothstep(p.y,.483,1.31)*smoothstep(barkData.getX(i),.036,.092) : 0
    const size = (.64 + .77 * random()) * (maple ? .75+.47*bend : 1)
    const width = size * min(.024, barkData.getX(i) * .48) * (maple ? .79+.21*bend : 1)
    const height = size * (.009 + .010 * random()) * (maple ? .7+.59*bend : 1)
    // Bright green moss under a fig's dark buttress takes on the local
    // shade of the bark. Follow that same tone on a growing root.
    const light = species === 'banyan' ?
      (.399+.427*smoothstep(p.y,.191,.81))*barkData.getY(i) : 1
    const hue = (.68 + random() * .32) * (maple ? .351+.509*bend : light)
    const tile = Math.floor(random() * 4)
    const sign = random() < .5 ? 1 : -1
    for (let v = 0; v < 4; v++) {
      const at = q * 4 + v, px = at * 3, side = v & 1, top = v >> 1
      const u = (side - .5) * width * sign, w = top * height
      pos[px] = p.x + u * tangent.x + w * dir.x
      pos[px + 1] = p.y + u * tangent.y + w * dir.y
      pos[px + 2] = p.z + u * tangent.z + w * dir.z
      dir.toArray(nor, px)
      uv[at * 2] = (tile + .016 + .968 * side) * .25
      uv[at * 2 + 1] = top
      const value = (top ? 251 : 112) * hue
      color[px] = value; color[px + 1] = value * .91; color[px + 2] = value * .79
    }
    const offset = q * 4, idx = q * 6
    indices[idx] = offset; indices[idx+1] = offset+1; indices[idx+2] = offset+2
    indices[idx+3] = offset+2; indices[idx+4] = offset+1; indices[idx+5] = offset+3
  }
  const host = {pos,nor,uv,color,indices,roots,ranges}
  const carpet = species === 'maple' ? cushionMoss(tree,host,random) : host
  const tufts = new THREE.BufferGeometry()
  tufts.setAttribute('position', new THREE.BufferAttribute(carpet.pos, 3))
  tufts.setAttribute('normal', new THREE.BufferAttribute(carpet.nor, 3))
  tufts.setAttribute('color', new THREE.BufferAttribute(carpet.color, 3, true))
  tufts.setAttribute('uv', new THREE.BufferAttribute(carpet.uv, 2))
  if (carpet.cover) tufts.setAttribute('mossCover', new THREE.BufferAttribute(carpet.cover, 1, true))
  tufts.setIndex(new THREE.BufferAttribute(carpet.indices, 1))
  tufts.userData.ranges = ranges
  trackMossRoots(tufts, carpet.roots)
  tufts.computeBoundingSphere()
  const material = new THREE.MeshLambertMaterial({
    map: carpet.lawn ? getMossLawn() : getMossTips(), side: THREE.DoubleSide, alphaTest: .40, vertexColors: true,
  })
  material.name = 'Moss · branching gametophytes'
  material.customProgramCacheKey = () => carpet.lawn ? 'tl-moss-bed' : 'tl-moss-tips'
  if (carpet.lawn) material.defines = { TL_MOSS_BED: 1 }
  material.onBeforeCompile = shader => {
    windShader(shader, uniforms)
    if (carpet.lawn) {
      shader.vertexShader = 'attribute float mossCover; varying float vCover;\n' + patchShader(shader.vertexShader, ['#include <begin_vertex>', '#include <begin_vertex>\n vCover = mossCover;'])
      shader.fragmentShader = 'varying float vCover;\n' + shader.fragmentShader
    }
    shader.fragmentShader = 'uniform float tlPatina;\n' + patchShader(shader.fragmentShader, ['#include <alphatest_fragment>', `
        vec3 ribbon = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        #ifdef TL_MOSS_BED
          // The opaque pad meets the branch at a grazing angle. Thin the
          // silhouette only on the protruding tips and fruiting bodies.
          if (vMapUv.y < .79) {
            // Open small gaps between dark leaves at the rim of each cushion.
            float leafWeight = dot(diffuseColor.rgb, vec3(.17,.73,.1));
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(1.17,1.01,.63)*leafWeight,.243);
            // Broken, pale margins make separate cushions fade into
            // the underlying bark without a continuous dark outline.
            float reach = vCover + 2.86*(leafWeight-.091);
            float fringe = 1.-smoothstep(.29,.89,vCover);
            diffuseColor.rgb *= 1.+fringe*vec3(.61,.57,.35);
            diffuseColor.a *= smoothstep(.258,.734,reach);
            diffuseColor.rgb *= mix(vec3(.54,.53,.48),vec3(1.08,.954,.874), vCover);
          }
          if (vMapUv.y > .79)
        #endif
        diffuseColor.a *= smoothstep(.065, .31, abs(dot(ribbon, normalize(vViewPosition))));
        diffuseColor.a *= smoothstep(.03, .52, tlPatina);
        #include <alphatest_fragment>
      `],
      ['#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);'],
      ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += .13 * diffuseColor.rgb;'])
  }
  const mesh = new THREE.Mesh(tufts, material)
  mesh.name = 'Moss'
  mesh.receiveShadow = true
  return mesh
}
