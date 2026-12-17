import { Matrix4, Vector2, Vector3 } from 'three'
import { animalSpecies } from './animals.js'
import { makeFrame, orient, offset, smooth, TAU } from './frame.js'
import { makeBirdSupport } from './bird-support.js'
import { gamebirdKeys, yardSwimmers, makeGamebird } from './gamebirds.js'

export function makeBird(options={}) {
  const {model,ground,water,bed,perch,path,phase=0,wingControl}=options
  let {activity}=options
  if(gamebirdKeys.has(model?.key)||yardSwimmers.has(model?.key)&&['ground','walk','alert','forage'].includes(activity))
    return makeGamebird(options)
  const entry=animalSpecies[model.key], profile=entry.profile
  activity=activity??entry.activity
  const flight=activity==='flight', branch=activity==='perch', swim=activity==='swim', wade=activity==='wade'
  if (!flight&&activity!==entry.habitat) throw new RangeError('Unsupported bird activity')
  if (path!=null&&typeof path!=='function') throw new TypeError('Expected path(seconds, outVector2)')
  const surface=swim||wade?water:ground
  if (branch?typeof perch!=='function':typeof surface?.sample!=='function') {
    throw new TypeError('Expected '+(branch?'perch':swim||wade?'water':'ground')+' for '+activity)
  }
  if(wade&&bed!=null&&typeof bed.sample!=='function') throw new TypeError('Expected bed surface for wade')
  const support=activity==='ground'?ground:wade?bed:null
  const plant=support?makeBirdSupport(model,support):null
  const {length:L,span:S,beat,key}=entry
  const flyHigh=['kite','soar','stork','crane','gull'].includes(profile)
  const heavy=['swan','goose','crane','heron','stork','cormorant'].includes(profile)
  const quick=['swift','swallow','martin','tern','kingfisher'].includes(profile)
  const owl=profile==='owl', swan=!!model.anchors.airHead
  const {width:[az,ay],head:headAt,feet:hipAt}=model.anchors
  const base=makeFrame(),heading=new Vector3(),uv=new Vector2(),before=new Vector2(),after=new Vector2()
  const head=new Vector3().fromArray(headAt),hip=new Vector3().fromArray(hipAt)
  const airHead=swan?new Vector3().fromArray(model.anchors.airHead):null
  const neck=model.parts.find(p=>p.part==='neck')?.pivot
  const movement=new Matrix4(),temp=new Matrix4(),v=new Vector3()
  const transforms={}
  for(const p of model.parts) transforms[p.part]=new Matrix4().setPosition(p.pivot)
  const pose={...makeFrame(),phase,flight:flight?1:0,bank:0,pitch:0,seconds:0,transforms,
    state:activity,action:flight?'Flying':branch?'Perched':swim?'Swimming':wade?'Wading':'Standing',uv}
  const wings=[]
  if(swan) transforms[flight?'neck':'neckAir']=null
  if(swan&&flight) transforms.body=null
  const tucked=model.anchors.tuckedHead
  if(tucked) transforms[flight?'neck':'tuckedNeck']=null
  if (flight) transforms.mantle=null
  for (const [s,id] of [[-1,'L'],[1,'R']]) {
    const arm='arm'+id, hand='hand'+id
    const shoulder=model.parts.find(p=>p.part===arm).pivot
    const wrist=model.parts.find(p=>p.part===hand).pivot
    if (flight) wings.push({s,shoulder,delta:wrist.clone().sub(shoulder),arm:transforms[arm],hand:transforms[hand]})
    else transforms[arm]=transforms[hand]=null
  }
  const legs=swim&&!model.anchors.webbed?null:[new Matrix4(),new Matrix4()]
  const trailing=!!transforms.trailing&&flight
  if(transforms.trailing) transforms.trailing=trailing?legs:null
  transforms.feet=trailing?null:legs
  const tail=model.parts.find(p=>p.part==='tail').pivot
  const hz=beat*TAU
  const glide=flyHigh?0.98:quick?0.82:owl||profile==='falcon'?0.63:0.21
  const patrolRadius=Math.min(3.12,0.63+S*2.15)
  const speed=TAU/(quick?3.29:flyHigh?7.34:4.65+L)
  const sweep=quick?0.29:flyHigh?0.044:0.12
  const cycle=profile==='wagtail'?5.72:Math.max(1.42,3.8-1.6*L)

  function soaring(t,wind) {
    const a=t*speed+phase, c=Math.cos(a), s=Math.sin(a)
    const r=patrolRadius
    let dx=c,dz=0.71*s
    if (path) {
      path(t,uv)
      path(t-0.007,before)
      path(t+0.007,after)
      if(!Number.isFinite(uv.x+uv.y+before.x+before.y+after.x+after.y))
        throw new RangeError('Bird path must return finite metre coordinates')
      dx=after.x-before.x
      dz=after.y-before.y
    } else uv.set(r*s,-0.71*r*c)
    surface.sample(uv.x,uv.y,t,base)
    const pause=wingControl?.glide??glide*smooth(-0.15,0.55,Math.sin(2.1*a+phase))
    const turn=Math.cos(a*2+phase)
    const stroke=wingControl?.stroke??(hz*t+phase)
    const height=(quick?0.36:0.41+S*0.68)+S*(0.104*Math.sin(2*a)+0.015*Math.sin(stroke-1.2)*(1-pause))
    offset(pose.position,base,0,height,0)
    if(wind) pose.position.addScaledVector(wind,Math.min(L*0.061,0.023)*turn)
    heading.copy(base.forward).multiplyScalar(dx).addScaledVector(base.across,dz)
    orient(pose,base.up,heading)
    pose.bank=-0.16-0.145*(1-turn)+(quick?0.083:0)*Math.sin(3*a)
    pose.pitch=0.088*Math.cos(2*a)-0.073
    pose.action=pause>0.71?'Gliding':turn< -0.54?'Banking':'Flying'
    for(const {s,arm,hand,shoulder,delta} of wings) {
      const recovery=Math.max(0,Math.cos(stroke))
      const beat=(1-pause)*(wingControl?.power??1)*Math.sin(stroke+0.102*Math.cos(stroke))
      const angle=0.108+(quick?0.52:heavy?0.575:flyHigh?0.43:0.72)*beat+0.089*pause+(wingControl?.lift??0)
      arm.makeRotationX(-s*angle).multiply(temp.makeRotationY(s*(0.068*beat-0.033)))
        .multiply(temp.makeRotationZ(-0.087*Math.cos(stroke)*(1-pause))).setPosition(shoulder)
      // Rotate the forearm about the already transformed wrist.
      v.copy(delta).applyMatrix4(arm)
      const flex=(1-pause)*((heavy?0.24:0.158)*Math.sin(stroke-0.94)-0.191*recovery-0.076)+0.043*Math.sin(t*2.21+phase)*pause
      hand.copy(arm).multiply(temp.makeRotationX(-s*flex))
        .multiply(temp.makeRotationY(-s*sweep*(0.24+0.76*(1-pause)*Math.max(0,Math.cos(stroke)))))
        .multiply(temp.makeRotationZ((1-pause)*(0.053+0.156*recovery)))
        .setPosition(v)
    }
  }

  function settled(frame,t) {
    const a=t*(swim?0.61:0.7)+phase
    if (branch) {
      const socket=perch(frame)
      if(!socket) return false
      orient(pose,socket.up,socket.forward)
      offset(pose.position,socket,-hip.x,-model.foot,0)
    } else {
      const r=swim?Math.min(0.94,L*1.52):wade?0.39:Math.min(L,0.39)
      uv.set(Math.sin(a)*r,-0.49*r*Math.cos(a))
      const site=support||surface
      site.sample(uv.x,uv.y,t,base)
      heading.copy(base.forward).multiplyScalar(Math.cos(a)).addScaledVector(base.across,0.49*Math.sin(a))
      orient(pose,base.up,heading)
      const y=swim?ay*((swan?0.224:0.285)+0.029*Math.sin(t*3.71+phase)): -model.foot*(wade&&!bed?0.797:1)
      offset(pose.position,base,0,y,0)
    }
    const inspect=Math.cos(t*1.34+phase)
    pose.action=branch?(inspect>0.36?'Looking around':'Perched'):swim?(inspect< -0.7?'Dabbling':'Swimming'):
      wade?'Wading':'Walking'
    pose.pitch=swim?0.027*Math.sin(t*3.21+phase)-0.16*smooth(0.7,1,-inspect):0
    return true
  }
  return frame=>{
    const t=pose.seconds=frame.seconds
    if(!Number.isFinite(t)) throw new TypeError('Expected finite elapsed seconds')
    if (flight) soaring(t,frame.wind)
    else if (!settled(frame,t)) return null
    const sway=Math.sin(t*2.49+phase)
    const look=(owl?0.443:0.237)*Math.sin(t*1.29+phase+0.66*sway)
    const dip=swim?smooth(0.68,1,-Math.cos(t*1.34+phase)):0
    const nod=(branch?0.116*Math.cos(t*4.25+phase):0.066*Math.cos(t*cycle+phase))+(wingControl?.nod??0)
    if(swan) {
      const show=swim?smooth(0.33,0.96,Math.sin(t*0.571+phase-1.22)):0
      const turn=0.081*Math.sin(t*1.14+phase)*Number(swim)
      const lean=0.041-0.079*sway+0.346*dip*(1-show)
      movement.identity()
      // Bring the poll slightly back and the shoulders up during display.
      if(swim) {
        movement.elements[4]=lean-show*0.152
        movement.elements[5]=1-0.106*show-0.06*dip
        movement.elements[6]=turn
        transforms.mantle.makeScale(1-0.078*show,1+0.436*show,1+0.127*show)
        if (show>0.37) pose.action='Arching wings'
      }
      if(flight) v.copy(airHead)
      else {
        transforms.neck.copy(movement).setPosition(neck)
        v.subVectors(head,neck).applyMatrix4(movement).add(neck)
      }
      transforms.head.makeRotationY(look*(flight?0.16:1.26)).multiply(temp.makeRotationZ(
        flight?nod*0.44+0.129:nod-0.306-0.184*show-0.376*dip*(1-show))).setPosition(v)
    } else if(tucked&&flight){
      v.fromArray(tucked)
    } else if(neck) {
      const extend=flight?(['goose','crane','stork','grebe','cormorant'].includes(profile)?-1.071:-0.47):
        swim?-0.14+0.08*sway-0.63*dip:0.032*sway
      movement.makeRotationZ(extend)
      transforms.neck.copy(movement).setPosition(neck)
      v.subVectors(head,neck).applyMatrix4(movement).add(neck)
    } else {
      v.copy(head)
      if(flight&&!owl){
        v.y-=ay*(quick?0.54:0.368)
        v.x+=ay*0.146
      }
    }
    if(!swan) transforms.head.makeRotationY(flight?look*0.16:look).multiply(temp.makeRotationZ(nod-dip*0.56)).setPosition(v)
    const cock=profile==='wren'?-0.92:profile==='wagtail'?-0.1+0.204*Math.sin(10.21*t+phase):swim&&!swan?-0.137:0.137
    transforms.tail.makeRotationY(0.09*sway).multiply(temp.makeRotationZ(flight?-pose.pitch:cock+0.049*sway)).setPosition(tail)
    if(flight) transforms.tail.multiply(temp.makeScale(1,1,1.08+0.32*glide+0.63*(wingControl?.lift??0)))
    if (legs) for(let j=0;j<2;j++) {
      const sign=j*2-1,theta=t*cycle+phase+j*Math.PI
      if(trailing) {
        legs[j].makeRotationZ(0.025+0.016*Math.sin(theta)).setPosition(hip.x,hip.y,sign*az*0.305)
        continue
      }
      if(model.anchors.webbed) {
        const kick=0.5+0.5*Math.sin(theta*1.37-sign*0.7)
        legs[j].makeRotationZ(flight?-1.421+0.022*Math.sin(theta):-0.08-kick*1.21)
          .multiply(temp.makeScale(1,flight?0.927:1,flight?0.441:0.354+0.646*kick))
          .setPosition(hip.x-(flight?az*0.714:0),hip.y+az*(flight?0.062:0),sign*az*0.364)
        continue
      }
      const lift=flight||branch?0:Math.max(0,Math.sin(theta))
      const gait=flight?entry.habitat==='wade'?-1.31:-1.42:branch?0:(wade?0.106:0.29)*Math.cos(theta)
      const height=flight?1:(1-0.204*lift)/Math.cos(gait)
      legs[j].makeRotationZ(gait).multiply(temp.makeScale(1,height,1))
        .setPosition(hip.x,hip.y,sign*az*0.356)
    }
    if(plant) plant(pose,t,base)
    return pose
  }
}
