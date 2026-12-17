// Sample a connected secondary system from the planted tree's basal routes.
// A route is a mature path. Time advances in distance along it and each
// child inherits the actual arrival at its insertion, including on a rock.
import * as T from 'three'
import {random, clamp, smooth, mix, ESTABLISHMENT, V} from './core.js'
import {arrival} from './foot.js'
const {sin, cos, atan2, PI, sqrt, max, min, hypot} = Math

export function rootScale(tree) {
  const axes=tree.rootPlan?.bed.filter(a=>a.bed.basal)||[]
  return axes.length ? axes.reduce((n,a)=>n+a.bed.length,0)/(1.56*axes.length) : 1
}

export function subsoil(tree,ground,moisture,stones) {
  const axes=[], size=rootScale(tree), exponent=ESTABLISHMENT[tree.species]
  let vertices=0
  const rnd=random(tree.seed ^ 0xd9654 ^ (tree.species==='maple'?0:tree.meta.years*277))
  const wet=clamp(moisture??.7)
  const sink=({willow:.71,sequoia:.61,dragon:.79,pine:1.22})[tree.species]||1
  function extend(host,index,angle,slope,length,r,order) {
    const parent=host.points[index], points=[parent], radii=[r]
    const born=host.embryo?.002:host.bed?arrival(host,index):host.born+host.span*(1-sqrt(1-index/host.steps))
    const steps=[25,12,7,5][order], sides=[10,7,5,4][order]
    const span=host.embryo?.25:min(.999-born,rnd(.28,.63)/(1+order*.23))
    if(span<=0)return
    const step=length/steps, phase=rnd(0,PI*2)
    let bearing=angle, tilt=slope, turn=0
    for(let j=1;j<=steps;j++){
      const t=j/steps, last=points[j-1]
      turn=turn*.64+rnd(-.185,.185)
      bearing+=turn+.059*sin(17*t+phase)
      tilt=mix(tilt,slope*(1-.53*t),.27)+rnd(-.21,.21)
      const p=new V(cos(bearing)*cos(tilt),-sin(tilt),sin(bearing)*cos(tilt)).multiplyScalar(step*rnd(.74,1.22)).add(last)
      const radius=r*(.062+.938*(1-t)**1.14)*(1+.108*sin(23*t+phase)+rnd(-.078,.078))
      p.y=min(p.y,ground(p.x,p.z)-radius-size*.026)
      // Slide along the buried flank, preserving a downward component.
      for(const stone of stones) {
        const d=p.distanceTo(stone), bound=stone.radius*.91+radius
        if(d<bound) {
          p.sub(stone)
          p.y=min(p.y,-.16*bound)
          p.setLength(bound).add(stone)
        }
      }
      points.push(p)
      radii.push(radius)
    }
    const axis={host,index,points,radii,born,span,steps,sides,order,offset:vertices,
      coords:new Float32Array(3*(steps+1)),widths:new Float32Array(steps+1)}
    vertices+=sides*(steps+1)
    axes.push(axis)
    if(order===3)return
    let side=rnd()>.5?1:-1
    for(let k=2;k<steps-1;k+=1+Math.floor(rnd(0,order?3:4))) {
      if(rnd()>.73+wet*.26)continue
      const a=points[k-1],b=points[k+1]
      const az=atan2(b.z-a.z,b.x-a.x)+side*rnd(.61,1.77)
      const vertical=order===0 && slope<.55 && rnd()<.26
      const extent=length*rnd(.22,.5)*(1-.43*k/steps)
      const thickness=min(radii[k]*.79,max(.00135*size,radii[k]*rnd(.29,.57)))
      extend(axis,k,az,vertical?rnd(.86,1.49):rnd(-.37,.76),extent,thickness,order+1)
      side*=-1
    }
  }
  for(const host of tree.rootPlan.bed){
    if(!host.bed.basal&&!host.grip)continue
    const n=host.points.length-1
    for(const [portion,deep] of host.grip?[[.89,false]]:[[rnd(.12,.28),true],[rnd(.31,.52),false],[rnd(.59,.88),rnd()<.52]]){
      let k=max(1,Math.round(portion*n))
      while(k<n && host.points[k].y>ground(host.points[k].x,host.points[k].z)+.94*host.radii[k])k++
      const p=host.points[k]
      if(p.y>ground(p.x,p.z)+host.radii[k])continue
      const angle=atan2(p.z,p.x)+rnd(-1.3,1.3)
      const slope=deep?rnd(.93,1.47):rnd(.08,.41)
      const length=size*rnd(.79,1.57)*(deep?sink*(1.18-.34*wet):1.34)
      extend(host,k,angle,slope,length,min(host.radii[k]*.78,size*rnd(.033,.055)),host.grip?1:0)
    }
  }

  // The radicle starts at the moving base of the stem. Side roots
  // anchored to the older buttresses follow once those axes arrive.
  const stem=tree.branches.find(a=>a.id===tree.rootPlan.trunk.id)
  const embryo={...tree.rootPlan.trunk,embryo:true}
  extend(embryo,0,rnd(-PI,PI),1.47,size*.88*sink,.061*size,0)

  const geometry=new T.BufferGeometry(), faces=[]
  const position=new T.BufferAttribute(new Float32Array(3*vertices),3).setUsage(T.DynamicDrawUsage)
  const normal=new T.BufferAttribute(new Float32Array(3*vertices),3)
  const radius=new T.BufferAttribute(new Float32Array(vertices),1).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('radius',radius)
  const fibre=new T.BufferAttribute(new Float32Array(3*vertices),3)
  const across=new V(), side=new V(), tangent=new V()
  for(const {points,sides,steps,offset,order,host,index} of axes) {
    across.set(1,1,0).normalize()
    const tone=rnd(.68,1.19)
    for(let j=0;j<=steps;j++) {
      tangent.subVectors(points[min(j+1,steps)],points[max(j-1,0)]).normalize()
      side.crossVectors(tangent,across).normalize()
      across.crossVectors(side,tangent).normalize()
      // Keep ambient shade local to the fork where the parent blocks light.
      // Bake into the fibre tone so the pattern follows an expanding root.
      const reach=host.radii[index]*3.8+.012*size
      const crotch=.51+.49*smooth(points[j].distanceTo(points[0])/reach)
      let flank=1
      for(const rock of stones) {
        const gap=points[j].distanceTo(rock)/rock.radius
        flank=min(flank,.46+.54*smooth((gap-.91)/.31))
      }
      for(let h=0;h<sides;h++){
        const v=offset+j*sides+h, a=2*PI*h/sides
        normal.setXYZ(v,across.x*cos(a)+side.x*sin(a),across.y*cos(a)+side.y*sin(a),across.z*cos(a)+side.z*sin(a))
        fibre.setXYZ(v,tone*crotch*flank*(.86+.14*sin(a*3)),order/3,j/steps)
        if(j){
          const b=v+(h+1===sides?1-sides:1)
          faces.push(v-sides,b-sides,v,v,b-sides,b)
        }
      }
    }
  }
  geometry.setAttribute('position',position)
  geometry.setAttribute('normal',normal)
  geometry.setAttribute('fibre',fibre)
  geometry.setIndex(faces)
  const fixed=new Map(tree.branches.filter(a=>a.bed).map(a=>[a.id,a]))
  let age,active=0
  function grow(next,rig){
    if(age===next)return false
    age=next
    const dev=age**exponent, path=rig?.uniforms.tlGrowthPath.value.image.data
    const pos=position.array, norm=normal.array
    radius.array.fill(0)
    pos.fill(0)
    active=0
    for(const a of axes){
      const {host,index,born,span,steps,sides,offset,points,radii,coords,widths}=a
      a.live=dev>born
      if(!a.live)continue
      const start=points[0]
      let x,y,z,w
      if(host.bed||host.embryo) {
        if(rig) {
          const i=rig.address(host.embryo?stem.points[0]:start)*4
          x=path[i];y=path[i+1];z=path[i+2];w=path[i+3]
        } else {
          const h=host.embryo?stem:fixed.get(host.id)
          if(!h||h.extent<index){a.live=false;continue}
          const p=h.points[index]
          x=p.x;y=p.y;z=p.z;w=h.radii[index]/host.radii[index]
        }
      } else {
        if(!host.live){a.live=false;continue}
        x=host.coords[3*index];y=host.coords[3*index+1];z=host.coords[3*index+2]
        w=host.widths[index]/host.radii[index]
      }
      const f=clamp((dev-born)/span), extent=f*(2-f)*steps
      const width=min(w,age**.61*sqrt(f)*smooth(f*18))
      if(width>0)active++
      for(let j=0;j<=steps;j++){
        const t=min(j,extent), i=Math.floor(t), b=points[min(steps,i+1)], p=points[i]
        const attach=1-smooth(t/3)
        const cx=coords[3*j]=mix(p.x,b.x,t-i)+(x-start.x)*attach
        const cy=coords[3*j+1]=mix(p.y,b.y,t-i)+(y-start.y)*attach
        const cz=coords[3*j+2]=mix(p.z,b.z,t-i)+(z-start.z)*attach
        // Keep the insertion ring inside its host and close the distal tip.
        const taper=j===0?.45:j===steps?0:1
        const r=widths[j]=radii[j]*width*smooth((extent-j+1)/2)*taper
        const begin=(offset+j*sides)*3
        radius.array.fill(r,begin/3,begin/3+sides)
        for(let v=begin;v<begin+3*sides;v+=3){
          pos[v]=cx+r*norm[v]
          pos[v+1]=cy+r*norm[v+1]
          pos[v+2]=cz+r*norm[v+2]
        }
      }
    }
    position.needsUpdate=radius.needsUpdate=true
    geometry.setDrawRange(0,active?faces.length:0)
    return true
  }
  return {axes,geometry,grow,size,get active(){return active}}
}
