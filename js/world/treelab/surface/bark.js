import { patchShader } from '../../../render/hooks.js'
import { acquire } from './sprays.js'
import * as THREE from 'three'
import { windShader } from './wind.js'
import { basalGLSL } from '../garden/basal.js'
import { getBarkTextures, getBarkMap, getFurrows, trackSurfaceMaps } from './textures.js'

const common = /* glsl */ `
varying vec3 vWoodPos;
varying vec3 vWoodN;
varying vec4 vBark;
varying vec2 vWeather;
#ifdef TL_MOMIJI
  varying vec3 vCorkUv;
#endif
`
const dataVertex = /* glsl */ `
vWoodPos = transformed;
vWoodN = normal;
vBark = barkData;
#ifdef TL_MOMIJI
  // Keep fine longitudinal striae registered to their own points on
  // the bark, independently of the changing radius during growth.
  vCorkUv = vec3(vMapUv,branchId == tlStem ? .21 : 1.);
#endif
#if defined(TL_TIMELAPSE) && !defined(TL_DRAGON)
  // Match the rest-pose circumference reached when editing resumes.
  // Axial distance is measured from the birth node for either pose.
  vBark.x *= tlGrowthScale;
  vMapUv.x *= tlGrowthScale;
#endif
#ifdef TL_DRAGON
  // The amber wound uses its own fixed rest-space projection.
  vWoodPos = position;
#endif
// A living trunk has partly overgrown knots. Only severed axes expose
// end grain. Keep this classification local to the shader.
if (branchId == tlStem) vBark.z = -barkData.z;
`
const baseUniforms = /* glsl */ `
uniform float tlMoisture;
uniform float tlPatina;
uniform float tlCallus;
uniform float tlSnow;
uniform vec3 tlOak;
uniform vec2 tlTile;
uniform vec2 tlHabitat;
uniform vec3 tlDetail;
#if defined(TL_FICUS) || defined(TL_DRAGON) || defined(TL_KURO) || defined(TL_MOMIJI)
  uniform vec3 tlSun;
#endif
#if defined(TL_DRAGON) || defined(TL_MOMIJI) || defined(TL_KURO) || defined(TL_FICUS)
  uniform sampler2D tlIslands;
#endif
#ifdef TL_DRAGON
  uniform sampler2D tlResin;
  uniform vec4 tlBreach;
#endif
#if defined(TL_SEQUOIA_RIDGE) || defined(TL_PINE_RIDGE) || defined(TL_MAPLE_RIDGE)
  uniform sampler2D tlFurrows;
#endif
`
const atlas = /* glsl */ `
uniform sampler2D tlCork;
uniform sampler2D tlMoss;
uniform sampler2D tlMossNormal;
uniform sampler2D tlCrust;
#ifdef TL_SEQUOIA
  uniform sampler2D tlFurrows;
#endif

#if defined(TL_MOMIJI) || defined(TL_SALIX)
  // A vertical projection collapses into streaks on folded roots. Use
  // three metric charts for the moss, blended on the normal of the wood.
  // A common footprint on the bark keeps these layers registered.
  // Explicit mip levels avoid repeated anisotropic filtering on all axes.
  vec3 bedChart(sampler2D field, vec3 p, float lod, vec3 w) {
    return w.x*textureLod(field,p.zy,lod).rgb
         + w.y*textureLod(field,p.xz,lod).rgb
         + w.z*textureLod(field,p.xy,lod).rgb;
  }
#endif
vec3 oakWorld(vec3 p, vec3 weight) {
  vec3 a = texture2D(map, p.zy).rgb;
  vec3 b = texture2D(map, p.xz).rgb;
  vec3 c = texture2D(map, p.xy).rgb;
  return a * weight.x + b * weight.y + c * weight.z;
}
`
const stains = /* glsl */ `
uniform vec2 tlHabitat;
uniform vec3 tlPixel;
varying float vTwigFill;
// A continuous three-dimensional noise field breaks up stains on old boles.
float weathering(vec3 p) {
  vec3 i = floor(p);
  vec3 t = fract(p);
  t = t * t * (3. - 2. * t);
  vec4 cell = dot(i, vec3(1., 79., 173.)) + vec4(0., 79., 173., 252.);
  vec4 knots = mix(fract(sin(cell) * 2613.54), fract(sin(cell + 1.) * 2613.54), t.x);
  vec2 layer = mix(knots.xz, knots.yw, t.y);
  return mix(layer.x, layer.y, t.z);
}
`
// A real terminal shoot can project to a fraction of a pixel. Expand only
// its visible silhouette. Keep the original metric radii in shadows and glTF.
const projectTwig = /* glsl */ `
#include <project_vertex>
float apparentRadius = barkData.x;
#ifdef TL_TIMELAPSE
  apparentRadius *= tlGrowthScale;
#endif
float radiusPixels = apparentRadius * projectionMatrix[1][1] * .5 * tlPixel.y
  / max(.0001, gl_Position.w);
float correction = max(0., tlPixel.z - radiusPixels) * (1. - smoothstep(.018, .037, apparentRadius));
#ifdef TL_FICUS
  // A few copper hairs at the tips of the aerial roots are narrower
  // than a pixel. Keep them continuous against a bright gap in the sky.
  float ffTip = smoothstep(.425,.602,-barkData.w) * step(.1,tlPixel.z);
  correction = mix(correction,max(0.,.811-radiusPixels),ffTip);
#endif
#ifdef TL_TIMELAPSE
  correction *= smoothstep(.0001, .018, tlGrowthScale);
#endif
vec3 outlineNormal = transformedNormal / max(.0001, length(transformedNormal));
// Four-sided twigs are narrowest on the diagonal. Compensate for this and
// oblique normals, then tint the added area as a partially covered pixel.
float bare = smoothstep(.64,.82,tlPixel.z);
#ifdef TL_FICUS
  bare = max(bare,.694*ffTip);
#endif
vec2 silhouette = outlineNormal.xy / mix(1., max(.82,length(outlineNormal.xy)), bare);
gl_Position.xy += silhouette * (2. * correction * gl_Position.w) / tlPixel.xy;
vTwigFill = bare * smoothstep(.02,.88,correction);
`

const skin = /* glsl */ `
// UV coordinates are arclengths in metres. The ends of a circumference
// slice are +/- pi * radius. Fade those edges and flared collars into the
// same object-space bark field so a fork doesn't reveal two UV seams.
vec3 nOak = normalize(vWoodN);
vec3 wOak = nOak * nOak;
wOak *= wOak;
wOak /= max(.0001, dot(wOak, vec3(1.)));
float barkSeam = smoothstep(.62, .965, abs(vMapUv.x) / max(.0001, PI * vBark.x));
float bridge = max(barkSeam, smoothstep(.09, .74, vBark.w));
// Young bark is smoother and warmer. Weathering follows specimen age equally
// on a static edit, in a replay and on the short-lived nursery branches.
float mature = smoothstep(.0055, .065, vBark.x) * (.26 + .74 * tlPatina);
vec3 fieldP = vWoodPos * tlHabitat.y;
float dry = vWeather.x;
float pits = vWeather.y;
vec2 grainUv = vMapUv * tlTile + (vec2(dry, pits) - .5) * vec2(.088, .034);
vec3 fine = texture2D(map, grainUv).rgb;
#if defined(TL_KURO) && defined(USE_NORMALMAP_TANGENTSPACE) && !defined(USE_TANGENT)
  // At arm's length the high shoulders of the scales sit in front of
  // each dark split. Infer the first few mm of relief from the same
  // plate used by the normal and gloss maps, at grazing angles only.
  float kpNear = 1. - smoothstep(.77,2.71,vViewPosition.z);
  mat3 kpFrame = getTangentFrame(-vViewPosition, normalize(vNormal), grainUv);
  vec2 kpView = (normalize(vViewPosition) * kpFrame).xy;
  vec2 kpDx = dFdx(grainUv), kpDy = dFdy(grainUv);
  float kpLift = kpNear * mature * (1.-bridge) * smoothstep(.045,.17,vBark.x);
  if (kpLift > .001) {
    vec2 kpOffset = kpView * (.0096 * kpLift);
    vec2 kpGuess = grainUv - kpOffset * (1.-smoothstep(.007,.148,fine.g));
    float kpDeep = textureGrad(map,kpGuess,kpDx,kpDy).g;
    grainUv -= kpOffset * (1.-smoothstep(.006,.142,.53*kpDeep+.47*fine.g));
    fine = textureGrad(map,grainUv,kpDx,kpDy).rgb;
  }
#endif
vec3 base = oakWorld(vWoodPos * vec3(tlTile.x, tlTile.y, tlTile.x), wOak);
vec3 bark = mix(fine, base, .23 + .77 * bridge) * tlOak * (.68 + .49 * dry + .15 * pits);
#ifdef TL_KURO
  float kpSnag = smoothstep(.21,.47,-vBark.w);
  float kpWeather = smoothstep(.34,.914,-vBark.w);
  vec3 kpScales = mix(fine,base,.119+.881*bridge);
  float kpRelief = smoothstep(.006,.133,kpScales.g);
  vec3 kpTint = mix(vec3(.86,.676,.547),vec3(1.126,1.108,1.084),kpRelief);
  vec3 kpBole = kpScales * kpTint * tlOak * (.67+.63*dry+.148*pits);
  vec3 kpShoot = vec3(.115,.073,.032)*(.692+2.19*kpScales.r+.42*pits);
  bark = mix(kpShoot,kpBole,.12+.88*mature);
#endif
#ifdef TL_MOMIJI
  float mpLower = 1.-smoothstep(.227,.83,vWoodPos.y+.134*(pits-.52));
  float mpBank = mpLower*smoothstep(.022,.103,vBark.x)*tlPatina;
  vec3 mpLichen = vec3(.385,.162,.031);
#endif
#if defined(TL_MOMIJI) || defined(TL_SALIX)
  vec3 mpDx = dFdx(fieldP), mpDy = dFdy(fieldP);
  float mpMip = .5*log2(max(1.e-10,max(dot(mpDx,mpDx),dot(mpDy,mpDy)))) + 9.83;
  // The smallest twigs carry no moss. Start with the mean of each
  // material and fade in its full detail before the stem can carry a pad.
  vec3 crust = vec3(.165,.158,.103);
  vec3 stipple = crust;
  vec3 velvet = vec3(.074,.139,.012);
  vec3 softBark = vec3(0.,0.,1.);
  float mpTexture = smoothstep(.009,.018,vBark.x);
  if (mpTexture > 0.) {
    crust = mix(crust,bedChart(tlCrust,1.71*fieldP,mpMip+.774,wOak),mpTexture);
    stipple = mix(stipple,bedChart(tlCrust,5.39*fieldP+.377,mpMip+2.43,wOak),mpTexture);
    #ifdef TL_MOMIJI
      vec3 mpIslands = fieldP*1.63 + .145*vWeather.xyx + .009*base;
      mpLichen = mix(mpLichen,bedChart(tlIslands,mpIslands,mpMip+.513,wOak),mpTexture);
    #endif
    velvet = bedChart(tlMoss,2.773*fieldP,mpMip+1.471,wOak);
    softBark = bedChart(tlMossNormal,2.773*fieldP,mpMip+1.471,wOak)*2.-1.;
  }
#else
vec2 mossUv = vec2(fieldP.x + .676 * fieldP.z, fieldP.y - .438 * fieldP.z) * 1.68;
vec3 crust = texture2D(tlCrust, mossUv).rgb;
vec3 stipple = texture2D(tlCrust, (mossUv.yx + fieldP.xz * .71) * 3.24).rgb;
vec2 feltUv = (mossUv + .09 * fieldP.xz) * 1.69;
vec3 velvet = texture2D(tlMoss, feltUv).rgb;
#endif
// Plate shoulders, breaks and peeling cambium. Use the longitudinal
// chart for a limb, then the same 3D sample across both sides of a fork.
// Derive relief from this combined height after blending, so the normal
// cannot flip at the chart cut, even on a nearly horizontal branch.
float plateAge = smoothstep(.012,.076,vBark.x)*tlPatina;
vec3 cork = vec3(.54,.5,.5);
vec2 corkUV = grainUv*vec2(1.367,.787);
vec3 barkSpace = vWoodPos * vec3(tlTile.x*1.367,tlTile.y*.787,tlTile.x*1.367);
vec2 corkDX = dFdx(corkUV), corkDY = dFdy(corkUV);
vec3 csX = dFdx(barkSpace), csY = dFdy(barkSpace);
if(plateAge>.001) {
  cork = textureGrad(tlCork,corkUV,corkDX,corkDY).rgb;
  if(bridge>.001) {
    vec3 wrap = textureGrad(tlCork,barkSpace.zy,csX.zy,csY.zy).rgb*wOak.x
              + textureGrad(tlCork,barkSpace.xz,csX.xz,csY.xz).rgb*wOak.y
              + textureGrad(tlCork,barkSpace.xy,csX.xy,csY.xy).rgb*wOak.z;
    cork = mix(cork,wrap,bridge);
  }
}
float raw = dot(crust, vec3(.27, .61, .12));
float flecks = dot(stipple, vec3(.33));
float water = tlMoisture * .83 + .073;
float foot = 1. - smoothstep(.025, .53, vWoodPos.y);
float niche = .42 * nOak.y + .21 * vBark.w + .11 * foot + .16 * nOak.x;
float bed = .29 * (dry - .54) + .18 * (pits - .49);
float slope = water + niche + bed + (raw - .154) * .92 + (flecks - .163) * .61;
#ifdef TL_MOMIJI
  // Damp, inclined limbs collect a thicker seam of moss on top. The
  // near-vertical bole and exposed shoulders of roots stay partly bare.
  float mpBase = 1.-smoothstep(.126,.926,vWoodPos.y+.19*(dry-.5));
  float mpCup = smoothstep(.025,.19,vBark.x) * (.48+.52*dry);
  float mpArm = smoothstep(.052,.103,vBark.x) * smoothstep(.68,1.36,vWoodPos.y);
  slope += (.052+.086*mpCup+.084*mpArm)*(1.-mpBase) - .097*mpBase + .114*(pits-.5);
#endif
float mossMask = smoothstep(.604, .86, slope) * smoothstep(.012, .046, vBark.x) * tlHabitat.x * tlPatina;
#ifdef TL_SALIX
  // Keep raised grey scales and the reddish clefts between them on the
  // old bank-side stem. Only the wet lower surfaces carry a dark tide line.
  float swHeel = 1.-smoothstep(.022,.783,vWoodPos.y+.36*(dry-.54)+.196*(raw-.164));
  float swOld = smoothstep(.034,.168,vBark.x)*tlPatina;
  float swThin = 1.-smoothstep(.007,.071,vBark.x);
  vec3 swPlates = mix(fine,base,.121+.879*bridge);
  vec3 swTone = mix(vec3(.846,.593,.39),vec3(1.073,1.071,1.056),
    smoothstep(.018,.311,swPlates.g+.062*(pits-.53)));
  bark = mix(bark,swTone*swPlates*tlOak*(.498+.73*dry+.164*pits),swOld);
  bark *= mix(vec3(1.),vec3(.492,.442,.337),swHeel*swOld*(.38+.62*tlMoisture));
  vec3 swShoot = vec3(.229,.154,.058)*(.41+.557*dry+1.03*base.g);
  bark = mix(bark,swShoot,swThin);
  // Fine cork pores and longitudinal streaks are visible on a young
  // flexible shoot close to the camera. Measure them in stem UV metres
  // to keep their scale independent of projected size and distance.
  float swLens = swThin*(1.-smoothstep(.49,1.15,vViewPosition.z));
  vec2 swBlister = vec2(0.);
  vec2 swStriation = vMapUv*vec2(6.7,1.69);
  vec2 swDx = dFdx(swStriation), swDy = dFdy(swStriation);
  if(swLens>.003) {
    vec2 swCell = vMapUv*vec2(232.,148.);
    vec2 swGrid = floor(swCell);
    vec3 swDapple = fract(swGrid.xyx*vec3(.1279,.1137,.1379));
    swDapple += dot(swDapple, swDapple.yzx+17.87);
    vec3 swSeed = fract((swDapple.xxy+swDapple.yzz)*swDapple.zyx);
    vec2 swP = (fract(swCell)-.196-.608*swSeed.xy)*vec2(9.24,6.68);
    swP.x += .109*swP.y;
    float swRadius = length(swP);
    float swSparse = smoothstep(.61,.81,swSeed.z)*(1.-barkSeam);
    float swOuter = (1.-smoothstep(.743,1.394,swRadius))*swSparse;
    float swInner = (1.-smoothstep(.35,.892,swRadius))*swSparse;
    vec3 swStripe = textureGrad(map,swStriation+.045*vWeather,swDx,swDy).rgb;
    vec3 swBough = mix(vec3(.103,.061,.021),vec3(.241,.161,.039),.46*dry+.52*pits);
    swBough *= .756+.692*swStripe.g+.263*raw;
    swBough *= 1.-.327*swOuter;
    swBough = mix(swBough,vec3(.477,.314,.141),swInner);
    bark = mix(bark,swBough,swLens);
    swBlister = swP * swOuter * .226 * swLens;
  }
  mossMask *= .704+.192*swHeel-.144*swOld;

  // Raised silver-grey plates remain visible above the damp willow roots.
  // Crevices darken toward the bank and carry an interrupted seam of moss.
  float swLow = (1.-smoothstep(.347,1.28,vWoodPos.y+.202*(dry-.48)))*swOld;
  float swSoil = 1.-smoothstep(-.047,.215,vWoodPos.y+.126*(pits-.52)+.088*(raw-.154));
  float swWet = swLow*swSoil*smoothstep(.12,.84,tlMoisture);
  float swRidge = smoothstep(.054,.315,swPlates.g+.033*(dry-.54)+.117*(raw-.166));
  float swPool = smoothstep(.165,.443,raw+.738*flecks+.237*(pits-.56)-.104*swRidge);
  mossMask *= 1.-swLow*(.764-.427*swPool);
  vec3 swSplit = mix(vec3(.674,.443,.291),vec3(1.331,1.199,1.091),swRidge);
  bark *= mix(vec3(1.),swSplit,swLow);
#endif
#ifdef TL_MOMIJI
  mossMask *= .977 - mpBase*(.235+.24*dry+.09*mpCup);

  // The same sheltered side of a horizontal elbow that carries most
  // cushions holds a thin continuation of the moss in damp crevices.
  float mpFurrow = smoothstep(.63,.984,1.56*(1.-vBark.y)+.41*(1.-fine.g)+.38*pits);
  float mpMist = (.16*mpFurrow + .57*(dry-.52)+ .49*(pits-.5));
  float mpDrain = smoothstep(-.214,.51,nOak.y+.18*nOak.x+mpMist);
  float mpRain = smoothstep(.14,.71,tlMoisture)*tlPatina;
  float mpShadow = smoothstep(.079,.241,.81-vBark.y+.13*dry);
  float mpYear = smoothstep(.019,.064,vBark.x) * mpRain;
  float mpCushion = smoothstep(.471,.95,.71*mpDrain+.203*mpFurrow+.364*pits+.47*(raw-.183));
  // Keep small scars and pale flecks between the cushions and let the
  // damp margin break up before the sunlit bark on each side.
#ifdef TL_OLD_MAPLE
  mossMask = mix(mossMask,max(mossMask*.696,mpCushion),mpYear*.926);
  mossMask *= .948+.052*mpShadow;
#else
  // Retain exposed ridges and warm bark between damp pads in the lower fork.
  float mpColony = smoothstep(.382,.779,.84*pits+.83*(raw-.16)+.71*(flecks-.17)+.218*mpShadow);
  float mpFringe = max(.56*mossMask,mpCushion*(.264+.736*mpColony));
  mossMask = mix(mossMask,mpFringe,mpYear*mpLower*.829);

#endif

#endif
#ifdef TL_FICUS
  // A strand starts as a fine reddish aerial root. It develops pale
  // corky skin and, eventually, the grey surface of a supporting column.
  float ffAge = smoothstep(.018,.152,vBark.x) * (.33+.67*tlPatina);
  float ffColumn = smoothstep(.012,.093,-vBark.w);
  float ffYoung = smoothstep(.23,.808,-vBark.w);
  float ffHair = smoothstep(.887,.953,-vBark.w);
  float ffWet = (1.-smoothstep(.065,.806,vWoodPos.y+.24*(pits-.54)+.163*(raw-.155))) *
    tlPatina * (.17+.83*tlMoisture);
  vec3 ffFiber = mix(fine, base, .139+.861*bridge);
  float ffInk = dot(ffFiber*tlOak,vec3(.24,.617,.143));
  float ffWarm = clamp(.619*pits+.377*dry+.177*raw,0.,1.);
  float ffFace = clamp(.076+2.49*ffInk+.308*(dry-.52)+.541*(raw-.163),0.,1.);
  vec3 ffSkin = mix(vec3(.147,.107,.076),vec3(.354,.324,.296),ffWarm);
  ffSkin *= .263+1.57*ffFace;
  ffSkin *= .87+.238*smoothstep(.11,.55,nOak.x-.269*nOak.y+.416*dry);
  ffSkin = mix(ffSkin,ffSkin*vec3(1.168,1.071,.977),ffColumn);
  vec3 ffTender = mix(vec3(.063,.029,.013),vec3(.289,.138,.067),ffFace);
  vec3 ffCopper = mix(vec3(.307,.069,.021),vec3(.591,.188,.049),ffWarm);
  ffTender = mix(ffTender,ffCopper,.348*ffYoung+.652*ffHair);
  bark = mix(ffTender,ffSkin,max(.064,ffAge*(1.-ffYoung)));
  mossMask *= (.436+.228*foot+.256*max(0.,nOak.y)) * (1.-ffYoung);
#endif
// Fresh cambium and the exposed face are clear of moss. The old lower
// margin of the cut retains its weathering while the collar rolls over.
float callus = tlCallus * smoothstep(.001, .017, vBark.z);
mossMask *= 1. - callus;
// Interrupt the margin with dry flakes. Retain moss in the hollows
// before the upper surfaces become wet enough to carry it too.
float colony = .62*cork.b+.38*cork.g+1.47*(flecks-.169);
mossMask = clamp(mossMask + plateAge*mossMask*(1.-mossMask)*
  (2.64*(colony-.52)+1.64*(.48-cork.r)),0.,1.);
float shear = plateAge*(1.-.83*mossMask)*(1.-callus);
#if defined(TL_FICUS) || defined(TL_DRAGON) || defined(TL_SEQUOIA)
  shear *= .33;
#elif !defined(TL_MOMIJI)
  shear *= .647;
#endif
float plateLip = smoothstep(.16,.54,cork.r+.18*(base.g-.19));
bark *= mix(vec3(1.),vec3(.49,.406,.379) + .63*plateLip
    + .389*(cork.g-.5),shear);
float lichen = smoothstep(.021, .17, crust.g - crust.b + .32 * (flecks - .18))
  * smoothstep(.12, .58, raw) * mature * tlMoisture * tlPatina;
vec3 lichens = mix(bark, crust * vec3(.85, .9, .77), .78 * lichen);
vec3 mossTint = mix(vec3(.042, .056, .013), vec3(.141, .166, .029),
  smoothstep(.032, .38, raw * .74 + flecks * .63));
vec3 mossColor = (velvet * vec3(1.23, .86, .74) + mossTint * .54) * (.70 + 1.87 * flecks);
#ifdef TL_KURO
  // Salt-exposed older bark carries dry, pale foliose patches. Leave
  // a warm band along the shoulders, and bare wood on the snags.
  vec2 kpUV = vec2(vWoodPos.x+.591*vWoodPos.z,vWoodPos.y-.328*vWoodPos.z);
  vec3 kpFlake = texture2D(tlIslands, kpUV*2.31 + .07*vWeather).rgb;
  float kpMist = smoothstep(.14,.81,.69*dry+.388*pits+.09*nOak.y)*mature;
  vec3 kpCrust = vec3(.297,.299,.221)*(.42+1.93*flecks+.47*raw);
  lichens = mix(lichens,kpCrust,kpMist*(.217*kpFlake.r+.84*kpFlake.g));
  lichens *= 1.-.32*kpFlake.b*kpMist;
  lichens *= mix(vec3(1.),vec3(.791,.66,.596),foot*tlPatina);
  mossMask *= 1.-kpSnag;
#endif
#ifdef TL_MOMIJI

  // Pale exfoliating scales are cooler than newly exposed tissue.
  float mpPatina = smoothstep(.21,.76,.41*cork.g+.37*dry+.27*(pits-.5)+.657*(raw-.16)+.29*cork.b+.33*(flecks-.15));
  float mpFrost = shear * mpPatina * plateLip;
  float mpAsh = dot(lichens,vec3(.29,.61,.10));
  lichens = mix(lichens,mpAsh*vec3(1.13,1.32,1.546),mpFrost);
  float mpCrust = (.21+.69*smoothstep(.29,.766,dry+.24*(raw-.19))) * mature;
  vec3 mpFlake = vec3(.386,.362,.228) * (.62+1.46*flecks+.43*raw);
  vec3 mpStain = vec3(.108,.099,.043) * (.51+.94*dry+.74*raw);
  // A local contrast increase in the fissures preserves the fine pore
  // relief in shade without lifting the entire shaft.
  lichens *= .742+1.21*min(.56,fine.g);
  lichens = mix(lichens,mpStain,mpCrust*.63*mpLichen.r);
  lichens = mix(lichens,mpFlake,mpCrust*.94*mpLichen.g);
  lichens *= 1.-mpCrust*.59*mpLichen.b;
  lichens *= mix(vec3(1.),vec3(.792,.753,.728),mpBase*tlPatina);
#ifdef TL_OLD_MAPLE

  // Sun-bleached flakes on the lowest metre of the oldest tree. Leave
  // the moss and fresh breaks alone and keep the youngest poses smooth.
  float mpWorn = (1.-smoothstep(.674,1.327,vWoodPos.y + .36*(pits-.54))) *
    smoothstep(.036,.164,vBark.x) * tlPatina;
  float mpPeel = smoothstep(.274,.752,.63*dry+.37*pits+.42*(fine.g-.202));
  float mpSilver = dot(lichens,vec3(.271,.57,.159));
  vec3 mpOlder = mix(lichens,mpSilver*vec3(1.083,1.02,.97),.178+.191*mpPeel);
  lichens = mix(lichens,mpOlder*(1.059+.302*mpPeel),mpWorn);
#endif

  mossColor = mossColor * vec3(1.18,.918,.794) + vec3(.009,.007,.003);
  mossColor *= .82 + .32*dry + .18*mpLichen.g;
#endif
#ifdef TL_MOMIJI
    // Individual sunlit tips stand against damp, dark margins. Bias the
    // pigmentation here to the olive tones at the edge of the moss bank.
    float mpDapple = smoothstep(.118,.448,.71*velvet.g+.97*stipple.g+.35*raw);
    mossColor *= mix(vec3(1.),mix(vec3(.697,.713,.628),vec3(1.168,1.238,.924),mpDapple),mpBank);
  #endif
#ifdef TL_FICUS
  // Small groups of pale, peeling scales, with interrupted darker spots
  // in their centres. Chart them across confluent roots in object space.
  vec3 ffUV = vWoodPos*vec3(1.073,.819,1.073)+.132*vWeather.xyx+.072*base;
  vec3 ffSpots = wOak.x*texture2D(tlIslands,ffUV.zy).rgb
               + wOak.y*texture2D(tlIslands,ffUV.xz).rgb
               + wOak.z*texture2D(tlIslands,ffUV.xy).rgb;
  float ffLedge = smoothstep(-.104,.673,.47*nOak.z+.35*nOak.y+.697*ffWarm);
  float ffDry = smoothstep(1.14,6.38,vWoodPos.y+.191*raw);
  float ffFlake = ffAge*(.118+.664*smoothstep(.24,.731,ffWarm+.351*(raw-.163)));
  ffFlake *= (.657+.343*ffLedge)*(.768+.232*ffDry)*(1.-.347*ffYoung);
  vec3 ffLight = vec3(.458,.423,.335)*(.593+1.521*flecks+.693*raw);
  vec3 ffStain = vec3(.083,.087,.041)*(.412+1.264*dry+.259*flecks);
  lichens = mix(lichens,ffStain,ffFlake*.67*ffSpots.r);
  lichens = mix(lichens,ffLight,ffFlake*.99*ffSpots.g);
  lichens *= 1.-ffFlake*.792*ffSpots.b;
  mossColor *= vec3(1.028,.856,.617)*(.647+.592*dry);
#endif
vec3 oakColor = mix(lichens, mossColor, mossMask * .97);
#ifdef TL_FICUS
  // Porous older buttresses darken at the ground. Keep the fine
  // descending strands above them smooth and copper-coloured.
  float ffShade = .636+.364*smoothstep(.22,.751,pits+.272*raw);
  float ffGrown = 1.-smoothstep(.421,.477,-vBark.w);
  float ffSole = 1.-smoothstep(.013,.225+.122*ffColumn,
    vWoodPos.y+.127*(dry-.49)+.093*(ffWarm-.58));
  float ffHeel = ffAge*ffGrown*ffSole*(.701+.261*ffWet);
  ffWet *= .712+.288*max(ffColumn,ffSole);
  float ffMud = saturate(.662+1.883*(.76-vBark.y)+.697*(pits-.4));
  vec3 ffEarth = mix(vec3(.372,.266,.203),vec3(.921,.795,.681),1.-ffMud);
  oakColor *= mix(vec3(1.),ffEarth,ffHeel);
  float ffFlute = smoothstep(.077,.514,ffAge) * smoothstep(.153,.681,vWoodPos.y);
  oakColor *= 1.+ffFlute*clamp((ffFace-.377)*.34,-.118,.169);
  oakColor *= mix(vec3(1.),vec3(.514,.336,.249)*ffShade,ffWet);
#endif
#ifdef TL_SALIX
  // The lower margin catches wet silt without tinting the upper canopy.
  oakColor *= mix(vec3(1.),mix(vec3(.531,.433,.326),vec3(.745,.703,.644),swRidge),swWet);
#endif
#ifdef TL_MOMIJI

  // Saturated lower bark scatters little light. Let the darkened wood
  // disappear into the soil while individual ridges keep their relief.
  float mpGround = 1.-smoothstep(-.049,.198,vWoodPos.y+.085*(dry-.52)+.041*(flecks-.179));
  float mpScour = smoothstep(.251,.847,.58*pits+.226*dry+.53*stipple.g);
  float mpShelter = max(mpFurrow*.68,mpShadow*.47) * (.25+.75*mpGround);
  vec3 mpWet = mix(vec3(.907,.929,.938),vec3(.431,.412,.363),mpGround);
  vec3 mpSaturated = mpWet*(1.055-.38*mpShelter-.21*mpGround*mpScour);
  mpSaturated *= 1.+.354*(.31-mpScour);
  #ifdef TL_OLD_MAPLE
    oakColor *= mix(vec3(1.),mpSaturated,mpYear);
  #else
    oakColor *= mix(vec3(1.),mpSaturated,mpYear*mpLower*.825);
  #endif
#endif

oakColor = mix(oakColor, bark * vec3(1.43,1.17,.92) + vec3(.026,.009,.003), callus*.78);
float knot = max(0., -vBark.z) * (.14 + .86 * tlPatina);
float hollow = smoothstep(.015, .72, knot + knot * (flecks - .17) * 1.38);
#ifdef TL_DRAGON
  hollow *= .57;
#endif
#ifdef TL_MOMIJI
  hollow *= .832;
#endif
vec3 innerBark = bark * vec3(.40, .26, .18) * (.96 - .69 * hollow);
oakColor = mix(oakColor, innerBark, hollow);
#ifdef TL_SEQUOIA
  // Four repeats around the bole, one around the thick exposed roots.
  // That keeps the ridges at a similar physical pitch across the join.
  vec2 grooveUv = vec2(.63661977 * vMapUv.x / max(.008, vBark.x), .097 * vMapUv.y);
  float basalAxis = vBasalPosition.w * (1. - smoothstep(1.55, 5.5, vWoodPos.y));
  grooveUv.x *= 1. - .75 * basalAxis;
  vec3 furrows = texture2D(tlFurrows, grooveUv + .058 * vWeather).rgb;
  float buttress = smoothstep(.105, .76, vBark.x) * (1. - smoothstep(1.5, 3.4, vWoodPos.y));
  float oldBole = max(buttress, smoothstep(.48, 1.65, vBark.x)) * (.2 + .8 * tlPatina);
  float split = clamp((base.r - .072) * 3.4 + (flecks - .17) * 1.45, -.3, .46);
  // Charred fibres follow the trunk, with darkest carbon in the recess.
  float cavity = smoothstep(.11, .33, knot + split * .18);
  float charcoal = smoothstep(.17, .64, knot - split * .29);
  vec3 fibres = oakColor * vec3(1.31, 1.22, 1.12) * (1. + split) * (.16 + 1.93 * furrows.r);
  vec3 inner = mix(fibres * vec3(.63, .53, .51), vec3(.012, .009, .008) + bark * .093, charcoal);
  oakColor = mix(oakColor, mix(fibres, inner * (.85 + split), cavity), oldBole);
#endif
float scar = max(0., vBark.z);
// On a maple cut the fourth channel follows distance from the pith.
// As the rim closes, outer rings disappear under new wood. The spacing
// of the remaining latewood bands stays tied to the radius of the cut.
float annularWidth = fwidth(vBark.w);
float scarWidth = fwidth(scar);
vec3 heart = vec3(0.);
if (scar > .245) {
  if (tlCallus > .5) {
    float years = clamp(2.41 + 149. * vBark.x, 4., 26.);
    float zone = years * vBark.w;
    float phase = 2. * PI * zone + .93*sin(1.32*zone+.37) + .37*sin(3.1*zone)
      + .94*pits + 1.08*raw;
    float band = .5 + .5*cos(phase);
    float latewood = band*band*(.49+.51*band);
    latewood = mix(latewood, .343, smoothstep(.14,.61,annularWidth*years));
    float ray = vMapUv.x / max(.006, vBark.x*vBark.w);
    float fibres = .94 + .056*sin(31.*ray + 3.1*pits) + .46*(flecks-.15);
    float sap = smoothstep(.22,.84,vBark.w);
    vec3 springWood = mix(vec3(.294,.143,.060),vec3(.382,.206,.093),sap);
    vec3 summerWood = mix(vec3(.132,.048,.019),vec3(.206,.083,.025),sap);
    heart = mix(springWood, summerWood, latewood) * fibres;
    heart *= .62 + .38*smoothstep(.0,.056,vBark.w);
  } else {
    float concentric = .5 + .5 * cos(127. * scar + raw * 5.6);
    concentric = mix(concentric, .5, smoothstep(.008, .055, scarWidth));
    heart = mix(vec3(.155, .064, .023), vec3(.34, .161, .055), concentric);
  }
}
oakColor *= 1. - .27 * smoothstep(.0, .21, scar);
oakColor = mix(oakColor, heart, smoothstep(.25, .67, scar));
#ifdef TL_KURO
  // Split ends follow the grain of the exposed fibres. The growth
  // mesh tags naturally torn limbs separately from ordinary saw cuts.
  vec2 kpWick = vMapUv*vec2(3.851,.552)+vec2(.039*dry,.161*pits);
  vec2 kpWickX = dFdx(kpWick), kpWickY = dFdy(kpWick);
  if (kpSnag > .001) {
    vec3 kpPith = textureGrad(map,kpWick,kpWickX,kpWickY).rgb;
    // Long tongues of dark bark remain on the sheltered side of a
    // snag. Use coarse grain for the torn margin and fine grain for
    // the sun-bleached fibres, so the split wanders around the shaft.
    vec2 kpWoodUV = vec2(.392,.592);
    vec3 kpRind = textureGrad(map,kpWick*kpWoodUV+.318,
      kpWickX*kpWoodUV*5.2,kpWickY*kpWoodUV*5.2).rgb;
    float kpFray = smoothstep(.021,.125,kpRind.r)-.498;
    float kpBreak = smoothstep(.429,.815,scar);
    float kpOpen = kpWeather+.56*kpFray+.28*(pits-.52)+.196*nOak.y;
    float kpStripe = smoothstep(.014,.163,kpPith.r);
    float kpAge = clamp(kpOpen+.195*(kpStripe-.52),0.,1.);
    float kpPeel = max(kpBreak,smoothstep(.151,.677,kpAge));
    float kpStriae = .647+.536*kpStripe+.41*flecks+.354*(fine.r-.067);
    float kpChalk = smoothstep(.202,.881,kpWeather+.224*kpFray+.31*(pits-.43));
    vec3 kpBone = mix(vec3(.127,.073,.038),vec3(.365,.308,.243),kpChalk);
    // The splintered end reveals pale, short fibres and deep recesses,
    // without projecting a longitudinal stripe across the entire break.
    float kpCut = .741+1.57*base.r+1.061*(flecks-.094);
    vec3 kpEnd = kpCut*vec3(.265,.172,.098)*(.76+.43*kpStripe);
    vec3 kpExposed = mix(kpBone*kpStriae,kpEnd,kpBreak);
    oakColor = mix(oakColor,kpExposed,kpSnag*kpPeel);
    kpSnag *= kpPeel*(1.-.63*kpBreak);
  }
#endif
oakColor = mix(oakColor, vec3(.16, .065, .036), (1. - mature) * .32);
#ifdef TL_DRAGON
  // Spent leaf sheaths leave interrupted crescent ridges on the young
  // branches. Sharpen the leading lip and let the undersides stay dark.
  float dsPhase = .81 * sin(vMapUv.y*19. + vWoodPos.z*8.3) +
    .24 * sin(vMapUv.y*51. + vWoodPos.x*5.71 + 1.53*pits);
  float sheathPitch = 43. * vMapUv.y + .259*sin(51.*vMapUv.x + pits*2.1)
    + 1.72*dry + .76*(fine.r - .26) + dsPhase;
  float sheathWidth = fwidth(sheathPitch);
  float dsTerminal = smoothstep(.87,3.13,vWoodPos.y);
  float limb = (1. - smoothstep(.048,.135,vBark.x)) * (1. - .7*bridge) * dsTerminal;
  float sheath = limb * (1. - smoothstep(.19,.51,sheathWidth));
  sheath *= .28 + .72 * smoothstep(.024,.355,raw+.48*(pits-.50)+.49*(fine.r-.26));
  float ledge = abs(fract(sheathPitch)-.36);
  float lip = 1. - smoothstep(.035,.166,ledge);
  float rim = 1. - smoothstep(.01,.121,abs(fract(sheathPitch)-.54));
  float dust = smoothstep(.14,.43,raw+.35*(flecks-.19)) * mature;
  oakColor = mix(oakColor,vec3(.499,.471,.346)*(.67+flecks),dust*.41);
  oakColor *= 1. + sheath * (.29*rim-.454*lip);
  // Pale and olive lichen colonies survive on the dry upper limbs.
  // The same field wraps each crotch and the two sides of the UV seam.
  vec2 dsCell = vec2(vWoodPos.x+.63*vWoodPos.z, vWoodPos.y-.81*vWoodPos.z);
  dsCell += .19*vec2(dry,pits);
  vec3 dsBloom = texture2D(tlCrust,dsCell*.336).rgb;
  float dsColonies = dsBloom.g + .37*(raw-.18) + .24*(flecks-.17) + .32*(pits-.51);
  float dsIvory = smoothstep(.285,.43,dsColonies) * smoothstep(.022,.083,vBark.x);
  float dsDust = smoothstep(.14,.39,dsColonies);
  float dsWidth = smoothstep(.048,.17,vBark.x);
  float dsStems = (1.-smoothstep(.16,.42,vBark.x)) * dsTerminal;
  vec3 dsFlesh = vec3(.53,.452,.283)*(.77+.64*flecks+.27*raw);
  oakColor *= (.69 + .49*dry + .17*pits) * mix(vec3(1.),vec3(1.21,1.15,.93),dsStems);
  oakColor = mix(oakColor,dsFlesh,(.29*dsDust+.51*dsIvory)*(.28+.72*dsWidth));
  // Crustose lichens grow in small colonies separated by bare wood.
  // Anchor them in three dimensions across the joins between stems.
  vec3 dsIsland = texture2D(tlIslands,dsCell*1.07+.009*vWeather).rgb;
  float dsAlive = (.13+.72*dsTerminal) * (.55+.45*dsDust) * tlPatina;
  vec3 dsSage = vec3(.18,.176,.089) * (.63+1.32*fine.r);
  vec3 dsLime = vec3(.532,.462,.312) * (.73+1.33*flecks);
  oakColor = mix(oakColor,dsSage,.64*dsIsland.r*dsAlive);
  oakColor = mix(oakColor,dsLime,dsIsland.g*dsAlive);
  oakColor *= 1.-.394*dsIsland.b*dsAlive;
  // Broad sun-bleached bark alternates with warmer tissue within the
  // forks. Modulate it on the shared chart to keep adjacent limbs
  // coherent on a whole-tree view. Keep basal and cut tissue separate.
  float dsArm = dsTerminal*tlPatina*(1.-smoothstep(.031,.41,knot));
  float dsDustSite = smoothstep(.261,.765,.32*cork.g+.27*dry+.3*pits
    + .55*(raw-.119)+.136*nOak.y);
  vec3 dsExposed = mix(vec3(.831,.71,.634),vec3(1.07,1.168,1.198),dsDustSite);
  float dsBraid = smoothstep(.2,.78,bridge)*(.56-.43*nOak.y);
  oakColor *= mix(vec3(1.),dsExposed*(1.-.26*dsBraid),dsArm);
  float dsStone = smoothstep(.22,.731,.608*dsIsland.g+.68*dsIsland.r+.16*dsDustSite);
  oakColor = mix(oakColor,dsLime*.869,dsStone*dsArm*.58);
  float dsOchre = (1.-smoothstep(-.14,1.18,vWoodPos.y+.37*(dry-.5)+.16*(raw-.19))) * tlPatina;
  oakColor *= mix(vec3(1.),vec3(.749,.52,.378),dsOchre);
  // The old injury stays registered to the exposed woody tissue, including
  // during time lapse. Relief, clotted resin and the warmer fibrous floor
  // occupy separate channels. The outer skin of a healed wound stays dry.
  vec3 dsLocal = (vWoodPos - tlBreach.xyz) * tlBreach.w;
  vec2 dsUV = vec2(dsLocal.x - .282 * dsLocal.z, dsLocal.y) * vec2(1.386,.959) + .5;
  vec2 dsDx = dFdx(dsUV), dsDy = dFdy(dsUV);
  float dsRelief = .51;
  float varnish = 0.;
  if (knot > .001 && tlBreach.w > 0.) {
    vec3 dsCleft = textureGrad(tlResin, dsUV, dsDx, dsDy).rgb;
    float dsBlister = dsCleft.g;
    float dsStain = dsCleft.b;
    float dsFlecks = clamp(.79 + 1.42*(fine.r-.24) + .38*(flecks-.17),.49,1.47);
    float dsExposure = smoothstep(.17,.61,knot + .64*(fine.g-.245) + .53*(flecks-.18));
    float dsAmber = smoothstep(.035,.805,dsStain);
    vec3 dsBark = mix(vec3(.096,.051,.033),vec3(.617,.372,.214),dsAmber) * (.57+.56*dsFlecks);
    vec3 dsSap = mix(vec3(.137,.004,.003),vec3(.932,.035,.012),dsAmber);
    dsSap *= mix(.83,1.22,dsCleft.r);
    float dsWet = smoothstep(.04,.86,dsBlister);
    vec3 dsDeposit = mix(dsBark,dsSap,dsWet);
    oakColor = mix(oakColor,dsDeposit*(1.42+.14*dsWet),dsExposure);
    varnish = dsExposure * dsWet;
    dsRelief = mix(.51, dsCleft.r + .067 * (fine.g-.25),dsExposure);
  }
  // A young cut is still pale at the centre. Crimson first gathers close
  // to the margins and in the more porous vascular patches.
  if (scar > .012) {
    float dsCut = smoothstep(.08,.77,scar + .62*(flecks-.19));
    float dsOoze = smoothstep(.44,.65, .93 - abs(scar-.62)*2.06 + .56*(fine.g-.21));
    vec3 dsCutWood = mix(vec3(.324,.11,.036), vec3(.535,.024,.006),dsOoze);
    oakColor = mix(oakColor,dsCutWood * (.8+fine.r),dsCut);
    varnish = dsCut * dsOoze;
  }
  vec2 dsSurface = vec2(dFdx(dsRelief), dFdy(dsRelief));
  float dsDet = dsDx.x*dsDy.y - dsDx.y*dsDy.x;
  vec2 dsGradient = vec2(dot(dsSurface,vec2(dsDy.y,-dsDx.y)),
    dot(dsSurface,vec2(-dsDy.x,dsDx.x))) * sign(dsDet) / max(1.e-8,abs(dsDet));
  dsGradient *= (1.-smoothstep(.38,1.44,vViewPosition.z)) * tlBreach.w;
#endif
// Fine fibres are resolved only in an inspection shot. Keep derivatives
// outside the branch so the two texture lookups use coherent mip levels.
float micro = (1. - smoothstep(.82, 2.2, vViewPosition.z)) * mature *
  (1. - barkSeam) * (1. - .83 * mossMask) * (1. - .74 * scar);
#ifdef TL_DRAGON
  micro *= .49 * (1. - .73 * varnish);
#endif
#ifdef TL_MOMIJI
  micro *= .51;
#endif
#ifdef TL_KURO
  micro *= .46-.27*kpSnag;
#endif
#ifdef TL_SALIX
  micro *= .369;
#endif
#ifdef TL_FICUS
  micro *= .592;
#endif
vec2 fibreUv = vMapUv * tlDetail.xy + .18 * vWeather + vec2(.091, .317);
vec2 fibreDx = dFdx(fibreUv), fibreDy = dFdy(fibreUv);
vec2 fibreNormal = vec2(0.);
if (micro > .001) {
  vec3 pore = textureGrad(map, fibreUv, fibreDx, fibreDy).rgb;
  float fibreLight = dot(pore, vec3(.43, .51, .06));
  oakColor *= 1. + micro * clamp(13. * (fibreLight - tlDetail.z), -.46, .55);
  vec2 fineNormal = textureGrad(normalMap, fibreUv, fibreDx, fibreDy).xy;
  fibreNormal = (fineNormal * 2. - 1.) * (.74 * micro);
}
#ifdef TL_MOMIJI
  // Young, exposed root bark carries fine tears running lengthwise.
  // The yellow-ochre tips and glossy wet valleys give way to grey cork.
  float mpRind = (1.-smoothstep(.047,.128,vBark.x))*smoothstep(.003,.018,vBark.x);
  mpRind *= vCorkUv.z*(1.-smoothstep(.871,1.482,vWoodPos.y));
  mpRind *= (1.-smoothstep(1.82,3.92,vViewPosition.z))*(1.-scar);
  float mpFlute = .5, mpSprout = .0;
  vec2 mpStreak = vCorkUv.xy*vec2(14.13,2.93);
  vec2 mpDxFine = dFdx(mpStreak), mpDyFine = dFdy(mpStreak);
  if (mpRind>.001) {
    vec2 mpCourse = mpStreak+.039*vWeather+.067*vec2(cork.r,cork.g);
    vec3 mpRindSample = textureGrad(map,mpCourse,mpDxFine,mpDyFine).rgb;
    vec3 mpFissures = textureGrad(tlCork,mpCourse*.61,mpDxFine*.61,mpDyFine*.61).rgb;
    mpFlute = smoothstep(.173,.669,.67*mpFissures.r+1.19*(mpRindSample.g-.151)+.21*(raw-.149));
    mpFlute = mix(mpFlute,smoothstep(.094,.367,base.g+.214*(flecks-.138)),bridge);
    float ridge = smoothstep(.236,.796,mpFlute);
    float abrasion = smoothstep(.571,.913,.68*mpFissures.g+.39*pits+.42*(flecks-.164));
    float mpBud = 1.-smoothstep(.009,.031,vBark.x);
    vec3 tissue = mix(vec3(.393,.268,.224),vec3(1.26,1.22,1.26),ridge);
    tissue *= mix(vec3(.991,.974,.994),vec3(1.163,.914,.792),mpBud);
    tissue *= .846+.37*mpFissures.g;
    float open = mpRind*(1.-mossMask*.94);
    oakColor *= mix(vec3(1.),tissue,open);
    oakColor = mix(oakColor,vec3(.347,.254,.142),.438*abrasion*open*ridge);
    mpSprout = smoothstep(.49,.84,mpFissures.b+.631*(raw-.27)+.156*nOak.y)
      *mpRind*mpRain*(1.-mpBud)*(.76+.24*mpFlute);
    oakColor = mix(oakColor,mossColor*vec3(.673,.832,.796),mpSprout*.73);
    fibreNormal *= 1.-.33*mpRind;
  }
  // Lighter chalky plates just above the moss. Retain the deep score
  // marks and the oxidised orange of younger wood below the plates.
  float mpScale = smoothstep(.448,.854,.62*cork.g+.41*mpLichen.g+.19*dry+.57*(flecks-.096));
  float mpPale = mpScale*mpFrost*(1.-mossMask);
  oakColor = mix(oakColor,vec3(.361,.377,.348)*(.683+.98*raw),.44*mpPale);
#elif defined(TL_KURO)
  float kpBay = smoothstep(.23,.882,kpScales.r*3.36+.429*dry+.261*raw);
  float kpLedge = smoothstep(.371,.781,.62*cork.g+.321*dry+.56*(raw-.14));
  float kpOlder = (1.-kpSnag)*(1.-mossMask)*plateAge;
  vec3 kpCast = mix(vec3(1.12,.933,.826),vec3(1.236,1.241,1.301),kpBay);
  oakColor *= mix(vec3(1.),kpCast,kpOlder);
  float kpSalt = kpLedge*kpOlder*smoothstep(.273,.781,kpFlake.r+.62*kpFlake.g+.254*kpBay);
  oakColor = mix(oakColor,vec3(.283,.295,.197)*(.47+1.81*flecks),.49*kpSalt);
#endif
float frozen = 0.;
if (tlSnow > 0.) {
  float muted = dot(oakColor,vec3(.21,.72,.07));
  oakColor = mix(oakColor, vec3(.78,.87,.97)*muted, .68 * tlSnow * mossMask);
  float shoal = nOak.y + (.18 * dry + .17 * pits - .18) + .22 * (flecks - .19);
  float hold = smoothstep(.61, .98, shoal + .47 * (tlSnow - .57));
  frozen = hold * smoothstep(.005, .49, tlSnow);
  vec3 rime = vec3(.71,.78,.85) * (.77 + .22*dry + .09*pits);
  oakColor = mix(oakColor, rime, frozen);
}
diffuseColor.rgb = oakColor * vBark.y * (1.08 - .11 * tlMoisture);
`
const barkNormal = /* glsl */ `
// Physical height in metres. Resolve slopes against the view-space
// pixel footprint, including oblique surfaces and foreshortened joints.
float crustHeight = (.00265*shear*(cork.r-.54) + .0018*mossMask
    + .00032*(1.-mossMask)*plateAge*lichen) * (1.-frozen)*(1.-clamp(scar,0.,1.));
#ifdef TL_MOMIJI
  crustHeight += (.00077*(mpFlute-.5)*mpRind + .00061*mpSprout + .00036*mpPale)*(1.-frozen);
#endif
vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
vec3 bx = cross(py,normal), by = cross(normal,px);
float det = dot(px,bx);
vec3 slopeView = (bx*dFdx(crustHeight)+by*dFdy(crustHeight))
    * sign(det) / max(1.e-10,abs(det));
vec3 roughBark = texture2D(normalMap, grainUv).xyz * 2. - 1.;
#if !defined(TL_MOMIJI) && !defined(TL_SALIX)
  vec3 softBark = texture2D(tlMossNormal, feltUv).xyz * 2. - 1.;
#endif
#ifdef TL_FICUS
  roughBark.xy *= .729-.36*ffYoung;
#endif
roughBark.xy *= normalScale * (.98 - .86 * bridge) * (.4 + .6 * mature);
softBark.xy *= 1.42;
vec3 barkRelief = mix(roughBark, softBark, mossMask);
barkRelief.xy += fibreNormal;
#ifdef TL_KURO
  barkRelief.xy *= 1.033 - .817*kpSnag;
#endif
#ifdef TL_SALIX
  barkRelief.xy *= .936-.61*swThin+.184*swLow;
  barkRelief.xy += swBlister;
#endif
#ifdef TL_MOMIJI
  barkRelief.xy *= 1.148 + .171*mpBank;
#endif
#ifdef TL_DRAGON
  barkRelief.y += sheath * (.286*lip-.217*rim);
  barkRelief.xy *= 1. - .6*varnish;
  barkRelief.xy -= clamp(dsGradient * vec2(.00255,.0021),vec2(-1.04),vec2(1.04));
#endif
#ifdef TL_SEQUOIA
  barkRelief.xy += (furrows.gb * 2. - 1.) * oldBole * 1.24;
#endif
normal = normalize(tbn * mix(barkRelief, vec3(0.,0.,1.), .82 * frozen)) - slopeView * inversesqrt(1.+dot(slopeView,slopeView)*.87);
normal = normalize(normal);
`
const barkRoughness = /* glsl */ `
float roughTexture = texture2D(roughnessMap, grainUv).g;
float roughnessFactor = mix(clamp(.32 - .115*shear*(1.-plateLip)*tlMoisture + .61 * roughTexture - .117 * tlMoisture, .43, .95)
  - .08 * (1. - tlPatina), .93, max(frozen,mossMask));
#ifdef TL_MOMIJI
  roughnessFactor -= .091*mpRind*mpRain*(1.-mpFlute)*(1.-frozen);
  roughnessFactor -= .136*mpGround*mpRain*(1.-mossMask)*(1.-frozen);
#endif
#ifdef TL_FICUS
  roughnessFactor -= (.148*ffWet+.078*ffHeel)*(1.-mossMask);
  roughnessFactor = max(.356,roughnessFactor);
#endif
#ifdef TL_SALIX
  roughnessFactor -= .122*swWet*(1.-mossMask)*(1.-frozen);
#endif
#ifdef TL_DRAGON
  roughnessFactor = mix(roughnessFactor,.139+.154*roughTexture,varnish);
#endif
#ifdef TL_KURO
  roughnessFactor = mix(roughnessFactor,.904,kpSnag);
#endif
`
const farBark = /* glsl */ `
float matBark = smoothstep(.012, .081, vBark.x);
float pasture = smoothstep(.54, .89, vWoodN.y + tlMoisture * .33) * tlHabitat.x;
vec2 treeField = vec2(vWoodPos.x + .76 * vWoodPos.z, vWoodPos.y + .17 * vWoodPos.z);
vec3 barkAtPoint = texture2D(map, treeField * tlTile).rgb;
float seam = smoothstep(.47, .926, abs(vMapUv.x) / max(.0001, PI * vBark.x));
vec3 woody = mix(texture2D(map, vMapUv * tlTile).rgb, barkAtPoint, .39 + .61 * seam) * tlOak;
#ifdef TL_FIG_GROVE
  float ffWet = 1.-smoothstep(.06,.783,vWoodPos.y+.17*barkAtPoint.g);
  float ffYoung = smoothstep(.31,.894,-vBark.w);
  woody = mix(vec3(.072,.055,.036)+woody*vec3(1.13,1.01,.924),
    vec3(.354,.127,.027)*(.446+2.04*woody.r),ffYoung);
  woody *= mix(vec3(1.),vec3(.59,.457,.331),ffWet);
#endif
#ifdef TL_MAPLE_RIDGE
  // A second, much broader scale of relief holds up beneath a companion
  // crown, where the natural half-metre grain fits into very few pixels.
  vec2 mpChart = vMapUv*vec2(2.16,.563)+.167*barkAtPoint.rg;
  vec3 mpRibs = texture2D(tlFurrows,mpChart).rgb;
  float mpLimb = smoothstep(.018,.086,vBark.x);
  float mpRecess = 1.-smoothstep(.11,1.23,vWoodPos.y+.561*(mpRibs.r-.42));
  vec3 mpWeathered = woody * vec3(1.041,.864,.681) * (.20+1.92*mpRibs.r)
    * (.84+.32*mpRibs.g) * (1.-.32*mpRecess);
  woody = mix(woody*vec3(.957,.932,.913),mpWeathered,.51*mpLimb);
  // Reduce the contrast at fused limbs. A broad, continuous layer of
  // lichen follows the bark, even when the underlying growth axes differ.
  float mpDew = .31*tlMoisture + .387*barkAtPoint.g + .17*mpRibs.g;
  pasture = mix(pasture, .324*smoothstep(.28,.964,.51*vWoodN.y+mpDew),mpLimb);
#endif
#ifdef TL_PINE_RIDGE
  // Carry visible vertical splits and warmer bark into the stems between
  // the nearer trees, without the full inspection material or extra draws.
  vec2 pineUV = vMapUv * vec2(1.611,.353);
  vec3 relief = texture2D(tlFurrows,pineUV+.092*barkAtPoint.rg).rgb;
  float thick = smoothstep(.025,.131,vBark.x);
  float stain = 1.-smoothstep(.16,1.52,vWoodPos.y+.17*barkAtPoint.g);
  woody *= mix(vec3(1.),vec3(1.53,1.39,1.218)*(.42+1.57*relief.r),thick);
  woody *= 1.-stain*.217;
#endif
#ifdef TL_SEQUOIA_RIDGE
  // Retain the large channels of the old redwood companions. The second
  // grain frequency stays visible as a tree recedes past the clearing.
  vec2 grooves=vec2(.63661977*vMapUv.x/max(.008,vBark.x),.093*vMapUv.y);
  vec3 ridges=texture2D(tlFurrows,grooves+.06*barkAtPoint.rg).rgb;
  float large=smoothstep(.17,.95,vBark.x);
  float lower=1.-smoothstep(.4,6.1,vWoodPos.y);
  float recess=smoothstep(.14,.61,-vBark.z);
  vec3 folds=woody*vec3(1.37,1.42,1.52)*(.13+1.94*ridges.r)*(.79+.55*ridges.g);
  folds*=1.-.16*lower-.73*recess;
  woody=mix(woody,folds,large);
#endif
diffuseColor.rgb = mix(woody, vec3(.092, .12, .029), matBark * pasture) * vBark.y;
if (tlSnow > 0.) {
  float shelf = smoothstep(.36,.82,vWoodN.y + (tlSnow - .82)*.48);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.64,.71,.79)*vBark.y, shelf * smoothstep(.01,.67,tlSnow));
}
`

const profiles = {
  // Tint, tile frequency across and along grain, moss cover and stain scale.
  maple:   [.668, .579, .514, 2.18, 1.972, 1.0, 1.0],
  dragon:  [1.02, 1.01, .988, 1.09, 1.09, 0, .88],
  sakura:  [.69, .62, .73, 1.43, 1.39, .67, .84],
  banyan:  [1.71, 2.14, 2.42, .79, .66, .52, .53],
  willow:  [1.19, 1.49, 1.72, 1.14, .84, .83, .84],
  baobab:  [2.17, 2.70, 3.11, .29, .23, .035, .18],
  pine:    [1.35, 1.35, 1.28, 1.51, .76, .42, .78],
  sequoia: [2.16, 1.49, 1.26, .57, .21, .15, .28],
}

export function barkProfile(species, distant = false) {
  if (species === 'pine' && !distant) return [1.318, 1.302, 1.258, 1.284, 1.197, .28, .78]
  if (species === 'willow' && !distant) return [.633, .654, .712, 1.073, .922, .84, .86]
  return profiles[species] || profiles.maple
}

export function barkMaterial(species, lod, globals, sceneAtlas, basal, wound, ancient = false) {
  const distant = lod >= 2
  const sequoia = !distant && species === 'sequoia'
  const [r, g, b, u, v, growth, scale] = barkProfile(species, distant)
  const uniforms = {
    ...globals,
    tlCallus: { value: species === 'maple' ? 1 : 0 },
    tlOak: { value: new THREE.Vector3(r, g, b) },
    tlTile: { value: new THREE.Vector2(u, v) },
    tlHabitat: { value: new THREE.Vector2(growth, scale) },
    tlDetail: { value: species === 'maple' ? new THREE.Vector3(5.97, 4.87, .229) :
      species === 'dragon' ? new THREE.Vector3(3.48, 3.43, .257) :
      species === 'sakura' ? new THREE.Vector3(2.91, 2.62, .122) :
      species === 'pine' ? new THREE.Vector3(5.82,4.39,.062) :
      species === 'banyan' ? new THREE.Vector3(3.41,2.24,.09) :
      species === 'willow' ? new THREE.Vector3(4.05,3.508,.241) :
      species === 'sequoia' ?
      new THREE.Vector3(3.9, 1.9, .048) : new THREE.Vector3(2.43, 2.09, .059) },
  }
  let material
  if (!distant) {
    const { map, normalMap, roughnessMap, moss, mossNormal, crust, furrows, resin, islands } = getBarkTextures(species, sceneAtlas)
    material = new THREE.MeshStandardMaterial({
      map, normalMap, roughnessMap,
      normalScale: new THREE.Vector2(1.04, 1.04),
      roughness: .89, metalness: 0,
      envMapIntensity: .45,
    })
    uniforms.tlMoss = { value: moss }
    uniforms.tlMossNormal = { value: mossNormal }
    uniforms.tlCrust = { value: crust }
    if (islands) uniforms.tlIslands = { value: islands }
    if (species === 'pine') material.defines.TL_KURO = 1
    if (species === 'willow') material.defines.TL_SALIX = 1
    if (species === 'banyan') material.defines.TL_FICUS = 1
    if (species === 'maple') {
      material.defines.TL_MOMIJI = 1
      if (ancient) material.defines.TL_OLD_MAPLE = 1
    }
    if (resin) {
      material.defines.TL_DRAGON = 1
      uniforms.tlResin = { value: resin }
      const p = wound?.position
      const anchor = p ? new THREE.Vector4(p.x,p.y,p.z,1/(1.47*wound.size)) : new THREE.Vector4(0,0,0,0)
      uniforms.tlBreach = { value: anchor }
    }
    if (furrows) {
      material.defines.TL_SEQUOIA = 1
      uniforms.tlFurrows = { value: furrows }
      uniforms.basalMap = basal?.map || { value: null }
      uniforms.basalParams = basal?.params || { value: new THREE.Vector2() }
    }
    const cork = acquire(new URL('./maps/cork.png.webp', import.meta.url).href, false, true, 'cork.png')
    cork.anisotropy = 2
    uniforms.tlCork = { value: cork }
    trackSurfaceMaps(material, cork, moss, mossNormal, crust, furrows, resin, islands)
  } else {
    material = new THREE.MeshLambertMaterial({ map: getBarkMap(species) })
    if (species === 'banyan') material.defines = { ...material.defines, TL_FIG_GROVE: 1 }
    if (species === 'sequoia' || species === 'pine' || species === 'maple') {
      const ridge = species === 'sequoia' ? 'TL_SEQUOIA_RIDGE' :
        species === 'maple' ? 'TL_MAPLE_RIDGE' : 'TL_PINE_RIDGE'
      material.defines = { ...material.defines, [ridge]: 1 }
      uniforms.tlFurrows = { value: getFurrows() }
      trackSurfaceMaps(material,uniforms.tlFurrows.value)
    }
  }
  material.name = 'Bark · ' + species
  material.customProgramCacheKey = () => distant ? 'tl-wood-far' : 'tl-wood'
  material.onBeforeCompile = shader => {
    // Contact shadows follow the live root flare after the growth pose,
    // before the small wind deflection. Anchor patina to this same pose.
    windShader(shader, uniforms, false, sequoia ?
      'vBasalPosition = vec4(transformed, branchId == tlStem ? 0. : 1.);' : '')
    const growthField = distant ? 'vWeather = vec2(.5);' : `
      vec3 treeField = vWoodPos * tlHabitat.y;
      vWeather = vec2(weathering(treeField * 1.65), weathering(treeField * 7.5));
    `
    shader.vertexShader = common + (distant ? '' : stains) +
      'attribute vec4 barkData; attribute float branchId; uniform float tlStem;\n' +
      patchShader(shader.vertexShader, ['vec3 canopyPosition = transformed;', dataVertex + growthField + 'vec3 canopyPosition = transformed;'])
    if (!distant) shader.vertexShader = patchShader(shader.vertexShader, ['#include <project_vertex>', projectTwig])
    shader.fragmentShader = common + baseUniforms + patchShader(shader.fragmentShader, ['#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + (distant ? '' : atlas)],
      ['#include <map_fragment>', distant ? farBark : skin])
    if (!distant) shader.fragmentShader = patchShader(shader.fragmentShader, ['#include <emissivemap_fragment>', `
        totalEmissiveRadiance += vec3(.099,.114,.132) * vTwigFill;
        #if defined(TL_DRAGON) || defined(TL_KURO) || defined(TL_MOMIJI)
          vec3 grainEye = normalize(vViewPosition);
          vec3 grainSky = reflect(-grainEye,normal)*mat3(viewMatrix);
          float grainDay = smoothstep(-.106,.197,tlSun.y);
          float grainFresnel = 1.-saturate(dot(grainEye,normal));
          float grainSun = saturate(dot(grainSky,tlSun));
          float grainWindow = smoothstep(.091,.61,grainSky.y);
          #ifdef TL_DRAGON
            // Hard lacquer over translucent resin. The broken horizon
            // reflects in the ridges even when sunlight misses the scar.
            float glaze = varnish*grainDay*(.329+.712*clamp(.83*dsRelief+.63*fine.r,0.,1.));
            float spec = .136*grainWindow + .42*pow(grainWindow,7.)*grainFresnel;
            float amber = pow(grainSun,13.)*.32+.24*smoothstep(.13,.765,dsRelief);
            totalEmissiveRadiance += glaze * (vec3(.63,.74,.912)*spec
              + vec3(.643,.094,.013)*amber+vec3(2.4,1.42,.638)*pow(grainSun,88.));
          #elif defined(TL_MOMIJI)
            float glint = grainWindow*grainDay*(.028+.081*grainFresnel)*mpRind;
            totalEmissiveRadiance += vec3(.349,.437,.516)*glint*mpRain*mpFlute;
          #elif defined(TL_KURO)
            totalEmissiveRadiance += vec3(.023,.027,.036)*grainWindow*grainDay*kpBay*kpOlder;
          #endif
        #endif
        #ifdef TL_FICUS
          // Thin, downy rootlets pick up a soft rim of copper in backlight.
          float ffSun = smoothstep(-.052,.244,tlSun.y);
          float ffBack = clamp(-dot((viewMatrix*vec4(tlSun,0.)).xyz,normalize(vViewPosition)),0.,1.);
          totalEmissiveRadiance += diffuseColor.rgb * ffSun *
            (.034*ffAge + ffYoung*(.111+.31*ffHair*ffBack*ffBack));
        #endif
      `],
      ['#include <normal_fragment_maps>', barkNormal],
      ['#include <roughnessmap_fragment>', barkRoughness])
    if (!distant) shader.fragmentShader = 'varying float vTwigFill;\n' + shader.fragmentShader
    if (material.defines?.TL_MOMIJI) {
      shader.fragmentShader = patchShader(shader.fragmentShader, ['#include <opaque_fragment>', `
        // Shade the thin tips of roots where they disappear into the bank.
        float mpToe = 1. - smoothstep(-.033, .147, vWoodPos.y + .048*(pits-.51) + .049*(raw-.16));
        float mpTip = 1. - smoothstep(.006,.111,vBark.x);
        float mpDusk = mpToe * tlPatina * (.46+.54*mpTip);
        // Damp bark and fine humus occlude the first few centimetres
        // even on a sapling, before the mature moss cover develops.
        float mpSeat = (1.-smoothstep(.0,.058,vWoodPos.y+.018*(pits-.5)+.016*(raw-.17)))
          * (1.-step(.5,vCorkUv.z));
        float mpBuried = (1.-smoothstep(-.003,.042,vWoodPos.y+.007*(pits-.48)))
          * (1.-smoothstep(.092,.156,length(vWoodPos.xz)));
        mpDusk=max(mpDusk,max(mpBuried,.976*mpSeat));
        outgoingLight *= mix(vec3(1.),vec3(.41,.367,.306),mpBuried);
        #ifdef TL_OLD_MAPLE
          outgoingLight *= mix(vec3(1.),vec3(.317,.267,.216),mpDusk);
        #else
          outgoingLight *= mix(vec3(1.),vec3(.344,.304,.281),mpDusk*.938);
        #endif
        #include <opaque_fragment>
      `])
    }
    if (sequoia) {
      const contact = 'varying vec4 vBasalPosition;\n'
      shader.vertexShader = contact + shader.vertexShader
      shader.fragmentShader = contact + basalGLSL + patchShader(shader.fragmentShader, ['#include <opaque_fragment>', `
        float rootShadow = basalBark(vBasalPosition.xyz);
        outgoingLight *= mix(vec3(1.), vec3(.29,.23,.19), rootShadow);
        #include <opaque_fragment>
      `])
    }
  }
  return material
}
