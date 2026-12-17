import * as THREE from 'three'

// The fig atlas holds a full blade, six sprays of alternating leaves and
// a small square of fruit skin. These envelopes surround the real masks.
export const figTiles = [
  [.437,.426,5], [.476,.467,6], [.444,.418,5],
  [.467,.452,6], [.456,.465,4], [.447,.462,5],
]
export const figShoulders = [
  [.366,.398,.056,.68], [.416,.457,.033,.68], [.334,.409,.036,.68],
  [.414,.446,.062,.68], [.374,.442,.034,.68], [.356,.436,.108,.68],
]

const {sin,cos,PI,abs,max} = Math

// The surface rises on either side of each lateral nerve. Let the
// folded base roll away from the tip just behind the first strong vein.
export function figFold(x,t) {
  const u=abs(x), a=t-.17
  const lobes=Math.min(1,u*4.1)*Math.max(0,Math.min(1,a*7))
  const ripple = 36.1*a-12.08*u+2.5*x+.72*sin(16.2*t-4.7*x)
  return lobes * (.00287*sin(ripple) + .0114*sin(9.17*t+2.14*x)
    + .0054*axisRipple(x,t) + .0034*sin(14.1*t+3*sin(6.7*x+2.4*t)))
}
function axisRipple(x,t) {
  return sin(21.2*x+14.73*t)*sin(8.51*t-.91*Math.sign(x))
}

// Two sessile figs nestle into the leaf axil. The lobed lip at the
// top surrounds a small depression, and three basal bracts clasp the
// receptacle. Only the close twig needs the full silhouette.
export function figNode({anchor,blade,right,normal,length,pos,nor,uv,data,indices,nv,ni}) {
  const V=THREE.Vector3
  const p=new V(), n=new V(), dir=new V(), a=new V(), b=new V(), axis=new V(), foot=new V()
  const S=length/.239
  // Axial position, radius, ordinate in the patch of dappled fruit skin.
  const skin=[
    [-.126,.084,.016],[.126,.337,.056],[.251,.469,.109],[.32,.631,.136],
    [.448,.731,.224],[.544,.747,.258],[.627,.825,.316],[.744,.921,.386],
    [.957,.994,.467],[1.197,1,.516],[1.428,.942,.591],[1.651,.823,.688],
    [1.838,.673,.763],[1.984,.462,.829],[2.047,.279,.881],
    [2.094,.177,.925],[2.143,.109,.945],[2.079,.073,.966],[2.026,.009,.999],
  ]
  function lathe(nodes,radius,hue,sign,stipule=false) {
    const cols=stipule?16:26, stride=cols+1, base=nv
    a.crossVectors(axis,blade).normalize()
    b.crossVectors(axis,a).normalize()
    for(let j=0;j<nodes.length;j++){
      const [z,r,v]=nodes[j]
      for(let k=0;k<=cols;k++){
        const u=k/cols, turn=2*PI*u
        const lobe=cos(3*turn+.9*sign)
        const bracts = stipule ? .072*r : j===4 ? .106 : j===3 ? .073 :
          j===5 ? .046 : j===6 ? .022 : j>=15 && j<18 ? .026 : j===18 ? .001 : .0091
        const fold = stipule ? .587 : 1
        dir.copy(a).multiplyScalar(cos(turn)).addScaledVector(b,sin(turn)*fold)
        p.copy(foot).addScaledVector(axis,radius*(z+lobe*bracts))
          .addScaledVector(dir,radius*r*(1+.026*lobe+.012*sin(5*turn+v)))
        if(stipule) p.addScaledVector(normal,radius*z*z*.031)
          .addScaledVector(blade,radius*.221*sin(u*2*PI+1.27*z)*r)
        p.toArray(pos,nv*3)
        uv[nv*2]=(1550+484*u)/2048
        uv[nv*2+1]=(1550+484*v)/2048
        data[nv*4]=hue
        data[nv*4+1]=94
        data[nv*4+2]=Math.round(119+128*Math.min(1,z*.668)+7*sin(3*turn))
        data[nv*4+3]=0
        if(k&&j) {
          const i=nv-stride-1
          indices[ni++]=i;indices[ni++]=i+1;indices[ni++]=nv-1
          indices[ni++]=i+1;indices[ni++]=nv;indices[ni++]=nv-1
        }
        nv++
      }
    }
    // Tangents follow the three little bracts and the folded stipule.
    // Match both sides of the UV seam as the camera looks underneath.
    for (let j=0;j<nodes.length;j++) {
      const start=base+j*stride
      for(let k=0;k<=cols;k++) {
        const index=start+k
        a.fromArray(pos,3*(start+(k+1)%cols)).sub(p.fromArray(pos,3*(start+(k+cols-1)%cols)))
        b.fromArray(pos,3*(j+1<nodes.length ? index+stride : index))
          .sub(p.fromArray(pos,3*(j ? index-stride : index)))
        n.crossVectors(a,b).normalize().toArray(nor,index*3)
      }
    }
  }
  for(const sign of [-1,1]){
    axis.copy(normal).multiplyScalar(sign===1 ? 1.044 : .627)
      .addScaledVector(right,sign*.94)
      .addScaledVector(blade,sign===1 ? .167 : -.492).normalize()
    foot.copy(anchor).addScaledVector(axis,.00113*S)
    lathe(skin,S*(sign===1 ? .00971 : .00859),sign===1 ? 169 : 94,sign)
  }
  const bud=[[0,.62,.021],[.71,1,.147],[1.79,.829,.233],[2.84,.688,.381],
    [3.64,.481,.53],[4.66,.201,.662],[5.57,.018,.8]]
  axis.copy(blade).multiplyScalar(.944).addScaledVector(right,-.736)
    .addScaledVector(normal,.388).normalize()
  foot.copy(anchor).addScaledVector(axis,.00142*S)
  lathe(bud,.00493*S,38,-1,true)
  return {nv,ni}
}
