import { Vector3 as V, CatmullRomCurve3, BufferAttribute } from 'three';
import { smooth, random, hash, mix, TAU } from './core.js';
import { lattice, stem } from './seed-mesh.js';

const ease = (a,b,u) => smooth((u-a)/(b-a));

// Traces run from the cotyledonary node down to the root collar. The
// initial trace lies against the ground. Once the radicle grips the soil
// the stem forms a protective hook, raising the shell clear of the moss.
const HOOK = [
  [.229, 1.70,1.30,.00, 2.84,1.12,.67, 4.48,1.03,2.15, 6.92,1.06,3.53, 9.10,.97,4.18],
  [.350, 1.49,4.44,.00, 3.54,6.61,.49, 5.89,6.71,1.83, 8.32,5.21,3.43, 9.79,2.80,4.18],
  [.450, 1.29,8.94,-.16, 3.23,11.93,.28, 6.22,12.91,1.55, 8.95,10.2,3.36, 10.03,5.49,4.18],
  [.550, 3.26,18.56,.25, 6.19,21.07,.23, 9.34,18.5,1.49, 10.16,12.78,3.25, 10.31,6.45,4.22],
  [.626, 5.56,30.57,.74, 7.52,28.95,.96, 9.02,23.69,1.81, 9.89,16.4,3.12, 10.33,8.15,4.23],
  [.745, 6.06,46.14,2.17, 6.55,37.67,2.14, 7.29,28.68,2.39, 8.57,19.36,3.31, 9.83,9.53,4.10],
  [1, 5.24,53.21,2.62, 5.89,42.95,2.48, 6.73,32.43,2.60, 8.18,21.91,3.33, 9.79,11.44,4.09],
];

function sample(keys, t, component) {
  if (t <= keys[0][0]) return keys[0][component];
  if (t >= keys.at(-1)[0]) return keys.at(-1)[component];
  let i = 0;
  while (keys[i+1][0] < t) i++;
  const a = keys[Math.max(0,i-1)], b = keys[i], c = keys[i+1], d = keys[Math.min(i+2,keys.length-1)];
  const span = c[0]-b[0], u = (t-b[0])/span;
  const slope = (x,y) => (y[component]-x[component])/(y[0]-x[0]);
  const mid = slope(b,c), left = a===b ? 0 : slope(a,b), right = d===c ? 0 : slope(c,d);
  const harmonic = (l,r) => l*r > 0 ? 2*l*r/(l+r) : 0;
  return mix(b[component], c[component], u) +
    span*u*(1-u)*((1-u)*(harmonic(left,mid)-mid) - u*(harmonic(mid,right)-mid));
}

const FALL = [
  [.23,0,2.70,0], [.35,-.2,5.5,0],
  [.38,-.26,6.57,-.043], [.41,-.32,7.85,-.098], [.43,-.36,8.85,-.149],
  [.44,-.38,9.40,-.172], [.45,-.4,10,-.2],
  [.482,-1.77,8.13,-1.47], [.567,-4.01,1.95,-2.06], [1,-4.01,1.95,-2.06],
];

// Centre of the kernel in millimetres throughout the opening shot.
export function seedCase(t, out = new V()) {
  return out.set(sample(FALL,t,1), sample(FALL,t,2), sample(FALL,t,3));
}

export function traceStem(localY) {
  const points = Array.from({length:6},() => new V());
  const anchor = points[5].set(10.6, .71+localY(10.6,4.24), 4.24);
  const curve = new CatmullRomCurve3(points);
  const underground = new CatmullRomCurve3([anchor.clone(),
    new V(11.42,-.23,4.26),new V(11.86,-1.73,4.05),new V(11.39,-4.75,3.82),
    new V(11.68,-10.47,3.31),new V(10.64,-18.6,3.77),new V(11.12,-26.38,4.75),
  ]);
  for (const point of underground.points.slice(1)) point.y += localY(point.x,point.z);
  function pose(t,nut,bud,crown) {
    const pull = ease(.229,.48,t);
    for (let j=0; j<5; j++) {
      const k=3*j+1, p=points[j];
      p.set(sample(HOOK,t,k),sample(HOOK,t,k+1),sample(HOOK,t,k+2));
      p.y += localY(p.x,p.z) * (1 - pull*(1-j/5));
    }
    seedCase(t,nut);
    bud.copy(points[0]);
    const rise = ease(.664,.985,t);
    crown.set(bud.x - 1.31*rise, bud.y + 24.17*rise, bud.z - 1.33*rise);
    return anchor;
  }
  return { pose, curve, underground, anchor };
}

// A small tuft of fine, individually bent root hairs hugs the collar.
// They share one mesh and follow the skin as the primary root swells.
export function rootFuzz(group, material, seed) {
  const rng = random(hash(seed+5509));
  const count = 113, rows = 4, sides = 5, length = (rows+1)*sides;
  const field = lattice(group,material,'Fine root hairs',count*(rows+1)-1,sides,5);
  const { mesh, points, finish } = field;
  const idx = mesh.geometry.index.array;
  for (let i=1; i<count; i++) {
    const begin = (i*(rows+1)-1)*sides*6;
    idx.copyWithin(begin-(i-1)*sides*6, begin+sides*6, begin+(rows+1)*sides*6);
  }
  mesh.geometry.setIndex(new BufferAttribute(idx.slice(0,count*rows*sides*6),1)); mesh.castShadow = false;
  const cos = [], sin = [];
  for (let a=0; a<sides; a++) {
    cos[a]=Math.cos(TAU*a/sides);
    sin[a]=Math.sin(TAU*a/sides);
  }
  const fibres = Array.from({length:count},(_,i) => {
    const angle = rng(0,TAU);
    return {
      at: Math.round(1 + 9*rng()**2), x:Math.cos(angle), z:Math.sin(angle),
      tilt:rng(-.44,.63), size:rng(.30,1.16), twist:rng(-.45,.32),
      radius:rng(.012,.024), birth:.198+i*.18/count,
    };
  });
  return function update(t,axis,life) {
    if (t<=.203 || life<.03) {mesh.visible=false;return;}
    let k=0;
    for (const hair of fibres) {
      const f = ease(hair.birth,hair.birth+.07,t)*life;
      const p = axis.knots[hair.at], r = axis.radii[hair.at];
      const u = hair.x, v = hair.z;
      for (let j=0; j<=rows; j++) {
        const s=j/rows;
        const extension=r*.88+s*hair.size*f;
        const curl=hair.twist*s*s*f;
        for (let a=0; a<sides; a++) {
          const radius=hair.radius*f*(1-.946*s);
          const cross=radius*sin[a];
          points[k++]=p.x+u*extension-v*(curl+cross);
          points[k++]=p.y+s*f*hair.tilt+radius*cos[a];
          points[k++]=p.z+v*extension+u*(curl+cross);
        }
      }
    }
    finish();
  };
}

export function rootFibres(group, material, seed) {
  const rng = random(hash(seed ^ 0xab22));
  const roots = Array.from({ length:8 }, (_,j)=>{
    const angle = j*2.39996 + rng(-.3,.3);
    return {
      axis: stem(group,material,'Lateral root',13,5,1),
      at: Math.round(3.5+j*3.36), x:Math.cos(angle), z:Math.sin(angle),
      start:.28+.048*j, length:rng(2.4,6.6), radius:rng(.081,.179),
    };
  });
  return function update(t,root,life) {
    for (const r of roots) {
      const u=ease(r.start,r.start+.25,t);
      if (u*life<.015) {r.axis.mesh.visible=false;continue;}
      const origin=root.knots[r.at];
      r.axis.update((s,p)=>{
        const d=s*u, radius=r.length*d*(1-.39*d);
        const sway=Math.sin(8.9*d)*d*.39;
        p.set(origin.x+radius*r.x-sway*r.z,origin.y-r.length*d*(d+.13),origin.z+radius*r.z+sway*r.x);
        return life*u*r.radius*(1-.97*s);
      });
    }
  };
}
