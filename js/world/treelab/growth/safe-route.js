// A profile of the wood along a walk. At each station we protect the whole
// vertical segment from crouched to standing eye so changing height anywhere
// along the rail does not expose an untested strip between the two cameras.
const { min, max, abs, sqrt, ceil, floor } = Math
const BLOCK = 16
const STEP = 2
const LANE = .074
const unit = v => min(1, max(0, v))

function corridor(tree, route, width, leafy) {
  const { path, low } = route
  const blocks = []
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < path.length; i += BLOCK) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (let j = i; j < min(path.length, i + BLOCK); j++) {
      const p = path[j]
      x0 = min(x0, p.x); x1 = max(x1, p.x)
      z0 = min(z0, p.z); z1 = max(z1, p.z)
      lo = min(lo, low[j].y); hi = max(hi, p.y)
    }
    blocks.push({ x0:x0-width, x1:x1+width, z0:z0-width, z1:z1+width, segments:[] })
  }
  const shoots = new Set()
  if (leafy) for (const shoot of tree.shoots) shoots.add(shoot.branchId)
  for (const branch of tree.branches) {
    const { points, radii } = branch
    const leaf = shoots.has(branch.id)
    // Include the reach of leaves and blossoms without visiting each petal.
    const allowance = leaf ? .35 : .222
    for (let j = 1; j < points.length; j++) {
      const a = points[j-1], b = points[j]
      const r = 1.12 * max(radii[j-1], radii[j]), d = r + allowance
      if (min(a.y,b.y) > hi + d + .42 || max(a.y,b.y) < lo - d - .42) continue
      const x0 = min(a.x, b.x)-d, x1 = max(a.x, b.x)+d
      const z0 = min(a.z, b.z)-d, z1 = max(a.z, b.z)+d
      let part
      for (const cell of blocks) {
        if (x0 > cell.x1 || x1 < cell.x0 || z0 > cell.z1 || z1 < cell.z0) continue
        if (!part) {
          const x = b.x-a.x, y = b.y-a.y, z = b.z-a.z
          const span = x*x+z*z
          part = { a, x,y,z, x0,x1,z0,z1, r, allowance, flat:1/(span||1), full:1/(span+y*y||1) }
        }
        cell.segments.push(part)
      }
    }
  }
  return blocks
}

function penalty(parts, x, z, bottom, top) {
  let total = 0
  for (let j = 0; j < parts.length; j++) {
    const b = parts[j]
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue
    const dx = x - b.a.x, dz = z - b.a.z
    const projection = dx*b.x + dz*b.z
    let t = unit(projection*b.flat)
    const h = b.a.y + t*b.y
    if (h < bottom || h > top) {
      const end = h < bottom ? bottom : top
      t = unit((projection + (end - b.a.y)*b.y)*b.full)
    }
    const py = b.a.y + t*b.y
    const u = dx - t*b.x, v = dz - t*b.z, w = max(0, bottom-py, py-top)
    const d = sqrt(u*u + v*v + w*w) - b.r
    if (d >= b.allowance) continue
    const outer = b.allowance - d, inner = max(0, .19 - d)
    total = max(total, 210*outer*outer + 7900*inner*inner)
  }
  return total
}

function shift(route, blocks, ground, first, last, lanes, offsets) {
  // Dynamic programming across a short grid of lateral offsets. The walker
  // can move by at most one lane per station. Each sidestep costs a little
  // extra, so nearby branches can share a single detour.
  const { path, low, bed } = route
  const n = ceil((last-first)/STEP), width = 2*lanes+1
  const trace = new Int16Array((n+1)*width)
  let current = new Float64Array(width), next = new Float64Array(width)
  for (let k = 0; k <= n; k++) {
    const i = min(last, first+k*STEP), p = path[i]
    const a = path[max(0,i-2)], b = path[min(path.length-1,i+2)]
    const step = LANE / (Math.hypot(b.x-a.x,b.z-a.z) || 1)
    const nx = (a.z-b.z)*step, nz = (b.x-a.x)*step
    const parts = blocks[floor(i/BLOCK)].segments
    for (let j = 0; j < width; j++) {
      const lane = j - lanes
      const x = p.x + lane*nx, z = p.z + lane*nz
      const floorShift = lane ? ground(x,z)-bed[i] : 0
      const hazard = penalty(parts,x,z,low[i].y+floorShift,p.y+floorShift)
      let previous = j, best = current[j]
      if (j && current[j-1]+.11 < best) { previous = j-1; best = current[j-1]+.11 }
      if (j+1 < width && current[j+1]+.11 < best) { previous = j+1; best = current[j+1]+.11 }
      const edge = ((!k && first) || (k === n && last < path.length-1)) && lane
      next[j] = edge ? Infinity : best + hazard + .003*lane*lane + .33*abs(floorShift)
      trace[k*width+j] = previous
    }
    const swap = current; current = next; next = swap
  }
  let j = lanes
  for (let q = 0; q < width; q++) if (current[q] < current[j]) j = q
  for (let k = n; k >= 0; k--) {
    const i = min(last, first+k*STEP), previous = trace[k*width+j]
    offsets[i] = (j-lanes)*LANE
    if (k && i > first+(k-1)*STEP+1) offsets[i-1] = (j+previous-2*lanes)*LANE*.5
    j = previous
  }
}

// Carry clearance over a stone into the approach and departure instead of
// a one-frame lift. A sidestep may also bring the rail closer to a stone.
function liftOverStones({ path, low, spacing }) {
  for (const rail of [path,low]) {
    const step = spacing*.56
    for (let i = 1; i < rail.length; i++) rail[i].y = max(rail[i].y,rail[i-1].y-step)
    for (let i = rail.length-2; i >= 0; i--) rail[i].y = max(rail[i].y,rail[i+1].y-step)
  }
}

// Called once before walking. Keep the route's sampling closure and timing.
// The initial clearance test leaves an unobstructed composition untouched.
export function safeRoute(route, tree, ground, surface, obstacles=[]) {
  if (!route || !tree?.branches?.length) return route
  if (obstacles.length) liftOverStones(route)
  const { path, low, bed, spacing } = route
  const lanes = tree.species === 'maple' ? 7 : 12
  const blocks = corridor(tree, route, lanes*LANE, surface?.foliage?.visible ?? true)
  const margin = ceil(1.46 / spacing)
  let first = -1, last = -1, offsets
  for (let i = 0; i < path.length; i++) {
    const p = path[i]
    if (!penalty(blocks[floor(i/BLOCK)].segments,p.x,p.z,low[i].y,p.y)) continue
    if (!offsets) offsets = new Float64Array(path.length)
    if (first < 0 || i-margin > last) {
      if (first >= 0) shift(route, blocks, ground, first, last, lanes, offsets)
      first = max(0,i-margin)
    }
    last = min(path.length-1,i+margin)
  }
  if (!offsets) return route
  shift(route, blocks, ground, first, last, lanes, offsets)
  // Follow a smoothed offset normal to the original path. The signed change
  // in terrain height preserves the eye clearance already set by the camera.
  const base = path.map(p=>p.clone())
  for (let i = 0; i < path.length; i++) {
    let d = 0, weight = 0
    for (let j = max(0,i-5); j <= min(path.length-1,i+5); j++) {
      const factor = 6-abs(i-j)
      d += offsets[j]*factor
      weight += factor
    }
    if (!d) continue
    const a = base[max(0,i-2)], b = base[min(path.length-1,i+2)]
    d /= weight * (Math.hypot(b.x-a.x,b.z-a.z) || 1)
    const x = base[i].x + (a.z-b.z)*d, z = base[i].z + (b.x-a.x)*d
    const floorY = ground(x,z)
    let clearance = floorY + .11
    for (const stone of obstacles) {
      const r = stone.radius + .36
      const u = unit(2 - 2*Math.hypot(x-stone.x,z-stone.z)/r)
      clearance = max(clearance, floorY + (stone.y+1.16*stone.radius+.24-floorY)*u*u*(3-2*u))
    }
    for (const camera of [path[i],low[i]]) {
      camera.set(x,max(clearance,camera.y+floorY-bed[i]),z)
    }
    bed[i] = floorY
  }
  if (obstacles.length) liftOverStones(route)
  return route
}
