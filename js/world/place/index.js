// A place this repository made itself (sites/places.json, tools/places/): what it has besides the files every place has.
// js/world/site.js calls buildPlace when the bundle says `place`; nothing of this folder is loaded otherwise.
//   site.skins     [the rock], for the rules (js/move/skin.js, js/move/world.js)
//   site.outer     the mountains round it, in place of js/world/edge.js
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { onFrame, ORDER } from '../../loop.js';
import { Skin, openSkin } from '../../move/skin.js';
import { AIR } from '../../render/air.js';
import { LOOK } from '../../render/look.js';
import { quality } from '../../render/quality.js';
import { PLACE_AIR } from './air.js';
import { buildRock, loadRock, placeGround } from './rock.js';
import { createTufts } from './tufts.js';
import { createBirds, createFall, fallSound } from './fall.js';
import { createOutside, outsideLand, placeTrees } from './outside.js';

const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return new Uint8Array(await r.arrayBuffer());
};
let here = null,
  pictures = null,
  hooked = false;
const rest = () => new Promise((r) => setTimeout(r)); // lets the loading line move

export async function buildPlace(site, group) {
  if (site.bundle.info.place.kind === 'rainforest')
    return (await import('../rainforest/index.js')).buildRainforest(site, group);
  if (site.bundle.info.place.kind === 'real') return (await import('../real/index.js')).buildReal(site, group); // measured: js/world/real/
  if (site.bundle.info.place.kind === 'shore') return (await import('../shore/index.js')).buildShore(site, group); // the sea cliffs
  const P = site.bundle.info.place,
    base = site.bundle.base,
    t0 = performance.now(),
    [rockFile, farFile] = await Promise.all([
      get(base + P.rock.file),
      get(base + P.far.file),
      (pictures ??= loadRock().catch((e) => {
        pictures = null;
        throw e;
      })),
    ]),
    data = await openSkin(rockFile);
  await rest();
  const skin = new Skin(data);
  site.skins = [skin];
  site.start = P.start;
  site.rockSpots = rockSpots(site, skin);
  await rest();
  for (const m of [ctx.terrainMesh.userData.plainMat, ctx.terrainMesh.userData.imgMat]) if (m) placeGround(m);
  const rock = buildRock(data, skin, quality.tier),
    tufts = createTufts(skin, quality.tier),
    land = await outsideLand(site, farFile, P.far);
  group.add(
    rock.group,
    tufts.mesh,
    createFall(P.fall),
    createBirds([
      [112, 122, -34, 34, 9],
      [66, 96, -70, 26, 5],
      [-120, 104, -96, 30, 6],
    ]),
  );
  site.outer = {
    land,
    trees: (plan, B) => placeTrees(plan, B, land),
    edge: (forest, B) => createOutside(forest, B, land, LOOK.sunDir),
  };
  const C = ctx.camera;
  if (C.far < 9000) {
    C.userData.far = C.far;
    C.far = 9000;
    C.updateProjectionMatrix();
  } // the ranges go on for six kilometres
  here?.hush();
  const water = fallSound(P.fall);
  here = { site, rock, tufts, sound: water.play, hush: water.stop, ms: performance.now() - t0 };
  ctx.place = here;
  hook();
}
// where rock stands on the ground, a point every 3 m: a course is laid round it as round trunks (js/design/parkour-edit.js)
function rockSpots(site, skin) {
  const out = [],
    B = site.bounds;
  for (let x = B.x0 + 2; x < B.x1; x += 3)
    for (let z = B.z0 + 2; z < B.z1; z += 3) {
      const g = site.groundAtWorld(x, z);
      if (skin.near(x, g + 1, z, 1) && (skin.solid(x, g + 0.9, z) || skin.solid(x, g + 3, z))) out.push({ x, z });
    }
  return out;
}
function hook() {
  if (hooked) return;
  hooked = true;
  quality.onChange((q) => {
    here?.rock.setTier(q.tier);
    here?.tufts.setTier(q.tier);
  });
  // after the look's own air: larger distances than in the woods, so the far is paler and bluer, and the light in the haze is cool
  onFrame(
    'place',
    () => {
      if (!here) return;
      if (ctx.site !== here.site) {
        here.hush();
        here = ctx.place = null;
        ctx.camera.far = ctx.camera.userData.far || 4000;
        ctx.camera.updateProjectionMatrix();
        return;
      }
      AIR.uNsFog.value.set(A.low, A.fall, A.floor, A.all);
      AIR.uNsHaze.value.lerp(BLUE, A.share * (1 - LOOK.under));
      here.rock.update(ctx.camera.position);
      here.tufts.update(ctx.camera.position, ctx.SHOT);
    },
    ORDER.last + 1,
  );
}
const A = PLACE_AIR,
  BLUE = new THREE.Color(...A.blue);
