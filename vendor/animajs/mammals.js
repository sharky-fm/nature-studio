import {Matrix4,Vector3} from 'three'
import {clamp,makeFrame,makeSurface,mod,offset,smooth,TAU} from './frame.js'
import {solver} from './joints.js'
import {footfall} from './footfall.js'
import {readTrack} from './stride-tracks.js'
import {smallMeasures} from './wildlife-gaits.js'

const {sin,cos,max,exp,round,sqrt,tanh}=Math
const vec=v=>new Vector3().fromArray(v)

// A compact, symmetric fit in millimetres. Phase zero is the forward
// extreme of the ankle, just before toe contact. Columns are ankle XYZ
// and knee XYZ relative to the pelvis (Z positive outwards). See
// docs/motion.md for the OIST baseline, exclusions and retargeting.
const mouse=[
  [8.36,.41,-1.07, 1.42,2.1,1.05],
  [5.48,-1.63,2.25, .48,.31,1.21],
  [-.57,-2.36,2.87, -.98,-1.96,.81],
  [-4.47,-1.07,1.64, -1.61,-2.01,.26],
  [-4.98,.12,-.36, -1.49,-.99,-.29],
  [-4.67,.76,-1.57, -1.07,-.57,-.81],
  [-4.09,1.11,-2.01, -.68,-.21,-1.12],
  [-2.46,1.17,-1.51, .53,-.01,-.87],
  [.94,.83,-1.29, 1.67,.97,-.53],
  [6.11,.54,-.74, 2.01,2.22,.47]
]

// Ball and hock angles fitted together with the plantar contact fixed.
// Adjacent pairs are the walking and scurrying solutions in radians.
const rockerFit=[
  [.147,.628,.083,.623],
  [.043,.715,0,.781],
  [0,.769,0,.915],
  [0,.829,0,1.09],
  [0,.938,.051,1.275],
  [.015,1.091,.161,1.465],
  [.062,1.272,.305,1.674],
  [.134,1.477,.467,1.917],
  [.222,1.705,.658,2.195],
  [.329,1.952,.905,2.477],
  [.469,2.211,1.217,2.704],
  [.658,2.465,1.491,2.827],
  [.901,2.683,1.571,2.9],
  [1.186,2.825,1.508,2.93],
  [1.437,2.873,1.288,2.93],
  [1.399,2.913,.944,2.871],
  [1.115,2.913,.533,2.617],
  [.681,2.735,.177,2.191],
  [.241,2.326,0,1.724],
  [0,1.822,0,1.301],
  [0,1.361,.096,.944],
  [.085,.995,.195,.681],
  [.186,.733,.23,.54],
  [.217,.608,.184,.522]
]

const pivot=new Vector3(),swingMatrix=new Matrix4()
const transformed=new Vector3()
// Apply the same passive rotation to adjacent links, preserving their
// common joint when the grip on the scruff takes the animal's weight.
export function suspendSmall(pose,model,amount,swing=0){
  const {skin,paws}=pose,{legs,head,tail}=model.anchors
  for(let i=0;i<6;i++) {
    const j=i<4?18+4*i:i===4?4:10
    pivot.fromArray(i<4?legs[i][0]:i===4?head:tail).applyMatrix4(skin[j])
    const a=amount*(i<2?.236:i<4?-.318:i===4?-.189:.621)+.42*swing
    swingMatrix.makeRotationZ(a)
    const c=1-cos(a),s=sin(a)
    swingMatrix.setPosition(c*pivot.x+s*pivot.y,c*pivot.y-s*pivot.x,0)
    for(let k=j;k<(i<4?j+4:i===4?10:18);k++)skin[k].premultiply(swingMatrix)
    if(i<4){
      const p=paws[i]
      p.planted=p.toeDown=false
      const d=legs[i][3]
      transformed.set(d[0],model.foot,d[2]).applyMatrix4(skin[j+3])
      offset(p.position,pose,transformed.x,transformed.y,transformed.z)
      transformed.fromArray(legs[i][4]).applyMatrix4(skin[j+3])
      offset(p.toe,pose,transformed.x,transformed.y,transformed.z)
    }
  }
  return pose
}

export function makeMammal({model,ground=makeSurface(),path,activity='walk',phase=0}={}) {
  const key=model?.key,measures=smallMeasures[key],a=model?.anchors
  if(!measures||!Number.isFinite(phase)||typeof ground?.sample!=='function')
    throw new TypeError('Expected a supported mammal, finite phase and sampled ground')
  if(path!=null&&typeof path!=='function')throw new TypeError('Expected path(seconds, outVector2)')
  if(a?.skin!==34||a.legs?.length!==4)throw new TypeError('Expected an articulated small mammal pack')
  const mole=key==='european-mole',shrew=key==='common-shrew',dormouse=key==='edible-dormouse'
  const vole=key==='common-vole',specific=mole?.38:dormouse?.81:vole?.78:shrew?.89:1
  const hips=vec(a.hips),chest=vec(a.chest),neck=vec(a.neck),head=vec(a.head)
  const spine=hips.clone().lerp(chest,.5)
  const brush=a.brush.map(vec),ears=a.ears.map(vec),eyes=a.eyes.map(vec)
  const legs=a.legs.map(l=>l.map(vec)),nose=vec(a.nose)
  const skin=Array.from({length:34},()=>new Matrix4())
  const paws=legs.map(()=>({position:new Vector3(),toe:new Vector3(),up:new Vector3(),planted:true}))
  const pose=Object.assign(makeFrame(),{phase,skin,transforms:{body:new Matrix4()},paws,rise:0})
  const pathFeet=footfall(ground,path,phase)
  const {delta,shaft}=solver(skin)
  const A=new Vector3(),B=new Vector3(),C=new Vector3(),D=new Vector3()
  const q=new Vector3(),hip=new Vector3(),rib=new Vector3(),skull=new Vector3(),mark=new Vector3()
  const u=new Vector3(),size=new Vector3(),tip=new Vector3(),trail=makeFrame()
  const H=-model.foot,mm=.001*a.scale
  const [length,step,foreDuty,hindDuty,lag,dash]=measures

  return frame=>{
    const t=frame?.seconds
    if(!Number.isFinite(t))throw new TypeError('Expected finite elapsed seconds')
    const action=frame.state==='resting'||frame.action==='Resting'?'idle':frame.gait||activity||'walk'
    const run=action==='run',dig=mole&&action==='dig',alert=action==='alert',feed=action==='forage'
    const travel=run||action==='walk',dist=run?dash:length
    const base=step*(run?.648:1),duration=frame.strideSeconds??(path?base:16/round(16/base))
    const speed=travel?dist/duration:0,laps=max(1,round(speed*16/(TAU*(dormouse?.244:.159))))
    const pace=pathFeet.start(pose,frame,t,duration,travel?dist:0,travel?speed*16/(TAU*laps):1)
    const active=travel?clamp(frame.strideWeight??(path?smooth(.0002,.024,pace):1)):0
    const unit=mod(frame.stridePhase??t/duration+phase/TAU,1),beat=TAU*unit
    const stir=sin(t*(shrew?13.49:6.14)+phase),breath=sin((mole?5.53:9.51)*t+phase)
    const hop=run?specific*.058*H*active*(1-cos(beat*2)):0
    const sway=active*specific*sin(beat-.46),wave=active*sin(beat*2-1.42)
    const work=dig?sin(t*11.713):0
    const sniff=(1-active)*(.56+.44*sin(3.21*t+phase))
    const lift=H*((mole?.022:.116)*active+.029*wave+.012*breath)
    pose.position.addScaledVector(pose.up,H+lift+hop)
    pose.rise=hop
    pose.seconds=t
    pose.state=dig?'digging':alert?'listening':feed?'foraging':!active?'resting':run?'scurrying':'walking'
    pose.action=dig?'Digging':alert?'Listening':feed?'Foraging':!active?'Resting':run?'Scurrying':'Walking'
    const pitch=(alert?.132:feed?mole||shrew?-.024:-.046:0)+.017*wave+.012*work
    hip.copy(hips);rib.copy(chest)
    hip.y+=H*(.047*wave-.037*sniff)
    rib.y+=H*(-.042*wave+.019*breath+.049*sniff-.063*work+(mole&&feed?.048:0))+pitch*(chest.x-hips.x)
    hip.z=-H*.101*sway
    rib.z=H*.063*sway
    delta(0,hips,hip,.047*sway,-.068*sway,pitch*.453)
    delta(1,spine,q.copy(hip).lerp(rib,.5),0,-.044*sway,pitch,
      size.set(1,1+.019*breath,1+.022*breath))
    delta(2,chest,rib,-.038*sway,.069*sway,pitch)
    const listen=alert?.117:0,search=sin(t*3.48+phase)+.354*sin(t*5.36+.946)
    const turn=(.047+.116*sniff+listen)*search+.027*sway
    const nod=pitch+listen-(shrew||mole?.041:.096)*feed+.061*sniff+(shrew?.055:.032)*stir-.041*work
    skull.copy(head).applyMatrix4(skin[2])
    skull.y+=H*(.021*sniff+.013*wave-(shrew||mole?.073:.109)*feed)
    delta(3,neck,q.copy(neck).applyMatrix4(skin[2]),0,turn*.56,nod*.571)
    delta(4,head,skull,.034*stir,turn,nod)
    for(let i=0;i<2;i++){
      const twitch=exp(-((mod(t+phase+i*.113,2.84)-1.12)**2)*208)*sin(38.45*t)
      const blink=1-.961*exp(-((mod(t+phase+i*.003,3.719)-.647)**2)*1546)
      const side=i?1:-1
      delta(5+i,ears[i],ears[i],side*(.131*sniff+.184*twitch),side*(.284*twitch+.511*listen),.078*stir)
        .premultiply(skin[4])
      delta(7+i,eyes[i],eyes[i],0,0,0,size.set(1,blink,1)).premultiply(skin[4])
    }
    delta(9,nose,q.copy(nose).addScaledVector(size.set(.18,.244,.065),mm*sin(46.234*t)),0,0,.048*stir)
      .premultiply(skin[4])

    for(let i=0;i<4;i++){
      const front=i<2,side=i%2?1:-1,hand=front&&mole
      const [a,b,c,d,e]=legs[i],joint=18+4*i,paw=paws[i]
      const duty=run?(front?.389:.423):front?foreDuty:hindDuty
      const b0=mod(unit-(side>0?.5:0)-(front?0:run?.477:lag),1)
      const phase=mod(b0+.026,1)
      const air=clamp((b0-duty)/(1-duty)),arc=sin(air*Math.PI)**2
      const digging=hand&&dig,digTime=t*11.713+(side>0?Math.PI:0)
      const pull=digging?smooth(.14,1,sin(digTime)):0
      const height=active*arc*(run?5.76:hand?2.75:front?3.57:4.28)*mm+pull*mm*7
      const toeOut=side*mm*((front?.922:1.886)*arc*active+8.78*pull)
      const reach=e.x+mm*(digging?6.43*cos(digTime):front?.806:-.46)
      const station=front?reach:reach+active*(a.x+(run?2.437:1.55)*mm-reach)
      const shift=!front&&run?-.052*arc:0
      pathFeet.place(paw,station,e.z,b0,duty,height,active,toeOut,smooth(duty,1,b0)+shift)
      const rocker=smooth(duty*.486,duty+.037,b0)*(1-smooth(.05,.81,air))
      const turn=run?.423:.559
      const clock=b0<duty?turn*b0/duty:turn+(1-turn)*air
      const roll=-active*(front?(hand?.293:.897)*(rocker+.289*arc):max(0,readTrack(rockerFit,clock,run?2:0,true)))-.277*pull
      pathFeet.roll(skin[joint+3],e,roll)
      D.copy(d).applyMatrix4(skin[joint+3])
      q.set(d.x,model.foot,d.z).applyMatrix4(skin[joint+3])
      offset(paw.position,pose,q.x,q.y,q.z)
      paw.planted=paw.toeDown&&Math.abs(roll)<1e-7&&!digging
      const shoulder=front?skin[2]:skin[0]
      A.copy(a).applyMatrix4(shoulder)
      A.x+=active*mm*(front?3.6:1.24)*cos(TAU*(b0+.019))
      A.z+=side*pull*mm*2.7
      // Target the measured ankle in the moving pelvis, then constrain
      // its reach against the planted metatarsal. This keeps the toes
      // stationary without forcing the hock to translate with them.
      const power=active*mm*specific*(run?1.26:1)
      C.copy(c).applyMatrix4(shoulder)
      if(front){
        C.x+=power*6.79*cos(TAU*(b0+.033))
        C.y+=power*(3.46*arc-.86*sin(TAU*b0))
        C.z+=side*power*(.77+1.079*arc)
      } else {
        C.x+=power*readTrack(mouse,phase,0,true)
        C.y+=power*readTrack(mouse,phase,1,true)
        C.z+=side*power*readTrack(mouse,phase,2,true)
      }
      const span=c.distanceTo(d)
      u.subVectors(C,D)
      // A soft reach limit preserves a continuous ankle velocity through
      // vertical, even on a short stride or a raised toe at push-off.
      const bend=u.y/span-(hand?.093:.378)
      u.y=span*((hand?.093:.378)+.5*(bend+sqrt(bend*bend+.137)))
      const extension=1+.088*tanh((u.length()/span-1)*7.94)
      if(!front&&active){
        const angle=readTrack(rockerFit,clock,run?3:1,true)
        const z=clamp(u.z,-.46*span,.46*span)
        const flat=sqrt(span*span-z*z)
        u.set(-cos(angle)*flat,sin(angle)*flat,z)
        u.add(D).lerp(C,.352)
        C.lerp(u,active)
        C.y+=.422*power*readTrack(mouse,phase,1,true)
      } else C.copy(D).addScaledVector(u.normalize(),span*extension)
      B.copy(c).applyMatrix4(shoulder)
      B.subVectors(C,B)
      mark.copy(b).applyMatrix4(shoulder)
      if(!front){
        mark.x+=power*readTrack(mouse,phase,3,true)
        mark.y+=power*readTrack(mouse,phase,4,true)
        mark.z+=side*power*readTrack(mouse,phase,5,true)
      } else {
        mark.x+=power*3.1*cos(TAU*(b0+.16))
        mark.y+=power*2.54*arc
      }
      B.x*=hand?.42:front?.516:.053
      B.y*=front?.31:.081
      B.z*=front?.474:.221
      B.add(mark)
      shaft(joint,a,b,A,B)
      shaft(joint+1,b,c,B,C)
      shaft(joint+2,c,d,C,D)
    }
    // A slight phase delay down the vertebrae lets the tip trail a
    // change of pace. Only a low, unplumed tail needs surface samples.
    tip.copy(brush[0]).applyMatrix4(skin[0])
    for(let i=0;i<8;i++){
      const f=(i+1)/8,p=brush[i],end=brush[i+1]
      q.subVectors(end,p)
      const bend=.117*active*sin(beat-.52*i)+(.079+sniff*.127)*sin(t*3.11+phase-.42*i)
      u.set(cos(bend)*q.x-sin(bend)*q.z,q.y,cos(bend)*q.z+sin(bend)*q.x)
      u.y+=mm*f*(dormouse?1.831:.482)*sin(3.42*t-.614*i)
      u.add(tip)
      if(!dormouse&&!mole&&u.y<-.46*H){
        const c=cos(pose.heading),s=sin(pose.heading)
        ground.sample(pose.uv.x+c*u.x-s*u.z,pose.uv.y+s*u.x+c*u.z,t,trail)
        const floor=q.subVectors(trail.position,pose.position).dot(pose.up)+mm*(2.52-1.32*f)
        u.y=max(floor,u.y)
      }
      shaft(10+i,p,end,tip,u)
      tip.copy(u)
    }
    return pose
  }
}
