import * as THREE from 'three'

const { sin, cos, exp } = Math

// Coordinates along a single notched Prunus petal. s runs from one margin
// to the other. t starts at the narrow claw at the bottom of the blade.
export function petalPoint(out, s, t, phase = 0, curl = 0) {
  // At the shoulder the two margins turn continuously into the broad rim.
  // Vary its lobes and the small apical notch independently of petal length.
  const a = 1.764 * s
  const dip = s + .068 * sin(phase * 1.58)
  const notch = (.082 + .021 * cos(phase + 1.4)) * exp(-49 * dip * dip)
  const width = .021 + .648 * t ** .672 + .331 * sin(t * 1.571)
  const drift = .028 * sin(phase + t * 3.2) + .009 * s * sin(phase - 9 * t)
  const x = .418 * sin(a) * width + t * drift
  const ripple = .008 * sin(8.8 * s + phase) + .004 * cos(18.7 * s - 2 * phase)
  const y = t * (.726 + .282 * cos(a) - notch + .029 * s * sin(phase) + ripple)
  const corrugation = .012 * sin(13.4 * s + t + phase) + .0038 * cos(29 * s + t * 2.1)
  const z = (.135 + curl) * y * y + t * (.094 * s * s + .063 * s * cos(phase) + corrugation)
    + .035 * sin(phase + 1.75) * t ** 5
  return out.set(x, y, z)
}

// Windfall and ground petals share the same contour as the specimen. The
// claw is at the origin, the tip points along +Y and the face looks at +Z.
// Six strips form a petal with twelve triangles, or 36 for the curved mesh.
export function sakuraPetal(compact = false) {
  const rows = compact ? 1 : 3, cols = 6
  const p = new THREE.Vector3(), color = new THREE.Color()
  const pos = [], colors = [], uv = [], index = []
  const base = new THREE.Color(0xe67e9b), tip = new THREE.Color(0xffe8ec)
  for (let j = 0; j <= rows; j++) {
    for (let k = 0; k <= cols; k++) {
      const u = k / cols, t = j / rows
      petalPoint(p, 2 * u - 1, t, .38, -.06).multiplyScalar(.012)
      pos.push(p.x, p.y, p.z)
      uv.push(u, t)
      color.copy(base).lerp(tip, t ** .44)
      colors.push(color.r, color.g, color.b)
      if (j && k) {
        const d = j * (cols + 1) + k, c = d - 1, b = d - (cols + 1)
        index.push(b - 1, b, c, c, b, d)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}
