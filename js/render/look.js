// The default look (Stage 1, 2026-12-12): early-summer leaves, a late-afternoon sun from the south-west, light haze.
// One sun with one shadow map that follows what the camera looks at, light from a forest sky picture, filmic tones, an
// eye that opens up under the trees. ?classic=1 never loads this file.
//
//   prepareLook()   once, before any material is made: loads the pictures, restyles the materials (look-materials.js)
//   startLook()     once, after the stage exists: sun, sky, haze, exposure, and their work per frame
//   LOOK.*          what other modules may ask or set (below)
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { Q } from '../ui/flags.js';
import { onFrame, ORDER } from '../loop.js';
import { AIR, attachAir, bindAir, installAir } from './air.js';
import { newMat, onMaterial } from './materials.js';
import { environment } from './textures.js';
import { SEE, loadLookPictures, restyleAll } from './look-materials.js';
import { skyColours } from './sky-colours.js';
import { createSkyDome } from './sky-dome.js';
import { setShadows } from './shadows.js';
import { AO, createAO } from './post/ao.js';

// Numbers to turn, also from the address for trying things out: ?tune=sun:9,exp:0.5 (keys of this object)
export const S = {
  az: 235,
  el: 35, // the sun: compass bearing and height in degrees. The shade maps in sites/ are baked for exactly this sun
  sun: 13,
  env: 1.35, // strength of the sun, of the sky light
  tm: 4, // 1 = AgX, 2 = ACES, 3 = neutral, 4 = AgX with contrast and colour (air.js)
  con: 0.55,
  sat: 1.28,
  conHigh: 1.15, // ...how much of them; the contrast from high above, where the air takes some away
  expOpen: 0.79,
  expUnder: 1.42,
  expHigh: 0.98, // exposure in the open, under closed trees and high above them
  map: 2048,
  smin: 36,
  smax: 120,
  fwd: 0.6, // shadow map: pixels, half-width near the ground and from high up, how far it is pushed ahead
  soft: 1.0,
  fogLow: 0.0014,
  fogFall: 0.045,
  fogAll: 0.00017,
  fogFrom: 9,
  fogHigh: 0.04,
  fogSun: 1.8,
  airFrom: 340, // haze: near the ground, thinning per metre up, everywhere; metres in front of the eye that stay clear; what is left of the ground haze seen from high up; how much more of it towards the sun; from high up, metres before the air turns blue
  shaft: 0.21, // how strong the shafts of sun are (js/world/sun-shafts.js)
  warmHigh: 0.95,
  skyHigh: 0.78, // from high up: how far the sun turns to evening gold, how much sky light the shade keeps
  under: 0.62,
  underHigh: 0.36,
  crown: 1, // the least sky light under closed trees, and the same seen from high above; how much darker the lower sides of crowns are, seen from afar
  aoR: 1.1,
  aoP: 2.1, // soft shade in corners (post/ao.js): how far it reaches in metres, how deep it goes
  bark: 0.78, // the modelled trees' bark beside the forest's
};
for (const kv of (Q.get('tune') || '').split(',')) {
  const [k, v] = kv.split(':');
  if (k in S && Number.isFinite(+v)) S[k] = +v;
}

const rad = (d) => (d * Math.PI) / 180;
export const sunDir = new THREE.Vector3(
  Math.sin(rad(S.az)) * Math.cos(rad(S.el)),
  Math.sin(rad(S.el)),
  -Math.cos(rad(S.az)) * Math.cos(rad(S.el)),
); // towards the sun, scene axes
export const LOOK = {
  sunDir,
  ready: false,
  bare: false, // true: no forest stands on this site (or this build), so nothing may be shaded by crowns that are not there
  under: 0, // 0 = the camera is in the open, 1 = under closed trees (smoothed)
  shadowHalf: 0,
  shadowCentre: new THREE.Vector3(), // the square that has real shadows, for who wants to cast only there
  // 0..1: how much of the baked canopy shade is laid over the real shadows near the camera. It is 1 because the crowns of
  // trees do NOT cast into the shadow map: their shade is the baked one, broken into flecks of sun (air.js nsDapple).
  // Trunks, limbs, undergrowth, structures and people cast real shadows, which fall across the flecks.
  // For quality tiers: the shadow map's size in pixels (0 = no shadow pass, only the baked shade) and how much grows and lies on the ground, 0..1.
  //   quality.onChange((q) => LOOK.setQuality({ shadowSize: q.get('shadowSize'), cover: q.get('coverDensity'), props: q.get('propDensity') }))
  setQuality({ shadowSize = S.map, cover = 1, props = 1, flora = cover, floraNear = true }) {
    const { sun } = ctx;
    sun.castShadow = shadowSize > 0;
    if (shadowSize > 0 && shadowSize !== S.map) {
      S.map = shadowSize;
      sun.shadow.mapSize.set(S.map, S.map);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      half = 0;
    }
    ctx.foliage?.setDensity?.(cover, props, flora, floraNear);
  },
  setNearShade(v) {
    nearShade = v;
  },
};

let sky = null,
  shade = null,
  nearShade = 1;
export async function prepareLook(loadPictures = loadLookPictures) {
  installAir(S.tm === 4 ? S.sat : null);
  // Any other material of the app (a figure, a loaded model) gets the air as well: three.js calls this on every material
  // that has no callback of its own, right before it is compiled.
  THREE.Material.prototype.onBeforeCompile = attachAir;
  const pictures = await loadPictures();
  restyleAll(pictures);
  onMaterial((m) => {
    if (/^(leaf|leafOne|leafClose|cover|blade|tree(Leaf|Far))$/.test(m.userData.role))
      m.defines = { ...m.defines, NS_LEAF: '', NS_MATTE: '' };
    if (/^(bark|treeBark|terrain|terrainPhoto|prop)$/.test(m.userData.role)) m.defines = { ...m.defines, NS_MATTE: '' };
    if (m.userData.role === 'water') m.defines = { ...m.defines, NS_WATER: '' }; // flecks of sun lie on its bed, not on it
    if (/^(bark|treeBark)$/.test(m.userData.role)) m.defines.NS_BARK = '';
    if (/^(cover|blade)$/.test(m.userData.role)) m.defines.NS_FLECK = ''; // they lie and stand on the flecked ground
    if (/^treeFar$/.test(m.userData.role)) m.defines = { ...m.defines, NS_OWN_SHADE: '' }; // the forest knows its own shade
    if (m.userData.role === 'bark') m.color.setRGB(S.bark, S.bark * 1.02, S.bark * 1.0); // their pictures of bark are paler than the bark of the trees around them
    if (m.userData.kind === 'world' || m.userData.kind === 'data') bindAir(m);
  });
}

export async function startLook() {
  const { renderer, scene, sun, fill } = ctx;
  renderer.toneMapping = [
    THREE.NoToneMapping,
    THREE.AgXToneMapping,
    THREE.ACESFilmicToneMapping,
    THREE.NeutralToneMapping,
    THREE.CustomToneMapping,
  ][S.tm];
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // ---- light: the sun and the sky picture, nothing else
  for (const o of scene.children.filter((x) => x.isHemisphereLight)) scene.remove(o);
  scene.remove(fill);
  sun.color.set(0xfff0d8);
  sun.intensity = S.sun;
  sun.castShadow = true;
  sun.shadow.mapSize.set(S.map, S.map);
  sun.matrixAutoUpdate = false;
  sun.target.matrixAutoUpdate = false;
  scene.add(sun.target);
  AIR.uNsSunDir.value.copy(sunDir);
  AIR.uNsGrade.value.set(S.con, S.sat, 0);
  AIR.uNsCrown.value = S.crown;
  const { env, sunTurn } = await environment(renderer, 'assets/env/forest-slope-1k.hdr', {
    limit: 4,
    tint: [1.06, 1.0, 0.86],
  });
  scene.environment = env;
  scene.environmentIntensity = S.env;
  scene.environmentRotation.set(0, Math.atan2(sunDir.x, sunDir.z) - sunTurn, 0);
  skyColours(renderer, scene, AIR.uNsSky.value);
  // ---- air
  scene.fog = new THREE.FogExp2(0x9fb6c4, 0.002); // switches haze on in the materials; its numbers are in AIR
  scene.background = null;
  ctx.skyDome.visible = false;
  sky = createSkyDome();
  scene.add(sky);
  ctx.skyDome = sky;
  shade = createAO();
  AO.radius = S.aoR;
  AO.power = S.aoP;
  onFrame(
    'sun and air',
    (dt, t) => {
      AIR.uNsTime.value = t;
      follow(dt);
    },
    ORDER.last,
  );
  // ---- what is on when the app opens: the place itself. The aerial photo and the point cloud are one tap away.
  for (const [key, id] of [
    ['img', 'bImg'],
    ['cloud', 'bCloud'],
  ]) {
    ctx.view[key] = Q.get(key) === '1';
    document.getElementById(id)?.classList.toggle('on', ctx.view[key]);
  }
  LOOK.ready = true;
}

// ---------------------------------------------------------------- per frame
// The leaves of the forest's trees (js/world/forest/) leave the shadow map: see LOOK.setNearShade
let thinned = null;
function thinCasters() {
  if (ctx.forest === thinned) return;
  thinned = ctx.forest;
  if (!thinned?.kinds) return;
  for (const k of thinned.kinds)
    if (k && !/young|shrub|sapling|bush/i.test(k.A?.name || ''))
      for (const o of k.light || []) if (/leaves|twigs/.test(o.name)) o.castShadow = false;
}
// Everything lit that Move mode draws (the body, ropes) casts and receives, whoever made it and whenever it came. The old
// round blob under the feet stays as the dark of the touching soles only: no haze on it (that made it paler than the ground
// in the shade), smaller, and gone as soon as the feet are a hand's breadth up, because then the sun's shadow tells the height.
const solid = (o) => {
  if (o.isMesh && o.material.isMeshStandardMaterial) return true;
  let any = false;
  for (const c of o.children) any = solid(c) || any;
  return any;
};
function dressBody(mover) {
  for (const o of mover?.group?.children || []) if (solid(o)) setShadows(o);
  const blob = mover?.effects?.shadow?.mesh,
    m = blob?.material;
  if (!blob?.visible) return;
  if (m.fog) {
    m.fog = m.toneMapped = false;
    m.color.set(0);
    m.needsUpdate = true;
  }
  if (blob.scale.x !== blob.userData.set) {
    const up = Math.max(0, (1 - blob.scale.x) / 0.08);
    blob.scale.setScalar((blob.userData.set = 0.72 + 0.4 * Math.min(1, up)));
    m.opacity = THREE.MathUtils.clamp(0.8 - up * 1.6, 0, 0.8);
  } // js/character/fx.js: scale = 1 - 0.08 a metre
}
const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize(),
  upv = new THREE.Vector3().crossVectors(sunDir, right).normalize();
const view = new THREE.Vector3(),
  centre = LOOK.shadowCentre;
const was = new THREE.Vector3();
let half = 0,
  texel = 1,
  first = true,
  haze0 = 0;
export const cameraJumped = () => {
  first = true;
}; // the next frame does not fade

function follow(dt) {
  const { camera, controls, mover, site, sun, renderer } = ctx;
  if (!site?.groundAtWorld) return;
  const body = ctx.mode === 'move' && mover?.body ? mover.body.pos : null,
    focus = body || controls.target,
    dist = camera.position.distanceTo(focus);
  if (ctx.mode === 'move') dressBody(mover);
  // the baked shade is that of the whole forest: without its trees it would lie on bare hills. Then the modelled trees' crowns cast real shadows (tree-look.js)
  const bare = (LOOK.bare = !(ctx.forest && ctx.openForest));
  if (site.maps) {
    if (bare) AIR.uNsShadeRect.value.set(0, 0, 0, 0);
    else AIR.uNsShadeRect.value.copy(site.maps.rect);
  }
  // leaves step aside for the body, and in Design mode for what the camera looks at when that is near
  if (body) SEE.value.set(body.x, body.y + 1.1, body.z, mover.cam === 'first' ? 0 : 0.8);
  else
    SEE.value.set(
      focus.x,
      focus.y,
      focus.z,
      dist < 45 ? THREE.MathUtils.clamp(dist * 0.05, 0.5, 1.6) * (1 - THREE.MathUtils.smoothstep(dist, 32, 45)) : 0,
    );
  // ---- the shadow map: a square around what the camera looks at, pushed ahead of it. It moves in whole shadow pixels and
  // changes size in steps, so the edges of shadows stay where they are while everything moves.
  const want = THREE.MathUtils.clamp(dist * 0.95, S.smin, S.smax),
    step = S.smin * 1.3 ** Math.ceil(Math.log(want / S.smin) / Math.log(1.3) - 1e-9),
    h = Math.min(S.smax, step);
  const cam = sun.shadow.camera,
    D = 90 + h;
  if (h !== half) {
    half = LOOK.shadowHalf = h;
    texel = (2 * h) / S.map;
    Object.assign(cam, { left: -h, right: h, top: h, bottom: -h, near: 1, far: 2 * D });
    cam.updateProjectionMatrix();
    sun.shadow.bias = (-0.02 / (2 * D)) * (1 + texel * 10);
    sun.shadow.normalBias = 1.4 * texel;
  }
  camera.getWorldDirection(view);
  view.y = 0;
  AIR.uNsShade.value.x = nearShade;
  thinCasters();
  centre.copy(focus).addScaledVector(view, h * S.fwd);
  const x = Math.round(centre.dot(right) / texel) * texel,
    y = Math.round(centre.dot(upv) / texel) * texel,
    z = centre.dot(sunDir);
  sun.target.position.set(0, 0, 0).addScaledVector(right, x).addScaledVector(upv, y).addScaledVector(sunDir, z);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, D);
  sun.updateMatrix();
  sun.matrixWorld.copy(sun.matrix);
  sun.target.updateMatrix();
  sun.target.matrixWorld.copy(sun.target.matrix);
  // ---- the eye: opens under the trees, closes in the field and high above
  const ground = site.groundAtWorld(camera.position.x, camera.position.z),
    up = camera.position.y - ground,
    over = body && site.skins?.length ? Math.min(up, 2) : up,
    maps = site.maps; // over: who stands on a cliff is not looking at the land from above, he is on it
  if (was.distanceToSquared(camera.position) > 400) first = true;
  was.copy(camera.position); // a jump, not a move: the eye and the haze are there at once
  const closed =
    maps && !bare ? maps.closed(camera.position.x, camera.position.z) * (1 - THREE.MathUtils.smoothstep(up, 8, 24)) : 0;
  const k = first || ctx.RENDER ? 1 : 1 - Math.exp(-dt / 0.9);
  LOOK.under += (closed - LOOK.under) * k;
  haze0 += (ground - haze0) * k;
  first = false;
  renderer.toneMappingExposure = THREE.MathUtils.lerp(
    S.expOpen * (S.expUnder / S.expOpen) ** LOOK.under,
    S.expHigh,
    THREE.MathUtils.smoothstep(over, 20, 70),
  );
  // ---- haze: lies on the ground around the camera; darker and greener under the trees, where less light gets into it
  // from above there is hardly any of it: what is left is the blue of the air itself, more the farther away
  const high = THREE.MathUtils.smoothstep(over, 10, 70);
  AIR.uNsShade.value.y = S.under + (S.underHigh - S.under) * high;
  AIR.uNsGrade.value.x = S.con + (S.conHigh - S.con) * high;
  AIR.uNsFog.value.set(S.fogLow * (1 - (1 - S.fogHigh) * high), S.fogFall, haze0, S.fogAll);
  AIR.uNsFogFrom.value.set(S.fogFrom, S.airFrom * high);
  AIR.uNsFogSun.value = S.fogSun;
  AIR.uNsHigh.value = high;
  sun.color.setRGB(1, 0.871, 0.687).lerp(tmp.setRGB(1.16, 0.86, 0.5), high * S.warmHigh);
  AIR.uNsSkyLight.value.set(0.96, 0.98, 1.04).multiplyScalar(S.skyHigh).subScalar(1).multiplyScalar(high);
  AIR.uNsHaze.value
    .setRGB(0.7, 0.83, 0.96)
    .lerp(tmp.setRGB(0.58, 0.76, 1.0), high)
    .multiplyScalar(1 - 0.62 * LOOK.under)
    .lerp(tmp.setRGB(0.29, 0.36, 0.25), 0.75 * LOOK.under);
  AIR.uNsHazeSun.value.setRGB(2.9, 2.2, 1.35).multiplyScalar(1 - 0.58 * LOOK.under);
  sky.position.copy(camera.position);
  // where Design mode folds the crowns away (js/world/forest/design-view.js, the same circle and the same angles) the sun comes down to the ground
  const away = Math.hypot(camera.position.x - focus.x, camera.position.z - focus.z),
    pitch = (Math.atan2(camera.position.y - focus.y, away) * 180) / Math.PI;
  AIR.uNsClear.value.set(
    focus.x,
    focus.z,
    THREE.MathUtils.clamp(dist * 0.24, 9, 60),
    ctx.mode === 'design' && !bare ? THREE.MathUtils.smoothstep(pitch, 14, 26) : 0,
  );
  AO.high = THREE.MathUtils.smoothstep(over, 25, 45);
  shade.follow();
}
const tmp = new THREE.Color();
