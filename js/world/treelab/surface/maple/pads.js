import * as THREE from 'three'

const V = THREE.Vector3, { sin, cos, PI, max, min, round } = Math
const up = new V(0,1,0), east = new V(1,0,0)
const smooth = THREE.MathUtils.smoothstep
const stride = 36

// A close Japanese maple carries small overlapping hummocks. The root of
// each one lies on an actual triangle. The same barycentric attachment is
// retained for the geometry, its fringe and the fine upward-growing shoots.
export function cushionMoss(tree, host, random) {
  const wood = tree.geometry, index = wood.index.array
  const { position, normal, branchId, barkData, uv: woodUV } = wood.attributes
  const elder = !!tree.ancient
  const sites = [], fronds = []
  const trunk = tree.branches?.find(b=>b.kind==='trunk')?.id
  const extra = 16 // Additional frond vertices per tuft
  let area = 0
  for (let j = 0; j < host.roots.length; j += 3) {
    const v = index[host.roots[j]]
    const r = barkData.getX(v), y = position.getY(v), ny = normal.getY(v)
    if (r>.071 && ny<.48 && y>.111 && y<1.495 && branchId.getX(v)===trunk) fronds.push(j)
    if (r < (elder ? .024 : .030) || y < (elder ? -.029 : .009) || ny < (y < .664 ? .296 : elder ? .031 : -.159) || barkData.getZ(v) > .03) continue
    const sun = .034 + .966*smooth(ny,-.159,.74)
    const foot = (1.-smooth(y,.113,.61))*smooth(y,-.039,.064)*(elder ? 1 : .838)
    const load = (.037+.963*smooth(y,.15,.64)+1.39*foot)*sun*smooth(r,.026,.057)
    if (load > .023) sites.push(j, area += load)
  }
  const count = Math.min(elder ? 704 : 524,Math.floor((elder ? .58 : .43)*area))
  if (count < 3) return host
  const base = host.pos.length / 3, body = base + count*stride
  // All indices, even for the fullest wet-weather carpet, fit in 16 bits.
  fronds.length = min(fronds.length,max(0,Math.floor((65535-body)/extra)))
  const size = body + extra*fronds.length
  const pos = new Float32Array(3*size), nor = new Float32Array(3*size)
  const uv = new Float32Array(2*size), color = new Uint8Array(3*size)
  const cover = new Uint8Array(size)
  const roots = new Float32Array(size*3/4)
  const indices = new Uint16Array(host.indices.length + count*3*44 + extra*fronds.length*3/2)
  const ranges = host.ranges
  pos.set(host.pos); nor.set(host.nor); color.set(host.color)
  roots.set(host.roots); indices.set(host.indices)
  for (let i=0;i<base;i++) {
    uv[2*i] = host.uv[2*i]
    uv[2*i+1] = (656+160*host.uv[2*i+1])/816
  }
  let nv = base, ni = host.indices.length, cursor = 0
  const a = new V(), b = new V(), c = new V(), center = new V(), n = new V()
  const x = new V(), z = new V(), p = new V(), face = new V()
  function triangle(a,b,c) {
    indices[ni++] = a; indices[ni++] = b; indices[ni++] = c
  }
  function vertex(u,v,w,green,target) {
    const at = target ?? nv++
    p.toArray(pos,3*at)
    face.toArray(nor,3*at)
    uv[at*2] = u
    uv[at*2+1] = v*640/816
    color[at*3] = min(255,round(244*w))
    color[at*3+1] = min(255,round(165*w*green))
    color[at*3+2] = min(255,round(242*w))
  }
  for (let q=0;q<count;q++) {
    const mark = (q+random()) * area / count
    while (sites[cursor+1] < mark) cursor += 2
    const address = sites[cursor], f = host.roots[address]
    const u = host.roots[address+1], v = host.roots[address+2]
    const i = index[f], j = index[f+1], k = index[f+2]
    const id = branchId.getX(i), r = barkData.getX(i)
    const last = ranges.at(-1)
    if (last?.branchId === id) last.count += stride
    else ranges.push({branchId:id,start:nv,count:stride})
    const where = nv*3/4
    for (let t=0;t<stride*3/4;t+=3) {
      roots[where+t] = f; roots[where+t+1] = u; roots[where+t+2] = v
    }
    center.fromBufferAttribute(position,i).multiplyScalar(1-u-v)
      .addScaledVector(b.fromBufferAttribute(position,j),u)
      .addScaledVector(c.fromBufferAttribute(position,k),v)
    n.fromBufferAttribute(normal,i).multiplyScalar(1-u-v)
      .addScaledVector(b.fromBufferAttribute(normal,j),u)
      .addScaledVector(c.fromBufferAttribute(normal,k),v).normalize()
    // Find the local long axis of the limb from its cylindrical UVs.
    // The colony runs with the grain and hugs the convexity of the bark.
    const ui = woodUV.getX(i)
    a.fromBufferAttribute(position,i)
    b.fromBufferAttribute(position,j)
    c.fromBufferAttribute(position,k)
    x.subVectors(b,a).multiplyScalar(woodUV.getX(k)-ui)
      .addScaledVector(c.sub(a),ui-woodUV.getX(j))
    x.addScaledVector(n,-n.dot(x))
    if (x.lengthSq()<1e-15) x.crossVectors(n,n.y>.94 ? east : up)
    x.normalize().applyAxisAngle(n,(random()-.5)*.62)
    z.crossVectors(n,x)
    const ux = .32+.36*random(), vy = .24+.52*random()
    const foot = 1.-smooth(center.y,.143,.63)
    const bank = smooth(center.y,.13,.42)*(1.-smooth(center.y,1.08,1.75))*
      (1.-smooth(n.y,.061,.58))*smooth(r,.071,.137)
    const scale = (.43+.607*random())*(1.-.143*foot)*(1.-.423*bank)
    const wide = min(.074*scale,.87*r)
    const deep = min(.494*r,wide*(.266+.385*random()))
    const elbow = smooth(center.y,.73,1.33)*smooth(r,.05,.099)
    const high = min(.015*scale,.415*deep)*(.46+.63*random())*(1.+.455*elbow-.136*foot)
    const phase = 2*PI*random(), tint = .91+.16*random()
    const light = (.79+.32*random())*(1.-(elder ? .448 : .391)*foot)*(1.-.134*bank)
    const first = nv
    for (let ring=0;ring<3;ring++) {
      const sides = 8
      for (let side=0;side<sides;side++) {
        const t = side*2*PI/sides
        const width = (ring===2?.388:ring===1?.767:1.049)*
          (1+.112*cos(3*t+phase)+.119*sin(2*t-phase)+.06*cos(5*t+phase))
        const dx = cos(t)*width, dz = sin(t)*width
        const roll = (dz*deep)**2/(2*r) + .006*foot*dx*dx
        const h = (ring===0 ? -.0061-.216*deep :
          (ring===1 ? .215+.196*sin(3*t+phase) : .881+.095*sin(2*t+phase)+.137*cos(3*t-phase))*high) - roll
        p.copy(center).addScaledVector(x,dx*wide).addScaledVector(z,dz*deep).addScaledVector(n,h)
        face.copy(n).multiplyScalar(ring===0?.82:ring===1?1.34:2.14)
          .addScaledVector(x,dx*high*2.3/wide)
          .addScaledVector(z,dz*(high*2.3/deep + deep*.71/r)).normalize()
        const ao = ring===0 ? .447 : ring===1 ? .763+.074*sin(3*t+phase) : 1.042
        cover[nv] = ring===0 ? 0 : ring===1 ? round(86-32*bank) : round(255-bank*(41+29*cos(5*t-phase)))
        vertex(ux+dx*wide*3.72,vy+dz*deep*3.72,light*ao,tint)
      }
    }
    for (let l=0;l<8;l++) {
      const next = (l+1)%8
      triangle(first+l,first+next,first+8+l)
      triangle(first+next,first+8+next,first+8+l)
      triangle(first+8+l,first+8+next,first+16+l)
      triangle(first+8+next,first+16+next,first+16+l)
    }
    for (let l=1;l<7;l++) triangle(first+16,first+16+l,first+17+l)
    // Irregular mats break up the edge at grazing angles.
    for (let l=0;l<3;l++) {
      const tile = l===2 ? q%4 : Math.floor(random()*4), off = l===2 ? .34 : (.71-l)*.56
      const basis = nv
      for (let side=0;side<4;side++) {
        const h = side>>1, dx = (side&1)-.5
        a.copy(l ? z:x).multiplyScalar((l ? .94*deep:.63*wide)*dx)
        p.copy(center).add(a).addScaledVector(l?x:z,off*(l?wide:deep))
          .addScaledVector(n,.537*high+h*(.008+.009*elbow)*scale).addScaledVector(up,h*.0032)
        face.copy(n)
        const e = (.02+.96*(side&1)+tile)*.25
        vertex(e,(656+160*h)/640,light*(h?1.16:.52),tint)
      }
      triangle(basis,basis+1,basis+2)
      triangle(basis+2,basis+1,basis+3)
    }
  }
  // The damp sides of older trunks support low clumps of pointed fronds.
  // Anchor the first blade in the original four slots. The other blades grow
  // from the same small foot and follow that foot through a growth sequence.
  for (const root of fronds) {
    const f=host.roots[root], u=host.roots[root+1], v=host.roots[root+2]
    const i=index[f], j=index[f+1], k=index[f+2]
    const id=branchId.getX(i), last=ranges.at(-1)
    if (last?.branchId===id) last.count+=extra
    else ranges.push({branchId:id,start:nv,count:extra})
    center.fromBufferAttribute(position,i).multiplyScalar(1-u-v)
      .addScaledVector(b.fromBufferAttribute(position,j),u)
      .addScaledVector(c.fromBufferAttribute(position,k),v)
    // Grow away from the real triangle, including on fluted bark where
    // smooth shading normals can lean behind the surface.
    a.fromBufferAttribute(position,i)
    b.fromBufferAttribute(position,j)
    c.fromBufferAttribute(position,k)
    n.crossVectors(b.sub(a),c.sub(a)).normalize()
    x.crossVectors(n,Math.abs(n.y)>.94?east:up).normalize()
    z.crossVectors(n,x)
    const turn = (u+v*7)*2*PI
    const length = .0037+.0037*u+.0011*v
    for (let l=0;l<=extra/4;l++) {
      const angle = turn+l*2.399963
      a.copy(x).multiplyScalar(cos(angle)).addScaledVector(z,sin(angle))
      b.copy(x).multiplyScalar(-sin(angle)).addScaledVector(z,cos(angle))
      const stem = length*(.86+.217*cos(5.66*angle))
      const span = stem*(.123+.047*sin(3.117*angle))
      const green = .97-.17*cos(angle*3.8)
      // Use the intact leaf cluster near the base of the second atlas tile.
      const tx = .333+.0046*cos(angle)
      const basis = l ? nv : root*4/3
      if (l) {
        roots[nv*3/4] = f
        roots[nv*3/4+1] = u
        roots[nv*3/4+2] = v
        triangle(nv,nv+1,nv+2)
        triangle(nv+2,nv+1,nv+3)
        nv+=4
      }
      for (let m=0;m<4;m++) {
        const h = m===0 ? 0 : m===3 ? 1 : .513
        const side = m===1 ? -1 : m===2 ? 1 : 0
        p.copy(center).addScaledVector(n,stem*h*(.90-.251*h-.32*n.y)-.00073)
          .addScaledVector(a,stem*(.034+.34*h+.433*h*h))
          .addScaledVector(up,stem*h*.32)
          .addScaledVector(b,span*side)
        face.copy(n).addScaledVector(a,.33).addScaledVector(up,.39)
          .addScaledVector(b,.331*side).normalize()
        vertex(tx+.016*side,(681+53*h)/640,.43+.636*h,green,basis+m)
      }
    }
  }
  return {pos,nor,uv,color,indices,roots,ranges,cover,lawn:true}
}
