// The place 'sea-cliffs' (kind 'shore', made by tools/places/build-sea-cliffs.mjs): a coast with cliffs over deep clear water. js/world/place/index.js
// calls buildShore when the bundle says place.kind 'shore'; nothing of this folder is loaded otherwise.
//   sea.js        the sea, from the cove out to the horizon, and its underside (its waves: js/world/ocean/, after directed-ocean)
//   here          the ground (sand on the beach and under the water, pale stone on the cliffs, the light of the waves on the sea floor), the
//                 land round the place (the sea goes on to the south, the land to the north), the look under water, the sound of the surf
//   site.sea      { level, at(x, z) → the water's still level there or NaN, height(x, z) → the face there now (the waves the GPU draws,
//                 worked out on the CPU), float(x, z, r) → a floating thing's height and tilt }: js/move/swim-page.js asks it
// The weather's wind (AllWeatherJS, js/world/weather-run.js, read from AIR.uNsWind) sets the sea: calm when clear, rough in a storm.
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { onFrame, ORDER } from '../../loop.js';
import { AIR } from '../../render/air.js';
import { patchShader, addShaderHook } from '../../render/hooks.js';
import { quality } from '../../render/quality.js';
import { createEdge, outerLand, treesOutside } from '../edge.js';
import { createSea } from './sea.js';
import { FAIR } from '../weather-look.js';

let here = null,
  hooked = false;

export async function buildShore(site, group) {
  const P = site.bundle.info.place,
    SEA = P.sea.level,
    t0 = performance.now();
  site.start = P.start;
  if (P.spots) import('../../ui/spawn-spots.js').then((W) => W.registerSpawnSpots(site.name, P.spots)); // the warp list: the beach, the ledges, the water
  for (const m of [ctx.terrainMesh.userData.plainMat, ctx.terrainMesh.userData.imgMat]) if (m) shoreGround(m, SEA);
  const sea = createSea(site, SEA, quality.tier, ctx.renderer);
  sea.setWeather(windNow(), true);
  group.add(sea.mesh);
  const box = { sea };
  site.sea = {
    level: SEA,
    at: (x, z) => (site.groundAtWorld(x, z) < SEA - 0.05 ? SEA : NaN), // the open sea: wherever the ground lies under it
    height: (x, z) => SEA + box.sea.height(x, z),
    // a thing of radius r floating at x, z: the mean of the face round it, and its tilt (rise per metre along x and along z)
    float: (x, z, r = 0.5) => {
      const h = box.sea.height,
        e = h(x + r, z),
        w = h(x - r, z),
        n = h(x, z - r),
        s = h(x, z + r);
      return { y: SEA + (e + w + n + s) / 4, slopeX: (e - w) / (2 * r), slopeZ: (s - n) / (2 * r) };
    },
    get hs() {
      return box.sea.hs;
    },
  };
  // beyond the edge: the land goes on to the north, the sea to the south (under it the ground falls away, out of sight)
  const base = outerLand(site.bounds, site.bundle.parkHeight),
    seaward = (x, z) => smooth(15, 90, z - (34 + 14 * Math.sin(x / 260))),
    land = {
      ...base,
      height: (x, z) => {
        const h = base.height(x, z),
          d = base.outside(x, z);
        return d <= 0 ? h : h + (SEA - 34 - h) * seaward(x, z) * smooth(0, 40, d);
      },
    };
  site.outer = {
    land,
    trees: (plan, B) => treesOutside(plan, B, land).filter((t) => land.height(t.x, t.z) > SEA + 1.5),
    edge: (forest, B) => createEdge(forest, B, land),
  };
  const C = ctx.camera;
  if (C.far < 9000) {
    C.userData.far = C.far;
    C.far = 9000;
    C.updateProjectionMatrix();
  } // the sea goes on to the horizon
  here?.sound.stop();
  here = { site, box, group, sound: surf(site, SEA), under: 0, ms: performance.now() - t0 };
  ctx.place = { sound: here.sound.play, shore: here };
  hook();
}
// the wind of the weather (m/s, AllWeatherJS): js/world/weather-run.js lays it on AIR.uNsWind as times the fair weather's 4.6 m/s
const windNow = () => (Math.hypot(AIR.uNsWind.value.x, AIR.uNsWind.value.z) / Math.hypot(1, 0.35)) * FAIR.speed;
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// The ground of the coast (js/world/ground-look.js), a hook after its own: sand on the beach and on the sea floor, wet near the water line, the
// light the water leaves the floor (less red the deeper), the bright lines the waves throw on it (on phones none), the cliffs a pale grey stone.
const GROUND = /* glsl */ `
  { float sy = vGround.y - uShoreSea, d = max( - sy, 0.0 ), beachy = smoothstep( 0.2, 0.5, gLie.b );
    // sand: the beach, and the sea floor where it is not rock
    float sand = ( 1.0 - smoothstep( 2.4, 3.6, sy + ( rough - 0.5 ) * 0.9 ) ) * ( 1.0 - cliff ) * max( beachy, 1.0 - smoothstep( -0.4, 0.1, sy ) );
    vec3 grain = vec3( 0.50, 0.42, 0.29 ) * ( 0.78 + 0.32 * n3 + 0.22 * n4 ) * mix( vec3( 1.0 ), vec3( 0.9, 0.95, 1.05 ), n2 );
    grain *= mix( 1.0, 0.6, 1.0 - smoothstep( -0.15, 0.55, sy + ( n4 - 0.5 ) * 0.15 ) );   // wet, near and under the water line
    diffuseColor.rgb = mix( diffuseColor.rgb, grain, sand );
    // rock just over the water that is no beach (the shelf, boulders): dark and wet, green where the waves reach
    float low = ( 1.0 - beachy ) * ( 1.0 - cliff ) * step( -0.25, sy ) * ( 1.0 - smoothstep( 2.2, 3.2, sy ) );
    vec3 wetRock = mix( vec3( 0.07, 0.068, 0.062 ), vec3( 0.16, 0.15, 0.13 ), n3 * 0.7 + n4 * 0.3 );
    wetRock = mix( wetRock, vec3( 0.05, 0.08, 0.03 ), ( 1.0 - smoothstep( 0.1, 0.7, sy ) ) * 0.8 );
    diffuseColor.rgb = mix( diffuseColor.rgb, wetRock, low );
    // the cliffs: grey stone in beds, cracked by joints, streaked by rain; black and then green where the sea reaches it
    if ( cliff > 0.01 ) {
      vec2 tg = normalize( vec2( gG.z, - gG.x ) + 1e-4 ); float along = dot( vGround.xz, tg );
      float bed = vGround.y / 2.6 + gV( vec2( along * 0.05, vGround.y * 0.02 ) ) * 0.8, bf = fract( bed );
      vec3 stone = mix( vec3( 0.2, 0.19, 0.175 ), vec3( 0.4, 0.375, 0.335 ), gH( vec2( floor( bed ), 7.0 ) ) ) * ( 0.7 + 0.55 * gV( vec2( along, vGround.y ) * 0.025 + 3.0 ) );
      stone *= 0.8 + 0.32 * gV( vec2( along * 0.7, vGround.y * 0.7 ) );
      stone *= 1.0 - 0.55 * ( 1.0 - smoothstep( 0.0, 0.09, bf ) ) - 0.2 * smoothstep( 0.75, 1.0, bf );   // the beds: a dark line under each, a shadow over it
      float jt = abs( fract( along / 5.1 + gV( vec2( along * 0.07, vGround.y * 0.11 ) ) * 1.5 ) - 0.5 );
      stone *= 1.0 - 0.5 * smoothstep( 0.47, 0.497, jt ) * smoothstep( 0.35, 0.6, gV( vec2( along * 0.23, vGround.y * 0.09 ) + 11.0 ) );   // joints, here and there
      float run = gV( vec2( along * 0.9, vGround.y * 0.035 ) ), rust = gV( vec2( along * 0.31, vGround.y * 0.02 ) + 21.0 );
      stone *= 0.78 + 0.4 * run;   // what the rain left running down it
      stone = mix( stone, stone * vec3( 1.25, 0.95, 0.68 ), smoothstep( 0.55, 0.85, rust ) * 0.6 );   // and iron in some beds
      float spl = 1.0 - smoothstep( 1.4, 3.4, sy + ( gV( vec2( along * 0.3, 1.0 ) ) - 0.5 ) * 1.4 );
      stone = mix( stone, vec3( 0.05, 0.05, 0.045 ), spl * 0.85 * step( -0.4, sy ) );
      stone = mix( stone, vec3( 0.05, 0.08, 0.03 ), ( 1.0 - smoothstep( 0.1, 0.8, sy ) ) * step( -0.6, sy ) * 0.8 );
      diffuseColor.rgb = mix( diffuseColor.rgb, stone, cliff );
    }
    if ( sy < 0.0 ) {
      float weed = smoothstep( 0.55, 0.75, gV( gP * 0.21 + 5.0 ) * 0.7 + n3 * 0.3 ) * ( 1.0 - sand * 0.6 ) * smoothstep( 1.0, 3.0, d );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.06, 0.09, 0.03 ), weed * 0.7 );
      if ( uShoreCaustics > 0.5 ) {
        vec2 cp = vGround.xz * 0.6; float t = uNsTime;
        float a = gV( cp * 1.3 + vec2( t * 0.31, t * 0.17 ) ), b = gV( cp * 1.6 - vec2( t * 0.23, - t * 0.29 ) + 9.0 );
        float c = pow( 1.0 - abs( a - b ), 14.0 ) + 0.5 * pow( 1.0 - abs( gV( cp * 2.9 + vec2( - t * 0.4, t * 0.33 ) ) - gV( cp * 3.3 + vec2( t * 0.37, t * 0.21 ) + 4.0 ) ), 18.0 );
        diffuseColor.rgb *= 1.0 + 1.6 * c * exp( - d / 9.0 ) * smoothstep( 0.0, 0.4, d );
      }
      diffuseColor.rgb *= exp( - d * vec3( 0.34, 0.075, 0.04 ) );
    }
  }`;
function shoreGround(m, SEA) {
  return addShaderHook(
    m,
    'shore-ground-v3',
    (sh) => {
      sh.uniforms.uShoreSea = { value: SEA };
      sh.uniforms.uShoreCaustics = CAUSTICS;
      for (const [a, b] of [
        // a steep bank is what the map says AND what the ground's own triangles say: the narrow ledges and paths stay flat ground
        [
          'cliff = smoothstep( 0.09, 0.26, gBrim.g + ( rough - 0.5 ) * 0.10 );',
          'cliff = smoothstep( 0.09, 0.26, gBrim.g + ( rough - 0.5 ) * 0.10 ) * ( 1.0 - smoothstep( 0.62, 0.86, normalize( vGeo ).y ) );',
        ],
        ['diffuseColor.rgb *= mix( 1.0, gAo,', GROUND + '\n  diffuseColor.rgb *= mix( 1.0, gAo,'],
        ['uniform sampler2DArray uFloorA', 'uniform float uShoreSea, uShoreCaustics; uniform sampler2DArray uFloorA'],
      ]) {
        sh.fragmentShader = patchShader(sh.fragmentShader, [a, b]);
      }
    },
    { order: 6 },
  );
}
const CAUSTICS = { value: quality.tier === 'low' ? 0 : 1 };

// The surf: assets/sound/surf.ogg (tools/assets/surf.py), loud by the water and fainter up on the cliffs; under water assets/sound/under.ogg
const kept = new Map(),
  load = (I, name) => {
    if (!kept.has(name))
      kept.set(
        name,
        fetch(`./assets/sound/${name}.ogg`)
          .then((r) => r.arrayBuffer())
          .then((b) => I.ac.decodeAudioData(b))
          .catch((e) => {
            console.warn(`sound ${name}: ${e.message}`);
            return null;
          }),
      );
    return kept.get(name);
  };
function surf(site, SEA) {
  let on = null;
  const play = (I, camera, facing, quiet) => {
    if (on?.I !== I) {
      stop();
      const me = (on = { I, g: I.gain(0), u: I.gain(0), cut: I.filter('lowpass', 9000, 0.4), loops: [] });
      me.g.connect(me.cut).connect(I.dry);
      me.u.connect(I.dry);
      for (const [name, g] of [
        ['surf', me.g],
        ['under', me.u],
      ])
        load(I, name).then((b) => {
          if (!b || on !== me) return;
          const s = I.ac.createBufferSource();
          s.buffer = b;
          s.loop = true;
          s.connect(g);
          s.start(0, Math.random() * b.duration);
          me.loops.push(s);
        });
    }
    const t = I.ac.currentTime,
      c = camera.position,
      under = here?.under ?? 0,
      up = Math.max(0, c.y - SEA),
      shore = Math.min(1, Math.max(0, 1.2 - (shoreDistance(site, c.x, c.z, SEA) - 4) / 70)),
      v = quiet ? 0 : (0.22 + 0.5 * shore) / (1 + up / 45);
    on.g.gain.setTargetAtTime(v * (1 - under), t, 0.4);
    on.cut.frequency.setTargetAtTime(1400 + (9000 * shore) / (1 + up / 30), t, 0.5);
    on.u.gain.setTargetAtTime(quiet ? 0 : 0.6 * under, t, 0.25);
  };
  const stop = () => {
    if (!on) return;
    for (const s of on.loops)
      try {
        s.stop();
      } catch {
        /* never started */
      }
    on.g.disconnect();
    on.u.disconnect();
    on = null;
  };
  return { play, stop };
}
// metres to where the sea meets rock or sand, looked for on a few rings round the point (a guess that is enough for a sound)
function shoreDistance(site, x, z, SEA) {
  const wet = site.groundAtWorld(x, z) < SEA;
  for (const r of [3, 8, 16, 30, 50, 80, 120])
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      if (site.groundAtWorld(x + Math.cos(a) * r, z + Math.sin(a) * r) < SEA !== wet) return r;
    }
  return 200;
}

// ---- every frame: the waves move; with the eye under the water, the air is water: blue-green, and one sees some twenty metres
const HAZE = new THREE.Color(),
  HAZE_SUN = new THREE.Color(),
  DEEP = new THREE.Color(0.006, 0.05, 0.068),
  TOP = new THREE.Color(0.02, 0.13, 0.15);
function hook() {
  if (hooked) return;
  hooked = true;
  quality.onChange((q) => {
    CAUSTICS.value = q.tier === 'low' ? 0 : 1;
    if (!here) return;
    // another tier: another spectrum (two cascades of 64 on a phone); the sea is made again in the weather it had
    const B = here.box,
      old = B.sea;
    B.sea = createSea(here.site, here.site.sea.level, q.tier, ctx.renderer);
    B.sea.setWeather(Number.isFinite(old.wind) ? old.wind : windNow(), true);
    here.group.remove(old.mesh);
    here.group.add(B.sea.mesh);
    old.dispose();
  });
  onFrame(
    'shore',
    () => {
      if (!here) return;
      if (ctx.site !== here.site) {
        here.sound.stop();
        here.box.sea.dispose(); // its render targets are no part of the scene
        here = null;
        if (ctx.place?.shore) ctx.place = null;
        ctx.camera.far = ctx.camera.userData.far || 4000;
        ctx.camera.updateProjectionMatrix();
        return;
      }
      const S = here.box.sea;
      S.setWeather(windNow());
      S.frame(ctx.sun, ctx.camera);
      // the eye under the face? (high over the sea the CPU need not work the waves out at all)
      const c = ctx.camera.position,
        face = c.y > here.site.sea.level + 1 + S.hs ? NaN : here.site.sea.at(c.x, c.z),
        depth = Number.isNaN(face) ? -1 : here.site.sea.height(c.x, c.z) - c.y;
      here.under = depth > 0.02 ? 1 : 0;
      if (!here.under) return;
      // as js/render/air.js reads them: a thick haze everywhere, the same in every colour (no blue of far air), lighter toward the sun
      const k = Math.min(1, depth / 30);
      HAZE.copy(TOP).lerp(DEEP, k);
      HAZE_SUN.copy(HAZE).multiplyScalar(2.6 - 1.2 * k);
      AIR.uNsFog.value.set(0.075, 0, c.y, 0);
      AIR.uNsFogFrom.value.set(0, 1e6);
      AIR.uNsFogSun.value = 0.8;
      AIR.uNsHaze.value.copy(HAZE);
      AIR.uNsHazeSun.value.copy(HAZE_SUN);
    },
    ORDER.last + 2,
  );
}
