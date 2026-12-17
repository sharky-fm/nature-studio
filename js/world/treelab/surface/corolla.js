import * as THREE from 'three'
import { indexedNormals } from './normals.js'

const plans = new WeakMap()
const { sin, cos, PI } = Math
const V = THREE.Vector3

// The modeled umbel occupies the first vertices of the cherry crown. Its
// three flowers have independent floral axes, claw locations and opening
// times. Retain their construction parameters without changing the ordinary
// mature mesh or reserving a new attribute across the rest of the tree.
export function openingPlan() {
  const petals = [], threads = []
  return {
    petal(info) { petals.push(info) },
    stamens(info) { threads.push(info) },
    finish(g, count, faces) { plans.set(g, { petals, threads, count, faces }) },
  }
}

export function prepareCorolla(g) {
  const plan = plans.get(g)
  if (!plan) return null
  if (plan.texture) return plan.texture
  const { count, faces } = plan
  const positions = g.attributes.position.array
  const closed = positions.slice(0,count*3), cupped = closed.slice()
  // Four RGBA texels per vertex contain two pose offsets, the individual
  // timetable and both sets of geometric normals. The open mesh is pose 3.
  const rows = Math.ceil(count/128)
  const data = new Float32Array(512*rows*4)
  for (let i = 0; i < count; i++) {
    data[16*i+3] = .824
    data[16*i+7] = .979
  }
  const p = new V(), q = new V(), rest = new V(), delta = new V()
  function key(id,a,b,at,until) {
    a.toArray(closed,id*3)
    b.toArray(cupped,id*3)
    data[16*id+3] = at
    data[16*id+7] = until
  }
  for (const { start, center, d, w, z, len, cols, rows, phase, flower } of plan.petals) {
    // A coiled outer margin and staggered lip let the five petals pass
    // over one another. The claw stays fixed while the notch rises first.
    const at = .823 + .008*flower + .0057*(1 + sin(phase))
    const until = .955 + .0092*flower + .0078*(1 + cos(phase))
    for (let j = 0; j <= rows; j++) {
      const t = j/rows
      for (let k = 0; k <= cols; k++) {
        const id = start + j*(cols+1) + k
        const h = k*2/cols - 1, s = h*(.8+.2*h*h)
        const dip = .05 * Math.exp(-41 * (s + .047*sin(phase)) ** 2)
        const angle = .81*s + .58*t*t + .071*sin(phase + t*4.6)
        const reach = len * t * (.698 + .029*sin(phase) - .121*s*s - .56*dip*t*t)
        const bulb = .075*(1-t) + .214*Math.pow(Math.max(0,sin(t*PI)),.79) + .006*t
        const radius = len * (bulb + .051*s*s*t - .018*(1-s*s)*t**6) * (1. + .073*s)
        p.copy(center).addScaledVector(z,reach)
          .addScaledVector(d,radius*cos(angle)).addScaledVector(w,radius*sin(angle))
        // The intermediate stage arches up along the full petal length
        // before it fans outward and relaxes into the final curled rim.
        rest.fromArray(positions,id*3).sub(center)
        const width = rest.dot(w)
        const rim = len*t*(.39 + .044*sin(phase) - .134*s*s)
        const height = len*t*(.85 - .134*s*s + .041*cos(phase) - dip)
        q.copy(center).addScaledVector(d,len*.076 + rim + len*.068*sin(PI*t))
          .addScaledVector(w,.68*width + .036*len*t*t).addScaledVector(z,height)
        key(id,p,q,at,until)
      }
    }
  }
  for (const { start, end, center, z, flower } of plan.threads) {
    for (let i = start; i < end; i++) {
      delta.fromArray(positions,3*i).sub(center)
      const reach = delta.dot(z)
      delta.addScaledVector(z,-reach)
      p.copy(center).addScaledVector(z,.76*reach).addScaledVector(delta,.31)
      q.copy(center).addScaledVector(z,1.03*reach).addScaledVector(delta,.57)
      key(i,p,q,.831 + .008*flower,.947 + .014*flower)
    }
  }
  const indices = g.index.array.subarray(0,3*faces)
  const n0 = indexedNormals(closed,indices).array, n1 = indexedNormals(cupped,indices).array
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      const j = i*3+k, base = i*16+k
      data[base] = closed[j] - positions[j]
      data[base+4] = cupped[j] - positions[j]
      data[base+8] = n0[j]
      data[base+12] = n1[j]
    }
  }
  const tex = new THREE.DataTexture(data,512,rows,THREE.RGBAFormat,THREE.FloatType)
  tex.needsUpdate = true
  tex.name = 'Cherry · folded and cupped corolla'
  plan.texture = tex
  return tex
}

export const corollaShader = /* glsl */ `
uniform highp sampler2D tlCorolla;
uniform float tlPhysical;
bool openingFlower() {
  return tlPhysical > .5 && yearBud.w == 0. && tlYear >= .82 && tlYear < .995;
}
ivec2 flowerTexel() {
  return ivec2((gl_VertexID % 128)*4, gl_VertexID / 128);
}
vec3 bloomMix(float t) {
  float lift = smoothstep(0., .68, t);
  float spread = smoothstep(.31, 1., t);
  return vec3(1.-lift, lift*(1.-spread), lift*spread);
}
vec3 openingNormal(vec3 mature) {
  ivec2 tex = flowerTexel();
  float start = texelFetch(tlCorolla,tex,0).w;
  float end = texelFetch(tlCorolla,tex+ivec2(1,0),0).w;
  vec3 w = bloomMix(clamp((tlYear-start)/(end-start),0.,1.));
  vec3 a = texelFetch(tlCorolla,tex+ivec2(2,0),0).xyz;
  vec3 b = texelFetch(tlCorolla,tex+ivec2(3,0),0).xyz;
  return normalize(w.x*a + w.y*b + w.z*mature);
}
`

export function sampleCorolla(tex, index, year, position, normal) {
  const base = 16*index, d = tex.image.data
  const start = d[base+3], end = d[base+7]
  const t = THREE.MathUtils.clamp((year-start)/(end-start),0,1)
  const lift = THREE.MathUtils.smoothstep(t,0,.68), spread = THREE.MathUtils.smoothstep(t,.31,1)
  const a = 1-lift, b = lift*(1-spread), c = lift*spread
  for (let k = 0; k < 3; k++) {
    const j = base+k
    position.setComponent(k,position.getComponent(k) + d[j]*a + d[j+4]*b)
    normal.setComponent(k,d[j+8]*a + d[j+12]*b + normal.getComponent(k)*c)
  }
  normal.normalize()
  return t
}
