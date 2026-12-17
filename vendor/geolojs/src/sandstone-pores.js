import {stream} from './geology.js'

// A periodic 0.72 m patch. The cavities are negative relief in a continuous
// sand matrix. Larger losses expose fresh quartz around a broken rim.
// Linear RG stores the tangent normal, B the relief and A the surviving rim.
export function sandstonePores(size=512,seed=217) {
  if(!Number.isInteger(size)||size<64||size>2048)throw RangeError('Choose a pore tile size from 64 to 2048')
  const rand=stream(seed,'sandstone','granular-disintegration')
  const byte=v=>Math.min(255,Math.max(0,Math.round(v*255)))
  const n=size*size,relief=new Float32Array(n),rim=new Float32Array(n)
  const data=new Uint8Array(n*4)
  const mm=size/720
  const lattice=Float32Array.from({length:128*128},()=>rand()-.5)
  function noise(x,y,period) {
    const a=Math.floor(x),b=Math.floor(y),mask=period-1
    const u=x-a,v=y-b,i=a&mask,j=(a+1)&mask,s=(b&mask)*128,t=((b+1)&mask)*128
    return ((1-u)*lattice[s+i]+u*lattice[s+j])*(1-v)+((1-u)*lattice[t+i]+u*lattice[t+j])*v
  }
  for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
    const u=x/size,v=y/size
    const grit=rand()-.5
    relief[x+size*y]=.077*noise(32*u,32*v,32)+.157*noise(128*u,128*v,128)+.136*grit
  }
  function pit(cx,cy,radius,aspect,angle,depth) {
    const r=radius*mm
    if(r<.47)return
    const cr=Math.cos(angle)/r,sr=Math.sin(angle)/r,m=Math.ceil(r*1.52)
    const ix=Math.floor(cx),iy=Math.floor(cy)
    for(let y=iy-m;y<=iy+m;y++)for(let x=ix-m;x<=ix+m;x++) {
      const px=x-cx,py=y-cy
      const u=px*cr+py*sr,v=(py*cr-px*sr)/aspect
      const d=u*u+v*v
      if(d>2.18)continue
      const k=(x+size)%size+((y+size)%size)*size
      const a=d+.37*noise(x*32/size,y*32/size,32)+.39*noise(x*128/size,y*128/size,128)+.49*relief[k]
      if(a>1.43)continue
      const edge=Math.max(0,1-Math.abs(a-1.024)*3.2)
      const floor=Math.min(1,Math.max(0,1-a))
      relief[k]+=depth*(.12*edge-floor*(1.54-.54*floor))
      rim[k]=Math.max(rim[k],edge)
    }
  }
  // Daughter pits break the rims of a few large cavities. A separate
  // population of pinholes fills the gaps without a regular cellular grid.
  for(let j=0;j<54;j++) {
    const x=rand()*size,y=rand()*size,r=7+rand()**1.7*16,angle=(rand()-.5)*1.36
    pit(x,y,r,.52+.37*rand(),angle,.24+.19*rand())
    for(let k=0;k<8;k++){
      const a=rand()*6.2832,d=r*mm*(.71+rand())
      pit(x+Math.cos(a)*d,y+Math.sin(a)*d*.74,1.1+rand()**2*r*.51,.51+rand()*.41,a,.11+rand()*.24)
    }
  }
  for(let i=0;i<4200;i++) {
    const x=rand()*size,y=rand()*size
    if(noise(x*8/size,y*8/size,8)<-.21)continue
    pit(x,y,.76+rand()**5*5.7,.53+rand()*.46,rand()*3.1416,.087+rand()*.192)
  }
  // Shallow, overlapping flakes are wider than the pinholes. The bed
  // splits along short planes with a steeper head and a feathered toe.
  // Keep the deepest loss at overlaps rather than adding the depths.
  const loss=new Float32Array(n)
  const chips=stream(seed,'sandstone','rind')
  function flake(cx,cy,radius,aspect,angle,depth) {
    const r=radius*mm
    if(r<1.3)return
    const cr=Math.cos(angle)/r,sr=Math.sin(angle)/r,m=Math.ceil(r*1.55)
    const ix=Math.floor(cx),iy=Math.floor(cy),pitch=chips()-.5
    for(let y=iy-m;y<=iy+m;y++)for(let x=ix-m;x<=ix+m;x++) {
      const px=x-cx,py=y-cy,u=px*cr+py*sr,v=(py*cr-px*sr)/aspect
      if(u*u+v*v>2.32)continue
      const k=(x+size)%size+((y+size)%size)*size
      const broad=noise(x*16/size,y*16/size,16),fine=noise(x*64/size,y*64/size,64)
      const a=u+.26*broad,b=v+pitch*u+.3*fine
      const shape=Math.max(Math.abs(a),Math.abs(b)*.97,Math.abs(.84*a+.63*b),Math.abs(.69*a-.92*b))
      const d=shape+.32*broad+.19*fine+.23*relief[k]
      if(d>1.17)continue
      const lip=Math.max(0,1-Math.abs(d-.957)*6.7)
      const inside=Math.max(0,Math.min(1,(.96-d)*3.79))
      const h=depth*inside*(.73+.24*b-.17*a+.23*fine)
      if(h>=loss[k]){
        loss[k]=h
        rim[k]=Math.max(rim[k]*(1-inside*.85),lip)
      }
    }
  }
  for(let i=0;i<13;i++) {
    const x=chips()*size,y=chips()*size,r=21+34*chips(),angle=(chips()-.5)*1.46
    flake(x,y,r,.44+.42*chips(),angle,.53+.45*chips())
    for(let j=0;j<7;j++){
      const a=chips()*6.2832,d=r*mm*(.71+.78*chips())
      flake(x+d*Math.cos(a),y+d*Math.sin(a)*.62,r*(.13+.48*chips()),
        .43+.46*chips(),angle+chips()-.5,.29+.48*chips())
    }
  }
  // Bedding breaks into lenses with shallow sloping floors. The
  // fracture is discontinuous along strike. It wraps periodically,
  // including when a long lens straddles either border of the tile.
  const laminations=stream(seed,'sandstone','partings')
  for(let j=0;j<23;j++){
    const cx=laminations()*size,cy=laminations()*size
    const half=(59+157*laminations())*mm,r=(3.6+12.9*laminations())*mm
    const slope=(laminations()-.5)*.37,depth=.124+.39*laminations()
    const bend=(laminations()-.5)*14*mm
    for(let x=Math.ceil(cx-half);x<=cx+half;x++) {
      const u=(x-cx)/half
      const centre=cy+(x-cx)*slope+bend*u*u+mm*5*noise(x*32/size,cy*32/size,32)
      const width=r*(1-u*u)
      for(let y=Math.ceil(centre-width);y<centre+width;y++) {
        const k=(x+size)%size+((y+size)%size)*size
        const v=(y-centre)/width
        const t=Math.max(0,Math.min(1,.54+1.63*noise(x*16/size,y*16/size,16)+.74*noise(x*64/size,y*64/size,64)))
        const gap=Math.min((1+v)*.64,(1-v)*2.1)
        const edge=Math.max(0,1-Math.abs(v+.41)*3.2)
        const strength=(1-u*u)*t
        relief[k]+=strength*depth*(edge*.41-gap)
        rim[k]=Math.max(rim[k],edge*strength)
      }
    }
  }
  const height=k=>relief[k]-loss[k]*1.86
  for(let y=0,k=0;y<size;y++)for(let x=0;x<size;x++,k++) {
    const dx=(height((x+size-1)%size+y*size)-height((x+1)%size+y*size))*3.29*mm
    const dy=(height(x+((y+size-1)%size)*size)-height(x+((y+1)%size)*size))*3.29*mm
    const inv=.5/Math.sqrt(1+dx*dx+dy*dy)
    data[k*4]=byte(.5+dx*inv)
    data[k*4+1]=byte(.5+dy*inv)
    data[k*4+2]=byte(.524+relief[k]+.047*rim[k]-.45*loss[k])
    data[k*4+3]=byte(rim[k])
  }
  return data
}
