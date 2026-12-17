import { Matrix4, Vector2, Vector3 } from 'three'
import { clamp, makeFrame, makeSurface, mod, offset, orient, smooth, TAU } from './frame.js'
import { solver, greater } from './joints.js'
import {boundMeasures as gaits} from './wildlife-gaits.js'

const hoppers = Object.freeze([
  'brown-hare', 'wild-rabbit', 'red-squirrel', 'leveret', 'rabbit-kit',
  'mountain-hare', 'domestic-rabbit', 'lop-rabbit',
])
const hopperActions = Object.freeze(['bound', 'forage', 'alert', 'run', 'idle'])
const hedgehogActions = Object.freeze(['walk', 'forage', 'idle', 'curl'])
const {sin,cos,min,max,PI,atan2,round,floor}=Math
const v=p=>new Vector3().fromArray(p)
const bell=(a,b,t)=>sin(PI*clamp((t-a)/(b-a)))**2
const mix=(a,b,t)=>a+(b-a)*t
const absCycle=q=>Math.abs(q-round(q))
// Repeatable draw in [0,1) for the side and strength of each alert cue.
const grain=(n,s)=>{const x=sin(n*127.1+s*311.7)*43758.5453;return x-floor(x)}

// Cubic fit of the metatarsal angle during stance. Hall et al. (2022),
// six animals weighted equally after resampling 49 contact intervals.
// The fitted end slopes also drive the recovery on either side of stance.
const metatarsus=u=>.368+u*(-1.165+u*(5.608-2.658*u))
const rollOff=u=>-1.128*smooth(.278,1.099,u)

export function woodlandGaits(key) {
  if (key === 'hedgehog') return hedgehogActions
  if (hoppers.includes(key)) return hopperActions
  throw new RangeError('Unknown woodland mammal ' + String(key))
}

export function makeWoodland({ model, ground = makeSurface(), phase = 0, path, activity } = {}) {
  const key = model?.key
  if (!Object.hasOwn(gaits, key) || model?.anchors?.legs?.length !== 4 || !Number.isFinite(phase))
    throw new TypeError('Expected a woodland mammal and a finite phase')
  const actions = woodlandGaits(key), hog = key === 'hedgehog', squirrel = key === 'red-squirrel'
  const hare = ['brown-hare', 'leveret', 'mountain-hare'].includes(key)
  const rabbit=!squirrel&&!hog
  const H=-model.foot,nose=v(model.anchors.nose)
  const [boundTime,step,dash]=gaits[key]
  const laps=hog?round(16/boundTime):0
  const hops=boundTime<.51?5:boundTime<.647?4:3
  const sprint=round(16/(.398*(H/.151)**.23))
  let mode,heading,period,angle,cycle,speed,spacing
  let moving,running,locked,time
  const hips = v(model.anchors.hips), chest = v(model.anchors.chest), neck = v(model.anchors.neck)
  const head = v(model.anchors.head), ears = model.anchors.ears.map(v)
  const eyes = model.anchors.eyes.map(v), tail = v(model.anchors.tail)
  const brush = (model.anchors.brush ?? []).map(v), legs = model.anchors.legs.map(row => row.map(v))
  const half = hips.clone().lerp(chest, 0.47)
  const skin = Array.from({ length: model.anchors.skin ?? 34 }, () => new Matrix4())
  const { delta, segment, elbow, extend, hock } = solver(skin)
  const paws=legs.map(()=>({position:new Vector3(),toe:new Vector3(),up:new Vector3(),planted:true}))
  const solePivot=legs.map(l=>l[3].clone().setY(model.foot))
  const toes=legs.map((l,i)=>l[4].clone().setY(model.foot).add(new Vector3((l[3].y+H)*(hog?.961:rabbit&&i>1?.976:1.274),0,0)))
  const footprint=makeFrame(),toeMatrix=new Matrix4()
  const foreAxis=new Vector3(),sideAxis=new Vector3(),roof=new Vector3(),toeWorld=new Vector3()
  const pose = Object.assign(makeFrame(), {
    phase, skin, transforms: { body: new Matrix4() }, paws, rise: 0, flight: 0,
  })

  const here = new Vector2(), then = new Vector2(), before = new Vector2(), after = new Vector2()
  const front = new Vector3(), across = new Vector3(), normal = new Vector3(), temp = new Vector3()
  const hip = new Vector3(), rib = new Vector3(), mid = new Vector3(), skull = new Vector3(), scruff = new Vector3()
  const size = new Vector3(), A = new Vector3(), B = new Vector3(), C = new Vector3(), D = new Vector3()
  const world = new Vector3(), target = new Vector3(), desired = new Vector3(), P = new Vector3(), Q = new Vector3()

  const noseOffset=nose.clone().sub(head)
  pose.uv=new Vector2()

  // In the study, three to five bounds alternate with a listening pause.
  // Stop during double support. Distance, pitch, flight and foot contacts
  // all use this same clock, including across the loop boundary.
  function clock(t) {
    if(running||hog||path)return t/period+phase/TAU
    const u=t+.13*phase,f=(mod(u,4)-.411)/period
    const ramp=.173
    const q=f<ramp?max(0,f)**2/(2*ramp):f<hops?f-.5*ramp:
      hops-max(0,hops+ramp-f)**2/(2*ramp)
    return floor(u/4)*hops+q-(rabbit?.217:.126)
  }
  function route(t,q,out) {
    if(path) {
      const result=path(t,out)
      if(result&&result!==out)out.copy(result)
      return
    }
    if(!moving)return out.set(0,0)
    const actual=hog?q:q+(rabbit?(running?.069:.279)*sin(TAU*(q-.084)):(running?.131:.538)*sin(TAU*(q-.326)))/TAU
    const a=phase+actual*angle,r=spacing/angle
    return out.set(sin(a)*r,-cos(a)*r)
  }
  function direction(t,q) {
    if(locked)return heading
    if(!path) {
      if(!moving)return phase
      return phase+angle*(hog?q:q+(rabbit?(running?.069:.279)*sin(TAU*(q-.084)):(running?.131:.538)*sin(TAU*(q-.326)))/TAU)
    }
    route(t-.005,q,before)
    route(t+.005,q,after)
    return after.distanceToSquared(before)>1e-14?
      atan2(after.y-before.y,after.x-before.x):heading
  }
  function support(q,x,z,out,pin) {
    const t=time+(q-cycle)*period
    const a=pin?.heading??direction(t,q),c=cos(a),s=sin(a)
    if(pin)then.set(pin.x,pin.z)
    else route(t,q,then)
    ground.sample(then.x+c*x-s*z,then.y+s*x+c*z,time,footprint)
    footprint.forward.multiplyScalar(c).addScaledVector(footprint.across,s).normalize()
    return out.copy(footprint.position)
  }
  function local(out,point) {
    temp.subVectors(point,pose.position)
    return out.set(temp.dot(pose.forward),temp.dot(pose.up),temp.dot(pose.across))
  }

  return function sample(frame={}) {
    time=frame.seconds
    if(!Number.isFinite(time))throw new RangeError('Expected a finite sample time')
    mode=frame.gait??activity??(hog?'walk':'bound')
    if(!actions.includes(mode))mode='idle'
    running=mode==='run'
    moving=running||mode==='walk'||mode==='bound'
    heading=frame.heading??phase
    locked=frame.heading!=null
    spacing=running?dash:step
    period=path&&frame.strideSeconds!=null?frame.strideSeconds:
      running?16/sprint:hog?16/laps:boundTime
    if(!(period>0&&Number.isFinite(period)))throw new RangeError('Expected a positive cycle duration')
    angle=TAU/(hog?laps:running?sprint/3:4*hops)
    cycle=frame.stridePhase??clock(time)
    if(!Number.isFinite(cycle))throw new RangeError('Expected a finite cycle count')
    route(time,cycle,here)
    heading=direction(time,cycle)
    const c=cos(heading),s=sin(heading)
    const dx=.618*H,dz=.517*H
    ground.point(here.x,here.y,time,pose.position)
    ground.point(here.x+dx*c,here.y+dx*s,time,front).sub(ground.point(here.x-dx*c,here.y-dx*s,time,temp))
    ground.point(here.x-dz*s,here.y+dz*c,time,across).sub(ground.point(here.x+dz*s,here.y-dz*c,time,temp))
    orient(pose,normal.crossVectors(across,front),front)
    pose.uv.copy(here)
    pose.heading=heading

    if(path&&moving){
      route(time-.005,cycle,before)
      route(time+.005,cycle,after)
      speed=before.distanceTo(after)*100
    }else speed=moving?spacing/period:0
    const strideWeight=clamp(frame.strideWeight??1)
    const gaitWeight=strideWeight*smooth(.001,.137*H,speed)
    const t=time+.19*phase
    const breathing=sin(t*(hog?4.7:3.72))
    const scan=sin(1.954*t+phase)*.178+cos(.928*t)*.166
    const forage=mode==='forage'?1:0,alert=mode==='alert'?1:0
    const resting=mode==='idle'?1:0
    // An alert hopper reacts to separate sounds instead of sweeping. Each
    // cue has a seeded side and strength. The near ear turns first and the
    // far ear follows. The head gathers, orients, holds still and then
    // settles partway back. A squirrel glances in two quick steps.
    let heed=0,aimNear=0,aimFar=0,prick=0,lift=0,freeze=0,gather=0,settle=0,beat=-1,cock=0,cueSide=0
    if(alert){
      const young=key==='leveret'||key==='rabbit-kit',lop=key==='lop-rabbit'
      const pace=squirrel?.62:(hare?1:.86)*(young?1.15:1)
      const span=(squirrel?4.3:hare?6.4:5.6)+(young?.7:0)
      const u=time/span+phase/TAU+.31,k=floor(u),w=(u-k)*span
      const r1=grain(k,phase),r2=grain(k+.5,phase),r3=grain(k+.25,phase)
      cueSide=r1<.5?-1:1
      const bearing=cueSide*(.3+.34*r2)*(squirrel?1.15:hare?1:.9)*(young?.58:1)*(r3<.28?.4:1)
      const lead=(squirrel?.1:hare?.3:.22)*(young?1.2:1),d=squirrel?.2:.42*pace
      const turn=squirrel?.62*smooth(lead,lead+d,w)+.38*smooth(lead+.38,lead+.38+d,w):
        smooth(lead,lead+d,w)+.08*bell(lead+.6*d,lead+1.9*d,w)
      const release=lead+d+(1.2+.9*r3)*pace+(young?.6:0)
      const back=smooth(release,release+1.3*pace,w),fade=1-smooth(span-1.2,span-.05,w)
      freeze=smooth(.5*lead,lead+d,w)*(1-smooth(release-.1,release+.7,w))
      const cue=bearing*turn*(1-.72*back)*fade,drift=.015*(1-freeze)*sin(.47*t+phase)
      heed=cue+drift
      const hear=smooth(.02,.2*pace,w)*fade,follow=smooth(.14*pace,.46*pace,w)*fade
      // Ear aims are relative to the head and cancel the usual ear lag. A
      // host-driven lookYaw keeps that lag and gets no extra swivel.
      const free=frame.lookYaw==null?1:0
      const swivel=(squirrel?.45:lop?.3:hare?1:.85)*(young?.7:1)
      // The neutral drift is side-independent, so both ears share it and a
      // near/far swap at a cue boundary cannot make the ears jump.
      const shared=(.489-.775*swivel)*drift
      aimNear=free*(swivel*(bearing*hear*(1-.6*back)-cue)+.489*cue+shared)
      aimFar=free*(.55*swivel*(bearing*follow*(1-.6*back)-cue)+.489*cue+shared)
      prick=hear*(1-.7*back)
      lift=(squirrel?.06:lop?.04:hare?.16:.13)*(young?.7:1)
      gather=bell(.03,lead+.5*d,w)*(young?.6:1)
      settle=bell(release,release+1.4*pace,w)
      cock=squirrel?.12*cueSide*freeze:0
      beat=w
    }
    const hush=1-alert*(.55+.4*freeze)
    const curling=hog&&mode==='curl'?(path?1:
      smooth(.163,1.064,mod(time,6))*(1-smooth(4.275,5.619,mod(time,6)))):0
    const probe=.5-.5*cos(3.127*t+phase+.019*breathing)
    const lookDown=clamp(frame.lookDown??(forage?.803+.174*probe:resting?.17:.018))
    const lookYaw=(frame.lookYaw??(alert?heed:scan))*(1-.791*gaitWeight)*(1-curling)
    const hop=!hog&&moving,q=mod(cycle,1)
    const takeoff=running?.086:rabbit?.177:.123,touch=running?.56:rabbit?.529:.588
    const flying=hop&&q>=takeoff&&q<touch
    const f=clamp(((q>.846?q-1:q)-takeoff)/(touch-takeoff))
    const launchPhase=q>.846?q-1:q
    const arc=hop?smooth(takeoff-.112,takeoff+.083,launchPhase)*
      (1-smooth(touch-.083,touch+.183,launchPhase)):0
    const airborne=arc*gaitWeight
    const flightTime=min(boundTime,period)*(touch-takeoff)
    const leap=flying?4.905*flightTime*flightTime*f*(1-f)*gaitWeight:0
    // Continue the ballistic velocity into stance before and after the
    // flight. At both ends a cubic compression tapers to zero velocity.
    const impact=hop&&!flying?min(absCycle(q-takeoff),absCycle(q-touch)):1
    const width=min(.118,.157*H/(max(.00001,flightTime)*period))
    const cushion=impact<width?
      4.905*flightTime*period*impact*(1-impact/width)**2*gaitWeight:0
    const coil=hop?bell(-.196,.139,mod(q+.246,1)-.246)*gaitWeight:0
    const landing=hop?bell(touch-.024,touch+.261,q)*gaitWeight:0
    const quiet=squirrel&&resting?.5+.5*sin(time*1.6+phase+.48):0
    const upright=(alert*(squirrel?1.012:hare?.76:.881)+.685*quiet)*(1-gaitWeight)
    const bob=hog?.041*sin(2*TAU*cycle)*gaitWeight:0
    // Keep the lowest pad under the knee. The hedgehog transfers its
    // weight to the rounded back before its front feet disappear.
    const tuck=min(.62*curling,.187-.097*curling)
    const loadRear=rabbit&&hop?bell(running?.709:.647,1.139,q<.25?q+1:q)*gaitWeight:0
    const setOff=rabbit&&hop?smooth(takeoff-.238,takeoff+.051,launchPhase)*
      (1-smooth(takeoff+.062,touch+.093,launchPhase))*gaitWeight:0
    const h=H+leap-cushion+H*(.011*breathing+.476*setOff-(squirrel?.044:.076)*coil-(squirrel?.047:.079)*landing-
      (hog?.064:squirrel?.094:.137)*forage-.081*resting-.114*curling-tuck+bob)
    pose.position.addScaledVector(pose.up,h)
    pose.seconds=time
    pose.rise=leap
    pose.flight=Number(flying)*gaitWeight
    pose.gait=mode
    pose.curl=curling

    if(hog)pose.state=mode==='curl'?curling>.75?'curled':'uncurling':
      mode==='walk'&&gaitWeight>.08?'ambling':mode==='forage'?'sniffing':'listening'
    else pose.state=mode==='forage'?'sniffing':mode==='alert'?'watching':
      resting||gaitWeight<.08?quiet>.35?'watching':'listening':
      leap>.0006?'bounding':coil>.12?'crouching':landing>.08?'landing':
        running?'running':'listening'
    pose.action=({ambling:'Walking',sniffing:'Sniffing',listening:'Listening',watching:'Alert',
      bounding:'Bounding',running:'Running',crouching:'Crouching',landing:'Landing',
      curled:'Curled up',uncurling:'Uncurling'})[pose.state]??'Idle'

    const pitch=upright+airborne*(.219-.492*smooth(.081,.931,f))+
      .086*coil-.167*landing-(hog?.046:.241)*forage+.031*curling
    const wave=hog?.058*gaitWeight*sin(TAU*cycle):(.041*alert*hush+.011)*sin(t*1.21)
    const length=chest.x-hips.x
    const reach=H*(.153*airborne-.082*coil-.059*landing)
    const axisLength=length+reach*2
    const anchor=(1-cos(pitch))*length
    hip.copy(hips)
    hip.x+=.417*anchor*(1-upright)-reach+.741*H*curling
    hip.y-=length*.437*sin(pitch)*(1-upright)-.023*H*resting
    if(squirrel&&hop)hip.y+=H*(.094*coil+.04*landing)
    if(rabbit&&hop){
      hip.y+=H*(.15*gaitWeight+.157*setOff+.139*loadRear)
      hip.x+=H*(.29*setOff-.054*loadRear)
    }
    hip.z-=wave*length*.5
    rib.copy(chest)
    rib.x=hip.x+cos(pitch)*axisLength-.963*H*curling
    rib.y=hip.y+chest.y-hips.y+sin(pitch)*axisLength+(squirrel?.095*H*landing:0)-H*(.162*loadRear+.129*setOff)-(hog?.043:squirrel?.031:.099)*H*forage-.214*H*curling
    rib.z+=wave*length*.5
    mid.copy(hip).lerp(rib,.47)
    mid.y+=H*(.081*coil+.048*landing+.009*breathing+.172*curling)
    const squash=1-.312*curling
    delta(0,hips,hip,wave,-wave,pitch*.61+.191*airborne+.891*curling,
      size.set(squash,1,.999+.093*curling))
    delta(1,half,mid,0,-wave,pitch,
      size.set((axisLength/length)*squash,1+.013*breathing+.094*curling,1+.012*breathing+.091*curling))
    delta(2,chest,rib,-wave,-wave,pitch*.771-.909*curling,size.set(squash,1,1+.056*curling))

    const nod=.043*hush*cos(time*6.54)-.132*airborne+.078*alert-
      (hog?.234:.791)*lookDown-.53*curling+.06*gather-.05*settle
    skull.subVectors(head,chest).add(rib)
    skull.x+=H*(.177*airborne-.431*upright+.111*forage-.802*curling-.03*gather)
    skull.y+=H*(.188*upright-.27*airborne-.217*lookDown-.507*curling+.021*hush*sin((hog?11.2:6.23)*time)+
      .03*gather-.015*settle)
    skull.z-=H*.324*sin(lookYaw)
    if(forage) {
      const gap=H*((hog?.139:squirrel?.162:key==='leveret'?.161:hare?.124:.158)+.109*(1-probe)+.014*sin(11*t))
      skull.y=mix(skull.y,gap-h-noseOffset.y*cos(nod)-noseOffset.x*sin(nod),.958)
    }
    if(curling){
      skull.x=mix(skull.x,.254*H,curling)
      skull.y=mix(skull.y,-.239*H,curling)
    }
    scruff.copy(rib).lerp(skull,.47)
    scruff.y+=.078*H*(1-curling)
    const tilt=atan2(skull.y-rib.y,skull.x-rib.x)-atan2(head.y-chest.y,head.x-chest.x)
    delta(3,neck,scruff,0,lookYaw*.46,.793*tilt,size.set(squash,1,1))
    delta(4,head,skull,.138*lookYaw+cock,lookYaw,nod,size.set(1-.723*curling,1-.632*curling,1-.491*curling))

    const blink=max(bell(0,.168,mod(time+phase+.61,3.994)),
      bell(0,.18,mod(time+phase+.71,7.263)),curling*.94)
    for(let i=0;i<2;i++){
      const side=i*2-1
      const listen=alert?0:bell(.437,.757,mod(t+.34+2.42*i,4.916))
      // Positive yaw faces -z, so the ear on the far side of +z is nearer.
      const near=ears[i].z*cueSide<0
      const lay=moving&&!hog?max(.713*airborne,running?.635*gaitWeight:0):0
      const fold=hog?curling*.851:key==='lop-rabbit'?.03*alert:
        (hare?1.091:.846)*lay+.353*forage
      delta(5+i,ears[i],ears[i],side*(.064+.073*hush*sin(1.15*t+i)+.059*alert),
        .147*hush*sin(1.78*t+2*i)-lookYaw*.489+side*.37*listen+(near?aimNear:aimFar),
        fold+.264*listen+(i?.071:-.105)+.086*hush*cos(2.36*t)-lift*prick*(near?1:.6)+.4*lift*settle)
        .premultiply(skin[4])
      delta(7+i,eyes[i],eyes[i],0,0,0,size.set(1,1-.96*blink,1)).premultiply(skin[4])
    }
    delta(9,head,head,0,0,-.013-.041*(forage?.5+.5*sin(time*17.96):0)-.035*curling)
      .premultiply(skin[4])

    if (squirrel) {
      P.copy(tail).applyMatrix4(skin[0])
      for (let i = 0; i < 8; i++) {
        const u = (i + 1) / 8
        const lag = moving?gaitWeight*(.526-.303*cos(TAU*(q-.84-.088*u))+.071*sin(t*4.3-u*1.531)):0
        const flick = bell(1.67, 1.95, mod(time - 0.294 * u + phase, 2.77))
        const sweep = (0.106 + 0.224 * u) * sin(t * 3.48 - 2.27 * u) + 0.15 * sin(t * 1.49)
        // Alarm flicks run down the brush when a cue arrives.
        const burst = alert ? bell(.05, .3, beat - .07 * u) + .6 * bell(.42, .66, beat - .07 * u) : 0
        const drift = 0.093 * sin(1.74 * t - 1.6 * u) + 0.45 * flick +
          1.006 * lag * (0.714 + 0.344 * u) + 0.071 * quiet + 0.12 * alert + 0.38 * burst
        delta(10 + i, brush[i], P, sweep * 0.367 * hush, -sweep * hush, drift)
        Q.copy(brush[i + 1]).applyMatrix4(skin[10 + i])
        P.copy(Q)
      }
    } else {
      target.copy(tail).applyMatrix4(skin[0])
      delta(10, tail, target, 0, 0.07 * sin(5 * t + phase),
        0.38 * airborne + 0.14 * bell(.314,.554,mod(t,2.165)) + 0.15 * alert - 0.08 * curling)
    }

    for(let i=0;i<4;i++){
      const sign=i%2?1:-1,fore=i<2,id=18+i*4
      const [a,b,c0,d]=legs[i],sole=d.y-model.foot
      A.copy(a).applyMatrix4(skin[fore?2:0])
      // The short forearm needs the scapula to absorb the very first
      // part of contact before the torso has settled between the paws.
      if(squirrel&&hop&&fore)A.y+=H*.143*bell(touch-.091,touch+.127,q)*gaitWeight
      const pad=paws[i]
      let roll=0,flex=0,planted=true,ankle=0,rock=0,loaded=0
      const longFoot=rabbit&&!fore&&moving&&gaitWeight>.001
      if(moving&&gaitWeight>.001){
        // Hares and rabbits land forefeet first and bring both long
        // hind feet underneath them. The shank loads and then unrolls
        // through a paired toe-off. A hedgehog steps in diagonal pairs.
        const begin=hog?(fore?0:.216)+(i%2?.5:0):
          fore?touch+(i===1?.061:0):running?.828:rabbit?.716:.811
        const end=hog?begin+.663:fore?running?.788+.061*i:.893+.053*i:1+takeoff
        const duty=end-begin,u=mod(cycle-begin,1)
        const station=cycle-u+.5*duty
        const baseX=hog?d.x:fore?d.x+.104*H:squirrel?d.x+.161*H:a.x+.431*H-(toes[i].x-d.x)
        const baseZ=d.z*(hog?.973:fore?.948:1.101)
        support(station,baseX,baseZ,world,path?.stance?.(i,u,duty,time+(station-cycle)*period))
        pad.up.copy(footprint.up)
        toeWorld.copy(footprint.forward)
        planted=u<=duty
        if(planted){
          local(D,world)
          D.y+=sole
          if(longFoot) {
            ankle=metatarsus(u/duty)-PI*.5
            roll=rollOff(u/duty)*gaitWeight
            rock=loaded=1
          }else if(!fore&&!hog) {
            const w=u/duty
            ankle=.218-.134*bell(0,.671,w)+.684*smooth(.538,1,w)
          }
        }else{
          const sw=(u-duty)/(1-duty),arc=sin(PI*sw)**1.712
          support(station+1,baseX,baseZ,target)
          const gain=smooth(0,1,sw)
          world.lerp(target,gain)
          pad.up.lerp(footprint.up,gain).normalize()
          toeWorld.lerp(footprint.forward,gain).normalize()
          local(D,world)
          D.y+=sole
          if(hog) {
            D.y+=H*.186*arc*gaitWeight
            flex=arc*gaitWeight
            roll=-.316*flex
          }else{
            const load=smooth(0,.261,sw)*(1-smooth(.691,1,sw))
            const floorY=D.y
            let x,y
            if(fore) {
              x=-.279+.978*smooth(.154,.814,sw)
              y=-.552+.107*sin(TAU*sw)-.233*smooth(.371,.968,sw)
              roll=-.852*bell(0,.789,sw)+.131*bell(.66,1,sw)
            }else{
              x=-1.643+2.184*smooth(.183,.904,sw)
              y=-.886+.218*arc-.216*bell(.794,1.08,sw)
              if(longFoot){
                const release=(1-duty)/duty,follow=1-smooth(.16,.887,sw)
                const plant=metatarsus(1)+2.08*release*sw*(1-smooth(0,.208,sw))
                const recover=metatarsus(0)+1.165*release*(1-sw)*smooth(.714,1,sw)
                ankle=mix(recover,plant,follow)-PI*.5
                roll=(rollOff(1)*(1-smooth(.241,.767,sw))-.896*bell(0,.586,sw))*gaitWeight
                rock=1-smooth(0,.328,sw)
                loaded=1-smooth(.09,.374,sw)+smooth(.58,.954,sw)
              }else{
                ankle=.902+1.216*bell(0,.651,sw)-.684*smooth(.494,.861,sw)
                roll=-1.963*bell(0,.746,sw)+.063*bell(.809,1,sw)
              }
            }
            desired.set(A.x+x*H,A.y+y*H,d.z+sign*H*(fore?.041:.113))
            D.lerp(desired,load*gaitWeight)
            const tipFloor=floorY+(1-rock)*(max(0,-sin(roll))*(toes[i].x-d.x)+sole*(cos(roll)-1))
            D.y=greater(D.y,greater(floorY+H*arc*.249*gaitWeight,tipFloor,H*.08*arc),H*.15*load)
            flex=arc*gaitWeight
          }
        }
      }else{
        const x=d.x+(fore?-.079*H*forage:.104*H*upright)
        support(cycle,x,d.z,world)
        pad.up.copy(footprint.up)
        toeWorld.copy(footprint.forward)
        local(D,world)
        D.y+=sole
        if(fore&&upright>.05) {
          desired.set(.283*H,-.614*H,d.z*.831).add(A)
          desired.z=d.z*.819
          D.lerp(desired,smooth(.05,.695,upright))
          flex=.473*upright
          roll=-.649*upright
          planted=false
        }else if(curling) {
          D.lerp(desired.set(H*(fore?.21:-.31),-.183*H,.317*sign*H),smooth(.21,.932,curling))
          flex=curling*.454
          roll=-.63*curling
          planted=false
        }
      }

      // Keep the sole tangent to its station, including on an inverted
      // chart. A turning torso must not drag the long toes around the heel.
      foreAxis.set(toeWorld.dot(pose.forward),toeWorld.dot(pose.up),toeWorld.dot(pose.across))
      roof.set(pad.up.dot(pose.forward),pad.up.dot(pose.up),pad.up.dot(pose.across))
      sideAxis.crossVectors(foreAxis,roof).normalize()
      foreAxis.crossVectors(roof,sideAxis)
      const foot=skin[id+3].makeBasis(foreAxis,roof,sideAxis).multiply(toeMatrix.makeRotationZ(roll))
      // Roll about the same toe print. Blend back to a free heel once
      // the rear feet have left the ground and fold into the next stride.
      if(rock>0){
        temp.subVectors(toes[i],d).applyMatrix4(foot)
        temp.multiplyScalar(-1).addScaledVector(foreAxis,toes[i].x-d.x)
          .addScaledVector(sideAxis,toes[i].z-d.z)
        temp.y-=sole
        D.addScaledVector(temp,rock)
      }
      if(planted&&!longFoot){
        foot.setPosition(temp.copy(solePivot[i]).applyMatrix4(foot).negate().add(D).addScaledVector(normal.set(0,1,0),-sole))
        D.copy(d).applyMatrix4(foot)
      }else foot.setPosition(temp.copy(d).applyMatrix4(foot).negate().add(D))
      A.x+=H*.964*Math.tanh((D.x-A.x)/H)*(fore?.238:longFoot?.059:.133)
      const shin=d.distanceTo(c0)
      const restTilt=atan2(c0.x-d.x,c0.y-d.y)
      const tilt=longFoot?mix(restTilt,ankle,gaitWeight):restTilt+(fore?-.639*flex:hog?.182*flex:ankle)-
        clamp((D.x-d.x)/H*.431,-.533,.516)*(fore?1:hog?.637:.092)
      if(!fore&&!hog)hock(a,b,c0,d,A,C,D,tilt,loaded*gaitWeight)
      else{
        C.set(shin*sin(tilt),shin*cos(tilt),c0.z-d.z).add(D)
        extend(A,C,D,a.distanceTo(b)+b.distanceTo(c0),shin)
      }
      elbow(a,b,c0,A,C,B,fore,sign,.336*(1-airborne),false,!hog)
      segment(id,a,b,A,B)
      segment(id+1,b,c0,B,C)
      segment(id+2,c0,d,C,D)
      pad.toeDown=planted
      pad.planted=planted&&Math.abs(roll)<1e-8
      temp.copy(solePivot[i]).applyMatrix4(foot)
      offset(pad.position,pose,temp.x,temp.y,temp.z)
      temp.copy(toes[i]).applyMatrix4(foot)
      offset(pad.toe,pose,temp.x,temp.y,temp.z)
    }
    pose.transforms.body.copy(skin[1])
    return pose
  }
}
