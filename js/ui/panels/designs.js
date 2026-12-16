// Tab Designs: save, open, export, import, Eco's published designs, and the brief for Eco.
import { allSaved, DKEY, loadDesign, ECO_DIR, openEcoDesign } from '../../design/files.js';
import { ecoBrief } from '../../design/brief.js';
import { ctx } from '../../ctx.js';
import { esc, fetchJSON } from '../../util.js';
import { treeName } from '../../world/trees.js';
import { FORMAT, newScene } from '../../scene-format.js';
import { $, toast } from '../dom.js';
import { commit } from '../../design/edits.js';
import { renderPanel } from './index.js';
import { rebuildAll } from '../../design/components.js';
import { CLASSIC, NEW } from '../flags.js';
import { undo } from '../../design/edits.js';

export function renderDesignsTab(body) {
  const saved = Object.entries(allSaved())
    .filter(([, d]) => d.site === ctx.site.name)
    .sort((a, b) => (b[1].updated || '').localeCompare(a[1].updated || ''));
  body.innerHTML = !CLASSIC.value
    ? NEW.designsView(saved, localStorage.getItem('nature-studio:wish') || '', FORMAT)
    : `<h2>💾 Designs on ${esc(ctx.site.title)}</h2>
    <div class="row"><input type="text" id="dname" value="${esc(ctx.design.name)}" style="flex:1"><button id="dsave" class="pri">Save</button></div>
    <p class="dim">Your working design is kept on this device automatically. <b>Save</b> stores a named copy here (this browser only); <b>Export</b> downloads a file you can keep, share, or give to an AI step.</p>
    <div class="row"><button id="dnew">＋ New design</button><button id="dexp">⬇ Export JSON</button><button id="dimp">⬆ Import JSON</button></div>
    <h3>✨ Designed by Eco</h3>
    <div id="ecoList"><p class="dim">Loading…</p></div>
    <h3>📝 Copy brief for Eco</h3>
    <textarea id="wish" style="min-height:4.2rem;font:inherit" placeholder="What you want here, in your words (e.g. a sleeping platform and a net between these two oaks, gentle on the trees)">${esc(localStorage.getItem('nature-studio:wish') || '')}</textarea>
    <div class="dim">${ctx.sel.trees.length ? `Trees picked: ${ctx.sel.trees.map((id) => esc(treeName(ctx.site.trees.get(id) || { id, kind: 'trunk' }))).join(' and ')}` : 'No tree picked: tap one or two trees first if the wish is about them (Eco can also choose).'}</div>
    <div class="row"><button id="bbrief" class="pri">📝 Copy brief for Eco</button></div>
    <p class="dim">Packs this site, the trees you picked, your current design and your wish into text you can paste to Eco. Eco builds it with the studio's own scores, renders it, looks and adjusts, and the result appears in ✨ Designed by Eco.</p>
    <h3>Saved on this device</h3>
    ${saved.length ? `<table class="list"><tbody>${saved.map(([k, d]) => `<tr><td><b>${esc(d.name)}</b><br><span class="dim">${d.components.length} item${d.components.length === 1 ? '' : 's'} · ${esc((d.updated || '').slice(0, 16).replace('T', ' '))}</span></td><td><button data-load="${esc(k)}">Open</button> <button data-delk="${esc(k)}">🗑</button></td></tr>`).join('')}</tbody></table>` : '<p class="dim">None yet.</p>'}
    <h3>Scene JSON <span class="dim">(${FORMAT})</span></h3>
    <textarea id="djson" readonly>${esc(JSON.stringify(ctx.design, null, 1))}</textarea>
    <div class="row"><button id="dcopy">Copy JSON</button></div>`;
  $('dsave').onclick = () => {
    ctx.design.name = $('dname').value.trim() || 'Untitled design';
    const all = allSaved();
    ctx.design.updated = new Date().toISOString();
    all[`${ctx.site.name}/${ctx.design.name}`] = JSON.parse(JSON.stringify(ctx.design));
    try {
      localStorage.setItem(DKEY, JSON.stringify(all));
      toast(`Saved “${esc(ctx.design.name)}”`);
    } catch {
      toast('Could not save (storage full?) — use Export');
    }
    commit();
    renderPanel();
  };
  $('dnew').onclick = () => {
    const full = ctx.design.components.length || (ctx.design.obstacles || []).length;
    if (
      CLASSIC.value &&
      full &&
      !confirm(
        'Start a new empty design? (The current one stays in Undo; Save it first if you want to keep it by name.)',
      )
    )
      return;
    const keep = ctx.design.settings;
    ctx.design = newScene(ctx.site.name);
    ctx.design.settings = keep;
    ctx.sel = { trees: [], comp: null };
    rebuildAll();
    commit();
    renderPanel();
    if (!CLASSIC.value)
      toast(full ? 'A new, empty design' : 'This design is empty already', 8000, full ? ['Undo', undo] : null);
  };
  $('dexp').onclick = () => {
    const blob = new Blob([JSON.stringify(ctx.design, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `nature-studio-${ctx.site.name}-${ctx.design.name.replace(/[^\w-]+/g, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  };
  $('dimp').onclick = () => $('importFile').click();
  $('dcopy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(ctx.design, null, 2));
      toast('Copied');
    } catch {
      $('djson').select();
      document.execCommand('copy');
      toast('Copied');
    }
  };
  for (const b of body.querySelectorAll('[data-load]')) b.onclick = () => loadDesign(allSaved()[b.dataset.load]);
  $('wish').oninput = () => {
    try {
      localStorage.setItem('nature-studio:wish', $('wish').value);
    } catch {
      /* private mode */
    }
  };
  $('bbrief').onclick = async () => {
    const t = ecoBrief($('wish').value);
    try {
      await navigator.clipboard.writeText(t);
      toast('📝 Brief copied: paste it to Eco');
    } catch {
      $('djson').value = t;
      $('djson').select();
      document.execCommand('copy');
      toast('📝 Brief copied (it is also in the box below)');
    }
  };
  renderEcoList();
  for (const b of body.querySelectorAll('[data-delk]'))
    b.onclick = () => {
      if (!CLASSIC.value && !b.dataset.sure) {
        b.dataset.sure = 1;
        b.classList.add('risky', 'sure');
        b.textContent = 'Delete for good';
        return;
      }
      if (CLASSIC.value && !confirm('Delete this saved design?')) return;
      const all = allSaved();
      delete all[b.dataset.delk];
      localStorage.setItem(DKEY, JSON.stringify(all));
      renderPanel();
    };
}
let ecoIndex = null;
async function renderEcoList() {
  const box = $('ecoList');
  if (!box) return;
  try {
    ecoIndex = ecoIndex || (await fetchJSON(ECO_DIR + 'index.json'));
  } catch {
    box.innerHTML = '<p class="dim">None yet.</p>';
    return;
  }
  const list = (ecoIndex.designs || [])
    .slice()
    .sort(
      (a, b) =>
        (a.site === ctx.site.name ? 0 : 1) - (b.site === ctx.site.name ? 0 : 1) ||
        (b.created || '').localeCompare(a.created || ''),
    );
  if (!$('ecoList')) return;
  $('ecoList').innerHTML = !CLASSIC.value
    ? NEW.ecoListView(list, ECO_DIR)
    : list.length
      ? `<table class="list"><tbody>${list.map((d, k) => `<tr><td style="width:64px">${d.thumb ? `<img src="${esc(ECO_DIR + d.thumb)}" alt="" style="width:60px;height:40px;object-fit:cover;border-radius:4px">` : ''}</td><td><b>${esc(d.name)}</b><br><span class="dim">${esc(((ctx.site.list || []).find((p) => p.name === d.site) || {}).title || d.site)} · ${d.items} item${d.items === 1 ? '' : 's'}${d.minRespect != null ? ` · tree respect ${d.minRespect}–${d.maxRespect}` : ''} · ${esc((d.created || '').slice(0, 10))}</span>${d.brief ? `<br><span class="dim">“${esc(d.brief.slice(0, 140))}”</span>` : ''}</td><td><button data-eco="${k}">Open</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="dim">None yet.</p>';
  for (const b of $('ecoList').querySelectorAll('[data-eco]'))
    b.onclick = () => openEcoDesign(list[+b.dataset.eco].file);
}
