// The sky: a light gradient dome around the camera.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { newMat } from './materials.js';
import { onFrame, ORDER } from '../loop.js';

export function createSky() {
  const geo = new THREE.SphereGeometry(2600, 24, 14);
  const material = newMat('sky', {
    uniforms: {
      uZenith: { value: new THREE.Color(0x5b8fb9) },
      uHorizon: { value: new THREE.Color(0xcde0da) },
      uGround: { value: new THREE.Color(0x9fb8b0) },
    },
    vertexShader:
      'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader:
      'uniform vec3 uZenith,uHorizon,uGround; varying vec3 vW; void main(){ float h = normalize(vW).y; vec3 col = h >= 0.0 ? mix(uHorizon, uZenith, pow(clamp(h,0.0,1.0), 0.55)) : mix(uHorizon, uGround, clamp(-h*4.0,0.0,1.0)); gl_FragColor = vec4(col, 1.0); }',
  });
  ctx.skyDome = new THREE.Mesh(geo, material);
  ctx.skyDome.renderOrder = -10;
  ctx.scene.add(ctx.skyDome);
  onFrame('sky', () => ctx.skyDome.position.copy(ctx.camera.position), ORDER.world);
}
