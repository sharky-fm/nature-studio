// Designs as files: opening one, the ones saved on this device, and Eco's published ones.
import { ctx } from '../ctx.js';
import { $, toast } from '../ui/dom.js';
import { loadSite } from '../world/site.js';
import { normalizeScene } from '../scene-format.js';
import { esc, fetchJSON } from '../util.js';
import { applySettings, commit } from './edits.js';
import { refreshTrees } from '../world/trees.js';
import { rebuildAll } from './components.js';
import { renderPanel } from '../ui/panels/index.js';
import { frameView } from '../render/views.js';

export const DKEY = 'nature-studio:designs';
export const allSaved = () => {
  try {
    return JSON.parse(localStorage.getItem(DKEY) || '{}');
  } catch {
    return {};
  }
};
// Opens a design (parsed JSON), switching to its site first when needed. Anything broken in it is reported, not fatal.
export async function loadDesign(raw) {
  if (!raw) return;
  if (raw.site && raw.site !== ctx.site.name && ctx.site.list.some((p) => p.name === raw.site)) {
    $('site').value = raw.site;
    await loadSite(raw.site);
  }
  const { scene: s, errors } = normalizeScene(raw, new Set(ctx.site.trees.keys()));
  if (!s) {
    toast('Not a Nature Studio design: ' + esc(errors.join('; ')));
    return;
  }
  s.site = ctx.site.name;
  ctx.design = s;
  applySettings();
  ctx.sel = { trees: [], comp: null, obs: null, course: null };
  refreshTrees();
  rebuildAll();
  commit();
  ctx.tab = 'scene';
  renderPanel();
  toast(
    `Opened “${esc(s.name)}” (${s.components.length} item${s.components.length === 1 ? '' : 's'})${errors.length ? `<br><span class="warn">${errors.map(esc).join('<br>')}</span>` : ''}`,
    errors.length ? 8000 : 3000,
  );
}
// Eco's designs are static files in designs/eco/ (written by tools/ns.mjs publish); index.json lists them.
export const ECO_DIR = 'designs/eco/';
export async function openEcoDesign(file) {
  if (!/^[\w.-]+\.json$/.test(file)) return;
  try {
    await loadDesign(await fetchJSON(ECO_DIR + file));
    frameView('overview');
    toast("✨ Opened Eco's design. Your previous working design is one ↶ Undo away.", 5000);
  } catch (e) {
    toast('Could not open it: ' + esc(e.message));
  }
}

export function initImportButton() {
  $('importFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      await loadDesign(JSON.parse(await f.text()));
    } catch (err) {
      toast('Could not read that file: ' + esc(err.message));
    }
    e.target.value = '';
  };
}
