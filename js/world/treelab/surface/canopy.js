import { figTiles, figShoulders, figNode, figFold } from './ficus.js'
import { crownDepth } from './maple/sky.js'
import * as THREE from 'three'
import { focusShoot } from './needles.js'
import { budBook } from './timeline.js'
import { buildRosettes } from './dragon/rosettes.js'

const V = THREE.Vector3
const { sin, cos, abs, min, max, sqrt, PI } = Math
const clamp = (x, lo = 0, hi = 1) => min(hi, max(lo, x))
const upAxis = new V(0, 1, 0), east = new V(1, 0, 0)
// The 2K crown plate holds one 1520px macro leaf and seven smaller sprays.
// Their gutters separate the alpha masks when mip levels blend.
// Each spray has its own tapered outline and blade count. Leave at least
// eight pixels of safety around the opaque contour to allow for filtering.
const sprays = [
  [.378, .273, 12], [.391, .350, 14], [.500, .226, 13], [.466, .287, 12],
  [.339, .368, 14], [.362, .349, 11], [.313, .367, 13],
]
// Six existing vertices can follow a spray more closely by including a
// shoulder before its taper. The first three values are the base, shoulder
// and tip half-widths. The last value places the shoulder along the twig.
// Each envelope contains the measured silhouette and a filtering border.
const shoulders = [
  [.377,.314,.018,.64], [.387,.374,.018,.64], [.279,.394,.018,.58],
  [.463,.344,.021,.72], [.311,.374,.018,.54], [.362,.354,.018,.70],
  [.306,.364,.018,.70],
]

// Narrow secondary shoots carry alternating, lightly curved blades.
// Each slot stores its measured half-widths and actual leaf count.
const salix = [
  [.447,.417,20], [.453,.371,18], [.500,.404,17], [.456,.466,21],
  [.375,.303,16], [.272,.460,20], [.500,.266,14], [.377,.423,22],
]
// Two different pendants hang from the outer limbs of the willows
// across the water. Give each its own envelope, UV half and blade count.
const cascade = [[.336,.5,224],[.368,.5,228]]
const bladeU = 8 / 2048, bladeV = 520 / 2048, bladeScale = 1520 / 2048

// Conservative half widths fitted to the alpha contours at the bottom and
// top of each plate. Tapering the geometry skips empty pixels before shading.
const envelopes = {
  sakura:  [[.5, .42], [.49, .28]],
  maple:   [[.450, .500], [.320, .345]],
  pine:    [[.44, .28], [.46, .27]],
  sequoia: [[.50, .18], [.50, .33]],
  banyan:  [[.45, .39], [.49, .26]],
  baobab:  [[.48, .36], [.36, .39]],
  willow:  [[.48, .32], [.475, .35]],
}

// Size includes the petiole. On the largest species one blade represents a
// small flowering shoot, or a bundle of needles along a secondary axis.
export const habits = {
  dragon:  { length: .56, aspect: .072, pairs: 30, gravity: 0, retention: true, focus: .59 },
  sakura:  { length: .243, aspect: .62, pairs: 11, gravity: .54, retention: false, stalk: .15, focus: .128 },
  maple:   { length: .145, aspect: 1.10, pairs: 9, gravity: .13, retention: false, stalk: .293, focus: .17 },
  pine:    { length: .355, aspect: .91, pairs: 9, gravity: -.41, retention: true, focus: .267 },
  sequoia: { length: .81, aspect: .98, pairs: 10, gravity: -.16, retention: true, focus: .184 },
  banyan:  { length: .445, aspect: .73, pairs: 8, gravity: .29, retention: true, stalk: .171, focus: .239 },
  baobab:  { length: .385, aspect: .95, pairs: 7, gravity: .07, retention: false, stalk: .3125, focus: .258 },
  willow:  { length: .41, aspect: .26, pairs: 10, gravity: 1.36, retention: false, stalk: .08, focus: .171 },
}

export function shootRandom(seed, shoot) {
  // Keep every shoot stable when a neighbouring limb gets pruned.
  let n = (seed ^ Math.imul(shoot.branchId, 15485863) ^ (shoot.phase * 4294967295)) >>> 0
  return () => {
    n = Math.imul(n, 1664525) + 1013904223 >>> 0
    return n / 4294967296
  }
}

// Ahead of the main canopy, with enough headroom to see the whole leaf from
// +Z. The anchor point is the real end of the selected living twig.
function selectShoot(tree, height) {
  let best = null, bestScore = -Infinity
  for (const s of tree.shoots) {
    if (s.regrowth || s.shade || s.flank) continue
    const p = s.b
    const score = p.z - .25 * abs(p.x) - .38 * abs(p.y - .76 * height)
    if (score > bestScore) { best = s; bestScore = score }
  }
  return best
}

// Parametric surface used on the close blade and neighbouring leaves. Positive
// v runs along the midrib. Individual ridges fold away from each major vein.
function foldSurface(u, v, fold, curl, twist, maple) {
  const dy = v - .29, r = sqrt(u * u + dy * dy)
  const a = Math.atan2(u, dy)
  // Each of the nine fingers curls independently where it tapers. The
  // woody petiole follows the same surface and stays below the folds.
  const flutes = maple ? (.015 * cos(a * 10.5 + .77*r) - .004 * cos(a * 21) +
    .01 * sin(a * 5.1 + r * 8.7) + .054 * sin(2.8*a + r*7.1)*smoothTip(r)) *
    min(1, r * 3) * clamp(v * 19 - 4.88 + abs(u)*14) : 0
  return fold * (sqrt(u * u + .0005) - .02236) * (.42 + .58 * v) +
    curl * v * v + twist * u * v + flutes * clamp(v * 8) +
    (.0027 * sin(40 * u + 17 * v) + .003 * sin(21 * v - 8 * u)) * v
}

function smoothTip(r) {
  return THREE.MathUtils.smoothstep(r, .177, .68)
}

export function buildCanopy(tree, lod = tree.lod || 0, inspectable = true, gardenPlates = false) {
  if (tree.species === 'dragon') return buildRosettes(tree, lod, inspectable, shootRandom)
  const shoots = tree.shoots, species = tree.species
  const habit = habits[species] || habits.maple
  const maple = species === 'maple', willow = species === 'willow'
  const conifer = species === 'pine' || species === 'sequoia'
  const distant = lod >= 2
  // A bank willow leans into the path. Keep the shorter hanging sprays
  // while drawing it with the same simple shader as the far trees.
  const nearBank = willow && gardenPlates && distant && tree.biome === 'willow' &&
    (tree.groveIndex === 5 || tree.groveIndex === 0)
  const ribbon = willow && gardenPlates && (!distant || nearBank)
  const curtain = willow && gardenPlates && distant && !nearBank
  const fig = gardenPlates && species === 'banyan' && !distant
  const atlas = fig ? figTiles : curtain ? cascade : ribbon ? salix : sprays
  const crown = (maple || fig) && !distant
  const farMaple = gardenPlates && maple && distant
  const farFig = gardenPlates && species === 'banyan' && distant
  const figFolded = farFig && tree.biome === 'banyan' &&
    (tree.groveIndex === 2 || tree.groveIndex === 5)
  const companionPine = gardenPlates && distant && species === 'pine'
  // The three nearest shore pines use a finer crown on the same lightweight
  // woody axes. Each folded spray represents a single twig at this distance.
  const closePine = gardenPlates && species === 'pine' && tree.biome === 'pine' &&
    lod === 1 && tree.lod === 2
  // The shelterbelt renderer uses the original two far plates. Keep its
  // UV envelope and placement independent of the finer garden silhouettes.
  const [bot, top] = ribbon ? [.447,.429]
    : companionPine ? [.466, .276]
    : distant && maple && !gardenPlates ? [.5, .209]
    : (envelopes[species] || envelopes.maple)[distant ? 1 : 0]
  // A new terminal can extend the true bounds of the tree. Keep the
  // original light field, leaf scale and inspection target on that crown.
  const { height, width } = tree.geometry?.userData?.crownSize ?? tree
  const selected = distant || closePine || !inspectable ? null : selectShoot(tree, height)
  const terminalWillow = ribbon && selected?.tip != null
  const age = tree.age ?? 1
  const sprayAge = ribbon ? THREE.MathUtils.smoothstep(age, .047, .188) : 0
  const juvenile = .36 + .64 * THREE.MathUtils.smoothstep(age, 0, .16)
  const focusLength = min(.024 + max(0, height) * .19,
    habit.length * clamp(.57 + .55 * Math.pow(age, .38), .52, 1.08) * juvenile)
  // A healing cut adds individual opposite pairs. Budget these separately
  // so adding a new flush cannot resample the existing canopy or macro.
  let flush = 0, understory = 0, flanks = 0
  if (maple) for (const shoot of shoots) {
    if (shoot.regrowth) flush++
    else if (shoot.shade) understory++
  }
  // A small fork of a weeping shoot carries only a few pairs. Budget
  // these independently to keep the main curtain stable across edits.
  if (ribbon) for (const shoot of shoots) if (shoot.flank) flanks++
  const flankPairs = lod === 0 ? 4 : 2
  const flushGrid = lod === 0 ? 4 : 2
  const stalkVertices = lod === 0 ? 20 : 0
  const stalkIndices = lod === 0 ? 72 : 0
  const count = shoots.length - flush - understory - flanks
  const maxTris = nearBank ? 5760 : [135000, 33600, 2450][lod]
  const basePairs = distant ? 5 : closePine ? 11 : habit.pairs
  const quad = distant || count * basePairs * 7 > maxTris
  const pairs = clamp(Math.floor((maxTris - (distant ? 0 : 4900)) / max(1, count * (quad ? 4 : 8))), 1, basePairs)
  const coverage = farFig ? (figFolded ? 1.029 : 1.117) : nearBank ? .731 : companionPine ? .661 : closePine ? 1.283 : 1
  const sizeGain = min(1.76, sqrt(basePairs / pairs)) * coverage * (distant ? 3.52 : lod === 1 ? 1.39 : 1) *
    (!distant && species === 'baobab' ? 1.11 : 1)
  const grid = lod === 0 ? maple ? 62 : 44 : maple ? 34 : 22
  const twig = conifer && lod === 0
  const focalVertices = fig && lod===0 ? (grid+1)**2+1260 : twig ? (species === 'pine' ? 14400 : 11500) : (grid + 1) ** 2
  const focalIndices = fig && lod===0 ? grid*grid*6+6640 : twig ? (species === 'pine' ? 58800 : 43500) : grid * grid * 6
  const maxLeaves = count * pairs * 2 + understory * 4 + flanks * flankPairs * 2
  const buds = budBook(lod, maxLeaves + 2 * flush + 1)
  // At the inspection node the opposite pairs are individually folded
  // blades on woody petioles. Reserve these regardless of shoot order.
  const nodeGrid = 14
  const nodeBlades = selected && (maple || fig) && lod === 0 ? 2 * pairs : 0
  const vertices = maxLeaves * (quad && !companionPine && !figFolded ? 4 : 6) + (selected ? focalVertices + (ribbon ? 3200 : 1900) : 0)
    + nodeBlades * ((nodeGrid + 1) ** 2 + stalkVertices)
    + 2 * flush * ((flushGrid + 1) ** 2 + stalkVertices)
  const depth = maple && crown && gardenPlates ? crownDepth(tree) : null
  const shelter = depth && new Uint8Array(vertices)
  const pos = new Float32Array(vertices * 3)
  const pnOffset = companionPine ? new Float32Array(vertices * 3) : null
  const nor = new Float32Array(vertices * 3)
  const uv = new Float32Array(vertices * 2)
  const data = new Uint8Array(vertices * 4)
  const Index = vertices > 65535 ? Uint32Array : Uint16Array
  const indices = new Index(maxLeaves * (quad && !companionPine && !figFolded ? 6 : 12) + (selected ? focalIndices + (ribbon ? 16600 : 10500) : 0)
    + nodeBlades * (6 * nodeGrid ** 2 + stalkIndices)
    + 2 * flush * (6 * flushGrid ** 2 + stalkIndices))
  let nv = 0, ni = 0, leaves = 0, focus = null, detailed = 0
  const anchor = new V(), axis = new V(), side = new V(), perpendicular = new V()
  const normal = new V(), right = new V(), blade = new V()
  const ranges = []
  function record(branchId, start) {
    if (lod !== 0 || nv === start) return
    const last = ranges[ranges.length - 1]
    if (last?.branchId === branchId) last.count = nv - last.start
    else ranges.push({ branchId, start, count: nv - start })
  }

  function leaf(length, aspect, fold, curl, twist, grade, phase, light, segments = 0, spray = -1) {
    const contour = !ribbon && !segments && !quad && spray >= 0 ? (fig ? figShoulders : shoulders)[spray] : null
    const cols = segments || ((quad && !companionPine && !figFolded) || contour ? 1 : 2)
    const rows = segments || (contour ? 2 : 1)
    const width = length * aspect, initial = nv
    const hue = clamp(grade) * 255, shimmer = phase * 255
    const flutter = min(1, length / .29)
    const mirror = !segments && phase > .5 ? -1 : 1
    const lone = ribbon && spray < 0
    const whorl = companionPine || closePine ? (phase < .5 ? 1 : -1) *
      ((closePine ? .592 : .932) + .313 * (grade - .5)) : 0
    const secondTile = (farMaple || farFig) && phase >= 64 / 255 && phase < 192 / 255
    let su = bladeU, sv = bladeV, sw = bladeScale, sh = bladeScale
    if (curtain) {
      su = spray * .5
      sv = 0
      sw = .5
      sh = 1
    } else if (ribbon) {
      // The first column is a full-height macro blade. The remaining
      // four contain hanging branchlets, each with its own narrow rim.
      su = (lone ? 16 : 530 + spray % 4 * 384) / 2048
      sv = (lone ? 16 : 18 + (spray < 4 ? 1024 : 0)) / 2048
      sw = (lone ? 480 : 348) / 2048
      sh = (lone ? 2016 : 988) / 2048
    } else if (spray >= 0) {
      su = ((spray < 4 ? spray : 3) * 512 + 12) / 2048
      sv = ((spray < 4 ? 0 : spray - 3) * 512 + 12) / 2048
      sw = sh = 488 / 2048
    }
    const base = spray < 0 ? bot : atlas[spray][0], tip = spray < 0 ? top : atlas[spray][1]
    if (lone) {
      fold *= .42
      twist *= .33
    }
    for (let j = 0; j <= rows; j++) {
      const v = contour && j === 1 ? contour[3] : j / rows
      const rim = segments ? 1 : farFig ? .936-.236*v : contour ? 2 * contour[j] : 2 * (base + v * (tip - base))
      for (let i = 0; i <= cols; i++) {
        const u = (i / cols - .5) * rim, absX = abs(u)
        let z, slopeX, slopeY
        if (segments) {
          z = foldSurface(u, v, fold, curl, twist, maple)
          if (fig) z += figFold(u,v)
          slopeX = (foldSurface(u + .002, v, fold, curl, twist, maple) + (fig ? figFold(u+.002,v) : 0) - z) * 500 / aspect
          slopeY = (foldSurface(u, v + .002, fold, curl, twist, maple) + (fig ? figFold(u,v+.002) : 0) - z) * 500
        } else {
          z = fold * absX * v + twist * u * v + curl * v
          slopeX = (fold * Math.sign(u) * v + twist * v) / aspect
          slopeY = fold * absX + curl * (2 * v - .25) + twist * u
          if (figFolded) {
            // A short crosswise fold carries a broken silhouette and
            // avoids a flat edge on the two nearest branches in the grove.
            const tilt = (.367+.114*grade)*(phase < .5 ? -1 : 1)
            z += tilt*(absX*(.729+.31*v)-.146*v)
            slopeX += Math.sign(u)*tilt*(.729+.31*v)/aspect
            slopeY += tilt*(.31*absX-.146)
          }
          if (companionPine || closePine) {
            // The outer needle fans wrap around their twig. Keeping a
            // central ridge lets the edge-on sprays retain their volume.
            const crest = whorl * (.593 + .614*v)
            z += absX * crest - .156 * whorl * v
            slopeX += Math.sign(u) * crest / aspect
            slopeY += whorl * (.614*absX - .156)
          }
        }
        const x = width * u, y = v * length, bend = z * length
        const inv = 1 / sqrt(1 + slopeX * slopeX + slopeY * slopeY)
        const p = nv * 3
        pos[p]   = anchor.x + right.x * x + blade.x * y + normal.x * bend
        pos[p+1] = anchor.y + right.y * x + blade.y * y + normal.y * bend
        pos[p+2] = anchor.z + right.z * x + blade.z * y + normal.z * bend
        if (pnOffset) {
          // Scale each needle spray around its twig, leaving the attachment
          // fixed even when its host has been stretched to fit the grove.
          pnOffset[p] = pos[p] - anchor.x
          pnOffset[p+1] = pos[p+1] - anchor.y
          pnOffset[p+2] = pos[p+2] - anchor.z
        }
        nor[p]   = (normal.x - right.x * slopeX - blade.x * slopeY) * inv
        nor[p+1] = (normal.y - right.y * slopeX - blade.y * slopeY) * inv
        nor[p+2] = (normal.z - right.z * slopeX - blade.z * slopeY) * inv
        if (farFig) {
          const half = (secondTile ? .47 : .444)-.118*v
          uv[nv * 2] = (secondTile ? .75 : .25)+mirror*(i/cols-.5)*half
        } else if (farMaple) {
          // Alternate two different maple boughs independently of the
          // left/right mirror. Fit each UV envelope to the outer leaves
          // without stretching the cross section of the living branch.
          const half = secondTile ? .398 - .044*v : .459 - .101*v
          uv[nv * 2] = (secondTile ? .75 : .25) + mirror * (i / cols - .5) * half
        } else uv[nv * 2] = crown || ribbon || curtain ? su + (mirror * u + .5) * sw : mirror * u + .5
        uv[nv * 2 + 1] = crown || ribbon ? sv + v * sh : v
        data[nv * 4] = hue
        data[nv * 4 + 1] = shimmer
        data[nv * 4 + 2] = 255 * clamp(light * (.82 + .18 * v))
        data[nv * 4 + 3] = 255 * clamp(flutter * v * (.80 + .4 * absX))
        nv++
      }
    }
    // The inspection petiole is a physical stem. Keep the underlying
    // cutout clear of the stem until just beneath the leaf insertion.
    const first = fig && (segments === grid || segments === nodeGrid)
      ? Math.floor(segments * .154) : 0
    for (let j = first; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const p = initial + j * (cols + 1) + i, q = p + cols + 1
        indices[ni++] = p; indices[ni++] = p + 1; indices[ni++] = q
        indices[ni++] = q; indices[ni++] = p + 1; indices[ni++] = q + 1
      }
    }
    // The two distant maple crowns have fixed numbers of small blades.
    // Keep their seasonal count in lockstep with the actual sampled tile.
    leaves += farFig ? (secondTile ? 89 : 74) : farMaple ? (secondTile ? 122 : 125) : spray < 0 ? 1 : atlas[spray][2]
  }

  // The axial centre of the petiole follows the same shallow arc as the
  // corresponding channel in the blade plate. Roll a glossy, tapered tube
  // around it to catch grazing light and join it to the node on the twig.
  function petiole(length, aspect, vEnd, steps = 0) {
    const fresh = steps !== 0
    const cols = fresh ? 4 : 9, rows = fresh ? 3 : 17, bud = fresh ? 0 : 5
    const stride = steps + 1, leafStart = nv - stride * stride
    const scale = max(.66, aspect)
    let prev = nv
    for (let i = -bud; i <= rows; i++) {
      // A small spherical swelling at the node rounds the attachment and
      // covers the finite joint between the twig and the paired leaves.
      const neck = bud ? min(0, i / bud) * (PI * .5 - .013) : 0
      const t = max(0, i / rows), u = 22 * t * (1 - t) / 1024, v = vEnd * t
      const axial = v + .0118 * scale * sin(neck) - (fig && fresh ? .014*(1-t) : 0)
      let z
      if (fresh) {
        // Follow the actual triangle under the vein of a new blade. The
        // four rings stay on that plane even at the strongest twist.
        const row = Math.floor(v * steps), fy = v * steps - row, fx = u * steps
        const p = 3 * (leafStart + row * stride + steps / 2), q = p + 3 * stride
        const x = pos[p] * (1-fy-fx) + pos[p+3] * fx + pos[q] * fy - anchor.x
        const y = pos[p+1] * (1-fy-fx) + pos[p+4] * fx + pos[q+1] * fy - anchor.y
        const h = pos[p+2] * (1-fy-fx) + pos[p+5] * fx + pos[q+2] * fy - anchor.z
        z = (normal.x*x + normal.y*y + normal.z*h) / length
      } else z = foldSurface(u, v, ribbon ? -.0924 : -.22, -.064, ribbon ? .0825 : .25, maple)
      const flare = .8 * Math.exp(-21 * t) + .3 * Math.exp(-14 * (1 - t))
      const radius = fresh ? length * scale * (fig ? 1.241 : 1) * (.0096 - .0037 * t) * (1 + .49 * flare) * (steps === nodeGrid ? .84 : 1) :
        length * scale * (fig ? 1.426 : 1) * (.0065 - .0014 * t) * (1. + flare) * cos(neck)
      const row = nv
      for (let j = 0; j <= cols; j++) {
        const a = 2 * PI * j / cols
        const x = length * aspect * u + cos(a) * radius
        const y = length * axial, bend = length * z + sin(a) * radius
        const p = nv * 3
        pos[p]   = anchor.x + right.x * x + blade.x * y + normal.x * bend
        pos[p+1] = anchor.y + right.y * x + blade.y * y + normal.y * bend
        pos[p+2] = anchor.z + right.z * x + blade.z * y + normal.z * bend
        nor[p]   = (right.x * cos(a) + normal.x * sin(a)) * cos(neck) + blade.x * sin(neck)
        nor[p+1] = (right.y * cos(a) + normal.y * sin(a)) * cos(neck) + blade.y * sin(neck)
        nor[p+2] = (right.z * cos(a) + normal.z * sin(a)) * cos(neck) + blade.z * sin(neck)
        // On the dissected leaf the petiole is just ten texels wide. Give
        // the tube its own small UV chart on the solid central insertion.
        // Vary it around the circumference so a single vein never maps
        // into a dark loop all the way around a cylindrical stem.
        const veinU = .5 + .00113 * cos(a * 2 + .78) + .00072*t
        uv[nv*2] = ribbon ? (16 + (.5 + u) * 480) / 2048 : crown ? bladeU + (fig ? .5+u : veinU) * bladeScale : .5 + u
        const sampleV = fig ? .006+.161*t : crown ? .295 + .0053*t + .00083*sin(a) : max(.002, v)
        uv[nv*2+1] = ribbon ? (16 + (.032 + .032*t) * 2016) / 2048 : crown ? bladeV + sampleV * bladeScale : sampleV
        data[nv*4] = crown ? 69 + 44*t + 19*sin(a-.32) : 36 + 48*t + 16*sin(a-.32)
        data[nv*4+1] = fresh ? data[leafStart*4+1] : .367 * 255
        data[nv*4+2] = 128 + 102 * t - (crown ? 30 : 72) * Math.exp(-13 * t)
        data[nv*4+3] = 255 * min(1, length / .29) * .8 * v
        if (i > -bud && j < cols) {
          const p = prev + j, q = row + j
          indices[ni++] = p; indices[ni++] = q; indices[ni++] = p + 1
          indices[ni++] = q; indices[ni++] = q + 1; indices[ni++] = p + 1
        }
        nv++
      }
      prev = row
    }
  }

  if (selected) {
    anchor.copy(selected.b)
    normal.set(.245, -.24, .94).normalize()
    blade.set(-.304, .95, .32).normalize()
    if (terminalWillow) {
      normal.set(.318,.119,.946).normalize()
      blade.set(-.601,-.779,.307).normalize()
    }
    right.crossVectors(blade, normal).normalize()
    blade.crossVectors(normal, right).normalize()
    const len = min(terminalWillow ? .15 : habit.focus, focusLength * 1.084)
    const center = anchor.clone().addScaledVector(blade, .523 * len).addScaledVector(normal, -.015 * len)
    focus = { position: center, up: blade.clone(), normal: normal.clone(), size: len, branchId: selected.branchId }
    if (twig) {
      const shoot = focusShoot({ pine: species === 'pine', anchor, blade, right, length: len, focus, selected,
        rng: shootRandom(tree.seed, selected), pos, nor, uv, data, indices })
      nv = shoot.nv
      ni = shoot.ni
      leaves++
    } else {
      const aspect = ribbon ? .163 : willow ? .221 : habit.aspect
      leaf(len, aspect, -.22, -.064, .25, .399, .367, 1.05, grid)
      if (habit.stalk) petiole(len, aspect, habit.stalk)
      if (fig && lod===0) {
        focus.fruit = anchor.clone()
        const axil=figNode({anchor,blade,right,normal,length:len,pos,nor,uv,data,indices,nv,ni})
        nv=axil.nv
        ni=axil.ni
      }
    }
    focus.faces = ni / 3
    record(selected.branchId, 0)
    buds?.add(nv, shoots.indexOf(selected), 1)
  }

  for (let site = 0; site < shoots.length; site++) {
    const shoot = shoots[site]
    const start = nv
    const rng = shootRandom(tree.seed, shoot)
    const { a, b, vigor, phase } = shoot
    axis.subVectors(b, a).normalize()
    if (maple && shoot.regrowth && axis.y > -.9999) {
      // Carry the transverse axis through a vertical tangent by the shortest
      // rotation from +Y. A reference-axis switch here could put three
      // successive pairs in the same plane on an upright sprout.
      const k = axis.x / (1 + axis.y)
      side.set(1 - k * axis.x, -axis.x, -k * axis.z)
    } else side.crossVectors(abs(axis.y) > .96 ? east : upAxis, axis).normalize()
    perpendicular.crossVectors(axis, side).normalize()
    const terminal = terminalWillow && shoot === selected
    const flank = ribbon && shoot.flank
    const n = flank ? max(1, Math.ceil(flankPairs * clamp(.49 + .43*vigor + .13*rng()) * juvenile)) :
      shoot.shade ? 1 + Math.floor(1.52 * rng()) :
      max(1, Math.ceil(pairs * clamp(.48 + vigor * .47 + rng() * .16) * juvenile))
    const size = focusLength * sizeGain * (.81 + .26 * vigor) * (.9 + .22 * rng())
    const treeLight = clamp(.46 * b.y / max(.1, height) + 1.24 * Math.hypot(b.x, b.z) / max(.1, width))
    const light = .32 + .44 * treeLight + .26 * vigor
    const patch = .47 + .121 * sin(2.09 * b.x + .6 * b.z) + .118 * sin(b.y * 3.1 + 1.9 * b.z) +
      .269 * (phase - .5) + .35 * (treeLight - .58)
    if (maple && shoot.regrowth) {
      // New maple nodes carry two leaves meeting at one insertion. The
      // growth model rotates each successive pair by about a quarter turn.
      const t = .913 + .05 * rng(), turn = phase * 2 * PI
      const reach = .048 + .031 * THREE.MathUtils.smoothstep(a.distanceTo(b), .024, .123)
      anchor.lerpVectors(a, b, t)
      for (let sign = -1; sign <= 1; sign += 2) {
        blade.copy(axis).multiplyScalar(.24 + .4 * rng())
          .addScaledVector(side, sign * cos(turn)).addScaledVector(perpendicular, sign * sin(turn))
        blade.y -= .052 + .137 * rng()
        blade.normalize()
        right.crossVectors(blade, abs(blade.y) > .985 ? east : upAxis).normalize()
        right.applyAxisAngle(blade, sign * (.34 + .62 * rng()))
        normal.crossVectors(right, blade).normalize()
        const length = reach * (.88 + .11 * vigor + .133 * rng())
        const grade = .49 + .46 * patch + .204 * rng()
        const aspect = 1.02 + .135 * rng()
        leaf(length, aspect, -.21 + .078 * rng(), -.118 + .095 * rng(),
          (rng() - .5) * .41, grade, rng(), .64 + .39 * light + .105 * rng(), flushGrid)
        if (stalkVertices) petiole(length, aspect, .304, flushGrid)
        buds.add(nv, site, t)
      }
      record(shoot.branchId, start)
      continue
    }
    // Long hanging shoots can cross the lens although both ends are
    // outside its field. Measure the nearest point on the live internode.
    const interval = ribbon ? a.distanceTo(b) : 0
    let atLens = false
    if (ribbon && focus) {
      const t = clamp(anchor.subVectors(focus.position,a).dot(axis), 0, interval)
      atLens = anchor.copy(a).addScaledVector(axis,t).distanceToSquared(focus.position) < .527**2
    }
    const nearLeaf = !shoot.shade && focus && (fig && shoot===selected || (ribbon ?
      shoot === selected || atLens :
      a.distanceToSquared(focus.position) < (focusLength * 3.1) ** 2))
    const depthAtShoot = depth && !nearLeaf ? depth[site] : 0
    const pendulous = ribbon && !nearLeaf && axis.y < -.14
    const redwood = species === 'sequoia' && !distant && !nearLeaf
    const maturity = crown && !nearLeaf ? THREE.MathUtils.smoothstep(age, .092, .32) : 0
    for (let j = 0; j < n; j++) {
      const t = clamp((j + .52 + rng() * .47) / n)
      const angle = phase * 2 * PI + j * (maple ? PI * .5 : 2.39996) + (rng() - .5) * .43
      for (let sign = -1; sign <= 1; sign += 2) {
        const attachment = maple ? t : clamp(t + .24 * sign / n)
        anchor.lerpVectors(a, b, attachment)
        const turn = angle + (maple ? 0 : sign * .43)
        blade.copy(axis).multiplyScalar(.18 + .73 * rng())
          .addScaledVector(side, sign * cos(turn)).addScaledVector(perpendicular, sign * sin(turn))
        blade.y -= habit.gravity + .39 * (rng() - .5)
        if (maple) blade.y *= .77
        if (pendulous) blade.y *= 1.26 + .27 * vigor
        if (curtain) blade.y *= 1.62
        const close = nearLeaf && anchor.distanceToSquared(focus.position) < (focusLength * 1.64) ** 2
        // Lay the leaf on the opposite side just behind the focus
        // plane, anchored to a separate node of this very twig.
        const partner = terminal && j === n - 1 && sign === 1
        if (partner) blade.set(.641,-.832,-.254)
        else if (close) {
          // Keep the neighbouring whorl behind the specimen, rooted to the
          // same stem. Scatter its leaves instead of clipping a hole in them.
          blade.z = min(blade.z, -.44 - .4 * rng())
          blade.y -= .35
        }
        blade.normalize()
        right.crossVectors(blade, abs(blade.y) > .985 ? east : upAxis).normalize()
        right.applyAxisAngle(blade, (rng() - .5) * (conifer || distant ? 3.14 : 1.71))
        if (terminal && j >= n - 2) {
          // Vary the bank of the folded blades at the terminal node so
          // their slender edges remain distinct when inspected together.
          right.crossVectors(blade, focus.normal).normalize()
          right.applyAxisAngle(blade, partner ? .379 : (sign < 0 ? -.827 : .682))
        }
        normal.crossVectors(right, blade).normalize()
        const length = (close ? min(size, focus.size * .97) : size) * (.71 + .48 * rng()) * (close ? .9 : 1)
        const width = (distant && !nearBank ? willow ? .68 : 1 : habit.aspect) * (.83 + .31 * rng())
        const curl = -.21 + .24 * rng()
        const twist = (rng() - .5) * .63
        const grade = patch + .40 * (rng() - .5)
        const shade = light * (.81 + .3 * rng())
        const atNode = nodeBlades > 0 && shoot === selected
        const detail = atNode ? nodeGrid : ribbon && nearLeaf && detailed < 56 ? 6 :
          close && detailed < 24 ? 7 : 0
        if (detail) detailed++
        const fold = -.25 + .31 * rng(), flutter = rng()
        // Change from a simple blade to a compound spray at a stable age
        // for each shoot. Never re-roll an existing spray as the tree grows.
        const plume = ribbon && !nearLeaf && flutter < .876 * sprayAge ?
          (Math.imul(flutter * 4294967296, 2246822519) >>> 0) % salix.length : -1
        const spray = curtain ? (flutter >= .25 && flutter < .75 ? 1 : 0) :
          ribbon ? plume : !shoot.shade && flutter < (lod === 1 ? .914 : .884) * maturity ?
          (Math.imul(flutter * 4294967296, 2246822519) >>> 0) % (fig ? figTiles.length : sprays.length) : -1
        const sizeFactor = shoot.shade ? .408 : spray >= 0 ? 1.304 : 1 - .434 * maturity
        // A redwood bough bears tapering sprays of awl-like scales. Retain
        // the same projected area while biasing the outer sprays lengthwise.
        const pine = species === 'pine'
        const before = leaves
        if (twig && shoot === selected && j >= n-(pine ? 2 : 1)) {
          const stem = focusShoot({ pine, anchor, blade, right, length: focus.size, lateral: true,
            rng: shootRandom(tree.seed ^ (sign * 15191) ^ (pine ? 31541 * j : 0), shoot), pos, nor, uv, data, indices, nv, ni })
          nv = stem.nv
          ni = stem.ni
          leaves++
        } else if (fig) {
          // Small alternating blades by the inspection node, then fans
          // of five or six leaves as the mature crown closes overhead.
          const tuft = spray >= 0
          const reach = atNode ? min(length,focus.size*.87)*(.729+.144*flutter) :
            nearLeaf ? min(length,.226)*(.864+.137*flutter) :
            length*(tuft ? 1.256 : 1.-.447*maturity)
          if (atNode) {
            right.applyAxisAngle(blade,sign*(.497+.213*sin(angle)))
            normal.crossVectors(right,blade).normalize()
          }
          leaf(reach,width*(tuft ? 1.272 : 1.),fold-(tuft ? .012 : .094),
            curl-(tuft ? .037 : .066),twist*(tuft ? 1.13 : .734),
            grade*.846+.054,flutter,shade*(atNode ? .829 : 1.),detail,spray)
          if (atNode) petiole(reach,width,.171,detail)
        } else if (atNode) {
          // Shorter blades below the tip turn away on alternate sides.
          // The petiole follows the actual surface of the curved blade.
          const reach = length * (.63 + .22 * flutter)
          const bank = sign * (.77 + .29 * sin(4 * j + angle))
          right.applyAxisAngle(blade, bank)
          normal.crossVectors(right, blade).normalize()
          leaf(reach, width, fold - .124, curl - .077, twist * .73,
            .319 + .37 * grade + .099 * sign, flutter, shade * .74, detail)
          petiole(reach, width, .295, detail)
        } else if (ribbon) {
          // Open a light fan on alternating internodes. Near the lens
          // the same node carries individual, subtly folded leaves.
          // The longest hanging shoots taper into a fine irregular
          // fringe. The secondary twigs carry thinner blades, while
          // individual leaves near the lens keep their full size.
          const end = shoot.tip == null ? 0 : THREE.MathUtils.smoothstep(
            shoot.tip + (attachment-.5)*.249, .62, .998)
          const reach = flank ? .651 + .191*clamp(interval/.49) : 1.056
          const fresh = .079*end + (flank ? .042 : 0)
          const wisp = plume >= 0
          const bladeLength = partner ? .684*focus.size : wisp ? length * reach * (1.-.24*end) :
            min(length, .139 + .023*flutter) * (.88 + .13*grade)
          const slender = partner ? .153 : width * (wisp ? 1.439-.208*end : .624)
          leaf(bladeLength, slender, partner ? -.227 : fold, partner ? -.073 : curl-(wisp ? .047 : .017), twist,
            partner ? .226 : grade*.954 + .026 + fresh, flutter, partner ? .768 : shade*(.953+.033*end), detail, plume)
        } else if (curtain) {
          leaf(length*.924, width*.749, fold*.72, curl*.78, twist*.81,
            grade, flutter, shade*.874, 0, spray)
        } else if (redwood) leaf(length * 1.145, width * .763, fold, curl, twist,
          .78 * grade + .082, flutter, shade, detail)
        else leaf(length * sizeFactor, width, fold, curl, twist, grade, flutter, shade, detail, spray)
        buds?.add(nv, site, attachment, leaves - before)
      }
    }
    record(shoot.branchId, start)
    if (shelter && depthAtShoot) shelter.fill(depthAtShoot,start,nv)
  }
  const geometry = new THREE.BufferGeometry()
  if (shelter) geometry.setAttribute('crownShade', new THREE.BufferAttribute(shelter.subarray(0,nv),1,true))
  geometry.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, nv * 3), 3))
  if (pnOffset) geometry.setAttribute('pnOffset', new THREE.BufferAttribute(pnOffset.subarray(0, nv * 3), 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, nv * 3), 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, nv * 2), 2))
  geometry.setAttribute('leafData', new THREE.BufferAttribute(data.subarray(0, nv * 4), 4, true))
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, ni), 1))
  geometry.computeBoundingSphere()
  geometry.boundingSphere.radius += .035 * tree.height
  geometry.userData.leafCount = leaves
  if (lod === 0) geometry.userData.ranges = ranges
  buds?.finish(geometry)
  // Reuse the medium-distance texture for the two riverbank specimens.
  // Geometry and sunlight still use the low-cost distant profile.
  return { geometry, focus, plateLod: nearBank ? 1 : lod }
}
