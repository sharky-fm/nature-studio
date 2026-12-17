// A real place, measured (tools/places/real/): the ground in tiles of every fineness with the aerial photo on them, its buildings,
// its waterfalls, the warp spots of bundle.json, the credit of whoever measured it. js/world/place/index.js hands a bundle whose
// place.kind is 'real' to buildReal; nothing of this folder is loaded otherwise.
//
//   site.groundAtWorld(x, z)     from the sharpest tile held there (js/world/real/heights.js); the place's own 8 m grid before any came
//   site.real                    { ground, terrain, village, fixtures, falls, river, ready(x, z) }
//   site.outer                   no mountains are made up round it: the data reaches as far as it reaches (a ring of coarse tiles
//                                round the box, if the place has one: index.json box; the box itself is index.json inner)
//   ctx.place                    { site, sound(...) } for js/audio.js
//
//   ?realq=low|med|high          the tiles' fineness, else the quality tier (js/render/quality.js)
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { onFrame, ORDER } from '../../loop.js';
import { AIR } from '../../render/air.js';
import { LOOK } from '../../render/look.js';
import { quality } from '../../render/quality.js';
import { Q } from '../../ui/flags.js';
import { loadRock } from '../place/rock.js';
import { registerSpawnSpots } from '../../ui/spawn-spots.js';
import { RealGround } from './heights.js';
import { RealTerrain } from './tiles.js';
import { buildVillage } from './village.js';
import { createFalls } from './falls.js';
import { loadPaths } from './paths.js';
import { createRiver } from './river.js';
import { loadFixtures, buildFixtures } from './fixtures.js';

const getJSON = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return r.json();
};
let here = null,
  hooked = false,
  rock = null;
// the air of a deep alpine valley on a clear day: little haze on the floor, the far peaks just bluer
export const REAL_AIR = { low: 0.00012, fall: 0.0009, floor: 0, all: 0.000016, blue: [0.62, 0.78, 1.05], share: 0.4 };

export async function buildReal(site, group) {
  const P = site.bundle.info.place,
    base = site.bundle.base,
    t0 = performance.now(),
    [index, doc, riv, fix] = await Promise.all([
      getJSON(base + P.tiles.file),
      P.village ? getJSON(base + P.village.file) : null,
      P.river ? getJSON(base + P.river.file).catch(() => null) : null,
      loadFixtures(base, P).catch((e) => (console.warn('fixtures:', e.message), null)), // bridges, fences, lamps ... (js/world/real/fixtures.js)
      (rock ??= loadRock().catch((e) => {
        rock = null;
        throw e;
      })),
    ]);
  const coarse = (x, z) => site.bundle.height(x, z),
    ground = new RealGround(index, coarse),
    tier = Q.get('realq') || quality.tier,
    terrain = new RealTerrain({ url: base, index, ground, tier });
  group.add(terrain.group);
  // the athlete, the design tools and the camera stand on the real ground
  const flat = site.groundAtWorld;
  site.groundAtWorld = (x, z) => ground.height(x, z);
  site.terrainH = (x, y) => ground.height(x, -y);
  site.coarseGround = flat;
  if (ctx.terrainMesh) ctx.terrainMesh.visible = false; // the coarse ground of park.json stays for rays only (design clicks)
  // the spot one starts at: its ground first, so that he does not stand on the coarse grid and sink a metre when the tile comes
  const S = P.start;
  await Promise.race([terrain.ready(S.x, S.z, true), new Promise((r) => setTimeout(r, 8000))]);
  const village = doc ? buildVillage(doc, { tier }) : null;
  if (village) group.add(village.group);
  const fixtures = fix ? buildFixtures(fix, { tier }) : null;
  if (fixtures) group.add(fixtures.group);
  // what the place puts up itself (js/move/world.js): its houses, solid on foot; the decks and railings of its bridges, its fences
  site.extra = {
    solids: [...(village ? village.solids() : []), ...(fixtures?.solids || [])],
    swings: [],
    climbs: [],
    surfs: [],
    zips: [],
  };
  const paths = await loadPaths(site.name); // the trails, where this machine has them (a private file: js/world/real/paths.js)
  if (paths) {
    group.add(paths.group);
    site.extra.solids.push(...paths.solids()); // the bridges: one walks over the creek on them
    // nothing grows on a trail: the forest floor asks maps.at (js/world/forest-floor.js look), a trail answers 'built'
    const M = site.maps;
    if (M?.at && !M.at.paths) {
      const at = M.at.bind(M);
      M.at = (x, z, o) => {
        const c = at(x, z, o);
        if (paths.on(x, z)) c.built = true;
        return c;
      };
      M.at.paths = true;
    }
  }
  const falls = (P.falls || []).map((F) => createFalls(F));
  for (const f of falls) group.add(f.group);
  const river = riv ? createRiver(riv) : null; // js/world/real/river.js: the water down the valley, and its sound
  if (river) group.add(river.group);
  site.start = {
    x: S.x,
    z: S.z,
    look: [S.x + Math.sin(S.yaw) * 9, ground.height(S.x, S.z) + 3.5, S.z + Math.cos(S.yaw) * 9],
  }; // js/ui/mode.js: the camera stands as far behind
  registerSpawnSpots(
    site.name,
    P.spots.map((s) => ({ id: s.id, label: s.label, sub: s.sub, x: s.x, z: s.z, yaw: s.yaw, yOffset: 0.3 })),
  );
  // the forest: its trees that are not measured crowns stand on the place's 8 m ground, not on park.json's 16 m one
  const land = {
    outside: (x, z) => {
      const B = site.bounds;
      return Math.hypot(Math.max(B.x0 - x, 0, x - B.x1), Math.max(B.z0 - z, 0, z - B.z1));
    },
    height: (x, z) => ground.height(x, z),
    slope: () => 0,
    wooded: () => false,
  };
  site.outer = {
    land,
    trees: (plan) => {
      for (const t of plan.trees) if (t.kind !== 'crown') t.y = site.bundle.height(t.x, t.z);
      // a phone: one tree in two away from the village (the photo shows the wood from afar anyway)
      if (quality.tier === 'low')
        plan.trees = plan.trees.filter((t, i) => i % 2 === 0 || Math.hypot(t.x - S.x, t.z - S.z) < 400);
      return [];
    },
    edge: () => ({ group: new THREE.Group(), land, follow() {}, dispose() {} }),
  };
  site.real = {
    ground,
    terrain,
    village,
    fixtures,
    falls,
    river,
    paths,
    index,
    ready: (x, z) => terrain.ready(x, z),
    credit: P.credit,
  };
  const C = ctx.camera;
  if (C.far < 30000) {
    C.userData.far ??= C.far;
    C.userData.near ??= C.near;
    C.far = 30000;
    C.near = 0.25;
    C.updateProjectionMatrix();
  } // the valley is 11 km long and the peaks over it 3 km high
  here?.hush();
  here = {
    site,
    terrain,
    falls,
    village,
    fixtures,
    paths,
    river,
    hush: () => {
      falls.forEach((f) => f.stop());
      river?.stop();
    },
    sound: (I, camera, facing, quiet) => {
      falls.forEach((f) => f.sound(I, camera, facing, quiet));
      river?.sound(I, camera, facing, quiet);
    },
    ms: performance.now() - t0,
  };
  ctx.place = here;
  credit(paths ? `${P.credit}; ${paths.credit}` : P.credit, P.data);
  hook();
}

// the credit, small at the foot of the picture, while the place is open (swisstopo's terms ask for it)
function credit(text, data) {
  let el = document.getElementById('realCredit');
  if (!el) {
    el = document.createElement('div');
    el.id = 'realCredit';
    el.style.cssText =
      'position:fixed;right:8px;bottom:4px;z-index:5;font:11px/1.3 system-ui,sans-serif;color:rgba(255,255,255,0.8);text-shadow:0 1px 2px rgba(0,0,0,0.7);pointer-events:none';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.title = (data || []).join('; ');
  el.hidden = false;
}

function hook() {
  if (hooked) return;
  hooked = true;
  quality.onChange((q) => {
    if (here && !Q.get('realq')) here.terrain.setTier(q.tier);
  });
  onFrame(
    'real-place',
    () => {
      if (!here) return;
      if (ctx.site !== here.site) {
        here.hush();
        here.terrain.dispose();
        here.village?.dispose();
        here.paths?.dispose();
        here.fixtures?.dispose();
        for (const f of here.falls) f.dispose();
        here.river?.dispose();
        if (ctx.place === here) ctx.place = null;
        here = null;
        const C = ctx.camera;
        C.far = C.userData.far || 4000;
        C.near = C.userData.near || 0.2;
        C.updateProjectionMatrix();
        const el = document.getElementById('realCredit');
        if (el) el.hidden = true;
        return;
      }
      here.terrain.update(ctx.camera);
      here.village?.update(ctx.camera); // the balconies, flower boxes and roof edges near the eye
      here.fixtures?.update(ctx.camera); // the lamps, benches, fences near the eye
      // how deep the river stands over the ground, for what grows (no grass in it): once the place's maps are there
      if (here.river && !here.brim && here.site.maps?.setBrim) {
        here.brim = true;
        const g = here.site.bundle.info.grids.fine,
          G = here.site.groundAtWorld;
        here.site.maps.setBrim((c, r) => {
          const x = g.x0 + c * g.step,
            z = g.z0 + r * g.step,
            h = here.river.near(x, z, 60);
          return h.i < 0 ? -1 : h.d < 0 ? h.y - G(x, z) : -1;
        });
      }
      const A = REAL_AIR;
      AIR.uNsFog.value.set(A.low, A.fall, A.floor, A.all);
      AIR.uNsHaze.value.lerp(BLUE.setRGB(...A.blue), A.share * (1 - LOOK.under));
    },
    ORDER.last + 1,
  );
}
const BLUE = new THREE.Color();
