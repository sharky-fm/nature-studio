// The animals that live round the player, fetched the first time the Wildlife row (js/world/wildlife.js) is not Off. The rules are
// js/wildlife/living.js (animaJS's wildlife simulation), the picture js/wildlife/look.js (its wildlife layer); this file is the only one
// that knows the app: it reads the open place as their world, steps them once a frame in Play and draws them, and loads the animals'
// models (assets/animals/, animaJS, MIT) one pack after the other, a little after the place has opened.
//
// The place as their world: the ground class of its bundle (forest floor, open ground, brush, building, water, road; sites/<x>/bundle.json
// "ground") says the habitat at every spot, its water mask (and a pond's or a creek's sheet, js/world/water.js, or the sea of a coast,
// js/world/shore/) where the water is and how deep; the trunks of the forest (ctx.forest) give the birds their branches and keep
// everybody out of the trunks; rock of a made-up place (site.skins) is solid. Steep open ground in the mountains (ALPINE) is for the
// chamois and the marmots; the rain forest gets its insects only. The weather of js/world/weather.js says who is out (rain brings the
// snails and worms, snow is winter: nearly nothing).
//
//   WILD    { amount, living, look, models, loading, stats, site }: what runs now (for a look in the console and for the tests)
// In the design screen nothing is stepped or drawn. Nothing here blocks the player: the animals are only drawn, never hit.
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { flag } from '../ui/flags.js';
import { loadPack } from '../anim/animal.js';
import { createLiving } from '../wildlife/living.js';
import { makeLivingLook, packLoader } from '../wildlife/look.js';

const BASE = new URL('../../assets/animals/', import.meta.url).href;
const ALPINE = new Set(['ski-hill', 'lauterbrunnen', 'high-cliffs']); // places in the mountains: steep open ground is alpine
const STEEP = 25; // degrees: from here open ground in the mountains is for the chamois
const WAIT = 1.5; // s after the place has opened before the first pack is fetched (the place's own files first)
const WEATHER = {
  fair: { weather: 'sun' },
  clear: { weather: 'sun' },
  cloudy: { weather: 'cloud' },
  fog: { weather: 'cloud' },
  drizzle: { weather: 'rain' },
  rain: { weather: 'rain' },
  storm: { weather: 'rain' },
  snow: { weather: 'cloud', month: 1 },
};

const models = new Map(); // every model loaded so far, kept from place to place
const loader = packLoader(BASE, { animals: loadPack }); // the animals' packs are the same ones as the animal one can be
export const WILD = {
  amount: 'off',
  living: null,
  look: null,
  models,
  loader,
  loading: null,
  stats: null,
  site: null,
  host: null,
};
let stop = null,
  building = null,
  waited = 0,
  weatherSeen = null;

export function setWildlife(amount) {
  WILD.amount = amount;
  close();
  if (amount === 'off') {
    stop?.();
    stop = null;
    return;
  }
  stop ??= onFrame('wildlife', frame, ORDER.world);
}

function close() {
  WILD.look?.dispose();
  WILD.look = WILD.living = WILD.host = WILD.site = WILD.stats = null;
  building = null;
}

// ---------------------------------------------------------------- the place as the animals' world
// the water of a place: the sea's still level, or the sheet of a pond or a creek (as js/move/swim-page.js finds it)
function waterOf(site) {
  if (site.sea) return (x, z) => site.sea.at(x, z);
  let L = null;
  ctx.siteGroup?.traverse((o) => {
    if (o.name === 'water' && o.userData.level?.at) L = o.userData.level;
  });
  return L ? (x, z) => L.at(x, z) : () => NaN;
}

async function hostOf(site) {
  const B = site.bundle;
  if (!B?.info?.rasters?.ground) return null;
  const R = B.info.rasters,
    [ground, wet, slope] = await Promise.all([
      B.raster('ground'),
      R.water ? B.raster('water') : null,
      R.slope ? B.raster('slope') : null,
    ]),
    { dx = 0, dz = 0 } = B.info.frames?.park_terrain_shift || {},
    groundAt = (x, z) => site.groundAtWorld(x, z),
    waterAt = waterOf(site),
    sea = !!site.sea,
    tropic = site.name === 'rainforest' || B.info.place?.kind === 'rainforest',
    alpine = ALPINE.has(site.name),
    cls = (x, z) => ground.at(x - dx, z - dz),
    shoreAt = (x, z) => (wet ? wet.value(x - dx, z - dz) : -99), // m from the water's edge, more than 0 in the water
    trunks = () => (site.forest?.near ? site.forest : ctx.forest?.trunks);
  // what the ground is at a spot, as js/wildlife/cast.js names it; null where nothing lives
  const habitatAt = (x, z) => {
    const w = waterAt(x, z);
    if (w - groundAt(x, z) > 0.05) return sea ? 'sea' : tropic ? 'tropicwater' : 'water';
    const c = cls(x, z);
    if (c === 4 || c === 7) return null; // a house, a bridge
    const s = shoreAt(x, z);
    if (c === 5 || c === 8 || (s > -4 && s < 2)) return tropic ? 'tropics' : 'shore';
    if (tropic) return 'tropics';
    if (alpine && (c === 0 || ((c === 2 || c === 3) && slope && slope.value(x - dx, z - dz) > STEEP))) return 'alpine';
    if (c === 1) return 'woodland';
    if (c === 2) return 'meadow';
    if (c === 3) return 'hedgerow';
    if (c === 6)
      return cls(x + 7, z) === 4 || cls(x - 7, z) === 4 || cls(x, z + 7) === 4 || cls(x, z - 7) === 4
        ? 'town'
        : 'meadow';
    return null;
  };
  const skins = site.skins || [],
    b = B.bounds;
  return {
    groundAt,
    waterAt,
    habitatAt,
    trees: (x, z, reach) => trunks()?.near(x, z, reach) || [],
    solid: skins.length ? (x, y, z) => skins.some((s) => s.solid(x, y, z)) : null,
    inView: (x, z) => !!WILD.look?.inView(x, z),
    has: (key) => models.has(key),
    bounds: { minX: b.x0, maxX: b.x1, minZ: b.z0, maxZ: b.z1 },
    site: weatherNow(),
  };
}
function weatherNow() {
  return { weather: 'sun', month: 6, ...WEATHER[flag('weather')?.value] };
}

async function build(site, amount) {
  const host = await hostOf(site);
  if (WILD.amount !== amount || ctx.site !== site || !host) return;
  WILD.host = host;
  WILD.site = site;
  WILD.living = createLiving({ host, amount });
  WILD.look = makeLivingLook({
    parent: ctx.scene,
    living: WILD.living,
    models,
    groundAt: host.groundAt,
    waterAt: host.waterAt,
  });
  weatherSeen = flag('weather')?.value;
}

// the next pack the animals round him want, one at a time
function loadNext() {
  if (WILD.loading || !WILD.living) return;
  const next = WILD.living.wanted.find((w) => !loader.loaded.has((w.insect ? 'i:' : 'a:') + w.pack));
  if (!next) return;
  WILD.loading = loader
    .load(next, models)
    .catch((e) => console.warn(`wildlife: ${next.pack} could not be loaded (${e.message})`))
    .finally(() => {
      WILD.loading = null;
    });
}

// ---------------------------------------------------------------- once a frame
function frame(dt) {
  const site = ctx.site,
    m = ctx.mover,
    on = ctx.mode === 'move' && site?.opened && m?.on && m.body;
  if (WILD.look) WILD.look.root.visible = !!on;
  if (!on) return;
  if (WILD.site !== site) {
    if (building?.site === site) return; // on its way
    close();
    waited = 0;
    const amount = WILD.amount;
    building = { site, done: build(site, amount).catch((e) => console.warn('wildlife: ' + e.message)) };
    return;
  }
  const L = WILD.living;
  if (!L) return;
  const w = flag('weather')?.value;
  if (w !== weatherSeen) {
    weatherSeen = w;
    L.setSite(weatherNow());
  }
  if ((waited += dt) > WAIT) loadNext();
  const b = m.body,
    cam = ctx.camera;
  if (!m.paused)
    L.step(dt, {
      player: { x: b.pos.x, z: b.pos.z, speed: Math.hypot(b.vel?.x || 0, b.vel?.z || 0) },
      eye: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
    });
  WILD.stats = WILD.look.update(cam);
}
