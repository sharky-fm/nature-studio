import { patchShader } from '../../../../render/hooks.js'
import * as THREE from 'three'
import { windShader, trailCoverage } from '../wind.js'

export const dragonPalette = {
  spring: [0x213e36, 0x60824f, 0xb2c87c],
  summer: [0x152f26, 0x4b6d4d, 0x8ea65f],
  autumn: [0x173c34, 0x647953, 0xbeb573],
  winter: [0x163932, 0x56765d, 0x9eb780],
}

// The leathery blade scatters some light on the underside. A much thinner
// margin and the fine channels on its waxy face pick up a grazing sun.
const light = /* glsl */ `
float dlThickness;
float dlWax;
float dlBlade;
void dracaenaLight(const in IncidentLight source, const in vec3 p,
    const in vec3 n, const in vec3 eye, const in vec3 coatNormal,
    const in LambertMaterial material, inout ReflectedLight result) {
  float nl = dot(n,source.direction);
  float wrap = saturate(.835 * nl + .201);
  float facing = saturate(-dot(eye,source.direction));
  float back = saturate(.148 - .832 * nl) * (.579 + .624 * facing * facing);
  float tr = back * (1. - .84 * dlThickness) * dlTransmission;
  vec3 sun = source.color * (wrap + tr * vec3(1.13,1.04,.71));
  result.directDiffuse += sun * BRDF_Lambert(material.diffuseColor);
  #ifndef DRAGON_DISTANT
    vec3 midway = normalize(source.direction + eye + vec3(1.e-6));
    float rim = 1. - saturate(dot(n,eye));
    float sheen = pow(saturate(dot(n,midway)), mix(34.,62.,dlWax));
    float catchSun = (.026+.126*rim*rim*rim)*sheen*saturate(1.21*nl);
    // A broad glancing reflection sits under the sharper wax glint.
    float wash = pow(saturate(dot(n,midway)),11.)*saturate(nl+.16);
    float shine = (catchSun*2.3+.036*wash)*dlWax*vBlade.z;
    result.directDiffuse += source.color * shine;
    float through = facing*facing*tr*(.32+.43*dlWax);
    result.directDiffuse += source.color * through * dlBlade * material.diffuseColor;
  #endif
}
#undef RE_Direct
#define RE_Direct dracaenaLight
`

const tissue = /* glsl */ `
dlBlade = 1.-step(.17,vRosette.x);
float dlV = vMapUv.y;
float dlU = abs(vMapUv.x * 2. - 1.);
float dlRim = smoothstep(.897,.995,dlU) * smoothstep(.016,.217,dlV);
float dlOld = vRosette.y;
float dlPhase = vBlade.y;
vec3 dlInk = mix(tlShade,tlMid,smoothstep(.08,.534,vBlade.x));
dlInk = mix(dlInk,tlBright,smoothstep(.51,.969,vBlade.x));
vec3 dlPattern = vec3(.61,0.,0.);
#ifndef DRAGON_DISTANT
  // The original leaf scan covers 26 mm. It repeats along the length of
  // each leaf, with a small offset to break up correlated bands.
  vec2 dlUV = vec2(vMapUv.x*.84 + .16*dlPhase, dlV*(10.4 + 2.2*dlPhase)+dlPhase);
  dlPattern = texture2D(map,dlUV,-.35).rgb;
  float dlStrand = smoothstep(.964,1.,dlU);
  float dlRib = 1.-smoothstep(.012,.073,dlU);
  float dlThreads = 0.;
  // Long splits and bruises sit on the dry shoulders. Distort the
  // parallel channels slightly, keeping the midrib and the outer wax
  // bloom continuous even on an oblique, strongly folded blade.
  vec2 dlFiberUV = vec2(vMapUv.x*.87+dlPhase*.32+.026*dlV, dlV*.934+.741*dlPhase);
  vec3 dlGrain = texture2D(map,dlFiberUV,-.32).rgb;
  float dlFacing = smoothstep(.13,.84,dlV+.14*(dlPhase-.5));
  float dlScuff = smoothstep(.29,.63,dlGrain.b+dlPattern.b*.72+.11*dlOld);
  float dlIvory = smoothstep(.779,1.,dlU+.063*(dlGrain.r-.62));
  float dlGlaze = dlFacing * (.33+.67*dlGrain.r) * (1.-dlScuff);
  float dlSharp = 1.-smoothstep(.021,.16,fwidth(dlU));
  if (dlSharp > .001 && vRosette.x < .17) {
    float dlPitch = (15.6 + 3.32*dlPhase) * dlU + .36*dlV + .43*dlPattern.r;
    float dlFurrow = sin(dlPitch);
    float dlFilament = sin(dlPitch * 2.463 + 3.*dlPhase);
    dlThreads = dlSharp * (.61*dlFurrow + .27*dlFilament + .12*sin(dlPitch*4.7+4.92*dlGrain.r));
  }
  dlInk *= clamp(1.+.92*(dlPattern.r-.62) + .24*dlPattern.g - .31*dlPattern.b + .11*dlThreads, .46,1.54);
  dlInk += vec3(.039,.069,.077) * ((.11+.57*dlPhase) * smoothstep(.1,.51,dlV));
  dlInk *= .56+.40*smoothstep(.053,.49,dlV)+.24*dlThreads+.14*dlPattern.r;
  dlInk = mix(dlInk,vec3(.69,.724,.372),.419*dlStrand+.122*dlRib);
  // The exposed blue-green surface has a pale powdery bloom.
  vec3 dlBloom = vec3(.158,.315,.281)*(.38+dlGrain.r+.25*dlThreads);
  dlInk = mix(dlInk,dlBloom,.42*dlGlaze);
  dlInk *= 1.+.21*(dlPhase-.5)+.87*(dlGrain.r-.56);
  float dlFold = smoothstep(.426,.587,vMapUv.x+.046*dlThreads);
  dlInk *= mix(vec3(.911,.891,.928),vec3(1.086,1.083,1.13),dlFold);
  dlInk *= 1.-.319*dlRib*(1.-dlScuff);
  dlInk = mix(dlInk,vec3(.431,.201,.043),dlScuff*.562);
  dlInk = mix(dlInk,vec3(.557,.394,.142),dlIvory*(.08+.35*dlOld)*dlFacing);
#endif
float dlFoot = 1.-smoothstep(.036,.133,dlV + .076*(dlPattern.r-.57) + .029*dlPhase);
float dlPapery = smoothstep(.875-.063*dlOld,1.047,dlV+.063*dlPhase+.047*dlPattern.b);
dlInk = mix(dlInk,vec3(.26,.035,.011),dlFoot*.82);
dlInk = mix(dlInk,vec3(.51,.319,.105),dlPapery * (.1+.55*dlOld*dlOld));
dlWax = .5+.41*dlPhase+.32*dlPattern.g;
#ifndef DRAGON_DISTANT
  dlWax *= (.76+.47*dlGlaze+.294*dlThreads)*(1.-.61*dlPapery);
  float dlRaw = smoothstep(.81,.961,dlV+.083*dlIvory-.13*dlGrain.r+.119*dlPhase);
  dlInk = mix(dlInk,vec3(.504,.222,.069)*(.62+.36*dlThreads+.83*dlGrain.r),
    dlRaw*smoothstep(.37,.884,dlOld));
#endif
dlThickness = saturate(.59 - .47*dlRim + .277*dlFoot + .063*dlPattern.g);
if (vRosette.x > .17) {
  dlInk = mix(vec3(.133,.044,.014),vec3(.629,.365,.107),.13+.41*dlV+.42*dlPhase);
  dlInk *= .75+.39*dlPattern.r;
  dlThickness = .48;
  dlWax = .18;
  if (vRosette.x > .5) {
    dlInk = mix(vec3(.152,.109,.021),vec3(.503,.229,.043),dlV);
    dlThickness = .878;
    if (vRosette.x > .83) {
      float dlRipe = smoothstep(.37,.96,dlOld);
      dlInk = mix(vec3(.781,.132,.011),vec3(.493,.009,.004),dlRipe);
      dlInk *= (.76 + .29*dlV) * (1. - .64*(1.-smoothstep(.002,.055,dlV)));
      dlWax = 1.46;
      dlThickness = .975;
    }
  }
}
diffuseColor.rgb = dlInk * (.16 + .883*vBlade.z);
`
const gloss = /* glsl */ `
#ifndef DRAGON_DISTANT
  // Resolve the transverse slope from the blade chart. This rounds
  // over the cuticle near each shoulder while leaving the fruit alone.
  vec3 dlGx = dFdx(-vViewPosition), dlGy = dFdy(-vViewPosition);
  vec3 dlAcross = dlGx*dFdy(dlV)-dlGy*dFdx(dlV);
  float dlDet = dFdx(vMapUv.x)*dFdy(dlV)-dFdy(vMapUv.x)*dFdx(dlV);
  vec3 dlAxis = dlAcross*sign(dlDet) * inversesqrt(max(1.e-22,dot(dlAcross,dlAcross)));
  float dlSide = (vMapUv.x*2.-1.)*(gl_FrontFacing ? 1. : -1.);
  float dlChannel = dlSide * (.17+.19*smoothstep(.64,.96,dlU)) + .062*dlThreads;
  normal = normalize(normal + dlAxis*(dlChannel*dlBlade*dlSharp));
  if (vViewPosition.z < 3.9) {
    float dlSkin = (.000126*dlPattern.g + .000047*dlPattern.r + .000179*dlRib + .000238*dlThreads + .000105*dlGrain.r)
      * (1.-smoothstep(.63,3.9,vViewPosition.z));
    vec3 gx = dlGx, gy = dlGy;
    vec3 dx = cross(gy,normal), dy = cross(normal,gx);
    float dlArea = dot(gx,dx);
    vec3 dlSlope = dx*dFdx(dlSkin)+dy*dFdy(dlSkin);
    normal = normalize(normal - sign(dlArea) * dlSlope / max(abs(dlArea),1.e-11));
  }
#endif
`

const scattering = /* glsl */ `
float dlFresnel = 1. - saturate(dot(normal,normalize(vViewPosition)));
float dlSubtle = dlWax * dlFresnel * dlFresnel;
totalEmissiveRadiance += .057 * diffuseColor.rgb * vBlade.z
  + vec3(.016,.028,.029) * dlSubtle * vBlade.z;
#ifndef DRAGON_DISTANT
  vec3 dlSky = normalize(viewMatrix[1].xyz);
  float dlDay = smoothstep(-.082,.21,tlSun.y);
  float dlUp = saturate(.45+.55*dot(normal,dlSky));
  float dlPolish = saturate(dot(reflect(-normalize(vViewPosition),normal),dlSky));
  float dlFilm = (.021+.136*pow(dlPolish,5.))*(.79+.49*dlSubtle)*dlWax;
  vec3 dlGold = vec3(.238,.173,.071)*dlIvory*dlFacing;
  vec3 dlSoft = diffuseColor.rgb*vec3(.212,.27,.162)*(.11+.89*dlUp);
  float dlRind = step(.83,vRosette.x);
  totalEmissiveRadiance += dlDay*vBlade.z*(
    dlBlade*(dlSoft + dlGold*.53 + vec3(.49,.77,1.)*dlFilm*dlGlaze) +
    dlRind*(dlInk*.061+vec3(.85,.67,.5)*pow(dlPolish,26.)*.49));
#endif
`

export function bladeMaterial(uniforms, map, distant) {
  const material = new THREE.MeshLambertMaterial({
    map, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, fog: true,
  })
  material.name = 'Leaves · dragon tree'
  material.customProgramCacheKey = () => distant ? 'tl-dragon-far' : 'tl-dragon-swords'
  material.onBeforeCompile = shader => {
    windShader(shader,uniforms,true)
    if (!distant) trailCoverage(shader)
    shader.uniforms.dlTransmission = { value: .94 }
    shader.vertexShader = 'attribute vec2 rosette; varying vec2 vRosette;\n'+patchShader(shader.vertexShader, ['#include <begin_vertex>','#include <begin_vertex>\nvRosette = rosette;'])
    shader.fragmentShader = (distant ? '#define DRAGON_DISTANT\n' : '') + `
      varying vec4 vBlade;
      varying vec2 vRosette;
      uniform vec3 tlShade, tlMid, tlBright, tlSun;
      uniform float dlTransmission;
    ` + patchShader(shader.fragmentShader, ['#include <lights_lambert_pars_fragment>','#include <lights_lambert_pars_fragment>\n'+light],
      ['#include <map_fragment>',tissue],
      ['#include <normal_fragment_maps>',gloss],
      ['#include <emissivemap_fragment>',scattering])
  }
  return material
}
