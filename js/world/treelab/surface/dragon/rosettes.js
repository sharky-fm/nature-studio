import * as THREE from 'three'
import { budBook } from '../timeline.js'
import { fruitTruss } from './truss.js'

const V = THREE.Vector3
const Y = new V(0, 1, 0), X = new V(1, 0, 0)
const { abs, min, max, cos, sin, sqrt, PI } = Math
const smooth = THREE.MathUtils.smoothstep
const byte = x => Math.round(255 * max(0, min(1, x)))
const turn = PI * (3 - sqrt(5))

// Unlike a compound spray every sword-shaped blade has a three-dimensional
// outline. Outer leaves depart at a lower angle and wrap round older wood.
// At lower resolutions a larger projected width keeps the crown opaque.
function crownBuffer(lod, sites, capacity) {
  const budget = sites * (capacity + 9)
  const triangles = (lod === 2 ? budget : 3 * budget) + [36500, 7500, 200][lod]
  const verts = budget * (lod === 2 ? 3 : 5) + [38700, 9450, 400][lod]
  const positions = new Float32Array(3 * verts), normals = new Float32Array(3 * verts)
  const uv = new Float32Array(2 * verts)
  const data = new Uint8Array(4 * verts), details = new Uint8Array(2 * verts)
  const faces = new (verts > 65535 ? Uint32Array : Uint16Array)(3 * triangles)
  const buds = budBook(lod, budget + 32)
  const ranges = []
  let nv = 0, ni = 0, leaves = 0
  return {
    get count() { return nv },
    get faces() { return ni / 3 },
    vertex(p, n, u, v, grade, phase, illumination, flutter, kind, age) {
      const j = nv * 3
      positions[j] = p.x
      positions[j+1] = p.y
      positions[j+2] = p.z
      normals[j] = n.x
      normals[j+1] = n.y
      normals[j+2] = n.z
      uv[nv*2] = u
      uv[nv*2+1] = v
      data[nv*4] = byte(grade)
      data[nv*4+1] = byte(phase)
      data[nv*4+2] = byte(illumination)
      data[nv*4+3] = byte(flutter)
      details[nv*2] = kind
      details[nv*2+1] = byte(age)
      nv++
    },
    tri(a, b, c) { faces[ni++] = a; faces[ni++] = b; faces[ni++] = c },
    bud(site, t, live) {
      buds.add(nv, site, t, live)
      leaves += live
    },
    branch(start, id) {
      if (lod === 0 && nv > start) ranges.push({ branchId: id, start, count: nv - start })
    },
    finish(h) {
      const geometry = new THREE.BufferGeometry()
      if (nv > verts || ni > faces.length) throw new RangeError('Dragon crown geometry capacity')
      geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0,3*nv), 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals.subarray(0,3*nv), 3))
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0,2*nv), 2))
      geometry.setAttribute('leafData', new THREE.BufferAttribute(data.subarray(0,4*nv), 4, true))
      geometry.setAttribute('rosette', new THREE.BufferAttribute(details.subarray(0,2*nv), 2, true))
      geometry.setIndex(new THREE.BufferAttribute(faces.subarray(0,ni), 1))
      geometry.computeBoundingSphere()
      geometry.boundingSphere.radius += .035 * h
      geometry.userData.leafCount = leaves
      if (lod === 0) geometry.userData.ranges = ranges
      buds.finish(geometry)
      return geometry
    }
  }
}

function front(shoots, height) {
  let best = -Infinity, index = -1
  for (let i = 0; i < shoots.length; i++) {
    const s = shoots[i], p = s.b
    const score = p.z - .29 * abs(p.x) - .23 * abs(p.y - .71 * height) + .19 * s.vigor
    if (score > best) { best = score; index = i }
  }
  return index
}

export function buildRosettes(tree, lod, inspectable, shootRandom) {
  const shoots = tree.shoots, far = lod === 2, high = !lod
  const focal = !far && inspectable ? front(shoots, tree.height) : -1
  const count = max(1, shoots.length)
  const capacity = max(5, min([81,41,36][lod], Math.floor([40400,12000,3340][lod] / count)))
  const g = crownBuffer(lod, count, capacity)
  // A short-lived growing terminal travels up the trunk before its first
  // fork. These young tufts fill the entire frame at the start of playback.
  const nursery = lod === 1 && !inspectable && tree.branches?.length === 0
  const stem = new V(), axis = new V(), east = new V(), north = new V()
  const radial = new V(), side = new V(), origin = new V(), p = new V()
  const direction = new V(), h0 = new V(), h1 = new V()
  const normal = new V(), right = new V(), face = new V(), across = new V()
  const center = new V()
  const age = tree.age ?? 1
  const size = .41 + .59 * smooth(age, .006, .164)
  const order = Array.from({length: shoots.length}, (_, i) => i)
  if (focal > 0) { order[focal] = 0; order[0] = focal }
  let focus = null, trusses = 0, localHeads = 0
  for (const site of order) {
    const shoot = shoots[site]
    const { a, b, radius, vigor, phase } = shoot
    const first = g.count
    const primary = site === focal
    const close = primary && high
    const adjacent = high && !primary && focal >= 0 && localHeads < 7
      && b.distanceToSquared(shoots[focal].b) < 1.32 * size * size
    if (adjacent) localHeads++
    const tier = nursery ? shoot.tier : undefined
    const firstHead = tier === 0
    const blades = tier < 4 ? [39, 33, 28, 23][tier] : capacity
    const rng = shootRandom(tree.seed ^ 6013, shoot)
    const random = (a, b) => a + (b-a) * rng()
    const length = stem.subVectors(b,a).length()
    if (length < 1e-7) stem.copy(Y)
    else stem.multiplyScalar(1 / length)
    // The terminal radius and growth direction set the angle of the cup.
    // Even the heads at the rim turn upwards towards open sky.
    axis.copy(stem).multiplyScalar(.64).addScaledVector(Y,.485)
    axis.x += random(-.191,.191)
    axis.z += random(-.191,.191)
    axis.normalize()
    east.crossVectors(abs(axis.y) > .96 ? X : Y,axis).normalize()
    north.crossVectors(axis,east)
    const lengthScale = size * random(.865,1.125) * (.886 + .16 * vigor)
    const insertion = min(.108 * size, length * .97)
    const n = max(5, Math.floor(blades * random(.84,1) * (.846 + .154 * vigor) * (.32 + .68 * size)))
    const skirt = far ? 1 : Math.floor((high ? 5.25 : 2.47) * rng() * size + (high ? 1.87 : 1.1))
    const tint = .08 * sin(b.x*1.35+b.z) + random(-.124,.128)
    const azimuth = phase * 2*PI + rng()
    const bend = random(-.165,.112)
    const openness = random(.84,1.16)
    for (let i = 0; i < n + skirt; i++) {
      const dry = i >= n, age = dry ? 1 : (i+.5)/n
      const theta = azimuth + i * turn + random(-.156,.156)
      radial.copy(east).multiplyScalar(cos(theta)).addScaledVector(north,sin(theta))
      side.crossVectors(axis,radial)
      const pitch = dry ? random(1.59,2.19) : .071 + openness * 1.416 * age ** .88 + random(-.122,.141)
      const droop = dry ? random(.86,1.64) : random(.065,.331) + .217 * age ** 4
      const a0 = pitch - .55*droop, a1 = pitch + .6*droop
      h0.copy(axis).multiplyScalar(cos(a0)).addScaledVector(radial,sin(a0))
      h1.copy(axis).multiplyScalar(cos(a1)).addScaledVector(radial,sin(a1))
      const t = length > 0 ? 1 - insertion * (.038 + .96 * age) / length : 1
      const stalkR = (radius || .034) * (.19 + .62 * age)
      origin.lerpVectors(a,b,t).addScaledVector(radial,stalkR)
      const blade = dry ? random(.157,.455) : random(.488,.634) * (.806 + .194 * sin(PI*age))
      const reach = lengthScale * blade * (far ? 1.426 : high ? 1 : firstHead ? 1.173 : nursery ? 1.043 : 1.155)
      const wide = dry ? random(.011,.024) : random(.029,.046) * (.88+.13*age)
      const width = wide * size * (far ? 4.84 : high ? 1.125 : tier < 4 ? 1.2 + .107*tier : 1.63)
      const curl = random(-.087,.084) + bend * age * .57
      const roll = random(-.636,.589) * (.54 + .64 * age)
      const grade = .581 + tint + random(-.136,.147) - .212*age
      const light = random(.767,.987) - age*age*.161
      const key = rng()
      const task = dry ? 85 : 0
      const brittle = !dry && age > .55 && rng() < .13
      // True 3D gutters on every blade of the inspection head. Serrations
      // are concentrated at the expanded bases of a few outer leaves.
      const teeth = close && !dry && i%9 === 3 && age > .28
      const rows = far ? 1 : teeth ? 45 : close ? 13 : primary || firstHead ? 5 : adjacent ? 5 : dry && high ? 3 : 2
      const cols = close ? 6 : primary || firstHead || adjacent ? 2 : 1
      let prev = -1
      for (let j=0; j<=rows; j++) {
        const tip = j === rows
        const v = tip ? 1 : teeth && j<35 ? j*.005 : teeth ? .175 + .075*(j-35)
          : rows === 2 ? .698*j : j/rows
        const row = g.count
        center.copy(origin).addScaledVector(h0, reach*v*(1-.5*v))
          .addScaledVector(h1,.5*reach*v*v).addScaledVector(side,reach*curl*v*v)
        direction.lerpVectors(h0,h1,v).addScaledVector(side,2*curl*v).normalize()
        normal.crossVectors(direction,side).normalize()
        right.crossVectors(normal,direction).normalize()
        const tilt = roll * smooth(v,0,.81)
        across.copy(right).multiplyScalar(cos(tilt)).addScaledVector(normal,sin(tilt))
        normal.crossVectors(direction,across).normalize()
        const facet = close ? .127 + .16 * (1-v) + .254 * (1-smooth(v,.02,.185)) : adjacent ? .176 : .125
        const flange = 1 - smooth(v,.014,.156)
        const breadth = .5 * width * (far ? 1 : (1 + .205*flange - .19*v - .38*smooth(v,.596,.992)))
        const depth = (.317 + .648 * smooth(v,.014,.393)) * light
        for (let k=0; k<=(tip ? 0 : cols); k++) {
          const u = tip ? 0 : 2*k/cols - 1
          const tooth = teeth && j < 34 && j%2 && abs(u) === 1 ? .00068*size : 0
          const fracture = brittle && tip ? .146 * width : 0
          const lift = breadth * facet * (u*u - .28)
          p.copy(center).addScaledVector(across,u*breadth + tooth*u + fracture)
            .addScaledVector(normal,lift)
          face.copy(normal).addScaledVector(across,-2*facet*u).normalize()
          const hue = grade + .159 * v + .054 * abs(u)
          g.vertex(p,face,.5+.5*u,v,hue,key,depth,(dry ? .51 : .235)*v,task,age)
        }
        if (prev >= 0) for (let k=0;k<cols;k++) {
          if (tip) g.tri(prev+k,row,prev+k+1)
          else {
            g.tri(prev+k,row+k,prev+k+1)
            g.tri(row+k,row+k+1,prev+k+1)
          }
        }
        prev = row
      }
      g.bud(site,t,dry ? 0 : 1)
    }
    if (primary) {
      const look = new V(.17,.468,.868).normalize()
      const center = b.clone().addScaledVector(axis,.167*lengthScale).addScaledVector(look,.208*lengthScale)
      if (close && size > .8) center.addScaledVector(new V(.105,.047,.068),lengthScale)
      focus = { position: center, up: Y.clone(), normal: look, size: .562*lengthScale,
        branchId: shoot.branchId, faces: g.faces }
    }
    if (high && size > .8 && (primary || (trusses < 8 && rng() < .026))) {
      trusses++
      fruitTruss(g,site,b,axis,primary,shootRandom(tree.seed ^ 95381,shoot))
      g.bud(site,1,0)
    }
    g.branch(first,shoot.branchId)
  }
  return { geometry: g.finish(tree.height), focus }
}
