// Reusable Spawn / Warp Selector UI (Move mode, top-right pill) + built-in playable High Ropes Course and Treehouse Village
// auto-loader for `ski-hill`.
// Self-contained: importing this module from js/new.js registers the per-frame hook automatically.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { CLASSIC, Q } from './flags.js';
import { MODE } from '../move/modes.js';
import { normalizeParams } from '../scene-format.js';
import { rebuildAll } from '../design/components.js';
import { resetHistory } from '../design/edits.js';
import { renderPanel } from './panels/index.js';
import { modelOf } from '../design-core.js';
import { highRopes } from '../treehouse/high-ropes.js';
import { treehouseVillage } from '../treehouse/village.js';
import { circusSpot } from '../move/circus-page.js';

const PIN_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>';

// Named warp / spawn destinations per site.
// Fields: id, label, sub, x, z, yaw (radians; 0 = +Z south, Math.PI = -Z north),
//         optional y (explicit world Y, e.g. rock ledges), yOffset (over ground), compId (land on floor component), offset ([dx, dz]).
const SPOTS = new Map([
  [
    'ski-hill',
    [
      {
        id: 'ski-top',
        label: 'Top of Ski Hill',
        sub: '112 m summit launch pad · 340 m downhill run',
        x: 0,
        z: -172,
        yaw: 0,
      },
      {
        id: 'wind-tunnel',
        label: 'Wind Tunnel',
        sub: 'Indoor skydiving: fly for as long as you like',
        x: 0,
        z: -191.4,
        yOffset: 1.3,
        yaw: Math.PI,
      },
      {
        id: 'high-ropes',
        label: 'High Ropes Start',
        sub: 'A spiral stair up to 9 m; bridges, a log, a cargo net, a Tarzan swing, a wire',
        x: -50.6,
        z: -121.6,
        yOffset: 0.2,
        yaw: -1.02,
      },
      {
        id: 'high-ropes-top',
        label: 'High Ropes Top',
        sub: '32 m over the ground: the sky bridge, and the zip line home',
        x: -69,
        z: -46,
        yOffset: 32,
        compId: 'hr-p7',
        offset: [0.2, -1.6],
        yaw: Math.PI * 0.86,
      },
      {
        id: 'treehouse-village',
        label: 'Treehouse village',
        sub: 'Five treehouses in the oaks: a cabin, bridges, nets, a slide, a fire pole, two zip lines',
        x: -43.7,
        z: -4.6,
        yOffset: 5.6,
        compId: 'tv-gate',
        offset: [-1.7, 1.4],
        yaw: -1.84,
      },
      {
        id: 'circus',
        label: 'Circus',
        sub: 'Flying trapeze, trampolines, a giant swing, silks, a tightrope',
        x: -3.5,
        z: 166,
        yOffset: 0.2,
        yaw: Math.PI / 2,
      },
      {
        id: 'circus-trapeze',
        label: 'Flying Trapeze',
        sub: 'On the board, 7.5 m up: take the bar, swing, let go, flip, catch',
        x: 8,
        z: 159.9,
        at: () => circusSpot('board'),
        yaw: 0,
      },
      {
        id: 'circus-tramps',
        label: 'Trampolines',
        sub: 'Jump at the bottom of each bounce to go higher; 1 to 4 flip',
        x: 23,
        z: 163,
        at: () => circusSpot('tramp'),
        yaw: 0,
      },
      {
        id: 'cliff-jump',
        label: 'Cliff Jump (130m)',
        sub: '132 m sheer rim · Skydive, Eagle or Spider',
        x: 110,
        z: -62,
        yaw: 0,
      },
      {
        id: 'valley-base',
        label: 'Valley Base',
        sub: 'Meadow runout & crystal-clear alpine pond',
        x: 0,
        z: 168,
        yaw: Math.PI,
      },
    ],
  ],
  [
    'high-cliffs',
    [
      {
        id: 'hc-top',
        label: 'High Cliff Top (Skydive)',
        sub: '186 m rim overlook above the canyon & towers',
        x: 169,
        z: 28,
        yaw: -1.843,
      },
      {
        id: 'hc-waterfall',
        label: 'Waterfall Ledge',
        sub: '94 m cliff brink right beside the falls',
        x: -11,
        y: 94.8,
        z: -230,
        yaw: 0,
      },
      {
        id: 'hc-valley',
        label: 'Valley Floor',
        sub: 'Creekside meadow looking up at the sandstone walls',
        x: 6,
        z: 212,
        yaw: 2.723,
      },
    ],
  ],
]);

// The built-in High Ropes course of sites/ski-hill/ (version 2, 2026-12-17): js/treehouse/high-ropes.js, from 9 m up to 32 m and
// a zip line home, on the giant oaks 1 to 7 and 16. The Treehouse Village below it (2026-12-17): js/treehouse/village.js, on the
// oaks 9 to 13 and 25, with a zip line in from the top of the High Ropes. The circus at the foot of the run: js/move/circus.js.

let initialized = false;
let lastSite = null;
let ui = null;
let menuOpen = false;
let activeSpotId = null;

export function registerSpawnSpots(siteName, spots) {
  SPOTS.set(siteName, spots);
  if (ctx.site?.name === siteName) refreshMenu();
}

export function getSpawnSpots(siteName = ctx.site?.name) {
  const spots = SPOTS.get(siteName) || [];
  if (siteName !== ctx.site?.name || !ctx.design?.components.some((c) => c.id === 'roost-home' && c.params.timber))
    return spots;
  const extra = [
    {
      id: 'roost-home',
      label: 'Lantern House',
      sub: 'Inside, beside the trunk',
      compId: 'roost-home',
      offset: [0.8, 1],
      yaw: -Math.PI / 2,
    },
  ];
  if (ctx.design.components.some((c) => c.id === 'roost-nest'))
    extra.push({
      id: 'roost-nest',
      label: 'Sky perch',
      sub: 'Above the cargo net',
      compId: 'roost-nest',
      offset: [1, 0],
      yaw: Math.PI,
    });
  return [...extra, ...spots];
}

function isHiddenByFlag() {
  return CLASSIC.value || !!ctx.SHOT || Q.get('clean') === '1' || document.body?.classList?.contains('clean');
}

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById('ns-warp-css')) return;
  const st = document.createElement('style');
  st.id = 'ns-warp-css';
  st.textContent = `
#pwarp { position:fixed; right:var(--edge-r, .9rem); top:var(--edge-t, .9rem); z-index:8; pointer-events:none; font-family:var(--sign, system-ui, -apple-system, sans-serif); user-select:none; -webkit-user-select:none; }
#pwarp[hidden] { display:none !important; }
#pwarp button { pointer-events:auto; border:0; cursor:pointer; font:inherit; }
#pwarpBtn { height:44px; display:inline-flex; align-items:center; gap:.45rem; padding:0 .75rem 0 .65rem; border-radius:12px; background:var(--hud, rgba(33,29,24,.9)); color:var(--hud-ink, #f4f1e8); font-weight:600; font-size:.9rem; box-shadow:0 3px 12px rgba(0,0,0,.28); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); }
#pwarpBtn:hover { background:var(--bark-2, rgba(52,45,36,.95)); }
#pwarpBtn[aria-expanded="true"] { background:var(--go, #f2b84b); color:var(--on-sun, #2a2112); }
#pwarpBtn svg { width:19px; height:19px; flex:none; }
#pwarpBtn::after { content:''; border:5px solid transparent; border-top-color:currentColor; margin:.28rem 0 0 .1rem; opacity:.75; }
#pwarpMenu { pointer-events:auto; position:absolute; right:0; top:52px; min-width:16.5rem; max-width:min(21rem, calc(100vw - 1.8rem)); padding:7px; border-radius:15px; background:rgba(33,29,24,.95); box-shadow:0 10px 28px rgba(0,0,0,.42); display:flex; flex-direction:column; gap:5px; backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); }
#pwarpMenu[hidden] { display:none !important; }
#pwarpMenu button { display:flex; flex-direction:column; align-items:flex-start; gap:2px; text-align:left; padding:.56rem .72rem; border-radius:10px; background:var(--bark-2, rgba(56,49,40,.92)); color:var(--hud-ink, #f4f1e8); }
#pwarpMenu button:hover { background:var(--bark-3, rgba(78,68,55,.96)); }
#pwarpMenu button[aria-current="true"] { background:var(--go, #f2b84b); color:var(--on-sun, #2a2112); }
#pwarpMenu button b { font-size:.93rem; font-weight:650; line-height:1.2; }
#pwarpMenu button small { font-size:.75rem; line-height:1.25; opacity:.74; }
body.clean #pwarp { display:none !important; }
@media (max-width:480px) { .touch #pwarp { top:calc(var(--edge-t, .9rem) + 52px); } }
`;
  document.head.appendChild(st);
}

function mountUi() {
  if (typeof document === 'undefined' || ui) return;
  ensureStyles();
  const wrap = document.createElement('div');
  wrap.id = 'pwarp';
  wrap.hidden = true;
  wrap.innerHTML = `<button id="pwarpBtn" type="button" title="Warp to a landmark" aria-haspopup="true" aria-expanded="false">${PIN_SVG}<span>Warp</span></button><div id="pwarpMenu" role="menu" hidden></div>`;
  document.body.appendChild(wrap);
  const btn = wrap.querySelector('#pwarpBtn');
  const menu = wrap.querySelector('#pwarpMenu');
  ui = { wrap, btn, menu };

  const setOpen = (open) => {
    menuOpen = !!open;
    menu.hidden = !menuOpen;
    btn.setAttribute('aria-expanded', String(menuOpen));
    if (menuOpen) refreshMenu();
  };
  ui.setOpen = setOpen;

  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!menuOpen);
  });
  menu.addEventListener('pointerdown', (e) => e.stopPropagation());

  window.addEventListener('pointerdown', (e) => {
    if (menuOpen && !wrap.contains(e.target)) setOpen(false);
  });
  window.addEventListener('keydown', (e) => {
    if (menuOpen && e.key === 'Escape') {
      setOpen(false);
      e.stopPropagation();
    }
  });
}

function refreshMenu() {
  if (!ui) return;
  const spots = getSpawnSpots();
  ui.menu.innerHTML = '';
  for (const s of spots) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    if (s.id === activeSpotId) b.setAttribute('aria-current', 'true');
    const title = document.createElement('b');
    title.textContent = s.label;
    b.appendChild(title);
    if (s.sub) {
      const sub = document.createElement('small');
      sub.textContent = s.sub;
      b.appendChild(sub);
    }
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ui.setOpen(false);
      warpTo(s);
    });
    ui.menu.appendChild(b);
  }
}

function resolvePoint(m, spot) {
  const site = ctx.site,
    own = spot.at?.(); // a place that knows itself where it is (the circus, js/move/circus-page.js)
  if (own) return own;
  if (spot.compId) {
    const sf = m.surfs?.find((s) => s.compId === spot.compId && s.kind === 'floor');
    if (sf) {
      const [ox, oz] = spot.offset || [0, 0];
      return new THREE.Vector3(sf.center.x + ox, sf.y + 0.18, sf.center.z + oz);
    }
  }
  const gy = site?.groundAtWorld ? site.groundAtWorld(spot.x, spot.z) : 0;
  const y = Number.isFinite(spot.y) ? spot.y : gy + (spot.yOffset ?? 0.25);
  return new THREE.Vector3(spot.x, y, spot.z);
}

export function warpTo(spotOrId) {
  const m = ctx.mover;
  const site = ctx.site;
  if (!m || !site) return false;
  const spots = getSpawnSpots(site.name);
  const spot = typeof spotOrId === 'string' ? spots.find((s) => s.id === spotOrId) : spotOrId;
  if (!spot) return false;

  const wasEagle = MODE.value === 'eagle';
  if (wasEagle) MODE.set('run');

  if (m.dirtyFlag) m.rebuildWorld();
  m.stopRecord?.(true);
  m.run = null;
  m.stopReplay?.();
  m.endTape?.();

  const p = resolvePoint(m, spot);
  m.dropAt(p);
  if (m.body) {
    m.body.yaw = spot.yaw ?? 0;
    m.body.vel?.set(0, 0, 0);
    if (m.look) m.look.yaw = m.body.yaw;
    m.pose(0, true);
    m.applyCam(true);
  }

  activeSpotId = spot.id;
  if (ui?.btn) {
    const labelEl = ui.btn.querySelector('span');
    if (labelEl) labelEl.textContent = spot.label;
  }

  if (wasEagle) {
    MODE.set('eagle');
  } else {
    m.say?.(spot.label, 2400);
  }
  return true;
}

// Populate the built-in playable High Ropes Course and the Treehouse Village when ski-hill opens with an empty design; a design
// that holds the course and not the village (one saved before the village, 2026-12-17) gets the village too, once on this device.
const VILLAGE_ADDED = 'nature-studio:ski-hill:village-added';
const builtIn = (list) =>
  list.map((item) => ({ ...item, params: normalizeParams(item.type, item.params), source: 'design-for-me' }));
export function maybePopulateHighRopes() {
  const site = ctx.site;
  if (!site || site.name !== 'ski-hill') return;
  if (!ctx.design || ctx.design.site !== 'ski-hill' || !ctx.compGroup || !site.trees?.size) return;
  const model = (r) => modelOf(r, ctx.design),
    comps = ctx.design.components;
  let built;
  if (comps.length === 0) built = builtIn([...highRopes(site, model), ...treehouseVillage(site, model)]);
  else {
    let added = false;
    try {
      added = localStorage.getItem(VILLAGE_ADDED) === '1';
    } catch {
      /* no storage: add it each time it is missing */
    }
    if (added || !comps.some((c) => c.id === 'hr-p1') || comps.some((c) => /^tv-/.test(c.id))) return;
    built = builtIn(treehouseVillage(site, model));
  }
  if (!built.length) return;

  ctx.design.components.push(...built);
  if (!ctx.design.name || ctx.design.name === 'Untitled design') {
    ctx.design.name = built.some((c) => c.id === 'hr-p1') ? 'High Ropes and Treehouse Village' : 'Treehouse Village';
  }
  if (built.some((c) => /^tv-/.test(c.id)))
    try {
      localStorage.setItem(VILLAGE_ADDED, '1');
    } catch {
      /* storage full or private mode */
    }
  rebuildAll();
  resetHistory();
  renderPanel();
}

function update() {
  const site = ctx.site;
  if (site && site !== lastSite && ctx.design?.site === site.name && ctx.compGroup && site.trees?.size > 0) {
    lastSite = site;
    activeSpotId = null;
    maybePopulateHighRopes();
    if (ui?.btn) {
      const labelEl = ui.btn.querySelector('span');
      if (labelEl) labelEl.textContent = 'Warp';
    }
    if (menuOpen) ui?.setOpen(false);
  }

  if (!ui) return;
  const spots = getSpawnSpots();
  const show = !isHiddenByFlag() && !!ctx.mover?.on && ctx.mode === 'move' && spots.length > 0;
  if (ui.wrap.hidden === show) {
    ui.wrap.hidden = !show;
    if (!show && menuOpen) ui.setOpen(false);
  }
}

export function initSpawnSpots() {
  if (initialized) return;
  initialized = true;
  if (typeof document !== 'undefined') mountUi();
  onFrame('spawn spots', update, ORDER.hud);
}

// Auto-hook when imported (e.g., `import './ui/spawn-spots.js'` in js/new.js)
initSpawnSpots();
