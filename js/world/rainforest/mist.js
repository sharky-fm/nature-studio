// Mist between the trees: banks of it that hang over the river and between the crowns and drift, and it is bright towards the sun.
// One draw call of soft sheets that turn to the camera and thin out before one comes to them.   createMist([[x, y, z, width, height, how thick], ...])
import * as THREE from 'three';
import { AIR } from '../../render/air.js';
import { defineMaterial, newMat } from '../../render/materials.js';

let defined = false;
export function createMist(list) {
  if (!defined) {
    defined = true;
    defineMaterial('mist', {
      type: 'shader',
      kind: 'sky',
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      shadow: 'none',
    });
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3),
  );
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const a = new Float32Array(list.length * 4),
    b = new Float32Array(list.length * 3);
  list.forEach(([x, y, z, w, h, k], i) => {
    a.set([x, y, z, w], i * 4);
    b.set([h, k, (i * 0.618) % 1], i * 3);
  });
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute('aMore', new THREE.InstancedBufferAttribute(b, 3));
  g.instanceCount = list.length;
  const uniforms = { ...AIR, uThick: { value: 1 } },
    m = newMat('mist', {
      uniforms,
      vertexShader: `#include <common>
      attribute vec4 aAt; attribute vec3 aMore; varying vec2 vQ; varying float vA, vSeed; varying vec3 vSee; uniform float uThick;
      void main() { float t = uNsTime * 0.05 + aMore.z * 6.28; vec3 at = aAt.xyz + vec3( sin( t ) * 7.0, sin( t * 1.7 ) * 1.2, cos( t * 0.8 ) * 7.0 ), see = at - cameraPosition; float d = length( see.xz );
        vec3 side = normalize( vec3( - see.z, 0.0, see.x ) ); vec3 p = at + side * position.x * aAt.w + vec3( 0.0, position.y * aMore.x, 0.0 );
        vQ = position.xy; vSeed = aMore.z; vSee = p - cameraPosition; vA = aMore.y * uThick * smoothstep( aAt.w * 0.22, aAt.w * 0.75, d );
        gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 ); }`,
      fragmentShader: `#include <common>
      varying vec2 vQ; varying float vA, vSeed; varying vec3 vSee;
      float h2( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
      float v2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h2( i ), h2( i + vec2( 1, 0 ) ), f.x ), mix( h2( i + vec2( 0, 1 ) ), h2( i + 1.0 ), f.x ), f.y ); }
      void main() { vec2 p = vQ * vec2( 7.0, 3.5 ) + vSeed * 37.0 + vec2( uNsTime * 0.035, 0.0 ); float n = v2( p ) * 0.55 + v2( p * 2.1 + 5.0 ) * 0.28 + v2( p * 4.3 - uNsTime * 0.05 ) * 0.17;
        float e = 1.0 - smoothstep( 0.22, 1.0, length( vQ * vec2( 2.0, 2.0 ) ) ), a = vA * e * smoothstep( 0.22, 0.75, n + e * 0.25 ); if ( a < 0.004 ) discard;
        float s = max( dot( normalize( vSee ), uNsSunDir ), 0.0 ); vec3 c = mix( uNsHaze, uNsHazeSun, 0.30 * pow( s, 3.0 ) + 0.35 * pow( s, 18.0 ) );
        gl_FragColor = vec4( c, a );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'mist';
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 11;
  return { mesh, uniforms };
}
