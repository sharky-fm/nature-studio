import { Matrix4, Vector2, Vector3 } from 'three'
import { walk } from './wildlife-gaits.js'
import { solver } from './joints.js'
import { catRun, dogRun, step, trot, readTrack, catAngles, catHindStep } from './stride-tracks.js'
import { clamp, makeFrame, makeSurface, mod, offset, orient, smooth, TAU } from './frame.js'

export const carnivoreActions=Object.freeze(['walk','stalk','trot','run','jump','sit','groom','sleep','idle'])
const panting=Object.freeze([...carnivoreActions,'pant'])
const rearing=Object.freeze(['walk','trot','run','sit','rear','sleep','idle'])
export function carnivoreGaits(key) {
  return key==='brown-bear'?rearing:['border-collie','shepherd-dog','dachshund','wolf'].includes(key)?panting:carnivoreActions
}
// Duration, speed in design units, fore and hind stance, hind lead.
// The table sets the travel distance. Contacts still solve in world space.
const gaits={
  walk:[.706,.53,.638,.61,.233],
  stalk:[1.18,.212,.719,.687,.232],
  trot:[.496,1.02,.443,.418,.493],
  run:[.393,2.07,.241,.224,0]
}
const {sin,cos,sqrt,min,max}=Math
const v=p=>new Vector3().fromArray(p)
const interpolate=(a,b,u)=>a+(b-a)*u
const bell=(a,b,t)=>sin(Math.PI*clamp((t-a)/(b-a)))**2
const takeoff=0.96,cycle=3.64

// A small cyclic jump circuit for the study. A host-supplied path replaces
// horizontal travel. The actual flight uses constant vertical acceleration.
function traverse(t,flight) {
  const d=t-takeoff,lead=0.137,brake=0.163
  const whole=flight+(lead+brake)/2
  if(d<0) return max(0,d+lead)**2/(2*lead*whole)
  if(d<=flight) return (lead*0.5+d)/whole
  return 1-max(0,brake+flight-d)**2/(2*brake*whole)
}

// The difference between the two included angles fixes the angle between
// the femur and metatarsus. Sum those vectors into a single virtual link,
// solve the resulting triangle against the planted pad, then unfold it.
// This preserves lengths on slopes and allows both joints to yield together.
function hindTilt(A,D,femur,tibia,metatarsus,phase) {
  const knee=readTrack(catAngles,phase,1,true)*angleUnit
  const heel=readTrack(catAngles,phase,2,true)*angleUnit
  const offset=knee-heel
  const x=femur+metatarsus*cos(offset),y=metatarsus*sin(offset)
  const link=sqrt(x*x+y*y),span=max(.00001,A.distanceTo(D))
  const ratio=(link*link+span*span-tibia*tibia)/(2*link*span)
  const direction=Math.atan2(D.x-A.x,A.y-D.y)
  const angle=direction+Math.acos(clamp(ratio,-.973,.989))-Math.atan2(y,x)
  return -angle-offset
}
const angleUnit=Math.PI/1800

export function makeCarnivore({model,ground=makeSurface(),path,activity='walk',phase=0}={}) {
  const {key}=model
  const fox=key==='red-fox',bear=key==='brown-bear',short=key==='dachshund'
  const bandit=key==='raccoon'||key==='raccoon-dog'
  const dog=key==='border-collie'||short||key==='shepherd-dog'
  const kitten=key.endsWith('kitten'),persian=key.startsWith('persian-')
  const siam=key.startsWith('siamese-'),forest=key.startsWith('norwegian-')
  const feline=kitten||persian||siam||forest||['lynx','wildcat','domestic-cat'].includes(key)
  const canine=!feline&&!bear&&!bandit
  const allowed=carnivoreGaits(key)
  const anchors=model.anchors,scale=anchors.scale
  const hips=v(anchors.hips),chest=v(anchors.chest),neck=v(anchors.neck),head=v(anchors.head)
  const ears=anchors.ears.map(v),eyes=anchors.eyes.map(v),jaw=v(anchors.jaw)
  const legs=anchors.legs.map(l=>l.map(v))
  const half=hips.clone().lerp(chest,0.5)
  const restSpan=(chest.x-hips.x)*.5
  const tempo=anchors.tempo??(fox?1.07:1)
  const stride=short?.563:bear?.896:bandit?.784:fox?1.043:canine?1.106:walk[key]/(scale*gaits.walk[0]*gaits.walk[1])
  const leg=-model.foot/(.215*scale)
  const H=-model.foot
  const trackPower=short?.547:bear?.56:bandit?.757:persian?.822:kitten?.915:1
  const toeLength=legs.map(([,,,d,e])=>e.x-d.x+(d.y+H)*(bear?1.84:bandit?2.492:feline?1.74:2.245))
  const poseScale=scale*(short?.456:bear?.523:bandit?.721:persian?.771:1)
  const rollScale=short?.46:bandit?.69:bear?.418:persian?.802:1
  const nose=anchors.nose?v(anchors.nose):new Vector3(fox?.259:.241,fox?.003:.014,0).multiplyScalar(scale)
  const tail=v(anchors.tail),link=anchors.tailLength/8
  const skin=Array.from({length:anchors.skin},()=>new Matrix4())
  const {delta,segment,elbow,extend}=solver(skin)
  const paws=legs.map(([,,,d],i)=>({position:new Vector3(),toe:new Vector3(),up:new Vector3(),planted:false,
    bindSole:new Vector3(d.x,model.foot,d.z),bindToe:new Vector3(d.x+toeLength[i],model.foot,d.z)}))
  const pose=Object.assign(makeFrame(),{phase,skin,transforms:{body:new Matrix4()},paws,flight:0,rise:0})
  const hip=new Vector3(),rib=new Vector3(),skull=new Vector3(),scruff=new Vector3(),mid=new Vector3()
  const temp=new Vector3(),temp2=new Vector3(),target=new Vector3(),size=new Vector3(),hinge=new Vector3(),tip=new Vector3()
  const A=new Vector3(),B=new Vector3(),C=new Vector3(),D=new Vector3()
  const armA=new Vector3(),armB=new Vector3(),armC=new Vector3(),armD=new Vector3()
  const front=new Vector3(),across=new Vector3(),up=new Vector3(),world=new Vector3(),axis=new Vector3()
  const soleFrame=makeFrame(),toeHeading=new Vector3(),nextHeading=new Vector3()
  const contactNormal=new Vector3(),foreAxis=new Vector3(),sideAxis=new Vector3(),heel=new Vector3()
  const here=new Vector2(),next=new Vector2(),then=new Vector2(),prev=new Vector2()
  const defaultTravel=sqrt((fox?.24:short?.128:key==='lynx'?.346:bandit?.153:persian?.153:forest?.24:siam?.261:.218)*scale*8/9.81)
  let travel=defaultTravel
  const distance=(fox?1.13:key==='lynx'?1.418:1.04)*stride*scale*(ground.center&&model.span<1?.68:1)
  let mode,gait,time,heading,period,speed,radius
  function route(t,out) {
    if(path) { path(t,out);return out }
    if(mode==='jump') {
      const n=Math.floor(t/cycle),f=traverse(mod(t,cycle),travel)
      const yaw=n*Math.PI/2
      return out.set((f-0.5)*cos(yaw)+0.5*sin(yaw),(f-0.5)*sin(yaw)-0.5*cos(yaw)).multiplyScalar(distance)
    }
    if(!speed)return out.set(0,0)
    const r=radius
    const a=phase+t*speed/r
    return out.set(r*sin(a),-r*cos(a))
  }
  function direction(t) {
    if(!path) {
      if(mode==='jump') return (Math.floor(t/cycle)+smooth(2.07,cycle-0.08,mod(t,cycle)))*Math.PI/2
      return speed?phase+t*speed/radius:heading
    }
    route(t-0.006,prev);route(t+0.006,next)
    return next.distanceToSquared(prev)>1e-12?Math.atan2(next.y-prev.y,next.x-prev.x):heading
  }
  // Evaluate the socket at the middle of stance, not under today's body.
  // This holds a paw at one point of the terrain for its complete contact.
  function support(t,x,z,out,normal,facing,station) {
    const a=station?.heading??direction(t),c=cos(a),s=sin(a)
    if(station)then.set(station.x,station.z)
    else route(t,then)
    const X=then.x+x*c-z*s,Z=then.y+x*s+z*c
    if(normal&&ground.sample){
      ground.sample(X,Z,time,soleFrame)
      normal.copy(soleFrame.up)
      facing.copy(soleFrame.forward).multiplyScalar(c).addScaledVector(soleFrame.across,s)
      return out.copy(soleFrame.position)
    }
    normal?.copy(pose.up)
    facing?.copy(pose.forward).multiplyScalar(cos(a-heading)).addScaledVector(pose.across,sin(a-heading))
    return ground.point(X,Z,time,out)
  }
  function local(out,point) {
    temp.subVectors(point,pose.position)
    return out.set(temp.dot(pose.forward),temp.dot(pose.up),temp.dot(pose.across))
  }
  return function sample(frame) {
    time=frame.seconds
    travel=frame.jumpSeconds??defaultTravel
    if(!(Number.isFinite(travel)&&travel>0))throw new RangeError('Expected positive jump duration')
    mode=frame.gait??activity
    if(!allowed.includes(mode)) mode='walk'
    gait=gaits[mode]
    period=path&&gait&&frame.strideSeconds!=null?frame.strideSeconds:(gait?.[0]??1)*tempo
    speed=(gait?.[1]??0)*stride*scale/tempo*(kitten&&mode==='run'?.923:1)
    radius=model.span*(mode==='run'?3.34:mode==='trot'?2.63:1.762)
    if(key==='domestic-cat'||fox)radius=ground.center?.45:mode==='run'?1.59:mode==='trot'?1.06:.68
    if(!path&&speed&&key!=='domestic-cat'&&!fox){
      const turns=max(1,Math.round(16*speed/(TAU*radius)))
      radius=16*speed/(TAU*turns)
      period=16/Math.round(16/period)
    }
    heading=frame.heading??phase
    route(time,here)
    heading=direction(time)
    const c=cos(heading),s=sin(heading)
    const x=here.x,z=here.y,dx=scale*0.106,dz=scale*0.068
    ground.point(x,z,time,pose.position)
    ground.point(x+dx*c,z+dx*s,time,front).sub(ground.point(x-dx*c,z-dx*s,time,temp))
    ground.point(x-dz*s,z+dz*c,time,across).sub(ground.point(x+dz*s,z-dz*c,time,temp))
    up.crossVectors(across,front)
    orient(pose,up,front)
    let weight=gait?clamp(frame.strideWeight??1):0
    if(path&&gait&&!frame.turning) weight*=smooth(0.00005,0.0016*scale,next.distanceTo(prev))
    const cycleAt=frame.stridePhase??time/period+phase/TAU
    const beat=TAU*cycleAt
    const running=mode==='run',stalk=mode==='stalk'?1:0
    const nap=mode==='sleep'?1:0,groom=mode==='groom'?1:0
    const rear=mode==='rear'?smooth(.311,1.52,mod(time,8))*(1-smooth(5.761,7.36,mod(time,8))):0
    const pant=mode==='pant'?.754+.232*sin(time*13.873+phase):0
    const sit=mode==='sit'||groom?1:0,rest=sit+nap
    const jumping=mode==='jump'
    const jumpTime=jumping?(frame.jumpPhase==null?mod(time,cycle)-takeoff:frame.jumpPhase*travel):-3
    const f=jumpTime/travel
    const lift=smooth(-0.15,0.017,jumpTime)
    const land=smooth(travel-0.03,travel+0.164,jumpTime)
    const airborne=lift*(1-land)
    const prep=bell(-0.49,0.035,jumpTime),brace=bell(travel-0.01,travel+0.315,jumpTime)
    const rise=4.905*max(0,jumpTime*(travel-jumpTime))
    // Preserve the parabolic flight and its take-off / touchdown velocity.
    // The leg spring travels a short distance on either side of flight,
    // instead of stopping the chest instantly on the first landing frame.
    const impact=4.905*travel,loadSpan=min(.102,.672*H/impact)
    const dt=max(0,-jumpTime,jumpTime-travel)
    const absorb=-impact*dt*clamp(1-dt/loadSpan)**2
    const breath=sin((nap?2.32:3.37)*time+phase)
    const run=running?weight:0
    const dip=clamp(frame.lookDown??0)
    const crouch=smooth(0.25,1,dip)*(1-0.8*brace)*(1-airborne)
    const trotting=mode==='trot'
    const track=running?(feline?catRun:dogRun):trotting?trot:step
    const unit=mod(cycleAt,1)
    const power=run*trackPower
    const rumpShift=running?power*readTrack(track.back,unit,1,true):0
    const withersShift=running?power*readTrack(track.back,unit,2,true):0
    const pollShift=running?power*readTrack(track.back,unit,3,true):0
    const stepping=feline&&mode==='walk'
    const hindLead=trotting?gait[4]:fox?.259:kitten?.143:stepping?.217:siam?.208:gait?.[4]??0
    const hindBeat=beat+TAU*hindLead
    const vertical=stepping?H*weight*trackPower:0
    const pelvisRise=-vertical*.0302*cos(2*hindBeat-.672)
    const chestRise=vertical*.0264*cos(2*hindBeat-.319)
    const bob=stepping?.5*(pelvisRise+chestRise):running?.5*H*(rumpShift+withersShift):
      -H*trackPower*weight*(trotting?.046:stalk?.014:.022)*cos(beat*2-(trotting?2.534:1.923))
    const restLevel=short?.707:bear?.747:bandit?.692:canine?.643:persian?.729:forest?.625:kitten?.618:.571
    const napLevel=short?.624:bear?(anchors.restHeight??.709):bandit?.66:canine?.519:persian?.666:forest?.524:kitten?.541:.471
    const h=H+bob+poseScale*(.0017*breath-.043*stalk
      -(short?.04:.07)*prep-(short?.018:.053)*brace+.01*airborne-.031*crouch)+rise+absorb
      +H*((restLevel-1)*sit+(napLevel-1)*nap)
    pose.position.addScaledVector(pose.up,h)
    pose.seconds=time
    pose.gait=mode
    pose.rise=rise
    pose.heading=heading
    pose.uv??=new Vector2()
    pose.uv.copy(here)
    pose.state=jumping?(jumpTime< -0.47?'watching':jumpTime<0?'crouching':f<0.44?'launch':f<1?'reaching':
      jumpTime<travel+0.32?'landing':'watching'):mode
    pose.action=({rear:'Standing up',pant:'Panting',walk:'Walking',stalk:'Stalking',trot:'Trotting',run:'Running',sit:'Sitting',sleep:'Sleeping',groom:'Grooming',idle:'Listening',
      watching:'Watching',crouching:'Crouching',launch:'Leaping',reaching:'Reaching',landing:'Landing'})[pose.state]
    // Pelvis and scapula move out of phase. Use the horizontal body frame
    // for the pads, leaving the back and the neck free to flex independently.
    const nod=(short?.593:1)*(airborne*(.36-.98*smooth(.024,1.13,f))+.08*prep-.19*brace)
    const pitch=nod+clamp(leg,.621,1)*((short?.511:bear?.496:bandit?.521:.661)*sit-.064*stalk-.19*crouch)+1.146*rear
    const twist=weight*(stepping?.059:running?.018:trotting?.043:kitten?.089:persian?.079:siam?.057:.071)*sin(beat+.23)
    const pelvicRoll=stepping?-.097*weight*sin(beat+.077):twist
    const pelvicYaw=stepping?.072*weight*cos(beat-.931):-twist
    const fold=running?(1-readTrack(track.back,unit,0,true))*power:0
    const wide=restSpan*(1-fold)
    const centreX=half.x-(1-cos(pitch))*wide*rear+H*(.047*sit-.076*rear)
    const centreY=sin(pitch)*wide*rear
    hip.set(centreX+.008*sit*scale-cos(pitch)*wide,hips.y+centreY-sin(pitch)*wide,-twist*wide)
    rib.set(centreX-.02*sit*scale+cos(pitch)*wide,chest.y+centreY+sin(pitch)*wide+.002*breath*scale,twist*wide)
    // The pelvis gathers under the trunk as the hands take weight.
    // In a walk the two ends of the spine change height in opposition.
    const counter=stepping?.5*(chestRise-pelvisRise):H*(running?.5*(withersShift-rumpShift):
      (trotting?.009:.027)*weight*trackPower*sin(beat*2-.506))
    rib.y+=counter
    hip.y-=counter
    if(sit){
      hip.y=H*(short?.501:bear?(anchors.restHip??.581):bandit?(key==='raccoon'?.599:.582):key==='border-collie'?.38:canine?.363:persian?kitten?.565:.532:forest?kitten?.445:.413:kitten?.354:key==='wildcat'?.363:.33)-h
      if(anchors.haunchClearance)hip.y=max(hip.y,anchors.haunchClearance-h)
      hip.x-=H*.059
      rib.y+=H*(short?.028:bear?.019:bandit?.069:canine?.074:.137)
    }
    mid.copy(hip).lerp(rib,0.5)
    mid.y+=scale*(0.007*rest+0.013*(prep+brace)+0.011*run)+H*.557*fold
    const slope=Math.atan2(rib.y-hip.y,rib.x-hip.x)-Math.atan2(chest.y-hips.y,chest.x-hips.x)
    delta(0,hips,hip,pelvicRoll,pelvicYaw,slope*.77+.977*fold)
    delta(1,half,mid,0,-twist,slope,size.set(1-fold*.816,1+0.012*breath,1+0.01*breath))
    delta(2,chest,rib,stepping?-.414*pelvicRoll:-twist,twist,slope*.7-.677*fold)
    // In a face wash the elbow stays down and the nose comes to the
    // paw. Solving backwards from the head puts the carpus on top of
    // the shoulder and makes the elbow swing across the ribcage.
    const washing=feline&&groom
    const licks=washing?mod(time*(kitten?2.151:1.923)+phase/TAU,4):0
    const stroke=licks%1
    const pause=washing?bell(2.89,4,licks):0
    const wash=washing?(licks<3?bell(.024,.892,stroke):0):groom*(.5+.5*sin(7.14*time+phase))
    const pull=washing?sin(licks*TAU*.5):0
    if(washing) {
      const [a,b,c,d]=legs[1]
      const swing=.143+.049*pull-.091*pause
      const raise=.605+.051*pull+.026*wash-.122*pause
      armA.copy(a).applyMatrix4(skin[2])
      armA.x+=.048*H
      armA.y+=.057*H
      armA.z+=.038*H
      armB.set(sin(swing),-cos(swing),.154).setLength(a.distanceTo(b)).add(armA)
      armC.set(cos(raise),sin(raise),-.025).setLength(b.distanceTo(c)).add(armB)
      // Share the curl between the wrist and the toes so the heel
      // clears the forearm even on a broad, long-haired paw.
      armD.set(.581+.042*wash,-.761,-.247).setLength(c.distanceTo(d)).add(armC)
    }
    const search=sin(1.37*time+phase)*0.43+0.57*sin(0.82*time-0.24)
    const interest=jumping?1-airborne:1-weight
    const look=washing?-.31+.038*pull:(frame.lookYaw??((.07+.38*interest)*search))*(1-nap)-nap*.82-groom*.32
    if(washing){
      // Three strokes on the back of the paw, then a short pause. The
      // muzzle follows the wrist, independent of the breed's nose length.
      const sweep=licks<3?smooth(.09,.64,stroke)*(1-smooth(.64,1,stroke)):0
      target.copy(armC).lerp(armD,.439+.261*sweep)
      target.x+=.069*H
      target.y+=H*(.082+.094*(1-wash)+.154*pause)
      target.z-=.043*H
      const gaze=-.639-.127*wash+.096*pause+.024*cos(TAU*licks*.5)
      delta(4,nose,target,-.129+.046*pull,look,gaze)
      skull.copy(head).applyMatrix4(skin[4])
    } else {
      const reach=airborne*(.015+.022*smooth(0,.5,f))
      skull.copy(rib)
      skull.x+=head.x-chest.x+poseScale*(-.051*sit+.015*stalk+reach-.018*nap-.016*wash-.012*dip-.052*rear)
      skull.y+=head.y-chest.y+poseScale*(.041*sit-.064*nap-.047*stalk-.066*airborne-.092*dip+.063*rear
        -.045*groom-.018*wash-.004*sin(beat*2)*weight+.006*interest*sin(1.92*time))
      skull.y+=H*(pollShift-withersShift)-.62*counter*(1-run)
      skull.x+=H*.12*power
      if(nap)skull.y=-h+H*(short?.568:bear?(anchors.restHead??.487):bandit?.406:canine?.331:persian?.532:kitten?.431:forest?.391:.335)
      if(nap&&anchors.chinDepth)skull.y=max(skull.y,anchors.chinDepth-h)
      skull.z-=scale*(.039*sin(look)+.026*nap-.022*groom)
      const gaze=-.031-.094*power+.042*(withersShift-rumpShift)+.207*rear+.08*pant-.079*stalk-(short?.072:.124)*nap
        -.35*groom-.29*wash-.57*dip-.109*airborne+.04*sin(time*2.7+phase)*interest+.02*weight*cos(beat*2)
      delta(4,head,skull,.068*search*interest*(1-nap)+.064*nap,look,gaze)
    }
    const neckYaw=look*0.48
    const neckAngle=Math.atan2(skull.y-rib.y,skull.x-rib.x)-Math.atan2(head.y-chest.y,head.x-chest.x)
    scruff.copy(rib).lerp(skull,0.428)
    scruff.y-=0.003*scale
    delta(3,neck,scruff,0,neckYaw,neckAngle*0.68)
    const blink=nap?1:max((washing?.851:.54)*wash,bell(0.1,0.267,mod(time+phase+1.54,4.173)),bell(2.1,2.27,mod(time+phase,7.621)))
    for(let i=0;i<2;i++) {
      const side=i*2-1
      const twitch=bell(0,0.263,mod(time+1.37*i+phase,3.892))
      const pull=stalk*0.25+airborne*0.34+nap*0.24
      delta(5+i,ears[i],ears[i],-side*(.041+.23*twitch+pull-(short?.907*nap:0)),-0.41*look+side*0.13*twitch,0.092*sin(1.4*time+i)+pull).premultiply(skin[4])
      delta(7+i,eyes[i],eyes[i],0,0,0,size.set(1,1-0.943*blink,1)).premultiply(skin[4])
    }
    delta(9,jaw,jaw,0,0,-.16*wash-(feline?.07:.147)*run-.106*(frame.bite??0)-.268*pant).premultiply(skin[4])
    // The tail is an eight-link chain. Each tangent is evaluated at a
    // delayed phase. Maintain length and lift the tip clear of the ground.
    hinge.copy(tail)
    tip.copy(hinge).applyMatrix4(skin[0])
    for(let i=0;i<8;i++) {
      const u=(i+0.5)/8
      const quiet=canine||bandit||bear?
        (short?-.04:fox?-.54:key==='shepherd-dog'?-.518:dog?-.633:bear?-.742:-.872)
          +(key==='shepherd-dog'?.241*u+.864*u*u:.346*u)+.076*cos(time*2.761-u*2.87):
        key==='lynx'?-.64+.157*sin(time*1.72):
        persian?-.631+.153*u+.118*sin(1.186*time-u*2.091+phase):
        forest?-.534+.334*u+.217*sin(1.123*time-2.821*u+phase):
        (siam?.336:kitten?.289:-.17)+1.12*u+.57*sin(1.13*time-u*3.04+phase)
      const carry=feline&&trotting?interpolate(quiet,-.76+.199*u+.057*sin(beat-2.27*u),weight*.81):quiet
      const trail=interpolate(carry,-.16-.18*cos(Math.PI*u)+run*(.214*sin(beat-2.1*u)+.133*u),max(stalk,run,.877*crouch))
      // The traced tail base overtakes the pelvis during the descent.
      // Its tip follows with a lag instead of rotating as a single rod.
      const lag=smooth(-.21,1,f-.37*u)
      const spring=!feline?.31+.37*sin(f*Math.PI-u*2.26):
        .821+1.244*lag-.618*u+.281*sin(f*3.56-3.49*u)
      const follow=smooth(-.147+.045*u,.048+.064*u,jumpTime)*
        (1-smooth(travel-.053+.062*u,travel+.172+.072*u,jumpTime))
      let pitch=interpolate(trail,spring,follow*(feline?1:.76))
      pitch=interpolate(pitch,-.657+.713*u,rest)
      const wave=(persian?.117:feline?.239:.157)*sin(2.62*time-3.8*u+phase)+.12*weight*sin(beat-3.5*u)+
        (dog?(.141+.513*pant)*sin(10.47*time-u*1.93+phase):0)
      const yaw=wave*(1-.871*rest)+rest*(.069+3.047*smooth(-.051,.789,u))
        +(persian?.119:forest?.259:feline?.47:.193)*u*u*sin(time*4.43-u*2.75)*(1-rest*.854)
      const clearance=anchors.brush?anchors.brush*(short?1.12:persian||forest?1.537:feline?1.158:1.284):scale*(fox?.049:.018)
      pitch=max(pitch,Math.asin(clamp((clearance-h-tip.y)/link,-1,1)))
      target.set(-cos(yaw)*cos(pitch),sin(pitch),sin(yaw)*cos(pitch)).multiplyScalar(link).add(tip)
      temp.copy(hinge)
      temp.x-=link
      segment(10+i,hinge,temp,tip,target)
      tip.copy(target)
      hinge.copy(temp)
    }

    for(let i=0;i<4;i++) {
      const [a,b,c0,d]=legs[i],fore=i<2,side=i%2?1:-1,id=18+i*4
      A.copy(a).applyMatrix4(skin[fore?2:0])
      const pad=paws[i],sole=d.y-model.foot
      pad.up.copy(pose.up)
      toeHeading.copy(pose.forward)
      let roll=0,flex=0,planted=true,carpus=0,arc=0,limbPhase=0
      const strideX=d.x+(fore?(feline?.017:.002):(key==='shepherd-dog'?-.064:canine?-.026:stepping?0:.012))*H*weight
      const strideZ=d.z*(1-(fore?(fox?.343:canine?.241:kitten?.207:.179):fox?.052:canine?.061:kitten?-.073:.082)*weight)
      if(gait&&weight>0) {
        const duty=(stepping?fore?.526:.541:gait[fore?2:3])+(running?(feline?0:bear?.061:.025):trotting&&bear?.052:
          persian?.027:kitten?.016:siam?-.011:0)
        // A kitten starts with the hind paws further out and a more
        // lateral sequence. Adult cats track closer to the front prints.
        const lead=running?-track.land[i]:(i%2?.5:0)+(fore?0:hindLead)
        const u=limbPhase=mod(cycleAt+lead,1)
        const t=time+(duty*.5-u)*period
        support(t,strideX,strideZ,world,pad.up,toeHeading,path?.stance?.(i,u,duty,t))
        planted=u<=duty
        let lift=0
        if(!planted) {
          const s=(u-duty)/(1-duty),swingTrack=fore?track.front:stepping?catHindStep:track.hind
          const swing=readTrack(swingTrack,s,0)+(running?
            (fore?.045*bell(.38,1,s):-.146*bell(-.021,.597,s)*smooth(0,.113,s))*trackPower:0)
          support(t+period,strideX,strideZ,target,contactNormal,nextHeading)
          pad.up.lerp(contactNormal,swing).normalize()
          toeHeading.lerp(nextHeading,swing)
          world.lerp(target,swing)
          const wave=sin(s*Math.PI)
          const amount=weight*(stalk?.618:1)
          flex=wave*wave*weight
          arc=smooth(0,.224,s)*(1-smooth(.763,1,s))*weight
          // The roll raises the ankle above the toe. Keep the remaining
          // measured clearance independent of pad length on a wide paw.
          roll=readTrack(swingTrack,s,2)*rollScale*amount*(running?(fore?.754:.704):trotting?.663:.609)
          if(!fore&&running)roll*=.461+.539*smooth(.116,.431,s)
          if(stepping&&!fore)roll=readTrack(swingTrack,s,2)*amount*rollScale
          carpus=stepping&&!fore?0:readTrack(swingTrack,s,3)
          if(!fore&&running){
            // A low hock trails the stifle, then folds towards the pad
            // under the abdomen. Keep the ankle behind the knee.
            carpus+=(feline?.368:.484)*bell(-.041,.416,s)
              -(feline?.284:.723)*bell(.315,.948,s)
          }
          if(stepping&&!fore){
            // The reconstructed curve measures total ankle elevation.
            const rollHeight=max(0,sole*(cos(roll)-1)-toeLength[i]*sin(roll))
            lift=max(0,readTrack(swingTrack,s,1)*H*amount-rollHeight)
          }else lift=max(0,readTrack(swingTrack,s,1))*H*amount*(running?(fore?persian?.561:.732:.523):trotting?(fore?.814:.584):fore?.805:.516)
        }
        local(D,world)
        D.y+=sole+lift+max(0,sole*(cos(roll)-1)-toeLength[i]*sin(roll))
        if(!planted)D.z=interpolate(D.z,d.z+side*flex*H*(fore?.039:.078),arc)
      } else if(jumping) {
        const leave=fore?-0.159-0.015*side:0
        const touch=travel+(fore?0.009*side:0.105+0.012*side)
        const base=time-jumpTime-takeoff
        const before=smooth(leave,leave+0.14,jumpTime)
        const after=smooth(touch-0.134,touch,jumpTime)
        const extend=smooth(-0.025,travel*0.78,jumpTime)
        const heel=d.x
        planted=jumpTime<=leave||jumpTime>=touch
        if(planted) {
          if(jumpTime<=leave) support(base+0.45,heel,d.z,world)
          else {
            // Turn in a sequence of planted diagonal pairs with distinct
            // heel lifts. The last station is also the next jump's first.
            const turn=clamp((time-base-2.07)/(cycle-2.15),0,1)*3
            const step=min(2,Math.floor(turn))
            const lag=i===1||i===2?0.44:0.018
            const u=clamp((turn-step-lag)/0.532)
            const a=base+2.07+step*(cycle-2.15)/3
            support(a,heel,d.z,world)
            support(a+(cycle-2.15)/3,heel,d.z,target)
            world.lerp(target,smooth(0,1,u))
            world.addScaledVector(pose.up,0.023*scale*bell(0,1,u))
            roll=-0.26*bell(0,0.7,u)
            planted=u===0||u===1
          }
          local(D,world)
          D.y+=sole
        } else {
          support(base+0.45,heel,d.z,world)
          local(D,world)
          D.y+=sole
          const launchFloor=D.y
          const tuck=bell(0.59,1.34,f)
          target.set((fore?0.051+0.096*extend:-0.163+0.132*tuck)*scale,
            (fore?-0.076-0.064*extend:-0.139+0.082*extend-0.041*tuck)*scale,0).add(A)
          D.lerp(target,before)
          support(base+2.07,heel,d.z,world)
          local(temp2,world)
          temp2.y+=sole
          D.lerp(temp2,after)
          D.y+=0.019*scale*(bell(0,1,before)+bell(0,1,after))
          D.y=max(D.y,interpolate(launchFloor,temp2.y,smooth(0,1,f)))
          flex=before*(1-after)
          roll=flex*(fore?-0.7+0.43*extend:-1.84+0.86*tuck)
        }
      } else {
        const px=sit?(fore?rib.x+.164*H:hip.x+(short?.455:bear?.446:.469)*H):
          fore?d.x+(bear?.091:.049)*nap*scale:d.x+(bear?.084:.043)*nap*scale
        const pz=d.z*(1+.481*nap+(fore?.027:.115)*sit)
        support(time,px,pz,world,pad.up,toeHeading)
        local(D,world)
        D.y+=sole
        if(rear>0&&fore){
          target.set(.044,-.138,.014*side).multiplyScalar(scale).add(A)
          D.lerp(target,rear)
          roll=-.624*rear
          flex=.329*rear
          planted=false
        }else if(washing&&i===1) {
          D.copy(armD)
          roll=-.462-.063*wash
          toeHeading.copy(pose.forward).addScaledVector(pose.across,-.369).normalize()
          planted=false
        }else if(groom&&i===1) {
          D.copy(nose)
          D.x-=.012*scale;D.y-=.013*scale;D.z=.014*scale
          D.applyMatrix4(skin[4])
          D.y-=scale*(0.012+0.014*(1-wash))
          roll=0.42+0.21*wash
          planted=false
        }
      }
      if(!planted&&jumping){
        const y=ground.point(here.x,here.y,time,temp).sub(pose.position).dot(pose.up)
        D.y=max(D.y,y+sole+max(0,sole*(cos(roll)-1)-toeLength[i]*sin(roll)))
      }
      // Keep the whole paw facing its planted heading, even when the spine
      // is travelling round a bend. Rotate around the ankle on release.
      offset(pad.position,pose,D.x,D.y-sole,D.z)
      contactNormal.set(pad.up.dot(pose.forward),pad.up.dot(pose.up),pad.up.dot(pose.across))
      if(toeHeading.lengthSq()<1e-8)toeHeading.copy(pose.forward)
      foreAxis.set(toeHeading.dot(pose.forward),toeHeading.dot(pose.up),toeHeading.dot(pose.across))
        .projectOnPlane(contactNormal).normalize()
      sideAxis.crossVectors(foreAxis,contactNormal)
      D.y-=sole
      D.addScaledVector(contactNormal,sole)
      target.copy(foreAxis).multiplyScalar(cos(roll)).addScaledVector(contactNormal,sin(roll))
      heel.copy(contactNormal).multiplyScalar(cos(roll)).addScaledVector(foreAxis,-sin(roll))
      const transform=skin[id+3].makeBasis(target,heel,sideAxis)
      axis.copy(d).applyMatrix4(transform)
      transform.setPosition(axis.subVectors(D,axis))
      // The scapula slides on the rib cage while the pad travels. The
      // socket and the elbow do not rotate around the same point.
      const excursion=D.x-A.x
      A.x+=clamp(excursion,-.158*scale,.158*scale)*(fore?.337:.137)*(1-.913*rest)
      A.y+=H*(fore?.052:.018)*flex*trackPower
      if(nap&&fore)A.y+=H*(short?.041:bear?(anchors.restElbow??.009):bandit?.048:canine?.018:.074)
      if(sit&&fore)A.y+=H*(short?.042:bear?.019:bandit?.065:canine?.077:.111)
      const shin=c0.distanceTo(d)
      let tilt=fore&&sit&&!groom?-.131:!fore&&rest?(sit?-1.49:-1.271):
        (fore?-.283:-.449)-flex*(fore?.348:.267)+
        clamp(-excursion/scale*(fore?4.6:3.37),-.64,1.02)-nap*.861
      // The centre of a folded hock still needs room for skin and fur.
      // Keep that clearance without raising a planted paw off the floor.
      if(rest&&!fore&&anchors.hockRadius){
        const lift=clamp((anchors.hockRadius-sole)/shin,0,.92)
        tilt=max(tilt,-Math.acos(lift))
      }
      if(arc)tilt=interpolate(tilt,carpus,arc*(fore?.851:.891)*trackPower)
      if(stepping&&!fore&&weight) {
        const axisBeat=TAU*limbPhase
        const reach=readTrack(catAngles,limbPhase,0,true)*angleUnit
        const ab=readTrack(catAngles,limbPhase,3,true)*angleUnit
        // The socket advances together with its own side of the pelvis.
        // Fine adjustment follows the measured hip rather than the pad.
        const thigh=a.distanceTo(b),axis=2.031+.052*cos(2*axisBeat+.393)-reach
        const slide=H*.06*cos(axisBeat+.333)
        const x=hip.x+a.x-hips.x+slide
        const y=hip.y+a.y-hips.y+.0156*H*cos(axisBeat+.126)
        A.x=interpolate(A.x,x,weight)
        A.y=interpolate(A.y,y,weight)
        A.z+=side*H*weight*(.032*sin(axisBeat+1.079)+.114*(ab-.081))
        const preferred=hindTilt(A,D,thigh,b.distanceTo(c0),shin,limbPhase)
        // Retarget a smaller portion of the hip arc after the effective
        // reach has been set by the ground. Do not prescribe a root path.
        const kneeX=A.x+thigh*sin(axis)
        const kneeY=A.y-thigh*cos(axis)
        target.set(kneeX,kneeY,A.z+side*thigh*sin(ab))
        elbow(b,c0,d,target,D,temp2,true,side,0,false,true)
        const follow=Math.atan2(temp2.x-D.x,temp2.y-D.y)
        tilt=interpolate(tilt,preferred+.191*clamp(follow-preferred,-.26,.26),weight)
      }
      C.set(shin*sin(tilt),shin*cos(tilt),c0.z-d.z).add(D)
      const reach=a.distanceTo(b)+b.distanceTo(c0)
      if(fore&&running){
        // When the carpus comes back under a compact rib cage, allow
        // upward scapular glide before the elbow can fold through itself.
        const pinch=.219*H-A.y+C.y
        A.y+=.5*(pinch+sqrt(pinch*pinch+H*H*.0031))*weight
      }
      if(washing&&i===1) {
        A.copy(armA)
        B.copy(armB)
        C.copy(armC)
      } else {
        extend(A,C,D,reach,shin)
        elbow(a,b,c0,A,C,B,fore,side,.51*rest,groom&&i===1,!!gait||!fore&&!!rest)
      }
      // In projection the near and far paws can merge. Guard against the
      // resulting high-knee solution with a second two-link solve from the
      // thigh to the fixed pad. Preserve the three segment lengths.
      if(gait&&!fore&&B.y>A.y-.317*H){
        const dz=B.z-A.z
        const reach=a.distanceTo(b)
        const drop=min(.59*reach,H*(feline?.181:.216))
        const strength=smooth(.317*H,drop-.074*H,A.y-B.y)
        target.set(sqrt(max(0,reach*reach-dz*dz-drop*drop)),-drop,dz).add(A)
        elbow(b,c0,d,target,D,temp2,true,side,0,false,true)
        if(temp2.y>D.y){
          C.lerp(temp2,strength*smooth(0,.098*H,temp2.y-D.y))
          C.sub(D).setLength(shin).add(D)
          elbow(a,b,c0,A,C,B,false,side,0,false,true)
        }
      }
      if(skin.length>=38) {
        const top=fore?chest:hips
        const root=fore?rib:hip
        const shoulder=axis.subVectors(A,fore?rib:hip).sub(temp.subVectors(a,top))
        shoulder.multiplyScalar(.419).add(root)
        const swing=Math.atan2(B.x-A.x,A.y-B.y)-Math.atan2(b.x-a.x,a.y-b.y)
        delta(34+i,top,shoulder,stepping&&!fore?.684*pelvicRoll:0,fore?-twist:pelvicYaw,.741*slope+.36*swing)
      }
      segment(id,a,b,A,B)
      segment(id+1,b,c0,B,C)
      segment(id+2,c0,d,C,D)
      target.copy(pad.bindToe).applyMatrix4(skin[id+3])
      offset(pad.toe,pose,target.x,target.y,target.z)
      pad.planted=planted
    }
    return pose
  }
}
