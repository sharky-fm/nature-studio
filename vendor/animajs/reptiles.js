import {Matrix4,Quaternion,Vector2,Vector3} from 'three'
import {clamp,makeFrame,mod,orient,smooth,TAU} from './frame.js'
import {solver} from './joints.js'

const {sin,cos,hypot,sqrt,max,min,atan2,abs,floor}=Math
const style={
  'sand-lizard':[.104,.032,.25,3.21],
  'wall-lizard':[.14,.026,.29,2.88],
  'slow-worm':[.043,.044,.52,3.71],
  'grass-snake':[.266,.071,.962,4.59],
  'smooth-snake':[.139,.066,.829,3.86],
  adder:[.128,.054,.913,4.04]
}
const v=a=>new Vector3(...a)
const angular=a=>atan2(sin(a),cos(a))
const working=(t,active)=>{
  const cycle=active+1.482,ramp=.311
  const lap=floor(t/cycle),u=mod(t,cycle)
  const leading=max(0,ramp-u)
  const trailing=max(0,u-active+ramp)
  return lap*(active-ramp)+(u>=active?active-ramp:
    u-.5*ramp+(leading*leading-trailing*trailing)/(2*ramp))
}

export function makeReptile({model,ground,path,phase=0}={}) {
  const anchors=model?.anchors,tuning=style[model?.key]
  if(!tuning||!Number.isFinite(phase)||!ground?.sample||!ground.point||path!=null&&typeof path!=='function')
    throw new TypeError('Expected a reptile, finite phase, terrain and an optional path')
  const [speed,step,curve,active]=tuning
  const {spineCount:n,skin:count,skinPoints,limbs,headBone,jawBone,tongueBone,lidBones}=anchors
  if(!(n>=32&&count===skinPoints.length&&n+4+3*limbs.length===count))
    throw new TypeError('Incomplete reptile skeleton')
  const rest=skinPoints.map(v),skin=Array.from({length:count},()=>new Matrix4())
  const {delta,segment}=solver(skin),span=model.span,foot=model.foot
  const legs=limbs.map(l=>({...l,rest:l.rest.map(v)})),lizard=legs.length>0,slow=model.key==='slow-worm'
  const pose=Object.assign(makeFrame(),{phase,seconds:0,flight:0,bank:0,pitch:0,stride:0,
    skin,uv:new Vector2(),state:'resting',action:'Resting'})
  const front=anchors.headX,neck=anchors.head[0]
  const pivots=rest.slice(0,n).map(p=>p.clone())
  const turns=new Float64Array(n-1)
  const center=rest.slice(0,n).findIndex(p=>p.x>=0)
  const base=makeFrame(),sole=makeFrame(),uv=new Vector2(),before=uv.clone(),after=uv.clone()
  const at=new Vector3(),direction=at.clone(),local=at.clone(),world=at.clone(),tmp=at.clone(),scale=at.clone()
  const axis=at.clone(),pole=at.clone(),A=at.clone(),B=at.clone(),C=at.clone()
  const parent=new Matrix4(),m=new Matrix4(),groundQ=new Quaternion()
  const travel=t=>working(t+phase*.192+.221,active)*speed
  const radius=lizard?.156:min(.315,span*.597)
  function circuit(s,out) {
    const a=phase+s/radius
    return out.set(radius*sin(a),radius*((lizard?1:.246)-cos(a)))
  }
  function route(t,out) {
    if(!path)return circuit(travel(t),out)
    const result=path(t,out)
    if(result&&result!==out) {
      if(Array.isArray(result))out.fromArray(result)
      else out.copy(result)
    }
    if(!Number.isFinite(out.x+out.y)) throw new RangeError('Reptile path must return finite metre coordinates')
    return out
  }
  function heading(t,fallback) {
    route(t-.005,before);route(t+.005,after)
    if(after.distanceToSquared(before)<1e-14)return fallback
    return atan2(after.y-before.y,after.x-before.x)
  }
  function toPose(p,out) {
    tmp.subVectors(p,pose.position)
    return out.set(tmp.dot(pose.forward),tmp.dot(pose.up),tmp.dot(pose.across))
  }
  let x,z,dx,dz,time,course
  function onGround(u,w,y,out) {
    ground.point(x+u*dx-w*dz,z+u*dz+w*dx,time,world)
    toPose(world,out)
    out.y+=y-foot
  }
  function support(t,distance,u,w,out) {
    let a
    if(path) {
      a=heading(t,course)
      route(t,before)
    } else {
      a=phase+distance/radius
      circuit(distance,before)
    }
    const c=cos(a),s=sin(a)
    ground.sample(before.x+c*u-s*w,before.y+s*u+c*w,time,sole)
    out.copy(sole.position)
  }
  return input=>{
    time=input?.seconds
    if(!Number.isFinite(time))throw new TypeError('Expected finite elapsed seconds')
    route(time,uv);pose.uv.copy(uv)
    x=uv.x;z=uv.y
    course=path?heading(time,input.heading??phase):phase+travel(time)/radius
    const pace=path?after.distanceTo(before)*100:100*(travel(time+.005)-travel(time-.005))
    const weight=smooth(.0002,.028,pace)
    const moving=pace>.0007
    const progress=path?(input.pathDistance??time*speed):travel(time)
    const cycle=progress/step
    const breath=.5+.5*sin(TAU*time*.476+phase)
    const scan=sin(time*1.56+phase)*.103+.061*sin(time*2.85)
    const alert=clamp(input.alarm??0)
    const watch=1-weight
    const look=scan*(.273+.87*watch)*(1-.9*alert)
    const lift=smooth(.036,.395,watch)*(.051+.068*breath)
    const nudge=clamp(input.bite??0)
    const nod=lift+.026*sin(3.14*time+phase)-.243*nudge
    pose.seconds=time;pose.breath=breath;pose.headLook=look;pose.stride=weight
    pose.state=moving?lizard?'walking':'slithering':'resting'
    pose.action=moving?lizard?'Scuttling':'Slithering':'Pausing'
    dx=cos(course);dz=sin(course)
    ground.sample(x,z,time,base)
    direction.copy(base.forward).multiplyScalar(dx).addScaledVector(base.across,dz)
    orient(pose,base.up,direction)
    pose.position.copy(base.position).addScaledVector(pose.up,-foot)
    parent.makeBasis(pose.forward,pose.up,pose.across).setPosition(pose.position).invert()
    const wave=phase+TAU*(lizard?cycle:progress/(span*(slow?.716:.517)))
    const neckRow=rest.findIndex(p=>p.x>=neck)
    // Integrate unit tangents, never displace a straight cylinder sideways.
    // The projected length shortens as the S-curve gets deeper. Distances
    // between adjacent stations are preserved throughout the bend.
    for(let i=0;i<n-1;i++) {
      const along=.5*(rest[i].x+rest[i+1].x)
      const u=(front-along)/span
      const window=1-smooth(neck-span*.121,neck,along)
      let yaw
      if(lizard) {
        const tail=smooth(.4,.99,u)
        yaw=(.13+.87*weight)*curve*(1+1.89*tail)*sin(wave-TAU*u*1.61)
        yaw+=tail*.335*sin(.838*wave-5.31*u+phase)
      } else {
        const flip=slow?1.39:1.829
        const phaseLag=TAU*u*flip
        const ripple=sin(wave-phaseLag+.246*sin(.716*wave-3.1*u))
        yaw=curve*(.68+.304*weight)*ripple*(.496+.504*smooth(.06,.27,u))
        yaw+=.18*sin(.34*wave-u*4.43)
      }
      // A host route supplies the slowly varying bend under this wave.
      const offset=path&&moving?clamp(along/pace,-2.14,2.14):0
      const tangent=path&&moving?clamp(angular(heading(time+offset,course)-course),-.638,.638):0
      turns[i]=window*(yaw+tangent)+(1-window)*look
    }
    pivots[center].set(rest[center].x,0,0)
    for(const dir of [-1,1]) {
      for(let j=center+dir;j>=0&&j<n;j+=dir) {
        const prev=j-dir,t=turns[min(prev,j)],length=rest[j].x-rest[prev].x
        pivots[j].set(pivots[prev].x+length*cos(t),0,pivots[prev].z+length*sin(t))
      }
    }
    for(let i=0;i<n;i++) {
      const r=rest[i],p=pivots[i]
      const middle=lizard?smooth(-.041,.014,r.x):.34
      const rise=middle*(lizard?.00107:.00053)*(breath-.149)+
        smooth(neck-span*.117,neck,r.x)*lift*(lizard?.017:.023)
      onGround(p.x,p.z,r.y+rise,p)
    }
    const anchor=max(1,neckRow-1)
    for(let i=0;i<n;i++) {
      const r=rest[i],p=pivots[i]
      if(i>=anchor) {
        // Keep eyes, jaw and tongue on the same rigid skull as its plates.
        if(i===anchor)delta(anchor,r,p,0,-look,nod)
        else skin[i].copy(skin[anchor])
        continue
      }
      const a=pivots[max(0,i-1)],b=pivots[i+1],a0=rest[max(0,i-1)],b0=rest[i+1]
      const tilt=atan2(b.y-a.y,hypot(b.x-a.x,b.z-a.z))-atan2(b0.y-a0.y,b0.x-a0.x)
      const turn=atan2(b.z-a.z,b.x-a.x)
      delta(i,r,p,0,-turn,tilt,scale.set(1,1+.019*breath,1+.031*breath))
    }

    const skull=skin[headBone]
    const jaw=rest[jawBone]
    delta(jawBone,jaw,jaw,0,0,-.013*breath-.094*nudge).premultiply(skull)
    const flickAt=mod(time+phase*.389,lizard?4.439:2.983)
    const flick=smooth(.19,.254,flickAt)*(1-smooth(.393,.513,flickAt))
    const fork=rest[tongueBone]
    delta(tongueBone,fork,fork,0,.099*flick*sin(37*time),flick*(-.071+.176*sin(53*time)),
      scale.set(.01+.99*flick,.48+.52*flick,.117+.883*flick)).premultiply(skull)
    const turnAt=mod(time+.561*phase,4.813)
    const blink=(lizard||slow)?smooth(.674,.727,turnAt)*(1-smooth(.743,.806,turnAt)):0
    for(const id of lidBones) {
      const p=rest[id]
      delta(id,p,p,0,0,0,scale.set(1,1-.93*blink,1)).premultiply(skull)
    }
    // Hold each ankle's chart position from touchdown until toe-off.
    // The sample under the ankle also sets the flat palm's orientation.
    for(const l of legs) {
      const [a,b,c]=l.rest,[upper,lower,pad]=l.bones
      const slot=clamp((a.x-rest[0].x)/span,0,1)*(n-1),lo=min(n-2,floor(slot))
      A.copy(a).applyMatrix4(skin[lo]).lerp(at.copy(a).applyMatrix4(skin[lo+1]),slot-lo)
      const beat=mod(cycle+l.phase,1),duty=.593
      const station=cycle-beat+.5*duty
      const swing=smooth(duty,1,beat)
      const distance=station*step,period=path?min(.564,step/max(.019,pace)):step/speed
      const stance=time+(.5*duty-beat)*period
      if(path&&!moving) support(time,progress,c.x,c.z,world)
      else {
        support(stance,distance,c.x,c.z,world)
        if(beat>duty) {
          support(stance+period,distance+step,c.x,c.z,at)
          world.lerp(at,swing)
          const clear=sin(Math.PI*swing)
          world.addScaledVector(sole.up,step*.135*clear)
          world.addScaledVector(pose.across,l.side*step*.107*clear)
        }
      }
      world.addScaledVector(sole.up,c.y-foot)
      toPose(world,C)
      const ab=a.distanceTo(b),bc=b.distanceTo(c)
      axis.subVectors(C,A)
      const length=max(1e-6,axis.length())
      axis.divideScalar(length)
      const d=clamp(length,abs(ab-bc)+.0001,ab+bc-.0001)
      const reach=(ab*ab-bc*bc+d*d)/(2*d)
      pole.set(l.front?-1:1,.233,l.side*.53).projectOnPlane(axis).normalize()
      B.copy(A).addScaledVector(axis,reach*length/d).addScaledVector(pole,sqrt(max(0,ab*ab-reach*reach)))
      segment(upper,a,b,A,B)
      segment(lower,b,c,B,C)
      direction.copy(sole.forward).multiplyScalar(dx).addScaledVector(sole.across,dz)
      orient(sole,sole.up,direction)
      m.makeBasis(sole.forward,sole.up,sole.across).premultiply(parent)
      groundQ.setFromRotationMatrix(m)
      local.copy(C).sub(at.copy(c).applyQuaternion(groundQ))
      skin[pad].makeRotationFromQuaternion(groundQ).setPosition(local)
    }
    return pose
  }
}
