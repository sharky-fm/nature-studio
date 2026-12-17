import * as THREE from 'three'

// Area-weighted normals accumulated directly in the packed vertex array.
// A zero-area corner gets a finite unit normal for static glTF export.
export function indexedNormals(position, index) {
  const normal = new Float32Array(position.length)
  for (let i = 0; i < index.length; i += 3) {
    const a = 3 * index[i], b = 3 * index[i + 1], c = 3 * index[i + 2]
    const x = position[c] - position[b], y = position[c+1] - position[b+1], z = position[c+2] - position[b+2]
    const u = position[a] - position[b], v = position[a+1] - position[b+1], w = position[a+2] - position[b+2]
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u
    normal[a] += nx; normal[a+1] += ny; normal[a+2] += nz
    normal[b] += nx; normal[b+1] += ny; normal[b+2] += nz
    normal[c] += nx; normal[c+1] += ny; normal[c+2] += nz
  }
  for (let i = 0; i < normal.length; i += 3) {
    const x = normal[i], y = normal[i+1], z = normal[i+2]
    const length = Math.sqrt(x*x + y*y + z*z)
    if (!length) { normal[i+1] = 1; continue }
    const inverse = 1 / length
    normal[i] *= inverse
    normal[i+1] *= inverse
    normal[i+2] *= inverse
  }
  return new THREE.BufferAttribute(normal, 3)
}
