import { Matrix4, Vector2, Vector3 } from 'three'
import { animalSpecies } from './animals.js'
import { makeFrame, orient, offset, smooth, clamp, mod, TAU } from './frame.js'
import { makeBirdSupport } from './bird-support.js'

export const gamebirdKeys=Object.freeze(new Set([
  'pheasant','pheasant-hen','grey-partridge','common-quail','capercaillie',
  'black-grouse','hazel-grouse','rock-ptarmigan',
  'rooster','hen','chick','turkey','guinea-fowl',
]))

export const yardSwimmers=new Set(['domestic-duck','domestic-goose'])

const style={
  'domestic-duck':{stride:.812,step:.281,lift:.029,bob:.009,glide:.21,flap:.731,windup:.154},
  'domestic-goose':{stride:.612,step:.332,lift:.057,bob:.012,glide:.28,flap:.798,windup:.211},
  rooster:{stride:.79,step:.314,lift:.041,bob:.009,glide:.16,flap:.86,windup:.18},
  hen:{stride:.88,step:.309,lift:.036,bob:.008,glide:.14,flap:.74,windup:.16},
  chick:{stride:1.55,step:.31,lift:.012,bob:.003,glide:.09,flap:.95,windup:.12},
  turkey:{stride:.49,step:.25,lift:.053,bob:.011,glide:.31,flap:.72,windup:.23},
  'guinea-fowl':{stride:.97,step:.314,lift:.039,bob:.009,glide:.16,flap:.83,windup:.12},
  pheasant:{stride:0.66,step:0.27,lift:0.044,bob:0.007,glide:0.23,flap:0.8,windup:0.14},
  'pheasant-hen':{stride:0.72,step:0.29,lift:0.042,bob:0.007,glide:0.17,flap:0.76,windup:0.12},
  'grey-partridge':{stride:0.86,step:0.34,lift:0.052,bob:0.009,glide:0.25,flap:0.79,windup:0.1},
  'common-quail':{stride:1.04,step:0.37,lift:0.044,bob:0.008,glide:0.07,flap:0.84,windup:0.08},
  capercaillie:{stride:0.58,step:0.22,lift:0.037,bob:0.006,glide:0.34,flap:0.63,windup:0.15},
  'black-grouse':{stride:0.67,step:0.25,lift:0.042,bob:0.007,glide:0.29,flap:0.71,windup:0.12},
  'hazel-grouse':{stride:0.78,step:0.3,lift:0.047,bob:0.007,glide:0.22,flap:0.76,windup:0.1},
  'rock-ptarmigan':{stride:0.72,step:0.28,lift:0.044,bob:0.007,glide:0.28,flap:0.73,windup:0.13},
}

const clamp01=x=>clamp(x,0,1)
const wrapAngle=x=>Math.atan2(Math.sin(x),Math.cos(x))
const point=(value,label)=>{
  if(!Array.isArray(value)||value.length!==3||!value.every(Number.isFinite))
    throw new TypeError('Expected finite '+label+' anchor')
  return new Vector3().fromArray(value)
}

/** Closed, metre-space low flight path for the 16 s flush study. */
export function makeGamebirdFlightPath({span,center=[0,0],radius,phase=0}={}) {
  if(!(span>0&&Number.isFinite(span))||!Array.isArray(center)||center.length!==2||
    !center.every(Number.isFinite)||!Number.isFinite(phase)) throw new TypeError('Invalid gamebird flight path')
  const limit=Math.min(3.12,0.63+span*2.15)
  const r=radius??Math.min(1.38,limit*0.72)
  if(!(r>0&&r<=limit)) throw new RangeError('Gamebird flight radius exceeds its patch limit')
  const [cx,cz]=center
  return (seconds,out)=>{
    if(!Number.isFinite(seconds)||!out?.isVector2) throw new TypeError('Expected seconds and Vector2 output')
    const a=TAU*seconds/14.15+phase
    return out.set(cx+0.44*r*(Math.sin(a)-Math.sin(phase)),cz+0.18*r*(Math.cos(phase)-Math.cos(a)))
  }
}

/** Align one launch downstroke to ground clearance without a phase jump. */
export function gamebirdLaunchStroke(seconds,beat,phase=0,flushStart=0,blend=0.19) {
  if(!Number.isFinite(seconds+beat+phase+flushStart+blend)||beat<=0||blend<=0)
    throw new TypeError('Invalid gamebird launch stroke parameters')
  const regular=seconds*beat*TAU+phase
  const offset=wrapAngle(Math.PI/2-(flushStart+0.105)*beat*TAU-phase)
  return regular+offset*smooth(0,blend,seconds-flushStart)
}

export function makeGamebird({model,ground,path,phase=0,activity,wingControl={}}={}) {
  const entry=animalSpecies[model?.key]
  if(!entry||!gamebirdKeys.has(model.key)&&!yardSwimmers.has(model.key)) throw new TypeError('Expected a gamebird model')
  if(!Number.isFinite(phase)) throw new TypeError('Expected finite phase')
  if(path!=null&&typeof path!=='function') throw new TypeError('Expected path(seconds, outVector2)')
  if(typeof ground?.sample!=='function') throw new TypeError('Expected ground for gamebird animation')
  if(!wingControl||typeof wingControl!=='object') throw new TypeError('Expected wingControl object')

  const explicit=activity??entry.activity??entry.habitat
  const mode=explicit==='ground'?'walk':explicit,web=yardSwimmers.has(model.key)
  if(!['walk','forage','alert','flush','flight'].includes(mode)) throw new RangeError('Unsupported gamebird activity')
  const cfg=style[model.key],{length:L,span:S,beat}=entry
  const base=makeFrame(),pose={...makeFrame(),phase,flight:0,bank:0,pitch:0,seconds:0,
    transforms:{},uv:new Vector2(),state:mode,action:'Standing'}
  const transforms=pose.transforms
  for(const part of model.parts) transforms[part.part]=new Matrix4().setPosition(part.pivot)
  const part=name=>model.parts.find(p=>p.part===name)
  const headPart=part('head'),neckPart=part('neck'),tailPart=part('tail'),hipPart=part('feet')
  if(!headPart||!tailPart||!hipPart) throw new TypeError('Gamebird model is missing an articulated part')
  const head=point(model.anchors.head,'head')
  const hip=point(model.anchors.feet,'feet'),[az]=model.anchors.width
  const wings=[]
  for(const [side,id] of [[-1,'L'],[1,'R']]) {
    const arm=part('arm'+id),hand=part('hand'+id)
    if(!arm||!hand) throw new TypeError('Gamebird model is missing a wing joint')
    wings.push({side,shoulder:arm.pivot,delta:hand.pivot.clone().sub(arm.pivot),
      arm:transforms[arm.part],hand:transforms[hand.part]})
  }
  const feet=[new Matrix4(),new Matrix4()]
  transforms.feet=feet
  transforms.armL=transforms.handL=transforms.armR=transforms.handR=null
  const support=makeBirdSupport(model,ground)
  const uv=new Vector2(),before=new Vector2(),after=new Vector2()
  const heading=new Vector3(),tmp=new Vector3(),wind=new Vector3()
  const rotate=new Matrix4(),scale=new Vector3(1,1,1)
  const anchor=new Vector2(),launchAt=Number.isFinite(wingControl.flushStart)?wingControl.flushStart:0
  const flightPath=path??makeGamebirdFlightPath({span:S,phase:phase*0.17})
  const radius=Math.min(3.12,0.63+S*2.15)
  // The specimen loop keeps a presentation-scaled duration; only the launch
  // event order follows high-speed quail observations, not their milliseconds.
  const clip={windup:0.78+cfg.windup,clearance:2.06,descent:13.92,touchdown:14.94,end:16}
  let automaticFlush=null,lastApproach=0,lastTime=-Infinity,lastFlushSignal=0,strokeStart=null
  const mantlePart=part('mantle')
  const cover=mantlePart?new Matrix4():null
  flightPath(0,anchor)
  if(!Number.isFinite(anchor.x+anchor.y)) throw new RangeError('Gamebird path must return finite metre coordinates')

  const neck=neckPart?.pivot??head
  const bill=point(model.anchors.beak,'beak')
  const shank=hip.y-model.foot
  const steps=Math.round(16*(.61+1.128*cfg.stride))
  const stride=shank*(.98+cfg.step*1.52)
  const toe=new Vector3(),landingPoint=new Vector3(),stepFrame=makeFrame()
  const transform=new Matrix4(),end=new Vector3(),relative=new Vector3()
  const contact=[true,true],footLift=[0,0]
  let cadence=0,travel=0,arc=0,bob=0,control

  function readPath(seconds,out) {
    if(path) path(seconds,out)
    else flightPath(seconds,out)
    if(!Number.isFinite(out.x+out.y)) throw new TypeError('Expected finite path coordinates')
    return out
  }

  function walkRoute(q,out) {
    const a=phase+TAU*q/arc
    const radius=stride*arc/TAU
    out.set(radius*Math.sin(a),-radius*Math.cos(a))
    return a
  }

  function setSurface(seconds,kind,stage) {
    let a=control.heading??phase
    const forage=kind==='forage',walk=kind==='walk'
    const cycle=mod(seconds,3.2)
    arc=forage?10:steps
    travel=walk?seconds*steps/16:forage?2*Math.floor(seconds/3.2)+2*smooth(1.47,3.077,cycle):0
    if(path&&control.stridePhase!=null)travel=control.stridePhase
    cadence=travel+.326
    if(path){
      const t=kind==='flush'?0:seconds
      readPath(t,uv)
      readPath(t-.006,before)
      readPath(t+.006,after)
      if(after.distanceToSquared(before)>1e-14)a=Math.atan2(after.y-before.y,after.x-before.x)
    }else if(walk||forage)a=walkRoute(travel,uv)
    else {
      uv.copy(anchor)
      if(kind==='flush')a=Math.atan2(.18*Math.sin(.17*phase),.44*Math.cos(.17*phase))
    }
    ground.sample(uv.x,uv.y,seconds,base)
    heading.copy(base.forward).multiplyScalar(Math.cos(a)).addScaledVector(base.across,Math.sin(a))
    orient(pose,base.up,heading)
    bob=(walk||forage?Math.sin(TAU*travel)**2*.038*shank:0)-stage*shank*.195
    offset(pose.position,base,0,-model.foot+bob,0)
    pose.uv.copy(uv)
    pose.pitch=pose.bank=pose.flight=0
    pose.state=kind
    pose.seconds=seconds
  }

  function footprint(q,side,seconds,out) {
    let a
    if(path) {
      const t=seconds+(q-travel)*(control.strideSeconds??16/steps)
      readPath(t-.01,before)
      readPath(t+.01,after)
      a=after.distanceToSquared(before)>1e-12?Math.atan2(after.y-before.y,after.x-before.x):(control.heading??phase)
      readPath(t,after)
    }else a=walkRoute(q,after)
    const x=after.x+hip.x*Math.cos(a)-side*az*.334*Math.sin(a)
    const z=after.y+hip.x*Math.sin(a)+side*az*.334*Math.cos(a)
    ground.sample(x,z,seconds,stepFrame)
    return out.copy(stepFrame.position)
  }

  // The foot remains over a world-space print throughout support. A shear
  // about the hip swings the shank without tipping the toe into the soil.
  function plantFeet(seconds,walking) {
    for(let i=0;i<2;i++){
      const side=i*2-1,gait=mod(cadence+.5*i,1),duty=.586
      const step=travel-gait+.5*duty
      let x=0,z=0,lift=0
      contact[i]=true
      if(walking) {
        footprint(step,side,seconds,toe)
        if(gait>duty) {
          const u=(gait-duty)/(1-duty)
          footprint(step+1,side,seconds,landingPoint)
          toe.lerp(landingPoint,smooth(0,1,u))
          lift=Math.min(shank*.381,cfg.lift)*Math.sin(Math.PI*u)**1.619
          contact[i]=false
        }
        relative.subVectors(toe,pose.position)
        x=relative.dot(pose.forward)-hip.x
        z=relative.dot(pose.across)-side*az*.334
      }
      const m=feet[i].identity().setPosition(hip.x,hip.y,side*az*.334).elements
      footLift[i]=lift
      m[4]=-x/shank
      m[5]=1-lift/shank
      m[6]=-z/shank
    }
    support(pose,seconds,base,bob)
  }
  pose.support=contact
  pose.footLift=footLift

  function strokeAt(seconds,eventStart=null) {
    const manual=Number(wingControl.flush??0)
    if(!Number.isFinite(manual)) throw new TypeError('wingControl.flush must be finite')
    const signal=clamp01(manual)
    if(signal>0.52&&lastFlushSignal<=0.52) strokeStart=seconds
    lastFlushSignal=signal
    const origin=Number.isFinite(wingControl.flushStart)?wingControl.flushStart:eventStart??strokeStart
    return origin==null?seconds*beat*TAU+phase:gamebirdLaunchStroke(seconds,beat,phase,origin)
  }

  function setFeet(seconds,flight,walk,launch,landing) {
    for(let j=0;j<2;j++) {
      const side=j?1:-1
      const theta=seconds*TAU*cfg.stride+phase+j*Math.PI
      const strideAngle=cfg.step*Math.cos(theta)*walk
      const lift=cfg.lift*Math.max(0,Math.sin(theta))*walk
      const launchPush=-0.51*launch*(1-0.3*landing)
      const tuck=-1.24*flight+0.18*landing
      const angle=flight?tuck+launchPush:strideAngle+launchPush
      const stretch=flight?1:Math.max(0.66,1-lift/Math.max(0.04,-model.foot))
      feet[j].makeRotationZ(angle).scale(scale.set(1,stretch,1))
        .setPosition(hip.x-0.012*launch,hip.y+0.008*launch,side*az*(0.34+0.035*launch))
    }
  }

  function animateWings(seconds,flight,launch,landing,stroke) {
    const open=clamp01(Math.sqrt(flight)*(1+.91*launch+.38*landing))
    const unfold=smooth(.08,.58,open)
    if(cover&&unfold<.9999){
      transforms.mantle=cover.copy(transforms.body)
        .setPosition(tmp.copy(mantlePart.pivot).applyMatrix4(transforms.body))
        .scale(scale.set(1,1,Math.max(.001,1-unfold)))
    } else transforms.mantle=null
    if(open<0.025) {
      transforms.armL=transforms.handL=transforms.armR=transforms.handR=null
      return
    }
    const power=Number(wingControl.power??1),extraLift=Number(wingControl.lift??0)
    const requestedGlide=wingControl.glide==null?null:Number(wingControl.glide)
    if(!Number.isFinite(power+extraLift+(requestedGlide??0))) throw new TypeError('Gamebird wing controls must be finite')
    const envelope=clamp(power,0,2.2)*(.856+.56*launch+.611*landing)
    const pause=requestedGlide??(.24*cfg.glide+(.77-.46*cfg.glide)*smooth(.842,1,
      .5+.5*Math.sin(seconds*1.84+phase*1.71))*(1-launch)*(1-landing))
    const wave=Math.sin(stroke+0.12*Math.cos(stroke))
    const down=(1-pause)*envelope*wave
    // Galliform takeoff measurements show a tip-reversal upstroke with the
    // wrists near the body and >=50% of downstroke span (Tobalske & Dial 2000).
    // Model that shortening; do not treat it as a lift or force calculation.
    const recovery=smooth(-.23,.926,Math.cos(stroke-.083))*(1-pause)*clamp01(power)
    const twist=.147*(1-pause)*Math.cos(stroke)-.423*recovery
    for(const {side,arm,hand,shoulder,delta} of wings) {
      const suffix=side<0?'L':'R'
      transforms['arm'+suffix]=arm
      transforms['hand'+suffix]=hand
      const fold=1-open
      // Pitch the leading edge and gather the wrist on the return.
      // Pitch has the same sign on both sides, sweep and roll mirror.
      const angle=.066+cfg.flap*down+.217*launch-.109*landing+
        .154*pause+.381*recovery+clamp(extraLift,-.5,1.2)*.18
      arm.makeRotationX(-side*angle).multiply(rotate.makeRotationY(side*(.116*down-.384*fold-.452*recovery)))
        .multiply(rotate.makeRotationZ(twist*.42)).setPosition(shoulder)
      if(open<1)arm.scale(scale.set(1,1,Math.max(.048,open)))
      // The torso and shoulder roots rotate about the hips during the launch.
      // Apply that same transform before solving the wrist so the wing roots
      // stay on the shoulder instead of sliding off the chest.
      arm.premultiply(transforms.body)
      tmp.copy(delta).applyMatrix4(arm)
      const flex=(1-pause)*.295*Math.sin(stroke-.93)-.493*recovery+.258*fold
      hand.copy(arm).multiply(rotate.makeRotationX(-side*flex))
        .multiply(rotate.makeRotationY(side*(-.147*fold-.552*recovery+.072*down)))
        .multiply(rotate.makeRotationZ(twist))
        .setPosition(tmp)
    }
  }

  // Rotate the torso about the hips and the neck about its root. Solve
  // the last few degrees from this bird's bill length, including chicks.
  function reach(amt,out) {
    const bend=-.476*amt,turn=-1.98*amt
    transform.makeRotationZ(bend)
    out.subVectors(neck,hip).applyMatrix4(transform).add(hip)
    tmp.subVectors(head,neck).applyMatrix4(rotate.makeRotationZ(turn))
    out.add(tmp)
    tmp.subVectors(bill,head).applyMatrix4(rotate.makeRotationZ(-1.183*amt))
    return out.add(tmp)
  }
  function headAndTail(seconds,kind,peck,launch,flight,landing,inspect) {
    const scan=kind==='forage'?.233:kind==='flight'?.417-.367*flight:kind==='alert'?.417:.164
    const look=scan*Math.sin(seconds*(kind==='alert'?1.72:.831)+phase+.24*Math.sin(seconds*1.21))*(1-peck)
    const extraNod=Number(wingControl.nod??0)
    if(!Number.isFinite(extraNod)) throw new TypeError('Expected finite wing controls')
    const running=kind==='walk'||kind==='forage'
    const probe=running?.08*Math.sin(2*TAU*travel+.371)*(1-peck):0
    let amount=0
    if(peck>.0001){
      let lo=0,hi=1.242
      for(let j=0;j<10;j++){
        const a=(lo+hi)*.5
        if(reach(a,end).y>model.foot+.002-bob)lo=a
        else hi=a
      }
      amount=peck*(lo+hi)*.5
    }
    const breathing=Math.sin(seconds*2.445+phase)
    const nod=(kind==='alert'?.025:.043)*Math.sin(seconds*1.87+phase)*(1-peck)-1.183*amount+
      .103*launch+.096*landing+clamp(extraNod,-1,1)*.22
    const bend=-.476*amount+(running?.024*Math.sin(2*TAU*travel):0)-.151*launch+.063*landing
    const pivot=transform.makeRotationZ(bend)
    if(web&&running)pivot.multiply(rotate.makeRotationX(.116*Math.cos(TAU*travel+.413)*(1-peck)))
    tmp.copy(hip).applyMatrix4(pivot)
    pivot.setPosition(tmp.subVectors(hip,tmp))
    transforms.body.copy(pivot)
    if(cover)cover.copy(pivot).setPosition(tmp.copy(mantlePart.pivot).applyMatrix4(pivot))
    const turn=-1.98*amount+probe-.52*pose.pitch-.21*launch+.043*landing+.027*breathing*(1-peck)
    if(neckPart) {
      tmp.copy(neck).applyMatrix4(pivot)
      transforms.neck.makeRotationY(look*.277).multiply(rotate.makeRotationZ(turn)).setPosition(tmp)
      end.subVectors(head,neck).applyMatrix4(transforms.neck)
    }else end.copy(head)
    transforms.head.makeRotationY(look).multiply(rotate.makeRotationZ(nod-.44*pose.pitch)).setPosition(end)
    const tail=tailPart.pivot
    const fan=model.key==='capercaillie'?1.017:model.key==='black-grouse'?.676:model.key==='turkey'?.681:0
    const display=fan&&inspect?.622+.377*Math.cos(seconds*2.35+phase):0
    transforms.tail.makeRotationY(.082*Math.sin(seconds*.833+phase))
      .multiply(rotate.makeRotationZ(bend*.761-pose.pitch+.041*Math.sin(seconds*1.213+phase)-.33*landing-fan*display))
      .setPosition(tmp.copy(tail).applyMatrix4(pivot))
    const flare=model.key==='black-grouse'?.34:model.key==='capercaillie'?.23:model.key==='turkey'?.63:.116
    transforms.tail.scale(scale.set(1,1,1+flare*(flight+.363*Number(inspect))+.45*landing+display*(model.key==='capercaillie'?2.54:1.027)))
  }

  function grounded(seconds,kind,clipT=null) {
    transforms.mantle=cover
    transforms.armL=transforms.handL=transforms.armR=transforms.handR=null
    const forage=kind==='forage',walk=kind==='walk'
    let peck=0,stage=0,landing=0
    if(forage) {
      const local=mod(seconds,3.2)
      const dip=(t,hold)=>smooth(0,.202,t)*(1-smooth(.202+hold,.429+hold,t))
      peck=control.peck??Math.max(dip(local-.117,.069),dip(local-.81,.044))
      pose.action=peck>.081?'Pecking':'Foraging'
    } else pose.action=kind==='alert'?'Alert':walk?'Walking':'Standing'
    if(clipT!=null) {
      stage=smooth(clip.windup-.446,clip.windup-.154,clipT)*(1-smooth(clip.windup-.154,clip.windup,clipT))
      landing=clipT<clip.touchdown?0:1-smooth(clip.touchdown,clip.touchdown+.341,clipT)
      pose.action=clipT<clip.windup-.467?'Alert':clipT<clip.windup?'Crouching':landing>.02?'Landing':'Settling'
    }
    setSurface(seconds,clipT!=null?'flush':kind,stage)
    plantFeet(seconds,(walk||forage)&&control.strideWeight!==0)
    headAndTail(seconds,kind,peck,stage,0,landing,kind==='alert'&&clipT==null)
    return pose
  }

  function airborne(seconds,clipT=null,windInput=null,clipOrigin=launchAt) {
    let u,launch=0,landing=0,flight=1,airTime=seconds
    if(clipT!=null) {
      u=clamp01((clipT-clip.windup)/(clip.touchdown-clip.windup))
      launch=1-smooth(clip.windup,clip.clearance,clipT)
      flight=smooth(clip.windup,clip.windup+0.78,clipT)*(1-smooth(clip.descent,clip.touchdown,clipT))
      landing=smooth(clip.descent,clip.touchdown,clipT)
      airTime=clipT-clip.windup
      readPath(14.15*u,uv)
      if(path) {
        readPath(14.15*u-0.035,before)
        readPath(14.15*u+0.035,after)
        heading.set(after.x-before.x,0,after.y-before.y)
      } else heading.set(0,0,0)
    } else {
      u=0
      const a=seconds*(TAU/(4.8+L))+phase
      if(path) {
        path(seconds,uv);path(seconds-0.035,before);path(seconds+0.035,after)
        if(!Number.isFinite(uv.x+uv.y+before.x+before.y+after.x+after.y))
          throw new RangeError('Gamebird path must return finite metre coordinates')
        heading.set(after.x-before.x,0,after.y-before.y)
      } else {
        const r=Math.min(1.65,radius*0.76)
        uv.set(r*Math.sin(a)-r*Math.sin(phase),0.5*r*(1-Math.cos(a)))
        heading.set(Math.cos(a),0,Math.sin(a))
      }
      if(!path&&uv.length()>radius)uv.setLength(radius)
      flight=1
      launch=clamp01(wingControl.flush??0)
      landing=0
    }
    ground.sample(uv.x,uv.y,seconds,base)
    if(clipT!=null&&!path) {
      const a=TAU*u+phase*.17
      heading.set(.44*Math.cos(a),0,.18*Math.sin(a))
    }
    const tangentX=heading.x,tangentZ=heading.z
    if(heading.lengthSq()<1e-8)heading.copy(base.forward)
    else heading.copy(base.forward).multiplyScalar(tangentX).addScaledVector(base.across,tangentZ)
    orient(pose,base.up,heading)
    const altitude=(.216+S*.694)*(clipT==null?1:smooth(clip.windup,clip.clearance,clipT)*(1-smooth(clip.descent,clip.touchdown,clipT)))
    const flutter=flight*S*(.021*Math.sin(TAU*beat*airTime+phase)+.009*Math.sin(TAU*beat*.51*airTime+.73*phase))
    const bank=clipT==null?0.12*Math.sin(seconds*0.8+phase):0.19*Math.sin(TAU*u+phase*0.17)*(1-0.65*landing)
    const release=clipT==null?1:smooth(clip.windup,clip.windup+.146,clipT)
    const flying=release*(clipT==null?1:1-smooth(clip.touchdown-.183,clip.touchdown,clipT))
    pose.bank=bank*flying
    pose.pitch=clipT==null?.035*Math.sin(seconds*1.3+phase):flying*(.23*launch-.095*landing+.035*Math.sin(TAU*u+phase))
    offset(pose.position,base,0,-model.foot+altitude+flutter,0)
    if(windInput?.isVector3) pose.position.addScaledVector(wind.copy(windInput),Math.min(L*.038,.016)*flight)
    pose.uv.copy(uv)
    pose.flight=clamp01(flight)
    pose.state=clipT==null?'flight':'flush'
    pose.action=clipT==null?'Flying':launch>0.2?'Taking off':landing>0.2?'Landing':'Flying'
    pose.seconds=seconds
    const stroke=Number(wingControl.stroke??strokeAt(seconds,clipT==null?null:clipOrigin+clip.windup))
    if(!Number.isFinite(stroke)) throw new TypeError('wingControl.stroke must be finite')
    setFeet(seconds,flight,0,launch*flight,landing*flight)
    contact[0]=contact[1]=false
    footLift[0]=footLift[1]=0
    headAndTail(seconds,'flight',0,launch*release,flight,landing,0)
    animateWings(seconds,flight,launch,landing,stroke)
    if(clipT!=null&&clipT>=clip.touchdown) return grounded(seconds,'alert',clipT)
    return pose
  }

  return frame=>{
    control=frame
    const seconds=frame?.seconds
    if(!Number.isFinite(seconds)) throw new TypeError('Expected finite elapsed seconds')
    pose.seconds=seconds
    if(seconds<lastTime-1e-5) {
      automaticFlush=null
      lastApproach=0
      lastFlushSignal=0
      strokeStart=null
    }
    lastTime=seconds
    const approach=Number(wingControl.approach??0)
    if(!Number.isFinite(approach)||approach<0||approach>1) throw new RangeError('wingControl.approach must be in [0, 1]')
    if(mode!=='flush'&&approach>=0.72&&lastApproach<0.72) automaticFlush=seconds
    lastApproach=approach
    const manualFlush=Number(wingControl.flush??0)
    if(!Number.isFinite(manualFlush)) throw new TypeError('wingControl.flush must be finite')
    if(mode!=='flush'&&manualFlush>0.52&&lastFlushSignal<=0.52&&automaticFlush==null) automaticFlush=seconds
    if(mode!=='flight'&&mode!=='flush') lastFlushSignal=clamp01(manualFlush)
    if(mode==='flight') return airborne(seconds,null,frame.wind)
    if(mode==='flush') {
      const start=Number.isFinite(wingControl.flushStart)?wingControl.flushStart:launchAt
      const clipT=((seconds-start)%clip.end+clip.end)%clip.end
      if(clipT<clip.windup) return grounded(seconds,'alert',clipT)
      if(clipT<clip.touchdown) return airborne(seconds,clipT,frame.wind,start)
      return grounded(seconds,'alert',clipT)
    }
    if(automaticFlush!=null) {
      const clipT=seconds-automaticFlush
      if(clipT<clip.end) {
        if(clipT<clip.windup) return grounded(seconds,'alert',clipT)
        if(clipT<clip.touchdown) return airborne(seconds,clipT,frame.wind,automaticFlush)
        return grounded(seconds,'alert',clipT)
      }
      automaticFlush=null
    }
    return grounded(seconds,frame.gait==='ground'?'walk':frame.gait??mode)
  }
}
