// Sierra Water controller for Nature Studio:
// - Registers the ?water=sierra|original switch (also exposed in Settings)
// - Runs the shared 2-band spectral wave engine and procedural surface/froth textures
// - Captures the opaque scene color + depth via WebGL 2 gl.blitFramebuffer right before the water draws (zero extra scene pass)
// - Feeds interactive player/animal splash ripples and creek rock-wake maps into the shader
import * as THREE from 'three';
import { disposeMaterial } from '../../render/dispose.js';
import { ctx } from '../../ctx.js';
import { onFrame, ORDER } from '../../loop.js';
import { AIR } from '../../render/air.js';
import { defineMaterial, newMat } from '../../render/materials.js';
import { eachTier, quality } from '../../render/quality.js';
import { registerFlag } from '../../ui/flags.js';
import { createSpectrum } from './spectrum.js';
import { createSurfaceAtlas, createFrothMap } from './textures.js';
import { MAX_RIPPLES, sierraFragmentShader, sierraVertexShader } from './shaders.js';

export const WATER_MODE = registerFlag({
  name: 'water',
  type: 'choice',
  def: 'sierra',
  label: 'Water optics',
  where: 'settings',
  options: { sierra: 'Sierra (refraction & caustics)', original: 'Original' },
  onChange: (mode) => {
    activeWater?.setMode(mode);
  },
});

export const WATER_CLARITY = registerFlag({
  name: 'clarity',
  type: 'number',
  min: 0.4,
  max: 2.5,
  step: 0.1,
  def: 1.45,
});

// Compute air–water refracted solar transmission parameters (ported from Sierra Water sun.js airWaterSun)
function airWaterSun(out, sunY) {
  const v = Math.max(0, Math.min(1, sunY));
  const n = 1.333;
  const t = Math.sqrt(1 - (1 - v * v) / (n * n));
  const s = (v - n * t) / (v + n * t);
  const p = (t - n * v) / (t + n * v);
  const morning = 1 - Math.max(0, Math.min(1, (v - 0.27) / 0.18));
  return out.set(1 / t, 0.5 * (s * s + p * p), morning, 1.0);
}

// Neutral 1x1 wake texture used until CreekWater attaches its live 576x576 rock-wake map
const neutralWake = new THREE.DataTexture(new Uint8Array([128, 128, 0, 0]), 1, 1);
neutralWake.needsUpdate = true;
neutralWake.userData.shared = true;

// Shared GPU resources across site switches (avoids texture leaks on repeated site loads)
let defined = false;
let shared = null;
let sceneCopy = null;
let copyW = 0;
let copyH = 0;
let blitWorks = true;
let blitChecked = false;
let loopStarted = false;
let activeWater = null;

function ensureShared(renderer) {
  if (shared) return shared;
  const low = quality.tier === 'low';
  const aniso = Math.min(4, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
  const spectrum = createSpectrum(renderer, low);
  const atlas = createSurfaceAtlas(aniso);
  const froth = createFrothMap(Math.min(2, aniso));
  shared = { spectrum, atlas, froth, low };
  return shared;
}

function dropSceneCopy() {
  if (!sceneCopy) return;
  sceneCopy.depthTexture?.dispose();
  sceneCopy.dispose();
  sceneCopy = null;
  copyW = copyH = 0;
}

// Capture the already-rendered opaque framebuffer (color + depth) via blitFramebuffer,
// mirroring js/render/post/ao.js so we pay ~0.15 ms instead of rendering the whole forest twice.
function captureOpaqueScene(renderer) {
  if (!blitWorks || renderer.getRenderTarget() || quality.tier === 'low') return null;
  const gl = renderer.getContext();
  if (gl.isContextLost?.()) return null;
  const w = gl.drawingBufferWidth;
  const h = gl.drawingBufferHeight;
  if (w < 2 || h < 2) return null;

  // Unbind active 2D texture units through Three's state cache before blitting into sceneCopy,
  // preventing ANGLE/D3D11 SRV<->RTV/DSV feedback hazards with last frame's water samplers.
  for (let i = 0; i < 16; i++) {
    renderer.state.activeTexture(gl.TEXTURE0 + i);
    renderer.state.unbindTexture();
  }

  if (!sceneCopy || copyW !== w || copyH !== h) {
    dropSceneCopy();
    copyW = w;
    copyH = h;
    sceneCopy = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthTexture: new THREE.DepthTexture(
        w,
        h,
        THREE.UnsignedInt248Type,
        undefined,
        undefined,
        undefined,
        THREE.NearestFilter,
        THREE.NearestFilter,
        undefined,
        THREE.DepthStencilFormat,
      ),
      stencilBuffer: true,
    });
    sceneCopy.texture.name = 'sierra scene color';
    sceneCopy.depthTexture.name = 'sierra scene depth';
    renderer.setRenderTarget(sceneCopy);
    for (let i = 0; i < 16 && gl.getError(); i++);
  }

  const auto = renderer.autoClear;
  renderer.autoClear = false;
  renderer.setRenderTarget(sceneCopy);
  renderer.state.buffers.color.setMask(true);
  renderer.state.buffers.depth.setTest(true);
  renderer.state.buffers.depth.setMask(true);
  renderer.clear(false, true, false);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  const depthErr = !blitChecked ? gl.getError() : 0;
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  if (!blitChecked) {
    blitChecked = true;
    const colorErr = gl.getError();
    if (depthErr || colorErr) {
      blitWorks = false;
      dropSceneCopy();
      console.info(`sierra water: framebuffer blit unavailable (${depthErr || colorErr}), using fallback`);
    }
  }
  renderer.setRenderTarget(null);
  renderer.autoClear = auto;
  return blitWorks ? sceneCopy : null;
}

export function createSierraWater(site, geo, level, origMat = null) {
  if (!defined) {
    defined = true;
    defineMaterial('sierraWater', {
      type: 'shader',
      kind: 'world',
      transparent: true,
      depthWrite: false,
      fog: true,
      lights: true,
      shadow: 'receive',
    });
  }

  // Ensure the creek vertex attribute always exists (CreekWater overwrites it with live riffle/boil data)
  if (!geo.attributes.creek) {
    geo.setAttribute('creek', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 4), 4));
  }

  const res = ensureShared(ctx.renderer);
  const ripples = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -999, 0));
  // only three's own are copied: merge() copies what it is given, and pictures that are drawn into (the atlas, the froth, the spectrum) cannot be copied
  const uniforms = {
    ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog, THREE.UniformsLib.lights]),
    uTint: { value: site.maps.tint },
    uBrim: site.maps.brim,
    uRect: { value: site.maps.rect },
    uWake: { value: neutralWake },
    uWakeAt: { value: new THREE.Vector4(0, 0, 0, 0) },
    uAtlas: { value: res.atlas },
    uFroth: { value: res.froth },
    uWindMap: { value: res.spectrum.texture },
    uWindHeight: { value: res.spectrum.height },
    uSceneColor: { value: null },
    uSceneDepth: { value: null },
    uClipPlanes: { value: new THREE.Vector2(0.2, 4000) },
    uHasScene: { value: 0 },
    uWindForce: { value: 0.72 },
    uClarity: { value: WATER_CLARITY.value },
    uEnableSSR: { value: quality.tier === 'low' ? 0 : 1 },
    uEnableCaustics: { value: 1 },
    uSunWater: { value: airWaterSun(new THREE.Vector4(), AIR.uNsSunDir.value.y) },
    uSunColor: { value: new THREE.Color(1, 0.9, 0.76) },
    uRipples: { value: ripples },
    uRippleCount: { value: 0 },
    uProj: { value: new THREE.Matrix4() },
    uInvProj: { value: new THREE.Matrix4() },
  };

  const sierraMat = newMat('sierraWater', {
    uniforms,
    vertexShader: sierraVertexShader,
    fragmentShader: sierraFragmentShader,
  });
  // ShaderMaterial clones the uniforms object; always mutate sierraMat.uniforms directly.
  const U = sierraMat.uniforms;

  let mode = WATER_MODE.value;
  const mesh = new THREE.Mesh(geo, mode === 'sierra' || !origMat ? sierraMat : origMat);
  mesh.name = 'water';
  mesh.userData.level = level;
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  mesh.renderOrder = 1;

  // Interactive player ripple state
  let rippleHead = 0;
  let lastRippleX = 1e9;
  let lastRippleZ = 1e9;
  let lastRippleT = -10;
  let wasInWater = false;
  let wakeRef = null;
  let disposed = false;

  const controller = {
    uniforms: U,
    sierraMat,
    origMat,
    level,
    mesh,
    bindWake(u) {
      wakeRef = u;
      U.uWake.value = u.uWake.value;
      U.uWakeAt.value.copy(u.uWakeAt.value);
    },
    setMode(next) {
      mode = next === 'original' && origMat ? 'original' : 'sierra';
      mesh.material = mode === 'sierra' ? sierraMat : origMat;
      if (mode === 'original') dropSceneCopy();
    },
    addRipple(x, z, strength = 0.85) {
      U.uRipples.value[rippleHead].set(x, z, AIR.uNsTime.value, strength);
      rippleHead = (rippleHead + 1) % MAX_RIPPLES;
      U.uRippleCount.value = Math.min(MAX_RIPPLES, U.uRippleCount.value + 1);
    },
    setTier(tier) {
      U.uEnableSSR.value = tier === 'low' ? 0 : 1;
      U.uEnableCaustics.value = tier === 'low' ? 0 : 1;
      if (tier === 'low') dropSceneCopy();
    },
    update() {
      if (mode !== 'sierra') return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (wakeRef) {
        U.uWake.value = wakeRef.uWake.value;
        U.uWakeAt.value.copy(wakeRef.uWakeAt.value);
      }
      const t = AIR.uNsTime.value;
      res.spectrum.update(t);
      airWaterSun(U.uSunWater.value, AIR.uNsSunDir.value.y);
      if (ctx.sun) {
        U.uSunColor.value.copy(ctx.sun.color).multiplyScalar(ctx.sun.intensity * 0.45);
      }
      const wLen = Math.hypot(AIR.uNsWind.value.x, AIR.uNsWind.value.z);
      U.uWindForce.value = THREE.MathUtils.clamp(0.45 + 0.35 * wLen, 0.4, 1.35);
      U.uClarity.value = WATER_CLARITY.value;

      // Spawn interactive splash/wade ripples whenever the character/animal moves through water
      const body = ctx.mode === 'move' ? ctx.mover?.body : null;
      if (body?.pos) {
        const { x, y, z } = body.pos;
        const wy = level.at(x, z);
        const inWater = !Number.isNaN(wy) && y <= wy + 0.35 && y >= wy - 2.2;
        if (inWater) {
          const moved = Math.hypot(x - lastRippleX, z - lastRippleZ);
          const speed = body.vel ? Math.hypot(body.vel.x, body.vel.z) : 0;
          if (!wasInWater || (moved > 0.45 && t - lastRippleT > 0.22)) {
            const amp = !wasInWater ? 1.1 : THREE.MathUtils.clamp(0.45 + speed * 0.14, 0.45, 1.15);
            controller.addRipple(x, z, amp);
            lastRippleX = x;
            lastRippleZ = z;
            lastRippleT = t;
          }
        }
        wasInWater = inWater;
      }

      // Skip the GPU ripple loop entirely once all impulses have faded out
      if (U.uRippleCount.value > 0) {
        let anyLive = false;
        for (let i = 0; i < MAX_RIPPLES; i++) {
          const rp = U.uRipples.value[i];
          if (rp.w > 0.001 && t - rp.z <= 4.0) {
            anyLive = true;
            break;
          }
        }
        if (!anyLive) U.uRippleCount.value = 0;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (activeWater === controller) activeWater = null;
      if (mesh.material !== sierraMat) sierraMat.dispose();
      if (origMat && mesh.material !== origMat) disposeMaterial(origMat); // with its pictures, as when it was the one on show
    },
  };

  sierraMat.addEventListener('dispose', () => controller.dispose());
  origMat?.addEventListener('dispose', () => controller.dispose());

  mesh.onBeforeRender = (renderer, _scene, camera) => {
    if (mode !== 'sierra' || !camera?.isPerspectiveCamera) return;
    if (wakeRef) {
      U.uWake.value = wakeRef.uWake.value;
      U.uWakeAt.value.copy(wakeRef.uWakeAt.value);
    }
    U.uClipPlanes.value.set(camera.near, camera.far);
    U.uProj.value.copy(camera.projectionMatrix);
    U.uInvProj.value.copy(camera.projectionMatrixInverse);
    const cap = captureOpaqueScene(renderer);
    if (cap) {
      U.uSceneColor.value = cap.texture;
      U.uSceneDepth.value = cap.depthTexture;
      U.uHasScene.value = 1;
    } else {
      U.uHasScene.value = 0;
    }
  };

  mesh.userData.sierra = controller;
  activeWater = controller;

  if (!loopStarted) {
    loopStarted = true;
    ctx.renderer?.domElement?.addEventListener?.('webglcontextlost', dropSceneCopy);
    eachTier((q) => activeWater?.setTier(q.tier));
    onFrame(
      'sierra water',
      () => {
        activeWater?.update();
      },
      ORDER.world,
    );
  } else {
    controller.setTier(quality.tier);
  }

  return mesh;
}
