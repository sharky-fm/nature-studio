// Excerpt of KonstruktJS src/workshop/play.js (v0.12.0, commit 4dbdd4c, MIT, Copyright (c) 2026 maxliebscher, LICENSE.txt beside it):
// the functions access, ladder, climbingNet and slide, copied unchanged. The play tower and the sandbox were left out, so
// that roof.js, sandpit.js and garden.js need not come along; that is the only change (these first lines and the import).
import { clamp, signs, stations, cedar, walnut, ash, iron, cord } from './frame.js'

const teal=0x23756e, ochre=0xc78732

function access(f,o,w) {
  const r=f.L/2, bottom=f.levels(.08,w,-r).base
  const top=o.endY??f.levels(f.L,w).base+clamp(o.height??1.35,.45,3.8)
  if(top<=bottom+.17)throw new RangeError('Raise the endpoint above the approach.')
  f.connector('start',[-r,bottom,0],[-1,0,0],w)
  f.connector('end',[r,top,0],[1,0,0],w)
  f.plan.width=w
  return {r,top,bottom}
}

export function ladder(f,o) {
  const w=clamp(o.width??.68,.37,1.45),{r,top,bottom}=access(f,o,w),d=w/2-.036
  const step=clamp(o.spacing??.24,.15,.36), n=Math.max(2,Math.round((top-bottom)/step))
  const pos=(t,z)=>[-r+t*f.L,bottom+t*(top-bottom),z]
  for(const s of signs){
    f.beam('stringer',pos(0,s*d),pos(1,s*d),.095,.072,cedar,'wood',[0,1,0])
    f.box('socket',[-r,(bottom+f.ground(-r,s*d))/2-.015,s*d],[.098,bottom-f.foot(-r,s*d,.098)+.055,.084],walnut)
    if(o.handles!==false) {
      f.tube('handgrip',[pos(.7,s*d),[r-.25*f.L,top+.18,s*d],[r-.13*f.L,top+.305,s*d],[r,top+.27,s*d],pos(1,s*d)],.025,teal)
    }
  }
  for(let i=1;i<n;i++){
    const t=i/n
    if(o.rungs==='flat')f.beam('step',pos(t,-d),pos(t,d),.048,Math.min(.14,f.L/n*.94),ash)
    else f.tube('rung',[pos(t,-d),pos(t,d)],.028,ash,'wood')
    if(!f.low)for(const s of signs)f.tube('pin',[pos(t,s*d),pos(t,s*(d+.044))],.012,iron)
  }
  f.surface('climb',[pos(0,-d),pos(1,-d),pos(1,d),pos(0,d)])
}

export function climbingNet(f,o) {
  const w=clamp(o.width??1.52,.62,3.5),{r,top,bottom}=access(f,o,w),d=w/2-.046
  const pitch=clamp(o.spacing??.235,.12,.43), sag=clamp(o.sag??.13,0,.4)
  const rows=Math.max(2,Math.round(Math.hypot(f.L,top-bottom)/pitch)),cols=Math.max(2,Math.round(2*d/pitch))
  const pt=(t,v)=>[f.L*t-r,bottom+.055+(top-bottom-.055)*t-sag*16*t*(1-t)*v*(1-v),d*(2*v-1)]
  const us=stations(0,1,rows), vs=stations(0,1,cols)
  for(const v of [0,1]){
    const [x,,z]=pt(0,v)
    f.tube('side-spar',[pt(0,v),pt(1,v)],.047,cedar,'wood')
    f.tube('tie-down',[[x,f.foot(x,z,.13),z],pt(0,v)],.048,iron)
    f.tube('end-spar',[pt(v,0),pt(v,1)],.044,ash,'wood')
  }
  for(const t of us.slice(1,-1))f.tube('weft',vs.map(v=>pt(t,v)),.016,cord,'rope',f.low?4:7)
  for(const v of vs.slice(1,-1)){
    f.tube('warp',us.map(t=>pt(t,v)),.016,cord,'rope',f.low?4:7)
    if(f.low)continue
    for(const t of us.slice(1,-1)){
      const [x,y,z]=pt(t,v)
      f.tube('knot',[[x,y,z-.026],[x,y,z+.026]],.029,teal,'rope',7)
    }
  }
  f.surface('climb',[pt(0,0),pt(1,0),pt(1,1),pt(0,1)])
}

export function slide(f,o) {
  const w=clamp(o.width??.76,.46,1.45),{r,top,bottom}=access(f,o,w),d=w/2
  const end=bottom+Math.min(.20,(top-bottom)*.24)
  const steps=stations(0,1,f.low?12:32)
  const rail=o.color==='rust'?0xc85736:o.color==='honey'?ochre:teal
  function pt(t,z,offset=0){
    const u=clamp((t-.1)/.83,0,1)
    return [t*f.L-r,end+(top-end)*u*u*(3-2*u)+offset,z]
  }
  const bed=[], flanks=[]
  for(let i=1;i<steps.length;i++){
    const a=steps[i-1],b=steps[i]
    bed.push([pt(a,-d),pt(a,d),pt(b,d),pt(b,-d)])
    for(const s of signs)flanks.push([pt(a,s*d,-.025),pt(a,s*d,.14+a*.09),pt(b,s*d,.14+b*.09),pt(b,s*d,-.025)])
  }
  f.sheet('chute',bed,0xc0ccc6,'metal')
  f.sheet('cheeks',flanks,rail,'enamel')
  for(const s of signs) {
    f.tube('rolled-edge',steps.map(t=>pt(t,s*d,.14+t*.09)),.024,rail,'enamel')
    f.tube('runner',steps.map(t=>pt(t,s*d*.86,-.018)),.028,iron,'metal',6)
  }
  for(const t of [.09,.84]){
    for(const s of signs) {
      const [x,y,z]=pt(t,s*d*.86,-.018)
      const foot=f.foot(x,z)
      if(y<=foot)throw new RangeError('Slide intersects the slope. Adjust the height or grade.')
      f.tube('slide-leg',[[x,foot,z],[x,y,z]],.032,iron)
    }
  }
  for(const t of steps.slice(1))f.surface('slide',[pt(t-1/(steps.length-1),-d),pt(t,-d),pt(t,d),pt(t-1/(steps.length-1),d)])
  f.deck('clearance',-r-.61,bottom,0,1.22,w+.4)
}
