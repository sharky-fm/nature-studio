// Terminal shoot of Pinus thunbergii. The inspected axis, sheaths,
// paired needles and scale-covered buds share the crown's draw call.
// The second byte selects tissue only on the dedicated needle UV swatch.
// Stay close to phase 94 and leave each scale fixed to its node in wind.
const { sin, cos, PI, min } = Math
const golden = 2.399963229728653
const NEEDLE = 94, SHEATH = 95, SCALE = 96, DOWN = 97, BUD = 99, DRY = 100

export function blackPineShoot({ axis, spoke, ring, join, cap, vertex, triangle,
  anchor, blade, right, length, rng, contacts, lateral }) {
  const primary = !lateral
  const size = length * (lateral ? .72 : 1)
  const main = axis(anchor, blade, right, size * (lateral ? .493 : .54), size * .0156,
    lateral ? -.113 : .051, lateral ? 1 : 0)
  const head = main.point(1)
  const upward = head.clone().sub(main.point(.875)).normalize()
  const across = main.e.clone().addScaledVector(upward,-upward.dot(main.e)).normalize()
  const around = across.clone().cross(upward).normalize()
  const seats = { e: across, f: around }
  const pick = (a,b) => a+(b-a)*rng()

  // A pair is attached at the same base, within an ashy papery sheath.
  // One flat inner face and a convex back form a half-round section.
  function pair(root, direction, azimuth, rank, age) {
    const e = spoke(main,azimuth+.5*PI)
    const f = e.clone().cross(direction).normalize()
    const sheath = size * pick(.032,.054)
    const start = root.clone().addScaledVector(direction,sheath)
    const diameter = size * pick(.00487,.00642)
    const base = ring(root,e,f,diameter*1.32,4,.04,.14,.39,0,SHEATH)
    const lip = ring(start,e,f,diameter*.958,4,.19,pick(.51,.79),.83,0,SHEATH)
    join(base,lip,4)
    const length = size * pick(.329,.481) * (1.-.109*rank**6)
    const drift = pick(-.152,.123) + .063*sin(azimuth+.62)
    const bend = pick(-.058,.173)
    const divergence = pick(.021,.127)
    const grade = pick(.071,.392)+.197*rank
    const gloss = pick(.831,1)
    const dried = primary && age < .27 && rng()<.174
    for (const sign of [-1,1]) {
      const h = length * pick(.887,1.051)
      const radius = diameter * pick(.49,.613)
      const offset = .818*radius
      const sway = sign*divergence
      const point = t => start.clone().addScaledVector(direction,h*t)
        .addScaledVector(e,sign*offset+h*(sway*t**1.32+drift*t*t))
        .addScaledVector(f,h*bend*t*t)
      const tangent = t => direction.clone().addScaledVector(f,2*bend*t)
        .addScaledVector(e,1.32*sway*t**.32+2*drift*t).normalize()
      if (primary && !dried && (rank<.59 || rng()>.43)) {
        // Intercepted powder can sit in a narrow crotch or further
        // along an individual blade. Keep the axis tangent to its seat.
        const scatter = .5+.5*sin(18.73*azimuth+sign*1.88+rank*31.2)
        const u = .133+.681*scatter
        contacts.push({center:point(u),axis:tangent(u),width:radius,basal:u<.51})
      }
      const kind = dried ? DRY : NEEDLE
      let previous
      const pieces = lateral ? 3 : 5
      const sides = lateral ? 3 : 4
      const roll = pick(-.39,.39)
      for (let j=0;j<=pieces;j++) {
        const u = .964*j/pieces
        const twist = roll*u
        const span = radius*(1.-.294*u**5)
        const tint = grade + .027*sign + .108*u
        const brightness = gloss * (.614+.323*u+.095*sin(PI*u))
        const centre = point(u)
        const t = tangent(u)
        const a = e.clone().addScaledVector(t,-e.dot(t)).normalize()
        const b = a.clone().cross(t)
        let first
        for (let k=0;k<sides;k++) {
          const angle = (2*k+.5)*PI/sides+twist
          const ex = cos(angle), ey = sin(angle), onFace = sign*ex < 0
          const outward = a.clone().multiplyScalar(ex*(onFace?1.87:1)).addScaledVector(b,ey).normalize()
          const p = centre.clone().addScaledVector(a,ex*span*(onFace ? .694 : 1.218)).addScaledVector(b,1.04*ey*span)
          const id = vertex(p,outward,tint+(onFace ? .134 : 0),brightness,6*u*u,kind)
          if (!k) first=id
        }
        if (j) join(previous,first,sides)
        previous=first
      }
      cap(previous,vertex(point(1),direction,dried ? .429 : .911,1,7,kind),sides)
    }
  }

  // Upper whorls sweep away from the cluster, lower pairs nearly at
  // right angles. Skip a few internodes to avoid a regular spiral cage.
  const pairs = lateral ? 19 : 87
  for (let k=0;k<pairs;k++) {
    const rank = (.43+k+.29*rng())/pairs
    const t = .038+.927*(1.-(1.-rank)**1.47)
    const angle = k*golden + pick(-.269,.269)
    const out = spoke(main,angle)
    const spread = pick(.918,1.639) * (1.-.377*t**2)
      + .068*sin(angle+.72) + .074*sin(3.13*angle+4.19*t)
    const direction = blade.clone().multiplyScalar(cos(spread)).addScaledVector(out,sin(spread)).normalize()
    const root = main.point(t).addScaledVector(out,main.r(t)*.684)
    pair(root,direction,angle,rank,t)
  }

  // The tip and the several lateral buds each have a solid core under
  // overlapping, outward-pointing scales. Their margins catch the sky.
  function bud(base,d,e,span,radius,count,turn) {
    const f = e.clone().cross(d).normalize()
    const r = t => radius*(.51+.552*sin(PI*t**.81))*(1.-.86*t**4)
    const rows = lateral ? 3 : 7, sides = lateral ? 5 : 8
    let prev
    for (let i=0;i<=rows;i++){
      const t=.978*i/rows
      const p=base.clone().addScaledVector(d,span*t)
      const next=ring(p,e,f,r(t),sides,turn+.17*t,.22+.47*t,.65+.3*t,0,BUD)
      if (i)join(prev,next,sides)
      prev=next
    }
    cap(prev,vertex(base.clone().addScaledVector(d,span*1.043),d,.84,1,0,SCALE),sides)
    if (lateral) return
    for (let i=0;i<count;i++) {
      const t=(i+.51*rng())/count*.828
      const a=i*golden+turn+.153*rng()
      const out=e.clone().multiplyScalar(cos(a)).addScaledVector(f,sin(a))
      const side=out.clone().cross(d)
      const w=radius*pick(.496,.684)*(1.-.61*t**2)
      const end = min(1.073,t+pick(.176,.312))
      const reach = radius*pick(.089,.24)
      const tone = .039+.731*t+.092*rng()
      const section=(x,z) => {
        const age=t+x*(end-t)
        return base.clone().addScaledVector(d,span*age)
          .addScaledVector(out,r(min(.99,age))*(.928+.171*x-.168*z*z)+reach*x*x)
          .addScaledVector(side,z*w*(1.-.47*x))
      }
      let last
      for (let j=0;j<3;j++){
        const x = j===0 ? 0 : j===1 ? .52 : .784
        let first
        for (let k=-1;k<=1;k++){
          const normal=out.clone().addScaledVector(side,k*.553).addScaledVector(d,.52*x-.211).normalize()
          const id=vertex(section(x,k),normal,tone+.223*x+(k ? .063 : 0),.462+.51*x,0,SCALE)
          if (k===-1) first=id
        }
        if (j) for (let k=0;k<2;k++){
          triangle(last+k,first+k,last+k+1)
          triangle(first+k,first+k+1,last+k+1)
        }
        last=first
      }
      const tip=section(1,0)
      const final=vertex(tip,out,tone+.308,1,0,SCALE)
      triangle(last,final,last+1)
      triangle(last+1,final,last+2)
      // A few broken fine hairs mark the pale, resinous scale tips.
      // They are sub-millimetre triangles and fall away at distance.
      const hairs = span > size*.066 ? 5 : 3
      for (let h=0;h<hairs;h++){
        const z=pick(-.927,.927), q=section(pick(.62,.91),z)
        const curl=d.clone().addScaledVector(out,pick(.24,.93)).addScaledVector(side,.316*z).normalize()
        const point=q.clone().addScaledVector(curl,radius*pick(.107,.319))
        const l=vertex(q,out,tone+.07,.79,0,DOWN)
        const b=vertex(q.addScaledVector(side,w*.068),out,tone+.135,.91,0,DOWN)
        const v=vertex(point,curl,1,1,0,DOWN)
        triangle(l,v,b)
      }
    }
  }
  const base = head.clone().addScaledVector(upward,-.016*size)
  bud(base,upward,across,size*.099,size*.0198,43,.19)
  if (lateral) return
  for(let k=0;k<6;k++){
    const a=2*PI*(k+.126*rng())/6
    const out=spoke(seats,a)
    const d=upward.clone().addScaledVector(out,pick(.29,.602)).normalize()
    const p=base.clone().addScaledVector(out,.0131*size).addScaledVector(upward,-.005*size)
    const e=out.clone().addScaledVector(d,-out.dot(d)).normalize()
    bud(p,d,e,size*pick(.043,.073),size*pick(.010,.0137),16,a)
  }
}
