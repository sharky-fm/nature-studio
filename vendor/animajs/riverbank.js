import { Matrix4, Vector3 } from 'three'
import { solver } from './joints.js'
import { clamp, makeFrame, makeSurface, mod, offset, smooth, TAU } from './frame.js'
import {footfall} from './footfall.js'
import {bankMeasures} from './wildlife-gaits.js'

const swimmers = Object.freeze(['eurasian-beaver', 'coypu', 'muskrat', 'water-vole'])
const burrowers = Object.freeze(['alpine-marmot', 'european-hamster', 'european-ground-squirrel'])
const actions = Object.freeze({
  swim: Object.freeze(['swim', 'walk', 'forage', 'idle', 'alert']),
  land: Object.freeze(['walk', 'forage', 'alert', 'run', 'idle']),
})
// Support fractions, swing lift, then limb phases. On the faster
// crossing the diagonal pair releases before the other touches down.
const walk=[.627,.659,.034,0,.5,.741,.241]
const run=[.382,.391,.036,0,.5,.538,.038]
const paddlePhase=[0,.5,.30,.80]
const { sin, cos, max, PI } = Math
const v = point => new Vector3().fromArray(point)
const bell = (a, b, t) => sin(Math.PI * clamp((t - a) / (b - a))) ** 2
const pulse = (period, start, duration, time) => bell(0, duration, mod(time - start, period))

export function bankGaits(key) {
  if (!swimmers.includes(key) && !burrowers.includes(key))
    throw new RangeError('Unknown riverbank mammal ' + String(key))
  return swimmers.includes(key) ? actions.swim : actions.land
}

export function makeBankMammal({
  model, ground = makeSurface(), water = ground, path,
  activity = swimmers.includes(model?.key) ? 'swim' : 'walk', phase = 0,
} = {}) {
  const key = model?.key
  if (!model?.anchors?.legs || model.anchors.legs.length !== 4 ||
    !bankKey(key) || !Number.isFinite(phase)) {
    throw new TypeError('Expected a riverbank mammal model and a finite phase')
  }
  const actionsForKey = bankGaits(key), aquatic = swimmers.includes(key)
  const { anchors } = model, span = anchors.scale
  const hips = v(anchors.hips), chest = v(anchors.chest), neck = v(anchors.neck)
  const head = v(anchors.head), ears = anchors.ears.map(v), eyes = anchors.eyes.map(v)
  const jaw = v(anchors.jaw), tail = v(anchors.tail), chin=v(anchors.chin??anchors.jaw), legs = anchors.legs.map(row => row.map(v))
  const tailPoints = (anchors.tailPoints?.length === 9 ? anchors.tailPoints.map(v) :
    Array.from({ length: 9 }, (_, i) => tail.clone().add(new Vector3(-anchors.tailLength * i / 8, 0, 0))))
  const half = hips.clone().lerp(chest, 0.48)
  const skin = Array.from({ length: 34 }, () => new Matrix4())
  const { delta, segment, elbow, extend, hock } = solver(skin)
  const paws = legs.map(() => ({ position: new Vector3(), toe:new Vector3(), up:new Vector3(), planted:true }))
  const pose = Object.assign(makeFrame(), {
    phase, skin, transforms: { body: new Matrix4() }, paws,
    rise: 0, flight: 0, heading: phase, gait: activity,
  })

  const hip = new Vector3(), rib = new Vector3(), mid = new Vector3()
  const skull = new Vector3(), scruff = new Vector3(), size = new Vector3()
  const A = new Vector3(), B = new Vector3(), C = new Vector3(), D = new Vector3()
  const world=new Vector3(),target=new Vector3(),tip=new Vector3(),eyeTarget=new Vector3()
  const tailA=new Vector3(),tailB=new Vector3()
  const vertical=new Vector3(0,1,0),lateral=new Vector3(0,0,1)
  const land=footfall(ground,path,phase,true),pool=aquatic?footfall(water,path,phase):null
  const heel=legs.map(leg=>leg[3].clone().setY(model.foot))
  const toes=legs.map(leg=>leg[4].clone().setY(model.foot).add(new Vector3(anchors.toe,0,0)))
  const measures=bankMeasures[key],paddleHeight=key==='eurasian-beaver'?-model.foot*.085:0

  return function sample(frame = {}) {
    const time = frame.seconds
    if (!Number.isFinite(time)) throw new RangeError('Expected a finite sample time')
    let mode = frame.gait ?? activity
    if (!actionsForKey.includes(mode)) mode = 'idle'
    const swimming=mode==='swim'||aquatic&&!!frame.afloat,fast=mode==='run'
    const gait=mode==='walk'?walk:fast?run:null
    const baseTime=swimming?.82:measures[1]*(fast?.62:1)
    const period=path?frame.strideSeconds??baseTime:16/Math.round(16/baseTime)
    const distance=fast||swimming?measures[2]:gait?measures[0]:0
    const length=distance*16/period
    const laps=max(1,Math.round(length/(TAU*span*(swimming?1.061:1.468))))
    const radius=distance?length/(TAU*laps):1
    const step=swimming?pool:land
    const pace=step.start(pose,frame,time,period,distance,radius)
    const here=pose.uv,c=cos(pose.heading),s=sin(pose.heading),surface=swimming?water:ground
    const weight=distance?clamp(frame.strideWeight??1)*(path?smooth(.0002,span*.039,pace):1):0
    const cycleAt=frame.stridePhase??time/period+phase/TAU
    const beat=TAU*cycleAt,swimBeat=beat+.114*(1-weight)*sin(time*2.39+phase)
    const breathing = span * 0.0025 * sin(time * (mode === 'idle' ? 1.5 : 2.6) + phase)
    const forage = mode === 'forage' ? 1 : 0
    const alert = mode === 'alert' ? 1 : 0
    const resting = mode === 'idle' ? 1 : 0
    const locomotion = mode === 'run' ? weight : 0
    const cyclePhase = mod(cycleAt, 1)
    const flight=fast?bell(.391,.5,mod(cyclePhase,.5))*weight:0
    const rise=span*.0046*flight
    const bodySink = span * (.004 * forage + .008 * resting)
    const lookDown = clamp(frame.lookDown ?? (forage ? 0.76 : resting ? 0.13 : 0))
    const scan = 0.12 * sin(time * 1.28 + phase) + 0.072 * sin(time * 0.69 - 0.4)
    const lookYaw = frame.lookYaw ?? scan * (1 - alert * 0.68 - resting * 0.5)
    const swimBob = swimming ? span * (.008*sin(swimBeat)+.003*sin(2*swimBeat+.65))*weight+breathing : 0
    const stance = key==='alpine-marmot'?1.143:key==='european-ground-squirrel'?1.234:key==='european-hamster'?.832:0
    const upright = alert*stance
    const waterline = key==='eurasian-beaver'?-.022:key==='muskrat'?-.023:key==='coypu'?-.014:-.026
    const height=swimming?span*waterline+swimBob:
      -model.foot-bodySink+breathing+span*.004*cos(beat*2)*weight+rise
    pose.position.addScaledVector(pose.up,height)
    pose.seconds=time
    pose.gait=mode
    pose.rise=rise
    pose.flight=flight
    pose.state=mode==='swim'?'swimming':mode==='forage'?'foraging':mode==='alert'?'watching':
      mode==='run'?'running':mode==='walk'?'walking':'idle'
    pose.action=({swimming:'Swimming',foraging:'Foraging',watching:'Alert',
      running:'Running',walking:'Walking',idle:'Idle'})[pose.state]
    const bodyLength=chest.x-hips.x
    const walkPitch=gait?.027*weight*sin(beat-.52):0
    const pitch=(swimming?.014*sin(swimBeat-.5):walkPitch)+
      (upright||.109*alert)-.126*forage-.059*resting+.091*locomotion*sin(beat)
    const twist=(swimming?.042*sin(swimBeat-.8):
      .034*weight*sin(beat+.55))+.033*forage*sin(time*4.1)
    hip.copy(hips)
    rib.copy(chest)
    const arc=bodyLength*(1-cos(pitch))
    const rock=upright?.058:.416
    hip.x+=rock*arc-span*.011*forage+span*.014*flight
    rib.x-=(1-rock)*arc-span*.012*flight
    hip.y-=rock*bodyLength*sin(pitch)+bodySink*.31
    if(paddleHeight)hip.y+=paddleHeight*alert
    rib.y+=(1-rock)*bodyLength*sin(pitch)-bodySink*.376
    hip.z-=twist*bodyLength*.45
    rib.z+=twist*bodyLength*.55
    mid.copy(hip).lerp(rib,.48)
    mid.y+=span*(.005*sin(time*2.6+phase)+(swimming?.006*sin(swimBeat*2):.004*locomotion*sin(beat-1.2)))
    delta(0,hips,hip,twist*.42,-twist,pitch*(upright?.584:.72))
    delta(1,half,mid,0,-twist*.62,pitch,size.set(1+.008*locomotion,1+.006*breathing/span,1+.009*breathing/span))
    delta(2,chest,rib,-twist*.48,twist*.31,pitch*.927)
    // Keep the head attached to the raised chest. The nose dips through
    // the last part of the nibble while the cheeks remain on the neck.
    const dip=lookDown*(.241+.064*sin(time*5.7+phase))
    scruff.copy(neck).applyMatrix4(skin[2])
    skull.subVectors(head,neck).applyAxisAngle(vertical,lookYaw*.712)
      .applyAxisAngle(lateral,pitch*.654-.37*dip+.063*alert).add(scruff)
    skull.y+=span*((swimming?.033:0)-.038*lookDown+.005*sin(time*2.32+phase))
    const gaze=(swimming?.076:-.028)-.93*dip+.144*alert-.073*resting+.036*sin(time*2.81+phase)
    if(forage&&!swimming){
      // A low graze should end just above the ground under the nose.
      tip.subVectors(chin,head).applyAxisAngle(lateral,gaze).add(skull)
      surface.point(here.x+c*tip.x-s*tip.z,here.y+s*tip.x+c*tip.z,time,world)
      const floor=world.sub(pose.position).dot(pose.up)
      const clearance=span*((key==='eurasian-beaver'?.021:.014)+.008*sin(time*7.9+phase))
      skull.y+=clamp(floor+clearance-tip.y,-span*.112,span*.071)
    }
    segment(3,neck,head,scruff,skull)
    delta(4,head,skull,.024*sin(time*.89+phase),lookYaw,gaze)

    const blink = max(resting * 0.45,
      0.94 * pulse(4.7, 0.15 + phase, 0.17, time),
      0.80 * pulse(7.2, 3.0 + phase, 0.14, time),
      0.42 * forage * (0.5 + 0.5 * sin(time * 4.9 + phase)))
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1
      const twitch = pulse(4.15, 0.16 + i * 1.46 + phase, 0.26, time)
      const fold = swimming ? 0.18 : 0
      delta(5 + i, ears[i], ears[i], -side * (0.028 + 0.15 * twitch + 0.12 * alert + fold),
        -0.29 * lookYaw + side * 0.08 * twitch, 0.04 * sin(time * 1.42 + i) - 0.07 * fold)
        .premultiply(skin[4])
      eyeTarget.copy(eyes[i])
      eyeTarget.z -= side * span * 0.0018 * sin(lookYaw)
      delta(7 + i, eyes[i], eyeTarget, 0, 0, 0,
        size.set(1, 1 - 0.91 * blink, 1)).premultiply(skin[4])
    }
    const chew = forage ? 0.5 + 0.5 * sin(time * (key === 'eurasian-beaver' ? 8.5 : 5.2) + phase) : 0
    delta(9, jaw, jaw, 0, 0, -0.035 * chew - 0.018 * sin(time * 1.8) * resting)
      .premultiply(skin[4])

    // Articulate a constant-length chain. Every ball joint starts at
    // the preceding endpoint, even during a beaver's steering stroke.
    const paddle=key==='eurasian-beaver',rudder=key==='muskrat'
    tailA.copy(tailPoints[0]).applyMatrix4(skin[0])
    for(let i=0;i<8;i++){
      const u=(i+.5)/8
      const angle=swimming?(paddle?.134:rudder?.441:.213)*sin(swimBeat-u*3.1+phase):
        (key==='european-ground-squirrel'?.263:.142)*sin(time*2.14-u*2.762+phase)
      let lift=swimming?.077+.059*sin(swimBeat-u*2.47):
        (paddle?.178:rudder?.173:.09)+.067*cos(time*2.059-u*3)
      if(upright)lift+=.282*upright
      const a=tailPoints[i],b=tailPoints[i+1]
      delta(10+i,a,tailA,0,angle,lift)
      tailB.copy(b).applyMatrix4(skin[10+i])
      if(!swimming&&tailB.y< -height+span*.027){
        const change=Math.asin(clamp((tailA.y+height-span*.027)/a.distanceTo(b),-.89,.89))
        lift=change+Math.atan2(b.y-a.y,a.x-b.x)
        delta(10+i,a,tailA,0,angle,lift)
        tailB.copy(b).applyMatrix4(skin[10+i])
      }
      tailA.copy(tailB)
    }

    for (let i = 0; i < 4; i++) {
      const [a, b, c0, d] = legs[i]
      const fore = i < 2, side = i % 2 ? 1 : -1, id = 18 + i * 4
      A.copy(a).applyMatrix4(skin[fore ? 2 : 0])
      const pad=paws[i]
      let flex=0,roll=0
      if(swimming){
        const paddle=swimBeat+TAU*paddlePhase[i]
        const power=max(0,sin(paddle))*weight
        D.set(d.x+span*(fore?.043:-.023)*cos(paddle)*weight,
          d.y+span*(-.018+.038*sin(paddle)*weight),d.z+side*span*(fore?.018:.026)*sin(paddle)*weight)
        roll=.25*sin(paddle)*weight
        flex=.28+.4*power
        delta(id+3,d,D,0,side*(.097+.264*power),roll)
        pad.toeDown=pad.planted=false
        pad.up.copy(pose.up)
      }else if(alert&&fore&&upright>0){
        const fold=sin(time*2.7+phase+i*.21)
        D.set(A.x+span*(.063+.008*fold),A.y-span*(.094+.019*fold),A.z*.68)
        flex=.713
        roll=-.764-.214*fold
        delta(id+3,d,D,0,0,roll)
        pad.toeDown=pad.planted=false
        pad.up.copy(pose.up)
      }else{
        const duty=gait?gait[fore?0:1]:1
        const part=gait?mod(cycleAt+gait[3+i],1):0
        const air=gait?clamp((part-duty)/(1-duty)):0
        const arc=sin(PI*air)**2
        let lift=arc*span*(gait?gait[2]:0)*(fore?1:.737)*weight
        const claw=toes[i]
        // Keep the entire station independent of instantaneous speed.
        // A path may accelerate while the toe is bearing weight.
        let x=claw.x+span*(fore?.008:-.006)*(gait?1:0),z=claw.z
        const breakover=smooth(.697*duty,duty,part)*(1-smooth(.09,.74,air))
        roll=-weight*((fore?.316:.279)*breakover+(fore?.472:.282)*bell(.021,.784,air))
        flex=arc*weight
        if(forage&&fore){
          const at=mod(time*(key==='eurasian-beaver'?1.01:.79)+phase/TAU+i*.5,1)
          const rake=bell(.041,.463,at)
          x+=span*(.039+.062*rake)
          z+=side*span*(.016+.006*rake)
          lift+=span*.022*rake
          flex+=.336+.412*rake
          roll=-.261*rake
        }
        step.place(pad,x,z,part,duty,lift,weight?1:0,side*span*.007*arc)
        step.roll(skin[id+3],claw,roll)
        D.copy(d).applyMatrix4(skin[id+3])
        pad.planted=pad.toeDown&&Math.abs(roll)<1e-8
      }
      if(!swimming&&!(alert&&fore&&upright)){
        A.x+=span*(fore?.046:.032)*Math.tanh((D.x-d.x)*7.82/span)
        A.y+=span*(fore?.006:.003)*flex
      }
      const shin=c0.distanceTo(d)
      const tilt=(fore?-.37:key==='eurasian-beaver'?-.29:-.52)-flex*(fore?.34:.3)+
        clamp(-(D.x-d.x)/span*(fore?2.65:2.1),-.67,.82)
      if(!fore&&!swimming)hock(a,b,c0,d,A,C,D,tilt)
      else{
        C.set(shin*sin(tilt),shin*cos(tilt),c0.z-d.z).add(D)
        extend(A,C,D,a.distanceTo(b)+b.distanceTo(c0),shin)
      }
      elbow(a,b,c0,A,C,B,fore,side,alert*.78,false,true)
      segment(id,a,b,A,B)
      segment(id+1,b,c0,B,C)
      segment(id+2,c0,d,C,D)
      target.copy(heel[i]).applyMatrix4(skin[id+3])
      offset(pad.position,pose,target.x,target.y,target.z)
      target.copy(toes[i]).applyMatrix4(skin[id+3])
      offset(pad.toe,pose,target.x,target.y,target.z)
    }
    pose.transforms.body.copy(skin[1])
    return pose
  }
}

function bankKey(key) { return swimmers.includes(key) || burrowers.includes(key) }
