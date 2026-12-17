import { patchShader } from '../../../render/hooks.js'
import * as THREE from 'three'
import { floweringNode, floweringWhorl } from './floret.js'
import { shootRandom } from './canopy.js'
import { windShader, trailCoverage } from './wind.js'
import { getBlossoms } from './textures.js'
import { budBook } from './timeline.js'
import { indexedNormals } from './normals.js'
import { openingPlan } from './corolla.js'

const V = THREE.Vector3
const { min, max, abs, sin, cos, floor, PI } = Math
const up = new V(0, 1, 0), east = new V(1, 0, 0)
const clamp = v => min(1, max(0, v))
// Plate zero contains the petal tissue. The remaining cells hold small
// groups of open flowers and buds, then denser sprays for distant trees.
const flowersPerPlate = [0, 18, 18, 16, 15, 17, 59, 58, 60]

function focusSite(tree) {
  let best, highest = -Infinity
  const center = min(2.9, tree.height * .39)
  for (const shoot of tree.shoots) {
    const { a, b } = shoot
    const score = b.z - .15 * abs(b.x) - .57 * abs(b.y - center)
      + min(.15, .36 * (a.y - b.y)) - min(.38, shoot.radius * 11)
    if (score > highest) { highest = score; best = shoot }
  }
  return best
}

// One indexed mesh contains both the visible strands and the fine umbel.
// The same contiguous shoot ranges as the green crown support twig sculpting.
export function buildBlossoms(tree, lod, inspectable = true) {
  const distant = lod >= 2, count = tree.shoots.length
  const selected = distant || !inspectable ? null : focusSite(tree)
  const siteLimit = min(distant ? 8 : 18, max(1, floor([53500, 14600, 1250][lod] / max(1, count))))
  const whorlLimit = selected && lod === 0 ? 10 : 0
  let whorls = 0
  const n = count * siteLimit, capacity = n * 4 + (selected ? 11500 : 0) + whorlLimit * 960
  const buds = budBook(lod, n + 1)
  const position = new Float32Array(capacity * 3), color = new Uint8Array(capacity * 3)
  const uv = new Float32Array(capacity * 2), data = new Uint8Array(capacity * 4)
  const Index = capacity > 65535 ? Uint32Array : Uint16Array
  const indices = new Index(n * 6 + (selected ? 64500 : 0) + whorlLimit * 3600)
  let nv = 0, ni = 0, blossoms = 0
  const ranges = []
  function record(branchId, start) {
    if (lod !== 0 || nv === start) return
    const last = ranges[ranges.length - 1]
    if (last?.branchId === branchId) last.count = nv - last.start
    else ranges.push({ branchId, start, count: nv - start })
  }
  function point(pos, tint, u = 13 / 1536, v = 1037 / 1536, kind = 0, phase = .37, light = 1, breeze = 0) {
    const p = nv * 3
    position[p] = pos.x
    position[p + 1] = pos.y
    position[p + 2] = pos.z
    color[p] = 255 * clamp(tint.r)
    color[p + 1] = 255 * clamp(tint.g)
    color[p + 2] = 255 * clamp(tint.b)
    uv[nv * 2] = u
    uv[nv * 2 + 1] = v
    data[nv * 4] = 255 * kind
    data[nv * 4 + 1] = 255 * phase
    data[nv * 4 + 2] = 255 * clamp(light)
    data[nv * 4 + 3] = 255 * clamp(breeze)
    return nv++
  }
  function triangle(a, b, c) {
    indices[ni++] = a; indices[ni++] = b; indices[ni++] = c
  }
  function quad(a, b, c, d) {
    triangle(a, b, c)
    triangle(c, b, d)
  }
  const mesh = { point, triangle, quad, get count() { return nv }, get faces() { return ni / 3 } }
  if (selected && lod === 0) mesh.opening = openingPlan()
  let focus = null
  let nodeCount = 0
  if (selected) {
    focus = floweringNode(mesh, selected, shootRandom(tree.seed, selected), lod === 0)
    nodeCount = nv
    record(selected.branchId, 0)
    buds?.add(nv, tree.shoots.indexOf(selected), 1, 3)
    blossoms = 3
  }
  const axis = new V(), tangent = new V(), side = new V()
  const anchor = new V(), fall = new V(), across = new V()
  const juvenile = .4 + .6 * THREE.MathUtils.smoothstep(tree.age, 0, .12)
  const tile = 480 / 1536
  for (let site = 0; site < tree.shoots.length; site++) {
    const shoot = tree.shoots[site]
    const start = nv
    const { a, b, phase, vigor, branchId } = shoot
    const rnd = shootRandom(tree.seed, shoot)
    const span = axis.subVectors(b, a).length()
    axis.normalize()
    side.crossVectors(axis, abs(axis.y) > .93 ? east : up).normalize()
    tangent.crossVectors(axis, side)
    const abundance = clamp(.39 + .41 * vigor + .25 * rnd() + .12 * sin(2.46 * a.x + 1.4 * b.y))
    const amount = max(1, Math.ceil(siteLimit * abundance * juvenile))
    const scale = distant ? 1.15 : lod === 1 ? .385 : .218
    const size = scale * juvenile * (.79 + .235 * vigor + .17 * rnd()) *
      (1 + min(.49, .34 * max(0, span / (lod === 0 ? .59 : 1.27) - 1)))
    const open = clamp(.63 * b.y / max(.1, tree.height) + 1.21 * Math.hypot(b.x, b.z) / max(.1, tree.width))
    const blush = .48 + .18 * sin(b.y * 2.47 + 1.4 * b.z) + .29 * (phase - .5) + .19 * open
    for (let j = 0; j < amount; j++) {
      const attachment = (j + rnd()) / amount
      anchor.lerpVectors(a, b, attachment)
      const angle = phase * PI * 2 + 2.399963 * j + (rnd() - .5) * .8
      fall.copy(axis).multiplyScalar(.43 + .46 * rnd())
        .addScaledVector(side, cos(angle)).addScaledVector(tangent, sin(angle))
      fall.y -= .62 + .85 * rnd()
      const proximity = focus ? anchor.distanceToSquared(focus.position) : Infinity
      if (proximity < .115) {
        // Blurred neighbours sit behind the flower, never across its centre.
        fall.z = min(-1.9, fall.z)
        if (proximity < .0026) continue
      }
      fall.normalize()
      across.crossVectors(fall, abs(fall.y) > .978 ? east : up).normalize()
      across.applyAxisAngle(fall, (rnd() - .5) * PI)
      const plate = distant ? 6 + floor(3 * rnd()) : 1 + floor(5 * rnd())
      const u0 = ((plate % 3) * 512 + 16) / 1536
      const v0 = ((2 - floor(plate / 3)) * 512 + 16) / 1536
      const length = size * (.71 + .49 * rnd()), width = length * (.59 + .24 * rnd())
      const grade = clamp(blush + (rnd() - .5) * .53)
      const ao = clamp((.44 + .24 * open + .29 * vigor) * (.78 + .3 * rnd()))
      const flutter = rnd(), tilt = (rnd() - .5) * .32, mirror = rnd() < .5
      if (whorls < whorlLimit && proximity < .069) {
        const total = floweringWhorl(mesh, anchor, flutter*PI*2, grade, ao)
        buds?.add(nv, site, attachment, total)
        blossoms += total
        whorls++
        continue
      }
      const base = nv
      const tintG = .67 + .34 * grade, tintB = .81 + .2 * grade
      const tip = 255 * min(.8, length * 2.57)
      for (let k = 0; k < 4; k++) {
        const top = k >> 1, edge = k & 1
        const span = (edge - .5) * width, reach = top * length
        const p = 3 * nv
        position[p] = anchor.x + across.x * span + fall.x * reach
        position[p + 1] = anchor.y + across.y * span + fall.y * reach - (edge - .5) * tilt * reach
        position[p + 2] = anchor.z + across.z * span + fall.z * reach
        const shade = ao * (.8 + .21 * top)
        color[p] = 255 * clamp(shade)
        color[p+1] = 255 * clamp(shade * tintG)
        color[p+2] = 255 * clamp(shade * tintB)
        uv[nv*2] = u0 + (mirror ? 1 - edge : edge) * tile
        uv[nv*2+1] = v0 + top * tile
        data[nv*4] = 255
        data[nv*4+1] = 255 * flutter
        data[nv*4+2] = color[p]
        data[nv*4+3] = top * tip
        nv++
      }
      quad(base, base + 1, base + 2, base + 3)
      buds?.add(nv, site, attachment, flowersPerPlate[plate])
      blossoms += flowersPerPlate[plate]
    }
    record(branchId, start)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position.subarray(0, nv * 3), 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(color.subarray(0, nv * 3), 3, true))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, nv * 2), 2))
  geometry.setAttribute('leafData', new THREE.BufferAttribute(data.subarray(0, nv * 4), 4, true))
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, ni), 1))
  geometry.setAttribute('normal', indexedNormals(geometry.attributes.position.array, geometry.index.array))
  geometry.computeBoundingSphere()
  geometry.boundingSphere.radius += .05 * tree.height
  geometry.userData.leafCount = blossoms
  geometry.userData.blossoms = true
  if (mesh.opening) mesh.opening.finish(geometry, nodeCount, focus.faces)
  if (lod === 0) geometry.userData.ranges = ranges
  buds?.finish(geometry)
  return { geometry, focus }
}

const scatter = /* glsl */ `
void directBloom(const in IncidentLight source, const in vec3 positionView,
                 const in vec3 n, const in vec3 eye, const in vec3 coatNormal,
                 const in LambertMaterial surface, inout ReflectedLight result) {
  float nl = dot(n, source.direction);
  float scatter = saturate(.26 - .88 * nl);
  float sun = saturate(-dot(source.direction, eye));
  float light = saturate(.15 + .82 * nl) + scatter * (.23 + .55 * vBlade.x + .26 * sun * sun);
  result.directDiffuse += source.color * light * BRDF_Lambert(surface.diffuseColor);
  if (vBlade.x < .74) {
    float h = saturate(dot(n, normalize(source.direction + eye + vec3(.0001))));
    float glint = pow(h, 18.) * (.013 + .014 * vBlade.x);
    result.directDiffuse += source.color * glint * saturate(.15 + nl);
  }
}
#undef RE_Direct
#define RE_Direct directBloom
`
const petalRelief = /* glsl */ `
// Only the physical flower uses the tissue panel. Its branching traces
// produce relief of a few micrometres on the otherwise translucent petal.
if (vBlade.x > .35 && vBlade.x < .74) {
  float trace = .000042 * (petals.r - petals.g) + .000027 * (petals.b - petals.g);
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 vx = cross(dy, normal), vy = cross(normal, dx);
  float det = dot(dx, vx);
  vec3 grad = vx * dFdx(trace) + vy * dFdy(trace);
  normal = normalize(normal - sign(det) * grad / max(.000000000008, abs(det)));
}
`
export function blossomMaterial(uniforms) {
  const material = new THREE.MeshLambertMaterial({
    map: getBlossoms(), alphaTest: .29, vertexColors: true, side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide, fog: true,
  })
  material.name = 'Blossoms · Prunus itosakura'
  material.customProgramCacheKey = () => 'tl-cherry-bloom'
  material.onBeforeCompile = shader => {
    windShader(shader, uniforms, true, '', true)
    trailCoverage(shader)
    shader.fragmentShader = 'varying vec4 vBlade; varying vec2 vSeason;\n' + patchShader(shader.fragmentShader, ['#include <lights_lambert_pars_fragment>', '#include <lights_lambert_pars_fragment>\n' + scatter],
      ['#include <map_fragment>', `
        vec4 petals = texture2D(map, vMapUv);
        if (petals.a < alphaTest) discard;
        diffuseColor *= vec4(petals.rgb / max(.45, petals.a), petals.a);
        vec3 petalTint = mix(vec3(.82,.29,.41), vec3(1.), smoothstep(.05,.92,vSeason.y));
        if (vSeason.y < .78 && vBlade.x > .35 && vBlade.x < .74) {
          // Folded petal margins shade one another. The pale distal lip
          // is the first part to catch the light above the calyx.
          float t = saturate((vMapUv.y*1536. - 1054.)/454.);
          float rim = smoothstep(.7,.98,abs((vMapUv.x*1536.-257.)/220.));
          float reflected = (.72+.34*t)*(1.-.39*rim)*(.94+.09*vBlade.y);
          vec3 rose = mix(vec3(.51,.068,.129),vec3(.98,.46,.557),smoothstep(.23,.984,t));
          petalTint = mix(rose*reflected,petalTint,smoothstep(.11,.78,vSeason.y));
        }
        diffuseColor.rgb *= petalTint;
      `],
      ['#include <normal_fragment_maps>', petalRelief],
      ['#include <emissivemap_fragment>', `
        totalEmissiveRadiance += diffuseColor.rgb * (.043 + .105 * vBlade.z * vBlade.x) * vec3(1., .88, .96);
      `])
  }
  return material
}
