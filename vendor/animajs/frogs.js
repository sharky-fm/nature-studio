import { Matrix4, Quaternion, Vector2, Vector3 } from 'three'
import { clamp, makeFrame, orient, smooth, TAU, mod } from './frame.js'

const Z=new Vector3(0,0,1), Y=new Vector3(0,1,0),route=0.17
const profiles={
  'common-frog': { period:5.4,hop:0.102,height:0.035,duration:0.52,settle:0.13 },
  'tree-frog': { period:4.8,hop:0.083,height:0.034,duration:0.42,settle:0.11 },
  'marsh-frog': { period:6.1,hop:0.142,height:0.046,duration:0.59,settle:0.17 },
}

// Solve the knee on the circle where the two fixed-length leg bones
// intersect. The original resting leg supplies the bend direction.
function hindLeg(name,pivots,transforms,size,side) {
  const upper='hind-'+name, lower='shank-'+name, foot='hindfoot-'+name
  const hip=pivots[upper],knee=pivots[lower],ankle=pivots[foot]
  const a=knee.clone().sub(hip),b=ankle.clone().sub(knee)
  const l1=a.length(),l2=b.length()
  const u=a.clone().normalize(),v=b.clone().normalize()
  const q=new Quaternion(),bend=new Quaternion()
  const end=new Vector3(),joint=new Vector3(),ray=new Vector3(),pole=new Vector3(),d=new Vector3()
  return (extension,lift)=>{
    end.copy(ankle)
    end.x-=size*0.047*extension
    end.y+=size*0.006*extension+lift
    end.z-=side*size*0.011*extension
    ray.subVectors(end,hip)
    const length=clamp(ray.length(),Math.abs(l1-l2)+1e-6,l1+l2-1e-6)
    ray.normalize()
    end.copy(hip).addScaledVector(ray,length)
    pole.copy(u).projectOnPlane(ray)
    pole.y+=1.17*extension
    pole.projectOnPlane(ray).normalize()
    const mid=(l1*l1-l2*l2+length*length)/(2*length)
    joint.copy(hip).addScaledVector(ray,mid).addScaledVector(pole,Math.sqrt(Math.max(0,l1*l1-mid*mid)))
    q.setFromUnitVectors(u,d.subVectors(joint,hip).normalize())
    transforms[upper].makeRotationFromQuaternion(q).setPosition(hip)
    q.setFromUnitVectors(v,d.subVectors(end,joint).normalize())
    transforms[lower].makeRotationFromQuaternion(q).setPosition(joint)
    q.setFromAxisAngle(Y,-side*extension*2.39).multiply(bend.setFromAxisAngle(Z,-0.146*extension))
    transforms[foot].makeRotationFromQuaternion(q).setPosition(end)
  }
}

export function makeFrog({model,ground,phase=0}={}) {
  const spec=profiles[model?.key]
  if(!spec||!Number.isFinite(phase)||!Number.isFinite(model.foot)||typeof ground?.sample!=='function')
    throw new TypeError('Expected a frog, a sampled ground surface and a finite phase')
  const pivots={},transforms={}
  for(const p of model.parts){
    if(!p.pivot?.isVector3) throw new TypeError('Invalid frog pivot')
    pivots[p.part]=p.pivot
    transforms[p.part]=new Matrix4().setPosition(p.pivot)
  }
  const size=model.span/0.084
  const pose={...makeFrame(),seconds:0,phase,flight:0,rise:0,pitch:0,bank:0,transforms,uv:new Vector2()}
  const base=makeFrame(),sample=makeFrame(),heading=new Vector3(),temp=new Vector3()
  const legs=[-1,1].map(side=>{
    const name=side<0?'left':'right',arm='fore-'+name
    return {side,arm,solve:hindLeg(name,pivots,transforms,size,side)}
  })
  const start=0.34,duration=spec.duration/spec.period,end=start+duration
  return frame=>{
    const t=pose.seconds=frame.seconds
    if(!Number.isFinite(t)) throw new TypeError('Expected finite frame seconds')
    const clock=t/spec.period+phase/TAU,u=frame.hopPhase==null?mod(clock,1):
      start+clamp(frame.hopPhase,-0.79,1.44)*duration
    const travel=clamp((u-start)/duration),air=4*travel*(1-travel)
    // Only the airborne phase advances the ground track.
    const angle=(Math.floor(clock)+travel)*spec.hop/route+phase
    const cs=Math.cos(angle),sn=Math.sin(angle)
    pose.uv.set(route*sn,route*(1-cs))
    ground.sample(pose.uv.x,pose.uv.y,t,base)
    heading.copy(base.forward).multiplyScalar(cs).addScaledVector(base.across,sn)
    orient(pose,base.up,heading)
    const prep=smooth(start-0.084,start,u)*(1-smooth(start,start+0.037,u))
    const land=smooth(end-0.015,end,u)*(1-smooth(end,end+spec.settle,u))
    const crouch=0.0025*size*(prep+land)
    pose.rise=spec.height*air
    pose.flight=air
    pose.pitch=0.218*air*Math.cos(travel*Math.PI)
    pose.position.copy(base.position).addScaledVector(base.up,-model.foot+pose.rise)
    const breath=Math.sin(3.21*t+phase)
    transforms.body.makeScale(1,1+0.017*breath,1).setPosition(0,-crouch,0)
    transforms.throat.makeScale(1,1+0.135*breath,1+0.036*breath)
      .setPosition(temp.copy(pivots.throat).addScaledVector(Y,-crouch))
    transforms.head.makeRotationZ(0.033*Math.sin(t*2.56+phase)+0.085*prep-0.071*land)
      .setPosition(temp.copy(pivots.head).addScaledVector(Y,-crouch))
    const extension=smooth(0.02,0.48,travel)*(1-smooth(0.51,0.988,travel))
    function height(x,z) {
      ground.sample(pose.uv.x+cs*x-sn*z,pose.uv.y+sn*x+cs*z,t,sample)
      return temp.subVectors(sample.position,base.position).dot(base.up)*(1-air)
    }
    for(const {side,arm,solve} of legs) {
      solve(extension,height(-0.027*size,side*0.031*size))
      const palm=height(0.019*size,side*0.023*size)
      transforms[arm].makeRotationZ(0.396*air)
        .setPosition(temp.copy(pivots[arm]).addScaledVector(Y,palm))
    }
    pose.state=air>0?'leaping':prep>0.42?'crouching':land>0.31?'landing':'resting'
    pose.action=air>0?'Leaping':prep>0.42?'Crouching':land>0.31?'Settling':'Watching'
    return pose
  }
}
