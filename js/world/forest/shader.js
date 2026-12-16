// How a tree of the forest is drawn: the shader hooks of its bark, its leaves, its far picture and its shadow.
//
// Every tree is one row in a small float texture (treeTable): where it stands, how tall and wide it is, how it leans.
// The meshes of an archetype are drawn instanced; an instance carries only the number of its row and two fades. The
// vertex shader reads the row and stretches the archetype onto the tree (js/world/forest/plan.js axisShift does the same
// sum in JavaScript, for the colliders).
import * as THREE from 'three';
import { defineMaterial, newMat } from '../../render/materials.js';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { ARCHETYPES } from './archetypes.js';

// With alpha-to-coverage the alpha that is written chooses the samples; it must not stay in the picture, or the page shines through
export const keepAlpha = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};
defineMaterial('treeBark', { type: 'standard', roughness: 1, metalness: 0, shadow: 'both' });
defineMaterial('treeLeaf', {
  type: 'standard',
  roughness: 0.72,
  metalness: 0,
  side: THREE.DoubleSide,
  alphaTest: 0,
  depthFunc: THREE.EqualDepth,
  depthWrite: false,
  ...keepAlpha,
  shadow: 'both',
});
defineMaterial('treeFar', {
  type: 'standard',
  roughness: 0.95,
  metalness: 0,
  alphaToCoverage: true,
  ...keepAlpha,
  shadow: 'receive',
});
defineMaterial('treeBake', { type: 'shader', kind: 'helper' });
defineMaterial('treeFirst', {
  type: 'shader',
  kind: 'helper',
  side: THREE.DoubleSide,
  colorWrite: false,
  alphaToCoverage: true,
});
defineMaterial('treeCast', {
  type: 'depth',
  kind: 'helper',
  depthPacking: THREE.RGBADepthPacking,
  side: THREE.DoubleSide,
});

const ROW = 5,
  PER = 204; // texels per tree, trees per line of the table
export function treeTable(trees) {
  const lines = Math.max(1, Math.ceil(trees.length / PER)),
    d = new Float32Array(PER * ROW * lines * 4);
  trees.forEach((t, i) => {
    const A = ARCHETYPES[t.arch],
      o = (Math.floor(i / PER) * PER * ROW + (i % PER) * ROW) * 4;
    d.set(
      [
        t.x,
        t.y,
        t.z,
        t.yaw,
        t.H,
        t.base,
        t.D / A.D,
        t.r / (A.dbh / 2),
        ...t.lean,
        ...t.off,
        ...t.tint,
        t.sun,
        A.H,
        A.base * A.H,
        A.D / 2,
        t.arch,
      ],
      o,
    );
  });
  const tex = new THREE.DataTexture(d, PER * ROW, lines, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return tex;
}

// each kind's bark has its own tone
export const BARK_TONE = {
  tulip: [1.0, 0.98, 0.95],
  oak: [0.92, 0.92, 0.88],
  beech: [0.95, 0.97, 0.95],
  maple: [0.8, 0.77, 0.73],
  hickory: [0.84, 0.81, 0.76],
  hemlock: [0.92, 0.74, 0.62],
  spice: [0.8, 0.76, 0.7],
};
export const BARK_LAYER = { oak: 0, poplar: 1, beech: 2 }; // layers of assets/bark/bark-a.webp
export const toneOf = (A) => BARK_TONE[A.leaf.split('-')[0]].map((v) => v * (A.stems ? 0.62 : A.H < 5 ? 0.8 : 1)); // the stems of shrubs are dark

// values every forest material shares; index.js and design.js set them
export const U = {
  uTime: { value: 0 },
  uWind: { value: 0.55 },
  uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
  uSunDir: { value: new THREE.Vector3(-0.67, 0.574, 0.47) }, // towards the sun
  uShadow: { value: new THREE.Vector4(0, 0, 0, 0) }, // middle of the area the sun's shadow map covers (x, z), its half-width, 1 = there is one
  uThrough: { value: new THREE.Color(0.62, 0.86, 0.2) }, // what is left of sunlight that came through a leaf
  uSkyCube: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3()) }, // the sky's light from +x -x +y -y +z -z (ambient.js)
  uAir: { value: 0 }, // 1: js/render/air.js is in the materials and shades what stands under the trees
  uBody: { value: new THREE.Vector4(0, 0, 0, 0) }, // the body in Move mode (chest), w = 1: leaves between it and the camera step aside
  uRock: { value: 0 }, // 1: a place with cliffs, whose trees know whether the rock shades them
  uLeafOn: { value: 1 }, // 0 = the leaves are off
  uClose: { value: 0 }, // metres: sprays nearer than this are drawn leaf by leaf (close-leaves.js) and their cards are gone
  uPixel: { value: 0.00086 }, // how wide a pixel of the picture is, in metres per metre of distance (index.js)
  uMark: { value: 0 }, // 1 in Design mode: crowns of trees that can be built on stand out
};

// without leaves nothing in a crown shades a twig: how open it hangs and its share of sun
export const BARE = 'vec2(0.85, 0.75)';
export const VERT = /* glsl */ `
  uniform highp sampler2D uTrees; uniform float uTime, uWind, uMark, uAir, uRock; uniform vec2 uWindDir; uniform vec3 uSunDir; uniform vec4 uShadow;
  attribute vec4 aInst;   // row, fade between the levels, fade of the leaves, -
  varying vec3 vTint; varying vec4 vTree;   // vTree: light let in (baked), sun share, level fade, leaf fade
  vec4 gT0, gT1, gT2, gT3, gT4; vec3 gFoot;
  void readTree() {
    int i = int(aInst.x + 0.5); ivec2 p = ivec2((i % ${PER}) * ${ROW}, i / ${PER});
    gT0 = texelFetch(uTrees, p, 0); gT1 = texelFetch(uTrees, p + ivec2(1, 0), 0); gT2 = texelFetch(uTrees, p + ivec2(2, 0), 0); gT3 = texelFetch(uTrees, p + ivec2(3, 0), 0); gT4 = texelFetch(uTrees, p + ivec2(4, 0), 0);
  }
  vec3 treeTint() { return gT3.w < 0.0 ? mix(gT3.rgb, vec3(2.1, 1.62, 0.75), uMark * 0.72) : gT3.rgb; }   // gT3.w < 0: the app models this tree
  vec2 axisShift(float h) {
    float l = h < 14.0 ? max(h, 0.0) : 14.0 + 7.0 * (1.0 - exp(-(h - 14.0) / 7.0));
    return gT2.xy * l + gT2.zw * smoothstep(gT1.y * 0.55, mix(gT1.y, gT1.x, 0.6), h);
  }
  vec2 windShift(float h) {   // the whole tree: slow, and more the higher up
    float ph = dot(gT0.xz, vec2(0.061, 0.047)), k = h / max(gT1.x, 4.0), g = 0.55 + 0.45 * sin(uTime * 0.31 + ph);
    return uWindDir * uWind * g * k * k * (0.14 + 0.011 * gT1.x) * (0.5 + 0.6 * sin(uTime * 0.9 + ph * 2.3 + gT0.w) + 0.25 * sin(uTime * 2.1 + gT0.w * 3.0));
  }
  // how much of the sun gets through the rest of this crown to a point p (crown middle = 0, its skin = 1)
  float crownSun(vec3 p) { float b = dot(p, uSunDir), c = dot(p, p) - 1.0; return -b + sqrt(max(b * b - c, 0.0)); }
  // a place with cliffs: whether the rock lets the sun to this tree (uRock 1, js/world/place/)
  float rockSun() { return mix(1.0, max(gT3.w, 0.0), uRock); }
  // where the sun's shadow map reaches it does the neighbours' work; outside it the share the laser found at the ground does
  float neighbourSun(vec3 world, float h) {
    float far = uShadow.w > 0.5 ? smoothstep(0.72, 0.95, max(abs(world.x - uShadow.x), abs(world.z - uShadow.y)) / uShadow.z) : 1.0;
    return mix(1.0, mix(gT3.w < 0.0 ? 0.4 : gT3.w, 1.0, smoothstep(0.25, 0.9, h / gT1.x)), far);
  }
`;
// Wood thinner than a pixel falls apart into dots. So it is drawn a pixel wide, as long as that is not far too much; then it goes,
// thin ends first, and what is left of a crown is the haze of its twigs (the twig cards). What to multiply the radius r with, seen from `away`:
export const SLENDER = /* glsl */ `uniform float uPixel; float slender(float r, float away) { float need = 0.6 * uPixel * away; return max(1.0, need / max(r, 1e-5)) * smoothstep(0.17, 0.30, r / need); }`;
const MESH_VERT = /* glsl */ `
  attribute vec3 center; attribute vec4 aux; uniform vec4 uBody; uniform float uClose; ${SLENDER}
  const vec3 BARK_TONE[${ARCHETYPES.length}] = vec3[${ARCHETYPES.length}](${ARCHETYPES.map((A) => `vec3(${toneOf(A).join(', ')})`).join(', ')});
  const float BARK_LAYER[${ARCHETYPES.length}] = float[${ARCHETYPES.length}](${ARCHETYPES.map((A) => BARK_LAYER[A.bark] + '.0').join(', ')});
  vec3 gPos, gNor; float gTwig, gLayer;
  void placeTree(vec3 pos, vec3 nor) {
    readTree();
    float H = gT1.x, yb = gT1.y, ws = gT1.z, H0 = gT4.x, yb0 = gT4.y, cs = cos(gT0.w), sn = sin(gT0.w);
    vec3 c = center, o = pos - center;
    c.y = c.y < yb0 ? c.y * yb / yb0 : yb + (c.y - yb0) * (H - yb) / (H0 - yb0);
    c.xz *= ws;
    #ifdef TREE_LEAF
      o *= clamp(pow(ws * (H - yb) / (H0 - yb0), 0.42), 0.72, 1.4);
      o *= smoothstep(0.0, 1.0, aInst.z * 2.0 - aux.y) * (aInst.y < 0.0 ? 1.0 : smoothstep(0.0, 1.0, aInst.y * 2.0 - aux.y));   // leaves come and go spray by spray
    #else
      gTwig = aux.z > 0.0 ? smoothstep(0.035, 0.010, length(o)) : 0.0; gLayer = BARK_LAYER[int(gT4.w + 0.5)];
      o.xz *= gT1.w; o.y *= min(gT1.w, 1.5);
      #ifdef TREE_CAST
        o *= clamp(0.00055 * distance(cameraPosition, gT0.xyz + c) / max(length(o), 1e-4), 1.0, 3.0);   // the pixels of a shadow map are wide
      #else
        o *= slender(length(o), distance(cameraPosition, gT0.xyz + c));
      #endif
      if (gT3.w < 0.0 && aux.z == 0.0 && c.y < -gT3.w) o = vec3(0.0);   // the app draws this part of the trunk itself
    #endif
    float h = c.y, ph = dot(gT0.xz, vec2(0.3, 0.17)) + gT0.w * 5.0;
    c = vec3(c.x * cs + c.z * sn, c.y, c.z * cs - c.x * sn); o = vec3(o.x * cs + o.z * sn, o.y, o.z * cs - o.x * sn); gNor = vec3(nor.x * cs + nor.z * sn, nor.y, nor.z * cs - nor.x * sn);
    #ifdef TREE_LEAF
      float bend = 1.0;
      o += gNor * sin(uTime * (3.6 + 2.2 * aux.y) + aux.y * 43.0 + ph) * 0.035 * aux.z * uWind * (0.6 + 0.4 * sin(uTime * 0.7 + ph));
    #else
      float bend = aux.z;
    #endif
    c += vec3(sin(uTime * 1.5 + c.x * 0.7 + ph), 0.6 * sin(uTime * 1.9 + c.z * 0.8 + ph * 1.7), cos(uTime * 1.3 + c.z * 0.6 + ph)) * 0.045 * uWind * bend * min(1.0, h / 6.0);
    c.xz += axisShift(h) + windShift(h);
    #ifdef TREE_LEAF
      { float away = distance(gT0.xyz + c, cameraPosition); o *= smoothstep(0.7, 1.9, away) * smoothstep(uClose * 0.87, uClose * 0.93, away); }   // near by its leaves are drawn one by one
      { vec3 p = gT0.xyz + c, s = uBody.xyz - cameraPosition; float t = clamp(dot(p - cameraPosition, s) / max(dot(s, s), 1e-3), 0.0, 1.0); if (uBody.w > 0.5) o *= smoothstep(0.45, 1.25, distance(p, cameraPosition + s * t) + t * 0.25); }
    #endif
    gFoot = gT0.xyz; gPos = gFoot + c + o;
    vTint = treeTint(); vTree = vec4(aux.x, uAir > 0.5 ? rockSun() : neighbourSun(gPos, h), aInst.y, aInst.z);
    #ifndef TREE_LEAF
      vTree.x *= mix(0.6, 1.0, smoothstep(0.0, 0.85, h / H));   // less sky lower down
      vTint = BARK_TONE[int(gT4.w + 0.5)] * (0.82 + 0.36 * fract(gT0.w * 3.7));
    #endif
    #ifdef TREE_LEAF
      vec3 crown = vec3(gT4.z * ws, (H - yb) * 0.52, gT4.z * ws), mid = vec3(gT2.zw * 0.9 + gT2.xy * 18.0, yb + (H - yb) * 0.48).xzy;
      float inShadowMap = uAir > 0.5 ? 0.35 : uShadow.w > 0.5 ? 1.0 - smoothstep(0.72, 0.95, max(abs(gPos.x - uShadow.x), abs(gPos.z - uShadow.y)) / uShadow.z) : 0.0;
      vTree.y *= exp(-crownSun((c - mid) / crown) * mix(1.15, 0.25, inShadowMap)) * mix(0.5, 1.0, aux.x);
      vTint *= mix(vec3(0.88, 0.92, 0.95), vec3(1.14, 1.08, 1.0), aux.w);
      #ifdef TREE_TWIG
        vTree.xy = ${BARE};
      #endif
    #endif
  }
`;
export const DITHER = /* glsl */ `
  varying vec3 vTint; varying vec4 vTree;
  float treeNoise() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
  // aInst.y, how much of this level is shown. Below 0 (leaves only): minus the same, but by coverage and not spray by spray
  float levelAlpha() { float f = abs(vTree.z); return f >= 1.0 ? 1.0 : clamp(f + (treeNoise() - 0.5) * 0.12, 0.0, 1.0); }
`;
// Direct light on leaves: the sun reaches a leaf through the rest of the crown (vTree.y) and shines through it from behind.
export const LEAF_LIGHT = /* glsl */ `
  uniform vec3 uThrough;
  uniform vec3 uSkyCube[6];
  vec3 skyOn( vec3 n ) { vec3 q = n * n; return q.x * uSkyCube[ n.x < 0.0 ? 1 : 0 ] + q.y * uSkyCube[ n.y < 0.0 ? 3 : 2 ] + q.z * uSkyCube[ n.z < 0.0 ? 5 : 4 ]; }
  void RE_Direct_Leaf( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    IncidentLight l = directLight; l.color *= vTree.y;
    float nl = dot( geometryNormal, l.direction ), wrap = saturate( nl * 0.7 + 0.3 );
    reflectedLight.directDiffuse += wrap * 0.85 * l.color * BRDF_Lambert( material.diffuseColor );
    float back = saturate( -nl * 0.7 + 0.3 ), glow = pow( saturate( dot( -geometryViewDir, l.direction ) ), 4.0 );
    reflectedLight.directDiffuse += ( back * 0.75 + glow * 0.7 ) * l.color * uThrough * BRDF_Lambert( material.diffuseColor ) * 1.5;
    vec3 h = normalize( l.direction + geometryViewDir ); reflectedLight.directSpecular += saturate( nl ) * l.color * 0.02 * pow( saturate( dot( geometryNormal, h ) ), 18.0 );
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Leaf
`;
const LEAF_EDGE = /* glsl */ `{ vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); diffuseColor.a *= smoothstep(0.03, 0.2, abs(dot(fn, normalize(vViewPosition)))); }`; // a spray seen on edge is a streak: leave it out
// The sky on a leaf, on both of its sides (light from behind comes through), from six colours (ambient.js) instead of the
// sky picture. Goes in front of lights_fragment_maps and takes three.js's own look-up out of this material.
export const SKY = (through) => /* glsl */ `
  #undef USE_ENVMAP
  #undef RE_IndirectSpecular
  { vec3 n = normalize( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz ); irradiance += PI * skyOn( n ); vec3 b = PI * skyOn( - n );
  #if NUM_HEMI_LIGHTS > 0
    b += getHemisphereLightIrradiance( hemisphereLights[ 0 ], - geometryNormal );
  #endif
    irradiance += ${through} * 0.6 * b * uThrough; }`;
export const before = (sh, chunk, code) => {
  const mark = `#include <${chunk}>`;
  if (!sh.fragmentShader.includes(mark)) throw new Error('forest: no ' + mark);
  sh.fragmentShader = sh.fragmentShader.replace(mark, () => code + '\n' + mark);
};
const BARK_LIGHT = /* glsl */ `
  void RE_Direct_Bark( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    reflectedLight.directDiffuse += saturate( dot( geometryNormal, directLight.direction ) ) * vTree.y * directLight.color * BRDF_Lambert( material.diffuseColor );
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Bark
`;

const vertexUniforms = (trees) => ({
  uTrees: { value: trees },
  uTime: U.uTime,
  uWind: U.uWind,
  uWindDir: U.uWindDir,
  uSunDir: U.uSunDir,
  uShadow: U.uShadow,
  uMark: U.uMark,
  uAir: U.uAir,
  uRock: U.uRock,
  uBody: U.uBody,
  uClose: U.uClose,
  uPixel: U.uPixel,
});
const bindVertex = (sh, trees, leaf, cast = false, twig = false) => {
  Object.assign(sh.uniforms, vertexUniforms(trees));
  injectAfter(
    sh,
    'vertex',
    'common',
    (leaf ? '#define TREE_LEAF\n' : '') +
      (cast ? '#define TREE_CAST\n' : '') +
      (twig ? '#define TREE_TWIG\n' : '') +
      VERT +
      MESH_VERT,
  );
};
// alpha gets a push at small mip levels, so that a far crown keeps as many leaf pixels as a near one (tools/forest/leaves.py coverage)
const alphaKeep = (
  k,
  size,
) => /* glsl */ `{ vec2 q = vMapUv * vec2(${size[0].toFixed(1)}, ${size[1].toFixed(1)}); vec2 a = dFdx(q), b = dFdy(q); float lod = clamp(0.5 * log2(max(dot(a, a), dot(b, b))), 0.0, 7.99);
  float K[9] = float[9](${k.map((v) => v.toFixed(3)).join(', ')}); int i = int(lod); diffuseColor.a *= mix(K[i], K[i + 1], fract(lod)); }`;

// The light of the leaf cards, for all kinds. `trees` is the table of the open site.
// twig: bare twigs, no light comes through them
export function leafMaterial(map, trees, twig = false) {
  return addShaderHook(newMat('treeLeaf', { map }), 'forest-leaf-v3' + (twig ? 't' : ''), (sh) => {
    sh.vertexShader = 'invariant gl_Position;\n' + sh.vertexShader;
    bindVertex(sh, trees, true, false, twig);
    sh.uniforms.uThrough = U.uThrough;
    sh.uniforms.uSkyCube = U.uSkyCube;
    injectAfter(sh, 'vertex', 'beginnormal_vertex', 'placeTree(position, normal); objectNormal = gNor;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'transformed = gPos;');
    injectAfter(sh, 'fragment', 'common', DITHER);
    injectAfter(
      sh,
      'fragment',
      'lights_physical_pars_fragment',
      twig ? LEAF_LIGHT.replace('( back * 0.75 + glow * 0.7 )', '0.0') : LEAF_LIGHT,
    );
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `diffuseColor.rgb *= ${twig ? 'vec3(1.15)' : '1.3 * vTint'} * mix(0.62, 1.0, vTree.x); if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))), 0.18) * 1.15;`,
    );
    injectAfter(sh, 'fragment', 'normal_fragment_begin', 'normal = normalize(vNormal); nonPerturbedNormal = normal;'); // the crown's normal, on both sides of a leaf
    before(sh, 'lights_fragment_maps', SKY(twig ? '0.0' : '1.0'));
    injectAfter(
      sh,
      'fragment',
      'aomap_fragment',
      '{ float ao = mix(0.4, 1.0, vTree.x); reflectedLight.indirectDiffuse *= ao; }',
    );
  });
}
// Leaves overlap many times over, and what costs is their light, not their outline. So every leaf mesh is drawn twice: first
// only its outline into the depth buffer (this material: one look at the picture, no light), then its light, where the depth
// is exactly the one written before: once per pixel, however many leaves stand behind each other there.
// The edge is half a pixel wide, with its middle on the outline: where leaves only half cover a pixel several of them have to be lit, and crowns far off are all edge.
// soft: bare twigs are thinner than a pixel; how much of it they cover decides, not an outline
// and as a pixel has only four steps of that, the fifth of a step that is left over is strewn: a far crown without leaves is a haze, not flakes
export const SOFT = 1.5,
  STREW = '(fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) * 0.25';
export function leafFirst(map, trees, tile, atlasSize, soft = false) {
  return newMat('treeFirst', {
    uniforms: { map: { value: map }, ...vertexUniforms(trees) },
    vertexShader: `#define TREE_LEAF\ninvariant gl_Position; varying vec2 vMapUv; varying vec3 vViewPosition;\n${VERT}${MESH_VERT}
      void main() { vMapUv = uv; placeTree(position, normal); vec4 p = vec4(gPos, 1.0); p = modelViewMatrix * p; vViewPosition = -p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vMapUv; varying vec3 vViewPosition;\n${DITHER}
      void main() { vec4 diffuseColor = vec4(1.0, 1.0, 1.0, texture2D(map, vMapUv).a); ${soft ? '' : alphaKeep(tile.mipAlpha, atlasSize)} ${LEAF_EDGE}
        float a = ${soft ? `diffuseColor.a < 0.01 ? 0.0 : min(1.0, diffuseColor.a * ${SOFT.toFixed(1)} + ${STREW})` : 'smoothstep(0.5 - 0.25 * fwidth(diffuseColor.a), 0.5 + 0.25 * fwidth(diffuseColor.a), diffuseColor.a)'}; if (vTree.z < 0.0) a *= levelAlpha(); if (a < 0.02) discard; gl_FragColor = vec4(a); }`,
  });
}
// Bark: the same pictures and the same sum as the role 'bark' of the modelled trees (js/render/look-materials.js finishBark),
// so that the trunks of the forest stand next to them as equals. near: with relief.
export function barkMaterial(barkA, barkN, trees, near) {
  return addShaderHook(newMat('treeBark'), 'forest-bark-v3' + (near ? 'n' : ''), (sh) => {
    bindVertex(sh, trees, false);
    sh.uniforms.uBarkA = { value: barkA };
    sh.uniforms.uBarkN = { value: barkN };
    injectAfter(sh, 'vertex', 'common', 'varying float vUp, vTwig; varying vec2 vBarkUv; varying float vLayer;');
    injectAfter(sh, 'vertex', 'beginnormal_vertex', 'placeTree(position, normal); objectNormal = gNor;');
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      'transformed = gPos; vUp = gPos.y - gFoot.y; vTwig = gTwig; vLayer = gLayer; vBarkUv = uv * vec2(max(1.0, floor(gT1.w + 0.5)), 1.0) + vec2(0.0, fract(gT0.w * 5.3));',
    );
    injectAfter(
      sh,
      'fragment',
      'common',
      DITHER +
        'precision highp sampler2DArray; uniform sampler2DArray uBarkA, uBarkN; varying float vUp, vTwig; varying vec2 vBarkUv; varying float vLayer;',
    );
    injectAfter(sh, 'fragment', 'lights_physical_pars_fragment', BARK_LIGHT);
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `if (vTree.z > 0.0 ? vTree.z < 1.0 && treeNoise() >= vTree.z : vTree.z > -0.5) discard;   // the far picture has the same trunk in the same place: one step, no dots
      float bLayer = floor(vLayer + 0.5); vec3 bN = ${near ? 'texture(uBarkN, vec3(vBarkUv, bLayer)).rgb' : 'vec3(0.5, 0.5, 0.4)'};
      { vec3 c = texture(uBarkA, vec3(vBarkUv, bLayer)).rgb; ${near ? 'vec3 c2 = texture(uBarkA, vec3(vBarkUv * 0.31 + 0.37, bLayer)).rgb; c *= 0.72 + 0.5 * dot(c2, vec3(0.333)) / 0.22 * 0.5;' : 'c *= 0.97;'}
        c = mix(c, vec3(0.225, 0.195, 0.16), vTwig); diffuseColor.rgb = c * (0.55 + 0.45 * smoothstep(0.05, 0.5, bN.b + vTwig));
        float g = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)), wet = exp(-max(vUp, 0.0) / 0.9); diffuseColor.rgb *= vTint * mix(0.62, 1.0, vTree.x) * mix(1.0, 0.62, exp(-max(vUp, 0.0) / 0.22));
        diffuseColor.rgb = mix(diffuseColor.rgb, g * vec3(0.72, 0.98, 0.42), 0.45 * wet * smoothstep(0.05, 0.2, g)); }`,
    );
    if (near)
      injectAfter(
        sh,
        'fragment',
        'normal_fragment_maps',
        `
      { vec3 p = -vViewPosition, dx = dFdx(p), dy = dFdy(p); vec2 ux = dFdx(vBarkUv), uy = dFdy(vBarkUv);
        vec3 a = cross(dy, normal), b = cross(normal, dx), T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y; float k = max(dot(T, T), dot(B, B));
        vec2 n = (bN.rg * 2.0 - 1.0) * (1.0 - 0.85 * vTwig) * 1.15; if (k > 0.0) { k = inversesqrt(k) * faceDirection; normal = normalize(normal + T * k * n.x - B * k * n.y); } }`,
      );
    injectAfter(
      sh,
      'fragment',
      'aomap_fragment',
      '{ float ao = mix(0.5, 1.0, vTree.x) * mix(1.0, 0.55, exp(-max(vUp, 0.0) / 0.3)); reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * 0.4; }',
    );
  });
}
// what trees write into a shadow map
export function castMaterial(trees, leafMap = null) {
  return addShaderHook(
    newMat('treeCast', leafMap ? { map: leafMap, alphaTest: 0.4 } : {}),
    leafMap ? 'forest-cast-leaf-v2' : 'forest-cast-bark-v2',
    (sh) => {
      bindVertex(sh, trees, !!leafMap, true);
      injectAfter(sh, 'vertex', 'begin_vertex', 'placeTree(position, vec3(0.0, 1.0, 0.0)); transformed = gPos;');
      injectAfter(sh, 'fragment', 'common', 'varying vec3 vTint; varying vec4 vTree;');
      if (leafMap) injectAfter(sh, 'fragment', 'map_fragment', 'diffuseColor = texture2D(map, vMapUv, -1.5);'); // a finer picture than the shadow map's pixels ask for: leaves, not a blot
    },
  );
}

// ---------------------------------------------------------------- the far picture (impostor.js bakes it)
// One upright card per tree, turned to the camera, with the archetype seen from the two baked heights nearest to the
// camera's own mixed together. The card is bent like the trunk, so that the change from mesh to picture is hard to see.
export function farMaterial(atlas, trees) {
  const F = atlas.frames;
  return addShaderHook(newMat('treeFar'), 'forest-far-v2', (sh) => {
    Object.assign(sh.uniforms, {
      uTrees: { value: trees },
      uTime: U.uTime,
      uWind: U.uWind,
      uWindDir: U.uWindDir,
      uSunDir: U.uSunDir,
      uShadow: U.uShadow,
      uMark: U.uMark,
      uAir: U.uAir,
      uRock: U.uRock,
      uThrough: U.uThrough,
      uSkyCube: U.uSkyCube,
      uColorAtlas: { value: atlas.color },
      uNormalAtlas: { value: atlas.normal },
      uBox: { value: atlas.boxes },
      uLeafOn: U.uLeafOn,
    });
    injectAfter(
      sh,
      'vertex',
      'common',
      VERT +
        /* glsl */ `
      uniform vec2 uBox[${ARCHETYPES.length}];   // half-width of the picture and how far below the foot it starts, per archetype
      varying vec2 vQ; varying vec4 vF; varying vec3 vRight, vUpw, vToCam; varying vec2 vWarp, vSize;
      vec3 gPos;
      void placeFar() {
        readTree(); float H = gT1.x, ws = gT1.z; int a = int(gT4.w + 0.5); vec2 box = uBox[a];
        vec3 mid = gT0.xyz + vec3(0.0, H * 0.5, 0.0), d = cameraPosition - mid; float flip = fract(gT0.w * 7.0) > 0.5 ? -1.0 : 1.0;
        float e = atan(d.y, length(d.xz)); d = normalize(d);
        vec3 right = normalize(vec3(d.z, 0.0, -d.x) + vec3(1e-5, 0.0, 0.0)), up = normalize(cross(d, right)); if (up.y < 0.0) up = -up;
        float ec = clamp(e, 0.0, 1.5), hx = box.x * ws, hy = cos(ec) * H * 0.5 + sin(ec) * hx;
        vec2 at = position.xy;
        if (ec < 0.2) {   // seen from the side a tree is a crown on a pole: most of a whole card would be empty, and empty costs as much as full
          float k = floor(position.y * 3.0 + 3.5), yb = gT1.y / H; at.y = (k < 0.5 ? 0.0 : k < 1.5 ? 0.45 * yb : k < 2.5 ? 0.78 * yb : k < 3.5 ? 0.82 * yb : k < 4.5 ? mix(yb, 1.0, 0.3) : k < 5.5 ? mix(yb, 1.0, 0.62) : 1.0) * 2.0 - 1.0;
          at.x *= k < 2.5 ? max(0.16, 1.1 / hx) : k > 5.5 ? 0.62 : 1.0; if (k < 0.5) at.y = -1.0;
        }
        vec3 p = right * at.x * hx + up * at.y * hy; float h = clamp(H * 0.5 + p.y, 0.0, H), hs = mix(h, H * 0.65, smoothstep(0.35, 1.0, ec));
        p.xz += axisShift(hs) + windShift(hs);
        gPos = mid + p; vRight = right * flip; vUpw = up; vToCam = d; vQ = vec2(at.x * flip, at.y) * 0.5 + 0.5; vWarp = vec2(gT1.y / H, gT4.y / gT4.x); vSize = 2.0 * vec2(hx, hy);
        float row = ec / ${(Math.PI / 2).toFixed(6)} * 90.0, k = row < ${F.elev[1]}.0 ? row / ${F.elev[1]}.0 : row < ${F.elev[2]}.0 ? 1.0 + (row - ${F.elev[1]}.0) / ${F.elev[2] - F.elev[1]}.0 : min(3.0, 2.0 + (row - ${F.elev[2]}.0) / ${F.elev[3] - F.elev[2]}.0);
        vF = vec4(float(a), min(floor(k), 2.0), k - min(floor(k), 2.0), cos(ec));
        vTint = treeTint(); vTree = vec4((0.82 + 0.36 * fract(gT0.w * 3.7)) * mix(0.85, 1.0, smoothstep(0.0, 0.85, h / H)), mix(neighbourSun(gPos, h), 1.0, uRock) * rockSun(), aInst.y, aInst.z);   // x: tone of the bark, as in placeTree
      }`,
    );
    injectAfter(sh, 'vertex', 'beginnormal_vertex', 'placeFar(); objectNormal = vec3(0.0, 1.0, 0.0);');
    injectAfter(sh, 'vertex', 'begin_vertex', 'transformed = gPos;');
    injectAfter(
      sh,
      'fragment',
      'common',
      DITHER +
        /* glsl */ `
      uniform sampler2D uColorAtlas, uNormalAtlas; uniform vec3 uSunDir; uniform float uLeafOn;
      varying vec2 vQ; varying vec4 vF; varying vec3 vRight, vUpw, vToCam; varying vec2 vWarp;
      vec3 gFarNormal; float gLeaf, gAlpha; varying vec2 vSize;
      float fH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float speck(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float v = mix(mix(fH(i), fH(i + vec2(1, 0)), f.x), mix(fH(i + vec2(0, 1)), fH(i + 1.0), f.x), f.y); return smoothstep(0.1, 0.9, v); }`,
    );
    injectAfter(sh, 'fragment', 'lights_physical_pars_fragment', LEAF_LIGHT);
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      /* glsl */ `{ vec2 q = vQ; float v = q.y, f = vWarp.x, f0 = vWarp.y; v = mix(v, v < f ? v * f0 / f : f0 + (v - f) * (1.0 - f0) / (1.0 - f), vF.w * vF.w); q.y = v;
        vec2 cell = vec2(${(1 / F.cols).toFixed(8)}, ${(1 / F.rows).toFixed(8)}); float n0 = floor(vF.x * 4.0 + vF.y + 0.5), n1 = n0 + 1.0;   // whole numbers: what comes over from the vertices lands a hair beside them
        q = mix(vec2(0.006), vec2(0.994), q); vec2 dx = dFdx(q) * cell, dy = dFdy(q) * cell;
        vec2 u0 = (vec2(mod(n0, ${F.cols}.0), floor(n0 / ${F.cols}.0)) + q) * cell, u1 = (vec2(mod(n1, ${F.cols}.0), floor(n1 / ${F.cols}.0)) + q) * cell;
        float w = smoothstep(0.25, 0.75, vF.z); vec4 c0 = textureGrad(uColorAtlas, u0, dx, dy), c1 = c0; if (w > 0.0) c1 = textureGrad(uColorAtlas, u1, dx, dy);
        if (mix(c0.a, c1.a, w) < 0.02) discard;
        vec4 m0 = textureGrad(uNormalAtlas, u0, dx, dy), m1 = m0; if (w > 0.0) m1 = textureGrad(uNormalAtlas, u1, dx, dy);
        float wa = w * c1.a / max(1e-3, mix(c0.a, c1.a, w)); vec4 m = mix(m0, m1, wa); vec3 c = mix(c0.rgb, c1.rgb, wa);
        vec2 s = vec2(dot(dx / cell, dx / cell), dot(dy / cell, dy / cell)); float lod = max(0.0, 0.5 * log2(max(s.x, s.y) * ${(F.px * F.px).toFixed(1)}));
        diffuseColor = vec4(c * c, 1.0);
        // the picture's alpha is the share of a spot that leaves cover. Close enough to tell leaves apart, that share is broken up into specks as big as leaves
        // further off, where a pixel is bigger than a leaf, the crowns close, as they do to the eye (and what stands behind them need not be drawn)
        vec2 g = vQ * vSize / 0.17; float a = mix(c0.a, c1.a, w) * (1.0 + lod * mix(0.2, 0.06, uLeafOn)), wide = max(length(dFdx(g)), length(dFdy(g))), fine = (1.0 - smoothstep(0.5, 1.5, wide)) * uLeafOn;
        a = mix(a, smoothstep(0.20, 0.70, a), smoothstep(0.6, 2.0, wide) * uLeafOn);
        if (fine > 0.0 && a > 0.001) a = mix(a, smoothstep(-0.16, 0.16, a - 0.12 - 0.76 * speck(g)), fine * 0.85); gAlpha = a; gLeaf = smoothstep(0.2, 0.5, m.a); float openness = clamp(m.a * 2.0 - 1.0, 0.0, 1.0);
        vec3 n = m.rgb * 2.0 - 1.0; gFarNormal = normalize(vRight * n.x + vUpw * n.y + vToCam * n.z);
        diffuseColor.rgb *= mix(vec3(vTree.x), 1.5 * vTint * mix(0.62, 1.0, openness), gLeaf);
        vTreeSun = vTree.y * mix(1.0, mix(0.22, 1.0, smoothstep(-0.35, 0.8, dot(gFarNormal, uSunDir))) * mix(0.2, 1.0, openness) * 0.84, gLeaf); gAo = mix(0.75, mix(0.3, 1.0, openness), gLeaf); }`,
    );
    sh.fragmentShader = sh.fragmentShader
      .replace('vec3 gFarNormal; float gLeaf, gAlpha;', 'vec3 gFarNormal; float gLeaf, gAlpha, vTreeSun, gAo;')
      .replace('l.color *= vTree.y;', 'l.color *= vTreeSun;');
    sh.fragmentShader = sh.fragmentShader.replace(
      'wrap = saturate( nl * 0.7 + 0.3 )',
      'wrap = mix( saturate( nl ), saturate( nl * 0.7 + 0.3 ), gLeaf )',
    ); // bark has a dark side
    sh.fragmentShader = sh.fragmentShader.replace(
      '( back * 0.75 + glow * 0.7 )',
      '( back * 0.75 + glow * 0.7 ) * gLeaf',
    );
    injectAfter(
      sh,
      'fragment',
      'alphatest_fragment',
      `diffuseColor.a = min(gAlpha, 1.0) * levelAlpha(); if (uLeafOn < 0.5 && diffuseColor.a > 0.01) diffuseColor.a += ${STREW}; if (diffuseColor.a < 0.04) discard;`,
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_begin',
      'normal = normalize((viewMatrix * vec4(gFarNormal, 0.0)).xyz); nonPerturbedNormal = normal;',
    );
    before(sh, 'lights_fragment_maps', SKY('gLeaf'));
    injectAfter(sh, 'fragment', 'aomap_fragment', 'reflectedLight.indirectDiffuse *= gAo;');
  });
}
