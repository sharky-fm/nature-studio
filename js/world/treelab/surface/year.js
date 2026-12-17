import * as THREE from 'three'
import { phenology, phenologyShader } from '../growth/phenology.js'
import { readBuds } from './timeline.js'
import { sampleCorolla } from './corolla.js'

const { clamp, smoothstep } = THREE.MathUtils
const { sin, cos, floor } = Math

// A blade's local offset is measured from its real insertion on the twig.
// The fourth channel packs one random phase byte and a regional gradient.
// The data is identical over a spray, including its physical leaf stalk.
// Allocate only on first calendar use. It remains valid during branch drag.
export function attachCalendar(geometry, tree, focus) {
  if (geometry.hasAttribute('yearBud')) return
  const book = readBuds(geometry)
  if (!book) return
  const { position, leafData } = geometry.attributes
  const data = new Float32Array(4 * position.count)
  const p = new THREE.Vector3()
  const { height, width } = tree.geometry?.userData?.crownSize ?? tree
  const invHeight = 1 / Math.max(.1, height)
  const invWidth = 1 / Math.max(.1, width)
  const scale = Math.min(3.7, 18 * invWidth)
  const weights = book.weights = new Uint32Array(257)
  if (focus && book.count) book.focusRoot = tree.shoots[book.sites[0]].b
  let start = 0
  for (let i = 0; i < book.count; i++) {
    const shoot = tree.shoots[book.sites[i]]
    const end = book.ends[i]
    p.lerpVectors(shoot.a, shoot.b, book.along[i])
    const sun = .49 * p.y * invHeight + 1.14 * Math.hypot(p.x, p.z) * invWidth
    const local = .24 * sin((p.x + .51*p.z)*scale) + .164 * cos((p.y*1.19 + p.z*.56)*scale)
    const region = clamp(.51 + local + .61*(sun-.62) + .17*(shoot.vigor-.58), 0, 1)
    // A deterministic scramble decorrelates blade grades, flutter and
    // phase without consuming the botanical generator's random stream.
    // A flush first animates by itself and later joins the parent crown.
    // Its calendar phase must survive the change in absolute vertex order.
    const key = shoot.regrowth ? shoot.branchId ^ floor(shoot.phase * 65535) : i
    let h = Math.imul((key + 73) ^ tree.seed, 0x7feb352d) ^ floor(leafData.getY(start) * 65535)
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
    const byte = (h ^ (h >>> 16)) & 255
    const focal = !!focus && !i
    const phase = focal ? 0 : Math.max(.0001, byte + .5 * region)
    weights[focal ? 256 : (byte >> 4)*16 + Math.min(15,floor(region*16))] += book.blades[i]
    for (let v = start; v < end; v++) {
      data[4*v] = position.getX(v) - p.x
      data[4*v+1] = position.getY(v) - p.y
      data[4*v+2] = position.getZ(v) - p.z
      data[4*v+3] = phase
    }
    start = end
  }
  geometry.setAttribute('yearBud', new THREE.BufferAttribute(data, 4))
}

export const annualPrelude = /* glsl */ `
attribute vec4 yearBud;
uniform float tlYear;
uniform float tlHabit;
varying vec2 vSeason;
${phenologyShader}
`

// Open from the twig with a tight upward curl. During abscission the blade
// tilts, peels off and gives way to the garden's drifting leaf particles.
// The depth and color passes share the same angle, timing and disappearance.
export const annualMotion = /* glsl */ `
vSeason = vec2(0.,1.);
float seasonalScale = 1.;
#ifdef TL_BLOOM
if (openingFlower()) {
  ivec2 tap = flowerTexel();
  vec4 folded = texelFetch(tlCorolla,tap,0);
  vec4 cupped = texelFetch(tlCorolla,tap+ivec2(1,0),0);
  float opening = clamp((tlYear-folded.w)/(cupped.w-folded.w),0.,1.);
  vec3 weights = bloomMix(opening);
  vec3 lift = folded.xyz * weights.x + cupped.xyz * weights.y;
  #ifdef TL_TIMELAPSE
    lift *= tlGrowthScale;
  #endif
  transformed += lift;
  vSeason.y = leafData.x > .35 ? opening : 1.;
} else
#endif
if (tlYear >= 0. && tlHabit < 2.5) {
  float phase = floor(yearBud.w) / 255.;
  float region = fract(yearBud.w)*2.;
  // The inspection shoot opens early and stays on the branch late, so
  // the close-up remains available while the rest of the crown thins.
  if (yearBud.w == 0.) {
    phase = tlYear >= .82 || (tlHabit == 1. && tlYear < .25) ? 0. : 1.;
    region = 1. - phase;
  }
  vec4 cycle = tlPhenology(tlYear, phase, region, tlHabit);
  float extension = cycle.x;
  float shed = cycle.y;
  vSeason = vec2(tlYear < .25 ? cycle.w : cycle.z, extension);
  seasonalScale = extension * (1. - smoothstep(.48, 1., shed));
  if (seasonalScale < .001) {
    gl_Position = vec4(2.,0.,0.,1.);
    return;
  }
  if (extension < 1. || shed > 0.) {
    vec3 radius = yearBud.xyz;
    float localScale = 1.;
    #ifdef TL_TIMELAPSE
      localScale = tlGrowthScale;
    #endif
    vec3 bent = radius;
    float fold = 1. - extension;
    bent.xz *= 1. - .58 * fold;
    bent.y += .66 * fold * length(radius);
    if (shed > 0.) {
      float k = (phase-.46)*shed * 3.6;
      float c = cos(k), s = sin(k);
      bent.xy = mat2(c,s,-s,c) * bent.xy;
      bent.y -= .26 * shed * length(radius);
    }
    transformed += (bent * seasonalScale - radius) * localScale;
    if (shed > 0.) {
      float drift = (tlHabit > 1.5 ? .009 : .044) * shed * shed * localScale;
      transformed += vec3(.64+phase,-2.3,.39-region) * drift;
    }
  }
}
#ifdef TL_TIMELAPSE
  // The copper colour of a fresh leaf persists just past the end of its
  // physical expansion, then resolves to the parent crown's exact palette.
  if (tlFlush > .5) {
    float elapsed = tlGrowthAge - budAnchor.w;
    float span = min(1. - budAnchor.w, .207 + .059 * budPath.w);
    vSeason.y = mix(-.43, vSeason.y, smoothstep(.12 * span, span, elapsed));
  }
#endif
`

// Read the corresponding pose for the CPU snapshot and blade-count tests.
export function budState(year, habit, encoded) {
  const phase = encoded ? floor(encoded) / 255 : year >= .82 || (habit === 1 && year < .25) ? 0 : 1
  const region = encoded ? (encoded - floor(encoded))*2 : 1 - phase
  const [open, shed, autumn, summer] = phenology(year, phase, region, habit)
  const scale = open * (1 - smoothstep(shed,.48,1))
  const angle = (phase-.46)*shed*3.6
  const drift = (habit > 1.5 ? .009 : .044) * shed * shed
  return { open, shed, scale, tint: year < .25 ? summer : autumn, s: sin(angle), c: cos(angle),
    dx: (.64+phase)*drift, dy: -2.3*drift, dz: (.39-region)*drift }
}

// Integrate this specimen's own distribution of exposures and opening
// dates. Each spray is weighted by the number of blades in its plate.
export function calendarCount(geometry, year, habit, total) {
  if (!geometry || total <= 0) return 0
  if (total >= 1) return geometry.userData.leafCount
  const book = readBuds(geometry)
  if (year === book.lastYear) return book.lastCount
  let visible = 0
  for (let i = 0; i < 256; i++) {
    if (!book.weights[i]) continue
    const phase = ((i >> 4)+.5)/16, region = ((i & 15)+.5)/16
    const [open,shed] = phenology(year,phase,region,habit)
    visible += book.weights[i] * open * (1 - smoothstep(shed,.48,1))
  }
  if (book.weights[256]) visible += book.weights[256] * budState(year,habit,0).scale
  book.lastYear = year
  book.lastCount = Math.round(visible)
  return book.lastCount
}

export function calendarFocus(crown, year, habit) {
  const focus = crown.focus
  if (!focus || year < 0 || habit === 3 || (crown.bloom && year >= .82 && crown.physical)) return focus
  const root = readBuds(crown.geometry).focusRoot
  if (!root) return focus
  const state = budState(year, crown.bloom ? 2 : habit, 0)
  if (state.scale >= 1 && state.shed === 0) return focus
  if (state.scale < .001) return null
  const position = focus.position.clone().sub(root)
  const len = position.length(), curl = 1 - state.open
  const u = position.x*(1-.58*curl), v = position.y+.66*curl*len
  position.set(u*state.c-v*state.s, u*state.s+v*state.c-.26*state.shed*len, position.z*(1-.58*curl))
    .multiplyScalar(state.scale).add(root)
  position.x += state.dx
  position.y += state.dy
  position.z += state.dz
  return { ...focus, position, size: focus.size * Math.max(.56, state.scale) }
}

// Bake the same open, rolled and departing geometry for a static glTF.
// Completely dormant blades disappear from both the vertex and index
// buffers. A snapshot at an exact detent reuses the unmodified mesh.
export function bakeCalendar(source, uniforms) {
  const year = uniforms.tlYear.value
  const src = source.geometry
  const buds = readBuds(src), a = src.attributes
  if (year < 0 || (year * 4) % 1 === 0 || !a.yearBud || !buds) return source
  const flowers = !!src.userData.blossoms
  const habit = flowers ? 2 : uniforms.tlHabit.value
  const n = a.position.count
  const lookup = new Int32Array(n).fill(-1)
  const corolla = flowers && year >= .82 && year < .995 ? uniforms.tlCorolla.value : null
  const p3 = new THREE.Vector3(), n3 = new THREE.Vector3()
  const pos = new Float32Array(3*n), nor = new Float32Array(3*n), uv = new Float32Array(2*n)
  const data = new Uint8Array(4*n)
  const colors = flowers ? new Uint8Array(3*n) : null
  const covered = a.crownShade ? new Uint8Array(n) : null
  const tint = flowers ? null : new Float32Array(n), opening = flowers ? null : new Float32Array(n)
  let count = 0
  for (let i = 0; i < buds.count; i++) {
    const first = i ? buds.ends[i-1] : 0, end = buds.ends[i]
    const state = budState(year, habit, a.yearBud.getW(first))
    const openingFlower = i === 0 && corolla
    if (!openingFlower && state.scale < .001) continue
    const curl = 1 - state.open, blush = 1 - smoothstep(state.open,.05,.92)
    for (let j = first; j < end; j++) {
      const index = lookup[j] = count++
      const p = index*3
      const x = a.yearBud.getX(j), y = a.yearBud.getY(j), z = a.yearBud.getZ(j)
      let pigment = blush
      let tight = 0
      if (openingFlower) {
        p3.fromBufferAttribute(a.position,j)
        n3.fromBufferAttribute(a.normal,j)
        const t = sampleCorolla(corolla,j,year,p3,n3)
        pigment = a.leafData.getX(j) > .35 ? 1-smoothstep(t,.05,.92) : 0
        if (a.leafData.getX(j) > .35) tight = 1-smoothstep(t,.11,.78)
        p3.toArray(pos,p)
        n3.toArray(nor,p)
      } else if (state.scale === 1 && state.shed === 0) {
        pos[p] = a.position.getX(j)
        pos[p+1] = a.position.getY(j)
        pos[p+2] = a.position.getZ(j)
      } else {
        const len = Math.sqrt(x*x+y*y+z*z)
        const u = x*(1-.58*curl), v = y+.66*curl*len
        const bx = u*state.c - v*state.s, by = u*state.s + v*state.c - .26*state.shed*len
        pos[p] = a.position.getX(j) + bx*state.scale - x + state.dx
        pos[p+1] = a.position.getY(j) + by*state.scale - y + state.dy
        pos[p+2] = a.position.getZ(j) + z*((1-.58*curl)*state.scale-1) + state.dz
      }
      if (!openingFlower) {
        nor[p] = a.normal.getX(j)
        nor[p+1] = a.normal.getY(j)
        nor[p+2] = a.normal.getZ(j)
      }
      uv[2*index] = a.uv.getX(j)
      uv[2*index+1] = a.uv.getY(j)
      if (flowers) {
        let r = 1-.18*pigment, green = 1-.71*pigment, b = 1-.59*pigment
        if (tight > 0) {
          const t = clamp((a.uv.getY(j)*1536-1054)/454,0,1)
          const rim = smoothstep(Math.abs((a.uv.getX(j)*1536-257)/220),.7,.98)
          const reflected = (.72+.34*t)*(1-.39*rim)*(.94+.09*a.leafData.getY(j))
          const rose = smoothstep(t,.23,.984)
          r += tight*((.51+.47*rose)*reflected-r)
          green += tight*((.068+.392*rose)*reflected-green)
          b += tight*((.129+.428*rose)*reflected-b)
        }
        colors[p] = Math.min(255,Math.round(a.color.array[j*3]*r))
        colors[p+1] = Math.min(255,Math.round(a.color.array[j*3+1]*green))
        colors[p+2] = Math.min(255,Math.round(a.color.array[j*3+2]*b))
      } else {
        if (covered) covered[index] = a.crownShade.array[j]
        tint[index] = state.tint
        opening[index] = state.open
        for (let k = 0; k < 4; k++) data[4*index+k] = a.leafData.array[4*j+k]
      }
    }
  }
  if (!count) return null
  const input = src.index.array
  const index = count > 65535 ? new Uint32Array(input.length) : new Uint16Array(input.length)
  let ni = 0
  for (let i = 0; i < input.length; i += 3) {
    const j = lookup[input[i]]
    if (j < 0) continue
    index[ni++] = j
    index[ni++] = lookup[input[i+1]]
    index[ni++] = lookup[input[i+2]]
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(new THREE.BufferAttribute(index.subarray(0,ni), 1))
  geometry.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0,3*count), 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0,3*count), 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0,2*count), 2))
  if (flowers) geometry.setAttribute('color', new THREE.BufferAttribute(colors.subarray(0,3*count),3,true))
  else geometry.setAttribute('leafData', new THREE.BufferAttribute(data.subarray(0,4*count),4,true))
  if (covered) geometry.setAttribute('crownShade', new THREE.BufferAttribute(covered.subarray(0,count),1,true))
  geometry.userData.blossoms = flowers
  return { geometry, tint, opening, material: source.material, name: source.name }
}
