// Basal roots live in the soil frame. The rest of the plant is allowed to
// enlarge round its own origin during a time lapse. Moving a basal root that
// way would force a new solution to the same rock at every age.
import { V, clamp, mix, smooth, develop, point } from './core.js'
import { trainMapleRoots, shell } from './stone-roots.js'

const { abs, sqrt, sin, cos, hypot, atan2, min, max } = Math
const level = () => 0

// Search along a stone's actual facets for a continuous channel that faces
// the new branch's direction. Prefer a small hollow to a sharp protrusion;
// limit the turn per step to avoid zig-zags in a narrow seam.
function descend(rock, reach, ground, base, goal, breadth, size, rng, mature) {
  const R=rock.radius
  const dx=base.x-rock.x, dy=base.y-rock.y, dz=base.z-rock.z
  const start=atan2(dz,dx), high=atan2(dy,hypot(dx,dz))
  let previous=start, curvature=0
  const path=[], n=mature?23:14, ripple=rng(0,6.28)
  const span=atan2(sin(goal-start),cos(goal-start))
  const floor=ground(rock.x+cos(goal)*R,rock.z+sin(goal)*R)
  const low=atan2(floor-rock.y-R*(mature?.145:.069),R)
  for(let i=1;i<=n;i++){
    const t=i/n, wave=sin(t*Math.PI)
    const r=size*(.087+.913*(1-t)**.88)*(1+wave*(.084*sin(t*13+ripple)+.068*cos(t*21+ripple)))
    const angle=start+span*(1-(1-t)**2.5)+breadth*wave+wave*.063*sin(13*t+ripple)
    const phi=mix(high,low,t*(.51+.49*t))+.021*wave*cos(16*t+ripple)
    const side=cos(phi), y=sin(phi)
    let best=Infinity, chosen=angle
    for(let j=-4;j<=4;j++){
      const a=angle+.029*j, x=cos(a)*side, z=sin(a)*side
      const curve=a-previous-curvature
      const cost=reach(x,y,z,0)+.0028*j*j+.36*abs(curve)*min(.72,i/9)
      if(cost<best){best=cost;chosen=a}
    }
    curvature=mix(curvature,chosen-previous,.69)
    previous=chosen
    const u=cos(chosen)*side, v=sin(chosen)*side
    const d=R*reach(u,y,v,r*.905/R)
    const px=rock.x+d*u, pz=rock.z+d*v, py=rock.y+d*y
    path.push([px,py,pz,r])
    if(py<ground(px,pz)-.035*R && i>3)break
  }
  return path
}

// The first pressure root going over the stone can put down a second foot
// on the other flank. Successive forks share positions with the parent.
// Only add these roots where an existing path has touched the upper face.
function braceRock(tree, bed, stones, reach, ground) {
  const used = new Set()
  let id=861000
  for(const rock of stones){
    const R=rock.radius
    if(R<.055)continue
    let source, at, best=-Infinity
    for(const a of bed){
      if(!a.bearing && a.parentId!==1 || used.has(a.id))continue
      for(let j=1;j<a.points.length-1;j++){
        const p=a.points[j], d=p.distanceTo(rock)/R, height=(p.y-rock.y)/R, width=a.radii[j]/R
        if(height<.27||d>1.30||width<.038||width>.55)continue
        const score=height-.65*abs(d-.89)+width*.37+.08*(a.rootKnee?1:0)
        if(score>best){best=score;source=a;at=j}
      }
    }
    if(!source)continue
    used.add(source.id)
    const rng=tree.rng(130071+source.id), p=source.points[at]
    const a=source.points[at-1], b=source.points[at+1]
    const heading=atan2(b.z-a.z,b.x-a.x)
    const side=sin(heading-atan2(p.z-rock.z,p.x-rock.x))>0?1:-1
    const startAngle=atan2(p.z-rock.z,p.x-rock.x)
    function sprout(parent,where,width,path,birth) {
      const r=tree.axis(parent,where,path,width,{kind:'root',order:0,id:id++,birth,duration:.37})
      r.extent=path.length
      r.feeder=true
      r.grip=true
      bed.push(r)
      return r
    }
    const radial=atan2(rock.z,rock.x)
    // Pick the exposed flank farthest from an existing drape.
    let facing, far=-Infinity
    for(let k=-4;k<=4;k++){
      const angle=radial+k*.29
      const tx=rock.x+cos(angle)*R, tz=rock.z+sin(angle)*R
      let gap=1.55
      for(const r of bed)for(const q of r.points){
        if(q.y-rock.y<.02*R||q.y-rock.y>.59*R)continue
        gap=min(gap,hypot(q.x-tx,q.z-tz)/R)
      }
      const score=gap-.083*abs(k)-.107*abs(sin(.5*(angle-startAngle)))
      if(score>far){far=score;facing=angle}
    }
    const size=min(.102*R,source.radii[at]*.712)
    const foot=sprout(source,at,size,descend(rock,reach,ground,p,facing,side*.117,size,rng,true),.167)
    let spin=sin(facing-startAngle)>0?1:-1
    for(const ratio of [.29,.56,.74]){
      const j=Math.floor((foot.points.length-1)*ratio)
      if(j<1 || foot.points[j].y<ground(foot.points[j].x,foot.points[j].z))continue
      const width=foot.radii[j]*rng(.36,.54)
      const sub=descend(rock,reach,ground,foot.points[j],facing+spin*rng(.35,.87),spin*.052,width,rng,false)
      sprout(foot,j,width,sub,.302+.115*ratio)
      spin=-spin
    }

    // On a broad cap a secondary runner can explore a different seam.
    // A branch from the shoulder is preferable to another parallel drape.
    // Measure available space away from the existing pressure roots.
    if(R<.18)continue
    const shoulder=foot.points[Math.floor(foot.extent*.15)]
    const avoid=atan2(shoulder.z-rock.z,shoulder.x-rock.x)
    let open=.06,slot
    for(let k=-4;k<=4;k++){
      const angle=radial+.166*k
      let clearance=1
      for(const axis of bed)for(const q of axis.points){
        const h=(q.y-rock.y)/R
        if(h<.28||h>.72)continue
        clearance=min(clearance,hypot((q.x-rock.x)/R-cos(angle),(q.z-rock.z)/R-sin(angle)))
      }
      for(const axis of bed)if(axis.feeder&&!axis.grip){
        const count=axis.points.length
        for(let j=1;j<count-1;j++){
          const u=axis.points[j], h=(u.y-rock.y)/R
          const x=u.x-rock.x,z=u.z-rock.z
          if(h<.64||h>1.13||axis.radii[j]<.025*R||hypot(x,z)>.68*R)continue
          const dir=atan2(z,x)
          const bend=abs(atan2(sin(angle-dir),cos(angle-dir)))
          if(bend>2.5)continue
          const d=u.distanceTo(rock)
          const distance=abs(d-R*reach(x/d,h*R/d,z/d,0))
          const sideRoom=1-cos(angle-avoid)
          const merit=min(.26,clearance)-.044*bend+.77*axis.radii[j]/R-.55*distance/R-.018*abs(k)+.27*sideRoom
          if(merit>open){open=merit;slot={axis,j,angle}}
        }
      }
    }
    if(slot) {
      const {axis,j,angle}=slot
      const width=min(.053*R,.79*axis.radii[j])
      const root=sprout(axis,j,width,descend(rock,reach,ground,axis.points[j],angle,.115,width,rng,true),.415)
      const m=Math.floor(root.extent*.51)
      if(m>1) {
        const r=root.radii[m]*.53
        sprout(root,m,r,descend(rock,reach,ground,root.points[m],angle+.4,.051,r,rng,false),.565)
      }
    }
  }
}

// Short overlapping arcs emerge as the local soil thins. Only the medial
// portion rises. Each narrow final segment returns underneath the bed.
function levelRoots(tree,bed,stones,ground){
  const scale=tree.meta.width/8
  const main=new Map()
  for(const root of bed){
    const primary=root.parentId===1
    if(primary)main.set(root.id,root)
    if(!primary && !main.has(root.parentId))continue
    const {points,radii}=root
    const rnd=tree.rng(root.id+31127), phase=rnd(0,6.28)
    const force=rnd(.44,1)
    if(tree.meta.id!=='maple'&& !primary)continue
    const old=tree.gardenMaple
    const maple=tree.meta.id==='maple'
    const n=points.length-1
    for(let i=1;i<=n;i++){
      const p=points[i], soil=ground(p.x,p.z), t=i/n
      if(stones.some(s=>hypot(p.x-s.x,p.z-s.z)<s.radius*1.52+1.5*radii[i]))continue
      const spread=smooth((t-(primary?.16:.05))/(primary?.22:.31))
      const edge=1-smooth((t-.59)/.32)
      const wear=.54+.32*sin(t*9.4+phase)+.19*sin(t*14+phase*1.71)
      const strength=spread*edge*(maple?(old?.59:.955):.44)
      if(!strength)continue
      const r=radii[i]*=1+strength*(primary?.21:.14)
      const bank=soil+min(.14*scale,r*(wear*force-.349))
      p.y=mix(p.y,bank,strength)
    }
  }
}

// Pull flexible wood into contact after all load-bearing roots have
// settled. The heel can bridge a small hollow, a fine tip cannot. Probe
// every nearby rock before choosing a support so that a later stone never
// attracts a strand through an earlier one.
function conform(axis,stones,reach,ground) {
  const {points,radii}=axis
  for(let j=1;j<points.length;j++){
    const p=points[j],r=radii[j]
    const earth=ground(p.x,p.z), low=earth+.26*r
    let chosen, best=Infinity, gap=0
    if(reach)for(const s of stones){
      const x=p.x-s.x,y=p.y-s.y,z=p.z-s.z,d=hypot(x,y,z),R=s.radius
      if(d>1.59*R+r||y<-.59*R||d<.17*R)continue
      const target=R*reach(x/d,y/d,z/d,.962*r/R)
      const dist=d-target
      if(dist>R*(axis.feeder?.26:.117)+.42*r||dist<-.52*r-.025*R||dist>=best)continue
      best=dist;chosen=s;gap=dist/d
    }
    if(chosen && p.y>earth-.54*r){
      const weight=axis.feeder?.972:.802
      p.lerp(chosen,gap*weight)
    }else if(p.y>low && (axis.feeder||axis.parentId!==1||j>2)) {
      const distance=hypot(p.x,p.z)
      const grip=smooth((distance-.89*radii[0])/(radii[0]*1.6+.017))
      const drop=min(p.y-low,max(1.43*r,.16*points[j].distanceTo(points[j-1])))
      p.y-=grip*drop
    }
  }
}

// A high shoulder cannot levitate between the stem and the stone.
// When a basal route starts above open ground, move the insertion down
// the flare and seat the first knee on the near face before it climbs.
function heel(axis,stones,reach,ground) {
  if(!reach||axis.parentId!==1||axis.points.length<3)return
  const [,p,next]=axis.points,r=axis.radii[1]
  for(const rock of stones) {
    const R=rock.radius
    if(next.distanceTo(rock)>R*1.34+axis.radii[2]||p.distanceTo(rock)>R*1.7+r)continue
    const h=ground(p.x,p.z)
    if(p.y<h+2*r||next.y<h+.39*R)continue
    const v=p.clone().sub(rock).normalize()
    const gap=p.distanceTo(rock)-R*reach(v.x,v.y,v.z,r/R)
    if(gap<.32*r||gap>.4*R)continue
    axis.lowered=true
    axis.at=min(1.39,axis.at)
    p.y=h+1.19*r
    const radial=p.clone().sub(rock).normalize()
    const d=R*reach(radial.x,radial.y,radial.z,.968*r/R)
    p.copy(radial).multiplyScalar(d).add(rock)
    break
  }
}

function sew(bed, trunk,stones,reach,ground){
  const map=new Map([[trunk.id,trunk]])
  for(const a of bed){
    heel(a,stones,reach,ground)
    const host=map.get(a.parentId)
    if(host){
      a.at=clamp(a.at,0,host.points.length-1)
      a.points[0].copy(point(host,a.at))
    }
    conform(a,stones,reach,ground)
    map.set(a.id,a)
  }
}

// Preserve narrow strands over exposed convex ridges. The mature bark
// can settle onto a triangular facet vertex by vertex, but on a younger
// tree its interpolated centre line can still cut across the stone.
// Resolve the missing curvature in the actual path, before timing it.
function refineContacts(axis,bed,stones,reach,ground) {
  const {points,radii}=axis
  const remap=[0]
  const samples=[points[0]],widths=[radii[0]]
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],distance=a.distanceTo(b)
    if(i>1&&(axis.parentId!==1||i===2))for(const s of stones){
      const R=s.radius
      if(distance<.056*R||b.y<ground(b.x,b.z)||a.distanceTo(s)>1.4*R||b.distanceTo(s)>1.4*R)continue
      const gap=(p,r)=>{
        const d=p.distanceTo(s)
        if(d<R*.2)return Infinity
        return d-R*reach((p.x-s.x)/d,(p.y-s.y)/d,(p.z-s.z)/d,r/R)
      }
      if(abs(gap(a,radii[i-1]))>.018*R||abs(gap(b,radii[i]))>.018*R)continue
      const count=min(12,Math.ceil(distance/(.052*R)))
      for(let j=1;j<count;j++){
        const t=j/count, p=a.clone().lerp(b,t), r=mix(radii[i-1],radii[i],t)
        const offset=gap(p,r*.971)
        if(abs(offset)<.14*R)p.lerp(s,offset/p.distanceTo(s))
        samples.push(p)
        widths.push(r)
      }
      break
    }
    remap.push(samples.length)
    samples.push(b)
    widths.push(radii[i])
  }
  if(samples.length===points.length)return
  axis.points=samples
  axis.radii=widths
  axis.extent=samples.length-1
  if(axis.ledge)axis.ledge=remap[axis.ledge]
  for(const child of bed)if(child.parentId===axis.id){
    const k=min(points.length-2,Math.floor(child.at))
    child.at=mix(remap[k],remap[k+1],child.at-k)
    child.points[0].copy(point(axis,child.at))
  }
}

// A route stores true arc distance, not a fraction of the number of
// tessellation rings. Adding a knot or more samples along a rock must not
// delay the arrival of a growing tip.
function clock(root,host,stones,reach,ground,maple){
  const n=root.points.length, arc=new Float64Array(n), correction=new Float32Array(n*3), pinned=new Float32Array(n), support=[]
  const basal=host.kind==='trunk'
  for(let j=1;j<n;j++){
    const p=root.points[j],r=root.radii[j]
    arc[j]=arc[j-1]+p.distanceTo(root.points[j-1])
    // Interpolate younger, thinner wood towards the contact normal.
    let closest=Infinity
    if(reach)for(const stone of stones){
      const R=stone.radius
      const dx=p.x-stone.x,dy=p.y-stone.y,dz=p.z-stone.z
      const d=hypot(dx,dy,dz)
      if(d>R*1.44+r||d<.16*R||dy<-.7*R)continue
      const x=dx/d,y=dy/d,z=dz/d
      const skin=R*reach(x,y,z,0), pad=R*reach(x,y,z,r/R)-skin
      const gap=d-skin
      if(abs(gap-pad)>closest||gap>2.13*r+.036*R||gap<-.18*r)continue
      closest=abs(gap-pad)
      pinned[j]=1
      support[j]=stone
      const move=-clamp(gap,0,1.37*r)
      correction.set([x*move,y*move,z*move],3*j)
    }
    if(!Number.isFinite(closest)){
      const gap=p.y-ground(p.x,p.z)
      correction[3*j+1]=-clamp(gap+.26*r,0,1.61*r)
    }
  }
  const length=max(.0001,arc[n-1])
  const leading=basal? .003+root.at*.003:arrival(host,root.at)
  // The earliest fine roots occupy free soil. Buttresses that must climb
  // immediately from the collar wait for establishment before thickening.
  const {points,radii}=root
  const uphill=basal&&pinned[1]&&points[1].y>ground(points[1].x,points[1].z)+radii[1]
  const birth=min(.96,max(root.birth,leading,uphill?.092+.013*root.at:0))
  const duration=min(.999-birth,basal?.884:root.grip?.43:.59)
  root.bed={arc,length,correction,pinned,birth,duration,basal,support,reach,ground,maple}
}

// Roots explore quickly at first. Secondary growth continues after the
// terminal has stopped, so thickness and length use independent clocks.
export function arrival(axis,index) {
  const {arc,length,birth,duration}=axis.bed
  const i=Math.floor(index),distance=mix(arc[i],arc[min(i+1,arc.length-1)],index-i)
  return birth + duration*(1-sqrt(clamp(1-distance/length)))
}

export function growAlong(axis, dev, age, x,y,z, buffer, offset) {
  const {points,radii,bed}=axis
  const {length,arc,birth,duration,basal,correction,pinned}=bed
  const fraction=clamp((dev-birth)/duration)
  const tip=length*fraction*(2-fraction)
  const start=points[0], dx=x-start.x, dy=y-start.y, dz=z-start.z
  const girth=age**.68*(.36+.64*sqrt(fraction))*smooth(fraction*21)
  const insertion=max(.003,min(length*.45,(basal?3.1:2.3)*radii[0]+.144*length))
  const taper=max(.002,length*(basal?.158:.227))
  let extent=0, last=0
  for(let j=0,i=offset;j<points.length;j++,i+=4){
    if(j && arc[j-1]<tip) {
      const f=clamp((tip-arc[j-1])/max(1e-8,arc[j]-arc[j-1]))
      extent=j-1+f
      last=j
    }
    if(j>last) {
      const k=offset+last*4
      buffer[i]=buffer[k]
      buffer[i+1]=buffer[k+1]
      buffer[i+2]=buffer[k+2]
      buffer[i+3]=0
      continue
    }
    const distance=min(arc[j],tip)
    const w=girth*mix(.13+.87*smooth((tip-distance)/taper),1,smooth((fraction-.68)/.32))
    const u=j?extent-j+1:1
    const a=points[max(0,j-1)], b=points[j], k=3*j, m=max(0,k-3)
    const base=(1-smooth(distance/insertion))*(1-mix(pinned[max(0,j-1)],pinned[j],u))
    const settle=1-w
    buffer[i]=mix(a.x,b.x,u)+dx*base+settle*mix(correction[m],correction[k],u)
    buffer[i+1]=mix(a.y,b.y,u)+dy*base+settle*mix(correction[m+1],correction[k+1],u)
    buffer[i+2]=mix(a.z,b.z,u)+dz*base+settle*mix(correction[m+2],correction[k+2],u)
    buffer[i+3]=w*smooth(u)
    // The first internode of a sapling lies just under the leaf litter.
    // Do not subtract both trunk shortening and the soil settlement from
    // its height. A little of each buttress shows until the bole widens.
    if(bed.maple&&basal&&!pinned[1]&&j<=1){
      const young=1-smooth((age-.1)/.39)
      buffer[i+3]*=1+young*(j?.72:1.22)
      if(j&&young>0){
        // Young wood forms a compact flare before lengthening outwards.
        const compact=.19*young*smooth(u)
        buffer[i]=mix(buffer[i],x,compact)
        buffer[i+2]=mix(buffer[i+2],z,compact)
        const soil=bed.ground(buffer[i],buffer[i+2])
        const pocket=.013*(1+sin(axis.id*1.92))+.006*(1+sin(axis.id*4.8))
        const crest=soil-buffer[i+3]*radii[j]*(1.06+.57*sin(axis.id*2.17))-pocket
        buffer[i+1]=mix(buffer[i+1],mix(y,crest,smooth(u)),young)
      }
    }
    // When a second internode first opens, it starts at the compact
    // shoulder above. Blend back onto the common buried course.
    if(bed.maple&&basal&&!pinned[1]&&!pinned[2]&&j===2&&u<1&&age<.49){
      const elbow=(1-smooth(arc[1]/insertion))
      const a=points[1]
      const change=1-smooth(u)
      const unloaded=1-buffer[i-1]/(1+.72*(1-smooth((age-.1)/.39)))
      buffer[i]+=change*(buffer[i-4]-a.x-elbow*dx)
      buffer[i+1]+=change*(buffer[i-3]-a.y-elbow*dy-unloaded*correction[4])
      buffer[i+2]+=change*(buffer[i-2]-a.z-elbow*dz)
    }
    // A chord between seated rings may cut through a convex facet.
    // Re-project the advancing tip on the local shell during elongation.
    if(u<1 && j>0 && bed.support[j-1]&&!bed.support[j]) {
      const soil=bed.ground(buffer[i],buffer[i+2])
      const r=buffer[i+3]*radii[j]
      buffer[i+1]-=smooth(u*32)*max(0,buffer[i+1]-soil-.52*r)
    }
    if(u<1 && j>0 && bed.support[j] && (bed.support[j]===bed.support[j-1] || (j===1&&(!basal||(axis.lowered&&u>.85))))) {
      const s=bed.support[j], R=s.radius
      const vx=buffer[i]-s.x, vy=buffer[i+1]-s.y, vz=buffer[i+2]-s.z
      const d=hypot(vx,vy,vz)
      if(d>.2*R) {
        const radius=buffer[i+3]*radii[j]
        const contact=R*bed.reach(vx/d,vy/d,vz/d,.963*radius/R)
        // Where a fork rises from the soil to a flank, advance along the
        // nearest surface first. A free chord can pass high over both.
        const floor=bed.ground(buffer[i],buffer[i+2])+.46*radius
        if(j===1 && points[0].y<bed.ground(points[0].x,points[0].z)+radii[0] && d-contact>.006) {
          const yOffset=floor-s.y
          const across=hypot(vx,vz)
          if(across>0){
            const step=smooth(u*2.16)
            const phi=mix(atan2(yOffset,across),atan2(vy,across),smooth((u-.48)/.52))
            const dx=vx*cos(phi)/across,dy=sin(phi),dz=vz*cos(phi)/across
            const dist=mix(hypot(across,yOffset),R*bed.reach(dx,dy,dz,radius/R),step)
            buffer[i]=s.x+dx*dist
            buffer[i+1]=s.y+dy*dist
            buffer[i+2]=s.z+dz*dist
            if(step<1)buffer[i+1]=min(buffer[i+1],bed.ground(buffer[i],buffer[i+2])+.36*radius)
            continue
          }
        }
        const t=contact/d
        buffer[i]=s.x+t*vx
        buffer[i+1]=s.y+t*vy
        buffer[i+2]=s.z+t*vz
      }
    }
  }
  return extent
}

export function planBed(model, options) {
  if(model.lod===2||model.biome)return
  // Aerial banyan props have a separate clock. Only transfer basal axes.
  const trunk=model.axes.find(a=>a.kind==='trunk'&&!a.parentId)
  if(!trunk)return
  const ids=new Set([trunk.id]), nodes=[]
  model.axes=model.axes.filter(a=>{
    if(a.kind!=='root'||!ids.has(a.parentId))return true
    ids.add(a.id)
    nodes.push(a)
    return false
  })
  if(!nodes.length)return
  const clone={...trunk,points:trunk.points.map(p=>p.clone()),radii:trunk.radii.slice()}
  const adult=Object.assign(Object.create(Object.getPrototypeOf(model)),model,{axes:[clone,...nodes],age:1,development:1})
  const ground=options.rootGround||options.ground||level
  const site={...options,ground}
  const bed=develop(adult,site).branches.filter(a=>a.kind==='root')
  const stones=options.obstacles||[]
  const reach=stones.length&&options.obstacleGeometry?.attributes?.position?shell(options.obstacleGeometry):null
  if(model.meta.id==='maple'&&reach)trainMapleRoots(adult,bed,site)
  levelRoots(adult,bed,stones,ground)
  if(reach)braceRock(adult,bed,stones,reach,ground)
  sew(bed,clone,stones,reach,ground)
  const index=new Map([[clone.id,clone]])
  for(const axis of bed){
    if(reach&&model.meta.id==='maple')refineContacts(axis,bed,stones,reach,ground)
    clock(axis,index.get(axis.parentId),stones,reach,ground,model.meta.id==='maple')
    index.set(axis.id,axis)
  }
  return {bed,trunk:clone}
}

export function attachBed(model,plan,branches) {
  if(!plan)return
  const {age,development}=model
  if(age===1){branches.push(...plan.bed);return}
  const map=new Map(branches.filter(a=>a.kind==='trunk').map(b=>[b.id,b]))
  const cache=new Float64Array(4*max(...plan.bed.map(a=>a.points.length)))
  const start=new V()
  for(const axis of plan.bed){
    const parent=map.get(axis.parentId)
    if(!parent||development<=axis.bed.birth)continue
    const at=axis.at*(axis.bed.basal?.63+.37*smooth(age/.37):1)
    if(at>parent.extent+1e-7)continue
    const a=min(parent.points.length-2, Math.floor(at))
    const weight=clamp((at-a)/(min(parent.extent,a+1)-a||1))
    start.lerpVectors(parent.points[a],parent.points[a+1],weight)
    const extent=growAlong(axis,development,age,start.x,start.y,start.z,cache,0)
    if(extent<.005)continue
    const live={...axis,extent,at,points:[],radii:[]}
    for(let j=0;j<=Math.ceil(extent);j++){
      live.points.push(new V().fromArray(cache,4*j))
      live.radii.push(max(1e-7,axis.radii[j]*cache[4*j+3]))
    }
    if(live.ledge>=live.points.length-1)live.ledge=undefined
    branches.push(live)
    map.set(live.id,live)
  }
}

