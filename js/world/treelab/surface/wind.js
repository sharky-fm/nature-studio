import { patchShader } from '../../../render/hooks.js'
import * as THREE from 'three'
import { pathShader, growthShader } from './timeline.js'
import { annualPrelude, annualMotion } from './year.js'
import { corollaShader } from './corolla.js'

// The same field is evaluated in the shadow and colour passes. Its low
// frequencies are continuous at forks. The second mode starts at the petiole.
const field = /* glsl */ `
uniform float tlTime;
uniform float tlWind;
uniform float tlWinterRange;
uniform vec3 tlTree;

vec3 treeDeflection(vec3 p) {
  float phase = tlTree.z;
  vec2 place = p.xz;
  #ifdef USE_INSTANCING
    place = (instanceMatrix * vec4(p, 1.)).xz;
  #endif
  float h = clamp(p.y / tlTree.x, 0., 1.);
  float a = .11 * sin(phase) + dot(place, vec2(.48, .31));
  float pulse = .39 + .33 * sin(tlTime * 1.36 - a)
    + .18 * sin(2.22 * tlTime + p.y - phase)
    + .12 * sin(tlTime * 3.34 - a * 2.3);
  float hm = h * h * (1.48 - .48 * h);
  vec3 flow = vec3(pulse, -.089 * pulse * pulse, .23 * sin(1.46 * tlTime + a));
  #ifdef USE_INSTANCING
    // Project world wind back onto the rotated axes of this crown.
    flow = vec3(dot(flow, normalize(instanceMatrix[0].xyz)),
      dot(flow, normalize(instanceMatrix[1].xyz)), dot(flow, normalize(instanceMatrix[2].xyz)));
  #endif
  return flow * hm * tlWind * tlTree.y;
}
`
const leafField = /* glsl */ `
attribute vec4 leafData;
uniform float tlNeedleLoad;
varying vec4 vBlade;

vec3 leafFlutter(vec3 p) {
  float a = leafData.y * 6.283185 + dot(p, vec3(3.63, 1.07, -1.57));
  // Short local gusts excite individual blades before the slower
  // whole-crown sweep. Slightly different periods avoid a common beat.
  float gust = .62+.38*sin(2.37*tlTime-dot(p.xz,vec2(1.31,.56))+tlTree.z);
  float tick = tlTime*(.916+.263*leafData.y);
  float w = sin(tick*6.1-a)+.36*sin(tick*11.4+a*2.81);
  float w2 = sin(tick*8.3+a);
  float twist = sin(tick*19.3-1.71*a)+.42*sin(tick*26.4+2.66*a);
  float flex = smoothstep(.086,.407,leafData.w);
  float torque = (.016*w+.044*(uv.x-.5)*twist)*flex;
  vec3 deflect = vec3(.017*w,.026*w2,.011*w2)+normal*torque;
  // Powder damps independent tip flutter, retaining low-frequency
  // branch motion and the same rooted shape in the shadow pass.
  float freeTip = 1.-.64*tlNeedleLoad;
  return deflect*leafData.w*tlWind*(.54+.92*gust)*freeTip;
}
`

export function windShader(shader, uniforms, leaves = false, deform = '', bloom = false, depth = false) {
  const growth = shader.defines?.TL_TIMELAPSE || uniforms.tlGrowthRef?.value
  Object.assign(shader.uniforms, uniforms)
  if (leaves) shader.uniforms.tlNeedleLoad = uniforms.tlNeedleLoad || { value: 0 }
  if (bloom) shader.uniforms.tlHabit = { value: 2 }
  const growthPrelude = growth ? pathShader : ''
  const growthBody = growth ? growthShader(leaves) : ''
  const bladeShader = leaves ? leafField + annualPrelude : ''
  const bloomShader = bloom ? '#define TL_BLOOM\n' + corollaShader : ''
  shader.vertexShader = growthPrelude + field + bladeShader + bloomShader + patchShader(shader.vertexShader, ['#include <begin_vertex>', `
    #include <begin_vertex>
    ${growthBody}
    ${leaves ? annualMotion : ''}
    ${deform}
    vec3 canopyPosition = transformed;
    transformed += treeDeflection(canopyPosition);
    ${leaves ? 'vBlade = leafData; transformed += leafFlutter(canopyPosition) * seasonalScale' + (growth ? ' * tlGrowthScale;' : ';') : ''}
  `])
  // MeshDepthMaterial has no fog stage.
  if (!depth) shader.vertexShader = patchShader(shader.vertexShader, ['#include <fog_vertex>', `
    #include <fog_vertex>
    #ifdef USE_FOG
      vFogDepth *= tlWinterRange;
    #endif
  `])
  if (bloom) shader.vertexShader = patchShader(shader.vertexShader, ['#include <beginnormal_vertex>', `
    #include <beginnormal_vertex>
    if (openingFlower()) objectNormal = openingNormal(objectNormal);
  `])
}

// A low cherry spray can brush the lens during a walk. Thin its pixel
// coverage over ten centimetres while retaining the original shadow.
// The zero limit leaves an ordinary close inspection fully visible.
export function trailCoverage(shader) {
  shader.fragmentShader = 'uniform float tlTrailLimit;\n' + patchShader(shader.fragmentShader, ['#include <alphatest_fragment>', `
      if (vViewPosition.z < tlTrailLimit) {
        float coverage = smoothstep(.105, .205, length(vViewPosition));
        float threshold = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
        if (coverage <= threshold) discard;
      }
    `])
}

export function shadowMaterial(uniforms, material, leaves = false, bloom = false) {
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: material.side,
    alphaTest: material.alphaTest,
    map: leaves ? material.map : null,
  })
  depth.name = leaves ? 'Foliage · shadow' : 'Bark · shadow'
  depth.onBeforeCompile = shader => windShader(shader, uniforms, leaves, '', bloom, true)
  depth.customProgramCacheKey = () => bloom ? 'tl-calyx-shadow' : leaves ? 'tl-blade-shadow' : 'tl-wood-shadow'
  return depth
}
