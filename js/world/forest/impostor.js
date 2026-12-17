import { patchShader } from '../../render/hooks.js';
// The far pictures of the trees: every archetype seen from four heights, drawn once on the graphics card at load into
// one atlas (colour and normal), so the far trees are always pictures of the very models that stand near by.
// The colour's alpha is the share of the spot that is covered. The normal's alpha: 0 = bark, 0.5 to 1 = leaf, and how open it hangs. Colour is stored as its square root (dark greens keep their steps). The last step spreads the colour of the leaves
// into the see-through pixels around them, so that small mip levels have no dark edge.
import * as THREE from 'three';
import { newMat } from '../../render/materials.js';
import { ARCHETYPES } from './archetypes.js';
import { toneOf, BARK_LAYER } from './shader.js';

const PX = 256,
  SS = 4,
  COLS = 8,
  ELEV = [0, 22, 50, 80];
export const FRAMES = { cols: COLS, rows: Math.ceil((ARCHETYPES.length * ELEV.length) / COLS), px: PX, elev: ELEV }; // how the pictures lie in the atlas

const VERT = `varying vec2 vU; varying vec3 vN; varying float vAo; attribute vec4 aux; void main() { vU = uv; vN = normalize(normal); vAo = aux.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `precision highp float; layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oNormal; uniform sampler2D uMap; uniform mediump sampler2DArray uBark; uniform float uLeaf, uLayer; uniform vec3 uGain; uniform mat3 uView; varying vec2 vU; varying vec3 vN; varying float vAo;
  void main() { vec4 c = uLeaf > 0.5 ? textureLod(uMap, vU, 1.0) : uLayer < 0.0 ? texture(uMap, vU) : vec4(texture(uBark, vec3(vU, uLayer)).rgb * 0.95, 1.0); if (uLeaf > 0.5 && c.a < 0.50) discard; vec3 n = normalize(vN); if (uLeaf < 0.5 && !gl_FrontFacing) n = -n;
    oColor = vec4(sqrt(c.rgb * uGain * (uLeaf > 0.5 ? 1.0 : mix(0.6, 1.0, vAo))), 1.0); oNormal = vec4((uView * n) * 0.5 + 0.5, uLeaf > 0.5 ? 0.5 + 0.5 * vAo : 0.0); }`;
const COPY = `precision highp float; layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oNormal; uniform sampler2D uC, uN; uniform vec2 uTexel; uniform vec2 uSpan; varying vec2 vU;
  void main() { vec4 c = vec4(0.0), n = vec4(0.0); ivec2 p = ivec2(gl_FragCoord.xy - uSpan) * ${SS}, lim = textureSize(uC, 0) - 1;
    for (int y = 0; y < ${SS}; y++) for (int x = 0; x < ${SS}; x++) { vec4 a = texelFetch(uC, min(p + ivec2(x, y), lim), 0), b = texelFetch(uN, min(p + ivec2(x, y), lim), 0); c += vec4(a.rgb, 1.0) * a.a; n += b * a.a; }
    float share = c.a / ${(SS * SS).toFixed(1)};
    if (c.a > 0.0) { oColor = vec4(c.rgb / c.a, share); oNormal = n / c.a; return; }
    // nothing here: the mean colour of what is near
    for (float r = 2.0; r < 40.0; r *= 1.5) { for (int k = 0; k < 12; k++) { float a = float(k) * 0.5236 + r; ivec2 q = p + ivec2(vec2(cos(a), sin(a)) * r * ${SS}.0); ivec2 f = p / ${PX * SS}; if (q.x < 0 || q.y < 0 || q.x > lim.x || q.y > lim.y || q.x / ${PX * SS} != f.x) continue; vec4 s = texelFetch(uC, q, 0); if (s.a > 0.0) { c += vec4(s.rgb, 1.0); n += texelFetch(uN, q, 0); } } if (c.a > 2.0) break; }
    if (c.a > 0.0) { oColor = vec4(c.rgb / c.a, 0.0); oNormal = n / c.a; } else { oColor = vec4(0.28, 0.33, 0.2, 0.0); oNormal = vec4(0.5, 0.6, 0.9, 1.0); } }`;

// models: buildArchetype() results with three.js geometries { bark, leaf1, twig } as m.geo; maps: { leaves, bark (texture array) }
export function bakeFar(renderer, models, maps, leavesOn = true, into = null) {
  const W = COLS * PX,
    H = FRAMES.rows * PX;
  const target = (w, h, opt) =>
    new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, ...opt });
  const out =
    into?.target ||
    target(W, H, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      anisotropy: 4,
    });
  const big = target(ELEV.length * PX * SS, PX * SS, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const view = { value: new THREE.Matrix3() },
    shader = (leaf, layer = -1) =>
      newMat('treeBake', {
        vertexShader: VERT,
        fragmentShader: FRAG,
        glslVersion: THREE.GLSL3,
        side: THREE.DoubleSide,
        uniforms: {
          uMap: { value: maps.leaves },
          uBark: { value: maps.bark },
          uLayer: { value: layer },
          uLeaf: { value: leaf },
          uGain: { value: new THREE.Vector3(1, 1, 1) },
          uView: view,
        },
      });
  const leafM = shader(1),
    twigM = shader(0),
    barkM = Object.fromEntries(Object.entries(BARK_LAYER).map(([k, l]) => [k, shader(0, l)]));
  twigM.fragmentShader = patchShader(
    FRAG,
    ['texture(uMap, vU)', 'texture(uMap, vU, -1.0)'],
    [
      'uLeaf > 0.5 && c.a < 0.50',
      'c.a * 1.5 < fract(sin(dot(gl_FragCoord.xy + vU * 731.0, vec2(12.9898, 78.233))) * 43758.5453)',
    ],
  );
  const copy = newMat('treeBake', {
    vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: COPY,
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uC: { value: big.textures[0] },
      uN: { value: big.textures[1] },
      uTexel: { value: new THREE.Vector2() },
      uSpan: { value: new THREE.Vector2() },
    },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copy);
  quad.frustumCulled = false;
  const post = new THREE.Scene();
  post.add(quad);
  const scene = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 400),
    boxes = [];
  const old = {
    target: renderer.getRenderTarget(),
    color: renderer.getClearColor(new THREE.Color()),
    alpha: renderer.getClearAlpha(),
    auto: renderer.autoClear,
    tm: renderer.toneMapping,
    shadow: renderer.shadowMap.autoUpdate,
    shadowDirty: renderer.shadowMap.needsUpdate,
  };
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.autoUpdate = false;
  models.forEach((m, a) => {
    const A = m.A,
      P = m.lod[0].leaf.position;
    let half = 0;
    for (let i = 0; i < P.length; i += 3) half = Math.max(half, Math.hypot(P[i], P[i + 2]));
    half = Math.min(half, A.D * 0.5 + A.spray) * 1.02;
    boxes.push(new THREE.Vector2(half, 0));
    if (A.H < 5) return; // shrubs and saplings are gone before they would become pictures
    scene.clear();
    barkM[A.bark].uniforms.uGain.value.fromArray(toneOf(A));
    const crown = leavesOn || A.evergreen ? m.geo.leaf1 : m.geo.twig;
    for (const [g, mat] of [
      [m.geo.bark, barkM[A.bark]],
      [crown, leavesOn || A.evergreen ? leafM : twigM],
    ]) {
      const o = new THREE.Mesh(g, mat);
      o.frustumCulled = false;
      scene.add(o);
    }
    renderer.setRenderTarget(big);
    big.scissorTest = false;
    big.viewport.set(0, 0, big.width, big.height);
    renderer.setRenderTarget(big);
    renderer.clear(true, true, true);
    ELEV.forEach((deg, k) => {
      const e = (deg * Math.PI) / 180,
        hy = (Math.cos(e) * A.H) / 2 + Math.sin(e) * half;
      cam.left = -half;
      cam.right = half;
      cam.top = hy;
      cam.bottom = -hy;
      cam.updateProjectionMatrix();
      cam.up.set(0, Math.cos(e), -Math.sin(e));
      cam.position.set(0, A.H / 2 + Math.sin(e) * 150, Math.cos(e) * 150);
      cam.lookAt(0, A.H / 2, 0);
      cam.updateMatrixWorld(true);
      view.value.setFromMatrix4(cam.matrixWorldInverse);
      big.viewport.set(k * PX * SS, 0, PX * SS, PX * SS);
      renderer.setRenderTarget(big);
      renderer.render(scene, cam);
    });
    ELEV.forEach((deg, k) => {
      const c = a * ELEV.length + k,
        x = (c % COLS) * PX,
        y = Math.floor(c / COLS) * PX;
      out.viewport.set(x, y, PX, PX);
      copy.uniforms.uSpan.value.set(x - k * PX, y);
      renderer.setRenderTarget(out);
      renderer.render(post, cam);
    });
  });
  out.viewport.set(0, 0, W, H);
  renderer.setRenderTarget(old.target);
  renderer.setClearColor(old.color, old.alpha);
  renderer.autoClear = old.auto;
  renderer.toneMapping = old.tm;
  renderer.shadowMap.autoUpdate = old.shadow;
  renderer.shadowMap.needsUpdate = old.shadowDirty;
  big.dispose();
  quad.geometry.dispose();
  for (const m of [leafM, twigM, copy, ...Object.values(barkM)]) m.dispose();
  return {
    target: out,
    color: out.textures[0],
    normal: out.textures[1],
    boxes,
    frames: FRAMES,
    count: ARCHETYPES.length,
  };
}
