import * as THREE from 'three'

const V = THREE.Vector3, Y = new V(0,1,0), X = new V(1,0,0)
const { cos, sin, PI } = Math
// A small bipinnate panicle. The fruit remains attached to the tiny pedicel
// through wind, time lapse, seasonal light changes and branch editing.
export function fruitTruss(g, site, b, axis, near, rng) {
  const key = rng()
  const phi = near ? .77 : 2*PI*rng()
  const radial = new V(cos(phi),0,sin(phi))
  const outer = new V(-sin(phi),0,cos(phi))
  const forward = new V(), right = new V(), along = new V(), normal = new V(), p = new V()
  const accent = (n, radius, u, v, grade, kind, age, light) => {
    p.copy(n).addScaledVector(normal,radius)
    g.vertex(p,normal,u,v,grade,key,light,.03,kind,age)
  }
  function stem(a,b,startRadius,endRadius,sides = 4) {
    forward.subVectors(b,a).normalize()
    right.crossVectors(forward, Math.abs(forward.y) > .92 ? X : Y).normalize()
    along.crossVectors(forward,right)
    const start = g.count
    for (let j=0;j<=1;j++) {
      for (let i=0;i<sides;i++) {
        const angle = i*2*PI/sides
        normal.copy(right).multiplyScalar(cos(angle)).addScaledVector(along,sin(angle))
        accent(j?b:a, j?endRadius:startRadius,i/sides,j,.52,170,.35,.74)
        if (!j) {
          const idx = start+i, next = start+(i+1)%sides
          g.tri(idx,next,idx+sides)
          g.tri(next,next+sides,idx+sides)
        }
      }
    }
  }
  function berry(center, size, ripe) {
    const sides = near ? 8 : 5
    const steps = near ? 5 : 3
    let prev = g.count
    for (let j=0; j<=steps; j++) {
      const a = j/steps * PI
      const pole = j === 0 || j === steps
      const row = g.count
      for (let i=0;i<(pole ? 1 : sides);i++) {
        const turn = i*2*PI/sides + (j%2)*.32
        normal.set(cos(turn)*sin(a),cos(a),sin(turn)*sin(a))
        accent(center,size*(1-.061*normal.y*normal.y),i/sides,1-j/steps,.91,255,ripe,.71+.23*normal.y)
      }
      if (j) for (let i=0;i<sides;i++) {
        const next = (i+1)%sides
        if (j===1) g.tri(prev,row+next,row+i)
        else if (j===steps) g.tri(prev+i,prev+next,row)
        else {
          g.tri(prev+i,prev+next,row+i)
          g.tri(prev+next,row+next,row+i)
        }
      }
      prev = row
    }
  }
  const h = near ? .564 : .413 + .212*rng()
  const tilt = near ? .61 : .43 + .51*rng()
  const intervals = near ? 14 : 9
  const spine = [b]
  for (let j = 1; j <= intervals; j++) {
    const f = j / intervals
    const tip = b.clone().addScaledVector(axis,h*f*.54)
      .addScaledVector(Y,h*f*(.43-.42*f)).addScaledVector(radial, h*tilt*f*(.66+.56*f))
      .addScaledVector(outer,.014*sin(f*4))
    stem(spine[j-1],tip,.0052-.00365*f,.0049-.00394*f,near ? 7 : 4)
    spine.push(tip)
  }
  for (let i = Math.floor(intervals*.43); i <= intervals; i++) {
    const start = spine[i]
    const theta = phi + i*2.39996 + rng()*.25
    const size = near ? .076 + .058 * rng() : .085
    const dir = new V(cos(theta),.1+.49*rng(),sin(theta)).normalize()
    const elbow = start.clone().addScaledVector(dir,size*.57).addScaledVector(Y,.016)
    const tip = start.clone().addScaledVector(dir,size).addScaledVector(radial,.041)
    stem(start,elbow,.002,.0015)
    stem(elbow,tip,.00156,.00082)
    const branches = near ? 3 : 2
    for (let j=1;j<=branches;j++) {
      const node = elbow.clone().lerp(tip,j/branches)
      const secondary = node.clone().addScaledVector(outer,(j%2 ? -1 : 1)*(.012+.021*rng()))
        .addScaledVector(Y,.018-.023*rng())
      stem(node,secondary,.00089,.00057,3)
      const cluster = near ? 2+Math.floor(rng()*2) : 1
      for (let k=0;k<cluster;k++) {
        const theta = phi + j*1.46 + k*2*PI/cluster
        const end = secondary.clone().add(new V(.008*cos(theta),-.007+.012*rng(),.008*sin(theta)))
        if (near) stem(secondary,end,.00054,.00037,3)
        berry(near ? end : secondary,.0043+.0022*rng(),.3+.7*rng())
      }
    }
  }
}
