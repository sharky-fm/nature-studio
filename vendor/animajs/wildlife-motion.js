import { CylinderGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { animalSpecies } from './animals.js'
import { makeAnimalMotion } from './animal-motion.js'
import { gaitTransition } from './stride-blend.js'
import { makeAnimalGroup } from './batching.js'
import { makeBird } from './birds.js'
import { suspendSmall } from './mammals.js'
import { gamebirdKeys, gamebirdLaunchStroke } from './gamebirds.js'
import { pivotRadius, strideLength, travelGait } from './wildlife-gaits.js'
import { makeBirdSupport } from './bird-support.js'
import { clamp, makeFrame, makeSurface, offset, orient, smooth, TAU } from './frame.js'

const {sin,cos,hypot,min,max,abs}=Math
const Up=new Vector3(0,1,0)
const flat=makeSurface()
const getPart=(m,name)=>m.parts.find(p=>p.part===name)

// Terrain normals locate feet. Aloft, use the actual vertical of the
// mapping instead. A steep bank must not throw a bird sideways by its
// altitude or rotate the flock when it crosses a ripple.
function sampleSurface(chart,p,a,t,base) {
  const level=p.air&&!p.water&&chart.frame?smooth(.045,.174,a.y):0
  if(level===1&&chart.point) {
    chart.point(a.x,a.z,t,base.position)
    if(chart.center)base.up.subVectors(base.position,chart.center).normalize()
    else base.up.copy(chart.frame.up)
    return orient(base,base.up,chart.frame.forward)
  }
  chart.sample(a.x,a.z,t,base)
  if(level) {
    const vertical=chart.center?base.across.subVectors(base.position,chart.center).normalize():chart.frame.up
    base.up.lerp(vertical,level)
    orient(base,base.up,chart.frame.forward)
  }
  return base
}

function extremity(model,part='head') {
  const geo=getPart(model,part)?.geo.attributes.position
  const p=new Vector3()
  if(!geo) return p
  let k=0
  for(let i=1;i<geo.count;i++) if(geo.getX(i)>geo.getX(k)) k=i
  return p.fromBufferAttribute(geo,k)
}

// Feed an independently steering animal into the same rigs used in the
// specimen lab. The simulation owns the root. The sampler owns the joints.
// Solve on a copy of the ground expressed in the current rig's metres.
// Scaling only the root after solving makes foals float on a slope and
// changes the reach of every leg whenever the body crouches.
function fittedSurface(surface,a,frame) {
  function local(out) {
    out.sub(frame.position)
    const forward=out.dot(frame.forward)
    return out.multiplyScalar(1/a.rigScale)
      .addScaledVector(frame.forward,forward*(1/a.rigLength-1/a.rigScale)).add(frame.position)
  }
  function lookup(x,z,t,out,sample) {
    if(a.rigScale===1&&a.rigLength===1)
      return sample?surface.sample(x,z,t,out):surface.point(x,z,t,out)
    const dx=x-a.x,dz=z-a.z,c=cos(a.heading),s=sin(a.heading)
    const d=(dx*c+dz*s)*(a.rigLength-a.rigScale)
    const u=a.x+dx*a.rigScale+c*d,v=a.z+dz*a.rigScale+s*d
    if(!sample)return local(surface.point(u,v,t,out))
    surface.sample(u,v,t,out)
    local(out.position)
    return out
  }
  return {frame:surface.frame,center:surface.center,
    point:(x,z,t,out)=>lookup(x,z,t,out,false),
    sample:(x,z,t,out=makeFrame())=>lookup(x,z,t,out,true)}
}
function sizePoint(point,a,frame) {
  point.sub(frame.position)
  const along=point.dot(frame.forward)
  return point.multiplyScalar(a.rigScale)
    .addScaledVector(frame.forward,along*(a.rigLength-a.rigScale)).add(frame.position)
}

function birdRig(model,actor,site,frame,path,world) {
  const a=actor,entry=animalSpecies[a.key],p=world.profiles[a.key]
  const wingControl={glide:0,lift:0,nod:0,power:1,stroke:0}
  const cfg={model,ground:flat,water:flat,perch:()=>flat.frame,path,phase:a.phase,wingControl}
  const flight=makeBird({...cfg,activity:'flight'})
  const terrestrial=gamebirdKeys.has(a.key)
  const rest=makeBird({...cfg,activity:entry.habitat,ground:terrestrial?site:flat})
  const hip=new Vector3().fromArray(model.anchors.feet)
  const foot=model.foot,armL=getPart(model,'armL'),armR=getPart(model,'armR')
  const wrists=[getPart(model,'handL').pivot.clone().sub(armL.pivot),
    getPart(model,'handR').pivot.clone().sub(armR.pivot)]
  const talons=new Vector3(),tip=extremity(model)
  const temp=new Matrix4(),spin=new Matrix4(),sc=new Vector3(),v=new Vector3()
  const transform=new Matrix4(),basis=makeFrame()
  const legs=entry.habitat==='ground'||entry.habitat==='perch'?makeBirdSupport(model,site):null
  const beak=new Vector3()
  const flyHunter=p.attack==='dive'
  const billHunter=flyHunter&&['kingfisher','common-tern','black-headed-gull','cormorant'].includes(a.key)
  const shoulder=new Vector3(...model.anchors.head).sub(hip)
  const billLength=hypot(tip.x,tip.y),neckLength=hypot(shoulder.x,shoulder.y)
  const billTilt=Math.atan2(tip.y,tip.x),neckTilt=Math.atan2(shoulder.y,shoulder.x)
  const perch=new Vector3()
  let unfold=0,last=-Infinity
  return function sample(input,base) {
    const t=input.seconds,age=t-a.since
    const dt=max(0,min(0.25,t-last))
    const circling=p.aloft&&a.y>0.076&&!['sleep','watch','shelter'].includes(a.state)&&
      !(a.patch!=null&&a.state==='rest')
    const target=circling||a.state==='dive'?1:a.state==='peck'||a.state==='eat'?0:a.wing
    unfold=last===-Infinity||dt>=0.18?target:clamp(target,unfold-6.72*dt,unfold+7.61*dt)
    last=t
    const open=unfold>0.035
    const grip=flyHunter&&(a.state==='carry'||a.state==='dive'||a.state==='recover')
    const strike=a.attack??a.recentStrike
    const load=grip&&!billHunter?smooth(0.125,0.419,t-(strike?.start??t))*(1-smooth(0.27,0.97,a.state==='dive'?0:age)):0
    const nearFloor=1-smooth(0.045,model.span*0.49,a.y)
    const exit=a.state==='carry'||a.state==='recover'||a.state==='flush'
    const flare=grip||exit?nearFloor:0
    const scrape=0.66*nearFloor
    // Keep beat phase continuous across the contact tick. The first
    // strong downstroke starts only after the talons have closed.
    const beat=entry.beat*TAU,regular=t*beat+a.phase
    const contact=strike?strike.start+strike.duration:t
    const align=Math.PI/2-(contact+.109)*beat-a.phase
    const armPhase=grip&&strike?regular+Math.atan2(sin(align),cos(align))*smooth(0,.248,t-strike.start):regular
    const peck=a.state==='peck'?smooth(0.008,0.139,age):
      a.state==='eat'&&p.attack==='peck'?1-smooth(0.019,0.225,age):0
    wingControl.stroke=armPhase
    wingControl.glide=a.state==='dive'?0.77*(1-nearFloor):a.state==='carry'?0.38*smooth(0.78,1.52,age):
      a.state==='pursue'&&flyHunter?0.76:0
    wingControl.power=1+0.236*Number(exit)-0.57*nearFloor
    wingControl.lift=scrape+0.059*flare
    wingControl.nod=a.state==='sleep'?-0.51:a.state==='dive'?-0.25:a.state==='pursue'?-0.16:0
    if(terrestrial){
      const fleeing=a.state==='flush'&&a.key!=='chick'
      wingControl.flush=fleeing&&open?1-smooth(.071,.469,age):0
      if(fleeing)wingControl.stroke=gamebirdLaunchStroke(t,entry.beat,a.phase,a.since)
      const moving=a.moving>.009
      input.gait=peck||a.state==='feed'?'forage':moving?'walk':'alert'
      input.peck=peck||(a.state==='feed'?Math.pow(max(0,sin(age*8.15)),2):0)
      input.strideWeight=moving?1:0
    }
    const pose=open?flight(input):rest(input)
    if(terrestrial&&!open) {
      // The ground sampler already placed its toes and bill on the local
      // chart. Preserve its hip bob and neck solve in a living scene.
      sizePoint(pose.position,a,frame).addScaledVector(base.up,a.y)
      pose.scale=a.rigScale
      pose.grip??=new Vector3()
      beak.copy(tip).applyMatrix4(pose.transforms.head)
      offset(pose.grip,pose,beak.x*a.rigLength,beak.y*a.rigScale,beak.z*a.rigScale)
      return pose
    }
    pose.flight=unfold
    pose.uv.set(a.x,a.z)
    pose.scale=a.rigScale
    pose.bank=a.bank*unfold*(1-nearFloor)
    const pitch=a.pitch*(1-flare)
    pose.pitch=open?pitch+(billHunter&&grip?-0.626:0.128)*flare:0
    pose.position.copy(base.position).addScaledVector(base.up,a.y+
      (entry.habitat==='swim'&&!open?model.anchors.width[1]*0.26:-foot*a.rigScale))
    orient(pose,frame.up,frame.forward)
    const M=pose.transforms
    if(open&&unfold<0.999) {
      // The wrist follows the moved upper arm. Sweep the primaries back
      // along the flanks during the final fraction of a landing.
      for(let j=0;j<2;j++) {
        const tag=j?'R':'L',s=j?1:-1
        const arm=M['arm'+tag],hand=M['hand'+tag]
        const close=1-smooth(0,1,unfold),w=1-close
        const hinge=getPart(model,'arm'+tag).pivot
        arm.multiply(temp.makeRotationY(-s*close*1.308)).scale(sc.set(1,1,0.18+0.82*w))
        arm.setPosition(hinge)
        v.copy(wrists[j]).applyMatrix4(arm)
        hand.multiply(temp.makeRotationY(-s*close*1.484)).scale(sc.set(1,1,0.21+0.79*w)).setPosition(v)
      }
    }
    if(M.feet&&!model.anchors.webbed) {
      const dist=a.distance/max(0.027,entry.length*0.372)
      const walk=clamp(a.moving/max(0.079,p.speed))*Number(!open)
      const spread=grip&&!billHunter?(a.state==='dive'?smooth(0.023,0.286,age):1-0.58*smooth(0.14,0.72,age)):0
      for(let j=0;j<2;j++) {
        const footstep=TAU*dist+j*Math.PI
        const gesture=walk*0.426*cos(footstep)
        const lift=walk*max(0,sin(footstep))*0.24
        const pull=grip&&a.state==='carry'?0.64*smooth(0.269,0.79,age):1.31
        const ang=open?(-pull*(1-spread)+0.287*spread)*unfold:gesture
        const shape=open?1:(1-lift)/max(0.4,cos(ang))
        M.feet[j].makeRotationZ(ang).scale(sc.set(1,shape,1))
          .setPosition(hip.x,hip.y,(j?1:-1)*model.anchors.width[0]*(0.35-0.174*spread))
      }
      if(!open&&legs&&a.y<0.01&&a.rigScale>0.99) legs(pose,t,base)
    }
    if(!open&&M.mantle&&entry.habitat!=='swim') M.mantle.makeTranslation(getPart(model,'mantle').pivot)
    if(peck>0) {
      // Solve a two-link triangle from the hip through the head to the
      // target. The bill reaches the worm while both toes stay planted.
      const dx=(strike?.reach??p.reach)/a.rigScale-hip.x,dy=foot-hip.y+0.002
      const radius=clamp(hypot(dx,dy),abs(neckLength-billLength)+.0001,neckLength+billLength-.0001)
      const cosine=(radius*radius+neckLength**2-billLength**2)/(2*radius*neckLength)
      const tilt=Math.atan2(dy,dx)+Math.acos(clamp(cosine,-1,1))
      const dip=(tilt-neckTilt)*peck
      transform.makeTranslation(hip.x,hip.y,0).multiply(spin.makeRotationZ(dip))
        .multiply(temp.makeTranslation(-hip.x,-hip.y,0))
      if(!M.body) M.body=new Matrix4()
      M.body.copy(transform)
      for(const key of ['tail','mantle','neck']) M[key]?.premultiply(transform)
      const pivot=v.copy(shoulder).add(hip).applyMatrix4(transform)
      const angle=Math.atan2(dy-neckLength*sin(tilt),dx-neckLength*cos(tilt))-billTilt
      M.head.makeRotationZ(angle*peck).setPosition(pivot)
    } else if(!open&&M.body) M.body.identity()
    if(flyHunter&&!billHunter&&M.feet) {
      talons.set(0,foot-hip.y,0).applyMatrix4(M.feet[0])
      talons.z=0
      beak.copy(talons)
    } else beak.copy(tip).applyMatrix4(M.head)
    orient(basis,pose.up,pose.forward,pose.bank,pose.pitch)
    basis.position.copy(pose.position)
    pose.grip??=new Vector3()
    offset(pose.grip,basis,beak.x*a.rigLength,beak.y*a.rigScale,beak.z*a.rigScale)
    if(load>0) {
      const other=world.get(a.target??a.carry)
      const height=other?clamp(world.profiles[other.key].reach*.88,.012,.046):.004
      // The ground reference is the sole. Load the top of the prey,
      // then ease the foot constraint out during the first wingbeats.
      const gap=perch.subVectors(pose.grip,base.position).dot(base.up)-a.y
      const shift=(height-gap)*load
      pose.position.addScaledVector(base.up,shift)
      pose.grip.addScaledVector(base.up,shift)
    }
    return pose
  }
}


export function makeWildlifePose({world,actor,model,ground=flat,water=ground}={}) {
  if(!world?.profiles?.[model?.key]||actor?.key!==model.key) throw new TypeError('Expected a matching regional animal and actor')
  const key=actor.key,entry=animalSpecies[key],p=world.profiles[key]
  // A sculpt may have a longer spine than the standard mesh. Match its
  // proportions only around the change of model, including the stride and
  // planted contact frame. Keep the simulation and its colliders unchanged.
  const length=model.anchors?.maturityLength
  const a=length>0&&(p.juvenile||actor.grewFrom)?Object.create(actor):actor
  const chart=p.water?water:ground
  const {motion}=entry
  const small=entry.pack==='mammals'
  const tracked=small||['hoof','stride','prowl','amble','bound','paddle'].includes(motion)
  const native=tracked||['reptiles','gastropods'].includes(entry.pack)
  const aquatic=motion==='paddle'||key==='otter'
  const base=makeFrame(),frame=makeFrame(),axis=new Vector3()
  const mouth=new Vector3(),tip=entry.motion==='hop'?extremity(model):null
  let attack=null,now=0
  // Local linear continuation is used for swing placement. During a
  // committed leap keep both launch and landing stations fixed.
  function path(t,out) {
    if(attack?.style==='snap'||attack?.style==='bite'||a.captor!=null)return out.set(a.x,a.z)
    if(attack?.style==='pounce') {
      const transfer=clamp((t-attack.start-attack.windup)/attack.effort)
      return out.set(attack.x+(attack.tx-attack.x)*transfer,attack.z+(attack.tz-attack.z)*transfer)
    }
    const dt=(t-now)/a.rigLength
    if(tracked||gamebirdKeys.has(key)) {
      // A collision can push the root sideways or briefly backwards. Its
      // velocity alone must never flip the skeleton by half a turn.
      const turn=clamp(a.turnRate*(t-now),-.817,.817),h=a.heading+.5*turn
      const length=dt*hypot(a.vx,a.vz)*(1-turn*turn/24)
      return out.set(a.x+length*cos(h),a.z+length*sin(h))
    }
    return out.set(a.x+dt*a.vx,a.z+dt*a.vz)
  }
  // Keep the original mid-stance station while the actor brakes or
  // changes direction. Each rig remembers only four contacts. Work in map
  // coordinates so contacts follow a deforming ground and survive growth.
  const stations=tracked?Array.from({length:4},()=>({stamp:-Infinity})):null
  if(stations)path.stance=(i,u,duty,t)=>{
    const foot=stations[i],span=now-foot.stamp,dt=t-now
    const fresh=span<0||span>.112||u<foot.u-.25||foot.gait!==input.gait
    if(fresh) {
      // A late sample in swing has no old footprint to reconstruct. Use
      // the normal unpinned route until we see an actual touchdown.
      foot.hold=u<=duty
      if(foot.hold) {
        const turn=clamp(a.turnRate*dt,-.73,.73),h=a.heading+.5*turn
        const reach=dt*hypot(a.vx,a.vz)*(1-turn*turn/24)
        foot.px=a.x+reach*cos(h)
        foot.pz=a.z+reach*sin(h)
        foot.yaw=a.heading+turn
      }
    }
    foot.u=u;foot.stamp=now;foot.gait=input.gait
    if(!foot.hold)return
    foot.heading=foot.yaw
    if(u>duty){
      // A late acceleration can leave the old station beyond the reach of
      // the leg. Fade that history out as soon as the toe has rolled off.
      const k=smooth(duty,duty+.58*(1-duty),u)
      if(k===1)return
      const turn=clamp(a.turnRate*dt,-.817,.817),h=a.heading+.5*turn
      const reach=dt*hypot(a.vx,a.vz)*(1-turn*turn/24)
      const angle=a.heading+(abs(a.turnRate*dt)>.817?.5:1)*turn-foot.yaw
      foot.heading+=k*Math.atan2(sin(angle),cos(angle))
      foot.x=foot.px+k*(a.x+reach*cos(h)-foot.px)
      foot.z=foot.pz+k*(a.z+reach*sin(h)-foot.pz)
    }else{foot.x=foot.px;foot.z=foot.pz}
    const dx=foot.x-a.x,dz=foot.z-a.z,c=cos(a.heading),s=sin(a.heading)
    const adjust=(dx*c+dz*s)*(1/a.rigLength-1/a.rigScale)
    foot.x=a.x+dx/a.rigScale+c*adjust
    foot.z=a.z+dz/a.rigScale+s*adjust
    return foot
  }
  const resize=p.juvenile||a.grewFrom||a.rigScale!==1
  const supportGround=resize?fittedSurface(ground,a,frame):ground
  const opts={model,ground:native?supportGround:flat,water:aquatic?water:flat,perchSurface:flat,
    flower:()=>flat.frame,perch:()=>flat.frame,home:flat.frame,phase:a.phase}
  if(native||entry.kind==='fish'||entry.pack==='twilight') opts.path=path
  const bird=entry.kind==='bird'?birdRig(model,a,chart===ground?supportGround:chart,frame,path,world):null
  const evaluate=bird?null:makeAnimalMotion(opts)
  const input={seconds:0,wind:new Vector3(),season:'summer',weather:'sun',hour:14}
  const lookBase=makeFrame(),matrix=new Matrix4()
  const support=makeFrame()
  // The field samplers return world-space feet. A chart controlled by a
  // wildlife actor needs its own tripod contacts, including when inverted.
  function insectFeet(pose,pace) {
    const stride=model.span*.346,weight=smooth(.00024,p.speed*.58,pace)
    const damp=p.submerged||p.water
    const c=cos(a.heading),s=sin(a.heading)
    for(let i=0;i<pose.feet.length;i++) {
      const f=pose.feet[i],phase=a.distance/stride+a.phase/TAU+.5*f.tripod
      const u=phase-Math.floor(phase),swing=smooth(.62,1,u)
      const shift=stride*(.31-u+swing)*weight
      const x=f.x+shift,z=f.z
      chart.sample(a.x+c*x-s*z,a.z+s*x+c*z,now,support)
      f.planted=!damp&&(weight<.01||u<=.62)
      f.lift=model.span*.046*weight*sin(Math.PI*swing)
      f.position.copy(support.position).addScaledVector(support.up,a.y+f.lift+(damp?(f.y??0):0))
      f.up.copy(support.up)
    }
  }
  const predator=motion==='stride'
  const transition=model.anchors.skin&&tracked?gaitTransition(model,motion,a):null
  return function sample(seconds=world.time) {
    now=seconds
    if(a!==actor){
      const blend=p.juvenile?smooth(.32,1,a.age):1-smooth(1,1.47,a.age)
      a.rigLength=actor.rigLength*(1+blend*(length-1))
    }
    const age=seconds-a.since
    const speed=hypot(a.vx,a.vz)/a.rigLength,pace=hypot(speed,a.turnRate*pivotRadius(p))
    sampleSurface(chart,p,a,seconds,base)
    // A shore species can use both charts. Comparing along the local
    // normal also works on the far side of a planet. In shallow water
    // the ground still supports the feet, even when the actor is eating.
    let afloat=false
    if(aquatic) {
      if(ground!==water){
        ground.sample(a.x,a.z,seconds,support)
        const depth=axis.subVectors(base.position,support.position).dot(base.up)
        afloat=depth> -model.foot*a.rigScale*(key==='otter'?1.21:1.116)
        if(!afloat)sampleSurface(ground,p,a,seconds,base)
      }
      input.afloat=afloat
    }
    axis.copy(base.forward).multiplyScalar(cos(a.heading)).addScaledVector(base.across,sin(a.heading))
    orient(frame,base.up,axis)
    frame.position.copy(base.position)
    input.seconds=seconds
    input.heading=a.heading
    input.pathDistance=a.distance/a.rigLength
    if(tracked||gamebirdKeys.has(key)) {
      input.turning=abs(a.turnRate)*pivotRadius(p)>.011
      const length=strideLength(key,p,a.state,speed,afloat)
      input.stridePhase=aquatic&&!afloat?a.phase/TAU+input.pathDistance/length:a.stridePhase
      input.strideSeconds=pace>.005?clamp(length/pace,small?.064:.132,2.4):undefined
    }
    if(entry.motion==='signal'||entry.motion==='glimmer'){
      const site=world.site
      input.hour=site.hour
      input.sunrise=site.sunrise
      input.sunset=site.sunset
      input.weather=site.weather
      input.artificialLight=site.artificialLight||!a.active
    }
    if(key==='earthworm')input.suspension=a.captor!=null&&
      world.profiles[world.get(a.captor)?.key]?.attack==='peck'?smooth(.06,.206,age):0
    if(entry.motion==='signal')input.wingOpen=clamp(max(a.y>0.035?1:0,a.wing))
    if(entry.motion==='hawking'||entry.motion==='signal') {
      input.bank=a.bank
      input.pitch=a.pitch
    }
    if(entry.kind==='reptile') input.bite=a.state==='snap'?smooth(-.004,.114,age):
      a.state==='eat'?1-smooth(.047,.39,age):0
    input.alarm=a.state==='withdraw'||a.state==='freeze'?1:a.alert*0.56
    const strike=a.attack??a.recentStrike
    attack=strike&&seconds-strike.start<strike.duration+0.239?strike:null
    const feeding=a.state==='eat'||a.state==='feed'||a.state==='bite'
    const sleeping=a.state==='sleep'||a.state==='rest'
    const watching=a.state==='freeze'||a.alert>.41
    const moving=pace>max(.004,p.speed*.047)
    if(tracked){
      input.gait=moving?travelGait(key,p,a.state,speed,afloat):'idle'
      input.strideWeight=smooth(.001,p.speed*.337,pace)
      if(aquatic) {
        if(feeding) input.gait='forage'
        else if(!moving&&watching)input.gait='alert'
        else if(!moving&&sleeping&&!afloat&&key==='otter')input.gait='rest'
        if(!moving)input.strideWeight=0
        input.lookDown=feeding?smooth(-.04,.146,age)*(afloat?.46:.934):undefined
      } else if(motion==='hoof') {
        if(feeding) input.gait='graze'
        else if(!moving&&watching)input.gait='alert'
        else if(sleeping)input.gait='rest'
      } else if(key==='hedgehog') {
        if(watching||a.state==='withdraw')input.gait='curl'
        else if(feeding)input.gait='forage'
        input.lookDown=a.state==='eat'?1.06+.069*sin(17.2*seconds):a.state==='bite'?smooth(0,.098,age):undefined
        input.lookYaw=attack||a.state==='eat'?0:undefined
      } else if(key==='european-mole'&&a.state==='burrow')input.gait='dig'
      else if(!predator) {
        if(feeding) input.gait='forage'
        else if(!moving&&watching)input.gait='alert'
        else if(sleeping&&motion==='prowl')input.gait='rest'
      }
    }
    if(predator) {
      if(attack?.style==='pounce') input.gait='jump'
      else if(a.state==='sleep') input.gait='sleep'
      else if(a.state==='rest'&&a.hunger<.63)input.gait='sit'
      input.bite=a.state==='eat'?0.49+0.49*sin(14*seconds):0
      input.lookDown=a.state==='eat'||a.state==='feed'?smooth(-.038,0.168,age)*(.946+.048*sin(seconds*11)):a.state==='stalk'?0.215:0
      input.lookYaw=a.state==='eat'||a.state==='stalk'||attack?0.026*sin(3.21*seconds):undefined
      input.jumpSeconds=attack?.effort
      if(attack) input.jumpPhase=(now-attack.start-attack.windup)/attack.effort
      else input.jumpPhase=undefined
    }
    if(entry.motion==='hop') {
      const hop=a.hop??a.recentHop
      input.hopPhase=hop?(now-hop.at)/hop.duration:-.74
    }
    // Nature Studio (not in animaJS): a host that steers one animal can ask it, standing, for one of its own actions
    if(!bird&&a.act&&!moving)input.gait=a.act
    transition?.begin(input)
    const pose=bird?bird(input,base):evaluate(input)
    if(!pose) return null
    if(!bird) {
      if(entry.motion==='hop')pose.rise=a.y
      const burrow=a.state==='burrow'?smooth(0,0.47,age)*model.span*0.089:0
      if(!native) {
        orient(pose,frame.up,frame.forward)
        pose.position.copy(base.position).addScaledVector(base.up,a.y-burrow-
          (p.submerged?0:model.foot*a.rigScale))
        if(pose.feet?.length&&entry.kind==='insect') {
          pose.contact=null
          insectFeet(pose,pace)
        }
        if(entry.kind==='insect'&&p.air) {
          pose.flight=clamp(max(a.y>0.035&&a.state!=='feed'?1:0,a.wing))
          if(a.state==='feed'&&a.patch!=null&&world.getPatch(a.patch)?.kind==='flower') {
            if(pose.contact)pose.position.copy(base.position).addScaledVector(base.up,a.y)
            pose.flight=0
            pose.probe=1
          } else pose.contact=null
        }
      } else {
        const height=predator&&attack?.style==='pounce'?0:a.y
        if(resize) {
          sizePoint(pose.position,a,frame)
          if(pose.paws)for(const paw of pose.paws) {
            sizePoint(paw.position,a,frame)
            if(paw.toe)sizePoint(paw.toe,a,frame)
          }
        }
        pose.position.addScaledVector(base.up,height-burrow)
        if(pace<0.003&&entry.pack!=='reptiles') orient(pose,frame.up,frame.forward)
      }
      if(aquatic)pose.afloat=afloat
      transition?.end(pose,base)
      if(tracked&&model.anchors.nose) {
        mouth.fromArray(model.anchors.nose)
        if(predator) {
          const s=model.anchors.scale
          mouth.x-=.009*s
          mouth.y-=.014*s
        }else if(motion==='bound'||key==='hedgehog')mouth.y-=.012*model.anchors.scale
        mouth.applyMatrix4(pose.skin[9]??pose.skin[4])
      } else if(entry.kind==='reptile') {
        mouth.fromArray(model.anchors.snout).applyMatrix4(pose.skin[model.anchors.headBone])

      } else if(tip&&pose.transforms?.head) {
        if(a.state==='tongue') pose.transforms.head.multiply(matrix.makeRotationZ(0.12))
        mouth.copy(tip).applyMatrix4(pose.transforms.head)
      } else mouth.set(min(p.reach,0.4*model.span),0,0)
      orient(lookBase,pose.up,pose.forward,pose.bank,pose.pitch)
      lookBase.position.copy(pose.position)
      pose.grip??=new Vector3()
      offset(pose.grip,lookBase,mouth.x*a.rigLength,mouth.y*a.rigScale,mouth.z*a.rigScale)
    }
    pose.scale=a.rigScale
    pose.aspect=a.rigLength/a.rigScale
    pose.visible=!a.hidden&&!a.removed
    pose.state=a.state
    pose.seconds=seconds
    if(a.captor!=null) {
      const carrier=world.get(a.captor)
      if(carrier&&['common-vole','wood-mouse','common-shrew'].includes(a.key)) {
        const hang=smooth(0,0.26,seconds-a.since)
        suspendSmall(pose,model,hang,.214*sin(9*age)*hang)
      }
    }
    return pose
  }
}


// An optional batched Three.js layer. Loading, world time and budgets stay
// with the host. A missing pack is reported, not synchronously fetched.
export function makeWildlifeLayer({parent,world,models,ground=flat,water=ground,batchFar=true,castShadow=false}={}) {
  if(!parent?.isObject3D||!world?.actors||!(models instanceof Map)) throw new TypeError('Expected a scene, wildlife world and loaded models')
  const root=new Group()
  root.name='Wildlife'
  parent.add(root)
  const rigs=new Map(),groups=new Map(),poses=new Map(),requested=new Map(),missing=new Set(),counts=new Map()
  const visual={},chartPoint=makeFrame(),grasp=new Vector3()
  const origin=new Vector3(),point=new Vector3(),norm=new Vector3(),direction=new Vector3(),base=makeFrame()
  const stats={visible:0,near:0,close:0,far:0,calls:0,triangles:0,culled:0,sampled:0,missing:0}
  const keys=['visible','near','close','far','calls','triangles','culled']
  const q=new Quaternion(),size=new Vector3(),matrix=new Matrix4(),inverse=new Matrix4()
  let disposed=false,tongues
  function line(a,b,f,n) {
    if(!tongues) {
      tongues=new InstancedMesh(new CylinderGeometry(0.00094,0.0014,1,6),
        new MeshStandardMaterial({color:0xbe6462,roughness:0.47}),64)
      tongues.name='Frog tongues'
      tongues.frustumCulled=false
      root.add(tongues)
    }
    direction.subVectors(b,a)
    const length=direction.length()*f
    if(length<0.0001||n>=64) return n
    direction.normalize()
    point.copy(a).addScaledVector(direction,length*0.5)
    matrix.compose(point,q.setFromUnitVectors(Up,direction),size.set(1,length,1))
    tongues.setMatrixAt(n,matrix.premultiply(inverse))
    return n+1
  }
  function update(view=null,seconds=world.elapsed) {
    if(disposed) throw new Error('Disposed wildlife layer')
    for(const k of keys) stats[k]=0
    stats.sampled=stats.missing=0
    poses.clear();requested.clear();missing.clear()
    counts.clear()
    const time=max(0,seconds-1/30)
    for(const [id,rig] of rigs) {
      if(world.get(id)!==rig.actor||models.get(rig.actor.key)!==rig.model) rigs.delete(id)
    }
    for(const a of world.actors) {
      if(a.hidden||a.removed) continue
      const model=models.get(a.key)
      if(!model){missing.add(a.key);stats.missing++;continue}
      const rule=world.profiles[a.key],chart=rule.water?water:ground
      world.interpolate(a.id,visual,seconds)
      // Reject ground animals with one height lookup. Allow for any slope
      // by expanding the sphere from the contact point to the model centre.
      let radius=model.radius*1.52*max(1,a.rigLength,a.rigScale)
      if(view&&chart.point&&visual.y===0) {
        chart.point(visual.x,visual.z,time,origin)
        radius+=abs(model.foot)
      } else {
        sampleSurface(chart,rule,visual,time,base)
        origin.copy(base.position).addScaledVector(base.up,visual.y-model.foot)
      }
      if(view&&!view.visible(origin,radius)) {stats.culled++;continue}
      let rig=rigs.get(a.id)
      if(!rig||rig.model!==model) {
        const display=Object.create(a)
        rig={actor:a,model,display,sample:makeWildlifePose({world,actor:display,ground,water,model}),next:-Infinity,
          state:null,pose:null,center:origin.clone()}
        rigs.set(a.id,rig)
      }
      const distance=view?view.eye.distanceTo(origin)/(model.span*a.rigLength):0
      const moving=a.carry!=null||a.captor!=null||a.attack||a.hop||a.alarm!=null
      const interval=moving||distance<14?0:distance<37?1/15:distance<82?1/8:1/4
      if(!rig.pose||a.state!==rig.state||seconds+1e-8>=rig.next||seconds<rig.at||!interval) {
        Object.assign(rig.display,visual)
        rig.pose=rig.sample(time)
        rig.next=seconds+interval
        rig.at=seconds
        rig.state=a.state
        rig.center.copy(origin)
        stats.sampled++
      } else {
        norm.subVectors(origin,rig.center)
        rig.pose.position.add(norm)
        rig.pose.grip?.add(norm)
        if(rig.pose.feet)for(const foot of rig.pose.feet)foot.position.add(norm)
        if(rig.pose.paws)for(const paw of rig.pose.paws){paw.position.add(norm);paw.toe?.add(norm)}
        rig.center.copy(origin)
      }
      if(!rig.pose?.visible) continue
      poses.set(a.id,rig.pose)
      counts.set(a.key,(counts.get(a.key)??0)+1)
    }
    root.updateWorldMatrix(true,false)
    inverse.copy(root.matrixWorld).invert()
    let n=0
    for(const [id,pose] of poses) {
      const a=world.get(id)
      if(a.captor!=null) {
        const owner=poses.get(a.captor)
        if(owner?.grip) {
          const age=time-a.since,settle=smooth(0,0.246,age)
          const host=world.get(a.captor),profile=world.profiles[host.key]
          const leap=profile.attack==='pounce',tongue=profile.attack==='tongue'
          const hanging=profile.attack==='peck'&&a.key==='earthworm'
          const grab=tongue?smooth(-.037,.078,age):leap?smooth(.036,.32,age):smooth(-.026,.091,age)
          const pickup=a.pickup
          const floor=models.get(a.key).foot*a.rigScale
          if(pickup) {
            const chart=world.profiles[a.key].water?water:ground
            chart.sample(pickup.x,pickup.z,time,chartPoint)
            grasp.copy(chartPoint.position).addScaledVector(chartPoint.up,pickup.y-floor)
            direction.copy(chartPoint.forward).multiplyScalar(cos(pickup.heading)).addScaledVector(chartPoint.across,sin(pickup.heading))
            const angle=Math.atan2(owner.forward.dot(chartPoint.across),owner.forward.dot(chartPoint.forward))+
              (hanging?1.109:0)
            const turn=Math.atan2(sin(angle-pickup.heading),cos(angle-pickup.heading))
            direction.applyAxisAngle(chartPoint.up,-turn*(hanging?smooth(.045,.194,age):settle))
          } else direction.copy(owner.forward)
          if(hanging)orient(pose,owner.up,direction)
          else orient(pose,owner.up,direction,0.13*settle,settle*(-0.19+0.078*sin(9*time)))
          pose.position.copy(owner.grip).addScaledVector(pose.up,models.get(a.key).foot*0.57)
          if(pickup)pose.position.lerp(grasp,1-grab)
          if(tongue) {
            n=line(owner.grip,pose.position,1,n)
            pose.scale*=1-0.98*smooth(.054,.17,age)
          }
          if(profile.attack==='peck') {
            pose.scale*=1-0.86*smooth(0.21,0.744,age)
            if(pickup)pose.position.addScaledVector(chartPoint.up,max(0,-floor*pose.scale-
              point.subVectors(pose.position,chartPoint.position).dot(chartPoint.up)))
          }
          if(profile.attack==='snap'||profile.attack==='bite') {
            pose.scale*=1-.897*smooth(.104,.749,age)
            const span=models.get(a.key).span*pose.scale
            pose.position.addScaledVector(owner.forward,.31*span*grab)
            pose.position.addScaledVector(owner.up,-.058*span*grab)
          }
          if(pose.feet)for(const f of pose.feet) {
            offset(f.position,pose,f.x,f.y??models.get(a.key).foot,f.z)
            f.up.copy(pose.up)
            f.planted=false
          }
        }
      }
      if(a.state==='tongue'&&pose.grip) {
        const b=poses.get(a.target)
        if(b) n=line(pose.grip,b.position,smooth(0.009,0.067,time-a.since),n)
      }
    }
    if(tongues) {
      tongues.count=n
      tongues.visible=n>0
      if(n) {tongues.instanceMatrix.needsUpdate=true;stats.calls++;stats.triangles+=tongues.geometry.index.count*n/3}
    }
    for(const [key,count] of counts) {
      let slot=groups.get(key)
      if(!slot||slot.capacity<count||slot.group.model!==models.get(key)) {
        const capacity=2**Math.ceil(Math.log2(count))
        slot?.group.dispose()
        const group=makeAnimalGroup(root,models.get(key),capacity,{batchFar})
        if(castShadow) for(const row of group.parts) row.mesh.castShadow=!row.side&&!row.coarse
        slot={group,capacity}
        groups.set(key,slot)
      }
      requested.set(key,slot.group)
      slot.group.reset(view)
    }
    for(const [id,pose] of poses) requested.get(world.get(id).key).place(pose)
    for(const [key,{group}] of groups) {
      if(!requested.has(key)) {
        if(group.model!==models.get(key)) {
          group.dispose()
          groups.delete(key)
          continue
        }
        if(!group.root.visible) continue
        group.reset(view)
      }
      const report=group.finish()
      for(const k of keys) stats[k]+=report[k]
    }
    return stats
  }
  function dispose() {
    if(disposed)return
    disposed=true
    for(const {group} of groups.values()) group.dispose()
    tongues?.geometry.dispose();tongues?.material.dispose();tongues?.dispose()
    groups.clear();rigs.clear();poses.clear();requested.clear();missing.clear();counts.clear()
    root.removeFromParent()
  }
  return {root,stats,poses,missing,update,dispose}
}
