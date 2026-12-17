// KonstruktJS structures in the design (vendor/konstruktjs/, MIT, Max Liebscher): placing one on the ground, turning, moving,
// copying and deleting it, its card, and drawing every structure of the design, in Design mode and in Play.
//
//   rebuildStructures()           draws what ctx.design.structures holds, and gives the body what to stand on (a promise; only
//                                 what changed is built again). KonstruktJS itself is fetched the first time a design has one.
//   placeStructure(kind, preset, point, { turn, length, options, quiet })   → the new structure of the design
//   renderBuildTab(body, rec)     the card of a selected structure
//   previewStructure(arm, point)  the see-through one under the pointer while placing; hidePreview()
//
// A structure of the design (js/scene-format.js normalizeStructures): { id, kind, preset, at: [x east, y north], turn (degrees),
// length (m of its path, null: the preset's), options (only what differs from the preset), source }.
// What the body meets: site.konstrukt (js/move/world.js adds it to the solid things), the water of pools, basins and rills:
// site.konstruktWater(x, z) and site.konstruktDip(x, z) (js/move/swim-page.js, js/move/world.js terrainY).
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { commit } from './edits.js';
import { drawSelection } from './selection.js';
import { renderPanel } from '../ui/panels/index.js';
import { $, showHint, toast } from '../ui/dom.js';
import { esc } from '../util.js';
import { ICONS as I } from '../icons.js';
import { peekPanel } from '../ui/topbar.js';
import { D2, camBearing } from './parkour-edit.js';
import { setShadows } from '../render/shadows.js';
import { quality } from '../render/quality.js';
import { LIMITS, buildRecord, defaultLength, loadKonstrukt, presetsOf, recipeOf } from '../konstrukt/recipe.js';
import { isKind } from '../konstrukt/menu.js';

// KonstruktJS, and our solid and look modules for it: fetched with the first structure, never before
let kit = null;
const loadKit = () =>
  (kit ||= Promise.all([loadKonstrukt(), import('../konstrukt/solid.js'), import('../konstrukt/look.js')]).then(
    ([K, SO, LO]) => ({ K, ...SO, ...LO }),
  ));

export const structuresOf = () => ctx.design?.structures || [];
export const findStructure = (id) => structuresOf().find((r) => r.id === id) || null;
// 'kon:<kind>:<preset>' is what the menu arms
export const parseBuildArm = (a) => {
  if (typeof a !== 'string' || !a.startsWith('kon:')) return null;
  const [, kind, preset = 'original'] = a.split(':');
  return isKind(kind) ? { kind, preset } : null;
};

// ---------------------------------------------------------------- drawing the design's structures
const S = { site: null, group: null, items: new Map(), kit: null, errors: new Map() };
const keyOf = (r) => JSON.stringify([r.kind, r.preset, r.at, r.turn, r.length, r.options]);
function groupFor() {
  if (S.site !== ctx.site || !S.group || S.group.parent !== ctx.siteGroup) {
    for (const it of S.items.values()) drop(it);
    S.items.clear();
    S.site = ctx.site;
    S.group = new THREE.Group();
    S.group.name = 'konstrukt';
    ctx.siteGroup.add(S.group);
  }
  return S.group;
}
function drop(it) {
  S.kit.disposeModel(it.g, it.model, it.water);
  const k = ctx.pickables.indexOf(it.g);
  if (k >= 0) ctx.pickables.splice(k, 1);
}
const ground = (x, z) => ctx.site.groundAtWorld(x, z);
// KonstruktJS's own second level where the frames are dear (a phone, a slow card): fewer small members, the same footprint
const DETAIL = () => (quality.tier === 'high' ? 'full' : 'low');
// one structure: built, drawn, made solid
function make(T, rec) {
  const K = T.K,
    t0 = performance.now(),
    b = buildRecord(K, rec, ground, { detail: DETAIL() }),
    g = T.dressModel(K, b.model, b.P, b.y0, rec.id),
    t1 = performance.now(),
    solids = T.solidsOf(T.rectanglesOf(b.model.group), b.P, b.y0, ground, rec.id),
    water = T.waterOf(K, b.model.plan, b.P, b.y0);
  if (water) S.group.add(water.mesh);
  return {
    key: keyOf(rec),
    g,
    model: b.model,
    solids,
    water,
    r: b.r,
    fallback: b.fallback,
    ms: [Math.round(t1 - t0), Math.round(performance.now() - t1)],
  };
}
let running = null,
  again = false;
export function rebuildStructures() {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await sync();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}
export const structuresReady = () => running || Promise.resolve();
async function sync() {
  const site = ctx.site,
    list = structuresOf();
  if (!site || !ctx.siteGroup) return;
  if (!list.length) {
    // nothing to build: KonstruktJS is not fetched for it; what was drawn goes
    for (const it of S.items.values()) drop(it);
    S.items.clear();
    return publish();
  }
  const T = (S.kit ||= await loadKit());
  if (ctx.site !== site) return;
  groupFor();
  const want = new Map(list.map((r) => [r.id, keyOf(r)]));
  for (const [id, it] of S.items)
    if (want.get(id) !== it.key) {
      drop(it);
      S.items.delete(id);
    }
  let n = 0;
  for (const rec of list) {
    if (S.items.has(rec.id)) continue;
    if (ctx.site !== site || again) return; // the design changed while it was building: start again from it
    try {
      const it = make(T, rec);
      S.group.add(it.g);
      ctx.pickables.push(it.g);
      S.items.set(rec.id, it);
      S.errors.delete(rec.id);
      if (it.fallback) S.errors.set(rec.id, it.fallback);
    } catch (e) {
      S.errors.set(rec.id, e.message);
    }
    if (++n % 3 === 0) {
      publish();
      await new Promise((r) => setTimeout(r, 0)); // a frame between them, so that the page keeps moving
    }
  }
  publish();
}
// what the rest of the app reads: the solid things, the water, the dug-out ground
function publish() {
  const site = ctx.site;
  if (!site) return;
  const items = [...S.items.values()],
    waters = items.map((it) => it.water).filter(Boolean),
    dips = waters.map((w) => w.dip).filter(Boolean);
  site.konstrukt = items.flatMap((it) => it.solids);
  site.konstruktWater = waters.length
    ? (x, z) => {
        for (const w of waters) {
          const y = w.at(x, z);
          if (y === y) return y;
        }
        return NaN;
      }
    : null;
  site.konstruktDip = dips.length
    ? (x, z, y) => {
        for (const d of dips) {
          const v = d(x, z);
          if (v === v) return Math.min(y, v);
        }
        return y;
      }
    : null;
  ctx.mover?.markDirty();
  if (ctx.sel.build) drawSelection();
}
export const builtGroup = (id) => S.items.get(id)?.g || null;
export const builtInfo = (id) => S.items.get(id) || null;
export const buildError = (id) => S.errors.get(id) || null;

// ---------------------------------------------------------------- placing
function newId() {
  const list = structuresOf();
  let k = list.length + 1;
  while (list.some((r) => r.id === 'k' + k)) k++;
  return 'k' + k;
}
// across the view, as the obstacles lie, plus what R added
export const turnHere = () => Math.round((((360 - camBearing() + ctx.previewRotOffset) % 360) + 360) % 360);
export function placeStructure(kind, preset, point, { turn = null, length = null, options = {}, quiet = false } = {}) {
  const rec = {
    id: newId(),
    kind,
    preset: preset || 'original',
    at: D2(point),
    turn: turn ?? turnHere(),
    length,
    options: { ...options },
    source: 'user',
  };
  ctx.design.structures = [...structuresOf(), rec];
  commit();
  selectStructure(rec.id);
  const done = rebuildStructures();
  if (!quiet)
    done.then(() => {
      const it = S.items.get(rec.id),
        name = it?.r.entry.name || kind;
      toast(
        S.errors.has(rec.id)
          ? `${name}: ${S.errors.get(rec.id)}`
          : `${name} placed. Play to stand on it, climb it, jump off it.`,
        4200,
      );
    });
  return rec;
}
export function selectStructure(id) {
  peekPanel();
  ctx.sel = { trees: [], comp: null, obs: null, course: null, plant: null, build: id };
  ctx.tab = 'item';
  drawSelection();
  renderPanel();
}
export function removeStructure(id) {
  ctx.design.structures = structuresOf().filter((r) => r.id !== id);
  if (!ctx.design.structures.length) delete ctx.design.structures;
  if (ctx.sel.build === id) ctx.sel.build = null;
  commit();
  rebuildStructures();
  drawSelection();
  renderPanel();
}
export function moveStructure(id, point) {
  const rec = findStructure(id);
  if (!rec) return;
  rec.at = D2(point);
  commit();
  rebuildStructures();
  selectStructure(id);
  toast('Moved');
}

// ---------------------------------------------------------------- the preview under the pointer
const P = { key: '', g: null, busy: false, mats: new Map() };
function ghost(g) {
  g.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material,
      k = m.uuid;
    if (!P.mats.has(k))
      P.mats.set(k, Object.assign(m.clone(), { transparent: true, opacity: 0.55, depthWrite: false }));
    o.material = P.mats.get(k);
    o.raycast = () => {};
  });
  return setShadows(g, 'none');
}
export function hidePreview() {
  if (P.g) P.g.visible = false;
}
// shows the armed structure (or the one being moved) at point, turned as it will be placed
export function previewStructure(arm, point, turn) {
  const key = arm.kind + ':' + arm.preset + ':' + (arm.length || '') + JSON.stringify(arm.options || {});
  if (P.key !== key) {
    P.key = key;
    if (P.g) {
      P.g.removeFromParent();
      P.g.traverse((o) => o.isMesh && o.geometry.dispose());
      P.g = null;
    }
    P.busy = true;
    loadKit().then((T) => {
      const K = T.K;
      if (P.key !== key) return;
      try {
        const rec = {
          id: 'preview',
          kind: arm.kind,
          preset: arm.preset,
          at: [0, 0],
          turn: 0,
          length: arm.length || null,
          options: arm.options || {},
        };
        const b = buildRecord(K, rec, () => 0);
        P.g = ghost(T.dressModel(K, b.model, { x: 0, z: 0, yaw: 0 }, 0, 'preview'));
        P.g.traverse((o) => (o.matrixAutoUpdate = true));
        P.g.visible = false;
        ctx.siteGroup.add(P.g);
      } catch {
        P.g = null;
      }
      P.busy = false;
    });
  }
  if (!P.g || !point) return;
  if (P.g.parent !== ctx.siteGroup) ctx.siteGroup.add(P.g);
  P.g.position.set(point.x, ground(point.x, point.z), point.z);
  P.g.rotation.set(0, (turn * Math.PI) / 180, 0);
  P.g.visible = true;
}

// ---------------------------------------------------------------- the card of a structure
const fmtNum = (v, step) => (+v).toFixed(step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0);
function fieldHtml(f, v) {
  if (f.values)
    return `<label class="ctl"><span>${esc(f.label)}</span><select data-k="${f.key}">${f.values
      .map((o) => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(o)}</option>`)
      .join('')}</select></label>`;
  if (f.min === undefined)
    return `<label class="ctl tick"><span>${esc(f.label)}</span><input type="checkbox" data-k="${f.key}" data-bool="1" ${v ? 'checked' : ''}><span></span></label>`;
  return `<label class="ctl"><span>${esc(f.label)}</span><input type="range" data-k="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}"><span data-v="${f.key}">${fmtNum(v, f.step)}<small>${esc(f.unit || '')}</small></span></label>`;
}
const spot = (at) =>
  `${Math.abs(at[0]).toFixed(1)} m ${at[0] < 0 ? 'west' : 'east'} and ${Math.abs(at[1]).toFixed(1)} m ${at[1] < 0 ? 'south' : 'north'} of the middle`;
export async function renderBuildTab(body, rec) {
  const K = await loadKonstrukt();
  if (ctx.sel.build !== rec.id) return;
  let r;
  try {
    r = recipeOf(K, rec);
  } catch (e) {
    body.innerHTML = `<h2>${esc(rec.kind)}</h2><p class="bad">${esc(e.message)}</p><div class="row"><button id="bdel" class="risky">${I.trash}<span>Delete it</span></button></div>`;
    $('bdel').onclick = () => removeStructure(rec.id);
    return;
  }
  const presets = presetsOf(K, rec.kind),
    L0 = defaultLength(K, rec.kind, rec.preset),
    err = S.errors.get(rec.id),
    len = {
      min: +Math.max(LIMITS.min, L0 * 0.4).toFixed(1),
      max: +Math.min(LIMITS.max, Math.max(L0 * 2.5, L0 + 4)).toFixed(1),
    };
  body.innerHTML = `<div class="item kitem"><h2>${I.platform}<span>${esc(r.entry.name)}</span></h2>
    <p class="dim">${esc(presets.find((p) => p.id === rec.preset)?.label || '')}. Placed by you, ${spot(rec.at)}. KonstruktJS, fitted to the ground here.</p>
    ${err ? `<div class="note stop">${I.warn}<span>${esc(err)}</span></div>` : ''}
    <div class="row acts"><button id="bmove" class="wide">${I.move}<span>Move it</span></button><button id="bdup" class="square" title="Copy" aria-label="Copy">${I.copy}</button><button id="bdel" class="square risky" title="Delete (Del)" aria-label="Delete (Del)">${I.trash}</button></div>
    ${presets.length > 1 ? `<div class="row chips">${presets.map((p) => `<button data-bpre="${esc(p.id)}" class="${p.id === rec.preset ? 'on' : ''}">${esc(p.label)}</button>`).join('')}</div>` : ''}
    <div id="bctls">
      <label class="ctl"><span>Turn</span><input type="range" data-t="turn" min="0" max="355" step="5" value="${rec.turn}"><span data-v="turn">${rec.turn}<small>°</small></span></label>
      ${r.round ? '' : `<label class="ctl"><span>Length</span><input type="range" data-t="length" min="${len.min}" max="${len.max}" step="0.1" value="${r.length}"><span data-v="length">${r.length.toFixed(1)}<small>m</small></span></label>`}
      ${r.fields.map((f) => fieldHtml(f, r.raw[f.key])).join('')}
    </div>
    <div class="row"><button id="breset">Back to the preset</button></div>
    <p class="dim small">Made by KonstruktJS (Max Liebscher, MIT). In Play you stand on its decks and steps, climb and vault its walls, and swim in a pool. In the design file this is ${esc(rec.id)}.</p></div>`;
  let t = 0;
  const later = (now = false) => {
    clearTimeout(t);
    t = setTimeout(
      () => {
        rebuildStructures();
      },
      now ? 0 : 120,
    );
  };
  const base = recipeOf(K, { ...rec, options: {} }).raw;
  for (const inp of body.querySelectorAll('#bctls [data-t]')) {
    const k = inp.dataset.t,
      out = body.querySelector(`[data-v="${k}"]`);
    inp.oninput = () => {
      rec[k] = +inp.value;
      out.innerHTML = k === 'turn' ? `${rec.turn}<small>°</small>` : `${(+inp.value).toFixed(1)}<small>m</small>`;
      later();
    };
    inp.onchange = () => {
      commit();
      later(true);
    };
  }
  for (const inp of body.querySelectorAll('#bctls [data-k]')) {
    const k = inp.dataset.k,
      f = r.fields.find((x) => x.key === k);
    const set = () => {
      const v = inp.dataset.bool ? inp.checked : inp.tagName === 'SELECT' ? inp.value : +inp.value;
      rec.options = { ...rec.options };
      if (v === base[k]) delete rec.options[k];
      else rec.options[k] = v;
      return v;
    };
    if (inp.type === 'range')
      inp.oninput = () => {
        const v = set();
        body.querySelector(`[data-v="${k}"]`).innerHTML = `${fmtNum(v, f.step)}<small>${esc(f.unit || '')}</small>`;
        later();
      };
    inp.onchange = () => {
      set();
      commit();
      later(true);
      if (inp.type !== 'range') renderBuildTab(body, rec); // a choice can show or hide other settings
    };
  }
  for (const b of body.querySelectorAll('[data-bpre]'))
    b.onclick = () => {
      rec.preset = b.dataset.bpre;
      rec.options = {};
      rec.length = null;
      commit();
      rebuildStructures();
      renderBuildTab(body, rec);
    };
  $('breset').onclick = () => {
    rec.options = {};
    rec.length = null;
    commit();
    rebuildStructures();
    renderBuildTab(body, rec);
  };
  $('bmove').onclick = () => {
    ctx.armed = null;
    ctx.buildMove = rec.id;
    showHint(`Tap the ground where the ${r.entry.name.toLowerCase()} should go · Esc cancels`);
  };
  $('bdup').onclick = () => {
    const [x, y] = rec.at,
      a = (rec.turn * Math.PI) / 180,
      step = Math.max(2, (r.round ? 6 : r.length) * 0.6);
    placeStructure(rec.kind, rec.preset, new THREE.Vector3(x + Math.sin(a) * step, 0, -y + Math.cos(a) * step), {
      turn: rec.turn,
      length: rec.length,
      options: { ...rec.options },
      quiet: true,
    });
    toast('Copied beside it');
  };
  $('bdel').onclick = () => {
    removeStructure(rec.id);
    ctx.tab = 'scene';
    renderPanel();
    toast('Deleted (Undo brings it back)');
  };
}
