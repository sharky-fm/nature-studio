import { Vector3 as V, Color } from 'three'
import { petalPoint } from './cherry.js'

const { sin, cos, PI, abs, max } = Math
const tau = PI * 2
const up = new V(0, 1, 0), east = new V(1, 0, 0)
const pigment = hex => new Color(hex)
const stem = pigment(0x813f3f), pedicel = pigment(0xc67a6b), cup = pigment(0x952f51)
const ivory = pigment(0xffdfae), thread = pigment(0xffefce), pistil = pigment(0xb7bd58)
const pollen = pigment(0xfab339), pollenEdge = pigment(0xffdc77)
const budShell = pigment(0xb63256), budTip = pigment(0xff9ab4)
const blush = pigment(0xffb9be), nectary = pigment(0xc34951), nectar = pigment(0xfba456)

// Neighboring whorls enter the picture when the macro lens pulls back.
// Model these at an intermediate density, including the silhouettes of
// their pedicels, buds and recurved petals when seen from the side.
export function floweringWhorl(mesh, origin, phase, grade, light) {
  const { point, triangle, quad } = mesh
  const vertex = new V(), sample = new V(), tone = new Color()
  const tint = pigment(0xffe8ed).lerp(blush,.56*(1-grade))
  const face = new V(), x = new V(), y = new V(), p = new V()
  const d = new V(), w = new V(), root = new V()
  for (let n = 0; n < 6; n++) {
    const a = phase + n*2.399963, twist = sin(1.31*a + .42)
    const isBud = n >= 4
    const reach = (isBud ? .024 : .034) * (1 + .19*twist)
    face.set(.96*cos(a), -.34 + .39*sin(a*2.71), .57 + .85*sin(a)).normalize()
    p.copy(origin).addScaledVector(face,reach)
    p.y += .013*sin(a*1.73)
    face.y += .24 * sin(phase + n)
    face.normalize()
    x.crossVectors(abs(face.y) > .96 ? east : up,face).normalize()
    y.crossVectors(face,x)
    const scale = .94 + .14*sin(a*2.49)
    const pedicelEnd = p.clone().addScaledVector(face,-.003*scale)
    const axis = pedicelEnd.clone().sub(origin).normalize()
    const u = new V().crossVectors(abs(axis.y) > .96 ? east : up,axis).normalize()
    const v = axis.clone().cross(u)
    // A swept pedicel thickens at the ovary before the sepal rim.
    const profile = isBud
      ? [[0,.00052],[.5,.00042],[1,.00055],[1,.0022,.002],[1,.0034,.0054],[1,.0028,.008],[1,.00012,.010]]
      : [[0,.00053],[.5,.00043],[1,.00052],[1,.00255,.0027],[1,.00012,.0034]]
    const sides = isBud ? 7 : 5
    for (let r = 0; r < profile.length; r++) {
      const [t, radius, rise = 0] = profile[r]
      root.lerpVectors(origin,pedicelEnd,t).addScaledVector(face,scale*rise)
      root.y -= .009*t*(1-t)
      if (r < 3) tone.copy(stem).lerp(pedicel,t)
      else tone.copy(cup).lerp(isBud ? budTip : nectar, isBud ? rise*91 : r === 3 ? .09 : .82)
      for (let s = 0; s < sides; s++) {
        const angle = s*tau/sides + .19*r
        vertex.copy(root).addScaledVector(r<3 ? u : x, scale*radius*cos(angle))
          .addScaledVector(r<3 ? v : y, scale*radius*sin(angle))
        const i = point(vertex,tone)
        if (r) {
          const j = s ? i-1 : i+sides-1
          quad(j-sides,i-sides,j,i)
        }
      }
    }
    if (isBud) continue
    for (let k = 0; k < 5; k++) {
      const az = a + k*tau/5 + .075*sin(a + k)
      const pitch = .38 + .26*sin(2.45*a) + .087*cos(3*az)
      d.copy(x).multiplyScalar(cos(az)).addScaledVector(y,sin(az))
      w.crossVectors(d,face)
      const along = d.clone().multiplyScalar(cos(pitch)).addScaledVector(face,sin(pitch))
      const lift = w.clone().cross(along)
      root.copy(p).addScaledVector(d,.00087*scale)
      const length = (.0119 + .00105*cos(az))*scale
      for (let j = 0; j <= 3; j++) {
        const t = j/3
        tone.copy(tint).multiplyScalar((.67+.29*t)*(.76+.24*light))
        for (let k = 0; k <= 6; k++) {
          const s = (k-3)/3
          petalPoint(sample,s,t,az,-.067)
          vertex.copy(root).addScaledVector(w,1.24*length*sample.x)
            .addScaledVector(along,length*sample.y).addScaledVector(lift,length*sample.z)
          const id = point(vertex,tone,(257+s*213)/1536,(1054+t*454)/1536,.54,.5+.49*sin(az),light,.064*t)
          if (j && k) quad(id-8,id-7,id-1,id)
        }
      }
    }
    for (let k=0; k<11; k++) {
      const az = a + k*2.399963
      d.copy(x).multiplyScalar(cos(az)).addScaledVector(y,sin(az))
      w.crossVectors(d,face)
      root.copy(p).addScaledVector(d,.00092)
      const start = point(root,thread)
      root.addScaledVector(face,scale*(.00386+.00076*cos(az))).addScaledVector(d,.00149)
      const l = point(vertex.copy(root).addScaledVector(w,-.00019),pollen)
      const r = point(vertex.copy(root).addScaledVector(w,.00019),pollen)
      triangle(start,r,l)
      triangle(l,r,point(root.addScaledVector(face,.00048),pollenEdge))
    }
  }
  return 4
}

// An umbel anchored to the selected hanging shoot. All dimensions are in
// metres, so the same geometry can be inspected through the camera or GLB.
export function floweringNode(mesh, shoot, random, detailed) {
  const { point, triangle, quad } = mesh
  const origin = shoot.b
  const normal = new V(.155, .127, .988).normalize()
  const across = new V(-.051, .997, 0).cross(normal).normalize()
  const vertical = normal.clone().cross(across)
  const center = origin.clone().addScaledVector(normal, .034)
    .addScaledVector(vertical, -.018).addScaledVector(across, .002)
  const at = (x, y, z) => center.clone().addScaledVector(across, x)
    .addScaledVector(vertical, y).addScaledVector(normal, z)
  const direction = (x, y, z) => across.clone().multiplyScalar(x)
    .addScaledVector(vertical, y).addScaledVector(normal, z).normalize()
  const sample = new V(), vertex = new V(), tone = new Color()
  const radial = (e, f, a) => e.clone().multiplyScalar(cos(a)).addScaledVector(f, sin(a))

  // Sweep rings around the local stalk. A one-vertex pole seals the end of
  // a pollen sac. Using real ridges here retains a bright glint while orbiting.
  function sweep(base, axis, radius, profile, c0, c1, sides, arc = 0, squash = 1) {
    const e = axis.clone().cross(abs(axis.y) > .94 * axis.length() ? east : up).normalize()
    const f = axis.clone().cross(e).normalize()
    let last
    for (const [t, width, gradient] of profile) {
      const root = base.clone().addScaledVector(axis, t).addScaledVector(e, arc * t * (1 - t))
      const row = mesh.count
      tone.copy(c0).lerp(c1, gradient ?? t)
      if (width === 0) {
        point(root, tone)
        if (last != null) for (let i = 0; i < sides; i++) triangle(last+i, last+(i+1)%sides, row)
        break
      }
      for (let i = 0; i < sides; i++) {
        const phi = tau * i / sides
        vertex.copy(root).addScaledVector(e, width * radius * cos(phi)).addScaledVector(f, width * radius * squash * sin(phi))
        point(vertex, tone)
        if (last != null) {
          const j = (i+1) % sides
          quad(last+i, last+j, row+i, row+j)
        }
      }
      last = row
    }
  }
  const stalk = [[0,1],[.25,.91],[.5,.81],[.75,.8],[1,1.22]]
  const ovary = [[0,.24],[.28,.76],[.66,1],[1,.86],[1.01,0]]
  const anther = [[0,.45],[.29,.96],[.62,1],[.9,.65],[1,0]]
  const hair = [[0,1.29],[.32,1],[.73,.84],[1,.78]]

  function support(target, face, size) {
    const base = target.clone().addScaledVector(face, -.0034 * size)
    sweep(origin, base.clone().sub(origin), .00049 * size, stalk, stem, pedicel, 7, .009 * size)
    sweep(base, face.clone().multiplyScalar(.0036 * size), .00179 * size, ovary, cup, budShell, 10)
    return base
  }
  function bud(target, face, size) {
    const base = support(target, face, size)
    sweep(base, face.clone().multiplyScalar(.0084 * size), .00268 * size,
      [[0,.39],[.25,.87],[.61,1],[.86,.77],[1,.28],[1.05,0]], cup, budTip, 11)
    const e = face.clone().cross(vertical).normalize(), f = face.clone().cross(e)
    // The five petals furl over one another. Tapering the overlapping edges
    // leaves fine seams in the bud that remain visible from the reverse side.
    const folds = [[0,.4],[.25,.85],[.56,1],[.79,.86],[.95,.59],[1.04,.17]]
    for (let i = 0; i < 5; i++) {
      const angle = tau * i / 5
      const axis = radial(e, f, angle)
      for (let row = 0; row < folds.length; row++) {
        const [t, width] = folds[row]
        for (let col = 0; col <= 4; col++) {
          const s = (col - 2) * .5, twist = angle + .68 * s + .79 * t * t
          const r = .00303 * width * size * (1.01 + .043 * s - .025 * s * s)
          const reach = .00864 * t * size * (1 + .019 * sin(angle) - .019 * s * s)
          vertex.copy(base).addScaledVector(e, r * cos(twist))
            .addScaledVector(f, r * sin(twist)).addScaledVector(face, reach)
          tone.copy(budShell).lerp(blush, t ** 1.76).multiplyScalar(.89 + .082 * s)
          const id = point(vertex, tone)
          if (row && col) quad(id - 6, id - 5, id - 1, id)
        }
      }
      const tangent = face.clone().cross(axis)
      const p = base.clone().addScaledVector(axis, .00138 * size)
      const middle = base.clone().addScaledVector(axis, .00296 * size).addScaledVector(face, .00274 * size)
      const q = base.clone().addScaledVector(axis, .00349 * size).addScaledVector(face, (.004 + .002 * random()) * size)
      const a = point(p.clone().addScaledVector(tangent, -.00116 * size), stem)
      const b = point(p.clone().addScaledVector(tangent, .00116 * size), stem)
      const l = point(middle.clone().addScaledVector(tangent, -.00089 * size), cup)
      const r = point(middle.clone().addScaledVector(tangent, .00089 * size), cup)
      quad(a,b,l,r)
      triangle(l, r, point(q, budShell))
    }
  }

  let order = 0
  function flower(p, z, radius, opening, tint, high) {
    const stage = order++
    const x = vertical.clone().cross(z).normalize(), y = z.clone().cross(x)
    const size = radius / .0138
    const axis = z.clone().multiplyScalar(size)
    const start = random() * tau
    const base = support(p, z, size)
    const cols = high ? 32 : 18, rows = high ? 15 : 9
    for (let i = 0; i < 5; i++) {
      const azimuth = start + tau * i / 5 + (random() - .5) * .135
      const d = radial(x, y, azimuth)
      const w = d.clone().cross(z)
      const pitch = opening + (random() - .5) * .32
      const along = d.clone().multiplyScalar(cos(pitch)).addScaledVector(z, sin(pitch))
      const out = w.clone().cross(along)
      const phase = tau * random(), bend = -.258 + .296 * random()
      const len = radius * (.926 + .146 * random()), width = len * (1.065 + .195 * random())
      const root = p.clone().addScaledVector(d, radius * .076)
      const hue = pigment(tint)
      const brightness = .87 + .125 * random()
      mesh.opening?.petal({ start: mesh.count, center: p.clone(), d, w, z, len, cols, rows, phase, flower: stage })
      for (let j = 0; j <= rows; j++) {
        for (let k = 0; k <= cols; k++) {
          const u = k / cols, t = j / rows, h = 2 * u - 1
          const s = h * (.8 + .2 * h * h)
          petalPoint(sample, s, t, phase, bend)
          vertex.copy(root).addScaledVector(w, width * sample.x)
            .addScaledVector(along, len * sample.y).addScaledVector(out, len * sample.z)
          // A slight overlap on one side of each petal catches light on the rim.
          vertex.addScaledVector(out, .00067 * (u - .44) * t * size)
          const overlap = .13 * max(0, -s) ** 4 * (1 - t * t)
          tone.copy(hue).multiplyScalar(brightness * (.71 + .29 * t ** .4) * (1 - overlap))
          // Vary the fork positions of the vascular traces across the five blades.
          const vein = .5 + (phase > PI ? -.47 : .47) * s + .021 * sin(phase)
            + .031 * (1 - s * s) * sin(phase + 4 * t)
          const reach = t + t * (1 - t) * .096 * cos(phase + h)
          const id = point(vertex, tone, (30 + 454 * vein) / 1536, (1054 + 454 * reach) / 1536,
            .54, phase / tau, 1, .091 * t * t)
          if (j && k) quad(id - cols - 2, id - cols - 1, id - 1, id)
        }
      }
      // Narrow pointed sepals around the throat.
      const shoulder = p.clone().addScaledVector(d, .00183 * size).addScaledVector(axis, -.00081)
      const tip = p.clone().addScaledVector(d, .00491 * size).addScaledVector(axis, -.0011)
      const a = point(base, stem)
      const b = point(shoulder.clone().addScaledVector(w, -.0013 * size), cup)
      const c = point(shoulder.clone().addScaledVector(w, .0013 * size), cup)
      const t = point(tip, pedicel)
      triangle(b, a, c)
      triangle(b, c, t)
    }
    // A lobed nectary cups the base of the style. Its rippled lip recedes
    // into the red throat between the attachment points of the filaments.
    const lip = [[.00123,.00014,cup],[.00072,.00029,nectary],[.00034,.00033,nectar],[.00011,.00024,pistil]]
    const segments = high ? 25 : 15
    for (let row = 0; row < lip.length; row++) {
      const [r, height, color] = lip[row]
      for (let j = 0; j <= segments; j++) {
        const a = j * tau / segments, d = radial(x, y, a)
        const lobe = .14 * cos(5 * a - 5 * start) + .05 * sin(9 * a + .72)
        vertex.copy(p).addScaledVector(d, r * size * (1 + lobe))
          .addScaledVector(axis, height * (1 - lobe))
        const id = point(vertex, tone.copy(color).multiplyScalar(.79 - lobe))
        if (row && j) quad(id - segments - 2, id - segments - 1, id - 1, id)
      }
    }
    // A ring of stamens with paired golden pollen sacs and a taller central style.
    const n = high ? 29 : 19
    const firstThread = mesh.count
    for (let j = 0; j < n; j++) {
      const angle = start + 2.399963 * j + .072 * sin(j * 3.15 + start)
      const d = radial(x, y, angle), side = z.clone().cross(d)
      const root = p.clone().addScaledVector(d, .00113 * size)
      const stem = axis.clone().multiplyScalar(.00357 + .0021 * random())
        .addScaledVector(d, (.00066 + .00253 * random()) * size)
      const end = root.clone().add(stem)
      sweep(root, stem, size * .000067, hair, pedicel, thread, high ? 5 : 3, .00165 * size)
      const stamen = side.clone().multiplyScalar(.00053 * size)
        .addScaledVector(d, size * (random() - .5) * .00025)
      end.addScaledVector(stamen, -.48)
      for (let k = 0; k < (high ? 2 : 1); k++) {
        const a = end.clone().addScaledVector(d, (k - .5) * .00014 * size)
        sweep(a, stamen, size * (high ? .000125 : .00019), anther, pollen, pollenEdge, high ? 5 : 4, 0, .82)
      }
    }
    const style = axis.clone().multiplyScalar(.0057).addScaledVector(x, size * .00051)
      .addScaledVector(y, size * .00036)
    sweep(p, style, size * .000154, hair, pistil, ivory, 7)
    sweep(p.clone().addScaledVector(style, .97), axis.clone().multiplyScalar(.00057),
      size * .000268, anther, pistil, ivory, 8, 0, .85)
    if (high) {
      for (let j = 0; j < 17; j++) {
        const d = radial(x, y, 2.4 * j)
        const tuft = p.clone().addScaledVector(style, .07 + .018 * j).addScaledVector(d, size * .000105)
        const tip = d.multiplyScalar(size * (.00024 + .00011 * sin(j))).addScaledVector(axis, .00038)
        sweep(tuft, tip, .000018 * size, [[0,1],[.67,.53],[1,0]], pistil, thread, 3)
      }
    }
    mesh.opening?.stamens({ start: firstThread, end: mesh.count, center: p.clone(), z, flower: stage })
  }

  flower(center, normal, .01395, .205, 0xfff8f9, detailed)
  flower(at(-.0235, .0097, -.0092), direction(-.71, .26, 1), .0122, .44, 0xffdfe7, false)
  flower(at(.024, -.0095, -.0072), direction(.53, -.48, 1), .0127, .33, 0xffebf1, false)
  bud(at(-.015, -.015, -.013), direction(-.4, -.92, .31), 1.06)
  bud(at(-.0099, -.0211, -.014), direction(-.12, -.77, .46), .85)
  bud(at(.021, .012, -.014), direction(.79, .23, .81), .93)
  bud(at(.0168, .0189, -.017), direction(.56, .68, .56), .78)
  return {
    position: center.addScaledVector(normal, .0029), normal, up: vertical,
    size: .042, branchId: shoot.branchId, faces: mesh.faces,
  }
}
