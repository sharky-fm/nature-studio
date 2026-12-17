import {Matrix4,Vector2,Vector3} from 'three'
import {clamp,makeFrame,makeSurface,mod,offset,orient,smooth,TAU} from './frame.js'
import {solver} from './joints.js'
import {gallopLength,trotLength} from './wildlife-gaits.js'
import {readTrack} from './stride-tracks.js'
import {trotRoll,horseBack,horseFore,horseHind,horseStepF,horseStepH,cattleCannon,cattleStepF,cattleStepH} from './hoof-tracks.js'

const {sin,cos,hypot,sqrt,min,max,abs,atan2,PI}=Math
const v=p=>new Vector3().fromArray(p)
const pulse=(a,b,t)=>sin(PI*clamp((t-a)/(b-a)))**2
const mix=(a,b,t)=>a+(b-a)*t
const CYCLE=4,LAUNCH=.97
export const hoofActions=Object.freeze(['walk','trot','gallop','jump','graze','alert','idle','rest'])
const ridingActions=Object.freeze(['walk','trot','canter','gallop','jump','graze','alert','idle','rest'])
const rootActions=Object.freeze(hoofActions.map(a=>a==='graze'?'root':a))
const stagActions=Object.freeze([...hoofActions,'roar'])
const fallowActions=Object.freeze([...hoofActions,'pronk'])
export function hoofGaits(key) {
  if(['horse','grey-horse','draft-horse','pony','foal','donkey'].includes(key))return ridingActions
  return ['wild-boar','wild-sow','boar-piglet','pig','saddleback-pig','piglet'].includes(key)?rootActions:
    key==='red-deer'?stagActions:key==='fallow-deer'||key==='fallow-doe'?fallowActions:hoofActions
}

// Support order for the four hooves (left fore, right fore, left hind,
// right hind). A positive interval with no supporting limbs is ballistic.
const walk=[.237,.737,0,.5],trot=[.5,0,0,.5]
const pigWalk=[.164,.664,0,.5]
const cattleWalk=[.272,.772,0,.5]
const warmbloodWalk=[.251,.751,0,.5],foalWalk=[.285,.785,0,.5],fawnWalk=[.263,.763,0,.5]
const canter=[.229,.451,0,.229]
const gallop=[.238,.389,0,.159],lope=[.204,.417,0,.204],pronk=[.018,.018,0,0]
// Original curves blocked against E. Muybridge, Animal Locomotion,
// plate 626 (gallop) and 637 (jump). Only the free swing is authored.
// The two ends use the actual path and ground contacts. Each key is
// reach in shoulder heights, lift, hoof pitch and cannon inclination.
const racing=[.268,.459,0,.137]
const foreArc=[
  [-.021,0,-.469,.53],[-.208,.133,-.724,.964],[-.288,.237,-1.174,1.057],
  [-.163,.298,-1.226,1.151],[-.034,.316,-1.288,1.275],[.083,.315,-1.229,1.243],
  [.193,.32,-1.172,1.193],[.293,.337,-1.139,1.132],[.397,.326,-1.016,1.087],
  [.537,.269,-.83,.744],[.721,.189,-.486,.099],[.826,.107,-.217,-.247],[.813,0,0,-.469]
]
const hindArc=[
  [-.797,0,-.616,.245],[-.963,.146,-.899,.622],[-1.031,.235,-1.118,.819],
  [-.967,.276,-1.341,.64],[-.924,.327,-1.378,.521],[-.84,.311,-1.198,.287],
  [-.734,.289,-.951,-.099],[-.561,.298,-.863,-.488],[-.421,.28,-.721,-.769],
  [-.287,.282,-.67,-.892],[-.129,.274,-.419,-.954],[.003,.163,-.137,-.869],[.027,0,0,-.658]
]
function track(curve,t,index) {
  const x=clamp(t)*12,i=min(11,Math.floor(x)),f=x-i
  const a=curve[max(0,i-1)][index],b=curve[i][index],c=curve[i+1][index],d=curve[min(12,i+2)][index]
  return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)))
}
const pivot=[0,.5,.75,.25],TURN_START=2.147,TURN_END=3.981
const jumpDuration=(h,amount)=>sqrt(8*h*amount/9.81)
function ramp(t,flight) {
  const lead=.139,brake=.188,span=flight+(lead+brake)*.5
  return t<0?max(0,t+lead)**2/(2*lead*span):t<flight?(t+.5*lead)/span:
    1-max(0,brake+flight-t)**2/(2*brake*span)
}

export function makeUngulate({model,ground=makeSurface(),path,activity='walk',phase=0}={}) {
  const {key,anchors:m,foot}=model
  const {height:H,period:walkTime,type}=m
  const pig=type==='boar'||type==='sow'||type==='piglet',bison=type==='bison'
  const roe=type==='roe'||type==='doe'||type==='fawn'
  const young=['fawn','calf','piglet','dairy-calf','kid','lamb','foal'].includes(type)
  const horse=['bay','grey','draft','pony','foal','donkey'].includes(type)
  const ox=['holstein','fleck','highland','bull','buffalo','dairy-calf'].includes(type)
  const camel=type==='llama'||type==='alpaca'
  const wool=type==='sheep'||type==='wool-ram'||type==='lamb'
  const goat=type==='dairy'||type==='billy'||type==='kid'
  // Fore and hind stance fractions. In particular cows load the front
  // longer, while a pig walks with less diagonal separation.
  const walkFore=ox?.68:wool?.639:goat?.621:pig?young?.594:.628:horse?young?.643:.625:.644
  const walkHind=ox?.631:wool?.622:goat?.598:pig?young?.58:.608:horse?young?.61:.598:.641
  const solid=ox||bison||type==='draft'
  const chain=m.tailChain?.map(v)
  const climber=type==='chamois'||type==='ibex'
  const tail=v(m.tail),jaw=v(m.jaw),nose=v(m.nose),head=v(m.head)
  const chest=v(m.chest),hips=v(m.hips),neck=v(m.neck),nape=v(m.nape)
  const spine=hips.clone().lerp(chest,.536)
  const ears=m.ears.map(v),eyes=m.eyes.map(v),feet=m.feet.map(v)
  const parts=m.legs.map(l=>l.map(v))
  const toes=feet.map((f,i)=>{
    const tip=f.clone()
    tip.x+=m.toe??((f.x-parts[i][3].x)*(horse?1.983:pig?1.47:1.689))
    return tip
  })
  // A staggered stance leaves room for the muzzle to reach the ground.
  const brace=feet.map((f,i)=>f.clone().add(new Vector3(
    (i%2?1:-1)*H*(i<2?.112:.063),0,(i%2?1:-1)*H*.029)))
  const skin=Array.from({length:m.skin},()=>new Matrix4())
  const {delta,segment,elbow,extend}=solver(skin)
  const paws=feet.map((f,i)=>({position:new Vector3(),up:new Vector3(),toe:new Vector3(),planted:true,toeDown:true,
    bindSole:f,bindToe:toes[i]}))
  const pose=Object.assign(makeFrame(),{phase,skin,transforms:{body:new Matrix4()},paws,rise:0,flight:0})
  const hip=new Vector3(),rib=hip.clone(),mid=hip.clone(),size=hip.clone()
  const poll=hip.clone(),base=hip.clone(),mane=hip.clone(),muzzle=hip.clone(),tmp=hip.clone(),dir=hip.clone()
  const A=hip.clone(),B=hip.clone(),C=hip.clone(),D=hip.clone(),K=hip.clone(),L=hip.clone()
  const u=hip.clone(),w=hip.clone(),point=hip.clone(),roof=hip.clone(),anchor=hip.clone(),target=hip.clone()
  const here=new Vector2(),before=here.clone(),after=here.clone(),then=here.clone(),sample=makeFrame()
  const yAxis=new Vector3(0,1,0),zAxis=new Vector3(0,0,1)
  const flightTime=jumpDuration(H,pig?.214:bison||ox?.239:climber?.626:roe?.597:horse?.412:.472)
  const jumpDistance=H*(pig?1.39:bison||ox?1.51:roe?2.871:climber?2.03:horse?2.523:2.31)
  const allowed=hoofGaits(key)
  let mode,time,heading,period,speed,radius,turn,leap,airtime
  // The study travels around a loop. A host path replaces horizontal
  // motion entirely, including the launch and landing points of a jump.
  function route(t,out) {
    if(path){path(t,out);return out}
    if(leap) {
      const yaw=Math.floor(t/CYCLE)*PI/2
      const f=ramp(mod(t,CYCLE)-LAUNCH,airtime)-.5
      return out.set(f*cos(yaw)+.5*sin(yaw),f*sin(yaw)-.5*cos(yaw)).multiplyScalar(jumpDistance)
    }
    const a=phase+t*turn
    return out.set(radius*sin(a),-radius*cos(a))
  }
  function direction(t) {
    if(!path) return leap?(Math.floor(t/CYCLE)+smooth(2.254,3.854,mod(t,CYCLE)))*PI/2:
      speed?phase+t*turn:heading
    route(t-.005,before);route(t+.005,after)
    return after.distanceToSquared(before)>1e-14?atan2(after.y-before.y,after.x-before.x):heading
  }
  function support(t,f,out,normal,station) {
    const a=station?.heading??direction(t),c=cos(a),s=sin(a)
    if(station)then.set(station.x,station.z)
    else route(t,then)
    const x=then.x+c*f.x-s*f.z,z=then.y+c*f.z+s*f.x
    if(!normal)return ground.point(x,z,time,out)
    ground.sample(x,z,time,sample)
    normal.copy(sample.up)
    return out.copy(sample.position)
  }
  function local(out,world) {
    tmp.subVectors(world,pose.position)
    return out.set(tmp.dot(pose.forward),tmp.dot(pose.up),tmp.dot(pose.across))
  }
  function relative(out,n) {
    return out.set(n.dot(pose.forward),n.dot(pose.up),n.dot(pose.across))
  }
  function gaitFor(frame) {
    mode=frame.gait??activity
    if(!allowed.includes(mode))mode=pig&&mode==='graze'?'root':'walk'
    leap=mode==='jump'
    airtime=frame.jumpSeconds??flightTime
    if(!(Number.isFinite(airtime)&&airtime>0))throw new RangeError('Expected positive jump duration')
    let length=0
    period=walkTime
    if(mode==='walk')length=m.stride
    if(mode==='trot'){
      period=horse?type==='foal'?.621:type==='draft'?.746:type==='pony'?.618:.688:
        type==='fawn'?.537:type==='calf'?.571:(solid?.631:pig?.564:wool?.552:.462)*Math.pow(H,.32)
      length=trotLength(key,m.stride)
    }
    if(mode==='canter') {
      period=(type==='draft'?.616:.572)*Math.pow(H,.185)
      length=m.run*.747
    }
    if(mode==='gallop') {
      period=(solid?.617:horse?.508:pig?.406:roe?.427:.478)*Math.pow(H,pig?.132:.191)
      length=gallopLength(key,m.run)
    }
    if(mode==='pronk') {
      period=.704*Math.pow(H,.265)
      length=1.417*H
    }
    if(!path)period=16/Math.round(16/period)
    speed=length/period
    // Close the 16 second clip while keeping the path tangent continuous.
    const turns=max(1,Math.round(16*speed/(TAU*H*(mode==='gallop'?4.83:2.619))))
    turn=turns*TAU/16
    radius=speed/turn
  }

  return function samplePose(frame) {
    time=frame.seconds
    heading=frame.heading??phase
    gaitFor(frame)
    route(time,here)
    heading=direction(time)
    const actual=path?before.distanceTo(after)*100:speed
    const pace=speed>0?clamp(frame.strideWeight??smooth(.003*H,.164*H,actual)):0
    const hostStep=frame.pathDistance
    if(path&&frame.strideSeconds!=null&&speed)period=frame.strideSeconds
    else if(path&&hostStep!=null&&speed&&actual>.045*H) period=clamp(speed*period/actual,period*.7,period*1.52)
    const c=cos(heading),s=sin(heading),dx=H*.274,dz=H*.117
    const x=here.x,z=here.y
    ground.point(x,z,time,pose.position)
    ground.point(x+dx*c,z+dx*s,time,u).sub(ground.point(x-dx*c,z-dx*s,time,tmp))
    ground.point(x-dz*s,z+dz*c,time,w).sub(ground.point(x+dz*s,z-dz*c,time,tmp))
    orient(pose,roof.crossVectors(w,u),u)
    const localClock=mod(time,CYCLE)
    const jump=frame.jumpPhase!=null?frame.jumpPhase*airtime:localClock-LAUNCH
    const transfer=jump/airtime
    const coil=leap?pulse(-.383,.077,jump):0
    const air=leap?smooth(-.119,.092,jump)*(1-smooth(airtime-.062,airtime+.105,jump)):0
    // Fast impact, a short hold and a longer recovery, timed against
    // UAL Jump_Land. A quadruped loads the forefeet before the pelvis.
    const impact=(jump-airtime)/Math.pow(H,.29)
    const hit=leap?smooth(-.027,.09,impact)*(1-smooth(.108,.451,impact)):0
    const hindHit=leap?smooth(.063,.192,impact)*(1-smooth(.193,.474,impact)):0
    const pivoting=leap&&!path&&localClock>=TURN_START&&localClock<TURN_END
    const fast=mode==='gallop',bouncy=mode==='pronk',trotNow=mode==='trot'
    const cantering=mode==='canter',drive=fast||bouncy||cantering
    const racingHorse=horse&&fast
    const timing=bouncy?pronk:trotNow?trot:cantering?canter:fast?horse?racing:solid||pig?lope:gallop:
      pig?pigWalk:ox?cattleWalk:horse?young?foalWalk:warmbloodWalk:type==='fawn'||type==='calf'?fawnWalk:walk
    const frontContact=bouncy?.27:cantering?.35:trotNow?solid?.519:horse?.457:goat?.378:young?.526:.461:
      fast?horse?.208:pig||solid?.278:.222:walkFore
    const hindContact=mode==='walk'?walkHind:cantering?.329:trotNow&&horse?.402:trotNow&&ox?.487:frontContact
    const cycle=frame.stridePhase??time/period+phase/TAU
    const beat=TAU*cycle,step=mod(cycle,1),launch=timing[1]+frontContact
    const flying=drive?max(0,(step-launch)*period):0
    const ballistic=drive?4.905*flying*max(0,(1-launch)*period-flying)*pace:
      leap?max(0,4.905*jump*(airtime-jump)):0
    const soft=mode==='rest'?1:0
    const wave=TAU*time/16
    pose.uv??=new Vector2()
    pose.uv.copy(here)
    pose.heading=heading
    const breath=sin(wave*(young?8:pig?7:5)+phase)
    const noseWork=mode==='root',browsing=mode==='graze'||noseWork
    const feed=clamp(frame.lookDown??(browsing?.995-.034*cos((pig?21:15)*wave)-
      .335*pulse(2.92,4.317,mod(time+phase,16/3)):0))
    const roar=mode==='roar'?pulse(.238,3.671,localClock):0
    const alert=mode==='alert'?1:clamp(frame.alarm??0)
    // Withers rise over the loaded forelimb. The pelvic crest reaches
    // its high point near the trough of the thorax in a walk, while the
    // whole back rebounds together in a diagonal trot.
    const riding=horse&&mode==='walk',foal=type==='foal',isFawn=type==='fawn'||type==='calf'
    const attention=(.5+.5*sin(wave*3+phase-.93))**3
    const relaxed=riding?pace*(foal?.817:type==='draft'?.819:type==='donkey'?.709:.977)*
      (1-.594*attention):0
    const frontRise=riding?readTrack(horseBack,step,0,true)*.001399:0
    const backRise=riding?readTrack(horseBack,step,1,true)*.000817:0
    const diagonal=horse&&trotNow
    const cowWalk=ox&&mode==='walk'
    const bob=pace*(riding?.53*frontRise+.47*backRise:
      drive?-(cantering?.037:.046)*pulse(.031,launch-.017,step):cowWalk?.00157*cos(2*beat):
      trotNow&&horse?.034*cos(2*beat+.173):trotNow?-.018*sin(2*beat-1.5):-.0101*sin(beat*2-.46))
    const push=pace*(riding?(frontRise-backRise)*H/(chest.x-hips.x):
      drive?(bouncy?.042:cantering?.103:horse?.083:.112)*sin(beat+.491):
      cowWalk?.0336*H/(chest.x-hips.x)*cos(beat*2+.047):trotNow?.018*sin(beat*2):.024*sin(beat+.32))
    const pitch=push+air*(.292-.556*smooth(-.04,1.04,transfer))+.079*coil-.104*hit+.046*hindHit-.056*feed
    // The sacrum rolls once per stride. Pitch follows both diagonal
    // supports. Keep the two signals separate from the thoracic sway.
    const rocking=diagonal?pace*(foal?.793:type==='draft'?.86:1):0
    const tuck=rocking*(.079*sin(2*beat-.411)-.012*sin(4*beat+.041))
    const rock=diagonal?readTrack(trotRoll,step,0,true)*.001*rocking:riding?readTrack(horseBack,step,2,true)*.0037*pace:
      cowWalk?.036*pace*sin(beat-.234):.0285*pace*sin(beat+.558)
    const bend=diagonal?-.042*rocking*cos(beat+.097):riding?-readTrack(horseBack,step,3,true)*.0034*pace:
      cowWalk?-.041*pace*cos(beat+.337):(drive?.054:.026)*pace*sin(beat+.229)
    const settle=H*(.0028*breath+bob-.094*coil-.063*hit-.042*hindHit-.026*feed-.008*soft)
    const rise=ballistic+settle
    pose.position.addScaledVector(pose.up,-foot+rise)
    pose.rise=ballistic
    pose.flight=ballistic>1e-6?1:0
    pose.seconds=time
    pose.state=leap?jump<0&&coil>.12?'gathering':jump>=0&&jump<airtime?'leaping':hit>.025?'landing':pivoting?'turning':'alert':
      ({walk:'walking',trot:'trotting',canter:'cantering',gallop:'galloping',pronk:'pronking',rest:'resting',root:'rooting',graze:'grazing',roar:'roaring',idle:'watching'})[mode]??'alert'
    pose.action=pose.state[0].toUpperCase()+pose.state.slice(1)
    const spread=H*((drive?.038*sin(beat+1.559):0)*pace+air*.027-.029*coil)
    hip.copy(hips)
    rib.copy(chest)
    hip.x-=spread*.42;rib.x+=spread*.58
    hip.y-=.53*(chest.x-hips.x)*sin(pitch);rib.y+=.47*(chest.x-hips.x)*sin(pitch)
    rib.z+=rock*H*(diagonal?.138:.44);hip.z-=rock*H*(diagonal?.236:.42)
    mid.copy(hip).lerp(rib,.536)
    mid.y+=H*(.019*coil+.005*breath+pace*(cowWalk?.0074*cos(2*beat+.831):.008*cos(beat+.597)))
    if(cowWalk)mid.z+=.019*H*pace*sin(beat+.159)
    delta(0,hips,hip,rock,bend,pitch*.802-.09*coil+tuck)
    delta(1,spine,mid,rock*.5,bend*.186,pitch,size.set(1+spread/(chest.x-hips.x),1+.011*breath,1+.012*breath))
    delta(2,chest,rib,diagonal?-.337*rock:-rock,-bend,pitch*.879)

    // The cervical chain rotates from the withers. Counterrotation at
    // the poll damps the head travel. When grazing, solve to the actual
    // soil below the nose, including the incline in the direction of food.
    base.copy(neck).applyMatrix4(skin[2])
    const search=sin(wave*2+phase)*.121+sin(wave*6+.7*phase)*.093
    const scan=frame.lookYaw??((.943-.644*pace)*search+alert*.244*sin(5*wave+phase)+.087*feed*sin(wave*7))
    const nod=(cantering?-.073*sin(beat-1.973):-.055*cos(2*beat+.792)+.032*sin(beat))*pace*(pig?.646:trotNow?.316:horse?1.219:1)
    let pitchHead=(.024*sin(wave*4+phase)+nod+.14*alert+.62*roar-.163*soft-.089*air-
      .149*pace*Number(drive)+.128*pitch)*(1-feed)-feed*(pig?.318:bison?.365:ox?.504:horse?.337:camel?1.007:.789)
    if(riding)pitchHead=mix(pitchHead,(foal?-.166:-.259)+.027*cos(2*beat-.343)+.074*alert,relaxed)
    const lift=(.044*sin(wave*3+phase)+(.049*(trotNow?.38:horse?1.263:1))*pace*cos(2*beat+.831)+.196*alert-(racingHorse?.426:cantering?.172:.303)*pace*Number(drive)
      -.126*soft+.129*roar+pitch*.45-.208*air-.056*coil)
    const span=neck.distanceTo(nape)+nape.distanceTo(head)
    const restAngle=atan2(head.y-neck.y,head.x-neck.x)
    let neckAngle=restAngle+lift,extension=1
    if(riding){
      const vertical=readTrack(horseBack,step,4,true)*.001
      const length=readTrack(horseBack,step,5,true)*.001
      neckAngle=mix(neckAngle,(foal?.379:.164)+(vertical-frontRise)*H/span+.066*alert,relaxed)
      extension+=(length*.796-(foal?.042:.076))*relaxed
    }else if(cowWalk){
      const look=(1-.401*attention*attention)*(1-alert)*pace
      // Low, forward neck. The poll follows the thoracic motion with
      // a smaller independent bob instead of nodding around a long lever.
      const relaxedAngle=(young?.239:type==='highland'?.148:.086)+.008*cos(2*beat+.874)
      neckAngle=mix(neckAngle,relaxedAngle,look)
      pitchHead=mix(pitchHead,-.092+.041*cos(2*beat-.181)+.026*sin(beat+.7),look)
      extension+=look*(young?.037:.059)
    }else if(diagonal){
      neckAngle-=pace*(foal?.087:.173)
      pitchHead-=pace*(foal?.038:.103)
    }
    if(feed>0) {
      const projected=(pig?.849:solid?.84:horse?1.031:.94)*H
      ground.point(x+c*projected,z+s*projected,time,tmp)
      const floor=tmp.sub(pose.position).dot(pose.up)
      if(ox||horse){
        // Draw the base of the neck out over the leading foreleg. The
        // poll needs horizontal clearance as well as a target height.
        base.x+=H*feed*(ox?.063:.052)
        base.y-=H*feed*(ox?.067:.041)
        if(ox)pitchHead+=feed*.138
      }
      muzzle.subVectors(nose,head).applyAxisAngle(zAxis,pitchHead)
      const height=floor+H*((m.muzzleClearance??(pig?.057:bison?.081:.039))+.012*sin(wave*(noseWork?32:15)))-muzzle.y-base.y
      const forward=ox?.305*H:horse?.348*H:0
      const stretch=max(1,abs(height)/(span*.962),sqrt(height*height+forward*forward)/span)
      const reach=min(ox?1.235:1.181,stretch)
      const angle=Math.asin(clamp(height/(span*reach),-.987,.989))
      neckAngle=mix(neckAngle,angle,feed)
      extension=mix(1,reach,feed)
    }
    const tilt=neckAngle-restAngle
    const headLean=.092*scan+.032*sin(5*wave+phase)
    const flex=(noseWork?.072:.024)*feed*sin(wave*(noseWork?25:9))
    mane.subVectors(nape,neck).multiplyScalar(extension).applyAxisAngle(zAxis,tilt+flex).applyAxisAngle(yAxis,.472*scan).add(base)
    poll.subVectors(head,nape).multiplyScalar(extension).applyAxisAngle(zAxis,tilt-flex).applyAxisAngle(yAxis,.747*scan).add(mane)
    segment(3,neck,nape,base,mane)
    segment(11,nape,head,mane,poll)
    delta(4,head,poll,headLean,scan,pitchHead)
    skin[12].copy(skin[4])
    delta(13,nose,nose,0,.018*sin(23*wave),.124*flex).premultiply(skin[4])
    const chewing=feed*(.5+.5*cos(wave*(pig?37:18)))
    delta(9,jaw,jaw,0,.028*chewing,-.066*chewing-.318*roar-.006).premultiply(skin[4])
    const blink=max(pulse(0,.162,mod(time+phase+.348,4)),pulse(0,.185,mod(time+phase+1.528,16/3)))
    for(let i=0;i<2;i++) {
      const side=i*2-1,listen=pulse(.068,.552,mod(time+phase+i*1.456,4))
      delta(5+i,ears[i],ears[i],side*(.08*sin(10*wave+i)+alert*.127-.228*air),
        side*(.47*listen-.39*alert-.271*feed)+.203*cos(wave*7+3.99*i),
        listen*.414-.114*alert+.473*air+.184*pace*Number(drive)).premultiply(skin[4])
      delta(7+i,eyes[i],eyes[i],0,0,0,size.set(1,1-.963*blink,1)).premultiply(skin[4])
    }
    const flick=pulse(.15,.691,mod(time+.62*phase,3.2))
    if(chain){
      target.copy(chain[0]).applyMatrix4(skin[0])
      // The dock rises before take-off so the last links clear the
      // ground as the haunches compress, even on a short pony.
      const fan=leap?smooth(-.421,-.134,jump)*(1-smooth(.039,.342,jump)):0
      const trailing=(drive?(cantering?.746:horse?1.061:.814):trotNow?.33:.111)*pace+
        .562*air+.411*hit+(horse?.578:.783)*fan
      for(let j=0;j<chain.length;j++){
        const id=j?33+j:10,f=j/(chain.length-1)
        const delay=.189*f
        const swish=pulse(.15,.691,mod(time+.62*phase-delay,3.2))
        const counter=pulse(.551,1.076,mod(time+.62*phase-delay,3.2))
        const roll=(.11+.283*f)*(sin(10*wave-1.837*f)*.49+pace*.536*cos(beat-1.12*f))+
          (.344+.539*f)*(swish-.622*counter)
        // The dock is restrained by the croup. Let the free hair catch
        // up over the next links instead of hinging the entire tail.
        const sweep=horse?.692+.347*smooth(.0,.646,f):1-.277*f
        const trail=(-.171*swish+.049*sin(beat-1.814*f)*pace-trailing*sweep-
          .233*alert)*(horse?1:.709)
        delta(id,chain[j],target,roll,bend*(1-f),trail+.047*sin(wave*8-1.162*f))
        if(j+1<chain.length)target.copy(chain[j+1]).applyMatrix4(skin[id])
      }
    }else{
      target.copy(tail).applyMatrix4(skin[0])
      delta(10,tail,target,.13*sin(wave*10)+.469*flick,0,-.139*flick-(pig?.531:.26)*alert-.188*air)
    }

    // Sample both ends of a swing in the chart. The stance midpoint stays
    // fixed while the body travels, even on a turning path or moving ground.
    for(let i=0;i<4;i++) {
      const fore=i<2,sign=i%2?1:-1,id=18+i*4
      const [a,b,h,d]=parts[i],f=feet[i],contact=paws[i]
      const gaitPhase=mod(cycle-timing[i],1)
      const duty=fore?frontContact:hindContact
      const station=time+(.5*duty-gaitPhase)*period
      const pin=pace>0&&!leap?path?.stance?.(i,gaitPhase,duty,station):null
      let roll=0,flex=0,planted=true,liftFoot=0,fold=0,free=0,yaw=0,tipRoll=0,swing=0
      let arc=0,arcTime=0
      if(leap&&!path&&localClock>=TURN_END) {
        support(time,f,point,contact.up)
        local(K,point)
      } else if(pivoting) {
        // Three short steps per limb. At each end of the turn all four
        // anchors agree with the static pose, even for the longest jump.
        const lap=time-localClock,span=.551,stepTime=TURN_START+span*pivot[i]
        const q=(localClock-stepTime)/span,index=Math.floor(q)
        const at=index<=0?TURN_START:index>=3?TURN_END:stepTime+span*(index-.275)
        support(lap+at,f,point,contact.up)
        if(q>=0&&q<3&&q-index<.49) {
          const to=index===2?TURN_END:stepTime+span*(index+.725)
          const swing=(q-index)/.49,a=smooth(0,1,swing)
          support(lap+to,f,target,dir)
          point.lerp(target,a)
          contact.up.lerp(dir,a).normalize()
          fold=sin(swing*PI)**1.5
          liftFoot=H*.055*fold
          fold*=.28
          roll=-.24*fold
          planted=false
        } else if(q>=0&&q<3) {
          const to=index===2?TURN_END:stepTime+span*(index+.725)
          support(lap+to,f,point,contact.up)
        }
        local(K,point)
      } else if(leap) {
        const off=fore?-.171+.012*sign:0,land=fore?airtime:airtime+.131+.013*sign
        const part=clamp((jump-off)/(land-off))
        const lift=smooth(0,fore?.231:.181,part),place=smooth(fore?.819:.759,1,part)
        const launchTime=time-jump
        support(launchTime-.152,f,point,contact.up)
        local(K,point)
        if(part>0&&part<1) {
          // A raised carpus still sits below the brisket. The hind legs trail
          // after lift-off, then swing beneath the pelvis before landing.
          const gather=pulse(.023,1.031,part),reach=smooth(.517+.025*sign,.949,part)
          const draw=smooth(.256+.039*sign,.801,part)
          const limb=a.y-foot
          fold=(fore?.89*gather:.51*lift*(1-draw))*(1-place)
          const extension=fore?mix(-.031,.461,reach):mix(-.608,.196,draw)
          const depth=fore?.867-.171*gather+.023*reach:.845-.133*pulse(.294,.901,part)
          A.copy(a).applyMatrix4(skin[fore?2:0])
          target.set((extension+.038*sign*gather)*limb,-depth*limb,sign*.012*H).add(A)
          K.lerp(target,lift)
          roll=fore?-.79*fold+.161*reach*(1-place):-.987*lift*(1-place)*(1-.743*draw)
          planted=false
          free=smooth(0,.055,min(land-jump,jump-off))
          liftFoot=H*.011*(pulse(0,1,lift)+pulse(0,1,place))
        }
        if(part>=.699) {
          support(launchTime+airtime+.188,f,point,contact.up)
          local(L,point)
          K.lerp(L,place)
        }
      } else if(pace>0) {
        support(station,f,point,contact.up,pin)
        const begin=pin?.heading??direction(station)
        // Breakover rolls the heel clear before the hoof leaves the
        // ground. In a turn the toe also keeps its own planted heading.
        const end=(riding?fore?.638:.543:cowWalk?fore?.432:.399:(fore?.31:.422)*(drive?1.46:trotNow?1.19:1))*pace
        const release=smooth(duty*(riding?fore?.892:.929:drive?horse?fast?.704:.793:.84:.822),duty,gaitPhase)
        yaw=heading-begin
        roll=-end*release
        tipRoll=release>0?1:0
        if(release>0)planted=false
        if(gaitPhase>duty) {
          const t=(gaitPhase-duty)/(1-duty)
          const measured=cowWalk?fore?cattleStepF:cattleStepH:fore?horseStepF:horseStepH
          swing=riding||cowWalk?readTrack(measured,t,0)*.001:smooth(0,1,t)
          const swingAngle=direction(station+period)-begin
          yaw-=swing*Math.atan2(sin(swingAngle),cos(swingAngle))
          tipRoll=1-smooth(.011,.413,t)
          support(station+period,f,target,dir)
          point.lerp(target,swing)
          contact.up.lerp(dir,swing).normalize()
          flex=sin(t*PI)**1.493
          fold=flex*(1-.83*smooth(.28,.92,t))
          roll=roll*tipRoll+(fore?-.881:-1.043)*fold+.216*flex*smooth(.49,.8,t)
          const height=bouncy?.041:fast?fore?.268:.235:cantering?fore?.214:.174:trotNow?.131:.076
          // The pig's delayed toe clearance moves toward mid-swing as
          // cadence rises. Phase skew preserves both touchdown stations.
          const liftPhase=pig?t-(fast?.092:trotNow?.226:.486)*t*(1-t):t
          const clearance=pig?sin(PI*liftPhase)**1.493:flex
          liftFoot=H*height*clearance*(pig?.748:1)*pace+(bouncy?ballistic:0)
          if(riding||cowWalk) {
            tipRoll=1-smooth(.012,.311,t)
            roll=readTrack(measured,t,2)*.001*pace
            const under=(fore?.045:.046)*max(0,-sin(roll))
            const flightArc=readTrack(measured,t,1)*.001*(foal?1.281:1)
            liftFoot=H*max(under,flightArc)*pace*(1-tipRoll)
          }
          if(racingHorse){
            const curve=fore?foreArc:hindArc
            arcTime=t
            arc=smooth(0,.154,t)*smooth(1,.819,t)*pace
            roll=mix(roll,track(curve,t,2),arc)
            liftFoot=mix(liftFoot,track(curve,t,1)*H,arc)
          }
          if(bouncy){fold*=.174;roll*=.341}
          planted=false
        }
        local(K,point)
      } else {
        support(time,browsing&&!path?brace[i]:f,point,contact.up)
        local(K,point)
      }
      K.y+=liftFoot
      if(!planted&&!tipRoll) {
        // A rolled toe needs clearance above the terrain between contacts.
        ground.point(x+c*K.x-s*K.z,z+s*K.x+c*K.z,time,anchor)
        const low=anchor.sub(pose.position).dot(pose.up)+H*.058*abs(sin(roll))
        K.y=max(K.y,low)
      }
      if(swing>0) {
        // A straight chord between ground contacts cuts into the turn.
        // Steer only the airborne hoof beneath its own hip. The world
        // stations and their tangents stay intact at either end.
        const lateral=smooth(0,.134,swing)*smooth(1,.866,swing)
        const outward=!fore&&isFawn?.071:!fore&&foal?.054:fore?.011:.018
        K.z=mix(K.z,f.z+sign*H*outward*flex,lateral)
        if(arc>0){
          const stride=clamp(actual*period/H,1.26,4.24)/3.88
          const reach=track(fore?foreArc:hindArc,arcTime,0)-(fore?.365:-.387)
          K.x=mix(K.x,f.x+H*stride*reach,arc)
        }
      }
      const n=relative(dir,contact.up)
      const slopeX=atan2(n.z,n.y),slopeZ=-atan2(n.x,n.y)
      if(tipRoll){
        // Blend the sole-centred target into a rotation about the
        // world-space toe. This also follows a curved moving surface.
        support(station,toes[i],target,null,pin)
        local(L,target)
        delta(id+3,toes[i],L,slopeX,yaw,slopeZ+roll)
        u.copy(f).applyMatrix4(skin[id+3])
        support(station,f,target,null,pin)
        local(L,target)
        K.addScaledVector(u.sub(L),tipRoll)
      }
      delta(id+3,f,K,slopeX,yaw,slopeZ+roll)
      D.copy(d).applyMatrix4(skin[id+3])
      // The hoof's orientation follows the soil. Flex the pastern about
      // its base independently of that contact, especially when loaded.
      if(m.coronet&&pace>0){
        const rest=atan2(f.x-d.x,d.y-f.y)
        let angle
        if(riding){
          const observed=readTrack(fore?horseFore:horseHind,gaitPhase,5,true)*.001
          angle=clamp(((observed-rest)*pace-roll)*1.448,-.887,.937)
        }else{
          // Ease into loading and onto the toe. The pastern must not
          // change angles at the switch from sole to toe support.
          if(leap)angle=0
          else {
            const u=clamp(gaitPhase/duty)
            const load=sin(PI*u)**1.813
            angle=pace*(.273*load-.117*smooth(.53,1,u)*(u<1?1:tipRoll)+.389*fold)
          }
        }
        tmp.copy(f).lerp(d,m.coronet/(d.y-f.y))
        D.copy(d).sub(tmp).applyAxisAngle(zAxis,angle).add(tmp).applyMatrix4(skin[id+3])
      }
      A.copy(a).applyMatrix4(skin[fore?2:0])
      const reach=a.distanceTo(b)+b.distanceTo(h),lower=h.distanceTo(d)
      const load=clamp((D.x-d.x)/H,-.42,.42)
      // In a walk the observed shoulder blade travels before the elbow.
      // Use the fitted joint track to move the socket over the loaded
      // foot and steer the cannon, leaving terrain contact authoritative.
      const reachPhase=mod(cycle-timing[i],1)*TAU
      if(riding){
        const curve=fore?horseFore:horseHind
        const reachX=readTrack(curve,gaitPhase,0,true)*.001
        const reachY=readTrack(curve,gaitPhase,1,true)*.001
        const share=pace*(foal?.819:.947)
        A.x=mix(A.x,a.x+reachX*H,share)
        A.y=mix(A.y,a.y+reachY*H-rise,share)
        A.z+=sign*H*(fore?.014:.009)*fold
      }else{
        A.x+=H*load*(fore?horse?.244:.216:.076)
        A.y+=H*pace*(fore?.018:.009)*sin(reachPhase-2.27)
        A.z+=sign*H*(fore?.01:.008)*fold
      }
      if(free>0) {
        // A ballistic torso can be well above the landing pad. Until the
        // hoof reaches it, keep the wrist within the free limb's reach.
        const span=reach+lower-H*.009,distance=D.distanceTo(A)
        if(distance>span) {
          target.subVectors(A,D).multiplyScalar(free*(distance-span)/distance)
          D.add(target)
          K.add(target)
          delta(id+3,f,K,slopeX,0,slopeZ+roll)
        }
      }
      let angle=atan2(h.x-d.x,h.y-d.y)+(fore?1.09:-.83)*fold-(fore?1.748:.991)*load
      if(riding) angle=mix(angle,readTrack(fore?horseFore:horseHind,gaitPhase,4,true)*.001,pace)
      if(cowWalk){
        // The IMU zero is midstance. A standing cow's rear cannon is
        // raked forward. Lead the measured retraction a little where
        // straightening of the arm would otherwise absorb the peak.
        const arc=readTrack(cattleCannon,gaitPhase,fore?0:1,true)*.001
        const reach=fore?.139*pulse(.602,.856,gaitPhase):.044*pulse(.498,.795,gaitPhase)
        angle=mix(angle,(fore?-.008:-.086)+arc+reach,pace)
      }
      if(arc>0)angle=mix(angle,track(fore?foreArc:hindArc,arcTime,3),arc)
      C.set(sin(angle)*lower,cos(angle)*lower,h.z-d.z).add(D)
      if(riding){
        // The elbow / stifle was visible even when the lower leg passed
        // behind its partner. Guide the carpus / hock from both ends of
        // the chain and retain the original lengths after retargeting.
        const curve=fore?horseFore:horseHind
        target.copy(b)
        target.x+=H*.001*readTrack(curve,gaitPhase,2,true)
        target.y+=H*.001*readTrack(curve,gaitPhase,3,true)-rise
        target.sub(A).setLength(a.distanceTo(b)).add(A)
        elbow(b,h,d,target,D,tmp,!fore,sign,0,false,true)
        const ready=smooth(1.039,.924,D.distanceTo(target)/(lower+h.distanceTo(b)))
        const mixIn=pace*ready*(fore?.217:.532)
        C.lerp(tmp,mixIn).sub(D).setLength(lower).add(D)
      }
      extend(A,C,D,reach,lower)
      elbow(a,b,h,A,C,B,fore,sign,.19,false,true)
      // Bound the stifle arc in the torso frame. A high knee is
      // resolved by folding the hock, rather than pulling the whole
      // thigh up to the flank. Preserve the length of the cannon.
      if(!fore&&!racingHorse&&!riding&&!cowWalk&&(drive||trotNow||mode==='walk')){
        const thigh=a.distanceTo(b),swingMax=horse?.876:pig?.912:.9
        const reachAngle=atan2(B.x-A.x,A.y-B.y)
        const angle=clamp(reachAngle,.098,swingMax)
        const limit=smooth(0,.27,abs(angle-reachAngle))
        if(limit>0){
          const z=B.z-A.z,flat=sqrt(max(0,thigh*thigh-z*z))
          target.set(flat*sin(angle),-flat*cos(angle),z).add(A)
          elbow(b,h,d,target,D,tmp,true,sign,0,false,true)
          const prepared=1-smooth(.796,.987,D.distanceTo(target)/(lower+h.distanceTo(b)))
          if(tmp.y>D.y&&prepared>0){
            C.lerp(tmp,prepared*limit*smooth(0,.116*H,tmp.y-D.y)).sub(D).setLength(lower).add(D)
            elbow(a,b,h,A,C,B,fore,sign,.19,false,true)
          }
        }
      }
      // The scapula glides under the withers. A separate, less mobile
      // hamstring volume carries the same movement into the rump.
      u.copy(a).applyMatrix4(skin[fore?2:0])
      u.lerp(A,fore?.846:.661)
      u.y+=H*(fore?.017:.01)*fold
      delta(14+i,a,u,fore?diagonal?-.337*rock:-rock:rock,fore?-bend:bend,
        pitch*.826+(fore?.55:.264)*load+(fore?0:.56*tuck))
      segment(id,a,b,A,B)
      segment(id+1,b,h,B,C)
      segment(id+2,h,d,C,D)
      contact.planted=planted
      contact.toeDown=planted||tipRoll>0&&gaitPhase<=duty
      target.copy(toes[i]).applyMatrix4(skin[id+3])
      offset(contact.toe,pose,target.x,target.y,target.z)
      offset(contact.position,pose,K.x,K.y,K.z)
    }
    return pose
  }
}
