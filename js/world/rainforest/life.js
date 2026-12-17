// Who else lives up there: hornbills that cross over the canopy in pairs with slow heavy wings, and birdwing butterflies, black and green,
// that flutter where the light comes in. Each is one draw call; the graphics card moves them.   createLife({ at, radius, top }) → { group }
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { defineMaterial, newMat } from '../../render/materials.js';

let defined = false;
function mesh(V, C, I, inst, code, name) {
  if (!defined) {
    defined = true;
    defineMaterial('rainLife', {
      type: 'standard',
      roughness: 0.6,
      metalness: 0,
      vertexColors: true,
      side: THREE.DoubleSide,
      shadow: 'none',
    });
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(V.flat(), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C.flat(), 3));
  g.setIndex(I);
  g.computeVertexNormals();
  g.setAttribute('aWay', new THREE.InstancedBufferAttribute(new Float32Array(inst.flat()), 4));
  g.instanceCount = inst.length;
  const m = addShaderHook(newMat('rainLife'), 'rain-life-' + name, (sh) => {
    injectAfter(sh, 'vertex', 'common', 'attribute vec4 aWay;');
    injectAfter(sh, 'vertex', 'begin_vertex', code);
  });
  const o = new THREE.Mesh(g, m);
  o.name = name;
  o.frustumCulled = false;
  o.raycast = () => {};
  o.matrixAutoUpdate = false;
  return o;
}
export function createLife({ at, radius, top, phone = false }) {
  const group = new THREE.Group(),
    K = [0.012, 0.012, 0.014],
    W = [0.85, 0.83, 0.74],
    Y = [0.85, 0.36, 0.05];
  group.name = 'life';
  // ---- hornbill: x across, z ahead, 1.2 m long with a span of 1.6 m; white tail with a black band, yellow bill and casque
  const V = [
      [0, 0.05, 0.42],
      [0.07, 0, 0.1],
      [-0.07, 0, 0.1],
      [0, -0.07, 0.1],
      [0, 0.02, -0.28], // body
      [0, 0.03, 0.42],
      [0.025, 0.0, 0.5],
      [0, -0.02, 0.74],
      [-0.025, 0.0, 0.5],
      [0, 0.085, 0.5],
      [0, 0.07, 0.62], // bill and casque
      [0.06, 0.02, 0.18],
      [0.06, 0.02, -0.12],
      [0.42, 0.02, 0.22],
      [0.42, 0.02, -0.14],
      [0.84, 0.02, 0.06],
      [0.8, 0.02, -0.16], // right wing
      [-0.06, 0.02, 0.18],
      [-0.06, 0.02, -0.12],
      [-0.42, 0.02, 0.22],
      [-0.42, 0.02, -0.14],
      [-0.84, 0.02, 0.06],
      [-0.8, 0.02, -0.16],
      [0.03, 0.02, -0.26],
      [-0.03, 0.02, -0.26],
      [0.1, 0.0, -0.78],
      [-0.1, 0.0, -0.78], // tail
    ],
    C = [K, K, K, K, K, Y, Y, W, Y, Y, Y, K, K, K, K, W, W, K, K, K, K, W, W, W, W, W, W],
    I = [
      0, 1, 3, 0, 3, 2, 0, 2, 1, 4, 3, 1, 4, 2, 3, 4, 1, 2, 5, 6, 7, 5, 7, 8, 6, 8, 7, 5, 9, 10, 9, 10, 7, 11, 12, 13,
      13, 12, 14, 13, 14, 15, 15, 14, 16, 17, 19, 18, 19, 20, 18, 19, 21, 20, 21, 22, 20, 23, 25, 24, 24, 25, 26,
    ];
  const birds = [];
  for (let i = 0; i < 5; i++)
    for (let k = 0; k < 2; k++)
      birds.push([
        i * 1.257 + k * 0.05,
        radius * (0.7 + 0.32 * ((i * 0.618) % 1)) + k * 4,
        top - 9 + ((i * 7) % 5) * 4 + k * 1.2,
        (i % 2 ? -1 : 1) * (6.5 + (i % 3)),
      ]);
  group.add(
    mesh(
      V,
      C,
      I,
      birds,
      `
      float way = aWay.x * 6.28 + uNsTime * aWay.w / aWay.y, s = sign( aWay.w ); vec3 c = vec3( ${at.x.toFixed(1)} + cos( way ) * aWay.y + sin( way * 1.7 ) * 22.0, aWay.z + sin( way * 3.1 + aWay.x * 9.0 ) * 3.0, ${at.z.toFixed(1)} + sin( way ) * aWay.y + cos( way * 2.3 ) * 14.0 );
      vec3 go = normalize( vec3( - sin( way ) * aWay.y + cos( way * 1.7 ) * 37.4, 0.0, cos( way ) * aWay.y - sin( way * 2.3 ) * 32.2 ) * s ), side = vec3( - go.z, 0.0, go.x );
      float beat = uNsTime * 13.0 + aWay.x * 40.0, rest = smoothstep( 0.1, 0.5, sin( uNsTime * 0.9 + aWay.x * 17.0 ) ), w = abs( position.x ), up = w > 0.1 ? ( sin( beat - w * 1.6 ) * 0.62 + 0.1 ) * w * ( 1.0 - rest ) + 0.12 * w * rest : 0.0;
      transformed = c + 1.25 * ( side * position.x * ( 1.0 - 0.12 * abs( up ) ) + go * position.z + vec3( 0.0, position.y + up, 0.0 ) ) + vec3( 0.0, sin( beat + 2.0 ) * 0.03, 0.0 );`,
      'hornbills',
    ),
  );
  // ---- birdwings: 18 cm across, they stay round their own place
  const G = [0.02, 0.55, 0.16],
    B = [0.01, 0.012, 0.01],
    R = [0.55, 0.03, 0.02],
    bV = [
      [0, 0, 0.045],
      [0, 0, -0.05],
      [0.05, 0, 0.055],
      [0.1, 0, 0.035],
      [0.055, 0, -0.005],
      [0.045, 0, -0.055],
      [-0.05, 0, 0.055],
      [-0.1, 0, 0.035],
      [-0.055, 0, -0.005],
      [-0.045, 0, -0.055],
    ],
    bC = [R, B, G, B, G, B, G, B, G, B],
    bI = [0, 4, 2, 2, 4, 3, 0, 1, 4, 1, 5, 4, 0, 6, 8, 6, 7, 8, 0, 8, 1, 1, 8, 9],
    flies = [];
  for (let i = 0; i < (phone ? 30 : 80); i++) {
    const a = i * 2.39996,
      d = Math.sqrt((i + 0.5) / 80) * radius * 0.95;
    flies.push([at.x + Math.cos(a) * d, top - 34 + ((i * 13) % 22), at.z + Math.sin(a) * d, (i * 0.618) % 1]);
  }
  group.add(
    mesh(
      bV,
      bC,
      bI,
      flies,
      `
      float t = uNsTime * 0.35 + aWay.w * 60.0; vec3 p0 = vec3( sin( t ) * 2.4 + sin( t * 2.7 ) * 0.9, sin( t * 1.9 ) * 1.1 + sin( t * 7.3 ) * 0.16, cos( t * 0.83 ) * 2.4 + cos( t * 2.1 ) * 0.9 );
      float t1 = t + 0.02; vec3 p1 = vec3( sin( t1 ) * 2.4 + sin( t1 * 2.7 ) * 0.9, 0.0, cos( t1 * 0.83 ) * 2.4 + cos( t1 * 2.1 ) * 0.9 ); vec3 go = normalize( vec3( p1.x - p0.x, 0.0, p1.z - p0.z ) ), side = vec3( - go.z, 0.0, go.x );
      float flap = sin( uNsTime * 22.0 + aWay.w * 90.0 ) * 1.05 + 0.25, w = abs( position.x );
      transformed = aWay.xyz + p0 + 1.25 * ( side * position.x * cos( flap ) + go * position.z + vec3( 0.0, sin( flap ) * w, 0.0 ) );`,
      'birdwings',
    ),
  );
  return { group };
}
