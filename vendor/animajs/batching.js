import {
  Bone, BufferGeometry, DetachedBindMode, DynamicDrawUsage, Float32BufferAttribute,
  Matrix4, Skeleton, SkinnedMesh, Uint16BufferAttribute,
} from 'three'
import { makeInsectGroup } from './group.js'

// Optional for mixed, low-density scenes. A joint is one rigid bone and
// every vertex has exactly one weight. Reuse the matrices the instanced
// path already wrote. No additional animation, draw for an empty joint,
// custom shaders or per-frame vertex transforms on the CPU.
function farBatch(group,rows) {
  let vertices=0,indices=0,slots=0
  for(const row of rows) {
    const {mesh,geo,triangles}=row, n=mesh.instanceMatrix.count
    const a=geo.attributes
    if(!a.normal||a.color.itemSize!==3||a.uv||geo.morphAttributes.position) return null
    vertices+=a.position.count*n
    indices+=triangles*3*n
    slots+=n
  }
  // Large colonies already amortize each draw over many animals. Limit
  // duplicate vertex storage and the size of the uniform bone buffer.
  if(rows.length<3||vertices>65534||slots>240) return null
  const g=new BufferGeometry()
  const attrs=['position','normal','color']
  for(const key of attrs) g.setAttribute(key,new Float32BufferAttribute(new Float32Array(3*vertices),3))
  const joints=new Uint16BufferAttribute(new Uint16Array(vertices*4),4)
  const weights=new Float32BufferAttribute(new Float32Array(vertices*4),4)
  g.setAttribute('skinIndex',joints)
  g.setAttribute('skinWeight',weights)
  const source=new Uint16Array(indices)
  const index=new Uint16BufferAttribute(new Uint16Array(indices),1).setUsage(DynamicDrawUsage)
  g.setIndex(index)
  const bones=[],layout=[]
  let v=0,i=0
  for(const {mesh,geo,triangles} of rows) {
    const count=geo.attributes.position.count, size=triangles*3
    layout.push({mesh,start:i,size,offset:bones.length,last:0})
    for(let copy=0;copy<mesh.instanceMatrix.count;copy++) {
      for(const key of attrs) {
        const input=geo.attributes[key],output=g.attributes[key]
        for(let j=0;j<count;j++) output.copyAt(v+j,input,j)
      }
      for(let j=0;j<count;j++) {
        joints.setX(v+j,bones.length)
        weights.setX(v+j,1)
      }
      for(let j=0;j<size;j++) source[i++]=v+(geo.index?geo.index.getX(j):j)
      bones.push(new Bone())
      v+=count
    }
  }
  const skeleton=new Skeleton(bones)
  const skin=new SkinnedMesh(g,rows[0].mesh.material)
  skin.name=group.model.key+'/far'
  skin.bindMode=DetachedBindMode
  skin.bind(skeleton,new Matrix4())
  skin.visible=skin.frustumCulled=false
  skin.receiveShadow=true
  group.root.add(skin)
  function submit(stats) {
    let calls=0,changed=false
    for(const entry of layout) {
      const {mesh,offset}=entry
      if(entry.last!==mesh.count) changed=true
      if(!mesh.count) continue
      calls++
      mesh.visible=false
      for(let j=0;j<mesh.count;j++) mesh.getMatrixAt(j,bones[offset+j].matrixWorld)
    }
    skin.visible=calls>0
    if(!calls) return
    // A second camera can submit a different set of slots in the same
    // display frame. The renderer's once-per-frame update is insufficient.
    skeleton.update()
    stats.calls-=calls-1
    // Only upload an index buffer when the set of occupied slots changes.
    if(!changed) return
    let used=0
    for(const entry of layout) {
      const {mesh,start,size}=entry
      entry.last=mesh.count
      if(!mesh.count) continue
      const length=mesh.count*size
      index.array.set(source.subarray(start,start+length),used)
      used+=length
    }
    g.setDrawRange(0,used)
    index.clearUpdateRanges()
    index.addUpdateRange(0,used)
    index.needsUpdate=true
  }
  return {submit,dispose(){skin.removeFromParent();g.dispose();skeleton.dispose()}}
}

export function makeAnimalGroup(parent,model,capacity,{batchFar=false}={}) {
  const group=makeInsectGroup(parent,model,capacity,batchFar)
  if(model.anchors?.skin||!batchFar||(!model.distant&&model.lod!==1)) return group
  const materials=new Map()
  for(const row of group.parts) {
    const mat=row.mesh.material
    if(!row.coarse||mat.transparent||!mat.isMeshStandardMaterial||mat.map) continue
    // Skinning and instancing treat non-uniform normal transforms
    // differently. Keep the swan's display and webbed feet instanced.
    if((model.anchors.airHead&&(row.part==='neck'||row.part==='mantle'))||
      (model.anchors.webbed&&row.part==='feet')) continue
    if(!materials.has(mat)) materials.set(mat,[])
    materials.get(mat).push(row)
  }
  const batches=[...materials.values()].map(rows=>farBatch(group,rows)).filter(Boolean)
  if(!batches.length) return group
  const {finish,dispose}=group
  group.finish=()=>{
    const stats=finish()
    for(const b of batches) b.submit(stats)
    return stats
  }
  group.dispose=()=>{
    for(const b of batches) b.dispose()
    batches.length=0
    dispose()
  }
  return group
}
