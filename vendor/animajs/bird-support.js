import { Vector3 } from 'three'
import { makeFrame } from './frame.js'

// Both feet share a mesh pivoted at the hip. Keep just the lower outline,
// including the rear toe. Ignore vertices screened by a lower neighbour
// even when the sole is pitched during a stride. Cached across samplers.
const soles=new WeakMap()
function soleOf(model) {
  if (soles.has(model)) return soles.get(model)
  const part=model.parts.find(p=>p.part==='feet')
  const points=[],positions=part.geo.getAttribute('position')
  const floor=model.foot-part.pivot.y
  for(let i=0;i<positions.count;i++) {
    if(positions.getY(i)<0.8*floor) points.push(new Vector3().fromBufferAttribute(positions,i))
  }
  const sole=points.filter((p,i)=>!points.some((q,j)=>
    j<i&&p.distanceToSquared(q)<1e-14 || q.y+0.55*Math.hypot(p.x-q.x,p.z-q.z)<p.y))
  soles.set(model,sole)
  return sole
}

export function makeBirdSupport(model,surface) {
  const sole=soleOf(model),sample=makeFrame()
  const du=new Vector3(),dv=new Vector3(),u=new Vector3(),v=new Vector3()
  const point=new Vector3(),delta=new Vector3(),target=new Vector3()
  const epsilon=0.0001
  function read(x,z,t,out) {
    if(surface.point) return surface.point(x,z,t,out)
    surface.sample(x,z,t,sample)
    return out.copy(sample.position)
  }
  return function plant(pose,t,base,bob=0) {
    const {forward,up,across,uv}=pose
    // Invert the local tangent map once. The chart can be rotated or
    // curved, so world X/Z and a metre along the surface need not agree.
    read(uv.x+epsilon,uv.y,t,du).sub(base.position)
    read(uv.x,uv.y+epsilon,t,dv).sub(base.position)
    u.crossVectors(up,dv)
    v.crossVectors(du,up)
    const det=du.dot(u)
    if(Math.abs(det)<1e-16) return
    u.multiplyScalar(epsilon/det)
    v.multiplyScalar(epsilon/det)

    for(const leg of pose.transforms.feet) {
      const m=leg.elements
      // Retain the animated lift, the hip and the horizontal stride.
      // Only the vertical extension of this leg may change.
      const lift=(1-m[5])*(m[13]-model.foot)
      let extent=Infinity
      for(const toe of sole) {
        target.copy(forward).multiplyScalar(toe.x*m[0]+toe.y*m[4]+m[12])
          .addScaledVector(across,toe.z+toe.y*m[6]+m[14])
        let x=uv.x+target.dot(u),z=uv.y+target.dot(v)
        for(let i=0;i<3;i++) {
          read(x,z,t,point).sub(base.position)
          delta.subVectors(target,point)
          const dx=delta.dot(u),dz=delta.dot(v)
          if(dx*dx+dz*dz<1e-12) break
          x+=dx
          z+=dz
        }
        // Local toe.y is negative. The shortest reach touches one toe
        // down and keeps the remaining toes clear of the surface.
        extent=Math.min(extent,(point.dot(up)+model.foot-bob+lift-m[13]-toe.x*m[1])/toe.y)
      }
      if(extent>0&&extent<Infinity) m[5]=extent
    }
  }
}
