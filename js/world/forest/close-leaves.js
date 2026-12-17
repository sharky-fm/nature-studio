// The leaves within reach of the hand and some twelve metres more: every spray there as what it is, twigs and leaves one by
// one (spray.js), of the forest's trees, the shrubs and the modelled trees alike. Farther away the same spray is a card
// with its picture; a card steps back where its spray is drawn here (shader.js uClose, look-materials.js), leaf by leaf.
//
//   closeLeaves.sources.forest = (camera, reach, push) => ...   who has sprays: called when the camera has moved a little
//   closeLeaves.reset()      something grew or went: ask again
//   closeLeaves.update(camera)   before every picture; writes which of them this camera sees
//
// One texture holds the sprays near by (TEXELS numbers of four each, see push), one list per shape holds which to draw.
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { AIR } from '../../render/air.js';
import { patchShader, addShaderHook, injectAfter } from '../../render/hooks.js';
import { newMat, defineMaterial } from '../../render/materials.js';
import { PICTURES, SEE, WIND_GLSL } from '../../render/look-materials.js';
import { BARE, U, VERT, DITHER, LEAF_LIGHT, SKY, before, keepAlpha } from './shader.js';
import { SPRAY_KINDS, sprayModel, VARIANTS } from './spray.js';

export const CLOSE = { reach: 12, full: 4.5 }; // metres: so far leaf by leaf (index.js makes it shorter on a lower quality tier); nearer than `full` every blade is bent in two places
const MORE = 1.2,
  ROOM = 8192,
  MOST = 2.4e6, // MOST: triangles of all sprays round the camera, in one pass; a stand of young hemlocks would be three times that
  TEXELS = 6,
  WIDE = 128 * TEXELS,
  LUM = [0.25, 0.65, 0.1];
defineMaterial('leafClose', {
  type: 'standard',
  roughness: 0.6,
  metalness: 0,
  side: THREE.DoubleSide,
  depthFunc: THREE.EqualDepth,
  depthWrite: false,
  ...keepAlpha,
  shadow: 'receive',
});

const PLACE = /* glsl */ `
  uniform highp sampler2D uSprays; uniform float uClose, uPixel, uLeafOn; uniform vec4 uSee; attribute float aSpray; attribute vec4 aux; attribute vec3 base;
  varying vec3 vCrown; varying float vShade, vWood;
  vec3 gPos, gNor;
  void placeLeaf() {
    int i = int(aSpray + 0.5); ivec2 p = ivec2((i % 128) * ${TEXELS}, i / 128);
    vec4 a = texelFetch(uSprays, p, 0), b = texelFetch(uSprays, p + ivec2(1, 0), 0), c = texelFetch(uSprays, p + ivec2(2, 0), 0), d = texelFetch(uSprays, p + ivec2(3, 0), 0), e = texelFetch(uSprays, p + ivec2(4, 0), 0), f = texelFetch(uSprays, p + ivec2(5, 0), 0);
    vec3 side = cross(b.xyz, c.xyz) * sign(a.w), at = a.xyz; float size = abs(a.w), h = e.w, ph = b.w;
    if (f.z > 0.0) {   // a tree of the forest: it sways as shader.js has it
      gT0 = vec4(f.x, 0.0, f.y, f.w); gT1 = vec4(f.z, 0.0, 1.0, 1.0); float q = dot(f.xy, vec2(0.3, 0.17)) + f.w * 5.0; vec2 l = at.xz - f.xy;
      at += vec3(sin(uTime * 1.5 + l.x * 0.7 + q), 0.6 * sin(uTime * 1.9 + l.y * 0.8 + q * 1.7), cos(uTime * 1.3 + l.y * 0.6 + q)) * 0.045 * uWind * min(1.0, h / 6.0); at.xz += windShift(h);
    } else at += nsWindAt(at, f.w);
    // each leaf comes at a distance of its own, and steps aside for the eye and for what the camera looks at
    float away = distance(a.xyz, cameraPosition), near = uClose * mix(0.90, 1.0, aux.y), grow = aux.x > 0.5 ? 1.0 - smoothstep(near - 0.35, near, away) : step(away, uClose);
    vec3 q0 = at + (side * base.x + b.xyz * base.y + c.xyz * base.z) * size, r = q0 - cameraPosition; grow *= smoothstep(0.35, 0.7, length(r));
    if (uSee.w > 0.0) { vec3 s = uSee.xyz - cameraPosition; float t = clamp(dot(r, s) / max(dot(s, s), 1e-3), 0.0, 1.0); grow *= smoothstep(0.5, 1.4, distance(r, s * t) / uSee.w + 3.0 * smoothstep(0.72, 0.95, t)); }
    vec3 o = (position - base) * grow * size;
    gNor = side * normal.x + b.xyz * normal.y + c.xyz * normal.z;
    o += c.xyz * sin(uTime * (3.2 + 2.4 * aux.y) + aux.y * 43.0 + ph * 6.0) * 0.016 * aux.z * aux.x * grow * uWind;
    vec3 w = side * o.x + b.xyz * o.y + c.xyz * o.z;
    if (aux.x < 0.5 && dot(o, o) > 1e-14) {   // a twig turns its width to the eye (from its edge a ribbon is a row of dots), and stays most of a pixel wide; the finest go before they would fill the spray
      vec3 across = cross(r, cross(gNor, w)); float l = length(w), thin = 0.38 * uPixel * length(r); w = across / max(length(across), 1e-6) * max(l, thin) * smoothstep(0.30, 0.55, l / thin);
    }
    gPos = q0 + w;
    vCrown = normalize(d.xyz + (gPos - at) * 0.6 / size + c.xyz * 0.3); vShade = aux.w * 1.2; vWood = 1.0 - aux.x; vTint = e.rgb; vTree = vec4(mix(${BARE}, vec2(c.w, d.w), max(uLeafOn, aux.x)), 1.0, 1.0);
  }`;
const uniforms = () => ({
  uTrees: { value: null },
  uTime: U.uTime,
  uWind: U.uWind,
  uWindDir: U.uWindDir,
  uSunDir: U.uSunDir,
  uShadow: U.uShadow,
  uMark: U.uMark,
  uAir: U.uAir,
  uSprays: { value: null },
  uClose: U.uClose,
  uPixel: U.uPixel,
  uLeafOn: U.uLeafOn,
  uSee: SEE,
});
const ALPHA = 'float a = texture2D(map, vMapUv).a; if (vWood > 0.5) a = 1.0;';

class CloseLeaves {
  constructor() {
    this.sources = {};
    this.group = new THREE.Group();
    this.group.name = 'leaves close by';
    this.at = null;
    this.meshes = null;
    this.n = 0;
  }
  make() {
    const map = PICTURES.leafOne,
      d = (this.data = new Float32Array(ROOM * TEXELS * 4)),
      t = (this.texture = new THREE.DataTexture(d, WIDE, ROOM / 128, THREE.RGBAFormat, THREE.FloatType));
    t.userData.shared = true;
    const cells = PICTURES.leafInfo.cells,
      lum = (c) => c.reduce((a, v, i) => a + Math.pow(v / 255, 2.2) * LUM[i], 0),
      gain = cells.map((c, i) => lum(PICTURES.leafInfo.tiles[MEAN_OF[i]].mean) / lum(c));
    const light = addShaderHook(newMat('leafClose', { map }), 'forest-close-v3', (sh) => {
      sh.vertexShader = 'invariant gl_Position;\n' + sh.vertexShader;
      Object.assign(sh.uniforms, uniforms(), {
        uSprays: { value: t },
        uThrough: U.uThrough,
        uSkyCube: U.uSkyCube,
        uGain: { value: gain },
      });
      injectAfter(sh, 'vertex', 'common', VERT + WIND_GLSL + PLACE + 'varying vec3 vCrownV;');
      injectAfter(sh, 'vertex', 'beginnormal_vertex', 'placeLeaf(); objectNormal = gNor;');
      injectAfter(sh, 'vertex', 'begin_vertex', 'transformed = gPos; vCrownV = (viewMatrix * vec4(vCrown, 0.0)).xyz;');
      injectAfter(
        sh,
        'fragment',
        'common',
        DITHER + 'varying vec3 vCrownV; varying float vShade, vWood; uniform float uGain[12];',
      );
      injectAfter(
        sh,
        'fragment',
        'lights_physical_pars_fragment',
        patchShader(LEAF_LIGHT, ['* l.color * uThrough', '* (1.0 - vWood) * l.color * uThrough']),
      );
      injectAfter(
        sh,
        'fragment',
        'map_fragment',
        /* glsl */ `{ vec2 q = floor(vMapUv * vec2(4.0, 3.0)); int cell = int(clamp((2.0 - q.y) * 4.0 + q.x, 0.0, 11.0));
        diffuseColor.rgb *= vWood > 0.5 ? vec3(0.92) : 1.3 * uGain[cell] * vShade * vTint; diffuseColor.rgb *= mix(0.62, 1.0, vTree.x);
        if (!gl_FrontFacing && vWood < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2))), 0.25) * 1.15; }`,
      );
      // a leaf shines by its own slant and hangs in the light of its crown: half of each
      injectAfter(
        sh,
        'fragment',
        'normal_fragment_begin',
        '{ vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0); normal = vWood > 0.5 ? normalize(normalize(vCrownV) + n * 0.3) : normalize(normalize(vCrownV) * 0.6 + n * 0.8); nonPerturbedNormal = normal; }',
      );
      before(sh, 'lights_fragment_maps', SKY('(1.0 - vWood)'));
      injectAfter(sh, 'fragment', 'aomap_fragment', 'reflectedLight.indirectDiffuse *= mix(0.6, 1.1, vTree.x);');
    });
    const first = newMat('treeFirst', {
      uniforms: {
        ...uniforms(),
        map: { value: map },
        uSprays: { value: t },
        uNsTime: AIR.uNsTime,
        uNsWind: AIR.uNsWind,
      },
      vertexShader: `invariant gl_Position; varying vec2 vMapUv; uniform float uNsTime; uniform vec3 uNsWind;\n${VERT}${WIND_GLSL}${PLACE} void main() { vMapUv = uv; placeLeaf(); vec4 p = vec4(gPos, 1.0); p = modelViewMatrix * p; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vMapUv; varying float vWood; void main() { ${ALPHA} a = smoothstep(0.5 - fwidth(a) * 0.5, 0.5 + fwidth(a) * 0.5, a); if (a < 0.05) discard; gl_FragColor = vec4(a); }`,
    });
    this.meshes = {};
    for (const kind of SPRAY_KINDS)
      for (let v = 0; v < VARIANTS; v++) {
        const m = sprayModel(kind, v),
          attr = {
            position: new THREE.BufferAttribute(m.position, 3),
            base: new THREE.BufferAttribute(m.base, 3),
            normal: new THREE.BufferAttribute(m.normal, 3, true),
            uv: new THREE.BufferAttribute(m.uv, 2),
            aux: new THREE.BufferAttribute(m.aux, 4, true),
          };
        this.meshes[kind + v] = [m.index, m.light].map((index, lod) => {
          const g = new THREE.InstancedBufferGeometry();
          for (const k in attr) g.setAttribute(k, attr[k]);
          g.setIndex(new THREE.BufferAttribute(index, 1));
          g.setAttribute(
            'aSpray',
            new THREE.InstancedBufferAttribute(new Float32Array(lod ? ROOM / 2 : ROOM / 4), 1).setUsage(
              THREE.DynamicDrawUsage,
            ),
          );
          g.instanceCount = 0;
          g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
          g.userData.shared = true;
          const o = new THREE.Mesh(g, light);
          o.name = `leaves ${kind}${v}`;
          const p = new THREE.Mesh(g, first);
          p.name = o.name + ', outline';
          p.renderOrder = -6;
          o.renderOrder = -4;
          for (const q of [p, o]) {
            q.frustumCulled = q.matrixAutoUpdate = q.castShadow = q.receiveShadow = q.visible = false;
            q.raycast = () => {};
            this.group.add(q);
          }
          return { o, p, g, a: g.attributes.aSpray, n: 0 };
        });
      }
    this.list = Object.values(this.meshes).flat();
    this.shape = new Uint8Array(ROOM);
    this.keys = Object.keys(this.meshes);
    this.no = Object.fromEntries(this.keys.map((k, i) => [k, i]));
    this.cost = this.keys.map((k) => this.meshes[k][1].g.index.count / 3);
  }
  reset() {
    this.at = null;
  }
  prepare() {
    if (!this.meshes && PICTURES.leafOne) {
      this.dist = new Float32Array(ROOM);
      this.make();
      ctx.scene.add(this.group);
    }
    return !!this.meshes;
  }
  // one spray: [its shape (no[kind + 0], + 1 for the other one), how far away, x, y, z, length (below 0: mirrored), direction x, y, z, phase, upper side x, y, z, how open it hangs, the way the crown faces x, y, z, share of sun, tint r, g, b, height above the tree's foot,
  // foot x, z, height of the tree, its turn]; a tree of the app has 0 for its height and its swing in metres for the turn
  push = (
    no,
    d,
    x,
    y,
    z,
    size,
    dx,
    dy,
    dz,
    phase,
    ux,
    uy,
    uz,
    open,
    ex,
    ey,
    ez,
    sun,
    r,
    g,
    b,
    h,
    fx,
    fz,
    tall,
    turn,
  ) => {
    if (d >= this.cap) return;
    if (this.n >= ROOM) {
      this.squeeze();
      if (d >= this.cap) return;
    }
    const i = this.n++,
      D = this.data,
      o = i * TEXELS * 4;
    this.dist[i] = d;
    this.shape[i] = no;
    D[o] = x;
    D[o + 1] = y;
    D[o + 2] = z;
    D[o + 3] = size;
    D[o + 4] = dx;
    D[o + 5] = dy;
    D[o + 6] = dz;
    D[o + 7] = phase;
    D[o + 8] = ux;
    D[o + 9] = uy;
    D[o + 10] = uz;
    D[o + 11] = open;
    D[o + 12] = ex;
    D[o + 13] = ey;
    D[o + 14] = ez;
    D[o + 15] = sun;
    D[o + 16] = r;
    D[o + 17] = g;
    D[o + 18] = b;
    D[o + 19] = h;
    D[o + 20] = fx;
    D[o + 21] = fz;
    D[o + 22] = tall;
    D[o + 23] = turn;
  };
  // more sprays than there is room for: the farthest eighth goes back to cards, and what comes later has to be nearer than those
  squeeze() {
    this.within(Float32Array.from(this.dist).sort()[Math.floor(ROOM * 0.875)]);
  }
  // the sprays are worth more triangles than MOST: as far as that reaches, but never nearer than his arm and a step
  afford() {
    const N = new Float64Array(64),
      step = (CLOSE.reach + MORE) / 64;
    let all = 0,
      k = 0;
    for (let i = 0; i < this.n; i++) {
      const c = this.cost[this.shape[i]];
      all += c;
      N[Math.min(63, Math.floor(this.dist[i] / step))] += c;
    }
    if (all <= MOST) return;
    for (all = 0; k < 64 && all + N[k] <= MOST; k++) all += N[k];
    this.within(Math.min(this.cap, Math.max(k * step, 3.5 + MORE)));
  }
  within(cap) {
    const d = this.dist,
      all = this.n;
    this.cap = cap;
    let n = 0;
    for (let i = 0; i < all; i++)
      if (d[i] < cap) {
        if (i !== n) {
          d[n] = d[i];
          this.shape[n] = this.shape[i];
          this.data.copyWithin(n * TEXELS * 4, i * TEXELS * 4, (i + 1) * TEXELS * 4);
        }
        n++;
      }
    this.n = n;
  }
  update(camera) {
    if (!this.prepare()) return;
    const c = camera.position;
    if (!this.at || this.at.distanceToSquared(c) > 1.2) {
      (this.at ||= new THREE.Vector3()).copy(c);
      this.n = 0;
      this.cap = CLOSE.reach + MORE; // a step more than is drawn, so that nothing is missing until the next time
      for (const s of Object.values(this.sources)) s?.(c, CLOSE.reach + MORE, this.push);
      this.afford();
      U.uClose.value = this.cap - MORE;
      this.texture.needsUpdate = true;
    }
    // which of them this camera sees: asked again after 0.3 m or 4 degrees, with room to spare all round, not for every picture of a run
    const asked = this.texture.version !== this.seen,
      L = (this.last ||= { p: new THREE.Vector3(1e9, 0, 0), q: new THREE.Quaternion(), f: 0 });
    if (
      !asked &&
      L.f === camera.projectionMatrix.elements[0] &&
      L.p.distanceToSquared(c) < 0.09 &&
      L.q.angleTo(camera.quaternion) < 0.07
    )
      return;
    L.p.copy(c);
    L.q.copy(camera.quaternion);
    L.f = camera.projectionMatrix.elements[0];
    this.seen = this.texture.version;
    for (const m of this.list) m.n = 0;
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _fr.setFromProjectionMatrix(_pv);
    const PL = _fr.planes,
      D = this.data,
      full2 = CLOSE.full ** 2;
    for (let i = 0; i < this.n; i++) {
      const o = i * TEXELS * 4,
        s = Math.abs(D[o + 3]),
        x = D[o] + D[o + 4] * s * 0.5,
        y = D[o + 1] + D[o + 5] * s * 0.5,
        z = D[o + 2] + D[o + 6] * s * 0.5,
        r = s * 0.75 + 1.3;
      let seen = true;
      for (let k = 0; k < 4 && seen; k++) {
        const p = PL[k];
        seen = p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant > -r;
      }
      if (!seen) continue;
      const far = (x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 > full2 ? 1 : 0;
      let m = this.list[this.shape[i] * 2 + far];
      if (m.n >= m.a.array.length) {
        m = this.list[this.shape[i] * 2 + 1 - far];
        if (m.n >= m.a.array.length) continue;
      }
      m.a.array[m.n++] = i;
    }
    for (const m of this.list) {
      m.o.visible = m.p.visible = m.n > 0;
      m.g.instanceCount = m.n;
      if (m.n) {
        m.a.clearUpdateRanges();
        m.a.addUpdateRange(0, m.n);
        m.a.needsUpdate = true;
      }
    }
  }
}
// which pictures the cells of leaf-one.webp end up in: both are brought to the same brightness
const MEAN_OF = [
  'oak0',
  'oak0',
  'hickory0',
  'beech0',
  'tulip0',
  'tulip0',
  'maple0',
  'twig0',
  'hemlock0',
  'spice-s0',
  'oak0',
  'beech0',
];
const _pv = new THREE.Matrix4(),
  _fr = new THREE.Frustum();
export const closeLeaves = new CloseLeaves();
