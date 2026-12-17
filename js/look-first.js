// "?look=first": the first look upgrade (Stage 0, workstream 0.2, 2026-12-09). OFF by default.
// With the switch off, js/boot.js never calls into this file and the picture is the build at 3167cfc, pixel for pixel.
// With ?look=first it changes, on the same scene and the same geometry:
//   - tone mapping (ACES Filmic by default, ?lf=tm:agx for AgX) with sRGB output and a set exposure
//   - ONE sun: a shadow-casting DirectionalLight with a 2048 map fitted around what the camera looks at
//     (the Move-mode body, or the Design camera's target), snapped to whole shadow texels so shadows do not swim,
//     filtered as a blurred variance shadow map (soft edges, and thin limb shadows fade instead of breaking up)
//   - the opposing fill light off; sun 4.0 against a sky/bounce (hemisphere) light of 2.4, which is all a shadow gets
//     (fix round 1, 2026-12-10: the first pick, 3.4 against 1.35, left black holes on the dark aerial photo)
//   - FogExp2 with a density that falls with camera height (depth at eye level, a clear design overview) and is capped
//     by the distance to what the camera looks at (a low camera far from the site no longer fogs the site out)
//   - a sky dome whose horizon is the fog colour and whose glow sits where the sun is
//   - MeshStandardMaterial instead of MeshLambertMaterial on trunks and limbs, placed items, obstacles (the terrain
//     stays Lambert: no sheen), and the aerial photo's darkest pixels raised to a floor
//   - castShadow / receiveShadow on every opaque lit mesh, the character included; ground cover is not flagged to cast
//     (the variance filter draws receivers into the map as well, so tufts still leave a faint blurred shadow)
//   - tree tubes turned the right way out (they are built inside-out, see faceOutward below)
//   - handles and read-outs (labels, hammock lines, rings, arcs) and the LiDAR point cloud drawn in their own colours,
//     outside the fog and the tone mapping
// Honest limits: no leaves (the forest is still poles), no environment map, no ambient occlusion, no post-processing.
//
// How it hooks in: js/boot.js calls lookFirst() once, before any site is built. It tells the material factory to hand
// out MeshStandardMaterial for the lit surfaces (js/render/materials.js setLook), and installs scene.onBeforeRender,
// which runs before EVERY frame that is drawn. There it converts the lit materials the factory look leaves alone (the
// terrain's plain and aerial-photo materials, obstacles, the Move-mode figure), flags new meshes for shadows, and
// re-fits the sun and the fog to the camera.
//
// Tuning without editing: ?look=first&lf=key:value,key:value (keys = the fields of DEFAULTS below), e.g. &lf=elev:35,fog:0.006
// How the defaults were picked (seven rounds of pictures on four sites, then a fix round after review) and what it costs:
// tests/baselines/look-first/README.md
import * as THREE from 'three';
import { ctx } from './ctx.js';
import { registerFlag } from './ui/flags.js';
import { mat, newMat, setLook, toStandard } from './render/materials.js';
import { addShaderHook, injectAfter, patchShader } from './render/hooks.js';
import { flagShadows, setShadows } from './render/shadows.js';

export const LOOK = registerFlag({
  name: 'look',
  type: 'choice',
  options: { off: 'as built', first: 'first look upgrade' },
  def: 'off',
});
const TUNING = registerFlag({ name: 'lf', type: 'text', def: '' });

export const DEFAULTS = {
  tm: 'aces', // 'aces' | 'agx' | 'none'
  exp: 1.2, // tone mapping exposure at eye level
  expHigh: 0.9, // exposure from high above (the design overview); in between it follows the same height curve as the fog
  sun: 4.0, // sun intensity
  sunCol: 0xfff0dc,
  elev: 40, // sun elevation in degrees (the direction over the ground stays the app's: from the south-west)
  hemi: 2.4, // hemisphere (sky and ground bounce) intensity; the app's is 1.15. It is all the light a shadow gets
  hemiSky: 0xdde6f0, // less blue than the first pick (cfe2ff): at this strength a blue sky light greyed the green ground
  hemiGround: 0xb8b094,
  map: 2048, // shadow map size; 0 = no shadows
  filter: 'vsm', // 'vsm' (blurred, smooth: picked) | 'pcfsoft' (crisp: far limb shadows break into dashes) | 'pcf' (bands close up)
  blur: 0.2, // vsm / pcf blur radius in metres on the ground, kept between 1.5 and 6 shadow texels
  smin: 60, // smallest half-width of the shadow box in metres (eye level)
  smax: 340, // largest (whole-site overview)
  sk: 1.0, // half-width = camera-to-focus distance x sk, clamped to smin..smax
  fwd: 0.55, // the box is pushed this fraction of its half-width along the view direction
  bias: 0.02, // depth bias in metres (converted to the map's depth units)
  nbias: 1.5, // normal bias in shadow texels
  pad: 1.2, // trunks and limbs are drawn this many shadow texels fatter in the shadow map only (see treeDepth)
  fog: 0.0075, // FogExp2 density at eye level
  fogH: 26, // density = fog / (1 + cameraHeightAboveGround / fogH)
  fogMax: 0.25, // ...and never more than leaves this share of fog over the distance from the camera to what it looks at
  fogCol: 0xa3bbd0, // fog and sky-horizon colour
  zenith: 0x1f58a8,
  below: 0x5f7684, // the sky dome far below the horizon (what the design overview sees around the site)
  glow: 1.0, // strength of the glow around the sun in the sky
  blob: 0.5, // strength of the character's old blob, kept as a contact shadow under the real (soft) one; 0 = hide it
  rough: 1.0, // roughness of bark (and of the terrain with ground:standard)
  ground: 'lambert', // terrain material: 'lambert' (no sheen: picked) | 'standard'
  plain: 0.65, // albedo scale of the plain (photo off) terrain, whose vertex colours are too light for a real sun
  lift: 0.028, // the aerial photo's darkest pixels (real tree shadows baked into it) are raised towards this luminance, keeping their colour
};

// roughness by role, for trees and placed structures (anything else lit gets 0.9 when it is first drawn); none is metallic because there is no environment map yet
const ROUGH = {
  bark: 1,
  wood: 0.85,
  woodDark: 0.9,
  fabric: 0.95,
  ledge: 0.8,
  roof: 0.9,
  wall: 0.85,
  sling: 0.9,
  steel: 0.45,
};

function settingsFrom(text) {
  const S = { ...DEFAULTS };
  for (const kv of String(text || '').split(',')) {
    const i = kv.indexOf(':');
    if (i < 1) continue;
    const k = kv.slice(0, i).trim(),
      v = kv.slice(i + 1).trim();
    if (!(k in S)) continue;
    S[k] = typeof DEFAULTS[k] === 'string' ? v : Number(/^(0x|#)/i.test(v) ? '0x' + v.replace(/^(0x|#)/i, '') : v);
  }
  return S;
}

function skyMaterial(S, sunDir) {
  return newMat('sky', {
    uniforms: {
      uZenith: { value: new THREE.Color(S.zenith) },
      uHorizon: { value: new THREE.Color(S.fogCol) },
      uBelow: { value: new THREE.Color(S.below) },
      uSunCol: { value: new THREE.Color(S.sunCol) },
      uSunDir: { value: sunDir.clone() },
      uGlow: { value: S.glow },
    },
    vertexShader:
      'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // the horizon band is exactly the fog colour and goes through the same tone mapping as the fogged ground, so the far ground meets the sky
    fragmentShader: `uniform vec3 uZenith, uHorizon, uBelow, uSunCol, uSunDir; uniform float uGlow; varying vec3 vW;
      void main(){
        vec3 d = normalize(vW); float h = d.y;
        vec3 col = h >= 0.0 ? mix(uHorizon, uZenith, pow(h, 0.5)) : mix(uHorizon, uBelow, smoothstep(0.03, 0.4, -h));
        float s = max(dot(d, uSunDir), 0.0), up = smoothstep(-0.02, 0.06, h);
        col += uSunCol * uGlow * up * (0.07 * pow(s, 8.0) + 0.4 * pow(s, 90.0) + 6.0 * smoothstep(0.99955, 0.99985, s));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// r170 blurred linearly filtered RGBA8 depth, then stored the mean and
// standard deviation in two bytes each. r187 samples nearest depth and
// stores RG16F. Changing the radius cannot recover the sub-texel samples.
// Keep Three's two passes, sample positions and shadow caster selection.
// Only the classic first look runs this, once, before any materials compile.
function packedVSM(renderer, shadow) {
  shadow.blurSamples = 8;
  const chunks = THREE.ShaderChunk;
  chunks.shadowmap_pars_fragment = patchShader(
    chunks.shadowmap_pars_fragment,
    [
      'vec2 distribution = texture2D( shadowMap, shadowCoord.xy ).rg;',
      `vec4 moments = texture2D( shadowMap, shadowCoord.xy );
      vec2 distribution = moments.rb + moments.ga / 255.0;`,
    ],
    ['variance = max( variance, 0.0000001 );', 'variance = max( variance, 0.0 );'],
  );

  // WebGLShadowMap calls updateMatrices after allocating the target but
  // before its first bind. Without a depth texture, lights read map.texture.
  const update = shadow.updateMatrices;
  shadow.updateMatrices = function (light, camera) {
    update.call(this, light, camera);
    const map = this.map;
    if (!map?.depthTexture) return;
    map.depthTexture.dispose();
    map.depthTexture = null;
    map.texture.format = THREE.RGBAFormat;
    map.texture.type = THREE.UnsignedByteType;
    this.mapPass ??= new THREE.WebGLRenderTarget(map.width, map.height);
  };

  // The blur materials are private to WebGLShadowMap. Adapt them at their
  // first draw and bind the packed input each time the vertical pass runs.
  const adapted = new WeakSet();
  const render = renderer.shadowMap.render;
  renderer.shadowMap.render = function (lights, scene, camera) {
    const draw = renderer.renderBufferDirect;
    renderer.renderBufferDirect = function (cam, world, geo, material, object, group) {
      if (material.isMeshDepthMaterial) material.depthPacking = THREE.RGBADepthPacking;
      else if (material.defines?.VSM_SAMPLES) {
        if (!adapted.has(material)) {
          material.fragmentShader = patchShader(
            '#include <packing>\n' + material.fragmentShader,
            ['vec2 distribution = texture2D(', 'vec2 distribution = unpackRGBATo2Half( texture2D('],
            [' / resolution ).rg;', ' / resolution ) );'],
            ['float depth = texture2D(', 'float depth = unpackRGBAToDepth( texture2D('],
            [' / resolution ).r;', ' / resolution ) );'],
            ['vec4( mean, std_dev, 0.0, 1.0 )', 'pack2HalfToRGBA( vec2( mean, std_dev ) )'],
          );
          adapted.add(material);
        }
        if (!material.defines.HORIZONTAL_PASS) material.uniforms.shadow_pass.value = shadow.map.texture;
      }
      return draw.call(this, cam, world, geo, material, object, group);
    };
    try {
      return render.call(this, lights, scene, camera);
    } finally {
      renderer.renderBufferDirect = draw;
    }
  };
}

export function lookFirst() {
  const { renderer, scene, camera, controls, sun, fill, skyDome, mover, foliage } = ctx;
  const S = settingsFrom(TUNING.value);

  // ---- renderer: tone mapping, output colour space, shadow maps
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping =
    S.tm === 'agx' ? THREE.AgXToneMapping : S.tm === 'none' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = S.exp;
  renderer.shadowMap.enabled = S.map > 0;
  renderer.shadowMap.type = S.filter === 'pcf' || S.filter === 'pcfsoft' ? THREE.PCFShadowMap : THREE.VSMShadowMap;
  if (renderer.shadowMap.enabled && renderer.shadowMap.type === THREE.VSMShadowMap) packedVSM(renderer, sun.shadow);

  // ---- light: one key (the sun), a low sky/bounce term, no opposing fill
  const hemi = scene.children.find((o) => o.isHemisphereLight);
  if (hemi) {
    hemi.intensity = S.hemi;
    hemi.color.set(S.hemiSky);
    hemi.groundColor.set(S.hemiGround);
  }
  fill.visible = false;
  const az = Math.atan2(sun.position.x, sun.position.z),
    el = (S.elev * Math.PI) / 180;
  const L = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); // unit vector towards the sun
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), L).normalize(),
    upv = new THREE.Vector3().crossVectors(L, right).normalize();
  sun.intensity = S.sun;
  sun.color.set(S.sunCol);
  sun.castShadow = S.map > 0;
  sun.shadow.mapSize.set(S.map || 512, S.map || 512);
  sun.matrixAutoUpdate = false;
  sun.target.matrixAutoUpdate = false; // placed by fit() below, every render
  scene.add(sun.target);

  // ---- air: exponential fog, and a sky that agrees with it and with the sun
  scene.fog = new THREE.FogExp2(S.fogCol, S.fog);
  scene.background = new THREE.Color(S.fogCol);
  skyDome.material = skyMaterial(S, L);

  // ---- materials: trees and placed structures are built with MeshStandardMaterial from the start
  setLook((m, role) => (ROUGH[role] && m.isMeshLambertMaterial ? toStandard(m, ROUGH[role]) : m));
  const converted = new WeakMap(),
    seen = new WeakSet();
  const standardFor = (m, rough) => {
    let s = converted.get(m);
    if (!s) {
      s = toStandard(m, rough);
      converted.set(m, s);
    }
    return s;
  };
  for (const m of [foliage.grassMesh, foliage.fernMesh, foliage.rockMesh]) seen.add(m); // ground cover stays Lambert and only receives (its roles say so)
  seen.add(skyDome);

  // Trunks and limbs. Their shadows are thin lines, and thin lines went wrong twice while this was tuned (rounds 1 to 5,
  // dotted rows across the ground at Creek Valley):
  //   1. a limb thinner than one shadow texel falls between the map's samples. So, in the shadow map only, every tube is
  //      pushed out along its normal by `pad` texels and the thinnest limb still covers about two.
  //   2. seen from eye level 30 m away, a sharp 10 cm shadow is a fraction of a screen pixel and breaks into dashes whatever
  //      the map holds. That is why the filter is the blurred variance map: a thin shadow becomes a faint soft band.
  const uPad = { value: 0 };
  const treeDepth = addShaderHook(newMat('treeShadow'), 'lf-pad-v1', (sh) => {
    sh.uniforms.uPad = uPad;
    injectAfter(sh, 'vertex', 'common', 'uniform float uPad;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'transformed += normal * uPad;');
  });
  // The terrain keeps two materials in userData and the Photo button swaps them by identity. Both stay Lambert (ground:
  // 'lambert'): as MeshStandardMaterial the dark aerial photo got a sun-coloured sheen about as strong as its own
  // colour, which is what made the ground pale. ground:'standard' brings that back for comparison.
  const groundDone = new WeakSet();
  function syncTerrain() {
    const t = ctx.terrainMesh;
    if (!t) return;
    if (!seen.has(t)) {
      seen.add(t);
      setShadows(t);
    }
    for (const k of ['plainMat', 'imgMat']) {
      const m = t.userData[k];
      if (!m || groundDone.has(m)) continue;
      let s = m;
      if (S.ground === 'standard' && m.isMeshLambertMaterial) {
        s = standardFor(m, S.rough);
        if (t.material === m) t.material = s;
        t.userData[k] = s;
      }
      groundDone.add(s);
      if (k === 'plainMat') s.color.setScalar(S.plain);
      if (k === 'imgMat' && S.lift > 0) {
        // The photo already holds the real trees' shadows, some of them near black. Times a sun-only shadow and a filmic
        // curve that leaves holes in the ground. So a pixel's luminance y becomes sqrt(y^2 + lift^2), its colour kept: a
        // pixel well above `lift` (about wet soil) hardly moves, a black one ends at `lift`. Adding grey instead washed it out.
        addShaderHook(s, 'lf-lift-v1', (sh) => {
          sh.uniforms.uLift = { value: S.lift };
          injectAfter(sh, 'fragment', 'common', 'uniform float uLift;');
          injectAfter(
            sh,
            'fragment',
            'color_fragment',
            '{ float y = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = (diffuseColor.rgb + 0.15 * uLift) * (sqrt(y * y + uLift * uLift) / (y + 0.15 * uLift)); }',
          );
        });
      }
    }
  }
  // The tree tubes are wound inside-out (addTube in js/world/trees.js emits a, b, a+1 where a, a+1, b faces outward; measured
  // 2026-12-10: 0 of 76,808 and 0 of 87,588 triangles face outward). With the old three-light rig nobody could tell; under
  // one sun every trunk is lit on the far side, against its own cast shadow. So, with the switch on only, each tree
  // geometry has its triangles turned round once. The switch-off picture and its goldens are untouched; the proper fix
  // is in addTube with a re-baseline.
  const flipped = new WeakSet();
  function faceOutward(geo) {
    if (!geo || !geo.index || flipped.has(geo)) return;
    flipped.add(geo);
    const ix = geo.index.array;
    for (let i = 0; i + 2 < ix.length; i += 3) {
      const t = ix[i + 1];
      ix[i + 1] = ix[i + 2];
      ix[i + 2] = t;
    }
    geo.index.needsUpdate = true;
  }
  // Things that are drawn unlit are handles and read-outs (tree-rank and score labels, hammock lines and rings, selection
  // rings and beams, swing arcs, course gates, the ghost path) plus the LiDAR point cloud. Fog and tone mapping turned
  // them into pale ghosts, so they keep the colours they were authored in. The three unlit materials that stand for a
  // real thing (rope, net, a lit window) stay in the look.
  const inScene = new Set([mat('rope'), mat('net'), mat('window')]),
    plainDrawn = new WeakSet();
  function drawPlain(m) {
    if (!m || plainDrawn.has(m) || inScene.has(m)) return;
    plainDrawn.add(m);
    if (!(m.isSpriteMaterial || m.isLineBasicMaterial || m.isMeshBasicMaterial || m.isPointsMaterial)) return;
    if (m.fog !== false || m.toneMapped !== false) {
      m.fog = false;
      m.toneMapped = false;
      m.needsUpdate = true;
    }
  }
  function visit(o) {
    if ((o.isMesh || o.isLine || o.isSprite || o.isPoints) && !seen.has(o)) {
      seen.add(o);
      let m = o.material;
      if (m && !Array.isArray(m)) {
        if (o.isMesh) {
          if (m.isMeshLambertMaterial && !m.transparent) m = o.material = standardFor(m, 0.9);
          flagShadows(o); // what the builders did not flag themselves: the Move-mode figure
          if (m.userData.role === 'bark') {
            o.customDepthMaterial = treeDepth;
            faceOutward(o.geometry);
          }
        }
        drawPlain(m);
      }
    }
    const c = o.children;
    for (let i = 0; i < c.length; i++) visit(c[i]);
  }

  // ---- the sun's shadow box follows the camera's focus
  const centre = new THREE.Vector3(),
    view = new THREE.Vector3();
  const state = { S: 0, density: 0, texel: 0, exposure: S.exp, blobOpacity: -1 };
  function fit() {
    const body = mover.on && mover.body ? mover.body.pos : null,
      focus = body || controls.target;
    const dist = camera.position.distanceTo(focus);
    // half-width: grows with the distance to the focus, in steps (a continuously changing box makes shadow edges crawl while zooming)
    const want = Math.min(S.smax, Math.max(S.smin, dist * S.sk));
    const half = Math.min(S.smax, S.smin * Math.pow(1.25, Math.ceil(Math.log(want / S.smin) / Math.log(1.25) - 1e-9)));
    const cam = sun.shadow.camera,
      D = 1.2 * half + 140;
    if (half !== state.S) {
      state.S = half;
      cam.left = -half;
      cam.right = half;
      cam.top = half;
      cam.bottom = -half;
      cam.near = 1;
      cam.far = 2 * D;
      cam.updateProjectionMatrix();
      state.texel = (2 * half) / (S.map || 512);
      sun.shadow.bias = -S.bias / (cam.far - cam.near);
      sun.shadow.normalBias = S.nbias * state.texel;
      uPad.value = S.pad * state.texel;
      sun.shadow.radius = Math.min(6, Math.max(1.5, S.blur / state.texel));
    }
    camera.getWorldDirection(view);
    view.y = 0; // not normalised on purpose: looking straight down pushes the box nowhere
    centre.copy(focus).addScaledVector(view, half * S.fwd * (half < S.smax ? 1 : 0));
    const t = state.texel,
      x = Math.round(centre.dot(right) / t) * t,
      y = Math.round(centre.dot(upv) / t) * t,
      z = centre.dot(L);
    sun.target.position.set(0, 0, 0).addScaledVector(right, x).addScaledVector(upv, y).addScaledVector(L, z);
    sun.position.copy(sun.target.position).addScaledVector(L, D);
    sun.updateMatrix();
    sun.matrixWorld.copy(sun.matrix);
    sun.target.updateMatrix();
    sun.target.matrixWorld.copy(sun.target.matrix);
    // fog: thick enough for depth at eye level, thin from the design overview
    const site = ctx.site,
      gy = site && site.groundAtWorld ? site.groundAtWorld(camera.position.x, camera.position.z) : 0;
    const h = Math.max(0, camera.position.y - (Number.isFinite(gy) ? gy : 0)),
      low = 1 / (1 + h / S.fogH);
    // ...and thin when the camera is far from what it looks at, however low it sits: a camera resting on a far hillside
    // used to get the whole eye-level density over hundreds of metres. FogExp2 hides 1 - exp(-(density * distance)^2).
    const cap = S.fogMax > 0 && S.fogMax < 1 && dist > 1 ? Math.sqrt(-Math.log(1 - S.fogMax)) / dist : Infinity;
    state.density = scene.fog.density = Math.min(S.fog * low, cap);
    state.exposure = renderer.toneMappingExposure = S.expHigh + (S.exp - S.expHigh) * low;
  }

  scene.onBeforeRender = () => {
    syncTerrain();
    visit(scene);
    const blob = mover.shadow && mover.shadow.mesh;
    if (blob && !(S.blob > 0)) blob.visible = false;
    else if (blob && S.blob < 1 && blob.material.opacity !== state.blobOpacity)
      state.blobOpacity = blob.material.opacity *= S.blob; // the character's code sets the opacity every tick; scale each new value once
    fit();
  };

  const handle = { settings: S, state, sunDir: L, renderer, scene, camera, sun };
  window.__lookFirst = handle; // for the capture harness and for tuning in the console
  return handle;
}
