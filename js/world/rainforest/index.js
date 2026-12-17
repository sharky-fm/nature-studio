// The place 'rainforest': a canopy of giants that the gibbon swings through, and that stands for everybody else too. js/world/place/index.js
// calls buildRainforest when the bundle says place.kind 'rainforest'; nothing of this folder is loaded otherwise.
//
//   site.grove     { plan, limbs, start, perch, ... } as js/world/grove.js makes it elsewhere, but it is always there (`always`)
//   site.outer     its giants are put into the forest's own list, so that their trunks are solid for every way to move, and are not drawn twice
//   wood.js, cards.js, look.js   the drawing      worker.js   makes it, beside the page      dress.js   what grows where
//   mist.js, life.js, sound.js   the air, the birds, what one hears
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { onFrame, ORDER } from '../../loop.js';
import { AIR } from '../../render/air.js';
import { LOOK } from '../../render/look.js';
import { quality } from '../../render/quality.js';
import { createEdge, outerLand, treesOutside } from '../edge.js';
import { archetypeIndex } from '../forest/archetypes.js';
import { ridge } from '../grove-plan.js';
import { Limbs } from '../../move/limbs.js';
import { CardField } from './cards.js';
import { SHOW, canopyWood, cardMaterials, leafSheet } from './look.js';
import { createLife } from './life.js';
import { createMist } from './mist.js';
import { openCanopy } from './plan.js';
import { jungle } from './sound.js';
import { Wood } from './wood.js';

const TIER = {
  // how many cards may be drawn, and to where sprays are drawn one by one
  high: { near: 70000, long: 12000, far: 36000, reach: 29, shade: 30000 }, // shade: how many heaps throw a shadow
  med: { near: 26000, long: 6000, far: 26000, reach: 17 },
  low: { near: 10000, long: 2600, far: 17000, reach: 10.5 },
};
const rest = () => new Promise((r) => setTimeout(r)); // lets the loading line move
let here = null,
  hooked = false,
  cleared = false;

export async function buildRainforest(site, group) {
  const P = site.bundle.info.place,
    t0 = performance.now(),
    [file, map] = await Promise.all([
      fetch(site.bundle.base + P.canopy.file).then((r) =>
        r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} for the canopy`)),
      ),
      leafSheet(),
    ]),
    plan = await openCanopy(new Uint8Array(file));
  site.start = P.start;
  await rest();
  const mats = cardMaterials(map),
    bark = canopyWood();
  if (!cleared) {
    // he is always seen, as in the small groves: what stands between him and the lens is drawn thinly
    cleared = true;
    (await import('../../move/gibbon-clear.js')).clearView([bark, mats.near[0], mats.far[0]]);
  }
  const limbs = new Limbs(plan.limbs);
  await rest();
  const me = (here = { site, plan, bark, mats, group: new THREE.Group(), tier: quality.tier, ms: 0, ready: null });
  me.group.name = 'rain forest';
  group.add(me.group);
  const water = site.bundle.info.rasters.water ? await site.bundle.raster('water') : null;
  me.ready = start(me, file, water);
  const mist = createMist(banks(site));
  me.mist = mist;
  me.life = createLife({
    at: plan.at,
    radius: plan.radius,
    top: site.groundAtWorld(plan.at.x, plan.at.z) + 52,
    phone: quality.tier === 'low',
  });
  me.group.add(mist.mesh, me.life.group);
  site.grove = {
    plan,
    limbs,
    group: me.group,
    start: P.perch || plan.perch,
    perch: P.perch || plan.perch,
    shown: true,
    always: true,
    drawing: { update() {}, dispose() {}, batches: {} },
    parent: group,
  };
  const land = outerLand(site.bounds, site.bundle.parkHeight);
  site.outer = {
    land,
    trees: (p, B) => {
      own(p, plan, site);
      return treesOutside(p, B, land);
    },
    edge: (forest, B) => {
      // the giants are in the list for their trunks alone: canopy wood draws them
      forest.hidden = Uint8Array.from(forest.plan.trees, (t) => (t.hero ? 1 : 0));
      forest.dirty = true;
      return createEdge(forest, B, land);
    },
  };
  me.sound = jungle(site);
  ctx.place = { sound: me.sound.play, canopy: me };
  await me.ready.first; // the cards and the light wood stand before the place is shown
  me.ms = performance.now() - t0;
  hook();
}

function start(me, file, water) {
  const { site } = me,
    b = site.bundle,
    G = b.info.grids[b.info.park_heights.grid],
    h = new Int16Array(G.nx * G.nz);
  for (let j = 0, i = 0; j < G.nz; j++)
    for (let k = 0; k < G.nx; k++, i++) h[i] = Math.round(b.parkHeight(G.x0 + k * G.step, G.z0 + j * G.step) / 0.005);
  const w = (me.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));
  let ok, no;
  const first = new Promise((a, c) => ((ok = a), (no = c)));
  w.onerror = (e) => {
    e.preventDefault?.();
    no(new Error('canopy: ' + (e.message || 'no worker')));
  };
  w.onmessage = ({ data: d }) => {
    if (me.gone) return;
    if (d.error) {
      console.error('canopy: ' + d.error);
      no(new Error(d.error));
    } else if (d.boxes) {
      me.boxes = d.boxes;
      me.cards = d.cards;
      me.n = d.boxes.length / 6;
      me.dist = new Float32Array(me.n);
      me.seen = new Uint8Array(me.n);
      me.wood = new Wood(me.bark, d.boxes, (i) => w.postMessage({ near: i }), me.tier);
      fields(me);
      me.group.add(me.wood.group);
    } else if (d.far) {
      me.wood.far(d.far);
      me.was = null;
      ok();
    } else if (d.near !== undefined) me.wood.got(d.near, d.shape);
  };
  w.postMessage({
    file,
    ground: { h, nx: G.nx, nz: G.nz, x0: G.x0, z0: G.z0, step: G.step, scale: 0.005 },
    ...(water && {
      wet: {
        d: water.data,
        nx: water.grid.nx,
        nz: water.grid.nz,
        x0: water.grid.x0,
        z0: water.grid.z0,
        step: water.grid.step,
      },
    }),
  });
  return { first };
}
function fields(me) {
  for (const f of Object.values(me.fields || {})) {
    f.dispose();
    for (const m of f.meshes) m.removeFromParent();
  }
  const T = TIER[me.tier];
  SHOW.near.value.set(T.reach - 5, T.reach);
  SHOW.far.value.set(T.reach - 7, T.reach - 1);
  me.fields = {
    near: new CardField(me.cards.near, {
      rows: 2,
      across: 1,
      most: T.near,
      materials: me.mats.near,
      name: 'sprays',
      order: -6,
    }),
    long: new CardField(me.cards.long, {
      rows: me.tier === 'low' ? 3 : 6,
      across: 2,
      most: T.long,
      materials: me.mats.near,
      name: 'straps',
      order: -6,
    }),
    far: new CardField(me.cards.far, {
      rows: 1,
      across: 1,
      most: T.far,
      materials: me.mats.far,
      name: 'heaps of leaves',
      order: -5,
    }),
  };
  if (T.shade)
    me.fields.shade = new CardField(me.cards.far, {
      rows: 1,
      across: 1,
      most: T.shade,
      materials: [],
      name: 'shade of the crowns',
      order: 0,
      shade: me.mats.shade,
    });
  for (const f of Object.values(me.fields)) me.group.add(...f.meshes);
  me.was = null;
}

// ---------------------------------------------------------------- which pieces the camera sees, now and then: when it has moved or turned a little
const F = new THREE.Vector3(),
  M = { p: new THREE.Vector3(), f: new THREE.Vector3() };
function look(me, camera) {
  if (!me.wood?.light) return;
  camera.getWorldDirection(F);
  SHOW.eye.value.copy(camera.position);
  const at = camera.position,
    still = me.was && M.p.distanceToSquared(at) < 0.5 && M.f.dot(F) > 0.9966;
  if (still && !me.wood.waiting && !me.more) return;
  const t = Math.tan((camera.fov * Math.PI) / 360),
    half = Math.atan(Math.hypot(t, t * camera.aspect)) + 0.16,
    { boxes: B, dist, seen, n } = me;
  if (!still) {
    me.was = true;
    M.p.copy(at);
    M.f.copy(F);
    for (let i = 0; i < n; i++) {
      const o = i * 6,
        dx = Math.max(B[o] - at.x, 0, at.x - B[o + 3]),
        dy = Math.max(B[o + 1] - at.y, 0, at.y - B[o + 4]),
        dz = Math.max(B[o + 2] - at.z, 0, at.z - B[o + 5]),
        d = Math.sqrt(dx * dx + dy * dy + dz * dz),
        cx = (B[o] + B[o + 3]) / 2 - at.x,
        cy = (B[o + 1] + B[o + 4]) / 2 - at.y,
        cz = (B[o + 2] + B[o + 5]) / 2 - at.z,
        r = Math.hypot(B[o + 3] - B[o], B[o + 4] - B[o + 1], B[o + 5] - B[o + 2]) / 2 + 1,
        c = Math.sqrt(cx * cx + cy * cy + cz * cz);
      dist[i] = d;
      seen[i] =
        c < r + 2 ||
        Math.acos(Math.max(-1, Math.min(1, (cx * F.x + cy * F.y + cz * F.z) / c))) - Math.asin(Math.min(1, r / c)) <
          half
          ? 1
          : 0;
    }
    const T = TIER[me.tier],
      near = [],
      far = [];
    for (let i = 0; i < n; i++)
      if (seen[i]) {
        if (dist[i] < T.reach + 0.5) near.push(i);
        if (dist[i] + 14 > T.reach - 7) far.push(i);
      }
    near.sort((a, b) => dist[a] - dist[b]);
    far.sort((a, b) => dist[a] - dist[b]);
    me.fields.near.show(near);
    me.fields.long.show(near);
    me.fields.far.show(far);
    if (me.fields.shade) {
      const h = Math.min(60, LOOK.shadowHalf * 1.5 || 40),
        list = [];
      for (let i = 0; i < n; i++) if (dist[i] < h) list.push(i);
      me.fields.shade.show(list.sort((a, b) => dist[a] - dist[b]));
    }
  }
  me.more = me.wood.update(seen, dist);
}

// ---------------------------------------------------------------- the air. Up here the app's own idea of "high above the trees" is wrong: one is in them
const HAZE = new THREE.Color(0.52, 0.66, 0.6),
  LOW = new THREE.Color(0.3, 0.4, 0.3),
  WARM = new THREE.Color(2.7, 2.25, 1.5),
  sm = THREE.MathUtils.smoothstep,
  tmp = new THREE.Color();
function air(me, camera) {
  const { site } = me,
    g = site.groundAtWorld(camera.position.x, camera.position.z),
    up = camera.position.y - g,
    over = sm(up, 34, 56), // 0 in the trees, 1 over them
    deep = 1 - sm(up, 3, 26); // 1 on the ground
  AIR.uNsFog.value.set(0.0052, 0.03, 18, 0.0011);
  AIR.uNsFogFrom.value.set(7, 30);
  AIR.uNsFogSun.value = 2.2;
  AIR.uNsHaze.value.copy(HAZE).lerp(LOW, deep * 0.75);
  AIR.uNsHazeSun.value.copy(WARM).multiplyScalar(1 - 0.35 * deep);
  AIR.uNsShade.value.set(me.fields?.shade ? 0.35 : 1, 0.5 - 0.06 * over); // x: how much of the baked shade is laid over the real one
  AIR.uNsGrade.value.x = 0.55 + 0.25 * over;
  AIR.uNsSkyLight.value.set(0, 0, 0);
  if (ctx.mode === 'move')
    ctx.renderer.toneMappingExposure = THREE.MathUtils.lerp(THREE.MathUtils.lerp(1.4, 1.6, deep), 0.86, over);
  ctx.sun.color.copy(tmp.setRGB(1.04, 0.9, 0.68));
}

function hook() {
  if (hooked) return;
  hooked = true;
  quality.onChange((q) => {
    if (!here?.wood || here.tier === q.tier) return;
    here.tier = q.tier;
    here.wood.setTier(q.tier);
    fields(here);
  });
  onFrame(
    'rain forest',
    () => {
      if (!here) return;
      if (ctx.site !== here.site) {
        here.gone = true;
        here.worker.terminate();
        here.sound.stop();
        here.wood?.dispose();
        for (const f of Object.values(here.fields || {})) f.dispose();
        if (ctx.place?.canopy === here) ctx.place = null;
        here = null;
        return;
      }
      air(here, ctx.camera);
      look(here, ctx.camera);
      first(here);
    },
    ORDER.last + 1,
  );
}
// who comes here on foot for the first time comes as the gibbon: this is his place. Another choice is his own.
function first(me) {
  if (me.asked || ctx.mode !== 'move' || !ctx.mover?.on || !ctx.mover.body) return;
  me.asked = true;
  import('../../move/modes.js').then(({ MODE }) => {
    if (MODE.value === 'run' && ctx.site === me.site && ctx.mode === 'move') MODE.set('gibbon');
  });
}

// where mist hangs: along the river, low, and in a wide ring between the crowns
function banks(site) {
  const out = [],
    S = site.bundle.creek.stations;
  for (let i = 3; i < S.length; i += 9) out.push([S[i][0], S[i][2] + 5, S[i][1], 34, 11, 0.5]);
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996,
      d = 45 + ((i * 0.618) % 1) * 110,
      x = Math.cos(a) * d,
      z = Math.sin(a) * d;
    out.push([x, site.groundAtWorld(x, z) + 14 + ((i * 7) % 5) * 6, z, 44 + (i % 4) * 9, 13 + (i % 3) * 4, 0.34]);
  }
  return out;
}

// the canopy's trees in the forest's list: trunks to bump into, climb and throw a line at; and their buttresses as short posts
function own(p, plan, site) {
  const feet = plan.trees.filter((t) => t.kind !== 'fallen' && t.kind !== 'lean');
  p.trees = p.trees.filter(
    (t) => t.kind !== 'young' || feet.every((f) => Math.hypot(f.x - t.x, f.z - t.z) > f.r + 0.8),
  );
  const tint = [1, 1, 1],
    arch = archetypeIndex['beech-tall'];
  for (const t of feet)
    p.trees.push({
      id: 'h' + t.id,
      kind: 'crown',
      hero: true,
      x: t.x,
      y: t.y,
      z: t.z,
      H: t.H,
      base: t.base,
      D: t.kind === 'giant' ? 20 : 11,
      r: t.r * 0.82,
      lean: t.lean,
      off: t.bend,
      yaw: 0,
      arch,
      tint,
      sun: 1,
    });
  const T = new Map(plan.trees.map((t) => [t.id, t]));
  plan.roots.forEach((r, i) => {
    const t = T.get(r.tree);
    for (const u of [0.22, 0.4, 0.58]) {
      const h = r.height * ridge(u);
      if (h < 0.55) break;
      const d = t.r * 0.45 + r.length * u,
        yaw = r.yaw + Math.sin(r.yaw * 7) * 0.3 * u * u,
        x = t.x + Math.sin(yaw) * d,
        z = t.z + Math.cos(yaw) * d;
      p.trees.push({
        id: `hb${i}.${u}`,
        kind: 'stem',
        hero: true,
        x,
        z,
        y: site.groundAtWorld(x, z),
        H: h / 0.8,
        base: h * 0.5,
        D: 1,
        r: Math.max(0.09, Math.min(0.12, r.thick)),
        lean: [0, 0],
        off: [0, 0],
        yaw: 0,
        arch,
        tint,
        sun: 1,
      });
    }
  });
}
