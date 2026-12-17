import {elbeBed,stream} from './geology.js'
import {clamp,createRockNoise,smax,smin} from './landscaping-field.js'

const ramp=(a,b,x)=>{const u=clamp((x-a)/(b-a),0,1);return u*u*(3-2*u)}
const ridge=(x,w)=>1-ramp(0,w,Math.abs(x))
const bench=(d,w,bevel)=>clamp((w-Math.abs(d))/bevel,0,1)

// Different joint sets expose the low bench and the sheltered inner face.
// Aperture, termination and lean persist through the partings in the bed.
function joints(seed,alcove) {
  const rand=stream(seed,'gohrisch','joints')
  const rows=alcove?
    [[-1.42,.09,.16,.031,2.54,.23],[-.51,-.08,-.14,.026,3.55,.29],[1.26,.24,.13,.051,2.76,.39]]:
    [[-2.37,.28,.14,.027,.88,.24],[-.86,-.25,-.17,.067,.18,.69],
      [.73,.14,.065,.039,.41,.42],[1.79,-.26,-.12,.084,.46,.91],[2.65,.17,.13,.02,1.08,.24]]
  return rows.map(([x,strike,lean,gap,toe,depth])=>({
    x:x+.24*(rand()-.5),strike:strike+.18*(rand()-.5),lean:lean+.068*(rand()-.5),
    gap:gap*(.75+.5*rand()),toe:toe+.23*(rand()-.5),depth:depth*(.87+.28*rand())
  }))
}
const across=(x,y,z,j,warp)=>x-j.x+j.strike*(z-.83)+j.lean*(y-1.14)+.071*warp
const warpAt=(noise,x,y,z)=>noise.fbm3(x*1.53+3,y*1.82,z*1.35,2)

export function elbeTraces(positions,seed,form) {
  const planes=joints(seed,form==='alcove')
  const noise=createRockNoise(seed*977+13)
  const out=new Float32Array(2*positions.length/3)
  for(let k=0,v=0;k<positions.length;k+=3,v+=2) {
    const x=positions[k],y=positions[k+1],z=positions[k+2]
    const warp=warpAt(noise,x,y,z)
    let index=0,dist=Infinity
    for(let n=0;n<planes.length;n++) {
      const d=across(x,y,z,planes[n],warp)
      if(Math.abs(d)<Math.abs(dist)){dist=d;index=n}
    }
    const j=planes[index]
    out[v]=index%2?-dist:dist
    out[v+1]=ramp(j.toe-.21,j.toe+.25,y+.11*warp)*ramp(-.25,.25,z)*(.41+5*j.gap)
  }
  return out
}

// Oblique, partly coalescing hollows. The centre coordinate of a pocket
// lies near the former face. A second generation cuts into the exposed
// rear wall. Each record describes an ellipsoid followed by its rise and
// the horizontal drift of its roof.
function recesses(seed,alcove) {
  const random=stream(seed,'gohrisch','recession')
  const main=alcove?[
    [.31,1.46,1.29,.73,.708,1.068,.36,.19],
    [.66,1.64,1.05,.466,.667,.8,.11,-.07],
    [-.62,1.12,.99,.221,.348,.394,.41,.11],
    [-.19,1.16,.36,.177,.379,.454,.16,.29],
    [.31,1.07,.31,.216,.361,.424,-.03,.08],
    [.56,1.39,.37,.16,.287,.36,.15,-.17],
    [.91,1.65,.52,.164,.34,.411,.28,-.04],
    [.43,1.97,.42,.222,.251,.436,-.23,-.06],
    [-.44,1.13,.67,.118,.24,.307,.32,.11],
    [-1.12,.87,.98,.14,.36,.48,.15,.25],
    [-.91,1.22,.93,.124,.197,.26,.39,-.07],
    [-1.41,2.42,1.21,.18,.203,.37,.36,-.16],
    [-1.13,3.07,1.18,.239,.193,.41,-.3,.12],
    [-.66,3.13,1.24,.505,.218,.49,-.27,-.11],
    [.08,3.15,1.28,.359,.176,.33,.42,.03],
    [-.15,3.68,1.44,.68,.145,.284,.1,.03],
    [-1.51,3.22,1,.172,.177,.49,.2,.11],
    [1.66,1.91,.54,.232,.55,.44,.14,.25],
    [-1.06,1.88,1.19,.137,.233,.289,.24,.163],
    [-1.28,1.29,1.14,.128,.296,.243,.15,.097],
    [-.84,1.49,1.16,.167,.238,.313,.26,.241],
    [-1.22,1.39,1.28,.238,.228,.357,.35,.21],
    [-.77,2.24,1.24,.231,.239,.36,.4,-.07],
    [-.21,2.4,1.19,.233,.177,.308,.59,.22],
    [.11,2.36,1.18,.221,.162,.178,.44,.28],
    [.07,1.71,.26,.154,.191,.331,.31,-.17],
    [.82,1.99,.56,.165,.196,.352,.32,-.17]
  ]:[
    [-.28,.743,.97,.55,.461,.731,.11,-.25],
    [-.57,.96,.54,.27,.198,.45,-.16,-.06],
    [1.43,.723,1.12,.387,.229,.44,-.18,.19],
    [-2.46,.86,1.14,.23,.12,.34,.01,.1],
    [-1.73,.95,1.16,.26,.12,.35,.17,.11],
    [2.23,.627,1.19,.41,.285,.63,.24,-.05],
    [1.26,.43,1.04,.51,.18,.51,.061,.14],
    [-1.76,.63,1.21,.513,.124,.317,-.06,-.07],
    [-2.26,1.34,1.1,.442,.09,.34,-.04,.06],
    [-2.18,.76,1.21,.273,.151,.311,.09,.11],
    [-1.34,.556,1.05,.289,.106,.347,-.16,-.06],
    [-.95,.36,.957,.178,.336,.253,.34,.22],
    [.58,.558,1.02,.191,.153,.287,.176,.143]
  ]
  return main.map(([x,y,z,rx,ry,rz,rise,lean],i)=>{
    const scale=1+(random()-.5)*(i<3?.12:.29)
    return {x:x+.113*(random()-.5),y:y+.114*(random()-.5),z,
      rx:rx*scale,ry:ry*scale,rz:rz*(.93+.14*random()),rise,lean,
      smooth:Math.min(.22,rx*.48,ry*.67),scale:Math.min(rx,ry,rz)*scale}
  })
}

function faceAt(field,x,y) {
  let z=1.94
  while(z>-.57&&field.sample(x,y,z,field.column(x,z))>0)z-=.063
  return z+.0315
}

// Each scar is a planar fracture ending against a sloping bed and a
// short joint. The opening broadens towards open air. The two fracture
// families produce stepped, angular surfaces between the softer hollows.
function scars(field,seed,alcove) {
  const rand=stream(seed,'gohrisch','spall-planes')
  const patches=alcove?[
    [-1.12,3.54,.48,.255,.164],[-.14,3.86,.68,.18,.115],[.79,3.43,.57,.44,.173],
    [1.32,2.77,.346,.64,.18],[-1.28,2.45,.42,.23,.123],[-1.18,1.77,.34,.312,.124],
    [-.51,2.15,.565,.162,.178],[.26,2.45,.393,.176,.134],[1.32,1.31,.45,.371,.12],
    [-.58,2.66,.25,.135,.156],[.71,.69,.383,.18,.124]
  ]:[
    [-2.64,1.51,.546,.14,.164],[-2.43,.96,.361,.132,.093],[-2.18,.34,.69,.14,.119],
    [-1.81,1.67,.577,.261,.195],[-1.57,1.11,.445,.13,.129],[-1.12,.87,.309,.183,.131],
    [-.66,1.62,.428,.21,.139],[.197,1.75,.508,.252,.165],[.38,1.183,.391,.126,.118],
    [1.21,1.73,.69,.234,.16],[1.49,1.284,.512,.123,.123],[2.43,1.293,.49,.141,.129],
    [2.67,.68,.43,.237,.139],[1.162,.332,.445,.127,.144]
  ]
  const result=[]
  for(const [x0,y0,rx,ry,depth] of patches) {
    const x=x0+.17*(rand()-.5),y=y0+.08*(rand()-.5),z=faceAt(field,x,y)
    if(z<.61)continue
    const strike=rand()>.5?.34:-.31
    const dip=alcove&&y<3.12?.49:.049
    result.push({x,y,z:z-depth*.84,rx,ry,rise:dip+.163*(rand()-.5),
      skew:strike+.25*(rand()-.5),slope:strike*(.43+.58*rand()),lean:.62*(rand()-.5)})
  }
  return result
}

// Broken crust occurs in short rakes. Find the first solid along each
// probe of the procedural parent, including the back of a recess. Plan
// the whole generation before cutting it so order and LOD cannot move it.
function spalls(field,seed,alcove) {
  const rand=stream(seed,'gohrisch','spalls')
  const rakes=alcove?[
    [-1.56,1.55,.65,5,.134],[-1.57,2.02,.38,4,.151],[-1.43,2.64,.45,4,.122],
    [-1.19,3.43,-.24,4,.152],[-.83,1.03,.92,3,.12],[-.54,2.16,.58,5,.133],
    [-.05,1.48,.63,4,.155],[.14,1.06,.22,4,.143],[.54,2.51,.59,3,.131],
    [.96,1.16,1.04,3,.136],[1.32,2.15,1.37,3,.096],
    [-1.52,2.42,-.49,4,.111],[-1.44,1.18,.19,2,.157],[-.65,2.67,.67,4,.151],
    [-.18,1.32,-.27,3,.16],[.09,1.78,.44,3,.164],[.27,2.07,.6,3,.18]
  ]:[
    [-2.84,.85,.063,5,.138],[-2.35,1.46,-.08,4,.092],[-1.97,.92,-.14,6,.128],
    [-1.9,.37,-.087,3,.088],[-1.27,1.22,.17,4,.123],[-.66,.78,-.31,3,.125],
    [.17,.91,.33,3,.141],[.86,1.39,.12,4,.11],[1.02,.65,.14,4,.115],
    [1.91,.92,-.04,4,.136],[2.5,1.45,.15,3,.109],
    [-2.27,1.22,-.16,3,.136],[-.34,1.05,.32,4,.111],[1.01,1.19,.16,3,.105],
    [-1.87,.76,.21,4,.119],[.77,.98,-.28,3,.134]
  ]
  const chips=[]
  for(const [x0,y0,rise,count,radius] of rakes)for(let j=0;j<count;j++) {
    const along=(j+rand()*.45)*radius*1.52
    const x=x0+along,y=y0+rise*along+(rand()-.5)*radius*1.08
    const r=radius*(.86+rand()*.68),ry=r*(.61+rand()*.56),rz=r*(1.17+.95*rand())
    const tilt=rise*.63+rand()*.72-.36
    const z=faceAt(field,x,y)
    if(z<=-.53)continue
    const center=z+rz*(alcove?.17:.28)
    chips.push({x,y,z:center,rx:r,ry,rz,rise:tilt,lean:.16,smooth:.306*r,scale:Math.min(r,ry),broken:j%3!==0})
    if(j%2===0)chips.push({x:x-.61*r,y:y+.7*ry,z:center-.14*rz,rx:.62*r,ry:.62*ry,
      rz:.73*rz,rise:-.27,lean:-.24,smooth:.32*r,scale:.55*Math.min(r,ry)})
  }
  return chips
}

function honeycomb(d,pockets,x,y,z) {
  for(const p of pockets) {
    const dy=y-p.y-(x-p.x)*p.rise
    if(Math.abs(dy)>p.ry+.42)continue
    const u=(x-p.x-dy*p.lean)/p.rx,v=dy/p.ry,w=(z-p.z)/p.rz
    const r=u*u+v*v+w*w
    // At two radii the pocket can no longer reach the zero surface,
    // even accounting for the rounding width of the junction.
    if(r>4)continue
    const radius=p.broken?Math.max(Math.abs(u),Math.abs(v),Math.abs(w),Math.abs(.79*u+.64*v),
      Math.abs(.83*w-.57*v),Math.abs(.68*u-.76*v)):Math.sqrt(r)
    const hollow=(1-radius)*p.scale
    d=smax(d,hollow,p.smooth)
  }
  return d
}

// A thin plate can have a very smooth edge and still have no support.
// Open the negative solid with an approximately 10 cm rolling probe.
// The first pass finds centres that fit inside stone. The second keeps
// the volume they cover. The same offsets and penalties in reverse make
// this an opening, so it never fills a fracture or a protected hollow.
export function weatherLattice(values,{nx,ny,nz,cell,originZ},cut) {
  const plane=nx*ny,band=cell*1.14
  const support=new Float32Array(values.length),opened=new Float32Array(values.length)
  const diagonal=Math.max(0,Math.SQRT2*cell-.097),axial=Math.max(0,cell-.097)
  const outer=Math.max(0,cell*2-.097)
  for(let k=0;k<values.length;k++)values[k]=clamp(values[k],-band,band)
  function probe(src,dst,s) {
    dst.set(src)
    for(let z=1;z<nz-1;z++)for(let y=1;y<ny-1;y++) {
      const row=z*plane+y*nx
      for(let k=row+1;k<row+nx-1;k++) {
        const a=k-nx,b=k+nx,c=k-plane,d=k+plane
        const adjacent=Math.max(s*src[k-1],s*src[k+1],s*src[a],s*src[b],s*src[c],s*src[d])
        const oblique=Math.max(s*src[a-1],s*src[a+1],s*src[b-1],s*src[b+1],
          s*src[c-1],s*src[c+1],s*src[d-1],s*src[d+1],
          s*src[c-nx],s*src[c+nx],s*src[d-nx],s*src[d+nx])
        let q=Math.max(s*src[k],adjacent-axial,oblique-diagonal)
        if(cell<.067&&z>1&&z<nz-2&&y>1&&y<ny-2&&k>row+1&&k<row+nx-2) {
          const far=Math.max(s*src[k-2],s*src[k+2],s*src[a-nx],s*src[b+nx],s*src[c-plane],s*src[d+plane])
          q=Math.max(q,far-outer)
        }
        dst[k]=s*q
      }
    }
  }
  probe(values,support,1)
  probe(support,opened,-1)
  // Keep the beds' original flat shoulders where the probe only
  // grazes a corner. Thin ribbons lose the full unsupported volume.
  for(let k=0;k<opened.length;k++){
    const delta=opened[k]-values[k]
    opened[k]=values[k]+delta*(.51+.49*ramp(.04*cell,.33*cell,delta))
  }
  // Ease the voxel-sized steps only. Apply the artificial section last
  // so its flat back and the geological surface meet in a clean rim.
  for(let z=1;z<nz-1;z++)for(let k=z*plane,end=k+plane;k<end;k++) {
    const avg=(opened[k-1]+opened[k+1]+opened[k-nx]+opened[k+nx]+opened[k-plane]+opened[k+plane])/6
    const d=opened[k]
    values[k]=d+(avg-d)*(avg>d?.41:.175)
  }
  if(cut)for(let k=0;k<4*plane;k++)values[k]=Math.max(values[k],-(originZ+Math.floor(k/plane)*cell))
}

// Spend more of a fixed triangle budget on the open pockets, without a
// view-dependent reduction. The unexposed rear still seals the volume.
export function facePriority(p) {
  const weights=new Float32Array(p.length/3)
  for(let k=0,v=0;k<p.length;k+=3,v++) {
    const front=ramp(-.74,.45,p[k+2]),exposed=ramp(-.21,.26,p[k+1])
    weights[v]=.19+front*(.34+2.42*exposed)
  }
  return weights
}

export function gohrischField(seed,noise,form) {
  const alcove=form==='alcove',planes=joints(seed,alcove),scoops=recesses(seed,alcove)
  const random=stream(seed,'gohrisch','silhouette')
  const bias=(random()-.5)*.24,tilt=(random()-.5)*.09
  const shoulder=.86+.27*random(),notch=-.89+(random()-.5)*.41
  const gap=.24+.39*random(),lean=(random()-.5)*.156
  const hollowRise=.64+.51*random(),tiltBack=.041+.12*random()
  let chips,cuts
  const field={
    rounded:true,
    // Differential retreat of thin beds leaves short planar risers.
    // Shear the section in depth, including both sides of any overhang.
    // This does not taper the layer, move the base or open the saw cut.
    dress(p) {
      for(let k=0;k<p.length;k+=3) {
        const x=p[k],y=p[k+1],z=p[k+2]
        if(z<=0||y<-.18)continue
        const h=elbeBed(x,y,z)
        const strike=x+.16*y+.12*z
        const layer=h+.025*noise.fbm2(strike*1.52,h*1.2,2)
        const strong=noise.value2(strike*2.73,layer*6.79)
        const sandstone=clamp((strong-.46)*2.8,-.52,.52)
        const face=noise.value2(strike*5.77+.34*y,layer*10.24)
        const scar=Math.abs(face-.47)
        const fault=clamp((noise.value2(strike*4.29-.6*y,layer*2.4)-.5)*3,-.5,.5)
        const shift=.083*sandstone+.062*fault+.057*(scar-.19)
        p[k+2]+=ramp(0,.64,z)*ramp(-.18,.05,y)*shift
      }
    },
    column(x,z) {
      const wash=noise.fbm2(x*.94+3,z*.79,3)
      const u=x+.19*z+.093*wash
      const outer=alcove?1.84:3.17
      const footprint=Math.max(Math.abs(x)-outer-.41,-z-1.65,z-1.86)
      const crown=alcove?4.12+bias-.114*x+tilt*z-tiltBack*z+.182*wash-
        .56*ramp(1.09,2.13,Math.abs(u-.08))-gap*.27*ridge(u-.86,.57):
        1.927+bias+.027*x+tilt*x-.06*z+.111*wash+
        .091*ridge(u+2.06,1.11)+.117*ridge(u-1.84,.69)-
        gap*.362*ridge(u-notch,.61)-.211*ramp(2.62,3.3,Math.abs(u))
      const face=alcove?1.23-.04*x+.097*Math.sin(1.91*x+.97)+.084*wash:
        1.026+.091*Math.cos(2.42*x-.22)+.074*Math.sin(x*4.38+1)+.061*wash
      const pockets=scoops.filter(p=>Math.abs(x-p.x)<p.rx*1.68+.54&&Math.abs(z-p.z)<p.rz*1.69+.38)
      const bed=elbeBed(x,0,z)
      const flakes=chips?.filter(p=>Math.abs(x-p.x)<p.rx*1.68+.13&&Math.abs(z-p.z)<p.rz*1.7+.087)
      const facets=cuts?.filter(p=>Math.abs(x-p.x)<p.rx+.46&&z>p.z-.51)
      return {crown,face,footprint,pockets,bed,wash,flakes,facets}
    },
    sample(x,y,z,c) {
      // The unbroken rear and foot enclose the rock. The only internal
      // surfaces retained are the explicit cut and a requested fracture.
      if(y>c.crown+.53||y<-.68||c.footprint>.22)
        return Math.max(c.footprint,y-c.crown,-.456-y)
      const warp=warpAt(noise,x,y,z)
      const broad=noise.fbm3(x*1.18-.7,y*1.23+1.6,z*1.13,3)
      const pore=noise.fbm3(x*4.17,y*4.62,z*4.07,2)
      const level=y+c.bed+.047*warp+.014*pore
      const X=x+.113*warp+.047*pore+lean*(y-1.42),Y=y+.128*broad+.037*pore,Z=z+.105*broad-.069*warp
      const h=level+.031*Math.sin(3.88*x+z*.91)
      const top=y-c.crown+.05*broad+.019*pore
      const back=(alcove?-1.49:-1.17)-z+.19*c.wash+.14*broad+.059*pore
      let front=c.face
      let side,d
      if(alcove) {
        // A projecting cornice, a long sloping runnel and a flared foot
        // frame the deeper chamber. The runnel only traverses the front.
        const band=Y-hollowRise*X+.119*X*X+.047*Math.sin(5.43*X+.28)
        const reach=ramp(-1.95,-1.44,x)*ramp(1.8,.46,x)
        const channel=reach*ridge(band-2.54,.305+.055*ramp(-1.5,.4,X))
        const brow=reach*ridge(band-2.93,.44)
        front+=.047*brow-.201*channel+.121*ridge(Y-3.66+.16*x,.47)
          -.206*ridge(X+.39,.69)*ridge(Y-1.78,.53)
          -.29*ridge(Y-2.54,.8)*ramp(.38,1.63,x)+.16*ridge(h-.35,.71)
          +.059*Math.sin(3.2*X+1.48*Y)+.027*Math.sin(9.4*Y+3.46*X)
        side=Math.abs(X+.104*z+.037*y)-1.81+.19*ramp(2.59,4.35,y)
          +.153*ridge(y-2.52,.71)+.082*z+.061*Math.sin(2.88*z+1.74*Y)
        const trunk=smax(side,z-front,.343)
        d=smax(smax(trunk,back,.29),top,.29)
        // A joint plane clips the sheltered side of the tor. The
        // inclined cap ends against this plane in a short diagonal.
        d=Math.max(d,.69*X+.78*z+.17*y-2.434+.025*pore,
          .27*x+.41*z+y-4.431-bias+.041*warp)
      } else {
        const cove=ridge(X+.24,.789)
        const step=ramp(-1.25,-.71,X)*ramp(1.94,1.55,X)
        const flute=level-.09*Math.sin(1.59*x)-.05*warp
        front+=.164*bench(flute-.27,.34,.157)+.097*bench(flute-1.22,.321,.132)+.139*bench(level-1.67,.219,.069)
          +.056*ridge(h-1.83,.4)-.072*ramp(1.71,2.28,level)
          -.071*bench(flute-.62,.206,.124)-.049*bench(h-.976,.237,.094)-.076*ridge(level-1.44,.158)
          -.062*ridge(level-1.642,.111)*ramp(.7,1.98,x)
          -.439*cove*ridge(level-.78,.68)-.098*step*ridge(level-.75,.39)
          +.13*Math.sin(X*1.58+y*.54)+.089*ridge(X-1.04,.53)
        side=Math.abs(X+.141*z-.047*y)-3.104+.18*ramp(.36,1.4,z)+.041*warp
        // A more resistant pair of ledges survives on opposite banks of
        // the break. Thick sandstone below rounds into a narrower shoe.
        const slab=ramp(-1.16,-1.7,X)+ramp(.44,.96,X)
        front+=slab*(.106*bench(h-1.182,.222,.116)-.072*ridge(h-.843,.302))
          +.124*bench(h-.214,.353,.176)*ramp(-.74,-1.62,X)
        d=smax(smax(side,z-front,.18),back,.243)
        d=smax(d,top,.129)
      }
      d+=(alcove?.088:.063)*broad+.052*pore+.016*noise.fbm3(x*8.9,y*10.1,z*9.41,1)
      if(z>-.96&&c.pockets.length)d=honeycomb(d,c.pockets,X,Y,Z)
      if(alcove&&x>-1.55&&x<.21&&y<2.54) {
        // The dipping roof dies into a weathered jamb. The jamb widens
        // towards its root and separates two generations of hollows.
        const rib=X+.649-.39*(Y-1.43)
        const flank=Math.abs(rib)-.196-.147*ramp(1.66,.6,Y)+.04*pore
        const limit=smax(flank,Math.abs(Y-1.344)-.91,.163)
        const face=.971+.116*Y+.067*broad+.043*pore-.164*ridge(Y-1.25,.214)
        d=smin(d,smax(limit,Math.max(z-face,.17-z),.215),.148)
      }
      if(!alcove&&z>.25) {
        // A resistant bed grows back into the parent rock. Round its
        // nose in cross section before the joints split it into blocks.
        const ledge=level-1.394+.046*Math.cos(1.6*X)+.027*broad+.059*ridge(X+.81,.63)
        const toe=level-.59-.067*Math.sin(1.57*x)-.034*X
        const raised=ledge+.186-.04*warp+.036*pore
        const depth=.794+.128*Math.sin(1.91*x+.37)+.067*broad
        const extent=1.283+.092*Math.sin(2.87*x+.5)+.118*warp+.041*pore-.586*ridge(X+.24,.694)
          -.181*ridge(X+1.83,.43)-.185*ridge(X-1.6,.41)
        const lip=smax(Math.abs(raised)-.201-.048*warp,z-extent,.096)
        d=smin(d,smax(lip,Math.max(side+.015,.48-z,top),.137),.067)
        d=smax(d,smin(.061-Math.abs(ledge),z-depth,.077),.067)
        d=smax(d,smin(.049-Math.abs(toe),z-depth-.081,.081),.062)
      }
      for(const j of planes) {
        const offset=across(x,y,z,j,warp)
        if(Math.abs(offset)>.55)continue
        const tip=y-j.toe+.2*broad
        const width=j.gap+.022*warp+.056*ramp(-.3,1.18,tip)+.045*ramp(-.35,.18,top)
        const lip=width-Math.abs(offset+.022*pore)
        const opening=smin(lip,Math.min(tip,z-.88+j.depth*shoulder-.157*broad),.074)
        d=smax(d,opening,.042)
      }
      if(alcove&&y<1.46) {
        // A broad ramp of intact stone leads up to the rear of the chamber.
        const rampEnd=smax(Math.abs(X+.43+.096*z)-1.04,Math.abs(Z-.836)-1.138+.106*X+.048*broad,.38)
        const surface=y+.413*z-.96+.085*X-.047*broad+.018*pore
        d=smin(d,smax(rampEnd,surface,.225),.157)
      }
      if(c.facets?.length&&d<.31)for(const p of c.facets) {
        const u=x-p.x+.021*pore,v=y-p.y-p.rise*u+.018*warp+.014*pore
        const w=z-p.z-p.slope*u-p.lean*v+.022*pore+.014*broad
        const edge=Math.min(p.rx-Math.abs(u+v*p.skew),p.ry-Math.abs(v),
          p.ry*1.16-Math.abs(.68*v-.73*u*p.ry/p.rx))
        d=smax(d,Math.min(w,edge+clamp(.24*w,0,.048)),.047)
      }
      if(c.flakes?.length&&d<.27)d=honeycomb(d,c.flakes,x+.046*pore,y+.044*pore+.031*warp,z+.038*broad)
      return smax(d,-.456-y,.052)
    }
  }
  cuts=scars(field,seed,alcove)
  chips=spalls(field,seed,alcove)
  return field
}
