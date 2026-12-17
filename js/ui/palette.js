// The bottom dock: structures, obstacles, course parts, Biome Brushes & Plants,
// plus the Visual Plant Studio Side Menu with lazy procedural 2D botanical thumbnails.
import { ctx } from '../ctx.js';
import { showHint, toast, $ } from './dom.js';
import { OBSTACLES, TYPES } from '../scene-format.js';
import {
  FEATURED_PLANT_IDS,
  MAX_GROWTH,
  MIN_GROWTH,
  PLANT_BRUSHES,
  PLANT_BRUSH_LIST,
  PLANT_GROUPS,
  PLANT_LIST,
  PLANT_SPECIES,
  growthStageLabel,
  growthToHeight,
  parsePlantArm,
} from '../world/flora/catalog.js';
import { renderBrushThumb, renderPlantThumb } from '../world/flora/builder.js';
import { getTreeLabSeason, setTreeLabSeason } from '../world/treelab/index.js';
import {
  disposePlantPreview,
  getPlantState,
  randomizePlantSeed,
  setBrushRadius,
  setPlantGrowth,
} from '../design/plants-edit.js';
import { place, placeStarter, designForMe, undo, redo, canUndo, canRedo } from '../design/edits.js';
import { STARTERS } from '../treehouse/starters.js';
import { clearHover, refreshPlantHover } from './pick-hover.js';
import { esc, fmt } from '../util.js';
import { ICONS } from '../icons.js';
import { makeCourseNow } from '../design/parkour-edit.js';
import { CLASSIC, NEW } from './flags.js';
// KonstruktJS structures and their menu (js/design/structures-edit.js, js/ui/build-drawer.js) are the new app's
const K = () => (CLASSIC.value ? null : NEW);

const S = (body) =>
  `<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const PLANT_UI_ICONS = {
  catalog: S(
    '<rect x="3.5" y="4" width="7" height="7" rx="1.5"/><rect x="13.5" y="4" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M17 13.5v7M13.5 17h7"/>',
  ),
  brushForest: S(
    '<path d="M8 20v-5M8 5l-4.5 7h2.5L3.5 16h9L10 12h2.5L8 5z"/><path d="M16.5 20v-6"/><circle cx="16.5" cy="10.5" r="3.8"/>',
  ),
  brushMeadow: S(
    '<path d="M4 20h16M7 20v-7M12 20v-9M17 20v-6"/><circle cx="7" cy="10.5" r="2.2"/><circle cx="12" cy="8.5" r="2.4"/><circle cx="17" cy="11.5" r="2.2"/>',
  ),
  brushCreek: S(
    '<path d="M3 18c2.2-1.4 4.3-1.4 6.5 0s4.3 1.4 6.5 0 3.2-1.2 5 0"/><path d="M8 15V7M8 5l-3.5 5.5h7L8 5zM16.5 15c0-3.5 1.3-6 3.5-8M16.5 15c0-3.2-1.2-5.5-3-7"/>',
  ),
  brushGrove: S(
    '<path d="M12 20v-7M12 13l-4.5-3M12 13l4.5-3"/><circle cx="12" cy="7" r="2.5"/><circle cx="7" cy="9.5" r="2.2"/><circle cx="17" cy="9.5" r="2.2"/>',
  ),
  dice: S(
    '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor"/>',
  ),
};

export const BRUSH_ICON = {
  forest: PLANT_UI_ICONS.brushForest,
  meadow: PLANT_UI_ICONS.brushMeadow,
  creek: PLANT_UI_ICONS.brushCreek,
  grove: PLANT_UI_ICONS.brushGrove,
};

// ---- Visual Plant Studio Side Menu ----

let drawerEl = null;
let drawerOpen = false;
let drawerTab = 'hero'; // 'hero' | 'brushes' | 'tree' | 'shrub' | 'fern' | 'flower' | 'fungi'

function injectPlantStudioStyles() {
  if ($('plantStudioCss')) return;
  const st = document.createElement('style');
  st.id = 'plantStudioCss';
  st.textContent = `
#plantDrawer {
  user-select: none;
  -webkit-user-select: none;
  position: fixed;
  z-index: 11;
  left: calc(var(--edge, 12px) + 54px);
  top: calc(var(--edge-t, 12px) + var(--top-h, 48px) + 10px);
  bottom: calc(var(--edge-b, 12px) + var(--tray-h, 66px) + 14px);
  width: min(334px, calc(100vw - 80px));
  display: none;
  flex-direction: column;
  background: var(--bark, #211d18);
  color: var(--ink, #f3ead9);
  border: 1px solid var(--line, rgba(243,234,217,.12));
  border-radius: 14px;
  box-shadow: var(--shadow, 0 8px 28px rgba(0,0,0,.38));
  overflow: hidden;
}
#plantDrawer.open { display: flex; }
body.move #plantDrawer, body.clean #plantDrawer {
  user-select: none;
  -webkit-user-select: none; display: none !important; }
.ps-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px 8px;
  border-bottom: 1px solid var(--line, rgba(243,234,217,.1));
}
.ps-title { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.ps-title h3 {
  margin: 0;
  font: 600 17px/1.15 var(--sign, system-ui, sans-serif);
  display: flex;
  align-items: center;
  gap: 6px;
}
.ps-title small { color: var(--dim, #bdb2a0); font-size: 12px; }
.ps-ctls {
  flex: none;
  padding: 8px 12px;
  background: var(--bark-2, #302a23);
  border-bottom: 1px solid var(--line, rgba(243,234,217,.1));
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ps-ctl-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.ps-active-label {
  font-size: 12.5px;
  color: var(--dim, #bdb2a0);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.ps-active-label b { color: var(--ink, #f3ead9); }
.ps-rand-btn {
  flex: none;
  min-height: 30px !important;
  padding: 0 9px !important;
  font-size: 12.5px !important;
  border-radius: 8px;
  background: var(--bark-3, #3f382f);
  color: var(--ink, #f3ead9);
}
.ps-rand-btn:hover { background: var(--sun, #f2b84b) !important; color: var(--on-sun, #251a06) !important; }
.ps-slider {
  display: grid;
  grid-template-columns: 4.1rem minmax(0, 1fr) 5.8rem;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
}
.ps-slider span:first-child { color: var(--dim, #bdb2a0); }
.ps-slider span:last-child {
  text-align: right;
  font: 600 13px/1 var(--sign, system-ui, sans-serif);
  color: var(--ink, #f3ead9);
  white-space: nowrap;
}
.ps-slider input[type=range] { height: 22px; }
.ps-seasons {
  display: flex;
  align-items: center;
  gap: 4px;
}
.ps-seasons > span {
  font-size: 11.5px;
  color: var(--dim, #bdb2a0);
  margin-right: 2px;
}
.ps-seasons button {
  flex: 1;
  min-height: 24px;
  height: auto;
  padding: 2px 5px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 500;
  background: var(--bark-2, #302a23);
  color: var(--dim, #bdb2a0);
}
.ps-seasons button:hover { color: var(--ink, #f3ead9); background: var(--bark-3, #3f382f); }
.ps-seasons button.on {
  background: var(--bark-3, #3f382f);
  color: var(--ink, #f3ead9);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--sun, #f2b84b);
}
.ps-tabs {
  flex: none;
  display: flex;
  gap: 3px;
  padding: 7px 8px;
  overflow-x: auto;
  scrollbar-width: none;
  border-bottom: 1px solid var(--line, rgba(243,234,217,.1));
}
.ps-tabs::-webkit-scrollbar { display: none; }
.ps-tabs button {
  flex: none;
  min-height: 29px;
  padding: 0 9px;
  font-size: 12.5px;
  font-weight: 500;
  border-radius: 8px;
  background: transparent;
  color: var(--dim, #bdb2a0);
}
.ps-tabs button:hover { background: var(--bark-2, #302a23); color: var(--ink, #f3ead9); }
.ps-tabs button.on {
  background: var(--bark-3, #3f382f);
  color: var(--ink, #f3ead9);
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px var(--sun, #f2b84b);
}
.ps-grid {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 9px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  align-content: start;
  scrollbar-width: thin;
  scrollbar-color: #574e42 transparent;
}
.ps-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: 0;
  padding: 0;
  height: auto;
  min-height: 118px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--bark-2, #302a23);
  border: 1.5px solid transparent;
  text-align: left;
  transition: transform .1s, border-color .12s, background .12s;
}
.ps-card:hover {
  background: var(--bark-3, #3f382f);
  border-color: rgba(243,234,217,.22);
}
.ps-card.armed {
  border-color: var(--sun, #f2b84b);
  box-shadow: 0 0 0 1px var(--sun, #f2b84b);
  background: var(--bark-3, #3f382f);
}
.ps-card.armed::after {
  content: 'Active';
  position: absolute;
  top: 5px;
  right: 5px;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--sun, #f2b84b);
  color: var(--on-sun, #251a06);
  font: 700 10px/1.3 var(--sign, system-ui, sans-serif);
  letter-spacing: .02em;
}
.ps-thumb {
  flex: none;
  display: block;
  width: 100%;
  height: 74px;
  object-fit: cover;
  background: #1d1914;
}
.ps-meta {
  flex: none;
  padding: 6px 8px 7px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ps-name {
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--ink, #f3ead9);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ps-sub {
  font-size: 11px;
  line-height: 1.2;
  color: var(--dim, #bdb2a0);
}
.ps-foot {
  flex: none;
  padding: 6px 12px 7px;
  font-size: 11.5px;
  color: var(--dim, #bdb2a0);
  border-top: 1px solid var(--line, rgba(243,234,217,.1));
  background: rgba(0,0,0,.14);
}
@media (max-width: 900px) {
  #plantDrawer {
  user-select: none;
  -webkit-user-select: none; left: var(--edge, 8px); width: min(312px, calc(100vw - 16px)); }
}
@media (max-width: 559px) {
  #plantDrawer {
  user-select: none;
  -webkit-user-select: none;
    left: 8px; right: 8px; width: auto;
    top: calc(var(--edge-t, 8px) + var(--top-h, 104px) + 6px);
    bottom: auto;
    max-height: 54dvh;
  }
}
`;
  document.head.appendChild(st);
}

function ensurePlantDrawer() {
  injectPlantStudioStyles();
  if (drawerEl && drawerEl.isConnected) return drawerEl;
  drawerEl = document.createElement('aside');
  drawerEl.id = 'plantDrawer';
  drawerEl.setAttribute('aria-label', 'Plant Studio');
  drawerEl.innerHTML = `
    <header class="ps-head">
      <div class="ps-title">
        <h3>${ICONS.plantTree}<span>Plant Studio</span></h3>
        <small>${PLANT_LIST.length} native species · ${PLANT_BRUSH_LIST.length} biome brushes</small>
      </div>
      <button class="square quiet" id="psClose" title="Close Plant Studio" aria-label="Close">${ICONS.close}</button>
    </header>
    <div class="ps-ctls">
      <div class="ps-ctl-top">
        <span class="ps-active-label" id="psActiveLabel">Pick a plant or biome brush</span>
        <button class="ps-rand-btn" id="psRand" title="Generate a new random branching shape (X)">${PLANT_UI_ICONS.dice}<span>Randomize (X)</span></button>
      </div>
      <div class="ps-slider" id="psGrowthRow">
        <span>Growth</span>
        <input type="range" id="psGrowth" min="${MIN_GROWTH}" max="${MAX_GROWTH}" step="0.01" value="${getPlantState().growth}">
        <span id="psGrowthVal">Mature</span>
      </div>
      <div class="ps-slider" id="psRadiusRow" style="display:none">
        <span>Brush</span>
        <input type="range" id="psRadius" min="4" max="24" step="0.5" value="${getPlantState().brushRadius}">
        <span id="psRadiusVal">12 m</span>
      </div>
      <div class="ps-seasons" id="psSeasonRow" title="Season for Tree Lab hero trees">
        <span>Season</span>
        <button data-season="auto" class="on">Auto</button>
        <button data-season="spring">Spring</button>
        <button data-season="summer">Summer</button>
        <button data-season="autumn">Autumn</button>
        <button data-season="winter">Winter</button>
      </div>
    </div>
    <div class="ps-tabs" id="psTabs"></div>
    <div class="ps-grid" id="psGrid"></div>
    <div class="ps-foot" id="psFoot">R rotate · X randomize · Shift+Scroll grow or resize brush</div>
  `;
  document.body.appendChild(drawerEl);

  $('psClose').onclick = () => closePlantDrawer();
  $('psRand').onclick = () => {
    randomizePlantSeed();
    refreshPlantHover();
    syncPlantDrawer();
    const armed = parsePlantArm(ctx.armed);
    toast(armed?.kind === 'species' ? `New ${armed.spec.name} shape` : 'Next plant shape randomized', 1000);
  };
  $('psGrowth').oninput = (e) => {
    setPlantGrowth(+e.target.value);
    refreshPlantHover();
    syncPlantDrawerControls();
  };
  $('psRadius').oninput = (e) => {
    setBrushRadius(+e.target.value);
    refreshPlantHover();
    syncPlantDrawerControls();
  };
  for (const b of drawerEl.querySelectorAll('#psSeasonRow button[data-season]')) {
    b.onclick = () => {
      const s = b.dataset.season;
      setTreeLabSeason(s);
      syncPlantDrawerControls();
      toast(`Tree Lab season: ${s === 'auto' ? 'Auto (signature per species)' : s}`, 1200);
    };
  }
  renderPlantDrawerTabs();
  renderPlantDrawerGrid();
  syncPlantDrawerControls();
  return drawerEl;
}

function renderPlantDrawerTabs() {
  const tabsEl = $('psTabs');
  if (!tabsEl) return;
  const heroGroup = PLANT_GROUPS.find((g) => g.id === 'hero');
  const otherGroups = PLANT_GROUPS.filter((g) => g.id !== 'hero');
  const tabs = [
    ...(heroGroup
      ? [
          {
            id: heroGroup.id,
            label: `${heroGroup.label} (${PLANT_LIST.filter((s) => s.group === heroGroup.id).length})`,
          },
        ]
      : []),
    { id: 'brushes', label: `Brushes (${PLANT_BRUSH_LIST.length})` },
    ...otherGroups.map((g) => ({
      id: g.id,
      label: `${g.label} (${PLANT_LIST.filter((s) => s.group === g.id).length})`,
    })),
  ];
  tabsEl.innerHTML = tabs
    .map((t) => `<button data-pstab="${t.id}" class="${drawerTab === t.id ? 'on' : ''}">${esc(t.label)}</button>`)
    .join('');
  for (const b of tabsEl.querySelectorAll('button[data-pstab]')) {
    b.onclick = () => {
      drawerTab = b.dataset.pstab;
      renderPlantDrawerTabs();
      renderPlantDrawerGrid();
      syncPlantDrawerControls();
    };
  }
}

function renderPlantDrawerGrid() {
  const grid = $('psGrid');
  if (!grid) return;
  if (drawerTab === 'brushes') {
    grid.innerHTML = PLANT_BRUSH_LIST.map((br) => {
      const key = 'plant:brush:' + br.id;
      const on = ctx.armed === key;
      const thumb = renderBrushThumb(br);
      return `<button class="ps-card ${on ? 'armed' : ''}" data-psarm="${key}" title="${esc(br.name)}: ${esc(br.desc)}">
        <img class="ps-thumb" src="${thumb}" alt="${esc(br.name)}">
        <div class="ps-meta">
          <span class="ps-name">${esc(br.name)}</span>
          <span class="ps-sub">${br.entries.length} species · drag to paint</span>
        </div>
      </button>`;
    }).join('');
  } else {
    const list = PLANT_LIST.filter((s) => s.group === drawerTab);
    grid.innerHTML = list
      .map((sp) => {
        const key = 'plant:' + sp.id;
        const on = ctx.armed === key;
        const thumb = renderPlantThumb(sp);
        const maxH = sp.maxHeight < 2 ? fmt(sp.maxHeight, 1) : fmt(sp.maxHeight, 0);
        return `<button class="ps-card ${on ? 'armed' : ''}" data-psarm="${key}" title="${esc(sp.name)} (${esc(sp.latin)}): ${esc(sp.desc)}">
          <img class="ps-thumb" src="${thumb}" alt="${esc(sp.name)}">
          <div class="ps-meta">
            <span class="ps-name">${esc(sp.name)}</span>
            <span class="ps-sub">up to ${maxH} m</span>
          </div>
        </button>`;
      })
      .join('');
  }
  for (const b of grid.querySelectorAll('button[data-psarm]')) {
    b.onclick = () => arm(b.dataset.psarm);
  }
}

function syncPlantDrawerControls() {
  if (!drawerEl) return;
  const { growth, brushRadius } = getPlantState();
  const armed = parsePlantArm(ctx.armed);
  const gInp = $('psGrowth');
  const gVal = $('psGrowthVal');
  const rInp = $('psRadius');
  const rVal = $('psRadiusVal');
  const gRow = $('psGrowthRow');
  const rRow = $('psRadiusRow');
  const label = $('psActiveLabel');
  const randBtn = $('psRand');

  if (gInp) gInp.value = String(growth);
  if (rInp) rInp.value = String(brushRadius);
  if (rVal) rVal.textContent = `${Math.round(brushRadius)} m`;

  const showRadius = armed?.kind === 'brush' || drawerTab === 'brushes';
  const showGrowth = armed?.kind !== 'brush';
  if (gRow) gRow.style.display = showGrowth ? '' : 'none';
  if (rRow) rRow.style.display = showRadius ? '' : 'none';
  if (randBtn) randBtn.style.display = armed?.kind === 'brush' ? 'none' : '';

  const curSeason = getTreeLabSeason();
  for (const b of drawerEl.querySelectorAll('#psSeasonRow button[data-season]')) {
    b.classList.toggle('on', b.dataset.season === curSeason);
  }
  const seasonRow = $('psSeasonRow');
  if (seasonRow) {
    seasonRow.style.display = drawerTab === 'hero' || armed?.spec?.engine === 'treelab' ? 'flex' : 'none';
  }
  if (armed?.kind === 'species') {
    const h = growthToHeight(armed.spec, growth);
    const stage = growthStageLabel(armed.spec, growth);
    if (gVal) gVal.textContent = `${fmt(h, h < 2 ? 2 : 1)} m · ${stage}`;
    if (label) label.innerHTML = `<b>${esc(armed.spec.name)}</b> · ${esc(stage)}`;
  } else if (armed?.kind === 'brush') {
    if (label) label.innerHTML = `<b>${esc(armed.brush.name)}</b> · ${Math.round(brushRadius)} m`;
  } else {
    const pct = Math.round(((growth - MIN_GROWTH) / (MAX_GROWTH - MIN_GROWTH)) * 100);
    if (gVal) gVal.textContent = `${pct}% · ${growthStageLabel({ group: 'tree' }, growth)}`;
    if (label) label.textContent = 'Pick a plant or biome brush';
  }
}

export function isPlantDrawerOpen() {
  return drawerOpen;
}

export function openPlantDrawer(tab = null) {
  if (tab) drawerTab = tab;
  const el = ensurePlantDrawer();
  drawerOpen = true;
  el.classList.add('open');
  renderPlantDrawerTabs();
  renderPlantDrawerGrid();
  syncPlantDrawerControls();
  renderPalette();
}

export function closePlantDrawer() {
  drawerOpen = false;
  if (drawerEl) drawerEl.classList.remove('open');
  renderPalette();
}

export function togglePlantDrawer(tab = null) {
  if (drawerOpen && (!tab || tab === drawerTab)) closePlantDrawer();
  else openPlantDrawer(tab);
}

export function syncPlantDrawer() {
  if (!drawerEl) return;
  for (const b of drawerEl.querySelectorAll('button[data-psarm]')) {
    b.classList.toggle('armed', ctx.armed === b.dataset.psarm);
  }
  syncPlantDrawerControls();
}

// ---- Arm / Disarm ----

// The next tap in the 3D view places `type` (a component, 'obs:<kind>', 'course:<part>', 'plant:<id>', or 'plant:brush:<id>'). Arming it again stops.
export function arm(type) {
  ctx.previewRotOffset = 0;
  if (type.startsWith('starter:')) {
    // a whole treehouse (js/treehouse/starters.js): on the chosen tree, or the next one clicked
    if (ctx.armed === type) return disarm();
    const kind = type.slice(8);
    if (ctx.sel.trees.length && !ctx.sel.comp) {
      disarm();
      placeStarter(kind, ctx.sel.trees[0]);
      return;
    }
    ctx.armed = type;
    ctx.pending = [];
    showHint(`${STARTERS[kind].short}: click a tree · Esc cancels`);
    renderPalette();
    return;
  }
  const buildArm = K()?.parseBuildArm(type);
  if (buildArm) {
    // a KonstruktJS structure (js/ui/build-drawer.js): the next taps on the ground place it
    if (ctx.armed === type) return disarm();
    ctx.armed = type;
    ctx.pending = [];
    ctx.buildMove = null;
    showHint(`${K().kindName(buildArm.kind)}: click the ground to place it · R rotates · Esc stops`);
    K().syncBuildDrawer();
    renderPalette();
    return;
  }
  if (type.startsWith('obs:') || type.startsWith('course:') || type.startsWith('plant:')) {
    if (ctx.armed === type) {
      disarm();
      return;
    }
    ctx.armed = type;
    ctx.pending = [];
    const plantArm = parsePlantArm(type);
    if (plantArm) {
      if (plantArm.kind === 'brush') {
        if (plantArm.brush.defaultRadius) setBrushRadius(plantArm.brush.defaultRadius);
        const { brushRadius } = getPlantState();
        showHint(
          `${plantArm.brush.name} (${Math.round(brushRadius)} m): click or drag terrain to paint · Shift+Scroll resizes · Right-drag orbits · Esc stops`,
        );
      } else {
        showHint(
          `${plantArm.spec.name} (${plantArm.spec.latin}): click terrain to plant · R rotate · X random · Shift+Scroll grow · Esc stops`,
        );
      }
      refreshPlantHover();
      syncPlantDrawer();
      renderPalette();
      return;
    }
    const [k, w] = type.split(':');
    showHint(
      k === 'obs'
        ? `${OBSTACLES[w].title}: click terrain to place · R rotates · Esc stops`
        : `Click terrain to place ${w === 'start' ? (CLASSIC.value ? 'Start pad' : 'the start') : w === 'finish' ? (CLASSIC.value ? 'Finish gate' : 'the finish') : CLASSIC.value ? 'Checkpoint' : 'gates, in order'} · Esc stops`,
    );
    renderPalette();
    return;
  }
  const T = TYPES[type];
  if (ctx.armed === type) {
    disarm();
    return;
  }
  if (T.way && ctx.sel.comp) {
    if (place(type, ctx.sel.trees.slice(), { on: ctx.sel.comp })) return;
  } else if (ctx.sel.trees.length >= T.trees[0] && !T.way) {
    place(type, ctx.sel.trees.slice());
    return;
  }
  ctx.armed = type;
  ctx.pending = T.way ? [] : ctx.sel.trees.slice();
  showHint(
    T.way
      ? `${T.title}: click the edge of a platform, floor or cabin where it should stand · Esc cancels`
      : `${T.title}: click ${T.trees[0] === 2 ? (ctx.pending.length ? 'the second tree' : 'two trees') : 'a tree'} · Esc cancels`,
  );
  renderPalette();
}

export function disarm() {
  ctx.armed = null;
  ctx.previewRotOffset = 0;
  clearHover();
  disposePlantPreview();
  showHint('');
  syncPlantDrawer();
  K()?.hidePreview();
  K()?.syncBuildDrawer();
  renderPalette();
}

// the short names of the structures, as the dock shows them
export const short = {
  platform: 'Platform',
  deck: 'Floor',
  net: 'Net',
  hammock: 'Hammock',
  swing: 'Swing',
  bridge: 'Line',
  portaledge: 'Ledge',
  cabin: 'Cabin',
  ladder: 'Ladder',
  stair: 'Stairs',
  slide: 'Slide',
  pole: 'Pole',
  zipline: 'Zip line',
  tarzan: 'Tarzan',
};

export function renderPalette() {
  if (!CLASSIC.value) {
    NEW.drawTray();
    return;
  } // today's row: js/ui/shell.js
  const order = ['platform', 'deck', 'net', 'hammock', 'swing', 'bridge', 'portaledge', 'cabin'];
  let itemsHtml = '';
  if (ctx.palCat === 'struct') {
    itemsHtml = order
      .map(
        (k) =>
          `<button class="pal-btn ${ctx.armed === k ? 'armed' : ''}" data-t="${k}" title="${esc(TYPES[k].title)}">${ICONS[k]}<span>${short[k]}</span></button>`,
      )
      .join('');
  } else if (ctx.palCat === 'obs') {
    itemsHtml = Object.entries(OBSTACLES)
      .map(
        ([k, T]) =>
          `<button class="pal-btn ${ctx.armed === 'obs:' + k ? 'armed' : ''}" data-t="obs:${k}" title="${esc(T.title)}">${ICONS[k]}<span>${T.short}</span></button>`,
      )
      .join('');
  } else if (ctx.palCat === 'plants') {
    const browseBtn = `<button class="pal-btn pri ${drawerOpen ? 'armed' : ''}" id="pPlantsAll" title="Browse all ${PLANT_LIST.length} native plants & 4 biome brushes">${PLANT_UI_ICONS.catalog}<span>All (${PLANT_LIST.length})</span></button>`;
    const brushBtns = PLANT_BRUSH_LIST.map(
      (br) =>
        `<button class="pal-btn ${ctx.armed === 'plant:brush:' + br.id ? 'armed' : ''}" data-t="plant:brush:${br.id}" title="${esc(br.name)} Brush: ${esc(br.desc)}">${BRUSH_ICON[br.id] || ICONS.plantTree}<span>${esc(br.short)}</span></button>`,
    ).join('');
    const featBtns = FEATURED_PLANT_IDS.map((id) => PLANT_SPECIES[id])
      .filter(Boolean)
      .map(
        (sp) =>
          `<button class="pal-btn ${ctx.armed === 'plant:' + sp.id ? 'armed' : ''}" data-t="plant:${sp.id}" title="${esc(sp.name)} (${esc(sp.latin)})">${ICONS[sp.icon] || ICONS.plantTree}<span>${esc(sp.short)}</span></button>`,
      )
      .join('');
    itemsHtml = browseBtn + brushBtns + featBtns;
  } else {
    itemsHtml =
      `<button class="pal-btn ${ctx.armed === 'course:start' ? 'armed' : ''}" data-t="course:start" title="Where a run starts">${ICONS.start}<span>Start</span></button>` +
      `<button class="pal-btn ${ctx.armed === 'course:cp' ? 'armed' : ''}" data-t="course:cp" title="Checkpoints, passed in order">${ICONS.cp}<span>Check</span></button>` +
      `<button class="pal-btn ${ctx.armed === 'course:finish' ? 'armed' : ''}" data-t="course:finish" title="The finish gate">${ICONS.finish}<span>Finish</span></button>` +
      `<button class="pal-btn pri" id="pCourse" title="Auto-build a parkour course through your items and obstacles">${ICONS.autoCourse}<span>Auto</span></button>`;
  }
  $('palette').innerHTML =
    `<div class="pal-cats">
      <button data-cat="struct" class="${ctx.palCat === 'struct' ? 'on' : ''}">Structures</button>
      <button data-cat="obs" class="${ctx.palCat === 'obs' ? 'on' : ''}">Obstacles</button>
      <button data-cat="course" class="${ctx.palCat === 'course' ? 'on' : ''}">Course</button>
      <button data-cat="plants" class="${ctx.palCat === 'plants' ? 'on' : ''}">Plants</button>
    </div>` +
    `<div class="pal-items">${itemsHtml}</div>` +
    `<div class="pal-right">
      <button class="pal-btn pri" id="pDesign" title="Auto-design a gentle structure on the selected (or best) tree">${ICONS.sparkle}<span>Design</span></button>
      <button class="pal-btn" id="pUndo" ${canUndo() ? '' : 'disabled'} title="Undo (Ctrl+Z)">${ICONS.undo}<span>Undo</span></button>
      <button class="pal-btn" id="pRedo" ${canRedo() ? '' : 'disabled'} title="Redo (Ctrl+Y)">${ICONS.redo}<span>Redo</span></button>
    </div>`;
  for (const b of $('palette').querySelectorAll('button[data-cat]'))
    b.onclick = () => {
      ctx.palCat = b.dataset.cat;
      if (ctx.palCat === 'plants') openPlantDrawer();
      renderPalette();
    };
  for (const b of $('palette').querySelectorAll('button[data-t]')) b.onclick = () => arm(b.dataset.t);
  if ($('pPlantsAll')) $('pPlantsAll').onclick = () => togglePlantDrawer();
  $('pDesign').onclick = () => {
    disarm();
    designForMe();
  };
  if ($('pCourse'))
    $('pCourse').onclick = () => {
      disarm();
      makeCourseNow();
    };
  $('pUndo').onclick = undo;
  $('pRedo').onclick = redo;
}
