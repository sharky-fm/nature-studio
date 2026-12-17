import { patchShader } from '../../../render/hooks.js'
import * as THREE from 'three'
import { tessellation } from '../growth/wood.js'
import { createSnowExposure } from '../growth/exposure.js'
import { windShader } from './wind.js'
import { trackSurfaceMaps } from './textures.js'
import { attachSupports } from './timeline.js'
import { indexedNormals } from './normals.js'
import { needleSupports } from './needles.js'

const { sin, cos, abs, max, min, floor, sqrt, PI } = Math
const { smoothstep, lerp } = THREE.MathUtils
const V = THREE.Vector3
const clamp = v => min(1, max(0, v))
const up = new V(0,1,0)
const spec = {
  // Minimum woody radius, max accumulation, exposed conifer spray radius.
  maple: [.012, .073, 0],
  pine: [.021, .136, .198],
  sequoia: [.047, .22, .432],
  sakura: [.037, .129, 0],
  willow: [.027, .118, 0],
}

export const temperate = species => !!spec[species]
const supportRuns = new WeakMap()

export function bindSnow(geometry, rig) {
  attachSupports(geometry, rig, supportRuns.get(geometry))
}

function randomAt(id) {
  let h = Math.imul(id ^ (id >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

// Each vertex stores its deepest position and the vector back to its initial
// anchor. One shared accumulation value can expose irregular lips and narrow
// patches before the same deposit becomes a full, rounded cap.
function driftBuffer() {
  const maxVertices = 48000
  const position = new Float32Array(maxVertices * 3), color = new Uint8Array(maxVertices * 3)
  const uv = new Float32Array(maxVertices * 2), drift = new Float32Array(maxVertices * 4)
  const index = new Uint16Array(54000 * 3)
  const ranges = [], supports = []
  let nv = 0, ni = 0
  function vertex(full, base, threshold, value) {
    const p = 3 * nv, q = 4 * nv
    position[p] = full.x
    position[p+1] = full.y
    position[p+2] = full.z
    const brightness = clamp(value)
    color[p] = 248 * brightness * (.84 + .16 * brightness)
    color[p+1] = 251 * brightness * (.94 + .06 * brightness)
    color[p+2] = 255 * min(1, .1 + .9 * brightness)
    uv[2*nv] = (full.x + .183 * full.z) * .95
    uv[2*nv+1] = (full.z - .43 * full.y) * .95
    drift[q] = full.x - base.x
    drift[q+1] = full.y - base.y
    drift[q+2] = full.z - base.z
    drift[q+3] = threshold
    return nv++
  }
  function triangle(i, j, k) {
    index[ni++] = i
    index[ni++] = j
    index[ni++] = k
  }
  function support(id, a, b, t, start) {
    supports.push({ start, end: nv, a, b, t })
    const last = ranges.at(-1)
    if (last?.branchId === id) last.count = nv - last.start
    else ranges.push({ branchId: id, start, count: nv - start })
  }
  function geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(position.slice(0, nv*3), 3))
    g.setAttribute('color', new THREE.BufferAttribute(color.slice(0, nv*3), 3, true))
    g.setAttribute('uv', new THREE.BufferAttribute(uv.slice(0, nv*2), 2))
    g.setAttribute('drift', new THREE.BufferAttribute(drift.slice(0, nv*4), 4))
    g.setIndex(new THREE.BufferAttribute(index.slice(0, ni), 1))
    g.setAttribute('normal', indexedNormals(g.attributes.position.array, g.index.array))
    g.computeBoundingSphere()
    g.userData.ranges = ranges
    supportRuns.set(g, supports)
    return g
  }
  return {
    vertex, triangle, support, geometry,
    get vertices() { return nv }, get triangles() { return ni / 3 },
    room: (v,t) => nv + v <= maxVertices && ni + t*3 <= index.length,
  }
}

// Snow on woody limbs samples the actual cross-sections of the swept bark.
// The upward arc narrows with inclination. Its shoulders roll back into the
// bark, leaving the lower face and steep woody leaders fully exposed.
function boughs(tree, exposure, target, radiusLimit, maxDepth) {
  const { position } = tree.geometry.attributes
  const branchId = tree.geometry.attributes.branchId.array
  const ring = new V(), before = new V(), after = new V(), tangent = new V()
  const side = new V(), sky = new V(), direction = new V()
  const sample = new V(), contact = new V(), base = new V(), full = new V()
  const collar = new V(), p0 = new V(), p1 = new V()
  const size = Math.min(1, .28 + .72 * Math.sqrt(tree.age))
  const axes = []
  let first = 0
  for (const b of tree.branches) {
    const start = first
    while (first < branchId.length && branchId[first] === b.id) first++
    if (b.order > 2 || b.radii[0] < radiusLimit || b.kind === 'prop') continue
    // Where flared roots merge with the ground drift, let the terrain
    // and bark collect snow. A second bough cap bridges the gaps between
    // the buttresses and leaves triangular white skirts across the bole.
    if (b.kind === 'root' && (tree.species === 'pine'||tree.species === 'maple')) continue
    axes.push({ b, start })
  }
  // On a tall sequoia some low lateral forks outgrow the main arms near
  // the tip. Give those arms a turn before spending the budget on forks.
  axes.sort((a, b) => {
    if (tree.species === 'sequoia' && a.b.order !== b.b.order) return a.b.order - b.b.order
    return b.b.radii[0] - a.b.radii[0]
  })
  const budget = spec[tree.species][2] ? 17900 : 34500
  for (const { b, start } of axes) {
    const [sides, sub] = tessellation(b, 0, false, tree.species)
    const { points, radii, id } = b
    const phase = randomAt(id ^ tree.seed) * 2 * PI
    const last = (points.length - 1) * sub
    const across = b.order === 0 ? 12 : b.order === 1 ? 8 : 6
    const stride = sides + 1
    const step = b.order === 0 ? 2 : 1
    function middle(row, v) {
      const k = start + row * stride
      v.set(0,0,0)
      for (let j = 0; j < sides; j++) v.add(sample.fromBufferAttribute(position, k + j))
      return v.multiplyScalar(1 / sides)
    }
    let prev = -1, prevWet = false
    for (let row = 0; row <= last; row += step) {
      if (!target.room(across+2, across*2) || target.triangles >= budget) return
      const s = row / sub, j = min(points.length-2, floor(s)), t = s - j
      const radius = lerp(radii[j], radii[j+1], t)
      if (radius < radiusLimit * .52) break
      middle(row, ring)
      middle(max(0, row-step), before)
      middle(min(last, row+step), after)
      tangent.subVectors(after, before).normalize()
      side.crossVectors(tangent, up)
      const rise = side.length()
      if (rise < .29 || ring.y < -.07) { prev = -1; prevWet = false; continue }
      side.multiplyScalar(1 / rise)
      sky.crossVectors(side, tangent)
      // Find both the crest index and the winding of this particular sweep.
      const offset = start + row * stride
      let peak = -Infinity, top = 0
      for (let k = 0; k < sides; k++) {
        const h = sample.fromBufferAttribute(position, offset + k).sub(ring).dot(sky)
        if (h > peak) { peak = h; top = k }
      }
      const read = (i, out) => out.fromBufferAttribute(position, offset + ((i % sides) + sides) % sides)
      const lean = read(top+1, p1).sub(read(top-1, p0)).dot(side) > 0 ? 1 : -1
      const projection = read(top, sample).sub(ring).dot(side)
      const summit = top - lean * Math.atan2(projection, peak) * sides / (2*PI)
      const open = exposure(ring, radius)
      const age = smoothstep(radius, radiusLimit*.57, radiusLimit*1.3)
      const grade = smoothstep(rise, .50, .946) * smoothstep(ring.y, -.045, .028)
      const fade = min(smoothstep(row, 0, 1.32*step), smoothstep(last-row, 0, 1.32*step))
      const edge = age * grade * fade
      const wave = .59 + .24 * sin(1.23*s + phase) + .17 * cos(3.17*s + phase)
      const loss = .32 * (1-open) + .19 * (1-wave)
      const depth = size * min(maxDepth, .034 + radius*.86) * (.74 + .41*wave) * (.36 + .77*open) * edge
      const threshold = min(.74, .035 + loss + .28*(1-grade))
      const wet = depth > .0024
      if (!wet && !prevWet) { prev = -1; continue }
      const origin = target.vertices
      const width = .82 + .298 * wave + .12 * open
      for (let k = 0; k <= across; k++) {
        const u = 2 * k / across - 1, q = abs(u)
        const roll = sin(u * 1.536), dome = Math.pow(max(0, cos(u * 1.571)), .67)
        const angle = roll * width + (.088 * sin(s + phase) + .057 * sin(2.5 * s)) * (1 - .58*q)
        const at = summit + lean * angle * sides / (2*PI), lo = floor(at)
        contact.copy(read(lo, p0)).lerp(read(lo+1, p1), at - lo)
        direction.subVectors(contact, ring)
        const uneven = .89 + .074 * sin(2.69 * s + 5.21 * u + phase) + .056 * cos(5.3*s - u*3.72)
        base.copy(ring).addScaledVector(direction, .86)
        const rim = .19 * q ** 8
        collar.copy(ring).addScaledVector(direction, lerp(.78, 1 - rim, min(1, edge*3)))
        full.copy(collar).addScaledVector(sky, depth * dome * uneven)
          .addScaledVector(side, (roll*.58 + .072*sin(s + phase)) * dome * depth)
          .addScaledVector(up, depth * (.145 - .29*q*q) * dome)
        const index = target.vertex(full, base, threshold + .12 * q*q,
          (.60 + .32*open) * (.70 + .3*dome) * (1 + .08 * sin(s*2.71 + u*2.39 + phase)))
        if (k && prev >= 0) {
          const a = prev + k - 1
          // The frame is side = tangent cross up. side cross tangent = up.
          target.triangle(a, a+1, index-1)
          target.triangle(index-1, a+1, index)
        }
      }
      if (prev < 0 && wet) {
        // Carry the starting edge back inside the adjacent wooden section.
        // This also closes a drift born midway along a steeply turning limb.
        base.copy(ring).lerp(before, .49).addScaledVector(sky, peak * .56)
        const toe = target.vertex(base, base, threshold, .56)
        for (let k = 0; k < across; k++)
          target.triangle(toe, origin+k+1, origin+k)
      }
      target.support(id, points[j], points[j+1], t, origin)
      prev = origin
      prevWet = wet
    }
  }
}

// The inspection camera resolves deposits just a few millimetres across.
// Use real points of contact on the pine fascicles and sequoia scales.
function encrustations(tree, target, focus) {
  const sites = needleSupports(focus)
  if (!sites) return
  const { contacts, shoot } = sites
  const pine = tree.species === 'pine'
  const side = new V(), sky = new V(), p = new V(), seat = new V()
  const start = target.vertices, startTris = target.triangles
  function deposit(origin, axis, halfLength, width, depth, seed, threshold, grain, anchor = origin) {
    const sectors = grain ? 5 : 7, rows = grain ? 2 : 5
    const az = randomAt(seed+4) * 2*PI
    const drift = -.27 + .49 * randomAt(seed+11)
    function vertex(t,u,v,brightness) {
      p.copy(origin).addScaledVector(axis,t * halfLength)
        .addScaledVector(side,u * width).addScaledVector(sky,v * depth)
      return target.vertex(p, anchor, -threshold, brightness)
    }
    const begin = vertex(-1,0,.19,.73)
    for (let row = 1; row <= rows; row++) {
      const angle = PI * row / (rows+1), t = -cos(angle)
      const dome = sin(angle) ** .56
      const offset = target.vertices
      for (let k = 0; k < sectors; k++) {
        const phi = az + 2*PI*k/sectors + .19*t
        const scale = dome * (.75 + .43*randomAt(seed+row*13+k) + .084*cos(phi*3+az))
        const u = cos(phi) * scale + drift * dome
        const v = (.47 + .72 * sin(phi)) * scale
        const q = vertex(t,u,v,.81 + .15*sin(phi) + .04*randomAt(seed+k))
        const next = offset + (k+1)%sectors
        if (row === 1) target.triangle(begin,q,next)
        else {
          target.triangle(q-sectors,q,next-sectors)
          target.triangle(next-sectors,q,next)
        }
      }
    }
    const end = vertex(1,0,.12,.8)
    for (let k = 0; k < sectors; k++)
      target.triangle(end,end-sectors+(k+1)%sectors,end-sectors+k)
  }
  // Interleave roots and tips. The stand of fully modeled needles can
  // produce more deposits than the close-up mesh budget permits.
  const order = contacts.map((_,i) => i)
  for (let i = order.length-1; i > 0; i--) {
    const j = floor(randomAt(i ^ tree.seed) * (i+1))
    const swap = order[i]
    order[i] = order[j]
    order[j] = swap
  }
  for (const i of order) {
    const { center, axis, width, basal } = contacts[i]
    side.crossVectors(axis,up)
    const rise = side.length()
    if (rise < .065) continue
    side.multiplyScalar(1/rise)
    sky.crossVectors(side,axis)
    const seed = Math.imul(i+73,9013) ^ tree.seed
    const threshold = .16 + .24*(1-rise) + .19*randomAt(seed+5)
    const chance = randomAt(seed+17)
    const heavy = pine ? chance < (basal ? .19 : .039) + .216*rise :
      chance < (basal ? .28 : .054) + .31*rise
    const span = (.58 + .71*randomAt(seed)) * focus.size
    const r = (pine ? .0196 : .034) * span * (basal ? 1 : .55) * (.56 + .56*rise)
    if (target.triangles - startTris > 4340 || !target.room(72,130)) break
    if (heavy) {
      const along = span * (pine ? .033+.025*randomAt(seed+413) : .051) * (basal ? 1 : .64)
      deposit(center,axis,along,r,r*(.62 + .44*randomAt(seed+37)),seed,threshold,false)
      // A smaller facet on the edge breaks the smooth, continuous outline.
      seat.copy(center).addScaledVector(axis,-.42*along).addScaledVector(sky,.56*r)
        .addScaledVector(side,.41*r)
      deposit(seat,axis,.36*along,.58*r,.61*r,seed+123,threshold,true,center)
      if (pine) {
        // Powder breaks into smaller grains around a needle crossing.
        seat.copy(center).addScaledVector(axis,.47*along)
          .addScaledVector(sky,.36*r).addScaledVector(side,-.54*r)
        deposit(seat,axis,.37*along,.61*r,.43*r,seed+177,threshold,true,center)
      }
    } else if (chance < .84) {
      const flake = width * (.99 + 1.36*randomAt(seed+38))
      deposit(center,axis,flake*2.3,flake,flake*1.15,seed,threshold,true)
    }
  }
  if (target.vertices > start)
    target.support(shoot.branchId,shoot.a,shoot.b,1,start)
}

// Interlocked pillows follow the needles on the final internodes. Longer
// shoots carry elongated drifts. A scalloped lip curls beneath each one.
function pillows(tree, exposure, target, radius, focus) {
  const along = new V(), broad = new V(), center = new V(), base = new V(), full = new V()
  const e = new V(), f = new V(), delta = new V()
  const sectors = 7
  const giant = tree.species === 'sequoia'
  const scale = .5 + .5 * smoothstep(tree.age, .025, .36)
  const shoots = tree.shoots
  // Rank every candidate before emitting a single plate. Picking the first
  // shoots in branch order would leave the highest, sunlit boughs bare.
  const limit = min(floor((51900 - target.triangles)/(6 * sectors)),
    floor((48000 - target.vertices)/(3 * sectors + 2)))
  const availability = new Float32Array(shoots.length)
  const scores = new Float32Array(shoots.length)
  scores.fill(2)
  for (let i = 0; i < shoots.length; i++) {
    const { a, b, phase, branchId, vigor } = shoots[i]
    const seed = Math.imul(branchId, 733) ^ (phase * 4294967296) ^ tree.seed
    const chance = randomAt(seed + 7)
    const t = .5 + .32 * randomAt(seed + 5)
    base.lerpVectors(a,b,t)
    if (focus && base.distanceToSquared(focus.position) < (focus.size * 2.06 + radius) ** 2) continue
    const open = availability[i] = exposure(base, radius)
    scores[i] = chance / (.24 + .79 * open + .14 * (vigor-.48))
  }
  const cutoff = limit >= shoots.length ? 1 : min(1, scores.slice().sort()[max(0, limit-1)])
  for (let i = 0; i < shoots.length; i++) {
    if (scores[i] > cutoff) continue
    if (!target.room(sectors*3+2, sectors*6)) break
    const { a, b, phase, branchId, vigor } = shoots[i]
    const seed = Math.imul(branchId, 733) ^ (phase * 4294967296) ^ tree.seed
    const t = .5 + .32 * randomAt(seed + 5), open = availability[i]
    base.lerpVectors(a,b,t)
    const size = scale * radius * (.84 + .44 * randomAt(seed + 12)) * (.79 + .31 * vigor)
    const heading = 2 * PI * phase
    delta.subVectors(b,a)
    const span = Math.sqrt(delta.x**2 + delta.z**2)
    along.set(delta.x + .073 * sin(heading), 0, delta.z + .073 * cos(heading)).normalize()
    broad.crossVectors(up, along)
    const az = (randomAt(seed + 4)-.5) * .84
    e.copy(along).multiplyScalar(cos(az)).addScaledVector(broad, sin(az))
    f.crossVectors(up, e)
    const length = size * (1.02 + .37 * phase) + min(size, span * .37)
    const width = size * (.83 + .38 * randomAt(seed+9))
    const height = size * (.38 + .27 * open + .16 * randomAt(seed+2))
    const threshold = .09 + .35 * (1-open) + .19 * randomAt(seed + 21)
    center.copy(base).addScaledVector(broad, .47*size*sin(heading))
      .addScaledVector(up, size * (giant ? .47 : .73) + .12 * delta.y)
    const start = target.vertices
    function vertex(u,v,y,brightness) {
      full.copy(center).addScaledVector(e,u*length).addScaledVector(f,v*width)
        .addScaledVector(up,y*height + .22*u*delta.y + .16*v*size*sin(heading))
      return target.vertex(full, base, -threshold, brightness * (.73 + .26 * open))
    }
    const crown = vertex(.075,.04,1.05,.99)
    for (let ring = 0; ring < 3; ring++) {
      const offset = target.vertices
      for (let k = 0; k < sectors; k++) {
        const phi = heading + 2 * PI * k / sectors
        const edge = 1 + .093 * sin(3*phi+heading) + .12 * cos(2*phi+phase) + .052 * sin(phi*4.13)
        const r = edge * (ring === 0 ? .61 : ring === 1 ? 1.03 : .83)
        const drop = .15 * sin(2*phi-heading) + .097*cos(3*phi + 2*heading)
        const y = ring === 0 ? .82 + .31*drop : ring === 1 ? .26 + .84*drop : -.48 + 1.42*drop
        const q = vertex(r*cos(phi), r*sin(phi), y, ring === 0 ? .99 : ring === 1 ? .86 : .64)
        const next = offset + (k + 1) % sectors
        if (ring === 0) target.triangle(crown, q, next)
        else {
          target.triangle(q - sectors, q, next - sectors)
          target.triangle(next - sectors, q, next)
        }
      }
    }
    const bottom = vertex(.064,-.11,-.74,.52)
    for (let k = 0; k < sectors; k++)
      target.triangle(bottom, bottom - sectors + (k + 1) % sectors, bottom - sectors + k)
    target.support(branchId, a, b, t, start)
  }
}

export function snowLayer(tree, uniforms, atlas, focus) {
  const [radius, depth, spray] = spec[tree.species]
  const exposed = createSnowExposure(tree)
  const target = driftBuffer()
  boughs(tree, exposed, target, radius, depth)
  if (spray) {
    encrustations(tree, target, focus)
    pillows(tree, exposed, target, spray, focus)
  }
  if (!target.triangles) return null
  const geometry = target.geometry()
  geometry.boundingSphere.radius += .038 * tree.height
  const material = snowMaterial(uniforms, atlas)
  const depthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  depthMaterial.customProgramCacheKey = () => 'tl-drift-depth'
  depthMaterial.onBeforeCompile = shader => driftShader(shader, uniforms, true)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.customDepthMaterial = depthMaterial
  mesh.name = 'Snow · ' + tree.meta.name
  mesh.renderOrder = -4
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

function driftShader(shader, uniforms, depth = false) {
  windShader(shader, uniforms, false, `
    float amount = smoothstep(abs(drift.w), 1., tlSnow);
    float amplitude = 1.;
    #ifdef TL_TIMELAPSE
      amplitude = tlGrowthScale;
      if (drift.w < 0. && tlGrowthAge < 1.) {
        // A needle reaches its full length before the woody stem reaches
        // adult girth. Move its powder with that same unfolding motion.
        float sprout = min(.998, budAnchor.w + .004);
        float unfurl = smoothstep(sprout, min(1., sprout + .044), tlGrowthAge);
        amplitude = unfurl * smoothstep(.0003,.028,tlGrowthScale);
        transformed += (position - budAnchor.xyz) * (amplitude - tlGrowthScale);
        float start = min(.998, budAnchor.w + .017);
        amount *= smoothstep(start, min(1., start + .08), tlGrowthAge);
      }
    #endif
    if (drift.w < 0. && amplitude * amount < .00001) {
      gl_Position = vec4(2.,0.,0.,1.);
      return;
    }
    transformed -= drift.xyz * ((1. - amount) * amplitude);
  `, false, depth)
  shader.vertexShader = 'attribute vec4 drift; uniform float tlSnow;\n' + shader.vertexShader
}

const powder = /* glsl */ `
void directSnow(const in IncidentLight source, const in vec3 positionView,
                const in vec3 n, const in vec3 eye, const in vec3 coatNormal,
                const in LambertMaterial surface, inout ReflectedLight result) {
  float nl = dot(n, source.direction);
  float grazing = 1. - saturate(dot(eye, n));
  float wrapped = saturate(.24 + .78 * nl);
  float scatter = grazing * grazing * saturate(.14 - .75 * nl);
  vec3 irradiance = vec3(wrapped) + vec3(.19, .24, .31) * scatter;
  result.directDiffuse += source.color * irradiance * BRDF_Lambert(surface.diffuseColor);
  vec3 halfDir = normalize(eye + source.direction + vec3(.00001));
  float gleam = pow(saturate(dot(n,halfDir)), 17.) * saturate(nl);
  result.directDiffuse += source.color * .036 * gleam;
}
#undef RE_Direct
#define RE_Direct directSnow
`

function snowMaterial(uniforms, atlas) {
  const plate = typeof atlas?.snow === 'function' ? atlas.snow() : atlas?.snow
  const material = new THREE.MeshLambertMaterial({
    map: plate?.map ?? null,
    normalMap: plate?.normalMap ?? null,
    normalScale: new THREE.Vector2(.33,.33),
    vertexColors: true,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
  })
  material.name = 'Snow · fresh powder'
  material.customProgramCacheKey = () => 'tl-accumulation'
  material.onBeforeCompile = shader => {
    driftShader(shader, uniforms)
    shader.fragmentShader = patchShader(shader.fragmentShader, ['#include <lights_lambert_pars_fragment>', '#include <lights_lambert_pars_fragment>\n' + powder],
      ['#include <map_fragment>', `
        #ifdef USE_MAP
          vec3 ice = texture2D(map, vMapUv).rgb;
          vec3 grain = texture2D(map, vMapUv.yx*4.7 + .23).rgb;
          diffuseColor.rgb *= clamp(.69 + .31*ice + .192*grain, vec3(.76), vec3(1.13));
        #endif
      `],
      ['#include <emissivemap_fragment>', `
        totalEmissiveRadiance += vec3(.045,.063,.094) * diffuseColor.rgb;
      `])
  }
  trackSurfaceMaps(material, material.map, material.normalMap)
  return material
}
