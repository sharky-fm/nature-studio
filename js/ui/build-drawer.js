// The Structures menu of Design mode: every structure KonstruktJS builds (vendor/konstruktjs/, MIT, Max Liebscher), in groups
// (js/konstrukt/menu.js), each with a picture (assets/konstrukt/thumbs.webp, made by tools/konstrukt-thumbs.mjs) and its presets.
// A card arms the structure; a tap on the ground places it (js/design/structures-edit.js). Only KonstruktJS's catalogue is
// fetched when the menu opens (names, presets); the library itself comes with the first structure.
//
//   toggleBuildDrawer(), openBuildDrawer(group), closeBuildDrawer(), isBuildDrawerOpen(), syncBuildDrawer()
//   kindName(kind)   its name in the menu, once the catalogue is here (else the kind)
import { ctx } from '../ctx.js';
import { $ } from './dom.js';
import { esc } from '../util.js';
import { ICONS as I } from '../icons.js';
import { GROUPS, KINDS } from '../konstrukt/menu.js';
import { loadCatalogue, presetsOf } from '../konstrukt/recipe.js';
import { parseBuildArm } from '../design/structures-edit.js';

export const THUMB = { w: 128, h: 80, cols: 10 }; // the pictures: one atlas, KINDS in order, THUMB.cols to a row
const thumbStyle = (kind) => {
  const i = KINDS.indexOf(kind),
    x = (i % THUMB.cols) * THUMB.w,
    y = Math.floor(i / THUMB.cols) * THUMB.h;
  return `background-position:-${x}px -${y}px`;
};

let el = null,
  open = false,
  tab = GROUPS[0].id,
  cat = null;
export const isBuildDrawerOpen = () => open;
export const kindName = (kind) => cat?.catalog.find((e) => e.kind === kind)?.name || kind;

function styles() {
  if ($('buildDrawerCss')) return;
  const st = document.createElement('style');
  st.id = 'buildDrawerCss';
  st.textContent = `
#buildDrawer { user-select: none; -webkit-user-select: none; position: fixed; z-index: 11;
  left: calc(var(--edge, 12px) + 54px); top: calc(var(--edge-t, 12px) + var(--top-h, 48px) + 10px);
  bottom: calc(var(--edge-b, 12px) + var(--tray-h, 66px) + 14px); width: min(352px, calc(100vw - 80px));
  display: none; flex-direction: column; background: var(--bark, #211d18); color: var(--ink, #f3ead9);
  border: 1px solid var(--line, rgba(243,234,217,.12)); border-radius: 14px; box-shadow: var(--shadow, 0 8px 28px rgba(0,0,0,.38)); overflow: hidden; }
#buildDrawer.open { display: flex; }
body.move #buildDrawer, body.clean #buildDrawer { display: none !important; }
#buildDrawer .bd-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px 8px;
  border-bottom: 1px solid var(--line, rgba(243,234,217,.1)); }
#buildDrawer h3 { margin: 0; font: 600 17px/1.15 var(--sign, system-ui, sans-serif); display: flex; align-items: center; gap: 6px; }
#buildDrawer .bd-head small { color: var(--dim, #bdb2a0); font-size: 12px; display: block; }
#buildDrawer .bd-ctls { flex: none; padding: 8px 12px; background: var(--bark-2, #302a23); border-bottom: 1px solid var(--line, rgba(243,234,217,.1));
  display: flex; flex-direction: column; gap: 6px; }
#buildDrawer .bd-label { font-size: 12.5px; color: var(--dim, #bdb2a0); }
#buildDrawer .bd-label b { color: var(--ink, #f3ead9); }
#buildDrawer .bd-pre { display: flex; flex-wrap: wrap; gap: 4px; }
#buildDrawer .bd-pre button { min-height: 26px; padding: 2px 8px; border-radius: 7px; font-size: 12px; background: var(--bark-3, #3f382f); color: var(--dim, #bdb2a0); }
#buildDrawer .bd-pre button.on { color: var(--ink, #f3ead9); box-shadow: inset 0 0 0 1.5px var(--sun, #f2b84b); font-weight: 600; }
#buildDrawer .bd-tabs { flex: none; display: flex; gap: 3px; padding: 7px 8px; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid var(--line, rgba(243,234,217,.1)); }
#buildDrawer .bd-tabs::-webkit-scrollbar { display: none; }
#buildDrawer .bd-tabs button { flex: none; min-height: 29px; padding: 0 9px; font-size: 12.5px; font-weight: 500; border-radius: 8px; background: transparent; color: var(--dim, #bdb2a0); }
#buildDrawer .bd-tabs button:hover { background: var(--bark-2, #302a23); color: var(--ink, #f3ead9); }
#buildDrawer .bd-tabs button.on { background: var(--bark-3, #3f382f); color: var(--ink, #f3ead9); font-weight: 600; box-shadow: inset 0 0 0 1.5px var(--sun, #f2b84b); }
#buildDrawer .bd-grid { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 9px; display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; align-content: start; scrollbar-width: thin; }
#buildDrawer .bd-card { position: relative; display: flex; flex-direction: column; align-items: stretch; padding: 0; height: auto; min-height: 112px;
  border-radius: 10px; overflow: hidden; background: var(--bark-2, #302a23); border: 1.5px solid transparent; text-align: left; }
#buildDrawer .bd-card:hover { background: var(--bark-3, #3f382f); border-color: rgba(243,234,217,.22); }
#buildDrawer .bd-card.armed { border-color: var(--sun, #f2b84b); box-shadow: 0 0 0 1px var(--sun, #f2b84b); background: var(--bark-3, #3f382f); }
#buildDrawer .bd-pic { flex: none; height: ${THUMB.h}px; background: #1d1914; display: flex; justify-content: center; overflow: hidden; }
#buildDrawer .bd-thumb { flex: none; width: ${THUMB.w}px; height: ${THUMB.h}px; background-image: url(assets/konstrukt/thumbs.webp); background-repeat: no-repeat; }
#buildDrawer .bd-meta { padding: 5px 8px 6px; display: flex; flex-direction: column; gap: 1px; }
#buildDrawer .bd-name { font-size: 12.5px; font-weight: 600; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#buildDrawer .bd-sub { font-size: 11px; line-height: 1.2; color: var(--dim, #bdb2a0); }
#buildDrawer .bd-foot { flex: none; padding: 6px 12px 7px; font-size: 11.5px; color: var(--dim, #bdb2a0); border-top: 1px solid var(--line, rgba(243,234,217,.1)); background: rgba(0,0,0,.14); }
@media (max-width: 900px) { #buildDrawer { left: var(--edge, 8px); width: min(330px, calc(100vw - 16px)); } }
@media (max-width: 559px) { #buildDrawer { left: 8px; right: 8px; width: auto; top: calc(var(--edge-t, 8px) + var(--top-h, 104px) + 6px); bottom: auto; max-height: 54dvh; } }
.pal-btn .kthumb { width: 30px; height: 19px; border-radius: 4px; background-image: url(assets/konstrukt/thumbs.webp);
  background-size: ${(THUMB.w * THUMB.cols * 30) / THUMB.w}px auto; flex: none; }
`;
  document.head.appendChild(st);
}
// a small picture for the row at the bottom
export function trayThumb(kind) {
  const i = KINDS.indexOf(kind),
    k = 30 / THUMB.w;
  return `<i class="kthumb" aria-hidden="true" style="background-position:-${(i % THUMB.cols) * THUMB.w * k}px -${Math.floor(i / THUMB.cols) * THUMB.h * k}px"></i>`;
}

function ensure() {
  styles();
  if (el && el.isConnected) return el;
  el = document.createElement('aside');
  el.id = 'buildDrawer';
  el.setAttribute('aria-label', 'Structures');
  el.innerHTML = `<header class="bd-head"><div><h3>${I.platform}<span>Structures</span></h3><small>${KINDS.length} kinds by KonstruktJS, fitted to the ground</small></div>
      <button class="square quiet" id="bdClose" title="Close" aria-label="Close">${I.close}</button></header>
    <div class="bd-ctls"><span class="bd-label" id="bdLabel">Pick a structure, then click the ground</span><div class="bd-pre" id="bdPre"></div></div>
    <div class="bd-tabs" id="bdTabs" role="tablist"></div>
    <div class="bd-grid" id="bdGrid"></div>
    <div class="bd-foot">Click the ground to place · R turns it · Esc stops. Tap a placed one to change it.</div>`;
  document.body.appendChild(el);
  $('bdClose').onclick = () => closeBuildDrawer();
  return el;
}
async function fill() {
  cat ||= await loadCatalogue();
  if (!el) return;
  $('bdTabs').innerHTML = GROUPS.map(
    (g) =>
      `<button data-bdtab="${g.id}" class="${g.id === tab ? 'on' : ''}" role="tab">${esc(g.label)} (${g.kinds.length})</button>`,
  ).join('');
  for (const b of el.querySelectorAll('[data-bdtab]'))
    b.onclick = () => {
      tab = b.dataset.bdtab;
      fill();
    };
  const group = GROUPS.find((g) => g.id === tab) || GROUPS[0],
    arm = parseBuildArm(ctx.armed);
  $('bdGrid').innerHTML = group.kinds
    .map((kind) => {
      const n = presetsOf(cat, kind).length,
        on = arm?.kind === kind;
      return `<button class="bd-card ${on ? 'armed' : ''}" data-bdkind="${kind}" title="${esc(kindName(kind))}" aria-pressed="${on}">
        <span class="bd-pic"><i class="bd-thumb" style="${thumbStyle(kind)}"></i></span>
        <span class="bd-meta"><span class="bd-name">${esc(kindName(kind))}</span><span class="bd-sub">${n > 1 ? `${n} kinds of it` : 'one kind'}</span></span></button>`;
    })
    .join('');
  for (const b of el.querySelectorAll('[data-bdkind]'))
    b.onclick = async () => {
      const { arm: armIt } = await import('./palette.js');
      armIt(`kon:${b.dataset.bdkind}:original`);
    };
  syncBuildDrawer();
}
// the armed structure: its name and its presets; the armed card lit
export function syncBuildDrawer() {
  if (!el || !open || !cat) return;
  const arm = parseBuildArm(ctx.armed);
  for (const b of el.querySelectorAll('[data-bdkind]')) {
    b.classList.toggle('armed', arm?.kind === b.dataset.bdkind);
    b.setAttribute('aria-pressed', arm?.kind === b.dataset.bdkind);
  }
  if (!arm) {
    $('bdLabel').textContent = 'Pick a structure, then click the ground';
    $('bdPre').innerHTML = '';
    return;
  }
  const list = presetsOf(cat, arm.kind);
  $('bdLabel').innerHTML = `<b>${esc(kindName(arm.kind))}</b>${list.length > 1 ? ', which one:' : ''}`;
  $('bdPre').innerHTML =
    list.length > 1
      ? list
          .map(
            (p) =>
              `<button data-bdpre="${esc(p.id)}" class="${p.id === arm.preset ? 'on' : ''}">${esc(p.label)}</button>`,
          )
          .join('')
      : '';
  for (const b of el.querySelectorAll('[data-bdpre]'))
    b.onclick = async () => {
      const { arm: armIt } = await import('./palette.js');
      armIt(`kon:${arm.kind}:${b.dataset.bdpre}`);
    };
}
export function openBuildDrawer(group = null) {
  if (group) tab = group;
  ensure().classList.add('open');
  open = true;
  fill();
  import('./palette.js').then((P) => P.renderPalette());
}
export function closeBuildDrawer() {
  open = false;
  el?.classList.remove('open');
  import('./palette.js').then((P) => P.renderPalette());
}
export function toggleBuildDrawer(group = null) {
  if (open && (!group || group === tab)) closeBuildDrawer();
  else openBuildDrawer(group);
}
