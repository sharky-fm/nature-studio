import { blackPineShoot } from './pinus.js'
import { Vector3 as V } from 'three'

const { PI, sin, cos, min, max } = Math
const tau = 2 * PI
const supports = new WeakMap()
export const needleSupports = focus => supports.get(focus)

// True three-dimensional fascicles and overlapping pointed scales on the
// inspected shoot. They share the crown's material, wind and indexed buffers.
// Sample intact tissue in the centre of each plate. Shape and lighting come
// from the geometry, so the needles also cast the corresponding thin shadows.
export function focusShoot({ pine, anchor, blade, right, length, rng, pos, nor, uv, data, indices, focus, selected,
  lateral=false, nv=0, ni=0 }) {
  const u = (pine ? 391.5 : 396.5) / 768
  const v = 1 - (pine ? 443.5 : 308.5) / 768
  const radial = new V(), sample = new V()
  const contacts = []
  if (focus) supports.set(focus, { shoot: selected, contacts })
  function vertex(p, n, grade, light, flutter, tissue=94) {
    p.toArray(pos, nv * 3)
    n.toArray(nor, nv * 3)
    uv[nv * 2] = u
    uv[nv * 2 + 1] = v
    data[nv * 4] = 255 * min(1, max(0, grade))
    data[nv * 4 + 1] = tissue
    data[nv * 4 + 2] = 255 * min(1, light)
    data[nv * 4 + 3] = min(255, flutter)
    return nv++
  }
  function triangle(a, b, c) {
    indices[ni++] = a
    indices[ni++] = b
    indices[ni++] = c
  }
  function ring(p, e, f, radius, sides, phase, grade, light, flutter, tissue=94) {
    const first = nv
    for (let k = 0; k < sides; k++) {
      const azimuth = k * tau / sides + phase
      radial.copy(e).multiplyScalar(cos(azimuth)).addScaledVector(f, sin(azimuth))
      sample.copy(p).addScaledVector(radial, radius)
      vertex(sample, radial, grade + .034 * sin(azimuth), light, flutter, tissue)
    }
    return first
  }
  function join(a, b, sides) {
    for (let k = 0; k < sides; k++) {
      const l = (k + 1) % sides
      triangle(a+k, b+k, a+l)
      triangle(b+k, b+l, a+l)
    }
  }
  function cap(last, tip, sides) {
    for (let k = 0; k < sides; k++) triangle(last+k, tip, last+(k+1)%sides)
  }
  // Each axis has its own gently deflected centreline. Use the same curve
  // for the core and all points of insertion, including side branchlets.
  function axis(start, direction, outward, span, width, bend, level) {
    const e = outward.clone().addScaledVector(direction, -outward.dot(direction)).normalize()
    const f = e.clone().cross(direction).normalize()
    const curl = .032 * (rng() - .5), wobble = rng() * tau
    const r = t => width * (.99 - .62 * t)
    const point = t => start.clone().addScaledVector(direction, span * t)
      .addScaledVector(e, span * (bend * t * t + .018 * sin(6.2 * t) * t))
      .addScaledVector(f, span * (curl * t + .011 * sin(wobble + 4.3 * t) * t))
    const rows = level === 0 ? 19 : level === 1 ? 8 : 4
    const sides = level === 0 ? 7 : 4
    let last
    for (let k = 0; k <= rows; k++) {
      const t = k / rows
      const here = ring(point(t), e, f, r(t), sides, t * .35, .27 + .245 * t, .61 + .14 * t, 0, pine ? 98 : 94)
      if (k) join(last, here, sides)
      last = here
    }
    cap(last, vertex(point(1.014), direction, .67, .91, 0, pine ? 98 : 94), sides)
    return { point, r, e, f, direction, span }
  }
  function spoke(core, angle) {
    return core.e.clone().multiplyScalar(cos(angle)).addScaledVector(core.f, sin(angle))
  }
  function scales(core, startAngle, maturity) {
    const n = Math.ceil(148 * core.span / length)
    const edge = new V(), nrm = new V()
    for (let k = 0; k < n; k++) {
      const t = (k + .39 * rng()) / n
      // The three ranks precess slightly around the axis. Seated bases
      // overlap and only the sharply keeled distal tip turns outwards.
      const angle = startAngle + k * tau / 3 + .82 * t + .21 * rng()
      const out = spoke(core, angle), side = spoke(core, angle + PI * .5)
      const span = length * (.028 + .013 * rng()) * maturity
      const radius = core.r(t)
      const width = (.18 + .09 * rng()) * span
      const shine = .32 + .26 * t + .17 * rng()
      const origin = core.point(t).addScaledVector(out, radius * .72)
      const shoulder = origin.clone().addScaledVector(core.direction, span * .51).addScaledVector(out, span * .12)
      if (!lateral && out.y > -.04 && k % 3 === 0)
        contacts.push({ center: shoulder, axis: core.direction, width, basal: out.y > .34 })
      const tip = origin.clone().addScaledVector(core.direction, span)
        .addScaledVector(out, span * (.32 + .21 * rng())).addScaledVector(side, span * .064 * (rng() - .5))
      const first = nv
      for (let row = 0; row < 2; row++) {
        const p = row ? shoulder : origin
        for (let j = -1; j <= 1; j++) {
          edge.copy(p).addScaledVector(side, j * width * (row ? 1 : .68))
            .addScaledVector(out, j === 0 ? width * .74 : -width * .22)
          nrm.copy(out).addScaledVector(side, j * 1.45).addScaledVector(core.direction, -.16).normalize()
          vertex(edge, nrm, shine + (j === 0 ? .074 : -.046), row ? .96 : .63, 0)
        }
      }
      const end = vertex(tip, out, shine + .191, 1, 0)
      for (let j = 0; j < 2; j++) {
        const a = first+j
        triangle(a, a+3, a+1)
        triangle(a+3, a+4, a+1)
        triangle(a+3, end, a+4)
      }
    }
  }

  if (pine) {
    blackPineShoot({ axis, spoke, ring, join, cap, vertex, triangle,
      anchor, blade, right, length, rng, contacts, lateral })
    return { nv, ni }
  }
  // Two smaller sprays emerge just behind the inspected terminal. Their
  // individual scales retain a real silhouette in a grazing view.
  if (lateral) {
    const core = axis(anchor, blade, right, length * .62, length * .008, .093, 1)
    scales(core, .31, .94)
    for (let i = 0; i < 3; i++) {
      const t = .17 + .218 * i
      const angle = PI * i + .76 * rng()
      const out = spoke(core, angle)
      const dir = blade.clone().addScaledVector(out, .78 + .29 * rng()).normalize()
      const limb = axis(core.point(t), dir, out, length * (.21 - .037 * i), length * .005, -.11, 2)
      scales(limb, angle, .78)
    }
    return { nv, ni }
  }
  const leader = axis(anchor, blade, right, length * .93, length * .012, .052, 0)
  scales(leader, .05, 1.10)
  for (let i = 0; i < 14; i++) {
    const t = .068 + .871 * (i + .11 * rng()) / 14
    const angle = PI * i + (rng() - .5) * 1.39
    const side = spoke(leader, angle)
    const direction = blade.clone().multiplyScalar(.94 + t * .78)
      .addScaledVector(side, .83 + .35 * rng()).normalize()
    const span = length * (.262 + .176 * rng()) * (1 - .67 * t * t)
    const branch = axis(leader.point(t), direction, side, span, length * .008, -.2, 1)
    scales(branch, angle, .91)
    if (i % 2 === 0 && t < .71) {
      const outer = spoke(branch, angle * .68)
      const tip = direction.clone().addScaledVector(outer, .81).normalize()
      const spur = axis(branch.point(.49), tip, outer, span * .42, length * .0053, -.14, 2)
      scales(spur, angle - .39, .73)
    }
  }
  return { nv, ni }
}
