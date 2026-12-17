import { patchShader } from '../../../render/hooks.js'
import * as THREE from 'three'
import { canopyPlate } from './textures.js'
import { windShader, trailCoverage } from './wind.js'
import { bladeMaterial, dragonPalette } from './dragon/blades.js'

const deciduous = {
  spring: [0x335125, 0x89b13e, 0xeac768],
  summer: [0x1c3f20, 0x4e7e27, 0x98b540],
  autumn: [0x626c21, 0xe29123, 0xffce55],
  winter: [0x503a28, 0x96532b, 0xc58d47],
}
const maple = {
  ...deciduous,
  spring: [0x601119, 0xc52f21, 0xf88140],
  summer: [0x23381b, 0x526f20, 0xb4902d],
  autumn: [0x691725, 0xcf491c, 0xf8ba47],
}
const sakura = {
  ...deciduous,
  summer: [0x1d3a21, 0x50752e, 0xb4bc54],
  autumn: [0x721e20, 0xd55628, 0xf2af42],
}
const conifer = {
  spring: [0x193d30, 0x447342, 0x95aa53],
  summer: [0x163329, 0x345e34, 0x8f9d37],
  autumn: [0x1d3525, 0x476733, 0x9f9b37],
  winter: [0x1d302e, 0x305146, 0x788168],
}
const sequoia = {
  spring: [0x18443c, 0x3e7654, 0x97bc70],
  summer: [0x16382e, 0x366447, 0x82a659],
  autumn: [0x173932, 0x3d724f, 0x9baa5c],
  winter: [0x163734, 0x385d52, 0x779373],
}
const willow = {
  ...deciduous,
  spring: [0x2e4c25, 0x80ae44, 0xc1d752],
  summer: [0x163620, 0x557c30, 0xa5b347],
  autumn: [0x384d22, 0xa48125, 0xeeb537],
}
const baobab = {
  ...deciduous,
  spring: [0x365734, 0x7d9737, 0xc0b54d],
  summer: [0x213924, 0x5b7135, 0x879645],
  autumn: [0x354521, 0x849039, 0xd7ab41],
}
const banyan = {
  spring: [0x29442b, 0x719939, 0xb4c845],
  summer: [0x183426, 0x457037, 0x99ae36],
  autumn: [0x203729, 0x577e39, 0xa4b846],
  winter: [0x1b3422, 0x487036, 0x879450],
}

const palettes = { maple, pine: conifer, sequoia, banyan, willow, baobab, sakura, dragon: dragonPalette }
// Relative timing of leaf-out differs within a mixed garden. Young maples
// against a flowering cherry carry translucent lime leaves, and black pine
// whorls range from silvery old growth to brighter new tips. The companion
// tables also drive the annual pass so a detent matches its static swatch.
const lime = {
  spring: [0x304625, 0x799335, 0xc6c959],
  summer: [0x233e20, 0x507723, 0x95ae39],
  autumn: [0x723725, 0xd47526, 0xf6cb52],
}
const olive = {
  spring: [0x254324, 0x557d34, 0xacbb4e],
  summer: [0x1d331d, 0x3f661f, 0x81943a],
  autumn: [0x64301b, 0xbb601f, 0xeab94d],
}
const glaucous = {
  spring: [0x193a31, 0x3b6949, 0x8aab58],
  summer: [0x142f27, 0x30573b, 0x668d43],
  autumn: [0x172c25, 0x335638, 0x75833c],
}
const pineTips = {
  spring: [0x1c4026, 0x537c33, 0xb3c357],
  summer: [0x173721, 0x416633, 0x90a936],
  autumn: [0x203323, 0x50652c, 0x969238],
}
const riverWillow = {
  spring: [0x304620, 0x678341, 0xb4c869],
  summer: [0x183925, 0x416633, 0x8d9f49],
  autumn: [0x3c5134, 0x957e52, 0xdbab56],
}
const bankWillow = {
  spring: [0x354b2a, 0x77914a, 0xb9c66b],
  summer: [0x233b29, 0x4c693d, 0x8d9b59],
  autumn: [0x465435, 0x8d783f, 0xe0b253],
}
export function grovePalettes(garden, species, index) {
  if (garden === 'banyan' && species === 'banyan') return index%2 === 0 ? {
    spring:[0x193823,0x527133,0xacc535], summer:[0x0d261e,0x345629,0x789338],
    autumn:[0x172c24,0x3a622a,0x849b3e], winter:[0x122c1e,0x36552c,0x819944]
  } : {
    spring:[0x26402a,0x64833c,0xc3cc49], summer:[0x193226,0x437133,0x92ad40],
    autumn:[0x1a3a1e,0x5b7d2d,0xa1aa47], winter:[0x1a391f,0x456d35,0x949841]
  }
  if (garden === 'willow' && species === 'willow') {
    if (index === 0) return riverWillow
    if (index === 5) return bankWillow
  }
  if (garden !== 'maple' && garden !== 'sakura' && garden !== 'willow' && garden !== 'pine') return null
  if (species === 'pine') return ((index * 3 + 1) % 5) < 2 ? pineTips : glaucous
  if (species === 'maple' && index < 6 && garden !== 'maple')
    return index === 0 || index === 3 ? lime : olive
  return null
}

export function setSeason(uniforms, species, season, overrides) {
  const swatches = palettes[species] || deciduous
  const [shadow, mid, bright] = overrides?.[season] || swatches[season] || swatches.autumn
  uniforms.tlShade.value.setHex(shadow)
  uniforms.tlMid.value.setHex(mid)
  uniforms.tlBright.value.setHex(bright)
}

const seasonNames = ['spring', 'summer', 'autumn', 'winter', 'spring']
export function yearPalette(u, species, year, settings, transmission, overrides) {
  const swatches = palettes[species] || deciduous
  const y = year === 1 ? 0 : year
  const evergreen = u.tlHabit.value === 3
  const slot = evergreen ? Math.floor(y * 4) : y >= .82 ? 0 : y >= .5 ? 2 : y >= .25 ? 1 : 0
  const next = !evergreen && slot === 2 ? slot : slot + 1
  const override = settings.foliageSeasons
  const palette = settings.autumnPalette
  function apply(slot, shade, mid, bright) {
    const original = seasonNames[slot]
    const key = override?.[original] || original
    const tones = overrides?.[key] || swatches[key]
    const tint = key === 'autumn' && palette
    shade.set(tint ? palette.shade ?? tones[0] : tones[0])
    mid.set(tint ? palette.mid ?? tones[1] : tones[1])
    bright.set(tint ? palette.bright ?? tones[2] : tones[2])
    return tint ? palette.transmit ?? transmission : transmission
  }
  const a = apply(slot, u.tlShade.value, u.tlMid.value, u.tlBright.value)
  const b = apply(next, u.tlNextShade.value, u.tlNextMid.value, u.tlNextBright.value)
  const t = evergreen ? THREE.MathUtils.smoothstep(y*4,slot,slot+1)
    : slot === 1 ? THREE.MathUtils.smoothstep(y,.302,.5) : 0
  u.tlTransmit.value = THREE.MathUtils.lerp(a,b,t)
  if (evergreen) {
    u.tlShade.value.lerp(u.tlNextShade.value,t)
    u.tlMid.value.lerp(u.tlNextMid.value,t)
    u.tlBright.value.lerp(u.tlNextBright.value,t)
  }
}

// The engine supplies a shadowed IncidentLight for each source. Scatter from
// the underside with a broad forward lobe. The stiffer veins occlude that
// transmitted light, while the thin waxy surface picks up a small highlight.
const direct = /* glsl */ `
float bladeThickness;
void directLeaf(const in IncidentLight source, const in vec3 positionView,
                const in vec3 n, const in vec3 eye, const in vec3 coatNormal,
                const in LambertMaterial surface, inout ReflectedLight result) {
  float nl = dot(n, source.direction);
  #ifdef TL_DISTANT
    float gather = saturate(.87 * nl + .18) + saturate(.22 - .89 * nl) * tlTransmit * 1.14;
    result.directDiffuse += source.color * gather * BRDF_Lambert(surface.diffuseColor);
  #else
    float nv = saturate(dot(n, eye));
    float facing = saturate(-dot(eye, source.direction));
    float glow = facing * facing;
    glow = glow * glow * glow;
    float back = saturate(.22 - .91 * nl) * (.86 + .91 * glow);
    float transmit = back * tlTransmit * (1.0 - .54 * bladeThickness);
    float wrap = saturate(.84 * nl + .22);
    #ifdef TL_CROWN
      float lightWrap = saturate(.789*nl + .268);
      float translucence = transmit * (.96+.43*glow) + .084*tlTransmit*saturate(-nl+.6);
      vec3 irradiance = source.color * (lightWrap + translucence * vec3(1.046,1.224,.982));
    #else
      vec3 irradiance = source.color * (wrap + transmit * vec3(1.08, 1.13, .86));
    #endif
    #ifdef TL_BROADLEAF
      // A narrow forward lobe through the lamina dies away behind
      // woody ribs. In grazing light the underside reads a little cooler.
      float thinPass = (1.-bladeThickness)*(1.-bladeThickness);
      irradiance += source.color * vec3(1.,1.17,.68)
        * transmit * thinPass * (.19+.67*glow*glow);
      if (!gl_FrontFacing) irradiance *= vec3(.943,1.027,1.114);
    #endif
    result.directDiffuse += irradiance * BRDF_Lambert(surface.diffuseColor);
    vec3 halfDir = normalize(source.direction + eye + vec3(.00001));
    float wax = pow(saturate(dot(n, halfDir)), 24.);
    float rim = 1. - nv;
    float fresnel = .009 + .04 * rim * rim * rim;
    #if defined(TL_BROADLEAF) && !defined(TL_FIG_LEAF)
      fresnel += (gl_FrontFacing ? .033 : .016) * (1.-.67*bladeThickness);
    #endif
    #ifdef TL_FIG_LEAF
      // The adaxial wax catches a broad, broken highlight. Fine hairs on
      // the underside soften the reflection where the leaf turns over.
      float ffCuticle = gl_FrontFacing ? .087 : .031;
      float ffHalf = saturate(dot(n,halfDir));
      fresnel += ffCuticle*(1.-.56*bladeThickness);
      wax = .71*pow(ffHalf,47.)+.29*pow(ffHalf,8.5);
    #endif
    result.directDiffuse += source.color * wax * fresnel * saturate(nl) * vBlade.z;
  #endif
}
#undef RE_Direct
#define RE_Direct directLeaf
`

const leafUniforms = /* glsl */ `
uniform vec3 tlTree;
uniform float tlYear;
uniform vec3 tlShade;
uniform vec3 tlMid;
uniform vec3 tlBright;
uniform vec3 tlNextShade, tlNextMid, tlNextBright;
varying vec2 vSeason;
uniform vec3 tlSun;
uniform float tlTransmit;
uniform float tlMoisture;
uniform float tlGold;
varying vec4 vBlade;
#ifdef TL_DISTANT
  varying vec3 vSpray;
#endif
`

const sprayUniforms = /* glsl */ `
uniform vec3 tlShade, tlMid, tlBright;
uniform vec3 tlNextShade, tlNextMid, tlNextBright;
uniform vec3 tlSun;
varying vec3 vSpray;
`
// Along the lee of a backlit crown, incident light can pass through several
// layers of pigmented tissue before reaching a blade. Project the solar
// direction onto the actual, rotated branch rather than the view direction.
// Flutter reads leafData.w directly, freeing this channel in the colour pass.
const canopyLight = /* glsl */ `
vBlade = leafData;
vec3 mpBranch = canopyPosition;
#ifdef USE_INSTANCING
  mpBranch = mat3(instanceMatrix) * mpBranch;
#endif
mpBranch = mat3(modelMatrix) * mpBranch;
float mpRadial = -dot(mpBranch.xz,tlSun.xz)/max(.18,tlTree.x);
vBlade.w = smoothstep(-.113,.336,mpRadial) * (.64+.36*leafData.z);
`
const sprayPigment = /* glsl */ `
vBlade = leafData;
vec3 budShade = mix(tlShade,tlNextShade,vSeason.x);
vec3 budMid = mix(tlMid,tlNextMid,vSeason.x);
vec3 budBright = mix(tlBright,tlNextBright,vSeason.x);
vSpray = mix(budShade, budMid, smoothstep(.025, .515, leafData.x));
vSpray = mix(vSpray, budBright, smoothstep(.47, .962, leafData.x));
vSpray *= leafData.z * .9 + .13;
#ifdef TL_LACE
  float mpHoney = smoothstep(.064,.316,budMid.r-budMid.g) * smoothstep(-.06,.233,tlSun.y);
  vSpray *= 1.+vec3(.122,.263,.084)*mpHoney*(.64+.47*leafData.x);
  #ifdef TL_MAPLE_SKY
    // In the wooded bank, deeper pigments persist longer below
    // overlapping boughs. Unobstructed tips retain their warm light.
    float mpLate = mpHoney*smoothstep(.244,.428,budBright.g);
    vSpray *= 1.-mpLate*vShadeField.x*vec3(.457,.492,.326);
    vec3 mpLow = vec3(.241,.104,.026) * (.624+.972*leafData.x) * leafData.z;
    vSpray = mix(vSpray,mpLow,.492*mpLate*vShadeField.y);
  #endif
#endif
#if defined(TL_BLACK_PINE) && defined(USE_INSTANCING)
  // A whole tree shares a stable wax tint, with fresher needles at the
  // tip of each shoot. Pigment changes do not require another draw.
  float pnWax = fract(dot(instanceMatrix[3].xz,vec2(.3383,.5721)));
  #ifdef TL_PINE_ASPECT
    // Skylight catches the outer needles as they turn around their stem.
    vSpray = vSpray * 1.116 + .097 * budMid;
  #endif
  vSpray *= mix(vec3(.823,.935,1.16),vec3(1.19,1.076,.816),pnWax)
    * (.774+.437*uv.y);
#endif
`
const pineAspect = /* glsl */ `

#ifdef USE_INSTANCING
  // Preserve the ratio of shoot height to spread even when a nursery
  // trunk has been stretched to make a narrow, upright forest companion.
  float pnWidth = length(instanceMatrix[0].xyz);
  float pnRatio = length(instanceMatrix[1].xyz) / max(.001,pnWidth);
  float pnLean = smoothstep(1.115,2.609,pnRatio);
  float pnWide = 1. + .327*pnLean;
  float pnUp = mix(1.,1.427/max(1.427,pnRatio),pnLean);
  transformed += pnOffset * vec3(pnWide-1.,pnUp-1.,pnWide-1.);
#endif
`
const distantSample = /* glsl */ `
#ifdef TL_LACE
  #ifdef TL_MAPLE_SKY
    float mpHaze = smoothstep(4.6,14.3,vViewPosition.z);
    vec4 plate = texture2D(map, vMapUv, -.32+.608*mpHaze);
  #else
    vec4 plate = texture2D(map, vMapUv, -.37);
  #endif
#elif defined(TL_WILLOW)
vec4 plate = texture2D(map, vMapUv, -.724);
#elif defined(TL_PINE_ASPECT)
vec4 plate = texture2D(map, vMapUv, -.617);
#else
vec4 plate = texture2D(map, vMapUv);
#endif
if (plate.a < alphaTest) discard;
diffuseColor.a = plate.a;
#ifdef TL_LACE
  // Each small blade carries a different red-channel pigment density.
  // Keep the individual silhouettes distinct even in the far grove.
  float density = plate.r / max(.385, plate.a);
  float mottling = clamp((density - .628)*1.91,-.52,.53);
  #ifdef TL_MAPLE_SKY
    mottling *= 1.-.37*mpHaze;
  #endif
  diffuseColor.rgb = vSpray * (vec3(.936) + vec3(.73,1.23,1.04)*mottling);
#elif defined(TL_WILLOW)
  #ifdef TL_FRINGE
    // Read the tonal changes within each spray on the two near bank
    // trees. Reduce the harsh silhouette of a distant, foreshortened leaf.
    float swLight = plate.r / max(.387,plate.a);
    float ss = clamp(.89 + 1.635*(swLight-.619),.59,1.348);
    diffuseColor.a = .157+.843*smoothstep(.137,.686,plate.a);
  #else
    float ss = clamp(.43+plate.r/max(plate.a,.46),.54,1.17);
  #endif
  diffuseColor.rgb = vSpray * ss * (gl_FrontFacing ? vec3(1.) : vec3(1.01,1.11,1.36));
#elif defined(TL_FIG_LEAF)
  float ffTone = plate.r/max(.46,plate.a);
  diffuseColor.rgb = vSpray * clamp(-.163+1.851*ffTone,.421,1.373)
    * (gl_FrontFacing ? vec3(.98,1.,1.022) : vec3(1.15,1.183,1.223));
#elif defined(TL_PINE_ASPECT)
  diffuseColor.rgb = vSpray * clamp(.264 + plate.r / max(.52, plate.a), .484, 1.19);
#else
  diffuseColor.rgb = vSpray * clamp(.34 + plate.r / max(.51, plate.a), .57, 1.25);
#endif
`

const plateSample = /* glsl */ `
#ifdef TL_CROWN
vec4 plate = texture2D(map, vMapUv, -.245);
#elif defined(TL_WILLOW)
vec4 plate = texture2D(map, vMapUv, -.371);
#elif defined(TL_FIG_LEAF)
vec4 plate = texture2D(map,vMapUv,-.357);
#elif defined(TL_GIANT_SPRAY)
vec4 plate = texture2D(map, vMapUv, -.74);
#else
vec4 plate = texture2D(map, vMapUv);
#endif
if (plate.a < alphaTest) discard;
diffuseColor.a = plate.a;
vec3 tissue = min(vec3(1.), plate.rgb / max(.56, plate.a));
#ifdef TL_CROWN
float lamina = mix(.643, plate.r/max(.318,plate.a), smoothstep(.26, .73, plate.a));
#else
float lamina = mix(.64, tissue.r, smoothstep(.3, .79, plate.a));
#endif
float lens = 1. - smoothstep(.35, 1.15, vViewPosition.z);
float edge = (1. - smoothstep(.45, .98, plate.a)) * lens;
float along = vMapUv.y;
#ifdef TL_WILLOW
  if (vMapUv.x > .25) along = fract(along * 2.);
  else lamina = clamp(.612+1.18*(lamina-.667),.16,.97);
#endif
#ifdef TL_CROWN
  along = clamp((along * 2048. - 520.) / 1520., 0., 1.);
#endif
#ifdef TL_FIG_LEAF
  bool ffFruit = vMapUv.x>.75 && vMapUv.y>.75;
  bool ffBlade = vMapUv.x<.75 && vMapUv.y>.25;
  if (ffBlade) along = clamp((along*2048.-520.)/1520.,0.,1.);
#endif
float grade = clamp(vBlade.x + (lamina - .64) * (1. + .31 * lens)
  + (along - .48) * lens * .26, 0., 1.);
vec3 budShade = mix(tlShade,tlNextShade,vSeason.x);
vec3 budMid = mix(tlMid,tlNextMid,vSeason.x);
vec3 budBright = mix(tlBright,tlNextBright,vSeason.x);
#ifdef TL_CROWN
  float mpAmber = smoothstep(.049,.377,budMid.r-budMid.g);
  float mpDay = smoothstep(-.078,.219,tlSun.y);
  float mpLate = smoothstep(.243,.423,budBright.g)*mpAmber*(1.-lens);
  vec2 mpBank = mpLate*vShadeField*(1.-.382*smoothstep(.636,.961,grade));
  // Carotenoid-rich patches alternate with crimson sprays as chlorophyll
  // recedes. Preserve the fine density variation within a single lamina.
  float mpFlush = smoothstep(.282,.692,vBlade.x);
  grade = clamp(grade+mpAmber*(.154*mpFlush-.071)*(.99-.68*lens)
    -.076*mpBank.x+.063*(vBlade.y-.5)*mpLate,0.,1.);
#endif
vec3 pigment = mix(budShade, budMid, smoothstep(.025, .515, grade));
pigment = mix(pigment, budBright, smoothstep(.47, .962, grade));
float vein = tissue.g;
float spot = smoothstep(.095, .84, tissue.b);
float damage = spot * (.42 + .58 * vBlade.y) * (1.32 - .4 * tlMoisture);
#ifdef TL_FIG_LEAF
  if (ffFruit) damage=0.;
#endif
if (damage > .82) discard;
#ifdef TL_CROWN
// Pigment is thinner around the terminal capillaries. The thick primary
// ribs remain dark on the transmitted side instead of outlining the leaf.
float mpFine = smoothstep(.035,.41,vein) * (1.-smoothstep(.64,.931,vein));
pigment = mix(pigment,budBright,.36*vein+.14*mpFine);
pigment += budBright * (.117*edge+.068*lens*mpFine);
pigment *= 1.-.152*lens*smoothstep(.54,.88,vein);
// In the filtered light below the crown, preserve deeper carmine
// between the sunlit fans. A few interior sprays retain chlorophyll.
pigment *= 1.-mpBank.x*vec3(.331,.391,.226);
vec3 mpRetained = mix(vec3(.383,.061,.036),vec3(.183,.219,.039),smoothstep(.657,.94,vBlade.y));
vec3 mpLow = mpRetained * (.58+.89*grade+.237*vein);
pigment = mix(pigment,mpLow,.583*mpBank.y);
// Deep red anthocyanin collects around the insertion. Veins and thin
// shoulders remain amber as the outer cuticle dries.
float mpSolo = lens * step(vMapUv.x,.75) * step(.25,vMapUv.y);
float mpCrimson = mpSolo * mpAmber * (1.-.63*vein) * (1.-.53*smoothstep(.44,.89,along));
pigment *= mix(vec3(1.),vec3(1.123,.527,.69),mpCrimson);
if (mpSolo>.002) {
  // The tall relief channel traces the nine major rays. Smaller vessels
  // remain warm and fine where they branch out across the lamina.
  float mpRib = smoothstep(.531,.864,vein);
  float mpAir = smoothstep(.128,.444,vein) * (1.-mpRib);
  vec3 mpCore = budBright * vec3(.91,.86,.71);
  vec3 mpCell = pigment * (vec3(.924,.689,.736)+.67*(lamina-.556));
  mpCell = mix(mpCell,budBright,.22*mpAir);
  mpCell = mix(mpCell,mpCore,.85*mpRib);
  // Pale bridges and deepening crimson follow different lobes as the
  // blade turns. Keep them in lamina coordinates through curling.
  vec2 lobes = vec2((vMapUv.x*2048.-768.)/1520.,along-.298);
  float angle = atan(lobes.x,lobes.y+.000001);
  float radius = length(lobes);
  float pigmentBand = .46*sin(5.1*angle+vBlade.y*9.+.49*lamina)
    + .34*cos(8.7*angle+radius*14.)+.2*sin(19.*angle-6.*radius);
  float glaze = smoothstep(.41,.86,radius+.54*pigmentBand+.218*lamina);
  float warm = mpAmber*glaze*(1.-mpRib)*smoothstep(.03,.31,radius);
  vec3 lightEdge = mix(vec3(.913,.182,.011),vec3(1.,.604,.036),smoothstep(.413,.816,lamina));
  mpCell = mix(mpCell,lightEdge,.71*warm);
  mpCell *= 1.+.217*pigmentBand*smoothstep(.016,.17,radius);
  float mpNeck = .75+.25*smoothstep(.306,.379,along);
  pigment = mix(pigment,mpCell,mpSolo*mpNeck);
}
#else
pigment = mix(pigment, mix(pigment * 1.13, budBright, .62), vein * .9);
pigment += budBright * (.35 * edge + .58 * lens * min(.18, vein));
#endif
pigment = mix(pigment, vec3(.48,.18,.049), .53 * (1. - vSeason.y));
#if defined(TL_TIMELAPSE) && defined(TL_CROWN)
  // In autumn a young shoot is lit through its thin gold-coloured tissue.
  // Keep the veins and fine variation as the blade gradually reddens.
  if (tlGold > .5) {
    float flushLight = smoothstep(.0,.91,1.-vSeason.y);
    float thinZone = clamp(.47*grade + 1.94*(lamina-.562) + .46*vein, .0, 1.);
    vec3 honey = mix(vec3(.89,.276,.024), vec3(1.,.721,.146), thinZone);
    honey *= .58 + .59*grade + .27*vein;
    pigment = mix(pigment, honey, .91*flushLight);
    totalEmissiveRadiance += pigment * (.115 * flushLight);
  }
#endif
pigment *= clamp(1. + (lamina - .65) * 1.57, .46, 1.46);
#ifdef TL_BROADLEAF
  // A small constellation of irregular rusty lesions per blade. Use
  // tissue density for the broken rims, leave the main ribs intact and
  // stop the loss at the stalk. Avoid the fig fruit and spray atlas.
  float eligible = lens * smoothstep(.274,.43,along);
  #ifdef TL_CROWN
    eligible *= mpSolo;
  #elif defined(TL_FIG_LEAF)
    if (!ffBlade) eligible=0.;
  #elif defined(TL_WILLOW)
    eligible *= 1.-step(.25,vMapUv.x);
  #endif
  if(eligible>.001) {
    vec2 grid = vMapUv * vec2(16.,19.) + vec2(12.41*vBlade.y,tlTree.z*.748);
    vec3 seed = fract(floor(grid).xyx * vec3(.1031,.103,.0973)+vBlade.y);
    seed += dot(seed,seed.yzx + 33.33);
    vec3 dice = fract((seed.xxy + seed.yzz)*seed.zyx);
    vec2 q = fract(grid)-(.248+.504*dice.xy);
    q.y += .37*q.x;
    q.y += .034*sin(q.x*29.+dice.z*24.);
    float d = length(q*vec2(1.,1.26))+.17*(lamina-.6)+.139*vein;
    float size = (.051+.143*dice.x)*smoothstep(.687,.959,dice.z);
    // Scarring appears after the blade has opened. During year
    // playback retain the same sites as the senescent tissue dries.
    float weeks = tlYear<0. ? 1. : smoothstep(.13,.54,tlYear);
    float wear = eligible * (.094+.906*weeks) * (1.22-.41*tlMoisture)
        * smoothstep(.012,.066,size)*smoothstep(.14,.87,vSeason.y);
    float core = smoothstep(.0,.051,size-d)*wear;
    float rim = smoothstep(-.081,.009,size-d)*wear;
    if(core>.737 && dice.z>.893 && vein<.456) discard;
    pigment = mix(pigment,vec3(.539,.227,.027)*(.698+lamina),.46*rim);
    damage = max(damage,core*.973);
    float tipDry = smoothstep(.72,1.,along+.136*(.63-lamina)+.057*(vBlade.y-.53));
    damage = max(damage,weeks*eligible*tipDry*(1.-vein)*(.859-.65*tlMoisture));
  }
#endif
pigment = mix(pigment, vec3(.078,.023,.008)*(.42+lamina), damage);
diffuseColor.rgb = pigment * (vBlade.z * .90 + .13);
bladeThickness = clamp(vein + .56 * damage, 0., 1.);
#ifdef TL_BROADLEAF
  bladeThickness = clamp(.89*bladeThickness+.25*damage+.334*(lamina-.433)+.12*(vBlade.y-.5),0.,1.);
#endif
#ifdef TL_FIG_LEAF
  float ffDay = smoothstep(-.074,.226,tlSun.y);
  float ffBack = gl_FrontFacing ? .06 : .88;
  float ffGlow = (.021+.063*ffBack)*ffDay;
  float ffHighlight = smoothstep(.31,.839,vein);
  if (ffFruit) {
    vec3 ffSkin = pow(tissue,vec3(2.219));
    float ffRed = smoothstep(.286,.679,vBlade.x);
    float ffHigh = saturate(.476+.529*dot(normalize(vNormal),viewMatrix[1].xyz));
    float ffAir = saturate(.24+.82*ffHigh);
    float ffLip = smoothstep(.976,.989,vMapUv.y);
    float ffStem = 1.-smoothstep(.811,.847,vMapUv.y);
    float ffFilm = saturate(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))));
    // The mouth of a ripe fig becomes dark and slightly pinched.
    // The second, younger fruit still has ochre on its flanks.
    vec3 ffBlush = mix(vec3(1.04,1.26,.716),vec3(.891,.851,1.127),ffRed);
    ffSkin *= mix(ffBlush,vec3(.858,.966,.969),ffStem);
    ffSkin *= (.419+.582*ffAir)*(.991-.564*ffLip);
    if(vBlade.x < .21) {
      float ffFold = smoothstep(.789,.939,vMapUv.y);
      vec3 ffSheath = mix(vec3(.136,.102,.034),vec3(.487,.107,.039),ffFold);
      ffSkin = (.44+.713*tissue.r)*ffSheath + .22*ffSkin;
    }
    float ffRime = (.052*ffFilm*ffFilm+.039*ffHigh*ffHigh)*ffDay;
    ffSkin += ffRime * vec3(.807,.673,.811) * (1.-ffLip);
    diffuseColor.rgb = ffSkin*(.131+.871*vBlade.z);
    bladeThickness = .952;
    totalEmissiveRadiance += .054*diffuseColor.rgb*ffDay;
  } else {
    float ffMicro = ffBlade ? lens : 0.;
    float ffFilm = saturate(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))));
    float ffPearl = ffFilm*ffFilm*(.067+.123*ffBack)*ffDay;
    vec3 ffField = mix(vec3(.091,.19,.022),vec3(.157,.379,.119),grade);
    diffuseColor.rgb = mix(diffuseColor.rgb,ffField*max(.27,1.+2.41*(lamina-.62)),.211*ffMicro);
    vec3 ffSilk = mix(vec3(.383,.491,.086),vec3(.717,.726,.365),ffHighlight);
    diffuseColor.rgb = mix(diffuseColor.rgb,ffSilk,(.486+.401*ffMicro)*ffHighlight);
    diffuseColor.rgb += ffMicro*ffPearl*vec3(.714,.819,1.);
    if(ffMicro > .016) {
      // A glossy upper surface reflects bright sky through gaps in
      // the canopy. The tiny cells break up that broad reflection.
      vec3 ffRay = reflect(-normalize(vViewPosition),normalize(vNormal));
      vec3 ffLight = (viewMatrix*vec4(-.398,.293,.869,0.)).xyz;
      float ffSky = smoothstep(.418,.971,dot(ffRay,ffLight));
      float ffDisk = smoothstep(.623,.946,dot(ffRay,viewMatrix[1].xyz));
      float ffCell = 1.-smoothstep(.005,.222,vein);
      float ffGloss = (.096*ffSky*ffSky+.113*ffDisk)*ffMicro*ffDay;
      vec3 ffCloud = vec3(.631,.792,.938)*ffGloss*(.148+.852*ffCell);
      diffuseColor.rgb += ffCloud;
      totalEmissiveRadiance += .19*ffCloud;
      float ffAxis = smoothstep(.009,.173,along)*(1.-smoothstep(.177,.317,along));
      diffuseColor.rgb *= 1.-ffAxis*ffHighlight*.124;
      float ffPetiole = (1.-smoothstep(.149,.186,along))*ffHighlight;
      float ffFacing = saturate(.5+.5*dot(normalize(vNormal),viewMatrix[1].xyz));
      diffuseColor.rgb *= mix(vec3(1.), (.553+.664*ffFacing)*vec3(.91,1.018,.718),ffPetiole);
      diffuseColor.rgb += .019*ffPetiole*ffCell*ffFacing;
    }
    diffuseColor.rgb += ffBack*(.019+.031*grade)*vec3(.764,.896,.41);
    bladeThickness = .137+.749*vein;
    totalEmissiveRadiance += ffGlow*(diffuseColor.rgb+.319*budMid);
  }
#endif
#ifdef TL_PINUS
  if (vRime.z > .5) {
    // The second byte, on the solid tissue swatch only, distinguishes
    // the needle, sheath, bud scale, downy margin, twig and inner bud.
    // Keep the wax bloom of the paired blades cool against a warmer tip.
    float pnAge = vBlade.x;
    float pnTone = smoothstep(.087,.876,pnAge);
    float pnDay = smoothstep(-.052,.142,tlSun.y);
    float pnSilk = pow(saturate(1.-abs(dot(normalize(vNormal),normalize(vViewPosition)))),2.);
    float pnBack = clamp(pnSilk,0.,1.) * pnDay;
    vec3 pnCell = mix(vec3(.011,.051,.031),vec3(.107,.24,.081),pnTone);
    // Stable detail in the moving needle's own space. Keep the papery
    // scales and dry tips fixed to the twig when the camera changes.
    vec3 pnP = vPineRest * 1000.;
    float pnFine = .5+.27*sin(dot(pnP,vec3(2.1,4.4,-1.84)))+.23*cos(dot(pnP,vec3(3.63,1.83,5.21)));
    float pnSunlit = saturate(dot(viewMatrix[1].xyz,normalize(vNormal))*.5+.5);
    float pnCool = .5+.5*sin(dot(pnP,vec3(.71,.57,.881)));
    float pnDew = saturate(dot(reflect(-normalize(vViewPosition),normalize(vNormal)),viewMatrix[1].xyz));
    float pnHighlight = pnDay * pow(pnDew,26.);
    if (vRime.z < 1.5) {
      pnCell = mix(pnCell,budMid,.213);
      float pnTipFade = smoothstep(.009,.023,vBlade.w);
      float pnWear = pnTipFade*smoothstep(.391,.79,pnAge+.103*pnCool);
      pnCell *= vec3(.814,.956,1.072)*(.624+.62*pnSunlit+.156*pnCool);
      pnCell = mix(pnCell,vec3(.374,.389,.083),pnWear*.448);
      totalEmissiveRadiance += vec3(.103,.153,.148)*pnHighlight*(.44+.56*pnFine)
        + vec3(.021,.03,.026)*pnDay*pnTipFade*pnSunlit;
      pnCell += vec3(.036,.061,.041)*pnBack;
      pnCell = mix(pnCell,vec3(.527,.394,.107),smoothstep(.842,.919,pnAge));
      bladeThickness = .314;
      totalEmissiveRadiance += pnCell * pnDay * .086;
    } else if (vRime.z < 2.5) {
      pnCell = mix(vec3(.113,.066,.029),vec3(.562,.487,.361),pnTone);
      bladeThickness = .513;
    } else if (vRime.z < 3.5) {
      pnCell = mix(vec3(.117,.037,.014),vec3(.607,.477,.353),pnTone);
      pnCell += vec3(.117,.132,.149)*pnBack+.046*(pnFine-.5);
      pnCell *= vec3(1.05,.883,.734)*(.62+.75*pnFine);
      totalEmissiveRadiance += pnHighlight*vec3(.17,.169,.147)*pnCool;
      bladeThickness = .846;
    } else if (vRime.z < 4.5) {
      pnCell = mix(vec3(.454,.362,.286),vec3(.849,.819,.727),pnTone);
      totalEmissiveRadiance += pnCell * pnDay * .287;
      bladeThickness = .061;
    } else if (vRime.z < 5.5) {
      pnCell = mix(vec3(.079,.043,.019),vec3(.177,.154,.043),pnTone);
      bladeThickness = .946;
    } else if (vRime.z < 6.5) {
      pnCell = mix(vec3(.097,.046,.028),vec3(.377,.267,.224),pnTone);
      bladeThickness = .92;
    } else {
      pnCell = mix(vec3(.136,.037,.005),vec3(.411,.157,.017),pnTone);
      bladeThickness = .74;
    }
    diffuseColor.rgb = pnCell * (.084+.934*vBlade.z);
  }
#endif
#ifdef TL_WILLOW
  // The waxy underside of a willow leaf reflects more of the sky.
  float swLight = smoothstep(-.038,.18,tlSun.y);
  float swMacro = (1.-step(.25,vMapUv.x)) * lens;
  #ifdef TL_FRINGE
    // The first fraction of a pixel of unresolved tissue along each
    // hanging blade can transmit some background. Keep the interior
    // opaque and depth-tested; the shadow pass still has a binary edge.
    float swCoverage = smoothstep(.121,.558,plate.a);
    diffuseColor.a = .247+.753*swCoverage;
  #endif
  float silver = gl_FrontFacing ? .061 : .704;
  float swAngle = silver * smoothstep(.015,.073,abs(lamina-.609)+.043*vBlade.y);
  float swGrey = dot(diffuseColor.rgb,vec3(.18,.71,.11));
  vec3 wax = swGrey*vec3(.781,.956,.729);
  diffuseColor.rgb = mix(diffuseColor.rgb,wax,.464*swAngle);
  diffuseColor.rgb *= .739 + .335*swLight;
  diffuseColor.rgb += .049*swAngle*swLight*vec3(.364,.59,.517);
  diffuseColor.rgb += swMacro * swLight * (.031+.089*lamina) * budBright;
  diffuseColor.rgb += (1.-swMacro)*swLight*(1.-plate.a)*.034*budBright;
  bladeThickness = max(.14,bladeThickness*(.89-.054*swMacro));
#endif
`

// Surface-gradient bump mapping in view space. The height field is measured
// in metres and diminishes at the distance where the relief is subpixel.
const relief = /* glsl */ `
#ifdef TL_FIG_LEAF
float skin = (ffFruit ? .000051*lamina : .000194*vein + .000097*lamina - .000047*damage)
#elif defined(TL_CROWN)
float skin = (.000162 * vein + .000032 * lamina - .000027 * damage)
#else
float skin = (.000097 * vein + .000032 * lamina - .000027 * damage)
#endif
  * (1. - smoothstep(.32, .94, vViewPosition.z));
vec3 dpX = dFdx(-vViewPosition), dpY = dFdy(-vViewPosition);
vec2 heights = vec2(dFdx(skin), dFdy(skin));
if (vViewPosition.z < .95) {
  #ifdef TL_BROADLEAF
    // Retain the smooth normals of individual folds, adding the moving
    // tilt of the drawn triangle so highlights follow its actual motion.
    vec3 faceTilt = cross(dpX,dpY);
    if(dot(faceTilt,faceTilt)>1.e-19)
      normal = normalize(mix(normal,normalize(faceTilt),.31*lens));
  #endif
  vec3 cotX = cross(dpY, normal), cotY = cross(normal, dpX);
  float detSkin = dot(dpX, cotX);
  vec3 gradSkin = heights.x * cotX + heights.y * cotY;
  normal = normalize(normal - sign(detSkin) * gradSkin / max(1.e-11, abs(detSkin)));
}
`
const diffuseBounce = /* glsl */ `
vec3 toSun = (viewMatrix * vec4(tlSun, 0.)).xyz;
float sunThrough = saturate(-dot(toSun, normalize(vViewPosition)));
float thin = (1.0 - .67 * bladeThickness) * tlTransmit;
float scatter = (.047 + .165 * sunThrough * thin) * vBlade.z * vBlade.z;
#ifdef TL_CROWN
  // A second, diffuse transmission through neighbouring leaf tissue gives
  // the shadow side of late-season sprays its broader copper light. Attenuate
  // it along woody veins, in the interior canopy and as the sun goes down.
  float mpPass = (.031+.116*mpAmber)*(.86+.19*sunThrough)*thin*vBlade.z;
  vec3 mpBounce = diffuseColor.rgb*vec3(1.19,1.48,.98)+.038*budBright*vBlade.z;
  totalEmissiveRadiance += mpBounce * mpPass * mpDay * (1.-.41*mpBank.x);
  // Cool sky filtering through fresh green lobes, with a lighter
  // yellow-green scattering band along the fine vessels.
  float fresh = mpDay*mpSolo*(1.-mpAmber)*smoothstep(.006,.056,budMid.g-budMid.r);
  vec3 chlorophyll = diffuseColor.rgb*vec3(.413,1.093,.53)
    + vec3(.026,.083,.006)*thin*(.51+.79*grade+.59*mpFine);
  totalEmissiveRadiance += chlorophyll * fresh * (1.-.71*damage);
  scatter *= .21+.79*mpDay;
#endif
totalEmissiveRadiance += diffuseColor.rgb * scatter * vec3(1.04, .91, .77);
`

const canopyBounce = /* glsl */ `
#include <lights_fragment_end>
float mpShade = 1.-smoothstep(.036,.479,reflectedLight.directDiffuse.r);
float mpVeil = mpShade * vBlade.w * thin * mpDay * mpAmber * (1.-.57*lens);
vec3 mpWarm = diffuseColor.rgb * vec3(.566,.711,.341) + .09 * budBright * grade;
reflectedLight.indirectDiffuse += mpWarm * mpVeil * (1.-.428*mpBank.x);
reflectedLight.indirectDiffuse *= 1.-.157*mpBank.x;
// The back-lit spray still shows fine amber tissue in the strongest
// highlights. Use the existing vascular plate as the transmission mask.
float sunPatch = smoothstep(.341,1.83,reflectedLight.directDiffuse.r);
float vascular = smoothstep(.017,.471,vein);
float mpFilm = mpAmber * (1.-lens)*sunPatch;
reflectedLight.directDiffuse *= 1.-mpFilm*(.092+.23*vascular+.18*(.61-lamina));
reflectedLight.indirectDiffuse *= 1.-mpBank.x*.13*(1.-lens);
`

export function leafMaterial(species, lod, uniforms, distant = lod >= 2) {
  if (species === 'dragon') return bladeMaterial(uniforms, canopyPlate(species,lod), distant)
  const needles = species === 'pine' || species === 'sequoia'
  const companionPine = species === 'pine' && lod >= 2
  const crown = species === 'maple' && lod < 2
  const alphaTest = species === 'maple' ? lod >= 2 ? .307 : .292 : lod >= 2 ? needles ? .25 : .32 : needles ? .27 : .373
  const material = new THREE.MeshLambertMaterial({
    map: canopyPlate(species, lod),
    alphaTest: companionPine ? .334 : alphaTest,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
    fog: true,
  })
  material.name = 'Foliage · ' + species
  if (species === 'banyan') {
    material.defines = { ...material.defines, TL_FIG_LEAF: 1 }
    material.alphaTest = lod>=2 ? .279 : .317
  }
  if (species === 'willow') {
    material.defines = { ...material.defines, TL_WILLOW: 1 }
    material.alphaTest = lod >= 2 ? .395 : distant ? .241 : .233
    if (!distant || lod === 1) {
      material.defines.TL_FRINGE = 1
      material.transparent = true
      material.forceSinglePass = true
      material.depthWrite = true
    }
  }
  if (!distant && !needles) material.defines = { ...material.defines, TL_BROADLEAF: 1 }
  if (crown) material.defines = { ...material.defines, TL_MAPLE_SKY: 1 }
  if (distant && species === 'maple') material.defines = { ...material.defines, TL_LACE: 1 }
  if (distant && species === 'pine') material.defines = { ...material.defines, TL_BLACK_PINE: 1 }
  if (companionPine) material.defines = { ...material.defines, TL_PINE_ASPECT: 1 }
  if (species === 'pine' && lod === 0)
    material.defines = { ...material.defines, TL_PINUS: 1 }
  if (species === 'sequoia' && !distant)
    material.defines = { ...material.defines, TL_GIANT_SPRAY: 1 }
  material.customProgramCacheKey = () => (distant ? 'tl-foliage-far' : 'tl-foliage-' + lod + (crown ? '-crown' : ''))
    + (needles ? '-needle' : '')
  material.onBeforeCompile = shader => {
    windShader(shader, uniforms, true)
    if (companionPine) shader.vertexShader = 'attribute vec3 pnOffset;\n' + patchShader(shader.vertexShader, ['vec3 canopyPosition = transformed;', pineAspect + '\nvec3 canopyPosition = transformed;'])
    if (lod === 0) trailCoverage(shader)
    else shader.fragmentShader = patchShader(shader.fragmentShader, ['#include <alphatest_fragment>', ''])
    if (crown) {
      shader.vertexShader = 'attribute float crownShade; varying vec2 vShadeField;\n' + patchShader(shader.vertexShader, ['vec3 canopyPosition = transformed;', [
          'vec3 canopyPosition = transformed;',
          'float mpShadeDepth = smoothstep(.046,.49,crownShade);',
          'float mpHold = smoothstep(.425,.982,mpShadeDepth+.276*(.573-leafData.x)+.346*(leafData.y-.5));',
          'vShadeField = vec2(mpShadeDepth*(.764-.214*leafData.x),mpHold*(.532+.235*leafData.y));'
        ].join('\n')])
      shader.fragmentShader = 'varying vec2 vShadeField;\n' + shader.fragmentShader
    }
    if (distant) shader.vertexShader = sprayUniforms + patchShader(shader.vertexShader, ['vBlade = leafData;', sprayPigment])
    else if (crown) shader.vertexShader = 'uniform vec3 tlSun;\n' + patchShader(shader.vertexShader, ['vBlade = leafData;', canopyLight])
    shader.fragmentShader = (distant ? '#define TL_DISTANT\n' : crown ? '#define TL_CROWN\n' : '') + leafUniforms + patchShader(shader.fragmentShader, ['#include <lights_lambert_pars_fragment>', '#include <lights_lambert_pars_fragment>\n' + direct],
      ['#include <map_fragment>', distant ? distantSample : plateSample],
      ['#include <normal_fragment_maps>', lod === 0 ? relief : ''],
      ['#include <emissivemap_fragment>', distant ?
        'totalEmissiveRadiance += .085 * tlTransmit * diffuseColor.rgb;' : diffuseBounce])
    if (crown && !distant) shader.fragmentShader = patchShader(shader.fragmentShader, ['#include <lights_fragment_end>', canopyBounce])
    if (needles) {
      const rime = 'uniform float tlSnow; varying vec3 vRime; varying vec3 vPineRest;\n'
      shader.vertexShader = rime + patchShader(shader.vertexShader, ['#include <begin_vertex>', `
        #include <begin_vertex>
        vRime = vec3(0.); vPineRest = position;
        #ifdef TL_PINUS
          float pnTip = step(abs(uv.x-.509765625),.00001)*step(abs(uv.y-.422526042),.00001);
          vRime.z = pnTip*(255.*leafData.y-93.);
        #endif
        if (tlSnow > 0.) {
          // The modeled fascicles sample a tiny intact swatch on each
          // plate. They receive individual, directional flecks of rime.
          #ifdef TL_PINUS
            float closeNeedle = pnTip;
          #else
            float closeNeedle = step(abs(uv.x-.513), .004) * step(abs(leafData.y-.36862745), .0002);
          #endif
          float band = dot(position, vec3(3.43, 4.93, 2.15)) * (1. + 91.*closeNeedle);
          vRime = vec3(mix(abs(normal.y), normal.y, closeNeedle), .5 + .5*sin(band + .72 * normal.x), max(closeNeedle,vRime.z));
        }
      `])
      shader.fragmentShader = rime + patchShader(shader.fragmentShader, ['#include <color_fragment>', `
        if (tlSnow > 0.) {
          // Powder collects first on the upper, exposed ends of the fascicles.
          // The darker shafts and the underside stay visible between clumps.
          float shelf = .39 * vRime.x + .27 * vBlade.z + .21 * vBlade.w + .18 * vRime.y;
          float load = tlSnow * (.66 + .29 * vRime.y) + shelf - .34*vBlade.y - .745;
          float flake = .155 * (plate.r - .61) + .11 * (plate.g - .16);
          float coat = smoothstep(.07, .56, load + flake) * min(.95, .46 + vBlade.w * .69);
          #ifdef TL_PINUS
            // Early flurries settle on the exposed ends of adjacent
            // fascicles. A broad patch, shared in branch space, lets the
            // snow line follow the crowns instead of whitening a whole
            // spray in one step. Protect the underside and inset stems.
            vec3 frostSite = vPineRest * vec3(7.13,8.73,5.71);
            float windward = .5+.24*sin(frostSite.x+.87*frostSite.z)
              + .16*cos(frostSite.y*1.63-.84*frostSite.x)
              + .10*sin(3.97*frostSite.y+2.7*frostSite.z);
            float tuft = smoothstep(.017,.69,vBlade.w);
            float trap = .41*vRime.x+.32*vBlade.z+.27*tuft;
            float edge = .21*(vRime.y-.5)+.23*(windward-.5)
              + .18*(.5-vBlade.y)+.17*(plate.r-.54);
            float pin = smoothstep(.51,.84,plate.r-.43*plate.g);
            float dose = tlSnow*(1.-.223*smoothstep(.39,.86,tlSnow));
            float deposit = .843*dose + .526*trap + edge + .079*(pin-.42);
            float cover = smoothstep(.478,.848,deposit) * smoothstep(.016,.28,tlSnow);
            float ice = smoothstep(.38,.95,trap+.29*windward);
            // Snow lies on separate needles. Retain the vascular pattern
            // and blue-green pockets even at maximum accumulation.
            float keep = smoothstep(.073,.568,trap+.41*windward-.24*vBlade.y);
            float between = .57+.26*pin+.17*keep;
            coat = max(.83*coat,cover*(.42+.51*ice)*(.44+.56*tuft))*between;
          #endif
          if (vRime.z > .5) {
            float tip = smoothstep(.38,1.,vRime.x + .63*vRime.y + .59*tlSnow - .79);
            coat = (.012 + .48 * tip) * tlSnow;
          }
          vec3 powderTint = vec3(.74,.82,.88) * (.42 + .59 * vBlade.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, powderTint, coat);
          #ifdef TL_PINUS
            float daylight = smoothstep(-.106,.216,tlSun.y);
            totalEmissiveRadiance += vec3(.034,.052,.07)*daylight*coat*trap;
            bladeThickness = mix(bladeThickness,.85,coat);
          #endif
        }
        #include <color_fragment>
      `])
    }
  }
  return material
}
