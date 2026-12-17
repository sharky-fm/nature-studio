import {Matrix4,Vector2,Vector3} from 'three'
import {makeFrame,orient,offset,smooth,TAU,makeSurface} from './frame.js'
import {canSignal} from './litter.js'
import {solver} from './joints.js'

function makeBat(model,pose) {
  const anchors=model.anchors
  const {sin,cos}=Math
  const skin=pose.skin=Array.from({length:anchors.skin},()=>new Matrix4())
  const {delta}=solver(skin),v=arr=>new Vector3().fromArray(arr)
  const arms=anchors.arms.map(a=>a.map(v)),ears=anchors.ears.map(v),head=v(anchors.head),tail=v(anchors.tail)
  pose.transforms={body:new Matrix4()}
  return function bat(t,phase) {
    // At study speed the arm leads the wrist. The outer digits turn back
    // and narrow the hand during recovery. Shift each hinge by precisely
    // the same transform as the parent side of the joint.
    const beat=TAU*4.52*t+phase+0.431*sin(3.42*t)
    const recovery=Math.max(0,cos(beat-0.18))
    const stroke=sin(beat+0.17*cos(beat))
    const glide=(0.5+0.5*sin(2.894*t+phase))**9
    const amp=1-0.764*glide
    for(let i=0;i<2;i++) {
      const s=i*2-1,id=i?9:4
      const [a,b,c,d,ankle]=arms[i]
      const angle=0.139+0.697*amp*stroke-0.172*s*pose.bank
      delta(id,a,a,-s*angle,s*(0.232*recovery*amp-0.053),-0.082*cos(beat))
      delta(id+1,b,b,-s*(0.16*sin(beat-0.89)-0.25*recovery)*amp,-s*0.44*recovery*amp,
        -0.128*recovery*amp).premultiply(skin[id])
      delta(id+2,c,c,-s*(0.252*sin(beat-1.42)-0.317*recovery)*amp,-s*0.641*recovery*amp,
        0.192*cos(beat-0.41)*amp).premultiply(skin[id+1])
      delta(id+3,d,d,-s*0.148*amp*sin(beat-2.12),-s*0.179*recovery*amp,0).premultiply(skin[id+2])
      delta(id+4,ankle,ankle,-s*0.068*stroke,0.12*pose.bank,0.171*sin(beat-1.67))
    }
    delta(14,tail,tail,0,0.304*pose.bank,0.112*sin(beat-1.67))
    delta(1,head,head,-0.36*pose.bank,0.182*sin(t*3.94+phase),-0.152-0.31*pose.pitch)
    for(let i=0;i<2;i++) delta(2+i,ears[i],ears[i],0.081*cos(4.54*t+i),
      0.132*sin(t*8.14+i*2.7),0.11+0.082*sin(beat-i)).premultiply(skin[1])
    pose.state=glide>0.49?'glide':Math.abs(pose.bank)>0.26?'turn':'hawking'
    pose.action=pose.state==='glide'?'Gliding':pose.state==='turn'?'Banking':'Hunting in flight'
  }
}

function makeGnat(model,pose,midge) {
  const pivots=Object.fromEntries(model.parts.map(p=>[p.part,p.pivot]))
  const m=pose.transforms=Object.fromEntries(model.parts.map(p=>[p.part,new Matrix4().setPosition(p.pivot)]))
  const temp=new Matrix4()
  return function gnat(t,phase) {
    const beat=TAU*t*(midge?8.23:9.11)+phase
    for(const s of [-1,1]) {
      const side=s<0?'L':'R',wing='silkwing'+side,legs='legs'+side,plume='plume'+side
      m[wing].makeRotationX(-s*(0.1+0.788*Math.sin(beat))).multiply(temp.makeRotationY(s*(0.242*Math.cos(beat)-0.151)))
        .multiply(temp.makeRotationZ(0.52*Math.cos(beat))).setPosition(pivots[wing])
      m[legs].makeRotationZ(-0.287+0.124*Math.sin(5.683*t+s+phase)).multiply(temp.makeRotationX(s*0.072*Math.cos(4.02*t+s)))
        .setPosition(pivots[legs])
      m[plume].makeRotationY(s*0.201*Math.cos(4.12*t+phase)).multiply(temp.makeRotationZ(0.114*Math.sin(6.642*t+s)))
        .setPosition(pivots[plume])
    }
    m.abdomen.makeRotationZ((midge?0.087:0.32)+0.085*Math.cos(5.783*t+phase))
      .multiply(temp.makeRotationY(0.112*Math.sin(3.91*t))).setPosition(pivots.abdomen)
    pose.state='swarm'
    pose.action=midge?'Swarming':'Circling'
  }
}

function makeFlyingGlowWorm(model,pose) {
  const pivots=Object.fromEntries(model.parts.map(p=>[p.part,p.pivot]))
  const m=pose.transforms=Object.fromEntries(model.parts.map(p=>[p.part,new Matrix4().setPosition(p.pivot)]))
  const sides=[-1,1].map(s=>{
    const side=s<0?'L':'R'
    return {s,wing:'silkwing'+side,cover:'elytron'+side,legs:'legs'+side}
  })
  const tmp=new Matrix4(),extent=new Vector3(),delta=pivots.lantern.clone().sub(pivots.abdomen)
  return function signal(t,phase,input) {
    const {sin,cos}=Math
    // Slow the membrane stroke for inspection. The covers have their own
    // hinges and barely move while the flexible wings reverse direction.
    const beat=TAU*7.46*t+phase+.347*sin(3.43*t+phase)
    const stroke=sin(beat-.093*cos(beat)),fold=cos(beat)
    const open=pose.flight=input.wingOpen??1
    const coverLift=smooth(.03,.61,open),unfold=smooth(.22,.91,open)
    for(const {s,wing,cover,legs} of sides) {
      m[cover].makeRotationZ((-.658-.036*sin(t*4.31+phase+s))*coverLift)
        .multiply(tmp.makeRotationY(s*(.313+.021*stroke)*coverLift)).setPosition(pivots[cover])
      m[wing].makeRotationX((-s*(.093+.865*stroke)-.21*pose.bank)*unfold)
        .multiply(tmp.makeRotationY(s*(-1.056+(1.453+.226*fold)*unfold)))
        .multiply(tmp.makeRotationZ((.562*fold-.089*stroke)*unfold))
        .scale(extent.setScalar(.024+.976*unfold)).setPosition(pivots[wing])
      m[legs].makeRotationZ(.074+.111*cos(3.48*t+s+phase))
        .multiply(tmp.makeRotationX(s*.079*sin(3.32*t+phase))).setPosition(pivots[legs])
    }
    const raise=(.221+.081*sin(2.42*t+phase))*open
    m.abdomen.makeRotationZ(raise).multiply(tmp.makeRotationY(.066*sin(t*2.7+phase))).setPosition(pivots.abdomen)
    // A mostly continuous glow with two short, uneven interruptions.
    const cycle=t*.44+phase/TAU+.021*sin(t*2.3+phase)
    const u=cycle-Math.floor(cycle)
    const dark=smooth(.192,.225,u)*(1-smooth(.249,.282,u))+
      smooth(.779,.81,u)*(1-smooth(.825,.851,u))
    pose.glow=canSignal(input)&&open>.4?(.949+.045*sin(t*2.1+phase))*(1-dark):0
    const light=.024+.976*pose.glow
    m.lantern.makeScale(light,light,light).setPosition(delta).premultiply(m.abdomen)
    pose.state='signal'
    pose.action=open<.4?'Resting':pose.glow>.12?'Signalling in flight':'Searching in flight'
  }
}

export function makeTwilight({model,water,ground,phase=0,path}={}) {
  const surface=ground??water??makeSurface()
  const bat=model.key==='common-pipistrelle',midge=model.key==='common-midge'
  const beetle=model.key==='lesser-glow-worm'
  const pose=Object.assign(makeFrame(),{phase,flight:1,pitch:0,bank:0})
  const animate=bat?makeBat(model,pose):beetle?makeFlyingGlowWorm(model,pose):makeGnat(model,pose,midge)
  const here=new Vector2(),before=here.clone(),after=here.clone(),front=new Vector3()
  const centre=makeFrame(),frame=makeFrame()
  function curve(t,out) {
    if(path) {path(t,out);return}
    if(beetle){
      const a=phase+t*1.737+.085*Math.sin(2.62*t+phase)
      out.set(.221*Math.sin(a),.193*Math.cos(a)+.019*Math.sin(a*2.38))
      return
    }
    const a=phase+t*(bat?1.54:1.04)
    const r=bat?0.843:0.026
    out.set(r*Math.sin(a),r*(0.48*Math.sin(a*2+0.51)+0.152*Math.sin(a*2.62)))
  }
  return function sample(input) {
    const t=input.seconds
    curve(t,here);curve(t-0.008,before);curve(t+0.008,after)
    surface.sample(here.x,here.y,t,centre)
    // Keep lens-scale soil roughness out of aerial steering.
    if(!surface.center&&surface.frame) orient(frame,surface.frame.up,surface.frame.forward)
    else orient(frame,centre.up,centre.forward)
    const rise=beetle?.129+.027*Math.sin(1.54*t+phase)+.0039*Math.sin(6.11*t):bat?0.816+0.113*Math.sin(t*3.481+phase)+0.0048*Math.sin(t*28.3-1.41):
      0.082+0.0059*Math.sin(3.453*t+phase)+0.0012*Math.sin(6.142*t)
    front.copy(frame.forward).multiplyScalar(after.x-before.x).addScaledVector(frame.across,after.y-before.y)
    orient(pose,frame.up,front)
    offset(pose.position,{...frame,position:centre.position},0,rise,0)
    pose.seconds=t
    pose.pitch=input.pitch??(beetle?.087+.102*Math.cos(1.54*t+phase):bat?.187*Math.cos(3.481*t+phase):.07+.219*Math.sin(2.262*t+phase))
    pose.bank=input.bank??(beetle?.156+.083*Math.sin(2.96*t+phase):bat?.48*Math.sin(1.54*t+phase+.36):.18*Math.sin(t*3.827+phase))
    animate(t,phase,input)
    return pose
  }
}
