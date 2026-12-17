import { Matrix4, Quaternion, Vector2, Vector3 } from 'three'
import { clamp, makeFrame, mod, orient, smooth, TAU } from './frame.js'

const Y=new Vector3(0,1,0),Z=new Vector3(0,0,1)
const charts={
  'fire-salamander': { period:5.7,stride:0.0186,lift:0.0031,tailWave:0.332 },
  'alpine-salamander': { period:6.4,stride:0.0112,lift:0.0021,tailWave:0.303 },
}

// Each diagonal pair lands at a fixed point on the curved trail. Both
// the gait and the caudal wave use metres travelled as their clock, so a
// pause cannot reverse the walking direction or slide a planted foot.
export function makeSalamander({model,ground,phase=0}={}) {
  const spec=charts[model?.key]
  if(!spec||!Number.isFinite(phase)||typeof ground?.sample!=='function')
    throw new TypeError('Expected a salamander and a sampled ground surface')
  const transforms={},pivots={}
  for(const p of model.parts){
    transforms[p.part]=new Matrix4().setPosition(p.pivot)
    pivots[p.part]=p.pivot
  }
  const pose={...makeFrame(),seconds:0,phase,flight:0,bank:0,pitch:0,uv:new Vector2(),transforms}
  const feet=['foreRight','foreLeft','hindRight','hindLeft'].map((name,i)=>{
    const start=pivots[name],toe=new Vector3().fromArray(model.anchors[name+'Toe'])
    const axis=toe.clone().sub(start),length=axis.length()
    return {start,axis:axis.normalize(),length,toe,frame:makeFrame(),phase:i===0||i===3?0:0.5,matrix:transforms[name]}
  })
  const frame=makeFrame(),delta=new Vector3(),target=new Vector3(),hip=new Vector3()
  const bodyOffset=new Vector3(),scale=new Vector3(),q=new Quaternion()
  const bodyQ=new Quaternion(),yaw=new Quaternion(),tailQ=new Quaternion()
  const {stride,lift,tailWave,period}=spec, radius=0.235
  return input=>{
    const time=pose.seconds=input.seconds
    if(!Number.isFinite(time)) throw new TypeError('Expected finite frame seconds')
    const clock=time/period+phase/TAU,u=mod(clock,1)
    const active=smooth(0.013,0.12,u)*(1-smooth(0.614,0.804,u))
    const cycle=(Math.floor(clock)+smooth(0.019,0.77,u))*3
    const a=cycle*stride/radius
    pose.uv.set(radius*Math.sin(a),radius*(1-Math.cos(a)))
    ground.sample(pose.uv.x,pose.uv.y,time,frame)
    orient(pose,frame.up,delta.copy(frame.forward).multiplyScalar(Math.cos(a)).addScaledVector(frame.across,Math.sin(a)))
    const wave=cycle*TAU+phase
    let level=0
    for(const limb of feet){
      const offset=cycle+limb.phase
      const step=Math.floor(offset),beat=offset-step,swing=smooth(0.654,1,beat)
      const at=(step+0.327+swing-limb.phase)*stride/radius
      const c=Math.cos(at),s=Math.sin(at)
      const {x,z}=limb.toe
      const xToe=radius*s+x*c-z*s,zToe=radius*(1-c)+x*s+z*c
      ground.sample(xToe,zToe,time,limb.frame)
      level+=delta.subVectors(limb.frame.position,frame.position).dot(frame.up)
      limb.frame.position.addScaledVector(limb.frame.up,lift*Math.sin(Math.PI*swing)**2)
    }
    pose.position.copy(frame.position).addScaledVector(pose.up,level*0.25-model.foot)
    pose.stride=active
    pose.state=active>0.045?'walking':'resting'
    pose.action=pose.state==='walking'?'Stepping':'Resting'
    bodyOffset.set(0,0.00032*Math.sin(wave*2)*active,spec.stride*0.085*Math.sin(wave+0.65)*active)
    bodyQ.setFromAxisAngle(Y,0.087*active*Math.sin(wave))
    transforms.body.makeRotationFromQuaternion(bodyQ).setPosition(bodyOffset)
    target.copy(pivots.head).applyQuaternion(bodyQ).add(bodyOffset)
    q.copy(bodyQ).multiply(yaw.setFromAxisAngle(Y,-0.149*active*Math.sin(wave-0.42)))
      .multiply(yaw.setFromAxisAngle(Z,0.023*Math.cos(time*2.83+phase)))
    transforms.head.makeRotationFromQuaternion(q).setPosition(target)
    target.copy(pivots.tail).applyQuaternion(bodyQ).add(bodyOffset)
    tailQ.copy(bodyQ).multiply(yaw.setFromAxisAngle(Y,tailWave*active*Math.sin(wave-1.08)))
    transforms.tail.makeRotationFromQuaternion(tailQ).setPosition(target)
    target.copy(pivots.tip).sub(pivots.tail).applyMatrix4(transforms.tail)
    q.copy(tailQ).multiply(yaw.setFromAxisAngle(Y,0.197*active*Math.sin(wave-2.681)))
    transforms.tip.makeRotationFromQuaternion(q).setPosition(target)
    for(const leg of feet){
      hip.copy(leg.start).applyQuaternion(bodyQ).add(bodyOffset)
      delta.subVectors(leg.frame.position,pose.position)
      target.set(delta.dot(pose.forward),delta.dot(pose.up),delta.dot(pose.across)).sub(hip)
      const stretch=clamp(target.length()/leg.length,0.82,1.21)
      q.setFromUnitVectors(leg.axis,target.normalize())
      leg.matrix.compose(hip,q,scale.setScalar(stretch))
    }
    return pose
  }
}
