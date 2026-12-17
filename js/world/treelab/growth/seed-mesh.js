import { patchShader } from '../../../render/hooks.js'
import * as THREE from 'three';
import { TAU } from './core.js';

// The seedling is modelled in millimetres. A common surface lets all the
// fibres, expanding blades and growing axes share one set of light probes.
const palette = /* glsl */ `
uniform vec2 nurseryTime;
varying vec4 vMeristem;
float pore(vec2 p) {
  vec3 a = fract(vec3(p.xyx)*vec3(.1137,.1073,.0993));
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
float stipple(vec2 p) {
  vec2 i = floor(p), t = fract(p);
  t *= t * (3. - 2. * t);
  return mix(mix(pore(i),pore(i+vec2(1.,0.)),t.x),
    mix(pore(i+vec2(0.,1.)),pore(i+1.),t.x),t.y);
}
float fineLine(float d, float width) {
  float aa = max(.0001, fwidth(d)*.74);
  return 1.-smoothstep(width-aa, width+aa, abs(d));
}
float branchlet(vec2 q) {
  vec2 cell = floor(q), f = fract(q);
  float low = 10., high = 10.;
  for (int i=-1; i<=1; i++) for (int j=-1; j<=1; j++) {
    vec2 d = vec2(float(i),float(j));
    vec2 c = d + .14 + .72*vec2(pore(cell+d),pore(cell+d+3.17))-f;
    float m = dot(c,c);
    high = min(high, max(low,m));
    low = min(low,m);
  }
  return 1.-smoothstep(.0,.088,high-low);
}
`;

const color = /* glsl */ `
float stage = nurseryTime.x;
float kind = vMeristem.w;
float s = vMeristem.x, v = vMeristem.y;
float outer = vMeristem.z;
vec2 qSeed = vec2(s,v);
float dust = stipple(qSeed*vec2(143.,79.));
float cell = stipple(qSeed*vec2(29.,16.));
float fibre = stipple(qSeed*vec2(9.,81.));
float rimSeed = 1. - abs(dot(normalize(vNormal),normalize(vViewPosition)));
vec3 pigment;
float lightThrough;
if (kind < 1.5) {
  // The hypocotyl reddens from the ground up as the seed coat falls away.
  float red = smoothstep(.37,.70,stage + .145*s + .045*(cell-.5));
  float pale = kind < .5 ? 1.-smoothstep(.16,.28,stage) : smoothstep(.0,.41,s);
  vec3 straw = mix(vec3(.50,.56,.055),vec3(.72,.56,.264),pale);
  vec3 wine = mix(vec3(.285,.073,.024),vec3(.157,.013,.007),.68*s);
  float soil = kind < .5 ? smoothstep(.75,1.,s)*.32 : .32+.39*s;
  pigment = mix(straw, wine, red*(1.-pale)) * (1.-soil);
  pigment *= .78 + .24*fibre + .12*cell + .13*dust;
  pigment += vec3(.064,.055,.037) * smoothstep(.84,.98,dust);
  lightThrough = .065 + .17*rimSeed;
} else if (kind < 2.5) {
  // Paired seed leaves have smooth edges and a single pale midrib.
  float release = smoothstep(.39,.77,stage);
  float seam = fineLine(v, .045 - s*.021);
  float ribs = fineLine(fract(8.6*s-.43*v*v-.79*abs(v))-.5,.026);
  float edge = smoothstep(.86,.99,abs(v));
  vec3 tip = mix(vec3(.352,.463,.033),vec3(.118,.293,.039),release);
  vec3 base = mix(vec3(.425,.395,.067),vec3(.26,.395,.056),release);
  pigment = mix(base,tip,smoothstep(.03,.54,s));
  float bronze = smoothstep(.95,1.40,stage+.49*nurseryTime.y+.08*cell);
  pigment = mix(pigment,vec3(.29,.065,.026),.7*bronze);
  pigment *= .73 + .22*dust + .18*cell + .19*fibre;
  pigment += vec3(.106,.102,.039)*(seam + .34*ribs + .60*edge);
  lightThrough = .185 + .24*rimSeed;
} else if (kind < 3.5) {
  // The central vein and the four secondary veins follow the same radii
  // as the five lobes. Finer branches lead into an irregular network.
  float a = abs(v);
  float midrib = min(a,min(abs(a-.657),abs(a-1.275)));
  float vein = fineLine(midrib*s,.0101-.0065*s);
  float arc = fract(8.4*s - 2.45*midrib + .09*cell) - .5;
  float side = fineLine(arc,.029) * (1.-smoothstep(.22,.37,midrib));
  vec2 tissue = vec2(s*cos(v),s*sin(v));
  float net = branchlet(tissue*vec2(21.,26.));
  float shade = stipple(tissue*7.);
  float margin = smoothstep(.64,.995,outer+.055*(shade-.5));
  float expanding = smoothstep(.72,.965,stage);
  float red = clamp(.23 + .81*margin + .39*s + .29*shade - .46*expanding, 0., 1.);
  vec3 chartreuse = mix(vec3(.39,.47,.062),vec3(.195,.344,.028),.37+.63*nurseryTime.y);
  pigment = mix(chartreuse,vec3(.553,.083,.031),red);
  pigment *= .68+.28*shade+.16*cell+.18*dust;
  pigment += vec3(.084,.083,.019)*(vein+.52*side+.27*net);
  pigment = mix(pigment,vec3(.315,.086,.031),vein*.72);
  pigment += vec3(.246,.167,.090)*smoothstep(.94,1.,outer);
  lightThrough = .24 + .36*rimSeed;
} else {
  pigment = kind < 4.5 ? vec3(.43,.073,.034)*(.72+.38*fibre) : vec3(.52,.43,.26);
  lightThrough = .18;
}
diffuseColor.rgb *= pigment;
totalEmissiveRadiance += pigment * lightThrough * vec3(1.06,.96,.81);
`;

export function springMaterial(clock) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: .625, metalness: 0, side: THREE.DoubleSide,
  });
  material.name = 'Maple · first leaves';
  material.customProgramCacheKey = () => 'seedling-1';
  material.onBeforeCompile = shader => {
    shader.uniforms.nurseryTime = { value: clock };
    shader.vertexShader = 'attribute vec4 meristem; varying vec4 vMeristem;\n' +
      patchShader(shader.vertexShader, ['#include <begin_vertex>', '#include <begin_vertex>\nvMeristem = meristem;']);
    shader.fragmentShader = palette + patchShader(shader.fragmentShader, ['#include <color_fragment>', color]);
  };
  return material;
}

// One rectangular parametric surface. Tubes wrap their last sample to
// their first, while a leaf blade keeps both toothed margins independent.
export function lattice(group, material, title, rows, columns, kind, wrapped = true) {
  const stride = wrapped ? columns : columns + 1;
  const count = (rows + 1) * stride;
  const points = new Float32Array(3 * count);
  const data = new Float32Array(4 * count);
  const indices = new Uint16Array(rows * columns * 6);
  let cursor = 0;
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j < stride; j++) {
      const a = i * stride + j, k = 4 * a;
      data[k] = i / rows;
      data[k + 1] = j / columns;
      data[k + 3] = kind;
      if (i === rows || j === columns) continue;
      const b = i * stride + (j + 1) % stride;
      indices[cursor++] = a; indices[cursor++] = a + stride; indices[cursor++] = b;
      indices[cursor++] = b; indices[cursor++] = a + stride; indices[cursor++] = b + stride;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.setAttribute('meristem', new THREE.BufferAttribute(data, 4));
  const dynamic = a => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', dynamic(points));
  geo.setAttribute('normal', dynamic(new Float32Array(points.length)));
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = title;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.frustumCulled = false;
  group.add(mesh);
  function finish() {
    mesh.visible = true;
    geo.attributes.position.needsUpdate = true;
    surfaceNormals(geo);
  }
  return { mesh, rows, columns, stride, points, data, finish };
}

export function stem(group, material, name, rows, sides, kind = 0) {
  const sheet = lattice(group, material, name, rows, sides, kind);
  const { points, finish, mesh } = sheet;
  const cos = [], sin = [], knots = [], radii = [], grain = [];
  for (let j = 0; j < sides; j++) {
    cos.push(Math.cos(j * TAU / sides));
    sin.push(Math.sin(j * TAU / sides));
  }
  for (let i = 0; i <= rows; i++) knots.push(new THREE.Vector3());
  for (let i=0; i<=rows; i++) for (let j=0; j<sides; j++) {
    grain.push(1 + .018 * Math.sin(3 * TAU * j / sides + i * .163));
  }
  const tangent = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  function update(trace) {
    for (let i = 0; i <= rows; i++) radii[i] = trace(i / rows, knots[i], i);
    let k = 0;
    for (let i = 0; i <= rows; i++) {
      const point = knots[i];
      tangent.subVectors(knots[Math.min(rows, i + 1)], knots[Math.max(0, i - 1)]).normalize();
      if (!i) u.set(0, 0, 1);
      u.addScaledVector(tangent, -u.dot(tangent));
      if (u.lengthSq() < 1e-7) u.set(1, 0, 0).cross(tangent);
      u.normalize();
      v.crossVectors(u, tangent);
      for (let j = 0; j < sides; j++) {
        const r = radii[i] * grain[i*sides+j];
        const a = cos[j] * r, b = sin[j] * r;
        points[k++] = point.x + u.x * a + v.x * b;
        points[k++] = point.y + u.y * a + v.y * b;
        points[k++] = point.z + u.z * a + v.z * b;
      }
    }
    finish();
  }
  return { mesh, update, knots, radii };
}

// The surface is a compact, indexed lattice without a seam. Accumulate
// face areas in the existing buffers when its bends or folds change.
function surfaceNormals(geometry) {
  const p = geometry.attributes.position.array, n = geometry.attributes.normal.array;
  const index = geometry.index.array;
  n.fill(0);
  for (let k = 0; k < index.length; k += 3) {
    const a = 3*index[k], b = 3*index[k+1], c = 3*index[k+2];
    const u = p[b]-p[a], v = p[b+1]-p[a+1], w = p[b+2]-p[a+2];
    const x = p[c]-p[a], y = p[c+1]-p[a+1], z = p[c+2]-p[a+2];
    const nx = v*z-w*y, ny = w*x-u*z, nz = u*y-v*x;
    n[a] += nx; n[a+1] += ny; n[a+2] += nz;
    n[b] += nx; n[b+1] += ny; n[b+2] += nz;
    n[c] += nx; n[c+1] += ny; n[c+2] += nz;
  }
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i], y = n[i+1], z = n[i+2];
    const inv = 1 / (Math.sqrt(x*x+y*y+z*z) || 1);
    n[i] = x*inv; n[i+1] = y*inv; n[i+2] = z*inv;
  }
  geometry.attributes.normal.needsUpdate = true;
}


// A spherical cap sits on an actual vertex of the unrolling leaf. Keep
// the specular highlight and a soft reflection of the bright sky without
// requiring a separate screen-sized transmission render for two tiny beads.
export function dewDrops(group, cotyledon, blade) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xb9d97f, transparent: true, opacity: .46, depthWrite: false, roughness: .127,
  });
  material.name = 'Spring dew';
  material.customProgramCacheKey = () => 'maple-dew-1';
  material.onBeforeCompile = shader => {
    shader.fragmentShader = patchShader(shader.fragmentShader, ['#include <opaque_fragment>', /* glsl */ `
      vec3 sight = normalize(vViewPosition);
      float facingWater = clamp(dot(sight,normal),0.,1.);
      float edgeWater = pow(1. - facingWater,3.);
      vec3 reflected = inverseTransformDirection(reflect(-sight,normal),viewMatrix);
      float sky = smoothstep(.04,.74,reflected.y);
      float glint = smoothstep(.867,.958,reflected.y);
      vec3 skyLight = mix(vec3(.018,.036,.024),vec3(1.16,1.32,1.58),sky);
      outgoingLight = mix(outgoingLight*.55, skyLight, .28+.51*edgeWater) + 1.27*glint;
      diffuseColor.a = .32 + .36*edgeWater + .31*glint;
      #include <opaque_fragment>
    `]);
  };
  const normal = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
  function bead(sheet, index, sign, radius, birth) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 9, 0, TAU, 0, 1.818),material);
    mesh.name = 'Condensation';
    mesh.visible = false;
    mesh.renderOrder = 2;
    group.add(mesh);
    const { position, normal: n } = sheet.geometry.attributes;
    return (t,age) => {
      const a = Math.max(0, Math.min(1, (t-birth)/.113));
      const life = Math.max(0, Math.min(1, (.029-age)/.011));
      const r = radius * a*a*(3-2*a) * life;
      mesh.visible = r > .012 && sheet.visible;
      if (!mesh.visible) return;
      normal.fromBufferAttribute(n,index).multiplyScalar(sign).normalize();
      mesh.quaternion.setFromUnitVectors(up,normal);
      mesh.position.fromBufferAttribute(position,index).addScaledVector(normal,.134*r);
      mesh.scale.set(r,.78*r,.94*r);
    };
  }
  const first = bead(cotyledon, 33*20+6, -1, .408, .603);
  const second = bead(blade, 10*249+137, 1, .303, .846);
  return { update(t,age) { first(t,age); second(t,age); }, dispose() { material.dispose(); } };
}
