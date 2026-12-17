import { Vector2, Vector3 } from 'three'
import { clamp, makeFrame, mod, offset, orient, smooth, TAU } from './frame.js'

// A stride advances the body along a chart. The gait clock comes to rest
// in double support. This keeps all six feet still during a pause.
function route(period,steps,stops,rest,x,z,weave,lift,duty) {
  return {period,steps,stops,rest,x,z,weave,lift,duty}
}
const routes = {
  ladybird: route(10.2,32,4,0.18,0.012,0.0017,0,0.00046,0.65),
  'rose-chafer': route(11.9,24,3,0.26,0.013,0.0026,0,0.00073,0.66),
  'european-stag': route(14.8,36,3,0.12,0.067,0.047,0.09,0.0031,0.69),
  firebug: route(9.8,40,4,0.21,0.019,0.012,0.094,0.00058,0.64),
  'garden-ant': route(5.85,30,3,0.094,0.011,0.0038,0.28,0.00029,0.61),
  'common-earwig': route(10.3,42,3,0.24,0.024,0.014,0.122,0.00075,0.61),
  earwig: route(8.6,32,4,0.18,0.038,0.021,0.14,0.0012,0.62),
  cockroach: route(8.25,36,3,0.28,0.041,0.011,0.068,0.00065,0.58),
}

function footprint(out,x,z,yaw,foot) {
  if (foot) {
    const c=Math.cos(yaw), s=Math.sin(yaw)
    x+=c*foot.x-s*foot.z
    z+=s*foot.x+c*foot.z
  }
  out.set(x,z)
  return yaw
}

function path(spec,step,out,foot) {
  const a=TAU*step/spec.steps, s=Math.sin(a), c=Math.cos(a)
  // Flatten the extremes of the leaf path so turns happen in place on
  // a narrow supporting surface. The travel tangent always points forward.
  if (!spec.weave) {
    const e=spec.z/spec.x
    const yaw=Math.atan2(e*s,c*(e+1.5*c*c))
    return footprint(out,spec.x*s*(e+1.5-0.5*s*s),-spec.z*c,yaw,foot)
  }
  const b=2*a+0.38, k=spec.weave
  const x=spec.x*(s+0.21*k*Math.sin(3*a))
  const z=spec.z*(-c+k*Math.sin(b))
  const yaw=Math.atan2(spec.z*(s+2*k*Math.cos(b)),spec.x*(c+0.63*k*Math.cos(3*a)))
  return footprint(out,x,z,yaw,foot)
}

const hopTime=2*Math.sqrt(2*0.066/9.81)
const hopPeriod=5.21, quarter=TAU/4
function turnStep(index,step,out,foot) {
  const a=(index+1)*quarter
  return footprint(out,0.074*Math.sin(a),-0.074*Math.cos(a),
    a+quarter*(smooth(0.35,11.65,step)-0.5),foot)
}

function jump(pose,t,phase){
  const cycle=(t-1.04)/hopPeriod+phase/TAU
  const index=Math.floor(cycle), elapsed=(cycle-index)*hopPeriod
  const air=elapsed<hopTime, q=clamp(elapsed/hopTime), angle=index*quarter
  const turn=12*smooth(0.61,2.95,elapsed)
  const crouch=smooth(hopPeriod-0.37,hopPeriod-0.047,elapsed)*(1-smooth(hopPeriod-0.047,hopPeriod,elapsed))+
    smooth(hopTime,hopTime+0.054,elapsed)*(1-smooth(hopTime+0.054,hopTime+0.24,elapsed))
  pose.action=air?'Jumping':crouch>0.14?'Crouching':turn===0||turn===12?'Resting':'Turning'
  pose.state=air?'jump':'walk'
  pose.pitch=air?0.34*Math.sin(2*Math.PI*q):0
  if (air) {
    pose.leapIndex=index
    pose.airTime=q
    const x=0.074*((1-q)*Math.sin(angle)+q*Math.sin(angle+quarter))
    const z=-0.074*((1-q)*Math.cos(angle)+q*Math.cos(angle+quarter))
    const yaw=footprint(pose.uv,x,z,angle+quarter*0.5)
    pose.rise=0.5*9.81*elapsed*(hopTime-elapsed)
    for (const foot of pose.feet) {
      footprint(foot.uv,x,z,yaw,foot)
      foot.planted=false
      foot.lift=pose.rise+0.0028*Math.sin(Math.PI*q)
    }
    return yaw
  }
  pose.rise=-0.0021*crouch
  const yaw=turnStep(index,turn,pose.uv)
  for(const foot of pose.feet) {
    const u=mod(turn+0.5*foot.tripod+0.05,1)
    const lock=turn+0.31-u
    turnStep(index,lock,foot.uv,foot)
    foot.planted=u<0.62
    foot.lift=0
    if(!foot.planted) {
      const swing=(u-0.62)/0.38
      turnStep(index,lock+1,pose.next,foot)
      foot.uv.lerp(pose.next,smooth(0,1,swing))
      foot.lift=0.0015*Math.sin(Math.PI*swing)**2
    }
  }
  return yaw
}

// Row with the two middle legs together. The short forelegs and trailing
// pair keep contact while the body coasts between impulses.
function skate(pose,t,phase) {
  const clock=t*2.08+phase/TAU, u=mod(clock,1)
  const drive=smooth(0.04,0.36,u), recover=smooth(0.39,0.97,u)
  const a=TAU*((Math.floor(clock)+0.4*u+0.6*drive)/13)+phase
  const s=Math.sin(a), c=Math.cos(a), b=2*a-0.27
  const x=0.084*s, z=-0.049*c+0.012*Math.sin(b)
  const yaw=footprint(pose.uv,x,z,Math.atan2(0.049*s+0.024*Math.cos(b),0.084*c))
  pose.state='skimming'
  pose.action=u>=0.04 && u<0.36?'Rowing':'Gliding'
  pose.rise=0.00008*Math.sin(TAU*u)
  for (const foot of pose.feet) {
    const rowing=foot.row===1
    const thrust=rowing?0.0034*(1-2*(drive-recover)):foot.row===2?0.0006*s*Math.sign(foot.z):0
    const reach=rowing?0.00068*Math.sin(TAU*u)*Math.sign(foot.z):0
    footprint(foot.uv,x+Math.cos(yaw)*thrust-Math.sin(yaw)*reach,z+Math.sin(yaw)*thrust+Math.cos(yaw)*reach,yaw,foot)
    foot.planted=true
    foot.lift=0
  }
  return yaw
}

function stride(pose,spec,t,phase,fast) {
  const clock=(t/spec.period+phase/TAU)*spec.stops, progress=mod(clock,1)
  const u=clamp(progress/(1-spec.rest))
  const step=(Math.floor(clock)+smooth(0,1,u))*spec.steps/spec.stops
  const yaw=path(spec,step,pose.uv)
  pose.state=fast?'scurry':'walk'
  pose.action=u===1?'Pausing':fast?'Running':'Walking'
  pose.rise=spec.lift*0.085*Math.sin(2*TAU*step)*Math.sin(Math.PI*u)
  for (const foot of pose.feet) {
    const beat=mod(step+0.5*foot.tripod+0.035,1)
    const anchor=step+spec.duty*0.5-beat
    path(spec,anchor,foot.uv,foot)
    foot.planted=beat<spec.duty
    foot.lift=0
    if (!foot.planted) {
      const swing=(beat-spec.duty)/(1-spec.duty)
      path(spec,anchor+1,pose.next,foot)
      foot.uv.lerp(pose.next,smooth(0,1,swing))
      foot.lift=spec.lift*Math.sin(Math.PI*swing)**2
    }
  }
  return yaw
}

export function fieldWalk({model,ground,water,perch,perchSurface,phase}) {
  const spec=routes[model.key], leaf=model.motion==='leaf', surface=model.motion==='skate'
  const fast=model.motion==='scurry'||model.motion==='trail'
  const base=makeFrame(), sample=makeFrame(), heading=new Vector3(), support=new Vector3()
  const landing=makeFrame(), body=makeFrame(), guide=new Vector3(), target=new Vector3()
  const pose={...makeFrame(),phase,flight:0,bank:0,pitch:0,glow:0,uv:new Vector2(),next:new Vector2()}
  pose.feet=model.feet.map(([x,y,z],i)=>{
    const row=model.joints[i].row
    return {x,y,z,row,tripod:(row+Number(z>0))%2,position:new Vector3(),up:new Vector3(),uv:new Vector2(),planted:true,lift:0}
  })
  const site=leaf?perchSurface:surface?water:ground
  let socket=null
  function at(uv,t,out) {
    if(site) site.sample(uv.x,uv.y,t,out)
    else {
      offset(out.position,socket,uv.x,0,uv.y)
      out.forward.copy(socket.forward)
      out.up.copy(socket.up)
      out.across.copy(socket.across)
    }
  }
  // Interpolate the two supports, then add a ballistic arc in the local
  // up direction. A bump below a flying animal must not steer its feet.
  function leap(t,yaw) {
    const q=pose.airTime, index=pose.leapIndex, uv=pose.next
    for (let k=0;k<2;k++) {
      const end=k?landing:base
      turnStep(index+k-1,k?0:12,uv)
      at(uv,t,end)
      let rise=0
      for (const foot of pose.feet) {
        turnStep(index+k-1,k?0:12,uv,foot)
        at(uv,t,sample)
        if (k) foot.position.lerp(sample.position,q)
        else foot.position.copy(sample.position)
        rise+=support.subVectors(sample.position,end.position).dot(end.up)
      }
      const limit=Math.abs(model.foot)*0.25
      end.position.addScaledVector(end.up,-model.foot+clamp(rise/6,-limit,limit))
    }
    guide.lerpVectors(base.up,landing.up,0.5).normalize()
    pose.position.lerpVectors(base.position,landing.position,q).addScaledVector(guide,pose.rise)
    heading.copy(base.forward).lerp(landing.forward,q).multiplyScalar(Math.cos(yaw))
      .addScaledVector(base.across,(1-q)*Math.sin(yaw)).addScaledVector(landing.across,q*Math.sin(yaw))
    orient(pose,support.lerpVectors(base.up,landing.up,q),heading)
    orient(body,pose.up,pose.forward,0,pose.pitch)
    body.position.copy(pose.position)
    const tuck=smooth(0,0.19,q)*(1-smooth(0.81,1,q))
    for (const f of pose.feet) {
      const dx=f.row===2?-0.0065*Math.sin(TAU*q):0.0014*tuck
      offset(target,body,f.x+dx,f.y+0.0024*tuck,f.z)
      f.position.addScaledVector(guide,pose.rise).lerp(target,tuck)
      f.up.copy(body.up)
    }
    return pose
  }
  return frame=>{
    if (leaf && !(socket=perch(frame))) return null
    const t=pose.seconds=frame.seconds
    const yaw=surface?skate(pose,t,phase):spec?stride(pose,spec,t,phase,fast):jump(pose,t,phase)
    if (pose.state==='jump') return leap(t,yaw)
    at(pose.uv,t,base)
    if (leaf && site) orient(base,socket.up,socket.forward)
    heading.copy(base.forward).multiplyScalar(Math.cos(yaw)).addScaledVector(base.across,Math.sin(yaw))
    orient(pose,base.up,heading)
    let rise=0
    for (const foot of pose.feet) {
      at(foot.uv,t,sample)
      foot.position.copy(sample.position).addScaledVector(sample.up,foot.lift)
      foot.up.copy(sample.up)
      rise+=support.subVectors(sample.position,base.position).dot(base.up)
    }
    const limit=Math.abs(model.foot)*0.25
    pose.position.copy(base.position).addScaledVector(base.up,-model.foot+pose.rise+clamp(rise/6,-limit,limit))
    return pose
  }
}
