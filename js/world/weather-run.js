// The weather itself, fetched the first time something other than fair is chosen (js/world/weather.js has the row).
// AllWeatherJS (vendor/allweatherjs, MIT, Max Liebscher) runs it: its simulation moves the clouds, the wind, the rain and snow
// and the lightning from one weather to the next over a few seconds; its precipitation draws drops, flakes, rings and splashes
// in a moving box around the camera; its lightning draws the bolt; its sound plays rain, wind and thunder (Move mode only,
// through the game's own sound switch). The look of the app (sun, sky light, haze, the clouds of the sky dome) is turned
// here every frame, after the look and the places have set theirs: js/world/weather-look.js says by how much.
//
// Not used from it: its volumetric cloud sky (needs three.js r185 and WebGPU-era node materials, and costs too much on a phone)
// and its own sun clock (the shade of the forest is baked for one sun: js/render/look.js). Roofs: rain and snow stop on what
// one can stand on above the ground (decks, platforms, the wind tunnel's room) and on the tunnel's hood; under closed crowns
// half of it is caught by the leaves. Snow does not settle on the ground.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { AIR } from '../render/air.js';
import { LOOK } from '../render/look.js';
import { AO } from '../render/post/ao.js';
import { touchDevice } from '../render/quality.js';
import { sound } from '../audio.js';
import { createWeather } from '../../vendor/allweatherjs/weather.js';
import { createPrecipitation } from '../../vendor/allweatherjs/precipitation.js';
import { createLightning } from '../../vendor/allweatherjs/lightning.js';
import { lookOf } from './weather-look.js';
import { makeRoofs } from './weather-roofs.js';

export const W = {
  name: 'fair',
  sim: null, // AllWeatherJS's weather
  drops: null, // its rain and snow
  bolt: null, // its lightning
  audio: null, // its sound, once there is sound
  look: lookOf({}),
  stats: null, // the drops' last count (for the test)
};
const phone = touchDevice();
let started = false,
  base = null; // the sun's strength before any weather

// ---------------------------------------------------------------- the ground and the roofs, as AllWeatherJS asks for them
const groundAt = (x, z) => {
  const g = ctx.site?.groundAtWorld?.(x, z);
  return Number.isFinite(g) ? g : 0;
};
const ROOFS = makeRoofs(() => (ctx.mover?.on && ctx.mover.world) || null, groundAt),
  roofAt = ROOFS.roofAt;
W.roofAt = roofAt;
W.roofsFound = () => ROOFS.found;

// ---------------------------------------------------------------- start, and change
export function setWeather(name) {
  W.name = name;
  if (!W.sim) {
    W.sim = createWeather({
      preset: name,
      hour: 16.5,
      seed: 2026,
      direction: 235, // with the sun of the look, from the south-west
      transition: 3,
      timeScale: 0,
      onLightning: (f) => thunder(f),
    });
    W.sim.update(0);
  } else W.sim.set(name);
  start();
}
function start() {
  if (started) return;
  started = true;
  onFrame('weather', frame, ORDER.last + 2); // after the look (last) and the places (last + 1)
}
function build() {
  const { scene } = ctx;
  // more of it, closer to the eye, longer streaks than AllWeatherJS's wide valley shot: a game is seen from a few metres behind him
  W.drops = createPrecipitation({
    scene,
    quality: phone ? 'low' : 'high',
    seed: 104,
    groundAt,
    roofAt,
    rainDensity: phone ? 1.6 : 2,
    snowDensity: phone ? 3 : 4,
    volume: phone ? { radius: 9, above: 7, below: 4 } : { radius: 13, above: 9, below: 5 },
    exposure: 0.028,
  });
  W.drops.group.name = 'weather: rain and snow';
  for (const m of W.drops.group.children)
    if (/rain|snow/.test(m.name)) m.material.color.setScalar(/rain/.test(m.name) ? 1.7 : 1.35); // seen against a dark wood
  W.bolt = createLightning({ scene, seed: 2026, groundAt });
}

// ---------------------------------------------------------------- the sound: in Move mode, through the game's switch
let asked = false,
  heard = 0;
function hear(s, dt) {
  const I = sound.instrument;
  if (!I || I.ac.state !== 'running') return;
  if (!W.audio && !asked) {
    asked = true;
    import('../../vendor/allweatherjs/sound.js')
      .then(({ createWeatherSound }) => {
        W.audio = createWeatherSound(I.ac, { seed: 104, volume: phone ? 0.45 : 0.55, destination: I.out });
        return W.audio.play(patch(s));
      })
      .catch((e) => {
        W.audio = null;
        console.warn('no weather sound: ' + e.message);
      });
    return;
  }
  if (!W.audio) return;
  heard += dt;
  if (heard < 0.1) return;
  heard = 0;
  W.audio.update(patch(s));
}
const patch = (s) => ({
  rain: s.rain * (1 - 0.35 * LOOK.under),
  snow: s.snow,
  wind: THREE.MathUtils.clamp((s.speed - 4.6) / 12, 0, 1), // the wind of fair weather is already in the game's own sound
  storm: s.storm,
  shelter: shelter(),
  season: s.snow > 0.3 ? 'winter' : 'summer',
});
const shelter = () => {
  const c = ctx.camera.position;
  return roofAt(c.x, c.z) > c.y ? 0.9 : 0.35 * LOOK.under;
};
const eye = new THREE.Vector3(),
  right = new THREE.Vector3();
function thunder(f) {
  if (!W.audio) return;
  ctx.camera.getWorldPosition(eye);
  right.setFromMatrixColumn(ctx.camera.matrixWorld, 0);
  W.audio.lightning(f, eye, right);
}

// ---------------------------------------------------------------- every frame
const grey = new THREE.Color(),
  tint = new THREE.Color();
let wasSite = null,
  aoBase = 1,
  aoSet = NaN;
function frame(dt) {
  const { camera, sun, renderer } = ctx;
  if (!W.sim || !camera || !sun || !LOOK.ready) return;
  if (!W.drops) build();
  if (ctx.site !== wasSite) {
    wasSite = ctx.site;
    ROOFS.clear();
  }
  const run = ctx.mover?.paused ? 0 : dt;
  camera.getWorldPosition(eye);
  const s = W.sim.update(Math.min(run, 0.1), eye),
    L = lookOf(s, W.look);
  // rain and snow, a part of it caught by closed crowns overhead, and less of it in front of the lens high up
  const high = AIR.uNsHigh.value, // 1 = the camera far above the ground (the design screen): the land stays to be seen
    caught = (1 - 0.5 * LOOK.under) * (1 - 0.85 * high),
    rain = s.rain,
    snow = s.snow;
  s.rain *= caught;
  s.snow *= (1 - 0.3 * LOOK.under) * (1 - 0.85 * high);
  W.stats = W.drops.update(camera, s, Math.min(run, 0.1));
  s.rain = rain;
  s.snow = snow;
  W.bolt.update(camera, s);
  hear(s, dt);
  // ---- the look, turned: the sun, the light of the sky, the eye
  base ??= sun.intensity;
  sun.intensity = base * L.sun;
  const sk = AIR.uNsSkyLight.value;
  sk.set((1 + sk.x) * L.sky - 1, (1 + sk.y) * L.sky - 1, (1 + sk.z) * L.sky - 1);
  renderer.toneMappingExposure *= L.exposure;
  // ---- the air: thicker, a fog that stands in the valley, grey, no glow towards the sun under clouds
  const F = AIR.uNsFog.value;
  F.x += L.fogLow;
  F.y *= 1 - 0.93 * L.fogFall;
  F.w += L.hazeAll * (1 - 0.75 * high);
  AIR.uNsFogFrom.value.x *= L.clearFrom;
  AIR.uNsFogFrom.value.y *= L.clearFrom;
  grey.setRGB(0.93, 0.96, 1.0).multiplyScalar(L.greyLevel * (1 - 0.55 * LOOK.under));
  AIR.uNsHaze.value.lerp(grey, L.grey);
  AIR.uNsHazeSun.value.lerp(tint.copy(grey).multiplyScalar(1.1), L.grey);
  AIR.uNsCloud.value.set(L.cover, L.dark, L.flash, 0);
  AIR.uNsWind.value.set(1, 0, 0.35).multiplyScalar(L.wind);
  if (AO.power !== aoSet) aoBase = AO.power; // somebody else set it (the look, the squirrel): that is the base
  AO.power = aoSet = aoBase * (1 - 0.75 * L.fogFall); // the dark in corners is lost in a fog
}
